import {
  defaultPlacement,
  emptyInfo,
  type ContentItem,
  type GlobalAuthor,
  type GlobalData,
  type GlobalSource,
  type Info,
  type NodeId,
  type Package,
  type Param,
  type Question,
  type Round,
  type Step,
  type Theme,
} from '../model/index.js';
import { xmlError } from './errors.js';
import {
  childElements,
  elementChildren,
  findDescendants,
  firstChild,
  firstDescendant,
  textContent,
  type XmlNode,
} from './tree.js';
import {
  convertQuestionTypeAlias,
  upgradeV4Question,
  upgradeV4RoundType,
  type V4Atom,
  type V4TypeParam,
} from './v4.js';
import type { XmlWarning } from './types.js';

interface ConvertState {
  readonly newId: () => NodeId;
  readonly warnings: XmlWarning[];
}

const INT_PATTERN = /^[+-]?\d+$/;
const INT_MIN = -2_147_483_648;
const INT_MAX = 2_147_483_647;
const TIMESPAN_PATTERN = /^(-)?(?:(\d+)\.)?(\d{1,2}):(\d{1,2}):(\d{1,2})(?:\.(\d{1,7}))?$/;

function warn(
  state: ConvertState,
  path: string,
  field: string,
  expected: string,
  raw: string,
): void {
  state.warnings.push({
    code: 'xml.badValue',
    path,
    field,
    message: `Expected ${expected}, got ${JSON.stringify(raw)}`,
  });
}

function stringAttribute(node: XmlNode, name: string, fallback = ''): string {
  return node.attributes.get(name) ?? fallback;
}

function parseIntInvariant(raw: string): number | undefined {
  const trimmed = raw.trim();
  if (!INT_PATTERN.test(trimmed)) {
    return undefined;
  }
  const value = Number(trimmed);
  if (!Number.isInteger(value) || value < INT_MIN || value > INT_MAX) {
    return undefined;
  }
  return value;
}

function intAttribute(
  node: XmlNode,
  name: string,
  fallback: number,
  state: ConvertState,
  path: string,
  fieldPrefix: string,
): number {
  const raw = node.attributes.get(name);
  if (raw === undefined) {
    return fallback;
  }
  const value = parseIntInvariant(raw);
  if (value === undefined) {
    // docs/format/content-xml.md §8: bad ints read as 0, same as SIPackages.
    warn(state, path, `${fieldPrefix}@${name}`, 'an integer', raw);
    return 0;
  }
  return value;
}

function boolAttribute(
  node: XmlNode,
  name: string,
  fallback: boolean,
  state: ConvertState,
  path: string,
  fieldPrefix: string,
): boolean {
  const raw = node.attributes.get(name);
  if (raw === undefined) {
    return fallback;
  }
  const normalized = raw.trim().toLowerCase();
  if (normalized === 'true') {
    return true;
  }
  if (normalized === 'false') {
    return false;
  }
  // docs/format/content-xml.md §8: bad booleans read as false.
  warn(state, path, `${fieldPrefix}@${name}`, 'true or false', raw);
  return false;
}

/** `TimeSpan.TryParse` for the formats named in content-xml.md §5. */
export function parseTimeSpanMs(raw: string): number | undefined {
  const match = TIMESPAN_PATTERN.exec(raw.trim());
  if (match === null) {
    return undefined;
  }
  const [, sign, daysRaw, hoursRaw, minutesRaw, secondsRaw, fractionRaw] = match;
  const days = daysRaw === undefined ? 0 : Number(daysRaw);
  const hours = Number(hoursRaw ?? 0);
  const minutes = Number(minutesRaw ?? 0);
  const seconds = Number(secondsRaw ?? 0);
  if (hours > 23 || minutes > 59 || seconds > 59) {
    return undefined;
  }
  const ticks = Number((fractionRaw ?? '').padEnd(7, '0'));
  const milliseconds =
    ((days * 24 + hours) * 3600 + minutes * 60 + seconds) * 1000 + Math.floor(ticks / 10_000);
  return sign === '-' ? -milliseconds : milliseconds;
}

function timeSpanAttribute(
  node: XmlNode,
  name: string,
  state: ConvertState,
  path: string,
  fieldPrefix: string,
): number {
  const raw = node.attributes.get(name);
  if (raw === undefined) {
    return 0;
  }
  const value = parseTimeSpanMs(raw);
  if (value === undefined) {
    warn(state, path, `${fieldPrefix}@${name}`, 'a TimeSpan (hh:mm:ss[.fffffff])', raw);
    return 0;
  }
  return value;
}

function intText(
  node: XmlNode,
  fallback: number,
  state: ConvertState,
  path: string,
  field: string,
): number {
  const raw = textContent(node).trim();
  if (raw === '') {
    return fallback;
  }
  const value = parseIntInvariant(raw);
  if (value === undefined) {
    warn(state, path, field, 'an integer', raw);
    return 0;
  }
  return value;
}

