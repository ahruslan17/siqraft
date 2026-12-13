/* eslint-disable @typescript-eslint/require-await -- InProcessBackend implements the async
   Backend contract over synchronous core calls; the async shape matches RemoteBackend. */

import {
  createEmptyPackage,
  Doc,
  coreQueries,
  coreRegistry,
  readPackage,
  validate,
  type ContainerWarning,
  type Issue,
  type MediaCategory,
  type Package,
  type XmlWarning,
} from '@siqraft/core';
import {
  OpCallSchema,
  QueryCallSchema,
  type EventHandlers,
  type EventName,
  type EventParams,
  type MethodParams,
  type MethodResult,
} from '@siqraft/protocol';

import { base64ToBytes, bytesToBase64 } from './base64.js';
import { emptyIdGenerator, idGeneratorAfter } from './ids.js';
import { toPackageJson } from './package-json.js';
import { BackendError, type UiBackend } from './types.js';

interface DocRecord {
  readonly doc: Doc;
  readonly name: string;
  readonly originalBytes?: Uint8Array;
  readonly unsubscribe: () => void;
}

const UNSUPPORTED_AGENT = 'Agent methods require the server; the Web mode runs without an agent.';

/**
 * `core` inside the browser: reads and writes documents without a server.
 * Files arrive as bytes from `<input type=file>` and are downloaded back.
 */
export class InProcessBackend implements UiBackend {
  readonly kind = 'inprocess' as const;

  private readonly docs = new Map<string, DocRecord>();
  private readonly handlers = new Map<EventName, Set<(params: never) => void>>();

  on<E extends EventName>(event: E, handler: EventHandlers[E]): () => void {
    let set = this.handlers.get(event);
    if (set === undefined) {
      set = new Set();
      this.handlers.set(event, set);
    }
    set.add(handler);
    return () => {
      set.delete(handler);
    };
  }

  dispose(): void {
    for (const record of this.docs.values()) {
      record.unsubscribe();
    }
    this.docs.clear();
    this.handlers.clear();
  }

  async 'doc.new'(params: MethodParams<'doc.new'>): Promise<MethodResult<'doc.new'>> {
    const name = params.name ?? '';
    // R-CREDIT-4: the browser-only mode has no settings store, so the credit
    // stays on (R-CREDIT-2) and only follows the UI language passed by the app.
    const pkg = createEmptyPackage(emptyIdGenerator(), name, {
      credit: true,
      language: params.language ?? '',
    });
    const docId = this.createDoc(pkg, `${name === '' ? 'untitled' : name}.siq`, undefined);

    return { docId, snapshot: this.snapshot(docId) };
  }

  async 'doc.open'(params: MethodParams<'doc.open'>): Promise<MethodResult<'doc.open'>> {
    if (!('bytes' in params)) {
      throw new BackendError(
        'doc.pathUnsupported',
        'The Web mode opens files from the browser; the server owns local paths.',
      );
    }

    let pkg: Package;
    let warnings: (XmlWarning | ContainerWarning)[];
    let bytes: Uint8Array;
    try {
      bytes = base64ToBytes(params.bytes);
      const read = readPackage(bytes);
      pkg = read.package;
      warnings = read.warnings;
    } catch (error) {
      throw new BackendError(
        'doc.openFailed',
        error instanceof Error ? error.message : String(error),
      );
    }

    const docId = this.createDoc(pkg, params.name, bytes);
    return {
      docId,
      snapshot: this.snapshot(docId),
      warnings: warnings.map(toIssue),
    };
  }

  async 'doc.save'(params: MethodParams<'doc.save'>): Promise<MethodResult<'doc.save'>> {
    const record = this.requireDoc(params.docId);
    const name = params.path ?? record.name;
    const issues = validate(record.doc.pkg);

    // Writing content.xml/ZIP belongs to C04/C06, which are not merged yet.
    // An untouched package still has its original bytes, so it can be saved.
    if (record.doc.seq > 0 || record.originalBytes === undefined) {
      throw new BackendError(
        'doc.saveUnavailable',
        'Saving edited packages needs the .siq writer (C04/C06); only unmodified files can be downloaded.',
      );
    }

    this.emit('doc.saved', {
      docId: params.docId,
      path: name,
      auto: false,
      at: new Date().toISOString(),
    });
    return { path: name, bytes: bytesToBase64(record.originalBytes), issues };
  }

  async 'doc.close'(params: MethodParams<'doc.close'>): Promise<MethodResult<'doc.close'>> {
    const record = this.docs.get(params.docId);
    if (record === undefined) {
      return {};
    }
    record.unsubscribe();
    this.docs.delete(params.docId);
    return {};
  }

  async 'doc.snapshot'(
    params: MethodParams<'doc.snapshot'>,
  ): Promise<MethodResult<'doc.snapshot'>> {
    return this.snapshot(params.docId);
  }

