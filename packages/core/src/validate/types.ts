import type { ContainerWarning } from '../container/index.js';
import type { NodeId } from '../model/index.js';

export type Severity = 'error' | 'warning';

/**
 * A validator finding. `code` is stable and localized separately through the
 * tables in `messages.{ru,en}.ts`; `path` is a document path (`""` for the
 * package, `r1.t2.q3`, or `Images/file.png` for media entries).
 */
export interface Issue {
  code: string;
  severity: Severity;
  path: string;
  nodeId?: NodeId;
  params: Record<string, string | number>;
}

/**
 * Reader warning shape from `readContentXml` (C02). The validator accepts it
 * structurally so `packages/core` does not have to depend on the XML module.
 */
export interface XmlWarning {
  code: string;
  path: string;
  message?: string;
}

export interface ValidateOptions {
  /** Size of the written `.siq` in bytes, when known. */
  packageBytes?: number;
  /** Warnings produced by `readSiq` (container.md §10). */
  containerWarnings?: readonly ContainerWarning[];
  /** Warnings produced by `readContentXml` (content-xml.md §12 item 10). */
  xmlWarnings?: readonly XmlWarning[];
}
