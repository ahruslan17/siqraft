import { MEDIA_CATEGORIES, unescapeDataString } from '../container/index.js';
import type { ContainerWarning, MediaCategory } from '../container/index.js';
import { QUESTION_TYPES, ROUND_TYPES } from '../model/index.js';
import type {
  ContentItem,
  NodeId,
  Package,
  Param,
  Question,
  Round,
  Theme,
} from '../model/index.js';
import { MEDIA_QUALITY_EXTENSIONS, MEDIA_QUALITY_SIZE_LIMITS } from './limits.js';
import { RULES_BY_CODE, type ValidationCode } from './rules.js';
import type { Issue, Severity, ValidateOptions } from './types.js';

const MB = 1024 * 1024;

/** SIGame Online default `HostInfo.MaxPackageSizeMb` (game-rules.md §4). */
const ONLINE_PACKAGE_LIMIT = 100 * MB;

/**
 * SIContentService extraction guard. `PackageService.cs` configures
 * `ExtractionOptions.MaxAllowedDataLength` as
 * `MaxPackageSizeMb * 1024 * 1024 * 2` (default 100 MB × 2 = 200 MB), so the
 * service does not compare the unpacked size with the actual archive size and
 * does not reject small packages at all.
 * Source: SIContentService `Services/PackageService.cs` (`UnZipMaxFactor = 2`)
 * and `Configuration/SIContentServiceOptions.cs` (`MaxPackageSizeMb = 100`),
 * commit f3f0d88.
 */
const SICONTENT_UNPACKED_LIMIT = 2 * ONLINE_PACKAGE_LIMIT;

/** SIPackages `Models/PackageLimits.cs` defaults (container.md §7.1). */
const LIMIT_ROUNDS = 50;
const LIMIT_THEMES = 30;
const LIMIT_QUESTIONS = 30;
const LIMIT_STEPS = 30;
const LIMIT_PARAMS = 30;
const LIMIT_CONTENT_ITEMS = 30;
const LIMIT_TEXT = 350;
const LIMIT_VALUE = 1500;

const ITEM_TYPE_TO_CATEGORY: Readonly<Record<string, MediaCategory>> = {
  image: 'Images',
  audio: 'Audio',
  video: 'Video',
  html: 'Html',
};

const BAD_NAME = /[%/\\\u0000-\u001f\u007f]/u;

interface MediaRef {
  readonly category: MediaCategory;
  readonly name: string;
}

interface PendingIssue {
  readonly order: number;
  readonly seq: number;
  readonly issue: Issue;
}

interface Context {
  readonly pkg: Package;
  readonly opts: ValidateOptions;
  readonly pending: PendingIssue[];
  readonly refs: MediaRef[];
  /** Document path to node order, used to place XML reading warnings. */
  readonly pathOrder: Map<string, number>;
  emit(
    order: number,
    code: ValidationCode,
    path: string,
    params: Record<string, string | number>,
    nodeId?: NodeId,
  ): void;
}

function createContext(pkg: Package, opts: ValidateOptions): Context {
  const pending: PendingIssue[] = [];
  const refs: MediaRef[] = [];
  const pathOrder = new Map<string, number>();
  let seq = 0;

  return {
    pkg,
    opts,
    pending,
    refs,
    pathOrder,
    emit(order, code, path, params, nodeId) {
      const rule = RULES_BY_CODE.get(code);
      if (rule === undefined) {
        throw new Error(`Unknown validator code: ${code}`);
      }
      const severity: Severity =
        rule.severity === 'dynamic' ? (pkg.quality ? 'error' : 'warning') : rule.severity;
      const issue: Issue = {
        code,
        severity,
        path,
        params,
        ...(nodeId === undefined ? {} : { nodeId }),
      };
      pending.push({ order, seq: seq++, issue });
    },
  };
}

/**
 * Validates a package against docs/format/game-rules.md §8, game-rules.md §4
 * and the C08 format/container additions. Results are stable: document order,
 * then code, then insertion order.
 */
