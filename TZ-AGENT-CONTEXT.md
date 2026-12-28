# TZ-AGENT-CONTEXT — памятка агента ТЗ (lord-of-shadows)

> Роль этой ветки/агента: **не писать код**, а превращать правки владельца в точные
> технические задания для агента-разработчика (второй агент подключён к тому же проекту).
> Этот файл — общий контекст, на который опираются все будущие ТЗ. Актуален на v1.0.3.

## 1. Источники правды (порядок доверия)

1. **Код `lord-of-shadows/`** — актуальная игра, `LOS.BUILD = 'v1.0.3'`
   (`js/core.js:19`, комментарий+cache-bust `?v=v1.0.3` в `lord-of-shadows/index.html`).
2. **`lord-of-shadows/README.md`** — ближайшая дока; самые свежие решения — в самом низу
   (§ «Решения»: Этап 3 v1.0.1 → хотфиксы v1.0.2 «Гарантированная видимость» →
   v1.0.3 «Вход, выделение, глитч, модем по эпохам, новая музыка»).
3. **Корневой `README.md`** — v0.9.2 / Этап 2 «Глубина опоры»: механики верны, но без v1.0.x.
4. ⚠️ **`ТЗ-lord-of-shadows.md` — УСТАРЕЛ** (v0.5, отменённая «город-2GIS» версия:
   world/city/map/agents). Не использовать как текущую спецификацию, только как историю.
5. ⚠️ **ZIP-архивы в корне** (`lord-of-shadows-v0.6.zip`, `...-technical-specification.zip`) —
   старые городские сборки, НЕ исходник. В ТЗ на них не ссылаться как на эталон.

### ⚠️ Известный разрыв: Vite-обёртка сломана
`src/App.tsx` импортирует `js/data/krsk.js`, `js/world.js`, `js/city.js`, `js/map.js`,
`js/agents.js` — этих файлов в репозитории **нет** (старая городская ветка), а актуальные
`engine/*, intro, terminal, av, audio/modem, audio` не импортирует. Канонический запуск —
**двойной клик по `lord-of-shadows/index.html` (`file://`)**. Чинить обёртку — только
отдельным ТЗ (порядок скриптов из п.2), «по ходу» смешивать с фичами нельзя.

## 2. Архитектура актуальной игры (v1.0.3)

- Чистый vanilla JS, обычные `<script src>` **строго в этом порядке**:
  `data/gamedata → engine/gpu → engine/gl → engine/scene → core → intro → terminal → av → audio/modem → audio → ui → main`
- Неймспейс `window.LOS`, данные — только `window.LOS_DATA` из `gamedata.js`.
- Шина `LOS.bus` (`on/off/emit`, ошибка обработчика не ломает остальных). Ключевые события:
  `state:change, network:change, screen:change, log:change/add, capture:start/done,
  av:open/close/vectors/fail/retreat, hiding:open/close, node:noticed/lost, ring:reveal,
  module:install, hint:applied, data:change, music:track, settings:change, tick, app/ui:ready`.

