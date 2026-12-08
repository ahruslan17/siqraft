import { z } from 'zod';

import { MEDIA_CATEGORIES, type MediaCategory } from '../container/index.js';
import type { GlobalData, Info, NodeId, Package } from '../model/index.js';
import { defineQuery } from './registry.js';

export interface MediaCategoryCount {
  readonly count: number;
  readonly bytes: number;
}

export interface PackageCounts {
  readonly rounds: number;
  readonly themes: number;
  readonly questions: number;
  /** Every media category is present, including empty ones. */
  readonly media: Record<MediaCategory, MediaCategoryCount>;
  /** Total bytes of all media files. */
  readonly bytes: number;
}

export interface PackageInfoResult {
  readonly id: NodeId;
  readonly name: string;
  readonly version: 5;
  readonly packageId: string;
  readonly restriction: string;
  readonly date: string;
  readonly publisher: string;
  readonly contactUri: string;
  readonly difficulty: number;
  readonly logo: string;
  readonly language: string;
  readonly tags: readonly string[];
  readonly global: GlobalData;
  readonly info: Info;
  readonly quality: boolean;
  readonly counts: PackageCounts;
}

function countMedia(pkg: Package): {
  media: Record<MediaCategory, MediaCategoryCount>;
  bytes: number;
} {
  const media = Object.fromEntries(
    MEDIA_CATEGORIES.map((category) => {
      const entries = pkg.media[category];
      const bytes = entries.reduce((total, entry) => total + entry.size, 0);
      return [category, { count: entries.length, bytes }];
    }),
  ) as Record<MediaCategory, MediaCategoryCount>;

  const bytes = MEDIA_CATEGORIES.reduce((total, category) => total + media[category].bytes, 0);

  return { media, bytes };
}

export const packageInfoQuery = defineQuery({
  name: 'package.info',
  description: 'Return package metadata and node/media counts',
  params: z.strictObject({}),
  run(pkg): PackageInfoResult {
    const { media, bytes } = countMedia(pkg);
    const themes = pkg.rounds.reduce((total, round) => total + round.themes.length, 0);
    const questions = pkg.rounds.reduce(
      (total, round) =>
        total + round.themes.reduce((roundTotal, theme) => roundTotal + theme.questions.length, 0),
      0,
    );

    return {
      id: pkg.id,
      name: pkg.name,
      version: pkg.version,
      packageId: pkg.packageId,
      restriction: pkg.restriction,
      date: pkg.date,
      publisher: pkg.publisher,
      contactUri: pkg.contactUri,
      difficulty: pkg.difficulty,
      logo: pkg.logo,
      language: pkg.language,
      tags: pkg.tags,
      global: pkg.global,
      info: pkg.info,
      quality: pkg.quality,
      counts: {
        rounds: pkg.rounds.length,
        themes,
        questions,
        media,
        bytes,
      },
    };
  },
});
