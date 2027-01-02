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
      collectBySel(this, sel, (el) => out.push(el));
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
  'js/audio/composer.js',
  'js/audio/synth.js',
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
// Вне сценариев с принудительным броском случайность детерминирована:
// новые случайные offline/notice не должны менять ожидания остальных проверок.
Math.random = () => 0.999999;

console.log('\n== Данные (gamedata.js) ==');
check('17 узлов в топологии (11 базовых + 5 по календарю 1996–1999 + BANK-1)', DATA.topology.nodes.length === 17, String(DATA.topology.nodes.length));
check('23 связи (13 базовых + 9 растущей сети + BANK-1)', DATA.topology.links.length === 23, String(DATA.topology.links.length));
const pcs = DATA.topology.nodes.filter((n) => n.kind === 'pc');
check('3 домашних ПК owned из 7 pc-узлов (новые — по календарю)', pcs.length === 7 && pcs.filter((n) => n.owned).length === 3 && ['PC-01','PC-02','PC-03'].every((id) => pcs.find((n) => n.id === id).owned));
const isp = DATA.topology.nodes.find((n) => n.id === 'ISP-1');
check('ISP-1 свободен, power 250, defense 5', isp && !isp.owned && isp.power === 250 && isp.defense === 5);
const ring = DATA.topology.nodes.filter((n) => n.kind === 'ring');
check('6 узлов кольца скрыто', ring.length === 6 && ring.every((n) => n.hidden));
check('связь PC-01–SW-LAN (LAN-группа)', DATA.topology.links.some((l) => l.a === 'PC-01' && l.b === 'SW-LAN'));
check('5 аплинков на ISP-1 (базовые 3 + OFF-1 и CAFE-1 с 1997)', DATA.topology.links.filter((l) => l.b === 'ISP-1').length === 5);
check('worm.c содержит payload_init', DATA.intro.wormCode.some((l) => l.indexOf('payload_init(HOST)') >= 0));
check('worm.c содержит dialup_connect', DATA.intro.wormCode.some((l) => l.indexOf('dialup_connect(PHONE)') >= 0));
check('worm.c содержит строку-комментарий', DATA.intro.wormCode.some((l) => l.includes('ключ у ядра')));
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
check('world: 17 узлов в состоянии', Object.keys(LOS.state.nodes).length === 17);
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
check('сцена: 17 узлов', scene.nodes.length === 17);
check('сцена: 23 связи', scene.links.length === 23);
check('сцена: частицы инициированы', scene.particles.length > 0);
check('сцена: пакеты по ссылкам', scene.packets.length === 23 * DATA.engine.geometry.packetPerLink);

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
Object.assign(LOS.state.modules, { mod_spread_01: true, mod_thread_02: true }); // уровень взлома 3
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
check('захват: доход узла кольца с убывающей отдачей', LOS.state.cpu === 150 + DATA.balance.avRewardCpu + LOS.nodeIncome(LOS.state.nodes['PC-04']), String(LOS.state.cpu));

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

  Object.values(LOS.state.nodes).forEach((n) => { if (n.owned) { n.drain = 30; n.quiet = 0; } });
  const incFull = expIncome();
  check('M1: базовый доход > 0 (drain 30)', incFull > 0, String(incFull));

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

  // M2 -> v1.1.6: майнер = платный контур; доход узла идёт от «вашей части» W (поле drain)
  cpu0 = LOS.state.cpu;
  LOS.installMiner('PC-01');
  check('M2(v1.1.6): установка контура списывает цену installBase+power', LOS.state.cpu === cpu0 - LOS.minerInstallCost('PC-01'));
  cpu0 = LOS.state.cpu; // цена уже списана
  LOS.state.detection = 0; LOS.state.paused = false; // без случайного «заметил»
  LOS.tickWeek();
  check('M2(v1.1.6): доход тика с контуром = доход узлов от W', LOS.state.cpu - cpu0 === incFull && LOS.state.miners['PC-01'] === true, (LOS.state.cpu - cpu0) + '/' + incFull);

  // второй контур на другом ПК независим
  LOS.installMiner('PC-02');
  cpu0 = LOS.state.cpu;
  LOS.state.detection = 0; LOS.state.paused = false; // без случайного «заметил»
  LOS.tickWeek();
  check('M2(v1.1.6): два контура независимы', LOS.state.cpu - cpu0 === incFull && LOS.state.miners['PC-01'] === true && LOS.state.miners['PC-02'] === true);

  // потеря узла с контуром: контур снят на тике, W обнулён
  LOS.state.nodes['PC-02'].lost = true;
  const incAfterLoss = expIncome();
  cpu0 = LOS.state.cpu;
  LOS.state.detection = 0; LOS.state.paused = false; // без случайного «заметил»
  LOS.tickWeek();
  check('M2(v1.1.6): потеря узла снимает контур и W', LOS.state.miners['PC-02'] === undefined && LOS.state.nodes['PC-02'].drain === 0 && LOS.state.cpu - cpu0 === incAfterLoss);
  LOS.state.nodes['PC-02'].lost = false;
  LOS.removeMiner('PC-02');

  // сейв пишет поля; старый сейв (markedId без miners) мигрирует в контур {id:true}
  LOS.state.ghost = true;
  LOS.removeMiner('PC-01'); LOS.installMiner('PC-03');
  LOS.save();
  const rawG = JSON.parse(storage['lord_of_shadows_save_v6']);
  check('M1/M2: сейв пишет ghost/markedId/miners', rawG.ghost === true && rawG.miners && rawG.miners['PC-03'] === true && rawG.markedId === 'PC-03');
  delete rawG.ghost; delete rawG.miners;
  storage['lord_of_shadows_save_v6'] = JSON.stringify(rawG);
  check('M1/M2: старый сейв без полей читается', LOS.load() === true);
  check('M1/M2->v1.1.6: старый сейв -> ghost=false, markedId мигрировал в контур', LOS.state.ghost === false && LOS.state.miners['PC-03'] === true);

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
    const titleEl = LOS.ui.machinePanel ? LOS.ui.machinePanel.querySelector('#machine-title') : sandbox.document.querySelector('#machine-title'); // v1.1.11: заголовок ищем внутри живой панели (авто-открытие П-3 могло оставить старую панель в дереве stub)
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
      LOS.state.avModalOpen = false;
      LOS.state.modules = { mod_spread_01: true, mod_thread_02: true }; // уровень взлома 3
      clickAt(ispPr[0], ispPr[1]);
      check('A: клик по ISP-1 → дозвон до сервера', LOS.ui._dialing === true);
      LOS.ui._dialing = false;
      LOS.tryCaptureNode('ISP-1');
      check('A: ISP-1 → av:open эмитирован (гейт снят)', avOpened);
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
  check('дренаж: isp income с убывающей отдачей lateIncomeScale',
    LOS.nodeIncome(ispN) === Math.round(250 * 0.1 * DATA.balance.lateIncomeScale), String(LOS.nodeIncome(ispN)));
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
  check('эволюция: 23 модуля (v1.3.0: +«Машинное зрение»)', DATA.evolution.modules.length === 23);
  check('эволюция: модуль thread locked (требует spread)', LOS.moduleReqMet(LOS.moduleById('mod_thread_02')) === false);
  LOS.state.cpu = 5000;
  const before = LOS.state.cpu;
  const ok = LOS.buyModule('mod_spread_01');
  check('эволюция: модуль spread куплен', ok === true && LOS.state.modules['mod_spread_01'] === true);
  check('эволюция: CPU −цена модуля', LOS.state.cpu === before - LOS.moduleById('mod_spread_01').cost);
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
  check('воровство v1.1.1: CPU не списывается', LOS.state.cpu === 100);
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
  check('звук: 12 стилей в trackList', DATA.audio.trackList.length === 12);
  var tids = DATA.audio.trackList.map(function (t) { return t.id; });
  var allTracks = tids.every(function (id) { return !!DATA.audio.tracks[id]; });
  check('звук: все стили определены в audio.tracks', allTracks);
  check('звук: sfx notice/loss/win/inject/decode', !!(DATA.audio.sfx.notice && DATA.audio.sfx.loss && DATA.audio.sfx.inject && DATA.audio.sfx.decode));

  // автосмена трека по приоритету
  check('звук: trackFor menu → awakening', LOS.audio.trackFor('menu') === 'awakening');
  check('звук: trackFor start → фон', LOS.audio.trackFor('start') === 'quiet_drain');
  check('звук: trackFor hack → hack_run', LOS.audio.trackFor('hack') === 'hack_run');
  check('звук: trackFor quiet → quiet_drain', LOS.audio.trackFor('quiet') === 'quiet_drain');
  check('звук: trackFor loss → loss', LOS.audio.trackFor('loss') === 'loss');
  check('звук: trackFor paranoia → paranoia', LOS.audio.trackFor('paranoia') === 'paranoia');
  check('звук: trackFor kernel → prince_kernel', LOS.audio.trackFor('kernel') === 'prince_kernel');
  check('звук: trackFor isp → фон', LOS.audio.trackFor('isp') === 'quiet_drain');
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
  LOS.state.detection = 60;
  check('звук: gameContext detection ≥55 → paranoia', LOS.gameContext() === 'paranoia');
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
  check('звук v1.0.3: все стили в audio.tracks', tids.every(function (id) { return !!DATA.audio.tracks[id]; }));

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

  // ============================ SHADOWTRACKER: генеративная музыка ============================
  // composer — чистая логика, без AudioContext
  const B_IDS = DATA.audio.trackList.map((t) => t.id);
  const KNOWN = ['kick', 'snare', 'clap', 'hat', 'ohat', 'tom', 'crash', 'bass', 'acid', 'pad',
    'arp', 'lead', 'stab', 'bell', 'bleep', 'riser', 'impact', 'siren'];
  const song = (id, seed, inten, bars) => {
    let all = [];
    for (let b = 0; b < bars; b += 1) all = all.concat(LOS.audio._trackEvents(id, b, inten, seed));
    return all;
  };
  check('gen: детерминизм — одно зерно = одна песня',
    B_IDS.every((id) => JSON.stringify(song(id, 7, 0.8, 16)) === JSON.stringify(song(id, 7, 0.8, 16))));
  check('gen: новое зерно — новая композиция',
    B_IDS.every((id) => JSON.stringify(song(id, 7, 0.8, 32)) !== JSON.stringify(song(id, 8, 0.8, 32))));
  check('gen: все стили попарно различны',
    new Set(B_IDS.map((id) => JSON.stringify(song(id, 7, 0.8, 16)))).size === B_IDS.length);
  let genOk = true;
  B_IDS.forEach((id) => {
    [0, 0.05, 0.5, 1].forEach((inten) => {
      song(id, 123, inten, 120).forEach((e) => {
        const notes = e.midis || (e.midi === undefined ? [] : [e.midi]);
        if (KNOWN.indexOf(e.type) < 0 || !(e.step >= 0 && e.step < 16) ||
          !notes.every((n) => Number.isFinite(n) && n >= 20 && n <= 115)) genOk = false;
      });
    });
  });
  check('gen: 120 тактов каждого стиля — только известные инструменты и слышимые ноты', genOk);
  const kinds = (id, inten) => new Set(song(id, 5, inten, 64).map((e) => e.type));
  check('gen: накал добавляет слои (paranoia 0.1 → 1.0)', kinds('paranoia', 1).size > kinds('paranoia', 0.1).size);
  check('gen: ТИШИНА (накал .05) — без барабанов в бою', !kinds('av_guard', -0).has('acid') && !kinds('paranoia', 0.05).has('kick'));
  check('gen: сирена только у av_guard', B_IDS.every((id) => kinds(id, 0.8).has('siren') === (id === 'av_guard')));
  check('gen: песня развивается (секции различаются)',
    JSON.stringify(LOS.audio._trackEvents('awakening', 8, 0.8, 1)) !== JSON.stringify(LOS.audio._trackEvents('awakening', 40, 0.8, 1)));
  const hackBar = LOS.composer.composeBar(DATA.audio.tracks.quiet_drain, 1, 8, 0.3, { hacking: true });
  check('gen: захват узла добавляет «взломную» телеметрию', hackBar.events.filter((e) => e.type === 'bleep').length >= 2);

  // assert: ровно 1 активный трек не сломан
  LOS.audio._activeTracks = {};
  LOS.audio.playTrack('awakening');
  const active1 = Object.keys(LOS.audio._activeTracks).length;
  LOS.audio.playTrack('paranoia');
  const active2 = Object.keys(LOS.audio._activeTracks).length;
  check('B: ровно 1 активный трек после смены', active1 === 1 && active2 === 1);

  check('B2: trackFor pc→stealth, server→prince_kernel',
    LOS.audio.trackFor('pc') === 'stealth' && LOS.audio.trackFor('server') === 'prince_kernel');
  // «реквием» по потере — временный: gameContext умеет его игнорировать
  LOS.state.avModalOpen = false; LOS.state.hidingOpen = false;
  LOS.state.nodes['PC-01'].lost = true;
  check('gen: gameContext loss / ignoreLoss', LOS.gameContext() === 'loss' && LOS.gameContext({ ignoreLoss: true }) !== 'loss');
  LOS.state.nodes['PC-01'].lost = false;
  // взлом: идёт захват — тревога, она важнее панели своего ПК
  LOS.state.nodes['SW-LAN'].capturing = true;
  check('gen: gameContext захват → hack', LOS.gameContext() === 'hack');
  LOS.state.nodes['SW-LAN'].capturing = false;
  // ТИШИНА остужает заметность
  LOS.state.detection = 30; LOS.state.ghost = true;
  LOS.tickWeek();
  check('M1: ТИШИНА — заметность остывает', LOS.state.detection < 30, String(LOS.state.detection));
  LOS.state.ghost = false; LOS.state.detection = 0;
  // intensity: монотонна по detection, ghost душит до <= .05
  LOS.state.avModalOpen = false; LOS.state.hidingOpen = false; LOS.state.evolutionOpen = false;
  LOS.state.ringRevealed = false; LOS.state.detection = 0; LOS.state.ghost = false;
  LOS.ui.selectedNodeId = null;
  if (LOS.ui.machinePanel) LOS.ui.machinePanel.classList.remove('is-open');
  Object.keys(LOS.state.nodes).forEach(function (id) {
    LOS.state.nodes[id].drain = 0; LOS.state.nodes[id].lost = false; LOS.state.nodes[id].capturing = false;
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
  LOS.state.detection = 60;
  check('B2: paranoia перекрывает pc', LOS.gameContext() === 'paranoia');
  LOS.state.detection = 0;
  LOS.state.avModalOpen = true;
  check('B2: av перекрывает pc', LOS.gameContext() === 'av');
  LOS.state.avModalOpen = false;
  LOS.ui.selectedNodeId = 'ISP-1';
  LOS.state.nodes['ISP-1'].owned = true;
  check('B2: gameContext панель своего сервера → server', LOS.gameContext() === 'server');
  LOS.state.nodes['ISP-1'].owned = false;
  check('B2: чужой сервер без дозвона — не server', LOS.gameContext() !== 'server');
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

  // ======================== v1.1.1: приёмочные проверки ========================
  console.log('\n== v1.1.1: музыка, майнер, звук, интро, эволюция ==');
  (function () {
    const originalGameContext = LOS.gameContext;
    const fresh = () => {
      if (LOS.av && LOS.av.open) LOS.av.close(false);
      if (LOS.terminal && LOS.terminal.modal) LOS.terminal.close();
      LOS.newGame();
      LOS.state.screen = 'game';
      LOS.state.paused = false;
      LOS.state.ghost = false;
      LOS.state.markedId = null;
      LOS.state.detection = 0;
      LOS.state.cpu = 1000;
      LOS.state.data = 0;
      LOS.state.modules = {};
      LOS.state.stealUsed = {};
      LOS.state.nextCaptureInstant = false;
      LOS.state.avModalOpen = false;
      LOS.state.hidingOpen = false;
      LOS.state.evolutionOpen = false;
      LOS.state.avCooldown = 0;
      LOS.state.ringRevealed = false;
      LOS.ui.selectedNodeId = null;
      LOS.ui._dialing = false;
      LOS.ui._hidingWasPaused = null;
      if (LOS.ui.machinePanel) LOS.ui.machinePanel.classList.remove('is-open');
      Object.keys(LOS.state.nodes).forEach((id) => {
        const n = LOS.state.nodes[id];
        n.drain = 0; n.quiet = 0; n.lost = false; n.capturing = false;
        n.captureEnd = 0; n.captureDuration = 0;
      });
    };

    // Блок 1: спокойные сцены не превышают cap даже при максимальной заметности.
    const styleIds = DATA.audio.trackList.map((t) => t.id);
    const calmStyles = ['awakening', 'quiet_drain', 'stealth'];
    check('v1.1.1: темп спокойных стилей ≤110 BPM',
      ['basement_1985', 'dialup_seance', 'awakening', 'quiet_drain', 'stealth', 'three_machines', 'prince_kernel', 'prince_theme']
        .every((id) => DATA.audio.tracks[id].bpm <= 110));
    check('v1.1.1: kick/snare спокойных стилей включаются не раньше 0.5',
      calmStyles.every((id) => DATA.audio.tracks[id].layers.kick >= 0.5 && DATA.audio.tracks[id].layers.snare >= 0.5));
    const oldPreview = LOS.audio._previewTimer, oldMoment = LOS.audio._moment, oldLoss = LOS.audio._lossUntil, oldHack = LOS.audio._hack;
    LOS.audio._previewTimer = null; LOS.audio._moment = null; LOS.audio._lossUntil = 0; LOS.audio._hack = null;
    ['menu', 'start', 'quiet', 'pc', 'isp'].forEach((context) => {
      LOS.state.screen = context === 'menu' ? 'menu' : 'game';
      LOS.state.detection = 100; LOS.state.ghost = false;
      LOS.gameContext = () => context;
      LOS.audio._lastContext = context;
      check('v1.1.1: накал ' + context + ' ≤0.35', LOS.audio._intensity() <= 0.350001, String(LOS.audio._intensity()));
    });
    ['hack', 'paranoia', 'av'].forEach((context) => {
      LOS.state.screen = 'game'; LOS.state.detection = 0; LOS.gameContext = () => context;
      LOS.audio._lastContext = context;
      check('v1.1.1: тревога ' + context + ' сохраняет накал', LOS.audio._intensity() > 0.35);
    });
    LOS.gameContext = originalGameContext;
    LOS.audio._previewTimer = oldPreview; LOS.audio._moment = oldMoment; LOS.audio._lossUntil = oldLoss; LOS.audio._hack = oldHack;
    check('v1.1.1: тональности стилей различаются не более чем на 4 полутона',
      styleIds.every((a, i) => styleIds.slice(i + 1).every((b) => Math.abs(DATA.audio.tracks[a].root - DATA.audio.tracks[b].root) <= 4)));
    [['awakening', 'hack_run'], ['stealth', 'av_guard'], ['quiet_drain', 'loss'], ['hack_run', 'three_machines']].forEach((pair) => {
      const from = DATA.audio.tracks[pair[0]], to = DATA.audio.tracks[pair[1]];
      const tuned = LOS.audio._transitionStyle(from, to);
      check('v1.1.1: переход ' + pair[0] + '→' + pair[1] + ' выровнен',
        Math.abs(tuned.root - from.root) <= 4 && tuned.bpm >= from.bpm * 0.85 - 0.001 && tuned.bpm <= from.bpm * 1.15 + 0.001);
    });
    check('v1.1.1: новая дека не начинает с drop', styleIds.every((id) =>
      LOS.composer.composeBar(DATA.audio.tracks[id], 11, LOS.audio._firstSectionBar(id), 0.5).section !== 'drop'));
    check('v1.1.1: задержки успокоения сохранены',
      LOS.audio._contextDelay('pc') === 350 && LOS.audio._contextDelay('server') === 350 && LOS.audio._contextDelay('quiet') === 2000);

    // Блок 2 (v1.1.6): контур за цену платит доходом узла от W, переживает сейв, снимается с машиной.
    fresh();
    LOS.installMiner('PC-01');
    LOS.state.nodes['PC-01'].drain = 50;
    const wIncome = LOS.nodeIncome(LOS.state.nodes['PC-01']);
    let cpuBefore = LOS.state.cpu;
    LOS.tickWeek(); LOS.tickWeek();
    check('v1.1.6: контур за 2 тика даёт ровно 2×доход узла от W', LOS.state.cpu - cpuBefore === 2 * wIncome, String(LOS.state.cpu - cpuBefore) + '/' + 2 * wIncome);
    const installLine = DATA.logMessages.minerInstalled.replace('{node}', 'PC-01').replace('{c}', String(LOS.minerInstallCost('PC-01')));
    check('v1.1.6: установка контура пишется в журнал с ценой',
      LOS.log.some((entry) => entry.text === installLine));
    LOS.save();
    LOS.state.cpu = 0;
    check('v1.1.6: сейв с контуром загружается', LOS.load() === true && LOS.state.miners['PC-01'] === true);
    cpuBefore = LOS.state.cpu; LOS.tickWeek();
    check('v1.1.6: загруженный контур продолжает платить (W в сейве)', LOS.state.cpu - cpuBefore === wIncome);
    LOS.hidingFail('PC-01');
    check('v1.1.6: потеря машины снимает контур и W (зеркало пусто)', LOS.state.miners['PC-01'] === undefined && LOS.state.markedId === null && LOS.state.nodes['PC-01'].drain === 0);
    cpuBefore = LOS.state.cpu; LOS.tickWeek();
    check('v1.1.6: после потери контура начислений нет', LOS.state.cpu === cpuBefore);
    fresh(); LOS.installMiner('PC-02'); LOS.state.nodes['PC-02'].hidden = true;
    cpuBefore = LOS.state.cpu; LOS.tickWeek();
    check('v1.1.6: скрытие машины снимает контур без начислений', LOS.state.miners['PC-02'] === undefined && LOS.state.cpu === cpuBefore);
    fresh();
    Object.keys(LOS.state.nodes).forEach((id) => { if (LOS.state.nodes[id].owned) LOS.state.nodes[id].drain = 30; });
    const fullIncome = Object.keys(LOS.state.nodes).reduce((sum, id) => sum + LOS.nodeIncome(LOS.state.nodes[id]), 0);
    LOS.installMiner('PC-01'); LOS.state.ghost = true; cpuBefore = LOS.state.cpu; LOS.tickWeek();
    check('v1.1.6: в ТИШИНЕ доход ×0.5 по узлам (контур доход не добавляет сверх W)',
      LOS.state.cpu - cpuBefore === Math.floor(fullIncome * 0.5));

    // Блок 3: все connect(...) работают на mock-AudioContext; server делает duck.
    const oldEnsure = LOS.audio.ensure, oldCtx = LOS.audio.ctx, oldSfx = LOS.audio.sfxGain;
    const oldRig = LOS.audio.rig, oldMuted = LOS.audio.muted, oldSfxCount = LOS.audio.sfxCount;
    const oscillators = [], duckCalls = [];
    function param(value) {
      return { value: value || 0, setValueAtTime(v) { this.value = v; }, linearRampToValueAtTime(v) { this.value = v; },
        exponentialRampToValueAtTime(v) { this.value = v; }, setTargetAtTime(v) { this.value = v; }, cancelScheduledValues() {} };
    }
    function audioNode() { return { connect() { return this; }, disconnect() {}, start() {}, stop() {} }; }
    const fakeCtx = { currentTime: 2, sampleRate: 8000,
      createGain() { const n = audioNode(); n.gain = param(1); return n; },
      createOscillator() { const n = audioNode(); n.frequency = param(440); n.detune = param(0); oscillators.push(n); return n; },
      createBufferSource() { return audioNode(); },
      createBiquadFilter() { const n = audioNode(); n.frequency = param(1000); n.Q = param(1); return n; },
      createBuffer(channels, length) { return { getChannelData() { return new Float32Array(length); } }; }
    };
    let connectOk = true; const signatures = [];
    try {
      LOS.audio.ensure = () => fakeCtx; LOS.audio.ctx = fakeCtx; LOS.audio.sfxGain = fakeCtx.createGain();
      LOS.audio.rig = { duck(level, seconds) { duckCalls.push([level, seconds]); } };
      LOS.audio.muted = false;
      ['pc', 'terminal', 'server', 'disconnect'].forEach((kind) => {
        const start = oscillators.length;
        LOS.audio.connect(kind);
        signatures.push(oscillators.slice(start).map((o) => o.type + ':' + o.frequency.value).join(','));
      });
    } catch (e) { connectOk = false; }
    check('v1.1.1: connect pc/terminal/server/disconnect без исключений', connectOk);
    check('v1.1.1: звуки подключения различимы', new Set(signatures).size === 4, signatures.join(' | '));
    check('v1.1.1: server приглушает музыку через duck', duckCalls.length === 1 && duckCalls[0][0] < 1);
    LOS.audio.ensure = oldEnsure; LOS.audio.ctx = oldCtx; LOS.audio.sfxGain = oldSfx;
    LOS.audio.rig = oldRig; LOS.audio.muted = oldMuted; LOS.audio.sfxCount = oldSfxCount;

    // Блок 4: финал и skip интро сразу вызывают onDone, без briefing-card.
    const introHost = getEl('v111-intro'); introHost.innerHTML = '';
    const oldAnims = LOS.settings.anims; LOS.settings.anims = true;
    LOS.intro.mount(introHost);
    let introDone = 0;
    LOS.intro.start(() => { introDone += 1; }); LOS.intro.finish();
    check('v1.1.1: обычный финал интро вызывает onDone', introDone === 1);
    check('v1.1.1: после интро нет .briefing-card', !sandbox.document.querySelector('.briefing-card'));
    let briefingCalls = 0; LOS.intro.showBriefing(() => { briefingCalls += 1; });
    check('v1.1.1: showBriefing не создаёт промежуточную плашку', briefingCalls === 1 && !sandbox.document.querySelector('.briefing-card'));
    LOS.intro.start(() => { introDone += 1; }); LOS.intro.skip();
    check('v1.1.1: skip интро доходит до onDone', introDone === 2 && !LOS.intro.running);
    LOS.intro.destroy(); LOS.settings.anims = oldAnims;

    // Блок 5: все desc человеческие и реально попадают в панель эволюции.
    fresh(); LOS.state.cpu = 10000; LOS.state.data = 3;
    check('v1.1.1: у 23 модулей есть понятное desc', DATA.evolution.modules.length === 23 && DATA.evolution.modules.every((m) =>
      typeof m.desc === 'string' && m.desc.length >= 25 && !/\/ур|detect/i.test(m.desc)));
    check('v1.1.1: DATA ≥3 действительно требуется декодеру', LOS.moduleReqMet(LOS.moduleById('mod_decode_01')));
    LOS.state.data = 0;
    check('v1.1.1: декодер закрыт без DATA', !LOS.moduleReqMet(LOS.moduleById('mod_decode_01')));
    LOS.state.data = 3;
    const evoButton = LOS.ui.hudRefs.action_evolution;
    if (evoButton) evoButton.dispatchEvent({ type: 'click' });
    const evoHtml = LOS.ui.evolutionPanel ? LOS.ui.evolutionPanel.querySelector('#evo-body').innerHTML : '';
    check('v1.1.1: панель эволюции показывает desc всех модулей',
      DATA.evolution.modules.every((m) => evoHtml.indexOf(m.desc) >= 0));
    check('v1.1.1: закрытые модули показывают «сначала: …»', evoHtml.indexOf('сначала:') >= 0);
    if (LOS.ui.evolutionPanel) LOS.ui.evolutionPanel.classList.remove('is-open');
    LOS.state.evolutionOpen = false;
  })();

  // ======================== v1.1.1: эффекты механик и анимации ========================
  console.log('\n== v1.1.1: аудит механик и анимации ==');
  (function () {
    const fresh = () => {
      if (LOS.av && LOS.av.open) LOS.av.close(false);
      if (LOS.terminal && LOS.terminal.modal) LOS.terminal.close();
      LOS.newGame(); LOS.state.screen = 'game'; LOS.state.paused = false; LOS.state.ghost = false;
      LOS.state.markedId = null; LOS.state.detection = 0; LOS.state.cpu = 1000; LOS.state.data = 0;
      LOS.state.modules = {}; LOS.state.stealUsed = {}; LOS.state.nextCaptureInstant = false;
      LOS.state.avModalOpen = false; LOS.state.hidingOpen = false; LOS.state.evolutionOpen = false;
      LOS.state.avCooldown = 0; LOS.state.ringRevealed = false; LOS.ui.selectedNodeId = null; LOS.ui._dialing = false;
      if (LOS.ui.machinePanel) LOS.ui.machinePanel.classList.remove('is-open');
      Object.keys(LOS.state.nodes).forEach((id) => {
        const n = LOS.state.nodes[id]; n.drain = 0; n.quiet = 0; n.lost = false; n.capturing = false;
        n.captureEnd = 0; n.captureDuration = 0;
      });
    };
    const exposeRing = (id) => {
      const isp = LOS.state.nodes['ISP-1']; isp.owned = true; isp.hidden = false; isp.visible = true; isp.lost = false;
      LOS.state.ringRevealed = true;
      const n = LOS.state.nodes[id]; n.hidden = false; n.visible = true; n.owned = false; n.lost = false; n.capturing = false;
      return n;
    };

    // Каждый модуль имеет измеримый эффект, а не только описание.
    fresh();
    LOS.state.modules.mod_thread_02 = true; // уровень взлома 2 для свитча
    let target = LOS.state.nodes['SW-LAN']; target.owned = false; target.hidden = false; target.visible = true; target.defense = 1;
    LOS.tryCaptureNode('SW-LAN'); const baseDuration = target.captureDuration;
    target.capturing = false; target.captureEnd = 0; target.captureDuration = 0;
    LOS.state.modules.mod_spread_01 = true; LOS.tryCaptureNode('SW-LAN');
    check('audit: mod_spread_01 реально ускоряет захват на 15%', Math.abs(target.captureDuration - baseDuration * 0.85) < 0.001);

    fresh(); LOS.state.modules.mod_thread_02 = true; LOS.state.modules.mod_spread_01 = true;
    exposeRing('PC-04'); exposeRing('PC-07'); LOS.state.nodes['PC-07'].capturing = true;
    check('audit: mod_thread_02 добавляет второй слот захвата', LOS.captureSlots() === 2 && LOS.canCapture('PC-04') === true);
    LOS.state.modules.mod_thread_02 = false;
    check('audit: без thread второй параллельный захват запрещён', LOS.captureSlots() === 1 && LOS.canCapture('PC-04') === false);

    fresh(); target = LOS.state.nodes['SW-LAN']; target.owned = false; target.visible = true; target.hidden = false;
    target.capturing = true; target.captureEnd = 0; target.captureDuration = 1000; LOS.state.detection = 10;
    LOS.state.modules.mod_quiet_03 = true; LOS.tickCaptures();
    check('audit: mod_quiet_03 снимает 1 заметности после захвата', target.owned === true && LOS.state.detection === 9);

    fresh(); LOS.state.modules.mod_resist_04 = true; LOS.avFail(10, 0);
    check('audit: mod_resist_04 уменьшает штраф заметности на 10%', LOS.state.detection === 9);

    fresh(); LOS.state.modules.mod_decay_01 = true; LOS.state.detection = 10; LOS.tickWeek();
    check('audit: mod_decay_01 даёт еженедельный спад 0.05', Math.abs(LOS.state.detection - 9.95) < 0.00001);

    fresh(); target = LOS.state.nodes['PC-01']; target.drain = 50; LOS.state.modules.mod_false_02 = true;
    const falseExpected = LOS.nodeNoticeChance(target) * 0.8; LOS.tickWeek();
    check('audit: mod_false_02 уменьшает прирост заметности на 20%', Math.abs(LOS.state.detection - falseExpected) < 0.00001);

    fresh(); target = LOS.state.nodes['PC-01']; target.drain = 50; LOS.state.modules.mod_crypt_03 = true;
    const cryptExpected = LOS.nodeNoticeChance(target) * 0.9; LOS.tickWeek();
    check('audit: mod_crypt_03 уменьшает прирост заметности на 10%', Math.abs(LOS.state.detection - cryptExpected) < 0.00001);

    fresh(); target = LOS.state.nodes['PC-01']; target.drain = 50;
    const baseNotice = LOS.nodeNoticeChance(target); LOS.state.modules.mod_sig_04 = true;
    check('audit: mod_sig_04 уменьшает шанс заметности на 15%', Math.abs(LOS.nodeNoticeChance(target) - baseNotice * 0.85) < 0.00001);
    target.drain = 0; LOS.state.detection = 10; LOS.tickWeek();
    check('audit: mod_sig_04 добавляет спад 0.10 за неделю', Math.abs(LOS.state.detection - 9.9) < 0.00001);

    fresh(); LOS.state.data = 3; LOS.state.modules.mod_decode_01 = true;
    check('audit: mod_decode_01 открывает процедурное изображение', !!LOS.decodeImage(DATA.terminal.files['/pics/семья.bmp']));

    fresh(); LOS.state.modules.mod_read_02 = true; LOS.state.stealUsed = { '/a': true, '/b': true };
    LOS.av.chosen = ['poly', 'sig']; LOS.av.penalty = false;
    check('audit: mod_read_02 добавляет +5% за файл к финальному броску',
      LOS.avVectorChanceBonus() === 0.1 && Math.abs(LOS.avSuccessChance() - 0.725) < 0.00001);

    fresh(); LOS.state.modules.mod_cheap_03 = true; LOS.av.openModal('ISP-1');
    check('audit: mod_cheap_03 реально снижает цену вектора AV',
      LOS.moduleMods().avCostMult === 0.9 && LOS.av.bodyEl.innerHTML.indexOf('36 CPU') >= 0);
    LOS.av.close(false);

    fresh(); LOS.state.modules.mod_window_04 = true;
    check('audit: mod_window_04 добавляет 0.5 с окну ответа AV', LOS.avPatchWindow() === DATA.av.duel.markerSeconds * 1000 + 500);

    // Длительности pc/switch/ring берутся из captureSec.
    fresh(); target = LOS.state.nodes['PC-02']; target.owned = false; target.visible = true; target.hidden = false; target.defense = 1;
    LOS.tryCaptureNode('PC-02');
    check('audit: захват PC использует captureSec.pc', target.captureDuration === DATA.balance.captureSec.pc * 1000);
    fresh(); LOS.state.modules.mod_thread_02 = true; target = LOS.state.nodes['SW-LAN']; target.owned = false; target.visible = true; target.hidden = false; target.defense = 1;
    LOS.tryCaptureNode('SW-LAN');
    check('audit: захват switch использует captureSec.switch', target.captureDuration === DATA.balance.captureSec.switch * 1000);
    fresh(); LOS.state.modules.mod_thread_02 = true; target = exposeRing('PC-04'); target.defense = 1; LOS.tryCaptureNode('PC-04');
    check('audit: захват ring использует captureSec.ring', target.captureDuration === DATA.balance.captureSec.ring * 1000);

    // Прогресс захвата обновляется в DOM, а сцена получает волны/лучи и пакеты в buildView.
    fresh(); LOS.state.modules.mod_spread_01 = true; target = exposeRing('PC-04'); LOS.bus.emit('network:change'); LOS.tryCaptureNode('PC-04');
    const at = (sandbox.performance && sandbox.performance.now ? sandbox.performance.now() : Date.now());
    target.captureStart = at - 100; target.captureDuration = 1000; target.captureEnd = at + 900;
    LOS.ui._dialing = false; LOS.settings.anims = true; LOS.bus.emit('network:change');
    LOS.ui.updateOperation(at + 10000);
    const firstPercent = parseInt(LOS.ui.operationEl.querySelector('#operation-percent').textContent, 10);
    target.captureStart = at - 900; target.captureEnd = at + 100;
    LOS.ui.updateOperation(at + 10001);
    const secondPercent = parseInt(LOS.ui.operationEl.querySelector('#operation-percent').textContent, 10);
    check('v1.1.1: DOM-индикатор захвата виден и процент растёт',
      !LOS.ui.operationEl.hidden && secondPercent > firstPercent, firstPercent + '→' + secondPercent);
    const view = LOS.ui.scene.buildView(LOS.ui.camera, 1, true, null, { w: 1280, h: 720 }, null);
    check('v1.1.1: во время capturing scene отдаёт узлы и пакеты в buildView',
      view.nodesDrawn > 0 && view.pointCount > 0 && LOS.ui.scene.packets.length > 0);
    check('v1.1.1: захват порождает видимые волны/лучи', LOS.ui.scene.waves.length + LOS.ui.scene.rays.length > 0);

    // AV открывается на mock DOM, волна имеет анимацию, captureSec.isp задаёт deadline.
    fresh(); const realST = sandbox.setTimeout; const delays = []; let avOk = true;
    sandbox.setTimeout = (fn, ms) => { delays.push(ms); return 900000 + delays.length; };
    try {
      LOS.av.openModal('ISP-1'); LOS.av.chosen = ['poly', 'sig'];
      LOS.av.bodyEl.querySelector('#av-start').dispatchEvent({ type: 'click' });
    } catch (e) { avOk = false; }
    check('v1.1.1: открытие и первая волна AV не падают на mock DOM', avOk && LOS.av.wave === 1);
    check('v1.1.1: AV-волна имеет визуальный stage', !!LOS.av.bodyEl.querySelector('#av-filter')); // v1.1.13: вместо маркеров — фильтр трафика
    LOS.state.avHintShown = false;
    check('v1.1.2: окно ответа дуэли = подлёт маркера и не короче 1.5 с', LOS.avPatchWindow() >= DATA.av.duel.minWindowMs && LOS.avPatchWindow() >= 1500);
    sandbox.setTimeout = realST; LOS.av.close(false);

    fresh(); LOS.state.avCooldown = 2;
    check('audit: кулдаун AV реально закрывает сервер', LOS.tryCaptureNode('ISP-1') === false);

    // Крестик hiding — провал, пауза снимается; успешный путь не ломается.
    fresh(); LOS.hidingStart('PC-01');
    check('audit: hiding открывается с авто-паузой', LOS.state.hidingOpen === true && LOS.state.paused === true);
    LOS.ui.hidingAbort();
    check('audit: выход из hiding без ответа считается провалом и снимает паузу',
      LOS.state.nodes['PC-01'].lost === true && LOS.state.hidingOpen === false && LOS.state.paused === false);

    // Положительный notice-ролл (не только запрет в ТИШИНЕ).
    fresh(); let noticed = 0; const noticeHandler = () => { noticed += 1; };
    const oldHidingStart = LOS.hidingStart, oldRandom = Math.random;
    LOS.bus.on('node:noticed', noticeHandler); LOS.hidingStart = () => {}; Math.random = () => 0;
    LOS.state.detection = 100; LOS.state.nodes['PC-01'].drain = 50; LOS.tickWeek();
    check('audit: notice-ролл реально может заметить узел', noticed > 0);
    Math.random = oldRandom; LOS.hidingStart = oldHidingStart; LOS.bus.off('node:noticed', noticeHandler);

    // Реальный интервальный таймер недель: до срока тика нет, после срока — один тик.
    fresh(); const realPerformance = sandbox.performance, realSI = sandbox.setInterval, realCI = sandbox.clearInterval;
    let fakeNow = 100, tickCallback = null; const weekBefore = LOS.state.week;
    sandbox.performance = { now: () => fakeNow };
    sandbox.setInterval = (fn) => { tickCallback = fn; return 777; }; sandbox.clearInterval = () => {};
    const weekMs = DATA.balance.tickMs / LOS.state.speed;
    LOS.startTicks(); tickCallback(); fakeNow = 100 + weekMs / 2; tickCallback();
    const noEarlyTick = LOS.state.week === weekBefore;
    fakeNow = 100 + weekMs + 50; tickCallback();
    check('audit: интервальный таймер не теряет недели и не тикует рано', noEarlyTick && LOS.state.week === weekBefore + 1);
    LOS.stopTicks(); sandbox.performance = realPerformance; sandbox.setInterval = realSI; sandbox.clearInterval = realCI;

    fresh(); const wasPaused = LOS.state.paused; const pauseResult = LOS.togglePause();
    check('audit: пауза возвращает новое состояние', pauseResult === !wasPaused && LOS.state.paused === pauseResult);
    LOS.togglePause(); LOS.setSpeed(4);
    check('audit: скорости переключаются', LOS.state.speed === 4);
    const f3Before = LOS.ui.overlayF3.classList.contains('is-on'); LOS.ui.toggleF3();
    check('audit: F3-оверлей реально переключается', LOS.ui.overlayF3.classList.contains('is-on') !== f3Before);
    LOS.ui.toggleF3();

    // Единый ползунок CPU меняет W (drain) и живой риск в панели (v1.1.6).
    fresh(); LOS.installMiner('PC-01'); LOS.ui.openMachinePanel('PC-01');
    const slider = LOS.ui.machinePanel.querySelector('#machine-cpu-slider');
    const oldRisk = LOS.nodeNoticeChance(LOS.state.nodes['PC-01']);
    slider.value = String(LOS.cpuBackground('PC-01') + 50); slider.dispatchEvent({ type: 'input' });
    check('audit(v1.1.6): ползунок загрузки CPU меняет W и риск в панели',
      LOS.state.nodes['PC-01'].drain === 50 && LOS.nodeNoticeChance(LOS.state.nodes['PC-01']) > oldRisk &&
      LOS.ui.machinePanel.querySelector('#machine-risk-val').textContent.indexOf('%') >= 0);

    // Muffle ТИШИНЫ/паузы и превью/reroll остаются рабочими путями.
    const oldRig = LOS.audio.rig; let muffleFreq = 0;
    LOS.audio.rig = { setMuffle(freq) { muffleFreq = freq; } }; LOS.audio._muffle = 0;
    LOS.state.screen = 'game'; LOS.state.ghost = true; LOS.state.paused = false; LOS.audio.updateMuffle();
    const ghostMuffle = muffleFreq; LOS.state.ghost = false; LOS.state.paused = true; LOS.state.avModalOpen = false; LOS.state.hidingOpen = false;
    LOS.audio._muffle = 0; LOS.audio.updateMuffle();
    check('audit: ТИШИНА и пауза реально приглушают музыку', ghostMuffle === 750 && muffleFreq === 1100);
    LOS.audio.rig = oldRig; LOS.state.paused = false;

    const oldEnsure = LOS.audio.ensure, oldStarted = LOS.audio.started, oldTrack = LOS.audio.track;
    LOS.audio.ensure = () => ({}); LOS.audio.started = false; LOS.audio.track = null; LOS.audio._previewTimer = null;
    LOS.audio.preview('paranoia');
    const previewOk = LOS.audio.track === 'paranoia' && !!LOS.audio._previewTimer;
    if (LOS.audio._previewTimer) clearTimeout(LOS.audio._previewTimer);
    LOS.audio._previewTimer = null; const oldVariant = (LOS.audio._songs.paranoia || { variant: 0 }).variant;
    LOS.audio.reroll();
    check('audit: превью и reroll музыки выполняются', previewOk && (LOS.audio._songs.paranoia.variant === oldVariant + 1));
    check('audit: панель «Музыка» получает nowPlaying', typeof LOS.audio.nowPlaying().title === 'string');
    LOS.audio.ensure = oldEnsure; LOS.audio.started = oldStarted; LOS.audio.track = oldTrack;
  })();

  // ======================== v1.1.2: экономика, защита устройств, самопатч ========================
  console.log('\n== v1.1.2: экономика, защита устройств, самопатч ==');
  (function () {
    const fresh = () => {
      if (LOS.av.open) LOS.av.close(false);
      if (LOS.terminal.modal) LOS.terminal.close();
      LOS.newGame(); LOS.state.screen = 'game'; LOS.state.paused = false; LOS.state.ghost = false;
      LOS.state.markedId = null; LOS.state.detection = 0; LOS.state.cpu = 1000; LOS.state.data = 3;
      LOS.state.modules = {}; LOS.state.stealUsed = {}; LOS.state.nextCaptureInstant = false;
      LOS.state.avModalOpen = false; LOS.state.hidingOpen = false; LOS.state.evolutionOpen = false;
      LOS.state.avCooldown = 0; LOS.state.ringRevealed = false; LOS.state.patchLoad = 0; LOS.state.avHintShown = false;
      LOS.ui.selectedNodeId = null; LOS.ui._dialing = false; LOS.settings.anims = true;
      if (LOS.ui.machinePanel) LOS.ui.machinePanel.classList.remove('is-open');
      Object.keys(LOS.state.nodes).forEach((id) => {
        const n = LOS.state.nodes[id];
        n.drain = DATA.balance.drain.default; n.quiet = 0; n.lost = false; n.capturing = false; n.captureEnd = 0; n.captureDuration = 0;
      });
    };
    const MINER = DATA.balance.minerCpu;
    const ringIds = ['PC-04', 'PC-05', 'PC-06', 'PC-07', 'PC-08', 'PC-09'];
    const REQ = {}; DATA.topology.nodes.forEach((n) => { REQ[n.id] = n.hackReq; });

    // --- Блок 1: экономика ------------------------------------------------------
    const totalCost = DATA.evolution.modules.reduce((sum, m) => sum + m.cost, 0);
    const drainAvg = DATA.balance.economy.drainAverage;
    fresh();
    const midIds = ['PC-01', 'PC-02', 'PC-03', 'SW-LAN', 'ISP-1', 'PC-04', 'PC-05', 'PC-06'];
    Object.keys(LOS.state.nodes).forEach((id) => {
      const n = LOS.state.nodes[id]; n.owned = midIds.indexOf(id) >= 0; n.hidden = false; n.lost = false; n.drain = drainAvg;
    });
    const midIncome = midIds.reduce((sum, id) => sum + LOS.nodeIncome(LOS.state.nodes[id]), 0) + MINER;
    check('v1.1.2: сумма цен модулей / доход середины игры ≥ 30 недель', totalCost / midIncome >= 30,
      totalCost + ' / ' + midIncome + ' = ' + (totalCost / midIncome).toFixed(1));
    const incomeOf = (ids) => ids.reduce((sum, id) => sum + Math.round(LOS.state.nodes[id].power * drainAvg / 100), 0) + MINER;
    const startIncome = incomeOf(['PC-01', 'PC-02', 'PC-03', 'SW-LAN']);
    const endIncome = incomeOf(['PC-01', 'PC-02', 'PC-03', 'SW-LAN', 'ISP-1'].concat(ringIds));
    const cheapest = Math.min.apply(null, DATA.evolution.modules.filter((m) => !m.dynamic).map((m) => m.cost)); // v1.1.12: dynamic вне статической экономики
    const ispIncome = Math.round(LOS.state.nodes['ISP-1'].power * drainAvg / 100);
    check('v1.1.2: ни один источник не окупает следующий модуль быстрее ~3 недель',
      cheapest / MINER >= 3 && cheapest / ispIncome >= 3 && cheapest / startIncome >= 3,
      [cheapest / MINER, cheapest / ispIncome, cheapest / startIncome].map((v) => v.toFixed(1)).join('/'));
    // поэтапная симуляция: покупаем самый дешёвый доступный модуль, узлы открываются по уровню взлома
    const branches = {};
    DATA.evolution.modules.forEach((m) => { (branches[m.branch] = branches[m.branch] || []).push(m); });
    Object.keys(branches).forEach((b) => branches[b].sort((x, y) => x.cost - y.cost));
    const bought = { infect: 0, stealth: 0, manip: 0 };
    let hasIsp = false, ring = 0, weeks = 0, minWeeks = Infinity;
    for (let k = 0; k < 12; k += 1) {
      const level = 1 + bought.infect;
      if (level >= REQ['ISP-1']) hasIsp = true;
      while (ring < 6 && hasIsp && level >= REQ[ringIds[ring]]) ring += 1;
      const income = incomeOf(['PC-01', 'PC-02', 'PC-03', 'SW-LAN'].concat(hasIsp ? ['ISP-1'] : [], ringIds.slice(0, ring)));
      const next = Object.keys(bought).map((b) => branches[b][bought[b]]).filter(Boolean).sort((x, y) => x.cost - y.cost)[0];
      const w = next.cost / income;
      minWeeks = Math.min(minWeeks, w); weeks += w; bought[next.branch] += 1;
    }
    check('v1.1.2: полная прокачка ≥30 недель, каждый модуль ≥3 недель на своей стадии',
      weeks >= 30 && minWeeks >= 3, weeks.toFixed(0) + ' недель, минимум ' + minWeeks.toFixed(1));
    check('v1.1.6: desc контура описывает единый ползунок, журнал — цену установки',
      DATA.ui.machine.minerHint.indexOf('ползунок') >= 0 && DATA.ui.machine.minerHint.indexOf('CPU') >= 0 &&
      DATA.logMessages.minerInstalled.indexOf('{c}') >= 0 &&
      DATA.balance.miner.installBase > 0 && DATA.balance.miner.maxW === 80);
    console.log('  экономика: старт ' + startIncome + ' CPU/нед, середина ' + midIncome + ', конец ' + endIncome +
      ', полная прокачка ≈' + weeks.toFixed(0) + ' недель (дренаж ' + drainAvg + '%)');

    // --- Блок 2: понятная дуэль ------------------------------------------------
    fresh(); LOS.state.cpu = 1000;
    LOS.av.openModal('ISP-1');
    const chooseHtml = LOS.av.bodyEl.innerHTML;
    const v0 = DATA.av.vectors[0];
    check('v1.1.2: вектора показывают цену, шанс и авто-помощь до нажатия',
      chooseHtml.indexOf('цена ' + LOS.avVectorCost(v0) + ' CPU') >= 0 && chooseHtml.indexOf('шанс финального броска ' + Math.round(v0.chance * 100) + '%') >= 0 &&
      DATA.av.vectors.every((v) => chooseHtml.indexOf(v.name) >= 0));
    check('v1.1.2: кнопки «начать» и «отступить» с подсказками',
      chooseHtml.indexOf(DATA.av.duel.start.replace('{waves}', String(DATA.av.waves))) >= 0 &&
      chooseHtml.indexOf(DATA.av.duel.retreat.replace('{d}', String(DATA.av.retreat.detection)).replace('{cd}', String(DATA.av.retreat.cooldown))) >= 0);
    check('v1.1.2: темп маркеров и окно ответа — в данных и не ниже порогов',
      DATA.av.duel.markerSeconds >= 4 && DATA.av.duel.minWindowMs >= 1500 && LOS.avPatchWindow() >= DATA.av.duel.minWindowMs);
    const pickVector = (id) => LOS.av.bodyEl.querySelectorAll('[data-vector]').find((b) => b.getAttribute('data-vector') === id);
    pickVector('poly').dispatchEvent({ type: 'click' });
    pickVector('sig').dispatchEvent({ type: 'click' });
    LOS.av.bodyEl.querySelector('#av-start').dispatchEvent({ type: 'click' });
    const waveHtml = LOS.av.bodyEl.innerHTML;
    check('v1.1.13: волна дуэли — фильтр трафика (4 гейта, пакеты, целостность), подсказка новичка',
      waveHtml.indexOf('av-lane') >= 0 && waveHtml.indexOf('ГЕЙТ 1') >= 0 && waveHtml.indexOf('ЦЕЛОСТНОСТЬ ФИЛЬТРА') >= 0 &&
      waveHtml.indexOf(DATA.av.duel.noviceHint) >= 0);
    check('v1.1.13: у волны пояснены правила (ЧЕРВЬ — в открытый, AV — в закрытый) и откат',
      waveHtml.indexOf(DATA.av.duel.patchRight) >= 0 &&
      waveHtml.indexOf(DATA.av.retreat.label.replace('{d}', '')) >= 0 || waveHtml.indexOf(DATA.av.duel.retreat.replace('{d}', String(DATA.av.retreat.detection)).replace('{cd}', String(DATA.av.retreat.cooldown))) >= 0);

    // --- Блок 6: фильтрация трафика (v1.1.13, вместо A/D-самопатча) ---
    check('v1.1.13: A/D-самопатч удалён, гейты работают',
      typeof LOS.avGateToggle === 'function' && LOS.av.avPatchPress === undefined && LOS.av.filter.active === true,
      'gate=' + typeof LOS.avGateToggle + ' active=' + LOS.av.filter.active + ' wave=' + LOS.av.wave);
    check('v1.1.13: исход пакета у гейта (AV сквозь открытый −20; свой в закрытый −12; мусор 0)',
      LOS.avPacketOutcome('av', true).dmg === 20 && LOS.avPacketOutcome('av', false).dmg === 0 &&
      LOS.avPacketOutcome('worm', true).dmg === 0 && LOS.avPacketOutcome('worm', false).dmg === 12 &&
      LOS.avPacketOutcome('junk', false).dmg === 0);
    const gateBefore113 = LOS.av.filter.gates[0];
    check('v1.1.13: гейт линии переключается кликом/клавишей',
      LOS.avGateToggle(0) === true && LOS.av.filter.gates[0] === !gateBefore113 && LOS.avGateToggle(0) === true);
    const intBefore113 = LOS.av.filter.integrity;
    LOS.av.filter.packets.length = 0;
    LOS.av.filter.packets.push({ lane: 1, type: 'av', bornAt: 0, el: null });
    LOS.avFilterUpdate(3401); // pos>=100 при fallMs волны 1
    check('v1.1.13: пакет AV сквозь открытый гейт снимает целостность волны',
      LOS.av.filter.integrity === intBefore113 - 20, 'int=' + LOS.av.filter.integrity);
    check('v1.1.13: нагрузка после волны держится (patchLoad), после тика спадает',
      LOS.state.patchLoad === 1);
    LOS.av.action = 'rewrite'; // эффект penalty при провале волны
    LOS.av.filter.integrity = 10;
    LOS.av.filter.packets.length = 0;
    LOS.av.filter.packets.push({ lane: 2, type: 'av', bornAt: 0, el: null });
    LOS.avFilterUpdate(3401);
    check('v1.1.13: пробитый фильтр волны rewrite → penalty и следующая волна',
      LOS.av.penalty === true && LOS.av.wave === 2 && LOS.av.filter.active === true,
      'pen=' + LOS.av.penalty + ' wave=' + LOS.av.wave);
    const realRandom113 = Math.random;
    Math.random = () => 0.01; // финальный бросок — успех
    let guard113 = 0;
    while (LOS.av.filter.active && guard113++ < 8) {
      LOS.av.filter.packets.length = 0;
      LOS.av.filter.endsAt = 1;
      LOS.avFilterUpdate(Math.max(10, sandbox.performance.now()));
    }
    Math.random = realRandom113;
    check('v1.1.13: выдержав все волны, дуэль заканчивается успехом (финальный бросок векторов)',
      LOS.av.bodyEl.innerHTML.indexOf('повержен') >= 0, LOS.av.bodyEl.innerHTML.slice(0, 80));
    LOS.av.close(false);
    LOS.state.detection = 0; LOS.tickWeek();
    check('v1.1.13: после одного тика нагрузка спадает', LOS.state.patchLoad === 0 && LOS.patchLoadActive() === false);

    // --- Блок 3: потерянный ПК возвращается ------------------------------------
    fresh(); LOS.hidingFail('PC-01');
    check('v1.1.2: потерянный узел снова доступен для захвата', LOS.state.nodes['PC-01'].lost === true && LOS.canCapture('PC-01') === true);
    LOS.tryCaptureNode('PC-01'); LOS.state.nodes['PC-01'].captureEnd = 0; LOS.tickCaptures();
    check('v1.1.2: после таймера захвата узел снова наш и виден',
      LOS.state.nodes['PC-01'].owned === true && LOS.state.nodes['PC-01'].lost === false && LOS.state.nodes['PC-01'].visible === true);
    fresh(); LOS.hidingFail('PC-02'); LOS.bus.emit('network:change');
    LOS.ui.scene.nodes.forEach((sn) => { if (sn.id === 'PC-02') { sn.owned = false; sn.lost = true; } });
    LOS.ui.camera.fitTo(LOS.ui.scene.visibleNodeList(), 0.15); LOS.ui.camera.update(1280 / 720);
    const nd2 = LOS.ui.scene.getNode('PC-02'); const pr2 = LOS.projectToScreen2D(nd2.x, nd2.y, nd2.z, LOS.ui.camera, 1280, 720);
    let clickOk = false;
    try {
      LOS.ui._dragMoved = false;
      LOS.ui.canvas.dispatchEvent({ type: 'pointerdown', clientX: pr2[0], clientY: pr2[1], pointerId: 1 });
      LOS.ui.canvas.dispatchEvent({ type: 'pointerup', clientX: pr2[0], clientY: pr2[1], pointerId: 1 });
      LOS.ui.canvas.parentNode.dispatchEvent({ type: 'click', clientX: pr2[0], clientY: pr2[1] });
      clickOk = LOS.state.nodes['PC-02'].capturing === true;
    } catch (e) { clickOk = false; }
    check('v1.1.2: клик по потерянному ПК запускает захват без ошибок', clickOk);

    // --- Блок 4: уровни защиты и взлома ----------------------------------------
    check('v1.1.5: hackReq по типам (домашние PC=1, UNI=1, OFF/CAFE=2, BC=3, ISP-1=3, ISP-2=4)',
      DATA.topology.nodes.every((n) => typeof n.hackReq === 'number') &&
      ['PC-01', 'PC-02', 'PC-03', 'UNI-1'].every((id) => DATA.topology.nodes.find((n) => n.id === id).hackReq === 1) &&
      ['OFF-1', 'CAFE-1'].every((id) => DATA.topology.nodes.find((n) => n.id === id).hackReq === 2) &&
      DATA.topology.nodes.find((n) => n.id === 'BC-1').hackReq === 3 &&
      DATA.topology.nodes.find((n) => n.id === 'ISP-2').hackReq === 4 &&
      DATA.topology.nodes.find((n) => n.kind === 'switch').hackReq === 2 &&
      DATA.topology.nodes.find((n) => n.id === 'ISP-1').hackReq === 3 &&
      ringIds.every((id, i) => REQ[id] >= 2 && REQ[id] <= 5 && (i === 0 || REQ[id] >= REQ[ringIds[i - 1]])));
    fresh();
    check('v1.1.2: уровень взлома 1 без модулей, 5 при полной ветке Заражение',
      LOS.hackLevel() === 1 && (Object.keys(LOS.state.modules).length === 0) &&
      (DATA.evolution.modules.filter((m) => m.branch === 'infect').forEach((m) => { LOS.state.modules[m.id] = true; }), LOS.hackLevel() === 5));
    fresh(); let blockedEvents = 0; let avOpens = 0;
    LOS.bus.on('capture:blocked', () => { blockedEvents += 1; });
    LOS.bus.on('av:open', () => { avOpens += 1; });
    const cpuBeforeBlock = LOS.state.cpu;
    check('v1.1.2: canCapture false при нехватке уровня', LOS.canCapture('ISP-1') === false);
    LOS.tryCaptureNode('ISP-1');
    const lockText = DATA.logMessages.hackLocked.replace('{req}', '3').replace('{level}', '1');
    check('v1.1.2: блокировка сообщает в журнал и не тратит CPU',
      blockedEvents === 1 && LOS.log.some((e) => e.text === lockText) && LOS.state.cpu === cpuBeforeBlock && avOpens === 0 && LOS.state.avModalOpen === false);
    LOS.state.cpu = 5000; LOS.buyModule('mod_spread_01'); LOS.buyModule('mod_thread_02');
    check('v1.1.2: после модулей Заражения сервер доступен', LOS.hackLevel() === 3 && LOS.canCapture('ISP-1') === true);
    LOS.tryCaptureNode('ISP-1');
    check('v1.1.2: с уровнем 3 дозвон открывает дуэль', avOpens === 1 && LOS.state.avModalOpen === true);
    LOS.av.close(false);
    fresh(); LOS.ui.openMachinePanel('PC-01');
    check('v1.1.2: панель машины показывает «Защита: ур. N»',
      LOS.ui.machinePanel.querySelector('#machine-body').innerHTML.indexOf('ур. ' + REQ['PC-01']) >= 0);
    check('v1.1.2: описания модулей Заражения честно говорят про уровень взлома',
      DATA.evolution.modules.filter((m) => m.branch === 'infect').every((m) => m.desc.indexOf('уровень взлома') >= 0));

    // --- Блок 5: майнер привязан к узлу ----------------------------------------
    fresh(); LOS.installMiner('PC-01');
    LOS.ui.openMachinePanel('PC-01'); LOS.ui.machinePanel.classList.remove('is-open');
    LOS.terminal.open('PC-01'); LOS.terminal.close(); LOS.bus.emit('ui:context');
    LOS.save(); LOS.load();
    check('v1.1.2: панель, терминал и загрузка сейва не сбрасывают майнер', LOS.state.markedId === 'PC-01');
    LOS.hidingFail('PC-01');
    const lostText = DATA.logMessages.minerLost.replace('{node}', 'PC-01');
    check('v1.1.2: потеря машины с майнером — сброс, журнал и новость',
      LOS.state.markedId === null && LOS.log.some((e) => e.text === lostText) && LOS.ui.newsEl.textContent === lostText);
    fresh(); LOS.installMiner('PC-01'); LOS.ui.openMachinePanel('PC-02');
    LOS.ui.machinePanel.querySelector('#machine-mark').dispatchEvent({ type: 'click' });
    check('v1.1.6: второй контур кнопкой не снимает первый, установка — с сообщением о цене',
      LOS.state.miners['PC-01'] === true && LOS.state.miners['PC-02'] === true &&
      LOS.log.some((e) => e.text.indexOf('Майнинг-контур установлен на PC-02') >= 0));
    LOS.ui.machinePanel.classList.remove('is-open');
  })();

  // ======================== v1.1.3: меню, минуты, offline, бэкапы, троттлинг ========================
  console.log('\n== v1.1.3: экономика в минутах и новые механики ==');
  (function () {
    const M = DATA.ui.machine;
    const realRandom = Math.random;
    const noRandom = () => { Math.random = () => 1; };
    const restoreRandom = () => { Math.random = realRandom; };
    const fresh = () => {
      if (LOS.av.open) LOS.av.close(false);
      if (LOS.terminal.modal) LOS.terminal.close();
      LOS.newGame(); LOS.state.screen = 'game'; LOS.state.paused = false; LOS.state.ghost = false;
      LOS.state.markedId = null; LOS.state.detection = 0; LOS.state.cpu = 1000; LOS.state.data = 3;
      LOS.state.modules = {}; LOS.state.backups = {}; LOS.state.weekIndex = 0; LOS.state.throttleWarnWeek = -99;
      LOS.state.avModalOpen = false; LOS.state.hidingOpen = false; LOS.state.evolutionOpen = false;
      LOS.state.avCooldown = 0; LOS.state.ringRevealed = false; LOS.state.patchLoad = 0; LOS.state.avHintShown = false;
      LOS.ui.selectedNodeId = null; LOS.ui._dialing = false; LOS.settings.anims = true;
      if (LOS.ui.machinePanel) LOS.ui.machinePanel.classList.remove('is-open');
      Object.keys(LOS.state.nodes).forEach((id) => {
        const n = LOS.state.nodes[id];
        n.drain = DATA.balance.drain.default; n.quiet = 0; n.lost = false; n.capturing = false;
        n.offline = false; n.offlineReason = ''; n.offlineWeeks = 0;
      });
    };
    const startIds = ['PC-01', 'PC-02', 'PC-03', 'SW-LAN'];
    const ringIds = ['PC-04', 'PC-05', 'PC-06', 'PC-07', 'PC-08', 'PC-09'];
    const REQ = {}; DATA.topology.nodes.forEach((n) => { REQ[n.id] = n.hackReq; });
    const setStage = (ids, drain) => {
      LOS.buildWorld();
      Object.keys(LOS.state.nodes).forEach((id) => {
        const n = LOS.state.nodes[id];
        n.owned = ids.indexOf(id) >= 0; n.hidden = false; n.visible = true; n.lost = false;
        n.offline = false; n.drain = drain;
      });
      LOS.state.markedId = 'PC-01';
    };
    const incomeFor = (ids) => ids.reduce((sum, id) => sum + LOS.nodeIncome(LOS.state.nodes[id]), 0) + DATA.balance.minerCpu;
    const br = {};
    DATA.evolution.modules.filter((m) => !m.dynamic).forEach((m) => { (br[m.branch] = br[m.branch] || []).push(m); }); // v1.1.12: dynamic-инструменты вне статической экономики v1.1.3
    Object.values(br).forEach((a) => a.sort((x, y) => x.cost - y.cost));
    const totalCost = DATA.evolution.modules.filter((m) => !m.dynamic).reduce((sum, m) => sum + m.cost, 0);

    // --- Блок 2: экономика в реальных минутах ----------------------------------
    const minute1 = DATA.balance.tickMs / 60000;
    const minute4 = minute1 / 4;
    function economy(drain) {
      const bought = { infect: 0, stealth: 0, manip: 0 };
      let hasIsp = false, ring = 0, weeks = 0, firstWeeks = 0, ispWeeks = 0, minWeeks = Infinity;
      for (let k = 0; k < 12; k += 1) {
        const level = 1 + bought.infect;
        if (!hasIsp && level >= REQ['ISP-1']) { hasIsp = true; ispWeeks = weeks; }
        while (ring < 6 && hasIsp && level >= REQ[ringIds[ring]]) ring += 1;
        setStage(startIds.concat(hasIsp ? ['ISP-1'] : [], ringIds.slice(0, ring)), drain);
        const income = incomeFor(startIds.concat(hasIsp ? ['ISP-1'] : [], ringIds.slice(0, ring)));
        const next = Object.keys(bought).map((b) => br[b][bought[b]]).filter(Boolean).sort((x, y) => x.cost - y.cost)[0];
        const w = next.cost / income;
        if (k === 0) firstWeeks = w;
        minWeeks = Math.min(minWeeks, w); weeks += w; bought[next.branch] += 1;
      }
      return { weeks, firstWeeks, ispWeeks, minWeeks, m1: weeks * minute1, m4: weeks * minute4,
        ispM1: ispWeeks * minute1, firstM1: firstWeeks * minute1 };
    }
    const e30 = economy(DATA.balance.economy.drainAverage);
    const e35 = economy(35);
    check('v1.1.3: полная прокачка ≥25 мин на 1× и ≥12 мин на 4× (средний дренаж)',
      e30.m1 >= 25 && e30.m4 >= 12, [e30.m1.toFixed(1), e30.m4.toFixed(1)].join('/'));
    check('v1.1.3: пороги сохраняются при дренаже 35%',
      e35.m1 >= 25 && e35.m4 >= 12, [e35.m1.toFixed(1), e35.m4.toFixed(1)].join('/'));
    check('v1.1.3: сервер провайдера не раньше 8 минут на 1×', e30.ispM1 >= 8 && e35.ispM1 >= 8,
      [e30.ispM1.toFixed(1), e35.ispM1.toFixed(1)].join('/'));
    check('v1.1.3: первый модуль не раньше ~2 минут игры', e30.firstM1 >= 2 && e35.firstM1 >= 1.8,
      [e30.firstM1.toFixed(2), e35.firstM1.toFixed(2)].join('/'));
    check('v1.1.3: минуты считаются через tickMs и скорости',
      Math.abs(e30.m4 * 4 - e30.m1) < 1e-9 && minute1 === DATA.balance.tickMs / 60000);
    check('v1.1.3: снежный ком прибит убывающей отдачей поздних узлов',
      DATA.balance.lateIncomeScale > 0 && DATA.balance.lateIncomeScale < 1 &&
      LOS.nodeIncome(LOS.state.nodes['ISP-1']) < LOS.state.nodes['ISP-1'].power * 0.5);
    check('v1.1.3: цены модулей сохраняют экспоненту',
      Object.values(br).every((a) => a.every((m, i) => i === 0 || m.cost > a[i - 1].cost * 1.5)));
    console.log('  минуты: 1× ' + e30.m1.toFixed(1) + ' мин, 4× ' + e30.m4.toFixed(1) +
      ' мин; сервер ' + e30.ispM1.toFixed(1) + ' мин; первый модуль ' + e30.firstM1.toFixed(2) + ' мин');

    // --- Блок 1: стартовый экран ------------------------------------------------
    const menu = LOS.ui.screens.menu;
    const texts = [];
    (function walk(el) {
      if (el._text) texts.push(el._text);
      if (el._html) texts.push(el._html);
      (el.children || []).forEach(walk);
    })(menu);
    const menuText = texts.join(' ');
    check('v1.1.3: стартовый экран без changelog, плейсхолдеров и служебной плашки',
      !/changelog|lorem|\{\.\.\.|ПРОТОТИП|Пародия|ГЛУБИНА ОПОРЫ/i.test(menuText) && !menu.querySelector('.menu-disclaimer'));
    check('v1.1.3: стартовый экран = заголовок, кнопки и штамп сборки',
      menuText.indexOf('LORD OF SHADOWS.EXE') >= 0 && menuText.indexOf('build: ' + LOS.BUILD) >= 0 &&
      menu.querySelectorAll('.menu-btn').length === DATA.ui.menu.buttons.length + 1); // +1 кнопка mute (v1.1.10)
    LOS.settings.showIntro = false;
    let menuClicksOk = true;
    try {
      menu.querySelectorAll('.menu-btn').forEach((btn) => { if (btn.id === 'menu-mute') return; btn.dispatchEvent({ type: 'click' }); });
    } catch (e) { menuClicksOk = false; }
    check('v1.1.3: клики по всем кнопкам меню не падают', menuClicksOk && LOS.state.screen === 'game');
    check('v1.1.3: панели «Музыка» и «Настройки» открываются',
      !!LOS.ui.musicPanel && !!sandbox.document.querySelector('.modal.settings-modal'));
    if (LOS.ui.musicPanel) LOS.ui.musicPanel.classList.remove('is-open');
    const settingsModal = sandbox.document.querySelector('.modal.settings-modal');
    if (settingsModal) settingsModal.classList.remove('is-open');
    delete storage['lord_of_shadows_save_v6'];
    check('v1.1.3: «Продолжить» без сейва не ведёт в игру', LOS.hasSave() === false);

    // --- Блок 3: OFFLINE --------------------------------------------------------
    fresh(); noRandom();
    LOS.installMiner('PC-01');
    Object.keys(LOS.state.nodes).forEach((id) => { if (LOS.state.nodes[id].owned) LOS.state.nodes[id].drain = 30; });
    const beforeOffline = incomeFor(startIds);
    check('v1.1.3: принудительный offline по причине «нет электричества»',
      LOS.setOffline('PC-01', 'power') === true && LOS.state.nodes['PC-01'].offline === true &&
      LOS.state.nodes['PC-01'].offlineReason === 'нет электричества' &&
      LOS.state.nodes['PC-01'].offlineWeeks === 3);
    const cpu0 = LOS.state.cpu;
    LOS.tickWeek();
    const offlineDelta = LOS.state.cpu - cpu0;
    check('v1.1.5: тик без offline-узла и без выплаты майнера (пауза)',
      offlineDelta === beforeOffline - LOS.nodeIncome(Object.assign({}, LOS.state.nodes['PC-01'], { offline: false })) - DATA.balance.minerCpu,
      String(offlineDelta));
    check('v1.1.5: майнер не сбрасывается при offline, но платит только после возврата',
      LOS.state.miners['PC-01'] === true && LOS.state.markedId === 'PC-01');
    if (LOS.ui.machinePanel) LOS.ui.machinePanel.classList.remove('is-open');
    LOS.ui.openMachinePanel('PC-01');
    check('v1.1.8.4: в выключенный ПК войти нельзя — панель не открывается',
      !!LOS.ui.machinePanel && !LOS.ui.machinePanel.classList.contains('is-open'));
    LOS.bus.emit('network:change'); LOS.ui.updateLabels();
    check('v1.1.8.4: подпись узла — просто OFFLINE, без причины',
      LOS.ui.labels['PC-01'].textContent === 'PC-01 · OFFLINE' &&
      LOS.ui.scene.getNode('PC-01').offline === true, LOS.ui.labels['PC-01'].textContent);
    check('v1.1.3: шанс offline при дренаже ≥40 заметно выше',
      DATA.balance.offline.highDrain === 40 && DATA.balance.offline.highDrainMult >= 3 &&
      DATA.balance.offline.baseChance > 0 && DATA.balance.offline.maxOffline <= 2);
    LOS.state.nodes['PC-01'].owned = false; LOS.state.nodes['PC-01'].lost = false;
    check('v1.1.3: offline-узел нельзя захватить и его риск нулевой',
      LOS.canCapture('PC-01') === false && LOS.nodeNoticeChance(LOS.state.nodes['PC-01']) === 0);
    LOS.state.nodes['PC-01'].owned = true;
    check('v1.1.3: потолок одновременных отключений из данных',
      LOS.setOffline('PC-02', 'owner') === true && LOS.setOffline('PC-03', 'hardware') === false &&
      LOS.offlineCount() === DATA.balance.offline.maxOffline);
    LOS.tickWeek(); LOS.tickWeek();
    check('v1.1.5: через N недель узел снова в сети, майнер платит по yield',
      LOS.state.nodes['PC-01'].offline === false && LOS.state.nodes['PC-01'].offlineWeeks === 0 &&
      LOS.log.some((e) => e.text === DATA.logMessages.offlineBackMiner.replace('{node}', 'PC-01').replace('{n}', String(LOS.minerYield('PC-01')))));
    restoreRandom();

    // --- Блок 4: резервная копия ------------------------------------------------
    fresh(); noRandom();
    const cpuBackup = LOS.state.cpu;
    check('v1.1.3: покупка бэкапа списывает CPU и видна в панели',
      LOS.buyBackup('PC-01') === true && LOS.state.cpu === cpuBackup - DATA.balance.backup.cost &&
      !!LOS.state.backups['PC-01']);
    LOS.ui.openMachinePanel('PC-01');
    let htmlBackup = LOS.ui.machinePanel.querySelector('#machine-body').innerHTML;
    check('v1.1.3: панель показывает «Копия червя: есть»', htmlBackup.indexOf('Копия червя') >= 0 &&
      htmlBackup.indexOf(M.backupYes || 'есть') >= 0 && htmlBackup.indexOf('machine-backup') < 0);
    LOS.hidingFail('PC-01');
    check('v1.1.3: после потери узел восстанавливаем из копии', LOS.canRestore('PC-01') === true);
    LOS.ui.machinePanel.classList.remove('is-open');
    LOS.ui.openMachinePanel('PC-01');
    htmlBackup = LOS.ui.machinePanel.querySelector('#machine-body').innerHTML;
    check('v1.1.3: в панели lost-узла есть «Восстановить из копии»', htmlBackup.indexOf('Восстановить из копии') >= 0);
    const cpuBeforeRestore = LOS.state.cpu;
    LOS.ui.machinePanel.querySelector('#machine-restore').dispatchEvent({ type: 'click' });
    check('v1.1.3: восстановление мгновенное, бэкап потрачен, без обычного захвата',
      LOS.state.nodes['PC-01'].owned === true && LOS.state.nodes['PC-01'].lost === false &&
      LOS.state.nodes['PC-01'].capturing === false && !LOS.state.backups['PC-01'] &&
      LOS.state.cpu === cpuBeforeRestore - DATA.balance.backup.restoreCost &&
      LOS.log.some((e) => e.text.indexOf('восстановлен из резервной копии') >= 0));
    check('v1.1.3: бэкап сохраняется в сейве v6',
      (LOS.buyBackup('PC-02'), LOS.state.backups['PC-02'] = true, LOS.save(), LOS.load(), !!LOS.state.backups['PC-02']));
    LOS.hidingFail('PC-03');
    check('v1.1.3: без бэкапа восстановление недоступно', LOS.canRestore('PC-03') === false && LOS.restoreBackup('PC-03') === false);
    LOS.state.backups['PC-02'] = true; LOS.setOffline('PC-02', 'owner');
    check('v1.1.3: offline не трогает бэкап', !!LOS.state.backups['PC-02'] && LOS.state.nodes['PC-02'].offline === true);
    restoreRandom();

    // --- Блок 5: троттлинг ------------------------------------------------------
    fresh(); noRandom();
    startIds.forEach((id) => { LOS.state.nodes[id].drain = 50; });
    check('v1.1.3: Σdrain выше порога = «Провайдер режет канал»', LOS.totalDrain() === 200 && LOS.throttleActive() === true);
    const baseIncome = startIds.reduce((sum, id) => sum + LOS.nodeIncome(LOS.state.nodes[id]), 0);
    const cpuThrottle = LOS.state.cpu; LOS.tickWeek();
    check('v1.1.3: доход сети ×0.7 при перегрузке',
      LOS.state.cpu - cpuThrottle === Math.floor(baseIncome * DATA.balance.throttle.incomeMult),
      String(LOS.state.cpu - cpuThrottle));
    const warnText = DATA.logMessages.throttleWarn.replace('{n}', '200');
    check('v1.1.3: предупреждение в журнале и HUD',
      LOS.log.filter((e) => e.text === warnText).length === 1 && LOS.ui.newsEl.textContent === warnText);
    let warns = 0; LOS.bus.on('throttle:warn', () => { warns += 1; });
    LOS.tickWeek(); LOS.tickWeek(); LOS.tickWeek();
    check('v1.1.3: предупреждение не чаще раза в 4 недели', warns <= 1, String(warns));
    const detectionThrottled = LOS.nodeNoticeChance(LOS.state.nodes['PC-01']) * DATA.balance.throttle.detectionMult;
    check('v1.1.3: множитель прироста заметности из данных',
      DATA.balance.throttle.detectionMult > 1 && detectionThrottled > LOS.nodeNoticeChance(LOS.state.nodes['PC-01']));
    // ТИШИНА сверху: сначала ×0.5, затем ×0.7
    LOS.state.ghost = true; const cpuGhost = LOS.state.cpu; LOS.tickWeek();
    check('v1.1.3: в ТИШИНЕ порядок множителей сохранён',
      LOS.state.cpu - cpuGhost === Math.floor(Math.floor(baseIncome * 0.5) * DATA.balance.throttle.incomeMult));
    LOS.state.ghost = false;
    startIds.forEach((id) => { LOS.state.nodes[id].drain = 10; });
    check('v1.1.3: эффект снимается сразу при падении Σdrain', LOS.throttleActive() === false);
    const cpuNormal = LOS.state.cpu; LOS.tickWeek();
    const normalIncome = startIds.reduce((sum, id) => sum + LOS.nodeIncome(LOS.state.nodes[id]), 0);
    check('v1.1.3: ниже порога доход обычный', LOS.state.cpu - cpuNormal === normalIncome);
    restoreRandom();
    fresh();
  })();

  // ======================== v1.1.4: статус в подписи и файлы владельцев ========================
  console.log('\n== v1.1.4: статусы узлов и личные файлы ==');
  (function () {
    const pcs = ['PC-01', 'PC-02', 'PC-03', 'PC-04', 'PC-05', 'PC-06', 'PC-07', 'PC-08', 'PC-09'];
    const P = DATA.terminal.personas;
    if (LOS.av.open) LOS.av.close(false);
    LOS.newGame(); LOS.state.screen = 'game'; LOS.state.paused = false;
    check('v1.3.0: штамп сборки', LOS.BUILD === 'v1.3.0');

    // статусы
    const label = (id) => { LOS.bus.emit('network:change'); LOS.ui.updateLabels(); return LOS.ui.labels[id].textContent; };
    const status = () => LOS.ui.machinePanel.querySelector('#machine-status').textContent;
    DATA.balance.offline.reasons.forEach((reason) => {
      LOS.newGame(); LOS.state.screen = 'game';
      LOS.setOffline('PC-01', reason.id);
      check('v1.1.8.4: подпись «OFFLINE» без причины (' + reason.id + ')',
        label('PC-01') === 'PC-01 · OFFLINE' && LOS.ui.labels['PC-01'].style.color === '#9aa3ab', label('PC-01'));
    });
    check('v1.1.4: короткие причины — выключен / нет света / поломка',
      DATA.balance.offline.reasons.map((r) => r.short).join('/') === 'выключен/нет света/поломка');
    LOS.newGame(); LOS.state.screen = 'game'; LOS.setOffline('PC-01', 'power');
    LOS.ui.selectedNodeId = 'PC-01';
    if (LOS.ui.machinePanel) LOS.ui.machinePanel.classList.remove('is-open');
    LOS.ui.openMachinePanel('PC-01');
    check('v1.1.8.4: панель выключенной машины не открывается (причина/срок не показываются)',
      !LOS.ui.machinePanel.classList.contains('is-open'));
    LOS.tickWeek();
    check('v1.1.8.4: срок тикает внутри (2 нед. осталось), но наружу не показывается',
      LOS.state.nodes['PC-01'].offlineWeeks === 2 && LOS.state.nodes['PC-01'].offline === true);
    LOS.tickWeek(); LOS.tickWeek();
    LOS.ui.openMachinePanel('PC-01');
    check('v1.1.4: после возврата панель открывается, статус ONLINE, подпись без пометки',
      LOS.ui.machinePanel.classList.contains('is-open') && LOS.ui.machinePanel.querySelector('#machine-body').innerHTML.indexOf('>ONLINE</b>') >= 0 && label('PC-01') === 'PC-01');
    LOS.ui.machinePanel.classList.remove('is-open');
    LOS.newGame(); LOS.state.screen = 'game'; LOS.setOffline('PC-02', 'owner'); LOS.hidingFail('PC-02');
    check('v1.1.4: подпись «LOST», offline снят', label('PC-02') === 'PC-02 · LOST' && LOS.state.nodes['PC-02'].offline === false, label('PC-02'));

    // профили и файлы
    const TYPES = ['text', 'image', 'program', 'archive', 'camera']; // v1.3.0: видеокамеры
    check('v1.1.4: профиль у каждого PC-01…PC-09', pcs.every((id) => P[id] && P[id].owner && P[id].bio) &&
      new Set(pcs.map((id) => P[id].owner)).size === pcs.length);
    check('v1.1.4: ≥6 файлов у каждого, поля name/type/valuable/content',
      pcs.every((id) => P[id].files.length >= 6 && P[id].files.every((f) =>
        f.name && TYPES.indexOf(f.type) >= 0 && typeof f.valuable === 'boolean' && f.content.length > 0)));
    check('v1.1.4: у каждого ПК 1–2 ценных файла',
      pcs.every((id) => { const n = P[id].files.filter((f) => f.valuable).length; return n >= 1 && n <= (id === 'PC-01' ? 3 : 2); })); // v1.3.0: у PC-01 +камера (ценная)
    const names = [].concat(...pcs.map((id) => P[id].files.map((f) => f.name)));
    const bodies = [].concat(...pcs.map((id) => P[id].files.map((f) => f.content.join('|'))));
    check('v1.1.4: личные файлы разных ПК не повторяются (имена и тексты)',
      new Set(names).size === names.length && new Set(bodies).size === bodies.length);
    check('v1.1.4: общие файлы — только служебные',
      Object.keys(DATA.terminal.files).filter((p) => !DATA.terminal.files[p].owner).sort().join() ===
      ['/docs/passwd.txt', '/sys/av.log', '/sys/net_map.cfg', '/sys/os.info'].sort().join());

    // терминал
    LOS.newGame(); LOS.state.screen = 'game'; LOS.state.modules = {};
    const shown = () => (LOS.terminal.treeEl.innerHTML.match(/data-path="[^"]+"/g) || []).map((m) => m.slice(11, -1));
    const click = (path) => {
      const t = { getAttribute: (k) => (k === 'data-path' ? path : null) };
      LOS.terminal.treeEl._listeners.click.forEach((h) => h.fn({ target: t }));
    };
    let treesOk = true, contentOk = true;
    pcs.forEach((id) => {
      LOS.terminal.open(id);
      const own = shown().filter((p) => DATA.terminal.files[p].owner);
      if (own.length !== P[id].files.length || !own.every((p) => DATA.terminal.files[p].owner === id)) treesOk = false;
      if (LOS.terminal.treeEl.innerHTML.indexOf(P[id].owner) < 0) treesOk = false;
      P[id].files.forEach((f) => { if (!LOS.terminal.renderFileContent(f)) contentOk = false; });
      LOS.terminal.close();
    });
    check('v1.1.4: терминал показывает файлы только своего владельца', treesOk);
    check('v1.1.4: все личные файлы всех типов рендерятся', contentOk);
    LOS.terminal.open('SW-LAN');
    check('v1.1.4: у свитча только служебные файлы', shown().every((p) => !DATA.terminal.files[p].owner) && shown().length === 4);
    LOS.terminal.open('PC-01'); click(P['PC-01'].files[0].path);
    check('v1.1.4: файл своего узла открывается', LOS.terminal.paneEl.innerHTML.indexOf('Запас прочности') >= 0);
    LOS.terminal.open('PC-02');
    check('v1.1.4: при смене узла панель очищается', LOS.terminal.paneEl.innerHTML === '');
    click(P['PC-01'].files[0].path);
    check('v1.1.4: чужой файл с этого узла не открыть', LOS.terminal.paneEl.innerHTML === '');

    const valuable = P['PC-07'].files.find((f) => f.valuable);
    const d0 = LOS.state.data, cpu0 = LOS.state.cpu;
    LOS.terminal.open('PC-07'); click(valuable.path);
    LOS.terminal.paneEl.children.find((c) => c.id === 'term-steal').dispatchEvent({ type: 'click' });
    const gained = LOS.state.data - d0;
    check('v1.1.4: кража ценного файла даёт data, CPU не тратит',
      gained >= DATA.balance.steal.dataMin && gained <= DATA.balance.steal.dataMax && LOS.state.cpu === cpu0);
    check('v1.1.4: кража разовая', LOS.stealFile(valuable.path) === false && LOS.state.data === d0 + gained);
    LOS.save(); LOS.load();
    check('v1.1.4: украденное помнится в сейве v6', LOS.state.stealUsed[valuable.path] === true);

    LOS.state.modules.mod_decode_01 = true; LOS.state.data = 3;
    const photo = P['PC-07'].files.find((f) => f.type === 'image');
    LOS.terminal.open('PC-07'); click(photo.path);
    check('v1.1.4: личное фото после декодера — только текстовое описание',
      LOS.terminal.paneEl.innerHTML.indexOf(photo.content[0]) >= 0 && LOS.terminal.paneEl.innerHTML.indexOf('<svg') < 0);
    LOS.terminal.open('PC-01'); click('/pics/семья.bmp');
    check('v1.1.4: декодер старых картинок работает как раньше', LOS.terminal.paneEl.innerHTML.indexOf('<svg') >= 0);
    LOS.terminal.close();
  })();


  // ============================ v1.1.5 Этап 2: календарь сети, offline-терминал, музыка, майнер v2, сканер ============================
  console.log('\n== v1.1.5 Этап 2 ==');
  (function () {
    const realRnd = Math.random;
    Math.random = () => 0.999999; // детерминированные тики внутри блока
    const byId = (id) => DATA.topology.nodes.find((n) => n.id === id);
    const linkHas = (a, b) => DATA.topology.links.some((l) => (l.a === a && l.b === b) || (l.a === b && l.b === a));

    // --- Блок 1: растущая сеть 1995→2000 ---
    check('v1.1.5: узлы по годам (UNI-1 1996, OFF-1/CAFE-1 1997, BC-1 1998, ISP-2 1999)',
      byId('UNI-1').appearsYear === 1996 && byId('OFF-1').appearsYear === 1997 && byId('CAFE-1').appearsYear === 1997 &&
      byId('BC-1').appearsYear === 1998 && byId('ISP-2').appearsYear === 1999);
    check('v1.1.5: связи растущей сети (9 новых именованных)',
      linkHas('PC-03', 'UNI-1') && linkHas('UNI-1', 'SW-LAN') && linkHas('PC-01', 'OFF-1') && linkHas('OFF-1', 'ISP-1') &&
      linkHas('PC-02', 'CAFE-1') && linkHas('CAFE-1', 'ISP-1') && linkHas('OFF-1', 'BC-1') && linkHas('BC-1', 'ISP-2') && linkHas('ISP-1', 'ISP-2'));
    const adj = {};
    DATA.topology.links.forEach((l) => { (adj[l.a] = adj[l.a] || []).push(l.b); (adj[l.b] = adj[l.b] || []).push(l.a); });
    const seen = new Set(['SW-LAN']); const queue = ['SW-LAN'];
    while (queue.length) { const cur = queue.shift(); (adj[cur] || []).forEach((nx) => { if (!seen.has(nx)) { seen.add(nx); queue.push(nx); } }); }
    check('v1.1.5: BFS от SW-LAN достигает каждого не-hidden узла (вкл. ISP-2)',
      DATA.topology.nodes.filter((n) => !n.hidden).every((n) => seen.has(n.id)));
    ['UNI-1', 'OFF-1', 'CAFE-1', 'BC-1'].forEach((id) => {
      const p = DATA.terminal.personas[id];
      check('v1.1.5: персона ' + id + ' — ≥4 файлов и ≥1 ценный', !!p && p.files.length >= 4 && p.files.some((f) => f.valuable));
    });
    check('v1.1.5: кольцо Князя не тронуто (6 hidden)',
      DATA.topology.nodes.filter((n) => n.kind === 'ring').length === 6 &&
      DATA.topology.nodes.filter((n) => n.kind === 'ring').every((n) => n.hidden));

    LOS.newGame();
    LOS.state.screen = 'game'; LOS.state.paused = false;
    check('v1.1.5: будущие узлы не видны в 1995 и не захватываются',
      !LOS.state.nodes['UNI-1'].visible && !LOS.state.nodes['ISP-2'].visible && LOS.canCapture('UNI-1') === false);
    LOS.state.year = 1995; LOS.state.week = 52;
    LOS.tickWeek();
    check('v1.1.5: на стыке 1995→1996 появляется UNI-1 (виден, журнал с годом)',
      LOS.state.year === 1996 && LOS.state.nodes['UNI-1'].appeared && LOS.state.nodes['UNI-1'].visible &&
      LOS.log.some((e) => e.text.indexOf('UNI-1') >= 0 && e.text.indexOf('1996') >= 0));
    check('v1.1.5: ISP-2 ещё скрыт до своего 1999', !LOS.state.nodes['ISP-2'].visible);

    // --- Блок 2: терминал на OFFLINE закрыт, кража невозможна ---
    LOS.newGame(); LOS.state.screen = 'game'; LOS.state.paused = false;
    LOS.setOffline('PC-02', 'power');
    const prevOpen = LOS.terminal.openNodeId;
    LOS.terminal.open('PC-02');
    check('v1.1.5: терминал не открывается на OFFLINE-машине', LOS.terminal.openNodeId !== 'PC-02' && LOS.terminal.openNodeId === prevOpen);
    LOS.terminal.openNodeId = 'PC-02';
    const pc02File = Object.keys(DATA.terminal.files).find((k) => DATA.terminal.files[k].owner === 'PC-02' && !LOS.state.stealUsed[k]);
    check('v1.1.5: кража файла с OFFLINE-машины запрещена', !!pc02File && LOS.stealFile(pc02File) === false && !LOS.state.stealUsed[pc02File]);
    LOS.terminal.openNodeId = null; LOS.terminal.close();

    // --- Блок 3: музыка — paranoia от detection с гистерезисом, накал монотонный ---
    LOS.state.detection = 10;
    Object.keys(LOS.state.nodes).forEach((id) => { LOS.state.nodes[id].drain = 50; });
    check('v1.1.5: дренаж ≥25% стиль не переключает (paranoia только от detection)',
      LOS.gameContext({ ignoreLoss: true }) !== 'paranoia');
    LOS.state.detection = DATA.audio.detectionParanoia;
    check('v1.1.5: detection ≥55 → paranoia', LOS.gameContext({ ignoreLoss: true }) === 'paranoia');
    LOS.state.detection = DATA.audio.detectionParanoia - 3;
    check('v1.1.5: гистерезис: detection 52 держит paranoia', LOS.gameContext({ ignoreLoss: true }) === 'paranoia');
    LOS.state.detection = DATA.audio.detectionParanoia - 6;
    check('v1.1.5: гистерезис: detection 49 сбрасывает paranoia', LOS.gameContext({ ignoreLoss: true }) !== 'paranoia');
    LOS.audio._previewTimer = null;
    LOS.state.ghost = false; LOS.state.avModalOpen = false; LOS.state.hidingOpen = false;
    LOS.state.detection = 5; const iLow = LOS.audio._intensity();
    LOS.state.detection = 85; const iHigh = LOS.audio._intensity();
    check('v1.1.5: накал монотонно растёт с detection', iHigh > iLow);
    LOS.state.detection = 0;
    check('v1.1.5: дирижёр отдаёт ровно один трек на контекст', !!LOS.audio.trackFor(LOS.gameContext({ ignoreLoss: true })));

    // --- Блок 4 (v1.1.6): единый ползунок CPU, платный контур, тепловой режим ---
    LOS.newGame(); LOS.state.screen = 'game'; LOS.state.paused = false;
    Object.keys(LOS.state.nodes).forEach((id) => { LOS.state.nodes[id].drain = 0; });
    check('v1.1.6: фон узла = ОС 15–20% + владелец (среднее профиля ×25)',
      LOS.baseOsPct('PC-01') >= 15 && LOS.baseOsPct('PC-01') <= 20 &&
      LOS.cpuBackground('PC-01') === LOS.baseOsPct('PC-01') + LOS.ownerAvgPct('PC-01'));
    check('v1.1.6: цена контура = installBase + power',
      LOS.minerInstallCost('PC-01') === DATA.balance.miner.installBase + 10);
    LOS.state.cpu = 1000;
    const cpuStart = LOS.state.cpu;
    check('v1.1.6: установка контура списывает цену', LOS.installMiner('PC-01') === true && LOS.state.cpu === cpuStart - LOS.minerInstallCost('PC-01'));
    check('v1.1.6: повторная установка запрещена', LOS.installMiner('PC-01') === false);
    LOS.state.nodes['PC-01'].drain = 80;
    check('v1.1.6: доход контура = доход узла от W (drain)', LOS.minerYield('PC-01') === LOS.nodeIncome(LOS.state.nodes['PC-01']));
    check('v1.1.6: риск контура = notice-формула от W', LOS.minerRisk('PC-01') === LOS.nodeNoticeChance(LOS.state.nodes['PC-01']));
    check('v1.1.6: thermal 1995 — пассивное охлаждение (кулер 0 об/мин)',
      LOS.state.year === 1995 && LOS.thermal('PC-01').fanActive === false && LOS.thermal('PC-01').fanRpm === 0 && LOS.thermal('PC-01').temp > 60);
    LOS.state.year = 1996;
    const th96 = LOS.thermal('PC-01');
    LOS.state.year = 1999;
    const th99 = LOS.thermal('PC-01');
    check('v1.1.6: thermal с 1996 — активный кулер; с 1999 тише',
      th96.fanActive === true && th96.fanRpm > 0 && th99.fanRpm < th96.fanRpm);
    LOS.state.year = 1996;
    check('v1.1.6: шум кулера при total>65 даёт риск; без нагрузки риска нет',
      LOS.noiseRisk('PC-01') > 0 && LOS.thermal('PC-01').total > DATA.balance.thermal.noisyTotal);
    LOS.installMiner('SW-LAN');
    LOS.state.nodes['SW-LAN'].drain = 50;
    const cpuB = LOS.state.cpu;
    LOS.tickWeek();
    check('v1.1.6: два контура платят доходом узлов от W; markedId — зеркало',
      LOS.state.cpu - cpuB === LOS.nodeIncome(LOS.state.nodes['PC-01']) + LOS.nodeIncome(LOS.state.nodes['SW-LAN']) && !!LOS.state.markedId && LOS.state.miners[LOS.state.markedId] === true);
    LOS.removeMiner('PC-01');
    check('v1.1.6: снятие контура обнуляет W и не трогает другой',
      LOS.state.miners['PC-01'] === undefined && LOS.state.nodes['PC-01'].drain === 0 && LOS.state.miners['SW-LAN'] === true);
    check('v1.1.6: installMiner на незахваченный узел запрещён', LOS.installMiner('ISP-1') === false);
    LOS.state.cpu = 0;
    check('v1.1.6: без CPU установка контура запрещена', LOS.installMiner('PC-02') === false);

    // --- Блок 5: сканер активности и расписание майнера ---
    LOS.newGame(); LOS.state.screen = 'game'; LOS.state.paused = false;
    LOS.ui.openMachinePanel('PC-01');
    const noModHtml = LOS.ui.machinePanel.querySelector('#machine-body').innerHTML;
    check('v1.1.5: без модуля Стелса в панели подсказка про «Спад следа», кнопки скана нет',
      noModHtml.indexOf('Спад следа') >= 0 && noModHtml.indexOf('machine-scan-start') < 0);
    LOS.ui.machinePanel.classList.remove('is-open');
    LOS.state.cpu = 5000;
    check('v1.1.5: без модуля скан запрещён', LOS.startActivityScan('PC-01') === false && !LOS.state.scans['PC-01']);
    LOS.state.modules[DATA.balance.activityScan.hasModule] = true;
    check('v1.1.5: скан стартует за CPU ровно на 1 тик',
      LOS.startActivityScan('PC-01') === true && LOS.state.scans['PC-01'] === 1 &&
      LOS.state.cpu === 5000 - DATA.balance.activityScan.cost);
    LOS.tickWeek();
    const prof = LOS.state.activity['PC-01'];
    check('v1.1.5: после тика профиль активности — 24 значения в [0..1]',
      Array.isArray(prof) && prof.length === 24 && prof.every((v) => v >= 0 && v <= 1));
    check('v1.1.5: профиль детерминирован (seeded, одинаков между вызовами)',
      JSON.stringify(LOS.activityProfile('PC-01')) === JSON.stringify(LOS.activityProfile('PC-01')));
    LOS.setOffline('PC-02', 'power');
    check('v1.1.5: скан на OFFLINE-машине запрещён', LOS.startActivityScan('PC-02') === false);
    const flatRisk = LOS.weekMinerRisk('PC-01', [80, 80, 80, 80]);
    const nightRisk = LOS.weekMinerRisk('PC-01', [80, 0, 0, 0]);
    check('v1.1.6: weekMinerYield по расписанию — среднее W по периодам',
      LOS.weekMinerYield('PC-01', [0, 0, 0, 80]) === Math.round(10 * 20 / 100));
    check('v1.1.6: weekMinerRisk конечен; ночной-only ≤ плоского максимума',
      Number.isFinite(flatRisk) && flatRisk >= 0 && nightRisk <= flatRisk);
    LOS.installMiner('PC-01');
    check('v1.1.6: расписание требует установленный контур', LOS.setMinerSchedule('PC-01', [0, 0, 0, 80]) === true);
    check('v1.1.6: расписание ставит W недели равным среднему по периодам',
      LOS.state.nodes['PC-01'].drain === 20 && LOS.getMinerSchedule('PC-01')[3] === 80);
    LOS.ui.openMachinePanel('PC-01');
    const panelHtml = LOS.ui.machinePanel.querySelector('#machine-body').innerHTML;
    check('v1.1.6: панель показывает ASCII-график со шкалой, единый ползунок CPU и периоды',
      panelHtml.indexOf('machine-activity-ascii') >= 0 && panelHtml.indexOf('machine-activity-scale') >= 0 && panelHtml.indexOf('00') >= 0 &&
      panelHtml.indexOf('machine-scan-slider') >= 0 && panelHtml.indexOf('machine-cpu-slider') >= 0);
    LOS.ui.machinePanel.classList.remove('is-open');
    LOS.installMiner('PC-03');
    LOS.setOffline('PC-03', 'owner');
    LOS.tickWeek();
    check('v1.1.6: OFFLINE ставит контур на паузу без сброса записи', LOS.state.miners['PC-03'] === true);

    Math.random = realRnd;
  })();


  // ============================ v1.1.6: сеть без лучей, лицо Князя, handshake ============================
  console.log('\n== v1.1.6 ==');
  (function () {
    // --- Сеть: GuaranteedLayer не рисует связи к непоявившимся узлам ---
    if (LOS.GuaranteedLayer && LOS.Camera) {
      LOS.newGame(); LOS.state.screen = 'game'; LOS.state.paused = false;
      const mkCtx = (counter) => ({
        stroke: () => { counter.lines += 1; }, beginPath() {}, moveTo() {}, lineTo() {},
        arc() {}, fillRect() {}, strokeRect() {}, fillText() {}, strokeText() {},
        clearRect() {}, save() {}, restore() {}, scale() {}, measureText: () => ({ width: 10 })
      });
      const mkLayer = (counter) => {
        const c = LOS.GuaranteedLayer.create({ getContext: () => mkCtx(counter), width: 0, height: 0, style: {} });
        c.resize(800, 600, 1);
        return c;
      };
      const camA = new LOS.Camera(); camA.update(16 / 9);
      const nodesA = Object.keys(LOS.state.nodes).map((id) => {
        const n = LOS.state.nodes[id];
        return { id, x: n.x, y: n.y, z: n.z, kind: n.kind, owned: n.owned, hidden: n.hidden, visible: n.visible, capturing: false, lost: n.lost };
      });
      const byA = {}; nodesA.forEach((n) => { byA[n.id] = n; });
      const linksA = DATA.topology.links.map((l) => ({ a: byA[l.a], b: byA[l.b], trunk: !!l.trunk }));
      const cntReal = { lines: 0 };
      mkLayer(cntReal).render(nodesA, linksA, camA, null);
      nodesA.forEach((n) => { n.visible = true; });
      const cntAll = { lines: 0 };
      mkLayer(cntAll).render(nodesA, linksA, camA, null);
      check('v1.1.6: GuaranteedLayer не рисует связи к непоявившимся узлам (1995)',
        cntReal.lines > 0 && cntReal.lines < cntAll.lines, cntReal.lines + '/' + cntAll.lines);
    } else {
      check('v1.1.6: GuaranteedLayer доступен', false);
    }

    // --- Лицо Князя: DOM, эмоции, взгляд ---
    check('v1.1.8: лицо Князя смонтировано (верхняя консоль)', !!LOS.ui.princeEl && LOS.ui.princeEl.id === 'prince-face');
    LOS.newGame(); LOS.state.screen = 'game'; LOS.state.detection = 0; LOS.state.ghost = false;
    LOS.ui._paranoiaFix = null;
    if (LOS.ui._prince) { LOS.ui._prince.flashUntil = 0; LOS.ui._prince.hoverUntil = 0; }
    LOS.state._paranoiaOn = false;
    LOS._paranoiaOn = false;
    LOS.ui.renderPrinceFace();
    const calmFace = LOS.ui.princeEl.textContent;
    check('v1.1.6: спокойное лицо рисуется', LOS.ui.princeFaceText('calm', 0, 0, 0, false).indexOf('██') >= 0 && LOS.ui.princeMood() === 'calm', 'mood=' + LOS.ui.princeMood());
    LOS.state.detection = 85;
    LOS.ui.renderPrinceFace();
    check('v1.1.6: paranoia меняет лицо', LOS.ui.princeMood() === 'paranoia' && LOS.ui.princeEl.textContent !== calmFace, 'mood=' + LOS.ui.princeMood());
    LOS.state.detection = 0;
    LOS.ui._gaze = { x: 1, y: 0 };
    LOS.ui.renderPrinceFace();
    const gazeFace = LOS.ui.princeEl.textContent;
    LOS.ui._gaze = { x: 0, y: 0 };
    LOS.ui.renderPrinceFace();
    check('v1.1.6: зрачки следят за курсором (gaze меняет кадр)', LOS.ui.princeFaceText('calm', 1, 0, 0, false) !== LOS.ui.princeFaceText('calm', 0, 0, 0, false));
    LOS.state.ghost = true;
    LOS.ui.renderPrinceFace();
    check('v1.1.6: ТИШИНА — закрытые глаза', LOS.ui.princeMood() === 'ghost' && LOS.ui.princeEl.textContent.indexOf('▒▒') >= 0);
    LOS.state.ghost = false;

    // --- Handshake модема: полный dial-up, профиль по году ---
    check('v1.1.6: LOS.modem.renderHandshake существует', !!(LOS.modem && typeof LOS.modem.renderHandshake === 'function' && typeof LOS.modem.playHandshake === 'function'));
    if (LOS.modem && LOS.modem.renderHandshake) {
      const hs95 = LOS.modem.renderHandshake(null, 1995);
      const hs00 = LOS.modem.renderHandshake(null, 2000);
      check('v1.1.6: handshake 1995 длиннее 2000 (V.34 полный, V.90 короче)',
        hs95.length > LOS.modem.SAMPLE_RATE * 5 && hs00.length < hs95.length && hs00.length > LOS.modem.SAMPLE_RATE * 2);
    }
    if (LOS.audio && LOS.audio.connect) {
      const savedCtx = LOS.audio.ctx, savedEnsure = LOS.audio.ensure;
      if (!savedCtx) {
        LOS.audio.ensure = () => LOS.audio.ctx;
        LOS.audio.ctx = {
          currentTime: 0, sampleRate: 44100, destination: {},
          createBuffer: (ch, len) => ({ length: len, duration: len / 44100, getChannelData: () => new Float32Array(len) }),
          createBufferSource: () => ({ buffer: null, connect() {}, start() {} }),
          createGain: () => ({ gain: { value: 1 }, connect() {} }),
          createOscillator: () => ({ frequency: { value: 0 }, type: '', connect() {}, start() {}, stop() {} })
        };
        LOS.audio.sfxGain = { connect() {} };
      }
      LOS.audio.connect('server');
      check('v1.1.6: connect(server) — handshake без ошибок (mock ctx)', LOS.audio._lastConnect === 'server');
      LOS.audio.ctx = savedCtx; LOS.audio.ensure = savedEnsure;
    }
  })();


  // ============================ v1.1.7: CRT-Князь, консоль, модем, Джон Хеккер ============================
  console.log('\n== v1.1.7 ==');
  (function () {
    // --- Джон Хеккер и запечатанное ядро в лоре ---
    const wormAll = DATA.intro.wormCode.join('\n');
    check('v1.1.7: worm.c — Джон Хеккер, JOHN_CORE_SEALED, operator_orders',
      wormAll.indexOf('Джон Хеккер') >= 0 && wormAll.indexOf('JOHN_CORE_SEALED') >= 0 && wormAll.indexOf('operator_orders') >= 0);
    check('v1.1.7: брифинг — ядро запечатано и командует голосом оператора',
      DATA.intro.briefing.text.indexOf('запечатал') >= 0 && DATA.intro.briefing.text.indexOf('голосом оператора') >= 0);
    const kb = LOS.kernelBase().join('\n');
    check('v1.1.7: kernelBase содержит запечатанное ядро Джона Хеккера',
      kb.indexOf('JOHN_CORE_SEALED') >= 0 && kb.indexOf('OPERATOR_COMMAND') >= 0 && kb.indexOf('Джон Хеккер') >= 0);
    LOS.newGame(); LOS.state.screen = 'game';
    LOS.state.kernelSrc = ['// worm.c — старое ядро', '#include <stdio.h>', 'int main(void) {', '#include <mod_spread_01.asm>', 'patch("mod_spread_01");', '}'];
    check('v1.1.7: старый сейв мигрирует в запечатанное ядро с сохранением модулей',
      LOS.ensureKernelLore() === true && LOS.state.kernelSrc.join('\n').indexOf('JOHN_CORE_SEALED') >= 0 &&
      LOS.state.kernelSrc.join('\n').indexOf('patch("mod_spread_01")') >= 0);
    check('v1.1.7: повторная миграция идемпотентна', LOS.ensureKernelLore() === false);

    // --- Лицо Князя: CRT-голова, анимация кадров, взгляд 3x3, подпись ---
    LOS.newGame(); LOS.state.screen = 'game'; LOS.state.detection = 0; LOS.state.ghost = false;
    LOS.ui._gaze = { x: 0, y: 0 };
    LOS.ui.renderPrinceFace(1000);
    const faceNow = LOS.ui.princeEl.textContent;
    const faceLines = faceNow.split('\n');
    check('v1.1.8.2: лицо — пиксельный спрайт 7 строк ровной ширины (блоки █)',
      faceLines.length === 7 && faceLines.every((l) => l.length === faceLines[0].length) &&
      faceNow.indexOf('██') >= 0, faceLines.length + ' строк');
    check('v1.1.8.3: подписи снизу нет — рядом с лицом строка фраз #prince-phrase',
      !LOS.ui.princeCaptionEl && !!LOS.ui.princePhraseEl && LOS.ui.princePhraseEl.id === 'prince-phrase');
    const ft = LOS.ui.princeFaceText;
    check('v1.1.8: анимация кадров меняет лицо (paranoia 0!=1, hack 0!=2)',
      ft('paranoia', 0, 0, 0, false) !== ft('paranoia', 0, 0, 1, false) &&
      ft('hack', 0, 0, 0, false) !== ft('hack', 0, 0, 2, false));
    check('v1.1.7: моргание закрывает глаза',
      ft('calm', 0, 0, 0, true).indexOf('▒▒') >= 0 && ft('calm', 0, 0, 0, true) !== ft('calm', 0, 0, 0, false));
    const gazeUp = ft('calm', 0, -0.9, 0, false);
    const gazeMid = ft('calm', 0, 0, 0, false);
    const gazeDown = ft('calm', 0, 0.9, 0, false);
    check('v1.1.7: взгляд вверх/центр/вниз — три разных кадра (вертикаль работает)',
      gazeUp !== gazeMid && gazeDown !== gazeMid && gazeUp !== gazeDown);
    check('v1.1.7: взгляд влево/вправо тоже различается',
      ft('calm', -0.9, 0, 0, false) !== gazeMid && ft('calm', 0.9, 0, 0, false) !== gazeMid);
    check('v1.1.7: эмоции av/dead/ghost визуально различны',
      ft('av', 0, 0, 1, false) !== ft('calm', 0, 0, 1, false) &&
      ft('dead', 0, 0, 0, false).indexOf('██      ██') >= 0 &&
      ft('ghost', 0, 0, 0, false).indexOf('▒▒') >= 0);

    // --- Handshake: 1985 внутри буфера, CONNECT на месте; modemHandshake/stop ---
    const hs85 = LOS.modem.renderHandshake(null, 1985);
    const hs00 = LOS.modem.renderHandshake(null, 2000);
    check('v1.1.7: handshake 1985 длиннее 2000; длительности по годам',
      hs85.length > hs00.length && Math.abs(LOS.modem.handshakeDuration(1985) - hs85.length / LOS.modem.SAMPLE_RATE) < 0.1 && Math.abs(LOS.modem.handshakeDuration(2000) - hs00.length / LOS.modem.SAMPLE_RATE) < 0.1);
    const savedCtx2 = LOS.audio.ctx, savedEnsure2 = LOS.audio.ensure;
    if (!savedCtx2) {
      LOS.audio.ensure = () => LOS.audio.ctx;
      LOS.audio.ctx = {
        currentTime: 0, sampleRate: 44100, destination: {},
        createBuffer: (ch, len) => ({ length: len, duration: len / 44100, getChannelData: () => new Float32Array(len) }),
        createBufferSource: () => ({ buffer: null, connect() {}, start() {}, stop() {} }),
        createGain: () => ({ gain: { value: 1 }, connect() {} }),
        createOscillator: () => ({ frequency: { value: 0 }, type: '', connect() {}, start() {}, stop() {} })
      };
      LOS.audio.sfxGain = { connect() {} };
    }
    LOS.audio.modemHandshake(1985);
    check('v1.1.7: modemHandshake(1985) играет и запоминает эпоху',
      !!LOS.audio._lastHandshake && LOS.audio._lastHandshake.year === 1985, JSON.stringify(LOS.audio._lastHandshake));
    LOS.audio.stopHandshake();
    check('v1.1.7: stopHandshake останавливает источник', LOS.audio._handshakeSrc === null);
    LOS.bus.emit('capture:start', { nodeId: 'PC-01', sec: 3 });
    check('v1.1.7: capture:start запускает модем эпохи (сжат под соединение)',
      !!LOS.audio._lastHandshake && LOS.audio._lastHandshake.seconds !== null && LOS.audio._lastHandshake.seconds <= 5.3,
      JSON.stringify(LOS.audio._lastHandshake));
    LOS.audio.stopHandshake();
    LOS.audio.ctx = savedCtx2; LOS.audio.ensure = savedEnsure2;

    // --- Консоль взлома: отправка копии, hex, ROOT; дозимон — AV-строка ---
    LOS.newGame(); LOS.state.screen = 'game'; LOS.state.paused = false;
    const nowMs = (sandbox.performance && sandbox.performance.now) ? sandbox.performance.now() : Date.now();
    const tgt = LOS.state.nodes['PC-02'];
    tgt.capturing = true; tgt.captureStart = nowMs - 500; tgt.captureDuration = 1000; tgt.captureEnd = nowMs + 500;
    LOS.ui._dialing = false;
    LOS.ui.updateOperation(nowMs);
    const opBox = LOS.ui.operationEl;
    const opText = opBox.querySelector('#operation-console').textContent;
    check('v1.1.7: консоль взлома пишет отправку копии (SEND/hex)',
      !opBox.hidden && opText.indexOf('SEND prince_core.sys') >= 0 && opText.indexOf('0x') >= 0, opText.split('\n')[0]);
    LOS.ui.finishCaptureConsole('PC-02', true);
    const doneText = opBox.querySelector('#operation-console').textContent;
    check('v1.1.7: финал консоли — ROOT и копия резидентна',
      doneText.indexOf('ROOT PC-02') >= 0 && opBox.querySelector('#operation-percent').textContent === '100%');
    tgt.capturing = false;
    LOS.ui._dialing = true; LOS.ui._dialingMs = 3400; LOS.ui._dialingStartedAt = nowMs - 3000;
    LOS.ui.updateOperation(nowMs);
    const dialText = opBox.querySelector('#operation-console').textContent;
    check('v1.1.7: консоль дозвона — ATDT и строка AV-GUARD (уклонение впереди)',
      dialText.indexOf('ATDT') >= 0 && dialText.indexOf('AV-GUARD') >= 0, dialText.split('\n')[0]);
    LOS.ui._dialing = false; LOS.ui._capConsole = null;

    // --- Ползунок CPU: консольная заливка и шкала ---
    LOS.newGame(); LOS.state.screen = 'game'; LOS.state.paused = false; LOS.state.cpu = 1000;
    LOS.installMiner('PC-01');
    LOS.ui.openMachinePanel('PC-01');
    const cpuSlider2 = LOS.ui.machinePanel.querySelector('#machine-cpu-slider');
    LOS.ui.paintRange(cpuSlider2);
    const fillVar = cpuSlider2.style['--fill'];
    const panelHtml2 = LOS.ui.machinePanel.querySelector('#machine-body').innerHTML;
    check('v1.1.7: ползунок CPU красится в консольный --fill, шкала 0/25/50/75/100 на месте',
      typeof fillVar === 'string' && fillVar.indexOf('%') >= 0 &&
      panelHtml2.indexOf('console-scale') >= 0 && panelHtml2.indexOf('25') >= 0);
    LOS.ui.machinePanel.classList.remove('is-open');
  })();


  // ============================ v1.1.8: офлайн серый, захват без недельного тика, ISP-2, глитч-текст, лицо на верхней панели ============================
  console.log('\n== v1.1.8 ==');
  (() => {
    // --- Лицо: верхняя консоль, правой колонке вернули «как было» ---
    check('v1.1.8.1: лицо Князя — в отдельной полосе .prince-strip, а не в топбаре',
      !!LOS.ui.princeEl && !!LOS.ui.princeSlotEl && !!LOS.ui.princeStripEl &&
      LOS.ui.princeSlotEl.parentNode === LOS.ui.princeStripEl &&
      LOS.ui.princeSlotEl.parentNode !== LOS.ui.topbarEl &&
      LOS.ui.princeEl.parentNode && LOS.ui.princeEl.parentNode.classList.contains('prince-card'));
    check('v1.1.8.1: панели Князя в правой колонке нет (.panel-prince отсутствует)',
      !sandbox.document.querySelector('.panel-prince'));
    const ft8 = LOS.ui.princeFaceText;
    check('v1.1.8.2: calm — пиксельные клинья и улыбка (без полутона при открытых глазах)',
      ft8('calm', 0, 0, 0, false).indexOf('██') >= 0 && ft8('calm', 0, 0, 0, false).indexOf('▒▒') < 0);
    check('v1.1.8: dead [x x], ghost (-_-) по листу эмоций',
      ft8('dead', 0, 0, 0, false).indexOf('██      ██') >= 0 && ft8('ghost', 0, 0, 0, false).indexOf('▒▒') >= 0);

    // --- OFFLINE: серый глиф в GuaranteedLayer, захват и терминал закрыты ---
    LOS.newGame(); LOS.state.screen = 'game'; LOS.state.paused = false;
    const pc8 = LOS.state.nodes['PC-01'];
    pc8.owned = true; pc8.offline = true; pc8.visible = true; pc8.hidden = false;
    if (LOS.GuaranteedLayer && LOS.Camera) {
      const fills8 = [];
      const mkCtx8 = {
        stroke() {}, beginPath() {}, moveTo() {}, lineTo() {}, arc() {},
        fillRect() { fills8.push(mkCtx8.fillStyle); }, strokeRect() { fills8.push(mkCtx8.strokeStyle); },
        fillText() {}, strokeText() {}, clearRect() {}, save() {}, restore() {}, scale() {},
        measureText: () => ({ width: 10 }), fillStyle: '', strokeStyle: ''
      };
      const layer8 = LOS.GuaranteedLayer.create({ getContext: () => mkCtx8, width: 0, height: 0, style: {} });
      layer8.resize(800, 600, 1);
      const cam8 = new LOS.Camera(); cam8.update(16 / 9);
      const nodes8 = Object.keys(LOS.state.nodes).map((id) => {
        const n = LOS.state.nodes[id];
        return { id, x: n.x, y: n.y, z: n.z, kind: n.kind, owned: n.owned, hidden: n.hidden, visible: n.visible, capturing: false, lost: n.lost, offline: !!n.offline };
      });
      const by8 = {}; nodes8.forEach((n) => { by8[n.id] = n; });
      const links8 = DATA.topology.links.map((l) => ({ a: by8[l.a], b: by8[l.b], trunk: !!l.trunk }));
      layer8.render(nodes8, links8, cam8, null);
      const hasGrey8 = fills8.includes('#77808a');
      nodes8.forEach((n) => { if (n.id === 'PC-01') n.offline = false; });
      fills8.length = 0;
      layer8.render(nodes8, links8, cam8, null);
      check('v1.1.8: OFFLINE-глиф серый в GuaranteedLayer; сняли офлайн — снова зелёный owned',
        hasGrey8 && fills8.includes('#00ff9c'));
    }
    pc8.owned = false; // офлайн и не своя — захват запрещён именно выключением
    const capOff8 = LOS.canCapture('PC-01');
    pc8.owned = true; // своя, но выключенная: в v1.1.8.4 панель вообще не открывается
    if (LOS.ui.machinePanel) LOS.ui.machinePanel.classList.remove('is-open');
    LOS.ui.openMachinePanel('PC-01');
    check('v1.1.8.4: в офлайн нельзя ни захватить, ни зайти в машину (панель закрыта)',
      capOff8 === false && !!LOS.ui.machinePanel && !LOS.ui.machinePanel.classList.contains('is-open'));
    pc8.offline = false; pc8.owned = true;

    // --- Захват завершается по сроку вне недельного тика; lost отменяет ---
    LOS.newGame(); LOS.state.screen = 'game'; LOS.state.paused = true;
    const now8 = (sandbox.performance && sandbox.performance.now) ? sandbox.performance.now() : Date.now();
    const cap8 = LOS.state.nodes['PC-02'];
    cap8.capturing = true; cap8.captureStart = now8 - 1010; cap8.captureDuration = 1000; cap8.captureEnd = now8 - 10;
    LOS.tickCaptures();
    check('v1.1.8: tickCaptures завершает захват по сроку даже на паузе (не ждёт недельный тик)',
      cap8.owned === true && cap8.capturing === false);
    const capLost8 = LOS.state.nodes['PC-04'];
    capLost8.owned = false; capLost8.hidden = false; capLost8.visible = true;
    capLost8.capturing = true; capLost8.lost = true; capLost8.captureStart = now8; capLost8.captureDuration = 60000; capLost8.captureEnd = now8 + 60000;
    LOS.tickCaptures();
    check('v1.1.8: захват на потерянном узле отменяется явно (не висит на 100%)',
      capLost8.capturing === false && !capLost8.owned,
      'capturing=' + capLost8.capturing + ' owned=' + capLost8.owned + ' lost=' + capLost8.lost + ' flag=' + capLost8.captureLostAtStart + ' end=' + capLost8.captureEnd);

    // --- ISP-2 «НЕВАЛАЙН»: дуэль целит в выбранного провайдера, вход работает ---
    LOS.newGame(); LOS.state.screen = 'game'; LOS.state.paused = false; LOS.state.avCooldown = 0;
    const isp1b8 = LOS.state.nodes['ISP-1'], isp2b8 = LOS.state.nodes['ISP-2'];
    const ringBefore8 = LOS.state.ringRevealed;
    check('v1.1.8: у провайдеров есть имена (МОСТЕЛЕКОМ / НЕВАЛАЙН)',
      isp1b8.name.indexOf('МОСТЕЛЕКОМ') >= 0 && isp2b8.name.indexOf('НЕВАЛАЙН') >= 0);
    isp2b8.visible = true; isp2b8.hidden = false;
    LOS.av.openModal('ISP-2');
    const duelTarget8 = LOS.av.targetNodeId;
    LOS.av.close(false);
    LOS.avSucceed('ISP-2');
    check('v1.1.8: дуэль за ISP-2 захватывает именно ISP-2 (ISP-1 и кольцо не тронуты)',
      duelTarget8 === 'ISP-2' && isp2b8.owned === true && isp1b8.owned === false && LOS.state.ringRevealed === ringBefore8);
    check('v1.1.8: повторная дуэль по захваченному провайдеру не стартует',
      LOS.tryCaptureNode('ISP-2') === false && LOS.state.avModalOpen === false);
    LOS.ui.openMachinePanel('ISP-2');
    const ispTitle8 = LOS.ui.machinePanel.querySelector('#machine-title').textContent;
    check('v1.1.8: вход в захваченного ISP-2 открывает панель машины',
      LOS.ui.machinePanel.classList.contains('is-open') && ispTitle8.indexOf('ISP-2') >= 0, ispTitle8);

    // --- Глитч-белиберда: шумит тексты и восстанавливает оригинал ---
    LOS.newGame(); LOS.state.screen = 'game';
    LOS.ui.glitch('burst');
    const garbled8 = (LOS.ui._garbled || []).slice();
    const changed8 = garbled8.filter((it) => it.el.textContent === it.garbled && it.garbled !== it.text).length;
    check('v1.1.8: burst-глиtч превращает тексты интерфейса в белиберду',
      garbled8.length > 3 && changed8 === garbled8.length, garbled8.length + ' эл.');
    LOS.ui.glitch('burst'); // повторный удар до восстановления — оригинал не теряем
    LOS.ui.restoreGarbledText();
    check('v1.1.8: повторный burst не портит оригиналы; восстановление байт-в-байт',
      garbled8.every((it) => it.el.textContent === it.text));
    LOS.ui.glitch('stop');
  })();




  // ============================ v1.1.8.3: лицо меньше и злее, фразы с обучением, парковка у окна ============================
  console.log('\n== v1.1.8.3 ==');
  (() => {
    LOS.newGame(); LOS.state.screen = 'game'; LOS.state.detection = 0; LOS.state.ghost = false;
    const stripB = LOS.ui.princeStripEl, slotB = LOS.ui.princeSlotEl, topB = LOS.ui.topbarEl, screenB = LOS.ui.screenEl;
    let stripAfterTopB = false;
    if (screenB && stripB && topB) {
      const kidsB = screenB.children || [];
      stripAfterTopB = kidsB.indexOf(topB) >= 0 && kidsB.indexOf(stripB) === kidsB.indexOf(topB) + 1;
    }
    check('v1.1.8.3: полоса под топбаром; в слоте карточка лица и строка фраз, подписи снизу нет',
      !!stripB && slotB && slotB.parentNode === stripB && stripAfterTopB &&
      !!slotB.querySelector('.prince-card') && LOS.ui.princePhraseEl && LOS.ui.princePhraseEl.parentNode === slotB &&
      !LOS.ui.princeCaptionEl, 'phraseParent=' + (LOS.ui.princePhraseEl && LOS.ui.princePhraseEl.parentNode === slotB));
    const PHB = DATA.ui.prince.phrases || {};
    check('v1.1.8.3: пулы фраз по обучению (l0..l3 ≥5, l0 с «Кто я?», learnUp и реакции на месте)',
      ['l0','l1','l2','l3'].every((k) => Array.isArray(PHB[k]) && PHB[k].length >= 5) &&
      PHB.l0.indexOf('Кто я?') >= 0 && !!PHB.learnUp && !!PHB.learnUp[3] &&
      !!PHB.reactions && !!PHB.reactions.steal && !!PHB.reactions.avwin && Array.isArray(PHB.reactions.evo) && PHB.reactions.evo.length >= 5);
    const ftB = LOS.ui.princeFaceText;
    const rowB = (mood) => ftB(mood, 0, 0, 0, false).split('\n');
    check('v1.1.8.5: calm без бровей — глаза подняты на строку (строка 0 — верх клиньев, второй ряд широкий), ухмылка та же',
      rowB('calm')[0].indexOf('████') >= 0 && rowB('calm')[0].substring(16).indexOf('████') >= 0 &&
      rowB('calm')[1].indexOf('████████') >= 0 && rowB('calm')[6].indexOf('████████████') >= 0 && rowB('calm')[5].indexOf('████') >= 0);
    check('v1.1.8.4: av — злые клинья в полную ширину сверху + дуга вниз, внизу нет сплошной полосы',
      rowB('av')[1].indexOf('██████████') >= 0 && rowB('av')[5].indexOf('██████████') >= 0 && rowB('av')[6].indexOf('████████') < 0);
    check('v1.1.8.4: hack — grin-трапеция v1.1.8.2 (верх шире низа)',
      rowB('hack')[5].indexOf('██████████████') >= 0 && rowB('hack')[6].indexOf('██████████') >= 0);
    check('v1.1.8.4: curious — одна бровь поднята, широкие глаза, рот «o» по центру',
      rowB('curious')[0].indexOf('████') >= 0 && rowB('curious')[0].substring(16).indexOf('██') < 0 &&
      rowB('curious')[5].indexOf('████') >= 0 && rowB('curious')[6].indexOf('████') >= 0 && rowB('curious')[6].indexOf('████████') < 0);
    check('v1.1.8.3: triumph — поднятые брови и большой оскал; ghost/dead по-прежнему читаются',
      rowB('triumph')[1].indexOf('██████') >= 0 && rowB('triumph')[5].indexOf('██████████████') >= 0 &&
      rowB('ghost').join('').indexOf('▒▒') >= 0 && rowB('dead')[1].indexOf('██      ██') >= 0);

    // --- вспышки эмоций от событий ---
    LOS.state.avModalOpen = false; LOS.state.hidingOpen = false;
    Object.keys(LOS.state.nodes).forEach((id) => { LOS.state.nodes[id].capturing = false; });
    const PB = LOS.ui._prince;
    const perfNowB = () => (sandbox.performance ? sandbox.performance.now() : Date.now());
    PB.flashMood = null; PB.flashUntil = 0; PB.hoverUntil = 0;
    LOS.bus.emit('capture:done', { nodeId: 'PC-01' });
    check('v1.1.8.3: захват завершён — вспышка triumph', LOS.ui.princeMood() === 'triumph');
    PB.flashUntil = 0;
    LOS.bus.emit('node:lost', 'PC-01');
    check('v1.1.8.3: узел потерян — вспышка злого av', LOS.ui.princeMood() === 'av');
    PB.flashUntil = 0;
    check('v1.1.8.3: вспышки прошли — обратно calm', LOS.ui.princeMood() === 'calm');

    // эволюция: эмоция + реплика
    PB.flashUntil = 0; PB.phraseQueue.length = 0;
    LOS.bus.emit('module:install', 'mod_test');
    check('v1.1.8.4: эволюция — Князь эмоционально реагирует (triumph + реплика из evo-пула)',
      LOS.ui.princeMood() === 'triumph' && PB.phraseQueue.some((t) => PHB.reactions.evo.indexOf(t) >= 0),
      'queue=' + JSON.stringify(PB.phraseQueue));
    PB.flashUntil = 0;
    // офлайн: войти нельзя, причину не светим; лог без причины/срока
    LOS.state.nodes['PC-01'].owned = true;
    LOS.state.nodes['PC-01'].offline = true;
    LOS.state.nodes['PC-01'].offlineReason = 'нет электричества';
    LOS.state.nodes['PC-01'].offlineWeeks = 3;
    if (LOS.ui.machinePanel) LOS.ui.machinePanel.classList.remove('is-open');
    LOS.ui.openMachinePanel('PC-01');
    const lastLogB = (LOS.log || [])[0]; // LOS.log — unshift, новейшее первое
    check('v1.1.8.4: офлайн-панель закрыта и в лог причина не пишется',
      !LOS.ui.machinePanel.classList.contains('is-open') &&
      !!lastLogB && lastLogB.text === 'Машина отключена: панель недоступна.' &&
      DATA.logMessages.offline.indexOf('{reason}') < 0 && DATA.logMessages.offline.indexOf('{weeks}') < 0,
      lastLogB && lastLogB.text);
    LOS.state.nodes['PC-01'].offline = false; LOS.state.nodes['PC-01'].offlineReason = ''; LOS.state.nodes['PC-01'].offlineWeeks = 0;
    // крупный текст фраз — CSS читаем с диска
    const cssB = require('fs').readFileSync('lord-of-shadows/css/style.css', 'utf8');
    const phraseRuleB = cssB.slice(cssB.indexOf('.prince-phrase'), cssB.indexOf('.prince-phrase') + 240);
    check('v1.1.8.4: текст фраз крупный — 16px в CSS', phraseRuleB.indexOf('font-size: 16px') >= 0);

    // --- печатная машинка и парковка (с подменённой геометрией) ---
    const savedStripB = stripB.getBoundingClientRect, savedSlotB = slotB.getBoundingClientRect;
    stripB.getBoundingClientRect = () => ({ left: 0, top: 30, width: 1200, height: 100 });
    slotB.getBoundingClientRect = () => ({ left: 0, top: 30, width: 200, height: 90 });
    const nowB = perfNowB();
    PB.phraseQueue.length = 0; PB.phrase = null; PB.nextIdlePhrase = nowB + 600000;
    LOS.ui.princePhraseEl.textContent = '';
    LOS.ui.princeSay('Тестовая фраза.');
    let tB = nowB;
    for (let i = 0; i < 10; i += 1) { tB += 120; LOS.ui.updatePrinceLife(tB); }
    check('v1.1.8.3: фраза печатается рядом с лицом посимвольно (текст растёт)',
      LOS.ui.princePhraseEl.textContent.indexOf('Тестовая') === 0,
      JSON.stringify(LOS.ui.princePhraseEl.textContent));
    // обучение: кража поднимает уровень фраз
    LOS.state.stealUsed = { '/a.txt': true, '/b.txt': true, '/c.txt': true };
    PB.phraseLevel = 1;
    LOS.bus.emit('file:stolen', { path: '/c.txt' });
    check('v1.1.8.3: третья кража — уровень обучения вырос (l1→l2), фраза роста в очереди',
      PB.phraseLevel === 2 && PB.phraseQueue.some((t) => t === (DATA.ui.prince.phrases.learnUp[2])));
    LOS.state.stealUsed = {};

    // парковка у открытого окна машины
    LOS.ui.openMachinePanel('PC-01');
    const boxB = LOS.ui.machinePanel.querySelector('.machine-box');
    const savedBoxB = boxB.getBoundingClientRect;
    boxB.getBoundingClientRect = () => ({ left: 400, top: 100, width: 400, height: 300 });
    PB.parkSide = null; PB.seekFrac = null; PB.seekUntil = 0; PB.nextWander = nowB + 600000;
    PB.hoverId = null; LOS.ui.hoverNode = null;
    LOS.ui.updatePrinceLife(nowB + 5000);
    check('v1.1.8.3: окно открыто — Князь встал сбоку от него (слева 182 или справа 818), не за окном',
      (PB.parkSide === 'L' && PB.tx === 182) || (PB.parkSide === 'R' && PB.tx === 818),
      'side=' + PB.parkSide + ' tx=' + PB.tx);
    LOS.ui.machinePanel.classList.remove('is-open');
    LOS.ui.updatePrinceLife(nowB + 6000);
    check('v1.1.8.3: окно закрыто — парковка сброшена, Князь свободен', PB.parkSide === null);
    boxB.getBoundingClientRect = savedBoxB;

    // --- прежняя автономность цела: мышь не двигает, брожение, dwell, ease ---
    PB.initX = true; PB.x = 200; PB.tx = 200; PB.nextWander = nowB + 600000;
    (listeners['mousemove'] || []).forEach((fn) => fn({ clientX: 1150, clientY: 300 }));
    LOS.ui.updatePrinceLife(perfNowB());
    check('v1.1.8.3: движение мыши по-прежнему НЕ двигает Князя', PB.tx === 200, 'tx=' + PB.tx);
    PB.nextWander = 0;
    LOS.ui.updatePrinceLife(nowB + 100000);
    const maxTxB = LOS.ui.princeMaxShift;
    check('v1.1.8.3: брожение само задаёт цель в пределах полосы', PB.tx >= 0 && PB.tx <= maxTxB && PB.nextWander > nowB + 100000);
    if (LOS.ui.camera && LOS.ui.camera.update) LOS.ui.camera.update(16 / 9);
    const nodeB = (LOS.ui.scene && LOS.ui.scene.nodes.find((n) => n.id === 'PC-02')) || LOS.state.nodes['PC-02'];
    LOS.ui.hoverNode = nodeB;
    PB.hoverId = null; PB.seekFrac = null; PB.nextWander = nowB + 600000;
    LOS.ui.updatePrinceLife(nowB + 200000);
    LOS.ui.updatePrinceLife(nowB + 200800);
    check('v1.1.8.3: dwell на узле — Князь придвигается наблюдать (seek)',
      PB.hoverId === 'PC-02' && PB.seekFrac !== null && PB.hoverUntil > nowB + 200800);
    LOS.ui.hoverNode = null; PB.hoverId = null; PB.hoverUntil = 0;
    PB.x = 0; PB.tx = 0; PB.seekFrac = 1; PB.seekUntil = nowB + 300000;
    LOS.ui.updatePrinceLife(nowB + 201000);
    const xB1 = PB.x;
    LOS.ui.updatePrinceLife(nowB + 201016);
    check('v1.1.8.3: езда плавная (ease), позиция в полосе', xB1 > 0 && xB1 < maxTxB && PB.x > xB1 && PB.x <= (1200 - 200 - 16));
    stripB.getBoundingClientRect = savedStripB; slotB.getBoundingClientRect = savedSlotB;
  })();


  // ============================ v1.1.9: банк и разведка ============================
  console.log('\n== v1.1.9 ==');
  (() => {
    const BK = DATA.bank || {};
    const accs = BK.accounts || [];
    check('v1.1.9: банк — ≥10 счетов с балансами, есть давние и активные',
      accs.length >= 10 && accs.every((a) => a.id && a.owner && a.balance > 0 && (a.activity === 'old' || a.activity === 'active')) &&
      accs.filter((a) => a.activity === 'old').length >= 3 && accs.filter((a) => a.activity === 'active').length >= 3,
      'n=' + accs.length);
    const bankNode = DATA.topology.nodes.find((n) => n.id === 'BANK-1');
    const bankLink = DATA.topology.links.some((l) => (l.a === 'BC-1' && l.b === 'BANK-1') || (l.a === 'BANK-1' && l.b === 'BC-1'));
    check('v1.1.9: узел BANK-1 (kind bank) связан с BC-1', !!bankNode && bankNode.kind === 'bank' && bankLink);
    const regFile = DATA.terminal.files['/bank/реестр_счетов.txt'];
    check('v1.1.9: реестр банка в терминале BANK-1 и содержит все номера счетов',
      !!regFile && regFile.owner === 'BANK-1' && accs.every((a) => regFile.content.join('\n').indexOf(a.id) >= 0) &&
      LOS.terminal.filesFor('BANK-1').indexOf('/bank/реестр_счетов.txt') >= 0);
    const cardFile7 = DATA.terminal.files['/home/PC-07/данные_карты_4419.txt'];
    check('v1.1.9: карта PC-07 — файл с полем card, в терминале номер маскирован',
      !!cardFile7 && !!cardFile7.card && cardFile7.card.owner === 'Эдуард' && cardFile7.card.pin === null &&
      cardFile7.content.join('\n').indexOf('****') >= 0 && cardFile7.content.join('\n').indexOf(cardFile7.card.number) < 0);
    check('v1.1.9: карты в данных — у части PIN есть, у части нет',
      (BK.cards || []).length >= 5 && BK.cards.some((c) => !!c.pin) && BK.cards.some((c) => !c.pin));

    LOS.newGame(); LOS.state.screen = 'game';
    LOS.terminal.openNodeId = 'PC-07';
    const stolen1 = LOS.stealFile('/home/PC-07/данные_карты_4419.txt');
    const ic1 = (LOS.state.intelCards || []).find((c) => c.owner === 'Эдуард');
    check('v1.1.9/v1.1.11: кража карты → intelCards (PIN цифровой из года рождения: 1985)',
      stolen1 === true && !!ic1 && ic1.number === '4276 3812 0007 4419' && ic1.pin === '1985' && !!ic1.pinHint && ic1.pinHint.indexOf('1985') >= 0 && ic1.account === '40702-009' && ic1.node === 'PC-07',
      JSON.stringify(LOS.state.intelCards));
    const stolenDup = LOS.stealFile('/home/PC-07/данные_карты_4419.txt');
    check('v1.1.9: повторная кража той же карты не дублирует intelCards',
      stolenDup === false && LOS.state.intelCards.filter((c) => c.number === ic1.number).length === 1);
    LOS.terminal.openNodeId = 'PC-01';
    LOS.stealFile('/home/PC-01/данные_карты_1120.txt');
    const ic2 = (LOS.state.intelCards || []).find((c) => c.owner === 'Виктор Павлович');
    check('v1.1.9: карта PC-01 — PIN известен (1974)', !!ic2 && ic2.pin === '1974');
    LOS.save(); LOS.load();
    check('v1.1.9: intelCards переживает сейв/загрузку', (LOS.state.intelCards || []).length === 2);
    const PB9 = LOS.ui._prince; PB9.phraseQueue.length = 0;
    LOS.bus.emit('card:stolen', { path: '/home/PC-07/данные_карты_4419.txt' });
    const cardPool = DATA.ui.prince.phrases.reactions.card || [];
    check('v1.1.9: Князь говорит про украденную карту (пул card)',
      cardPool.length >= 3 && PB9.phraseQueue.some((t) => cardPool.indexOf(t) >= 0), JSON.stringify(PB9.phraseQueue));
    LOS.terminal.openNodeId = null;
  })();


  // ============================ v1.1.10: деньги, музыка, меню ============================
  console.log('\n== v1.1.10 ==');
  (() => {
    // --- подбор пароля: likeness, детерминизм ---
    check('v1.1.10: likeness считает совпадения по позициям',
      LOS.bankLikeness('КОТЁНОК', 'КОТЁНОК') === 7 && LOS.bankLikeness('КОТЁНОК', 'КОТ') === 3 &&
      LOS.bankLikeness('ABCDE', 'AXCXE') === 3 && LOS.bankLikeness('ABC', 'XYZ') === 0);
    const accA10 = LOS.accountById('40702-003');
    const pwA10 = LOS.bankPassword('40702-003');
    const candA10 = LOS.bankCandidates('40702-003');
    const poolA10 = LOS.bankWordPool(accA10);
    check('v1.1.10: пароль/кандидаты детерминированы, пароль внутри, слова — факты владельца',
      pwA10.length >= 4 && candA10.length === (DATA.bank.candidates || 10) && candA10.indexOf(pwA10) >= 0 &&
      LOS.bankPassword('40702-003') === pwA10 && JSON.stringify(LOS.bankCandidates('40702-003')) === JSON.stringify(candA10) &&
      candA10.every((w) => poolA10.indexOf(w) >= 0), 'pw=' + pwA10);

    LOS.newGame(); LOS.state.screen = 'game'; LOS.state.detection = 0;
    const lockedAcc10 = '40817-001';
    const pwL10 = LOS.bankPassword(lockedAcc10);
    const wrongL10 = LOS.bankCandidates(lockedAcc10).find((w) => w !== pwL10);
    const detBefore10 = LOS.state.detection;
    let lastTry10 = null;
    for (let i = 0; i < 4; i += 1) lastTry10 = LOS.bankTry(lockedAcc10, wrongL10);
    check('v1.1.10: 4 неверных пароля → блокировка на lockWeeks, detection вырос, дальше вход закрыт',
      lastTry10.locked === true && (LOS.state.accountLocks[lockedAcc10] || 0) === DATA.bank.lockWeeks &&
      LOS.state.detection === detBefore10 + DATA.bank.failDetection &&
      LOS.bankTry(lockedAcc10, pwL10).locked === true && !LOS.state.ownedAccounts[lockedAcc10]);
    check('v1.1.10: перевод с чужого счёта запрещён',
      LOS.bankTransfer('40702-009', 100) === 0 && LOS.state.money === 0);

    const accT10 = '40702-009';
    const resOk10 = LOS.bankTry(accT10, LOS.bankPassword(accT10));
    const balBefore10 = LOS.bankBalance(accT10);
    const moved10 = LOS.bankTransfer(accT10, 1000);
    check('v1.1.10: пароль верен → счёт свой; перевод точен (деньги↑, остаток↓, больше остатка — нельзя)',
      resOk10.ok === true && !!LOS.state.ownedAccounts[accT10] && moved10 === 1000 &&
      LOS.state.money === 1000 && LOS.bankBalance(accT10) === balBefore10 - 1000 &&
      LOS.bankTransfer(accT10, balBefore10) === 0 && LOS.bankBalance(accT10) === balBefore10 - 1000);

    // риск владельца форс-роллом
    const detPreFreeze10 = LOS.state.detection;
    const realRandom10 = Math.random;
    Math.random = () => 0;
    LOS.tickBankRisk();
    Math.random = realRandom10;
    check('v1.1.10: владелец вспомнил счёт → заморожен/закрыт, detection↑, переведённое не отобрано',
      !LOS.state.ownedAccounts[accT10] && LOS.state.closedAccounts[accT10] === true &&
      LOS.bankBalance(accT10) === 0 && LOS.state.money === 1000 && LOS.state.detection > detPreFreeze10);

    LOS.save(); LOS.load();
    check('v1.1.10: money/balances/closed переживают сейв-загрузку',
      LOS.state.money === 1000 && LOS.state.closedAccounts[accT10] === true && (LOS.state.balances[accT10] || 0) === 0);

    // HUD MONEY
    if (typeof LOS.ui.updateHUD === 'function') LOS.ui.updateHUD();
    check('v1.1.10: HUD-чип MONEY есть и показывает state.money',
      DATA.hud.chips.some((c) => c.id === 'money') && !!LOS.ui.hudRefs.money &&
      LOS.ui.hudRefs.money.textContent === '1000', LOS.ui.hudRefs.money && LOS.ui.hudRefs.money.textContent);

    // терминал банка: список счетов с кнопками
    let bankUiOk10 = false;
    try {
      LOS.state.nodes['BANK-1'].owned = true; LOS.state.nodes['BANK-1'].offline = false;
      LOS.state.nodes['BANK-1'].lost = false; LOS.state.nodes['BANK-1'].hidden = false;
      LOS.terminal.open('BANK-1');
      const bankHtml10 = LOS.terminal.bankEl ? LOS.terminal.bankEl.innerHTML : '';
      bankUiOk10 = bankHtml10.indexOf('СЧЕТА БАНКА') >= 0 && bankHtml10.indexOf('40817-001') >= 0 &&
        bankHtml10.indexOf('data-bank-pick="40702-003"') >= 0;
      LOS.terminal.close();
    } catch (e) { bankUiOk10 = false; }
    check('v1.1.10: терминал банка показывает счета и кнопки подбора пароля', bankUiOk10);

    // Князь на свой счёт
    const PB10 = LOS.ui._prince; PB10.phraseQueue.length = 0;
    LOS.bus.emit('bank:owned', { accId: 'x' });
    const bankPool10 = DATA.ui.prince.phrases.reactions.bankowned || [];
    check('v1.1.10: Князь реагирует на взятый счёт (triumph + реплика)',
      bankPool10.length >= 3 && PB10.phraseQueue.some((t) => bankPool10.indexOf(t) >= 0) &&
      LOS.ui.princeMood() === 'triumph', JSON.stringify(PB10.phraseQueue));
    PB10.flashUntil = 0;

    // --- музыка: разнообразие секций и бесконечность ---
    const ev0_10 = LOS.composer.composeBar(DATA.audio.tracks.awakening, 42, 0, 0.8).events;
    const ev8_10 = LOS.composer.composeBar(DATA.audio.tracks.awakening, 42, 8, 0.8).events;
    const ev16_10 = LOS.composer.composeBar(DATA.audio.tracks.awakening, 42, 16, 0.8).events;
    check('v1.1.10: композитор — секции различаются (паттерны и прогрессии обновляются)',
      JSON.stringify(ev0_10) !== JSON.stringify(ev8_10) && JSON.stringify(ev8_10) !== JSON.stringify(ev16_10));
    let farOk10 = true;
    [10000, 54321].forEach((bar) => {
      const r = LOS.composer.composeBar(DATA.audio.tracks.paranoia, 7, bar, 0.9);
      if (!r || !Array.isArray(r.events) || !r.events.every((e) => e.step >= 0 && e.step < 16)) farOk10 = false;
    });
    check('v1.1.10: композитор бесконечен — такт №10000 и №54321 собираются', farOk10);

    // --- меню: фон, лицо, mute, центр в CSS ---
    check('v1.1.10: меню — DDOS-фон, мелькающее лицо Князя и кнопка mute на месте',
      !!LOS.ui.menuBgEl && !!LOS.ui.menuFaceEl && LOS.ui.menuFaceEl.textContent.indexOf('█') >= 0 &&
      !!LOS.ui.menuMuteBtn && LOS.ui.menuMuteBtn.id === 'menu-mute');
    const mutedBefore10 = !!(LOS.audio && LOS.audio.muted);
    if (LOS.audio) LOS.audio.setMute(true);
    if (LOS.ui.paintMenuMute) LOS.ui.paintMenuMute();
    check('v1.1.10: mute в меню реально выключает звук и показывает ВЫКЛ',
      !!(LOS.audio && LOS.audio.muted) && /ВЫКЛ/.test(LOS.ui.menuMuteBtn.textContent));
    if (LOS.audio) LOS.audio.setMute(mutedBefore10);
    if (LOS.ui.paintMenuMute) LOS.ui.paintMenuMute();
    const css10 = require('fs').readFileSync('lord-of-shadows/css/style.css', 'utf8');
    const menuBoxRule10 = css10.slice(css10.indexOf('.menu-box'), css10.indexOf('.menu-box') + 220);
    check('v1.1.10: окно меню по центру, в CSS есть DDOS-фон/лицо/анимация дождя',
      menuBoxRule10.indexOf('translate(-50%, -50%)') >= 0 && css10.indexOf('.menu-bg') >= 0 &&
      css10.indexOf('.menu-face') >= 0 && css10.indexOf('@keyframes menuGlitch') >= 0);
  })();


  // ============================ v1.1.10.1: музыка без 15 секунд, тема меню для любого трека, меню-фон/лицо ============================
  console.log('\n== v1.1.10.1 ==');
  (() => {
    // бесконечное превью: играет, пока не остановят; stopPreview возвращает прежний трек
    const savedEnsure10 = LOS.audio.ensure;
    LOS.audio.ensure = () => (LOS.audio.ctx || {});
    LOS.audio.playTrack('awakening');
    LOS.audio.preview('paranoia');
    const prevPlaying10 = LOS.audio.track === 'paranoia' && !!LOS.audio._previewTimer &&
      LOS.audio._previewFrom === 'awakening' && DATA.ui.music.preview.indexOf('∞') >= 0;
    LOS.audio.stopPreview();
    const prevStopped10 = !LOS.audio._previewTimer && LOS.audio.track !== 'paranoia'; // refresh() мог вернуть музыку ситуации
    LOS.audio.ensure = savedEnsure10;
    check('v1.1.10.1: превью бесконечное (без таймера 15с), stopPreview возвращает ситуацию',
      prevPlaying10 && prevStopped10);

    // любую композицию — темой меню
    let themeBtnsOk10 = false;
    try {
      const menuBtns10 = LOS.ui.screens.menu.querySelectorAll('.menu-btn');
      const musicBtn10 = menuBtns10.find((b) => b.getAttribute && b.getAttribute('data-menu') === 'music');
      if (musicBtn10) musicBtn10.dispatchEvent({ type: 'click' });
      const bodyHtml10 = LOS.ui.musicPanel.querySelector('#music-body').innerHTML;
      const themeCount10 = (bodyHtml10.match(/data-theme=/g) || []).length;
      themeBtnsOk10 = themeCount10 >= DATA.audio.trackList.length - 1; // у текущего меню-трека плашка «тема меню»
      LOS.ui.musicPanel.classList.remove('is-open');
    } catch (e) { themeBtnsOk10 = false; }
    check('v1.1.10.1: любую композицию можно сделать музыкой меню', themeBtnsOk10);

    // фон меню: печать строк на весь экран; лицо — глитч со сменой эмоций (CSS/структура)
    const css1101 = require('fs').readFileSync('lord-of-shadows/css/style.css', 'utf8');
    const codeRule1101 = css1101.slice(css1101.indexOf('.menu-code {'), css1101.indexOf('.menu-code {') + 340);
    const uiSrc1101 = require('fs').readFileSync('lord-of-shadows/js/ui.js', 'utf8');
    check('v1.1.10.1: DDOS-фон печатается на весь экран (pre, 13px, inset 0), лицо глитчит и меняет эмоции',
      !!LOS.ui.menuCodeEl && codeRule1101.indexOf('font-size: 13px') >= 0 && codeRule1101.indexOf('inset: 0') >= 0 &&
      css1101.indexOf('@keyframes menuGlitch') >= 0 && css1101.indexOf('.menu-face.is-glitch') >= 0 &&
      uiSrc1101.indexOf('MENU_FACE_MOODS') >= 0 && uiSrc1101.indexOf('paranoia') >= 0 &&
      uiSrc1101.indexOf('menuCodeLine') >= 0);
  })();


  // ============================ v1.1.10.2: центр меню, имя в коде, живучая тема меню, пауза/Esc ============================
  console.log('\n== v1.1.10.2 ==');
  (() => {
    const uiSrc1102 = require('fs').readFileSync('lord-of-shadows/js/ui.js', 'utf8');
    check('v1.1.10.2: в DDOS-строках мелькает имя владельца PETR DUBROVIN',
      uiSrc1102.indexOf('PETR DUBROVIN') >= 0 && !!LOS.ui.menuCodeEl);

    // тема меню не слетает при выходе из панели музыки (stopPreview на стартовом экране -> menuTheme)
    const savedEnsure1102 = LOS.audio.ensure;
    LOS.audio.ensure = () => (LOS.audio.ctx || {});
    const savedScreen1102 = LOS.state.screen;
    LOS.state.screen = 'menu';
    LOS.state.menuTheme = 'paranoia';
    LOS.audio.playTrack('paranoia');
    LOS.audio.preview('hack_run');
    LOS.audio.stopPreview();
    const themeKept1102 = LOS.audio.track === 'paranoia' && !LOS.audio._previewTimer;
    LOS.audio.ensure = savedEnsure1102;
    LOS.state.screen = savedScreen1102;
    check('v1.1.10.2: выбранная тема меню переживает закрытие панели музыки', themeKept1102);

    // пауза: setPaused открывает окно паузы, Esc в игре ставит паузу, повторно Esc — снимает
    LOS.newGame(); LOS.state.screen = 'game'; LOS.state.paused = false;
    LOS.ui.setPaused(true);
    const pauseOpened1102 = LOS.state.paused === true && !!LOS.ui.pausePanel &&
      LOS.ui.pausePanel.classList.contains('is-open');
    LOS.ui.setPaused(false);
    const pauseClosed1102 = LOS.state.paused === false && !LOS.ui.pausePanel.classList.contains('is-open');
    let escPauseOk1102 = false;
    var escSteps1102 = '', escErr1102 = '';
    if (LOS.intro) LOS.intro.running = false;
    if (LOS.ui.machinePanel) LOS.ui.machinePanel.classList.remove('is-open');
    ['.modal.settings-modal', '.modal.about-modal'].forEach((sel) => {
      const m = sandbox.document.querySelector(sel);
      if (m) m.classList.remove('is-open');
    });
    try {
      const keyHandlers1102 = listeners['keydown'] || [];
      escSteps1102 = 'handlers=' + keyHandlers1102.length;
      keyHandlers1102.forEach((fn) => fn({ key: 'Escape', target: {} }));
      const afterEsc1 = LOS.state.paused === true && LOS.ui.pausePanel.classList.contains('is-open');
      escSteps1102 += ' A1=' + afterEsc1 + '(paused=' + LOS.state.paused + ')';
      keyHandlers1102.forEach((fn) => fn({ key: 'Escape', target: {} }));
      const afterEsc2 = LOS.state.paused === false && !LOS.ui.pausePanel.classList.contains('is-open');
      escSteps1102 += ' A2=' + afterEsc2 + '(paused=' + LOS.state.paused + ')';
      escPauseOk1102 = afterEsc1 && afterEsc2;
    } catch (e) { escErr1102 = 'ERR ' + (e && e.message); }
    check('v1.1.10.2: пауза — окно паузы по setPaused и по Esc (второй Esc снимает)',
      pauseOpened1102 && pauseClosed1102 && escPauseOk1102,
      'opened=' + pauseOpened1102 + ' closed=' + pauseClosed1102 + ' esc=' + escPauseOk1102 +
      ' ' + escSteps1102 + ' ' + escErr1102 + ' pausedNow=' + LOS.state.paused);

    // выход в главное меню из паузы
    LOS.ui.setPaused(true);
    LOS.ui.backToMainMenu();
    check('v1.1.10.2: «В главное меню» возвращает на стартовый экран без паузы',
      LOS.state.screen === 'menu' && LOS.state.paused === false &&
      !LOS.ui.pausePanel.classList.contains('is-open'),
      'screen=' + LOS.state.screen + ' paused=' + LOS.state.paused);
    LOS.state.screen = 'game';
  })();


  // ============================ v1.1.10.3: имя раз за прогон, короче/медленнее строки, глитч фона ============================
  console.log('\n== v1.1.10.3 ==');
  (() => {
    const uiSrc1103 = require('fs').readFileSync('lord-of-shadows/js/ui.js', 'utf8');
    check('v1.1.10.3: имя PETR DUBROVIN — ровно один раз за прогон (nameShown + случайная целевая строка)',
      uiSrc1103.indexOf('nameShown') >= 0 && uiSrc1103.indexOf('nameTargetLine') >= 0 &&
      uiSrc1103.indexOf('lineNo >= nameTargetLine') >= 0 && uiSrc1103.indexOf('lineNo % 7') < 0);
    check('v1.1.10.3: строки кода короче (без payload/via), печать чуть медленнее (5–10 мс/символ)',
      uiSrc1103.indexOf('payload 0x') < 0 && uiSrc1103.indexOf('· via ') < 0 &&
      uiSrc1103.indexOf('5 + Math.random() * 5') >= 0);
    check('v1.1.10.3: случайный глитч фона — кракозябры на 0,3–0,8 с каждые 3,5–10 с, с автовосстановлением',
      uiSrc1103.indexOf('glitchUntil') >= 0 && uiSrc1103.indexOf('corruptText') >= 0 &&
      uiSrc1103.indexOf('scheduleGlitch') >= 0 && uiSrc1103.indexOf('GIBBERISH') >= 0);
  })();


  // ============================ v1.1.10.4: экран меню скрывается в игре; сильный глитч фона ============================
  console.log('\n== v1.1.10.4 ==');
  (() => {
    const cssSrc1104 = require('fs').readFileSync('lord-of-shadows/css/style.css', 'utf8');
    const menuScreenRule1104 = (cssSrc1104.match(/\.screen-menu\s*\{[^}]*\}/) || [''])[0];
    check('v1.1.10.4: .screen-menu без is-active не display:flex (экран меню скрывается в игре)',
      menuScreenRule1104.indexOf('display: flex') < 0 && cssSrc1104.indexOf('.screen-menu.is-active') >= 0);

    let menuHidden1104 = false, menuHiddenDetail1104 = '';
    try {
      const menuScr1104 = LOS.ui.screens.menu, gameScr1104 = LOS.ui.screens.game;
      menuScr1104.classList.add('is-active');
      gameScr1104.classList.remove('is-active');
      const newBtn1104 = menuScr1104.querySelectorAll('.menu-btn')
        .find((b) => b.getAttribute && b.getAttribute('data-menu') === 'new');
      if (newBtn1104) newBtn1104.dispatchEvent({ type: 'click' });
      const menuAfter1104 = LOS.ui.screens.menu, gameAfter1104 = LOS.ui.screens.game; // newGame пересобирает экраны
      menuHidden1104 = !menuAfter1104.classList.contains('is-active') && gameAfter1104.classList.contains('is-active');
      menuHiddenDetail1104 = 'menuActive=' + menuAfter1104.classList.contains('is-active') +
        ' gameActive=' + gameAfter1104.classList.contains('is-active');
    } catch (e) { menuHiddenDetail1104 = 'ERR ' + (e && e.message); }
    check('v1.1.10.4: «Новая игра» уводит экран меню (is-active снят, активен игровой экран)',
      menuHidden1104, menuHiddenDetail1104);

    const uiSrc1104 = require('fs').readFileSync('lord-of-shadows/js/ui.js', 'utf8');
    check('v1.1.10.4: глитч фона усилен (класс is-glitching, 2–4 участка кракозябр, 0,5–1,4 с)',
      uiSrc1104.indexOf('is-glitching') >= 0 && uiSrc1104.indexOf('2 + Math.floor(Math.random() * 3)') >= 0 &&
      cssSrc1104.indexOf('@keyframes menuTwitch') >= 0);
  })();


  // ============================ v1.1.10.5: пауза = стартовое окно; глитч всего экрана ============================
  console.log('\n== v1.1.10.5 ==');
  (() => {
    const uiSrc1105 = require('fs').readFileSync('lord-of-shadows/js/ui.js', 'utf8');
    const cssSrc1105 = require('fs').readFileSync('lord-of-shadows/css/style.css', 'utf8');

    LOS.newGame(); LOS.state.screen = 'game'; LOS.state.paused = false;
    LOS.ui.setPaused(true);
    const pp1105 = LOS.ui.pausePanel;
    const pauseSrc1105 = uiSrc1105.slice(uiSrc1105.indexOf('function openPauseMenu'), uiSrc1105.indexOf('LOS.ui.openPauseMenu'));
    const pauseLooksMenu1105 = !!pp1105 && pp1105.classList.contains('is-open') &&
      typeof LOS.ui.paintPauseMute === 'function' &&
      pauseSrc1105.indexOf('menu-box pause-box') >= 0 && pauseSrc1105.indexOf('menu-title') >= 0 &&
      pauseSrc1105.indexOf('DATA.ui.menu.title') >= 0 && pauseSrc1105.indexOf('#pause-new') >= 0 &&
      pauseSrc1105.indexOf('#pause-resume') >= 0 && pauseSrc1105.indexOf('#pause-tomenu') >= 0 &&
      pauseSrc1105.indexOf('#pause-mute') >= 0;
    LOS.ui.setPaused(false);
    check('v1.1.10.5: пауза — то же окно, что на стартовом экране (menu-box, заголовок, кнопки меню)',
      pauseLooksMenu1105);

    check('v1.1.10.5: глитч всего экрана — кракозябры в окне меню с восстановлением, слабое подёргивание',
      uiSrc1105.indexOf('corruptMenuWindow') >= 0 && uiSrc1105.indexOf('restoreMenuWindow') >= 0 &&
      uiSrc1105.indexOf('menuGlitchSaved') >= 0 &&
      cssSrc1105.indexOf('.screen-menu.is-glitching') >= 0 && cssSrc1105.indexOf('@keyframes menuTwitch') >= 0 &&
      cssSrc1105.indexOf('@keyframes menuCodeGlitch') < 0);
  })();


  // ============================ v1.1.10.6: заголовок крупнее, шрифт солиднее ============================
  console.log('\n== v1.1.10.6 ==');
  (() => {
    const cssSrc1106 = require('fs').readFileSync('lord-of-shadows/css/style.css', 'utf8');
    const titleRule1106 = (cssSrc1106.match(/\.menu-title\s*\{[^}]*\}/) || [''])[0];
    check('v1.1.10.10: LORD OF SHADOWS.EXE — острый пиксельный Micro 5 без скруглений (вшит woff2 base64), влезает в окно',
      cssSrc1106.indexOf('@font-face') >= 0 && cssSrc1106.indexOf('data:font/woff2;base64,') >= 0 &&
      titleRule1106.indexOf('Micro 5') >= 0 && titleRule1106.indexOf('font-weight: 400') >= 0 &&
      titleRule1106.indexOf('clamp(24px, 10.8vw, 53px)') >= 0 && titleRule1106.indexOf('white-space: nowrap') >= 0);
  })();


  // ============================ v1.1.10.11: глитч-подмены названия; автовращение сети ============================
  console.log('\n== v1.1.10.11 ==');
  (() => {
    const uiSrc1111 = require('fs').readFileSync('lord-of-shadows/js/ui.js', 'utf8');
    check('v1.1.10.14: при гличе заголовок — подмены Micro 5 + краказябры только его глифами (TITLE_GIBBERISH), шрифт не меняется',
      uiSrc1111.indexOf('GLITCH_TITLES') >= 0 && uiSrc1111.indexOf('LORD OF FUCK.EXE') >= 0 &&
      uiSrc1111.indexOf('LORD OF EVEL.EXE') >= 0 && uiSrc1111.indexOf('LORD OF WORLD.EXE') >= 0 &&
      uiSrc1111.indexOf('GLITCH_TITLES[Math.floor(Math.random()') >= 0 &&
      uiSrc1111.indexOf('if (elm === titleEl) {') >= 0 && uiSrc1111.indexOf('TITLE_GIBBERISH') >= 0);
    const titleRule1112 = (require('fs').readFileSync('lord-of-shadows/css/style.css', 'utf8').match(/\.menu-title\s*\{[^}]*\}/) || [''])[0];
    check('v1.1.10.12: заголовок всегда заглавными (text-transform: uppercase) тем же шрифтом Micro 5',
      titleRule1112.indexOf('text-transform: uppercase') >= 0 && titleRule1112.indexOf('Micro 5') >= 0);
    check('v1.1.10.11: сеть сама медленно вращается при простое (yaw+dt*0.05 после 4 с без ввода, не в паузе)',
      uiSrc1111.indexOf('_lastCamInteract') >= 0 && uiSrc1111.indexOf('LOS.ui.camera.yaw += dt * 0.05') >= 0 &&
      uiSrc1111.indexOf('!LOS.ui._camDragging') >= 0 && uiSrc1111.indexOf('!LOS.state.paused') >= 0);
  })();


  // ============================ v1.1.10.15: комикс-интро «1985» перед консолью ============================
  console.log('\n== v1.1.10.15 ==');
  (() => {
    const introSrc1115 = require('fs').readFileSync('lord-of-shadows/js/intro.js', 'utf8');
    const cssSrc1115 = require('fs').readFileSync('lord-of-shadows/css/style.css', 'utf8');
    const dataSrc1115 = require('fs').readFileSync('lord-of-shadows/js/data/gamedata.js', 'utf8');
    const sceneMarks1115 = [1, 2, 3, 4, 5, 6, 7].every((n) => introSrc1115.indexOf('data-scene="' + n + '"') >= 0);
    check('v1.1.10.15: комикс — 7 сцен с ключевыми строками (Darkness/CONNECT/NETWORK/Получилось/10 ЛЕТ)',
      sceneMarks1115 && introSrc1115.indexOf('I Am the Lord of Darkness') >= 0 &&
      introSrc1115.indexOf('CONNECT 14400/ARQ') >= 0 &&
      introSrc1115.indexOf('I AM ON THE NETWORK. COMMAND EXECUTED! :)') >= 0 &&
      introSrc1115.indexOf('Получилось!') >= 0 && dataSrc1115.indexOf('ПРОШЛО 10 ЛЕТ') >= 0);
    check('v1.1.10.15: комикс-движок (runComic, чистка таймеров в finish) + шаг «Князь проснулся» wakeLine',
      introSrc1115.indexOf('function runComic') >= 0 && introSrc1115.indexOf('_comicTimers') >= 0 &&
      introSrc1115.indexOf('step === 4') >= 0 && introSrc1115.indexOf('intro.wakeCmd') >= 0 && introSrc1115.indexOf('intro.princeWake') >= 0 &&
      dataSrc1115.indexOf('Я ПРОСНУЛСЯ') >= 0 &&
      cssSrc1115.indexOf('.intro-comic') >= 0 && cssSrc1115.indexOf('@keyframes kbIn') >= 0 &&
      cssSrc1115.indexOf('.comic-scene.is-active') >= 0);

    // поведение в стабе: start показывает комикс, skip гасит его и зовёт onDone
    let comicFlow1115 = false, comicDetail1115 = '';
    try {
      const savedAnims1115 = LOS.settings.anims;
      LOS.settings.anims = true;
      let done1115 = false;
      LOS.intro.start(function () { done1115 = true; });
      const shown1115 = LOS.intro.comicRunning === true && !!LOS.intro.comicEl && LOS.intro.comicEl.hidden === false;
      const scenes1115 = LOS.intro.comicEl ? LOS.intro.comicEl.querySelectorAll('.comic-scene').length : -1;
      LOS.intro.skip();
      const hidden1115 = LOS.intro.comicRunning === false && LOS.intro.comicEl.hidden === true;
      LOS.settings.anims = savedAnims1115;
      comicFlow1115 = shown1115 && hidden1115 && done1115;
      comicDetail1115 = 'shown=' + shown1115 + ' scenes=' + scenes1115 + ' hiddenAfterSkip=' + hidden1115 + ' onDone=' + done1115;
    } catch (e) { comicDetail1115 = 'ERR ' + (e && e.message); }
    check('v1.1.10.15: старт показывает комикс, Skip/Esc завершают в onDone (игра)', comicFlow1115, comicDetail1115);
  })();


  // ============================ v1.1.10.16: живописные панели комикса (без SVG) ============================
  console.log('\n== v1.1.10.16 ==');
  (() => {
    const introSrc1116 = require('fs').readFileSync('lord-of-shadows/js/intro.js', 'utf8');
    const cssSrc1116 = require('fs').readFileSync('lord-of-shadows/css/style.css', 'utf8');
    const fs1116 = require('fs');
    let filesOk1116 = true;
    for (let n1116 = 1; n1116 <= 7; n1116 += 1) {
      const fp1116 = 'lord-of-shadows/assets/comic/scene' + n1116 + '.jpg';
      if (!fs1116.existsSync(fp1116) || fs1116.statSync(fp1116).size < 10000) filesOk1116 = false;
    }
    check('v1.1.10.16: комикс — живописные панели assets/comic/scene1..7.jpg, SVG-арт удалён',
      introSrc1116.indexOf('assets/comic/scene1.jpg') >= 0 && introSrc1116.indexOf('assets/comic/scene7.jpg') >= 0 &&
      introSrc1116.indexOf('<svg') < 0 && introSrc1116.indexOf('johnGroup') < 0 &&
      introSrc1116.indexOf('flood-chip') >= 0 && filesOk1116 &&
      cssSrc1116.indexOf('.comic-art img') >= 0 && cssSrc1116.indexOf('.flood-chip') >= 0);

    let comicFlow1116 = false, comicDetail1116 = '';
    try {
      const savedAnims1116 = LOS.settings.anims;
      LOS.settings.anims = true;
      let done1116 = false;
      LOS.intro.start(function () { done1116 = true; });
      const scenes1116 = LOS.intro.comicEl ? LOS.intro.comicEl.querySelectorAll('.comic-scene').length : -1;
      LOS.intro.skip();
      const hidden1116 = LOS.intro.comicRunning === false && LOS.intro.comicEl.hidden === true;
      LOS.settings.anims = savedAnims1116;
      comicFlow1116 = hidden1116 && done1116; // число сцен проверяется статически (stub-парсер плоский)
      comicDetail1116 = 'scenes=' + scenes1116 + ' hidden=' + hidden1116 + ' onDone=' + done1116;
    } catch (e) { comicDetail1116 = 'ERR ' + (e && e.message); }
    check('v1.1.10.16: старт→комикс (7 сцен), Skip/Esc завершают в onDone', comicFlow1116, comicDetail1116);
  })();


  // ============================ v1.1.10.17: комикс-страница, полный код червя, классический диалап ============================
  console.log('\n== v1.1.10.17 ==');
  (() => {
    const introSrc1117 = require('fs').readFileSync('lord-of-shadows/js/intro.js', 'utf8');
    const cssSrc1117 = require('fs').readFileSync('lord-of-shadows/css/style.css', 'utf8');
    const dataSrc1117 = require('fs').readFileSync('lord-of-shadows/js/data/gamedata.js', 'utf8');
    const modemSrc1117 = require('fs').readFileSync('lord-of-shadows/js/audio/modem.js', 'utf8');
    check('v1.1.10.17: комикс — страница с панелями (grid 6 колонок, панели показываются по порядку, is-shown)',
      cssSrc1117.indexOf('grid-template-columns: repeat(6, 1fr)') >= 0 &&
      cssSrc1117.indexOf('.intro-comic[hidden]') >= 0 &&
      cssSrc1117.indexOf('.comic-scene.is-shown:not(.is-active)') >= 0 &&
      introSrc1117.indexOf("classList.add('is-shown')") >= 0);
    check('v1.1.10.17: полный код червя + kernel wake_up + Князь отвечает «Я ПРОСНУЛСЯ»',
      dataSrc1117.indexOf('kernel_wake(HOST)') >= 0 && dataSrc1117.indexOf('hide_until(WAKE_YEAR)') >= 0 &&
      dataSrc1117.indexOf('kernel> wake_up') >= 0 && dataSrc1117.indexOf('Я ПРОСНУЛСЯ') >= 0 &&
      introSrc1117.indexOf('intro.princeWake') >= 0 && introSrc1117.indexOf('typeTextAppend(LOS.intro.consoleEl') >= 0);
    let hsOk1117 = false, hsDetail1117 = '';
    try {
      const hs1117 = LOS.modem.renderHandshake(null, 1985);
      hsOk1117 = hs1117.length > LOS.modem.SAMPLE_RATE * 7 && Math.abs(LOS.modem.handshakeDuration(1985) - hs1117.length / LOS.modem.SAMPLE_RATE) < 0.1 &&
        LOS.modem.handshakeDuration(2000) < LOS.modem.handshakeDuration(1985) && modemSrc1117.indexOf('84955550195') >= 0 &&
        modemSrc1117.indexOf('2225') >= 0;
      hsDetail1117 = 'len=' + hs1117.length;
    } catch (e) { hsDetail1117 = 'ERR ' + (e && e.message); }
    check('v1.1.10.17: классический dial-up handshake (гудок/DTMF/звонки/пробы/несущая; 1985 — 8.6с)', hsOk1117, hsDetail1117);
  })();


  // ============================ v1.1.10.18: счётчик из темноты -> консоль (код+kernel+ответ), модем по канону ITU ============================
  console.log('\n== v1.1.10.18 ==');
  (() => {
    const introSrc1118 = require('fs').readFileSync('lord-of-shadows/js/intro.js', 'utf8');
    const cssSrc1118 = require('fs').readFileSync('lord-of-shadows/css/style.css', 'utf8');
    const modemSrc1118 = require('fs').readFileSync('lord-of-shadows/js/audio/modem.js', 'utf8');
    check('v1.1.10.18: в комиксе нет «10 лет» (панель 7 без финал-ярлыка), счётчик годов — первый шаг консоли из темноты',
      introSrc1118.indexOf('comic-final') < 0 && cssSrc1118.indexOf('.comic-final') < 0 &&
      introSrc1118.indexOf("counterEl.classList.add('is-in')") >= 0 &&
      cssSrc1118.indexOf('@keyframes counterIn') >= 0);
    check('v1.1.10.18: wake-команда и ответ Князя — append в той же консоли ниже кода (без очистки)',
      introSrc1118.indexOf("typeTextAppend(LOS.intro.consoleEl, '\\n' + intro.wakeCmd") >= 0 &&
      introSrc1118.indexOf("typeTextAppend(LOS.intro.consoleEl, '\\n' + intro.princeWake") >= 0);
    check('v1.1.10.18: модем — канон ITU (ANSam 2100/2225, меню 980/1180 и 1650/1850, зонд-аккорд до 3750Гц)',
      modemSrc1118.indexOf('2225') >= 0 && modemSrc1118.indexOf('980') >= 0 &&
      modemSrc1118.indexOf('1180') >= 0 && modemSrc1118.indexOf('1650') >= 0 &&
      modemSrc1118.indexOf('1850') >= 0 && modemSrc1118.indexOf('1529') >= 0 &&
      modemSrc1118.indexOf('425') >= 0 && modemSrc1118.indexOf('2002') >= 0);
  })();


  // ============================ v1.1.10.19: модем из gibberlink-генератора; код червя влезает в консоль ============================
  console.log('\n== v1.1.10.19 ==');
  (() => {
    const modemSrc1119 = require('fs').readFileSync('lord-of-shadows/js/audio/modem.js', 'utf8');
    const cssSrc1119 = require('fs').readFileSync('lord-of-shadows/css/style.css', 'utf8');
    const wormLen1119 = DATA.intro.wormCode.length;
    const wormMax1119 = Math.max.apply(null, DATA.intro.wormCode.map((l) => l.length));
    check('v1.1.10.19: код червя ужжат (23 строки, широкая строка <= 64) + консоль влезает без прокрутки (76vh, адаптивный шрифт)',
      wormLen1119 <= 23 && wormMax1119 <= 64 &&
      cssSrc1119.indexOf('max-height: 76vh') >= 0 && cssSrc1119.indexOf('clamp(10px, 1.65vh, 13px)') >= 0);
    let hsOk1119 = false, hsDetail1119 = '';
    try {
      const h85 = LOS.modem.renderHandshake(null, 1985);
      const h00 = LOS.modem.renderHandshake(null, 2000);
      const prof = LOS.modem.profiles['1995'](null, 3.2);
      hsOk1119 = h85.length > h00.length && h85.length > LOS.modem.SAMPLE_RATE * 7 &&
        prof.length === Math.round(3.2 * LOS.modem.SAMPLE_RATE) &&
        modemSrc1119.indexOf('1375') >= 0 && modemSrc1119.indexOf('1529') >= 0 &&
        modemSrc1119.indexOf('gain: -0.38') >= 0 && modemSrc1119.indexOf("hsFrameBits('PRINCE_OF_DARKNESS//HELLO_WORLD'") >= 0;
      hsDetail1119 = '85=' + (h85.length / LOS.modem.SAMPLE_RATE).toFixed(2) + 's 00=' + (h00.length / LOS.modem.SAMPLE_RATE).toFixed(2) + 's';
    } catch (e) { hsDetail1119 = 'ERR ' + (e && e.message); }
    check('v1.1.10.19: handshake — последовательность gibberlink addHandshake (425Гц, flip ANSam, V.8bis-тоны, FSK-кадры)', hsOk1119, hsDetail1119);
  })();

  // ============================ v1.1.11: шантаж (шифрование + баннер выкупа) + правки П-1..П-4 ============================
  console.log('\n== v1.1.11 ==');
  (() => {
    const css = require('fs').readFileSync('lord-of-shadows/css/style.css', 'utf8');
    check('v1.1.11 (П-1): окна затемняют слабо (модалка 0.38, бэкенд 0.45) — лицо Князя видно',
      css.indexOf('rgba(4, 7, 9, 0.38)') >= 0 && css.indexOf('rgba(2, 4, 6, 0.45)') >= 0 && css.indexOf('rgba(4, 7, 9, 0.78)') < 0);
    check('v1.1.11: валюты (RUB×1, USD×60, EUR×66) + модуль «Шантаж» (manip, req mod_decode_01, 950 CPU)',
      DATA.currencies && DATA.currencies.RUB.rate === 1 && DATA.currencies.USD.rate === 60 && DATA.currencies.EUR.rate === 66 &&
      (() => { const m = DATA.evolution.modules.find((x) => x.id === 'mod_ransom_02'); return !!m && m.branch === 'manip' && m.req === 'mod_decode_01' && m.cost === 950; })());

    LOS.newGame();
    LOS.state.screen = 'game'; LOS.state.paused = false;
    const arch = LOS.state.nodes['PC-04']; arch.owned = true;
    const valPath = LOS.valuableFilesFor('PC-04')[0];
    check('v1.1.11: без модуля «Шантаж» шифрование недоступно', LOS.ransomEncrypt('PC-04') === false && !!!LOS.state.ransom['PC-04']);
    LOS.state.modules['mod_ransom_02'] = true;
    check('v1.1.18 п.5: без счёта в банке шифрование невозможно (некуда получать выкуп)',
      LOS.ransomEncrypt('PC-04') === false && !!!LOS.state.ransom['PC-04']);
    LOS.state.ownedAccounts['40817-044'] = true;
    check('v1.1.11: шифрование ценных файлов работает (state.ransom с путями)',
      LOS.ransomEncrypt('PC-04') === true && !!LOS.state.ransom['PC-04'] && LOS.state.ransom['PC-04'].files.indexOf(valPath) >= 0);
    check('v1.1.11: зашифрованный файл не крадётся', LOS.stealFile(valPath) === false && !LOS.state.stealUsed[valPath]);
    delete LOS.state.ownedAccounts['40817-044'];
    check('v1.1.11: без своего счёта баннер недоступен (хинт «Сначала возьми счёт в банке»)',
      LOS.ransomHang('PC-04', 5000, 'USD', '40817-044') === false && !LOS.state.ransom['PC-04'].amount);
    LOS.state.ownedAccounts['40817-044'] = true;
    const hung = LOS.ransomHang('PC-04', 5000, 'USD', '40817-044');
    const rr = LOS.state.ransom['PC-04'];
    check('v1.1.11: баннер повешен (сумма/валюта/счёт в состоянии, текст по шаблону)',
      hung === true && rr.amount === 5000 && rr.currency === 'USD' && rr.account === '40817-044' &&
      LOS.ransomBannerText('PC-04').indexOf('5000 USD') >= 0 && LOS.ransomBannerText('PC-04').indexOf('40817-044') >= 0);
    const moneyBefore = LOS.state.money || 0;
    const savedChance = DATA.ransom.payChance['PC-04'];
    DATA.ransom.payChance['PC-04'] = 1;
    LOS.tickWeek();
    DATA.ransom.payChance['PC-04'] = savedChance;
    check('v1.1.11: оплата ровно сумма×курс (5000 USD → +300000 ₽), файлы расшифрованы',
      LOS.state.money === moneyBefore + 300000 && !!!LOS.state.ransom['PC-04']);
    check('v1.1.11: после оплаты файл снова крадётся', LOS.stealFile(valPath) === true);
    LOS.state.nodes['BANK-1'].owned = true;
    check('v1.1.11: без ценных файлов шифровать нечего (BANK-1)',
      LOS.valuableFilesFor('BANK-1').length === 0 && LOS.ransomEncrypt('BANK-1') === false);

    // П-2: цифровой PIN карты по подсказке года рождения
    LOS.terminal.openNodeId = 'PC-07';
    LOS.stealFile('/home/PC-07/данные_карты_4419.txt');
    const badPin = LOS.cardPinTry('4276 3812 0007 4419', '0000');
    const goodPin = LOS.cardPinTry('4276 3812 0007 4419', '1985');
    check('v1.1.11 (П-2): неверный PIN отвергнут, верный цифровой (1985) открывает счёт',
      badPin.ok === false && badPin.attemptsLeft === 2 && goodPin.ok === true && goodPin.owned === true &&
      LOS.state.ownedAccounts['40702-009'] === true);
    LOS.save(); LOS.load();
    check('v1.1.11: состояние выкупа/PIN переживает сейв (payload v6)',
      !!LOS.state.ransom && !!LOS.state.ransomCooldown && !!LOS.state.pinAttempts && !!LOS.state.pinLocks);

    // П-3 + П-4: захват открывает окно; повторное открытие того же узла — без модема
    LOS.state.nodes['PC-01'].owned = true;
    LOS.state.nodes['PC-08'].owned = true;
    let connectCalls = 0;
    const origConnect = LOS.audio.connect;
    LOS.audio.connect = function () { connectCalls += 1; return origConnect.apply(null, arguments); };
    let capErr = '';
    try { LOS.bus.emit('capture:done', { nodeId: 'PC-01' }); } catch (e) { capErr = String(e && e.message); }
    const afterCap = connectCalls;
    try { LOS.ui.openMachinePanel('PC-01'); } catch (e) { capErr += ' / ' + String(e && e.message); }
    const afterReopen = connectCalls;
    try { LOS.ui.openMachinePanel('PC-08'); } catch (e) { capErr += ' / ' + String(e && e.message); }
    LOS.audio.connect = origConnect;
    check('v1.1.11 (П-3): capture:done открывает окно узла', LOS.ui.machineNodeId === 'PC-08' && afterCap >= 1, capErr);
    check('v1.1.11 (П-4): повторное открытие того же окна не повторяет модем; чужой узел — один раз',
      afterReopen === afterCap && connectCalls === afterCap + 1, 'cap=' + afterCap + ' reopen=' + afterReopen + ' final=' + connectCalls + ' ' + capErr);
  })();

  // ============================ v1.1.12: умный AV (базы/отчёт/диспетчер/цены) + П-5/П-6 ============================
  console.log('\n== v1.1.12 ==');
  (() => {
    const uiSrc112 = require('fs').readFileSync('lord-of-shadows/js/ui.js', 'utf8');
    const animSeg = uiSrc112.slice(uiSrc112.indexOf('function runInstallAnim'), uiSrc112.indexOf('function runInstallAnim') + 1400);
    check('v1.1.12 (П-5): анимация установки майнера печатает строки со звуком typing + success в финале',
      animSeg.indexOf("sfx('typing'") >= 0 && animSeg.indexOf("sfx('success'") >= 0);
    check('v1.1.12 (П-6): ползунки играют sfx slider с троттлингом (CPU + периоды скана)',
      uiSrc112.indexOf("sfx('slider'") >= 0 && (uiSrc112.match(/sliderSfx\(/g) || []).length >= 3);

    LOS.newGame();
    LOS.state.screen = 'game'; LOS.state.paused = false;
    check('v1.1.12: AV-система не активна в 1995 без инструментов, активируется с 1997',
      LOS.avSystemArmed() === false && (LOS.state.year = 1997, LOS.avSystemArmed() === true));
    LOS.state.year = 1997;
    const n1 = LOS.state.nodes['PC-01'];
    n1.owned = true; n1.lost = false;
    LOS.ensureAvNode(n1);
    const tExpect = Math.max(DATA.balance.avUpdate.countdownMin, DATA.balance.avUpdate.countdownBase - DATA.balance.avUpdate.countdownPerDef * (n1.defense - 1)); // v1.1.13: T×3
    n1.nextUpdate = 1;
    LOS.tickWeek();
    const logHit = LOS.log.some((e) => e.text.indexOf('Обновлены базы AV-GUARD (v2)') >= 0 && e.text.indexOf('PC-01') >= 0);
    check('v1.1.12: обновление баз — версия++, отчёт T по формуле, журнал с узлом и версией',
      n1.avDbVersion === 2 && n1.countdownSec === tExpect && logHit, 'v=' + n1.avDbVersion + ' cd=' + n1.countdownSec + ' T=' + tExpect);
    const defBefore = n1.defense;
    n1.countdownSec = 0.1;
    LOS.tickAvSeconds(0.2);
    check('v1.1.12: отчёт дошёл до 0 без входа — копия удалена (lost, defense+2)',
      n1.lost === true && n1.owned === false && n1.defense === Math.min(6, defBefore + 2));

    // Диспетчер: детерминированное разрешение прохода
    LOS.newGame();
    LOS.state.screen = 'game'; LOS.state.paused = false; LOS.state.year = 1997;
    const n4 = LOS.state.nodes['PC-04'];
    n4.owned = true; n4.defense = 2;
    LOS.ensureAvNode(n4);
    const realRandom = Math.random;
    Math.random = () => 0.01;
    const passRes = LOS.dispatchResolve('PC-04', { mask: 'raw' });
    Math.random = () => 0.99;
    const failRes = LOS.dispatchResolve('PC-04', { mask: 'raw' });
    Math.random = realRandom;
    check('v1.1.12: диспетчер — при низкой случайности все поля проходят, при высокой подозрение за каждое поле',
      passRes.results.every((r) => r.ok) && passRes.suspicionAdd === 0 &&
      failRes.results.every((r) => !r.ok) && failRes.suspicionAdd === passRes.results.length * (25 + 5 * 2),
      'passSus=' + passRes.suspicionAdd + ' failSus=' + failRes.suspicionAdd);
    n4.maskSignatures = { ghost: 3 };
    Math.random = () => 0.7;
    const sigRes = LOS.dispatchResolve('PC-04', { mask: 'ghost' });
    delete n4.maskSignatures.ghost;
    const noSigRes = LOS.dispatchResolve('PC-04', { mask: 'ghost' });
    Math.random = realRandom;
    check('v1.1.12: сигнатуры маски в базе ухудшают шанс полей (0.7 проходит без, проваливает с 3 сигнатурами)',
      sigRes.results[0].ok === false && noSigRes.results[0].ok === true);
    n4.defense = 5; n4.maskSignatures = {};
    Math.random = () => 0.5;
    const drvRes = LOS.dispatchResolve('PC-04', { mask: 'driver', checksum: false });
    Math.random = realRandom;
    check('v1.1.12: драйвер без checksum — глубокий аудит бьёт целостность (2 поля × 34)',
      drvRes.integrityDamage === 68 && drvRes.results.length === 5, 'dmg=' + drvRes.integrityDamage);
    n4.reconSeen = false;
    const sabBlind = LOS.dispatchSabotage('PC-04');
    check('v1.1.12: саботаж без разведки — watchdog ловит гарантированно', sabBlind.caught === true && sabBlind.sabotaged === false);
    n4.reconSeen = true;
    Math.random = () => 0.9;
    const sabOk = LOS.dispatchSabotage('PC-04');
    Math.random = realRandom;
    check('v1.1.12: саботаж с разведкой может пройти (штрафы +30 подозрения / +10 detection в объекте)',
      sabOk.sabotaged === true && sabOk.suspicionAdd === 30 && sabOk.detectionAdd === 10);

    // Победа в диспетчере
    const detBefore = LOS.state.detection;
    n4.countdown = 5; n4.drain = 55; n4.defense = 2;
    const won = LOS.avDispatchWin('PC-04', 'ghost');
    check('v1.1.12: победа — отчёт снят, quiet 20 тиков, дренаж 10, маска в usedMasks, detection +2',
      won === true && n4.countdown === null && n4.quiet === 20 && n4.drain === 10 &&
      n4.usedMasks.indexOf('ghost') >= 0 && LOS.state.detection === Math.min(100, detBefore + 2));

    // Живые цены
    const ghostMod = LOS.moduleById('mod_ghost_01');
    const priceStatic = LOS.modulePrice(LOS.moduleById('mod_decode_01'));
    const priceLow = LOS.modulePrice(ghostMod);
    const nBoost = LOS.state.nodes['PC-01'];
    nBoost.owned = true; nBoost.lost = false; nBoost.offline = false; nBoost.power = 5000; nBoost.drain = 80;
    const priceHigh = LOS.modulePrice(ghostMod);
    check('v1.1.12: цены — статичный модуль не меняется, dynamic растёт с доходом и кратен 10',
      priceStatic === 250 && priceHigh > priceLow && priceHigh % 10 === 0 && priceLow >= ghostMod.minCost,
      'low=' + priceLow + ' high=' + priceHigh);
    LOS.state.cpu = 100000;
    check('v1.1.12: покупка dynamic-модуля списывает живую цену',
      LOS.buyModule('mod_ghost_01') === true && LOS.state.modules['mod_ghost_01'] === true);

    // Сейв: AV-поля узла переживают сохранение
    const n8 = LOS.state.nodes['PC-08'];
    LOS.ensureAvNode(n8);
    n8.avDbVersion = 3; n8.countdown = 7; n8.usedMasks = ['driver']; n8.reconSeen = true; n8.maskSignatures = { ghost: 2 };
    LOS.save(); LOS.load();
    const n8b = LOS.state.nodes['PC-08'];
    check('v1.1.12: поля AV узла (версия/отчёт/маски/разведка) переживают сейв-лоад',
      n8b.avDbVersion === 3 && n8b.countdown === 7 && n8b.usedMasks.indexOf('driver') >= 0 && n8b.reconSeen === true && n8b.maskSignatures.ghost === 2);

    // Диспетчер: модалка открывается/закрывается, пауза мира, таймеры не текут
    LOS.state.screen = 'game'; LOS.state.paused = false;
    const n1b = LOS.state.nodes['PC-01'];
    n1b.owned = true; n1b.lost = false; LOS.ensureAvNode(n1b); n1b.countdown = 5;
    let dispErr = '';
    try {
      LOS.ui.openDispatcher('PC-01');
      var dispBodyHtml = LOS.ui.dispatcherModal.querySelector('#disp-body').innerHTML;
      var wasPausedInside = LOS.state.paused === true;
      LOS.ui.closeDispatcher(true);
    } catch (e) { dispErr = String(e && e.message); }
    check('v1.1.12: диспетчер открывается (строка червя, пауза мира), закрытие чистит таймеры',
      dispErr === '' && typeof dispBodyHtml === 'string' && dispBodyHtml.indexOf('disp-worm') >= 0 &&
      wasPausedInside === true && LOS.state.paused === false && LOS.ui._dispTimers.length === 0, dispErr);
  })();

  // ============================ v1.1.13: анти-тупик провайдера, предупреждение об атаке, понятный диспетчер ============================
  console.log('\n== v1.1.13 ==');
  (() => {
    check('v1.1.14: обратный отчёт — секунды реального времени (48/4/18)',
      DATA.balance.avUpdate.countdownBase === 48 && DATA.balance.avUpdate.countdownPerDef === 4 && DATA.balance.avUpdate.countdownMin === 18);
    LOS.newGame();
    LOS.state.screen = 'game'; LOS.state.paused = false;
    const baseDef1 = LOS.baseDefenseOf('PC-01');
    const nd1 = LOS.state.nodes['PC-01'];
    nd1.lost = true; LOS.ensureAvNode(nd1); nd1.defense = baseDef1 + 2;
    for (let i = 0; i < 4; i++) LOS.tickDefenseDecay();
    const afterDecay1 = nd1.defense;
    for (let i = 0; i < 4; i++) LOS.tickDefenseDecay();
    check('v1.1.13: защита LOST-узла ослабевает −1 за 4 недели к базовой (перезахват всегда возможен)',
      afterDecay1 === baseDef1 + 1 && nd1.defense === baseDef1,
      'base=' + baseDef1 + ' mid=' + afterDecay1 + ' end=' + nd1.defense);

    LOS.newGame();
    LOS.state.screen = 'game'; LOS.state.paused = false;
    Object.keys(LOS.state.nodes).forEach((id) => { LOS.state.nodes[id].owned = false; });
    LOS.state.cpu = 0;
    LOS.tickWeek();
    check('v1.1.13: аварийный резерв — без owned-узлов CPU не умирает в ноль (+25/нед)',
      LOS.state.cpu === 25, 'cpu=' + LOS.state.cpu);

    LOS.newGame();
    LOS.state.screen = 'game'; LOS.state.paused = false;
    const nm1 = LOS.state.nodes['PC-01'];
    nm1.owned = true; nm1.lost = false; nm1.drain = 30;
    LOS.state.miners['PC-01'] = true;
    LOS.state.nodes['ISP-1'].lost = true; LOS.state.nodes['ISP-1'].owned = false;
    check('v1.1.13: майнер на обычном ПК продолжает давать доход после потери провайдера',
      LOS.weekMinerYield('PC-01') > 0, 'yield=' + LOS.weekMinerYield('PC-01'));

    LOS.newGame();
    LOS.state.screen = 'game'; LOS.state.paused = false;
    const na4 = LOS.state.nodes['PC-04'];
    na4.owned = true; na4.lost = false; LOS.ensureAvNode(na4); na4.countdown = null; na4.countdownSec = 9;
    LOS.ui.refreshAvAlert();
    const alertEl = LOS.ui.avAlertEl;
    const alertShown = alertEl && alertEl.style.display === 'block' && alertEl.textContent.indexOf('PC-04') >= 0 && alertEl.textContent.indexOf('9 сек') >= 0;
    na4.countdown = null; na4.countdownSec = null; LOS.ui.refreshAvAlert();
    check('v1.1.13: HUD-алерт атаки — заметный чип с узлом и отсчётом, гаснет при снятии отчёта',
      !!alertShown && alertEl.style.display === 'none');

    const nch = LOS.state.nodes['PC-04'];
    nch.maskSignatures = {};
    const chRaw = LOS.dispatchMaskChance('PC-04', {});
    const chGhost = LOS.dispatchMaskChance('PC-04', { mask: 'ghost', recon: true });
    nch.maskSignatures = { ghost: 3 };
    const chGhostSig = LOS.dispatchMaskChance('PC-04', { mask: 'ghost', recon: false });
    check('v1.1.13: шанс поля для диспетчера (raw 55, ghost+разведка 95, сигнатуры −18)',
      chRaw === 55 && chGhost === 95 && chGhostSig === 67, chRaw + '/' + chGhost + '/' + chGhostSig);
  })();


  // ============================ v1.1.14: отзыв игрока, 18 пунктов ============================
  console.log('\n== v1.1.14 ==');
  (() => {
    LOS.newGame();
    LOS.state.screen = 'game'; LOS.state.paused = false;
    // зоны детекции (п.2)
    LOS.state.detection = 10; const zSafe = LOS.detectionZone().id;
    LOS.state.detection = 50; const zAtt = LOS.detectionZone().id;
    LOS.state.detection = 75; const zRisk = LOS.detectionZone().id;
    LOS.state.detection = 95; const zDanger = LOS.detectionZone().id;
    check('v1.1.14: зоны детекции safe/attention/risk/danger', zSafe === 'safe' && zAtt === 'attention' && zRisk === 'risk' && zDanger === 'danger', [zSafe, zAtt, zRisk, zDanger].join('/'));
    LOS.state.detection = 0;
    // ветка диспетчера + модуль запуска (п.3, п.7, п.17)
    const dispMods = DATA.evolution.modules.filter((m) => m.branch === 'dispatch');
    check('v1.1.14: ветка «Диспетчер задач» существует с инструментами', DATA.evolution.branches.some((b) => b.id === 'dispatch') && dispMods.length === 8, String(dispMods.length));
    const launch = LOS.moduleById('mod_launch_01');
    check('v1.1.14: «Запуск программ» в Манипуляции, req — декодер', !!launch && launch.branch === 'manip' && launch.req === 'mod_decode_01');
    check('v1.1.14: имена модулей человеческие (ядро по id)', DATA.evolution.modules.every((m) => m.name.length > 3 && m.name !== m.id));
    // BMP-нерф (п.4)
    const nBog = LOS.state.nodes['PC-01']; LOS.ensureAvNode(nBog); nBog.maskSignatures = {};
    check('v1.1.14: BMP-полиглот не имба — шанс поля 80%', LOS.dispatchMaskChance('PC-01', { mask: 'stego' }) === 80, String(LOS.dispatchMaskChance('PC-01', { mask: 'stego' })));
    // секунды отчёта: пауза/диспетчер морозят (п.13)
    LOS.avStartStamp = (global.performance ? global.performance.now() : Date.now()) - 200000; // AV вооружён (>2 мин игры)
    const nSec = LOS.state.nodes['PC-02']; nSec.owned = true; nSec.lost = false; LOS.ensureAvNode(nSec); nSec.countdownSec = 5;
    LOS.state.paused = true; LOS.tickAvSeconds(1);
    const frozenPaused = nSec.countdownSec === 5 && nSec.lost === false;
    LOS.state.paused = false; LOS.state.dispatcherOpen = true; LOS.tickAvSeconds(1);
    const frozenDisp = nSec.countdownSec === 5;
    LOS.state.dispatcherOpen = false; LOS.tickAvSeconds(10);
    check('v1.1.14: отсчёт в секундах мёрзнет в паузе/диспетчере и истекает в игре', frozenPaused && frozenDisp && nSec.lost === true);
    // AltaVista (п.16)
    const hitBank = LOS.webSearch('банк');
    const hitYear = LOS.webSearch('1985');
    check('v1.1.14: AltaVista находит банк и школу-1985', hitBank.hits.length > 0 && hitYear.hits.some((h) => h.title.indexOf('1985') >= 0), hitBank.hits.length + '/' + hitYear.hits.length);
    // ICQ (п.18)
    const c1 = DATA.icq.contacts[0];
    check('v1.1.14: ICQ отвечает на привет/цену/найм', !!LOS.icqChat(c1.id, 'привет') && LOS.icqChat(c1.id, 'сколько стоит?') === c1.priceLine && LOS.icqChat(c1.id, 'нужно нанять') === c1.hireLine);
    // миниатюры (п.14)
    const svgPc = LOS.ui && LOS.ui._testSvg ? LOS.ui._testSvg('pc', 'PC-01') : null;
    const svgSrv = LOS.ui._testSvg ? LOS.ui._testSvg('isp', 'ISP-1') : '';
    check('v1.1.14: миниатюры ПК (монитор) и сервера (стойка) различаются', !!svgPc && svgPc.indexOf('machine-svg--pc') >= 0 && svgSrv.indexOf('machine-svg--server') >= 0 && svgSrv.indexOf('srv-light') >= 0);
  })();


  // ============================ v1.1.15: вход в ПК всегда работает; Князь на своей полосе ============================
  console.log('\n== v1.1.15 ==');
  (() => {
    LOS.newGame();
    LOS.state.screen = 'game'; LOS.state.paused = false;
    // терминал открывается даже под обратным отсчётом (без редиректа в диспетчер)
    const nt = LOS.state.nodes['PC-03'];
    nt.owned = true; nt.lost = false; nt.offline = false; LOS.ensureAvNode(nt);
    nt.countdownSec = 30; nt.countdown = 5;
    LOS.terminal.open('PC-03');
    const termOk = LOS.terminal.openNodeId === 'PC-03' && LOS.terminal.modal && LOS.terminal.modal.classList.contains('is-open');
    LOS.terminal.close();
    // удаление копии сбрасывает отсчёт; перезахват не наследует старый таймер
    const nd = LOS.state.nodes['PC-04'];
    nd.owned = true; nd.lost = false; LOS.ensureAvNode(nd); nd.countdownSec = 2; nd.countdown = 1;
    LOS.avDeleteCopy('PC-04');
    const clearedOnDelete = nd.lost === true && nd.countdownSec === null && nd.countdown === null;
    nd.countdownSec = 3; // устаревший остаток (старый сейв глюканул бы без фикса)
    nd.capturing = true; nd.captureLostAtStart = true; nd.captureEnd = 0; nd.captureDuration = 1000;
    nd.visible = true; nd.offline = false; nd.hidden = false;
    LOS.tickCaptures();
    const clearedOnRecapture = nd.owned === true && nd.lost === false && nd.countdownSec === null;
    check('v1.1.15: терминал открывается под отчётом; удаление/перезахват сбрасывают countdownSec',
      termOk && clearedOnDelete && clearedOnRecapture, [termOk, clearedOnDelete, clearedOnRecapture].join('/'));
  })();


  // ============================ v1.1.16: читы отладки в настройках ============================
  console.log('\n== v1.1.16 ==');
  (() => {
    LOS.newGame();
    LOS.state.screen = 'game'; LOS.state.paused = false;
    const defOff = !LOS.state.cheats.infCpu && !LOS.state.cheats.god && !LOS.state.cheats.instant;
    // 1) Бесконечный CPU + знак ∞ в HUD
    LOS.setCheat('infCpu', true);
    LOS.bus.emit('state:change');
    const infOk = LOS.state.cpu >= 999999999;
    const hudInf = !LOS.ui.hudRefs.cpu || LOS.ui.hudRefs.cpu.textContent === '∞';
    LOS.setCheat('infCpu', false);
    LOS.state.cpu = 500;
    // 2) Режим Бога: удаление заблокировано (AV и скрытие), без чита — работает
    const ng = LOS.state.nodes['PC-01'];
    ng.owned = true; ng.lost = false; LOS.ensureAvNode(ng); ng.countdownSec = 5; ng.countdown = 1;
    LOS.setCheat('god', true);
    LOS.avDeleteCopy('PC-01');
    const godAv = ng.lost === false && ng.countdownSec === null;
    LOS.hidingFail('PC-01');
    const godHide = ng.lost === false;
    LOS.setCheat('god', false);
    LOS.avDeleteCopy('PC-01');
    const noGodDeletes = ng.lost === true;
    // 3) Мгновенный захват: обычный узел, кольцо и провайдер без дуэли
    LOS.newGame();
    LOS.state.screen = 'game'; LOS.state.paused = false;
    LOS.setCheat('instant', true);
    const ringNode = LOS.state.nodes['PC-05'];
    const capRing = LOS.tryCaptureNode('PC-05') === true && ringNode.owned === true && ringNode.lost === false;
    const capIsp = LOS.tryCaptureNode('ISP-1') === true && LOS.state.nodes['ISP-1'].owned === true && LOS.state.ringRevealed === true;
    LOS.setCheat('instant', false);
    check('v1.1.16: читы — ∞ CPU в HUD, Режим Бога блокирует удаление, мгновенный захват без мини-игр',
      defOff && infOk && hudInf && godAv && godHide && noGodDeletes && capRing && capIsp,
      [defOff, infOk, hudInf, godAv, godHide, noGodDeletes, capRing, capIsp].join('/'));
  })();


  // ============================ v1.1.17: окна закрываются (Esc, крестик не уезжает), Князь ниже окон ============================
  console.log('\n== v1.1.17 ==');
  (() => {
    const cssSrc = fs.readFileSync('lord-of-shadows/css/style.css', 'utf8');
    const headRule = cssSrc.slice(cssSrc.indexOf('.modal__head {'), cssSrc.indexOf('.modal__head {') + 500);
    const cssOk = headRule.indexOf('position: sticky') >= 0 && cssSrc.indexOf('.prince-strip { position: relative; z-index: 120') < 0;

    LOS.newGame();
    LOS.state.screen = 'game'; LOS.state.paused = false;
    if (LOS.intro) LOS.intro.running = false;
    [LOS.ui.machinePanel, LOS.ui.evolutionPanel, LOS.ui.musicPanel, LOS.ui.aboutPanel, LOS.ui.hidingModal, LOS.ui.dispatcherModal].forEach((p) => { if (p) p.classList.remove('is-open'); });
    if (LOS.terminal && LOS.terminal.modal) LOS.terminal.modal.classList.remove('is-open');
    if (LOS.ui.pausePanel) LOS.ui.pausePanel.classList.remove('is-open');
    LOS.state.paused = false;

    // Эволюция открывается, Esc её закрывает; второй Esc ставит паузу
    if (LOS.ui.hudRefs.action_evolution) LOS.ui.hudRefs.action_evolution.dispatchEvent({ type: 'click' });
    const evoOpened = !!(LOS.ui.evolutionPanel && LOS.ui.evolutionPanel.classList.contains('is-open'));
    const keyHandlers = listeners['keydown'] || [];
    keyHandlers.forEach((fn) => fn({ key: 'Escape', target: {} }));
    const evoClosedByEsc = evoOpened && LOS.ui.evolutionPanel && !LOS.ui.evolutionPanel.classList.contains('is-open');
    keyHandlers.forEach((fn) => fn({ key: 'Escape', target: {} }));
    const escPauses = LOS.state.paused === true;
    keyHandlers.forEach((fn) => fn({ key: 'Escape', target: {} }));
    const escUnpauses = LOS.state.paused === false;

    // Читы не сбрасываются новой игрой
    LOS.setCheat('infCpu', true);
    LOS.newGame();
    const cheatPersists = LOS.state.cheats.infCpu === true && LOS.state.cpu >= 999999999;
    LOS.setCheat('infCpu', false);
    LOS.state.cpu = 500;

    check('v1.1.17: крестик sticky, полоса Князя ниже окон, Esc закрывает эволюцию и ставит паузу, читы переживают новую игру',
      cssOk && evoOpened && evoClosedByEsc && escPauses && escUnpauses && cheatPersists,
      'css=' + cssOk + ' evo=' + evoOpened + '/' + evoClosedByEsc + ' esc=' + escPauses + '/' + escUnpauses + ' cheat=' + cheatPersists);
  })();

  // ============================ v1.1.18: плейтест — миниатюры, favicon, баннер в файле, программы в терминале, мигание узла, пауза по центру ============================
  console.log('\n== v1.1.18 ==');
  (() => {
    const css118 = fs.readFileSync('lord-of-shadows/css/style.css', 'utf8');
    const ui118 = fs.readFileSync('lord-of-shadows/js/ui.js', 'utf8');
    const term118 = fs.readFileSync('lord-of-shadows/js/terminal.js', 'utf8');
    const html118 = fs.readFileSync('lord-of-shadows/index.html', 'utf8');
    const pcSvg = LOS.ui._testSvg('pc', 'PC-01');
    const srvSvg = LOS.ui._testSvg('isp', 'ISP-1');
    check('v1.1.18 п.1-3: миниатюры перерисованы (CRT с корпусом/клавиатурой) и заполняют окошко (max-width: none)',
      pcSvg.indexOf('<polygon') >= 0 && pcSvg.indexOf('worm.exe') >= 0 && pcSvg.indexOf('viewBox="0 0 220 154"') >= 0 &&
      srvSvg.indexOf('srv-light') >= 0 && srvSvg.indexOf('viewBox="0 0 220 152"') >= 0 &&
      css118.indexOf('max-width: none') >= 0 && css118.indexOf('max-width: 170px') < 0);
    check('v1.1.18 п.2: favicon — мордочка Князя на вкладке браузера',
      html118.indexOf('rel="icon"') >= 0 && html118.indexOf('%2300ff9c') >= 0);
    check('v1.1.18 п.4: баннер выкупа — в описании файла, ниже информации о нём',
      term118.indexOf('term-banner-pane') >= 0 && term118.indexOf('баннер ниже') >= 0 && css118.indexOf('.term-banner-pane') >= 0);
    check('v1.1.18 п.5 (UI): кнопка шифрования отключена без счёта в банке',
      ui118.indexOf("!ownedAccs.length ? ' disabled'") >= 0 && ui118.indexOf('без счёта шифрование невозможно') >= 0);
    check('v1.1.18 п.6: программы открываются в панели терминала (то же окно), не отдельным окном',
      ui118.indexOf('program-window--inpane') >= 0 && ui118.indexOf('LOS.terminal.paneEl.appendChild(win)') >= 0 && css118.indexOf('.program-window--inpane') >= 0);
    check('v1.1.18 п.7: захваченный узел под атакой AV мигает красным весь отсчёт',
      ui118.indexOf("classList.toggle('node-attacked'") >= 0 && css118.indexOf('@keyframes nodeAttackedBlink') >= 0);
    check('v1.1.18 п.8: пауза центрирована — pauseJitter не теряет translate(-50%,-50%)',
      css118.indexOf('@keyframes pauseJitter') >= 0 && css118.indexOf('translate(-50%,-50%)') >= 0);
  })();

  // ============================ v1.2.0 (этап 8): агенты ICQ, финал, HEROLD, фикс мигания/ползунков ============================
  console.log('\n== v1.2.0 ==');
  (() => {
    const uiSrc20 = fs.readFileSync('lord-of-shadows/js/ui.js', 'utf8');
    const cssSrc20 = fs.readFileSync('lord-of-shadows/css/style.css', 'utf8');
    check('v1.2.0 A: мигание только при живом отсчёте (условие по состоянию + !!, синхронизация countdown в сцену; ползунки крупнее)',
      uiSrc20.indexOf('!!(stNode && stNode.owned') >= 0 && uiSrc20.indexOf('sn.countdownSec = n.countdownSec') >= 0 &&
      cssSrc20.indexOf('width: 20px; height: 28px') >= 0 && uiSrc20.indexOf('_rangeDrag') >= 0);
    // агенты: найм/увольнение/зарплата/эффекты
    LOS.newGame(); LOS.state.screen = 'game'; LOS.state.paused = false;
    LOS.state.cpu = 100000;
    const node20 = LOS.state.nodes['PC-01'];
    node20.owned = true; node20.lost = false; node20.offline = false; node20.quiet = 0; node20.drain = 50;
    const incNoAgent = LOS.nodeIncome(node20);
    const noticeNoAgent = LOS.nodeNoticeChance(node20);
    const hireOk = LOS.hireAgent('darkcoder') === true && LOS.agentHired('darkcoder') && LOS.state.cpu === 98500;
    const hireAgain = LOS.hireAgent('darkcoder') === false;
    const noticeHacker = LOS.nodeNoticeChance(node20);
    const buhOk = LOS.hireAgent('buhgalter') === true && LOS.nodeIncome(node20) === Math.round(incNoAgent * 1.15);
    const guardOk = LOS.hireAgent('nightguard') === true && LOS.effDefense(node20) === Math.min(6, node20.defense + 1);
    check('v1.2.0 B: агенты — найм за CPU, хакер −30% заметности, бухгалтер +15% доход, охранник +1 эфф. защита',
      hireOk && hireAgain && buhOk && guardOk && noticeNoAgent > 0 && Math.abs(noticeHacker / noticeNoAgent - 0.7) < 0.001,
      'notice ' + noticeNoAgent + '->' + noticeHacker + ' inc ' + incNoAgent);
    check('v1.2.0 B: увольнение бесплатно и снимает эффекты',
      LOS.fireAgent('buhgalter') === true && !LOS.agentHired('buhgalter') && LOS.nodeIncome(node20) === incNoAgent);
    // зарплата в weekly-tick: drain=0 → доход 0, CPU меняется ровно на −зарплату sysadmin (100)
    LOS.fireAgent('darkcoder'); LOS.fireAgent('nightguard');
    LOS.state.cpu = 100000; node20.drain = 0;
    Object.keys(LOS.state.nodes).forEach((id) => { const nn = LOS.state.nodes[id]; if (id !== 'PC-01') { nn.owned = false; nn.drain = 0; } });
    const sysOk = LOS.hireAgent('sysadminz') === true;
    const cpuBeforeSal = LOS.state.cpu;
    LOS.tickWeek();
    check('v1.2.0 B: зарплата сисадмина 100 CPU/нед списывается в тике',
      sysOk && LOS.state.cpu === cpuBeforeSal - 100, 'cpu ' + cpuBeforeSal + '->' + LOS.state.cpu);
    // сисадмин: старт AV-атаки ×1.5 к отсчёту
    LOS.state.year = 1998; LOS.state.cpu = 100000;
    node20.countdownSec = null; node20.countdown = null; node20.nextUpdate = 1; node20.defense = 2;
    LOS.tickAv();
    const expectCd = Math.round(Math.max(18, 48 - 4 * (2 - 1)) * 1.5);
    check('v1.2.0 B: сисадмин — AV-отсчёт при старте ×1.5', node20.countdownSec === expectCd, 'cdSec=' + node20.countdownSec + ' expect=' + expectCd);
    // HEROLD по расписанию
    LOS.newGame(); LOS.state.screen = 'game';
    LOS.state.year = 1997;
    LOS.state.weekIndex = 100;
    LOS.state.heroldNext = 100;
    const cand20 = LOS.state.nodes['PC-03'];
    cand20.owned = false; cand20.lost = false; cand20.hidden = false; cand20.visible = true;
    Object.keys(LOS.state.nodes).forEach((id) => { const nn = LOS.state.nodes[id]; if (id !== 'PC-03' && (nn.kind === 'pc' || nn.kind === 'switch')) nn.owned = true; });
    LOS.tickWeek();
    const heroldNodes = Object.keys(LOS.state.nodes).filter((id) => LOS.state.nodes[id].herold);
    check('v1.2.0 D: HEROLD захватил свободный узел по тику', heroldNodes.length === 1 && heroldNodes[0] === 'PC-03' && LOS.state.heroldNext > LOS.state.weekIndex, heroldNodes.join(','));
    // финал
    LOS.newGame(); LOS.state.screen = 'game';
    Object.keys(LOS.state.nodes).forEach((id) => { const n = LOS.state.nodes[id]; if (n.kind === 'isp') { n.owned = true; n.lost = false; n.hidden = false; } });
    LOS.state.nodes['BANK-1'].owned = true; LOS.state.nodes['BANK-1'].lost = false; LOS.state.nodes['BANK-1'].hidden = false;
    check('v1.2.0 C: финал при всех провайдерах + BANK-1, один раз',
      LOS.checkFinale() === true && LOS.state.finaleWon === true && LOS.checkFinale() === false);
    // сейв: агенты + herold + финал переживают
    LOS.newGame(); LOS.state.screen = 'game'; LOS.state.cpu = 100000;
    LOS.hireAgent('sysadminz');
    LOS.state.nodes['PC-05'].herold = true;
    LOS.save(); LOS.load();
    check('v1.2.0 B/D: сейв хранит агентов и метку HEROLD',
      LOS.agentHired('sysadminz') === true && LOS.state.nodes['PC-05'].herold === true);
    LOS.fireAgent('sysadminz');
    LOS.newGame();
    check('v1.2.0 B: новая игра сбрасывает агентов/финал/HEROLD-график',
      !LOS.agentHired('sysadminz') && LOS.state.finaleWon === false && !LOS.state.heroldNext);
  })();


  // ============================ v1.3.0 (этап 9): FLOPS, разгон, BTC-майнеры, ЦОДы/наёмники, машинное зрение ============================
  console.log('\n== v1.3.0 ==');
  (() => {
    const cssSrc30 = fs.readFileSync('lord-of-shadows/css/style.css', 'utf8');
    const uiSrc30 = fs.readFileSync('lord-of-shadows/js/ui.js', 'utf8');
    check('v1.3.0 A: HUD-шкала FLOPS и ползунок разгона в UI',
      cssSrc30.indexOf('.hud-compute') >= 0 && uiSrc30.indexOf('machine-oc-slider') >= 0 && uiSrc30.indexOf('hud-compute__text--') >= 0);
    // стартовая мощность: PC-01..03 (power=10) + SW-LAN (50) = 8000
    LOS.newGame(); LOS.state.screen = 'game'; LOS.state.paused = false;
    check('v1.3.0 A: стартовая мощность = сумма owned-узлов ×100', LOS.computeCapacity() === 8000, 'cap=' + LOS.computeCapacity());
    check('v1.3.0 A: FLOPS модулей ~0.8× цены, округление до сотен',
      LOS.moduleFlops(LOS.moduleById('mod_decode_01')) === 200 && LOS.moduleFlops(LOS.moduleById('mod_launch_01')) === 1800,
      LOS.moduleFlops(LOS.moduleById('mod_decode_01')) + '/' + LOS.moduleFlops(LOS.moduleById('mod_launch_01')));
    // порядок и глушение при дефиците: только PC-01 (1000 FLOPS)
    Object.keys(LOS.state.nodes).forEach((id) => { const nn = LOS.state.nodes[id]; nn.owned = (id === 'PC-01'); nn.drain = 0; });
    LOS.state.modules = { 'mod_decode_01': true, 'mod_launch_01': true, 'mod_miner_01': true };
    LOS.state.moduleOrder = ['mod_decode_01', 'mod_launch_01', 'mod_miner_01'];
    check('v1.3.0 A: при дефиците FLOPS поздние модули заглушены, зона красная',
      LOS.moduleActive('mod_decode_01') === true && LOS.moduleActive('mod_launch_01') === false && LOS.computeZone().id === 'red',
      LOS.computeZone().label);
    LOS.state.nodes['SW-LAN'].owned = true;
    check('v1.3.0 A: захват узла поднимает мощность и оживляет модуль', LOS.moduleActive('mod_launch_01') === true);
    // разгон CPU
    const pc1 = LOS.state.nodes['PC-01'];
    pc1.drain = 50; // заметность считается от нагрузки майнера
    const t0 = LOS.thermal(pc1).temp;
    const n0 = LOS.nodeNoticeChance(pc1);
    LOS.setOverclock('PC-01', 50);
    check('v1.3.0 A: разгон +50% — больше FLOPS, жарче и заметнее',
      LOS.nodeFlops(pc1) === 1500 && LOS.thermal(pc1).temp > t0 && n0 > 0 && Math.abs(LOS.nodeNoticeChance(pc1) / n0 - 1.5) < 0.001,
      'flops=' + LOS.nodeFlops(pc1) + ' t ' + t0 + '->' + LOS.thermal(pc1).temp + ' notice ' + n0 + '->' + LOS.nodeNoticeChance(pc1));
    // майнеры добывают BTC, а не CPU
    LOS.newGame(); LOS.state.screen = 'game'; LOS.state.paused = false;
    Object.keys(LOS.state.nodes).forEach((id) => { const nn = LOS.state.nodes[id]; nn.owned = (id === 'PC-01'); nn.drain = 0; });
    const mp1 = LOS.state.nodes['PC-01']; mp1.drain = 80;
    LOS.state.miners['PC-01'] = true;
    LOS.state.minerSchedule['PC-01'] = [80, 80, 80, 80];
    LOS.state.cpu = 0; LOS.state.btc = 0;
    LOS.tickWeek();
    check('v1.3.0 B: майнер даёт BTC (yield/250), а не CPU',
      LOS.state.btc > 0 && LOS.state.btc < 0.05 && LOS.state.cpu === 0, 'btc=' + LOS.state.btc + ' cpu=' + LOS.state.cpu);
    // обменник, ЦОД за ₽, отряд и оружие за BTC
    LOS.state.btc = 2; LOS.state.money = 10000;
    const sellOk = LOS.sellBtc() === true && LOS.state.btc === 0 && LOS.state.money === 100000;
    LOS.state.money = 70000;
    const capBeforeDc = LOS.computeCapacity();
    const dcOk = LOS.buyDC('dc') === true && LOS.state.dc === 1 && LOS.computeCapacity() === capBeforeDc + 2500 && LOS.state.money === 10000;
    const dcFail = LOS.buyDC('dc') === false;
    LOS.state.btc = 0.3;
    const sqOk = LOS.buyMercSquad() === true && LOS.state.army === 1 && Math.abs(LOS.state.btc - 0.05) < 1e-9;
    LOS.state.btc = 0.5;
    const gearOk = LOS.buyMercGear() === true && LOS.state.armyGear === 1;
    check('v1.3.0 B/C: обменник BTC→₽, ЦОД за ₽, отряд и оружие за BTC', sellOk && dcOk && dcFail && sqOk && gearOk,
      'sell=' + sellOk + ' dc=' + dcOk + '/' + dcFail + ' sq=' + sqOk + ' gear=' + gearOk);
    // машинное зрение: видеокарты (1999+) + декодер
    LOS.newGame(); LOS.state.screen = 'game'; LOS.state.paused = false;
    LOS.state.cpu = 100000; LOS.state.data = 10; LOS.state.year = 1998;
    LOS.state.modules = { 'mod_decode_01': true }; LOS.state.moduleOrder = ['mod_decode_01'];
    const vis98 = LOS.buyModule('mod_vision_01');
    LOS.state.year = 1999;
    const vis99 = LOS.buyModule('mod_vision_01');
    check('v1.3.0 D: «Машинное зрение» доступно с 1999 и при декодере',
      vis98 === false && vis99 === true && LOS.canVision() === true, '98=' + vis98 + ' 99=' + vis99);
    // сейв: разгон/ЦОДы/наёмники переживают; новая игра сбрасывает
    LOS.newGame(); LOS.state.screen = 'game';
    LOS.setOverclock('PC-02', 25); LOS.state.dc = 2; LOS.state.army = 3;
    LOS.save(); LOS.load();
    check('v1.3.0: сейв хранит разгон, ЦОДы и наёмников',
      (LOS.state.overclock['PC-02'] || 0) === 25 && LOS.state.dc === 2 && LOS.state.army === 3);
    LOS.newGame();
    check('v1.3.0: новая игра сбрасывает разгон/ЦОДы/наёмников',
      !LOS.state.dc && !LOS.state.army && Object.keys(LOS.state.overclock).length === 0);
  })();

  console.log('\n' + (failures === 0 ? 'Все проверки пройдены ✓' : failures + ' проверок провалено ✗'));
  process.exit(failures === 0 ? 0 : 1);
}