  async 'doc.apply'(params: MethodParams<'doc.apply'>): Promise<MethodResult<'doc.apply'>> {
    const record = this.requireDoc(params.docId);
    const meta =
      params.group === undefined
        ? { author: 'user' as const }
        : { author: 'user' as const, group: params.group };
    const result = record.doc.apply(OpCallSchema.parse(params.call), meta);

    // `created` may be a media reference; the protocol result only takes nodes.
    const created = result.created;
    return {
      seq: record.doc.seq,
      changed: [...result.changed],
      ...(created !== undefined && !('category' in created) ? { created } : {}),
    };
  }

  async 'doc.undo'(params: MethodParams<'doc.undo'>): Promise<MethodResult<'doc.undo'>> {
    const record = this.requireDoc(params.docId);
    const undone = record.doc.undo();
    return undone === undefined ? null : { seq: record.doc.seq };
  }

  async 'doc.redo'(params: MethodParams<'doc.redo'>): Promise<MethodResult<'doc.redo'>> {
    const record = this.requireDoc(params.docId);
    const redone = record.doc.redo();
    return redone === undefined ? null : { seq: record.doc.seq };
  }

  async 'doc.revertGroup'(
    params: MethodParams<'doc.revertGroup'>,
  ): Promise<MethodResult<'doc.revertGroup'>> {
    const record = this.requireDoc(params.docId);
    record.doc.revertGroup(params.group, { author: 'user' });
    return { seq: record.doc.seq };
  }

  async 'doc.history'(params: MethodParams<'doc.history'>): Promise<MethodResult<'doc.history'>> {
    const record = this.requireDoc(params.docId);
    return [...record.doc.entries()];
  }

  async 'doc.list'(): Promise<MethodResult<'doc.list'>> {
    return {
      docs: [...this.docs.entries()].map(([docId, record]) => ({
        docId,
        name: record.name,
        dirty: record.doc.seq > 0,
      })),
    };
  }

  async 'doc.query'(params: MethodParams<'doc.query'>): Promise<MethodResult<'doc.query'>> {
    const record = this.requireDoc(params.docId);
    return coreQueries.run(record.doc.pkg, QueryCallSchema.parse(params.call));
  }

  async 'doc.validate'(
    params: MethodParams<'doc.validate'>,
  ): Promise<MethodResult<'doc.validate'>> {
    return validate(this.requireDoc(params.docId).doc.pkg);
  }

  // X20b: the browser-only backend has no durable data directory, so there are
  // no crash journals to list or restore.
  async 'doc.recoveries'(
    _params: MethodParams<'doc.recoveries'>,
  ): Promise<MethodResult<'doc.recoveries'>> {
    void _params;
    return { recoveries: [] };
  }

  async 'doc.recover'(_params: MethodParams<'doc.recover'>): Promise<MethodResult<'doc.recover'>> {
    void _params;
    throw new BackendError(
      'recovery.unsupported',
      'Recovery journals need the server; the Web mode keeps no data directory.',
    );
  }

  async 'doc.discardRecovery'(
    _params: MethodParams<'doc.discardRecovery'>,
  ): Promise<MethodResult<'doc.discardRecovery'>> {
    void _params;
    return {};
  }

  async 'media.get'(params: MethodParams<'media.get'>): Promise<MethodResult<'media.get'>> {
    const record = this.requireDoc(params.docId);
    const entry = record.doc.pkg.media[params.category].find(
      (candidate) => candidate.name === params.name,
    );
    if (entry === undefined) {
      throw new BackendError('media.notFound', `Media file not found: ${params.name}`);
    }
    return { mime: mimeFor(params.name, params.category), base64: bytesToBase64(entry.data()) };
  }

  async 'media.add'(params: MethodParams<'media.add'>): Promise<MethodResult<'media.add'>> {
    const record = this.requireDoc(params.docId);
    const result = record.doc.apply(
      {
        op: 'media.add',
        params: {
          category: params.category,
          name: params.name,
          data: base64ToBytes(params.base64),
        },
      },
      { author: 'user' },
    );

    const created = result.created;
    if (created === undefined || !('name' in created)) {
      throw new BackendError('media.addFailed', 'The media operation returned no file name.');
    }
    return { name: created.name };
  }

  async 'agent.list'(): Promise<MethodResult<'agent.list'>> {
    throw new BackendError('agent.unsupported', UNSUPPORTED_AGENT);
  }

  async 'agent.sessions'(): Promise<MethodResult<'agent.sessions'>> {
    throw new BackendError('agent.unsupported', UNSUPPORTED_AGENT);
  }

  async 'agent.start'(): Promise<MethodResult<'agent.start'>> {
    throw new BackendError('agent.unsupported', UNSUPPORTED_AGENT);
  }

  async 'agent.load'(): Promise<MethodResult<'agent.load'>> {
    throw new BackendError('agent.unsupported', UNSUPPORTED_AGENT);
  }

  async 'agent.prompt'(): Promise<MethodResult<'agent.prompt'>> {
    throw new BackendError('agent.unsupported', UNSUPPORTED_AGENT);
  }

