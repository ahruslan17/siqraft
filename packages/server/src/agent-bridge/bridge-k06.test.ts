import { existsSync } from 'node:fs';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { writePackage } from '@siqraft/core';
import {
  BridgeCallError,
  MAX_BRIDGE_FRAME_BYTES,
  requestBridge,
  type BridgeApplyReport,
  type BridgeHistoryEntry,
  type BridgeIssue,
  type BridgeSaveReport,
} from '@siqraft/mcp';
import { afterEach, describe, expect, it } from 'vitest';

import { DocumentService, nodeFsAdapter, readCodecPart } from '../documents/index.js';
import { AgentBridge } from './index.js';

interface Harness {
  readonly directory: string;
  readonly documents: DocumentService;
  readonly bridge: AgentBridge;
  readonly docId: string;
  readonly token: string;
}

const open: Harness[] = [];

async function startHarness(): Promise<Harness> {
  const directory = await mkdtemp(join(tmpdir(), 'siqraft-k06-'));
  const documents = new DocumentService({
    fs: nodeFsAdapter,
    dataDir: join(directory, 'data'),
    codec: { read: readCodecPart, write: writePackage },
  });
  const handle = documents.newDoc('K06 package');
  const bridge = new AgentBridge({ dataDir: join(directory, 'data'), documents });
  await bridge.start();
  const harness: Harness = {
    directory,
    documents,
    bridge,
    docId: handle.id,
    token: bridge.issueToken('test', handle.id),
  };
  open.push(harness);
  return harness;
}

afterEach(async () => {
  while (open.length > 0) {
    const harness = open.pop();
    if (harness === undefined) {
      continue;
    }
    await harness.bridge.close();
    await harness.documents.close(harness.docId);
    await rm(harness.directory, { recursive: true, force: true });
  }
});

function client(harness: Harness): {
  readonly params: { readonly endpoint: string; readonly token: string };
  call<T>(method: string, params: unknown): Promise<T>;
} {
  const endpoint = harness.bridge.endpoint;
  if (endpoint === undefined) {
    throw new Error('Bridge is not started');
  }
  const params = { endpoint, token: harness.token };
  return {
    params,
    async call<T>(method: string, callParams: unknown): Promise<T> {
      return (await requestBridge(
        params,
        method as Parameters<typeof requestBridge>[1],
        callParams,
      )) as T;
    },
  };
}

