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
      paidAt: 0, accrued: 0, stage: -1, lines: [], flash: '' },
    filter: { active: false, packets: [], gates: [], integrity: 100, maxIntegrity: 100, lines: [], flash: '', endsAt: 0, nextSpawnAt: 0, durationMs: 0 } // v1.1.14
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
        ? H.vectorCounter.replace('{action}', actionLabel(v.counters[0])).replace('{head}', String(DATA.av.filter.counterHead))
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
    startFilterWave(); // v1.1.14: вместо A/D-самопатча — фильтрация трафика
  }

  // --- v1.1.14: дуэль = фильтрация трафика (гейты 4 линий) --------------------
  function laneTrackEl(i) {
    return LOS.av.bodyEl && LOS.av.bodyEl.querySelector('#av-lane-track-' + i);
  }
  function logFilter(text) {
    var F = LOS.av.filter;
    F.lines.push(text);
    if (F.lines.length > 14) F.lines.shift();
    var con = LOS.av.bodyEl && LOS.av.bodyEl.querySelector('#av-filter-log');
    if (con) con.textContent = F.lines.join('\n') + '\n';
  }

  function renderWave() {
    var H = DATA.av.duel;
    var act = DATA.av.actions[LOS.av.action];
    var cfg = DATA.av.filter;
    var html = '<div class="av-wave">ВОЛНА ' + LOS.av.wave + ' / ' + DATA.av.waves + '</div>';
    html += '<div class="av-telegraph">AV-GUARD атакует: <span class="av-action">' + act.label + '</span></div>';
    html += '<div class="av-timer" id="av-clock">Фильтр: собираю трафик…</div>';
    html += '<div class="av-int-head"><span>ЦЕЛОСТНОСТЬ ФИЛЬТРА</span><b id="av-int-pct">—</b></div>';
    html += '<div class="av-int-track"><span id="av-int-fill"></span></div>';
    html += '<div class="av-filter" id="av-filter">';
    for (var i = 0; i < cfg.lanes; i++) {
      html += '<div class="av-lane"><div class="av-lane-track" id="av-lane-track-' + i + '"></div>' +
        '<button type="button" class="btn av-gate is-open" data-gate="' + i + '">ГЕЙТ ' + (i + 1) + ' · ОТКРЫТ</button></div>';
    }
    html += '</div>';
    html += '<div class="av-hint av-hint--small">Пакеты <b class="av-tag-worm">ЧЕРВЬ</b> — сквозь ОТКРЫТЫЙ гейт · пакеты <b class="av-tag-av">AV</b> — в ЗАКРЫТЫЙ · серый мусор — всё равно. Гейт: клик или клавиши 1–4.</div>';
    html += '<div class="av-hint av-hint--small av-filter-flash" id="av-filter-flash"></div>';
    html += '<pre class="av-patch-console" id="av-filter-log"></pre>';
    if (!LOS.state.avHintShown) {
      html += '<div class="av-novice" id="av-novice">' + H.noviceHint + '</div>';
    }
    html += '<div class="av-actions">' +
      '<button type="button" class="btn btn-ghost" id="av-retreat">' + DATA.av.retreat.label + '</button>' +
      '<span class="av-hint av-hint--small">' + H.retreat
        .replace('{d}', String(DATA.av.retreat.detection)).replace('{cd}', String(DATA.av.retreat.cooldown)) + '</span>' +
      '</div>';
    LOS.av.bodyEl.innerHTML = html;

    LOS.av.bodyEl.querySelectorAll('[data-gate]').forEach(function (btn) {
      btn.addEventListener('click', function () { LOS.avGateToggle(Number(btn.getAttribute('data-gate'))); });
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

  function drawFilter() {
    if (!LOS.av.bodyEl) return;
    var F = LOS.av.filter;
    var fill = LOS.av.bodyEl.querySelector('#av-int-fill');
    if (fill) fill.style.width = Math.max(0, Math.min(100, F.integrity / Math.max(1, F.maxIntegrity) * 100)) + '%';
    var pct = LOS.av.bodyEl.querySelector('#av-int-pct');
    if (pct) pct.textContent = Math.max(0, Math.round(F.integrity)) + '/' + F.maxIntegrity;
    var clock = LOS.av.bodyEl.querySelector('#av-clock');
    if (clock) {
      var left = F.active ? Math.max(0, (F.endsAt - now()) / 1000) : 0;
      clock.textContent = F.active ? ('Волна: ' + left.toFixed(1) + ' с — держите фильтр!') : (F.integrity > 0 ? 'Волна выдержана' : 'Фильтр пробит');
    }
    var flash = LOS.av.bodyEl.querySelector('#av-filter-flash');
    if (flash && flash.textContent !== F.flash) flash.textContent = F.flash;
    var btns = LOS.av.bodyEl.querySelectorAll('.av-gate');
    for (var i = 0; i < F.gates.length; i++) {
      var btn = btns[i];
      if (!btn) continue;
      btn.textContent = 'ГЕЙТ ' + (i + 1) + ' · ' + (F.gates[i] ? 'ОТКРЫТ' : 'ЗАКРЫТ');
      btn.classList.toggle('is-open', !!F.gates[i]);
      btn.classList.toggle('is-closed', !F.gates[i]);
    }
  }

  function startFilterWave() {
    var F = LOS.av.filter;
    var cfg = DATA.av.filter;
    var head = headStartFor(LOS.av.action);
    F.active = true;
    F.integrity = 100 + (head > 0 ? cfg.counterHead : 0);
    F.maxIntegrity = F.integrity;
    F.gates = [];
    for (var i = 0; i < cfg.lanes; i++) F.gates.push(true);
    F.packets = [];
    F.lines = [];
    F.flash = '';
    F.durationMs = (cfg.waveBaseSec + (LOS.av.wave - 1) * cfg.waveSecPerWave) * 1000 +
      Math.max(0, LOS.avPatchWindow() - DATA.av.duel.minWindowMs);
    F.endsAt = now() + F.durationMs;
    F.nextSpawnAt = now() + 450;
    LOS.state.patchLoad = 1;
    LOS.av.patch.active = true; // совместимость: patchLoadActive() в ядре
    logFilter('Фильтр поднят. Гейты открыты: пропускайте ЧЕРВЯ, режьте AV закрытием гейта линии.');
    if (head > 0) logFilter('Вектор-контрдействие сработало: +15 к стартовой целостности волны.');
    stopTimer();
    patchTimer = global.setInterval(function () { LOS.avFilterUpdate(now()); }, 50);
    drawFilter();
  }

  function spawnPacket(t) {
    var F = LOS.av.filter;
    var cfg = DATA.av.filter;
    var roll = Math.random();
    var type = roll < cfg.pWorm ? 'worm' : (roll < cfg.pWorm + cfg.pAv ? 'av' : 'junk');
    var lane = Math.floor(Math.random() * cfg.lanes);
    var el = null;
    var host = laneTrackEl(lane);
    if (host) {
      el = global.document.createElement('div');
      el.className = 'av-pkt av-pkt--' + type;
      el.textContent = type === 'worm' ? 'WORM' : type === 'av' ? 'AV' : '···';
      el.style.top = '0%';
      host.appendChild(el);
    }
    F.packets.push({ lane: lane, type: type, bornAt: t, el: el });
  }

  // Исход пакета у гейта: чистая функция (тестируется без DOM).
  LOS.avPacketOutcome = function (type, gateOpen) {
    var cfg = DATA.av.filter;
    if (type === 'av') return gateOpen
      ? { dmg: cfg.dmgAv, ok: false, text: 'Пакет AV прошёл сквозь открытый гейт! Целостность −' + cfg.dmgAv + '.' }
      : { dmg: 0, ok: true, text: 'Пакет AV упёрся в закрытый гейт.' };
    if (type === 'worm') return gateOpen
      ? { dmg: 0, ok: true, text: 'Пакет ЧЕРВЯ прошёл.' }
      : { dmg: cfg.dmgWorm, ok: false, text: 'Свой пакет ЧЕРВЯ упёрся в закрытый гейт! Целостность −' + cfg.dmgWorm + '.' };
    return { dmg: 0, ok: true, text: '' };
  };

  function packetArrive(p) {
    var F = LOS.av.filter;
    var out = LOS.avPacketOutcome(p.type, F.gates[p.lane]);
    if (out.dmg > 0) {
      F.integrity -= out.dmg;
      F.flash = out.text;
      logFilter(out.text);
      if (LOS.audio && LOS.audio.sfx) LOS.audio.sfx('fail', 0.45);
      spawnAvVfx('hit');
    } else if (out.text && p.type === 'av') {
      F.flash = out.text;
      if (LOS.audio && LOS.audio.sfx) LOS.audio.sfx('click', 0.25);
    }
    drawFilter();
  }

  LOS.avGateToggle = function (lane) {
    var F = LOS.av.filter;
    if (!F.active || lane < 0 || lane >= F.gates.length) return false;
    F.gates[lane] = !F.gates[lane];
    F.flash = '';
    if (LOS.audio && LOS.audio.sfx) LOS.audio.sfx('click', 0.3);
    drawFilter();
    return true;
  };

  LOS.avFilterUpdate = function (t) {
    var F = LOS.av.filter;
    if (!F.active) return;
    var cfg = DATA.av.filter;
    if (t >= F.nextSpawnAt) {
      spawnPacket(t);
      var interval = Math.max(300, cfg.spawnBaseMs - (LOS.av.wave - 1) * cfg.spawnWaveStepMs);
      F.nextSpawnAt = t + interval * (0.7 + Math.random() * 0.6);
    }
    var fallMs = Math.max(1500, cfg.fallBaseMs - (LOS.av.wave - 1) * cfg.fallWaveStepMs);
    for (var i = F.packets.length - 1; i >= 0; i--) {
      var p = F.packets[i];
      var pos = ((t - p.bornAt) / fallMs) * 100;
      if (pos >= 100) {
        F.packets.splice(i, 1);
        if (p.el && p.el.parentNode) p.el.parentNode.removeChild(p.el);
        packetArrive(p);
        if (F.integrity <= 0) { finishWave(false); return; }
      } else if (p.el) {
        p.el.style.top = pos + '%';
      }
    }
    if (t >= F.endsAt) { finishWave(true); return; }
    drawFilter();
  };

  function finishWave(ok) {
    var F = LOS.av.filter;
    if (!F.active) return;
    F.active = false;
    LOS.av.patch.active = false;
    stopTimer();
    LOS.state.patchLoad = 1; // нагрузка фильтра держится ещё 1 тик
    LOS.state.avHintShown = true;
    if (ok) {
      logFilter('Волна выдержана. Целостность: ' + Math.max(0, Math.round(F.integrity)) + '.');
      LOS.addLog('Фильтр удержал волну: атака «' + DATA.av.actions[LOS.av.action].label + '» отражена.');
      if (LOS.audio && LOS.audio.sfx) LOS.audio.sfx('success', 0.3);
      spawnAvVfx('counter');
      LOS.bus.emit('patch:end', { ok: true });
      drawFilter();
      applyAction(true);
      return;
    }
    logFilter('Фильтр пробит: целостность исчерпана.');
    LOS.addLog('Фильтр пробит: AV прошёл сквозь трафик.');
    if (LOS.audio && LOS.audio.sfx) LOS.audio.sfx('fail', 0.6);
    spawnAvVfx('hit');
    LOS.bus.emit('patch:end', { ok: false });
    drawFilter();
    applyAction(false);
  }
  LOS.avFilterFinish = finishWave;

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
    if (LOS.av.filter.active || LOS.av.patch.active) {
      LOS.av.filter.active = false;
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

  // v1.1.14: клавиши 1–4 — переключение гейтов линий во время волны.
  function onKey(e) {
    if (!LOS.av.filter.active) return;
    var k = e.key;
    if (k >= '1' && k <= '4') {
      if (e.preventDefault) e.preventDefault();
      LOS.avGateToggle(Number(k) - 1);
    }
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
