import {
  readPackage,
  writePackage,
  type ContainerWarning,
  type Issue,
  type Package,
  type XmlWarning,
} from '@siqraft/core';

/** Serializes and deserializes `.siq` bytes. */
export interface PackageCodec {
  read(bytes: Uint8Array): { package: Package; warnings: Issue[] };
  write(pkg: Package): Uint8Array;
}

/**
 * Production codec: core `readPackage` (which includes `readSiq`) and
 * `writePackage`. Tests may pass a simpler in-memory codec to DocumentService.
 */
export const coreCodec: PackageCodec = {
  read: readCodecPart,
  write: (pkg) => writePackage(pkg),
};

/**
 * Reading half of the production codec: core `readSiq` plus `readPackage`.
 *
 * Core returns reader warnings in their own shapes. The service exposes them as
 * validator `Issue`s so the same type travels through the Backend API.
 */
export function readCodecPart(bytes: Uint8Array): { package: Package; warnings: Issue[] } {
  const { package: pkg, warnings } = readPackage(bytes);
  return { package: pkg, warnings: warnings.map(toIssue) };
}

function toIssue(warning: XmlWarning | ContainerWarning): Issue {
  if ('entry' in warning) {
    return {
      code: warning.code,
      severity: 'warning',
      path: warning.entry,
      params: { entry: warning.entry },
    };
  }

  return {
    code: warning.code,
    severity: 'warning',
    path: warning.path,
    params: { path: warning.path, field: warning.field },
  };
}
