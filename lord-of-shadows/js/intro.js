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


  // --- комикс «1985» (v1.1.10.15; живописные панели v1.1.10.16): 7 сцен, ограниченная анимация ---
  var COMIC_SCENE_DUR = [5000, 5400, 5400, 6200, 4200, 5200, 4200];
  var COMIC_TASK_LINES = [
    '> hack the institute network',
    '> print on EVERY university monitor:',
    '"I Am the Lord of Darkness"',
    '> then show :) full-screen',
    '> then hide. // task locked'
  ];

  var COMIC_SRC = [
    'assets/comic/scene1.jpg', 'assets/comic/scene2.jpg', 'assets/comic/scene3.jpg',
    'assets/comic/scene4.jpg', 'assets/comic/scene5.jpg', 'assets/comic/scene6.jpg',
    'assets/comic/scene7.jpg'
  ];
  function comicImg(n) {
    return '<img class="comic-img" src="' + COMIC_SRC[n - 1] + '" alt="">';
  }

  function comicHtml() {
    var floodPos = [
      [3, 30], [13, 38], [4, 50], [14, 57], [5, 67], [15, 71],
      [84, 30], [74, 38], [85, 50], [75, 57], [84, 67], [74, 71]
    ];
    var floodChips = '';
    for (var fi = 0; fi < floodPos.length; fi += 1) {
      floodChips += '<div class="flood-chip" style="left:' + floodPos[fi][0] + '%;top:' + floodPos[fi][1] + '%">' +
        '<span class="flood-msg">I Am the Lord of Darkness</span><span class="flood-smi">:)</span></div>';
    }
    return [
      '<section class="comic-scene" data-scene="1"><div class="comic-art kb-face">' + comicImg(1) + '</div><div class="comic-caption">Подвал 1985 · скука</div></section>',
      '<section class="comic-scene" data-scene="2"><div class="comic-art">' + comicImg(2) + '</div><div class="comic-screen-text">' +
        '<div class="comic-line"></div><div class="comic-line"></div><div class="comic-line"></div><div class="comic-line"></div><div class="comic-line"></div></div>' +
        '<div class="comic-caption">Задача в коде</div></section>',
      '<section class="comic-scene" data-scene="3"><div class="comic-art">' + comicImg(3) + '</div>' +
        '<div class="comic-terminal"><div class="comic-line comic-mline1"></div><div class="comic-line comic-mline2"></div></div>' +
        '<div class="comic-enter">ENTER ⏎</div>' +
        '<div class="comic-caption">Запуск · dial-up</div></section>',
      '<section class="comic-scene" data-scene="4"><div class="lab-pan kb-pan">' + comicImg(4) + '<div class="lab-flood">' + floodChips + '</div></div><div class="comic-caption">Университет · 1985</div></section>',
      '<section class="comic-scene" data-scene="5"><div class="comic-art">' + comicImg(5) + '</div><div class="comic-bigline-wrap"><div class="comic-bigline">I Am the Lord of Darkness</div></div><div class="comic-caption">Смайлик на весь экран</div></section>',
      '<section class="comic-scene" data-scene="6"><div class="comic-art">' + comicImg(6) + '</div><div class="comic-bubble">Получилось!</div><div class="comic-caption">Получилось!</div></section>',
      '<section class="comic-scene" data-scene="7"><div class="comic-art">' + comicImg(7) + '</div><div class="comic-final"><div class="comic-final-big">ПРОШЛО 10 ЛЕТ</div><div class="comic-final-small">10 YEARS LATER</div></div></section>'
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
      if (k === i) { scene = scenes[k]; scenes[k].classList.add('is-shown'); }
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
      if (LOS.audio && LOS.audio.modemHandshake) { try { LOS.audio.modemHandshake(1985, 5.4); } catch (e) { /* stub audio */ } }
      var m1 = scene.querySelector('.comic-mline1');
      var m2 = scene.querySelector('.comic-mline2');
      if (m1) comicAfter(700, function () { typeText(m1, 'CONNECT 14400/ARQ', null); });
      if (m2) comicAfter(2400, function () { typeText(m2, 'I AM ON THE NETWORK. COMMAND EXECUTED! :)', null); });
    } else if (i === 3) {
      var chips = scene.querySelectorAll('.flood-chip');
      for (var si = 0; si < chips.length; si += 1) {
        (function (chip, delay) {
          comicAfter(400 + delay, function () { chip.classList.add('is-on'); });
        })(chips[si], si * 220);
      }
      var flood = scene.querySelector('.lab-flood');
      if (flood) comicAfter(3400, function () { flood.classList.add('is-smile'); });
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
      for (var k = 0; k < scenes.length; k += 1) { scenes[k].classList.remove('is-active'); scenes[k].classList.remove('is-shown'); }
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
  function typeText(el, text, onDone, chunk) {
    if (LOS.settings.anims === false) {
      el.textContent = text;
      if (onDone) onDone();
      return;
    }
    var stepN = chunk || 1;
    var i = 0;
    clearInterval(LOS.intro.typeTimer);
    LOS.intro.typeTimer = global.setInterval(function () {
      i += stepN;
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
      }, 4);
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
      // шаг7: ядро (kernel) отдаёт команду пробуждения — Князь отвечает сам, дальше сразу игра
      LOS.intro.titleEl.hidden = true;
      LOS.intro.counterEl.hidden = true;
      LOS.intro.consoleEl.textContent = '';
      typeText(LOS.intro.consoleEl, intro.wakeCmd, function () {
        if (LOS.audio && LOS.audio.sfx) LOS.audio.sfx('click', 0.3);
        machine.stepTimer = global.setTimeout(function () {
          typeTextAppend(LOS.intro.consoleEl, '\n' + intro.princeWake, function () {
            if (LOS.audio && LOS.audio.sfx) LOS.audio.sfx('title', 0.6);
            machine.stepTimer = global.setTimeout(function () {
              machine.completeStep();
            }, LOS.settings.anims === false ? 300 : 1800);
          });
        }, LOS.settings.anims === false ? 200 : 1100);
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
      for (var ci = 0; ci < cScenes.length; ci += 1) { cScenes[ci].classList.remove('is-active'); cScenes[ci].classList.remove('is-shown'); }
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
