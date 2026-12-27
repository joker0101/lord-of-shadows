/*
 * ui.js — весь DOM-интерфейс игры «Lord of Shadows.exe» (Этап 8: Взгляд червя).
 * Главное меню, HUD (CPU/BTC/Influence/Detection, дата/эра, чип контроля подсетей),
 * лента топонимов-сводок, SYSTEM LOG, вкладки (Карта/Эволюция/Политика🔒/Армия🔒),
 * карта (инлайн-SVG через map.js), мини-карта — уменьшенный SVG-граф, попап легенды,
 * карточки подсетей, модалки, настройки, обучение. Связь с ядром — через LOS.bus.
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
  var viewLocked = null;
  var bottomMapPane = null;
  var bottomEvoPane = null;
  var logList = null;
  var tooltipEl = null;
  var modalHost = null;
  var scanlinesEl = null;
  var pauseBanner = null;
  var tutorialBox = null;
  var minimapSvg = null;

  var hudValues = {};
  var hudChips = {};
  var detMarker = null;
  var hudDateEl = null;
  var hudEraEl = null;
  var hudControlEl = null;
  var hudNetBtn = null;
  var mapOverlayLayer = null;
  var legendPopover = null;
  var legendBtn = null;
  var newsBar = null;
  var newsViewport = null;
  var newsTrack = null;
  var newsRafId = null;
  var newsOffsetX = 0;
  var newsLastTs = 0;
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
  var speedBtns = [];

  var activeTipEl = null;
  var currentTipKey = null;

  var activeModalType = null;
  var activeModalOverlay = null;
  var settingsModalHooks = null;
  var settingsRefs = {};
  var eventModalShown60 = false;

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
    if (activeTipEl && tooltipEl && tooltipEl.classList.contains('is-visible')) {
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

  function onDocKeyDown(event) {
    if (event.key !== DATA.ui.escKey) return;
    if (activeModalOverlay) { closeModal(); return; }
    if (legendPopover && legendPopover.classList.contains('is-open')) {
      legendPopover.classList.remove('is-open');
      return;
    }
    hideTooltip();
  }

  // ---------------------------------------------------------------------------
  // Ресурсные чипы и HUD
  // ---------------------------------------------------------------------------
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

    // Чип контроля: «ПОДСЕТИ 1/7 · УЗЛЫ 3/42 · СЕТЬ 7%»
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
            subnet: LOS.formatMult(ctrl.subnetMultiplier),
            city: LOS.formatMult(ctrl.cityMultiplier),
            subnetBonus: ctrl.subnetBonus,
            cityBonus: ctrl.cityBonus
          })
        }]
      };
    });
    hud.appendChild(hudControlEl);

    // Тумблер «Сеть» (каналы и пакеты)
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

    // Дата «2005 · Н1» + метка эры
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
    clockBox.appendChild(datePart);
    hudEraEl = el('span', 'hud-clock__era');
    setTip(hudEraEl, function () {
      var era = LOS.getCurrentEra();
      return {
        key: 'hud-era-tip',
        title: DATA.hud.eraTipTitle,
        titleTone: 'cyan',
        rows: [{ text: LOS.util.template(DATA.hud.eraTipText, { os: era.os }) }]
      };
    });
    clockBox.appendChild(hudEraEl);
    controls.appendChild(clockBox);

    // Скорость x1/x2/x4
    var speedGroup = el('div', 'speed-group');
    setTip(speedGroup, function () {
      return simpleTip('hud-speed-tip', DATA.hud.speedGroupTip);
    });
    DATA.speeds.forEach(function (s) {
      var btn = el('button', 'speed-btn' + (LOS.state.speed === s.value ? ' active' : ''), s.label);
      btn.type = 'button';
      btn.addEventListener('click', function () { LOS.setSpeed(s.value); });
      speedBtns.push({ value: s.value, btn: btn });
      speedGroup.appendChild(btn);
    });
    controls.appendChild(speedGroup);

    controls.appendChild(el('div', 'hud-sep'));

    // Пауза
    pauseBtn = el('button', 'btn btn--icon');
    pauseBtn.type = 'button';
    pauseBtn.setAttribute('data-hud-pause', '');
    pauseIcon = el('span');
    pauseIcon.innerHTML = LOS.util.icon('pause', C.iconSize);
    pauseBtn.appendChild(pauseIcon);
    setTip(pauseBtn, function () {
      return simpleTip('hud-pause-tip', LOS.state.paused ? DATA.hud.resumeTip : DATA.hud.pauseTip);
    });
    pauseBtn.addEventListener('click', function () {
      LOS.setPaused(!LOS.state.paused);
    });
    controls.appendChild(pauseBtn);

    // Сохранить
    var saveBtn = el('button', 'btn btn--icon');
    saveBtn.type = 'button';
    saveBtn.setAttribute('data-hud-save', '');
    var saveIcon = el('span');
    saveIcon.innerHTML = LOS.util.icon('save', C.iconSize);
    saveBtn.appendChild(saveIcon);
    setTip(saveBtn, function () { return simpleTip('hud-save-tip', DATA.hud.saveTip); });
    saveBtn.addEventListener('click', function () { LOS.bus.emit('ui:saveGame'); });
    controls.appendChild(saveBtn);

    // Полный экран
    hudFsBtn = el('button', 'btn btn--icon');
    hudFsBtn.type = 'button';
    hudFsBtn.setAttribute('data-hud-fullscreen', '');
    hudFsIcon = el('span');
    hudFsBtn.appendChild(hudFsIcon);
    setTip(hudFsBtn, function () {
      return simpleTip('hud-fs-tip', LOS.isFullscreen() ? DATA.hud.fullscreenExitTip : DATA.hud.fullscreenEnterTip);
    });
    hudFsBtn.addEventListener('click', function () { LOS.bus.emit('ui:toggleFullscreen'); });
    controls.appendChild(hudFsBtn);

    // Настройки
    var settingsBtn = el('button', 'btn btn--icon');
    settingsBtn.type = 'button';
    settingsBtn.setAttribute('data-hud-settings', '');
    var gearIcon = el('span');
    gearIcon.innerHTML = LOS.util.icon('gear', C.iconSize);
    settingsBtn.appendChild(gearIcon);
    setTip(settingsBtn, function () { return simpleTip('hud-settings-tip', DATA.hud.settingsTip); });
    settingsBtn.addEventListener('click', function () { openModal('settings'); });
    controls.appendChild(settingsBtn);

    // Меню
    var menuBtn = el('button', 'btn btn--hud-menu');
    menuBtn.type = 'button';
    menuBtn.setAttribute('data-hud-menu', '');
    var backIcon = el('span');
    backIcon.innerHTML = LOS.util.icon('back', C.iconSize);
    menuBtn.appendChild(backIcon);
    menuBtn.appendChild(el('span', null, DATA.hud.menuLabel));
    setTip(menuBtn, function () { return simpleTip('hud-menu-tip', DATA.hud.menuTip); });
    menuBtn.addEventListener('click', function () { LOS.bus.emit('ui:gotoMenu'); });
    controls.appendChild(menuBtn);

    hud.appendChild(controls);
    parent.appendChild(hud);
  }

  // ---------------------------------------------------------------------------
  // Лента сводок (scroll gated by animations)
  // ---------------------------------------------------------------------------
  function buildNewsBar(parent) {
    newsBar = el('div', 'news-bar');
    var badge = el('div', 'news-bar__badge', DATA.news.badge);
    newsBar.appendChild(badge);
    newsViewport = el('div', 'news-bar__viewport');
    newsTrack = el('div', 'news-bar__track');
    newsViewport.appendChild(newsTrack);
    newsBar.appendChild(newsViewport);
    parent.appendChild(newsBar);
    renderNewsBar();
  }

  function renderNewsBar() {
    if (!newsTrack) return;
    clearNode(newsTrack);
    var items = LOS.state.news || [];
    var animOff = LOS.settings.animations === false;
    newsBar.classList.toggle('is-static', animOff || !items.length);
    newsBar.classList.toggle('is-paused', !!LOS.state.paused);
    newsOffsetX = 0;
    if (!items.length) return;
    if (animOff) {
      newsTrack.appendChild(el('span', 'news-item news-item--static', items[0]));
      return;
    }
    items.forEach(function (text) {
      newsTrack.appendChild(el('span', 'news-item', text));
    });
    // Дублируем для бесшовной прокрутки
    Array.prototype.slice.call(newsTrack.childNodes).forEach(function (node) {
      newsTrack.appendChild(node.cloneNode(true));
    });
    newsLoopWidth = newsTrack.scrollWidth / 2;
  }

  function newsStep(ts) {
    newsRafId = global.requestAnimationFrame(newsStep);
    if (!newsBar || !newsTrack) return;
    if (LOS.settings.animations === false || LOS.state.paused) {
      newsLastTs = ts;
      return;
    }
    var dt = newsLastTs ? (ts - newsLastTs) / 1000 : 0;
    newsLastTs = ts;
    newsOffsetX += DATA.news.scrollSpeedPxPerSec * dt;
    if (newsLoopWidth > 0 && newsOffsetX >= newsLoopWidth) newsOffsetX -= newsLoopWidth;
    newsTrack.style.transform = 'translateX(' + (-Math.round(newsOffsetX)) + 'px)';
  }

  // ---------------------------------------------------------------------------
  // SYSTEM LOG
  // ---------------------------------------------------------------------------
  function buildLogPanel(parent) {
    var panel = el('aside', 'log-panel panel');
    var header = el('div', 'log-header');
    header.appendChild(el('div', 'log-title', DATA.log.title));
    var testBtn = el('button', 'log-test-btn', DATA.log.testButton);
    testBtn.type = 'button';
    testBtn.setAttribute('aria-label', DATA.log.testButtonAria);
    testBtn.addEventListener('click', function () {
      LOS.bus.emit('log:add', { level: DATA.log.levels.info, text: 'Тест события: шина LOS.bus доставляет событие в лог' });
    });
    header.appendChild(testBtn);
    panel.appendChild(header);

    logList = el('div', 'log-list');
    panel.appendChild(logList);
    parent.appendChild(panel);
    renderLog();
  }

  function renderLog() {
    if (!logList) return;
    clearNode(logList);
    var items = LOS.state.log || [];
    items.slice(-DATA.log.maxItems).forEach(function (item) {
      var row = el('div', 'log-item log-item--' + item.level);
      row.appendChild(el('span', 'log-time', item.time));
      row.appendChild(el('span', 'log-text', item.text));
      logList.appendChild(row);
    });
    logList.scrollTop = logList.scrollHeight;
  }

  // ---------------------------------------------------------------------------
  // Вкладки и нижние панели
  // ---------------------------------------------------------------------------
  function buildTabsBar(parent) {
    var bar = el('div', 'tabs-bar');
    DATA.tabs.forEach(function (tab) {
      var btn = el('button', 'tab' + (LOS.state.tab === tab.id ? ' active' : '') + (tab.locked ? ' locked' : ''));
      btn.type = 'button';
      btn.setAttribute('data-tab', tab.id);
      var iconSpan = el('span');
      iconSpan.innerHTML = LOS.util.icon(tab.icon, C.iconSmall);
      btn.appendChild(iconSpan);
      btn.appendChild(el('span', null, tab.label));
      if (tab.locked) {
        setTip(btn, function () { return simpleTip('tab-locked-' + tab.id, DATA.tabsBar.lockedTip); });
      }
      btn.addEventListener('click', function () {
        if (tab.locked) {
          LOS.bus.emit('log:add', { level: DATA.log.levels.warn, text: LOS.util.template(DATA.logMessages.lockedTab, { name: tab.label }) });
          return;
        }
        LOS.bus.emit('ui:tab', tab.id);
      });
      tabRefs.push({ id: tab.id, btn: btn });
      bar.appendChild(btn);
    });
    var badge = el('div', 'tabs-badge', DATA.tabsBar.stageBadge);
    bar.appendChild(badge);
    parent.appendChild(bar);
  }

  function buildActionsPane(parent) {
    var pane = el('div', 'bottom-pane bottom-pane--map');
    var heading = el('div', 'panel-heading', DATA.actions.panelTitle);
    pane.appendChild(heading);
    var row = el('div', 'action-row');
    DATA.actions.items.forEach(function (action) {
      var btn = el('button', 'action-btn');
      btn.type = 'button';
      btn.setAttribute('data-action', action.id);
      var iconBox = el('span', 'action-btn__icon');
      iconBox.innerHTML = LOS.util.icon(action.icon, C.iconMedium);
      var textBox = el('span');
      textBox.appendChild(el('span', 'action-btn__name', action.name));
      textBox.appendChild(el('span', 'action-btn__text', action.description));
      var costEl = el('span', 'action-btn__cost', action.cost + DATA.actions.priceSuffix);
      btn.appendChild(iconBox);
      btn.appendChild(textBox);
      btn.appendChild(costEl);
      setTip(btn, function () {
        var affordable = LOS.state.resources.cpu >= action.cost;
        return {
          key: 'action-' + action.id + '-' + affordable,
          title: action.name,
          titleTone: 'cyan',
          rows: [
            { text: action.description },
            { text: DATA.actions.tipCostPrefix + action.cost + DATA.actions.tipCostSuffix, tone: affordable ? 'green' : 'amber' }
          ]
        };
      });
      btn.addEventListener('click', function () {
        var st = LOS.state.resources;
        if (st.cpu < action.cost) {
          LOS.bus.emit('log:add', { level: DATA.log.levels.warn, text: DATA.actions.noCpuTip });
          return;
        }
        st.cpu -= action.cost;
        LOS.bus.emit('state:change');
        LOS.bus.emit('log:add', {
          level: DATA.log.levels.info,
          text: LOS.util.template(DATA.logMessages.actionDone, { name: action.name, cost: action.cost })
        });
      });
      actionRefs.push({ id: action.id, btn: btn });
      row.appendChild(btn);
    });
    pane.appendChild(row);
    parent.appendChild(pane);
  }

  // ---------------------------------------------------------------------------
  // Эволюция (навыки)
  // ---------------------------------------------------------------------------
  function isSkillUnlocked(branch, index) {
    if (index === 0) return true;
    return !!LOS.state.skills[branch.skills[index - 1].id];
  }

  function skillStateRows(owned, unlocked, affordable) {
    var rows = [];
    if (owned) rows.push({ text: DATA.evolution.ownedTag, tone: 'green' });
    else if (!unlocked) rows.push({ text: DATA.evolution.lockedTag, tone: 'dim' });
    else if (!affordable) rows.push({ text: DATA.evolution.noCpuTip, tone: 'amber' });
    else rows.push({ text: DATA.evolution.availableTag, tone: 'cyan' });
    return rows;
  }

  function buildSkillTip(skill) {
    return {
      key: 'skill-' + skill.id,
      title: skill.name,
      titleTone: 'cyan',
      rows: [
        { text: skill.description },
        { text: DATA.evolution.effectLabelPrefix + skill.effect, tone: 'dim' },
        { text: DATA.evolution.priceLabelPrefix + skill.cost + DATA.evolution.costSuffix }
      ]
    };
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

    var hint = el('div', 'evo-bottom-hint', DATA.evolution.bottomHint);
    viewEvo.appendChild(hint);
    var hintExtra = el('div', 'evo-bottom-sub', DATA.evolution.bottomHintExtra);
    viewEvo.appendChild(hintExtra);

    parent.appendChild(viewEvo);
    updateEvolutionView();
  }

  function updateEvolutionView() {
    skillRefs.forEach(function (ref) {
      var owned = !!LOS.state.skills[ref.skill.id];
      var unlocked = isSkillUnlocked(ref.branch, ref.index);
      var affordable = LOS.state.resources.cpu >= ref.skill.cost;
      ref.btn.classList.toggle('skill--owned', owned);
      ref.btn.classList.toggle('skill--available', !owned && unlocked && affordable);
      ref.btn.classList.toggle('skill--locked', !owned && !unlocked);
      ref.slot.classList.toggle('skill-slot--owned', owned);
      ref.slot.classList.toggle('skill-slot--disabled', !owned && (!unlocked || !affordable));
      ref.iconEl.innerHTML = owned
        ? LOS.util.icon('check', C.iconSmall)
        : LOS.util.icon(ref.skill.id.indexOf('inf') === 0 ? 'infection' : (ref.skill.id.indexOf('st') === 0 ? 'stealth' : 'economy'), C.iconSmall);
      if (owned) {
        ref.tagEl.textContent = DATA.evolution.ownedTag;
        ref.tagEl.className = 'skill__tag tone-green';
      } else if (!unlocked) {
        ref.tagEl.textContent = DATA.evolution.lockedTag;
        ref.tagEl.className = 'skill__tag tone-dim';
      } else if (!affordable) {
        ref.tagEl.textContent = DATA.evolution.noCpuTip;
        ref.tagEl.className = 'skill__tag tone-amber';
      } else {
        ref.tagEl.textContent = DATA.evolution.availableTag;
        ref.tagEl.className = 'skill__tag tone-cyan';
      }
    });
    linkRefs.forEach(function (ref) {
      ref.link.style.opacity = LOS.state.skills[ref.prevSkillId] ? '1' : '0.25';
    });
  }

  // ---------------------------------------------------------------------------
  // Закрывые вкладки (Политика / Армия)
  // ---------------------------------------------------------------------------
  function buildLockedView(parent) {
    viewLocked = el('div', 'center-view locked-view');
    viewLocked.id = 'view-locked';
    viewLocked.hidden = true;
    var box = el('div', 'locked-box');
    var iconBox = el('span');
    iconBox.innerHTML = LOS.util.icon('lock', C.iconSize * 2);
    box.appendChild(iconBox);
    box.appendChild(el('div', 'locked-box__title', 'Раздел закрыт'));
    box.appendChild(el('div', 'locked-box__text', DATA.tabsBar.lockedTip));
    viewLocked.appendChild(box);
    parent.appendChild(viewLocked);
  }

  // ---------------------------------------------------------------------------
  // Карта (контейнер для map.js) + оверлей + мини-карта
  // ---------------------------------------------------------------------------
  function buildMapView(parent) {
    viewMap = el('div', 'center-view map-view');
    viewMap.id = 'view-map';

    // Контейнер SVG-карты (map.js монтируется по события map:mount)
    var mapHost = el('div', 'map-host');
    viewMap.appendChild(mapHost);

    // Оверлей: ⌂ сброс, легенда, мини-карта
    mapOverlayLayer = el('div', 'map-overlay-layer');

    var resetBtn = el('button', 'map-overlay-btn map-overlay-btn--reset');
    resetBtn.type = 'button';
    resetBtn.setAttribute('data-map-reset', '');
    resetBtn.innerHTML = LOS.util.icon('home', C.iconSmall);
    setTip(resetBtn, function () { return simpleTip('map-reset-tip', DATA.hud.mapResetTip); });
    resetBtn.addEventListener('click', function () { LOS.bus.emit('ui:resetCamera'); });
    mapOverlayLayer.appendChild(resetBtn);

    legendBtn = el('button', 'map-overlay-btn');
    legendBtn.type = 'button';
    legendBtn.setAttribute('data-map-legend', '');
    legendBtn.textContent = DATA.legend.button;
    legendBtn.addEventListener('click', function (event) {
      event.stopPropagation();
      if (legendPopover) legendPopover.classList.toggle('is-open');
    });
    mapOverlayLayer.appendChild(legendBtn);

    buildLegendPopover(mapOverlayLayer);
    buildMinimap(mapOverlayLayer);

    viewMap.appendChild(mapOverlayLayer);
    parent.appendChild(viewMap);

    // Монтируем карту
    LOS.bus.emit('map:mount', mapHost);
  }

  function buildLegendPopover(parent) {
    legendPopover = el('div', 'legend-popover');
    legendPopover.appendChild(el('div', 'legend-popover__title', DATA.legend.title));

    var shapesTitle = el('div', 'legend-group__title', DATA.legend.shapesTitle);
    legendPopover.appendChild(shapesTitle);
    DATA.legend.shapes.forEach(function (item) {
      var row = el('div', 'legend-item');
      var dot = el('span', 'legend-dot legend-dot--shape-' + item.type);
      row.appendChild(dot);
      row.appendChild(el('span', null, item.label));
      legendPopover.appendChild(row);
    });

    var statesTitle = el('div', 'legend-group__title', DATA.legend.statesTitle);
    legendPopover.appendChild(statesTitle);
    DATA.legend.states.forEach(function (item) {
      var row = el('div', 'legend-item');
      var dot = el('span', 'legend-dot legend-dot--state-' + item.status);
      row.appendChild(dot);
      row.appendChild(el('span', null, item.label));
      legendPopover.appendChild(row);
    });

    var edgesTitle = el('div', 'legend-group__title', DATA.legend.edgesTitle);
    legendPopover.appendChild(edgesTitle);
    DATA.legend.edges.forEach(function (text) {
      legendPopover.appendChild(el('div', 'legend-note', text));
    });

    var gatesTitle = el('div', 'legend-group__title', DATA.legend.gatesTitle);
    legendPopover.appendChild(gatesTitle);
    DATA.legend.gates.forEach(function (text) {
      legendPopover.appendChild(el('div', 'legend-note', text));
    });

    legendPopover.appendChild(el('div', 'legend-hint', DATA.legend.hint));
    parent.appendChild(legendPopover);
  }

  // ---------------------------------------------------------------------------
  // Мини-карта: уменьшенный SVG-граф
  // ---------------------------------------------------------------------------
  function buildMinimap(parent) {
    var mm = DATA.minimap;
    var wrap = el('div', 'minimap');
    minimapSvg = doc.createElementNS('http://www.w3.org/2000/svg', 'svg');
    minimapSvg.setAttribute('class', 'minimap-svg');
    minimapSvg.setAttribute('viewBox', '0 0 ' + mm.width + ' ' + mm.height);
    minimapSvg.setAttribute('width', mm.width);
    minimapSvg.setAttribute('height', mm.height);
    wrap.appendChild(minimapSvg);
    parent.appendChild(wrap);
    renderMinimap();

    minimapSvg.addEventListener('click', function (event) {
      var sub = minimapHit(event);
      if (sub) LOS.bus.emit('map:subnetClick', sub.id);
    });
    minimapSvg.addEventListener('dblclick', function (event) {
      var sub = minimapHit(event);
      if (sub) LOS.map.fitSubnet(sub.id);
    });
    minimapSvg.addEventListener('pointermove', function (event) {
      var sub = minimapHit(event);
      if (sub) {
        LOS.bus.emit('tooltip:show', {
          key: 'minimap-' + sub.id,
          title: LOS.displayName(sub.name, sub.generic),
          rows: [{ text: 'Клик — карточка подсети' }, { text: 'Двойной клик — приблизить' }]
        });
      } else {
        LOS.bus.emit('tooltip:hide');
      }
    });
    minimapSvg.addEventListener('pointerleave', function () {
      LOS.bus.emit('tooltip:hide');
    });
  }

  function minimapTransform() {
    var mm = DATA.minimap;
    var b = LOS.world.bounds;
    var pad = mm.pad;
    var sx = (mm.width - pad * 2) / (b.x2 - b.x1);
    var sy = (mm.height - pad * 2) / (b.y2 - b.y1);
    var s = Math.min(sx, sy);
    var ox = pad + ((mm.width - pad * 2) - (b.x2 - b.x1) * s) / 2;
    var oy = pad + ((mm.height - pad * 2) - (b.y2 - b.y1) * s) / 2;
    return {
      s: s, ox: ox, oy: oy,
      x: function (wx) { return ox + (wx - b.x1) * s; },
      // y перевернута, как на главной карте: верхний кластер (+y) — наверху
      y: function (wy) { return oy + (b.y2 - wy) * s; }
    };
  }

  function renderMinimap() {
    if (!minimapSvg) return;
    var mm = DATA.minimap;
    clearNode(minimapSvg);
    var t = minimapTransform();

    minimapSvg.appendChild(svgEl('rect', {
      x: 0, y: 0, width: mm.width, height: mm.height,
      fill: mm.bg, stroke: mm.border, 'stroke-width': 1
    }));

    // Hulls подсетей
    LOS.world.subnets.forEach(function (sub) {
      var pts = sub.polygon.map(function (p) {
        return t.x(p[0]).toFixed(1) + ',' + t.y(p[1]).toFixed(1);
      }).join(' ');
      var controlled = LOS.subnetControlPct(sub.id) >= C.percentBase;
      minimapSvg.appendChild(svgEl('polygon', {
        points: pts,
        fill: mm.subnetFill,
        stroke: controlled ? mm.subnetControlledStroke : mm.subnetStroke,
        'stroke-width': 1
      }));
    });

    // Каналы
    LOS.world.edges.forEach(function (edge) {
      var na = LOS.world.nodeById[edge.from];
      var nb = LOS.world.nodeById[edge.to];
      if (!na || !nb) return;
      var nodeA = LOS.getNodeById(edge.from);
      var nodeB = LOS.getNodeById(edge.to);
      var owned = nodeA && nodeB && nodeA.status === 'owned' && nodeB.status === 'owned';
      minimapSvg.appendChild(svgEl('line', {
        x1: t.x(na.x), y1: t.y(na.y), x2: t.x(nb.x), y2: t.y(nb.y),
        stroke: owned ? mm.edgeOwnedStroke : mm.edgeStroke,
        'stroke-width': edge.trunk ? 1.2 : 0.8
      }));
    });

    // Узлы
    LOS.state.nodes.forEach(function (node) {
      if (node.status !== 'owned' && node.status !== 'capturing') return;
      var wNode = LOS.world.nodeById[node.id];
      if (!wNode) return;
      var isGw = node.type === 'gateway';
      minimapSvg.appendChild(svgEl('circle', {
        cx: t.x(wNode.x), cy: t.y(wNode.y),
        r: isGw ? 2.2 : 1.4,
        fill: isGw ? mm.gatewayFill : (node.status === 'owned' ? mm.nodeOwned : mm.nodeFill)
      }));
    });

    // Окно видимости
    var vp = LOS.map.getViewportRect();
    if (vp) {
      minimapSvg.appendChild(svgEl('rect', {
        x: t.x(vp.x), y: t.y(vp.y),
        width: Math.max(2, vp.w * t.s), height: Math.max(2, vp.h * t.s),
        fill: mm.viewportFill, stroke: mm.viewportStroke, 'stroke-width': 1
      }));
    }
  }

  function minimapHit(event) {
    if (!minimapSvg) return null;
    var rect = minimapSvg.getBoundingClientRect();
    var sx = event.clientX - rect.left;
    var sy = event.clientY - rect.top;
    var t = minimapTransform();
    var wx = LOS.world.bounds.x1 + (sx - t.ox) / t.s;
    var wy = LOS.world.bounds.y1 + (sy - t.oy) / t.s;
    return LOS.world.getSubnetAt(wx, wy);
  }

  function svgEl(name, attrs) {
    var node = doc.createElementNS('http://www.w3.org/2000/svg', name);
    if (attrs) {
      Object.keys(attrs).forEach(function (k) {
        if (attrs[k] !== null && attrs[k] !== undefined) node.setAttribute(k, attrs[k]);
      });
    }
    return node;
  }

  // ---------------------------------------------------------------------------
  // Обучение
  // ---------------------------------------------------------------------------
  function buildTutorialBox(parent) {
    tutorialBox = el('div', 'tutorial-card');
    tutorialBox.hidden = true;
    parent.appendChild(tutorialBox);
    renderTutorial();
  }

  function renderTutorial() {
    if (!tutorialBox) return;
    var done = LOS.state.tutorialDone;
    tutorialBox.hidden = done || LOS.state.screen !== 'game';
    if (done) return;
    var steps = DATA.tutorial.steps;
    var step = Math.min(LOS.state.tutorialStep || 0, steps.length - 1);
    var data = steps[step];
    clearNode(tutorialBox);
    tutorialBox.appendChild(el('div', 'tutorial-card__badge', LOS.util.template(DATA.tutorial.badge, { step: step + 1, total: steps.length })));
    tutorialBox.appendChild(el('div', 'tutorial-card__title', data.title));
    tutorialBox.appendChild(el('div', 'tutorial-card__text', data.text));
    var foot = el('div', 'tutorial-card__foot');
    var nextBtn = el('button', 'btn btn--sm', step < steps.length - 1 ? DATA.tutorial.nextLabel : DATA.tutorial.finishLabel);
    nextBtn.type = 'button';
    nextBtn.addEventListener('click', function () { LOS.advanceTutorial(); });
    foot.appendChild(nextBtn);
    var skipBtn = el('button', 'btn btn--sm tutorial-card__skip', DATA.tutorial.skipLabel);
    skipBtn.type = 'button';
    skipBtn.addEventListener('click', function () { LOS.skipTutorial(); });
    foot.appendChild(skipBtn);
    tutorialBox.appendChild(foot);
  }

  // ---------------------------------------------------------------------------
  // Модалки
  // ---------------------------------------------------------------------------
  function openModal(type, params) {
    if (activeModalOverlay) closeModal();
    var cfg = DATA.modals[type];
    if (!cfg) return;
    activeModalType = type;

    var overlay = el('div', 'modal');
    var windowEl = el('div', 'modal__window' + (type === 'settings' || type === 'subnetCard' ? ' modal__window--wide' : ''));
    var header = el('div', 'modal__header');
    var title = el('div', 'modal__title', cfg.title || '');
    header.appendChild(title);
    var closeBtn = el('button', 'modal__close');
    closeBtn.type = 'button';
    closeBtn.setAttribute('aria-label', DATA.ui.closeAria);
    closeBtn.innerHTML = LOS.util.icon('close', C.iconSmall);
    closeBtn.addEventListener('click', function () { closeModal(); });
    header.appendChild(closeBtn);
    windowEl.appendChild(header);

    var body = el('div', 'modal__body');
    if (type === 'event') {
      body.appendChild(el('div', 'modal__text', cfg.text));
      var footer = el('div', 'modal__footer');
      cfg.choices.forEach(function (choice) {
        var btn = el('button', 'btn' + (choice.primary ? ' btn--cyan' : ''));
        btn.type = 'button';
        btn.textContent = choice.label;
        btn.addEventListener('click', function () {
          LOS.bus.emit('log:add', { level: choice.level, text: choice.log });
          closeModal();
        });
        footer.appendChild(btn);
      });
      body.appendChild(footer);
    } else if (type === 'confirmNewGame') {
      body.appendChild(el('div', 'modal__text', LOS.util.template(cfg.text, params || {})));
      var footer2 = el('div', 'modal__footer');
      var cancelBtn = el('button', 'btn', cfg.cancelLabel);
      cancelBtn.type = 'button';
      cancelBtn.addEventListener('click', function () { closeModal(); });
      var confirmBtn = el('button', 'btn btn--red', cfg.confirmLabel);
      confirmBtn.type = 'button';
      confirmBtn.addEventListener('click', function () {
        closeModal();
        LOS.bus.emit('ui:newGame');
      });
      footer2.appendChild(cancelBtn);
      footer2.appendChild(confirmBtn);
      body.appendChild(footer2);
    } else if (type === 'subnetCard') {
      buildSubnetCardBody(body, params);
    } else if (type === 'subnetControl') {
      body.appendChild(el('div', 'modal__text', LOS.util.template(cfg.text, params || {})));
      body.appendChild(el('div', 'modal__text modal__text--accent', LOS.util.template(cfg.bonusLine, params || {})));
      var footer3 = el('div', 'modal__footer');
      var okBtn = el('button', 'btn btn--cyan', cfg.button);
      okBtn.type = 'button';
      okBtn.addEventListener('click', function () { closeModal(); });
      footer3.appendChild(okBtn);
      body.appendChild(footer3);
    } else if (type === 'cityControl') {
      body.appendChild(el('div', 'modal__text', cfg.text));
      body.appendChild(el('div', 'modal__text modal__text--accent', cfg.teaser));
      var stats = el('div', 'city-stats');
      var owned = 0, total = 0, subnets = 0;
      LOS.state.nodes.forEach(function (n) {
        total += 1;
        if (n.status === 'owned') owned += 1;
      });
      LOS.world.subnets.forEach(function (s) {
        if (LOS.subnetControlPct(s.id) >= C.percentBase) subnets += 1;
      });
      var mult = DATA.balance.control.cityMultiplier;
      var bonus = DATA.balance.control.cityBonus;
      cfg.stats.forEach(function (row) {
        var values = {
          owned: owned, total: total,
          subnets: subnets, subnetsTotal: LOS.world.subnets.length,
          year: LOS.state.year, week: LOS.state.week,
          income: LOS.formatNumber(LOS.getTotalIncome()),
          bonus: bonus, mult: LOS.formatMult(mult)
        };
        var statRow = el('div', 'city-stats__row');
        statRow.appendChild(el('div', 'city-stats__label', row.label));
        statRow.appendChild(el('div', 'city-stats__value', LOS.util.template(row.format, values)));
        stats.appendChild(statRow);
      });
      body.appendChild(stats);
      var footer4 = el('div', 'modal__footer');
      var okBtn2 = el('button', 'btn btn--cyan', cfg.button);
      okBtn2.type = 'button';
      okBtn2.addEventListener('click', function () { closeModal(); });
      footer4.appendChild(okBtn2);
      body.appendChild(footer4);
    } else if (type === 'settings') {
      buildSettingsBody(body);
    } else if (type === 'about') {
      DATA.about.paragraphs.forEach(function (p) {
        body.appendChild(el('div', 'about-p', p));
      });
      body.appendChild(el('div', 'disclaimer', DATA.about.disclaimer));
      body.appendChild(el('div', 'prototype-note', DATA.about.prototypeNote));
      var footer5 = el('div', 'modal__footer');
      var okBtn3 = el('button', 'btn btn--cyan', DATA.modals.settings.closeButton);
      okBtn3.type = 'button';
      okBtn3.addEventListener('click', function () { closeModal(); });
      footer5.appendChild(okBtn3);
      body.appendChild(footer5);
    }

    windowEl.appendChild(body);
    overlay.appendChild(windowEl);
    overlay.addEventListener('pointerdown', function (event) {
      if (event.target === overlay) closeModal();
    });
    modalHost.appendChild(overlay);
    activeModalOverlay = overlay;
  }

  function buildSubnetCardBody(body, params) {
    var sub = LOS.world.subnetById[params && params.subnetId];
    if (!sub) {
      body.appendChild(el('div', 'modal__text', 'Подсеть не найдена'));
      return;
    }
    var cfg = DATA.modals.subnetCard;
    var pct = LOS.subnetControlPct(sub.id);
    var controlled = pct >= C.percentBase;
    var owned = 0;
    var income = 0;
    sub.nodeIds.forEach(function (nid) {
      var n = LOS.getNodeById(nid);
      if (!n) return;
      if (n.status === 'owned') {
        owned += 1;
        income += LOS.getNodeIncome(n);
      }
    });
    var edgeCount = 0;
    var edgeMbps = 0;
    LOS.world.edges.forEach(function (e) {
      var inA = sub.nodeIds.indexOf(e.from) >= 0;
      var inB = sub.nodeIds.indexOf(e.to) >= 0;
      if (inA || inB) { edgeCount += 1; edgeMbps += e.mbps; }
    });

    var statusText = controlled ? cfg.statusControlled : (pct > 0 ? cfg.statusPartial : cfg.statusFree);
    var statusTone = controlled ? 'green' : (pct > 0 ? 'amber' : 'dim');

    body.appendChild(el('div', 'modal__text modal__text--accent', statusText));

    var rows = [
      { label: cfg.kindLabel, value: sub.kindName },
      { label: cfg.populationLabel, value: String(sub.population) },
      { label: cfg.nodesLabel, value: owned + ' / ' + sub.nodeIds.length },
      { label: cfg.incomeLabel, value: LOS.formatNumber(income) + cfg.incomeUnit },
      { label: cfg.trafficLabel, value: LOS.util.template(cfg.trafficFormat, { packets: edgeMbps }) }
    ];
    rows.forEach(function (row) {
      var rowEl = el('div', 'city-stats__row');
      rowEl.appendChild(el('div', 'city-stats__label', row.label));
      rowEl.appendChild(el('div', 'city-stats__value', row.value));
      body.appendChild(rowEl);
    });

    // Полоса контроля
    var barWrap = el('div', 'district-card__bar');
    var barFill = el('div', 'district-card__bar-fill');
    barFill.style.width = pct + '%';
    barWrap.appendChild(barFill);
    body.appendChild(barWrap);
    var progHead = el('div', 'district-card__prog-head');
    progHead.appendChild(el('span', null, cfg.controlLabel + ': ' + pct + '%'));
    body.appendChild(progHead);

    var bonusCtrl = DATA.balance.control;
    var bonusLine = controlled
      ? LOS.util.template(cfg.bonusFormat, { bonus: bonusCtrl.subnetBonus, mult: LOS.formatMult(bonusCtrl.subnetMultiplier) })
      : '—';
    var bonusRow = el('div', 'city-stats__row');
    bonusRow.appendChild(el('div', 'city-stats__label', cfg.bonusLabel));
    bonusRow.appendChild(el('div', 'city-stats__value', bonusLine));
    body.appendChild(bonusRow);

    var footer = el('div', 'modal__footer');
    var zoomBtn = el('button', 'btn btn--cyan', cfg.zoomButton);
    zoomBtn.type = 'button';
    zoomBtn.addEventListener('click', function () {
      LOS.map.fitSubnet(sub.id);
      closeModal();
    });
    footer.appendChild(zoomBtn);
    var closeBtn = el('button', 'btn', DATA.modals.settings.closeButton);
    closeBtn.type = 'button';
    closeBtn.addEventListener('click', function () { closeModal(); });
    footer.appendChild(closeBtn);
    body.appendChild(footer);
  }

  function closeModal() {
    if (!activeModalOverlay) return;
    if (activeModalOverlay.parentNode) activeModalOverlay.parentNode.removeChild(activeModalOverlay);
    activeModalOverlay = null;
    activeModalType = null;
    settingsModalHooks = null;
  }

  // ---------------------------------------------------------------------------
  // Настройки
  // ---------------------------------------------------------------------------
  function buildSettingsBody(body) {
    var cfg = DATA.modals.settings;
    settingsRefs = {};

    function toggleRow(key, label, hint, getter, setter) {
      var row = el('div', 'settings-row');
      var labelEl = el('div', 'settings-row__label', label);
      setTip(labelEl, function () { return simpleTip('settings-' + key, hint); });
      var toggle = el('button', 'toggle');
      toggle.type = 'button';
      var track = el('span', 'toggle__track');
      var thumb = el('span', 'toggle__thumb');
      var state = el('span', 'toggle__state');
      track.appendChild(thumb);
      toggle.appendChild(track);
      toggle.appendChild(state);
      toggle.addEventListener('click', function () {
        setter(!getter());
      });
      row.appendChild(labelEl);
      row.appendChild(toggle);
      body.appendChild(row);
      settingsRefs[key] = { toggle: toggle, track: track, thumb: thumb, state: state, getter: getter };
    }

    function sliderRow(key, label, hint, min, max, step, getter, setter) {
      var row = el('div', 'settings-row');
      var labelEl = el('div', 'settings-row__label', label);
      setTip(labelEl, function () { return simpleTip('settings-' + key, hint); });
      var valueEl = el('span', 'settings-row__value');
      var slider = el('input', 'slider');
      slider.type = 'range';
      slider.min = String(min);
      slider.max = String(max);
      slider.step = String(step);
      slider.value = String(getter());
      slider.addEventListener('input', function () {
        var v = Math.round(Number(slider.value));
        valueEl.textContent = String(v);
        setter(v);
      });
      row.appendChild(labelEl);
      row.appendChild(slider);
      row.appendChild(valueEl);
      body.appendChild(row);
      settingsRefs[key] = { slider: slider, valueEl: valueEl, getter: getter };
    }

    toggleRow('animations', cfg.animations, cfg.animationsHint,
      function () { return LOS.settings.animations !== false; },
      function (v) { LOS.updateSettings({ animations: v }); });
    toggleRow('scanlines', cfg.scanlines, cfg.scanlinesHint,
      function () { return LOS.settings.scanlines !== false; },
      function (v) { LOS.updateSettings({ scanlines: v }); });
    toggleRow('realNames', cfg.realNames, cfg.realNamesHint,
      function () { return LOS.settings.realNames !== false; },
      function (v) { LOS.updateSettings({ realNames: v }); });
    sliderRow('volume', cfg.volume, cfg.volumeTip, cfg.volumeMin, cfg.volumeMax, cfg.volumeStep,
      function () { return LOS.settings.volume; },
      function (v) { LOS.updateSettings({ volume: v }); });
    sliderRow('traffic', cfg.traffic, cfg.trafficHint, cfg.trafficMin, cfg.trafficMax, cfg.trafficStep,
      function () { return LOS.settings.trafficDensity; },
      function (v) { LOS.updateSettings({ trafficDensity: v }); });

    var speedRow = el('div', 'settings-row');
    var speedLabel = el('div', 'settings-row__label', cfg.speed);
    setTip(speedLabel, function () { return simpleTip('settings-speed', cfg.speedHint); });
    var speedGroup = el('div', 'speed-group');
    DATA.speeds.forEach(function (s) {
      var btn = el('button', 'speed-btn' + (LOS.state.speed === s.value ? ' active' : ''), s.label);
      btn.type = 'button';
      btn.addEventListener('click', function () { LOS.setSpeed(s.value); });
      speedGroup.appendChild(btn);
    });
    speedRow.appendChild(speedLabel);
    speedRow.appendChild(speedGroup);
    body.appendChild(speedRow);

    body.appendChild(el('div', 'settings-foot-note', cfg.savedNote));

    settingsModalHooks = function () {
      Object.keys(settingsRefs).forEach(function (key) {
        var ref = settingsRefs[key];
        if (ref.toggle) {
          var on = ref.getter();
          ref.toggle.classList.toggle('is-on', on);
          ref.track.classList.toggle('is-on', on);
          ref.state.textContent = on ? cfg.onText : cfg.offText;
        } else if (ref.slider) {
          ref.slider.value = String(ref.getter());
          ref.valueEl.textContent = String(ref.getter());
        }
      });
    };
  }

  function updateSettingsUI() {
    if (settingsModalHooks) settingsModalHooks();
  }

  // ---------------------------------------------------------------------------
  // Главное меню
  // ---------------------------------------------------------------------------
  function buildMenu(parent) {
    menuScreen = el('div', 'screen-menu');

    var box = el('div', 'menu-box');
    box.appendChild(el('div', 'menu-logo', DATA.meta.logo));
    box.appendChild(el('div', 'menu-slogan', DATA.meta.slogan));

    var bios = el('div', 'menu-bios');
    DATA.menu.biosLines.forEach(function (line) {
      bios.appendChild(el('div', null, line));
    });
    box.appendChild(bios);

    var buttons = el('div', 'menu-buttons');

    var newBtn = el('button', 'btn btn--menu', DATA.menu.newGame);
    newBtn.type = 'button';
    newBtn.addEventListener('click', function () {
      if (LOS.hasSave()) {
        var sum = LOS.getSaveSummary();
        openModal('confirmNewGame', {
          year: sum.year, week: sum.week, cpu: sum.cpu,
          owned: sum.owned, total: sum.total
        });
      } else {
        LOS.bus.emit('ui:newGame');
      }
    });
    buttons.appendChild(newBtn);

    menuContinueWrap = el('div');
    menuContinueBtn = el('button', 'btn btn--menu', DATA.menu.continueGame);
    menuContinueBtn.type = 'button';
    menuContinueBtn.disabled = !LOS.hasSave();
    setTip(menuContinueBtn, function () {
      if (!LOS.hasSave()) return simpleTip('menu-continue-tip', DATA.menu.continueTip);
      var sum = LOS.getSaveSummary();
      return simpleTip('menu-continue-tip', LOS.util.template(DATA.menu.continueAvailableTip, {
        year: sum.year, week: sum.week, cpu: sum.cpu,
        owned: sum.owned, total: sum.total
      }));
    });
    menuContinueBtn.addEventListener('click', function () { LOS.bus.emit('ui:continueGame'); });
    menuContinueWrap.appendChild(menuContinueBtn);
    buttons.appendChild(menuContinueWrap);

    menuFsBtn = el('button', 'btn btn--menu');
    menuFsBtn.type = 'button';
    menuFsIcon = el('span');
    menuFsBtn.appendChild(menuFsIcon);
    menuFsLabel = el('span', null, DATA.menu.fullscreenEnter);
    menuFsBtn.appendChild(menuFsLabel);
    setTip(menuFsBtn, function () {
      return simpleTip('menu-fs-tip', LOS.isFullscreen() ? DATA.menu.fullscreenExit : DATA.menu.fullscreenEnter);
    });
    menuFsBtn.addEventListener('click', function () { LOS.bus.emit('ui:toggleFullscreen'); });
    buttons.appendChild(menuFsBtn);

    var settingsBtn = el('button', 'btn btn--menu', DATA.menu.settings);
    settingsBtn.type = 'button';
    settingsBtn.addEventListener('click', function () { openModal('settings'); });
    buttons.appendChild(settingsBtn);

    var aboutBtn = el('button', 'btn btn--menu', DATA.menu.about);
    aboutBtn.type = 'button';
    aboutBtn.addEventListener('click', function () { openModal('about'); });
    buttons.appendChild(aboutBtn);

    box.appendChild(buttons);
    menuScreen.appendChild(box);

    var footer = el('div', 'menu-footer');
    footer.appendChild(el('span', null, DATA.meta.versionLine));
    menuScreen.appendChild(footer);

    ['tl', 'tr', 'bl', 'br'].forEach(function (pos) {
      menuScreen.appendChild(el('div', 'menu-corner menu-corner--' + pos));
    });

    parent.appendChild(menuScreen);
    updateFullscreenUI();
  }

  // ---------------------------------------------------------------------------
  // Игровой экран
  // ---------------------------------------------------------------------------
  function buildGameScreen(parent) {
    gameScreen = el('div', 'game-screen');

    buildHud(gameScreen);
    buildNewsBar(gameScreen);

    var centerArea = el('div', 'center-area');
    buildMapView(centerArea);
    buildEvolutionView(centerArea);
    buildLockedView(centerArea);
    gameScreen.appendChild(centerArea);

    buildLogPanel(gameScreen);

    var bottomPanel = el('div', 'bottom-panel');
    buildTabsBar(bottomPanel);
    var bottomContent = el('div', 'bottom-content');
    bottomMapPane = el('div', 'bottom-pane bottom-pane--map');
    buildActionsPane(bottomMapPane);
    bottomEvoPane = el('div', 'bottom-pane bottom-pane--evolution');
    bottomEvoPane.hidden = true;
    bottomContent.appendChild(bottomMapPane);
    bottomContent.appendChild(bottomEvoPane);
    bottomPanel.appendChild(bottomContent);
    gameScreen.appendChild(bottomPanel);

    // Панель паузы поверх карты
    pauseBanner = el('div', 'pause-banner');
    pauseBanner.hidden = true;
    pauseBanner.appendChild(el('div', 'pause-banner__title', DATA.hud.pauseBannerTitle));
    var saveInPause = el('button', 'btn btn--sm', DATA.hud.saveLabel);
    saveInPause.type = 'button';
    saveInPause.addEventListener('click', function () { LOS.bus.emit('ui:saveGame'); });
    pauseBanner.appendChild(saveInPause);
    viewMap.appendChild(pauseBanner);

    buildTutorialBox(viewMap);

    parent.appendChild(gameScreen);
    updateTabsUI();
  }

  // ---------------------------------------------------------------------------
  // Обновление UI
  // ---------------------------------------------------------------------------
  function updateHud() {
    DATA.hud.resources.forEach(function (r) {
      var valEl = hudValues[r.key];
      if (valEl) valEl.textContent = String(Math.floor(LOS.state.resources[r.key]));
    });
    var det = LOS.state.resources.detection;
    if (detMarker) {
      var bar = DATA.hud.detectionBar;
      var pct = Math.max(0, Math.min(C.percentBase, ((det - bar.min) / (bar.max - bar.min)) * C.percentBase));
      detMarker.style.left = pct + '%';
      var chip = hudChips.detection;
      if (chip) {
        chip.classList.toggle('is-zone-amber', det >= bar.zones[1].from);
        chip.classList.toggle('is-zone-red', det >= bar.zones[2].from);
      }
    }
    if (hudDateEl) {
      hudDateEl.textContent = LOS.util.template(DATA.hud.dateFormat, {
        year: LOS.state.year, week: LOS.state.week
      });
    }
    if (hudEraEl) {
      var era = LOS.getCurrentEra();
      hudEraEl.textContent = era.name;
    }
    updateControlChip();
    updatePauseUI();
    updateTabsUI();
    updateEvolutionView();
    renderMinimap();
  }

  function updateControlChip() {
    if (!hudControlEl) return;
    var subnetsTotal = LOS.world.subnets.length;
    var subnets = 0;
    LOS.world.subnets.forEach(function (s) {
      if (LOS.subnetControlPct(s.id) >= C.percentBase) subnets += 1;
    });
    var homesOwned = 0, homesTotal = 0;
    LOS.state.nodes.forEach(function (n) {
      if (n.type !== 'home') return;
      homesTotal += 1;
      if (n.status === 'owned') homesOwned += 1;
    });
    hudControlEl.textContent = LOS.util.template(DATA.hud.controlChip.format, {
      subnets: subnets, subnetsTotal: subnetsTotal,
      owned: homesOwned, total: homesTotal,
      city: LOS.cityControlPct()
    });
  }

  function updatePauseUI() {
    if (pauseBtn && pauseIcon) {
      pauseIcon.innerHTML = LOS.util.icon(LOS.state.paused ? 'play' : 'pause', C.iconSize);
    }
    if (pauseBanner) pauseBanner.hidden = !LOS.state.paused;
    if (newsBar) newsBar.classList.toggle('is-paused', !!LOS.state.paused);
  }

  function updateTabsUI() {
    tabRefs.forEach(function (ref) {
      ref.btn.classList.toggle('active', LOS.state.tab === ref.id);
    });
    var showMap = LOS.state.tab === 'map';
    var showEvo = LOS.state.tab === 'evolution';
    var showLocked = LOS.state.tab === 'politics' || LOS.state.tab === 'army';
    if (viewMap) viewMap.hidden = !showMap;
    if (viewEvo) viewEvo.hidden = !showEvo;
    if (viewLocked) viewLocked.hidden = !showLocked;
    if (bottomMapPane) bottomMapPane.hidden = !showMap;
    if (bottomEvoPane) bottomEvoPane.hidden = !showEvo;
    if (showMap) {
      renderTutorial();
      if (!newsRafId) {
        newsLastTs = 0;
        newsRafId = global.requestAnimationFrame(newsStep);
      }
    }
  }

  function updateFullscreenUI() {
    var fs = LOS.isFullscreen();
    if (hudFsBtn && hudFsIcon) {
      hudFsIcon.innerHTML = LOS.util.icon(fs ? 'fullscreenExit' : 'fullscreen', C.iconSize);
    }
    if (menuFsBtn && menuFsIcon && menuFsLabel) {
      menuFsIcon.innerHTML = LOS.util.icon(fs ? 'fullscreenExit' : 'fullscreen', C.iconSmall);
      menuFsLabel.textContent = fs ? DATA.menu.fullscreenExit : DATA.menu.fullscreenEnter;
    }
  }

  // ---------------------------------------------------------------------------
  // Монтирование и подписки
  // ---------------------------------------------------------------------------
  function mount(root) {
    shell = el('div', 'los-shell');
    root.appendChild(shell);

    scanlinesEl = el('div', 'scanlines');
    scanlinesEl.hidden = LOS.settings.scanlines === false;
    shell.appendChild(scanlinesEl);

    tooltipEl = el('div', 'tooltip');
    tooltipEl.setAttribute('role', 'tooltip');
    shell.appendChild(tooltipEl);

    modalHost = el('div', 'modal-host');
    shell.appendChild(modalHost);

    buildMenu(shell);
    buildGameScreen(shell);

    // Показать меню или игру
    if (LOS.state.screen === 'game' && LOS.state.nodes.length) {
      menuScreen.hidden = true;
      gameScreen.hidden = false;
    } else {
      menuScreen.hidden = false;
      gameScreen.hidden = true;
    }

    // Подписки
    LOS.bus.on('screen:change', function (screenId) {
      var isGame = screenId === 'game';
      menuScreen.hidden = isGame;
      gameScreen.hidden = !isGame;
      if (isGame) {
        updateHud();
        updateTabsUI();
      }
      renderTutorial();
    });

    LOS.bus.on('state:change', function () {
      updateHud();
      updateSettingsUI();
    });

    LOS.bus.on('log:change', function () {
      renderLog();
    });

    LOS.bus.on('news:change', function () {
      renderNewsBar();
    });

    LOS.bus.on('network:change', function () {
      updateHud();
    });

    LOS.bus.on('control:change', function () {
      updateHud();
    });

    LOS.bus.on('tab:change', function () {
      updateTabsUI();
    });

    LOS.bus.on('settings:change', function () {
      updateHud();
      updateSettingsUI();
      if (scanlinesEl) scanlinesEl.hidden = LOS.settings.scanlines === false;
      renderNewsBar();
      renderMinimap();
    });

    LOS.bus.on('camera:change', function () {
      renderMinimap();
    });

    LOS.bus.on('map:dirty', function () {
      renderMinimap();
    });

    LOS.bus.on('map:subnetClick', function (subnetId) {
      openModal('subnetCard', { subnetId: subnetId });
    });

    LOS.bus.on('save:change', function () {
      if (menuContinueBtn) {
        var has = LOS.hasSave();
        menuContinueBtn.disabled = !has;
      }
    });

    LOS.bus.on('fullscreen:change', function () {
      updateFullscreenUI();
    });

    LOS.bus.on('modal:open', function (payload) {
      if (!payload) return;
      if (typeof payload === 'string') openModal(payload);
      else if (payload.type) openModal(payload.type, payload.params || {});
    });

    // Тоггл «Сеть» в HUD
    LOS.bus.on('network:change', function () {
      if (hudNetBtn) hudNetBtn.classList.toggle('is-active', !!LOS.state.networkVisible);
    });

    // Событие «Подозрительная активность» при рубеже detection
    var lastDet = LOS.state.resources.detection;
    LOS.bus.on('state:change', function () {
      var det = LOS.state.resources.detection;
      if (lastDet < 60 && det >= 60 && !eventModalShown60 && !activeModalOverlay) {
        eventModalShown60 = true;
        openModal('event');
      }
      lastDet = det;
    });

    doc.addEventListener('pointerover', onDocPointerOver, true);
    doc.addEventListener('pointermove', onDocPointerMove, true);
    doc.addEventListener('pointerout', onDocPointerOut, true);
    doc.addEventListener('keydown', onDocKeyDown);

    updateHud();
    updateFullscreenUI();
    if (LOS.state.screen === 'game' && LOS.state.nodes.length) {
      newsLastTs = 0;
      newsRafId = global.requestAnimationFrame(newsStep);
    }

    LOS.onDestroy(function () {
      if (newsRafId) global.cancelAnimationFrame(newsRafId);
      newsRafId = null;
      doc.removeEventListener('pointerover', onDocPointerOver, true);
      doc.removeEventListener('pointermove', onDocPointerMove, true);
      doc.removeEventListener('pointerout', onDocPointerOut, true);
      doc.removeEventListener('keydown', onDocKeyDown);
      activeTipEl = null;
      closeModal();
    });
  }

  LOS.ui = {
    mount: mount,
    openModal: openModal,
    closeModal: closeModal
  };
})(window);
