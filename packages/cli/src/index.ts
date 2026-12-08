export const PACKAGE_NAME = '@siqraft/cli';

export { createProgram, runCli } from './cli.js';
export {
  applyOpCalls,
  createPackageIdGenerator,
  prepareOpCall,
  prepareOpCalls,
  type OpTransportOptions,
  type OpTransportResult,
} from './ops-transport.js';
