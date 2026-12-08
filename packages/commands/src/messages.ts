/**
 * Every human-readable string of the command layer in one place, in both
 * supported languages. `--lang`, `SIQRAFT_LANG` and the locale all resolve to
 * one language for the whole output (INV-K3, docs/cli.md principle 6).
 */
export const LANGUAGES = ['ru', 'en'] as const;

export type Lang = (typeof LANGUAGES)[number];

export const DEFAULT_LANGUAGE: Lang = 'en';

export const GROUP_IDS = [
  'document',
  'read',
  'structure',
  'question',
  'package',
  'media',
  'history',
  'batch',
  'files',
  'advanced',
] as const;

export type GroupId = (typeof GROUP_IDS)[number];

export interface Messages {
  readonly groups: Readonly<Record<GroupId, string>>;
  readonly help: {
    readonly title: string;
    readonly intro: string;
    readonly start: string;
    readonly helpHint: string;
    readonly usage: string;
    readonly mcp: string;
    readonly mutates: (mutates: boolean) => string;
    readonly requiresTarget: (required: boolean) => string;
    readonly arguments: string;
    readonly options: string;
    readonly examples: string;
    readonly expectedError: (code: string) => string;
    readonly unknownCommand: (command: string) => string;
    readonly globalOptions: string;
    readonly description: string;
    readonly flags: {
      readonly file: string;
      readonly json: string;
      readonly lang: string;
      readonly compact: string;
      readonly quiet: string;
      readonly dryRun: string;
      readonly strict: string;
      readonly debug: string;
      readonly version: string;
      readonly help: string;
    };
  };
  readonly info: {
    readonly package: string;
    readonly id: string;
    readonly version: string;
    readonly difficulty: string;
    readonly language: string;
    readonly date: string;
    readonly publisher: string;
    readonly tags: string;
    readonly counts: (rounds: number, themes: number, questions: number) => string;
    readonly media: string;
  };
  readonly show: {
    readonly package: (name: string, path: string) => string;
    readonly id: string;
    readonly difficulty: string;
    readonly rounds: string;
    readonly quality: string;
    readonly round: (path: string, name: string) => string;
    readonly type: string;
    readonly themes: string;
    readonly theme: (path: string, name: string) => string;
    readonly questions: string;
    readonly question: (path: string, price: number) => string;
    readonly text: string;
    readonly answer: string;
    readonly wrong: string;
  };
  readonly search: { readonly empty: string };
  readonly media: { readonly empty: string; readonly unused: string };
  readonly stats: {
    readonly prices: string;
    readonly noRounds: string;
    readonly types: string;
    readonly noQuestions: string;
    readonly media: (withMedia: number, questions: number, ratio: string) => string;
    readonly emptyThemes: string;
    readonly averageText: (value: string) => string;
  };
  readonly issues: {
    readonly none: string;
    readonly packagePath: string;
    readonly total: (errors: number, warnings: number) => string;
    readonly error: string;
    readonly warning: string;
  };
  readonly history: {
    readonly empty: string;
    readonly changed: string;
    readonly nothing: string;
  };
  readonly save: {
    readonly saved: (path: string) => string;
    readonly notSaved: (path: string) => string;
    readonly errors: (count: number) => string;
  };
  readonly mutation: {
    readonly nothing: string;
    readonly changed: (list: string) => string;
    readonly created: (label: string) => string;
    readonly noIssues: string;
    readonly newIssues: (count: number) => string;
    readonly dryRun: string;
    readonly steps: string;
    readonly step: (index: number, command: string, label: string) => string;
    readonly hint: (text: string) => string;
  };
  readonly cli: {
    readonly created: (path: string) => string;
    readonly packed: (path: string) => string;
    readonly unpacked: (from: string, to: string) => string;
    readonly exported: (from: string, to: string) => string;
    readonly imported: (from: string, to: string) => string;
    readonly notWritten: (path: string) => string;
    readonly saved: (path: string) => string;
    readonly noIssues: string;
  };
  readonly args: {
    readonly missing: (label: string) => string;
    readonly number: (label: string) => string;
    readonly range: (label: string, min: number, max: number) => string;
    readonly atLeast: (label: string, min: number) => string;
    readonly atMost: (label: string, max: number) => string;
    readonly text: (label: string) => string;
    readonly boolean: (label: string) => string;
    readonly oneOf: (label: string, values: string) => string;
    readonly extra: (keys: string) => string;
    readonly invalid: (label: string) => string;
  };
  readonly labels: {
    readonly questionTypes: Readonly<Record<string, string>>;
    readonly flags: Readonly<Record<string, string>>;
    readonly final: string;
    readonly regular: string;
    readonly yes: string;
    readonly no: string;
    readonly none: string;
  };
}

