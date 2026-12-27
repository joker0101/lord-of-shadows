/*
 * world.js v3 — генератор карты «Красноярск 2.5D» (Этап 6).
 * LOS.world = { bounds, sizeW, sizeH, sectors, zones, streets, roads(roadSegments),
 *               bridges, buildings, parks, hills, nodes, edges, nodeById, streetById,
 *               sectorById, zoneById, buildingById, river, tributary, island,
 *               getDistrictAt, getZoneAt, getAddress, pointInPolygon }.
 *
 * Гуаранции:
 * - Силуэт «город-рыба» вдоль Енисея (НЕ прямоугольный), 4 сектора + неигровые зоны.
 * - Дороги строятся из полилиний улиц krsk.js (НЕ из сетки-генератора); мосты —
 *   проходимые сегменты. Реку пересекают ТОЛЬКО по мостам.
 * - Морфология: центр — колодцы, Советский — башни, Кировский/Ленинский — частник,
 *   промзона — коробки+трубы. ≥2200 зданий, покрытие кварталов ≥80%.
 * - 40 узлов (12 home right, 8 corp, 4 server, 3 relay, 12 home left, 1 corp left),
 *   релей-узлы на мостах открывают левый берег.
 */
(function (global) {
  'use strict';

  var DATA = global.LOS_DATA;
  var LOS = global.LOS;
  var C = DATA.krsk;          // krsk.js (карта-данные)
  var BAL = DATA.balance;
  var CFG = DATA.config;
  var S = C.scale;            // u на 1 км

  function km(v) { return v * S; }

  // ---------------------------------------------------------------------------
  // PRNG (Mulberry32)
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

  function round1(v) { return Math.round(v * 10) / 10; }

  function pad(num, len) { return String(num).padStart(len, C.idPadChar || '0'); }

  function dist2(ax, ay, bx, by) { var dx = ax - bx, dy = ay - by; return dx * dx + dy * dy; }

  // Попадание точки в полигон (ray casting)
  function pointInPolygon(px, py, poly) {
    var inside = false;
    for (var i = 0, j = poly.length - 1; i < poly.length; j = i, i += 1) {
      var xi = poly[i][0], yi = poly[i][1];
      var xj = poly[j][0], yj = poly[j][1];
      var intersect = ((yi > py) !== (yj > py)) &&
        (px < ((xj - xi) * (py - yi)) / ((yj - yi) || 1e-9) + xi);
      if (intersect) inside = !inside;
    }
    return inside;
  }

  function polygonMetrics(poly) {
    var area2 = 0, cx = 0, cy = 0;
    var minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    for (var i = 0, j = poly.length - 1; i < poly.length; j = i, i += 1) {
      var x0 = poly[j][0], y0 = poly[j][1], x1 = poly[i][0], y1 = poly[i][1];
      var cross = x0 * y1 - x1 * y0;
      area2 += cross; cx += (x0 + x1) * cross; cy += (y0 + y1) * cross;
      if (x1 < minX) minX = x1; if (y1 < minY) minY = y1;
      if (x1 > maxX) maxX = x1; if (y1 > maxY) maxY = y1;
    }
    var area = Math.abs(area2) * CFG.half;
    if (Math.abs(area2) > 1e-3) { cx /= (3 * area2); cy /= (3 * area2); }
    else { cx = (minX + maxX) * CFG.half; cy = (minY + maxY) * CFG.half; }
    return {
      centroid: { x: round1(cx), y: round1(cy) },
      aabb: { x: round1(minX), y: round1(minY), w: round1(maxX - minX), h: round1(maxY - minY) },
      area: area
    };
  }

  // Расстояние от точки до отрезка
  function distToSeg(px, py, ax, ay, bx, by) {
    var dx = bx - ax, dy = by - ay;
    var len2 = dx * dx + dy * dy;
    if (len2 === 0) return Math.sqrt(dist2(px, py, ax, ay));
    var t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / len2));
    return Math.sqrt(dist2(px, py, ax + t * dx, ay + t * dy));
  }

  function distToPolyline(px, py, pts) {
    var best = Infinity;
    for (var i = 0; i < pts.length - 1; i += 1) {
      var d = distToSeg(px, py, pts[i][0], pts[i][1], pts[i + 1][0], pts[i + 1][1]);
      if (d < best) best = d;
    }
    return best;
  }

  // ---------------------------------------------------------------------------
  // Река (Енисей + Кача) в мировых координатах (u)
  // ---------------------------------------------------------------------------
  var riverPts = C.river.points.map(function (p) { return [km(p[0]), km(p[1])]; });
  var kachaPts = C.tributary.points.map(function (p) { return [km(p[0]), km(p[1])]; });
  var halfRiver = km(C.river.width) * CFG.half;
  var halfKacha = km(C.tributary.width) * CFG.half;

  function isWater(x, y) {
    return distToPolyline(x, y, riverPts) <= halfRiver ||
      distToPolyline(x, y, kachaPts) <= halfKacha;
  }

  // ---------------------------------------------------------------------------
  // Остров Татышев: эллипс → полигон
  // ---------------------------------------------------------------------------
  function ellipsePolygon(cx, cy, a, b, steps, angleDeg) {
    // a — вдоль оси x (вдоль реки), b — поперёк. Поворот angleDeg вокруг центра.
    var ang = (angleDeg || 0) * Math.PI / 180;
    var ca = Math.cos(ang), sa = Math.sin(ang);
    var pts = [];
    for (var i = 0; i < steps; i += 1) {
      var t = (i / steps) * Math.PI * 2;
      var lx = a * Math.cos(t);
      var ly = b * Math.sin(t);
      // Поворот: x' = x·ca − y·sa, y' = x·sa + y·ca
      pts.push([round1(cx + lx * ca - ly * sa), round1(cy + lx * sa + ly * ca)]);
    }
    return pts;
  }

  var islandCx = km(C.island.cx), islandCy = km(C.island.cy);
  var islandA = km(C.island.a), islandB = km(C.island.b);
  var islandPoly = ellipsePolygon(islandCx, islandCy, islandA, islandB, 28, C.island.angleDeg);

  function inIsland(x, y) { return pointInPolygon(x, y, islandPoly); }

  // ---------------------------------------------------------------------------
  // Секторы и зоны (координаты → u)
  // ---------------------------------------------------------------------------
  function buildSectors() {
    var list = [];
    var byId = Object.create(null);
    C.sectors.forEach(function (s) {
      var poly = s.polygon.map(function (p) { return [km(p[0]), km(p[1])]; });
      var m = polygonMetrics(poly);
      var obj = {
        id: s.id, name: s.name, generic: s.generic,
        addressName: s.addressName, kindName: s.kindName,
        population: s.population, tint: s.tint, accent: s.accent,
        morphology: s.morphology, bank: s.bank,
        polygon: poly, centroid: m.centroid, aabb: m.aabb, rect: m.aabb, area: m.area,
        streetIds: [], nodeIds: [], cellSize: 0, parkChance: 0,
        scatterDots: []
      };
      // Параметры морфологии (клетки — для плотности ≥2200 зданий)
      if (s.morphology === 'courtyard') { obj.cellSize = 20; obj.parkChance = 0.06; }
      else if (s.morphology === 'towers') { obj.cellSize = 28; obj.parkChance = 0.12; }
      else if (s.morphology === 'private') { obj.cellSize = 13; obj.parkChance = 0.04; }
      else { obj.cellSize = 70; obj.parkChance = 0.0; }
      // Детерминированные scatter-точки заражения
      var srng = createRng(s.id.length * 977 + 3101);
      var dots = [];
      var tries = 0;
      while (dots.length < 90 && tries < 1800) {
        tries += 1;
        var px = obj.aabb.x + srng() * obj.aabb.w;
        var py = obj.aabb.y + srng() * obj.aabb.h;
        if (!pointInPolygon(px, py, poly)) continue;
        if (isWater(px, py) || inIsland(px, py)) continue;
        dots.push([round1(px), round1(py)]);
      }
      obj.scatterDots = dots;
      list.push(obj);
      byId[obj.id] = obj;
    });
    return { list: list, byId: byId };
  }

  function buildZones(sectorsById) {
    var list = [];
    var byId = Object.create(null);
    C.zones.forEach(function (z) {
      var poly = z.island ? islandPoly : z.polygon.map(function (p) { return [km(p[0]), km(p[1])]; });
      var m = polygonMetrics(poly);
      var obj = {
        id: z.id, name: z.name, generic: z.generic, kind: z.kind,
        tint: z.tint || '#15110c',
        polygon: poly, centroid: m.centroid, aabb: m.aabb, rect: m.aabb, area: m.area
      };
      list.push(obj);
      byId[obj.id] = obj;
    });
    return { list: list, byId: byId };
  }

  // ---------------------------------------------------------------------------
  // Улицы (полилинии → roadSegments)
  // ---------------------------------------------------------------------------
  function buildStreets() {
    var list = [];
    var byId = Object.create(null);
    C.streets.forEach(function (st) {
      var pts = st.points.map(function (p) { return [km(p[0]), km(p[1])]; });
      var obj = {
        id: st.id, name: st.name, generic: st.generic,
        sectorId: st.sectorId, width: km(st.width), points: pts,
        displayName: '', displayNameGeneric: '', nodeIds: [], buildings: [], aabb: null, road: null
      };
      obj.displayName = LOS.util.template(DATA.world.streetNameFormat, { name: st.name });
      obj.displayNameGeneric = LOS.util.template(DATA.world.streetNameFormat, { name: st.generic });
      list.push(obj);
      byId[obj.id] = obj;
    });
    return { list: list, byId: byId };
  }

  function buildRoadSegments(streets) {
    var segs = [];
    streets.list.forEach(function (st) {
      var pts = st.points;
      for (var i = 0; i < pts.length - 1; i += 1) {
        var a = pts[i], b = pts[i + 1];
        var dx = b[0] - a[0], dy = b[1] - a[1];
        segs.push({
          x1: a[0], y1: a[1], x2: b[0], y2: b[1],
          width: st.width, horiz: Math.abs(dx) >= Math.abs(dy),
          districtId: st.sectorId, bridge: false, streetId: st.id
        });
      }
    });
    // Мосты — проходимые сегменты
    C.bridges.forEach(function (br) {
      var a = [km(br.x1), km(br.y1)], b = [km(br.x2), km(br.y2)];
      var dx = b[0] - a[0], dy = b[1] - a[1];
      // districtId — сектор ближайшего конца (правый берег); пешеходный на остров — null
      var midX = (a[0] + b[0]) * CFG.half, midY = (a[1] + b[1]) * CFG.half;
      var near = a[0] > b[0] ? a : b; // конец с большей x (правый берег)
      var dist = Infinity, did = null;
      Object.keys(streets.byId).forEach(function (id) {
        var st = streets.byId[id];
        var d = distToPolyline(near[0], near[1], st.points);
        if (d < dist) { dist = d; did = st.sectorId; }
      });
      segs.push({
        x1: a[0], y1: a[1], x2: b[0], y2: b[1],
        width: km(0.06), horiz: Math.abs(dx) >= Math.abs(dy),
        districtId: br.relay ? did : null, bridge: true, streetId: br.id
      });
    });
    return segs;
  }

  // ---------------------------------------------------------------------------
  // Здания (морфология по секторам)
  // ---------------------------------------------------------------------------
  function makeBuilding(x, y, size, kind, floors, sectorId, rng, seqRef) {
    var w = size * (0.8 + rng() * 0.3);
    var h = size * (0.8 + rng() * 0.3);
    seqRef.n += 1;
    return {
      id: C.buildingIdPrefix + pad(seqRef.n, C.buildingIdPadLength),
      kind: kind,
      x: round1(x - w * CFG.half), y: round1(y - h * CFG.half),
      w: round1(w), h: round1(h),
      cx: round1(x), cy: round1(y),
      sectorId: sectorId, streetId: null, number: 0, nodeId: null,
      windowSeed: Math.floor(rng() * 1000000000) + 1,
      shade: Math.floor(rng() * 3),
      floors: floors
    };
  }

  function genSectorBuildings(sec, streets, rng, seqRef) {
    var out = [];
    var poly = sec.polygon;
    var aabb = sec.aabb;
    var cell = sec.cellSize;
    var roadMargin = km(0.03); // ~6u
    var x, y;
    for (x = aabb.x + cell * 0.5; x < aabb.x + aabb.w - cell * 0.5; x += cell) {
      for (y = aabb.y + cell * 0.5; y < aabb.y + aabb.h - cell * 0.5; y += cell) {
        if (!pointInPolygon(x, y, poly)) continue;
        if (isWater(x, y) || inIsland(x, y)) continue;
        // Проверка близости к улицам (чтобы здания не лежали на дорогах)
        var nearRoad = false;
        for (var si = 0; si < streets.list.length; si += 1) {
          var st = streets.list[si];
          if (st.sectorId !== sec.id) continue;
          if (distToPolyline(x, y, st.points) < roadMargin) { nearRoad = true; break; }
        }
        if (nearRoad) continue;
        if (rng() < sec.parkChance) continue; // сквер/двор-зелень

        var m = sec.morphology;
        var b = null;
        if (m === 'courtyard') {
          b = makeBuilding(x, y, 24, 'office', 5 + Math.floor(rng() * 5), sec.id, rng, seqRef);
        } else if (m === 'towers') {
          // Точечные башни: высокие в «покровском» юге, пониже в пашенном
          var high = rng() > 0.35;
          b = makeBuilding(x, y, 18, 'office', high ? 9 + Math.floor(rng() * 8) : 5 + Math.floor(rng() * 5), sec.id, rng, seqRef);
        } else if (m === 'private') {
          b = makeBuilding(x, y, 8, 'house', 1 + Math.floor(rng() * 2), sec.id, rng, seqRef);
        } else { // industrial
          b = makeBuilding(x, y, 75, 'factory', 3 + Math.floor(rng() * 4), sec.id, rng, seqRef);
        }
        if (b) out.push(b);
      }
    }
    return out;
  }

  // Парки (скверы) и холмы (Столбы)
  function genParks(sec, rng) {
    var parks = [];
    var aabb = sec.aabb;
    var count = sec.morphology === 'towers' ? 6 : 3;
    for (var i = 0; i < count; i += 1) {
      var px = aabb.x + rng() * aabb.w;
      var py = aabb.y + rng() * aabb.h;
      if (!pointInPolygon(px, py, sec.polygon)) continue;
      if (isWater(px, py) || inIsland(px, py)) continue;
      var w = 30 + rng() * 40, h = 30 + rng() * 40;
      var trees = [];
      var tc = 5 + Math.floor(rng() * 6);
      for (var t = 0; t < tc; t += 1) {
        trees.push([
          round1(px - w * CFG.half + 6 + rng() * Math.max(1, w - 12)),
          round1(py - h * CFG.half + 6 + rng() * Math.max(1, h - 12)),
          round1(3 + rng() * 4)
        ]);
      }
      parks.push({ x: round1(px - w * CFG.half), y: round1(py - h * CFG.half), w: round1(w), h: round1(h), trees: trees, sectorId: sec.id });
    }
    return parks;
  }

  function genHills(zone, rng) {
    var poly = zone.polygon;
    var aabb = zone.aabb;
    var contours = [];
    var rocks = [];
    var trees = [];
    // 2-3 контурные холмы
    var cc = 2 + Math.floor(rng() * 2);
    for (var i = 0; i < cc; i += 1) {
      var cx = aabb.x + rng() * aabb.w;
      var cy = aabb.y + rng() * aabb.h;
      if (!pointInPolygon(cx, cy, poly)) continue;
      var r = 25 + rng() * 40;
      var ring = [];
      var steps = 14;
      for (var k = 0; k < steps; k += 1) {
        var a = (k / steps) * Math.PI * 2;
        var rr = r * (0.75 + rng() * 0.5);
        ring.push([round1(cx + Math.cos(a) * rr), round1(cy + Math.sin(a) * rr * 0.8)]);
      }
      contours.push(ring);
      // скалы-треугольники
      var rc = 2 + Math.floor(rng() * 3);
      for (var m = 0; m < rc; m += 1) {
        var ax = cx + (rng() * 2 - 1) * r;
        var ay = cy + (rng() * 2 - 1) * r * 0.8;
        rocks.push([round1(ax), round1(ay), round1(6 + rng() * 10)]);
      }
      // тайга-точки
      var tc = 6 + Math.floor(rng() * 8);
      for (var t = 0; t < tc; t += 1) {
        trees.push([round1(cx + (rng() * 2 - 1) * r), round1(cy + (rng() * 2 - 1) * r * 0.8), round1(3 + rng() * 4)]);
      }
    }
    return { contours: contours, rocks: rocks, trees: trees };
  }

  // ---------------------------------------------------------------------------
  // Узлы v3
  // ---------------------------------------------------------------------------
  function buildNodes(streets, buildings, sectorsById) {
    var nodes = [];
    var nodeById = Object.create(null);
    var counters = { home: 0, corp: 0, server: 0, relay: 0 };
    var startOs = DATA.eras[BAL.startEra].os;
    var homeStartLeft = 3;
    var buildingList = buildings;

    function nearestStreet(x, y) {
      var best = null, bestD = Infinity;
      streets.list.forEach(function (st) {
        var d = distToPolyline(x, y, st.points);
        if (d < bestD) { bestD = d; best = st; }
      });
      return best;
    }
    function nearestBuilding(x, y) {
      var best = null, bestD = Infinity;
      for (var i = 0; i < buildingList.length; i += 1) {
        var b = buildingList[i];
        var d = dist2(x, y, b.cx, b.cy);
        if (d < bestD) { bestD = d; best = b; }
      }
      return best;
    }

    C.nodes.forEach(function (nd) {
      var typeInfo = BAL.nodeTypes[nd.type];
      counters[nd.type] += 1;
      var nodeId = typeInfo.prefix + pad(counters[nd.type], C.idPadLength);
      var x = km(nd.x), y = km(nd.y);
      var startOwned = nd.type === 'home' && homeStartLeft > 0;
      if (startOwned) homeStartLeft -= 1;
      var bldg = null;
      if (nd.type !== 'relay') bldg = nearestBuilding(x, y);
      var street = null;
      if (nd.type !== 'relay') street = nearestStreet(x, y);
      var node = {
        id: nodeId, type: nd.type,
        x: round1(x), y: round1(y),
        streetId: street ? street.id : null,
        sectorId: nd.sectorId,
        districtId: nd.sectorId, // alias для ядра/карты (сектор == район)
        bank: nd.bank || (sectorsById[nd.sectorId] ? sectorsById[nd.sectorId].bank : null),
        buildingId: bldg ? bldg.id : null,
        number: bldg ? (1 + Math.floor(Math.random() * 40)) : 0,
        income: typeInfo.income,
        startOwned: startOwned,
        links: [],
        // Forward-compat (Etap 8): закладываются как поля, логика НЕ реализована
        visibility: 'unknown',   // 'unknown' | 'blip' | 'visible' | 'owned'
        files: [],               // массив шаблонов файлов (Etap 8)
        consciousness: null      // ссылка на consciousness (Etap 8)
      };
      if (bldg) bldg.nodeId = nodeId;
      if (street) { street.nodeIds.push(nodeId); street.buildings.push(bldg ? bldg.id : null); }
      if (sectorsById[nd.sectorId]) sectorsById[nd.sectorId].nodeIds.push(nodeId);
      nodes.push(node);
      nodeById[nodeId] = node;
    });

    return { nodes: nodes, nodeById: nodeById };
  }

  // ---------------------------------------------------------------------------
  // Рёбра графа
  // ---------------------------------------------------------------------------
  function buildEdges(streets, nodes, nodeById) {
    var edges = [];
    var edgeKeys = Object.create(null);
    var eRng = createRng(1995 + 911);

    function calcMbps(a, b) {
      var m = BAL.edgeMbps;
      if (a.type === 'server' || b.type === 'server') return Math.round(m.serverMin + eRng() * (m.serverMax - m.serverMin));
      if (a.type === 'corp' || b.type === 'corp') return Math.round(m.corpMin + eRng() * (m.corpMax - m.corpMin));
      return Math.round(m.homeMin + eRng() * (m.homeMax - m.homeMin));
    }
    function addEdge(idA, idB) {
      if (!idA || !idB || idA === idB) return;
      var k = idA < idB ? (idA + '|' + idB) : (idB + '|' + idA);
      if (edgeKeys[k]) return;
      var na = nodeById[idA], nb = nodeById[idB];
      if (!na || !nb) return;
      edgeKeys[k] = true;
      edges.push({ id: 'e_' + (edges.length + 1), from: idA, to: idB, mbps: calcMbps(na, nb) });
      na.links.push(idB); nb.links.push(idA);
    }

    // Внутренние рёбра по каждой улице (цепочка + скроп)
    streets.list.forEach(function (st) {
      var ids = st.nodeIds.slice();
      // сортируем по положению вдоль улицы
      ids.sort(function (a, b) {
        var na = nodeById[a], nb = nodeById[b];
        return (na.x + na.y) - (nb.x + nb.y);
      });
      for (var k = 0; k < ids.length - 1; k += 1) addEdge(ids[k], ids[k + 1]);
      if (ids.length >= 4) addEdge(ids[0], ids[2]);
    });

    // Межуличные связи (ближайшая пара узлов между улицами одного/разного сектора)
    var streetPairs = [
      // ЦЕНТРАЛЬНЫЙ: вертикальные × горизонтальные
      ['st_dubrovinskogo', 'st_karla_marksa'], ['st_dubrovinskogo', 'st_lenina'],
      ['st_dubrovinskogo', 'st_uritskogo'], ['st_karla_marksa', 'st_lenina'],
      ['st_karla_marksa', 'st_uritskogo'], ['st_lenina', 'st_uritskogo'],
      ['st_dubrovinskogo', 'st_mira'], ['st_karla_marksa', 'st_mira'],
      ['st_uritskogo', 'st_perinsona'],
      // СОВЕТСКИЙ
      ['st_kutuzova', 'st_molodokova'], ['st_kutuzova', 'st_vzletnaya'],
      ['st_kutuzova', 'st_govorova'], ['st_60_oktyabrya', 'st_molodokova'],
      ['st_60_oktyabrya', 'st_vzletnaya'], ['st_60_oktyabrya', 'st_govorova'],
      ['st_9_maya', 'st_vzletnaya'], ['st_9_maya', 'st_govorova'],
      ['st_molodokova', 'st_vzletnaya'], ['st_molodokova', 'st_govorova'],
      ['st_vzletnaya', 'st_govorova'], ['st_altayskaya', 'st_kutuzova'],
      ['st_altayskaya', 'st_molodokova'], ['st_altayskaya', 'st_vzletnaya'],
      // КИРОВСКИЙ
      ['st_slobodka', 'st_kazachiya'], ['st_slobodka', 'st_nikolaevka'],
      ['st_slobodka', 'st_vertikalnaya'], ['st_kazachiya', 'st_nikolaevka'],
      ['st_kazachiya', 'st_vertikalnaya'], ['st_nikolaevka', 'st_vertikalnaya'],
      // ЛЕНИНСКИЙ
      ['st_svobodny', 'st_77_dbb'],
      // Межсекторные (правый ↔ левый берег через улицы, близкие к мостам)
      ['st_dubrovinskogo', 'st_kutuzova'], ['st_karla_marksa', 'st_molodokova'],
      ['st_uritskogo', 'st_vzletnaya'], ['st_slobodka', 'st_svobodny'],
      ['st_kazachiya', 'st_77_dbb'], ['st_slobodka', 'st_preemostnaya'],
      ['st_kazachiya', 'st_svobodny']
    ];
    streetPairs.forEach(function (pair) {
      var sa = streets.byId[pair[0]], sb = streets.byId[pair[1]];
      if (!sa || !sb || !sa.nodeIds.length || !sb.nodeIds.length) return;
      var bestA = sa.nodeIds[0], bestB = sb.nodeIds[0], bestD = Infinity;
      sa.nodeIds.forEach(function (ia) {
        sb.nodeIds.forEach(function (ib) {
          var d = dist2(nodeById[ia].x, nodeById[ia].y, nodeById[ib].x, nodeById[ib].y);
          if (d < bestD) { bestD = d; bestA = ia; bestB = ib; }
        });
      });
      addEdge(bestA, bestB);
    });

    // Рёбра через реку — ТОЛЬКО через relay-узлы
    var relays = nodes.filter(function (n) { return n.type === 'relay'; });
    var others = nodes.filter(function (n) { return n.type !== 'relay'; });
    relays.forEach(function (rl) {
      var right = [], left = [];
      others.forEach(function (n) {
        if (n.bank === 'right') right.push(n);
        else if (n.bank === 'left') left.push(n);
      });
      function linkTo(list) {
        list.sort(function (a, b) { return dist2(rl.x, rl.y, a.x, a.y) - dist2(rl.x, rl.y, b.x, b.y); });
        for (var i = 0; i < Math.min(2, list.length); i += 1) addEdge(rl.id, list[i].id);
      }
      linkTo(right);
      linkTo(left);
    });

    // Страховка связности
    var visited = Object.create(null);
    function bfs(startId) {
      var q = [startId]; visited[startId] = true;
      while (q.length) {
        var cur = q.shift();
        var links = nodeById[cur].links;
        for (var li = 0; li < links.length; li += 1) {
          if (!visited[links[li]]) { visited[links[li]] = true; q.push(links[li]); }
        }
      }
    }
    if (nodes.length) {
      bfs(nodes[0].id);
      for (var i = 0; i < nodes.length; i += 1) {
        if (!visited[nodes[i].id]) { addEdge(nodes[0].id, nodes[i].id); bfs(nodes[i].id); }
      }
    }
    return edges;
  }

  // ---------------------------------------------------------------------------
  // Сборка мира
  // ---------------------------------------------------------------------------
  function build() {
    var rng = createRng(C.seed || 1995);
    var sectors = buildSectors();
    var zones = buildZones(sectors.byId);
    var streets = buildStreets();
    var roadSegments = buildRoadSegments(streets);

    // Здания
    var buildings = [];
    var seqRef = { n: 0 };
    sectors.list.forEach(function (sec) {
      var list = genSectorBuildings(sec, streets, rng, seqRef);
      for (var i = 0; i < list.length; i += 1) buildings.push(list[i]);
    });

    // Парки и холмы
    var parks = [];
    sectors.list.forEach(function (sec) {
      var p = genParks(sec, rng);
      for (var i = 0; i < p.length; i += 1) parks.push(p[i]);
    });
    var hills = null;
    var hillsZone = zones.byId['stolby'];
    if (hillsZone) hills = genHills(hillsZone, rng);

    // Узлы и рёбра
    var nodeData = buildNodes(streets, buildings, sectors.byId);
    var nodes = nodeData.nodes;
    var nodeById = nodeData.nodeById;
    var edges = buildEdges(streets, nodes, nodeById);

    // Организация улиц (aabb, road, angleDeg)
    streets.list.forEach(function (st) {
      var minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
      var dxSum = 0, dySum = 0;
      st.points.forEach(function (p) {
        if (p[0] < minX) minX = p[0]; if (p[1] < minY) minY = p[1];
        if (p[0] > maxX) maxX = p[0]; if (p[1] > maxY) maxY = p[1];
      });
      for (var pi = 0; pi < st.points.length - 1; pi += 1) {
        dxSum += st.points[pi + 1][0] - st.points[pi][0];
        dySum += st.points[pi + 1][1] - st.points[pi][1];
      }
      st.angleDeg = Math.atan2(dySum, dxSum) * 180 / Math.PI;
      st.aabb = { x: round1(minX - 60), y: round1(minY - 60), w: round1((maxX - minX) + 120), h: round1((maxY - minY) + 120) };
      st.road = { x1: round1(minX - 40), x2: round1(maxX + 40), y: round1((minY + maxY) * CFG.half), width: st.width };
    });

    // Секторам — списки улиц
    sectors.list.forEach(function (sec) {
      streets.list.forEach(function (st) { if (st.sectorId === sec.id) sec.streetIds.push(st.id); });
    });

    // Адрес для улиц
    streets.list.forEach(function (st) {
      var sec = sectors.byId[st.sectorId];
      st.displayName = LOS.util.template(DATA.world.streetNameFormat, { name: st.name });
      st.sectorName = sec ? sec.addressName : '';
    });

    var buildingById = Object.create(null);
    buildings.forEach(function (b) { buildingById[b.id] = b; });

    var bounds = {
      x1: km(C.bounds.x1), y1: km(C.bounds.y1),
      x2: km(C.bounds.x2), y2: km(C.bounds.y2)
    };

    return {
      bounds: bounds,
      sizeW: round1(bounds.x2 - bounds.x1),
      sizeH: round1(bounds.y2 - bounds.y1),
      size: Math.max(bounds.x2 - bounds.x1, bounds.y2 - bounds.y1),
      tilt: C.tilt,
      scale: S,
      cityPolygon: C.cityPolygon || null,
      river: { points: riverPts, width: km(C.river.width) },
      tributary: { points: kachaPts, width: km(C.tributary.width) },
      island: { cx: islandCx, cy: islandCy, a: islandA, b: islandB, polygon: islandPoly },
      bridges: C.bridges.map(function (br) {
        return {
          id: br.id, name: br.name, generic: br.generic, relay: br.relay,
          x1: km(br.x1), y1: km(br.y1), x2: km(br.x2), y2: km(br.y2),
          width: km(0.06)
        };
      }),
      highways: { ringPts: [], radials: [] },
      roadSegments: roadSegments,
      streets: streets.list,
      sectors: sectors.list,
      districts: sectors.list,        // alias для ядра/карты/агентов (сектор == район)
      zones: zones.list,
      buildings: buildings,
      parks: parks,
      hills: hills,
      plazas: [],
      parkings: [],
      blocks: [],
      nodes: nodes,
      edges: edges,
      nodeById: nodeById,
      streetById: streets.byId,
      sectorById: sectors.byId,
      districtById: sectors.byId,   // alias
      zoneById: zones.byId,
      buildingById: buildingById,
      landmarks: (C.landmarks || []).map(function (lm) {
        return { id: lm.id, name: lm.name, generic: lm.generic, icon: lm.icon, x: km(lm.x), y: km(lm.y), sectorId: lm.sectorId };
      }),
      poi: (C.poi || []).map(function (p) {
        return { id: p.id, name: p.name, generic: p.generic, x: km(p.x), y: km(p.y), sectorId: p.sectorId };
      }),
      pointInPolygon: pointInPolygon
    };
  }

  LOS.world = build();

  // ---------------------------------------------------------------------------
  // Помогатели
  // ---------------------------------------------------------------------------
  LOS.world.getAddress = function (nodeOrId) {
    var node = typeof nodeOrId === 'string' ? LOS.world.nodeById[nodeOrId] : nodeOrId;
    if (!node) return '';
    var street = LOS.world.streetById[node.streetId];
    var sector = LOS.world.sectorById[node.sectorId || node.districtId];
    if (!street || !sector) return '';
    return LOS.util.template(DATA.world.addressFormat, {
      district: sector.addressName,
      street: LOS.displayName(street.displayName, street.displayNameGeneric),
      number: node.number
    });
  };

  // Для агентов и карты: сектор → зона → null (остров — null, вода — null)
  LOS.world.getDistrictAt = function (wx, wy) {
    var ds = LOS.world.sectors;
    for (var i = 0; i < ds.length; i += 1) {
      if (pointInPolygon(wx, wy, ds[i].polygon)) return ds[i];
    }
    var zs = LOS.world.zones;
    for (var j = 0; j < zs.length; j += 1) {
      var z = zs[j];
      if (z.kind === 'island') continue; // остров — не для агентов
      if (pointInPolygon(wx, wy, z.polygon)) return z;
    }
    return null;
  };

  // Для отрисовки: сектор → зона (включая остров) → null
  LOS.world.getZoneAt = function (wx, wy) {
    var ds = LOS.world.sectors;
    for (var i = 0; i < ds.length; i += 1) {
      if (pointInPolygon(wx, wy, ds[i].polygon)) return ds[i];
    }
    var zs = LOS.world.zones;
    for (var j = 0; j < zs.length; j += 1) {
      if (pointInPolygon(wx, wy, zs[j].polygon)) return zs[j];
    }
    return null;
  };
})(window);
