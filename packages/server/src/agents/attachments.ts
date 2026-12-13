import { mkdir, readdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

import type * as acp from '@agentclientprotocol/sdk';
import {
  AGENT_ATTACHMENT_MIME_TYPES,
  MAX_AGENT_ATTACHMENT_BYTES,
  MAX_AGENT_ATTACHMENTS,
  type AgentAttachment,
} from '@siqraft/protocol';

import { AgentError } from './errors.js';

/** One attachment already written to the session folder. */
export interface SavedAttachment {
  /** Absolute path inside `<sessionDir>/attachments/`. */
  readonly path: string;
  /** Original client name, kept for the prompt hint and the journal label. */
  readonly sourceName: string;
  readonly mimeType: AgentAttachment['mimeType'];
  readonly bytes: number;
  /** ACP image block payload; never logged and never used in labels. */
  readonly base64: string;
}

const ATTACHMENTS_DIR = 'attachments';
const MAX_SLUG_LENGTH = 80;

/** `NN-slug.ext` as written by `saveAttachments`. */
const ATTACHMENT_FILE = /^(\d+)-/u;

const EXTENSIONS: Readonly<Record<AgentAttachment['mimeType'], string>> = {
  'image/png': 'png',
  'image/jpeg': 'jpg',
  'image/webp': 'webp',
  'image/gif': 'gif',
};

const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

function isAttachmentMime(value: string): value is AgentAttachment['mimeType'] {
  return (AGENT_ATTACHMENT_MIME_TYPES as readonly string[]).includes(value);
}

/** Magic bytes must match the declared mime; the extension alone proves nothing. */
function hasMagicBytes(bytes: Buffer, mimeType: AgentAttachment['mimeType']): boolean {
  switch (mimeType) {
    case 'image/png':
      return bytes.length >= PNG_SIGNATURE.length && bytes.subarray(0, 8).equals(PNG_SIGNATURE);
    case 'image/jpeg':
      return bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
    case 'image/gif': {
      const header = bytes.subarray(0, 6).toString('latin1');
      return header === 'GIF87a' || header === 'GIF89a';
    }
    case 'image/webp':
      return (
        bytes.length >= 12 &&
        bytes.subarray(0, 4).toString('latin1') === 'RIFF' &&
        bytes.subarray(8, 12).toString('latin1') === 'WEBP'
      );
  }
}

/** Last path segment of a client name; browsers normally send a bare name. */
function baseName(name: string): string {
  const segment = name.slice(Math.max(name.lastIndexOf('/'), name.lastIndexOf('\\')) + 1);
  return segment.trim() === '' ? name.trim() : segment.trim();
}

/** `photo.png` → `photo`; keeps only `[A-Za-z0-9._-]`, capped at 80 characters. */
function slugOf(name: string): string {
  const segment = baseName(name);
  const dot = segment.lastIndexOf('.');
  const stem = dot > 0 ? segment.slice(0, dot) : segment;
  const slug = stem
    .replace(/[^A-Za-z0-9._-]+/gu, '-')
    .replace(/^[._-]+|[._-]+$/gu, '')
    .slice(0, MAX_SLUG_LENGTH);
  return slug === '' ? 'image' : slug;
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) {
    return `${String(bytes)} Б`;
  }
  return `${String(Math.max(1, Math.round(bytes / 1024)))} КиБ`;
}

function rejected(name: string, reason: string): AgentError {
  // The name is the only attachment field that may appear in an error: base64
  // bytes must never reach the UI or the session log (X23).
  return new AgentError('agent.attachmentRejected', `Attachment "${name}": ${reason}`);
}

/**
 * Validates a batch before anything is written. Rejections carry the file name
 * and a reason, never the payload.
 */
function checkAttachments(attachments: readonly AgentAttachment[]): Buffer[] {
  if (attachments.length > MAX_AGENT_ATTACHMENTS) {
    throw new AgentError(
      'agent.attachmentRejected',
      `Too many attachments: ${String(attachments.length)} of ${String(MAX_AGENT_ATTACHMENTS)} allowed`,
    );
  }

  return attachments.map((attachment, index) => {
    const name = attachment.name.trim();
    if (name === '') {
      throw new AgentError(
        'agent.attachmentRejected',
        `Attachment ${String(index + 1)}: empty file name`,
      );
    }
    if (!isAttachmentMime(attachment.mimeType)) {
      throw rejected(name, `unsupported image type ${String(attachment.mimeType)}`);
    }

    const bytes = Buffer.from(attachment.base64, 'base64');
    if (bytes.length === 0) {
      throw rejected(name, 'empty file');
    }
    if (bytes.length > MAX_AGENT_ATTACHMENT_BYTES) {
      throw rejected(
        name,
        `${formatBytes(bytes.length)} exceeds the ${formatBytes(MAX_AGENT_ATTACHMENT_BYTES)} limit`,
      );
    }
    if (!hasMagicBytes(bytes, attachment.mimeType)) {
      throw rejected(name, `bytes are not a valid ${attachment.mimeType}`);
    }
    return bytes;
  });
}

