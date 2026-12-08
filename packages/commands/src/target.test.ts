import { fileURLToPath } from 'node:url';

import { describe, expect, it } from 'vitest';

import { FileBackend } from './backend.js';
import { CommandError } from './errors.js';
import { commandNodeRef, nearestPaths } from './target.js';

const FIXTURE = fileURLToPath(new URL('../../../fixtures/si/test.siq', import.meta.url));

describe('command target helpers', () => {
  it('suggests the closest existing paths', () => {
    const backend = FileBackend.open({ file: FIXTURE });
    expect(nearestPaths(backend.pkg, 'r9')).toContain('r1');
    expect(nearestPaths(backend.pkg, 'r1.t9')).toContain('r1.t1');
  });

  it('maps #id references and resolves plain paths', () => {
    const backend = FileBackend.open({ file: FIXTURE });
    expect(commandNodeRef(backend.pkg, '#n42')).toEqual({ id: 'n42' });
    expect(commandNodeRef(backend.pkg, 'r1.t1.q1')).toEqual({ path: 'r1.t1.q1' });
  });

  it('rejects #id when ids do not survive across calls', () => {
    const backend = FileBackend.open({ file: FIXTURE });
    expect(() => commandNodeRef(backend.pkg, '#n42', false, 'show')).toThrow(
      expect.objectContaining({ code: 'ref.idSessionOnly' }),
    );
  });

  it('fails final when the package has no final round', () => {
    const backend = FileBackend.open({ file: FIXTURE });
    expect(() => commandNodeRef(backend.pkg, 'final')).toThrow(CommandError);
  });
});
