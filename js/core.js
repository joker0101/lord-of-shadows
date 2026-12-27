/*
 * core.js — игровое ядро прототипа «Пробуждение».
 * namespace window.LOS, шина LOS.bus, живое состояние LOS.state (v5).
 * Тиковый цикл: 1 тик = 1 неделя = 1 с (x1/x2/x4, пауза). Захват узлов
 * (таймер 3/8/15с по типу), AV-конфликт на ISP-1, открытие скрытого кольца,
 * сохранение/автосейв ключом lord_of_shadows_save_v5 через try/catch,
 * настройки (музыка/эффекты/анимации/вступление/рендер), полный экран.
 */
(function (global) {
  'use strict';

  var DATA = global.LOS_DATA;
  var LOS = global.LOS || {};
  global.LOS = LOS;

  LOS.DATA = DATA;
  LOS.initialized = false;
  LOS._cleanups = [];

  // --- шина событий ---------------------------------------------------------
  var handlers = Object.create(null);

  LOS.bus = {
    on: function (eventName, fn) {
      if (!handlers[eventName]) handlers[eventName] = [];
      handlers[eventName].push(fn);
      return function unsubscribe() { LOS.bus.off(eventName, fn); };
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
        try { copy[i](payload); } catch (e) { /* один обработчик не ломает остальных */ }
      }
    }
  };

  LOS.onDestroy = function (fn) { LOS._cleanups.push(fn); };
  LOS.destroy = function () {
    stopTickTimer();
    stopAutosaveTimer();
    for (var i = LOS._cleanups.length - 1; i >= 0; i -= 1) {
      try { LOS._cleanups[i](); } catch (e) { /* игнор */ }
    }
    LOS._cleanups = [];
    handlers = Object.create(null);
    if (LOS._mountRoot) {
      LOS._mountRoot.innerHTML = '';
      LOS._mountRoot = null;
    }
    LOS.initialized = false;
  };

  // --- утилиты --------------------------------------------------------------
  LOS.util = {
    escapeHtml: function (value) {
      return String(value)
        .split('&').join('&amp;')
        .split('<').join('&lt;')
        .split('>').join('&gt;')
        .split('"').join('&quot;')
        .split("'").join('&#39;');
    },
    clamp: function (v, lo, hi) { return Math.max(lo, Math.min(hi, v)); },
    formatNum: function (v) { return String(Math.round(v)); }
  };

  // --- состояние --------------------------------------------------------------
  LOS.state = {
    screen: 'menu',          // menu | intro | game
    year: DATA.balance.startYear,
    week: DATA.balance.startWeek,
    cpu: DATA.balance.startCpu,
    btc: 0,
    influence: 0,
    detection: 0,
    speed: 1,
    paused: false,
    tab: 'map',
    nodes: {},               // id → {owned, capturing, captureEnd, kind}
    links: [],
    ringRevealed: false,
    avVectors: [],           // unlocked vectors (ids)
    avUnlockedExploit: false
  };

  LOS.camera = null;         // задаётся engine/scene через ui/main
  LOS.settings = Object.assign({}, DATA.settingsDefaults);

  // --- лог / сводка -----------------------------------------------------------
  LOS.log = [];

  LOS.addLog = function (text) {
    LOS.log.unshift({ text: text, ts: LOS.state.year + '.' + LOS.state.week });
    if (LOS.log.length > 60) LOS.log.pop();
    LOS.bus.emit('log:change');
  };

  LOS.setNews = function (text) {
    LOS.bus.emit('news:change', text);
  };

  LOS.bus.on('log:add', function (payload) { LOS.addLog(payload); });

  // --- настройки -------------------------------------------------------------
  LOS.loadSettings = function () {
    try {
      var raw = global.localStorage.getItem(DATA.save.settingsKey);
      if (raw) {
        var parsed = JSON.parse(raw);
        if (parsed && typeof parsed === 'object') {
          Object.keys(DATA.settingsDefaults).forEach(function (k) {
            if (parsed[k] !== undefined) LOS.settings[k] = parsed[k];
          });
        }
      }
    } catch (e) { /* localStorage недоступен */ }
  };

  LOS.saveSettings = function () {
    try {
      global.localStorage.setItem(DATA.save.settingsKey, JSON.stringify(LOS.settings));
    } catch (e) { /* игнор */ }
    LOS.bus.emit('settings:change', LOS.settings);
  };

  LOS.setSetting = function (key, value) {
    LOS.settings[key] = value;
    LOS.saveSettings();
    LOS.bus.emit('state:change');
  };

  // --- топология --------------------------------------------------------------
  LOS.buildWorld = function () {
    var topo = DATA.topology;
    LOS.state.nodes = {};
    LOS.state.links = [];
    topo.nodes.forEach(function (n) {
      LOS.state.nodes[n.id] = {
        id: n.id,
        kind: n.kind,
        name: n.name,
        x: n.x, y: n.y, z: n.z,
        owned: !!n.owned,
        hidden: !!n.hidden,
        visible: !n.hidden,
        capturing: false,
        captureEnd: 0,
        income: n.income || 0
      };
    });
    topo.links.forEach(function (l) {
      LOS.state.links.push({ a: l.a, b: l.b, trunk: !!l.trunk });
    });
  };

  // --- игра ------------------------------------------------------------------
  LOS.newGame = function () {
    LOS.buildWorld();
    LOS.state.year = DATA.balance.startYear;
    LOS.state.week = DATA.balance.startWeek;
    LOS.state.cpu = DATA.balance.startCpu;
    LOS.state.btc = 0;
    LOS.state.influence = 0;
    LOS.state.detection = 0;
    LOS.state.speed = 1;
    LOS.state.paused = false;
    LOS.state.ringRevealed = false;
    LOS.state.avVectors = [];
    LOS.state.avUnlockedExploit = false;
    LOS.log = [];
    LOS.addLog('Червь «Князь Тьмы» проснулся. 3 ПК у одного провайдера.');
    LOS.setNews(DATA.news[0]);
    LOS.bus.emit('state:change');
    LOS.bus.emit('network:change');
    LOS.save();
  };

  LOS.continueGame = function () {
    if (LOS.load()) {
      LOS.bus.emit('state:change');
      LOS.bus.emit('network:change');
      return true;
    }
    return false;
  };

  // --- захват узлов ------------------------------------------------------------
  function nodeById(id) { return LOS.state.nodes[id]; }

  function isAdjacentToOwned(nodeId) {
    var n = nodeById(nodeId);
    if (!n) return false;
    var links = LOS.state.links;
    for (var i = 0; i < links.length; i += 1) {
      var l = links[i];
      var other = (l.a === nodeId) ? nodeById(l.b) : (l.b === nodeId ? nodeById(l.a) : null);
      if (other && other.owned && !other.hidden) return true;
    }
    return false;
  }

  LOS.canCapture = function (nodeId) {
    var n = nodeById(nodeId);
    if (!n || n.owned || n.hidden || !n.visible || n.capturing) return false;
    if (n.kind === 'isp') return true; // ISP-1 — через AV-конфликт, но клик открывает его
    return isAdjacentToOwned(nodeId);
  };

  LOS.tryCaptureNode = function (nodeId) {
    var n = nodeById(nodeId);
    if (!n) return false;
    if (n.kind === 'isp') {
      // ISP-1 — открываем AV-конфликт
      LOS.bus.emit('av:open', nodeId);
      return true;
    }
    if (!LOS.canCapture(nodeId)) return false;
    if (n.capturing) return false;
    var sec = DATA.balance.captureSec[n.kind] || 5;
    n.capturing = true;
    n.captureEnd = (global.performance && global.performance.now ? global.performance.now() : Date.now()) + sec * 1000;
    LOS.addLog(LOS.util.escapeHtml(DATA.logMessages.captureStart.replace('{node}', n.name)));
    LOS.bus.emit('capture:start', { nodeId: nodeId, sec: sec });
    LOS.bus.emit('state:change');
    return true;
  };

  LOS.cancelCapture = function (nodeId) {
    var n = nodeById(nodeId);
    if (n && n.capturing) {
      n.capturing = false;
      n.captureEnd = 0;
      LOS.addLog(LOS.util.escapeHtml(DATA.logMessages.captureFail.replace('{node}', n.name)));
      LOS.bus.emit('state:change');
    }
  };

  // Проверка таймеров захвата (вызывается из тикового цикла)
  LOS.tickCaptures = function () {
    var now = global.performance && global.performance.now ? global.performance.now() : Date.now();
    var changed = false;
    Object.keys(LOS.state.nodes).forEach(function (id) {
      var n = LOS.state.nodes[id];
      if (n.capturing && now >= n.captureEnd) {
        n.capturing = false;
        n.captureEnd = 0;
        n.owned = true;
        n.visible = true;
        var inc = n.income || 0;
        LOS.state.cpu += inc;
        LOS.addLog(LOS.util.escapeHtml(DATA.logMessages.captureDone
          .replace('{node}', n.name).replace('{cpu}', String(inc))));
        LOS.bus.emit('capture:done', { nodeId: id, income: inc });
        changed = true;
      }
    });
    if (changed) {
      LOS.bus.emit('network:change');
      LOS.bus.emit('state:change');
    }
    return changed;
  };

  // --- AV-конфликт -----------------------------------------------------------
  LOS.unlockAvExploit = function () {
    if (!LOS.state.avUnlockedExploit) {
      LOS.state.avUnlockedExploit = true;
      LOS.state.avVectors.push('exploit');
      LOS.addLog(LOS.util.escapeHtml(DATA.logMessages.avVector.replace('{name}', 'Эксплойт под AV-GUARD 2.1')));
      LOS.bus.emit('av:vectors', LOS.state.avVectors);
      LOS.bus.emit('state:change');
    }
  };

  LOS.avSucceed = function () {
    var isp = nodeById('ISP-1');
    if (isp) {
      isp.owned = true;
      isp.capturing = false;
      LOS.state.cpu += DATA.balance.avRewardCpu;
      LOS.state.detection = LOS.util.clamp(LOS.state.detection + DATA.balance.detection.ispSuccess, 0, DATA.balance.detectionMax);
    }
    // раскрытие кольца
    if (!LOS.state.ringRevealed) {
      LOS.state.ringRevealed = true;
      Object.keys(LOS.state.nodes).forEach(function (id) {
        var n = LOS.state.nodes[id];
        if (n.kind === 'ring') { n.hidden = false; n.visible = true; }
      });
      LOS.addLog(DATA.logMessages.ringReveal);
      LOS.setNews(DATA.av.success.news);
      LOS.bus.emit('ring:reveal');
    }
    LOS.addLog(DATA.logMessages.avSuccess);
    LOS.bus.emit('network:change');
    LOS.bus.emit('state:change');
    LOS.save();
  };

  LOS.avFail = function (detectionDelta, cooldownTicks) {
    LOS.state.detection = LOS.util.clamp(LOS.state.detection + detectionDelta, 0, DATA.balance.detectionMax);
    LOS.addLog(DATA.logMessages.avFail);
    LOS.setNews(DATA.av.fail.news);
    if (cooldownTicks) {
      LOS.state.avCooldown = cooldownTicks;
    }
    LOS.bus.emit('av:fail', { detection: detectionDelta, cooldown: cooldownTicks });
    LOS.bus.emit('state:change');
    LOS.save();
  };

  LOS.avRetreat = function () {
    LOS.state.detection = LOS.util.clamp(LOS.state.detection + DATA.av.retreat.detection, 0, DATA.balance.detectionMax);
    LOS.state.avCooldown = DATA.av.retreat.cooldown;
    LOS.addLog(LOS.util.escapeHtml(DATA.logMessages.avRetreat
      .replace('{d}', String(DATA.av.retreat.detection))
      .replace('{cd}', String(DATA.av.retreat.cooldown))));
    LOS.bus.emit('av:retreat');
    LOS.bus.emit('state:change');
    LOS.save();
  };

  // --- тиковый цикл -----------------------------------------------------------
  var tickTimer = null;
  var lastTickAt = 0;

  function stopTickTimer() {
    if (tickTimer) {
      global.clearInterval(tickTimer);
      tickTimer = null;
    }
  }

  function tick() {
    if (LOS.state.screen !== 'game' || LOS.state.paused) return;
    if (LOS.state.avCooldown > 0) {
      LOS.state.avCooldown -= 1;
    }
    // доход owned-узлов
    var inc = 0;
    Object.keys(LOS.state.nodes).forEach(function (id) {
      var n = LOS.state.nodes[id];
      if (n.owned && !n.hidden && n.income) inc += n.income;
    });
    if (inc > 0) {
      LOS.state.cpu += inc;
      LOS.bus.emit('state:change');
    }
    LOS.state.week += 1;
    if (LOS.state.week > 52) {
      LOS.state.week = 1;
      LOS.state.year += 1;
    }
    LOS.tickCaptures();
    LOS.bus.emit('tick', { year: LOS.state.year, week: LOS.state.week });
  }

  LOS.startTicks = function () {
    stopTickTimer();
    lastTickAt = 0;
    tickTimer = global.setInterval(function () {
      var now = global.performance && global.performance.now ? global.performance.now() : Date.now();
      if (lastTickAt && (now - lastTickAt) >= DATA.balance.tickMs / LOS.state.speed) {
        lastTickAt = now;
        tick();
      } else {
        lastTickAt = now;
      }
    }, 100);
  };

  LOS.setSpeed = function (level) {
    LOS.state.speed = level;
    LOS.bus.emit('state:change');
  };

  LOS.togglePause = function () {
    LOS.state.paused = !LOS.state.paused;
    LOS.bus.emit('state:change');
    return LOS.state.paused;
  };

  // --- сейв v5 ----------------------------------------------------------------
  LOS.save = function () {
    try {
      var payload = {
        v: DATA.save.version,
        year: LOS.state.year,
        week: LOS.state.week,
        cpu: LOS.state.cpu,
        btc: LOS.state.btc,
        influence: LOS.state.influence,
        detection: LOS.state.detection,
        speed: LOS.state.speed,
        paused: LOS.state.paused,
        ringRevealed: LOS.state.ringRevealed,
        avUnlockedExploit: LOS.state.avUnlockedExploit,
        avVectors: LOS.state.avVectors,
        avCooldown: LOS.state.avCooldown || 0,
        nodes: {}
      };
      Object.keys(LOS.state.nodes).forEach(function (id) {
        var n = LOS.state.nodes[id];
        payload.nodes[id] = { owned: n.owned, hidden: n.hidden, visible: n.visible };
      });
      global.localStorage.setItem(DATA.save.key, JSON.stringify(payload));
      LOS.addLog(DATA.logMessages.saveOn);
      LOS.bus.emit('save:change', true);
    } catch (e) {
      LOS.addLog(DATA.logMessages.saveOff);
      LOS.bus.emit('save:change', false);
    }
  };

  LOS.load = function () {
    try {
      var raw = global.localStorage.getItem(DATA.save.key);
      if (!raw) return false;
      var data = JSON.parse(raw);
      if (!data || data.v !== DATA.save.version) return false; // старые city-сейвы не читаем
      LOS.buildWorld();
      LOS.state.year = data.year;
      LOS.state.week = data.week;
      LOS.state.cpu = data.cpu;
      LOS.state.btc = data.btc || 0;
      LOS.state.influence = data.influence || 0;
      LOS.state.detection = data.detection || 0;
      LOS.state.speed = data.speed || 1;
      LOS.state.paused = !!data.paused;
      LOS.state.ringRevealed = !!data.ringRevealed;
      LOS.state.avUnlockedExploit = !!data.avUnlockedExploit;
      LOS.state.avVectors = data.avVectors || [];
      LOS.state.avCooldown = data.avCooldown || 0;
      if (data.nodes) {
        Object.keys(data.nodes).forEach(function (id) {
          var n = LOS.state.nodes[id];
          if (n) {
            n.owned = !!data.nodes[id].owned;
            n.hidden = !!data.nodes[id].hidden;
            n.visible = !!data.nodes[id].visible;
          }
        });
      }
      LOS.addLog('Сейв v5 загружен.');
      return true;
    } catch (e) {
      return false;
    }
  };

  LOS.hasSave = function () {
    try {
      var raw = global.localStorage.getItem(DATA.save.key);
      if (!raw) return false;
      var data = JSON.parse(raw);
      return !!(data && data.v === DATA.save.version);
    } catch (e) {
      return false;
    }
  };

  var autosaveTimer = null;
  function stopAutosaveTimer() {
    if (autosaveTimer) {
      global.clearInterval(autosaveTimer);
      autosaveTimer = null;
    }
  }

  LOS.startAutosave = function () {
    stopAutosaveTimer();
    autosaveTimer = global.setInterval(function () {
      if (LOS.state.screen === 'game' && !LOS.state.paused) LOS.save();
    }, 30000);
  };

  // --- рендер-бэкенд ---------------------------------------------------------
  LOS.pickBackend = function (preference) {
    var pref = preference || LOS.settings.renderBackend || 'auto';
    if (pref === 'webgl2') return 'webgl2';
    if (pref === 'webgpu') return 'webgpu';
    if (pref === 'flat2d') return 'flat2d';
    if (LOS.GPUBackend.available()) return 'webgpu';
    // WebGL2: реальная проверка контекста
    if (LOS.GLBackend.canWebGL2(global)) return 'webgl2';
    return 'flat2d';
  };

  LOS.backendLabel = function (backend) {
    if (backend === 'webgpu') return LOS.GPUBackend.label;
    if (backend === 'webgl2') return LOS.GLBackend.label;
    if (backend === 'flat2d') return 'Рендер: 2D-фолбэк (планировщик сеток)';
    return 'Рендер: не определен';
  };

  // --- запуск -----------------------------------------------------------------
  LOS.startGame = function () {
    LOS.state.screen = 'game';
    LOS.bus.emit('screen:change', 'game');
    LOS.startTicks();
    LOS.startAutosave();
    LOS.bus.emit('state:change');
  };

  LOS.goMenu = function () {
    LOS.state.screen = 'menu';
    stopTickTimer();
    LOS.bus.emit('screen:change', 'menu');
  };
})(window);
