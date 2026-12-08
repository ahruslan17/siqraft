import { existsSync, readFileSync } from 'node:fs';

import {
  createEmptyPackage,
  createIdGenerator,
  readPackage,
  writePackage,
  type ContainerWarning,
  type Package,
  type XmlWarning,
} from '@siqraft/core';

import { CliError } from './errors.js';
import { atomicWrite } from './fs.js';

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

export interface CreatePackageOptions {
  readonly force: boolean;
}

/** Serializes a new empty package through core and writes it atomically. */
export function createPackage(file: string, name: string, options: CreatePackageOptions): void {
  if (!options.force && existsSync(file)) {
    throw new CliError('output.exists', `File already exists: ${file}`, 2);
  }

  const pkg = createEmptyPackage(createIdGenerator(), name);
  atomicWrite(file, writePackage(pkg));
}

/** Writes a model atomically, replacing an existing output file. */
export function writePackageFile(file: string, pkg: Package): void {
  atomicWrite(file, writePackage(pkg));
}