| Файл | Ответственность |
|---|---|
| `js/data/gamedata.js` (595 стр.) | **ВСЕ** данные/тексты/баланс: topology (11 узлов), intro, terminal, av, hiding, evolution (3 ветки × 4 модуля), audio (10 треков, sfx, каналы), engine-цвета, hud/ui, `save`. Ничего не зашивать в код вне данных. |
| `js/engine/gpu.js` / `gl.js` | WebGPU- / WebGL2-бэкенды LOS3D (instanced-квады, линии, точки, постобработка). |
| `js/engine/scene.js` (820) | Граф сцены, камера (orbit/fitTo), машинные глифы, `Flat2DRenderer`, **`GuaranteedLayer`** — 2D-слой, который рисует сеть ВСЕГДА поверх 3D (инвариант v1.0.2). |
| `js/core.js` (882) | Ядро: `LOS.state` (v6), шина, тик (1 нед = 1с ×1/x2/x4), захват, дренаж/риск, модули, кражи/подсказки/декодер, сейв v6, настройки. |
| `js/intro.js` | Ролик «Пробуждение»: строгая шаговая машина 1985→1995, один активный шаг, без параллельных таймеров между шагами. |
| `js/terminal.js` | Файлы узла: «Украсть», подсказки, декодер процедурных пиксель-картинок 32×24. |
| `js/av.js` | AV-дуэль за ISP-1: 2 из 4 векторов (+эксплойт), 3 волны, авто-пауза мира. |
| `js/audio/modem.js` + `js/audio.js` | Процедурный модем по эпохам (1985 Bell-103 / 1995 V.34 / 2000+ V.90, `LOS.modem`) и MusicEngine: **ровно 1 активный трек** (`playTrack`: fade-out → полный стоп планировщика → старт), 10 треков, контекстная смена `trackFor/updateContext`. |
| `js/ui.js` (1457) | Весь DOM: меню, HUD, панель МАШИНА (слайдер дренажа), Эволюция, hiding-миниигра, клик-пик/сoldыделение (`selectedNodeId`), F3-оверлей, цикл рендера. |
| `js/main.js` | `LOS.boot(root)` + автозапуск в `#app` при `file://`. |
| `css/style.css` (1218) | Терминальный UI. Циклических CSS-анимаций нет (движение — canvas/rAF); исключение v1.0.3 — одноразовые `@keyframes` глитча потери узла. |

## 3. Игровой цикл сейчас

Старт 1995, нед.1, CPU 150. Owned: PC-01/02/03 + SW-LAN.
Клик по owned → панель «МАШИНА» (power, defense 1–6, дренаж 0–50% шаг 5, доход/нед =
`round(power×drain/100)`, риск заметности `0.4%×(drain/10)²×(0.7+0.3·def)`).
Заметность → hiding-миниигра (3 волны): успех = «тихий» 20 тиков (доход ×0.5),
провал = узел `lost` + глитч. Клик по free-смежному → захват (3/8/15с ×(1+0.25·(def−1))).
Файлы: кража (DATA+1–3, CPU−10, разово), подсказки passwd/av.log/net_map, декодер при `mod_decode_01`+DATA≥3.
ISP-1 за AV-GUARD 2.1 → победа открывает кольцо PC-04…PC-09 (до этого — гейт «Маршрута нет»).
Эволюция: ветки Заражение/Стелс/Манипуляция, цены 100/250/600/1500, покупка пишет `#include`-патч в `worm.c` («ЯДРО КНЯЗЯ»).
Заглушки (не трогать без отдельного ТЗ): BTC/Influence = 0, победы/поражения нет, роста за ISP-1 пока нет.

## 4. Жёсткие инварианты (проверять в каждом ТЗ)

- `file://`-запуск, без сервера/сборки; без ES-модулей, `fetch`/XHR, CDN, внешних шрифтов/аудио/растров.
- `localStorage` — только через `try/catch`. Сейв: ключ `lord_of_shadows_save_v6`, `version: 6`
  (старые версии отклоняются). Настройки — свой ключ в `gamedata.save.settingsKey`.
- Видимость сети: owned + free-visible узлы рисуются **всегда** (GuaranteedLayer), без исключений по бэкенду.
- Музыка: ровно один активный трек; «Анимации: ВЫКЛ» не глушит музыку, но глитч потери — one-shot даже при ВЫКЛ.
- Новый фиче-контент (узлы/файлы/модули/треки/тексты/баланс) кладётся в `gamedata.js`, а не в код.
- Бамп штампа при релизном изменении: `LOS.BUILD` + комментарий и `?v=` в `index.html` (+ футер меню/F3 подхватят сами).

## 5. Проверка (acceptance для агента-разработчика)

```bash
node --check lord-of-shadows/js/data/gamedata.js   # и остальные 11 JS-файлов
node smoke-test.cjs                                # из корня; сейчас: «Все проверки пройдены ✓»
```

Smoke-тест (872 стр., mock DOM + mock WebGL2) — обязателен к прогону после любых правок;
новая механика = новые проверки в нём + регресс интро/пика/GuaranteedLayer. Плюс ручная
проверка в браузере по `file://` и на 1280×720.

## 6. Формат ТЗ, которое пишет этот агент

