import { existsSync } from 'node:fs';
import { mkdtemp, rm, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';

import { writePackage } from '@siqraft/core';
import { describe, expect, it } from 'vitest';

import { DocumentService, nodeFsAdapter, readCodecPart } from '../documents/index.js';
import { AgentBridge } from './index.js';

const uid = process.getuid?.() ?? 0;

/** The fallback directory and `sun_path` checks only exist on POSIX. */
describe.skipIf(process.platform === 'win32')('AgentBridge socket directory', () => {
  it('binds in a short fallback directory and removes the socket on close', async () => {
    const root = await mkdtemp(join(tmpdir(), 'siqraft-bridge-endpoint-'));
    const dataDir = join(root, 'n'.repeat(80));
    const documents = new DocumentService({
      fs: nodeFsAdapter,
      dataDir,
      codec: { read: readCodecPart, write: writePackage },
    });
    const handle = documents.newDoc('Long endpoint');
    const bridge = new AgentBridge({ dataDir, documents });

    try {
      const endpointPath = await bridge.start();
      const directory = dirname(endpointPath);
      const limit = process.platform === 'linux' ? 107 : 103;

      expect(Buffer.byteLength(endpointPath)).toBeLessThanOrEqual(limit);
      expect([join(tmpdir(), `siqraft-${uid}`), `/tmp/siqraft-${uid}`]).toContain(directory);
      expect((await stat(directory)).mode & 0o777).toBe(0o700);

      await bridge.close();
      expect(existsSync(endpointPath)).toBe(false);
    } finally {
      await bridge.close();
      await documents.close(handle.id);
      await rm(root, { recursive: true, force: true });
    }
  });
});
