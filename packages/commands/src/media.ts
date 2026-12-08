import { readFileSync } from 'node:fs';
import { basename, extname, resolve } from 'node:path';

import {
  MEDIA_CATEGORIES,
  MEDIA_QUALITY_EXTENSIONS,
  MEDIA_QUALITY_SIZE_LIMITS,
  type MediaCategory,
  type Package,
} from '@siqraft/core';
import { z } from 'zod';

import { atomicWrite } from './atomic-write.js';
import { defineCommand, type CommandResult } from './command.js';
import { CommandError } from './errors.js';
import { mutate, requireBackend } from './structure.js';

const DOWNLOAD_TIMEOUT_MS = 30_000;
const MAX_REDIRECTS = 5;
const REDIRECT_STATUSES = new Set([301, 302, 303, 307, 308]);

const CATEGORY_FLAGS: Readonly<Record<MediaCategory, string>> = {
  Images: '--image',
  Audio: '--audio',
  Video: '--video',
  Html: '--html',
};

const categorySchema = z.enum(MEDIA_CATEGORIES);

interface MediaSource {
  readonly category: MediaCategory;
  readonly name: string;
  readonly bytes: Uint8Array;
}

function inferCategoryFromExtension(name: string): MediaCategory | undefined {
  const extension = extname(name).toLowerCase();
  if (extension === '') {
    return undefined;
  }
  return MEDIA_CATEGORIES.find((category) =>
    MEDIA_QUALITY_EXTENSIONS[category].includes(extension),
  );
}

function inferCategoryFromContentType(value: string | null): MediaCategory | undefined {
  if (value === null) {
    return undefined;
  }
  const type = value.split(';')[0]?.trim().toLowerCase() ?? '';
  if (type.startsWith('image/')) {
    return 'Images';
  }
  if (type.startsWith('audio/')) {
    return 'Audio';
  }
  if (type.startsWith('video/')) {
    return 'Video';
  }
  if (type === 'text/html' || type === 'application/xhtml+xml') {
    return 'Html';
  }
  return undefined;
}

function categoryHint(): string {
  return 'Pass `--category Images`, `Audio`, `Video` or `Html`.';
}

function unknownCategory(what: string, see: string): CommandError {
  return new CommandError('media.category', `Cannot infer the media category for ${what}.`, {
    hint: categoryHint(),
    see,
  });
}

function isHttpUrl(source: string): boolean {
  return /^https?:\/\//iu.test(source);
}

function hasScheme(source: string): boolean {
  // Windows drive letters look like a one-letter scheme; they are paths.
  if (/^[a-z]:[\\/]/iu.test(source)) {
    return false;
  }
  return /^[a-z][a-z0-9+.-]*:/iu.test(source);
}

function unsupportedScheme(source: string, see: string): CommandError {
  return new CommandError(
    'media.urlScheme',
    `Unsupported URL scheme in ${source}; media add downloads only http and https URLs.`,
    {
      hint: 'Copy the file locally and pass its path, or use an http(s) URL.',
      see,
    },
  );
}

function categoryByName(pkg: Package, name: string): MediaCategory {
  const matches = MEDIA_CATEGORIES.filter((category) =>
    pkg.media[category].some((entry) => entry.name === name),
  );
  const [match] = matches;
  if (match !== undefined && matches.length === 1) {
    return match;
  }
  if (matches.length > 1) {
    throw new CommandError(
      'media.ambiguous',
      `Media file ${name} exists in several categories: ${matches.join(', ')}.`,
      {
        hint: 'Pass `--category` to select one of them.',
        see: 'siqraft help media list',
      },
    );
  }
  throw new CommandError('media.notFound', `Media file not found: ${name}.`, {
    hint: 'Run `siqraft media list` to see the media files in the package.',
    see: 'siqraft help media list',
  });
}

function readLocalMedia(
  source: string,
  explicitCategory: MediaCategory | undefined,
  explicitName: string | undefined,
): MediaSource {
  let bytes: Uint8Array;
  try {
    bytes = new Uint8Array(readFileSync(resolve(source)));
  } catch (error) {
    throw new CommandError('io.ENOENT', `Cannot read media file: ${source}.`, {
      hint: 'Pass an existing path or use an http(s) URL.',
      see: 'siqraft help media add',
      cause: error,
      exitCode: 3,
    });
  }

  const name = explicitName ?? basename(source);
  const category =
    explicitCategory ??
    inferCategoryFromExtension(name) ??
    inferCategoryFromExtension(basename(source));
  if (category === undefined) {
    throw unknownCategory(source, 'siqraft help media add');
  }
  return { category, name, bytes };
}

