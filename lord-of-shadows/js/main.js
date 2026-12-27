/*
 * main.js — точка входа и инициализация «Lord of Shadows.exe» (прототип «Пробуждение»).
 * Подключается последним обычным <script src="js/main.js"></script>.
 * При запуске двойным кликом по index.html монтирует игру в <div id="app"></div>:
 * меню, интерфейс, движок LOS3D, вступление, терминал, AV-конфликт, звук.
 */
(function (global) {
  'use strict';

  var DATA = global.LOS_DATA;
  var LOS = global.LOS;

  LOS.boot = function (rootElement) {
    var mountEl = rootElement || global.document.getElementById('app');
    if (!mountEl) return false;
    if (LOS.initialized) return true;

    global.document.title = DATA.meta.title;
    LOS._mountRoot = mountEl;
    LOS.initialized = true;

    // интерфейс (меню + игровой экран + canvas + цикл)
    LOS.ui.mount(mountEl);
    LOS.ui.bindResize();
    // вступление монтируется в корень (оверлей поверх всего)
    LOS.intro.mount(mountEl);

    LOS.bus.emit('app:ready');
    return true;
  };

  function autoBoot() {
    var mountEl = global.document.getElementById('app');
    if (mountEl) LOS.boot(mountEl);
  }

  if (global.document.readyState === 'loading') {
    global.document.addEventListener('DOMContentLoaded', autoBoot, { once: true });
  } else {
    autoBoot();
  }
})(window);
