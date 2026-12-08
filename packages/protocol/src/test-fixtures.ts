import { createEmptyPackage, type Issue, type JournalEntry } from '@siqraft/core';

import type { OpenedDocument, PackageJson, Snapshot } from './package-json.js';

/** A minimal `PackageJson` that only differs from an empty core package by media bytes. */
export function createPackageJson(name = 'Test'): PackageJson {
  const pkg = createEmptyPackage(() => 'n1', name);
  return {
    id: pkg.id,
    name: pkg.name,
    version: pkg.version,
    packageId: pkg.packageId,
    restriction: pkg.restriction,
    date: pkg.date,
    publisher: pkg.publisher,
    contactUri: pkg.contactUri,
    difficulty: pkg.difficulty,
    logo: pkg.logo,
    language: pkg.language,
    tags: pkg.tags,
    global: pkg.global,
    info: pkg.info,
    rounds: pkg.rounds,
    quality: pkg.quality,
    media: {
      Images: [{ name: 'logo.png', size: 128 }],
      Audio: [],
      Video: [],
      Html: [],
    },
  };
}

export function createSnapshot(seq = 1): Snapshot {
  return { seq, package: createPackageJson() };
}

export function createOpenedDocument(docId = 'doc1'): OpenedDocument {
  return { docId, snapshot: createSnapshot() };
}

export function createIssue(): Issue {
  return {
    code: 'question.emptyText',
    severity: 'warning',
    path: 'r1.t1.q1',
    params: {},
  };
}

export function createJournalEntry(seq = 1): JournalEntry {
  return {
    seq,
    call: { op: 'round.add', params: {} },
    inverse: { op: 'round.remove', params: { round: { id: 'n2' } } },
    author: 'user',
    group: 'g1',
    changed: [{ id: 'n2' }],
  };
}