Каждое ТЗ обязано содержать: (1) цель одним абзацем и что НЕ делаем (out of scope);
(2) точные файлы/функции/события шины и поля `gamedata`/`state` (старые значения → новые);
(3) формулы/пороги/тайминги числами, а не «примерно»; (4) сейв: меняется ли версия/ключ, миграция;
(5) edge-cases: пауза/skip/Esc, «Анимации ВЫКЛ», нет WebGPU/WebGL2, повторный клик, перезагрузка;
(6) критерии приёмки: `node --check`, smoke (какие именно новые проверки), ручной сценарий по шагам;
(7) штамп BUILD: бампить или нет. Без чисел и без списка файлов ТЗ не готово к передаче.

## 7. Приложение: карта кода (прочитано целиком, номера строк — v1.0.3)

### `lord-of-shadows/index.html` (27 стр.)
Штамп+cache-bust `?v=v1.0.3` везде; порядок скриптов 12–25; `<div id="app">`, пустой `<title>` (ставит `main.js`).

### `js/data/gamedata.js` (595)
`meta` 12–17 · `balance` 20–40 (`captureSec` 27, `detection` 29, `drain{min0/max50/step5/default10/noticeBase .004/quiet20/×.5}` 31–36, `power` 37, `defense` 38, `steal` 39) ·
`topology` 45–75 (узлы 47–59, links 61–74) · `intro` 78–112 (wormCode 81–93, atSequence 97–102, briefing 107–110) ·
`terminal` 114–192 (roots 116–120, files 121–191; hint-типы: passwd 140–150, avlog 164–178, netmap 179–191) ·
`av` 195–218 (vectors 199–205, actions 210–214) · `hiding` 221–231 (3 волны, waveMs 2500, actions 227–229) ·
`evolution` 234–277 (branches 238–242, modules 243–267, icons SVG-paths 269–276) ·
`audio` 280–387 (channels 283–289, trackList 292–301, tracks 302–361, sfx 363–386) ·
`engine` 390–417 (colors 391–410, camera 412, geometry 413–417) · `hud` 420–432 · `legend` 434–452 ·
`news` 455–459 · `logMessages` 462–488 · `modals.about` 491–505 · `ui` 509–574 (menu 510–521, actions 522–530, settings 532–541, terminal 543–551, machine 552–561, music 564–573) ·
`settingsDefaults` 577–585 · `save{key _v6, settingsKey _v5, version 6}` 587–591.

### `js/engine/gpu.js` (437) — WebGPU
`GPUBackend{available,create}` 17–26 · WGSL: uniform-header 27–37, QUAD 39–79, LINE 81–99, POINT 101–128, BG 130–159, POST 161–187 ·
`GPURenderer` ctor 189–207 · `init` 209–231 · `_pipeline` 233–277 · `_build` 279–326 · `resize` 328–353 ·
`render(view)` 355–427 (uniform: viewProj[0–15], time[16], res[17–18], anims[19]; лимиты 512 quads/2048 lines/1024 points) · `dispose` 429–434.

### `js/engine/gl.js` (408) — WebGL2 (та же поверхность `init/resize/render/dispose`)
`GLBackend{available,canWebGL2,create}` 15–34 · GLSL300: QUAD 36–80, LINE 82–94, POINT 103–131, BG 133–152, POST 154–180 ·
`GLRenderer` ctor 182–197 · `init` 199–208 · `_compile` 210–221 · `_program` 223–250 · `_build` 252–274 (⚠️ `progs.bg` собирается дважды — 258 и 264) ·
`resize` (FBO+текстура) 276–302 · `render` 304–394 · `dispose` 396–405.

