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
  // Классический канон везде (v1.1.10.17): гудок 350+440 -> DTMF -> звонок 440 ->
  // ответ 2100 -> «скрип» фазовыми пробами 1100->2100 -> warble -> шум/свист 2250 ->
  // финальная несущая CONNECT. 1985 — медленно и с двумя звонками, 2000+ — быстро.
  function renderModem1985(ctx, duration) {
    var out = new Float32Array(Math.ceil(duration * SAMPLE_RATE));
    var random = createRandom(0x1985);
    addVoice(out, 0, 0.4, { freq: 350, gain: 0.3, attack: 0.01, release: 0.02 });
    addVoice(out, 0, 0.4, { freq: 440, gain: 0.2, attack: 0.01, release: 0.02 });
    var num = '5551234';
    for (var i = 0; i < num.length; i += 1) {
      addKey(out, 0.5 + i * 0.09, 0.06, num[i], 0.8);
    }
    addVoice(out, 1.2, 0.35, { freq: 440, gain: 0.22, attack: 0.01, release: 0.03 }); // звонок
    addVoice(out, 1.65, 0.4, { freq: 2100, gain: 0.35, attack: 0.004, release: 0.004 }); // ответ
    for (var p = 0; p < 5; p += 1) { // «скрип»: пробы вверх
      addVoice(out, 2.1 + p * 0.09, 0.08, { freq: 1100 + 250 * p, gain: 0.28, attack: 0.004, release: 0.004 });
    }
    addFsk(out, 2.55, [1, 0, 1, 0, 1, 0], { baud: 12, mark: 1800, space: 1200 }, 0.28); // warble
    addNoise(out, 2.9, 0.3, { gain: 0.12, lowpass: 3000, highpass: 800, attack: 0.02, release: 0.05 }, random);
    addVoice(out, 3.0, 0.2, { freq: 1650, gain: 0.3, attack: 0.005, release: 0.005 }); // несущая
    addVoice(out, 3.0, 0.2, { freq: 2250, gain: 0.3, attack: 0.005, release: 0.005 });
    normalize(out, 0.7);
    return out;
  }
  function renderModem1995(ctx, duration) {
    var out = new Float32Array(Math.ceil(duration * SAMPLE_RATE));
    var random = createRandom(0x1995);
    addVoice(out, 0, 0.4, { freq: 2100, gain: 0.35, attack: 0.004, release: 0.004 }); // ответ
    for (var p = 0; p < 7; p += 1) { // «скрип»: пробы 1100->2100
      addVoice(out, 0.5 + p * 0.1, 0.09, { freq: 1100 + Math.round(1000 * p / 6), gain: 0.3, attack: 0.004, release: 0.004 });
    }
    addFsk(out, 1.3, [1, 0, 1, 0, 1, 0, 1, 0, 1, 0], { baud: 16, mark: 1800, space: 1200 }, 0.28); // warble
    addNoise(out, 2.0, 0.6, { gain: 0.25, lowpass: 3200, highpass: 700, attack: 0.03, release: 0.08 }, random);
    addVoice(out, 2.0, 0.5, { freq: 2250, gain: 0.15, attack: 0.01, release: 0.05 }); // свист
    addVoice(out, 2.7, 0.4, { freq: 1800, gain: 0.3, attack: 0.005, release: 0.01 }); // несущая
    addVoice(out, 2.7, 0.4, { freq: 2400, gain: 0.3, attack: 0.005, release: 0.01 });
    normalize(out, 0.7);
    return out;
  }
  function renderModem2000(ctx, duration) {
    var out = new Float32Array(Math.ceil(duration * SAMPLE_RATE));
    var random = createRandom(0x2000);
    addVoice(out, 0, 0.5, {
      freq: function (p) { return 1200 + (2400 - 1200) * p; },
      gain: 0.3, attack: 0.01, release: 0.05
    }); // короткий chirp
    for (var p = 0; p < 5; p += 1) { // быстрые пробы 1100->2100
      addVoice(out, 0.55 + p * 0.08, 0.07, { freq: 1100 + 250 * p, gain: 0.26, attack: 0.004, release: 0.004 });
    }
    addNoise(out, 1.0, 0.6, { gain: 0.2, lowpass: 4000, highpass: 400, attack: 0.1, release: 0.2 }, random); // whoosh
    addVoice(out, 1.7, 0.5, { freq: 2100, gain: 0.3, attack: 0.01, release: 0.1 }); // чайм
    addVoice(out, 1.7, 0.5, { freq: 2200, gain: 0.15, attack: 0.01, release: 0.1 });
    addVoice(out, 2.4, 0.5, { freq: 1800, gain: 0.28, attack: 0.005, release: 0.01 }); // несущая
    addVoice(out, 2.4, 0.5, { freq: 2400, gain: 0.28, attack: 0.005, release: 0.01 });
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
    // КЛАССИЧЕСКИЙ dial-up handshake (канон 1985-2000, v1.1.10.17):
    // гудок 350+440 -> DTMF-набор -> звонки 440 -> ответ 2100 -> «скрип»:
    // фазовые пробы вверх 1100->2100 и обратно, быстрый warble 1200/1800,
    // шум согласования со свистом 2250 -> финальная несущая CONNECT.
    // Частоты абсолютны; при seconds != каноничной длительности масштабируется
    // только время событий (питч не едет). Длительности: 1985 — 8.6с (два звонка),
    // 1995 — 7.6с (один звонок), 2000+ — 5.0с (коротко).
    renderHandshake: function (ctx, year, seconds) {
      var y = year || 1995;
      var era = (y === 1985)
        ? { total: 8.6, dtStart: 0.60, dtStep: 0.13, rings: [[2.20, 3.10], [3.50, 4.40]], answer: 4.65, probesUp: 5.30, probeStep: 0.115, probesDown: 6.26, downStep: 0.085, warble: 6.75, warbleDur: 0.55, warbleBaud: 16, noise: 7.35, noiseDur: 0.65, carrier: 8.05, carrierDur: 0.40, c1: 1650, c2: 2250, seed: 0x1985 }
        : (y >= 2000)
        ? { total: 5.0, dtStart: 0.40, dtStep: 0.09, rings: [[1.55, 2.25]], answer: 2.40, probesUp: 2.92, probeStep: 0.085, probesDown: 3.47, downStep: 0.065, warble: 3.78, warbleDur: 0.35, warbleBaud: 20, noise: 3.92, noiseDur: 0.43, carrier: 4.45, carrierDur: 0.35, c1: 1800, c2: 2400, seed: 0x2000 }
        : { total: 7.6, dtStart: 0.50, dtStep: 0.11, rings: [[1.90, 2.90]], answer: 3.10, probesUp: 3.70, probeStep: 0.10, probesDown: 4.54, downStep: 0.075, warble: 5.00, warbleDur: 0.50, warbleBaud: 18, noise: 5.55, noiseDur: 0.80, carrier: 6.45, carrierDur: 0.45, c1: 1800, c2: 2400, seed: 0x1995 };
      var dur = seconds ? Math.max(1.2, Math.min(12, seconds)) : era.total;
      var k = dur / era.total;
      var out = new Float32Array(Math.ceil(dur * SAMPLE_RATE));
      var random = createRandom(era.seed);
      function T(t) { return t * k; }
      function D(t) { return Math.max(0.02, t * k); }
      // гудок готовности 350+440
      addVoice(out, 0, D(0.45), { freq: 350, gain: 0.30, attack: 0.01, release: 0.02 });
      addVoice(out, 0, D(0.45), { freq: 440, gain: 0.20, attack: 0.01, release: 0.02 });
      // DTMF-набор номера (как в ATDT)
      var num = '84955550195';
      for (var i = 0; i < num.length; i += 1) {
        addKey(out, T(era.dtStart + i * era.dtStep), D(0.09), num[i], 0.8);
      }
      // звонки: ringback 440 Гц
      for (var r = 0; r < era.rings.length; r += 1) {
        addVoice(out, T(era.rings[r][0]), D(era.rings[r][1] - era.rings[r][0]), { freq: 440, gain: 0.22, attack: 0.01, release: 0.03 });
      }
      // ответ вызываемой стороны: 2100 Гц
      addVoice(out, T(era.answer), D(0.55), { freq: 2100, gain: 0.34, attack: 0.004, release: 0.004 });
      // «скрип»: фазовые пробы вверх 1100->2100
      var nUp = 8;
      for (var p1 = 0; p1 < nUp; p1 += 1) {
        addVoice(out, T(era.probesUp + p1 * era.probeStep), D(era.probeStep * 0.9), { freq: 1100 + Math.round((2100 - 1100) * p1 / (nUp - 1)), gain: 0.30, attack: 0.004, release: 0.004 });
      }
      // пробы обратно 2100->1300
      var nDown = 5;
      for (var p2 = 0; p2 < nDown; p2 += 1) {
        addVoice(out, T(era.probesDown + p2 * era.downStep), D(era.downStep * 0.9), { freq: 2100 - Math.round((2100 - 1300) * p2 / (nDown - 1)), gain: 0.26, attack: 0.004, release: 0.004 });
      }
      // быстрый warble 1200/1800
      var bits = [];
      var nBits = Math.max(4, Math.round(era.warbleDur * era.warbleBaud));
      for (var b = 0; b < nBits; b += 1) bits.push(b % 2 === 0 ? 1 : 0);
      addFsk(out, T(era.warble), bits, { baud: era.warbleBaud, mark: 1800, space: 1200 }, 0.28);
      // шум согласования + свист 2250 Гц
      addNoise(out, T(era.noise), D(era.noiseDur), { gain: 0.26, lowpass: 3200, highpass: 700, attack: 0.03, release: 0.08 }, random);
      addVoice(out, T(era.noise), D(era.noiseDur * 0.9), { freq: 2250, gain: 0.16, attack: 0.01, release: 0.05 });
      // финальная несущая CONNECT (обязательно внутри буфера)
      addVoice(out, T(era.carrier), D(era.carrierDur), { freq: era.c1, gain: 0.30, attack: 0.005, release: 0.01 });
      addVoice(out, T(era.carrier), D(era.carrierDur), { freq: era.c2, gain: 0.30, attack: 0.005, release: 0.01 });
      // хвост: тихий hiss несущей до самого конца
      var tailAt = T(era.carrier + era.carrierDur * 0.6);
      if (dur - tailAt > 0.02) {
        addNoise(out, tailAt, dur - tailAt, { gain: 0.05, lowpass: 1600, highpass: 900, attack: 0.02, release: 0.05 }, random);
      }
      normalize(out, 0.78);
      return out;
    },
    // длительность handshake по году (для UI/таймеров дозвона)
    handshakeDuration: function (year, seconds) {
      var y = year || 1995;
      if (seconds) return Math.max(1.2, Math.min(12, seconds));
      return y === 1985 ? 8.6 : (y >= 2000 ? 5.0 : 7.6);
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
