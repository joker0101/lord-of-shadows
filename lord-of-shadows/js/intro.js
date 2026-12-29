/*
 * intro.js — вступительный ролик «Пробуждение» на движке LOS3D (не видео-файл).
 * Строгая шаговая машина: ОДИН активный шаг, переход только по колбэку завершения.
 * Параллельных setTimeout-таймеров между шагами НЕТ.
 * Каждый шаг владеет СВОИМ слоем и чистит его на выходе:
 *   шаг1 титр «14 марта 1985…» (слой титра, гаснет к шагу2);
 *   шаг2 консоль + typewriter worm.c (слой консоли);
 *   шаг3 run worm.exe + AT-последовательность + dial-up (тот же слой, ДОБАВЛЯЕТ строки);
 *   шаг4 «Я В СЕТИ. КОМАНДА ВЫПОЛНЕНА! :)» — печатается В консоли ПОСЛЕ строки CONNECT;
 *   шаг5 CRT-выключение очищает слой консоли;
 *   шаг6 счётчик 1985→1995 на чистом экране.
 * «Пропустить ⏭» и Esc — с любого шага сразу завершают интро и вызывают onDone.
 * «Анимации: ВЫКЛ» → текст выводится сразу, без typewriter/глитчей/счётчика.
 */
(function (global) {
  'use strict';

  var LOS = global.LOS || {};
  global.LOS = LOS;
  var DATA = global.LOS_DATA;

  LOS.intro = {
    running: false,
    step: 0,
    overlay: null,
    consoleEl: null,
    titleEl: null,
    counterEl: null,
    skipBtn: null,
    onDone: null,
    typeTimer: null,
    stepTimer: null,
    machine: null,
    comicEl: null,
    comicRunning: false,
    _comicTimers: [],
    _comicDone: null,
    _cleanups: []
  };

  function $(id) { return global.document.getElementById(id); }

  // --- монтирование оверлея -------------------------------------------------
  LOS.intro.mount = function (root) {
    var doc = global.document;
    var overlay = doc.createElement('div');
    overlay.id = 'intro-overlay';
    overlay.className = 'intro-overlay';
    overlay.innerHTML = [
      '<div class="intro-crt"></div>',
      '<div class="intro-comic" id="intro-comic" hidden>' + comicHtml() + '</div>',
      '<div class="intro-console" id="intro-console"></div>',
      '<div class="intro-title" id="intro-title" hidden></div>',
      '<div class="intro-counter" id="intro-counter" hidden></div>',
      '<div class="intro-skip"><button type="button" id="intro-skip">' + DATA.ui.intro.skip + '</button></div>'
    ].join('');
    root.appendChild(overlay);
    LOS.intro.overlay = overlay;
    LOS.intro.consoleEl = overlay.querySelector('#intro-console');
    LOS.intro.titleEl = overlay.querySelector('#intro-title');
    LOS.intro.counterEl = overlay.querySelector('#intro-counter');
    LOS.intro.comicEl = overlay.querySelector('#intro-comic');
    LOS.intro.skipBtn = overlay.querySelector('#intro-skip');
    LOS.intro.titleEl.hidden = true;
    LOS.intro.counterEl.hidden = true;

    LOS.intro.skipBtn.addEventListener('click', function () { LOS.intro.skip(); });
    var onKey = function (e) {
      if (e.key === 'Escape' && LOS.intro.running) {
        e.preventDefault();
        LOS.intro.skip();
      }
    };
    global.addEventListener('keydown', onKey);
    LOS.intro._cleanups.push(function () {
      global.removeEventListener('keydown', onKey);
      if (overlay.parentNode) overlay.parentNode.removeChild(overlay);
    });
  };


  // --- комикс «1985» (v1.1.10.15): 7 панелей, ограниченная анимация ------------------
  var COMIC_SCENE_DUR = [5000, 5400, 5400, 6200, 4200, 5200, 4200];
  var COMIC_TASK_LINES = [
    '> hack the institute network',
    '> print on EVERY university monitor:',
    '"I Am the Lord of Darkness"',
    '> then show :) full-screen',
    '> then hide. // task locked'
  ];

  function johnGroup(armsUp, headClass) {
    var arms = armsUp
      ? '<path d="M165,245 Q105,175 92,108" stroke="#141a21" stroke-width="17" fill="none" stroke-linecap="round"/><path d="M285,245 Q345,180 368,118" stroke="#141a21" stroke-width="17" fill="none" stroke-linecap="round"/><circle cx="90" cy="100" r="11" fill="#c9a06b" stroke="#000" stroke-width="4"/><circle cx="372" cy="110" r="11" fill="#c9a06b" stroke="#000" stroke-width="4"/><path d="M185,270 Q160,302 205,320" stroke="#141a21" stroke-width="15" fill="none" stroke-linecap="round"/>'
      : '<path d="M170,255 Q150,305 212,320" stroke="#141a21" stroke-width="16" fill="none" stroke-linecap="round"/><path d="M285,255 Q300,300 330,318" stroke="#141a21" stroke-width="16" fill="none" stroke-linecap="round"/><circle cx="214" cy="322" r="10" fill="#c9a06b" stroke="#000" stroke-width="4"/><circle cx="332" cy="320" r="10" fill="#c9a06b" stroke="#000" stroke-width="4"/>';
    return '<g>' + arms +
      '<path d="M128,345 L142,232 Q152,202 205,198 L252,202 Q302,212 308,248 L318,345 Z" fill="#141a21" stroke="#000" stroke-width="6"/>' +
      '<rect x="185" y="300" width="80" height="34" rx="6" fill="#0b0f14" stroke="#000" stroke-width="4"/>' +
      '<path d="M212,245 L206,272 M240,245 L246,272" stroke="#39ff88" stroke-width="4" stroke-linecap="round"/>' +
      '<g class="' + headClass + '">' +
      '<circle cx="226" cy="165" r="41" fill="#c9a06b" stroke="#000" stroke-width="5"/>' +
      '<path d="M186,162 Q188,108 228,110 Q270,112 267,158 Q252,130 228,136 Q202,138 186,162 Z" fill="#17100a"/>' +
      '<circle cx="210" cy="168" r="13" fill="rgba(0,255,156,0.30)" stroke="#29d9ff" stroke-width="3"/>' +
      '<circle cx="244" cy="168" r="13" fill="rgba(0,255,156,0.30)" stroke="#29d9ff" stroke-width="3"/>' +
      '<path d="M223,168 L231,168 M197,164 L185,160 M257,164 L269,160" stroke="#29d9ff" stroke-width="3"/>' +
      '<rect x="202" y="161" width="11" height="3" fill="#00ff9c"/><rect x="236" y="173" width="10" height="3" fill="#00ff9c"/>' +
      '<rect x="256" y="188" width="19" height="5" fill="#e8e2d4" transform="rotate(16 256 188)"/>' +
      '<circle cx="276" cy="193" r="3" fill="#ffb020"/>' +
      '<path class="smoke-path" d="M282,180 q12,-22 -4,-40 q-14,-16 -2,-34" stroke="#7dd8ff" stroke-width="3" fill="none" stroke-linecap="round" opacity="0.55"/>' +
      '</g></g>';
  }

  function comicHtml() {
    var labScreens = '';
    for (var li3 = 0; li3 < 12; li3 += 1) {
      labScreens += '<div class="lab-screen"><div class="lab-face"><span class="lab-msg">I Am the Lord of Darkness</span><span class="lab-smiley">:)</span></div></div>';
    }
    var s1 = '<svg viewBox="0 0 800 450" preserveAspectRatio="xMidYMid slice">' +
      '<rect width="800" height="450" fill="#04080a"/><rect y="300" width="800" height="150" fill="#050807"/>' +
      '<rect y="24" width="800" height="9" fill="#0c1512"/><rect y="44" width="800" height="5" fill="#0c1512"/>' +
      '<rect x="556" y="64" width="168" height="118" fill="#0a1410" stroke="#14402c" stroke-width="4"/>' +
      '<text x="576" y="100" fill="#39ff88" font-family="monospace" font-size="17">1985</text>' +
      '<rect x="576" y="116" width="110" height="7" fill="#1d5c3d"/><rect x="576" y="134" width="86" height="7" fill="#1d5c3d"/><rect x="576" y="152" width="98" height="7" fill="#ffb020" opacity="0.8"/>' +
      '<rect x="105" y="318" width="540" height="16" fill="#0d1512" stroke="#000" stroke-width="5"/>' +
      '<rect x="140" y="334" width="14" height="70" fill="#0a0f0d"/><rect x="596" y="334" width="14" height="70" fill="#0a0f0d"/>' +
      '<rect x="435" y="138" width="295" height="238" rx="12" fill="#d8d2c4" stroke="#000" stroke-width="6"/>' +
      '<rect x="462" y="166" width="241" height="152" fill="#03130a" stroke="#000" stroke-width="4"/>' +
      '<text x="478" y="198" fill="#39ff88" font-family="monospace" font-size="13">10 PRINT &quot;HELLO&quot;</text>' +
      '<text x="478" y="222" fill="#39ff88" font-family="monospace" font-size="13" opacity="0.75">20 GOTO 10</text>' +
      '<text x="478" y="246" fill="#39ff88" font-family="monospace" font-size="13" opacity="0.55">RUN</text>' +
      '<rect class="cursor-blink" x="478" y="258" width="9" height="14" fill="#00ff9c"/>' +
      '<path d="M535,376 L645,376 L665,408 L515,408 Z" fill="#b8b1a0" stroke="#000" stroke-width="5"/>' +
      '<rect x="205" y="322" width="185" height="15" rx="4" fill="#cfc8b6" stroke="#000" stroke-width="4"/>' +
      '<rect x="642" y="298" width="27" height="22" fill="#29d9ff" opacity="0.85" stroke="#000" stroke-width="4"/>' +
      johnGroup(false, 'john-head') + '</svg>';
    var s2 = '<svg viewBox="0 0 800 450" preserveAspectRatio="xMidYMid slice">' +
      '<rect width="800" height="450" fill="#04080a"/>' +
      '<path d="M300,420 L500,420 L545,450 L255,450 Z" fill="#0b0f0d"/>' +
      '<rect x="70" y="28" width="660" height="392" rx="16" fill="#d8d2c4" stroke="#000" stroke-width="8"/>' +
      '<rect x="120" y="75" width="560" height="290" fill="#03130a" stroke="#000" stroke-width="5"/>' +
      '<polygon points="150,82 310,82 215,358 140,358" fill="#ffffff" opacity="0.05"/>' +
      '<circle cx="700" cy="120" r="11" fill="#b8b1a0" stroke="#000" stroke-width="4"/>' +
      '<circle cx="700" cy="165" r="11" fill="#b8b1a0" stroke="#000" stroke-width="4"/>' +
      '<rect x="660" y="320" width="46" height="10" fill="#8f8878" stroke="#000" stroke-width="3"/>' +
      '<rect x="300" y="420" width="200" height="16" fill="#b8b1a0" stroke="#000" stroke-width="4"/></svg>';
    var s3 = '<svg viewBox="0 0 800 450" preserveAspectRatio="xMidYMid slice">' +
      '<rect width="800" height="450" fill="#04080a"/><rect y="330" width="800" height="120" fill="#050807"/>' +
      '<rect x="60" y="330" width="680" height="14" fill="#0d1512" stroke="#000" stroke-width="5"/>' +
      '<rect x="85" y="285" width="390" height="95" rx="10" fill="#d8d2c4" stroke="#000" stroke-width="6"/>' +
      '<circle class="comic-led" cx="135" cy="318" r="10" fill="#ff3b5c" stroke="#000" stroke-width="3"/>' +
      '<circle class="comic-led led-b" cx="185" cy="318" r="10" fill="#ffb020" stroke="#000" stroke-width="3"/>' +
      '<circle class="comic-led led-c" cx="235" cy="318" r="10" fill="#39ff88" stroke="#000" stroke-width="3"/>' +
      '<circle class="comic-led led-d" cx="285" cy="318" r="10" fill="#29d9ff" stroke="#000" stroke-width="3"/>' +
      '<text x="105" y="362" fill="#3a352a" font-family="monospace" font-size="16" font-weight="bold">MODEM 14400</text>' +
      '<path d="M475,330 q130,-70 210,-15 q80,50 45,-35" stroke="#000" stroke-width="6" fill="none" stroke-linecap="round"/>' +
      '<rect x="700" y="250" width="52" height="34" rx="6" fill="#d8d2c4" stroke="#000" stroke-width="4"/></svg>';
    var s6 = '<svg viewBox="0 0 800 450" preserveAspectRatio="xMidYMid slice">' +
      '<defs><radialGradient id="lampGlow" cx="50%" cy="50%" r="50%"><stop offset="0%" stop-color="#ffb020" stop-opacity="0.85"/><stop offset="100%" stop-color="#ffb020" stop-opacity="0"/></radialGradient></defs>' +
      '<rect width="800" height="450" fill="#04080a"/><rect y="320" width="800" height="130" fill="#050807"/>' +
      '<circle cx="135" cy="105" r="150" fill="url(#lampGlow)" opacity="0.5"/>' +
      '<polygon points="135,105 40,450 360,450" fill="#ffb020" opacity="0.07"/>' +
      '<rect x="128" y="105" width="12" height="200" fill="#0d1512"/>' +
      '<path d="M92,112 L178,112 L162,78 L108,78 Z" fill="#ffb020" stroke="#000" stroke-width="5"/>' +
      '<rect x="105" y="318" width="560" height="16" fill="#0d1512" stroke="#000" stroke-width="5"/>' +
      '<g transform="translate(170,16) scale(1.08)">' + johnGroup(true, 'john-head john-laugh') + '</g></svg>';
    return [
      '<section class="comic-scene" data-scene="1"><div class="comic-art kb-face">' + s1 + '</div><div class="comic-caption">Подвал 1985 · скука</div></section>',
      '<section class="comic-scene" data-scene="2"><div class="comic-art">' + s2 + '</div><div class="comic-screen-text">' +
        '<div class="comic-line"></div><div class="comic-line"></div><div class="comic-line"></div><div class="comic-line"></div><div class="comic-line"></div></div>' +
        '<div class="comic-caption">Задача в коде</div></section>',
      '<section class="comic-scene" data-scene="3"><div class="comic-art">' + s3 + '</div>' +
        '<div class="comic-terminal"><div class="comic-line comic-mline1"></div><div class="comic-line comic-mline2"></div></div>' +
        '<div class="comic-enter">ENTER ⏎</div>' +
        '<div class="comic-caption">Запуск · dial-up</div></section>',
      '<section class="comic-scene" data-scene="4"><div class="lab-pan kb-pan"><div class="lab-grid">' + labScreens + '</div></div><div class="comic-caption">Университет · 1985</div></section>',
      '<section class="comic-scene" data-scene="5"><div class="comic-bigmonitor"><div class="comic-bigscreen"><div class="comic-bigline">I Am the Lord of Darkness</div><div class="comic-bigsmi">:)</div></div></div><div class="comic-caption">Смайлик на весь экран</div></section>',
      '<section class="comic-scene" data-scene="6"><div class="comic-art">' + s6 + '</div><div class="comic-bubble">Получилось!</div><div class="comic-caption">Получилось!</div></section>',
      '<section class="comic-scene" data-scene="7"><div class="comic-crt-die"></div><div class="comic-final"><div class="comic-final-big">ПРОШЛО 10 ЛЕТ</div><div class="comic-final-small">10 YEARS LATER</div></div></section>'
    ].join('');
  }

  function comicAfter(ms, fn) {
    var id = global.setTimeout(fn, ms);
    LOS.intro._comicTimers.push(id);
    return id;
  }
  function clearComicTimers() {
    LOS.intro._comicTimers.forEach(function (id) { global.clearTimeout(id); });
    LOS.intro._comicTimers = [];
  }
  function comicSetScene(i) {
    var scenes = LOS.intro.comicEl.querySelectorAll('.comic-scene');
    var scene = null;
    for (var k = 0; k < scenes.length; k += 1) {
      scenes[k].classList.toggle('is-active', k === i);
      if (k === i) scene = scenes[k];
    }
    if (!scene) return null;
    var art = scene.querySelector('.comic-art') || scene.querySelector('.lab-pan');
    if (art) {
      art.classList.remove('kb-run');
      try { void art.offsetWidth; } catch (e) { /* stub DOM */ }
      art.classList.add('kb-run');
    }
    return scene;
  }
  function comicSceneActions(i, scene) {
    if (i === 1) {
      var lines = scene.querySelectorAll('.comic-line');
      var li = 0;
      (function nextTaskLine() {
        if (!LOS.intro.comicRunning) return;
        if (li >= lines.length || li >= COMIC_TASK_LINES.length) {
          if (lines[2]) lines[2].classList.add('is-amber');
          return;
        }
        typeText(lines[li], COMIC_TASK_LINES[li], function () {
          li += 1;
          nextTaskLine();
        });
      })();
    } else if (i === 2) {
      if (LOS.audio && LOS.audio.modemHandshake) { try { LOS.audio.modemHandshake(1985); } catch (e) { /* stub audio */ } }
      var m1 = scene.querySelector('.comic-mline1');
      var m2 = scene.querySelector('.comic-mline2');
      if (m1) comicAfter(700, function () { typeText(m1, 'CONNECT 14400/ARQ', null); });
      if (m2) comicAfter(2400, function () { typeText(m2, 'I AM ON THE NETWORK. COMMAND EXECUTED! :)', null); });
    } else if (i === 3) {
      var screens = scene.querySelectorAll('.lab-screen');
      for (var si = 0; si < screens.length; si += 1) {
        (function (scr, delay) {
          comicAfter(400 + delay, function () { scr.classList.add('is-on'); });
        })(screens[si], si * 220);
      }
      var pan = scene.querySelector('.lab-pan');
      if (pan) comicAfter(3400, function () { pan.classList.add('is-smile'); });
    }
  }
  function comicShow(i) {
    if (!LOS.intro.comicRunning) return;
    var scene = comicSetScene(i);
    if (scene) comicSceneActions(i, scene);
    comicAfter(COMIC_SCENE_DUR[i], function () {
      if (i + 1 < COMIC_SCENE_DUR.length) comicShow(i + 1);
      else comicEnd();
    });
  }
  function comicEnd() {
    LOS.intro.comicRunning = false;
    clearComicTimers();
    if (LOS.intro.typeTimer) { clearInterval(LOS.intro.typeTimer); LOS.intro.typeTimer = null; }
    if (LOS.intro.comicEl) {
      LOS.intro.comicEl.hidden = true;
      var scenes = LOS.intro.comicEl.querySelectorAll('.comic-scene');
      for (var k = 0; k < scenes.length; k += 1) scenes[k].classList.remove('is-active');
    }
    var done = LOS.intro._comicDone;
    LOS.intro._comicDone = null;
    if (done) done();
  }
  function runComic(onDone) {
    if (!LOS.intro.comicEl) { if (onDone) onDone(); return; }
    LOS.intro.comicRunning = true;
    LOS.intro._comicDone = onDone || null;
    LOS.intro.comicEl.hidden = false;
    comicShow(0);
  }

  // --- шаговая машина --------------------------------------------------------
  function Machine() {
    this.step = 0;
    this.active = false;
    this.onStepDone = null;
  }

  Machine.prototype.start = function (onDone) {
    this.step = 0;
    this.active = true;
    this.onStepDone = onDone || null;
    runStep(this, 0);
  };

  // Завершить активный шаг (колбэк завершения) — единственный путь перехода
  Machine.prototype.completeStep = function () {
    if (!this.active) return;
    var cb = this.onStepDone;
    this.active = false;
    this.step += 1;
    if (cb) cb();
  };

  Machine.prototype.skipAll = function () {
    if (!this.active) return;
    this.onStepDone = null;
    this.active = false;
  };

  // typewriter: при anims=false — сразу, onDone сразу
  function typeText(el, text, onDone) {
    if (LOS.settings.anims === false) {
      el.textContent = text;
      if (onDone) onDone();
      return;
    }
    var i = 0;
    clearInterval(LOS.intro.typeTimer);
    LOS.intro.typeTimer = global.setInterval(function () {
      i += 1;
      el.textContent = text.substring(0, i);
      if (i % 3 === 0 && LOS.audio && LOS.audio.sfx) {
        LOS.audio.sfx('typing', 0.15);
      }
      if (i >= text.length) {
        clearInterval(LOS.intro.typeTimer);
        LOS.intro.typeTimer = null;
        if (onDone) onDone();
      }
    }, 28);
  }

  // typewriter-накопление: добавляет текст к уже существующему содержимому слоя
  function typeTextAppend(el, text, onDone) {
    if (LOS.settings.anims === false) {
      el.textContent += text;
      if (onDone) onDone();
      return;
    }
    var base = el.textContent;
    var i = 0;
    clearInterval(LOS.intro.typeTimer);
    LOS.intro.typeTimer = global.setInterval(function () {
      i += 1;
      el.textContent = base + text.substring(0, i);
      if (i % 3 === 0 && LOS.audio && LOS.audio.sfx) {
        LOS.audio.sfx('typing', 0.15);
      }
      if (i >= text.length) {
        clearInterval(LOS.intro.typeTimer);
        LOS.intro.typeTimer = null;
        if (onDone) onDone();
      }
    }, 28);
  }

  function runStep(machine, step) {
    var intro = DATA.intro;
    // каждый шаг активируется на входе (после completeStep active=false)
    machine.active = true;

    if (step === 0) {
      // шаг1: титр. Слой титра. Гаснет к шагу2.
      LOS.intro.titleEl.hidden = false;
      LOS.intro.consoleEl.textContent = '';
      LOS.intro.counterEl.hidden = true;
      typeText(LOS.intro.titleEl, intro.title1985, function () {
        if (LOS.audio && LOS.audio.sfx) LOS.audio.sfx('crtOn', 0.4);
        machine.stepTimer = global.setTimeout(function () {
          machine.completeStep();
        }, LOS.settings.anims === false ? 300 : 1600);
      });
    } else if (step === 1) {
      // шаг2: консоль + worm.c. Слой консоли (пустой в начале).
      LOS.intro.titleEl.hidden = true;
      LOS.intro.titleEl.textContent = '';
      LOS.intro.consoleEl.textContent = '';
      LOS.intro.counterEl.hidden = true;
      typeText(LOS.intro.consoleEl, intro.wormCode.join('\n'), function () {
        if (LOS.audio && LOS.audio.sfx) LOS.audio.sfx('click', 0.3);
        machine.stepTimer = global.setTimeout(function () {
          machine.completeStep();
        }, LOS.settings.anims === false ? 300 : 1200);
      });
    } else if (step === 2) {
      // шаг3: run worm.exe + AT-последовательность. Тот же слой, ДОБАВЛЯЕТ строки.
      LOS.intro.titleEl.hidden = true;
      LOS.intro.counterEl.hidden = true;
      // трек 01 → 02: crossfade на шаге 3
      if (LOS.audio) LOS.audio.setTrack('dialup_seance');
      // настоящий 1985 dial-up handshake в такт AT-строкам (v1.1.7);
      // при «Анимации: ВЫКЛ» шаги мгновенны — играем короткий профиль на CONNECT ниже.
      if (LOS.settings.anims !== false && LOS.audio && LOS.audio.modemHandshake) {
        LOS.audio.modemHandshake(1985);
      }
      LOS.intro.consoleEl.textContent += '\n' + intro.runLine;
      // последовательная цепочка: каждая AT-строка после предыдущей (без параллельных таймеров)
      var seq = intro.atSequence;
      var idx = 0;
      (function nextLine() {
        if (idx >= seq.length) {
          machine.stepTimer = global.setTimeout(function () {
            machine.completeStep();
          }, LOS.settings.anims === false ? 200 : 600);
          return;
        }
        var a = seq[idx];
        idx += 1;
        if (LOS.settings.anims === false) {
          LOS.intro.consoleEl.textContent += '\n' + a.text;
          // шаги мгновенны: короткий модем-1985 на CONNECT вместо длинного handshake
          if (/CONNECT/.test(a.text) && LOS.audio && LOS.audio.modem) LOS.audio.modem('1985');
          nextLine();
          return;
        }
        machine.stepTimer = global.setTimeout(function () {
          LOS.intro.consoleEl.textContent += '\n' + a.text;
          nextLine();
        }, a.at * 1000);
      })();
    } else if (step === 3) {
      // шаг4: «Я В СЕТИ…» печатается В консоли ПОСЛЕ строки CONNECT.
      LOS.intro.titleEl.hidden = true;
      LOS.intro.counterEl.hidden = true;
      typeTextAppend(LOS.intro.consoleEl, '\n' + intro.wormResponse, function () {
        if (LOS.audio && LOS.audio.sfx) LOS.audio.sfx('success', 0.5);
        machine.stepTimer = global.setTimeout(function () {
          machine.completeStep();
        }, LOS.settings.anims === false ? 400 : 2200);
      });
    } else if (step === 4) {
      // шаг5: CRT-выключение — очищает слой консоли (очистка при входе в шаг).
      LOS.intro.overlay.classList.add('is-off');
      LOS.intro.consoleEl.textContent = '';
      LOS.intro.titleEl.hidden = true;
      LOS.intro.counterEl.hidden = true;
      if (LOS.audio && LOS.audio.sfx) LOS.audio.sfx('crtOff', 0.4);
      machine.stepTimer = global.setTimeout(function () {
        LOS.intro.overlay.classList.remove('is-off');
        machine.completeStep();
      }, LOS.settings.anims === false ? 300 : 900);
    } else if (step === 5) {
      // шаг6: счётчик лет на чистом экране.
      LOS.intro.titleEl.hidden = true;
      LOS.intro.consoleEl.textContent = '';
      LOS.intro.counterEl.hidden = false;
      if (LOS.audio && LOS.audio.sfx) LOS.audio.sfx('title', 0.6);
      if (LOS.settings.anims === false) {
        LOS.intro.counterEl.textContent = String(intro.yearsTo);
        machine.stepTimer = global.setTimeout(function () {
          LOS.intro.counterEl.textContent = intro.yearsText;
          machine.stepTimer = global.setTimeout(function () {
            machine.completeStep();
          }, 700);
        }, 400);
        return;
      }
      var year = intro.yearsFrom;
      var target = intro.yearsTo;
      var glitch = 0;
      LOS.intro.counterEl.textContent = String(year);
      machine.stepTimer = global.setInterval(function () {
        glitch += 1;
        year += 1;
        if (year % 3 === 0 && glitch % 2 === 1) {
          LOS.intro.counterEl.textContent = String(year - 1);
        } else {
          LOS.intro.counterEl.textContent = String(year);
        }
        if (year >= target) {
          clearInterval(machine.stepTimer);
          machine.stepTimer = null;
          LOS.intro.counterEl.textContent = intro.yearsText;
          machine.stepTimer = global.setTimeout(function () {
            machine.completeStep();
          }, 1000);
        }
      }, 180);
    } else if (step === 6) {
      // шаг7: код Князя уже напечатан выше — теперь он просыпается, дальше сразу игра
      LOS.intro.titleEl.hidden = true;
      LOS.intro.counterEl.hidden = true;
      LOS.intro.consoleEl.textContent = '';
      typeText(LOS.intro.consoleEl, intro.wakeLine, function () {
        if (LOS.audio && LOS.audio.sfx) LOS.audio.sfx('title', 0.6);
        machine.stepTimer = global.setTimeout(function () {
          machine.completeStep();
        }, LOS.settings.anims === false ? 300 : 1800);
      });
    } else {
      // все шаги завершены
      LOS.intro.finish();
      return;
    }
  }

  LOS.intro.start = function (onDone) {
    if (!LOS.intro.overlay) return;
    LOS.intro.running = true;
    LOS.intro.step = 0;
    LOS.intro.onDone = onDone || null;
    LOS.intro.consoleEl.textContent = '';
    LOS.intro.titleEl.hidden = true;
    LOS.intro.counterEl.hidden = true;
    LOS.intro.overlay.classList.add('is-on');
    LOS.intro.overlay.classList.remove('is-off');
    if (LOS.audio && LOS.audio.resume) LOS.audio.resume();
    // шаг 1: трек 01 «Подвал 1985» (step3 → crossfade в 02 dialup_seance)
    if (LOS.audio) LOS.audio.setTrack('basement_1985');
    if (LOS.audio && LOS.audio.startMusic) LOS.audio.startMusic();
    var beginConsole = function () {
      if (!LOS.intro.machine) LOS.intro.machine = new Machine();
      LOS.intro.machine.start(function () {
        // машинный колбэк: следующий шаг
        if (LOS.intro.machine.step <= 6) {
          runStep(LOS.intro.machine, LOS.intro.machine.step);
        } else {
          LOS.intro.finish();
        }
      });
    };
    // v1.1.10.15: сначала комикс «1985» (7 сцен), потом консоль Князя; при «Анимации: ВЫКЛ» — сразу консоль
    if (LOS.settings.anims === false || !LOS.intro.comicEl) beginConsole();
    else runComic(beginConsole);
  };

  LOS.intro.finish = function () {
    clearComicTimers();
    LOS.intro.comicRunning = false;
    LOS.intro._comicDone = null;
    if (LOS.intro.comicEl) {
      LOS.intro.comicEl.hidden = true;
      var cScenes = LOS.intro.comicEl.querySelectorAll('.comic-scene');
      for (var ci = 0; ci < cScenes.length; ci += 1) cScenes[ci].classList.remove('is-active');
    }
    if (LOS.audio && LOS.audio.stopHandshake) { try { LOS.audio.stopHandshake(); } catch (e) { /* игнор */ } }
    if (LOS.intro.typeTimer) {
      clearInterval(LOS.intro.typeTimer);
      LOS.intro.typeTimer = null;
    }
    if (LOS.intro.machine && LOS.intro.machine.stepTimer) {
      clearTimeout(LOS.intro.machine.stepTimer);
      clearInterval(LOS.intro.machine.stepTimer);
      LOS.intro.machine.stepTimer = null;
    }
    LOS.intro.machine = null;
    LOS.intro.running = false;
    LOS.intro.overlay.classList.remove('is-on', 'is-off');
    // очистка слоёв
    LOS.intro.titleEl.hidden = true;
    LOS.intro.counterEl.hidden = true;
    LOS.intro.consoleEl.textContent = '';
    var done = LOS.intro.onDone;
    LOS.intro.onDone = null;
    if (done) done();
  };

  LOS.intro.skip = function () {
    if (!LOS.intro.running) return;
    if (LOS.intro.machine) LOS.intro.machine.skipAll();
    LOS.intro.finish(); // onDone сразу переводит в игру
  };

  // Совместимость со старым вызовом: сразу выполняем переход, без плашки.
  LOS.intro.showBriefing = function (onEnter) {
    if (onEnter) onEnter();
  };

  LOS.intro.destroy = function () {
    clearComicTimers();
    LOS.intro.comicRunning = false;
    LOS.intro._comicDone = null;
    if (LOS.audio && LOS.audio.stopHandshake) { try { LOS.audio.stopHandshake(); } catch (e) { /* игнор */ } }
    if (LOS.intro.typeTimer) {
      clearInterval(LOS.intro.typeTimer);
      LOS.intro.typeTimer = null;
    }
    if (LOS.intro.machine && LOS.intro.machine.stepTimer) {
      clearTimeout(LOS.intro.machine.stepTimer);
      clearInterval(LOS.intro.machine.stepTimer);
      LOS.intro.machine.stepTimer = null;
    }
    LOS.intro._cleanups.forEach(function (fn) { try { fn(); } catch (e) { /* игнор */ } });
    LOS.intro._cleanups = [];
    LOS.intro.running = false;
    LOS.intro.machine = null;
  };
})(window);
