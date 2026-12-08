import {
  readPackage,
  type ContainerWarning,
  type Issue,
  type Package,
  type XmlWarning,
} from '@siqraft/core';

/**
 * Serializes and deserializes `.siq` bytes. The writer is injected because the
 * core ZIP writer (C06) is not merged yet; once it is, wire it in one line.
 */
export interface PackageCodec {
  read(bytes: Uint8Array): { package: Package; warnings: Issue[] };
  write(pkg: Package): Uint8Array;
}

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
