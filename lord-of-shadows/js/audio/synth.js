/*
 * synth.js — инструменты и эффекты генератора «SHADOWTRACKER» (чистый WebAudio).
 * createRig(ctx, out)  — общие эффекты: ревер, гейт-ревер 80-х, пинг-понг дилей,
 *                        «приглушение» (тишина/пауза), дакинг, компрессор, анализатор.
 * rig.createDeck(style) — одна играющая песня со своим фейдером и голосами.
 * Никаких сэмплов и файлов: импульсы реверов и шум считаются на лету.
 */
(function (global) {
  'use strict';

  var LOS = global.LOS || {};
  global.LOS = LOS;

  function mtof(m) { return 440 * Math.pow(2, (m - 69) / 12); }

  function drop(nodes) {
    for (var i = 0; i < nodes.length; i += 1) {
      try { nodes[i].disconnect(); } catch (e) { /* уже отключён */ }
    }
  }

  function makeImpulse(ctx, seconds, gated) {
    var rate = ctx.sampleRate;
    var len = Math.floor(rate * seconds);
    var buf = ctx.createBuffer(2, len, rate);
    for (var c = 0; c < 2; c += 1) {
      var d = buf.getChannelData(c);
      var lp = 0;
      for (var i = 0; i < len; i += 1) {
        var t = i / len;
        var env = gated ? (t < 0.88 ? 1 - t * 0.35 : (1 - t) * 5.7) : Math.pow(1 - t, 3.2);
        // хвост постепенно темнеет
        lp += ((Math.random() * 2 - 1) - lp) * (gated ? 0.7 : 0.75 - 0.55 * t);
        d[i] = lp * env;
      }
    }
    return buf;
  }

  function makeDriveCurve(k) {
    var n = 1024;
    var curve = new Float32Array(n);
    for (var i = 0; i < n; i += 1) {
      var x = (i * 2) / (n - 1) - 1;
      curve[i] = Math.tanh(k * x) / Math.tanh(k);
    }
    return curve;
  }

  // мягкий лимитер: линейно до 0.7, выше — плавно к 0.95 (вход с запасом x2)
  function makeLimiterCurve() {
    var n = 2048;
    var curve = new Float32Array(n);
    for (var i = 0; i < n; i += 1) {
      var x = ((i * 2) / (n - 1) - 1) * 2;
      var a = Math.abs(x);
      var y = a <= 0.7 ? a : 0.7 + 0.25 * Math.tanh((a - 0.7) / 0.25);
      curve[i] = x < 0 ? -y : y;
    }
    return curve;
  }

  function makePulse(ctx, duty) {
    var n = 48;
    var re = new Float32Array(n);
    var im = new Float32Array(n);
    for (var k = 1; k < n; k += 1) {
      re[k] = Math.sin(2 * Math.PI * k * duty) / (k * Math.PI);
      im[k] = (1 - Math.cos(2 * Math.PI * k * duty)) / (k * Math.PI);
    }
    return ctx.createPeriodicWave(re, im);
  }

  function createRig(ctx, out) {
    function gain(v, to) {
      var g = ctx.createGain();
      g.gain.value = v;
      if (to) g.connect(to);
      return g;
    }
    function filter(type, freq, q, to) {
      var f = ctx.createBiquadFilter();
      f.type = type;
      f.frequency.value = freq;
      if (q !== undefined) f.Q.value = q;
      if (to) f.connect(to);
      return f;
    }
    function panner(v, to) {
      if (!ctx.createStereoPanner) { var g = gain(1, to); return g; }
      var p = ctx.createStereoPanner();
      p.pan.value = v;
      p.connect(to);
      return p;
    }

    // --- мастер-цепь музыки ---
    var analyser = ctx.createAnalyser ? ctx.createAnalyser() : null;
    var limiter = out;
    if (ctx.createWaveShaper) {
      var clip = ctx.createWaveShaper();
      clip.curve = makeLimiterCurve();
      clip.connect(out);
      limiter = gain(0.5, clip);
    }
    var output = gain(0.82, limiter);
    if (analyser) { analyser.fftSize = 512; analyser.smoothingTimeConstant = 0.75; output.connect(analyser); }
    var comp = output;
    if (ctx.createDynamicsCompressor) {
      comp = ctx.createDynamicsCompressor();
      comp.threshold.value = -14;
      comp.knee.value = 8;
      comp.ratio.value = 4;
      comp.attack.value = 0.008;
      comp.release.value = 0.18;
      comp.connect(output);
    }
    var duck = gain(1, comp);
    var muffle = filter('lowpass', 19000, 0.5, duck);
    var input = gain(1, muffle);

    // --- ревер и гейт-ревер ---
    var revIn = gain(1);
    var rev = ctx.createConvolver();
    rev.buffer = makeImpulse(ctx, 2.6, false);
    revIn.connect(rev);
    rev.connect(gain(0.55, input));

    var gateIn = gain(1);
    var gate = ctx.createConvolver();
    gate.buffer = makeImpulse(ctx, 0.34, true);
    gateIn.connect(gate);
    gate.connect(gain(0.6, input));

    // --- пинг-понг дилей ---
    var dlyIn = gain(1);
    var dL = ctx.createDelay(1.5);
    var dR = ctx.createDelay(1.5);
    var dlyLp = filter('lowpass', 2800, 0.5);
    var fb = gain(0.38);
    dlyIn.connect(dL);
    dL.connect(panner(-0.7, input));
    dL.connect(dR);
    dR.connect(panner(0.7, input));
    dR.connect(dlyLp);
    dlyLp.connect(fb);
    fb.connect(dL);

    // --- общий шум и волны ---
    var noiseBuf = ctx.createBuffer(1, Math.floor(ctx.sampleRate * 2), ctx.sampleRate);
    var nd = noiseBuf.getChannelData(0);
    for (var i = 0; i < nd.length; i += 1) nd[i] = Math.random() * 2 - 1;
    var pulse25 = ctx.createPeriodicWave ? makePulse(ctx, 0.25) : null;
    var pulse12 = ctx.createPeriodicWave ? makePulse(ctx, 0.125) : null;
    var drive = makeDriveCurve(3.5);

    function setWave(osc, wave) {
      if (wave === 'pulse' && pulse25) osc.setPeriodicWave(pulse25);
      else if (wave === 'pulse12' && pulse12) osc.setPeriodicWave(pulse12);
      else osc.type = wave === 'pulse' || wave === 'pulse12' ? 'square' : wave;
    }

    function createDeck(style) {
      var fader = gain(0, input);
      var revSend = gain(0, revIn);
      var dlySend = gain(0, dlyIn);
      var gateSend = gain(0, gateIn);
      var mix = style.mix || {};
      function m(name, def) { return typeof mix[name] === 'number' ? mix[name] : def; }

      var drumBus = gain(m('drums', 1), fader);
      var pump = gain(1, fader); // «накачка» от бочки (sidechain)
      var bassBus = gain(m('bass', 1), pump);
      var padBus = gain(m('pad', 1), pump);
      var arpBus = gain(m('arp', 1), pump);
      var leadBus = gain(m('lead', 1), fader);
      var fxBus = gain(1, fader);

      // сенды берутся от фейдера деки, чтобы хвосты гасли вместе с ней
      function send(node, bus, amount) {
        if (amount > 0) node.connect(gain(amount, bus));
      }
      send(padBus, revSend, 0.45);
      send(arpBus, dlySend, style.arpDelay === undefined ? 0.35 : style.arpDelay);
      send(arpBus, revSend, 0.15);
      send(leadBus, dlySend, 0.4);
      send(leadBus, revSend, 0.3);

      var stepDur = 60 / style.bpm / 4;
      var lastLead = 0;
      var arpFlip = 1;

      // --- одиночные генераторы ---
      function osc(wave, freq, t, stop, to, detune) {
        var o = ctx.createOscillator();
        setWave(o, wave);
        o.frequency.setValueAtTime(freq, t);
        if (detune) o.detune.value = detune;
        o.connect(to);
        o.start(t);
        o.stop(stop);
        return o;
      }
      function noise(t, stop, to) {
        var s = ctx.createBufferSource();
        s.buffer = noiseBuf;
        s.loop = true;
        s.connect(to);
        s.start(t, Math.random() * 1.5);
        s.stop(stop);
        return s;
      }
      function env(t, peak, attack, decay, to) {
        var g = gain(0, to);
        g.gain.setValueAtTime(0, t);
        g.gain.linearRampToValueAtTime(peak, t + attack);
        g.gain.exponentialRampToValueAtTime(0.0001, t + attack + decay);
        return g;
      }
      function cleanup(src, nodes) { src.onended = function () { drop(nodes); }; }
      // атака → спад до sustain → удержание до конца ноты → затухание
      function adsr(param, t, peak, attack, sustain, decay, dur, release) {
        var a = t + attack;
        var hold = Math.max(a + 0.002, t + dur);
        var d = Math.min(hold - 0.001, a + decay);
        param.setValueAtTime(0, t);
        param.linearRampToValueAtTime(peak, a);
        param.linearRampToValueAtTime(sustain, d);
        param.setValueAtTime(sustain, hold);
        param.linearRampToValueAtTime(0, hold + release);
      }

      // --- барабаны ---
      var I = {};
      I.kick = function (t, e) {
        var v = e.vel;
        var g = env(t, 0.85 * v, 0.002, 0.34, drumBus);
        var o = osc('sine', 160, t, t + 0.4, g);
        o.frequency.exponentialRampToValueAtTime(46, t + 0.11);
        var cg = env(t, 0.18 * v, 0.001, 0.015, drumBus);
        osc('square', 1400, t, t + 0.03, cg);
        cleanup(o, [o, g, cg]);
        var depth = style.pump === undefined ? 0.5 : style.pump;
        if (depth > 0) {
          pump.gain.setValueAtTime(1 - depth, t);
          pump.gain.linearRampToValueAtTime(1, t + stepDur * 3);
        }
      };
      I.snare = function (t, e) {
        var v = e.vel;
        var g = env(t, 0.68 * v, 0.001, 0.19, drumBus);
        var hp = filter('highpass', 1100, 0.7, g);
        var n = noise(t, t + 0.25, hp);
        var tg = env(t, 0.35 * v, 0.001, 0.09, drumBus);
        var o = osc('triangle', 220, t, t + 0.14, tg);
        o.frequency.exponentialRampToValueAtTime(130, t + 0.09);
        if (style.gated && v > 0.5) g.connect(gateSend);
        else if (v > 0.5) g.connect(revSend);
        cleanup(n, [n, hp, g, o, tg]);
      };
      I.clap = function (t, e) {
        var v = e.vel;
        var g = gain(0, drumBus);
        var bp = filter('bandpass', 1500, 0.9, g);
        [0, 0.012, 0.024].forEach(function (d) {
          g.gain.setValueAtTime(0.75 * v, t + d);
          g.gain.exponentialRampToValueAtTime(0.05, t + d + 0.01);
        });
        g.gain.setValueAtTime(0.55 * v, t + 0.036);
        g.gain.exponentialRampToValueAtTime(0.0001, t + 0.2);
        var n = noise(t, t + 0.23, bp);
        g.connect(gateSend);
        cleanup(n, [n, bp, g]);
      };
      function hat(t, e, decay) {
        var g = env(t, 0.55 * e.vel, 0.001, decay, drumBus);
        var hp = filter('highpass', 7800, 1, g);
        var n = noise(t, t + decay + 0.03, hp);
        cleanup(n, [n, hp, g]);
      }
      I.hat = function (t, e) { hat(t, e, 0.04); };
      I.ohat = function (t, e) { hat(t, e, 0.22); };
      I.tom = function (t, e) {
        var g = env(t, 0.55 * e.vel, 0.002, 0.24, drumBus);
        var o = osc('sine', mtof(e.midi) * 1.5, t, t + 0.3, g);
        o.frequency.exponentialRampToValueAtTime(mtof(e.midi) * 0.7, t + 0.2);
        g.connect(gateSend);
        cleanup(o, [o, g]);
      };
      I.crash = function (t, e) {
        var g = env(t, 0.22 * e.vel, 0.002, 1.5, drumBus);
        var hp = filter('highpass', 4800, 0.6, g);
        var n = noise(t, t + 1.6, hp);
        g.connect(revSend);
        cleanup(n, [n, hp, g]);
      };

      // --- бас ---
      I.bass = function (t, e) {
        var f = mtof(e.midi);
        var dur = Math.max(0.08, e.len * stepDur * 0.92);
        var cut = style.bassCut || 420;
        var g = gain(0, bassBus);
        var lp = filter('lowpass', cut, style.bassQ || 6, g);
        lp.frequency.setValueAtTime(cut * 4.5, t);
        lp.frequency.exponentialRampToValueAtTime(cut, t + 0.16);
        adsr(g.gain, t, 0.15 * e.vel, 0.006, 0.1 * e.vel, 0.18, dur, 0.06);
        var end = t + dur + 0.1;
        var wave = style.bassWave || 'sawtooth';
        var a = osc(wave, f, t, end, lp, wave === 'sawtooth' ? -9 : 0);
        var b = osc(wave, f, t, end, lp, style.reese ? 22 : 7);
        var sg = gain(0, bassBus);
        adsr(sg.gain, t, 0.15 * e.vel, 0.01, 0.15 * e.vel, 0.01, dur, 0.07);
        var sub = osc('sine', f, t, end, sg);
        cleanup(a, [a, b, sub, lp, g, sg]);
      };

      // --- кислотный бас TB-303: один непрерывный голос на деку ---
      var acid = null;
      function acidVoice(t) {
        if (acid) return acid;
        var out303 = gain(m('acid', 1) * 0.15, pump);
        var vca = gain(0, out303);
        var shaper = ctx.createWaveShaper();
        shaper.curve = drive;
        shaper.connect(vca);
        var f2 = filter('lowpass', 600, 4, shaper);
        var f1 = filter('lowpass', 600, 11, f2);
        var o = ctx.createOscillator();
        o.type = 'sawtooth';
        o.connect(f1);
        o.start(t);
        send(out303, dlySend, 0.3);
        acid = { osc: o, f1: f1, f2: f2, vca: vca, last: 0, nodes: [o, f1, f2, shaper, vca, out303] };
        return acid;
      }
      I.acid = function (t, e, info) {
        var v = acidVoice(t);
        var f = mtof(e.midi);
        if (e.slide && v.last) {       // фирменный «портаменто» 303
          v.osc.frequency.setValueAtTime(v.last, t);
          v.osc.frequency.exponentialRampToValueAtTime(f, t + stepDur * 0.6);
        } else {
          v.osc.frequency.setValueAtTime(f, t);
        }
        v.last = f;
        var inten = info ? info.intensity : 0.5;
        var base = 220 + 900 * inten;
        // медленная «развёртка» фильтра через такты
        base *= 1 + 0.45 * Math.sin((info ? info.bar : 0) * 0.55 + e.step * 0.04);
        var peak = Math.min(9000, base * (e.accent ? 6 : 3.2));
        [v.f1, v.f2].forEach(function (flt) {
          flt.frequency.setValueAtTime(peak, t);
          flt.frequency.exponentialRampToValueAtTime(base, t + stepDur * (e.accent ? 0.9 : 0.65));
        });
        var level = e.accent ? 1 : 0.65;
        var gate = stepDur * (e.slide ? 0.82 : 0.55);
        adsr(v.vca.gain, t, level, 0.004, level, 0.004, gate, stepDur * 0.14);
      };

      // --- пэд ---
      I.pad = function (t, e) {
        var dur = e.len * stepDur;
        var cut = style.padCut || 1400;
        var g = gain(0, padBus);
        var lp = filter('lowpass', cut * 0.5, 0.8, g);
        lp.frequency.setValueAtTime(cut * 0.5, t);
        lp.frequency.linearRampToValueAtTime(cut, t + dur * 0.6);
        lp.frequency.linearRampToValueAtTime(cut * 0.6, t + dur);
        var peak = 0.055 * e.vel;
        g.gain.setValueAtTime(0, t);
        g.gain.linearRampToValueAtTime(peak, t + Math.min(0.5, dur * 0.3));
        g.gain.setValueAtTime(peak, t + dur - 0.05);
        g.gain.linearRampToValueAtTime(0, t + dur + 0.5);
        var left = panner(-0.55, lp);
        var right = panner(0.55, lp);
        var nodes = [g, lp, left, right];
        var last = null;
        e.midis.forEach(function (midi) {
          var a = osc(style.padWave || 'sawtooth', mtof(midi), t, t + dur + 0.55, left, -11);
          last = osc(style.padWave || 'sawtooth', mtof(midi), t, t + dur + 0.55, right, 11);
          nodes.push(a, last);
        });
        if (last) cleanup(last, nodes);
      };

      // --- арпеджио / секвенсор ---
      I.arp = function (t, e) {
        var dur = Math.max(0.09, e.len * stepDur * 1.1);
        var cut = style.arpCut || 3200;
        arpFlip = -arpFlip;
        var p = panner(arpFlip * 0.35, arpBus);
        var g = env(t, 0.24 * e.vel, 0.003, dur * 1.3, p);
        var lp = filter('lowpass', cut, 3, g);
        lp.frequency.setValueAtTime(cut * 1.6, t);
        lp.frequency.exponentialRampToValueAtTime(Math.max(400, cut * 0.65), t + dur);
        var o = osc(style.arpWave || 'pulse', mtof(e.midi), t, t + dur * 1.3 + 0.05, lp);
        cleanup(o, [o, lp, g, p]);
      };

      // --- соло ---
      I.lead = function (t, e) {
        var f = mtof(e.midi);
        var dur = Math.max(0.1, e.len * stepDur * 0.93);
        var g = gain(0, leadBus);
        var lp = filter('lowpass', style.leadCut || 3000, 2, g);
        var peak = 0.12 * e.vel;
        adsr(g.gain, t, peak, 0.015, peak * 0.7, 0.3, dur, 0.18);
        var end = t + dur + 0.35;
        var wave = style.leadWave || 'sawtooth';
        var a = osc(wave, lastLead || f, t, end, lp, -7);
        var b = osc(wave, lastLead || f, t, end, lp, 8);
        a.frequency.exponentialRampToValueAtTime(f, t + 0.045);
        b.frequency.exponentialRampToValueAtTime(f, t + 0.045);
        lastLead = f;
        // вибрато вступает не сразу, как на живом синте
        var depth = gain(0);
        depth.gain.setValueAtTime(0, t);
        depth.gain.linearRampToValueAtTime(14, t + Math.min(0.5, dur));
        var lfo = osc('sine', 5.6, t, end, depth);
        depth.connect(a.detune);
        depth.connect(b.detune);
        cleanup(a, [a, b, lfo, depth, lp, g]);
      };

      // --- рейв-стэб / FM-пиано ---
      I.stab = function (t, e) {
        if (style.stabVoice === 'ep') {
          e.midis.forEach(function (midi) { fm(t, midi - 12, 0.09 * e.vel, 0.9, 1, 1.6, padBus); });
          return;
        }
        var g = env(t, 0.12 * e.vel, 0.004, 0.22, leadBus);
        var lp = filter('lowpass', 5000, 5, g);
        lp.frequency.setValueAtTime(6000, t);
        lp.frequency.exponentialRampToValueAtTime(500, t + 0.22);
        var nodes = [g, lp];
        var last = null;
        e.midis.forEach(function (midi) {
          var a = osc('sawtooth', mtof(midi), t, t + 0.3, lp, -16);
          last = osc('sawtooth', mtof(midi), t, t + 0.3, lp, 16);
          nodes.push(a, last);
        });
        if (last) cleanup(last, nodes);
      };

      // --- FM (колокол DX-7) ---
      function fm(t, midi, peak, decay, ratio, index, bus) {
        var f = mtof(midi);
        var g = env(t, peak, 0.003, decay, bus);
        var car = osc('sine', f, t, t + decay + 0.05, g);
        var mg = gain(0);
        mg.gain.setValueAtTime(f * index, t);
        mg.gain.exponentialRampToValueAtTime(1, t + decay * 0.6);
        var mod = osc('sine', f * ratio, t, t + decay + 0.05, mg);
        mg.connect(car.frequency);
        cleanup(car, [car, mod, mg, g]);
        return g;
      }
      I.bell = function (t, e) {
        var g = fm(t, e.midi, 0.12 * e.vel, 1.6, 3.5, 2.2, leadBus);
        g.connect(revSend);
      };

      // --- писки телеметрии ---
      I.bleep = function (t, e) {
        var p = panner(Math.random() * 1.6 - 0.8, fxBus);
        var g = env(t, 0.08 * e.vel, 0.002, 0.05, p);
        var o = osc(Math.random() < 0.5 ? 'square' : 'pulse12', mtof(e.midi), t, t + 0.08, g);
        if (Math.random() < 0.3) o.frequency.exponentialRampToValueAtTime(mtof(e.midi + 12), t + 0.05);
        g.connect(dlySend);
        cleanup(o, [o, g, p]);
      };

      // --- переходы ---
      I.riser = function (t, e) {
        var dur = e.len * stepDur;
        var g = gain(0, fxBus);
        var bp = filter('bandpass', 300, 3, g);
        bp.frequency.setValueAtTime(300, t);
        bp.frequency.exponentialRampToValueAtTime(7500, t + dur);
        g.gain.setValueAtTime(0.0001, t);
        g.gain.exponentialRampToValueAtTime(0.16 * e.vel, t + dur * 0.97);
        g.gain.linearRampToValueAtTime(0, t + dur);
        var n = noise(t, t + dur + 0.02, bp);
        cleanup(n, [n, bp, g]);
      };
      I.impact = function (t, e) {
        var g = env(t, 0.55 * e.vel, 0.004, 1.4, fxBus);
        var o = osc('sine', 90, t, t + 1.5, g);
        o.frequency.exponentialRampToValueAtTime(28, t + 1.1);
        var ng = env(t, 0.2 * e.vel, 0.003, 0.7, fxBus);
        var lp = filter('lowpass', 900, 0.5, ng);
        var n = noise(t, t + 0.75, lp);
        ng.connect(revSend);
        cleanup(o, [o, n, lp, g, ng]);
      };
      I.siren = function (t, e) {
        var dur = e.len * stepDur;
        var g = gain(0, fxBus);
        var bp = filter('bandpass', 1100, 1.5, g);
        g.gain.setValueAtTime(0, t);
        g.gain.linearRampToValueAtTime(0.035 * e.vel, t + 0.4);
        g.gain.setValueAtTime(0.035 * e.vel, t + dur - 0.4);
        g.gain.linearRampToValueAtTime(0, t + dur);
        var o = osc('sawtooth', 620, t, t + dur, bp);
        for (var k = 1; k <= 8; k += 1) {
          o.frequency.linearRampToValueAtTime(k % 2 ? 1180 : 620, t + (dur * k) / 8);
        }
        g.connect(revSend);
        cleanup(o, [o, bp, g]);
      };

      function fadeTo(value, seconds) {
        var now = ctx.currentTime;
        [fader, revSend, dlySend, gateSend].forEach(function (n) {
          n.gain.cancelScheduledValues(now);
          n.gain.setValueAtTime(n.gain.value, now);
          n.gain.linearRampToValueAtTime(value, now + seconds);
        });
      }

      dL.delayTime.setTargetAtTime(stepDur * 3, ctx.currentTime, 0.05);
      dR.delayTime.setTargetAtTime(stepDur * 3, ctx.currentTime, 0.05);

      return {
        style: style,
        stepDur: stepDur,
        play: function (e, t, info) {
          if (I[e.type]) I[e.type](t, e, info);
        },
        fadeIn: function (seconds) { fadeTo(m('level', 1), seconds); },
        fadeOut: function (seconds) {
          fadeTo(0, seconds);
          global.setTimeout(function () {
            if (acid) {
              try { acid.osc.stop(); } catch (e) { /* игнор */ }
              drop(acid.nodes);
              acid = null;
            }
            drop([fader, revSend, dlySend, gateSend]);
          }, (seconds + 0.3) * 1000);
        }
      };
    }

    return {
      ctx: ctx,
      analyser: analyser,
      createDeck: createDeck,
      setMuffle: function (freq) {
        muffle.frequency.setTargetAtTime(freq, ctx.currentTime, 0.18);
      },
      // приглушить музыку на время (модем, потеря узла)
      duck: function (level, seconds) {
        var now = ctx.currentTime;
        duck.gain.cancelScheduledValues(now);
        duck.gain.setTargetAtTime(level, now, 0.06);
        duck.gain.setTargetAtTime(1, now + seconds, 0.4);
      }
    };
  }

  LOS.synth = { createRig: createRig, mtof: mtof };
})(window);
