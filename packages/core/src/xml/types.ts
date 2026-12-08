import type { NodeId, Package } from '../model/index.js';

/** Warning produced while reading `content.xml` (docs/format/content-xml.md §12 item 10). */
export interface XmlWarning {
  readonly code: 'xml.badValue';
  /**
   * Model node path in NodeRef form: `""` for the package, `r1` for a round,
   * `r1.t2` for a theme, `r1.t2.q3` for a question (C01 `NodeRef`).
   */
  readonly path: string;
  /**
   * Field inside the node, e.g. `@difficulty` or
   * `params.question.items[2]@duration` (array indices are 0-based).
   */
  readonly field: string;
  readonly message: string;
}

export interface ReadXmlInput {
  readonly contentXml: Uint8Array;
  readonly authorsXml?: Uint8Array;
  readonly sourcesXml?: Uint8Array;
}

export interface ReadXmlContext {
  readonly newId: () => NodeId;
}

export interface ReadXmlResult {
  readonly package: Package;
  readonly warnings: XmlWarning[];
}
