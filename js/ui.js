/*
 * ui.js — весь DOM-интерфейс игры «Lord of Shadows.exe» (Этап 2):
 * главное меню (с «Продолжить» по сейву, подтверждением «Новой игры» и «Полным экраном»),
 * HUD (4 ресурса, дата «2005 · Н1», эра «ЭПОХА CRT», пауза, полный экран, скорость x1/x2/x4),
 * панель паузы с кнопкой «Сохранить», 3 обучающие подсказки, лог (до 50), вкладки,
 * кнопки действий, дерево эволюции, тултипы и модалки.
 * Вся связь с ядром и картой — через шину LOS.bus и публичные методы LOS.
 */
(function (global) {
  'use strict';

  var DATA = global.LOS_DATA;
  var LOS = global.LOS;
  var C = DATA.config;
  var doc = global.document;

  var shell = null;
  var menuScreen = null;
  var gameScreen = null;
  var viewMap = null;
  var viewEvo = null;
  var bottomMapPane = null;
  var bottomEvoPane = null;
  var logList = null;
  var tooltipEl = null;
  var modalHost = null;
  var scanlinesEl = null;
  var pauseBanner = null;
  var tutorialBox = null;

  var hudValues = {};
  var hudChips = {};
  var detMarker = null;
  var hudDateEl = null;
  var hudEraEl = null;
  var hudControlEl = null;
  var hudNetBtn = null;
  var mapOverlayLayer = null;
  var legendPopover = null;
  var newsBar = null;
  var newsViewport = null;
  var newsTrack = null;
  var districtCardTimer = null;
  var districtCardTrafficEl = null;
  var districtCardId = null;
  var newsHover = false;
  var newsOffsetX = 0;
  var newsLastTs = 0;
  var newsRafId = null;
  var newsLoopWidth = 0;
  var pauseBtn = null;
  var pauseIcon = null;
  var hudFsBtn = null;
  var hudFsIcon = null;
  var menuContinueWrap = null;
  var menuContinueBtn = null;
  var menuFsBtn = null;
  var menuFsLabel = null;
  var menuFsIcon = null;

  var tabRefs = [];
  var actionRefs = [];
  var skillRefs = [];
  var linkRefs = [];
  var speedGroups = [];

  var activeTipEl = null;
  var currentTipKey = null;

  var activeModalType = null;
  var activeModalOverlay = null;
  var settingsModalHooks = null;

  function el(tag, className, text) {
    var node = doc.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined && text !== null) node.textContent = text;
    return node;
  }

  function clearNode(node) {
    while (node.firstChild) node.removeChild(node.firstChild);
  }

  function setTip(node, modelOrFn) {
    node.setAttribute('data-los-tip', '');
    node.__losTip = modelOrFn;
  }

  function resolveTip(node) {
    return typeof node.__losTip === 'function' ? node.__losTip() : node.__losTip;
  }

  function simpleTip(key, text) {
    return { key: key, rows: [{ text: text }] };
  }

  // ---------------------------------------------------------------------------
  // Тултип (.tooltip): без задержки и строго внутри границ окна
  // ---------------------------------------------------------------------------
  function positionTooltip(x, y) {
    if (!tooltipEl || !tooltipEl.classList.contains('is-visible')) return;
    var cfg = DATA.ui.tooltip;
    var w = tooltipEl.offsetWidth;
    var h = tooltipEl.offsetHeight;
    var vw = global.innerWidth;
    var vh = global.innerHeight;

    var left = x + cfg.offsetX;
    var top = y + cfg.offsetY;

    if (left + w > vw - cfg.margin) {
      left = x - w - cfg.offsetX;
    }
    if (top + h > vh - cfg.margin) {
      top = y - h - cfg.offsetY;
    }

    left = Math.max(cfg.margin, Math.min(left, Math.max(cfg.margin, vw - w - cfg.margin)));
    top = Math.max(cfg.margin, Math.min(top, Math.max(cfg.margin, vh - h - cfg.margin)));

    tooltipEl.style.left = Math.round(left) + 'px';
    tooltipEl.style.top = Math.round(top) + 'px';
  }

  function renderTooltipContent(model) {
    clearNode(tooltipEl);
    if (model.title) {
      var title = el('div', 'tooltip__title', model.title);
      if (model.titleTone) title.classList.add('tone-' + model.titleTone);
      tooltipEl.appendChild(title);
    }
    var rows = model.rows || [];
    rows.forEach(function (row) {
      var cls = 'tooltip__row';
      if (!model.title && rows.length === 1) cls += ' tooltip__row--single';
      if (row.tone) cls += ' tone-' + row.tone;
      tooltipEl.appendChild(el('div', cls, row.text));
    });
    currentTipKey = model.key || null;
  }

  function showTooltip(model, x, y, sourceEl) {
    if (!tooltipEl || !model) return;
    activeTipEl = sourceEl || null;
    if (model.key !== currentTipKey || model !== tooltipEl.__lastModel) {
      renderTooltipContent(model);
      tooltipEl.__lastModel = model;
    }
    tooltipEl.classList.add('is-visible');
    positionTooltip(x, y);
  }

  function hideTooltip() {
    if (!tooltipEl) return;
    tooltipEl.classList.remove('is-visible');
    activeTipEl = null;
    currentTipKey = null;
  }

  function onDocPointerOver(event) {
    var target = event.target;
    if (!target || typeof target.closest !== 'function') return;
    if (target.closest('#view-map')) return;

    var host = target.closest('[data-los-tip]');
    if (host) {
      showTooltip(resolveTip(host), event.clientX, event.clientY, host);
    } else if (activeTipEl) {
      hideTooltip();
    }
  }

  function onDocPointerMove(event) {
    if (activeTipEl && tooltipEl.classList.contains('is-visible')) {
      positionTooltip(event.clientX, event.clientY);
    }
  }

  function onDocPointerOut(event) {
    if (!activeTipEl) return;
    var toNode = event.relatedTarget;
    if (toNode && activeTipEl.contains(toNode)) return;
    if (toNode && toNode.closest && toNode.closest('[data-los-tip]')) return;
    hideTooltip();
  }

  // ---------------------------------------------------------------------------
  // HUD: ресурсы, дата «2005 · Н1», эра «ЭПОХА CRT», пауза, полный экран, скорость
  // ---------------------------------------------------------------------------
  function activeSpeedValue() {
    return LOS.state.screen === 'game' ? LOS.state.speed : LOS.settings.speed;
  }

  function buildSpeedGroup(extraClass) {
    var group = el('div', 'speed-group' + (extraClass ? ' ' + extraClass : ''));
    var buttons = [];
    DATA.speeds.forEach(function (speed) {
      var btn = el('button', 'btn speed-btn', speed.label);
      btn.type = 'button';
      btn.__speedValue = speed.value;
      btn.setAttribute('aria-label', DATA.hud.speedBtnPrefix + speed.label);
      btn.addEventListener('click', function () {
        LOS.setSpeed(speed.value, false);
      });
      group.appendChild(btn);
      buttons.push(btn);
    });
    speedGroups.push(buttons);
    syncSpeedButtons();
    return group;
  }

  function syncSpeedButtons() {
    var cur = activeSpeedValue();
    speedGroups.forEach(function (list) {
      list.forEach(function (btn) {
        btn.classList.toggle('active', btn.__speedValue === cur);
      });
    });
  }

  function syncFullscreenUi() {
    var full = LOS.isFullscreen ? LOS.isFullscreen() : false;
    if (hudFsBtn && hudFsIcon) {
      hudFsBtn.classList.toggle('is-active', full);
      hudFsBtn.setAttribute('aria-pressed', full ? 'true' : 'false');
      hudFsBtn.setAttribute('aria-label', full ? DATA.hud.fullscreenExitTip : DATA.hud.fullscreenEnterTip);
      hudFsIcon.innerHTML = LOS.util.icon(full ? 'fullscreenExit' : 'fullscreen', C.iconMedium);
    }
    if (menuFsBtn && menuFsLabel && menuFsIcon) {
      menuFsLabel.textContent = full ? DATA.menu.fullscreenExit : DATA.menu.fullscreenEnter;
      menuFsIcon.innerHTML = LOS.util.icon(full ? 'fullscreenExit' : 'fullscreen', C.iconSmall);
    }
  }

  function currentDetectionZone() {
    var val = LOS.state.resources.detection;
    var zones = DATA.hud.detectionBar.zones;
    for (var i = 0; i < zones.length; i += 1) {
      if (val >= zones[i].from && val <= zones[i].to) return zones[i].tone;
    }
    return zones[0].tone;
  }

  function syncControlChip() {
    if (!hudControlEl) return;
    var ctrl = LOS.control;
    var world = LOS.world;
    hudControlEl.textContent = LOS.util.template(DATA.hud.controlChip.format, {
      streets: ctrl ? ctrl.streetsCount : 0,
      streetsTotal: world ? world.streets.length : 0,
      sectors: ctrl ? ctrl.districtsCount : 0,
      sectorsTotal: world ? world.districts.length : 0,
      city: ctrl ? ctrl.cityPercent : 0
    });
  }

  function updateHud() {
    syncControlChip();
    DATA.hud.resources.forEach(function (r) {
      if (hudValues[r.key]) {
        var amount = LOS.state.resources[r.key];
        hudValues[r.key].textContent = r.key === 'cpu' ? LOS.formatNumber(amount) : String(amount);
      }
    });

    var bar = DATA.hud.detectionBar;
    var span = bar.max - bar.min;
    var ratio = Math.max(0, Math.min(1, (LOS.state.resources.detection - bar.min) / span));
    if (detMarker) {
      detMarker.style.left = String(ratio * C.percentBase) + '%';
    }
    var zone = currentDetectionZone();
    if (hudChips.detection) {
      hudChips.detection.classList.toggle('is-zone-amber', zone === 'amber');
      hudChips.detection.classList.toggle('is-zone-red', zone === 'red');
    }

    if (hudDateEl) {
      hudDateEl.textContent = LOS.util.template(DATA.hud.dateFormat, {
        year: LOS.state.year,
        week: LOS.state.week
      });
    }
    if (hudEraEl) {
      var era = LOS.getCurrentEra ? LOS.getCurrentEra() : DATA.eras[0];
      hudEraEl.textContent = era.name;
    }

    if (pauseBtn && pauseIcon) {
      pauseBtn.classList.toggle('is-active', !!LOS.state.paused);
      pauseBtn.setAttribute('aria-pressed', LOS.state.paused ? 'true' : 'false');
      pauseIcon.innerHTML = LOS.util.icon(LOS.state.paused ? 'play' : 'pause', C.iconMedium);
    }

    if (pauseBanner) {
      pauseBanner.hidden = !(LOS.state.screen === 'game' && LOS.state.paused);
    }

    if (hudNetBtn) {
      var netOn = !!LOS.state.networkVisible;
      hudNetBtn.classList.toggle('is-active', netOn);
      hudNetBtn.setAttribute('aria-pressed', netOn ? 'true' : 'false');
    }

    syncSpeedButtons();
    syncFullscreenUi();
  }

  function buildHud(parent) {
    var hud = el('header', 'hud');
    var resourcesBox = el('div', 'hud__resources');

    DATA.hud.resources.forEach(function (r) {
      var chipClass = r.hasBar ? 'res-chip res-chip--detection' : 'res-chip res-chip--' + r.accent;
      var chip = el('div', chipClass);

      setTip(chip, function () {
        var rows = [{ text: r.tipText }];
        var key = 'hud-res-' + r.key;
        if (r.key === 'cpu') {
          var incomeText = LOS.util.template(DATA.hud.incomeTipFormat, {
            income: LOS.formatNumber(LOS.getTotalIncome())
          });
          rows.push({ text: incomeText, tone: 'green' });
          key += ':' + incomeText;
        }
        return { key: key, title: r.tipTitle, titleTone: 'cyan', rows: rows };
      });

      if (r.hasBar) {
        var top = el('div', 'det-top');
        var iconSpan = el('span');
        iconSpan.innerHTML = LOS.util.icon(r.icon, C.iconSmall);
        top.appendChild(iconSpan);
        top.appendChild(el('span', 'res-chip__label', r.label));
        var valSpan = el('span', 'res-chip__value', String(LOS.state.resources[r.key]));
        top.appendChild(valSpan);
        chip.appendChild(top);

        var barWrap = el('div', 'det-bar-wrap');
        var track = el('div', 'det-bar');
        var bar = DATA.hud.detectionBar;
        var total = bar.max - bar.min;
        bar.zones.forEach(function (z) {
          var zoneDiv = el('div', 'det-zone det-zone--' + z.tone);
          zoneDiv.style.left = String(((z.from - bar.min) / total) * C.percentBase) + '%';
          zoneDiv.style.width = String(((z.to - z.from) / total) * C.percentBase) + '%';
          track.appendChild(zoneDiv);
        });
        detMarker = el('div', 'det-marker');
        barWrap.appendChild(track);
        barWrap.appendChild(detMarker);
        chip.appendChild(barWrap);
      } else {
        var iconBox = el('span');
        iconBox.innerHTML = LOS.util.icon(r.icon, C.iconSize);
        chip.appendChild(iconBox);
        chip.appendChild(el('span', 'res-chip__label', r.label));
        var valEl = el('span', 'res-chip__value', String(LOS.state.resources[r.key]));
        chip.appendChild(valEl);
      }

      hudValues[r.key] = chip.querySelector('.res-chip__value');
      hudChips[r.key] = chip;
      resourcesBox.appendChild(chip);
    });

    hud.appendChild(resourcesBox);

    // HUD-чип иерархии контроля: «УЛИЦЫ 4/12 · РАЙОНЫ 1/3 · ГОРОД 34%»
    hudControlEl = el('div', 'hud-control');
    hudControlEl.setAttribute('data-hud-control', '');
    setTip(hudControlEl, function () {
      var ctrl = DATA.balance.control;
      return {
        key: 'hud-control-tip',
        title: DATA.hud.controlChip.tipTitle,
        titleTone: 'cyan',
        rows: [{
          text: LOS.util.template(DATA.hud.controlChip.tipText, {
            street: LOS.formatMult(ctrl.streetMultiplier),
            district: LOS.formatMult(ctrl.districtMultiplier),
            city: LOS.formatMult(ctrl.cityMultiplier),
            streetBonus: ctrl.streetBonus,
            districtBonus: ctrl.districtBonus,
            cityBonus: ctrl.cityBonus
          })
        }]
      };
    });
    hud.appendChild(hudControlEl);

    // Тумблер «Сеть» (скрывает/возвращает рёбра графа и пакеты распространения)
    hudNetBtn = el('button', 'btn btn--hud-net');
    hudNetBtn.type = 'button';
    hudNetBtn.setAttribute('data-hud-network', '');
    var netIcon = el('span');
    netIcon.innerHTML = LOS.util.icon('network', C.iconSmall);
    hudNetBtn.appendChild(netIcon);
    hudNetBtn.appendChild(el('span', null, DATA.hud.networkToggle.label));
    setTip(hudNetBtn, function () {
      var on = !!LOS.state.networkVisible;
      return simpleTip('hud-net-tip-' + (on ? '1' : '0'), on ? DATA.hud.networkToggle.onTip : DATA.hud.networkToggle.offTip);
    });
    hudNetBtn.addEventListener('click', function () {
      LOS.bus.emit('ui:toggleNetwork');
    });
    hud.appendChild(hudNetBtn);

    var controls = el('div', 'hud__controls');

    // Дата «2005 · Н1» + метка эры «ЭПОХА CRT»
    var clockBox = el('div', 'hud-clock');
    var datePart = el('span', 'hud-clock__date');
    var calIcon = el('span', 'hud-clock__icon');
    calIcon.innerHTML = LOS.util.icon('calendar', C.iconSmall);
    hudDateEl = el('span', 'hud-clock__text');
    datePart.appendChild(calIcon);
    datePart.appendChild(hudDateEl);
    setTip(datePart, function () {
      return {
        key: 'hud-date-tip',
        title: DATA.hud.dateTipTitle,
        titleTone: 'cyan',
        rows: [{ text: DATA.hud.dateTipText }]
      };
    });

    hudEraEl = el('span', 'hud-clock__era');
    setTip(hudEraEl, function () {
      var era = LOS.getCurrentEra ? LOS.getCurrentEra() : DATA.eras[0];
      return {
        key: 'hud-era-tip-' + era.name,
        title: DATA.hud.eraTipTitle,
        titleTone: 'green',
        rows: [{ text: LOS.util.template(DATA.hud.eraTipText, { os: era.os }) }]
      };
    });

    clockBox.appendChild(datePart);
    clockBox.appendChild(hudEraEl);
    controls.appendChild(clockBox);

    // Пауза
    pauseBtn = el('button', 'btn btn--icon');
    pauseBtn.type = 'button';
    pauseBtn.setAttribute('data-hud-pause', '');
    pauseBtn.setAttribute('aria-label', DATA.hud.pauseLabel);
    pauseIcon = el('span');
    pauseBtn.appendChild(pauseIcon);
    setTip(pauseBtn, function () {
      return simpleTip('pause-tip', LOS.state.paused ? DATA.hud.resumeTip : DATA.hud.pauseTip);
    });
    pauseBtn.addEventListener('click', function () {
      LOS.setPaused(!LOS.state.paused);
    });
    controls.appendChild(pauseBtn);

    // Полный экран (рядом с паузой)
    hudFsBtn = el('button', 'btn btn--icon btn--cyan');
    hudFsBtn.type = 'button';
    hudFsBtn.setAttribute('data-hud-fullscreen', '');
    hudFsIcon = el('span');
    hudFsBtn.appendChild(hudFsIcon);
    setTip(hudFsBtn, function () {
      var full = LOS.isFullscreen ? LOS.isFullscreen() : false;
      return simpleTip('hud-fs-tip', full ? DATA.hud.fullscreenExitTip : DATA.hud.fullscreenEnterTip);
    });
    hudFsBtn.addEventListener('click', function () {
      LOS.bus.emit('ui:toggleFullscreen');
    });
    controls.appendChild(hudFsBtn);

    // Скорость x1/x2/x4
    var speedBox = buildSpeedGroup('');
    speedBox.setAttribute('data-los-tip', '');
    speedBox.__losTip = function () {
      return simpleTip('hud-speed-tip', DATA.hud.speedGroupTip);
    };
    controls.appendChild(speedBox);

    controls.appendChild(el('span', 'hud-sep'));

    // Настройки
    var settingsBtn = el('button', 'btn btn--icon btn--cyan');
    settingsBtn.type = 'button';
    settingsBtn.innerHTML = LOS.util.icon('gear', C.iconMedium);
    settingsBtn.setAttribute('data-hud-settings', '');
    settingsBtn.setAttribute('aria-label', DATA.hud.settingsTip);
    setTip(settingsBtn, simpleTip('hud-settings-tip', DATA.hud.settingsTip));
    settingsBtn.addEventListener('click', function () {
      LOS.bus.emit('modal:open', 'settings');
    });
    controls.appendChild(settingsBtn);

    // Возврат в меню
    var menuBtn = el('button', 'btn btn--hud-menu');
    menuBtn.type = 'button';
    menuBtn.appendChild(el('span', null, DATA.hud.menuLabel));
    setTip(menuBtn, simpleTip('hud-menu-tip', DATA.hud.menuTip));
    menuBtn.addEventListener('click', function () {
      LOS.bus.emit('ui:gotoMenu');
    });
    controls.appendChild(menuBtn);

    hud.appendChild(controls);
    parent.appendChild(hud);
    updateHud();
  }

  // ---------------------------------------------------------------------------
  // Панель паузы (внутри центральной области, не ломает сетку) + кнопка «Сохранить»
  // ---------------------------------------------------------------------------
  function buildPauseBanner(parent) {
    pauseBanner = el('div', 'pause-banner');
    pauseBanner.hidden = true;

    pauseBanner.appendChild(el('span', 'pause-banner__title', DATA.hud.pauseBannerTitle));

    var saveBtn = el('button', 'btn btn--sm btn--cyan');
    saveBtn.type = 'button';
    saveBtn.setAttribute('data-pause-save', '');
    var saveIcon = el('span');
    saveIcon.innerHTML = LOS.util.icon('save', C.iconSmall);
    saveBtn.appendChild(saveIcon);
    saveBtn.appendChild(el('span', null, DATA.hud.saveLabel));
    setTip(saveBtn, simpleTip('pause-save-tip', DATA.hud.saveTip));
    saveBtn.addEventListener('click', function () {
      LOS.bus.emit('ui:saveGame');
    });
    pauseBanner.appendChild(saveBtn);

    var resumeBtn = el('button', 'btn btn--sm');
    resumeBtn.type = 'button';
    resumeBtn.setAttribute('data-pause-resume', '');
    var playIcon = el('span');
    playIcon.innerHTML = LOS.util.icon('play', C.iconSmall);
    resumeBtn.appendChild(playIcon);
    resumeBtn.appendChild(el('span', null, DATA.hud.resumeLabel));
    resumeBtn.addEventListener('click', function () {
      LOS.setPaused(false);
    });
    pauseBanner.appendChild(resumeBtn);

    parent.appendChild(pauseBanner);
  }

  // ---------------------------------------------------------------------------
  // Новостная лента (28px под HUD над картой)
  // Hover останавливает; «Анимации: ВЫКЛ» → статичный последний заголовок
  // ---------------------------------------------------------------------------
  function stopNewsLoop() {
    if (newsRafId !== null) {
      global.cancelAnimationFrame(newsRafId);
      newsRafId = null;
    }
    newsLastTs = 0;
  }

  function stepNews(nowMs) {
    if (!LOS.settings.animations || LOS.state.screen !== 'game') {
      stopNewsLoop();
      return;
    }
    if (!newsHover && newsTrack && newsLoopWidth > 0) {
      if (newsLastTs > 0) {
        var dt = Math.min(0.1, (nowMs - newsLastTs) / C.msPerSecond);
        newsOffsetX += DATA.news.scrollSpeedPxPerSec * dt;
        if (newsOffsetX >= newsLoopWidth) newsOffsetX -= newsLoopWidth;
        newsTrack.style.transform = 'translateX(' + (-newsOffsetX).toFixed(1) + 'px)';
      }
      newsLastTs = nowMs;
    } else {
      newsLastTs = nowMs;
    }
    newsRafId = global.requestAnimationFrame(stepNews);
  }

  function startNewsLoop() {
    if (newsRafId !== null) return;
    if (!LOS.settings.animations || LOS.state.screen !== 'game') return;
    newsLastTs = 0;
    newsRafId = global.requestAnimationFrame(stepNews);
  }

  function renderNewsBar() {
    if (!newsTrack || !newsBar) return;
    var items = (LOS.state.news && LOS.state.news.length) ? LOS.state.news : DATA.news.pool;
    clearNode(newsTrack);

    if (!LOS.settings.animations) {
      stopNewsLoop();
      newsOffsetX = 0;
      newsLoopWidth = 0;
      newsTrack.style.transform = 'none';
      newsBar.classList.add('is-static');
      var latest = items[items.length - 1] || '';
      newsTrack.appendChild(el('span', 'news-item news-item--static', latest));
      return;
    }

    newsBar.classList.remove('is-static');
    var seq = items.join(DATA.news.separator) + DATA.news.separator;
    var partA = el('span', 'news-item', seq);
    var partB = el('span', 'news-item', seq);
    newsTrack.appendChild(partA);
    newsTrack.appendChild(partB);

    // Вычисляем ширину одного цикла после вставки в DOM
    global.requestAnimationFrame(function () {
      if (!partA.isConnected) return;
      newsLoopWidth = Math.max(200, partA.getBoundingClientRect().width);
      if (newsOffsetX >= newsLoopWidth) newsOffsetX = newsOffsetX % newsLoopWidth;
      startNewsLoop();
    });
  }

  function buildNewsBar(parent) {
    newsBar = el('div', 'news-bar');
    newsBar.setAttribute('data-news-bar', '');
    newsBar.appendChild(el('span', 'news-bar__badge', DATA.news.badge));

    newsViewport = el('div', 'news-bar__viewport');
    newsTrack = el('div', 'news-bar__track');
    newsTrack.setAttribute('data-news-track', '');
    newsViewport.appendChild(newsTrack);
    newsBar.appendChild(newsViewport);

    newsBar.addEventListener('pointerenter', function () {
      newsHover = true;
      newsBar.classList.add('is-paused');
    });
    newsBar.addEventListener('pointerleave', function () {
      newsHover = false;
      newsBar.classList.remove('is-paused');
    });

    parent.appendChild(newsBar);
    renderNewsBar();
  }

  // ---------------------------------------------------------------------------
  // Обучение: 3 подсказки при первом старте
  // ---------------------------------------------------------------------------
  function renderTutorial() {
    if (!tutorialBox) return;
    var show = !!(
      LOS.state.screen === 'game' &&
      LOS.state.tab === DATA.tabs[0].id &&
      !LOS.state.tutorialDone &&
      DATA.tutorial.steps.length > 0
    );
    tutorialBox.hidden = !show;
    if (!show) return;

    var idx = Math.max(0, Math.min(LOS.state.tutorialStep, DATA.tutorial.steps.length - 1));
    var step = DATA.tutorial.steps[idx];
    var isLast = idx === DATA.tutorial.steps.length - 1;

    clearNode(tutorialBox);

    var head = el('div', 'tutorial-card__head');
    head.appendChild(
      el(
        'span',
        'tutorial-card__badge',
        LOS.util.template(DATA.tutorial.badge, {
          step: idx + 1,
          total: DATA.tutorial.steps.length
        })
      )
    );
    var skipBtn = el('button', 'tutorial-card__skip', DATA.tutorial.skipLabel);
    skipBtn.type = 'button';
    skipBtn.addEventListener('click', function () {
      LOS.skipTutorial();
    });
    head.appendChild(skipBtn);

    tutorialBox.appendChild(head);
    tutorialBox.appendChild(el('div', 'tutorial-card__title', step.title));
    tutorialBox.appendChild(el('div', 'tutorial-card__text', step.text));

    var foot = el('div', 'tutorial-card__foot');
    var nextBtn = el('button', 'btn btn--sm', isLast ? DATA.tutorial.finishLabel : DATA.tutorial.nextLabel);
    nextBtn.type = 'button';
    nextBtn.setAttribute('data-tutorial-next', '');
    nextBtn.addEventListener('click', function () {
      LOS.advanceTutorial();
    });
    foot.appendChild(nextBtn);
    tutorialBox.appendChild(foot);
  }

  function buildTutorialBox(parent) {
    tutorialBox = el('aside', 'tutorial-card');
    tutorialBox.hidden = true;
    parent.appendChild(tutorialBox);
  }

  // ---------------------------------------------------------------------------
  // Лог (последние 50 строк, цвета по уровню, автоскролл)
  // ---------------------------------------------------------------------------
  function renderLog() {
    if (!logList) return;
    clearNode(logList);
    LOS.state.log.forEach(function (item) {
      var row = el('div', 'log-item log-item--' + item.level);
      row.setAttribute('data-level', item.level);
      row.appendChild(el('span', 'log-time', item.time));
      row.appendChild(doc.createTextNode(' '));
      row.appendChild(el('span', null, item.text));
      logList.appendChild(row);
    });
    if (logList) {
      logList.scrollTop = logList.scrollHeight;
    }
  }

  function buildLogPanel(parent) {
    var aside = el('aside', 'log-panel');
    var header = el('div', 'log-header');
    header.appendChild(el('span', 'log-title', DATA.log.title));

    var testBtn = el('button', 'btn btn--cyan log-test-btn');
    testBtn.type = 'button';
    testBtn.setAttribute('aria-label', DATA.log.testButtonAria);
    var bolt = el('span');
    bolt.innerHTML = LOS.util.icon('bolt', C.iconTiny);
    testBtn.appendChild(bolt);
    testBtn.appendChild(el('span', null, DATA.log.testButton));
    testBtn.addEventListener('click', function () {
      LOS.bus.emit('modal:open', 'event');
    });
    header.appendChild(testBtn);

    aside.appendChild(header);
    logList = el('div', 'log-list');
    aside.appendChild(logList);
    parent.appendChild(aside);
    renderLog();
  }

  // ---------------------------------------------------------------------------
  // Нижняя панель: вкладки, кнопки действий, подсказка эволюции
  // ---------------------------------------------------------------------------
  function applyTab() {
    var isMap = LOS.state.tab === DATA.tabs[0].id;
    if (viewMap) viewMap.hidden = !isMap;
    if (viewEvo) viewEvo.hidden = isMap;
    if (mapOverlayLayer) mapOverlayLayer.hidden = !isMap;
    if (bottomMapPane) bottomMapPane.hidden = !isMap;
    if (bottomEvoPane) bottomEvoPane.hidden = isMap;

    tabRefs.forEach(function (ref) {
      ref.el.classList.toggle('active', ref.tab.id === LOS.state.tab);
    });
    renderTutorial();
    hideLegendPopover();
    if (!isMap) updateSkills();
  }

  function buildBottomPanel(parent) {
    var footer = el('footer', 'bottom-panel');
    var tabsBar = el('nav', 'tabs-bar');

    DATA.tabs.forEach(function (tab) {
      var btn = el('button', 'tab' + (tab.locked ? ' locked' : ''));
      btn.type = 'button';
      btn.setAttribute('data-tab', tab.id);

      var iconBox = el('span');
      iconBox.innerHTML = LOS.util.icon(tab.locked ? 'lock' : tab.icon, C.iconSmall);
      if (tab.locked) iconBox.style.color = 'var(--dim)';
      btn.appendChild(iconBox);
      btn.appendChild(el('span', null, tab.label));

      if (tab.locked) {
        setTip(btn, simpleTip('tab-locked-' + tab.id, DATA.tabsBar.lockedTip));
      }

      btn.addEventListener('click', function () {
        if (tab.locked) {
          LOS.bus.emit('log:add', {
            level: DATA.log.levels.warn,
            text: LOS.util.template(DATA.logMessages.lockedTab, { name: tab.label })
          });
          return;
        }
        LOS.bus.emit('ui:tab', tab.id);
      });

      tabsBar.appendChild(btn);
      tabRefs.push({ tab: tab, el: btn });
    });

    tabsBar.appendChild(el('span', 'tabs-badge', DATA.tabsBar.stageBadge));
    footer.appendChild(tabsBar);

    var content = el('div', 'bottom-content');
    bottomMapPane = el('div', 'bottom-pane bottom-pane--map');

    DATA.actions.items.forEach(function (action) {
      var wrap = el('div', 'tip-wrap');
      setTip(wrap, function () {
        var canAfford = LOS.state.resources.cpu >= action.cost;
        if (!canAfford) {
          return { key: 'act-no-cpu-' + action.id, rows: [{ text: DATA.actions.noCpuTip, tone: 'amber' }] };
        }
        return {
          key: 'act-' + action.id,
          title: action.name,
          titleTone: 'green',
          rows: [
            { text: action.description },
            { text: DATA.actions.tipCostPrefix + action.cost + DATA.actions.tipCostSuffix, tone: 'green' }
          ]
        };
      });

      var btn = el('button', 'btn action-btn');
      btn.type = 'button';
      btn.setAttribute('data-action', action.id);

      var iconWrap = el('span', 'action-btn__icon');
      iconWrap.innerHTML = LOS.util.icon(action.icon, C.iconSize);
      var textWrap = el('span', 'action-btn__text');
      var nameEl = el('span', 'action-btn__name', action.name);
      var costEl = el('span', 'action-btn__cost', action.cost + DATA.actions.priceSuffix);
      textWrap.appendChild(nameEl);
      textWrap.appendChild(costEl);

      btn.appendChild(iconWrap);
      btn.appendChild(textWrap);
      wrap.appendChild(btn);
      bottomMapPane.appendChild(wrap);

      btn.addEventListener('click', function () {
        if (LOS.state.resources.cpu < action.cost) return;
        LOS.state.resources.cpu -= action.cost;
        LOS.bus.emit('state:change');
        LOS.bus.emit('log:add', {
          level: DATA.log.levels.success,
          text: LOS.util.template(DATA.logMessages.actionDone, {
            name: action.name,
            cost: action.cost
          })
        });
      });

      actionRefs.push({ action: action, wrap: wrap, btn: btn });
    });

    bottomEvoPane = el('div', 'bottom-pane bottom-pane--evolution');
    var hintLine = el('div', 'evo-bottom-hint');
    var hintIcon = el('span');
    hintIcon.innerHTML = LOS.util.icon('bolt', C.iconMedium);
    hintLine.appendChild(hintIcon);
    hintLine.appendChild(el('span', null, DATA.evolution.bottomHint));
    bottomEvoPane.appendChild(hintLine);
    bottomEvoPane.appendChild(el('div', 'evo-bottom-sub', DATA.evolution.bottomHintExtra));

    content.appendChild(bottomMapPane);
    content.appendChild(bottomEvoPane);
    footer.appendChild(content);
    parent.appendChild(footer);

    updateActions();
    applyTab();
  }

  function updateActions() {
    actionRefs.forEach(function (ref) {
      var canAfford = LOS.state.resources.cpu >= ref.action.cost;
      ref.btn.disabled = !canAfford;
      ref.wrap.classList.toggle('is-disabled', !canAfford);
    });
  }

  // ---------------------------------------------------------------------------
  // Дерево эволюции (3 ветки по 220px, 4 навыка сверху вниз)
  // ---------------------------------------------------------------------------
  function isSkillUnlocked(branch, index) {
    if (index === 0) return true;
    var prevSkill = branch.skills[index - 1];
    return !!LOS.state.skills[prevSkill.id];
  }

  function buildSkillTip(skill) {
    return {
      key: 'skill-' + skill.id,
      title: skill.name,
      titleTone: 'cyan',
      rows: [
        { text: skill.description },
        {
          text: DATA.evolution.priceLabelPrefix + DATA.evolution.costPrefix + skill.cost + DATA.evolution.costSuffix,
          tone: 'green'
        },
        { text: DATA.evolution.effectLabelPrefix + skill.effect, tone: 'cyan' }
      ]
    };
  }

  function skillStateRows(owned, unlocked, affordable) {
    if (owned) return [{ text: DATA.evolution.ownedTag, tone: 'green' }];
    if (!unlocked) return [{ text: DATA.evolution.lockedHint, tone: 'dim' }];
    if (!affordable) return [{ text: DATA.evolution.noCpuTip, tone: 'amber' }];
    return [{ text: DATA.evolution.availableTag, tone: 'green' }];
  }

  function buySkill(skill, branch, index) {
    if (LOS.state.skills[skill.id]) return;
    if (!isSkillUnlocked(branch, index)) return;
    if (LOS.state.resources.cpu < skill.cost) return;

    LOS.state.resources.cpu -= skill.cost;
    LOS.state.skills[skill.id] = true;
    LOS.bus.emit('state:change');
    LOS.bus.emit('log:add', {
      level: DATA.log.levels.success,
      text: LOS.util.template(DATA.logMessages.skillBought, { name: skill.name, cost: skill.cost })
    });
  }

  function buildEvolutionView(parent) {
    viewEvo = el('div', 'center-view evolution-view');
    viewEvo.id = 'view-evolution';
    viewEvo.hidden = true;

    var cols = el('div', 'evo-columns');

    DATA.evolution.branches.forEach(function (branch) {
      var col = el('div', 'evo-branch');

      var head = el('div', 'branch-head branch-head--' + branch.id);
      var headIcon = el('span', 'branch-head__icon');
      headIcon.innerHTML = LOS.util.icon(branch.icon, C.iconMedium);
      head.appendChild(headIcon);
      head.appendChild(el('span', 'branch-head__title', branch.title));
      col.appendChild(head);

      branch.skills.forEach(function (skill, index) {
        var slot = el('div', 'skill-slot');
        slot.setAttribute('data-skill-slot', skill.id);
        setTip(slot, function () {
          var base = buildSkillTip(skill);
          var owned = !!LOS.state.skills[skill.id];
          var unlocked = isSkillUnlocked(branch, index);
          var affordable = LOS.state.resources.cpu >= skill.cost;
          base.rows = base.rows.concat(skillStateRows(owned, unlocked, affordable));
          return base;
        });

        var btn = el('button', 'skill');
        btn.type = 'button';
        btn.setAttribute('data-skill', skill.id);

        var topRow = el('span', 'skill__top');
        var nameEl = el('span', 'skill__name', skill.name);
        var iconEl = el('span', 'skill__icon');
        topRow.appendChild(nameEl);
        topRow.appendChild(iconEl);

        var bottomRow = el('span', 'skill__bottom');
        var priceEl = el('span', 'skill__price', DATA.evolution.costPrefix + skill.cost + DATA.evolution.costSuffix);
        var tagEl = el('span', 'skill__tag');
        bottomRow.appendChild(priceEl);
        bottomRow.appendChild(tagEl);

        btn.appendChild(topRow);
        btn.appendChild(bottomRow);
        slot.appendChild(btn);
        col.appendChild(slot);

        skillRefs.push({
          skill: skill,
          branch: branch,
          index: index,
          slot: slot,
          btn: btn,
          iconEl: iconEl,
          tagEl: tagEl
        });

        btn.addEventListener('click', function () {
          buySkill(skill, branch, index);
        });

        if (index < branch.skills.length - 1) {
          var link = el('div', 'skill-link');
          link.innerHTML = LOS.util.icon('connector', C.iconMedium);
          col.appendChild(link);
          linkRefs.push({ link: link, prevSkillId: skill.id });
        }
      });

      cols.appendChild(col);
    });

    viewEvo.appendChild(cols);
    parent.appendChild(viewEvo);
    updateSkills();
  }

  function updateSkills() {
    skillRefs.forEach(function (ref) {
      var owned = !!LOS.state.skills[ref.skill.id];
      var unlocked = isSkillUnlocked(ref.branch, ref.index);
      var affordable = LOS.state.resources.cpu >= ref.skill.cost;

      ref.btn.className = 'skill';
      ref.slot.className = 'skill-slot';

      if (owned) {
        ref.btn.classList.add('skill--owned');
        ref.slot.classList.add('skill-slot--owned');
        ref.btn.disabled = true;
        ref.iconEl.innerHTML = LOS.util.icon('check', C.iconSmall);
        ref.tagEl.textContent = DATA.evolution.ownedTag;
      } else if (unlocked) {
        ref.btn.classList.add('skill--available');
        ref.btn.disabled = !affordable;
        if (!affordable) {
          ref.btn.classList.add('skill--poor');
          ref.slot.classList.add('skill-slot--disabled');
        }
        ref.iconEl.innerHTML = LOS.util.icon('bolt', C.iconSmall);
        ref.tagEl.textContent = DATA.evolution.availableTag;
      } else {
        ref.btn.classList.add('skill--locked');
        ref.slot.classList.add('skill-slot--disabled');
        ref.btn.disabled = true;
        ref.iconEl.innerHTML = LOS.util.icon('lock', C.iconSmall);
        ref.tagEl.textContent = DATA.evolution.lockedTag;
      }
    });

    linkRefs.forEach(function (ref) {
      ref.link.classList.toggle('is-done', !!LOS.state.skills[ref.prevSkillId]);
    });
  }

  // ---------------------------------------------------------------------------
  // Модальные окна (.modal): событие, настройки, об игре, подтверждение новой игры
  // ---------------------------------------------------------------------------
  function buildModalShell(titleText, wide) {
    var overlay = el('div', 'modal');
    overlay.setAttribute('role', 'dialog');
    overlay.setAttribute('aria-modal', 'true');

    var box = el('div', wide ? 'modal__window modal__window--wide' : 'modal__window');

    var header = el('div', 'modal__header');
    var title = el('h2', 'modal__title', titleText);

    var closeBtn = el('button', 'modal__close');
    closeBtn.type = 'button';
    closeBtn.setAttribute('aria-label', DATA.ui.closeAria);
    setTip(closeBtn, simpleTip('modal-close-tip', DATA.ui.closeTip));
    closeBtn.innerHTML = LOS.util.icon('close', C.iconMedium);
    closeBtn.addEventListener('click', function () {
      closeModal();
    });

    header.appendChild(title);
    header.appendChild(closeBtn);
    box.appendChild(header);
    overlay.appendChild(box);

    overlay.addEventListener('click', function (event) {
      if (event.target === overlay) closeModal();
    });

    clearNode(modalHost);
    modalHost.appendChild(overlay);
    activeModalOverlay = overlay;
    hideTooltip();
    return box;
  }

  function openEventModal() {
    var info = DATA.modals.event;
    var box = buildModalShell(info.title, false);

    var body = el('div', 'modal__body');
    body.appendChild(el('p', 'modal__text', info.text));
    box.appendChild(body);

    var footer = el('div', 'modal__footer');
    info.choices.forEach(function (choice) {
      var btn = el('button', 'btn' + (choice.primary ? '' : ' btn--red'), choice.label);
      btn.type = 'button';
      btn.setAttribute('data-choice', choice.id);
      btn.addEventListener('click', function () {
        LOS.bus.emit('log:add', { level: choice.level, text: choice.log });
        closeModal();
      });
      footer.appendChild(btn);
    });
    box.appendChild(footer);
  }

  function openConfirmNewGameModal() {
    var info = DATA.modals.confirmNewGame;
    var summary = LOS.getSaveSummary ? LOS.getSaveSummary() : null;
    var box = buildModalShell(info.title, false);

    var body = el('div', 'modal__body');
    var bodyText = summary
      ? LOS.util.template(info.text, summary)
      : info.text;
    body.appendChild(el('p', 'modal__text', bodyText));
    box.appendChild(body);

    var footer = el('div', 'modal__footer');
    var cancelBtn = el('button', 'btn btn--cyan', info.cancelLabel);
    cancelBtn.type = 'button';
    cancelBtn.addEventListener('click', function () {
      closeModal();
    });

    var confirmBtn = el('button', 'btn btn--red', info.confirmLabel);
    confirmBtn.type = 'button';
    confirmBtn.setAttribute('data-confirm-new', '');
    confirmBtn.addEventListener('click', function () {
      closeModal();
      LOS.bus.emit('ui:newGame');
    });

    footer.appendChild(cancelBtn);
    footer.appendChild(confirmBtn);
    box.appendChild(footer);
  }

  function makeToggleRow(title, hint, valueGetter, toggleKey) {
    var row = el('div', 'settings-row');
    var left = el('div');
    left.appendChild(el('div', 'settings-row__label', title));
    left.appendChild(el('div', 'settings-row__hint', hint));

    var toggleBtn = el('button', 'toggle');
    toggleBtn.type = 'button';
    toggleBtn.setAttribute('role', 'switch');
    toggleBtn.setAttribute('aria-label', title);

    var track = el('span', 'toggle__track');
    track.appendChild(el('span', 'toggle__thumb'));
    var stateText = el('span', 'toggle__state');
    toggleBtn.appendChild(track);
    toggleBtn.appendChild(stateText);

    function syncToggle() {
      var on = !!valueGetter();
      toggleBtn.classList.toggle('is-on', on);
      toggleBtn.setAttribute('aria-checked', on ? 'true' : 'false');
      stateText.textContent = on ? DATA.modals.settings.onText : DATA.modals.settings.offText;
    }

    toggleBtn.addEventListener('click', function () {
      var patch = {};
      patch[toggleKey] = !valueGetter();
      LOS.updateSettings(patch);
      syncToggle();
    });

    syncToggle();
    row.appendChild(left);
    row.appendChild(toggleBtn);

    return { row: row, sync: syncToggle };
  }

  function openSettingsModal() {
    var info = DATA.modals.settings;
    var box = buildModalShell(info.title, true);

    var body = el('div', 'modal__body');
    var rows = el('div', 'settings-rows');

    var animRow = makeToggleRow(
      info.animations,
      info.animationsHint,
      function () { return LOS.settings.animations; },
      'animations'
    );
    var scanRow = makeToggleRow(
      info.scanlines,
      info.scanlinesHint,
      function () { return LOS.settings.scanlines; },
      'scanlines'
    );

    var namesRow = makeToggleRow(
      info.realNames,
      info.realNamesHint,
      function () { return LOS.settings.realNames; },
      'realNames'
    );

    var volRow = el('div', 'settings-row');
    var volLeft = el('div');
    volLeft.appendChild(el('div', 'settings-row__label', info.volume));
    volLeft.appendChild(el('div', 'settings-row__hint', info.volumeTip));
    var volWrap = el('span', 'tip-wrap is-disabled');
    setTip(volWrap, simpleTip('volume-disabled-tip', info.volumeTip));
    var slider = el('input', 'slider');
    slider.type = 'range';
    slider.min = String(info.volumeMin);
    slider.max = String(info.volumeMax);
    slider.step = String(info.volumeStep);
    slider.value = String(LOS.settings.volume);
    slider.disabled = true;
    volWrap.appendChild(slider);
    volRow.appendChild(volLeft);
    volRow.appendChild(volWrap);

    // Ползунок плотности трафика: 0–100% (0% — улицы пустые)
    var trafficRow = el('div', 'settings-row');
    var trLeft = el('div');
    trLeft.appendChild(el('div', 'settings-row__label', info.traffic));
    trLeft.appendChild(el('div', 'settings-row__hint', info.trafficHint));
    var trafficWrap = el('span', 'tip-wrap');
    setTip(trafficWrap, simpleTip('traffic-slider-tip', info.trafficHint));
    var trafficSlider = el('input', 'slider');
    trafficSlider.type = 'range';
    trafficSlider.min = String(info.trafficMin);
    trafficSlider.max = String(info.trafficMax);
    trafficSlider.step = String(info.trafficStep);
    trafficSlider.value = String(LOS.settings.trafficDensity);
    trafficSlider.setAttribute('data-traffic-slider', '');
    trafficSlider.setAttribute('aria-label', info.traffic);
    trafficSlider.addEventListener('input', function () {
      LOS.updateSettings({ trafficDensity: Number(trafficSlider.value) });
    });
    trafficWrap.appendChild(trafficSlider);
    trafficRow.appendChild(trLeft);
    trafficRow.appendChild(trafficWrap);

    var speedRow = el('div', 'settings-row');
    var spLeft = el('div');
    spLeft.appendChild(el('div', 'settings-row__label', info.speed));
    spLeft.appendChild(el('div', 'settings-row__hint', info.speedHint));
    speedRow.appendChild(spLeft);
    speedRow.appendChild(buildSpeedGroup('speed-group--modal'));

    rows.appendChild(animRow.row);
    rows.appendChild(scanRow.row);
    rows.appendChild(namesRow.row);
    rows.appendChild(volRow);
    rows.appendChild(trafficRow);
    rows.appendChild(speedRow);
    body.appendChild(rows);
    box.appendChild(body);

    var footer = el('div', 'modal__footer');
    footer.appendChild(el('span', 'settings-foot-note', info.savedNote));
    var okBtn = el('button', 'btn', info.closeButton);
    okBtn.type = 'button';
    okBtn.addEventListener('click', function () {
      closeModal();
    });
    footer.appendChild(okBtn);
    box.appendChild(footer);

    settingsModalHooks = {
      sync: function () {
        animRow.sync();
        scanRow.sync();
        namesRow.sync();
        syncSpeedButtons();
      }
    };
  }

  function openAboutModal() {
    var info = DATA.about;
    var box = buildModalShell(info.title, true);

    var body = el('div', 'modal__body');
    info.paragraphs.forEach(function (text) {
      body.appendChild(el('p', 'about-p modal__text', text));
    });
    body.appendChild(el('div', 'disclaimer', info.disclaimer));
    body.appendChild(el('div', 'prototype-note', info.prototypeNote));
    box.appendChild(body);

    var footer = el('div', 'modal__footer');
    var okBtn = el('button', 'btn', DATA.modals.settings.closeButton);
    okBtn.type = 'button';
    okBtn.addEventListener('click', function () {
      closeModal();
    });
    footer.appendChild(okBtn);
    box.appendChild(footer);
  }

  function refreshDistrictTraffic() {
    if (!districtCardTrafficEl || !districtCardId || !LOS.agents) return;
    var counts = LOS.agents.getDistrictCounts(districtCardId);
    districtCardTrafficEl.textContent = LOS.util.template(
      DATA.modals.districtCard.trafficFormat,
      { cars: counts.cars, peds: counts.peds }
    );
  }

  function stopDistrictCardTimer() {
    if (districtCardTimer !== null) {
      global.clearInterval(districtCardTimer);
      districtCardTimer = null;
    }
  }

  function startDistrictCardTimer() {
    stopDistrictCardTimer();
    districtCardTimer = global.setInterval(function () {
      refreshDistrictTraffic();
    }, 1000);
  }

  function openDistrictCardModal(params) {
    var info = DATA.modals.districtCard;
    var stats = LOS.getDistrictStats ? LOS.getDistrictStats(params && params.districtId) : null;
    if (!stats) { closeModal(); return; }

    var box = buildModalShell(LOS.displayName(stats.name, stats.generic), false);
    var body = el('div', 'modal__body');

    var statusText = stats.controlled
      ? info.statusControlled
      : (stats.owned > 0 ? info.statusPartial : info.statusFree);
    var statusCls = stats.controlled ? 'tone-green' : (stats.owned > 0 ? 'tone-amber' : 'tone-dim');
    body.appendChild(el('div', 'district-card__status ' + statusCls, statusText));

    var table = el('div', 'city-stats');
    var rows = [
      [info.kindLabel, stats.kindName],
      [info.populationLabel, stats.population.toLocaleString('ru-RU')],
      [info.nodesLabel, stats.owned + ' / ' + stats.total],
      [info.streetsLabel, stats.streetsControlled + ' / ' + stats.streetsTotal],
      [info.incomeLabel, LOS.formatNumber(stats.income) + info.incomeUnit]
    ];
    rows.forEach(function (pair) {
      var line = el('div', 'city-stats__row');
      line.appendChild(el('span', 'city-stats__label', pair[0]));
      line.appendChild(el('span', 'city-stats__value', pair[1]));
      table.appendChild(line);
    });

    // Живой трафик района: пересчёт 1 раз/сек, не каждый кадр
    var trafficRow = el('div', 'city-stats__row');
    trafficRow.setAttribute('data-district-traffic', '');
    trafficRow.appendChild(el('span', 'city-stats__label', info.trafficLabel));
    districtCardTrafficEl = el('span', 'city-stats__value', '');
    trafficRow.appendChild(districtCardTrafficEl);
    table.appendChild(trafficRow);
    body.appendChild(table);

    // Полоса контроля района
    var progWrap = el('div', 'district-card__progress');
    var progHead = el('div', 'district-card__prog-head');
    progHead.appendChild(el('span', null, info.controlLabel));
    progHead.appendChild(el('span', statusCls, stats.percent + '%'));
    var progBar = el('div', 'district-card__bar');
    var progFill = el('div', 'district-card__bar-fill');
    progFill.style.width = String(Math.max(0, Math.min(100, stats.percent))) + '%';
    progBar.appendChild(progFill);
    progWrap.appendChild(progHead);
    progWrap.appendChild(progBar);
    body.appendChild(progWrap);

    box.appendChild(body);

    districtCardId = stats.id;
    refreshDistrictTraffic();
    startDistrictCardTimer();

    var footer = el('div', 'modal__footer');
    var zoomBtn = el('button', 'btn', info.zoomButton);
    zoomBtn.type = 'button';
    zoomBtn.setAttribute('data-district-zoom', '');
    zoomBtn.addEventListener('click', function () {
      var id = stats.id;
      closeModal();
      LOS.bus.emit('ui:zoomDistrict', id);
    });
    footer.appendChild(zoomBtn);
    box.appendChild(footer);
  }

  function openDistrictControlModal(params) {
    var info = DATA.modals.districtControl;
    var box = buildModalShell(info.title, false);

    var body = el('div', 'modal__body');
    body.appendChild(el('p', 'modal__text', LOS.util.template(info.text, params)));
    body.appendChild(el('p', 'modal__text modal__text--accent', LOS.util.template(info.bonusLine, params)));
    box.appendChild(body);

    var footer = el('div', 'modal__footer');
    var btn = el('button', 'btn', info.button);
    btn.type = 'button';
    btn.setAttribute('data-modal-continue', '');
    btn.addEventListener('click', closeModal);
    footer.appendChild(btn);
    box.appendChild(footer);
  }

  function openCityControlModal(params) {
    var info = DATA.modals.cityControl;
    var box = buildModalShell(info.title, true);
    var ctrl = LOS.control;
    var values = {
      owned: LOS.countOwnedNodes(),
      total: LOS.state.nodes.length,
      streets: ctrl ? ctrl.streetsCount : 0,
      streetsTotal: LOS.world.streets.length,
      districts: ctrl ? ctrl.districtsCount : 0,
      districtsTotal: LOS.world.districts.length,
      year: LOS.state.year,
      week: LOS.state.week,
      income: LOS.formatNumber(LOS.getTotalIncome()),
      bonus: params.bonus,
      mult: params.mult
    };

    var body = el('div', 'modal__body');
    body.appendChild(el('p', 'modal__text', info.text));

    var stats = el('div', 'city-stats');
    info.stats.forEach(function (row) {
      var line = el('div', 'city-stats__row');
      line.appendChild(el('span', 'city-stats__label', row.label));
      line.appendChild(el('span', 'city-stats__value', LOS.util.template(row.format, values)));
      stats.appendChild(line);
    });
    body.appendChild(stats);
    body.appendChild(el('div', 'city-teaser', info.teaser));
    box.appendChild(body);

    var footer = el('div', 'modal__footer');
    var btn = el('button', 'btn', info.button);
    btn.type = 'button';
    btn.setAttribute('data-modal-continue', '');
    btn.addEventListener('click', closeModal);
    footer.appendChild(btn);
    box.appendChild(footer);
  }

  function openModal(type, params) {
    activeModalType = type;
    settingsModalHooks = null;
    if (type === 'event') openEventModal();
    else if (type === 'settings') openSettingsModal();
    else if (type === 'about') openAboutModal();
    else if (type === 'confirmNewGame') openConfirmNewGameModal();
    else if (type === 'districtCard') openDistrictCardModal(params);
    else if (type === 'districtControl') openDistrictControlModal(params);
    else if (type === 'cityControl') openCityControlModal(params);
  }

  function closeModal() {
    stopDistrictCardTimer();
    districtCardTrafficEl = null;
    districtCardId = null;
    clearNode(modalHost);
    activeModalType = null;
    activeModalOverlay = null;
    settingsModalHooks = null;
    speedGroups = speedGroups.filter(function (list) {
      return list.length > 0 && list[0].isConnected;
    });
    hideTooltip();
  }

  function onDocKeyDown(event) {
    if (activeModalType && event.key === DATA.ui.escKey) {
      event.preventDefault();
      closeModal();
      return;
    }
    if (event.key === DATA.ui.escKey && legendPopover && !legendPopover.hidden) {
      hideLegendPopover();
    }
  }

  // ---------------------------------------------------------------------------
  // Главное меню (Новая игра с подтверждением, Продолжить по сейву, Полный экран)
  // ---------------------------------------------------------------------------
  function makeMenuButton(labelText, arrowName, onClick) {
    var btn = el('button', 'btn btn--menu');
    btn.type = 'button';
    var left = el('span', 'menu-btn-left');
    var labelEl = el('span', null, labelText);
    left.appendChild(labelEl);
    btn.appendChild(left);
    var arrow = el('span', 'menu-arrow');
    arrow.innerHTML = LOS.util.icon(arrowName || 'chevron', C.iconSmall);
    btn.appendChild(arrow);
    if (typeof onClick === 'function') btn.addEventListener('click', onClick);
    return { btn: btn, labelEl: labelEl, iconEl: arrow };
  }

  function syncContinueButton() {
    if (!menuContinueBtn || !menuContinueWrap) return;
    var has = LOS.hasSave ? LOS.hasSave() : false;
    menuContinueBtn.disabled = !has;
    menuContinueWrap.classList.toggle('is-disabled', !has);
  }

  function buildMenu(parent) {
    menuScreen = el('section', 'screen-menu');

    menuScreen.appendChild(el('div', 'menu-rings'));
    menuScreen.appendChild(el('div', 'menu-corner menu-corner--tl'));
    menuScreen.appendChild(el('div', 'menu-corner menu-corner--tr'));
    menuScreen.appendChild(el('div', 'menu-corner menu-corner--bl'));
    menuScreen.appendChild(el('div', 'menu-corner menu-corner--br'));

    var box = el('div', 'menu-box');

    var bios = el('div', 'menu-bios');
    DATA.menu.biosLines.forEach(function (line) {
      bios.appendChild(el('div', null, line));
    });
    box.appendChild(bios);

    box.appendChild(el('h1', 'menu-logo', DATA.meta.logo));
    box.appendChild(el('div', 'menu-rule'));
    box.appendChild(el('p', 'menu-slogan', DATA.meta.slogan));

    var buttons = el('div', 'menu-buttons');

    // Новая игра (при наличии сейва — подтверждение перезаписи)
    var newBtnObj = makeMenuButton(DATA.menu.newGame, 'chevron', function () {
      if (LOS.hasSave && LOS.hasSave()) {
        LOS.bus.emit('modal:open', 'confirmNewGame');
      } else {
        LOS.bus.emit('ui:newGame');
      }
    });
    buttons.appendChild(newBtnObj.btn);

    // Продолжить — активно при наличии сейва в localStorage
    menuContinueWrap = el('div', 'tip-wrap');
    setTip(menuContinueWrap, function () {
      var summary = LOS.getSaveSummary ? LOS.getSaveSummary() : null;
      if (!summary) {
        return simpleTip('continue-disabled', DATA.menu.continueTip);
      }
      return simpleTip(
        'continue-ready-' + summary.year + '-' + summary.week + '-' + summary.cpu,
        LOS.util.template(DATA.menu.continueAvailableTip, summary)
      );
    });
    var contObj = makeMenuButton(DATA.menu.continueGame, 'play', function () {
      if (LOS.hasSave && LOS.hasSave()) {
        LOS.bus.emit('ui:continueGame');
      }
    });
    menuContinueBtn = contObj.btn;
    menuContinueBtn.setAttribute('data-menu-continue', '');
    menuContinueWrap.appendChild(menuContinueBtn);
    buttons.appendChild(menuContinueWrap);

    // Полный экран в главном меню
    var fsObj = makeMenuButton(DATA.menu.fullscreenEnter, 'fullscreen', function () {
      LOS.bus.emit('ui:toggleFullscreen');
    });
    menuFsBtn = fsObj.btn;
    menuFsBtn.setAttribute('data-menu-fullscreen', '');
    menuFsLabel = fsObj.labelEl;
    menuFsIcon = fsObj.iconEl;
    buttons.appendChild(menuFsBtn);

    var setObj = makeMenuButton(DATA.menu.settings, 'gear', function () {
      LOS.bus.emit('modal:open', 'settings');
    });
    buttons.appendChild(setObj.btn);

    var aboutObj = makeMenuButton(DATA.menu.about, 'globe', function () {
      LOS.bus.emit('modal:open', 'about');
    });
    buttons.appendChild(aboutObj.btn);

    box.appendChild(buttons);
    menuScreen.appendChild(box);
    menuScreen.appendChild(el('div', 'menu-footer', DATA.meta.versionLine));

    parent.appendChild(menuScreen);
    syncContinueButton();
    syncFullscreenUi();
  }

  // Оверлеи над canvas: кнопка сброса камеры «⌂» и сворачиваемая легенда «? Легенда»
  function buildMapOverlays(center) {
    var layer = el('div', 'map-overlay-layer');
    mapOverlayLayer = layer;

    var resetBtn = el('button', 'map-overlay-btn map-overlay-btn--reset');
    resetBtn.type = 'button';
    resetBtn.setAttribute('data-map-reset', '');
    resetBtn.setAttribute('aria-label', DATA.hud.mapResetTip);
    resetBtn.innerHTML = LOS.util.icon('home', C.iconMedium);
    setTip(resetBtn, simpleTip('map-reset-tip', DATA.hud.mapResetTip));
    resetBtn.addEventListener('click', function () {
      LOS.bus.emit('ui:resetCamera');
    });
    layer.appendChild(resetBtn);

    var legendWrap = el('div', 'map-legend');
    var legendBtn = el('button', 'map-overlay-btn map-overlay-btn--legend');
    legendBtn.type = 'button';
    legendBtn.setAttribute('data-legend-toggle', '');
    legendBtn.textContent = DATA.legend.button;
    legendWrap.appendChild(legendBtn);

    legendPopover = el('div', 'legend-popover');
    legendPopover.setAttribute('data-legend-popover', '');
    legendPopover.hidden = true;
    legendPopover.appendChild(el('div', 'legend-popover__title', DATA.legend.title));

    var groups = [
      {
        title: DATA.legend.shapesTitle,
        items: DATA.legend.shapes.map(function (item) {
          return { dot: 'shape-' + item.type, text: item.label };
        })
      },
      {
        title: DATA.legend.statesTitle,
        items: DATA.legend.states.map(function (item) {
          return { dot: 'state-' + item.status, text: item.label };
        })
      }
    ];
    groups.forEach(function (group) {
      legendPopover.appendChild(el('div', 'legend-group__title', group.title));
      group.items.forEach(function (item) {
        var row = el('div', 'legend-item');
        row.appendChild(el('span', 'legend-dot legend-dot--' + item.dot));
        row.appendChild(el('span', 'legend-item__text', item.text));
        legendPopover.appendChild(row);
      });
    });

    if (DATA.legend.edges && DATA.legend.edges.length) {
      legendPopover.appendChild(el('div', 'legend-group__title', DATA.legend.edgesTitle));
      DATA.legend.edges.forEach(function (line) {
        legendPopover.appendChild(el('div', 'legend-note', line));
      });
    }

    legendPopover.appendChild(el('div', 'legend-group__title', DATA.legend.gatesTitle));
    DATA.legend.gates.forEach(function (line) {
      legendPopover.appendChild(el('div', 'legend-note', line));
    });
    legendPopover.appendChild(el('div', 'legend-hint', DATA.legend.hint));

    legendBtn.addEventListener('click', function () {
      var willOpen = legendPopover.hidden;
      legendPopover.hidden = !willOpen;
      legendBtn.classList.toggle('is-active', willOpen);
    });

    legendWrap.appendChild(legendPopover);
    layer.appendChild(legendWrap);
    center.appendChild(layer);
  }

  function hideLegendPopover() {
    if (!legendPopover) return;
    legendPopover.hidden = true;
    var wrap = legendPopover.parentNode;
    if (!wrap) return;
    var btn = wrap.querySelector('[data-legend-toggle]');
    if (btn) btn.classList.remove('is-active');
  }

  function buildGame(parent) {
    gameScreen = el('section', 'game-screen');
    gameScreen.hidden = true;

    buildHud(gameScreen);
    buildNewsBar(gameScreen);

    var center = el('main', 'center-area');
    viewMap = el('div', 'center-view');
    viewMap.id = 'view-map';
    center.appendChild(viewMap);
    buildEvolutionView(center);
    buildMapOverlays(center);
    buildPauseBanner(center);
    buildTutorialBox(center);
    gameScreen.appendChild(center);

    buildLogPanel(gameScreen);
    buildBottomPanel(gameScreen);

    parent.appendChild(gameScreen);
  }

  function applyScreen(screenId) {
    if (!menuScreen || !gameScreen) return;
    var isMenu = screenId === 'menu';
    menuScreen.hidden = !isMenu;
    gameScreen.hidden = isMenu;
    closeModal();
    hideTooltip();
    hideLegendPopover();
    syncContinueButton();
    syncFullscreenUi();
    if (!isMenu) {
      applyTab();
      updateHud();
      updateActions();
      updateSkills();
      renderLog();
      renderNewsBar();
      renderTutorial();
    } else {
      stopNewsLoop();
    }
  }

  function syncScanlines() {
    if (scanlinesEl) {
      scanlinesEl.hidden = !LOS.settings.scanlines;
    }
  }

  // ---------------------------------------------------------------------------
  // Монтаж интерфейса
  // ---------------------------------------------------------------------------
  LOS.ui = {
    mount: function (rootElement) {
      hudValues = {};
      hudChips = {};
      detMarker = null;
      hudDateEl = null;
      hudEraEl = null;
      hudControlEl = null;
      hudNetBtn = null;
      mapOverlayLayer = null;
      legendPopover = null;
      newsBar = null;
      newsViewport = null;
      newsTrack = null;
      newsHover = false;
      newsOffsetX = 0;
      tabRefs = [];
      actionRefs = [];
      skillRefs = [];
      linkRefs = [];
      speedGroups = [];
      activeTipEl = null;
      currentTipKey = null;

      shell = el('div', 'los-shell');
      rootElement.appendChild(shell);

      buildMenu(shell);
      buildGame(shell);

      modalHost = el('div');
      tooltipEl = el('div', 'tooltip');
      tooltipEl.setAttribute('role', 'tooltip');
      scanlinesEl = el('div', 'scanlines');
      scanlinesEl.setAttribute('aria-hidden', 'true');

      shell.appendChild(modalHost);
      shell.appendChild(tooltipEl);
      shell.appendChild(scanlinesEl);

      syncScanlines();
      applyScreen(LOS.state.screen);
      applyTab();
      updateHud();
      updateActions();
      updateSkills();

      LOS.bus.on('screen:change', function (screenId) {
        applyScreen(screenId);
      });

      LOS.bus.on('tab:change', function () {
        applyTab();
      });

      LOS.bus.on('state:change', function () {
        updateHud();
        updateActions();
        updateSkills();
        renderTutorial();
        if (activeTipEl && activeTipEl.isConnected) {
          var rect = activeTipEl.getBoundingClientRect();
          showTooltip(resolveTip(activeTipEl), rect.left + rect.width * C.half, rect.top, activeTipEl);
        }
      });

      LOS.bus.on('log:change', function () {
        renderLog();
      });

      LOS.bus.on('save:change', function () {
        syncContinueButton();
      });

      LOS.bus.on('fullscreen:change', function () {
        syncFullscreenUi();
      });

      LOS.bus.on('settings:change', function () {
        syncScanlines();
        updateHud();
        renderNewsBar();
        if (settingsModalHooks) settingsModalHooks.sync();
      });

      LOS.bus.on('news:change', function () {
        renderNewsBar();
      });

      LOS.bus.on('network:change', function () {
        updateHud();
      });

      LOS.bus.on('tooltip:show', function (model) {
        if (model && typeof model.x === 'number') {
          showTooltip(model, model.x, model.y, null);
        }
      });

      LOS.bus.on('tooltip:hide', function () {
        hideTooltip();
      });

      LOS.bus.on('modal:open', function (payload) {
        if (!payload) return;
        if (typeof payload === 'string') openModal(payload);
        else if (payload.type) openModal(payload.type, payload.params || {});
      });

      LOS.bus.on('control:change', function () {
        updateHud();
      });

      doc.addEventListener('pointerover', onDocPointerOver, true);
      doc.addEventListener('pointermove', onDocPointerMove, true);
      doc.addEventListener('pointerout', onDocPointerOut, true);
      doc.addEventListener('keydown', onDocKeyDown);

      LOS.onDestroy(function () {
        stopDistrictCardTimer();
        stopNewsLoop();
        doc.removeEventListener('pointerover', onDocPointerOver, true);
        doc.removeEventListener('pointermove', onDocPointerMove, true);
        doc.removeEventListener('pointerout', onDocPointerOut, true);
        doc.removeEventListener('keydown', onDocKeyDown);
        activeTipEl = null;
        activeModalType = null;
      });

      LOS.bus.emit('map:mount', viewMap);
    },

    closeModal: closeModal,
    openModal: openModal
  };
})(window);
