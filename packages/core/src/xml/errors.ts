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
