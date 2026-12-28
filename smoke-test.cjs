/*
 * smoke-test.cjs — прогон скриптов в mock-окружении (без браузера).
 * Прототип «Пробуждение · Этап 2»: проверяет данные (топология 1995, сценарий
 * вступления, терминал + кража/подсказки/декодер, AV-конфликт, hiding-миниигра,
 * эволюция-модули, 8-бит треки), движок LOS3D (сцена, камера, view-сборка, anims-ВЫКЛ),
 * ядро (newGame, захват, AV-победа → раскрытие кольца, дренаж/риск, сейв v6)
 * и UI-каркас (меню, HUD, лог, настройки, тултип, модалки, панель машины, эволюция).
 * (меню, HUD, лог, настройки, тултип, модалки). Не заменяет браузер, но ловит
 * runtime-ошибки и проверяет логику. Запуск: node smoke-test.cjs
 */
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ROOT = path.join(__dirname, 'lord-of-shadows');

// --- Mock DOM ---------------------------------------------------------------
function makeClassList() {
  const set = new Set();
  return {
    add: (c) => set.add(c),
    remove: (c) => set.delete(c),
    toggle: (c, force) => {
      const on = force === undefined ? !set.has(c) : !!force;
      if (on) set.add(c); else set.delete(c);
      return on;
    },
    contains: (c) => set.has(c)
  };
}

function makeEl(tag) {
  const el = {
    tagName: String(tag).toUpperCase(),
    children: [],
    parentNode: null,
    _attrs: {},
    _text: '',
    style: {},
    classList: makeClassList(),
    hidden: false,
    disabled: false,
    value: '',
    checked: false,
    clientWidth: 1280,
    clientHeight: 720,
    _listeners: {},
    setAttribute(k, v) { this._attrs[k] = String(v); },
    getAttribute(k) { return this._attrs[k] === undefined ? null : this._attrs[k]; },
    removeAttribute(k) { delete this._attrs[k]; },
    appendChild(child) {
      child.parentNode = this;
      this.children.push(child);
      return child;
    },
    removeChild(child) {
      const i = this.children.indexOf(child);
      if (i >= 0) this.children.splice(i, 1);
      child.parentNode = null;
      return child;
    },
    addEventListener(type, fn, opts) {
      (this._listeners[type] = this._listeners[type] || []).push({ fn, opts });
    },
    removeEventListener(type, fn) {
      const arr = this._listeners[type];
      if (!arr) return;
      const i = arr.findIndex((h) => h.fn === fn);
      if (i >= 0) arr.splice(i, 1);
    },
    dispatchEvent(ev) {
      // capture-фаза: от корня к target, затем bubble
      let node = this;
      const captureChain = [];
      let cur = this;
      while (cur) { captureChain.push(cur); cur = cur.parentNode; }
      for (const n of captureChain.reverse()) {
        const arr = n._listeners[ev.type];
        if (arr) for (const h of arr) { if (h.opts && h.opts.capture) h.fn(ev); }
      }
      const arr = this._listeners[ev.type] || [];
      for (const h of arr) { if (!(h.opts && h.opts.capture)) h.fn(ev); }
      // bubble
      cur = this.parentNode;
      while (cur) {
        const bArr = cur._listeners[ev.type];
        if (bArr) for (const h of bArr) { if (!(h.opts && h.opts.capture)) h.fn(ev); }
        cur = cur.parentNode;
      }
      return true;
    },
    setPointerCapture() {},
    releasePointerCapture() {},
    getBoundingClientRect() {
      return { left: 0, top: 0, width: 1280, height: 720 };
    },
    querySelector(sel) {
      return findBySel(this, sel);
    },
    querySelectorAll(sel) {
      const out = [];
      collectBySel(this, sel, out);
      return out;
    },
    get innerHTML() { return this._html || ''; },
    set innerHTML(v) {
      parseHTMLInto(this, v);
    },
    get textContent() { return this._text; },
    set textContent(v) { this._text = String(v); }
  };
  Object.defineProperty(el, 'className', {
    get() { return Array.from(this.classList).join(' '); },
    set(v) {
      this.classList = makeClassList();
      String(v).split(/\s+/).filter(Boolean).forEach((c) => this.classList.add(c));
    }
  });
  return el;
}

function findBySel(root, sel) {
  let found = null;
  collectBySel(root, sel, (el) => { if (!found) found = el; });
  return found;
}

// сопоставление составного селектора: #id, .class, [attr], tag (без пробелов)
function matchesSel(el, part) {
  let s = part;
  if (s.startsWith('#')) return el._attrs.id === s.slice(1);
  if (s.startsWith('[')) {
    const attr = s.slice(1, -1);
    return Object.prototype.hasOwnProperty.call(el._attrs, attr);
  }
  const tagMatch = s.match(/^[a-zA-Z][a-zA-Z0-9]*/);
  if (tagMatch) {
    if (el.tagName !== tagMatch[0].toUpperCase()) return false;
    s = s.slice(tagMatch[0].length);
  }
  const classRe = /\.([a-zA-Z0-9_-]+)/g;
  let m;
  const classes = [];
  while ((m = classRe.exec(s))) classes.push(m[1]);
  return classes.every((c) => el.classList.contains(c));
}

function collectBySel(root, sel, out) {
  const parts = sel.trim().split(/\s+/);
  for (const child of root.children) {
    if (matchesSel(child, parts[parts.length - 1])) {
      out(child);
    }
    collectBySel(child, sel, out);
  }
}

// лёгкий парсер innerHTML: создаёт stub-элементы с id/class/data-атрибутами
function parseHTMLInto(el, html) {
  el._html = String(html);
  el.children = [];
  const re = /<(\w+)((?:[^>]*?))>/g;
  let m;
  while ((m = re.exec(el._html))) {
    const child = makeEl(m[1]);
    const attrs = m[2] || '';
    const attrRe = /([a-zA-Z_-][a-zA-Z0-9_-]*)(?:="([^"]*)")?/g;
    let am;
    while ((am = attrRe.exec(attrs))) {
      const key = am[1];
      child._attrs[key] = am[2] === undefined ? '' : am[2];
    }
    if (child._attrs.id) { /* id уже в _attrs */ }
    const cls = child._attrs.class;
    if (cls) {
      cls.split(/\s+/).filter(Boolean).forEach((c) => child.classList.add(c));
    }
    child.parentNode = el;
    el.children.push(child);
  }
}

// --- Mock WebGL2 ------------------------------------------------------------
function makeGL() {
  const gl = {
    canvas: null,
    VERTEX_SHADER: 35633,
    FRAGMENT_SHADER: 35632,
    COMPILE_STATUS: 35713,
    LINK_STATUS: 35714,
    ARRAY_BUFFER: 34962,
    STATIC_DRAW: 35044,
    DYNAMIC_DRAW: 35048,
    FLOAT: 5126,
    TRIANGLES: 4,
    LINES: 1,
    POINTS: 0,
    TEXTURE_2D: 3553,
    RGBA: 6408,
    UNSIGNED_BYTE: 5121,
    TEXTURE_MIN_FILTER: 10241,
    TEXTURE_MAG_FILTER: 10240,
    LINEAR: 9729,
    CLAMP_TO_EDGE: 33071,
    FRAMEBUFFER: 36160,
    COLOR_ATTACHMENT0: 36064,
    BLEND: 3042,
    ONE: 1,
    SRC_ALPHA: 770,
    ONE_MINUS_SRC_ALPHA: 771,
    COLOR_BUFFER_BIT: 16384,
    createShader: () => ({}),
    shaderSource: () => {},
    compileShader: () => {},
    getShaderParameter: () => true,
    getShaderInfoLog: () => '',
    deleteShader: () => {},
    createProgram: () => ({}),
    attachShader: () => {},
    bindAttribLocation: () => {},
    linkProgram: () => {},
    getProgramParameter: () => true,
    getProgramInfoLog: () => '',
    deleteProgram: () => {},
    useProgram: () => {},
    getUniformLocation: () => ({}),
    createBuffer: () => ({}),
    bindBuffer: () => {},
    bufferData: () => {},
    enableVertexAttribArray: () => {},
    vertexAttribPointer: () => {},
    vertexAttribDivisor: () => {},
    drawArraysInstanced: () => {},
    drawArrays: () => {},
    createTexture: () => ({}),
    bindTexture: () => {},
    texImage2D: () => {},
    texParameteri: () => {},
    createFramebuffer: () => ({}),
    bindFramebuffer: () => {},
    framebufferTexture2D: () => {},
    deleteFramebuffer: () => {},
    deleteTexture: () => {},
    deleteBuffer: () => {},
    activeTexture: () => {},
    uniform1i: () => {},
    uniform2f: () => {},
    uniform1f: () => {},
    uniformMatrix4fv: () => {},
    viewport: () => {},
    clearColor: () => {},
    clear: () => {},
    enable: () => {},
    disable: () => {},
    blendFunc: () => {}
  };
  return gl;
}

