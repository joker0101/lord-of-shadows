/*
 * audio.js — Web Audio API, полный синтез 8-бит (файлов нет).
 * Контекст создаётся по первому жеству (клик в меню). Настройки: ползунки
 * Музыка/Эффекты + mute в HUD.
 * 10 треков (детерминированные паттерны из seed, макс 4 голоса;
 * lead −6dB, pad −12dB, bass −9dB, drums −10dB, pad +3dB при lead).
 * MusicEngine: ровно ONE активный трек — playTrack(id): fade-out 0.6с →
 * ПОЛНЫЙ стоп lookahead-планировщика → старт нового. Быстрая смена без наслоений.
 * SFX-рецепты из gamedata. До первого жества — тишина; Анимации-ВЫКЛ музыку не глушат.
 */
(function (global) {
  'use strict';

  var LOS = global.LOS || {};
  global.LOS = LOS;
  var DATA = global.LOS_DATA;

  LOS.audio = {
    ctx: null,
    master: null,
    musicGain: null,
    sfxGain: null,
    alarmGain: null,
    musicLevel: 0.7,
    sfxLevel: 0.75,
    muted: false,
    schedulerTimer: null,
    nextNoteTime: 0,
    step: 0,
    started: false,
    sfxCount: 0,
    track: null,          // id текущего трека
    trackDisplay: '',     // имя для F3
    modemProfile: '',     // F3: 1985|1995|2000+
    _noiseBuf: null,
    _fadeTimer: null,
    _previewTimer: null,
    _previewFrom: null,
    _activeTracks: {},    // для assert: активные треки всегда == 1
    _voices: [],          // активные осцилляторы для полного стопa
    autoMode: true
  };

  LOS.audio.ensure = function () {
    if (LOS.audio.ctx) return LOS.audio.ctx;
    try {
      var Ctx = global.AudioContext || global.webkitAudioContext;
      if (!Ctx) return null;
      var ctx = new Ctx();
      LOS.audio.ctx = ctx;
      LOS.audio.master = ctx.createGain();
      LOS.audio.master.gain.value = 1;
      LOS.audio.master.connect(ctx.destination);
      LOS.audio.musicGain = ctx.createGain();
      LOS.audio.sfxGain = ctx.createGain();
      LOS.audio.alarmGain = ctx.createGain();
      LOS.audio.alarmGain.gain.value = 0;
      LOS.audio.musicGain.connect(LOS.audio.master);
      LOS.audio.sfxGain.connect(LOS.audio.master);
      LOS.audio.alarmGain.connect(LOS.audio.master);
      var settings = global.LOS && global.LOS.settings;
      if (settings && typeof settings.music === 'number') LOS.audio.musicLevel = settings.music / 100;
      if (settings && typeof settings.effects === 'number') LOS.audio.sfxLevel = settings.effects / 100;
      if (settings && typeof settings.autoMode === 'boolean') LOS.audio.autoMode = settings.autoMode;
      LOS.audio.musicGain.gain.value = LOS.audio.muted ? 0 : LOS.audio.musicLevel;
      LOS.audio.sfxGain.gain.value = LOS.audio.muted ? 0 : LOS.audio.sfxLevel;
      var len = Math.floor(ctx.sampleRate * 0.5);
      LOS.audio._noiseBuf = ctx.createBuffer(1, len, ctx.sampleRate);
      var chan = LOS.audio._noiseBuf.getChannelData(0);
      for (var i = 0; i < len; i += 1) chan[i] = Math.random() * 2 - 1;
    } catch (e) {
      LOS.audio.ctx = null;
    }
    return LOS.audio.ctx;
  };

  LOS.audio.resume = function () {
    var ctx = LOS.audio.ensure();
    if (ctx && ctx.state === 'suspended') ctx.resume();
  };

  LOS.audio.setMusic = function (v) {
    LOS.audio.musicLevel = LOS.util.clamp(v, 0, 1);
    if (LOS.audio.musicGain) LOS.audio.musicGain.gain.value = LOS.audio.muted ? 0 : LOS.audio.musicLevel;
  };

  LOS.audio.setEffects = function (v) {
    LOS.audio.sfxLevel = LOS.util.clamp(v, 0, 1);
    if (LOS.audio.sfxGain) LOS.audio.sfxGain.gain.value = LOS.audio.muted ? 0 : LOS.audio.sfxLevel;
  };

  LOS.audio.setMute = function (m) {
    LOS.audio.muted = !!m;
    if (LOS.audio.master) LOS.audio.master.gain.value = LOS.audio.muted ? 0 : 1;
  };

  LOS.audio.setAutoMode = function (on) {
    LOS.audio.autoMode = !!on;
  };

  // --- базовый тон -----------------------------------------------------------
  function tone(freq, dur, type, gain, target) {
    var ctx = LOS.audio.ctx;
    if (!ctx) return;
    var osc = ctx.createOscillator();
    var g = ctx.createGain();
    osc.type = type || 'sine';
    osc.frequency.value = freq;
    var t0 = ctx.currentTime;
    g.gain.setValueAtTime(0, t0);
    g.gain.linearRampToValueAtTime(gain || 0.2, t0 + 0.005);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    osc.connect(g);
    g.connect(target || LOS.audio.sfxGain);
    osc.start(t0);
    osc.stop(t0 + dur + 0.05);
  }

  function toneAt(freq, dur, type, gain, time, target) {
    var ctx = LOS.audio.ctx;
    if (!ctx) return;
    var osc = ctx.createOscillator();
    var g = ctx.createGain();
    osc.type = type || 'sine';
    osc.frequency.value = freq;
    g.gain.setValueAtTime(0, time);
    g.gain.linearRampToValueAtTime(gain, time + 0.005);
    g.gain.exponentialRampToValueAtTime(0.0001, time + dur);
    osc.connect(g);
    g.connect(target || LOS.audio.musicGain);
    osc.start(time);
    osc.stop(time + dur + 0.05);
    osc.onended = function () {
      var arr = LOS.audio._voices;
      var k = arr.indexOf(osc);
      if (k >= 0) arr.splice(k, 1);
    };
    LOS.audio._voices.push(osc);
  }

  function sweep(from, to, dur, type, gain) {
    var ctx = LOS.audio.ctx;
    if (!ctx) return;
    var osc = ctx.createOscillator();
    var g = ctx.createGain();
    osc.type = type || 'sawtooth';
    var t0 = ctx.currentTime;
    osc.frequency.setValueAtTime(from, t0);
    osc.frequency.exponentialRampToValueAtTime(to, t0 + dur);
    g.gain.setValueAtTime(0, t0);
    g.gain.linearRampToValueAtTime(gain || 0.15, t0 + 0.05);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    osc.connect(g);
    g.connect(LOS.audio.sfxGain);
    osc.start(t0);
    osc.stop(t0 + dur + 0.05);
  }

  function noiseAt(dur, gain, time) {
    var ctx = LOS.audio.ctx;
    if (!ctx || !LOS.audio._noiseBuf) return;
    var src = ctx.createBufferSource();
    src.buffer = LOS.audio._noiseBuf;
    var g = ctx.createGain();
    g.gain.setValueAtTime(0, time);
    g.gain.linearRampToValueAtTime(gain, time + 0.003);
    g.gain.exponentialRampToValueAtTime(0.0001, time + dur);
    src.connect(g);
    g.connect(LOS.audio.musicGain);
    src.start(time);
    src.stop(time + dur + 0.05);
    src.onended = function () {
      var arr = LOS.audio._voices;
      var k = arr.indexOf(src);
      if (k >= 0) arr.splice(k, 1);
    };
    LOS.audio._voices.push(src);
  }

  // --- SFX -------------------------------------------------------------------
  LOS.audio.sfx = function (name, gain) {
    var ctx = LOS.audio.ensure();
    if (!ctx) return;
    if (LOS.audio.muted) return;
    LOS.audio.sfxCount += 1;
    var r = DATA.audio.sfx[name];
    if (!r) return;
    var vol = typeof gain === 'number' ? gain : 1;
    if (r.notes) {
      r.notes.forEach(function (f, i) {
        global.setTimeout(function () { tone(f, r.dur, r.type, (gain || 0.3) * 0.5); }, i * r.dur * 1000);
      });
      return;
    }
    if (r.freqs) {
      r.freqs.forEach(function (f) { tone(f, r.dur * 0.5, r.type, vol * 0.15); });
      return;
    }
    if (r.from !== undefined) {
      sweep(r.from, r.to, r.dur, r.type, vol * 0.2);
      return;
    }
    tone(r.freq, r.dur, r.type, vol * 0.2);
  };

  // Модем через LOS.modem (профили по эпохам)
  LOS.audio.modem = function (profile) {
    var ctx = LOS.audio.ensure();
    if (!ctx || LOS.audio.muted) return;
    var p = profile || '1985';
    LOS.audio.modemProfile = p;
    try {
      var src = LOS.modem.playProfile(ctx, p);
      var g = ctx.createGain();
      g.gain.value = 0.6;
      src.connect(g);
      g.connect(LOS.audio.sfxGain);
      src.start();
    } catch (e) { /* игнор */ }
  };

  // Модемный провал при потере узла
  LOS.audio.modemDrop = function () {
    var ctx = LOS.audio.ensure();
    if (!ctx || LOS.audio.muted) return;
    try {
      var src = LOS.modem.playDrop(ctx);
      var g = ctx.createGain();
      g.gain.value = 0.8;
      src.connect(g);
      g.connect(LOS.audio.sfxGain);
      src.start();
    } catch (e) { /* игнор */ }
  };

  // --- 8-бит музыка: ровно ONE активный трек ---------------------------------
  function midiFreq(root, semi) {
    return root * Math.pow(2, semi / 12);
  }

  // v1.0.5: натуральный минор S=[0,2,3,5,7,8,10]; полутон степени d =
  // S[(d-1)%7]+12*floor((d-1)/7); '2b' → 1 (ниже II).
  var NAT_MINOR = [0, 2, 3, 5, 7, 8, 10];
  function scaleSemi(d) {
    if (d === '2b') return 1;
    var idx = (d - 1) % 7;
    if (idx < 0) idx += 7;
    return NAT_MINOR[idx] + 12 * Math.floor((d - 1) / 7);
  }

  function trackCfg(name) {
    return DATA.audio.tracks[name] || DATA.audio.tracks.awakening;
  }

  function trackName(id) {
    var list = DATA.audio.trackList;
    for (var i = 0; i < list.length; i += 1) {
      if (list[i].id === id) return list[i].name;
    }
    return id;
  }

  // приоритет контекста
  LOS.audio.trackFor = function (context) {
    if (context === 'av') return 'av_guard';
    if (context === 'loss') return 'loss';
    if (context === 'paranoia') return 'paranoia';
    if (context === 'pc') return 'quiet_drain';
    if (context === 'server') return 'prince_kernel';
    if (context === 'kernel') return 'prince_kernel';
    if (context === 'isp') return 'prince_theme';
    if (context === 'start') return 'three_machines';
    if (context === 'quiet') return 'quiet_drain';
    if (context === 'intro1') return 'basement_1985';
    if (context === 'intro2') return 'dialup_seance';
    if (context === 'menu') return LOS.state && LOS.state.menuTheme ? LOS.state.menuTheme : 'awakening';
    return 'awakening';
  };

  // запихнуть все pending-ноты в очередь через lookahead-планировщик
  // и отслеживать активные треки для assert: всегда ровно 1
  LOS.audio._activeCount = function () {
    return LOS.audio._activeTracks[LOS.audio.track] ? 1 : 0;
  };

  // --- v1.0.6: сцены-текстуры вместо мелодий (TZ-v1.0.6-MUSIC-REWORK §1) -------
  // Дрон-стек (пилы+суб через lowpass с LFO) + шумовая текстура (bandpass, LFO)
  // + Karplus-pluck + саб/тик пульс + сирена (только av). Без lead-арпеджио,
  // chirp, барабанов и пэд-волны B/B2/B3. _sceneFor/_trackEvents/_intensity —
  // чистые функции (без AudioContext): единственный источник звука и теста.

  function clamp01(v) { return Math.max(0, Math.min(1, v)); }

  LOS.audio._intensity = function () {
    var bases = {
      menu: 0.25, start: 0.35, quiet: 0.15, pc: 0.15, server: 0.55, kernel: 0.55,
      paranoia: 0.8, av: 1, loss: 0.1, isp: 0.7, intro1: 0.3, intro2: 0.3
    };
    try {
      var ctxName = (typeof LOS.gameContext === 'function')
        ? LOS.gameContext() : (LOS.audio._lastContext || 'menu');
      var base = Object.prototype.hasOwnProperty.call(bases, ctxName) ? bases[ctxName] : 0.3;
      var det = (LOS.state && typeof LOS.state.detection === 'number') ? LOS.state.detection : 0;
      var v = base + Math.min(det, 100) / 100 * 0.5;
      if (LOS.state && LOS.state.ghost) v = Math.min(v, 0.05); // M1: ТИШИНА душит интенсивность
      return clamp01(v);
    } catch (e) { return 0.3; }
  };

  LOS.audio._sceneFor = function (trackId, intensity, bar) {
    var cfg = trackCfg(trackId);
    var b = (typeof bar === 'number' && bar >= 0) ? Math.floor(bar) : 0;
    var inten = clamp01(typeof intensity === 'number' ? intensity : 0.5);
    var prog = cfg.prog && cfg.prog.length ? cfg.prog : [1];
    var C = prog[b % prog.length];
    function degFreq(deg, mult) {
      return cfg.rootHz * mult * Math.pow(2, scaleSemi(deg) / 12);
    }
    var cutoff = cfg.cutoff * (1 + 2 * inten);
    return {
      trackId: trackId, bar: b, intensity: inten, rootHz: cfg.rootHz, chordDeg: C,
      droneFreqs: [cfg.rootHz, degFreq(C, 2), degFreq(C + 2, 2), degFreq(C + 4, 2)],
      tritoneFreq: cfg.rootHz * 2 * Math.pow(2, 6 / 12),
      cutoff: cutoff, cutoffLfoDepth: cutoff * 0.3, cutoffLfoRate: 0.05 + 0.05 * inten,
      noiseGain: cfg.noiseGain * (0.4 + inten), noiseFreq: cfg.cutoff * 2 * (1 + inten),
      dark: cfg.dark, siren: trackId === 'av_guard',
      pulseGain: 0.55 + 0.75 * inten, pluckGain: 0.6 + 0.6 * inten
    };
  };

  LOS.audio._trackEvents = function (trackId, barCount) {
    var cfg = DATA.audio.tracks[trackId];
    if (!cfg) return [];
    var out = [];
    var bars = (typeof barCount === 'number' && barCount > 0) ? Math.floor(barCount) : 1;
    var prog = cfg.prog && cfg.prog.length ? cfg.prog : [1];
    for (var bar = 0; bar < bars; bar += 1) {
      var C = prog[bar % prog.length];
      var shift = C - 1;
      (cfg.pluck || []).forEach(function (d, i) {
        if (!d) return;
        var deg = d === '2b' ? (2 + shift) : d + shift;
        var semi = d === '2b' ? scaleSemi(deg) - 1 : scaleSemi(deg);
        out.push({
          step: i, bar: bar, kind: 'pluck',
          freq: cfg.rootHz * 4 * Math.pow(2, semi / 12), gain: 0.22
        });
      });
      (cfg.pulse || '').split('').forEach(function (ch, i) {
        if (ch === 'S') out.push({ step: i, bar: bar, kind: 'sub', freq: 0, gain: 0.5 });
        else if (ch === 't') out.push({ step: i, bar: bar, kind: 'tick', freq: 0, gain: 0.07 });
      });
    }
    return out;
  };

  function _sceneState() {
    if (!LOS.audio._sceneNodes) LOS.audio._sceneNodes = [];
    if (!LOS.audio._pluckNodes) LOS.audio._pluckNodes = [];
    return LOS.audio;
  }

  function _stopScene() {
    _sceneState();
    LOS.audio._sceneNodes.forEach(function (n) {
      try { if (n.stop) n.stop(); } catch (e) { /* уже остановлен */ }
      try { if (n.disconnect) n.disconnect(); } catch (e) { /* игнор */ }
    });
    LOS.audio._sceneNodes = [];
    LOS.audio._pluckNodes.forEach(function (rec) {
      try { rec.src.stop(); } catch (e) { /* игнор */ }
      try { rec.out.disconnect(); } catch (e) { /* игнор */ }
    });
    LOS.audio._pluckNodes = [];
    LOS.audio._scene = null;
  }

  function _startScene(trackId) {
    var ctx = LOS.audio.ctx;
    _sceneState();
    if (!ctx || !trackId) return;
    _stopScene();
    try {
      var sc = LOS.audio._sceneFor(trackId, LOS.audio._intensity(), 0);
      var inten = sc.intensity;
      var nodes = LOS.audio._sceneNodes;
      function reg(n) { nodes.push(n); return n; }
      var cutoffF = ctx.createBiquadFilter();
      cutoffF.type = 'lowpass'; cutoffF.frequency.value = sc.cutoff; cutoffF.Q.value = 0.7;
      cutoffF.connect(LOS.audio.musicGain); reg(cutoffF);
      var droneGain = ctx.createGain(); droneGain.gain.value = 0.42;
      droneGain.connect(cutoffF); reg(droneGain);
      var droneOscs = [];
      [
        { f: sc.droneFreqs[0], t: 'sine', d: 0 },
        { f: sc.droneFreqs[1], t: 'sawtooth', d: -5 },
        { f: sc.droneFreqs[2], t: 'sawtooth', d: 5 },
        { f: sc.droneFreqs[3], t: 'sawtooth', d: 0 }
      ].forEach(function (sp) {
        var o = ctx.createOscillator();
        o.type = sp.t; o.frequency.value = sp.f; o.detune.value = sp.d;
        o.connect(droneGain); o.start(); reg(o); droneOscs.push(o);
      });
      var tritGain = ctx.createGain(); tritGain.gain.value = sc.dark * 0.15;
      tritGain.connect(droneGain); reg(tritGain);
      var trit = ctx.createOscillator();
      trit.type = 'sawtooth'; trit.frequency.value = sc.tritoneFreq;
      trit.connect(tritGain); trit.start(); reg(trit);
      var lfo = ctx.createOscillator(); lfo.type = 'sine'; lfo.frequency.value = sc.cutoffLfoRate;
      var lfoG = ctx.createGain(); lfoG.gain.value = sc.cutoffLfoDepth;
      lfo.connect(lfoG); lfoG.connect(cutoffF.frequency); lfo.start(); reg(lfo); reg(lfoG);
      var noiseSrc = ctx.createBufferSource();
      noiseSrc.buffer = LOS.audio._noiseBuf; noiseSrc.loop = true;
      var bp = ctx.createBiquadFilter();
      bp.type = 'bandpass'; bp.frequency.value = sc.noiseFreq; bp.Q.value = 1.1;
      var nGain = ctx.createGain(); nGain.gain.value = sc.noiseGain * 0.16;
      noiseSrc.connect(bp); bp.connect(nGain); nGain.connect(LOS.audio.musicGain);
      noiseSrc.start(); reg(noiseSrc); reg(bp); reg(nGain);
      var nLfo = ctx.createOscillator(); nLfo.type = 'sine'; nLfo.frequency.value = 0.07;
      var nLfoG = ctx.createGain(); nLfoG.gain.value = sc.noiseFreq * 0.3;
      nLfo.connect(nLfoG); nLfoG.connect(bp.frequency); nLfo.start(); reg(nLfo); reg(nLfoG);
      var sirenGain = null;
      if (sc.siren) {
        var bp2 = ctx.createBiquadFilter();
        bp2.type = 'bandpass'; bp2.frequency.value = 900; bp2.Q.value = 2;
        sirenGain = ctx.createGain(); sirenGain.gain.value = 0.015 + 0.05 * inten;
        var sirenOsc = ctx.createOscillator();
        sirenOsc.type = 'square'; sirenOsc.frequency.value = 825;
        sirenOsc.connect(bp2); bp2.connect(sirenGain); sirenGain.connect(LOS.audio.musicGain);
        sirenOsc.start(); reg(sirenOsc); reg(bp2); reg(sirenGain);
        var sLfo = ctx.createOscillator(); sLfo.type = 'square'; sLfo.frequency.value = 0.7;
        var sLfoG = ctx.createGain(); sLfoG.gain.value = 125;
        sLfo.connect(sLfoG); sLfoG.connect(sirenOsc.frequency); sLfo.start(); reg(sLfo); reg(sLfoG);
      }
      LOS.audio._scene = {
        trackId: trackId, cutoffFilter: cutoffF, droneOscs: droneOscs,
        noiseGainNode: nGain, bandpass: bp, sirenGainNode: sirenGain
      };
    } catch (e) { LOS.audio._scene = null; }
  }

  function _updateSceneBar(trackId, bar, when) {
    var ctx = LOS.audio.ctx;
    var scn = LOS.audio._scene;
    if (!ctx || !scn || scn.trackId !== trackId) return;
    var t = (typeof when === 'number') ? when : ctx.currentTime;
    var sc = LOS.audio._sceneFor(trackId, LOS.audio._intensity(), bar || 0);
    try {
      scn.cutoffFilter.frequency.setTargetAtTime(sc.cutoff, t, 0.4);
      for (var i = 0; i < 4 && i < scn.droneOscs.length; i += 1) {
        scn.droneOscs[i].frequency.setTargetAtTime(sc.droneFreqs[i], t, 0.4);
      }
      scn.noiseGainNode.gain.setTargetAtTime(sc.noiseGain * 0.16, t, 0.4);
      scn.bandpass.frequency.setTargetAtTime(sc.noiseFreq, t, 0.4);
      if (scn.sirenGainNode) scn.sirenGainNode.gain.setTargetAtTime(0.015 + 0.05 * sc.intensity, t, 0.4);
    } catch (e) { /* игнор */ }
  }

  function _pluckAt(freq, time, gain) {
    var ctx = LOS.audio.ctx;
    if (!ctx || !LOS.audio._noiseBuf || !freq) return;
    _sceneState();
    if (LOS.audio._pluckNodes.length >= 3) return;
    var delay = ctx.createDelay(0.1);
    delay.delayTime.value = 1 / freq;
    var fb = ctx.createGain(); fb.gain.value = 0.82;
    var lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 1800;
    var out = ctx.createGain();
    out.gain.setValueAtTime(gain, time);
    out.gain.exponentialRampToValueAtTime(0.0001, time + 1.2);
    var src = ctx.createBufferSource(); src.buffer = LOS.audio._noiseBuf;
    src.connect(delay); delay.connect(lp); lp.connect(out); out.connect(LOS.audio.musicGain);
    delay.connect(fb); fb.connect(delay);
    src.start(time); src.stop(time + 0.06);
    var rec = { src: src, out: out, delay: delay, filter: lp, fb: fb };
    LOS.audio._pluckNodes.push(rec);
    if (global.setTimeout) global.setTimeout(function () {
      var arr = LOS.audio._pluckNodes;
      var k = arr.indexOf(rec);
      if (k >= 0) arr.splice(k, 1);
      [delay, lp, out, fb].forEach(function (n) { try { n.disconnect(); } catch (e) { /* игнор */ } });
    }, 1400);
  }

  function _subAt(time, gain) {
    var ctx = LOS.audio.ctx;
    if (!ctx) return;
    var osc = ctx.createOscillator();
    var g = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(130, time);
    osc.frequency.exponentialRampToValueAtTime(42, time + 0.18);
    g.gain.setValueAtTime(0, time);
    g.gain.linearRampToValueAtTime(gain, time + 0.005);
    g.gain.exponentialRampToValueAtTime(0.0001, time + 0.22);
    osc.connect(g); g.connect(LOS.audio.musicGain);
    osc.start(time); osc.stop(time + 0.27);
  }

  function _tickAt(time, gain) {
    var ctx = LOS.audio.ctx;
    if (!ctx || !LOS.audio._noiseBuf) return;
    var src = ctx.createBufferSource(); src.buffer = LOS.audio._noiseBuf;
    var hp = ctx.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = 3000;
    var g = ctx.createGain();
    g.gain.setValueAtTime(gain, time);
    g.gain.exponentialRampToValueAtTime(0.0001, time + 0.05);
    src.connect(hp); hp.connect(g); g.connect(LOS.audio.musicGain);
    src.start(time); src.stop(time + 0.07);
  }

  LOS.audio._playStep = function (step, time, beat) {
    var ctx = LOS.audio.ctx;
    if (!ctx) return;
    var trackId = LOS.audio.track;
    if (!trackId) return;
    var bar = Math.floor(step / 16);
    var stepInBar = step % 16;
    if (stepInBar === 0) _updateSceneBar(trackId, bar, time);
    var sc = LOS.audio._sceneFor(trackId, LOS.audio._intensity(), bar);
    var events = LOS.audio._trackEvents(trackId, bar + 1);
    var voices = 0;
    for (var i = 0; i < events.length; i += 1) {
      var ev = events[i];
      if (ev.bar !== bar || ev.step !== stepInBar) continue;
      if (voices >= 4) continue;
      if (ev.kind === 'pluck') { _pluckAt(ev.freq, time, ev.gain * sc.pluckGain); voices += 1; }
      else if (ev.kind === 'sub') { _subAt(time, ev.gain * sc.pulseGain); voices += 1; }
      else if (ev.kind === 'tick') { _tickAt(time, ev.gain * sc.pulseGain); voices += 1; }
    }
  };

  LOS.audio.playTrack = function (name) {
    if (!name) return;
    var ctx = LOS.audio.ensure();
    LOS.audio._activeTracks = {};
    LOS.audio._lastContext = name;
    LOS.audio._lastReason = 'manual';
    if (LOS.audio.track === name) { return; }
    LOS.audio.track = name;
    LOS.audio.trackDisplay = trackName(name);
    LOS.audio._activeTracks[name] = true;
    if (!ctx) { LOS.audio._restartScheduler(); return; }
    if (!LOS.audio.started) {
      LOS.audio._restartScheduler();
      LOS.audio._restoreMusicGain();
      LOS.bus.emit('music:track', LOS.audio.trackDisplay);
      return;
    }
    // fade-out старого 0.6с
    LOS.audio.musicGain.gain.setTargetAtTime(0, ctx.currentTime, 0.1);
    // ПОЛНЫЙ стоп lookahead-планировщика + pending-нот старого трека (и его сцены)
    LOS.audio._stopScheduler();
    LOS.audio._stopVoices();
    if (global.clearTimeout) global.clearTimeout(LOS.audio._fadeTimer);
    LOS.audio._fadeTimer = global.setTimeout(function () {
      LOS.audio._restartScheduler();
      LOS.audio._restoreMusicGain();
    }, 600);
    LOS.bus.emit('music:track', LOS.audio.trackDisplay);
  };

  // полный стоп всех запланированных/активных нот и таймеров (и сцены v1.0.6)
  LOS.audio._stopVoices = function () {
    _stopScene();
    if (LOS.audio._voices && LOS.audio._voices.length) {
      for (var i = 0; i < LOS.audio._voices.length; i += 1) {
        try { LOS.audio._voices[i].stop(); } catch (e) { /* уже остановлен */ }
      }
      LOS.audio._voices = [];
    }
  };

  // обратная совместимость: setTrack → playTrack
  LOS.audio.setTrack = function (name, silent) {
    if (silent) {
      LOS.audio.track = name;
      LOS.audio.trackDisplay = trackName(name);
      LOS.audio._activeTracks = {};
      LOS.audio._activeTracks[name] = true;
      return;
    }
    LOS.audio.playTrack(name);
  };

  LOS.audio._restoreMusicGain = function () {
    var ctx = LOS.audio.ctx;
    if (!ctx) return;
    LOS.audio.musicGain.gain.setTargetAtTime(LOS.audio.muted ? 0 : LOS.audio.musicLevel, ctx.currentTime, 0.25);
  };

  LOS.audio._stopScheduler = function () {
    if (LOS.audio.schedulerTimer) {
      global.clearInterval(LOS.audio.schedulerTimer);
      LOS.audio.schedulerTimer = null;
    }
  };

  LOS.audio._restartScheduler = function () {
    var ctx = LOS.audio.ctx;
    if (!ctx) return;
    LOS.audio._stopScheduler();
    LOS.audio.nextNoteTime = ctx.currentTime + 0.05;
    LOS.audio.step = 0;
    _startScene(LOS.audio.track);
    var beat = 60 / trackCfg(LOS.audio.track).bpm;
    LOS.audio.schedulerTimer = global.setInterval(function () { LOS.audio._schedule(beat); }, 40);
  };

  LOS.audio.startMusic = function () {
    var ctx = LOS.audio.ensure();
    if (!ctx) return;
    if (ctx.state === 'suspended') { try { ctx.resume(); } catch (e) { /* игнор */ } }
    LOS.audio.started = true;
    if (!LOS.audio.track) {
      LOS.audio.track = LOS.state && LOS.state.menuTheme ? LOS.state.menuTheme : 'awakening';
      LOS.audio.trackDisplay = trackName(LOS.audio.track);
      LOS.audio._activeTracks = {};
      LOS.audio._activeTracks[LOS.audio.track] = true;
    }
    LOS.audio._restartScheduler();
    LOS.audio._restoreMusicGain();
  };

  LOS.audio._schedule = function (beat) {
    var ctx = LOS.audio.ctx;
    if (!ctx) return;
    var ahead = 0.2;
    // v1.0.6: шаг сетки — 16-я всегда (beat/4); пульс/плаки — событиями, слои — сценой
    while (LOS.audio.nextNoteTime < ctx.currentTime + ahead) {
      LOS.audio._playStep(LOS.audio.step, LOS.audio.nextNoteTime, beat);
      LOS.audio.step += 1;
      LOS.audio.nextNoteTime += beat / 4;
    }
  };

  LOS.audio.stopMusic = function () {
    LOS.audio.started = false;
    LOS.audio._stopScheduler();
    LOS.audio._stopVoices();
    LOS.audio._activeTracks = {};
  };

  // превью трека 5с, затем возвращаем предыдущий контекст
  LOS.audio.preview = function (name) {
    var ctx = LOS.audio.ensure();
    if (!ctx) return;
    LOS.audio._previewFrom = LOS.audio.track;
    LOS.audio.playTrack(name);
    if (global.clearTimeout) global.clearTimeout(LOS.audio._previewTimer);
    LOS.audio._previewTimer = global.setTimeout(function () {
      LOS.audio._previewTimer = null;
      if (LOS.audio._previewFrom) {
        LOS.audio.playTrack(LOS.audio._previewFrom);
      }
    }, 5000);
  };

  // включить трек без auto-смены (ручная тема)
  LOS.audio.setManualTrack = function (name) {
    LOS.audio.playTrack(name);
    LOS.audio.startMusic();
  };

  LOS.audio.setAlarm = function (on) {
    if (!LOS.audio.alarmGain) return;
    var ctx = LOS.audio.ctx;
    if (!ctx) return;
    LOS.audio.alarmGain.gain.setTargetAtTime(on ? 0.12 : 0, ctx.currentTime, 0.1);
    if (on && LOS.audio.ctx) {
      // alarm-тоны 880/660
      var osc = ctx.createOscillator();
      var g = ctx.createGain();
      osc.type = 'square';
      var t0 = ctx.currentTime;
      osc.frequency.setValueAtTime(880, t0);
      osc.frequency.setValueAtTime(660, t0 + 0.25);
      g.gain.setValueAtTime(0.06, t0);
      g.gain.setValueAtTime(0.0001, t0 + 0.5);
      osc.connect(g);
      g.connect(LOS.audio.alarmGain);
      osc.start(t0);
      osc.stop(t0 + 0.5);
    }
  };

  // обновление автоматической контекстной смены
  LOS.audio.updateContext = function (context) {
    LOS.audio._lastContext = context;
    LOS.audio._lastReason = 'auto';
    if (!LOS.audio.autoMode) return;
    if (LOS.audio._previewTimer) return;
    var name = LOS.audio.trackFor(context);
    // v1.0.6: та же сцена — только освежить параметры от intensity (без рестарта)
    if (name === LOS.audio.track && LOS.audio._scene) {
      _updateSceneBar(name, Math.floor((LOS.audio.step || 0) / 16));
      return;
    }
    LOS.audio.playTrack(name);
  };
})(window);
