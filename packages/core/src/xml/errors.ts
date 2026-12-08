import { SiqReadError } from '../container/index.js';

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

/** Errors raised while serializing a package (docs/tickets/C04.md). */
export type SiqWriteErrorCode = 'siq.invalidXmlChar';

/**
 * Thrown by `writeContentXml` when the model contains a character XML 1.0
 * cannot represent. `path` points at the offending node or attribute.
 */
export class SiqWriteError extends Error {
  readonly code: SiqWriteErrorCode;
  readonly path: string;

  constructor(code: SiqWriteErrorCode, message: string, path: string) {
    super(message);
    this.name = 'SiqWriteError';
    this.code = code;
    this.path = path;
  }
}

export function writeError(code: SiqWriteErrorCode, message: string, path: string): SiqWriteError {
  return new SiqWriteError(code, message, path);
}
