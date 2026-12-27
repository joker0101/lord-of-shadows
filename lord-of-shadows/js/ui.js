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
    musicEl: null,
    noBackendEl: null,
    canvas: null,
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
    _cleanups: []
  };

  function el(tag, className, text) {
    var node = doc.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
  }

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

    // событие F3 — бекенд + FPS
    var onKey = function (e) {
      if (e.key === 'F3') {
        e.preventDefault();
        var ov = LOS.ui.overlayF3;
        if (ov) ov.classList.toggle('is-on');
      }
    };
    global.addEventListener('keydown', onKey);
    LOS.ui._cleanups.push(function () { global.removeEventListener('keydown', onKey); });

    showScreen('menu');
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

  // --- меню -------------------------------------------------------------------
  function buildMenu() {
    var screen = el('div', 'screen screen-menu');
    var box = el('div', 'menu-box');
    box.appendChild(el('div', 'menu-title', DATA.ui.menu.title));
    box.appendChild(el('div', 'menu-subtitle', DATA.ui.menu.subtitle));
    var list = el('div', 'menu-list');
    DATA.ui.menu.buttons.forEach(function (b) {
      var btn = el('button', 'menu-btn', b.label);
      btn.setAttribute('data-menu', b.id);
      btn.addEventListener('click', function () {
        // первый жест — контекст + музыка
        if (LOS.audio) { LOS.audio.resume(); LOS.audio.startMusic(); LOS.audio.sfx('click', 0.4); }
        onMenu(b.id);
      });
      list.appendChild(btn);
    });
    box.appendChild(list);
    box.appendChild(el('div', 'menu-disclaimer', DATA.disclaimer));
    screen.appendChild(box);
    return screen;
  }

  function onMenu(id) {
    if (id === 'new') {
      LOS.newGame();
      if (LOS.settings.showIntro) {
        showScreen('game');
        startEngineIfNeeded();
        LOS.intro.start(function () {
          LOS.intro.showBriefing(function () {
            LOS.startGame();
          });
        });
      } else {
        showScreen('game');
        startEngineIfNeeded();
        LOS.startGame();
      }
    } else if (id === 'continue') {
      if (LOS.continueGame()) {
        showScreen('game');
        startEngineIfNeeded();
        LOS.startGame();
      }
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

    var actions = el('div', 'actions');
    DATA.ui.actions.forEach(function (a) {
      var btn = el('button', 'action-btn', a.label);
      btn.setAttribute('data-action', a.id);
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

    var stage = el('div', 'stage');
    var canvasWrap = el('div', 'canvas-wrap');
    var canvas = doc.createElement('canvas');
    canvas.className = 'los-canvas';
    canvasWrap.appendChild(canvas);
    stage.appendChild(canvasWrap);

    var side = el('div', 'side');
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
      legendBody.appendChild(el('div', 'legend-row', '▸ ' + t.label));
    });
    DATA.legend.statuses.forEach(function (t) {
      legendBody.appendChild(el('div', 'legend-row', '▸ ' + t.label));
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
    screen.appendChild(tooltip);
    LOS.ui.tooltipEl = tooltip;

    // F3-оверлей
    var f3 = el('div', 'overlay-f3');
    f3.innerHTML = '<div class="overlay-f3__row" id="f3-backend"></div><div class="overlay-f3__row" id="f3-music"></div><div class="overlay-f3__row" id="f3-fps"></div>';
    screen.appendChild(f3);
    LOS.ui.overlayF3 = f3;
    LOS.ui.backendEl = f3.querySelector('#f3-backend');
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
    return screen;
  }

  function onAction(id) {
    if (id === 'pause') {
      var paused = LOS.togglePause();
      LOS.ui.hudRefs.action_pause.textContent = paused ? '▶' : '⏸';
      if (LOS.audio) LOS.audio.sfx('click', 0.2);
    } else if (id === 'speed1' || id === 'speed2' || id === 'speed4') {
      LOS.setSpeed(Number(id.replace('speed', '')));
      if (LOS.audio) LOS.audio.sfx('click', 0.2);
    } else if (id === 'fullscreen') {
      toggleFullscreen();
    }
  }

  // --- движок ----------------------------------------------------------------
  function startEngineIfNeeded() {
    if (LOS.ui.renderer) return;
    var canvas = LOS.ui.canvas;
    if (!canvas) return;
    var backend = LOS.pickBackend();

    if (backend === 'flat2d') {
      // нет ни WebGPU, ни WebGL2 — плоский 2D-фолбэк сетей + панель сообщения
      LOS.ui.renderer = LOS.Flat2DRenderer.create(canvas);
      LOS.ui.renderer.init().then(function (r) {
        LOS.ui.renderer = r;
        LOS.camera = LOS.ui.camera;
        syncSceneToState();
        resizeCanvas();
        if (!LOS.ui.rafId) loop();
        showNoBackendPanel();
      }).catch(function () {
        LOS.addLog('Графический бэкенд недоступен.');
        showNoBackendPanel();
      });
      return;
    }

    var renderer;
    if (backend === 'webgpu') {
      renderer = LOS.GPUBackend.create(canvas);
    } else {
      renderer = LOS.GLBackend.create(canvas);
    }
    renderer.init().then(function (r) {
      LOS.ui.renderer = r;
      LOS.camera = LOS.ui.camera;
      syncSceneToState();
      resizeCanvas();
      if (!LOS.ui.rafId) loop();
    }).catch(function () {
      // WebGPU не сработал — фолбэк на WebGL2
      if (LOS.GLBackend.canWebGL2(global)) {
        var gl = LOS.GLBackend.create(canvas);
        gl.init().then(function (g) {
          LOS.ui.renderer = g;
          LOS.camera = LOS.ui.camera;
          syncSceneToState();
          resizeCanvas();
          if (!LOS.ui.rafId) loop();
        }).catch(function () {
          LOS.addLog('Графический бэкенд недоступен.');
          showNoBackendPanel();
        });
      } else {
        // и WebGL2 нет — плоский 2D-фолбэк
        LOS.ui.renderer = LOS.Flat2DRenderer.create(canvas);
        LOS.ui.renderer.init().then(function (r) {
          LOS.ui.renderer = r;
          LOS.camera = LOS.ui.camera;
          syncSceneToState();
          resizeCanvas();
          if (!LOS.ui.rafId) loop();
          showNoBackendPanel();
        });
      }
    });
  }

  // Пункт 4: центральная панель «3D-бэкенд недоступен…» + кнопка «Продолжить»
  function showNoBackendPanel() {
    if (LOS.ui.noBackendEl) return;
    var overlay = document.createElement('div');
    overlay.className = 'overlay-backend-msg';
    overlay.innerHTML = [
      '<div class="backend-msg">',
      '  <div class="backend-msg__title">3D-бэкенд недоступен в этом браузере.</div>',
      '  <div class="backend-msg__text">Ролик и текстовые части работают; сеть будет показана схематично.</div>',
      '  <button type="button" id="backend-continue">Продолжить</button>',
      '</div>'
    ].join('');
    document.body.appendChild(overlay);
    LOS.ui.noBackendEl = overlay;
    overlay.querySelector('#backend-continue').addEventListener('click', function () {
      overlay.classList.add('is-off');
      var el = overlay;
      setTimeout(function () { if (el.parentNode) el.parentNode.removeChild(el); }, 300);
      LOS.ui.noBackendEl = null;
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
          owned: n.owned, hidden: n.hidden, visible: n.visible, capturing: false, income: n.income };
        scene.addNode(sn);
      } else {
        sn.owned = n.owned;
        sn.hidden = n.hidden;
        sn.visible = n.visible;
        sn.capturing = n.capturing;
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
    if (!canvas || !LOS.ui.renderer) return;
    var wrap = canvas.parentNode;
    var w = wrap.clientWidth || global.innerWidth;
    var h = wrap.clientHeight || global.innerHeight;
    LOS.ui.renderer.resize(w, h, global.devicePixelRatio || 1);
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

  function loop() {
    LOS.ui.rafId = global.requestAnimationFrame(function () { loop(); });
    var now = (global.performance && global.performance.now) ? global.performance.now() : Date.now();
    var dt = LOS.ui.lastFrame ? Math.min(0.05, (now - LOS.ui.lastFrame) / 1000) : 0;
    LOS.ui.lastFrame = now;

    var animsOn = LOS.settings.anims !== false;
    if (LOS.ui.scene) {
      LOS.ui.scene.update(dt, animsOn);
    }
    if (LOS.ui.renderer && LOS.ui.camera && LOS.ui.scene) {
      var canvas = LOS.ui.canvas;
      var aspect = (canvas.width || 1) / (canvas.height || 1);
      LOS.ui.camera.update(aspect);
      var view = LOS.ui.scene.buildView(LOS.ui.camera, now / 1000, animsOn, LOS.ui.hoverNode);
      LOS.ui.renderer.render(view);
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
      LOS.ui.musicEl.textContent = 'music: ' + (LOS.audio.started ? 'running' : 'stopped') +
        ', sfx: ' + (LOS.audio.sfxCount || 0) + ' событий';
    }
  }

  // --- ввод на canvas --------------------------------------------------------
  function bindCanvas(canvas) {
    var drag = null;
    canvas.addEventListener('pointerdown', function (e) {
      drag = { x: e.clientX, y: e.clientY, moved: false };
      canvas.setPointerCapture(e.pointerId);
    });
    canvas.addEventListener('pointermove', function (e) {
      if (drag) {
        var dx = e.clientX - drag.x;
        var dy = e.clientY - drag.y;
        if (Math.abs(dx) + Math.abs(dy) > 3) drag.moved = true;
        if (LOS.ui.camera) LOS.ui.camera.rotate(dx, dy);
        drag.x = e.clientX;
        drag.y = e.clientY;
      } else {
        updateHover(e);
      }
    });
    canvas.addEventListener('pointerup', function (e) {
      if (drag && !drag.moved) {
        handleClick(e);
      }
      drag = null;
    });
    canvas.addEventListener('wheel', function (e) {
      e.preventDefault();
      if (LOS.ui.camera) LOS.ui.camera.zoom(e.deltaY);
    }, { passive: false });
    canvas.addEventListener('dblclick', function (e) {
      var node = pickNode(e);
      if (node && LOS.ui.camera) {
        LOS.ui.camera.focusOn([node.x, node.y, node.z]);
      }
    });
  }

  function screenToWorld(canvas, e) {
    var rect = canvas.getBoundingClientRect();
    var nx = ((e.clientX - rect.left) / rect.width) * 2 - 1;
    var ny = -(((e.clientY - rect.top) / rect.height) * 2 - 1);
    return { x: nx, y: ny, rect: rect };
  }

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
    var p = screenToWorld(canvas, e);
    var best = null;
    var bestD = 40;
    LOS.ui.scene.nodes.forEach(function (n) {
      if (n.hidden || !n.visible) return;
      var pr = projectNode(n, LOS.ui.camera.viewProj, rect);
      if (!pr) return;
      var dx = pr.x - (p.x * rect.width + rect.width * 0.5);
      var dy = pr.y - (-p.y * rect.height + rect.height * 0.5);
      var d = Math.sqrt(dx * dx + dy * dy);
      if (d < bestD) { bestD = d; best = n; }
    });
    return best;
  }

  function handleClick(e) {
    var node = pickNode(e);
    if (!node) return;
    if (LOS.audio) LOS.audio.sfx('click', 0.3);
    if (node.owned) {
      LOS.terminal.open(node.id);
    } else if (node.kind === 'isp') {
      LOS.tryCaptureNode(node.id); // откроет AV-конфликт
    } else {
      LOS.tryCaptureNode(node.id);
    }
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
    var income = node.income || 0;
    var typeLabel = { pc: 'Домашний ПК', switch: 'Коммутатор LAN', isp: 'Сервер провайдера', ring: 'Узел кольца' }[node.kind] || node.kind;
    tt.innerHTML = [
      '<div class="tooltip__row"><b>' + node.name + '</b></div>',
      '<div class="tooltip__row">Тип: ' + typeLabel + '</div>',
      '<div class="tooltip__row">Доход: ' + income + ' CPU/нед</div>',
      '<div class="tooltip__row">ОС: Windows 95</div>',
      '<div class="tooltip__row">Адрес: ' + node.id + '@net</div>'
    ].join('');
    tt.hidden = false;
    tt.style.left = (e.clientX + 14) + 'px';
    tt.style.top = (e.clientY + 14) + 'px';
    // hover — реальное событие, но в паузе не играть
    if (LOS.audio && !LOS.state.paused) LOS.audio.sfx('hover', 0.5);
  }

  // --- HUD / лог / сводка -----------------------------------------------------
  function updateHud() {
    var refs = LOS.ui.hudRefs;
    if (refs.cpu) refs.cpu.textContent = String(Math.round(LOS.state.cpu));
    if (refs.btc) refs.btc.textContent = String(Math.round(LOS.state.btc));
    if (refs.influence) refs.influence.textContent = String(Math.round(LOS.state.influence));
    if (refs.detection) {
      refs.detection.textContent = String(Math.round(LOS.state.detection));
      refs.detection.classList.toggle('hud-chip__value--warn', LOS.state.detection >= DATA.hud.detectionWarn);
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
        var v = Number(input.value);
        val.textContent = String(v);
        LOS.setSetting(key, v);
        if (key === 'music') LOS.audio.setMusic(v / 100);
        if (key === 'effects') LOS.audio.setEffects(v / 100);
      });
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

    modal.querySelector('#settings-close').addEventListener('click', function () {
      modal.classList.remove('is-open');
      if (modal.parentNode) modal.parentNode.removeChild(modal);
    });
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

  // --- подписки на шину ------------------------------------------------------
  LOS.bus.on('state:change', function () { updateHud(); });
  LOS.bus.on('log:change', function () { renderLog(); });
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
    if (LOS.audio) LOS.audio.sfx('capture', 0.6);
  });
  LOS.bus.on('av:open', function (payload) {
    if (LOS.audio) LOS.audio.setAlarm(true);
    if (LOS.av && typeof LOS.av.openModal === 'function') {
      LOS.av.openModal(payload);
    }
  });
  LOS.bus.on('av:close', function () {
    if (LOS.audio) LOS.audio.setAlarm(false);
  });
  LOS.bus.on('av:vectors', function () { /* UI пересоберёт модалку при открытии */ });

  LOS.ui.destroy = function () {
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
