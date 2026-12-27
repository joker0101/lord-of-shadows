/*
 * core.js — игровое ядро «Lord of Shadows.exe» (Этап 4: Плотный город, сеть, лента).
 * namespace window.LOS, шина LOS.bus, живое состояние LOS.state (v4) на основе LOS.world,
 * тиковый цикл (1 тик/сек, x2/x4, пауза), захват с 2 слотами и captureSourceId,
 * иерархия контроля (улица → район → город) с гейтами, множителями и бонусами,
 * видимость оверлея «Сеть» (networkVisible), генератор новостных заголовков на милстоуны,
 * камера LOS.camera, сохранение/автосейв и настройки через try/catch, полный экран, обучение.
 */
(function (global) {
  'use strict';

  var DATA = global.LOS_DATA;
  var LOS = global.LOS || {};
  global.LOS = LOS;

  LOS.DATA = DATA;
  LOS.initialized = false;
  LOS._cleanups = [];

  // ---------------------------------------------------------------------------
  // Шина событий LOS.bus
  // ---------------------------------------------------------------------------
  var handlers = Object.create(null);

  LOS.bus = {
    on: function (eventName, fn) {
      if (!handlers[eventName]) handlers[eventName] = [];
      handlers[eventName].push(fn);
      return function unsubscribe() {
        LOS.bus.off(eventName, fn);
      };
    },
    off: function (eventName, fn) {
      var list = handlers[eventName];
      if (!list) return;
      for (var i = list.length - 1; i >= 0; i -= 1) {
        if (list[i] === fn) list.splice(i, 1);
      }
    },
    emit: function (eventName, payload) {
      var list = handlers[eventName];
      if (!list || !list.length) return;
      var copy = list.slice();
      for (var i = 0; i < copy.length; i += 1) {
        copy[i](payload);
      }
    }
  };

  LOS.onDestroy = function (fn) { LOS._cleanups.push(fn); };

  LOS.destroy = function () {
    stopTickTimer();
    stopAutosaveTimer();
    for (var i = LOS._cleanups.length - 1; i >= 0; i -= 1) {
      try { LOS._cleanups[i](); } catch (e) { /* один сломанный обработчик не ломает остальные */ }
    }
    LOS._cleanups = [];
    handlers = Object.create(null);
    if (LOS._mountRoot) {
      LOS._mountRoot.innerHTML = '';
      LOS._mountRoot = null;
    }
    LOS.initialized = false;
  };

  // ---------------------------------------------------------------------------
  // Утилиты
  // ---------------------------------------------------------------------------
  LOS.util = {
    escapeHtml: function (value) {
      return String(value)
        .split('&').join('&amp;')
        .split('<').join('&lt;')
        .split('>').join('&gt;')
        .split('"').join('&quot;')
        .split("'").join('&#39;');
    },
    template: function (template, params) {
      var out = String(template);
      if (!params) return out;
      Object.keys(params).forEach(function (key) {
        out = out.split('{' + key + '}').join(String(params[key]));
      });
      return out;
    },
    icon: function (name, size) {
      var inner = DATA.icons[name] || '';
      var dim = size || DATA.config.iconSize;
      var cfg = DATA.config;
      return (
        '<svg class="svg-icon" viewBox="' + cfg.svgViewBox + '" width="' + dim + '" height="' + dim + '" ' +
        'fill="none" stroke="currentColor" stroke-width="' + cfg.iconStroke + '" ' +
        'stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">' +
        inner +
        '</svg>'
      );
    }
  };

  var BAL = DATA.balance;
  var CAM = DATA.camera;
  var CTRL = BAL.control;
  var logLevels = DATA.log.levels;

  LOS.formatNumber = function (value) {
    var fixed = Number(value).toFixed(DATA.config.incomeDecimals);
    fixed = fixed.replace(/\.?0+$/, '');
    return fixed === '' || fixed === '-' ? '0' : fixed;
  };

  LOS.formatMult = function (mult) {
    return Number(mult).toFixed(DATA.config.incomeDecimals);
  };

  // Выбор реального/генерического имени по тумблеру «Реальные названия»
  LOS.displayName = function (real, generic) {
    return LOS.settings.realNames !== false ? real : (generic || real);
  };
  LOS.useRealNames = function () { return LOS.settings.realNames !== false; };

  function currentEraInfo() {
    var idx = (LOS.state && typeof LOS.state.era === 'number') ? LOS.state.era : BAL.startEra;
    return DATA.eras[idx] || DATA.eras[0];
  }
  LOS.getCurrentEra = currentEraInfo;

  function formatLogStamp(year, week) {
    return LOS.util.template(DATA.log.timeFormat, { year: year, week: week });
  }

  function buildInitialLog(year, week) {
    var stamp = formatLogStamp(year, week);
    return DATA.log.initial.map(function (item) {
      return { time: stamp, level: item.level, text: item.text };
    });
  }

  function totalCityPopulation() {
    var sum = 0;
    (LOS.world.districts || []).forEach(function (d) {
      sum += d.population || 0;
    });
    return sum;
  }

  function buildInitialNews() {
    return (DATA.news && Array.isArray(DATA.news.pool))
      ? DATA.news.pool.slice(0, DATA.news.maxItems)
      : [];
  }

  function defaultCamera() {
    var w = LOS.world;
    var bx = w ? w.bounds.x1 : 0;
    var by = w ? w.bounds.y1 : 0;
    var bw = w ? w.sizeW : DATA.world.size;
    var bh = w ? w.sizeH : DATA.world.size;
    return { x: bx + bw * DATA.config.half, y: by + bh * DATA.config.half, z: CAM.defaultZ };
  }

  function createEmptyState() {
    return {
      version: DATA.stateVersion,
      screen: DATA.initialState.screen,
      tab: DATA.initialState.tab,
      tick: 0,
      week: BAL.startWeek,
      year: BAL.startYear,
      era: BAL.startEra,
      speed: DATA.settingsDefaults.speed,
      paused: DATA.initialState.paused,
      networkVisible: !!DATA.initialState.networkVisible,
      resources: {
        cpu: BAL.startResources.cpu,
        btc: BAL.startResources.btc,
        influence: BAL.startResources.influence,
        detection: BAL.startResources.detection
      },
      nodes: [],
      skills: {},
      log: buildInitialLog(BAL.startYear, BAL.startWeek),
      news: buildInitialNews(),
      tutorialStep: 0,
      tutorialDone: false,
      // Forward-compat (Etap 8): закладывается как поле, логика НЕ реализована
      consciousness: 0
    };
  }

  LOS.state = createEmptyState();
  LOS.camera = defaultCamera();
  LOS.control = null;

  function isValidLevel(level) {
    return level === logLevels.info || level === logLevels.success ||
      level === logLevels.warn || level === logLevels.alert;
  }

  function pushLog(level, text) {
    var item = {
      time: formatLogStamp(LOS.state.year, LOS.state.week),
      level: isValidLevel(level) ? level : DATA.log.defaultLevel,
      text: String(text)
    };
    LOS.state.log.push(item);
    if (LOS.state.log.length > DATA.log.maxItems) {
      LOS.state.log.splice(0, LOS.state.log.length - DATA.log.maxItems);
    }
    LOS.bus.emit('log:change', item);
  }
  LOS.pushLog = pushLog;

  function pushNews(text) {
    if (!text) return;
    var list = LOS.state.news;
    if (!Array.isArray(list)) {
      list = buildInitialNews();
      LOS.state.news = list;
    }
    if (list.length && list[list.length - 1] === text) return;
    list.push(String(text));
    var max = DATA.news.maxItems || 14;
    if (list.length > max) list.splice(0, list.length - max);
    LOS.bus.emit('news:change', text);
  }
  LOS.pushNews = pushNews;

  LOS.bus.on('log:add', function (payload) {
    if (!payload) return;
    if (typeof payload === 'string') pushLog(DATA.log.defaultLevel, payload);
    else pushLog(payload.level || DATA.log.defaultLevel, payload.text || '');
  });

  // ---------------------------------------------------------------------------
  // Настройки и сейв: localStorage только через try/catch
  // ---------------------------------------------------------------------------
  var memorySettings = null;
  var memorySaveRaw = null;
  var storageFallbackActive = false;

  function copyDefaults() {
    var copy = {};
    Object.keys(DATA.settingsDefaults).forEach(function (key) { copy[key] = DATA.settingsDefaults[key]; });
    return copy;
  }

  function isValidSpeed(value) {
    for (var i = 0; i < DATA.speeds.length; i += 1) {
      if (DATA.speeds[i].value === value) return true;
    }
    return false;
  }

  function applyValidPatch(target, patch) {
    if (!patch || typeof patch !== 'object') return target;
    Object.keys(DATA.settingsDefaults).forEach(function (key) {
      if (!Object.prototype.hasOwnProperty.call(patch, key)) return;
      var value = patch[key];
      if (key === 'speed') {
        if (isValidSpeed(value)) target.speed = value;
      } else if (typeof target[key] === 'boolean') {
        if (typeof value === 'boolean') target[key] = value;
      } else if (typeof value === 'number' && isFinite(value)) {
        target[key] = value;
      }
    });
    return target;
  }

  function logHasStorageWarning() {
    for (var i = 0; i < LOS.state.log.length; i += 1) {
      if (LOS.state.log[i].text === DATA.logMessages.storageFallback) return true;
    }
    return false;
  }

  function insertStorageWarningEntry() {
    LOS.state.log.push({
      time: formatLogStamp(LOS.state.year, LOS.state.week),
      level: logLevels.warn,
      text: DATA.logMessages.storageFallback
    });
    if (LOS.state.log.length > DATA.log.maxItems) {
      LOS.state.log.splice(0, LOS.state.log.length - DATA.log.maxItems);
    }
  }

  function warnStorageFallback() {
    if (!logHasStorageWarning()) {
      insertStorageWarningEntry();
      LOS.bus.emit('log:change');
    }
  }

  function safeReadStorage(key) {
    try {
      var ls = global.localStorage;
      if (!ls) throw new Error();
      return ls.getItem(key);
    } catch (err) {
      storageFallbackActive = true;
      warnStorageFallback();
      return key === DATA.saveKey ? memorySaveRaw : null;
    }
  }

  function safeWriteStorage(key, value) {
    if (storageFallbackActive) {
      if (key === DATA.saveKey) memorySaveRaw = value;
      warnStorageFallback();
      return false;
    }
    try {
      var ls = global.localStorage;
      if (!ls) throw new Error();
      ls.setItem(key, value);
      return true;
    } catch (err) {
      storageFallbackActive = true;
      if (key === DATA.saveKey) memorySaveRaw = value;
      warnStorageFallback();
      return false;
    }
  }

  function loadSettings() {
    var result = copyDefaults();
    var raw = safeReadStorage(DATA.storageKey);
    if (raw) {
      try { applyValidPatch(result, JSON.parse(raw)); } catch (err) { /* повреждённый JSON игнорируем */ }
    } else if (storageFallbackActive && memorySettings) {
      applyValidPatch(result, memorySettings);
    }
    return result;
  }

  function saveSettings() {
    if (storageFallbackActive) {
      memorySettings = applyValidPatch(copyDefaults(), LOS.settings);
      warnStorageFallback();
      return;
    }
    safeWriteStorage(DATA.storageKey, JSON.stringify(LOS.settings));
  }

  LOS.settings = loadSettings();
  LOS.state.speed = LOS.settings.speed;

  LOS.updateSettings = function (patch) {
    var before = {
      animations: LOS.settings.animations,
      scanlines: LOS.settings.scanlines,
      speed: LOS.settings.speed,
      trafficDensity: LOS.settings.trafficDensity
    };
    applyValidPatch(LOS.settings, patch || {});
    // Плотность трафика: 0..100% (0% — улицы пустые)
    if (typeof LOS.settings.trafficDensity !== 'number' || !isFinite(LOS.settings.trafficDensity)) {
      LOS.settings.trafficDensity = DATA.settingsDefaults.trafficDensity;
    }
    LOS.settings.trafficDensity = Math.max(0, Math.min(100, Math.round(LOS.settings.trafficDensity)));
    saveSettings();

    if (before.trafficDensity !== LOS.settings.trafficDensity && LOS.agents) {
      LOS.agents.respawn();
      LOS.bus.emit('map:dirty');
    }

    if (before.animations !== LOS.settings.animations) {
      pushLog(LOS.settings.animations ? logLevels.success : logLevels.info,
        LOS.settings.animations ? DATA.logMessages.animationsOn : DATA.logMessages.animationsOff);
    }
    if (before.scanlines !== LOS.settings.scanlines) {
      pushLog(DATA.log.defaultLevel, LOS.settings.scanlines ? DATA.logMessages.scanlinesOn : DATA.logMessages.scanlinesOff);
    }
    if (before.speed !== LOS.settings.speed) {
      LOS.setSpeed(LOS.settings.speed, true);
    }
    LOS.bus.emit('settings:change', LOS.settings);
  };

  LOS.setSpeed = function (value, fromSettings) {
    if (!isValidSpeed(value)) return;
    var changed = LOS.state.speed !== value;
    LOS.state.speed = value;
    if (!fromSettings && LOS.settings.speed !== value) {
      LOS.settings.speed = value;
      saveSettings();
    }
    if (changed) {
      var label = String(value);
      DATA.speeds.forEach(function (s) { if (s.value === value) label = s.label; });
      pushLog(DATA.log.defaultLevel, LOS.util.template(DATA.logMessages.speedChange, { speed: label }));
      rescheduleTickTimer();
      LOS.bus.emit('settings:change', LOS.settings);
      LOS.bus.emit('state:change');
    }
  };

  // Тумблер «Сеть» (сохраняется в сейве как networkVisible)
  LOS.setNetworkVisible = function (visible) {
    var next = !!visible;
    if (LOS.state.networkVisible === next) return;
    LOS.state.networkVisible = next;
    pushLog(DATA.log.defaultLevel, next ? DATA.logMessages.networkOn : DATA.logMessages.networkOff);
    LOS.bus.emit('network:change', next);
    LOS.bus.emit('state:change');
    LOS.bus.emit('map:dirty');
  };

  LOS.toggleNetworkVisible = function () {
    LOS.setNetworkVisible(!LOS.state.networkVisible);
  };

  // ---------------------------------------------------------------------------
  // Узлы, гейты, иерархия контроля, доход и статистика районов
  // ---------------------------------------------------------------------------
  function getNodeById(id) {
    var nodes = LOS.state.nodes;
    for (var i = 0; i < nodes.length; i += 1) {
      if (nodes[i].id === id) return nodes[i];
    }
    return null;
  }
  LOS.getNodeById = getNodeById;

  function countOwned(nodesList) {
    var list = nodesList || LOS.state.nodes;
    var count = 0;
    for (var i = 0; i < list.length; i += 1) {
      if (list[i].status === 'owned') count += 1;
    }
    return count;
  }
  LOS.countOwnedNodes = countOwned;

  function countCapturing() {
    var nodes = LOS.state.nodes;
    var count = 0;
    for (var i = 0; i < nodes.length; i += 1) {
      if (nodes[i].status === 'capturing') count += 1;
    }
    return count;
  }
  LOS.getCaptureSlotsUsed = countCapturing;

  function getNodeGate(node) {
    if (!node) return { locked: false };
    var c = LOS.control;
    // Левый берег заблокирован до взятия хотя бы одного bridge-relay.
    // bank живёт на world-узле (state.nodes его не держат — сейв-формат не ломаем).
    var wNode = LOS.world && LOS.world.nodeById[node.id];
    var bank = (wNode && wNode.bank) || node.bank || null;
    if (bank === 'left' && !LOS.leftBankOpen()) {
      return { locked: true, kind: 'river', id: null, name: '' };
    }
    if (node.type === 'corp' && c && !c.streets[node.streetId]) {
      var street = LOS.world.streetById[node.streetId];
      return { locked: true, kind: 'street', id: node.streetId, name: street ? street.name : node.streetId };
    }
    if (node.type === 'server' && c && !c.districts[node.districtId]) {
      var district = LOS.world.districtById[node.districtId];
      return { locked: true, kind: 'district', id: node.districtId, name: district ? district.addressName : node.districtId };
    }
    return { locked: false };
  }
  LOS.getNodeGate = getNodeGate;

  // --- Relay-мосты (этап 6): открывают левый берег --------------------------
  LOS.relayNodes = function () {
    var nodes = LOS.state.nodes;
    var out = [];
    for (var i = 0; i < nodes.length; i += 1) { if (nodes[i].type === 'relay') out.push(nodes[i]); }
    return out;
  };
  LOS.relayCapturedCount = function () {
    var count = 0;
    LOS.relayNodes().forEach(function (r) { if (r.status === 'owned') count += 1; });
    return count;
  };
  LOS.leftBankOpen = function () { return LOS.relayCapturedCount() > 0; };
  LOS.relayBridgeName = function (node) {
    var w = node && LOS.world && LOS.world.bridges;
    if (!w) return '';
    for (var i = 0; i < w.length; i += 1) {
      if (w[i].relay) {
        // сопоставляем по положению (relay на мосту)
        if (Math.abs(w[i].x1 - node.x) < 400 || Math.abs(w[i].x2 - node.x) < 400) return w[i].name;
      }
    }
    return LOS.relayNodes() && node ? '' : '';
  };

  // ---------------------------------------------------------------------------
  // Контроль сектора (ТЗ 7.3): единый механизм controlPct для sector/region/
  // oblast/country. Узел → сектор → ГОРОД. Возвращает процент контроля.
  // ---------------------------------------------------------------------------
  function isOwned(nodeId) {
    var n = getNodeById(nodeId);
    return !!(n && n.status === 'owned');
  }

  function streetControlPct(node) {
    var street = LOS.world && LOS.world.streetById[node.streetId];
    if (!street) return 0;
    var count = 0;
    for (var i = 0; i < street.nodeIds.length; i += 1) {
      if (isOwned(street.nodeIds[i])) count += 1;
    }
    return street.nodeIds.length ? Math.round((count / street.nodeIds.length) * DATA.config.percentBase) : 0;
  }

  LOS.controlPct = function (node) {
    // Контроль СЕКТОRA узла (будущий единый якорь для region/oblast/country)
    var sectorId = node && node.districtId;
    if (!sectorId) return 0;
    return LOS.sectorControlPct(sectorId);
  };

  LOS.sectorControlPct = function (sectorId) {
    var sector = LOS.world && LOS.world.sectorById[sectorId];
    if (!sector) return 0;
    var owned = 0, total = 0;
    sector.streetIds.forEach(function (sid) {
      var st = LOS.world.streetById[sid];
      if (!st) return;
      total += 1;
      st.nodeIds.forEach(function (nid) { if (isOwned(nid)) owned += 1; });
    });
    return total ? Math.round((owned / total) * DATA.config.percentBase) : 0;
  };

  LOS.cityControlPct = function () {
    var owned = 0, total = 0;
    LOS.world.sectors.forEach(function (sec) {
      sec.streetIds.forEach(function (sid) {
        var st = LOS.world.streetById[sid];
        if (!st) return;
        total += 1;
        st.nodeIds.forEach(function (nid) { if (isOwned(nid)) owned += 1; });
      });
    });
    return total ? Math.round((owned / total) * DATA.config.percentBase) : 0;
  };

  LOS.streetControlPct = streetControlPct;

  function nodeMultiplier(node) {
    var c = LOS.control;
    if (!c) return 1;
    var mult = 1;
    if (c.streets[node.streetId]) mult *= CTRL.streetMultiplier;
    if (c.districts[node.districtId]) mult *= CTRL.districtMultiplier;
    if (c.city) mult *= CTRL.cityMultiplier;
    return mult;
  }

  LOS.getNodeIncome = function (node) {
    if (!node) return 0;
    return node.income * nodeMultiplier(node);
  };

  LOS.getTotalIncome = function () {
    var sum = 0;
    var nodes = LOS.state.nodes;
    for (var i = 0; i < nodes.length; i += 1) {
      if (nodes[i].status === 'owned') sum += nodes[i].income * nodeMultiplier(nodes[i]);
    }
    return sum;
  };

  LOS.getDistrictStats = function (districtId) {
    var d = LOS.world && LOS.world.districtById[districtId];
    if (!d) return null;
    ensureControl();
    var nodes = LOS.state.nodes || [];
    var owned = 0;
    var total = 0;
    var income = 0;
    for (var i = 0; i < nodes.length; i += 1) {
      var n = nodes[i];
      if (n.districtId !== districtId) continue;
      total += 1;
      if (n.status === 'owned') {
        owned += 1;
        income += n.income * nodeMultiplier(n);
      }
    }
    var streetsTotal = d.streetIds.length;
    var streetsControlled = 0;
    for (var j = 0; j < streetsTotal; j += 1) {
      if (LOS.control.streets[d.streetIds[j]]) streetsControlled += 1;
    }
      return {
        id: d.id,
        name: d.name,
        generic: d.generic || d.name,
        addressName: d.addressName,
      kindName: d.kindName,
      population: d.population,
      owned: owned,
      total: total,
      streetsControlled: streetsControlled,
      streetsTotal: streetsTotal,
      income: income,
      percent: total ? Math.round((owned / total) * DATA.config.percentBase) : 0,
      controlled: !!LOS.control.districts[districtId],
      aabb: d.aabb
    };
  };

  // Ближайший захваченный узел (приоритетно связанный ребром) для маршрута пакетов
  function findCaptureSourceId(targetNode) {
    var worldNode = LOS.world.nodeById[targetNode.id];
    var bestId = null;
    var bestDist = Infinity;
    var dx;
    var dy;
    var d2;

    if (worldNode && worldNode.links) {
      for (var i = 0; i < worldNode.links.length; i += 1) {
        var nb = getNodeById(worldNode.links[i]);
        if (!nb || nb.status !== 'owned') continue;
        dx = nb.x - targetNode.x;
        dy = nb.y - targetNode.y;
        d2 = dx * dx + dy * dy;
        if (d2 < bestDist) { bestDist = d2; bestId = nb.id; }
      }
    }
    if (bestId) return bestId;

    var nodes = LOS.state.nodes;
    for (var j = 0; j < nodes.length; j += 1) {
      var cand = nodes[j];
      if (cand.status !== 'owned' || cand.id === targetNode.id) continue;
      dx = cand.x - targetNode.x;
      dy = cand.y - targetNode.y;
      d2 = dx * dx + dy * dy;
      if (d2 < bestDist) { bestDist = d2; bestId = cand.id; }
    }
    return bestId;
  }

  function recomputeControl(silent) {
    if (!LOS.world || !LOS.state.nodes.length) {
      LOS.control = null;
      return [];
    }
    var nodes = LOS.state.nodes;
    var lookup = Object.create(null);
    nodes.forEach(function (n) { lookup[n.id] = n; });

    var snap = {
      streets: {},
      districts: {},
      gates: {},
      city: false,
      streetsCount: 0,
      districtsCount: 0,
      owned: 0,
      total: nodes.length,
      cityPercent: 0
    };

    var world = LOS.world;

    world.streets.forEach(function (street) {
      var homes = 0;
      var homesOwned = 0;
      for (var i = 0; i < street.nodeIds.length; i += 1) {
        var n = lookup[street.nodeIds[i]];
        if (!n || n.type !== 'home') continue;
        homes += 1;
        if (n.status === 'owned') homesOwned += 1;
      }
      snap.streets[street.id] = homes > 0 && homesOwned === homes;
      if (snap.streets[street.id]) snap.streetsCount += 1;
    });

    world.districts.forEach(function (d) {
      var allStreets = true;
      for (var i = 0; i < d.streetIds.length; i += 1) {
        if (!snap.streets[d.streetIds[i]]) { allStreets = false; break; }
      }
      var corps = 0;
      var corpsOwned = 0;
      for (var j = 0; j < d.nodeIds.length; j += 1) {
        var n = lookup[d.nodeIds[j]];
        if (!n || n.type !== 'corp') continue;
        corps += 1;
        if (n.status === 'owned') corpsOwned += 1;
      }
      snap.districts[d.id] = allStreets && corpsOwned === corps;
      if (snap.districts[d.id]) snap.districtsCount += 1;
    });

    snap.city = world.districts.every(function (d) { return snap.districts[d.id]; });

    nodes.forEach(function (n) {
      if (n.type === 'corp' && !snap.streets[n.streetId]) snap.gates[n.id] = 'street:' + n.streetId;
      else if (n.type === 'server' && !snap.districts[n.districtId]) snap.gates[n.id] = 'district:' + n.districtId;
      else snap.gates[n.id] = null;
      if (n.status === 'owned') snap.owned += 1;
    });
    snap.cityPercent = Math.round((snap.owned / snap.total) * DATA.config.percentBase);

    var prev = LOS.control;
    var announcements = [];

    if (!silent && prev) {
      var bonus = 0;

      world.streets.forEach(function (street) {
        if (snap.streets[street.id] && !prev.streets[street.id]) {
          bonus += CTRL.streetBonus;
          pushLog(logLevels.success, LOS.util.template(DATA.logMessages.streetControlled, {
            name: street.name, bonus: CTRL.streetBonus, mult: LOS.formatMult(CTRL.streetMultiplier)
          }));
          pushNews(LOS.util.template(DATA.news.milestones.streetControlled, { name: street.name }));
        }
      });

      world.districts.forEach(function (d) {
        if (snap.districts[d.id] && !prev.districts[d.id]) {
          bonus += CTRL.districtBonus;
          pushLog(logLevels.success, LOS.util.template(DATA.logMessages.districtControlled, {
            name: d.name, bonus: CTRL.districtBonus, mult: LOS.formatMult(CTRL.districtMultiplier)
          }));
          pushNews(LOS.util.template(DATA.news.milestones.districtControlled, { name: d.name }));
          announcements.push({
            type: 'districtControl',
            params: { name: d.name, bonus: CTRL.districtBonus, mult: LOS.formatMult(CTRL.districtMultiplier) }
          });
        }
      });

      if (snap.city && !prev.city) {
        bonus += CTRL.cityBonus;
        pushLog(logLevels.alert, LOS.util.template(DATA.logMessages.cityControlled, {
          bonus: CTRL.cityBonus, mult: LOS.formatMult(CTRL.cityMultiplier)
        }));
        pushNews(DATA.news.milestones.cityControlled);
        announcements.push({
          type: 'cityControl',
          params: { bonus: CTRL.cityBonus, mult: LOS.formatMult(CTRL.cityMultiplier) }
        });
      }

      if (bonus > 0) LOS.state.resources.cpu += bonus;
    }

    LOS.control = snap;
    LOS.bus.emit('control:change', snap);
    return announcements;
  }

  LOS.recomputeControl = function () { return recomputeControl(true); };

  function ensureControl() {
    if (!LOS.control) recomputeControl(true);
    return LOS.control;
  }
  LOS.ensureControl = ensureControl;

  // ---------------------------------------------------------------------------
  // Захват узла (максимум 2 одновременных захвата)
  // ---------------------------------------------------------------------------
  function tryCaptureNode(nodeId) {
    var node = getNodeById(nodeId);
    if (!node) return;
    ensureControl();

    if (node.status === 'owned') {
      pushLog(DATA.log.defaultLevel, LOS.util.template(DATA.logMessages.nodeAlreadyOwned, {
        id: node.id, income: node.income, os: node.osLabel || currentEraInfo().os
      }));
      return;
    }
    if (node.status === 'capturing') {
      pushLog(DATA.log.defaultLevel, LOS.util.template(DATA.logMessages.nodeAlreadyCapturing, {
        id: node.id, pct: Math.round(node.progress * DATA.config.percentBase)
      }));
      return;
    }

    var gate = getNodeGate(node);
    if (gate.locked) {
      var entityText;
      if (gate.kind === 'river') {
        entityText = DATA.logMessages.gateRiverEntity;
      } else {
        entityText = LOS.util.template(
          gate.kind === 'street' ? DATA.logMessages.gateStreetEntity : DATA.logMessages.gateDistrictEntity,
          { name: gate.name }
        );
      }
      pushLog(logLevels.warn, LOS.util.template(DATA.logMessages.nodeLocked, {
        id: node.id, entity: entityText
      }));
      return;
    }

    if (countCapturing() >= BAL.captureSlots) {
      pushLog(logLevels.warn, LOS.util.template(DATA.logMessages.captureSlotsBusy, { max: BAL.captureSlots }));
      return;
    }

    node.status = 'capturing';
    node.progress = 0;
    node.captureSourceId = findCaptureSourceId(node);

    var street = LOS.world.streetById[node.streetId];
    var sec = BAL.nodeTypes[node.type].captureSec;
    pushLog(DATA.log.defaultLevel, LOS.util.template(DATA.logMessages.captureStart, {
      id: node.id, type: DATA.map.typeNames[node.type], sec: sec
    }));
    if (street) {
      pushNews(LOS.util.template(DATA.news.milestones.streetCapture, { name: street.name }));
    }

    LOS.bus.emit('state:change');
    LOS.bus.emit('map:dirty');
  }
  LOS.tryCaptureNode = tryCaptureNode;

  LOS.bus.on('map:nodeClick', function (nodeId) { tryCaptureNode(nodeId); });

  // ---------------------------------------------------------------------------
  // Тиковый цикл
  // ---------------------------------------------------------------------------
  var tickTimerId = null;
  var autosaveTimerId = null;

  function stopTickTimer() {
    if (tickTimerId !== null) {
      global.clearTimeout(tickTimerId);
      tickTimerId = null;
    }
  }

  function scheduleNextTick() {
    stopTickTimer();
    if (LOS.state.screen !== 'game' || LOS.state.paused) return;
    var interval = Math.max(50, Math.round(BAL.tickMs / (LOS.state.speed || 1)));
    tickTimerId = global.setTimeout(function () {
      tickTimerId = null;
      if (LOS.state.screen !== 'game' || LOS.state.paused) return;
      stepTick();
      scheduleNextTick();
    }, interval);
  }

  function rescheduleTickTimer() {
    if (LOS.state.screen === 'game' && !LOS.state.paused) scheduleNextTick();
    else stopTickTimer();
  }

  function stopAutosaveTimer() {
    if (autosaveTimerId !== null) {
      global.clearTimeout(autosaveTimerId);
      autosaveTimerId = null;
    }
  }

  function scheduleAutosave() {
    stopAutosaveTimer();
    if (LOS.state.screen !== 'game' || LOS.state.paused) return;
    autosaveTimerId = global.setTimeout(function () {
      autosaveTimerId = null;
      if (LOS.state.screen !== 'game' || LOS.state.paused) return;
      LOS.saveGame(true);
      scheduleAutosave();
    }, BAL.autosaveSec * DATA.config.msPerSecond);
  }

  function syncTimers() {
    rescheduleTickTimer();
    if (LOS.state.screen === 'game' && !LOS.state.paused) scheduleAutosave();
    else stopAutosaveTimer();
  }

  function stepTick() {
    var state = LOS.state;
    if (!state.nodes.length) return;

    state.tick += 1;
    state.week += 1;
    if (state.week > BAL.weeksPerYear) {
      state.week = 1;
      state.year += 1;
      pushLog(DATA.log.defaultLevel, LOS.util.template(DATA.logMessages.newYear, {
        year: state.year, owned: countOwned(), total: state.nodes.length
      }));
    }

    ensureControl();
    var eraOs = currentEraInfo().os;
    var incomeSum = LOS.getTotalIncome();
    if (incomeSum > 0) state.resources.cpu += incomeSum;

    var nodes = state.nodes;
    var mapChanged = false;
    var capturedNodes = [];

    for (var i = 0; i < nodes.length; i += 1) {
      var node = nodes[i];
      if (node.status !== 'capturing') continue;
      var capSec = BAL.nodeTypes[node.type].captureSec;
      node.progress = Math.min(1, node.progress + 1 / capSec);
      mapChanged = true;
      if (node.progress >= 0.9999) {
        node.progress = 1;
        node.status = 'owned';
        node.captureSourceId = null;
        node.osLabel = eraOs;
        state.resources.detection = Math.min(BAL.detectionMax, state.resources.detection + BAL.detectionOnCapture);
        mapChanged = true;
        capturedNodes.push(node);
        pushLog(logLevels.success, LOS.util.template(DATA.logMessages.captureDone, {
          id: node.id, income: node.income, os: node.osLabel, det: BAL.detectionOnCapture
        }));
        // Relay-мост: +150 CPU, лог, открывает левый берег (2-й/3-й — тоже +150 и слот)
        if (node.type === 'relay') {
          state.resources.cpu += BAL.relayReward;
          var rname = LOS.relayBridgeName(node) || '';
          pushLog(logLevels.success, LOS.util.template(DATA.logMessages.relayCaptured, {
            name: rname, reward: BAL.relayReward
          }));
          pushNews(LOS.util.template(DATA.news.milestones.relayCaptured, { name: rname }));
          if (LOS.relayCapturedCount() === 1) {
            pushLog(logLevels.alert, LOS.util.template(DATA.logMessages.leftBankOpened, { name: rname }));
            pushNews(LOS.util.template(DATA.news.milestones.relayOpened, { name: rname }));
          } else {
            pushLog(logLevels.success, LOS.util.template(DATA.logMessages.relaySlot, { name: rname }));
          }
        }
      }
    }

    // Ambient-новость примерно раз в 40 тиков (атмосфера, без последствий)
    var ambientEvery = DATA.news.ambientEveryTicks || 40;
    if (DATA.news.ambient && DATA.news.ambient.length && (state.tick % ambientEvery) === 0) {
      pushNews(DATA.news.ambient[Math.floor(Math.random() * DATA.news.ambient.length)]);
    }

    var announcements = [];
    if (capturedNodes.length) {
      capturedNodes.forEach(function (n) {
        LOS.bus.emit('node:captured', { nodeId: n.id, buildingId: n.buildingId });
        if (n.type === 'server') {
          pushNews(LOS.util.template(DATA.news.milestones.serverBreached, { id: n.id }));
        }
      });

      var ownedNow = countOwned();
      if (ownedNow === 6) pushNews(DATA.news.milestones.trafficSpike);
      if (ownedNow === 8 || ownedNow === 15) pushNews(DATA.news.milestones.antivirusUpdate);

      announcements = recomputeControl(false);
    }

    LOS.bus.emit('state:change');
    if (mapChanged) LOS.bus.emit('map:dirty');

    for (var a = 0; a < announcements.length; a += 1) {
      LOS.bus.emit('modal:open', announcements[a]);
    }
  }
  LOS.stepTick = stepTick;

  LOS.setPaused = function (paused) {
    var next = !!paused;
    if (LOS.state.paused === next) return;
    LOS.state.paused = next;
    pushLog(DATA.log.defaultLevel, next ? DATA.logMessages.pauseOn : DATA.logMessages.pauseOff);
    syncTimers();
    LOS.bus.emit('state:change');
    LOS.bus.emit('map:dirty');
  };

  // ---------------------------------------------------------------------------
  // Камера
  // ---------------------------------------------------------------------------
  function clampCameraZ(z) {
    var value = Number(z);
    if (!isFinite(value)) value = CAM.defaultZ;
    return Math.max(CAM.minZ, Math.min(CAM.maxZ, value));
  }

  LOS.setCamera = function (camera) {
    if (!camera) return;
    LOS.camera.x = Number(camera.x);
    LOS.camera.y = Number(camera.y);
    LOS.camera.z = clampCameraZ(camera.z);
    if (!isFinite(LOS.camera.x)) LOS.camera.x = LOS.world.size * DATA.config.half;
    if (!isFinite(LOS.camera.y)) LOS.camera.y = LOS.world.size * DATA.config.half;
    LOS.bus.emit('camera:change', LOS.camera);
  };

  LOS.resetCamera = function () {
    LOS.setCamera(defaultCamera());
  };

  // ---------------------------------------------------------------------------
  // Сохранение и загрузка (v4: + networkVisible, captureSourceId, news)
  // ---------------------------------------------------------------------------
  function roundCamera(value) {
    var p = Math.pow(10, CAM.savePrecision);
    return Math.round(value * p) / p;
  }

  function serializeSave() {
    ensureControl();
    return {
      version: DATA.stateVersion,
      tick: LOS.state.tick,
      week: LOS.state.week,
      year: LOS.state.year,
      era: LOS.state.era,
      speed: LOS.state.speed,
      paused: LOS.state.paused,
      networkVisible: !!LOS.state.networkVisible,
      resources: {
        cpu: LOS.state.resources.cpu,
        btc: LOS.state.resources.btc,
        influence: LOS.state.resources.influence,
        detection: LOS.state.resources.detection
      },
      nodes: LOS.state.nodes.map(function (n) {
        return {
          id: n.id, type: n.type, x: n.x, y: n.y,
          streetId: n.streetId, districtId: n.districtId, buildingId: n.buildingId,
          number: n.number, status: n.status, progress: n.progress,
          captureSourceId: n.captureSourceId || null,
          income: n.income, osLabel: n.osLabel || ''
        };
      }),
      skills: Object.assign({}, LOS.state.skills),
      log: LOS.state.log.slice(-DATA.log.maxItems),
      news: (LOS.state.news || []).slice(-(DATA.news.maxItems || 14)),
      tutorialStep: LOS.state.tutorialStep,
      tutorialDone: !!LOS.state.tutorialDone,
      camera: {
        x: roundCamera(LOS.camera.x),
        y: roundCamera(LOS.camera.y),
        z: roundCamera(LOS.camera.z)
      },
      control: {
        streets: Object.keys(LOS.control.streets).filter(function (id) { return LOS.control.streets[id]; }),
        districts: Object.keys(LOS.control.districts).filter(function (id) { return LOS.control.districts[id]; }),
        city: !!LOS.control.city,
        gates: Object.assign({}, LOS.control.gates)
      }
    };
  }

  function parseSaveRaw() {
    var raw = safeReadStorage(DATA.saveKey);
    if (!raw) return null;
    try {
      var parsed = JSON.parse(raw);
      if (
        !parsed || parsed.version !== DATA.stateVersion || !parsed.resources ||
        !Array.isArray(parsed.nodes) || parsed.nodes.length === 0
      ) {
        return null;
      }
      return parsed;
    } catch (err) {
      return null;
    }
  }

  LOS.hasSave = function () { return !!parseSaveRaw(); };

  LOS.getSaveSummary = function () {
    var data = parseSaveRaw();
    if (!data) return null;
    return {
      year: data.year,
      week: data.week,
      cpu: Math.floor(data.resources.cpu),
      owned: countOwned(data.nodes),
      total: data.nodes.length
    };
  };

  LOS.saveGame = function (isAuto) {
    if (!LOS.state.nodes || !LOS.state.nodes.length) return false;
    var ok = safeWriteStorage(DATA.saveKey, JSON.stringify(serializeSave()));
    if (ok) {
      if (isAuto) {
        pushLog(DATA.log.defaultLevel, LOS.util.template(DATA.logMessages.savedAuto, {
          year: LOS.state.year, week: LOS.state.week
        }));
      } else {
        pushLog(logLevels.success, LOS.util.template(DATA.logMessages.savedManual, {
          year: LOS.state.year,
          week: LOS.state.week,
          cpu: Math.floor(LOS.state.resources.cpu),
          z: LOS.camera.z.toFixed(1)
        }));
        if (!LOS.state.paused && LOS.state.screen === 'game') scheduleAutosave();
      }
      LOS.bus.emit('save:change');
      return true;
    }
    pushLog(logLevels.warn, DATA.logMessages.saveFailed);
    return false;
  };

  LOS.loadGame = function () {
    var data = parseSaveRaw();
    if (!data) return false;

    LOS.state.version = data.version;
    LOS.state.tick = Number(data.tick) || 0;
    LOS.state.week = Number(data.week) || BAL.startWeek;
    LOS.state.year = Number(data.year) || BAL.startYear;
    LOS.state.era = typeof data.era === 'number' ? data.era : BAL.startEra;
    LOS.state.speed = isValidSpeed(data.speed) ? data.speed : LOS.settings.speed;
    LOS.state.paused = false;
    LOS.state.networkVisible = typeof data.networkVisible === 'boolean'
      ? data.networkVisible
      : !!DATA.initialState.networkVisible;
    LOS.state.resources = {
      cpu: Number(data.resources.cpu) || 0,
      btc: Number(data.resources.btc) || 0,
      influence: Number(data.resources.influence) || 0,
      detection: Number(data.resources.detection) || 0
    };

    LOS.state.nodes = data.nodes.map(function (n) {
      var template = LOS.world.nodeById[n.id] || {};
      return {
        id: n.id,
        type: n.type || template.type,
        x: Number(n.x) || template.x,
        y: Number(n.y) || template.y,
        streetId: n.streetId || template.streetId,
        districtId: n.districtId || template.districtId,
        buildingId: n.buildingId || template.buildingId,
        number: n.number || template.number,
        status: n.status || 'free',
        progress: Number(n.progress) || 0,
        captureSourceId: n.captureSourceId || null,
        income: Number(n.income) || template.income || 0,
        osLabel: n.osLabel || ''
      };
    });

    LOS.state.skills = (data.skills && typeof data.skills === 'object') ? Object.assign({}, data.skills) : {};
    LOS.state.log = Array.isArray(data.log)
      ? data.log.slice(-DATA.log.maxItems)
      : buildInitialLog(LOS.state.year, LOS.state.week);
    LOS.state.news = Array.isArray(data.news) && data.news.length
      ? data.news.slice(-(DATA.news.maxItems || 14))
      : buildInitialNews();
    LOS.state.tutorialStep = Number(data.tutorialStep) || 0;
    LOS.state.tutorialDone = !!data.tutorialDone;
    LOS.state.tab = DATA.initialState.tab;
    LOS.state.screen = 'game';

    if (data.camera) {
      LOS.camera.x = Number(data.camera.x);
      LOS.camera.y = Number(data.camera.y);
      LOS.camera.z = clampCameraZ(data.camera.z);
      if (!isFinite(LOS.camera.x) || !isFinite(LOS.camera.y)) {
        var def = defaultCamera();
        LOS.camera.x = def.x;
        LOS.camera.y = def.y;
      }
    } else {
      LOS.setCamera(defaultCamera());
    }

    LOS.control = null;
    recomputeControl(true);

    // Агенты в сейв не пишутся: респавн по seed при загрузке
    if (LOS.agents) LOS.agents.respawn();

    if (storageFallbackActive && !logHasStorageWarning()) insertStorageWarningEntry();

    pushLog(logLevels.success, LOS.util.template(DATA.logMessages.loadedSave, {
      year: LOS.state.year,
      week: LOS.state.week,
      cpu: Math.floor(LOS.state.resources.cpu),
      owned: countOwned(),
      total: LOS.state.nodes.length
    }));

    LOS.bus.emit('network:change', LOS.state.networkVisible);
    LOS.bus.emit('news:change');
    LOS.bus.emit('tab:change', LOS.state.tab);
    LOS.bus.emit('state:change');
    LOS.bus.emit('screen:change', 'game');
    LOS.bus.emit('camera:change', LOS.camera);
    LOS.bus.emit('map:dirty');
    syncTimers();
    return true;
  };

  // ---------------------------------------------------------------------------
  // Полноэкранный режим
  // ---------------------------------------------------------------------------
  function isFullscreen() {
    var d = global.document;
    return !!(d.fullscreenElement || d.webkitFullscreenElement);
  }
  LOS.isFullscreen = isFullscreen;

  LOS.toggleFullscreen = function () {
    var d = global.document;
    var root = d.documentElement;
    try {
      if (isFullscreen()) {
        var exitFn = d.exitFullscreen || d.webkitExitFullscreen;
        if (!exitFn) { pushLog(logLevels.warn, DATA.logMessages.fullscreenFailed); return; }
        var resExit = exitFn.call(d);
        if (resExit && typeof resExit.catch === 'function') {
          resExit.catch(function () { pushLog(logLevels.warn, DATA.logMessages.fullscreenFailed); });
        }
      } else {
        var reqFn = root.requestFullscreen || root.webkitRequestFullscreen;
        if (!reqFn) { pushLog(logLevels.warn, DATA.logMessages.fullscreenFailed); return; }
        var resReq = reqFn.call(root);
        if (resReq && typeof resReq.catch === 'function') {
          resReq.catch(function () { pushLog(logLevels.warn, DATA.logMessages.fullscreenFailed); });
        }
      }
    } catch (err) {
      pushLog(logLevels.warn, DATA.logMessages.fullscreenFailed);
    }
  };

  function handleFullscreenChange() {
    var active = isFullscreen();
    if (LOS.state.screen === 'game') {
      pushLog(DATA.log.defaultLevel, active ? DATA.logMessages.fullscreenOn : DATA.logMessages.fullscreenOff);
    }
    LOS.bus.emit('fullscreen:change', active);
  }

  global.document.addEventListener('fullscreenchange', handleFullscreenChange);
  global.document.addEventListener('webkitfullscreenchange', handleFullscreenChange);
  LOS.onDestroy(function () {
    global.document.removeEventListener('fullscreenchange', handleFullscreenChange);
    global.document.removeEventListener('webkitfullscreenchange', handleFullscreenChange);
  });

  // ---------------------------------------------------------------------------
  // Обучение
  // ---------------------------------------------------------------------------
  LOS.advanceTutorial = function () {
    if (LOS.state.tutorialDone) return;
    if (LOS.state.tutorialStep + 1 < DATA.tutorial.steps.length) LOS.state.tutorialStep += 1;
    else LOS.state.tutorialDone = true;
    LOS.bus.emit('state:change');
  };

  LOS.skipTutorial = function () {
    LOS.state.tutorialDone = true;
    LOS.bus.emit('state:change');
  };

  // ---------------------------------------------------------------------------
  // Экраны, вкладки, новая партия
  // ---------------------------------------------------------------------------
  LOS.showScreen = function (screenId) {
    LOS.state.screen = screenId;
    LOS.bus.emit('tooltip:hide');
    syncTimers();
    LOS.bus.emit('screen:change', screenId);
    LOS.bus.emit('save:change');
  };

  LOS.setTab = function (tabId) {
    var found = null;
    DATA.tabs.forEach(function (tab) { if (tab.id === tabId) found = tab; });
    if (!found || found.locked) return false;
    LOS.state.tab = found.id;
    LOS.bus.emit('tooltip:hide');
    LOS.bus.emit('tab:change', found.id);
    return true;
  };

  LOS.newGame = function () {
    var world = LOS.world;
    var startOs = DATA.eras[BAL.startEra].os;

    LOS.state.version = DATA.stateVersion;
    LOS.state.tick = 0;
    LOS.state.week = BAL.startWeek;
    LOS.state.year = BAL.startYear;
    LOS.state.era = BAL.startEra;
    LOS.state.speed = LOS.settings.speed;
    LOS.state.paused = false;
    LOS.state.networkVisible = !!DATA.initialState.networkVisible;
    LOS.state.resources = {
      cpu: BAL.startResources.cpu,
      btc: BAL.startResources.btc,
      influence: BAL.startResources.influence,
      detection: BAL.startResources.detection
    };
    LOS.state.nodes = world.nodes.map(function (t) {
      return {
        id: t.id,
        type: t.type,
        x: t.x,
        y: t.y,
        streetId: t.streetId,
        districtId: t.districtId,
        buildingId: t.buildingId,
        number: t.number,
        status: t.startOwned ? 'owned' : 'free',
        progress: t.startOwned ? 1 : 0,
        captureSourceId: null,
        income: t.income,
        osLabel: t.startOwned ? startOs : ''
      };
    });
    LOS.state.skills = {};
    LOS.state.log = buildInitialLog(BAL.startYear, BAL.startWeek);
    LOS.state.news = buildInitialNews();
    LOS.state.tutorialStep = 0;
    LOS.state.tutorialDone = false;
    if (storageFallbackActive) insertStorageWarningEntry();

    LOS.state.tab = DATA.initialState.tab;
    LOS.state.screen = 'game';

    LOS.camera = defaultCamera();
    LOS.control = null;
    recomputeControl(true);

    // Жизнь города: агенты респавнятся детерминированно по seed
    if (LOS.agents) LOS.agents.respawn();
    pushLog(DATA.log.defaultLevel, LOS.util.template(DATA.logMessages.cityAlive, {
      population: totalCityPopulation(),
      cars: LOS.agents ? LOS.agents.getCarCount() : 0
    }));

    safeWriteStorage(DATA.saveKey, JSON.stringify(serializeSave()));

    LOS.bus.emit('network:change', LOS.state.networkVisible);
    LOS.bus.emit('news:change');
    LOS.bus.emit('log:change');
    LOS.bus.emit('tab:change', LOS.state.tab);
    LOS.bus.emit('state:change');
    LOS.bus.emit('save:change');
    LOS.bus.emit('camera:change', LOS.camera);
    LOS.bus.emit('screen:change', 'game');
    LOS.bus.emit('map:dirty');
    syncTimers();
  };

  LOS.bus.on('ui:gotoMenu', function () { LOS.showScreen('menu'); });
  LOS.bus.on('ui:newGame', function () { LOS.newGame(); });
  LOS.bus.on('ui:continueGame', function () { LOS.loadGame(); });
  LOS.bus.on('ui:saveGame', function () { LOS.saveGame(false); });
  LOS.bus.on('ui:toggleFullscreen', function () { LOS.toggleFullscreen(); });
  LOS.bus.on('ui:toggleNetwork', function () { LOS.toggleNetworkVisible(); });
  LOS.bus.on('ui:tab', function (tabId) { LOS.setTab(tabId); });
  LOS.bus.on('ui:resetCamera', function () { LOS.resetCamera(); });
})(window);
