import { xmlError } from './errors.js';

/**
 * v4 question/round input names (docs/format/content-xml.md §4, §9) whose
 * reading requires the upgrade implemented by ticket C03.
 */
export const V4_QUESTION_TYPES: ReadonlySet<string> = new Set([
  'auction',
  'cat',
  'bagcat',
  'sponsored',
  'withButton',
  'forYourself',
  'simple',
]);

export const V4_ROUND_TYPES: ReadonlySet<string> = new Set(['table', 'themeList']);

/**
 * Extension point for C03. C02 deliberately stops here when a v4 element is
 * encountered: reading v4 as if it were v5 would silently change the model.
 */
export function upgradeV4Question(path: string): never {
  throw xmlError('siq.v4NotImplemented', `v4 question at ${path} requires the C03 upgrade`);
}
