import { useEffect, useMemo, useState } from 'react';
import {
  questionFlags,
  questionTitle,
  type Question,
  type QuestionFlag,
  type Round,
  type Theme,
} from '@siqraft/core';
import type { PackageJson } from '@siqraft/protocol';

import { useT } from '../i18n/index.js';
import ui from '../styles/ui.module.css';
import { Icon, type IconName } from './Icon.js';
import styles from './TreePanel.module.css';

export interface TreePanelProps {
  readonly pkg: PackageJson;
  readonly selectedId: string | null;
  readonly onSelect: (id: string) => void;
}

const FLAG_ICON: Partial<
  Record<QuestionFlag, { icon: IconName; label: 'image' | 'sound' | 'video' | 'text' }>
> = {
  hasImage: { icon: 'image', label: 'image' },
  hasAudio: { icon: 'sound', label: 'sound' },
  hasVideo: { icon: 'video', label: 'video' },
  hasHtml: { icon: 'text', label: 'text' },
};

const TYPE_ICON: Record<string, IconName> = {
  stake: 'layers',
  stakeAll: 'layers',
  secret: 'lock',
  secretPublicPrice: 'lock',
  secretNoQuestion: 'lock',
  noRisk: 'shieldCheck',
  forAll: 'globe',
};

const TYPE_LABEL: Record<
  string,
  'typeStake' | 'typeStakeAll' | 'typeSecret' | 'typeNoRisk' | 'typeForAll'
> = {
  stake: 'typeStake',
  stakeAll: 'typeStakeAll',
  secret: 'typeSecret',
  secretPublicPrice: 'typeSecret',
  secretNoQuestion: 'typeSecret',
  noRisk: 'typeNoRisk',
  forAll: 'typeForAll',
};

function allContainers(pkg: PackageJson): Set<string> {
  const ids = new Set<string>();
  for (const round of pkg.rounds) {
    ids.add(round.id);
    for (const theme of round.themes) {
      ids.add(theme.id);
    }
  }
  return ids;
}

function matches(text: string, query: string): boolean {
  return text.toLowerCase().includes(query);
}

