import { readStorage, writeStorage } from './storage.js';

const RECENT_KEY = 'siqraft.recent';
const RECENT_LIMIT = 5;

export interface RecentPack {
  readonly name: string;
  readonly openedAt: number;
}

function isRecentPack(value: unknown): value is RecentPack {
  if (typeof value !== 'object' || value === null) {
    return false;
  }
  const record = value as Record<string, unknown>;
  return typeof record['name'] === 'string' && typeof record['openedAt'] === 'number';
}

export function listRecent(): RecentPack[] {
  const raw = readStorage(RECENT_KEY);
  if (raw === null) {
    return [];
  }
  try {
    const parsed: unknown = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter(isRecentPack).slice(0, RECENT_LIMIT) : [];
  } catch {
    return [];
  }
}

/** Remembers an opened file; the list survives a reload via localStorage. */
export function addRecent(name: string): void {
  const rest = listRecent().filter((entry) => entry.name !== name);
  writeStorage(
    RECENT_KEY,
    JSON.stringify([{ name, openedAt: Date.now() }, ...rest].slice(0, RECENT_LIMIT)),
  );
}
