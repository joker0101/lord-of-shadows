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
        var ov = LOS.ui.overlayF3;
        if (ov) ov.classList.toggle('is-on');
      } else if ((e.key === 'q' || e.key === 'Q') && !/(INPUT|TEXTAREA)/.test((e.target && e.target.tagName) || '')) {
      // M1: Q — тоже ТИШИНА (только на игровом экране)
      if (LOS.state.screen === 'game') toggleGhost();
    } else if (e.key === 'Escape') {
        if (LOS.ui.selectedNodeId) {
          LOS.ui.selectedNodeId = null;
          clearSelection();
        }
        if (LOS.ui.machinePanel) LOS.ui.machinePanel.classList.remove('is-open');
        refreshMusicContext();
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
    box.appendChild(list);
    box.appendChild(el('div', 'menu-disclaimer', DATA.disclaimer));
    box.appendChild(el('div', 'menu-build', 'build: ' + (LOS.BUILD || '—')));
    screen.appendChild(box);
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
          LOS.intro.showBriefing(function () {
            LOS.startGame();
            LOS.ui.fitCamera();
          });
        });
      } else {
        showScreen('game');
        startEngineIfNeeded();
        LOS.startGame();
        LOS.ui.fitCamera();
        if (LOS.audio) LOS.audio.updateContext(LOS.gameContext());
      }
    } else if (id === 'continue') {
      if (LOS.continueGame()) {
        showScreen('game');
        startEngineIfNeeded();
        LOS.startGame();
        LOS.ui.fitCamera();
        if (LOS.audio) LOS.audio.updateContext(LOS.gameContext());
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
      if (a.id === 'ghost') btn.id = 'ghost-toggle'; // M1 v1.0.6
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
    LOS.ui.canvasWrap = canvasWrap; // v1.0.5: ссылка на wrapper для click-обработчика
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
    tooltip.style.pointerEvents = 'none'; // v1.0.5: не ловим клики
    screen.appendChild(tooltip);
    LOS.ui.tooltipEl = tooltip;

    // слой подписей узлов (DOM-overlay с проекцией, всегда виден) — над canvas
    var labels = el('div', 'node-labels');
    labels.style.pointerEvents = 'none'; // v1.0.5: не ловим клики
    canvasWrap.appendChild(labels);
    LOS.ui.labelsEl = labels;
    LOS.ui.labels = {};

    // F3-оверлей
    var f3 = el('div', 'overlay-f3');
    f3.style.pointerEvents = 'none'; // v1.0.5: не ловим клики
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
    return screen;
  }

  function onAction(id) {
    if (id === 'ghost') toggleGhost();
    else if (id === 'pause') {
      var paused = LOS.togglePause();
      LOS.ui.hudRefs.action_pause.textContent = paused ? '▶' : '⏸';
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
      lbl.style.color = col;
      lbl.style.display = 'block';
      if (LOS.ui.selectedNodeId === n.id) {
        lbl.classList.add('is-selected');
      } else {
        lbl.classList.remove('is-selected');
      }
      lbl.classList.toggle('is-marked', n.id === LOS.state.markedId); // M2 v1.0.6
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

  // --- ввод на canvas --------------------------------------------------------
  function bindCanvas(canvas) {
    var drag = null;
    // v1.0.5: drag-гард — pointer-drag по canvas (moved>3px) не порождает клик.
    // Помечаем LOS.ui._dragMoved; wrapper-click-обработчик проверяет и сбрасывает.
    canvas.addEventListener('pointerdown', function (e) {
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
    // v1.0.5: click-обработчик на wrapper (capture:true) — ловит клики по полю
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
          // v1.0.5: логирование ошибок клика (тост — этап C)
          if (LOS.addLog) LOS.addLog('click: ' + (err && err.message ? err.message : String(err)));
        }
      }, { capture: true });
    }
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

  // v1.0.5: screenToWorld удалён — pickNode считает прямо в пикселях canvas.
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
    // v1.0.5: px/py — пиксели canvas; dx/dy — напрямую к проекции узла (без двойной конвертации)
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
  // v1.0.6(B2): музыка по месту — после смены панели/выбора пересчитать контекст
  function refreshMusicContext() {
    if (LOS.audio && LOS.gameContext) LOS.audio.updateContext(LOS.gameContext());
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
      if (LOS.ui.machinePanel) LOS.ui.machinePanel.classList.remove('is-open');
      refreshMusicContext();
      return;
    }
    if (LOS.audio) LOS.audio.sfx('click', 0.3);
    if (node.owned) {
      // клик по owned → выделить + панель «МАШИНА: <id>»
      LOS.ui.selectedNodeId = node.id;
      if (LOS.ui.labels[node.id]) LOS.ui.labels[node.id].classList.add('is-selected');
      openMachinePanel(node.id);
    } else if (node.kind === 'isp') {
      // v1.0.5: гейт снят — ISP-1 всегда кликом вызывает tryCaptureNode
      // (ядро само эмитит av:open, core.js). Раньше при !ringRevealed был
      // «Маршрута нет» + return, и AV-конфликт из живого клика открыть было невозможно.
      clearSelection();
      LOS.ui.selectedNodeId = node.id;
      if (LOS.ui.labels[node.id]) LOS.ui.labels[node.id].classList.add('is-selected');
      refreshMusicContext();
      LOS.tryCaptureNode(node.id); // откроет AV-конфликт
    } else {
      if (node.kind === 'ring' && !LOS.state.ringRevealed) {
        flashTooltip(e, 'Маршрута нет: сервер провайдера закрыт');
        return;
      }
      clearSelection();
      LOS.ui.selectedNodeId = node.id;
      if (LOS.ui.labels[node.id]) LOS.ui.labels[node.id].classList.add('is-selected');
      refreshMusicContext();
      LOS.tryCaptureNode(node.id);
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
      if (st.lost) rows.push('<div class="tooltip__row" style="color:#ff4d5e">УТЕРЯН: копия удалена AV</div>');
      else if (st.quiet > 0) rows.push('<div class="tooltip__row" style="color:#29d9ff">Тихий режим</div>');
    } else {
      rows.push('<div class="tooltip__row">Захват: ' + (st.defense ? ((1 + 0.25 * (def - 1)).toFixed(2) + '×') : '—') + '</div>');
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
    if (refs.cpu) refs.cpu.textContent = String(Math.round(LOS.state.cpu));
    if (refs.btc) refs.btc.textContent = String(Math.round(LOS.state.btc));
    if (refs.data) refs.data.textContent = String(Math.round(LOS.state.data));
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
    // M1: подсветка ТИШИНЫ на кнопке
    if (refs.action_ghost) refs.action_ghost.classList.toggle('action-btn--active', !!LOS.state.ghost);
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

    modal.querySelector('#settings-close').addEventListener('click', function () {
      modal.classList.remove('is-open');
      if (modal.parentNode) modal.parentNode.removeChild(modal);
    });
  }

  // --- панель «МАШИНА: PC-01» (пункт 2) ---------------------------------------
  LOS.ui.machinePanel = null;

  function openMachinePanel(nodeId) {
    var node = LOS.state.nodes[nodeId];
    if (!node || !node.owned) return;
    var doc = global.document;
    if (!LOS.ui.machinePanel) {
      var modal = doc.createElement('div');
      modal.className = 'modal machine-modal';
      modal.style.pointerEvents = 'none'; // v1.0.5: backdrop не ловит клики (второй клик был мёртв)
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
      if (mbox) mbox.style.pointerEvents = 'auto'; // v1.0.5: панель ловит клики
      modal.querySelector('#machine-close').addEventListener('click', function () {
        LOS.ui.machinePanel.classList.remove('is-open');
        refreshMusicContext();
      });
    }
    LOS.ui.machinePanel.classList.add('is-open');
    LOS.ui.machinePanel.querySelector('#machine-title').textContent =
      DATA.ui.machine.title + ': ' + node.id;
    renderMachineBody(nodeId);
    refreshMusicContext();
  }
  // публичный проброс для тестов (п.1.2 регресс-тест)
  LOS.ui.openMachinePanel = openMachinePanel;

  // v1.0.6 M1: ТИШИНА — неделя без detection/notice, доход x0.5, музыка душится
  function toggleGhost() {
    LOS.state.ghost = !LOS.state.ghost;
    if (LOS.ui.hudRefs.action_ghost) LOS.ui.hudRefs.action_ghost.classList.toggle('action-btn--active', LOS.state.ghost);
    LOS.log(LOS.state.ghost ? 'ТИШИНА: следов нет. Доход -50%, риска нет.' : 'ТИШИНА снята: доход как обычно, риск снова растёт.');
    refreshMusicContext();
    if (LOS.audio) LOS.audio.sfx('click', 0.25);
  }

  // v1.0.6 M2: МЕТКА — одна на сеть; клик по меченому снимает, по другому переносит
  function toggleMark(nodeId) {
    var node = LOS.state.nodes[nodeId];
    if (!node || !node.owned) {
      LOS.log('МЕТКА ставится только на свой узел.');
      return;
    }
    if (LOS.state.markedId === nodeId) {
      LOS.state.markedId = null;
      LOS.log('Метка снята.');
    } else {
      LOS.state.markedId = nodeId;
      LOS.log('Метка на ' + nodeId + ': +3 CPU/нед.');
    }
    // обновить живую кнопку в панели (если открыта именно эта машина)
    if (LOS.ui.machinePanel) {
      var b = LOS.ui.machinePanel.querySelector('#machine-mark');
      if (b) b.textContent = (LOS.state.markedId === nodeId) ? 'СНЯТЬ МЕТКУ' : 'МЕТКА';
    }
    if (LOS.audio) LOS.audio.sfx('click', 0.2);
  }

  function renderMachineBody(nodeId) {
    var node = LOS.state.nodes[nodeId];
    var body = LOS.ui.machinePanel.querySelector('#machine-body');
    if (!node) return;
    var M = DATA.ui.machine;
    var income = LOS.nodeIncome(node);
    var risk = 100 * LOS.nodeNoticeChance(node);
    var riskLevel = risk < 1 ? 'low' : (risk < 5 ? 'mid' : 'high');
    var pips = '';
    for (var i = 0; i < 6; i += 1) {
      pips += '<span class="pip' + (i < node.defense ? ' is-on' : '') + '">▮</span>';
    }
    var status = node.lost ? DATA.ui.machine.lost : (node.quiet > 0 ? DATA.ui.machine.quiet : 'ONLINE');
    var statusColor = node.lost ? '#ff4d5e' : (node.quiet > 0 ? '#29d9ff' : '#00ff9c');
    var bodyHtml = [
      '<div class="machine-grid">',
      '  <div class="machine-svg-wrap">', svgSchema(), '</div>',
      '  <div class="machine-stats">',
      '    <div class="machine-row"><span>' + M.power + '</span><b>' + node.power + '</b></div>',
      '    <div class="machine-row"><span>' + M.drain + '</span><b>' + node.drain + '%</b></div>',
      '    <div class="machine-row"><span>' + M.income + '</span><b>' + income + '</b></div>',
      '    <div class="machine-row"><span>' + M.defense + '</span><span class="machine-pips">' + pips + '</span></div>',
      '    <div class="machine-row"><span>' + M.risk + '</span><b id="machine-risk-val" class="machine-risk-' + riskLevel + '">' + risk.toFixed(2) + '%/нед</b></div>',
      '    <div class="machine-row"><span>' + M.avStatus + '</span><b style="color:' + statusColor + '">' + status + '</b></div>',
      '  </div>',
      '</div>',
      '<div class="machine-drain">',
      '  <label>ДРЕНАЖ <span class="machine-drain-val">' + node.drain + '%</span></label>',
      '  <input type="range" id="machine-drain-slider" min="' + DATA.balance.drain.min + '" max="' + DATA.balance.drain.max + '" step="' + DATA.balance.drain.step + '" value="' + node.drain + '">',
      '  <div class="machine-drain-hint">Выше дренаж → выше доход и выше риск заметности.</div>',
      '</div>',
      '<div class="machine-actions">',
      '  <button type="button" class="btn" id="machine-terminal">Открыть терминал</button>',
      '  <button type="button" class="btn" id="machine-mark">' + (LOS.state.markedId === nodeId ? 'СНЯТЬ МЕТКУ' : 'МЕТКА') + '</button>',
      '</div>'
    ].join('');
    body.innerHTML = bodyHtml;
    var slider = body.querySelector('#machine-drain-slider');
    slider.addEventListener('input', function () {
      var v = Number(slider.value);
      node.drain = v;
      body.querySelector('.machine-drain-val').textContent = v + '%';
      // пересчёт риска в реальном времени
      var r = 100 * LOS.nodeNoticeChance(node);
      var lvl = r < 1 ? 'low' : (r < 5 ? 'mid' : 'high');
      var riskEl = body.querySelector('#machine-risk-val');
      if (riskEl) {
        riskEl.textContent = r.toFixed(2) + '%/нед';
        riskEl.className = 'machine-risk-' + lvl;
      }
      LOS.bus.emit('state:change');
    });
    body.querySelector('#machine-terminal').addEventListener('click', function () {
      LOS.terminal.open(nodeId);
    });
    var markBtnEl = body.querySelector('#machine-mark');
    if (markBtnEl) markBtnEl.addEventListener('click', function () { toggleMark(nodeId); });
    // VFX: искры дренажа ≥25
    if (node.drain >= 25 && LOS.ui.scene && LOS.settings.anims !== false) {
      LOS.ui.scene.spawnDrainSparks(node.x, node.y, node.z, 26);
    }
  }

  function svgSchema() {
    return [
      '<svg class="machine-svg" viewBox="0 0 200 130" xmlns="http://www.w3.org/2000/svg">',
      '  <rect x="30" y="20" width="140" height="90" rx="6" fill="none" stroke="#00ff9c" stroke-width="2"/>',
      '  <rect x="45" y="35" width="110" height="60" rx="3" fill="#0a1418" stroke="#29d9ff" stroke-width="1"/>',
      '  <line x1="45" y1="100" x2="155" y2="100" stroke="#29d9ff" stroke-width="1" stroke-dasharray="3 3"/>',
      '  <line x1="60" y1="100" x2="60" y2="115" stroke="#00ff9c" stroke-width="2"/>',
      '  <line x1="140" y1="100" x2="140" y2="115" stroke="#00ff9c" stroke-width="2"/>',
      '  <line x1="90" y1="20" x2="90" y2="35" stroke="#b07cff" stroke-width="1.5"/>',
      '  <line x1="110" y1="20" x2="110" y2="35" stroke="#b07cff" stroke-width="1.5"/>',
      '  <circle cx="90" cy="20" r="2.5" fill="#b07cff"/>',
      '  <circle cx="110" cy="20" r="2.5" fill="#b07cff"/>',
      '  <path d="M60 58 L100 50 L140 58" fill="none" stroke="#29d9ff" stroke-width="1.5" stroke-dasharray="2 2"/>',
      '  <circle cx="100" cy="64" r="3" fill="#29d9ff"/>',
      '  <text x="100" y="124" text-anchor="middle" fill="#2f6f8f" font-size="8" font-family="monospace">PC-01 · 1995</text>',
      '</svg>'
    ].join('');
  }

  // --- панель «ЭВОЛУЦИЯ — МОДУЛИ ЯДРА» (пункт 4) -----------------------------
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
        if (LOS.audio) LOS.audio.updateContext(LOS.gameContext());
      });
    }
    LOS.ui.evolutionPanel.classList.add('is-open');
    LOS.state.evolutionOpen = true;
    renderEvolutionBody();
    if (LOS.audio) LOS.audio.updateContext(LOS.gameContext());
  }

  function renderEvolutionBody() {
    var body = LOS.ui.evolutionPanel.querySelector('#evo-body');
    var html = '<div class="evo-hint">' + DATA.evolution.buyHint + '</div>';
    // сетка по веткам
    DATA.evolution.branches.forEach(function (branch) {
      html += '<div class="evo-branch"><div class="evo-branch-label" style="color:' + branch.color + '">' + branch.label + '</div><div class="evo-grid">';
      DATA.evolution.modules.forEach(function (mod) {
        if (mod.branch !== branch.id) return;
        var installed = LOS.state.modules[mod.id];
        var reqMet = LOS.moduleReqMet(mod);
        var canBuy = !installed && reqMet && LOS.state.cpu >= mod.cost;
        html += '<div class="evo-card' + (installed ? ' is-installed' : '') + (reqMet ? '' : ' is-locked') + '" data-mod="' + mod.id + '">';
        html += '<svg class="evo-icon" viewBox="0 0 20 20"><path d="' + DATA.evolution.icons[mod.icon] + '" fill="none" stroke="' + branch.color + '" stroke-width="1.5"/></svg>';
        html += '<div class="evo-card__name">' + mod.name + '</div>';
        html += '<div class="evo-card__desc">' + mod.desc + '</div>';
        html += '<div class="evo-card__cost">' + mod.cost + ' CPU</div>';
        if (installed) html += '<div class="evo-card__state">Установлено</div>';
        else if (!reqMet) html += '<div class="evo-card__state">🔒 ' + (mod.dataReq ? 'DATA ≥' + mod.dataReq : 'требует ' + mod.req) + '</div>';
        else html += '<button type="button" class="btn evo-buy" data-buy="' + mod.id + '">Инъекция · ' + mod.cost + '</button>';
        html += '</div>';
      });
      html += '</div></div>';
    });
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
      modal.querySelector('#hiding-close').addEventListener('click', function () { LOS.ui.hidingClose(true); });
    }
    LOS.ui.hidingModal.classList.add('is-open');
    LOS.state.hidingOpen = true;
    LOS.ui.hidingModal.querySelector('#hiding-title').textContent = DATA.hiding.title;
    startHidingWaves(nodeId);
    if (LOS.audio) LOS.audio.updateContext(LOS.gameContext());
  };

  LOS.ui.hidingClose = function (failed) {
    if (LOS.ui.hidingModal) {
      if (LOS.ui.hidingWaveTimer) global.clearTimeout(LOS.ui.hidingWaveTimer);
      if (LOS.ui.hidingActionTimer) global.clearInterval(LOS.ui.hidingActionTimer);
      LOS.ui.hidingModal.classList.remove('is-open');
      LOS.ui.hidingModal = null;
      LOS.state.hidingOpen = false;
      LOS.bus.emit('hiding:close');
      if (LOS.audio) LOS.audio.updateContext(LOS.gameContext());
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
        html += '<button type="button" class="btn hiding-btn" data-hiding="' + a.id + '" disabled>' + a.label + '</button>';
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
        var btn = e.target.closest ? e.target.closest('[data-hiding]') : null;
        if (!btn || btn.disabled) return;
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
        (t.id === 'awakening' ? '<button type="button" class="btn music-theme" data-theme="' + t.id + '">' + M.setMenuTheme + '</button>' : '') +
        '</div>';
    });
    html += '</div>';
    html += '<div class="music-current">' + M.current + '<b>' + (LOS.audio ? LOS.audio.trackDisplay : '—') + '</b></div>';
    body.innerHTML = html;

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
        if (LOS.audio) { LOS.audio.setTrack(id, true); LOS.audio.startMusic(); }
        renderMusicBody();
      });
    });
  }

  // --- подписки на шину ------------------------------------------------------
  LOS.bus.on('state:change', function () {
    updateHud();
    // контекстная смена трека (только в игре, авто-режим)
    if (LOS.state.screen === 'game' && LOS.audio) {
      LOS.audio.updateContext(LOS.gameContext());
    }
  });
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
  // старт захвата узла → модем-звук с профилем по текущему году (п.3.2)
  LOS.bus.on('capture:start', function () {
    if (LOS.audio && LOS.modem && LOS.audio.modem) {
      var profile = LOS.modem.profileForYear(LOS.state.year);
      LOS.audio.modem(profile);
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
    // захваченные ПК должны быть видны: синхронизируем scene, затем перефит-камеру
    if (LOS.ui.scene) syncSceneToState();
    if (LOS.ui.camera && typeof LOS.ui.fitCamera === 'function') {
      LOS.ui.fitCamera();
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
  // hiding-миниигра: открыть модалку, мир авто-пауза
  LOS.bus.on('hiding:open', function (nodeId) {
    if (LOS.audio) LOS.audio.sfx('notice', 0.7);
    if (!LOS.state.paused) LOS.togglePause();
    LOS.ui.openHiding(nodeId);
  });
  LOS.bus.on('hiding:close', function () {
    if (!LOS.state.paused) LOS.togglePause(); // восстанавливаем паузу
    if (LOS.audio) LOS.audio.setAlarm(false);
  });
  // «заметил» → красный пульс на узле + запуск hiding-миниигры
  LOS.bus.on('node:noticed', function (nodeId) {
    var n = LOS.state.nodes[nodeId];
    if (n && LOS.ui.scene && LOS.settings.anims !== false) {
      LOS.ui.scene.spawnNoticePulse(n.x, n.y, n.z, 26);
      LOS.ui.scene.spawnWave(n.x, n.y, n.z, 120, 'isp');
    }
    if (LOS.audio) LOS.audio.sfx('notice', 0.8);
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
    triggerLostOverlay();
    if (LOS.audio) {
      LOS.audio.modemDrop();
      LOS.audio.sfx('loss', 0.7);
    }
  });

  // full-screen цифровой глитч ~600мс + красная вспышка-виньетка ~250мс + тряска ~300мс
  function triggerLostOverlay() {
    var doc = global.document;
    var wrap = doc.querySelector('.canvas-wrap');
    if (!wrap) return;
    // 3 цветных оверлея для RGB-расщепления
    var layers = ['los-glitch-r', 'los-glitch-g', 'los-glitch-b'];
    layers.forEach(function (cls) {
      var layer = doc.createElement('div');
      layer.className = 'los-glitch-layer ' + cls;
      layer.style.pointerEvents = 'none'; // v1.0.5: глитч-слои не ловят клики
      wrap.appendChild(layer);
      // одна рандомная горизонтальная полоса (срез) — CSS через стили
      var bar = doc.createElement('div');
      bar.className = 'los-glitch-slit';
      bar.style.top = (Math.random() * 90) + '%';
      bar.style.height = (Math.random() * 8 + 3) + '%';
      layer.appendChild(bar);
      // скин через 0.6с
      global.setTimeout(function () {
        if (layer.parentNode) layer.parentNode.removeChild(layer);
      }, 620);
    });
    // красная вспышка-виньетка ~250мс
    var flash = doc.createElement('div');
    flash.className = 'los-red-flash';
    flash.style.pointerEvents = 'none'; // v1.0.5
    wrap.appendChild(flash);
    global.setTimeout(function () {
      if (flash.parentNode) flash.parentNode.removeChild(flash);
    }, 250);
    // тряска wrap ~300мс
    wrap.classList.add('is-shaking');
    global.setTimeout(function () {
      wrap.classList.remove('is-shaking');
    }, 300);
  };
  // инъекция модуля → VFX + звук
  LOS.bus.on('module:install', function () {
    if (LOS.audio) LOS.audio.sfx('inject', 0.6);
  });
  // декодер активирован → шиммер
  LOS.bus.on('data:change', function () { /* HUD data-chip обновлён в updateHud */ });

  // автосмена треков по состоянию
  LOS.bus.on('screen:change', function (name) {
    if (!LOS.audio) return;
    if (name === 'game') LOS.audio.updateContext(LOS.gameContext());
    else if (name === 'menu') LOS.audio.updateContext('menu');
  });
  LOS.bus.on('av:open', function () {
    if (LOS.audio) LOS.audio.playTrack(LOS.audio.trackFor('av'));
  });
  LOS.bus.on('av:close', function () {
    if (LOS.audio) LOS.audio.updateContext(LOS.state.screen === 'game' ? LOS.gameContext() : 'menu');
  });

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
