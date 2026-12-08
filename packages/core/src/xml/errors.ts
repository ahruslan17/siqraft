import { SiqReadError, type SiqReadErrorCode } from '../container/index.js';

/**
 * Error codes raised by the XML reader. `SiqReadErrorCode` in `container/` is
 * owned by the container tickets; this ticket adds its codes through a cast
 * instead of editing that file (C02 scope).
 */
export type SiqXmlErrorCode =
  | 'siq.dtdForbidden'
  | 'siq.badEncoding'
  | 'siq.unsupportedVersion'
  | 'siq.v4NotImplemented'
  | 'siq.corrupt';

export function xmlError(code: SiqXmlErrorCode, message: string): SiqReadError {
  return new SiqReadError(code as SiqReadErrorCode, message);
}