function readInfo(node: XmlNode | undefined): Info {
  if (node === undefined) {
    return emptyInfo();
  }
  return {
    authors: findDescendants(node, 'author').map(textContent),
    sources: findDescendants(node, 'source').map(textContent),
    comments: textOf(firstDescendant(node, 'comments')),
    showmanComments: textOf(firstDescendant(node, 'showmanComments')),
  };
}

function textOf(node: XmlNode | undefined): string {
  return node === undefined ? '' : textContent(node);
}

function readGlobalAuthor(node: XmlNode): GlobalAuthor {
  return {
    id: stringAttribute(node, 'id'),
    name: textOf(firstDescendant(node, 'Name')),
    secondName: textOf(firstDescendant(node, 'SecondName')),
    surname: textOf(firstDescendant(node, 'Surname')),
    country: textOf(firstDescendant(node, 'Country')),
    city: textOf(firstDescendant(node, 'City')),
  };
}

function readGlobalSource(node: XmlNode, state: ConvertState, index: number): GlobalSource {
  const yearNode = firstDescendant(node, 'Year');
  return {
    id: stringAttribute(node, 'id'),
    author: textOf(firstDescendant(node, 'Author')),
    title: textOf(firstDescendant(node, 'Title')),
    year:
      yearNode === undefined ? 0 : intText(yearNode, 0, state, '', `global.sources[${index}].year`),
    publish: textOf(firstDescendant(node, 'Publish')),
    city: textOf(firstDescendant(node, 'City')),
  };
}

function readGlobal(node: XmlNode | undefined, state: ConvertState): GlobalData {
  if (node === undefined) {
    return { authors: [], sources: [] };
  }
  const authors = findDescendants(node, 'Authors').flatMap((list) =>
    findDescendants(list, 'Author').map(readGlobalAuthor),
  );
  const sources: GlobalSource[] = [];
  for (const list of findDescendants(node, 'Sources')) {
    for (const source of findDescendants(list, 'Source')) {
      sources.push(readGlobalSource(source, state, sources.length));
    }
  }
  return { authors, sources };
}

/**
 * Texts/authors.xml holds a bare `<Authors>` list (SIPackages
 * `SIDocument.cs:302-322`, `Serializers/AuthorInfoListSerializer.cs:10-72`);
 * Texts/sources.xml holds `<Sources>` (`SIDocument.cs:335-355`, `SourceInfoList.cs:20-79`).
 */
export function readAuthorsFile(root: XmlNode): GlobalAuthor[] {
  const nodes = root.name === 'Author' ? [root] : findDescendants(root, 'Author');
  return nodes.map(readGlobalAuthor);
}

export function readSourcesFile(
  root: XmlNode,
  state: ConvertState,
  startIndex = 0,
): GlobalSource[] {
  const nodes = root.name === 'Source' ? [root] : findDescendants(root, 'Source');
  return nodes.map((source, index) => readGlobalSource(source, state, startIndex + index));
}

function readTags(node: XmlNode): string[] {
  const tags: string[] = [];
  for (const child of elementChildren(node)) {
    if (child.name === 'tags') {
      tags.push(...findDescendants(child, 'tag').map(textContent));
    } else if (child.name === 'tag') {
      tags.push(textContent(child));
    }
  }
  return tags;
}

function readContentItem(
  node: XmlNode,
  state: ConvertState,
  path: string,
  fieldBase: string,
): ContentItem {
  const type = stringAttribute(node, 'type', 'text');
  const placement = node.attributes.has('placement')
    ? stringAttribute(node, 'placement')
    : defaultPlacement(type);
  return {
    type,
    value: textContent(node),
    isRef: boolAttribute(node, 'isRef', false, state, path, fieldBase),
    placement,
    durationMs: timeSpanAttribute(node, 'duration', state, path, fieldBase),
    waitForFinish: boolAttribute(node, 'waitForFinish', true, state, path, fieldBase),
  };
}

function readParams(
  container: XmlNode,
  state: ConvertState,
  path: string,
  fieldPrefix: string,
): Param[] {
  const params: Param[] = [];
  for (const node of childElements(container, 'param')) {
    const name = stringAttribute(node, 'name');
    const param = readParam(node, state, path, `${fieldPrefix}${name}`);
    if (param !== undefined) {
      params.push(param);
    }
  }
  return params;
}

