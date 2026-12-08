import { describe, expect, it } from 'vitest';

import { createTestPackage } from '../model/test-fixtures.js';
import { coreQueries, type PackageInfoResult } from './index.js';
import { createQueryTestPackage } from './test-fixtures.js';

function info(pkg: Parameters<typeof coreQueries.run>[0]): PackageInfoResult {
  return coreQueries.run(pkg, { query: 'package.info', params: {} }) as PackageInfoResult;
}

describe('package.info', () => {
  it('returns metadata and node counts for the model fixture', () => {
    const result = info(createTestPackage());

    expect(result.name).toBe('Fixture');
    expect(result.difficulty).toBe(7);
    expect(result.tags).toEqual(['demo']);
    expect(result.counts.rounds).toBe(2);
    expect(result.counts.themes).toBe(3);
    expect(result.counts.questions).toBe(4);
    expect(result.counts.bytes).toBe(0);
    expect(result.counts.media).toEqual({
      Images: { count: 0, bytes: 0 },
      Audio: { count: 0, bytes: 0 },
      Video: { count: 0, bytes: 0 },
      Html: { count: 0, bytes: 0 },
    });
  });

  it('counts media per category and in total', () => {
    const result = info(createQueryTestPackage());

    expect(result.counts.media).toEqual({
      Images: { count: 3, bytes: 60 },
      Audio: { count: 2, bytes: 90 },
      Video: { count: 1, bytes: 60 },
      Html: { count: 1, bytes: 70 },
    });
    expect(result.counts.bytes).toBe(280);
    expect(result.logo).toBe('logo.png');
  });
});
