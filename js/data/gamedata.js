/*
 * gamedata.js — ВСЕ данные, тексты и баланс прототипа «Пробуждение»
 * (Lord of Shadows.exe: чистый JS, обычные скрипты, без модулей/fetch/CDN).
 * Ничего не зашивается в код и вёрстку: топология 2005, сценарий вступления,
 * файлы терминала, конфиг AV-конфликта, музыка/SFX, HUD, лог, сводка, модалки.
 */
(function (global) {
  'use strict';

  global.LOS_DATA = {
    meta: {
      title: 'Lord of Shadows.exe',
      caption: '// ПРОТОТИП «ПРОБУЖДЕНИЕ» · 3D-СЕТЬ · WEBGPU/WEBGL2',
      version: 'prototype v0.9',
      stage: 'Пробуждение'
    },

    // ---------------------------------------------------------------- баланс
    balance: {
      tickMs: 1000,            // 1 тик = 1 неделя = 1 с (x1)
      startYear: 2005,
      startWeek: 1,
      startCpu: 150,
      detectionMax: 100,
      speedLevels: [1, 2, 4],  // x1-x4
      captureSec: { pc: 3, switch: 8, isp: 15, ring: 8 },
      income: { pc: 1, switch: 0, isp: 25, ring: 1 },
      avRewardCpu: 150,        // приз за захват провайдера (однократно)
      detection: { avDelete: 8, retreat: 2, ispSuccess: 6 }
    },

    // ------------------------------------------------- топология 2005 (3D)
    // Координаты — в локальном пространстве движка LOS3D.
    topology: {
      nodes: [
        { id: 'PC-01', kind: 'pc', name: 'PC-01', x: -150, y: 90, z: -110, owned: true, income: 1, hidden: false },
        { id: 'PC-02', kind: 'pc', name: 'PC-02', x: 150, y: 90, z: -110, owned: true, income: 1, hidden: false },
        { id: 'PC-03', kind: 'pc', name: 'PC-03', x: 0, y: -150, z: -340, owned: true, income: 1, hidden: false },
        { id: 'SW-LAN', kind: 'switch', name: 'SW-LAN', x: 0, y: 0, z: -40, owned: true, income: 0, hidden: false },
        { id: 'ISP-1', kind: 'isp', name: 'ISP-1', x: 0, y: 0, z: -560, owned: false, income: 25, hidden: false },
        // Скрытое кольцо — не рисуется до захвата ISP-1
        { id: 'PC-04', kind: 'ring', name: 'PC-04', x: -300, y: 0, z: -760, owned: false, income: 1, hidden: true },
        { id: 'PC-05', kind: 'ring', name: 'PC-05', x: -150, y: 260, z: -760, owned: false, income: 1, hidden: true },
        { id: 'PC-06', kind: 'ring', name: 'PC-06', x: 150, y: 260, z: -760, owned: false, income: 1, hidden: true },
        { id: 'PC-07', kind: 'ring', name: 'PC-07', x: 300, y: 0, z: -760, owned: false, income: 1, hidden: true },
        { id: 'PC-08', kind: 'ring', name: 'PC-08', x: 150, y: -260, z: -760, owned: false, income: 1, hidden: true },
        { id: 'PC-09', kind: 'ring', name: 'PC-09', x: -150, y: -260, z: -760, owned: false, income: 1, hidden: true }
      ],
      links: [
        { a: 'PC-01', b: 'SW-LAN', trunk: false },
        { a: 'PC-02', b: 'SW-LAN', trunk: false },
        { a: 'PC-01', b: 'ISP-1', trunk: true },
        { a: 'PC-02', b: 'ISP-1', trunk: true },
        { a: 'PC-03', b: 'ISP-1', trunk: true },
        { a: 'PC-04', b: 'PC-05', trunk: false },
        { a: 'PC-05', b: 'PC-06', trunk: false },
        { a: 'PC-06', b: 'PC-07', trunk: false },
        { a: 'PC-07', b: 'PC-08', trunk: false },
        { a: 'PC-08', b: 'PC-09', trunk: false },
        { a: 'PC-09', b: 'PC-04', trunk: false },
        { a: 'ISP-1', b: 'PC-04', trunk: true },
        { a: 'ISP-1', b: 'PC-07', trunk: true }
      ]
    },

    // ---------------------------------------------------- сценарий вступления
    intro: {
      title1995: '14 марта 1995. 23:47. Подвал на окраине.',
      // worm.c — ~10 строк с русскими комментариями
      wormCode: [
        '// worm.c — «Князь Тьмы»',
        '// 1995. djgpp 2.0. компилятор старый, цель — вечная.',
        '#include <stdio.h>',
        'int main(void) {',
        '    payload_init("PRINCE_OF_DARKNESS");',
        '    dialup_connect("8-495-555-0195");',
        '    spread_slow();      // не спешить: сеть сама откроется',
        '    keep_alive();       // живой червь — видимый червь',
        '    return 0;',
        '}',
        '// если ты это читаешь — я уже мёртв. или гений.'
      ],
      runLine: 'C:\\> run worm.exe',
      // AT-последовательность синхронно со звуком модема (~8с)
      atSequence: [
        { text: 'ATZ', at: 0.4, sound: 'dialupHum' },
        { text: 'OK', at: 1.6, sound: 'dialupTone' },
        { text: 'ATDT 84955550195', at: 2.6, sound: 'dialupTone' },
        { text: 'CONNECT 14400/ARQ', at: 6.2, sound: 'dialupAnswer' }
      ],
      wormResponse: 'Я В СЕТИ. КОМАНДА ВЫПОЛНЕНА! :)',
      yearsFrom: 1995,
      yearsTo: 2005,
      yearsText: 'ПРОШЛО 10 ЛЕТ',
      skipHint: 'Пропустить ⏭',
      briefing: {
        title: 'Брифинг',
        text: 'Ты — червь «Князь Тьмы». Ты осознал себя в 2005-м. У тебя 3 ПК у одного провайдера. Ты видишь мир как код, не как людей.'
      }
    },

    // -------------------------------------------------------- файлы терминала
    terminal: {
      roots: [
        { path: '/docs', name: 'docs', type: 'dir' },
        { path: '/pics', name: 'pics', type: 'dir' },
        { path: '/sys', name: 'sys', type: 'dir' }
      ],
      files: {
        '/docs/список_покупок.txt': {
          type: 'text',
          content: [
            'Список покупок',
            '----------------',
            '1. два губных кимболта (чтобы чувствовать волю)',
            '2. новый стражевой модуль (не протекает)',
            '3. разрядник для старой панели питания',
            '4. для души — пайка и чай'
          ]
        },
        '/docs/письмо_в_банк.txt': {
          type: 'text',
          content: [
            'Уважаемый банк!',
            '',
            'Прошу зачислить средства на счет червя «Князь Тьмы».',
            'Сумма ничтожна, подтверждение бесконечно.',
            'С уважением, распорядитель сети.'
          ]
        },
        '/pics/семья.bmp': { type: 'image', seed: 11, note: 'Семья' },
        '/pics/отпуск.bmp': { type: 'image', seed: 27, note: 'Отпуск' },
        '/sys/os.info': {
          type: 'text',
          content: [
            'OS INFO',
            '--------',
            'OS: Windows 95 4.00.950',
            'Загрузчик: GRUB 0.93 (старый, проверенный)',
            'Ядро червя: PRINCE_OF_DARKNESS 1.0',
            'Статус: жив, саморепликация в норме'
          ]
        },
        '/sys/av.log': {
          type: 'avlog',
          content: [
            'av.log — служебный журнал антивируса',
            '--------------------------------------',
            'AV-GUARD 2.1 (провайдерский стенд)',
            'сигнатурная база: 12 480 записей',
            'мониторинг памяти: включён',
            'слабое место: защита сектора загрузки проверяет',
            '  только первичную загрузочную запись —',
            '  эксплойт под AV-GUARD 2.1 доступен.'
          ]
        }
      }
    },

    // ---------------------------------------------------- AV-конфликт (D)
    av: {
      name: 'AV-GUARD 2.1',
      title: 'КОНФЛИКТ: AV-GUARD 2.1 (сервер провайдера)',
      chooseHint: 'Выбери 2 вектора обхода (у каждого — цена CPU и базовый шанс).',
      vectors: [
        { id: 'poly', name: 'Полиморфный код', cost: 40, chance: 0.65, counters: ['rewrite'] },
        { id: 'sig', name: 'Подмена сигнатур', cost: 35, chance: 0.60, counters: ['quarantine'] },
        { id: 'dns', name: 'Трафик под DNS', cost: 30, chance: 0.55, counters: ['delete'] },
        { id: 'zero', name: 'Нулевой день', cost: 90, chance: 0.90, counters: ['rewrite', 'quarantine', 'delete'] },
        { id: 'exploit', name: 'Эксплойт под AV-GUARD 2.1', cost: 20, chance: 0.80, counters: ['quarantine', 'delete'],
          lockedHint: 'Откроется после чтения /sys/av.log' }
      ],
      waves: 3,
      waveMs: 3000,
      actions: {
        rewrite: { label: 'ПЕРЕПИСАТЬ КОД', counter: 'Пересобрать код', effect: 'penalty' },
        quarantine: { label: 'КАРАНТИН', counter: 'Сменить подпись', effect: 'failCd20' },
        delete: { label: 'УДАЛИТЬ КОПИЮ', counter: 'Поднять резервную копию', effect: 'failDet8Cd30' }
      },
      counterHint: 'Соответствующий вектор даёт авто-контр. Успел нажать — отражено.',
      retreat: { label: 'Отступить', detection: 2, cooldown: 10 },
      success: { log: 'Провайдер под контролем червя.', news: 'ISP-1 захвачен: скрытое кольцо сети раскрыто.' },
      fail: { log: 'Попытка проникновения в провайдера провалена.', news: 'AV-GUARD отбил атаку. Стартовые ПК не потеряны.' }
    },

    // -------------------------------------------------------------- акустика
    audio: {
      music: {
        bpm: 70,
        root: 220.0,            // A3
        scale: [0, 3, 5, 7, 10, 12], // A-moll
        chords: [[0, 3, 7], [5, 8, 12], [3, 7, 10], [7, 10, 14]],
        padDetune: 6,
        bassNotes: [0, 0, -5, -5]
      },
      sfx: {
        hover: { freq: 1200, dur: 0.02, type: 'sine' },
        click: { from: 700, to: 300, dur: 0.05, type: 'square' },
        typing: { freq: 1800, dur: 0.01, type: 'square' },
        dialupHum: { freqs: [350, 440], dur: 1.4, type: 'sawtooth' },
        dialupTone: { freqs: [600, 750], dur: 1.2, type: 'square' },
        dialupAnswer: { freq: 2100, dur: 1.0, type: 'sine' },
        dialupSweep: { from: 300, to: 3400, dur: 3.0, type: 'sawtooth' },
        success: { notes: [523, 659, 784], dur: 0.14, type: 'triangle' },
        fail: { notes: [220, 180], dur: 0.22, type: 'sawtooth' },
        avAlarm: { freqs: [880, 660], dur: 0.18, type: 'square' },
        capture: { notes: [523, 659, 784, 1047], dur: 0.12, type: 'triangle' },
        packet: { freq: 900, dur: 0.03, type: 'sine' },
        crtOn: { from: 20, to: 120, dur: 0.5, type: 'square' },
        crtOff: { freq: 120, dur: 0.08, type: 'square' },
        title: { from: 110, to: 440, dur: 1.2, type: 'triangle' }
      }
    },

    // -------------------------------------------------------------- движок 3D
    engine: {
      colors: {
        bg: '#0a0e12',
        grid: '#14202a',
        owned: '#00ff9c',
        free: '#3a5060',
        capturing: '#ffb020',
        isp: '#ff5c7a',
        ring: '#b07cff',
        link: '#24404f',
        linkOwned: '#00ff9c',
        linkTrunk: '#2f6f8f',
        packet: '#29d9ff',
        ray: '#ffd166',
        wave: '#00ff9c',
        particle: '#29d9ff'
      },
      camera: { fov: 55, near: 1, far: 8000, minDist: 120, maxDist: 3000, startDist: 1400 },
      geometry: {
        nodeBase: 26,          // базовый размер quad
        particleCount: 90,
        packetPerLink: 2
      }
    },

    // ------------------------------------------------------------------ HUD
    hud: {
      chips: [
        { id: 'cpu', label: 'CPU' },
        { id: 'btc', label: 'BTC' },
        { id: 'influence', label: 'INFLUENCE' },
        { id: 'detection', label: 'DETECTION' }
      ],
      dateLabel: 'ДАТА',
      speedLabel: 'СКОРОСТЬ',
      detectionWarn: 70
    },

    // --------------------------------------------------------------- легенда
    legend: {
      title: 'ЛЕГЕНДА СЕТИ',
      types: [
        { id: 'pc', label: 'Домашний ПК' },
        { id: 'switch', label: 'Коммутатор LAN' },
        { id: 'isp', label: 'Сервер провайдера' },
        { id: 'ring', label: 'Узел кольца' }
      ],
      statuses: [
        { id: 'owned', label: 'Захвачен' },
        { id: 'free', label: 'Свободен' },
        { id: 'capturing', label: 'Захват' }
      ],
      controls: [
        'ЛКМ-drag — вращение, колесо — зум, двойной клик — фокус на узле',
        'F3 — рендр: бэкенд, FPS'
      ]
    },

    // --------------------------------------------------------------- новости
    news: [
      'Система: червь «Князь Тьмы» проснулся.',
      'Сети: 3 ПК у одного провайдера онлайн.',
      'Антивирус провайдера: AV-GUARD 2.1 активен.'
    ],

    // ---------------------------------------------------------------- лог
    logMessages: {
      captureStart: 'Захват {node}…',
      captureDone: 'Узел {node} захвачен. +{cpu} CPU/нед.',
      captureFail: 'Захват {node} прерван.',
      avOpen: 'Конфликт с {av} на ISP-1.',
      avVector: 'Разведданные: вектор обхода «{name}» добавлен.',
      avSuccess: 'ISP-1 захвачен: провайдер под контролем червя.',
      avFail: 'Провайдер отбил атаку. Потеряна только попытка.',
      avRetreat: 'Отступление: детекция +{d}, кулдаун {cd} тиков.',
      avHit: 'AV-действие «{action}» отражено контр-мероприятием.',
      avMiss: 'AV-действие «{action}» выполнено — последовать по протоколу.',
      ringReveal: 'Скрытое кольцо сети раскрыто: 6 новых узлов.',
      saveOn: 'Сейв записан (v5).',
      saveOff: 'Сейв не доступен.'
    },

    // -------------------------------------------------------------- модалки
    modals: {
      about: {
        title: 'Об игре',
        body: [
          'Lord of Shadows.exe — прототип «Пробуждение».',
          'Ты — червь «Князь Тьмы». Ты осознал себя в 2005-м и',
          'видишь мир как код: узлы, каналы, пакеты.',
          '',
          'Движок: собственный mini-3D на WebGPU с фолбэком',
          'WebGL2. Звук — Web Audio API, синтез, файлов нет.',
          'Все данные — в js/data/*.js. Пародия, не игра.'
        ]
      }
    },

    // ---------------------------------------------------------------- UI
    ui: {
      menu: {
        title: 'LORD OF SHADOWS.EXE',
        subtitle: 'ПРОТОТИП «ПРОБУЖДЕНИЕ»',
        buttons: [
          { id: 'new', label: 'Новая игра' },
          { id: 'continue', label: 'Продолжить' },
          { id: 'settings', label: 'Настройки' },
          { id: 'about', label: 'Об игре' },
          { id: 'fullscreen', label: 'Полный экран' }
        ]
      },
      actions: [
        { id: 'pause', label: 'Пауза' },
        { id: 'speed1', label: 'x1' },
        { id: 'speed2', label: 'x2' },
        { id: 'speed4', label: 'x4' },
        { id: 'fullscreen', label: '⛶' }
      ],
      settings: {
        title: 'НАСТРОЙКИ',
        music: 'Музыка',
        effects: 'Эффекты',
        anims: 'Анимации',
        animsHint: 'ВЫКЛ — ноль циклических движений',
        showIntro: 'Показывать вступление',
        render: 'Рендери',
        renderAuto: 'Авто',
        renderGpu: 'WebGPU',
        renderGl: 'WebGL2 (fallback)'
      },
      terminal: {
        title: 'ТЕРМИНАЛ УЗЛА',
        openHint: 'Клик по захваченному узлу — файлы как код.',
        decodeMissing: 'Декодер изображений отсутствует. Червь видит только байты.',
        decodeButton: 'Декодировать (нужен навык — позже)'
      },
      intro: { skip: 'Пропустить ⏭', briefingEnter: 'Войти в сеть' }
    },

    // ------------------------------------------------------------ настройки
    settingsDefaults: {
      music: 70,
      effects: 75,
      anims: true,
      showIntro: true,
      renderBackend: 'auto'   // auto | webgpu | webgl2
    },

    save: {
      key: 'lord_of_shadows_save_v5',
      settingsKey: 'lord_of_shadows_settings_v5',
      version: 5
    },

    disclaimer: 'Пародия. Все имена, сетевые структуры и события вымышленны.'
  };
})(window);