function decodeUrlName(url: URL): string | undefined {
  const last = url.pathname
    .split('/')
    .filter((part) => part !== '')
    .at(-1);
  if (last === undefined) {
    return undefined;
  }
  try {
    return decodeURIComponent(last);
  } catch {
    return last;
  }
}

function contentDispositionName(header: string | null): string | undefined {
  if (header === null) {
    return undefined;
  }

  const extended = /filename\*\s*=\s*([^;]+)/iu.exec(header);
  if (extended !== null) {
    const value = extended[1]?.trim().replace(/^"|"$/gu, '') ?? '';
    const separator = value.indexOf("''");
    const encoded = separator === -1 ? value : value.slice(separator + 2);
    try {
      return decodeURIComponent(encoded);
    } catch {
      return encoded;
    }
  }

  const plain = /filename\s*=\s*(?:"([^"]*)"|([^;]+))/iu.exec(header);
  const value = plain?.[1] ?? plain?.[2];
  return value?.trim();
}

function isTimeout(error: unknown): boolean {
  return error instanceof Error && (error.name === 'TimeoutError' || error.name === 'AbortError');
}

function timeoutError(source: string): CommandError {
  return new CommandError(
    'media.timeout',
    `Downloading ${source} timed out after ${String(DOWNLOAD_TIMEOUT_MS / 1000)} seconds.`,
    {
      hint: 'Check the connection, or download the file yourself and add it by path.',
      see: 'siqraft help media add',
      exitCode: 3,
    },
  );
}

function tooLargeError(
  name: string,
  category: MediaCategory,
  size: number,
  limit: number,
): CommandError {
  return new CommandError(
    'media.tooLarge',
    `Media file ${category}/${name} is ${String(size)} bytes; the limit is ${String(limit)}.`,
    {
      hint: `The ${category} limit is ${String(limit)} bytes. Use a smaller file or change the category.`,
      see: 'siqraft help media add',
    },
  );
}

async function readResponse(
  response: Response,
  category: MediaCategory,
  name: string,
): Promise<Uint8Array> {
  const limit = MEDIA_QUALITY_SIZE_LIMITS[category];
  const declared = Number(response.headers.get('content-length'));
  if (Number.isFinite(declared) && declared > limit) {
    await response.body?.cancel();
    throw tooLargeError(name, category, declared, limit);
  }

  const body = response.body;
  if (body === null) {
    return new Uint8Array();
  }

  const reader = (body as ReadableStream<Uint8Array>).getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) {
      break;
    }
    if (value === undefined) {
      continue;
    }
    total += value.byteLength;
    if (total > limit) {
      await reader.cancel();
      throw tooLargeError(name, category, total, limit);
    }
    chunks.push(value);
  }

  const bytes = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return bytes;
}

async function followRedirects(
  start: URL,
  explicitCategory: MediaCategory | undefined,
  explicitName: string | undefined,
  signal: AbortSignal,
): Promise<MediaSource> {
  let current = start;
  let redirects = 0;

  for (;;) {
    const response = await fetch(current, { redirect: 'manual', signal });

    if (REDIRECT_STATUSES.has(response.status)) {
      if (redirects >= MAX_REDIRECTS) {
        await response.body?.cancel();
        throw new CommandError(
          'media.redirects',
          `Too many redirects while downloading ${start.href} (limit: ${String(MAX_REDIRECTS)}).`,
          {
            hint: 'Use the final URL directly.',
            see: 'siqraft help media add',
            exitCode: 3,
          },
        );
      }

      const location = response.headers.get('location');
      await response.body?.cancel();
      if (location === null) {
        throw new CommandError(
          'media.redirects',
          `Redirect without a Location from ${current.href}.`,
          {
            hint: 'Use the final URL directly.',
            see: 'siqraft help media add',
            exitCode: 3,
          },
        );
      }

      let next: URL;
      try {
        next = new URL(location, current);
      } catch (error) {
        throw new CommandError('media.redirects', `Invalid redirect target: ${location}.`, {
          hint: 'Use the final URL directly.',
          see: 'siqraft help media add',
          cause: error,
          exitCode: 3,
        });
      }
      if (next.protocol !== 'http:' && next.protocol !== 'https:') {
        throw unsupportedScheme(next.href, 'siqraft help media add');
      }

      current = next;
      redirects += 1;
      continue;
    }

    if (!response.ok) {
      await response.body?.cancel();
      throw new CommandError(
        'media.httpStatus',
        `Downloading ${current.href} failed with HTTP ${String(response.status)}.`,
        {
          hint: 'Check the URL and try again.',
          see: 'siqraft help media add',
          exitCode: 3,
        },
      );
    }

    const urlName = decodeUrlName(current);
    const name =
      explicitName ??
      contentDispositionName(response.headers.get('content-disposition')) ??
      urlName ??
      'file';
    const category =
      explicitCategory ??
      inferCategoryFromExtension(name) ??
      (urlName === undefined ? undefined : inferCategoryFromExtension(urlName)) ??
      inferCategoryFromContentType(response.headers.get('content-type'));
    if (category === undefined) {
      await response.body?.cancel();
      throw unknownCategory(current.href, 'siqraft help media add');
    }

    const bytes = await readResponse(response, category, name);
    return { category, name, bytes };
  }
}

