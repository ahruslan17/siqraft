import type { OpenCodeModels } from '@siqraft/protocol';

import { SettingsError } from './types.js';

/** Key checks must not hang the settings screen. */
export const DEFAULT_CHECK_TIMEOUT_MS = 10_000;

/** Public OpenCode catalogues, one per subscription group (docs/research/opencode-embed.md §8). */
export const DEFAULT_OPENCODE_ENDPOINTS = {
  console: 'https://opencode.ai/inference/v1/models',
  go: 'https://opencode.ai/inference/go/v1/models',
} as const;

export type OpenCodeGroupId = keyof typeof DEFAULT_OPENCODE_ENDPOINTS;

export interface ModelCheckOptions {
  /** Test seam; defaults to the global `fetch`. */
  readonly fetch?: typeof fetch;
  readonly timeoutMs?: number;
  /** Test seam; defaults to the public OpenCode catalogues. */
  readonly opencodeEndpoints?: Readonly<Record<OpenCodeGroupId, string>>;
}

export interface NormalizedBaseURL {
  readonly baseURL: string;
  readonly modelsURL: string;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * Accepts what users paste (`host`, `https://host/`, `https://host/v1`) and
 * returns the base URL plus its `/models` endpoint. Credentials in the URL are
 * rejected so they cannot leak into logs or error text (INV-A1).
 */
export function normalizeBaseURL(input: string): NormalizedBaseURL {
  let url: URL;
  try {
    url = new URL(input.trim());
  } catch {
    throw new SettingsError('settings.invalidBaseURL');
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    throw new SettingsError('settings.invalidBaseURL');
  }
  if (url.username !== '' || url.password !== '') {
    throw new SettingsError('settings.invalidBaseURL');
  }
  if (url.search !== '' || url.hash !== '') {
    throw new SettingsError('settings.invalidBaseURL');
  }

  let path = url.pathname.replace(/\/+$/u, '');
  if (path === '') {
    path = '/v1';
  }
  const baseURL = `${url.origin}${path}`;
  return { baseURL, modelsURL: `${baseURL}/models` };
}

function modelIdsFrom(value: unknown): string[] | undefined {
  let items: unknown[];
  if (Array.isArray(value)) {
    items = value;
  } else if (isRecord(value)) {
    const candidate = value['data'] ?? value['models'];
    if (!Array.isArray(candidate)) {
      return undefined;
    }
    items = candidate;
  } else {
    return undefined;
  }

  const ids: string[] = [];
  for (const item of items) {
    const id =
      typeof item === 'string'
        ? item
        : isRecord(item) && typeof item['id'] === 'string'
          ? item['id']
          : undefined;
    if (id === undefined || id.trim() === '') {
      return undefined;
    }
    if (!ids.includes(id)) {
      ids.push(id);
    }
  }
  return ids;
}

async function requestModels(
  url: string,
  apiKey: string,
  options: ModelCheckOptions,
): Promise<unknown> {
  const fetchImpl = options.fetch ?? fetch;
  const timeoutMs = options.timeoutMs ?? DEFAULT_CHECK_TIMEOUT_MS;

  let response: Response;
  try {
    response = await fetchImpl(url, {
      method: 'GET',
      headers: {
        accept: 'application/json',
        ...(apiKey === '' ? {} : { authorization: `Bearer ${apiKey}` }),
      },
      signal: AbortSignal.timeout(timeoutMs),
    });
  } catch {
    // Never forward the raw error: it may contain request details.
    throw new SettingsError('settings.modelsUnavailable');
  }

  if (response.status === 401 || response.status === 403) {
    throw new SettingsError('settings.keyRejected');
  }
  if (response.status === 404) {
    throw new SettingsError('settings.modelsNotFound');
  }
  if (!response.ok) {
    throw new SettingsError('settings.modelsUnavailable');
  }

  try {
    return await response.json();
  } catch {
    throw new SettingsError('settings.invalidModels');
  }
}

/** Reads the OpenAI-compatible `GET /models` list; empty key means no header. */
export async function fetchModelIds(
  modelsURL: string,
  apiKey: string,
  options: ModelCheckOptions = {},
): Promise<string[]> {
  const body = await requestModels(modelsURL, apiKey, options);
  const ids = modelIdsFrom(body);
  if (ids === undefined) {
    throw new SettingsError('settings.invalidModels');
  }
  return ids;
}

async function probeOpenCodeGroup(
  id: OpenCodeGroupId,
  url: string,
  apiKey: string,
  options: ModelCheckOptions,
): Promise<{ readonly id: OpenCodeGroupId; readonly modelCount: number }> {
  const ids = await fetchModelIds(url, apiKey, options);
  return { id, modelCount: ids.length };
}

/**
 * Checks the OpenCode key against both catalogues. A group that answers is
 * reported; when neither answers, 401/403 wins over network errors so the UI
 * can say the key was rejected.
 */
export async function checkOpenCodeKey(
  apiKey: string,
  options: ModelCheckOptions = {},
): Promise<OpenCodeModels> {
  const endpoints = options.opencodeEndpoints ?? DEFAULT_OPENCODE_ENDPOINTS;
  const ids = Object.keys(endpoints) as OpenCodeGroupId[];
  const results = await Promise.allSettled(
    ids.map((id) => probeOpenCodeGroup(id, endpoints[id], apiKey, options)),
  );

  const groups: { id: OpenCodeGroupId; modelCount: number }[] = [];
  const errors: unknown[] = [];
  for (const result of results) {
    if (result.status === 'fulfilled') {
      groups.push(result.value);
    } else {
      errors.push(result.reason);
    }
  }

  if (groups.length > 0) {
    return { groups };
  }

  const rejected = errors.find(
    (error): error is SettingsError =>
      error instanceof SettingsError && error.code === 'settings.keyRejected',
  );
  if (rejected !== undefined) {
    throw rejected;
  }
  const first = errors.find((error): error is SettingsError => error instanceof SettingsError);
  throw first ?? new SettingsError('settings.modelsUnavailable');
}
