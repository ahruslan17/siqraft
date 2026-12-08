/** Static build identifiers shown by the About dialog (P05). */
interface BuildEnv {
  readonly VITE_APP_VERSION?: string;
  readonly VITE_APP_COMMIT?: string;
}

const env = import.meta.env as BuildEnv;

export const APP_VERSION = env.VITE_APP_VERSION ?? '0.0.0';
export const APP_COMMIT = env.VITE_APP_COMMIT ?? 'dev';

export const GITHUB_URL = 'https://github.com/ahruslan17/siqraft';
export const ITCH_URL = 'https://ahruslan17.itch.io/siqraft';

/** The file is emitted by `make licenses` into `apps/web/public`. */
export const THIRD_PARTY_HREF = `${import.meta.env.BASE_URL}third-party.txt`;