async function downloadMedia(
  source: string,
  explicitCategory: MediaCategory | undefined,
  explicitName: string | undefined,
): Promise<MediaSource> {
  let url: URL;
  try {
    url = new URL(source);
  } catch (error) {
    throw new CommandError('media.url', `Invalid URL: ${source}.`, {
      hint: 'Pass an http(s) URL or a local file path.',
      see: 'siqraft help media add',
      cause: error,
    });
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    throw unsupportedScheme(source, 'siqraft help media add');
  }

  const signal = AbortSignal.timeout(DOWNLOAD_TIMEOUT_MS);
  try {
    return await followRedirects(url, explicitCategory, explicitName, signal);
  } catch (error) {
    if (error instanceof CommandError) {
      throw error;
    }
    if (isTimeout(error)) {
      throw timeoutError(source);
    }
    const message = error instanceof Error ? error.message : String(error);
    throw new CommandError('media.download', `Cannot download ${source}: ${message}.`, {
      hint: 'Check the URL and the network connection.',
      see: 'siqraft help media add',
      cause: error,
      exitCode: 3,
    });
  }
}

/** Installs a source: path and http(s) URL are resolved by the command. */
async function loadMediaSource(
  source: string,
  explicitCategory: MediaCategory | undefined,
  explicitName: string | undefined,
): Promise<MediaSource> {
  if (isHttpUrl(source)) {
    return downloadMedia(source, explicitCategory, explicitName);
  }
  if (hasScheme(source)) {
    throw unsupportedScheme(source, 'siqraft help media add');
  }
  return readLocalMedia(source, explicitCategory, explicitName);
}

function createdName(report: { readonly created?: unknown }, fallback: string): string {
  if (typeof report.created === 'object' && report.created !== null && 'name' in report.created) {
    const name = report.created.name;
    if (typeof name === 'string') {
      return name;
    }
  }
  return fallback;
}

function insertHint(category: MediaCategory, name: string): string {
  const flag = CATEGORY_FLAGS[category];
  return `Insert it with \`siqraft question set-content <ref> ${flag} ${JSON.stringify(name)}\`.`;
}

const mediaAddParams = z.strictObject({
  source: z.string().min(1),
  category: categorySchema.optional(),
  name: z.string().min(1).optional(),
});

export const mediaAddCommand = defineCommand({
  name: ['media', 'add'],
  summary:
    'Add a media file from a local path or an http(s) URL. The category comes from ' +
    '`--category`, the file extension or the response Content-Type; a URL is downloaded ' +
    'by the CLI with its category size limit, up to five redirects, and its final name is returned in `created`.',
  params: mediaAddParams,
  examples: [
    {
      cli: 'siqraft media add fixtures/examples/media/coat-of-arms.png --file fixtures/examples/example.siq',
      description: 'Add a local file as an Html media file with an explicit name.',
    },
  ],
  mutates: true,
  cli: {
    positionals: [{ key: 'source', description: 'local path or http(s) URL', required: true }],
    options: [
      {
        key: 'category',
        flags: '--category <name>',
        description: 'Images, Audio, Video or Html',
      },
      { key: 'name', flags: '--name <name>', description: 'media name in the package' },
    ],
  },
  async run(backendArg, params) {
    const backend = requireBackend(backendArg);
    const source = await loadMediaSource(params.source, params.category, params.name);
    const report = await backend.mediaAdd({
      category: source.category,
      name: source.name,
      bytes: source.bytes,
    });
    const name = createdName(report, source.name);
    return {
      kind: 'mutation',
      changed: report.changed,
      ...(report.created === undefined ? {} : { created: report.created }),
      issues: report.issues,
      ...(report.dryRun === true ? { dryRun: true } : {}),
      hint: insertHint(source.category, name),
    };
  },
});

const mediaRenameParams = z.strictObject({
  name: z.string().min(1),
  newName: z.string().min(1),
  category: categorySchema.optional(),
});