  async 'agent.cancel'(): Promise<MethodResult<'agent.cancel'>> {
    throw new BackendError('agent.unsupported', UNSUPPORTED_AGENT);
  }

  async 'agent.setModel'(): Promise<MethodResult<'agent.setModel'>> {
    throw new BackendError('agent.unsupported', UNSUPPORTED_AGENT);
  }

  async 'agent.permission.answer'(): Promise<MethodResult<'agent.permission.answer'>> {
    throw new BackendError('agent.unsupported', UNSUPPORTED_AGENT);
  }

  async 'agent.stop'(): Promise<MethodResult<'agent.stop'>> {
    throw new BackendError('agent.unsupported', UNSUPPORTED_AGENT);
  }

  async 'settings.get'(): Promise<MethodResult<'settings.get'>> {
    throw new BackendError('agent.unsupported', UNSUPPORTED_AGENT);
  }

  async 'settings.setOpenCode'(): Promise<MethodResult<'settings.setOpenCode'>> {
    throw new BackendError('agent.unsupported', UNSUPPORTED_AGENT);
  }

  async 'settings.setCustom'(): Promise<MethodResult<'settings.setCustom'>> {
    throw new BackendError('agent.unsupported', UNSUPPORTED_AGENT);
  }

  async 'settings.setDefaultModel'(): Promise<MethodResult<'settings.setDefaultModel'>> {
    throw new BackendError('agent.unsupported', UNSUPPORTED_AGENT);
  }

  async 'settings.setModelImageSupport'(): Promise<MethodResult<'settings.setModelImageSupport'>> {
    throw new BackendError('agent.unsupported', UNSUPPORTED_AGENT);
  }

  async 'settings.setWebsearch'(): Promise<MethodResult<'settings.setWebsearch'>> {
    throw new BackendError('agent.unsupported', UNSUPPORTED_AGENT);
  }

  async 'settings.setAutosave'(): Promise<MethodResult<'settings.setAutosave'>> {
    throw new BackendError('agent.unsupported', UNSUPPORTED_AGENT);
  }

  async 'settings.setCredit'(): Promise<MethodResult<'settings.setCredit'>> {
    throw new BackendError('agent.unsupported', UNSUPPORTED_AGENT);
  }

  async 'settings.refreshModels'(): Promise<MethodResult<'settings.refreshModels'>> {
    throw new BackendError('agent.unsupported', UNSUPPORTED_AGENT);
  }

  private createDoc(pkg: Package, name: string, originalBytes: Uint8Array | undefined): string {
    const docId = crypto.randomUUID();
    const doc = new Doc(pkg, coreRegistry, { newId: idGeneratorAfter(pkg) });
    const unsubscribe = doc.subscribe((event) => {
      this.emit('doc.changed', {
        docId,
        seq: event.seq,
        changed: [...event.changed],
        author: 'user',
      });
    });

    const record: DocRecord =
      originalBytes === undefined
        ? { doc, name, unsubscribe }
        : { doc, name, originalBytes, unsubscribe };
    this.docs.set(docId, record);
    return docId;
  }

  private snapshot(docId: string): MethodResult<'doc.snapshot'> {
    const record = this.requireDoc(docId);
    return { seq: record.doc.seq, package: toPackageJson(record.doc.pkg) };
  }

  private requireDoc(docId: string): DocRecord {
    const record = this.docs.get(docId);
    if (record === undefined) {
      throw new BackendError('doc.notFound', `Document not found: ${docId}`);
    }
    return record;
  }

  private emit<E extends EventName>(event: E, params: EventParams<E>): void {
    const set = this.handlers.get(event);
    if (set === undefined) {
      return;
    }
    for (const handler of set) {
      (handler as (value: EventParams<E>) => void)(params);
    }
  }
}

function toIssue(warning: XmlWarning | ContainerWarning): Issue {
  if (warning.code === 'xml.badValue') {
    const fieldPath = warning.field === '' ? warning.path : `${warning.path}${warning.field}`;
    return {
      code: warning.code,
      severity: 'warning',
      path: warning.path,
      params: { path: fieldPath, field: warning.field, message: warning.message },
    };
  }

  return {
    code: warning.code,
    severity: 'warning',
    path: warning.entry,
    params: { entry: warning.entry },
  };
}

const MIME_BY_EXTENSION: Readonly<Record<string, string>> = {
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  gif: 'image/gif',
  webp: 'image/webp',
  svg: 'image/svg+xml',
  mp3: 'audio/mpeg',
  ogg: 'audio/ogg',
  wav: 'audio/wav',
  mp4: 'video/mp4',
  webm: 'video/webm',
  html: 'text/html',
};

function mimeFor(name: string, category: MediaCategory): string {
  const extension = name.split('.').pop()?.toLowerCase() ?? '';
  const known = MIME_BY_EXTENSION[extension];
  if (known !== undefined) {
    return known;
  }
  switch (category) {
    case 'Images':
      return 'image/png';
    case 'Audio':
      return 'audio/mpeg';
    case 'Video':
      return 'video/mp4';
    case 'Html':
      return 'text/html';
  }
}
