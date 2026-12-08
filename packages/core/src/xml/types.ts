import type { NodeId, Package } from '../model/index.js';

/** Warning produced while reading `content.xml` (docs/format/content-xml.md §12 item 10). */
export interface XmlWarning {
  readonly code: 'xml.badValue';
  /** Path of the offending attribute or element, e.g. `package/rounds[1]/round[1]/@name`. */
  readonly path: string;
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