export const mediaRenameCommand = defineCommand({
  name: ['media', 'rename'],
  summary:
    'Rename a media file and rewrite every reference to it in question content, scripts and the package logo.',
  params: mediaRenameParams,
  examples: [
    {
      cli: 'siqraft media rename flag.png banner.png --file fixtures/examples/example.siq',
      description: 'Rename a video file; its references are updated too.',
    },
  ],
  mutates: true,
  cli: {
    positionals: [
      { key: 'name', description: 'current media name', required: true },
      { key: 'newName', description: 'new media name', required: true },
    ],
    options: [
      {
        key: 'category',
        flags: '--category <name>',
        description: 'Images, Audio, Video or Html (default: find by name)',
      },
    ],
  },
  async run(backendArg, params) {
    const backend = requireBackend(backendArg);
    const category = explicitOrFoundCategory(
      backend.pkg,
      params.name,
      params.category,
      'media rename',
    );
    return mutate(backend, [
      {
        op: 'media.rename',
        params: { category, name: params.name, newName: params.newName },
      },
    ]);
  },
});

const mediaRemoveParams = z.strictObject({
  name: z.string().min(1),
  category: categorySchema.optional(),
  force: z.boolean().optional(),
});

export const mediaRemoveCommand = defineCommand({
  name: ['media', 'remove'],
  summary:
    'Remove a media file. Without `--force` a file still used by questions fails with ' +
    '`media.inUse` and lists the nodes that reference it.',
  params: mediaRemoveParams,
  examples: [
    {
      cli: 'siqraft media remove anthem.mp3 --force --file fixtures/examples/example.siq',
      description: 'Remove a video file even though questions reference it.',
    },
  ],
  mutates: true,
  cli: {
    positionals: [{ key: 'name', description: 'media name', required: true }],
    options: [
      {
        key: 'category',
        flags: '--category <name>',
        description: 'Images, Audio, Video or Html (default: find by name)',
      },
      { key: 'force', flags: '--force', description: 'remove even when media is used' },
    ],
  },
  async run(backendArg, params) {
    const backend = requireBackend(backendArg);
    const category = explicitOrFoundCategory(
      backend.pkg,
      params.name,
      params.category,
      'media remove',
    );
    return mutate(backend, [
      {
        op: 'media.remove',
        params: {
          category,
          name: params.name,
          ...(params.force === true ? { force: true } : {}),
        },
      },
    ]);
  },
});

const mediaGetParams = z.strictObject({
  name: z.string().min(1),
  category: categorySchema.optional(),
  out: z.string().min(1),
});

export const mediaGetCommand = defineCommand({
  name: ['media', 'get'],
  summary:
    'Write the bytes of one media file to `--out`; `--out -` streams them to stdout. ' +
    'The category is found by name unless `--category` is given.',
  params: mediaGetParams,
  examples: [
    {
      cli: 'siqraft media get flag.png --out - --file fixtures/examples/example.siq',
      description: 'Stream a media file to stdout.',
    },
  ],
  mutates: false,
  cli: {
    positionals: [{ key: 'name', description: 'media name', required: true }],
    options: [
      {
        key: 'category',
        flags: '--category <name>',
        description: 'Images, Audio, Video or Html (default: find by name)',
      },
      { key: 'out', flags: '--out <path>', description: 'output path, or - for stdout' },
    ],
  },
  async run(backendArg, params) {
    const backend = requireBackend(backendArg);
    const category = explicitOrFoundCategory(
      backend.pkg,
      params.name,
      params.category,
      'media get',
    );
    const bytes = await backend.mediaGet({ category, name: params.name });
    const data = { category, name: params.name, size: bytes.byteLength };

    if (params.out === '-') {
      return {
        kind: 'text',
        text: '',
        data,
        bytes,
      } satisfies CommandResult;
    }

    const out = resolve(params.out);
    try {
      atomicWrite(out, bytes);
    } catch (error) {
      throw new CommandError('io.write', `Cannot write media file: ${params.out}.`, {
        hint: 'Check the directory and its permissions.',
        see: 'siqraft help media get',
        cause: error,
        exitCode: 3,
      });
    }

    return {
      kind: 'text',
      text: `Медиа ${category}/${params.name} записано в ${params.out}`,
      data: { ...data, out: params.out },
    } satisfies CommandResult;
  },
});

function explicitOrFoundCategory(
  pkg: Package,
  name: string,
  explicit: MediaCategory | undefined,
  command: string,
): MediaCategory {
  if (explicit !== undefined) {
    return explicit;
  }
  try {
    return categoryByName(pkg, name);
  } catch (error) {
    if (error instanceof CommandError && error.code === 'media.notFound') {
      throw new CommandError('media.notFound', `Media file not found: ${name}.`, {
        hint: 'Run `siqraft media list` to see the media files in the package.',
        see: `siqraft help ${command}`,
      });
    }
    throw error;
  }
}

export const mediaCommandDefinitions = [
  mediaAddCommand,
  mediaRenameCommand,
  mediaRemoveCommand,
  mediaGetCommand,
] as const;