function record(values: Record<string, string>): Readonly<Record<string, string>> {
  return values;
}

const en: Messages = {
  groups: {
    document: 'Document',
    read: 'Reading',
    structure: 'Structure',
    question: 'Question',
    package: 'Package',
    media: 'Media',
    history: 'History',
    batch: 'Batch edits',
    files: 'Package files',
    advanced: 'Advanced',
  },
  help: {
    title: 'siqraft — command reference',
    intro:
      'siqraft edits SIGame .siq packages: rounds, themes, questions, media and ' +
      'package metadata, from the terminal or from an agent.',
    start: 'Start with: `siqraft guide`',
    helpHint: 'Run `siqraft help <command>` for parameters and examples.',
    usage: 'Usage:',
    mcp: 'MCP:',
    mutates: (mutates) => `Changes the package: ${mutates ? 'yes' : 'no'}`,
    requiresTarget: (required) => `Package target: ${required ? 'required' : 'not needed'}`,
    arguments: 'Arguments:',
    options: 'Options:',
    examples: 'Examples:',
    expectedError: (code) => `expected error: ${code}`,
    unknownCommand: (command) => `Unknown command: ${command}.`,
    globalOptions: 'Global options:',
    description: 'Edit, validate and read SIGame .siq packages.',
    flags: {
      file: 'package .siq file',
      json: 'machine-readable output (stable schema)',
      lang: 'output language: ru or en',
      compact: 'one-line JSON output',
      quiet: 'print only the exit code and errors',
      dryRun: 'apply in memory and do not write the file',
      strict: 'do not write when validation finds errors',
      debug: 'print a stack trace on failure',
      version: 'print the version',
      help: 'show help',
    },
  },
  info: {
    package: 'Package:',
    id: 'ID:',
    version: 'Version:',
    difficulty: 'Difficulty:',
    language: 'Language:',
    date: 'Date:',
    publisher: 'Publisher:',
    tags: 'Tags:',
    counts: (rounds, themes, questions) =>
      `Rounds: ${String(rounds)}, themes: ${String(themes)}, questions: ${String(questions)}`,
    media: 'Media:',
  },
  show: {
    package: (name, path) => `Package ${name} (${path === '' ? 'pkg' : path})`,
    id: 'ID:',
    difficulty: 'Difficulty:',
    rounds: 'Rounds:',
    quality: 'Quality:',
    round: (path, name) => `Round ${path}: ${name}`,
    type: 'Type:',
    themes: 'Themes:',
    theme: (path, name) => `Theme ${path}: ${name}`,
    questions: 'Questions:',
    question: (path, price) => `Question ${path}: ${String(price)}`,
    text: 'Text:',
    answer: 'Answer:',
    wrong: 'Wrong:',
  },
  search: { empty: 'No matches.' },
  media: { empty: 'No media.', unused: 'not used' },
  stats: {
    prices: 'Prices by round:',
    noRounds: '  (no rounds)',
    types: 'Question types:',
    noQuestions: '  (no questions)',
    media: (withMedia, questions, ratio) =>
      `Media: ${String(withMedia)}/${String(questions)} (${ratio})`,
    emptyThemes: 'Empty themes:',
    averageText: (value) => `Average text length: ${value}`,
  },
  issues: {
    none: 'No issues.',
    packagePath: '(package)',
    total: (errors, warnings) => `Total: ${String(errors)} errors, ${String(warnings)} warnings.`,
    error: 'error',
    warning: 'warning',
  },
  history: { empty: 'Journal is empty.', changed: 'changed', nothing: 'nothing' },
  save: {
    saved: (path) => `Saved: ${path}`,
    notSaved: (path) => `Not saved: ${path}`,
    errors: (count) => `(${String(count)} validation errors)`,
  },
  mutation: {
    nothing: 'nothing',
    changed: (list) => `Changed: ${list}.`,
    created: (label) => `Created: ${label}.`,
    noIssues: 'No new issues.',
    newIssues: (count) => `New issues: ${String(count)}; run validate for details.`,
    dryRun: 'Dry run: nothing was written.',
    steps: 'Steps:',
    step: (index, command, label) => `  ${String(index)}. ${command} → ${label}`,
    hint: (text) => `Hint: ${text}`,
  },
  args: {
    missing: (label) => `\`${label}\` is required.`,
    number: (label) => `\`${label}\` must be a number.`,
    range: (label, min, max) =>
      `\`${label}\` must be a number between ${String(min)} and ${String(max)}.`,
    atLeast: (label, min) => `\`${label}\` must be at least ${String(min)}.`,
    atMost: (label, max) => `\`${label}\` must be at most ${String(max)}.`,
    text: (label) => `\`${label}\` must be text.`,
    boolean: (label) => `\`${label}\` must be true or false.`,
    oneOf: (label, values) => `\`${label}\` must be one of: ${values}.`,
    extra: (keys) => `Unknown parameter(s): ${keys}.`,
    invalid: (label) => `\`${label}\` is invalid.`,
  },
  cli: {
    created: (path) => `Created package ${path}`,
    packed: (path) => `Built package ${path}`,
    unpacked: (from, to) => `Unpacked ${from} into ${to}`,
    exported: (from, to) => `Exported ${from} to ${to}`,
    imported: (from, to) => `Imported ${from} into ${to}`,
    notWritten: (path) => `File not changed: ${path}`,
    saved: (path) => `Saved: ${path}`,
    noIssues: 'No issues.',
  },
  labels: {
    questionTypes: record({
      stake: 'stake',
      stakeAll: 'all stakes',
      secret: 'secret',
      secretPublicPrice: 'secret with public price',
      secretNoQuestion: 'secret without question',
      noRisk: 'no risk',
      forAll: 'for all',
    }),
    flags: record({
      hasImage: 'image',
      hasAudio: 'audio',
      hasVideo: 'video',
      hasHtml: 'html',
    }),
    final: 'final',
    regular: 'regular',
    yes: 'yes',
    no: 'no',
    none: '-',
  },
};

