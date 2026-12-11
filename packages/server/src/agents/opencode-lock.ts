/**
 * Pinned OpenCode build (H01). Duplicates `apps/desktop/opencode.lock.json` so
 * the packaged server can verify the bundled binary without shipping the lock
 * file as a separate resource. `opencode-lock.test.ts` fails when the two drift.
 */
export const OPENCODE_VERSION = '2.4.6';

export const OPENCODE_BINARY_SHA256: Readonly<Record<string, string>> = {
  'linux-x64': '0ca5e1a52f4854d8c75b60bd10de1bcde087defbde90f1344e6d65dd0c242971',
  'win32-x64': '2359c8c132539db61f2c33d3d72a0d9310f1e12b8e9d36afc8bb46a923a56f47',
  'darwin-arm64': 'd70e06a81dd8649f8b7fec89a3064d1f4690b05f356b10df7f0beec3ce6a250f',
  'darwin-x64': '997009516d1e4c6c8b3a3900ad8b4d912e6f46e80a258c6a34a64db7d43ab619',
};
