import { readFileSync } from 'node:fs';

import { readPackage, type ContainerWarning, type Package, type XmlWarning } from '@siqraft/core';

export interface LoadedPackage {
  readonly pkg: Package;
  readonly warnings: ReadonlyArray<ContainerWarning | XmlWarning>;
  readonly bytes: Uint8Array;
}

/** Reads a `.siq` file; read failures propagate and become exit code 3. */
export function loadPackage(file: string): LoadedPackage {
  const bytes = readFileSync(file);
  const { package: pkg, warnings } = readPackage(bytes);
  return { pkg, warnings, bytes };
}

export function splitWarnings(warnings: ReadonlyArray<ContainerWarning | XmlWarning>): {
  containerWarnings: ContainerWarning[];
  xmlWarnings: XmlWarning[];
} {
  const containerWarnings: ContainerWarning[] = [];
  const xmlWarnings: XmlWarning[] = [];

  for (const warning of warnings) {
    if ('entry' in warning) {
      containerWarnings.push(warning);
    } else {
      xmlWarnings.push(warning);
    }
  }

  return { containerWarnings, xmlWarnings };
}
