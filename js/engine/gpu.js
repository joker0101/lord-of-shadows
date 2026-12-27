/*
 * engine/gpu.js — WebGPU-бэкенд mini-3D-движка LOS3D.
 * Обычный скрипт (без модулей). Через navigator.gpu: adapter → device → context.
 * Реализует одну командную поверхность с engine/gl.js (WebGL2-фолбэк):
 *   init() → Promise, resize(w,h,dpr), render(view), dispose()
 * view = { viewProj, quads, quadCount, lines, lineCount, points, pointCount, time, animsOn }
 * Рендер: instanced-квады (узлы/волны), line-list (связи/лучи), точки (пакеты/частицы),
 * полноэкранный шейдер-фон (сетка + медленные волны + туманность), постобработка
 * (виньетка + сканлайны, статичные). Culling по фрустуму на уровне scene.js.
 */
(function (global) {
  'use strict';

  var LOS = global.LOS || {};
  global.LOS = LOS;

  LOS.GPUBackend = {
    name: 'webgpu',
    label: 'Рендер: WebGPU',
    available: function () {
      return !!(global.navigator && global.navigator.gpu && typeof global.navigator.gpu.requestAdapter === 'function');
    },
    create: function (canvas) { return new GPURenderer(canvas); }
  };

  // Униформ-буфер: viewProj (16 float) + time + res.xy + anims
  var UNIFORM_WGSL_HDR = [
    '@group(0) @binding(0) var<uniform> u: array<f32, 32>;',
    'fn vpMat() -> mat4x4<f32> {',
    '  return mat4x4<f32>(',
    '    vec4<f32>(u[0], u[1], u[2], u[3]),',
    '    vec4<f32>(u[4], u[5], u[6], u[7]),',
    '    vec4<f32>(u[8], u[9], u[10], u[11]),',
    '    vec4<f32>(u[12], u[13], u[14], u[15]));',
    '}',
    'fn resVec() -> vec2<f32> { return vec2<f32>(u[17], u[18]); }'
  ].join('\n');

  var QUAD_WGSL = [
    'struct VSOut {',
    '  @builtin(position) clip: vec4<f32>,',
    '  @location(0) uv: vec2<f32>,',
    '  @location(1) color: vec4<f32>,',
    '  @location(2) kind: f32,',
    '}',
    UNIFORM_WGSL_HDR,
    '@vertex',
    'fn vs(',
    '  @location(0) pos: vec3<f32>,',
    '  @location(1) size: f32,',
    '  @location(2) color: vec4<f32>,',
    '  @location(3) kind: f32,',
    '  @location(4) corner: vec2<f32>,',
    ') -> VSOut {',
    '  let p = vpMat() * vec4<f32>(pos, 1.0);',
    '  let w = max(p.w, 1.0);',
    '  var ndc = p.xy / w;',
    '  var off = corner * (size / w) * 1.35;',
    '  off.x = off.x * (resVec().x / max(resVec().y, 1.0));',
    '  var out: VSOut;',
    '  out.clip = vec4<f32>((ndc + off) * w, p.z, w);',
    '  out.uv = corner * 0.5 + 0.5;',
    '  out.color = color;',
    '  out.kind = kind;',
    '  return out;',
    '}',
    '@fragment',
    'fn fs(in: VSOut) -> @location(0) vec4<f32> {',
    '  let d = length(in.uv - vec2<f32>(0.5)) * 2.0;',
    '  if (in.kind > 0.5) {',
    '    let edge = smoothstep(0.55, 1.0, d);',
    '    return vec4<f32>(in.color.rgb, in.color.a * edge * edge);',
    '  }',
    '  let glow = 1.0 - smoothstep(0.0, 1.0, d);',
    '  var out = in.color;',
    '  out.a = out.a * (0.35 + 0.65 * glow);',
    '  return out;',
    '}'
  ].join('\n');

  var LINE_WGSL = [
    'struct VSOut {',
    '  @builtin(position) clip: vec4<f32>,',
    '  @location(0) color: vec4<f32>,',
    '}',
    UNIFORM_WGSL_HDR,
    '@vertex',
    'fn vs(',
    '  @location(0) pos: vec3<f32>,',
    '  @location(1) color: vec4<f32>,',
    ') -> VSOut {',
    '  var out: VSOut;',
    '  out.clip = vpMat() * vec4<f32>(pos, 1.0);',
    '  out.color = color;',
    '  return out;',
    '}',
    '@fragment',
    'fn fs(in: VSOut) -> @location(0) vec4<f32> { return in.color; }'
  ].join('\n');

  var POINT_WGSL = [
    'struct VSOut {',
    '  @builtin(position) clip: vec4<f32>,',
    '  @location(0) color: vec4<f32>,',
    '  @builtin(point_size) size: f32,',
    '}',
    UNIFORM_WGSL_HDR,
    '@vertex',
    'fn vs(',
    '  @location(0) pos: vec3<f32>,',
    '  @location(1) size: f32,',
    '  @location(2) color: vec4<f32>,',
    ') -> VSOut {',
    '  var out: VSOut;',
    '  out.clip = vpMat() * vec4<f32>(pos, 1.0);',
    '  out.color = color;',
    '  out.size = size * max(2.0, 900.0 / max(out.clip.w, 1.0));',
    '  return out;',
    '}',
    '@fragment',
    'fn fs(in: VSOut) -> @location(0) vec4<f32> {',
    '  let coord = gl_PointCoord.xy * 2.0 - 1.0;',
    '  let d = dot(coord, coord);',
    '  if (d > 1.0) { discard; }',
    '  let glow = 1.0 - d;',
    '  return vec4<f32>(in.color.rgb, in.color.a * glow * glow);',
    '}'
  ].join('\n');

  var BG_WGSL = [
    'struct VSOut {',
    '  @builtin(position) clip: vec4<f32>,',
    '  @location(0) uv: vec2<f32>,',
    '}',
    UNIFORM_WGSL_HDR,
    '@vertex',
    'fn vs(@builtin(vertex_index) idx: u32) -> VSOut {',
    '  var p = array<vec2<f32>, 3>(vec2<f32>(-1.0, -1.0), vec2<f32>(3.0, -1.0), vec2<f32>(-1.0, 3.0));',
    '  var out: VSOut;',
    '  out.clip = vec4<f32>(p[idx], 0.0, 1.0);',
    '  out.uv = out.clip.xy * 0.5 + 0.5;',
    '  return out;',
    '}',
    '@fragment',
    'fn fs(in: VSOut) -> @location(0) vec4<f32> {',
    '  let res = resVec();',
    '  let t = u[16];',
    '  var col = vec3<f32>(0.039, 0.055, 0.071);',
    '  let gx = abs(fract(in.uv.x * res.x * 0.5) - 0.5);',
    '  let gy = abs(fract(in.uv.y * res.y * 0.5) - 0.5);',
    '  let grid = max(smoothstep(0.48, 0.5, gx), smoothstep(0.48, 0.5, gy));',
    '  col = col + vec3<f32>(0.05, 0.09, 0.12) * grid * 0.5;',
    '  let w = sin(in.uv.x * 6.0 + t * 0.4) * cos(in.uv.y * 5.0 - t * 0.3);',
    '  col = col + vec3<f32>(0.02, 0.05, 0.06) * (w * 0.5 + 0.5) * 0.35;',
    '  let r = length((in.uv - vec2<f32>(0.5)) * vec2<f32>(res.x / max(res.y, 1.0), 1.0));',
    '  col = col * (1.0 - smoothstep(0.6, 1.3, r) * 0.55);',
    '  return vec4<f32>(col, 1.0);',
    '}'
  ].join('\n');

  var POST_WGSL = [
    'struct VSOut {',
    '  @builtin(position) clip: vec4<f32>,',
    '  @location(0) uv: vec2<f32>,',
    '}',
    '@group(0) @binding(0) var<uniform> u: array<f32, 32>;',
    '@group(0) @binding(1) var tex: texture_2d<f32>;',
    '@group(0) @binding(2) var samp: sampler;',
    '@vertex',
    'fn vs(@builtin(vertex_index) idx: u32) -> VSOut {',
    '  var p = array<vec2<f32>, 3>(vec2<f32>(-1.0, -1.0), vec2<f32>(3.0, -1.0), vec2<f32>(-1.0, 3.0));',
    '  var out: VSOut;',
    '  out.clip = vec4<f32>(p[idx], 0.0, 1.0);',
    '  out.uv = out.clip.xy * 0.5 + 0.5;',
    '  return out;',
    '}',
    '@fragment',
    'fn fs(in: VSOut) -> @location(0) vec4<f32> {',
    '  let c = textureSample(tex, samp, in.uv);',
    '  let res = vec2<f32>(u[17], u[18]);',
    '  let r = length((in.uv - vec2<f32>(0.5)) * vec2<f32>(res.x / max(res.y, 1.0), 1.0));',
    '  let vig = 1.0 - smoothstep(0.55, 1.15, r) * 0.7;',
    '  let scan = 0.94 + 0.06 * sin(in.uv.y * res.y * 3.14159);',
    '  return vec4<f32>(c.rgb * vig * scan, 1.0);',
    '}'
  ].join('\n');

  // --- рендерер -------------------------------------------------------------
  function GPURenderer(canvas) {
    this.canvas = canvas;
    this.backend = 'webgpu';
    this.device = null;
    this.ctx = null;
    this.format = 'bgra8unorm';
    this.width = 1;
    this.height = 1;
    this.dpr = 1;
    this.pipelines = null;
    this.buffers = null;
    this.uniformData = new Float32Array(32);
    this.sceneTexture = null;
    this.sceneView = null;
    this.postGroup = null;
    this.maxQuads = 512;
    this.maxLines = 2048;
    this.maxPoints = 1024;
  }

  GPURenderer.prototype.init = function () {
    var self = this;
    return Promise.resolve()
      .then(function () {
        if (!LOS.GPUBackend.available()) {
          throw new Error('WebGPU недоступен');
        }
        return global.navigator.gpu.requestAdapter();
      })
      .then(function (adapter) {
        if (!adapter) throw new Error('WebGPU: адаптер не найден');
        return adapter.requestDevice();
      })
      .then(function (device) {
        self.device = device;
        self.ctx = self.canvas.getContext('webgpu');
        if (!self.ctx) throw new Error('WebGPU: контекст canvas не создан');
        self.format = global.navigator.gpu.getPreferredCanvasFormat();
        self.ctx.configure({ device: device, format: self.format, alphaMode: 'opaque' });
        self._build();
        return self;
      });
  };

  GPURenderer.prototype._pipeline = function (code, inst, vertCount, extra, opts) {
    var device = this.device;
    var module = device.createShaderModule({ code: code });
    var vb = [];
    if (inst.length) {
      vb.push({
        arrayStride: inst[0].stride,
        stepMode: 'instance',
        attributes: inst.map(function (a) {
          return {
            shaderLocation: a.shaderLoc,
            offset: a.offset || 0,
            format: a.size === 3 ? 'float32x3' : (a.size === 4 ? 'float32x4' : 'float32')
          };
        })
      });
    }
    if (extra.length) {
      vb.push({
        arrayStride: extra[0].stride,
        stepMode: 'vertex',
        attributes: extra.map(function (a) {
          return { shaderLocation: a.shaderLoc, offset: 0, format: a.size === 2 ? 'float32x2' : 'float32' };
        })
      });
    }
    if (!vb.length) {
      vb.push({ arrayStride: 0, stepMode: 'vertex', attributes: [] });
    }
    return device.createRenderPipeline({
      layout: 'empty',
      vertex: {
        buffers: vb,
        module: module,
        entryPoint: 'vs'
      },
      fragment: { targets: [{ format: this.format }], module: module, entryPoint: 'fs' },
      primitive: {
        topology: vertCount === 1 ? 'point-list' : (vertCount === 2 ? 'line-list' : 'triangle-list'),
        cullMode: 'none'
      },
      depthStencil: undefined,
      multisample: undefined
    });
  };

  GPURenderer.prototype._build = function () {
    var device = this.device;
    this.pipelines = {
      quad: this._pipeline(QUAD_WGSL, [
        { shaderLoc: 0, size: 3, stride: 36 },
        { shaderLoc: 1, size: 1, stride: 36, offset: 12 },
        { shaderLoc: 2, size: 4, stride: 36, offset: 16 },
        { shaderLoc: 3, size: 1, stride: 36, offset: 32 }
      ], 6, [{ shaderLoc: 4, size: 2, stride: 8 }]),
      line: this._pipeline(LINE_WGSL, [
        { shaderLoc: 0, size: 3, stride: 32 },
        { shaderLoc: 1, size: 4, stride: 32, offset: 16 }
      ], 2, []),
      point: this._pipeline(POINT_WGSL, [
        { shaderLoc: 0, size: 3, stride: 32 },
        { shaderLoc: 1, size: 1, stride: 32, offset: 12 },
        { shaderLoc: 2, size: 4, stride: 32, offset: 16 }
      ], 1, []),
      bg: this._pipeline(BG_WGSL, [], 3, []),
      post: this._pipeline(POST_WGSL, [], 3, [])
    };
    // кольцо углов для instanced-квадов
    var corners = new Float32Array([-1, -1, 1, -1, -1, 1, -1, 1, 1, -1, 1, 1]);
    this.buffers = {
      uniform: device.createBuffer({ size: 128, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST }),
      quads: device.createBuffer({ size: this.maxQuads * 36, usage: GPUBufferUsage.VERTEX | GPUBufferUsage.COPY_DST }),
      corners: device.createBuffer({ size: corners.byteLength, usage: GPUBufferUsage.VERTEX | GPUBufferUsage.COPY_DST }),
      lines: device.createBuffer({ size: this.maxLines * 32, usage: GPUBufferUsage.VERTEX | GPUBufferUsage.COPY_DST }),
      points: device.createBuffer({ size: this.maxPoints * 32, usage: GPUBufferUsage.VERTEX | GPUBufferUsage.COPY_DST })
    };
    device.queue.writeBuffer(this.buffers.corners, 0, corners);
    this.uniformLayout = device.createBindGroupLayout({
      entries: [{ binding: 0, visibility: GPUShaderStage.VERTEX | GPUShaderStage.FRAGMENT, buffer: { type: 'uniform' } }]
    });
    this.postLayout = device.createBindGroupLayout({
      entries: [
        { binding: 0, visibility: GPUShaderStage.VERTEX | GPUShaderStage.FRAGMENT, buffer: { type: 'uniform' } },
        { binding: 1, visibility: GPUShaderStage.FRAGMENT, texture: { sampleType: 'float' } },
        { binding: 2, visibility: GPUShaderStage.FRAGMENT, sampler: { type: 'filtering' } }
      ]
    });
    this.uniformGroup = device.createBindGroup({
      layout: this.uniformLayout,
      entries: [{ binding: 0, resource: { buffer: this.buffers.uniform } }]
    });
    this.postGroup = null;
    this.sampler = device.createSampler({ magFilter: 'linear', minFilter: 'linear' });
  };

  GPURenderer.prototype.resize = function (w, h, dpr) {
    this.width = Math.max(1, Math.round(w));
    this.height = Math.max(1, Math.round(h));
    this.dpr = Math.min(dpr || 1, 2);
    var devW = Math.round(this.width * this.dpr);
    var devH = Math.round(this.height * this.dpr);
    if (this.canvas.width !== devW || this.canvas.height !== devH) {
      this.canvas.width = devW;
      this.canvas.height = devH;
    }
    if (this.sceneTexture) { this.sceneTexture.destroy(); }
    this.sceneTexture = this.device.createTexture({
      size: [devW, devH],
      format: this.format,
      usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.TEXTURE_BINDING
    });
    this.sceneView = this.sceneTexture.createView();
    this.postGroup = this.device.createBindGroup({
      layout: this.postLayout,
      entries: [
        { binding: 0, resource: { buffer: this.buffers.uniform } },
        { binding: 1, resource: this.sceneView },
        { binding: 2, resource: this.sampler }
      ]
    });
  };

  GPURenderer.prototype.render = function (view) {
    if (!this.device) return;
    var devW = this.canvas.width;
    var devH = this.canvas.height;

    // буфер униформы: viewProj(16) + time(16) + res(17,18) + anims(19)
    var ud = this.uniformData;
    ud.set(view.viewProj || new Float32Array(16), 0);
    ud[16] = view.time || 0;
    ud[17] = devW;
    ud[18] = devH;
    ud[19] = view.animsOn ? 1 : 0;
    this.device.queue.writeBuffer(this.buffers.uniform, 0, ud);

    var qCount = Math.min(view.quadCount || 0, this.maxQuads);
    if (qCount > 0 && view.quads) {
      this.device.queue.writeBuffer(this.buffers.quads, 0, view.quads.subarray(0, qCount * 9));
    }
    var lCount = Math.min(view.lineCount || 0, this.maxLines);
    if (lCount > 0 && view.lines) {
      this.device.queue.writeBuffer(this.buffers.lines, 0, view.lines.subarray(0, lCount * 8));
    }
    var pCount = Math.min(view.pointCount || 0, this.maxPoints);
    if (pCount > 0 && view.points) {
      this.device.queue.writeBuffer(this.buffers.points, 0, view.points.subarray(0, pCount * 8));
    }

    var encoder = this.device.createCommandEncoder();
    var pass = encoder.beginRenderPass({
      colorAttachments: [{
        view: this.sceneView,
        clearValue: { r: 0.039, g: 0.055, b: 0.071, a: 1 },
        loadOp: 'clear',
        storeOp: 'store'
      }]
    });
    pass.setViewport(0, 0, devW, devH, 1, 0);
    pass.setBindGroup(0, this.uniformGroup);
    pass.setPipeline(this.pipelines.bg);
    pass.draw(3);
    if (qCount > 0) {
      pass.setPipeline(this.pipelines.quad);
      pass.setVertexBuffer(0, this.buffers.quads);
      pass.setVertexBuffer(1, this.buffers.corners);
      pass.draw(6, qCount, 0, 0);
    }
    if (lCount > 0) {
      pass.setPipeline(this.pipelines.line);
      pass.setVertexBuffer(0, this.buffers.lines);
      pass.draw(lCount * 2, 1, 0, 0);
    }
    if (pCount > 0) {
      pass.setPipeline(this.pipelines.point);
      pass.setVertexBuffer(0, this.buffers.points);
      pass.draw(pCount, 1, 0, 0);
    }
    pass.end();

    var ctxPass = encoder.beginRenderPass({
      colorAttachments: [{
        view: this.ctx.getCurrentTexture().createView(),
        clearValue: { r: 0.039, g: 0.055, b: 0.071, a: 1 },
        loadOp: 'clear',
        storeOp: 'store'
      }]
    });
    ctxPass.setViewport(0, 0, devW, devH, 1, 0);
    ctxPass.setBindGroup(0, this.postGroup);
    ctxPass.setPipeline(this.pipelines.post);
    ctxPass.draw(3);
    ctxPass.end();
    this.device.queue.submit([encoder.finish()]);
  };

  GPURenderer.prototype.dispose = function () {
    if (this.sceneTexture) { this.sceneTexture.destroy(); this.sceneTexture = null; }
    this.device = null;
    this.pipelines = null;
    this.buffers = null;
  };

  LOS.GPURenderer = GPURenderer;
})(window);
