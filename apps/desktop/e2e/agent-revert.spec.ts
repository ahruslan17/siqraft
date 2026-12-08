import { expect, test } from '@playwright/test';

import { FAKE_AGENT, launchP03App, screenshot } from './harness.ts';

interface DocList {
  readonly docs: readonly {
    readonly docId: string;
    readonly name: string;
    readonly dirty: boolean;
  }[];
}

interface SavedProfile {
  readonly profile: { readonly id: string };
}

interface StartedSession {
  readonly sessionId: string;
}

interface PromptResult {
  readonly stopReason: string;
}

interface JournalEntry {
  readonly author: string;
  readonly group: string;
  readonly call: { readonly op: string };
}

/** P03: a fake ACP turn adds a theme through MCP; the tree shows it and a revert removes it. */
test('fake agent turn → theme in tree → revert', async () => {
  const launched = await launchP03App();
  try {
    const { page, rpc } = launched;

    await page.getByRole('button', { name: 'New package' }).click();
    await expect(page.getByTestId('tree-panel')).toBeVisible();
    await page.getByTestId('tree-panel').getByRole('button', { name: 'Round' }).click();
    await expect(page.getByTestId('tree-round-r1')).toBeVisible();
    await screenshot(page, '05-agent-before.png');

    const listed = await rpc.request<DocList>('doc.list', {});
    const document = listed.docs[0];
    expect(document).toBeDefined();
    if (document === undefined) {
      return;
    }

    const saved = await rpc.request<SavedProfile>('agent.saveCustom', {
      name: 'P03 fake ACP',
      command: process.execPath,
      args: ['--experimental-strip-types', FAKE_AGENT],
    });
    const started = await rpc.request<StartedSession>('agent.start', {
      profileId: saved.profile.id,
      docId: document.docId,
    });

    const script = [
      `tool op_theme_add ${JSON.stringify({
        round: { path: 'r1' },
        name: 'Agent theme',
      })}`,
      'say Added the Agent theme',
      'end end_turn',
    ];
    const prompted = await rpc.request<PromptResult>('agent.prompt', {
      sessionId: started.sessionId,
      prompt: [{ type: 'text', text: `#script:${JSON.stringify(script)}` }],
    });
    expect(prompted.stopReason).toBe('end_turn');

    await expect(page.getByTestId('tree-panel')).toContainText('Agent theme');
    await screenshot(page, '06-agent-tree.png');

    const history = await rpc.request<readonly JournalEntry[]>('doc.history', {
      docId: document.docId,
    });
    const turn = history.find(
      (entry) => entry.author.startsWith('agent:') && entry.call.op === 'theme.add',
    );
    expect(turn, 'the agent turn should record one theme.add group').toBeDefined();
    if (turn === undefined) {
      return;
    }

    await rpc.request('doc.revertGroup', { docId: document.docId, group: turn.group });
    await expect(page.getByTestId('tree-panel')).not.toContainText('Agent theme');
    await screenshot(page, '07-agent-reverted.png');

    await rpc.request('agent.stop', { sessionId: started.sessionId });
  } finally {
    await launched.close();
  }
});
