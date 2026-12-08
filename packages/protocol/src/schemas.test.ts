import type { Issue } from '@siqraft/core';
import { describe, expect, it } from 'vitest';

import {
  AuthorSchema,
  Base64Schema,
  IssueSchema,
  JournalEntrySchema,
  OpCallSchema,
  QueryCallSchema,
  RpcErrorDataSchema,
} from './schemas.js';
import { createIssue, createJournalEntry } from './test-fixtures.js';

describe('OpCallSchema', () => {
  it('accepts an operation call', () => {
    expect(OpCallSchema.safeParse({ op: 'round.add', params: { name: 'Round' } }).success).toBe(
      true,
    );
  });

  it('rejects an empty operation name', () => {
    expect(OpCallSchema.safeParse({ op: '', params: {} }).success).toBe(false);
  });
});

describe('QueryCallSchema', () => {
  it('accepts a query call', () => {
    expect(QueryCallSchema.safeParse({ query: 'tree', params: { depth: 1 } }).success).toBe(true);
  });

  it('rejects an empty query name', () => {
    expect(QueryCallSchema.safeParse({ query: '', params: {} }).success).toBe(false);
  });
});

describe('AuthorSchema', () => {
  it('accepts all author forms', () => {
    for (const author of ['user', 'cli', 'agent:session-1']) {
      expect(AuthorSchema.safeParse(author).success, author).toBe(true);
    }
  });

  it('rejects an unknown author', () => {
    expect(AuthorSchema.safeParse('robot').success).toBe(false);
  });
});

describe('JournalEntrySchema', () => {
  it('accepts a journal entry', () => {
    expect(JournalEntrySchema.safeParse(createJournalEntry()).success).toBe(true);
  });

  it('rejects a negative sequence', () => {
    expect(JournalEntrySchema.safeParse({ ...createJournalEntry(), seq: -1 }).success).toBe(false);
  });

  it('keeps the optional group label', () => {
    const parsed = JournalEntrySchema.parse({
      ...createJournalEntry(),
      label: 'Сделай тему про Прагу',
    });
    expect(parsed.label).toBe('Сделай тему про Прагу');
    expect(JournalEntrySchema.parse(createJournalEntry()).label).toBeUndefined();
  });
});

describe('IssueSchema', () => {
  it('accepts a finding and keeps its parameters', () => {
    const parsed = IssueSchema.parse({ ...createIssue(), params: { count: 2, name: 'x' } });
    expect(parsed.params).toEqual({ count: 2, name: 'x' });
  });

  it('omits an absent nodeId instead of producing an undefined value', () => {
    const parsed = IssueSchema.parse(createIssue());
    expect(parsed).not.toHaveProperty('nodeId');
  });

  it('rejects an unknown severity', () => {
    expect(IssueSchema.safeParse({ ...createIssue(), severity: 'info' }).success).toBe(false);
  });
});

describe('Base64Schema', () => {
  it('rejects non-base64 text', () => {
    expect(Base64Schema.safeParse('not base64!').success).toBe(false);
  });
});

describe('RpcErrorDataSchema', () => {
  it('accepts an error with findings', () => {
    const issues: Issue[] = [createIssue()];
    expect(RpcErrorDataSchema.safeParse({ code: 'doc.hasErrors', issues }).success).toBe(true);
  });

  it('rejects an empty error code', () => {
    expect(RpcErrorDataSchema.safeParse({ code: '' }).success).toBe(false);
  });

  it('accepts Russian and English human text next to a code', () => {
    expect(
      RpcErrorDataSchema.safeParse({
        code: 'settings.keyRejected',
        messages: { ru: 'Ключ отклонён', en: 'Key rejected' },
      }).success,
    ).toBe(true);
  });

  it('rejects human text without both languages', () => {
    expect(
      RpcErrorDataSchema.safeParse({
        code: 'settings.keyRejected',
        messages: { ru: 'Ключ отклонён' },
      }).success,
    ).toBe(false);
  });
});