### `js/engine/scene.js` (820)
`hexToRgb`+`PALETTE` 19–30 · матрицы `mat4Identity/Multiply/Perspective/LookAt` 32–83 ·
`Camera` ctor 85–98 (target[0,0,-300], yaw .6, pitch .35, `_mode`) · `eye` 100, `update` 109, `rotate` 118, `zoom` 124, `focusOn` 129, `fitTo(nodes,margin)` 137–165 ·
`Scene` ctor 167–177 · add/get 179–195 · `visibleNodes/List` 198–214 ·
`buildView(camera,time,animsOn,hover,viewport,selected)` 216–432: `inFrustum` ~238, `screenRadius` ~248, узлы/машинные глифы 262–324 (owned=корпус 272–284 + экран 285–296 + ядро-точка 297–305, lost-перекрас 300–303; free/isp/ring 306–324; culling owned исключён из size-куллинга 267–270), волны 326–338, links 340–374 (selected=cyan), rays 376–386, пакеты/частицы/vfx 388–428 ·
`update(dt,animsOn)` 434–467 · `spawnWave` 469, `spawnRay` 473, VFX `spawnDrainSparks` 478, `spawnNoticePulse` 496, `spawnGlitch` 509, `spawnDecodeShimmer` 528 ·
`initParticles` 541, `initPackets` 559 · экспорты 575–578 ·
`Flat2DRenderer` 583–698 (ctor 583, init-заглушка 596, resize 605, `_fit` 613, `_px` 636, `render` 640–687, `_ctx` 689–696) ·
`GuaranteedLayer` 702–818 (ctor 702, resize 708, `projectToScreen2D` 719–728, render 730–812: связи 737–755, узлы без size-culling 757–768, выделение кольцо+скобки 771–794, подпись id 796–809).

### `js/core.js` (882) — ядро, шина, сейв
`BUILD` 19 · шина `bus{on,off,emit}` 24–45 · `onDestroy/destroy` 47–67 · `util` 70–79 ·
`state` 82–108 (screen/year/week/cpu/btc/data/influence/detection/speed/paused/tab/nodes/links/ringRevealed/av*/modules/kernelSrc/stealUsed/nextCaptureInstant/menuTheme/avModalOpen/hidingOpen/evolutionOpen) ·
лог `addLog/setNews` 113–123 · настройки `load/save/setSetting` 126–152 ·
`buildWorld` 154–181 · `newGame` 184–211 · `kernelBase` 213–223 · `continueGame` 225–232 ·
`nodeIncome` 236–241 · `nodeNoticeChance` 243–252 · `moduleMods` 254–280 (все 10 модификаторов модулей в одном месте) ·
`nodeById/isAdjacentToOwned` 283–295 · `canCapture` 297–302 · `tryCaptureNode` 304–325 (ISP→`av:open`; instant-ветка; sec=base×(1+.25(def−1))×captureMult) · `cancelCapture` 327–336 · `tickCaptures` 338–367 ·
AV: `unlockAvExploit` 370–378, `avVectorChanceBonus` 380–385, `avCostMult` 387, `avSucceed` 389–411 (+150 CPU, +6 det, кольцо), `avFail` 413–424, `avRetreat` 426–436 ·
hiding: `hidingStart` 438–442, `hidingSucceed` 444–454 (drain→10, quiet=20), `hidingFail` 456–470 (lost, def+2 clamp 1–6) ·
модули/файлы: `moduleById` 473, `moduleReqMet` 481 (req + dataReq), `buyModule` 487–507 (push 2 строк в kernelSrc) ·
`stealFile` 510–524 · `applyFileHint` 527–546 · `tryInstantCapture` 549–565 · `canDecode` 568, `decodeImage` 572, `proceduralPixelArt(seed,32,24)` 579–604 ·
тик: `stopTickTimer` 607, `tick()` 614–663 (cooldown−1; доход; detection+=ΣnoticeChance×growMult−decay; заметность — **только при detection≥70** бросок по каждому owned; неделя/год; tickCaptures; emit `tick`), `startTicks` 665–677 (interval 100мс, гейт `tickMs/speed`), `setSpeed` 679, `togglePause` 684 ·
сейв: `save` 691–733 (payload+nodes{owned,hidden,visible,drain,lost,quiet,defense,hintApplied,instantCapture}), `load` 735–791 (v≠6→false+лог), `hasSave` 793–803, автосейв 30с 805–818 ·
`gameContext` 820–849 (av>loss>paranoia(drain≥25|det≥40)>kernel>isp(≤… ringRevealed)>start(owned≤4)>quiet) · `pickBackend/backendLabel` 851–867 · `startGame/goMenu` 869–882.

