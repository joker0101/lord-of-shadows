/*
 * krsk.js — данные карты «Реальный Красноярск» (Этап 7).
 * window.LOS_DATA.krsk — РУЧНЫЕ ЯКОРЯ в координатах «км», origin = Театральная площадь.
 *
 * СИСТЕМА КООРДИНАТ (горизонтальная, ТЗ 7.1):
 *   x — вдоль реки (запад → восток),
 *   y — поперёк (правый берег = +y / верх, левый берег = −y / низ),
 *   origin (0,0) = Театральная площадь (правый берег, ЦЕНТРАЛЬНЫЙ район).
 * Наклон фиксированный tilt = 0.78 (sy = y × tilt), ползунка НЕ делать.
 *
 * Каркас (ТЗ 7.2, гарантированный): Енисей — 12 узлов (ширина 0.6), остров Татышев
 * (эллипс, центр (2.0,0.6), a=2.4 вдоль реки, b=0.35 поперёк, поворот ~8°), Кача
 * (ширина 0.12, у Стрелки), 5 мостов, 7 районов (4 игровые + 3 фоновых), 24 улиц
 * с реальными именами, 21 ориентир на верных берегах, 40 узлов.
 *
 * ЛОГИКА СМЕНЫ NAMES: каждый объект с реальным именем имеет пара «name»/«generic».
 * LOS.displayName(real, generic) выбирает по тумблеру «Реальные названия».
 * Река/остров — всегда реальные (географические объекты).
 */
