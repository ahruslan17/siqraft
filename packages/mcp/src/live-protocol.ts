/**
 * The bridge wire contract now lives in `@siqraft/commands` (K06), so the CLI,
 * MCP and server share one definition. This module keeps the MCP path stable.
 */
export {
  BRIDGE_METHODS,
  MAX_BRIDGE_FRAME_BYTES,
  BridgeCallError,
  BridgeProtocolError,
  encodeBridgeFrame,
  isBridgeMethod,
  parseBridgeRequest,
  parseBridgeResponse,
  type BridgeApplyReport,
  type BridgeConfirm,
  type BridgeConfirmRequest,
  type BridgeErrorBody,
  type BridgeHistoryEntry,
  type BridgeHistoryChange,
  type BridgeHistoryOptions,
  type BridgeIssue,
  type BridgeMediaEntry,
  type BridgeMethod,
  type BridgeRequest,
  type BridgeResponse,
  type BridgeSaveOptions,
  type BridgeSaveReport,
  type BridgeSnapshot,
} from '@siqraft/commands';
