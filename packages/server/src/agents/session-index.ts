import { randomBytes } from 'node:crypto';
import { mkdir, readdir, readFile, rename, unlink, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

/** Registry folder under `dataDir`; outside the agent cwd, so the agent never sees it. */
const INDEX_DIR = 'agent-sessions';

/**
 * One entry of the agent session registry (X36). It lives outside the session
 * folder, so the agent cannot read it (INV-A2), and it holds no keys (INV-A1)
 * and no package content.
 */
export interface SessionIndexRecord {
  /** Siqraft session UUID; also the file name. */
  readonly sessionId: string;
  /** `session/new` id from ACP; the next ticket needs it for `session/load`. */
  readonly acpSessionId: string;
  /** `.siq` path of the package; null until the package is saved. */
  readonly path: string | null;
  /** Package name shown in the past-sessions list. */
  readonly name: string;
  /** First 80 characters of the first prompt; empty until the first prompt. */
  readonly title: string;
  readonly createdAt: string;
  readonly updatedAt: string;
}

export interface SessionIndexOptions {
  /** Application data directory; records land in `<dataDir>/agent-sessions`. */
  readonly dataDir: string;
}

/**
 * Disk registry of agent sessions. One JSON document per session, written
 * atomically; the file outlives the process so a later run can offer sessions
 * of the same package (S2/S3).
 */
export class SessionIndex {
  private readonly directory: string;

  constructor(options: SessionIndexOptions) {
    this.directory = join(options.dataDir, INDEX_DIR);
  }

  /**
   * Replaces the record of one session atomically (temporary file + rename), so
   * a crash never leaves half-written JSON behind. Only known fields are
   * written, whatever else the caller's object may carry.
   */
  async write(record: SessionIndexRecord): Promise<void> {
    await mkdir(this.directory, { recursive: true });
    const target = join(this.directory, `${record.sessionId}.json`);
    const temporary = join(
      this.directory,
      `${record.sessionId}.${randomBytes(6).toString('hex')}.tmp`,
    );
    const stored: SessionIndexRecord = {
      sessionId: record.sessionId,
      acpSessionId: record.acpSessionId,
      path: record.path,
      name: record.name,
      title: record.title,
      createdAt: record.createdAt,
      updatedAt: record.updatedAt,
    };
    await writeFile(temporary, `${JSON.stringify(stored, null, 2)}\n`, 'utf8');
    try {
      await rename(temporary, target);
    } catch (error) {
      await unlink(temporary).catch(() => undefined);
      throw error;
    }
  }

  /**
   * Records bound to one package path, newest `updatedAt` first. A missing
   * registry and broken files are skipped rather than reported: the list must
   * survive a half-written record from an older run.
   */
  async listByPath(path: string): Promise<SessionIndexRecord[]> {
    let entries: string[];
    try {
      entries = await readdir(this.directory);
    } catch (error) {
      if (isMissingFile(error)) {
        return [];
      }
      throw error;
    }

    const records: SessionIndexRecord[] = [];
    for (const entry of entries) {
      if (!entry.endsWith('.json')) {
        continue;
      }
      const record = await this.read(join(this.directory, entry));
      if (record !== undefined && record.path === path) {
        records.push(record);
      }
    }
    records.sort((left, right) =>
      left.updatedAt < right.updatedAt ? 1 : left.updatedAt > right.updatedAt ? -1 : 0,
    );
    return records;
  }

  private async read(file: string): Promise<SessionIndexRecord | undefined> {
    try {
      return parseRecord(JSON.parse(await readFile(file, 'utf8')) as unknown);
    } catch {
      // A deleted or malformed file is simply not listed.
      return undefined;
    }
  }
}

/** Accepts only complete records; anything else counts as a broken file. */
function parseRecord(value: unknown): SessionIndexRecord | undefined {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    return undefined;
  }
  const record = value as Record<string, unknown>;
  const { sessionId, acpSessionId, path, name, title, createdAt, updatedAt } = record;
  if (
    typeof sessionId !== 'string' ||
    typeof acpSessionId !== 'string' ||
    (typeof path !== 'string' && path !== null) ||
    typeof name !== 'string' ||
    typeof title !== 'string' ||
    typeof createdAt !== 'string' ||
    typeof updatedAt !== 'string'
  ) {
    return undefined;
  }
  return { sessionId, acpSessionId, path, name, title, createdAt, updatedAt };
}

function isMissingFile(error: unknown): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    'code' in error &&
    (error as { readonly code?: unknown }).code === 'ENOENT'
  );
}