export function validate(pkg: Package, opts: ValidateOptions = {}): Issue[] {
  const ctx = createContext(pkg, opts);

  validatePackage(ctx);
  validateMediaEntries(ctx);
  ctx.pathOrder.set('', 0);

  let order = 0;
  for (const [roundIndex, round] of pkg.rounds.entries()) {
    order += 1;
    const roundPath = `r${roundIndex + 1}`;
    ctx.pathOrder.set(roundPath, order);
    validateRound(ctx, round, roundPath, order);

    for (const [themeIndex, theme] of round.themes.entries()) {
      order += 1;
      const themePath = `${roundPath}.t${themeIndex + 1}`;
      ctx.pathOrder.set(themePath, order);
      validateTheme(ctx, round, theme, themePath, order);

      for (const [questionIndex, question] of theme.questions.entries()) {
        order += 1;
        const questionPath = `${themePath}.q${questionIndex + 1}`;
        ctx.pathOrder.set(questionPath, order);
        validateQuestion(ctx, round, question, questionPath, order);
      }
    }
  }

  validateUnusedMedia(ctx);
  validateXmlWarnings(ctx);

  ctx.pending.sort((left, right) => {
    if (left.order !== right.order) {
      return left.order - right.order;
    }
    if (left.issue.code !== right.issue.code) {
      return left.issue.code < right.issue.code ? -1 : 1;
    }
    return left.seq - right.seq;
  });

  return ctx.pending.map((pending) => pending.issue);
}

function validatePackage(ctx: Context): void {
  const { pkg } = ctx;

  if (!pkg.rounds.some((round) => round.themes.some((theme) => theme.questions.some(playable)))) {
    ctx.emit(0, 'package.noPlayableQuestions', '', {}, pkg.id);
  }

  if (pkg.rounds.length > LIMIT_ROUNDS) {
    emitLimit(ctx, 0, '', pkg.id, 'rounds', pkg.rounds.length, LIMIT_ROUNDS);
  }

  checkText(ctx, 0, '', pkg.id, 'package.name', pkg.name, LIMIT_TEXT);
  checkText(ctx, 0, '', pkg.id, 'package.packageId', pkg.packageId, LIMIT_TEXT);
  checkText(ctx, 0, '', pkg.id, 'package.restriction', pkg.restriction, LIMIT_TEXT);
  checkText(ctx, 0, '', pkg.id, 'package.date', pkg.date, LIMIT_TEXT);
  checkText(ctx, 0, '', pkg.id, 'package.publisher', pkg.publisher, LIMIT_TEXT);
  checkText(ctx, 0, '', pkg.id, 'package.contactUri', pkg.contactUri, LIMIT_TEXT);
  checkText(ctx, 0, '', pkg.id, 'package.language', pkg.language, LIMIT_TEXT);
  checkText(ctx, 0, '', pkg.id, 'package.logo', pkg.logo, LIMIT_TEXT);
  for (const tag of pkg.tags) {
    checkText(ctx, 0, '', pkg.id, 'package.tag', tag, LIMIT_TEXT);
  }

  checkInfo(ctx, 0, '', pkg.id, 'package.info', pkg.info);

  for (const author of pkg.global.authors) {
    checkText(ctx, 0, '', pkg.id, 'global.author.name', author.name, LIMIT_TEXT);
    checkText(ctx, 0, '', pkg.id, 'global.author.secondName', author.secondName, LIMIT_TEXT);
    checkText(ctx, 0, '', pkg.id, 'global.author.surname', author.surname, LIMIT_TEXT);
    checkText(ctx, 0, '', pkg.id, 'global.author.country', author.country, LIMIT_TEXT);
    checkText(ctx, 0, '', pkg.id, 'global.author.city', author.city, LIMIT_TEXT);
  }
  for (const source of pkg.global.sources) {
    checkText(ctx, 0, '', pkg.id, 'global.source.author', source.author, LIMIT_TEXT);
    checkText(ctx, 0, '', pkg.id, 'global.source.title', source.title, LIMIT_TEXT);
    checkText(ctx, 0, '', pkg.id, 'global.source.publish', source.publish, LIMIT_TEXT);
    checkText(ctx, 0, '', pkg.id, 'global.source.city', source.city, LIMIT_TEXT);
  }

  validateLogo(ctx);

  const packageBytes = ctx.opts.packageBytes;
  if (packageBytes !== undefined && packageBytes > ONLINE_PACKAGE_LIMIT) {
    ctx.emit(
      0,
      'package.tooLargeOnline',
      '',
      { size: packageBytes, limit: ONLINE_PACKAGE_LIMIT },
      pkg.id,
    );
  }

  const mediaBytes = MEDIA_CATEGORIES.reduce(
    (total, category) => total + pkg.media[category].reduce((sum, entry) => sum + entry.size, 0),
    0,
  );
  const unpacked = mediaBytes + estimateContentXmlBytes(pkg);
  if (unpacked > SICONTENT_UNPACKED_LIMIT) {
    ctx.emit(
      0,
      'package.unpackedTooLarge',
      '',
      { unpacked, limit: SICONTENT_UNPACKED_LIMIT },
      pkg.id,
    );
  }

  for (const warning of ctx.opts.containerWarnings ?? []) {
    emitContainerWarning(ctx, warning);
  }
}

