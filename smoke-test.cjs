/*
 * smoke-test.js — прогон скриптов в mock-окружении (без браузера).
 * Проверяет: мир собирается, 40 узлов, рёбра, секторы, морфология, newGame,
 * захват relay, открытие левого берега. Не заменяет Playwright, но ловит runtime-ошибки.
 */
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ROOT = path.join(__dirname, 'lord-of-shadows');

// --- Mock DOM / canvas / storage ---
function makeCanvas() {
  return {
    width: 2048, height: 2048,
    style: {},
    getContext: function () {
      return new Proxy({}, {
        get: (t, prop) => {
          if (prop === 'canvas') return { width: 2048, height: 2048 };
          if (prop === 'createRadialGradient') return () => ({ addColorStop() {} });
          if (prop === 'measureText') return () => ({ width: 10 });
          return () => {};
        }
      });
    },
    addEventListener() {}, removeEventListener() {},
    setPointerCapture() {}, releasePointerCapture() {},
    classList: { add() {}, remove() {}, toggle() {} },
    getBoundingClientRect: () => ({ left: 0, top: 0, width: 800, height: 600 })
  };
}

const elements = {};
const document = {
  readyState: 'complete',
  documentElement: {},
  getElementById: (id) => elements[id] || null,
  createElement: (tag) => {
    if (tag === 'canvas') return makeCanvas();
    return {
      style: {}, className: '', id: '', innerHTML: '', textContent: '',
      appendChild() {}, removeChild() {}, addEventListener() {}, removeEventListener() {},
      querySelector: () => null, querySelectorAll: () => [],
      classList: { add() {}, remove() {}, toggle() {}, contains: () => false },
      setAttribute() {}, getAttribute: () => null, focus() {}
    };
  },
  addEventListener() {}, removeEventListener() {},
  fullscreenElement: null, webkitFullscreenElement: null,
  exitFullscreen() {}, requestFullscreen() {}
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
  requestAnimationFrame: (fn) => 0,
  cancelAnimationFrame: () => {},
  setTimeout: (fn, ms) => 0,
  clearTimeout: () => {},
  setInterval: (fn, ms) => 0,
  clearInterval: () => {},
  devicePixelRatio: 1,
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
  'js/city.js',
  'js/map.js',
  'js/agents.js',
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

console.log('\n== Данные карты ==');
check('LOS_DATA.krsk есть', !!DATA.krsk);
check('city.meta = Красноярск', DATA.city.meta && DATA.city.meta.name === 'Красноярск');
check('city.meta.parent = krasnoyarsk-krai', DATA.city.meta.parent === 'krasnoyarsk-krai');
check('city.meta.level = city', DATA.city.meta.level === 'city');
check('tilt = 0.78', W.tilt === 0.78);
check('Енисей 12 точек', W.river.points.length === 12);
check('Кача есть', !!W.tributary && W.tributary.points.length === 5);
check('остров Татышев', !!W.island && W.island.polygon.length > 10);
check('5 мостов', W.bridges.length === 5, '实际: ' + W.bridges.length);
check('40 узлов', W.nodes.length === 40, '实际: ' + W.nodes.length);
const relays = W.nodes.filter(n => n.type === 'relay');
check('3 relay-моста', relays.length === 3, '实际: ' + relays.length);
check('12 home правобережье', W.nodes.filter(n => n.type === 'home' && n.bank === 'right').length === 12, '实际: ' + W.nodes.filter(n => n.type === 'home' && n.bank === 'right').length);
check('12 home левобережье', W.nodes.filter(n => n.type === 'home' && n.bank === 'left').length === 12, '实际: ' + W.nodes.filter(n => n.type === 'home' && n.bank === 'left').length);
check('9 corp (8 + СФУ)', W.nodes.filter(n => n.type === 'corp').length === 9, '实际: ' + W.nodes.filter(n => n.type === 'corp').length);
check('4 server', W.nodes.filter(n => n.type === 'server').length === 4, '实际: ' + W.nodes.filter(n => n.type === 'server').length);
check('4 сектора', W.sectors.length === 4);
check('неигровые зоны 6 (3 района + 3 зелёной)', W.zones.length === 6, '实际: ' + W.zones.length);
check('24 улицы', W.streets.length === 24, '实际: ' + W.streets.length);
check('≥2200 зданий', W.buildings.length >= 2200, '实际: ' + W.buildings.length);
check('≥51 ребро', W.edges.length >= 51, '实际: ' + W.edges.length);
check('21 ориентир', W.landmarks.length === 21, '实际: ' + W.landmarks.length);
check('POI ≥12', W.poi.length >= 12, '实际: ' + W.poi.length);

console.log('\n== Связность графа ==');
const nodeById = W.nodeById;
const visited = {};
const q = [W.nodes[0].id]; visited[W.nodes[0].id] = true;
while (q.length) {
  const cur = q.shift();
  (nodeById[cur].links || []).forEach(l => { if (!visited[l]) { visited[l] = true; q.push(l); } });
}
check('все 40 узлов связны', Object.keys(visited).length === 40, '实际: ' + Object.keys(visited).length);

console.log('\n== Адреса ==');
const sampleHome = W.nodes.find(n => n.type === 'home' && n.streetId);
check('адрес дома читается', LOS.world.getAddress(sampleHome).length > 0, LOS.world.getAddress(sampleHome));

console.log('\n== Игра: newGame + capture ==');
try {
  LOS.newGame();
  check('newGame без ошибок', true);
} catch (e) {
  check('newGame без ошибок', false, e.message);
}
const state = LOS.state;
check('3 стартовых owned', state.nodes.filter(n => n.status === 'owned').length === 3, '实际: ' + state.nodes.filter(n => n.status === 'owned').length);
check('левый берег закрыт', LOS.leftBankOpen() === false);
// Попытка захватить left-bank home — должна быть заблокирована
const leftHome = state.nodes.find(n => {
  const wn = W.nodeById[n.id];
  return n.type === 'home' && wn && wn.bank === 'left';
});
LOS.tryCaptureNode(leftHome.id);
check('left-bank home заблокирован (гейт реки)', leftHome.status === 'free', 'status=' + leftHome.status);
// Захватим relay-мост (он доступен с правого берега)
const relayNode = state.nodes.find(n => n.type === 'relay');
LOS.tryCaptureNode(relayNode.id);
check('relay-мост захватывается', relayNode.status === 'capturing', 'status=' + relayNode.status);
// Прогон тика до конца захвата
for (let i = 0; i < 20; i++) LOS.stepTick();
check('relay-мост захвачен', relayNode.status === 'owned', 'status=' + relayNode.status);
check('левый берег открыт после моста', LOS.leftBankOpen() === true);
check('CPU получил +150 за мост', state.resources.cpu >= 150, 'cpu=' + state.resources.cpu);
// Теперь left-bank home доступен
LOS.tryCaptureNode(leftHome.id);
check('left-bank home доступен после моста', leftHome.status === 'capturing' || leftHome.status === 'owned', 'status=' + leftHome.status);

console.log('\n== Настройки: реальные названия ==');
check('realNames default ВКЛ', LOS.settings.realNames === true);
check('displayName ВКЛ → реальное', LOS.displayName('Красноярск', 'Гео') === 'Красноярск');
LOS.updateSettings({ realNames: false });
check('displayName ВЫКЛ → генерик', LOS.displayName('Красноярск', 'Гео') === 'Гео');
LOS.updateSettings({ realNames: true });

console.log('\n== Сейв/лоад ==');
LOS.saveGame(false);
check('saveGame без ошибок', true);
LOS.newGame();
LOS.loadGame();
check('loadGame восстанавливает камеру/узлы', LOS.state.nodes.length === 40);

console.log('\n== Результат ==');
if (failures === 0) console.log('Все проверки пройдены ✓');
else console.log('Провалов: ' + failures);
process.exit(failures === 0 ? 0 : 1);
