import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';

/**
 * SQ-X12: on some Linux GPU stacks (Electron 45 + NVIDIA + Wayland) the
 * Chromium GPU process dies while the app is still starting, and Chromium
 * aborts the whole process with "GPU process isn't usable". The desktop app
 * cannot repair the driver, so it remembers to start without hardware
 * acceleration after such a failure and keeps that decision in `userData`.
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

export interface GraphicsState {
  /** A previous start fell back to software rendering. */
  readonly hardwareAccelerationDisabled: boolean;
}

export type HardwareAccelerationMode = 'hardware' | 'software';

const DEFAULT_STATE: GraphicsState = { hardwareAccelerationDisabled: false };
const DISABLED_STATE: GraphicsState = { hardwareAccelerationDisabled: true };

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
      return DEFAULT_STATE;
    }
    const disabled = (parsed as { hardwareAccelerationDisabled?: unknown })
      .hardwareAccelerationDisabled;
    return disabled === true ? DISABLED_STATE : DEFAULT_STATE;
  } catch {
    return DEFAULT_STATE;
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
}

export interface HardwareAccelerationDecision {
  readonly mode: HardwareAccelerationMode;
  /** State to persist, or `null` when the stored decision stays unchanged. */
  readonly persist: GraphicsState | null;
}

/**
 * Command-line flags win over the stored decision: the owner can force either
 * mode, and `--enable-hardware-acceleration` clears an earlier fallback.
 */
export function resolveHardwareAcceleration(
  input: HardwareAccelerationInput,
): HardwareAccelerationDecision {
  if (input.argv.includes(ENABLE_HW_ACCEL_FLAG)) {
    return { mode: 'hardware', persist: DEFAULT_STATE };
  }
  if (input.argv.includes(DISABLE_HW_ACCEL_FLAG)) {
    return { mode: 'software', persist: DISABLED_STATE };
  }
  return {
    mode: input.state.hardwareAccelerationDisabled ? 'software' : 'hardware',
    persist: null,
  };
}

/**
 * Executable a relaunch must start: the AppImage file when running from one,
 * otherwise the current Electron binary.
 */
export function relaunchExecPath(env: NodeJS.ProcessEnv, execPath: string): string {
  const appImage = env[APPIMAGE_ENV];
  return appImage !== undefined && appImage !== '' ? appImage : execPath;
}