describe('agent bridge K06 methods', () => {
  it('applies many calls atomically as one turn group', async () => {
    const harness = await startHarness();
    const live = client(harness);
    harness.bridge.beginTurn('test', 'turn-1', 'Build one theme');

    const report = await live.call<BridgeApplyReport>('applyMany', {
      calls: [
        { op: 'round.add', params: { name: 'Round One' } },
        { op: 'theme.add', params: { round: { path: 'r1' }, name: 'Theme A' } },
      ],
    });
    expect(report.changed.map((ref) => ref.path)).toEqual(['r1', 'r1.t1']);
    expect(report.steps?.[0]?.created).toMatchObject({ path: 'r1' });
    expect(report.steps?.[1]?.created).toMatchObject({ path: 'r1.t1' });

    const handle = harness.documents.get(harness.docId);
    // `applyMany` is one `batch` op, so the whole turn is one journal entry.
    expect(handle?.doc.entries().map((entry) => entry.group)).toEqual(['turn-1']);

    await expect(
      live.call('applyMany', {
        calls: [
          { op: 'round.add', params: { name: 'Round Two' } },
          { op: 'theme.add', params: { round: { path: 'r9' }, name: 'Broken' } },
        ],
      }),
    ).rejects.toBeInstanceOf(BridgeCallError);

    expect(handle?.doc.pkg.rounds.map((round) => round.name)).toEqual(['Round One']);
    harness.bridge.endTurn('test');
  });

  it('adds and reads media bytes', async () => {
    const harness = await startHarness();
    const live = client(harness);
    const bytes = new Uint8Array([137, 80, 78, 71, 1, 2, 3]);

    const added = await live.call<BridgeApplyReport>('mediaAdd', {
      category: 'Images',
      name: 'picture.png',
      bytes: Buffer.from(bytes).toString('base64'),
    });
    expect(added.created).toEqual({ category: 'Images', name: 'picture.png' });

    const read = await live.call<{ bytes: string }>('mediaGet', {
      category: 'Images',
      name: 'picture.png',
    });
    expect([...new Uint8Array(Buffer.from(read.bytes, 'base64'))]).toEqual([...bytes]);
  });

  it('carries a 1 MiB image and a 5 MB audio through one frame each', async () => {
    const harness = await startHarness();
    const live = client(harness);
    const image = new Uint8Array(1024 * 1024).fill(7);
    const audio = new Uint8Array(5 * 1024 * 1024).fill(9);

    const addedImage = await live.call<BridgeApplyReport>('mediaAdd', {
      category: 'Images',
      name: 'big.png',
      bytes: Buffer.from(image).toString('base64'),
    });
    expect(addedImage.created).toEqual({ category: 'Images', name: 'big.png' });

    const addedAudio = await live.call<BridgeApplyReport>('mediaAdd', {
      category: 'Audio',
      name: 'big.mp3',
      bytes: Buffer.from(audio).toString('base64'),
    });
    expect(addedAudio.created).toEqual({ category: 'Audio', name: 'big.mp3' });

    const handle = harness.documents.get(harness.docId);
    expect(handle?.doc.pkg.media.Images[0]?.size).toBe(image.length);
    expect(handle?.doc.pkg.media.Audio[0]?.size).toBe(audio.length);

    // The response frame is a ~7 MiB base64 string: the client buffers it in
    // chunks too, so a large mediaGet must round-trip unchanged.
    const read = await live.call<{ bytes: string }>('mediaGet', {
      category: 'Audio',
      name: 'big.mp3',
    });
    const roundTrip = Buffer.from(read.bytes, 'base64');
    expect(roundTrip.length).toBe(audio.length);
    expect(roundTrip.equals(Buffer.from(audio))).toBe(true);
  });

  it('refuses a frame above the limit and keeps serving', async () => {
    const harness = await startHarness();
    const live = client(harness);
    const oversized = 'x'.repeat(MAX_BRIDGE_FRAME_BYTES + 1);

    await expect(
      live.call('applyMany', {
        calls: [{ op: 'round.add', params: { name: oversized } }],
      }),
    ).rejects.toMatchObject({ code: 'request.tooLarge' });

    // The frame never reached the document, and the bridge accepts the next
    // connection: only the oversized socket was closed.
    expect(harness.documents.get(harness.docId)?.doc.pkg.rounds).toEqual([]);
    await expect(live.call('validate', {})).resolves.toBeInstanceOf(Array);
  });

  it('reports history and steps through undo, redo and revert', async () => {
    const harness = await startHarness();
    const live = client(harness);
    harness.bridge.beginTurn('test', 'turn-1', 'First turn');
    await live.call('applyMany', {
      calls: [{ op: 'round.add', params: { name: 'Round One' } }],
    });
    harness.bridge.endTurn('test');

    const history = await live.call<BridgeHistoryEntry[]>('history', {});
    expect(history).toHaveLength(1);
    expect(history[0]).toMatchObject({
      author: 'agent:test',
      group: 'turn-1',
      label: 'First turn',
    });
    expect(history[0]?.changed[0]?.path).toBe('r1');

    const undone = await live.call<{ changed: unknown[] }>('undo', {});
    expect(undone.changed).toHaveLength(1);
    const handle = harness.documents.get(harness.docId);
    expect(handle?.doc.pkg.rounds).toEqual([]);

    await live.call('redo', {});
    expect(handle?.doc.pkg.rounds.map((round) => round.name)).toEqual(['Round One']);

    await live.call('revert', { group: 'turn-1' });
    expect(handle?.doc.pkg.rounds).toEqual([]);
  });

  it('denies save without the user and writes only after confirmation', async () => {
    const harness = await startHarness();
    const live = client(harness);
    const target = join(harness.directory, 'saved.siq');
    harness.bridge.setConfirm(() => Promise.resolve(false));

    await expect(live.call('save', { path: target })).rejects.toMatchObject({
      code: 'save.denied',
    });
    expect(existsSync(target)).toBe(false);

    harness.bridge.setConfirm(() => Promise.resolve(true));
    const saved = await live.call<BridgeSaveReport>('save', { path: target, allowErrors: true });
    expect(saved).toMatchObject({ path: target, saved: true });
    expect(existsSync(target)).toBe(true);

    const issues = await live.call<BridgeIssue[]>('validate', {});
    expect(issues.map((issue) => issue.code)).toContain('package.noPlayableQuestions');
  });
});