function validateLogo(ctx: Context): void {
  const { logo } = ctx.pkg;
  if (logo === '') {
    return;
  }

  if (logo.startsWith('@') && logo.length > 1) {
    const ref: MediaRef = { category: 'Images', name: logo.slice(1) };
    ctx.refs.push(ref);
    if (!hasMedia(ctx.pkg, ref.category, ref.name)) {
      ctx.emit(0, 'media.missing', '', { name: ref.name, category: ref.category }, ctx.pkg.id);
    }
    return;
  }

  if (ctx.pkg.quality) {
    ctx.emit(0, 'media.externalWithQuality', '', { value: logo }, ctx.pkg.id);
  }
}

function emitContainerWarning(ctx: Context, warning: ContainerWarning): void {
  ctx.emit(0, warning.code, warning.entry, { entry: warning.entry });
}

function validateMediaEntries(ctx: Context): void {
  const { pkg } = ctx;

  for (const category of MEDIA_CATEGORIES) {
    for (const entry of pkg.media[category]) {
      const path = `${category}/${entry.name}`;

      if (BAD_NAME.test(entry.name)) {
        ctx.emit(0, 'media.badName', path, { name: entry.name, category });
      }

      const extension = extensionOf(entry.name);
      if (!MEDIA_QUALITY_EXTENSIONS[category].includes(extension)) {
        ctx.emit(0, 'media.badExtension', path, {
          name: entry.name,
          category,
          extension,
        });
      }

      const limit = MEDIA_QUALITY_SIZE_LIMITS[category];
      if (entry.size > limit) {
        ctx.emit(0, 'media.tooLarge', path, { name: entry.name, size: entry.size, limit });
      }
    }
  }
}

function validateRound(ctx: Context, round: Round, path: string, order: number): void {
  if (!(ROUND_TYPES as readonly string[]).includes(round.type)) {
    ctx.emit(order, 'round.unknownType', path, { type: round.type }, round.id);
  }

  if (round.themes.length > LIMIT_THEMES) {
    emitLimit(ctx, order, path, round.id, 'themes', round.themes.length, LIMIT_THEMES);
  }

  checkText(ctx, order, path, round.id, 'round.name', round.name, LIMIT_TEXT);
  checkInfo(ctx, order, path, round.id, 'round.info', round.info);
}

function validateTheme(
  ctx: Context,
  round: Round,
  theme: Theme,
  path: string,
  order: number,
): void {
  const isFinal = round.type === 'final';

  if (isFinal) {
    if (theme.name.trim() === '' || theme.questions.length === 0) {
      ctx.emit(order, 'final.themeUnplayable', path, { name: theme.name }, theme.id);
    }
    if (theme.questions.length > 1) {
      ctx.emit(order, 'final.extraQuestions', path, { count: theme.questions.length }, theme.id);
    }
  } else if (theme.questions.length === 0) {
    ctx.emit(order, 'theme.empty', path, {}, theme.id);
  }

  if (theme.questions.length > LIMIT_QUESTIONS) {
    emitLimit(ctx, order, path, theme.id, 'questions', theme.questions.length, LIMIT_QUESTIONS);
  }

  checkText(ctx, order, path, theme.id, 'theme.name', theme.name, LIMIT_TEXT);
  checkInfo(ctx, order, path, theme.id, 'theme.info', theme.info);

  const prices = new Map<number, number>();
  for (const question of theme.questions) {
    if (question.price === -1) {
      continue;
    }
    prices.set(question.price, (prices.get(question.price) ?? 0) + 1);
  }
  for (const [price, count] of prices) {
    if (count > 1) {
      ctx.emit(order, 'theme.duplicatePrice', path, { price, count }, theme.id);
    }
  }
}

