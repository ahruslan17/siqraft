export { coreCodec, readCodecPart, type PackageCodec } from './codec.js';
export { RENAME_ATTEMPTS, RENAME_RETRY_DELAY_MS, renameWithRetry } from './atomic-write.js';
export { nodeFsAdapter, type FileStat, type FsAdapter } from './fs-adapter.js';
export {
  AUTOSAVE_DEBOUNCE_MS,
  AUTOSAVE_MAX_DELAY_MS,
  DocumentError,
  DocumentService,
  RECOVERY_FLUSH_INTERVAL_MS,
  type AutosaveConfig,
  type AutosaveEvent,
  type ChangedEvent,
  type CreditConfig,
  type CreditOptOutPort,
  type DocHandle,
  type DocumentErrorCode,
  type HistoryMeta,
  type HistoryResult,
  type OpenResult,
  type RecoverableDocument,
  type RecoverResult,
  type SaveOptions,
  type SaveResult,
  type SavedEvent,
} from './document-service.js';
