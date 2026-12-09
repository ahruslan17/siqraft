import {
  AGENT_ATTACHMENT_MIME_TYPES,
  MAX_AGENT_ATTACHMENT_BYTES,
  MAX_AGENT_ATTACHMENTS,
} from '@siqraft/protocol';

/**
 * X24: browser side of chat attachments. The pure layer decides what to do
 * with a file (accept, shrink, reject); the `AttachmentIo` layer only decodes,
 * draws and encodes, so the rules are tested without a DOM.
 */

export type SupportedMime = (typeof AGENT_ATTACHMENT_MIME_TYPES)[number];

/** Every image longer than this is scaled down before it is sent. */
export const MAX_ATTACHMENT_EDGE = 2000;

/** Limits mirror the server (`X23`); the UI keeps them before the request. */
export const MAX_ATTACHMENTS = MAX_AGENT_ATTACHMENTS;
export const MAX_ATTACHMENT_BYTES = MAX_AGENT_ATTACHMENT_BYTES;

const MIME_BY_EXTENSION: Readonly<Record<string, SupportedMime>> = {
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  webp: 'image/webp',
  gif: 'image/gif',
};

export type AttachmentProblemReason =
  'unsupported' | 'empty' | 'corrupt' | 'gifTooLarge' | 'tooLarge';

export interface AttachmentProblem {
  readonly reason: AttachmentProblemReason;
  readonly name: string;
}

/** Facts needed to plan one file; dimensions are `0` for GIFs. */
export interface ImageFacts {
  readonly name: string;
  readonly mimeType: string;
  readonly size: number;
  readonly width: number;
  readonly height: number;
}

export type AttachmentPlan =
  | { readonly action: 'keep'; readonly mimeType: SupportedMime }
  | {
      readonly action: 'compress';
      readonly width: number;
      readonly height: number;
    }
  | { readonly action: 'reject'; readonly problem: AttachmentProblem };

/** A mime the chat accepts; `null` for everything else (AVIF included). */
export function supportedMime(value: string): SupportedMime | null {
  return (AGENT_ATTACHMENT_MIME_TYPES as readonly string[]).includes(value)
    ? (value as SupportedMime)
    : null;
}

function mimeFromName(name: string): SupportedMime | null {
  const dot = name.lastIndexOf('.');
  if (dot === -1) {
    return null;
  }
  return MIME_BY_EXTENSION[name.slice(dot + 1).toLowerCase()] ?? null;
}

/** Mime from the browser or, for clipboard/drag payloads without one, the name. */
export function attachmentMime(mimeType: string, name: string): SupportedMime | null {
  return supportedMime(mimeType) ?? mimeFromName(name);
}

/** Scales `width × height` so the longer side fits `maxEdge`, never below 1 px. */
export function fitEdge(
  width: number,
  height: number,
  maxEdge: number = MAX_ATTACHMENT_EDGE,
): { readonly width: number; readonly height: number } {
  if (width <= 0 || height <= 0) {
    return { width: 1, height: 1 };
  }
  const scale = Math.min(1, maxEdge / Math.max(width, height));
  return {
    width: Math.max(1, Math.round(width * scale)),
    height: Math.max(1, Math.round(height * scale)),
  };
}

/** `4096` → `4 KB`; small and language-neutral for the hover title. */
export function formatAttachmentSize(bytes: number): string {
  if (bytes < 1024) {
    return `${String(bytes)} B`;
  }
  return `${String(Math.max(1, Math.round(bytes / 1024)))} KB`;
}

/**
 * The decision for one image. GIF is never re-encoded (a canvas kills the
 * animation), so an oversized GIF is rejected instead of shrunk.
 */
export function planImage(facts: ImageFacts): AttachmentPlan {
  const mimeType = attachmentMime(facts.mimeType, facts.name);
  if (mimeType === null) {
    return { action: 'reject', problem: { reason: 'unsupported', name: facts.name } };
  }
  if (facts.size <= 0) {
    return { action: 'reject', problem: { reason: 'empty', name: facts.name } };
  }
  if (mimeType === 'image/gif') {
    return facts.size > MAX_ATTACHMENT_BYTES
      ? { action: 'reject', problem: { reason: 'gifTooLarge', name: facts.name } }
      : { action: 'keep', mimeType };
  }
  if (facts.width <= 0 || facts.height <= 0) {
    return { action: 'reject', problem: { reason: 'corrupt', name: facts.name } };
  }
  if (
    facts.size > MAX_ATTACHMENT_BYTES ||
    facts.width > MAX_ATTACHMENT_EDGE ||
    facts.height > MAX_ATTACHMENT_EDGE
  ) {
    const edge = fitEdge(facts.width, facts.height);
    return { action: 'compress', width: edge.width, height: edge.height };
  }
  return { action: 'keep', mimeType };
}

/** A ready attachment: preview URL for the chat, base64 for `agent.prompt`. */
export interface PreparedAttachment {
  readonly id: string;
  readonly name: string;
  readonly mimeType: SupportedMime;
  readonly size: number;
  readonly base64: string;
  /** `URL.createObjectURL`; lives until the attachment leaves the session. */
  readonly url: string;
}

