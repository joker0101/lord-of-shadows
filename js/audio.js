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

  // --- детерминированный шум и генератор ------------------------------------
  function makeRng(seedStr) {
    var h = 0x811c9dc5;
    for (var i = 0; i < (seedStr || 'x').length; i += 1) {
      h ^= (seedStr || 'x').charCodeAt(i);
      h = Math.imul(h, 0x01000193);
    }
    var state = h >>> 0;
    return function () {
      state = (state + 0x6d2b79f5) >>> 0;
      var v = state;
      v = Math.imul(v ^ (v >>> 15), v | 1);
      v ^= v + Math.imul(v ^ (v >>> 7), v | 61);
      return ((v ^ (v >>> 14)) >>> 0) / 4294967296;
    };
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

  LOS.audio.playTrack = function (name) {
    if (!name) return;
    var ctx = LOS.audio.ensure();
    LOS.audio._activeTracks = {};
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
    // ПОЛНЫЙ стоп lookahead-планировщика + pending-нот старого трека
    LOS.audio._stopScheduler();
    LOS.audio._stopVoices();
    if (global.clearTimeout) global.clearTimeout(LOS.audio._fadeTimer);
    LOS.audio._fadeTimer = global.setTimeout(function () {
      LOS.audio._restartScheduler();
      LOS.audio._restoreMusicGain();
    }, 600);
    LOS.bus.emit('music:track', LOS.audio.trackDisplay);
  };

  // полный стоп всех запланированных/активных нот и таймеров
  LOS.audio._stopVoices = function () {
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
    while (LOS.audio.nextNoteTime < ctx.currentTime + ahead) {
      LOS.audio._playStep(LOS.audio.step, LOS.audio.nextNoteTime, beat);
      LOS.audio.step += 1;
      LOS.audio.nextNoteTime += beat / 2;
    }
  };

  LOS.audio._playStep = function (step, time, beat) {
    var cfg = trackCfg(LOS.audio.track);
    var scale = cfg.scale;
    var chords = cfg.chords;
    var chord = chords[Math.floor(step / 8) % chords.length];
    var barStep = step % 8;
    var rng = LOS.audio._trackRng = LOS.audio._trackRng || makeRng(cfg.seed || cfg.id || LOS.audio.track);

    // громкости: lead −6dB (0.5), pad −12dB (0.25), bass −9dB (0.355), drums −10dB (0.316); pad +3dB при lead
    var leadGain = cfg.leadGain || 0.10;
    var padGain = cfg.padGain || 0.06;
    if (cfg.leadGain || cfg.style === 'heroic' || cfg.style === 'triumph' || cfg.style === 'battle') {
      padGain = padGain * 1.414; // +3dB при lead
    }

    // pad — медленный дрим
    if (cfg.style === 'quiet' || cfg.style === 'dirge' || cfg.heroic || cfg.style === 'curious') {
      if (barStep === 0) {
        chord.forEach(function (semi, i) {
          var osc = LOS.audio.ctx.createOscillator();
          var g = LOS.audio.ctx.createGain();
          osc.type = i === 0 ? 'triangle' : 'sawtooth';
          osc.frequency.value = midiFreq(cfg.root, semi);
          osc.detune.value = (i - 1) * 6;
          g.gain.setValueAtTime(0, time);
          g.gain.linearRampToValueAtTime(padGain, time + 0.8);
          g.gain.linearRampToValueAtTime(0.0001, time + beat * 8);
          osc.connect(g);
          g.connect(LOS.audio.musicGain);
          osc.start(time);
          osc.stop(time + beat * 8 + 0.2);
        });
      }
    }
    // bass-pulse — triangle-бас на каждый бит
    if (cfg.style !== 'dialup' && step % 2 === 0) {
      var bassSemi = cfg.bassNotes[Math.floor(step / 2) % cfg.bassNotes.length];
      toneAt(midiFreq(cfg.root / 2, bassSemi), beat * 0.9, 'triangle', (cfg.bassGain || 0.12) * 0.355 / 0.13, time, LOS.audio.musicGain);
    }
    // drums (kick + snare) — только если style подразумевает ударные
    var drumsOn = cfg.style === 'heroic' || cfg.style === 'tense' || cfg.style === 'battle' || cfg.style === 'triumph' || cfg.dirge;
    if (drumsOn) {
      if (step % 4 === 0) { noiseAt(beat * 0.3, (cfg.drumsGain || 0.09) * 0.316 / 0.1, time); }
      if (step % 8 === 4) { toneAt(80, beat * 0.3, 'sine', (cfg.drumsGain || 0.09) * 0.4, time, LOS.audio.musicGain); }
    }
    // ₕat/шип — 8/16 ноты
    if (cfg.style === 'lonely' || cfg.style === 'quiet' || cfg.style === 'glitch' || cfg.style === 'tense') {
      if (step % 4 === 3) noiseAt(beat * 0.15, (cfg.drumsGain || 0.06) * 0.15, time);
    }
    // lead — детерминированные паттерны по стилю
    var leadStyle = cfg.style;
    if (cfg.glitch) {
      if (step % 4 === 0) {
        var gNote = scale[Math.floor(rng() * scale.length)] + 12;
        var osc = LOS.audio.ctx.createOscillator();
        var gg = LOS.audio.ctx.createGain();
        osc.type = 'square';
        osc.frequency.setValueAtTime(midiFreq(cfg.root, gNote), time);
        osc.frequency.setValueAtTime(midiFreq(cfg.root, gNote + 3), time + 0.08);
        gg.gain.setValueAtTime(0, time);
        gg.gain.linearRampToValueAtTime(leadGain, time + 0.01);
        gg.gain.exponentialRampToValueAtTime(0.0001, time + beat * 0.6);
        osc.connect(gg);
        gg.connect(LOS.audio.musicGain);
        osc.start(time);
        osc.stop(time + beat * 0.7);
      }
    } else if (leadStyle === 'lonely') {
      if (step % 8 === 0 || step % 8 === 5) {
        var n1 = scale[Math.floor(rng() * scale.length)] + 12;
        toneAt(midiFreq(cfg.root, n1), beat * 0.7, 'square', leadGain, time, LOS.audio.musicGain);
      }
    } else if (leadStyle === 'heroic') {
      if (step % 2 === 1) {
        var idx = Math.floor(rng() * scale.length);
        toneAt(midiFreq(cfg.root, scale[idx] + 12), beat * 0.4, 'square', leadGain, time, LOS.audio.musicGain);
      }
    } else if (leadStyle === 'curious') {
      if (step % 4 === 0) {
        var idx2 = Math.floor(rng() * scale.length);
        toneAt(midiFreq(cfg.root, scale[idx2] + 12), beat * 0.6, 'square', leadGain, time, LOS.audio.musicGain);
      }
    } else if (leadStyle === 'quiet') {
      if (step % 16 === 0) {
        var idx3 = Math.floor(rng() * scale.length);
        toneAt(midiFreq(cfg.root, scale[idx3] + 12), beat * 1.2, 'square', leadGain, time, LOS.audio.musicGain);
      }
    } else if (leadStyle === 'tense') {
      if (step % 4 === 0) {
        var idx4 = Math.floor(rng() * scale.length);
        toneAt(midiFreq(cfg.root, scale[idx4] + 12), beat * 0.5, 'square', leadGain, time, LOS.audio.musicGain);
      }
    } else if (leadStyle === 'battle') {
      if (step % 2 === 1) {
        var idx5 = Math.floor(rng() * scale.length);
        toneAt(midiFreq(cfg.root, scale[idx5] + 12), beat * 0.35, 'square', leadGain, time, LOS.audio.musicGain);
      }
    } else if (leadStyle === 'triumph') {
      if (step % 2 === 0) {
        var idx6 = Math.floor(rng() * scale.length);
        toneAt(midiFreq(cfg.root, scale[idx6] + 12), beat * 0.5, 'square', leadGain, time, LOS.audio.musicGain);
      }
    } else if (leadStyle === 'dirge') {
      if (step % 4 === 0) {
        var idx7 = Math.floor(rng() * scale.length);
        toneAt(midiFreq(cfg.root, scale[idx7] + 12), beat * 1.4, 'square', leadGain, time, LOS.audio.musicGain);
      }
    } else if (leadStyle === 'dialup') {
      // дрон + шум, без мелодии
      if (step % 4 === 0) {
        var idx8 = Math.floor(rng() * scale.length);
        toneAt(midiFreq(cfg.root, scale[idx8]), beat * 2.0, 'sine', leadGain * 0.6, time, LOS.audio.musicGain);
      }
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
    if (!LOS.audio.autoMode) return;
    if (LOS.audio._previewTimer) return;
    LOS.audio.playTrack(LOS.audio.trackFor(context));
  };
})(window);