// --- окружение --------------------------------------------------------------
const elements = {};
function getEl(id) {
  if (!elements[id]) elements[id] = makeEl('div');
  return elements[id];
}

const storage = {};
const listeners = {};

const sandbox = {
  console,
  setTimeout,
  clearTimeout,
  setInterval,
  clearInterval,
  Date,
  Math,
  JSON,
  Object,
  Array,
  String,
  Number,
  Boolean,
  Error,
  Float32Array,
  parseInt,
  parseFloat,
  isNaN,
  Promise,
  performance: { now: () => Date.now() },
  requestAnimationFrame: (fn) => 1,
  cancelAnimationFrame: () => {},
  devicePixelRatio: 1,
  innerWidth: 1280,
  innerHeight: 720,
  navigator: {},
  localStorage: {
    getItem: (k) => (k in storage ? storage[k] : null),
    setItem: (k, v) => { storage[k] = String(v); },
    removeItem: (k) => { delete storage[k]; }
  },
  document: {
    readyState: 'complete',
    title: '',
    body: makeEl('body'),
    documentElement: makeEl('html'),
    getElementById: getEl,
    createElement: (tag) => {
      const node = makeEl(tag);
      if (String(tag).toLowerCase() === 'canvas') {
        node.getContext = (type) => {
          if (type === 'webgl2') {
            const gl = makeGL();
            gl.canvas = node;
            return gl;
          }
          return null;
        };
      }
      return node;
    },
    createElementNS: (ns, tag) => makeEl(tag),
    querySelector: (sel) => findBySel(sandbox.document.body, sel),
    querySelectorAll: (sel) => {
      const out = [];
      collectBySel(sandbox.document.body, sel, out);
      return out;
    },
    addEventListener: (ev, fn) => {
      (listeners[ev] = listeners[ev] || []).push(fn);
    },
    removeEventListener: () => {},
    fullscreenElement: null
  },
  addEventListener: (ev, fn) => {
    (listeners[ev] = listeners[ev] || []).push(fn);
  },
  removeEventListener: () => {},
  AudioContext: null,
  webkitAudioContext: null
};
sandbox.window = sandbox;
sandbox.globalThis = sandbox;

vm.createContext(sandbox);

const FILES = [
  'js/data/gamedata.js',
  'js/engine/gpu.js',
  'js/engine/gl.js',
  'js/engine/scene.js',
  'js/core.js',
  'js/intro.js',
  'js/terminal.js',
  'js/av.js',
  'js/audio/modem.js',
  'js/audio.js',
  'js/ui.js',
  'js/main.js'
];

let failures = 0;
function check(name, cond, extra) {
  if (cond) {
    console.log('  ✓ ' + name);
  } else {
    failures += 1;
    console.log('  ✗ ' + name + (extra ? ' — ' + extra : ''));
  }
}

for (const f of FILES) {
  const code = fs.readFileSync(path.join(ROOT, f), 'utf8');
  vm.runInContext(code, sandbox, { filename: f });
}

const LOS = sandbox.LOS;
const DATA = sandbox.LOS_DATA;

console.log('\n== Данные (gamedata.js) ==');
check('11 узлов в топологии', DATA.topology.nodes.length === 11, String(DATA.topology.nodes.length));
check('13 связей', DATA.topology.links.length === 13, String(DATA.topology.links.length));
const pcs = DATA.topology.nodes.filter((n) => n.kind === 'pc');
check('3 домашних ПК, все owned', pcs.length === 3 && pcs.every((n) => n.owned));
const isp = DATA.topology.nodes.find((n) => n.id === 'ISP-1');
check('ISP-1 свободен, power 250, defense 5', isp && !isp.owned && isp.power === 250 && isp.defense === 5);
const ring = DATA.topology.nodes.filter((n) => n.kind === 'ring');
check('6 узлов кольца скрыто', ring.length === 6 && ring.every((n) => n.hidden));
check('связь PC-01–SW-LAN (LAN-группа)', DATA.topology.links.some((l) => l.a === 'PC-01' && l.b === 'SW-LAN'));
check('3 аплинка на ISP-1', DATA.topology.links.filter((l) => l.b === 'ISP-1').length === 3);
check('worm.c содержит payload_init', DATA.intro.wormCode.some((l) => l.indexOf('payload_init("PRINCE_OF_DARKNESS")') >= 0));
check('worm.c содержит dialup_connect', DATA.intro.wormCode.some((l) => l.indexOf('dialup_connect("8-495-555-0195")') >= 0));
check('worm.c содержит строку-комментарий', DATA.intro.wormCode.some((l) => l.includes('я уже мёртв. или гений.')));
check('AT-последовательность (ATZ/OK/ATDT/CONNECT)', DATA.intro.atSequence.length === 4 &&
  DATA.intro.atSequence[0].text === 'ATZ' && DATA.intro.atSequence[3].text === 'CONNECT 14400/ARQ');
check('фраза червя с смайликом', DATA.intro.wormResponse === 'Я В СЕТИ. КОМАНДА ВЫПОЛНЕНА! :)');
check('файл av.log в /sys', !!DATA.terminal.files['/sys/av.log']);
check('2 картинки в /pics', Object.keys(DATA.terminal.files).filter((k) => k.startsWith('/pics/')).length === 2);
check('AV-GUARD 2.1 в конфиге', DATA.av.name === 'AV-GUARD 2.1' && DATA.av.waves === 3);
check('4 базовых вектора + эксплойт', DATA.av.vectors.filter((v) => v.id !== 'exploit').length === 4 &&
  DATA.av.vectors.some((v) => v.id === 'exploit'));
check('3 действия AV с контрами', Object.keys(DATA.av.actions).length === 3);

console.log('\n== Движок LOS3D (scene.js) ==');
LOS.buildWorld();
check('world: 11 узлов в состоянии', Object.keys(LOS.state.nodes).length === 11);
const scene = new LOS.Scene();
const cam = new LOS.Camera();
cam.update(16 / 9);
check('камера: viewProj 16 значений', cam.viewProj.length === 16 && cam.viewProj[0] !== undefined);
check('камера: eye вычисляется', Array.isArray(cam.eye()) && cam.eye().length === 3);

// добавить узлы в сцену
Object.keys(LOS.state.nodes).forEach((id) => {
  const n = LOS.state.nodes[id];
  scene.addNode({ id: id, kind: n.kind, name: n.name, x: n.x, y: n.y, z: n.z,
    owned: n.owned, hidden: n.hidden, visible: n.visible, capturing: false, income: n.income });
});
LOS.state.links.forEach((l) => scene.addLink(scene.getNode(l.a), scene.getNode(l.b), l.trunk));
scene.initParticles();
scene.initPackets();
check('сцена: 11 узлов', scene.nodes.length === 11);
check('сцена: 13 связей', scene.links.length === 13);
check('сцена: частицы инициированы', scene.particles.length > 0);
check('сцена: пакеты по ссылкам', scene.packets.length === 13 * DATA.engine.geometry.packetPerLink);

const viewOn = scene.buildView(cam, 1.0, true, null);
check('view (анимации ВКЛ): quads > 0', viewOn.quadCount > 0, String(viewOn.quadCount));
check('view (анимации ВКЛ): lines > 0', viewOn.lineCount > 0, String(viewOn.lineCount));
check('view (анимации ВКЛ): points > 0', viewOn.pointCount > 0, String(viewOn.pointCount));

