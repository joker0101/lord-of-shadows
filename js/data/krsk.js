/*
 * krsk.js — данные сети «Красноярск» (Этап 8: Взгляд червя).
 * window.LOS_DATA.krsk — подсети (hulls), узлы, шлюзы в горизонтальной раскладке.
 *
 * МЕТАФОРА: карта = СЕТЬ глазами червя (DEFCON-стиль). Подсети = районы (реальные
 * имена), узлы = устройства, каналы = рёбра, пакеты = трафик, шлюзы = бывшие мосты.
 * Без зданий/воды/машин/жителей/tilt/экструзии.
 *
 * Система координат (км): x — вдоль разрыва (запад → восток), y — поперёк
 * (верхний кластер = +y, нижний кластер = −y). Между кластерами — горизонтальный
 * «магистральный разрыв» (логическая река) шириной ~1.6 км.
 *
 * Подсети: верхний кластер (правый берег) — ЦЕНТРАЛЬНЫЙ[игра], СОВЕТСКИЙ[игра],
 * ОКТЯБРЬСКИЙ[фон], ЖЕЛЕЗНОДОРОЖНЫЙ[фон]; нижний кластер (левый берег) —
 * КИРОВСКИЙ[игра], ЛЕНИНСКИЙ[игра], СВЕРДЛОВСКИЙ[фон].
 * Gateway-узлы (ромбы) в разрыве открывают нижний кластер.
 *
 * ЛОГИКА СМЕНЫ NAMES: каждый объект имеет пара «name»/«generic».
 * LOS.displayName(real, generic) выбирает по тумблеру «Реальные названия».
 */
