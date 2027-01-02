/*
 * terminal.js — терминал узла: файлы как код (Этап 2 «Глубина опоры»).
 * Клик по захваченному узлу → панель «МАШИНА» (ui.js); терминал открывается
 * из машинной панели. Личные файлы владельца узла (DATA.terminal.personas) + служебные.
 * Кнопка «Украсть» (разово): data +=1–3, лог.
 * Подсказки по одному типу на узел в данных: av.log → defense + эксплойт,
 * passwd.txt → мгновенный захват соседнего home, net_map.cfg → мощность ISP.
 * Изображения: без модуля decode — hex+замок; с mod_decode_01 и data≥3 —
 * процедурная пиксель-картинка 32×24 по seed + лор-строка.
 */
(function (global) {
  'use strict';

  var LOS = global.LOS || {};
  global.LOS = LOS;
  var DATA = global.LOS_DATA;

  var HEX_GLYPHS = 'ØØÑÇÎÅÉÙÝÞßÀÁÂÃÄÅÆÇÈÉÊËÌÍÎÏÐÑÒÓÔÕÖ×ØÙÚÛÜÝÞß'.split('');

  LOS.terminal = {
    openNodeId: null,
    modal: null,
    treeEl: null,
    paneEl: null,
    _cleanups: []
  };

  function hexDump(seed, bytes) {
    var out = [];
    var s = seed * 2654435761 % 2147483647;
    if (s <= 0) s += 2147483646;
    function rnd() { s = (s * 16807) % 2147483647; return (s - 1) / 2147483646; }
    var total = bytes || 160;
    for (var off = 0; off < total; off += 16) {
      var row = [];
      for (var i = 0; i < 16; i += 1) {
        row.push(off + i < total ? (Math.floor(rnd() * 256)).toString(16).padStart(2, '0') : '  ');
      }
      var ascii = '';
      for (var j = 0; j < 16; j += 1) {
        if (off + j >= total) break;
        var b = Math.floor(rnd() * 256);
        ascii += (b >= 32 && b < 127) ? String.fromCharCode(b) : HEX_GLYPHS[Math.floor(rnd() * HEX_GLYPHS.length)];
      }
      out.push(row.join(' ') + '  | ' + ascii);
    }
    return out.join('\n');
  }

  // процедурная пиксель-картинка в SVG (без растров)
  LOS.terminal.renderPixelImage = function (entry) {
    var vision = !!(LOS.canVision && LOS.canVision()); // v1.3.0: машинное зрение = настоящее изображение
    var img = LOS.proceduralPixelArt(entry.seed, vision ? 64 : 32, vision ? 48 : 24);
    var w = img[0].length, h = img.length;
    var rects = [];
    for (var y = 0; y < h; y += 1) {
      for (var x = 0; x < w; x += 1) {
        rects.push('<rect x="' + (x * 8) + '" y="' + (y * 8) + '" width="8" height="8" fill="' + img[y][x] + '"/>');
      }
    }
    return [
      '<svg class="term-pixel-art' + (vision ? ' term-vision-art' : '') + '" viewBox="0 0 ' + (w * 8) + ' ' + (h * 8) + '" xmlns="http://www.w3.org/2000/svg">',
      rects.join(''),
      '</svg>',
      '<div class="term-note">▸ ' + LOS.util.escapeHtml(vision ? ('Машинное зрение: распознано — ' + (entry.note || entry.name) + (entry.content && entry.content.length ? ' · текст скана: «' + entry.content.join(' ').slice(0, 90) + '»' : '')) : ('Декодан: ' + (entry.note || 'скрытое изображение'))) + '</div>'
    ].join('');
  };

  LOS.terminal.renderFileContent = function (entry) {
    if (entry.type === 'text' || entry.type === 'avlog' || entry.type === 'passwd' || entry.type === 'netmap') {
      return entry.content.join('\n');
    }
    if (entry.type === 'program' || entry.type === 'archive') {
      return [(entry.type === 'program' ? 'ПРОГРАММА: ' : 'АРХИВ: ') + entry.name,
        '----------------------------------------'].concat(entry.content).join('\n');
    }
    if (entry.type === 'image') {
      if (LOS.canDecode()) {
        return null; // special: рендерится как SVG через renderPixelImage
      }
      return [
        '[' + (entry.note || 'image') + '] ' + (entry.name || 'IMAGE').toUpperCase() + ' — HEX DUMP',
        '----------------------------------------',
        hexDump(entry.seed, 160),
        '',
        '✕ ЗАКРЫТО: декодировать изображение нельзя.',
        DATA.ui.terminal.decodeMissing
      ].join('\n');
    }
    return '(неизвестный тип файла)';
  };

  LOS.terminal.open = function (nodeId) {
    var doc = global.document;
    // OFFLINE/LOST-машина: терминал не открывается (до возвращения в сеть)
    var guardNode = LOS.state.nodes[nodeId];
    if (guardNode && (guardNode.offline || guardNode.lost)) {
      if (LOS.addLog) LOS.addLog(guardNode.lost
        ? 'Узел потерян: терминал недоступен.'
        : 'Машина отключена: терминал недоступен.');
      return;
    }
    // v1.2.0: терминал открывается ВСЕГДА на живом owned-узле (диспетчер — кнопкой в панели
    // машины и чипом атаки; раньше редирект в диспетчер блокировал вход в ПК под отчётом)
    if (!LOS.terminal.modal) {
      var modal = doc.createElement('div');
      modal.className = 'modal terminal-modal';
      modal.innerHTML = [
        '<div class="modal__box">',
        '  <div class="modal__head">',
        '    <span class="modal__title" id="term-title">' + DATA.ui.terminal.title + '</span>',
        '    <button type="button" class="modal__close" id="term-close">✕</button>',
        '  </div>',
        '  <div class="terminal-body">',
        '    <div class="terminal-tree" id="term-tree"></div>',
        '    <div class="bank-panel" id="term-bank"></div>',
        '    <div class="terminal-pane" id="term-pane"></div>',
        '  </div>',
        '</div>'
      ].join('');
      doc.body.appendChild(modal);
      LOS.terminal.modal = modal;
      LOS.terminal.treeEl = modal.querySelector('#term-tree');
      LOS.terminal.paneEl = modal.querySelector('#term-pane');
      LOS.terminal.bankEl = modal.querySelector('#term-bank');
      LOS.terminal.bankEl.addEventListener('click', function (e) {
        var t = e.target;
        if (!t || !t.getAttribute) return;
        var pickId = t.getAttribute('data-bank-pick');
        if (pickId) { openBankGame(pickId); return; }
        var pinId = t.getAttribute('data-pin-go');
        if (pinId) {
          var pinInp = LOS.terminal.bankEl.querySelector('[data-pin-in="' + pinId + '"]');
          var pinRes = LOS.cardPinTry(pinId, pinInp ? pinInp.value : '');
          if (pinRes.ok && LOS.audio) LOS.audio.sfx('success', 0.5);
          renderBankSection();
          return;
        }
        var sendId = t.getAttribute('data-bank-send');
        if (sendId) {
          var input = LOS.terminal.bankEl.querySelector('[data-bank-sum="' + sendId + '"]');
          var sum = input ? Number(input.value) : 0;
          if (LOS.bankTransfer(sendId, sum) > 0 && LOS.audio) LOS.audio.sfx('success', 0.5);
          renderBankSection();
        }
      });

      var close = function () { LOS.terminal.close(); };
      modal.querySelector('#term-close').addEventListener('click', close);
      LOS.terminal._cleanups.push(function () {
        if (modal.parentNode) modal.parentNode.removeChild(modal);
      });

      LOS.terminal.treeEl.addEventListener('click', function (e) {
        var target = e.target;
        if (!target || !target.getAttribute) return;
        if (target.getAttribute('id') === 'term-tasklist') { renderTaskList(); return; } // v1.1.12
        var path = target.getAttribute('data-path');
        if (!path) return;
        var entry = DATA.terminal.files[path];
        // чужие личные файлы с этого узла недоступны
        if (!entry || (entry.owner && entry.owner !== LOS.terminal.openNodeId)) return;
        if (LOS.audio && LOS.audio.sfx) LOS.audio.sfx('click', 0.2);
        if (entry.websearch || entry.icq || entry.type === 'program') {
          if (!LOS.launchProgram || !LOS.launchProgram(path, LOS.terminal.openNodeId)) {
            LOS.terminal.paneEl.innerHTML = '<pre class="term-content">' + LOS.util.escapeHtml(entry.name + '\n----------------------------------------\n') + 'Программу не запустить: нужен модуль «Запуск программ» (Эволюция → Манипуляция).\n' + LOS.util.escapeHtml((entry.content || []).join('\n')) + '</pre>';
          }
          return;
        }
        renderEntry(entry, path);
      });
    }
    var node = LOS.state.nodes[nodeId];
    LOS.terminal.openNodeId = nodeId;
    renderTree(nodeId);
    LOS.terminal._bankFeed = [];
    LOS.terminal._bankAcc = null;
    renderBankSection();
    LOS.terminal.paneEl.innerHTML = ''; // не оставлять файл предыдущего узла
    LOS.terminal.modal.querySelector('#term-title').textContent =
      DATA.ui.terminal.title + ' · ' + (node ? node.name : '');
    if (LOS.audio && !LOS.terminal.modal.classList.contains('is-open')) LOS.audio.connect('terminal');
    LOS.terminal.modal.classList.add('is-open');
    LOS.bus.emit('ui:context');
    LOS.bus.emit('terminal:open', nodeId);
  };

  // Пути файлов, видимых на узле: личные файлы владельца + общие служебные.
  LOS.terminal.filesFor = function (nodeId) {
    return Object.keys(DATA.terminal.files).filter(function (path) {
      var owner = DATA.terminal.files[path].owner;
      return !owner || owner === nodeId;
    });
  };

  function renderTree(nodeId) {
    var persona = DATA.terminal.personas[nodeId];
    var esc = LOS.util.escapeHtml;
    function row(path, label) {
      var file = DATA.terminal.files[path];
      var mark = file.websearch ? ' [WWW]' : file.icq ? ' [ICQ]' : file.type === 'program' ? ' [программа]' : '';
      return '<div class="term-file' + (file.valuable ? ' is-valuable' : '') + '" data-path="' + esc(path) + '">' +
        esc(label) + esc(mark) + '</div>';
    }
    var paths = LOS.terminal.filesFor(nodeId);
    var html = '';
    var rBanner = LOS.ransomBannerText ? LOS.ransomBannerText(nodeId) : '';
    if (rBanner) html += '<div class="term-banner">' + esc(rBanner) + '</div>'; // v1.1.11: баннер выкупа у владельца
    if (persona) {
      html += '<div class="term-head">' + esc(persona.owner) + '</div>';
      html += '<div class="term-owner">' + esc(persona.bio) + '<br>★ — ценный файл</div>';
      html += '<div class="term-dir">личное/</div>';
      paths.forEach(function (path) {
        var file = DATA.terminal.files[path];
        if (file.owner) html += row(path, file.name);
      });
    }
    html += '<div class="term-dir">служебное/</div>';
    paths.forEach(function (path) {
      if (!DATA.terminal.files[path].owner) html += row(path, path);
    });
    html += '<button type="button" class="btn term-tasklist" id="term-tasklist">Список задач</button>'; // v1.1.12
    LOS.terminal.treeEl.innerHTML = html;
  }

  // «Список задач»: правдоподобные процессы узла (v1.1.12, этап 6 п.6)
  function renderTaskList() {
    var nodeId = LOS.terminal.openNodeId;
    var node = LOS.state.nodes[nodeId];
    var lines = ['ЗАДАЧИ · ' + nodeId + (node ? ' · базы AV v' + (node.avDbVersion || 1) : ''), '------------------------------'];
    (DATA.balance.avUpdate.processes || []).forEach(function (p, i) {
      lines.push(String(i + 1).padStart(2, ' ') + '. ' + p);
    });
    lines.push('');
    lines.push('Чужое сюда не вписывается. Мимикрия под один из этих процессов —');
    lines.push('инструмент «Призрачный процесс» в диспетчере (av.log усиливает её).');
    LOS.terminal.paneEl.innerHTML = '<pre class="term-content term-hex">' + LOS.util.escapeHtml(lines.join('\n')) + '</pre>';
    if (LOS.audio) LOS.audio.sfx('click', 0.3);
  }

  function renderEntry(entry, path) {
    var bannerText = LOS.ransomBannerText ? LOS.ransomBannerText(LOS.terminal.openNodeId) : '';
    var bannerHtml = bannerText ? '<div class="term-banner-pane">' + LOS.util.escapeHtml(bannerText) + '</div>' : ''; // v1.2.0 п.4: баннер прямо под информацией о файле
    if (LOS.ransomLocked && LOS.ransomLocked(path)) {
      LOS.terminal.paneEl.innerHTML = '<pre class="term-content term-hex">' +
        LOS.util.escapeHtml(entry.name + '\n----------------------------------------\nФАЙЛ ЗАШИФРОВАН\nВладелец должен заплатить выкуп (баннер ниже).') + '</pre>' + bannerHtml;
      return;
    }
    if (entry.type === 'camera') { // v1.3.0: видеокамера — фид только с машинным зрением
      if (LOS.canVision && LOS.canVision()) {
        LOS.terminal.paneEl.innerHTML = '<div class="term-camera"><div class="term-camera__feed"></div><div class="term-camera__meta">● REC · ' + LOS.util.escapeHtml(entry.name) + ' · LIVE</div></div>' +
          '<pre class="term-content">' + LOS.util.escapeHtml(entry.name + '\n----------------------------------------\n' + (entry.content || []).join('\n') + '\nМашинное зрение: человек в кадре опознан, маршрут записан.') + '</pre>' + bannerHtml;
      } else {
        LOS.terminal.paneEl.innerHTML = '<pre class="term-content term-hex">' + LOS.util.escapeHtml(entry.name + '\n----------------------------------------\nВИДЕОПОТОК: только шум и помехи.\nНужна «Машинное зрение · уровень 1» (Эволюция → Манипуляция, с 1999 года — видеокарты).') + '</pre>';
      }
      addStealButton(path);
      return;
    }
    // декодер: старые картинки рисуются, личные фото раскрываются только текстом
    if (entry.type === 'image' && LOS.canDecode() && !entry.pixel) {
      LOS.terminal.paneEl.innerHTML = '<pre class="term-content">' +
        LOS.util.escapeHtml(entry.name + '\n----------------------------------------\n' + entry.content.join('\n')) + '</pre>';
      if (LOS.audio) LOS.audio.sfx('decode', 0.5);
      addStealButton(path);
      return;
    }
    if (entry.type === 'image' && LOS.canDecode()) {
      LOS.terminal.paneEl.innerHTML = LOS.terminal.renderPixelImage(entry);
      if (LOS.audio) LOS.audio.sfx('decode', 0.5);
      if (LOS.ui.scene && LOS.settings.anims !== false) {
        var n = LOS.state.nodes[LOS.terminal.openNodeId];
        if (n) LOS.ui.scene.spawnDecodeShimmer(n.x, n.y, n.z, 26);
      }
      addStealButton(path);
      return;
    }
    // текст / avlog / hex
    var content = LOS.terminal.renderFileContent(entry);
    LOS.terminal.paneEl.innerHTML = '<pre class="term-content term-hex">' +
      LOS.util.escapeHtml(content) + '</pre>' + bannerHtml;
    // av.log → эксплойт + подсказка
    if (entry.type === 'avlog') {
      LOS.terminal.paneEl.innerHTML += '<div class="term-note">▸ Разведданные получены: AV-GUARD 2.1.</div>';
      if (LOS.avReconText) LOS.terminal.paneEl.innerHTML += '<pre class="term-content term-hex">' + LOS.util.escapeHtml(LOS.avReconText(LOS.terminal.openNodeId)) + '</pre>'; // v1.1.12: версия/процессы/watchdog
      if (LOS.markAvRecon) LOS.markAvRecon(LOS.terminal.openNodeId);
      var node = LOS.state.nodes[LOS.terminal.openNodeId];
      LOS.applyFileHint(entry, LOS.terminal.openNodeId);
    }
    // обычные файлы — подсказка по hint
    if (entry.hint && entry.type !== 'avlog') {
      LOS.applyFileHint(entry, LOS.terminal.openNodeId);
    }
    addStealButton(path);
  }

  function addStealButton(path) {
    var pane = LOS.terminal.paneEl;
    if (!pane) return;
    var existing = pane.querySelector('#term-steal');
    if (existing) return;
    var used = !!LOS.state.stealUsed[path];
    var btn = global.document.createElement('button');
    btn.type = 'button';
    btn.className = 'btn' + (used ? ' btn-disabled' : '');
    btn.id = 'term-steal';
    btn.disabled = used;
    btn.textContent = used ? 'Файл украден' : 'Украсть файл';
    btn.addEventListener('click', function () {
      if (LOS.stealFile(path)) {
        if (LOS.audio) LOS.audio.sfx('success', 0.5);
        btn.disabled = true;
        btn.className = 'btn btn-disabled';
        btn.textContent = 'Файл украден';
      }
    });
    pane.appendChild(btn);
  }


  // --- банк: счета, подбор пароля, переводы (v1.1.10) ---
  function bankStatusText(acc) {
    if (LOS.state.closedAccounts && LOS.state.closedAccounts[acc.id]) return 'ЗАКРЫТ';
    if (LOS.state.ownedAccounts && LOS.state.ownedAccounts[acc.id]) return 'СВОЙ';
    var lock = LOS.state.accountLocks && LOS.state.accountLocks[acc.id];
    if (lock > 0) return 'БЛОК · ' + lock + ' нед.';
    return 'чужой';
  }
  function renderBankSection() {
    var bankEl = LOS.terminal.bankEl;
    if (!bankEl) return;
    if (LOS.terminal.openNodeId !== DATA.bank.nodeId) { bankEl.classList.remove('is-open'); bankEl.innerHTML = ''; return; }
    var esc = LOS.util.escapeHtml;
    var html = '<div class="bank-head">СЧЕТА БАНКА</div>';
    // v1.1.11 (П-2): карты из разведки — PIN вводится ЦИФРАМИ (подсказка: год рождения/основания)
    (LOS.state.intelCards || []).forEach(function (card) {
      var digits = String(card.number || '').replace(/\D/g, '');
      var ownedAcc = !!(card.account && LOS.state.ownedAccounts && LOS.state.ownedAccounts[card.account] && !(LOS.state.closedAccounts || {})[card.account]);
      var plock = (LOS.state.pinLocks && LOS.state.pinLocks[card.number]) || 0;
      html += '<div class="bank-acc bank-pin"><div class="bank-acc-top"><b>КАРТА</b> **** **** **** ' + esc(digits.slice(-4)) + ' · ' + esc(card.owner) + '<br>' +
        'счёт: <b>' + esc(card.account || '—') + '</b> · PIN: <b>' + esc(card.pinHint || 'год рождения владельца') + '</b> · ' +
        (ownedAcc ? 'СЧЁТ СВОЙ' : (plock > 0 ? 'БЛОК · ' + plock + ' нед.' : 'чужой')) + '</div>';
      if (!ownedAcc && plock <= 0) {
        html += '<div class="bank-acc-act"><input type="text" inputmode="numeric" maxlength="4" class="bank-sum" data-pin-in="' + esc(card.number) + '" placeholder="PIN · 4 цифры">' +
          '<button type="button" class="btn" data-pin-go="' + esc(card.number) + '">Ввести PIN</button></div>';
      }
      html += '</div>';
    });
    (DATA.bank.accounts || []).forEach(function (acc) {
      var owned = !!(LOS.state.ownedAccounts && LOS.state.ownedAccounts[acc.id] && !(LOS.state.closedAccounts && LOS.state.closedAccounts[acc.id]));
      var closed = !!(LOS.state.closedAccounts && LOS.state.closedAccounts[acc.id]);
      var lock = (LOS.state.accountLocks && LOS.state.accountLocks[acc.id]) || 0;
      html += '<div class="bank-acc"><div class="bank-acc-top"><b>' + esc(acc.id) + '</b> · ' + esc(acc.owner) + '<br>' +
        'остаток: <b>' + LOS.bankBalance(acc.id) + '</b> · ' + bankStatusText(acc) + '</div>';
      if (owned) {
        html += '<div class="bank-acc-act"><input type="number" min="1" class="bank-sum" data-bank-sum="' + acc.id + '" placeholder="сумма">' +
          '<button type="button" class="btn" data-bank-send="' + acc.id + '">Перевести</button></div>';
      } else if (!closed && lock <= 0) {
        html += '<div class="bank-acc-act"><button type="button" class="btn" data-bank-pick="' + acc.id + '">Подобрать пароль</button></div>';
      }
      html += '</div>';
    });
    bankEl.innerHTML = html;
    bankEl.classList.add('is-open');
  }
  LOS.terminal.renderBankSection = renderBankSection;

  function openBankGame(accId) {
    var acc = LOS.accountById(accId);
    var pane = LOS.terminal.paneEl;
    if (!acc || !pane) return;
    if (!LOS.terminal._bankFeed || LOS.terminal._bankAcc !== accId) { LOS.terminal._bankFeed = []; LOS.terminal._bankAcc = accId; }
    var esc = LOS.util.escapeHtml;
    var owned = !!(LOS.state.ownedAccounts && LOS.state.ownedAccounts[accId]);
    var lock = (LOS.state.accountLocks && LOS.state.accountLocks[accId]) || 0;
    var tries = (LOS.state.bankAttempts && LOS.state.bankAttempts[accId]) || 0;
    var left = Math.max(0, (DATA.bank.maxAttempts || 4) - tries);
    var html = '<div class="bank-game"><div class="bank-game-head">БАНК · СЧЁТ ' + esc(accId) + '<br>' + esc(acc.owner) + '</div>';
    if (owned) {
      html += '<div class="bank-game-status">Счёт ваш. Остаток: ' + LOS.bankBalance(accId) + '. Перевод — в списке счетов.</div>';
    } else if (lock > 0) {
      html += '<div class="bank-game-status">Счёт заблокирован ещё на ' + lock + ' нед.</div>';
    } else {
      html += '<div class="bank-game-status">Попыток осталось: ' + left + '. Пароль спрятан среди фактов владельца.</div>';
      html += '<div class="bank-words">' + LOS.bankCandidates(accId).map(function (w) {
        return '<button type="button" class="bank-word" data-bank-word="' + esc(w) + '">' + esc(w) + '</button>';
      }).join('') + '</div>';
    }
    html += '<pre class="bank-feed">' + esc((LOS.terminal._bankFeed || []).join('\n')) + '</pre>';
    html += '<button type="button" class="btn" data-bank-back="1">← К списку счетов</button></div>';
    pane.innerHTML = html;
    pane.querySelectorAll('[data-bank-word]').forEach(function (btn) {
      btn.addEventListener('click', function () { bankGameTry(accId, btn.getAttribute('data-bank-word')); });
    });
    var back = pane.querySelector('[data-bank-back]');
    if (back) back.addEventListener('click', function () { pane.innerHTML = ''; renderBankSection(); });
    if (LOS.audio) LOS.audio.sfx('click', 0.3);
  }
  LOS.terminal.openBankGame = openBankGame;

  function bankGameTry(accId, word) {
    var res = LOS.bankTry(accId, word);
    if (!LOS.terminal._bankFeed) LOS.terminal._bankFeed = [];
    LOS.terminal._bankFeed.push('> ' + String(word || '').toUpperCase());
    if (res.ok && !res.owned) {
      LOS.terminal._bankFeed.push('ПАРОЛЬ ПРИНЯТ. Счёт под контролем.');
      if (LOS.audio) LOS.audio.sfx('success', 0.6);
    } else if (res.locked) {
      LOS.terminal._bankFeed.push('ЛИКЕНОСТЬ: ' + res.likeness);
      LOS.terminal._bankFeed.push('ДОСТУП ЗАБЛОКИРОВАН: счёт заморожен банком на ' + (DATA.bank.lockWeeks || 3) + ' нед.');
      if (LOS.audio) LOS.audio.sfx('unlock', 0.5);
    } else if (res.owned) {
      LOS.terminal._bankFeed.push('Счёт уже ваш.');
    } else {
      LOS.terminal._bankFeed.push('ЛИКЕНОСТЬ: ' + res.likeness + ' · попыток осталось: ' + res.attemptsLeft);
      if (LOS.audio) LOS.audio.sfx('click', 0.3);
    }
    openBankGame(accId);
    renderBankSection();
  }
  LOS.terminal.bankGameTry = bankGameTry;

  LOS.terminal.close = function () {
    if (LOS.ui && LOS.ui.closeProgramWindow) LOS.ui.closeProgramWindow(); // v1.2.0: окно программы не висит после закрытия терминала
    if (LOS.terminal.modal) {
      LOS.terminal.modal.classList.remove('is-open');
      LOS.terminal.openNodeId = null;
      LOS.bus.emit('ui:context');
    }
  };

  LOS.terminal.destroy = function () {
    LOS.terminal._cleanups.forEach(function (fn) { try { fn(); } catch (e) { /* игнор */ } });
    LOS.terminal._cleanups = [];
    LOS.terminal.modal = null;
  };
})(window);
