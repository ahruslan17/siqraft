import { useT } from '../i18n/index.js';
import type { SelectedNode } from '../store/nodes.js';
import { Icon } from './Icon.js';
import styles from './NodeEditorPlaceholder.module.css';

const KIND_LABEL = {
  package: 'kindPackage',
  round: 'kindRound',
  theme: 'kindTheme',
  question: 'kindQuestion',
} as const;

/** Reserves the centre pane for the node editor that D04–D09 will fill. */
export function NodeEditorPlaceholder({ node }: { readonly node: SelectedNode | null }) {
  const { t } = useT();

  return (
    <main className={styles.main}>
      <div className={styles.head}>
        <div className={styles.title}>
          {node === null ? t('editorTitle') : t(KIND_LABEL[node.kind])}
          {node !== null ? <span className={styles.dim}>{node.path}</span> : null}
        </div>
      </div>

      <div className={styles.body}>
        <div className={styles.placeholder}>
          <div className={styles.logo}>
            <Icon name="text" size={22} />
          </div>
          <div className={styles.heading}>
            {node === null
              ? t('noSelection')
              : node.title === ''
                ? t('noQuestionText')
                : node.title}
          </div>
          <p className={styles.lead}>{t('editorHint')}</p>

          {node !== null ? (
            <dl className={styles.details}>
              <dt>{t('selectedNode')}</dt>
              <dd>{t(KIND_LABEL[node.kind])}</dd>
              <dt>{t('pathLabel')}</dt>
              <dd className={styles.mono}>{node.path === '' ? '—' : node.path}</dd>
            </dl>
          ) : null}
        </div>
      </div>
    </main>
  );
}