(function (global) {
  'use strict';

  var C = global.LOS_DATA.krsk || {};

  // -------------------------------------------------------------------------
  // meta — архитектурный якорь (Этап 7.6, 8): край → Сибирь → Россия
  // -------------------------------------------------------------------------
  C.meta = {
    name: 'Красноярск',
    level: 'city',
    parent: 'krasnoyarsk-krai'
  };

  // -------------------------------------------------------------------------
  // Проекция: сеть в км, без tilt (SVG — вектор, чёткость на любом зуме).
  // -------------------------------------------------------------------------
  C.scale = 200;        // u на 1 км (условно, для адресов/сейва)
  C.origin = { x: 0, y: 0 };
  C.seed = 1995;

  C.idPadLength = 2;
  C.idPadChar = '0';

  // Горизонтальный силуэт сети: ~16 км вдоль разрыва, ~10 км поперёк.
  C.bounds = { x1: -8.5, y1: -5.4, x2: 8.5, y2: 6.0 };

  // -------------------------------------------------------------------------
  // Подсети (7): kind = 'play' (игровая) | 'bg' (фоновая).
  // Hull строится в world.js вокруг узлов подсети (convex hull, скруглённый).
  // -------------------------------------------------------------------------
  C.subnets = [
    // Верхний кластер (правый берег)
    {
      id: 'center', name: 'ЦЕНТРАЛЬНЫЙ', generic: 'ПОДСЕТЬ 1',
      addressName: 'Центральная подсеть', kindName: 'Центральная подсеть',
      population: 98000, tint: '#211c10', accent: '#ffb020',
      kind: 'play', cluster: 'right'
    },
    {
      id: 'sovetsky', name: 'СОВЕТСКИЙ', generic: 'ПОДСЕТЬ 2',
      addressName: 'Советская подсеть', kindName: 'Жилая подсеть',
      population: 145000, tint: '#0d1e28', accent: '#29d9ff',
      kind: 'play', cluster: 'right'
    },
    {
      id: 'oktyabrsky', name: 'ОКТЯБРЬСКИЙ', generic: 'ПОДСЕТЬ',
      addressName: 'Октябрьская подсеть', kindName: 'Фоновая подсеть',
      population: 0, tint: '#161019', accent: '#5a5040',
      kind: 'bg', cluster: 'right'
    },
    {
      id: 'zheldorozhny', name: 'ЖЕЛЕЗНОДОРОЖНЫЙ', generic: 'ПОДСЕТЬ',
      addressName: 'Железнодорожная подсеть', kindName: 'Фоновая подсеть',
      population: 0, tint: '#15160f', accent: '#5a5548',
      kind: 'bg', cluster: 'right'
    },
    // Нижний кластер (левый берег)
    {
      id: 'kirovsky', name: 'КИРОВСКИЙ', generic: 'ПОДСЕТЬ 3',
      addressName: 'Кировская подсеть', kindName: 'Старая подсеть',
      population: 62000, tint: '#201115', accent: '#ff3b5c',
      kind: 'play', cluster: 'left'
    },
    {
      id: 'leninsky', name: 'ЛЕНИНСКИЙ', generic: 'ПОДСЕТЬ 4',
      addressName: 'Ленинская подсеть', kindName: 'Жилая подсеть',
      population: 88000, tint: '#10201a', accent: '#00ff9c',
      kind: 'play', cluster: 'left'
    },
    {
      id: 'sverdlovsky', name: 'СВЕРДЛОВСКИЙ', generic: 'ПОДСЕТЬ',
      addressName: 'Свердловская подсеть', kindName: 'Фоновая подсеть',
      population: 0, tint: '#13181a', accent: '#4a5a5a',
      kind: 'bg', cluster: 'left'
    }
  ];

  // -------------------------------------------------------------------------
  // Узлы (42): home | corp | server | gateway.
  // type: home=круг, corp=квадрат, server=шестиугольник, gateway=ромб (шлюз).
  // Реальные координаты в км. Gateway-узлы лежат в разрыве (y ≈ 0).
  // -------------------------------------------------------------------------
  C.nodes = [
    // ЦЕНТРАЛЬНЫЙ (верхний кластер, правый берег): 4 home, 2 corp, 1 server
    { type: 'home', subnetId: 'center', x: -0.6, y: 4.2 },
    { type: 'home', subnetId: 'center', x: 0.6, y: 4.2 },
    { type: 'home', subnetId: 'center', x: 0.0, y: 3.6 },
    { type: 'home', subnetId: 'center', x: 0.0, y: 5.0 },
    { type: 'corp', subnetId: 'center', x: 1.3, y: 4.0 },
    { type: 'corp', subnetId: 'center', x: -1.3, y: 4.0 },
    { type: 'server', subnetId: 'center', x: 0.0, y: 5.7 },

    // СОВЕТСКИЙ (верхний кластер): 8 home, 4 corp, 2 server
    { type: 'home', subnetId: 'sovetsky', x: 3.4, y: 4.2 },
    { type: 'home', subnetId: 'sovetsky', x: 4.0, y: 4.2 },
    { type: 'home', subnetId: 'sovetsky', x: 4.6, y: 4.2 },
    { type: 'home', subnetId: 'sovetsky', x: 3.4, y: 5.0 },
    { type: 'home', subnetId: 'sovetsky', x: 4.0, y: 5.0 },
    { type: 'home', subnetId: 'sovetsky', x: 4.6, y: 5.0 },
    { type: 'home', subnetId: 'sovetsky', x: 3.4, y: 3.4 },
    { type: 'home', subnetId: 'sovetsky', x: 4.6, y: 3.4 },
    { type: 'corp', subnetId: 'sovetsky', x: 5.3, y: 4.2 },
    { type: 'corp', subnetId: 'sovetsky', x: 5.3, y: 5.0 },
    { type: 'corp', subnetId: 'sovetsky', x: 5.3, y: 3.4 },
    { type: 'corp', subnetId: 'sovetsky', x: 3.4, y: 5.7 },
    { type: 'server', subnetId: 'sovetsky', x: 4.0, y: 5.8 },
    { type: 'server', subnetId: 'sovetsky', x: 5.3, y: 5.8 },

    // ОКТЯБРЬСКИЙ [фон] (верхний кластер): 2 home
    { type: 'home', subnetId: 'oktyabrsky', x: 7.2, y: 3.5 },
    { type: 'home', subnetId: 'oktyabrsky', x: 7.8, y: 3.5 },

    // ЖЕЛЕЗНОДОРОЖНЫЙ [фон] (верхний кластер): 2 home
    { type: 'home', subnetId: 'zheldorozhny', x: -6.3, y: 3.5 },
    { type: 'home', subnetId: 'zheldorozhny', x: -5.7, y: 3.5 },

    // КИРОВСКИЙ (нижний кластер, левый берег): 5 home
    { type: 'home', subnetId: 'kirovsky', x: -3.6, y: -4.0 },
    { type: 'home', subnetId: 'kirovsky', x: -2.4, y: -4.0 },
    { type: 'home', subnetId: 'kirovsky', x: -3.6, y: -3.4 },
    { type: 'home', subnetId: 'kirovsky', x: -2.4, y: -3.4 },
    { type: 'home', subnetId: 'kirovsky', x: -3.0, y: -4.6 },

    // ЛЕНИНСКИЙ (нижний кластер): 6 home, 1 corp
    { type: 'home', subnetId: 'leninsky', x: 1.4, y: -4.0 },
    { type: 'home', subnetId: 'leninsky', x: 2.0, y: -4.0 },
    { type: 'home', subnetId: 'leninsky', x: 2.6, y: -4.0 },
    { type: 'home', subnetId: 'leninsky', x: 1.4, y: -3.4 },
    { type: 'home', subnetId: 'leninsky', x: 2.6, y: -3.4 },
    { type: 'home', subnetId: 'leninsky', x: 2.0, y: -4.6 },
    { type: 'corp', subnetId: 'leninsky', x: 2.9, y: -4.0 },

    // СВЕРДЛОВСКИЙ [фон] (нижний кластер): 2 home
    { type: 'home', subnetId: 'sverdlovsky', x: 5.7, y: -4.0 },
    { type: 'home', subnetId: 'sverdlovsky', x: 6.3, y: -4.0 },

    // Gateway-шлюзы (3): в разрыве (y ≈ 0), открывают нижний кластер
    { type: 'gateway', subnetId: null, bank: 'gap', x: -4.0, y: 0.0 },
    { type: 'gateway', subnetId: null, bank: 'gap', x: 0.0, y: 0.0 },
    { type: 'gateway', subnetId: null, bank: 'gap', x: 4.0, y: 0.0 }
  ];

  // -------------------------------------------------------------------------
  // Ориентиры-топонимы (атмосфера, --dim подписи). Подсети с реальными именами.
  // -------------------------------------------------------------------------
  C.landmarks = [
    { id: 'lm_center', name: 'Центральная подсеть', generic: 'ПОДСЕТЬ 1', x: 0, y: 4.4, subnetId: 'center', icon: 'network' },
    { id: 'lm_sovetsky', name: 'Советская подсеть', generic: 'ПОДСЕТЬ 2', x: 4.0, y: 4.6, subnetId: 'sovetsky', icon: 'network' },
    { id: 'lm_oktyabrsky', name: 'Октябрьская подсеть', generic: 'ПОДСЕТЬ', x: 7.5, y: 3.5, subnetId: 'oktyabrsky', icon: 'network' },
    { id: 'lm_zheldor', name: 'Ж/д подсеть', generic: 'ПОДСЕТЬ', x: -6.0, y: 3.5, subnetId: 'zheldorozhny', icon: 'network' },
    { id: 'lm_kirovsky', name: 'Кировская подсеть', generic: 'ПОДСЕТЬ 3', x: -3.0, y: -4.0, subnetId: 'kirovsky', icon: 'network' },
    { id: 'lm_leninsky', name: 'Ленинская подсеть', generic: 'ПОДСЕТЬ 4', x: 2.0, y: -4.0, subnetId: 'leninsky', icon: 'network' },
    { id: 'lm_sverdlov', name: 'Свердловская подсеть', generic: 'ПОДСЕТЬ', x: 6.0, y: -4.0, subnetId: 'sverdlovsky', icon: 'network' }
  ];

  // POI-атмосфера (атмосферные точки подсетей)
  C.poi = [
    { id: 'poi_p1', name: 'Узел №1', generic: 'Узел', x: -0.6, y: 4.2, subnetId: 'center' },
    { id: 'poi_p2', name: 'Узел №2', generic: 'Узел', x: 4.0, y: 4.2, subnetId: 'sovetsky' },
    { id: 'poi_p3', name: 'Узел №3', generic: 'Узел', x: -3.0, y: -4.0, subnetId: 'kirovsky' },
    { id: 'poi_p4', name: 'Узел №4', generic: 'Узел', x: 2.0, y: -4.0, subnetId: 'leninsky' },
    { id: 'poi_p5', name: 'Узел №5', generic: 'Узел', x: 7.5, y: 3.5, subnetId: 'oktyabrsky' },
    { id: 'poi_p6', name: 'Узел №6', generic: 'Узел', x: -6.0, y: 3.5, subnetId: 'zheldorozhny' },
    { id: 'poi_p7', name: 'Узел №7', generic: 'Узел', x: 6.0, y: -4.0, subnetId: 'sverdlovsky' },
    { id: 'poi_p8', name: 'Шлюз', generic: 'Шлюз', x: 0.0, y: 0.0, subnetId: null }
  ];

  global.LOS_DATA.krsk = C;
  // Архитектурный якорь (Этап 7.6): есть на static-конфиге
  if (global.LOS_DATA.city) global.LOS_DATA.city.meta = C.meta;
})(window);
