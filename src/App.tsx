// Обёртка для запуска игры «Lord of Shadows.exe» в этом Vite-проекте.
// Сама игра — обычные скрипты в ../lord-of-shadows (порядок как в её index.html).
import { useEffect, useRef } from "react";

import "../lord-of-shadows/js/data/gamedata.js";
import "../lord-of-shadows/js/engine/gpu.js";
import "../lord-of-shadows/js/engine/gl.js";
import "../lord-of-shadows/js/engine/scene.js";
import "../lord-of-shadows/js/core.js";
import "../lord-of-shadows/js/intro.js";
import "../lord-of-shadows/js/terminal.js";
import "../lord-of-shadows/js/av.js";
import "../lord-of-shadows/js/audio/modem.js";
import "../lord-of-shadows/js/audio/composer.js";
import "../lord-of-shadows/js/audio/synth.js";
import "../lord-of-shadows/js/audio.js";
import "../lord-of-shadows/js/ui.js";
import "../lord-of-shadows/js/main.js";

type Game = { boot: (root: HTMLElement) => boolean };

export default function App() {
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const game = (window as unknown as { LOS: Game }).LOS;
    if (ref.current) game.boot(ref.current);
  }, []);

  return <div id="app" ref={ref} />;
}
