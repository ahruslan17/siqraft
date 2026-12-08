import { messagesEn, type Issue, type Severity } from '@siqraft/core';

/** JSON-safe validator finding with an English message (`D-10`, `INV-G3`). */
export interface IssueView {
  readonly code: string;
  readonly severity: Severity;
  readonly path: string;
  readonly message: string;
}

const templates: Readonly<Record<string, string>> = messagesEn;

function fillTemplate(template: string, params: Issue['params']): string {
  return template.replace(/\{(\w+)\}/gu, (match, key: string) => {
    const value = params[key];
    return value === undefined ? match : String(value);
  });
}

export function issueMessage(issue: Issue): string {
  const template = templates[issue.code];
  return template === undefined ? issue.code : fillTemplate(template, issue.params);
}

export function toIssueView(issue: Issue): IssueView {
  return {
    code: issue.code,
    severity: issue.severity,
    path: issue.path,
    message: issueMessage(issue),
  };
}

/** Stable identity of a finding, used to find errors introduced by an operation. */
export function issueKey(issue: Issue): string {
  return `${issue.code}\u0000${issue.path}\u0000${JSON.stringify(issue.params)}`;
}

/** Errors only: warnings do not block a save and are not reported as new breakage. */
export function newErrors(before: readonly Issue[], after: readonly Issue[]): Issue[] {
  const known = new Set(before.filter((issue) => issue.severity === 'error').map(issueKey));
  return after.filter((issue) => issue.severity === 'error' && !known.has(issueKey(issue)));
}