function readParam(
  node: XmlNode,
  state: ConvertState,
  path: string,
  fieldBase: string,
): Param | undefined {
  // StepParameters.cs:37 skips self-closing params entirely.
  if (node.selfClosing) {
    return undefined;
  }
  const name = stringAttribute(node, 'name');
  const isRef = boolAttribute(node, 'isRef', false, state, path, fieldBase);
  if (isRef) {
    return { name, isRef, kind: 'simple', value: textContent(node) };
  }

  const type = stringAttribute(node, 'type', 'simple');
  switch (type) {
    case 'content':
      return {
        name,
        isRef,
        kind: 'content',
        items: childElements(node, 'item').map((item, index) =>
          readContentItem(item, state, path, `${fieldBase}.items[${index}]`),
        ),
      };
    case 'group':
      return { name, isRef, kind: 'group', params: readParams(node, state, path, `${fieldBase}.`) };
    case 'numberSet': {
      const set = firstDescendant(node, 'numberSet');
      const fieldPrefix = `${fieldBase}.numberSet`;
      return {
        name,
        isRef,
        kind: 'numberSet',
        minimum: set === undefined ? 0 : intAttribute(set, 'minimum', 0, state, path, fieldPrefix),
        maximum: set === undefined ? 0 : intAttribute(set, 'maximum', 0, state, path, fieldPrefix),
        step: set === undefined ? 0 : intAttribute(set, 'step', 0, state, path, fieldPrefix),
      };
    }
    default:
      return { name, isRef, kind: 'simple', value: textContent(node) };
  }
}

function readScript(node: XmlNode, state: ConvertState, path: string): Step[] {
  return childElements(node, 'step').map((step, index) => ({
    // Step.cs:14: `showContent` is the default type when the attribute is absent.
    type: stringAttribute(step, 'type', 'showContent'),
    params: readParams(step, state, path, `script.steps[${index}].params.`),
  }));
}

function readRightAndWrong(node: XmlNode): { right: string[]; wrong: string[] } {
  const right: string[] = [];
  const wrong: string[] = [];
  let inRight = true;

  for (const child of elementChildren(node)) {
    if (child.name === 'right') {
      inRight = true;
      right.push(...childElements(child, 'answer').map(textContent));
    } else if (child.name === 'wrong') {
      inRight = false;
      wrong.push(...childElements(child, 'answer').map(textContent));
    } else if (child.name === 'answer') {
      (inRight ? right : wrong).push(textContent(child));
    }
  }

  // Question.cs:215-220: a question without right answers gets one empty answer.
  if (right.length === 0) {
    right.push('');
  }
  return { right, wrong };
}

/**
 * v4 `<type>`/`<param>` collection (Question.cs:118-177): parameters belong to
 * the preceding `<type>` element, direct `<param>` children included.
 */
function readV4TypeParams(node: XmlNode): V4TypeParam[] {
  const params: V4TypeParam[] = [];
  let seenType = false;
  for (const child of elementChildren(node)) {
    if (child.name === 'type') {
      seenType = true;
      for (const param of childElements(child, 'param')) {
        params.push({ name: stringAttribute(param, 'name'), value: textContent(param) });
      }
    } else if (child.name === 'param' && seenType) {
      params.push({ name: stringAttribute(child, 'name'), value: textContent(child) });
    }
  }
  return params;
}

/** v4 `<scenario>/<atom>` (Question.cs:153-175). */
function readV4Atoms(node: XmlNode | undefined, state: ConvertState, path: string): V4Atom[] {
  if (node === undefined) {
    return [];
  }
  return childElements(node, 'atom').map((atom, index) => ({
    // Atom.cs:14 and Atom.cs:17: `text` and 0 are the defaults.
    type: stringAttribute(atom, 'type', 'text'),
    timeSeconds: intAttribute(atom, 'time', 0, state, path, `scenario.atoms[${index}]`),
    text: textContent(atom),
  }));
}

function readQuestion(
  node: XmlNode,
  state: ConvertState,
  upgradeMode: boolean,
  path: string,
): Question {
  const rawType = stringAttribute(node, 'type');
  const typeNodes = childElements(node, 'type');
  const scenarioNode = firstChild(node, 'scenario');
  const hasV4Elements =
    typeNodes.length > 0 || scenarioNode !== undefined || childElements(node, 'param').length > 0;
  const price = intAttribute(node, 'price', 0, state, path, '');
  const scriptNode = firstChild(node, 'script');
  const paramsNode = firstChild(node, 'params');
  let type = convertQuestionTypeAlias(rawType);
  let params = paramsNode === undefined ? [] : readParams(paramsNode, state, path, 'params.');

  // Question.cs:222-225: Upgrade runs only for version < 5 or v4 elements; a
  // legacy name in `question@type` alone is not an upgrade trigger.
  if (upgradeMode || hasV4Elements) {
    // Question.cs:118-177 reads `<type name>` separately from `question@type`;
    // v4 stores the type in the element, so an absent element means `simple`.
    const lastTypeNode = typeNodes[typeNodes.length - 1];
    const typeName = lastTypeNode !== undefined ? stringAttribute(lastTypeNode, 'name') : 'simple';
    const upgraded = upgradeV4Question(
      {
        price,
        typeName,
        typeParams: readV4TypeParams(node),
        atoms: readV4Atoms(scenarioNode, state, path),
      },
      params,
    );
    type = upgraded.type;
    params = [...upgraded.params];
  }

  return {
    id: state.newId(),
    price,
    type,
    info: readInfo(firstChild(node, 'info')),
    script: scriptNode === undefined ? null : readScript(scriptNode, state, path),
    params,
    ...readRightAndWrong(node),
  };
}

