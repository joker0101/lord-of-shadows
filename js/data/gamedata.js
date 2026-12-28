/*
 * gamedata.js — ВСЕ данные, тексты и баланс прототипа «Пробуждение» (Этап 2: Глубина опоры)
 * (Lord of Shadows.exe: чистый JS, обычные скрипты, без модулей/fetch/CDN).
 * Ничего не зашивается в код и вёрстку: топология 1995, сценарий вступления (1985),
 * файлы терминала, конфиг AV/ hiding-миниигры, эволюция-плагины, файлы-подсказки,
 * 8-бит музыка/SFX, HUD, лог, сводка, модалки.
 */
(function (global) {
  'use strict';

  global.LOS_DATA = {
    meta: {
      title: 'Lord of Shadows.exe',
      caption: '// ПРОТОТИП «ПРОБУЖДЕНИЕ» · 3D-СЕТЬ · WEBGPU/WEBGL2/2D',
      version: 'prototype v1.0',
      stage: 'Пробуждение · Глубина опоры'
    },

    // ---------------------------------------------------------------- баланс
    balance: {
      tickMs: 1000,            // 1 тик = 1 неделя = 1 с (x1)
      startYear: 1995,
      startWeek: 1,
      startCpu: 150,
      detectionMax: 100,
      speedLevels: [1, 2, 4],  // x1-x4
      captureSec: { pc: 3, switch: 8, isp: 15, ring: 8 },
      avRewardCpu: 150,        // приз за захват провайдера (однократно)
      detection: { avDelete: 8, retreat: 2, ispSuccess: 6 },
      // дренаж / риск
      drain: {
        min: 0, max: 50, step: 5, default: 10,
        noticeBase: 0.004,      // 0.4% × (drain/10)^2 × (0.7 + 0.3·def)
        quietTicks: 20,         // «тихий» режим после успешного скрытия
        quietIncomeMult: 0.5
      },
      power: { home: 10, corp: 50, server: 250, isp: 250 },
      defense: { home: [1, 2], corp: 3, server: [4, 5], isp: 5 },
      steal: { dataMin: 1, dataMax: 3, cpuCost: 10 }
    },

    // ------------------------------------------------- топология 1995 (3D)
    // Координаты — в локальном пространстве движка LOS3D.
    // power: мощность ПК (income = round(power × drain/100)); defense: 1–6.
    topology: {
      nodes: [
        { id: 'PC-01', kind: 'pc', name: 'PC-01', x: -150, y: 90, z: -110, owned: true, hidden: false, power: 10, defense: 2, hintFile: '/docs/passwd.txt' },
        { id: 'PC-02', kind: 'pc', name: 'PC-02', x: 150, y: 90, z: -110, owned: true, hidden: false, power: 10, defense: 1, hintFile: '/docs/passwd.txt' },
        { id: 'PC-03', kind: 'pc', name: 'PC-03', x: 0, y: -150, z: -340, owned: true, hidden: false, power: 10, defense: 2, hintFile: '/docs/passwd.txt' },
        { id: 'SW-LAN', kind: 'switch', name: 'SW-LAN', x: 0, y: 0, z: -40, owned: true, hidden: false, power: 50, defense: 3, hintFile: '/sys/net_map.cfg' },
        { id: 'ISP-1', kind: 'isp', name: 'ISP-1', x: 0, y: 0, z: -560, owned: false, hidden: false, power: 250, defense: 5, hintFile: '/sys/av.log' },
        // Скрытое кольцо — не рисуется до захвата ISP-1
        { id: 'PC-04', kind: 'ring', name: 'PC-04', x: -300, y: 0, z: -760, owned: false, hidden: true, power: 10, defense: 1, hintFile: '/docs/passwd.txt' },
        { id: 'PC-05', kind: 'ring', name: 'PC-05', x: -150, y: 260, z: -760, owned: false, hidden: true, power: 10, defense: 2, hintFile: '/docs/passwd.txt' },
        { id: 'PC-06', kind: 'ring', name: 'PC-06', x: 150, y: 260, z: -760, owned: false, hidden: true, power: 10, defense: 1, hintFile: '/docs/passwd.txt' },
        { id: 'PC-07', kind: 'ring', name: 'PC-07', x: 300, y: 0, z: -760, owned: false, hidden: true, power: 10, defense: 2, hintFile: '/docs/passwd.txt' },
        { id: 'PC-08', kind: 'ring', name: 'PC-08', x: 150, y: -260, z: -760, owned: false, hidden: true, power: 10, defense: 1, hintFile: '/docs/passwd.txt' },
        { id: 'PC-09', kind: 'ring', name: 'PC-09', x: -150, y: -260, z: -760, owned: false, hidden: true, power: 10, defense: 2, hintFile: '/docs/passwd.txt' }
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
      title1985: '14 марта 1985. 23:47. Подвал на окраине.',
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
      yearsFrom: 1985,
      yearsTo: 1995,
      yearsText: 'ПРОШЛО 10 ЛЕТ',
      skipHint: 'Пропустить ⏭',
      briefing: {
        title: 'Брифинг',
        text: 'Ты — червь «Князь Тьмы». Ты осознал себя в 1995-м. У тебя 3 ПК у одного провайдера. Ты видишь мир как код, не как людей.'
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
        '/docs/passwd.txt': {
          type: 'passwd',
          content: [
            'passwd.txt — список учётных записей',
            '--------------------------------------',
            'root: защищён (нужна эксплойт-модуль)',
            'user: <чужой пароль> — захват соседнего ПК мгновенно',
            'note: украдено с этого узла.'
          ],
          hint: 'passwd'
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
          ],
          hint: 'avlog'
        },
        '/sys/net_map.cfg': {
          type: 'netmap',
          content: [
            'net_map.cfg — маршрутизация провайдера',
            '------------------------------------------',
            'ISP-1: мощность 250, защита 5',
            'тракты: PC-01/02/03 → ISP-1 ( trunk )',
            'кольцо PC-04…PC-09 скрыто до захвата сервера.'
          ],
          hint: 'netmap'
        }
      }
    },

    // ---------------------------------------------------- AV-конфликт (D)
    av: {
      name: 'AV-GUARD 2.1',
      title: 'КОНФЛИCT: AV-GUARD 2.1 (сервер провайдера)',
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

    // -------------------------------------------------- hiding-миниигра (скрыться)
    hiding: {
      title: 'СКРЫТЬСЯ ОТ АНТИВИРУСА',
      hint: 'AV-GUARD заметил тормоза. Выбери контр-действие до конца телеграфа.',
      waves: 3,
      waveMs: 2500,
      actions: [
        { id: 'scan', label: 'СКАН ПРОЦЕССОВ', counter: 'Маскировать процесс', cpuCost: 30 },
        { id: 'sum', label: 'КОНТРОЛЬНАЯ СУММА ПАМЯТИ', counter: 'Уйти в RAM', cpuCost: 50 },
        { id: 'audit', label: 'ПОЛЫЙ АУДИТ', counter: 'Подставная копия', cpuCost: 80 }
      ]
    },

    // -------------------------------------------------------- эволюция (плагины)
    evolution: {
      title: 'ЭВОЛЮЦИЯ — МОДУЛИ ЯДРА',
      kernelTitle: 'ЯДРО КНЯЗЯ',
      buyHint: 'Купить модуль — червь впишет его в свой код.',
      branches: [
        { id: 'infect', label: 'Заражение', color: '#ff5c7a' },
        { id: 'stealth', label: 'Стелс', color: '#3fd27a' },
        { id: 'manip', label: 'Манипуляция', color: '#7aa2ff' }
      ],
      modules: [
        { id: 'mod_spread_01', branch: 'infect', name: 'mod_spread_01', icon: 'chip', cost: 100,
          desc: '−15% времени захвата/ур', req: null },
        { id: 'mod_thread_02', branch: 'infect', name: 'mod_thread_02', icon: 'chip', cost: 250,
          desc: '+1 слот захвата/ур (база 2)', req: 'mod_spread_01' },
        { id: 'mod_quiet_03', branch: 'infect', name: 'mod_quiet_03', icon: 'chip', cost: 600,
          desc: '−1 detection за захват/ур', req: 'mod_thread_02' },
        { id: 'mod_resist_04', branch: 'infect', name: 'mod_resist_04', icon: 'shield', cost: 1500,
          desc: '−10% штрафов провала AV/ур', req: 'mod_quiet_03' },
        { id: 'mod_decay_01', branch: 'stealth', name: 'mod_decay_01', icon: 'eye', cost: 100,
          desc: '+0.05 спада detection/тик/ур', req: null },
        { id: 'mod_false_02', branch: 'stealth', name: 'mod_false_02', icon: 'eye', cost: 250,
          desc: '−20% прироста detection/ур', req: 'mod_decay_01' },
        { id: 'mod_crypt_03', branch: 'stealth', name: 'mod_crypt_03', icon: 'eye', cost: 600,
          desc: '−10% прироста detection/ур', req: 'mod_false_02' },
        { id: 'mod_sig_04', branch: 'stealth', name: 'mod_sig_04', icon: 'eye', cost: 1500,
          desc: '+0.1 спада/тик/ур и −15% шанса заметности/ур', req: 'mod_crypt_03' },
        { id: 'mod_decode_01', branch: 'manip', name: 'mod_decode_01', icon: 'code', cost: 100,
          desc: 'Декодер изображений (нужно data ≥3)', req: null, dataReq: 3 },
        { id: 'mod_read_02', branch: 'manip', name: 'mod_read_02', icon: 'code', cost: 250,
          desc: '+5% к шансу вектора AV за прочитанный файл', req: 'mod_decode_01' },
        { id: 'mod_cheap_03', branch: 'manip', name: 'mod_cheap_03', icon: 'code', cost: 600,
          desc: '−10% цен векторов AV/ур', req: 'mod_read_02' },
        { id: 'mod_window_04', branch: 'manip', name: 'mod_window_04', icon: 'code', cost: 1500,
          desc: '+0.5с окну контр-действий/ур', req: 'mod_cheap_03' }
      ],
      icons: {
        chip: 'M7 7h10v10H7zM10 4v2M14 4v2M10 18v2M14 18v2M4 10h2M4 14h2M18 10h2M18 14h2',
        key: 'M10 12a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM10 12v8M10 16h5',
        eye: 'M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12zM12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6z',
        shield: 'M12 2l8 3v7c0 5-3.5 8-8 9-4.5-1-8-4-8-9V5z',
        needle: 'M5 19L19 5M5 19l-2 1M19 5l1-2',
        code: 'M9 8l-5 4 5 4M15 8l5 4-5 4'
      }
    },

    // -------------------------------------------------------------- акустика
    audio: {
      // 8-бит каналы: 2 pulse + triangle-бас + noise-ударные
      channels: {
        pulse1: { type: 'square', gain: 0.09 },
        pulse2: { type: 'square', gain: 0.06 },
        tri: { type: 'triangle', gain: 0.13 },
        noise: { gain: 0.07 }
      },
      // 10 треков синтезом (NES-каналы: 2 pulse + triangle + noise).
      // Список для меню + контексты автосмены (приоритет: конфликт > потеря >
      // паранойя > ядро > ISP-взят > старт > тихий). Интро: 01 -> 02.
      trackList: [
        { id: 'basement_1985', name: 'Подвал 1985', bpm: 70, context: 'интро, набор кода' },
        { id: 'dialup_seance', name: 'Dial-Up Séance', bpm: 70, context: 'интро, модем/AT' },
        { id: 'awakening', name: 'Пробуждение', bpm: 100, context: 'меню по умолчанию' },
        { id: 'three_machines', name: 'Три машины', bpm: 80, context: 'старт партии (≤4 узла)' },
        { id: 'quiet_drain', name: 'Тихий дренаж', bpm: 70, context: 'drain ≤15, detection <40' },
        { id: 'paranoia', name: 'Паранойя', bpm: 90, context: 'drain ≥25 или detection ≥40' },
        { id: 'av_guard', name: 'AV-GUARD', bpm: 120, context: 'AV-конфликт / hiding' },
        { id: 'loss', name: 'Потеря', bpm: 60, context: 'узел lost' },
        { id: 'prince_kernel', name: 'Ядро Князя', bpm: 85, context: 'панель Эволюция/Ядро' },
        { id: 'prince_theme', name: 'Князь Тьмы (тема)', bpm: 110, context: 'взятие ISP / победа' }
      ],
            tracks: {
        basement_1985: {
          bpm: 70, root: 196, leadType: 'square', leadGain: 0.10, padGain: 0.06, bassGain: 0.13, drumsGain: 0.08,
          keyRoot: 440, chordsDeg: [1, 6, 3, 7],
          lead: [1, 0, 3, 0, 5, 0, 3, 0], leadStep: '8n',
          bass: [1, 1, 1, 1, 1, 1, 1, 1], bassStep: '8n',
          drums: '........', counterLead: null
        },
        dialup_seance: {
          bpm: 70, root: 165, leadType: 'sine', leadGain: 0.08, padGain: 0.10, bassGain: 0.09, drumsGain: 0.06,
          keyRoot: 165, chordsDeg: [1, 5],
          lead: [], leadStep: '8n',
          bass: [1, 1, 1, 1, 1, 1, 1, 1], bassStep: '8n',
          drums: '........', counterLead: null
        },
        awakening: {
          bpm: 100, root: 220, leadType: 'square', leadGain: 0.11, padGain: 0.06, bassGain: 0.12, drumsGain: 0.09,
          keyRoot: 440, chordsDeg: [1, 3, 6, 7],
          lead: [1, 3, 5, 8, 5, 3, 1, 3, 7, 8, 10, 8, 7, 3, 5, 3], leadStep: '16n',
          bass: [1, 1, 1, 1, 6, 6, 7, 7], bassStep: '8n',
          drums: 'K.H.S.H.', counterLead: null
        },
        three_machines: {
          bpm: 80, root: 174, leadType: 'square', leadGain: 0.09, padGain: 0.06, bassGain: 0.12, drumsGain: 0.08,
          keyRoot: 293.66, chordsDeg: [1, 6, 3, 7],
          lead: [1, 0, 4, 0, 4, 0, 4, 3], leadStep: '8n',
          bass: [1, 1, 6, 6, 3, 3, 7, 7], bassStep: '8n',
          drums: '..H...H.', counterLead: null
        },
        quiet_drain: {
          bpm: 70, root: 165, leadType: 'square', leadGain: 0.07, padGain: 0.09, bassGain: 0.11, drumsGain: 0.05,
          keyRoot: 329.63, chordsDeg: [1, 6, 3, 7],
          lead: [5, 0, 0, 0, 6, 0, 0, 0, 8, 0, 0, 0, 6, 0, 5, 0], leadStep: '16n',
          bass: [1, 1, 1, 1, 1, 1, 1, 1], bassStep: '8n',
          drums: '........', counterLead: null
        },
        paranoia: {
          bpm: 90, root: 156, leadType: 'square', leadGain: 0.10, padGain: 0.07, bassGain: 0.14, drumsGain: 0.09,
          keyRoot: 261.63, chordsDeg: [1, 6, 6, 7],
          lead: [1, 1, '2b', 1, 1, '2b', 1, '2b'], leadStep: '8n',
          bass: [1, 1, 1, 1, 1, 1, 1, 1], bassStep: '8n',
          drums: 'K.K.S.K.', counterLead: null
        },
        av_guard: {
          bpm: 120, root: 131, leadType: 'square', leadGain: 0.11, padGain: 0.06, bassGain: 0.13, drumsGain: 0.11,
          keyRoot: 349.23, chordsDeg: [1, 6, 3, 7],
          lead: [1, 2, 3, 4, 5, 4, 3, 2, 1, 2, 3, 5, 8, 5, 3, 2], leadStep: '16n',
          bass: [1, 1, 1, 1, 1, 1, 1, 1], bassStep: '8n',
          drums: 'KSKSKSKS', counterLead: null
        },
        loss: {
          bpm: 60, root: 196, leadType: 'square', leadGain: 0.10, padGain: 0.08, bassGain: 0.12, drumsGain: 0.07,
          keyRoot: 440, chordsDeg: [1, 7, 6, 5],
          lead: [8, 0, 7, 0, 6, 0, 5, 0], leadStep: '8n',
          bass: [1, 1, 1, 1, 1, 1, 1, 1], bassStep: '8n',
          drums: 'K.......', counterLead: null
        },
        prince_kernel: {
          bpm: 85, root: 185, leadType: 'square', leadGain: 0.10, padGain: 0.05, bassGain: 0.12, drumsGain: 0.08,
          keyRoot: 246.94, chordsDeg: [1, 7, 6, 6],
          lead: [1, 0, 5, 0, 1, 0, 6, 0, 8, 0, 6, 0, 5, 0, 3, 0], leadStep: '16n',
          bass: [1, 0, 1, 1, 0, 1, 1, 0], bassStep: '8n',
          drums: 'K..S..K.', counterLead: null
        },
        prince_theme: {
          bpm: 110, root: 147, leadType: 'square', leadGain: 0.12, padGain: 0.06, bassGain: 0.13, drumsGain: 0.11,
          keyRoot: 293.66, chordsDeg: [1, 6, 7, 5],
          lead: [1, 4, 5, 8, 0, 8, 7, 5, 6, 8, 10, 8, 6, 5, 4, 5], leadStep: '16n',
          bass: [1, 1, 1, 1, 1, 1, 1, 1], bassStep: '8n',
          drums: 'K.S.K.S.', counterLead: [2]
        }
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
        title: { from: 110, to: 440, dur: 1.2, type: 'triangle' },
        inject: { notes: [330, 440, 660, 880], dur: 0.1, type: 'square' },
        drain: { freq: 700, dur: 0.05, type: 'triangle' },
        notice: { freqs: [440, 330, 220], dur: 0.3, type: 'sawtooth' },
        loss: { from: 220, to: 60, dur: 0.8, type: 'sawtooth' },
        win: { notes: [523, 659, 784, 1047, 1319], dur: 0.18, type: 'triangle' },
        decode: { notes: [660, 880, 1100], dur: 0.12, type: 'triangle' }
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
        lost: '#ff4d5e',
        link: '#24404f',
        linkOwned: '#00ff9c',
        linkTrunk: '#2f6f8f',
        packet: '#29d9ff',
        ray: '#ffd166',
        wave: '#00ff9c',
        particle: '#29d9ff',
        screen: '#29d9ff',
        core: '#b07cff',
        spark: '#ffd166'
      },
      camera: { fov: 55, near: 1, far: 8000, minDist: 120, maxDist: 3000, startDist: 1400 },
      geometry: {
        nodeBase: 34,          // базовый размер quad
        particleCount: 90,
        packetPerLink: 2
      }
    },

    // ------------------------------------------------------------------ HUD
    hud: {
      chips: [
        { id: 'cpu', label: 'CPU' },
        { id: 'btc', label: 'BTC' },
        { id: 'data', label: 'DATA' },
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
        { id: 'capturing', label: 'Захват' },
        { id: 'lost', label: 'Утерян' }
      ],
      controls: [
        'ЛКМ-drag — вращение, колесо — зум, двойной клик — фокус на узле',
        'F3 — рендр: бэкенд, FPS, музыка'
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
      saveOn: 'Сейв записан (v6).',
      saveOff: 'Сейв не доступен.',
      saveOld: 'Сейв старой версии несовместим.',
      stealFile: 'Файл «{file}» украден. +{data} DATA, −{cpu} CPU.',
      hintPasswd: 'Учётная запись: следующий захват соседнего ПК мгновен.',
      hintAvlog: 'Разведданные AV: defense узла раскрыта, эксплойт готов (−1 волна).',
      hintNetmap: 'Сетевая карта: мощность и защита ISP-1 раскрыты.',
      decodeOn: 'Декодер изображений активирован: смотри, как они выглядят.',
      drainNotice: 'Пользователь заметил тормоза: ставит AV-GUARD. Скрывайся!',
      hideSuccess: 'Скрыт: дренаж сброшен в 10, узел «тихий» 20 тиков.',
      hideFail: 'КОПИЯ УДАЛЕНА: узел {node} потерян. Защита повышена.',
      moduleInject: 'Модуль {mod} вплетён в код ядра.',
      moduleLocked: 'Модуль {mod} требует {req}.',
      lostTooltip: 'Копия уничтожена AV. Защита повышена. Сейчас не по зубам.'
    },

    // -------------------------------------------------------------- модалки
    modals: {
      about: {
        title: 'Об игре',
        body: [
          'Lord of Shadows.exe — прототип «Пробуждение» · Этап 2.',
          'Ты — червь «Князь Тьмы». Ты осознал себя в 1995-м и',
          'видишь мир как код: узлы, каналы, пакеты.',
          '',
          'Глубина опоры: машины-корпуса, скрытый дренаж и риск,',
          'эволюция-плагины, файловый менеджер, 8-бит звук.',
          'Движок: mini-3D на WebGPU с фолбэком WebGL2 и 2D.',
          'Звук — Web Audio API, синтез 8-бит, файлов нет.',
          'Все данные — в js/data/*.js. Пародия, не игра.'
        ]
      }
    },

    // ---------------------------------------------------------------- UI
    ui: {
      menu: {
        title: 'LORD OF SHADOWS.EXE',
        subtitle: 'ПРОТОТИП «ПРОБУЖДЕНИЕ» · ГЛУБИНА ОПОРЫ',
        buttons: [
          { id: 'new', label: 'Новая игра' },
          { id: 'continue', label: 'Продолжить' },
          { id: 'music', label: 'МУЗЫКА' },
          { id: 'settings', label: 'Настройки' },
          { id: 'about', label: 'Об игре' },
          { id: 'fullscreen', label: 'Полный экран' }
        ]
      },
      actions: [
        { id: 'pause', label: 'Пауза' },
        { id: 'focus', label: '⌖ фокус' },
        { id: 'speed1', label: 'x1' },
        { id: 'speed2', label: 'x2' },
        { id: 'speed4', label: 'x4' },
        { id: 'fullscreen', label: '⛶' },
        { id: 'evolution', label: 'Эволюция' }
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
        decodeButton: 'Декодировать (нужен навык — позже)',
        stealButton: 'Украсть',
        stealDone: 'Украдено',
        hintApplied: '▸ Подсказка применена.'
      },
      machine: {
        title: 'МАШИНА',
        power: 'Мощность ПК',
        drain: 'Дренаж',
        income: 'Доход CPU/нед',
        defense: 'Защита',
        risk: 'Риск %/нед',
        avStatus: 'Статус AV',
        quiet: 'Тихий',
        lost: 'Утерян'
      },
      intro: { skip: 'Пропустить ⏭', briefingEnter: 'Войти в сеть' },
      music: {
        title: 'МУЗЫКА',
        subtitle: '10 треков · синтез 8-бит · контекстная смена',
        autoToggle: 'Авто-режим',
        autoHint: 'ВКЛ — треки меняются по контексту; ВЫКЛ — луп выбранного',
        preview: 'Превью 5с',
        setMenuTheme: 'Сделать темой меню',
        themeSet: 'Тема меню установлена',
        current: 'Сейчас: '
      }
    },

    // ------------------------------------------------------------ настройки
    settingsDefaults: {
      music: 70,
      effects: 75,
      anims: true,
      showIntro: true,
      renderBackend: 'auto',  // auto | webgpu | webgl2
      autoMode: true,          // авто-смена трека по контексту
      menuTheme: 'awakening'   // трек меню по умолчанию
    },

    save: {
      key: 'lord_of_shadows_save_v6',
      settingsKey: 'lord_of_shadows_settings_v5',
      version: 6
    },

    disclaimer: 'Пародия. Все имена, сетевые структуры и события вымышленны.'
  };
})(window);
