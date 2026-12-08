import { useT } from '../i18n/index.js';
import ui from '../styles/ui.module.css';
import type { SelectedNode } from '../store/nodes.js';
import { Icon } from './Icon.js';
import styles from './ChatPanel.module.css';

export interface ChatPanelProps {
  readonly open: boolean;
  readonly node: SelectedNode | null;
  readonly onToggle: () => void;
}

/** Chat rail and panel shell; the A05 ticket fills the message flow. */
export function ChatPanel({ open, node, onToggle }: ChatPanelProps) {
  const { t } = useT();

  if (!open) {
    return (
      <aside className={`${ui.pane} ${styles.chat} ${styles.chatCollapsed}`}>
        <div className={styles.rail}>
          <button
            type="button"
            className={ui.iconBtn}
            onClick={onToggle}
            title={t('expand')}
            aria-label={t('expand')}
          >
            <Icon name="chat" size={15} />
          </button>
          <span className={styles.railLabel}>{t('chat')}</span>
        </div>
      </aside>
    );
  }

  return (
    <aside className={`${ui.pane} ${styles.chat}`}>
      <div className={styles.head}>
        <div className={styles.grow}>
          <div className={styles.agent}>
            <Icon name="sparkle" size={15} />
            <select className={styles.agentSelect} disabled aria-label={t('agent')}>
              <option>{t('agentPlaceholder')}</option>
            </select>
          </div>
        </div>
        <button
          type="button"
          className={ui.iconBtn}
          onClick={onToggle}
          title={t('collapse')}
          aria-label={t('collapse')}
        >
          <Icon name="x" size={15} />
        </button>
      </div>

      <div className={styles.messages}>
        <div className={styles.placeholder}>
          <div className={styles.placeholderLogo}>
            <Icon name="sparkle" size={18} />
          </div>
          <div className={styles.placeholderTitle}>{t('agentPlaceholder')}</div>
          <div className={styles.placeholderText}>{t('chatSoon')}</div>
        </div>
      </div>

      <div className={styles.foot}>
        <div className={styles.tasks} aria-label={t('quickTasks')}>
          <button type="button" className={ui.chip} disabled>
            {t('qtTheme')}
          </button>
          <button type="button" className={ui.chip} disabled>
            {t('qtFacts')}
          </button>
          <button type="button" className={`${ui.chip} ${styles.multiTask}`} disabled>
            {t('qtDupes')}
          </button>
        </div>

        <div className={styles.composer}>
          <div className={styles.composerRow}>
            <textarea placeholder={t('composerPlaceholder')} disabled />
            <button type="button" className={styles.send} disabled title={t('send')}>
              <Icon name="send" size={14} />
            </button>
          </div>
          <div className={styles.composerTools}>
            <span className={`${ui.chipAccent} ${styles.mention}`}>
              <Icon name="list" size={10} />@{node === null ? t('chat') : node.title}
            </span>
            <span className={styles.mentionHint}>{t('mention')} · @</span>
          </div>
        </div>
      </div>
    </aside>
  );
}
