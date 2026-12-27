/*
 * map.js v4 — инлайн-SVG-рендер сети «Красноярск» (Этап 8: Взгляд червя).
 * Одно <svg> с viewBox; камера через группу-трансформацию (translate+scale),
 * y-ось перевернута (мир +y — верхний кластер наверху).
 *
 * Слои (порядок): фон/сетка → разрыв → hulls подсетей → каналы → пакеты →
 * узлы → подписи.
 *
 * Интеракции: колесо — зум к курсору, ЛКМ-drag — панорама, dblclick — приблизить
 * подсеть, «⌂» — сброс (LOS.resetCamera). Пакеты — детерминированный фоновый
 * трафик по рёбрам (~120), пауза/x2/x4/«Анимации: ВЫКЛ» управляют движением.
 * Туман-восприятие: unknown-узлы не рисуются, смежные с owned — blip, owned — полный.
 */
(function (global) {
  'use strict';

  var DATA = global.LOS_DATA;
  var LOS = global.LOS;
  var M = DATA.map;
  var COL = M.colors;
  var CAM = DATA.camera;

  var svg = null;
  var mountEl = null;
  var groups = {};
  var packetEls = [];
  var packets = [];
  var rafId = null;
  var lastTs = 0;
  var drag = null;
  var hover = { kind: null, id: null };
  var phase = 0;
  var destroyed = false;

  var cam = { x: 0, y: 0, z: 1 };
  var dims = { w: 800, h: 600 };
  var baseZ = 1;     // px на мировую единицу при полном фите
  var effZ = 1;      // px на мировую единицу (baseZ * cam.z)

  // ---------------------------------------------------------------------------
  // PRNG (детерминированные пакеты)
  // ---------------------------------------------------------------------------
  function createRng(seed) {
    var a = seed >>> 0;
    return function next() {
      a = (a + 0x6D2B79F5) >>> 0;
      var t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  // ---------------------------------------------------------------------------
  // DOM-помощники
  // ---------------------------------------------------------------------------
  function svgEl(name, attrs) {
    var el = global.document.createElementNS('http://www.w3.org/2000/svg', name);
    if (attrs) {
      Object.keys(attrs).forEach(function (k) {
        if (attrs[k] !== null && attrs[k] !== undefined) el.setAttribute(k, attrs[k]);
      });
    }
    return el;
  }

  function clearNode(node) {
    while (node && node.firstChild) node.removeChild(node.firstChild);
  }

  // ---------------------------------------------------------------------------
  // Координаты: мир (x, y) → экран; y перевернут
  // ---------------------------------------------------------------------------
  function w2s(wx, wy) {
    return {
      x: dims.w * 0.5 + (wx - cam.x) * effZ,
      y: dims.h * 0.5 - (wy - cam.y) * effZ
    };
  }

  function s2w(sx, sy) {
    return {
      x: cam.x + (sx - dims.w * 0.5) / effZ,
      y: cam.y - (sy - dims.h * 0.5) / effZ
    };
  }

  function clampCamZ(z) {
    var v = Number(z);
    if (!isFinite(v)) v = CAM.defaultZ;
    return Math.max(CAM.minZ, Math.min(CAM.maxZ, v));
  }

  function applyCamera() {
    cam.x = Number(LOS.camera.x);
    cam.y = Number(LOS.camera.y);
    cam.z = clampCamZ(LOS.camera.z);
    var b = LOS.world.bounds;
    // Защита: камера вне мира или неопределённая — центрируем
    if (!isFinite(cam.x) || !isFinite(cam.y) ||
      cam.x < b.x1 || cam.x > b.x2 || cam.y < b.y1 || cam.y > b.y2) {
      cam.x = b.x1 + (b.x2 - b.x1) * DATA.config.half;
      cam.y = b.y1 + (b.y2 - b.y1) * DATA.config.half;
    }
    computeBaseZ();
    render();
  }

  function computeBaseZ() {
    var w = LOS.world;
    baseZ = Math.min(dims.w / w.sizeW, dims.h / w.sizeH);
    if (!isFinite(baseZ) || baseZ <= 0) baseZ = 1;
    effZ = baseZ * cam.z;
  }

  // ---------------------------------------------------------------------------
  // Сборка SVG-каркаса
  // ---------------------------------------------------------------------------
  function buildSvg() {
    svg = svgEl('svg', {
      id: M.canvasId,
      class: 'map-svg',
      viewBox: '0 0 ' + dims.w + ' ' + dims.h,
      preserveAspectRatio: 'xMidYMid slice',
      role: 'img',
      'aria-label': 'Карта сети Красноярска'
    });

    groups.bg = svgEl('g', { class: 'layer-bg' });
    groups.gap = svgEl('g', { class: 'layer-gap' });
    groups.hulls = svgEl('g', { class: 'layer-hulls' });
    groups.channels = svgEl('g', { class: 'layer-channels' });
    groups.packets = svgEl('g', { class: 'layer-packets' });
    groups.nodes = svgEl('g', { class: 'layer-nodes' });
    groups.labels = svgEl('g', { class: 'layer-labels' });

    svg.appendChild(groups.bg);
    svg.appendChild(groups.gap);
    svg.appendChild(groups.hulls);
    svg.appendChild(groups.channels);
    svg.appendChild(groups.packets);
    svg.appendChild(groups.nodes);
    svg.appendChild(groups.labels);

    renderBackground();
  }

  function renderBackground() {
    clearNode(groups.bg);
    groups.bg.appendChild(svgEl('rect', {
      x: 0, y: 0, width: dims.w, height: dims.h, fill: COL.bg
    }));
    // Тонкая сетка (экранные координаты, не зависит от камеры)
    var step = 40;
    var major = 200;
    var x, y;
    for (x = (dims.w % step) / 2; x < dims.w; x += step) {
      var isMajorX = Math.abs(x % major) < 1;
      groups.bg.appendChild(svgEl('line', {
        x1: x, y1: 0, x2: x, y2: dims.h,
        stroke: isMajorX ? COL.gridStrong : COL.grid, 'stroke-width': isMajorX ? 1 : 0.6
      }));
    }
    for (y = (dims.h % step) / 2; y < dims.h; y += step) {
      var isMajorY = Math.abs(y % major) < 1;
      groups.bg.appendChild(svgEl('line', {
        x1: 0, y1: y, x2: dims.w, y2: y,
        stroke: isMajorY ? COL.gridStrong : COL.grid, 'stroke-width': isMajorY ? 1 : 0.6
      }));
    }
  }

  // ---------------------------------------------------------------------------
  // Разрыв (логическая река между кластерами)
  // ---------------------------------------------------------------------------
  function renderGap() {
    clearNode(groups.gap);
    var b = LOS.world.bounds;
    var gapH = 320; // 1.6 км × scale
    var top = w2s(b.x1, gapH * 0.5);
    var bottom = w2s(b.x2, -gapH * 0.5);
    groups.gap.appendChild(svgEl('rect', {
      x: 0, y: top.y, width: dims.w, height: Math.max(2, bottom.y - top.y),
      fill: COL.gapBand, stroke: COL.gapBorder, 'stroke-width': 1
    }));
    var mid = w2s(0, 0);
    if (effZ > 0.25) {
      var label = svgEl('text', {
        x: mid.x, y: mid.y, fill: COL.gapLabel,
        'font-family': M.fontFamily, 'font-size': 10,
        'text-anchor': 'middle', 'dominant-baseline': 'middle'
      });
      label.textContent = 'МАГИСТРАЛЬНЫЙ РАЗРЫВ';
      groups.gap.appendChild(label);
    }
  }

  // ---------------------------------------------------------------------------
  // Hulls подсетей
  // ---------------------------------------------------------------------------
  function roundedPolygon(poly, radius) {
    // Скруглённый контур выпуклого многоугольника (дуги в углах)
    var pts = poly.map(function (p) { return w2s(p[0], p[1]); });
    var n = pts.length;
    if (n < 3) return '';
    var maxR = Math.min(radius, 12);
    var d = '';
    for (var i = 0; i < n; i += 1) {
      var p0 = pts[(i - 1 + n) % n];
      var p1 = pts[i];
      var p2 = pts[(i + 1) % n];
      var v1x = p1.x - p0.x, v1y = p1.y - p0.y;
      var v2x = p2.x - p1.x, v2y = p2.y - p1.y;
      var l1 = Math.hypot(v1x, v1y) || 1;
      var l2 = Math.hypot(v2x, v2y) || 1;
      var r = Math.min(maxR, l1 * 0.4, l2 * 0.4);
      var a1x = p1.x - (v1x / l1) * r, a1y = p1.y - (v1y / l1) * r;
      var a2x = p1.x + (v2x / l2) * r, a2y = p1.y + (v2y / l2) * r;
      if (i === 0) d += 'M' + a1x.toFixed(1) + ',' + a1y.toFixed(1);
      d += 'L' + a2x.toFixed(1) + ',' + a2y.toFixed(1);
      // Угловая дуга: угол между векторами
      var ang = Math.atan2(v1x * v2y - v1y * v2x, v1x * v2x + v1y * v2y);
      var large = ang > 0 ? 0 : 1;
      d += 'A' + r.toFixed(1) + ',' + r.toFixed(1) + ' 0 ' + large + ' 1 ' +
        a2x.toFixed(1) + ',' + a2y.toFixed(1);
    }
    return d + 'Z';
  }

  function renderHulls() {
    clearNode(groups.hulls);
    var subnets = LOS.world.subnets;
    var stateNodes = LOS.state.nodes || [];
    var lookup = Object.create(null);
    stateNodes.forEach(function (n) { lookup[n.id] = n; });

    subnets.forEach(function (sub) {
      var d = roundedPolygon(sub.polygon, 14);
      if (!d) return;
      var pct = LOS.subnetControlPct(sub.id);
      var controlled = pct >= DATA.config.percentBase;
      var alpha = COL.subnetFillMinAlpha +
        (COL.subnetFillMaxAlpha - COL.subnetFillMinAlpha) * (pct / DATA.config.percentBase);
      // Цвет заливки по доле контроля: от tint к accent
      var fillColor = controlled ? sub.accent : sub.tint;
      groups.hulls.appendChild(svgEl('path', {
        d: d,
        fill: fillColor,
        'fill-opacity': controlled ? 0.25 : alpha,
        stroke: controlled ? COL.subnetControlledBorder : COL.subnetBorder,
        'stroke-width': controlled ? M.l0.hullStrokeControlled : M.l0.hullStroke,
        'stroke-linejoin': 'round',
        class: 'subnet-hull',
        'data-subnet': sub.id
      }));

      // Контрольная галочка для управляемых подсетей
      if (controlled) {
        var c = w2s(sub.centroid.x, sub.centroid.y);
        groups.hulls.appendChild(svgEl('text', {
          x: c.x, y: c.y, fill: COL.checkGlyph,
          'font-family': M.fontFamily, 'font-size': M.l0.shareFontSize + 2,
          'font-weight': 'bold', 'text-anchor': 'middle', 'dominant-baseline': 'middle'
        })).textContent = M.checkGlyph;
      }

      // Scatter-точки (атмосфера, видны при зуме)
      if (effZ > 0.5) {
        sub.scatterDots.forEach(function (dot) {
          var p = w2s(dot[0], dot[1]);
          groups.hulls.appendChild(svgEl('circle', {
            cx: p.x, cy: p.y, r: M.l0.scatterRadius,
            fill: controlled ? COL.scatterOwned : COL.scatterFree,
            'fill-opacity': 0.35
          }));
        });
      }

      // Подпись подсети: имя + % + узлы (на 14 экранных px выше центра)
      var cLabel = w2s(sub.centroid.x, sub.centroid.y);
      var labelY = { x: cLabel.x, y: cLabel.y - 14 };
      var name = LOS.displayName(sub.name, sub.generic);
      var owned = 0;
      sub.nodeIds.forEach(function (nid) {
        var n = lookup[nid];
        if (n && n.status === 'owned') owned += 1;
      });
      var share = pct + M.shareSuffix;
      var text = name + ' · ' + share + ' · ' + owned + '/' + sub.nodeIds.length;
      groups.labels.appendChild(svgEl('text', {
        x: labelY.x, y: labelY.y,
        fill: controlled ? COL.subnetControlledBorder : COL.subnetLabel,
        'font-family': M.fontFamily, 'font-size': M.l0.labelFontSize,
        'font-weight': 'bold', 'text-anchor': 'middle',
        class: 'subnet-label',
        'data-subnet-label': sub.id
      })).textContent = text;
    });
  }

  // ---------------------------------------------------------------------------
  // Каналы (рёбра)
  // ---------------------------------------------------------------------------
  function edgeState(edge) {
    var na = LOS.getNodeById(edge.from);
    var nb = LOS.getNodeById(edge.to);
    if (!na || !nb) return 'idle';
    if (na.status === 'capturing' || nb.status === 'capturing') return 'capturing';
    if (na.status === 'owned' && nb.status === 'owned') return 'owned';
    return 'idle';
  }

  function renderChannels() {
    clearNode(groups.channels);
    var edges = LOS.world.edges;
    var netOn = LOS.state.networkVisible !== false;
    groups.channels.style.display = netOn ? '' : 'none';

    edges.forEach(function (edge) {
      var na = LOS.getNodeById(edge.from);
      var nb = LOS.getNodeById(edge.to);
      if (!na || !nb) return;
      var a = w2s(na.x, na.y);
      var b = w2s(nb.x, nb.y);
      var st = edgeState(edge);
      var width = edge.trunk ? M.edge.trunkWidth : M.edge.baseWidth;
      var stroke = COL.edgeBase;
      if (st === 'owned') { stroke = COL.edgeOwned; width = edge.trunk ? M.edge.trunkWidth : M.edge.ownedWidth; }
      else if (st === 'capturing') { stroke = COL.edgeCapturing; width = M.edge.capturingWidth; }

      var line = svgEl('line', {
        x1: a.x, y1: a.y, x2: b.x, y2: b.y,
        stroke: stroke, 'stroke-width': width, 'stroke-linecap': 'round',
        class: 'channel', 'data-edge': edge.id
      });
      if (st === 'capturing') {
        line.setAttribute('stroke-dasharray', M.edge.dashPattern.join(','));
        line.setAttribute('stroke-dashoffset', '0');
      }
      groups.channels.appendChild(line);
    });
  }

  // ---------------------------------------------------------------------------
  // Пакеты (детерминированный фоновый трафик)
  // ---------------------------------------------------------------------------
  function initPackets() {
    packets = [];
    packetEls = [];
    clearNode(groups.packets);

    var density = (LOS.settings.trafficDensity !== undefined ? LOS.settings.trafficDensity : 100) / 100;
    var target = Math.round(120 * density);
    var edges = LOS.world.edges;
    var totalW = 0;
    edges.forEach(function (e) { totalW += Math.max(1, e.mbps); });

    var rng = createRng(1995 + 2026);
    var assigned = 0;
    edges.forEach(function (e) {
      var share = Math.max(1, e.mbps) / totalW;
      var count = Math.max(0, Math.round(target * share));
      if (count > 6) count = 6;
      if (count < 0) count = 0;
      assigned += count;
      for (var i = 0; i < count; i += 1) {
        packets.push({
          edgeId: e.id,
          t: rng(),
          speed: 0.1 + rng() * 0.14, // доля ребра в секунду при x1
          phase: rng() * Math.PI * 2
        });
      }
    });
    // Если разброс скромный — ровнением до target
    if (assigned < target) {
      var i = 0;
      while (assigned < target && i < edges.length * 6) {
        var e2 = edges[i % edges.length];
        packets.push({ edgeId: e2.id, t: rng(), speed: 0.1 + rng() * 0.14, phase: rng() * Math.PI * 2 });
        assigned += 1;
        i += 1;
      }
    }

    packets.forEach(function (p, idx) {
      var g = svgEl('g', { class: 'packet', 'data-packet': idx });
      var glow = svgEl('circle', {
        r: M.edge.packetGlowRadius, fill: COL.packetGlow, class: 'packet__glow'
      });
      var core = svgEl('circle', {
        r: M.edge.packetRadius, fill: COL.packetFill, class: 'packet__core'
      });
      g.appendChild(glow);
      g.appendChild(core);
      groups.packets.appendChild(g);
      packetEls.push({ g: g, glow: glow, core: core, packet: p });
    });
  }

  function packetPos(packet) {
    var edge = null;
    var edges = LOS.world.edges;
    for (var i = 0; i < edges.length; i += 1) {
      if (edges[i].id === packet.edgeId) { edge = edges[i]; break; }
    }
    if (!edge) return null;
    var na = LOS.getNodeById(edge.from);
    var nb = LOS.getNodeById(edge.to);
    if (!na || !nb) return null;
    var t = packet.t;
    return {
      x: na.x + (nb.x - na.x) * t,
      y: na.y + (nb.y - na.y) * t
    };
  }

  // Пакеты захвата (по рёбру source → target)
  function capturePacketsFor(node) {
    if (!node || node.status !== 'capturing' || !node.captureSourceId) return [];
    var out = [];
    var edges = LOS.world.edges;
    for (var i = 0; i < edges.length; i += 1) {
      var e = edges[i];
      if ((e.from === node.captureSourceId && e.to === node.id) ||
        (e.to === node.captureSourceId && e.from === node.id)) {
        out.push(e);
      }
    }
    return out;
  }

  // ---------------------------------------------------------------------------
  // Узлы
  // ---------------------------------------------------------------------------
  function nodeShape(node, geom) {
    // Геометрия в мировых единицах; возвращает {path/d, cx, cy}
    if (node.type === 'home' || node.type === 'server') {
      var r = geom.radius;
      var sides = node.type === 'server' ? (geom.hexSides || 6) : 0;
      if (sides) {
        var d = '';
        for (var i = 0; i < sides; i += 1) {
          var a = -Math.PI / 2 + (i * 2 * Math.PI) / sides;
          var x = Math.cos(a) * r, y = Math.sin(a) * r;
          d += (i === 0 ? 'M' : 'L') + x.toFixed(1) + ',' + y.toFixed(1);
        }
        return { d: d + 'Z', cx: 0, cy: 0 };
      }
      return { circle: true, r: r, cx: 0, cy: 0 };
    }
    if (node.type === 'corp') {
      var s = geom.size * 0.5;
      return { d: 'M' + (-s).toFixed(1) + ',' + (-s).toFixed(1) +
        'L' + s.toFixed(1) + ',' + (-s).toFixed(1) +
        'L' + s.toFixed(1) + ',' + s.toFixed(1) +
        'L' + (-s).toFixed(1) + ',' + s.toFixed(1) + 'Z', cx: 0, cy: 0 };
    }
    if (node.type === 'gateway') {
      var dg = geom.radius;
      return { d: 'M0,' + (-dg).toFixed(1) + 'L' + dg.toFixed(1) + ',0L0,' + dg.toFixed(1) +
        'L' + (-dg).toFixed(1) + ',0Z', cx: 0, cy: 0 };
    }
    return { circle: true, r: 10, cx: 0, cy: 0 };
  }

  function nodeVisibility(node) {
    if (node.status === 'owned' || node.status === 'capturing') return 'owned';
    // Шлюзы (мосты через разрыв) всегда видны — червь знает, где проходы
    if (node.type === 'gateway') return 'visible';
    // Tuft-туман: смежные с owned — blip, остальные — unknown (не рисуются)
    var worldNode = LOS.world.nodeById[node.id];
    var links = worldNode ? worldNode.links : [];
    for (var i = 0; i < links.length; i += 1) {
      var nb = LOS.getNodeById(links[i]);
      if (nb && nb.status === 'owned') return 'blip';
    }
    return 'unknown';
  }

  function renderNodes() {
    clearNode(groups.nodes);
    var netOn = LOS.state.networkVisible !== false;
    groups.nodes.style.display = netOn ? '' : 'none';

    LOS.state.nodes.forEach(function (node) {
      var vis = nodeVisibility(node);
      if (vis === 'unknown') return;
      var geom = M.geometry[node.type] || M.geometry.home;
      var p = w2s(node.x, node.y);
      var gate = LOS.getNodeGate(node);
      var locked = gate && gate.locked;
      var capturing = node.status === 'capturing';

      var shape = nodeShape(node, geom);
      var fill, stroke, strokeWidth;
      if (node.status === 'owned') {
        fill = COL.ownedFill; stroke = COL.owned; strokeWidth = M.lines.nodeStroke;
      } else if (capturing) {
        fill = COL.capturingFill; stroke = COL.capturing; strokeWidth = M.lines.nodeStroke;
      } else {
        fill = COL.freeFill; stroke = vis === 'blip' ? COL.freeReachable : COL.free;
        strokeWidth = M.lines.nodeStroke * 0.8;
      }

      var g = svgEl('g', {
        class: 'node node--' + node.type + ' node--' + node.status,
        'data-node': node.id,
        transform: 'translate(' + p.x.toFixed(1) + ',' + p.y.toFixed(1) + ')'
      });

      if (vis === 'blip') {
        // Тусклая пульсирующая точка («слышу»)
        var blipR = geom.radius * 0.32;
        var dot = svgEl('circle', {
          r: blipR, fill: COL.blip, class: 'node__blip'
        });
        g.appendChild(dot);
        if (locked) {
          g.appendChild(lockGlyph(M));
        }
        groups.nodes.appendChild(g);
        return;
      }

      if (shape.circle) {
        g.appendChild(svgEl('circle', {
          r: shape.r, fill: fill, stroke: stroke, 'stroke-width': strokeWidth
        }));
      } else {
        g.appendChild(svgEl('path', {
          d: shape.d, fill: fill, stroke: stroke, 'stroke-width': strokeWidth,
          'stroke-linejoin': 'round'
        }));
      }

      // Кольцо занятия при захвате
      if (capturing) {
        var ringR = shape.circle ? shape.r : geom.radius;
        var circ = 2 * Math.PI * ringR;
        var arc = svgEl('circle', {
          r: ringR, fill: 'none', stroke: COL.capturing,
          'stroke-width': M.lines.ringWidth,
          'stroke-dasharray': circ.toFixed(1) + ' ' + circ.toFixed(1),
          'stroke-dashoffset': (circ * (1 - node.progress)).toFixed(1),
          class: 'node__progress',
          'data-progress-node': node.id
        });
        g.appendChild(arc);
      }

      // Замок для заблокированных узлов
      if (locked) g.appendChild(lockGlyph(M));

      // Подпись id (owned / visible / capturing, blip при зуме)
      if (vis === 'owned' || vis === 'visible' || (vis === 'blip' && effZ > 0.6)) {
        var label = svgEl('text', {
          x: 0, y: geom.labelOffset,
          fill: vis === 'owned' ? COL.label : COL.labelDim || COL.free,
          'font-family': M.fontFamily, 'font-size': M.labelStyle.fontSize,
          'font-weight': 'bold', 'text-anchor': 'middle',
          class: 'node__label'
        });
        label.textContent = node.id;
        g.appendChild(label);
      }

      groups.nodes.appendChild(g);
    });
  }

  function lockGlyph(cfg) {
    // Малый замок (иконка) рядом с узлом
    var g = svgEl('g', {
      class: 'node__lock',
      transform: 'translate(' + cfg.lockGlyph.offsetX + ',' + cfg.lockGlyph.offsetY + ')'
    });
    var body = svgEl('rect', {
      x: -cfg.lockGlyph.size * 0.5, y: -cfg.lockGlyph.size * 0.2,
      width: cfg.lockGlyph.size, height: cfg.lockGlyph.size * 0.7,
      rx: 1, fill: 'none', stroke: COL.lockGlyph, 'stroke-width': cfg.lines.lockGlyphWidth
    });
    var shackle = svgEl('path', {
      d: 'M' + (-cfg.lockGlyph.size * 0.28) + ',' + (-cfg.lockGlyph.size * 0.2) +
        'V' + (-cfg.lockGlyph.size * 0.55) +
        'a' + (cfg.lockGlyph.size * 0.28) + ',' + (cfg.lockGlyph.size * 0.28) +
        ' 0 0 1 ' + (cfg.lockGlyph.size * 0.56) + ',0' +
        'V' + (-cfg.lockGlyph.size * 0.2),
      fill: 'none', stroke: COL.lockGlyph, 'stroke-width': cfg.lines.lockGlyphWidth
    });
    g.appendChild(shackle);
    g.appendChild(body);
    return g;
  }

  // ---------------------------------------------------------------------------
  // Подписи: ориентиры/POI (атмосфера)
  // ---------------------------------------------------------------------------
  function renderLandmarks() {
    var lms = LOS.world.landmarks || [];
    lms.forEach(function (lm) {
      if (effZ < 0.3) return;
      var p = w2s(lm.x, lm.y);
      var name = LOS.displayName(lm.name, lm.generic);
      var t = svgEl('text', {
        x: p.x, y: p.y, fill: COL.landmarkDim,
        'font-family': M.fontFamily, 'font-size': M.landmark.fontSize,
        'text-anchor': 'middle', class: 'landmark-label'
      });
      t.textContent = name;
      groups.labels.appendChild(t);
    });
    var pois = LOS.world.poi || [];
    pois.forEach(function (poi) {
      if (effZ < 0.5) return;
      var p = w2s(poi.x, poi.y);
      groups.labels.appendChild(svgEl('circle', {
        cx: p.x, cy: p.y, r: M.landmark.poiRadius,
        fill: COL.landmarkDim, 'fill-opacity': 0.7
      }));
    });
  }

  // ---------------------------------------------------------------------------
  // Полная отрисовка
  // ---------------------------------------------------------------------------
  function render() {
    if (!svg || destroyed) return;
    computeBaseZ();
    renderGap();
    renderHulls();
    renderChannels();
    renderNodes();
    clearNode(groups.labels);
    renderLandmarks();
    renderCaption();
  }

  function renderCaption() {
    var existing = groups.labels.querySelector('.map-caption');
    if (!existing) {
      existing = svgEl('text', {
        class: 'map-caption',
        fill: COL.caption, 'font-family': M.fontFamily, 'font-size': M.captionStyle.fontSize
      });
      groups.labels.appendChild(existing);
    }
    var n = (LOS.state.nodes && LOS.state.nodes.length) || 0;
    existing.setAttribute('x', M.captionStyle.x);
    existing.setAttribute('y', M.captionStyle.y);
    existing.textContent = M.caption.replace('{n}', n) || M.caption;
  }

  // ---------------------------------------------------------------------------
  // Анимация: пакеты, dash, пульсация blip
  // ---------------------------------------------------------------------------
  function animFactor() {
    // 0 — пауза или «Анимации: ВЫКЛ»; иначе скорость игры
    if (LOS.state.paused) return 0;
    if (LOS.settings.animations === false) return 0;
    return LOS.state.speed || 1;
  }

  function tickFrame(ts) {
    rafId = global.requestAnimationFrame(tickFrame);
    if (destroyed || !svg) return;
    var dt = lastTs ? Math.min(0.05, (ts - lastTs) / 1000) : 0;
    lastTs = ts;
    var adv = animFactor() * dt;
    var pulseOn = LOS.settings.animations !== false;

    // Пакеты
    var netOn = LOS.state.networkVisible !== false;
    groups.packets.style.display = netOn ? '' : 'none';
    var showPackets = netOn && LOS.settings.animations !== false;
    packetEls.forEach(function (pe) {
      var visible = showPackets;
      pe.g.style.display = visible ? '' : 'none';
      if (!visible) return;
      pe.packet.t += pe.packet.speed * adv;
      if (pe.packet.t >= 1) pe.packet.t -= 1;
      var pos = packetPos(pe.packet);
      if (!pos) return;
      var sp = w2s(pos.x, pos.y);
      var r = M.edge.packetRadius; // экранные px
      pe.g.setAttribute('transform', 'translate(' + sp.x.toFixed(1) + ',' + sp.y.toFixed(1) + ')');
      pe.glow.setAttribute('r', (M.edge.packetGlowRadius).toFixed(1));
      pe.core.setAttribute('r', r.toFixed(1));
    });

    // Пакеты захвата + dash по активным рёбрам
    var nodes = LOS.state.nodes || [];
    var activeEdges = Object.create(null);
    nodes.forEach(function (node) {
      if (node.status !== 'capturing') return;
      capturePacketsFor(node).forEach(function (e) { activeEdges[e.id] = e; });
    });

    groups.channels.querySelectorAll('[data-edge]').forEach(function (line) {
      var eid = line.getAttribute('data-edge');
      if (!activeEdges[eid]) return;
      var edge = activeEdges[eid];
      var na = LOS.getNodeById(edge.from);
      var nb = LOS.getNodeById(edge.to);
      if (!na || !nb) return;
      // Направление: от captureSource к target
      var srcId = null;
      nodes.forEach(function (n) {
        if (n.status === 'capturing' && (
          (edge.from === n.captureSourceId && edge.to === n.id) ||
          (edge.to === n.captureSourceId && edge.from === n.id))) srcId = n.captureSourceId;
      });
      var dir = 1;
      if (srcId === edge.to) dir = -1;
      var dashLen = M.edge.dashPattern[0] + M.edge.dashPattern[1];
      var off = (parseFloat(line.getAttribute('stroke-dashoffset')) || 0) - dir * (M.edge.dashSpeedScreenPx * adv / effZ);
      line.setAttribute('stroke-dashoffset', off.toFixed(1));
    });

    // Пульсация blip (реалтайм, только при анимациях)
    if (pulseOn) {
      phase += dt * 2.2;
      groups.nodes.querySelectorAll('.node__blip').forEach(function (dot, i) {
        var a = 0.35 + 0.3 * (0.5 + 0.5 * Math.sin(phase + i * 0.7));
        dot.setAttribute('fill-opacity', a.toFixed(2));
      });
    }
  }

  // ---------------------------------------------------------------------------
  // Камера: зум/панорама/фит
  // ---------------------------------------------------------------------------
  function setCameraFromMap(x, y, z) {
    cam.x = x; cam.y = y; cam.z = clampCamZ(z);
    LOS.setCamera({ x: cam.x, y: cam.y, z: cam.z });
  }

  function fitRect(rect) {
    var pad = CAM.fitPadding;
    var z = Math.min((dims.w * pad) / rect.w, (dims.h * pad) / rect.h);
    z = clampCamZ(z / baseZ); // в кратных baseZ
    setCameraFromMap(rect.x + rect.w * 0.5, rect.y + rect.h * 0.5, z);
  }

  function fitAll() {
    var b = LOS.world.bounds;
    fitRect({ x: b.x1, y: b.y1, w: b.x2 - b.x1, h: b.y2 - b.y1 });
  }

  function fitSubnet(subnetId) {
    var sub = LOS.world.subnetById[subnetId];
    if (!sub) { fitAll(); return; }
    var a = sub.aabb;
    var pad = 0.25;
    fitRect({
      x: a.x - (a.w * pad), y: a.y - (a.h * pad),
      w: a.w + a.w * pad * 2, h: a.h + a.h * pad * 2
    });
  }

  // ---------------------------------------------------------------------------
  // Хит-тестирование и события
  // ---------------------------------------------------------------------------
  function hitNode(wx, wy) {
    var nodes = LOS.state.nodes || [];
    for (var i = 0; i < nodes.length; i += 1) {
      var n = nodes[i];
      var vis = nodeVisibility(n);
      if (vis === 'unknown') continue;
      var geom = M.geometry[n.type] || M.geometry.home;
      var bound = (geom.bound || geom.radius || 10) + M.hitPadding;
      var dx = wx - n.x, dy = wy - n.y;
      // Квадратный хит (простое и предсказуемое)
      if (Math.abs(dx) <= bound / effZ && Math.abs(dy) <= bound / effZ) return n;
    }
    return null;
  }

  function hitEdge(wx, wy) {
    var edges = LOS.world.edges;
    var thresh = M.edge.hitThresholdPx / effZ;
    for (var i = 0; i < edges.length; i += 1) {
      var e = edges[i];
      var na = LOS.getNodeById(e.from), nb = LOS.getNodeById(e.to);
      if (!na || !nb) continue;
      var dx = nb.x - na.x, dy = nb.y - na.y;
      var len2 = dx * dx + dy * dy;
      if (len2 === 0) continue;
      var t = Math.max(0, Math.min(1, ((wx - na.x) * dx + (wy - na.y) * dy) / len2));
      var px = na.x + dx * t, py = na.y + dy * t;
      var ddx = wx - px, ddy = wy - py;
      if (ddx * ddx + ddy * ddy <= thresh * thresh) return e;
    }
    return null;
  }

  function hitSubnet(wx, wy) {
    var subs = LOS.world.subnets;
    for (var i = 0; i < subs.length; i += 1) {
      if (LOS.world.pointInPolygon(wx, wy, subs[i].polygon)) return subs[i];
    }
    return null;
  }

  function tooltipModelForNode(node) {
    var labels = M.tooltipLabels;
    var status = node.status === 'capturing'
      ? labels.statusNames.capturing
      : (node.status === 'owned' ? labels.statusNames.owned : labels.statusNames.free);
    var rows = [
      { text: labels.typePrefix + M.typeNames[node.type] },
      { text: labels.statusPrefix + status, tone: node.status === 'owned' ? 'green' : (node.status === 'capturing' ? 'amber' : null) }
    ];
    if (node.status === 'capturing') {
      rows.push({ text: labels.progressSuffix ? 'Захват: ' + Math.round(node.progress * 100) + labels.progressSuffix : '', tone: 'amber' });
    }
    var income = LOS.getNodeIncome(node);
    rows.push({ text: labels.incomePrefix + (income > 0 ? income : node.income) + labels.incomeSuffix });
    var era = LOS.getCurrentEra();
    rows.push({ text: labels.osPrefix + (node.osLabel || era.os) });
    var addr = LOS.world.getAddress(node);
    if (addr) rows.push({ text: labels.addressPrefix + addr });
    var gate = LOS.getNodeGate(node);
    if (gate && gate.locked) {
      var entity = gate.kind === 'gap' ? labels.lockedGap
        : LOS.util.template(labels.lockedSubnet, { name: gate.name });
      rows.push({ text: labels.lockedPrefix + entity, tone: 'amber' });
    }
    return { key: 'node:' + node.id, title: node.id, rows: rows };
  }

  function tooltipModelForEdge(edge) {
    var labels = M.tooltipLabels;
    var na = LOS.getNodeById(edge.from);
    var nb = LOS.getNodeById(edge.to);
    var st = edgeState(edge);
    var stateText = st === 'owned' ? labels.edgeOwned : (st === 'capturing' ? labels.edgeActive : labels.edgeIdle);
    var rows = [
      { text: LOS.util.template(labels.edgeFormat, { from: na.id, to: nb.id, mbps: edge.mbps }) },
      { text: stateText, tone: st === 'owned' ? 'green' : (st === 'capturing' ? 'amber' : null) }
    ];
    if (edge.trunk) rows.push({ text: 'Магистральный канал (разрыв)', tone: 'cyan' });
    return { key: 'edge:' + edge.id, title: na.id + ' → ' + nb.id, rows: rows };
  }

  function tooltipModelForSubnet(sub) {
    var labels = M.tooltipLabels;
    var pct = LOS.subnetControlPct(sub.id);
    var owned = 0;
    sub.nodeIds.forEach(function (nid) {
      var n = LOS.getNodeById(nid);
      if (n && n.status === 'owned') owned += 1;
    });
    var rows = [
      { text: 'Тип: ' + sub.kindName },
      { text: 'Узлы: ' + owned + '/' + sub.nodeIds.length + ' захвачено' },
      { text: 'Контроль: ' + pct + M.shareSuffix, tone: pct >= 100 ? 'green' : null }
    ];
    return { key: 'subnet:' + sub.id, title: LOS.displayName(sub.name, sub.generic), rows: rows };
  }

  function onPointerMove(event) {
    if (drag) return;
    var rect = svg.getBoundingClientRect();
    var sx = event.clientX - rect.left;
    var sy = event.clientY - rect.top;
    var w = s2w(sx, sy);
    var node = hitNode(w.x, w.y);
    var edge = null;
    var sub = null;
    if (!node) {
      edge = hitEdge(w.x, w.y);
      if (!edge) sub = hitSubnet(w.x, w.y);
    }
    var kind = node ? 'node' : (edge ? 'edge' : (sub ? 'subnet' : null));
    var id = node ? node.id : (edge ? edge.id : (sub ? sub.id : null));

    if (kind !== hover.kind || id !== hover.id) {
      hover = { kind: kind, id: id };
      svg.style.cursor = kind ? 'pointer' : 'grab';
      if (kind === 'node') {
        LOS.bus.emit('tooltip:show', tooltipModelForNode(node));
      } else if (kind === 'edge') {
        LOS.bus.emit('tooltip:show', tooltipModelForEdge(edge));
      } else if (kind === 'subnet') {
        LOS.bus.emit('tooltip:show', tooltipModelForSubnet(sub));
      } else {
        LOS.bus.emit('tooltip:hide');
      }
    } else if (kind) {
      LOS.bus.emit('tooltip:show', kind === 'node' ? tooltipModelForNode(node)
        : (kind === 'edge' ? tooltipModelForEdge(edge) : tooltipModelForSubnet(sub)));
    }
  }

  function onPointerDown(event) {
    if (event.button !== 0) return;
    var rect = svg.getBoundingClientRect();
    drag = {
      sx: event.clientX - rect.left,
      sy: event.clientY - rect.top,
      cx: cam.x,
      cy: cam.y,
      moved: false
    };
    try { svg.setPointerCapture(event.pointerId); } catch (err) { /* ignore */ }
    svg.style.cursor = 'grabbing';
  }

  function onPointerMoveDrag(event) {
    if (!drag) return;
    var rect = svg.getBoundingClientRect();
    var sx = event.clientX - rect.left;
    var sy = event.clientY - rect.top;
    var dx = sx - drag.sx;
    var dy = sy - drag.sy;
    if (Math.abs(dx) > CAM.dragThresholdPx || Math.abs(dy) > CAM.dragThresholdPx) drag.moved = true;
    cam.x = drag.cx - dx / effZ;
    cam.y = drag.cy + dy / effZ;
    LOS.setCamera({ x: cam.x, y: cam.y, z: cam.z });
  }

  function onPointerUp(event) {
    if (!drag) return;
    var wasDrag = drag.moved;
    drag = null;
    svg.style.cursor = 'grab';
    if (wasDrag) return;
    var rect = svg.getBoundingClientRect();
    var sx = event.clientX - rect.left;
    var sy = event.clientY - rect.top;
    var w = s2w(sx, sy);
    var node = hitNode(w.x, w.y);
    if (node) {
      LOS.bus.emit('map:nodeClick', node.id);
      return;
    }
    var sub = hitSubnet(w.x, w.y);
    if (sub) LOS.bus.emit('map:subnetClick', sub.id);
  }

  function onWheel(event) {
    event.preventDefault();
    var rect = svg.getBoundingClientRect();
    var sx = event.clientX - rect.left;
    var sy = event.clientY - rect.top;
    var w = s2w(sx, sy);
    var step = event.deltaY < 0 ? CAM.wheelStep : 1 / CAM.wheelStep;
    var z = clampCamZ(cam.z * step);
    if (z === cam.z) return;
    // Зум к курсору: мировая точка под курсором остаётся на месте
    var newEffZ = baseZ * z;
    cam.x = w.x - (sx - dims.w * 0.5) / newEffZ;
    cam.y = w.y + (sy - dims.h * 0.5) / newEffZ;
    cam.z = z;
    LOS.setCamera({ x: cam.x, y: cam.y, z: cam.z });
  }

  function onDblClick(event) {
    var rect = svg.getBoundingClientRect();
    var sx = event.clientX - rect.left;
    var sy = event.clientY - rect.top;
    var w = s2w(sx, sy);
    var sub = hitSubnet(w.x, w.y);
    if (sub) fitSubnet(sub.id);
    else fitAll();
  }

  function onPointerLeave() {
    if (!drag) {
      hover = { kind: null, id: null };
      LOS.bus.emit('tooltip:hide');
    }
  }

  // ---------------------------------------------------------------------------
  // Монтирование
  // ---------------------------------------------------------------------------
  function mount(container) {
    if (svg || destroyed) return;
    mountEl = container;
    dims.w = container.clientWidth || 800;
    dims.h = container.clientHeight || 600;
    buildSvg();
    container.appendChild(svg);

    applyCamera();
    initPackets();
    render();

    svg.addEventListener('pointermove', onPointerMove);
    svg.addEventListener('pointerdown', onPointerDown);
    svg.addEventListener('pointermove', onPointerMoveDrag);
    svg.addEventListener('pointerup', onPointerUp);
    svg.addEventListener('pointerleave', onPointerLeave);
    svg.addEventListener('wheel', onWheel, { passive: false });
    svg.addEventListener('dblclick', onDblClick);
    svg.style.cursor = 'grab';

    global.addEventListener('resize', onResize);
    if (global.ResizeObserver && mountEl) {
      var ro = new global.ResizeObserver(onResize);
      ro.observe(mountEl);
      LOS.onDestroy(function () { try { ro.disconnect(); } catch (e) {} });
    }

    lastTs = 0;
    rafId = global.requestAnimationFrame(tickFrame);
  }

  function onResize() {
    if (!svg || destroyed) return;
    dims.w = mountEl.clientWidth || dims.w;
    dims.h = mountEl.clientHeight || dims.h;
    svg.setAttribute('viewBox', '0 0 ' + dims.w + ' ' + dims.h);
    renderBackground();
    computeBaseZ();
    render();
  }

  // ---------------------------------------------------------------------------
  // Подписки на шину
  // ---------------------------------------------------------------------------
  LOS.bus.on('map:mount', mount);
  LOS.bus.on('map:dirty', function () { render(); });
  LOS.bus.on('camera:change', function () { if (svg) applyCamera(); });
  LOS.bus.on('settings:change', function (settings) {
    if (!svg) return;
    if (settings && settings.trafficDensity !== undefined) initPackets();
    render();
  });
  LOS.bus.on('network:change', function () { if (svg) render(); });
  LOS.bus.on('screen:change', function (screenId) {
    if (!svg) return;
    if (screenId === 'game') {
      if (!rafId) { lastTs = 0; rafId = global.requestAnimationFrame(tickFrame); }
    } else if (rafId) {
      global.cancelAnimationFrame(rafId);
      rafId = null;
    }
  });

  LOS.onDestroy(function () {
    destroyed = true;
    if (rafId) global.cancelAnimationFrame(rafId);
    rafId = null;
    if (svg) {
      if (svg.parentNode) svg.parentNode.removeChild(svg);
      svg = null;
    }
    global.removeEventListener('resize', onResize);
    mountEl = null;
  });

  // Публичный API
  LOS.map = {
    mount: mount,
    render: render,
    fitAll: fitAll,
    fitSubnet: fitSubnet,
    getCamera: function () { return { x: cam.x, y: cam.y, z: cam.z }; },
    getViewportRect: function () {
      // Мировой прямоугольник, видимый сейчас (для мини-карты)
      var halfW = (dims.w * 0.5) / effZ;
      var halfH = (dims.h * 0.5) / effZ;
      return { x: cam.x - halfW, y: cam.y - halfH, w: halfW * 2, h: halfH * 2 };
    }
  };
})(window);