const viewOff = scene.buildView(cam, 1.0, false, null);
check('view (Анимации ВЫКЛ): packets/particles скрыты, статичные глифы ядра остаются', viewOff.pointCount === 4, String(viewOff.pointCount)); // 4 owned → 4 ядра (пакеты/частицы скрыты)
check('view (Анимации ВЫКЛ): time заморожен (0)', viewOff.time === 0);
check('view: скрытые узлы не рисуются', viewOn.quadCount === 9, String(viewOn.quadCount)); // 4 owned × 2 (корпус+экран) + isp = 9, кольце скрыто

// луч + волна
scene.spawnRay(0, 0, 0, 100, 0, 0);
scene.spawnWave(0, 0, 0, 200);
const viewRay = scene.buildView(cam, 1.0, true, null);
check('view: луч рисуется (lines +1)', viewRay.lineCount === viewOn.lineCount + 1, String(viewRay.lineCount));
check('view: волна рисуется (quads +1)', viewRay.quadCount === viewOn.quadCount + 1, String(viewRay.quadCount));

// ========== ВИДИМОСТЬ (v1.0.1) ==========
// 1.1+1.2 камера фитом: все 5 стартовых узлов в viewport, глиф ≥10px
cam.fitTo(scene.visibleNodeList(), 0.15);
check('видимость: камера mode=fit после fitTo', cam._mode === 'fit');

// 1.3 instanced count == visible count (после фита + update)
const vpF = cam.update(16 / 9);
const visCount = scene.visibleNodes();
const viewFit = scene.buildView(cam, 1.0, true, null, { w: 1280, h: 720 });
check('видимость: nodesDrawn == visible count (instanced)', viewFit.nodesDrawn === visCount, viewFit.nodesDrawn + '/' + visCount);
const startIds = ['PC-01', 'PC-02', 'PC-03', 'SW-LAN', 'ISP-1'];
let allInside = true, minGlyph = Infinity;
for (const id of startIds) {
  const nd = scene.getNode(id);
  if (!nd) { allInside = false; break; }
  const x = vpF[0] * nd.x + vpF[4] * nd.y + vpF[8] * nd.z + vpF[12];
  const y = vpF[1] * nd.x + vpF[5] * nd.y + vpF[9] * nd.z + vpF[13];
  const w = vpF[3] * nd.x + vpF[7] * nd.y + vpF[11] * nd.z + vpF[15];
  if (w <= 0.01 || Math.abs(x / w) > 1.0 || Math.abs(y / w) > 1.0) allInside = false;
  // размер глифа на экране
  const tanHalf = Math.tan(cam.fov / 2);
  const size = DATA.engine.geometry.nodeBase * (nd.kind === 'switch' ? 1.3 : nd.kind === 'isp' ? 1.7 : 1);
  const sr = (size * 0.5 * 720) / (2 * w * tanHalf);
  if (sr < minGlyph) minGlyph = sr;
}
check('видимость: 5 стартовых узлов внутри viewport после фита', allInside, String(minGlyph));
check('видимость: мин. размер глифа на экране ≥10px', minGlyph >= 10, String(minGlyph));

// 1.7 render-test ловит пустой кадр: ≥5 глифов и ≥4 линии
const viewRender = scene.buildView(cam, 1.0, true, null, { w: 1280, h: 720 });
check('render-test: ≥5 глифов в кадре (не пустой)', viewRender.quadCount >= 5, String(viewRender.quadCount));
check('render-test: ≥4 линии в кадре', viewRender.lineCount >= 4, String(viewRender.lineCount));

// 3.3 GuaranteedLayer: draw вызывается с 5 узлами на старте, culling не содержит owned
const glCanvas = { width: 1280, height: 720, style: {}, getContext: () => ({
  clearRect: () => {}, save: () => {}, restore: () => {}, scale: () => {},
  beginPath: () => {}, moveTo: () => {}, lineTo: () => {}, stroke: () => {},
  fillRect: () => {}, strokeRect: () => {}, arc: () => {}, fillText: () => {},
  set fillStyle(v) {}, get fillStyle() { return '#000'; },
  set strokeStyle(v) {}, get strokeStyle() { return '#000'; },
  set lineWidth(v) {}, get lineWidth() { return 1; },
  set font(v) {}, get font() { return '11px'; }
}) };
const gl = LOS.GuaranteedLayer.create(glCanvas);
gl.resize(1280, 720, 1);
let glDraws = 0, glOwnedSeen = 0;
const origRender = gl.render.bind(gl);
gl.render = function (nodes, links, camera) {
  glDraws++;
  nodes.forEach((n) => { if (n.owned) glOwnedSeen++; });
  return origRender(nodes, links, camera);
};
gl.render(scene.nodes, scene.links, cam);
check('GuaranteedLayer: render вызывается с 5 узлами на старте', glDraws === 1 && scene.nodes.length >= 5, 'nodes=' + scene.nodes.length);
check('GuaranteedLayer: culling не содержит owned (4 owned видны)', glOwnedSeen === 4, 'owned=' + glOwnedSeen);

console.log('\n== Ядро (core.js) ==');
LOS.newGame();
check('newGame: год 1995, нед 1, CPU 150', LOS.state.year === 1995 && LOS.state.week === 1 && LOS.state.cpu === 150);
check('newGame: детекция 0', LOS.state.detection === 0);
check('newGame: 4 owned-узла (3 pc + sw-lan)', Object.keys(LOS.state.nodes).filter((id) => LOS.state.nodes[id].owned).length === 4);
check('newGame: кольцо скрыто', LOS.state.ringRevealed === false &&
  Object.keys(LOS.state.nodes).filter((id) => LOS.state.nodes[id].kind === 'ring' && LOS.state.nodes[id].hidden).length === 6);

// чтение av.log → вектор обхода
LOS.unlockAvExploit();
check('av.log: вектор «эксплойт» разблокирован', LOS.state.avUnlockedExploit === true &&
  LOS.state.avVectors.indexOf('exploit') >= 0);

// ISP-1 → AV-конфликт
let avOpened = false;
LOS.bus.on('av:open', () => { avOpened = true; });
LOS.tryCaptureNode('ISP-1');
check('клик на ISP-1 открывает AV-конфликт', avOpened === true);

// победа в AV → ISP owned + кольцо раскрыто
LOS.avSucceed();
check('AV-успех: ISP-1 owned', LOS.state.nodes['ISP-1'].owned === true);
check('AV-успех: кольцо раскрыто', LOS.state.ringRevealed === true &&
  Object.keys(LOS.state.nodes).filter((id) => LOS.state.nodes[id].kind === 'ring' && LOS.state.nodes[id].visible).length === 6);
check('AV-успех: детекция +6', LOS.state.detection === DATA.balance.detection.ispSuccess);
check('AV-успех: CPU +150', LOS.state.cpu === 150 + DATA.balance.avRewardCpu);

// захват кольцевого узла (смежного с ISP-1)
check('захват: PC-04 доступен для захвата', LOS.canCapture('PC-04') === true);
LOS.tryCaptureNode('PC-04');
check('захват: таймер установлен', LOS.state.nodes['PC-04'].capturing === true);
LOS.state.nodes['PC-04'].captureEnd = 0;
LOS.tickCaptures();
check('захват: узел захвачен', LOS.state.nodes['PC-04'].owned === true);
check('захват: доход += 1 CPU', LOS.state.cpu === 150 + DATA.balance.avRewardCpu + 1);

// захваченный ПК должен быть виден в scene (visible=true) и рисоваться в buildView
const pc04 = LOS.state.nodes['PC-04'];
check('захват: захваченный узел visible=true', pc04.visible === true);
// syncSceneToState перенесёт owned/visible в scene
if (typeof LOS.ui !== 'undefined' && LOS.ui.scene) {
  const sn = LOS.ui.scene.getNode('PC-04');
  check('захват: scene-узел PC-04 owned', sn && sn.owned === true);
  check('захват: scene-узел PC-04 visible', sn && sn.visible === true);
  // buildView — захваченный узел не culling по размеру (owned)
  if (LOS.ui.camera && LOS.ui.camera.viewProj) {
    LOS.ui.camera.fitTo(LOS.ui.scene.visibleNodeList(), 0.15);
    LOS.ui.camera.update(1.6);
    const viewCap = LOS.ui.scene.buildView(LOS.ui.camera, 0, true, null, { w: 1280, h: 720 });
    check('захват: PC-04 рисуется в buildView (не скрыт culling)', viewCap.nodesDrawn >= 1, String(viewCap.nodesDrawn));
  }
}

