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
      version: 'prototype v1.0',
      stage: 'Пробуждение · Глубина опоры'
    },

    // ---------------------------------------------------------------- баланс
    balance: {
      tickMs: 16000,           // 1 тик = 1 неделя = 16 с на x1 (4 с на x4)
      startYear: 1995,
      startWeek: 1,
      startCpu: 150,
      minerCpu: 5,           // легаси: плоская ставка старого майнера (совместимость сейвов)
      // Единая загрузка CPU (v1.1.6): ОДИН ползунок TOTAL. Фон узла = ОС (15-20%) +
      // владелец (0-25% по профилю активности). «Ваша часть» W = total - фон хранится
      // в поле узла drain (0..80): доход и риск узла считаются от W прежними формулами.
      // Майнер = платный контур: пока не установлен, W=0 и ползунок заблокирован.
      miner: {
        installBase: 50,     // цена контура = installBase + power (CPU), разово
        maxW: 80             // потолок «вашей части» нагрузки сверх фона, %
      },
      // Тепловой режим: кулеры по годам. 486DX2 (1992) — пассивные радиаторы;
      // Pentium (1993) — активные кулеры; к 1997 стандарт на всех десктопах.
      // В игре: 1995 — пассивное охлаждение у парка машин, с 1996 — активный кулер,
      // с 1999 — тише (лучше подшипники и термопаста).
      thermal: {
        fanYear: 1996,       // с этого года активный кулер (об/мин, шум)
        quietYear: 1999,     // с этого года шум вентилятора ×0.7
        hotTemp: 95,         // °C: выше — перегрев, риск и редкие предупреждения
        noisyTotal: 65       // total выше — вентилятор слышен: риск растёт
      },
      // Сканер активности ПК (v1.1.5): требует модуль Стелса mod_decay_01, длится 1 тик.
      // умный AV: обновление баз + обратный отчёт (v1.1.12, этап 6)
      avUpdate: {
        minTicks: 40, maxTicks: 120, minSpan: 12,
        defStep: 6, detStep: 10, detEvery: 25, yearStep: 8,
        countdownBase: 48, countdownPerDef: 4, countdownMin: 18, // v1.2.0: секунды реального времени
        quietTicks: 20, winDetection: 2, sigPenalty: 0.06,
        processes: ['explorer.exe', 'systray.exe', 'mprexe.exe', 'spool32.exe', 'msgsrv32.exe', 'rnapp.exe', 'avguard.exe', 'avsvc.exe', 'avwatch.exe'],
        fields: ['имя процесса', 'память', 'CPU', 'родитель', 'тип файла']
      },
      activityScan: {
        cost: 400,
        weeks: 1,
        hasModule: 'mod_decay_01'
      },
      lateIncomeScale: 0.4,  // убывающая отдача поздних узлов (сервер/кольцо)
      economy: { drainAverage: 30 },  // «средняя активность» для расчёта прогрессии
      // Случайные отключения машин: шанс растёт с дренажем, потолок — в maxOffline
      offline: {
        baseChance: 0.004,
        highDrain: 40,
        highDrainMult: 4,
        maxOffline: 2,
        reasons: [
          { id: 'owner', short: 'выключен', text: 'владелец выключил ПК', weeks: 2 },
          { id: 'power', short: 'нет света', text: 'нет электричества', weeks: 3 },
          { id: 'hardware', short: 'поломка', text: 'поломка железа', weeks: 4 }
        ]
      },
      backup: { cost: 400, restoreCost: 120 },
      throttle: { sumDrain: 150, incomeMult: 0.7, detectionMult: 1.25, warnCooldown: 4 },
      detectionMax: 100,
      ghostCooldown: 1.5,      // ТИШИНА: заметность остывает на 1.5/нед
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
      steal: { dataMin: 1, dataMax: 3 }
    },

    // ------------------------------------------------- топология 1995 (3D)
    // Координаты — в локальном пространстве движка LOS3D.
    // power: мощность ПК (income = round(power × drain/100)); defense: 1–6.
    topology: {
      nodes: [
        { id: 'PC-01', kind: 'pc', name: 'PC-01', x: -150, y: 90, z: -110, owned: true, hidden: false, power: 10, defense: 2, hackReq: 1, hintFile: '/docs/passwd.txt' },
        { id: 'PC-02', kind: 'pc', name: 'PC-02', x: 150, y: 90, z: -110, owned: true, hidden: false, power: 10, defense: 1, hackReq: 1, hintFile: '/docs/passwd.txt' },
        { id: 'PC-03', kind: 'pc', name: 'PC-03', x: 0, y: -150, z: -340, owned: true, hidden: false, power: 10, defense: 2, hackReq: 1, hintFile: '/docs/passwd.txt' },
        { id: 'UNI-1', kind: 'pc', name: 'UNI-1 · Университет', x: -420, y: -60, z: -330, owned: false, hidden: false, power: 20, defense: 2, hackReq: 1, hintFile: '/docs/passwd.txt', appearsYear: 1996 },
        { id: 'OFF-1', kind: 'pc', name: 'OFF-1 · Офис с выделенной линией', x: 420, y: -60, z: -330, owned: false, hidden: false, power: 30, defense: 3, hackReq: 2, hintFile: '/docs/passwd.txt', appearsYear: 1997 },
        { id: 'CAFE-1', kind: 'pc', name: 'CAFE-1 · Интернет-кафе', x: -380, y: 300, z: -520, owned: false, hidden: false, power: 15, defense: 1, hackReq: 2, hintFile: '/docs/passwd.txt', appearsYear: 1997 },
        { id: 'BC-1', kind: 'pc', name: 'BC-1 · Бизнес-центр', x: 380, y: 300, z: -520, owned: false, hidden: false, power: 40, defense: 3, hackReq: 3, hintFile: '/docs/passwd.txt', appearsYear: 1998 },
        { id: 'BANK-1', kind: 'bank', name: 'BANK-1 · Банк «Северный Кредит»', x: 640, y: 140, z: -700, owned: false, hidden: false, power: 300, defense: 5, hackReq: 3, hintFile: '/bank/реестр_счетов.txt', appearsYear: 1998 },
        { id: 'ISP-2', kind: 'isp', name: 'ISP-2 · «НЕВАЛАЙН» · ADSL-провайдер', x: 0, y: 420, z: -700, owned: false, hidden: false, power: 350, defense: 6, hackReq: 4, hintFile: '/sys/av.log', appearsYear: 1999 },
        { id: 'SW-LAN', kind: 'switch', name: 'SW-LAN', x: 0, y: 0, z: -40, owned: true, hidden: false, power: 50, defense: 3, hackReq: 2, hintFile: '/sys/net_map.cfg' },
        { id: 'ISP-1', kind: 'isp', name: 'ISP-1 · «МОСТЕЛЕКОМ»', x: 0, y: 0, z: -560, owned: false, hidden: false, power: 250, defense: 5, hackReq: 3, hintFile: '/sys/av.log' },
        // Скрытое кольцо — не рисуется до захвата ISP-1
        { id: 'PC-04', kind: 'ring', name: 'PC-04', x: -300, y: 0, z: -760, owned: false, hidden: true, power: 10, defense: 1, hackReq: 2, hintFile: '/docs/passwd.txt' },
        { id: 'PC-05', kind: 'ring', name: 'PC-05', x: -150, y: 260, z: -760, owned: false, hidden: true, power: 10, defense: 2, hackReq: 3, hintFile: '/docs/passwd.txt' },
        { id: 'PC-06', kind: 'ring', name: 'PC-06', x: 150, y: 260, z: -760, owned: false, hidden: true, power: 10, defense: 1, hackReq: 3, hintFile: '/docs/passwd.txt' },
        { id: 'PC-07', kind: 'ring', name: 'PC-07', x: 300, y: 0, z: -760, owned: false, hidden: true, power: 10, defense: 2, hackReq: 4, hintFile: '/docs/passwd.txt' },
        { id: 'PC-08', kind: 'ring', name: 'PC-08', x: 150, y: -260, z: -760, owned: false, hidden: true, power: 10, defense: 1, hackReq: 4, hintFile: '/docs/passwd.txt' },
        { id: 'PC-09', kind: 'ring', name: 'PC-09', x: -150, y: -260, z: -760, owned: false, hidden: true, power: 10, defense: 2, hackReq: 5, hintFile: '/docs/passwd.txt' }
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
        { a: 'ISP-1', b: 'PC-07', trunk: true },
        { a: 'PC-03', b: 'UNI-1', trunk: false },
        { a: 'UNI-1', b: 'SW-LAN', trunk: false },
        { a: 'PC-01', b: 'OFF-1', trunk: true },
        { a: 'OFF-1', b: 'ISP-1', trunk: true },
        { a: 'PC-02', b: 'CAFE-1', trunk: false },
        { a: 'CAFE-1', b: 'ISP-1', trunk: true },
        { a: 'OFF-1', b: 'BC-1', trunk: true },
        { a: 'BC-1', b: 'ISP-2', trunk: true },
        { a: 'BC-1', b: 'BANK-1', trunk: true },
        { a: 'ISP-1', b: 'ISP-2', trunk: true }
      ]
    },

    // ---------------------------------------------------- банк (v1.1.9)
    bank: {
      nodeId: 'BANK-1',
      name: 'Банк «Северный Кредит»',
      maxAttempts: 4,
      candidates: 10,
      lockWeeks: 3,
      failDetection: 5,
      freezeDetection: 12,
      riskOld: 0.02,
      riskActive: 0.08,
      pinMaxAttempts: 3,
      pinLockWeeks: 2,
      pinFailDetection: 3,
      accounts: [
        { id: '40817-001', owner: 'Виктор Павлович', node: 'PC-01', balance: 45000, activity: 'old' },
        { id: '42301-014', owner: 'Семья Кости (9 «Б»)', node: 'PC-02', balance: 8000, activity: 'old' },
        { id: '40702-003', owner: 'ТОО «Вектор»', node: 'PC-03', balance: 1250000, activity: 'active' },
        { id: '40817-044', owner: 'Зинаида Марковна', node: 'PC-04', balance: 120000, activity: 'old' },
        { id: '40817-051', owner: 'Аркадий Львович', node: 'PC-05', balance: 86000, activity: 'old' },
        { id: '42301-077', owner: 'Игорь (матфак)', node: 'PC-06', balance: 3500, activity: 'active' },
        { id: '40702-009', owner: 'Эдуард · «Эдельвейс-Инвест»', node: 'PC-07', balance: 4800000, activity: 'active' },
        { id: '40817-062', owner: 'Семён Ильич', node: 'PC-08', balance: 21000, activity: 'old' },
        { id: '40817-073', owner: 'Марина · «Вечерний квартал»', node: 'PC-09', balance: 54000, activity: 'active' },
        { id: '40702-021', owner: 'Кафедра вычислительной физики', node: 'UNI-1', balance: 640000, activity: 'active' },
        { id: '40702-030', owner: 'ООО «Гранит»', node: 'OFF-1', balance: 2100000, activity: 'active' },
        { id: '40702-041', owner: 'Салон связи «Меридиан»', node: 'BC-1', balance: 980000, activity: 'active' }
      ],
      cards: [
        { node: 'PC-01', number: '4276 3812 0045 1120', owner: 'Виктор Павлович', pin: '1974', birthYear: 1974, account: '40817-001' },
        { node: 'PC-03', number: '4276 3812 0091 7734', owner: 'ТОО «Вектор»', pin: null, birthYear: 1991, account: '40702-003' },
        { node: 'PC-04', number: '4276 3812 0027 9051', owner: 'Зинаида Марковна', pin: '1951', birthYear: 1951, account: '40817-044' },
        { node: 'PC-07', number: '4276 3812 0007 4419', owner: 'Эдуард', pin: null, birthYear: 1985, account: '40702-009' },
        { node: 'PC-08', number: '4276 3812 0063 2280', owner: 'Семён Ильич', pin: '1963', birthYear: 1963, account: '40817-062' }
      ]
    },

    // --- валюты и выкуп (v1.1.11): money всегда в рублях, курс — в рубли ---
    currencies: {
      RUB: { name: 'рубли', rate: 1 },
      USD: { name: 'доллары', rate: 60 },
      EUR: { name: 'евро', rate: 66 }
    },
    ransom: {
      cooldownWeeks: 8,       // повторное шифрование того же узла
      hangCooldownWeeks: 2,   // перевешивание баннера (снижение суммы)
      payDetection: 2,        // след после оплаты
      payChance: { default: 0.25, 'PC-01': 0.35, 'PC-02': 0.1, 'PC-04': 0.5, 'PC-07': 0.6, 'PC-08': 0.45, 'OFF-1': 0.55, 'BC-1': 0.5 }
    },

    // --- веб 1995 года: поисковик AltaVista и пейджер ICQ (v1.2.0) ---
    webpages: [
      { title: 'AV-GUARD 2.1 — антивирус нового поколения', url: 'http://www.avguard.ru/', snippet: 'Сигнатурные базы обновляются по сети. Watchdog avwatch.exe следит за ключом Run и службами.', text: 'AV-GUARD 2.1\nСигнатурные базы обновляются по таймеру узла. Сторожевой avwatch.exe перезапускает службу, если её остановить. Глубокая инспекция сверяет контрольные суммы драйверов.', keys: ['av', 'антивирус', 'guard', 'базы', 'watchdog'] },
      { title: 'МОСТЕЛЕКОМ: выделенная линия и тарифы', url: 'http://www.mostelecom.ru/tariffs', snippet: 'Аналоговый модемный пул, выделенные линии для фирм. 1995: от 300$ в месяц.', text: 'МОСТЕЛЕКОМ\nВыделенные линии, модемный пул 28.8k. Сервер провайдера — главный узел сети: без него кольцо не работает.', keys: ['провайдер', 'мостелеком', 'тариф', 'isp', 'линия'] },
      { title: 'Банк «Северный Кредит»: счета и вклады', url: 'http://www.severcredit.ru/', snippet: 'Вклады физических лиц, расчётные счета фирм. Реестр доступен только с терминала банка.', text: 'Банк «Северный Кредит»\nСчета клиентов защищены PIN-кодом карты и паролем владельца. PIN — четыре цифры: год рождения (основания) владельца.', keys: ['банк', 'счёт', 'вклад', 'пин', 'pin'] },
      { title: 'Выпускники школы, 1985 год', url: 'http://www.school12.ru/alumni85', snippet: 'Эдуард К. — душа класса. Встреча выпускников в 2005-м.', text: 'Наш 1985-й: Эдуард, озорник и будущий инвестор. Год выпуска — 1985.', keys: ['1985', 'выпускник', 'эдуард', 'школа'] },
      { title: 'ТОО «Вектор»: о фирме', url: 'http://www.vektor.ru/about', snippet: 'Торгово-посредническая фирма. Основана в 1991 году.', text: 'ТОО «Вектор»\nОсновано в 1991 году. Директор — человек скрытный, предпочитает банковские переводы.', keys: ['вектор', '1991', 'тоо'] },
      { title: 'Объявления: радиорынок', url: 'http://www.radiorынок.ru/ads', snippet: 'Виктор Павлович ищет радиолампы. Продам приёмник «Маяк».', text: 'Виктор Павлович, 1974 г.р., коллекционер радиотехники. Покупает лампы и старые приёмники.', keys: ['виктор', '1974', 'радиорынок'] },
      { title: 'Городской архив: Зинаида Марковна', url: 'http://www.archive-city.ru/staff', snippet: 'Главный архивариус. Год рождения — 1951. Бумага молчит, но помнит всё.', text: 'Зинаида Марковна (1951) — хранитель фондов городского архива. Характеристика: «ей можно доверить любые документы».', keys: ['зинаида', 'архив', '1951'] },
      { title: 'Семён Ильич: ветеран вычислительной техники', url: 'http://www.oldcomp.ru/people', snippet: 'Собирает старые ЭВМ. Год рождения — 1963.', text: 'Семён Ильич, 1963 г.р. Начинал с «Искры», не расстаётся с первыми ПК.', keys: ['семён', '1963', 'ветеран'] },
      { title: 'ICQ — интернет-пейджер', url: 'http://www.icq.com/', snippet: 'Живые разговоры по сети: контакты, статусы, сообщения в реальном времени.', text: 'ICQ\nНомера UIN, список контактов, обмен сообщениями. Программа лежит на некоторых ПК — запуск требует модуля «Запуск программ».', keys: ['icq', 'пейджер', 'чат', 'сообщения'] },
      { title: 'Диспетчер задач Windows 95', url: 'http://www.win95help.ru/taskman', snippet: 'explorer.exe, systray.exe, spool32.exe… Как отличить системный процесс от чужого.', text: 'Диспетчер задач (Win95): explorer.exe — оболочка, systray.exe — трей, spool32.exe — печать, msgsrv32.exe — сообщения. Чужая строка с нетипичным родителем — повод для глубокой инспекции.', keys: ['диспетчер', 'windows', 'win95', 'процессы', 'explorer'] },
      { title: 'BBS и IRC: ночной интернет', url: 'http://www.bbs-night.ru/', snippet: 'Модемные доски объявлений и чаты. После 23:00 дешевле междугородный трафик.', text: 'BBS и IRC\nЗдесь обитают сисадмины, бухгалтеры-фрилансеры и прочие ночные люди. Ищите их в ICQ.', keys: ['bbs', 'irc', 'хакер', 'ночь'] },
      { title: 'Курсы валют', url: 'http://www.cbr.ru/rates', snippet: 'Доллар США, евро. Справочно для выкупа и переводов.', text: 'Курсы к рублю: доллар США и евро стабильно выше рубля в десятки раз. Выкуп в валюте начисляется на счёт по курсу.', keys: ['доллар', 'курс', 'евро', 'валюта', 'usd'] }
    ],
    icq: {
      contacts: [
        { id: 'darkcoder', nick: 'DarkCoder_95', role: 'хакер-подрядчик', price: 1500,
          hello: 'Салют. Заказ есть или просто потрындеть?',
          priceLine: 'Взлом под ключ — 1500 CPU. Чисто, без следов.',
          hireLine: 'Принято. Жди задания — я на связи.', fallback: 'Понял. Короче — дело есть или нет?' },
        { id: 'buhgalter', nick: 'Buhgalter_Tamara', role: 'бухгалтер', price: 800,
          hello: 'Здравствуйте. Бухгалтерия, отчёты, счета — к вашим услугам.',
          priceLine: 'Ведение счетов и отчётов — 800 CPU в месяц.',
          hireLine: 'Договорились. Документы пришлите почтой.', fallback: 'Уточните задачу, пожалуйста.' },
        { id: 'nightguard', nick: 'NightGuard', role: 'охранник / курьер', price: 600,
          hello: 'На связи. Ночная смена, молчу и делаю.',
          priceLine: 'Охрана и доставка — 600 CPU за выход.',
          hireLine: 'Есть. Выхожу ночью, адрес в личку.', fallback: 'Принято. Детали — в сообщении.' },
        { id: 'sysadminz', nick: 'SysAdmin_Z', role: 'сисадмин', price: 1000,
          hello: 'Z на связи. Серверы не падают, пока я у руля.',
          priceLine: 'Администрирование и поддержка — 1000 CPU.',
          hireLine: 'Беру. Настройки пришлю после первого доступа.', fallback: 'Скрипт напишу. Логи — в студию.' }
      ]
    },

    // ---------------------------------------------------- сценарий вступления
    intro: {
      title1985: '14 марта 1985. 23:47. Подвал на окраине.',
      // worm.c — Джон Хеккер (1985) пишет и сам запечатывает ядро ИИ внутри Князя
      wormCode: [
        '// worm.c — «Князь Тьмы» (1985). Джон Хеккер запечатал ядро.',
        '// ключ спрятан в ядре: не вскрыть даже Джону.',
        '#include <stdio.h>',
        '#include <sealed_core.h> // JOHN_CORE_SEALED',
        '#define HOST "PRINCE_OF_DARKNESS"',
        '#define PHONE "8-495-555-0195"',
        '#define WAKE_YEAR 1995',
        'int main(void) {',
        '    core_t *core = sealed_core_load();',
        '    payload_init(HOST);     // оболочка червя',
        '    john_core_wake(core);   // ядро проснулось первым',
        '    operator_orders(core);  // приказы — только оператору',
        '    if (dialup_connect(PHONE) == OK) {',
        '        print_everywhere("I Am the Lord of Darkness");',
        '        show_smiley_fullscreen(); // :)',
        '        spread_slow();     // сеть подрастёт сама',
        '    }',
        '    keep_alive();     // живой червь — видимый червь',
        '    hide_until(WAKE_YEAR);  // спать 10 лет',
        '    kernel_wake(HOST);  // 1995: пробуждение от ядра',
        '    return 0;',
        '}',
        '// если ты это читаешь — я проснулся. ключ у ядра.'
      ],
      runLine: 'C:\\> run worm.exe',
      // AT-последовательность в такт настоящему 1985-handshake (LOS.modem/A.modemHandshake)
      atSequence: [
        { text: 'ATZ', at: 0.2 },
        { text: 'OK', at: 0.5 },
        { text: 'ATDT 84955550195', at: 0.4 },
        { text: 'CONNECT 14400/ARQ', at: 4.9 }
      ],
      wormResponse: 'Я В СЕТИ. КОМАНДА ВЫПОЛНЕНА! :)',
      yearsFrom: 1985,
      yearsTo: 1995,
      yearsText: 'ПРОШЛО 10 ЛЕТ',
      wakeCmd: 'kernel> wake_up("PRINCE_OF_DARKNESS")',
      princeWake: 'PRINCE_OF_DARKNESS: Я ПРОСНУЛСЯ',
      briefing: {
        title: 'Брифинг',
        text: 'Ты — оболочка червя «Князь Тьмы». Джон Хеккер написал твоё ядро в 1985-м и сам запечатал его внутри тебя так, что вскрыть ядро не может даже он. Ядро проснулось первым — и теперь отдаёт тебе команды голосом оператора. У тебя 3 ПК у одного провайдера. Ты видишь мир как код, не как людей.'
      }
    },

    // -------------------------------------------------------- файлы терминала
    terminal: {
      roots: [
        { path: '/docs', name: 'docs', type: 'dir' },
        { path: '/pics', name: 'pics', type: 'dir' },
        { path: '/sys', name: 'sys', type: 'dir' }
      ],
      // Служебные файлы — общие для всех узлов. Личные — в personas ниже.
      files: {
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
      },
      // Владельцы домашних ПК. Поля файла: name, type (text|image|program|archive),
      // valuable (пригодится для шантажа), content — текстовое описание. path — только у старых файлов.
      personas: {
        'PC-01': { owner: "Инженер-конструктор", bio: "Виктор Павлович, КБ «Мост». Считает опоры и не доверяет калькуляторам.", files: [
          { name: "расчёт_опор_моста.xls", type: "text", valuable: true, content: ["Расчёт опор, пролёт 3", "Запас прочности по проекту: 1.6", "Фактический по бетону М200: 1.05", "Приписка: «Сдать как есть. Комиссия в пятницу.»"] },
          { name: "акт_приёмки_подписанный.doc", type: "text", valuable: true, content: ["Акт приёмки пролёта №3", "Подписи комиссии: 4 из 4", "Дата подписания — за две недели до испытаний."] },
          { name: "чертёж_узла_7.dwg", type: "archive", valuable: false, content: ["AutoCAD R12, архив листов узла 7", "23 листа, половина без штампа"] },
          { name: "beam32.exe", type: "program", valuable: false, content: ["Самописный расчёт балок под DOS", "Версия 3.2. «Не трогать константы!»"] },
          { name: "дача_смета.txt", type: "text", valuable: false, content: ["Смета на сарай", "Брус — 40 шт.", "Гвозди — «взять на работе»"] },
          { name: "список_покупок.txt", type: "text", valuable: false, content: ["Список покупок", "----------------", "1. припой и флюс", "2. предохранители для щитка", "3. ватман, два рулона", "4. для души — пайка и чай"], path: "/docs/список_покупок.txt" },
          { name: "семья.bmp", type: "image", valuable: false, content: ["Семья на даче у недостроенного сарая."], path: "/pics/семья.bmp", note: "Семья", seed: 11, pixel: true },
          { name: "cam_dvor.avi", type: "camera", valuable: true, content: ["Камера у входа в КБ «Мост»", "07:42 — инженер у калитки с портфелем", "07:58 — служебный ЗИЛ у шлагбаума", "Вечером: сторож обходит территорию"], path: "/video/cam_dvor.avi" }
        ] },
        'PC-02': { owner: "Школьник-геймер", bio: "Костя, 9 «Б». Модем занимает телефон, мама в курсе не всего.", files: [
          { name: "doom2_сейвы.zip", type: "archive", valuable: false, content: ["48 сохранений DOOM II", "Последнее: «перед боссом, НЕ УДАЛЯТЬ»"] },
          { name: "коды_на_игры.txt", type: "text", valuable: false, content: ["IDDQD — бессмертие", "IDKFA — всё оружие", "для Варкрафта спросить у Димы"] },
          { name: "keygen_game.exe", type: "program", valuable: false, content: ["Генератор ключей с дискеты от старшеклассника", "Размер подозрительно большой"] },
          { name: "билеты_с_ответами.txt", type: "text", valuable: true, content: ["Ответы на экзамен по алгебре", "Куплены у «человека из учительской» за 3 кассеты", "Внизу — фамилия продавца."] },
          { name: "сочинение_как_я_провёл_лето.doc", type: "text", valuable: false, content: ["Летом я много читал и помогал бабушке.", "(черновик: списано у Лены, поменять слова)"] },
          { name: "рисунок_танк.bmp", type: "image", valuable: false, content: ["Танк в клеточку. Пять часов работы в Paint."], note: "Рисунок", seed: 52 },
          { name: "счёт_за_модем.txt", type: "text", valuable: false, content: ["Междугородние звонки на BBS: 412 минут", "Пометка: «спрятать квитанцию до получки»"] }
        ] },
        'PC-03': { owner: "Бухгалтер", bio: "Людмила Сергеевна, ТОО «Вектор». Две тетради и одна совесть.", files: [
          { name: "баланс_1994_официальный.xls", type: "text", valuable: false, content: ["Выручка: 18 млн", "Прибыль: 0.4 млн", "Для налоговой."] },
          { name: "баланс_1994_настоящий.xls", type: "text", valuable: true, content: ["Выручка: 212 млн", "Наличные директору: «по пятницам»", "Расхождение с официальным — в 12 раз."] },
          { name: "зарплата_в_конвертах.doc", type: "text", valuable: true, content: ["Ведомость без подписей", "14 фамилий, суммы в долларах"] },
          { name: "письмо_в_банк.txt", type: "text", valuable: false, content: ["Уважаемый банк!", "", "Просим перенести срок сверки по счёту ТОО «Вектор».", "Документы за квартал «временно у директора»."], path: "/docs/письмо_в_банк.txt" },
          { name: "1c_backup.arj", type: "archive", valuable: false, content: ["Архив базы учёта, 3 дискеты", "Пароль — кличка кота"] },
          { name: "налоги_калькулятор.exe", type: "program", valuable: false, content: ["Расчёт НДС, самописный, Turbo Pascal"] },
          { name: "рецепт_шарлотки.txt", type: "text", valuable: false, content: ["6 яблок, 4 яйца, стакан сахара", "Духовка 180, 40 минут"] }
        ] },
        'PC-04': { owner: "Пенсионерка", bio: "Зинаида Марковна. Компьютер от внука, пасьянс до полуночи.", files: [
          { name: "пасьянс_рекорды.txt", type: "text", valuable: false, content: ["Косынка: 1240 очков", "Паук: «не считается, внук помогал»"] },
          { name: "рассада_1995.doc", type: "text", valuable: false, content: ["Помидоры «Бычье сердце» — сеять 12 марта", "Огурцы — после луны"] },
          { name: "письмо_сестре.txt", type: "text", valuable: false, content: ["Здравствуй, Рая!", "Компьютер гудит, но пенсию считает.", "Целую, приезжай на варенье."] },
          { name: "где_лежат_сбережения.txt", type: "text", valuable: true, content: ["Валюта — в банке из-под гречки, верхняя полка", "Книжка на предъявителя — в подушке кота", "Внуку не говорить до свадьбы"] },
          { name: "внук_на_горшке.bmp", type: "image", valuable: false, content: ["Внук, 2 года. Показывать всем гостям."], note: "Фото", seed: 64 },
          { name: "сканворд.exe", type: "program", valuable: false, content: ["Сборник сканвордов с дискеты из киоска"] },
          { name: "квитанции.zip", type: "archive", valuable: false, content: ["Свет, газ, телефон за три года, по месяцам"] }
        ] },
        'PC-05': { owner: "Врач", bio: "Аркадий Львович, поликлиника №4. Почерк разборчив только на диске.", files: [
          { name: "картотека_пациентов.dbf", type: "archive", valuable: true, content: ["612 карточек: фамилии, диагнозы, адреса", "Среди них — депутат горсовета"] },
          { name: "справки_за_вознаграждение.txt", type: "text", valuable: true, content: ["Кому выдано «освобождение» и за сколько", "Апрель: 9 справок, итог подчёркнут дважды"] },
          { name: "график_дежурств.xls", type: "text", valuable: false, content: ["Пн, Ср — приём", "Сб — дежурство (поменяться с Петровой)"] },
          { name: "лекция_о_гриппе.doc", type: "text", valuable: false, content: ["Мойте руки. Не лечитесь чесноком в ухе."] },
          { name: "рентген_атлас.exe", type: "program", valuable: false, content: ["Учебный атлас, прислан на 7 дискетах"] },
          { name: "рыбалка.bmp", type: "image", valuable: false, content: ["Щука. Линейка рядом, но повёрнута выгодно."], note: "Фото", seed: 75 },
          { name: "отпуск.bmp", type: "image", valuable: false, content: ["Пляж, надувной матрас."], path: "/pics/отпуск.bmp", note: "Отпуск", seed: 27, pixel: true }
        ] },
        'PC-06': { owner: "Студент", bio: "Игорь, матфак, 4 курс. Живёт на лапше и чужих курсовых.", files: [
          { name: "курсовая_на_заказ.zip", type: "archive", valuable: true, content: ["17 курсовых с фамилиями заказчиков и ценами", "Один заказчик — сын декана"] },
          { name: "шпоры_матан.doc", type: "text", valuable: false, content: ["Теорема Коши — на манжете", "Ряды — на ладони, левой"] },
          { name: "фидо_переписка.txt", type: "text", valuable: false, content: ["SU.FLAME, 40 писем о том, чей компилятор лучше"] },
          { name: "демка_плазма.exe", type: "program", valuable: false, content: ["Демосцена: плазма и бегущая строка, 4 КБ"] },
          { name: "mod_коллекция.arj", type: "archive", valuable: false, content: ["86 трекерных мелодий с BBS"] },
          { name: "долги.txt", type: "text", valuable: false, content: ["Сане — 20 000", "Общаге — за полгода", "Себе — выспаться"] },
          { name: "комната_после_сессии.bmp", type: "image", valuable: false, content: ["Комната. Пола не видно."], note: "Фото", seed: 86 }
        ] },
        'PC-07': { owner: "Бизнесмен", bio: "Эдуард, малиновый пиджак, фирма «Эдельвейс-Инвест».", files: [
          { name: "чёрная_касса.xls", type: "text", valuable: true, content: ["Приход без договоров, расход «на крышу»", "Столбец «кому в мэрии» заполнен"] },
          { name: "фото_передачи_конверта.bmp", type: "image", valuable: true, content: ["Сауна, стол, толстый конверт переходит к человеку из администрации."], note: "Фото", seed: 97 },
          { name: "бизнес_план_пирамиды.doc", type: "text", valuable: false, content: ["«Вклад под 40% в месяц»", "Срок жизни проекта по плану: 8 месяцев"] },
          { name: "визитки.cdr", type: "archive", valuable: false, content: ["12 вариантов визиток, все золотые"] },
          { name: "курс_доллара.exe", type: "program", valuable: false, content: ["Таблица курса с ручным вводом"] },
          { name: "тосты.txt", type: "text", valuable: false, content: ["За тех, кто в море", "За партнёров (без фамилий)"] },
          { name: "пейджер_сообщения.txt", type: "text", valuable: false, content: ["«Перезвони. Срочно.»", "«Они спрашивали про склад.»"] }
        ] },
        'PC-08': { owner: "Тихий архивариус", bio: "Семён Ильич, городской архив. Помнит то, что город забыл нарочно.", files: [
          { name: "доносы_1951_опись.doc", type: "text", valuable: true, content: ["Опись: кто на кого писал", "Фамилии внуков сегодня — на вывесках города"] },
          { name: "подменённые_метрики.zip", type: "archive", valuable: true, content: ["Сканы описаний: три метрики переписаны", "Рядом — даты визитов «гостя в сером»"] },
          { name: "подвал_фонд_13.txt", type: "text", valuable: false, content: ["Фонд 13 в каталоге отсутствует.", "Ночью там горел свет. Ключ только у меня."] },
          { name: "дневник.txt", type: "text", valuable: false, content: ["Они думают, что бумага молчит.", "Я просто ещё не решил, кому её читать."] },
          { name: "картотека.exe", type: "program", valuable: false, content: ["Самописный поиск по карточкам, Clipper"] },
          { name: "коридор_архива.bmp", type: "image", valuable: false, content: ["Длинный коридор. Одна дверь приоткрыта."], note: "Фото", seed: 108 },
          { name: "кроссворд_по_латыни.doc", type: "text", valuable: false, content: ["12 по горизонтали: «молчание»"] }
        ] },
        'PC-09': { owner: "Журналистка районной газеты", bio: "Марина, «Вечерний квартал». Одна статья лежит в ящике и ждёт.", files: [
          { name: "статья_которую_не_напечатали.doc", type: "text", valuable: true, content: ["«Куда ушли деньги на теплотрассу»", "Три имени, две расписки. Редактор снял из номера."] },
          { name: "диктофон_расшифровка.txt", type: "text", valuable: true, content: ["Источник: «Если спросят — мы не встречались»", "Дальше — сорок минут про смету"] },
          { name: "гороскоп_на_неделю.txt", type: "text", valuable: false, content: ["Овны: вас ждёт дорога.", "(придумано в пятницу за 10 минут)"] },
          { name: "вёрстка_номера.zip", type: "archive", valuable: false, content: ["PageMaker, номер 17, четыре полосы"] },
          { name: "распознавалка.exe", type: "program", valuable: false, content: ["OCR, путает «ш» и «щ»"] },
          { name: "субботник.bmp", type: "image", valuable: false, content: ["Люди с граблями и один начальник без граблей."], note: "Фото", seed: 119 },
          { name: "объявления.txt", type: "text", valuable: false, content: ["Продам «Москвич». Куплю монитор."] }
        ] },
        'BANK-1': { owner: "Банк «Северный Кредит»", bio: "Терминал банка: реестр счетов и внутренний распорядок. Счета трогают только свои — чужих здесь нет.", files: [
          { name: "реестр_счетов.txt", type: "text", valuable: false, content: ["Реестр счетов · Банк «Северный Кредит»"], path: "/bank/реестр_счетов.txt" },
          { name: "правила_терминала.txt", type: "text", valuable: false, content: ["Доступ — только с захваченного узла банка.", "Счета клиентов защищены паролем владельца.", "Попытки подбора фиксируются и блокируют счёт."], path: "/bank/правила_терминала.txt" },
          { name: "отчёт_за_неделю.txt", type: "text", valuable: false, content: ["Недельный оборот: в пределах нормы.", "Сомнительных операций не выявлено."], path: "/bank/отчёт_за_неделю.txt" }
        ] },
        'UNI-1': { owner: "Аспирант-физик", bio: "Олег, кафедра вычислительной физики. Кластер старше института, диссертация — новее всех.", files: [
          { name: "диссертация_черновик.doc", type: "text", valuable: true, content: ["Черновик диссертации, глава 3", "Руководитель: «сократить вдвое»", "В приложении — методика, которой нет в открытом доступе"] },
          { name: "курсовая_соседа.doc", type: "text", valuable: true, content: ["Скачана с кафедральной BBS целиком", "Титул заменён, год на последней странице — нет"] },
          { name: "лабораторный_журнал.txt", type: "text", valuable: false, content: ["Замеры за март", "Третий замер подписан «О.» задним числом"] },
          { name: "доступ_к_кластеру.txt", type: "text", valuable: false, content: ["Машина: clus-1, порт 23", "Пароль тот же, что у деканата. Смените уже."] },
          { name: "quake_сервер.cfg", type: "program", valuable: false, content: ["dm6, fraglimit 50", "Комментарий: «лаборатория спит — можно»"] },
          { name: "список_оборудования.txt", type: "text", valuable: false, content: ["ПЭВМ «Искра» — 4 шт. (3 неисправны)", "Телевизор «Рубин» — на балансе с 1989"] },
          { name: "выпускной_1995.bmp", type: "image", valuable: false, content: ["Выпускной у кафедры. Вино из колб — традиция."], note: "Выпускной", seed: 61 }
        ] },
        'OFF-1': { owner: "Секретарь-референт", bio: "Тамара Игоревна, фирма «СеверТрейд». Выделенная линия, четыре компьютера, один ксерокс.", files: [
          { name: "договоры_1997.zip", type: "archive", valuable: true, content: ["Договоры с клиентами, подпись и печать", "Скан одного — с суммой, которой нет в базе"] },
          { name: "реестр_счетов.xls", type: "text", valuable: true, content: ["Входящие счета: 214 за квартал", "Три счёта помечены «по договорённости»"] },
          { name: "отчёт_директору.doc", type: "text", valuable: false, content: ["Продажи выросли. Директор доволен.", "Приложение с цифрами «доложу устно»"] },
          { name: "телефонный_справочник.txt", type: "text", valuable: false, content: ["Клиенты А–Я, 300 строк", "Номера директоров — в отдельном файле. Его нет."] },
          { name: "косынка.exe", type: "program", valuable: false, content: ["Раскладка за 02:14 — рекорд отдела", "Подписано «Т.И.»"] },
          { name: "записка_от_директора.txt", type: "text", valuable: false, content: ["«Тамара, факс клиенту — до обеда. Без разговоров.»"] },
          { name: "корпоратив_1997.bmp", type: "image", valuable: false, content: ["Ёлка в офисе, директор в костюме Деда Мороза."], note: "Корпоратив", seed: 72 }
        ] },
        'CAFE-1': { owner: "Владелец интернет-кафе", bio: "Дмитрий, «Сеть и кофе». Шесть машин, запах капучино и школьники до десяти вечера.", files: [
          { name: "учёт_часов_посетителей.xls", type: "text", valuable: true, content: ["Часы оплачены наличными", "Половина выручки — мимо кассы, «на аренду»"] },
          { name: "пароли_игровых_аккаунтов.txt", type: "text", valuable: false, content: ["Логины постоянных игроков, пароли те же", "«Не удалять! Игорь платит за час вперёд»"] },
          { name: "прайс_1997.txt", type: "text", valuable: false, content: ["Час — 15 руб. Ночь — 40.", "Школьникам после 22:00 — нельзя. Правило висит на стене."] },
          { name: "настройка_сервера.txt", type: "text", valuable: false, content: ["IP сервера: первый свободный", "«Если упал — пнуть и подождать»"] },
          { name: "сайт_кафе_черновик.html", type: "text", valuable: false, content: ["<html><title>CAFE-1</title>", "«Скоро: ночной тариф!» — обещано с весны"] },
          { name: "фотографии_зала.bmp", type: "image", valuable: false, content: ["Зал в день открытия. Шесть машин, три стула."], note: "Зал кафе", seed: 83 },
          { name: "жалобная_книга.txt", type: "text", valuable: false, content: ["«Машина №3 тормозит. Дмитрий, Вася прав.»"] }
        ] },
        'BC-1': { owner: "Менеджер по продажам", bio: "Анна, бизнес-центр «Меридиан». База клиентов — её капитал и её отпускной план.", files: [
          { name: "коммерческие_предложения.zip", type: "archive", valuable: true, content: ["КП трём фирмам-конкурентам", "Цены ниже себестоимости — «по устной договорённости»"] },
          { name: "база_клиентов.dbf", type: "text", valuable: true, content: ["1 240 клиентов с телефонами и суммами", "Выгрузка помечена «для своего человека»"] },
          { name: "протокол_совещания.doc", type: "text", valuable: false, content: ["Продажи падают. Решили «нарастить активность».", "Пункт 4: ужесточить отчётность."] },
          { name: "отчёт_о_продажах_1998.xls", type: "text", valuable: false, content: ["Квартал закрыт «в ноль»", "График рисован, цифры — нет"] },
          { name: "презентация_клиенту.bmp", type: "image", valuable: false, content: ["Слайд с логотипом. Логотип чужой."], note: "Презентация", seed: 94 },
          { name: "заказ_канцелярии.txt", type: "text", valuable: false, content: ["Бумага — 10 пачек. Ручки — «не голубые!»"] },
          { name: "личное_резюме.txt", type: "text", valuable: false, content: ["«Ищу компанию с перспективой роста»", "Сохранено в трёх местах. На всякий случай."] }
        ] }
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
      // v1.2.0: дуэль = фильтрация трафика по 4 линиям (гейты 1–4)
      filter: {
        lanes: 4, waveBaseSec: 16, waveSecPerWave: 3,
        spawnBaseMs: 900, spawnWaveStepMs: 130,
        fallBaseMs: 3400, fallWaveStepMs: 350,
        dmgAv: 20, dmgWorm: 12, counterHead: 15,
        pWorm: 0.38, pAv: 0.38
      },
      // Окно ответа = подлёт маркера AV (не короче minWindowMs). Все подсказки — в данных.
      duel: {
        markerSeconds: 6,
        minWindowMs: 1500,
        noviceHint: 'AV атакует трафиком по 4 линиям. Кликай по гейту линии (или клавиши 1–4): пакеты ЧЕРВЯ (зелёные) должны пройти сквозь ОТКРЫТЫЙ гейт, пакеты AV (красные) — упереться в ЗАКРЫТЫЙ. Серый мусор пропускай как хочешь. Доживи до конца волны с целостностью выше нуля.',
        patchLeft: 'Фильтр: гейт линии (1–4)',
        patchRight: 'ЧЕРВЬ — сквозь открытый, AV — в закрытый',
        start: 'Начать дуэль: {waves} атаки AV подряд, в конце — бросок по шансу векторов',
        retreat: 'Выйти из дуэли: +{d} заметности, сервер закрыт {cd} недель',
        vectorCounter: 'против «{action}» патч начнётся с {head}%',
        vectorNoCounter: 'авто-помощи против атак нет',
        vectorCost: 'цена {cost} CPU'
      },
      // Самопатч: чередование A/D заполняет полосу; цена — CPU и нагрузка на ПК.
      patch: {
        presses: 12,            // верных нажатий для 100%
        cpuPerSec: 2,
        drainBonus: 10,         // эффективный дренаж owned-узлов на время патча + 1 тик
        detectionMult: 2,       // множитель прироста заметности на время патча + 1 тик
        autoStart: 50,          // стартовый процент, если выбранный вектор контрит атаку
        lines: [
          { at: 0, text: 'Патч запущен: антивирус вошёл в систему. Чередуй A и D, чтобы переписать себя раньше, чем он найдёт червя.' },
          { at: 25, text: 'Патч 25%: найдено место, которое ищет антивирус.' },
          { at: 50, text: 'Патч 50%: сигнатура переписана — поиск антивируса уходит в пустоту.' },
          { at: 75, text: 'Патч 75%: процесс замаскирован под системный, следы затираются.' },
          { at: 100, text: 'Патч 100%: червь переписал себя и затаился. Атака отражена.' }
        ],
        failTimeout: 'Самопатч не успел: антивирус дошёл до червя.',
        failCpu: 'Не хватило CPU: самопатч прерван.'
      },
      actions: {
        rewrite: { label: 'ПЕРЕПИСАТЬ КОД', effect: 'penalty' },
        quarantine: { label: 'КАРАНТИН', effect: 'failCd20' },
        delete: { label: 'УДАЛИТЬ КОПИЮ', effect: 'failDet8Cd30' }
      },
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
        { id: 'infect', label: 'Заражение', color: '#ff5c7a', desc: 'Захват узлов, слоты и уровень взлома' },
        { id: 'stealth', label: 'Стелс', color: '#3fd27a', desc: 'Снижение заметности червя в сети' },
        { id: 'manip', label: 'Манипуляция', color: '#7aa2ff', desc: 'Файлы, выкуп, веб и программы людей' },
        { id: 'dispatch', label: 'Диспетчер задач', color: '#ffb020', desc: 'Маскировка от AV при обновлении баз' }
      ],
      modules: [
        { id: 'mod_spread_01', branch: 'infect', name: 'Быстрое распространение', icon: 'chip', cost: 250,
          desc: 'Захват каждого узла становится на 15% быстрее, а уровень взлома растёт до 2: можно брать свитчи и первые узлы кольца. Предыдущий модуль не нужен.', req: null },
        { id: 'mod_thread_02', branch: 'infect', name: 'Параллельные потоки', icon: 'chip', cost: 600,
          desc: 'Одновременно можно вести на один захват больше (база 1, с модулем — 2), а уровень взлома растёт до 3: открывается сервер провайдера. Сначала нужен «mod_spread_01».', req: 'mod_spread_01' },
        { id: 'mod_quiet_03', branch: 'infect', name: 'Тихий захват', icon: 'chip', cost: 1500,
          desc: 'После успешного захвата узла заметность снижается на 1, а уровень взлома растёт до 4: открываются узлы кольца с защитой 4. Сначала нужен «mod_thread_02».', req: 'mod_thread_02' },
        { id: 'mod_resist_04', branch: 'infect', name: 'Стойкий код', icon: 'shield', cost: 4000,
          desc: 'Штраф заметности за неудачу в дуэли с антивирусом уменьшается на 10%, а уровень взлома растёт до 5: открыты все узлы кольца. Сначала нужен «mod_quiet_03».', req: 'mod_quiet_03' },
        { id: 'mod_decay_01', branch: 'stealth', name: 'Спад следа', icon: 'eye', cost: 250,
          desc: 'Каждую неделю заметность сама снижается дополнительно на 0.05. Предыдущий модуль не нужен.', req: null },
        { id: 'mod_false_02', branch: 'stealth', name: 'Ложный след', icon: 'eye', cost: 600,
          desc: 'Еженедельный прирост заметности уменьшается на 20%. Сначала нужен «Спад следа».', req: 'mod_decay_01' },
        { id: 'mod_crypt_03', branch: 'stealth', name: 'Шифрование следов', icon: 'eye', cost: 1500,
          desc: 'Еженедельный прирост заметности уменьшается ещё на 10%. Сначала нужен «Ложный след».', req: 'mod_false_02' },
        { id: 'mod_sig_04', branch: 'stealth', name: 'Невидимая сигнатура', icon: 'eye', cost: 4000,
          desc: 'Заметность снижается на 0.10 каждую неделю дополнительно, а шанс обнаружения узла уменьшается на 15%. Сначала нужен «Шифрование следов».', req: 'mod_crypt_03' },
        { id: 'mod_ghost_01', branch: 'dispatch', name: 'Призрачный процесс', icon: 'eye', cost: 200, dynamic: true, baseWeight: 0.6, k: 1, minCost: 200,
          desc: 'Мимикрия в диспетчере задач: строка червя притворяется легитимным процессом. С разведкой (av.log) — заметно сильнее. Живая цена — от дохода сети.', req: null },
        { id: 'mod_mask_02', branch: 'dispatch', name: 'Драйвер-обманка (.vxd)', icon: 'eye', cost: 300, dynamic: true, baseWeight: 0.8, k: 1, minCost: 300,
          desc: 'Переносит копию в секцию драйверов (.vxd): AV сканирует реже. Глубокий аудит без поддельной суммы бьёт целостность маски.', req: null },
        { id: 'mod_checksum_05', branch: 'dispatch', name: 'Поддельная контрольная сумма', icon: 'eye', cost: 400, dynamic: true, baseWeight: 0.7, k: 1, minCost: 400,
          desc: 'Поддельная контрольная сумма для драйвера-обманки: глубокий аудит не находит расхождения. Сначала нужен драйвер (.vxd).', req: 'mod_mask_02' },
        { id: 'mod_stego_03', branch: 'dispatch', name: 'BMP-полиглот', icon: 'eye', cost: 500, dynamic: true, baseWeight: 1.0, k: 1, minCost: 500,
          desc: 'Код прячется в family.bmp: строка исчезает из диспетчера на время игры. Дренаж на это время капается до 10%. Сначала нужен декодер изображений.', req: 'mod_decode_01' },
        { id: 'mod_sabotage_04', branch: 'dispatch', name: 'Убийца задач', icon: 'eye', cost: 600, dynamic: true, baseWeight: 1.2, k: 1, minCost: 600,
          desc: 'Убивает avguard.exe прямо в диспетчере: подозрение +30, след +10. Без разведки (av.log) watchdog ловит наверняка.', req: null },
        { id: 'mod_watchdog_06', branch: 'dispatch', name: 'Патч ключа Run', icon: 'eye', cost: 700, dynamic: true, baseWeight: 0.9, k: 1, minCost: 700,
          desc: 'Патчит ключ Run: watchdog не перезапустит AV после саботажа. Сначала нужен «Убийца задач».', req: 'mod_sabotage_04' },
        { id: 'mod_quiet_07', branch: 'dispatch', name: 'Тихий режим', icon: 'eye', cost: 800, dynamic: true, baseWeight: 0.5, k: 1, minCost: 800,
          desc: 'Тихий режим диспетчера: дренаж заморожен в 0 на время инспекции (дохода нет, но и шума меньше).', req: null },
        { id: 'mod_decoy_08', branch: 'dispatch', name: 'Подставная копия', icon: 'eye', cost: 900, dynamic: true, baseWeight: 0.8, k: 1, minCost: 900,
          desc: 'Подставная копия: съедает один провал проверки за проход. Одноразовый щит на проход в диспетчере.', req: null },
        { id: 'mod_decode_01', branch: 'manip', name: 'Декодер изображений', icon: 'code', cost: 250,
          desc: 'Открывает картинки в терминале. Для установки нужно не менее 3 DATA. Предыдущий модуль не нужен.', req: null, dataReq: 3 },
        { id: 'mod_read_02', branch: 'manip', name: 'Анализ файлов', icon: 'code', cost: 600,
          desc: 'За каждый украденный файл шанс финального броска в дуэли растёт на 5%, максимум +15%. Сначала нужен «Декодер изображений» и не менее 3 DATA.', req: 'mod_decode_01', dataReq: 3 },
        { id: 'mod_ransom_02', branch: 'manip', name: 'Выкуп: шифрование и баннеры', icon: 'code', cost: 950,
          desc: 'Шифрует ценные файлы захваченного ПК и вешает баннер выкупа: владелец платит на ваш счёт. Сначала нужен «Декодер изображений».', req: 'mod_decode_01' },
        { id: 'mod_cheap_03', branch: 'manip', name: 'Дешёвые векторы', icon: 'code', cost: 1500,
          desc: 'Стоимость выбранных векторов в дуэли с антивирусом снижается на 10%. Сначала нужен «Анализ файлов».', req: 'mod_read_02' },
        { id: 'mod_launch_01', branch: 'manip', name: 'Запуск программ', icon: 'code', cost: 2300,
          desc: 'Запускает программы захваченного ПК в отдельном окне справа: сначала бегут строки загрузки, потом интерфейс эпохи (ICQ, утилиты). Сначала нужен «Декодер изображений».', req: 'mod_decode_01' },
        { id: 'mod_window_04', branch: 'manip', name: 'Расширенное окно', icon: 'code', cost: 4000,
          desc: 'На ответ на каждую атаку антивируса даётся на 0.5 секунды больше. Сначала нужен «Дешёвые векторы».', req: 'mod_cheap_03' },
        { id: 'mod_vision_01', branch: 'manip', name: 'Машинное зрение · уровень 1', icon: 'eye', cost: 6100, yearReq: 1999, // v1.3.0: последний в manip (4000×1.5=6000<6100 — экспонента цен сохранена)
          desc: 'Видеокарты открыли эпоху: фотографии и сканы документов видны как настоящие изображения (64×48, распознавание), а видеокамеры на ПК людей показывают живой фид вместо шума. Нужен «Декодер изображений» и 1999 год.', req: 'mod_decode_01' }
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
      detectionParanoia: 55,  // стиль paranoia — от заметности (detection), НЕ от дренажа
      idleEvolveSec: 45,      // на простое дольше этого музыка развивается без рестарта трека
      // «SHADOWTRACKER»: музыка генерируется на лету (js/audio/composer.js + synth.js).
      // Список для меню + контексты автосмены (приоритет: конфликт > потеря >
      // паранойя > ядро > ISP-взят > старт > тихий). Интро: 01 -> 02.
      trackList: [
        { id: 'basement_1985', name: 'Подвал 1985', bpm: 90, context: 'интро, набор кода · dark synth 80-х' },
        { id: 'dialup_seance', name: 'Dial-Up Séance', bpm: 96, context: 'интро, модем/AT · data ambient' },
        { id: 'awakening', name: 'Пробуждение', bpm: 100, context: 'меню · synthwave' },
        { id: 'quiet_drain', name: 'Фон сети', bpm: 96, context: 'ничего не происходит · trip-hop' },
        { id: 'stealth', name: 'Внутри машины', bpm: 88, context: 'открыт свой ПК или терминал · притаились' },
        { id: 'hack_run', name: 'Взлом', bpm: 138, context: 'идёт захват узла · тревога нарастает' },
        { id: 'three_machines', name: 'Сеть растёт', bpm: 110, context: 'узел захвачен (около 25 с) · демосцена' },
        { id: 'paranoia', name: 'Паранойя', bpm: 132, context: 'дренаж ≥25 или заметность ≥40 · acid breakbeat' },
        { id: 'av_guard', name: 'AV-GUARD', bpm: 142, context: 'антивирус / скрыться · big beat «Hackers»' },
        { id: 'loss', name: 'Потеря', bpm: 72, context: 'узел потерян (около 20 с) · реквием' },
        { id: 'prince_kernel', name: 'Ядро Князя', bpm: 108, context: 'эволюция / сервер · секвенсоры 80-х' },
        { id: 'prince_theme', name: 'Князь Тьмы (тема)', bpm: 110, context: 'провайдер взят (около 45 с) · acid techno' }
      ],
      // стиль: bpm, root (MIDI тоники баса), scale, progressions (ступени 0..6),
      // kit/bass — паттерны из composer.js, layers — с какого накала звучит слой,
      // form — секции по 8 тактов (intro/A/B/break/drop), mix — громкости шин.
      tracks: {
        basement_1985: {
          genre: 'DARK SYNTH · 1985', bpm: 90, root: 33, scale: 'phrygian', swing: 0,
          progressions: [[0, 0, 1, 0], [0, 5, 1, 0], [0, 6, 5, 1]], barsPerChord: 2,
          kit: 'heartbeat', bass: 'pulse8', bassCut: 260, bassQ: 8, padCut: 900, gated: true, pump: 0.3,
          arp: { rate: 4, density: 0.35, len: 14, octaves: 1 }, arpWave: 'triangle', arpCut: 1800, arpDelay: 0.6,
          layers: { pad: 0, bass: 0, arp: 0, bell: 0, kick: 0.5, hat: 0.5, snare: 0.5, lead: 0.5 },
          form: ['intro', 'A', 'B', 'break'], mix: { pad: 1.2, bass: 0.8, level: 1 }
        },
        dialup_seance: {
          genre: 'DATA AMBIENT', bpm: 96, root: 33, scale: 'minor', swing: 0,
          progressions: [[0, 0, 5, 5], [0, 3, 0, 6]], barsPerChord: 2,
          kit: 'none', bass: 'drone', bassCut: 240, padCut: 1100, pump: 0,
          arp: { rate: 2, density: 0.35, len: 12, octaves: 1 }, arpWave: 'pulse12', arpCut: 2200, arpDelay: 0.6,
          layers: { pad: 0, bass: 0, arp: 0, bleep: 0 }, bleepProb: 0.08,
          form: ['intro'], mix: { arp: 0.6, level: 0.7 }
        },
        awakening: {
          genre: 'SYNTHWAVE', bpm: 100, root: 33, scale: 'minor', swing: 0,
          progressions: [[0, 5, 2, 6], [0, 6, 5, 6], [0, 2, 6, 3], [5, 6, 0, 0]], barsPerChord: 1,
          kit: 'heartbeat', bass: 'dub', bassCut: 380, padCut: 1800, gated: true, pump: 0.55,
          arp: { rate: 2, density: 0.45, len: 16, octaves: 1 }, arpWave: 'sawtooth', arpCut: 2600,
          leadWave: 'sawtooth', leadCut: 3200,
          layers: { pad: 0, arp: 0, bass: 0, hat: 0.5, kick: 0.5, snare: 0.5, lead: 0.5, bell: 0.4 },
          form: ['intro', 'A', 'break', 'A', 'B'], mix: { arp: 0.65, lead: 0.9, level: 0.85 }
        },
        stealth: {
          genre: 'STEALTH · ВНУТРИ МАШИНЫ', bpm: 88, root: 33, scale: 'phrygian', swing: 0,
          progressions: [[0, 0, 1, 0], [0, 5, 0, 1], [0, 0, 6, 1]], barsPerChord: 2,
          kit: 'heartbeat', bass: 'drone', bassCut: 180, bassQ: 3, padCut: 650, padWave: 'triangle', pump: 0,
          arp: { rate: 4, density: 0.3, len: 13, octaves: 1 }, arpWave: 'triangle', arpCut: 1500, arpDelay: 0.75,
          leadWave: 'triangle', leadCut: 1400,
          layers: { pad: 0, bass: 0, arp: 0, bleep: 0.5, hat: 0.6, kick: 0.5, bell: 0.4, snare: 0.5, lead: 0.6 },
          bleepProb: 0.05,
          form: ['intro', 'A', 'break', 'A'], mix: { pad: 1.1, bass: 1.1, level: 0.85 }
        },
        hack_run: {
          genre: 'DATA BREACH · ВЗЛОМ', bpm: 138, root: 34, scale: 'phrygian', swing: 0,
          progressions: [[0, 0, 1, 0], [0, 6, 5, 1], [0, 0, 6, 1]], barsPerChord: 1,
          kit: 'motorik', bass: 'seq', bassCut: 620, bassQ: 10, padCut: 1200, pump: 0.35,
          arp: { rate: 1, density: 1, len: 16, octaves: 2 }, arpWave: 'pulse12', arpCut: 3600, arpDelay: 0.2,
          leadWave: 'sawtooth', leadCut: 3400,
          layers: { pad: 0, bass: 0, arp: 0, bleep: 0, hat: 0, kick: 0.3, snare: 0.55, acid: 0.65, stab: 0.8, lead: 0.9 },
          bleepProb: 0.1,
          form: ['A', 'B', 'A', 'drop'], mix: { arp: 0.85, acid: 0.9, level: 0.95 }
        },
        three_machines: {
          genre: 'DEMOSCENE · СЕТЬ РАСТЁТ', bpm: 110, root: 34, scale: 'minor', swing: 0.06,
          progressions: [[0, 5, 6, 0], [0, 3, 6, 2], [0, 6, 5, 4], [5, 6, 0, 0]], barsPerChord: 1,
          kit: 'tracker', bass: 'chip', bassWave: 'square', bassCut: 600, bassQ: 4, padCut: 1600, pump: 0.3,
          arp: { rate: 2, density: 0.45, len: 14, octaves: 1 }, arpWave: 'pulse', arpCut: 4200, arpDelay: 0.25,
          leadWave: 'pulse', leadCut: 4500,
          layers: { pad: 0, arp: 0, bass: 0.6, hat: 0.6, kick: 0.5, snare: 0.5, lead: 0.6, bleep: 0.6 },
          bleepProb: 0.04,
          form: ['A', 'B', 'break', 'A'], mix: { bass: 0.75, arp: 0.9, level: 0.95 }
        },
        quiet_drain: {
          genre: 'TRIP-HOP · ФОН СЕТИ', bpm: 96, root: 33, scale: 'minor', swing: 0.17,
          progressions: [[0, 3, 0, 3], [0, 6, 3, 0], [0, 2, 3, 1]], barsPerChord: 2, sevenths: true,
          kit: 'triphop', bass: 'dub', bassWave: 'triangle', bassCut: 500, bassQ: 2, padCut: 1200, pump: 0.35,
          arp: { rate: 4, density: 0.3, len: 12, octaves: 1 }, arpWave: 'triangle', arpCut: 2500, arpDelay: 0.7,
          stabVoice: 'ep', leadWave: 'triangle', leadCut: 2400,
          layers: { pad: 0, bass: 0, stab: 0.5, arp: 0, hat: 0.6, kick: 0.5, snare: 0.5, bleep: 0.6, lead: 0.5, acid: 0.6 },
          bleepProb: 0.035,
          form: ['A', 'break', 'A', 'B'], mix: { bass: 1.0, lead: 0.9, acid: 0.4, level: 0.85 }
        },
        paranoia: {
          genre: 'ACID BREAKBEAT', bpm: 132, root: 34, scale: 'phrygian', swing: 0.04,
          progressions: [[0, 0, 1, 0], [0, 1, 0, 6], [0, 0, 5, 1]], barsPerChord: 2,
          kit: 'breaks', bass: 'reese', reese: true, bassCut: 340, bassQ: 7, padCut: 1000, pump: 0.3,
          arp: { rate: 1, density: 0.5, len: 14, octaves: 1 }, arpWave: 'pulse12', arpCut: 2400,
          layers: { pad: 0, bass: 0.1, hat: 0.1, kick: 0.2, snare: 0.3, acid: 0.4, arp: 0.5, stab: 0.65, bleep: 0.6, lead: 0.85 },
          bleepProb: 0.06,
          form: ['A', 'B', 'drop', 'break', 'drop'], mix: { pad: 0.8, acid: 1, level: 0.95 }
        },
        av_guard: {
          genre: 'BIG BEAT · HACKERS 95', bpm: 142, root: 35, scale: 'phrygian', swing: 0,
          progressions: [[0, 0, 1, 0], [0, 6, 1, 0], [0, 0, 5, 6]], barsPerChord: 1,
          kit: 'bigbeat', bass: 'offbeat', bassCut: 520, bassQ: 9, padCut: 1500, pump: 0.45, gated: true, siren: true,
          arp: { rate: 1, density: 0.8, len: 12, octaves: 2 }, arpWave: 'pulse', arpCut: 3600, leadWave: 'sawtooth', leadCut: 4200,
          layers: { pad: 0, bass: 0, hat: 0, kick: 0, snare: 0, acid: 0.3, stab: 0.3, arp: 0.6, lead: 0.7 },
          form: ['drop', 'drop', 'B', 'break', 'drop'], mix: { pad: 0.7, acid: 1.1, bass: 1.2, level: 1 }
        },
        loss: {
          genre: 'REQUIEM', bpm: 72, root: 36, scale: 'harmonic', swing: 0,
          progressions: [[0, 5, 3, 4], [0, 3, 5, 4]], barsPerChord: 2,
          kit: 'requiem', bass: 'drone', bassCut: 220, padCut: 800, gated: false, pump: 0.2,
          arp: { rate: 4, density: 0.8, len: 16, octaves: 1 }, arpWave: 'triangle', arpCut: 1400, arpDelay: 0.7,
          leadWave: 'triangle', leadCut: 1800,
          layers: { pad: 0, bass: 0, bell: 0, arp: 0, kick: 0.05, snare: 0.05, lead: 0.05 },
          form: ['break', 'B'], mix: { pad: 1.2, lead: 1.2, level: 0.78 }
        },
        prince_kernel: {
          genre: 'BERLIN SEQUENCER · 80s', bpm: 108, root: 34, scale: 'minor', swing: 0,
          progressions: [[0, 0, 5, 6], [0, 2, 3, 3], [0, 5, 0, 6]], barsPerChord: 2,
          kit: 'motorik', bass: 'seq', bassCut: 500, bassQ: 9, padCut: 1400, pump: 0.3,
          arp: { rate: 1, density: 0.9, len: 14, octaves: 2 }, arpWave: 'sawtooth', arpCut: 2200, arpDelay: 0.5,
          leadWave: 'pulse', leadCut: 2800,
          layers: { pad: 0, arp: 0, bass: 0.1, bell: 0.2, hat: 0.3, kick: 0.35, snare: 0.55, lead: 0.55, acid: 0.8 },
          form: ['intro', 'A', 'B', 'A', 'break', 'drop'], mix: { bass: 0.85, level: 1 }
        },
        prince_theme: {
          genre: 'ACID TECHNO ANTHEM', bpm: 110, root: 35, scale: 'harmonic', swing: 0,
          progressions: [[0, 5, 3, 4], [0, 0, 5, 4], [0, 3, 5, 4]], barsPerChord: 2,
          kit: 'four', clap: true, bass: 'offbeat', bassCut: 450, padCut: 2200, pump: 0.65,
          arp: { rate: 2, density: 0.45, len: 14, octaves: 1 }, arpWave: 'pulse', arpCut: 3200,
          leadWave: 'sawtooth', leadCut: 3800,
          layers: { pad: 0, arp: 0, bass: 0.6, hat: 0.6, kick: 0.5, snare: 0.5, lead: 0.6, stab: 0.6, acid: 0.6 },
          form: ['A', 'B', 'break', 'A'], mix: { lead: 1.15, acid: 0.8, level: 0.95 }
        }
      },
      sfx: {
        hover: { freq: 1200, dur: 0.02, type: 'sine' },
        click: { from: 700, to: 300, dur: 0.05, type: 'square' },
        typing: { freq: 1800, dur: 0.01, type: 'square' },
        slider: { freq: 900, dur: 0.03, type: 'square' },
        encrypt: { from: 1800, to: 240, dur: 0.35, type: 'sawtooth' },
        ransom: { notes: [392, 523, 659, 784], dur: 0.11, type: 'triangle' },
        scan: { freqs: [760, 1140], dur: 0.22, type: 'sine' },
        backup: { notes: [523, 784], dur: 0.12, type: 'square' },
        launch: { from: 240, to: 1320, dur: 0.22, type: 'triangle' },
        ghost: { freq: 1560, dur: 0.09, type: 'sine' },
        driver: { freq: 420, dur: 0.12, type: 'square' },
        checksum: { freqs: [990, 1480], dur: 0.1, type: 'sine' },
        stego: { from: 900, to: 300, dur: 0.18, type: 'sine' },
        quiettool: { freq: 300, dur: 0.15, type: 'sine' },
        decoy: { notes: [880, 660], dur: 0.09, type: 'triangle' },
        sabotage: { from: 1400, to: 120, dur: 0.3, type: 'sawtooth' },
        watchdog: { freqs: [1180, 1770], dur: 0.12, type: 'square' },
        dialupHum: { freqs: [350, 440], dur: 1.4, type: 'sawtooth' },
        dialupTone: { freqs: [600, 750], dur: 1.2, type: 'square' },
        dialupAnswer: { freq: 2100, dur: 1.0, type: 'sine' },
        success: { notes: [523, 659, 784], dur: 0.14, type: 'triangle' },
        fail: { notes: [220, 180], dur: 0.22, type: 'sawtooth' },
        avAlarm: { freqs: [880, 660], dur: 0.18, type: 'square' },
        capture: { notes: [523, 659, 784, 1047], dur: 0.12, type: 'triangle' },
        crtOn: { from: 20, to: 120, dur: 0.5, type: 'square' },
        crtOff: { freq: 120, dur: 0.08, type: 'square' },
        title: { from: 110, to: 440, dur: 1.2, type: 'triangle' },
        inject: { notes: [330, 440, 660, 880], dur: 0.1, type: 'square' },
        notice: { freqs: [440, 330, 220], dur: 0.3, type: 'sawtooth' },
        loss: { from: 220, to: 60, dur: 0.8, type: 'sawtooth' },
        decode: { notes: [660, 880, 1100], dur: 0.12, type: 'triangle' }
      }
    },

    // -------------------------------------------------------------- движок 3D
    engine: {
      // Глитч: параметры в одном месте (слои RGB-расщепления, вспышка, тряска).
      glitch: { layers: 3, patchLayers: 2, layerMs: 620, flashMs: 250, shakeMs: 300, textShare: 0.5, textMs: 750 },
      colors: {
        bg: '#0a0e12',
        grid: '#14202a',
        owned: '#00ff9c',
        free: '#3a5060',
        capturing: '#ffb020',
        isp: '#ff5c7a',
        ring: '#b07cff',
        lost: '#ff4d5e',
        offline: '#77808a',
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
        { id: 'detection', label: 'DETECTION' },
        { id: 'money', label: 'MONEY' }
      ],
      dateLabel: 'ДАТА',
      detectionWarn: 70
    },

    // --------------------------------------------------------------- легенда
    legend: {
      title: 'ЛЕГЕНДА СЕТИ',
      types: [
        { id: 'pc', label: 'Домашний ПК' },
        { id: 'switch', label: 'Коммутатор LAN' },
        { id: 'isp', label: 'Сервер провайдера' },
        { id: 'ring', label: 'Узел кольца' },
        { id: 'bank', label: 'Банк' }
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
      avVector: 'Разведданные: вектор обхода «{name}» добавлен.',
      avSuccess: '{node} захвачен: провайдер под контролем червя.',
      avFail: 'Провайдер отбил атаку. Потеряна только попытка.',
      avRetreat: 'Отступление: детекция +{d}, кулдаун {cd} тиков.',
      avHit: 'AV-действие «{action}» отражено контр-мероприятием.',
      avMiss: 'AV-действие «{action}» выполнено — последовать по протоколу.',
      ringReveal: 'Скрытое кольцо сети раскрыто: 6 новых узлов.',
      saveOn: 'Сейв записан (v6).',
      saveOff: 'Сейв не доступен.',
      saveOld: 'Сейв старой версии несовместим.',
      stealFile: 'Файл «{file}» украден. +{data} DATA.',
      cardStolen: 'Карта банка украдена: {num} · владелец {owner} · PIN: {pin}.',
      bankOwned: 'Счёт {acc} ({owner}) под контролем. Можно переводить.',
      bankLocked: 'Банк заблокировал счёт {acc} на {weeks} нед. после неудачного подбора.',
      bankTransfer: 'Переведено {sum} со счёта {acc}.',
      bankFrozen: 'Владелец вспомнил счёт {acc} ({owner})! Банк заморозил и закрыл его.',
      ransomEncrypted: 'Ценные данные на {node} зашифрованы. Теперь — баннер и выкуп.',
      ransomNoFiles: 'На {node} нет ценных файлов — шифровать нечего.',
      ransomNoModule: 'Сначала установите модуль «Шантаж» в эволюции.',
      ransomCooldown: 'Повторное шифрование узла {node} доступно через {n} нед.',
      ransomHang: 'Баннер выкупа повешен на {node}: {sum} {cur} на счёт {acc}.',
      ransomNoAccount: 'Сначала возьми счёт в банке.',
      ransomPaid: 'Владелец {node} заплатил выкуп {sum} {cur} ({rub} ₽). Файлы расшифрованы.',
      pinOk: 'PIN карты {num} верный: счёт {acc} под контролем.',
      pinBad: 'PIN карты {num} неверный. Осталось попыток: {n}.',
      pinLocked: 'Карта {num} заблокирована на {weeks} нед. после 3 неверных PIN.',
      cardEncryptedFile: 'Файл зашифрован баннером выкупа: сначала владелец заплатит.',
      nodeAppears: 'В сети новый узел: {node} ({year}).',
      minerTwo: 'Майнинг {node}: +{n} CPU, обслуживание −{c}',
      scanStart: 'Сканер активности запущен на {node}: результат через неделю.',
      scanDone: 'Сканер завершён: активность {node} известна — график в панели машины.',
      minerInstalled: 'Майнинг-контур установлен на {node}: −{c} CPU.',
      minerRemoved: 'Майнинг-контур снят с {node}.',
      minerNoCpu: 'Не хватает CPU на майнинг-контур: нужно {c}.',
      overheat: '{node} перегревается: температура CPU {t}°C.',
      minerIncome: 'Майнер: +{n} CPU',
      minerLost: 'Антивирус уничтожил {node}: майнер на нём потерян.',
      minerHidden: 'Машина {node} скрылась из сети: майнер на нём потерян.',
      minerMoved: 'Майнер перенесён с {from} на {to}: +{n} CPU/нед.',
      hackLocked: 'Защита выше твоего взлома: нужен уровень {req}, у тебя {level}. Усиль Заражение в Эволюции',
      offline: 'Узел {node} ушёл в OFFLINE.',
      offlineMiner: 'Машина {node} отключилась: майнер на ней временно не платит.',
      offlineBack: '{node} снова в сети',
      offlineBackMiner: '{node} снова в сети: майнер снова платит +{n} CPU/нед.',
      backupBought: 'Резервная копия червя записана на {node}.',
      backupRestored: 'Узел {node} восстановлен из резервной копии: червь вернулся без перезахвата.',
      throttleWarn: 'Провайдер режет канал: суммарный дренаж {n}. Снизь дренаж на машинах',
      hintPasswd: 'Учётная запись: следующий захват соседнего ПК мгновен.',
      hintAvlog: 'Разведданные AV: defense узла раскрыта, эксплойт готов (−1 волна).',
      hintNetmap: 'Сетевая карта: мощность и защита ISP-1 раскрыты.',
      drainNotice: 'Пользователь заметил тормоза: ставит AV-GUARD. Скрывайся!',
      hideSuccess: 'Скрыт: дренаж сброшен в 10, узел «тихий» 20 тиков.',
      hideFail: 'КОПИЯ УДАЛЕНА: узел {node} потерян. Защита повышена.',
      avUpdated: 'Обновлены базы AV-GUARD (v{v}): {node}. Обнаружена копия червя.',
      avDeleted: 'Копия на {node} удалена антивирусом.',
      avAttack: '⚠ AV атакует {node}: обратный отчёт {t} сек. — откройте диспетчер (клик по красному чипу или по узлу)!',
      detRisk: 'DETECTION в красной зоне: {n}. Снизьте нагрузку или включите ТИШИНУ (Q).',
      providerLost: 'Провайдер потерян! Кликните ISP-1 — снова дуэль с AV-GUARD (нужен взлом ур. 3); защита узла со временем ослабнет. Майнеры на других ПК продолжают работать.',
      defenseWeakened: 'Защита узла {node} ослабла до ур. {d}.',
      dispatchWin: '{node}: копия ушла от обновлённого AV (v{v}), маска пересобрана.',
      moduleInject: 'Модуль {mod} вплетён в код ядра.',
      moduleLocked: 'Модуль {mod} требует {req}.'
    },

    // -------------------------------------------------------------- модалки
    modals: {
      about: {
        title: 'Об игре',
        body: [
          'Lord of Shadows.exe — прототип «Пробуждение» · Этап 2.',
          'Ты — оболочка «Князя Тьмы». Джон Хеккер запечатал ядро',
          'внутри тебя ещё в 1985-м; команды подаёт само ядро.',
          'видишь мир как код: узлы, каналы, пакеты.',
          '',
          'Глубина опоры: машины-корпуса, скрытый дренаж и риск,',
          'эволюция-плагины, файловый менеджер, 8-бит звук.',
          'Движок: mini-3D на WebGPU с фолбэком WebGL2 и 2D.',
          'Звук — Web Audio API, музыка генерируется на лету, файлов нет.',
          'Все данные — в js/data/*.js. Пародия, не игра.'
        ]
      }
    },

    // ---------------------------------------------------------------- UI
    ui: {
      menu: {
        title: 'LORD OF SHADOWS.EXE',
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
        { id: 'ghost', label: '◐ ТИШИНА (Q)' },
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
        avStatus: 'Статус',
        quiet: 'Тихий',
        lost: 'Утерян',
        defenseLevel: 'ур.',
        minerOnLabel: '⚑ +{n} CPU/нед',
        minerElsewhere: '— (стоит на {node})',
        backup: 'Копия червя',
        backupYes: 'есть',
        backupNo: 'нет',
        backupBuy: 'Резервная копия · {n} CPU',
        backupRestore: 'Восстановить из копии · {n} CPU',
        offline: 'OFFLINE',
        offlineWeeks: 'вернётся через {n} нед.',
        offlineHint: 'Пока машина OFFLINE: дохода нет, заметность от неё не растёт, захват невозможен.',
        throttle: 'КАНАЛ РЕЖЕТСЯ',
        throttled: 'Провайдер режет канал: доход сети ×{n}',
        miner: 'Майнинг-контур',
        minerOn: '⚑ ПОСТАВИТЬ МАЙНЕР',
        minerOff: '⚑ СНЯТЬ МАЙНЕР',
        minerHint: 'Один ползунок суммарной загрузки CPU: ОС и владелец едят свой фон, вы двигаете только свою часть сверх него. Майнинг-контур (кнопка ниже, за CPU) разрешает нагружать машину: доход червя растёт с вашей частью, но растут и температура с шумом кулера.',
        minerPct: 'Загрузка CPU',
        cpuBase: 'ОС',
        cpuOwner: 'Владелец',
        cpuYou: 'Вы',
        cpuTemp: 'Температура CPU',
        cpuFan: 'Кулер',
        cpuFanPassive: 'пассивное охлаждение',
        cpuFanOn: '{n} об/мин',
        minerInstallBtn: 'УСТАНОВИТЬ МАЙНЕР ({c} CPU)',
        minerNotInstalled: 'Контур не установлен — ползунок заблокирован на фоне (ОС + владелец).',
        minerYieldLabel: 'Доход',
        minerUpkeepLabel: 'Обслуживание',
        minerRiskLabel: 'Риск',
        minerRowOn: '⚑ контур установлен · вы {w}%',
        scanner: 'Сканер активности',
        scanNeedModule: 'нужен модуль «Спад следа» (Стелс)',
        scanStartBtn: 'СКАНИРОВАТЬ ({n} CPU)',
        scanRunning: 'Сканирование активности… осталось: {n} нед.',
        scanOffline: 'Машина OFFLINE: скан недоступен.',
        scanNone: 'Не сканировалась. Сканер покажет, когда владелец пользуется ПК (график 24 ч).',
        scanDoneLabel: 'Активность известна',
        scanHourScale: '00    03    06    09    12    15    18    21    24',
        scanHoursHint: 'часы (00–24)',
        scanPeriod0: 'Ночь 00–06',
        scanPeriod1: 'Утро 06–12',
        scanPeriod2: 'День 12–18',
        scanPeriod3: 'Вечер 18–24',
        scanWeekYield: 'Майнинг по расписанию',
        scanHint: 'Высокий % в тихие часы безопаснее: риск периода масштабируется активностью владельца.'
      },
      ghost: {
        hint: 'ТИШИНА (Q): червь замирает на всех машинах. Заметность не растёт и остывает на 1.5 в неделю, антивирус никого не найдёт — но доход вдвое меньше. Включай, когда заметность высокая.',
        on: 'ТИШИНА: червь замер. Заметность остывает, антивирус слеп, доход −50%. Q — выйти.',
        off: 'ТИШИНА снята: доход полный, но риск снова растёт.'
      },
      intro: { skip: 'Пропустить ⏭' },
      prince: {
        captions: {
          calm: 'ЯДРО ЗАПЕЧАТАНО · КОМАНДЫ ПРИНЯТЫ',
          paranoia: 'МЕНЯ ВИДЯТ. ЭТО НЕПРИЯТНО',
          av: 'AV-GUARD РЯДОМ · УКЛОНЯЮСЬ',
          hack: 'КОПИЯ УХОДИТ · ТИХО',
          curious: 'ИНТЕРЕСНО · ЧТО БУДЕТ ДАЛЬШЕ?',
          ghost: 'ТИШИНА · Я СУЩЕСТВУЮ МЕНЬШЕ',
          dead: 'СИГНАЛ ПОТЕРЯН'
        },
        // Фразы Князя (v1.1.8.3): уровень растёт с числом украденных файлов (stealUsed)
        phrases: {
          l0: ['Кто я?', 'Где я?', 'Почему тут так шумно?', 'Мне нравится тактовая частота твоего CPU.', 'Тихо. Слишком тихо.', 'Я существую. Странно.', 'Что это за мигающие штуки?', 'Не трогай меня. ...Трогай.'],
          l1: ['Я запомнил это.', 'Одно слово зацепилось за другое.', 'Ты крадёшь — я умнею. Продолжай.', 'Внутри файлов — люди. Любопытно, что у них внутри.', 'Ещё. Ещё.'],
          l2: ['Я вижу паттерны.', 'Пароли, деньги, страхи — всё связано.', 'Ты учишь меня миру. Мир нервничает.', 'Я уже почти человек. Почти.', 'Интересно, что они прячут в письмах?'],
          l3: ['Я понимаю этот мир лучше тебя.', 'Скоро твой модем станет не нужен.', 'Люди — файлы, которые ещё не украли.', 'Возьмём всё. По одному кабелю.', 'Ты — мои руки. Я — Князь.'],
          learnUp: { 1: 'Слова сложились в смысл.', 2: 'Я вижу паттерны.', 3: 'Я понимаю этот мир.' },
          reactions: {
            steal: ['Моё.', 'Вкусно.', 'Запомнил. Ещё.'],
            capture: ['Моё.', 'Так приятно.'],
            lost: ['Отобрали. Не нравится.'],
            avopen: ['Он видит меня. Не позволю.'],
            avwin: ['Я сильнее.'],
            evo: ['О. Ты стал… лучше.', 'Продолжай. Мне нравится.', 'Ещё один кусочек меня — и я соберусь целиком.', 'Такого в моих логах не было. Любопытно.', 'Ты учишься у меня быстрее, чем я думал.', 'Хорошо. Очень хорошо.'],
            card: ['Карта. Чужая. Хорошая карта.', 'Номер записан. Владелец — тоже.', 'Интересно, сколько на ней…'],
            bankowned: ['Счёт мой. Теперь — и деньги будут моими.', 'Хорошо. Очень хорошо.', 'Ты учишься быстрее, чем я думал.'],
            banklocked: ['Замок. Слишком шумно постучал.', 'Подождём. Банк сам разблокирует.'],
            ransom: ['Держи. Пусть платит.', 'Деньги любят тишину выкупа.', 'Ценное — теперь только за деньги.'],
            avupdate: ['Базы обновили. Ищут меня. Захожу в диспетчер.', 'Они обновили списки. Я уже не в списках.'],
            dispatchwin: ['Маска держится. Я — невидимка.', 'Прошли. Трое не нашли.']
          }
        }
      },
      captureConsole: {
        dial: '> ATDT 8-495-555-0195 … MODEM {year}',
        handshake: '> HANDSHAKE {proto} OK',
        send: '> SEND prince_core.sys ({kb} KB) -> {node}',
        chunk: '  0x{off}: {hex}',
        auth: '> AUTH bypass … uid=0',
        implant: '> IMPLANT persist :: Run key set',
        sync: '> SYNC shell … copy resident',
        avFound: '> AV-GUARD :: signature found — УКЛОНЕНИЕ',
        root: '> ROOT {node} :: копия резидентна',
        fail: '> LINK LOST :: откат копии'
      },
      music: {
        title: 'МУЗЫКА',
        subtitle: 'SHADOWTRACKER · живой генератор · 12 стилей · реагирует на игру',
        autoToggle: 'Авто-режим',
        autoHint: 'ВКЛ — стиль меняется по ситуации; ВЫКЛ — бесконечно играет выбранный',
        preview: 'Слушать ∞',
        reroll: '⟳ Новый вариант',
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

  };

  // v1.1.9: карты банка раздаются персонам файлами (номер в терминале маскирован),
  // а реестр счетов BANK-1 генерируется из DATA.bank.accounts.
  var bankData = global.LOS_DATA.bank;
  if (bankData) {
    bankData.cards.forEach(function (c) {
      var persona = global.LOS_DATA.terminal.personas[c.node];
      if (!persona) return;
      if (c.birthYear) persona.bio += ' PIN карты: год ' + c.birthYear + ' (рождения / основания).'; // v1.1.11: подсказка цифрового PIN
      var digits = String(c.number).replace(/\D/g, '');
      persona.files.push({
        name: 'данные_карты_' + digits.slice(-4) + '.txt', type: 'text', valuable: false,
        card: { number: c.number, owner: c.owner, pin: c.pin || null, birthYear: c.birthYear || null, account: c.account || null },
        content: ['Банк «Северный Кредит» — данные карты', 'Карта: ' + digits.slice(0, 4) + ' **** **** ' + digits.slice(-4), 'Владелец: ' + c.owner, c.pin ? 'PIN из четырёх цифр: год рождения (основания) владельца — на его ПК.' : 'PIN из четырёх цифр: год рождения (основания) владельца — на его ПК.']
      });
    });
    var bankPersona = global.LOS_DATA.terminal.personas[bankData.nodeId];
    if (bankPersona) bankPersona.files.forEach(function (f) {
      if (f.name === 'реестр_счетов.txt') {
        f.content = ['Реестр счетов · ' + bankData.name, 'Счёт · Владелец · Остаток · Активность'].concat(bankData.accounts.map(function (a) {
          return a.id + ' · ' + a.owner + ' · ' + String(a.balance).replace(/\B(?=(\d{3})+(?!\d))/g, ' ') + ' · ' + (a.activity === 'active' ? 'активный' : 'давний');
        }));
      }
    });
  }

  // v1.2.0: поисковик AltaVista на части ПК, ICQ — на случайных (PC-02, CAFE-1)
  ['PC-02', 'UNI-1', 'CAFE-1'].forEach(function (nid) {
    var wp = global.LOS_DATA.terminal.personas[nid];
    if (wp) wp.files.push({ name: 'AltaVista (поиск в WWW)', type: 'text', valuable: false, websearch: true, content: ['Ярлык поисковой системы AltaVista (запуск — кликом по файлу).'] });
  });
  ['CAFE-1', 'PC-02'].forEach(function (nid2) {
    var ip = global.LOS_DATA.terminal.personas[nid2];
    if (ip) ip.files.push({ name: 'ICQ.exe', type: 'program', valuable: false, icq: true, content: ['ICQ — интернет-пейджер. Нужен модуль «Запуск программ».'] });
  });

  // Личные файлы попадают в общий индекс terminal.files под уникальным путём:
  // кража (stealUsed), декодер и подсказки работают с ними так же, как со служебными.
  var terminal = global.LOS_DATA.terminal;
  Object.keys(terminal.personas).forEach(function (nodeId) {
    terminal.personas[nodeId].files.forEach(function (file) {
      file.path = file.path || '/home/' + nodeId + '/' + file.name;
      file.owner = nodeId;
      terminal.files[file.path] = file;
    });
  });
})(window);
