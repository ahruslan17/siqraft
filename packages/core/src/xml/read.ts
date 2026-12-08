import {
  MEDIA_CATEGORIES,
  readSiq,
  type ContainerWarning,
  type MediaCategory,
  type ReadLimits,
} from '../container/index.js';
import type { MediaEntry, Package } from '../model/index.js';
import { createIdGenerator } from '../model/index.js';
import { readPackageTree } from './convert.js';
import { isBlankXmlBytes } from './decode.js';
import { parseXml, type XmlNode } from './tree.js';
import type { ReadXmlContext, ReadXmlInput, ReadXmlResult, XmlWarning } from './types.js';

/**
 * Read `content.xml` (plus optional v4 `Texts/*.xml`) into the package model.
 * v4 input is upgraded to v5 while reading (content-xml.md §9, ticket C03).
 *
 * @throws {SiqReadError} on DTD, unsupported encoding/version or malformed XML.
 */
export function readContentXml(input: ReadXmlInput, ctx: ReadXmlContext): ReadXmlResult {
  const contentRoot = parseXml(input.contentXml);
  const extras: { authorsXml?: XmlNode; sourcesXml?: XmlNode } = {};
  if (input.authorsXml !== undefined && !isBlankXmlBytes(input.authorsXml)) {
    extras.authorsXml = parseXml(input.authorsXml);
  }
  if (input.sourcesXml !== undefined && !isBlankXmlBytes(input.sourcesXml)) {
    extras.sourcesXml = parseXml(input.sourcesXml);
  }

  const { package: pkg, warnings } = readPackageTree(contentRoot, ctx.newId, extras);
  return { package: pkg, warnings };
}

/**
 * Read a `.siq` archive: container (`readSiq`) plus `content.xml` model plus
 * media, `quality` and unknown entries (docs/format/container.md §8, §10).
 */
export function readPackage(
  bytes: Uint8Array,
  opts?: { limits?: Partial<ReadLimits> },
): { package: Package; warnings: (XmlWarning | ContainerWarning)[] } {
  const raw = readSiq(bytes, opts?.limits);

  const input: {
    contentXml: Uint8Array;
    authorsXml?: Uint8Array;
    sourcesXml?: Uint8Array;
  } = { contentXml: raw.contentXml };
  if (raw.authorsXml !== undefined) {
    input.authorsXml = raw.authorsXml;
  }
  if (raw.sourcesXml !== undefined) {
    input.sourcesXml = raw.sourcesXml;
  }

  // The caller owns id generation; readPackage is the only entry point that
  // does not expose it, so each call gets an independent sequence.
  const xml = readContentXml(input, { newId: createIdGenerator() });

  const media: Record<MediaCategory, MediaEntry[]> = {
    Images: [],
    Audio: [],
    Video: [],
    Html: [],
  };
  for (const category of MEDIA_CATEGORIES) {
    const files = raw.media.get(category);
    if (files === undefined) {
      continue;
    }
    media[category] = [...files.values()].map((file) => ({
      name: file.name,
      size: file.entry.size,
      data: () => file.data(),
    }));
  }

  const pkg: Package = {
    ...xml.package,
    quality: raw.quality,
    media,
    unknownEntries: raw.unknown,
  };

  return { package: pkg, warnings: [...xml.warnings, ...raw.warnings] };
}
