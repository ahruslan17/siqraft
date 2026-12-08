import {
  MEDIA_CATEGORIES,
  MEDIA_QUALITY_EXTENSIONS,
  MEDIA_QUALITY_SIZE_LIMITS,
  type MediaCategory,
  type Param,
  type ContentItem,
} from '@siqraft/core';
import type { PackageJson } from '@siqraft/protocol';

export type MediaKind = 'image' | 'audio' | 'video';

/** Content item type → media category (content-xml.md §5). */
export const CATEGORY_BY_KIND: Readonly<Record<MediaKind, MediaCategory>> = {
  image: 'Images',
  audio: 'Audio',
  video: 'Video',
};

export const KIND_BY_CATEGORY: Readonly<Record<MediaCategory, MediaKind | 'html'>> = {
  Images: 'image',
  Audio: 'audio',
  Video: 'video',
  Html: 'html',
};

export function categoryForType(type: string): MediaCategory | undefined {
  switch (type) {
    case 'image':
      return 'Images';
    case 'audio':
      return 'Audio';
    case 'video':
      return 'Video';
    case 'html':
      return 'Html';
    default:
      return undefined;
  }
}

/** Accept attribute for `<input type=file>` from the validator extensions. */
export function acceptFor(category: MediaCategory): string {
  return MEDIA_QUALITY_EXTENSIONS[category].join(',');
}

export function maxSizeFor(category: MediaCategory): number {
  return MEDIA_QUALITY_SIZE_LIMITS[category];
}

export function extensionsFor(category: MediaCategory): string {
  return MEDIA_QUALITY_EXTENSIONS[category].join(' ');
}

export function categoryForFile(file: {
  readonly name: string;
  readonly type: string;
}): MediaCategory | undefined {
  if (file.type.startsWith('image/')) {
    return 'Images';
  }
  if (file.type.startsWith('audio/')) {
    return 'Audio';
  }
  if (file.type.startsWith('video/')) {
    return 'Video';
  }
  if (file.type === 'text/html') {
    return 'Html';
  }

  const extension = `.${file.name.split('.').pop()?.toLowerCase() ?? ''}`;
  for (const category of MEDIA_CATEGORIES) {
    if (MEDIA_QUALITY_EXTENSIONS[category].includes(extension)) {
      return category;
    }
  }
  return undefined;
}

/** Localised byte size for the media list and the upload hint. */
export function formatBytes(bytes: number, lang: 'ru' | 'en'): string {
  const units = lang === 'ru' ? ['Б', 'КБ', 'МБ', 'ГБ'] : ['B', 'KB', 'MB', 'GB'];
  let value = bytes;
  let unit = 0;
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024;
    unit += 1;
  }
  const rounded = value >= 10 || unit === 0 ? Math.round(value) : Math.round(value * 10) / 10;
  const text = lang === 'ru' ? String(rounded).replace('.', ',') : String(rounded);
  return `${text} ${units[unit] ?? units[units.length - 1]}`;
}

export interface MediaReference {
  readonly category: MediaCategory;
  readonly name: string;
  readonly paths: string[];
}

function visitParams(params: readonly Param[], visit: (item: ContentItem) => void): void {
  for (const param of params) {
    if (param.kind === 'content') {
      for (const item of param.items) {
        visit(item);
      }
    } else if (param.kind === 'group') {
      visitParams(param.params, visit);
    }
  }
}

/**
 * References in the snapshot, including dangling ones. `media.list` only knows
 * stored files, so the panel uses this map to show "file missing" tiles.
 */
export function collectMediaReferences(pkg: PackageJson): Map<string, MediaReference> {
  const references = new Map<string, MediaReference>();

  const add = (category: MediaCategory, name: string, path: string): void => {
    const key = `${category}\u0000${name}`;
    const current = references.get(key);
    if (current === undefined) {
      references.set(key, { category, name, paths: [path] });
    } else if (!current.paths.includes(path)) {
      current.paths.push(path);
    }
  };

  if (pkg.logo.startsWith('@')) {
    add('Images', pkg.logo.slice(1), '');
  }

  for (const [roundIndex, round] of pkg.rounds.entries()) {
    for (const [themeIndex, theme] of round.themes.entries()) {
      for (const [questionIndex, question] of theme.questions.entries()) {
        const path = `r${roundIndex + 1}.t${themeIndex + 1}.q${questionIndex + 1}`;
        const visit = (item: ContentItem): void => {
          if (!item.isRef) {
            return;
          }
          const category = categoryForType(item.type);
          if (category !== undefined) {
            add(category, item.value, path);
          }
        };
        visitParams(question.params, visit);
        for (const step of question.script ?? []) {
          visitParams(step.params, visit);
        }
      }
    }
  }

  return references;
}

export function referenceKey(category: MediaCategory, name: string): string {
  return `${category}\u0000${name}`;
}