/** A missing `attachments` folder is an empty one, not an error. */
function isMissingDirectory(error: unknown): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    'code' in error &&
    (error as { readonly code?: unknown }).code === 'ENOENT'
  );
}

/**
 * X37: the highest number already used in `<sessionDir>/attachments`; 0 when
 * the folder is missing or empty. A reloaded session continues the numbering,
 * so a new attachment never overwrites a file of an earlier turn.
 */
export async function nextAttachmentSeq(sessionDir: string): Promise<number> {
  let entries: string[];
  try {
    entries = await readdir(join(sessionDir, ATTACHMENTS_DIR));
  } catch (error) {
    if (isMissingDirectory(error)) {
      return 0;
    }
    throw error;
  }

  let highest = 0;
  for (const entry of entries) {
    const match = ATTACHMENT_FILE.exec(entry);
    if (match === null) {
      continue;
    }
    const number = Number(match[1]);
    if (Number.isSafeInteger(number) && number > highest) {
      highest = number;
    }
  }
  return highest;
}

/**
 * Writes the turn images to `<sessionDir>/attachments/NN-slug.ext` (X23). The
 * number grows for the whole session, so files of earlier turns survive.
 */
export async function saveAttachments(
  sessionDir: string,
  attachments: readonly AgentAttachment[],
  firstNumber: number,
): Promise<SavedAttachment[]> {
  const buffers = checkAttachments(attachments);
  if (attachments.length === 0) {
    return [];
  }

  const directory = join(sessionDir, ATTACHMENTS_DIR);
  await mkdir(directory, { recursive: true });

  const saved: SavedAttachment[] = [];
  for (const [index, attachment] of attachments.entries()) {
    const name = baseName(attachment.name);
    const file = `${String(firstNumber + index).padStart(2, '0')}-${slugOf(name)}.${
      EXTENSIONS[attachment.mimeType]
    }`;
    const path = join(directory, file);
    const bytes = buffers[index];
    if (bytes === undefined) {
      throw rejected(name, 'could not read the payload');
    }
    await writeFile(path, bytes);
    saved.push({
      path,
      sourceName: name,
      mimeType: attachment.mimeType,
      bytes: bytes.length,
      base64: attachment.base64,
    });
  }
  return saved;
}

/** ACP image blocks; `uri` is only diagnostics in the agent's error message. */
export function attachmentBlocks(saved: readonly SavedAttachment[]): acp.ContentBlock[] {
  return saved.map((attachment) => ({
    type: 'image',
    data: attachment.base64,
    mimeType: attachment.mimeType,
    uri: pathToFileURL(attachment.path).href,
  }));
}

/**
 * Text hint after the image blocks: the model cannot see `uri`, so it needs the
 * absolute path and the `media_add` call to put a file into the package.
 */
export function attachmentHint(saved: readonly SavedAttachment[]): string {
  const first = saved[0];
  if (first === undefined) {
    return '';
  }
  const lines = ['Вложения (файлы в папке сессии):'];
  for (const attachment of saved) {
    lines.push(
      `- ${attachment.path} — ${attachment.mimeType}, ${formatBytes(attachment.bytes)}, ` +
        `исходное имя ${attachment.sourceName}`,
    );
  }
  lines.push(
    'Чтобы вставить файл в вопрос пакета:',
    `1. media_add source="${first.path}" category="Images" name="${first.sourceName}"`,
    '2. question_set_content ref="<путь вопроса>" ' +
      'items=[{"type":"image","value":"<имя из created>"}]',
  );
  lines.push('Лимит Images в пакете — 1 МиБ. Подробности — скилл media-from-web.');
  return lines.join('\n');
}

/** Journal label for an image-only turn: `🖼 photo.png` or `🖼 3 картинок`. */
export function attachmentLabel(attachments: readonly AgentAttachment[]): string | undefined {
  if (attachments.length === 0) {
    return undefined;
  }
  return attachments.length === 1
    ? `🖼 ${baseName(attachments[0]?.name ?? '')}`
    : `🖼 ${String(attachments.length)} картинок`;
}

/** Text the agent receives instead of an empty message (X23 decision 1). */
export const ATTACHMENT_PLACEHOLDER = 'См. вложение.';
