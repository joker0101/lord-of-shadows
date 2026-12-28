/*
 * core.js — игровое ядро прототипа «Пробуждение» · Этап 2 (Глубина опоры).
 * namespace window.LOS, шина LOS.bus, живое состояние LOS.state (v6).
 * Тиковый цикл: 1 тик = 1 неделя = 1 с (x1/x2/x4, пауза). Захват узлов
 * (таймер ×(1+0.25·(def−1)) по типу), AV-конфликт на ISP-1, hiding-миниигра,
 * дренаж/риск, эволюция-модули, кража файлов, сейв v6 через try/catch,
 * настройки, полный экран.
 */
(function (global) {
  'use strict';

  var DATA = global.LOS_DATA;
  var LOS = global.LOS || {};
  global.LOS = LOS;

  LOS.DATA = DATA;
  LOS.initialized = false;
  LOS._cleanups = [];
  LOS.BUILD = 'v1.0.6';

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
    formatNum: function (v) { return String(Math.round(v)); },
    randInt: function (a, b) { return a + Math.floor(Math.random() * (b - a + 1)); }
  };

  // --- состояние --------------------------------------------------------------
  LOS.state = {
    screen: 'menu',          // menu | intro | game
    year: DATA.balance.startYear,
    week: DATA.balance.startWeek,
    cpu: DATA.balance.startCpu,
    btc: 0,
    data: 0,                 // DATA от украденных файлов
    influence: 0,
    detection: 0,
    speed: 1,
    paused: false,
    tab: 'map',
    nodes: {},               // id → узлы с power/defense/drain/lost/quiet
    links: [],
    ringRevealed: false,
    avVectors: [],
    avUnlockedExploit: false,
    avCooldown: 0,
    modules: {},             // mod_id → true
    kernelSrc: [],           // строки ядра с вплетёнными модулями
    stealUsed: {},           // path → true (разово)
    nextCaptureInstant: false,
    menuTheme: 'awakening',  // трек меню (из настроек/сейва)
    avModalOpen: false,
    hidingOpen: false,
    evolutionOpen: false,
    ghost: false,           // M1 v1.0.6: ТИШИНА (доход -50%, нет риска, музыка тише)
    markedId: null          // M2 v1.0.6: метка (+3 CPU/нед), старые сейвы -> null
  };

  LOS.camera = null;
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
        power: n.power || 0,
        defense: n.defense || 1,
        drain: DATA.balance.drain.default,
        lost: false,
        quiet: 0,
        hintApplied: false,
        income: 0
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
    LOS.state.data = 0;
    LOS.state.influence = 0;
    LOS.state.detection = 0;
    LOS.state.speed = 1;
    LOS.state.paused = false;
    LOS.state.ringRevealed = false;
    LOS.state.avVectors = [];
    LOS.state.avUnlockedExploit = false;
    LOS.state.avCooldown = 0;
    LOS.state.modules = {};
    LOS.state.kernelSrc = LOS.kernelBase().slice();
    LOS.state.stealUsed = {};
    LOS.state.nextCaptureInstant = false;
    LOS.state.menuTheme = LOS.settings.menuTheme || 'awakening';
    LOS.log = [];
    LOS.addLog('Червь «Князь Тьмы» проснулся. 3 ПК у одного провайдера.');
    LOS.setNews(DATA.news[0]);
    LOS.bus.emit('state:change');
    LOS.bus.emit('network:change');
    LOS.save();
  };

  // базовый исходник ядра (без модулей)
  LOS.kernelBase = function () {
    return [
      '// worm.c — «Князь Тьмы» · ядро',
      '// 1995. djgpp 2.0.',
      '#include <stdio.h>',
      'int main(void) {',
      '    payload_init("PRINCE_OF_DARKNESS");',
      '    return 0;',
      '}'
    ];
  };

  LOS.continueGame = function () {
    if (LOS.load()) {
      LOS.bus.emit('state:change');
      LOS.bus.emit('network:change');
      return true;
    }
    return false;
  };

  // --- счётчики / доходы -----------------------------------------------------
  // income/нед = round(power × drain/100)
  LOS.nodeIncome = function (node) {
    if (!node || !node.owned || node.lost) return 0;
    if (node.quiet > 0) return Math.round(node.power * (node.drain / 100) * DATA.balance.drain.quietIncomeMult);
    return Math.round(node.power * (node.drain / 100));
  };

  // шанс заметности/нед = 0.4% × (drain/10)^2 × (0.7 + 0.3·def) × модификаторы стелс
  LOS.nodeNoticeChance = function (node) {
    var cfg = DATA.balance.drain;
    if (!node || !node.owned || node.lost) return 0;
    if (node.quiet > 0) return 0;
    var base = cfg.noticeBase * Math.pow(node.drain / 10, 2) * (0.7 + 0.3 * node.defense);
    // модификаторы стелс-модулей
    var m = LOS.moduleMods();
    return Math.max(0, base * (1 - m.noticeMult));
  };

  // модификаторы от установленных модулей
  LOS.moduleMods = function () {
    var mods = LOS.state.modules;
    var m = {
      captureMult: 1,        // −15%/ур (spread)
      captureSlots: 0,       // +1/ур (thread)
      captureDetection: 0,   // −1 detection за захват/ур (quiet)
      failPenaltyMult: 1,    // −10% штрафов (resist)
      detectionDecay: 0,     // +0.05 спада/тик/ур (decay)
      detectionGrowMult: 1,  // −20% (false), −10% (crypt)
      noticeMult: 0,         // −15% (sig)
      avChanceBonus: 0,      // +5%/файл (read)
      avCostMult: 1,         // −10% (cheap)
      counterWindow: 0       // +0.5с/ур (window)
    };
    if (mods['mod_spread_01']) m.captureMult *= 0.85;
    if (mods['mod_thread_02']) m.captureSlots += 1;
    if (mods['mod_quiet_03']) m.captureDetection += 1;
    if (mods['mod_resist_04']) m.failPenaltyMult *= 0.90;
    if (mods['mod_decay_01']) m.detectionDecay += 0.05;
    if (mods['mod_false_02']) m.detectionGrowMult *= 0.80;
    if (mods['mod_crypt_03']) m.detectionGrowMult *= 0.90;
    if (mods['mod_sig_04']) { m.detectionDecay += 0.10; m.noticeMult += 0.15; }
    if (mods['mod_read_02']) m.avChanceBonus += 0.05;
    if (mods['mod_cheap_03']) m.avCostMult *= 0.90;
    if (mods['mod_window_04']) m.counterWindow += 0.5;
    return m;
  };

  // --- захват узлов -----------------------------------------------------------
  function nodeById(id) { return LOS.state.nodes[id]; }

  function isAdjacentToOwned(nodeId) {
    var n = nodeById(nodeId);
    if (!n) return false;
    var links = LOS.state.links;
    for (var i = 0; i < links.length; i += 1) {
      var l = links[i];
      var other = (l.a === nodeId) ? nodeById(l.b) : (l.b === nodeId ? nodeById(l.a) : null);
      if (other && other.owned && !other.hidden && !other.lost) return true;
    }
    return false;
  }

  LOS.canCapture = function (nodeId) {
    var n = nodeById(nodeId);
    if (!n || n.owned || n.lost || n.hidden || !n.visible || n.capturing) return false;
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
    if (LOS.state.nextCaptureInstant) {
      return LOS.tryInstantCapture(nodeId);
    }
    if (n.capturing) return false;
    var mods = LOS.moduleMods();
    var sec = (DATA.balance.captureSec[n.kind] || 5) * (1 + 0.25 * (n.defense - 1)) * mods.captureMult;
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
        var inc = LOS.nodeIncome(n);
        n.income = inc;
        // модуль quiet: −detection за захват
        var mods = LOS.moduleMods();
        if (mods.captureDetection) {
          LOS.state.detection = LOS.util.clamp(LOS.state.detection - mods.captureDetection, 0, DATA.balance.detectionMax);
        }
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

  LOS.avVectorChanceBonus = function () {
    // mod_read_02: +5% к шансу вектора AV за каждый прочитанный файл (кап +15%)
    var mods = LOS.moduleMods();
    var files = Object.keys(LOS.state.stealUsed).filter(function (p) { return LOS.state.stealUsed[p]; }).length;
    return Math.min(0.15, mods.avChanceBonus * files);
  };

  LOS.avCostMult = function () { return LOS.moduleMods().avCostMult; };

  LOS.avSucceed = function () {
    var isp = nodeById('ISP-1');
    if (isp) {
      isp.owned = true;
      isp.capturing = false;
      LOS.state.cpu += DATA.balance.avRewardCpu;
      LOS.state.detection = LOS.util.clamp(LOS.state.detection + DATA.balance.detection.ispSuccess, 0, DATA.balance.detectionMax);
    }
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
    var mods = LOS.moduleMods();
    LOS.state.detection = LOS.util.clamp(LOS.state.detection + detectionDelta * mods.failPenaltyMult, 0, DATA.balance.detectionMax);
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

  // --- hiding-миниигра: скрыться от антивируса -------------------------------
  LOS.hidingStart = function (nodeId) {
    var node = nodeById(nodeId);
    if (!node) return;
    LOS.bus.emit('hiding:open', nodeId);
  };

  LOS.hidingSucceed = function (nodeId) {
    var node = nodeById(nodeId);
    if (!node) return;
    node.drain = DATA.balance.drain.default;
    node.quiet = DATA.balance.drain.quietTicks;
    LOS.addLog(DATA.logMessages.hideSuccess);
    LOS.setNews('Скрыт: дренаж сброшен, узел переходит в тихий режим.');
    LOS.bus.emit('hiding:close', nodeId);
    LOS.bus.emit('state:change');
    LOS.save();
  };

  LOS.hidingFail = function (nodeId) {
    var node = nodeById(nodeId);
    if (!node) return;
    node.lost = true;
    node.owned = false;
    node.income = 0;
    node.defense = LOS.util.clamp(node.defense + 2, 1, 6);
    LOS.addLog(LOS.util.escapeHtml(DATA.logMessages.hideFail.replace('{node}', node.name)));
    LOS.setNews('Копия уничтожена AV-GUARD. Узел потерян.');
    LOS.bus.emit('node:lost', nodeId);
    LOS.bus.emit('hiding:close', nodeId);
    LOS.bus.emit('network:change');
    LOS.bus.emit('state:change');
    LOS.save();
  };

  // --- эволюция-модули -------------------------------------------------------
  LOS.moduleById = function (id) {
    var list = DATA.evolution.modules;
    for (var i = 0; i < list.length; i += 1) {
      if (list[i].id === id) return list[i];
    }
    return null;
  };

  LOS.moduleReqMet = function (mod) {
    if (!mod.req) return true;
    if (mod.dataReq && LOS.state.data < mod.dataReq) return false;
    return !!LOS.state.modules[mod.req];
  };

  LOS.buyModule = function (modId) {
    var mod = LOS.moduleById(modId);
    if (!mod) return false;
    if (LOS.state.modules[modId]) return false;
    if (!LOS.moduleReqMet(mod)) {
      LOS.addLog(LOS.util.escapeHtml(DATA.logMessages.moduleLocked
        .replace('{mod}', mod.name).replace('{req}', mod.req || 'data ≥' + mod.dataReq)));
      return false;
    }
    if (LOS.state.cpu < mod.cost) return false;
    LOS.state.cpu -= mod.cost;
    LOS.state.modules[modId] = true;
    // вплетение в исходник ядра
    LOS.state.kernelSrc.push('#include <' + mod.name + '.asm>');
    LOS.state.kernelSrc.push('patch("' + mod.id + '");');
    LOS.addLog(LOS.util.escapeHtml(DATA.logMessages.moduleInject.replace('{mod}', mod.name)));
    LOS.bus.emit('module:install', modId);
    LOS.bus.emit('state:change');
    LOS.save();
    return true;
  };

  // --- файлы: кража и подсказки ----------------------------------------------
  LOS.stealFile = function (path) {
    if (LOS.state.stealUsed[path]) return false;
    var cfg = DATA.balance.steal;
    if (LOS.state.cpu < cfg.cpuCost) return false;
    LOS.state.cpu -= cfg.cpuCost;
    var gain = LOS.util.randInt(cfg.dataMin, cfg.dataMax);
    LOS.state.data += gain;
    LOS.state.stealUsed[path] = true;
    LOS.addLog(LOS.util.escapeHtml(DATA.logMessages.stealFile
      .replace('{file}', path).replace('{data}', String(gain)).replace('{cpu}', String(cfg.cpuCost))));
    LOS.bus.emit('data:change', LOS.state.data);
    LOS.bus.emit('state:change');
    LOS.save();
    return true;
  };

    // применение подсказки файла (по hint-типу)
    LOS.applyFileHint = function (entry, nodeId) {
      if (!entry || !entry.hint) return false;
      var node = nodeById(nodeId);
      if (!node || node.hintApplied) return false;
      node.hintApplied = true;
      if (entry.hint === 'passwd') {
        LOS.addLog(DATA.logMessages.hintPasswd);
        LOS.state.nextCaptureInstant = true; // следующий захват соседнего home мгновен
      } else if (entry.hint === 'avlog') {
        LOS.addLog(DATA.logMessages.hintAvlog);
        LOS.unlockAvExploit();
        LOS.state.avWavePenalty = (LOS.state.avWavePenalty || 0) + 1; // −1 волна
      } else if (entry.hint === 'netmap') {
        LOS.addLog(DATA.logMessages.hintNetmap);
        node.ispRevealed = true;
      }
      LOS.bus.emit('hint:applied', nodeId);
      LOS.bus.emit('state:change');
      return true;
    };

    // мгновенный захват соседнего home (после passwd)
    LOS.tryInstantCapture = function (nodeId) {
      var n = nodeById(nodeId);
      if (!n || n.owned || n.lost) return false;
      if (!LOS.state.nextCaptureInstant) return false;
      if (!isAdjacentToOwned(nodeId)) return false;
      n.owned = true;
      n.visible = true;
      n.income = LOS.nodeIncome(n);
      LOS.state.cpu += n.income;
      LOS.state.nextCaptureInstant = false;
      LOS.addLog(LOS.util.escapeHtml(DATA.logMessages.captureDone
        .replace('{node}', n.name).replace('{cpu}', String(n.income))));
      LOS.bus.emit('capture:done', { nodeId: nodeId, income: n.income, instant: true });
      LOS.bus.emit('network:change');
      LOS.bus.emit('state:change');
      return true;
    };

  // --- декодирование изображений (procedural pixel-art, без растров) --------
  LOS.canDecode = function () {
    return !!(LOS.state.modules['mod_decode_01'] && LOS.state.data >= 3);
  };

  LOS.decodeImage = function (entry) {
    if (!LOS.canDecode()) return null;
    if (!entry || entry.type !== 'image') return null;
    return LOS.proceduralPixelArt(entry.seed, 32, 24);
  };

  // процедурная пиксель-картинка 32×24 по seed, тёплая палитра
  LOS.proceduralPixelArt = function (seed, w, h) {
    var s = (seed * 2654435761) % 2147483647;
    if (s <= 0) s += 2147483646;
    function rnd() { s = (s * 16807) % 2147483647; return (s - 1) / 2147483646; }
    var palette = ['#3a2a1a', '#6b4a2a', '#c0844a', '#e8b070', '#fff0d0', '#2a1a10'];
    var rows = [];
    for (var y = 0; y < h; y += 1) {
      var row = [];
      for (var x = 0; x < w; x += 1) {
        // простая структура: фон + светлое «лицо»
        var r = rnd();
        var col;
        if (r > 0.7) col = palette[5];
        else if (r > 0.5) col = palette[4];
        else if (r > 0.3) col = palette[3];
        else if (r > 0.15) col = palette[2];
        else col = palette[1];
        row.push(col);
      }
      rows.push(row);
    }
    return rows;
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
    var mods = LOS.moduleMods();
    // M2: метка живёт только на нашем живом видимом узле
    if (LOS.state.markedId) {
      var markedNode = LOS.state.nodes[LOS.state.markedId];
      if (!markedNode || !markedNode.owned || markedNode.lost || markedNode.hidden) {
        LOS.state.markedId = null;
      }
    }
    // доход owned-узлов
    var inc = 0;
    Object.keys(LOS.state.nodes).forEach(function (id) {
      var n = LOS.state.nodes[id];
      if (n.owned && !n.hidden && !n.lost) {
        var i = LOS.nodeIncome(n);
        inc += i;
        if (n.quiet > 0) n.quiet -= 1;
      }
    });
    // M1: ТИШИНА режет доход недели вдвое (floor по сумме); M2: метка +3 после этого множителя
    if (LOS.state.ghost) inc = Math.floor(inc * 0.5);
    if (LOS.state.markedId) inc += 3;
    if (inc > 0) {
      LOS.state.cpu += inc;
      LOS.bus.emit('state:change');
    }
    // детекция: прирост × модификатор, спад от decay-модулей
    var detectionInc = 0;
    Object.keys(LOS.state.nodes).forEach(function (id) {
      var n = LOS.state.nodes[id];
      if (!LOS.state.ghost && n.owned && !n.lost && n.quiet <= 0) { // M1: в ТИШИНЕ риска нет
        detectionInc += LOS.nodeNoticeChance(n);
      }
    });
    detectionInc *= mods.detectionGrowMult;
    LOS.state.detection = LOS.util.clamp(LOS.state.detection + detectionInc - mods.detectionDecay, 0, DATA.balance.detectionMax);
    // проверка заметности: бросок по owned узлам
    Object.keys(LOS.state.nodes).forEach(function (id) {
      var n = LOS.state.nodes[id];
      if (!n.owned || n.lost || n.quiet > 0 || n.capturing || LOS.state.ghost) return; // M1
      if (LOS.state.detection >= DATA.hud.detectionWarn) {
        var chance = LOS.nodeNoticeChance(n);
        if (chance > 0 && Math.random() < chance) {
          LOS.addLog(DATA.logMessages.drainNotice);
          LOS.bus.emit('node:noticed', id);
        }
      }
    });
    LOS.state.week += 1;
    if (LOS.state.week > 52) {
      LOS.state.week = 1;
      LOS.state.year += 1;
    }
    LOS.tickCaptures();
    LOS.bus.emit('tick', { year: LOS.state.year, week: LOS.state.week });
  }

  LOS.tickWeek = tick; // v1.0.6: для тестов механик M1/M2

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

  // --- сейв v6 ----------------------------------------------------------------
  LOS.save = function () {
    try {
      var payload = {
        v: DATA.save.version,
        year: LOS.state.year,
        week: LOS.state.week,
        cpu: LOS.state.cpu,
        btc: LOS.state.btc,
        data: LOS.state.data,
        influence: LOS.state.influence,
        detection: LOS.state.detection,
        speed: LOS.state.speed,
        paused: LOS.state.paused,
        ringRevealed: LOS.state.ringRevealed,
        avUnlockedExploit: LOS.state.avUnlockedExploit,
        avVectors: LOS.state.avVectors,
        avCooldown: LOS.state.avCooldown || 0,
        avWavePenalty: LOS.state.avWavePenalty || 0,
        modules: LOS.state.modules,
        kernelSrc: LOS.state.kernelSrc,
        stealUsed: LOS.state.stealUsed,
        nextCaptureInstant: !!LOS.state.nextCaptureInstant,
        menuTheme: LOS.state.menuTheme || LOS.settings.menuTheme || 'awakening',
        autoMode: LOS.settings.autoMode !== false,
        ghost: !!LOS.state.ghost,
        markedId: LOS.state.markedId || null,
        nodes: {}
      };
      Object.keys(LOS.state.nodes).forEach(function (id) {
        var n = LOS.state.nodes[id];
        payload.nodes[id] = {
          owned: n.owned, hidden: n.hidden, visible: n.visible,
          drain: n.drain, lost: n.lost, quiet: n.quiet,
          defense: n.defense, hintApplied: n.hintApplied,
          instantCapture: !!n.instantCapture
        };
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
      if (!data) return false;
      if (data.v !== DATA.save.version) {
        // v5 и старее — не читаем
        LOS.addLog(DATA.logMessages.saveOld);
        return false;
      }
      LOS.buildWorld();
      LOS.state.year = data.year;
      LOS.state.week = data.week;
      LOS.state.cpu = data.cpu;
      LOS.state.btc = data.btc || 0;
      LOS.state.data = data.data || 0;
      LOS.state.influence = data.influence || 0;
      LOS.state.detection = data.detection || 0;
      LOS.state.speed = data.speed || 1;
      LOS.state.paused = !!data.paused;
      LOS.state.ringRevealed = !!data.ringRevealed;
      LOS.state.avUnlockedExploit = !!data.avUnlockedExploit;
      LOS.state.avVectors = data.avVectors || [];
      LOS.state.avCooldown = data.avCooldown || 0;
      LOS.state.avWavePenalty = data.avWavePenalty || 0;
      LOS.state.modules = data.modules || {};
      LOS.state.kernelSrc = data.kernelSrc || LOS.kernelBase();
      LOS.state.stealUsed = data.stealUsed || {};
      LOS.state.nextCaptureInstant = !!data.nextCaptureInstant;
      LOS.state.menuTheme = data.menuTheme || LOS.settings.menuTheme || 'awakening';
      LOS.state.ghost = !!data.ghost; // M1: старый сейв без поля -> false
      LOS.state.markedId = data.markedId || null; // M2: старый сейв без поля -> null
      if (typeof data.autoMode === 'boolean') LOS.settings.autoMode = data.autoMode;
      if (LOS.audio) LOS.audio.setAutoMode(LOS.settings.autoMode !== false);
      if (data.nodes) {
        Object.keys(data.nodes).forEach(function (id) {
          var n = LOS.state.nodes[id];
          if (n) {
            var dn = data.nodes[id];
            n.owned = !!dn.owned;
            n.hidden = !!dn.hidden;
            n.visible = !!dn.visible;
            n.drain = typeof dn.drain === 'number' ? dn.drain : DATA.balance.drain.default;
            n.lost = !!dn.lost;
            n.quiet = dn.quiet || 0;
            n.defense = dn.defense || n.defense;
            n.hintApplied = !!dn.hintApplied;
            n.instantCapture = !!dn.instantCapture;
            n.income = LOS.nodeIncome(n);
          }
        });
      }
      LOS.addLog('Сейв v6 загружен.');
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

  // --- контекст музыки (приоритет: конфликт > потеря > паранойя > ядро > ISP > старт > тихий) ---
  LOS.gameContext = function () {
    // конфликт / hiding — при открытой AV-модалке или hiding
    if (LOS.state.avModalOpen || LOS.state.hidingOpen) return 'av';
    // утеря узла
    var hasLost = false;
    Object.keys(LOS.state.nodes).forEach(function (id) {
      if (LOS.state.nodes[id].lost) hasLost = true;
    });
    if (hasLost) return 'loss';
    // паранойя: drain ≥25 ИЛИ detection ≥40
    var drainHigh = false;
    Object.keys(LOS.state.nodes).forEach(function (id) {
      var n = LOS.state.nodes[id];
      if (n.owned && !n.lost && n.drain >= 25) drainHigh = true;
    });
    if (drainHigh || LOS.state.detection >= 40) return 'paranoia';
    // v1.0.6(B2): музыка по месту — открытая панель своего ПК: тревожно
    // «крадёмся» (pc); выбранный сервер ISP/кольца без AV-модалки: мрачно (server).
    // Панель сервера срабатывает и после закрытия AV при неудачном захвате.
    var selNode = (LOS.ui && LOS.ui.selectedNodeId && LOS.state.nodes[LOS.ui.selectedNodeId])
      ? LOS.state.nodes[LOS.ui.selectedNodeId] : null;
    var panelOpen = !!(LOS.ui && LOS.ui.machinePanel && LOS.ui.machinePanel.classList &&
      LOS.ui.machinePanel.classList.contains && LOS.ui.machinePanel.classList.contains('is-open'));
    if (selNode && panelOpen && selNode.owned) return 'pc';
    if (selNode && (selNode.kind === 'isp' || selNode.kind === 'ring') &&
        (panelOpen || (selNode.kind === 'isp' && !LOS.state.ringRevealed))) return 'server';
    // ядро — открыта панель эволюции
    if (LOS.state.evolutionOpen) return 'kernel';
    // ISP взят
    if (LOS.state.ringRevealed) return 'isp';
    // старт — ≤4 узла
    var ownedCount = 0;
    Object.keys(LOS.state.nodes).forEach(function (id) {
      if (LOS.state.nodes[id].owned && !LOS.state.nodes[id].hidden) ownedCount += 1;
    });
    if (ownedCount <= 4) return 'start';
    // тихий
    return 'quiet';
  };

  // --- рендер-бэкенд ---------------------------------------------------------
  LOS.pickBackend = function (preference) {
    var pref = preference || LOS.settings.renderBackend || 'auto';
    if (pref === 'webgl2') return 'webgl2';
    if (pref === 'webgpu') return 'webgpu';
    if (pref === 'flat2d') return 'flat2d';
    if (LOS.GPUBackend.available()) return 'webgpu';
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
