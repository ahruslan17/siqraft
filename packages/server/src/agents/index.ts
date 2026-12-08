export {
  AgentManager,
  DEFAULT_PERMISSION_TIMEOUT_MS,
  type AgentManagerBridge,
  type AgentManagerOptions,
  type PackageTreeProvider,
  type PromptContext,
  type SpawnAgent,
} from './manager.js';
export { AgentError, type AgentErrorCode } from './errors.js';
export { agentMethods, type AgentMethodHandlers, type AgentMethodName } from './methods.js';
export {
  agentProfileMethods,
  type AgentProfileMethodHandlers,
  type AgentProfileMethodName,
} from './profile-methods.js';
export {
  AgentProfiles,
  BUILTIN_AGENT_PROFILES,
  CustomProfileStore,
  DEFAULT_DETECT_TIMEOUT_MS,
  detectAgent,
  type AgentDetectResult,
  type AgentDetectSpec,
  type AgentInstallText,
  type AgentProfileView,
  type AgentProfilesOptions,
  type BuiltinAgentProfile,
  type DetectAgentOptions,
  type SaveCustomProfileInput,
} from './profiles.js';
export {
  AGENT_EVENT_NAMES,
  type AgentEventEmitter,
  type AgentEventName,
  type AgentProfile,
  type AgentSessionInfo,
  type AgentSessionStatus,
} from './types.js';
