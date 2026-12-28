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
  // 1985: Bell-103/300 baud — гудок 350+440, DTMF, ответ 2100Гц, FSK 1070/1270 8Гц ~2.5с
  // 1995: V.34 — ответ 2100Гц + screech-свип 300→3000Гц ~2.8с + тренировочные тики
  // 2000+: V.90 — короткий цифровой chirp 1200→2400 + мягкий whoosh + connect-чайм
  function renderModem1985(ctx, duration) {
    var out = new Float32Array(Math.ceil(duration * SAMPLE_RATE));
    // гудок 350+440
    addVoice(out, 0, 0.4, { freq: 350, gain: 0.3, attack: 0.01, release: 0.02 });
    addVoice(out, 0, 0.4, { freq: 440, gain: 0.2, attack: 0.01, release: 0.02 });
    // DTMF набор номера
    var num = '5551234';
    for (var i = 0; i < num.length; i += 1) {
      addKey(out, 0.5 + i * 0.1, 0.06, num[i], 0.8);
    }
    // ответ 2100Гц
    addVoice(out, 1.4, 0.45, { freq: 2100, gain: 0.35, attack: 0.004, release: 0.004 });
    // FSK-варбл 1070/1270, 8 Гц, ~2.5с
    var bits = [];
    for (var b = 0; b < 20; b += 1) bits.push((b * 7) % 2 === 0 ? 1 : 0);
    addFsk(out, 2.0, bits, { baud: 8, mark: 1270, space: 1070 }, 0.4);
    normalize(out, 0.7);
    return out;
  }
  function renderModem1995(ctx, duration) {
    var out = new Float32Array(Math.ceil(duration * SAMPLE_RATE));
    var random = createRandom(0x1995);
    // ответ 2100Гц
    addVoice(out, 0, 0.4, { freq: 2100, gain: 0.35, attack: 0.004, release: 0.004 });
    // screech-свип 300→3000Гц ~2.8с
    addVoice(out, 0.4, 2.8, {
      freq: function (p) { return 300 + (3000 - 300) * p; },
      gain: 0.25, attack: 0.02, release: 0.1
    });
    // тренировочные тики
    for (var i = 0; i < 8; i += 1) {
      addVoice(out, 0.5 + i * 0.3, 0.03, { freq: 2100 + i * 100, gain: 0.15, attack: 0.002, release: 0.002 });
    }
    // шум согласования
    addNoise(out, 1.0, 1.5, { gain: 0.25, lowpass: 3400, highpass: 600, attack: 0.05, release: 0.1 }, random);
    normalize(out, 0.7);
    return out;
  }
  function renderModem2000(ctx, duration) {
    var out = new Float32Array(Math.ceil(duration * SAMPLE_RATE));
    var random = createRandom(0x2000);
    // короткий цифровой chirp 1200→2400
    addVoice(out, 0, 0.5, {
      freq: function (p) { return 1200 + (2400 - 1200) * p; },
      gain: 0.3, attack: 0.01, release: 0.05
    });
    // мягкий whoosh
    addNoise(out, 0.5, 0.8, { gain: 0.2, lowpass: 4000, highpass: 400, attack: 0.1, release: 0.2 }, random);
    // connect-чайм
    addVoice(out, 1.3, 0.6, { freq: 2100, gain: 0.3, attack: 0.01, release: 0.1 });
    addVoice(out, 1.3, 0.6, { freq: 2200, gain: 0.15, attack: 0.01, release: 0.1 });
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
    // классический dial-up handshake: гудок -> DTMF -> звонки -> ответ 2100 ->
    // свипы/кваки -> шум согласования -> финальная несущая CONNECT.
    // Таймлайн строится ДОЛЯМИ целевой длительности: все включ. несущая внутри буфера.
    // year: 1985 — полный медленный; <2000 — V.34; >=2000 — V.90 (короче).
    // seconds (необяз.) — целевая длительность сжатого/короткого соединения.
    renderHandshake: function (ctx, year, seconds) {
      var y = year || 1995;
      var modern = y >= 2000;
      var legacy = y === 1985;
      var dur = seconds || (legacy ? 7.4 : (modern ? 4.8 : 7.6));
      dur = Math.max(1.2, Math.min(12, dur));
      var out = new Float32Array(Math.ceil(dur * SAMPLE_RATE));
      var random = createRandom(legacy ? 0x1985 : (modern ? 0x2000 : 0x1995));
      function T(f) { return f * dur; }
      function D(f) { return Math.max(0.03, f * dur); }
      // гудок готовности (350+440)
      addVoice(out, 0, D(0.06), { freq: 350, gain: 0.28, attack: 0.01, release: 0.02 });
      addVoice(out, 0, D(0.06), { freq: 440, gain: 0.18, attack: 0.01, release: 0.02 });
      // DTMF-набор номера
      var num = '84955550195';
      var dtStart = T(0.08), dtSpan = T(0.18);
      for (var i = 0; i < num.length; i += 1) {
        addKey(out, dtStart + dtSpan * i / num.length, Math.max(0.05, dtSpan / num.length * 0.72), num[i], 0.75);
      }
      // звонки: длинные гудки 440 Гц (1985 — терпеливее, два)
      addVoice(out, T(0.29), D(0.13), { freq: 440, gain: 0.22, attack: 0.01, release: 0.03 });
      if (!modern) addVoice(out, T(0.48), D(0.12), { freq: 440, gain: 0.2, attack: 0.01, release: 0.03 });
      var a = T(modern ? 0.56 : 0.64);
      // ответ станции: 2100 Гц
      addVoice(out, a, D(0.07), { freq: 2100, gain: 0.34, attack: 0.004, release: 0.004 });
      // свип 300->3000 и тренировочные кваки
      addVoice(out, T(0.72), D(0.1), {
        freq: function (p) { return 300 + (3000 - 300) * p; }, gain: 0.22, attack: 0.02, release: 0.08 });
      for (var k = 0; k < 6; k += 1) {
        addVoice(out, T(0.73) + D(0.11) * k / 6, 0.03, { freq: 2100 + k * 120, gain: 0.13, attack: 0.002, release: 0.002 });
      }
      // шум согласования + FSK-варбл (1985 — медленнее/грубее)
      var nStart = T(0.83);
      addNoise(out, nStart, D(0.09), { gain: 0.24, lowpass: 3400, highpass: 600, attack: 0.05, release: 0.1 }, random);
      var bits = [];
      var nBits = legacy ? 10 : 16;
      for (var b = 0; b < nBits; b += 1) bits.push(b % 2 === 0 ? 1 : 0);
      addFsk(out, T(0.84), bits, { baud: legacy ? 5 : 9, mark: 1270, space: 1070 }, 0.3);
      // финальная несущая: CONNECT (обязательно внутри буфера)
      var c = T(0.93);
      addVoice(out, c, D(0.06), { freq: legacy ? 1650 : 1800, gain: 0.3, attack: 0.005, release: 0.005 });
      addVoice(out, c, D(0.06), { freq: legacy ? 2250 : 2400, gain: 0.3, attack: 0.005, release: 0.005 });
      normalize(out, 0.75);
      return out;
    },
    // длительность handshake по году (для UI/таймеров дозвона)
    handshakeDuration: function (year, seconds) {
      var y = year || 1995;
      if (seconds) return Math.max(1.2, Math.min(12, seconds));
      return y === 1985 ? 7.4 : (y >= 2000 ? 4.8 : 7.6);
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
