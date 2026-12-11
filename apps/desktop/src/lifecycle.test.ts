import { describe, expect, it } from 'vitest';

import { activateAction, openFileAction, shouldQuitOnWindowAllClosed } from './lifecycle.js';

const READY_WINDOW = {
  ready: true,
  hasWindow: true,
  loadingMainFrame: false,
  hasServer: true,
} as const;

describe('openFileAction', () => {
  it('opens the file when the app is ready and the window finished loading', () => {
    expect(openFileAction(READY_WINDOW)).toBe('open');
  });

  it('queues a file that arrives before `ready`', () => {
    expect(openFileAction({ ...READY_WINDOW, ready: false })).toBe('queue');
  });

  it('queues a file while the window is still loading', () => {
    expect(openFileAction({ ...READY_WINDOW, loadingMainFrame: true })).toBe('queue');
  });

  it('queues a file that arrives before `ready` and before the window', () => {
    expect(
      openFileAction({
        ready: false,
        hasWindow: false,
        loadingMainFrame: false,
        hasServer: false,
      }),
    ).toBe('queue');
  });

  it('creates a window on macOS when the app is alive without windows', () => {
    expect(openFileAction({ ...READY_WINDOW, hasWindow: false })).toBe('createWindow');
  });

  it('queues the path when there is no window and no server to point at', () => {
    expect(openFileAction({ ...READY_WINDOW, hasWindow: false, hasServer: false })).toBe('queue');
  });
});

describe('shouldQuitOnWindowAllClosed', () => {
  it('keeps macOS alive after the last window closes', () => {
    expect(shouldQuitOnWindowAllClosed({ platform: 'darwin', quitRequested: false })).toBe(false);
  });

  it('quits macOS when Cmd+Q requested the shutdown', () => {
    expect(shouldQuitOnWindowAllClosed({ platform: 'darwin', quitRequested: true })).toBe(true);
  });

  it('keeps quitting Linux and Windows as before', () => {
    for (const platform of ['linux', 'win32'] as const) {
      expect(shouldQuitOnWindowAllClosed({ platform, quitRequested: false }), platform).toBe(true);
      expect(shouldQuitOnWindowAllClosed({ platform, quitRequested: true }), platform).toBe(true);
    }
  });
});

describe('activateAction', () => {
  it('recreates the window on macOS after the last window was closed', () => {
    expect(activateAction({ hasWindow: false, hasServer: true })).toBe('create');
  });

  it('does nothing while a window already exists', () => {
    expect(activateAction({ hasWindow: true, hasServer: true })).toBe('none');
  });

  it('does nothing before the server is running', () => {
    expect(activateAction({ hasWindow: false, hasServer: false })).toBe('none');
  });
});
