import { applyCredit } from '../credit.js';
import { emptyInfo, type NodeId, type Package } from './types.js';

/** `R-CREDIT-2`: options for user-facing package creation. */
export interface CreateEmptyPackageOptions {
  /**
   * Seeds `info.comments` with the Siqraft credit block (R-CREDIT-1). Off by
   * default so existing tests and recovery of older documents stay unchanged.
   */
  readonly credit?: boolean;
  /**
   * `R-CREDIT-4`: package language, usually the UI language at creation time.
   * It selects the credit block language and is stored in `package.language`.
   */
  readonly language?: string;
}

/**
 * Creates a package with no rounds. Defaults follow content-xml.md §2 and
 * dump.md: version 5, difficulty 5, empty strings and lists.
 */
export function createEmptyPackage(
  newId: () => NodeId,
  name = '',
  options: CreateEmptyPackageOptions = {},
): Package {
  const info = emptyInfo();
  const language = options.language ?? '';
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
    language,
    tags: [],
    global: { authors: [], sources: [] },
    // Empty language at creation → EN block (docs/research/pack-credit.md §4);
    // `R-CREDIT-4` passes the UI language so new packages follow it.
    info: options.credit === true ? { ...info, comments: applyCredit('', language) } : info,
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