function readTheme(node: XmlNode, state: ConvertState, upgradeMode: boolean, path: string): Theme {
  const questionsNode = firstChild(node, 'questions');
  const questionNodes =
    questionsNode === undefined
      ? childElements(node, 'question')
      : childElements(questionsNode, 'question');
  return {
    id: state.newId(),
    name: stringAttribute(node, 'name'),
    info: readInfo(firstChild(node, 'info')),
    questions: questionNodes.map((question, index) =>
      readQuestion(question, state, upgradeMode, `${path}.q${index + 1}`),
    ),
  };
}

function readRound(node: XmlNode, state: ConvertState, upgradeMode: boolean, path: string): Round {
  // Round.cs:102-107 converts legacy types in every file, not only in v4.
  const type = upgradeV4RoundType(stringAttribute(node, 'type', 'standart'));
  const themesNode = firstChild(node, 'themes');
  const themeNodes =
    themesNode === undefined ? childElements(node, 'theme') : childElements(themesNode, 'theme');
  return {
    id: state.newId(),
    name: stringAttribute(node, 'name'),
    type,
    info: readInfo(firstChild(node, 'info')),
    themes: themeNodes.map((theme, index) =>
      readTheme(theme, state, upgradeMode, `${path}.t${index + 1}`),
    ),
  };
}

function readRounds(node: XmlNode, state: ConvertState, upgradeMode: boolean): Round[] {
  const rounds: Round[] = [];
  const push = (round: XmlNode): void => {
    rounds.push(readRound(round, state, upgradeMode, `r${rounds.length + 1}`));
  };
  for (const child of elementChildren(node)) {
    if (child.name === 'rounds') {
      for (const round of childElements(child, 'round')) {
        push(round);
      }
    } else if (child.name === 'round') {
      push(child);
    }
  }
  return rounds;
}

interface PackageExtras {
  readonly authorsXml?: XmlNode;
  readonly sourcesXml?: XmlNode;
}

/**
 * Map a parsed `content.xml` tree to the model. `Texts/authors.xml` and
 * `Texts/sources.xml` are appended to `global`, matching `SIDocument.Upgrade`
 * (`SIDocument.cs:335-355`).
 */
export function readPackageTree(
  root: XmlNode,
  newId: () => NodeId,
  extras: PackageExtras = {},
): { package: Package; warnings: XmlWarning[] } {
  const state: ConvertState = { newId, warnings: [] };

  const rawVersion = root.attributes.get('version');
  let upgradeMode = false;
  if (rawVersion !== undefined) {
    const version = rawVersion.trim() === '' ? Number.NaN : Number(rawVersion);
    if (!Number.isFinite(version)) {
      warn(state, '', '@version', 'a number', rawVersion);
    } else if (version > 5) {
      throw xmlError('siq.unsupportedVersion', `Package version ${rawVersion} is not supported`);
    } else {
      upgradeMode = version < 5;
    }
  }

  const globalNode = firstChild(root, 'global');
  const global = readGlobal(globalNode, state);
  const externalAuthors = extras.authorsXml === undefined ? [] : readAuthorsFile(extras.authorsXml);
  const externalSources =
    extras.sourcesXml === undefined
      ? []
      : readSourcesFile(extras.sourcesXml, state, global.sources.length);

  const pkg: Package = {
    id: newId(),
    name: stringAttribute(root, 'name'),
    version: 5,
    packageId: stringAttribute(root, 'id'),
    restriction: stringAttribute(root, 'restriction'),
    date: stringAttribute(root, 'date'),
    publisher: stringAttribute(root, 'publisher'),
    contactUri: stringAttribute(root, 'contactUri'),
    difficulty: intAttribute(root, 'difficulty', 5, state, '', ''),
    logo: stringAttribute(root, 'logo'),
    language: stringAttribute(root, 'language'),
    tags: readTags(root),
    global: {
      authors: [...global.authors, ...externalAuthors],
      sources: [...global.sources, ...externalSources],
    },
    info: readInfo(firstChild(root, 'info')),
    rounds: readRounds(root, state, upgradeMode),
    quality: false,
    media: { Images: [], Audio: [], Video: [], Html: [] },
    unknownEntries: [],
  };

  return { package: pkg, warnings: state.warnings };
}
