import { describe, expect, it } from 'vitest';

import { PackageJsonSchema, type PackageJson } from './package-json.js';
import { createPackageJson } from './test-fixtures.js';

describe('PackageJsonSchema', () => {
  it('parses the model without functions and bytes', () => {
    const parsed = PackageJsonSchema.parse(createPackageJson());
    expect(parsed.media).toEqual({
      Images: [{ name: 'logo.png', size: 128 }],
      Audio: [],
      Video: [],
      Html: [],
    });
    expect(parsed).not.toHaveProperty('unknownEntries');
  });

  it('rejects unknown model fields', () => {
    const value = { ...createPackageJson(), smuggled: true };
    expect(PackageJsonSchema.safeParse(value).success).toBe(false);
  });

  it('rejects a missing media category', () => {
    const value = createPackageJson();
    const media = { ...value.media, Audio: undefined };
    expect(PackageJsonSchema.safeParse({ ...value, media }).success).toBe(false);
  });

  it('rejects media bytes and negative sizes', () => {
    const value = createPackageJson();
    expect(
      PackageJsonSchema.safeParse({
        ...value,
        media: { ...value.media, Images: [{ name: 'logo.png', size: 128, data: 'x' }] },
      }).success,
    ).toBe(false);
    expect(
      PackageJsonSchema.safeParse({
        ...value,
        media: { ...value.media, Images: [{ name: 'logo.png', size: -1 }] },
      }).success,
    ).toBe(false);
  });

  it('stays assignable to the core model type', () => {
    // The annotation on `PackageJsonSchema` is the compile-time drift guard:
    // a field missing from the schema breaks the `PackageJson` assignment.
    const parsed: PackageJson = PackageJsonSchema.parse(createPackageJson());
    expect(parsed.name).toBe('Test');
  });
});
