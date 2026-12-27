/*
 * smoke-test.cjs — прогон скриптов в mock-окружении (без браузера).
 * Этап 8: Взгляд червя — SVG-сеть. Проверяет: данные сети (7 подсетей, 42 узла,
 * 3 шлюза), связность графа, рёбра через разрыв только через шлюзы, newGame,
 * захват узлов, гейты (corp 50%, server 100%), захват шлюза и открытие нижнего
 * кластера, инлайн-SVG-рендер (hulls/каналы/узлы/пакеты), камера, тумблер
 * «Реальные названия», UI-каркас, сейв/лоад. Не заменяет браузер, но ловит
 * runtime-ошибки и проверяет логику.
 */
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ROOT = path.join(__dirname, 'lord-of-shadows');

// --- Mock DOM --------------------------------------------------------------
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

let rafQueue = [];
let rafId = 0;

function makeElement(tag) {
  const el = {
    tagName: (tag || 'div').toUpperCase(),
    style: {},
    id: '',
    textContent: '',
    innerHTML: '',
    hidden: false,
    disabled: false,
    children: [],
    attrs: {},
    listeners: {},
    clientWidth: 800,
    clientHeight: 600,
    offsetWidth: 100,
    offsetHeight: 30,
    scrollWidth: 200,
    scrollHeight: 100,
    scrollTop: 0,
    __losTip: null,
    appendChild(child) {
      if (!child) return child;
      this.children.push(child);
      child.parentNode = this;
      return child;
    },
    removeChild(child) {
      const i = this.children.indexOf(child);
      if (i >= 0) this.children.splice(i, 1);
      child.parentNode = null;
      return child;
    },
    addEventListener(type, fn) {
      if (!this.listeners[type]) this.listeners[type] = [];
      this.listeners[type].push(fn);
    },
    removeEventListener(type, fn) {
      const list = this.listeners[type];
      if (!list) return;
      const i = list.indexOf(fn);
      if (i >= 0) list.splice(i, 1);
    },
    setAttribute(k, v) {
      this.attrs[k] = String(v);
      if (k === 'class') {
        this.__className = String(v);
        this.__classList = makeClassList();
        String(v).split(/\s+/).filter(Boolean).forEach((c) => this.__classList.add(c));
      }
    },
    getAttribute(k) { return this.attrs[k] !== undefined ? this.attrs[k] : null; },
    focus() {},
    blur() {},
    remove() {
      if (this.parentNode) this.parentNode.removeChild(this);
    },
    cloneNode() {
      const c = makeElement(this.tagName);
      c.__className = this.__className || '';
      c.__classList = makeClassList();
      (c.__className || '').split(/\s+/).filter(Boolean).forEach((cls) => c.__classList.add(cls));
      c.textContent = this.textContent;
      c.innerHTML = this.innerHTML;
      Object.keys(this.attrs).forEach((k) => { c.attrs[k] = this.attrs[k]; });
      return c;
    },
    get firstChild() { return this.children[0] || null; },
    get childNodes() { return this.children; },
    get classList() {
      if (!this.__classList) this.__classList = makeClassList();
      return this.__classList;
    },
    getBoundingClientRect() {
      return { left: 0, top: 0, width: this.clientWidth, height: this.clientHeight };
    },
    querySelector(sel) {
      return queryIn(this, sel);
    },
    querySelectorAll(sel) {
      const out = [];
      collectIn(this, sel, out);
      return out;
    },
    closest(sel) {
      let node = this;
      while (node) {
        if (matchesSel(node, sel)) return node;
        node = node.parentNode;
      }
      return null;
    }
  };
  Object.defineProperty(el, 'className', {
    get() { return this.__className || ''; },
    set(v) {
      this.__className = v || '';
      this.__classList = makeClassList();
      (v || '').split(/\s+/).filter(Boolean).forEach((c) => this.__classList.add(c));
    }
  });
  return el;
}

