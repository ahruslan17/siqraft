import { RequestError } from '@agentclientprotocol/sdk';
import { describe, expect, it } from 'vitest';

import { sanitizeAgentErrorMessage, toRpcError } from './backend.js';

describe('toRpcError', () => {
  it('forwards the ACP RequestError code and provider message (X25)', () => {
    const reply = toRpcError(
      new RequestError(
        -32000,
        'provider.invalid-request: this model does not support image input',
        { code: 'provider.invalid-request' },
      ),
    );

    expect(reply).toEqual({
      code: -32000,
      message: 'provider.invalid-request: this model does not support image input',
      data: { code: 'provider.invalid-request' },
    });
  });

  it('derives the provider code from the message and strips payloads and keys', () => {
    const payload = 'A'.repeat(400);
    const reply = toRpcError(
      new RequestError(
        -32603,
        'provider.invalid-request: bad image data:image/png;base64,' +
          `${payload} Authorization: Bearer sk-1234567890 oc_sk_abcdefghij ` +
          'api_key=topsecretvalue',
        {},
      ),
    );

    expect(reply.data).toEqual({ code: 'provider.invalid-request' });
    expect(reply.message).toContain('bad image');
    expect(reply.message).not.toContain(payload);
    expect(reply.message).not.toContain('sk-1234567890');
    expect(reply.message).not.toContain('oc_sk_abcdefghij');
    expect(reply.message).not.toContain('topsecretvalue');
  });

  it('uses a stable code when the agent sends no provider code', () => {
    const reply = toRpcError(new RequestError(-32000, 'Something went wrong', undefined));

    expect(reply).toEqual({
      code: -32000,
      message: 'Something went wrong',
      data: { code: 'agent.requestFailed' },
    });
  });

  it('keeps unknown exceptions internal', () => {
    expect(toRpcError(new Error('boom'))).toEqual({
      code: -32603,
      message: 'Internal error',
      data: { code: 'internal' },
    });
  });
});

describe('sanitizeAgentErrorMessage', () => {
  it('caps a long message and redacts a bare base64 run', () => {
    const base64 = 'B'.repeat(300);
    const text = sanitizeAgentErrorMessage(`bad ${base64} ${'x'.repeat(2000)}`);

    expect(text).not.toContain(base64);
    expect(text).toContain('<base64>');
    expect(text.length).toBeLessThanOrEqual(1_201);
  });
});