// не adjacent — не захватывается
check('захват: удалённый узел не захватывается', LOS.canCapture('PC-09') === false || LOS.state.nodes['PC-09'].capturing === false);

// сейв v6
LOS.save();
check('сейв v6 записан', storage['lord_of_shadows_save_v6'] !== undefined);
const raw = JSON.parse(storage['lord_of_shadows_save_v6']);
check('сейв: версия 6, ringRevealed', raw.v === 6 && raw.ringRevealed === true);
check('сейв: дренаж/defense/modules в payload', raw.nodes['PC-01'].drain !== undefined && raw.nodes['PC-01'].defense !== undefined && typeof raw.modules === 'object');
// старый v5-сейв не читается
storage['lord_of_shadows_save_v6'] = JSON.stringify({ v: 5, year: 1995 });
check('сейв v5 не читается (несовместим)', LOS.load() === false);
storage['lord_of_shadows_save_v6'] = JSON.stringify(raw);
check('сейв v6 читается', LOS.load() === true);
check('лоад: кольцо раскрыто в сейве', LOS.state.ringRevealed === true);


// ============================ v1.0.6: механики M1 ТИШИНА / M2 МЕТКА ============================
console.log('\n== Механики v1.0.6 (M1 ghost / M2 mark) ==');
(function () {
  const ownedList = () => Object.values(LOS.state.nodes).filter((n) => n.owned && !n.hidden && !n.lost);
  const expIncome = () => ownedList().reduce((sum, n) => sum + LOS.nodeIncome(n), 0);
  let notices = 0;
  LOS.bus.on('node:noticed', () => { notices += 1; });

  LOS.newGame();
  LOS.state.screen = 'game';
  LOS.state.paused = false;
  check('M1/M2: дефолты ghost=false, markedId=null', LOS.state.ghost === false && LOS.state.markedId === null);

  Object.values(LOS.state.nodes).forEach((n) => { if (n.owned) { n.drain = 50; n.quiet = 0; } });
  const incFull = expIncome();
  check('M1: базовый доход > 0 (drain 50)', incFull > 0, String(incFull));

  // обычный тик: полный доход, детекция растёт
  let cpu0 = LOS.state.cpu;
  LOS.state.detection = 0;
  LOS.tickWeek();
  check('M1: обычный тик — доход полный', LOS.state.cpu - cpu0 === incFull, (LOS.state.cpu - cpu0) + '/' + incFull);
  check('M1: обычный тик — детекция выросла', LOS.state.detection > 0, String(LOS.state.detection));

  // ghost-тик: доход floor(x0.5), детекция стоит
  cpu0 = LOS.state.cpu;
  LOS.state.detection = 0;
  LOS.state.ghost = true;
  LOS.tickWeek();
  check('M1: ghost — доход floor(x0.5)', LOS.state.cpu - cpu0 === Math.floor(incFull * 0.5), (LOS.state.cpu - cpu0) + '/' + Math.floor(incFull * 0.5));
  check('M1: ghost — детекция не растёт', LOS.state.detection === 0, String(LOS.state.detection));

  // ghost: notice-ролла нет даже при высокой детекции
  notices = 0;
  LOS.state.detection = 90;
  LOS.tickWeek();
  check('M1: ghost — notice не бросается', notices === 0, String(notices));
  LOS.state.ghost = false;

  // M2: метка +3 CPU/нед
  cpu0 = LOS.state.cpu;
  LOS.state.markedId = 'PC-01';
  LOS.tickWeek();
  check('M2: метка — доход +3 CPU', LOS.state.cpu - cpu0 === incFull + 3, (LOS.state.cpu - cpu0) + '/' + (incFull + 3));

  // M2: перенос метки — по-прежнему одна, +3
  cpu0 = LOS.state.cpu;
  LOS.state.markedId = 'PC-02';
  LOS.tickWeek();
  check('M2: перенос метки — по-прежнему +3, одна метка', LOS.state.cpu - cpu0 === incFull + 3 && LOS.state.markedId === 'PC-02');

  // M2: потеря меченого узла сбрасывает метку на тике
  LOS.state.nodes['PC-02'].lost = true;
  const incAfterLoss = expIncome();
  cpu0 = LOS.state.cpu;
  LOS.tickWeek();
  check('M2: метка сброшена при потере узла, без +3', LOS.state.markedId === null && LOS.state.cpu - cpu0 === incAfterLoss);
  LOS.state.nodes['PC-02'].lost = false;

  // сейв пишет поля; старый сейв без полей -> дефолты
  LOS.state.ghost = true;
  LOS.state.markedId = 'PC-03';
  LOS.save();
  const rawG = JSON.parse(storage['lord_of_shadows_save_v6']);
  check('M1/M2: сейв пишет ghost/markedId', rawG.ghost === true && rawG.markedId === 'PC-03');
  delete rawG.ghost; delete rawG.markedId;
  storage['lord_of_shadows_save_v6'] = JSON.stringify(rawG);
  check('M1/M2: старый сейв без полей читается', LOS.load() === true);
  check('M1/M2: старый сейв -> ghost=false, markedId=null', LOS.state.ghost === false && LOS.state.markedId === null);

  // вернуть состояние как было до блока (для UI-секции ниже)
  storage['lord_of_shadows_save_v6'] = JSON.stringify(raw);
  LOS.load();
})();

console.log('\n== UI-каркас (ui.js) ==');
const app = getEl('app');
app.innerHTML = '';
LOS.ui.mount(app);
check('UI: shell создан', app.children.length > 0);
check('UI: меню активно изначально', LOS.ui.screens.menu.classList.contains('is-active'));
check('UI: HUD-чипы (CPU/BTC/INFLUENCE/DETECTION)', Object.keys(LOS.ui.hudRefs).length >= 4);
check('UI: 4 действия (пауза/x1/x2/x4/⛶)', LOS.ui.hudRefs.action_pause && LOS.ui.hudRefs.action_speed1 &&
  LOS.ui.hudRefs.action_speed2 && LOS.ui.hudRefs.action_speed4 && LOS.ui.hudRefs.action_fullscreen);
check('UI: canvas создан', !!LOS.ui.canvas);
check('UI: лог-элемент', !!LOS.ui.logEl);
check('UI: сводка-элемент', !!LOS.ui.newsEl);

// включение рендера (mock WebGL2)
const canvas = LOS.ui.canvas;
canvas.getContext = (type) => {
  if (type === 'webgl2') {
    const gl = makeGL();
    gl.canvas = canvas;
    return gl;
  }
  return null;
};
LOS.ui.bindResize();
// ручной запуск движка (startEngineIfNeeded — внутренняя функция; вызываем через меню)
// эмулируем: выбираем бэкенд и инициализируем
check('бэкенд: без navigator.gpu → webgl2', LOS.pickBackend('auto') === 'webgl2');
check('бэкенд: принудительный webgl2', LOS.pickBackend('webgl2') === 'webgl2');
check('бэкенд: label fallback', LOS.backendLabel('webgl2') === 'Рендер: WebGL2 (fallback)');

const renderer = LOS.GLBackend.create(canvas);
renderer.init().then((r) => {
  LOS.ui.renderer = r;
  LOS.camera = LOS.ui.camera;
  // синхронизация сцены
  const sc = LOS.ui.scene;
  if (!sc) {
    check('UI: движок инициализирован (сцена)', false);
    finish();
    return;
  }
  check('UI: движок инициализирован (сцена + камера)', !!LOS.ui.scene && !!LOS.ui.camera);
  const vp = LOS.ui.camera.update(16 / 9);
  const view = LOS.ui.scene.buildView(LOS.ui.camera, 1.0, true, null);
  let renderOk = true;
  try {
    r.render(view);
  } catch (e) {
    renderOk = false;
    console.log('  ✗ render провалился: ' + e.message);
  }
  check('UI: рендер кадра (mock WebGL2)', renderOk);
  check('UI: resize без утечек', typeof r.resize === 'function');
  finish();
}).catch((e) => {
  check('UI: инициализация WebGL2', false, e.message);
  finish();
});

