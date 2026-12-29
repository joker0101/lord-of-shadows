/*
 * composer.js — автономный композитор «SHADOWTRACKER».
 * Чистая логика без AudioContext: (стиль, зерно, номер такта, накал) → ноты такта.
 * Всё детерминировано: одно зерно = одна песня. Песня бесконечна:
 * форма из секций по 8 тактов, на каждом круге новые прогрессии, паттерны,
 * мелодии и (иногда) тональность. Сами стили лежат в gamedata.audio.tracks.
 */
(function (global) {
  'use strict';

  var LOS = global.LOS || {};
  global.LOS = LOS;

  var SECTION_BARS = 8;

  var SCALES = {
    minor: [0, 2, 3, 5, 7, 8, 10],
    harmonic: [0, 2, 3, 5, 7, 8, 11],
    phrygian: [0, 1, 3, 5, 7, 8, 10],
    dorian: [0, 2, 3, 5, 7, 9, 10]
  };

  var NOTE_NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];

  // --- случайность с зерном ---------------------------------------------------
  function hash() {
    var h = 2166136261;
    var s = Array.prototype.join.call(arguments, '|');
    for (var i = 0; i < s.length; i += 1) {
      h ^= s.charCodeAt(i);
      h = Math.imul(h, 16777619);
    }
    return h >>> 0;
  }

  function rng(seed) {
    var a = seed >>> 0;
    return function () {
      a = (a + 0x6D2B79F5) >>> 0;
      var t = a;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  function pick(r, list) { return list[Math.floor(r() * list.length) % list.length]; }
  // держим ноту в комфортном регистре инструмента (переносом по октавам)
  function fit(m, lo, hi) {
    while (m > hi) m -= 12;
    while (m < lo) m += 12;
    return m;
  }

  // --- гармония ---------------------------------------------------------------
  // степень (0..) → полутоны от тоники, с переносом по октавам
  function degSemi(scale, deg) {
    var n = scale.length;
    var idx = ((deg % n) + n) % n;
    return scale[idx] + 12 * Math.floor(deg / n);
  }

  function chordName(rootMidi, scale, deg) {
    var r = degSemi(scale, deg);
    var third = degSemi(scale, deg + 2) - r;
    var fifth = degSemi(scale, deg + 4) - r;
    var q = third === 3 ? (fifth === 6 ? 'dim' : 'm') : (fifth === 8 ? 'aug' : '');
    return NOTE_NAMES[(((rootMidi + r) % 12) + 12) % 12] + q;
  }

  // --- барабанные наборы (16 шагов; X акцент, x удар, g призрак, o открытый) --
  var KITS = {
    synthwave: {
      kick: ['x.......x.......', 'x.......x.x.....'],
      drop: ['x...x...x...x...'],
      snare: ['....X.......X...'],
      hat: ['x.x.x.x.x.x.x.x.', '..x...x...x...o.']
    },
    tracker: {
      kick: ['x.........x.....', 'x......x..x.....', 'x.x.......x..x..'],
      drop: ['x...x...x...x...', 'x.....x.x.....x.'],
      snare: ['....X.......X...', '....X..g.g..X...'],
      hat: ['x.x.x.x.x.x.x.x.', 'x.xxx.x.x.xxx.o.']
    },
    triphop: {
      kick: ['x......x..x.....', 'x.x.......x.....', 'x......x.xx.....'],
      drop: ['x......x..x..x..'],
      snare: ['....X.......X...', '....X..g....X..g'],
      hat: ['x.x.x.x.x.x.x.xx', 'x.x.x.xxx.x.x.o.']
    },
    breaks: {
      kick: ['x.x.......xx....', 'x.x.......x.....', 'x......x..x.....'],
      drop: ['x.x...x...x..x..'],
      snare: ['....X..g.g..X..g', '....X..g.g....X.'],
      hat: ['x.x.x.x.x.x.x.x.', 'xxx.xxx.xxx.xxo.']
    },
    bigbeat: {
      kick: ['x.x.......xx....', 'x.x....x..x.....', 'x.....x.x.x.....'],
      drop: ['x.x...x...x...x.', 'x...x...x.x.x...'],
      snare: ['....X..g.g..X..g', '....X.......X.gg'],
      hat: ['x.x.x.x.x.x.x.x.', 'x.xxx.xxx.xxx.o.']
    },
    four: {
      kick: ['x...x...x...x...'],
      drop: ['x...x...x...x...', 'x...x...x...x.x.'],
      snare: ['....X.......X...'],
      hat: ['..o...o...o...o.', 'xxoxxxoxxxoxxxox']
    },
    motorik: {
      kick: ['x...x...x...x...', 'x.......x.......'],
      drop: ['x...x...x...x...'],
      snare: ['....x.......x...'],
      hat: ['x.x.x.x.x.x.x.x.', 'xxxxxxxxxxxxxxxx']
    },
    heartbeat: {
      kick: ['x..x............', 'x..x......x.....'],
      drop: ['x..x....x..x....'],
      snare: ['............x...'],
      hat: ['........x.......', '....x.......x.x.']
    },
    requiem: {
      kick: ['x...............', 'x.........x.....'],
      drop: ['x.........x.....'],
      snare: ['........X.......'],
      hat: ['................']
    },
    none: { kick: [], drop: [], snare: [], hat: [] }
  };

  // --- басовые паттерны (r тоника, o октава, f квинта, s септима, - тянуть) ---
  var BASS = {
    pulse8: ['r.r.r.r.r.r.r.r.', 'r.r.r.o.r.r.r.o.', 'r.r.r.r.r.r.r.f.'],
    rolling: ['rrorrrorrrorrror', 'r.rr.r.rr.rr.r.o', 'r.rorr.rr.rorrfr'],
    chip: ['r.o.r.o.r.o.f.o.', 'rro.rro.rro.rfso', 'r..r..o.r..r..f.'],
    dub: ['r-----..r..f---.', 'r---....r-.o....', 'r--.--r...s-f-..'],
    reese: ['r------.r-r---s-', 'r-----r-----s-f-', 'r--r--r-----o---'],
    offbeat: ['..r...r...r...r.', '..rr..r...rr..o.', '.rr..rr..rr..ro.'],
    seq: ['rrfrorfrrrfrorsr', 'rorfrorsrorfrofr', 'r.frr.orr.frr.so'],
    drone: ['r---------------', 'r-----------f---']
  };

  // ритм мелодии: пары [шаг, длина] на 2 такта (32 шага)
  var LEAD_RHYTHMS = [
    [[0, 6], [6, 2], [8, 4], [12, 4], [16, 8], [24, 4], [28, 4]],
    [[0, 3], [3, 3], [6, 2], [8, 8], [19, 3], [22, 2], [24, 8]],
    [[0, 4], [4, 2], [6, 6], [14, 2], [16, 4], [20, 4], [24, 6]],
    [[2, 2], [4, 2], [6, 4], [12, 4], [16, 12], [28, 2], [30, 2]],
    [[0, 2], [2, 2], [4, 4], [8, 2], [10, 6], [16, 2], [18, 2], [20, 4], [24, 8]],
    [[0, 12], [12, 4], [16, 10], [28, 4]]
  ];

  // --- паттерны ---------------------------------------------------------------
  function makeArp(r, cfg) {
    var len = cfg.len || 16;
    var shapes = [
      [0, 1, 2, 3], [3, 2, 1, 0], [0, 1, 2, 3, 2, 1], [0, 2, 1, 3], [0, 3, 1, 2], [0, 0, 2, 1, 3, 2]
    ];
    var shape = pick(r, shapes);
    var out = [];
    var k = 0;
    for (var i = 0; i < len; i += 1) {
      if (i % cfg.rate !== 0 || (i > 0 && r() > cfg.density)) { out.push(null); continue; }
      out.push(shape[k % shape.length]);
      k += 1;
    }
    return out;
  }

  function makeAcid(r, scale) {
    var notes = [0, 0, 0, 12, 12, scale[1], scale[2], scale[4], scale[6], -2];
    var out = [];
    for (var i = 0; i < 16; i += 1) {
      if (i > 0 && r() > 0.72) { out.push(null); continue; }
      out.push({
        semi: i === 0 ? 0 : pick(r, notes),
        accent: r() < 0.3,
        slide: r() < 0.22
      });
    }
    return out;
  }

  // мотив: ритм + контур в ступенях относительно аккорда
  function makeMotif(r) {
    var rhythm = pick(r, LEAD_RHYTHMS);
    var cur = pick(r, [0, 2, 4, 7]);
    return rhythm.map(function (p) {
      cur += pick(r, [-2, -1, -1, 1, 1, 2, 0, 3, -3]);
      if (cur > 9) cur -= 4;
      if (cur < -3) cur += 4;
      var d = cur;
      // сильные доли садятся на тоны аккорда
      if (p[0] % 8 === 0) d = [0, 2, 4, 7, 9][Math.max(0, Math.min(4, Math.round(cur / 2.3)))];
      return { step: p[0], len: p[1], deg: d };
    });
  }

  function sectionInfo(style, bar) {
    var form = style.form && style.form.length ? style.form : ['A'];
    var idx = Math.floor(bar / SECTION_BARS);
    return {
      index: idx,
      cycle: Math.floor(idx / form.length),
      type: form[idx % form.length],
      next: form[(idx + 1) % form.length],
      bar: bar % SECTION_BARS
    };
  }

  // --- сборка такта -----------------------------------------------------------
  function composeBar(style, seed, bar, intensity, opts) {
    opts = opts || {};
    var inten = Math.max(0, Math.min(1, typeof intensity === 'number' ? intensity : 0.5));
    var sec = sectionInfo(style, bar);
    var scale = SCALES[style.scale] || SCALES.minor;
    var layers = style.layers || {};
    var events = [];

    var cycleR = rng(hash(seed, 'cycle', sec.cycle));
    var transpose = sec.cycle === 0 ? 0 : pick(cycleR, [0, 0, 2, -2, 3, -4]);
    var rootMidi = style.root + transpose;

    var progR = rng(hash(seed, 'prog', sec.cycle, sec.index, sec.type === 'B' || sec.type === 'break' ? 'b' : 'a')); // v1.1.10: прогрессия перевыбирается каждую секцию
    var prog = pick(progR, style.progressions);
    var perChord = style.barsPerChord || 1;
    var deg = prog[Math.floor(sec.bar / perChord) % prog.length];

    // v1.1.10: паттерны пересобираются каждую секцию (8 тактов) — меньше монотонности
    var patR = rng(hash(seed, 'pat', sec.index));
    var kit = KITS[style.kit] || KITS.none;
    var isDrop = sec.type === 'drop';
    var kickPat = isDrop && kit.drop.length ? pick(patR, kit.drop) : pick(patR, kit.kick.length ? kit.kick : ['']);
    var snarePat = pick(patR, kit.snare.length ? kit.snare : ['']);
    var hatPat = pick(patR, kit.hat.length ? kit.hat : ['']);
    var bassPat = pick(patR, BASS[style.bass] || BASS.pulse8);
    var arpPat = style.arp ? makeArp(rng(hash(seed, 'arp', sec.index)), style.arp) : null;
    var acidPat = makeAcid(rng(hash(seed, 'acid', sec.index)), scale);

    function on(name) {
      var at = layers[name];
      return typeof at === 'number' && inten >= at;
    }
    function add(step, type, extra) {
      var e = { step: step, type: type };
      if (extra) Object.keys(extra).forEach(function (k) { e[k] = extra[k]; });
      events.push(e);
    }

    var isIntro = sec.type === 'intro';
    var isBreak = sec.type === 'break';
    var lastBar = sec.bar === SECTION_BARS - 1;
    var fillR = rng(hash(seed, 'fill', bar));
    var i;

    // --- барабаны ---
    var drums = !isBreak;
    for (i = 0; i < 16; i += 1) {
      var fillZone = drums && !isIntro && lastBar && i >= 12;
      var k = kickPat.charAt(i);
      var s = snarePat.charAt(i);
      var h = hatPat.charAt(i);
      if (drums && !isIntro && on('kick') && k && k !== '.') add(i, 'kick', { vel: 1 });
      if (drums && !isIntro && on('snare') && s && s !== '.' && !fillZone) {
        add(i, style.clap ? 'clap' : 'snare', { vel: s === 'g' ? 0.25 : (s === 'X' ? 1 : 0.75) });
      }
      if (drums && on('hat')) {
        if (h && h !== '.') add(i, h === 'o' ? 'ohat' : 'hat', { vel: i % 4 === 0 ? 0.55 : 0.85 });
        else if (inten > 0.72 && !isIntro && fillR() < 0.55) add(i, 'hat', { vel: 0.4 });
      }
      if (fillZone && on('snare')) {
        if (fillR() < 0.5 + inten * 0.4) {
          if (fillR() < 0.5) add(i, 'snare', { vel: 0.4 + (i - 12) * 0.18 });
          else add(i, 'tom', { vel: 0.8, midi: 55 - (i - 12) * 4 });
        }
      }
    }
    if (sec.bar === 0 && (isDrop || sec.type === 'B') && on('snare')) add(0, 'crash', { vel: isDrop ? 1 : 0.6 });
    if (lastBar && (sec.next === 'drop' || isBreak) && on('hat')) add(0, 'riser', { len: 16, vel: 0.5 + inten * 0.5 });
    if (sec.bar === 0 && isDrop && on('kick')) add(0, 'impact', { vel: 0.8 });

    var rootSemi = degSemi(scale, deg);
    var third = degSemi(scale, deg + 2);
    var fifth = degSemi(scale, deg + 4);
    var seventh = degSemi(scale, deg + 6);
    // держим аккорды в одном регистре (обращения вместо прыжков)
    function voice(semi) {
      var m = rootMidi + 24 + semi;
      while (m > rootMidi + 35) m -= 12;
      while (m < rootMidi + 22) m += 12;
      return m;
    }
    var chord = [voice(rootSemi), voice(third), voice(fifth)];
    if (style.sevenths) chord.push(voice(seventh));
    chord.sort(function (a, b) { return a - b; });

    // --- пэд ---
    if (on('pad') && sec.bar % perChord === 0) {
      add(0, 'pad', { midis: chord.slice(), len: 16 * perChord, vel: isBreak || isIntro ? 1 : 0.8 });
    }

    // --- бас ---
    var bassOn = on('bass') && !isIntro && !isBreak;
    var bassRoot = rootMidi + rootSemi;
    if (bassRoot > rootMidi + 7) bassRoot -= 12;
    bassRoot = fit(bassRoot, 29, 48); // ниже — не слышно в обычных динамиках
    if (bassOn) {
      for (i = 0; i < 16; i += 1) {
        var c = bassPat.charAt(i);
        if (c === '.' || c === '-' || !c) continue;
        var len = 1;
        while (i + len < 16 && bassPat.charAt(i + len) === '-') len += 1;
        var off = c === 'o' ? 12 : (c === 'f' ? fifth - rootSemi : (c === 's' ? seventh - rootSemi : 0));
        add(i, 'bass', { midi: bassRoot + off, len: len, vel: i % 4 === 0 ? 1 : 0.8 });
      }
    } else if ((isBreak || isIntro) && on('bass')) {
      add(0, 'bass', { midi: bassRoot, len: 16, vel: 0.55 });
    }

    // --- арпеджио / секвенсор (длина ≠ 16 даёт полиметрию) ---
    if (on('arp') && arpPat) {
      var tones = [rootSemi, third, fifth, rootSemi + 12];
      for (i = 0; i < 16; i += 1) {
        var ai = arpPat[(bar * 16 + i) % arpPat.length];
        if (ai === null || ai === undefined) continue;
        var oct = style.arp.octaves > 1 && ((i + sec.bar * 4) % 8) >= 4 ? 12 : 0;
        add(i, 'arp', {
          midi: fit(rootMidi + 36 + tones[ai % 4] + oct - (tones[0] > 7 ? 12 : 0), 52, 93),
          len: style.arp.rate,
          vel: (i % 4 === 0 ? 1 : 0.7) * (isBreak || isIntro ? 0.8 : 1)
        });
      }
    }

    // --- мелодия: фраза 8 тактов = мотив, мотив, мотив, ответ ---
    if (on('lead') && (sec.type === 'B' || isDrop || (isBreak && sec.bar >= 4))) {
      var phrase = Math.floor(sec.bar / 2);
      var motif = makeMotif(rng(hash(seed, 'lead', sec.index, phrase === 3 ? 'answer' : 'motif'))); // v1.1.10: новый мотив каждую секцию
      var half = (sec.bar % 2) * 16;
      motif.forEach(function (n) {
        if (n.step < half || n.step >= half + 16) return;
        var isFinal = lastBar && n === motif[motif.length - 1];
        var noteDeg = deg + (isFinal ? 0 : n.deg);
        add(n.step - half, 'lead', {
          midi: fit(rootMidi + 36 + degSemi(scale, noteDeg) - (deg > 3 ? 12 : 0), 55, 86),
          len: n.len,
          vel: isBreak ? 0.7 : 1
        });
      });
    }

    // --- кислотный TB-303 ---
    if (on('acid') && !isIntro && !isBreak && (isDrop || sec.type === 'B' || inten > 0.75)) {
      for (i = 0; i < 16; i += 1) {
        var a = acidPat[i];
        if (!a) continue;
        add(i, 'acid', { midi: bassRoot + 12 + a.semi, len: 1, accent: a.accent, slide: a.slide, vel: 1 });
      }
    }

    // --- рейв-стэбы / FM-пиано ---
    if (on('stab') && !isIntro) {
      var stabR = rng(hash(seed, 'stab', sec.index, sec.bar % 2));
      var stabSteps = pick(stabR, [[0, 3, 6], [2, 10], [0, 7, 10], [6, 14], [3, 11], [0]]);
      stabSteps.forEach(function (st) {
        add(st, 'stab', { midis: chord.map(function (m) { return m + 12; }), len: 2, vel: st === 0 ? 1 : 0.8 });
      });
    }

    // --- FM-колокольчики ---
    if (on('bell') && sec.bar % 2 === 0) {
      var bellR = rng(hash(seed, 'bell', bar));
      [0, 6, 10].forEach(function (st) {
        if (bellR() < 0.55) add(st, 'bell', { midi: pick(bellR, chord) + 24, len: 6, vel: 0.8 });
      });
    }

    // --- «компьютерные» писки: телеметрия взлома ---
    var bleepProb = (on('bleep') ? (style.bleepProb || 0.08) : 0) + (opts.hacking ? 0.4 : 0);
    if (bleepProb > 0) {
      var bR = rng(hash(seed, 'bleep', bar));
      for (i = 0; i < 16; i += 1) {
        if (bR() < bleepProb) {
          add(i, 'bleep', { midi: fit(rootMidi + 48 + degSemi(scale, Math.floor(bR() * 10)), 72, 100), len: 1, vel: 0.4 + bR() * 0.5 });
        }
      }
    }
    // идёт захват узла — подгоняющие 16-е
    if (opts.hacking) {
      for (i = 1; i < 16; i += 2) add(i, 'hat', { vel: 0.45 });
    }
    // сирена антивируса
    if (style.siren && sec.bar % 4 === 0) add(0, 'siren', { len: 32, vel: 0.5 + inten * 0.5 });

    events.sort(function (x, y) { return x.step - y.step; });

    return {
      events: events,
      section: sec.type,
      sectionIndex: sec.index,
      chord: chordName(rootMidi, scale, deg),
      key: NOTE_NAMES[((rootMidi % 12) + 12) % 12] + ' ' + (style.scale || 'minor'),
      rootMidi: rootMidi,
      scale: scale.slice(),
      chordMidis: chord
    };
  }

  LOS.composer = {
    SECTION_BARS: SECTION_BARS,
    SCALES: SCALES,
    KITS: KITS,
    BASS: BASS,
    hash: hash,
    rng: rng,
    degSemi: degSemi,
    composeBar: composeBar
  };
})(window);
