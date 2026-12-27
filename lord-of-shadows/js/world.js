/*
 * world.js v4 — генератор сети «Красноярск» (Этап 8: Взгляд червя).
 * LOS.world = { bounds, sizeW, sizeH, scale, subnets, nodes, edges, nodeById,
 *               subnetById, districtById, landmarks, poi, getSubnetAt, getAddress,
 *               pointInPolygon, convexHull }.
 *
 * МЕТАФОРА: сеть глазами червя. Подсети (hulls) = районы с реальными именами,
 * узлы = устройства, рёбра = каналы. Без зданий/воды/машин/жителей/tilt.
 *
 * Гарантии:
 * - Горизонтальная раскладка: верхний кластер (правый берег) + нижний кластер
 *   (левый берег), между ними горизонтальный «магистральный разрыв» (логическая река).
 * - Подсети — выпуклые оболочки (convex hull) вокруг своих узлов.
 * - Gateway-узлы (ромбы) в разрыве открывают нижний кластер.
 * - Рёбра через разрыв — только через gateway (магистральные, trunk).
 * - 42 узла, все связны.
 */
(function (global) {
  'use strict';

  var DATA = global.LOS_DATA;
  var LOS = global.LOS;
  var C = DATA.krsk;          // krsk.js (данные сети)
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

  // ---------------------------------------------------------------------------
  // Выпуклая оболочка (Graham scan). Возвращает точки по часовой стрелке.
  // ---------------------------------------------------------------------------
  function convexHull(points) {
    var pts = points.slice();
    if (pts.length <= 2) return pts.map(function (p) { return [round1(p[0]), round1(p[1])]; });
    // Найдём нижнюю самую (и левую) точку
    var start = 0;
    for (var i = 1; i < pts.length; i += 1) {
      if (pts[i][1] < pts[start][1] || (pts[i][1] === pts[start][1] && pts[i][0] < pts[start][0])) {
        start = i;
      }
    }
    var p0 = pts[start];
    var rest = pts.filter(function (p, idx) { return idx !== start; });
    // Сортируем по полярному углу
    rest.sort(function (a, b) {
      var oa = Math.atan2(a[1] - p0[1], a[0] - p0[0]);
      var ob = Math.atan2(b[1] - p0[1], b[0] - p0[0]);
      if (Math.abs(oa - ob) < 1e-9) {
        return dist2(p0[0], p0[1], a[0], a[1]) - dist2(p0[0], p0[1], b[0], b[1]);
      }
      return oa - ob;
    });
    var stack = [p0];
    for (var r = 0; r < rest.length; r += 1) {
      while (stack.length >= 2) {
        var a = stack[stack.length - 2];
        var b = stack[stack.length - 1];
        var c = rest[r];
        var cross = (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
        if (cross <= 1e-9) {
          stack.pop();
        } else {
          break;
        }
      }
      stack.push(rest[r]);
    }
    return stack.map(function (p) { return [round1(p[0]), round1(p[1])]; });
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
  // Подсети (hulls)
  // ---------------------------------------------------------------------------
  // Для 1–2 узлов — резервный многоугольник (эллипс/ромб), чтобы hull
  // всегда был замкнутым контуром (convex hull требует ≥3 точек).
  function padHull(pts) {
    var padU = 0.9 * S; // ~0.9 км по перпендикуляру
    if (pts.length === 1) {
      var p0 = pts[0];
      var out = [];
      for (var i = 0; i < 6; i += 1) {
        var a = -Math.PI / 2 + (i * 2 * Math.PI) / 6;
        out.push([round1(p0[0] + Math.cos(a) * padU), round1(p0[1] + Math.sin(a) * padU)]);
      }
      return out;
    }
    if (pts.length === 2) {
      var a0 = pts[0], a1 = pts[1];
      var dx = a1[0] - a0[0], dy = a1[1] - a0[1];
      var len = Math.hypot(dx, dy) || 1;
      var nx = -dy / len * padU, ny = dx / len * padU;
      return [
        [round1(a0[0] + nx), round1(a0[1] + ny)],
        [round1(a1[0] + nx), round1(a1[1] + ny)],
        [round1(a1[0] - nx), round1(a1[1] - ny)],
        [round1(a0[0] - nx), round1(a0[1] - ny)]
      ];
    }
    return pts;
  }

  function buildSubnets() {
    var list = [];
    var byId = Object.create(null);
    C.subnets.forEach(function (s) {
      var nodeIds = C.nodes
        .filter(function (n) { return n.subnetId === s.id; })
        .map(function (n) { return n; });
      var pts = nodeIds.map(function (n) { return [km(n.x), km(n.y)]; });
      var hull = convexHull(padHull(pts));
      var m = polygonMetrics(hull);
      var obj = {
        id: s.id, name: s.name, generic: s.generic,
        addressName: s.addressName, kindName: s.kindName,
        population: s.population, tint: s.tint, accent: s.accent,
        kind: s.kind, cluster: s.cluster,
        polygon: hull, centroid: m.centroid, aabb: m.aabb, rect: m.aabb, area: m.area,
        nodeIds: [], scatterDots: []
      };
      // Детерминированные scatter-точки внутри hull
      var srng = createRng(s.id.length * 977 + 3101);
      var dots = [];
      var tries = 0;
      while (dots.length < 90 && tries < 1800) {
        tries += 1;
        var px = obj.aabb.x + srng() * obj.aabb.w;
        var py = obj.aabb.y + srng() * obj.aabb.h;
        if (!pointInPolygon(px, py, hull)) continue;
        dots.push([round1(px), round1(py)]);
      }
      obj.scatterDots = dots;
      list.push(obj);
      byId[obj.id] = obj;
    });
    return { list: list, byId: byId };
  }

  // ---------------------------------------------------------------------------
  // Узлы
  // ---------------------------------------------------------------------------
  function buildNodes(subnetsById) {
    var nodes = [];
    var nodeById = Object.create(null);
    var counters = { home: 0, corp: 0, server: 0, gateway: 0 };
    var startOs = DATA.eras[BAL.startEra].os;
    var homeStartLeft = 3;

    C.nodes.forEach(function (nd) {
      var typeInfo = BAL.nodeTypes[nd.type];
      counters[nd.type] += 1;
      var nodeId = typeInfo.prefix + pad(counters[nd.type], C.idPadLength);
      var x = km(nd.x), y = km(nd.y);
      var startOwned = nd.type === 'home' && homeStartLeft > 0;
      if (startOwned) homeStartLeft -= 1;
      var subnet = subnetsById[nd.subnetId] || null;
      var node = {
        id: nodeId, type: nd.type,
        x: round1(x), y: round1(y),
        subnetId: nd.subnetId,
        districtId: nd.subnetId, // alias для ядра/карты (подсеть == район)
        bank: nd.bank || (subnet ? subnet.cluster : null),
        income: typeInfo.income,
        startOwned: startOwned,
        links: [],
        // Forward-compat (Этап 9): закладываются как поля, логика НЕ реализована
        visibility: 'unknown',   // 'unknown' | 'blip' | 'visible' | 'owned'
        files: [],               // массив шаблонов файлов (Этап 9)
        consciousness: null      // ссылка на consciousness (Этап 9)
      };
      if (subnet) subnet.nodeIds.push(nodeId);
      nodes.push(node);
      nodeById[nodeId] = node;
    });

    return { nodes: nodes, nodeById: nodeById };
  }

  // ---------------------------------------------------------------------------
  // Рёбра (каналы)
  // ---------------------------------------------------------------------------
  function buildEdges(nodes, nodeById, subnetsById) {
    var edges = [];
    var edgeKeys = Object.create(null);
    var eRng = createRng(1995 + 911);

    function calcMbps(a, b) {
      var m = BAL.edgeMbps;
      if (a.type === 'server' || b.type === 'server') return Math.round(m.serverMin + eRng() * (m.serverMax - m.serverMin));
      if (a.type === 'corp' || b.type === 'corp') return Math.round(m.corpMin + eRng() * (m.corpMax - m.corpMin));
      return Math.round(m.homeMin + eRng() * (m.homeMax - m.homeMin));
    }
    function addEdge(idA, idB, trunk) {
      if (!idA || !idB || idA === idB) return;
      var k = idA < idB ? (idA + '|' + idB) : (idB + '|' + idA);
      if (edgeKeys[k]) return;
      var na = nodeById[idA], nb = nodeById[idB];
      if (!na || !nb) return;
      edgeKeys[k] = true;
      edges.push({
        id: 'e_' + (edges.length + 1), from: idA, to: idB,
        mbps: calcMbps(na, nb), trunk: !!trunk
      });
      na.links.push(idB); nb.links.push(idA);
    }

    // Внутренние рёбра по каждой подсети (цепочка + скроп)
    Object.keys(subnetsById).forEach(function (sid) {
      var sub = subnetsById[sid];
      var ids = sub.nodeIds.slice();
      ids.sort(function (a, b) {
        var na = nodeById[a], nb = nodeById[b];
        return (na.x + na.y) - (nb.x + nb.y);
      });
      for (var k = 0; k < ids.length - 1; k += 1) addEdge(ids[k], ids[k + 1], false);
      if (ids.length >= 4) addEdge(ids[0], ids[2], false);
    });

    // Gateway-узлы в разрыве: соединяют верхний и нижний кластера (магистральные)
    var gateways = nodes.filter(function (n) { return n.type === 'gateway'; });
    var others = nodes.filter(function (n) { return n.type !== 'gateway'; });
    gateways.forEach(function (gw) {
      var right = [], left = [];
      others.forEach(function (n) {
        if (n.bank === 'right') right.push(n);
        else if (n.bank === 'left') left.push(n);
      });
      function linkTo(list) {
        list.sort(function (a, b) { return dist2(gw.x, gw.y, a.x, a.y) - dist2(gw.x, gw.y, b.x, b.y); });
        for (var i = 0; i < Math.min(2, list.length); i += 1) addEdge(gw.id, list[i].id, true);
      }
      linkTo(right);
      linkTo(left);
    });

    // Межподсети (ближайшая пара узлов) для связности и фонового трафика.
    // Рёбра через разрыв — только через gateway: межкластерные пары пропускаются.
    var subnetIds = Object.keys(subnetsById);
    for (var si = 0; si < subnetIds.length; si += 1) {
      for (var sj = si + 1; sj < subnetIds.length; sj += 1) {
        var sa = subnetsById[subnetIds[si]], sb = subnetsById[subnetIds[sj]];
        if (!sa.nodeIds.length || !sb.nodeIds.length) continue;
        if (sa.cluster && sb.cluster && sa.cluster !== sb.cluster) continue;
        var bestA = sa.nodeIds[0], bestB = sb.nodeIds[0], bestD = Infinity;
        sa.nodeIds.forEach(function (ia) {
          sb.nodeIds.forEach(function (ib) {
            var d = dist2(nodeById[ia].x, nodeById[ia].y, nodeById[ib].x, nodeById[ib].y);
            if (d < bestD) { bestD = d; bestA = ia; bestB = ib; }
          });
        });
        addEdge(bestA, bestB, false);
      }
    }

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
        if (!visited[nodes[i].id]) { addEdge(nodes[0].id, nodes[i].id, false); bfs(nodes[i].id); }
      }
    }
    return edges;
  }

  // ---------------------------------------------------------------------------
  // Сборка мира
  // ---------------------------------------------------------------------------
  function build() {
    var subnets = buildSubnets();
    var nodeData = buildNodes(subnets.byId);
    var nodes = nodeData.nodes;
    var nodeById = nodeData.nodeById;
    var edges = buildEdges(nodes, nodeById, subnets.byId);

    var bounds = {
      x1: km(C.bounds.x1), y1: km(C.bounds.y1),
      x2: km(C.bounds.x2), y2: km(C.bounds.y2)
    };

    return {
      bounds: bounds,
      sizeW: round1(bounds.x2 - bounds.x1),
      sizeH: round1(bounds.y2 - bounds.y1),
      size: Math.max(bounds.x2 - bounds.x1, bounds.y2 - bounds.y1),
      scale: S,
      tilt: 1, // SVG — без tilt
      subnets: subnets.list,
      districts: subnets.list,   // alias для ядра/карты (подсеть == район)
      subnetById: subnets.byId,
      districtById: subnets.byId, // alias
      nodes: nodes,
      nodeById: nodeById,
      edges: edges,
      landmarks: (C.landmarks || []).map(function (lm) {
        return { id: lm.id, name: lm.name, generic: lm.generic, icon: lm.icon, x: km(lm.x), y: km(lm.y), subnetId: lm.subnetId };
      }),
      poi: (C.poi || []).map(function (p) {
        return { id: p.id, name: p.name, generic: p.generic, x: km(p.x), y: km(p.y), subnetId: p.subnetId };
      }),
      pointInPolygon: pointInPolygon,
      convexHull: convexHull,
      distToPolyline: distToPolyline
    };
  }

  LOS.world = build();

  // ---------------------------------------------------------------------------
  // Помогатели
  // ---------------------------------------------------------------------------
  LOS.world.getAddress = function (nodeOrId) {
    var node = typeof nodeOrId === 'string' ? LOS.world.nodeById[nodeOrId] : nodeOrId;
    if (!node) return '';
    var subnet = LOS.world.subnetById[node.subnetId || node.districtId];
    if (!subnet) return 'Сеть · ' + node.id;
    return LOS.util.template(DATA.world.addressFormat, {
      subnet: subnet.addressName, id: node.id
    });
  };

  // Узел → подсеть → null
  LOS.world.getSubnetAt = function (wx, wy) {
    var ss = LOS.world.subnets;
    for (var i = 0; i < ss.length; i += 1) {
      if (pointInPolygon(wx, wy, ss[i].polygon)) return ss[i];
    }
    return null;
  };

  // Для агентов/карты: подсеть → null (нет фоновых зон в Этап 8)
  LOS.world.getDistrictAt = function (wx, wy) {
    return LOS.world.getSubnetAt(wx, wy);
  };

  LOS.world.getZoneAt = LOS.world.getSubnetAt;
})(window);