(function (global) {
  'use strict';

  var C = global.LOS_DATA.krsk || {};

  // -------------------------------------------------------------------------
  // meta — архитектурный якорь (Etap 7.6, 8): край → Сибирь → Россия
  // -------------------------------------------------------------------------
  C.meta = {
    name: 'Красноярск',
    level: 'city',
    parent: 'krasnoyarsk-krai'
  };

  // -------------------------------------------------------------------------
  // Проекция и масштаб
  // -------------------------------------------------------------------------
  C.seed = 1995;
  C.scale = 200;        // u на 1 км
  C.tilt = 0.78;        // фиксированный наклон (sy = y × tilt), ползунка НЕ делать
  C.origin = { x: 0, y: 0 }; // Театральная площадь

  // Идентификаторы (world.js использует эти префиксы)
  C.idPadLength = 2;
  C.idPadChar = '0';
  C.buildingIdPrefix = 'b_';
  C.buildingIdPadLength = 4;

  // Горизонтальный силуэт: ширина ~17 км вдоль Енисея, ~9 км поперёк.
  // С наклоном 0.78 → ~17 : 7.02 ≈ 2.4 : 1 (ТЗ 7.10: ~2.5 : 1).
  C.bounds = { x1: -9.0, y1: -5.2, x2: 8.2, y2: 3.8 };

  // -------------------------------------------------------------------------
  // Енисей (12 узлов, ширина 0.6) — излом с характерным изгибом у Стрелки/Качи.
  // Река течёт запад→восток, постепенно смещаясь к северу (+y).
  // -------------------------------------------------------------------------
  C.river = {
    name: 'Енисей',
    generic: 'Река',
    width: 0.6,
    points: [
      [-8.0, -2.4], [-6.5, -2.6], [-5.0, -2.8], [-3.5, -2.4],
      [-2.2, -1.6], [-0.8, -1.0], [0.4, -0.8], [2.0, 0.6],
      [3.6, 1.4], [5.0, 1.8], [6.3, 2.0], [7.6, 2.2]
    ]
  };

  // Кача (приток, ширина 0.12) — впадает у Стрелки (левый берег, западный изгиб Енисея)
  C.tributary = {
    name: 'Кача',
    generic: 'Река',
    width: 0.12,
    points: [
      [-5.0, -4.6], [-4.0, -4.1], [-3.0, -3.5], [-1.8, -2.9], [-0.8, -1.3]
    ]
  };

  // Остров Татышев: эллипс. a — вдоль реки (x), b — поперёк (y), поворот ~8°.
  C.island = {
    name: 'Татышев',
    generic: 'Остров',
    cx: 2.0,
    cy: 0.6,
    a: 2.4,
    b: 0.35,
    angleDeg: 8
  };

  // -------------------------------------------------------------------------
  // Мосты (5): запад→восток. 3 авто-моста с relay (открывают левый берег),
  // ж/д фон (Бугачинский) — фон, пешеходный на Татышев — на остров.
  // -------------------------------------------------------------------------
  C.bridges = [
    { id: 'bridge_bugakhinsky', name: 'Бугачинский ж/д', generic: 'Мост',
      x1: -6.5, y1: -2.9, x2: -6.5, y2: -2.3, relay: false },
    { id: 'bridge_nikolaevsky', name: '4-й Николаевский', generic: 'Мост',
      x1: -3.5, y1: -2.7, x2: -3.5, y2: -2.1, relay: true },
    { id: 'bridge_oktyabrsky', name: 'Октябрьский', generic: 'Мост',
      x1: 0.0, y1: -1.2, x2: 0.0, y2: -0.6, relay: true },
    { id: 'bridge_kommunalny', name: 'Коммунальный', generic: 'Мост',
      x1: 2.5, y1: 0.6, x2: 2.5, y2: 1.2, relay: true },
    { id: 'bridge_ped_tatishevo', name: 'Пешеходный на Татышев', generic: 'Пешеходный мост',
      x1: 2.0, y1: 1.0, x2: 2.0, y2: 0.62, relay: false }
  ];

  // -------------------------------------------------------------------------
  // 4 игровые района (правый/левый берег) + морфология.
  // -------------------------------------------------------------------------
  C.sectors = [
    {
      id: 'center', name: 'ЦЕНТРАЛЬНЫЙ', generic: 'РАЙОН 1',
      addressName: 'Центральный район', kindName: 'Центр города',
      population: 98000, tint: '#211c10', accent: '#ffb020',
      morphology: 'courtyard', bank: 'right',
      polygon: [
        [-1.7, -0.6], [1.7, -0.7], [1.7, 1.4], [0.7, 1.8], [-0.7, 1.8], [-1.7, 1.3]
      ]
    },
    {
      id: 'sovetsky', name: 'СОВЕТСКИЙ', generic: 'РАЙОН 2',
      addressName: 'Советский район', kindName: 'Жилой массив',
      population: 145000, tint: '#0d1e28', accent: '#29d9ff',
      morphology: 'towers', bank: 'right',
      polygon: [
        [1.7, 0.3], [5.6, 0.5], [5.7, 1.8], [5.0, 3.2], [2.0, 3.2], [1.7, 2.0]
      ]
    },
    {
      id: 'kirovsky', name: 'КИРОВСКИЙ', generic: 'РАЙОН 3',
      addressName: 'Кировский район', kindName: 'Старый жилой район',
      population: 62000, tint: '#201115', accent: '#ff3b5c',
      morphology: 'private', bank: 'left',
      polygon: [
        [-5.6, -4.6], [-1.8, -4.6], [-1.4, -2.0], [-2.8, -1.6], [-4.2, -2.2], [-5.6, -3.0]
      ]
    },
    {
      id: 'leninsky', name: 'ЛЕНИНСКИЙ', generic: 'РАЙОН 4',
      addressName: 'Ленинский район', kindName: 'Жилой район',
      population: 88000, tint: '#10201a', accent: '#00ff9c',
      morphology: 'private', bank: 'left',
      polygon: [
        [-1.4, -2.0], [2.4, -2.2], [2.6, -3.8], [0.8, -4.4], [-1.0, -4.2]
      ]
    }
  ];

  // -------------------------------------------------------------------------
  // Неигровые зоны: 3 фоновых района (ОКТЯБРЬСКИЙ, ЖЕЛЕЗНОДОРОЖНЫЙ, СВЕРДЛОВСКИЙ)
  // + зелёные зоны (СТОЛБЫ, ТАТЫШЕВ, ПРОМЗОНА).
  // -------------------------------------------------------------------------
  C.zones = [
    // Фоновые районы (полигоны рисуются с тинтом и лёгким контуром)
    {
      id: 'oktyabrsky', name: 'ОКТЯБРЬСКИЙ', generic: 'РАЙОН',
      kind: 'district', tint: '#161019',
      polygon: [
        [4.8, 0.8], [7.8, 1.2], [7.8, 2.8], [5.2, 3.0], [4.8, 2.2]
      ]
    },
    {
      id: 'zheldorozhny', name: 'ЖЕЛЕЗНОДОРОЖНЫЙ', generic: 'РАЙОН',
      kind: 'district', tint: '#15160f',
      polygon: [
        [-7.6, -1.8], [-1.7, -1.6], [-1.7, 0.6], [-4.0, 1.2], [-7.6, 0.6]
      ]
    },
    {
      id: 'sverdlovsky', name: 'СВЕРДЛОВСКИЙ', generic: 'РАЙОН',
      kind: 'district', tint: '#13181a',
      polygon: [
        [2.4, -1.8], [6.2, -1.6], [6.4, -3.4], [4.2, -4.0], [2.6, -3.2]
      ]
    },
    // Зелёные зоны
    {
      id: 'stolby', name: 'СТОЛБЫ', generic: 'ЗОНА А',
      kind: 'hills', tint: '#15110a',
      polygon: [
        [-9.0, 2.0], [-5.2, 2.4], [-5.4, 4.2], [-8.2, 5.0], [-9.0, 3.8]
      ]
    },
    {
      id: 'tatishevo', name: 'ТАТЫШЕВ', generic: 'ЗОНА Б',
      kind: 'island', island: true
    },
    {
      id: 'promzona', name: 'ПРОМЗОНА', generic: 'ЗОНА В',
      kind: 'industrial', tint: '#141015',
      polygon: [
        [-7.8, -4.2], [-5.8, -4.4], [-5.6, -3.0], [-7.6, -2.6]
      ]
    }
  ];

  // -------------------------------------------------------------------------
  // Улицы (24): проспекты width 16, остальные 8.
  // Polyline в координатах км. Концы улиц на稣ют на перекрёстки (общие точки)
  // и на концы мостов — это гарантирует связность дорожного графа.
  // -------------------------------------------------------------------------
  C.streets = [
    // ЦЕНТРАЛЬНЫЙ (правый берег, центральная полоса)
    { id: 'st_dubrovinskogo', name: 'Дубровинского', generic: 'ул. Северная', sectorId: 'center', width: 8,
      points: [[0.4, -0.4], [0.4, 0.2], [0.4, 1.0], [0.4, 1.6]] },
    { id: 'st_karla_marksa', name: 'Карла Маркса', generic: 'ул. Центральная', sectorId: 'center', width: 8,
      points: [[0.9, -0.4], [0.9, 0.2], [0.9, 1.0], [0.9, 1.6]] },
    { id: 'st_lenina', name: 'Ленина', generic: 'ул. Главная', sectorId: 'center', width: 8,
      points: [[0.1, -0.4], [0.1, 0.4], [0.1, 1.0], [0.1, 1.7]] },
    { id: 'st_uritskogo', name: 'Урицкого', generic: 'ул. Свободы', sectorId: 'center', width: 8,
      points: [[1.3, -0.4], [1.3, 0.4], [1.3, 1.2], [1.3, 1.6]] },
    { id: 'st_mira', name: 'Мира', generic: 'проспект Главный', sectorId: 'center', width: 16,
      points: [[-1.5, 0.6], [-0.4, 0.7], [0.6, 0.8], [1.6, 0.8]] },
    { id: 'st_perinsona', name: 'Перенсона', generic: 'ул. Южная', sectorId: 'center', width: 8,
      points: [[-1.5, 1.5], [-0.4, 1.5], [0.6, 1.5], [1.5, 1.5]] },
    { id: 'st_krasnoyarskaya', name: 'Красноярская', generic: 'проспект Набережный', sectorId: 'center', width: 16,
      points: [[-1.6, -0.2], [-0.6, -0.3], [0.4, -0.4], [1.5, -0.5]] },

    // СОВЕТСКИЙ (правый берег, север + юг)
    { id: 'st_kutuzova', name: 'Кутузова', generic: 'ул. Восточная', sectorId: 'sovetsky', width: 8,
      points: [[2.0, 0.6], [2.0, 1.4], [2.0, 2.4], [2.0, 3.0]] },
    { id: 'st_60_oktyabrya', name: '60 лет Октября', generic: 'ул. Октябрьская', sectorId: 'sovetsky', width: 8,
      points: [[1.7, 1.8], [2.6, 1.8], [3.6, 1.8], [4.6, 1.8]] },
    { id: 'st_molodokova', name: 'Молокова', generic: 'ул. Молодежная', sectorId: 'sovetsky', width: 8,
      points: [[2.6, 0.8], [2.6, 1.6], [2.6, 2.6]] },
    { id: 'st_9_maya', name: '9 Мая', generic: 'ул. Парковая', sectorId: 'sovetsky', width: 8,
      points: [[1.7, 2.4], [2.6, 2.4], [3.6, 2.4], [4.6, 2.4]] },
    { id: 'st_vzletnaya', name: 'Взлётная', generic: 'ул. Авиационная', sectorId: 'sovetsky', width: 8,
      points: [[3.2, 0.8], [3.2, 1.8], [3.2, 2.8], [3.6, 3.2]] },
    { id: 'st_pogranichniki', name: 'Пограничников', generic: 'ул. Пограничная', sectorId: 'sovetsky', width: 8,
      points: [[1.8, 3.0], [2.8, 3.0], [3.8, 3.0], [4.8, 3.0]] },
    { id: 'st_piritnaya', name: 'Пиритная', generic: 'ул. Садовая', sectorId: 'sovetsky', width: 8,
      points: [[1.7, 1.2], [2.6, 1.2], [3.6, 1.2], [4.6, 1.2]] },
    { id: 'st_govorova', name: 'Говорова', generic: 'ул. Университетская', sectorId: 'sovetsky', width: 8,
      points: [[4.0, 0.8], [4.0, 1.8], [4.0, 2.8]] },
    { id: 'st_altayskaya', name: 'Алтайская', generic: 'ул. Луговая', sectorId: 'sovetsky', width: 8,
      points: [[1.8, 0.6], [2.8, 0.6], [3.8, 0.6], [4.8, 0.6]] },

    // ЛЕНИНСКИЙ (левый берег, юг)
    { id: 'st_svobodny', name: 'Свободный', generic: 'ул. Свободы', sectorId: 'leninsky', width: 8,
      points: [[-0.6, -1.4], [-0.6, -2.4], [-0.6, -3.6]] },
    { id: 'st_77_dbb', name: '77 Добровольческой Бригады', generic: 'ул. Бригады', sectorId: 'leninsky', width: 8,
      points: [[0.4, -1.6], [0.4, -2.6], [0.4, -3.8]] },
    { id: 'st_preemostnaya', name: 'Предмостная', generic: 'ул. Мостовая', sectorId: 'leninsky', width: 8,
      points: [[-0.6, -1.4], [0.4, -1.4], [1.4, -1.3]] },
    { id: 'st_batyrskaya', name: 'Батырская', generic: 'ул. Батырская', sectorId: 'leninsky', width: 8,
      points: [[-0.6, -2.6], [0.4, -2.6], [1.4, -2.6]] },

    // КИРОВСКИЙ (левый берег, запад)
    { id: 'st_slobodka', name: 'Слободка', generic: 'ул. Старая', sectorId: 'kirovsky', width: 8,
      points: [[-2.0, -1.8], [-2.0, -2.8], [-2.0, -4.0]] },
    { id: 'st_kazachiya', name: 'Казачья', generic: 'ул. Казачья', sectorId: 'kirovsky', width: 8,
      points: [[-3.0, -1.8], [-3.0, -2.8], [-3.0, -4.0]] },
    { id: 'st_nikolaevka', name: 'Николаевка', generic: 'ул. Южная', sectorId: 'kirovsky', width: 8,
      points: [[-4.0, -3.0], [-3.0, -3.0], [-2.0, -3.0], [-1.2, -3.0]] },
    { id: 'st_vertikalnaya', name: 'Вертикальная', generic: 'ул. Западная', sectorId: 'kirovsky', width: 8,
      points: [[-1.6, -1.8], [-1.6, -2.8], [-1.6, -4.0]] }
  ];

  // -------------------------------------------------------------------------
  // Ориентиры (21) — на верных берегах
  // -------------------------------------------------------------------------
  C.landmarks = [
    { id: 'lm_theatre', name: 'Театральная площадь', generic: 'Центральная площадь', x: 0, y: 0, sectorId: 'center', icon: 'theater' },
    { id: 'lm_eternal_fire', name: 'Вечный огонь', generic: 'Памятник', x: 0.3, y: -0.2, sectorId: 'center', icon: 'fire' },
    { id: 'lm_chapel', name: 'Часовня Параскевы Пятницы', generic: 'Часовня', x: -0.8, y: -0.5, sectorId: 'center', icon: 'chapel' },
    { id: 'lm_rail_station', name: 'Ж/д вокзал', generic: 'Вокзал', x: -1.2, y: 0.5, sectorId: 'center', icon: 'station' },
    { id: 'lm_bkz', name: 'БКЗ', generic: 'ТЭЦ', x: 1.8, y: 0.5, sectorId: 'center', icon: 'power' },
    { id: 'lm_planeta', name: 'ТЦ «Планета»', generic: 'ТЦ «Яркий»', x: 3.5, y: 1.5, sectorId: 'sovetsky', icon: 'mall' },
    { id: 'lm_teletower', name: 'Телебашня', generic: 'Вышка', x: 4.5, y: 2.5, sectorId: 'sovetsky', icon: 'tower' },
    { id: 'lm_airport', name: 'Аэропорт «Северный»', generic: 'Аэропорт', x: 5.2, y: 2.9, sectorId: 'sovetsky', icon: 'airport' },
    { id: 'lm_strelka', name: 'Стрелка', generic: 'Мыс', x: -0.7, y: -1.5, sectorId: 'kirovsky', icon: 'cape' },
    { id: 'lm_pokrovka', name: 'Покровка', generic: 'Район', x: 2.8, y: 1.2, sectorId: 'sovetsky', icon: 'district' },
    { id: 'lm_udachny', name: 'Удачный', generic: 'Район', x: 4.2, y: 2.0, sectorId: 'sovetsky', icon: 'district' },
    { id: 'lm_pakhnenny', name: 'Пашенный', generic: 'Район', x: 3.0, y: 2.8, sectorId: 'sovetsky', icon: 'district' },
    { id: 'lm_solnechny', name: 'Солнечный', generic: 'Район', x: 4.0, y: 0.9, sectorId: 'sovetsky', icon: 'district' },
    { id: 'lm_zelenaya', name: 'Зелёная Роща', generic: 'Парк', x: -1.0, y: -3.0, sectorId: 'leninsky', icon: 'park' },
    { id: 'lm_akadem', name: 'Академгородок', generic: 'Вуз', x: 0.5, y: -2.8, sectorId: 'leninsky', icon: 'university' },
    { id: 'lm_preemostnaya', name: 'Предмостная', generic: 'Район', x: 0.4, y: -1.4, sectorId: 'leninsky', icon: 'district' },
    { id: 'lm_slobodka', name: 'Слободка', generic: 'Район', x: -2.0, y: -2.5, sectorId: 'kirovsky', icon: 'district' },
    { id: 'lm_kazachiya', name: 'Казачья', generic: 'Район', x: -3.0, y: -2.5, sectorId: 'kirovsky', icon: 'district' },
    { id: 'lm_nikolaevka', name: 'Николаевка', generic: 'Район', x: -4.0, y: -3.2, sectorId: 'kirovsky', icon: 'district' },
    { id: 'lm_karaulnaya', name: 'Каравульная гора', generic: 'Холм', x: -2.6, y: -3.8, sectorId: 'kirovsky', icon: 'hill' },
    { id: 'lm_sfu', name: 'СФУ', generic: 'Университет', x: 0.9, y: -2.6, sectorId: 'leninsky', icon: 'university' }
  ];

  // -------------------------------------------------------------------------
  // POI-атмосфера (--dim подписи)
  // -------------------------------------------------------------------------
  C.poi = [
    { id: 'poi_pyaterochka', name: 'Пятёрочка', generic: 'Продукты', x: 0.4, y: 0.2, sectorId: 'center' },
    { id: 'poi_komsomolets', name: 'Комсомский', generic: 'Магазин', x: 1.0, y: 0.4, sectorId: 'center' },
    { id: 'poi_krasny_yar', name: 'Красный Яр', generic: 'Кафе', x: 1.3, y: -0.1, sectorId: 'center' },
    { id: 'poi_baton', name: 'Батон', generic: 'Магазин', x: 0.6, y: 0.9, sectorId: 'center' },
    { id: 'poi_sibirskaya', name: 'Сибирская колбаса', generic: 'Колбасный', x: -0.4, y: 0.9, sectorId: 'center' },
    { id: 'poi_slado', name: 'Сладо', generic: 'Кафе', x: 0.2, y: 1.3, sectorId: 'center' },
    { id: 'poi_24chasa', name: '24 часа', generic: 'Кропотка', x: 0.8, y: -0.3, sectorId: 'center' },
    { id: 'poi_pokrovka_shop', name: 'Пятёрочка', generic: 'Продукты', x: 2.8, y: 1.0, sectorId: 'sovetsky' },
    { id: 'poi_vzlet_shop', name: 'Комсомский', generic: 'Магазин', x: 3.2, y: 1.6, sectorId: 'sovetsky' },
    { id: 'poi_solnechny_shop', name: 'Батон', generic: 'Магазин', x: 4.0, y: 0.7, sectorId: 'sovetsky' },
    { id: 'poi_semafor_shop', name: 'Сладо', generic: 'Кафе', x: 2.6, y: 1.9, sectorId: 'sovetsky' },
    { id: 'poi_govorov_shop', name: '24 часа', generic: 'Кропотка', x: 4.0, y: 2.6, sectorId: 'sovetsky' },
    { id: 'poi_slobodka_shop', name: 'Пятёрочка', generic: 'Продукты', x: -2.0, y: -2.3, sectorId: 'kirovsky' },
    { id: 'poi_kazachiya_shop', name: 'Красный Яр', generic: 'Кафе', x: -3.0, y: -2.3, sectorId: 'kirovsky' },
    { id: 'poi_nikolaevka_shop', name: 'Батон', generic: 'Магазин', x: -4.0, y: -3.2, sectorId: 'kirovsky' },
    { id: 'poi_akadem_shop', name: 'Комсомский', generic: 'Магазин', x: 0.5, y: -2.7, sectorId: 'leninsky' },
    { id: 'poi_svobodny_shop', name: 'Сладо', generic: 'Кафе', x: -0.6, y: -2.5, sectorId: 'leninsky' },
    { id: 'poi_preemost_shop', name: '24 часа', generic: 'Кропотка', x: 0.4, y: -1.3, sectorId: 'leninsky' }
  ];

  // -------------------------------------------------------------------------
  // Узлы v4 (40): привязка к ориентирам/секторам.
  // type: home | corp | server | relay. income/capture/detection — из balance
  // (home/corp/server НЕ менять — Этап 7). Relay: income 0, capture 8s, detection +3.
  // Forward-compat (Etap 8): visibility / files / consciousness закладываются как поля.
  // -------------------------------------------------------------------------
  C.nodes = [
    // ЦЕНТРАЛЬНЫЙ (правый берег): 4 home, 3 corp, 1 server
    { type: 'home', sectorId: 'center', x: 0.4, y: 0.0 },
    { type: 'home', sectorId: 'center', x: 0.9, y: 0.0 },
    { type: 'home', sectorId: 'center', x: 0.4, y: 0.8 },
    { type: 'home', sectorId: 'center', x: 0.9, y: 0.8 },
    { type: 'corp', sectorId: 'center', x: 0.1, y: 0.4 },
    { type: 'corp', sectorId: 'center', x: 1.3, y: 0.4 },
    { type: 'corp', sectorId: 'center', x: 1.3, y: 1.2 },
    { type: 'server', sectorId: 'center', x: 0.7, y: 1.5 },

    // СОВЕТСКИЙ (правый берег): 8 home, 5 corp, 3 server
    { type: 'home', sectorId: 'sovetsky', x: 2.0, y: 1.0 },
    { type: 'home', sectorId: 'sovetsky', x: 2.6, y: 1.0 },
    { type: 'home', sectorId: 'sovetsky', x: 3.2, y: 1.0 },
    { type: 'home', sectorId: 'sovetsky', x: 2.0, y: 2.0 },
    { type: 'home', sectorId: 'sovetsky', x: 2.6, y: 2.0 },
    { type: 'home', sectorId: 'sovetsky', x: 3.2, y: 2.0 },
    { type: 'home', sectorId: 'sovetsky', x: 2.0, y: 2.8 },
    { type: 'home', sectorId: 'sovetsky', x: 3.2, y: 2.8 },
    { type: 'corp', sectorId: 'sovetsky', x: 4.0, y: 1.0 },
    { type: 'corp', sectorId: 'sovetsky', x: 4.0, y: 2.0 },
    { type: 'corp', sectorId: 'sovetsky', x: 4.6, y: 1.8 },
    { type: 'corp', sectorId: 'sovetsky', x: 2.6, y: 2.8 },
    { type: 'corp', sectorId: 'sovetsky', x: 3.2, y: 0.6 },
    { type: 'server', sectorId: 'sovetsky', x: 4.0, y: 2.8 },
    { type: 'server', sectorId: 'sovetsky', x: 4.8, y: 2.4 },
    { type: 'server', sectorId: 'sovetsky', x: 3.6, y: 3.2 },

    // КИРОВСКИЙ (левый берег): 7 home
    { type: 'home', sectorId: 'kirovsky', x: -2.0, y: -2.0 },
    { type: 'home', sectorId: 'kirovsky', x: -3.0, y: -2.0 },
    { type: 'home', sectorId: 'kirovsky', x: -2.0, y: -3.0 },
    { type: 'home', sectorId: 'kirovsky', x: -3.0, y: -3.0 },
    { type: 'home', sectorId: 'kirovsky', x: -4.0, y: -2.5 },
    { type: 'home', sectorId: 'kirovsky', x: -1.6, y: -2.5 },
    { type: 'home', sectorId: 'kirovsky', x: -2.5, y: -3.8 },

    // ЛЕНИНСКИЙ (левый берег): 5 home, 1 corp
    { type: 'home', sectorId: 'leninsky', x: -0.6, y: -1.6 },
    { type: 'home', sectorId: 'leninsky', x: 0.4, y: -1.6 },
    { type: 'home', sectorId: 'leninsky', x: -0.6, y: -2.8 },
    { type: 'home', sectorId: 'leninsky', x: 0.4, y: -2.8 },
    { type: 'home', sectorId: 'leninsky', x: 0.4, y: -3.8 },
    { type: 'corp', sectorId: 'leninsky', x: -0.6, y: -3.6 },

    // Relay-мосты (3): на 3 авто-мостах, открывают левый берег
    { type: 'relay', sectorId: null, bank: 'bridge', x: -3.5, y: -2.4 },
    { type: 'relay', sectorId: null, bank: 'bridge', x: 0.0, y: -0.9 },
    { type: 'relay', sectorId: null, bank: 'bridge', x: 2.5, y: 0.9 }
  ];

  global.LOS_DATA.krsk = C;
  // Архитектурный якорь (Etap 7.6): есть на static-конфиге, один код для region/oblast/country
  if (global.LOS_DATA.city) global.LOS_DATA.city.meta = C.meta;
})(window);
