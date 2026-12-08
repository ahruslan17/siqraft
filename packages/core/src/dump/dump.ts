import { MEDIA_CATEGORIES, sha256Hex } from '../container/index.js';
import type { ContentItem, Info, Package, Param, Question, Round, Theme } from '../model/index.js';

/** `\r\n` and a lone `\r` become `\n` (docs/format/dump.md, "Общие правила"). */
function normalize(value: string): string {
  return value.replace(/\r\n?/g, '\n');
}

/** Ordinal (UTF-16 code unit) comparison, matching `StringComparer.Ordinal`. */
function ordinalCompare(left: string, right: string): number {
  if (left < right) {
    return -1;
  }
  return left > right ? 1 : 0;
}

function dumpInfo(info: Info): object {
  return {
    authors: info.authors.map(normalize),
    sources: info.sources.map(normalize),
    comments: normalize(info.comments),
    showmanComments: normalize(info.showmanComments),
  };
}

function dumpItem(item: ContentItem): object {
  return {
    type: normalize(item.type),
    value: normalize(item.value),
    isRef: item.isRef,
    placement: normalize(item.placement),
    durationMs: Math.floor(item.durationMs),
    waitForFinish: item.waitForFinish,
  };
}

function dumpParams(params: readonly Param[]): object[] {
  return params.map(dumpParam);
}

function dumpParam(param: Param): object {
  const base = { name: normalize(param.name) };
  switch (param.kind) {
    case 'content':
      return {
        ...base,
        kind: 'content',
        isRef: param.isRef,
        items: param.items.map(dumpItem),
      };
    case 'group':
      return {
        ...base,
        kind: 'group',
        isRef: param.isRef,
        params: dumpParams(param.params),
      };
    case 'numberSet':
      return {
        ...base,
        kind: 'numberSet',
        isRef: param.isRef,
        minimum: param.minimum,
        maximum: param.maximum,
        step: param.step,
      };
    case 'simple':
      return {
        ...base,
        kind: 'simple',
        isRef: param.isRef,
        value: normalize(param.value),
      };
  }
}

function dumpStep(step: { type: string; params: readonly Param[] }): object {
  return {
    type: normalize(step.type),
    params: dumpParams(step.params),
  };
}

function dumpQuestion(question: Question): object {
  return {
    price: question.price,
    type: normalize(question.type),
    info: dumpInfo(question.info),
    script: question.script === null ? null : question.script.map(dumpStep),
    params: dumpParams(question.params),
    right: question.right.map(normalize),
    wrong: question.wrong.map(normalize),
  };
}

function dumpTheme(theme: Theme): object {
  return {
    name: normalize(theme.name),
    info: dumpInfo(theme.info),
    questions: theme.questions.map(dumpQuestion),
  };
}

function dumpRound(round: Round): object {
  return {
    name: normalize(round.name),
    type: normalize(round.type),
    info: dumpInfo(round.info),
    themes: round.themes.map(dumpTheme),
  };
}

function dumpMedia(pkg: Package): object {
  const media: Record<string, object> = {};
  for (const category of MEDIA_CATEGORIES) {
    const entries = pkg.media[category]
      .map((entry) => {
        const data = entry.data();
        return { name: normalize(entry.name), sha256: sha256Hex(data), size: data.byteLength };
      })
      .sort((left, right) => ordinalCompare(left.name, right.name));
    media[category] = entries;
  }
  return media;
}

function dumpRoot(pkg: Package): object {
  return {
    format: 'siqraft-dump/1',
    package: {
      name: normalize(pkg.name),
      version: pkg.version,
      id: normalize(pkg.packageId),
      restriction: normalize(pkg.restriction),
      date: normalize(pkg.date),
      publisher: normalize(pkg.publisher),
      contactUri: normalize(pkg.contactUri),
      difficulty: pkg.difficulty,
      logo: normalize(pkg.logo),
      language: normalize(pkg.language),
      tags: pkg.tags.map(normalize),
      global: {
        authors: pkg.global.authors.map((author) => ({
          id: normalize(author.id),
          name: normalize(author.name),
          secondName: normalize(author.secondName),
          surname: normalize(author.surname),
          country: normalize(author.country),
          city: normalize(author.city),
        })),
        sources: pkg.global.sources.map((source) => ({
          id: normalize(source.id),
          author: normalize(source.author),
          title: normalize(source.title),
          year: source.year,
          publish: normalize(source.publish),
          city: normalize(source.city),
        })),
      },
      info: dumpInfo(pkg.info),
      rounds: pkg.rounds.map(dumpRound),
    },
    quality: pkg.quality,
    media: dumpMedia(pkg),
  };
}

const ASTRAL = /[\u{10000}-\u{10ffff}]/gu;

/**
 * `System.Text.Json` with `UnsafeRelaxedJsonEscaping` still writes characters
 * outside the BMP as two `\uXXXX` surrogate escapes, while `JSON.stringify`
 * emits them literally. The dump is compared as a string (docs/format/dump.md),
 * so the core output must escape them the same way.
 */
function escapeAstral(json: string): string {
  return json.replace(ASTRAL, (char) => {
    const codePoint = char.codePointAt(0) ?? 0;
    const high = Math.floor((codePoint - 0x10000) / 0x400) + 0xd800;
    const low = ((codePoint - 0x10000) % 0x400) + 0xdc00;
    const hex = (value: number): string => value.toString(16).toUpperCase().padStart(4, '0');
    return `\\u${hex(high)}\\u${hex(low)}`;
  });
}

/**
 * Canonical JSON dump of a package, byte-compatible with `oracle dump`
 * (docs/format/dump.md). Key order, string newline normalization, effective
 * placement, media hashes and rounding all follow that document.
 */
export function dumpPackage(pkg: Package): string {
  return `${escapeAstral(JSON.stringify(dumpRoot(pkg), null, 2))}\n`;
}
