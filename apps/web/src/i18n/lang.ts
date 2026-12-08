import type { MessageKey } from './ru.js';

export type Lang = 'ru' | 'en';

export type MessageParams = Record<string, string | number>;

/** Language codes accepted on the `lang` attribute and in localStorage. */
export const LANGS: readonly Lang[] = ['ru', 'en'];

export function isLang(value: string | null | undefined): value is Lang {
  return value === 'ru' || value === 'en';
}

/** Fills `{name}` placeholders; unknown placeholders stay untouched. */
export function formatMessage(template: string, params?: MessageParams): string {
  if (params === undefined) {
    return template;
  }
  return template.replace(/\{(\w+)\}/g, (match, name: string) => {
    const value = params[name];
    return value === undefined ? match : String(value);
  });
}

type CountKind = 'round' | 'theme' | 'question';

/** Russian plural rules for the noun forms stored as `<kind>One/Few/Many`. */
function ruForm(n: number): 'One' | 'Few' | 'Many' {
  const mod100 = Math.abs(n) % 100;
  const mod10 = mod100 % 10;
  if (mod100 >= 11 && mod100 <= 14) {
    return 'Many';
  }
  if (mod10 === 1) {
    return 'One';
  }
  if (mod10 >= 2 && mod10 <= 4) {
    return 'Few';
  }
  return 'Many';
}

export function countKey(lang: Lang, kind: CountKind, n: number): MessageKey {
  if (lang === 'en') {
    return `${kind}${n === 1 ? 'One' : 'Many'}` as MessageKey;
  }
  return `${kind}${ruForm(n)}` as MessageKey;
}

export interface PluralForms {
  readonly one: string;
  readonly few: string;
  readonly many: string;
}

/** Picks the RU/EN plural form for `n`; EN ignores `few`. */
export function plural(lang: Lang, n: number, forms: PluralForms): string {
  if (lang === 'en') {
    return n === 1 ? forms.one : forms.many;
  }
  const form = ruForm(n);
  return form === 'One' ? forms.one : form === 'Few' ? forms.few : forms.many;
}