function matchesSel(node, sel) {
  if (!node || !node.attrs) return false;
  if (sel.startsWith('.')) {
    return (node.__className || '').split(/\s+/).indexOf(sel.slice(1)) >= 0;
  }
  if (sel.startsWith('[')) {
    const m = sel.slice(1, -1).match(/^([^=]+)(?:="([^"]*)")?$/);
    if (!m) return false;
    const attr = m[1];
    if (node.attrs[attr] === undefined) return false;
    if (m[2] === undefined) return true;
    return node.attrs[attr] === m[2];
  }
  return (node.tagName || '').toLowerCase() === sel.toLowerCase();
}

function queryIn(root, sel) {
  for (const child of root.children) {
    if (matchesSel(child, sel)) return child;
    const found = queryIn(child, sel);
    if (found) return found;
  }
  return null;
}

function collectIn(root, sel, out) {
  for (const child of root.children) {
    if (matchesSel(child, sel)) out.push(child);
    collectIn(child, sel, out);
  }
}

const elements = {};
const document = {
  readyState: 'complete',
  documentElement: makeElement('html'),
  body: makeElement('body'),
  getElementById: (id) => elements[id] || null,
  createElement: (tag) => makeElement(tag),
  createElementNS: (ns, tag) => makeElement(tag),
  addEventListener() {},
  removeEventListener() {},
  fullscreenElement: null,
  webkitFullscreenElement: null,
  exitFullscreen() {},
  requestFullscreen() {}
};

const storage = {};
const localStorage = {
  getItem: (k) => (k in storage ? storage[k] : null),
  setItem: (k, v) => { storage[k] = String(v); },
  removeItem: (k) => { delete storage[k]; }
};

const sandbox = {
  window: {},
  document,
  localStorage,
  performance: { now: () => Date.now() },
  requestAnimationFrame: (fn) => { rafQueue.push(fn); return ++rafId; },
  cancelAnimationFrame: () => {},
  setTimeout: () => 0,
  clearTimeout: () => {},
  setInterval: () => 0,
  clearInterval: () => {},
  devicePixelRatio: 1,
  innerWidth: 1280,
  innerHeight: 800,
  addEventListener() {},
  removeEventListener() {},
  ResizeObserver: function () { this.observe = () => {}; this.disconnect = () => {}; },
  navigator: { userAgent: 'node' },
  location: { href: 'file:///index.html' },
  console,
  Math, Date, JSON, Object, Array, Number, String, Boolean, parseInt, parseFloat, isNaN, isFinite, RegExp, Error
};
sandbox.window = sandbox;
sandbox.global = sandbox;
sandbox.self = sandbox;
vm.createContext(sandbox);

const files = [
  'js/data/gamedata.js',
  'js/data/krsk.js',
  'js/core.js',
  'js/world.js',
  'js/map.js',
  'js/ui.js',
  'js/main.js'
];

let failures = 0;
function check(name, cond, extra) {
  if (cond) { console.log('  ✓ ' + name); }
  else { console.log('  ✗ ' + name + (extra ? ' — ' + extra : '')); failures += 1; }
}

for (const f of files) {
  const code = fs.readFileSync(path.join(ROOT, f), 'utf8');
  try {
    vm.runInContext(code, sandbox, { filename: f });
  } catch (e) {
    console.log('  ✗ Ошибка загрузки ' + f + ': ' + e.message);
    failures += 1;
  }
}

const LOS = sandbox.LOS;
const W = LOS.world;
const DATA = sandbox.LOS_DATA;

// Дренируем кадры rAF (пакеты/новости)
function drainRaf(frames, stepMs) {
  for (let i = 0; i < frames; i += 1) {
    const queue = rafQueue.slice();
    rafQueue = [];
    const ts = 1000 + i * (stepMs || 16);
    queue.forEach((fn) => { try { fn(ts); } catch (e) { /* кадровые ошибки игнорируются */ } });
  }
}

