/*
 * intro.js — вступительный ролик «Пробуждение» на движке LOS3D (не видео-файл).
 * Сценарий из gamedata.js: CRT-включение → типайтер worm.c → AT-последовательность
 * dial-up (синхронно со звуком модема) → «Я В СЕТИ. КОМАНДА ВЫПОЛНЕНА! :)» →
 * CRT-выключение → счётчик лет 1995→2005 → игра.
 * «Пропустить ⏭» и Esc работают с любого шага → брифинг → игра.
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
    responseEl: null,
    typeTimer: null,
    stepTimer: null,
    skipBtn: null,
    onDone: null,
    _cleanups: []
  };

  function $(id) { return global.document.getElementById(id); }

  LOS.intro.mount = function (root) {
    var doc = global.document;
    var overlay = doc.createElement('div');
    overlay.id = 'intro-overlay';
    overlay.className = 'intro-overlay';
    overlay.innerHTML = [
      '<div class="intro-crt"></div>',
      '<div class="intro-console" id="intro-console"></div>',
      '<div class="intro-title" id="intro-title" hidden></div>',
      '<div class="intro-response" id="intro-response" hidden></div>',
      '<div class="intro-counter" id="intro-counter" hidden></div>',
      '<div class="intro-skip"><button type="button" id="intro-skip">' + DATA.ui.intro.skip + '</button></div>'
    ].join('');
    root.appendChild(overlay);
    LOS.intro.overlay = overlay;
    LOS.intro.consoleEl = overlay.querySelector('#intro-console');
    LOS.intro.titleEl = overlay.querySelector('#intro-title');
    LOS.intro.responseEl = overlay.querySelector('#intro-response');
    LOS.intro.counterEl = overlay.querySelector('#intro-counter');
    LOS.intro.skipBtn = overlay.querySelector('#intro-skip');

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

  LOS.intro.start = function (onDone) {
    if (!LOS.intro.overlay) return;
    LOS.intro.running = true;
    LOS.intro.step = 0;
    LOS.intro.onDone = onDone || null;
    LOS.intro.consoleEl.textContent = '';
    LOS.intro.titleEl.hidden = true;
    LOS.intro.responseEl.hidden = true;
    LOS.intro.counterEl.hidden = true;
    LOS.intro.overlay.classList.add('is-on');
    if (LOS.audio && LOS.audio.resume) LOS.audio.resume();
    runStep();
  };

  function setText(el, text) {
    if (LOS.settings.anims === false) {
      el.textContent = text;
      return;
    }
    // typewriter
    var i = 0;
    var full = text;
    clearInterval(LOS.intro.typeTimer);
    LOS.intro.typeTimer = global.setInterval(function () {
      i += 1;
      el.textContent = full.substring(0, i);
      if (i >= full.length) {
        clearInterval(LOS.intro.typeTimer);
        LOS.intro.typeTimer = null;
      } else if (i % 3 === 0 && LOS.audio && LOS.audio.sfx) {
        LOS.audio.sfx('typing', 0.15);
      }
    }, 28);
  }

  function runStep() {
    var intro = DATA.intro;
    var step = LOS.intro.step;
    clearTimeout(LOS.intro.stepTimer);
    if (step === 0) {
      // CRT-включение + титр
      LOS.intro.titleEl.hidden = false;
      setText(LOS.intro.titleEl, intro.title1995);
      if (LOS.audio && LOS.audio.sfx) LOS.audio.sfx('crtOn', 0.4);
      LOS.intro.stepTimer = global.setTimeout(function () {
        LOS.intro.step = 1;
        runStep();
      }, LOS.settings.anims === false ? 500 : 2200);
    } else if (step === 1) {
      // worm.c
      var code = intro.wormCode.join('\n');
      setText(LOS.intro.consoleEl, code);
      if (LOS.audio && LOS.audio.sfx) LOS.audio.sfx('click', 0.3);
      LOS.intro.stepTimer = global.setTimeout(function () {
        LOS.intro.step = 2;
        runStep();
      }, LOS.settings.anims === false ? 400 : 4500);
    } else if (step === 2) {
      // run worm.exe + AT-последовательность
      LOS.intro.consoleEl.textContent = intro.runLine;
      if (LOS.settings.anims === false) {
        LOS.intro.consoleEl.textContent += '\n' + intro.atSequence.map(function (a) { return a.text; }).join('\n');
        if (LOS.audio && LOS.audio.dialup) LOS.audio.dialup();
        LOS.intro.stepTimer = global.setTimeout(function () {
          LOS.intro.step = 3;
          runStep();
        }, 2000);
      } else {
        var idx = 0;
        var runLines = intro.atSequence;
        var total = runLines[runLines.length - 1].at + 1.5;
        LOS.intro.consoleEl.textContent = intro.runLine;
        if (LOS.audio && LOS.audio.dialup) LOS.audio.dialup();
        runLines.forEach(function (a) {
          global.setTimeout(function () {
            LOS.intro.consoleEl.textContent += '\n' + a.text;
            if (LOS.audio && LOS.audio.sfx && a.sound) LOS.audio.sfx(a.sound, 0.5);
          }, a.at * 1000);
        });
        LOS.intro.stepTimer = global.setTimeout(function () {
          LOS.intro.step = 3;
          runStep();
        }, total * 1000);
      }
    } else if (step === 3) {
      // ответ червя
      LOS.intro.responseEl.hidden = false;
      setText(LOS.intro.responseEl, intro.wormResponse);
      if (LOS.audio && LOS.audio.sfx) LOS.audio.sfx('success', 0.5);
      LOS.intro.stepTimer = global.setTimeout(function () {
        LOS.intro.step = 4;
        runStep();
      }, LOS.settings.anims === false ? 600 : 2600);
    } else if (step === 4) {
      // CRT-выключение
      LOS.intro.overlay.classList.add('is-off');
      if (LOS.audio && LOS.audio.sfx) LOS.audio.sfx('crtOff', 0.4);
      LOS.intro.stepTimer = global.setTimeout(function () {
        LOS.intro.overlay.classList.remove('is-off');
        LOS.intro.step = 5;
        runStep();
      }, LOS.settings.anims === false ? 300 : 900);
    } else if (step === 5) {
      // счётчик лет
      LOS.intro.counterEl.hidden = false;
      if (LOS.settings.anims === false) {
        LOS.intro.counterEl.textContent = String(intro.yearsTo);
        LOS.intro.stepTimer = global.setTimeout(function () {
          LOS.intro.counterEl.textContent = intro.yearsText;
          if (LOS.audio && LOS.audio.sfx) LOS.audio.sfx('title', 0.6);
          LOS.intro.stepTimer = global.setTimeout(function () {
            LOS.intro.finish();
          }, 900);
        }, 600);
        return;
      }
      var year = intro.yearsFrom;
      var target = intro.yearsTo;
      var glitch = 0;
      LOS.intro.counterEl.textContent = String(year);
      if (LOS.audio && LOS.audio.sfx) LOS.audio.sfx('title', 0.6);
      LOS.intro.stepTimer = global.setInterval(function () {
        glitch += 1;
        year += 1;
        if (year % 3 === 0) {
          LOS.intro.counterEl.textContent = String(year - (glitch % 2 ? 1 : 0));
        } else {
          LOS.intro.counterEl.textContent = String(year);
        }
        if (year >= target) {
          clearInterval(LOS.intro.stepTimer);
          LOS.intro.stepTimer = null;
          LOS.intro.counterEl.textContent = intro.yearsText;
          LOS.intro.stepTimer = global.setTimeout(function () {
            LOS.intro.finish();
          }, 1200);
        }
      }, 180);
    }
  }

  LOS.intro.finish = function () {
    clearTimeout(LOS.intro.stepTimer);
    clearInterval(LOS.intro.stepTimer);
    LOS.intro.stepTimer = null;
    clearInterval(LOS.intro.typeTimer);
    LOS.intro.typeTimer = null;
    LOS.intro.running = false;
    LOS.intro.overlay.classList.remove('is-on', 'is-off');
    var done = LOS.intro.onDone;
    LOS.intro.onDone = null;
    if (done) done();
  };

  LOS.intro.skip = function () {
    if (!LOS.intro.running) return;
    LOS.intro.finish();
    // брифинг → игра
    showBriefing();
  };

  LOS.intro.showBriefing = function (onEnter) {
    if (!LOS.intro.overlay) return;
    var overlay = LOS.intro.overlay;
    overlay.classList.add('is-on');
    overlay.classList.add('is-briefing');
    overlay.innerHTML = [
      '<div class="briefing-card">',
      '  <div class="briefing-card__title">' + DATA.ui.menu.title + '</div>',
      '  <div class="briefing-card__text">' + DATA.intro.briefing.text + '</div>',
      '  <button type="button" id="briefing-enter">' + DATA.ui.intro.briefingEnter + '</button>',
      '</div>'
    ].join('');
    var btn = overlay.querySelector('#briefing-enter');
    btn.addEventListener('click', function () {
      overlay.classList.remove('is-on', 'is-briefing');
      overlay.innerHTML = '';
      if (onEnter) onEnter();
    });
  };

  LOS.intro.destroy = function () {
    clearTimeout(LOS.intro.stepTimer);
    clearInterval(LOS.intro.stepTimer);
    clearInterval(LOS.intro.typeTimer);
    LOS.intro._cleanups.forEach(function (fn) { try { fn(); } catch (e) { /* игнор */ } });
    LOS.intro._cleanups = [];
    LOS.intro.running = false;
  };
})(window);
