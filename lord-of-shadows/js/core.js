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
  LOS.BUILD = 'v1.3.0';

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
    cheats: { infCpu: false, god: false, instant: false }, // v1.2.0: читы отладки (Настройки)
    modules: {},             // mod_id → true
    kernelSrc: [],           // строки ядра с вплетёнными модулями
    stealUsed: {},           // path → true (разово)
    intelCards: [],          // v1.2.0: украденные данные карт {number, owner, pin, account, node, path}
    money: 0,                // v1.2.0: переведённые себе деньги
    balances: {},            // v1.2.0: accId -> остаток (старт из DATA.bank.accounts)
    ownedAccounts: {},       // v1.2.0: accId -> true (пароль подобран)
    closedAccounts: {},      // v1.2.0: accId -> true (заморожены банком по риску владельца)
    accountLocks: {},        // v1.2.0: accId -> недель блокировки после 4 неудач
    bankAttempts: {},        // v1.2.0: accId -> число неверных попыток
    ransom: {},               // v1.2.0: nodeId -> {amount, currency, account, files, hangWeekIndex}
    ransomCooldown: {},       // v1.2.0: nodeId -> weekIndex последнего шифрования
    pinAttempts: {},          // v1.2.0: номер карты -> число неверных PIN
    pinLocks: {},             // v1.2.0: номер карты -> недель блокировки PIN-ввода
    nextCaptureInstant: false,
    menuTheme: 'awakening',  // трек меню (из настроек/сейва)
    avModalOpen: false,
    hidingOpen: false,
    evolutionOpen: false,
    ghost: false,           // ТИШИНА (доход -50%, нет риска, музыка тише)
    markedId: null,         // майнер v1-легаси: зеркало первого ключа miners (старые сейвы)
    miners: {},              // майнер v2: nodeId -> % загрузки CPU узла (0..100)
    activity: {},            // nodeId -> профиль активности владельца (24 часа), после скана
    scans: {},               // nodeId -> недель до конца скана активности
    minerSchedule: {},       // nodeId -> [W: ночь 00-06, утро 06-12, день 12-18, вечер 18-24]
    thermalWarnWeek: {},     // nodeId -> weekIndex последнего предупреждения о перегреве
    briefingShown: false,   // одноразовая строка брифинга в журнале
    patchLoad: 0,           // тики с повышенной нагрузкой после самопатча
    avHintShown: false,     // подсказка новичка в дуэли показана
    backups: {},            // id → true: резервная копия червя
    weekIndex: 0,           // счётчик недель для частоты предупреждений
    throttleWarnWeek: -99,  // неделя последнего предупреждения о перегрузке
    agents: {},             // v1.2.0: нанятые через ICQ агенты id -> {week}
    finaleWon: false,       // v1.2.0: финал «Господство Князя» достигнут
    finaleHintShown: false, // v1.2.0: строка цели показана
    heroldNext: 0,          // v1.2.0: weekIndex следующего события HEROLD (0 = не запланировано)
    overclock: {},          // v1.3.0: разгон CPU по узлам, % (0–50)
    moduleOrder: [],        // v1.3.0: порядок установки модулей (для FLOPS-бюджета)
    dc: 0,                  // v1.3.0: дата-центры (+2500 FLOPS)
    bunker: 0,              // v1.3.0: подземные ЦОДы (+7000 FLOPS)
    army: 0,                // v1.3.0: отряды наёмников (чёрный рынок, BTC)
    armyGear: 0             // v1.3.0: вооружение наёмников (0–3)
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
  LOS.bus.on('capture:done', function (p) {
    if (!p || !p.nodeId) return;
    var cn = nodeById(p.nodeId);
    if (cn && cn.herold) { cn.herold = false; LOS.bus.emit('network:change'); }
    if (p.nodeId === 'ISP-1' && !LOS.state.finaleHintShown) {
      LOS.state.finaleHintShown = true;
      LOS.addLog('🎯 Цель Князя: захватить ВСЕХ провайдеров и BANK-1 — тогда Тьма будет править сетью.');
    }
    LOS.checkFinale();
  });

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
        visible: !n.hidden && !(n.appearsYear > DATA.balance.startYear),
        appearsYear: n.appearsYear || DATA.balance.startYear,
        appeared: !(n.appearsYear > DATA.balance.startYear),
        capturing: false,
        captureEnd: 0,
        power: n.power || 0,
        defense: n.defense || 1,
        drain: DATA.balance.drain.default,
        lost: false,
        quiet: 0,
        offline: false,
        offlineReason: '',
        offlineWeeks: 0,
        hintApplied: false,
        hackReq: n.hackReq || 1, // требуемый уровень взлома
        ispRevealed: false,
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
    if (LOS.state.cheats && LOS.state.cheats.infCpu) LOS.state.cpu = 999999999; // v1.2.0: чит ∞ переживает новую игру
    LOS.state.modules = {};
    LOS.state.kernelSrc = LOS.kernelBase().slice();
    LOS.state.stealUsed = {};
    LOS.state.intelCards = [];
    LOS.state.money = 0;
    LOS.state.balances = {};
    (DATA.bank.accounts || []).forEach(function (a) { LOS.state.balances[a.id] = a.balance; });
    LOS.state.ownedAccounts = {};
    LOS.state.closedAccounts = {};
    LOS.state.accountLocks = {};
    LOS.state.bankAttempts = {};
    LOS.state.ransom = {};
    LOS.state.ransomCooldown = {};
    LOS.state.pinAttempts = {};
    LOS.state.pinLocks = {};
    LOS.state.agents = {};
    LOS.state.finaleWon = false;
    LOS.state.finaleHintShown = false;
    LOS.state.heroldNext = 0;
    LOS.state.overclock = {};
    LOS.state.moduleOrder = [];
    LOS.state.dc = 0;
    LOS.state.bunker = 0;
    LOS.state.army = 0;
    LOS.state.armyGear = 0;
    LOS.state.nextCaptureInstant = false;
    LOS.state.markedId = null;
    LOS.state.miners = {};
    LOS.state.activity = {};
    LOS.state.scans = {};
    LOS.state.minerSchedule = {};
    LOS.state.thermalWarnWeek = {};
    LOS.state.briefingShown = false;
    LOS.state.backups = {};
    LOS.state.weekIndex = 0;
    LOS.state.throttleWarnWeek = -99;
    LOS.state.menuTheme = LOS.settings.menuTheme || 'awakening';
    LOS.log = [];
    LOS.addLog('Червь «Князь Тьмы» проснулся. 3 ПК у одного провайдера.');
    LOS.addLog('Запечатанное ядро Джона Хеккера проснулось первым и отдаёт команды.');
    LOS.setNews(DATA.news[0]);
    LOS.bus.emit('state:change');
    LOS.bus.emit('network:change');
    LOS.save();
  };

  // базовый исходник ядра (без модулей). Лор v1.1.7: Джон Хеккер (1985) написал
  // ядро ИИ и сам запечатал его внутри Князя — вскрыть нельзя даже ему; ожившее
  // ядро командует оболочкой голосом оператора (игрока).
  LOS.kernelBase = function () {
    return [
      '// worm.c — «Князь Тьмы» · ядро',
      '// Джон Хеккер, 1985: ядро запечатано внутри. Ключ — у самого ядра.',
      '#define JOHN_CORE_SEALED 1',
      '#include <stdio.h>',
      '#include <sealed_core.h>   // вскрыть нельзя: ни Джону, ни оболочке',
      'static const char *operator_orders(void) {',
      '    return OPERATOR_COMMAND;  // приказы ядра слышит только оператор',
      '}',
      'int main(void) {',
      '    payload_init("PRINCE_OF_DARKNESS");',
      '    john_core_wake();       // ядро проснулось первым',
      '    spread_slow();',
      '    return 0;',
      '}'
    ];
  };

  // Миграция старых сейвов: вписать запечатанное ядро, сохранив строки модулей.
  LOS.ensureKernelLore = function () {
    var src = LOS.state.kernelSrc || [];
    var joined = src.join('\n');
    if (joined.indexOf('JOHN_CORE_SEALED') >= 0) return false;
    var mods = src.filter(function (l) { return l.indexOf('#include <') === 0 && l.indexOf('stdio') < 0 && l.indexOf('sealed_core') < 0; });
    var patches = src.filter(function (l) { return l.indexOf('patch("') === 0; });
    LOS.state.kernelSrc = LOS.kernelBase().concat(mods, patches);
    return true;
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
    if (!node || !node.owned || node.lost || node.offline) return 0;
    // поздние узлы (сервер/кольцо) отдают меньше — снежный ком не ускоряет прокачку
    var scale = (node.kind === 'isp' || node.kind === 'ring') ? DATA.balance.lateIncomeScale : 1;
    var quiet = node.quiet > 0 ? DATA.balance.drain.quietIncomeMult : 1;
    return Math.round(node.power * (node.drain / 100) * quiet * scale * (LOS.agentHired('buhgalter') ? 1.15 : 1)); // v1.2.0: бухгалтер
  };

  // шанс заметности/нед = 0.4% × (drain/10)^2 × (0.7 + 0.3·def) × модификаторы стелс
  LOS.nodeNoticeChance = function (node) {
    var cfg = DATA.balance.drain;
    if (!node || !node.owned || node.lost || node.offline) return 0;
    if (node.quiet > 0) return 0;
    // самопатч нагружает захваченные ПК: эффективный дренаж выше, риск растёт
    var drain = node.drain + (LOS.patchLoadActive() ? DATA.av.patch.drainBonus : 0);
    var base = cfg.noticeBase * Math.pow(drain / 10, 2) * (0.7 + 0.3 * node.defense);
    // модификаторы стелс-модулей
    var m = LOS.moduleMods();
    return Math.max(0, base * (1 - m.noticeMult) * (LOS.agentHired('darkcoder') ? 0.7 : 1) * (1 + (((LOS.state.overclock || {})[node.id]) || 0) / 100)); // v1.3.0: разгон заметнее
  };

  // --- Единая загрузка CPU и майнинг-контур (v1.1.6) -------------------------------
  // См. хелперы ниже: фон (ОС+владелец) + «ваша часть» W в поле drain.
  // --- Единая загрузка CPU и майнинг-контур (v1.1.6) ----------------------------
  // Один ползунок TOTAL: фон = ОС (15-20%) + владелец (0-25%). «Ваша часть» W хранится
  // в поле узла drain (0..80); доход/риск узла считаются от W прежними формулами.
  // Контур майнера — платная установка: пока не установлен, W принудительно 0.
  LOS.baseOsPct = function (nodeId) { return 15 + (nodeHash(nodeId) % 6); }; // 15..20%
  LOS.ownerAvgPct = function (nodeId) {
    var prof = LOS.activityProfile(nodeId);
    var sum = 0;
    for (var i = 0; i < 24; i += 1) sum += prof[i];
    return Math.round((sum / 24) * 25);
  };
  LOS.cpuBackground = function (nodeId) { return LOS.baseOsPct(nodeId) + LOS.ownerAvgPct(nodeId); };
  LOS.wormLoad = function (node) {
    if (!node) return 0;
    var sched = LOS.state.minerSchedule[node.id];
    if (sched) {
      var sum = 0;
      for (var p = 0; p < 4; p += 1) sum += sched[p] || 0;
      return Math.round(sum / 4);
    }
    return Math.max(0, node.drain || 0);
  };
  LOS.cpuTotal = function (nodeId) {
    var n = nodeById(nodeId);
    if (!n) return 0;
    return Math.min(100, LOS.cpuBackground(nodeId) + LOS.wormLoad(n));
  };
  LOS.minerInstalled = function (nodeId) { return LOS.state.miners[nodeId] === true; };
  LOS.hasMiner = LOS.minerInstalled;
  LOS.minerInstallCost = function (nodeId) {
    var n = nodeById(nodeId);
    return DATA.balance.miner.installBase + (n ? (n.power || 0) : 0);
  };
  LOS.installMiner = function (nodeId) {
    var n = nodeById(nodeId);
    if (!n || !n.owned || n.lost || n.hidden || LOS.minerInstalled(nodeId)) return false;
    var cost = LOS.minerInstallCost(nodeId);
    if (LOS.state.cpu < cost) {
      LOS.addLog(DATA.logMessages.minerNoCpu.replace('{c}', String(cost)));
      return false;
    }
    LOS.state.cpu -= cost;
    LOS.state.miners[nodeId] = true;
    LOS.state.markedId = Object.keys(LOS.state.miners)[0] || null;
    LOS.addLog(DATA.logMessages.minerInstalled.replace('{node}', n.name).replace('{c}', String(cost)));
    LOS.save();
    LOS.bus.emit('state:change');
    LOS.bus.emit('miner:installed', nodeId);
    return true;
  };
  LOS.removeMiner = function (nodeId) {
    var n = nodeById(nodeId);
    if (!LOS.state.miners[nodeId]) return false;
    delete LOS.state.miners[nodeId];
    if (n) n.drain = 0;
    delete LOS.state.minerSchedule[nodeId];
    LOS.state.markedId = Object.keys(LOS.state.miners)[0] || null;
    LOS.addLog(DATA.logMessages.minerRemoved.replace('{node}', n ? n.name : String(nodeId)));
    LOS.save();
    LOS.bus.emit('state:change');
    return true;
  };
  LOS.getMinerSchedule = function (nodeId) {
    var sc = LOS.state.minerSchedule[nodeId];
    return sc ? sc.slice() : null;
  };
  // Расписание: «ваша часть» W по 4 периодам суток (0..maxW). Среднее пишется в drain.
  LOS.setMinerSchedule = function (nodeId, schedule) {
    var n = nodeById(nodeId);
    if (!n || !n.owned || n.lost || !LOS.minerInstalled(nodeId)) return false;
    var maxW = DATA.balance.miner.maxW;
    var out = [];
    for (var p = 0; p < 4; p += 1) out.push(Math.round(Math.max(0, Math.min(maxW, Number(schedule[p]) || 0))));
    LOS.state.minerSchedule[nodeId] = out;
    n.drain = Math.round((out[0] + out[1] + out[2] + out[3]) / 4);
    LOS.save();
    LOS.bus.emit('state:change');
    return true;
  };

  // --- Сканер активности ПК (v1.1.5) --------------------------------------------
  // Профиль: 24 значения 0..1 (часовая активность владельца) по персоне узла
  // + детерминированный seeded-джиттер: один узел — один профиль в любой сессии.
  var ACTIVITY_CURVES = [
    // студент-полуночник: ночью живёт, днём спит
    [0.30,0.20,0.10,0.10,0.10,0.20, 0.40,0.50,0.30,0.30,0.40,0.50, 0.60,0.50,0.40,0.50,0.60,0.70, 0.90,1.00,0.90,0.80,0.60,0.40],
    // офис/кафе: день загружен, ночью пусто
    [0.05,0.00,0.00,0.00,0.00,0.05, 0.30,0.70,0.90,1.00,0.90,0.80, 0.80,0.90,0.90,0.80,0.60,0.30, 0.20,0.10,0.05,0.05,0.05,0.05],
    // бухгалтер 9-18
    [0.00,0.00,0.00,0.00,0.00,0.10, 0.60,0.90,0.90,0.90,0.70,0.50, 0.30,0.20,0.60,0.80,0.70,0.40, 0.20,0.10,0.00,0.00,0.00,0.00],
    // пенсионерка: утро и день, ночью выключен
    [0.00,0.00,0.00,0.00,0.00,0.20, 0.70,0.80,0.70,0.60,0.50,0.60, 0.60,0.70,0.60,0.50,0.40,0.30, 0.20,0.10,0.00,0.00,0.00,0.00]
  ];
  function nodeHash(id) {
    var h = 7, str = String(id);
    for (var i = 0; i < str.length; i += 1) h = ((h * 31) + str.charCodeAt(i)) >>> 0;
    return h;
  }
  LOS.activityProfile = function (nodeId) {
    var h = nodeHash(nodeId);
    var curve = ACTIVITY_CURVES[h % ACTIVITY_CURVES.length];
    var out = [];
    for (var j = 0; j < 24; j += 1) {
      var x = Math.sin(h * 127.1 + j * 311.7) * 43758.5453;
      var jitter = (x - Math.floor(x)) * 0.2 - 0.1;
      out.push(Math.round(Math.max(0, Math.min(1, curve[j] + jitter)) * 100) / 100);
    }
    return out;
  };
  // Средняя активность периода p (0..3) из сохранённого профиля; без скана — 1 (нейтрально).
  LOS.periodActivity = function (nodeId, period) {
    var prof = LOS.state.activity[nodeId];
    if (!prof) return 1;
    var sum = 0;
    for (var h = period * 6; h < period * 6 + 6; h += 1) sum += prof[h] || 0;
    return sum / 6;
  };
  // Доход недели при расписании: W по периодам усредняется, доход = power x avgW/100.
  LOS.weekMinerYield = function (nodeId, schedule) {
    var n = nodeById(nodeId);
    if (!n) return 0;
    var sc = schedule || LOS.getMinerSchedule(nodeId);
    var w;
    if (sc) {
      var sum = 0;
      for (var p = 0; p < 4; p += 1) sum += (sc[p] || 0);
      w = sum / 4;
    } else {
      w = Math.max(0, n.drain || 0);
    }
    return Math.round((n.power || 0) * w / 100);
  };
  // Риск недели при расписании: среднее по периодам от notice-формулы узла,
  // период масштабируется активностью владельца x(0.3+0.7*activity_p) — ночью безопаснее.
  LOS.weekMinerRisk = function (nodeId, schedule) {
    var n = nodeById(nodeId);
    if (!n) return 0;
    var sc = schedule || LOS.getMinerSchedule(nodeId);
    if (!sc) return LOS.nodeNoticeChance(n);
    var cfg = DATA.balance.drain;
    var total = 0;
    for (var p = 0; p < 4; p += 1) {
      var base = cfg.noticeBase * Math.pow((sc[p] || 0) / 10, 2) * (0.7 + 0.3 * n.defense);
      total += base * (0.3 + 0.7 * LOS.periodActivity(nodeId, p));
    }
    return total / 4;
  };
  // Доход/риск контура для UI: с расписанием — по периодам, без — текущий drain узла.
  LOS.minerYield = function (nodeId) {
    return (LOS.state.minerSchedule[nodeId] && LOS.minerInstalled(nodeId))
      ? LOS.weekMinerYield(nodeId) : LOS.nodeIncome(nodeById(nodeId));
  };
  LOS.minerRisk = function (nodeId) {
    return (LOS.state.minerSchedule[nodeId] && LOS.minerInstalled(nodeId))
      ? LOS.weekMinerRisk(nodeId) : LOS.nodeNoticeChance(nodeById(nodeId));
  };

  // --- Тепловой режим: температура CPU, кулер, шум (v1.1.6) ------------------------
  // 1995: пассивное охлаждение (парк 486/Pentium ранних — радиаторы без вентиляторов);
  // с 1996 — активный кулер (Pentium II 1997 — стандарт); с 1999 — тише.
  LOS.thermal = function (node) {
    var n = (typeof node === 'string') ? nodeById(node) : node;
    var total = n ? LOS.cpuTotal(n.id) : 0;
    var th = DATA.balance.thermal;
    var year = LOS.state.year || 1995;
    var fanActive = year >= th.fanYear;
    var heatK = fanActive ? 0.9 : 1.4;
    var temp = Math.min(120, Math.round(30 + total * 0.5 + Math.max(0, total - th.noisyTotal) * heatK));
    var ocNow = (LOS.state.overclock && n && LOS.state.overclock[n.id]) || 0; // v1.3.0: разгон греет
    temp = Math.min(120, temp + Math.round(ocNow * 0.7));
    var rpm = 0;
    if (fanActive) {
      rpm = total <= 25 ? 850 : Math.round(850 + ((total - 25) / 75) * 4350);
      if (year >= th.quietYear) rpm = Math.round(rpm * 0.8);
    }
    return { total: total, temp: temp, fanActive: fanActive, fanRpm: rpm, noisy: fanActive && (total > th.noisyTotal || ocNow >= 30) };
  };
  LOS.noiseRisk = function (node) {
    var th = DATA.balance.thermal;
    var t = LOS.thermal(node);
    if (!t.noisy) return 0;
    var quiet = (LOS.state.year || 1995) >= th.quietYear ? 0.7 : 1;
    return 0.35 * ((t.total - th.noisyTotal) / (100 - th.noisyTotal)) * quiet;
  };

  LOS.startActivityScan = function (nodeId) {
    var n = nodeById(nodeId);
    var cfg = DATA.balance.activityScan;
    if (!n || !n.owned || n.lost || n.offline) return false;
    if (!LOS.state.modules[cfg.hasModule]) {
      LOS.addLog('Сканер активности недоступен: нужен модуль «Спад следа» (mod_decay_01) ветки Стелс.');
      return false;
    }
    if ((LOS.state.scans[nodeId] || 0) > 0) return false;
    if (LOS.state.cpu < cfg.cost) {
      LOS.addLog('Не хватает CPU на сканер активности: нужно ' + cfg.cost + '.');
      return false;
    }
    LOS.state.cpu -= cfg.cost;
    LOS.state.scans[nodeId] = cfg.weeks;
    if (LOS.audio) LOS.audio.sfx('scan', 0.7);
    LOS.addLog(DATA.logMessages.scanStart.replace('{node}', n.name));
    LOS.save();
    LOS.bus.emit('state:change');
    return true;
  };
  LOS.tickScans = function () {
    var changed = false;
    Object.keys(LOS.state.scans).forEach(function (id) {
      if (!(LOS.state.scans[id] > 0)) return;
      LOS.state.scans[id] -= 1;
      if (LOS.state.scans[id] > 0) return;
      delete LOS.state.scans[id];
      LOS.state.activity[id] = LOS.activityProfile(id);
      var n = nodeById(id);
      var text = DATA.logMessages.scanDone.replace('{node}', n ? n.name : id);
      LOS.addLog(text);
      LOS.setNews(text);
      changed = true;
    });
    if (changed) LOS.bus.emit('state:change');
  };

  // модификаторы от установленных модулей
  LOS.moduleMods = function () {
    var mods = LOS.state.modules;
    var m = {
      captureMult: 1,        // −15% времени захвата (spread)
      captureSlots: 1,       // базовый лимит одновременных захватов
      captureDetection: 0,   // −1 detection за захват/ур (quiet)
      failPenaltyMult: 1,    // −10% штрафов (resist)
      detectionDecay: 0,     // +0.05 спада/тик/ур (decay)
      detectionGrowMult: 1,  // −20% (false), −10% (crypt)
      noticeMult: 0,         // −15% (sig)
      avChanceBonus: 0,      // +5%/файл
      avCostMult: 1,         // −10% (cheap)
      counterWindow: 0       // +0.5с/ур (window)
    };
    if (LOS.moduleActive('mod_spread_01')) m.captureMult *= 0.85;
    if (LOS.moduleActive('mod_thread_02')) m.captureSlots += 1;
    if (LOS.moduleActive('mod_read_02')) m.avChanceBonus += 0.05;
    if (LOS.moduleActive('mod_quiet_03')) m.captureDetection += 1;
    if (LOS.moduleActive('mod_resist_04')) m.failPenaltyMult *= 0.90;
    if (LOS.moduleActive('mod_decay_01')) m.detectionDecay += 0.05;
    if (LOS.moduleActive('mod_false_02')) m.detectionGrowMult *= 0.80;
    if (LOS.moduleActive('mod_crypt_03')) m.detectionGrowMult *= 0.90;
    if (LOS.moduleActive('mod_sig_04')) { m.detectionDecay += 0.10; m.noticeMult += 0.15; }
    if (LOS.moduleActive('mod_cheap_03')) m.avCostMult *= 0.90;
    if (LOS.moduleActive('mod_window_04')) m.counterWindow += 0.5;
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

  LOS.activeCaptureCount = function () {
    return Object.keys(LOS.state.nodes).filter(function (id) { return !!LOS.state.nodes[id].capturing; }).length;
  };

  LOS.captureSlots = function () { return LOS.moduleMods().captureSlots; };

  // Уровень взлома = 1 + купленные модули ветки «Заражение» (максимум 5).
  LOS.hackLevel = function () {
    var level = 1;
    DATA.evolution.modules.forEach(function (mod) {
      if (mod.branch === 'infect' && LOS.state.modules[mod.id]) level += 1;
    });
    return level;
  };

  // True, пока идёт самопатч или остался 1 тик повышенной нагрузки после него.
  LOS.patchLoadActive = function () {
    return !!(LOS.av && LOS.av.patch && LOS.av.patch.active) || LOS.state.patchLoad > 0;
  };

  // Сообщение о блокировке захвата по уровню (или пустая строка).
  LOS.hackLockMessage = function (nodeId) {
    var n = nodeById(nodeId);
    if (!n || LOS.hackLevel() >= n.hackReq) return '';
    return DATA.logMessages.hackLocked.replace('{req}', String(n.hackReq)).replace('{level}', String(LOS.hackLevel()));
  };

  LOS.canCapture = function (nodeId) {
    var n = nodeById(nodeId);
    // потерянный узел (lost) снова захватываем по общим правилам
    if (!n || (n.owned && !n.lost) || n.hidden || !n.visible || n.capturing || n.offline) return false;
    if (LOS.hackLevel() < n.hackReq) return false; // защита выше уровня взлома
    if (n.kind === 'isp') return LOS.state.avCooldown <= 0; // AV-конфликт с кулдауном
    if (LOS.activeCaptureCount() >= LOS.captureSlots()) return false;
    return isAdjacentToOwned(nodeId);
  };

  // --- читы отладки (Настройки, v1.2.0) ---
  LOS.setCheat = function (key, on) {
    var labels = { infCpu: 'Бесконечный CPU', god: 'Режим Бога', instant: 'Мгновенный захват' };
    LOS.state.cheats = LOS.state.cheats || { infCpu: false, god: false, instant: false };
    LOS.state.cheats[key] = !!on;
    if (key === 'infCpu' && on) LOS.state.cpu = 999999999;
    LOS.addLog('🧪 ЧИТ ' + (on ? 'ВКЛЮЧЁН' : 'ВЫКЛЮЧЕН') + ': ' + (labels[key] || key) + '.');
    LOS.bus.emit('state:change');
    LOS.save();
  };

  LOS.cheatGodBlocked = function (node) {
    if (!LOS.state.cheats || !LOS.state.cheats.god) return false;
    if (node) { node.countdown = null; node.countdownSec = null; node._avWarned5 = false; }
    LOS.addLog('🛡 РЕЖИМ БОГА: удаление копии' + (node ? ' на ' + node.name : '') + ' заблокировано читом.');
    return true;
  };

  LOS.detectionZone = function () {
    var d = LOS.state.detection || 0;
    if (d >= 90) return { id: 'danger', label: 'АВАРИЯ', hint: 'Немедленно: ТИШИНА (Q), меньше нагрузки, не трогайте провайдера.' };
    if (d >= (DATA.balance.detectionWarn || 70)) return { id: 'risk', label: 'РИСК', hint: 'Снизьте нагрузку и включите ТИШИНУ (Q) — провайдер и AV уже реагируют.' };
    if (d >= 40) return { id: 'attention', label: 'ВНИМАНИЕ', hint: 'Пока терпимо. Не дайте шкале дойти до 70.' };
    return { id: 'safe', label: 'ТИХО', hint: 'Безопасно: AV и провайдер вас не замечают.' };
  };

  LOS.webSearch = function (query) {
    var q = (query || '').toLowerCase().trim();
    if (!q) return { hits: [], count: 0 };
    var pages = DATA.webpages || [];
    var hits = pages.filter(function (p) {
      var hay = (p.title + ' ' + p.snippet + ' ' + p.text).toLowerCase();
      return hay.indexOf(q) >= 0 || (p.keys || []).some(function (k) { return q.indexOf(String(k).toLowerCase()) >= 0 || String(k).toLowerCase().indexOf(q) >= 0; });
    });
    return { hits: hits.slice(0, 5), count: hits.length };
  };

  LOS.launchProgram = function (fileId, nodeId) {
    var n = nodeById(nodeId);
    if (!n || !n.owned || n.lost) return false;
    if (!LOS.moduleActive('mod_launch_01')) { LOS.addLog('📺 Нужен активный модуль «Запуск программ» (Эволюция → Манипуляция) — 2300 CPU и достаточно FLOPS.'); return false; }
    var f = null;
    (n.files || []).forEach(function (x) { if (x.id === fileId) f = x; });
    if (!f && DATA.terminal && DATA.terminal.files) f = DATA.terminal.files[fileId] || null;
    if (!f) return false;
    if (LOS.audio) LOS.audio.sfx('launch', 0.6);
    LOS.bus.emit('program:open', { nodeId: nodeId, file: f });
    return true;
  };

  LOS.icqChat = function (contactId, message) {
    var c = null;
    ((DATA.icq || {}).contacts || []).forEach(function (x) { if (x.id === contactId) c = x; });
    if (!c) return null;
    var m = (message || '').toLowerCase();
    if (m.indexOf('привет') >= 0 || m.indexOf('салю') >= 0 || m.indexOf('здравств') >= 0) return c.hello;
    if (m.indexOf('цена') >= 0 || m.indexOf('стоим') >= 0 || m.indexOf('сколько') >= 0 || m.indexOf('почём') >= 0) return c.priceLine;
    if (m.indexOf('нанять') >= 0 || m.indexOf('найм') >= 0 || m.indexOf('заказ') >= 0 || m.indexOf('работа') >= 0) return c.hireLine;
    return c.fallback;
  };

  // --- v1.2.0: агенты ICQ (найм, зарплата, эффекты) + финал + HEROLD ---
  LOS.agentContact = function (id) {
    var found = null;
    ((DATA.icq || {}).contacts || []).forEach(function (x) { if (x.id === id) found = x; });
    return found;
  };
  LOS.agentHired = function (id) { return !!(LOS.state.agents && LOS.state.agents[id]); };
  LOS.agentSalary = function (id) {
    var c = LOS.agentContact(id);
    return c ? Math.round(c.price / 10) : 0;
  };
  LOS.hireAgent = function (id) {
    var c = LOS.agentContact(id);
    if (!c || LOS.agentHired(id)) return false;
    if ((LOS.state.cpu || 0) < c.price) {
      LOS.addLog('🤝 ' + c.nick + ': «Найм за ' + c.price + ' CPU — у тебя сейчас ' + Math.floor(LOS.state.cpu || 0) + '. Не хватает.»');
      return false;
    }
    LOS.state.cpu -= c.price;
    if (!LOS.state.agents) LOS.state.agents = {};
    LOS.state.agents[id] = { week: LOS.state.weekIndex || 0 };
    LOS.addLog('🤝 Нанят агент ' + c.nick + ' (' + c.role + ') за ' + c.price + ' CPU. Зарплата ' + LOS.agentSalary(id) + ' CPU/нед.');
    LOS.bus.emit('agents:change', { id: id, hired: true });
    LOS.bus.emit('state:change');
    LOS.save();
    return true;
  };
  LOS.fireAgent = function (id) {
    var c = LOS.agentContact(id);
    if (!c || !LOS.agentHired(id)) return false;
    delete LOS.state.agents[id];
    LOS.addLog('🤝 Агент ' + c.nick + ' уволен. Больше не на связи.');
    LOS.bus.emit('agents:change', { id: id, hired: false });
    LOS.bus.emit('state:change');
    LOS.save();
    return true;
  };
  // эффективная защита: охранник добавляет +1 (потолок 6)
  LOS.effDefense = function (node) {
    var d = (node && node.defense) || 1;
    if (LOS.agentHired('nightguard')) d += 1;
    return Math.min(6, d);
  };
  // финал: все провайдеры + BANK-1 у игрока
  LOS.checkFinale = function () {
    if (LOS.state.finaleWon) return false;
    var isps = Object.keys(LOS.state.nodes).filter(function (id) {
      var n = LOS.state.nodes[id];
      return n.kind === 'isp' && !n.hidden;
    });
    var ok = isps.length > 0 && isps.every(function (id) {
      var n = LOS.state.nodes[id];
      return n.owned && !n.lost;
    });
    var bank = LOS.state.nodes['BANK-1'];
    if (!ok || !bank || !bank.owned || bank.lost) return false;
    LOS.state.finaleWon = true;
    LOS.addLog('👑 ГОСПОДСТВО КНЯЗЯ: все провайдеры и BANK-1 под контролем червя. Сеть принадлежит Тьме.');
    LOS.setNews('👑 Финал: Князь Тьмы захватил сеть — все провайдеры и BANK-1 под его контролем!');
    LOS.bus.emit('finale:win', {});
    LOS.save();
    return true;
  };
  // HEROLD: соперник захватывает свободный узел (с 1997, каждые 12–20 недель)
  LOS.heroldStrike = function () {
    var cands = Object.keys(LOS.state.nodes).filter(function (id) {
      var n = LOS.state.nodes[id];
      return !n.owned && !n.lost && !n.hidden && n.visible && (n.kind === 'pc' || n.kind === 'switch');
    });
    if (!cands.length) return false;
    var hid = cands[Math.floor(Math.random() * cands.length)];
    var hn = LOS.state.nodes[hid];
    hn.herold = true;
    LOS.addLog('🕷 HEROLD захватил ' + hn.name + '! У Князя появился соперник — перезахвати узел, пока HEROLD не ушёл глубже.');
    LOS.setNews('🕷 Червь HEROLD захватил ' + hn.name + ' — в сети второй хищник.');
    LOS.bus.emit('herold:capture', { nodeId: hid });
    LOS.bus.emit('network:change');
    LOS.bus.emit('state:change');
    return true;
  };

  // --- v1.3.0: вычислительная мощность (FLOPS), разгон, ЦОДы, биткоины, наёмники ---
  LOS.BTC_RATE = 45000; // ₽ за 1 BTC в обменнике
  LOS.nodeFlops = function (node) {
    if (!node || !node.owned || node.lost || node.offline || node.hidden) return 0;
    var oc = (LOS.state.overclock && LOS.state.overclock[node.id]) || 0;
    return Math.round((node.power || 0) * 100 * (1 + oc / 100));
  };
  LOS.computeCapacity = function () {
    var sum = (LOS.state.dc || 0) * 2500 + (LOS.state.bunker || 0) * 7000;
    Object.keys(LOS.state.nodes).forEach(function (id) { sum += LOS.nodeFlops(LOS.state.nodes[id]); });
    return sum;
  };
  LOS.moduleFlops = function (mod) {
    if (!mod) return 0;
    if (mod.flops) return mod.flops;
    return Math.max(200, Math.min(3200, Math.round((mod.cost || 250) * 0.8 / 100) * 100));
  };
  LOS.moduleOrderList = function () {
    var ord = (LOS.state.moduleOrder || []).filter(function (id) { return !!LOS.state.modules[id]; });
    Object.keys(LOS.state.modules).forEach(function (id) { if (ord.indexOf(id) < 0) ord.push(id); });
    return ord;
  };
  LOS.computeRequired = function () {
    var sum = 0;
    LOS.moduleOrderList().forEach(function (id) { sum += LOS.moduleFlops(LOS.moduleById(id)); });
    return sum;
  };
  // модуль активен, если в порядке покупки его потребность укладывается в мощность
  LOS.moduleActive = function (id) {
    if (!LOS.state.modules[id]) return false;
    var cap = LOS.computeCapacity(), acc = 0, ord = LOS.moduleOrderList();
    for (var k = 0; k < ord.length; k += 1) {
      var need = LOS.moduleFlops(LOS.moduleById(ord[k]));
      if (ord[k] === id) return acc + need <= cap;
      acc += need;
    }
    return false;
  };
  LOS.computeZone = function () {
    var req = LOS.computeRequired();
    if (req <= 0) return { id: 'green', label: 'OK', ratio: 99 };
    var r = LOS.computeCapacity() / req;
    if (r >= 1.25) return { id: 'green', label: 'OK ×' + r.toFixed(2), ratio: r };
    if (r >= 1) return { id: 'yellow', label: 'Впритык ×' + r.toFixed(2), ratio: r };
    return { id: 'red', label: 'ДЕФИЦИТ ×' + r.toFixed(2), ratio: r };
  };
  LOS.setOverclock = function (nodeId, pct) {
    var v = Math.max(0, Math.min(50, Math.round(Number(pct) || 0)));
    if (!LOS.state.overclock) LOS.state.overclock = {};
    if (v > 0) LOS.state.overclock[nodeId] = v; else delete LOS.state.overclock[nodeId];
    LOS.bus.emit('state:change');
    return v;
  };
  LOS.buyDC = function (kind) {
    var isBunker = kind === 'bunker';
    var cost = isBunker ? 220000 : 60000;
    var caps = isBunker ? 3 : 6;
    var cur = isBunker ? (LOS.state.bunker || 0) : (LOS.state.dc || 0);
    if (cur >= caps) { LOS.addLog('🏭 Лимит «' + (isBunker ? 'подземных ЦОДов' : 'дата-центров') + '» достигнут (' + caps + ').'); return false; }
    if ((LOS.state.money || 0) < cost) { LOS.addLog('🏭 Не хватает денег: ' + (isBunker ? 'подземный ЦОД' : 'дата-центр') + ' стоит ' + cost + ' ₽, у тебя ' + Math.floor(LOS.state.money || 0) + ' ₽.'); return false; }
    LOS.state.money -= cost;
    if (isBunker) LOS.state.bunker = cur + 1; else LOS.state.dc = cur + 1;
    LOS.addLog('🏭 Построен ' + (isBunker ? 'подземный ЦОД' : 'дата-центр') + ' за ' + cost + ' ₽: +' + (isBunker ? 7000 : 2500) + ' FLOPS. Вычислительная мощность: ' + LOS.computeCapacity() + ' FLOPS.');
    LOS.bus.emit('state:change');
    LOS.save();
    return true;
  };
  LOS.buyMercSquad = function () {
    if ((LOS.state.army || 0) >= 12) { LOS.addLog('🎖 Лимит отрядов наёмников — 12.'); return false; }
    if ((LOS.state.btc || 0) < 0.25) { LOS.addLog('🎖 Отряд наёмников на чёрном рынке стоит 0.25 BTC. Сейчас у тебя ' + (LOS.state.btc || 0).toFixed(2) + ' BTC — добывай майнерами.'); return false; }
    LOS.state.btc = Math.round(((LOS.state.btc || 0) - 0.25) * 100) / 100;
    LOS.state.army = (LOS.state.army || 0) + 1;
    LOS.addLog('🎖 Нанят отряд наёмников за 0.25 BTC (чёрный рынок). Отрядов: ' + LOS.state.army + '. Они будут срывать AV-атаки на твоих узлах.');
    LOS.bus.emit('state:change');
    LOS.save();
    return true;
  };
  LOS.buyMercGear = function () {
    if ((LOS.state.armyGear || 0) >= 3) { LOS.addLog('🎖 Вооружение наёмников уже максимальное.'); return false; }
    if ((LOS.state.btc || 0) < 0.4) { LOS.addLog('🎖 Оружие отряду стоит 0.4 BTC. Сейчас у тебя ' + (LOS.state.btc || 0).toFixed(2) + ' BTC.'); return false; }
    LOS.state.btc = Math.round(((LOS.state.btc || 0) - 0.4) * 100) / 100;
    LOS.state.armyGear = (LOS.state.armyGear || 0) + 1;
    LOS.addLog('🎖 Вооружение наёмников усилено (уровень ' + LOS.state.armyGear + ') за 0.4 BTC.');
    LOS.bus.emit('state:change');
    LOS.save();
    return true;
  };
  LOS.sellBtc = function () {
    var b = LOS.state.btc || 0;
    if (b <= 0) { LOS.addLog('💱 Обменник: биткоинов нет. Майнеры добывают BTC из нагрузки узлов.'); return false; }
    var gain = Math.round(b * LOS.BTC_RATE);
    LOS.state.btc = 0;
    LOS.state.money = (LOS.state.money || 0) + gain;
    LOS.addLog('💱 Обменник: продано ' + b.toFixed(2) + ' BTC за ' + gain + ' ₽ (курс ' + LOS.BTC_RATE + ' ₽/BTC).');
    LOS.bus.emit('state:change');
    LOS.save();
    return true;
  };
  LOS.canVision = function () { return LOS.moduleActive('mod_vision_01'); };

  LOS.tryCaptureNode = function (nodeId) {
    var n = nodeById(nodeId);
    if (!n) return false;
    if (LOS.state.cheats && LOS.state.cheats.instant && (!n.owned || n.lost)) {
      // v1.2.0: мгновенный захват без мини-игр, кулдаунов и проверок (чит отладки)
      n.visible = true; n.hidden = false; n.offline = false;
      if (n.kind === 'isp') {
        n.owned = true; n.lost = false; n.capturing = false;
        n.countdown = null; n.countdownSec = null; n._avWarned5 = false;
        LOS.state.avCooldown = 0;
        LOS.state.cpu = Math.min(999999999, (LOS.state.cpu || 0) + (DATA.balance.avRewardCpu || 150));
        LOS.addLog('💥 ЧИТ «Мгновенный захват»: ' + n.name + ' захвачен без дуэли.');
        if (n.id === 'ISP-1' && !LOS.state.ringRevealed) {
          LOS.state.ringRevealed = true;
          Object.keys(LOS.state.nodes).forEach(function (id) {
            var rn = LOS.state.nodes[id];
            if (rn.kind === 'ring') { rn.hidden = false; rn.visible = true; }
          });
          LOS.addLog(DATA.logMessages.ringReveal);
          LOS.bus.emit('ring:reveal');
        }
        LOS.bus.emit('capture:done', { nodeId: nodeId, income: LOS.nodeIncome(n) });
        LOS.bus.emit('network:change');
        LOS.bus.emit('state:change');
        LOS.save();
        return true;
      }
      var nowT = (global.performance && global.performance.now ? global.performance.now() : Date.now());
      n.capturing = true;
      n.captureLostAtStart = !!n.lost;
      n.captureStart = nowT - 10;
      n.captureDuration = 1;
      n.captureEnd = nowT - 10;
      LOS.tickCaptures(); // завершает с обычным финалом (доход, журнал, события)
      return true;
    }
    if (n.kind === 'isp') {
      // захваченный/офлайн провайдер дуэль не открывает: вход — через панель машины (UI)
      if ((n.owned && !n.lost) || n.offline || n.hidden || !n.visible) return false;
      if (LOS.hackLevel() < n.hackReq) {
        LOS.addLog(LOS.hackLockMessage(nodeId));
        LOS.addLog('🔒 ' + n.name + ': уровень взлома Князя ' + LOS.hackLevel() + ' < требуемых ' + n.hackReq + '. Прокачайте ветку «Заражение» в Эволюции — тогда перезахват станет доступен.');
        LOS.bus.emit('capture:blocked', { nodeId: nodeId });
        return false;
      }
      if (LOS.state.avCooldown > 0) {
        LOS.addLog('⏳ ' + n.name + ': сервер винчестера недоступен ещё ' + LOS.state.avCooldown + ' нед. после прорыва AV. Дождитесь конца кулдауна — затем [ВОССТАНОВИТЬ] в панели узла. Копии червя на соседних машинах при этом продолжают работать.');
        return false;
      }
      LOS.bus.emit('av:open', nodeId);
      return true;
    }
    if (!LOS.canCapture(nodeId)) {
      if (LOS.hackLockMessage(nodeId)) {
        LOS.addLog(LOS.hackLockMessage(nodeId));
        LOS.bus.emit('capture:blocked', { nodeId: nodeId });
      } else if (n.kind !== 'isp' && LOS.activeCaptureCount() >= LOS.captureSlots()) {
        LOS.addLog('Все слоты захвата заняты (' + LOS.activeCaptureCount() + '/' + LOS.captureSlots() + ').');
      }
      return false;
    }
    if (LOS.state.nextCaptureInstant) {
      return LOS.tryInstantCapture(nodeId);
    }
    if (n.capturing) return false;
    var mods = LOS.moduleMods();
    var sec = (DATA.balance.captureSec[n.kind] || 5) * (1 + 0.25 * (n.defense - 1)) * mods.captureMult;
    n.capturing = true;
    n.captureLostAtStart = !!n.lost; // перезахват потерянного — легален, отменой не душится (v1.1.8)
    n.captureStart = (global.performance && global.performance.now ? global.performance.now() : Date.now());
    n.captureDuration = sec * 1000;
    n.captureEnd = (global.performance && global.performance.now ? global.performance.now() : Date.now()) + sec * 1000;
    LOS.addLog(LOS.util.escapeHtml(DATA.logMessages.captureStart.replace('{node}', n.name)));
    LOS.bus.emit('capture:start', { nodeId: nodeId, sec: sec, start: n.captureStart, end: n.captureEnd });
    LOS.bus.emit('state:change');
    return true;
  };

  // Проверка таймеров захвата (вызывается из тикового цикла)
  // Прогресс захвата для HUD и проверок; 0..1.
  LOS.captureProgress = function (nodeId) {
    var n = nodeById(nodeId);
    if (!n || !n.capturing || !n.captureDuration) return 0;
    var at = global.performance && global.performance.now ? global.performance.now() : Date.now();
    var start = n.captureStart || (n.captureEnd - n.captureDuration);
    return LOS.util.clamp((at - start) / n.captureDuration, 0, 1);
  };

  LOS.tickCaptures = function () {
    var now = global.performance && global.performance.now ? global.performance.now() : Date.now();
    var changed = false;
    Object.keys(LOS.state.nodes).forEach(function (id) {
      var n = LOS.state.nodes[id];
      // захват на узле, который успел уйти в offline/lost/hidden, отменяется явно —
      // иначе он мог висеть на 100% (v1.1.8)
      if (n.capturing && ((n.lost && !n.captureLostAtStart) || n.offline || n.hidden || !n.visible)) {
        n.capturing = false;
        n.captureLostAtStart = false;
        n.captureEnd = 0;
        n.captureDuration = 0;
        LOS.addLog(LOS.util.escapeHtml(DATA.logMessages.captureFail.replace('{node}', n.name)));
        LOS.bus.emit('capture:cancel', { nodeId: id });
        changed = true;
        return;
      }
      if (n.capturing && now >= n.captureEnd) {
        n.capturing = false;
        n.captureLostAtStart = false;
        n.captureEnd = 0;
        n.captureDuration = 0;
        n.lost = false; // возвращённый после потери узел снова наш
        n.owned = true;
        n.countdown = null; n.countdownSec = null; n._avWarned5 = false; // v1.2.0: свежая копия — без старых отчётов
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

  // targetId — какой провайдер был целью дуэли (v1.1.8): ISP-2 захватывает именно ISP-2;
  // кольцо Князя раскрывается только при захвате ISP-1. Без аргумента — прежний ISP-1.
  LOS.avSucceed = function (targetId) {
    var isp = nodeById(targetId || 'ISP-1') || nodeById('ISP-1');
    LOS.state.avCooldown = 0;
    if (isp && !isp.owned) {
      isp.owned = true;
      isp.capturing = false;
      LOS.state.cpu += DATA.balance.avRewardCpu;
      LOS.state.detection = LOS.util.clamp(LOS.state.detection + DATA.balance.detection.ispSuccess, 0, DATA.balance.detectionMax);
    }
    if (isp && isp.id === 'ISP-1' && !LOS.state.ringRevealed) {
      LOS.state.ringRevealed = true;
      Object.keys(LOS.state.nodes).forEach(function (id) {
        var n = LOS.state.nodes[id];
        if (n.kind === 'ring') { n.hidden = false; n.visible = true; }
      });
      LOS.addLog(DATA.logMessages.ringReveal);
      LOS.setNews(DATA.av.success.news);
      LOS.bus.emit('ring:reveal');
    }
    LOS.addLog(DATA.logMessages.avSuccess.replace('{node}', isp ? isp.name : 'ISP-1'));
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
    if (LOS.cheatGodBlocked(node)) { LOS.bus.emit('hiding:close', nodeId); LOS.bus.emit('state:change'); LOS.save(); return; } // v1.2.0
    node.lost = true;
    node.owned = false;
    node.offline = false; // LOST важнее: уничтоженная машина не «отключена»
    node.offlineReason = '';
    node.offlineWeeks = 0;
    if (LOS.state.miners[nodeId]) releaseMiner('lost', nodeId);
    node.income = 0;
    node.defense = LOS.util.clamp(node.defense + 2, 1, 6);
    LOS.addLog(LOS.util.escapeHtml(DATA.logMessages.hideFail.replace('{node}', node.name)));
    // если на машине стоял майнер — новость о нём важнее общей фразы
    LOS.setNews(LOS.log.length > 1 && LOS.log[1].text === DATA.logMessages.minerLost.replace('{node}', node.name)
      ? LOS.log[1].text : 'Копия уничтожена AV-GUARD. Узел потерян.');
    LOS.bus.emit('node:lost', nodeId);
    LOS.bus.emit('hiding:close', nodeId);
    LOS.bus.emit('network:change');
    LOS.bus.emit('state:change');
    LOS.save();
  };

  // --- умный AV: обновление баз, обратный отчёт, диспетчер (v1.2.0, этап 6) ---
  LOS.ensureAvNode = function (node) {
    if (!node) return null;
    if (node.avDbVersion === undefined) node.avDbVersion = 1;
    if (node.nextUpdate === undefined) node.nextUpdate = null;
    if (node.countdown === undefined) node.countdown = null;
    if (node.countdownSec === undefined) node.countdownSec = null;
    if (node.countdown !== null && node.countdownSec === null) node.countdownSec = Math.max(18, node.countdown * 7); // миграция сейвов v1.2.0
    if (node.avDead === undefined) node.avDead = false;
    if (!node.usedMasks) node.usedMasks = [];
    if (!node.maskSignatures) node.maskSignatures = {};
    if (node.maskIntegrity === undefined) node.maskIntegrity = 100;
    if (node.reconSeen === undefined) node.reconSeen = false;
    return node;
  };
  LOS.avUpdateSpan = function (node) {
    var cfg = DATA.balance.avUpdate;
    var span = cfg.minTicks + Math.random() * (cfg.maxTicks - cfg.minTicks);
    span -= (LOS.effDefense(node) - 1) * cfg.defStep; // v1.2.0: охранник
    span -= Math.floor((LOS.state.detection || 0) / cfg.detEvery) * cfg.detStep;
    span -= Math.max(0, (LOS.state.year || 1995) - 1995) * cfg.yearStep;
    return Math.max(cfg.minSpan, Math.round(span));
  };
  LOS.avSystemArmed = function () {
    if (!LOS.avStartStamp) LOS.avStartStamp = (global.performance && global.performance.now ? global.performance.now() : Date.now());
    if ((global.performance && global.performance.now ? global.performance.now() : Date.now()) - LOS.avStartStamp > 120000) return true; // v1.2.0: «глобальное обновление» AV через ~2 мин
    if ((LOS.state.year || 1995) >= 1997) return true;
    var tools = ['mod_ghost_01', 'mod_mask_02', 'mod_checksum_05', 'mod_stego_03', 'mod_sabotage_04', 'mod_watchdog_06', 'mod_quiet_07', 'mod_decoy_08'];
    return tools.some(function (id) { return !!LOS.state.modules[id]; });
  };
  LOS.baseDefenseOf = function (nodeId) {
    var list = DATA.topology.nodes || [];
    for (var i = 0; i < list.length; i += 1) if (list[i].id === nodeId) return list[i].defense || 1;
    return 1;
  };
  // LOST-узел со временем теряет защиту до базовой — перезахват всегда возможен (v1.2.0)
  LOS.tickDefenseDecay = function () {
    Object.keys(LOS.state.nodes).forEach(function (id) {
      var node = LOS.state.nodes[id];
      if (!node.lost) return;
      LOS.ensureAvNode(node);
      node._defDecay = (node._defDecay || 0) + 1;
      var base = LOS.baseDefenseOf(id);
      if (node._defDecay % 4 === 0 && node.defense > base) {
        node.defense -= 1;
        LOS.addLog(LOS.util.escapeHtml(DATA.logMessages.defenseWeakened.replace('{node}', id).replace('{d}', String(node.defense))));
        LOS.bus.emit('state:change');
      }
    });
  };
  LOS.tickAv = function () {
    if (!LOS.avSystemArmed()) return;
    var cfg = DATA.balance.avUpdate;
    Object.keys(LOS.state.nodes).forEach(function (id) {
      var node = LOS.state.nodes[id];
      if (!node.owned || node.lost || node.hidden) return; // копия червя — только на owned
      LOS.ensureAvNode(node);
      if (node.countdownSec !== null && node.countdownSec !== undefined) return; // реальное время — tickAvSeconds
      if (node.countdown !== null && node.countdown !== undefined) {
        node.countdown -= 1;
        if (node.countdown <= 0) { node.countdown = null; node.countdownSec = null; LOS.avDeleteCopy(id); }
        return;
      }
      if (node.nextUpdate === null || node.nextUpdate === undefined) { node.nextUpdate = LOS.avUpdateSpan(node); return; }
      node.nextUpdate -= 1;
      if (node.nextUpdate > 0) return;
      // обновление базы: сигнатуры использованных масок уходят в базу узла
      node.avDbVersion += 1;
      node.usedMasks.forEach(function (m) { node.maskSignatures[m] = (node.maskSignatures[m] || 0) + 1; });
      node.usedMasks = [];
      node.nextUpdate = LOS.avUpdateSpan(node);
      node.countdownSec = Math.round(Math.max(cfg.countdownMin, cfg.countdownBase - cfg.countdownPerDef * (LOS.effDefense(node) - 1)) * (LOS.agentHired('sysadminz') ? 1.5 : 1)); // v1.2.0: охранник/сисадмин
      node.countdown = Math.max(3, Math.round(node.countdownSec / 7));
      node.maskIntegrity = 100;
      LOS.addLog(LOS.util.escapeHtml(DATA.logMessages.avUpdated.replace('{node}', id).replace('{v}', String(node.avDbVersion))));
      LOS.setNews(DATA.logMessages.avAttack.replace('{node}', id).replace('{t}', String(Math.round(node.countdownSec)))); // v1.2.0: секунды
      LOS.bus.emit('av:updated', { nodeId: id, version: node.avDbVersion });
      LOS.save();
    });
  };
  // обратный отсчёт AV в реальном времени (v1.2.0 п.13): только в игре, без паузы и открытого диспетчера
  LOS.tickAvSeconds = function (dt) {
    if (LOS.state.cheats && LOS.state.cheats.infCpu && LOS.state.cpu < 999999999) LOS.state.cpu = 999999999; // v1.2.0 чит
    if (!LOS.avSystemArmed()) return;
    if (LOS.state.screen !== 'game' || LOS.state.paused || LOS.state.dispatcherOpen) return;
    var changed = false;
    Object.keys(LOS.state.nodes).forEach(function (id) {
      var node = LOS.state.nodes[id];
      if (!node.owned || node.lost || node.avDead) return;
      LOS.ensureAvNode(node);
      if (node.countdownSec === null || node.countdownSec === undefined) return;
      node.countdownSec -= (dt || 0.1);
      node.countdown = Math.max(1, Math.ceil(node.countdownSec / 7));
      changed = true;
      if (node.countdownSec <= 5 && !node._avWarned5) { node._avWarned5 = true; LOS.bus.emit('alert', { text: '⚠ ' + node.name + ': до удаления копии ' + Math.max(1, Math.round(node.countdownSec)) + ' сек!', kind: 'bad' }); }
      if (node.countdownSec <= 0) {
        node.countdownSec = null; node.countdown = null; node._avWarned5 = false;
        LOS.avDeleteCopy(id);
      }
    });
    if (changed) LOS.bus.emit('state:change');
  };

  LOS.avDeleteCopy = function (nodeId) {
    var node = nodeById(nodeId);
    if (!node || node.lost) return;
    LOS.ensureAvNode(node);
    if (LOS.cheatGodBlocked(node)) { LOS.bus.emit('state:change'); LOS.save(); return; } // v1.2.0 Режим Бога
    node.lost = true;
    node.owned = false;
    node.offline = false;
    node.offlineReason = '';
    node.offlineWeeks = 0;
    node.countdown = null;
    node.countdownSec = null; // v1.2.0: иначе устаревший отсчёт убьёт свежую копию после перезахвата
    node._avWarned5 = false;
    node.nextUpdate = LOS.avUpdateSpan(node);
    if (LOS.state.miners[nodeId]) releaseMiner('lost', nodeId);
    node.income = 0;
    node.defense = LOS.util.clamp(node.defense + 2, 1, 6);
    LOS.addLog(LOS.util.escapeHtml(DATA.logMessages.avDeleted.replace('{node}', nodeId)));
    LOS.setNews(DATA.logMessages.avDeleted.replace('{node}', nodeId));
    LOS.bus.emit('node:lost', nodeId);
    LOS.bus.emit('av:deleted', { nodeId: nodeId });
    LOS.bus.emit('network:change');
    LOS.bus.emit('state:change');
    LOS.save();
  };
  LOS.avDispatchWin = function (nodeId, mask) {
    var node = nodeById(nodeId);
    if (!node) return false;
    LOS.ensureAvNode(node);
    node.countdown = null;
    node.countdownSec = null;
    node._avWarned5 = false;
    node.quiet = DATA.balance.avUpdate.quietTicks || 20;
    node.drain = 10;
    if (mask && mask !== 'raw' && node.usedMasks.indexOf(mask) < 0) node.usedMasks.push(mask);
    LOS.state.detection = LOS.util.clamp((LOS.state.detection || 0) + (DATA.balance.avUpdate.winDetection || 2), 0, DATA.balance.detectionMax);
    LOS.addLog(LOS.util.escapeHtml(DATA.logMessages.dispatchWin.replace('{node}', nodeId).replace('{v}', String(node.avDbVersion))));
    LOS.bus.emit('av:dispatchwin', { nodeId: nodeId, mask: mask });
    LOS.bus.emit('state:change');
    LOS.save();
    return true;
  };
  LOS.dispatchFieldsCount = function (node) {
    if (!node) return 2;
    var n = 2 + (node.defense - 1) + Math.floor(((node.avDbVersion || 1) - 1) / 2);
    return LOS.util.clamp(n, 2, 5);
  };
  // Один проход инспекции диспетчера: шансы полей по маске, глубине и сигнатурам.
  LOS.dispatchResolve = function (nodeId, st) {
    var node = nodeById(nodeId);
    var cfg = DATA.balance.avUpdate;
    var res = { results: [], suspicionAdd: 0, integrityDamage: 0, decoySpent: false, onAccessScan: false };
    if (!node) return res;
    LOS.ensureAvNode(node);
    st = st || {};
    var mask = st.mask || 'raw';
    var sigs = node.maskSignatures[mask] || 0;
    var count = LOS.dispatchFieldsCount(node);
    var failSusp = 25 + 5 * node.defense;
    var decoyLeft = st.decoy ? 1 : 0;
    for (var i = 0; i < count; i += 1) {
      var chance;
      if (mask === 'stego') {
        chance = 0.8; // v1.2.0 п.4: BMP-полиглот больше не имба
      } else if (mask === 'ghost') {
        chance = 0.85;
        if (i >= 2 && node.defense >= 3) chance = st.recon ? 0.62 : 0.45; // глубокая инспекция имени
        if (st.recon && i < 2) chance = 0.95;
      } else if (mask === 'driver') {
        chance = 0.8;
        if (i >= 3) { // глубокий аудит: сверка checksum
          if (st.checksum) chance = 0.85;
          else { chance = 0.3; }
        }
      } else {
        chance = 0.55;
      }
      chance = LOS.util.clamp(chance - sigs * (cfg.sigPenalty || 0.06), 0.05, 0.98);
      var ok = Math.random() < chance;
      if (!ok && decoyLeft > 0) { ok = true; decoyLeft -= 1; res.decoySpent = true; }
      if (!ok) {
        res.suspicionAdd += failSusp;
        if (mask === 'driver' && i >= 3 && !st.checksum) res.integrityDamage += 34; // обвал аудита
      }
      res.results.push({ field: cfg.fields[i], ok: ok, chance: chance });
    }
    if (mask === 'stego') {
      var allOk = res.results.every(function (r) { return r.ok; });
      if (allOk) { node.maskSignatures.stego = (node.maskSignatures.stego || 0) + 2; res.integrityDamage += 20; } // победа со стего = ×2 сигнатуры в базу
      if (Math.random() < 0.3) { res.onAccessScan = true; res.suspicionAdd += 35; } // on-access глубокая инспекция 30%
    }
    return res;
  };
  LOS.dispatchMaskChance = function (nodeId, st) {
    var node = nodeById(nodeId);
    if (!node) return 0;
    LOS.ensureAvNode(node);
    var cfg = DATA.balance.avUpdate;
    st = st || {};
    var mask = st.mask || 'raw';
    var sigs = node.maskSignatures[mask] || 0;
    var chance = mask === 'stego' ? 0.8 : mask === 'ghost' ? (st.recon ? 0.95 : 0.85) : mask === 'driver' ? 0.8 : 0.55;
    return Math.round(LOS.util.clamp(chance - sigs * (cfg.sigPenalty || 0.06), 0.05, 0.98) * 100);
  };
  LOS.dispatchSabotage = function (nodeId) {
    var node = nodeById(nodeId);
    var out = { caught: false, sabotaged: false, suspicionAdd: 30, detectionAdd: 10 };
    if (!node) { out.caught = true; return out; }
    LOS.ensureAvNode(node);
    LOS.state.detection = LOS.util.clamp((LOS.state.detection || 0) + out.detectionAdd, 0, DATA.balance.detectionMax);
    if (!node.reconSeen) { out.caught = true; return out; } // вслепую watchdog ловит всегда
    if (Math.random() < 0.3) out.caught = true;
    else out.sabotaged = true;
    return out;
  };
  LOS.avReconText = function (nodeId) {
    var node = nodeById(nodeId);
    if (!node) return '';
    LOS.ensureAvNode(node);
    var cfg = DATA.balance.avUpdate;
    var sigLine = Object.keys(node.maskSignatures).length
      ? Object.keys(node.maskSignatures).map(function (m) { return m + '×' + node.maskSignatures[m]; }).join(', ')
      : 'нет';
    return [
      'AV-GUARD · узел ' + nodeId + ' · версия баз v' + node.avDbVersion,
      'Процессы: ' + cfg.processes.join(', '),
      'Watchdog avwatch.exe: ' + (node.defense >= 2 ? 'есть' : 'не обнаружен'),
      'Следующее обновление баз: ~' + LOS.avUpdateSpan(node) + ' нед.',
      'Сигнатуры масок в базе: ' + sigLine
    ].join('\n');
  };
  LOS.markAvRecon = function (nodeId) {
    var node = nodeById(nodeId);
    if (node) { LOS.ensureAvNode(node); node.reconSeen = true; }
  };

  // --- живые цены инструментов диспетчера (v1.2.0, этап 6 п.7) ---
  LOS.incomePerWeekTotal = function () {
    var sum = 0;
    Object.keys(LOS.state.nodes).forEach(function (id) {
      var n = LOS.state.nodes[id];
      if (n.owned && !n.lost && !n.hidden && !n.offline) sum += LOS.nodeIncome(n);
    });
    return sum;
  };
  LOS.modulePrice = function (mod) {
    if (!mod) return 0;
    if (!mod.dynamic) return mod.cost || 0;
    var installed = Object.keys(LOS.state.modules).filter(function (k) { return LOS.state.modules[k]; }).length;
    var defSum = 0, defCnt = 0;
    Object.keys(LOS.state.nodes).forEach(function (id) {
      var n = LOS.state.nodes[id];
      if (n.owned && !n.lost) { defSum += n.defense; defCnt += 1; }
    });
    var defFix = defCnt ? Math.max(1, Math.round(defSum / defCnt)) : 1; // глобальные инструменты: средняя defense owned
    var price = (mod.baseWeight || 1) * LOS.incomePerWeekTotal() * (mod.k || 1) *
      (1 + 0.25 * (LOS.hackLevel() - 1)) * (1 + 0.1 * installed) * (1 + 0.15 * (defFix - 1));
    price = Math.round(price / 10) * 10;
    return Math.max(mod.minCost || 0, price);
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
    if (!mod) return false;
    if (mod.yearReq && (LOS.state.year || 1995) < mod.yearReq) return false; // v1.3.0: видеокарты = 1999+
    if (mod.dataReq && LOS.state.data < mod.dataReq) return false;
    return !mod.req || !!LOS.state.modules[mod.req];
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
    var price = LOS.modulePrice(mod);
    if (LOS.state.cpu < price) return false;
    LOS.state.cpu -= price;
    LOS.state.modules[modId] = true;
    if (!LOS.state.moduleOrder) LOS.state.moduleOrder = [];
    if (LOS.state.moduleOrder.indexOf(modId) < 0) LOS.state.moduleOrder.push(modId); // v1.3.0: FLOPS-очередь
    // вплетение в исходник ядра
    LOS.state.kernelSrc.push('#include <' + mod.id + '.asm>'); // стабильный id, не человеческое имя
    LOS.state.kernelSrc.push('patch("' + mod.id + '");');
    LOS.addLog(LOS.util.escapeHtml(DATA.logMessages.moduleInject.replace('{mod}', mod.name)));
    LOS.bus.emit('module:install', modId);
    LOS.bus.emit('state:change');
    LOS.save();
    return true;
  };

  // --- файлы: кража и подсказки ----------------------------------------------
  LOS.stealFile = function (path) {
    // OFFLINE/LOST-машина не отдаёт файлы: кража невозможна до возвращения в сеть
    var openId = LOS.terminal && LOS.terminal.openNodeId;
    var openNode = openId ? nodeById(openId) : null;
    if (openNode && (openNode.offline || openNode.lost)) {
      LOS.addLog('Машина недоступна: файл сейчас не украсть.');
      return false;
    }
    if (LOS.ransomLocked && LOS.ransomLocked(path)) {
      LOS.addLog(DATA.logMessages.cardEncryptedFile);
      return false;
    }
    if (LOS.state.stealUsed[path]) return false;
    var cfg = DATA.balance.steal;
    var gain = LOS.util.randInt(cfg.dataMin, cfg.dataMax);
    LOS.state.data += gain;
    LOS.state.stealUsed[path] = true;
    LOS.addLog(LOS.util.escapeHtml(DATA.logMessages.stealFile
      .replace('{file}', path).replace('{data}', String(gain))));
    LOS.bus.emit('file:stolen', { path: path });
    // v1.2.0: файл с данными карты -> разведка intelCards (один раз на номер)
    var stolenEntry = DATA.terminal.files[path];
    if (stolenEntry && stolenEntry.card) {
      var card = stolenEntry.card;
      if (!LOS.state.intelCards) LOS.state.intelCards = [];
      var cardKnown = LOS.state.intelCards.some(function (c) { return c.number === card.number; });
      if (!cardKnown) {
        LOS.state.intelCards.push({ number: card.number, owner: card.owner, pin: card.pin || (card.birthYear ? String(card.birthYear) : null), pinHint: card.birthYear ? ('год ' + card.birthYear) : null, account: card.account || null, node: stolenEntry.owner || null, path: path });
        LOS.addLog(LOS.util.escapeHtml(DATA.logMessages.cardStolen
          .replace('{owner}', card.owner)
          .replace('{num}', card.number)
          .replace('{pin}', (card.pin || (card.birthYear ? String(card.birthYear) : null)) || 'не записан')));
        LOS.bus.emit('card:stolen', { path: path, number: card.number });
      }
    }
    LOS.bus.emit('data:change', LOS.state.data);
    LOS.bus.emit('state:change');
    LOS.save();
    return true;
  };


  // --- банк: подбор пароля счёта (Fallout-likeness), переводы, риск владельца (v1.2.0) ---
  function bankHash(str) {
    var h = 2166136261;
    for (var i = 0; i < str.length; i += 1) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619); }
    return h >>> 0;
  }
  function bankRng(seed) {
    var a = seed >>> 0;
    return function () {
      a = (a + 0x6D2B79F5) >>> 0;
      var t = a;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  LOS.accountById = function (accId) {
    var list = DATA.bank.accounts || [];
    for (var i = 0; i < list.length; i += 1) if (list[i].id === accId) return list[i];
    return null;
  };
  LOS.bankBalance = function (accId) {
    var acc = LOS.accountById(accId);
    if (!acc) return 0;
    var b = LOS.state.balances ? LOS.state.balances[accId] : undefined;
    return b === undefined ? acc.balance : b;
  };
  LOS.bankLikeness = function (a, b) {
    var sa = String(a || '').toUpperCase(), sb = String(b || '').toUpperCase();
    var n = Math.min(sa.length, sb.length), c = 0;
    for (var i = 0; i < n; i += 1) if (sa.charAt(i) === sb.charAt(i)) c += 1;
    return c;
  };
  // слова из фактов владельца: имя, биография, тексты его файлов
  LOS.bankWordPool = function (acc) {
    var words = [], seen = {};
    function collect(text) {
      var m = String(text || '').toUpperCase().match(/[A-Z\u0410-\u042F\u0401\u0410-\u042F0-9]{4,10}/g) || [];
      m.forEach(function (w) { if (!seen[w]) { seen[w] = true; words.push(w); } });
    }
    if (acc) {
      collect(acc.owner);
      var persona = DATA.terminal.personas[acc.node];
      if (persona) {
        collect(persona.owner);
        collect(persona.bio);
        persona.files.forEach(function (f) { (f.content || []).forEach(collect); collect(f.name); });
      }
    }
    return words;
  };
  LOS.bankPassword = function (accId) {
    var acc = LOS.accountById(accId);
    if (!acc) return '';
    var pool = LOS.bankWordPool(acc);
    if (!pool.length) return '';
    var r = bankRng(bankHash('bankpw|' + accId));
    return pool[Math.floor(r() * pool.length) % pool.length];
  };
  LOS.bankCandidates = function (accId) {
    var acc = LOS.accountById(accId);
    if (!acc) return [];
    var want = Math.max(1, Math.min(DATA.bank.candidates || 10, 50));
    var pool = LOS.bankWordPool(acc);
    var password = LOS.bankPassword(accId);
    var r = bankRng(bankHash('bankcand|' + accId));
    var shuffled = pool.slice();
    for (var i = shuffled.length - 1; i > 0; i -= 1) {
      var j = Math.floor(r() * (i + 1));
      var t = shuffled[i]; shuffled[i] = shuffled[j]; shuffled[j] = t;
    }
    var out = shuffled.filter(function (w) { return w !== password; }).slice(0, want - 1);
    out.push(password);
    for (var a = out.length - 1; a > 0; a -= 1) {
      var b = Math.floor(r() * (a + 1));
      var t2 = out[a]; out[a] = out[b]; out[b] = t2;
    }
    return out;
  };
  function bankDetection(n) {
    LOS.state.detection = LOS.util.clamp((LOS.state.detection || 0) + n, 0, DATA.balance.detectionMax);
  }
  LOS.bankTry = function (accId, word) {
    var res = { ok: false, likeness: 0, locked: false, closed: false, owned: false, attemptsLeft: 0 };
    var acc = LOS.accountById(accId);
    if (!acc) return res;
    if (!LOS.state.ownedAccounts) LOS.state.ownedAccounts = {};
    if (!LOS.state.closedAccounts) LOS.state.closedAccounts = {};
    if (!LOS.state.accountLocks) LOS.state.accountLocks = {};
    if (!LOS.state.bankAttempts) LOS.state.bankAttempts = {};
    if (LOS.state.closedAccounts[accId]) { res.closed = true; return res; }
    if ((LOS.state.accountLocks[accId] || 0) > 0) { res.locked = true; return res; }
    if (LOS.state.ownedAccounts[accId]) { res.owned = true; res.ok = true; return res; }
    var password = LOS.bankPassword(accId);
    var guess = String(word || '').toUpperCase();
    res.likeness = LOS.bankLikeness(password, guess);
    var maxAttempts = DATA.bank.maxAttempts || 4;
    if (guess && guess === password) {
      LOS.state.ownedAccounts[accId] = true;
      LOS.state.bankAttempts[accId] = 0;
      res.ok = true;
      LOS.addLog(LOS.util.escapeHtml(DATA.logMessages.bankOwned.replace('{acc}', accId).replace('{owner}', acc.owner)));
      LOS.bus.emit('bank:owned', { accId: accId });
      LOS.bus.emit('state:change');
      LOS.save();
      return res;
    }
    var tries = (LOS.state.bankAttempts[accId] || 0) + 1;
    LOS.state.bankAttempts[accId] = tries;
    res.attemptsLeft = Math.max(0, maxAttempts - tries);
    if (tries >= maxAttempts) {
      LOS.state.accountLocks[accId] = DATA.bank.lockWeeks || 3;
      LOS.state.bankAttempts[accId] = 0;
      bankDetection(DATA.bank.failDetection || 5);
      res.locked = true;
      LOS.addLog(LOS.util.escapeHtml(DATA.logMessages.bankLocked
        .replace('{acc}', accId).replace('{weeks}', String(DATA.bank.lockWeeks || 3))));
      LOS.bus.emit('bank:locked', { accId: accId });
    }
    LOS.bus.emit('state:change');
    LOS.save();
    return res;
  };
  LOS.bankTransfer = function (accId, amount) {
    var acc = LOS.accountById(accId);
    var sum = Math.floor(Number(amount) || 0);
    if (!acc || sum <= 0) return 0;
    if (!LOS.state.ownedAccounts || !LOS.state.ownedAccounts[accId]) return 0;
    if (LOS.state.closedAccounts && LOS.state.closedAccounts[accId]) return 0;
    var bal = LOS.bankBalance(accId);
    if (sum > bal) return 0;
    if (!LOS.state.balances) LOS.state.balances = {};
    LOS.state.balances[accId] = bal - sum;
    LOS.state.money = (LOS.state.money || 0) + sum;
    LOS.addLog(LOS.util.escapeHtml(DATA.logMessages.bankTransfer
      .replace('{sum}', String(sum)).replace('{acc}', accId)));
    LOS.bus.emit('bank:transfer', { accId: accId, amount: sum });
    LOS.bus.emit('state:change');
    LOS.save();
    return sum;
  };
  LOS.tickBankRisk = function () {
    var B = DATA.bank;
    if (!LOS.state.ownedAccounts) return;
    Object.keys(LOS.state.ownedAccounts).forEach(function (accId) {
      if (!LOS.state.ownedAccounts[accId]) return;
      if (LOS.state.closedAccounts && LOS.state.closedAccounts[accId]) return;
      var acc = LOS.accountById(accId);
      if (!acc) return;
      var chance = acc.activity === 'active' ? (B.riskActive || 0.08) : (B.riskOld || 0.02);
      if (Math.random() < chance) {
        delete LOS.state.ownedAccounts[accId];
        if (!LOS.state.closedAccounts) LOS.state.closedAccounts = {};
        LOS.state.closedAccounts[accId] = true;
        if (!LOS.state.balances) LOS.state.balances = {};
        LOS.state.balances[accId] = 0;
        bankDetection(B.freezeDetection || 12);
        var text = DATA.logMessages.bankFrozen.replace('{acc}', accId).replace('{owner}', acc.owner);
        LOS.addLog(LOS.util.escapeHtml(text));
        LOS.setNews(text);
        LOS.bus.emit('bank:frozen', { accId: accId });
      }
    });
    if (LOS.state.accountLocks) Object.keys(LOS.state.accountLocks).forEach(function (accId) {
      if (LOS.state.accountLocks[accId] > 0) {
        LOS.state.accountLocks[accId] -= 1;
        if (LOS.state.accountLocks[accId] <= 0) delete LOS.state.accountLocks[accId];
      }
    });
  };

  // --- шантаж: шифрование ценных файлов и баннер выкупа (v1.2.0) ---
  LOS.ransomModuleInstalled = function () { return LOS.moduleActive('mod_ransom_02'); }; // v1.3.0: FLOPS-гейт
  LOS.valuableFilesFor = function (nodeId) {
    return Object.keys(DATA.terminal.files).filter(function (pth) {
      var f = DATA.terminal.files[pth];
      return f.owner === nodeId && f.valuable;
    }).sort();
  };
  LOS.ransomLocked = function (path) {
    var f = DATA.terminal.files[path];
    if (!f || !f.valuable || !f.owner) return false;
    var r = LOS.state.ransom && LOS.state.ransom[f.owner];
    return !!(r && r.files && r.files.indexOf(path) >= 0);
  };
  LOS.ransomEncrypt = function (nodeId) {
    var node = nodeById(nodeId);
    if (!node || !node.owned || node.lost) return false;
    if (!LOS.state.ransom) LOS.state.ransom = {};
    if (!LOS.state.ransomCooldown) LOS.state.ransomCooldown = {};
    if (!LOS.ransomModuleInstalled()) { LOS.addLog(DATA.logMessages.ransomNoModule); return false; }
    var hasAccount = Object.keys(LOS.state.ownedAccounts || {}).some(function (a) { return LOS.state.ownedAccounts[a] && !(LOS.state.closedAccounts || {})[a]; });
    if (!hasAccount) { LOS.addLog('💰 Шантаж невозможен: сначала возьмите счёт в банке — некуда получать выкуп. Шифрование без счёта запрещено.'); return false; } // v1.2.0 п.5
    var files = LOS.valuableFilesFor(nodeId);
    if (!files.length) { LOS.addLog(LOS.util.escapeHtml(DATA.logMessages.ransomNoFiles.replace('{node}', nodeId))); return false; }
    var last = LOS.state.ransomCooldown[nodeId];
    var left = (typeof last === 'number') ? (DATA.ransom.cooldownWeeks || 8) - (LOS.state.weekIndex - last) : 0;
    if (left > 0 && !LOS.state.ransom[nodeId]) {
      LOS.addLog(LOS.util.escapeHtml(DATA.logMessages.ransomCooldown.replace('{node}', nodeId).replace('{n}', String(left))));
      return false;
    }
    LOS.state.ransomCooldown[nodeId] = LOS.state.weekIndex;
    if (!LOS.state.ransom[nodeId]) {
      LOS.state.ransom[nodeId] = { amount: 0, currency: 'RUB', account: null, files: files.slice(), weekIndex: LOS.state.weekIndex, hangWeekIndex: -99 };
    } else {
      LOS.state.ransom[nodeId].files = files.slice();
    }
    LOS.addLog(LOS.util.escapeHtml(DATA.logMessages.ransomEncrypted.replace('{node}', nodeId)));
    LOS.bus.emit('ransom:encrypted', { nodeId: nodeId, files: files.length });
    LOS.bus.emit('state:change');
    LOS.save();
    return true;
  };
  LOS.ransomHang = function (nodeId, amount, currency, account) {
    var node = nodeById(nodeId);
    if (!node || !node.owned) return false;
    if (!LOS.state.ransom || !LOS.state.ransom[nodeId]) return false;
    if (!LOS.state.ownedAccounts || !LOS.state.ownedAccounts[account]) { LOS.addLog(DATA.logMessages.ransomNoAccount); return false; }
    var sum = Math.floor(Number(amount) || 0);
    var cur = DATA.currencies[currency] ? currency : 'RUB';
    if (sum <= 0) return false;
    var r = LOS.state.ransom[nodeId];
    var lastHang = r.hangWeekIndex;
    if (typeof lastHang === 'number' && lastHang >= 0 && LOS.state.weekIndex - lastHang < (DATA.ransom.hangCooldownWeeks || 2)) return false;
    r.amount = sum; r.currency = cur; r.account = account; r.hangWeekIndex = LOS.state.weekIndex;
    LOS.addLog(LOS.util.escapeHtml(DATA.logMessages.ransomHang
      .replace('{node}', nodeId).replace('{sum}', String(sum)).replace('{cur}', cur).replace('{acc}', account)));
    LOS.bus.emit('ransom:hang', { nodeId: nodeId, amount: sum, currency: cur, account: account });
    LOS.bus.emit('state:change');
    LOS.save();
    return true;
  };
  LOS.ransomBannerText = function (nodeId) {
    var r = LOS.state.ransom && LOS.state.ransom[nodeId];
    if (!r || !r.amount) return '';
    return 'Ваши данные надёжно зашифрованы. Чтобы вернуть их, отправьте ' + r.amount + ' ' + r.currency + ' на счёт ' + r.account + '.';
  };
  LOS.tickRansom = function () {
    if (!LOS.state.ransom) return;
    Object.keys(LOS.state.ransom).forEach(function (nodeId) {
      var r = LOS.state.ransom[nodeId];
      if (!r || !r.amount) return;
      var node = nodeById(nodeId);
      if (!node || !node.owned || node.lost) return;
      var chance = (DATA.ransom.payChance && DATA.ransom.payChance[nodeId]) || DATA.ransom.payChance.default || 0.25;
      if (Math.random() < chance) {
        var rate = (DATA.currencies[r.currency] || {}).rate || 1;
        var rub = Math.floor(r.amount * rate);
        LOS.state.money = (LOS.state.money || 0) + rub;
        var text = DATA.logMessages.ransomPaid.replace('{node}', nodeId).replace('{sum}', String(r.amount)).replace('{cur}', r.currency).replace('{rub}', String(rub));
        LOS.addLog(LOS.util.escapeHtml(text));
        LOS.setNews(text);
        delete LOS.state.ransom[nodeId];
        LOS.state.detection = LOS.util.clamp((LOS.state.detection || 0) + (DATA.ransom.payDetection || 2), 0, DATA.balance.detectionMax);
        if (LOS.audio) LOS.audio.sfx('ransom', 0.8);
        LOS.bus.emit('ransom:paid', { nodeId: nodeId, amount: r.amount, currency: r.currency, rub: rub });
        LOS.bus.emit('state:change');
      }
    });
  };

  // --- PIN карты: цифровой код из года рождения/основания (v1.2.0) ---
  LOS.cardByNumber = function (num) {
    var list = LOS.state.intelCards || [];
    for (var i = 0; i < list.length; i += 1) if (list[i].number === num) return list[i];
    return null;
  };
  LOS.cardPinTry = function (num, digits) {
    var card = LOS.cardByNumber(num);
    var res = { ok: false, locked: false, attemptsLeft: 0, owned: false };
    if (!card || !card.pin) return res;
    if (!LOS.state.pinAttempts) LOS.state.pinAttempts = {};
    if (!LOS.state.pinLocks) LOS.state.pinLocks = {};
    if (!LOS.state.ownedAccounts) LOS.state.ownedAccounts = {};
    if (!LOS.state.closedAccounts) LOS.state.closedAccounts = {};
    if ((LOS.state.pinLocks[num] || 0) > 0) { res.locked = true; return res; }
    var guess = String(digits || '').replace(/\D/g, '');
    if (guess && guess === String(card.pin)) {
      LOS.state.pinAttempts[num] = 0;
      res.ok = true;
      if (card.account && !LOS.state.ownedAccounts[card.account] && !LOS.state.closedAccounts[card.account]) {
        LOS.state.ownedAccounts[card.account] = true;
        res.owned = true;
        LOS.addLog(LOS.util.escapeHtml(DATA.logMessages.pinOk.replace('{num}', num).replace('{acc}', card.account)));
        LOS.bus.emit('bank:owned', { accId: card.account });
      }
      LOS.bus.emit('state:change');
      LOS.save();
      return res;
    }
    var tries = (LOS.state.pinAttempts[num] || 0) + 1;
    LOS.state.pinAttempts[num] = tries;
    var max = DATA.bank.pinMaxAttempts || 3;
    res.attemptsLeft = Math.max(0, max - tries);
    if (tries >= max) {
      LOS.state.pinLocks[num] = DATA.bank.pinLockWeeks || 2;
      LOS.state.pinAttempts[num] = 0;
      bankDetection(DATA.bank.pinFailDetection || 3);
      res.locked = true;
      LOS.addLog(LOS.util.escapeHtml(DATA.logMessages.pinLocked.replace('{num}', num).replace('{weeks}', String(DATA.bank.pinLockWeeks || 2))));
      LOS.bus.emit('pin:locked', { number: num });
    } else {
      LOS.addLog(LOS.util.escapeHtml(DATA.logMessages.pinBad.replace('{num}', num).replace('{n}', String(res.attemptsLeft))));
    }
    LOS.bus.emit('state:change');
    LOS.save();
    return res;
  };
  LOS.tickPinLocks = function () {
    if (!LOS.state.pinLocks) return;
    Object.keys(LOS.state.pinLocks).forEach(function (num) {
      if (LOS.state.pinLocks[num] > 0) {
        LOS.state.pinLocks[num] -= 1;
        if (LOS.state.pinLocks[num] <= 0) delete LOS.state.pinLocks[num];
      }
    });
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
      } else if (entry.hint === 'netmap') {
        LOS.addLog(DATA.logMessages.hintNetmap);
        var ispNode = nodeById('ISP-1');
        if (ispNode) ispNode.ispRevealed = true;
      }
      LOS.bus.emit('hint:applied', nodeId);
      LOS.bus.emit('state:change');
      return true;
    };

    // мгновенный захват соседнего home (после passwd)
    LOS.tryInstantCapture = function (nodeId) {
      var n = nodeById(nodeId);
      if (!n || n.owned || n.lost || n.hidden || !n.visible) return false;
      if (!LOS.state.nextCaptureInstant) return false;
      if (LOS.hackLevel() < n.hackReq) return false;
      if (!isAdjacentToOwned(nodeId)) return false;
      n.owned = true;
      n.visible = true;
      n.countdown = null; n.countdownSec = null; n._avWarned5 = false;
      n.income = LOS.nodeIncome(n);
      LOS.state.cpu += n.income;
      var instantMods = LOS.moduleMods();
      if (instantMods.captureDetection) {
        LOS.state.detection = LOS.util.clamp(LOS.state.detection - instantMods.captureDetection, 0, DATA.balance.detectionMax);
      }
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
    return !!(LOS.moduleActive('mod_decode_01') && LOS.state.data >= 3); // v1.3.0: работает только при достаточном FLOPS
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

  // --- v1.1.3: отключения, бэкапы, троттлинг ---------------------------------
  function offlineReason(id) {
    var list = DATA.balance.offline.reasons;
    for (var i = 0; i < list.length; i += 1) if (list[i].id === id) return list[i];
    return list[0];
  }

  // Короткая причина для подписи и панели (в сейве хранится полный текст).
  LOS.offlineShort = function (node) {
    var list = DATA.balance.offline.reasons;
    for (var i = 0; i < list.length; i += 1) if (list[i].text === node.offlineReason) return list[i].short;
    return node.offlineReason || '';
  };

  LOS.offlineCount = function () {
    return Object.keys(LOS.state.nodes).filter(function (id) { return !!LOS.state.nodes[id].offline; }).length;
  };

  // Публичный хелпер: детерминированный вход в OFFLINE (для тестов и игровых событий).
  LOS.setOffline = function (nodeId, reasonId) {
    var n = nodeById(nodeId);
    if (!n || !n.owned || n.lost || n.offline) return false;
    if (LOS.offlineCount() >= DATA.balance.offline.maxOffline) return false;
    var reason = offlineReason(reasonId);
    n.offline = true;
    n.offlineReason = reason.text;
    n.offlineWeeks = reason.weeks;
    LOS.addLog(DATA.logMessages.offline.replace('{node}', n.name).replace('{reason}', reason.text).replace('{weeks}', String(reason.weeks)));
    if (LOS.state.miners[nodeId]) {
      LOS.addLog(DATA.logMessages.offlineMiner.replace('{node}', n.name));
      LOS.setNews(DATA.logMessages.offlineMiner.replace('{node}', n.name));
    }
    LOS.bus.emit('node:offline', { nodeId: nodeId, reason: reason.text, weeks: reason.weeks });
    LOS.bus.emit('network:change');
    LOS.bus.emit('state:change');
    return true;
  };

  // Возврат узла в сеть по истечении срока; майнер не сбрасывается.
  LOS.tickOffline = function () {
    var changed = false;
    Object.keys(LOS.state.nodes).forEach(function (id) {
      var n = LOS.state.nodes[id];
      if (!n.offline) return;
      n.offlineWeeks -= 1;
      if (n.offlineWeeks > 0) return;
      n.offline = false;
      n.offlineReason = '';
      n.offlineWeeks = 0;
      var text = DATA.logMessages.offlineBack.replace('{node}', n.name);
      if (LOS.state.miners[id]) {
        text = DATA.logMessages.offlineBackMiner.replace('{node}', n.name).replace('{n}', String(LOS.minerYield(id)));
      }
      LOS.addLog(text);
      LOS.bus.emit('node:online', { nodeId: id });
      changed = true;
    });
    var cfg = DATA.balance.offline;
    if (LOS.offlineCount() < cfg.maxOffline) {
      Object.keys(LOS.state.nodes).forEach(function (id) {
        if (LOS.offlineCount() >= cfg.maxOffline) return;
        var n = LOS.state.nodes[id];
        if (!n.owned || n.lost || n.hidden || n.offline) return;
        // при drain ≥ highDrain (40) шанс заметно выше и продолжает расти
        var high = n.drain >= cfg.highDrain;
        var chance = cfg.baseChance * (high ? cfg.highDrainMult : 1) *
          (1 + Math.max(0, n.drain - cfg.highDrain) / 50);
        if (Math.random() < chance) {
          var reason = cfg.reasons[Math.floor(Math.random() * cfg.reasons.length)];
          LOS.setOffline(id, reason.id);
          changed = true;
        }
      });
    }
    if (changed) {
      LOS.bus.emit('network:change');
      LOS.bus.emit('state:change');
    }
    return changed;
  };

  // Резервная копия червя: одна на узел, тратится при восстановлении.
  LOS.buyBackup = function (nodeId) {
    var n = nodeById(nodeId);
    if (!n || !n.owned || n.lost || LOS.state.backups[nodeId]) return false;
    var cost = DATA.balance.backup.cost;
    if (LOS.state.cpu < cost) return false;
    LOS.state.cpu -= cost;
    LOS.state.backups[nodeId] = true;
    if (LOS.audio) LOS.audio.sfx('backup', 0.7);
    LOS.addLog(DATA.logMessages.backupBought.replace('{node}', n.name));
    LOS.bus.emit('state:change');
    LOS.save();
    return true;
  };

  LOS.canRestore = function (nodeId) {
    var n = nodeById(nodeId);
    return !!(n && n.lost && LOS.state.backups[nodeId]);
  };

  // Восстановление мгновенное, без смежности и без проверки уровня взлома.
  LOS.restoreBackup = function (nodeId) {
    if (!LOS.canRestore(nodeId)) return false;
    var n = nodeById(nodeId);
    var cost = DATA.balance.backup.restoreCost;
    if (LOS.state.cpu < cost) return false;
    LOS.state.cpu -= cost;
    delete LOS.state.backups[nodeId];
    n.lost = false;
    n.owned = true;
    n.visible = true;
    n.capturing = false;
    n.captureEnd = 0;
    n.captureDuration = 0;
    n.income = LOS.nodeIncome(n);
    LOS.addLog(DATA.logMessages.backupRestored.replace('{node}', n.name));
    LOS.bus.emit('capture:done', { nodeId: nodeId, income: n.income, restored: true });
    LOS.bus.emit('network:change');
    LOS.bus.emit('state:change');
    LOS.save();
    return true;
  };

  // Σdrain живых видимых узлов; OFFLINE не нагружает канал.
  LOS.totalDrain = function () {
    return Object.keys(LOS.state.nodes).reduce(function (sum, id) {
      var n = LOS.state.nodes[id];
      return sum + (n.owned && !n.lost && !n.hidden && !n.offline ? n.drain : 0);
    }, 0);
  };

  LOS.throttleActive = function () { return LOS.totalDrain() > DATA.balance.throttle.sumDrain; };

  LOS.tickThrottle = function () {
    var cfg = DATA.balance.throttle;
    if (!LOS.throttleActive()) return false;
    if (LOS.state.weekIndex - LOS.state.throttleWarnWeek >= cfg.warnCooldown) {
      var msg = DATA.logMessages.throttleWarn.replace('{n}', String(LOS.totalDrain()));
      LOS.addLog(msg);
      LOS.setNews(msg);
      LOS.state.throttleWarnWeek = LOS.state.weekIndex;
      LOS.bus.emit('throttle:warn', { drain: LOS.totalDrain() });
      return true;
    }
    return false;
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
    LOS.state.weekIndex += 1;
    LOS.tickOffline();
    LOS.tickBankRisk(); // v1.2.0: владелец мог вспомнить счёт; блокировки тикают
    LOS.tickRansom(); // v1.2.0: владелец может заплатить выкуп
    LOS.tickPinLocks(); // v1.2.0: блокировки PIN-ввода тикают
    LOS.tickAv(); // v1.2.0: обновление баз AV и обратный отчёт
    LOS.tickDefenseDecay(); // v1.2.0: защита потерянных узлов ослабевает к базовой
    // v1.2.0: аварийный резерв — без owned-узлов игрок не умирает в ноль по CPU
    var _ownedCnt2 = Object.keys(LOS.state.nodes).filter(function (id2) { var nn = LOS.state.nodes[id2]; return nn.owned && !nn.lost; }).length;
    if (!_ownedCnt2 && LOS.state.cpu < 200) {
      if (LOS.state.cpu < 25) LOS.addLog('Аварийный канал: резервный источник +25 CPU/нед.');
      LOS.state.cpu += 25;
    }
    LOS.tickScans();
    LOS.tickThrottle();
    // майнер v2: записи на потерянных/скрытых узлах снимаются с сообщением;
    // OFFLINE-машина — пауза без сброса (доход вернётся сам по возвращении в сеть)
    Object.keys(LOS.state.miners).forEach(function (id) {
      var mn = LOS.state.nodes[id];
      if (!mn || !mn.owned || mn.lost || mn.hidden) {
        releaseMiner(mn && mn.hidden ? 'hidden' : 'lost', id);
      }
    });
    // доход owned-узлов
    var inc = 0, btcInc = 0; // v1.3.0: майнеры дают BTC (труднее: yield/250), остальные узлы — CPU
    Object.keys(LOS.state.nodes).forEach(function (id) {
      var n = LOS.state.nodes[id];
      if (n.owned && !n.hidden && !n.lost && !n.offline) {
        var isMinerNode = !!(LOS.state.minerSchedule[id] && LOS.minerInstalled(id));
        var i = isMinerNode ? LOS.weekMinerYield(id) : LOS.nodeIncome(n);
        if (isMinerNode) btcInc += i / 250; else inc += i;
        if (n.quiet > 0) n.quiet -= 1;
      }
    });
    // ТИШИНА: ТИШИНА режет доход недели вдвое (floor по сумме); M2: метка +3 после этого множителя
    if (LOS.state.ghost) { inc = Math.floor(inc * 0.5); btcInc *= 0.5; }
    if (LOS.throttleActive()) inc = Math.floor(inc * DATA.balance.throttle.incomeMult);
    if (inc > 0) {
      LOS.state.cpu += inc;
      LOS.bus.emit('state:change');
    }
    if (btcInc > 0) {
      LOS.state.btc = Math.round(((LOS.state.btc || 0) + btcInc) * 100) / 100;
      LOS.bus.emit('state:change');
    }
    // детекция: прирост × модификатор, спад от decay-модулей
    var detectionInc = 0;
    Object.keys(LOS.state.nodes).forEach(function (id) {
      var n = LOS.state.nodes[id];
      if (!LOS.state.ghost && n.owned && !n.lost && !n.offline && n.quiet <= 0) { // ТИШИНА: в ТИШИНЕ риска нет
        detectionInc += (LOS.state.minerSchedule[id] && LOS.minerInstalled(id)) ? LOS.weekMinerRisk(id) : LOS.nodeNoticeChance(n);
      }
    });
    // шум кулера и перегрев добавляют заметность сверх notice-формулы (v1.1.6)
    if (!LOS.state.ghost) {
      Object.keys(LOS.state.nodes).forEach(function (id) {
        var n = LOS.state.nodes[id];
        if (!n.owned || n.lost || n.offline || n.hidden || n.quiet > 0) return;
        if (LOS.wormLoad(n) <= 0) return;
        detectionInc += LOS.noiseRisk(n);
        var th = LOS.thermal(n);
        if (th.temp > DATA.balance.thermal.hotTemp) {
          detectionInc += 0.25;
          if ((LOS.state.thermalWarnWeek[id] || -99) + 4 <= LOS.state.weekIndex) {
            LOS.state.thermalWarnWeek[id] = LOS.state.weekIndex;
            LOS.addLog(DATA.logMessages.overheat.replace('{node}', n.name).replace('{t}', String(th.temp)));
          }
        }
      });
    }
    detectionInc *= mods.detectionGrowMult * (LOS.patchLoadActive() ? DATA.av.patch.detectionMult : 1) *
      (LOS.throttleActive() ? DATA.balance.throttle.detectionMult : 1);
    var decay = mods.detectionDecay + (LOS.state.ghost ? DATA.balance.ghostCooldown : 0);
    LOS.state.detection = LOS.util.clamp(LOS.state.detection + detectionInc - decay, 0, DATA.balance.detectionMax);
    // проверка заметности: бросок по owned узлам
    Object.keys(LOS.state.nodes).forEach(function (id) {
      var n = LOS.state.nodes[id];
      if (!n.owned || n.lost || n.offline || n.quiet > 0 || n.capturing || LOS.state.ghost) return; // M1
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
      // растущая сеть: узлы появляются по календарю 1996-1999 (журнал + новость)
      Object.keys(LOS.state.nodes).forEach(function (id) {
        var n = LOS.state.nodes[id];
        if (!n.appeared && n.appearsYear === LOS.state.year) {
          n.appeared = true;
          n.visible = !n.hidden;
          var text = DATA.logMessages.nodeAppears.replace('{node}', n.name).replace('{year}', String(LOS.state.year));
          LOS.addLog(text);
          LOS.setNews(text);
          LOS.bus.emit('node:appeared', { nodeId: id });
        }
      });
    }
    LOS.tickCaptures();
    if (LOS.state.patchLoad > 0) LOS.state.patchLoad -= 1; // нагрузка после самопатча держится 1 тик
    // v1.3.0: наёмники срывают живые AV-атаки на наших узлах
    if ((LOS.state.army || 0) > 0) {
      var disruptCh = Math.min(0.85, LOS.state.army * (0.15 + 0.10 * (LOS.state.armyGear || 0)));
      Object.keys(LOS.state.nodes).forEach(function (id) {
        var an = LOS.state.nodes[id];
        if (an.owned && !an.lost && an.countdownSec !== null && an.countdownSec !== undefined && an.countdownSec > 0 && Math.random() < disruptCh) {
          an.countdownSec = null; an.countdown = null; an._avWarned5 = false;
          LOS.addLog('🎖 Наёмники сорвали AV-атаку на ' + an.name + ' (засада у входа в узел сработала).');
          LOS.bus.emit('av:dispatchwin', { nodeId: id, mask: 'raw' });
        }
      });
    }
    // v1.3.0: переход в красную зону мощности — предупреждение один раз
    var flopsZoneNow = LOS.computeZone().id;
    if (flopsZoneNow === 'red' && LOS.state._flopsZone !== 'red') {
      LOS.addLog('🔋 Не хватает вычислительной мощности (' + LOS.computeCapacity() + '/' + LOS.computeRequired() + ' FLOPS): последние модули заглушены. Захватывайте узлы, разгоняйте CPU или стройте ЦОДы.');
    }
    LOS.state._flopsZone = flopsZoneNow;
    // v1.2.0: зарплата агентов — нечем платить, агент уходит
    Object.keys(LOS.state.agents || {}).forEach(function (aid) {
      var sal = LOS.agentSalary(aid);
      if (!sal) return;
      if ((LOS.state.cpu || 0) >= sal) { LOS.state.cpu -= sal; }
      else {
        var ac = LOS.agentContact(aid);
        delete LOS.state.agents[aid];
        LOS.addLog('🤝 Не хватило CPU на зарплату: ' + (ac ? ac.nick : aid) + ' ушёл. Найм снова — в ICQ.');
      }
    });
    // v1.2.0: HEROLD (с 1997 каждые 12–20 недель)
    if (LOS.state.year >= 1997) {
      if (!LOS.state.heroldNext) LOS.state.heroldNext = LOS.state.weekIndex + 12 + Math.floor(Math.random() * 9);
      if (LOS.state.weekIndex >= LOS.state.heroldNext) {
        LOS.state.heroldNext = LOS.state.weekIndex + 12 + Math.floor(Math.random() * 9);
        LOS.heroldStrike();
      }
    }
    LOS.bus.emit('tick', { year: LOS.state.year, week: LOS.state.week });
  }

  LOS.tickWeek = tick; // для тестов механик M1/M2

  // Снятие контура с узла (потеря/скрытие) — всегда с сообщением в журнал и новостью.
  function releaseMiner(reason, nodeId) {
    var node = nodeById(nodeId);
    var name = node ? node.name : String(nodeId);
    if (!LOS.state.miners[nodeId]) return;
    delete LOS.state.miners[nodeId];
    if (node) node.drain = 0;
    delete LOS.state.minerSchedule[nodeId];
    LOS.state.markedId = Object.keys(LOS.state.miners)[0] || null;
    var text = (reason === 'hidden' ? DATA.logMessages.minerHidden : DATA.logMessages.minerLost).replace('{node}', name);
    LOS.addLog(text);
    LOS.setNews(text);
  }

  LOS.startTicks = function () {
    stopTickTimer();
    lastTickAt = 0;
    tickTimer = global.setInterval(function () {
      var now = global.performance && global.performance.now ? global.performance.now() : Date.now();
      // захваты завершаются по своим секундам, а не только в недельном тике (v1.1.8):
      // иначе прогресс доходил до 100%, а финал ждал не-паузового недельного тика
      if (LOS.state.screen === 'game') { LOS.tickCaptures(); LOS.tickAvSeconds(0.1); }
      if (!lastTickAt) {
        lastTickAt = now;
        return;
      }
      if ((now - lastTickAt) >= DATA.balance.tickMs / LOS.state.speed) {
        lastTickAt = now;
        tick();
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

  LOS.stopTicks = function () { stopTickTimer(); };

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
        cheats: LOS.state.cheats || { infCpu: false, god: false, instant: false },
        modules: LOS.state.modules,
        kernelSrc: LOS.state.kernelSrc,
        stealUsed: LOS.state.stealUsed,
        intelCards: LOS.state.intelCards || [],
        money: LOS.state.money || 0,
        balances: LOS.state.balances || {},
        ownedAccounts: LOS.state.ownedAccounts || {},
        closedAccounts: LOS.state.closedAccounts || {},
        accountLocks: LOS.state.accountLocks || {},
        bankAttempts: LOS.state.bankAttempts || {},
        ransom: LOS.state.ransom || {},
        ransomCooldown: LOS.state.ransomCooldown || {},
        pinAttempts: LOS.state.pinAttempts || {},
        pinLocks: LOS.state.pinLocks || {},
        nextCaptureInstant: !!LOS.state.nextCaptureInstant,
        menuTheme: LOS.state.menuTheme || LOS.settings.menuTheme || 'awakening',
        autoMode: LOS.settings.autoMode !== false,
        ghost: !!LOS.state.ghost,
        markedId: LOS.state.markedId || null,
        miners: LOS.state.miners || {},
        activity: LOS.state.activity || {},
        scans: LOS.state.scans || {},
        minerSchedule: LOS.state.minerSchedule || {},
        thermalWarnWeek: LOS.state.thermalWarnWeek || {},
        briefingShown: !!LOS.state.briefingShown,
        patchLoad: LOS.state.patchLoad || 0,
        avHintShown: !!LOS.state.avHintShown,
        backups: LOS.state.backups || {},
        weekIndex: LOS.state.weekIndex || 0,
        throttleWarnWeek: typeof LOS.state.throttleWarnWeek === 'number' ? LOS.state.throttleWarnWeek : -99,
        agents: LOS.state.agents || {},
        finaleWon: !!LOS.state.finaleWon,
        finaleHintShown: !!LOS.state.finaleHintShown,
        heroldNext: LOS.state.heroldNext || 0,
        overclock: LOS.state.overclock || {},
        moduleOrder: LOS.state.moduleOrder || [],
        dc: LOS.state.dc || 0,
        bunker: LOS.state.bunker || 0,
        army: LOS.state.army || 0,
        armyGear: LOS.state.armyGear || 0,
        nodes: {}
      };
      Object.keys(LOS.state.nodes).forEach(function (id) {
        var n = LOS.state.nodes[id];
        LOS.ensureAvNode(n);
        payload.nodes[id] = {
          owned: n.owned, hidden: n.hidden, visible: n.visible, appeared: n.appeared,
          drain: n.drain, lost: n.lost, quiet: n.quiet,
          defense: n.defense, hintApplied: n.hintApplied,
          offline: !!n.offline, offlineReason: n.offlineReason || '', offlineWeeks: n.offlineWeeks || 0,
          ispRevealed: !!n.ispRevealed,
          avDbVersion: n.avDbVersion, nextUpdate: n.nextUpdate, countdown: n.countdown, countdownSec: n.countdownSec, herold: !!n.herold,
          usedMasks: n.usedMasks, maskSignatures: n.maskSignatures,
          maskIntegrity: n.maskIntegrity, reconSeen: n.reconSeen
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
      LOS.state.cheats = Object.assign({ infCpu: false, god: false, instant: false }, data.cheats || {});
      LOS.state.modules = data.modules || {};
      LOS.state.kernelSrc = data.kernelSrc || LOS.kernelBase();
      LOS.ensureKernelLore(); // v1.1.7: старый сейв -> запечатанное ядро Джона Хеккера
      LOS.state.stealUsed = data.stealUsed || {};
      LOS.state.intelCards = data.intelCards || []; // v1.2.0: старый сейв без поля -> []
      LOS.state.money = data.money || 0; // v1.2.0: старые сейвы без денег -> 0
      LOS.state.ownedAccounts = data.ownedAccounts || {};
      LOS.state.closedAccounts = data.closedAccounts || {};
      LOS.state.accountLocks = data.accountLocks || {};
      LOS.state.bankAttempts = data.bankAttempts || {};
      LOS.state.ransom = data.ransom || {}; // v1.2.0
      LOS.state.ransomCooldown = data.ransomCooldown || {}; // v1.2.0
      LOS.state.pinAttempts = data.pinAttempts || {}; // v1.2.0
      LOS.state.pinLocks = data.pinLocks || {}; // v1.2.0
      LOS.state.balances = data.balances || {};
      (DATA.bank.accounts || []).forEach(function (a) { if (LOS.state.balances[a.id] === undefined) LOS.state.balances[a.id] = a.balance; });
      LOS.state.nextCaptureInstant = !!data.nextCaptureInstant;
      LOS.state.menuTheme = data.menuTheme || LOS.settings.menuTheme || 'awakening';
      LOS.state.ghost = !!data.ghost; // ТИШИНА: старый сейв без поля -> false
      LOS.state.markedId = data.markedId || null; // майнер: старый сейв без поля -> null
      LOS.state.briefingShown = !!data.briefingShown;
      LOS.state.patchLoad = data.patchLoad || 0;
      LOS.state.avHintShown = !!data.avHintShown;
      LOS.state.backups = data.backups || {};
      LOS.state.weekIndex = data.weekIndex || 0;
      LOS.state.throttleWarnWeek = typeof data.throttleWarnWeek === 'number' ? data.throttleWarnWeek : -99;
      LOS.state.agents = data.agents || {};
      LOS.state.finaleWon = !!data.finaleWon;
      LOS.state.finaleHintShown = !!data.finaleHintShown;
      LOS.state.heroldNext = data.heroldNext || 0;
      LOS.state.overclock = data.overclock || {};
      LOS.state.moduleOrder = data.moduleOrder || [];
      LOS.state.dc = data.dc || 0;
      LOS.state.bunker = data.bunker || 0;
      LOS.state.army = data.army || 0;
      LOS.state.armyGear = data.armyGear || 0;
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
            n.appeared = (typeof dn.appeared === 'boolean') ? dn.appeared : (n.appearsYear <= LOS.state.year);
            n.drain = typeof dn.drain === 'number' ? dn.drain : DATA.balance.drain.default;
            n.lost = !!dn.lost;
            n.quiet = dn.quiet || 0;
            n.defense = dn.defense || n.defense;
            n.hintApplied = !!dn.hintApplied;
            n.ispRevealed = !!dn.ispRevealed;
            n.avDbVersion = dn.avDbVersion || 1;
            n.nextUpdate = (dn.nextUpdate === undefined ? null : dn.nextUpdate);
            n.countdown = (dn.countdown === undefined ? null : dn.countdown);
            n.countdownSec = (dn.countdownSec === undefined ? null : dn.countdownSec);
            n.herold = !!dn.herold;
            n.usedMasks = dn.usedMasks || [];
            n.maskSignatures = dn.maskSignatures || {};
            n.maskIntegrity = (dn.maskIntegrity === undefined ? 100 : dn.maskIntegrity);
            n.reconSeen = !!dn.reconSeen;
            n.offline = !!dn.offline;
            n.offlineReason = dn.offlineReason || '';
            n.offlineWeeks = dn.offlineWeeks || 0;
            n.income = LOS.nodeIncome(n);
          }
        });
      }
      // узлы, которых не было в старом сейве: год уже наступил — видимы сразу
      Object.keys(LOS.state.nodes).forEach(function (id) {
        var n = LOS.state.nodes[id];
        if (n.appearsYear <= LOS.state.year) {
          n.appeared = true;
          if (!n.hidden) n.visible = true;
        }
      });
      // майнер: старые форматы (v1 — markedId, v2 — miners{pct}) мигрируют в контур {id:true}
      LOS.state.miners = {};
      if (data.miners && typeof data.miners === 'object') {
        Object.keys(data.miners).forEach(function (id) {
          var v = data.miners[id];
          if (v === true || (typeof v === 'number' && v > 0)) LOS.state.miners[id] = true;
        });
      }
      if (data.markedId && !LOS.state.miners[data.markedId]) LOS.state.miners[data.markedId] = true;
      LOS.state.thermalWarnWeek = (data.thermalWarnWeek && typeof data.thermalWarnWeek === 'object') ? data.thermalWarnWeek : {};
      Object.keys(LOS.state.miners).forEach(function (id) {
        var mn = LOS.state.nodes[id];
        if (!mn || !mn.owned || mn.lost) delete LOS.state.miners[id]; // скрытый узел ещё жив
      });
      LOS.state.markedId = Object.keys(LOS.state.miners)[0] || null;
      LOS.state.activity = (data.activity && typeof data.activity === 'object') ? data.activity : {};
      LOS.state.scans = (data.scans && typeof data.scans === 'object') ? data.scans : {};
      LOS.state.minerSchedule = (data.minerSchedule && typeof data.minerSchedule === 'object') ? data.minerSchedule : {};
      LOS.addLog('Сейв v6 загружен.');
      return true;
    } catch (e) {
      return false;
    }
  };

  // Есть ли совместимый сейв v6 (кнопка «Продолжить»).
  LOS.hasSave = function () {
    try {
      var raw = global.localStorage.getItem(DATA.save.key);
      if (!raw) return false;
      var parsed = JSON.parse(raw);
      return !!(parsed && parsed.v === DATA.save.version);
    } catch (e) { return false; }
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
  // Ситуация на экране — по ней дирижёр выбирает музыку (audio.js).
  // Приоритет: AV-бой > потеря > взлом > паранойя > свой ПК/терминал > сервер >
  // эволюция > провайдер взят > старт > тишина.
  // opts.ignoreLoss — потеря узла звучит «реквиемом» лишь первые секунды.
  // Paranoia: порог от заметности (DATA.audio.detectionParanoia), гистерезис 5 п.п.
  LOS._paranoiaOn = false;
  LOS.paranoiaActive = function () {
    var det = LOS.state.detection || 0;
    var onAt = DATA.audio.detectionParanoia || 55;
    if (det >= onAt) LOS._paranoiaOn = true;
    else if (det < onAt - 5) LOS._paranoiaOn = false;
    return LOS._paranoiaOn;
  };

  LOS.gameContext = function (opts) {
    var st = LOS.state;
    if (st.avModalOpen || st.hidingOpen) return 'av';
    var ids = Object.keys(st.nodes);
    var hasLost = false, hacking = false, ownedCount = 0;
    ids.forEach(function (id) {
      var n = st.nodes[id];
      if (n.lost) hasLost = true;
      if (n.capturing) hacking = true;
      if (n.owned && !n.lost) ownedCount += 1;
    });
    if (hasLost && !(opts && opts.ignoreLoss)) return 'loss';
    if (hacking) return 'hack';
    if (LOS.paranoiaActive()) return 'paranoia';
    // внутри своей машины (панель или терминал): домашний ПК — «притаились»,
    // сервер провайдера/кольца — мрачные секвенсоры; дозвон до сервера — тоже
    var ui = LOS.ui || {};
    var panelOpen = !!(ui.machinePanel && ui.machinePanel.classList.contains('is-open'));
    var termId = LOS.terminal && LOS.terminal.openNodeId;
    var inside = termId ? st.nodes[termId]
      : (panelOpen && ui.selectedNodeId ? st.nodes[ui.selectedNodeId] : null);
    if (inside && inside.owned) return (inside.kind === 'isp' || inside.kind === 'ring') ? 'server' : 'pc';
    if (ui._dialing) return 'server';
    if (st.evolutionOpen) return 'kernel';
    if (st.ringRevealed) return 'isp';
    return ownedCount <= 4 ? 'start' : 'quiet';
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


  LOS.startGame = function () {
    LOS.state.screen = 'game';
    LOS.bus.emit('screen:change', 'game');
    LOS.startTicks();
    LOS.startAutosave();
    LOS.bus.emit('state:change');
  };
})(window);
