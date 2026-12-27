/*
 * audio.js — Web Audio API, полный синтез 8-бит (файлов нет).
 * Контекст создаётся по первому жесту (клик в меню). Настройки: ползунки
 * Музыка/Эффекты + mute в HUD.
 * 10 треков (NES-каналы: 2 pulse + triangle-бас + noise) с контекстной сменой
 * и crossfade 1с: basement_1985, dialup_seance, awakening, three_machines,
 * quiet_drain, paranoia, av_guard, loss, prince_kernel, prince_theme.
 * Авто-режим (default ВКЛ) — треки меняются по контексту; ВЫКЛ — луп выбранного.
 * SFX-рецепты из gamedata. До первого жеста — тишина; Анимации-ВЫКЛ музыку не глушат.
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
    _noiseBuf: null,
    _fadeTimer: null,
    _previewTimer: null,
    _previewFrom: null,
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

  // Полный dial-up handshake: гудок 350+440, DTMF, ответ 2100Гц, флаги, свип ~3с
  LOS.audio.dialup = function () {
    var ctx = LOS.audio.ensure();
    if (!ctx || LOS.audio.muted) return;
    var t0 = ctx.currentTime;
    [350, 440].forEach(function (f) {
      var osc = ctx.createOscillator();
      var g = ctx.createGain();
      osc.type = 'sawtooth';
      osc.frequency.value = f;
      g.gain.setValueAtTime(0, t0);
      g.gain.linearRampToValueAtTime(0.12, t0 + 0.05);
      g.gain.setValueAtTime(0.12, t0 + 1.2);
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + 1.6);
      osc.connect(g);
      g.connect(LOS.audio.sfxGain);
      osc.start(t0);
      osc.stop(t0 + 1.7);
    });
    var dtmf = [697, 741, 852, 941];
    dtmf.forEach(function (f, i) {
      global.setTimeout(function () { tone(f, 0.12, 'square', 0.1); }, 1700 + i * 130);
    });
    global.setTimeout(function () { tone(2100, 0.8, 'sine', 0.15); }, 2600);
    for (var i = 0; i < 6; i += 1) {
      global.setTimeout(function () { tone(1500 + Math.random() * 400, 0.06, 'square', 0.08); }, 3400 + i * 120);
    }
    global.setTimeout(function () { sweep(300, 3400, 3.0, 'sawtooth', 0.12); }, 4100);
  };

  // --- 8-бит музыка: 10 треков + контекстная смена + crossfade -----------------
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

  // приоритет контекста: конфликт > потеря > паранойя > ядро > ISP-взят > старт > тихий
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

  // переключить трек с crossfade 1с
  LOS.audio.setTrack = function (name, silent) {
    if (!name) return;
    if (LOS.audio.track === name && !silent) return;
    var ctx = LOS.audio.ensure();
    if (!ctx) { LOS.audio.track = name; LOS.audio.trackDisplay = trackName(name); return; }
    // crossfade: сначала приглушаем, затем меняем трек и возвращаем уровень
    var oldGain = LOS.audio.musicGain.gain.value;
    LOS.audio.musicGain.gain.setTargetAtTime(0.15, ctx.currentTime, 0.25);
    LOS.audio.track = name;
    LOS.audio.trackDisplay = trackName(name);
    if (global.clearTimeout) global.clearTimeout(LOS.audio._fadeTimer);
    LOS.audio._fadeTimer = global.setTimeout(function () {
      LOS.audio._restartScheduler();
      LOS.audio.musicGain.gain.setTargetAtTime(LOS.audio.muted ? 0 : LOS.audio.musicLevel, ctx.currentTime, 0.25);
    }, 500);
    LOS.bus.emit('music:track', LOS.audio.trackDisplay);
  };

  LOS.audio._restartScheduler = function () {
    var ctx = LOS.audio.ctx;
    if (!ctx) return;
    if (LOS.audio.schedulerTimer) global.clearInterval(LOS.audio.schedulerTimer);
    LOS.audio.nextNoteTime = ctx.currentTime + 0.05;
    LOS.audio.step = 0;
    var beat = 60 / trackCfg(LOS.audio.track).bpm;
    LOS.audio.schedulerTimer = global.setInterval(function () { LOS.audio._schedule(beat); }, 40);
  };

  LOS.audio.startMusic = function () {
    var ctx = LOS.audio.ensure();
    if (!ctx) return;
    if (LOS.audio.muted) { LOS.audio.started = false; return; }
    if (ctx.state === 'suspended') { try { ctx.resume(); } catch (e) { /* игнор */ } }
    LOS.audio.started = true;
    if (!LOS.audio.track) {
      LOS.audio.track = LOS.state && LOS.state.menuTheme ? LOS.state.menuTheme : 'awakening';
      LOS.audio.trackDisplay = trackName(LOS.audio.track);
    }
    LOS.audio._restartScheduler();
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
    var ch = DATA.audio.channels;

    // pad — два расстроенных оSC с медленной обертывающей
    if (cfg.pad && barStep === 0) {
      chord.forEach(function (semi, i) {
        var osc = LOS.audio.ctx.createOscillator();
        var g = LOS.audio.ctx.createGain();
        osc.type = i === 0 ? 'triangle' : 'sawtooth';
        osc.frequency.value = midiFreq(cfg.root, semi);
        osc.detune.value = (i - 1) * cfg.padDetune;
        g.gain.setValueAtTime(0, time);
        g.gain.linearRampToValueAtTime(0.04, time + 0.8);
        g.gain.linearRampToValueAtTime(0.0001, time + beat * 8);
        osc.connect(g);
        g.connect(LOS.audio.musicGain);
        osc.start(time);
        osc.stop(time + beat * 8 + 0.2);
      });
    }
    // bass-pulse — triangle-бас на каждый бит
    if (cfg.bass && step % 2 === 0) {
      var bassSemi = cfg.bassNotes[Math.floor(step / 2) % cfg.bassNotes.length];
      toneAt(midiFreq(cfg.root / 2, bassSemi), beat * 0.9, 'triangle', cfg.dirge ? 0.16 : 0.13, time, LOS.audio.musicGain);
    }
    // pulse2 — квадратная арпедция (второй pulse-канал)
    if (cfg.arp && step % 2 === 1) {
      var note = scale[Math.floor(Math.random() * scale.length)] + 12;
      toneAt(midiFreq(cfg.root, note), beat * 0.5, ch.pulse2.type, ch.pulse2.gain, time, LOS.audio.musicGain);
    }
    // pulse1 — основная мелодия (square); glitch-модуляции для prince_kernel
    if (cfg.arp || cfg.tension || cfg.heroic || cfg.glitch) {
      if (cfg.glitch && step % 4 === 0) {
        // глитч-квадрат с скачками частоты
        var gNote = scale[Math.floor(Math.random() * scale.length)];
        var osc = LOS.audio.ctx.createOscillator();
        var gg = LOS.audio.ctx.createGain();
        osc.type = 'square';
        osc.frequency.setValueAtTime(midiFreq(cfg.root, gNote), time);
        osc.frequency.setValueAtTime(midiFreq(cfg.root, gNote + 3), time + 0.08);
        gg.gain.setValueAtTime(0, time);
        gg.gain.linearRampToValueAtTime(ch.pulse1.gain, time + 0.01);
        gg.gain.exponentialRampToValueAtTime(0.0001, time + beat * 0.6);
        osc.connect(gg);
        gg.connect(LOS.audio.musicGain);
        osc.start(time);
        osc.stop(time + beat * 0.7);
      } else if (cfg.tension || step % 4 === 0 || cfg.heroic) {
        var mn = scale[Math.floor(Math.random() * scale.length)];
        toneAt(midiFreq(cfg.root, mn), beat * 0.7, ch.pulse1.type, cfg.heroic ? ch.pulse1.gain * 1.3 : ch.pulse1.gain, time, LOS.audio.musicGain);
      }
    }
    // noise-ударные (только если noise:true)
    if (cfg.noise && step % 4 === 3) {
      noiseAt(beat * 0.4, ch.noise.gain, time);
    }
  };

  LOS.audio.stopMusic = function () {
    LOS.audio.started = false;
    if (LOS.audio.schedulerTimer) {
      global.clearInterval(LOS.audio.schedulerTimer);
      LOS.audio.schedulerTimer = null;
    }
  };

  // превью трека 5с, затем возвращаем предыдущий контекст
  LOS.audio.preview = function (name) {
    var ctx = LOS.audio.ensure();
    if (!ctx) return;
    LOS.audio._previewFrom = LOS.audio.track;
    LOS.audio.setTrack(name, true);
    LOS.audio.startMusic();
    if (global.clearTimeout) global.clearTimeout(LOS.audio._previewTimer);
    LOS.audio._previewTimer = global.setTimeout(function () {
      LOS.audio._previewTimer = null;
      if (LOS.audio._previewFrom) {
        LOS.audio.setTrack(LOS.audio._previewFrom, true);
        LOS.audio.startMusic();
      }
    }, 5000);
  };

  // включить трек без auto-смены (ручная тема)
  LOS.audio.setManualTrack = function (name) {
    LOS.audio.setTrack(name, true);
    LOS.audio.startMusic();
  };

  LOS.audio.setAlarm = function (on) {
    if (!LOS.audio.alarmGain) return;
    var ctx = LOS.audio.ctx;
    if (!ctx) return;
    LOS.audio.alarmGain.gain.setTargetAtTime(on ? 0.12 : 0, ctx.currentTime, 0.1);
  };

  // обновление автоматической контекстной смены (вызывается из core/ui по состояниям)
  LOS.audio.updateContext = function (context) {
    if (!LOS.audio.autoMode) return;
    if (LOS.audio._previewTimer) return; // превью отменяет авто-смене
    LOS.audio.setTrack(LOS.audio.trackFor(context));
  };
})(window);
