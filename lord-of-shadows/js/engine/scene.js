/*
 * engine/scene.js — лёгкий граф сцены LOS3D + орбитальная камера.
 * Узлы (квад-спрайты), связи (line-list), пакеты/частицы (точки), волны (кольцо-квад).
 * Камера: orbit — drag-вращение, wheel-зум, dblclick-фокус на узле.
 * scene.buildView() собирает view для backendа: instanced-квады, линии, точки,
 * viewProj-матрица; culling по фрустуму (узлы/частицы за пределами — не рисуются).
 * Анимации ВЫКЛ → пакеты/волны/лучи/дрейф не симулируются и не рисуются.
 */
(function (global) {
  'use strict';

  var LOS = global.LOS || {};
  global.LOS = LOS;

  var DATA = global.LOS_DATA;
  var ENG = DATA.engine;
  var COLORS = ENG.colors;

  function hexToRgb(hex) {
    var h = hex.replace('#', '');
    return [
      parseInt(h.substring(0, 2), 16) / 255,
      parseInt(h.substring(2, 4), 16) / 255,
      parseInt(h.substring(4, 6), 16) / 255
    ];
  }

  var PALETTE = {};
  Object.keys(COLORS).forEach(function (k) { PALETTE[k] = hexToRgb(COLORS[k]); });

  // --- матрицы 4x4 (列-major, как в WebGL) -----------------------------------
  function mat4Identity() {
    return new Float32Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]);
  }

  function mat4Multiply(a, b) {
    var out = new Float32Array(16);
    for (var c = 0; c < 4; c += 1) {
      for (var r = 0; r < 4; r += 1) {
        out[c * 4 + r] =
          a[0 * 4 + r] * b[c * 4 + 0] +
          a[1 * 4 + r] * b[c * 4 + 1] +
          a[2 * 4 + r] * b[c * 4 + 2] +
          a[3 * 4 + r] * b[c * 4 + 3];
      }
    }
    return out;
  }

  function mat4Perspective(fovy, aspect, near, far) {
    var f = 1 / Math.tan(fovy / 2);
    var out = new Float32Array(16);
    out[0] = f / aspect;
    out[5] = f;
    out[10] = (far + near) / (near - far);
    out[11] = -1;
    out[14] = (2 * far * near) / (near - far);
    return out;
  }

  function mat4LookAt(eye, target, up) {
    var zx = eye[0] - target[0], zy = eye[1] - target[1], zz = eye[2] - target[2];
    var len = Math.sqrt(zx * zx + zy * zy + zz * zz) || 1;
    zx /= len; zy /= len; zz /= len;
    var xx = up[1] * zz - up[2] * zy;
    var xy = up[2] * zx - up[0] * zz;
    var xz = up[0] * zy - up[1] * zx;
    len = Math.sqrt(xx * xx + xy * xy + xz * xz) || 1;
    xx /= len; xy /= len; xz /= len;
    var yx = zy * xz - zz * xy;
    var yy = zz * xx - zx * xz;
    var yz = zx * xy - zy * xx;
    var out = new Float32Array(16);
    out[0] = xx; out[1] = yx; out[2] = zx; out[3] = 0;
    out[4] = xy; out[5] = yy; out[6] = zy; out[7] = 0;
    out[8] = xz; out[9] = yz; out[10] = zz; out[11] = 0;
    out[12] = -(xx * eye[0] + xy * eye[1] + xz * eye[2]);
    out[13] = -(yx * eye[0] + yy * eye[1] + yz * eye[2]);
    out[14] = -(zx * eye[0] + zy * eye[1] + zz * eye[2]);
    out[15] = 1;
    return out;
  }

  // --- камера ----------------------------------------------------------------
  function Camera() {
    var c = ENG.camera;
    this.fov = (c.fov * Math.PI) / 180;
    this.near = c.near;
    this.far = c.far;
    this.minDist = c.minDist;
    this.maxDist = c.maxDist;
    this.target = [0, 0, -300];
    this.dist = c.startDist;
    this.yaw = 0.6;
    this.pitch = 0.35;
    this._mode = 'fit';
    this.viewProj = mat4Identity();
  }

  Camera.prototype.eye = function () {
    var cp = Math.cos(this.pitch);
    return [
      this.target[0] + this.dist * cp * Math.sin(this.yaw),
      this.target[1] + this.dist * Math.sin(this.pitch),
      this.target[2] + this.dist * cp * Math.cos(this.yaw)
    ];
  };

  Camera.prototype.update = function (aspect) {
    var eye = this.eye();
    var view = mat4LookAt(eye, this.target, [0, 1, 0]);
    var proj = mat4Perspective(this.fov, aspect, this.near, this.far);
    this.viewProj = mat4Multiply(proj, view);
    this.eyePos = eye;
    return this.viewProj;
  };

  Camera.prototype.rotate = function (dx, dy) {
    this.yaw -= dx * 0.005;
    this.pitch += dy * 0.005;
    this.pitch = Math.max(-1.3, Math.min(1.3, this.pitch));
  };

  Camera.prototype.zoom = function (deltaY) {
    this.dist *= Math.exp(deltaY * 0.0012);
    this.dist = Math.max(this.minDist, Math.min(this.maxDist, this.dist));
  };

  Camera.prototype.focusOn = function (point) {
    this.target = [point[0], point[1], point[2]];
    this.dist = Math.max(this.minDist, Math.min(this.maxDist, this.dist * 0.6));
    this._mode = 'manual';
  };

  // Подгонка камеры под bounding-sphere видимых+owned узлов с отступом.
  // cam: fit|manual
  Camera.prototype.fitTo = function (nodes, margin) {
    if (!nodes || !nodes.length) return;
    var m = margin === undefined ? 0.15 : margin;
    var cx = 0, cy = 0, cz = 0, n = 0;
    for (var i = 0; i < nodes.length; i += 1) {
      var p = nodes[i];
      if (p.hidden || !p.visible) continue;
      cx += p.x; cy += p.y; cz += p.z; n += 1;
    }
    if (!n) return;
    cx /= n; cy /= n; cz /= n;
    var radius = 0;
    for (var j = 0; j < nodes.length; j += 1) {
      var q = nodes[j];
      if (q.hidden || !q.visible) continue;
      var dx = q.x - cx, dy = q.y - cy, dz = q.z - cz;
      var r = Math.sqrt(dx * dx + dy * dy + dz * dz);
      if (r > radius) radius = r;
    }
    radius = Math.max(radius, 1);
    var halfFov = this.fov / 2;
    var distV = radius / Math.sin(halfFov) * (1 + m);
    this.target = [cx, cy, cz];
    this.dist = Math.max(this.minDist, Math.min(this.maxDist, distV));
    this.yaw = 0.6;
    this.pitch = 0.35;
    this._mode = 'fit';
  };

  // --- граф сцены ------------------------------------------------------------
  function Scene() {
    this.nodes = [];        // {id, kind, name, x,y,z, owned, hidden, visible, capturing, income, kindLabel}
    this.links = [];        // {a, b, trunk, idA, idB}
    this.packets = [];      // {link, t, speed}
    this.waves = [];        // {x,y,z, r, maxR, life, color}
    this.particles = [];    // {x,y,z, vx,vy,vz, size, color}
    this.rays = [];         // {x1,y1,z1, x2,y2,z2, life, color}
    this.vfx = [];          // {x,y,z, vx,vy,vz, size, color, alpha, life, kind}
    this.nodeIndex = {};
    this._linkIndex = {};
  }

  Scene.prototype.addNode = function (n) {
    this.nodes.push(n);
    this.nodeIndex[n.id] = n;
  };

  Scene.prototype.addLink = function (a, b, trunk) {
    var link = { a: a, b: b, trunk: !!trunk, idA: a.id, idB: b.id };
    this.links.push(link);
    return link;
  };

  Scene.prototype.getNode = function (id) { return this.nodeIndex[id]; };

  // количество видимых (не скрытых) узлов в сцене
  Scene.prototype.visibleNodes = function () {
    var c = 0;
    for (var i = 0; i < this.nodes.length; i += 1) {
      if (!this.nodes[i].hidden && this.nodes[i].visible) c += 1;
    }
    return c;
  };

  // координаты видимых узлов (для камеры-фита и теста)
  Scene.prototype.visibleNodeList = function () {
    var out = [];
    for (var i = 0; i < this.nodes.length; i += 1) {
      if (!this.nodes[i].hidden && this.nodes[i].visible) out.push(this.nodes[i]);
    }
    return out;
  };

  // Построение view: instanced-квады (x,y,z,size,r,g,b,a,kind), линии, точки.
  Scene.prototype.buildView = function (camera, time, animsOn, hoverNode, viewport, selectedNode) {
    var quads = new Float32Array(512 * 9);
    var quadCount = 0;
    var lines = new Float32Array(2048 * 8);
    var lineCount = 0;
    var points = new Float32Array(1024 * 8);
    var pointCount = 0;
    var nodesDrawn = 0;

    var baseSize = ENG.geometry.nodeBase;
    var vp = camera.viewProj;
    var aspect = 1;
    if (viewport && viewport.w && viewport.h) {
      aspect = viewport.w / viewport.h;
    } else {
      aspect = 1.6;
    }

    // кулинг по фрустуму: точки в clip-пространстве
    function inFrustum(x, y, z, margin) {
      var cx = vp[0] * x + vp[4] * y + vp[8] * z + vp[12];
      var cy = vp[1] * x + vp[5] * y + vp[9] * z + vp[13];
      var cw = vp[3] * x + vp[7] * y + vp[11] * z + vp[15];
      if (cw <= 0.01) return false;
      var nx = cx / cw, ny = cy / cw;
      return Math.abs(nx) < 1.6 + margin && Math.abs(ny) < 1.6 + margin;
    }

    // размер глифа на экране в px (при наличии viewport); для culling
    function screenRadius(x, y, z, size) {
      var cw = vp[3] * x + vp[7] * y + vp[11] * z + vp[15];
      if (cw <= 0.01) return 0;
      var h = viewport && viewport.h ? viewport.h : 720;
      var tanHalf = Math.tan(camera.fov / 2);
      return (size * 0.5 * h) / (2 * cw * tanHalf);
    }

    // --- узлы (захваченные → машинные глифы: корпус + экран + ядро) --------
    for (var i = 0; i < this.nodes.length; i += 1) {
      var n = this.nodes[i];
      if (n.hidden || !n.visible) continue;
      var size = baseSize;
      if (n.kind === 'switch') size = baseSize * 1.3;
      if (n.kind === 'isp') size = baseSize * 1.7;
      if (hoverNode === n) { size *= 1.4; }
      if (selectedNode === n) { size *= 1.6; }
      // culling: фрустум + минимальный размер на экране (≥10px при известном viewport).
      // Захваченные (owned) узлы — ваша территория: culling по размеру не применяем,
      // они всегда видны (если в фрустоме).
      if (!inFrustum(n.x, n.y, n.z, 0.6)) continue;
      if (viewport && viewport.w && viewport.h && !n.owned) {
        var sr = screenRadius(n.x, n.y, n.z, size);
        if (sr < 10) continue;
      }
      nodesDrawn += 1;

      if (n.owned) {
        // корпус (офлайн — серый и тусклый, v1.1.8)
        var bodyC = n.offline ? PALETTE.offline : PALETTE.owned;
        var q = quadCount * 9;
        quads[q] = n.x; quads[q + 1] = n.y; quads[q + 2] = n.z;
        quads[q + 3] = size;
        quads[q + 4] = bodyC[0]; quads[q + 5] = bodyC[1]; quads[q + 6] = bodyC[2];
        quads[q + 7] = n.lost ? 0.5 : (n.offline ? 0.35 : 0.85);
        quads[q + 8] = 0; // kind 0 — сплошной quad с glow
        quadCount += 1;
        // светящийся экран (ближе к зрителю; офлайн — серый экран)
        var scrC = n.offline ? PALETTE.offline : PALETTE.screen;
        var sz = size * 0.62;
        var q2 = quadCount * 9;
        quads[q2] = n.x; quads[q2 + 1] = n.y; quads[q2 + 2] = n.z + size * 0.5;
        quads[q2 + 3] = sz;
        quads[q2 + 4] = scrC[0]; quads[q2 + 5] = scrC[1]; quads[q2 + 6] = scrC[2];
        quads[q2 + 7] = n.quiet && n.quiet > 0 ? 0.25 : (n.lost ? 0.4 : (n.offline ? 0.18 : 0.9));
        quads[q2 + 8] = 0;
        quadCount += 1;
        // ядро червя — точка (офлайн — приглушено: червя на выключенной машине нет)
        var coreC = n.offline ? PALETTE.offline : PALETTE.core;
        var pnt = pointCount * 8;
        points[pnt] = n.x; points[pnt + 1] = n.y; points[pnt + 2] = n.z + size * 0.5;
        points[pnt + 3] = 10;
        points[pnt + 4] = coreC[0]; points[pnt + 5] = coreC[1]; points[pnt + 6] = coreC[2]; points[pnt + 7] = n.offline ? 0.25 : 0.95;
        pointCount += 1;
        // lost — красный крест-щит (корпус в lost-цвете)
        if (n.lost) {
          var lostC = PALETTE.lost;
          quads[q + 4] = lostC[0]; quads[q + 5] = lostC[1]; quads[q + 6] = lostC[2];
        }
      } else {
        // свободный / захватываемый / isp — прежний контур-корпус
        var colorKey = n.offline ? 'offline' : (n.capturing ? 'capturing' : (n.lost ? 'lost' : 'free'));
        if (n.kind === 'isp' && !n.owned && !n.offline) colorKey = 'isp';
        if (n.kind === 'ring') colorKey = n.owned ? 'owned' : 'ring';
        var c = PALETTE[colorKey];
        var q = quadCount * 9;
        quads[q] = n.x; quads[q + 1] = n.y; quads[q + 2] = n.z;
        quads[q + 3] = size;
        quads[q + 4] = c[0]; quads[q + 5] = c[1]; quads[q + 6] = c[2];
        quads[q + 7] = n.capturing ? 0.8 : 0.6;
        quads[q + 8] = 0; // kind 0 — сплошной quad с glow
        quadCount += 1;
      }
    }

    // --- волны (распаковка кольца / захват) ---------------------------------
    for (var w = 0; w < this.waves.length; w += 1) {
      var wv = this.waves[w];
      if (!animsOn) continue;
      if (!inFrustum(wv.x, wv.y, wv.z, 1.2)) continue;
      var prog = wv.life / wv.maxLife;
      var r = wv.r + (wv.maxR - wv.r) * prog;
      var cw = PALETTE.wave;
      var q2 = quadCount * 9;
      quads[q2] = wv.x; quads[q2 + 1] = wv.y; quads[q2 + 2] = wv.z;
      quads[q2 + 3] = r * 2;
      quads[q2 + 4] = cw[0]; quads[q2 + 5] = cw[1]; quads[q2 + 6] = cw[2];
      quads[q2 + 7] = (1 - prog) * 0.8;
      quads[q2 + 8] = 1; // kind 1 — кольцо (edge)
      quadCount += 1;
    }

    // --- связи -------------------------------------------------------------
    var linkColor = PALETTE.link;
    var linkOwned = PALETTE.linkOwned;
    var linkTrunk = PALETTE.linkTrunk;
    var linkSelected = [0.2, 1.0, 1.0];  // cyan — выделенный узел (3D)
    for (var li = 0; li < this.links.length; li += 1) {
      var link = this.links[li];
      var na = this.nodeIndex[link.idA];
      var nb = this.nodeIndex[link.idB];
      if (!na || !nb || na.hidden || nb.hidden || !na.visible || !nb.visible) continue;
      var bothOwned = na.owned && nb.owned;
      var selectedLink = selectedNode && (na === selectedNode || nb === selectedNode);
      var c2 = selectedLink ? linkSelected : (bothOwned ? linkOwned : (link.trunk ? linkTrunk : linkColor));
      var alpha = selectedLink ? 1 : (bothOwned ? 0.8 : (link.trunk ? 0.55 : 0.35));
      var lc = li * 8;
      lines[lc] = na.x; lines[lc + 1] = na.y; lines[lc + 2] = na.z;
      lines[lc + 3] = c2[0]; lines[lc + 4] = c2[1]; lines[lc + 5] = c2[2]; lines[lc + 6] = alpha; lines[lc + 7] = 0;
      var lc2 = (li * 2 + 1) * 8;
      lines[lc2] = nb.x; lines[lc2 + 1] = nb.y; lines[lc2 + 2] = nb.z;
      lines[lc2 + 3] = c2[0]; lines[lc2 + 4] = c2[1]; lines[lc2 + 5] = c2[2]; lines[lc2 + 6] = alpha; lines[lc2 + 7] = 0;
      lineCount += 1;
    }

    // --- лучи (захват/скан) ------------------------------------------------
    for (var r = 0; r < this.rays.length; r += 1) {
      var ray = this.rays[r];
      if (!animsOn) continue;
      var rc = PALETTE.ray;
      var la = r * 2 * 8;
      lines[la] = ray.x1; lines[la + 1] = ray.y1; lines[la + 2] = ray.z1;
      lines[la + 3] = rc[0]; lines[la + 4] = rc[1]; lines[la + 5] = rc[2];
      lines[la + 6] = ray.life / ray.maxLife; lines[la + 7] = 0;
      var lb = (r * 2 + 1) * 8;
      lines[lb] = ray.x2; lines[lb + 1] = ray.y2; lines[lb + 2] = ray.z2;
      lines[lb + 3] = rc[0]; lines[lb + 4] = rc[1]; lines[lb + 5] = rc[2];
      lines[lb + 6] = ray.life / ray.maxLife; lines[lb + 7] = 0;
      lineCount += 1;
    }

    // --- пакеты + частицы --------------------------------------------------
    if (animsOn) {
      for (var p = 0; p < this.packets.length; p += 1) {
        var pk = this.packets[p];
        var pn = this.nodeIndex[pk.a];
        var pp = this.nodeIndex[pk.b];
        if (!pn || !pp || pn.hidden || pp.hidden) continue;
        if (!inFrustum((pn.x + pp.x) * 0.5, (pn.y + pp.y) * 0.5, (pn.z + pp.z) * 0.5, 0.8)) continue;
        var pc = PALETTE.packet;
        var pt = pk.t;
        var px = pn.x + (pp.x - pn.x) * pt;
        var py = pn.y + (pp.y - pn.y) * pt;
        var pz = pn.z + (pp.z - pn.z) * pt;
        var pi = pointCount * 8;
        points[pi] = px; points[pi + 1] = py; points[pi + 2] = pz;
        points[pi + 3] = 7;
        points[pi + 4] = pc[0]; points[pi + 5] = pc[1]; points[pi + 6] = pc[2]; points[pi + 7] = 0.9;
        pointCount += 1;
      }
      for (var pa = 0; pa < this.particles.length; pa += 1) {
        var part = this.particles[pa];
        if (!inFrustum(part.x, part.y, part.z, 0.5)) continue;
        var ppc = part.color;
        var ppr = pointCount * 8;
        points[ppr] = part.x; points[ppr + 1] = part.y; points[ppr + 2] = part.z;
        points[ppr + 3] = part.size;
        points[ppr + 4] = ppc[0]; points[ppr + 5] = ppc[1]; points[ppr + 6] = ppc[2]; points[ppr + 7] = part.alpha;
        pointCount += 1;
      }
      for (var va = 0; va < this.vfx.length; va += 1) {
        var vfx = this.vfx[va];
        if (vfx.life <= 0) continue;
        if (!inFrustum(vfx.x, vfx.y, vfx.z, 0.7)) continue;
        var vpc = vfx.color;
        var valpha = vfx.alpha * (vfx.life / vfx.maxLife);
        var vpr = pointCount * 8;
        points[vpr] = vfx.x; points[vpr + 1] = vfx.y; points[vpr + 2] = vfx.z;
        points[vpr + 3] = vfx.size;
        points[vpr + 4] = vpc[0]; points[vpr + 5] = vpc[1]; points[vpr + 6] = vpc[2]; points[vpr + 7] = valpha;
        pointCount += 1;
      }
    }

    return {
      viewProj: camera.viewProj,
      quads: quads,
      quadCount: quadCount,
      lines: lines,
      lineCount: lineCount,
      points: points,
      pointCount: pointCount,
      nodesDrawn: nodesDrawn,
      time: animsOn ? time : 0,
      animsOn: animsOn
    };
  };

  // --- симуляция анимаций (ВЫКЛ → не вызывать) ------------------------------
  Scene.prototype.update = function (dt, animsOn) {
    if (!animsOn) return;
    var i;
    for (i = 0; i < this.packets.length; i += 1) {
      var pk = this.packets[i];
      pk.t += dt * pk.speed;
      if (pk.t >= 1) pk.t -= 1;
    }
    for (i = 0; i < this.waves.length; i += 1) {
      var wv = this.waves[i];
      wv.life += dt;
      wv.r = wv.r + (wv.maxR - wv.r) * Math.min(1, dt * 2);
    }
    this.waves = this.waves.filter(function (w) { return w.life < w.maxLife; });
    for (i = 0; i < this.rays.length; i += 1) {
      this.rays[i].life -= dt;
    }
    this.rays = this.rays.filter(function (r) { return r.life > 0; });
    for (i = 0; i < this.vfx.length; i += 1) {
      var v = this.vfx[i];
      v.x += v.vx * dt;
      v.y += v.vy * dt;
      v.z += v.vz * dt;
      v.life -= dt;
    }
    this.vfx = this.vfx.filter(function (v) { return v.life > 0; });
    for (i = 0; i < this.particles.length; i += 1) {
      var part = this.particles[i];
      part.x += part.vx * dt;
      part.y += part.vy * dt;
      part.z += part.vz * dt;
      part.alpha = 0.5 + 0.5 * Math.sin((part.x + part.z) * 0.01);
    }
  };

  Scene.prototype.spawnWave = function (x, y, z, maxR, color) {
    this.waves.push({ x: x, y: y, z: z, r: 4, maxR: maxR, life: 0, maxLife: 1.6, color: color || 'wave' });
  };

  Scene.prototype.spawnRay = function (x1, y1, z1, x2, y2, z2) {
    this.rays.push({ x1: x1, y1: y1, z1: z1, x2: x2, y2: y2, z2: z2, life: 0.6, maxLife: 0.6 });
  };

  // --- VFX-аспахи (искры дренажа, пульс «заметил», glitch, шиммер декодера) --
  Scene.prototype.spawnDrainSparks = function (x, y, z, size) {
    var n = 8 + Math.floor(Math.random() * 4);
    for (var i = 0; i < n; i += 1) {
      this.vfx.push({
        x: x, y: y, z: z + size * 0.5,
        vx: (Math.random() - 0.5) * 8,
        vy: (Math.random() - 0.5) * 8,
        vz: Math.random() * 6,
        size: 2 + Math.random() * 3,
        color: PALETTE.spark,
        alpha: 1,
        life: 0.5 + Math.random() * 0.4,
        maxLife: 0.9,
        kind: 'spark'
      });
    }
  };

  Scene.prototype.spawnNoticePulse = function (x, y, z, size) {
    this.vfx.push({
      x: x, y: y, z: z,
      vx: 0, vy: 0, vz: 0,
      size: size,
      color: PALETTE.lost,
      alpha: 1,
      life: 0.8,
      maxLife: 0.8,
      kind: 'pulse'
    });
  };

  Scene.prototype.spawnGlitch = function (x, y, z, size) {
    for (var i = 0; i < 12; i += 1) {
      this.vfx.push({
        x: x + (Math.random() - 0.5) * size * 2,
        y: y + (Math.random() - 0.5) * size * 2,
        z: z + (Math.random() - 0.5) * size * 2,
        vx: (Math.random() - 0.5) * 16,
        vy: (Math.random() - 0.5) * 16,
        vz: (Math.random() - 0.5) * 16,
        size: 3 + Math.random() * 4,
        color: PALETTE.spark,
        alpha: 1,
        life: 0.6 + Math.random() * 0.3,
        maxLife: 0.9,
        kind: 'glitch'
      });
    }
  };

  Scene.prototype.spawnDecodeShimmer = function (x, y, z, size) {
    this.vfx.push({
      x: x, y: y, z: z,
      vx: 0, vy: 0, vz: 0,
      size: size,
      color: PALETTE.packet,
      alpha: 1,
      life: 0.8,
      maxLife: 0.8,
      kind: 'shimmer'
    });
  };

  Scene.prototype.initParticles = function () {
    var count = ENG.geometry.particleCount;
    this.particles = [];
    for (var i = 0; i < count; i += 1) {
      this.particles.push({
        x: (Math.random() - 0.5) * 1600,
        y: (Math.random() - 0.5) * 1200,
        z: (Math.random() - 0.5) * 1600 - 300,
        vx: (Math.random() - 0.5) * 12,
        vy: (Math.random() - 0.5) * 8,
        vz: (Math.random() - 0.5) * 12,
        size: 2 + Math.random() * 4,
        color: PALETTE.particle,
        alpha: 0.5
      });
    }
  };

  Scene.prototype.initPackets = function () {
    var per = ENG.geometry.packetPerLink;
    this.packets = [];
    for (var i = 0; i < this.links.length; i += 1) {
      var link = this.links[i];
      for (var j = 0; j < per; j += 1) {
        this.packets.push({
          a: link.idA,
          b: link.idB,
          t: Math.random(),
          speed: 0.12 + Math.random() * 0.1
        });
      }
    }
  };

  LOS.Camera = Camera;
  LOS.Scene = Scene;
  LOS.mat4 = { identity: mat4Identity, multiply: mat4Multiply, perspective: mat4Perspective, lookAt: mat4LookAt };
  LOS.palette = PALETTE;

  // --- плоский 2D-фолбэк рендерер (без постобработки) --------------------------
  // Вызывается, когда ни WebGPU, ни WebGL2 недоступны. Рисует сеть на canvas 2D:
  // узлы — точки, связи — линии. Проекция: простой orthographic по x/z.
  function Flat2DRenderer() {
    this.ctx = null;
    this.w = 0;
    this.h = 0;
    this.scale = 1;
    this.ox = 0;
    this.oy = 0;
  }

  Flat2DRenderer.create = function (canvas) {
    return new Flat2DRenderer();
  };

  Flat2DRenderer.prototype.init = function () {
    var self = this;
    return new Promise(function (resolve) {
      self.canvas = self.canvas; // запоминаем
      // ctx создаётся из переданного canvas в resize/render
      resolve(self);
    });
  };

  Flat2DRenderer.prototype.resize = function (w, h, dpr) {
    this.w = w;
    this.h = h;
    this.dpr = dpr || 1;
    this._fit();
  };

  // подгонка масштаба под точки сети
  Flat2DRenderer.prototype._fit = function () {
    if (!LOS.ui.scene) return;
    var nodes = LOS.ui.scene.nodes;
    if (!nodes.length) return;
    var minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
    for (var i = 0; i < nodes.length; i += 1) {
      var n = nodes[i];
      if (n.hidden || n.visible === false) continue;
      if (n.x < minX) minX = n.x;
      if (n.x > maxX) maxX = n.x;
      if (n.z < minZ) minZ = n.z;
      if (n.z > maxZ) maxZ = n.z;
    }
    var spanX = (maxX - minX) || 1;
    var spanZ = (maxZ - minZ) || 1;
    var scaleX = (this.w * 0.7) / spanX;
    var scaleZ = (this.h * 0.7) / spanZ;
    this.scale = Math.min(scaleX, scaleZ);
    this.ox = (this.w - (minX + maxX) * this.scale) / 2;
    this.oy = this.h - (this.scale * (minZ + maxZ)) / 2;
  };

  // px/py: проекция world(x,z) → canvas
  Flat2DRenderer.prototype._px = function (x, z) {
    return [x * this.scale + this.ox, this.oy - z * this.scale];
  };

  Flat2DRenderer.prototype.render = function (view) {
    var ctx = this._ctx();
    if (!ctx) return;
    var self = this;
    ctx.clearRect(0, 0, this.w, this.h);
    var scene = LOS.ui.scene;
    if (!scene) return;
    this._fit();
    var dpr = this.dpr || 1;

    // связь: линии
    ctx.lineWidth = 1.5 * dpr;
    var links = scene.links;
    for (var li = 0; li < links.length; li += 1) {
      var lk = links[li];
      var na = scene.getNode(lk.idA);
      var nb = scene.getNode(lk.idB);
      if (!na || !nb) continue;
      if (na.hidden || nb.hidden) continue;
      var p1 = self._px(na.x, na.z);
      var p2 = self._px(nb.x, nb.z);
      ctx.strokeStyle = 'rgba(120,180,200,0.35)';
      ctx.beginPath();
      ctx.moveTo(p1[0], p1[1]);
      ctx.lineTo(p2[0], p2[1]);
      ctx.stroke();
    }

    // узлы: точки
    for (var i = 0; i < scene.nodes.length; i += 1) {
      var n = scene.nodes[i];
      if (n.hidden || n.visible === false) continue;
      var p = self._px(n.x, n.z);
      var col;
      if (n.offline) col = '#77808a';
      else if (n.owned) col = '#3fd27a';
      else if (n.capturing) col = '#f5b942';
      else if (n.kind === 'isp') col = '#7aa2ff';
      else if (n.kind === 'ring') col = '#9a7bff';
      else col = '#6a7080';
      var r = (n.kind === 'isp' ? 7 : n.kind === 'switch' ? 5 : 4) * dpr;
      if (LOS.ui.hoverNode === n) r *= 1.4;
      ctx.fillStyle = col;
      ctx.beginPath();
      ctx.arc(p[0], p[1], Math.max(r, 4), 0, Math.PI * 2);
      ctx.fill();
      // подписи узлов рисуются DOM-оверлеем (.node-labels, id узла ВСЕГДА)
    }
  };

  Flat2DRenderer.prototype._ctx = function () {
    if (this._ctxCache && this._canvas === LOS.ui.canvas) {
      return this._ctxCache;
    }
    this._canvas = LOS.ui.canvas;
    this._ctxCache = LOS.ui.canvas.getContext('2d');
    return this._ctxCache;
  };

  LOS.Flat2DRenderer = Flat2DRenderer;

  // --- GuaranteedLayer: 2D-слой, который ВСЕГДА рисует сеть поверх любого 3D ----
  // Не зависит от WebGPU/WebGL2. Всегда поднимается в любом браузере.
  function GuaranteedLayer(canvas2d) {
    this.canvas = canvas2d;
    this.ctx = canvas2d ? canvas2d.getContext('2d') : null;
    this.w = 0; this.h = 0; this.dpr = 1;
  }

  GuaranteedLayer.prototype.resize = function (w, h, dpr) {
    this.w = w * dpr; this.h = h * dpr; this.dpr = dpr || 1;
    if (this.canvas) {
      this.canvas.width = this.w;
      this.canvas.height = this.h;
      this.canvas.style.width = w + 'px';
      this.canvas.style.height = h + 'px';
    }
  };

  // проекция мировой координаты в пиксели 2D-canvas
  function projectToScreen2D(x, y, z, camera, w, h) {
    if (!camera || !camera.viewProj) return null;
    var vp = camera.viewProj;
    var cx = vp[0] * x + vp[4] * y + vp[8] * z + vp[12];
    var cy = vp[1] * x + vp[5] * y + vp[9] * z + vp[13];
    var cw = vp[3] * x + vp[7] * y + vp[11] * z + vp[15];
    if (cw === 0) return null;
    cx /= cw; cy /= cw;
    return [(cx * 0.5 + 0.5) * w, (1 - (cy * 0.5 + 0.5)) * h];
  }

  GuaranteedLayer.prototype.render = function (nodes, links, camera, selectedNode) {
    var ctx = this.ctx;
    if (!ctx) return;
    var W = this.w / this.dpr, H = this.h / this.dpr;
    ctx.clearRect(0, 0, this.w, this.h);
    ctx.save();
    ctx.scale(this.dpr, this.dpr);

    // Связи — выделенные смежные cyan, остальные как всегда
    ctx.lineWidth = 1.5;
    for (var i = 0; i < links.length; i += 1) {
      var link = links[i];
      if (!link.a || !link.b) continue;
      // нет лучей в никуда: связь видна только если оба конца видимы (v1.1.6)
      if (link.a.hidden || link.b.hidden || !link.a.visible || !link.b.visible) continue;
      var p1 = projectToScreen2D(link.a.x, link.a.y, link.a.z, camera, W, H);
      var p2 = projectToScreen2D(link.b.x, link.b.y, link.b.z, camera, W, H);
      if (!p1 || !p2) continue;
      var selLink = selectedNode && (link.a === selectedNode || link.b === selectedNode);
      var dimLink = link.a.offline || link.b.offline;
      ctx.strokeStyle = selLink ? '#00e5ff' : (dimLink ? '#2b3138' : '#21485b');
      ctx.lineWidth = selLink ? 2.5 : 1.5;
      ctx.beginPath();
      ctx.moveTo(p1[0], p1[1]);
      ctx.lineTo(p2[0], p2[1]);
      ctx.stroke();
    }

    // Узлы: ВСЕ видимые, без culling по размеру. owned + free-visible всегда.
    for (var n = 0; n < nodes.length; n += 1) {
      var node = nodes[n];
      if (node.hidden) continue;
      var isOwned = node.owned;
      if (!node.visible && !isOwned) continue;
      var p = projectToScreen2D(node.x, node.y, node.z, camera, W, H);
      if (!p) continue;
      var isSelected = selectedNode === node;

      // Глиф
      if (isOwned) {
        ctx.fillStyle = node.offline ? '#77808a' : (node.lost ? '#ff4d5e' : '#00ff9c');
        ctx.strokeStyle = ctx.fillStyle;
        ctx.lineWidth = 2;
        ctx.fillRect(p[0] - 6, p[1] - 6, 12, 12);
        ctx.strokeRect(p[0] - 6, p[1] - 6, 12, 12);
      } else {
        ctx.strokeStyle = node.capturing ? '#ffb020' : (node.lost ? '#ff4d5e' : '#5c6f6a');
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.arc(p[0], p[1], 6, 0, Math.PI * 2);
        ctx.stroke();
      }

      // Выделение: яркое кольцо + 4 угловых скобки (2D-слой)
      if (isSelected) {
        ctx.strokeStyle = '#00e5ff';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(p[0], p[1], 16, 0, Math.PI * 2);
        ctx.stroke();
        // 4 угловые скобки
        ctx.lineWidth = 2.5;
        var sz = 5, o = 14;
        var corners = [
          [p[0] - o, p[1] - o, 1, 1],
          [p[0] + o, p[1] - o, -1, 1],
          [p[0] - o, p[1] + o, 1, -1],
          [p[0] + o, p[1] + o, -1, -1]
        ];
        for (var c = 0; c < corners.length; c += 1) {
          var cx = corners[c][0], cy = corners[c][1], sx = corners[c][2], sy = corners[c][3];
          ctx.beginPath();
          ctx.moveTo(cx, cy + sz * sy);
          ctx.lineTo(cx, cy);
          ctx.lineTo(cx + sz * sx, cy);
          ctx.stroke();
        }
      }

      // Подпись id — жирная для выделенного
      ctx.fillStyle = isSelected ? '#ffffff' : (node.offline ? '#77808a' : (isOwned ? (node.lost ? '#ff4d5e' : '#00ff9c') : '#7fa797'));
      ctx.font = (isSelected ? 'bold 13px ' : '11px ') + 'Consolas, monospace';
      ctx.fillText(node.id, p[0] + 10, p[1] + 4);
    }
    ctx.restore();
  };

  GuaranteedLayer.create = function (canvas2d) {
    return new GuaranteedLayer(canvas2d);
  };

  LOS.GuaranteedLayer = GuaranteedLayer;
  LOS.projectToScreen2D = projectToScreen2D;
})(window);