console.log('\n== Данные сети ==');
check('LOS_DATA.krsk есть', !!DATA.krsk);
check('meta = Красноярск', DATA.krsk.meta && DATA.krsk.meta.name === 'Красноярск');
check('meta.parent = krasnoyarsk-krai', DATA.krsk.meta && DATA.krsk.meta.parent === 'krasnoyarsk-krai');
check('scale = 200', DATA.krsk.scale === 200);
check('7 подсетей', W.subnets.length === 7, '实际: ' + W.subnets.length);
check('42 узла', W.nodes.length === 42, '实际: ' + W.nodes.length);
check('3 шлюза (gateway)', W.nodes.filter((n) => n.type === 'gateway').length === 3, '实际: ' + W.nodes.filter((n) => n.type === 'gateway').length);
check('шлюзы в разрыве (y=0)', W.nodes.filter((n) => n.type === 'gateway').every((n) => Math.abs(n.y) < 1), 'y: ' + W.nodes.filter((n) => n.type === 'gateway').map((n) => n.y).join(','));
check('верхний кластер: 4 подсети', W.subnets.filter((s) => s.cluster === 'right').length === 4);
check('нижний кластер: 3 подсети', W.subnets.filter((s) => s.cluster === 'left').length === 3);
check('hulls выпуклые (>=3 точки)', W.subnets.every((s) => s.polygon.length >= 3));
check('scatter-точки в hulls', W.subnets.every((s) => s.scatterDots.length > 0));
check('7 ориентиров', W.landmarks.length === 7, '实际: ' + W.landmarks.length);
check('8 POI', W.poi.length === 8, '实际: ' + W.poi.length);
check('разрыв: bounds 17x11.4 км (x200)', Math.abs(W.sizeW - 3400) < 1 && Math.abs(W.sizeH - 2280) < 1, W.sizeW + 'x' + W.sizeH);
check('tilt = 1 (SVG, без наклона)', W.tilt === 1);
check('>=50 рёбер', W.edges.length >= 50, '实际: ' + W.edges.length);
check('магистральных рёбер >=6 (через шлюзы)', W.edges.filter((e) => e.trunk).length >= 6, '实际: ' + W.edges.filter((e) => e.trunk).length);

console.log('\n== Связность графа ==');
const visited = {};
const q = [W.nodes[0].id]; visited[W.nodes[0].id] = true;
while (q.length) {
  const cur = q.shift();
  (W.nodeById[cur].links || []).forEach((l) => { if (!visited[l]) { visited[l] = true; q.push(l); } });
}
check('все 42 узла связны', Object.keys(visited).length === 42, '实际: ' + Object.keys(visited).length);

console.log('\n== Рёбра через разрыв — только через шлюзы ==');
let crossGapOk = true;
let crossCount = 0;
W.edges.forEach((e) => {
  const a = W.nodeById[e.from], b = W.nodeById[e.to];
  const crosses = (a.bank === 'right' && b.bank === 'left') || (a.bank === 'left' && b.bank === 'right');
  if (crosses) {
    crossCount += 1;
    if (a.type !== 'gateway' && b.type !== 'gateway') crossGapOk = false;
  }
});
check('межкластерные рёбра только через gateway', crossGapOk, 'нарушений; межкластерных рёбер: ' + crossCount);

console.log('\n== Адреса ==');
const sampleHome = W.nodes.find((n) => n.type === 'home' && n.subnetId);
check('адрес узла читается', LOS.world.getAddress(sampleHome).length > 0, LOS.world.getAddress(sampleHome));

console.log('\n== Игра: newGame ==');
try {
  LOS.newGame();
  check('newGame без ошибок', true);
} catch (e) {
  check('newGame без ошибок', false, e.message);
}
const state = LOS.state;
check('3 стартовых owned', state.nodes.filter((n) => n.status === 'owned').length === 3, '实际: ' + state.nodes.filter((n) => n.status === 'owned').length);
check('нижний кластер закрыт', LOS.lowerClusterOpen() === false);

const leftHome = state.nodes.find((n) => {
  const wn = W.nodeById[n.id];
  return n.type === 'home' && wn && wn.bank === 'left';
});
LOS.tryCaptureNode(leftHome.id);
check('left-cluster home заблокирован (гейт разрыва)', leftHome.status === 'free', 'status=' + leftHome.status);

// corp-гейт: СОВЕТСКИЙ — 8 home; нужно 50% (4 home)
function captureAndTick(node, ticks) {
  LOS.tryCaptureNode(node.id);
  for (let i = 0; i < (ticks || 20); i++) LOS.stepTick();
}
const sovHomes = state.nodes.filter((n) => {
  const wn = W.nodeById[n.id];
  return n.type === 'home' && wn && wn.subnetId === 'sovetsky' && n.status === 'free';
});
const sovCorp = state.nodes.find((n) => {
  const wn = W.nodeById[n.id];
  return n.type === 'corp' && wn && wn.subnetId === 'sovetsky';
});
LOS.tryCaptureNode(sovCorp.id);
check('corp залочен до 50% подсети', sovCorp.status === 'free', 'status=' + sovCorp.status);

