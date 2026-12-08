import { posix, win32 } from 'node:path';

function fold(path: string, platform: NodeJS.Platform): string {
  // Windows paths are case-insensitive; both arguments have already been
  // resolved with realpath, so folding the strings is safe.
  return platform === 'win32' ? path.toLowerCase() : path;
}

/** True when `target` is `root` itself or a path inside it. */
export function isPathInside(
  root: string,
  target: string,
  platform: NodeJS.Platform = process.platform,
): boolean {
  const paths = platform === 'win32' ? win32 : posix;
  const rel = paths.relative(fold(root, platform), fold(target, platform));
  return rel === '' || (!rel.startsWith('..') && !paths.isAbsolute(rel));
}
