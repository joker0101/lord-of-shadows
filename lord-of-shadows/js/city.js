/*
 * city.js — статичный offscreen-слой «Красноярск 2.5D» (Этап 6).
 * Один offscreen-canvas на текущую LOD-полосу (L0 | L1 | L2).
 * Пересоздаётся только при смене полосы, resize или смене DPR.
 *
 * Проекция: слой уже лежит в tilt-проекции (sy = y × tilt), поэтому map.js рисует
 * его 1:1 с равномерным масштабом s — динамические слои (узлы, рёбра, агенты)
 * через worldToScreen тоже применют tilt, всё совпадает.
 *
 * Содержит: секторы/зоны (тинт), дороги из полилиний улиц, реку (Енисей + Кача),
 * остров Татышев, мосты, здания со 2.5D-экструзией (кровля + тёмные боковые грани
 * + тень ЮВ) и окна (только L2), парки (деревья-точки), холмы Столбов (контуры+скалы).
 */
(function (global) {
  'use strict';

  var DATA = global.LOS_DATA;
  var LOS = global.LOS;
  var CITY = DATA.city;
  var PAL = CITY.palette;
  var CFG = DATA.config;
  var FULL = Math.PI * 2;

  var cachedBand = null;
  var cachedCanvas = null;
  var cachedDpr = 0;

  function createRng(seed) {
    var a = seed >>> 0;
    return function next() {
      a = (a + 0x6D2B79F5) >>> 0;
      var t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  function tracePoly(ctx, poly) {
    if (!poly || !poly.length) return;
    ctx.beginPath();
    ctx.moveTo(poly[0][0], poly[0][1]);
    for (var i = 1; i < poly.length; i += 1) ctx.lineTo(poly[i][0], poly[i][1]);
    ctx.closePath();
  }

  function tracePolyline(ctx, pts) {
    if (!pts || !pts.length) return;
    ctx.beginPath();
    ctx.moveTo(pts[0][0], pts[0][1]);
    for (var i = 1; i < pts.length; i += 1) ctx.lineTo(pts[i][0], pts[i][1]);
  }

  // ---------------------------------------------------------------------------
  // Секторы и зоны (тинт)
  // ---------------------------------------------------------------------------
  function drawBases(ctx, world) {
    ctx.fillStyle = PAL.landBg;
    ctx.fillRect(0, 0, world.sizeW, world.sizeH);

    world.districts.forEach(function (d) {
      tracePoly(ctx, d.polygon);
      ctx.fillStyle = d.tint;
      ctx.fill();
    });
    world.zones.forEach(function (z) {
      if (z.kind === 'island') return; // остров рисуется отдельно (земля)
      tracePoly(ctx, z.polygon);
      ctx.fillStyle = z.tint || '#15110c';
      ctx.fill();
    });
  }

  // ---------------------------------------------------------------------------
  // Дороги из полилиний (streets → roadSegments)
  // ---------------------------------------------------------------------------
  function drawRoads(ctx, world, band) {
    var segs = world.roadSegments;
    var detailed = band !== 'L0';
    // Асфальт (одним батчем); мосты — поверх реки отдельно
    ctx.strokeStyle = PAL.road;
    ctx.lineWidth = 2; // в мировых u; масштаб k уже применяется
    ctx.lineCap = 'square';
    ctx.lineJoin = 'round';
    ctx.beginPath();
    for (var i = 0; i < segs.length; i += 1) {
      if (segs[i].bridge) continue;
      ctx.moveTo(segs[i].x1, segs[i].y1);
      ctx.lineTo(segs[i].x2, segs[i].y2);
    }
    ctx.stroke();

    // Осевая пунктир (L1/L2)
    if (detailed) {
      ctx.strokeStyle = PAL.roadDash;
      ctx.lineWidth = 1.2;
      ctx.setLineDash([10, 10]);
      ctx.beginPath();
      for (var j = 0; j < segs.length; j += 1) {
        if (segs[j].bridge) continue;
        ctx.moveTo(segs[j].x1, segs[j].y1);
        ctx.lineTo(segs[j].x2, segs[j].y2);
      }
      ctx.stroke();
      ctx.setLineDash([]);
    }
  }

  // ---------------------------------------------------------------------------
  // Река (Енисей + Кача), остров Татышев, мосты
  // ---------------------------------------------------------------------------
  function drawRiver(ctx, world) {
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    function river(pts, width, color, bankColor, centerColor) {
      // Береговая линия
      tracePolyline(ctx, pts);
      ctx.strokeStyle = bankColor;
      ctx.lineWidth = width + 14;
      ctx.stroke();
      // Основное русло
      tracePolyline(ctx, pts);
      ctx.strokeStyle = color;
      ctx.lineWidth = width;
      ctx.stroke();
      // Фарватер
      tracePolyline(ctx, pts);
      ctx.strokeStyle = centerColor;
      ctx.lineWidth = 3;
      ctx.setLineDash([40, 32]);
      ctx.stroke();
      ctx.setLineDash([]);
    }
    river(world.river.points, world.river.width, PAL.river, PAL.riverBank, PAL.riverCenter);
    river(world.tributary.points, world.tributary.width, PAL.tributary, PAL.riverBank, PAL.riverCenter);
  }

  function drawIsland(ctx, world) {
    var isl = world.island;
    tracePoly(ctx, isl.polygon);
    ctx.fillStyle = PAL.island;
    ctx.fill();
    ctx.strokeStyle = PAL.hillOutline;
    ctx.lineWidth = 1.5;
    ctx.stroke();
  }

  function drawBridges(ctx, world, band) {
    world.bridges.forEach(function (br) {
      var dx = br.x2 - br.x1, dy = br.y2 - br.y1;
      var len = Math.sqrt(dx * dx + dy * dy) || 1;
      var ux = dx / len, uy = dy / len;
      var rx = -uy, ry = ux;
      var half = br.width * CFG.half;
      var rail = 3;
      ctx.lineCap = 'butt';
      // Перила
      ctx.strokeStyle = PAL.outline;
      ctx.lineWidth = rail;
      ctx.beginPath();
      ctx.moveTo(br.x1 + rx * (half + rail * CFG.half), br.y1 + ry * (half + rail * CFG.half));
      ctx.lineTo(br.x2 + rx * (half + rail * CFG.half), br.y2 + ry * (half + rail * CFG.half));
      ctx.moveTo(br.x1 - rx * (half + rail * CFG.half), br.y1 - ry * (half + rail * CFG.half));
      ctx.lineTo(br.x2 - rx * (half + rail * CFG.half), br.y2 - ry * (half + rail * CFG.half));
      ctx.stroke();
      // Настил
      ctx.strokeStyle = PAL.roadProspect;
      ctx.lineWidth = br.width;
      ctx.beginPath();
      ctx.moveTo(br.x1, br.y1);
      ctx.lineTo(br.x2, br.y2);
      ctx.stroke();
      if (band !== 'L0') {
        ctx.strokeStyle = PAL.roadDash;
        ctx.lineWidth = 1.2;
        ctx.setLineDash([8, 8]);
        ctx.beginPath();
        ctx.moveTo(br.x1, br.y1);
        ctx.lineTo(br.x2, br.y2);
        ctx.stroke();
        ctx.setLineDash([]);
      }
    });
  }

  // ---------------------------------------------------------------------------
  // Здания: кровля + боковая грань + тень ЮВ (экструзия 2.5D) + окна (L2)
  // Высота экструзии: h = floors × 2.4u × lodFactor (лоды: L0=0, L1=0.6, L2=1.0).
  // При h × k < 1px → плоский режим (экструзия не читается, естественный фолбэк).
  // ---------------------------------------------------------------------------
  function drawBuildings(ctx, world, band, k) {
    var list = world.buildings;
    var detailed = band === 'L2';
    var lodFactor = band === 'L0' ? 0 : (band === 'L1' ? 0.6 : 1.0);
    var shadowAlpha = 0.25;

    // Батчи по дискретизированной высоте (этаж). bucket = floor (0..20).
    // [ [buildings], [buildings], ... ]
    var maxFloor = 20;
    var buckets = [];
    for (var bi = 0; bi <= maxFloor; bi += 1) buckets.push([]);

    for (var i = 0; i < list.length; i += 1) {
      var b = list[i];
      var hU = b.floors * 2.4 * lodFactor;
      if (hU * k < 1) hU = 0; // плоско при < 1px на экране
      b._extrusionU = hU;
      buckets[Math.min(maxFloor, Math.max(0, Math.round(b.floors)))].push(b);
    }

    // Тени (одним батчем, транспарент) — смещение ЮВ proportional высоте
    ctx.save();
    ctx.globalAlpha = shadowAlpha;
    ctx.fillStyle = '#000000';
    ctx.beginPath();
    for (var si = 0; si <= maxFloor; si += 1) {
      var arrS = buckets[si];
      var hUs = arrS.length ? arrS[0]._extrusionU * 0.8 : 0;
      for (var sj = 0; sj < arrS.length; sj += 1) {
        var sb = arrS[sj];
        ctx.rect(sb.x + hUs, sb.y + hUs, sb.w, sb.h);
      }
    }
    ctx.fill();
    ctx.restore();

    // Боковая грань + кровля (батч по этажу, чтобы хватало одного fill на высоту)
    for (var f = 0; f <= maxFloor; f += 1) {
      var arrF = buckets[f];
      if (!arrF.length) continue;
      var hUF = arrF[0]._extrusionU;
      if (hUF > 0) {
        ctx.fillStyle = PAL.face;
        ctx.beginPath();
        for (var fi = 0; fi < arrF.length; fi += 1) {
          var fb = arrF[fi];
          ctx.rect(fb.x + hUF, fb.y + hUF, fb.w, fb.h);
        }
        ctx.fill();
      }
      // Крыши (батч по виду: factory / shade1 / остальное)
      var sub = [[], [], []];
      for (var q = 0; q < arrF.length; q += 1) {
        var qb = arrF[q];
        if (qb.kind === 'factory') sub[2].push(qb);
        else if (qb.shade === 1) sub[1].push(qb);
        else sub[0].push(qb);
      }
      var fills = [PAL.roof, PAL.roofAlt, PAL.roof];
      for (var sbi = 0; sbi < sub.length; sbi += 1) {
        var sarr = sub[sbi];
        if (!sarr.length) continue;
        ctx.fillStyle = fills[sbi];
        ctx.beginPath();
        for (var sbi2 = 0; sbi2 < sarr.length; sbi2 += 1) {
          ctx.rect(sarr[sbi2].x, sarr[sbi2].y, sarr[sbi2].w, sarr[sbi2].h);
        }
        ctx.fill();
      }
    }

    // Контуры (одним батчем)
    ctx.strokeStyle = PAL.outline;
    ctx.lineWidth = band === 'L0' ? 1.2 : (band === 'L1' ? 1.6 : 1.8);
    ctx.beginPath();
    for (var c = 0; c < list.length; c += 1) {
      ctx.rect(list[c].x, list[c].y, list[c].w, list[c].h);
    }
    ctx.stroke();

    // Окна только на L2 (детерминированные, без мерцания)
    if (!detailed) return;
    var step = 9, size = 3, margin = 4;
    for (var m = 0; m < list.length; m += 1) {
      var bld = list[m];
      var chance = bld.kind === 'factory' ? 0.08 : (bld.kind === 'house' ? 0.18 : 0.26);
      var rng = createRng(bld.windowSeed);
      for (var wy = bld.y + margin; wy + size <= bld.y + bld.h - margin; wy += step) {
        for (var wx = bld.x + margin; wx + size <= bld.x + bld.w - margin; wx += step) {
          if (rng() < chance) {
            ctx.fillStyle = PAL.window;
            ctx.fillRect(wx, wy, size, size);
          }
        }
      }
    }
  }

  // ---------------------------------------------------------------------------
  // Парки (деревья-точки) и холмы Столбов (контуры + скалы)
  // ---------------------------------------------------------------------------
  function drawParks(ctx, world, detailed) {
    var parks = world.parks;
    for (var i = 0; i < parks.length; i += 1) {
      var p = parks[i];
      ctx.fillStyle = PAL.parkBg;
      ctx.fillRect(p.x, p.y, p.w, p.h);
      if (detailed) {
        ctx.strokeStyle = PAL.parkBg;
        ctx.lineWidth = 2;
        ctx.strokeRect(p.x, p.y, p.w, p.h);
      }
      var trees = p.trees;
      for (var t = 0; t < trees.length; t += 1) {
        ctx.fillStyle = PAL.parkTree;
        ctx.beginPath();
        ctx.arc(trees[t][0], trees[t][1], trees[t][2], 0, FULL);
        ctx.fill();
        if (detailed) {
          ctx.strokeStyle = PAL.treeStroke;
          ctx.lineWidth = 1;
          ctx.stroke();
        }
      }
    }
  }

  function drawHills(ctx, world, detailed) {
    if (!world.hills) return;
    var h = world.hills;
    h.contours.forEach(function (ring) {
      tracePoly(ctx, ring);
      ctx.fillStyle = PAL.hillFill;
      ctx.fill();
      ctx.strokeStyle = PAL.hillOutline;
      ctx.lineWidth = detailed ? 1.8 : 1.2;
      ctx.stroke();
    });
    h.rocks.forEach(function (r) {
      ctx.fillStyle = PAL.rock;
      ctx.beginPath();
      ctx.moveTo(r[0], r[1] - r[2] * 0.6);
      ctx.lineTo(r[0] + r[2], r[1] + r[2] * 0.5);
      ctx.lineTo(r[0] - r[2], r[1] + r[2] * 0.5);
      ctx.closePath();
      ctx.fill();
    });
    if (!detailed) return;
    h.trees.forEach(function (tr) {
      ctx.fillStyle = PAL.parkTree;
      ctx.beginPath();
      ctx.arc(tr[0], tr[1], tr[2], 0, FULL);
      ctx.fill();
    });
  }

  // ---------------------------------------------------------------------------
  // Слой: размер по bounds, tilt уже внутри
  // ---------------------------------------------------------------------------
  function ensureLayer(band, dpr) {
    var safeDpr = dpr || CFG.dprFallback;
    if (cachedCanvas && cachedBand === band && cachedDpr === safeDpr) {
      return cachedCanvas;
    }

    var world = LOS.world;
    var b = world.bounds;
    var bw = world.sizeW, bh = world.sizeH;
    var t = world.tilt;
    // long side = CITY.layerSize
    var layerW = CITY.layerSize;
    var layerH = Math.max(1, Math.round(layerW * (bh * t) / bw));
    var canvas = global.document.createElement('canvas');
    canvas.width = layerW;
    canvas.height = layerH;
    var ctx = canvas.getContext('2d');
    var k = layerW / bw; // u → px (x)
    // В tilt-проекции: sy = (wy - b.y1) * k * t
    ctx.save();
    ctx.scale(k, k * t);
    ctx.translate(-b.x1, -b.y1);

    drawBases(ctx, world);
    drawParks(ctx, world, band === 'L2');
    drawHills(ctx, world, band === 'L2');
    drawIsland(ctx, world);
    drawRoads(ctx, world, band);
    drawBuildings(ctx, world, band, k);
    drawRiver(ctx, world);
    drawBridges(ctx, world, band);

    ctx.restore();

    cachedCanvas = canvas;
    cachedBand = band;
    cachedDpr = safeDpr;
    return canvas;
  }

  function invalidate() {
    cachedCanvas = null;
    cachedBand = null;
    cachedDpr = 0;
  }

  LOS.city = {
    ensureLayer: ensureLayer,
    invalidate: invalidate,
    getLayerSize: function () { return CITY.layerSize; }
  };
})(window);
