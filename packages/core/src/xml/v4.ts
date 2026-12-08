import type { ContentItem, Param } from '../model/index.js';

/**
 * Question/round names converted by SIPackages regardless of the package
 * version (docs/format/content-xml.md §4, §9). The actual v4→v5 upgrade runs
 * only for `version < 5` or when v4 elements are present (ticket C03).
 */
export const LEGACY_TYPE_ALIASES: ReadonlyMap<string, string> = new Map([
  // Question.cs:230-235 (`ConvertType`).
  ['withButton', 'simple'],
  ['forYourself', 'noRisk'],
]);

/** Round.cs:102-107 (`ConvertType`). Applied to every file, v4 or v5. */
export function upgradeV4RoundType(type: string): string {
  if (type === 'table') {
    return 'standart';
  }
  if (type === 'themeList') {
    return 'final';
  }
  return type;
}

/** Question.cs:230-235 (`ConvertType`), applied to `question@type` on every read. */
export function convertQuestionTypeAlias(type: string): string {
  return LEGACY_TYPE_ALIASES.get(type) ?? type;
}

export interface V4TypeParam {
  readonly name: string;
  readonly value: string;
}

export interface V4Atom {
  /** `atom@type`; Atom.cs:14 defaults to `text`. */
  readonly type: string;
  /** `atom@time` in seconds; Atom.cs:17 defaults to `0`. */
  readonly timeSeconds: number;
  readonly text: string;
}

export interface V4QuestionInput {
  readonly price: number;
  /** Legacy `<type name>` value, or a legacy `question@type`; resolved by the caller. */
  readonly typeName: string;
  readonly typeParams: readonly V4TypeParam[];
  readonly atoms: readonly V4Atom[];
}

export interface V4QuestionUpgrade {
  readonly type: string;
  readonly params: readonly Param[];
}

export interface LegacyNumberSet {
  readonly minimum: number;
  readonly maximum: number;
  readonly step: number;
}

const LEGACY_NUMBER_SET = /\[(\d+);(\d+)\](?:\/(\d+))?/;

/**
 * `NumberSetTypeConverter.ParseNumberSet` (TypeConverters/NumberSetTypeConverter.cs:40-72):
 * a single integer, `[min;max]` or `[min;max]/step`; anything else is an empty set.
 */
export function parseLegacyNumberSet(raw: string): LegacyNumberSet {
  const trimmed = raw.trim();
  const single = /^[+-]?\d+$/.test(trimmed) ? Number(trimmed) : Number.NaN;
  if (Number.isInteger(single) && single >= -2_147_483_648 && single <= 2_147_483_647) {
    return { minimum: single, maximum: single, step: 0 };
  }

  const match = LEGACY_NUMBER_SET.exec(raw);
  if (match === null) {
    return { minimum: 0, maximum: 0, step: 0 };
  }

  const minimum = Number(match[1]);
  const maximum = Number(match[2]);
  const stepRaw = match[3];
  return {
    minimum,
    maximum,
    step: stepRaw === undefined ? maximum - minimum : Number(stepRaw),
  };
}

function firstTypeParam(params: readonly V4TypeParam[], name: string): string | undefined {
  return params.find((param) => param.name === name)?.value;
}

function simpleParam(name: string, value: string): Param {
  return { name, isRef: false, kind: 'simple', value };
}

function contentParam(name: string, items: readonly ContentItem[]): Param {
  return { name, isRef: false, kind: 'content', items };
}

function numberSetParam(name: string, set: LegacyNumberSet): Param {
  return { name, isRef: false, kind: 'numberSet', ...set };
}

/** `Parameters[name] = value` of a .NET Dictionary: replace in place, else append. */
function setParam(params: Param[], param: Param): void {
  const index = params.findIndex((existing) => existing.name === param.name);
  if (index === -1) {
    params.push(param);
  } else {
    params[index] = param;
  }
}

/** Question.cs:446-460 (`GetContentType`). */
function atomContentType(type: string): string {
  if (type === 'say') {
    return 'text';
  }
  if (type === 'voice') {
    return 'audio';
  }
  return type;
}

