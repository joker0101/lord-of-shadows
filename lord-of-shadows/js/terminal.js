/*
 * terminal.js — терминал узла: файлы как код.
 * Клик по захваченному узлу → модалка с деревом файлов (/docs, /pics, /sys).
 * Тексты читаются в терминальном шрифте. Картинки НЕ читаются: hex-дамп +
 * «мусорные» глифы + замок + подпись + disabled-кнопка «Декодировать».
 * Чтение /sys/av.log раскрывает версию AV и добавляет вектор обхода (вязь с AV).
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

  LOS.terminal.renderFileContent = function (entry) {
    if (entry.type === 'text' || entry.type === 'avlog') {
      return entry.content.join('\n');
    }
    if (entry.type === 'image') {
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

      // дерево файлов
      var tree = DATA.terminal;
      var html = '<div class="term-path">/</div>';
      tree.roots.forEach(function (r) {
        html += '<div class="term-dir" data-dir="' + r.path + '">' + r.name + '/</div>';
      });
      Object.keys(DATA.terminal.files).forEach(function (path) {
        html += '<div class="term-file" data-path="' + path + '">' + path + '</div>';
      });
      LOS.terminal.treeEl.innerHTML = html;

      LOS.terminal.treeEl.addEventListener('click', function (e) {
        var target = e.target;
        if (!target || !target.getAttribute) return;
        var path = target.getAttribute('data-path');
        if (!path) return;
        var entry = DATA.terminal.files[path];
        if (!entry) return;
        if (LOS.audio && LOS.audio.sfx) LOS.audio.sfx('click', 0.2);
        if (entry.type === 'image') {
          LOS.terminal.paneEl.innerHTML = '<pre class="term-content term-hex">' +
            LOS.util.escapeHtml(LOS.terminal.renderFileContent(entry)) + '</pre>' +
            '<button type="button" class="btn btn-disabled" disabled>' + DATA.ui.terminal.decodeButton + '</button>';
        } else {
          LOS.terminal.paneEl.innerHTML = '<pre class="term-content">' +
            LOS.util.escapeHtml(LOS.terminal.renderFileContent(entry)) + '</pre>';
        }
        // чтение av.log раскрывает вектор обхода
        if (entry.type === 'avlog') {
          LOS.terminal.paneEl.innerHTML += '<div class="term-note">▸ Разведданные получены: AV-GUARD 2.1.</div>';
          LOS.unlockAvExploit();
        }
      });
    }
    var node = LOS.state.nodes[nodeId];
    LOS.terminal.openNodeId = nodeId;
    LOS.terminal.modal.querySelector('#term-title').textContent =
      DATA.ui.terminal.title + ' · ' + (node ? node.name : '');
    LOS.terminal.modal.classList.add('is-open');
    LOS.bus.emit('terminal:open', nodeId);
  };

  LOS.terminal.close = function () {
    if (LOS.terminal.modal) {
      LOS.terminal.modal.classList.remove('is-open');
      LOS.terminal.openNodeId = null;
      LOS.bus.emit('terminal:close');
    }
  };

  LOS.terminal.destroy = function () {
    LOS.terminal._cleanups.forEach(function (fn) { try { fn(); } catch (e) { /* игнор */ } });
    LOS.terminal._cleanups = [];
    LOS.terminal.modal = null;
  };
})(window);
