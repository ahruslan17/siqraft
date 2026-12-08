import { SiqReadError } from '../container/types.js';

/** XML reader error codes (added to the shared union in `container/types.ts`). */
export type SiqXmlErrorCode =
  | 'siq.dtdForbidden'
  | 'siq.badEncoding'
  | 'siq.unsupportedVersion'
  | 'siq.v4NotImplemented'
  | 'siq.corrupt';

export function xmlError(code: SiqXmlErrorCode, message: string): SiqReadError {
  return new SiqReadError(code, message);
}

/** Errors raised while serializing a package (docs/tickets/C04.md, C06.md). */
export type SiqWriteErrorCode = 'siq.invalidXmlChar' | 'siq.tooLargeForZip';

/**
 * Thrown while serializing a package. `path` points at the offending node or
 * attribute for `siq.invalidXmlChar`; container-level codes (`siq.tooLargeForZip`)
 * have no single node and leave it undefined.
 */
export class SiqWriteError extends Error {
  readonly code: SiqWriteErrorCode;
  readonly path: string | undefined;

  constructor(code: SiqWriteErrorCode, message: string, path?: string) {
    super(message);
    this.name = 'SiqWriteError';
    this.code = code;
    this.path = path;
  }
}

export function writeError(code: SiqWriteErrorCode, message: string, path?: string): SiqWriteError {
  return new SiqWriteError(code, message, path);
}
