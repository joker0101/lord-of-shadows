/*
 * gamedata.js — все данные игры «Lord of Shadows.exe» (Этап 4: Карта в стиле Plague Inc.).
 * Данные плотного города v2 (непрямоугольные районы, река, мосты, кольцевой/радиальные
 * проспекты, сетка улиц 140u, кварталы с застройкой/парками/парковками/площадями),
 * 40 узлов и рёбра графа, новостная лента, карточка района, камера, LOD, баланс и тексты.
 */
(function (global) {
  'use strict';

  global.LOS_DATA = {
    meta: {
      title: 'Lord of Shadows.exe',
      logo: 'LORD OF SHADOWS.EXE',
      slogan: '«Станьте тем, кого опасаются даже в офлайне»',
      versionLine: 'prototype v0.4 · этап 4: плотный город и сеть'
    },

    storageKey: 'lord_of_shadows_settings_v1',
    saveKey: 'lord_of_shadows_save_v4',
    stateVersion: 4,

    initialState: {
      screen: 'menu',
      tab: 'map',
      paused: false,
      networkVisible: true
    },

    settingsDefaults: {
      animations: false,
      scanlines: true,
      volume: 50,
      speed: 1,
      trafficDensity: 100,
      realNames: true
    },

    speeds: [
      { value: 1, label: 'x1' },
      { value: 2, label: 'x2' },
      { value: 4, label: 'x4' }
    ],

    // -------------------------------------------------------------------------
    // Баланс: тики, ресурсы, узлы, захват и иерархия контроля
    // -------------------------------------------------------------------------
    balance: {
      startYear: 2005,
      startWeek: 1,
      weeksPerYear: 52,
      startEra: 0,
      tickMs: 1000,
      autosaveSec: 30,
      detectionOnCapture: 1,
      detectionMax: 100,
      captureSlots: 2,
      startResources: {
        cpu: 150,
        btc: 0,
        influence: 0,
        detection: 0
      },
      nodeTypes: {
        home: { income: 1, captureSec: 3, prefix: 'PC-' },
        corp: { income: 5, captureSec: 8, prefix: 'CRP-' },
        server: { income: 25, captureSec: 15, prefix: 'SRV-' },
        relay: { income: 0, captureSec: 8, detection: 3, prefix: 'RLY-' }
      },
      relayReward: 150,
      control: {
        streetMultiplier: 1.10,
        districtMultiplier: 1.25,
        cityMultiplier: 1.5,
        streetBonus: 30,
        districtBonus: 200,
        cityBonus: 1500,
        cityName: 'Ночной город'
      },
      edgeMbps: {
        homeMin: 8,
        homeMax: 24,
        corpMin: 40,
        corpMax: 120,
        serverMin: 200,
        serverMax: 1000
      }
    },

    // Эры: структура на будущее (смена тем — Этап 5), сейчас era всегда 0
    eras: [
      { from: 2005, name: 'ЭПОХА CRT', os: 'DOS/Win95' },
      { from: 2009, name: 'ЭПОХА AERO', os: 'Windows 7' },
      { from: 2014, name: 'ЭПОХА FLAT', os: 'Windows 10' },
      { from: 2020, name: 'ЭПОХА MICA', os: 'Windows 11' },
      { from: 2026, name: 'NEUROS', os: 'NEUROS 1.0' }
    ],

    // -------------------------------------------------------------------------
    // МОДЕЛЬ МИРА v2: плотный город 4096×4096, seed=1995
    // -------------------------------------------------------------------------
    world: {
      size: 4096,
      seed: 1995,
      idPadLength: 2,
      idPadChar: '0',
      buildingIdPrefix: 'b_',
      buildingIdPadLength: 4,
      addressFormat: '{district} · {street}, {number}',
      streetNameFormat: 'ул. {name}',

      // Контрольные точки непрямоугольного силуэта города и 2 внутренних границ
      cityPolygon: [
        [240, 260], [1080, 170], [2060, 150], [3120, 190], [3860, 310],
        [3940, 1280], [3910, 2320], [3840, 3420],
        [3400, 3910], [2380, 3940], [1220, 3900], [360, 3780],
        [150, 2860], [160, 1620]
      ],
      borderJitter: 55,
      border1X: [1420, 1490, 1340, 1450, 1520, 1390, 1460],
      border2X: [2720, 2640, 2800, 2680, 2760, 2620, 2710],

      // Река запад→восток, ширина 60u, с береговой линией и 3 мостами
      river: {
        width: 60,
        bankExtra: 16,
        color: '#0d1a22',
        bankColor: '#182c38',
        centerLineColor: 'rgba(41, 217, 255, 0.08)',
        points: [
          [-80, 2160], [460, 2120], [980, 2230], [1520, 2140],
          [2060, 2060], [2600, 2180], [3160, 2240], [3680, 2110], [4180, 2170]
        ],
        bridgeWidth: 26,
        bridgeRailWidth: 4,
        bridgeColor: '#131a21',
        bridgeRailColor: '#2c3d4c'
      },

      // Кольцевой проспект и 3 радиальных проспекта (ширина 16u, асфальт #131a21)
      highways: {
        ringWidth: 16,
        radialWidth: 16,
        asphalt: '#131a21',
        sideLine: '#233240',
        centerDash: '#223342',
        centerX: 2060,
        centerY: 2060,
        ringRx: 1180,
        ringRy: 1180,
        ringSegments: 40,
        ringWobble: 35,
        radialAnglesDeg: [270, 90, 180],
        radialLength: 2150,
        // 3 моста: западная ветка кольца, центральный проспект, восточная ветка кольца
        bridgeXPositions: [880, 2060, 3240]
      },

      // Внутренняя сетка улиц (шаг 140u, jitter ±12u, ширина 8u) и кварталы
      grid: {
        step: 140,
        jitter: 12,
        roadWidth: 8,
        bridgeWidth: 12,
        roadColor: '#131a21',
        roadDash: '#1d2833',
        roadEdge: '#1d2833',
        blockMargin: 7,
        riverClearance: 18,
        minBlockSize: 52,
        landMix: {
          build: 0.70,
          park: 0.15,
          parking: 0.10,
          plaza: 0.05
        },
        buildingGap: 4,
        minBuildingCoverage: 0.72,
        sizes: {
          house: [18, 30],
          office: [30, 50],
          factory: [60, 90],
          datahall: [44, 72]
        },
        colors: {
          roof: '#16202a',
          roofAlt: '#192530',
          roofFactory: '#141d25',
          roofDatahall: '#182834',
          outline: '#223140',
          parkBg: '#0e1a14',
          parkBorder: '#16291f',
          parkPath: '#1a2a20',
          treeFill: '#1a3826',
          treeStroke: '#244d34',
          parkingBg: '#111820',
          parkingLine: 'rgba(130, 155, 165, 0.28)',
          plazaBg: '#141c24',
          plazaBorder: '#243442',
          fountainRing: '#224a5e',
          fountainWater: '#0f2c3c',
          fountainDot: '#29d9ff'
        }
      },

      districts: [
        {
          id: 'residential',
          name: 'СПАЛЬНЫЙ РАЙОН',
          addressName: 'Спальный район',
          kindName: 'Жилой массив',
          population: 145000,
          tint: '#0d1e28',
          accent: '#29d9ff',
          defaultBuildingKind: 'house',
          scatterSeed: 3101
        },
        {
          id: 'center',
          name: 'ЦЕНТР',
          addressName: 'Центр',
          kindName: 'Деловой кластер',
          population: 98000,
          tint: '#211c10',
          accent: '#ffb020',
          defaultBuildingKind: 'office',
          scatterSeed: 3202
        },
        {
          id: 'industrial',
          name: 'ПРОМЗОНА',
          addressName: 'Промзона',
          kindName: 'Промышленный узел',
          population: 62000,
          tint: '#201115',
          accent: '#ff3b5c',
          defaultBuildingKind: 'factory',
          scatterSeed: 3303
        }
      ],

      // 12 именованных улиц (4 на район) и их узлы (итого 24 home / 12 corp / 4 server)
      // target — ориентир центра улицы в мире; countByType задаёт состав узлов на улице.
      streets: [
        {
          id: 'res_temnaya', districtId: 'residential', name: 'Тёмная',
          anchor: [760, 1220], angleDeg: -3, startOwnedHomes: 3,
          nodes: ['home', 'home', 'home', 'home', 'corp', 'corp']
        },
        {
          id: 'res_fonarnaya', districtId: 'residential', name: 'Фонарная',
          anchor: [680, 1680], angleDeg: 2,
          nodes: ['home', 'home', 'home', 'home', 'corp']
        },
        {
          id: 'res_kabelnaya', districtId: 'residential', name: 'Кабельная',
          anchor: [740, 2660], angleDeg: -4,
          nodes: ['home', 'home', 'home', 'home', 'corp']
        },
        {
          id: 'res_tihaya', districtId: 'residential', name: 'Тихая',
          anchor: [780, 3260], angleDeg: 3,
          nodes: ['home', 'home', 'home', 'home']
        },
        {
          id: 'ctr_ploshad', districtId: 'center', name: 'Площадь Сети',
          anchor: [2060, 1180], angleDeg: -2,
          nodes: ['home', 'corp', 'corp']
        },
        {
          id: 'ctr_optika', districtId: 'center', name: 'Проспект Оптики',
          anchor: [2060, 1660], angleDeg: 1,
          nodes: ['home', 'corp', 'corp']
        },
        {
          id: 'ctr_kluchi', districtId: 'center', name: 'Переулок Ключей',
          anchor: [2060, 2640], angleDeg: -3,
          nodes: ['home', 'corp', 'server']
        },
        {
          id: 'ctr_naberezhnaya', districtId: 'center', name: 'Набережная Пакетов',
          anchor: [2060, 3240], angleDeg: 2,
          nodes: ['home', 'corp', 'server']
        },
        {
          id: 'ind_zavodskaya', districtId: 'industrial', name: 'Заводская',
          anchor: [3280, 1200], angleDeg: 3,
          nodes: ['home', 'corp']
        },
        {
          id: 'ind_trubnaya', districtId: 'industrial', name: 'Трубная',
          anchor: [3300, 1680], angleDeg: -2,
          nodes: ['home', 'server']
        },
        {
          id: 'ind_energeticheskaya', districtId: 'industrial', name: 'Энергетическая',
          anchor: [3260, 2680], angleDeg: 2,
          nodes: ['home', 'server']
        },
        {
          id: 'ind_dataprospekt', districtId: 'industrial', name: 'Дата-проспект',
          anchor: [3260, 3240], angleDeg: -3,
          nodes: ['home', 'corp']
        }
      ],

      // Межуличные связи (гарантируют плотный узнаваемый граф поверх города)
      streetBridgeLinks: [
        ['res_temnaya', 'res_fonarnaya'],
        ['res_fonarnaya', 'res_kabelnaya'],
        ['res_kabelnaya', 'res_tihaya'],
        ['ctr_ploshad', 'ctr_optika'],
        ['ctr_optika', 'ctr_kluchi'],
        ['ctr_kluchi', 'ctr_naberezhnaya'],
        ['ind_zavodskaya', 'ind_trubnaya'],
        ['ind_trubnaya', 'ind_energeticheskaya'],
        ['ind_energeticheskaya', 'ind_dataprospekt'],
        ['res_temnaya', 'ctr_ploshad'],
        ['res_fonarnaya', 'ctr_optika'],
        ['res_kabelnaya', 'ctr_kluchi'],
        ['res_tihaya', 'ctr_naberezhnaya'],
        ['ctr_ploshad', 'ind_zavodskaya'],
        ['ctr_optika', 'ind_trubnaya'],
        ['ctr_kluchi', 'ind_energeticheskaya'],
        ['ctr_naberezhnaya', 'ind_dataprospekt'],
        ['res_fonarnaya', 'ctr_kluchi'],
        ['ctr_optika', 'ind_energeticheskaya']
      ]
    },

    // -------------------------------------------------------------------------
    // Камера и зум
    // -------------------------------------------------------------------------
    camera: {
      defaultZ: 1,
      minZ: 0.6,
      maxZ: 5,
      wheelStep: 1.15,
      dragThresholdPx: 4,
      fitPadding: 0.88,
      streetFitRadius: 220,
      lodL1From: 1.1,
      lodL2From: 2.4,
      savePrecision: 3
    },

    // -------------------------------------------------------------------------
    // Мини-карта 220×120 (горизонтальная) в левом нижнем углу canvas
    // -------------------------------------------------------------------------
    minimap: {
      width: 220,
      height: 120,
      margin: 14,
      pad: 7,
      border: '#2a3b4a',
      bg: 'rgba(7, 11, 15, 0.92)',
      districtFill: 'rgba(92, 111, 106, 0.22)',
      districtControlledStroke: '#00ff9c',
      districtStroke: 'rgba(92, 111, 106, 0.55)',
      shareOverlay: 'rgba(0, 255, 156, ',
      riverColor: '#123142',
      viewportStroke: '#29d9ff',
      viewportFill: 'rgba(41, 217, 255, 0.12)',
      lineWidth: 1,
      cardBtnLabel: 'i'
    },

    // -------------------------------------------------------------------------
    // ЖИЗНЬ ГОРОДА: машины и жители на дорожной сети v2 (Этап 5)
    // -------------------------------------------------------------------------
    agents: {
      seed: 2002,
      cullMarginU: 200,
      bridgeSpawnWeight: 14,
      cars: {
        cap: 80,
        lengthU: 6,
        widthU: 3,
        laneOffsetU: 4,
        speedMinU: 40,
        speedMaxU: 70,
        density: { center: 30, sovetsky: 22, kirovsky: 18, leninsky: 16, promzona: 10 },
        bodyColors: ['#2b3a45', '#33424f', '#28353f', '#3a4c5e'],
        headlightColor: '#ffd9a0',
        tailColor: '#ff3b5c',
        headlightGlowRadiusU: 13,
        headlightGlowAlpha: 0.06
      },
      peds: {
        cap: 150,
        radiusU: 1.5,
        sidewalkOffsetU: 7,
        speedMinU: 8,
        speedMaxU: 15,
        density: { center: 60, residential: 50, industrial: 15 },
        color: '#5c6f6a',
        accentColor: '#29d9ff',
        accentEvery: 10
      },
      render: {
        sampleStepU: 12,
        minRunU: 14,
        l0DotSizePx: 1,
        l1DotSizePx: 2,
        l0CarColor: 'rgba(255, 217, 160, 0.5)',
        l0PedColor: 'rgba(110, 130, 128, 0.55)',
        l1CarColor: 'rgba(255, 217, 160, 0.85)',
        l1PedColor: 'rgba(150, 172, 170, 0.8)'
      }
    },

    // -------------------------------------------------------------------------
    // Слой статичной отрисовки города (offscreen 2048² на LOD-полосу)
    // -------------------------------------------------------------------------
    city: {
      layerSize: 2048,
      colors: {
        bg: '#070b0f',
        plateBorder: '#223140',
        windowColors: [
          'rgba(0, 255, 156, 0.34)',
          'rgba(41, 217, 255, 0.30)',
          'rgba(255, 176, 32, 0.34)'
        ]
      },
      windows: {
        stepWorld: 10,
        sizeWorld: 3.5,
        marginWorld: 4,
        chance: {
          house: 0.18,
          office: 0.26,
          factory: 0.08,
          datahall: 0.34
        }
      },
      // Палитра 2.5D (Этап 6): кровля / боковая грань / контур / заражённые / окна
      palette: {
        roof: '#1a2530',
        roofAlt: '#192430',
        face: '#10181f',
        outline: '#223140',
        infected: '#00ff9c',
        window: '#ffd9a0',
        river: '#0d1a22',
        riverBank: '#182c38',
        riverCenter: 'rgba(41, 217, 255, 0.08)',
        tributary: '#0a151c',
        island: '#1a2a22',
        road: '#131a21',
        roadDash: '#1d2833',
        roadProspect: '#1a232c',
        parkBg: '#0e1a14',
        parkTree: '#1a3826',
        treeStroke: '#244d34',
        hillFill: '#1c1610',
        hillOutline: '#2c2418',
        rock: '#26201a',
        landBg: '#080c10'
      }
    },

    // -------------------------------------------------------------------------
    // Карта: рёбра, пакеты, эффекты захвата, подписи, тултипы
    // -------------------------------------------------------------------------
    map: {
      canvasId: 'map-canvas',
      fontFamily: 'Consolas, "Courier New", monospace',
      fullCircle: 2,
      checkGlyph: '✓',
      caption: '// КРАСНОЯРСК · НОЧНАЯ СЕТЬ · 40 УЗЛОВ',
      captionStyle: { fontSize: 11, x: 54, y: 22 },
      colors: {
        bg: '#070b0f',
        caption: '#5c6f6a',
        districtBorder: '#2a3a4a',
        districtControlledBorder: '#00ff9c',
        districtFillMinAlpha: 0.05,
        districtFillMaxAlpha: 0.25,
        districtLabel: '#c8d6d0',
        districtLabelHalo: 'rgba(7, 11, 15, 0.90)',
        districtShareText: '#c8d6d0',
        districtShareBack: 'rgba(7, 11, 15, 0.84)',
        edgeBase: '#21485b',
        edgeOwned: 'rgba(0, 255, 156, 0.42)',
        edgeCapturing: '#ffb020',
        edgeHover: '#29d9ff',
        packetFill: '#00ff9c',
        packetCore: '#ffffff',
        packetGlow: 'rgba(0, 255, 156, 0.35)',
        streetControlled: '#00ff9c',
        streetControlledGlow: 'rgba(0, 255, 156, 0.22)',
        streetCapturing: 'rgba(255, 176, 32, 0.52)',
        streetLabel: 'rgba(180, 200, 198, 0.82)',
        streetLabelHalo: 'rgba(7, 11, 15, 0.94)',
        free: '#7f958e',
        freeReachable: '#89c4d4',
        freeFill: 'rgba(7, 11, 15, 0.86)',
        owned: '#00ff9c',
        ownedFill: 'rgba(0, 255, 156, 0.34)',
        capturing: '#ffb020',
        capturingFill: 'rgba(255, 176, 32, 0.26)',
        locked: '#46575c',
        lockedFill: 'rgba(7, 11, 15, 0.72)',
        ringTrack: 'rgba(255, 176, 32, 0.25)',
        hoverRing: '#29d9ff',
        label: '#c8d6d0',
        labelHover: '#29d9ff',
        labelHalo: 'rgba(7, 11, 15, 0.95)',
        lockGlyph: '#ffb020',
        checkGlyph: '#00ff9c',
        buildingOwnedFill: 'rgba(0, 255, 156, 0.36)',
        buildingOwnedStroke: '#00ff9c',
        buildingCapturingStroke: '#ffb020',
        buildingLockedStroke: 'rgba(70, 87, 92, 0.65)',
        buildingIdleStroke: 'rgba(41, 217, 255, 0.22)',
        scatterOwned: 'rgba(0, 255, 156, 0.85)',
        scatterFree: 'rgba(120, 145, 142, 0.45)',
        landmark: '#ffb020',
        landmarkHalo: 'rgba(7, 11, 15, 0.95)',
        landmarkDim: 'rgba(140, 160, 158, 0.6)'
      },
      edge: {
        baseWidth: 1.5,
        ownedWidth: 2,
        capturingWidth: 2.2,
        hoverWidth: 2.8,
        dashPattern: [7, 6],
        dashSpeedPxPerSec: 42,
        packetCount: 3,
        packetSpeedScreenPx: 60,
        packetRadius: 3,
        packetGlowRadius: 7,
        hitThresholdPx: 6
      },
      captureAnim: {
        fillMs: 1000,
        ringMs: 600,
        ringMaxRadius: 34,
        ringWidth: 2.4
      },
      l0: {
        borderWidth: 2,
        borderDash: [8, 6],
        labelWorldSize: 42,
        labelMinPx: 14,
        labelMaxPx: 26,
        shareFontSize: 11,
        shareOffsetY: 20,
        sharePadX: 6,
        sharePadY: 2,
        scatterPerOwned: 3,
        scatterRadius: 2.0,
        scatterSpread: 95,
        freeDotRadius: 2.2
      },
      streetLabel: {
        fontSize: 11,
        minBand: 'L1'
      },
      landmark: {
        fontSize: 10,
        radius: 3,
        poiRadius: 1.6
      },
      geometry: {
        home: { radius: 6.5, bound: 7, labelOffset: 17 },
        corp: { size: 15, bound: 8, labelOffset: 19 },
        server: { radius: 12, bound: 12, hexSides: 6, labelOffset: 23 },
        relay: { radius: 7, bound: 8, labelOffset: 18, diamond: true }
      },
      lines: {
        nodeStroke: 1.8,
        ringWidth: 2.6,
        hoverRingWidth: 1.5,
        outlineWidth: 2,
        lockGlyphWidth: 1.6
      },
      ring: {
        gap: 5,
        startAngleRatio: -0.25
      },
      pulse: {
        speed: 0.0024,
        haloBase: 4,
        haloExtra: 4,
        minAlpha: 0.14,
        maxAlpha: 0.5
      },
      coreRadius: 2.2,
      hoverOffset: 5,
      labelStyle: {
        fontSize: 10,
        fontWeight: 'bold',
        haloWidth: 3,
        centerAlign: 'center',
        baseline: 'middle',
        leftAlign: 'left'
      },
      hitPadding: 8,
      lockGlyph: {
        size: 7.5,
        offsetX: 8,
        offsetY: -8
      },
      checkGlyphSize: 16,
      shareSuffix: '%',
      typeNames: {
        home: 'Домашний ПК',
        corp: 'Корпоративная сеть',
        server: 'Сервер',
        relay: 'Мост-релайс'
      },
      statusNames: {
        free: 'Свободен',
        owned: 'Захвачен',
        capturing: 'Захватывается'
      },
      statusTone: {
        free: 'dim',
        owned: 'green',
        capturing: 'amber',
        locked: 'dim'
      },
      tooltipLabels: {
        typePrefix: 'Тип: ',
        statusPrefix: 'Статус: ',
        cpuPrefix: 'Доход: ',
        cpuSuffix: ' CPU/сек',
        cpuBasePrefix: 'База: ',
        osPrefix: 'ОС: ',
        addressPrefix: 'Адрес: ',
        progressSuffix: '%',
        captureTimePrefix: 'Клик — захват: ',
        captureTimeSuffix: ' сек',
        lockedPrefix: 'Заблокировано: ',
        lockedStreet: 'Заблокировано: нужен контроль улицы «{name}»',
        lockedDistrict: 'Заблокировано: нужен контроль сектора «{name}»',
        lockedRiver: 'Левый берег отрезан рекой. Нужен мост',
        slotsBusy: 'Оба потока захвата заняты',
        edgeFormat: '{from} → {to} · канал {mbps} Мбит/с',
        edgeActive: 'Активная передача пакетов',
        edgeOwned: 'Канал под контролем червя',
        edgeIdle: 'Канал сети'
      }
    },

    // -------------------------------------------------------------------------
    // Новостная лента (28px под HUD над картой)
    // -------------------------------------------------------------------------
    news: {
      badge: '// СВОДКА',
      scrollSpeedPxPerSec: 40,
      gapPx: 54,
      separator: '  ·  ',
      maxItems: 14,
      pool: [
        'Пользователи отмечают замедление домашних роутеров в ночные часы',
        'Городской провайдер фиксирует рост шифрованного трафика на 4%',
        'Специалисты по ИБ обсуждают новую волну аномалий на форумах',
        'Сбои на ул. Дубровинского: абоненты жалуются на потерю пакетов',
        'Сводка: вся ул. Карла Маркса демонстрирует синхронную активность',
        'Муниципальная сеть модернизирует узлы на проспекте Миры',
        'Ночная нагрузка на магистральный канал через Енисей превысила норму',
        'Компании центра переводят внутренние серверы на новые протоколы',
        'Администратор промзоны запросил аудит корпоративной почты',
        'Журналисты пишут о «странном шуме» в кабельных линиях Советского района',
        'Служба поддержки провайдера переведена на усиленное дежурство',
        'Городской трафик растёт — пик подключений сместился к полуночи',
        'Пробки на Октябрьском мосту',
        'Сигнал идёт по ул. Семафорной, фиксируется аномальный паттерн',
        'Перегрузка на мосту 4-го Николаевского',
        'Ночной трафик вырос на 12%'
      ],
      ambient: [
        'Пробки на Октябрьском мосту',
        'Сигнал идёт по ул. Говорова',
        'Аномалия на ул. Взлётной',
        'Ночной трафик вырос на 12%'
      ],
      ambientEveryTicks: 40,
      milestones: {
        streetCapture: 'Сбои на ул. {name}: абоненты жалуются на потерю пакетов',
        streetControlled: 'Сводка: вся ул. {name} демонстрирует синхронную активность узлов',
        sectorControlled: 'ЧП: сектор «{name}» полностью потерял телеметрию сети',
        cityControlled: 'ТРЕВОГА: полный блэкаут контроля в городском кольце!',
        antivirusUpdate: 'Антивирусные компании обновляют базы сигнатур',
        trafficSpike: 'Городской трафик растёт: аномальная нагрузка на мостовые узлы',
        serverBreached: 'Инженерный сбой в дата-холле узла {id}: потеряна связь с центром',
        relayCaptured: 'Перехват трафика на {name}: мост под контролем червя',
        relayOpened: 'Левый берег открыт: сигнал идёт через {name}'
      }
    },

    // DOM-попап легенды (кнопка «? Легенда»)
    legend: {
      button: '? Легенда',
      title: 'ЛЕГЕНДА КАРТЫ',
      shapesTitle: 'Типы узлов',
      statesTitle: 'Статусы',
      edgesTitle: 'Связи сети',
      gatesTitle: 'Замки иерархии',
      shapes: [
        { type: 'home', label: 'Домашний ПК (house)' },
        { type: 'corp', label: 'Корпорация (office)' },
        { type: 'server', label: 'Сервер (datahall)' }
      ],
      states: [
        { status: 'free', label: 'Свободен' },
        { status: 'owned', label: 'Захвачен' },
        { status: 'capturing', label: 'Захват' },
        { status: 'locked', label: 'Заблокирован' }
      ],
      edges: [
        'Тёмный синий — обычный канал сети',
        'Зелёный — канал между захваченными узлами',
        'Пунктир + пакеты — активное заражение'
      ],
      gates: [
        'corp — после контроля своей улицы',
        'server — после контроля своего района',
        'улица → район → город: множители ×1.10 / ×1.25 / ×1.50'
      ],
      hint: 'Колесо — зум, ЛКМ-drag — панорама, клик по району на L0 — карточка района, dblclick — приблизить'
    },

    // -------------------------------------------------------------------------
    // HUD
    // -------------------------------------------------------------------------
    hud: {
      resources: [
        { key: 'cpu', label: 'CPU', icon: 'cpu', accent: 'green', tipTitle: 'Вычислительная мощность (CPU)', tipText: 'Захваченные узлы приносят CPU каждую игровую неделю. Контроль улицы, района и города усиливает доход.' },
        { key: 'btc', label: 'BTC', icon: 'btc', accent: 'amber', tipTitle: 'Биткоины (BTC)', tipText: 'Деньги теневой экономики. Майнинг откроется на поздних этапах.' },
        { key: 'influence', label: 'Influence', icon: 'influence', accent: 'cyan', tipTitle: 'Влияние (Influence)', tipText: 'Политический вес червя: СМИ, фейки и выборы появятся на поздних этапах.' },
        { key: 'detection', label: 'Detection', icon: 'detection', accent: 'auto', hasBar: true, tipTitle: 'Уровень обнаружения (Detection)', tipText: 'Растёт при захвате новых узлов (+1 за узел). Зелёная зона — тихо, янтарная — подозрение, красная — охота.' }
      ],
      detectionBar: {
        min: 0,
        max: 100,
        zones: [
          { from: 0, to: 40, tone: 'green' },
          { from: 40, to: 70, tone: 'amber' },
          { from: 70, to: 100, tone: 'red' }
        ]
      },
      incomeTipFormat: 'Текущий доход: {income} CPU/сек',
    controlChip: {
      format: 'РАЙОНЫ {sectors}/{sectorsTotal} · УЛИЦЫ {streets}/{streetsTotal} · ГОРОД {city}%',
        tipTitle: 'Иерархия контроля',
        tipText: 'Улица — все домашние узлы улицы. Сектор — все улицы и корпорации сектора. Город — все сектора. Множители дохода: ×{street} / ×{district} / ×{city}. Разовые бонусы: +{streetBonus} / +{districtBonus} / +{cityBonus} CPU.'
      },
      networkToggle: {
        label: 'Сеть',
        onTip: 'Скрыть оверлей связей и пакетов (сохраняется в сейве)',
        offTip: 'Показать оверлей связей и пакетов'
      },
      dateFormat: '{year} · Н{week}',
      dateTipTitle: 'Игровой календарь',
      dateTipText: '1 тик = 1 неделя (52 тика = год). Скорость x2/x4 ускоряет ход времени и захват узлов.',
      eraTipTitle: 'Текущая эра',
      eraTipText: 'ОС свободных узлов: {os}. Смена визуальных тем эр появится на этапе 5.',
      pauseTip: 'Пауза (останавливает время и захват)',
      resumeTip: 'Снять с паузы',
      pauseLabel: 'Пауза',
      resumeLabel: 'Продолжить',
      pauseBannerTitle: '// ПАУЗА',
      saveLabel: 'Сохранить',
      saveTip: 'Сохранить партию (камера, сеть, контроль и узлы) в localStorage',
      fullscreenEnterTip: 'Полный экран',
      fullscreenExitTip: 'Выйти из полного экрана',
      speedGroupTip: 'Скорость игры: x1 (1 тик/сек), x2, x4',
      speedBtnPrefix: 'Скорость ',
      settingsTip: 'Настройки',
      menuTip: 'Вернуться в главное меню',
      menuLabel: 'Меню',
      mapResetTip: 'Показать весь город (сброс камеры)',
      minimapCardTip: 'Карточка района под курсором (ПКМ или двойной клик по району на мини-карте)'
    },

    menu: {
      biosLines: [
        'SYS.BOOT // ядро «КНЯЗЬ_ТЬМЫ» загружено',
        'UPLINK 1995 -> 2005 // 3 стартовых узла онлайн',
        'STATUS: червь проснулся. ожидание приказа...'
      ],
      newGame: 'Новая игра',
      continueGame: 'Продолжить',
      continueTip: 'Сохранений пока нет',
      continueAvailableTip: 'Загрузить партию: {year} · Н{week}, CPU {cpu}, узлов {owned}/{total}',
      fullscreenEnter: 'Полный экран',
      fullscreenExit: 'Выйти из полного экрана',
      settings: 'Настройки',
      about: 'Об игре'
    },

    about: {
      title: 'Об игре',
      paragraphs: [
        '1995 год. Гениальный хакер Джон Хэкер выпустил в сеть червя «Князь Тьмы» — сначала это был всего лишь самописный сетевой вирус.',
        'Прошло 10 лет. Червь эволюционировал внутри домашних машин, разорвал связь с создателем и проснулся в 2005 году с тремя захваченными ПК на ул. Дубровинского в Красноярске.',
        'Lord of Shadows.exe — стратегия о том, как цифровой паразит поглощает сектор за сектором: улица открывает корпорации, сектор открывает серверы, город открывает путь за Енисей.'
      ],
      disclaimer: 'Город, река, улицы и районы — реальные, но это стилизация и пародия. Искусственный интеллект, события, «Джон Хэкер» и все игровые последствия вымышлены. Любые совпадения с реальными компаниями, ТЦ и брендами — намеренная пародия, права принадлежат их владельцам.',
      prototypeNote: 'prototype v0.7 · этап 7: реальный Красноярск в горизонтальном 2.5D — Енисей поперёк кадра, Татышев, 5 мостов-гейтов, 7 районов и 24 улицы с реальными названиями.'
    },

    tabs: [
      { id: 'map', label: 'Карта', icon: 'network', locked: false },
      { id: 'evolution', label: 'Эволюция', icon: 'dna', locked: false },
      { id: 'politics', label: 'Политика', icon: 'globe', locked: true },
      { id: 'army', label: 'Армия', icon: 'target', locked: true }
    ],
    tabsBar: {
      lockedTip: 'Откроется на поздних этапах',
      stageBadge: 'ЭТАП 7 · РЕАЛЬНЫЙ КРАСНОЯРСК · 2.5D'
    },

    actions: {
      panelTitle: '// ДЕЙСТВИЯ ЧЕРВЯ',
      noCpuTip: 'Не хватает CPU',
      priceSuffix: ' CPU',
      tipCostPrefix: 'Стоимость: ',
      tipCostSuffix: ' CPU · игровой эффект откроется на следующих этапах',
      items: [
        { id: 'scan', name: 'Сканировать сети', cost: 50, icon: 'radar', description: 'Разведка соседних подсетей и поиск уязвимых ПК.' },
        { id: 'haste', name: 'Ускорить заражение', cost: 120, icon: 'bolt', description: 'Всплеск самокопирования червя по открытым каналам.' },
        { id: 'cover', name: 'Замести следы', cost: 200, icon: 'shield', description: 'Очистка журналов маршрутизаторов и подмена следов.' },
        { id: 'overload', name: 'Перегрузка сети', cost: 2500, icon: 'overload', description: 'Мощный удар по пропускной способности магистралей.' }
      ]
    },

    evolution: {
      bottomHint: 'Покупайте навыки за CPU…',
      bottomHintExtra: 'На этапе 4 навыки можно изучать за заработанный CPU; их боевые эффекты заработают позже.',
      costPrefix: '',
      costSuffix: ' CPU',
      priceLabelPrefix: 'Цена: ',
      effectLabelPrefix: 'Эффект: ',
      ownedTag: 'Изучено',
      availableTag: 'Доступно',
      lockedTag: 'Закрыто',
      lockedHint: 'Откроется после покупки предыдущего навыка в этой ветке',
      noCpuTip: 'Не хватает CPU',
      branches: [
        {
          id: 'infection', title: 'Заражение', icon: 'infection',
          skills: [
            { id: 'inf_speed', name: 'Скорость распространения', cost: 100, owned: false, description: 'Пакеты червя быстрее расходятся по локальным подсетям и домашним машинам.', effect: '+20% к скорости заражения — заработает позже' },
            { id: 'inf_jump', name: 'Дальность прыжка', cost: 250, owned: false, description: 'Червь учится перепрыгивать на удалённые узлы через транзитные каналы связи.', effect: '+2 дальность прыжка по графу сети — заработает позже' },
            { id: 'inf_silent', name: 'Скрытность заражения', cost: 400, owned: false, description: 'Заражение новых машин почти не оставляет записей в системных журналах.', effect: '-25% к шуму при заражении — заработает позже' },
            { id: 'inf_av', name: 'Устойчивость к антивирусам', cost: 800, owned: false, description: 'Самомодифицирующийся код червя труднее распознать простым антивирусам.', effect: '-30% к урону от антивирусов — заработает позже' }
          ]
        },
        {
          id: 'stealth', title: 'Стелс', icon: 'stealth',
          skills: [
            { id: 'st_reduce', name: 'Снижение обнаружения', cost: 150, owned: false, description: 'Сглаживание аномалий трафика и подавление следов активности ботнета.', effect: '-10% к текущему обнаружению — заработает позже' },
            { id: 'st_false', name: 'Ложные следы', cost: 300, owned: false, description: 'Спецслужбы находят подставные серверы вместо реальной точки управления.', effect: 'Сброс тревоги охотников на 20% — заработает позже' },
            { id: 'st_crypt', name: 'Шифрование трафика', cost: 600, owned: false, description: 'Обмен командами внутри ботнета закрывается стойким шифрованием.', effect: '-20% к росту обнаружения — заработает позже' },
            { id: 'st_sign', name: 'Подмена сигнатур', cost: 1200, owned: false, description: 'Червь маскируется под системные службы операционной системы.', effect: 'Иммунитет к сигнатурному поиску — заработает позже' }
          ]
        },
        {
          id: 'economy', title: 'Экономика', icon: 'economy',
          skills: [
            { id: 'ec_mine', name: 'Эффективность майнинга', cost: 200, owned: false, description: 'Умное распределение вычислительных задач между узлами ботнета.', effect: '+20% к добыче BTC — заработает позже' },
            { id: 'ec_build', name: 'Снижение затрат на стройку', cost: 450, owned: false, description: 'Серые закупки комплектующих и ускоренные схемы монтажа оборудования.', effect: '-15% к стоимости строительства — заработает позже' },
            { id: 'ec_bribe', name: 'Подкуп чиновников', cost: 900, owned: false, description: 'Незаметное закрытие глаз проверяющих на теневые дата-центры.', effect: 'Снижение проверок на 30% — заработает позже' },
            { id: 'ec_shadow', name: 'Теневые схемы', cost: 1800, owned: false, description: 'Оффшорные сети и скрытые транзакции работают на тёмный ИИ.', effect: '+35% к доходу в BTC — заработает позже' }
          ]
        }
      ]
    },

    tutorial: {
      badge: 'ОБУЧЕНИЕ {step}/{total}',
      nextLabel: 'Далее',
      finishLabel: 'Понятно',
      skipLabel: 'Пропустить',
      steps: [
        { title: 'Плотный город и сеть', text: 'Кликните по сектору на общем плане (L0), чтобы открыть его карточку. Приближайте колесом мыши к улице Дубровинского.' },
        { title: 'Иерархия улиц', text: 'Захвати улицу Дубровинского целиком — откроются корпорации.' },
        { title: 'Следи за каналами', text: 'Тумблер «Сеть» в HUD включает оверлей связей и пакеты распространения. Наведите на ребро, чтобы увидеть пропускную способность.' }
      ]
    },

    log: {
      title: '// SYSTEM LOG',
      testButton: 'тест события',
      testButtonAria: '⚡ тест события',
      maxItems: 50,
      defaultLevel: 'info',
      timeFormat: '[{year}·Н{week}]',
      levels: { info: 'info', success: 'success', warn: 'warn', alert: 'alert' },
      initial: [
        { level: 'info', text: 'Ядро «Князь Тьмы» пробудилось в 2005 году (ЭПОХА CRT)' },
        { level: 'success', text: 'Под контролем 3 стартовых узла: PC-01, PC-02, PC-03 на ул. Дубровинского (+3 CPU/нед)' },
        { level: 'info', text: 'Захватите улицу Дубровинского целиком — откроются корпорации' }
      ]
    },

    logMessages: {
      pauseOn: 'Игра поставлена на паузу',
      pauseOff: 'Пауза снята, время запущено',
      speedChange: 'Скорость игры: {speed}',
      actionDone: 'Действие «{name}»: списано {cost} CPU (эффект откроется позже)',
      skillBought: 'Навык изучен: {name} (−{cost} CPU)',
      lockedTab: 'Раздел «{name}» закрыт. Откроется на поздних этапах',
      animationsOn: 'Настройка: анимации включены (пульсация, пакеты, кольца, лента)',
      animationsOff: 'Настройка: анимации выключены, циклическое движение остановлено',
      scanlinesOn: 'Настройка: сканлайны включены',
      scanlinesOff: 'Настройка: сканлайны выключены',
      networkOn: 'Слой «Сеть» включён: рёбра и пакеты отображаются',
      networkOff: 'Слой «Сеть» скрыт',
      storageFallback: 'Внимание: localStorage недоступен. Настройки и сейв работают только в памяти',
      captureStart: 'Начат захват {id} ({type}, {sec} сек)',
      captureSlotsBusy: 'Оба потока заняты: максимум {max} одновременных захвата',
      captureDone: 'Узел {id} захвачен (+{income} CPU/нед, ОС: {os}, Detection +{det})',
      nodeAlreadyOwned: 'Узел {id} уже захвачен (+{income} CPU/нед, ОС: {os})',
      nodeAlreadyCapturing: 'Узел {id} уже захватывается ({pct}%)',
      nodeLocked: 'Узел {id} заблокирован: нужен контроль {entity}',
      gateStreetEntity: 'улицы «{name}»',
      gateDistrictEntity: 'сектора «{name}»',
      gateRiverEntity: 'моста',
      relayCaptured: 'Перехват трафика на {name}: +{reward} CPU, мост под контролем',
      relaySlot: 'Мост-релайс даёт +1 слот захвата (запасной маршрут)',
      leftBankOpened: 'Левый берег открыт: сигнал идёт через {name}',
      streetControlled: 'Улица «{name}» под контролем: +{bonus} CPU, доход ×{mult}',
      districtControlled: 'Район «{name}» под контролем: +{bonus} CPU, доход ×{mult}',
      cityControlled: 'ГОРОД ПОД КОНТРОЛЕМ: +{bonus} CPU, доход ×{mult}',
      newYear: 'Наступил {year} год. Под контролем {owned} из {total} узлов',
      cityAlive: 'Город живёт: {population} жителей, {cars} машин на дорогах',
      savedManual: 'Игра сохранена ({year} · Н{week}, CPU {cpu}, камера {z}×)',
      savedAuto: 'Автосохранение выполнено ({year} · Н{week})',
      loadedSave: 'Загружено сохранение ({year} · Н{week}, CPU {cpu}, узлов {owned}/{total})',
      saveFailed: 'Ошибка сохранения: localStorage недоступен',
      fullscreenOn: 'Полноэкранный режим включён',
      fullscreenOff: 'Полноэкранный режим выключен',
      fullscreenFailed: 'Полноэкранный режим недоступен в этом браузере'
    },

    modals: {
      event: {
        title: 'Подозрительная активность',
        text: 'Сетевой администратор заметил аномальный исходящий трафик в городском сегменте. Журнал маршрутизатора содержит неподписанные команды, повторяющие сигнатуру «Князя Тьмы». Если не сбавить активность, локальная служба безопасности может начать обратную трассировку.',
        choices: [
          { id: 'hide', label: 'Затаиться', primary: true, level: 'success', log: 'Событие «Подозрительная активность»: выбрано «Затаиться»' },
          { id: 'ignore', label: 'Игнорировать', primary: false, level: 'warn', log: 'Событие «Подозрительная активность»: выбрано «Игнорировать»' }
        ]
      },
      confirmNewGame: {
        title: 'Начать новую игру?',
        text: 'Найдено сохранённое прохождение ({year} · Н{week}, CPU {cpu}, узлов {owned}/{total}). При старте новой игры с 2005 года текущее сохранение будет перезаписано.',
        confirmLabel: 'Перезаписать и начать',
        cancelLabel: 'Отмена'
      },
      districtCard: {
        title: 'Карточка сектора',
        kindLabel: 'Тип сектора',
        populationLabel: 'Население',
        nodesLabel: 'Узлы под контролем',
        streetsLabel: 'Улицы под контролем',
        incomeLabel: 'Доход сектора',
        incomeUnit: ' CPU/сек',
        trafficLabel: 'Живой трафик',
        trafficFormat: '{cars} машин · Пешеходов: {peds}',
        controlLabel: 'Контроль',
        bonusLabel: 'Бонус контроля',
        bonusFormat: '+{bonus} CPU · ×{mult} к доходу',
        statusControlled: 'ПОД КОНТРОЛЕМ',
        statusPartial: 'АКТИВНОЕ ПРОНИКНОВЕНИЕ',
        statusFree: 'НЕ ЗАРАЖЁН',
        zoomButton: 'Приблизить'
      },
      districtControl: {
        title: 'Район под контролем',
        text: 'Район «{name}» полностью под контролем червя. Все улицы захвачены, корпоративные сети района работают на «Князя Тьмы». Серверы района разблокированы.',
        bonusLine: 'Начислено: +{bonus} CPU · Доход узлов района: ×{mult}',
        button: 'Продолжить в городе'
      },
      cityControl: {
        title: 'Город под контролем',
        text: 'Все сектора ночного Красноярска подчинены червю. Вычислительные мощности города работают на единый разум.',
        teaser: 'Сигнал пошёл за Енисей. Красноярский край, потом Сибирь…',
        button: 'Продолжить в городе',
        stats: [
          { label: 'Узлов под контролем', format: '{owned} / {total}' },
          { label: 'Улицы', format: '{streets} / {streetsTotal}' },
          { label: 'Районы', format: '{districts} / {districtsTotal}' },
          { label: 'Игровая дата', format: '{year} · Н{week}' },
          { label: 'Доход', format: '{income} CPU/сек' },
          { label: 'Бонус города', format: '+{bonus} CPU · ×{mult} к доходу' }
        ]
      },
      settings: {
        title: 'Настройки',
        animations: 'Анимации',
        animationsHint: 'Пульсация, пакеты на рёбрах, кольца захвата, новостная лента',
        scanlines: 'Сканлайны',
        scanlinesHint: 'Статичная сетка поверх экрана, без движения',
        realNames: 'Реальные названия',
        realNamesHint: 'Названия улиц и секторов Красноярска; ВЫКЛ — генерик-набор из gamedata',
        volume: 'Громкость',
        volumeTip: 'Звук на этапе 9',
        volumeMin: 0,
        volumeMax: 100,
        volumeStep: 1,
        traffic: 'Плотность трафика',
        trafficHint: 'Масштабирует спавн машин и пешеходов (0% — улицы пустые)',
        trafficMin: 0,
        trafficMax: 100,
        trafficStep: 5,
        speed: 'Скорость игры',
        speedHint: 'Реальное ускорение тиков и захвата: x1 / x2 / x4',
        onText: 'ВКЛ',
        offText: 'ВЫКЛ',
        closeButton: 'Готово',
        savedNote: 'Настройки хранятся в localStorage отдельно от сохранений партии'
      }
    },

    ui: {
      escKey: 'Escape',
      closeTip: 'Закрыть',
      closeAria: 'Закрыть окно',
      tooltip: { offsetX: 16, offsetY: 20, margin: 10 }
    },

    config: {
      svgViewBox: '0 0 24 24',
      iconSize: 18,
      iconMedium: 16,
      iconSmall: 14,
      iconTiny: 12,
      iconStroke: 1.5,
      percentBase: 100,
      half: 0.5,
      dprFallback: 1,
      msPerSecond: 1000,
      incomeDecimals: 2
    },

    icons: {
      cpu: '<rect x="5" y="5" width="14" height="14" rx="1"/><rect x="9" y="9" width="6" height="6"/><path d="M9 2v3M15 2v3M9 19v3M15 19v3M2 9h3M2 15h3M19 9h3M19 15h3"/>',
      btc: '<circle cx="12" cy="12" r="9"/><path d="M9.5 7v10M8 7h5a2.2 2.2 0 0 1 0 4.4H8h5.5a2.3 2.3 0 0 1 0 4.6H8M10.5 4.8V7M10.5 17v2.2"/>',
      influence: '<circle cx="12" cy="12" r="2"/><path d="M7.8 16.2a6 6 0 0 1 0-8.4M16.2 7.8a6 6 0 0 1 0 8.4M4.6 19.4a10.5 10.5 0 0 1 0-14.8M19.4 4.6a10.5 10.5 0 0 1 0 14.8"/>',
      detection: '<path d="M2 12s3.8-6.5 10-6.5S22 12 22 12s-3.8 6.5-10 6.5S2 12 2 12z"/><circle cx="12" cy="12" r="2.8"/>',
      pause: '<rect x="6.5" y="5" width="3.5" height="14"/><rect x="14" y="5" width="3.5" height="14"/>',
      play: '<path d="M7 4.5l13 7.5-13 7.5V4.5z"/>',
      fullscreen: '<path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/>',
      fullscreenExit: '<path d="M9 4v5H4M15 4v5h5M9 20v-5H4M15 20v-5h5"/>',
      save: '<path d="M5 4h11l3 3v13H5V4z"/><path d="M8 4v5h7V4M8 20v-6h8v6"/>',
      calendar: '<rect x="3.5" y="5" width="17" height="15" rx="1"/><path d="M3.5 9.5h17M8 3v3M16 3v3"/>',
      home: '<path d="M3.5 11.5L12 4l8.5 7.5M6.5 10v9.5h11V10M10 19.5V14h4v5.5"/>',
      legend: '<circle cx="12" cy="12" r="9"/><path d="M9.2 9.2a2.9 2.9 0 1 1 4.4 2.4c-.9.6-1.6 1.2-1.6 2.4M12 17v.6"/>',
      layers: '<path d="M12 3l9 5-9 5-9-5 9-5zM3 13l9 5 9-5"/>',
      bolt: '<path d="M13 2.5L4.5 13.5H11l-1 8L19.5 10H13l0-7.5z"/>',
      lock: '<rect x="5" y="10.5" width="14" height="10.5" rx="1"/><path d="M8 10.5V7a4 4 0 0 1 8 0v3.5M12 14.5v2.5"/>',
      check: '<path d="M4.5 12.5l5 5L19.5 7"/>',
      close: '<path d="M6 6l12 12M18 6L6 18"/>',
      gear: '<circle cx="12" cy="12" r="3.2"/><path d="M12 2.5v2.6M12 18.9v2.6M2.5 12h2.6M18.9 12h2.6M5.3 5.3l1.8 1.8M16.9 16.9l1.8 1.8M18.7 5.3l-1.8 1.8M7.1 16.9l-1.8 1.8"/>',
      back: '<path d="M19 12H5M11 6l-6 6 6 6"/>',
      chevron: '<path d="M9 5l7 7-7 7"/>',
      network: '<circle cx="5" cy="12" r="2.5"/><circle cx="18.5" cy="5" r="2.5"/><circle cx="18.5" cy="19" r="2.5"/><path d="M7.2 10.8l9-4.6M7.2 13.2l9 4.6"/>',
      dna: '<path d="M7 3c0 6 10 6 10 12 0 3-2 6-4 6M17 3c0 6-10 6-10 12 0 3 2 6 4 6M8 6h8M8 18h8M7 12h10"/>',
      globe: '<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3c3 3 3 15 0 18M12 3c-3 3-3 15 0 18"/>',
      target: '<circle cx="12" cy="12" r="8"/><circle cx="12" cy="12" r="3"/><path d="M12 2v4M12 18v4M2 12h4M18 12h4"/>',
      radar: '<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="4.5"/><path d="M12 12l6.5-6.5M12 3v2"/>',
      shield: '<path d="M12 3l8 3v6c0 5-3.4 8-8 9-4.6-1-8-4-8-9V6l8-3z"/><path d="M9 12l2 2 4-4"/>',
      overload: '<path d="M12 3L2.5 20h19L12 3z"/><path d="M12 9v5M12 17v.5"/>',
      infection: '<circle cx="12" cy="5" r="2.5"/><circle cx="5" cy="18" r="2.5"/><circle cx="19" cy="18" r="2.5"/><path d="M10.8 7.2L6.2 15.8M13.2 7.2l4.6 8.6M7.5 18h9"/>',
      stealth: '<path d="M3 12s3.8-6.5 9-6.5c2 0 3.8.7 5.3 1.7M21 12s-3.8 6.5-9 6.5c-2 0-3.8-.7-5.3-1.7"/><path d="M3 21L21 3"/>',
      economy: '<circle cx="9" cy="9" r="5.5"/><path d="M14.5 5.5a5.5 5.5 0 1 1-4.5 8.5M7 9h4M9 6.8v4.4"/>',
      connector: '<path d="M12 1v14M7.5 11l4.5 5 4.5-5"/>'
    }
  };
})(window);
