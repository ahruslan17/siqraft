import { MEDIA_CATEGORIES, type MediaCategory, type Package } from '@siqraft/core';
import { PackageJsonSchema, type MediaInfo, type PackageJson } from '@siqraft/protocol';

/** Model → transport shape: media becomes name/size, raw ZIP entries are dropped. */
export function toPackageJson(pkg: Package): PackageJson {
  const media = Object.fromEntries(
    MEDIA_CATEGORIES.map((category) => [
      category,
      pkg.media[category].map((entry): MediaInfo => ({ name: entry.name, size: entry.size })),
    ]),
  ) as Record<MediaCategory, MediaInfo[]>;

  const json: PackageJson = {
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
    tags: [...pkg.tags],
    global: pkg.global,
    info: pkg.info,
    rounds: pkg.rounds,
    quality: pkg.quality,
    media,
  };

  return PackageJsonSchema.parse(json);
}