// Захватим 4 дома → 50% → corp открывается
captureAndTick(sovHomes[0], 20);
captureAndTick(sovHomes[1], 20);
captureAndTick(sovHomes[2], 20);
captureAndTick(sovHomes[3], 20);
check('4 дома СОВЕТСКОГО захвачены', sovHomes.slice(0, 4).every((n) => n.status === 'owned'));
check('контроль СОВЕТСКОГО 50%', LOS.subnetControlPct('sovetsky') === 50, 'pct=' + LOS.subnetControlPct('sovetsky'));
LOS.tryCaptureNode(sovCorp.id);
check('corp доступен на 50%', sovCorp.status === 'capturing' || sovCorp.status === 'owned', 'status=' + sovCorp.status);

// server-гейт: 100% подсети
const sovServer = state.nodes.find((n) => {
  const wn = W.nodeById[n.id];
  return n.type === 'server' && wn && wn.subnetId === 'sovetsky';
});
LOS.tryCaptureNode(sovServer.id);
check('server залочен до 100% подсети', sovServer.status === 'free', 'status=' + sovServer.status);

// Захват шлюза → нижний кластер открывается
const gateway = state.nodes.find((n) => n.type === 'gateway');
LOS.tryCaptureNode(gateway.id);
check('шлюз захватывается', gateway.status === 'capturing', 'status=' + gateway.status);
for (let i = 0; i < 20; i++) LOS.stepTick();
check('шлюз захвачен', gateway.status === 'owned', 'status=' + gateway.status);
check('нижний кластер открыт после шлюза', LOS.lowerClusterOpen() === true);
check('CPU получил +150 за шлюз', state.resources.cpu >= 150, 'cpu=' + state.resources.cpu);
LOS.tryCaptureNode(leftHome.id);
check('left-cluster home доступен после шлюза', leftHome.status === 'capturing' || leftHome.status === 'owned', 'status=' + leftHome.status);

console.log('\n== Настройки: реальные названия ==');
check('realNames default ВКЛ', LOS.settings.realNames === true);
check('displayName ВКЛ → реальное', LOS.displayName('ЦЕНТРАЛЬНЫЙ', 'ПОДСЕТЬ 1') === 'ЦЕНТРАЛЬНЫЙ');
LOS.updateSettings({ realNames: false });
check('displayName ВЫКЛ → генерик', LOS.displayName('ЦЕНТРАЛЬНЫЙ', 'ПОДСЕТЬ 1') === 'ПОДСЕТЬ 1');
LOS.updateSettings({ realNames: true });

console.log('\n== UI-каркас ==');
try {
  LOS.ui.mount(sandbox.document.body);
  check('LOS.ui.mount без ошибок', true);
} catch (e) {
  check('LOS.ui.mount без ошибок', false, e.message);
}
check('меню построено', !!sandbox.document.body.querySelector('.screen-menu'));
check('игровой экран построен', !!sandbox.document.body.querySelector('.game-screen'));
check('HUD есть', !!sandbox.document.body.querySelector('.hud'));
check('4 ресурсных чипа', sandbox.document.body.querySelectorAll('.res-chip').length === 4, '实际: ' + sandbox.document.body.querySelectorAll('.res-chip').length);
check('чип контроля есть', !!sandbox.document.body.querySelector('[data-hud-control]'));
check('панель ЛОГ есть', !!sandbox.document.body.querySelector('.log-panel'));
check('вкладки: 4', sandbox.document.body.querySelectorAll('.tab').length === 4, '实际: ' + sandbox.document.body.querySelectorAll('.tab').length);
check('кнопки действий: 4', sandbox.document.body.querySelectorAll('.action-btn').length === 4, '实际: ' + sandbox.document.body.querySelectorAll('.action-btn').length);
check('мини-карта SVG создана', !!sandbox.document.body.querySelector('.minimap-svg'));
check('попап легенды есть', !!sandbox.document.body.querySelector('.legend-popover'));
// Смена вкладки
LOS.bus.emit('ui:tab', 'evolution');
check('вкладка Эволюция активна', sandbox.document.body.querySelector('[data-tab="evolution"]').classList.contains('active'));
LOS.bus.emit('ui:tab', 'map');
check('вкладка Карта активна', sandbox.document.body.querySelector('[data-tab="map"]').classList.contains('active'));
LOS.bus.emit('ui:tab', 'politics');
check('закрытая вкладка не активируется', !sandbox.document.body.querySelector('[data-tab="politics"]').classList.contains('active'));
// Карточка подсети
LOS.bus.emit('map:subnetClick', 'center');
check('карточка подсети открывается', !!sandbox.document.body.querySelector('.modal__window'));
LOS.ui.closeModal();
check('модалка закрывается', !sandbox.document.body.querySelector('.modal__window'));