### `js/intro.js` (368)
`mount` 40–74 (overlay+3 слоя+skip) · `Machine` 76–103 (start 82, completeStep 90 — единственный переход, skipAll 98) ·
`typeText` 105–126 / `typeTextAppend` 128–149 (28мс, typing каждые 3 симв.; anims=false→сразу) ·
`runStep(machine,step)` 151–277: 0 титр1985 (1600мс) · 1 worm.c (1200) · 2 run+AT-цепочка nextLine (трек→dialup_seance, модем-1985 на CONNECT) · 3 «Я В СЕТИ» append (2200) · 4 CRT-off очистка консоли (900) · 5 счётчик 1985→1995 шаг 180мс+глитч ·
`start` 279–302 (трек basement_1985) · `finish` 304–324 · `skip` 326–331 (→briefing) · `showBriefing` 333–351 · `destroy` 353–368.

### `js/terminal.js` (211)
`hexDump(seed,160)` 28–47 (LCG) · `renderPixelImage` 51–66 (SVG-rect 8px) · `renderFileContent` 68–86 (text/avlog/passwd/netmap→join; image+canDecode→null=special) ·
`open` 88–144 (модалка, дерево /docs /pics /sys, клик делегирован) · `renderEntry` 146–173 (image+decode→SVG+sfx+shimmer; avlog→hint; hint→applyFileHint) · `addStealButton` 175–196 · `close` 198, `destroy` 206.

### `js/av.js` (262)
`vectorById` 29 · `openModal(nodeId)` 37–73 (авто-пауза, emit av:open) · `renderChoose` 75–129 (выбор 2, цена сырой суммой, exploit locked) ·
`startDuel` 131 · `nextWave` 136–152 (случайное действие, таймер waveMs→applyAction(false)) · `renderWave` 154–184 (autoCounter→кнопка disabled) ·
`applyAction(countered)` 186–210 (penalty/failCd20/failDet8Cd30) · `succeed` 212–237 (penalty→бросок 0.6) · `close(retreat)` 239–254 (возврат паузы, updateContext, retreat→avRetreat) · `destroy` 256.

### `js/audio/modem.js` (319) — `LOS.modem`
DSP: polyBlep 15, pulseWave 20, fade 28, edge 35, `addVoice` 38–68, `addNoise` 70–89, `createRandom` 91–99, `hashText` 101–109, `addEcho` 109–117, `addReverb` 119–153, `fadeOut` 155, `normalize` 161 ·
DTMF `addKey` 177–185 · FSK `addFsk` 187–207 · профили `renderModem1985` 209–226 (Bell103), `renderModem1995` 228–245 (V.34), `renderModem2000` 247–264 (V.90) ·
публичный `modem{profiles, profileForYear(year<2000?'1995':'2000') 271–274, playProfile 276–284, playDrop 286–303}`.

### `js/audio.js` (562) — `LOS.audio`
состояние 18–42 · `ensure` 44–75 (ctx по жесту, графы master/music/sfx/alarm, noiseBuf) · `resume/setMusic/setEffects/setMute/setAutoMode` 77–100 ·
примитивы `tone` 102, `toneAt` 119 (трекает _voices), `sweep` 141, `noiseAt` 159 ·
`sfx(name,gain)` 198–222 (notes/freqs/from→sweep/freq; рецепты — gamedata) · `modem(profile)` 224–238, `modemDrop` 240–252 (через LOS.modem, gain .6/.8) ·
`trackFor(context)` 271–285 (av/loss/paranoia/kernel/isp/start/quiet/intro1/intro2/menu) · `_activeCount` 287 ·
`playTrack` 291–318 (ровно 1 трек: fade .6с→стоп scheduler+voices→рестарт) · `_stopVoices` 320 · `setTrack(name,silent)` 330 · `_restoreMusicGain` 341 · `_stop/_restartScheduler` 347/354 (lookahead 40мс, ahead .2с) · `startMusic` 364 · `_schedule` 379 · `_playStep` 390–504 (pad/bass/drums/hat/lead по style; ⚠️ pad-осцилляторы создаются напрямую и в `_voices` НЕ попадают — полный стоп их не глушит) ·
`stopMusic` 506 · `preview(name)` 514 (5с→возврат) · `setManualTrack` 529 · `setAlarm` 534 · `updateContext` 557–561 (autoMode+preview guard).