/** Question.cs:452-460 (`GetPlacement`). */
function atomPlacement(type: string): string {
  if (type === 'say') {
    return 'replic';
  }
  if (type === 'voice') {
    return 'background';
  }
  return 'screen';
}

/** Question.cs:426-437: `atom@time` seconds, `@файл` references and `IsLink`. */
function atomContentItem(atom: V4Atom): ContentItem {
  // Atom.cs:25: a link is a non-empty text starting with `@`.
  const isRef = atom.text.length > 0 && atom.text[0] === '@';
  return {
    type: atomContentType(atom.type),
    // LinkExtensions.cs:14-36 (`ExtractLink` with useTail = false).
    value: isRef ? atom.text.slice(1) : atom.text,
    isRef,
    placement: atomPlacement(atom.type),
    durationMs: atom.timeSeconds !== -1 ? atom.timeSeconds * 1000 : 0,
    waitForFinish: atom.timeSeconds !== -1,
  };
}

/**
 * Port of `Question.Upgrade` (src/Common/SIPackages/Question.cs:318-460) plus
 * `ConvertType` (`Question.cs:230-235`). Upgrades a v4 question to the v5 model,
 * keeping any already-read `<params>` (upgrade runs after reading them, just as
 * SIPackages fills `Parameters` before `Upgrade`).
 */
export function upgradeV4Question(
  input: V4QuestionInput,
  existingParams: readonly Param[] = [],
): V4QuestionUpgrade {
  const params: Param[] = [...existingParams];

  // Question.cs:320-324: an empty (`price="-1"`) question gets the default type
  // and no generated parameters.
  if (input.price === -1) {
    return { type: '', params };
  }

  const legacyType = convertQuestionTypeAlias(input.typeName);
  let type: string;

  switch (legacyType) {
    case 'auction':
      // Question.cs:326-330.
      type = 'stake';
      break;

    case 'sponsored':
      // Question.cs:332-336.
      type = 'noRisk';
      break;

    case 'bagcat':
    case 'cat': {
      // Question.cs:338-389.
      const theme = firstTypeParam(input.typeParams, 'theme') ?? '';
      const cost = firstTypeParam(input.typeParams, 'cost') ?? '';
      const knows =
        legacyType === 'bagcat' ? (firstTypeParam(input.typeParams, 'knows') ?? 'after') : 'after';
      const canGiveSelf =
        legacyType === 'bagcat' ? (firstTypeParam(input.typeParams, 'self') ?? 'false') : 'false';
      const selectionMode = canGiveSelf === 'true' ? 'any' : 'exceptCurrent';
      const numberSet = parseLegacyNumberSet(cost);

      if (knows === 'never') {
        type = 'secretNoQuestion';
        setParam(params, numberSetParam('price', numberSet));
        setParam(params, simpleParam('selectionMode', selectionMode));
        // Question.cs:360-370 returns before the scenario is converted.
        return { type, params };
      }

      type = knows === 'before' ? 'secretPublicPrice' : 'secret';
      setParam(params, simpleParam('theme', theme));
      setParam(params, numberSetParam('price', numberSet));
      setParam(params, simpleParam('selectionMode', selectionMode));
      break;
    }

    case 'simple':
      // Question.cs:391-393.
      type = '';
      break;

    default:
      // Question.cs:395-403: a custom type keeps its name and copies its params.
      type = legacyType;
      for (const param of input.typeParams) {
        setParam(params, simpleParam(param.name, param.value));
      }
      break;
  }

  // Question.cs:406-442: scenario -> `question`, everything after the first
  // `marker` atom -> `answer`.
  const questionItems: ContentItem[] = [];
  const answerItems: ContentItem[] = [];
  let currentItems = questionItems;
  let useMarker = false;

  for (const atom of input.atoms) {
    if (atom.type === 'marker') {
      if (useMarker) {
        continue;
      }
      useMarker = true;
      currentItems = answerItems;
      continue;
    }
    currentItems.push(atomContentItem(atom));
  }

  setParam(params, contentParam('question', questionItems));
  if (useMarker && answerItems.length > 0) {
    setParam(params, contentParam('answer', answerItems));
  }

  return { type, params };
}