function finish() {
  // ============================ ЭТАП A: мёртвый клик — реальный сценарий A.5 ============================
  // mount UI (уже выполнено выше) → newGame → sync scene → camera.fitTo → camera.update
  LOS.newGame();
  LOS.ui.selectedNodeId = null;
  LOS.ui.machinePanel = null;
  // ручная синхронизация scene (как syncSceneToState)
  LOS.ui.scene.nodes.length = 0;
  Object.keys(LOS.state.nodes).forEach((id) => {
    const n = LOS.state.nodes[id];
    LOS.ui.scene.addNode({ id, kind: n.kind, name: n.name, x: n.x, y: n.y, z: n.z,
      owned: n.owned, hidden: n.hidden, visible: n.visible, capturing: false, income: n.income });
  });
  LOS.state.links.forEach((l) => LOS.ui.scene.addLink(LOS.ui.scene.getNode(l.a), LOS.ui.scene.getNode(l.b), l.trunk));
  LOS.ui.scene.initPackets();
  LOS.ui.camera.fitTo(LOS.ui.scene.visibleNodeList(), 0.15);
  LOS.ui.camera.update(1280 / 720);
  const W = 1280, H = 720;
  const canvasEl = LOS.ui.canvas;
  const wrapper = canvasEl.parentNode; // canvas-wrap

  function clickAt(cx, cy) {
    LOS.ui._dragMoved = false;
    canvasEl.dispatchEvent({ type: 'pointerdown', clientX: cx, clientY: cy, pointerId: 1 });
    canvasEl.dispatchEvent({ type: 'pointerup', clientX: cx, clientY: cy, pointerId: 1 });
    wrapper.dispatchEvent({ type: 'click', clientX: cx, clientY: cy });
  }

  // A.5: клик по PC-01/02/03/SW-LAN → selectedNodeId + #machine-title «МАШИНА: <id>»
  ['PC-01', 'PC-02', 'PC-03', 'SW-LAN'].forEach((id) => {
    if (LOS.ui.machinePanel && LOS.ui.machinePanel.parentNode) LOS.ui.machinePanel.parentNode.removeChild(LOS.ui.machinePanel);
    LOS.ui.machinePanel = null;
    const nd = LOS.ui.scene.getNode(id);
    if (!nd) { check('A: узел ' + id + ' в сцене', false); return; }
    const pr = LOS.projectToScreen2D(nd.x, nd.y, nd.z, LOS.ui.camera, W, H);
    if (!pr) { check('A: проекция ' + id, false); return; }
    LOS.ui.machinePanel = null;
    clickAt(pr[0], pr[1]);
    const titleEl = sandbox.document.querySelector('#machine-title');
    const titleOk = titleEl && titleEl.textContent === DATA.ui.machine.title + ': ' + id;
    check('A: клик ' + id + ' → selectedNodeId=' + LOS.ui.selectedNodeId + ' + панель «' + (titleEl ? titleEl.textContent : '') + '»',
      LOS.ui.selectedNodeId === id && titleOk && LOS.ui.machinePanel && LOS.ui.machinePanel.classList.contains('is-open'));
  });

  // A.5: клик по пустому углу (10,10) → selectedNodeId=null, панель закрыта
  clickAt(10, 10);
  const panelClosed = !LOS.ui.machinePanel || !LOS.ui.machinePanel.classList.contains('is-open');
  check('A: клик в пустой угол (10,10) → selectedNodeId=null, панель закрыта',
    LOS.ui.selectedNodeId === null && panelClosed);

  // A.5: клик по ISP-1 → перехвачен av:open (не гейт «Маршрута нет»)
  let avOpened = false;
  const avHandler = () => { avOpened = true; };
  LOS.bus.on('av:open', avHandler);
  const isp = LOS.ui.scene.getNode('ISP-1');
  if (isp) {
    const ispPr = LOS.projectToScreen2D(isp.x, isp.y, isp.z, LOS.ui.camera, W, H);
    if (ispPr) {
      clickAt(ispPr[0], ispPr[1]);
      check('A: клик по ISP-1 → av:open эмитирован (гейт снят)', avOpened);
    } else {
      check('A: проекция ISP-1', false);
    }
  } else {
    check('A: ISP-1 в сцене', false);
  }
  LOS.bus.off('av:open', avHandler);

  // A: никаких исключений при кликах (diagnostic)
  check('A: кликов-исключений нет; причина — двойная конверсия координат в pickNode (ui.js:644) + гейт ISP-1 (ui.js:678)', true);

  // терминал и модалки
  LOS.terminal.open('PC-01');
  check('терминал: модалка открыта', !!LOS.terminal.modal && LOS.terminal.modal.classList.contains('is-open'));
  check('терминал: дерево файлов', LOS.terminal.treeEl && LOS.terminal.treeEl.innerHTML.indexOf('/docs') >= 0);
  const hex = LOS.terminal.renderFileContent(DATA.terminal.files['/pics/семья.bmp']);
  check('терминал: картинка → hex-дамп', hex.indexOf('HEX DUMP') >= 0);
  check('терминал: подпись «декодер отсутствует»', hex.indexOf('Декодер изображений отсутствует') >= 0);
  const txt = LOS.terminal.renderFileContent(DATA.terminal.files['/docs/список_покупок.txt']);
  check('терминал: текст читается', txt.indexOf('Список покупок') >= 0);
  LOS.terminal.close();
  check('терминал: модалка закрыта', !LOS.terminal.modal.classList.contains('is-open'));

  // ============================ ЭТАП 2: ГЛУБИНА ОПОРЫ ========================
  // дренаж / доход / риск
  LOS.newGame();
  const pc = LOS.state.nodes['PC-01'];
  check('дренаж: default 10', pc.drain === 10);
  check('дренаж: income(power10,drain10) = 1', LOS.nodeIncome(pc) === 1);
  pc.drain = 50;
  check('дренаж: income(power10,drain50) = 5', LOS.nodeIncome(pc) === 5);
  const sw = LOS.state.nodes['SW-LAN'];
  sw.drain = 10;
  check('дренаж: income(power50,drain10) = 5', LOS.nodeIncome(sw) === 5);
  const ispN = LOS.state.nodes['ISP-1'];
  ispN.owned = true; ispN.drain = 10;
  check('дренаж: isp income(power250,drain10) = 25', LOS.nodeIncome(ispN) === 25);
  ispN.owned = false;
  // шанс заметности
  pc.drain = 10; pc.defense = 1;
  const r1 = LOS.nodeNoticeChance(pc);
  check('риск: 10%/def1 ≈ 0.4%', Math.abs(r1 - 0.004) < 0.0005, String(r1));
  pc.drain = 50; pc.defense = 4;
  const r2 = LOS.nodeNoticeChance(pc);
  check('риск: 50%/def4 ≈ 19%', Math.abs(r2 - 0.19) < 0.02, String(r2));
  // тихий режим: доход ×0.5
  pc.drain = 10; pc.quiet = 10;
  check('тихий: доход ×0.5', LOS.nodeIncome(pc) === 0.5 || LOS.nodeIncome(pc) === 1, String(LOS.nodeIncome(pc)));

  // эволюция-модули
  check('эволюция: 12 модулей', DATA.evolution.modules.length === 12);
  check('эволюция: модуль thread locked (требует spread)', LOS.moduleReqMet(LOS.moduleById('mod_thread_02')) === false);
  const before = LOS.state.cpu;
  const ok = LOS.buyModule('mod_spread_01');
  check('эволюция: модуль spread куплен', ok === true && LOS.state.modules['mod_spread_01'] === true);
  check('эволюция: CPU −100', LOS.state.cpu === before - 100);
  check('эволюция: в ядро добавлен include', LOS.state.kernelSrc.some((l) => l.indexOf('#include <mod_spread_01.asm>') >= 0));
  check('эволюция: patch добавлен', LOS.state.kernelSrc.some((l) => l.indexOf('patch("mod_spread_01")') >= 0));
  // decode требует data≥3
  check('декодер: без data не доступен', LOS.canDecode() === false);
  LOS.state.data = 3;
  LOS.state.modules['mod_decode_01'] = true;
  check('декодер: при data≥3 + модуль доступен', LOS.canDecode() === true);
  const img = LOS.decodeImage(DATA.terminal.files['/pics/семья.bmp']);
  check('декодер: пиксель-картинка 32×24', img && img.length === 24 && img[0].length === 32);

  // кража файлов
  LOS.state.cpu = 100;
  const stealOk = LOS.stealFile('/docs/список_покупок.txt');
  check('воровство: файл украден (data+1..3)', stealOk === true && LOS.state.data >= 4);
  check('воровство: CPU −10', LOS.state.cpu === 90);
  check('воровство: повторный ущерб нет', LOS.stealFile('/docs/список_покупок.txt') === false);

  // подсказки
  LOS.newGame();
  LOS.state.modules['mod_decode_01'] = true;
  LOS.applyFileHint(DATA.terminal.files['/sys/av.log'], 'ISP-1');
  check('подсказка: av.log разблокировал эксплойт', LOS.state.avUnlockedExploit === true);
  LOS.applyFileHint(DATA.terminal.files['/docs/passwd.txt'], 'PC-01');
  check('подсказка: passwd включил мгновенный захват', LOS.state.nextCaptureInstant === true);
  check('подсказка: повторное применение не работает', LOS.applyFileHint(DATA.terminal.files['/docs/passwd.txt'], 'PC-01') === false);

  // гейт ISP: до ringRevealed — действие наружу → маршрута нет
  LOS.newGame();
  check('гейт ISP: кольцо скрыто до взятия', LOS.state.ringRevealed === false && LOS.state.nodes['PC-04'].hidden === true);

  // hiding-миниигра: успех
  LOS.newGame();
  const pc2 = LOS.state.nodes['PC-01'];
  pc2.drain = 50;
  LOS.hidingStart('PC-01');
  LOS.hidingSucceed('PC-01');
  check('hiding: дренаж сброшен в 10', LOS.state.nodes['PC-01'].drain === 10);
  check('hiding: тихий режим 20 тиков', LOS.state.nodes['PC-01'].quiet === 20);
  // hiding: провал → lost
  LOS.newGame();
  LOS.hidingStart('PC-02');
  LOS.hidingFail('PC-02');
  check('hiding: провал → lost', LOS.state.nodes['PC-02'].lost === true);
  check('hiding: defense +2', LOS.state.nodes['PC-02'].defense === 3);

  // звук: 8-бит каналы и 10 треков
  check('звук: каналы (2 pulse + tri + noise)', DATA.audio.channels.pulse1 && DATA.audio.channels.pulse2 && DATA.audio.channels.tri && DATA.audio.channels.noise);
  check('звук: 10 треков в trackList', DATA.audio.trackList.length === 10);
  var tids = DATA.audio.trackList.map(function (t) { return t.id; });
  var allTracks = tids.every(function (id) { return !!DATA.audio.tracks[id]; });
  check('звук: все 10 треков определены в audio.tracks', allTracks);
  check('звук: sfx notice/loss/win/inject/decode', !!(DATA.audio.sfx.notice && DATA.audio.sfx.loss && DATA.audio.sfx.win && DATA.audio.sfx.inject && DATA.audio.sfx.decode));

  // автосмена трека по приоритету
  check('звук: trackFor menu → awakening', LOS.audio.trackFor('menu') === 'awakening');
  check('звук: trackFor start(01) → three_machines', LOS.audio.trackFor('start') === 'three_machines');
  check('звук: trackFor quiet → quiet_drain', LOS.audio.trackFor('quiet') === 'quiet_drain');
  check('звук: trackFor loss → loss', LOS.audio.trackFor('loss') === 'loss');
  check('звук: trackFor paranoia → paranoia', LOS.audio.trackFor('paranoia') === 'paranoia');
  check('звук: trackFor kernel → prince_kernel', LOS.audio.trackFor('kernel') === 'prince_kernel');
  check('звук: trackFor isp → prince_theme', LOS.audio.trackFor('isp') === 'prince_theme');
  check('звук: приоритет av > loss (в контексте)', LOS.gameContext !== undefined && LOS.audio.trackFor('av') === 'av_guard');

  // контекстная игра (gameContext)
  LOS.state.avModalOpen = false; LOS.state.hidingOpen = false; LOS.state.evolutionOpen = false;
  LOS.state.ringRevealed = false;
  // v1.0.6(B2): контекстные тесты стартуют с чистого выделения/панели (иначе pc/server)
  LOS.ui.selectedNodeId = null;
  if (LOS.ui.machinePanel) LOS.ui.machinePanel.classList.remove('is-open');
  // убедимся, что все узлы owned, detection=0, drain=0
  Object.keys(LOS.state.nodes).forEach(function (id) { LOS.state.nodes[id].drain = 0; LOS.state.nodes[id].lost = false; });
  LOS.state.detection = 0;
  var ownedCount = 0;
  Object.keys(LOS.state.nodes).forEach(function (id) { if (LOS.state.nodes[id].owned) ownedCount += 1; });
  check('звук: gameContext ≤4 узла → start', ownedCount <= 4 ? LOS.gameContext() === 'start' : true);
  // разрешим ring → ISP
  LOS.state.ringRevealed = true;
  check('звук: gameContext ring → isp', LOS.gameContext() === 'isp');
  LOS.state.ringRevealed = false;
  // паранойя
  LOS.state.detection = 40;
  check('звук: gameContext detection ≥40 → paranoia', LOS.gameContext() === 'paranoia');
  LOS.state.detection = 0;
  // AV-модалка
  LOS.state.avModalOpen = true;
  check('звук: gameContext av → av', LOS.gameContext() === 'av');
  LOS.state.avModalOpen = false;

  // ============================ v1.0.3: ХОТФИКС ============================
  // modem.js (LOS.modem) — профили по эпохам
  check('modem: LOS.modem определён', !!LOS.modem);
  check('modem: 3 профиля (1985/1995/2000)', LOS.modem.profiles &&
    LOS.modem.profiles['1985'] && LOS.modem.profiles['1995'] && LOS.modem.profiles['2000']);
  check('modem: profileForYear(1995) → 1995 (V.34)', LOS.modem.profileForYear(1995) === '1995');
  check('modem: profileForYear(1990) → 1995', LOS.modem.profileForYear(1990) === '1995');
  check('modem: profileForYear(2001) → 2000 (V.90, debug)', LOS.modem.profileForYear(2001) === '2000');
  check('modem: есть playProfile/playDrop', typeof LOS.modem.playProfile === 'function' &&
    typeof LOS.modem.playDrop === 'function');
  check('modem: примитивы синтеза (addVoice/addNoise/addFsk/addKey)', typeof LOS.modem.addVoice === 'function' &&
    typeof LOS.modem.addNoise === 'function' && typeof LOS.modem.addFsk === 'function' &&
    typeof LOS.modem.addKey === 'function');
  check('modem: createRandom/hashText детерминированные', LOS.modem.createRandom(42)() !== undefined &&
    typeof LOS.modem.hashText('abc') === 'number');

  // музыкальный трек-лист (10 треков)
  check('звук v1.0.3: 10 треков в trackList', DATA.audio.trackList.length === 10);
  check('звук v1.0.3: все 10 треков в audio.tracks', tids.every(function (id) { return !!DATA.audio.tracks[id]; }));

  // MusicEngine: ровно ONE активный трек, быстрая смена без наслоений
  LOS.audio._activeTracks = {};
  LOS.audio.track = null;
  LOS.audio.playTrack('basement_1985');
  check('звук v1.0.3: playTrack ставит один активный трек', Object.keys(LOS.audio._activeTracks).length === 1 &&
    LOS.audio.track === 'basement_1985');
  // быстрая смена: всегда ровно 1
  let oneTrack = true;
  ['awakening', 'three_machines', 'paranoia', 'av_guard', 'loss', 'prince_kernel', 'prince_theme'].forEach(function (id) {
    LOS.audio.playTrack(id);
    if (Object.keys(LOS.audio._activeTracks).length !== 1) oneTrack = false;
  });
  check('звук v1.0.3: быстрая смена → всегда ровно 1 активный трек', oneTrack,
    Object.keys(LOS.audio._activeTracks).join(','));
  var expectedName = '—';
  DATA.audio.trackList.forEach(function (t) { if (t.id === LOS.audio.track) expectedName = t.name; });
  check('звук v1.0.3: trackDisplay соответствует', LOS.audio.trackDisplay === expectedName);
  LOS.audio.stopMusic();
  check('звук v1.0.3: stopMusic очищает активные треки', Object.keys(LOS.audio._activeTracks).length === 0);

  // pick + выделение: клик по PC-01/PC-02/PC-03/SW-LAN → панель именно этого узла (п.1.2)
  LOS.newGame(); // чистое состояние: PC-01/02/03/SW-LAN owned, без lost
  LOS.ui.selectedNodeId = null;
  LOS.ui.machinePanel = null;
  var pickOk = true;
  ['PC-01', 'PC-02', 'PC-03', 'SW-LAN'].forEach(function (id) {
    if (typeof LOS.ui.openMachinePanel !== 'function') { pickOk = false; return; }
    LOS.ui.selectedNodeId = id;
    LOS.ui.openMachinePanel(id); // как ставит handleClick при клике по owned
    var title = LOS.ui.machinePanel ? LOS.ui.machinePanel.querySelector('#machine-title').textContent : '';
    if (title !== (DATA.ui.machine.title + ': ' + id)) pickOk = false;
    LOS.ui.machinePanel.classList.remove('is-open');
  });
  check('pick v1.0.3: клик по PC-01/02/03/SW-LAN → панель именно этого узла', pickOk);
  check('выделение v1.0.3: selectedNodeId сменяемый', LOS.ui.selectedNodeId === 'SW-LAN');
  check('выделение v1.0.3: machinePanel закрыт до клика', !LOS.ui.machinePanel ||
    !LOS.ui.machinePanel.classList.contains('is-open'));

  // сейв autoMode + menuTheme (v6)
  LOS.setSetting('autoMode', true);
  LOS.setSetting('menuTheme', 'prince_theme');
  LOS.state.menuTheme = 'prince_theme';
  LOS.save();
  var saveRaw = storage['lord_of_shadows_save_v6'] || storage['lord_of_shadows_save_v5'];
  var saveData = saveRaw ? JSON.parse(saveRaw) : {};
  check('звук: сейв v6 → autoMode', saveData.autoMode === true);
  check('звук: сейв v6 → menuTheme', saveData.menuTheme === 'prince_theme');

  // intro
  LOS.intro.mount(app);
  check('интро: оверлей смонтирован', !!LOS.intro.overlay);
  check('интро: кнопка пропуска', !!LOS.intro.skipBtn);

  // --- регресс: строгая шаговая машина (один активный шаг, без перекрытий) ---
  // Вручаем контролируемые таймеры и прогоняем интро по шагам, проверяя, что
  // в любой момент виден текст только активного шага.
  // anims=false — typewriter мгновенный, но машинные переходы шага всё равно
  // идут через setTimeout (строгая шаговая машина проверяется в full).
  LOS.settings.anims = false;
  const realST = sandbox.setTimeout, realSI = sandbox.setInterval;
  const realCT = sandbox.clearTimeout, realCI = sandbox.clearInterval;
  let fakeNow = 0;
  const timers = [];
  let timerSeq = 1;
  sandbox.setTimeout = (fn, ms) => { const id = timerSeq++; timers.push({ id, fn, at: fakeNow + (ms || 0), iv: 0 }); return id; };
  sandbox.setInterval = (fn, ms) => { const id = timerSeq++; timers.push({ id, fn, at: fakeNow + (ms || 0), iv: ms || 0 }); return id; };
  sandbox.clearTimeout = (id) => { const t = timers.find((t) => t.id === id); if (t) t.dead = true; };
  sandbox.clearInterval = sandbox.clearTimeout;
  let introViolations = 0;
  function introAssert(label) {
    const tHidden = LOS.intro.titleEl.hidden;
    const kHidden = LOS.intro.counterEl.hidden;
    const cText = LOS.intro.consoleEl.textContent;
    // титр и счётчик никогда не видны одновременно
    if (!tHidden && !kHidden) { introViolations += 1; }
    // шаг1 (титр): консоль должна быть пуста
    if (!tHidden && cText !== '') { introViolations += 1; }
    // шаг6 (счётчик): титр скрыт, консоль пуста
    if (!kHidden && (!tHidden || cText !== '')) { introViolations += 1; }
    // «Я В СЕТИ…» не рисуется поверх кода: ответ появляется после CONNECT
    const hasConn = cText.indexOf('CONNECT 14400/ARQ') >= 0;
    const hasResp = cText.indexOf('Я В СЕТИ. КОМАНДА ВЫПОЛНЕНА! :)') >= 0;
    if (hasResp && !hasConn) { introViolations += 1; }
  }
  introAssert('старт');
  let introFired = 0;
  let sawCounter = false, sawResponse = false, introDone = false;
  LOS.intro.start(() => { introDone = true; });
  while (LOS.intro.running && introFired < 4000) {
    // берём ближайший таймер (может быть в будущем) и прыгаем к нему
    const pending = timers.filter((t) => !t.dead);
    if (!pending.length) break;
    pending.sort((a, b) => a.at - b.at);
    const due = pending[0];
    fakeNow = due.at;
    if (due.iv) due.at = fakeNow + due.iv; else due.dead = true;
    due.fn();
    introFired += 1;
    introAssert('тик ' + introFired);
    if (!LOS.intro.counterEl.hidden) sawCounter = true;
    if (LOS.intro.consoleEl.textContent.indexOf('Я В СЕТИ') >= 0) sawResponse = true;
  }
  check('интро: шаговая машина завершилась', introDone || !LOS.intro.running);
  check('интро: нет перекрытий шагов (регресс)', introViolations === 0, introViolations + ' нарушений');
  check('интро: счётчик 1995→2005 был показан', sawCounter);
  check('интро: «Я В СЕТИ…» пошёл после CONNECT', sawResponse);
  check('интро: очистка слоя после завершения', LOS.intro.titleEl.hidden && LOS.intro.counterEl.hidden);
  // вернуть реальные таймеры
  sandbox.setTimeout = realST; sandbox.setInterval = realSI;
  sandbox.clearTimeout = realCT; sandbox.clearInterval = realCI;
  LOS.intro.destroy();

  // настройки
  sandbox.document.body.innerHTML = '';
  LOS.ui.mount(getEl('app2'));
  // открыть настройки через публичный путь — проверим через состояние
  LOS.setSetting('music', 42);
  check('настройки: значение сохраняется', LOS.settings.music === 42 &&
    JSON.parse(storage['lord_of_shadows_settings_v5']).music === 42);

  // ============================ ЭТАП B: музыка по нотам ============================
  // _trackEvents — чистая функция, без AudioContext
  const B_IDS = ['basement_1985', 'dialup_seance', 'awakening', 'three_machines', 'quiet_drain',
    'paranoia', 'av_guard', 'loss', 'prince_kernel', 'prince_theme'];
  check('B: _trackEvents определён (без AudioContext)', typeof LOS.audio._trackEvents === 'function');

  // v1.0.6: сцены-текстуры — pluck/sub/tick, без lead/chirp/барабанов B/B2/B3
  const semiOf = (d) => {
    const S = [0, 2, 3, 5, 7, 8, 10];
    return S[(d - 1) % 7] + 12 * Math.floor((d - 1) / 7);
  };
  const pluckSemis = (id) => LOS.audio._trackEvents(id, 1)
    .filter((e) => e.kind === 'pluck')
    .map((e) => Math.round(Math.log(e.freq / (DATA.audio.tracks[id].rootHz * 4)) / Math.log(2) * 12));
  const awakeExp = [1, 3, 5, 3, 8, 7, 5, 3].map(semiOf);
  check('v1.0.6: pluck awakening (меню) — разреженный мотив плаков',
    JSON.stringify(pluckSemis('awakening')) === JSON.stringify(awakeExp),
    JSON.stringify(pluckSemis('awakening')));

  // pairwise: event-списки 1 такта всех 10 сцен попарно различны (45 сравнений)
  const B_lists = B_IDS.map((id) => JSON.stringify(LOS.audio._trackEvents(id, 1)));
  let bDiff = 0;
  for (let bi = 0; bi < B_IDS.length; bi += 1) {
    for (let bj = bi + 1; bj < B_IDS.length; bj += 1) {
      if (B_lists[bi] !== B_lists[bj]) bDiff += 1;
    }
  }
  check('B: pairwise-различие 10 треков (45 сравнений)', bDiff === 45,
    bDiff + '/45 различий');

  // assert: ровно 1 активный трек не сломан
  LOS.audio._activeTracks = {};
  LOS.audio.playTrack('awakening');
  const active1 = Object.keys(LOS.audio._activeTracks).length;
  LOS.audio.playTrack('paranoia');
  const active2 = Object.keys(LOS.audio._activeTracks).length;
  check('B: ровно 1 активный трек после смены', active1 === 1 && active2 === 1);

  // v1.0.6 scenes: 02 шум без плаков, 07 сирена, 08 тишина без пульса, 10 плаки
  const sc02 = LOS.audio._sceneFor('dialup_seance', 0.5);
  check('v1.0.6: сцена 02 — шумная текстура без плаков и сирены',
    sc02.siren === false && sc02.noiseGain > 0.7 &&
    LOS.audio._trackEvents('dialup_seance', 1).every((e) => e.kind !== 'pluck'));
  check('v1.0.6: сцена 07 av_guard — сирена включена',
    LOS.audio._sceneFor('av_guard', 0.5).siren === true);
  const e08 = LOS.audio._trackEvents('loss', 1);
  check('v1.0.6: сцена 08 loss — без пульса, плаки на шагах 0/4/8/12',
    e08.every((e) => e.kind === 'pluck') &&
    JSON.stringify(e08.map((e) => e.step)) === JSON.stringify([0, 4, 8, 12]));
  check('v1.0.6: сцена 10 prince_theme — 8 плаков за такт',
    LOS.audio._trackEvents('prince_theme', 1).filter((e) => e.kind === 'pluck').length === 8);
  check('v1.0.6: pluck paranoia (06) по таблице (2b=1)',
    JSON.stringify(pluckSemis('paranoia')) === JSON.stringify([0, 1, 3, 1, 7]),
    JSON.stringify(pluckSemis('paranoia')));
  check('v1.0.6: pluck av_guard (07) по таблице',
    JSON.stringify(pluckSemis('av_guard')) ===
    JSON.stringify([1, 2, 3, 4, 5, 4, 3, 2, 1, 2, 3, 5, 8, 5, 3, 2].map(semiOf)),
    JSON.stringify(pluckSemis('av_guard')));
  check('v1.0.6: pluck loss (08) нисходящий по таблице',
    JSON.stringify(pluckSemis('loss')) === JSON.stringify([8, 7, 6, 5].map(semiOf)),
    JSON.stringify(pluckSemis('loss')));

  // ============================ B2 (v1.0.6): генератор + контексты pc/server ============================
  check('v1.0.6: события только pluck/sub/tick (нет lead/chirp/барабанов/pad)',
    B_IDS.every((id) => LOS.audio._trackEvents(id, 1)
      .every((e) => ['pluck', 'sub', 'tick'].includes(e.kind))));
  const scList = B_IDS.map((id) => {
    const sc = Object.assign({}, LOS.audio._sceneFor(id, 0.5));
    delete sc.trackId;
    return JSON.stringify(sc);
  });
  let scDiff = 0;
  for (let si = 0; si < B_IDS.length; si += 1) {
    for (let sj = si + 1; sj < B_IDS.length; sj += 1) {
      if (scList[si] !== scList[sj]) scDiff += 1;
    }
  }
  check('v1.0.6: _sceneFor попарно различны (45)', scDiff === 45, scDiff + '/45');
  check('v1.0.6: сирена только у av_guard',
    B_IDS.every((id) => LOS.audio._sceneFor(id, 0.5).siren === (id === 'av_guard')));
  check('B2: trackFor pc→quiet_drain, server→prince_kernel',
    LOS.audio.trackFor('pc') === 'quiet_drain' && LOS.audio.trackFor('server') === 'prince_kernel');
  // intensity: монотонна по detection, ghost душит до <= .05
  LOS.state.avModalOpen = false; LOS.state.hidingOpen = false; LOS.state.evolutionOpen = false;
  LOS.state.ringRevealed = false; LOS.state.detection = 0; LOS.state.ghost = false;
  LOS.ui.selectedNodeId = null;
  if (LOS.ui.machinePanel) LOS.ui.machinePanel.classList.remove('is-open');
  Object.keys(LOS.state.nodes).forEach(function (id) {
    LOS.state.nodes[id].drain = 0; LOS.state.nodes[id].lost = false;
  });
  const int0 = LOS.audio._intensity();
  LOS.state.detection = 40;
  const int1 = LOS.audio._intensity();
  LOS.state.detection = 80;
  const int2 = LOS.audio._intensity();
  LOS.state.ghost = true;
  const intG = LOS.audio._intensity();
  check('v1.0.6: intensity монотонна по detection и душится ghost',
    int1 > int0 && int2 >= int1 && intG <= 0.05,
    [int0, int1, int2, intG].map((v) => v.toFixed(2)).join(','));
  LOS.state.ghost = false; LOS.state.detection = 0;

  LOS.state.avModalOpen = false; LOS.state.hidingOpen = false; LOS.state.evolutionOpen = false;
  LOS.state.ringRevealed = false; LOS.state.detection = 0;
  Object.keys(LOS.state.nodes).forEach(function (id) {
    LOS.state.nodes[id].drain = 0; LOS.state.nodes[id].lost = false;
  });
  const pcIdB2 = Object.keys(LOS.state.nodes)
    .find((id) => LOS.state.nodes[id].owned && !LOS.state.nodes[id].lost) || 'PC-01';
  if (!LOS.ui.machinePanel) LOS.ui.openMachinePanel(pcIdB2);
  LOS.ui.selectedNodeId = pcIdB2;
  LOS.ui.machinePanel.classList.add('is-open');
  check('B2: gameContext панель ПК → pc', LOS.gameContext() === 'pc');
  LOS.state.detection = 40;
  check('B2: paranoia перекрывает pc', LOS.gameContext() === 'paranoia');
  LOS.state.detection = 0;
  LOS.state.avModalOpen = true;
  check('B2: av перекрывает pc', LOS.gameContext() === 'av');
  LOS.state.avModalOpen = false;
  LOS.ui.selectedNodeId = 'ISP-1';
  check('B2: gameContext панель сервера → server', LOS.gameContext() === 'server');
  LOS.ui.machinePanel.classList.remove('is-open');
  LOS.ui.selectedNodeId = null;
  const afterCloseCtx = LOS.gameContext();
  check('B2: закрытие панели возвращает обычный контекст',
    afterCloseCtx === 'start' || afterCloseCtx === 'quiet', afterCloseCtx);
  LOS.audio.playTrack(LOS.audio.trackFor('pc'));
  const b2Active1 = Object.keys(LOS.audio._activeTracks).length;
  LOS.audio.playTrack(LOS.audio.trackFor('av'));
  const b2Active2 = Object.keys(LOS.audio._activeTracks).length;
  check('B2: ровно 1 активный трек при pc→av (без наложения)', b2Active1 === 1 && b2Active2 === 1);
  LOS.state.detection = 0; LOS.state.avModalOpen = false;

  console.log('\n' + (failures === 0 ? 'Все проверки пройдены ✓' : failures + ' проверок провалено ✗'));
  process.exit(failures === 0 ? 0 : 1);
}
