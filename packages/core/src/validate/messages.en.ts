import type { ValidationCode } from './rules.js';

/**
 * English message templates. Placeholders use `{param}` and are filled from
 * `Issue.params`; the same keys are used by the Russian table.
 */
export const messagesEn: Record<ValidationCode, string> = {
  'question.unsupportedType':
    'Unknown question type "{type}" without a script: the game will skip this question.',
  'media.missing': 'File "{name}" in category {category} is not present in the package.',
  'media.externalWithQuality':
    'External link "{value}" is forbidden in a package with quality control.',
  'media.badExtension': 'File "{name}" ({category}) has a disallowed extension "{extension}".',
  'media.tooLarge': 'File "{name}" is {size} bytes; the recommended maximum is {limit}.',
  'package.tooLargeOnline':
    'Package size {size} bytes exceeds the SIGame Online limit of {limit} bytes.',
  'round.unknownType': 'Unknown round type "{type}": default rules will be used.',
  'final.themeUnplayable':
    'Final theme "{name}" is not playable: the name is empty or there are no questions.',
  'final.extraQuestions': 'Final theme has {count} questions; only the first one is played.',
  'package.noPlayableQuestions': 'Package has no question with a price other than -1.',
  'question.emptySlot': 'Empty slot: price is -1 and the question is not played.',
  'question.nonPositivePrice': 'Question price {price} may produce an unexpected stake range.',
  'question.noRightAnswer': 'All right answers are empty.',
  'answer.selectTooFewOptions': 'Select answer type needs at least two options; found {count}.',
  'answer.emptyContent': 'Answer parameter is empty: the game will not show the correct answer.',
  'theme.empty': 'Theme has no questions.',
  'theme.duplicatePrice': 'Price {price} occurs more than once in the theme ({count}).',
  'limits.exceeded': 'Limit "{kind}" is exceeded: {actual} with a maximum of {limit}.',
  'xml.badValue': 'Invalid XML value at {path}; it was read as the default.',
  'package.unpackedTooLarge':
    'Unpacked size {unpacked} exceeds the SIContentService extraction limit ({limit}).',
  'media.duplicateEntry': 'Duplicate entry "{entry}": the last one in the archive wins.',
  'entry.unsafeName': 'Unsafe entry name "{entry}".',
  'entry.nested': 'Nested entry "{entry}" will be treated as unknown.',
  'media.unused': 'File "{name}" in category {category} is not used.',
  'media.badName': 'Invalid file name "{name}": it contains %, /, \\ or control characters.',
  'question.scriptStepTyped':
    'Question script has a "{type}" step: SIGame 7.13 will read the package with losses after this question.',
};
