export {
  FileBackend,
  type ApplyReport,
  type FileBackendOptions,
  type MaybePromise,
  type McpBackend,
  type SaveReport,
  type SnapshotInfo,
} from './backend.js';
export { createMcpServer } from './server.js';
export { serveFileMcp, type ServeFileOptions } from './serve.js';
export {
  LiveBackend,
  serveLiveMcp,
  type LiveBackendOptions,
  type ServeLiveOptions,
} from './live.js';
export {
  BRIDGE_METHODS,
  MAX_BRIDGE_FRAME_BYTES,
  BridgeCallError,
  BridgeProtocolError,
  encodeBridgeFrame,
  isBridgeMethod,
  parseBridgeRequest,
  parseBridgeResponse,
  type BridgeErrorBody,
  type BridgeMethod,
  type BridgeRequest,
  type BridgeResponse,
} from './live-protocol.js';
export {
  MEDIA_ADD_OP,
  opToolDefinition,
  opToolDefinitions,
  opToolName,
  queryToolDefinition,
  queryToolDefinitions,
  queryToolName,
  withMediaFile,
  type ToolDefinition,
  type ToolKind,
} from './tool-definitions.js';
export type { IssueView } from './issues.js';
export { issueKey, issueMessage, newErrors, toIssueView } from './issues.js';
export {
  describeChanged,
  describeCreated,
  describeRef,
  pathIndex,
  type CreatedRefView,
  type NodeRefView,
} from './refs.js';

export const PACKAGE_NAME = '@siqraft/mcp';
