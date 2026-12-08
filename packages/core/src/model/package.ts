import { emptyInfo, type NodeId, type Package } from './types.js';

/**
 * Creates a package with no rounds. Defaults follow content-xml.md §2 and
 * dump.md: version 5, difficulty 5, empty strings and lists.
 */
export function createEmptyPackage(newId: () => NodeId, name = ''): Package {
  return {
    id: newId(),
    name,
    version: 5,
    packageId: '',
    restriction: '',
    date: '',
    publisher: '',
    contactUri: '',
    difficulty: 5,
    logo: '',
    language: '',
    tags: [],
    global: { authors: [], sources: [] },
    info: emptyInfo(),
    rounds: [],
    quality: false,
    media: {
      Images: [],
      Audio: [],
      Video: [],
      Html: [],
    },
    unknownEntries: [],
  };
}
