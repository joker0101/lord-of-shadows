/*
 * agents.js — жизнь города (Этап 5): машины и жители на дорожной сети v2.
 *
 * ДОРОЖНЫЙ ГРАФ строится ОДИН раз при загрузке из world v2:
 *  • сегменты внутренней сетки улиц (world.roadSegments);
 *  • 3 мостовых коридора (сегменты с bridge: true) — единственные участки,
 *    где агентам разрешено находиться над водой.
 * Участки вне силуэта города и над водой (вне мостов) отсекаются выборкой точек.
 * Перекрёстки — точные общие концы сегментов (lookup-таблица, без аллокаций в цикле).
 * Машины едут по оси со смещением +4u вправо по ходу движения, жители — по тротуару
 * ±7u на фиксированной стороне сегмента и не выходят за полигон своего района.
 *
 * Симуляция и отрисовка выполняются только при «Анимации: ВКЛ» и вне паузы,
 * с culling по viewport + 200u (вне — заморозка). Агенты не сохраняются в сейв:
 * respawn детерминированный по seed при старте/загрузке партии.
 */
(function (global) {
  'use strict';

  var DATA = global.LOS_DATA;
  var LOS = global.LOS;
  var AG = DATA.agents;
  var CFG = DATA.config;
  var TAU = Math.PI * DATA.map.fullCircle;

  // -------------------------------------------------------------------
  // Детерминированный PRNG (Mulberry32) — только для спавна (seed 2002)
  // -------------------------------------------------------------------
  function createRng(seed) {
    var a = seed >>> 0;
    return function next() {
      a = (a + 0x6D2B79F5) >>> 0;
      var t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  function round1(v) { return Math.round(v * 10) / 10; }

  // -------------------------------------------------------------------
  // Состояние модуля
  // -------------------------------------------------------------------
  var segments = [];      // проезжие сегменты графа
  var nodes = [];         // перекрёстки { x, y, links: [segIdx] }
  var carPrefix = null;   // префиксные суммы весов спавна
  var carWeightTotal = 0;
  var pedPrefix = null;
  var pedWeightTotal = 0;
  var cars = [];
  var peds = [];
  var ready = false;

  var riverPts = null;
  var kachaPts = null;
  var halfWater = 0;
  var halfKacha = 0;

  // Предвыделенный прямоугольник видимости (заполняется map.js каждый кадр)
  var view = { scale: 1, ox: 0, oy: 0, x1: 0, y1: 0, x2: 0, y2: 0 };
  var glowSprite = null;

  // -------------------------------------------------------------------
  // Река: y центра русла по x (линейная интерполяция полилинии)
  // -------------------------------------------------------------------
  function riverYAt(x, pts) {
    var list = pts || riverPts;
    if (x <= list[0][0]) return list[0][1];
    var last = list.length - 1;
    if (x >= list[last][0]) return list[last][1];
    for (var i = 0; i < last; i += 1) {
      var p0 = list[i];
      var p1 = list[i + 1];
      if (x >= p0[0] && x <= p1[0]) {
        var t = (x - p0[0]) / ((p1[0] - p0[0]) || 1);
        return p0[1] + (p1[1] - p0[1]) * t;
      }
    }
    return list[0][1];
  }

  function isWater(x, y) {
    if (Math.abs(y - riverYAt(x, riverPts)) <= halfWater) return true;
    if (kachaPts && Math.abs(y - riverYAt(x, kachaPts)) <= halfKacha) return true;
    return false;
  }

  // -------------------------------------------------------------------
  // Построение графа (один раз при boot)
  // -------------------------------------------------------------------
  function pushRun(out, raw, i0, i1, steps, stepLen, ux, uy, len) {
    if ((i1 - i0) * stepLen < AG.render.minRunU) return;
    var ax;
    var ay;
    var bx;
    var by;
    if (i0 === 0 && i1 === steps) {
      // Полный пробег — сохраняем точные концы исходного сегмента (для склейки перекрёстков)
      ax = raw.ax; ay = raw.ay; bx = raw.bx; by = raw.by;
    } else {
      ax = round1(raw.ax + ux * len * (i0 / steps));
      ay = round1(raw.ay + uy * len * (i0 / steps));
      bx = round1(raw.ax + ux * len * (i1 / steps));
      by = round1(raw.ay + uy * len * (i1 / steps));
    }
    var segLen = Math.sqrt((bx - ax) * (bx - ax) + (by - ay) * (by - ay));
    if (segLen < 6) return;
    var nux = (bx - ax) / segLen;
    var nuy = (by - ay) / segLen;
    out.push({
      ax: ax, ay: ay, bx: bx, by: by,
      len: segLen,
      ux: nux, uy: nuy,
      perpX: -nuy, perpY: nux,
      kind: raw.kind,
      districtId: raw.districtId,
      bridge: !!raw.bridge
    });
  }

  function addRuns(out, districtAt, raw) {
    var dx = raw.bx - raw.ax;
    var dy = raw.by - raw.ay;
    var len = Math.sqrt(dx * dx + dy * dy);
    if (len < AG.render.minRunU) return;
    var ux = dx / len;
    var uy = dy / len;
    var steps = Math.max(2, Math.ceil(len / AG.render.sampleStepU));
    var stepLen = len / steps;
    var runStart = -1;
    for (var i = 0; i <= steps; i += 1) {
      var t = i / steps;
      var x = raw.ax + dx * t;
      var y = raw.ay + dy * t;
      var ok = (!isWater(x, y) || raw.bridge) && (districtAt(x, y) !== null || raw.bridge);
      if (ok) {
        if (runStart < 0) runStart = i;
      } else if (runStart >= 0) {
        pushRun(out, raw, runStart, i - 1, steps, stepLen, ux, uy, len);
        runStart = -1;
      }
    }
    if (runStart >= 0) pushRun(out, raw, runStart, steps, steps, stepLen, ux, uy, len);
  }

  function buildGraph() {
    var world = LOS.world;
    riverPts = world.river.points;
    kachaPts = world.tributary.points;
    halfWater = world.river.width * CFG.half;
    halfKacha = world.tributary.width * CFG.half;

    var districtAt = world.getDistrictAt;
    var out = [];
    var rs = world.roadSegments;

    for (var i = 0; i < rs.length; i += 1) {
      addRuns(out, districtAt, {
        ax: rs[i].x1, ay: rs[i].y1,
        bx: rs[i].x2, by: rs[i].y2,
        kind: rs[i].bridge ? 'bridge' : 'street',
        districtId: rs[i].districtId,
        bridge: !!rs[i].bridge
      });
    }

    // Перекрёстки = точные общие концы сегментов
    var nodeMap = Object.create(null);
    var nodeList = [];
    for (var k = 0; k < out.length; k += 1) {
      var s = out[k];
      var keyA = Math.round(s.ax * 10) + '_' + Math.round(s.ay * 10);
      var keyB = Math.round(s.bx * 10) + '_' + Math.round(s.by * 10);
      var ia = nodeMap[keyA];
      if (ia === undefined) {
        ia = nodeList.length;
        nodeMap[keyA] = ia;
        nodeList.push({ x: s.ax, y: s.ay, links: [] });
      }
      var ib = nodeMap[keyB];
      if (ib === undefined) {
        ib = nodeList.length;
        nodeMap[keyB] = ib;
        nodeList.push({ x: s.bx, y: s.by, links: [] });
      }
      s.aNode = ia;
      s.bNode = ib;
    }
    for (var j = 0; j < out.length; j += 1) {
      nodeList[out[j].aNode].links.push(j);
      nodeList[out[j].bNode].links.push(j);
    }

    segments = out;
    nodes = nodeList;
    buildSpawnTables();
    ready = segments.length > 0;
  }

  // -------------------------------------------------------------------
  // Таблицы спавна (взвешивание по плотности района × длина сегмента)
  // -------------------------------------------------------------------
  function buildSpawnTables() {
    carPrefix = new Array(segments.length);
    pedPrefix = new Array(segments.length);
    carWeightTotal = 0;
    pedWeightTotal = 0;
    for (var i = 0; i < segments.length; i += 1) {
      var seg = segments[i];
      // Мостовые коридоры получают повышенный вес: это единственные переправы через реку,
      // поэтому трафик на них заметен (как на реальных мостах)
      var carW = (AG.cars.density[seg.districtId] || 0) * seg.len;
      var pedW = (AG.peds.density[seg.districtId] || 0) * seg.len;
      if (seg.bridge) {
        carW *= AG.bridgeSpawnWeight;
        pedW *= AG.bridgeSpawnWeight;
      }
      carWeightTotal += carW;
      pedWeightTotal += pedW;
      carPrefix[i] = carWeightTotal;
      pedPrefix[i] = pedWeightTotal;
    }
  }

  function pickSegment(prefix, total, rng) {
    if (total <= 0) return -1;
    var r = rng() * total;
    var lo = 0;
    var hi = prefix.length - 1;
    while (lo < hi) {
      var mid = (lo + hi) >> 1;
      if (prefix[mid] < r) lo = mid + 1;
      else hi = mid;
    }
    return lo;
  }

  // -------------------------------------------------------------------
  // Спавн агентов (детерминированный по seed, масштабируется плотностью)
  // -------------------------------------------------------------------
  function spawnSet(isPed, densityPct, rng) {
    var list = [];
    if (!ready) return list;
    var cap = isPed ? AG.peds.cap : AG.cars.cap;
    var count = Math.round(cap * (densityPct / 100));
    if (count <= 0) return list;

    var prefix = isPed ? pedPrefix : carPrefix;
    var total = isPed ? pedWeightTotal : carWeightTotal;

    for (var i = 0; i < count; i += 1) {
      var idx = pickSegment(prefix, total, rng);
      if (idx < 0) break;
      var seg = segments[idx];
      var dir = rng() < 0.5 ? 1 : -1;
      var agent;
      if (isPed) {
        agent = {
          isPed: true,
          seg: idx,
          dir: dir,
          t: rng() * seg.len,
          speed: AG.peds.speedMinU + rng() * (AG.peds.speedMaxU - AG.peds.speedMinU),
          offset: AG.peds.sidewalkOffsetU,
          side: rng() < 0.5 ? 1 : -1,
          accent: (i % AG.peds.accentEvery) === 0,
          districtId: seg.districtId,
          x: 0, y: 0, heading: 0
        };
      } else {
        agent = {
          isPed: false,
          seg: idx,
          dir: dir,
          t: rng() * seg.len,
          speed: AG.cars.speedMinU + rng() * (AG.cars.speedMaxU - AG.cars.speedMinU),
          offset: AG.cars.laneOffsetU,
          color: AG.cars.bodyColors[Math.floor(rng() * AG.cars.bodyColors.length)],
          districtId: seg.districtId,
          x: 0, y: 0, heading: 0
        };
      }
      placeAgent(agent);
      list.push(agent);
    }
    return list;
  }

  function respawn() {
    var density = (LOS.settings && typeof LOS.settings.trafficDensity === 'number')
      ? LOS.settings.trafficDensity
      : 100;
    density = Math.max(0, Math.min(100, density));
    if (!ready && LOS.world) buildGraph();
    var rng = createRng(AG.seed);
    cars = spawnSet(false, density, rng);
    peds = spawnSet(true, density, rng);
  }

  // -------------------------------------------------------------------
  // Позиция агента (без аллокаций: пишем прямо в поля агента)
  // -------------------------------------------------------------------
  function placeAgent(a) {
    var seg = segments[a.seg];
    var startX = a.dir > 0 ? seg.ax : seg.bx;
    var startY = a.dir > 0 ? seg.ay : seg.by;
    var ux = seg.ux * a.dir;
    var uy = seg.uy * a.dir;
    if (a.isPed) {
      // Тротуар на фиксированной стороне сегмента
      a.x = startX + ux * a.t + seg.perpX * a.side * a.offset;
      a.y = startY + uy * a.t + seg.perpY * a.side * a.offset;
    } else {
      // Правая сторона по ходу движения
      var rx = -uy;
      var ry = ux;
      a.x = startX + ux * a.t + rx * a.offset;
      a.y = startY + uy * a.t + ry * a.offset;
    }
    a.heading = Math.atan2(uy, ux);
  }

  // Выбор следующего сегмента на перекрёстке (без разворота, кроме тупика)
  function pickNext(nodeIdx, fromSeg, agent) {
    var links = nodes[nodeIdx].links;
    var n = links.length;
    if (n === 0) return -1;
    if (n === 1) return links[0];

    var count = 0;
    for (var i = 0; i < n; i += 1) {
      var cand = links[i];
      if (cand === fromSeg) continue;
      if (agent.isPed && segments[cand].districtId !== agent.districtId) continue;
      count += 1;
    }
    if (count === 0) return -1;

    var pick = Math.floor(Math.random() * count);
    for (var j = 0; j < n; j += 1) {
      var cand2 = links[j];
      if (cand2 === fromSeg) continue;
      if (agent.isPed && segments[cand2].districtId !== agent.districtId) continue;
      if (pick === 0) return cand2;
      pick -= 1;
    }
    return -1;
  }

  function advanceAgent(a, dt) {
    var seg = segments[a.seg];
    a.t += a.speed * dt;
    var guard = 0;
    while (a.t >= seg.len && guard < 6) {
      a.t -= seg.len;
      var nodeIdx = a.dir > 0 ? seg.bNode : seg.aNode;
      var nextSeg = pickNext(nodeIdx, a.seg, a);
      if (nextSeg < 0) {
        // Тупик или нет допустимых продолжений — разворот
        a.dir = -a.dir;
        if (a.t > seg.len) a.t = seg.len * CFG.half;
        break;
      }
      var ns = segments[nextSeg];
      a.dir = (ns.aNode === nodeIdx) ? 1 : -1;
      a.seg = nextSeg;
      seg = ns;
      guard += 1;
    }
    if (a.t > seg.len) a.t = seg.len;
    placeAgent(a);
  }

  function inView(x, y) {
    return x >= view.x1 && x <= view.x2 && y >= view.y1 && y <= view.y2;
  }

  // -------------------------------------------------------------------
  // Симуляция (только видимые агенты, остальные заморожены)
  // -------------------------------------------------------------------
  function update(dt) {
    if (dt <= 0 || !ready) return;
    // delta × скорость игры: пауза даёт 0, x2/x4 ускоряют во столько же раз
    var scaled = dt * (LOS.state.speed || 1);
    if (scaled <= 0) return;
    var i;
    for (i = 0; i < cars.length; i += 1) {
      var c = cars[i];
      if (!inView(c.x, c.y)) continue;
      advanceAgent(c, scaled);
    }
    for (i = 0; i < peds.length; i += 1) {
      var p = peds[i];
      if (!inView(p.x, p.y)) continue;
      advanceAgent(p, scaled);
    }
  }

  // -------------------------------------------------------------------
  // Отрисовка (L0 — точки 1px, L1 — 2px, L2 — кузовы, фары, габариты, пятно фар)
  // -------------------------------------------------------------------
  function ensureGlowSprite() {
    if (glowSprite) return glowSprite;
    var size = 64;
    var c = global.document.createElement('canvas');
    c.width = size;
    c.height = size;
    var g = c.getContext('2d');
    var grad = g.createRadialGradient(size * CFG.half, size * CFG.half, 0, size * CFG.half, size * CFG.half, size * CFG.half);
    grad.addColorStop(0, 'rgba(255, 217, 160, ' + AG.cars.headlightGlowAlpha + ')');
    grad.addColorStop(1, 'rgba(255, 217, 160, 0)');
    g.fillStyle = grad;
    g.fillRect(0, 0, size, size);
    glowSprite = c;
    return c;
  }

  function drawDots(ctx, list, sizePx, colorNormal, colorAccent) {
    var s = view.scale;
    var half = sizePx * CFG.half;
    var i;
    var agent;
    var sx;
    var sy;

    ctx.fillStyle = colorNormal;
    ctx.beginPath();
    for (i = 0; i < list.length; i += 1) {
      agent = list[i];
      if (agent.accent) continue;
      if (!inView(agent.x, agent.y)) continue;
      sx = agent.x * s + view.ox;
      sy = agent.y * s * view.tilt + view.oy;
      ctx.rect(sx - half, sy - half, sizePx, sizePx);
    }
    ctx.fill();

    if (colorAccent) {
      ctx.fillStyle = colorAccent;
      ctx.beginPath();
      for (i = 0; i < list.length; i += 1) {
        agent = list[i];
        if (!agent.accent) continue;
        if (!inView(agent.x, agent.y)) continue;
        sx = agent.x * s + view.ox;
        sy = agent.y * s * view.tilt + view.oy;
        ctx.rect(sx - half, sy - half, sizePx, sizePx);
      }
      ctx.fill();
    }
  }

  function drawCarsDetailed(ctx) {
    var s = view.scale;
    var bodyW = AG.cars.widthU * s;
    var bodyL = AG.cars.lengthU * s;
    var glow = ensureGlowSprite();
    var glowR = AG.cars.headlightGlowRadiusU * s;
    var lightSize = Math.max(1, bodyW * 0.3);
    var i;
    var c;
    var sx;
    var sy;

    // 1. Световые пятна фар (под кузовами)
    for (i = 0; i < cars.length; i += 1) {
      c = cars[i];
      if (!inView(c.x, c.y)) continue;
      sx = c.x * s + view.ox;
      sy = c.y * s * view.tilt + view.oy;
      var gx = sx + Math.cos(c.heading) * AG.cars.headlightGlowRadiusU * s;
      var gy = sy + Math.sin(c.heading) * AG.cars.headlightGlowRadiusU * s * view.tilt;
      ctx.drawImage(glow, gx - glowR, gy - glowR, glowR * 2, glowR * 2);
    }

    // 2. Кузовы с фарами и габаритами
    for (i = 0; i < cars.length; i += 1) {
      c = cars[i];
      if (!inView(c.x, c.y)) continue;
      sx = c.x * s + view.ox;
      sy = c.y * s * view.tilt + view.oy;
      ctx.save();
      ctx.translate(sx, sy);
      ctx.scale(1, view.tilt);
      ctx.rotate(c.heading);
      ctx.fillStyle = c.color;
      ctx.fillRect(-bodyW * CFG.half, -bodyL * CFG.half, bodyW, bodyL);
      ctx.fillStyle = AG.cars.headlightColor;
      ctx.fillRect(bodyW * CFG.half - lightSize, -bodyL * CFG.half, lightSize, lightSize);
      ctx.fillRect(bodyW * CFG.half - lightSize, bodyL * CFG.half - lightSize, lightSize, lightSize);
      ctx.fillStyle = AG.cars.tailColor;
      ctx.fillRect(-bodyW * CFG.half, -bodyL * CFG.half, lightSize, lightSize);
      ctx.fillRect(-bodyW * CFG.half, bodyL * CFG.half - lightSize, lightSize, lightSize);
      ctx.restore();
    }
  }

  function drawPedsDetailed(ctx) {
    var s = view.scale;
    var r = Math.max(1, AG.peds.radiusU * s);
    var i;
    var p;
    var sx;
    var sy;

    ctx.fillStyle = AG.peds.color;
    ctx.beginPath();
    for (i = 0; i < peds.length; i += 1) {
      p = peds[i];
      if (p.accent) continue;
      if (!inView(p.x, p.y)) continue;
      sx = p.x * s + view.ox;
      sy = p.y * s * view.tilt + view.oy;
      ctx.moveTo(sx + r, sy);
      ctx.arc(sx, sy, r, 0, TAU);
    }
    ctx.fill();

    ctx.fillStyle = AG.peds.accentColor;
    ctx.beginPath();
    for (i = 0; i < peds.length; i += 1) {
      p = peds[i];
      if (!p.accent) continue;
      if (!inView(p.x, p.y)) continue;
      sx = p.x * s + view.ox;
      sy = p.y * s * view.tilt + view.oy;
      ctx.moveTo(sx + r, sy);
      ctx.arc(sx, sy, r, 0, TAU);
    }
    ctx.fill();
  }

  function draw(ctx, band) {
    if (!ready || (!cars.length && !peds.length)) return;
    if (band === 'L0') {
      drawDots(ctx, cars, AG.render.l0DotSizePx, AG.render.l0CarColor, null);
      drawDots(ctx, peds, AG.render.l0DotSizePx, AG.render.l0PedColor, null);
      return;
    }
    if (band === 'L1') {
      drawDots(ctx, cars, AG.render.l1DotSizePx, AG.render.l1CarColor, null);
      drawDots(ctx, peds, AG.render.l1DotSizePx, AG.render.l1PedColor, null);
      return;
    }
    drawCarsDetailed(ctx);
    drawPedsDetailed(ctx);
  }

  // -------------------------------------------------------------------
  // Публичный API
  // -------------------------------------------------------------------
  function frame(ctx, dt, band, viewObj) {
    view.scale = viewObj.scale;
    view.tilt = viewObj.tilt || 1;
    view.ox = viewObj.ox;
    view.oy = viewObj.oy;
    view.x1 = viewObj.x1;
    view.y1 = viewObj.y1;
    view.x2 = viewObj.x2;
    view.y2 = viewObj.y2;
    if (dt > 0) update(dt);
    draw(ctx, band);
  }

  function getDistrictCounts(districtId) {
    var world = LOS.world;
    var c = 0;
    var p = 0;
    var i;
    var d;
    for (i = 0; i < cars.length; i += 1) {
      d = world.getDistrictAt(cars[i].x, cars[i].y);
      if (d && d.id === districtId) c += 1;
    }
    for (i = 0; i < peds.length; i += 1) {
      d = world.getDistrictAt(peds[i].x, peds[i].y);
      if (d && d.id === districtId) p += 1;
    }
    return { cars: c, peds: p };
  }

  buildGraph();

  LOS.agents = {
    respawn: respawn,
    frame: frame,
    update: update,
    draw: draw,
    getDistrictCounts: getDistrictCounts,
    getCarCount: function () { return cars.length; },
    getPedCount: function () { return peds.length; },
    isReady: function () { return ready; },
    // Служебные данные для самопроверки (не используются игровой логикой)
    getGraphInfo: function () {
      return { segments: segments.length, nodes: nodes.length };
    },
    getAgents: function () { return cars.concat(peds); }
  };
})(window);
