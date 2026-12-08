import type * as acp from '@agentclientprotocol/sdk';
import { describe, expect, it } from 'vitest';

import { modelSelection } from './models.js';

function select(options: unknown, currentValue = 'opencode-go/kimi-k3'): acp.SessionConfigOption {
  return {
    id: 'model',
    name: 'Model',
    category: 'model',
    type: 'select',
    currentValue,
    options,
  } as unknown as acp.SessionConfigOption;
}

describe('modelSelection', () => {
  it('keeps the provider groups OpenCode already sends', () => {
    const result = modelSelection([
      select([
        {
          group: 'opencode-go',
          name: 'OpenCode Go',
          options: [{ value: 'opencode-go/kimi-k3', name: 'Kimi K3' }],
        },
        {
          group: 'opencode',
          name: 'OpenCode',
          options: [{ value: 'opencode/gpt-6', name: 'GPT-6' }],
        },
        {
          group: 'siqraft',
          name: 'Свой API',
          options: [{ value: 'siqraft/alpha', name: 'Alpha' }],
        },
      ]),
    ]);

    expect(result.selected).toBe('opencode-go/kimi-k3');
    expect(result.groups.map((group) => group.name)).toEqual([
      'OpenCode Go',
      'OpenCode',
      'Свой API',
    ]);
  });

  it('groups a flat option list by the provider prefix', () => {
    const result = modelSelection([
      select(
        [
          { value: 'opencode-go/kimi-k3', name: 'Kimi K3' },
          { value: 'opencode/gpt-6', name: 'GPT-6' },
          { value: 'siqraft/alpha', name: 'Alpha' },
          { value: 'other/model', name: 'Other' },
        ],
        'siqraft/alpha',
      ),
    ]);

    expect(result.groups).toEqual([
      {
        id: 'opencode-go',
        name: 'OpenCode Go',
        models: [{ id: 'opencode-go/kimi-k3', name: 'Kimi K3' }],
      },
      {
        id: 'opencode',
        name: 'OpenCode',
        models: [{ id: 'opencode/gpt-6', name: 'GPT-6' }],
      },
      {
        id: 'siqraft',
        name: 'Свой API',
        models: [{ id: 'siqraft/alpha', name: 'Alpha' }],
      },
      {
        id: 'other',
        name: 'other',
        models: [{ id: 'other/model', name: 'Other' }],
      },
    ]);
    expect(result.selected).toBe('siqraft/alpha');
  });

  it('returns no groups when the agent has no model option', () => {
    expect(modelSelection(undefined)).toEqual({ groups: [] });
    expect(
      modelSelection([{ id: 'mode', name: 'Mode', type: 'boolean' } as acp.SessionConfigOption]),
    ).toEqual({
      groups: [],
    });
  });
});
