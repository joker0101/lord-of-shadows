/*
 * map.js — Карта в стиле Plague Inc. (Этап 4):
 * - Offscreen-город 2048² (city.js) + динамические полигоны районов, рёбра графа и пакеты.
 * - Рёбра графа рисуются всегда, когда включён тумблер «Сеть» (LOS.state.networkVisible).
 *   Базовые #1d3a4a 1.5px; owned-owned зелёные 40%; активный захват — анимированный пунктир
 *   + 3 бегущие точки-пакета (60 px/сек). Hover ребра → тултип с пропускной способностью.
 * - Захват узла: заливка здания зелёным за 1.0 сек + расходящееся кольцо 0.6 сек
 *   (при «Анимации: ВЫКЛ» — мгновенно, без кольца).
 * - L0: непрямоугольные полигоны районов, пунктир 2px #2a3a4a, зелёные точки заражения
 *   (owned × 3 scatter по seed), тусклые точки свободных узлов, подпись района и %.
 * - Клик по району на L0 (или ПКМ/dblclick по мини-карте) → карточка района.
 * - Камера: колесо ×1.15 к курсору, drag 4px, dblclick fit, сброс «⌂», мини-карта 180×140.
 */
(function (global) {
  'use strict';

  var DATA = global.LOS_DATA;
  var LOS = global.LOS;
  var M = DATA.map;
  var C = DATA.config;
  var BAL = DATA.balance;
  var CAM = DATA.camera;
  var MINI = DATA.minimap;
  var FULL = Math.PI * M.fullCircle;

  var container = null;
  var canvas = null;
  var ctx = null;
  var resizeObserver = null;

  var viewW = 0;
  var viewH = 0;
  var dpr = C.dprFallback;

  var hoveredNodeId = null;
  var hoveredEdgeId = null;

  var rafId = null;
  var singleRafId = null;
  var loopRunning = false;
  var mountedOnce = false;
  var lastStateTs = 0;
  var animOriginTs = 0;

  // Активные эффекты захвата: [{ nodeId, buildingId, startTs }]
  var captureEffects = [];

  var dragState = null;
  var lastClientX = 0;
  var lastClientY = 0;

  // Жизнь города (Этап 5): предвыделенные структуры, ноль аллокаций в кадре
  var agentView = { scale: 1, ox: 0, oy: 0, x1: 0, y1: 0, x2: 0, y2: 0 };
  var lastDrawTs = 0;

  // ---------------------------------------------------------------------------
  // Камера и координаты (проекция 2.5D: sx = x, sy = y × tilt)
  // ---------------------------------------------------------------------------
  function tilt() { return LOS.world && LOS.world.tilt != null ? LOS.world.tilt : 1; }
  function worldBounds() {
    if (LOS.world) return LOS.world.bounds;
    return { x1: 0, y1: 0, x2: DATA.world.size, y2: DATA.world.size };
  }
  function worldSize() { return LOS.world ? LOS.world.size : DATA.world.size; }
  function fitScale() {
    var b = worldBounds();
    return Math.min(viewW / Math.max(1, (b.x2 - b.x1)), viewH / Math.max(1, (b.y2 - b.y1) * tilt()));
  }
  function scale() { return fitScale() * LOS.camera.z; }

  function worldToScreen(wx, wy) {
    var s = scale();
    var t = tilt();
    return {
      x: viewW * C.half + (wx - LOS.camera.x) * s,
      y: viewH * C.half + (wy - LOS.camera.y) * s * t
    };
  }

  function screenToWorld(sx, sy) {
    var s = scale();
    var t = tilt();
    return {
      x: LOS.camera.x + (sx - viewW * C.half) / s,
      y: LOS.camera.y + (sy - viewH * C.half) / (s * t)
    };
  }

  function clampCamera() {
    if (!viewW || !viewH) return;
    var cam = LOS.camera;
    cam.z = Math.max(CAM.minZ, Math.min(CAM.maxZ, cam.z));
    var s = fitScale() * cam.z;
    var b = worldBounds();
    var bw = b.x2 - b.x1, bh = b.y2 - b.y1;
    var halfW = (viewW * C.half) / s;
    var halfH = (viewH * C.half) / (s * tilt());
    if (halfW * 2 >= bw) cam.x = b.x1 + bw * C.half;
    else cam.x = Math.max(b.x1 + halfW, Math.min(b.x2 - halfW, cam.x));
    if (halfH * 2 >= bh) cam.y = b.y1 + bh * C.half;
    else cam.y = Math.max(b.y1 + halfH, Math.min(b.y2 - halfH, cam.y));
  }

  function lodForZoom(z) {
    if (z < CAM.lodL1From) return 'L0';
    if (z <= CAM.lodL2From) return 'L1';
    return 'L2';
  }

  function isMapVisible() {
    return !!(LOS.state.screen === 'game' && LOS.state.tab === DATA.tabs[0].id);
  }

  function shouldLoop() {
    return !!(LOS.settings.animations && isMapVisible());
  }

  function hexWithAlpha(hex, alpha) {
    var clean = hex.replace('#', '');
    var r = parseInt(clean.slice(0, 2), 16);
    var g = parseInt(clean.slice(2, 4), 16);
    var b = parseInt(clean.slice(4, 6), 16);
    return 'rgba(' + r + ',' + g + ',' + b + ',' + alpha.toFixed(3) + ')';
  }

  function tracePolyScreen(context, poly) {
    if (!poly || !poly.length) return;
    var p0 = worldToScreen(poly[0][0], poly[0][1]);
    context.beginPath();
    context.moveTo(p0.x, p0.y);
    for (var i = 1; i < poly.length; i += 1) {
      var pi = worldToScreen(poly[i][0], poly[i][1]);
      context.lineTo(pi.x, pi.y);
    }
    context.closePath();
  }

  function traceShape(context, type, cx, cy, scaleFactor) {
    var geom = M.geometry[type] || M.geometry.home;
    context.beginPath();
    if (type === 'corp') {
      var side = geom.size * scaleFactor;
      context.rect(cx - side * C.half, cy - side * C.half, side, side);
    } else if (type === 'server') {
      var sides = geom.hexSides;
      var radius = geom.radius * scaleFactor;
      for (var i = 0; i < sides; i += 1) {
        var angle = -Math.PI * C.half + (i / sides) * FULL;
        var px = cx + Math.cos(angle) * radius;
        var py = cy + Math.sin(angle) * radius;
        if (i === 0) context.moveTo(px, py);
        else context.lineTo(px, py);
      }
      context.closePath();
    } else if (geom.diamond) {
      // Diamond для bridge-relay (остров/мост)
      var r = geom.radius * scaleFactor;
      context.moveTo(cx, cy - r);
      context.lineTo(cx + r, cy);
      context.lineTo(cx, cy + r);
      context.lineTo(cx - r, cy);
      context.closePath();
    } else {
      context.arc(cx, cy, geom.radius * scaleFactor, 0, FULL);
    }
  }

  function drawLockGlyph(context, x, y, size, color) {
    context.save();
    context.strokeStyle = color;
    context.lineWidth = M.lines.lockGlyphWidth;
    context.lineCap = 'round';
    context.beginPath();
    context.arc(x, y - size * 0.28, size * 0.3, Math.PI, FULL);
    context.stroke();
    context.beginPath();
    context.rect(x - size * 0.42, y - size * 0.28, size * 0.84, size * 0.62);
    context.stroke();
    context.restore();
  }

  function buildAggregates() {
    var world = LOS.world;
    var nodes = LOS.state.nodes || [];
    var districts = {};
    var streets = {};
    var i;
    for (i = 0; i < world.districts.length; i += 1) districts[world.districts[i].id] = { owned: 0, total: 0 };
    for (i = 0; i < world.streets.length; i += 1) streets[world.streets[i].id] = { owned: 0, total: 0, capturing: 0 };

    for (i = 0; i < nodes.length; i += 1) {
      var n = nodes[i];
      if (districts[n.districtId]) {
        districts[n.districtId].total += 1;
        if (n.status === 'owned') districts[n.districtId].owned += 1;
      }
      if (streets[n.streetId]) {
        streets[n.streetId].total += 1;
        if (n.status === 'owned') streets[n.streetId].owned += 1;
        if (n.status === 'capturing') streets[n.streetId].capturing += 1;
      }
    }
    return { districts: districts, streets: streets };
  }

  // ---------------------------------------------------------------------------
  // Границы районов, заливка по доле заражения, точки scatter и подписи L0
  // ---------------------------------------------------------------------------
  function drawDistrictOverlays(context, band, agg, control) {
    var world = LOS.world;
    var colors = M.colors;
    var l0 = M.l0;

    // Фоновые районы (zones kind 'district') — тинт + лёгкий контур (не в контроле)
    for (var zdi = 0; zdi < world.zones.length; zdi += 1) {
      var zd = world.zones[zdi];
      if (zd.kind !== 'district') continue;
      context.save();
      tracePolyScreen(context, zd.polygon);
      context.fillStyle = 'rgba(40, 48, 56, 0.10)';
      context.fill();
      context.strokeStyle = 'rgba(60, 74, 84, 0.55)';
      context.lineWidth = 1;
      context.setLineDash([4, 4]);
      context.stroke();
      context.setLineDash([]);
      context.restore();
    }

    for (var di = 0; di < world.districts.length; di += 1) {
      var d = world.districts[di];
      var info = agg.districts[d.id] || { owned: 0, total: 1 };
      var share = info.total ? info.owned / info.total : 0;
      var controlled = control && control.districts && control.districts[d.id];

      context.save();
      tracePolyScreen(context, d.polygon);

      // Заливка района по доле заражения: зелёный alpha 0.05..0.25 (при заражении > 0)
      if (share > 0) {
        var greenAlpha = colors.districtFillMinAlpha +
          share * (colors.districtFillMaxAlpha - colors.districtFillMinAlpha);
        context.fillStyle = hexWithAlpha(colors.owned, band === 'L0' ? greenAlpha : greenAlpha * 0.45);
        context.fill();
      }

      // Граница района: пунктир 2px #2a3a4a; контролируемый — сплошная зелёная
      if (controlled) {
        context.strokeStyle = colors.districtControlledBorder;
        context.lineWidth = l0.borderWidth;
        context.setLineDash([]);
      } else {
        context.strokeStyle = colors.districtBorder;
        context.lineWidth = l0.borderWidth;
        context.setLineDash(l0.borderDash);
      }
      context.stroke();
      context.setLineDash([]);
      context.restore();
    }

    if (band !== 'L0') return;

    // Точки заражения внутри района (owned × 3, scatter по seed) + тусклые точки свободных узлов
    var nodes = LOS.state.nodes || [];
    context.save();
    for (var rdi = 0; rdi < world.districts.length; rdi += 1) {
      var dist = world.districts[rdi];
      var dInfo = agg.districts[dist.id] || { owned: 0 };
      var dotCount = Math.min(dist.scatterDots.length, dInfo.owned * l0.scatterPerOwned);
      if (dotCount > 0) {
        context.fillStyle = colors.scatterOwned;
        context.beginPath();
        for (var si = 0; si < dotCount; si += 1) {
          var spt = worldToScreen(dist.scatterDots[si][0], dist.scatterDots[si][1]);
          context.moveTo(spt.x + l0.scatterRadius, spt.y);
          context.arc(spt.x, spt.y, l0.scatterRadius, 0, FULL);
        }
        context.fill();
      }
    }

    // Тусклые точки свободных узлов (и маркеры активных захватов)
    context.fillStyle = colors.scatterFree;
    context.beginPath();
    for (var ni = 0; ni < nodes.length; ni += 1) {
      var nd = nodes[ni];
      if (nd.status !== 'free') continue;
      var np = worldToScreen(nd.x, nd.y);
      context.moveTo(np.x + l0.freeDotRadius, np.y);
      context.arc(np.x, np.y, l0.freeDotRadius, 0, FULL);
    }
    context.fill();

    // Подписи районов в центроиде: uppercase + процент заражения
    var s = scale();
    var fontPx = Math.max(l0.labelMinPx, Math.min(l0.labelMaxPx, Math.round(l0.labelWorldSize * s * 3.1)));
    for (var li = 0; li < world.districts.length; li += 1) {
      var dr = world.districts[li];
      var cp = worldToScreen(dr.centroid.x, dr.centroid.y);
      var dAgg = agg.districts[dr.id] || { owned: 0, total: 1 };
      var pct = dAgg.total ? Math.round((dAgg.owned / dAgg.total) * C.percentBase) : 0;
      var ctrlOk = control && control.districts && control.districts[dr.id];
      var titleText = ctrlOk
        ? (LOS.displayName(dr.name, dr.generic) + ' ' + M.checkGlyph)
        : LOS.displayName(dr.name, dr.generic);

      context.font = M.labelStyle.fontWeight + ' ' + fontPx + 'px ' + M.fontFamily;
      context.textAlign = M.labelStyle.centerAlign;
      context.textBaseline = M.labelStyle.baseline;
      context.lineJoin = 'round';
      context.strokeStyle = colors.districtLabelHalo;
      context.lineWidth = 4;
      context.strokeText(titleText, cp.x, cp.y - 4);
      context.fillStyle = ctrlOk ? colors.owned : colors.districtLabel;
      context.fillText(titleText, cp.x, cp.y - 4);

      // Процент заражения под именем района
      var pctText = pct + M.shareSuffix;
      context.font = M.labelStyle.fontWeight + ' ' + l0.shareFontSize + 'px ' + M.fontFamily;
      var tw = context.measureText(pctText).width;
      var bw = tw + l0.sharePadX * 2;
      var bh = l0.shareFontSize + l0.sharePadY * 2;
      var py = cp.y + l0.shareOffsetY;
      context.fillStyle = colors.districtShareBack;
      context.fillRect(cp.x - bw * C.half, py - bh * C.half, bw, bh);
      context.strokeStyle = ctrlOk ? colors.districtControlledBorder : colors.districtBorder;
      context.lineWidth = 1;
      context.strokeRect(cp.x - bw * C.half, py - bh * C.half, bw, bh);
      context.fillStyle = ctrlOk ? colors.owned : colors.districtShareText;
      context.fillText(pctText, cp.x, py);
    }
    context.restore();
  }

  // ---------------------------------------------------------------------------
  // Рёбра графа и пакеты распространения (аналог маршрутов Plague Inc.)
  // ---------------------------------------------------------------------------
  function drawEdgesAndPackets(context, nodeById, animActive, nowMs) {
    if (!LOS.state.networkVisible) return;

    var world = LOS.world;
    var edges = world.edges || [];
    var colors = M.colors;
    var ec = M.edge;

    var baseBatch = [];
    var ownedBatch = [];
    var hoverEdge = null;
    var i;

    for (i = 0; i < edges.length; i += 1) {
      var e = edges[i];
      var a = nodeById[e.from];
      var b = nodeById[e.to];
      if (!a || !b) continue;
      var pa = worldToScreen(a.x, a.y);
      var pb = worldToScreen(b.x, b.y);
      // Culling по viewport
      if (Math.max(pa.x, pb.x) < -20 || Math.min(pa.x, pb.x) > viewW + 20 ||
          Math.max(pa.y, pb.y) < -20 || Math.min(pa.y, pb.y) > viewH + 20) {
        continue;
      }
      if (e.id === hoveredEdgeId) {
        hoverEdge = { e: e, pa: pa, pb: pb };
      } else if (a.status === 'owned' && b.status === 'owned') {
        ownedBatch.push(pa, pb);
      } else {
        baseBatch.push(pa, pb);
      }
    }

    context.save();
    context.lineCap = 'round';

    // 1. Базовые рёбра #1d3a4a 1.5px (одним батчем)
    if (baseBatch.length) {
      context.strokeStyle = colors.edgeBase;
      context.lineWidth = ec.baseWidth;
      context.beginPath();
      for (i = 0; i < baseBatch.length; i += 2) {
        context.moveTo(baseBatch[i].x, baseBatch[i].y);
        context.lineTo(baseBatch[i + 1].x, baseBatch[i + 1].y);
      }
      context.stroke();
    }

    // 2. Owned–Owned рёбра (зелёные 40% alpha)
    if (ownedBatch.length) {
      context.strokeStyle = colors.edgeOwned;
      context.lineWidth = ec.ownedWidth;
      context.beginPath();
      for (i = 0; i < ownedBatch.length; i += 2) {
        context.moveTo(ownedBatch[i].x, ownedBatch[i].y);
        context.lineTo(ownedBatch[i + 1].x, ownedBatch[i + 1].y);
      }
      context.stroke();
    }

    // 3. Ребро при hover
    if (hoverEdge) {
      context.strokeStyle = colors.edgeHover;
      context.lineWidth = ec.hoverWidth;
      context.beginPath();
      context.moveTo(hoverEdge.pa.x, hoverEdge.pa.y);
      context.lineTo(hoverEdge.pb.x, hoverEdge.pb.y);
      context.stroke();
    }

    // 4. Активные захваты: анимированный пунктир + 3 точки-пакета от источника к цели
    var nodes = LOS.state.nodes || [];
    var elapsedSec = (nowMs - animOriginTs) / C.msPerSecond;
    for (i = 0; i < nodes.length; i += 1) {
      var target = nodes[i];
      if (target.status !== 'capturing') continue;
      var src = target.captureSourceId ? nodeById[target.captureSourceId] : null;
      if (!src) continue;
      var ps = worldToScreen(src.x, src.y);
      var pt = worldToScreen(target.x, target.y);
      var dx = pt.x - ps.x;
      var dy = pt.y - ps.y;
      var len = Math.sqrt(dx * dx + dy * dy) || 1;

      context.save();
      context.strokeStyle = colors.edgeCapturing;
      context.lineWidth = ec.capturingWidth;
      context.setLineDash(ec.dashPattern);
      context.lineDashOffset = animActive ? -(elapsedSec * ec.dashSpeedPxPerSec) : 0;
      context.beginPath();
      context.moveTo(ps.x, ps.y);
      context.lineTo(pt.x, pt.y);
      context.stroke();
      context.setLineDash([]);

      // 3 точки-пакета (скорость 60 px/сек по экрану)
      var count = ec.packetCount;
      var cycle = Math.max(40, len);
      for (var k = 0; k < count; k += 1) {
        var frac = animActive
          ? (((elapsedSec * ec.packetSpeedScreenPx) / cycle) + k / count) % 1
          : (k + 0.5) / count;
        var px = ps.x + dx * frac;
        var py = ps.y + dy * frac;

        context.fillStyle = colors.packetGlow;
        context.beginPath();
        context.arc(px, py, ec.packetGlowRadius, 0, FULL);
        context.fill();

        context.fillStyle = colors.packetFill;
        context.beginPath();
        context.arc(px, py, ec.packetRadius, 0, FULL);
        context.fill();

        context.fillStyle = colors.packetCore;
        context.beginPath();
        context.arc(px, py, ec.packetRadius * 0.45, 0, FULL);
        context.fill();
      }
      context.restore();
    }

    context.restore();
  }

  // ---------------------------------------------------------------------------
  // Подсветка контролируемых улиц и подписи улиц вдоль дороги под её углом (L1/L2)
  // ---------------------------------------------------------------------------
  function drawStreetLabelsAndGlow(context, agg, control) {
    var world = LOS.world;
    var colors = M.colors;
    var sl = M.streetLabel;
    var s = scale();

    context.save();
    for (var i = 0; i < world.streets.length; i += 1) {
      var st = world.streets[i];
      if (!st.points || st.points.length < 2) continue;
      var p0 = st.points[0], pn = st.points[st.points.length - 1];
      var a = worldToScreen(p0[0], p0[1]);
      var b = worldToScreen(pn[0], pn[1]);
      if (Math.max(a.x, b.x) < -60 || Math.min(a.x, b.x) > viewW + 60) continue;
      if (Math.max(a.y, b.y) < -60 || Math.min(a.y, b.y) > viewH + 60) continue;

      var controlled = control && control.streets && control.streets[st.id];
      var info = agg.streets[st.id] || { capturing: 0 };

      if (controlled || info.capturing > 0) {
        context.strokeStyle = controlled ? colors.streetControlledGlow : colors.streetCapturing;
        context.lineWidth = controlled ? Math.max(8, 18 * s) : Math.max(3, 8 * s);
        context.lineCap = 'round';
        context.beginPath();
        context.moveTo(a.x, a.y);
        context.lineTo(b.x, b.y);
        context.stroke();
      }

      // Подпись улицы вдоль дороги под её углом, 11px, только L1/L2
      var mx = (a.x + b.x) * C.half;
      var my = (a.y + b.y) * C.half;
      context.save();
      context.translate(mx, my);
      context.rotate((st.angleDeg || 0) * Math.PI / 180);
      context.font = M.labelStyle.fontWeight + ' ' + sl.fontSize + 'px ' + M.fontFamily;
      context.textAlign = M.labelStyle.centerAlign;
      context.textBaseline = M.labelStyle.baseline;
      context.lineJoin = 'round';
      context.strokeStyle = colors.streetLabelHalo;
      context.lineWidth = 3;
      var streetLabelText = LOS.displayName(st.displayName, st.displayNameGeneric);
      context.strokeText(streetLabelText, 0, -32);
      context.fillStyle = controlled ? colors.owned : colors.streetLabel;
      context.fillText(streetLabelText, 0, -32);
      context.restore();
    }
    context.restore();
  }

  // ---------------------------------------------------------------------------
  // Здания узлов: заливка при захвате (плавно 1.0 сек при анимациях) и контуры
  // ---------------------------------------------------------------------------
  function getCaptureFillRatio(nodeId, animActive, nowMs) {
    if (!animActive) return 1;
    for (var i = 0; i < captureEffects.length; i += 1) {
      if (captureEffects[i].nodeId === nodeId) {
        return Math.min(1, (nowMs - captureEffects[i].startTs) / M.captureAnim.fillMs);
      }
    }
    return 1;
  }

  function drawNodeBuildings(context, nodeById, animActive, nowMs) {
    var world = LOS.world;
    var colors = M.colors;
    var s = scale();
    var nodes = LOS.state.nodes || [];

    context.save();
    for (var i = 0; i < nodes.length; i += 1) {
      var node = nodes[i];
      var b = world.buildingById[node.buildingId];
      if (!b) continue;
      var p = worldToScreen(b.x, b.y);
      var w = b.w * s;
      var h = b.h * s * tilt();
      if (p.x + w < -20 || p.y + h < -20 || p.x > viewW + 20 || p.y > viewH + 20) continue;

      var gate = LOS.getNodeGate(node);
      if (node.status === 'owned') {
        var fillAlpha = 0.36 * getCaptureFillRatio(node.id, animActive, nowMs);
        context.fillStyle = hexWithAlpha(colors.owned, fillAlpha);
        context.fillRect(p.x, p.y, w, h);
        context.strokeStyle = colors.buildingOwnedStroke;
        context.lineWidth = M.lines.outlineWidth;
        context.strokeRect(p.x, p.y, w, h);
      } else if (node.status === 'capturing') {
        context.strokeStyle = colors.buildingCapturingStroke;
        context.lineWidth = M.lines.outlineWidth;
        context.strokeRect(p.x, p.y, w, h);
      } else {
        context.strokeStyle = gate.locked ? colors.buildingLockedStroke : colors.buildingIdleStroke;
        context.lineWidth = 1.4;
        context.strokeRect(p.x, p.y, w, h);
      }
    }
    context.restore();
  }

  // ---------------------------------------------------------------------------
  // Ориентиры и POI-атмосфера (подписи)
  // ---------------------------------------------------------------------------
  function drawLandmarksAndPoi(context, band) {
    var world = LOS.world;
    var showPoi = band === 'L2';
    var s = scale();
    var real = LOS.useRealNames();

    function dot(x, y, r, color, label, dim) {
      if (x < -40 || x > viewW + 40 || y < -40 || y > viewH + 40) return;
      context.save();
      context.fillStyle = color;
      context.beginPath();
      context.arc(x, y, r, 0, FULL);
      context.fill();
      if (label) {
        context.font = M.labelStyle.fontWeight + ' ' + M.landmark.fontSize + 'px ' + M.fontFamily;
        context.textAlign = M.labelStyle.leftAlign;
        context.textBaseline = M.labelStyle.baseline;
        context.lineJoin = 'round';
        context.strokeStyle = dim ? M.colors.labelHalo : M.colors.landmarkHalo;
        context.lineWidth = 3;
        context.strokeText(label, x + r + 3, y);
        context.fillStyle = dim ? M.colors.landmarkDim : M.colors.landmark;
        context.fillText(label, x + r + 3, y);
      }
      context.restore();
    }

    // Ориентиры (иконки-точки + подпись на L1/L2)
    if (band !== 'L0') {
      var lms = world.landmarks || [];
      for (var i = 0; i < lms.length; i += 1) {
        var lm = lms[i];
        var p = worldToScreen(lm.x, lm.y);
        dot(p.x, p.y, M.landmark.radius, M.colors.landmark, LOS.displayName(lm.name, lm.generic), false);
      }
    }
    // POI-атмосфера (--dim, только L2)
    if (showPoi) {
      var pois = world.poi || [];
      for (var j = 0; j < pois.length; j += 1) {
        var poi = pois[j];
        var pp = worldToScreen(poi.x, poi.y);
        dot(pp.x, pp.y, M.landmark.poiRadius, M.colors.landmarkDim, LOS.displayName(poi.name, poi.generic), true);
      }
    }
  }

  // Расходящся кольца 0.6 сек при завершении захвата (только при анимациях ВКЛ)
  function drawCaptureRings(context, nodeById, animActive, nowMs) {
    if (!animActive || !captureEffects.length) return;
    var ca = M.captureAnim;
    var stillAlive = [];
    for (var i = 0; i < captureEffects.length; i += 1) {
      var ef = captureEffects[i];
      var elapsed = nowMs - ef.startTs;
      if (elapsed < ca.fillMs) stillAlive.push(ef);
      if (elapsed >= 0 && elapsed < ca.ringMs) {
        var node = nodeById[ef.nodeId];
        if (!node) continue;
        var pos = worldToScreen(node.x, node.y);
        var t = elapsed / ca.ringMs;
        var r = 6 + t * ca.ringMaxRadius;
        context.save();
        context.strokeStyle = hexWithAlpha(M.colors.owned, (1 - t) * 0.9);
        context.lineWidth = ca.ringWidth * (1 - t * 0.5);
        context.beginPath();
        context.arc(pos.x, pos.y, r, 0, FULL);
        context.stroke();
        context.restore();
      }
    }
    captureEffects = stillAlive;
  }

  // ---------------------------------------------------------------------------
  // Узлы (L1 и L2) с culling по viewport
  // ---------------------------------------------------------------------------
  function drawNodes(context, band, nodeById, animActive, nowMs) {
    var nodes = LOS.state.nodes || [];
    var colors = M.colors;
    var showLabels = band === 'L2';
    var tickInterval = BAL.tickMs / (LOS.state.speed || 1);
    var elapsedSinceTick = (animActive && !LOS.state.paused && lastStateTs > 0)
      ? Math.max(0, Math.min(tickInterval, nowMs - lastStateTs))
      : 0;
    var labelFont = M.labelStyle.fontWeight + ' ' + M.labelStyle.fontSize + 'px ' + M.fontFamily;

    for (var i = 0; i < nodes.length; i += 1) {
      var node = nodes[i];
      var pos = worldToScreen(node.x, node.y);
      var geom = M.geometry[node.type] || M.geometry.home;
      var margin = geom.bound + M.hitPadding + (showLabels ? 24 : 6);
      if (pos.x < -margin || pos.y < -margin || pos.x > viewW + margin || pos.y > viewH + margin) continue;

      var gate = LOS.getNodeGate(node);
      var isLocked = gate.locked && node.status === 'free';
      var isHover = hoveredNodeId === node.id;

      var stroke = colors.freeReachable;
      var fill = colors.freeFill;
      if (node.status === 'owned') { stroke = colors.owned; fill = colors.ownedFill; }
      else if (node.status === 'capturing') { stroke = colors.capturing; fill = colors.capturingFill; }
      else if (isLocked) { stroke = colors.locked; fill = colors.lockedFill; }

      context.save();

      if (animActive && node.status === 'owned') {
        var wave = (Math.sin(nowMs * M.pulse.speed + i * 0.45) + 1) * C.half;
        var haloR = geom.bound + M.pulse.haloBase + wave * M.pulse.haloExtra;
        var alpha = M.pulse.minAlpha + wave * (M.pulse.maxAlpha - M.pulse.minAlpha);
        context.strokeStyle = hexWithAlpha(colors.owned, alpha);
        context.lineWidth = M.lines.ringWidth;
        context.beginPath();
        context.arc(pos.x, pos.y, haloR, 0, FULL);
        context.stroke();
      }

      if (node.status === 'capturing') {
        var capSec = BAL.nodeTypes[node.type].captureSec;
        var subStep = (elapsedSinceTick / tickInterval) / capSec;
        var progress = animActive ? Math.min(0.99, node.progress + subStep) : node.progress;
        var radius = geom.bound + M.ring.gap;
        var start = FULL * M.ring.startAngleRatio;
        context.lineWidth = M.lines.ringWidth;
        context.strokeStyle = colors.ringTrack;
        context.beginPath();
        context.arc(pos.x, pos.y, radius, 0, FULL);
        context.stroke();
        context.strokeStyle = colors.capturing;
        context.beginPath();
        context.arc(pos.x, pos.y, radius, start, start + FULL * Math.max(0.02, Math.min(1, progress)));
        context.stroke();
      }

      traceShape(context, node.type, pos.x, pos.y, 1);
      context.fillStyle = fill;
      context.fill();
      context.strokeStyle = stroke;
      context.lineWidth = M.lines.nodeStroke;
      context.stroke();

      if (node.status === 'owned') {
        context.fillStyle = colors.owned;
        context.beginPath();
        context.arc(pos.x, pos.y, M.coreRadius, 0, FULL);
        context.fill();
      }

      if (isLocked) {
        drawLockGlyph(context, pos.x + M.lockGlyph.offsetX, pos.y + M.lockGlyph.offsetY, M.lockGlyph.size, colors.lockGlyph);
      }

      if (isHover) {
        context.strokeStyle = colors.hoverRing;
        context.lineWidth = M.lines.hoverRingWidth;
        context.beginPath();
        context.arc(pos.x, pos.y, geom.bound + M.ring.gap + M.hoverOffset, 0, FULL);
        context.stroke();
      }

      if (showLabels) {
        context.font = labelFont;
        context.textAlign = M.labelStyle.centerAlign;
        context.textBaseline = M.labelStyle.baseline;
        context.lineJoin = 'round';
        context.strokeStyle = colors.labelHalo;
        context.lineWidth = M.labelStyle.haloWidth;
        context.strokeText(node.id, pos.x, pos.y + geom.labelOffset);
        context.fillStyle = isHover ? colors.labelHover : (isLocked ? colors.locked : colors.label);
        context.fillText(node.id, pos.x, pos.y + geom.labelOffset);
      }
      context.restore();
    }
  }

  // ---------------------------------------------------------------------------
  // Мини-карта 180×140 в левом нижнем углу canvas
  // ---------------------------------------------------------------------------
  function getMinimapRect() {
    return {
      x: MINI.margin,
      y: viewH - MINI.margin - MINI.height,
      w: MINI.width,
      h: MINI.height
    };
  }

  function minimapInner(rect) {
    var world = LOS.world;
    var b = world.bounds;
    var bw = b.x2 - b.x1, bh = b.y2 - b.y1;
    var innerScale = Math.min((rect.w - MINI.pad * 2) / bw, (rect.h - MINI.pad * 2) / (bh * tilt()));
    var innerW = bw * innerScale;
    var innerH = bh * innerScale * tilt();
    return {
      scale: innerScale,
      ox: rect.x + (rect.w - innerW) * C.half,
      oy: rect.y + (rect.h - innerH) * C.half,
      w: innerW,
      h: innerH
    };
  }

  function minimapToWorld(sx, sy) {
    var rect = getMinimapRect();
    var inner = minimapInner(rect);
    var b = LOS.world.bounds;
    return {
      x: b.x1 + (sx - inner.ox) / inner.scale,
      y: b.y1 + (sy - inner.oy) / (inner.scale * tilt())
    };
  }

  function drawMinimap(context, agg, control) {
    var world = LOS.world;
    var rect = getMinimapRect();
    var inner = minimapInner(rect);
    var s = inner.scale;

    context.save();
    context.fillStyle = MINI.bg;
    context.fillRect(rect.x, rect.y, rect.w, rect.h);
    context.strokeStyle = MINI.border;
    context.lineWidth = MINI.lineWidth;
    context.strokeRect(rect.x + C.half, rect.y + C.half, rect.w - 1, rect.h - 1);

    var b = world.bounds;
    var mx = function (wx) { return inner.ox + (wx - b.x1) * s; };
    var my = function (wy) { return inner.oy + (wy - b.y1) * s * tilt(); };

    // Полигоны районов
    world.districts.forEach(function (d) {
      var poly = d.polygon;
      context.beginPath();
      context.moveTo(mx(poly[0][0]), my(poly[0][1]));
      for (var i = 1; i < poly.length; i += 1) {
        context.lineTo(mx(poly[i][0]), my(poly[i][1]));
      }
      context.closePath();

      context.fillStyle = MINI.districtFill;
      context.fill();

      var info = agg.districts[d.id] || { owned: 0, total: 1 };
      var share = info.total ? info.owned / info.total : 0;
      if (share > 0) {
        context.fillStyle = MINI.shareOverlay + (share * 0.55).toFixed(3) + ')';
        context.fill();
      }
      var controlled = control && control.districts && control.districts[d.id];
      context.strokeStyle = controlled ? MINI.districtControlledStroke : MINI.districtStroke;
      context.lineWidth = controlled ? MINI.lineWidth + 0.5 : MINI.lineWidth;
      context.stroke();
    });

    // Фоновые районы (zones kind 'district') — тинт + контур
    world.zones.forEach(function (zd) {
      if (zd.kind !== 'district') return;
      var poly = zd.polygon;
      context.beginPath();
      context.moveTo(mx(poly[0][0]), my(poly[0][1]));
      for (var zi = 1; zi < poly.length; zi += 1) {
        context.lineTo(mx(poly[zi][0]), my(poly[zi][1]));
      }
      context.closePath();
      context.fillStyle = 'rgba(40, 48, 56, 0.18)';
      context.fill();
      context.strokeStyle = 'rgba(60, 74, 84, 0.5)';
      context.lineWidth = 1;
      context.stroke();
    });

    // Река в мини-карте
    var rPts = world.river.points;
    context.strokeStyle = MINI.riverColor;
    context.lineWidth = 2;
    context.beginPath();
    context.moveTo(mx(rPts[0][0]), my(rPts[0][1]));
    for (var ri = 1; ri < rPts.length; ri += 1) {
      context.lineTo(mx(rPts[ri][0]), my(rPts[ri][1]));
    }
    context.stroke();

    // Рамка viewport
    var cam = LOS.camera;
    var curScale = scale();
    var b = world.bounds;
    var vx1 = cam.x - (viewW * C.half) / curScale;
    var vy1 = cam.y - (viewH * C.half) / (curScale * tilt());
    var vx2 = cam.x + (viewW * C.half) / curScale;
    var vy2 = cam.y + (viewH * C.half) / (curScale * tilt());
    var mx1 = mx(Math.max(b.x1, Math.min(b.x2, vx1)));
    var my1 = my(Math.max(b.y1, Math.min(b.y2, vy1)));
    var mx2 = mx(Math.max(b.x1, Math.min(b.x2, vx2)));
    var my2 = my(Math.max(b.y1, Math.min(b.y2, vy2)));
    context.fillStyle = MINI.viewportFill;
    context.fillRect(mx1, my1, Math.max(1, mx2 - mx1), Math.max(1, my2 - my1));
    context.strokeStyle = MINI.viewportStroke;
    context.lineWidth = MINI.lineWidth;
    context.strokeRect(mx1 + C.half, my1 + C.half, Math.max(1, mx2 - mx1), Math.max(1, my2 - my1));

    context.restore();
  }

  // ---------------------------------------------------------------------------
  // Главная отрисовка кадра
  // ---------------------------------------------------------------------------
  function draw(nowMs) {
    if (!ctx || !canvas || !LOS.world || viewW <= 0 || viewH <= 0) return;
    var time = typeof nowMs === 'number' ? nowMs : (global.performance ? global.performance.now() : 0);
    if (!animOriginTs) animOriginTs = time;
    var animActive = shouldLoop();
    var cam = LOS.camera;
    var band = lodForZoom(cam.z);
    var control = LOS.ensureControl ? LOS.ensureControl() : null;
    var agg = buildAggregates();
    var s = scale();

    // delta для симуляции агентов (пауза и «Анимации: ВЫКЛ» дают нулевой шаг)
    var agentDt = 0;
    if (animActive && !LOS.state.paused && lastDrawTs > 0) {
      agentDt = Math.min(0.1, (time - lastDrawTs) / C.msPerSecond);
    }
    lastDrawTs = time;

    var nodes = LOS.state.nodes || [];
    var nodeById = Object.create(null);
    for (var i = 0; i < nodes.length; i += 1) nodeById[nodes[i].id] = nodes[i];

    ctx.save();
    // Масштабирование через setTransform: чёткие линии при DPR > 1
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.fillStyle = M.colors.bg;
    ctx.fillRect(0, 0, viewW, viewH);

    // 1. Статичный слой города (offscreen, прямоугольный по bounds, tilt уже внутри)
    var layer = LOS.city.ensureLayer(band, dpr);
    var b = worldBounds();
    var tl = worldToScreen(b.x1, b.y1);
    var s = scale();
    var dw = (b.x2 - b.x1) * s;
    var dh = (b.y2 - b.y1) * s * tilt();
    ctx.imageSmoothingEnabled = true;
    ctx.drawImage(layer, tl.x, tl.y, dw, dh);

    // 2. Полигоны районов: заливка по доле заражения и пунктирные/зелёные границы
    drawDistrictOverlays(ctx, band, agg, control);

    // 3. Здания узлов + подсветка/подписи улиц (L1/L2)
    if (band !== 'L0') {
      drawNodeBuildings(ctx, nodeById, animActive, time);
      drawStreetLabelsAndGlow(ctx, agg, control);
    }

    // 3b. Жизнь города: машины и жители (L0 — потоки точками, L2 — кузовы и фары).
    // Рисуются ПЕРЕД рёбрами/пакетами/узлами; при «Анимации: ВЫКЛ» не рисуются вовсе.
    if (animActive && LOS.agents) {
      agentView.scale = s;
      agentView.tilt = tilt();
      agentView.ox = viewW * C.half - cam.x * s;
      agentView.oy = viewH * C.half - cam.y * s * tilt();
      agentView.x1 = cam.x - (viewW * C.half) / s - DATA.agents.cullMarginU;
      agentView.y1 = cam.y - (viewH * C.half) / (s * tilt()) - DATA.agents.cullMarginU;
      agentView.x2 = cam.x + (viewW * C.half) / s + DATA.agents.cullMarginU;
      agentView.y2 = cam.y + (viewH * C.half) / (s * tilt()) + DATA.agents.cullMarginU;
      LOS.agents.frame(ctx, agentDt, band, agentView);
    }

    // 4. ВСЕ рёбра графа и пакеты распространения (пока тумблер «Сеть» ВКЛ)
    drawEdgesAndPackets(ctx, nodeById, animActive, time);

    // 5. Узлы (L1/L2) + кольца захвата
    if (band !== 'L0') {
      drawNodes(ctx, band, nodeById, animActive, time);
    }
    drawLandmarksAndPoi(ctx, band);
    drawCaptureRings(ctx, nodeById, animActive, time);

    // 6. Подпись и мини-карта
    ctx.font = M.captionStyle.fontSize + 'px ' + M.fontFamily;
    ctx.fillStyle = M.colors.caption;
    ctx.textAlign = M.labelStyle.leftAlign;
    ctx.textBaseline = M.labelStyle.baseline;
    ctx.fillText(M.caption, M.captionStyle.x, M.captionStyle.y);

    drawMinimap(ctx, agg, control);
    ctx.restore();
  }

  // ---------------------------------------------------------------------------
  // Планировщик кадров
  // ---------------------------------------------------------------------------
  function requestRender() {
    if (loopRunning || singleRafId !== null) return;
    if (!isMapVisible()) return;
    singleRafId = global.requestAnimationFrame(function (ts) {
      singleRafId = null;
      draw(ts);
    });
  }

  function resizeCanvas() {
    if (!canvas || !container) return;
    var w = container.clientWidth;
    var h = container.clientHeight;
    if (w <= 0 || h <= 0) return;

    viewW = w;
    viewH = h;
    dpr = global.devicePixelRatio || C.dprFallback;

    var targetW = Math.round(w * dpr);
    var targetH = Math.round(h * dpr);
    if (canvas.width !== targetW || canvas.height !== targetH) {
      canvas.width = targetW;
      canvas.height = targetH;
    }
    if (LOS.city) LOS.city.invalidate();
    clampCamera();
    draw();
  }

  function tick(nowMs) {
    if (!shouldLoop()) {
      stopAnimationLoop();
      return;
    }
    draw(nowMs);
    rafId = global.requestAnimationFrame(tick);
  }

  function startAnimationLoop() {
    if (loopRunning) return;
    if (singleRafId !== null) {
      global.cancelAnimationFrame(singleRafId);
      singleRafId = null;
    }
    loopRunning = true;
    rafId = global.requestAnimationFrame(tick);
  }

  function stopAnimationLoop() {
    if (rafId !== null) {
      global.cancelAnimationFrame(rafId);
      rafId = null;
    }
    loopRunning = false;
  }

  function syncLoop() {
    if (shouldLoop()) startAnimationLoop();
    else {
      stopAnimationLoop();
      captureEffects = [];
      clampCamera();
      draw();
    }
  }

  // ---------------------------------------------------------------------------
  // Хит-тесты: узлы, рёбра, районы
  // ---------------------------------------------------------------------------
  function findNodeAt(clientX, clientY) {
    if (!canvas || viewW <= 0 || viewH <= 0) return null;
    var rect = canvas.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return null;
    var sx = ((clientX - rect.left) * viewW) / rect.width;
    var sy = ((clientY - rect.top) * viewH) / rect.height;
    var nodes = LOS.state.nodes || [];
    var best = null;
    var bestDist = Infinity;
    for (var i = nodes.length - 1; i >= 0; i -= 1) {
      var n = nodes[i];
      var pos = worldToScreen(n.x, n.y);
      var geom = M.geometry[n.type] || M.geometry.home;
      var dx = sx - pos.x;
      var dy = sy - pos.y;
      var limit = geom.bound + M.hitPadding;
      var d2 = dx * dx + dy * dy;
      if (d2 <= limit * limit && d2 < bestDist) {
        best = n;
        bestDist = d2;
      }
    }
    return best;
  }

  function pointToSegmentDistSq(px, py, ax, ay, bx, by) {
    var dx = bx - ax;
    var dy = by - ay;
    var len2 = dx * dx + dy * dy;
    if (len2 === 0) return (px - ax) * (px - ax) + (py - ay) * (py - ay);
    var t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / len2));
    var qx = ax + t * dx;
    var qy = ay + t * dy;
    return (px - qx) * (px - qx) + (py - qy) * (py - qy);
  }

  function findEdgeAt(clientX, clientY) {
    if (!LOS.state.networkVisible || !canvas || !LOS.world) return null;
    var rect = canvas.getBoundingClientRect();
    var sx = ((clientX - rect.left) * viewW) / rect.width;
    var sy = ((clientY - rect.top) * viewH) / rect.height;
    var nodes = LOS.state.nodes || [];
    var nodeById = Object.create(null);
    var i;
    for (i = 0; i < nodes.length; i += 1) nodeById[nodes[i].id] = nodes[i];

    var edges = LOS.world.edges || [];
    var best = null;
    var bestD2 = M.edge.hitThresholdPx * M.edge.hitThresholdPx;
    for (i = 0; i < edges.length; i += 1) {
      var e = edges[i];
      var a = nodeById[e.from];
      var b = nodeById[e.to];
      if (!a || !b) continue;
      var pa = worldToScreen(a.x, a.y);
      var pb = worldToScreen(b.x, b.y);
      var d2 = pointToSegmentDistSq(sx, sy, pa.x, pa.y, pb.x, pb.y);
      if (d2 <= bestD2) {
        bestD2 = d2;
        best = e;
      }
    }
    return best;
  }

  function buildNodeTooltip(node, clientX, clientY) {
    var tl = M.tooltipLabels;
    var eraOs = LOS.getCurrentEra ? LOS.getCurrentEra().os : DATA.eras[0].os;
    var gate = LOS.getNodeGate(node);
    var locked = gate.locked && node.status === 'free';
    var osValue = (node.status === 'owned' && node.osLabel) ? node.osLabel : eraOs;

    var statusText = M.statusNames[node.status];
    if (node.status === 'capturing') {
      statusText += ' (' + Math.round((node.progress || 0) * C.percentBase) + tl.progressSuffix + ')';
    }
    if (locked) statusText = M.statusNames.free + ' · ' + tl.lockedPrefix.trim();

    var effectiveIncome = LOS.getNodeIncome ? LOS.getNodeIncome(node) : node.income;
    var rows = [
      { text: tl.typePrefix + M.typeNames[node.type] },
      { text: tl.statusPrefix + statusText, tone: locked ? 'dim' : M.statusTone[node.status] },
      { text: tl.cpuPrefix + LOS.formatNumber(effectiveIncome) + tl.cpuSuffix, tone: 'green' }
    ];
    if (effectiveIncome !== node.income) {
      rows.push({ text: tl.cpuBasePrefix + node.income + tl.cpuSuffix, tone: 'dim' });
    }
    rows.push({ text: tl.osPrefix + osValue, tone: 'cyan' });
    rows.push({ text: tl.addressPrefix + LOS.world.getAddress(node) });

    if (locked) {
      var lockTemplate = gate.kind === 'river' ? tl.lockedRiver
        : (gate.kind === 'street' ? tl.lockedStreet : tl.lockedDistrict);
      rows.push({
        text: LOS.util.template(lockTemplate, { name: gate.name }),
        tone: 'amber'
      });
    } else if (node.status === 'free') {
      var sec = BAL.nodeTypes[node.type].captureSec;
      var slotsFree = LOS.getCaptureSlotsUsed() < BAL.captureSlots;
      rows.push({
        text: slotsFree ? (tl.captureTimePrefix + sec + tl.captureTimeSuffix) : tl.slotsBusy,
        tone: slotsFree ? 'green' : 'amber'
      });
    }

    return {
      key: 'node:' + node.id + ':' + node.status + ':' + Math.round((node.progress || 0) * 100) + ':' + (locked ? 'L' : 'U') + ':' + Math.round(effectiveIncome * 100),
      title: node.id,
      titleTone: locked ? 'dim' : M.statusTone[node.status],
      rows: rows,
      x: clientX,
      y: clientY
    };
  }

  function buildEdgeTooltip(edge, clientX, clientY) {
    var tl = M.tooltipLabels;
    var na = LOS.getNodeById(edge.from);
    var nb = LOS.getNodeById(edge.to);
    var active = (na && na.status === 'capturing' && na.captureSourceId === edge.to) ||
                 (nb && nb.status === 'capturing' && nb.captureSourceId === edge.from);
    var owned = na && nb && na.status === 'owned' && nb.status === 'owned';
    var stateLabel = active ? tl.edgeActive : (owned ? tl.edgeOwned : tl.edgeIdle);
    var tone = active ? 'amber' : (owned ? 'green' : 'cyan');

    return {
      key: 'edge:' + edge.id + ':' + (active ? 'A' : (owned ? 'O' : 'I')),
      title: LOS.util.template(tl.edgeFormat, { from: edge.from, to: edge.to, mbps: edge.mbps }),
      titleTone: tone,
      rows: [{ text: stateLabel, tone: tone }],
      x: clientX,
      y: clientY
    };
  }

  // ---------------------------------------------------------------------------
  // События указателя
  // ---------------------------------------------------------------------------
  function canvasPoint(event) {
    var rect = canvas.getBoundingClientRect();
    return {
      x: ((event.clientX - rect.left) * viewW) / rect.width,
      y: ((event.clientY - rect.top) * viewH) / rect.height
    };
  }

  function isInMinimap(sx, sy) {
    var rect = getMinimapRect();
    return sx >= rect.x && sy >= rect.y && sx <= rect.x + rect.w && sy <= rect.y + rect.h;
  }

  function jumpByMinimap(sx, sy) {
    var info = minimapToWorld(sx, sy);
    LOS.camera.x = info.x;
    LOS.camera.y = info.y;
    clampCamera();
    requestRender();
  }

  function openDistrictCardAtWorld(wx, wy) {
    var dist = LOS.world.getDistrictAt(wx, wy);
    if (!dist) return false;
    LOS.bus.emit('modal:open', { type: 'districtCard', params: { districtId: dist.id } });
    return true;
  }

  function handlePointerDown(event) {
    if (!canvas || event.button !== 0) return;
    var p = canvasPoint(event);
    if (isInMinimap(p.x, p.y)) {
      jumpByMinimap(p.x, p.y);
      dragState = null;
      return;
    }
    dragState = {
      startX: event.clientX,
      startY: event.clientY,
      camX: LOS.camera.x,
      camY: LOS.camera.y,
      moved: false,
      pointerId: event.pointerId
    };
    if (canvas.setPointerCapture) {
      try { canvas.setPointerCapture(event.pointerId); } catch (err) { /* старые браузеры */ }
    }
    LOS.bus.emit('tooltip:hide');
  }

  function handlePointerMove(event) {
    lastClientX = event.clientX;
    lastClientY = event.clientY;
    if (!canvas) return;

    if (dragState && event.pointerId === dragState.pointerId) {
      var dx = event.clientX - dragState.startX;
      var dy = event.clientY - dragState.startY;
      if (!dragState.moved) {
        var threshold = CAM.dragThresholdPx;
        if (dx * dx + dy * dy > threshold * threshold) {
          dragState.moved = true;
          canvas.classList.add('map-canvas--drag');
          LOS.bus.emit('tooltip:hide');
        }
      }
      if (dragState.moved) {
        var s = scale();
        var t = tilt();
        LOS.camera.x = dragState.camX - dx / s;
        LOS.camera.y = dragState.camY - dy / (s * t);
        clampCamera();
        requestRender();
      }
      return;
    }

    var p = canvasPoint(event);
    if (isInMinimap(p.x, p.y)) {
      canvas.classList.add('map-canvas--mini');
      canvas.classList.remove('map-canvas--point');
      hoveredNodeId = null;
      hoveredEdgeId = null;
      LOS.bus.emit('tooltip:show', {
        key: 'minimap-tip',
        rows: [{ text: DATA.hud.minimapCardTip, tone: 'cyan' }],
        x: event.clientX,
        y: event.clientY
      });
      return;
    }
    canvas.classList.remove('map-canvas--mini');

    var band = lodForZoom(LOS.camera.z);
    var node = band === 'L0' ? null : findNodeAt(event.clientX, event.clientY);
    var edge = node ? null : findEdgeAt(event.clientX, event.clientY);

    var nextNodeId = node ? node.id : null;
    var nextEdgeId = edge ? edge.id : null;

    if (nextNodeId !== hoveredNodeId || nextEdgeId !== hoveredEdgeId) {
      hoveredNodeId = nextNodeId;
      hoveredEdgeId = nextEdgeId;
      canvas.classList.toggle('map-canvas--point', !!(hoveredNodeId || band === 'L0'));
      requestRender();
    }

    if (node) {
      LOS.bus.emit('tooltip:show', buildNodeTooltip(node, event.clientX, event.clientY));
    } else if (edge) {
      LOS.bus.emit('tooltip:show', buildEdgeTooltip(edge, event.clientX, event.clientY));
    } else {
      LOS.bus.emit('tooltip:hide');
    }
  }

  function handlePointerUp(event) {
    if (!canvas) return;
    if (dragState && event.pointerId === dragState.pointerId) {
      var wasMoved = dragState.moved;
      dragState = null;
      canvas.classList.remove('map-canvas--drag');
      if (canvas.releasePointerCapture) {
        try { canvas.releasePointerCapture(event.pointerId); } catch (err) { /* игнорируем */ }
      }
      if (!wasMoved && event.button === 0) {
        var p = canvasPoint(event);
        if (isInMinimap(p.x, p.y)) return;
        var band = lodForZoom(LOS.camera.z);
        if (band === 'L0') {
          var wpt = screenToWorld(p.x, p.y);
          openDistrictCardAtWorld(wpt.x, wpt.y);
          return;
        }
        var node = findNodeAt(event.clientX, event.clientY);
        if (node) {
          LOS.bus.emit('map:nodeClick', node.id);
          LOS.bus.emit('tooltip:show', buildNodeTooltip(node, event.clientX, event.clientY));
        }
      }
    }
  }

  function handleContextMenu(event) {
    if (!canvas) return;
    var p = canvasPoint(event);
    if (isInMinimap(p.x, p.y)) {
      event.preventDefault();
      var info = minimapToWorld(p.x, p.y);
      openDistrictCardAtWorld(info.x, info.y);
    }
  }

  function handlePointerCancel() {
    dragState = null;
    if (canvas) canvas.classList.remove('map-canvas--drag');
  }

  function handlePointerLeave() {
    if (dragState) return;
    if (hoveredNodeId !== null || hoveredEdgeId !== null) {
      hoveredNodeId = null;
      hoveredEdgeId = null;
      if (canvas) canvas.classList.remove('map-canvas--point');
      requestRender();
    }
    if (canvas) canvas.classList.remove('map-canvas--mini');
    LOS.bus.emit('tooltip:hide');
  }

  function handleWheel(event) {
    if (!canvas) return;
    event.preventDefault();
    var p = canvasPoint(event);
    var cam = LOS.camera;
    var oldScale = scale();
    var t = tilt();
    var wx = cam.x + (p.x - viewW * C.half) / oldScale;
    var wy = cam.y + (p.y - viewH * C.half) / (oldScale * t);
    var factor = event.deltaY < 0 ? CAM.wheelStep : 1 / CAM.wheelStep;
    cam.z = Math.max(CAM.minZ, Math.min(CAM.maxZ, cam.z * factor));
    var newScale = fitScale() * cam.z;
    cam.x = wx - (p.x - viewW * C.half) / newScale;
    cam.y = wy - (p.y - viewH * C.half) / (newScale * t);
    clampCamera();
    requestRender();
  }

  function fitRect(rect) {
    if (!rect) return;
    var cam = LOS.camera;
    var fScale = fitScale();
    var t = tilt();
    var z = Math.min(viewW / rect.w, viewH / (rect.h * t)) * CAM.fitPadding / fScale;
    cam.z = Math.max(CAM.minZ, Math.min(CAM.maxZ, z));
    cam.x = rect.x + rect.w * C.half;
    cam.y = rect.y + rect.h * C.half;
    clampCamera();
    requestRender();
  }

  function distanceToRect(px, py, rect) {
    var dx = Math.max(rect.x - px, 0, px - (rect.x + rect.w));
    var dy = Math.max(rect.y - py, 0, py - (rect.y + rect.h));
    return Math.sqrt(dx * dx + dy * dy);
  }

  function handleDblClick(event) {
    if (!canvas) return;
    var p = canvasPoint(event);
    if (isInMinimap(p.x, p.y)) {
      var mInfo = minimapToWorld(p.x, p.y);
      openDistrictCardAtWorld(mInfo.x, mInfo.y);
      return;
    }
    var world = LOS.world;
    var wpt = screenToWorld(p.x, p.y);

    var node = findNodeAt(event.clientX, event.clientY);
    if (node) {
      var st = world.streetById[node.streetId];
      if (st) { fitRect(st.aabb); return; }
    }
    var bestStreet = null;
    var bestDist = Infinity;
    world.streets.forEach(function (s) {
      var d = distanceToRect(wpt.x, wpt.y, s.aabb);
      if (d < bestDist) { bestDist = d; bestStreet = s; }
    });
    if (bestStreet && bestDist <= CAM.streetFitRadius) {
      fitRect(bestStreet.aabb);
      return;
    }
    var dist = world.getDistrictAt(wpt.x, wpt.y);
    if (dist) fitRect(dist.aabb);
  }

  function mountMap(mapContainer) {
    if (mountedOnce || !mapContainer) return;
    mountedOnce = true;
    container = mapContainer;
    container.innerHTML = '';
    canvas = global.document.createElement('canvas');
    canvas.className = 'map-canvas';
    canvas.id = M.canvasId;
    container.appendChild(canvas);
    ctx = canvas.getContext('2d');

    canvas.addEventListener('pointerdown', handlePointerDown);
    canvas.addEventListener('pointermove', handlePointerMove);
    canvas.addEventListener('pointerup', handlePointerUp);
    canvas.addEventListener('pointercancel', handlePointerCancel);
    canvas.addEventListener('pointerleave', handlePointerLeave);
    canvas.addEventListener('contextmenu', handleContextMenu);
    canvas.addEventListener('wheel', handleWheel, { passive: false });
    canvas.addEventListener('dblclick', handleDblClick);

    if (typeof global.ResizeObserver === 'function') {
      resizeObserver = new global.ResizeObserver(function () { resizeCanvas(); });
      resizeObserver.observe(container);
    }
    var onWindowResize = function () { resizeCanvas(); };
    global.addEventListener('resize', onWindowResize);

    LOS.bus.on('settings:change', function () {
      syncLoop();
      if (isMapVisible()) requestRender();
    });
    LOS.bus.on('network:change', function () {
      hoveredEdgeId = null;
      requestRender();
    });
    LOS.bus.on('node:captured', function (payload) {
      if (!LOS.settings.animations || !payload) return;
      var ts = global.performance ? global.performance.now() : 0;
      captureEffects.push({ nodeId: payload.nodeId, buildingId: payload.buildingId, startTs: ts });
    });
    LOS.bus.on('map:dirty', function () {
      lastStateTs = global.performance ? global.performance.now() : 0;
      requestRender();
      if (hoveredNodeId) {
        var nodes = LOS.state.nodes || [];
        for (var i = 0; i < nodes.length; i += 1) {
          if (nodes[i].id === hoveredNodeId) {
            LOS.bus.emit('tooltip:show', buildNodeTooltip(nodes[i], lastClientX, lastClientY));
            break;
          }
        }
      }
    });
    LOS.bus.on('control:change', function () { requestRender(); });
    LOS.bus.on('state:change', function () {
      lastStateTs = global.performance ? global.performance.now() : 0;
      if (isMapVisible()) requestRender();
    });
    LOS.bus.on('camera:change', function () {
      clampCamera();
      if (isMapVisible()) requestRender();
    });
    LOS.bus.on('ui:zoomDistrict', function (districtId) {
      if (LOS.map && LOS.map.fitDistrict) LOS.map.fitDistrict(districtId);
    });
    LOS.bus.on('tab:change', function () {
      LOS.bus.emit('tooltip:hide');
      resizeCanvas();
      syncLoop();
    });
    LOS.bus.on('screen:change', function () {
      resizeCanvas();
      syncLoop();
    });

    LOS.onDestroy(function () {
      stopAnimationLoop();
      if (singleRafId !== null) { global.cancelAnimationFrame(singleRafId); singleRafId = null; }
      if (resizeObserver) { resizeObserver.disconnect(); resizeObserver = null; }
      global.removeEventListener('resize', onWindowResize);
      if (canvas) {
        canvas.removeEventListener('pointerdown', handlePointerDown);
        canvas.removeEventListener('pointermove', handlePointerMove);
        canvas.removeEventListener('pointerup', handlePointerUp);
        canvas.removeEventListener('pointercancel', handlePointerCancel);
        canvas.removeEventListener('pointerleave', handlePointerLeave);
        canvas.removeEventListener('contextmenu', handleContextMenu);
        canvas.removeEventListener('wheel', handleWheel);
        canvas.removeEventListener('dblclick', handleDblClick);
      }
      canvas = null; ctx = null; container = null;
      mountedOnce = false; dragState = null;
      hoveredNodeId = null; hoveredEdgeId = null;
      captureEffects = [];
    });

    resizeCanvas();
    syncLoop();
  }

  LOS.bus.on('map:mount', function (mapContainer) { mountMap(mapContainer); });

  LOS.map = {
    mount: mountMap,
    isLoopRunning: function () { return loopRunning; },
    isAnimating: function () { return shouldLoop(); },
    getLodBand: function () { return lodForZoom(LOS.camera.z); },
    fitRect: fitRect,
    fitDistrict: function (districtId) {
      var d = LOS.world && LOS.world.districtById[districtId];
      if (!d) return;
      // Приближаем на уровень L1/L2 (учитывая minZ для L1, если полигон высокий)
      fitRect(d.aabb);
      if (LOS.camera.z < CAM.lodL1From) {
        LOS.camera.z = CAM.lodL1From + 0.15;
        clampCamera();
        requestRender();
      }
    },
    screenToWorld: screenToWorld,
    worldToScreen: worldToScreen,
    getMinimapRect: getMinimapRect
  };
})(window);