### `js/ui.js` (1457) — весь DOM
`el()` 46 · `mount` 54–90 (F3/Esc-обработчик 70–88) · `buildMenu` 106–132 (stamp build 129) · `onMenu` 134–173 (new→intro/без интро; continue; music/settings/about/fullscreen) ·
`buildGame` 175–302 (HUD-чипы из gamedata 184–194, часы-«2005 · 1» заглушка 198, actions+mute 202–220, canvas+canvas2d z2/pointer-none 223–240, сайдбар log/news/legend 243–274, tooltip 277–281, labels-слой 283–287, F3-оверлей 8 строк 289–302, scene/camera+initParticles сразу 294–298, bindCanvas 301) · `onAction` 304–322 ·
движок: `startEngineIfNeeded` 324–350 (GuaranteedLayer ПОДНИМАЕТСЯ ВСЕГДА первым) · `tryStart3D` 352–380 (webgpu→webgl2→off, ошибка=тихий лог) · `syncSceneToState` 382–413 (⚠️ копирует только owned/hidden/visible/capturing — `lost/quiet/defense/drain` в scene НЕ синхронизируются) · `resizeCanvas` 415 · `fitCamera` 428–436 ·
проекции/подписи: `projectToScreen` 437, `updateLabels` 449–496 · `bindResize` 498–505 ·
`loop` (rAF) 507–575: scene.update→camera.update→buildView→renderer.render→**guaranteed.render ВСЕГДА**→updateLabels→F3-строки (build/render/backend/nodes/cam/modem) + FPS/music-строка ·
ввод: `bindCanvas` 577–611 (pointer drag/wheel/dblclick; клик=pointerup без сдвига) · `screenToWorld` 613, `projectNode` 620, `pickNode` 631–649 (ближайший ≤12px по ВСЕМ visible) · `handleClick` 659–690 (owned→выделение+МАШИНА; isp→⚠️ см. §8.1; ring-гейт; пусто→сброс) · `flashTooltip` 692 · `updateHover` 702–742 (tooltip со статами из state) ·
`updateHud/renderLog/renderNews` 744–775 · настройки `openSettings` 777–865 (слайдеры music/effects, тоглы anims/showIntro/autoMode, select renderBackend — без перезапуска движка) ·
МАШИНА: `openMachinePanel` 868–894 · `renderMachineBody` 896–954 (SVG-схема, пипсы defense, риск-цвет <1/<5/≥5, слайдер дренажа→живой пересчёт+`state:change`, кнопка терминала, искры ≥25) · `svgSchema` 956–974 ·
ЭВОЛЮЦИЯ: `openEvolutionPanel` 978–1004 (evolutionOpen→музыка kernel) · `renderEvolutionBody` 1006–1048 · `typewriteKernel` 1050–1070 ·
HIDING: `openHiding` 1079–1102 · `hidingClose` 1104–1114 · `startHidingWaves/renderWave` 1116–1170 (⚠️ клик по ЛЮБОЙ кнопке=успех волны, id не проверяется; телеграф включается первым интервалом 100мс) ·
`openAbout` 1173 · `toggleFullscreen` 1195 · МУЗЫКА: `openMusicPanel` 1210–1232, `renderMusicBody` 1234–1295 (⚠️ кнопка «тема меню» рендерится только у трека awakening) ·
подписки шины 1297–1443: state→HUD+updateContext; network→syncScene; ring→волна; capture:start→модем по году; capture:done→луч+волна+**sync+fitCamera**+sfx; av:open×2 (alarm+openModal / track av); av:close×2; hiding:open (notice+пауза+модалка); hiding:close (пауза+alarm off); node:noticed (пульс+sfx+hidingStart); node:lost (glitch-sscene при anims + `triggerLostOverlay` 1391–1424 ВСЕГДА + modemDrop/loss) · `destroy` 1445–1457.

### `js/main.js` (42)
`LOS.boot(root)` 12–28 (title, ui.mount, bindResize, intro.mount, emit app:ready) · autoBoot 30–41.

