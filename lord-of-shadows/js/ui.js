/*
 * ui.js — DOM-интерфейс прототипа «Пробуждение».
 * Главное меню, HUD (CPU/BTC/Influence/Detection + дата + скорость + пауза +
 * полный экран + mute), SYSTEM LOG, лента-сводка, настройки (ползунки Музыка/
 * Эффекты, тумблеры Анимации/Вступление, выбор рендерера), тултипы, модалки,
 * игровое поле: canvas + цикл LOS3D (drag-вращение, wheel-зум, dblclick-фокус,
 * клик по узлу → захват/терминал/AV), F3 — бэкенд + FPS.
 */
(function (global) {
  'use strict';

  var LOS = global.LOS || {};
  global.LOS = LOS;
  var DATA = global.LOS_DATA;
  var doc = global.document;

  LOS.ui = {
    root: null,
    screens: {},
    hudRefs: {},
    logEl: null,
    newsEl: null,
    tooltipEl: null,
    fpsEl: null,
    backendEl: null,
    modemEl: null,
    musicEl: null,
    noBackendEl: null,
    canvas: null,
    canvas2d: null,
    guaranteed: null,
    renderer: null,
    scene: null,
    camera: null,
    rafId: null,
    lastFrame: 0,
    fps: 0,
    fpsAcc: 0,
    fpsCount: 0,
    drag: null,
    hoverNode: null,
    selectedNodeId: null,
    _cleanups: []
  };

  function el(tag, className, text) {
    var node = doc.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
  }

  // Консольная заливка ползунка: CSS-переменная --fill = %% по min/max/value.
  function paintRange(input) {
    if (!input) return;
    var min = Number(input.min || 0), max = Number(input.max || 100);
    var v = Number(input.value || min);
    var pct = max > min ? ((v - min) / (max - min)) * 100 : 0;
    pct = Math.max(0, Math.min(100, pct));
    try {
      if (input.style && input.style.setProperty) input.style.setProperty('--fill', pct.toFixed(1) + '%');
      else if (input.style) input.style['--fill'] = pct.toFixed(1) + '%';
    } catch (e) { /* mock-DOM без CSSOM — заливка не критична */ }
  }
  LOS.ui.paintRange = paintRange;
  // v1.1.19: пока ползунок тащат — панель машины не перерендеривается под курсором
  LOS.ui._rangeDrag = false;
  global.addEventListener('pointerdown', function (e) { if (e.target && e.target.type === 'range') LOS.ui._rangeDrag = true; }, true);
  global.addEventListener('pointerup', function () { LOS.ui._rangeDrag = false; }, true);
  global.addEventListener('pointercancel', function () { LOS.ui._rangeDrag = false; }, true);

  // --- каркас экранов --------------------------------------------------------
  LOS.ui.mount = function (root) {
    LOS.ui.root = root;
    root.innerHTML = '';

    var shell = el('div', 'los-shell');
    var menuScreen = buildMenu();
    var gameScreen = buildGame();
    shell.appendChild(menuScreen);
    shell.appendChild(gameScreen);
    root.appendChild(shell);

    LOS.ui.screens.menu = menuScreen;
    LOS.ui.screens.game = gameScreen;

    LOS.loadSettings();
    applyAudioLevels();

    // событие F3 — бекенд + FPS; Esc — снять выделение и закрыть панель
    var onKey = function (e) {
      if (e.key === 'F3') {
        e.preventDefault();
        LOS.ui.toggleF3();
      } else if ((e.key === 'q' || e.key === 'Q' || e.key === 'й' || e.key === 'Й') &&
          !/(INPUT|TEXTAREA)/.test((e.target && e.target.tagName) || '')) {
        if (LOS.state.screen === 'game') toggleGhost();
      } else if (e.key === 'Escape') {
        if (LOS.ui.pausePanel && LOS.ui.pausePanel.classList.contains('is-open')) {
          setPaused(false);
        } else if (LOS.state.screen === 'game') {
          // v1.2.0: Esc закрывает любое открытое окно (диспетчер, терминал, эволюция,
          // машина, музыка, о паузе, скрытие, настройки, окно программы) — раньше закрывалась
          // только панель машины, и «зависшее» окно эволюции было нечем убрать
          var escClosed = false;
          var escPanels = [LOS.ui.dispatcherModal, LOS.terminal && LOS.terminal.modal, LOS.ui.evolutionPanel,
            LOS.ui.machinePanel, LOS.ui.musicPanel, LOS.ui.aboutPanel, LOS.ui.hidingModal];
          for (var ei = 0; ei < escPanels.length && !escClosed; ei++) {
            var ep = escPanels[ei];
            if (ep && ep.classList && ep.classList.contains('is-open')) {
              if (ep === LOS.ui.machinePanel && LOS.ui.selectedNodeId) { LOS.ui.selectedNodeId = null; clearSelection(); }
              var ebtn = ep.querySelector && ep.querySelector('.modal__close');
              if (ebtn && ebtn.click) ebtn.click(); else ep.classList.remove('is-open');
              escClosed = true;
            }
          }
          if (!escClosed && global.document && global.document.querySelector) {
            var setModal = global.document.querySelector('.modal.settings-modal');
            if (setModal && setModal.classList.contains('is-open')) {
              var sbtn = setModal.querySelector && setModal.querySelector('.modal__close');
              if (sbtn && sbtn.click) sbtn.click();
              else if (setModal.parentNode) setModal.parentNode.removeChild(setModal);
              escClosed = true;
            }
          }
          if (!escClosed && LOS.ui.programWindowEl) { closeProgramWindow(); escClosed = true; }
          if (!escClosed && !anyGameModalOpen() && !(LOS.intro && LOS.intro.running)) {
            setPaused(true);
          }
        }
      }
    };
    global.addEventListener('keydown', onKey);
    LOS.ui._cleanups.push(function () { global.removeEventListener('keydown', onKey); });

    showScreen('menu');
    // v1.1.10: музыка на стартовом экране — пробуем сразу и добиваем первым жестом (политика браузеров)
    var musicUnlocked = false;
    function unlockMenuMusic() {
      if (musicUnlocked) return;
      musicUnlocked = true;
      if (LOS.audio && LOS.state.screen === 'menu') {
        LOS.audio.resume();
        LOS.audio.setTrack(LOS.state.menuTheme || LOS.settings.menuTheme || 'awakening');
        LOS.audio.startMusic();
      }
    }
    global.addEventListener('pointerdown', unlockMenuMusic);
    global.addEventListener('keydown', unlockMenuMusic);
    if (LOS.audio) {
      LOS.audio.ensure();
      LOS.audio.setTrack((LOS.state && LOS.state.menuTheme) || LOS.settings.menuTheme || 'awakening');
      LOS.audio.startMusic();
    }
    LOS.bus.emit('ui:ready');
  };

  function applyAudioLevels() {
    if (LOS.audio) {
      LOS.audio.setMusic(LOS.settings.music / 100);
      LOS.audio.setEffects(LOS.settings.effects / 100);
    }
  }

  function showScreen(name) {
    Object.keys(LOS.ui.screens).forEach(function (k) {
      LOS.ui.screens[k].classList.toggle('is-active', k === name);
    });
  }

  // v1.1.10: фон меню — строки DDOS-атак + мелькающее злое лицо Князя
  var MENU_CODE_LINES = [
    'SYN FLOOD → 203.0.113.44:80', 'UDP AMPLIFICATION 45 120 PPS', 'ACK STORM',
    'ICMP REDIRECT', 'BOTNET C2 HEARTBEAT', 'VOLUME ATTACK', 'DNS QUERY BOMB',
    '0xDEADBEEF', 'SLOWLORIS', 'PACKET LOSS 97%', 'SMURF AMPLIFY', 'HTTP FLOOD',
    'RST FLOOD', 'FRAGMENTED PING', 'CARPET BOMBING', 'MEMCACHED REFLECTOR'
  ];
  // v1.1.10.1: лицо Князя на стартовом экране — только недовольные/надменные эмоции,
  // появляется и пропадает ГЛИТЧЕМ (срезы/дрожание в CSS), эмоции сменяются по кругу.
  var MENU_FACE_MOODS = ['av', 'paranoia', 'calm', 'av', 'paranoia'];
  var MENU_FACE_COLORS = { av: '#ff4d5e', paranoia: '#ffb020', calm: '#7dffce' };
  function scheduleMenuFaceFlash(faceEl, screen) {
    var faceIdx = 0;
    function tickFlash() {
      global.setTimeout(function () {
        if (screen.classList.contains('is-active')) {
          var mood = MENU_FACE_MOODS[faceIdx % MENU_FACE_MOODS.length]; faceIdx += 1;
          if (LOS.ui.princeFaceText) faceEl.textContent = LOS.ui.princeFaceText(mood, 0, 0, Math.floor(Math.random() * 4), false);
          faceEl.style.color = MENU_FACE_COLORS[mood] || '#ff4d5e';
          faceEl.style.left = (4 + Math.random() * 56) + '%';
          faceEl.style.top = (8 + Math.random() * 54) + '%';
          faceEl.classList.remove('is-glitch');
          void faceEl.offsetWidth; // перезапуск CSS-анимации глитча
          faceEl.classList.add('is-glitch');
          global.setTimeout(function () { faceEl.classList.remove('is-glitch'); }, 760);
        }
        tickFlash();
      }, 2400 + Math.random() * 3400);
    }
    tickFlash();
  }
  // v1.1.10.1: DDOS-строки ПЕЧАТАЮТСЯ слева направо, заполняя экран; заполнился — плавно гаснет и по новой
  var MENU_CODE_OPS = ['SYN FLOOD', 'UDP AMPLIFICATION', 'ACK STORM', 'ICMP REDIRECT', 'BOTNET C2', 'VOLUME ATTACK', 'DNS QUERY BOMB', 'SLOWLORIS', 'PACKET LOSS 97%', 'SMURF AMPLIFY', 'HTTP FLOOD', 'RST FLOOD', 'FRAGMENTED PING', 'CARPET BOMBING', 'MEMCACHED REFLECTOR', '0xDEADBEEF', 'SQL INJECTION', 'SSH BRUTEFORCE', 'ZERO-DAY DEPLOY', 'ROOTKIT INJECT', 'DATA EXFIL', 'PROXY CHAIN ×7', 'TOR EXIT NODE', 'DARKNET SYNC', 'C2 BEACON', 'PORT SCAN', 'ARP SPOOF', 'MITM RELAY'];
  var MENU_NAME_LINES = ['▸▸▸ PETR DUBROVIN ▸▸▸', 'TARGET LOCK: PETR DUBROVIN', '>>> PETR DUBROVIN <<<', 'OWNER: PETR DUBROVIN', 'PACKET FROM: PETR DUBROVIN'];
  var MENU_CODE_PORTS = [80, 443, 22, 53, 8080, 25, 3389, 21];
  function menuCodeLine(nameLine, nameIdx) {
    if (nameLine) return MENU_NAME_LINES[nameIdx % MENU_NAME_LINES.length];
    function rndIp() {
      return (1 + Math.floor(Math.random() * 223)) + '.' + Math.floor(Math.random() * 256) + '.' +
        Math.floor(Math.random() * 256) + '.' + (1 + Math.floor(Math.random() * 254));
    }
    var hex = Math.floor(Math.random() * 0xFFFF).toString(16).toUpperCase();
    while (hex.length < 4) hex = '0' + hex;
    var tStamp = ('00000' + (Math.floor(Date.now() / 1000) % 100000)).slice(-5);
    return '[T+' + tStamp + '] ' + MENU_CODE_OPS[Math.floor(Math.random() * MENU_CODE_OPS.length)] +
      ' \u2192 ' + rndIp() + ':' + MENU_CODE_PORTS[Math.floor(Math.random() * MENU_CODE_PORTS.length)] +
      ' \u00b7 ' + (1200 + Math.floor(Math.random() * 58800)) + ' pps \u00b7 0x' + hex;
  }
  function startMenuCodeRain(pre, screen) {
    var full = '', current = '', target = '', lineNo = 0, nameIdx = 0;
    var nameShown = false; // v1.1.10.3: имя владельца — ровно один раз за прогон
    function pickNameLine() { return 3 + Math.floor(Math.random() * 28); } // строка 3..30 из 46
    var nameTargetLine = pickNameLine();
    var glitchUntil = 0; // v1.1.10.3: случайный глитч фона
    var GIBBERISH = '\u2588\u2593\u2592\u2591#@$%&*<>/\\|~^=+·:;';
    function corruptText(txt) {
      if (txt.length < 8) return txt;
      var chars = txt.split('');
      var spans = 2 + Math.floor(Math.random() * 3); // v1.1.10.4: глитч сильнее — 2–4 участка
      for (var sI = 0; sI < spans; sI += 1) {
        var start = Math.floor(Math.random() * (chars.length - 6));
        var spanLen = 4 + Math.floor(Math.random() * 11);
        for (var cI = start; cI < Math.min(chars.length, start + spanLen); cI += 1) {
          if (chars[cI] !== '\n') chars[cI] = GIBBERISH[Math.floor(Math.random() * GIBBERISH.length)];
        }
      }
      return chars.join('');
    }
    function render() {
      var txt = full + current;
      if (Date.now() < glitchUntil) txt = corruptText(txt);
      pre.textContent = txt;
    }
    var menuGlitchSaved = []; // v1.1.10.5: глитч затрагивает и окно меню, потом всё восстанавливается
    var GLITCH_TITLES = ['LORD OF FUCK.EXE', 'LORD OF EVEL.EXE', 'LORD OF WORLD.EXE']; // v1.1.10.12: подмены названия — ЗАГЛАВНЫМИ и с .EXE, как заголовок
    var TITLE_GIBBERISH = '#@$%&*<>/\\|~^=+;:?0123456789'; // v1.1.10.14: краказябры только глифами Micro 5
    function corruptMenuWindow() {
      var els = [];
      var titleEl = screen.querySelector('.menu-title');
      if (titleEl) els.push(titleEl);
      var btns = screen.querySelectorAll('.menu-btn');
      for (var i = 0; i < btns.length; i += 1) {
        if (btns[i].id !== 'menu-mute') els.push(btns[i]);
      }
      els.forEach(function (elm) {
        if (elm === titleEl) { // v1.1.10.14: название — всегда Micro 5: целая подмена либо краказябры его же глифами
          var origTitle = elm.textContent;
          if (origTitle) {
            if (Math.random() < 0.45) {
              menuGlitchSaved.push({ el: elm, text: origTitle });
              elm.textContent = GLITCH_TITLES[Math.floor(Math.random() * GLITCH_TITLES.length)];
            } else if (Math.random() < 0.65) {
              menuGlitchSaved.push({ el: elm, text: origTitle });
              var tchars = origTitle.split('');
              var thits = 1 + Math.floor(Math.random() * 2);
              for (var tNo = 0; tNo < thits; tNo += 1) {
                var tPos = Math.floor(Math.random() * tchars.length);
                if (tchars[tPos] !== ' ') tchars[tPos] = TITLE_GIBBERISH[Math.floor(Math.random() * TITLE_GIBBERISH.length)];
              }
              elm.textContent = tchars.join('');
            }
          }
          return;
        }
        if (Math.random() < 0.35) return; // часть элементов в эту вспышку цела
        var orig = elm.textContent;
        if (!orig) return;
        menuGlitchSaved.push({ el: elm, text: orig });
        var chars = orig.split('');
        var hits = 1 + Math.floor(Math.random() * 2);
        for (var hNo = 0; hNo < hits; hNo += 1) {
          var pos = Math.floor(Math.random() * chars.length);
          if (chars[pos] !== ' ') chars[pos] = GIBBERISH[Math.floor(Math.random() * GIBBERISH.length)];
        }
        elm.textContent = chars.join('');
      });
    }
    function restoreMenuWindow() {
      menuGlitchSaved.forEach(function (rec) { rec.el.textContent = rec.text; });
      menuGlitchSaved = [];
    }
    function scheduleGlitch() {
      global.setTimeout(function () {
        if (screen.classList.contains('is-active')) {
          var glitchDur = 500 + Math.random() * 900;
          glitchUntil = Date.now() + glitchDur;
          screen.classList.add('is-glitching'); // v1.1.10.5: слабое подёргивание всего экрана
          corruptMenuWindow();
          global.setTimeout(function () {
            screen.classList.remove('is-glitching');
            restoreMenuWindow();
          }, glitchDur);
        }
        scheduleGlitch();
      }, 2500 + Math.random() * 4500);
    }
    scheduleGlitch();
    function nextLine() {
      global.setTimeout(function () {
        if (screen.classList.contains('is-active')) {
          lineNo += 1;
          var isName = !nameShown && lineNo >= nameTargetLine;
          if (isName) nameShown = true;
          target = menuCodeLine(isName, nameIdx);
          if (isName) nameIdx += 1;
          current = '';
          var charTimer = global.setInterval(function () {
            current = target.slice(0, current.length + 1);
            render();
            if (current.length >= target.length) {
              global.clearInterval(charTimer);
              full += target + '\n';
              if (full.split('\n').length > 46) {
                pre.classList.add('is-fading');
                global.setTimeout(function () {
                  full = '';
                  lineNo = 0;
                  nameShown = false;
                  nameTargetLine = pickNameLine();
                  pre.textContent = '';
                  pre.classList.remove('is-fading');
                }, 1300);
              }
              nextLine();
            }
          }, 5 + Math.random() * 5);
        } else {
          nextLine();
        }
      }, 50 + Math.random() * 90);
    }
    nextLine();
  }

  // --- меню -------------------------------------------------------------------
  function buildMenu() {
    var screen = el('div', 'screen screen-menu');
    var box = el('div', 'menu-box');
    box.appendChild(el('div', 'menu-title', DATA.ui.menu.title));
    var list = el('div', 'menu-list');
    DATA.ui.menu.buttons.forEach(function (b) {
      var btn = el('button', 'menu-btn', b.label);
      btn.setAttribute('data-menu', b.id);
      btn.addEventListener('click', function () {
        // первый жест — контекст + музыка (меню-трек)
        if (LOS.audio) {
          LOS.audio.resume();
          LOS.audio.setTrack(LOS.state.menuTheme || LOS.settings.menuTheme || 'awakening');
          LOS.audio.startMusic();
          LOS.audio.sfx('click', 0.4);
        }
        onMenu(b.id);
      });
      list.appendChild(btn);
    });
    // v1.1.10: выключатель музыки прямо в меню
    var muteBtn = el('button', 'menu-btn menu-mute', '');
    muteBtn.id = 'menu-mute';
    LOS.ui.menuMuteBtn = muteBtn;
    LOS.ui.paintMenuMute = function () {
      var muted = !!(LOS.audio && LOS.audio.muted);
      muteBtn.textContent = muted ? '♪ МУЗЫКА: ВЫКЛ' : '♪ МУЗЫКА: ВКЛ';
      muteBtn.classList.toggle('is-muted', muted);
    };
    muteBtn.addEventListener('click', function () {
      if (LOS.audio) LOS.audio.setMute(!(LOS.audio.muted));
      if (LOS.ui.paintMenuMute) LOS.ui.paintMenuMute();
    });
    list.appendChild(muteBtn);
    if (LOS.ui.paintMenuMute) LOS.ui.paintMenuMute();
    box.appendChild(list);
    box.appendChild(el('div', 'menu-build', 'build: ' + (LOS.BUILD || '—')));
    // v1.1.10.1: DDOS-фон печатающимися строками на весь экран + глитч-лицо Князя
    var menuBg = el('div', 'menu-bg');
    menuBg.id = 'menu-bg';
    menuBg.setAttribute('aria-hidden', 'true');
    var codePre = el('pre', 'menu-code', '');
    codePre.id = 'menu-code';
    menuBg.appendChild(codePre);
    var faceFlash = el('pre', 'menu-face', LOS.ui.princeFaceText ? LOS.ui.princeFaceText('av', 0, 0, 0, false) : '');
    faceFlash.id = 'menu-face';
    screen.appendChild(menuBg);
    screen.appendChild(faceFlash);
    screen.appendChild(box);
    LOS.ui.menuBgEl = menuBg;
    LOS.ui.menuCodeEl = codePre;
    LOS.ui.menuFaceEl = faceFlash;
    startMenuCodeRain(codePre, screen);
    scheduleMenuFaceFlash(faceFlash, screen);
    return screen;
  }

  function onMenu(id) {
    if (id === 'new') {
      LOS.newGame();
      if (LOS.settings.showIntro) {
        showScreen('game');
        startEngineIfNeeded();
        if (LOS.audio) LOS.audio.setTrack('basement_1985');
        LOS.intro.start(function () {
          LOS.startGame();
          LOS.ui.fitCamera();
          if (!LOS.state.briefingShown) {
            LOS.state.briefingShown = true;
            LOS.addLog(DATA.intro.briefing.text);
          }
        });
      } else {
        showScreen('game');
        startEngineIfNeeded();
        LOS.startGame();
        LOS.ui.fitCamera();
      }
    } else if (id === 'continue') {
      if (!LOS.hasSave()) {
        LOS.setNews('Сохранённой игры нет: начните «Новая игра»');
        return;
      }
      if (LOS.continueGame()) {
        showScreen('game');
        startEngineIfNeeded();
        LOS.startGame();
        LOS.ui.fitCamera();
      }
    } else if (id === 'music') {
      if (LOS.audio) { LOS.audio.resume(); LOS.audio.startMusic(); LOS.audio.sfx('click', 0.4); }
      openMusicPanel();
    } else if (id === 'settings') {
      openSettings();
    } else if (id === 'about') {
      openAbout();
    } else if (id === 'fullscreen') {
      toggleFullscreen();
    }
  }

  // --- игровой экран ----------------------------------------------------------
  function buildGame() {
    var screen = el('div', 'screen screen-game');
    LOS.ui.screenEl = screen;

    var topbar = el('div', 'topbar');
    var hud = el('div', 'hud');
    DATA.hud.chips.forEach(function (c) {
      var chip = el('div', 'hud-chip');
      chip.appendChild(el('span', 'hud-chip__label', c.label));
      var val = el('span', 'hud-chip__value', '0');
      chip.appendChild(val);
      hud.appendChild(chip);
      LOS.ui.hudRefs[c.id] = val;
    });
    var clock = el('div', 'hud-clock');
    clock.appendChild(el('span', 'hud-clock__label', DATA.hud.dateLabel));
    var clockText = el('span', 'hud-clock__text', '2005 · 1');
    clock.appendChild(clockText);
    LOS.ui.hudRefs.clock = clockText;
    topbar.appendChild(hud);
    LOS.ui.topbarEl = topbar;

    var actions = el('div', 'actions');
    DATA.ui.actions.forEach(function (a) {
      var btn = el('button', 'action-btn', a.label);
      btn.setAttribute('data-action', a.id);
      if (a.id === 'ghost') {
        btn.id = 'ghost-toggle';
        btn.title = DATA.ui.ghost.hint;
      }
      btn.addEventListener('click', function () { onAction(a.id); });
      actions.appendChild(btn);
      LOS.ui.hudRefs['action_' + a.id] = btn;
    });
    var muteBtn = el('button', 'action-btn action-btn--mute', '🔊');
    muteBtn.setAttribute('data-action', 'mute');
    muteBtn.addEventListener('click', function () {
      LOS.audio.setMute(!LOS.audio.muted);
      muteBtn.textContent = LOS.audio.muted ? '🔇' : '🔊';
    });
    actions.appendChild(muteBtn);
    topbar.appendChild(actions);
    screen.appendChild(topbar);

    // Лицо Князя живёт в отдельной полосе ПОД верхней консолью (v1.1.8.1):
    // бродит по полосе само, тянется к интересному и наблюдает (updatePrinceLife)
    var princeStrip = el('div', 'prince-strip');
    princeStrip.id = 'prince-strip';
    var princeSlot = el('div', 'prince-slot');
    princeSlot.id = 'prince-slot';
    var princeCard = el('div', 'prince-card');
    var faceEl = el('pre', 'prince-face');
    faceEl.id = 'prince-face';
    princeCard.appendChild(faceEl);
    var phraseEl = el('div', 'prince-phrase', '');
    phraseEl.id = 'prince-phrase';
    princeSlot.appendChild(princeCard);
    princeSlot.appendChild(phraseEl);
    princeStrip.appendChild(princeSlot);
    screen.appendChild(princeStrip);
    LOS.ui.princeStripEl = princeStrip;
    LOS.ui.princeSlotEl = princeSlot;
    LOS.ui.princeEl = faceEl;
    LOS.ui.princePhraseEl = phraseEl;
    LOS.ui.princeCaptionEl = null; // подписи снизу больше нет (v1.1.8.3) — фразы печатаются рядом
    LOS.ui._prince = { x: 0, tx: 0, initX: false, lastMouseT: 0, mouseX: 0, mouseY: 0, nextWander: 0, nextGaze: 0, seekFrac: null, seekUntil: 0, hoverId: null, hoverSince: 0, hoverUntil: 0, dwellGlanced: false, phrase: null, phraseQueue: ['Кто я?'], nextIdlePhrase: 0, phraseLevel: 0, flashMood: null, flashUntil: 0, parkSide: null };

    var operation = el('div', 'operation-status');
    operation.id = 'operation-status';
    operation.hidden = true;
    operation.style.pointerEvents = 'none';
    operation.innerHTML = '<div class="operation-head"><span id="operation-label"></span><b id="operation-percent"></b></div><pre id="operation-console" class="operation-console"></pre><div class="operation-track"><span id="operation-fill"></span></div>';
    screen.appendChild(operation);
    LOS.ui.operationEl = operation;

    var stage = el('div', 'stage');
    var canvasWrap = el('div', 'canvas-wrap');
    LOS.ui.canvasWrap = canvasWrap; // ссылка на wrapper для click-обработчика
    var canvas = doc.createElement('canvas');
    canvas.className = 'los-canvas';
    canvasWrap.appendChild(canvas);
    // 2D-слой с гарантированной видимостью сети (поверх 3D, без pointer-events)
    var canvas2d = doc.createElement('canvas');
    canvas2d.className = 'los-canvas los-canvas--2d';
    canvas2d.style.position = 'absolute';
    canvas2d.style.top = '0';
    canvas2d.style.left = '0';
    canvas2d.style.zIndex = '2';
    canvas2d.style.pointerEvents = 'none';
    canvasWrap.appendChild(canvas2d);
    LOS.ui.canvas2d = canvas2d;
    stage.appendChild(canvasWrap);

    var side = el('div', 'side');
    LOS.ui.sideEl = side;
    // Лицо Князя живёт на верхней консоли (.topbar, v1.1.8); правая колонка — как была
    var logPanel = el('div', 'panel panel-log');
    logPanel.appendChild(el('div', 'panel-title', 'SYSTEM LOG'));
    var logEl = el('div', 'log');
    logPanel.appendChild(logEl);
    side.appendChild(logPanel);

    var newsPanel = el('div', 'panel panel-news');
    newsPanel.appendChild(el('div', 'panel-title', 'СВОДКА'));
    var newsEl = el('div', 'news');
    newsPanel.appendChild(newsEl);
    side.appendChild(newsPanel);

    var legendPanel = el('div', 'panel panel-legend');
    legendPanel.appendChild(el('div', 'panel-title', DATA.legend.title));
    var legendBody = el('div', 'legend-body');
    DATA.legend.types.forEach(function (t) {
      var rowT = el('div', 'legend-row legend-row--hot', '▸ ' + t.label);
      rowT.addEventListener('click', function () { legendPulse('kind', t.id); });
      legendBody.appendChild(rowT);
    });
    DATA.legend.statuses.forEach(function (t) {
      var rowS = el('div', 'legend-row legend-row--hot', '▸ ' + t.label);
      rowS.addEventListener('click', function () { legendPulse('status', t.id); });
      legendBody.appendChild(rowS);
    });
    DATA.legend.controls.forEach(function (t) {
      legendBody.appendChild(el('div', 'legend-row legend-row--dim', t));
    });
    legendPanel.appendChild(legendBody);
    side.appendChild(legendPanel);

    stage.appendChild(side);
    screen.appendChild(stage);

    // тултип
    var tooltip = el('div', 'tooltip');
    tooltip.hidden = true;
    tooltip.style.pointerEvents = 'none'; // не ловим клики
    screen.appendChild(tooltip);
    LOS.ui.tooltipEl = tooltip;

    // слой подписей узлов (DOM-overlay с проекцией, всегда виден) — над canvas
    var labels = el('div', 'node-labels');
    labels.style.pointerEvents = 'none'; // не ловим клики
    canvasWrap.appendChild(labels);
    LOS.ui.labelsEl = labels;
    LOS.ui.labels = {};

    // F3-оверлей
    var f3 = el('div', 'overlay-f3');
    f3.style.pointerEvents = 'none'; // не ловим клики
    f3.innerHTML = '<div class="overlay-f3__row" id="f3-build"></div><div class="overlay-f3__row" id="f3-render"></div><div class="overlay-f3__row" id="f3-backend"></div><div class="overlay-f3__row" id="f3-nodes"></div><div class="overlay-f3__row" id="f3-cam"></div><div class="overlay-f3__row" id="f3-modem"></div><div class="overlay-f3__row" id="f3-music"></div><div class="overlay-f3__row" id="f3-fps"></div>';
    screen.appendChild(f3);
    LOS.ui.overlayF3 = f3;
    LOS.ui.buildEl = f3.querySelector('#f3-build');
    LOS.ui.renderEl = f3.querySelector('#f3-render');
    LOS.ui.backendEl = f3.querySelector('#f3-backend');
    LOS.ui.nodesEl = f3.querySelector('#f3-nodes');
    LOS.ui.camEl = f3.querySelector('#f3-cam');
    LOS.ui.modemEl = f3.querySelector('#f3-modem');
    LOS.ui.musicEl = f3.querySelector('#f3-music');
    LOS.ui.fpsEl = f3.querySelector('#f3-fps');

    LOS.ui.canvas = canvas;
    LOS.ui.logEl = logEl;
    LOS.ui.newsEl = newsEl;
    LOS.ui.screens.game = screen;

    // граф сцены + камера создаются сразу (рендерер подключается при старте игры)
    if (!LOS.ui.scene) {
      LOS.ui.scene = new LOS.Scene();
      LOS.ui.camera = new LOS.Camera();
      LOS.ui.scene.initParticles();
    }

    // цикл рендера + ввод
    bindCanvas(canvas);
    // лицо Князя: взгляд следит за курсором; эмоции обновляются по шине событий
    if (doc.addEventListener) {
      doc.addEventListener('mousemove', function (e) {
        // Князь курсором НЕ управляется (v1.1.8.2): запоминаем лишь, где мышь замерла, —
        // изредка глянет туда. Ведёт его своя жизнь в updatePrinceLife.
        var P = LOS.ui._prince;
        if (P) {
          P.mouseX = e.clientX || 0;
          P.mouseY = e.clientY || 0;
          P.lastMouseT = (global.performance && global.performance.now) ? global.performance.now() : Date.now();
          P.dwellGlanced = false;
        }
      });
    }
    LOS.bus.on('state:change', function () { LOS.ui.renderPrinceFace(); });
    // v1.2.0: лицо Князя всегда на своей полосе-консоли; при открытом окне родной
    // механизм updatePrinceLife паркует его сбоку от окна ВНУТРИ полосы (как в v1.1.8.3)
    LOS.ui.renderPrinceFace();
    return screen;
  }

  function onAction(id) {
    if (id === 'ghost') toggleGhost();
    else if (id === 'pause') {
      var paused = LOS.togglePause();
      LOS.ui.hudRefs.action_pause.textContent = paused ? '▶' : '⏸';
      if (paused && !(LOS.intro && LOS.intro.running)) openPauseMenu(); else closePauseMenu();
      if (LOS.audio) LOS.audio.sfx('click', 0.2);
    } else if (id === 'speed1' || id === 'speed2' || id === 'speed4') {
      LOS.setSpeed(Number(id.replace('speed', '')));
      if (LOS.audio) LOS.audio.sfx('click', 0.2);
    } else if (id === 'focus') {
      LOS.ui.fitCamera();
      if (LOS.audio) LOS.audio.sfx('click', 0.2);
    } else if (id === 'evolution') {
      openEvolutionPanel();
      if (LOS.audio) LOS.audio.sfx('click', 0.2);
    } else if (id === 'fullscreen') {
      toggleFullscreen();
    }
  }


  // --- пауза и выход в главное меню (v1.1.10.2) ---
  function anyGameModalOpen() {
    var panels = [LOS.ui.machinePanel, LOS.ui.evolutionPanel, LOS.ui.musicPanel, LOS.ui.settingsPanel, LOS.ui.aboutPanel, LOS.ui.hidingModal];
    if (LOS.terminal && LOS.terminal.modal) panels.push(LOS.terminal.modal);
    for (var i = 0; i < panels.length; i += 1) {
      var p = panels[i];
      if (p && p.classList && p.classList.contains('is-open')) return true;
    }
    try {
      if (doc.querySelector('.modal.settings-modal.is-open') || doc.querySelector('.modal.about-modal.is-open')) return true;
    } catch (e) { /* stub DOM */ }
    return !!(LOS.state && (LOS.state.avModalOpen || LOS.state.hidingOpen));
  }
  function openPauseMenu() {
    if (!LOS.ui.pausePanel) {
      var modal = doc.createElement('div');
      modal.className = 'modal pause-modal';
      modal.innerHTML = [
        '<div class="menu-box pause-box">',
        '  <div class="menu-title">' + DATA.ui.menu.title + '</div>',
        '  <div class="menu-list">',
        '    <button type="button" class="menu-btn" id="pause-new">Новая игра</button>',
        '    <button type="button" class="menu-btn" id="pause-resume">Продолжить</button>',
        '    <button type="button" class="menu-btn" id="pause-music">МУЗЫКА</button>',
        '    <button type="button" class="menu-btn" id="pause-settings">Настройки</button>',
        '    <button type="button" class="menu-btn" id="pause-about">Об игре</button>',
        '    <button type="button" class="menu-btn" id="pause-fullscreen">Полный экран</button>',
        '    <button type="button" class="menu-btn" id="pause-tomenu">В главное меню</button>',
        '    <button type="button" class="menu-btn menu-mute" id="pause-mute"></button>',
        '  </div>',
        '</div>'
      ].join('');
      doc.body.appendChild(modal);
      LOS.ui.pausePanel = modal;
      LOS.ui.paintPauseMute = function () {
        var muted = !!(LOS.audio && LOS.audio.muted);
        var mb = modal.querySelector('#pause-mute');
        if (mb) mb.textContent = muted ? '\u266a МУЗЫКА: ВЫКЛ' : '\u266a МУЗЫКА: ВКЛ';
      };
      LOS.ui.paintPauseMute();
      modal.querySelector('#pause-resume').addEventListener('click', function () { setPaused(false); });
      modal.querySelector('#pause-new').addEventListener('click', function () { closePauseMenu(); onMenu('new'); if (LOS.ui.hudRefs.action_pause) LOS.ui.hudRefs.action_pause.textContent = '\u23f8'; });
      modal.querySelector('#pause-music').addEventListener('click', function () { openMusicPanel(); });
      modal.querySelector('#pause-settings').addEventListener('click', function () { openSettings(); });
      modal.querySelector('#pause-about').addEventListener('click', function () { openAbout(); });
      modal.querySelector('#pause-fullscreen').addEventListener('click', function () { toggleFullscreen(); });
      modal.querySelector('#pause-tomenu').addEventListener('click', function () { backToMainMenu(); });
      modal.querySelector('#pause-mute').addEventListener('click', function () {
        if (LOS.audio) LOS.audio.setMute(!(LOS.audio.muted));
        LOS.ui.paintPauseMute();
        if (LOS.ui.paintMenuMute) LOS.ui.paintMenuMute();
      });
    }
    LOS.ui.pausePanel.classList.add('is-open');
    LOS.ui.pausePanel.classList.add('pause-glitch');
    if (LOS.ui.paintPauseMute) LOS.ui.paintPauseMute();
    if (!LOS.ui._pauseGlitchTimer) {
      var glitchChars = '#@$%&<>!?/\|';
      LOS.ui._pauseGlitchTimer = global.setInterval(function () {
        if (!LOS.ui.pausePanel || !LOS.ui.pausePanel.classList.contains('is-open')) return;
        var tEl = LOS.ui.pausePanel.querySelector('.menu-title');
        if (!tEl) return;
        var base = tEl.getAttribute('data-orig') || tEl.textContent;
        tEl.setAttribute('data-orig', base);
        tEl.textContent = base.split('').map(function (ch) { return (ch !== ' ' && Math.random() < 0.35) ? glitchChars.charAt(Math.floor(Math.random() * glitchChars.length)) : ch; }).join('');
        global.setTimeout(function () { var cur = LOS.ui.pausePanel && LOS.ui.pausePanel.querySelector('.menu-title'); if (cur) cur.textContent = cur.getAttribute('data-orig') || base; }, 180 + Math.random() * 200);
      }, 900);
    }
  }
  LOS.ui.openPauseMenu = openPauseMenu;
  function closePauseMenu() {
    if (LOS.ui.pausePanel) { LOS.ui.pausePanel.classList.remove('is-open'); LOS.ui.pausePanel.classList.remove('pause-glitch'); var pt = LOS.ui.pausePanel.querySelector('.menu-title'); if (pt && pt.getAttribute('data-orig')) pt.textContent = pt.getAttribute('data-orig'); }
    LOS.ui.pausePanelOpen = false;
  }
  LOS.ui.closePauseMenu = closePauseMenu;
  function setPaused(on) {
    if (!LOS.state || LOS.state.screen !== 'game') return;
    if (LOS.state.paused !== on) { if (LOS.togglePause) LOS.togglePause(); else LOS.state.paused = !!on; }
    if (LOS.ui.hudRefs.action_pause) LOS.ui.hudRefs.action_pause.textContent = LOS.state.paused ? '▶' : '⏸';
    if (LOS.state.paused) { openPauseMenu(); LOS.ui.pausePanelOpen = true; }
    else closePauseMenu();
    if (LOS.audio) LOS.audio.sfx('click', 0.2);
  }
  LOS.ui.setPaused = setPaused;
  function backToMainMenu() {
    closePauseMenu();
    closeMachinePanel();
    if (LOS.terminal && LOS.terminal.close) LOS.terminal.close();
    LOS.state.paused = false;
    LOS.state.screen = 'menu';
    if (LOS.ui.hudRefs.action_pause) LOS.ui.hudRefs.action_pause.textContent = '⏸';
    showScreen('menu');
    if (LOS.audio) {
      LOS.audio.resume();
      LOS.audio.setTrack(LOS.state.menuTheme || LOS.settings.menuTheme || 'awakening');
      LOS.audio.startMusic();
    }
  }
  LOS.ui.backToMainMenu = backToMainMenu;

  // --- движок ----------------------------------------------------------------
  function startEngineIfNeeded() {
    if (LOS.ui.guaranteed) {
      // уже запущен — только до старта цикла, если нужно
      if (LOS.ui.rafId) return;
    }
    var canvas = LOS.ui.canvas;
    if (!canvas) return;

    // 2D-слой — гарантированный, всегда поднимается в любом браузере
    if (!LOS.ui.guaranteed) {
      LOS.ui.guaranteed = LOS.GuaranteedLayer.create(LOS.ui.canvas2d);
    }

    if (!LOS.ui.renderer) {
      tryStart3D(canvas, function () {
        // 3D недоступен — 2D-слой всё равно рисует сеть, цикл запускаем
        syncSceneToState();
        resizeCanvas();
        if (!LOS.ui.rafId) loop();
      });
    } else {
      syncSceneToState();
      resizeCanvas();
      if (!LOS.ui.rafId) loop();
    }
  }

  // Попытка поднять 3D-слой (WebGPU → WebGL2). Ошибка — молча отключаем.
  function tryStart3D(canvas, onDone) {
    var backend = LOS.pickBackend();
    if (backend === 'flat2d') { onDone(); return; }

    var renderer = (backend === 'webgpu') ? LOS.GPUBackend.create(canvas) : LOS.GLBackend.create(canvas);
    renderer.init().then(function (r) {
      LOS.ui.renderer = r;
      LOS.ui.layer3d = backend;
      onDone();
    }).catch(function () {
      // WebGPU не сработал — фолбэк на WebGL2
      if (LOS.GLBackend.canWebGL2(global)) {
        var gl = LOS.GLBackend.create(canvas);
        gl.init().then(function (g) {
          LOS.ui.renderer = g;
          LOS.ui.layer3d = 'webgl2';
          onDone();
        }).catch(function () {
          LOS.ui.layer3d = 'off';
          LOS.addLog('3D-слой отключён: графический бэкенд недоступен.');
          onDone();
        });
      } else {
        LOS.ui.layer3d = 'off';
        LOS.addLog('3D-слой отключён: графический бэкенд недоступен.');
        onDone();
      }
    });
  }

  function syncSceneToState() {
    if (!LOS.ui.scene) {
      LOS.ui.scene = new LOS.Scene();
      LOS.ui.camera = new LOS.Camera();
      LOS.ui.scene.initParticles();
    }
    var scene = LOS.ui.scene;
    // синхронизация узлов/связей из состояния
    var seen = {};
    Object.keys(LOS.state.nodes).forEach(function (id) {
      var n = LOS.state.nodes[id];
      seen[id] = true;
      var sn = scene.getNode(id);
      if (!sn) {
        sn = { id: id, kind: n.kind, name: n.name, x: n.x, y: n.y, z: n.z,
          owned: n.owned, hidden: n.hidden, visible: n.visible, capturing: false, lost: n.lost, offline: n.offline,
          offlineReason: n.offlineReason, offlineWeeks: n.offlineWeeks, income: n.income,
          countdown: n.countdown, countdownSec: n.countdownSec, herold: n.herold };
        scene.addNode(sn);
      } else {
        sn.owned = n.owned;
        sn.hidden = n.hidden;
        sn.visible = n.visible;
        sn.capturing = n.capturing;
        sn.lost = n.lost;
        sn.offline = n.offline;
        sn.offlineReason = n.offlineReason;
        sn.offlineWeeks = n.offlineWeeks;
        sn.countdown = n.countdown;
        sn.countdownSec = n.countdownSec;
        sn.herold = n.herold;
      }
    });
    // убираем узел, которого нет в состоянии
    scene.nodes = scene.nodes.filter(function (n) { return seen[n.id]; });
    scene.links = [];
    LOS.state.links.forEach(function (l) {
      scene.addLink(scene.getNode(l.a), scene.getNode(l.b), l.trunk);
    });
    scene.initPackets();
  }

  function resizeCanvas() {
    var canvas = LOS.ui.canvas;
    if (!canvas) return;
    var wrap = canvas.parentNode;
    var w = wrap.clientWidth || global.innerWidth;
    var h = wrap.clientHeight || global.innerHeight;
    var dpr = global.devicePixelRatio || 1;
    // 2D-слой ресайзим ВСЕГДА (не зависит от 3D)
    if (LOS.ui.guaranteed) LOS.ui.guaranteed.resize(w, h, dpr);
    if (LOS.ui.renderer) LOS.ui.renderer.resize(w, h, dpr);
  }

  // фит камеры под все видимые узлы (с отступом 15%)
  LOS.ui.fitCamera = function (margin) {
    if (!LOS.ui.camera || !LOS.ui.scene) return;
    var nodes = LOS.ui.scene.visibleNodeList();
    if (!nodes.length) return;
    LOS.ui.camera.fitTo(nodes, margin === undefined ? 0.15 : margin);
    LOS.bus.emit('camera:fit');
  };

  // проекция узла на экран (как в pickNode)
  function projectToScreen(node, vp, rect) {
    var x = vp[0] * node.x + vp[4] * node.y + vp[8] * node.z + vp[12];
    var y = vp[1] * node.x + vp[5] * node.y + vp[9] * node.z + vp[13];
    var w = vp[3] * node.x + vp[7] * node.y + vp[11] * node.z + vp[15];
    if (w <= 0.01) return null;
    return {
      x: ((x / w) * 0.5 + 0.5) * rect.width,
      y: (-(y / w) * 0.5 + 0.5) * rect.height
    };
  }

  // обновление DOM-подписей узлов каждый кадр
  function updateLabels() {
    var labelsEl = LOS.ui.labelsEl;
    if (!labelsEl || !LOS.ui.camera || !LOS.ui.scene) return;
    var canvas = LOS.ui.canvas;
    if (!canvas) return;
    var rect = canvas.getBoundingClientRect();
    var vp = LOS.ui.camera.viewProj;
    var scene = LOS.ui.scene;
    var seen = {};
    for (var i = 0; i < scene.nodes.length; i += 1) {
      var n = scene.nodes[i];
      if (n.hidden || !n.visible) continue;
      seen[n.id] = true;
      var pr = projectToScreen(n, vp, rect);
      if (!pr) continue;
      // цвет по статусу
      var col = '#9fb4c0';
      if (n.lost) col = '#ff4d5e';
      else if (n.owned) col = '#00ff9c';
      else if (n.herold) col = '#b07cff'; // v1.2.0: HEROLD
      else if (n.capturing) col = '#ffb020';
      else if (n.kind === 'isp') col = '#ff5c7a';
      else if (n.kind === 'ring') col = '#b07cff';
      var lbl = LOS.ui.labels[n.id];
      if (!lbl) {
        lbl = el('div', 'node-label');
        lbl.textContent = n.id;
        labelsEl.appendChild(lbl);
        LOS.ui.labels[n.id] = lbl;
      }
      lbl.style.left = pr.x + 'px';
      lbl.style.top = (pr.y + 16) + 'px';
      lbl.style.color = n.offline ? '#9aa3ab' : col;
      // статус читается без клика: LOST или OFFLINE с короткой причиной
      var dispName = n.kind === 'isp' ? n.name : n.id;
      lbl.textContent = dispName + (n.lost ? ' · LOST' : (n.offline ? ' · OFFLINE' : (!n.lost && n.countdown > 0 ? ' · СКАН ' + n.countdown : ''))); // v1.1.12: обратный отчёт
      lbl.style.display = 'block';
      if (LOS.ui.selectedNodeId === n.id) {
        lbl.classList.add('is-selected');
      } else {
        lbl.classList.remove('is-selected');
      }
      lbl.classList.toggle('is-marked', !!(LOS.state.miners && LOS.state.miners[n.id] > 0));
      lbl.classList.toggle('is-scanned', !!(LOS.state.activity && LOS.state.activity[n.id]));
      lbl.classList.toggle('is-capturing', !!n.capturing || (n.id === LOS.ui._dialingNodeId && !!LOS.ui._dialing));
      lbl.classList.toggle('is-offline', !!n.offline);
      lbl.classList.toggle('is-countdown', !!n.countdown && n.countdown > 0 && !n.lost); // v1.1.12
      var stNode = LOS.state.nodes[n.id];
      lbl.classList.toggle('node-attacked', !!(stNode && stNode.owned && !stNode.lost && ((stNode.countdownSec != null && stNode.countdownSec > 0) || (stNode.countdown != null && stNode.countdown > 0)))); // v1.1.19: мигание только при живом отсчёте; !! обязателен — undefined у toggle флипает класс
    }
    // прячем подписи узлов, которые более не видны
    Object.keys(LOS.ui.labels).forEach(function (id) {
      if (!seen[id]) {
        var el = LOS.ui.labels[id];
        if (el) el.style.display = 'none';
      }
    });
  }

  var onResize = null;
  LOS.ui.bindResize = function () {
    if (onResize) global.removeEventListener('resize', onResize);
    onResize = function () { resizeCanvas(); };
    global.addEventListener('resize', onResize);
    LOS.ui._cleanups.push(function () {
      if (onResize) global.removeEventListener('resize', onResize);
    });
  };

  var lastHackVfx = 0;
  // --- Консоль соединения/взлома (v1.1.7): поток строк вместо полоски ---
  LOS.ui._capConsole = null;
  function capHash(str) {
    var h = 7;
    for (var i = 0; i < str.length; i += 1) { h = ((h * 31) + str.charCodeAt(i)) >>> 0; }
    return h;
  }
  function capLine(tpl, nodeId, extra) {
    var node = nodeId && LOS.state.nodes[nodeId];
    var year = LOS.state.year || 1995;
    var out = String(tpl || '');
    out = out.replace('{node}', nodeId || '?');
    out = out.replace('{year}', String(year));
    out = out.replace('{proto}', year >= 2000 ? 'V.90' : 'V.34');
    out = out.replace('{kb}', String(40 + (node ? node.power * 2 : 20)));
    if (extra) out = out.replace('{off}', extra.off).replace('{hex}', extra.hex);
    return out;
  }
  function capChunkLine(nodeId, progress) {
    var stage = Math.floor(Math.max(0, Math.min(0.999, progress)) * 12);
    var seed = capHash(nodeId || '?') + stage * 131;
    var bytes = [];
    for (var i = 0; i < 8; i += 1) {
      seed = ((seed * 1103515245) + 12345) >>> 0;
      var b = (seed >> 8) & 0xff;
      bytes.push((b < 16 ? '0' : '') + b.toString(16).toUpperCase());
    }
    var off = ((capHash(nodeId || '?') % 0x800) + stage * 16).toString(16).toUpperCase();
    while (off.length < 4) off = '0' + off;
    return capLine(DATA.ui.captureConsole.chunk, nodeId, { off: off, hex: bytes.join(' ') });
  }
  function resetCapConsole(key, nodeId, kind) {
    LOS.ui._capConsole = { key: key, nodeId: nodeId, kind: kind, lines: [], stage: -1, done: false, holdUntil: 0 };
  }
  function syncCapConsole(key, nodeId, kind, progress, box) {
    var C = DATA.ui.captureConsole;
    var con = LOS.ui._capConsole;
    if (!con || con.key !== key || con.done) {
      resetCapConsole(key, nodeId, kind);
      con = LOS.ui._capConsole;
    }
    var stages = kind === 'dial'
      ? [[0, C.dial], [0.18, C.handshake], [0.55, C.send], [0.82, C.avFound]]
      : [[0, C.dial], [0.1, C.handshake], [0.22, C.send], [0.45, C.auth], [0.68, C.implant], [0.88, C.sync]];
    var animsOff = LOS.settings.anims === false;
    var upto = animsOff ? stages.length - 1 : -1;
    if (!animsOff) {
      for (var si = 0; si < stages.length; si += 1) { if (progress >= stages[si][0]) upto = si; }
    }
    while (con.stage < upto) {
      con.stage += 1;
      con.lines.push(capLine(stages[con.stage][1], nodeId, null));
    }
    var text = con.lines.join('\n');
    if (kind === 'capture' && progress > 0.22 && progress < 1) {
      text += (text ? '\n' : '') + capChunkLine(nodeId, progress);
    }
    var pre = box.querySelector('#operation-console');
    if (pre) pre.textContent = text;
  }
  function finishCaptureConsole(nodeId, ok) {
    var at = (global.performance && global.performance.now) ? global.performance.now() : Date.now();
    var con = LOS.ui._capConsole;
    var C = DATA.ui.captureConsole;
    if (!con || (nodeId && con.nodeId !== nodeId)) {
      resetCapConsole('done:' + nodeId, nodeId, 'capture');
      con = LOS.ui._capConsole;
      con.lines.push(capLine(C.send, nodeId, null));
    }
    var fin = capLine(ok ? C.root : C.fail, nodeId, null);
    if (con.lines.indexOf(fin) < 0) con.lines.push(fin);
    con.done = true;
    con.holdUntil = at + 1400;
    var box = LOS.ui.operationEl;
    if (box) {
      box.hidden = false;
      var pre = box.querySelector('#operation-console');
      if (pre) pre.textContent = con.lines.join('\n');
      var lbl = box.querySelector('#operation-label');
      if (lbl) lbl.textContent = 'ВЗЛОМ: ' + (nodeId || '?');
      var pct = box.querySelector('#operation-percent');
      if (pct) pct.textContent = ok ? '100%' : '…';
      var fill = box.querySelector('#operation-fill');
      if (fill) fill.style.width = ok ? '100%' : fill.style.width;
    }
  }
  LOS.ui.finishCaptureConsole = finishCaptureConsole;

  function updateOperation(at) {
    var box = LOS.ui.operationEl;
    if (!box) return;
    var ids = Object.keys(LOS.state.nodes);
    var active = null;
    for (var i = 0; i < ids.length; i += 1) {
      if (LOS.state.nodes[ids[i]].capturing) { active = LOS.state.nodes[ids[i]]; break; }
    }
    if (LOS.ui._dialing) {
      var dialMs = LOS.ui._dialingMs || 3400;
      var dialP = LOS.ui._dialingStartedAt ? Math.max(0, Math.min(1, (at - LOS.ui._dialingStartedAt) / dialMs)) : 0.35;
      box.hidden = false;
      var dialNode = LOS.ui._dialingNodeId ? LOS.state.nodes[LOS.ui._dialingNodeId] : null;
      box.querySelector('#operation-label').textContent = 'ДОЗВОН: ' + (dialNode ? dialNode.name : 'ISP-1');
      box.querySelector('#operation-percent').textContent = Math.round(dialP * 100) + '%';
      box.querySelector('#operation-fill').style.width = (dialP * 100).toFixed(1) + '%';
      syncCapConsole('dial:' + (LOS.ui._dialingNodeId || 'ISP-1'), LOS.ui._dialingNodeId || 'ISP-1', 'dial', dialP, box);
      if (LOS.settings.anims !== false && at - lastHackVfx > 300 && LOS.ui.scene) {
        var isp = LOS.state.nodes[LOS.ui._dialingNodeId || 'ISP-1'] || LOS.state.nodes['ISP-1'];
        if (isp) LOS.ui.scene.spawnWave(isp.x, isp.y, isp.z, 100);
        lastHackVfx = at;
      }
      return;
    }
    if (!active) {
      var conDone = LOS.ui._capConsole;
      if (conDone && conDone.done && at < conDone.holdUntil) {
        box.hidden = false;
        return;
      }
      if (conDone && conDone.done) LOS.ui._capConsole = null;
      box.hidden = true;
      return;
    }
    var progress = LOS.captureProgress(active.id);
    box.hidden = false;
    box.querySelector('#operation-label').textContent = 'ВЗЛОМ: ' + active.id;
    box.querySelector('#operation-percent').textContent = Math.round(progress * 100) + '%';
    box.querySelector('#operation-fill').style.width = (progress * 100).toFixed(1) + '%';
    syncCapConsole('cap:' + active.id, active.id, 'capture', progress, box);
    if (LOS.settings.anims !== false && at - lastHackVfx > 450 && LOS.ui.scene) {
      var scene = LOS.ui.scene;
      var target = scene.getNode(active.id);
      if (target) {
        scene.spawnWave(target.x, target.y, target.z, 90);
        for (var li = 0; li < LOS.state.links.length; li += 1) {
          var link = LOS.state.links[li];
          var otherId = link.a === active.id ? link.b : (link.b === active.id ? link.a : null);
          var other = otherId && LOS.state.nodes[otherId];
          var source = otherId && scene.getNode(otherId);
          if (other && other.owned && source) {
            scene.spawnRay(source.x, source.y, source.z, target.x, target.y, target.z);
            break;
          }
        }
      }
      lastHackVfx = at;
    }
  }

  function loop() {
    LOS.ui.rafId = global.requestAnimationFrame(function () { loop(); });
    var now = (global.performance && global.performance.now) ? global.performance.now() : Date.now();
    var dt = LOS.ui.lastFrame ? Math.min(0.05, (now - LOS.ui.lastFrame) / 1000) : 0;
    LOS.ui.lastFrame = now;

    var animsOn = LOS.settings.anims !== false;
    if (LOS.ui.scene) {
      LOS.ui.scene.update(dt, animsOn);
    }
    if ((LOS.ui.renderer || LOS.ui.guaranteed) && LOS.ui.camera && LOS.ui.scene) {
      var canvas = LOS.ui.canvas;
      var wrap = canvas.parentNode;
      var vpW = (wrap && wrap.clientWidth) || global.innerWidth;
      var vpH = (wrap && wrap.clientHeight) || global.innerHeight;
      var aspect = (canvas.width || 1) / (canvas.height || 1);
      if (LOS.ui._lastCamInteract === undefined || LOS.ui._lastCamInteract === null) LOS.ui._lastCamInteract = now;
      if (!LOS.ui._camDragging && LOS.state.screen === 'game' && !LOS.state.paused && (now - LOS.ui._lastCamInteract) > 4000) {
        LOS.ui.camera.yaw += dt * 0.05; // v1.1.10.11: медленное автовращение сети в покое (~оборот за 2 мин)
      }
      LOS.ui.camera.update(aspect);
      var selNode = null;
      for (var si = 0; si < LOS.ui.scene.nodes.length; si += 1) {
        if (LOS.ui.scene.nodes[si].id === LOS.ui.selectedNodeId) { selNode = LOS.ui.scene.nodes[si]; break; }
      }
      var view = LOS.ui.scene.buildView(LOS.ui.camera, now / 1000, animsOn, LOS.ui.hoverNode, { w: vpW, h: vpH }, selNode);
      if (LOS.ui.renderer) LOS.ui.renderer.render(view);
      // 2D-слой гарантированной видимости сети — ВСЕГДА, поверх 3D
      if (LOS.ui.guaranteed) {
        LOS.ui.guaranteed.render(LOS.ui.scene.nodes, LOS.ui.scene.links, LOS.ui.camera, selNode);
      }
      // подписи узлов (всегда, независимо от анимаций)
      updateLabels();
      // F3: build + рендер + nodes drawn / cam mode
      if (LOS.ui.buildEl) {
        LOS.ui.buildEl.textContent = 'build: ' + (LOS.BUILD || '—');
      }
      if (LOS.ui.renderEl) {
        LOS.ui.renderEl.textContent = 'Рендер: 2D-гарантированный активен';
      }
      if (LOS.ui.backendEl) {
        LOS.ui.backendEl.textContent = '3D-слой: ' +
          (LOS.ui.layer3d === 'webgpu' ? 'WebGPU' :
            LOS.ui.layer3d === 'webgl2' ? 'WebGL2' : 'отключён');
      }
      if (LOS.ui.nodesEl) {
        var vis = LOS.ui.scene.visibleNodes();
        LOS.ui.nodesEl.textContent = 'nodes drawn: ' + view.nodesDrawn + '/' + vis;
      }
      if (LOS.ui.camEl) {
        LOS.ui.camEl.textContent = 'cam: ' + (LOS.ui.camera._mode || 'fit');
      }
      if (LOS.ui.modemEl && LOS.audio) {
        LOS.ui.modemEl.textContent = 'modem profile: ' + (LOS.audio.modemProfile || '—');
      }
    }
    updateOperation(now);
    if (animsOn && LOS.ui.updatePrinceLife) LOS.ui.updatePrinceLife(now);
    if (animsOn && (!LOS.ui._princeAnimAt || now - LOS.ui._princeAnimAt >= 700)) {
      LOS.ui._princeAnimAt = now;
      LOS.ui.renderPrinceFace(now);
    }
    // FPS + музыка
    LOS.ui.fpsAcc += dt;
    LOS.ui.fpsCount += 1;
    if (LOS.ui.fpsAcc >= 0.5) {
      LOS.ui.fps = Math.round(LOS.ui.fpsCount / LOS.ui.fpsAcc);
      LOS.ui.fpsAcc = 0;
      LOS.ui.fpsCount = 0;
      if (LOS.ui.fpsEl) {
        LOS.ui.fpsEl.textContent = 'FPS: ' + LOS.ui.fps;
      }
    }
    if (LOS.ui.musicEl && LOS.audio) {
      LOS.ui.musicEl.textContent = 'music: ' + (LOS.audio.trackDisplay || '—') +
        ' (' + (LOS.audio.started ? 'running' : 'stopped') + '), sfx: ' + (LOS.audio.sfxCount || 0);
    }
  }

  LOS.ui.updateOperation = updateOperation;
  LOS.ui.updateLabels = updateLabels;

  // --- ввод на canvas --------------------------------------------------------
  function bindCanvas(canvas) {
    var drag = null;
    function camTouch() { // v1.1.10.11: сеть сама вращается, только когда её не трогают
      LOS.ui._lastCamInteract = (global.performance && global.performance.now) ? global.performance.now() : Date.now();
    }
    // drag-гард — pointer-drag по canvas (moved>3px) не порождает клик.
    // Помечаем LOS.ui._dragMoved; wrapper-click-обработчик проверяет и сбрасывает.
    canvas.addEventListener('pointerdown', function (e) {
      camTouch();
      LOS.ui._camDragging = true;
      drag = { x: e.clientX, y: e.clientY, moved: false };
      LOS.ui._dragMoved = false;
      canvas.setPointerCapture(e.pointerId);
    });
    canvas.addEventListener('pointermove', function (e) {
      if (drag) {
        var dx = e.clientX - drag.x;
        var dy = e.clientY - drag.y;
        if (Math.abs(dx) + Math.abs(dy) > 3) {
          drag.moved = true;
          LOS.ui._dragMoved = true; // помечаем drag
        }
        camTouch();
        if (LOS.ui.camera) LOS.ui.camera.rotate(dx, dy);
        drag.x = e.clientX;
        drag.y = e.clientY;
      } else {
        updateHover(e);
      }
    });
    canvas.addEventListener('pointerup', function (e) {
      camTouch();
      LOS.ui._camDragging = false;
      if (drag && !drag.moved) {
        handleClick(e);
      }
      drag = null;
    });
    // click-обработчик на wrapper (capture:true) — ловит клики по полю
    // независимо от overlay-слоёв (labels, canvas2d, tooltip, f3, глитч), которые
    // перекрывают canvas. Drag-гард: если pointer-drag уже помечен, клик игнорируется.
    var wrap = LOS.ui.canvasWrap;
    if (wrap) {
      wrap.addEventListener('click', function (e) {
        if (LOS.ui._dragMoved) { LOS.ui._dragMoved = false; return; }
        LOS.ui._dragMoved = false;
        try {
          handleClick(e);
        } catch (err) {
          // логирование ошибок клика (тост — этап C)
          if (LOS.addLog) LOS.addLog('click: ' + (err && err.message ? err.message : String(err)));
        }
      }, { capture: true });
    }
    canvas.addEventListener('wheel', function (e) {
      e.preventDefault();
      camTouch();
      if (LOS.ui.camera) LOS.ui.camera.zoom(e.deltaY);
    }, { passive: false });
    canvas.addEventListener('dblclick', function (e) {
      camTouch();
      var node = pickNode(e);
      if (node && LOS.ui.camera) {
        LOS.ui.camera.focusOn([node.x, node.y, node.z]);
      }
    });
  }

  // screenToWorld удалён — pickNode считает прямо в пикселях canvas.
  // Старый код конвертировал клик дважды (NDC от screenToWorld + пиксели от projectNode),
  // что завышало расстояние в 2 раза → pickNode возвращал null вне центра экрана → клик «мёртв».
  function projectNode(node, vp, rect) {
    var x = vp[0] * node.x + vp[4] * node.y + vp[8] * node.z + vp[12];
    var y = vp[1] * node.x + vp[5] * node.y + vp[9] * node.z + vp[13];
    var w = vp[3] * node.x + vp[7] * node.y + vp[11] * node.z + vp[15];
    if (w <= 0.01) return null;
    return {
      x: ((x / w) * 0.5 + 0.5) * rect.width,
      y: (-(y / w) * 0.5 + 0.5) * rect.height
    };
  }

  function pickNode(e) {
    if (!LOS.ui.scene || !LOS.ui.camera) return null;
    var canvas = LOS.ui.canvas;
    var rect = canvas.getBoundingClientRect();
    // px/py — пиксели canvas; dx/dy — напрямую к проекции узла (без двойной конвертации)
    var px = (e.clientX - rect.left);
    var py = (e.clientY - rect.top);
    var best = null;
    var bestD = 12; // радиус 12px по проекциям всех visible-узлов
    LOS.ui.scene.nodes.forEach(function (n) {
      if (n.hidden || !n.visible) return;
      var pr = projectNode(n, LOS.ui.camera.viewProj, rect);
      if (!pr) return;
      var dx = pr.x - px;
      var dy = pr.y - py;
      var d = Math.sqrt(dx * dx + dy * dy);
      if (d < bestD) { bestD = d; best = n; }
    });
    return best;
  }

  // снять выделение с любого узла
  // музыка по месту — после смены панели/выбора пересчитать контекст
  LOS.ui.toggleF3 = function () {
    if (LOS.ui.overlayF3) LOS.ui.overlayF3.classList.toggle('is-on');
  };

  // открыли/закрыли панель — дирижёр (audio.js) сам решит, что играть
  function refreshMusicContext() {
    LOS.bus.emit('ui:context');
  }

  function clearSelection() {
    var labels = LOS.ui.labels;
    var selId = LOS.ui.selectedNodeId;
    if (selId && labels && labels[selId]) {
      labels[selId].classList.remove('is-selected');
    }
  }

  function handleClick(e) {
    var node = pickNode(e);
    if (!node) {
      // клик по пустому месту — снимаем выделение и закрываем панель
      if (LOS.ui.selectedNodeId) {
        LOS.ui.selectedNodeId = null;
        clearSelection();
      }
      closeMachinePanel();
      return;
    }
    if (LOS.audio) LOS.audio.sfx('click', 0.3);
    if (node.owned || (node.lost && LOS.canRestore(node.id))) {
      // клик по своей машине или по утерянной с бэкапом → панель
      LOS.ui.selectedNodeId = node.id;
      if (LOS.ui.labels[node.id]) LOS.ui.labels[node.id].classList.add('is-selected');
      openMachinePanel(node.id); // v1.2.0: в свой ПК вход всегда через панель; диспетчер — кнопкой в панели/чипом
    } else if (node.kind === 'isp') {
      clearSelection();
      LOS.ui.selectedNodeId = node.id;
      if (LOS.ui.labels[node.id]) LOS.ui.labels[node.id].classList.add('is-selected');
      refreshMusicContext();
      // уровень взлома и кулдаун проверяем до дозвона
      var lockMsg = LOS.hackLockMessage(node.id);
      if (lockMsg) {
        LOS.addLog(lockMsg);
        flashTooltip(e, lockMsg);
        return;
      }
      if (LOS.state.avCooldown > 0) {
        flashTooltip(e, 'Сервер закрыт: антивирус активен ещё ' + LOS.state.avCooldown + ' нед.');
        return;
      }
      // дозвон до сервера: модемный handshake (сжат до ~3.4 с), затем AV-конфликт
      if (LOS.ui._dialing || LOS.state.avModalOpen) return;
      LOS.ui._dialing = true;
      LOS.ui._dialingNodeId = node.id;
      LOS.ui._dialingMs = 3400;
      LOS.ui._dialingStartedAt = (global.performance && global.performance.now) ? global.performance.now() : Date.now();
      if (LOS.audio) LOS.audio.connect('server', LOS.ui._dialingMs / 1000);
      global.setTimeout(function () {
        LOS.ui._dialing = false;
        if (LOS.state.screen === 'game') LOS.tryCaptureNode(node.id);
      }, LOS.ui._dialingMs);
    } else {
      if (node.kind === 'ring' && !LOS.state.ringRevealed) {
        flashTooltip(e, 'Маршрута нет: сервер провайдера закрыт');
        return;
      }
      clearSelection();
      LOS.ui.selectedNodeId = node.id;
      if (LOS.ui.labels[node.id]) LOS.ui.labels[node.id].classList.add('is-selected');
      refreshMusicContext();
      if (!LOS.tryCaptureNode(node.id)) {
        var why = LOS.hackLockMessage(node.id) ||
          (LOS.state.nodes[node.id].hidden ? '' : 'Захват недоступен: нет свободного слота или маршрут закрыт.');
        if (why) flashTooltip(e, why);
      }
    }
  }

  function flashTooltip(e, text) {
    var tt = LOS.ui.tooltipEl;
    if (!tt) return;
    tt.innerHTML = '<div class="tooltip__row"><b>' + LOS.util.escapeHtml(text) + '</b></div>';
    tt.hidden = false;
    tt.style.left = (e.clientX + 14) + 'px';
    tt.style.top = (e.clientY + 14) + 'px';
    if (LOS.audio && !LOS.state.paused) LOS.audio.sfx('click', 0.2);
  }

  function updateHover(e) {
    var node = pickNode(e);
    LOS.ui.hoverNode = node;
    var tt = LOS.ui.tooltipEl;
    if (!tt) return;
    if (!node) {
      tt.hidden = true;
      return;
    }
    var st = LOS.state.nodes[node.id] || {};
    var income = st.income || 0;
    var power = st.power || 0;
    var drain = st.drain || 0;
    var def = st.defense || 1;
    var risk = st.owned ? (100 * LOS.nodeNoticeChance(st)) : 0;
    var riskTxt = risk > 0 ? (risk.toFixed(2) + '%/нед') : '—';
    var typeLabel = { pc: 'Домашний ПК', switch: 'Коммутатор LAN', isp: 'Сервер провайдера', ring: 'Узел кольца' }[node.kind] || node.kind;
    var rows = [
      '<div class="tooltip__row"><b>' + node.name + '</b></div>',
      '<div class="tooltip__row">Тип: ' + typeLabel + '</div>'
    ];
    if (node.owned) {
      rows.push('<div class="tooltip__row">Мощность: ' + power + '</div>');
      rows.push('<div class="tooltip__row">Дренаж: ' + drain + '%</div>');
      rows.push('<div class="tooltip__row">Доход: ' + income + ' CPU/нед</div>');
      rows.push('<div class="tooltip__row">Защита: ' + def + ' · риск ' + riskTxt + '</div>');
      if (st.offline) rows.push('<div class="tooltip__row" style="color:#ffb020">OFFLINE</div>');
      if (st.lost) rows.push('<div class="tooltip__row" style="color:#ff4d5e">УТЕРЯН: копия удалена AV</div>');
      else if (st.quiet > 0) rows.push('<div class="tooltip__row" style="color:#29d9ff">Тихий режим</div>');
    } else {
      if (node.kind === 'isp' && st.ispRevealed) {
        rows.push('<div class="tooltip__row">Мощность: ' + power + ' · защита: ' + def + '</div>');
      }
      var req = st.hackReq || 1;
      var lvl = LOS.hackLevel();
      var okLevel = lvl >= req;
      if (st.lost) rows.push('<div class="tooltip__row" style="color:#ff4d5e">Утерян: можно вернуть, взломав заново</div>');
      if (st.offline) rows.push('<div class="tooltip__row" style="color:#ffb020">OFFLINE</div>');
      if (LOS.canRestore(node.id)) rows.push('<div class="tooltip__row" style="color:#00ff9c">Есть резервная копия: восстановить из копии</div>');
      if (node.kind === 'isp' || st.ispRevealed) {
        rows.push('<div class="tooltip__row" style="color:' + (okLevel ? '#ffb020' : '#ff4d5e') + '">Защита: ур. ' + req + ' · твой взлом: ур. ' + lvl + '</div>');
      } else {
        rows.push('<div class="tooltip__row">Защита: ур. ' + req + ' · твой взлом: ур. ' + lvl + '</div>');
      }
      if (!okLevel) rows.push('<div class="tooltip__row" style="color:#ff4d5e">Нужен уровень взлома ' + req + '. Усиль Заражение в Эволюции</div>');
      else rows.push('<div class="tooltip__row">Захват: ' + (st.defense ? ((1 + 0.25 * (def - 1)).toFixed(2) + '×') : '—') + '</div>');
    }
    rows.push('<div class="tooltip__row">ОС: Windows 95</div>');
    rows.push('<div class="tooltip__row">Адрес: ' + node.id + '@net</div>');
    tt.innerHTML = rows.join('');
    tt.hidden = false;
    tt.style.left = (e.clientX + 14) + 'px';
    tt.style.top = (e.clientY + 14) + 'px';
    // hover — реальное событие, но в паузе не играть
    if (LOS.audio && !LOS.state.paused) LOS.audio.sfx('hover', 0.5);
  }

  // --- HUD / лог / сводка -----------------------------------------------------
  function updateHud() {
    var refs = LOS.ui.hudRefs;
    if (refs.cpu) refs.cpu.textContent = (LOS.state.cheats && LOS.state.cheats.infCpu) ? '∞' : String(Math.round(LOS.state.cpu)); // v1.2.0 чит ∞
    if (refs.btc) refs.btc.textContent = String(Math.round((LOS.state.btc || 0) * 100) / 100); // v1.3.0: BTC дробный
    if (refs.data) refs.data.textContent = String(Math.round(LOS.state.data));
    if (refs.influence) refs.influence.textContent = String(Math.round(LOS.state.influence));
    if (refs.detection) {
      refs.detection.textContent = String(Math.round(LOS.state.detection));
      refs.detection.classList.toggle('hud-chip__value--warn', LOS.state.detection >= DATA.hud.detectionWarn);
      if (!refs.detectionZone && refs.detection.parentNode) {
        refs.detectionZone = global.document.createElement('span');
        refs.detectionZone.className = 'hud-chip__zone hud-zone--safe';
        refs.detectionZone.title = 'DETECTION zones: SAFE <40, WATCH 40-69, RISK 70-89, DANGER >=90';
        refs.detection.parentNode.appendChild(refs.detectionZone);
      }
      if (refs.detectionZone && LOS.detectionZone) {
        var zone = LOS.detectionZone();
        refs.detectionZone.textContent = zone.label;
        refs.detectionZone.className = 'hud-chip__zone hud-zone--' + zone.id;
        refs.detectionZone.title = zone.hint;
      }
    }
    if (refs.money) refs.money.textContent = String(Math.round(LOS.state.money || 0)); // v1.1.10
    if (refs.cpu && refs.cpu.parentNode && refs.cpu.parentNode.parentNode && LOS.computeCapacity) {
      if (!refs.computeWrap) {
        var cwrap = global.document.createElement('div');
        cwrap.className = 'hud-compute';
        cwrap.innerHTML = '<span class="hud-compute__text"></span><div class="hud-compute__bar"><span class="hud-compute__mark"></span></div>';
        refs.cpu.parentNode.parentNode.appendChild(cwrap);
        refs.computeWrap = cwrap;
        refs.computeText = cwrap.querySelector('.hud-compute__text');
        refs.computeMark = cwrap.querySelector('.hud-compute__mark');
      }
      var capNow = LOS.computeCapacity(), reqNow = LOS.computeRequired();
      var zoneNow = LOS.computeZone();
      refs.computeText.textContent = 'FLOPS ' + capNow + '/' + reqNow;
      refs.computeText.className = 'hud-compute__text hud-compute__text--' + zoneNow.id;
      refs.computeMark.style.left = (reqNow > 0 ? Math.min(100, Math.round((capNow / (reqNow * 1.25)) * 100)) : 100) + '%';
    }
    if (refs.clock) refs.clock.textContent = LOS.state.year + ' · ' + LOS.state.week;
    if (refs.action_speed1) {
      refs.action_speed1.classList.toggle('action-btn--active', LOS.state.speed === 1);
      refs.action_speed2.classList.toggle('action-btn--active', LOS.state.speed === 2);
      refs.action_speed4.classList.toggle('action-btn--active', LOS.state.speed === 4);
    }
    if (refs.action_pause) {
      refs.action_pause.textContent = LOS.state.paused ? '▶' : '⏸';
    }
    // ТИШИНА: подсветка ТИШИНЫ на кнопке
    if (refs.action_ghost) refs.action_ghost.classList.toggle('action-btn--active', !!LOS.state.ghost);
    if (refs.detection) refs.detection.classList.toggle('hud-chip__value--throttle', !!LOS.throttleActive());
  }

  function renderLog() {
    if (!LOS.ui.logEl) return;
    LOS.ui.logEl.innerHTML = LOS.log.slice(0, 12).map(function (item) {
      return '<div class="log-text">[' + item.ts + '] ' + item.text + '</div>';
    }).join('');
  }

  function renderNews(text) {
    if (LOS.ui.newsEl) LOS.ui.newsEl.textContent = text || '';
  }

  // --- настройки -------------------------------------------------------------
  function openSettings() {
    var existing = doc.querySelector('.modal.settings-modal');
    if (existing) return;
    var modal = el('div', 'modal settings-modal');
    modal.innerHTML = [
      '<div class="modal__box">',
      '  <div class="modal__head">',
      '    <span class="modal__title">' + DATA.ui.settings.title + '</span>',
      '    <button type="button" class="modal__close" id="settings-close">✕</button>',
      '  </div>',
      '  <div class="settings-body" id="settings-body"></div>',
      '</div>'
    ].join('');
    doc.body.appendChild(modal);
    modal.classList.add('is-open');

    var body = modal.querySelector('#settings-body');
    function sliderRow(key, label) {
      var row = el('div', 'settings-row');
      row.appendChild(el('span', 'settings-row__label', label));
      var input = doc.createElement('input');
      input.type = 'range';
      input.min = '0';
      input.max = '100';
      input.value = String(LOS.settings[key]);
      input.className = 'settings-slider';
      row.appendChild(input);
      var val = el('span', 'settings-row__value', String(LOS.settings[key]));
      row.appendChild(val);
      input.addEventListener('input', function () {
        paintRange(input);
        var v = Number(input.value);
        val.textContent = String(v);
        LOS.setSetting(key, v);
        if (key === 'music') LOS.audio.setMusic(v / 100);
        if (key === 'effects') LOS.audio.setEffects(v / 100);
      });
      paintRange(input);
      body.appendChild(row);
    }
    function toggleRow(key, label, hint) {
      var row = el('div', 'settings-row');
      var labelEl = el('span', 'settings-row__label', label);
      row.appendChild(labelEl);
      var input = doc.createElement('input');
      input.type = 'checkbox';
      input.checked = LOS.settings[key] !== false;
      input.className = 'settings-toggle';
      input.addEventListener('change', function () {
        LOS.setSetting(key, input.checked);
      });
      row.appendChild(input);
      body.appendChild(row);
      if (hint) body.appendChild(el('div', 'settings-hint', hint));
    }

    sliderRow('music', DATA.ui.settings.music);
    sliderRow('effects', DATA.ui.settings.effects);
    toggleRow('anims', DATA.ui.settings.anims, DATA.ui.settings.animsHint);
    toggleRow('showIntro', DATA.ui.settings.showIntro);
    toggleRow('autoMode', DATA.ui.music.autoToggle, DATA.ui.music.autoHint);
    if (LOS.audio) LOS.audio.setAutoMode(LOS.settings.autoMode !== false);

    var renderRow = el('div', 'settings-row');
    renderRow.appendChild(el('span', 'settings-row__label', DATA.ui.settings.render));
    var sel = doc.createElement('select');
    sel.className = 'settings-select';
    [
      { id: 'auto', label: DATA.ui.settings.renderAuto },
      { id: 'webgpu', label: DATA.ui.settings.renderGpu },
      { id: 'webgl2', label: DATA.ui.settings.renderGl }
    ].forEach(function (o) {
      var op = doc.createElement('option');
      op.value = o.id;
      op.textContent = o.label;
      if (LOS.settings.renderBackend === o.id) op.selected = true;
      sel.appendChild(op);
    });
    sel.addEventListener('change', function () {
      LOS.setSetting('renderBackend', sel.value);
    });
    renderRow.appendChild(sel);
    body.appendChild(renderRow);

    // --- ЧИТЫ · ОТЛАДКА (v1.2.0) ---
    body.appendChild(el('div', 'settings-cheat-head', '🧪 ЧИТЫ · ОТЛАДКА'));
    function cheatRow(key, label, hint) {
      var row = el('div', 'settings-row');
      row.appendChild(el('span', 'settings-row__label', label));
      var input = doc.createElement('input');
      input.type = 'checkbox';
      input.checked = !!(LOS.state.cheats && LOS.state.cheats[key]);
      input.className = 'settings-toggle';
      input.addEventListener('change', function () { LOS.setCheat(key, input.checked); });
      row.appendChild(input);
      body.appendChild(row);
      if (hint) body.appendChild(el('div', 'settings-hint', hint));
    }
    cheatRow('infCpu', 'Бесконечный CPU (∞)', 'CPU всегда 999 999 999; в HUD — знак ∞.');
    cheatRow('god', 'Режим Бога', 'Копию червя невозможно удалить ничем: ни AV, ни диспетчер, ни провал скрытия.');
    cheatRow('instant', 'Мгновенный захват', 'Узлы — включая провайдеров — захватываются сразу, без мини-игр и кулдаунов.');

    modal.querySelector('#settings-close').addEventListener('click', function () {
      modal.classList.remove('is-open');
      if (modal.parentNode) modal.parentNode.removeChild(modal);
    });
  }

  // --- панель «МАШИНА: PC-01» (пункт 2) ---------------------------------------
  LOS.ui.machinePanel = null;

  function openMachinePanel(nodeId) {
    var node = LOS.state.nodes[nodeId];
    if (!node || (!node.owned && !(node.lost && LOS.canRestore(nodeId)))) return;
    if (node.offline) { if (LOS.addLog) LOS.addLog('Машина отключена: панель недоступна.'); return; }
    var doc = global.document;
    if (!LOS.ui.machinePanel) {
      var modal = doc.createElement('div');
      modal.className = 'modal machine-modal';
      modal.style.pointerEvents = 'none'; // backdrop не ловит клики (второй клик был мёртв)
      modal.innerHTML = [
        '<div class="modal__box machine-box">',
        '  <div class="modal__head">',
        '    <span class="modal__title" id="machine-title"></span>',
        '    <button type="button" class="modal__close" id="machine-close">✕</button>',
        '  </div>',
        '  <div class="machine-body" id="machine-body"></div>',
        '</div>'
      ].join('');
      doc.body.appendChild(modal);
      LOS.ui.machinePanel = modal;
      var mbox = modal.querySelector('.machine-box');
      if (mbox) mbox.style.pointerEvents = 'auto'; // панель ловит клики
      modal.querySelector('#machine-close').addEventListener('click', closeMachinePanel);
    }
    var already = LOS.ui.machinePanel.classList.contains('is-open') && LOS.ui.machineNodeId === nodeId;
    if (!already && !node.lost && LOS.audio) LOS.audio.connect(node.kind === 'isp' || node.kind === 'ring' ? 'server' : 'pc');
    LOS.ui.machineNodeId = nodeId;
    LOS.ui.machinePanel.classList.add('is-open');
    LOS.ui.machinePanel.querySelector('#machine-title').textContent =
      DATA.ui.machine.title + ': ' + node.id;
    renderMachineBody(nodeId);
    refreshMusicContext();
  }
  function closeMachinePanel() {
    var panel = LOS.ui.machinePanel;
    if (panel && panel.classList.contains('is-open')) {
      panel.classList.remove('is-open');
      if (LOS.audio) LOS.audio.connect('disconnect');
    }
    LOS.ui.machineNodeId = null;
    refreshMusicContext();
  }

  LOS.ui.openMachinePanel = openMachinePanel;

  // ТИШИНА (Q): червь замирает — риска нет, заметность остывает, доход ×0.5
  function toggleGhost() {
    LOS.state.ghost = !LOS.state.ghost;
    var btn = LOS.ui.hudRefs.action_ghost;
    if (btn) btn.classList.toggle('action-btn--active', LOS.state.ghost);
    LOS.addLog(LOS.state.ghost ? DATA.ui.ghost.on : DATA.ui.ghost.off);
    LOS.setNews(LOS.state.ghost ? DATA.ui.ghost.on : DATA.ui.ghost.off);
    LOS.bus.emit('state:change');
    if (LOS.audio) LOS.audio.sfx('click', 0.25);
  }

  // --- Лицо Князя Тьмы (v1.1.7): подвешенная CRT-голова (в духе Despotism 3k без копирования арта) ---
  // Кабели + клешни, корпус-монитор, глаза в гнёздах 3x3 (взгляд вверх/вниз/влево/вправо),
  // эмоции анимированы кадрами: моргание, микро-скачки зрачков, дёрганый рот.
  LOS.ui._gaze = { x: 0, y: 0 };
  LOS.ui._princeAnimAt = 0;
  function princeMood() {
    var st = LOS.state;
    if (!st || st.screen !== 'game') return 'calm';
    if (LOS.gameContext() === 'loss') return 'dead';
    if (st.avModalOpen || st.hidingOpen) return 'av';
    if (st.ghost) return 'ghost';
    if (LOS.paranoiaActive && LOS.paranoiaActive()) return 'paranoia';
    var hacking = Object.keys(st.nodes).some(function (id) { return st.nodes[id].capturing; });
    if (hacking) return 'hack';
    // вспышки эмоций (v1.1.8.3): triumph после захвата/победы, злой av после потери узла —
    // ниже paranoia/hack (состояние важнее вспышки), выше curious/calm
    var Pf = LOS.ui._prince;
    var nowF = (global.performance && global.performance.now) ? global.performance.now() : Date.now();
    if (Pf && Pf.flashMood && nowF < Pf.flashUntil) return Pf.flashMood;
    // любопытство (v1.1.8.2): курсор задержался на узле — Князь придвинулся посмотреть
    var P = LOS.ui._prince;
    var nowM = (global.performance && global.performance.now) ? global.performance.now() : Date.now();
    if (P && nowM < P.hoverUntil) return 'curious';
    return 'calm';
  }
  // Лицо Князя по листу эмоций игрока (v1.1.8): скобки-глаза, веки, брови-галки, рты.
  // Базовый характер — надменный: calm = полуприкрытые веки и ухмылка («смотрит сверху»).
  // Зрачки-обличия ◐◑◒◓◔ следят за курсором в 3×3; dead — [x x], ghost — (-_-).
  // Пиксельное лицо Князя (v1.1.8.2): спрайт 15x7 блочными символами (пиксель = '██'),
  // глаза-клинья и рты по референсу игрока; взгляд — сдвиг глаз на пиксель (3x3).
  var FACE_PATTERNS = {
    calmL: ['##...', '####.', '#####'],
    calmR: ['...##', '.####', '#####'],
    wideL: ['.###.', '#####', '#####'],
    wideR: ['.###.', '#####', '#####'],
    angryL: ['#####', '.####', '..###'],
    angryR: ['#####', '####.', '###..'],
    shut: ['.....', '+++++', '.....'],
    xeye: ['#...#', '.###.', '#...#']
  };
  var FACE_MOUTHS = {
    smile: [[3,5],[11,5],[4,6],[5,6],[6,6],[7,6],[8,6],[9,6],[10,6]],
    frown: [[5,5],[6,5],[7,5],[8,5],[9,5],[4,6],[10,6]],
    grin: [[4,5],[5,5],[6,5],[7,5],[8,5],[9,5],[10,5],[5,6],[6,6],[7,6],[8,6],[9,6]],
    smirk: [[4,6],[5,6],[6,6],[7,6],[8,6],[9,6],[10,5],[11,5]],
    omouth: [[6,5],[7,5],[6,6],[7,6]],
    flat: [[5,6],[6,6],[7,6],[8,6],[9,6]],
    tiny: [[6,6],[7,6]]
  };
  function princeFaceText(mood, gx, gy, frame, blink) {
    var f = (typeof frame === 'number' && isFinite(frame)) ? Math.floor(frame) : 0;
    var x = Math.max(-1, Math.min(1, Number(gx) || 0));
    var y = Math.max(-1, Math.min(1, Number(gy) || 0));
    if (mood === 'paranoia') { x += [-0.45, 0.3, -0.3, 0.45][((f % 4) + 4) % 4]; }
    if (mood === 'hack') { x += [-0.55, 0, 0.55, 0][((f % 4) + 4) % 4]; y += [0, -0.3, 0, 0.3][((f % 4) + 4) % 4]; }
    x = Math.max(-1, Math.min(1, x)); y = Math.max(-1, Math.min(1, y));
    var dx = x < -0.34 ? -1 : (x > 0.34 ? 1 : 0);
    var dy = y < -0.34 ? -1 : (y > 0.34 ? 1 : 0);
    var bl = !!blink;
    var BROW_ONE = [[1,1],[2,0],[3,0]]; // брови — только на удивлении (v1.1.8.5)
    var eyeL = FACE_PATTERNS.calmL, eyeR = FACE_PATTERNS.calmR;
    var mouth = FACE_MOUTHS.smirk, brows = [], eyeBase = 1;
    var wantShift = true;
    if (mood === 'dead') {
      eyeL = FACE_PATTERNS.xeye; eyeR = FACE_PATTERNS.xeye;
      mouth = (f % 8 === 3) ? FACE_MOUTHS.omouth : FACE_MOUTHS.flat;
      brows = [];
      wantShift = false;
    } else if (mood === 'ghost') {
      eyeL = FACE_PATTERNS.shut; eyeR = FACE_PATTERNS.shut;
      mouth = FACE_MOUTHS.tiny;
      brows = [];
      wantShift = false;
    } else if (mood === 'av') {
      eyeL = FACE_PATTERNS.angryL; eyeR = FACE_PATTERNS.angryR;
      mouth = FACE_MOUTHS.frown;
      brows = [];
    } else if (mood === 'paranoia') {
      eyeL = FACE_PATTERNS.wideL; eyeR = FACE_PATTERNS.wideR;
      mouth = FACE_MOUTHS.frown;
      if (bl) { eyeL = FACE_PATTERNS.shut; eyeR = FACE_PATTERNS.shut; }
    } else if (mood === 'hack') {
      mouth = FACE_MOUTHS.grin;
      if (((f % 4) + 4) % 4 === 2) { eyeR = FACE_PATTERNS.shut; } // подмигивание по кадрам
    } else if (mood === 'triumph') {
      eyeL = FACE_PATTERNS.wideL; eyeR = FACE_PATTERNS.wideR;
      mouth = FACE_MOUTHS.grin;
    } else if (mood === 'curious') {
      // широко раскрытые глаза + «o»; одна бровь поднята — надменное любопытство
      eyeL = FACE_PATTERNS.wideL; eyeR = FACE_PATTERNS.wideR;
      mouth = FACE_MOUTHS.omouth;
      brows = BROW_ONE;
      if (bl) { eyeL = FACE_PATTERNS.shut; eyeR = FACE_PATTERNS.shut; }
    } else { // calm — клинья v1.1.8.2 без бровей, глаза на строку выше (v1.1.8.5) + ухмылка вбок
      eyeBase = 0;
      if (bl) { eyeL = FACE_PATTERNS.shut; eyeR = FACE_PATTERNS.shut; }
    }
    var stepX = wantShift ? dx : 0;
    var stepY = wantShift ? dy : 0;
    var grid = [], r, c;
    for (r = 0; r < 7; r += 1) { var rowArr = []; for (c = 0; c < 15; c += 1) rowArr.push('.'); grid.push(rowArr); }
    function putPx(px, py, ch) { if (px >= 0 && px < 15 && py >= 0 && py < 7) grid[py][px] = ch; }
    brows.forEach(function (b) { putPx(b[0], b[1], '#'); });
    var eyeY0 = eyeBase + stepY; // calm глаза у потолка: взгляд вверх срезает верх клиньев (putPx клампит)
    function drawEye(pat, ox) {
      for (var rr = 0; rr < pat.length; rr += 1) {
        for (var cc = 0; cc < pat[rr].length; cc += 1) {
          var ch = pat[rr].charAt(cc);
          if (ch === '#' || ch === '+') putPx(ox + cc, eyeY0 + rr, ch);
        }
      }
    }
    drawEye(eyeL, 1 + stepX);
    drawEye(eyeR, 9 + stepX);
    mouth.forEach(function (m) { putPx(m[0], m[1], '#'); });
    return grid.map(function (rowArr) {
      var line = '';
      for (var i = 0; i < rowArr.length; i += 1) {
        line += rowArr[i] === '#' ? '██' : (rowArr[i] === '+' ? '▒▒' : '  ');
      }
      return line;
    }).join('\n');
  }
  LOS.ui.princeMood = princeMood;
  LOS.ui.princeFaceText = princeFaceText;
  LOS.ui.renderPrinceFace = function (at) {
    var faceElx = LOS.ui.princeEl;
    if (!faceElx) return;
    var when = (typeof at === 'number' && isFinite(at)) ? at : Date.now();
    var frame = Math.floor(when / 700) % 4;
    var blink = LOS.settings.anims !== false && (when % 3600) > 3380;
    var mood = princeMood();
    faceElx.textContent = princeFaceText(mood, LOS.ui._gaze.x, LOS.ui._gaze.y, frame, blink);
    if (faceElx.className !== undefined) faceElx.className = 'prince-face mood-' + mood;
    if (LOS.ui.princeCaptionEl) {
      var caps = DATA.ui.prince && DATA.ui.prince.captions;
      LOS.ui.princeCaptionEl.textContent = (caps && caps[mood]) || '';
      if (LOS.ui.princeCaptionEl.className !== undefined) LOS.ui.princeCaptionEl.className = 'prince-caption mood-' + mood;
    }
  };


  // --- Живой Князь (v1.1.8.1): лицо бродит по полосе само; тянется к интересному без приклейки к мыши ---
  LOS.ui._prince = LOS.ui._prince || { x: 0, tx: 0, initX: false, lastMouseT: 0, mouseX: 0, mouseY: 0, nextWander: 0, nextGaze: 0, seekFrac: null, seekUntil: 0, hoverId: null, hoverSince: 0, hoverUntil: 0, dwellGlanced: false, phrase: null, phraseQueue: ['Кто я?'], nextIdlePhrase: 0, phraseLevel: 0, flashMood: null, flashUntil: 0, parkSide: null };
  LOS.ui.updatePrinceLife = function (nowArg) {
    var P = LOS.ui._prince;
    var strip = LOS.ui.princeStripEl;
    var slot = LOS.ui.princeSlotEl;
    if (!P || !strip || !slot) return;
    var now = (typeof nowArg === 'number' && isFinite(nowArg)) ? nowArg : ((global.performance && global.performance.now) ? global.performance.now() : Date.now());
    var bw = 0, sw = 204;
    var stripLeft = 0, stripTop = 0, stripH = 62;
    try {
      var sr = strip.getBoundingClientRect();
      bw = (sr && sr.width) || 0;
      stripLeft = (sr && sr.left) || 0;
      stripTop = (sr && sr.top) || 0;
      stripH = (sr && sr.height) || stripH;
      var qr = slot.getBoundingClientRect();
      sw = (qr && qr.width) || sw;
    } catch (err) { /* геометрия недоступна */ }
    if (!bw) bw = (global.innerWidth || 800);
    if (!sw || sw > bw) sw = Math.min(204, bw);
    var maxTx = Math.max(0, bw - sw - 16);
    LOS.ui.princeMaxShift = maxTx;
    if (!P.initX) { P.x = maxTx / 2; P.tx = P.x; P.initX = true; }

    // --- парковка у окна (v1.1.8.3): открыто окно машины/терминала — Князь встаёт сбоку ---
    var parkBox = null, parkRect = null;
    if (LOS.ui.machinePanel && LOS.ui.machinePanel.classList.contains('is-open')) {
      parkBox = LOS.ui.machinePanel.querySelector('.machine-box');
    } else if (LOS.terminal && LOS.terminal.modal && LOS.terminal.modal.classList.contains('is-open')) {
      parkBox = LOS.terminal.modal.querySelector('.modal__box');
    } else if (LOS.ui.evolutionPanel && LOS.ui.evolutionPanel.classList.contains('is-open')) {
      parkBox = LOS.ui.evolutionPanel.querySelector('.evolution-box') || LOS.ui.evolutionPanel.querySelector('.modal__box');
    } else if (LOS.ui.dispatcherModal && LOS.ui.dispatcherModal.classList.contains('is-open')) {
      parkBox = LOS.ui.dispatcherModal.querySelector('.modal__box');
    } else if (LOS.ui.programWindowEl) {
      parkBox = LOS.ui.programWindowEl;
    }
    if (parkBox) {
      try { parkRect = parkBox.getBoundingClientRect(); } catch (errP) { parkRect = null; }
      if (parkRect && parkRect.width > 0) {
        if (!P.parkSide) {
          var leftSpace = parkRect.left - stripLeft;
          var rightSpace = bw - (parkRect.left + parkRect.width);
          var wantSide = Math.random() < 0.5 ? 'L' : 'R';
          P.parkSide = wantSide;
          if (wantSide === 'L' && leftSpace < sw + 30) P.parkSide = 'R';
          if (wantSide === 'R' && rightSpace < sw + 30) P.parkSide = 'L';
        }
      } else {
        parkBox = null;
      }
    } else {
      P.parkSide = null;
    }

    // --- любопытство от наведения с задержкой: курсор висит над одним узлом >0.7 с ---
    var hov = LOS.ui.hoverNode;
    var hovId = hov && hov.id ? hov.id : null;
    if (hovId) {
      if (P.hoverId !== hovId) { P.hoverId = hovId; P.hoverSince = now; }
      else if (now - P.hoverSince > 700) {
        princeSeekFrac(hov, 1500, now);
        P.hoverUntil = now + 1800;
      }
    } else {
      P.hoverId = null;
    }

    // --- позиция: события и брожение; мышь позицию НЕ двигает (v1.1.8.2) ---
    if (P.seekFrac !== null && now < P.seekUntil) {
      P.tx = P.seekFrac * maxTx;
    } else if (parkBox && parkRect && P.parkSide) {
      if (P.seekFrac !== null && now >= P.seekUntil) P.seekFrac = null;
      P.tx = P.parkSide === 'L'
        ? Math.max(0, Math.min(maxTx, parkRect.left - stripLeft - sw - 18))
        : Math.max(0, Math.min(maxTx, parkRect.left + parkRect.width - stripLeft + 18));
    } else {
      if (P.seekFrac !== null && now >= P.seekUntil) P.seekFrac = null;
      if (now >= P.nextWander) {
        P.tx = Math.random() * maxTx;
        P.nextWander = now + 3800 + Math.random() * 3400;
      }
    }
    if (P.tx > maxTx) P.tx = maxTx;
    if (P.tx < 0) P.tx = 0;

    // --- взгляд: саккады по точкам интереса; курсор — редкая точка, когда мышь замерла ---
    if (now >= P.nextGaze) {
      var W = (global.innerWidth || 1280), H = (global.innerHeight || 720);
      var faceCx = stripLeft + P.x + sw / 2;
      var faceCy = stripTop + stripH / 2;
      var px = null, py = null;
      if (parkBox && parkRect) {
        px = parkRect.left + parkRect.width / 2;
        py = parkRect.top + parkRect.height / 2;
      } else if (!P.dwellGlanced && P.lastMouseT && now - P.lastMouseT > 1400 && P.mouseX) {
        px = P.mouseX; py = P.mouseY; P.dwellGlanced = true;
      } else {
        var POI = [[0.28, 0.5, 3], [0.12, 0.32, 2], [0.45, 0.72, 2], [0.9, 0.42, 2], [0.1, 0.12, 1], [0.88, 0.14, 1]];
        var totalW = 0, i;
        for (i = 0; i < POI.length; i += 1) totalW += POI[i][2];
        var roll = Math.random() * totalW;
        var poi = POI[0];
        for (i = 0; i < POI.length; i += 1) { roll -= POI[i][2]; if (roll <= 0) { poi = POI[i]; break; } }
        px = poi[0] * W; py = poi[1] * H;
      }
      if (px !== null) {
        LOS.ui._gaze = {
          x: Math.max(-1, Math.min(1, (px - faceCx) / (W * 0.45))),
          y: Math.max(-1, Math.min(1, (py - faceCy) / (H * 0.45)))
        };
      }
      P.nextGaze = now + 900 + Math.random() * 1700;
      LOS.ui.renderPrinceFace(now);
    }

    // --- фразы рядом с лицом: печатная машинка, обучение по украденным файлам (v1.1.8.3) ---
    var phraseEl = LOS.ui.princePhraseEl;
    if (phraseEl) {
      if (!P.phrase && P.phraseQueue.length) {
        P.phrase = { text: P.phraseQueue.shift(), shown: 0, done: false, nextAt: now, holdUntil: 0 };
      }
      if (P.phrase) {
        if (!P.phrase.done && now >= P.phrase.nextAt) {
          P.phrase.shown += 1;
          P.phrase.nextAt = now + 30;
          if (P.phrase.shown >= P.phrase.text.length) {
            P.phrase.done = true;
            P.phrase.holdUntil = now + 4200 + Math.random() * 2600;
          }
        }
        if (P.phrase.done && now >= P.phrase.holdUntil) {
          P.phrase = null;
          phraseEl.textContent = '';
          P.nextIdlePhrase = now + 18000 + Math.random() * 22000;
        } else {
          phraseEl.textContent = P.phrase.text.substring(0, P.phrase.shown) + (P.phrase.done ? '' : '▌');
        }
      } else if (now >= P.nextIdlePhrase) {
        var poolNow = (DATA.ui.prince.phrases && DATA.ui.prince.phrases['l' + princePhraseLevel(princeStolenCount())]) || [];
        if (poolNow.length) LOS.ui.princeSay(poolNow[Math.floor(Math.random() * poolNow.length)]);
        P.nextIdlePhrase = now + 18000 + Math.random() * 22000;
      }
    }

    // плавное приближение — Князь не телепортируется
    var dx = P.tx - P.x;
    if (Math.abs(dx) > 0.4) {
      P.x += dx * 0.045;
      if (P.x < 0) P.x = 0;
      if (P.x > maxTx) P.x = maxTx;
      LOS.ui.princeOffsetX = Math.round(P.x);
      try { slot.style.transform = 'translateX(' + Math.round(P.x) + 'px)'; } catch (err3) {}
    }
  };

  // Наблюдение за важным: взлом/дуэль — Князь придвигается к стороне узла и смотрит ~5 с
  function princeSeekFrac(node, holdMs, nowArg) {
    var P = LOS.ui._prince;
    if (!P || !node || !LOS.ui.camera || !LOS.ui.canvas) return;
    try {
      var rect = LOS.ui.canvas.getBoundingClientRect();
      var pr = projectToScreen(node, LOS.ui.camera.viewProj, rect);
      if (!pr || !rect.width) return;
      P.seekFrac = Math.max(0, Math.min(1, pr.x / rect.width));
      var now = (typeof nowArg === 'number' && isFinite(nowArg)) ? nowArg : ((global.performance && global.performance.now) ? global.performance.now() : Date.now());
      P.seekUntil = now + (holdMs || 5000);
    } catch (err) { /* Князь пусть бродит */ }
  }
  function princeSeek(nodeId) {
    var node = LOS.state.nodes[nodeId];
    if (node) princeSeekFrac(node, 5000);
  }
  LOS.bus.on('capture:start', function (p) { if (p && p.nodeId) princeSeek(p.nodeId); });
  LOS.bus.on('av:open', function (nodeId) { if (nodeId) princeSeek(nodeId); });

  // --- фразы и вспышки эмоций Князя (v1.1.8.3) ---
  function princeStolenCount() {
    var u = (LOS.state && LOS.state.stealUsed) || {};
    var n = 0;
    Object.keys(u).forEach(function (k) { if (u[k]) n += 1; });
    return n;
  }
  function princePhraseLevel(n) { return n >= 7 ? 3 : (n >= 3 ? 2 : (n >= 1 ? 1 : 0)); }
  function pickPhrase(group) {
    var r = DATA.ui.prince.phrases && DATA.ui.prince.phrases.reactions && DATA.ui.prince.phrases.reactions[group];
    if (!r || !r.length) return null;
    return r[Math.floor(Math.random() * r.length)];
  }
  LOS.ui.princeSay = function (text) {
    var P = LOS.ui._prince;
    if (!P || !text) return;
    if (!P.phraseQueue) P.phraseQueue = [];
    P.phraseQueue.push(String(text));
  };
  function princeFlash(mood, ms) {
    var P = LOS.ui._prince;
    if (!P) return;
    P.flashMood = mood;
    P.flashUntil = ((global.performance && global.performance.now) ? global.performance.now() : Date.now()) + (ms || 2000);
  }
  LOS.bus.on('capture:done', function () { princeFlash('triumph', 2600); LOS.ui.princeSay(pickPhrase('capture')); });
  LOS.bus.on('node:lost', function () { princeFlash('av', 2200); LOS.ui.princeSay(pickPhrase('lost')); });
  LOS.bus.on('file:stolen', function () {
    var P = LOS.ui._prince;
    if (!P) return;
    var lvl = princePhraseLevel(princeStolenCount());
    if (lvl > P.phraseLevel) {
      P.phraseLevel = lvl;
      var up = DATA.ui.prince.phrases.learnUp && DATA.ui.prince.phrases.learnUp[lvl];
      if (up) LOS.ui.princeSay(up);
    }
    LOS.ui.princeSay(pickPhrase('steal'));
  });
  LOS.bus.on('av:open', function () { LOS.ui.princeSay(pickPhrase('avopen')); });
  LOS.bus.on('av:win', function () { princeFlash('triumph', 2600); LOS.ui.princeSay(pickPhrase('avwin')); });
  LOS.bus.on('module:install', function () { princeFlash('triumph', 2400); LOS.ui.princeSay(pickPhrase('evo')); });
  LOS.bus.on('card:stolen', function () { princeFlash('curious', 2000); LOS.ui.princeSay(pickPhrase('card')); });
  LOS.bus.on('bank:owned', function () { princeFlash('triumph', 2600); LOS.ui.princeSay(pickPhrase('bankowned')); });
  LOS.bus.on('bank:locked', function () { princeFlash('av', 2200); LOS.ui.princeSay(pickPhrase('banklocked')); });
  LOS.bus.on('ransom:hang', function () { princeFlash('triumph', 2400); LOS.ui.princeSay(pickPhrase('ransom')); });
  LOS.bus.on('av:updated', function () { princeFlash('av', 2200); LOS.ui.princeSay(pickPhrase('avupdate')); });
  LOS.bus.on('av:dispatchwin', function () { princeFlash('triumph', 2600); LOS.ui.princeSay(pickPhrase('dispatchwin')); });
  LOS.bus.on('node:lost', function (nodeId) {
    if (nodeId === 'ISP-1') { LOS.addLog(DATA.logMessages.providerLost); if (LOS.setNews) LOS.setNews(DATA.logMessages.providerLost); }
    refreshAvAlert();
  });

  // Легенда: клик пульсирует подписи совпадающих узлов и выбирает первый (v1.1.6)
  function legendPulse(kind, id) {
    var hit = [];
    var first = null;
    Object.keys(LOS.state.nodes).forEach(function (nid) {
      var n = LOS.state.nodes[nid];
      var ok = false;
      if (kind === 'kind') ok = n.kind === id;
      else if (id === 'owned') ok = n.owned && !n.lost;
      else if (id === 'free') ok = !n.owned && !n.lost && !n.hidden && n.visible;
      else if (id === 'capturing') ok = !!n.capturing;
      else if (id === 'lost') ok = !!n.lost;
      if (!ok) return;
      if (!first) first = nid;
      var lbl = LOS.ui.labels && LOS.ui.labels[nid];
      if (lbl) { lbl.classList.add('is-legend-pulse'); hit.push(lbl); }
    });
    if (first) LOS.ui.selectedNodeId = first;
    if (hit.length) {
      global.setTimeout(function () {
        hit.forEach(function (l) { l.classList.remove('is-legend-pulse'); });
      }, 1600);
    }
    LOS.bus.emit('state:change');
  }

  // МАЙНИНГ-КОНТУР: платная установка (цена от мощности узла); снятие бесплатно.
  function toggleMiner(nodeId) {
    var node = LOS.state.nodes[nodeId];
    if (!node || !node.owned || node.lost) return;
    if (LOS.minerInstalled(nodeId)) {
      LOS.removeMiner(nodeId);
      if (LOS.ui.machinePanel) renderMachineBody(nodeId);
      LOS.bus.emit('state:change');
      if (LOS.audio) LOS.audio.sfx('click', 0.3);
    } else if (LOS.installMiner(nodeId)) {
      if (LOS.audio) LOS.audio.sfx('inject', 0.3);
      runInstallAnim(nodeId);
      LOS.bus.emit('state:change');
    } else if (LOS.ui.machinePanel) {
      renderMachineBody(nodeId); // не хватило CPU — журнал уже сказал
    }
  }

  // Установка контура: поток символов в консоли панели (v1.1.6)
  function runInstallAnim(nodeId) {
    var body = LOS.ui.machinePanel && LOS.ui.machinePanel.querySelector('#machine-body');
    var host = body && body.querySelector('#machine-install-anim');
    if (!host) { renderMachineBody(nodeId); return; }
    host.style.display = 'block';
    var seed = 12345;
    function rnd() { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed / 0x7fffffff; }
    var lines = ['> miner_core.sys — инициализация контура...'];
    for (var i = 0; i < 7; i += 1) {
      var row = '';
      for (var j = 0; j < 3; j += 1) {
        var hex = Math.floor(rnd() * 65535).toString(16).toUpperCase();
        while (hex.length < 4) hex = '0' + hex;
        row += '0x' + hex + '  ';
      }
      lines.push('> ' + row + (rnd() > 0.5 ? 'OK' : '....'));
    }
    lines.push('> OK: контур активен, можно нагружать CPU');
    var idx = 0;
    host.textContent = '';
    var timer = global.setInterval(function () {
      host.textContent = lines.slice(0, idx + 1).join('\n');
      idx += 1;
      if (LOS.audio) LOS.audio.sfx('typing', 0.22); // v1.1.12 (П-5): код вписывается со звуком
      if (idx >= lines.length) {
        global.clearInterval(timer);
        if (LOS.audio) LOS.audio.sfx('success', 0.45);
        renderMachineBody(nodeId);
      }
    }, 110);
  }

  // Строка статуса: LOST / OFFLINE / ONLINE. Причину и срок возврата не показываем (v1.1.8.4).
  function machineStatus(node) {
    var M = DATA.ui.machine;
    if (node.lost) return 'LOST';
    if (node.offline) return M.offline;
    return node.quiet > 0 ? M.quiet : 'ONLINE';
  }

  // Открытая панель не должна показывать устаревший срок или статус.
  function refreshMachineStatus(rerender) {
    var panel = LOS.ui.machinePanel;
    var nodeId = LOS.ui.machineNodeId;
    if (!panel || !nodeId || !panel.classList.contains('is-open')) return;
    var node = LOS.state.nodes[nodeId];
    var cell = panel.querySelector('#machine-status');
    if (rerender && LOS.ui._rangeDrag) { if (cell) cell.textContent = machineStatus(node); return; } // v1.1.19: не сносить ползунок под курсором во время драга
    if (rerender) renderMachineBody(nodeId);
    else if (cell) cell.textContent = machineStatus(node);
  }
  // v1.2.0: заметное предупреждение об атаке AV — чип с обратным отсчётом (клик → диспетчер)
  function refreshAvAlert() {
    var doc = global.document;
    var el = LOS.ui.avAlertEl;
    if (!el) {
      el = doc.createElement('div');
      el.className = 'av-alert';
      el.id = 'av-alert';
      el.style.display = 'none';
      doc.body.appendChild(el);
      LOS.ui.avAlertEl = el;
      el.addEventListener('click', function () {
        var t = LOS.ui.avAlertTarget;
        if (t && LOS.ui.openDispatcher) LOS.ui.openDispatcher(t);
      });
    }
    var worst = null, worstId = null;
    Object.keys(LOS.state.nodes).forEach(function (id) {
      var n = LOS.state.nodes[id];
      var cd = (n.countdownSec !== null && n.countdownSec !== undefined) ? n.countdownSec : (n.countdown > 0 ? n.countdown * 7 : null);
      if (n.owned && !n.lost && cd !== null && cd > 0 && (worst === null || cd < worst)) { worst = cd; worstId = id; }
    });
    if (worstId) {
      LOS.ui.avAlertTarget = worstId;
      el.textContent = '⚠ AV-АТАКА: ' + worstId + ' — отчёт ' + Math.max(1, Math.round(worst)) + ' сек. [ДИСПЕТЧЕР]';
      el.style.display = 'block';
      el.classList.add('av-alert--blink');
    } else { el.style.display = 'none'; el.classList.remove('av-alert--blink'); LOS.ui.avAlertTarget = null; }
    if (LOS.ui.labels) {
      Object.keys(LOS.state.nodes).forEach(function (lid) {
        var ln = LOS.state.nodes[lid];
        var lab = LOS.ui.labels[lid];
        if (!lab || !lab.classList) return;
        var lcd = (ln.countdownSec !== null && ln.countdownSec !== undefined) ? ln.countdownSec : (ln.countdown > 0 ? ln.countdown * 7 : null);
        if (ln.owned && !ln.lost && lcd !== null && lcd > 0) lab.classList.add('node-attacked');
        else lab.classList.remove('node-attacked');
      });
    } // v1.2.0 п.7: красное мигание подписи узла под атакой
    if (!LOS.ui._avPulseTimer) {
      LOS.ui._avPulseTimer = global.setInterval(function () {
        if (!LOS.state || !LOS.state.nodes || LOS.state.screen !== 'game' || LOS.state.paused) return;
        Object.keys(LOS.state.nodes).forEach(function (id) {
          var n = LOS.state.nodes[id];
          if (n.owned && !n.lost && ((n.countdownSec !== null && n.countdownSec !== undefined && n.countdownSec > 0) || n.countdown > 0)) {
            if (LOS.ui.scene && LOS.settings.anims !== false) LOS.ui.scene.spawnNoticePulse(n.x, n.y, n.z, 26);
          }
        });
      }, 600);
    }
  }
  LOS.ui.refreshAvAlert = refreshAvAlert;
  LOS.bus.on('av:dispatchwin', function () { refreshAvAlert(); });
  LOS.bus.on('node:lost', function () { refreshAvAlert(); });
  LOS.bus.on('tick', function () {
    refreshMachineStatus(false);
    refreshAvAlert();
    var minCd = 0;
    Object.keys(LOS.state.nodes).forEach(function (id) {
      var n = LOS.state.nodes[id];
      if (n.owned && !n.lost && n.countdown > 0) {
        if (!minCd || n.countdown < minCd) minCd = n.countdown;
        if (LOS.ui.scene && LOS.settings.anims !== false) LOS.ui.scene.spawnNoticePulse(n.x, n.y, n.z, 26); // красная пульсация узла под атакой
      }
    });
    if (minCd > 0 && minCd <= 5 && LOS.audio) LOS.audio.sfx('notice', 0.35); // эскалация
  });
  LOS.bus.on('node:offline', function (p) { if (p.nodeId === LOS.ui.machineNodeId) refreshMachineStatus(true); });
  LOS.bus.on('node:online', function (p) { if (p.nodeId === LOS.ui.machineNodeId) refreshMachineStatus(true); });

  var _sliderSfxAt = 0;
  function sliderSfx(val) {
    var now = Date.now();
    if (now - _sliderSfxAt < 45) return; // троттлинг: звук не чаще чем раз в 45 мс
    _sliderSfxAt = now;
    if (LOS.audio) LOS.audio.sfx('slider', 0.22, { freq: 480 + Math.max(0, Math.min(100, Number(val) || 0)) * 7 });
  }

  function renderMachineBody(nodeId) {
    var node = LOS.state.nodes[nodeId];
    var body = LOS.ui.machinePanel.querySelector('#machine-body');
    if (!node) return;
    if (LOS.ensureAvNode) LOS.ensureAvNode(node); // v1.1.12
    var M = DATA.ui.machine;
    var income = LOS.nodeIncome(node);
    var risk = 100 * LOS.nodeNoticeChance(node);
    var riskLevel = risk < 1 ? 'low' : (risk < 5 ? 'mid' : 'high');
    var pips = '';
    for (var i = 0; i < 6; i += 1) {
      pips += '<span class="pip' + (i < node.defense ? ' is-on' : '') + '">▮</span>';
    }
    var hasMiner = LOS.hasMiner(nodeId);
    var hasBackup = !!LOS.state.backups[nodeId];
    var status = machineStatus(node);
    var statusColor = node.lost ? '#ff4d5e' : (node.offline ? '#9aa3ab' : (node.quiet > 0 ? '#29d9ff' : '#00ff9c'));
    // --- Единая загрузка CPU (v1.1.6): один ползунок TOTAL; Сканер: ASCII-график + расписание W ---
    var cpuBlock = '';
    var scanBlock = '';
    var thPanel = LOS.thermal(node);
    if (node.owned && !node.lost && !node.hidden) {
      var bgNow = LOS.cpuBackground(nodeId);
      var wNow = LOS.wormLoad(node);
      var totalNow = Math.min(100, bgNow + wNow);
      var installedNow = LOS.minerInstalled(nodeId);
      cpuBlock = [
        '<div class="machine-drain machine-cpu">',
        '  <label>' + M.minerPct + ' <span class="machine-cpu-total-val">' + totalNow + '%</span></label>',
        '  <input type="range" id="machine-cpu-slider" min="' + bgNow + '" max="100" step="1" value="' + totalNow + '"' + (installedNow ? '' : ' disabled') + '>',
        '  <label style="margin-top:8px">Разгон CPU <span class="machine-oc-val">' + ((LOS.state.overclock || {})[nodeId] || 0) + '%</span></label>',
        '  <input type="range" id="machine-oc-slider" min="0" max="50" step="5" value="' + ((LOS.state.overclock || {})[nodeId] || 0) + '">',
        '  <div class="machine-drain-hint">Разгон: больше FLOPS (⚡ +' + Math.round((node.power || 0) * ((LOS.state.overclock || {})[nodeId] || 0)) + ' с этого ПК), но выше температура и заметность.</div>',
        '  <div class="console-scale"><span>0</span><span>25</span><span>50</span><span>75</span><span>100</span></div>',
        '  <div class="machine-drain-hint">' + M.cpuBase + ' ~' + LOS.baseOsPct(nodeId) + '% · ' + M.cpuOwner + ' ~' + LOS.ownerAvgPct(nodeId) + '% · ' + M.cpuYou + ' <b id="machine-cpu-you">' + wNow + '%</b></div>',
        '  <div class="machine-drain-hint">' + M.minerYieldLabel + ' <b id="machine-cpu-yield">' + (installedNow ? ('+' + (LOS.minerYield(nodeId) / 250).toFixed(2) + ' BTC/нед') : ('+' + LOS.minerYield(nodeId) + ' CPU/нед')) + '</b> · ' +
          M.minerRiskLabel + ' <b id="machine-cpu-risk">' + (100 * LOS.minerRisk(nodeId)).toFixed(2) + '%/нед</b></div>',
        (installedNow ? '' : '  <div class="machine-drain-hint">' + M.minerNotInstalled + '</div>'),
        '  <div id="machine-install-anim" class="machine-install-anim" style="display:none"></div>',
        '</div>'
      ].join('');
      var scanCfg = DATA.balance.activityScan;
      var hasScanMod = !!LOS.state.modules[scanCfg.hasModule];
      var profile = LOS.state.activity[nodeId] || null;
      var scanningLeft = LOS.state.scans[nodeId] || 0;
      if (!hasScanMod) {
        scanBlock = '<div class="machine-scan"><div class="machine-row"><span>' + M.scanner + '</span><b>' + M.scanNeedModule + '</b></div></div>';
      } else if (scanningLeft > 0) {
        scanBlock = '<div class="machine-scan"><div class="machine-row"><span>' + M.scanner + '</span><b>' +
          M.scanRunning.replace('{n}', String(scanningLeft)) + '</b></div></div>';
      } else if (profile) {
        var glyphs = ' ▁▂▃▄▅▆▇█';
        var aLine = '';
        for (var hb = 0; hb < 24; hb += 1) {
          var gi = Math.round(Math.max(0, Math.min(1, profile[hb])) * 7);
          aLine += glyphs.charAt(gi);
        }
        var schedNow = LOS.getMinerSchedule(nodeId) || [wNow, wNow, wNow, wNow];
        var periodLabels = [M.scanPeriod0, M.scanPeriod1, M.scanPeriod2, M.scanPeriod3];
        var periodHtml = '';
        for (var pp = 0; pp < 4; pp += 1) {
          periodHtml += '<div class="machine-drain machine-scan-period"><label>' + periodLabels[pp] +
            ' <span class="machine-scan-period-val" data-period-val="' + pp + '">' + schedNow[pp] + '%</span></label>' +
            '<input type="range" class="machine-scan-slider" data-period="' + pp + '" min="0" max="80" step="1" value="' + schedNow[pp] + '"></div>';
        }
        scanBlock = '<div class="machine-scan">' +
          '<div class="machine-row"><span>' + M.scanner + '</span><b>' + M.scanDoneLabel + '</b></div>' +
          '<pre class="machine-activity-ascii">' + aLine + '</pre>' +
          '<div class="machine-activity-scale">' + M.scanHourScale + '</div>' +
          '<div class="machine-activity-legend">Каждая колонка = 1 час дня владельца. Столбик выше — ПК активнее. Ползунки ниже задают вашу нагрузку по периодам суток.</div>' +
          periodHtml +
          '<div class="machine-drain-hint">' + M.scanWeekYield + ': <b id="machine-scan-yield">+' +
            LOS.weekMinerYield(nodeId, schedNow) + ' CPU/нед</b> · риск <b id="machine-scan-risk">+' +
            (100 * LOS.weekMinerRisk(nodeId, schedNow)).toFixed(2) + '%/нед</b></div>' +
          '<div class="machine-drain-hint">' + M.scanHint + '</div>' +
          '</div>';
      } else {
        var scanDisabled = node.offline || LOS.state.cpu < scanCfg.cost;
        scanBlock = '<div class="machine-scan"><div class="machine-row"><span>' + M.scanner + '</span><b>' +
          (node.offline ? M.scanOffline : M.scanNone) + '</b></div>' +
          '<button type="button" class="btn" id="machine-scan-start"' + (scanDisabled ? ' disabled' : '') + '>' +
          M.scanStartBtn.replace('{n}', String(scanCfg.cost)) + '</button></div>';
      }
    }
    // --- Шантаж: шифрование ценных файлов + баннер выкупа (v1.1.11) ---
    var ransomBlock = '';
    if (node.owned && !node.lost && LOS.ransomModuleInstalled && LOS.ransomModuleInstalled()) {
      var escR = LOS.util.escapeHtml;
      var rstat = (LOS.state.ransom && LOS.state.ransom[nodeId]) || null;
      var rfiles = LOS.valuableFilesFor ? LOS.valuableFilesFor(nodeId).length : 0;
      var rcdLeft = 0;
      if (LOS.state.ransomCooldown && typeof LOS.state.ransomCooldown[nodeId] === 'number') {
        rcdLeft = Math.max(0, (DATA.ransom.cooldownWeeks || 8) - (LOS.state.weekIndex - LOS.state.ransomCooldown[nodeId]));
      }
      var ownedAccs = Object.keys(LOS.state.ownedAccounts || {}).filter(function (a) {
        return LOS.state.ownedAccounts[a] && !(LOS.state.closedAccounts || {})[a];
      });
      var curOpts = Object.keys(DATA.currencies || {}).map(function (c) {
        return '<option value="' + c + '"' + (rstat && rstat.currency === c ? ' selected' : '') + '>' + c + ' — ' + escR(DATA.currencies[c].name) + ' (×' + DATA.currencies[c].rate + ')</option>';
      }).join('');
      var accOpts = ownedAccs.map(function (a) {
        return '<option value="' + escR(a) + '"' + (rstat && rstat.account === a ? ' selected' : '') + '>' + escR(a) + '</option>';
      }).join('');
      var hangForm = '<div class="machine-ransom-form">' +
        '<label>Сумма выкупа <input type="number" id="ransom-amount" min="1" step="1" value="' + (rstat && rstat.amount ? rstat.amount : 5000) + '"></label>' +
        '<label>Валюта <select id="ransom-currency">' + curOpts + '</select></label>' +
        '<label>Счёт получения <select id="ransom-account">' + accOpts + '</select></label>' +
        '<button type="button" class="btn" id="ransom-hang"' + (ownedAccs.length ? '' : ' disabled') + '>' + (rstat && rstat.amount ? 'Перевесить баннер' : 'Повесить баннер') + '</button>' +
        (ownedAccs.length ? '' : '<div class="machine-drain-hint">Сначала возьми счёт в банке</div>') +
        (rstat && rstat.amount ? '<div class="machine-ransom-banner">' + escR(LOS.ransomBannerText(nodeId)) + '</div>' : '') +
        '</div>';
      if (rstat) {
        ransomBlock = '<div class="machine-ransom"><div class="machine-row"><span>Шантаж</span><b>данные зашифрованы (' + rfiles + ' файл.)</b></div>' + hangForm + '</div>';
      } else {
        ransomBlock = '<div class="machine-ransom"><div class="machine-row"><span>Шантаж</span><b>ценных файлов: ' + rfiles + '</b></div>' +
          '<button type="button" class="btn" id="ransom-encrypt"' + (!rfiles || rcdLeft > 0 || !ownedAccs.length ? ' disabled' : '') + '>Зашифровать ценные данные</button>' +
          (!ownedAccs.length ? '<div class="machine-drain-hint">Сначала возьми счёт в банке — без счёта шифрование невозможно: некуда получать выкуп</div>' :
            (!rfiles ? '<div class="machine-drain-hint">На этом ПК нет ценных файлов — шифровать нечего</div>' :
            (rcdLeft > 0 ? '<div class="machine-drain-hint">Повторное шифрование через ' + rcdLeft + ' нед.</div>' : ''))) +
          hangForm + '</div>';
      }
    }
    // --- Умный AV: обратный отчёт + вход в диспетчер (v1.1.12) ---
    var avBlock = '';
    var cdSec = (node.countdownSec !== null && node.countdownSec !== undefined) ? node.countdownSec : (node.countdown > 0 ? node.countdown * 7 : 0);
    if (node.owned && !node.lost && cdSec > 0) {
      avBlock = '<div class="machine-avcount"><div class="machine-row"><span>Обратный отчёт AV</span><b class="machine-avcount-num">' + Math.max(1, Math.round(cdSec)) + ' сек.</b></div>' +
        '<button type="button" class="btn" id="machine-dispatcher">Диспетчер задач (маскировка)</button>' +
        '<div class="machine-drain-hint">Отчёт идёт в реальном времени и дойдёт до нуля — копия будет удалена. Откройте диспетчер и переживите 3 прохода скана. Пауза и открытый диспетчер останавливают отсчёт.</div></div>';
    }
    if (!ransomBlock && node.owned && !node.lost) {
      ransomBlock = '<div class="machine-ransom machine-ransom-hint"><div class="machine-row"><span>Шантаж</span><b>нужен модуль</b></div>' +
        '<div class="machine-drain-hint">Инъекция «Выкуп: шифрование и баннеры» — раздел «Манипуляция» в Эволюции (950 CPU). После покупки здесь появятся шифрование ценных файлов и баннер выкупа.</div></div>';
    }
    var lostHint = '';
    if (node.lost && node.kind === 'isp') {
      lostHint = '<div class="machine-losthelp"><div class="machine-row"><span>Провайдер потерян</span><b>как вернуть</b></div>' +
        '<div class="machine-drain-hint">1) Уровень взлома: у Князя ' + LOS.hackLevel() + ' из нужных ' + node.hackReq + ' — прокачайте заражением. ' +
        '2) Кулдаун сервера после прорыва AV: ' + (LOS.state.avCooldown > 0 ? 'осталось ' + LOS.state.avCooldown + ' нед.' : 'закончился') + '. ' +
        '3) Дождитесь конца кулдауна и нажмите «Восстановить» ниже (или клик по узлу на карте). Копии на соседних машинах продолжают работать.</div></div>';
    }
    var bodyHtml = [
      '<div class="machine-grid">',
      '  <div class="machine-svg-wrap">', svgSchema(node.kind, nodeId), '</div>',
      '  <div class="machine-stats">',
      '    <div class="machine-row"><span>' + M.power + '</span><b>' + node.power + '</b></div>',
      '    <div class="machine-row"><span>' + M.drain + '</span><b>' + LOS.wormLoad(node) + '%</b></div>',
      '    <div class="machine-row"><span>' + M.income + '</span><b>' + income + '</b></div>',
      '    <div class="machine-row"><span>' + M.defense + '</span><span class="machine-pips">' + pips + ' <b class="machine-level">' + M.defenseLevel + ' ' + node.hackReq + '</b></span></div>',
      '    <div class="machine-row"><span>' + M.risk + '</span><b id="machine-risk-val" class="machine-risk-' + riskLevel + '">' + risk.toFixed(2) + '%/нед</b></div>',
      '    <div class="machine-row"><span>' + M.avStatus + '</span><b id="machine-status" style="color:' + statusColor + '">' + status + '</b></div>',
      '    <div class="machine-row"><span>' + M.miner + '</span><b>' + (hasMiner ? M.minerRowOn.replace('{w}', String(LOS.wormLoad(node))) : '—') + '</b></div>',
      '    <div class="machine-row"><span>' + M.cpuTemp + '</span><b id="machine-temp-val">' + thPanel.temp + '°C</b></div>',
      '    <div class="machine-row"><span>' + M.cpuFan + '</span><b id="machine-fan-val">' + (thPanel.fanActive ? M.cpuFanOn.replace('{n}', String(thPanel.fanRpm)) : M.cpuFanPassive) + '</b></div>',
      '    <div class="machine-row"><span>' + M.backup + '</span><b>' + (hasBackup ? M.backupYes : M.backupNo) + '</b></div>',
      (node.owned && !node.lost ? '    <div class="machine-row"><span>Базы AV</span><b>v' + (node.avDbVersion || 1) + (cdSec > 0 ? ' · отчёт: ' + Math.max(1, Math.round(cdSec)) + ' сек.' : '') + '</b></div>' : ''),
      (node.offline ? '    <div class="machine-offline">' + M.offline + '<br>' + M.offlineHint + '</div>' : ''),
      (LOS.throttleActive() ? '    <div class="machine-offline">' + M.throttled.replace('{n}', String(DATA.balance.throttle.incomeMult)) + '</div>' : ''),
      '  </div>',
      '</div>',
      cpuBlock,
      scanBlock,
      ransomBlock,
      avBlock,
      lostHint,
      '<div class="machine-actions">',
      '  <button type="button" class="btn" id="machine-terminal"' + (node.offline || node.lost ? ' disabled' : '') + '>Открыть терминал</button>',
      '  <button type="button" class="btn" id="machine-mark"' + ((node.lost || (!hasMiner && LOS.state.cpu < LOS.minerInstallCost(nodeId))) ? ' disabled' : '') + '>' +
        (hasMiner ? M.minerOff : M.minerInstallBtn.replace('{c}', String(LOS.minerInstallCost(nodeId)))) + '</button>',
      (node.lost && hasBackup ? '  <button type="button" class="btn" id="machine-restore">' +
        M.backupRestore.replace('{n}', String(DATA.balance.backup.restoreCost)) + '</button>' :
        (!node.lost && !hasBackup ? '  <button type="button" class="btn" id="machine-backup">' +
          M.backupBuy.replace('{n}', String(DATA.balance.backup.cost)) + '</button>' : '')),
      '</div>',
      '<div class="machine-hint">' + M.minerHint + '</div>'
    ].join('');
    body.innerHTML = bodyHtml;
    Array.prototype.forEach.call(body.querySelectorAll('input[type="range"]'), paintRange);
    // Единая загрузка CPU: ползунок TOTAL — доход/риск/температура пересчитываются живьём
    var ocSlider = body.querySelector('#machine-oc-slider');
    if (ocSlider) {
      ocSlider.addEventListener('input', function () {
        paintRange(ocSlider);
        var ocV = LOS.setOverclock(nodeId, Number(ocSlider.value));
        var ocVal = body.querySelector('.machine-oc-val');
        if (ocVal) ocVal.textContent = ocV + '%';
        var thNow2 = LOS.thermal(node);
        var tEl3 = body.querySelector('#machine-temp-val'); if (tEl3) tEl3.textContent = thNow2.temp + '°C';
        var fEl3 = body.querySelector('#machine-fan-val'); if (fEl3) fEl3.textContent = thNow2.fanActive ? M.cpuFanOn.replace('{n}', String(thNow2.fanRpm)) : M.cpuFanPassive;
      });
    }
    var cpuSlider = body.querySelector('#machine-cpu-slider');
    if (cpuSlider) {
      cpuSlider.addEventListener('input', function () {
        paintRange(cpuSlider);
        sliderSfx(cpuSlider.value); // v1.1.12 (П-6)
        if (!LOS.minerInstalled(nodeId)) return;
        var bg = LOS.cpuBackground(nodeId);
        var w = Math.round(Math.max(0, Math.min(DATA.balance.miner.maxW, Number(cpuSlider.value) - bg)));
        node.drain = w;
        if (LOS.state.minerSchedule[nodeId]) { delete LOS.state.minerSchedule[nodeId]; LOS.save(); }
        var totalVal = body.querySelector('.machine-cpu-total-val');
        if (totalVal) totalVal.textContent = Math.min(100, bg + w) + '%';
        var youEl = body.querySelector('#machine-cpu-you');
        if (youEl) youEl.textContent = w + '%';
        var yEl = body.querySelector('#machine-cpu-yield');
        if (yEl) yEl.textContent = '+' + (LOS.minerYield(nodeId) / 250).toFixed(2) + ' BTC/нед'; // v1.3.0: майнер → BTC
        var rEl = body.querySelector('#machine-cpu-risk');
        if (rEl) rEl.textContent = (100 * LOS.minerRisk(nodeId)).toFixed(2) + '%/нед';
        var th2 = LOS.thermal(node);
        var tEl = body.querySelector('#machine-temp-val');
        if (tEl) tEl.textContent = th2.temp + '°C';
        var fEl = body.querySelector('#machine-fan-val');
        if (fEl) fEl.textContent = th2.fanActive ? M.cpuFanOn.replace('{n}', String(th2.fanRpm)) : M.cpuFanPassive;
        var r = 100 * LOS.nodeNoticeChance(node);
        var lvl = r < 1 ? 'low' : (r < 5 ? 'mid' : 'high');
        var riskEl = body.querySelector('#machine-risk-val');
        if (riskEl) {
          riskEl.textContent = r.toFixed(2) + '%/нед';
          riskEl.className = 'machine-risk-' + lvl;
        }
        LOS.bus.emit('state:change');
      });
    }
    var scanBtn = body.querySelector('#machine-scan-start');
    if (scanBtn) scanBtn.addEventListener('click', function () {
      if (LOS.startActivityScan(nodeId)) renderMachineBody(nodeId);
    });
    var encBtn = body.querySelector('#ransom-encrypt');
    if (encBtn) encBtn.addEventListener('click', function () {
      if (LOS.ransomEncrypt(nodeId)) renderMachineBody(nodeId);
    });
    var dispBtn = body.querySelector('#machine-dispatcher');
    if (dispBtn) dispBtn.addEventListener('click', function () { if (LOS.ui.openDispatcher) LOS.ui.openDispatcher(nodeId); });
    var hangBtn = body.querySelector('#ransom-hang');
    if (hangBtn) hangBtn.addEventListener('click', function () {
      var amtEl = body.querySelector('#ransom-amount');
      var curEl = body.querySelector('#ransom-currency');
      var accEl = body.querySelector('#ransom-account');
      if (LOS.ransomHang(nodeId, amtEl ? amtEl.value : 0, curEl ? curEl.value : 'RUB', accEl ? accEl.value : null)) renderMachineBody(nodeId);
    });
    var scanSliders = body.querySelectorAll('.machine-scan-slider');
    var scanVals = body.querySelectorAll('.machine-scan-period-val');
    if (scanSliders.length) {
      Array.prototype.forEach.call(scanSliders, function (sl) {
        sl.addEventListener('input', function () {
          paintRange(sl);
          sliderSfx(sl.value); // v1.1.12 (П-6)
          var vals = [0, 0, 0, 0];
          Array.prototype.forEach.call(scanSliders, function (s2) {
            vals[Number(s2.getAttribute('data-period'))] = Number(s2.value);
          });
          Array.prototype.forEach.call(scanVals, function (pv) {
            var pi = Number(pv.getAttribute('data-period-val'));
            pv.textContent = vals[pi] + '%';
          });
          LOS.setMinerSchedule(nodeId, vals);
          var sy = body.querySelector('#machine-scan-yield');
          if (sy) sy.textContent = '+' + LOS.weekMinerYield(nodeId, vals) + ' CPU/нед';
          var sr = body.querySelector('#machine-scan-risk');
          if (sr) sr.textContent = '+' + (100 * LOS.weekMinerRisk(nodeId, vals)).toFixed(2) + '%/нед';
          var avgW = Math.round((vals[0] + vals[1] + vals[2] + vals[3]) / 4);
          var ms = body.querySelector('#machine-cpu-slider');
          if (ms) { ms.value = Math.min(100, LOS.cpuBackground(nodeId) + avgW); paintRange(ms); }
          var mv = body.querySelector('.machine-cpu-total-val');
          if (mv) mv.textContent = Math.min(100, LOS.cpuBackground(nodeId) + avgW) + '%';
          var my = body.querySelector('#machine-cpu-you');
          if (my) my.textContent = avgW + '%';
        });
      });
    }
    var terminalBtn = body.querySelector('#machine-terminal');
    if (terminalBtn) terminalBtn.addEventListener('click', function () { LOS.terminal.open(nodeId); });
    var backupBtn = body.querySelector('#machine-backup');
    if (backupBtn) backupBtn.addEventListener('click', function () {
      if (LOS.buyBackup(nodeId)) renderMachineBody(nodeId);
    });
    var restoreBtn = body.querySelector('#machine-restore');
    if (restoreBtn) restoreBtn.addEventListener('click', function () {
      if (LOS.restoreBackup(nodeId)) renderMachineBody(nodeId);
    });
    var markBtnEl = body.querySelector('#machine-mark');
    if (markBtnEl) markBtnEl.addEventListener('click', function () { toggleMiner(nodeId); });
    // VFX: искры дренажа ≥25
    if (node.drain >= 25 && LOS.ui.scene && LOS.settings.anims !== false) {
      LOS.ui.scene.spawnDrainSparks(node.x, node.y, node.z, 26);
    }
  }

  function svgSchema(kind, nodeId) {
    var isServer = (kind === 'isp' || kind === 'bank' || kind === 'switch');
    if (isServer) {
      var units = '';
      for (var u = 0; u < 6; u += 1) {
        var uy = 14 + u * 21;
        units += '<rect x="58" y="' + uy + '" width="104" height="17" fill="#101a20" stroke="#2f6f8f"/>'
          + '<circle class="srv-light" cx="70" cy="' + (uy + 8) + '" r="3" fill="#3fd27a"/>'
          + '<circle class="srv-light srv-light--amber" cx="82" cy="' + (uy + 8) + '" r="3" fill="#ffb020"/>'
          + '<rect x="94" y="' + (uy + 4) + '" width="52" height="3" fill="#1d3a47"/>'
          + '<rect x="94" y="' + (uy + 9) + '" width="36" height="3" fill="#1d3a47"/>'
          + '<rect x="94" y="' + (uy + 13) + '" width="44" height="2" fill="#162a35"/>';
      }
      return '<svg class="machine-svg machine-svg--server" viewBox="0 0 220 152" xmlns="http://www.w3.org/2000/svg">'
        + '<rect x="50" y="6" width="120" height="134" rx="5" fill="#0a1418" stroke="#00ff9c" stroke-width="2.5"/>'
        + units
        + '<rect x="58" y="140" width="10" height="6" fill="#2f6f8f"/><rect x="152" y="140" width="10" height="6" fill="#2f6f8f"/>'
        + '<text x="110" y="150" text-anchor="middle" fill="#57a982" font-size="9" font-family="monospace">' + (nodeId || 'SERVER') + '</text></svg>';
    }
    // v1.2.0: CRT перерисован по референсу — глубокий корпус, экран с кодом и прогрессом,
    // ряд кнопок, системный блок с флоппи-дисководом, широкая клавиатура с нампадом, мышь с кабелем
    var keys = '';
    for (var r = 0; r < 3; r++) {
      for (var c = 0; c < 14; c++) keys += '<rect x="' + (38 + c * 9) + '" y="' + (122 + r * 6) + '" width="7" height="4" fill="#1d3a47"/>';
    }
    var pad = '';
    for (var pr = 0; pr < 3; pr++) {
      for (var pc2 = 0; pc2 < 3; pc2++) pad += '<rect x="' + (172 + pc2 * 9) + '" y="' + (122 + pr * 6) + '" width="7" height="4" fill="#1d3a47"/>';
    }
    return [
      '<svg class="machine-svg machine-svg--pc" viewBox="0 0 220 154" xmlns="http://www.w3.org/2000/svg">',
      '  <polygon points="46,10 178,10 190,22 190,96 178,104 46,104 38,94 38,22" fill="#0d1a20" stroke="#00ff9c" stroke-width="2.5"/>',
      '  <polygon points="178,10 190,22 190,96 178,104" fill="#081118" stroke="#1d5c40"/>',
      '  <rect x="50" y="20" width="122" height="66" rx="10" fill="#04140d" stroke="#29d9ff" stroke-width="1.5"/>',
      '  <text x="58" y="36" fill="#3fd27a" font-size="8" font-family="monospace">&gt;C:\\worm.exe</text>',
      '  <text x="58" y="48" fill="#29d9ff" font-size="8" font-family="monospace">infection OK</text>',
      '  <rect x="58" y="58" width="70" height="5" fill="#1d3a47"/><rect x="58" y="58" width="49" height="5" fill="#3fd27a"/>',
      '  <rect x="58" y="68" width="70" height="5" fill="#1d3a47"/><rect x="58" y="68" width="28" height="5" fill="#ffb020"/>',
      '  <rect class="pc-cursor" x="58" y="76" width="7" height="5" fill="#00ff9c"/>',
      '  <rect x="52" y="90" width="8" height="6" fill="#1d3a47"/><rect x="64" y="90" width="8" height="6" fill="#1d3a47"/>',
      '  <circle cx="168" cy="93" r="2.5" fill="#3fd27a"/>',
      '  <rect x="48" y="106" width="126" height="12" fill="#0d1a20" stroke="#2f6f8f"/>',
      '  <rect x="56" y="110" width="34" height="4" fill="#1d3a47"/><rect x="56" y="110" width="14" height="4" fill="#29d9ff"/>',
      '  <circle cx="164" cy="112" r="2.5" fill="#ffb020"/>',
      '  <polygon points="34,120 168,120 178,140 24,140" fill="#0a1418" stroke="#29d9ff" stroke-width="1.5"/>',
      '  ' + keys,
      '  <rect x="70" y="136" width="62" height="4" fill="#1d3a47"/>',
      '  ' + pad,
      '  <path d="M186 138 C 200 128, 204 118, 200 108" fill="none" stroke="#29d9ff" stroke-width="1.5"/>',
      '  <ellipse cx="190" cy="140" rx="11" ry="7" fill="#0d1a20" stroke="#b07cff" stroke-width="1.5"/>',
      '  <line x1="190" y1="133" x2="190" y2="138" stroke="#b07cff"/>',
      '  <text x="110" y="152" text-anchor="middle" fill="#57a982" font-size="9" font-family="monospace">' + (nodeId || 'PC') + '</text>',
      '</svg>'
    ].join('');
  }

  // --- панель «ЭВОЛУЦИЯ — МОДУЛИ ЯДРА» (пункт 4) -----------------------------
  // --- запуск программ: окно справа от ПК, сначала бегут строки кода (v1.2.0 п.16-18) ---
  LOS.ui.programWindowEl = null;
  function closeProgramWindow() {
    if (LOS.ui._programBootTimer) { global.clearInterval(LOS.ui._programBootTimer); LOS.ui._programBootTimer = null; }
    var progParent = null;
    if (LOS.ui.programWindowEl && LOS.ui.programWindowEl.parentNode) { progParent = LOS.ui.programWindowEl.parentNode; progParent.removeChild(LOS.ui.programWindowEl); }
    if (progParent && progParent.id === 'term-pane') progParent.innerHTML = '<pre class="term-content">Программа закрыта. Выберите файл в дереве слева.</pre>'; // v1.2.0 п.6
    LOS.ui.programWindowEl = null;
    if (LOS.ui.parkPrinceSide) LOS.ui.parkPrinceSide();
  }
  LOS.ui.closeProgramWindow = closeProgramWindow;

  // --- v1.2.0: окно финала «Господство Князя» ---
  LOS.ui.finaleModal = null;
  function openFinaleModal() {
    var doc = global.document;
    if (LOS.ui.finaleModal) LOS.ui.finaleModal.remove();
    var ownedCount = 0;
    Object.keys(LOS.state.nodes).forEach(function (id) { var n = LOS.state.nodes[id]; if (n.owned && !n.lost) ownedCount += 1; });
    var m = doc.createElement('div');
    m.className = 'modal finale-modal';
    m.innerHTML = '<div class="modal__box">' +
      '<div class="modal__head"><span class="modal__title">👑 ГОСПОДСТВО КНЯЗЯ</span>' +
      '<button type="button" class="modal__close" aria-label="Закрыть">✕</button></div>' +
      '<div class="finale-body">' +
      '<p>Все провайдеры и BANK-1 захвачены. Сеть принадлежит Тьме, Князь правит безраздельно.</p>' +
      '<div class="machine-row"><span>Дата</span><b>' + LOS.state.year + ' год, неделя ' + LOS.state.week + '</b></div>' +
      '<div class="machine-row"><span>Захвачено узлов</span><b>' + ownedCount + '</b></div>' +
      '<div class="machine-row"><span>CPU</span><b>' + Math.floor(LOS.state.cpu || 0) + '</b></div>' +
      '<div class="machine-row"><span>Деньги на своих счетах</span><b>' + Math.floor(LOS.state.money || 0) + ' ₽</b></div>' +
      '<p class="machine-drain-hint">Игра продолжается: сеть растёт, HEROLD не дремлет, а Князь всегда голоден.</p>' +
      '<button type="button" class="btn finale-continue">Продолжить игру</button>' +
      '</div></div>';
    doc.body.appendChild(m);
    m.classList.add('is-open');
    LOS.ui.finaleModal = m;
    function closeF() { m.remove(); if (LOS.ui.finaleModal === m) LOS.ui.finaleModal = null; }
    m.querySelector('.modal__close').addEventListener('click', closeF);
    m.querySelector('.finale-continue').addEventListener('click', closeF);
    if (LOS.audio) LOS.audio.sfx('success', 0.6);
  }
  LOS.bus.on('finale:win', function () { openFinaleModal(); });

  function openProgramWindow(detail) {
    var doc = global.document;
    var file = (detail && detail.file) || {};
    var nodeId = detail && detail.nodeId;
    closeProgramWindow();
    var inPane = !!(LOS.terminal && LOS.terminal.paneEl && LOS.terminal.modal && LOS.terminal.modal.classList.contains('is-open')); // v1.2.0 п.6: программа — в том же окне терминала
    var win = doc.createElement('div');
    win.className = 'program-window' + (inPane ? ' program-window--inpane' : '');
    var title = file.websearch ? 'AltaVista — поиск по WWW' : file.icq ? 'ICQ — интернет-пейджер' : (file.name || 'Программа');
    win.innerHTML = '<div class="program-window__bar"><span class="program-window__title">' + LOS.util.escapeHtml(title) + '</span>' +
      '<button type="button" class="program-window__close" aria-label="Закрыть">✕</button></div>' +
      '<pre class="program-boot"></pre><div class="program-ui" style="display:none"></div>';
    if (inPane) { LOS.terminal.paneEl.innerHTML = ''; LOS.terminal.paneEl.appendChild(win); }
    else doc.body.appendChild(win);
    LOS.ui.programWindowEl = win;
    win.querySelector('.program-window__close').addEventListener('click', function () { closeProgramWindow(); if (LOS.audio) LOS.audio.sfx('click', 0.4); });
    if (!inPane && LOS.ui.parkPrinceSide) LOS.ui.parkPrinceSide();

    var bootLines = file.websearch
      ? ['C:\\WINDOWS>AltaVista.exe', 'Подключение к altavista.digital.com ... OK', 'Индекс TurboVista: 16 000 000 страниц', 'Краулер Scooter: индекс актуален', 'Загрузка интерфейса...']
      : file.icq
        ? ['C:\\ICQ\\icq.exe', 'Подключение к пейджер-серверу ... OK', 'Авторизация UIN ... OK', 'Загрузка списка контактов...', 'Интерфейс готов.']
        : ['Запуск ' + (file.name || 'программы') + ' ...', 'Загрузка библиотек: MFC40.DLL OK', 'Инициализация интерфейса эпохи...'];
    LOS.ui._programBootTimer = null;
    var bootEl = win.querySelector('.program-boot');
    var uiEl = win.querySelector('.program-ui');
    var li = 0;
    var bootTimer = global.setInterval(function () {
      if (li < bootLines.length) {
        bootEl.textContent += bootLines[li] + '\n';
        if (LOS.audio) LOS.audio.sfx('typing', 0.35);
        li += 1; return;
      }
      global.clearInterval(bootTimer);
      LOS.ui._programBootTimer = null;
      bootEl.style.display = 'none';
      uiEl.style.display = 'block';
      if (file.websearch) renderAltaVista(uiEl);
      else if (file.icq) renderIcq(uiEl);
      else renderGenericProgram(uiEl, file);
    }, 260);
    LOS.ui._programBootTimer = bootTimer;

    function renderAltaVista(box) {
      box.innerHTML = '<div class="av-page">' +
        '<div class="av-logo">AltaVista</div>' +
        '<div class="av-sub">Поиск по Всемирной паутине · DEC · 15 декабря 1995 · простой и быстрый</div>' +
        '<form class="av-form"><input class="av-q" type="text" placeholder="ключевые слова: банк, провайдер, 1985…"><button type="submit" class="btn av-go">Найти</button></form>' +
        '<div class="av-hint">Операторы: AND OR NOT NEAR ( ) · Клик по результату откроет страницу</div>' +
        '<div class="av-results"></div><div class="av-view"></div>' +
        '<div class="av-foot">Краулер Scooter · бэкенд TurboVista (DEC Alpha) · найдено в индексной базе из 16 млн страниц</div></div>';
      var form = box.querySelector('.av-form');
      var input = box.querySelector('.av-q');
      var results = box.querySelector('.av-results');
      var view = box.querySelector('.av-view');
      form.addEventListener('submit', function (e) {
        e.preventDefault();
        var res = LOS.webSearch ? LOS.webSearch(input.value) : { hits: [], count: 0 };
        if (LOS.audio) LOS.audio.sfx('scan', 0.6);
        if (!res.hits.length) { results.innerHTML = '<div class="av-none">Ничего не найдено. Попробуйте: банк, провайдер, 1985, внимание… индекс честный, но невелик.</div>'; return; }
        var html = '<div class="av-count">Страниц похоже на запрос: ' + res.count + ' (показаны первые ' + res.hits.length + ')</div>';
        res.hits.forEach(function (h, i) {
          html += '<div class="av-hit" data-hit="' + i + '"><div class="av-hit-title">' + LOS.util.escapeHtml(h.title) + '</div>' +
            '<div class="av-hit-url">' + LOS.util.escapeHtml(h.url) + '</div><div class="av-hit-snip">' + LOS.util.escapeHtml(h.snippet) + '</div></div>';
        });
        results.innerHTML = html;
        Array.prototype.forEach.call(results.querySelectorAll('[data-hit]'), function (elw) {
          elw.addEventListener('click', function () {
            var h = res.hits[Number(elw.getAttribute('data-hit'))];
            view.innerHTML = '<div class="av-view-title">' + LOS.util.escapeHtml(h.title) + '</div><pre class="av-view-text">' + LOS.util.escapeHtml(h.text) + '</pre>';
            if (LOS.audio) LOS.audio.sfx('decode', 0.5);
          });
        });
      });
    }

    function renderIcq(box) {
      var contacts = ((DATA.icq || {}).contacts || []);
      var html = '<div class="icq-ui"><div class="icq-contacts"><div class="icq-contacts-title">Контакты (UIN-список)</div>';
      contacts.forEach(function (c, i) {
        var hiredNow = LOS.agentHired && LOS.agentHired(c.id);
        html += '<button type="button" class="icq-contact" data-contact="' + i + '">' + LOS.util.escapeHtml(c.nick) +
          '<span class="icq-role">' + LOS.util.escapeHtml(c.role) + ' · ' + c.price + ' CPU' + (hiredNow ? ' · НАНЯТ ✓' : '') + '</span></button>' +
          '<button type="button" class="icq-hire" data-hire="' + i + '">' + (hiredNow ? 'Уволить' : 'Нанять · ' + c.price + ' CPU') + '</button>';
      });
      html += '</div><div class="icq-chat"><div class="icq-peer">Выберите контакт слева. Пишите: «привет», «сколько стоит», «нужно нанять».</div>' +
        '<div class="icq-msgs"></div>' +
        '<form class="icq-form"><input class="icq-input" type="text" placeholder="Сообщение…"><button type="submit" class="btn">Отправить</button></form></div></div>';
      box.innerHTML = html;
      var peerId = null;
      var peerEl = box.querySelector('.icq-peer');
      var msgs = box.querySelector('.icq-msgs');
      var input = box.querySelector('.icq-input');
      Array.prototype.forEach.call(box.querySelectorAll('[data-hire]'), function (btn) {
        btn.addEventListener('click', function () {
          var c = contacts[Number(btn.getAttribute('data-hire'))];
          if (!c) return;
          if (LOS.agentHired && LOS.agentHired(c.id)) { if (LOS.fireAgent) LOS.fireAgent(c.id); }
          else if (LOS.hireAgent) { LOS.hireAgent(c.id); }
          if (LOS.audio) LOS.audio.sfx('success', 0.5);
          renderIcq(box);
        });
      });
      Array.prototype.forEach.call(box.querySelectorAll('[data-contact]'), function (btn) {
        btn.addEventListener('click', function () {
          var c = contacts[Number(btn.getAttribute('data-contact'))];
          peerId = c.id;
          peerEl.textContent = c.nick + ' · ' + c.role;
          msgs.innerHTML = '';
          if (LOS.audio) LOS.audio.sfx('click', 0.4);
        });
      });
      box.querySelector('.icq-form').addEventListener('submit', function (e) {
        e.preventDefault();
        if (!peerId) { peerEl.textContent = 'Сначала выберите контакт слева.'; return; }
        var txt = input.value.trim();
        if (!txt) return;
        msgs.innerHTML += '<div class="icq-msg icq-msg--me">Вы: ' + LOS.util.escapeHtml(txt) + '</div>';
        input.value = '';
        var reply = LOS.icqChat ? LOS.icqChat(peerId, txt) : '…';
        global.setTimeout(function () {
          msgs.innerHTML += '<div class="icq-msg icq-msg--peer">' + LOS.util.escapeHtml(reply || '…') + '</div>';
          msgs.scrollTop = msgs.scrollHeight;
          if (LOS.audio) LOS.audio.sfx('notice', 0.5);
        }, 450);
      });
    }

    function renderGenericProgram(box, f) {
      var lines = (f.content || []).join('\n');
      box.innerHTML = '<div class="prog-generic"><div class="prog-generic__title">' + LOS.util.escapeHtml(f.name || 'Программа') + '</div>' +
        '<pre class="prog-generic__text">' + LOS.util.escapeHtml(lines || 'Пустой модуль эпохи Windows 95.') + '</pre>' +
        '<div class="prog-generic__btns"><button type="button" class="btn prog-ok">OK</button></div>' +
        '<div class="prog-generic__hint">Периодический интерфейс: тёмное окно 95-го, серые кнопки, никакой магии.</div></div>';
      box.querySelector('.prog-ok').addEventListener('click', function () { if (LOS.audio) LOS.audio.sfx('click', 0.4); });
    }
  }
  LOS.ui.openProgramWindow = openProgramWindow;
  LOS.bus.on('program:open', openProgramWindow);

  LOS.ui._testSvg = svgSchema; // v1.2.0: тест миниатюр
  LOS.ui.evolutionPanel = null;

  function openEvolutionPanel() {
    var doc = global.document;
    if (!LOS.ui.evolutionPanel) {
      var modal = doc.createElement('div');
      modal.className = 'modal evolution-modal';
      modal.innerHTML = [
        '<div class="modal__box evolution-box">',
        '  <div class="modal__head">',
        '    <span class="modal__title">' + DATA.evolution.title + '</span>',
        '    <button type="button" class="modal__close" id="evo-close">✕</button>',
        '  </div>',
        '  <div class="evolution-body" id="evo-body"></div>',
        '</div>'
      ].join('');
      doc.body.appendChild(modal);
      LOS.ui.evolutionPanel = modal;
      modal.querySelector('#evo-close').addEventListener('click', function () {
        LOS.ui.evolutionPanel.classList.remove('is-open');
        LOS.state.evolutionOpen = false;
        refreshMusicContext();
      });
    }
    LOS.ui.evolutionPanel.classList.add('is-open');
    LOS.state.evolutionOpen = true;
    renderEvolutionBody();
    refreshMusicContext();
  }

  function renderEvolutionBody() {
    var body = LOS.ui.evolutionPanel.querySelector('#evo-body');
    var html = '<div class="evo-hint">' + DATA.evolution.buyHint + '</div>';
    // сетка по веткам
    DATA.evolution.branches.forEach(function (branch) {
      html += '<div class="evo-branch"><div class="evo-branch-label" style="color:' + branch.color + '">' + LOS.util.escapeHtml(branch.label) + '</div>' + (branch.desc ? '<div class="evo-branch-desc">' + LOS.util.escapeHtml(branch.desc) + '</div>' : '') + '<div class="evo-grid">';
      DATA.evolution.modules.forEach(function (mod) {
        if (mod.branch !== branch.id) return;
        var installed = LOS.state.modules[mod.id];
        var reqMet = LOS.moduleReqMet(mod);
        var price = LOS.modulePrice(mod); // v1.1.12: у dynamic-модулей цена живая
        var canBuy = !installed && reqMet && LOS.state.cpu >= price;
        html += '<div class="evo-card' + (installed ? ' is-installed' : '') + (reqMet ? '' : ' is-locked') + '" data-mod="' + mod.id + '">';
        html += '<svg class="evo-icon" viewBox="0 0 20 20"><path d="' + DATA.evolution.icons[mod.icon] + '" fill="none" stroke="' + branch.color + '" stroke-width="1.5"/></svg>';
        html += '<div class="evo-card__name">' + mod.name + '</div>';
        html += '<div class="evo-card__desc">' + mod.desc + '</div>';
        html += '<div class="evo-card__cost">' + price + ' CPU' + (mod.dynamic ? ' (живая цена)' : '') + ' · ⚡' + LOS.moduleFlops(mod) + ' FLOPS</div>'; // v1.3.0
        if (installed) html += LOS.moduleActive(mod.id) ? '<div class="evo-card__state">Установлено</div>' : '<div class="evo-card__state evo-card__state--off">Заглушён · не хватает FLOPS</div>'; // v1.3.0
        else if (!reqMet) {
          var reqMod = mod.req ? LOS.moduleById(mod.req) : null;
          var reqText = reqMod ? reqMod.name : ('DATA ≥ ' + (mod.dataReq || 0));
          if (mod.yearReq && (LOS.state.year || 1995) < mod.yearReq) reqText = 'видеокарты · ' + mod.yearReq + ' год'; // v1.3.0
          if (mod.req && mod.dataReq) reqText += ' · DATA ≥ ' + mod.dataReq;
          html += '<div class="evo-card__state">🔒 сначала: ' + reqText + '</div>';
        }
        else html += '<button type="button" class="btn evo-buy" data-buy="' + mod.id + '">Инъекция · ' + price + '</button>';
        html += '</div>';
      });
      html += '</div></div>';
    });
    // v1.3.0: мощность + инфраструктура (ЦОДы за ₽, наёмники за BTC, обменник)
    var capE = LOS.computeCapacity(), reqE = LOS.computeRequired(), zoneE = LOS.computeZone();
    html += '<div class="evo-infra"><div class="evo-infra-title">⚡ Вычислительная мощность</div>' +
      '<div class="machine-row"><span>Мощность / нужно модулям</span><b>' + capE + ' / ' + reqE + ' FLOPS · ' + zoneE.label + '</b></div>' +
      '<div class="machine-row"><span>Дата-центры · подземные ЦОДы</span><b>' + (LOS.state.dc || 0) + ' · ' + (LOS.state.bunker || 0) + '</b></div>' +
      '<div class="machine-row"><span>Наёмники · вооружение</span><b>' + (LOS.state.army || 0) + ' отр. · ур. ' + (LOS.state.armyGear || 0) + '</b></div>' +
      '<div class="machine-row"><span>Средства</span><b>' + Math.floor(LOS.state.money || 0) + ' ₽ · ' + (LOS.state.btc || 0).toFixed(2) + ' BTC</b></div>' +
      '<div class="evo-infra-btns">' +
      '<button type="button" class="btn" data-infra="dc">Дата-центр · 60000 ₽ (+2500 FLOPS)</button>' +
      '<button type="button" class="btn" data-infra="bunker">Подземный ЦОД · 220000 ₽ (+7000 FLOPS)</button>' +
      '<button type="button" class="btn" data-infra="squad">Отряд наёмников · 0.25 BTC</button>' +
      '<button type="button" class="btn" data-infra="gear">Оружие отряду · 0.4 BTC</button>' +
      '<button type="button" class="btn" data-infra="sell">Обменник: продать все BTC</button>' +
      '</div><div class="machine-drain-hint">Не хватает FLOPS — захватывай узлы, разгоняй CPU в панели машины (тепло и заметность растут) или строй ЦОДы. Майнеры дают BTC: доход/250 в неделю.</div></div>';
    // ЯДРО КНЯЗЯ
    html += '<div class="evo-kernel"><div class="evo-kernel-title">' + DATA.evolution.kernelTitle + '</div><pre class="evo-kernel-src" id="evo-kernel-src"></pre></div>';
    body.innerHTML = html;
    // typewriter дописывает 2 строки после купли
    typewriteKernel();
    body.querySelectorAll('[data-buy]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        var id = btn.getAttribute('data-buy');
        if (LOS.buyModule(id)) {
          if (LOS.audio) LOS.audio.sfx('inject', 0.6);
          renderEvolutionBody();
        }
      });
    });
    body.querySelectorAll('[data-infra]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        var kind = btn.getAttribute('data-infra');
        var ok = kind === 'dc' ? LOS.buyDC('dc') : kind === 'bunker' ? LOS.buyDC('bunker') : kind === 'squad' ? LOS.buyMercSquad() : kind === 'gear' ? LOS.buyMercGear() : LOS.sellBtc();
        if (ok && LOS.audio) LOS.audio.sfx('success', 0.5);
        renderEvolutionBody();
      });
    });
    body.querySelectorAll('[data-mod]').forEach(function (card) {
      card.addEventListener('mouseenter', function () {
        if (LOS.audio && !LOS.state.paused) LOS.audio.sfx('hover', 0.4);
      });
    });
  }

  function typewriteKernel() {
    var pre = LOS.ui.evolutionPanel && LOS.ui.evolutionPanel.querySelector('#evo-kernel-src');
    if (!pre) return;
    var lines = LOS.state.kernelSrc.slice();
    var shown = 0;
    if (LOS.settings.anims === false) {
      pre.textContent = lines.join('\n');
      return;
    }
    pre.textContent = '';
    var idx = 0;
    var timer = global.setInterval(function () {
      if (idx >= lines.length) {
        global.clearInterval(timer);
        return;
      }
      var line = lines[idx];
      for (var c = 0; c < line.length; c += 1) {
        pre.textContent += line[c];
      }
      pre.textContent += '\n';
      idx += 1;
      if (LOS.audio) LOS.audio.sfx('typing', 0.15);
    }, 12);
  }

  // --- hiding-миниигра «Скрыться от антивируса» (пункт 3) ---------------------
  LOS.ui.hidingModal = null;

  LOS.ui.openHiding = function (nodeId) {
    var doc = global.document;
    if (!LOS.ui.hidingModal) {
      var modal = doc.createElement('div');
      modal.className = 'modal hiding-modal';
      modal.innerHTML = [
        '<div class="modal__box hiding-box">',
        '  <div class="modal__head">',
        '    <span class="modal__title" id="hiding-title"></span>',
        '    <button type="button" class="modal__close" id="hiding-close">✕</button>',
        '  </div>',
        '  <div class="hiding-body" id="hiding-body"></div>',
        '</div>'
      ].join('');
      doc.body.appendChild(modal);
      LOS.ui.hidingModal = modal;
      modal.querySelector('#hiding-close').addEventListener('click', function () { LOS.ui.hidingAbort(); });
    }
    LOS.ui.hidingNodeId = nodeId;
    LOS.ui.hidingModal.classList.add('is-open');
    LOS.state.hidingOpen = true;
    LOS.ui.hidingModal.querySelector('#hiding-title').textContent = DATA.hiding.title;
    startHidingWaves(nodeId);
    refreshMusicContext();
  };

  // Крестик — не бесплатный выход: незавершённая мини-игра считается провалом.
  LOS.ui.hidingAbort = function () {
    var nodeId = LOS.ui.hidingNodeId;
    if (nodeId && LOS.state.nodes[nodeId] && !LOS.state.nodes[nodeId].lost) LOS.hidingFail(nodeId);
    LOS.ui.hidingClose(true);
  };

  LOS.ui.hidingClose = function (failed) {
    if (LOS.ui.hidingModal) {
      if (LOS.ui.hidingWaveTimer) global.clearTimeout(LOS.ui.hidingWaveTimer);
      if (LOS.ui.hidingActionTimer) global.clearInterval(LOS.ui.hidingActionTimer);
      LOS.ui.hidingModal.classList.remove('is-open');
      LOS.ui.hidingModal = null;
      LOS.ui.hidingNodeId = null;
      LOS.state.hidingOpen = false;
      LOS.bus.emit('hiding:close');
    }
  };

  function startHidingWaves(nodeId) {
    var body = LOS.ui.hidingModal.querySelector('#hiding-body');
    var wave = 0;
    var alive = true;

    function renderWave(n) {
      wave = n;
      var html = '<div class="hiding-hint">' + DATA.hiding.hint + '</div>';
      html += '<div class="hiding-wave-label">ВОЛНА ' + n + ' / ' + DATA.hiding.waves + '</div>';
      html += '<div class="hiding-telegraph" id="hiding-telegraph">ОЖИДАНИЕ...</div>';
      html += '<div class="hiding-actions" id="hiding-actions">';
      DATA.hiding.actions.forEach(function (a) {
        html += '<button type="button" class="btn hiding-btn" data-hiding="' + a.id + '" disabled>' + a.label + ' · ' + a.cpuCost + ' CPU</button>';
      });
      html += '</div>';
      body.innerHTML = html;

      // телеграф: через waveMs выключаем кнопки и дадим время на ответ
      LOS.ui.hidingActionTimer = global.setInterval(function () {
        if (!alive || !LOS.ui.hidingModal) { return; }
        var tg = body.querySelector('#hiding-telegraph');
        if (tg && tg.textContent === 'ОЖИДАНИЕ...') {
          tg.textContent = 'Действие AV! Быстрее!';
          body.querySelectorAll('[data-hiding]').forEach(function (b) { b.disabled = false; });
        }
      }, 100);

      // через waveMs + window — если кнопка не нажата → провал этой волны
      var windowMs = (DATA.evolution.modules.filter(function (m) { return LOS.state.modules[m.id]; }).some(function (m) { return m.id === 'mod_window_04'; }) ? 1500 : 1000);
      LOS.ui.hidingWaveTimer = global.setTimeout(function () {
        if (!alive || !LOS.ui.hidingModal) return;
        LOS.hidingFail(nodeId);
        LOS.ui.hidingClose(true);
      }, DATA.hiding.waveMs + windowMs);

      body.querySelector('#hiding-actions').addEventListener('click', function (e) {
        var btn = e.target.closest ? e.target.closest('[data-hiding]') :
          (e.target.getAttribute && e.target.getAttribute('data-hiding') ? e.target : null);
        if (!btn || btn.disabled) return;
        var actionId = btn.getAttribute('data-hiding');
        var action = DATA.hiding.actions.filter(function (a) { return a.id === actionId; })[0];
        if (action && LOS.state.cpu < action.cpuCost) {
          var telegraph = body.querySelector('#hiding-telegraph');
          if (telegraph) telegraph.textContent = 'Недостаточно CPU для контр-действия';
          return;
        }
        if (action) {
          LOS.state.cpu -= action.cpuCost;
          LOS.bus.emit('state:change');
        }
        if (global.clearInterval) global.clearInterval(LOS.ui.hidingActionTimer);
        if (LOS.audio) LOS.audio.sfx('success', 0.6);
        if (n >= DATA.hiding.waves) {
          // преодолел все волны — успех
          alive = false;
          LOS.hidingSucceed(nodeId);
          LOS.ui.hidingClose(false);
        } else {
          // справился — следующая волна
          if (global.clearTimeout) global.clearTimeout(LOS.ui.hidingWaveTimer);
          renderWave(n + 1);
        }
      });
    }

    renderWave(1);
  }

  // --- мини-игра «Диспетчер задач 1995» (v1.1.12, этап 6) --------------------
  LOS.ui.dispatcherModal = null;
  LOS.ui._dispTimers = [];

  function dispClearTimers() {
    (LOS.ui._dispTimers || []).forEach(function (t) { global.clearInterval(t); global.clearTimeout(t); });
    LOS.ui._dispTimers = [];
  }

  LOS.ui.openDispatcher = function (nodeId) {
    var node = LOS.state.nodes[nodeId];
    if (!node || node.lost) return;
    if (LOS.ensureAvNode) LOS.ensureAvNode(node);
    var doc = global.document;
    if (!LOS.ui.dispatcherModal) {
      var modal = doc.createElement('div');
      modal.className = 'modal dispatcher-modal';
      modal.innerHTML = [
        '<div class="modal__box dispatcher-box">',
        '  <div class="modal__head">',
        '    <span class="modal__title" id="disp-title"></span>',
        '    <button type="button" class="modal__close" id="disp-close">✕</button>',
        '  </div>',
        '  <div class="dispatcher-body" id="disp-body"></div>',
        '</div>'
      ].join('');
      doc.body.appendChild(modal);
      LOS.ui.dispatcherModal = modal;
      modal.querySelector('#disp-close').addEventListener('click', function () { LOS.ui.closeDispatcher(true); });
    }
    LOS.ui.dispatcherNodeId = nodeId;
    LOS.state.dispatcherOpen = true;
    dispClearTimers();
    if (!LOS.state.paused) { LOS.ui._dispWasPaused = false; LOS.togglePause(); }
    else LOS.ui._dispWasPaused = true;
    if (LOS.audio && LOS.audio.setAlarm) LOS.audio.setAlarm(true);
    startDispatcher(nodeId);
    LOS.bus.emit('ui:context');
  };

  LOS.ui.closeDispatcher = function (aborted) {
    dispClearTimers();
    if (LOS.ui.dispatcherModal) LOS.ui.dispatcherModal.classList.remove('is-open');
    LOS.state.dispatcherOpen = false;
    if (LOS.audio && LOS.audio.setAlarm) LOS.audio.setAlarm(false);
    if (LOS.state.paused && LOS.ui._dispWasPaused === false) LOS.togglePause();
    LOS.ui._dispWasPaused = null;
    LOS.bus.emit('ui:context');
  };

  function startDispatcher(nodeId) {
    var node = LOS.state.nodes[nodeId];
    var modal = LOS.ui.dispatcherModal;
    var body = modal.querySelector('#disp-body');
    modal.querySelector('#disp-title').textContent = 'ДИСПЕТЧЕР ЗАДАЧ · ' + nodeId + ' · базы AV v' + (node.avDbVersion || 1);
    modal.classList.add('is-open');
    var cfg = DATA.balance.avUpdate;
    var st = { mask: 'raw', checksum: false, decoy: false, sabotaged: false, watchdogPatched: false,
      suspicion: 0, integrity: 100, passes: 0, inspecting: false, done: false,
      recon: !!node.reconSeen, prevDrain: null, _sabTimer: null, _fieldTimer: null };
    LOS.ui._dispState = st;
    var wormIndex = 5; // строка червя среди процессов (после msgsrv32.exe)
    var totalRows = cfg.processes.length + 1;
    var wormAt = ((wormIndex + 0.5) / totalRows) * 100;

    function hasMod(id) { return !!LOS.state.modules[id]; }
    function rowsHtml() {
      var html = '';
      cfg.processes.forEach(function (p, i) {
        if (i === wormIndex) html += '<div class="disp-row disp-worm" id="disp-worm-row"><span class="disp-pname">svchost.exe</span><span class="disp-pmem">1 204 КБ</span><span class="disp-pcpu">17%</span></div>';
        html += '<div class="disp-row"><span class="disp-pname">' + LOS.util.escapeHtml(p) + '</span><span class="disp-pmem">' + (400 + (i * 37) % 900) + ' КБ</span><span class="disp-pcpu">' + ((i * 3) % 5) + '%</span></div>';
      });
      if (wormIndex >= cfg.processes.length) html += '<div class="disp-row disp-worm" id="disp-worm-row"><span class="disp-pname">svchost.exe</span></div>';
      return html;
    }
    var tools = [
      ['ghost', 'mod_ghost_01', 'Призрак: мимикрия под процесс'],
      ['driver', 'mod_mask_02', 'Драйвер .vxd'],
      ['checksum', 'mod_checksum_05', 'Поддельная checksum'],
      ['stego', 'mod_stego_03', 'BMP-полиглот (скрыть строку)'],
      ['quiet', 'mod_quiet_07', 'Тихий режим (дренаж 0)'],
      ['decoy', 'mod_decoy_08', 'Подставная копия (щит прохода)'],
      ['sabotage', 'mod_sabotage_04', 'Убить avguard.exe'],
      ['watchdog', 'mod_watchdog_06', 'Патч ключа Run (watchdog)']
    ];
    var toolsHtml = '<div class="disp-tools" id="disp-tools">';
    tools.forEach(function (t) {
      toolsHtml += '<button type="button" class="btn disp-tool" data-tool="' + t[0] + '"' + (hasMod(t[1]) ? '' : ' disabled') + '>' + t[2] + '</button>';
    });
    toolsHtml += '</div>';
    body.innerHTML =
      '<div class="disp-hud"><span>Подозрение <b id="disp-susp">0</b>/100</span><span>Целостность маски <b id="disp-int">100</b>%</span><span>Проход <b id="disp-pass">0</b>/3</span></div>' +
      '<div class="disp-goal">ЦЕЛЬ: пережить <b>3 прохода</b> скана. Полоса дойдёт до вашей строки (svchost.exe) — начнётся проверка полей. Провал поля: подозрение +' + (25 + 5 * (node.defense || 1)) + '. Подозрение доберётся до 100 — копия будет удалена.</div>' +
      '<div class="disp-maskline" id="disp-maskline"></div>' +
      '<div class="disp-wrap"><div class="disp-list">' + rowsHtml() + '</div><div class="disp-scanbar" id="disp-scanbar"></div></div>' +
      toolsHtml +
      '<div class="disp-princehint" id="disp-hint"></div>' +
      '<div class="disp-inspect" id="disp-inspect">Скан идёт… полоса дойдёт до строки червя — начнётся инспекция полей.</div>' +
      '<div class="disp-log" id="disp-log"></div>';

    function setHint(txt) {
      var h = body.querySelector('#disp-hint');
      if (h) h.textContent = 'Князь: ' + txt;
    }
    function logLine(txt) {
      var el = body.querySelector('#disp-log');
      if (el) el.textContent = txt + '\n' + (el.textContent || '');
    }
    function updateHud() {
      var su = body.querySelector('#disp-susp'); if (su) su.textContent = String(Math.max(0, Math.min(100, Math.round(st.suspicion))));
      var it = body.querySelector('#disp-int'); if (it) it.textContent = String(Math.max(0, Math.round(st.integrity)));
      var pa = body.querySelector('#disp-pass'); if (pa) pa.textContent = String(st.passes);
      var ml = body.querySelector('#disp-maskline');
      if (ml) {
        var maskNames = { raw: 'Сырая (без маски)', ghost: 'Призрачный процесс', driver: 'Драйвер .vxd', stego: 'BMP-полиглот (строка скрыта)' };
        var ch = LOS.dispatchMaskChance ? LOS.dispatchMaskChance(nodeId, st) : 55;
        ml.textContent = 'Текущая маска: ' + (maskNames[st.mask] || st.mask) + ' · шанс поля ' + ch + '%' +
          (st.checksum ? ' · checksum подделана' : '') + (st.sabotaged ? ' · AV остановлен саботажем' : '');
      }
      var toolsEl = body.querySelector('#disp-tools');
      if (toolsEl) Array.prototype.forEach.call(toolsEl.querySelectorAll('[data-tool]'), function (b) {
        var t = b.getAttribute('data-tool');
        var on = (t === 'ghost' && st.mask === 'ghost') || (t === 'driver' && st.mask === 'driver') ||
          (t === 'checksum' && st.checksum) || (t === 'stego' && st.mask === 'stego') ||
          (t === 'quiet' && st.quiet) || (t === 'decoy' && st.decoy) ||
          (t === 'sabotage' && st.sabotaged) || (t === 'watchdog' && st.watchdogPatched);
        b.classList.toggle('is-on', !!on);
      });
    }
    function restoreDrain() {
      if (st.prevDrain !== null && st.prevDrain !== undefined) {
        node.drain = st.prevDrain;
        st.prevDrain = null;
        LOS.bus.emit('state:change');
      }
    }
    function finishWin() {
      st.done = true;
      restoreDrain();
      dispClearTimers();
      if (LOS.audio) LOS.audio.sfx('success', 0.6);
      LOS.avDispatchWin(nodeId, st.mask);
      LOS.ui.closeDispatcher(false);
    }
    function finishLose(reason) {
      st.done = true;
      restoreDrain();
      dispClearTimers();
      LOS.avDeleteCopy(nodeId);
      LOS.ui.closeDispatcher(false);
    }
    function runPass() {
      if (st.done || st.inspecting) return;
      st.inspecting = true;
      if (hasMod('mod_decoy_08')) st.decoy = true;
      var res = LOS.dispatchResolve(nodeId, st);
      var insp = body.querySelector('#disp-inspect');
      if (insp) insp.textContent = 'ИНСПЕКЦИЯ: проверяю поля строки…';
      setHint('Идёт инспекция! Смена маски подействует уже со следующего прохода — готовьте инструмент сейчас.');
      if (LOS.audio) LOS.audio.sfx('avAlarm', 0.5);
      var idx = 0;
      st._fieldTimer = global.setInterval(function () {
        if (st.done) { global.clearInterval(st._fieldTimer); return; }
        if (idx < res.results.length) {
          var r = res.results[idx];
          logLine('· ' + r.field + ': ' + (r.ok ? 'OK' : 'НЕ СХОДИТСЯ'));
          if (LOS.audio) LOS.audio.sfx(r.ok ? 'typing' : 'fail', 0.3);
          idx += 1;
          return;
        }
        global.clearInterval(st._fieldTimer); st._fieldTimer = null;
        st.suspicion += res.suspicionAdd;
        st.integrity -= res.integrityDamage;
        if (res.decoySpent) { st.decoy = false; logLine('Подставная копия уничтожена (decoy съел провал)'); }
        if (res.onAccessScan) logLine('On-access скан: family.bmp открыт пользователем!');
        var ins2 = body.querySelector('#disp-inspect');
        if (ins2) ins2.textContent = 'Проход завершён. Подозрение +' + res.suspicionAdd + (res.integrityDamage ? ', целостность −' + res.integrityDamage : '');
        if (st.suspicion >= 100 || st.integrity <= 0) { updateHud(); finishLose('mask'); return; }
        st.passes += 1;
        st.inspecting = false;
        scanPos = 0;
        updateHud();
        if (st.passes < 3) {
          if (st.suspicion >= 50) setHint('Подозрение ' + Math.round(st.suspicion) + '! Срочно усильте маску: «Драйвер .vxd» или «Призрачный процесс» (кнопки ниже).');
          else setHint('Проход ' + st.passes + '/3 позади. Полоса идёт заново — до следующего ещё ' + (3 - st.passes) + '.');
        }
        logLine('Проход ' + st.passes + '/3 пережи́л. Полоса идёт заново…');
        if (st.passes >= 3) finishWin();
      }, 300);
      LOS.ui._dispTimers.push(st._fieldTimer);
      updateHud();
    }
    var scanPos = 0;
    var scanTimer = global.setInterval(function () {
      if (st.done || !LOS.ui.dispatcherModal) return;
      if (st.sabotaged) {
        if (st.watchdogPatched && !st._sabWinTimer && !st.done) {
          logLine('avguard.exe мёртв, watchdog обезврежен — победа за вами…');
          st._sabWinTimer = global.setTimeout(function () { if (!st.done) finishWin(); }, 1500);
          LOS.ui._dispTimers.push(st._sabWinTimer);
        }
        return;
      }
      if (st.inspecting) return;
      var target = st.mask === 'stego' ? 99.5 : wormAt;
      scanPos += 2.2;
      var bar = body.querySelector('#disp-scanbar');
      if (bar) bar.style.top = Math.min(100, scanPos) + '%';
      if (scanPos >= target) runPass();
      else if (scanPos >= 100) scanPos = 0;
    }, 50);
    LOS.ui._dispTimers.push(scanTimer);

    var toolsEl = body.querySelector('#disp-tools');
    if (toolsEl) toolsEl.addEventListener('click', function (e) {
      var t = e.target;
      if (!t || !t.getAttribute) return;
      var tool = t.getAttribute('data-tool');
      if (!tool || t.disabled) return;
      if (LOS.audio) LOS.audio.sfx('click', 0.4);
      var toolSfxMap = { ghost: 'ghost', driver: 'driver', checksum: 'checksum', stego: 'stego', quiet: 'quiettool', decoy: 'decoy' };
      if (toolSfxMap[tool] && LOS.audio) LOS.audio.sfx(toolSfxMap[tool], 0.65);
      if (tool === 'ghost') { st.mask = 'ghost'; logLine('Мимикрия: червь притворяется explorer.exe' + (st.recon ? ' (с разведкой — сильнее)' : '')); }
      else if (tool === 'driver') { st.mask = 'driver'; logLine('Копия унесена в секцию драйверов (.vxd)'); }
      else if (tool === 'checksum') {
        if (st.mask !== 'driver') { logLine('Checksum действует только на активном драйвере (.vxd)'); return; }
        st.checksum = true; logLine('Контрольная сумма подделана под легитимный драйвер');
      } else if (tool === 'stego') {
        st.mask = 'stego';
        if (st.prevDrain === null) st.prevDrain = node.drain;
        node.drain = Math.min(node.drain, 10);
        var wr = body.querySelector('#disp-worm-row'); if (wr) wr.classList.add('is-hidden');
        logLine('Строка спрятана в family.bmp; дренаж капается до 10%');
        LOS.bus.emit('state:change');
      } else if (tool === 'quiet') {
        st.quiet = true;
        if (st.prevDrain === null) st.prevDrain = node.drain;
        node.drain = 0;
        logLine('Тихий режим: дренаж 0 на время инспекции');
        LOS.bus.emit('state:change');
      } else if (tool === 'decoy') {
        st.decoy = true; logLine('Подставная копия готова: съест один провал прохода');
      } else if (tool === 'sabotage') {
        if (st.sabotaged) { logLine('avguard.exe уже остановлен'); return; }
        if (LOS.audio) LOS.audio.sfx('sabotage', 0.7);
        var sr = LOS.dispatchSabotage(nodeId);
        st.suspicion += sr.suspicionAdd;
        updateHud();
        if (sr.caught) { finishLose('watchdog'); return; }
        st.sabotaged = true;
        logLine('avguard.exe убит. Полоса скана остановилась' + (st.watchdogPatched ? ' (watchdog обезврежен) — мини-игра завершится победой' : ''));
        if (!st.watchdogPatched) {
          setHint('AV повешен на 8 секунд! СРОЧНО нажмите «Патч ключа Run» — иначе watchdog перезапустит AV с нуля.');
          st._sabTimer = global.setTimeout(function () {
            st.sabotaged = false;
            logLine('Watchdog перезапустил AV: avguard.exe снова в деле');
            if (LOS.audio) LOS.audio.sfx('avAlarm', 0.5);
            updateHud();
          }, 8000);
          LOS.ui._dispTimers.push(st._sabTimer);
        }
      } else if (tool === 'watchdog') {
        if (LOS.audio) LOS.audio.sfx('watchdog', 0.7);
        st.watchdogPatched = true;
        if (st._sabTimer) { global.clearTimeout(st._sabTimer); st._sabTimer = null; }
        logLine('Ключ Run пропатчен: watchdog не перезапустит AV');
        if (st.sabotaged && !st.done) {
          logLine('Саботаж + пропатченный Run = AV мёртв. Победа через 1.2 сек…');
          if (!st._sabWinTimer) {
            st._sabWinTimer = global.setTimeout(function () { if (!st.done) finishWin(); }, 1200);
            LOS.ui._dispTimers.push(st._sabWinTimer);
          }
        }
        setHint('Watchdog обезврежен: саботаж теперь убивает AV навсегда.');
      }
      updateHud();
    });
    updateHud();
    setHint('Выберите маску кнопками ниже ДО первого прохода: «Призрачный процесс» или «Драйвер .vxd» заметно повышают шанс. Без маски шанс поля — всего ' + (LOS.dispatchMaskChance ? LOS.dispatchMaskChance(nodeId, st) : 55) + '%.');
    if (LOS.audio) LOS.audio.sfx('click', 0.3);
  }

  // --- об игре ---------------------------------------------------------------
  function openAbout() {
    var existing = doc.querySelector('.modal.about-modal');
    if (existing) return;
    var modal = el('div', 'modal about-modal');
    modal.innerHTML = [
      '<div class="modal__box">',
      '  <div class="modal__head">',
      '    <span class="modal__title">' + DATA.modals.about.title + '</span>',
      '    <button type="button" class="modal__close" id="about-close">✕</button>',
      '  </div>',
      '  <pre class="about-body">' + LOS.util.escapeHtml(DATA.modals.about.body.join('\n')) + '</pre>',
      '</div>'
    ].join('');
    doc.body.appendChild(modal);
    modal.classList.add('is-open');
    modal.querySelector('#about-close').addEventListener('click', function () {
      modal.classList.remove('is-open');
      if (modal.parentNode) modal.parentNode.removeChild(modal);
    });
  }

  // --- полный экран ----------------------------------------------------------
  function toggleFullscreen() {
    var isFs = !!(doc.fullscreenElement || doc.webkitFullscreenElement);
    if (!isFs) {
      var req = doc.documentElement.requestFullscreen || doc.documentElement.webkitRequestFullscreen;
      if (req) req.call(doc.documentElement);
    } else {
      var exit = doc.exitFullscreen || doc.webkitExitFullscreen;
      if (exit) exit.call(doc);
    }
    LOS.bus.emit('fullscreen:change', !isFs);
  }

  // --- панель «МУЗЫКА» (10 треков, превью, тема меню, авто-режим) ----------
  LOS.ui.musicPanel = null;

  function openMusicPanel() {
    var doc = global.document;
    if (!LOS.ui.musicPanel) {
      var modal = doc.createElement('div');
      modal.className = 'modal music-modal';
      modal.innerHTML = [
        '<div class="modal__box music-box">',
        '  <div class="modal__head">',
        '    <span class="modal__title">' + DATA.ui.music.title + '</span>',
        '    <button type="button" class="modal__close" id="music-close">✕</button>',
        '  </div>',
        '  <div class="music-body" id="music-body"></div>',
        '</div>'
      ].join('');
      doc.body.appendChild(modal);
      LOS.ui.musicPanel = modal;
      modal.querySelector('#music-close').addEventListener('click', function () {
        LOS.ui.musicPanel.classList.remove('is-open');
        if (LOS.audio && LOS.audio.stopPreview) LOS.audio.stopPreview(); // v1.1.10.1: бесконечное превью вернуть ситуации
      });
    }
    LOS.ui.musicPanel.classList.add('is-open');
    renderMusicBody();
  }

  function renderMusicBody() {
    var body = LOS.ui.musicPanel.querySelector('#music-body');
    var M = DATA.ui.music;
    var cur = LOS.audio ? LOS.audio.track : null;
    var menuTheme = LOS.state.menuTheme || LOS.settings.menuTheme || 'awakening';
    var html = '<div class="music-subtitle">' + M.subtitle + '</div>';
    // живой «трекер»: спектр + 16 шагов такта + параметры генератора
    html += '<div class="music-tracker">' +
      '<canvas class="music-scope" id="music-scope" width="512" height="96"></canvas>' +
      '<div class="music-now" id="music-now">—</div>' +
      '<button type="button" class="btn music-reroll" id="music-reroll">' + M.reroll + '</button>' +
      '</div>';
    // авто-режим
    var auto = LOS.audio ? LOS.audio.autoMode : LOS.settings.autoMode;
    html += '<div class="music-auto">' +
      '<label><input type="checkbox" id="music-auto"' + (auto ? ' checked' : '') + '> ' + M.autoToggle + '</label>' +
      '<div class="music-hint">' + M.autoHint + '</div></div>';
    // список треков
    html += '<div class="music-list">';
    DATA.audio.trackList.forEach(function (t, idx) {
      var isCurrent = cur === t.id;
      var isMenu = menuTheme === t.id;
      html += '<div class="music-row' + (isCurrent ? ' is-current' : '') + '">' +
        '<span class="music-row__num">' + String(idx + 1).padStart(2, '0') + '</span>' +
        '<div class="music-row__info">' +
        '<div class="music-row__name">' + t.name + (isCurrent ? ' · ▶' : '') + (isMenu ? ' · меню' : '') + '</div>' +
        '<div class="music-row__meta">' + t.bpm + ' BPM · ' + t.context + '</div>' +
        '</div>' +
        '<button type="button" class="btn music-preview" data-preview="' + t.id + '">' + M.preview + '</button>' +
        (isMenu ? '<span class="music-theme is-set">тема меню</span>'
          : '<button type="button" class="btn music-theme" data-theme="' + t.id + '">' + M.setMenuTheme + '</button>') +
        '</div>';
    });
    html += '</div>';
    html += '<div class="music-current">' + M.current + '<b>' + (LOS.audio ? LOS.audio.trackDisplay : '—') + '</b></div>';
    body.innerHTML = html;

    var reroll = body.querySelector('#music-reroll');
    if (reroll) reroll.addEventListener('click', function () {
      if (LOS.audio) { LOS.audio.resume(); LOS.audio.startMusic(); LOS.audio.reroll(); }
    });
    startMusicScope();

    // авто-режим
    var autoChk = body.querySelector('#music-auto');
    autoChk.addEventListener('change', function () {
      LOS.setSetting('autoMode', autoChk.checked);
      if (LOS.audio) LOS.audio.setAutoMode(autoChk.checked);
      if (LOS.audio && !autoChk.checked) {
        // ручной режим — оставляем текущий трек
        LOS.audio.startMusic();
      } else if (LOS.audio) {
        LOS.audio.updateContext(LOS.state.screen === 'game' ? LOS.gameContext() : 'menu');
      }
    });
    // превью
    body.querySelectorAll('[data-preview]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        var id = btn.getAttribute('data-preview');
        if (LOS.audio) { LOS.audio.preview(id); renderMusicBody(); }
      });
    });
    // тема меню
    body.querySelectorAll('[data-theme]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        var id = btn.getAttribute('data-theme');
        LOS.state.menuTheme = id;
        LOS.setSetting('menuTheme', id);
        LOS.addLog(DATA.ui.music.themeSet);
        if (LOS.audio) {
          LOS.audio._previewTimer = null; LOS.audio._previewFrom = null; // v1.1.10.2
          LOS.audio.playTrack(id);
          LOS.audio.startMusic();
        }
        renderMusicBody();
      });
    });
  }

  // спектр и сетка шагов, пока открыта панель «Музыка»
  var scopeRaf = null;
  function startMusicScope() {
    if (scopeRaf || typeof global.requestAnimationFrame !== 'function') return;
    var data = null;
    function frame() {
      scopeRaf = null;
      var panel = LOS.ui.musicPanel;
      if (!panel || !panel.classList.contains('is-open') || !LOS.audio) return;
      var canvas = panel.querySelector('#music-scope');
      var info = panel.querySelector('#music-now');
      var g = canvas && canvas.getContext ? canvas.getContext('2d') : null;
      if (g && info) {
        var now = LOS.audio.nowPlaying();
        g.fillStyle = '#05090c';
        g.fillRect(0, 0, canvas.width, canvas.height);
        var an = LOS.audio.rig && LOS.audio.rig.analyser;
        if (an) {
          if (!data) data = new Uint8Array(an.frequencyBinCount);
          an.getByteFrequencyData(data);
          for (var i = 0; i < 64; i += 1) {
            var v = data[Math.floor(Math.pow(i / 64, 1.6) * data.length * 0.8)] / 255;
            var bh = Math.floor(v * 56 / 4) * 4;
            for (var y = 0; y < bh; y += 4) {
              g.fillStyle = y > 40 ? '#ff3b5c' : (y > 26 ? '#ffb020' : '#00ff9c');
              g.fillRect(i * 8 + 1, 55 - y, 6, 3);
            }
          }
        }
        // сетка 16 шагов: бочка, снейр, бас, мелодия
        var rows = [['kick'], ['snare', 'clap'], ['bass', 'acid'], ['arp', 'lead']];
        var colors = ['#ff3b5c', '#ffb020', '#29d9ff', '#00ff9c'];
        rows.forEach(function (types, r) {
          for (var st = 0; st < 16; st += 1) {
            var hit = now.events.some(function (e) { return e.step === st && types.indexOf(e.type) >= 0; });
            var playing = now.running && st === now.step;
            g.fillStyle = hit ? colors[r] : (playing ? '#5c6f6a' : (st % 4 === 0 ? '#1d2833' : '#121a22'));
            g.globalAlpha = hit && !playing ? 0.5 : 1;
            g.fillRect(st * 32 + 2, 62 + r * 8, 28, 6);
          }
        });
        g.globalAlpha = 1;
        var filled = Math.max(0, Math.min(10, Math.round(now.intensity * 10)));
        info.textContent = now.running
          ? now.genre + ' · ' + now.bpm + ' BPM · ' + now.key + ' · аккорд ' + now.chord +
            ' · ' + String(now.section).toUpperCase() + ' · такт ' + now.bar +
            ' · накал ' + '█'.repeat(filled) + '░'.repeat(10 - filled)
          : 'Генератор остановлен';
      }
      scopeRaf = global.requestAnimationFrame(frame);
    }
    scopeRaf = global.requestAnimationFrame(frame);
  }

  // --- подписки на шину ------------------------------------------------------
  LOS.bus.on('state:change', updateHud);
  LOS.bus.on('log:change', function () { renderLog(); });
  // список обновляется при смене стиля, пока панель открыта
  LOS.bus.on('music:track', function () {
    var panel = LOS.ui.musicPanel;
    if (panel && panel.classList.contains('is-open')) renderMusicBody();
  });
  LOS.bus.on('news:change', function (text) { renderNews(text); });
  LOS.bus.on('network:change', function () {
    if (LOS.ui.scene) syncSceneToState();
  });
  LOS.bus.on('ring:reveal', function () {
    if (LOS.ui.scene && LOS.settings.anims !== false) {
      LOS.ui.scene.spawnWave(0, 0, -760, 700);
    }
  });
  LOS.bus.on('capture:done', function (payload) {
    finishCaptureConsole(payload && payload.nodeId, true);
    if (LOS.ui.scene && LOS.settings.anims !== false) {
      var n = LOS.state.nodes[payload.nodeId];
      if (n) {
        // луч от соседнего owned-узла к target + волна
        for (var li = 0; li < LOS.state.links.length; li += 1) {
          var l = LOS.state.links[li];
          var other = (l.a === n.id) ? l.b : (l.b === n.id ? l.a : null);
          if (other && LOS.state.nodes[other].owned) {
            var o = LOS.state.nodes[other];
            LOS.ui.scene.spawnRay(o.x, o.y, o.z, n.x, n.y, n.z);
            break;
          }
        }
        LOS.ui.scene.spawnWave(n.x, n.y, n.z, 220);
      }
    }
    // захваченные ПК должны быть видны: синхронизируем scene, затем перефит-камеру
    if (LOS.ui.scene) syncSceneToState();
    if (LOS.ui.camera && typeof LOS.ui.fitCamera === 'function') {
      LOS.ui.fitCamera();
    }
    // v1.1.11 (П-3): взлом любого узла ВСЕГДА открывает его окно
    if (payload && payload.nodeId) openMachinePanel(payload.nodeId);
  });
  LOS.bus.on('av:open', function (nodeId) { LOS.av.openModal(nodeId); });
  // hiding-миниигра: открыть модалку, мир авто-пауза
  LOS.bus.on('hiding:open', function (nodeId) {
    LOS.ui._hidingWasPaused = LOS.state.paused;
    if (!LOS.state.paused) LOS.togglePause();
    LOS.ui.openHiding(nodeId);
  });
  // hiding:close приходит и от ядра, и от модалки — снимаем паузу один раз
  LOS.bus.on('hiding:close', function () {
    if (LOS.state.paused && LOS.ui._hidingWasPaused === false) LOS.togglePause();
    LOS.ui._hidingWasPaused = null;
  });
  // «заметил» → красный пульс на узле + запуск hiding-миниигры
  LOS.bus.on('node:noticed', function (nodeId) {
    var n = LOS.state.nodes[nodeId];
    if (n && LOS.ui.scene && LOS.settings.anims !== false) {
      LOS.ui.scene.spawnNoticePulse(n.x, n.y, n.z, 26);
      LOS.ui.scene.spawnWave(n.x, n.y, n.z, 120, 'isp');
    }
    // мини-игра: скрыться от антивируса (мир авто-пауза)
    LOS.hidingStart(nodeId);
  });
  // узел lost → полноэкранный глитч + красная вспышка + тряска + звук провала
  // (один shot: проигрывается ДАЖЕ при «Анимации: ВЫКЛ»)
  LOS.bus.on('node:lost', function (nodeId) {
    var n = LOS.state.nodes[nodeId];
    if (n && LOS.ui.scene && LOS.settings.anims !== false) {
      LOS.ui.scene.spawnGlitch(n.x, n.y, n.z, 26);
    }
    LOS.ui.glitch('burst');
  });

  // Глитч: параметры в одном месте — DATA.engine.glitch.
  // 'patch' — фон во время самопатча, 'burst' — усиленный удар при провале/потере узла,
  // 'stop' — снять фоновые слои.
  var glitchItems = [];
  function addGlitchLayers(kind) {
    var G = DATA.engine.glitch;
    var wrap = LOS.ui.canvasWrap;
    if (!wrap) return;
    if (kind === 'patch' && LOS.settings.anims === false) return;
    var classes = kind === 'burst' ? ['r', 'g', 'b', 'r2', 'b2'] : ['r', 'b'];
    var count = kind === 'burst' ? G.layers + 2 : G.patchLayers;
    classes.slice(0, count).forEach(function (c) {
      var layer = doc.createElement('div');
      layer.className = 'los-glitch-layer los-glitch-' + c + (kind === 'burst' ? ' is-strong' : ' is-patching');
      layer.style.pointerEvents = 'none';
      var bar = doc.createElement('div');
      bar.className = 'los-glitch-slit';
      bar.style.top = (Math.random() * 90) + '%';
      bar.style.height = (Math.random() * 8 + 3) + '%';
      layer.appendChild(bar);
      wrap.appendChild(layer);
      glitchItems.push({ el: layer, kind: kind });
    });
    if (kind === 'burst') {
      var flash = doc.createElement('div');
      flash.className = 'los-red-flash';
      flash.style.pointerEvents = 'none';
      wrap.appendChild(flash);
      glitchItems.push({ el: flash, kind: 'burst' });
      wrap.classList.add('is-shaking');
      global.setTimeout(function () { wrap.classList.remove('is-shaking'); }, G.shakeMs);
      global.setTimeout(function () { removeGlitch('burst'); }, G.layerMs);
    }
  }
  function removeGlitch(kind) {
    glitchItems = glitchItems.filter(function (item) {
      if (item.kind !== kind) return true;
      if (item.el.parentNode) item.el.parentNode.removeChild(item.el);
      return false;
    });
  }
  // --- глитч-белиберда: «слетает шрифт» половины интерфейса (v1.1.8) --------
  // Оригинал текста хранится в LOS.ui._garbled; восстановление — только если элемент
  // всё ещё показывает наш шум (легитимное обновление UI не затираем). Повторный
  // burst сначала восстанавливает оригинал, потом шумит заново.
  var GARBLE_ALPHABET = 'АБВГДЕЖЗИКЛМНОПРСТФХЦЧШЭЮЯабвгдежзиклмнпрстфхцчшщэюя0123456789#%&@§▓▒░█';
  function garbleString(text) {
    var out = '';
    for (var i = 0; i < text.length; i += 1) {
      var ch = text[i];
      if (ch === ' ' || ch === '\n' || ch === '\t') { out += ch; continue; }
      out += GARBLE_ALPHABET[Math.floor(Math.random() * GARBLE_ALPHABET.length)];
    }
    return out;
  }
  LOS.ui._garbled = [];
  LOS.ui.restoreGarbledText = function () {
    var items = LOS.ui._garbled || [];
    items.forEach(function (it) {
      try { if (it.el.textContent === it.garbled) it.el.textContent = it.text; } catch (err) { /* элемент ушёл */ }
    });
    LOS.ui._garbled = [];
    if (LOS.ui._garbleTimer) { global.clearTimeout(LOS.ui._garbleTimer); LOS.ui._garbleTimer = null; }
  };
  function garbleTextBurst() {
    var root = LOS.ui.screenEl || LOS.ui.canvasWrap;
    if (!root || !root.querySelectorAll) return;
    LOS.ui.restoreGarbledText();
    var G = DATA.engine.glitch;
    var share = (typeof G.textShare === 'number') ? G.textShare : 0.5;
    var ms = (typeof G.textMs === 'number') ? G.textMs : 750;
    var pool = [];
    var all = root.querySelectorAll('*');
    for (var i = 0; i < all.length; i += 1) {
      var elx = all[i];
      var t = '';
      try { t = elx.textContent || ''; } catch (err) { continue; }
      if (!t.trim()) continue;
      if (elx.children && elx.children.length) continue;
      if (elx === LOS.ui.princeEl || elx === LOS.ui.princeCaptionEl) continue;
      pool.push(elx);
    }
    for (var j = pool.length - 1; j > 0; j -= 1) {
      var k = Math.floor(Math.random() * (j + 1));
      var tmp = pool[j]; pool[j] = pool[k]; pool[k] = tmp;
    }
    var count = Math.max(1, Math.floor(pool.length * share));
    var items = [];
    for (var m = 0; m < count && m < pool.length; m += 1) {
      var el2 = pool[m];
      var garbled = garbleString(el2.textContent || '');
      items.push({ el: el2, text: el2.textContent, garbled: garbled });
      el2.textContent = garbled;
    }
    LOS.ui._garbled = items;
    LOS.ui._garbleTimer = global.setTimeout(function () { LOS.ui.restoreGarbledText(); }, ms);
  }
  LOS.ui.garbleTextBurst = garbleTextBurst;

  LOS.ui.glitch = function (kind) {
    if (kind === 'stop') { removeGlitch('patch'); return; }
    addGlitchLayers(kind);
    if (kind === 'burst') garbleTextBurst();
  };
  LOS.ui.glitchCount = function (kind) {
    return glitchItems.filter(function (item) { return item.kind === kind; }).length;
  };
  LOS.bus.on('patch:start', function () { LOS.ui.glitch('patch'); });
  LOS.bus.on('patch:end', function (payload) {
    LOS.ui.glitch('stop');
    if (payload && payload.ok === false) LOS.ui.glitch('burst');
  });
  LOS.ui.destroy = function () {
    if (LOS.ui.restoreGarbledText) LOS.ui.restoreGarbledText();
    if (LOS.ui.rafId) {
      global.cancelAnimationFrame(LOS.ui.rafId);
      LOS.ui.rafId = null;
    }
    if (LOS.ui.renderer) {
      LOS.ui.renderer.dispose();
      LOS.ui.renderer = null;
    }
    LOS.ui._cleanups.forEach(function (fn) { try { fn(); } catch (e) { /* игнор */ } });
    LOS.ui._cleanups = [];
  };
})(window);
