import type { Severity } from './types.js';

export interface Rule {
  code: string;
  /** `dynamic` means the severity depends on `package.quality`. */
  severity: Severity | 'dynamic';
  description: string;
}

/**
 * Every validator code, in the order of docs/format/game-rules.md §8 followed
 * by the C08 additions. Issue order is independent of this table: results are
 * sorted by document position, then by code.
 */
export const RULES = [
  {
    code: 'question.unsupportedType',
    severity: 'error',
    description: 'Question type has no script and the engine will skip the question.',
  },
  {
    code: 'media.missing',
    severity: 'error',
    description: 'A reference points to a media file that is not in the package.',
  },
  {
    code: 'media.externalWithQuality',
    severity: 'error',
    description: 'A package with quality control contains an external media link.',
  },
  {
    code: 'media.badExtension',
    severity: 'dynamic',
    description: 'Media extension is not allowed by SIPackages Quality.cs.',
  },
  {
    code: 'media.tooLarge',
    severity: 'dynamic',
    description: 'Media file exceeds the recommended size for its category.',
  },
  {
    code: 'package.tooLargeOnline',
    severity: 'error',
    description: 'Package exceeds the default SIGame Online size limit.',
  },
  {
    code: 'round.unknownType',
    severity: 'error',
    description: 'Round type is neither standart nor final.',
  },
  {
    code: 'final.themeUnplayable',
    severity: 'error',
    description: 'Final theme has an empty name or no questions.',
  },
  {
    code: 'final.extraQuestions',
    severity: 'warning',
    description: 'Final theme has more than one question; only the first is played.',
  },
  {
    code: 'package.noPlayableQuestions',
    severity: 'error',
    description: 'Package has no question with a price other than -1.',
  },
  {
    code: 'question.emptySlot',
    severity: 'warning',
    description: 'Question price is -1: the slot is empty and is not played.',
  },
  {
    code: 'question.nonPositivePrice',
    severity: 'warning',
    description: 'Normal-round question has price 0 or below -1.',
  },
  {
    code: 'question.noRightAnswer',
    severity: 'warning',
    description: 'All right answers are empty.',
  },
  {
    code: 'answer.selectTooFewOptions',
    severity: 'error',
    description: 'Select answer type requires at least two options.',
  },
  {
    code: 'answer.emptyContent',
    severity: 'warning',
    description: 'Answer content param exists but is empty, so the game shows no right answer.',
  },
  {
    code: 'theme.empty',
    severity: 'warning',
    description: 'Normal-round theme has no questions.',
  },
  {
    code: 'theme.duplicatePrice',
    severity: 'warning',
    description: 'Theme contains more than one question with the same price.',
  },
  {
    code: 'limits.exceeded',
    severity: 'warning',
    description: 'PackageLimits count or text-length limit is exceeded.',
  },
  {
    code: 'xml.badValue',
    severity: 'warning',
    description: 'A broken bool, int or TimeSpan value was read as a default.',
  },
  {
    code: 'package.unpackedTooLarge',
    severity: 'warning',
    description:
      'Unpacked size exceeds the SIContentService extraction limit (2× the 100 MB package limit).',
  },
  {
    code: 'media.duplicateEntry',
    severity: 'warning',
    description: 'Archive contains duplicate media entries; the last one wins.',
  },
  {
    code: 'entry.unsafeName',
    severity: 'warning',
    description: 'Archive entry has an unsafe name and is kept as unknown.',
  },
  {
    code: 'entry.nested',
    severity: 'warning',
    description: 'Archive entry is nested inside a media category and is kept as unknown.',
  },
  {
    code: 'media.unused',
    severity: 'warning',
    description: 'Media file is not referenced from content.xml.',
  },
  {
    code: 'media.badName',
    severity: 'error',
    description: 'Media name contains %, /, \\ or control characters.',
  },
  {
    code: 'question.scriptStepTyped',
    severity: 'warning',
    description: 'Question script has a step type that SIPackages 7.13 reads with data loss.',
  },
] as const satisfies readonly Rule[];

export type ValidationCode = (typeof RULES)[number]['code'];

export const RULES_BY_CODE: ReadonlyMap<string, Rule> = new Map(
  RULES.map((rule) => [rule.code, rule]),
);
