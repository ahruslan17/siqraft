import { describe, expect, it } from 'vitest';

import { modelLabel } from './model-label.js';

describe('modelLabel', () => {
  it('drops the provider prefix from an OpenCode option name', () => {
    expect(
      modelLabel({ id: 'opencode-go/kimi-k3', name: 'OpenCode Go / Kimi K3' }, 'OpenCode Go'),
    ).toBe('Kimi K3');
    expect(modelLabel({ id: 'opencode/gpt-6', name: 'OpenCode / GPT-6' }, 'OpenCode')).toBe(
      'GPT-6',
    );
  });

  it('formats a raw model id like the pre-session fallback', () => {
    expect(
      modelLabel({ id: 'siqraft/deepseek-v4-pro', name: 'Свой API / deepseek-v4-pro' }, 'Свой API'),
    ).toBe('Deepseek V4 Pro');
    expect(modelLabel({ id: 'siqraft/qwen-local', name: 'qwen-local' }, 'Свой API')).toBe(
      'Qwen Local',
    );
  });

  it('keeps a human name that is not the id', () => {
    expect(modelLabel({ id: 'siqraft/qwen', name: 'Qwen' }, 'Свой API')).toBe('Qwen');
  });
});
