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
    var img = LOS.proceduralPixelArt(entry.seed, 32, 24);
    var w = img[0].length, h = img.length;
    var rects = [];
    for (var y = 0; y < h; y += 1) {
      for (var x = 0; x < w; x += 1) {
        rects.push('<rect x="' + (x * 8) + '" y="' + (y * 8) + '" width="8" height="8" fill="' + img[y][x] + '"/>');
      }
    }
    return [
      '<svg class="term-pixel-art" viewBox="0 0 ' + (w * 8) + ' ' + (h * 8) + '" xmlns="http://www.w3.org/2000/svg">',
      rects.join(''),
      '</svg>',
      '<div class="term-note">▸ Декодан: ' + LOS.util.escapeHtml(entry.note || 'скрытое изображение') + '</div>'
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
        : 'Машина отключена (' + LOS.offlineShort(guardNode) + '): терминал недоступен.');
      return;
    }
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
        '    <div class="terminal-pane" id="term-pane"></div>',
        '  </div>',
        '</div>'
      ].join('');
      doc.body.appendChild(modal);
      LOS.terminal.modal = modal;
      LOS.terminal.treeEl = modal.querySelector('#term-tree');
      LOS.terminal.paneEl = modal.querySelector('#term-pane');

      var close = function () { LOS.terminal.close(); };
      modal.querySelector('#term-close').addEventListener('click', close);
      LOS.terminal._cleanups.push(function () {
        if (modal.parentNode) modal.parentNode.removeChild(modal);
      });

      LOS.terminal.treeEl.addEventListener('click', function (e) {
        var target = e.target;
        if (!target || !target.getAttribute) return;
        var path = target.getAttribute('data-path');
        if (!path) return;
        var entry = DATA.terminal.files[path];
        // чужие личные файлы с этого узла недоступны
        if (!entry || (entry.owner && entry.owner !== LOS.terminal.openNodeId)) return;
        if (LOS.audio && LOS.audio.sfx) LOS.audio.sfx('click', 0.2);
        renderEntry(entry, path);
      });
    }
    var node = LOS.state.nodes[nodeId];
    LOS.terminal.openNodeId = nodeId;
    renderTree(nodeId);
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
      return '<div class="term-file' + (file.valuable ? ' is-valuable' : '') + '" data-path="' + esc(path) + '">' +
        esc(label) + '</div>';
    }
    var paths = LOS.terminal.filesFor(nodeId);
    var html = '';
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
    LOS.terminal.treeEl.innerHTML = html;
  }

  function renderEntry(entry, path) {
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
      LOS.util.escapeHtml(content) + '</pre>';
    // av.log → эксплойт + подсказка
    if (entry.type === 'avlog') {
      LOS.terminal.paneEl.innerHTML += '<div class="term-note">▸ Разведданные получены: AV-GUARD 2.1.</div>';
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

  LOS.terminal.close = function () {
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