function validateQuestion(
  ctx: Context,
  round: Round,
  question: Question,
  path: string,
  order: number,
): void {
  if (!(QUESTION_TYPES as readonly string[]).includes(question.type) && question.script === null) {
    ctx.emit(order, 'question.unsupportedType', path, { type: question.type }, question.id);
  }

  // SIPackages 7.13 reads any `<step type="…">` as a broken step and drops the
  // rest of the document, so a typed step costs every later question and theme.
  const typedStep = question.script?.find((step) => step.type !== 'showContent');
  if (typedStep !== undefined) {
    ctx.emit(order, 'question.scriptStepTyped', path, { type: typedStep.type }, question.id);
  }

  if (question.price === -1) {
    ctx.emit(order, 'question.emptySlot', path, {}, question.id);
  } else if (round.type !== 'final' && (question.price === 0 || question.price < -1)) {
    ctx.emit(order, 'question.nonPositivePrice', path, { price: question.price }, question.id);
  }

  if (question.right.every((answer) => answer.trim() === '')) {
    ctx.emit(order, 'question.noRightAnswer', path, {}, question.id);
  }

  const answerParam = findParam(question.params, 'answer');
  if (answerParam?.kind === 'content' && answerParam.items.length === 0) {
    // PV10: the engine resolves an existing but empty ref and shows no answer.
    ctx.emit(order, 'answer.emptyContent', path, {}, question.id);
  }

  validateSelectAnswer(ctx, question, path, order);

  if (question.params.length > LIMIT_PARAMS) {
    emitLimit(ctx, order, path, question.id, 'params', question.params.length, LIMIT_PARAMS);
  }
  if (question.script !== null && question.script.length > LIMIT_STEPS) {
    emitLimit(ctx, order, path, question.id, 'steps', question.script.length, LIMIT_STEPS);
  }

  checkText(ctx, order, path, question.id, 'question.type', question.type, LIMIT_TEXT);
  for (const answer of question.right) {
    checkText(ctx, order, path, question.id, 'question.right', answer, LIMIT_TEXT);
  }
  for (const answer of question.wrong) {
    checkText(ctx, order, path, question.id, 'question.wrong', answer, LIMIT_TEXT);
  }
  checkInfo(ctx, order, path, question.id, 'question.info', question.info);
  checkParamLimits(ctx, order, path, question.id, question.params);

  if (question.script !== null) {
    for (const step of question.script) {
      checkText(ctx, order, path, question.id, 'step.type', step.type, LIMIT_TEXT);
      checkParamLimits(ctx, order, path, question.id, step.params);
    }
  }

  validateQuestionRefs(ctx, question, path, order);
}

function validateSelectAnswer(ctx: Context, question: Question, path: string, order: number): void {
  const typeParam = findParam(question.params, 'answerType');
  if (typeParam?.kind !== 'simple' || typeParam.value !== 'select') {
    return;
  }

  const options = findParam(question.params, 'answerOptions');
  let count = 0;
  if (options?.kind === 'group') {
    count = options.params.filter(
      (option) => option.kind === 'content' && option.items.length > 0,
    ).length;
  } else if (options?.kind === 'content') {
    count = options.items.length > 0 ? 1 : 0;
  }

  if (count < 2) {
    ctx.emit(order, 'answer.selectTooFewOptions', path, { count }, question.id);
  }
}

function validateQuestionRefs(ctx: Context, question: Question, path: string, order: number): void {
  const refs: MediaRef[] = [];
  const external: ContentItem[] = [];

  collectParamRefs(question.params, refs, external);
  for (const step of question.script ?? []) {
    collectParamRefs(step.params, refs, external);
  }

  for (const ref of refs) {
    ctx.refs.push(ref);
    if (!hasMedia(ctx.pkg, ref.category, ref.name)) {
      ctx.emit(
        order,
        'media.missing',
        path,
        { name: ref.name, category: ref.category },
        question.id,
      );
    }
  }

  if (ctx.pkg.quality) {
    for (const item of external) {
      ctx.emit(order, 'media.externalWithQuality', path, { value: item.value }, question.id);
    }
  }
}

function collectParamRefs(
  params: readonly Param[],
  refs: MediaRef[],
  external: ContentItem[],
): void {
  for (const param of params) {
    if (param.kind === 'content') {
      for (const item of param.items) {
        const category = ITEM_TYPE_TO_CATEGORY[item.type];
        if (category === undefined) {
          continue;
        }
        if (item.isRef) {
          refs.push({ category, name: item.value });
        } else {
          external.push(item);
        }
      }
    } else if (param.kind === 'group') {
      collectParamRefs(param.params, refs, external);
    }
  }
}

