import { useCallback, useEffect, useState } from 'react';
import type { OpenCodeModels, SecretStorage, SettingsView } from '@siqraft/protocol';

import { BackendError, type UiBackend } from '../backend/types.js';
import { Icon } from '../components/Icon.js';
import { InlineSelect } from '../components/InlineSelect.js';
import { useT } from '../i18n/index.js';
import { plural } from '../i18n/lang.js';
import type { MessageKey } from '../i18n/ru.js';
import { modelDisplayName } from '../lib/model-name.js';
import ui from '../styles/ui.module.css';
import styles from './SettingsDialog.module.css';

const OPENCODE_KEYS_URL = 'https://opencode.ai/auth';

export interface SettingsDialogProps {
  readonly open: boolean;
  readonly backend: UiBackend;
  readonly onClose: () => void;
  /** Called after a successful `settings.set*`, so the chat refreshes. */
  readonly onChanged?: () => void;
}

type Busy = 'opencode' | 'custom' | 'websearch' | 'autosave' | 'credit' | null;

function errorText(error: unknown, lang: 'ru' | 'en', fallback: string): string {
  if (error instanceof BackendError) {
    if (error.messages !== null) {
      return error.messages[lang];
    }
    return error.message;
  }
  return fallback;
}

/** «OpenCode Go», «OpenCode» groups after a key check. */
function opencodeSummary(
  groups: OpenCodeModels['groups'],
  lang: 'ru' | 'en',
  t: (key: MessageKey) => string,
): string {
  return groups
    .map((group) => {
      const name = group.id === 'go' ? 'OpenCode Go' : 'OpenCode';
      const noun = plural(lang, group.modelCount, {
        one: t('settingsModelOne'),
        few: t('settingsModelFew'),
        many: t('settingsModelMany'),
      });
      return `${name} — ${String(group.modelCount)} ${noun}`;
    })
    .join(', ');
}

/** X22: tells the owner where the key is stored, without ever showing the key. */
function keyStorageText(storage: SecretStorage, t: (key: MessageKey) => string): string {
  if (storage === 'keyring') {
    return t('settingsKeyStorageKeyring');
  }
  if (storage === 'file') {
    return t('settingsKeyStorageFile');
  }
  return t('settingsKeyStorageMemory');
}

/**
 * «Подключение модели» (H04): OpenCode subscription, a custom
 * OpenAI-compatible API, and the web-search switch. Keys never come back from
 * the server; only `hasKey`/`persisted` describe them (INV-A1).
 */