### `css/style.css` (1218)
`:root`-переменные 9–24 (⚠️ `--accent` и `--text-dim` НЕ определены, но используются с §854 — цвета тихо отваливаются в inherit) ·
база/экраны 26–75 · меню 77–139 · игровой экран/HUD/topbar 141–239 · сцена/side/panels 241–325 · tooltip 327–347 · F3 349–370 · модалки 372–421 · настройки 423–482 · терминал+`.btn` 484–579 · AV 581–685 ·
интро/брифинг 687–838 · скроллбары 840–852 · мёртвый `.overlay-backend-msg/.backend-msg` 854–903 (бэкенд-панель удалена в v1.0.2, CSS остался) ·
Этап2 МАШИНА 905–983 · ЭВОЛЮЦИЯ 985–1058 · HIDING 1060–1090 · v1.0.1 подписи узлов 1092–1110 · МУЗЫКА 1112–1136 · v1.0.2 canvas2d/build 1138–1152 · v1.0.3 label-selected 1154–1160, глитч-оверлей+`@keyframes los-red-flash/los-shake` 1162–1218.

### `smoke-test.cjs` (872) — регресс
Mock DOM 18–144 · mock WebGL2 146–195 · sandbox/localStorage 197–270 · vm-загрузка 12 файлов в порядке index.html 272–292 ·
данные 294–326 · сцена/камера/view 328–463 · ядро+сейв v6/v5 465–553 · UI-каркас+mock-рендер 555–598 ·
Этап2 (дренаж/риск/модули/кража/подсказки/hiding/звук/контексты) 600–737 · v1.0.3 (модем/1-трек/pick) 739–795 · интро fake-timers регресс 797–850 · настройки 852–866 · финал/exit-code 868–872.
⚠️ Тесты идут в обход живого клика (`tryCaptureNode`/`openMachinePanel` напрямую) — баг §8.1 они не ловят.

## 8. ⚠️ Мёртвая/неподключённая проводка (проверено по коду — учитывать в ТЗ!)

1. **🔴 Софтлок ISP-1 (вероятно, критично):** `ui.js handleClick` 678–685 — клик по ISP-1 при `!ringRevealed` показывает «Маршрута нет» и `return`, т.е. AV-конфликт через живой клик **не открывается никогда** (кольцо открывается победой в AV). Smoke проходит мимо — дёргает `LOS.tryCaptureNode('ISP-1')` напрямую. Первое ТЗ на фикс, вероятно, сюда. **Исправлено постановкой:** `TZ-v1.0.5-REWORK.md` этап A (диагноз клика подтверждён: `pickNode` ui.js:644 двойная конверсия NDC→пиксели, исключения нет).
2. **Мёртвые модификаторы модулей:** `captureSlots` (thread, core 258/269) нигде не применяется; `avVectorChanceBonus`/`avCostMult` (core 380/387) не вызываются из `av.js` — цена/шанс векторов в дуэли сырые из gamedata; `state.avWavePenalty` (avlog −1 волна, core 538) пишется/сейвится, но `av.js` всегда играет `DATA.av.waves` волн.
3. **AV auto-counter не срабатывает:** `av.js renderWave` 164–167 при autoCounter дизаблит кнопку, но таймер всё равно вызывает `applyAction(false)` — авто-контр не засчитывается (186+ не проверяет auto).
4. **Hiding без проверки контр-действия:** клик по любой из 3 кнопок = волна отражена (ui 1151–1169), `data-hiding` id не сравнивается с требуемым.
5. **scene не получает lost/quiet:** `syncSceneToState` (ui 382–413) не копирует их → 3D-глиф и GuaranteedLayer (scene.js 279/289/767) lost-состояние узла фактически не видят (owned просто становится false).
6. **Flat2DRenderer мёртв:** `tryStart3D` при `flat2d` сразу `onDone()` (ui 352–356) — рендерер никогда не создаётся; сам он ещё и берёт 2d-context с WebGL-canvas (scene 689–696).
7. **Прочее мелкое:** кнопка темы меню только у `awakening` (ui ~1272); `renderBackend`-select не перезапускает движок; `capture:done` каждый раз делает `fitCamera` (сбрасывает ручную камеру); pad-осцилляторы не в `_voices` (audio 390+); фазы роста detection в tick суммируют вероятностиnotice-chance (614–663) — порог заметности фактически detection≥70.
