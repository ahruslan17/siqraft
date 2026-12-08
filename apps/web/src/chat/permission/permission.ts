import type { EventParams } from '@siqraft/protocol';

import type { PermissionOptionView, PermissionRequestView } from '../types.js';

/**
 * How long the dialog waits before it answers with a rejection itself. The
 * server owns the real timeout (A03, `DEFAULT_PERMISSION_TIMEOUT_MS`); the
 * protocol event carries no deadline, so the UI mirrors that default only to
 * show a countdown. A late answer for an already timed-out request is ignored
 * by the server.
 */
export const PERMISSION_TIMEOUT_MS = 60_000;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function optionalText(value: unknown): string | null {
  return typeof value === 'string' && value !== '' ? value : null;
}

/** Reads the first text block from an ACP `ToolCallContent[]`. */
function contentText(content: unknown): string | null {
  if (!Array.isArray(content)) {
    return null;
  }
  for (const item of content) {
    if (!isRecord(item) || item['type'] !== 'content' || !isRecord(item['content'])) {
      continue;
    }
    const block = item['content'];
    if (block['type'] === 'text') {
      const text = optionalText(block['text']);
      if (text !== null) {
        return text;
      }
    }
  }
  return null;
}

function argumentsText(rawInput: unknown): string | null {
  if (rawInput === undefined || rawInput === null) {
    return null;
  }
  try {
    const text = JSON.stringify(rawInput);
    return text.length > 400 ? `${text.slice(0, 397)}…` : text;
  } catch {
    return null;
  }
}

/** Flattens an `agent.permission` event into what the dialog renders. */
export function permissionRequestView(
  event: EventParams<'agent.permission'>,
  receivedAt: number,
): PermissionRequestView {
  const toolCall = isRecord(event.toolCall) ? event.toolCall : {};
  const title = optionalText(toolCall['title']);
  const kind = optionalText(toolCall['kind']);

  return {
    sessionId: event.sessionId,
    requestId: event.requestId,
    toolName: title ?? kind ?? event.requestId,
    argumentsText: argumentsText(toolCall['rawInput']),
    description: contentText(toolCall['content']),
    options: event.options,
    receivedAt,
  };
}

/** The option that refuses a request; closing the dialog answers with it. */
export function denyOption(
  options: readonly PermissionOptionView[],
): PermissionOptionView | undefined {
  return (
    options.find((option) => option.kind === 'reject_once') ??
    options.find((option) => option.kind === 'reject_always')
  );
}

/** The option used to replay an earlier "always allow" choice. */
export function allowOption(
  options: readonly PermissionOptionView[],
): PermissionOptionView | undefined {
  return (
    options.find((option) => option.kind === 'allow_always') ??
    options.find((option) => option.kind === 'allow_once')
  );
}

export function isAllow(option: PermissionOptionView): boolean {
  return option.kind === 'allow_once' || option.kind === 'allow_always';
}
