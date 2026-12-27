/*
 * engine/gl.js — WebGL2-бэкенд (фолбэк) mini-3D-движка LOS3D.
 * Обычный скрипт. Та же командная поверхность, что в engine/gpu.js:
 *   init() → Promise, resize(w,h,dpr), render(view), dispose()
 * view = { viewProj, quads, quadCount, lines, lineCount, points, pointCount, time, animsOn }
 * Инициирую: контекст webgl2, шейдеры GLSL ES 3.00, FBO для постобработки
 * (виньетка + сканлайны, статичные), instanced-квады, line-list, точки.
 */
(function (global) {
  'use strict';

  var LOS = global.LOS || {};
  global.LOS = LOS;

  LOS.GLBackend = {
    name: 'webgl2',
    label: 'Рендер: WebGL2 (fallback)',
    available: function () {
      return !!(global.HTMLCanvasElement && typeof global.HTMLCanvasElement.prototype.getContext === 'function');
    },
    // реальная проверка: есть ли webgl2-контекст
    canWebGL2: function (win) {
      var w = win || global;
      try {
        var c = w.document.createElement('canvas');
        return !!(c.getContext('webgl2'));
      } catch (e) {
        return false;
      }
    },
    create: function (canvas) { return new GLRenderer(canvas); }
  };

  // --- GLSL ES 3.00 ---------------------------------------------------------
  // instanced-квад: атрибуты per-instance (pos/size/color/kind) + per-vertex corner
  var QUAD_GLSL_FULL = [
    '#version 300 es',
    'precision highp float;',
    'uniform mat4 uVP;',
    'uniform vec2 uRes;',
    'in vec3 aPos;',
    'in float aSize;',
    'in vec4 aColor;',
    'in float aKind;',
    'in vec2 aCorner;',
    'out vec2 vUv;',
    'out vec4 vColor;',
    'flat out float vKind;',
    'void main() {',
    '  vec4 p = uVP * vec4(aPos, 1.0);',
    '  float w = max(p.w, 1.0);',
    '  vec2 ndc = p.xy / w;',
    '  vec2 off = aCorner * (aSize / w) * 1.35;',
    '  off.x *= uRes.x / max(uRes.y, 1.0);',
    '  gl_Position = vec4((ndc + off) * w, p.z, w);',
    '  vUv = aCorner * 0.5 + 0.5;',
    '  vColor = aColor;',
    '  vKind = aKind;',
    '}'
  ].join('\n');

  var QUAD_FRAG_GLSL = [
    '#version 300 es',
    'precision highp float;',
    'in vec2 vUv;',
    'in vec4 vColor;',
    'flat in float vKind;',
    'out vec4 frag;',
    'void main() {',
    '  float d = length(vUv - vec2(0.5)) * 2.0;',
    '  if (vKind > 0.5) {',
    '    float edge = smoothstep(0.55, 1.0, d);',
    '    frag = vec4(vColor.rgb, vColor.a * edge * edge);',
    '    return;',
    '  }',
    '  float glow = 1.0 - smoothstep(0.0, 1.0, d);',
    '  frag = vColor;',
    '  frag.a = frag.a * (0.35 + 0.65 * glow);',
    '}'
  ].join('\n');

  var LINE_GLSL = [
    '#version 300 es',
    'precision highp float;',
    'uniform mat4 uVP;',
    'in vec3 aPos;',
    'in vec4 aColor;',
    'out vec4 vColor;',
    'void main() {',
    '  gl_Position = uVP * vec4(aPos, 1.0);',
    '  vColor = aColor;',
    '}'
  ].join('\n');

  var LINE_FRAG_GLSL = [
    '#version 300 es',
    'precision highp float;',
    'in vec4 vColor;',
    'out vec4 frag;',
    'void main() { frag = vColor; }'
  ].join('\n');

  var POINT_GLSL = [
    '#version 300 es',
    'precision highp float;',
    'uniform mat4 uVP;',
    'in vec3 aPos;',
    'in float aSize;',
    'in vec4 aColor;',
    'out vec4 vColor;',
    'void main() {',
    '  vec4 p = uVP * vec4(aPos, 1.0);',
    '  gl_Position = p;',
    '  gl_PointSize = aSize * max(2.0, 900.0 / max(p.w, 1.0));',
    '  vColor = aColor;',
    '}'
  ].join('\n');

  var POINT_FRAG_GLSL = [
    '#version 300 es',
    'precision highp float;',
    'in vec4 vColor;',
    'out vec4 frag;',
    'void main() {',
    '  vec2 coord = gl_PointCoord.xy * 2.0 - 1.0;',
    '  float d = dot(coord, coord);',
    '  if (d > 1.0) { discard; }',
    '  float glow = 1.0 - d;',
    '  frag = vec4(vColor.rgb, vColor.a * glow * glow);',
    '}'
  ].join('\n');

  var BG_GLSL = [
    '#version 300 es',
    'precision highp float;',
    'uniform vec2 uRes;',
    'uniform float uTime;',
    'out vec4 frag;',
    'void main() {',
    '  vec2 uv = gl_FragCoord.xy / uRes;',
    '  vec3 col = vec3(0.039, 0.055, 0.071);',
    '  float gx = abs(fract(uv.x * uRes.x * 0.5) - 0.5);',
    '  float gy = abs(fract(uv.y * uRes.y * 0.5) - 0.5);',
    '  float grid = max(smoothstep(0.48, 0.5, gx), smoothstep(0.48, 0.5, gy));',
    '  col += vec3(0.05, 0.09, 0.12) * grid * 0.5;',
    '  float w = sin(uv.x * 6.0 + uTime * 0.4) * cos(uv.y * 5.0 - uTime * 0.3);',
    '  col += vec3(0.02, 0.05, 0.06) * (w * 0.5 + 0.5) * 0.35;',
    '  vec2 c = (uv - vec2(0.5)) * vec2(uRes.x / max(uRes.y, 1.0), 1.0);',
    '  col *= 1.0 - smoothstep(0.6, 1.3, length(c)) * 0.55;',
    '  frag = vec4(col, 1.0);',
    '}'
  ].join('\n');

  var POST_GLSL = [
    '#version 300 es',
    'precision highp float;',
    'uniform sampler2D uTex;',
    'uniform vec2 uRes;',
    'in vec2 vUv;',
    'out vec4 frag;',
    'void main() {',
    '  vec4 c = texture(uTex, vUv);',
    '  vec2 c2 = (vUv - vec2(0.5)) * vec2(uRes.x / max(uRes.y, 1.0), 1.0);',
    '  float vig = 1.0 - smoothstep(0.55, 1.15, length(c2)) * 0.7;',
    '  float scan = 0.94 + 0.06 * sin(vUv.y * uRes.y * 3.14159);',
    '  frag = vec4(c.rgb * vig * scan, 1.0);',
    '}'
  ].join('\n');

  var POST_VERT_GLSL = [
    '#version 300 es',
    'precision highp float;',
    'in vec2 aCorner;',
    'out vec2 vUv;',
    'void main() {',
    '  gl_Position = vec4(aCorner, 0.0, 1.0);',
    '  vUv = aCorner * 0.5 + 0.5;',
    '}'
  ].join('\n');

  // --- рендерер -------------------------------------------------------------
  function GLRenderer(canvas) {
    this.canvas = canvas;
    this.backend = 'webgl2';
    this.gl = null;
    this.width = 1;
    this.height = 1;
    this.dpr = 1;
    this.progs = null;
    this.bufs = null;
    this.fbo = null;
    this.tex = null;
    this.maxQuads = 512;
    this.maxLines = 2048;
    this.maxPoints = 1024;
    this.cornerBuf = null;
  }

  GLRenderer.prototype.init = function () {
    var self = this;
    return Promise.resolve().then(function () {
      var gl = self.canvas.getContext('webgl2', { antialias: false, alpha: false, depth: false, stencil: false, premultipliedAlpha: false });
      if (!gl) throw new Error('WebGL2: контекст не создан');
      self.gl = gl;
      self._build();
      return self;
    });
  };

  GLRenderer.prototype._compile = function (type, src) {
    var gl = this.gl;
    var sh = gl.createShader(type);
    gl.shaderSource(sh, src);
    gl.compileShader(sh);
    if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) {
      var log = gl.getShaderInfoLog(sh);
      gl.deleteShader(sh);
      throw new Error('Shader error: ' + log);
    }
    return sh;
  };

  GLRenderer.prototype._program = function (vertSrc, fragSrc, attribs) {
    var gl = this.gl;
    var vs = this._compile(gl.VERTEX_SHADER, vertSrc);
    var fs = this._compile(gl.FRAGMENT_SHADER, fragSrc);
    var p = gl.createProgram();
    gl.attachShader(p, vs);
    gl.attachShader(p, fs);
    for (var i = 0; i < attribs.length; i += 1) {
      gl.bindAttribLocation(p, i, attribs[i]);
    }
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) {
      var log = gl.getProgramInfoLog(p);
      gl.deleteProgram(p);
      throw new Error('Link error: ' + log);
    }
    gl.deleteShader(vs);
    gl.deleteShader(fs);
    return {
      program: p,
      loc: {
        uVP: gl.getUniformLocation(p, 'uVP'),
        uRes: gl.getUniformLocation(p, 'uRes'),
        uTime: gl.getUniformLocation(p, 'uTime'),
        uTex: gl.getUniformLocation(p, 'uTex')
      }
    };
  };

  GLRenderer.prototype._build = function () {
    var gl = this.gl;
    this.progs = {
      quad: this._program(QUAD_GLSL_FULL, QUAD_FRAG_GLSL, ['aPos', 'aSize', 'aColor', 'aKind', 'aCorner']),
      line: this._program(LINE_GLSL, LINE_FRAG_GLSL, ['aPos', 'aColor']),
      point: this._program(POINT_GLSL, POINT_FRAG_GLSL, ['aPos', 'aSize', 'aColor']),
      bg: this._program(BG_GLSL, BG_GLSL, []),
      post: this._program(POST_VERT_GLSL, POST_GLSL, ['aCorner'])
    };
    // bg-программа использует одни и те же шейдеры, но без атрибутов —
    // фон рисует fullscreen-треугольник через aCorner-буфер.
    // Упрощаем: для фона используем post-вершинный шейдер.
    this.progs.bg = this._program(POST_VERT_GLSL, BG_GLSL, ['aCorner']);
    this.bufs = {
      quads: gl.createBuffer(),
      lines: gl.createBuffer(),
      points: gl.createBuffer(),
      corner: gl.createBuffer()
    };
    var corners = new Float32Array([-1, -1, 1, -1, -1, 1, -1, 1, 1, -1, 1, 1]);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.bufs.corner);
    gl.bufferData(gl.ARRAY_BUFFER, corners, gl.STATIC_DRAW);
  };

  GLRenderer.prototype.resize = function (w, h, dpr) {
    var gl = this.gl;
    this.width = Math.max(1, Math.round(w));
    this.height = Math.max(1, Math.round(h));
    this.dpr = Math.min(dpr || 1, 2);
    var devW = Math.round(this.width * this.dpr);
    var devH = Math.round(this.height * this.dpr);
    if (this.canvas.width !== devW || this.canvas.height !== devH) {
      this.canvas.width = devW;
      this.canvas.height = devH;
    }
    if (this.fbo) {
      gl.deleteFramebuffer(this.fbo);
      gl.deleteTexture(this.tex);
    }
    this.tex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, this.tex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, devW, devH, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    this.fbo = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.fbo);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, this.tex, 0);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  };

  GLRenderer.prototype.render = function (view) {
    var gl = this.gl;
    if (!gl) return;
    var devW = this.canvas.width;
    var devH = this.canvas.height;

    gl.bindFramebuffer(gl.FRAMEBUFFER, this.fbo);
    gl.viewport(0, 0, devW, devH);
    gl.clearColor(0.039, 0.055, 0.071, 1);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.disable(gl.BLEND);
    gl.disable(gl.DEPTH_TEST);

    // фон
    gl.useProgram(this.progs.bg.program);
    gl.uniform2f(this.progs.bg.loc.uRes, devW, devH);
    gl.uniform1f(this.progs.bg.loc.uTime, view.time || 0);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.bufs.corner);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    gl.drawArrays(gl.TRIANGLES, 0, 3);

    // instanced-квады (узлы/волны)
    var qCount = Math.min(view.quadCount || 0, this.maxQuads);
    if (qCount > 0 && view.quads) {
      gl.useProgram(this.progs.quad.program);
      gl.uniformMatrix4fv(this.progs.quad.loc.uVP, false, view.viewProj);
      gl.uniform2f(this.progs.quad.loc.uRes, devW, devH);
      gl.bindBuffer(gl.ARRAY_BUFFER, this.bufs.quads);
      gl.bufferData(gl.ARRAY_BUFFER, view.quads.subarray(0, qCount * 9), gl.DYNAMIC_DRAW);
      var stride = 36;
      gl.enableVertexAttribArray(0);
      gl.vertexAttribPointer(0, 3, gl.FLOAT, false, stride, 0);
      gl.enableVertexAttribArray(1);
      gl.vertexAttribPointer(1, 1, gl.FLOAT, false, stride, 12);
      gl.enableVertexAttribArray(2);
      gl.vertexAttribPointer(2, 4, gl.FLOAT, false, stride, 16);
      gl.enableVertexAttribArray(3);
      gl.vertexAttribPointer(3, 1, gl.FLOAT, false, stride, 32);
      gl.enableVertexAttribArray(4);
      gl.vertexAttribPointer(4, 2, gl.FLOAT, false, 8, 0);
      gl.vertexAttribDivisor(4, 0);
      gl.drawArraysInstanced(gl.TRIANGLES, 0, 6, qCount);
    }

    // линии (связи/лучи)
    var lCount = Math.min(view.lineCount || 0, this.maxLines);
    if (lCount > 0 && view.lines) {
      gl.useProgram(this.progs.line.program);
      gl.uniformMatrix4fv(this.progs.line.loc.uVP, false, view.viewProj);
      gl.bindBuffer(gl.ARRAY_BUFFER, this.bufs.lines);
      gl.bufferData(gl.ARRAY_BUFFER, view.lines.subarray(0, lCount * 8), gl.DYNAMIC_DRAW);
      gl.enableVertexAttribArray(0);
      gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 32, 0);
      gl.enableVertexAttribArray(1);
      gl.vertexAttribPointer(1, 4, gl.FLOAT, false, 32, 16);
      gl.drawArrays(gl.LINES, 0, lCount * 2);
    }

    // точки (пакеты/частицы) — additive
    var pCount = Math.min(view.pointCount || 0, this.maxPoints);
    if (pCount > 0 && view.points) {
      gl.useProgram(this.progs.point.program);
      gl.uniformMatrix4fv(this.progs.point.loc.uVP, false, view.viewProj);
      gl.bindBuffer(gl.ARRAY_BUFFER, this.bufs.points);
      gl.bufferData(gl.ARRAY_BUFFER, view.points.subarray(0, pCount * 8), gl.DYNAMIC_DRAW);
      gl.enableVertexAttribArray(0);
      gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 32, 0);
      gl.enableVertexAttribArray(1);
      gl.vertexAttribPointer(1, 1, gl.FLOAT, false, 32, 12);
      gl.enableVertexAttribArray(2);
      gl.vertexAttribPointer(2, 4, gl.FLOAT, false, 32, 16);
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.ONE, gl.ONE);
      gl.drawArrays(gl.POINTS, 0, pCount);
      gl.disable(gl.BLEND);
    }

    // постобработка → экран
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, devW, devH);
    gl.useProgram(this.progs.post.program);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.tex);
    gl.uniform1i(this.progs.post.loc.uTex, 0);
    gl.uniform2f(this.progs.post.loc.uRes, devW, devH);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.bufs.corner);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  };

  GLRenderer.prototype.dispose = function () {
    var gl = this.gl;
    if (!gl) return;
    if (this.fbo) { gl.deleteFramebuffer(this.fbo); this.fbo = null; }
    if (this.tex) { gl.deleteTexture(this.tex); this.tex = null; }
    Object.keys(this.bufs).forEach(function (k) {
      if (this.bufs[k]) gl.deleteBuffer(this.bufs[k]);
    }, this);
    this.gl = null;
  };

  LOS.GLRenderer = GLRenderer;
})(window);