export function TreePanel({ pkg, selectedId, onSelect }: TreePanelProps) {
  const { t } = useT();
  const [query, setQuery] = useState('');
  const [expanded, setExpanded] = useState<ReadonlySet<string>>(() => allContainers(pkg));
  const normalized = query.trim().toLowerCase();

  useEffect(() => {
    setExpanded((current) => new Set([...current, ...allContainers(pkg)]));
  }, [pkg.id]);

  const visible = useMemo(() => visibleRounds(pkg, normalized), [pkg, normalized]);

  const toggle = (id: string): void => {
    setExpanded((current) => {
      const next = new Set(current);
      if (next.has(id)) {
        next.delete(id);
      } else {
        next.add(id);
      }
      return next;
    });
  };

  return (
    <aside className={`${ui.pane} ${styles.panel}`} data-testid="tree-panel">
      <div className={styles.search}>
        <div className={ui.searchField}>
          <Icon name="search" size={13} />
          <input
            type="search"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder={t('treeSearch')}
            aria-label={t('treeSearch')}
          />
        </div>
      </div>

      <div className={`${ui.paneBody} ${styles.list}`}>
        <button
          type="button"
          className={[
            styles.node,
            styles.nodePackage,
            pkg.id === selectedId ? styles.nodeSelected : '',
          ].join(' ')}
          data-testid="tree-package"
          onClick={() => onSelect(pkg.id)}
        >
          <span className={styles.caret}>
            <Icon name="pack" size={13} />
          </span>
          <span className={styles.text}>{pkg.name}</span>
        </button>

        {visible.map(({ round, themes }) => {
          const roundPath = `r${pkg.rounds.indexOf(round) + 1}`;
          const roundOpen = normalized !== '' || expanded.has(round.id);
          const questionCount = round.themes.reduce(
            (total, theme) => total + theme.questions.length,
            0,
          );
          return (
            <div key={round.id}>
              <button
                type="button"
                className={[
                  styles.node,
                  styles.nodeRound,
                  round.id === selectedId ? styles.nodeSelected : '',
                ].join(' ')}
                data-testid={`tree-round-${roundPath}`}
                onClick={() => onSelect(round.id)}
              >
                <span
                  className={roundOpen ? `${styles.caret} ${styles.caretOpen}` : styles.caret}
                  onClick={(event) => {
                    event.stopPropagation();
                    toggle(round.id);
                  }}
                >
                  <Icon name="chevron" size={14} />
                </span>
                <span className={styles.text}>
                  {round.name} · {questionCount}
                </span>
                {round.type === 'final' ? (
                  <span className={styles.finalBadge}>{t('final')}</span>
                ) : null}
              </button>

              {roundOpen
                ? themes.map(({ theme, questions }) => {
                    const themeOpen = normalized !== '' || expanded.has(theme.id);
                    return (
                      <div key={theme.id}>
                        <button
                          type="button"
                          className={[
                            styles.node,
                            styles.nodeTheme,
                            theme.id === selectedId ? styles.nodeSelected : '',
                          ].join(' ')}
                          data-testid={`tree-theme-${roundPath}.t${round.themes.indexOf(theme) + 1}`}
                          onClick={() => onSelect(theme.id)}
                        >
                          <span
                            className={
                              themeOpen ? `${styles.caret} ${styles.caretOpen}` : styles.caret
                            }
                            onClick={(event) => {
                              event.stopPropagation();
                              toggle(theme.id);
                            }}
                          >
                            <Icon name="chevron" size={14} />
                          </span>
                          <span className={styles.text}>{theme.name}</span>
                          <span className={styles.badges}>
                            <span className={styles.count}>{theme.questions.length}</span>
                          </span>
                        </button>

                        {themeOpen
                          ? questions.map((question) => (
                              <button
                                key={question.id}
                                type="button"
                                className={[
                                  styles.node,
                                  styles.nodeQuestion,
                                  question.id === selectedId ? styles.nodeSelected : '',
                                ].join(' ')}
                                onClick={() => onSelect(question.id)}
                              >
                                <span className={styles.caret} />
                                <span
                                  className={
                                    round.type === 'final'
                                      ? `${styles.price} ${styles.priceFinal}`
                                      : styles.price
                                  }
                                >
                                  {round.type === 'final' ? t('final') : question.price}
                                </span>
                                <span className={styles.text}>
                                  {questionTitle(question) === ''
                                    ? t('noQuestionText')
                                    : questionTitle(question)}
                                </span>
                                <span className={styles.badges}>
                                  {questionFlags(question).map((flag) => {
                                    if (flag === 'special') {
                                      const typeIcon = TYPE_ICON[question.type];
                                      const typeLabel = TYPE_LABEL[question.type];
                                      return typeIcon === undefined ||
                                        typeLabel === undefined ? null : (
                                        <span key={flag} title={t(typeLabel)}>
                                          <Icon name={typeIcon} size={12} />
                                        </span>
                                      );
                                    }
                                    const mapped = FLAG_ICON[flag];
                                    if (mapped === undefined) {
                                      return null;
                                    }
                                    return (
                                      <span key={flag} title={t(mapped.label)}>
                                        <Icon name={mapped.icon} size={12} />
                                      </span>
                                    );
                                  })}
                                </span>
                              </button>
                            ))
                          : null}
                      </div>
                    );
                  })
                : null}
            </div>
          );
        })}
      </div>

      <div className={styles.foot}>
        <button type="button" className={ui.btnSmall} disabled title={t('soon')}>
          <Icon name="plus" size={12} />
          {t('addRound')}
        </button>
        <button type="button" className={ui.btnSmall} disabled title={t('soon')}>
          <Icon name="plus" size={12} />
          {t('addTheme')}
        </button>
        <button type="button" className={ui.btnSmall} disabled title={t('soon')}>
          <Icon name="plus" size={12} />
          {t('addQuestion')}
        </button>
      </div>
    </aside>
  );
}

interface VisibleTheme {
  readonly theme: Theme;
  readonly questions: readonly Question[];
}

interface VisibleRound {
  readonly round: Round;
  readonly themes: readonly VisibleTheme[];
}

/** Narrows the tree to matches, keeping ancestors of matching nodes visible. */
function visibleRounds(pkg: PackageJson, query: string): VisibleRound[] {
  return pkg.rounds.flatMap((round) => {
    if (query === '') {
      return [
        {
          round,
          themes: round.themes.map((theme) => ({ theme, questions: theme.questions })),
        },
      ];
    }

    const roundMatches = matches(round.name, query);
    const themes = round.themes.flatMap((theme) => {
      const themeMatches = roundMatches || matches(theme.name, query);
      const questions = themeMatches
        ? theme.questions
        : theme.questions.filter((question) => matches(questionTitle(question), query));
      return questions.length === 0 && !themeMatches ? [] : [{ theme, questions }];
    });

    return themes.length === 0 ? [] : [{ round, themes }];
  });
}
