import type { MessageKey } from '../i18n/index.js';
import { plural, type Lang, type MessageParams } from '../i18n/lang.js';

type Translate = (key: MessageKey, params?: MessageParams) => string;

function pad(value: number): string {
  return String(value).padStart(2, '0');
}

/**
 * Compact journal time: "today, 00:51" / "yesterday, 18:20" for recent days,
 * otherwise "dd.mm.yyyy, hh:mm". Only the words for today/yesterday are
 * translated; the absolute date stays locale-neutral.
 */
export function formatRecoveryTime(
  value: string,
  today: string,
  yesterday: string,
  now: Date = new Date(),
): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) {
    return value;
  }
  const time = `${pad(date.getHours())}:${pad(date.getMinutes())}`;
  const startOfDay = (moment: Date): number =>
    new Date(moment.getFullYear(), moment.getMonth(), moment.getDate()).getTime();
  const days = Math.round((startOfDay(now) - startOfDay(date)) / 86_400_000);
  if (days === 0) {
    return `${today}, ${time}`;
  }
  if (days === 1) {
    return `${yesterday}, ${time}`;
  }
  return `${pad(date.getDate())}.${pad(date.getMonth() + 1)}.${date.getFullYear()}, ${time}`;
}

/** "1 правка" / "2 правки" / "5 правок" / "21 правка" (and EN one/many). */
export function recoveryChanges(t: Translate, lang: Lang, ops: number): string {
  return plural(lang, ops, {
    one: t('recoveryChangesOne', { n: ops }),
    few: t('recoveryChangesFew', { n: ops }),
    many: t('recoveryChangesMany', { n: ops }),
  });
}
