import type { MediaCategory } from '../container/index.js';

const MB = 1024 * 1024;

/**
 * SIPackages `Models/Quality.cs` recommended media sizes (game-rules.md §4).
 * Exported so the UI can warn before an upload reaches the validator.
 */
export const MEDIA_QUALITY_SIZE_LIMITS: Readonly<Record<MediaCategory, number>> = {
  Images: 1 * MB,
  Audio: 5 * MB,
  Video: 10 * MB,
  Html: 10 * MB,
};

/** SIPackages `Models/Quality.cs` allowed extensions (game-rules.md §4). */
export const MEDIA_QUALITY_EXTENSIONS: Readonly<Record<MediaCategory, readonly string[]>> = {
  Images: ['.jpg', '.jpe', '.jpeg', '.png', '.gif', '.webp', '.avif'],
  Audio: ['.mp3', '.opus'],
  Video: ['.mp4'],
  Html: ['.html'],
};
