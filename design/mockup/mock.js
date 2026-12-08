/* Siqraft — статический кликабельный макет (D00).
 * Ванильный JS, без сборки и зависимостей. Открывается двойным кликом по index.html.
 * Параметры URL (для скриншотов): ?screen=7&theme=dark&lang=ru&tab=package&chat=agent
 */
(function () {
  'use strict';

  // ---------------------------------------------------------------- i18n

  const I18N = {
    ru: {
      mockLabel: 'макет D00',
      s1: 'Главный',
      s2: 'Вопрос',
      s3: 'Тема, раунд, пакет',
      s4: 'Медиа',
      s5: 'Проверка',
      s6: 'История',
      s7: 'Чат',
      s8: 'Разрешение',
      s9: 'Пустое',

      theme: 'Тема',
      themeLight: 'Светлая',
      themeDark: 'Тёмная',
      lang: 'Язык',

      open: 'Открыть',
      save: 'Сохранить',
      saveAs: 'Сохранить как',
      check: 'Проверить',
      saveAnyway: 'Сохранить всё равно',
      unsaved: 'не сохранено',
      saved: 'сохранено',
      collapse: 'Свернуть',
      expand: 'Развернуть',
      close: 'Закрыть',
      add: 'Добавить',
      remove: 'Удалить',
      duplicate: 'Дублировать',
      up: 'Выше',
      down: 'Ниже',
      cancel: 'Отмена',

      packProps: 'Свойства пакета',
      treeSearch: 'Поиск по дереву',
      addRound: 'Раунд',
      addTheme: 'Тема',
      addQuestion: 'Вопрос',
      filter: 'Фильтр',

      name: 'Название',
      authors: 'Авторы',
      difficulty: 'Сложность',
      language: 'Язык пакета',
      publisher: 'Издатель',
      tags: 'Теги',
      logo: 'Логотип',
      comment: 'Комментарий',
      sources: 'Источники',
      price: 'Цена',
      type: 'Тип вопроса',
      typeParams: 'Параметры типа',
      content: 'Содержимое вопроса',
      correct: 'Правильные ответы',
      wrong: 'Неправильные ответы',
      mediaOf: 'Медиа пакета',
      round: 'Раунд',
      roundType: 'Тип раунда',
      roundNormal: 'Обычный',
      roundFinal: 'Финальный',
      themeComment: 'Комментарий темы',

      tNormal: 'Обычный',
      tStake: 'Ставка',
      tSecret: 'Секрет',
      tNoRisk: 'Без риска',
      tForAll: 'Для всех',
      tStakeAll: 'Ставка для всех',
      tSecretPublicPrice: 'Секрет (цена известна)',
      tSecretNoQuestion: 'Секрет без вопроса',
      secretTheme: 'Тема',
      priceSet: 'Цена',
      priceMin: 'Минимум',
      priceMax: 'Максимум',
      priceStep: 'Шаг',
      selectionMode: 'Кому можно отдать',
      selAny: 'Любому',
      selHighest: 'С наибольшей суммой',
      selAllPossible: 'Всем возможным',
      selExceptCurrent: 'Кроме текущего',
      paramsNone: 'У этого типа нет обязательных параметров: в params ничего не пишется.',
      paramsStake:
        'Отдельных параметров у ставки нет: цена берётся из поля «Цена», сумму игроки назначают в игре.',
      answerDisplay: 'Показ после ответа',
      answerDisplayHint:
        'Необязательно, param answer. Текст, картинка, звук или видео, которые ведущий показывает после ответа.',
      answerSample: 'Староместская площадь: ратуша с часами Орлой.',
      optional: 'необязательно',
      undoAction: 'Отменить',
      authorPackage: 'Автор пакета',
      you: 'Вы',
      finalShort: 'финал',
      toastUndo: 'Изменение отменено',
      questionsShort: 'вопросов',
      themesShort: 'тем',
      roundsShort: 'раунда',
      yes: 'Да',
      no: 'Нет',

      text: 'Текст',
      image: 'Картинка',
      sound: 'Звук',
      video: 'Видео',
      addElement: 'Добавить элемент',
      elementText: 'Текст вопроса',
      elementImage: 'Картинка · prague.jpg',
      elementSound: 'Звук · vltava.mp3',
      elementVideo: 'Видео · hradcany.mp4',

      agentChanged: 'изменено агентом, не проверено',
      markChecked: 'Проверено',
      edited: 'Изменён',
      editedAt: 'изменён 10:12',
      openNode: 'Открыть узел',

      chatTitle: 'Чат',
      chooseAgent: 'Агент',
      agentNotInstalled: 'Агент не установлен',
      agentNotInstalledHint:
        'Установите Claude Code, OpenCode или Gemini CLI и укажите путь в настройках. Пока агент недоступен, пакет можно править вручную.',
      agentSettings: 'Настройки агентов',
      stop: 'Стоп',
      send: 'Отправить',
      composerPlaceholder: 'Задание агенту. @ — упомянуть узел',
      plan: 'План агента',
      turn: 'ход агента',
      quickTasks: 'Готовые задания',
      qtTheme: 'Сгенерировать тему',
      qtFacts: 'Проверить факты',
      qtDupes: 'Найти дубли',
      qtDifficulty: 'Выровнять сложность',
      qtImport: 'Импорт из текста',
      mention: 'Узел в промпте',
      thinking: 'думает…',

      mediaTitle: 'Медиа пакета',
      mediaAll: 'Все файлы',
      mediaUnused: 'Не используются',
      mediaMissing: 'Отсутствуют',
      addFile: 'Добавить файл',
      usedIn: 'Где используется',
      notUsed: 'Не используется',
      missingFile: 'Файл отсутствует',
      mediaCount: '8 файлов · 62,4 МБ',
      openFolder: 'Открыть папку',

      validTitle: 'Проверка пакета',
      errors: 'Ошибки',
      warnings: 'Предупреждения',
      errorsCount: '3 ошибки',
      warningsCount: '5 предупреждений',
      noErrors: 'Ошибок нет',
      gotoNode: 'Перейти к узлу',
      runCheck: 'Проверить снова',
      exportReport: 'Экспорт отчёта',
      checkedWhen: 'проверено 10:14',

      historyTitle: 'История изменений',
      rollback: 'Откатить ход',
      rollbackTurn: 'Откатить ход',
      authorHuman: 'Человек',
      authorAgent: 'Claude Code',
      authorCli: 'CLI',
      filterAll: 'Все авторы',
      agentTurnNote: '4 изменения в одном ходе',

      permTitle: 'Агент просит разрешение',
      permWhat: 'Что просит',
      permTool: 'Инструмент',
      permArgs: 'Аргументы',
      permWhy: 'Зачем',
      permWhyText: 'Добавить вопрос в тему «Прага» — так вы просили в задании.',
      allowOnce: 'Разрешить один раз',
      allowAlways: 'Всегда для сессии',
      deny: 'Отклонить',
      permFootNote: 'Разрешение действует только в этой сессии.',

      emptyTitle: 'Пакет не открыт',
      emptyLead:
        'Создайте новый пакет для SIGame или откройте существующий файл .siq. Агент в чате сможет собрать темы и вопросы за вас.',
      newPack: 'Новый пакет',
      openFile: 'Открыть файл',
      recent: 'Недавние',
      emptyHint: 'Поддерживаются форматы .siq версий 4 и 5',
      yesterday: 'вчера',
      daysAgo: '3 дня назад',
      weekAgo: 'неделю назад',

      toastTheme: 'Тема переключена',
      toastLang: 'Язык интерфейса переключён',
      toastSelected: 'Открыт узел',
      toastSaved: 'Пакет сохранён (макет)',
      toastAllowed: 'Агент получил разрешение',
      toastDenied: 'Запрос отклонён',
      toastRolledBack: 'Ход агента откачен',
      toastChat: 'Агент получил задание',
      toastAgentMissing: 'Агент не установлен — задание не отправлено',
      toastCopied: 'Скопировано',
      toastChecked: 'Метка «агент» снята',

      version: 'v0.1 · Ubuntu',
    },
    en: {
      mockLabel: 'D00 mockup',
      s1: 'Main',
      s2: 'Question',
      s3: 'Theme, round, pack',
      s4: 'Media',
      s5: 'Validation',
      s6: 'History',
      s7: 'Chat',
      s8: 'Permission',
      s9: 'Empty',

      theme: 'Theme',
      themeLight: 'Light',
      themeDark: 'Dark',
      lang: 'Language',

      open: 'Open',
      save: 'Save',
      saveAs: 'Save as',
      check: 'Validate',
      saveAnyway: 'Save anyway',
      unsaved: 'unsaved changes',
      saved: 'saved',
      collapse: 'Collapse',
      expand: 'Expand',
      close: 'Close',
      add: 'Add',
      remove: 'Delete',
      duplicate: 'Duplicate',
      up: 'Move up',
      down: 'Move down',
      cancel: 'Cancel',

      packProps: 'Package properties',
      treeSearch: 'Search the tree',
      addRound: 'Round',
      addTheme: 'Theme',
      addQuestion: 'Question',
      filter: 'Filter',

      name: 'Name',
      authors: 'Authors',
      difficulty: 'Difficulty',
      language: 'Package language',
      publisher: 'Publisher',
      tags: 'Tags',
      logo: 'Logo',
      comment: 'Comment',
      sources: 'Sources',
      price: 'Price',
      type: 'Question type',
      typeParams: 'Type options',
      content: 'Question content',
      correct: 'Correct answers',
      wrong: 'Wrong answers',
      mediaOf: 'Package media',
      round: 'Round',
      roundType: 'Round type',
      roundNormal: 'Regular',
      roundFinal: 'Final',
      themeComment: 'Theme comment',

      tNormal: 'Regular',
      tStake: 'Stake',
      tSecret: 'Secret',
      tNoRisk: 'No risk',
      tForAll: 'For all',
      tStakeAll: 'All-player stake',
      tSecretPublicPrice: 'Secret (price known)',
      tSecretNoQuestion: 'Secret without question',
      secretTheme: 'Theme',
      priceSet: 'Price',
      priceMin: 'Minimum',
      priceMax: 'Maximum',
      priceStep: 'Step',
      selectionMode: 'Who can receive it',
      selAny: 'Anyone',
      selHighest: 'Highest score',
      selAllPossible: 'All possible',
      selExceptCurrent: 'Anyone but current',
      paramsNone: 'This type has no required parameters: nothing is written to params.',
      paramsStake:
        'A stake has no extra parameters: the price comes from the Price field, players set the amount in game.',
      answerDisplay: 'Shown after the answer',
      answerDisplayHint:
        'Optional, param answer. Text, image, sound or video the host shows after the answer.',
      answerSample: 'Old Town Square: the town hall with the Orloj clock.',
      optional: 'optional',
      undoAction: 'Undo',
      authorPackage: 'Package author',
      you: 'You',
      finalShort: 'final',
      toastUndo: 'Change undone',
      questionsShort: 'questions',
      themesShort: 'themes',
      roundsShort: 'rounds',
      yes: 'Yes',
      no: 'No',

      text: 'Text',
      image: 'Image',
      sound: 'Sound',
      video: 'Video',
      addElement: 'Add element',
      elementText: 'Question text',
      elementImage: 'Image · prague.jpg',
      elementSound: 'Sound · vltava.mp3',
      elementVideo: 'Video · hradcany.mp4',

      agentChanged: 'changed by agent, not reviewed',
      markChecked: 'Reviewed',
      edited: 'Edited',
      editedAt: 'edited 10:12',
      openNode: 'Open node',

      chatTitle: 'Chat',
      chooseAgent: 'Agent',
      agentNotInstalled: 'Agent is not installed',
      agentNotInstalledHint:
        'Install Claude Code, OpenCode or Gemini CLI and set its path in settings. Until then, edit the package by hand.',
      agentSettings: 'Agent settings',
      stop: 'Stop',
      send: 'Send',
      composerPlaceholder: 'Task for the agent. @ — mention a node',
      plan: 'Agent plan',
      turn: 'agent turn',
      quickTasks: 'Ready tasks',
      qtTheme: 'Generate a theme',
      qtFacts: 'Check facts',
      qtDupes: 'Find duplicates',
      qtDifficulty: 'Level difficulties',
      qtImport: 'Import from text',
      mention: 'Node in prompt',
      thinking: 'thinking…',

      mediaTitle: 'Package media',
      mediaAll: 'All files',
      mediaUnused: 'Not used',
      mediaMissing: 'Missing',
      addFile: 'Add file',
      usedIn: 'Used in',
      notUsed: 'Not used',
      missingFile: 'File is missing',
      mediaCount: '8 files · 62.4 MB',
      openFolder: 'Open folder',

      validTitle: 'Package validation',
      errors: 'Errors',
      warnings: 'Warnings',
      errorsCount: '3 errors',
      warningsCount: '5 warnings',
      noErrors: 'No errors',
      gotoNode: 'Go to node',
      runCheck: 'Validate again',
      exportReport: 'Export report',
      checkedWhen: 'checked 10:14',

      historyTitle: 'Change history',
      rollback: 'Roll back step',
      rollbackTurn: 'Roll back step',
      authorHuman: 'Human',
      authorAgent: 'Claude Code',
      authorCli: 'CLI',
      filterAll: 'All authors',
      agentTurnNote: '4 changes in one turn',

      permTitle: 'Agent asks for permission',
      permWhat: 'What it asks',
      permTool: 'Tool',
      permArgs: 'Arguments',
      permWhy: 'Why',
      permWhyText: 'Add a question to “Prague” — that is what you asked for.',
      allowOnce: 'Allow once',
      allowAlways: 'Always for session',
      deny: 'Deny',
      permFootNote: 'The permission lasts only for this session.',

      emptyTitle: 'No package open',
      emptyLead:
        'Create a new SIGame package or open an existing .siq file. The agent in chat can build themes and questions for you.',
      newPack: 'New package',
      openFile: 'Open file',
      recent: 'Recent',
      emptyHint: 'Formats .siq v4 and v5 are supported',
      yesterday: 'yesterday',
      daysAgo: '3 days ago',
      weekAgo: 'a week ago',

      toastTheme: 'Theme switched',
      toastLang: 'Interface language switched',
      toastSelected: 'Node opened',
      toastSaved: 'Package saved (mockup)',
      toastAllowed: 'The agent got permission',
      toastDenied: 'Request denied',
      toastRolledBack: 'Agent turn rolled back',
      toastChat: 'Task sent to the agent',
      toastAgentMissing: 'Agent is not installed — task not sent',
      toastCopied: 'Copied',
      toastChecked: 'Agent mark removed',

      version: 'v0.1 · Ubuntu',
    },
  };

  const state = {
    screen: 1,
    theme: 'light',
    lang: 'ru',
    sel: null,
    open: new Set(['r1', 'r1t1', 'r2', 'r3', 'r3t3']),
    chat: 'dialog', // dialog | missing
    tab: 'theme', // theme | round | pack
    media: 'all', // all | unused | missing
    draft: '',
    extraMessages: [],
    dialogOpen: null, // null = по умолчанию, true/false — явно открыт/закрыт
    answerOpen: false,
    agentName: 'Claude Code',
  };

  const t = (key) => (I18N[state.lang] && I18N[state.lang][key]) || I18N.ru[key] || key;

  // ---------------------------------------------------------------- иконки

  const ICONS = {
    chevron: '<path d="m9 18 6-6-6-6"/>',
    plus: '<path d="M12 5v14M5 12h14"/>',
    folder: '<path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/>',
    save: '<path d="M19 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11l5 5v11a2 2 0 0 1-2 2z"/><path d="M17 21v-8H7v8M7 3v5h8"/>',
    shieldCheck: '<path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/><path d="m9 12 2 2 4-4"/>',
    sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/>',
    moon: '<path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z"/>',
    globe:
      '<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3a15 15 0 0 1 0 18a15 15 0 0 1 0-18z"/>',
    send: '<path d="m22 2-7 20-4-9-9-4z"/><path d="M22 2 11 13"/>',
    stop: '<rect x="6" y="6" width="12" height="12" rx="1"/>',
    image:
      '<rect x="3" y="3" width="18" height="18" rx="2"/><circle cx="9" cy="9" r="1.5"/><path d="m21 15-4.5-4.5L7 21"/>',
    sound:
      '<path d="M11 5 6 9H3v6h3l5 4z"/><path d="M15.5 8.5a5 5 0 0 1 0 7M18.5 5.5a9 9 0 0 1 0 13"/>',
    video: '<rect x="2" y="5" width="14" height="14" rx="2"/><path d="m16 10 6-3v10l-6-3z"/>',
    text: '<path d="M4 6h16M4 12h12M4 18h8"/>',
    grip: '<circle cx="9" cy="6" r="1"/><circle cx="15" cy="6" r="1"/><circle cx="9" cy="12" r="1"/><circle cx="15" cy="12" r="1"/><circle cx="9" cy="18" r="1"/><circle cx="15" cy="18" r="1"/>',
    up: '<path d="m18 15-6-6-6 6"/>',
    down: '<path d="m6 9 6 6 6-6"/>',
    trash: '<path d="M3 6h18M8 6V4h8v2M6 6l1 14h10l1-14"/>',
    x: '<path d="M18 6 6 18M6 6l12 12"/>',
    alert:
      '<path d="M12 9v4M12 17h.01"/><path d="M10.3 3.9 2.4 18a2 2 0 0 0 1.7 3h15.8a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z"/>',
    alertCircle: '<circle cx="12" cy="12" r="9"/><path d="M12 8v4M12 16h.01"/>',
    info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v5M12 8h.01"/>',
    sparkle:
      '<path d="M12 3l1.9 5.1L19 10l-5.1 1.9L12 17l-1.9-5.1L5 10l5.1-1.9z"/><path d="M18.5 15.5 19 17l1.5.5L19 18l-.5 1.5L18 18l-1.5-.5L18 17z"/>',
    wrench:
      '<path d="M14.7 6.3a4 4 0 0 0 5.3 5.3l-8.4 8.4a2.8 2.8 0 0 1-4-4z"/><path d="m6.3 6.3 3.4 3.4"/>',
    clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
    undo: '<path d="M3 7v6h6"/><path d="M3.5 13a9 9 0 1 0 2.6-8.5L3 7"/>',
    search: '<circle cx="11" cy="11" r="7"/><path d="m20 20-4-4"/>',
    layers: '<path d="m12 3 9 5-9 5-9-5z"/><path d="m3 13 9 5 9-5"/>',
    check: '<path d="m5 12 5 5 9-9"/>',
    list: '<path d="M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01"/>',
    dots: '<circle cx="5" cy="12" r="1"/><circle cx="12" cy="12" r="1"/><circle cx="19" cy="12" r="1"/>',
    lock: '<rect x="4" y="10" width="16" height="11" rx="2"/><path d="M8 10V7a4 4 0 0 1 8 0v3"/>',
    copy: '<rect x="9" y="9" width="12" height="12" rx="2"/><path d="M5 15H4a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1h10a1 1 0 0 1 1 1v1"/>',
    pack: '<path d="M3 8 12 3l9 5v8l-9 5-9-5z"/><path d="m3 8 9 5 9-5M12 13v8"/>',
    chat: '<path d="M21 12a8 8 0 0 1-8 8H7l-4 3v-6a8 8 0 0 1 8-8h2a8 8 0 0 1 8 3z"/>',
  };

  const icon = (name, size = 14) =>
    '<svg width="' +
    size +
    '" height="' +
    size +
    '" viewBox="0 0 24 24" fill="none" ' +
    'stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" ' +
    'aria-hidden="true">' +
    (ICONS[name] || '') +
    '</svg>';

  // ---------------------------------------------------------------- данные

  // Порядок и состав — docs/format/content-xml.md §4.
  const TYPE_LABEL = {
    normal: 'tNormal',
    stake: 'tStake',
    stakeAll: 'tStakeAll',
    secret: 'tSecret',
    secretPublicPrice: 'tSecretPublicPrice',
    secretNoQuestion: 'tSecretNoQuestion',
    noRisk: 'tNoRisk',
    forAll: 'tForAll',
  };

  const ROUNDS = [
    {
      id: 'r1',
      name: 'Раунд 1',
      type: 'normal',
      comment: 'Разминка: Прага, кухня, города.',
      themes: [
        {
          id: 'r1t1',
          name: 'Прага',
          comment: 'Столица и её окрестности.',
          qs: [
            {
              p: 100,
              text: 'Какой чешский город называют «городом ста шпилей»?',
              a: ['Прага'],
              b: ['Брно', 'Пльзень'],
              media: ['image'],
              agent: true,
            },
            {
              p: 200,
              text: 'На какой реке стоит Прага?',
              a: ['Влтава'],
              b: ['Лаба', 'Морава'],
              media: [],
            },
            {
              p: 300,
              text: 'Как называется главная площадь Праги с астрономическими часами?',
              a: ['Староместская площадь'],
              b: ['Вацлавская площадь', 'Карлова площадь'],
              media: ['image', 'sound'],
              agent: true,
            },
            {
              p: 400,
              text: 'Сколько пролётов у Карлова моста?',
              a: ['16'],
              b: ['12', '24'],
              media: [],
            },
            {
              p: 500,
              text: 'Какой пражский замок считается крупнейшим в мире по площади?',
              a: ['Пражский Град'],
              b: ['Вышеград', 'Конопиште'],
              media: ['image'],
              type: 'secret',
            },
          ],
        },
        {
          id: 'r1t2',
          name: 'Чешская кухня',
          comment: 'Что заказать в пивной.',
          qs: [
            {
              p: 100,
              text: 'Какое блюдо из говядины подают с кнедликами и сливочным соусом?',
              a: ['Свичкова'],
              b: ['Гуляш', 'Утопенцы'],
              media: [],
            },
            {
              p: 200,
              text: 'Из какого теста делают кнедлики?',
              a: ['Из пшеничной муки'],
              b: ['Из картофеля', 'Из кукурузы'],
              media: [],
            },
            {
              p: 300,
              text: 'Как называется жареный сыр, популярный в чешских кафе?',
              a: ['Сыр натопленый', 'Smažený sýr'],
              b: ['Гермелин', 'Оломоуцкие сырки'],
              media: ['image'],
            },
            {
              p: 400,
              text: 'Какое пиво варят в Пльзене по оригинальному рецепту 1842 года?',
              a: ['Pilsner Urquell'],
              b: ['Budvar', 'Kozel'],
              media: [],
            },
            {
              p: 500,
              text: 'Какое чешское блюдо готовят из свиной ноги с хреном и горчицей?',
              a: ['Вепрево колено'],
              b: ['Тлаченка', 'Кладненский булочка'],
              media: [],
              type: 'noRisk',
            },
          ],
        },
        {
          id: 'r1t3',
          name: 'Города Чехии',
          comment: 'Куда поехать из Праги.',
          qs: [
            {
              p: 100,
              text: 'Второй по величине город Чехии?',
              a: ['Брно'],
              b: ['Острава', 'Пльзень'],
              media: [],
            },
            {
              p: 200,
              text: 'Какой город известен пивом и заводом Škoda?',
              a: ['Пльзень'],
              b: ['Либерец', 'Оломоуц'],
              media: [],
            },
            {
              p: 300,
              text: 'Какой город целиком внесён в список ЮНЕСКО и стоит на Влтаве?',
              a: ['Чески-Крумлов'],
              b: ['Табор', 'Писек'],
              media: ['image'],
              agent: true,
            },
            {
              p: 400,
              text: 'Курортный город с горячими источниками на западе Чехии?',
              a: ['Карловы Вары'],
              b: ['Марианске-Лазне', 'Теплице'],
              media: [],
              type: 'stake',
            },
            {
              p: 500,
              text: 'В каком городе находится костница из человеческих костей?',
              a: ['Кутна Гора'],
              b: ['Брно', 'Зноймо'],
              media: [],
              type: 'forAll',
            },
          ],
        },
      ],
    },
    {
      id: 'r2',
      name: 'Раунд 2',
      type: 'normal',
      comment: 'Язык, спорт, музыка.',
      themes: [
        {
          id: 'r2t1',
          name: 'Замки и крепости',
          comment: 'Каменные свидетели истории.',
          qs: [
            {
              p: 100,
              text: 'Самый посещаемый замок Чехии, летняя резиденция Габсбургов?',
              a: ['Конопиште'],
              b: ['Карлштейн', 'Локет'],
              media: [],
            },
            {
              p: 200,
              text: 'Какой замок основал Карл IV для хранения королевских регалий?',
              a: ['Карлштейн'],
              b: ['Кршивоклат', 'Бездез'],
              media: [],
            },
            {
              p: 300,
              text: 'Замок в Южной Чехии с английским парком и белой башней?',
              a: ['Глубока-над-Влтавой'],
              b: ['Червена-Лгота', 'Орлик'],
              media: ['image'],
            },
            {
              p: 400,
              text: 'Крепость над Прагой, где по легенде жила Либуше?',
              a: ['Вышеград'],
              b: ['Пражский Град', 'Троя'],
              media: [],
            },
            {
              p: 500,
              text: 'Какой замок называют «чешским Нойшванштайном»?',
              a: ['Глубока-над-Влтавой'],
              b: ['Леднице', 'Микулов'],
              media: [],
              type: 'secret',
            },
          ],
        },
        {
          id: 'r2t2',
          name: 'Чешский язык',
          comment: 'Слова, которые пригодятся.',
          qs: [
            {
              p: 100,
              text: 'Что по-чешски значит «děkuji»?',
              a: ['Спасибо'],
              b: ['Пожалуйста', 'Здравствуйте'],
              media: ['sound'],
            },
            {
              p: 200,
              text: 'Как по-чешски будет «пиво»?',
              a: ['Pivo'],
              b: ['Víno', 'Voda'],
              media: ['sound'],
            },
            {
              p: 300,
              text: 'Сколько падежей в чешском языке?',
              a: ['Семь'],
              b: ['Шесть', 'Восемь'],
              media: [],
            },
            {
              p: 400,
              text: 'Что значит чешское слово «pozor»?',
              a: ['Внимание'],
              b: ['Позор', 'Осторожно, поезд'],
              media: [],
            },
            {
              p: 500,
              text: 'Как называется чешская буква «ř» в лингвистике?',
              a: ['Подъёмная альвеолярная дрожащая'],
              b: ['Звонкий велярный спирант', 'Глоттальная фрикатива'],
              media: [],
              type: 'secretNoQuestion',
              agent: true,
            },
          ],
        },
        {
          id: 'r2t3',
          name: 'Спорт',
          comment: 'Чешские чемпионы.',
          qs: [
            {
              p: 100,
              text: 'Какой вид спорта прославил Яромира Ягра?',
              a: ['Хоккей'],
              b: ['Футбол', 'Теннис'],
              media: [],
            },
            {
              p: 200,
              text: 'Сколько раз сборная Чехии выигрывала чемпионат мира по хоккею после 1993 года?',
              a: ['Четыре'],
              b: ['Два', 'Шесть'],
              media: [],
            },
            {
              p: 300,
              text: 'Какая чешская теннисистка выиграла Уимблдон в 2011 и 2014 годах?',
              a: ['Петра Квитова'],
              b: ['Луция Шафаржова', 'Барбора Стрыцова'],
              media: [],
            },
            {
              p: 400,
              text: 'Как называется главный футбольный стадион Праги?',
              a: ['Эден Арена'],
              b: ['Дженерали Арена', 'Страгов'],
              media: ['image'],
            },
            {
              p: 500,
              text: 'В каком году Чехия выиграла Олимпиаду в хоккее?',
              a: ['1998'],
              b: ['2002', '2010'],
              media: [],
              type: 'noRisk',
            },
          ],
        },
        {
          id: 'r2t4',
          name: 'Музыка и кино',
          comment: 'От Сметаны до современных сериалов.',
          qs: [
            {
              p: 100,
              text: 'Кто написал цикл «Моя родина»?',
              a: ['Бедржих Сметана'],
              b: ['Антонин Дворжак', 'Леош Яначек'],
              media: ['sound'],
            },
            {
              p: 200,
              text: 'Какой чешский композитор написал «Новый свет»?',
              a: ['Антонин Дворжак'],
              b: ['Богуслав Мартину', 'Йозеф Сук'],
              media: [],
            },
            {
              p: 300,
              text: 'Как называется пражский театр, где впервые поставили «Дон Жуана» Моцарта?',
              a: ['Сословный театр'],
              b: ['Национальный театр', 'Театр на Виноградах'],
              media: [],
            },
            {
              p: 400,
              text: 'Какой чешский фильм получил «Оскар» в 1968 году?',
              a: ['Поезда под пристальным наблюдением'],
              b: ['Коля', 'Маркетта Лазарова'],
              media: ['video'],
            },
            {
              p: 500,
              text: 'Кто сыграл главную роль в фильме «Коля»?',
              a: ['Зденек Сверак'],
              b: ['Иржи Менцель', 'Болек Поливка'],
              media: [],
              type: 'stakeAll',
            },
          ],
        },
      ],
    },
    {
      id: 'r3',
      name: 'Раунд 3',
      type: 'final',
      comment: 'Финал: по одному вопросу в теме, цена 0.',
      themes: [
        {
          id: 'r3t1',
          name: 'Финал: история',
          comment: 'Один вопрос, цена 0.',
          qs: [
            {
              p: 0,
              text: 'Как называется событие 1620 года у Праги, поражение чешских сословий?',
              a: ['Битва на Белой Горе'],
              b: ['Битва при Креси', 'Битва у Липан'],
              media: [],
            },
          ],
        },
        {
          id: 'r3t2',
          name: 'Финал: культура',
          comment: 'Один вопрос, цена 0.',
          qs: [
            {
              p: 0,
              text: 'Какой чешский писатель придумал слово «робот»?',
              a: ['Карел Чапек'],
              b: ['Милан Кундера', 'Богумил Грабал'],
              media: [],
            },
          ],
        },
        {
          id: 'r3t3',
          name: 'Финал: Прага',
          comment: 'Один вопрос, цена 0.',
          qs: [
            {
              p: 0,
              text: 'Какая улица Праги самая узкая?',
              a: ['Улица Винарна Чертовка'],
              b: ['Злата улица', 'Нерудова'],
              media: ['image'],
            },
          ],
        },
      ],
    },
  ];

  const QUESTIONS = {};
  ROUNDS.forEach((round) => {
    round.themes.forEach((theme) => {
      theme.qs.forEach((q, i) => {
        q.id = theme.id + 'q' + (i + 1);
        q.themeId = theme.id;
        q.roundId = round.id;
        q.index = i + 1;
        q.type = q.type || 'normal';
        QUESTIONS[q.id] = q;
      });
    });
  });

  const totalQuestions = () =>
    ROUNDS.reduce((n, r) => n + r.themes.reduce((m, th) => m + th.qs.length, 0), 0);
  const totalThemes = () => ROUNDS.reduce((n, r) => n + r.themes.length, 0);
  const isFinalRound = (roundId) => {
    const r = ROUNDS.find((x) => x.id === roundId);
    return !!r && r.type === 'final';
  };
  const priceText = (q) => (isFinalRound(q.roundId) ? t('finalShort') : String(q.p));

  const findTheme = (id) => {
    for (const r of ROUNDS)
      for (const th of r.themes) if (th.id === id) return { round: r, theme: th };
    return null;
  };
  const findRound = (id) => ROUNDS.find((r) => r.id === id) || null;

  const DEFAULT_SEL = { 1: 'r1t1q3', 2: 'r1t1q5' };
  const currentSel = () => state.sel || DEFAULT_SEL[state.screen] || null;
  const selectedQuestion = () => QUESTIONS[currentSel()] || QUESTIONS['r1t1q3'] || null;

  const MEDIA = [
    {
      name: 'prague.jpg',
      kind: 'image',
      size: '842 КБ',
      used: 'Раунд 1 / Прага / 300',
      usedShort: 'Прага · 300',
    },
    {
      name: 'prague-castle.jpg',
      kind: 'image',
      size: '1,2 МБ',
      used: 'Раунд 1 / Прага / 500',
      usedShort: 'Прага · 500',
    },
    {
      name: 'vltava.mp3',
      kind: 'sound',
      size: '8,4 МБ',
      used: 'Раунд 1 / Прага / 300',
      usedShort: 'Прага · 300',
    },
    {
      name: 'krumlov.jpg',
      kind: 'image',
      size: '968 КБ',
      used: 'Раунд 1 / Города Чехии / 300',
      usedShort: 'Города · 300',
    },
    {
      name: 'hradcany.mp4',
      kind: 'video',
      size: '48,6 МБ',
      used: 'Раунд 2 / Музыка и кино / 400',
      usedShort: 'Музыка и кино · 400',
      warn: true,
    },
    {
      name: 'smetana.mp3',
      kind: 'sound',
      size: '2,1 МБ',
      used: 'Раунд 2 / Музыка и кино / 100',
      usedShort: 'Музыка и кино · 100',
    },
    { name: 'zamek.jpg', kind: 'image', size: '734 КБ', used: '', usedShort: '', unused: true },
    {
      name: 'orloj.jpg',
      kind: 'image',
      size: '—',
      used: 'Раунд 1 / Прага / 300',
      usedShort: 'Прага · 300',
      missing: true,
    },
  ];

  const ISSUES = [
    {
      kind: 'err',
      text: 'Файл orloj.jpg отсутствует в папке пакета',
      where: 'Раунд 1 / Прага / 300',
      sel: 'r1t1q3',
    },
    {
      kind: 'err',
      text: 'Вопрос типа «Секрет» не задаёт тему (params.theme)',
      where: 'Раунд 2 / Замки и крепости / 500',
      sel: 'r2t1q5',
    },
    {
      kind: 'err',
      text: 'Тип «Секрет без вопроса» без параметра цены (numberSet)',
      where: 'Раунд 2 / Чешский язык / 500',
      sel: 'r2t2q5',
    },
    {
      kind: 'warn',
      text: 'Файл zamek.jpg не используется ни в одном вопросе',
      where: 'Медиа пакета',
      sel: 'r2t1q3',
    },
    { kind: 'warn', text: 'Повтор цены 400 в раунде 1', where: 'Раунд 1', sel: 'r1t1q4' },
    {
      kind: 'warn',
      text: 'Видео 48,6 МБ больше лимита SIGame Online (40 МБ)',
      where: 'Раунд 2 / Музыка и кино / 400',
      sel: 'r2t4q4',
    },
    {
      kind: 'warn',
      text: 'Два вопроса без источников',
      where: 'Раунд 2 / Чешский язык',
      sel: 'r2t2q4',
    },
    {
      kind: 'warn',
      text: 'Звук 8,4 МБ — тяжелее 5 МБ, долго грузится',
      where: 'Раунд 1 / Прага / 300',
      sel: 'r1t1q3',
    },
  ];

  const HISTORY = [
    {
      time: '10:14',
      who: 'human',
      text: 'Изменена цена вопроса',
      where: 'Прага · 300',
      sub: '200 → 300',
    },
    {
      time: '10:12',
      who: 'agent',
      text: 'Ход агента «Сделай тему про Прагу на 5 вопросов»',
      where: '',
      sel: 'r1t1q1',
      subKey: 'agentTurnNote',
      items: [
        'question.add → Прага / 100',
        'question.add → Прага / 300',
        'question.update → Прага / 500',
        'media.add → prague.jpg, vltava.mp3',
      ],
    },
    {
      time: '10:09',
      who: 'human',
      text: 'Снята метка «не проверено»',
      where: 'Прага · 100',
      sub: 'проверено автором пакета',
    },
    {
      time: '10:03',
      who: 'cli',
      text: 'Импорт темы из JSON',
      where: 'Города Чехии',
      sub: 'siqraft op add-theme --json',
    },
    {
      time: '09:57',
      who: 'human',
      text: 'Добавлен вопрос',
      where: 'Чешская кухня · 500',
      sub: 'цена 500, тип «без риска»',
    },
    {
      time: '09:52',
      who: 'human',
      text: 'Переименован раунд',
      where: 'Раунд 2',
      sub: '«Города и люди» → «Раунд 2»',
    },
  ];

  const CHAT_MESSAGES = [
    {
      who: 'user',
      text: 'Сделай тему про Прагу на 5 вопросов. Цены 100–500, один вопрос с картинкой и один со звуком.',
    },
    {
      who: 'agent',
      plan: [
        { status: 'done', text: 'Прочитать структуру пакета и стиль соседних тем' },
        { status: 'done', text: 'Составить 5 вопросов с ответами и источниками' },
        { status: 'active', text: 'Добавить медиа: prague.jpg, vltava.mp3' },
        { status: 'todo', text: 'Проверить дубли и сложность' },
      ],
    },
    { who: 'tool', name: 'question.add', arg: 'Раунд 1 / Прага / 100', ok: true },
    { who: 'tool', name: 'question.add', arg: 'Раунд 1 / Прага / 300', ok: true },
    { who: 'tool', name: 'media.add', arg: 'prague.jpg, vltava.mp3', ok: true },
    {
      who: 'agent',
      text: 'Тема «Прага» готова: 5 вопросов, ответы и источники на месте. Вопрос на 300 добавил с картинкой и звуком, на 500 — с меткой «секрет». Метки «не проверено» стоят на двух вопросах.',
    },
  ];

  // Короткая лента для правой панели на главном экране.
  const CHAT_COMPACT = [
    CHAT_MESSAGES[0],
    CHAT_MESSAGES[1],
    CHAT_MESSAGES[3],
    { who: 'agent', text: 'Тема «Прага» готова: 5 вопросов, ответы и источники на месте.' },
  ];

  // ---------------------------------------------------------------- утилиты

  const esc = (s) =>
    String(s).replace(
      /[&<>"']/g,
      (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[ch],
    );

  const nodeLabel = (id) => {
    if (QUESTIONS[id]) {
      const q = QUESTIONS[id];
      const th = findTheme(q.themeId);
      return (th ? th.theme.name + ' · ' : '') + q.p;
    }
    const th = findTheme(id);
    if (th) return th.theme.name;
    const r = findRound(id);
    return r ? r.name : id;
  };

  const typeChip = (type) =>
    type === 'normal'
      ? ''
      : '<span class="chip chip--accent" style="padding:1px 6px;font-size:10px">' +
        esc(t(TYPE_LABEL[type])) +
        '</span>';

  const mediaIcons = (q) => {
    const set = new Set(q.media || []);
    return (
      '<span class="node__badges">' +
      (set.has('image')
        ? '<span class="badge-media" title="' +
          esc(t('image')) +
          '">' +
          icon('image', 12) +
          '</span>'
        : '') +
      (set.has('sound')
        ? '<span class="badge-media" title="' +
          esc(t('sound')) +
          '">' +
          icon('sound', 12) +
          '</span>'
        : '') +
      (set.has('video')
        ? '<span class="badge-media" title="' +
          esc(t('video')) +
          '">' +
          icon('video', 12) +
          '</span>'
        : '') +
      (q.agent
        ? '<span class="badge-agent">' + (state.lang === 'en' ? 'agent' : 'агент') + '</span>'
        : '') +
      '</span>'
    );
  };

  const typeIcon = (q) => {
    if (q.type === 'stake' || q.type === 'stakeAll') return icon('layers', 12);
    if (q.type === 'secret' || q.type === 'secretPublicPrice' || q.type === 'secretNoQuestion')
      return icon('lock', 12);
    if (q.type === 'noRisk') return icon('shieldCheck', 12);
    if (q.type === 'forAll') return icon('globe', 12);
    return '';
  };

  // ---------------------------------------------------------------- шапка макета

  function renderMockbar() {
    const screens = [1, 2, 3, 4, 5, 6, 7, 8, 9];
    const tabs = screens
      .map(
        (n) =>
          '<button class="screentab' +
          (state.screen === n ? ' is-active' : '') +
          '" data-screen="' +
          n +
          '">' +
          '<span class="screentab__n">' +
          String(n).padStart(2, '0') +
          '</span>' +
          esc(t('s' + n)) +
          '</button>',
      )
      .join('');

    document.getElementById('mockbar').innerHTML =
      '<div class="mockbar__brand"><b>Siqraft</b><span>' +
      esc(t('mockLabel')) +
      '</span></div>' +
      '<div class="mockbar__tabs">' +
      tabs +
      '</div>' +
      '<div class="mockbar__tools">' +
      '<button class="toolbtn" data-action="toggle-theme" title="' +
      esc(t('theme')) +
      '">' +
      icon(state.theme === 'dark' ? 'sun' : 'moon', 13) +
      esc(state.theme === 'dark' ? t('themeDark') : t('themeLight')) +
      '</button>' +
      '<div class="seg">' +
      '<button data-action="lang" data-lang="ru" class="' +
      (state.lang === 'ru' ? 'is-active' : '') +
      '">RU</button>' +
      '<button data-action="lang" data-lang="en" class="' +
      (state.lang === 'en' ? 'is-active' : '') +
      '">EN</button>' +
      '</div>' +
      '</div>';
  }

  // ---------------------------------------------------------------- шапка приложения

  function appHeader(opts) {
    opts = opts || {};
    const doc = opts.doc !== false;
    const title = doc
      ? '<div class="apphead__doc">' +
        '<div class="apphead__title">' +
        icon('pack', 15) +
        '<span class="name">Прага и окрестности.siq</span></div>' +
        '<div class="apphead__sub">' +
        '<span class="dirty"><i></i>' +
        esc(t('unsaved')) +
        '</span>' +
        '<span class="hide-narrow">' +
        esc(t('authorPackage')) +
        '</span>' +
        '<span class="hide-narrow">· ' +
        ROUNDS.length +
        ' ' +
        esc(t('roundsShort')) +
        ' · ' +
        totalThemes() +
        ' ' +
        esc(t('themesShort')) +
        ' · ' +
        totalQuestions() +
        ' ' +
        esc(t('questionsShort')) +
        '</span>' +
        '</div></div>'
      : '<div class="apphead__doc"><div class="apphead__title">' +
        icon('pack', 15) +
        '<span class="name">Siqraft</span></div>' +
        '<div class="apphead__sub"><span class="hide-narrow">' +
        esc(t('version')) +
        '</span></div></div>';

    return (
      '<header class="apphead">' +
      title +
      '<div class="apphead__actions">' +
      (doc
        ? '<button class="btn" data-action="open">' +
          icon('folder', 13) +
          esc(t('open')) +
          '</button>' +
          '<button class="btn" data-action="save">' +
          icon('save', 13) +
          esc(t('save')) +
          '</button>' +
          '<button class="btn btn--primary" data-action="validate">' +
          icon('shieldCheck', 13) +
          esc(t('check')) +
          '</button>' +
          '<button class="iconbtn iconbtn--bordered" data-action="toggle-theme" title="' +
          esc(t('theme')) +
          '">' +
          icon(state.theme === 'dark' ? 'sun' : 'moon', 14) +
          '</button>' +
          '<div class="seg" style="height:28px;align-items:center">' +
          '<button data-action="lang" data-lang="ru" class="' +
          (state.lang === 'ru' ? 'is-active' : '') +
          '">RU</button>' +
          '<button data-action="lang" data-lang="en" class="' +
          (state.lang === 'en' ? 'is-active' : '') +
          '">EN</button>' +
          '</div>'
        : '<button class="btn" data-action="toggle-theme">' +
          icon(state.theme === 'dark' ? 'sun' : 'moon', 13) +
          esc(t('theme')) +
          '</button>' +
          '<div class="seg" style="height:28px;align-items:center">' +
          '<button data-action="lang" data-lang="ru" class="' +
          (state.lang === 'ru' ? 'is-active' : '') +
          '">RU</button>' +
          '<button data-action="lang" data-lang="en" class="' +
          (state.lang === 'en' ? 'is-active' : '') +
          '">EN</button>' +
          '</div>') +
      '</div></header>'
    );
  }

  // ---------------------------------------------------------------- дерево

  function renderTree() {
    const rows = [];
    ROUNDS.forEach((round) => {
      const open = state.open.has(round.id);
      const questionsCount = round.themes.reduce((n, th) => n + th.qs.length, 0);
      rows.push(
        '<button class="node node--round' +
          (currentSel() === round.id ? ' is-selected' : '') +
          '" data-node="' +
          round.id +
          '">' +
          '<span class="node__caret' +
          (open ? ' is-open' : '') +
          '" data-toggle="' +
          round.id +
          '">' +
          icon('chevron', 14) +
          '</span>' +
          '<span class="node__text">' +
          esc(round.name) +
          ' · ' +
          questionsCount +
          '</span>' +
          (round.type === 'final'
            ? '<span class="badge-agent" style="background:var(--warn-soft);color:var(--warn)">' +
              (state.lang === 'en' ? 'final' : 'финал') +
              '</span>'
            : '') +
          '</button>',
      );
      if (!open) return;
      round.themes.forEach((theme) => {
        const tOpen = state.open.has(theme.id);
        rows.push(
          '<button class="node node--theme' +
            (currentSel() === theme.id ? ' is-selected' : '') +
            '" data-node="' +
            theme.id +
            '">' +
            '<span class="node__caret' +
            (tOpen ? ' is-open' : '') +
            '" data-toggle="' +
            theme.id +
            '">' +
            icon('chevron', 14) +
            '</span>' +
            '<span class="node__text">' +
            esc(theme.name) +
            '</span>' +
            '<span class="node__badges"><span style="font-size:10.5px;color:var(--muted)">' +
            theme.qs.length +
            '</span></span>' +
            '</button>',
        );
        if (!tOpen) return;
        theme.qs.forEach((q) => {
          rows.push(
            '<button class="node node--question' +
              (currentSel() === q.id ? ' is-selected' : '') +
              '" data-node="' +
              q.id +
              '">' +
              '<span class="node__caret"></span>' +
              '<span class="node__price' +
              (isFinalRound(q.roundId) ? ' node__price--final' : '') +
              '">' +
              esc(priceText(q)) +
              '</span>' +
              '<span class="node__text">' +
              esc(q.text) +
              '</span>' +
              mediaIcons(q) +
              (q.type !== 'normal'
                ? '<span style="color:var(--muted);display:inline-flex">' + typeIcon(q) + '</span>'
                : '') +
              '</button>',
          );
        });
      });
    });

    return (
      '<aside class="pane tree">' +
      '<div class="tree__search"><div class="searchfield">' +
      icon('search', 13) +
      '<input type="text" placeholder="' +
      esc(t('treeSearch')) +
      '" aria-label="' +
      esc(t('treeSearch')) +
      '"></div></div>' +
      '<div class="pane__body tree__list">' +
      rows.join('') +
      '</div>' +
      '<div class="tree__foot">' +
      '<button class="btn btn--sm" data-action="add-round">' +
      icon('plus', 12) +
      esc(t('addRound')) +
      '</button>' +
      '<button class="btn btn--sm" data-action="add-theme">' +
      icon('plus', 12) +
      esc(t('addTheme')) +
      '</button>' +
      '<button class="btn btn--sm" data-action="add-question">' +
      icon('plus', 12) +
      esc(t('addQuestion')) +
      '</button>' +
      '</div></aside>'
    );
  }

  // ---------------------------------------------------------------- элементы вопроса

  function contentElements(q, showAddbar, dense) {
    const parts = [];
    parts.push(
      '<div class="el">' +
        '<span class="el__grip">' +
        icon('grip', 14) +
        '</span>' +
        '<span class="el__kind">' +
        icon('text', 13) +
        '</span>' +
        '<div class="el__body"><span class="el__label">' +
        esc(t('text')) +
        '</span>' +
        '<span class="el__text">' +
        esc(q.text) +
        '</span></div>' +
        '<div class="el__actions">' +
        '<button class="iconbtn" data-action="move-up" title="' +
        esc(t('up')) +
        '">' +
        icon('up', 13) +
        '</button>' +
        '<button class="iconbtn" data-action="move-down" title="' +
        esc(t('down')) +
        '">' +
        icon('down', 13) +
        '</button>' +
        '<button class="iconbtn" data-action="remove-el" title="' +
        esc(t('remove')) +
        '">' +
        icon('trash', 13) +
        '</button>' +
        '</div></div>',
    );
    const FILE_NAMES = { image: 'prague.jpg', sound: 'vltava.mp3', video: 'hradcany.mp4' };

    (q.media || []).forEach((kind) => {
      const label =
        kind === 'image'
          ? t('elementImage')
          : kind === 'sound'
            ? t('elementSound')
            : t('elementVideo');
      const inner =
        kind === 'sound'
          ? '<div class="el__wave">' +
            [
              6, 14, 9, 20, 12, 24, 8, 16, 22, 11, 18, 7, 15, 21, 10, 17, 13, 9, 19, 12, 6, 14, 8,
              16, 11,
            ]
              .map((h) => '<i style="height:' + h + 'px"></i>')
              .join('') +
            '</div>'
          : '<div class="el__thumb" style="width:100%">' +
            icon(kind === 'image' ? 'image' : 'video', 16) +
            esc(label) +
            (kind === 'video' ? '<span style="color:var(--muted)">0:24</span>' : '') +
            '</div>';
      const denseInner =
        '<div class="el__body"><span class="el__label">' +
        esc(t(kind)) +
        '</span><span class="el__text">' +
        esc(FILE_NAMES[kind] || label) +
        (kind === 'video' ? ' · 0:24' : '') +
        '</span></div>' +
        (kind === 'sound'
          ? '<span class="el__thumb el__thumb--sm">' + icon('sound', 13) + ' 0:31</span>'
          : '<span class="el__thumb el__thumb--sm">' +
            icon(kind === 'image' ? 'image' : 'video', 14) +
            '</span>');
      parts.push(
        '<div class="el">' +
          '<span class="el__grip">' +
          icon('grip', 14) +
          '</span>' +
          '<span class="el__kind">' +
          icon(kind, 13) +
          '</span>' +
          (dense
            ? denseInner
            : '<div class="el__body"><span class="el__label">' +
              esc(t(kind)) +
              '</span>' +
              inner +
              '</div>') +
          '<div class="el__actions">' +
          '<button class="iconbtn" data-action="move-up" title="' +
          esc(t('up')) +
          '">' +
          icon('up', 13) +
          '</button>' +
          '<button class="iconbtn" data-action="move-down" title="' +
          esc(t('down')) +
          '">' +
          icon('down', 13) +
          '</button>' +
          '<button class="iconbtn" data-action="remove-el" title="' +
          esc(t('remove')) +
          '">' +
          icon('trash', 13) +
          '</button>' +
          '</div></div>',
      );
    });

    return (
      '<div class="card"><div class="card__head">' +
      esc(t('content')) +
      '<span class="right">' +
      '<button class="btn btn--sm" data-action="add-el">' +
      icon('plus', 12) +
      esc(t('addElement')) +
      '</button>' +
      '</span></div>' +
      '<div class="card__body"><div class="elements">' +
      parts.join('') +
      '</div>' +
      (showAddbar
        ? '<div class="addbar" style="margin-top:8px">' +
          '<button class="btn btn--sm" data-action="add-el">' +
          icon('text', 12) +
          esc(t('text')) +
          '</button>' +
          '<button class="btn btn--sm" data-action="add-el">' +
          icon('image', 12) +
          esc(t('image')) +
          '</button>' +
          '<button class="btn btn--sm" data-action="add-el">' +
          icon('sound', 12) +
          esc(t('sound')) +
          '</button>' +
          '<button class="btn btn--sm" data-action="add-el">' +
          icon('video', 12) +
          esc(t('video')) +
          '</button>' +
          '</div>'
        : '') +
      '</div></div>'
    );
  }

  function answersCard(q) {
    return (
      '<div class="card"><div class="card__head">' +
      esc(t('correct')) +
      '<span class="right"><button class="btn btn--sm" data-action="add-answer">' +
      icon('plus', 12) +
      esc(t('add')) +
      '</button></span></div>' +
      '<div class="card__body"><div class="answers">' +
      q.a
        .map(
          (a) =>
            '<div class="answer answer--ok"><span class="answer__mark">' +
            icon('check', 14) +
            '</span>' +
            '<span class="answer__text">' +
            esc(a) +
            '</span>' +
            '<button class="iconbtn" data-action="remove-answer" title="' +
            esc(t('remove')) +
            '">' +
            icon('x', 13) +
            '</button></div>',
        )
        .join('') +
      '</div></div></div>' +
      '<div class="card"><div class="card__head">' +
      esc(t('wrong')) +
      '<span class="right"><button class="btn btn--sm" data-action="add-answer">' +
      icon('plus', 12) +
      esc(t('add')) +
      '</button></span></div>' +
      '<div class="card__body"><div class="answers">' +
      q.b
        .map(
          (a) =>
            '<div class="answer answer--bad"><span class="answer__mark">' +
            icon('x', 13) +
            '</span>' +
            '<span class="answer__text">' +
            esc(a) +
            '</span>' +
            '<button class="iconbtn" data-action="remove-answer" title="' +
            esc(t('remove')) +
            '">' +
            icon('x', 13) +
            '</button></div>',
        )
        .join('') +
      '</div></div></div>'
    );
  }

  function typeParams(q) {
    const card = (body) =>
      '<div class="card"><div class="card__head">' +
      esc(t('typeParams')) +
      '</div><div class="card__body">' +
      body +
      '</div></div>';

    // Секрет и его варианты: theme, price (numberSet), selectionMode — §4.
    if (q.type === 'secret' || q.type === 'secretPublicPrice' || q.type === 'secretNoQuestion') {
      const themeField =
        q.type === 'secretNoQuestion'
          ? ''
          : '<div class="field"><label>' +
            esc(t('secretTheme')) +
            '</label><input class="input" value="Прага"></div>';
      const modeField =
        '<div class="field"><label>' +
        esc(t('selectionMode')) +
        '</label><select class="select">' +
        [
          ['selAny', 'any'],
          ['selHighest', 'highest'],
          ['selAllPossible', 'allPossible'],
          ['selExceptCurrent', 'exceptCurrent'],
        ]
          .map(([key, value]) => '<option value="' + value + '">' + esc(t(key)) + '</option>')
          .join('') +
        '</select></div>';
      return card(
        (themeField
          ? '<div class="grid-2">' + themeField + modeField + '</div>'
          : '<div style="max-width:340px">' + modeField + '</div>') +
          '<div class="field" style="margin-top:10px"><label>' +
          esc(t('priceSet')) +
          ' · numberSet</label>' +
          '<div class="typepanel">' +
          '<div class="field"><label>' +
          esc(t('priceMin')) +
          '</label><input class="input" value="100"></div>' +
          '<div class="field"><label>' +
          esc(t('priceMax')) +
          '</label><input class="input" value="500"></div>' +
          '<div class="field"><label>' +
          esc(t('priceStep')) +
          '</label><input class="input" value="100"></div>' +
          '</div></div>',
      );
    }

    const text = q.type === 'stake' ? t('paramsStake') : t('paramsNone');
    return '<div class="hint">' + icon('info', 14) + '<span>' + esc(text) + '</span></div>';
  }

  function answerDisplayBlock() {
    const open = !!state.answerOpen;
    const addBtn = (kind, label) =>
      '<button class="btn btn--sm" data-action="add-el">' +
      icon(kind, 12) +
      esc(label) +
      '</button>';
    return (
      '<div class="card"><button class="card__head card__head--toggle" data-action="toggle-answer" aria-expanded="' +
      (open ? 'true' : 'false') +
      '">' +
      '<span class="node__caret' +
      (open ? ' is-open' : '') +
      '">' +
      icon('chevron', 13) +
      '</span>' +
      '<span>' +
      esc(t('answerDisplay')) +
      '</span>' +
      '<span class="chip" style="text-transform:none;letter-spacing:0;font-weight:400">' +
      esc(t('optional')) +
      '</span>' +
      '<span class="right">' +
      icon('text', 12) +
      '</span>' +
      '</button>' +
      (open
        ? '<div class="card__body">' +
          '<div class="hint" style="margin-bottom:8px">' +
          icon('info', 14) +
          '<span>' +
          esc(t('answerDisplayHint')) +
          '</span></div>' +
          '<div class="elements"><div class="el">' +
          '<span class="el__grip">' +
          icon('grip', 14) +
          '</span>' +
          '<span class="el__kind">' +
          icon('text', 13) +
          '</span>' +
          '<div class="el__body"><span class="el__label">' +
          esc(t('text')) +
          '</span><span class="el__text">' +
          esc(t('answerSample')) +
          '</span></div>' +
          '<div class="el__actions">' +
          '<button class="iconbtn" data-action="move-up" title="' +
          esc(t('up')) +
          '">' +
          icon('up', 13) +
          '</button>' +
          '<button class="iconbtn" data-action="move-down" title="' +
          esc(t('down')) +
          '">' +
          icon('down', 13) +
          '</button>' +
          '<button class="iconbtn" data-action="remove-el" title="' +
          esc(t('remove')) +
          '">' +
          icon('trash', 13) +
          '</button>' +
          '</div></div></div>' +
          '<div class="addbar" style="margin-top:8px">' +
          addBtn('text', t('text')) +
          addBtn('image', t('image')) +
          addBtn('sound', t('sound')) +
          addBtn('video', t('video')) +
          '</div></div>'
        : '') +
      '</div>'
    );
  }

  function questionEditor(q, full) {
    const theme = findTheme(q.themeId);
    const breadcrumb =
      (theme ? theme.round.name : '') + ' / ' + (theme ? theme.theme.name : '') + ' / ' + q.p;
    const head =
      '<div class="main__head">' +
      '<div class="main__title">' +
      icon('list', 14) +
      esc(t('s2')) +
      '<span class="dim">' +
      esc(breadcrumb) +
      '</span>' +
      (q.agent
        ? '<span class="badge-agent">' + (state.lang === 'en' ? 'agent' : 'агент') + '</span>'
        : '') +
      '</div>' +
      '<div class="main__head-actions">' +
      (q.agent
        ? '<button class="btn btn--sm" data-action="mark-checked">' +
          icon('check', 12) +
          esc(t('markChecked')) +
          '</button>'
        : '') +
      '<button class="btn btn--sm" data-action="duplicate">' +
      icon('copy', 12) +
      esc(t('duplicate')) +
      '</button>' +
      '<button class="btn btn--sm btn--danger" data-action="remove-node">' +
      icon('trash', 12) +
      esc(t('remove')) +
      '</button>' +
      '</div></div>';

    const meta =
      '<div class="card"><div class="metabar">' +
      '<div class="metabar__field"><label>' +
      esc(t('price')) +
      '</label><input class="input" style="width:80px" value="' +
      q.p +
      '"></div>' +
      '<div class="metabar__field"><label>' +
      esc(t('type')) +
      '</label><select class="select" style="width:236px">' +
      Object.keys(TYPE_LABEL)
        .map(
          (k) =>
            '<option' +
            (k === q.type ? ' selected' : '') +
            '>' +
            esc(t(TYPE_LABEL[k])) +
            '</option>',
        )
        .join('') +
      '</select></div>' +
      '<div class="metabar__field metabar__field--edited" style="margin-left:auto"><label>' +
      esc(t('edited')) +
      '</label><input class="input" style="width:158px" readonly value="08.12.2026, 10:12"></div>' +
      '</div></div>';

    const tail =
      '<div class="card"><div class="card__head">' +
      esc(t('comment')) +
      ' · ' +
      esc(t('sources')) +
      ' · ' +
      esc(t('authors')) +
      '</div><div class="card__body"><div class="grid-3">' +
      '<div class="field"><label>' +
      esc(t('comment')) +
      '</label><textarea class="textarea" rows="2">' +
      esc(
        q.type === 'stake'
          ? 'Игроки назначают ставку до показа текста.'
          : 'Ведущий зачитывает пояснение после ответа.',
      ) +
      '</textarea></div>' +
      '<div class="field"><label>' +
      esc(t('sources')) +
      '</label><input class="input" value="Википедия · статья «' +
      esc(q.a[0]) +
      '»"></div>' +
      '<div class="field"><label>' +
      esc(t('authors')) +
      '</label><input class="input" value="' +
      esc(t('authorPackage')) +
      '"></div>' +
      '</div></div></div>';

    const body =
      '<div class="main__body' +
      (full ? ' main__body--tight' : '') +
      '">' +
      meta +
      (full ? typeParams(q) : '') +
      contentElements(q, !full, full) +
      '<div class="grid-2">' +
      answersCard(q) +
      '</div>' +
      answerDisplayBlock() +
      (full ? tail : '') +
      (q.agent && !full
        ? '<div class="hint">' +
          icon('sparkle', 14) +
          '<span>' +
          esc(t('agentChanged')) +
          ' · ' +
          esc(t('editedAt')) +
          ' · ' +
          esc(t('authorAgent')) +
          '</span></div>'
        : '') +
      '</div>';

    return (
      '<section class="pane main">' + head + '<div class="pane__body">' + body + '</div></section>'
    );
  }

  // ---------------------------------------------------------------- экран 3: тема / раунд / пакет

  function tabsRow() {
    const tab = (key, label) =>
      '<button class="btn' +
      (state.tab === key ? ' btn--primary' : '') +
      '" data-action="tab" data-tab="' +
      key +
      '">' +
      esc(label) +
      '</button>';
    return (
      '<div class="main__head">' +
      '<div class="main__title">' +
      icon('layers', 14) +
      '<span class="dim">' +
      esc(t('s3')) +
      '</span></div>' +
      '<div class="main__head-actions">' +
      tab('theme', t('addTheme')) +
      tab('round', t('addRound')) +
      tab('pack', t('packProps')) +
      '</div></div>'
    );
  }

  function themeEditor() {
    const th = findTheme(currentSel()) || findTheme('r1t1');
    return (
      '<div class="main__body">' +
      '<div class="card"><div class="card__body" style="display:flex;flex-direction:column;gap:10px">' +
      '<div class="grid-2">' +
      '<div class="field"><label>' +
      esc(t('name')) +
      '</label><input class="input" value="' +
      esc(th.theme.name) +
      '"></div>' +
      '<div class="field"><label>' +
      esc(t('round')) +
      '</label><select class="select">' +
      ROUNDS.map(
        (r) =>
          '<option' + (r.id === th.round.id ? ' selected' : '') + '>' + esc(r.name) + '</option>',
      ).join('') +
      '</select></div>' +
      '</div>' +
      '<div class="field"><label>' +
      esc(t('themeComment')) +
      '</label><textarea class="textarea" rows="2">' +
      esc(th.theme.comment) +
      '</textarea></div>' +
      '</div></div>' +
      '<div class="card"><div class="card__head">' +
      esc(t('s2')) +
      ' · ' +
      th.theme.qs.length +
      '<span class="right"><button class="btn btn--sm" data-action="add-question">' +
      icon('plus', 12) +
      esc(t('addQuestion')) +
      '</button></span></div>' +
      '<div class="card__body"><div class="answers">' +
      th.theme.qs
        .map(
          (q) =>
            '<div class="answer"><span class="answer__mark" style="color:var(--muted)">' +
            esc(priceText(q)) +
            '</span>' +
            '<span class="answer__text">' +
            esc(q.text) +
            '</span>' +
            typeChip(q.type) +
            mediaIcons(q) +
            '</div>',
        )
        .join('') +
      '</div></div></div>' +
      '</div>'
    );
  }

  function roundEditor() {
    const r = findRound(currentSel()) || ROUNDS[0];
    return (
      '<div class="main__body">' +
      '<div class="card"><div class="card__body" style="display:flex;flex-direction:column;gap:10px">' +
      '<div class="grid-2">' +
      '<div class="field"><label>' +
      esc(t('name')) +
      '</label><input class="input" value="' +
      esc(r.name) +
      '"></div>' +
      '<div class="field"><label>' +
      esc(t('roundType')) +
      '</label><select class="select"><option' +
      (r.type === 'normal' ? ' selected' : '') +
      '>' +
      esc(t('roundNormal')) +
      '</option><option' +
      (r.type === 'final' ? ' selected' : '') +
      '>' +
      esc(t('roundFinal')) +
      '</option></select></div>' +
      '</div>' +
      '<div class="field"><label>' +
      esc(t('comment')) +
      '</label><textarea class="textarea" rows="2">' +
      esc(r.comment) +
      '</textarea></div>' +
      '</div></div>' +
      '<div class="card"><div class="card__head">' +
      (state.lang === 'en' ? 'Themes' : 'Темы') +
      ' · ' +
      r.themes.length +
      '</div>' +
      '<div class="card__body"><div class="answers">' +
      r.themes
        .map(
          (th) =>
            '<div class="answer"><span class="answer__mark" style="color:var(--muted)">' +
            icon('layers', 13) +
            '</span>' +
            '<span class="answer__text">' +
            esc(th.name) +
            '</span><span class="chip">' +
            th.qs.length +
            ' ' +
            (state.lang === 'en' ? 'q' : 'вопр.') +
            '</span></div>',
        )
        .join('') +
      '</div></div></div></div>'
    );
  }

  function packEditor() {
    return (
      '<div class="main__body">' +
      '<div class="card"><div class="card__head">' +
      esc(t('packProps')) +
      '</div>' +
      '<div class="card__body" style="display:flex;flex-direction:column;gap:10px">' +
      '<div class="field"><label>' +
      esc(t('name')) +
      '</label><input class="input" value="Прага и окрестности"></div>' +
      '<div class="grid-2">' +
      '<div class="field"><label>' +
      esc(t('authors')) +
      '</label><input class="input" value="' +
      esc(t('authorPackage')) +
      '"></div>' +
      '<div class="field"><label>' +
      esc(t('difficulty')) +
      '</label><select class="select"><option>Лёгкая</option><option selected>Средняя</option><option>Сложная</option></select></div>' +
      '</div>' +
      '<div class="grid-2">' +
      '<div class="field"><label>' +
      esc(t('language')) +
      '</label><select class="select"><option selected>Русский</option><option>English</option></select></div>' +
      '<div class="field"><label>' +
      esc(t('publisher')) +
      '</label><input class="input" value="Siqraft Demo"></div>' +
      '</div>' +
      '<div class="field"><label>' +
      esc(t('tags')) +
      '</label><div class="chips">' +
      ['Чехия', 'путешествия', 'история']
        .map(
          (tag) =>
            '<span class="chip">' +
            esc(tag) +
            '<button data-action="remove-tag">' +
            icon('x', 10) +
            '</button></span>',
        )
        .join('') +
      '<button class="chip chip--accent" data-action="add-tag">' +
      icon('plus', 10) +
      esc(t('add')) +
      '</button>' +
      '</div></div>' +
      '<div class="grid-2">' +
      '<div class="field"><label>' +
      esc(t('logo')) +
      '</label><div class="answer" style="height:38px"><span class="answer__mark">' +
      icon('image', 13) +
      '</span><span class="answer__text">logo.png · 96×96</span><button class="iconbtn" data-action="remove-el">' +
      icon('x', 12) +
      '</button></div></div>' +
      '<div class="field"><label>' +
      esc(t('comment')) +
      '</label><input class="input" value="Пакет для вечерней игры, 3 раунда."></div>' +
      '</div></div></div>' +
      '<div class="hint">' +
      icon('info', 14) +
      '<span>' +
      (state.lang === 'en'
        ? 'Metadata is written to the .siq package header. Sources and authors are stored per question.'
        : 'Метаданные пишутся в шапку пакета .siq. Источники и авторы хранятся у каждого вопроса.') +
      '</span></div></div>'
    );
  }

  function structureScreen() {
    const body =
      state.tab === 'round' ? roundEditor() : state.tab === 'pack' ? packEditor() : themeEditor();
    return (
      renderTree() +
      '<section class="pane main">' +
      tabsRow() +
      '<div class="pane__body">' +
      body +
      '</div></section>'
    );
  }

  // ---------------------------------------------------------------- медиа

  function mediaScreen() {
    const files = MEDIA.filter((f) =>
      state.media === 'unused' ? f.unused : state.media === 'missing' ? f.missing : true,
    );
    const filterBtn = (key, label, count) =>
      '<button class="btn btn--sm' +
      (state.media === key ? ' btn--primary' : '') +
      '" data-action="media-filter" data-filter="' +
      key +
      '">' +
      esc(label) +
      ' <span style="opacity:.65">' +
      count +
      '</span></button>';

    const tiles = files.map((f) => {
      const tag = f.missing
        ? '<span class="media__tag media__tag--danger">' + esc(t('missingFile')) + '</span>'
        : f.unused
          ? '<span class="media__tag media__tag--warn">' + esc(t('notUsed')) + '</span>'
          : '<span class="media__tag">' + esc(f.kind) + '</span>';
      return (
        '<div class="media' +
        (f.missing ? ' media--missing' : '') +
        '">' +
        '<div class="media__preview">' +
        tag +
        icon(f.kind, 26) +
        '</div>' +
        '<div class="media__meta">' +
        '<span class="media__name">' +
        esc(f.name) +
        '</span>' +
        '<span class="media__use">' +
        esc(f.size) +
        ' · ' +
        esc(f.missing ? t('missingFile') : f.unused ? t('notUsed') : f.usedShort) +
        '</span>' +
        '</div></div>'
      );
    });

    return (
      renderTree() +
      '<section class="pane main">' +
      '<div class="main__head"><div class="main__title">' +
      icon('image', 15) +
      esc(t('mediaTitle')) +
      '<span class="dim">' +
      esc(t('mediaCount')) +
      '</span></div>' +
      '<div class="main__head-actions">' +
      '<button class="btn btn--sm" data-action="open-folder">' +
      icon('folder', 12) +
      esc(t('openFolder')) +
      '</button>' +
      '<button class="btn btn--sm btn--primary" data-action="add-file">' +
      icon('plus', 12) +
      esc(t('addFile')) +
      '</button>' +
      '</div></div>' +
      '<div class="pane__body"><div class="main__body">' +
      '<div class="addbar">' +
      filterBtn('all', t('mediaAll'), MEDIA.length) +
      filterBtn('unused', t('mediaUnused'), MEDIA.filter((f) => f.unused).length) +
      filterBtn('missing', t('mediaMissing'), MEDIA.filter((f) => f.missing).length) +
      '</div>' +
      '<div class="media-grid">' +
      tiles.join('') +
      '</div>' +
      '<div class="hint">' +
      icon('alert', 14) +
      '<span>' +
      (state.lang === 'en'
        ? '1 file is missing and 1 is not used. SIGame will not play a package with a missing file.'
        : 'Один файл отсутствует, один не используется. Пакет с отсутствующим файлом SIGame не сыграет.') +
      '</span></div>' +
      '</div></div></section>'
    );
  }

  // ---------------------------------------------------------------- проверка

  function validationScreen() {
    const errs = ISSUES.filter((i) => i.kind === 'err');
    const warns = ISSUES.filter((i) => i.kind === 'warn');
    const row = (i) =>
      '<button class="issue issue--' +
      i.kind +
      '" data-node="' +
      i.sel +
      '" data-action="goto-node">' +
      '<span class="issue__icon">' +
      icon(i.kind === 'err' ? 'alertCircle' : 'alert', 15) +
      '</span>' +
      '<span class="issue__body"><span class="issue__text">' +
      esc(i.text) +
      '</span>' +
      '<span class="issue__where">' +
      esc(i.where) +
      '</span></span>' +
      '<span class="issue__go">' +
      esc(t('gotoNode')) +
      ' →</span></button>';

    return (
      renderTree() +
      '<section class="pane main">' +
      '<div class="main__head"><div class="main__title">' +
      icon('shieldCheck', 15) +
      esc(t('validTitle')) +
      '<span class="dim">' +
      esc(t('checkedWhen')) +
      '</span></div>' +
      '<div class="main__head-actions">' +
      '<button class="btn btn--sm" data-action="validate">' +
      icon('undo', 12) +
      esc(t('runCheck')) +
      '</button>' +
      '<button class="btn btn--sm btn--danger" data-action="save-with-errors">' +
      esc(t('saveAnyway')) +
      '</button>' +
      '</div></div>' +
      '<div class="pane__body"><div class="main__body">' +
      '<div class="check-summary">' +
      '<div class="stat stat--err"><b>' +
      errs.length +
      '</b><span>' +
      esc(t('errors')) +
      '</span></div>' +
      '<div class="stat stat--warn"><b>' +
      warns.length +
      '</b><span>' +
      esc(t('warnings')) +
      '</span></div>' +
      '<div class="stat"><b>' +
      totalQuestions() +
      '</b><span>' +
      esc(t('questionsShort')) +
      '</span></div>' +
      '<div class="stat"><b>' +
      totalThemes() +
      '</b><span>' +
      esc(t('themesShort')) +
      '</span></div>' +
      '</div>' +
      '<div class="card"><div class="card__head">' +
      esc(t('errors')) +
      ' · ' +
      errs.length +
      '</div>' +
      '<div class="card__body">' +
      errs.map(row).join('') +
      '</div></div>' +
      '<div class="card"><div class="card__head">' +
      esc(t('warnings')) +
      ' · ' +
      warns.length +
      '</div>' +
      '<div class="card__body">' +
      warns.map(row).join('') +
      '</div></div>' +
      '<div class="hint">' +
      icon('info', 14) +
      '<span>' +
      (state.lang === 'en'
        ? 'Errors block a normal save. Warnings do not, but they are worth fixing.'
        : 'Ошибки блокируют обычное сохранение. Предупреждения — нет, но их стоит разобрать.') +
      '</span></div>' +
      '</div></div></section>'
    );
  }

  // ---------------------------------------------------------------- история

  function historyScreen() {
    const rows = HISTORY.map((h) => {
      if (h.items) {
        return (
          '<div class="hrow hrow--group">' +
          '<span class="hrow__time">' +
          esc(h.time) +
          '</span>' +
          '<span class="hrow__body"><span style="display:flex;gap:6px;align-items:center">' +
          '<span class="who who--agent">' +
          esc(t('authorAgent')) +
          '</span>' +
          '<span style="font-weight:600">' +
          esc(h.text) +
          '</span><span class="hrow__sub">' +
          esc(t(h.subKey)) +
          '</span></span>' +
          '<ul class="group-list">' +
          h.items
            .map((it) => '<li><span class="dot">·</span><span>' + esc(it) + '</span></li>')
            .join('') +
          '</ul></span>' +
          '<button class="btn btn--sm" data-action="rollback">' +
          icon('undo', 12) +
          esc(t('rollbackTurn')) +
          '</button>' +
          '</div>'
        );
      }
      const whoClass =
        h.who === 'human' ? 'who--human' : h.who === 'cli' ? 'who--cli' : 'who--agent';
      const whoLabel =
        h.who === 'human' ? t('authorHuman') : h.who === 'cli' ? t('authorCli') : t('authorAgent');
      return (
        '<div class="hrow">' +
        '<span class="hrow__time">' +
        esc(h.time) +
        '</span>' +
        '<span class="who ' +
        whoClass +
        '">' +
        esc(whoLabel) +
        '</span>' +
        '<span class="hrow__body"><span>' +
        esc(h.text) +
        '</span><span class="hrow__sub">' +
        esc(h.where) +
        (h.sub ? ' · ' + esc(h.sub) : '') +
        '</span></span>' +
        '<button class="btn btn--sm" data-action="undo">' +
        icon('undo', 12) +
        esc(t('undoAction')) +
        '</button>' +
        '</div>'
      );
    });

    return (
      renderTree() +
      '<section class="pane main">' +
      '<div class="main__head"><div class="main__title">' +
      icon('clock', 15) +
      esc(t('historyTitle')) +
      '<span class="dim">08.12.2026</span></div>' +
      '<div class="main__head-actions">' +
      '<div class="seg"><button class="is-active">' +
      esc(t('filterAll')) +
      '</button><button>' +
      esc(t('authorAgent')) +
      '</button><button>' +
      esc(t('authorCli')) +
      '</button></div>' +
      '</div></div>' +
      '<div class="pane__body"><div class="main__body">' +
      '<div class="history">' +
      rows.join('') +
      '</div>' +
      '<div class="hint">' +
      icon('info', 14) +
      '<span>' +
      (state.lang === 'en'
        ? 'An agent turn is rolled back as a whole: all 4 changes go away together.'
        : 'Ход агента откатывается целиком: все 4 изменения уходят вместе.') +
      '</span></div></div></div></section>'
    );
  }

  // ---------------------------------------------------------------- чат

  function planBlock(items) {
    const statIcon = (s) =>
      s === 'done' ? icon('check', 12) : s === 'active' ? icon('clock', 12) : icon('dots', 12);
    return (
      '<div class="plan"><div class="plan__head">' +
      icon('list', 12) +
      esc(t('plan')) +
      '</div>' +
      '<ol class="plan__list">' +
      items
        .map(
          (it) =>
            '<li class="plan__item is-' +
            it.status +
            '"><span class="st">' +
            statIcon(it.status) +
            '</span><span>' +
            esc(it.text) +
            '</span></li>',
        )
        .join('') +
      '</ol></div>'
    );
  }

  function messageBlock(m) {
    if (m.who === 'tool') {
      return (
        '<div class="tool"><span class="tool__icon">' +
        icon('wrench', 12) +
        '</span>' +
        '<span class="tool__name">' +
        esc(m.name) +
        '</span><span class="tool__arg">→ ' +
        esc(m.arg) +
        '</span>' +
        '<span class="tool__ok">' +
        icon('check', 12) +
        '</span></div>'
      );
    }
    if (m.plan) {
      return (
        '<div class="msg"><div class="msg__who">' +
        icon('sparkle', 12) +
        esc(state.agentName) +
        '<span class="turnmark">' +
        esc(t('turn')) +
        ' #12</span></div>' +
        planBlock(m.plan) +
        '</div>'
      );
    }
    return (
      '<div class="msg' +
      (m.who === 'user' ? ' msg--user' : '') +
      '">' +
      '<div class="msg__who">' +
      (m.who === 'agent' ? icon('sparkle', 12) + esc(state.agentName) : esc(t('you'))) +
      '</div>' +
      '<div class="msg__bubble"><p>' +
      esc(m.text) +
      '</p></div></div>'
    );
  }

  function agentBadge() {
    return icon('sparkle', 15);
  }

  function chatPanel(opts) {
    opts = opts || {};
    const wide = !!opts.wide;
    const collapsed = !wide && !opts.open;

    if (collapsed) {
      return (
        '<aside class="pane chat is-collapsed"><div class="chat__rail">' +
        '<button class="iconbtn" data-action="toggle-chat" title="' +
        esc(t('expand')) +
        '">' +
        icon('chat', 15) +
        '</button>' +
        '<span class="rail-label">' +
        esc(t('chatTitle')) +
        '</span>' +
        '</div></aside>'
      );
    }

    const head =
      '<div class="chat__head"><div class="grow">' +
      '<div class="chat__agent">' +
      agentBadge() +
      '<select class="select" style="height:26px;border:0;background:transparent;font-weight:600;padding-left:2px" data-action="agent">' +
      [
        'Claude Code',
        'OpenCode',
        'Gemini CLI',
        state.lang === 'en' ? 'Custom agent…' : 'Свой агент…',
      ]
        .map(
          (a) =>
            '<option' + (a === state.agentName ? ' selected' : '') + '>' + esc(a) + '</option>',
        )
        .join('') +
      '</select></div></div>' +
      (wide
        ? '<button class="btn btn--sm btn--danger" data-action="stop">' +
          icon('stop', 11) +
          esc(t('stop')) +
          '</button>'
        : '<button class="iconbtn" data-action="toggle-chat" title="' +
          esc(t('collapse')) +
          '">' +
          icon('x', 15) +
          '</button>') +
      '</div>';

    const messages = opts.messages || CHAT_MESSAGES;
    const body =
      '<div class="chat__messages">' +
      messages.map(messageBlock).join('') +
      state.extraMessages.map(messageBlock).join('') +
      '</div>';

    const tasks = wide
      ? [t('qtTheme'), t('qtFacts'), t('qtDupes'), t('qtDifficulty'), t('qtImport')]
      : [t('qtTheme'), t('qtFacts'), t('qtDupes')];

    const foot =
      '<div class="chat__foot">' +
      '<div class="chips" style="margin-bottom:6px">' +
      tasks
        .map(
          (task) =>
            '<button class="chip" data-action="quick-task" data-task="' +
            esc(task) +
            '">' +
            esc(task) +
            '</button>',
        )
        .join('') +
      '</div>' +
      '<div class="composer">' +
      '<div class="composer__row">' +
      '<textarea data-role="draft" placeholder="' +
      esc(t('composerPlaceholder')) +
      '">' +
      esc(state.draft) +
      '</textarea>' +
      '<button class="sendbtn" data-action="send" title="' +
      esc(t('send')) +
      '">' +
      icon('send', 14) +
      '</button>' +
      '</div>' +
      '<div class="composer__tools">' +
      '<span class="chip chip--accent">' +
      icon('list', 10) +
      '@' +
      esc(nodeLabel(state.sel || DEFAULT_SEL[1])) +
      '</span>' +
      '<span style="margin-left:auto;font-size:10.5px;color:var(--muted)">' +
      esc(t('mention')) +
      ' · @</span>' +
      '</div></div></div>';

    return (
      '<aside class="pane chat' +
      (wide ? ' chat--wide' : '') +
      '">' +
      head +
      body +
      foot +
      '</aside>'
    );
  }

  function chatMissing() {
    return (
      '<div class="chat__messages" style="align-items:center;justify-content:center;text-align:center">' +
      '<div style="max-width:300px;display:flex;flex-direction:column;gap:8px;align-items:center">' +
      '<div class="empty__logo" style="width:38px;height:38px;border-radius:9px">' +
      icon('sparkle', 18) +
      '</div>' +
      '<div style="font-weight:650">' +
      esc(t('agentNotInstalled')) +
      '</div>' +
      '<div style="font-size:12px;color:var(--text-dim)">' +
      esc(t('agentNotInstalledHint')) +
      '</div>' +
      '<button class="btn btn--sm" data-action="agent-settings">' +
      esc(t('agentSettings')) +
      '</button>' +
      '</div></div>'
    );
  }

  function chatScreen() {
    const head =
      '<div class="main__head"><div class="main__title">' +
      icon('chat', 15) +
      esc(t('chatTitle')) +
      '<span class="dim">' +
      esc(t('authorAgent')) +
      ' · ' +
      (state.lang === 'en' ? 'session' : 'сессия') +
      ' 12</span></div>' +
      '<div class="main__head-actions">' +
      '<div class="seg"><button class="' +
      (state.chat === 'dialog' ? 'is-active' : '') +
      '" data-action="chat-mode" data-mode="dialog">' +
      (state.lang === 'en' ? 'Conversation' : 'Диалог') +
      '</button>' +
      '<button class="' +
      (state.chat === 'missing' ? 'is-active' : '') +
      '" data-action="chat-mode" data-mode="missing">' +
      (state.lang === 'en' ? 'No agent' : 'Агент не установлен') +
      '</button></div>' +
      '</div></div>';

    if (state.chat === 'missing') {
      return (
        renderTree() +
        '<section class="pane main">' +
        head +
        '<div class="pane__body"><div class="chat__messages" style="height:100%">' +
        chatMissing() +
        '</div></div></section>'
      );
    }

    const agentHead =
      '<div class="chat__head"><div class="grow"><div class="chat__agent">' +
      agentBadge() +
      '<select class="select" style="height:26px;border:0;background:transparent;font-weight:600;padding-left:2px" data-action="agent">' +
      [
        'Claude Code',
        'OpenCode',
        'Gemini CLI',
        state.lang === 'en' ? 'Custom agent…' : 'Свой агент…',
      ]
        .map(
          (a) =>
            '<option' + (a === state.agentName ? ' selected' : '') + '>' + esc(a) + '</option>',
        )
        .join('') +
      '</select>' +
      '<span class="chip" style="margin-left:4px"><span style="width:6px;height:6px;border-radius:50%;background:var(--ok);display:inline-block"></span>' +
      (state.lang === 'en' ? 'connected' : 'подключён') +
      '</span></div></div>' +
      '<button class="btn btn--sm btn--danger" data-action="stop">' +
      icon('stop', 11) +
      esc(t('stop')) +
      '</button>' +
      '</div>';

    const messages =
      '<div class="chat__messages">' +
      CHAT_MESSAGES.map(messageBlock).join('') +
      state.extraMessages.map(messageBlock).join('') +
      '</div>';

    const composer =
      '<div class="chat__foot">' +
      '<div class="chips" style="margin-bottom:6px">' +
      [t('qtTheme'), t('qtFacts'), t('qtDupes'), t('qtDifficulty'), t('qtImport')]
        .map(
          (task) =>
            '<button class="chip" data-action="quick-task" data-task="' +
            esc(task) +
            '">' +
            esc(task) +
            '</button>',
        )
        .join('') +
      '</div>' +
      '<div class="composer">' +
      '<div class="composer__row">' +
      '<textarea data-role="draft" placeholder="' +
      esc(t('composerPlaceholder')) +
      '">' +
      esc(state.draft) +
      '</textarea>' +
      '<button class="sendbtn" data-action="send" title="' +
      esc(t('send')) +
      '">' +
      icon('send', 14) +
      '</button>' +
      '</div>' +
      '<div class="composer__tools">' +
      '<span class="chip chip--accent">' +
      icon('list', 10) +
      '@' +
      esc(nodeLabel(state.sel || DEFAULT_SEL[1])) +
      '</span>' +
      '<span style="margin-left:auto;font-size:10.5px;color:var(--muted)">' +
      esc(t('mention')) +
      ' · @</span>' +
      '</div></div></div>';

    return (
      '<aside class="pane tree" style="width:238px">' +
      '<div class="tree__search"><div class="searchfield">' +
      icon('search', 13) +
      '<input type="text" placeholder="' +
      esc(t('treeSearch')) +
      '"></div></div>' +
      '<div class="pane__body tree__list">' +
      ROUNDS.map(
        (r) =>
          '<button class="node node--round" data-node="' +
          r.id +
          '"><span class="node__caret"></span><span class="node__text">' +
          esc(r.name) +
          '</span></button>',
      ).join('') +
      '</div></aside>' +
      '<section class="pane main">' +
      head +
      '<div class="appbody" style="flex:1;min-height:0"><aside class="pane chat chat--wide">' +
      agentHead +
      messages +
      composer +
      '</aside></div>' +
      '</section>'
    );
  }

  // ---------------------------------------------------------------- модальный диалог

  function permissionDialog() {
    return (
      '<div class="overlay" data-action="overlay">' +
      '<div class="dialog" role="dialog" aria-modal="true" aria-labelledby="perm-title">' +
      '<div class="dialog__head"><span class="shield">' +
      icon('lock', 15) +
      '</span>' +
      '<div><div class="dialog__title" id="perm-title">' +
      esc(t('permTitle')) +
      '</div>' +
      '<div style="font-size:11.5px;color:var(--muted)">' +
      esc(t('authorAgent')) +
      ' · ' +
      esc(t('turn')) +
      ' #12</div></div>' +
      '<button class="iconbtn" style="margin-left:auto" data-action="close-dialog">' +
      icon('x', 15) +
      '</button></div>' +
      '<div class="dialog__body">' +
      '<div class="perm">' +
      '<div class="perm__line"><span class="k">' +
      esc(t('permTool')) +
      '</span><span class="v"><code>question.add</code></span></div>' +
      '<div class="perm__line"><span class="k">' +
      esc(t('permArgs')) +
      '</span><span class="v"><code>{ "round": 1, "theme": "Прага", "price": 300 }</code></span></div>' +
      '<div class="perm__line"><span class="k">' +
      esc(t('permWhat')) +
      '</span><span class="v">' +
      (state.lang === 'en'
        ? 'Add a question to the open package'
        : 'Добавить вопрос в открытый пакет') +
      '</span></div>' +
      '</div>' +
      '<div class="hint">' +
      icon('info', 14) +
      '<span>' +
      esc(t('permWhyText')) +
      '</span></div>' +
      '</div>' +
      '<div class="dialog__foot">' +
      '<button class="btn btn--primary" data-action="allow-once">' +
      esc(t('allowOnce')) +
      '</button>' +
      '<button class="btn" data-action="allow-always">' +
      esc(t('allowAlways')) +
      '</button>' +
      '<span class="grow"></span>' +
      '<button class="btn btn--danger" data-action="deny">' +
      esc(t('deny')) +
      '</button>' +
      '</div>' +
      '<div style="padding:0 12px 10px;font-size:11px;color:var(--muted)">' +
      esc(t('permFootNote')) +
      '</div>' +
      '</div></div>'
    );
  }

  // ---------------------------------------------------------------- пустое состояние

  function emptyScreen() {
    return (
      appHeader({ doc: false }) +
      '<div class="empty"><div class="empty__box">' +
      '<div class="empty__top">' +
      '<div class="empty__logo">' +
      icon('pack', 24) +
      '</div>' +
      '<div><h1>' +
      esc(t('emptyTitle')) +
      '</h1>' +
      '<p class="lead">' +
      esc(t('emptyLead')) +
      '</p></div></div>' +
      '<div class="empty__actions">' +
      '<button class="btn btn--primary" data-action="new-pack">' +
      icon('plus', 13) +
      esc(t('newPack')) +
      '</button>' +
      '<button class="btn" data-action="open">' +
      icon('folder', 13) +
      esc(t('openFile')) +
      '</button>' +
      '<button class="btn btn--ghost" data-action="open-recent">' +
      icon('clock', 13) +
      esc(t('recent')) +
      '</button>' +
      '</div>' +
      '<div class="recent"><div class="recent__head">' +
      esc(t('recent')) +
      '</div>' +
      '<button class="recent__row" data-action="open-recent"><span style="color:var(--muted)">' +
      icon('pack', 16) +
      '</span>' +
      '<span style="min-width:0"><span class="recent__name" style="display:block">Прага и окрестности.siq</span>' +
      '<span class="recent__path" style="display:block">~/siqraft/packs/prague.siq</span></span>' +
      '<span class="recent__when">' +
      esc(t('yesterday')) +
      '</span></button>' +
      '<button class="recent__row" data-action="open-recent"><span style="color:var(--muted)">' +
      icon('pack', 16) +
      '</span>' +
      '<span style="min-width:0"><span class="recent__name" style="display:block">Литература.siq</span>' +
      '<span class="recent__path" style="display:block">~/siqraft/packs/literature.siq</span></span>' +
      '<span class="recent__when">' +
      esc(t('daysAgo')) +
      '</span></button>' +
      '<button class="recent__row" data-action="open-recent"><span style="color:var(--muted)">' +
      icon('pack', 16) +
      '</span>' +
      '<span style="min-width:0"><span class="recent__name" style="display:block">Кино 2025.siq</span>' +
      '<span class="recent__path" style="display:block">~/siqraft/packs/cinema-2025.siq</span></span>' +
      '<span class="recent__when">' +
      esc(t('weekAgo')) +
      '</span></button>' +
      '</div>' +
      '<div class="empty__hint">' +
      icon('info', 13) +
      esc(t('emptyHint')) +
      '</div>' +
      '</div></div>'
    );
  }

  // ---------------------------------------------------------------- экраны

  function renderApp() {
    let body = '';

    if (state.screen === 1) {
      body =
        appHeader() +
        '<div class="appbody">' +
        renderTree() +
        questionEditor(selectedQuestion(), false) +
        chatPanel({ open: state.chatOpen !== false, messages: CHAT_COMPACT }) +
        '</div>';
      if (state.dialogOpen) body += permissionDialog();
    } else if (state.screen === 2) {
      body =
        appHeader() +
        '<div class="appbody">' +
        renderTree() +
        questionEditor(selectedQuestion(), true) +
        chatPanel({ open: false }) +
        '</div>';
    } else if (state.screen === 3) {
      body = appHeader() + '<div class="appbody">' + structureScreen() + '</div>';
    } else if (state.screen === 4) {
      body = appHeader() + '<div class="appbody">' + mediaScreen() + '</div>';
    } else if (state.screen === 5) {
      body = appHeader() + '<div class="appbody">' + validationScreen() + '</div>';
    } else if (state.screen === 6) {
      body = appHeader() + '<div class="appbody">' + historyScreen() + '</div>';
    } else if (state.screen === 7) {
      body = appHeader() + '<div class="appbody">' + chatScreen() + '</div>';
    } else if (state.screen === 8) {
      body =
        appHeader() +
        '<div class="appbody">' +
        renderTree() +
        questionEditor(selectedQuestion(), true) +
        '</div>' +
        (state.dialogOpen === false ? '' : permissionDialog());
    } else {
      body = emptyScreen();
    }

    document.getElementById('app').innerHTML = body;
    document.documentElement.dataset.theme = state.theme;
    document.documentElement.lang = state.lang;
    document.title = 'Siqraft — ' + t('s' + state.screen) + ' (' + t('mockLabel') + ')';
    document.querySelectorAll('[data-role=draft]').forEach((el) => {
      if (el.value !== state.draft) el.value = state.draft;
    });
  }

  function render() {
    renderMockbar();
    renderApp();
  }

  // ---------------------------------------------------------------- тост

  let toastTimer = null;
  function toast(text) {
    const node = document.getElementById('toast');
    node.textContent = text;
    node.classList.add('is-on');
    if (toastTimer) clearTimeout(toastTimer);
    toastTimer = setTimeout(() => node.classList.remove('is-on'), 1900);
  }

  // ---------------------------------------------------------------- обработчики

  document.addEventListener('click', (event) => {
    const screenTab = event.target.closest('[data-screen]');
    if (screenTab) {
      state.screen = Number(screenTab.dataset.screen);
      state.sel = null;
      state.dialogOpen = state.screen === 8 ? true : false;
      render();
      return;
    }

    const toggle = event.target.closest('[data-toggle]');
    if (toggle) {
      event.stopPropagation();
      const id = toggle.dataset.toggle;
      if (state.open.has(id)) state.open.delete(id);
      else state.open.add(id);
      render();
      return;
    }

    const node = event.target.closest('[data-node]');
    if (node && !node.dataset.action) {
      const id = node.dataset.node;
      state.sel = id;
      state.dialogOpen = false;
      render();
      return;
    }

    const actionEl = event.target.closest('[data-action]');
    if (!actionEl) return;
    const action = actionEl.dataset.action;

    switch (action) {
      case 'toggle-theme':
        state.theme = state.theme === 'dark' ? 'light' : 'dark';
        render();
        toast(t('toastTheme'));
        break;
      case 'lang':
        state.lang = actionEl.dataset.lang;
        render();
        toast(t('toastLang'));
        break;
      case 'toggle-chat':
        state.chatOpen = state.chatOpen === false;
        render();
        break;
      case 'validate':
        state.screen = 5;
        state.sel = null;
        render();
        break;
      case 'save':
        toast(t('toastSaved'));
        break;
      case 'open':
        state.screen = 9;
        render();
        break;
      case 'save-with-errors':
        toast(t('toastSaved'));
        break;
      case 'goto-node': {
        const target = actionEl.dataset.node;
        const q = QUESTIONS[target];
        if (q) {
          state.open.add(q.roundId);
          state.open.add(q.themeId);
        }
        state.sel = target;
        state.screen = 2;
        render();
        toast(t('toastSelected'));
        break;
      }
      case 'tab':
        state.tab = actionEl.dataset.tab;
        render();
        break;
      case 'chat-mode':
        state.chat = actionEl.dataset.mode;
        render();
        break;
      case 'media-filter':
        state.media = actionEl.dataset.filter;
        render();
        break;
      case 'quick-task':
        state.draft = actionEl.dataset.task;
        render();
        break;
      case 'send': {
        const text = state.draft.trim();
        if (!text) break;
        if (state.chat === 'missing' && state.screen === 7) {
          toast(t('toastAgentMissing'));
          break;
        }
        state.extraMessages.push({ who: 'user', text: text });
        state.extraMessages.push({
          who: 'agent',
          plan: [
            {
              status: 'active',
              text:
                state.lang === 'en'
                  ? 'Read the selected node and neighbours'
                  : 'Прочитать выбранный узел и соседей',
            },
            {
              status: 'todo',
              text: state.lang === 'en' ? 'Prepare changes' : 'Подготовить изменения',
            },
            {
              status: 'todo',
              text: state.lang === 'en' ? 'Validate the package' : 'Проверить пакет',
            },
          ],
        });
        state.draft = '';
        render();
        toast(t('toastChat'));
        break;
      }
      case 'stop':
        toast(state.lang === 'en' ? 'Generation stopped' : 'Генерация остановлена');
        break;
      case 'allow-once':
        state.dialogOpen = false;
        render();
        toast(t('toastAllowed'));
        break;
      case 'allow-always':
        state.dialogOpen = false;
        render();
        toast(t('toastAllowed'));
        break;
      case 'deny':
      case 'close-dialog':
        state.dialogOpen = false;
        render();
        toast(t('toastDenied'));
        break;
      case 'overlay':
        if (event.target === actionEl) {
          state.dialogOpen = false;
          render();
        }
        break;
      case 'toggle-answer':
        state.answerOpen = !state.answerOpen;
        render();
        break;
      case 'rollback':
        toast(t('toastRolledBack'));
        break;
      case 'undo':
        toast(t('toastUndo'));
        break;
      case 'mark-checked':
        toast(t('toastChecked'));
        break;
      case 'new-pack':
      case 'open-recent':
        state.screen = 1;
        state.sel = 'r1t1q3';
        render();
        toast(state.lang === 'en' ? 'Package opened (mockup)' : 'Пакет открыт (макет)');
        break;
      case 'add-round':
      case 'add-theme':
      case 'add-question':
      case 'add-el':
      case 'add-answer':
      case 'add-file':
      case 'add-tag':
      case 'open-folder':
      case 'agent-settings':
        toast((state.lang === 'en' ? 'Demo action: ' : 'Демо-действие: ') + action);
        break;
      case 'duplicate':
      case 'remove-node':
      case 'remove-el':
      case 'remove-answer':
      case 'remove-tag':
        toast((state.lang === 'en' ? 'Demo action: ' : 'Демо-действие: ') + action);
        break;
      default:
        break;
    }
  });

  document.addEventListener('change', (event) => {
    const agent = event.target.closest('[data-action=agent]');
    if (agent) {
      state.agentName = agent.value;
      render();
    }
  });

  document.addEventListener('input', (event) => {
    const draft = event.target.closest('[data-role=draft]');
    if (draft) state.draft = draft.value;
  });

  document.addEventListener('keydown', (event) => {
    if (event.target.matches('[data-role=draft]') && event.key === 'Enter' && !event.shiftKey) {
      event.preventDefault();
      const send = document.querySelector('[data-action="send"]');
      if (send) send.click();
    }
    if (event.key === 'Escape' && state.dialogOpen) {
      state.dialogOpen = false;
      render();
    }
  });

  // ---------------------------------------------------------------- старт

  (function init() {
    const params = new URLSearchParams(location.search);
    const screen = Number(params.get('screen'));
    if (screen >= 1 && screen <= 9) state.screen = screen;
    if (params.get('theme') === 'dark') state.theme = 'dark';
    if (params.get('lang') === 'en') state.lang = 'en';
    if (params.get('tab')) state.tab = params.get('tab');
    if (params.get('chat') === 'missing') state.chat = 'missing';
    if (params.get('dialog') === '1') state.dialogOpen = true;
    if (state.screen === 8) state.dialogOpen = true;
    render();
  })();
})();
