import { useEffect, useState } from 'react';
import type { ReactNode } from 'react';
import type { OpCall, Round, Theme } from '@siqraft/core';
import type { PackageJson } from '@siqraft/protocol';

import type { UiBackend } from '../backend/types.js';
import { useT } from '../i18n/index.js';
import type { SelectedNode } from '../store/nodes.js';
import type { DocStore } from '../store/store.js';
import { PackageEditor } from './PackageEditor.js';
import { RoundEditor } from './RoundEditor.js';
import styles from './QuestionEditor.module.css';
import structure from './StructureEditor.module.css';
import { ThemeEditor } from './ThemeEditor.js';

type Tab = 'theme' | 'round' | 'package';

const TAB_LABEL = {
  theme: 'kindTheme',
  round: 'kindRound',
  package: 'packProps',
} as const;

export interface StructureEditorProps {
  readonly store: DocStore;
  readonly backend: UiBackend;
  /** Open document id: keys the package editor so a document switch remounts it. */
  readonly docId: string;
  readonly pkg: PackageJson;
  readonly selected: SelectedNode;
}

function initialTab(kind: SelectedNode['kind']): Tab {
  return kind === 'round' || kind === 'theme' ? kind : 'package';
}

function roundOfTheme(pkg: PackageJson, themeId: string): Round | undefined {
  return pkg.rounds.find((round) => round.themes.some((theme) => theme.id === themeId));
}

function firstTheme(pkg: PackageJson): { round: Round; theme: Theme } | undefined {
  for (const round of pkg.rounds) {
    const theme = round.themes[0];
    if (theme !== undefined) {
      return { round, theme };
    }
  }
  return undefined;
}

/**
 * Screen 03 of the mockup: one pane with theme, round and package tabs. The
 * active tab follows the selected node; other tabs resolve the closest round,
 * theme or the package itself so nothing is unreachable.
 */
export function StructureEditor({ store, backend, docId, pkg, selected }: StructureEditorProps) {
  const { t } = useT();
  const [tab, setTab] = useState<Tab>(initialTab(selected.kind));
  const [images, setImages] = useState<readonly string[]>([]);

  useEffect(() => {
    setTab(initialTab(selected.kind));
  }, [selected.id, selected.kind]);

  useEffect(() => {
    let cancelled = false;
    void store
      .mediaList()
      .then((list) => {
        if (!cancelled) {
          setImages(list.filter((item) => item.category === 'Images').map((item) => item.name));
        }
      })
      .catch(() => {
        // The logo picker stays empty when media cannot be listed.
      });
    return () => {
      cancelled = true;
    };
  }, [store, pkg.id]);

  const onApply = (call: OpCall, group?: string): void => {
    void store.apply(call, group);
  };

  const selectedRound =
    selected.kind === 'round'
      ? pkg.rounds.find((round) => round.id === selected.id)
      : selected.kind === 'theme'
        ? roundOfTheme(pkg, selected.id)
        : undefined;
  const selectedTheme =
    selectedRound === undefined
      ? undefined
      : selectedRound.themes.find((theme) => theme.id === selected.id);
  let themeTarget: { readonly round: Round; readonly theme: Theme } | undefined;
  if (selectedTheme !== undefined && selectedRound !== undefined) {
    themeTarget = { round: selectedRound, theme: selectedTheme };
  } else if (selectedRound?.themes[0] !== undefined) {
    themeTarget = { round: selectedRound, theme: selectedRound.themes[0] };
  } else {
    themeTarget = firstTheme(pkg);
  }
  const roundTarget =
    selectedRound ?? pkg.rounds.find((round) => round.themes[0] !== undefined) ?? pkg.rounds[0];

  const crumbs =
    tab === 'package'
      ? pkg.name
      : tab === 'round'
        ? (roundTarget?.name ?? pkg.name)
        : themeTarget === undefined
          ? pkg.name
          : `${themeTarget.round.name} / ${themeTarget.theme.name}`;

  const body = ((): ReactNode => {
    if (tab === 'package') {
      return (
        <PackageEditor
          key={docId}
          pkg={pkg}
          images={images}
          backend={backend}
          docId={docId}
          onApply={onApply}
        />
      );
    }
    if (tab === 'round') {
      return roundTarget === undefined ? (
        <div className={styles.body}>
          <div className={structure.column}>
            <div className={structure.empty}>{t('noRounds')}</div>
          </div>
        </div>
      ) : (
        <RoundEditor
          key={roundTarget.id}
          round={roundTarget}
          themes={roundTarget.themes}
          onApply={onApply}
          onSelect={(id) => store.select(id)}
        />
      );
    }
    return themeTarget === undefined ? (
      <div className={styles.body}>
        <div className={structure.column}>
          <div className={structure.empty}>{t('noThemes')}</div>
        </div>
      </div>
    ) : (
      <ThemeEditor
        key={themeTarget.theme.id}
        theme={themeTarget.theme}
        round={themeTarget.round}
        rounds={pkg.rounds}
        onApply={onApply}
        onSelect={(id) => store.select(id)}
      />
    );
  })();

  return (
    <main className={structure.shell}>
      <div className={structure.head}>
        <div className={structure.headInner}>
          <div className={structure.crumbs}>{crumbs}</div>
          <div className={structure.tabs}>
            {(['theme', 'round', 'package'] as const).map((item) => (
              <button
                key={item}
                type="button"
                className={item === tab ? `${structure.tab} ${structure.tabActive}` : structure.tab}
                aria-pressed={item === tab}
                data-testid={`structure-tab-${item}`}
                onClick={() => setTab(item)}
              >
                {t(TAB_LABEL[item])}
              </button>
            ))}
          </div>
        </div>
      </div>
      {body}
    </main>
  );
}