const ru: Messages = {
  groups: {
    document: 'Документ',
    read: 'Чтение',
    structure: 'Структура',
    question: 'Вопрос',
    package: 'Пакет',
    media: 'Медиа',
    history: 'История',
    batch: 'Пакетные правки',
    files: 'Файлы пакета',
    advanced: 'Служебные команды',
  },
  help: {
    title: 'siqraft — справочник команд',
    intro:
      'siqraft редактирует пакеты SIGame .siq: раунды, темы, вопросы, медиа и ' +
      'метаданные пакета — из терминала или от агента.',
    start: 'Начните с: `siqraft guide`',
    helpHint: 'Подробности и примеры: `siqraft help <команда>`.',
    usage: 'Использование:',
    mcp: 'MCP:',
    mutates: (mutates) => `Меняет пакет: ${mutates ? 'да' : 'нет'}`,
    requiresTarget: (required) => `Цель-пакет: ${required ? 'нужна' : 'не нужна'}`,
    arguments: 'Аргументы:',
    options: 'Параметры:',
    examples: 'Примеры:',
    expectedError: (code) => `ожидаемая ошибка: ${code}`,
    unknownCommand: (command) => `Неизвестная команда: ${command}.`,
    globalOptions: 'Глобальные параметры:',
    description: 'Редактирование, проверка и чтение пакетов SIGame .siq.',
    flags: {
      file: 'файл пакета .siq',
      json: 'машиночитаемый вывод (стабильная схема)',
      lang: 'язык вывода: ru или en',
      compact: 'JSON одной строкой',
      quiet: 'только код выхода и ошибки',
      dryRun: 'применить в памяти, файл не писать',
      strict: 'не писать файл при ошибках валидации',
      debug: 'печатать стек ошибки',
      version: 'показать версию',
      help: 'показать справку',
    },
  },
  info: {
    package: 'Пакет:',
    id: 'ID:',
    version: 'Версия:',
    difficulty: 'Сложность:',
    language: 'Язык:',
    date: 'Дата:',
    publisher: 'Издатель:',
    tags: 'Теги:',
    counts: (rounds, themes, questions) =>
      `Раунды: ${String(rounds)}, темы: ${String(themes)}, вопросы: ${String(questions)}`,
    media: 'Медиа:',
  },
  show: {
    package: (name, path) => `Пакет ${name} (${path === '' ? 'pkg' : path})`,
    id: 'ID:',
    difficulty: 'Сложность:',
    rounds: 'Раунды:',
    quality: 'Качество:',
    round: (path, name) => `Раунд ${path}: ${name}`,
    type: 'Тип:',
    themes: 'Тем:',
    theme: (path, name) => `Тема ${path}: ${name}`,
    questions: 'Вопросов:',
    question: (path, price) => `Вопрос ${path}: ${String(price)}`,
    text: 'Текст:',
    answer: 'Ответ:',
    wrong: 'Неверно:',
  },
  search: { empty: 'Совпадений нет.' },
  media: { empty: 'Медиа нет.', unused: 'не используется' },
  stats: {
    prices: 'Цены по раундам:',
    noRounds: '  (нет раундов)',
    types: 'Типы вопросов:',
    noQuestions: '  (нет вопросов)',
    media: (withMedia, questions, ratio) =>
      `Медиа: ${String(withMedia)}/${String(questions)} (${ratio})`,
    emptyThemes: 'Пустые темы:',
    averageText: (value) => `Средняя длина текста: ${value}`,
  },
  issues: {
    none: 'Ошибок нет.',
    packagePath: '(пакет)',
    total: (errors, warnings) =>
      `Итого: ошибок ${String(errors)}, предупреждений ${String(warnings)}.`,
    error: 'ошибка',
    warning: 'предупреждение',
  },
  history: { empty: 'Журнал пуст.', changed: 'изменено', nothing: 'ничего' },
  save: {
    saved: (path) => `Сохранено: ${path}`,
    notSaved: (path) => `Не сохранено: ${path}`,
    errors: (count) => `(ошибок валидации: ${String(count)})`,
  },
  mutation: {
    nothing: 'ничего',
    changed: (list) => `Изменено: ${list}.`,
    created: (label) => `Создано: ${label}.`,
    noIssues: 'Новых проблем нет.',
    newIssues: (count) => `Новых проблем: ${String(count)}; подробности в validate.`,
    dryRun: 'Черновой прогон: файл не записан.',
    steps: 'Шаги:',
    step: (index, command, label) => `  ${String(index)}. ${command} → ${label}`,
    hint: (text) => `Подсказка: ${text}`,
  },
  args: {
    missing: (label) => `\`${label}\` обязателен.`,
    number: (label) => `\`${label}\` должен быть числом.`,
    range: (label, min, max) => `\`${label}\` должен быть числом ${String(min)}–${String(max)}.`,
    atLeast: (label, min) => `\`${label}\` должен быть не меньше ${String(min)}.`,
    atMost: (label, max) => `\`${label}\` должен быть не больше ${String(max)}.`,
    text: (label) => `\`${label}\` должен быть текстом.`,
    boolean: (label) => `\`${label}\` должен быть true или false.`,
    oneOf: (label, values) => `\`${label}\`: допустимые значения — ${values}.`,
    extra: (keys) => `Неизвестные параметры: ${keys}.`,
    invalid: (label) => `\`${label}\` задан неверно.`,
  },
  cli: {
    created: (path) => `Создан пакет ${path}`,
    packed: (path) => `Собран пакет ${path}`,
    unpacked: (from, to) => `Распакован ${from} в ${to}`,
    exported: (from, to) => `Экспортирован ${from} в ${to}`,
    imported: (from, to) => `Импортирован ${from} в ${to}`,
    notWritten: (path) => `Файл не изменён: ${path}`,
    saved: (path) => `Сохранено: ${path}`,
    noIssues: 'Ошибок нет.',
  },
  labels: {
    questionTypes: record({
      stake: 'ставка',
      stakeAll: 'все ставки',
      secret: 'секрет',
      secretPublicPrice: 'секрет с открытой ценой',
      secretNoQuestion: 'секрет без вопроса',
      noRisk: 'без риска',
      forAll: 'для всех',
    }),
    flags: record({
      hasImage: 'изображение',
      hasAudio: 'аудио',
      hasVideo: 'видео',
      hasHtml: 'html',
    }),
    final: 'финал',
    regular: 'обычный',
    yes: 'да',
    no: 'нет',
    none: '-',
  },
};

const MESSAGES: Readonly<Record<Lang, Messages>> = { en, ru };

export function messages(lang: Lang): Messages {
  return MESSAGES[lang];
}

/** True for a supported language code, including regional forms such as ru-RU. */
export function isLanguage(value: string): boolean {
  const base = value.trim().toLowerCase().split(/[_-]/u)[0];
  return base === 'ru' || base === 'en';
}

/** Base language of a locale, or undefined when it is not ru/en. */
export function languageOf(locale: string): Lang | undefined {
  const base = locale.trim().toLowerCase().split(/[_-]/u)[0];
  if (base === 'ru') {
    return 'ru';
  }
  if (base === 'en') {
    return 'en';
  }
  return undefined;
}