console.log('\n== Рендер: инлайн-SVG ==');
const mapHost = sandbox.document.body.querySelector('.map-host');
const svg = mapHost ? (mapHost.querySelector('svg') || mapHost.children[0]) : null;
check('SVG-карта создана (map:mount)', !!svg && svg.tagName.toLowerCase() === 'svg', svg ? svg.tagName : 'нет');
const layerCounts = {
  hulls: svg ? svg.querySelectorAll('.subnet-hull').length : -1,
  channels: svg ? svg.querySelectorAll('.channel').length : -1,
  nodes: svg ? svg.querySelectorAll('.node').length : -1,
  packets: svg ? svg.querySelectorAll('.packet').length : -1
};
check('7 hulls подсетей', layerCounts.hulls === 7, '实际: ' + layerCounts.hulls);
check('57 каналов', layerCounts.channels === 57, '实际: ' + layerCounts.channels);
check('узлы нанесены (>0)', layerCounts.nodes > 0, '实际: ' + layerCounts.nodes);
check('пакеты инициализированы (~120)', layerCounts.packets >= 100, '实际: ' + layerCounts.packets);
// Тумблер «Сеть»
LOS.setNetworkVisible(false);
check('«Сеть: ВЫКЛ» — каналы скрыты', !svg || svg.querySelector('.layer-channels').style.display === 'none');
LOS.setNetworkVisible(true);
// Анимации: ВЫКЛ → пакеты скрыты
LOS.updateSettings({ animations: false });
drainRaf(3, 16);
check('«Анимации: ВЫКЛ» — пакеты скрыты',
  svg.querySelectorAll('.packet').filter((p) => p.style.display !== 'none').length === 0);
LOS.updateSettings({ animations: true });
drainRaf(5, 16);
check('пакеты видны при анимациях ВКЛ',
  svg.querySelectorAll('.packet').filter((p) => p.style.display !== 'none').length > 0);
// Камера: fit
const camBefore = LOS.map.getCamera();
LOS.map.fitAll();
const camAfter = LOS.map.getCamera();
check('fitAll меняет камеру', camBefore.z !== camAfter.z || camBefore.x !== camAfter.x);
LOS.map.fitSubnet('center');
const camFit = LOS.map.getCamera();
const centerSub = W.subnetById['center'];
check('fitSubnet — камера на подсети',
  Math.abs(camFit.x - centerSub.centroid.x) < 200 && Math.abs(camFit.y - centerSub.centroid.y) < 200,
  'x=' + camFit.x + ' y=' + camFit.y + ' vs (' + centerSub.centroid.x + ',' + centerSub.centroid.y + ')');
LOS.resetCamera();
check('resetCamera без ошибок', true);

console.log('\n== Сейв/лоад ==');
try {
  LOS.saveGame(false);
  check('saveGame без ошибок', true);
} catch (e) {
  check('saveGame без ошибок', false, e.message);
}
LOS.newGame();
LOS.loadGame();
check('loadGame восстанавливает 42 узлов', LOS.state.nodes.length === 42, '实际: ' + LOS.state.nodes.length);
check('сейв-версия v4', LOS.state.version === 4);

console.log('\n== Результат ==');
if (failures === 0) console.log('Все проверки пройдены ✓');
else console.log('Провалов: ' + failures);
process.exit(failures === 0 ? 0 : 1);
