import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';

/**
 * SQ-X12: on some Linux GPU stacks (Electron 45 + NVIDIA + Wayland) Chromium
 * either aborts with "GPU process isn't usable" or stalls before the app's
 * JavaScript gets control after `ready`. The desktop app cannot repair the
 * driver, so it remembers to start without hardware acceleration after a GPU
 * process failure and keeps that decision in `userData`.
 */
export const GRAPHICS_STATE_FILE = 'graphics.json';

/** `--disable-hardware-acceleration` forces software rendering and persists it. */
export const DISABLE_HW_ACCEL_FLAG = '--disable-hardware-acceleration';

/** `--enable-hardware-acceleration` forgets a persisted fallback. */
export const ENABLE_HW_ACCEL_FLAG = '--enable-hardware-acceleration';

/**
 * Env var the AppImage runtime sets to the `.AppImage` file. Relaunching must
 * go through it: `process.execPath` points inside the temporary mount, which
 * disappears when the current process exits.
 */
export const APPIMAGE_ENV = 'APPIMAGE';

/**
 * SQ-X12: Linux starts on X11 (XWayland) because the Wayland path of the
 * bundled Chromium can fail on NVIDIA. `SIQRAFT_WAYLAND=1` keeps Wayland.
 */
export const WAYLAND_ENV = 'SIQRAFT_WAYLAND';

/** Switch the X11 restart adds; also accepted directly on the command line. */
export const X11_PLATFORM_SWITCH = '--ozone-platform=x11';

const OZONE_PLATFORM_SWITCH = '--ozone-platform';
const OZONE_PLATFORM_HINT_SWITCH = '--ozone-platform-hint';

export interface GraphicsState {
  /** A previous start fell back to software rendering. */
  readonly hardwareAccelerationDisabled: boolean;
  /**
   * App version that took the decision. A different version means the driver
   * or the bundle changed, so the fallback is tried again from scratch.
   */
  readonly version: string;
}

export type HardwareAccelerationMode = 'hardware' | 'software';

const EMPTY_STATE: GraphicsState = { hardwareAccelerationDisabled: false, version: '' };

/**
 * Chromium reasons that mean the GPU process failed rather than exited. A
 * clean exit happens on shutdown and must not trigger the fallback.
 */
const FAILED_GPU_REASONS: ReadonlySet<string> = new Set([
  'crashed',
  'abnormal-exit',
  'killed',
  'oom',
  'launch-failed',
  'integrity-failure',
]);

/** The parts of Electron's `child-process-gone` details this module needs. */
export interface ChildProcessGoneDetails {
  readonly type: string;
  readonly reason: string;
}

export interface GpuStartupFailureInput {
  readonly details: ChildProcessGoneDetails;
  /** A window was shown, so the app started and Chromium cannot retry safely. */
  readonly windowShown: boolean;
  /** Hardware acceleration is already off; retrying would loop. */
  readonly hardwareAccelerationDisabled: boolean;
}

/**
 * True when the GPU process failed before the first window appeared and the
 * fallback has not been applied yet. Only then is a relaunch with software
 * rendering both useful and safe.
 */
export function isGpuStartupFailure(input: GpuStartupFailureInput): boolean {
  return (
    input.details.type === 'GPU' &&
    FAILED_GPU_REASONS.has(input.details.reason) &&
    !input.windowShown &&
    !input.hardwareAccelerationDisabled
  );
}

/** Reads the persisted graphics state; a missing or broken file means defaults. */
export function readGraphicsState(path: string): GraphicsState {
  try {
    const parsed: unknown = JSON.parse(readFileSync(path, 'utf8'));
    if (typeof parsed !== 'object' || parsed === null) {
      return EMPTY_STATE;
    }
    const record = parsed as { hardwareAccelerationDisabled?: unknown; version?: unknown };
    return {
      hardwareAccelerationDisabled: record.hardwareAccelerationDisabled === true,
      version: typeof record.version === 'string' ? record.version : '',
    };
  } catch {
    return EMPTY_STATE;
  }
}

/** Writes the graphics state, creating the `userData` directory when needed. */
export function writeGraphicsState(path: string, state: GraphicsState): void {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, `${JSON.stringify(state, null, 2)}\n`);
}

export interface HardwareAccelerationInput {
  readonly argv: readonly string[];
  readonly state: GraphicsState;
  /** Running app version, compared with the version stored in the state. */
  readonly version: string;
}

export interface HardwareAccelerationDecision {
  readonly mode: HardwareAccelerationMode;
  /** State to persist, or `null` when the stored decision stays unchanged. */
  readonly persist: GraphicsState | null;
}

/**
 * Command-line flags win over the stored decision: the owner can force either
 * mode, and `--enable-hardware-acceleration` clears an earlier fallback. A
 * stored fallback from another app version is dropped automatically, so a
 * driver or Electron upgrade gets a fresh chance at hardware rendering.
 */
export function resolveHardwareAcceleration(
  input: HardwareAccelerationInput,
): HardwareAccelerationDecision {
  const state = input.state;
  if (input.argv.includes(ENABLE_HW_ACCEL_FLAG)) {
    return {
      mode: 'hardware',
      persist: { hardwareAccelerationDisabled: false, version: input.version },
    };
  }
  if (input.argv.includes(DISABLE_HW_ACCEL_FLAG)) {
    return {
      mode: 'software',
      persist: { hardwareAccelerationDisabled: true, version: input.version },
    };
  }
  if (!state.hardwareAccelerationDisabled) {
    return { mode: 'hardware', persist: null };
  }
  if (state.version !== input.version) {
    return {
      mode: 'hardware',
      persist: { hardwareAccelerationDisabled: false, version: input.version },
    };
  }
  return { mode: 'software', persist: null };
}

export interface X11RestartInput {
  readonly platform: NodeJS.Platform;
  /** Ozone platform Chromium already selected for this process. */
  readonly ozonePlatform: string;
  readonly argv: readonly string[];
  readonly env: NodeJS.ProcessEnv;
}

/**
 * SQ-X12: Chromium picks the Ozone platform before the app's script runs, so
 * `appendSwitch()` cannot switch it afterwards (the value is already
 * "wayland"). When Chromium landed on Wayland on Linux, the process restarts
 * once with an explicit `--ozone-platform=x11`.
 *
 * The restart is skipped when the user asked for Wayland (`SIQRAFT_WAYLAND=1`)
 * or passed their own `--ozone-platform`/`--ozone-platform-hint`, and when no
 * X server is present (a pure-Wayland session has nothing to fall back to).
 */
export function shouldRestartOnX11Platform(input: X11RestartInput): boolean {
  if (input.platform !== 'linux') {
    return false;
  }
  if (input.env[WAYLAND_ENV] === '1') {
    return false;
  }
  if (input.ozonePlatform !== 'wayland') {
    return false;
  }
  if (input.env['DISPLAY'] === undefined || input.env['DISPLAY'] === '') {
    return false;
  }
  return !input.argv.some(
    (arg) =>
      arg === OZONE_PLATFORM_SWITCH ||
      arg.startsWith(`${OZONE_PLATFORM_SWITCH}=`) ||
      arg.startsWith(OZONE_PLATFORM_HINT_SWITCH),
  );
}

/**
 * Executable a relaunch must start: the AppImage file when running from one,
 * otherwise the current Electron binary.
 */
export function relaunchExecPath(env: NodeJS.ProcessEnv, execPath: string): string {
  const appImage = env[APPIMAGE_ENV];
  return appImage !== undefined && appImage !== '' ? appImage : execPath;
}
