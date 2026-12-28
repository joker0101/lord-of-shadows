/*
 * av.js — дуэль с AV-GUARD за сервер провайдера.
 * Фаза 1: выбрать 2 вектора. Вектор даёт шанс финального броска и авто-помощь:
 *   против «своих» атак AV самопатч начинается с 50%.
 * Фаза 2: волны. Каждая атака AV открывает окно самопатча: игрок чередует
 *   A/D (или ←/→), заполняя патч до 100%, пока маркер AV-GUARD не дошёл до червя.
 *   100% — атака отражена; иначе — штраф волны, как раньше.
 * Патч стоит CPU (по секундам) и нагружает захваченные ПК (риск на 1 тик после).
 * Все подсказки, темпы и цены — в DATA.av (duel, patch).
 */
(function (global) {
  'use strict';

  var LOS = global.LOS || {};
  global.LOS = LOS;
  var DATA = global.LOS_DATA;
  var TICK_MS = 200;

  LOS.av = {
    open: false,
    phase: 0,            // 0 — выбор векторов, 1 — дуэль
    chosen: [],
    wave: 0,
    action: null,
    penalty: false,
    modal: null,
    bodyEl: null,
    targetNodeId: 'ISP-1',
    pausedBefore: false,
    _cleanups: [],
    patch: { active: false, progress: 0, hits: 0, head: 0, last: null, startedAt: 0, endAt: 0,
      paidAt: 0, accrued: 0, stage: -1, lines: [], flash: '' }
  };

  var patchTimer = null;

  function now() {
    return (global.performance && global.performance.now) ? global.performance.now() : Date.now();
  }

  function vectorById(id) {
    var list = DATA.av.vectors;
    for (var i = 0; i < list.length; i += 1) {
      if (list[i].id === id) return list[i];
    }
    return null;
  }

  function actionLabel(id) {
    return DATA.av.actions[id] ? DATA.av.actions[id].label : id;
  }

  // Окно ответа = подлёт маркера AV; модуль window добавляет время, минимум — из данных.
  LOS.avPatchWindow = function () {
    var d = DATA.av.duel;
    return Math.max(d.minWindowMs, d.markerSeconds * 1000 + LOS.moduleMods().counterWindow * 1000);
  };

  LOS.avVectorCost = function (v) {
    return Math.ceil(v.cost * LOS.moduleMods().avCostMult);
  };

  // Атаки и ответы видны на сцене; отключение анимаций не меняет механику.
  function targetName() {
    var n = LOS.state.nodes[LOS.av.targetNodeId || 'ISP-1'];
    return n ? n.name : (LOS.av.targetNodeId || 'ISP-1');
  }

  function spawnAvVfx(kind) {
    var scene = LOS.ui && LOS.ui.scene;
    var node = LOS.state.nodes[LOS.av.targetNodeId || 'ISP-1'] || LOS.state.nodes['ISP-1'];
    if (!scene || !node || LOS.settings.anims === false) return;
    if (kind === 'open') {
      scene.spawnWave(node.x, node.y, node.z, 180);
    } else if (kind === 'wave') {
      scene.spawnWave(node.x, node.y, node.z, 130);
      scene.spawnNoticePulse(node.x, node.y, node.z, 24);
    } else if (kind === 'counter') {
      scene.spawnDecodeShimmer(node.x, node.y, node.z, 30);
    } else {
      scene.spawnGlitch(node.x, node.y, node.z, 20);
    }
  }

  LOS.av.openModal = function (nodeId) {
    if (LOS.av.open) return;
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
    LOS.av.targetNodeId = (nodeId && LOS.state.nodes[nodeId]) ? nodeId : 'ISP-1';
    LOS.av.phase = 0;
    LOS.av.chosen = [];
    LOS.av.wave = 0;
    LOS.av.penalty = false;
    LOS.av.open = true;
    LOS.state.avModalOpen = true;
    LOS.av.modal.classList.add('is-open');
    LOS.av.modal.querySelector('#av-title').textContent = DATA.av.title;

    // авто-пауза
    LOS.av.pausedBefore = LOS.state.paused;
    if (!LOS.state.paused) LOS.togglePause();

    renderChoose();
    spawnAvVfx('open');
  };

  // --- фаза 1: выбор векторов -----------------------------------------------------
  function renderChoose() {
    var H = DATA.av.duel;
    var unlocked = LOS.state.avUnlockedExploit || LOS.state.avVectors.indexOf('exploit') >= 0;
    var html = '<div class="av-hint">Цель: ' + targetName() + '</div>';
    html += '<div class="av-hint">' + DATA.av.chooseHint + '</div>';
    html += '<div class="av-vectors">';
    DATA.av.vectors.forEach(function (v) {
      var isLocked = v.id === 'exploit' && !unlocked;
      var isChosen = LOS.av.chosen.indexOf(v.id) >= 0;
      var counters = v.counters.length
        ? H.vectorCounter.replace('{action}', actionLabel(v.counters[0])).replace('{head}', String(DATA.av.patch.autoStart))
        : H.vectorNoCounter;
      html += '<button type="button" class="av-vector' + (isChosen ? ' is-chosen' : '') +
        (isLocked ? ' is-locked' : '') + '" data-vector="' + v.id + '"' + (isLocked ? ' disabled' : '') + '>' +
        '<span class="av-vector__name">' + v.name + (isChosen ? ' · выбран' : '') + '</span>' +
        '<span class="av-vector__meta">' + H.vectorCost.replace('{cost}', String(LOS.avVectorCost(v))) +
        ' · шанс финального броска ' + Math.round(v.chance * 100) + '% · ' + counters +
        (isLocked ? ' · ' + v.lockedHint : '') + '</span>' +
        '</button>';
    });
    html += '</div>';
    html += '<div class="av-actions">' +
      '<button type="button" class="btn" id="av-start"' + (LOS.av.chosen.length === 2 ? '' : ' disabled') + '>ВЫСТАВИТЬ ВЕКТОРА</button>' +
      '<button type="button" class="btn btn-ghost" id="av-retreat-choose">' + DATA.av.retreat.label + '</button>' +
      '</div>';
    html += '<div class="av-hint av-hint--small" id="av-start-hint">' + H.start.replace('{waves}', String(DATA.av.waves)) + '</div>';
    html += '<div class="av-hint av-hint--small">' + H.retreat
      .replace('{d}', String(DATA.av.retreat.detection)).replace('{cd}', String(DATA.av.retreat.cooldown)) + '</div>';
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
        var cost = 0;
        LOS.av.chosen.forEach(function (id) { cost += LOS.avVectorCost(vectorById(id)); });
        if (LOS.state.cpu < cost) {
          LOS.av.bodyEl.querySelector('#av-start-hint').textContent = 'Недостаточно CPU для выбранных векторов.';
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

  // --- фаза 2: волны и самопатч ---------------------------------------------------
  function startDuel() {
    LOS.av.wave = 0;
    nextWave();
  }

  function headStartFor(actionId) {
    var head = 0;
    LOS.av.chosen.forEach(function (id) {
      var v = vectorById(id);
      if (v && v.counters.indexOf(actionId) >= 0) head = DATA.av.patch.autoStart;
    });
    return head;
  }

  function nextWave() {
    if (LOS.av.wave >= DATA.av.waves) {
      // все волны пережили — успех
      LOS.av.succeed();
      return;
    }
    LOS.av.wave += 1;
    var actions = Object.keys(DATA.av.actions);
    LOS.av.action = actions[Math.floor(Math.random() * actions.length)];
    renderWave();
    if (LOS.audio && LOS.audio.sfx) LOS.audio.sfx('avAlarm', 0.5);
    LOS.avPatchStart(headStartFor(LOS.av.action));
  }

  function renderWave() {
    var H = DATA.av.duel;
    var act = DATA.av.actions[LOS.av.action];
    var seconds = (LOS.avPatchWindow() / 1000).toFixed(1);
    var html = '<div class="av-wave">ВОЛНА ' + LOS.av.wave + ' / ' + DATA.av.waves + '</div>';
    html += '<div class="av-telegraph">AV-GUARD атакует: <span class="av-action">' + act.label + '</span></div>';
    html += '<div class="av-timer" id="av-clock">Окно ответа: ' + seconds + ' с</div>';
    html += '<div class="av-stage" id="av-stage">' +
      '<span class="av-marker av-marker--av" id="av-marker-av"><i></i><b>AV-GUARD</b></span>' +
      '<span class="av-marker av-marker--worm" id="av-marker-worm"><i></i><b>ЧЕРВЬ</b></span>' +
      '</div>';
    html += '<div class="av-patch">' +
      '<div class="av-patch-head"><span>САМОПАТЧ</span><b id="av-patch-pct">0%</b></div>' +
      '<div class="av-patch-track"><span id="av-patch-fill"></span></div>' +
      '<div class="av-patch-buttons">' +
      '<button type="button" class="btn av-patch-btn" data-patch="left" title="' + H.patchLeft + '">A</button>' +
      '<button type="button" class="btn av-patch-btn" data-patch="right" title="' + H.patchRight + '">D</button>' +
      '</div>' +
      '<div class="av-hint av-hint--small">' + H.patchLeft + ' · ' + H.patchRight + '</div>' +
      '<div class="av-hint av-hint--small av-patch-flash" id="av-patch-flash"></div>' +
      '</div>';
    html += '<pre class="av-patch-console" id="av-patch-console"></pre>';
    if (!LOS.state.avHintShown) {
      html += '<div class="av-novice" id="av-novice">' + H.noviceHint.replace('{cpu}', String(DATA.av.patch.cpuPerSec)) + '</div>';
    }
    html += '<div class="av-actions">' +
      '<button type="button" class="btn btn-ghost" id="av-retreat">' + DATA.av.retreat.label + '</button>' +
      '<span class="av-hint av-hint--small">' + H.retreat
        .replace('{d}', String(DATA.av.retreat.detection)).replace('{cd}', String(DATA.av.retreat.cooldown)) + '</span>' +
      '</div>';
    LOS.av.bodyEl.innerHTML = html;

    LOS.av.bodyEl.querySelectorAll('[data-patch]').forEach(function (btn) {
      btn.addEventListener('click', function () { LOS.avPatchPress(btn.getAttribute('data-patch')); });
    });
    var retreat = LOS.av.bodyEl.querySelector('#av-retreat');
    if (retreat) {
      retreat.addEventListener('click', function () { LOS.av.close(true); });
    }
  }

  function stopTimer() {
    if (patchTimer) {
      global.clearInterval(patchTimer);
      patchTimer = null;
    }
  }

  function pushLine(text) {
    var P = LOS.av.patch;
    P.lines.push(text);
    var con = LOS.av.bodyEl && LOS.av.bodyEl.querySelector('#av-patch-console');
    if (con) con.textContent = P.lines.join('\n') + '\n';
  }

  function advanceStages() {
    var P = LOS.av.patch;
    var lines = DATA.av.patch.lines;
    for (var i = P.stage + 1; i < lines.length; i += 1) {
      if (lines[i].at > P.progress) break;
      pushLine(lines[i].text);
      P.stage = i;
    }
  }

  function drawPatch() {
    if (!LOS.av.bodyEl) return;
    var P = LOS.av.patch;
    var t = P.active ? Math.min(1, (now() - P.startedAt) / Math.max(1, P.endAt - P.startedAt)) : (P.progress >= 100 ? 0 : 1);
    var marker = LOS.av.bodyEl.querySelector('#av-marker-av');
    if (marker) marker.style.left = 'calc(8px + (100% - 46px) * ' + t.toFixed(3) + ')';
    var fill = LOS.av.bodyEl.querySelector('#av-patch-fill');
    if (fill) fill.style.width = P.progress.toFixed(1) + '%';
    var pct = LOS.av.bodyEl.querySelector('#av-patch-pct');
    if (pct) pct.textContent = Math.round(P.progress) + '%';
    var clock = LOS.av.bodyEl.querySelector('#av-clock');
    if (clock) {
      var left = P.active ? Math.max(0, (P.endAt - now()) / 1000) : 0;
      clock.textContent = P.active ? ('Окно ответа: ' + left.toFixed(1) + ' с') : (P.progress >= 100 ? 'Атака отражена' : 'Окно закрыто');
    }
    var flash = LOS.av.bodyEl.querySelector('#av-patch-flash');
    if (flash && flash.textContent !== P.flash) flash.textContent = P.flash;
  }

  // Открывает фазу самопатча (head — стартовый процент от авто-помощи вектора).
  LOS.avPatchStart = function (head) {
    var P = LOS.av.patch;
    var t = now();
    P.active = true;
    P.progress = head;
    P.hits = 0;
    P.head = head;
    P.last = null;
    P.startedAt = t;
    P.endAt = t + LOS.avPatchWindow();
    P.paidAt = t;
    P.accrued = 0;
    P.stage = -1;
    P.lines = [];
    P.flash = '';
    LOS.state.patchLoad = 1;
    if (head > 0) {
      var helper = '';
      LOS.av.chosen.forEach(function (id) {
        var v = vectorById(id);
        if (v && v.counters.indexOf(LOS.av.action) >= 0) helper = v.name;
      });
      pushLine('Вектор «' + helper + '» уже отбил часть атаки: патч начат с ' + head + '%.');
    }
    advanceStages();
    LOS.bus.emit('patch:start');
    drawPatch();
    stopTimer();
    patchTimer = global.setInterval(function () { LOS.avPatchUpdate(now()); }, TICK_MS);
  }

  // Одно нажатие: засчитывается только чередование (A, D, A, D…).
  LOS.avPatchPress = function (side) {
    var P = LOS.av.patch;
    if (!P.active || (side !== 'left' && side !== 'right')) return false;
    if (P.last === side) {
      P.flash = 'Чередуй! Повтор «' + (side === 'left' ? 'A' : 'D') + '» не считается.';
      drawPatch();
      return false;
    }
    P.last = side;
    P.flash = '';
    P.hits += 1;
    P.progress = Math.min(100, P.head + 100 * P.hits / DATA.av.patch.presses);
    advanceStages();
    if (P.progress >= 100) {
      finishPatch(true);
      return true;
    }
    drawPatch();
    return true;
  };

  // Списывает CPU за прошедшее время и следит за окном.
  LOS.avPatchUpdate = function (t) {
    var P = LOS.av.patch;
    if (!P.active) return;
    var elapsed = Math.max(0, (t - P.paidAt) / 1000);
    P.paidAt = t;
    P.accrued += elapsed * DATA.av.patch.cpuPerSec;
    var paid = false;
    while (P.accrued >= 1) {
      if (LOS.state.cpu < 1) {
        finishPatch(false, 'cpu');
        return;
      }
      LOS.state.cpu -= 1;
      P.accrued -= 1;
      paid = true;
    }
    if (paid) LOS.bus.emit('state:change');
    if (t >= P.endAt) {
      finishPatch(false, 'timeout');
      return;
    }
    drawPatch();
  };

  function finishPatch(ok, reason) {
    var P = LOS.av.patch;
    if (!P.active) return;
    P.active = false;
    stopTimer();
    LOS.state.patchLoad = 1; // повышенная нагрузка держится ещё 1 тик
    LOS.state.avHintShown = true;
    var act = DATA.av.actions[LOS.av.action];
    if (ok) {
      P.progress = 100;
      var finalLine = DATA.av.patch.lines[DATA.av.patch.lines.length - 1].text;
      if (P.lines.indexOf(finalLine) < 0) pushLine(finalLine);
      LOS.addLog('Самопатч готов: атака «' + act.label + '» отражена.');
      if (LOS.audio && LOS.audio.sfx) LOS.audio.sfx('success', 0.3);
      spawnAvVfx('counter');
      LOS.bus.emit('patch:end', { ok: true });
      drawPatch();
      applyAction(true);
      return;
    }
    var text = reason === 'cpu' ? DATA.av.patch.failCpu : DATA.av.patch.failTimeout;
    pushLine(text);
    LOS.addLog(text);
    if (LOS.audio && LOS.audio.sfx) LOS.audio.sfx('fail', 0.6);
    spawnAvVfx('hit');
    LOS.bus.emit('patch:end', { ok: false });
    drawPatch();
    applyAction(false);
  }

  LOS.avPatchFinish = finishPatch;

  function applyAction(countered) {
    var act = DATA.av.actions[LOS.av.action];
    if (countered) {
      LOS.addLog(LOS.util.escapeHtml(DATA.logMessages.avHit.replace('{action}', act.label)));
      LOS.av.action = null;
      nextWave();
      return;
    }
    LOS.addLog(LOS.util.escapeHtml(DATA.logMessages.avMiss.replace('{action}', act.label)));
    if (act.effect === 'penalty') {
      // код повреждён: финальный бросок ограничен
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

  // Шанс финального броска: средний шанс векторов, штраф за повреждение, бонус модуля.
  LOS.avSuccessChance = function () {
    if (!LOS.av.chosen.length) return 1; // прямой вызов ядра остаётся детерминированным
    var total = 0;
    LOS.av.chosen.forEach(function (id) {
      var vector = vectorById(id);
      if (vector) total += vector.chance;
    });
    var chance = total / LOS.av.chosen.length;
    if (LOS.av.penalty) chance = Math.min(chance, 0.6);
    chance += LOS.avVectorChanceBonus();
    return Math.max(0.05, Math.min(0.95, chance));
  };

  LOS.av.succeed = function () {
    LOS.av.open = false;
    // Шанс выбранных векторов реально участвует в финальном броске.
    var success = Math.random() < LOS.avSuccessChance();
    if (success) {
      var targetId = LOS.av.targetNodeId || 'ISP-1';
      LOS.avSucceed(targetId);
      LOS.bus.emit('av:win', { nodeId: targetId });
      var ringSuffix = targetId === 'ISP-1' ? ' Кольцо раскрыто.' : '';
      LOS.av.bodyEl.innerHTML =
        '<div class="av-result av-result--ok">✓ AV-GUARD повержен. ' + targetName() + ' захвачен.' + ringSuffix + '</div>';
      if (LOS.audio && LOS.audio.sfx) LOS.audio.sfx('success', 0.8);
      global.setTimeout(function () {
        LOS.av.close(false);
        // захваченный провайдер сразу открывается панелью машины (v1.1.8)
        if (LOS.ui && LOS.ui.openMachinePanel && LOS.state.screen === 'game') LOS.ui.openMachinePanel(targetId);
      }, 1800);
    } else {
      LOS.avFail(0, 0);
      LOS.av.bodyEl.innerHTML =
        '<div class="av-result av-result--fail">✕ Код повреждён: финальный бросок провален.</div>';
      if (LOS.audio && LOS.audio.sfx) LOS.audio.sfx('fail', 0.8);
      global.setTimeout(function () { LOS.av.close(false); }, 1800);
    }
  };

  LOS.av.close = function (retreat) {
    // ✕ во время показа результата — не отступление
    var inDuel = LOS.av.open;
    if (LOS.av.patch.active) {
      LOS.av.patch.active = false;
      stopTimer();
      LOS.state.patchLoad = 1;
      LOS.bus.emit('patch:end', { ok: true, aborted: true });
    }
    LOS.av.open = false;
    LOS.state.avModalOpen = false;
    if (LOS.av.modal) LOS.av.modal.classList.remove('is-open');
    // возобновление мира
    if (LOS.state.paused && !LOS.av.pausedBefore) LOS.togglePause();
    LOS.bus.emit('av:close');
    if (retreat && inDuel) LOS.avRetreat();
  };

  // Клавиши A/D и ←/→ — только во время самопатча.
  function onKey(e) {
    if (!LOS.av.patch.active) return;
    var k = e.key;
    var side = null;
    if (k === 'a' || k === 'A' || k === 'ф' || k === 'Ф' || k === 'ArrowLeft') side = 'left';
    else if (k === 'd' || k === 'D' || k === 'в' || k === 'В' || k === 'ArrowRight') side = 'right';
    if (!side) return;
    if (e.preventDefault) e.preventDefault();
    LOS.avPatchPress(side);
  }
  global.addEventListener('keydown', onKey);

  LOS.av.destroy = function () {
    stopTimer();
    global.removeEventListener('keydown', onKey);
    LOS.av._cleanups.forEach(function (fn) { try { fn(); } catch (e) { /* игнор */ } });
    LOS.av._cleanups = [];
    LOS.av.modal = null;
  };
})(window);
