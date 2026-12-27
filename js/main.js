/*
 * main.js — точка входа и инициализация каркаса «Lord of Shadows.exe» (этап 1: макет).
 * Подключается последним обычным <script src="js/main.js"></script>.
 * При обычном запуске (двойной клик по index.html) монтирует игру в <div id="app"></div>.
 * Также предоставляет LOS.boot(rootElement) для управляемого запуска из сборщика.
 */
(function (global) {
  'use strict';

  var DATA = global.LOS_DATA;
  var LOS = global.LOS;

  // Управляемый запуск в любой DOM-контейнер (используется и автозапуском, и сборкой)
  LOS.boot = function (rootElement) {
    var mountEl = rootElement || global.document.getElementById('app');
    if (!mountEl) return false;
    if (LOS.initialized) return true;

    global.document.title = DATA.meta.title;
    LOS._mountRoot = mountEl;
    LOS.initialized = true;

    // ui.js строит меню и игровой экран, подключает map.js и слушает шину LOS.bus
    LOS.ui.mount(mountEl);
    LOS.bus.emit('app:ready');
    return true;
  };

  // Автозапуск только для автономного index.html (где есть <div id="app">)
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
