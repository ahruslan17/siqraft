import { SaxesParser } from 'saxes';

import { SiqReadError } from '../container/index.js';
import { decodeXmlBytes } from './decode.js';
import { xmlError } from './errors.js';

export interface XmlNode {
  /** Local name (namespace prefix removed); element names are compared verbatim. */
  readonly name: string;
  readonly attributes: ReadonlyMap<string, string>;
  readonly content: (string | XmlNode)[];
  /** `<x />` rather than `<x></x>` (SIPackages skips self-closing `param`). */
  readonly selfClosing: boolean;
  /** Location used in warnings, e.g. `package/rounds[1]/round[1]/themes[1]`. */
  readonly path: string;
}

export function elementChildren(node: XmlNode): XmlNode[] {
  return node.content.filter((item): item is XmlNode => typeof item !== 'string');
}

export function childElements(node: XmlNode, name: string): XmlNode[] {
  return elementChildren(node).filter((child) => child.name === name);
}

export function firstChild(node: XmlNode, name: string): XmlNode | undefined {
  return elementChildren(node).find((child) => child.name === name);
}

/** All matching descendants in document order (like SIPackages reading until an end tag). */
export function findDescendants(node: XmlNode, name: string): XmlNode[] {
  const result: XmlNode[] = [];
  for (const child of elementChildren(node)) {
    if (child.name === name) {
      result.push(child);
    }
    result.push(...findDescendants(child, name));
  }
  return result;
}

export function firstDescendant(node: XmlNode, name: string): XmlNode | undefined {
  for (const child of elementChildren(node)) {
    if (child.name === name) {
      return child;
    }
    const nested = firstDescendant(child, name);
    if (nested !== undefined) {
      return nested;
    }
  }
  return undefined;
}

/** Text content of an element, with XML line endings normalized to `\n`. */
export function textContent(node: XmlNode): string {
  const raw = node.content
    .map((item) => (typeof item === 'string' ? item : textContent(item)))
    .join('');
  return raw.replace(/\r\n?/g, '\n');
}

function localName(name: string): string {
  const colon = name.indexOf(':');
  return colon === -1 ? name : name.slice(colon + 1);
}

function nextPath(parent: XmlNode | undefined, name: string): string {
  if (parent === undefined) {
    return name;
  }
  const index = elementChildren(parent).filter((child) => child.name === name).length + 1;
  return `${parent.path}/${name}[${index}]`;
}

function buildTree(text: string): XmlNode {
  const parser = new SaxesParser({ xmlns: false });
  const stack: XmlNode[] = [];
  let root: XmlNode | undefined;

  parser.on('doctype', () => {
    throw xmlError('siq.dtdForbidden', 'DOCTYPE declarations are not allowed');
  });

  parser.on('error', (error: Error) => {
    throw xmlError('siq.corrupt', `Malformed XML: ${error.message}`);
  });

  parser.on('opentag', (tag) => {
    const parent = stack[stack.length - 1];
    const name = localName(tag.name);
    const attributes = new Map<string, string>();
    for (const [key, value] of Object.entries(tag.attributes)) {
      attributes.set(localName(key), value);
    }
    const node: XmlNode = {
      name,
      attributes,
      content: [],
      selfClosing: tag.isSelfClosing,
      path: nextPath(parent, name),
    };
    if (parent === undefined) {
      root = node;
    } else {
      parent.content.push(node);
    }
    stack.push(node);
  });

  parser.on('text', (data: string) => {
    const current = stack[stack.length - 1];
    current?.content.push(data);
  });

  parser.on('cdata', (data: string) => {
    const current = stack[stack.length - 1];
    current?.content.push(data);
  });

  parser.on('closetag', () => {
    stack.pop();
  });

  try {
    parser.write(text).close();
  } catch (error) {
    if (error instanceof SiqReadError) {
      throw error;
    }
    throw xmlError('siq.corrupt', `Malformed XML: ${String(error)}`);
  }

  if (root === undefined) {
    throw xmlError('siq.corrupt', 'XML document has no root element');
  }
  return root;
}

/**
 * Parse an XML document into a small element tree. DTDs are rejected before
 * parsing (INV-S3); namespaces are ignored and elements are matched by local
 * name (docs/format/content-xml.md §8).
 */
export function parseXml(bytes: Uint8Array): XmlNode {
  const text = decodeXmlBytes(bytes);
  if (/<!DOCTYPE/i.test(text)) {
    throw xmlError('siq.dtdForbidden', 'DOCTYPE declarations are not allowed');
  }
  return buildTree(text);
}