/** DOM boundary; tests inject a fake instead of decoding real images. */
export interface AttachmentIo {
  readSize(blob: Blob): Promise<{ readonly width: number; readonly height: number } | null>;
  encode(blob: Blob, width: number, height: number, quality: number): Promise<Blob | null>;
  toBase64(blob: Blob): Promise<string>;
  createUrl(blob: Blob): string;
}

/** Quality steps tried for a compressed image; the first one under 1 MiB wins. */
const ENCODE_QUALITIES = [0.9, 0.8, 0.65, 0.5] as const;

/**
 * Reads one `File` into a prepared attachment. The result is either ready to
 * send or a problem the composer turns into a localized message.
 */
export async function prepareAttachment(
  file: File,
  id: string,
  io: AttachmentIo,
): Promise<PreparedAttachment | AttachmentProblem> {
  const mimeType = attachmentMime(file.type, file.name);
  if (mimeType === null) {
    return { reason: 'unsupported', name: file.name };
  }
  if (file.size === 0) {
    return { reason: 'empty', name: file.name };
  }

  const size = mimeType === 'image/gif' ? { width: 0, height: 0 } : await io.readSize(file);
  if (size === null) {
    return { reason: 'corrupt', name: file.name };
  }

  const plan = planImage({
    name: file.name,
    mimeType,
    size: file.size,
    width: size.width,
    height: size.height,
  });
  if (plan.action === 'reject') {
    return plan.problem;
  }

  let blob: Blob = file;
  let outputMime: SupportedMime = plan.action === 'keep' ? plan.mimeType : 'image/webp';
  if (plan.action === 'compress') {
    let encoded: Blob | null = null;
    for (const quality of ENCODE_QUALITIES) {
      const candidate = await io.encode(file, plan.width, plan.height, quality);
      if (candidate !== null && candidate.size <= MAX_ATTACHMENT_BYTES) {
        encoded = candidate;
        break;
      }
    }
    if (encoded === null) {
      return { reason: 'tooLarge', name: file.name };
    }
    blob = encoded;
    outputMime = supportedMime(encoded.type) ?? 'image/webp';
  }

  const base64 = await io.toBase64(blob);
  if (base64 === '') {
    return { reason: 'corrupt', name: file.name };
  }
  return {
    id,
    name: file.name === '' ? `image.${outputMime.split('/')[1] ?? 'png'}` : file.name,
    mimeType: outputMime,
    size: blob.size,
    base64,
    url: io.createUrl(blob),
  };
}

async function elementSize(
  blob: Blob,
): Promise<{ readonly width: number; readonly height: number } | null> {
  if (typeof Image === 'undefined' || typeof document === 'undefined') {
    return null;
  }
  const url = URL.createObjectURL(blob);
  try {
    return await new Promise((resolve) => {
      const image = new Image();
      image.onload = () => {
        resolve({ width: image.naturalWidth, height: image.naturalHeight });
      };
      image.onerror = () => resolve(null);
      image.src = url;
    });
  } finally {
    URL.revokeObjectURL(url);
  }
}

function draw(
  bitmap: ImageBitmap,
  width: number,
  height: number,
  quality: number,
): Promise<Blob | null> {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext('2d');
  if (context === null) {
    return Promise.resolve(null);
  }
  context.drawImage(bitmap, 0, 0, width, height);
  return new Promise((resolve) => {
    canvas.toBlob(
      (blob) => {
        if (blob !== null) {
          resolve(blob);
          return;
        }
        // A browser without WebP encoding still gets a usable JPEG.
        canvas.toBlob((jpeg) => resolve(jpeg), 'image/jpeg', quality);
      },
      'image/webp',
      quality,
    );
  });
}

/** The real browser implementation used by `ChatPanel`. */
export function browserAttachmentIo(): AttachmentIo {
  return {
    async readSize(blob) {
      if (typeof createImageBitmap !== 'function') {
        return elementSize(blob);
      }
      try {
        const bitmap = await createImageBitmap(blob);
        const size = { width: bitmap.width, height: bitmap.height };
        bitmap.close();
        return size;
      } catch {
        return null;
      }
    },
    async encode(blob, width, height, quality) {
      if (typeof createImageBitmap !== 'function') {
        return null;
      }
      try {
        const bitmap = await createImageBitmap(blob);
        const encoded = await draw(bitmap, width, height, quality);
        bitmap.close();
        return encoded;
      } catch {
        return null;
      }
    },
    toBase64(blob) {
      return new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => {
          const result = reader.result;
          const text = typeof result === 'string' ? result : '';
          const comma = text.indexOf(',');
          resolve(comma === -1 ? '' : text.slice(comma + 1));
        };
        reader.onerror = () => reject(reader.error ?? new Error('Could not read the image'));
        reader.readAsDataURL(blob);
      });
    },
    createUrl(blob) {
      return URL.createObjectURL(blob);
    },
  };
}
