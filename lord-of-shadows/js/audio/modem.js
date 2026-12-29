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

  // --- handshake по gibberlink-ai-audio-generator (src/generators/modem.ts) --
  // Последовательность addHandshake оттуда, дословно по элементам:
  // гудок 425Гц -> DTMF -> ANSam 2100Гц с реверсом фазы (gain -0.38) ->
  // парные тоны V.8bis 1375+2002 / 1529+2225 -> двухканальный FSK-болтун
  // (980/1180 + 1650/1850 @300 бит/с, вторая сторона — развёрнутые биты) ->
  // две затухающие «аккордные» пробы (600Гц + гармоники) -> две пачки шума ->
  // данные FSK кадрами (старт-бит, 8 бит, стоп-бит). Эпохи меняют только
  // темп и параметры данных; seconds масштабирует только время.
  function hsFrameBits(text, baud) {
    var bits = [];
    var i, b, bit;
    for (i = 0; i < Math.round(0.12 * baud); i += 1) bits.push(1);
    for (i = 0; i < text.length; i += 1) {
      b = text.charCodeAt(i) & 0xff;
      bits.push(0);
      for (bit = 0; bit < 8; bit += 1) bits.push((b >> bit) & 1);
      bits.push(1);
    }
    for (i = Math.round(0.08 * baud); i > 0; i -= 1) bits.push(1);
    return bits;
  }
  function hsPlan(year) {
    var y = year || 1995;
    var bell = (y === 1985);
    var modern = (y >= 2000);
    var dtStep = modern ? 0.09 : (bell ? 0.12 : 0.10);
    var ansHalf = modern ? 0.35 : 0.5;
    var dualDur = modern ? 0.18 : 0.25;
    var chatDur = modern ? 0.40 : 0.55;
    var chordBursts = modern ? 1 : 2;
    var noiseBursts = modern ? 1 : 2;
    var dataBaud = bell ? 300 : 1200;
    var dataMode = bell ? { baud: 300, mark: 1270, space: 1070 } : { baud: 1200, mark: 1200, space: 2200 };
    var dataBits = hsFrameBits('PRINCE_OF_DARKNESS//HELLO_WORLD', dataBaud);
    var dataDur = dataBits.length / dataBaud;
    var dt0 = 0.65;
    var ansAt = dt0 + 10 * dtStep + 0.07 + 0.31;
    var dualAt = ansAt + ansHalf * 2 + 0.08;
    var chatAt = dualAt + dualDur * 2 + 0.03;
    var chordAt = chatAt + chatDur + 0.05;
    var chordSpan = chordBursts === 2 ? 0.42 : 0.20;
    var noiseAt = chordAt + chordSpan + 0.05;
    var noiseSpan = noiseBursts === 2 ? 1.06 : 0.50;
    var dataAt = noiseAt + noiseSpan + 0.04;
    return {
      total: dataAt + dataDur + 0.25, bell: bell, modern: modern,
      seed: bell ? 0x1985 : (modern ? 0x2000 : 0x1995),
      dt0: dt0, dtStep: dtStep, ansAt: ansAt, ansHalf: ansHalf,
      dualAt: dualAt, dualDur: dualDur, chatAt: chatAt, chatDur: chatDur,
      chordAt: chordAt, chordBursts: chordBursts,
      noiseAt: noiseAt, noiseBursts: noiseBursts,
      dataAt: dataAt, dataBits: dataBits, dataMode: dataMode, dataDur: dataDur
    };
  }
  function renderHs(year, seconds) {
    var plan = hsPlan(year);
    var dur = seconds ? Math.max(1.2, Math.min(12, seconds)) : plan.total;
    var k = dur / plan.total;
    var out = new Float32Array(Math.ceil(dur * SAMPLE_RATE));
    var random = createRandom(plan.seed ^ 0x5eed);
    function T(t) { return t * k; }
    function D(t) { return Math.max(0.02, t * k); }
    function av(at, d, voice) { addVoice(out, T(at), D(d), voice); }
    function an(at, d, noise) { addNoise(out, T(at), D(d), noise, random); }
    function af(at, bits, mode, gain) {
      addFsk(out, T(at), bits, { baud: mode.baud / k, mark: mode.mark, space: mode.space }, gain);
    }
    // гудок 425Гц (gibberlink; RU-сеть)
    av(0, 0.55, { freq: 425, gain: 0.3, attack: 0.01, release: 0.01 });
    // DTMF-набор номера
    var num = '84955550195';
    var i;
    for (i = 0; i < num.length; i += 1) addKey(out, T(plan.dt0 + i * plan.dtStep), D(0.07), num[i], 0.8);
    // ANSam 2100Гц с реверсом фазы посередине (gain -0.38 — настоящий flip, без разрыва)
    av(plan.ansAt, plan.ansHalf, { freq: 2100, gain: 0.38, attack: 0.004, release: 0.002 });
    av(plan.ansAt + plan.ansHalf, plan.ansHalf, { freq: 2100, gain: -0.38, attack: 0.002, release: 0.004 });
    // парные тоны V.8bis: 1375+2002, затем 1529+2225
    av(plan.dualAt, plan.dualDur, { freq: 1375, gain: 0.25, partials: [[2002 / 1375, 1]] });
    av(plan.dualAt + plan.dualDur, plan.dualDur, { freq: 1529, gain: 0.25, partials: [[2225 / 1529, 1]] });
    // двухканальный FSK-болтун: вызывающий 980/1180, отвечающий 1650/1850 развёрнутыми битами (+50мс)
    var chatBits = [];
    var nb = Math.round(plan.chatDur * 300);
    for (i = 0; i < nb; i += 1) chatBits.push(random() < 0.5 ? 1 : 0);
    af(plan.chatAt, chatBits, { baud: 300, mark: 980, space: 1180 }, 0.25);
    af(plan.chatAt + 0.05, chatBits.slice(15).reverse(), { baud: 300, mark: 1650, space: 1850 }, 0.25);
    // пробы линии: затухающие «аккорды» 600Гц с гармониками (2 — полная схема, 1 — короткая)
    var chordGains = [0.15, 0.11];
    for (var ch = 0; ch < plan.chordBursts; ch += 1) {
      av(plan.chordAt + ch * 0.22, 0.2, {
        freq: 600, gain: chordGains[ch], decay: 0.07, attack: 0.002, release: 0.02,
        partials: [[2, 0.8], [3, 0.6], [4, 0.5], [5, 0.4]]
      });
    }
    // пачки шума согласования (скрэмблированная несущая)
    an(plan.noiseAt, 0.5, { gain: 0.5, lowpass: 3200, highpass: 500, attack: 0.01, release: 0.02 });
    if (plan.noiseBursts === 2) {
      an(plan.noiseAt + 0.54, 0.52, { gain: 0.5, lowpass: 3400, highpass: 1300, attack: 0.01, release: 0.02 });
    }
    // данные FSK кадрами: старт-бит, 8 бит данных, стоп-бит (как в gibberlink)
    af(plan.dataAt, plan.dataBits, plan.dataMode, 0.6);
    // hiss-хвост несущей до конца буфера
    an(plan.dataAt + plan.dataDur, plan.total - plan.dataAt - plan.dataDur, { gain: 0.06, lowpass: 1800, highpass: 900, attack: 0.02, release: 0.05 });
    normalize(out, 0.8);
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
      '1985': function (ctx, duration) { return renderHs(1985, duration || 3.2); },
      '1995': function (ctx, duration) { return renderHs(1995, duration || 3.2); },
      '2000': function (ctx, duration) { return renderHs(2000, duration || 3.2); }
    },
    profileForYear: function (year) {
      // п.3.1: year<2000 → V.34 (1995); 2000+ → V.90 (2000). интро всегда 1985 отдельно
      return year < 2000 ? '1995' : '2000';
    },
    // проигрывает профиль через AudioContext, возвращает AudioBufferSourceNode
    playProfile: function (ctx, profile) {
      var fn = modem.profiles[profile] || modem.profiles['1995'];
      var samples = fn(ctx, 3.2);
      var buffer = ctx.createBuffer(1, samples.length, SAMPLE_RATE);
      buffer.getChannelData(0).set(samples);
      var src = ctx.createBufferSource();
      src.buffer = buffer;
      return src;
    },
    // Классический dial-up handshake: последовательность gibberlink
    // addHandshake (см. hsPlan/renderHs выше); эпохи — темпом и данными.
    renderHandshake: function (ctx, year, seconds) {
      return renderHs(year || 1995, seconds);
    },
    // длительность handshake по году (для UI/таймеров дозвона)
    handshakeDuration: function (year, seconds) {
      var y = year || 1995;
      if (seconds) return Math.max(1.2, Math.min(12, seconds));
      return Math.round(hsPlan(y).total * 20) / 20;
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
