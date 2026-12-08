import { messagesEn, messagesRu, type Issue } from '@siqraft/core';

import { formatMessage, type Lang } from './lang.js';

/** Localised validator message; the tables belong to core, not to the UI. */
export function formatIssue(lang: Lang, issue: Issue): string {
  const table = lang === 'ru' ? messagesRu : messagesEn;
  const template = table[issue.code as keyof typeof table] ?? issue.code;
  return formatMessage(template, issue.params);
}