function validateUnusedMedia(ctx: Context): void {
  for (const category of MEDIA_CATEGORIES) {
    for (const entry of ctx.pkg.media[category]) {
      const used = ctx.refs.some(
        (ref) =>
          ref.category === category &&
          (ref.name === entry.name || unescapeDataString(ref.name) === entry.name),
      );
      if (!used) {
        ctx.emit(0, 'media.unused', `${category}/${entry.name}`, {
          name: entry.name,
          category,
        });
      }
    }
  }
}

function validateXmlWarnings(ctx: Context): void {
  for (const warning of ctx.opts.xmlWarnings ?? []) {
    if (warning.code === 'xml.badValue') {
      const order = ctx.pathOrder.get(warning.path) ?? 0;
      ctx.emit(order, 'xml.badValue', warning.path, {
        path: warning.path,
        field: warning.field,
      });
    }
  }
}

function checkParamLimits(
  ctx: Context,
  order: number,
  path: string,
  nodeId: NodeId,
  params: readonly Param[],
): void {
  if (params.length > LIMIT_PARAMS) {
    emitLimit(ctx, order, path, nodeId, 'params', params.length, LIMIT_PARAMS);
  }

  for (const param of params) {
    checkText(ctx, order, path, nodeId, 'param.name', param.name, LIMIT_TEXT);

    if (param.kind === 'content') {
      if (param.items.length > LIMIT_CONTENT_ITEMS) {
        emitLimit(
          ctx,
          order,
          path,
          nodeId,
          'contentItems',
          param.items.length,
          LIMIT_CONTENT_ITEMS,
        );
      }
      for (const item of param.items) {
        checkText(ctx, order, path, nodeId, 'item.value', item.value, LIMIT_VALUE);
        checkText(ctx, order, path, nodeId, 'item.type', item.type, LIMIT_TEXT);
        checkText(ctx, order, path, nodeId, 'item.placement', item.placement, LIMIT_TEXT);
      }
    } else if (param.kind === 'group') {
      checkParamLimits(ctx, order, path, nodeId, param.params);
    } else if (param.kind === 'simple') {
      checkText(ctx, order, path, nodeId, 'param.value', param.value, LIMIT_TEXT);
    }
  }
}

function checkInfo(
  ctx: Context,
  order: number,
  path: string,
  nodeId: NodeId,
  kind: string,
  info: {
    readonly authors: readonly string[];
    readonly sources: readonly string[];
    readonly comments: string;
    readonly showmanComments: string;
  },
): void {
  for (const author of info.authors) {
    checkText(ctx, order, path, nodeId, `${kind}.authors`, author, LIMIT_TEXT);
  }
  for (const source of info.sources) {
    checkText(ctx, order, path, nodeId, `${kind}.sources`, source, LIMIT_TEXT);
  }
  checkText(ctx, order, path, nodeId, `${kind}.comments`, info.comments, LIMIT_TEXT);
  checkText(ctx, order, path, nodeId, `${kind}.showmanComments`, info.showmanComments, LIMIT_TEXT);
}

function checkText(
  ctx: Context,
  order: number,
  path: string,
  nodeId: NodeId,
  kind: string,
  value: string,
  limit: number,
): void {
  if (value.length > limit) {
    emitLimit(ctx, order, path, nodeId, kind, value.length, limit);
  }
}

function emitLimit(
  ctx: Context,
  order: number,
  path: string,
  nodeId: NodeId,
  kind: string,
  actual: number,
  limit: number,
): void {
  ctx.emit(order, 'limits.exceeded', path, { kind, actual, limit }, nodeId);
}

function findParam(params: readonly Param[], name: string): Param | undefined {
  return params.find((param) => param.name === name);
}

function playable(question: Question): boolean {
  return question.price !== -1;
}

function hasMedia(pkg: Package, category: MediaCategory, name: string): boolean {
  const entries = pkg.media[category];
  if (entries.some((entry) => entry.name === name)) {
    return true;
  }
  const decoded = unescapeDataString(name);
  return decoded !== name && entries.some((entry) => entry.name === decoded);
}

function extensionOf(name: string): string {
  const dot = name.lastIndexOf('.');
  return dot === -1 ? '' : name.slice(dot).toLowerCase();
}

/**
 * Rough size of the serialized content.xml used by `package.unpackedTooLarge`.
 * The exact writer lives in C04; here the JSON shape is a stable estimate of
 * text volume plus a fixed structural overhead.
 */
function estimateContentXmlBytes(pkg: Package): number {
  const json =
    JSON.stringify(pkg, (key: string, value: unknown): unknown =>
      key === 'media' || key === 'unknownEntries' ? undefined : value,
    ) ?? '';
  return json.length + 1024;
}
