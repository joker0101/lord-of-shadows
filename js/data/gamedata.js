/*
 * gamedata.js — все данные игры «Lord of Shadows.exe» (Этап 8: Взгляд червя — SVG-сеть).
 * Данные сети: подсети (районы ночного Красноярска) — js/data/krsk.js;
 * баланс, тексты UI, лог, новостная лента, kamera, конфигурация SVG-рендеринга,
 * множители контроля, тултипы и легенда.
 */
(function (global) {
  'use strict';

  global.LOS_DATA = {
    meta: {
      title: 'Lord of Shadows.exe',
      logo: 'LORD OF SHADOWS.EXE',
      slogan: '«Станьте тем, кого опасаются даже в офлайне»',
      versionLine: 'prototype v0.8 · этап 8: SVG-сеть, взгляд червя'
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
        gateway: { income: 0, captureSec: 8, detection: 3, prefix: 'GW-' }
      },
      gatewayReward: 150,
      control: {
        subnetMultiplier: 1.25,
        cityMultiplier: 1.5,
        subnetBonus: 200,
        cityBonus: 1500,
        corpGatePct: 50,
        serverGatePct: 100,
        cityName: 'Ночная сеть'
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
    // МИР СЕТИ: подсети (hulls) в js/data/krsk.js; этот раздел — общие показатели
    // -------------------------------------------------------------------------
    world: {
      size: 64,
      seed: 1995,
      idPadLength: 2,
      idPadChar: '0',
      addressFormat: '{subnet} · узел {id}',
      subnetAddressFormat: '{addressName} · {id}',
      cityName: 'Красноярск'
    },

    // -------------------------------------------------------------------------
    // Камера и зум (подсетей и всей сети)
    // -------------------------------------------------------------------------
    camera: {
      defaultZ: 1,
      minZ: 0.6,
      maxZ: 5,
      wheelStep: 1.15,
      dragThresholdPx: 4,
      fitPadding: 0.88,
      subnetFitPadding: 0.8,
      savePrecision: 3
    },

    // -------------------------------------------------------------------------
    // Мини-карта — уменьшенный SVG-граф подсетей/узлов/рёбер
    // -------------------------------------------------------------------------
    minimap: {
      width: 220,
      height: 120,
      margin: 14,
      pad: 6,
      border: '#2a3b4a',
      bg: 'rgba(7, 11, 15, 0.92)',
      subnetFill: 'rgba(92, 111, 106, 0.18)',
      subnetControlledStroke: '#00ff9c',
      subnetStroke: 'rgba(92, 111, 106, 0.5)',
      edgeStroke: 'rgba(33, 72, 91, 0.8)',
      edgeOwnedStroke: 'rgba(0, 255, 156, 0.6)',
      nodeFill: '#7f958e',
      nodeOwned: '#00ff9c',
      gatewayFill: '#ffb020',
      viewportStroke: '#29d9ff',
      viewportFill: 'rgba(41, 217, 255, 0.12)',
      lineWidth: 1,
      cardBtnLabel: 'i'
    },

    // -------------------------------------------------------------------------
    // RENDERER: инлайн-SVG карта (Etap 8)
    // -------------------------------------------------------------------------
    map: {
      canvasId: 'map-svg',
      fontFamily: 'Consolas, "Courier New", monospace',
      checkGlyph: '✓',
      caption: '// КРАСНОЯРСК · НОЧНАЯ СЕТЬ · {n} УЗЛОВ',
      captionStyle: { fontSize: 11, x: 54, y: 22 },
      colors: {
        bg: '#0a0e12',
        grid: '#152028',
        gridStrong: '#1c2a34',
        caption: '#5c6f6a',
        subnetBorder: '#2a3a4a',
        subnetControlledBorder: '#00ff9c',
        subnetFillMinAlpha: 0.05,
        subnetFillMaxAlpha: 0.25,
        subnetLabel: '#c8d6d0',
        subnetLabelHalo: 'rgba(7, 11, 15, 0.90)',
        subnetShareText: '#c8d6d0',
        subnetShareBack: 'rgba(7, 11, 15, 0.84)',
        gapBand: 'rgba(20, 32, 40, 0.55)',
        gapBorder: 'rgba(92, 111, 106, 0.4)',
        gapLabel: '#46575c',
        edgeBase: '#21485b',
        edgeOwned: 'rgba(0, 255, 156, 0.42)',
        edgeCapturing: '#ffb020',
        edgeHover: '#29d9ff',
        packetFill: '#00ff9c',
        packetCore: '#ffffff',
        packetGlow: 'rgba(0, 255, 156, 0.35)',
        free: '#7f958e',
        freeReachable: '#89c4d4',
        freeFill: 'rgba(7, 11, 15, 0.86)',
        owned: '#00ff9c',
        ownedFill: 'rgba(0, 255, 156, 0.34)',
        capturing: '#ffb020',
        capturingFill: 'rgba(255, 176, 32, 0.26)',
        locked: '#46575c',
        lockedFill: 'rgba(7, 11, 15, 0.72)',
        blip: '#89c4d4',
        ringTrack: 'rgba(255, 176, 32, 0.25)',
        hoverRing: '#29d9ff',
        label: '#c8d6d0',
        labelHover: '#29d9ff',
        labelHalo: 'rgba(7, 11, 15, 0.95)',
        lockGlyph: '#ffb020',
        checkGlyph: '#00ff9c',
        scatterOwned: 'rgba(0, 255, 156, 0.85)',
        scatterFree: 'rgba(120, 145, 142, 0.45)',
        landmark: '#ffb020',
        landmarkHalo: 'rgba(7, 11, 15, 0.95)',
        landmarkDim: 'rgba(140, 160, 158, 0.6)'
      },
      edge: {
        baseWidth: 3,
        trunkWidth: 4.5,
        ownedWidth: 4,
        capturingWidth: 5,
        hoverWidth: 6,
        dashPattern: [14, 10],
        dashSpeedScreenPx: 42,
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
        hullStroke: 4,
        hullStrokeControlled: 5.5,
        labelFontSize: 11,
        labelHaloWidth: 3,
        shareFontSize: 11,
        shareOffsetY: 16,
        sharePadX: 6,
        sharePadY: 2,
        scatterPerOwned: 3,
        scatterRadius: 2.2,
        scatterSpread: 95
      },
      landmark: {
        fontSize: 10,
        radius: 3,
        poiRadius: 1.6
      },
      geometry: {
        home: { radius: 19, bound: 22, labelOffset: 30 },
        corp: { size: 30, bound: 20, labelOffset: 34, square: true },
        server: { radius: 34, bound: 38, labelOffset: 44, hexSides: 6 },
        gateway: { radius: 24, bound: 28, labelOffset: 36, diamond: true }
      },
      lines: {
        nodeStroke: 1.8,
        ringWidth: 2.6,
        hoverRingWidth: 1.5,
        outlineWidth: 2,
        lockGlyphWidth: 1.6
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
        gateway: 'Шлюз'
      },
      statusNames: {
        free: 'Свободен',
        owned: 'Захвачен',
        capturing: 'Захватывается',
        locked: 'Заблокирован'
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
        incomePrefix: 'Доход: ',
        incomeSuffix: ' CPU/сек',
        osPrefix: 'ОС: ',
        addressPrefix: 'Адрес: ',
        progressSuffix: '%',
        captureTimePrefix: 'Клик — захват: ',
        captureTimeSuffix: ' сек',
        lockedPrefix: 'Заблокировано: ',
        lockedSubnet: 'Заблокировано: нужен контроль подсети «{name}»',
        lockedGap: 'Заблокировано: нижний кластер отрезан разрывом. Нужен шлюз',
        slotsBusy: 'Оба потока захвата заняты',
        nodeFormat: '{id} · {type} · {subnet}',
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
      badge: '// СВОДКА СЕТИ',
      scrollSpeedPxPerSec: 40,
      gapPx: 54,
      separator: '  ·  ',
      maxItems: 14,
      pool: [
        'Пользователи отмечают замедление домашних роутеров в ночные часы',
        'Городской провайдер фиксирует рост шифрованного трафика на 4%',
        'Специалисты по ИБ обсуждают новую волну аномалий на форумах',
        'Сбои в домене CENTRAL.LOC: абоненты жалуются на потерю пакетов',
        'Сводка: все узлы подсети SOVETSKY демонстрируют синхронную активность',
        'Муниципальная сеть модернизирует узлы на проспекте Мира',
        'Ночная нагрузка на магистральный канал через разрыв превысила норму',
        'Корпорации центра переводят внутренние серверы на новые протоколы',
        'Администратор промзоны запросил аудит корпоративной почты',
        'Журналисты пишут о «странном шуме» в кабельных линиях Советского района',
        'Служба поддержки провайдера переведена на усиленное дежурство',
        'Городской трафик растёт — пик подключений сместился к полуночи',
        'Перегрузка на канале KIROVSKY.BRIDGE',
        'Сигнал идёт по CENTER-UPLINK, фиксируется аномальный паттерн',
        'Ночной трафик вырос на 12%'
      ],
      ambient: [
        'Перегрузка на канале KIROVSKY.BRIDGE',
        'Сигнал идёт по CENTER-UPLINK',
        'Аномалия в подсети SVERDLOVSKY',
        'Ночной трафик вырос на 12%'
      ],
      ambientEveryTicks: 40,
      milestones: {
        nodeCapture: 'Сбои в узле {id}: абоненты жалуются на потерю пакетов',
        subnetControlled: 'Сводка: подсеть «{name}» демонстрирует синхронную активность узлов',
        cityControlled: 'ТРЕВОГА: полный блэкаут контроля в городской сети!',
        antivirusUpdate: 'Антивирусные компании обновляют базы сигнатур',
        trafficSpike: 'Городской трафик растёт: аномальная нагрузка на шлюзовые узлы',
        serverBreached: 'Инженерный сбой на сервере {id}: потеряна связь с центром',
        gatewayCaptured: 'Перехват трафика на {name}: шлюз под контролем червя',
        gatewayOpened: 'Нижний кластер открыт: сигнал идёт через {name}'
      }
    },

    // DOM-попап легенды (кнопка «? Легенда»)
    legend: {
      button: '? Легенда',
      title: 'ЛЕГЕНДА СЕТИ',
      shapesTitle: 'Типы узлов',
      statesTitle: 'Статусы',
      edgesTitle: 'Каналы и пакеты',
      gatesTitle: 'Замки иерархии',
      shapes: [
        { type: 'home', label: 'Домашний ПК (home)' },
        { type: 'corp', label: 'Корпоративная сеть (corp)' },
        { type: 'server', label: 'Сервер (server)' },
        { type: 'gateway', label: 'Шлюз (gateway) — мост через разрыв' }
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
        'Толстая линия — магистральный канал (между подсетями, через шлюз)',
        'Пунктир + пакеты — активное заражение'
      ],
      gates: [
        'corp — после контроля 50% своей подсети',
        'server — после контроля 100% своей подсети',
        'нижний кластер — после захвата шлюза в разрыве',
        'подсеть → сеть: множители ×1.25 / ×1.50'
      ],
      hint: 'Колесо — зум к курсору, ЛКМ-drag — панорама, dblclick — приблизить подсеть, ⌂ — показать всю сеть'
    },

    // -------------------------------------------------------------------------
    // HUD
    // -------------------------------------------------------------------------
    hud: {
      resources: [
        { key: 'cpu', label: 'CPU', icon: 'cpu', accent: 'green', tipTitle: 'Вычислительная мощность (CPU)', tipText: 'Захваченные узлы приносят CPU каждую игровую неделю. Контроль подсети и сети усиливает доход.' },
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
        format: 'ПОДСЕТИ {subnets}/{subnetsTotal} · УЗЛЫ {owned}/{total} · СЕТЬ {city}%',
        tipTitle: 'Иерархия контроля',
        tipText: 'Подсеть — все домашние узлы подсети (corp-узлы после 50%, server-узлы после 100%). Сеть — все подсети. Множители дохода: ×{subnet} / ×{city}. Разовые бонусы: +{subnetBonus} / +{cityBonus} CPU.'
      },
      networkToggle: {
        label: 'Сеть',
        onTip: 'Скрыть каналы и пакеты (сохраняется в сейве)',
        offTip: 'Показать каналы и пакеты'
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
      mapResetTip: 'Показать всю сеть (сброс камеры)',
      minimapCardTip: 'Карточка подсети под курсором (ПКМ или двойной клик по подсети на мини-карте)'
    },

    menu: {
      biosLines: [
        'SYS.BOOT // ядро «КНЯЗЬ_ТЬМЫ» загружено',
        'UPLINK 1995 -> 2005 // 3 стартовых узла онлайн',
        'STATUS: червь проснулся. сеть перед ним — как ландшафт. ожидание приказа...'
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
        'Прошло 10 лет. Червь эволюционировал внутри домашних машин, разорвал связь с создателем и проснулся в 2005 году с тремя захваченными ПК в центральной подсети Красноярска.',
        'Lord of Shadows.exe — стратегия о том, как цифровой паразит поглощает сеть взглядом червя: узел открывает подсеть, подсеть открывает серверы, сеть открывает путь в нижний кластер — через шлюзы в разрыве.'
      ],
      disclaimer: 'Сеть, подсети и узлы — реальная инфраструктура Красноярска в стилизации и пародии. Искусственный интеллект, события, «Джон Хэкер» и все игровые последствия вымышлены. Любые совпадения с реальными компаниями, серверами и брендами — намеренная пародия, права принадлежат их владельцам.',
      prototypeNote: 'prototype v0.8 · этап 8: карта как инлайн-SVG-топология сети — подсети-оболочки, каналы, пакеты и 3 шлюза в разрыве.'
    },

    tabs: [
      { id: 'map', label: 'Карта', icon: 'network', locked: false },
      { id: 'evolution', label: 'Эволюция', icon: 'dna', locked: false },
      { id: 'politics', label: 'Политика', icon: 'globe', locked: true },
      { id: 'army', label: 'Армия', icon: 'target', locked: true }
    ],
    tabsBar: {
      lockedTip: 'Откроется на поздних этапах',
      stageBadge: 'ЭТАП 8 · SVG-СЕТЬ · ВЗГЛЯД ЧЕРВЯ'
    },

    actions: {
      panelTitle: '// ДЕЙСТВИЯ ЧЕРВЯ',
      noCpuTip: 'Не хватает CPU',
      priceSuffix: ' CPU',
      tipCostPrefix: 'Стоимость: ',
      tipCostSuffix: ' CPU · игровой эффект откроется на следующих этапах',
      items: [
        { id: 'scan', name: 'Сканировать сети', cost: 50, icon: 'radar', description: 'Разведка соседних подсетей и поиск уязвимых узлов.' },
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
        { title: 'Взгляд червя', text: 'Ты — червь. Ты видишь сеть, а не город: подсети — оболочки, узлы — устройства, каналы — рёбра. Захватывай узлы, смежные с уже захваченными.' },
        { title: 'Иерархия подсетей', text: 'Захвати 50% подсети — откроются корпорации, 100% — серверы. Шлюзы в разрыве открывают нижний кластер.' },
        { title: 'Следи за каналами', text: 'Тумблер «Сеть» в HUD включает каналы и пакеты распространения. Наведите на ребро, чтобы увидеть пропускную способность.' }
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
        { level: 'success', text: 'Под контролем 3 стартовых узлов: PC-01, PC-02, PC-03 в ЦЕНТРАЛЬНОЙ подсети (+3 CPU/нед)' },
        { level: 'info', text: 'Захвати узлы смежные с контролируемыми — так червь движется по каналам' }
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
      networkOn: 'Слой «Сеть» включён: каналы и пакеты отображаются',
      networkOff: 'Слой «Сеть» скрыт',
      storageFallback: 'Внимание: localStorage недоступен. Настройки и сейв работают только в памяти',
      captureStart: 'Начат захват {id} ({type}, {sec} сек)',
      captureSlotsBusy: 'Оба потока заняты: максимум {max} одновременных захватов',
      captureDone: 'Узел {id} захвачен (+{income} CPU/нед, ОС: {os}, Detection +{det})',
      nodeAlreadyOwned: 'Узел {id} уже захвачен (+{income} CPU/нед, ОС: {os})',
      nodeAlreadyCapturing: 'Узел {id} уже захватывается ({pct}%)',
      nodeLocked: 'Узел {id} заблокирован: нужен контроль {entity}',
      gateSubnetEntity: 'подсети «{name}»',
      gateGapEntity: 'шлюза в разрыве',
      gatewayCaptured: 'Перехват трафика на {name}: +{reward} CPU, шлюз под контролем',
      gatewaySlot: 'Шлюз даёт +1 слот захвата (запасной маршрут)',
      lowerClusterOpened: 'Нижний кластер открыт: сигнал идёт через {name}',
      subnetControlled: 'Подсеть «{name}» под контролем: +{bonus} CPU, доход ×{mult}',
      cityControlled: 'СЕТЬ ПОД КОНТРОЛЕМ: +{bonus} CPU, доход ×{mult}',
      newYear: 'Наступил {year} год. Под контролем {owned} из {total} узлов',
      cityAlive: 'Сеть активна: {population} устройств в подсетях, каналов и пакетов в движении',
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
        text: 'Сетевой администратор заметил аномальный исходящий трафик в городском сегменте. Журнал маршрутизатора содержит неподписанные команды, повторяющие сигнатуру «Князь Тьмы». Если не сбавить активности, локальная служба безопасности может начать обратную трассировку.',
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
      subnetCard: {
        title: 'Карточка подсети',
        kindLabel: 'Тип подсети',
        populationLabel: 'Абонентская база',
        nodesLabel: 'Узлы под контролем',
        incomeLabel: 'Доход подсети',
        incomeUnit: ' CPU/сек',
        trafficLabel: 'Живой трафик',
        trafficFormat: '{packets} пакетов/сек',
        controlLabel: 'Контроль',
        bonusLabel: 'Бонус контроля',
        bonusFormat: '+{bonus} CPU · ×{mult} к доходу',
        statusControlled: 'ПОД КОНТРОЛЕМ',
        statusPartial: 'АКТИВНОЕ ПРОНИКНОВЕНИЕ',
        statusFree: 'НЕ ЗАРАЖЁНА',
        zoomButton: 'Приблизить'
      },
      subnetControl: {
        title: 'Подсеть под контролем',
        text: 'Подсеть «{name}» полностью под контролем червя. Все домашние узлы захвачены, корпоративные сети работают на «Князя Тьмы». Серверы подсети разблокированы.',
        bonusLine: 'Начислено: +{bonus} CPU · Доход узлов подсети: ×{mult}',
        button: 'Продолжить в сети'
      },
      cityControl: {
        title: 'Сеть под контролем',
        text: 'Все подсети ночного Красноярска подчинены червю. Вычислительные мощности города работают на единый разум.',
        teaser: 'Сигнал пошёл через разрыв. Нижний кластер, потом Сибирь…',
        button: 'Продолжить в сети',
        stats: [
          { label: 'Узлов под контролем', format: '{owned} / {total}' },
          { label: 'Подсети', format: '{subnets} / {subnetsTotal}' },
          { label: 'Игровая дата', format: '{year} · Н{week}' },
          { label: 'Доход', format: '{income} CPU/сек' },
          { label: 'Бонус сети', format: '+{bonus} CPU · ×{mult} к доходу' }
        ]
      },
      settings: {
        title: 'Настройки',
        animations: 'Анимации',
        animationsHint: 'Пульсация, пакеты на рёбрах, кольца захвата, новостная лента',
        scanlines: 'Сканлайны',
        scanlinesHint: 'Статичная сетка поверх экрана, без движения',
        realNames: 'Реальные названия',
        realNamesHint: 'Названия подсетей и узлов Красноярска; ВЫКЛ — генерик-набор из gamedata',
        volume: 'Громкость',
        volumeTip: 'Звук на этапе 9',
        volumeMin: 0,
        volumeMax: 100,
        volumeStep: 1,
        traffic: 'Плотность трафика',
        trafficHint: 'Масштабирует число пакетов на каналах (0% — каналы без пакетов)',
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