export function SettingsDialog({ open, backend, onClose, onChanged }: SettingsDialogProps) {
  const { t, lang } = useT();
  const [settings, setSettings] = useState<SettingsView | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [opencodeKey, setOpencodeKey] = useState('');
  const [openCodeShown, setOpenCodeShown] = useState(false);
  const [openCodeBusy, setOpenCodeBusy] = useState(false);
  const [openCodeError, setOpenCodeError] = useState<string | null>(null);
  const [openCodeGroups, setOpenCodeGroups] = useState<OpenCodeModels['groups'] | null>(null);
  const [baseURL, setBaseURL] = useState('');
  const [customKey, setCustomKey] = useState('');
  const [customVisible, setCustomVisible] = useState(false);
  const [customBusy, setCustomBusy] = useState(false);
  const [customError, setCustomError] = useState<string | null>(null);
  const [defaultModelError, setDefaultModelError] = useState<string | null>(null);
  const [imageSupportError, setImageSupportError] = useState<string | null>(null);
  const [websearchBusy, setWebsearchBusy] = useState(false);
  const [websearchError, setWebsearchError] = useState<string | null>(null);
  const [autosaveBusy, setAutosaveBusy] = useState(false);
  const [autosaveError, setAutosaveError] = useState<string | null>(null);
  const [creditBusy, setCreditBusy] = useState(false);
  const [creditError, setCreditError] = useState<string | null>(null);
  const [busy, setBusy] = useState<Busy>(null);

  const load = useCallback(async (): Promise<void> => {
    setLoadError(null);
    try {
      const view = await backend['settings.get']({});
      setSettings(view);
      setBaseURL(view.custom.baseURL ?? '');
    } catch (error) {
      setLoadError(
        error instanceof BackendError && error.code === 'agent.unsupported'
          ? t('chatInProcess')
          : errorText(error, lang, t('settingsLoadError')),
      );
    }
  }, [backend, lang, t]);

  useEffect(() => {
    if (!open) {
      setOpencodeKey('');
      setCustomKey('');
      setOpenCodeError(null);
      setCustomError(null);
      setDefaultModelError(null);
      setImageSupportError(null);
      setWebsearchError(null);
      setAutosaveError(null);
      setCreditError(null);
      setOpenCodeGroups(null);
      return;
    }
    void load();
  }, [open, load]);

  useEffect(() => {
    if (!open) {
      return;
    }
    const onKey = (event: KeyboardEvent): void => {
      if (event.key === 'Escape' && busy === null) {
        event.preventDefault();
        onClose();
      }
    };
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('keydown', onKey);
    };
  }, [open, busy, onClose]);

  const saveOpenCode = async (apiKey: string | null): Promise<void> => {
    setOpenCodeBusy(true);
    setBusy('opencode');
    setOpenCodeError(null);
    try {
      const result = await backend['settings.setOpenCode']({ apiKey });
      setSettings(result.settings);
      setOpenCodeGroups(result.opencode?.groups ?? null);
      setOpencodeKey('');
      onChanged?.();
    } catch (error) {
      setOpenCodeError(errorText(error, lang, t('settingsSaveError')));
    } finally {
      setOpenCodeBusy(false);
      setBusy(null);
    }
  };

  const saveCustom = async (): Promise<void> => {
    setCustomBusy(true);
    setBusy('custom');
    setCustomError(null);
    try {
      const result = await backend['settings.setCustom']({
        baseURL,
        apiKey: customKey.trim() === '' ? null : customKey,
      });
      setSettings(result.settings);
      setCustomKey('');
      onChanged?.();
    } catch (error) {
      setCustomError(errorText(error, lang, t('settingsSaveError')));
    } finally {
      setCustomBusy(false);
      setBusy(null);
    }
  };

  const saveDefaultModel = async (model: string): Promise<void> => {
    setBusy('custom');
    setDefaultModelError(null);
    try {
      const result = await backend['settings.setDefaultModel']({ model });
      setSettings(result.settings);
      onChanged?.();
    } catch (error) {
      setDefaultModelError(errorText(error, lang, t('settingsSaveError')));
    } finally {
      setBusy(null);
    }
  };

  const toggleImageSupport = async (model: string, supported: boolean): Promise<void> => {
    setBusy('custom');
    setImageSupportError(null);
    try {
      const result = await backend['settings.setModelImageSupport']({ model, supported });
      setSettings(result.settings);
      onChanged?.();
    } catch (error) {
      setImageSupportError(errorText(error, lang, t('settingsSaveError')));
    } finally {
      setBusy(null);
    }
  };

  const toggleWebsearch = async (enabled: boolean): Promise<void> => {
    setWebsearchBusy(true);
    setBusy('websearch');
    setWebsearchError(null);
    try {
      const result = await backend['settings.setWebsearch']({ enabled });
      setSettings(result.settings);
      onChanged?.();
    } catch (error) {
      setWebsearchError(errorText(error, lang, t('settingsSaveError')));
    } finally {
      setWebsearchBusy(false);
      setBusy(null);
    }
  };

  const toggleAutosave = async (enabled: boolean): Promise<void> => {
    setAutosaveBusy(true);
    setBusy('autosave');
    setAutosaveError(null);
    try {
      const result = await backend['settings.setAutosave']({ enabled });
      setSettings(result.settings);
      onChanged?.();
    } catch (error) {
      setAutosaveError(errorText(error, lang, t('settingsSaveError')));
    } finally {
      setAutosaveBusy(false);
      setBusy(null);
    }
  };

  const toggleCredit = async (enabled: boolean): Promise<void> => {
    setCreditBusy(true);
    setBusy('credit');
    setCreditError(null);
    try {
      const result = await backend['settings.setCredit']({ enabled });
      setSettings(result.settings);
      onChanged?.();
    } catch (error) {
      setCreditError(errorText(error, lang, t('settingsSaveError')));
    } finally {
      setCreditBusy(false);
      setBusy(null);
    }
  };

  if (!open) {
    return null;
  }

  const persisted =
    settings !== null && (!settings.opencode.persisted || !settings.custom.persisted);
  const customModel =
    settings === null ? '' : (settings.custom.selectedModel ?? settings.custom.models[0] ?? '');

  return (
    <div className={ui.overlay} role="presentation" onClick={onClose}>
      <div
        className={`${ui.dialog} ${styles.dialogWide}`}
        role="dialog"
        aria-modal="true"
        aria-labelledby="settings-title"
        onClick={(event) => event.stopPropagation()}
      >
        <div className={styles.head}>
          <h2 id="settings-title" className={ui.dialogTitle}>
            <Icon name="settings" size={16} />
            {t('settingsTitle')}
          </h2>
          <button
            type="button"
            className={ui.iconBtn}
            onClick={onClose}
            title={t('close')}
            aria-label={t('close')}
          >
            <Icon name="x" size={15} />
          </button>
        </div>

        <div className={styles.body}>
          {loadError === null ? null : (
            <div className={styles.error} role="alert">
              <Icon name="alertCircle" size={13} />
              <span>{loadError}</span>
            </div>
          )}

          {settings === null && loadError === null ? (
            <div className={styles.note} role="status">
              <span className={styles.spinner} />
              {t('settingsLoading')}
            </div>
          ) : null}

          {settings === null ? null : (
            <>
              <section className={styles.section} data-testid="settings-opencode">
                <div className={styles.sectionHead}>
                  <div className={styles.sectionHeadText}>
                    <div className={styles.sectionTitle}>{t('settingsOpenCodeTitle')}</div>
                    <div className={styles.hint}>{t('settingsOpenCodeHint')}</div>
                  </div>
                  {settings.opencode.hasKey ? (
                    <span
                      className={
                        openCodeError === null
                          ? styles.status
                          : `${styles.status} ${styles.statusStale}`
                      }
                    >
                      <span className={styles.dot} />
                      {openCodeError === null
                        ? t('settingsConnected')
                        : t('settingsConnectedStale')}
                    </span>
                  ) : null}
                </div>

                {settings.opencode.hasKey ? (
                  <>
                    <div className={styles.connectedText}>
                      {t('settingsOpenCodeConnected')}
                      {openCodeGroups === null
                        ? ''
                        : `: ${opencodeSummary(openCodeGroups, lang, t)}`}
                    </div>
                    <div className={styles.row}>
                      <button
                        type="button"
                        className={ui.btn}
                        disabled={openCodeBusy}
                        onClick={() => void saveOpenCode(null)}
                      >
                        {t('settingsDisconnect')}
                      </button>
                    </div>
                  </>
                ) : (
                  <>
                    <div className={styles.row}>
                      <input
                        className={`${ui.field} ${styles.field}`}
                        type={openCodeShown ? 'text' : 'password'}
                        value={opencodeKey}
                        placeholder={t('settingsOpenCodePlaceholder')}
                        onChange={(event) => setOpencodeKey(event.target.value)}
                        aria-label={t('settingsOpenCodeKey')}
                      />
                      <button
                        type="button"
                        className={ui.btnGhost}
                        onClick={() => setOpenCodeShown((value) => !value)}
                        title={openCodeShown ? t('hide') : t('show')}
                        aria-label={openCodeShown ? t('hide') : t('show')}
                      >
                        <Icon name="lock" size={12} />
                        {openCodeShown ? t('hide') : t('show')}
                      </button>
                    </div>
                    <div className={styles.rowBetween}>
                      <a
                        className={styles.link}
                        href={OPENCODE_KEYS_URL}
                        target="_blank"
                        rel="noreferrer"
                      >
                        {t('settingsOpenCodeWhere')}
                      </a>
                      <button
                        type="button"
                        className={ui.btnPrimary}
                        disabled={openCodeBusy || opencodeKey.trim() === ''}
                        onClick={() => void saveOpenCode(opencodeKey.trim())}
                      >
                        {t('settingsSave')}
                      </button>
                    </div>
                  </>
                )}
                <div className={styles.keyStorage} data-testid="settings-key-storage">
                  {keyStorageText(settings.storage, t)}
                </div>
                {openCodeError === null ? null : (
                  <div className={styles.fieldError} role="alert">
                    {openCodeError}
                  </div>
                )}
              </section>

              <section className={styles.section} data-testid="settings-custom">
                <div className={styles.sectionHead}>
                  <div className={styles.sectionHeadText}>
                    <div className={styles.sectionTitle}>{t('settingsCustomTitle')}</div>
                    <div className={styles.hint}>{t('settingsCustomHint')}</div>
                  </div>
                  {settings.custom.hasKey || settings.custom.models.length > 0 ? (
                    <span
                      className={
                        customError === null
                          ? styles.status
                          : `${styles.status} ${styles.statusStale}`
                      }
                    >
                      <span className={styles.dot} />
                      {customError === null ? t('settingsConnected') : t('settingsConnectedStale')}
                    </span>
                  ) : null}
                </div>

                <label className={styles.label}>
                  {t('settingsBaseURL')}
                  <input
                    className={`${ui.field} ${styles.field}`}
                    value={baseURL}
                    placeholder="http://127.0.0.1:8080/v1"
                    onChange={(event) => setBaseURL(event.target.value)}
                    aria-label={t('settingsBaseURL')}
                  />
                </label>
                <label className={styles.label}>
                  {t('settingsCustomKey')}
                  <div className={styles.row}>
                    <input
                      className={`${ui.field} ${styles.field}`}
                      type={customVisible ? 'text' : 'password'}
                      value={customKey}
                      placeholder={t('settingsCustomKeyOptional')}
                      onChange={(event) => setCustomKey(event.target.value)}
                      aria-label={t('settingsCustomKey')}
                    />
                    <button
                      type="button"
                      className={ui.btnGhost}
                      onClick={() => setCustomVisible((value) => !value)}
                    >
                      {customVisible ? t('hide') : t('show')}
                    </button>
                  </div>
                </label>
                <div className={styles.keyStorage} data-testid="settings-custom-key-storage">
                  {keyStorageText(settings.storage, t)}
                </div>
                {customError === null ? null : (
                  <div className={styles.fieldError} role="alert">
                    {customError}
                    {settings.custom.hasKey || settings.custom.models.length > 0
                      ? ` ${t('settingsConnectedStaleHint')}`
                      : ''}
                  </div>
                )}
                <div className={styles.rowBetween}>
                  <button
                    type="button"
                    className={ui.btnPrimary}
                    disabled={customBusy || baseURL.trim() === ''}
                    onClick={() => void saveCustom()}
                  >
                    {t('settingsCheckSave')}
                  </button>
                  {settings.custom.models.length > 0 ? (
                    <button
                      type="button"
                      className={ui.btn}
                      disabled={customBusy}
                      onClick={() => void saveCustom()}
                    >
                      {t('settingsDisconnect')}
                    </button>
                  ) : null}
                </div>

                {settings.custom.models.length > 0 ? (
                  <div className={styles.label}>
                    <span className={styles.labelText}>{t('settingsDefaultModel')}</span>
                    <div
                      className={busy !== null ? styles.selectDisabled : undefined}
                      onClickCapture={(event) => {
                        if (busy !== null) {
                          event.preventDefault();
                          event.stopPropagation();
                        }
                      }}
                    >
                      <InlineSelect
                        value={settings.custom.selectedModel ?? settings.custom.models[0] ?? ''}
                        options={settings.custom.models.map((model) => ({
                          value: model,
                          label: modelDisplayName(model),
                        }))}
                        onChange={(model) => void saveDefaultModel(model)}
                        ariaLabel={t('settingsDefaultModel')}
                      />
                    </div>
                  </div>
                ) : null}
                {settings.custom.models.length === 0 ? null : (
                  <label className={styles.toggle}>
                    <input
                      type="checkbox"
                      checked={settings.custom.imageModels.includes(customModel)}
                      disabled={busy !== null}
                      onChange={(event) =>
                        void toggleImageSupport(customModel, event.target.checked)
                      }
                      aria-label={t('settingsImageSupport')}
                      data-testid="settings-image-model"
                    />
                    <span className={styles.toggleText}>
                      <span className={styles.toggleName}>{t('settingsImageSupport')}</span>
                      <span className={styles.toggleHint}>{t('settingsImageSupportHint')}</span>
                    </span>
                  </label>
                )}
                {defaultModelError === null ? null : (
                  <div className={styles.fieldError} role="alert">
                    {defaultModelError}
                  </div>
                )}
                {imageSupportError === null ? null : (
                  <div className={styles.fieldError} role="alert">
                    {imageSupportError}
                  </div>
                )}
              </section>

              <section className={styles.section} data-testid="settings-websearch">
                <label className={styles.toggle}>
                  <input
                    type="checkbox"
                    checked={settings.websearch.enabled}
                    disabled={websearchBusy}
                    onChange={(event) => void toggleWebsearch(event.target.checked)}
                  />
                  <span className={styles.toggleText}>
                    <span className={styles.toggleName}>{t('settingsWebsearch')}</span>
                    <span className={styles.toggleHint}>{t('settingsWebsearchHint')}</span>
                  </span>
                </label>
                {websearchError === null ? null : (
                  <div className={styles.fieldError} role="alert">
                    {websearchError}
                  </div>
                )}
              </section>

              <section className={styles.section} data-testid="settings-autosave">
                <label className={styles.toggle}>
                  <input
                    type="checkbox"
                    checked={settings.editor.autosave}
                    disabled={autosaveBusy}
                    onChange={(event) => void toggleAutosave(event.target.checked)}
                  />
                  <span className={styles.toggleText}>
                    <span className={styles.toggleName}>{t('settingsAutosave')}</span>
                    <span className={styles.toggleHint}>{t('settingsAutosaveHint')}</span>
                  </span>
                </label>
                {autosaveError === null ? null : (
                  <div className={styles.fieldError} role="alert">
                    {autosaveError}
                  </div>
                )}
              </section>

              <section className={styles.section} data-testid="settings-credit">
                <label className={styles.toggle}>
                  <input
                    type="checkbox"
                    checked={settings.editor.credit}
                    disabled={creditBusy}
                    onChange={(event) => void toggleCredit(event.target.checked)}
                    aria-label={t('settingsCredit')}
                  />
                  <span className={styles.toggleText}>
                    <span className={styles.toggleName}>{t('settingsCredit')}</span>
                    <span className={styles.toggleHint}>{t('settingsCreditHint')}</span>
                  </span>
                </label>
                {creditError === null ? null : (
                  <div className={styles.fieldError} role="alert">
                    {creditError}
                  </div>
                )}
              </section>

              {persisted ? (
                <div className={`${styles.note} ${styles.noteAfterSections}`} role="note">
                  <Icon name="info" size={13} />
                  {t('settingsNotPersisted')}
                </div>
              ) : null}
            </>
          )}
        </div>
      </div>
    </div>
  );
}
