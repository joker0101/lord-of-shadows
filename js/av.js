/*
 * av.js — конфликт с антивирусом провайдера (мини-игра, подэтап D).
 * Фаза 1: выбрать 2 из 4 векторов (+ «Эксплойт» после чтения /sys/av.log).
 * Фаза 2: 3 волны по ~3с. AV телеграфирует действие таймером; есть контр-кнопка.
 * Выбранные векторы дают авто-контр соответствующим действиям. Пропустил —
 * действие применяется (штраф/провал/детекция). «Отступить» anytime.
 * Успех → ISP-1 owned + открытие кольца. Мир авто-паузится на время модалки.
 */
(function (global) {
  'use strict';

  var LOS = global.LOS || {};
  global.LOS = LOS;
  var DATA = global.LOS_DATA;

  LOS.av = {
    open: false,
    phase: 0,            // 0 — выбор векторов, 1 — дуэль
    chosen: [],
    wave: 0,
    action: null,
    actionTimer: null,
    modal: null,
    bodyEl: null,
    pausedBefore: false,
    _cleanups: []
  };

  function vectorById(id) {
    var list = DATA.av.vectors;
    for (var i = 0; i < list.length; i += 1) {
      if (list[i].id === id) return list[i];
    }
    return null;
  }

  LOS.av.openModal = function (nodeId) {
    var doc = global.document;
    if (!LOS.av.modal) {
      var modal = doc.createElement('div');
      modal.className = 'modal av-modal';
      modal.innerHTML = [
        '<div class="modal__box av-box">',
        '  <div class="modal__head">',
        '    <span class="modal__title" id="av-title"></span>',
        '    <button type="button" class="modal__close" id="av-close">✕</button>',
        '  </div>',
        '  <div class="av-body" id="av-body"></div>',
        '</div>'
      ].join('');
      doc.body.appendChild(modal);
      LOS.av.modal = modal;
      LOS.av.bodyEl = modal.querySelector('#av-body');
      modal.querySelector('#av-close').addEventListener('click', function () { LOS.av.close(true); });
      LOS.av._cleanups.push(function () {
        if (modal.parentNode) modal.parentNode.removeChild(modal);
      });
    }
    LOS.av.phase = 0;
    LOS.av.chosen = [];
    LOS.av.wave = 0;
    LOS.av.open = true;
    LOS.state.avModalOpen = true;
    LOS.av.modal.classList.add('is-open');
    LOS.av.modal.querySelector('#av-title').textContent = DATA.av.title;

    // авто-пауза
    LOS.av.pausedBefore = LOS.state.paused;
    if (!LOS.state.paused) LOS.togglePause();

    renderChoose();
    LOS.bus.emit('av:open', nodeId);
  };

  function renderChoose() {
    var unlocked = LOS.state.avUnlockedExploit;
    var html = '<div class="av-hint">' + DATA.av.chooseHint + '</div>';
    html += '<div class="av-vectors">';
    DATA.av.vectors.forEach(function (v) {
      var isLocked = v.id === 'exploit' && !unlocked;
      var isChosen = LOS.av.chosen.indexOf(v.id) >= 0;
      html += '<button type="button" class="av-vector' + (isChosen ? ' is-chosen' : '') +
        (isLocked ? ' is-locked' : '') + '" data-vector="' + v.id + '"' + (isLocked ? ' disabled' : '') + '>' +
        '<span class="av-vector__name">' + v.name + '</span>' +
        '<span class="av-vector__meta">' + v.cost + ' CPU · шанс ' + Math.round(v.chance * 100) + '%' +
        (isLocked ? ' · ' + v.lockedHint : '') + '</span>' +
        '</button>';
    });
    html += '</div>';
    html += '<div class="av-actions">' +
      '<button type="button" class="btn" id="av-start"' + (LOS.av.chosen.length === 2 ? '' : ' disabled') + '>ВЫСТАВИТЬ ВЕКТОРА</button>' +
      '<button type="button" class="btn btn-ghost" id="av-retreat-choose">' + DATA.av.retreat.label + '</button>' +
      '</div>';
    LOS.av.bodyEl.innerHTML = html;

    LOS.av.bodyEl.querySelectorAll('[data-vector]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        var id = btn.getAttribute('data-vector');
        var idx = LOS.av.chosen.indexOf(id);
        if (idx >= 0) {
          LOS.av.chosen.splice(idx, 1);
        } else if (LOS.av.chosen.length < 2) {
          LOS.av.chosen.push(id);
        }
        if (LOS.audio && LOS.audio.sfx) LOS.audio.sfx('click', 0.2);
        renderChoose();
      });
    });
    var start = LOS.av.bodyEl.querySelector('#av-start');
    if (start) {
      start.addEventListener('click', function () {
        // цена векторов
        var cost = 0;
        LOS.av.chosen.forEach(function (id) { cost += vectorById(id).cost; });
        if (LOS.state.cpu < cost) {
          LOS.av.bodyEl.querySelector('.av-hint').textContent = 'Недостаточно CPU для выбранных векторов.';
          return;
        }
        LOS.state.cpu -= cost;
        LOS.bus.emit('state:change');
        LOS.av.phase = 1;
        startDuel();
      });
    }
    var retreat = LOS.av.bodyEl.querySelector('#av-retreat-choose');
    if (retreat) {
      retreat.addEventListener('click', function () { LOS.av.close(true); });
    }
  }

  function startDuel() {
    LOS.av.wave = 0;
    nextWave();
  }

  function nextWave() {
    if (LOS.av.wave >= DATA.av.waves) {
      // все волны пережли — успех
      LOS.av.succeed();
      return;
    }
    LOS.av.wave += 1;
    var actions = Object.keys(DATA.av.actions);
    var pick = actions[Math.floor(Math.random() * actions.length)];
    LOS.av.action = pick;
    renderWave();
    if (LOS.audio && LOS.audio.sfx) LOS.audio.sfx('avAlarm', 0.5);
    LOS.av.actionTimer = global.setTimeout(function () {
      // таймер истек — действие применяется
      applyAction(false);
    }, DATA.av.waveMs);
  }

  function renderWave() {
    var act = DATA.av.actions[LOS.av.action];
    var autoCounter = false;
    LOS.av.chosen.forEach(function (id) {
      var v = vectorById(id);
      if (v.counters.indexOf(LOS.av.action) >= 0) autoCounter = true;
    });
    var html = '<div class="av-wave">ВОЛНА ' + LOS.av.wave + ' / ' + DATA.av.waves + '</div>';
    html += '<div class="av-telegraph">AV: <span class="av-action">' + act.label + '</span></div>';
    html += '<div class="av-timer">⏳ ' + Math.round(DATA.av.waveMs / 1000) + ' с</div>';
    if (autoCounter) {
      html += '<div class="av-auto">▸ Авто-контр от выбранного вектора.</div>';
    }
    html += '<div class="av-actions">' +
      '<button type="button" class="btn" id="av-counter"' + (autoCounter ? ' disabled' : '') + '>' + act.counter + '</button>' +
      '<button type="button" class="btn btn-ghost" id="av-retreat">' + DATA.av.retreat.label + '</button>' +
      '</div>';
    LOS.av.bodyEl.innerHTML = html;

    var counter = LOS.av.bodyEl.querySelector('#av-counter');
    if (counter) {
      counter.addEventListener('click', function () {
        if (counter.disabled) return;
        applyAction(true);
      });
    }
    var retreat = LOS.av.bodyEl.querySelector('#av-retreat');
    if (retreat) {
      retreat.addEventListener('click', function () { LOS.av.close(true); });
    }
  }

  function applyAction(countered) {
    clearTimeout(LOS.av.actionTimer);
    LOS.av.actionTimer = null;
    var act = DATA.av.actions[LOS.av.action];
    if (countered) {
      LOS.addLog(LOS.util.escapeHtml(DATA.logMessages.avHit.replace('{action}', act.label)));
      if (LOS.audio && LOS.audio.sfx) LOS.audio.sfx('success', 0.3);
      LOS.av.action = null;
      nextWave();
      return;
    }
    LOS.addLog(LOS.util.escapeHtml(DATA.logMessages.avMiss.replace('{action}', act.label)));
    if (act.effect === 'penalty') {
      // код повреждён: шанс успеха −30% (модификатор на финал)
      LOS.av.penalty = true;
      LOS.av.action = null;
      nextWave();
    } else if (act.effect === 'failCd20') {
      LOS.avFail(0, 20);
      LOS.av.close(false);
    } else if (act.effect === 'failDet8Cd30') {
      LOS.avFail(DATA.balance.detection.avDelete, 30);
      LOS.av.close(false);
    }
  }

  LOS.av.succeed = function () {
    clearTimeout(LOS.av.actionTimer);
    LOS.av.actionTimer = null;
    LOS.av.open = false;
    // модификатор штрафа за повреждённость кода
    var success = true;
    if (LOS.av.penalty) {
      var chance = 0.6;
      success = Math.random() < chance;
    }
    if (success) {
      LOS.avSucceed();
      LOS.av.modal.classList.remove('is-open');
      LOS.av.modal.querySelector('#av-body').innerHTML =
        '<div class="av-result av-result--ok">✓ AV-GUARD повержен. ISP-1 захвачен. Кольцо раскрыто.</div>';
      if (LOS.audio && LOS.audio.sfx) LOS.audio.sfx('success', 0.8);
      global.setTimeout(function () { LOS.av.close(false); }, 1800);
    } else {
      LOS.avFail(0, 0);
      LOS.av.modal.classList.remove('is-open');
      LOS.av.modal.querySelector('#av-body').innerHTML =
        '<div class="av-result av-result--fail">✕ Код повреждён: финальный бросок провален.</div>';
      if (LOS.audio && LOS.audio.sfx) LOS.audio.sfx('fail', 0.8);
      global.setTimeout(function () { LOS.av.close(false); }, 1800);
    }
  };

  LOS.av.close = function (retreat) {
    clearTimeout(LOS.av.actionTimer);
    LOS.av.actionTimer = null;
    LOS.av.open = false;
    LOS.state.avModalOpen = false;
    if (LOS.av.modal) LOS.av.modal.classList.remove('is-open');
    // возобновление мира
    if (LOS.state.paused && !LOS.av.pausedBefore) LOS.togglePause();
    if (LOS.audio) LOS.audio.updateContext(LOS.gameContext());
    LOS.bus.emit('av:close');
    if (retreat && LOS.av.phase === 1) {
      LOS.avRetreat();
    } else if (retreat && LOS.av.phase === 0) {
      LOS.avRetreat();
    }
  };

  LOS.av.destroy = function () {
    clearTimeout(LOS.av.actionTimer);
    LOS.av._cleanups.forEach(function (fn) { try { fn(); } catch (e) { /* игнор */ } });
    LOS.av._cleanups = [];
    LOS.av.modal = null;
  };
})(window);
