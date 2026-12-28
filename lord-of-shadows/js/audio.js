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
    // v1.0.6(B2): панель захваченного ПК — тревожная «крадущаяся» тема;
    // панель/выбор сервера (ISP/кольцо) — мрачная машинная тема ядра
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
    // v1.0.5: шаг сетки — 16-я всегда (beat/4)
    while (LOS.audio.nextNoteTime < ctx.currentTime + ahead) {
      LOS.audio._playStep(LOS.audio.step, LOS.audio.nextNoteTime, beat);
      LOS.audio.step += 1;
      LOS.audio.nextNoteTime += beat / 4;
    }
  };

  LOS.audio._playStep = function (step, time, beat) {
    // v1.0.5: играть события из чистой _trackEvents (единственный источник звука)
    var cfg = trackCfg(LOS.audio.track);
    var bar = Math.floor(step / 16);
    var stepInBar = step % 16;
    var events = LOS.audio._trackEvents(LOS.audio.track, bar + 1);
    // v1.0.6(B3): сначала chirp/lead — генераторный слой не должен тонуть
    // под пэдом и съедаться лимитом на шаге 0; pad последним и вне лимита
    var prio = { chirp: 0, lead: 1, counter: 2, alarm: 3, bass: 4, drone: 5, kick: 6, snare: 6, hat: 6, crash: 6, pad: 9 };
    var stepEvents = events.filter(function (ev) { return ev.bar === bar && ev.step === stepInBar; });
    stepEvents.sort(function (a, b) { return (prio[a.kind] || 8) - (prio[b.kind] || 8); });
    var voicesThisStep = 0;
    for (var i = 0; i < stepEvents.length; i += 1) {
      var ev = stepEvents[i];
      // лимит голосов ≤4 на шаг (pad — исключение: он сам 3 осциллятора, не 3 голоса)
      if (voicesThisStep >= 4 && ev.kind !== 'pad') continue;
      switch (ev.kind) {
        case 'lead':
          var leadDur = cfg.leadStep === '16n' ? beat / 4 : beat / 2;
          toneAt(ev.freq, leadDur, cfg.leadType || 'square', ev.gain, time, LOS.audio.musicGain);
          voicesThisStep += 1;
          break;
        case 'counter':
          toneAt(ev.freq, beat / 4, cfg.leadType || 'square', ev.gain, time, LOS.audio.musicGain);
          voicesThisStep += 1;
          break;
        case 'bass':
          toneAt(ev.freq, beat / 2, 'triangle', ev.gain, time, LOS.audio.musicGain);
          voicesThisStep += 1;
          break;
        case 'pad':
          // медленный дрим — 3 осциллятора на начало такта
          if (LOS.audio._voices.length < 4) {
            for (var pi = 0; pi < 3; pi += 1) {
              var osc = LOS.audio.ctx.createOscillator();
              var g = LOS.audio.ctx.createGain();
              osc.type = pi === 0 ? 'triangle' : 'sawtooth';
              osc.frequency.value = ev.freq;
              osc.detune.value = (pi - 1) * 6;
              g.gain.setValueAtTime(0, time);
              g.gain.linearRampToValueAtTime(ev.gain, time + 0.8);
              g.gain.linearRampToValueAtTime(0.0001, time + beat * 4);
              osc.connect(g);
              g.connect(LOS.audio.musicGain);
              osc.start(time);
              osc.stop(time + beat * 4 + 0.2);
            }
            // голоса шага не расходует (B3): pad идёт последним, после chirp/lead
          }
          break;
        case 'kick':
          noiseAt(beat * 0.3, ev.gain, time);
          voicesThisStep += 1;
          break;
        case 'snare':
          toneAt(80, beat * 0.3, 'sine', ev.gain, time, LOS.audio.musicGain);
          voicesThisStep += 1;
          break;
        case 'hat':
          noiseAt(beat * 0.12, ev.gain, time);
          voicesThisStep += 1;
          break;
        case 'alarm':
          toneAt(ev.freq, beat / 2, 'square', ev.gain, time, LOS.audio.musicGain);
          voicesThisStep += 1;
          break;
        case 'drone':
          toneAt(ev.freq, beat * 2, 'sine', ev.gain, time, LOS.audio.musicGain);
          voicesThisStep += 1;
          break;
        case 'crash':
          noiseAt(1.0, ev.gain, time);
          voicesThisStep += 1;
          break;
        case 'chirp':
          // v1.0.6(B2): генераторный бип (GibberLink/modem/morse/dtmf/echo слои)
          toneAt(ev.freq, (beat / 4) * (ev.durSteps || 1), ev.wave || 'sine', ev.gain, time, LOS.audio.musicGain);
          voicesThisStep += 1;
          break;
        default:
          break;
      }
    }
  };

  // v1.0.6(B2): генераторные слои по gibberlink-ai-audio-generator.zip
  // (src/generators/gibberlink.ts — FSK-16: шаг 85 Гц, пакет преамбула A5 5A +
  // длина + payload + CRC-8, нибблы; modem.ts — chirps рукопожатия;
  // morse.ts — точка/тире 1:3; dtmf.ts — пары частот; echo/robot — повторы).
  // В игру берутся только алгоритмы/константы: без React, без аудиофайлов.
  function crc8(bytes) {
    var crc = 0;
    for (var i = 0; i < bytes.length; i += 1) {
      crc ^= bytes[i];
      for (var b = 0; b < 8; b += 1) {
        crc = crc & 0x80 ? ((crc << 1) ^ 0x07) & 0xff : (crc << 1) & 0xff;
      }
    }
    return crc;
  }
  function gibberNibbles(text) {
    var payload = [];
    for (var i = 0; i < text.length; i += 1) payload.push(text.charCodeAt(i) & 0xff);
    var packet = [0xa5, 0x5a, (payload.length >> 8) & 0xff, payload.length & 0xff].concat(payload);
    packet.push(crc8(payload));
    var nibbles = [];
    packet.forEach(function (byte) { nibbles.push((byte >> 4) & 0x0f, byte & 0x0f); });
    return nibbles;
  }
  function pushChirp(out, bar, step, freq, gain, wave, durSteps) {
    out.push({
      step: step, bar: bar, kind: 'chirp', freq: freq, gain: gain,
      wave: wave || 'sine', durSteps: durSteps || 1
    });
  }
  function addGibber(out, bar, base, text, offset, stride, maxCount, gain) {
    var nibbles = gibberNibbles(text);
    for (var i = 0; i < maxCount; i += 1) {
      var step = offset + i * stride;
      if (step > 15) break;
      var nib = nibbles[(bar * maxCount + i) % nibbles.length];
      pushChirp(out, bar, step, base + nib * 85, gain, 'sine', 1);
    }
  }
  function addDtmf(out, bar, steps, pairs, gain) {
    steps.forEach(function (step, i) {
      var pair = pairs[(i + bar) % pairs.length];
      pushChirp(out, bar, step, pair[0], gain, 'sine', 1);
      pushChirp(out, bar, step, pair[1], gain, 'sine', 1);
    });
  }
  function addChirpLayer(trackId, cfg, bar, out) {
    var lg = cfg.leadGain || 0.1;
    if (trackId === 'basement_1985') {
      // morse: точка (1 шаг) / тире (3 шага), редко, без барабанов в треке
      [[0, 1], [3, 3], [8, 1], [12, 1]].forEach(function (p) {
        pushChirp(out, bar, p[0], 620, lg * 1.1, 'sine', p[1]);
      });
    } else if (trackId === 'dialup_seance') {
      // modem: chirps рукопожатия по кодам частот модем-профилей
      [2250, 2295, 2630, 2740, 2295, 2225, 2440, 2300].forEach(function (f, i) {
        pushChirp(out, bar, i * 2, f, lg * 1.6, 'sine', 1);
      });
    } else if (trackId === 'awakening') {
      // gibberlink-пакет поверх арпеджио меню (lead-доказательство не трогаем)
      addGibber(out, bar, 440, 'MENU', 0, 2, 8, lg * 1.4, 'square');
    } else if (trackId === 'three_machines') {
      // dtmf-пары механически, каждые 4 шага
      addDtmf(out, bar, [0, 4, 8, 12],
        [[697, 1209], [770, 1336], [852, 1477], [941, 1633]], lg * 1.1);
    } else if (trackId === 'quiet_drain') {
      // тихий gibber-шепот: он же «крадущаяся» тема контекста pc
      addGibber(out, bar, 330, 'SNEAK', 1, 2, 6, lg * 1.5);
    } else if (trackId === 'paranoia') {
      // dtmf-уколы рвано
      addDtmf(out, bar, [0, 3, 6, 10, 13],
        [[941, 1477], [697, 1209], [852, 1336], [770, 1209], [697, 1477]], lg * 1.3);
    } else if (trackId === 'av_guard') {
      // robot/echo: alarm-частоты квадратом + эхо на следующий шаг вдвое тише
      for (var ai = 0; ai < 8; ai += 1) {
        var f0 = ai % 2 === 0 ? 880 : 660;
        pushChirp(out, bar, ai * 2, f0, 0.07, 'square', 1);
        if (ai * 2 + 1 < 16) pushChirp(out, bar, ai * 2 + 1, f0, 0.035, 'square', 1);
      }
    } else if (trackId === 'loss') {
      // morse SOS редко: точки шагом 1, тире по 3 шага
      [[0, 1], [1, 1], [2, 1], [4, 3], [8, 3], [12, 1], [13, 1], [14, 1]].forEach(function (p) {
        pushChirp(out, bar, p[0], 520, lg * 1.2, 'sine', p[1]);
      });
    } else if (trackId === 'prince_kernel') {
      // медленный gibber-пакет: он же тема контекста server
      addGibber(out, bar, 255, 'KERNEL', 0, 3, 6, lg * 1.3, 'square');
    } else if (trackId === 'prince_theme') {
      // фанфары + counterLead остаются; сверху редкий gibber-акцент
      addGibber(out, bar, 300, 'PRINCE', 2, 4, 4, lg * 1.0, 'square');
    }
  }

  // v1.0.5: чистая генерация событий трека — без AudioContext,
  // единственный источник и для звука (_playStep), и для теста.
  // → [{step, bar, kind, freq, gain}]
  LOS.audio._trackEvents = function (trackId, barCount) {
    var cfg = DATA.audio.tracks[trackId];
    if (!cfg) return [];
    var keyRoot = cfg.keyRoot;
    var out = [];
    for (var bar = 0; bar < barCount; bar += 1) {
      var C = cfg.chordsDeg[bar % cfg.chordsDeg.length];
      var shift = C - 1;
      var padGain = cfg.padGain * (cfg.lead && cfg.lead.length ? 1.414 : 1) * 0.55; // B3: пэд придушен (был +3dB при lead), чтобы chirp-слой генератора был слышен

      // pad — триада [C, C+2, C+4] от keyRoot/2, начало такта
      [C, C + 2, C + 4].forEach(function (deg) {
        out.push({
          step: 0, bar: bar, kind: 'pad',
          freq: (keyRoot / 2) * Math.pow(2, scaleSemi(deg) / 12),
          gain: padGain
        });
      });

      // lead — мотив 1 такта (0=пауза, '2b'=пониж. II), leadStep 8n|16n
      if (cfg.lead && cfg.lead.length) {
        cfg.lead.forEach(function (d, i) {
          if (d === 0) return;
          var deg = d === '2b' ? (2 + shift) : d + shift;
          var semi = d === '2b' ? scaleSemi(deg) - 1 : scaleSemi(deg);
          var step = cfg.leadStep === '16n' ? i : i * 2;
          out.push({
            step: step, bar: bar, kind: 'lead',
            freq: keyRoot * Math.pow(2, semi / 12),
            gain: cfg.leadGain
          });
          // counterLead — +2 полутона, gain ×0.5
          if (cfg.counterLead) {
            out.push({
              step: step, bar: bar, kind: 'counter',
              freq: keyRoot * Math.pow(2, (semi + cfg.counterLead[0]) / 12),
              gain: cfg.leadGain * 0.5
            });
          }
        });
      }

      // bass — 8 значений на восьмые, транспонируется тем же сдвигом; 0 = пауза
      cfg.bass.forEach(function (d, i) {
        if (d === 0) return; // пауза в bass (треки с нулями)
        out.push({
          step: i * 2, bar: bar, kind: 'bass',
          freq: (keyRoot / 4) * Math.pow(2, scaleSemi(d + shift) / 12),
          gain: cfg.bassGain
        });
      });

      // drums — 8 символов K/S/H/. на восьмые
      cfg.drums.split('').forEach(function (ch, i) {
        if (ch === 'K') out.push({ step: i * 2, bar: bar, kind: 'kick', freq: 0, gain: cfg.drumsGain });
        else if (ch === 'S') out.push({ step: i * 2, bar: bar, kind: 'snare', freq: 0, gain: cfg.drumsGain });
        else if (ch === 'H') out.push({ step: i * 2, bar: bar, kind: 'hat', freq: 0, gain: cfg.drumsGain });
      });

      // трек 02 (dialup_seance) — дрон sine на root + noise-шип на шаге 8
      if (trackId === 'dialup_seance') {
        out.push({ step: 0, bar: bar, kind: 'drone', freq: cfg.root, gain: cfg.leadGain });
        out.push({ step: 8, bar: bar, kind: 'hat', freq: 0, gain: cfg.drumsGain });
      }
      // трек 07 (av_guard) — alarm 880/660 чередующимися восьмыми, gain 0.05
      if (trackId === 'av_guard') {
        for (var ai = 0; ai < 8; ai += 1) {
          out.push({
            step: ai * 2, bar: bar, kind: 'alarm',
            freq: ai % 2 === 0 ? 880 : 660,
            gain: 0.05
          });
        }
      }
      // трек 08 (loss) — crash (noise 1.0с) на шаге 0 такта 1
      if (trackId === 'loss' && bar === 1) {
        out.push({ step: 0, bar: bar, kind: 'crash', freq: 0, gain: cfg.drumsGain });
      }
      // v1.0.6(B2): генераторный chirp-слой трека (характер в стиле gibberlink-zip)
      addChirpLayer(trackId, cfg, bar, out);
    }
    return out;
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
    LOS.audio.playTrack(LOS.audio.trackFor(context));
  };
})(window);
