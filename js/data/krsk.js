/*
 * krsk.js — данные карты «Красноярск 2.5D» (Этап 6).
 * window.LOS_DATA.krsk — РУЧНЫЕ ЯКОРЯ в координатах «км», origin = Театральная площадь,
 * x → восток, y → север. Стилизация: узнаваемость важнее картографии.
 *
 * Здесь карт-данные; STATIC-конфиг слоя (layerSize/colors/windows) остаётся в
 * window.LOS_DATA.city (gamedata.js), чтобы не ломать city.js. meta — попадает и в
 * LOS_DATA.city.meta (архитектурный якорь, ТЗ 7.3).
 *
 * ЛОГИКА СМЕНЫ NAMES: каждый объект с реальным именем имеет пара «name» (реальное) и
 * «generic» (генерик). Функция LOS.displayName(real, generic) выбирает по тумблеру
 * «Реальные названия» (settings.realNames, default ВКЛ). Река/остров — всегда реальные
 * (географические объекты, не бренды).
 */
(function (global) {
  'use strict';

  var C = global.LOS_DATA.krsk || {};

  // -------------------------------------------------------------------------
  // meta — архитектурный якорь под будущий мир (Этап 10: край → Сибирь → Россия)
  // -------------------------------------------------------------------------
  C.meta = {
    name: 'Красноярск',
    level: 'city',
    parent: 'krasnoyarsk-krai'
  };

  // -------------------------------------------------------------------------
  // Проекция и масштаб
  // -------------------------------------------------------------------------
  C.scale = 200;       // u на 1 км
  C.tilt = 0.78;       // фиксированный наклон (sy = y × tilt), ползунка НЕ делать
  C.origin = { x: 0, y: 0 }; // Театральная площадь

  // Раздел мировых границ (в км). Содержит город-рыбу + реку + контекст.
  C.bounds = { x1: -4.8, y1: -9.0, x2: 3.8, y2: 8.0 };

  // -------------------------------------------------------------------------
  // Енисей (ломаная, ширина 0.55) и Кача (приток, 0.12)
  // -------------------------------------------------------------------------
  C.river = {
    name: 'Енисей',
    generic: 'Река',
    width: 0.55,
    points: [
      [-2, -14], [-1.5, -10], [-1, -6.5], [-0.6, -4], [-0.4, -2.2], [-0.3, -0.8],
      [-0.15, 0.5], [0.05, 1.8], [0.3, 3], [0.6, 4.5], [1, 6.5], [1.5, 9],
      [2.2, 12.5], [3, 16.5]
    ]
  };

  C.tributary = {
    name: 'Кача',
    generic: 'Река',
    width: 0.12,
    points: [
      [-4.5, -6.5], [-3.2, -4.5], [-2, -3], [-1.1, -2], [-0.5, -1.3]
    ]
  };

  // Остров Татышев: эллипс, a — вдоль реки (N-S), b — поперёк
  C.island = {
    name: 'Татышев',
    generic: 'Остров',
    cx: 0.42,
    cy: 3.1,
    a: 1.3,   // вдоль реки
    b: 0.28   // поперёк
  };

  // -------------------------------------------------------------------------
  // Мосты (3 main с relay + пешеходный на Татышев)
  // -------------------------------------------------------------------------
  C.bridges = [
    { id: 'bridge_kommunalny', name: 'Коммунальный', generic: 'Мост 1',
      x1: -0.35, y1: 0.9, x2: 0.55, y2: 1.15, relay: true },
    { id: 'bridge_oktyabrsky', name: 'Октябрьский', generic: 'Мост 2',
      x1: -0.95, y1: -2.6, x2: -0.15, y2: -2.35, relay: true },
    { id: 'bridge_nikolaevsky', name: '4-й Николаевский', generic: 'Мост 3',
      x1: -1.55, y1: -6.3, x2: -0.75, y2: -6.05, relay: true },
    { id: 'bridge_ped_tatishevo', name: 'Пешеходный на Татышев', generic: 'Пешеходный мост',
      x1: -0.1, y1: 1.6, x2: 0.3, y2: 2.4, relay: false }
  ];

  // -------------------------------------------------------------------------
  // 4 игровых сектора (полигоны, «город-рыба» вдоль Енисея)
  // -------------------------------------------------------------------------
  C.sectors = [
    {
      id: 'center', name: 'ЦЕНТР', generic: 'СЕКТОР 1',
      addressName: 'Центр', kindName: 'Центральный район',
      population: 98000, tint: '#211c10', accent: '#ffb020',
      morphology: 'courtyard', bank: 'right',
      polygon: [
        [-0.35, -1.5], [-0.3, -0.8], [-0.15, 0.5], [0.05, 1.8], [0.16, 2.5],
        [1.2, 2.5], [1.2, -1.5]
      ]
    },
    {
      id: 'sovetsky', name: 'СОВЕТСКИЙ', generic: 'СЕКТОР 2',
      addressName: 'Советский р-н', kindName: 'Советский район',
      population: 145000, tint: '#0d1e28', accent: '#29d9ff',
      morphology: 'towers', bank: 'right',
      polygon: [
        [1.2, -7], [1.6, -5], [2.0, -2.5], [2.4, 0], [2.6, 2.5], [2.2, 5],
        [1.2, 6.5], [1.0, 6.5], [0.6, 4.5], [0.3, 3], [0.16, 2.5],
        [1.2, 2.5], [1.2, -1.5], [-0.35, -1.5], [-0.4, -2.2], [-0.6, -4],
        [-1.05, -6]
      ]
    },
    {
      id: 'kirovsky', name: 'КИРОВСКИЙ', generic: 'СЕКТОР 3',
      addressName: 'Кировский р-н', kindName: 'Кировский район',
      population: 62000, tint: '#201115', accent: '#ff3b5c',
      morphology: 'private', bank: 'left',
      polygon: [
        [-2.2, -7], [-1.6, -5], [-1.8, -2], [-1.4, 0], [-0.2, 0],
        [-0.3, -0.8], [-0.4, -2.2], [-0.6, -4], [-1, -6.5], [-1.1, -7]
      ]
    },
    {
      id: 'leninsky', name: 'ЛЕНИНСКИЙ', generic: 'СЕКТОР 4',
      addressName: 'Ленинский р-н', kindName: 'Ленинский район',
      population: 88000, tint: '#10201a', accent: '#00ff9c',
      morphology: 'private', bank: 'left',
      polygon: [
        [-1.4, 0], [-1.2, 2], [-0.8, 4], [0.45, 4], [0.3, 3], [0.05, 1.8],
        [-0.15, 0.5], [-0.2, 0]
      ]
    }
  ];

  // -------------------------------------------------------------------------
  // Неигровые зоны
  // -------------------------------------------------------------------------
  C.zones = [
    {
      id: 'stolby', name: 'СТОЛБЫ', generic: 'ЗОНА А',
      kind: 'hills', polygon: [
        [-4.2, -9.5], [-1.6, -9.5], [-1.9, -7.3], [-3.2, -7.1], [-4.2, -8.2]
      ]
    },
    {
      id: 'tatishevo', name: 'ТАТЫШЕВ', generic: 'ЗОНА Б',
      kind: 'island', island: true
    },
    {
      id: 'promzona', name: 'ПРОМЗОНА', generic: 'ЗОНА В',
      kind: 'industrial', polygon: [
        [-0.9, 4], [0.5, 4], [1.1, 7], [-0.6, 7]
      ]
    }
  ];

  // -------------------------------------------------------------------------
  // Улицы (24): проспекты width 16, остальные 8.
  // Polyline в координатах км. Концы улиц наируют на перекрёстки (общие точки)
  // и на концы мостов — это гарантирует связность дорожного графа.
  // -------------------------------------------------------------------------
  C.streets = [
    // ЦЕНТР (правый берег, центральная полоса)
    { id: 'st_dubrovinskogo', name: 'Дубровинского', generic: 'ул. Северная', sectorId: 'center', width: 8,
      points: [[0.2, -1.3], [0.2, -0.3], [0.2, 0.7]] },
    { id: 'st_karla_marksa', name: 'Карла Маркса', generic: 'ул. Центральная', sectorId: 'center', width: 8,
      points: [[0.75, -1.3], [0.75, -0.3], [0.75, 0.7]] },
    { id: 'st_uritskogo', name: 'Урицкого', generic: 'ул. Ленина', sectorId: 'center', width: 8,
      points: [[1.15, -1.3], [1.15, -0.3], [1.15, 0.7]] },
    { id: 'st_mira', name: 'Мира', generic: 'проспект Главный', sectorId: 'center', width: 16,
      points: [[0.55, 1.15], [0.2, 0.7], [0.2, -1.3]] },
    { id: 'st_kopylova', name: 'Копылова', generic: 'проспект Городской', sectorId: 'center', width: 16,
      points: [[0.2, 0.7], [0.6, 0.7], [1.15, 0.7]] },

    // СОВЕТСКИЙ (правый берег, север + юг)
    { id: 'st_kutuzova', name: 'Кутузова', generic: 'ул. Восточная', sectorId: 'sovetsky', width: 8,
      points: [[-0.15, -2.35], [0.0, -4.5], [0.0, -2.0], [0.0, 0.7], [0.0, 2.5], [0.0, 4.0]] },
    { id: 'st_semafornaya', name: 'Семафорная', generic: 'проспект Транспортный', sectorId: 'sovetsky', width: 16,
      points: [[0.6, -5.5], [0.6, -4.5], [0.6, -2.0], [0.6, 0.7], [0.6, 2.5], [0.6, 4.0], [0.6, 5.5]] },
    { id: 'st_vzletnaya', name: 'Взлётная', generic: 'ул. Авиационная', sectorId: 'sovetsky', width: 8,
      points: [[1.4, -5.5], [1.4, -4.5], [1.4, -2.0], [1.4, 0.7], [1.4, 2.5], [1.4, 4.0], [1.4, 5.5]] },
    { id: 'st_pogranichniki', name: 'Пограничников', generic: 'ул. Пограничная', sectorId: 'sovetsky', width: 8,
      points: [[2.0, -5.5], [2.0, -4.5], [2.0, -2.0], [2.0, 0.7], [2.0, 2.5], [2.0, 4.0], [2.0, 5.5]] },
    { id: 'st_60_oktyabrya', name: '60 лет Октября', generic: 'ул. Октябрьская', sectorId: 'sovetsky', width: 8,
      points: [[-0.75, -6.05], [0.0, -4.5], [0.6, -4.5], [1.4, -4.5], [2.0, -4.5]] },
    { id: 'st_molodokova', name: 'Молокова', generic: 'ул. Молодежная', sectorId: 'sovetsky', width: 8,
      points: [[0.0, -2.0], [0.6, -2.0], [1.4, -2.0], [2.0, -2.0]] },
    { id: 'st_9_maya', name: '9 Мая', generic: 'ул. Парковая', sectorId: 'sovetsky', width: 8,
      points: [[0.0, 0.7], [0.6, 0.7], [1.15, 0.7], [1.4, 0.7], [2.0, 0.7]] },
    { id: 'st_piritnaya', name: 'Пиритная', generic: 'ул. Садовая', sectorId: 'sovetsky', width: 8,
      points: [[0.0, 2.5], [0.6, 2.5], [1.4, 2.5], [2.0, 2.5]] },
    { id: 'st_govorova', name: 'Говорова', generic: 'ул. Университетская', sectorId: 'sovetsky', width: 8,
      points: [[0.0, 4.0], [0.6, 4.0], [1.4, 4.0], [2.0, 4.0]] },
    { id: 'st_pakhnenogo', name: 'Пашенного', generic: 'ул. Луговая', sectorId: 'sovetsky', width: 8,
      points: [[0.0, -5.5], [0.6, -5.5], [1.4, -5.5], [2.0, -5.5]] },

    // КИРОВСКИЙ (левый берег, юг)
    { id: 'st_slobodka', name: 'Слободка', generic: 'ул. Старая', sectorId: 'kirovsky', width: 8,
      points: [[-1.55, -6.3], [-1.5, -3.0], [-1.5, -1.0], [-1.5, 0]] },
    { id: 'st_kazachiya', name: 'Казачья слобода', generic: 'ул. Казачья', sectorId: 'kirovsky', width: 8,
      points: [[-1.0, -6.5], [-1.0, -3.0], [-0.95, -2.6], [-1.0, -1.0], [-1.0, 0]] },
    { id: 'st_zeleonnaya_roshcha', name: 'Зелёная Роща', generic: 'ул. Лесная', sectorId: 'kirovsky', width: 8,
      points: [[-2.0, -3.0], [-1.8, -3.0], [-1.5, -3.0], [-1.0, -3.0]] },
    { id: 'st_akademgorodok', name: 'Академгородок', generic: 'ул. Академическая', sectorId: 'kirovsky', width: 8,
      points: [[-1.8, -1.0], [-1.5, -1.0], [-1.0, -1.0]] },
    { id: 'st_nikolaevka', name: 'Николаевка', generic: 'ул. Южная', sectorId: 'kirovsky', width: 8,
      points: [[-1.8, -6.5], [-1.8, -3.0], [-1.8, -1.0], [-1.8, 0]] },

    // ЛЕНИНСКИЙ (левый берег, север)
    { id: 'st_svobodny', name: 'Свободный', generic: 'ул. Свободы', sectorId: 'leninsky', width: 8,
      points: [[-0.8, 0], [-0.8, 0.5], [-0.8, 2.5], [-0.8, 4]] },
    { id: 'st_77_dbb', name: '77 Добровольческой Бригады', generic: 'ул. Бригады', sectorId: 'leninsky', width: 8,
      points: [[-0.4, 0], [-0.4, 0.5], [-0.4, 2.5], [-0.4, 4]] },
    { id: 'st_preemostnaya', name: 'Предмостная', generic: 'ул. Мостовая', sectorId: 'leninsky', width: 8,
      points: [[-0.8, 0.5], [-0.4, 0.5], [-0.35, 0.9]] },
    { id: 'st_batyrskaya', name: 'Батырская', generic: 'ул. Батырская', sectorId: 'leninsky', width: 8,
      points: [[-0.8, 2.5], [-0.4, 2.5], [-0.1, 1.6]] }
  ];

  // -------------------------------------------------------------------------
  // Ориентиры (иконка + подпись)
  // -------------------------------------------------------------------------
  C.landmarks = [
    { id: 'lm_theatre', name: 'Театральная площадь', generic: 'Центральная площадь', x: 0, y: 0, sectorId: 'center', icon: 'theater' },
    { id: 'lm_eternal_fire', name: 'Вечный огонь', generic: 'Памятник', x: 0.2, y: -0.6, sectorId: 'center', icon: 'fire' },
    { id: 'lm_chapel', name: 'Часовня Параскевы Пятницы', generic: 'Часовня', x: -0.55, y: -1.7, sectorId: 'kirovsky', icon: 'chapel' },
    { id: 'lm_karaulnaya', name: 'Каравульная гора', generic: 'Холм', x: -1.3, y: -3.5, sectorId: 'kirovsky', icon: 'hill' },
    { id: 'lm_rail_station', name: 'Ж/д вокзал', generic: 'Вокзал', x: 0.8, y: -1.3, sectorId: 'center', icon: 'station' },
    { id: 'lm_bkz', name: 'БКЗ', generic: 'ТЭЦ', x: 1.5, y: 1.0, sectorId: 'center', icon: 'power' },
    { id: 'lm_planeta', name: 'ТЦ «Планета»', generic: 'ТЦ «Яркий»', x: 1.9, y: 2.0, sectorId: 'sovetsky', icon: 'mall' },
    { id: 'lm_teletower', name: 'Телебашня', generic: 'Вышка', x: 2.3, y: 4.2, sectorId: 'sovetsky', icon: 'tower' },
    { id: 'lm_airport', name: 'Аэропорт «Северный»', generic: 'Аэропорт', x: 2.9, y: 5.6, sectorId: 'sovetsky', icon: 'airport' },
    { id: 'lm_strelka', name: 'Стрелка', generic: 'Мыс', x: -0.5, y: -1.3, sectorId: 'kirovsky', icon: 'cape' },
    { id: 'lm_pokrovka', name: 'Покровка', generic: ' Район', x: 1.6, y: -2.6, sectorId: 'sovetsky', icon: 'district' },
    { id: 'lm_udachny', name: 'Удачный', generic: 'Район', x: 2.1, y: -4.2, sectorId: 'sovetsky', icon: 'district' },
    { id: 'lm_pakhnenny', name: 'Пашенный', generic: 'Район', x: 1.3, y: -5.2, sectorId: 'sovetsky', icon: 'district' },
    { id: 'lm_solnechny', name: 'Солнечный', generic: 'Район', x: 2.3, y: -3.0, sectorId: 'sovetsky', icon: 'district' },
    { id: 'lm_zelenaya', name: 'Зелёная Роща', generic: 'Парк', x: -1.1, y: 1.4, sectorId: 'kirovsky', icon: 'park' },
    { id: 'lm_akadem', name: 'Академгородок', generic: 'Вуз', x: -0.5, y: 3.5, sectorId: 'leninsky', icon: 'university' },
    { id: 'lm_preemostnaya', name: 'Предмостная', generic: 'Район', x: -0.3, y: 0.5, sectorId: 'leninsky', icon: 'district' },
    { id: 'lm_slobodka', name: 'Слободка', generic: 'Район', x: -1.5, y: -1.0, sectorId: 'kirovsky', icon: 'district' },
    { id: 'lm_kazachiya', name: 'Казачья', generic: 'Район', x: -1.8, y: -3.0, sectorId: 'kirovsky', icon: 'district' },
    { id: 'lm_nikolaevka', name: 'Николаевка', generic: 'Район', x: -1.2, y: -5.0, sectorId: 'kirovsky', icon: 'district' }
  ];

  // -------------------------------------------------------------------------
  // POI-атмосфера (--dim подписи)
  // -------------------------------------------------------------------------
  C.poi = [
    { id: 'poi_pyaterochka', name: 'Пятёрочка', generic: 'Продукты', x: 0.4, y: -0.2, sectorId: 'center' },
    { id: 'poi_komsomolets', name: 'Комсомский', generic: 'Магазин', x: 0.9, y: 0.4, sectorId: 'center' },
    { id: 'poi_krasny_yar', name: 'Красный Яр', generic: 'Кафе', x: 1.3, y: -0.6, sectorId: 'center' },
    { id: 'poi_baton', name: 'Батон', generic: 'Магазин', x: 0.6, y: 1.0, sectorId: 'center' },
    { id: 'poi_sibirskaya', name: 'Сибирская колбаса', generic: 'Колбасный', x: 1.0, y: 1.6, sectorId: 'center' },
    { id: 'poi_slado', name: 'Сладо', generic: 'Кафе', x: 0.3, y: 1.4, sectorId: 'center' },
    { id: 'poi_24chasa', name: '24 часа', generic: 'Кропотка', x: 0.7, y: -1.0, sectorId: 'center' },
    { id: 'poi_pokrovka_shop', name: 'Пятёрочка', generic: 'Продукты', x: 1.6, y: -2.4, sectorId: 'sovetsky' },
    { id: 'poi_vzlet_shop', name: 'Комсомский', generic: 'Магазин', x: 1.4, y: -3.0, sectorId: 'sovetsky' },
    { id: 'poi_solnechny_shop', name: 'Батон', generic: 'Магазин', x: 2.2, y: -3.2, sectorId: 'sovetsky' },
    { id: 'poi_semafor_shop', name: 'Сладо', generic: 'Кафе', x: 0.6, y: 2.6, sectorId: 'sovetsky' },
    { id: 'poi_govorov_shop', name: '24 часа', generic: 'Кропотка', x: 1.4, y: 4.2, sectorId: 'sovetsky' },
    { id: 'poi_slobodka_shop', name: 'Пятёрочка', generic: 'Продукты', x: -1.5, y: -1.2, sectorId: 'kirovsky' },
    { id: 'poi_kazachiya_shop', name: 'Красный Яр', generic: 'Кафе', x: -1.8, y: -3.2, sectorId: 'kirovsky' },
    { id: 'poi_nikolaevka_shop', name: 'Батон', generic: 'Магазин', x: -1.2, y: -5.2, sectorId: 'kirovsky' },
    { id: 'poi_akadem_shop', name: 'Комсомский', generic: 'Магазин', x: -0.5, y: 3.6, sectorId: 'leninsky' },
    { id: 'poi_svobodny_shop', name: 'Сладо', generic: 'Кафе', x: -0.8, y: 2.4, sectorId: 'leninsky' },
    { id: 'poi_preemost_shop', name: '24 часа', generic: 'Кропотка', x: -0.35, y: 0.6, sectorId: 'leninsky' }
  ];

  // -------------------------------------------------------------------------
  // Узлы v3 (40): привязка к ориентирам/секторам.
  // type: home | corp | server | relay. income/capture/detection — из balance
  // (home/corp/server НЕ менять — Этап 7). Relay: income 0, capture 8s, detection +3.
  // -------------------------------------------------------------------------
  C.nodes = [
    // ЦЕНТР (правый берег): 4 home, 3 corp, 1 server
    { type: 'home', sectorId: 'center', x: 0.2, y: -0.3 },
    { type: 'home', sectorId: 'center', x: 0.75, y: -0.3 },
    { type: 'home', sectorId: 'center', x: 0.2, y: 0.7 },
    { type: 'home', sectorId: 'center', x: 0.75, y: 0.7 },
    { type: 'corp', sectorId: 'center', x: 1.15, y: -0.3 },
    { type: 'corp', sectorId: 'center', x: 1.15, y: 0.7 },
    { type: 'corp', sectorId: 'center', x: 0.75, y: 1.2 },
    { type: 'server', sectorId: 'center', x: 1.0, y: 1.5 },

    // СОВЕТСКИЙ (правый берег): 8 home, 5 corp, 3 server
    { type: 'home', sectorId: 'sovetsky', x: 0.0, y: -4.5 },
    { type: 'home', sectorId: 'sovetsky', x: 0.6, y: -4.5 },
    { type: 'home', sectorId: 'sovetsky', x: 1.4, y: -4.5 },
    { type: 'home', sectorId: 'sovetsky', x: 0.0, y: -2.0 },
    { type: 'home', sectorId: 'sovetsky', x: 0.6, y: -2.0 },
    { type: 'home', sectorId: 'sovetsky', x: 1.4, y: 2.5 },
    { type: 'home', sectorId: 'sovetsky', x: 0.6, y: 4.0 },
    { type: 'home', sectorId: 'sovetsky', x: 1.4, y: 4.0 },
    { type: 'corp', sectorId: 'sovetsky', x: 2.0, y: -4.5 },
    { type: 'corp', sectorId: 'sovetsky', x: 2.0, y: -2.0 },
    { type: 'corp', sectorId: 'sovetsky', x: 2.0, y: 0.7 },
    { type: 'corp', sectorId: 'sovetsky', x: 0.0, y: 2.5 },
    { type: 'corp', sectorId: 'sovetsky', x: 1.4, y: 5.5 },
    { type: 'server', sectorId: 'sovetsky', x: 2.0, y: 2.5 },
    { type: 'server', sectorId: 'sovetsky', x: 2.3, y: 4.2 },
    { type: 'server', sectorId: 'sovetsky', x: 2.9, y: 5.6 },

    // КИРОВСКИЙ (левый берег): 7 home
    { type: 'home', sectorId: 'kirovsky', x: -1.5, y: -3.0 },
    { type: 'home', sectorId: 'kirovsky', x: -1.0, y: -3.0 },
    { type: 'home', sectorId: 'kirovsky', x: -1.8, y: -3.0 },
    { type: 'home', sectorId: 'kirovsky', x: -1.5, y: -1.0 },
    { type: 'home', sectorId: 'kirovsky', x: -1.0, y: -1.0 },
    { type: 'home', sectorId: 'kirovsky', x: -1.8, y: -1.0 },
    { type: 'home', sectorId: 'kirovsky', x: -1.5, y: 0 },

    // ЛЕНИНСКИЙ (левый берег): 5 home, 1 corp
    { type: 'home', sectorId: 'leninsky', x: -0.8, y: 0.5 },
    { type: 'home', sectorId: 'leninsky', x: -0.4, y: 0.5 },
    { type: 'home', sectorId: 'leninsky', x: -0.8, y: 2.5 },
    { type: 'home', sectorId: 'leninsky', x: -0.4, y: 2.5 },
    { type: 'home', sectorId: 'leninsky', x: -0.8, y: 4 },
    { type: 'corp', sectorId: 'leninsky', x: -0.4, y: 4 },

    // Relay-мосты (3): на мостах, открывают левый берег
    { type: 'relay', sectorId: null, bank: 'bridge', x: 0.1, y: 1.025 },
    { type: 'relay', sectorId: null, bank: 'bridge', x: -0.55, y: -2.475 },
    { type: 'relay', sectorId: null, bank: 'bridge', x: -1.15, y: -6.175 }
  ];

  global.LOS_DATA.krsk = C;
  // Архитектурный якорь (ТЗ 7.3): есть на static-конфиге, один код для region/oblast/country
  if (global.LOS_DATA.city) global.LOS_DATA.city.meta = C.meta;
})(window);
