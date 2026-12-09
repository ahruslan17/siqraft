import { resolve } from 'node:path';

import { describe, expect, it } from 'vitest';

import { isSmokeRun, openPathFromArgv, parseOpenPath } from './args.js';

const ELECTRON = '/repo/node_modules/electron/dist/electron';
const MAIN = '/repo/apps/desktop/dist/main.js';

describe('parseOpenPath', () => {
  it('returns undefined when there is no package argument', () => {
    expect(parseOpenPath([ELECTRON, MAIN])).toBeUndefined();
    expect(parseOpenPath([])).toBeUndefined();
  });

  it('finds a .siq argument after the Electron and app arguments', () => {
    expect(parseOpenPath([ELECTRON, MAIN, '/tmp/My Pack.siq'])).toBe('/tmp/My Pack.siq');
  });

  it('accepts the extension in any case and returns the first match', () => {
    expect(parseOpenPath([ELECTRON, MAIN, 'a.SIQ', 'b.siq'])).toBe('a.SIQ');
  });

  it('ignores switches, switch values and non-package arguments', () => {
    expect(
      parseOpenPath([ELECTRON, '--headless', MAIN, '--open=x.siq', 'notes.txt']),
    ).toBeUndefined();
  });
});

describe('isSmokeRun', () => {
  it('detects the --smoke switch anywhere in argv', () => {
    expect(isSmokeRun([ELECTRON, MAIN, '--smoke', 'fixtures/si/test.siq'])).toBe(true);
    expect(isSmokeRun([ELECTRON, MAIN, '--smoke'])).toBe(true);
  });

  it('does not treat other switches or arguments as the smoke run', () => {
    expect(isSmokeRun([ELECTRON, MAIN, 'fixtures/si/test.siq'])).toBe(false);
    expect(isSmokeRun([ELECTRON, '--smoke-test', MAIN])).toBe(false);
  });
});

describe('openPathFromArgv', () => {
  it('resolves a relative path against the working directory', () => {
    // Resolve on the same host as the implementation, so the separator matches
    // (`\` on Windows, `/` on POSIX) while the assertion stays identical.
    expect(openPathFromArgv([ELECTRON, MAIN, 'fixtures/test.siq'], '/repo')).toBe(
      resolve('/repo', 'fixtures/test.siq'),
    );
  });

  it('keeps an absolute path unchanged', () => {
    expect(openPathFromArgv([ELECTRON, MAIN, '/tmp/test.siq'], '/repo')).toBe('/tmp/test.siq');
  });

  it('returns undefined when the argv has no package', () => {
    expect(openPathFromArgv([ELECTRON, MAIN], '/repo')).toBeUndefined();
  });
});
