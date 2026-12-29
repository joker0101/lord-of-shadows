/*
 * modem.js — порт синтеза передачи данных/модема из gibberlink-ai-audio-generator.
 * Классический скрипт (без модулей). window.LOS.modem.
 * Все звуки синтезируются процедурно — офлайн, файлов и fetch-а нет.
 * Примитивы: addVoice, addNoise, addFsk, addKey (DTMF), createRandom, hashText,
 * addEcho, addReverb, normalize, fadeOut. Профили модема по эпохам.
 */
(function (global) {
  'use strict';

  var SAMPLE_RATE = 44100;
  var TAU = Math.PI * 2;

  // --- примитивы DSP (порт из src/lib/dsp.ts) --------------------------------
  function polyBlep(t, dt) {
    if (t < dt) { var x = t / dt; return x + x - x * x - 1; }
    if (t > 1 - dt) { var y = (t - 1) / dt; return y * y + y + y + 1; }
    return 0;
  }
  function pulseWave(t, dt) {
    var duty = 0.25;
    var shifted = t + 1 - duty;
    var value = t < duty ? 1 : -1;
    value += polyBlep(t, dt);
    value -= polyBlep(shifted >= 1 ? shifted - 1 : shifted, dt);
    return value + 0.5;
  }
  function fade(index, length, attack, release) {
    var value = 1;
    if (index < attack) value = 0.5 - 0.5 * Math.cos((Math.PI * index) / attack);
    var remaining = length - 1 - index;
    if (remaining < release) value *= 0.5 - 0.5 * Math.cos((Math.PI * remaining) / release);
    return value;
  }
  function edge(seconds, length) {
    return Math.max(1, Math.min(length / 2, (seconds === undefined ? 0.003 : seconds) * SAMPLE_RATE));
  }
  function addVoice(out, start, duration, voice) {
    var first = Math.round(start * SAMPLE_RATE);
    var length = Math.round(duration * SAMPLE_RATE);
    if (length < 2) return;
    var attack = edge(voice.attack, length);
    var release = edge(voice.release, length);
    var decay = voice.decay ? voice.decay * SAMPLE_RATE : 0;
    var shape = voice.shape || 'sine';
    var phase = 0;
    for (var i = 0; i < length; i += 1) {
      var index = first + i;
      if (index >= out.length) break;
      var frequency = typeof voice.freq === 'number' ? voice.freq : voice.freq(i / length);
      var step = frequency / SAMPLE_RATE;
      var value;
      if (shape === 'sine') {
        value = Math.sin(TAU * phase);
      } else {
        var t = phase - Math.floor(phase);
        value = shape === 'triangle' ? 4 * Math.abs(t - 0.5) - 1 : pulseWave(t, step);
      }
      if (voice.partials) {
        for (var pi = 0; pi < voice.partials.length; pi += 1) {
          value += voice.partials[pi][1] * Math.sin(TAU * phase * voice.partials[pi][0]);
        }
      }
      var level = fade(i, length, attack, release);
      if (decay) level *= Math.exp(-i / decay);
      if (index >= 0) out[index] += voice.gain * level * value;
      phase += step;
    }
  }
  function addNoise(out, start, duration, noise, random) {
    var first = Math.round(start * SAMPLE_RATE);
    var length = Math.round(duration * SAMPLE_RATE);
    if (length < 2) return;
    var attack = edge(noise.attack, length);
    var release = edge(noise.release, length);
    var decay = noise.decay ? noise.decay * SAMPLE_RATE : 0;
    var lowCoefficient = noise.lowpass ? 1 - Math.exp((-TAU * noise.lowpass) / SAMPLE_RATE) : 1;
    var highCoefficient = noise.highpass ? 1 - Math.exp((-TAU * noise.highpass) / SAMPLE_RATE) : 0;
    var low = 0, floor = 0;
    for (var i = 0; i < length; i += 1) {
      var index = first + i;
      if (index >= out.length) break;
      low += lowCoefficient * (random() * 2 - 1 - low);
      var value = low;
      if (highCoefficient) { floor += highCoefficient * (value - floor); value -= floor; }
      var level = fade(i, length, attack, release);
      if (decay) level *= Math.exp(-i / decay);
      if (index >= 0) out[index] += noise.gain * level * value;
    }
  }
  function createRandom(seed) {
    var state = seed >>> 0;
    return function () {
      state = (state + 0x6d2b79f5) >>> 0;
      var value = state;
      value = Math.imul(value ^ (value >>> 15), value | 1);
      value ^= value + Math.imul(value ^ (value >>> 7), value | 61);
      return ((value ^ (value >>> 14)) >>> 0) / 4294967296;
    };
  }
  function hashText(text) {
    var hash = 0x811c9dc5;
    for (var i = 0; i < text.length; i += 1) {
      hash ^= text.charCodeAt(i);
      hash = Math.imul(hash, 0x01000193);
    }
    return hash >>> 0;
  }
  function addEcho(out, source, delay, gain, cutoff) {
    var offset = Math.round(delay * SAMPLE_RATE);
    var coefficient = 1 - Math.exp((-TAU * cutoff) / SAMPLE_RATE);
    var first = 0, second = 0;
    for (var i = 0; i + offset < out.length && i < source.length; i += 1) {
      first += coefficient * (source[i] - first);
      second += coefficient * (first - second);
      out[i + offset] += gain * second;
    }
  }
  function addReverb(buffer, decayTime, wet, damping) {
    damping = damping === undefined ? 0.35 : damping;
    if (wet <= 0) return;
    var combs = [0.0297, 0.0371, 0.0411, 0.0437, 0.0507, 0.0571];
    var tail = new Float32Array(buffer.length);
    for (var c = 0; c < combs.length; c += 1) {
      var time = combs[c];
      var size = Math.round(time * SAMPLE_RATE);
      var line = new Float32Array(size);
      var feedback = Math.pow(10, (-3 * time) / decayTime);
      var level = Math.sqrt(1 - feedback * feedback);
      var position = 0, filtered = 0;
      for (var i = 0; i < buffer.length; i += 1) {
        var delayed = line[position];
        filtered = delayed * (1 - damping) + filtered * damping;
        line[position] = buffer[i] + filtered * feedback;
        tail[i] += delayed * level;
        if (++position === size) position = 0;
      }
    }
    for (var ai = 0; ai < 2; ai += 1) {
      var at = ai === 0 ? 0.005 : 0.0017;
      var asize = Math.round(at * SAMPLE_RATE);
      var aline = new Float32Array(asize);
      var apos = 0;
      for (var j = 0; j < tail.length; j += 1) {
        var adelayed = aline[apos];
        var ainput = tail[j] + adelayed * 0.5;
        aline[apos] = ainput;
        tail[j] = adelayed - ainput * 0.5;
        if (++apos === asize) apos = 0;
      }
    }
    var scale = wet / Math.sqrt(combs.length);
    for (var k = 0; k < buffer.length; k += 1) buffer[k] += tail[k] * scale;
  }
  function fadeOut(buffer, seconds) {
    var length = Math.min(buffer.length, Math.round(seconds * SAMPLE_RATE));
    for (var i = 0; i < length; i += 1) {
      buffer[buffer.length - 1 - i] *= 0.5 - 0.5 * Math.cos((Math.PI * i) / length);
    }
  }
  function normalize(buffer, peak) {
    peak = peak === undefined ? 0.85 : peak;
    var loudest = 0;
    for (var i = 0; i < buffer.length; i += 1) {
      var value = Math.abs(buffer[i]);
      if (value > loudest) loudest = value;
    }
    if (loudest === 0) return;
    var scale = peak / loudest;
    for (var j = 0; j < buffer.length; j += 1) buffer[j] *= scale;
  }

  // --- DTMF (порт из src/generators/dtmf.ts) ---------------------------------
  var PAD = ['123A', '456B', '789C', '*0#D'];
  var ROWS = [697, 770, 852, 941];
  var COLUMNS = [1209, 1336, 1477, 1633];
  function addKey(out, start, duration, key, gain) {
    gain = gain === undefined ? 1 : gain;
    var row = -1;
    for (var i = 0; i < PAD.length; i += 1) { if (PAD[i].indexOf(key) >= 0) { row = i; break; } }
    if (row < 0) return;
    addVoice(out, start, duration, { freq: ROWS[row], gain: 0.4 * gain });
    addVoice(out, start, duration, { freq: COLUMNS[PAD[row].indexOf(key)], gain: 0.5 * gain });
  }

  // --- FSK (порт из src/generators/modem.ts) -------------------------------
  function addFsk(out, start, bits, mode, gain) {
    var first = Math.round(start * SAMPLE_RATE);
    var total = Math.round((bits.length * SAMPLE_RATE) / mode.baud);
    var edgeLen = Math.max(1, Math.min(Math.round(0.004 * SAMPLE_RATE), total >> 1));
    var glide = 1 - Math.exp(-1 / ((SAMPLE_RATE / mode.baud) * 0.06));
    var frequency = bits[0] ? mode.mark : mode.space;
    var phase = 0;
    for (var i = 0; i < total; i += 1) {
      var index = first + i;
      if (index >= out.length) break;
      var bit = bits[Math.min(bits.length - 1, Math.floor((i * mode.baud) / SAMPLE_RATE))];
      frequency += ((bit ? mode.mark : mode.space) - frequency) * glide;
      var level = Math.min(1, i / edgeLen, (total - 1 - i) / edgeLen);
      out[index] += gain * level * Math.sin(TAU * phase);
      phase += frequency / SAMPLE_RATE;
    }
  }

  // --- профили модема по эпохам --------------------------------------------
  // Канон ITU (v1.1.10.18, тональности — по V.8/V.21/V.34 и Bell):
  // гудок 350+440 -> DTMF -> ringback 440+480 -> ANSam 2100Гц пачками по 450мс
  // (реверсы фазы = щелчки; Bell 1985 — 2225Гц) -> V.8-меню FSK 300бит/с
  // (вызывающий 980/1180, отвечающий 1650/1850) -> INFO «динь-дон» 1200/2400 ->
  // зонд-«аккорд» (21 тон шагом 150Гц без 900/1200/1800/2400) -> шум тренировки.
  function addProbeChord(out, t0, dsec, gain) {
    for (var f = 150; f <= 3750; f += 150) {
      if (f === 900 || f === 1200 || f === 1800 || f === 2400) continue;
      addVoice(out, t0, dsec, { freq: f, gain: gain, attack: 0.008, release: 0.015 });
    }
  }
  function fskBits300(seed, dsec) {
    var rnd = createRandom(seed);
    var bits = [];
    var nb = Math.max(4, Math.round(300 * dsec));
    for (var bi = 0; bi < nb; bi += 1) bits.push(rnd() > 0.5 ? 1 : 0);
    return bits;
  }
  function renderModem1985(ctx, duration) {
    var out = new Float32Array(Math.ceil(duration * SAMPLE_RATE));
    var random = createRandom(0x1985);
    addVoice(out, 0, 0.4, { freq: 350, gain: 0.3, attack: 0.01, release: 0.02 });
    addVoice(out, 0, 0.4, { freq: 440, gain: 0.2, attack: 0.01, release: 0.02 });
    var num = '5551234';
    for (var i = 0; i < num.length; i += 1) {
      addKey(out, 0.5 + i * 0.09, 0.06, num[i], 0.8);
    }
    addVoice(out, 1.25, 0.3, { freq: 440, gain: 0.18, attack: 0.01, release: 0.03 }); // ringback
    addVoice(out, 1.25, 0.3, { freq: 480, gain: 0.18, attack: 0.01, release: 0.03 });
    addVoice(out, 1.65, 0.45, { freq: 2225, gain: 0.34, attack: 0.004, release: 0.004 }); // Bell answer
    addFsk(out, 2.15, fskBits300(0x1985, 0.6), { baud: 300, mark: 1270, space: 1070 }, 0.3); // FSK-данные
    addNoise(out, 2.15, 0.6, { gain: 0.08, lowpass: 2600, highpass: 800, attack: 0.05, release: 0.1 }, random);
    addVoice(out, 2.85, 0.2, { freq: 1800, gain: 0.26, attack: 0.005, release: 0.01 }); // несущая
    addVoice(out, 2.85, 0.2, { freq: 2400, gain: 0.26, attack: 0.005, release: 0.01 });
    addNoise(out, 3.0, 0.2, { gain: 0.05, lowpass: 1800, highpass: 900, attack: 0.02, release: 0.03 }, random);
    normalize(out, 0.7);
    return out;
  }
  function renderModem1995(ctx, duration) {
    var out = new Float32Array(Math.ceil(duration * SAMPLE_RATE));
    var random = createRandom(0x1995);
    addVoice(out, 0, 0.4, { freq: 2100, gain: 0.34, attack: 0.004, release: 0.004 }); // ANSam
    addVoice(out, 0.47, 0.4, { freq: 2100, gain: 0.34, attack: 0.004, release: 0.004 }); // реверс фазы
    addFsk(out, 0.95, fskBits300(0x1996, 0.4), { baud: 300, mark: 1180, space: 980 }, 0.3); // CM
    addFsk(out, 1.42, fskBits300(0x1997, 0.4), { baud: 300, mark: 1850, space: 1650 }, 0.3); // JM
    for (var ii = 0; ii < 4; ii += 1) { // INFO «динь-дон» 1200/2400
      addVoice(out, 1.9 + ii * 0.06, 0.05, { freq: ii % 2 === 0 ? 1200 : 2400, gain: 0.26, attack: 0.004, release: 0.004 });
    }
    addProbeChord(out, 2.2, 0.3, 0.05); // зонд-«аккорд»
    addNoise(out, 2.55, 0.4, { gain: 0.22, lowpass: 3200, highpass: 500, attack: 0.03, release: 0.06 }, random); // тренировка
    addVoice(out, 3.0, 0.2, { freq: 1800, gain: 0.26, attack: 0.005, release: 0.01 }); // несущая
    addVoice(out, 3.0, 0.2, { freq: 2400, gain: 0.26, attack: 0.005, release: 0.01 });
    normalize(out, 0.7);
    return out;
  }
  function renderModem2000(ctx, duration) {
    var out = new Float32Array(Math.ceil(duration * SAMPLE_RATE));
    var random = createRandom(0x2000);
    addVoice(out, 0, 0.4, { freq: 2100, gain: 0.34, attack: 0.004, release: 0.004 }); // ANSam
    addFsk(out, 0.5, fskBits300(0x2001, 0.35), { baud: 300, mark: 1180, space: 980 }, 0.3); // CM
    addFsk(out, 0.92, fskBits300(0x2002, 0.35), { baud: 300, mark: 1850, space: 1650 }, 0.3); // JM
    for (var ii = 0; ii < 4; ii += 1) {
      addVoice(out, 1.35 + ii * 0.06, 0.05, { freq: ii % 2 === 0 ? 1200 : 2400, gain: 0.26, attack: 0.004, release: 0.004 });
    }
    addProbeChord(out, 1.65, 0.25, 0.05);
    addNoise(out, 1.95, 0.55, { gain: 0.22, lowpass: 3200, highpass: 500, attack: 0.03, release: 0.06 }, random);
    addVoice(out, 2.6, 0.25, { freq: 1800, gain: 0.26, attack: 0.005, release: 0.01 });
    addVoice(out, 2.6, 0.25, { freq: 2400, gain: 0.26, attack: 0.005, release: 0.01 });
    addNoise(out, 2.85, 0.35, { gain: 0.05, lowpass: 1800, highpass: 900, attack: 0.02, release: 0.03 }, random);
    normalize(out, 0.7);
    return out;
  }

  // --- публичный API ---------------------------------------------------------
  var modem = {
    SAMPLE_RATE: SAMPLE_RATE,
    addVoice: addVoice,
    addNoise: addNoise,
    addFsk: addFsk,
    addKey: addKey,
    createRandom: createRandom,
    hashText: hashText,
    addEcho: addEcho,
    addReverb: addReverb,
    fadeOut: fadeOut,
    normalize: normalize,

    // профили по эпохам: возвращают AudioBuffer
    profiles: {
      '1985': renderModem1985,
      '1995': renderModem1995,
      '2000': renderModem2000
    },
    profileForYear: function (year) {
      // п.3.1: year<2000 → V.34 (1995); 2000+ → V.90 (2000). интро всегда 1985 отдельно
      return year < 2000 ? '1995' : '2000';
    },
    // проигрывает профиль через AudioContext, возвращает AudioBufferSourceNode
    playProfile: function (ctx, profile) {
      var fn = modem.profiles[profile] || renderModem1985;
      var samples = fn(ctx, 3.2);
      var buffer = ctx.createBuffer(1, samples.length, SAMPLE_RATE);
      buffer.getChannelData(0).set(samples);
      var src = ctx.createBufferSource();
      src.buffer = buffer;
      return src;
    },
    // КЛАССИЧЕСКИЙ dial-up handshake по ITU V.8/V.21/V.34 + Bell (v1.1.10.18):
    // гудок 350+440 -> DTMF -> ringback 440+480 -> ANSam 2100Гц пачками по 450мс
    // (реверсы фазы на 450мс слышны как щелчки; Bell 1985 — 2225Гц) -> V.8-меню
    // FSK 300бит/с (CM вызывающего 980/1180, JM отвечающего 1650/1850) -> INFO
    // «динь-дон» 1200/2400 -> прозвонка 2400/1200 -> зонд-«аккорд» (21 тон шагом
    // 150Гц, 150..3750, без 900/1200/1800/2400; громкая и тихая пачки) ->
    // тренировка эквалайзера шумом скрэмблированных данных -> несущая + hiss.
    // 1985 вместо V.8 — Bell FSK 1270/1070 на 300бит/с. Частоты абсолютны,
    // при seconds масштабируется только время. Длительности: 8.3 / 8.8 / 6.4с.
    renderHandshake: function (ctx, year, seconds) {
      var y = year || 1995;
      var bell = (y === 1985);
      var modern = (y >= 2000);
      var era = bell
        ? { total: 8.3, dtStart: 0.60, dtStep: 0.13, rings: [[2.20, 3.10], [3.50, 4.40]], answer: 4.60, ansBursts: 1, ansDur: 0.55, menuDur: 0, menuStep: 0, infoN: 0, infoStep: 0.06, chordAt: 6.90, chordBursts: 1, hissAt: 7.30, hissDur: 0.60, carrier: 7.95, carrierDur: 0.25, seed: 0x1985 }
        : modern
        ? { total: 6.4, dtStart: 0.45, dtStep: 0.09, rings: [[1.60, 2.30]], answer: 2.45, ansBursts: 2, ansDur: 0.40, menuDur: 0.40, menuStep: 0.48, infoN: 4, infoStep: 0.06, chordAt: 5.10, chordBursts: 1, hissAt: 5.42, hissDur: 0.55, carrier: 6.00, carrierDur: 0.20, seed: 0x2000 }
        : { total: 8.8, dtStart: 0.55, dtStep: 0.11, rings: [[1.90, 2.90]], answer: 3.05, ansBursts: 3, ansDur: 0.40, menuDur: 0.55, menuStep: 0.63, infoN: 6, infoStep: 0.065, chordAt: 6.65, chordBursts: 2, hissAt: 7.35, hissDur: 1.05, carrier: 8.45, carrierDur: 0.25, seed: 0x1995 };
      var dur = seconds ? Math.max(1.2, Math.min(12, seconds)) : era.total;
      var k = dur / era.total;
      var out = new Float32Array(Math.ceil(dur * SAMPLE_RATE));
      var random = createRandom(era.seed);
      function T(t) { return t * k; }
      function D(t) { return Math.max(0.02, t * k); }
      // 1) гудок готовности 350+440
      addVoice(out, 0, D(0.45), { freq: 350, gain: 0.30, attack: 0.01, release: 0.02 });
      addVoice(out, 0, D(0.45), { freq: 440, gain: 0.20, attack: 0.01, release: 0.02 });
      // 2) DTMF-набор номера
      var num = '84955550195';
      for (var i = 0; i < num.length; i += 1) {
        addKey(out, T(era.dtStart + i * era.dtStep), D(0.09), num[i], 0.8);
      }
      // 3) звонки: ringback 440+480
      for (var r = 0; r < era.rings.length; r += 1) {
        addVoice(out, T(era.rings[r][0]), D(era.rings[r][1] - era.rings[r][0]), { freq: 440, gain: 0.18, attack: 0.01, release: 0.03 });
        addVoice(out, T(era.rings[r][0]), D(era.rings[r][1] - era.rings[r][0]), { freq: 480, gain: 0.18, attack: 0.01, release: 0.03 });
      }
      // 4) ответ: ANSam 2100Гц пачками по 450мс (Bell — 2225Гц)
      var ansFreq = bell ? 2225 : 2100;
      for (var ab = 0; ab < era.ansBursts; ab += 1) {
        addVoice(out, T(era.answer + ab * 0.47), D(era.ansDur), { freq: ansFreq, gain: 0.34, attack: 0.004, release: 0.004 });
      }
      var t = era.answer + era.ansBursts * 0.47 + 0.15;
      if (!bell) {
        // 5) V.8-меню FSK 300бит/с: CM 980/1180 (вызывающий), JM 1650/1850 (отвечающий)
        addFsk(out, T(t), fskBits300(era.seed + 1, era.menuDur), { baud: 300, mark: 1180, space: 980 }, 0.30);
        t += era.menuStep;
        addFsk(out, T(t), fskBits300(era.seed + 2, era.menuDur), { baud: 300, mark: 1850, space: 1650 }, 0.30);
        t += era.menuStep;
        // 6) INFO «динь-дон»: чередование 1200/2400
        for (var ii = 0; ii < era.infoN; ii += 1) {
          addVoice(out, T(t + ii * era.infoStep), D(era.infoStep * 0.85), { freq: ii % 2 === 0 ? 1200 : 2400, gain: 0.26, attack: 0.004, release: 0.004 });
        }
        t += era.infoN * era.infoStep + 0.06;
        // 7) прозвонка линии: пины 2400 и 1200 (round-trip delay)
        addVoice(out, T(t), D(0.10), { freq: 2400, gain: 0.28, attack: 0.004, release: 0.004 });
        addVoice(out, T(t + 0.18), D(0.10), { freq: 1200, gain: 0.28, attack: 0.004, release: 0.004 });
      } else {
        // 1985 (Bell/V.22): поток FSK 300бит/с 1270/1070 — «кваканье» данных + шумовая подложка
        addFsk(out, T(t), fskBits300(era.seed + 3, 1.35), { baud: 300, mark: 1270, space: 1070 }, 0.30);
        addNoise(out, T(t), D(1.35), { gain: 0.08, lowpass: 2600, highpass: 800, attack: 0.05, release: 0.1 }, random);
      }
      // 8) линейный зонд-«аккорд»: 21 тон шагом 150Гц без 900/1200/1800/2400
      if (era.chordBursts === 2) {
        addProbeChord(out, T(era.chordAt), D(0.17), 0.075);
        addProbeChord(out, T(era.chordAt + 0.28), D(0.38), 0.045);
      } else {
        addProbeChord(out, T(era.chordAt), D(0.35), 0.05);
      }
      // 9) тренировка эквалайзера: шум скрэмблированных данных (3 ступени) + faint несущая 1800
      var hThird = era.hissDur / 3;
      var hGains = [0.16, 0.28, 0.20];
      for (var hs = 0; hs < 3; hs += 1) {
        addNoise(out, T(era.hissAt + hs * hThird), D(hThird), { gain: hGains[hs], lowpass: 3200, highpass: 500, attack: 0.02, release: 0.03 }, random);
      }
      addVoice(out, T(era.hissAt), D(hThird), { freq: 1800, gain: 0.05, attack: 0.01, release: 0.02 });
      // 10) несущая CONNECT (1800+2400) + hiss-хвост до конца буфера
      addVoice(out, T(era.carrier), D(era.carrierDur), { freq: 1800, gain: 0.26, attack: 0.005, release: 0.01 });
      addVoice(out, T(era.carrier), D(era.carrierDur), { freq: 2400, gain: 0.26, attack: 0.005, release: 0.01 });
      var tailAt = T(era.carrier + era.carrierDur * 0.5);
      if (dur - tailAt > 0.02) {
        addNoise(out, tailAt, dur - tailAt, { gain: 0.06, lowpass: 1800, highpass: 900, attack: 0.02, release: 0.05 }, random);
      }
      normalize(out, 0.8);
      return out;
    },
    // длительность handshake по году (для UI/таймеров дозвона)
    handshakeDuration: function (year, seconds) {
      var y = year || 1995;
      if (seconds) return Math.max(1.2, Math.min(12, seconds));
      return y === 1985 ? 8.3 : (y >= 2000 ? 6.4 : 8.8);
    },
    playHandshake: function (ctx, year, seconds) {
      var samples = modem.renderHandshake(ctx, year, seconds);
      var buffer = ctx.createBuffer(1, samples.length, SAMPLE_RATE);
      buffer.getChannelData(0).set(samples);
      var src = ctx.createBufferSource();
      src.buffer = buffer;
      return src;
    },
    // carrier-drop + noise-burst + нисходящий buzz (обрыв связи)
    playDrop: function (ctx) {
      var out = new Float32Array(Math.ceil(0.6 * SAMPLE_RATE));
      var random = createRandom(0xdead);
      addNoise(out, 0, 0.3, { gain: 0.5, lowpass: 4000, highpass: 200, attack: 0.005, release: 0.1 }, random);
      // нисходящий buzz 220→80
      addVoice(out, 0.3, 0.3, {
        freq: function (p) { return 220 - 140 * p; },
        gain: 0.3, shape: 'triangle', attack: 0.01, release: 0.05
      });
      normalize(out, 0.7);
      var buffer = ctx.createBuffer(1, out.length, SAMPLE_RATE);
      buffer.getChannelData(0).set(out);
      var src = ctx.createBufferSource();
      src.buffer = buffer;
      return src;
    }
  };

  global.LOS = global.LOS || {};
  global.LOS.modem = modem;
})(window);
