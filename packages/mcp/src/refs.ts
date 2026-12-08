/**
 * Node path helpers live in `@siqraft/commands`, shared by CLI and MCP.
 * This module keeps the MCP import path stable (K01).
 */
export {
  describeChanged,
  describeCreated,
  describeRef,
  pathIndex,
  type CreatedRefView,
  type NodeRefView,
} from '@siqraft/commands';
