import { homedir } from 'node:os';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import { defaultDataDir } from './server.js';

describe('defaultDataDir', () => {
  it('uses %LOCALAPPDATA%\\Siqraft on Windows', () => {
    const localAppData = 'C:\\Users\\me\\AppData\\Local';
    expect(defaultDataDir('win32', { LOCALAPPDATA: localAppData })).toBe(
      join(localAppData, 'Siqraft'),
    );
  });

  it('falls back to the profile AppData folder when LOCALAPPDATA is missing', () => {
    expect(defaultDataDir('win32', {})).toBe(join(homedir(), 'AppData', 'Local', 'Siqraft'));
  });

  it('ignores XDG_DATA_HOME on Windows', () => {
    expect(
      defaultDataDir('win32', {
        LOCALAPPDATA: 'C:\\Users\\me\\AppData\\Local',
        XDG_DATA_HOME: 'D:\\xdg',
      }),
    ).toBe(join('C:\\Users\\me\\AppData\\Local', 'Siqraft'));
  });

  it('uses XDG_DATA_HOME on Linux and macOS', () => {
    expect(defaultDataDir('linux', { XDG_DATA_HOME: '/home/me/.data' })).toBe(
      join('/home/me/.data', 'siqraft'),
    );
    expect(defaultDataDir('darwin', { XDG_DATA_HOME: '/Users/me/.data' })).toBe(
      join('/Users/me/.data', 'siqraft'),
    );
  });

  it('falls back to the platform-specific home directory', () => {
    expect(defaultDataDir('linux', {})).toBe(join(homedir(), '.local', 'share', 'siqraft'));
    expect(defaultDataDir('darwin', {})).toBe(
      join(homedir(), 'Library', 'Application Support', 'siqraft'),
    );
  });
});
