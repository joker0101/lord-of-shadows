/*
 * audio.js — звук игры: SFX, модем, звуки подключения и дирижёр генератора
 * музыки «SHADOWTRACKER». Файлов нет: всё синтезируется WebAudio.
 *  - composer.js сочиняет такты (зерно + стиль + накал),
 *  - synth.js их играет (инструменты и эффекты),
 *  - здесь: выбор стиля по ситуации, накал, плавные переходы и акценты.
 * Все звуковые реакции на события игры подписаны ЗДЕСЬ (ui.js звук не трогает,
 * кроме кликов интерфейса). Ровно ОДНА активная песня; старая уходит кроссфейдом.
 */
(function (global) {
  'use strict';

  var LOS = global.LOS || {};
  global.LOS = LOS;
  var DATA = global.LOS_DATA;

  var LOSS_MS = 22000;      // «реквием» после потери узла
  var GROWTH_MS = 24000;    // «Сеть растёт» после захвата
  var TRIUMPH_MS = 45000;   // тема Князя после взятия провайдера

  // ситуации, когда «ничего не происходит» — здесь играет фон (или момент-победа)
  var BACKGROUND = { start: 1, quiet: 1, isp: 1 };
  // тревога включается сразу, без задержки
  var URGENT = { av: 1, hack: 1, loss: 1, paranoia: 1, menu: 1 };

  var A = LOS.audio = {
    ctx: null,
    master: null,
    musicGain: null,
    sfxGain: null,
    alarmGain: null,
    musicLevel: 0.7,
    sfxLevel: 0.75,
    muted: false,
    autoMode: true,
    started: false,
    sfxCount: 0,
    track: null,          // id текущего стиля
    trackDisplay: '',     // имя для F3 и панели «Музыка»
    modemProfile: '',     // F3: 1985|1995|2000+
    schedulerTimer: null,
    rig: null,            // эффекты генератора (synth.js)
    deck: null,           // играющая песня
    sessionSeed: Math.floor(Math.random() * 1e9),
    _activeTracks: {},    // всегда ровно один активный стиль
    _songs: {},           // id → { bar, variant }: песня продолжается с места
    _pending: null,       // отложенная (плавная) смена стиля
    _trackContext: null,
    _previewTimer: null,
    _previewFrom: null,
    _lossUntil: 0,
    _moment: null,        // { track, until } — короткая тема-событие
    _hack: null,          // { start, end } — идёт захват узла
    _muffle: 0
  };

  function clamp01(v) { return Math.max(0, Math.min(1, v)); }
  function now() { return Date.now(); }

  // --- контекст и громкости ----------------------------------------------------
  A.ensure = function () {
    if (A.ctx) return A.ctx;
    try {
      var Ctx = global.AudioContext || global.webkitAudioContext;
      if (!Ctx) return null;
      var ctx = new Ctx();
      A.ctx = ctx;
      A.master = ctx.createGain();
      A.master.gain.value = A.muted ? 0 : 1;
      A.master.connect(ctx.destination);
      A.musicGain = ctx.createGain();
      A.sfxGain = ctx.createGain();
      A.alarmGain = ctx.createGain();
      A.alarmGain.gain.value = 0;
      A.musicGain.connect(A.master);
      A.sfxGain.connect(A.master);
      A.alarmGain.connect(A.master);
      var s = LOS.settings;
      if (s && typeof s.music === 'number') A.musicLevel = s.music / 100;
      if (s && typeof s.effects === 'number') A.sfxLevel = s.effects / 100;
      if (s && typeof s.autoMode === 'boolean') A.autoMode = s.autoMode;
      A.musicGain.gain.value = A.musicLevel;
      A.sfxGain.gain.value = A.sfxLevel;
    } catch (e) {
      A.ctx = null;
    }
    return A.ctx;
  };

  A.resume = function () {
    var ctx = A.ensure();
    if (ctx && ctx.state === 'suspended') ctx.resume();
  };

  A.setMusic = function (v) {
    A.musicLevel = LOS.util.clamp(v, 0, 1);
    if (A.musicGain) A.musicGain.gain.value = A.musicLevel;
  };

  A.setEffects = function (v) {
    A.sfxLevel = LOS.util.clamp(v, 0, 1);
    if (A.sfxGain) A.sfxGain.gain.value = A.sfxLevel;
  };

  A.setMute = function (m) {
    A.muted = !!m;
    if (A.master) A.master.gain.value = A.muted ? 0 : 1;
  };

  A.setAutoMode = function (on) { A.autoMode = !!on; };

  // --- примитивы SFX -----------------------------------------------------------
  function ready() {
    var ctx = A.ensure();
    return ctx && !A.muted ? ctx : null;
  }

  // тон с огибающей; f2 — glide к частоте
  function blip(t, freq, dur, type, gain, f2) {
    var ctx = A.ctx;
    var osc = ctx.createOscillator();
    var g = ctx.createGain();
    osc.type = type || 'sine';
    osc.frequency.setValueAtTime(freq, t);
    if (f2) osc.frequency.exponentialRampToValueAtTime(f2, t + dur);
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(gain, t + Math.min(0.005, dur / 3));
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    osc.connect(g);
    g.connect(A.sfxGain);
    osc.start(t);
    osc.stop(t + dur + 0.05);
  }

  var noiseBuf = null;
  function noise(t, dur, gain, freq, q) {
    var ctx = A.ctx;
    if (!noiseBuf) {
      noiseBuf = ctx.createBuffer(1, Math.floor(ctx.sampleRate * 0.5), ctx.sampleRate);
      var d = noiseBuf.getChannelData(0);
      for (var i = 0; i < d.length; i += 1) d[i] = Math.random() * 2 - 1;
    }
    var src = ctx.createBufferSource();
    src.buffer = noiseBuf;
    src.loop = true;
    var bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = freq || 2000;
    bp.Q.value = q || 0.8;
    var g = ctx.createGain();
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(gain, t + 0.003);
    g.gain.setValueAtTime(gain, t + Math.max(0.004, dur - 0.02));
    g.gain.linearRampToValueAtTime(0, t + dur);
    src.connect(bp);
    bp.connect(g);
    g.connect(A.sfxGain);
    src.start(t);
    src.stop(t + dur + 0.02);
  }

  // рецепты из gamedata.audio.sfx: notes (арпеджио) | freqs (аккорд) | from/to (свип) | freq
  A.sfx = function (name, gain, opt) {
    var ctx = ready();
    var r = DATA.audio.sfx[name];
    if (!ctx || !r) return;
    A.sfxCount += 1;
    var vol = typeof gain === 'number' ? gain : 1;
    var t = ctx.currentTime + 0.005;
    if (r.notes) {
      r.notes.forEach(function (f, i) { blip(t + i * r.dur, f, r.dur, r.type, vol * 0.15); });
    } else if (r.freqs) {
      r.freqs.forEach(function (f) { blip(t, f, r.dur * 0.5, r.type, vol * 0.15); });
    } else if (r.from !== undefined) {
      blip(t, r.from, r.dur, r.type, vol * 0.2, r.to);
    } else {
      blip(t, (opt && opt.freq) || r.freq, r.dur, r.type, vol * 0.2); // v1.1.12: высота от ползунка
    }
  };

  // --- звуки подключения ---------------------------------------------------------
  // pc — короткое реле и два бипа; terminal — восходящий логин;
  // server — три разнесённые стадии; disconnect — нисходящий обрыв.
  var DTMF = [[697, 1209], [770, 1336], [852, 1477], [941, 1336], [697, 1477], [770, 1209]];
  A._lastConnect = null;
  A._handshakeSrc = null;
  A._lastHandshake = null;
  // Настоящий dial-up handshake эпохи (ducking музыки — «обжорный дирижёр»).
  // seconds — сжатие под короткое соединение. Возвращает источник или null.
  A.modemHandshake = function (year, seconds) {
    var ctx = ready();
    if (!ctx || !LOS.modem || !LOS.modem.playHandshake) return null;
    try {
      A.stopHandshake();
      var src = LOS.modem.playHandshake(ctx, year || (LOS.state && LOS.state.year) || 1995, seconds);
      var g = ctx.createGain();
      g.gain.value = 0.85;
      src.connect(g);
      g.connect(A.sfxGain);
      src.start();
      A._handshakeSrc = src;
      A._lastHandshake = {
        year: year || (LOS.state && LOS.state.year) || 1995,
        seconds: (src.buffer && src.buffer.duration) || seconds || null
      };
      var rig = A.rig || ensureRig();
      if (rig) rig.duck(0.35, A._lastHandshake.seconds || 5);
      return src;
    } catch (e) { return null; }
  };
  A.stopHandshake = function () {
    var src = A._handshakeSrc;
    A._handshakeSrc = null;
    if (src && src.stop) { try { src.stop(); } catch (e) { /* уже остановился */ } }
  };
  A.connect = function (kind, seconds) {
    var ctx = ready();
    if (!ctx) return;
    A.sfxCount += 1;
    A._lastConnect = kind;
    var t = ctx.currentTime + 0.01;
    var i;
    if (kind === 'pc') {
      noise(t, 0.012, 0.3, 3200, 0.7);
      for (i = 0; i < 4; i += 1) blip(t + 0.04 + i * 0.045, i % 2 ? 1270 : 2225, 0.032, 'square', 0.035);
      blip(t + 0.25, 880, 0.07, 'sine', 0.08);
      blip(t + 0.36, 1760, 0.11, 'sine', 0.06);
    } else if (kind === 'terminal') {
      [523, 659, 784, 1047].forEach(function (f, k) { blip(t + k * 0.09, f, 0.065, 'triangle', 0.055); });
      noise(t + 0.39, 0.045, 0.035, 6000, 1.5);
    } else if (kind === 'server') {
      // классический dial-up handshake по эпохам (LOS.modem): набор, звонки, V.34/V.90
      if (A.modemHandshake((LOS.state && LOS.state.year) || 1995, seconds)) return;
      DTMF.forEach(function (pair, k) {
        var at = t + k * 0.14;
        blip(at, pair[0], 0.09, 'sine', 0.055);
        blip(at, pair[1], 0.09, 'sine', 0.055);
      });
      blip(t + 0.95, 2100, 0.4, 'sine', 0.075);
    } else if (kind === 'disconnect') {
      blip(t, 1400, 0.18, 'square', 0.05, 180);
      noise(t + 0.18, 0.012, 0.22, 2500, 0.7);
    }
  };

  // модем по эпохам (LOS.modem) — при старте захвата и в интро
  A.modem = function (profile) {
    var ctx = ready();
    if (!ctx) return;
    var p = profile || '1985';
    A.modemProfile = p;
    try {
      var src = LOS.modem.playProfile(ctx, p);
      var g = ctx.createGain();
      g.gain.value = 0.6;
      src.connect(g);
      g.connect(A.sfxGain);
      src.start();
      if (A.rig && src.buffer) A.rig.duck(0.5, Math.min(6, src.buffer.duration));
    } catch (e) { /* модем — украшение, без него игра идёт */ }
  };

  A.modemDrop = function () {
    var ctx = ready();
    if (!ctx) return;
    try {
      var src = LOS.modem.playDrop(ctx);
      var g = ctx.createGain();
      g.gain.value = 0.8;
      src.connect(g);
      g.connect(A.sfxGain);
      src.start();
    } catch (e) { /* игнор */ }
  };

  // короткая сирена при открытии AV-конфликта
  A.setAlarm = function (on) {
    var ctx = A.ctx;
    if (!ctx || !A.alarmGain) return;
    A.alarmGain.gain.setTargetAtTime(on ? 0.12 : 0, ctx.currentTime, 0.1);
    if (!on) return;
    var osc = ctx.createOscillator();
    var g = ctx.createGain();
    var t0 = ctx.currentTime;
    osc.type = 'square';
    osc.frequency.setValueAtTime(880, t0);
    osc.frequency.setValueAtTime(660, t0 + 0.25);
    g.gain.setValueAtTime(0.06, t0);
    g.gain.setValueAtTime(0.0001, t0 + 0.5);
    osc.connect(g);
    g.connect(A.alarmGain);
    osc.start(t0);
    osc.stop(t0 + 0.5);
  };

  // --- выбор музыки ----------------------------------------------------------------
  function trackCfg(id) {
    return DATA.audio.tracks[id] || DATA.audio.tracks.awakening;
  }

  function trackName(id) {
    var list = DATA.audio.trackList;
    for (var i = 0; i < list.length; i += 1) {
      if (list[i].id === id) return list[i].name;
    }
    return id;
  }

  // ситуация → стиль
  A.trackFor = function (context) {
    switch (context) {
      case 'av': return 'av_guard';
      case 'loss': return 'loss';
      case 'hack': return 'hack_run';
      case 'paranoia': return 'paranoia';
      case 'pc': return 'stealth';
      case 'server':
      case 'kernel': return 'prince_kernel';
      case 'start':
      case 'quiet':
      case 'isp': return 'quiet_drain';
      case 'intro1': return 'basement_1985';
      case 'intro2': return 'dialup_seance';
      default: return (LOS.state && LOS.state.menuTheme) || 'awakening';
    }
  };

  function lossActive() { return now() < A._lossUntil; }
  function momentActive() { return !!(A._moment && now() < A._moment.until); }

  function hackProgress() {
    var h = A._hack;
    if (!h) return 0;
    return clamp01((now() - h.start) / Math.max(1, h.end - h.start));
  }

  function anyCapturing() {
    var nodes = (LOS.state && LOS.state.nodes) || {};
    return Object.keys(nodes).some(function (id) { return nodes[id].capturing; });
  }

  // настоящая ситуация для музыки: реквием и «победы» — временные
  function effectiveContext(context) {
    if (context === 'loss' && !lossActive()) context = LOS.gameContext({ ignoreLoss: true });
    if (BACKGROUND[context] && momentActive()) return 'moment';
    return context;
  }

  function trackForEffective(ctxName) {
    return ctxName === 'moment' ? A._moment.track : A.trackFor(ctxName);
  }

  function currentGameContext() {
    return effectiveContext(LOS.gameContext({ ignoreLoss: !lossActive() }));
  }

  // Накал спокойных сцен ограничен 0.35; тревожные сохраняют динамику.
  var CALM = { menu: 1, start: 1, quiet: 1, pc: 1, isp: 1, moment: 1 };
  A._intensity = function () {
    var bases = {
      menu: 0.25, start: 0.15, quiet: 0.15, isp: 0.2, pc: 0.2, hack: 0.6,
      server: 0.55, kernel: 0.5, paranoia: 0.7, av: 1, loss: 0.1, moment: 0.25,
      intro1: 0.3, intro2: 0.3
    };
    try {
      var st = LOS.state || {};
      var ctxName = st.screen === 'game' ? currentGameContext()
        : (bases[A._lastContext] !== undefined ? A._lastContext : 'menu');
      var detV = Math.min(st.detection || 0, 100);
      var v = (bases[ctxName] !== undefined ? bases[ctxName] : 0.3) + detV / 100 * 0.4;
      // idle-эволюция: без смены контекста накал плавно дрейфует вверх (потолок за ~45 c)
      if (A._ctxSince) {
        var idleSec = (Date.now() - A._ctxSince) / 1000;
        v += Math.min(0.18, Math.max(0, idleSec) * 0.004);
      }
      if (ctxName === 'hack') v += 0.35 * hackProgress();
      if (CALM[ctxName]) v = Math.min(v, 0.35);
      if (st.ghost && !(ctxName === 'av' || ctxName === 'hack' || ctxName === 'loss')) v = Math.min(v, 0.05);
      if (A._previewTimer) v = Math.max(v, 0.8);
      return clamp01(v);
    } catch (e) { return 0.3; }
  };

  // --- песни и планировщик -------------------------------------------------------
  function songFor(id) {
    if (!A._songs[id]) A._songs[id] = { bar: 0, variant: 0 };
    return A._songs[id];
  }

  function seedFor(id) {
    return LOS.composer.hash(A.sessionSeed, id, songFor(id).variant);
  }

  // ноты такта без AudioContext (проверки и отладка)
  A._trackEvents = function (trackId, bar, intensity, seed) {
    if (!DATA.audio.tracks[trackId]) return [];
    return LOS.composer.composeBar(DATA.audio.tracks[trackId],
      seed === undefined ? seedFor(trackId) : seed, bar || 0,
      typeof intensity === 'number' ? intensity : 0.6).events;
  };

  function ensureRig() {
    if (!A.rig && A.ctx) {
      try { A.rig = LOS.synth.createRig(A.ctx, A.musicGain); } catch (e) { A.rig = null; }
    }
    return A.rig;
  }

  function dropDeck(fade) {
    var d = A.deck;
    if (!d) return;
    A._lastStyle = d.synth.style;
    A.deck = null;
    // вернёмся к песне — продолжим с ближайшей новой секции
    var S = LOS.composer.SECTION_BARS;
    songFor(d.id).bar = d.bar > 1 ? Math.ceil(d.bar / S) * S : 0;
    try { d.synth.fadeOut(fade); } catch (e) { /* игнор */ }
  }

  // На стыке новая дека настраивается к уже звучащей: root ±4 полутона,
  // BPM ±15%. Это не меняет composer/synth, а только параметры перехода.
  A._transitionStyle = function (from, to) {
    var previous = typeof from === 'string' ? trackCfg(from) : from;
    var target = typeof to === 'string' ? trackCfg(to) : to;
    var styled = Object.assign({}, target);
    if (!previous) return styled;
    if (typeof previous.root === 'number' && typeof styled.root === 'number') {
      styled.root = Math.max(previous.root - 4, Math.min(previous.root + 4, styled.root));
    }
    if (previous.bpm > 0 && styled.bpm > 0) {
      styled.bpm = Math.max(previous.bpm * 0.85, Math.min(previous.bpm * 1.15, styled.bpm));
    }
    return styled;
  };

  A._firstSectionBar = function (id) {
    var form = trackCfg(id).form || ['A'];
    var first = form.indexOf('intro');
    if (first < 0) first = form.indexOf('A');
    if (first < 0) first = form.indexOf('break');
    if (first < 0) first = 0;
    return Math.max(0, first * LOS.composer.SECTION_BARS);
  };

  A._contextDelay = function (context) {
    return context === 'pc' || context === 'server' ? 350 : (context === 'moment' ? 600 : 2000);
  };

  function startDeck(id, fadeIn, previousStyle) {
    var rig = ensureRig();
    if (!rig || !id) return;
    try {
      var cfg = A._transitionStyle(previousStyle || A._lastStyle, trackCfg(id));
      var saved = songFor(id);
      saved.bar = A._firstSectionBar(id);
      var synth = rig.createDeck(cfg);
      A.deck = {
        id: id, synth: synth, seed: seedFor(id), bar: saved.bar, step: 0,
        nextTime: A.ctx.currentTime + 0.06, data: null, intensity: 0
      };
      synth.fadeIn(fadeIn);
    } catch (e) { A.deck = null; }
  }

  // ТИШИНА — «под водой», пауза — приглушённо
  function updateMuffle() {
    if (!A.rig) return;
    var st = LOS.state || {};
    var freq = 19000;
    if (st.screen === 'game') {
      if (st.ghost) freq = 750;
      else if (st.paused && !st.avModalOpen && !st.hidingOpen) freq = 1100;
    }
    if (freq !== A._muffle) {
      A._muffle = freq;
      A.rig.setMuffle(freq);
    }
  }

  A.updateMuffle = updateMuffle;

  function playStep(deck) {
    var style = deck.synth.style;
    var s = deck.step % 16;
    if (s === 0 || !deck.data) {
      // idle-эволюция секции: тот же трек/стиль играет новую вариацию (seed), без рестарта
      var idleLimit = ((DATA.audio && DATA.audio.idleEvolveSec) || 45) * 1000;
      if (s === 0 && A._ctxSince && Date.now() - A._ctxSince > idleLimit && deck.id) {
        var songV = songFor(deck.id);
        songV.variant += 1;
        deck.seed = seedFor(deck.id);
        A._ctxSince = Date.now();
      }
      deck.intensity = A._intensity();
      deck.data = LOS.composer.composeBar(style, deck.seed, deck.bar, deck.intensity,
        { hacking: !!A._hack });
    }
    var t = deck.nextTime + (s % 2 ? (style.swing || 0) * deck.synth.stepDur : 0);
    var info = { intensity: deck.intensity, bar: deck.bar };
    var events = deck.data.events;
    for (var i = 0; i < events.length; i += 1) {
      if (events[i].step === s) deck.synth.play(events[i], t, info);
    }
  }

  function schedule() {
    var ctx = A.ctx;
    var deck = A.deck;
    if (!ctx || !deck) return;
    updateMuffle();
    var doc = global.document;
    var ahead = doc && doc.hidden ? 1.6 : 0.18; // в фоне таймеры браузера замедляются
    if (deck.nextTime < ctx.currentTime - 0.05) deck.nextTime = ctx.currentTime + 0.05;
    while (deck.nextTime < ctx.currentTime + ahead) {
      try { playStep(deck); } catch (e) { /* одна нота не должна ронять музыку */ }
      deck.step += 1;
      deck.nextTime += deck.synth.stepDur;
      if (deck.step % 16 === 0) deck.bar += 1;
    }
  }

  function stopScheduler() {
    if (A.schedulerTimer) {
      global.clearInterval(A.schedulerTimer);
      A.schedulerTimer = null;
    }
  }

  function restartScheduler() {
    if (!A.ctx) return;
    stopScheduler();
    if (!A.deck || A.deck.id !== A.track) {
      dropDeck(0.3);
      startDeck(A.track, 0.3);
    }
    A.schedulerTimer = global.setInterval(schedule, 25);
  }

  function cancelPending() {
    if (A._pending) {
      global.clearTimeout(A._pending.timer);
      A._pending = null;
    }
  }

  function setActive(id) {
    A.track = id;
    A.trackDisplay = trackName(id);
    A._activeTracks = {};
    A._activeTracks[id] = true;
  }

  // мгновенная смена стиля; urgent — короткий кроссфейд (тревога)
  A.playTrack = function (id, urgent) {
    if (!id) return;
    var ctx = A.ensure();
    cancelPending();
    A._lastContext = id;
    if (A.track === id) { setActive(id); return; }
    setActive(id);
    if (ctx && A.started) {
      var tense = urgent || id === 'av_guard' || id === 'hack_run';
      var previousStyle = A.deck && A.deck.synth.style;
      dropDeck(tense ? 0.45 : 1.6);
      startDeck(id, tense ? 0.06 : 1.2, previousStyle);
      if (id === 'av_guard') A.stinger('alert');
      if (!A.schedulerTimer) restartScheduler();
    }
    if (LOS.bus) LOS.bus.emit('music:track', A.trackDisplay);
  };

  // совместимость: setTrack(id, true) — только запомнить
  A.setTrack = function (id, silent) {
    if (silent) { setActive(id); return; }
    A.playTrack(id);
  };

  A.startMusic = function () {
    var ctx = A.ensure();
    if (!ctx) return;
    if (ctx.state === 'suspended') { try { ctx.resume(); } catch (e) { /* игнор */ } }
    A.started = true;
    if (!A.track) setActive((LOS.state && LOS.state.menuTheme) || 'awakening');
    if (!A.schedulerTimer || !A.deck || A.deck.id !== A.track) restartScheduler();
    A.musicGain.gain.setTargetAtTime(A.musicLevel, ctx.currentTime, 0.1);
  };

  A.stopMusic = function () {
    A.started = false;
    cancelPending();
    stopScheduler();
    dropDeck(0.1);
    A._activeTracks = {};
  };

  // новая случайная композиция в текущем стиле
  A.reroll = function () {
    if (!A.track) return;
    var song = songFor(A.track);
    song.variant += 1;
    song.bar = 0;
    if (A.ctx && A.started) {
      dropDeck(0.4);
      song.bar = 0;
      startDeck(A.track, 0.1);
      A.stinger('inject');
    }
  };

  // v1.1.10.1: превью играет БЕСКОНЕЧНО (без таймера возврата), пока его не остановят
  // (закрытие панели музыки / startMusic / updateContext после stopPreview).
  A.preview = function (id) {
    if (!A.ensure()) return;
    if (!A._previewTimer) A._previewFrom = A.track;
    A._previewTimer = true; // флаг (не таймер!): превью активно, авто-режим на паузе
    A._previewActiveId = id;
    A.playTrack(id);
  };
  A.stopPreview = function () {
    if (!A._previewTimer) return;
    A._previewTimer = null;
    A._previewActiveId = null;
    var previewFrom = A._previewFrom;
    A._previewFrom = null;
    var stNow = LOS.state || {};
    if (stNow.screen === 'menu') A.playTrack(stNow.menuTheme || (LOS.settings && LOS.settings.menuTheme) || 'awakening'); // v1.1.10.2: тема меню не слетает
    else if (previewFrom) A.playTrack(previewFrom);
    refresh();
  };

  // что играет сейчас (панель «Музыка»)
  A.nowPlaying = function () {
    var d = A.deck;
    var cfg = A.track ? trackCfg(A.track) : null;
    var data = d && d.data;
    return {
      title: A.trackDisplay || '—',
      genre: cfg ? cfg.genre : '',
      bpm: d && d.synth.style ? d.synth.style.bpm : (cfg ? cfg.bpm : 0),
      key: data ? data.key : '',
      chord: data ? data.chord : '',
      section: data ? data.section : '',
      bar: d ? d.bar + 1 : 0,
      step: d ? d.step % 16 : 0,
      intensity: d ? d.intensity : 0,
      events: data ? data.events : [],
      running: !!(d && A.started)
    };
  };

  // авто-смена стиля по ситуации: тревога — сразу, вход в ПК — почти сразу,
  // успокоение — с задержкой, чтобы музыка не дёргалась от каждого клика
  A.updateContext = function (context) {
    A._lastContext = context;
    if (!A.autoMode || A._previewTimer) return;
    var eff = effectiveContext(context);
    var id = trackForEffective(eff);
    if (id === A.track) {
      cancelPending();
      A._trackContext = eff;
      return;
    }
    function apply() {
      A.playTrack(id, !!URGENT[eff]);
      A._lastContext = context;
      A._trackContext = eff;
      A._ctxSince = Date.now();
    }
    var prev = A._trackContext;
    if (!A.started || !A.ctx || URGENT[eff] || !prev || prev === 'menu' ||
        A.track === 'basement_1985' || A.track === 'dialup_seance') {
      apply();
      return;
    }
    if (A._pending && A._pending.id === id) return;
    cancelPending();
    var delay = A._contextDelay(eff);
    A._pending = {
      id: id,
      timer: global.setTimeout(function () {
        A._pending = null;
        if (A.autoMode && !A._previewTimer) apply();
      }, delay)
    };
  };

  // пересчитать музыку по текущему состоянию игры
  function refresh() {
    var st = LOS.state;
    if (!st || (LOS.intro && LOS.intro.running)) return;
    if (st.screen === 'game') A.updateContext(LOS.gameContext());
  }
  function refreshSoon() { global.setTimeout(refresh, 0); }
  A.refresh = refresh;

  // --- музыкальные акценты (в тональности играющей песни) ---------------------
  A.stinger = function (kind) {
    var d = A.deck;
    if (!d || !A.started || A.muted || !A.ctx) return;
    var data = d.data || LOS.composer.composeBar(d.synth.style, d.seed, d.bar, 0.5);
    var sd = d.synth.stepDur;
    var t0 = Math.max(A.ctx.currentTime + 0.03, d.nextTime);
    var root = data.rootMidi;
    var sc = data.scale;
    function n(deg, oct) { return root + 12 * oct + LOS.composer.degSemi(sc, deg); }
    function play(step, ev) { d.synth.play(ev, t0 + step * sd, { intensity: 0.8, bar: d.bar }); }
    var i;
    if (kind === 'hack') {            // начат захват: «подбор пароля»
      for (i = 0; i < 12; i += 1) play(i * 0.5, { type: 'arp', midi: n((i * 3) % 8, 3), len: 1, vel: 0.9 });
      play(0, { type: 'riser', len: 8, vel: 0.6 });
    } else if (kind === 'win') {      // узел наш
      [0, 2, 4, 7, 9, 11].forEach(function (deg, k) { play(k, { type: 'arp', midi: n(deg, 3), len: 2, vel: 1.2 }); });
      play(6, { type: 'bell', midi: n(7, 4), vel: 1.3 });
      play(6, { type: 'crash', vel: 0.6 });
    } else if (kind === 'lost') {     // узел потерян
      play(0, { type: 'impact', vel: 1 });
      [7, 5, 4, 2, 1, 0].forEach(function (deg, k) { play(k * 2, { type: 'lead', midi: n(deg, 3), len: 2, vel: 1 }); });
    } else if (kind === 'alert') {    // антивирус
      play(0, { type: 'impact', vel: 0.8 });
      [0, 3, 6].forEach(function (st) {
        play(st, { type: 'stab', midis: [root + 36, root + 37, root + 42], vel: 1.4 });
      });
    } else if (kind === 'inject') {   // модуль / подсказка / новый вариант
      for (i = 0; i < 16; i += 1) play(i * 0.5, { type: 'arp', midi: n([0, 2, 4, 7][i % 4], 2 + Math.floor(i / 4) % 3), len: 1, vel: 1 });
      play(8, { type: 'bell', midi: n(4, 4), vel: 1 });
    } else if (kind === 'breach') {   // открыт интернет
      play(0, { type: 'impact', vel: 0.7 });
      play(0, { type: 'crash', vel: 0.8 });
      [0, 3, 6, 8].forEach(function (st) {
        play(st, { type: 'stab', midis: [n(0, 3), n(2, 3), n(4, 3), n(7, 3)], vel: 0.9 });
      });
    }
  };

  // --- реакции на события игры ----------------------------------------------------
  if (LOS.bus) {
    var on = LOS.bus.on;

    on('screen:change', function (name) {
      if (name === 'game') { A._lossUntil = 0; refresh(); }
      else if (name === 'menu') A.updateContext('menu');
      updateMuffle();
    });
    on('state:change', refresh);
    on('ui:context', refreshSoon);   // открыли/закрыли панель, терминал, эволюцию

    on('capture:start', function (p) {
      var sec = (p && p.sec) || 5;
      A._hack = { start: now(), end: now() + sec * 1000 };
      A.stinger('hack');
      // соединение — всегда с модемом эпохи (сжат под длительность захвата)
      A.modemHandshake((LOS.state && LOS.state.year) || 1995, Math.max(2.4, Math.min(5.2, sec)));
      refreshSoon();
    });
    on('capture:done', function () {
      if (!anyCapturing()) A._hack = null;
      A._moment = { track: 'three_machines', until: now() + GROWTH_MS };
      A.sfx('capture', 0.6);
      A.stinger('win');
      refreshSoon();
    });
    on('ring:reveal', function () {
      A._moment = { track: 'prince_theme', until: now() + TRIUMPH_MS };
      A.stinger('breach');
      refreshSoon();
    });
    on('av:open', function () {
      A.setAlarm(true);
      A.updateContext('av');
    });
    on('av:close', function () {
      A.setAlarm(false);
      refreshSoon();
    });
    on('hiding:open', function () {
      A.sfx('notice', 0.7);
      refreshSoon();
    });
    on('hiding:close', function () {
      A.setAlarm(false);
      refreshSoon();
    });
    on('node:noticed', function () {
      A.sfx('notice', 0.8);
      A.stinger('alert');
    });
    on('node:lost', function () {
      A._lossUntil = now() + LOSS_MS;
      A.modemDrop();
      A.sfx('loss', 0.7);
      if (A.rig) A.rig.duck(0.5, 1.2);
      A.stinger('lost');
      refreshSoon();
    });
    on('module:install', function () {
      A.sfx('inject', 0.6);
      A.stinger('inject');
    });
    on('hint:applied', function () { A.stinger('inject'); });

    // раз в секунду: истёк реквием/момент, взлом идёт или закончился
    global.setInterval(function () {
      if (!A.started) return;
      if (A._hack && !anyCapturing()) A._hack = null;
      refresh();
    }, 1000);
  }
})(window);
