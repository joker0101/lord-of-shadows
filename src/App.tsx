import { useEffect, useRef } from 'react';
import cssSource from '../lord-of-shadows/css/style.css?raw';
import gamedataSrc from '../lord-of-shadows/js/data/gamedata.js?raw';
import krskSrc from '../lord-of-shadows/js/data/krsk.js?raw';
import coreSrc from '../lord-of-shadows/js/core.js?raw';
import worldSrc from '../lord-of-shadows/js/world.js?raw';
import citySrc from '../lord-of-shadows/js/city.js?raw';
import mapSrc from '../lord-of-shadows/js/map.js?raw';
import agentsSrc from '../lord-of-shadows/js/agents.js?raw';
import uiSrc from '../lord-of-shadows/js/ui.js?raw';
import mainSrc from '../lord-of-shadows/js/main.js?raw';

declare global {
  interface Window {
    LOS?: {
      boot?: (root: HTMLElement) => boolean;
      destroy?: () => void;
    };
    LOS_DATA?: unknown;
  }
}

/**
 * Тонкая точка входа для сборщика Vite / превью.
 * Запускает ТЕ ЖЕ САМЫЕ обычные скрипты (window.LOS, window.LOS_DATA) строго в порядке
 * gamedata → krsk → core → world → city → map → agents → ui → main, что и автономный lord-of-shadows/index.html.
 * Сами файлы лежат в lord-of-shadows/ и открываются двойным кликом без Vite.
 */
export default function App() {
  const hostRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;

    const styleEl = document.createElement('style');
    styleEl.setAttribute('data-los-bundle-style', '1');
    styleEl.textContent = cssSource;
    document.head.appendChild(styleEl);

    const scriptNodes: HTMLScriptElement[] = [];
    const sources = [gamedataSrc, krskSrc, coreSrc, worldSrc, citySrc, mapSrc, agentsSrc, uiSrc, mainSrc];

    // Создаём обычные (не module) inline <script>: исполняются синхронно в указанном порядке
    for (const code of sources) {
      const s = document.createElement('script');
      s.setAttribute('data-los-bundle-script', '1');
      s.textContent = code;
      document.body.appendChild(s);
      scriptNodes.push(s);
    }

    if (window.LOS && typeof window.LOS.boot === 'function') {
      // Запускаем в контейнер React (без id="app"), чтобы автозапуск в main.js не сработал дважды
      window.LOS.boot(host);
    }

    return () => {
      try {
        if (window.LOS && typeof window.LOS.destroy === 'function') window.LOS.destroy();
      } catch {
        // Игнорируем ошибки повторной очистки
      }
      scriptNodes.forEach((s) => s.remove());
      styleEl.remove();
      try {
        delete window.LOS;
      } catch {
        window.LOS = undefined;
      }
      try {
        delete window.LOS_DATA;
      } catch {
        window.LOS_DATA = undefined;
      }
      host.innerHTML = '';
    };
  }, []);

  return <div ref={hostRef} className="los-host" />;
}
