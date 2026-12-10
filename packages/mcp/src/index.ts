export {
  FileBackend,
  type ApplyReport,
  type CommandBackend,
  type HistoryReport,
  type McpBackend,
  type SaveReport,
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
  BridgeFrameReader,
  BridgeProtocolError,
  encodeBridgeFrame,
  isBridgeMethod,
  parseBridgeRequest,
  parseBridgeResponse,
  type BridgeApplyReport,
  type BridgeConfirm,
  type BridgeConfirmRequest,
  type BridgeErrorBody,
  type BridgeHistoryChange,
  type BridgeHistoryEntry,
  type BridgeHistoryOptions,
  type BridgeIssue,
  type BridgeMediaEntry,
  type BridgeMethod,
  type BridgeRequest,
  type BridgeResponse,
  type BridgeSaveOptions,
  type BridgeSaveReport,
  type BridgeSnapshot,
} from './live-protocol.js';
export {
  requestBridge,
  unwireOpCalls,
  wireOpCalls,
  type BridgeClientOptions,
} from '@siqraft/commands';
export {
  GUIDE_TOOL,
  mcpInputSchema,
  toolDefinition,
  toolDefinitions,
  toolDescription,
  type ToolDefinition,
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
