import { useEffect, useMemo, useReducer, useRef } from 'react';
import type { CSSProperties, Dispatch } from 'react';
import { buildPreviewScenes } from '@siqraft/core';
import type { ContentItem, Param, PreviewScene } from '@siqraft/core';
import type { PackageJson } from '@siqraft/protocol';

import type { UiBackend } from '../backend/types.js';
import { Icon } from '../components/Icon.js';
import { useT, type MessageKey } from '../i18n/index.js';
import { MediaPreview } from '../media/MediaPreview.js';
import styles from './PreviewOverlay.module.css';
import {
  counterPosition,
  currentFrame,
  initPreviewNavigation,
  previewNavigationReducer,
  type PreviewFrame,
  type PreviewNavigationAction,
} from './navigation.js';

export interface PreviewOverlayProps {
  readonly pkg: PackageJson;
  /** Backend and document id used to load the package logo through `media.get`. */
  readonly backend: UiBackend;
  readonly docId: string;
  /** Tree node the preview starts from; omitted starts from the package screen. */
  readonly startNodeId?: string | undefined;
  readonly onClose: () => void;
}

const CONTENT_LABEL: Record<string, MessageKey> = {
  text: 'text',
  image: 'image',
  audio: 'sound',
  sound: 'sound',
  video: 'video',
  html: 'html',
};

function contentLabel(type: string): MessageKey {
  return CONTENT_LABEL[type] ?? 'contentElement';
}

function counts(pkg: PackageJson): { rounds: number; themes: number; questions: number } {
  let themes = 0;
  let questions = 0;
  for (const round of pkg.rounds) {
    themes += round.themes.length;
    for (const theme of round.themes) {
      questions += theme.questions.length;
    }
  }
  return { rounds: pkg.rounds.length, themes, questions };
}

function playableQuestions(round: PackageJson['rounds'][number]): number {
  let total = 0;
  for (const theme of round.themes) {
    for (const question of theme.questions) {
      if (question.price !== -1) {
        total += 1;
      }
    }
  }
  return total;
}

/** Scene chrome title: the kind of screen the stubs stand in for. */
function sceneTitleKey(scene: PreviewScene): MessageKey {
  switch (scene.kind) {
    case 'package':
      return 'previewKindPackage';
    case 'round':
      return 'previewKindRound';
    case 'table':
      return 'previewKindTable';
    case 'theme':
      return 'previewKindTheme';
    case 'question':
      return 'previewKindQuestion';
    case 'answer':
      return 'previewKindAnswer';
    case 'final':
      return 'previewKindFinal';
  }
}

function themeName(pkg: PackageJson, roundIndex: number, themeIndex: number): string {
  return pkg.rounds[roundIndex]?.themes[themeIndex]?.name ?? '';
}

interface QuestionAt {
  readonly theme: string;
  readonly price: number;
}

function questionAt(
  pkg: PackageJson,
  roundIndex: number,
  themeIndex: number,
  questionIndex: number,
): QuestionAt | null {
  const question = pkg.rounds[roundIndex]?.themes[themeIndex]?.questions[questionIndex];
  if (question === undefined) {
    return null;
  }
  return {
    theme: themeName(pkg, roundIndex, themeIndex),
    price: question.price,
  };
}

/** `package@logo` and plain file names both resolve through `Images`; URLs do not. */
function logoMediaName(logo: string): string {
  return logo.startsWith('@') ? logo.slice(1) : logo;
}

function isExternalUrl(value: string): boolean {
  return /^https?:\/\//i.test(value);
}

function logoInitial(name: string): string {
  const trimmed = name.trim();
  return trimmed === '' ? 'S' : trimmed.slice(0, 1).toUpperCase();
}

function PackLogo({
  backend,
  docId,
  logo,
  name,
}: {
  readonly backend: UiBackend;
  readonly docId: string;
  readonly logo: string;
  readonly name: string;
}) {
  const { t } = useT();
  const file = logoMediaName(logo);

  return (
    <div className={styles.logoPlate} data-testid="preview-logo-plate">
      {file === '' ? (
        <span className={styles.logoMark} data-testid="preview-logo">
          {logoInitial(name)}
        </span>
      ) : isExternalUrl(file) ? (
        <img className={styles.logoImage} src={file} alt="" data-testid="preview-logo" />
      ) : (
        <MediaPreview
          backend={backend}
          docId={docId}
          category="Images"
          name={file}
          missingLabel={t('mediaMissingHint')}
          testId="preview-logo"
        />
      )}
    </div>
  );
}

function ContentList({ items }: { readonly items: readonly ContentItem[] }) {
  const { t } = useT();
  return (
    <ul className={styles.items}>
      {items.map((item, index) => (
        <li key={`${item.type}-${String(index)}`} className={styles.item}>
          <span className={styles.itemType}>{t(contentLabel(item.type))}</span>
          <span className={styles.itemValue}>{item.value}</span>
        </li>
      ))}
    </ul>
  );
}

function ParamList({ params }: { readonly params: readonly Param[] }) {
  if (params.length === 0) {
    return null;
  }
  return (
    <ul className={styles.items}>
      {params.map((param, index) => (
        <li key={`${param.name}-${String(index)}`} className={styles.item}>
          <span className={styles.itemType}>{param.name}</span>
        </li>
      ))}
    </ul>
  );
}

function PackageScreen({
  pkg,
  scene,
  backend,
  docId,
}: {
  readonly pkg: PackageJson;
  readonly scene: Extract<PreviewScene, { kind: 'package' }>;
  readonly backend: UiBackend;
  readonly docId: string;
}) {
  const { t, count } = useT();
  const totals = counts(pkg);
  const name = scene.name.trim() === '' ? t('untitledPack') : scene.name;
  const author = pkg.info.authors.length > 0 ? pkg.info.authors.join(', ') : t('noAuthor');
  const summary = [
    author,
    `${String(totals.rounds)} ${count('round', totals.rounds)}`,
    `${String(totals.themes)} ${count('theme', totals.themes)}`,
    `${String(totals.questions)} ${count('question', totals.questions)}`,
  ].join(' · ');

  return (
    <div className={styles.start}>
      <div className={styles.startCard} data-testid="preview-package-card">
        <PackLogo backend={backend} docId={docId} logo={scene.logo} name={name} />
        <div>
          <div className={styles.startKicker}>{t('previewKindPackage')} · SIGame v5</div>
          <h1 className={styles.startName}>{name}</h1>
          <div className={styles.startBy}>{summary}</div>
          {scene.comments.trim() === '' ? null : (
            <div className={styles.credit} data-testid="preview-comments">
              <b className={styles.creditTitle}>{t('previewCommentTitle')}</b>
              <span>{scene.comments}</span>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

function RoundScreen({
  pkg,
  scene,
}: {
  readonly pkg: PackageJson;
  readonly scene: Extract<PreviewScene, { kind: 'round' }>;
}) {
  const { t, count } = useT();
  const round = pkg.rounds[scene.roundIndex];
  const themes = round?.themes.length ?? 0;
  const questions = round === undefined ? 0 : playableQuestions(round);

  return (
    <div className={styles.roundSplash}>
      <div className={styles.eyebrow}>
        {t('previewRoundOf', { n: scene.roundIndex + 1, total: pkg.rounds.length })}
      </div>
      <h1 className={styles.splashTitle}>{scene.name}</h1>
      <div className={styles.roundMeta}>
        <span className={styles.chip}>
          <strong>{themes}</strong> {count('theme', themes)}
        </span>
        <span className={styles.chip}>
          <strong>{questions}</strong> {count('question', questions)}
        </span>
        <span className={styles.chipGold}>{t('previewKindRound')}</span>
      </div>
    </div>
  );
}

function TableScreen({
  pkg,
  scene,
  dispatch,
}: {
  readonly pkg: PackageJson;
  readonly scene: Extract<PreviewScene, { kind: 'table' }>;
  readonly dispatch: Dispatch<PreviewNavigationAction>;
}) {
  const { t, count } = useT();
  const round = pkg.rounds[scene.roundIndex];
  if (round === undefined) {
    return null;
  }

  const themeCount = round.themes.length;
  const questionCount = playableQuestions(round);
  const columns = Math.max(1, ...round.themes.map((theme) => theme.questions.length));
  const gridStyle = {
    gridTemplateColumns: `var(--theme-col) repeat(${String(columns)}, minmax(0, 1fr))`,
  } as CSSProperties;

  return (
    <div className={styles.tableScreen}>
      <div className={styles.roundHead}>
        <div>
          <div className={styles.eyebrow}>
            {t('previewRoundOf', { n: scene.roundIndex + 1, total: pkg.rounds.length })}
          </div>
          <h1 className={styles.screenTitle}>{round.name}</h1>
          <p className={styles.screenSub}>{t('previewPlayed', { n: scene.played.size })}</p>
        </div>
        <div className={styles.roundMeta}>
          <span className={styles.chip}>
            <strong>{themeCount}</strong> {count('theme', themeCount)}
          </span>
          <span className={styles.chip}>
            <strong>{questionCount}</strong> {count('question', questionCount)}
          </span>
          <span className={styles.chipGold}>{t('previewKindTable')}</span>
        </div>
      </div>

      <div className={styles.table} style={gridStyle} data-testid="preview-table">
        {round.themes.map((theme, themeIndex) => (
          <ThemeRow
            key={theme.id}
            theme={theme}
            themeIndex={themeIndex}
            roundIndex={scene.roundIndex}
            columns={columns}
            played={scene.played}
            dispatch={dispatch}
          />
        ))}
      </div>
    </div>
  );
}

function ThemeRow({
  theme,
  themeIndex,
  roundIndex,
  columns,
  played,
  dispatch,
}: {
  readonly theme: PackageJson['rounds'][number]['themes'][number];
  readonly themeIndex: number;
  readonly roundIndex: number;
  readonly columns: number;
  readonly played: ReadonlySet<string>;
  readonly dispatch: Dispatch<PreviewNavigationAction>;
}) {
  return (
    <>
      <div className={styles.themeCell} data-testid={`preview-theme-cell-${String(themeIndex)}`}>
        <span className={styles.themeCellName}>{theme.name}</span>
      </div>
      {Array.from({ length: columns }, (_, questionIndex) => {
        const question = theme.questions[questionIndex];
        if (question === undefined) {
          return (
            <div
              key={`empty-${String(questionIndex)}`}
              className={styles.cellSpent}
              aria-hidden="true"
            />
          );
        }

        const testId = `preview-cell-${String(themeIndex)}-${String(questionIndex)}`;
        const isPlayed = played.has(question.id);
        const isEmpty = question.price === -1 || isPlayed;

        if (isEmpty) {
          return (
            <button
              key={question.id}
              type="button"
              className={styles.cellSpent}
              disabled
              data-testid={testId}
              data-played={isPlayed ? 'true' : 'false'}
              data-price={String(question.price)}
            />
          );
        }

        return (
          <button
            key={question.id}
            type="button"
            className={styles.priceCell}
            data-testid={testId}
            data-played="false"
            data-price={String(question.price)}
            onClick={() => {
              dispatch({
                type: 'gotoQuestion',
                roundIndex,
                themeIndex,
                questionIndex,
              });
            }}
          >
            {question.price}
          </button>
        );
      })}
    </>
  );
}

function ThemeScreen({
  pkg,
  scene,
}: {
  readonly pkg: PackageJson;
  readonly scene: Extract<PreviewScene, { kind: 'theme' }>;
}) {
  const { t } = useT();
  const round = pkg.rounds[scene.roundIndex];

  return (
    <div className={styles.themeScreen} data-testid="preview-theme-screen">
      <div className={styles.themeList}>
        {round?.themes.map((theme, themeIndex) => (
          <div
            key={theme.id}
            className={themeIndex === scene.themeIndex ? styles.themeItemActive : styles.themeItem}
          >
            <span className={styles.themeItemName}>{theme.name}</span>
          </div>
        ))}
      </div>
      <div className={styles.themeMain}>
        <div className={styles.eyebrow}>
          {t('previewRoundOf', { n: scene.roundIndex + 1, total: pkg.rounds.length })}
        </div>
        <div className={styles.themeKicker}>{t('previewKindTheme')}</div>
        <h1 className={styles.themeTitle}>{scene.name}</h1>
      </div>
    </div>
  );
}

function FinalScreen({
  pkg,
  scene,
}: {
  readonly pkg: PackageJson;
  readonly scene: Extract<PreviewScene, { kind: 'final' }>;
}) {
  const { t, count } = useT();

  return (
    <div className={styles.tableScreen}>
      <div className={styles.roundHead}>
        <div>
          <div className={styles.eyebrow}>
            {t('previewRoundOf', { n: scene.roundIndex + 1, total: pkg.rounds.length })} ·{' '}
            {t('previewKindFinal')}
          </div>
          <h1 className={styles.screenTitle}>{scene.name}</h1>
          <p className={styles.screenSub}>{t('previewFinalNote')}</p>
        </div>
        <div className={styles.roundMeta}>
          <span className={styles.chip}>
            <strong>{scene.themes.length}</strong> {count('theme', scene.themes.length)}
          </span>
          <span className={styles.chipGold}>
            {t('previewFinalThemes', { n: scene.themes.length })}
          </span>
        </div>
      </div>

      <div className={styles.finalGrid} data-testid="preview-final-themes">
        {scene.themes.map((theme, index) => (
          <div
            key={`${String(theme.themeIndex)}-${theme.name}`}
            className={styles.finalCard}
            data-testid={`preview-final-theme-${String(theme.themeIndex)}`}
          >
            <span className={styles.finalIdx}>{String(index + 1).padStart(2, '0')}</span>
            <span className={styles.finalName}>{theme.name}</span>
          </div>
        ))}
      </div>
    </div>
  );
}

function QuestionStub({ pkg, frame }: { readonly pkg: PackageJson; readonly frame: PreviewFrame }) {
  const { t } = useT();
  const scene = frame.scene;
  if (scene.kind !== 'question' && scene.kind !== 'answer') {
    return null;
  }

  const found = questionAt(pkg, scene.roundIndex, scene.themeIndex, scene.questionIndex);
  const steps = scene.steps.length;
  const step = scene.steps[frame.stepIndex];

  return (
    <>
      <div className={styles.caption} data-testid="preview-caption">
        <span>{found === null ? '' : found.theme}</span>
        <span className={styles.captionPrice}>{found === null ? '' : found.price}</span>
      </div>
      <div className={styles.stepTag}>
        {t('previewStepOf', { n: frame.stepIndex + 1, total: Math.max(steps, 1) })}
      </div>
      {step === undefined ? (
        <p className={styles.sub}>{t('previewKindQuestion')}</p>
      ) : step.kind === 'badge' ? (
        <>
          <div className={styles.eyebrow}>{t('previewStepBadge')}</div>
          <h2 className={styles.title}>{step.questionType}</h2>
          <ParamList params={step.params} />
        </>
      ) : step.kind === 'content' ? (
        <>
          <div className={styles.eyebrow}>{t('previewStepContent')}</div>
          <ContentList items={step.items} />
        </>
      ) : step.kind === 'ask' ? (
        <>
          <div className={styles.eyebrow}>{t('previewStepAsk')}</div>
          <p className={styles.sub}>{t('previewAskHint')}</p>
        </>
      ) : (
        <>
          <div className={styles.eyebrow}>{t('previewStepAnswerText')}</div>
          <h2 className={styles.title}>{step.text}</h2>
        </>
      )}
    </>
  );
}

function SceneBody({
  pkg,
  frame,
  backend,
  docId,
  dispatch,
}: {
  readonly pkg: PackageJson;
  readonly frame: PreviewFrame;
  readonly backend: UiBackend;
  readonly docId: string;
  readonly dispatch: Dispatch<PreviewNavigationAction>;
}) {
  const scene = frame.scene;

  switch (scene.kind) {
    case 'package':
      return <PackageScreen pkg={pkg} scene={scene} backend={backend} docId={docId} />;
    case 'round':
      return <RoundScreen pkg={pkg} scene={scene} />;
    case 'table':
      return <TableScreen pkg={pkg} scene={scene} dispatch={dispatch} />;
    case 'theme':
      return <ThemeScreen pkg={pkg} scene={scene} />;
    case 'final':
      return <FinalScreen pkg={pkg} scene={scene} />;
    case 'question':
    case 'answer':
      return <QuestionStub pkg={pkg} frame={frame} />;
  }
}

/** Scene-specific data attributes for the e2e checks. */
function sceneAttributes(scene: PreviewScene): Record<string, string> {
  switch (scene.kind) {
    case 'table':
      return { 'data-round-index': String(scene.roundIndex) };
    case 'theme':
      return {
        'data-round-index': String(scene.roundIndex),
        'data-theme-index': String(scene.themeIndex),
      };
    case 'question':
    case 'answer':
      return {
        'data-round-index': String(scene.roundIndex),
        'data-theme-index': String(scene.themeIndex),
        'data-question-index': String(scene.questionIndex),
      };
    case 'round':
    case 'final':
      return { 'data-round-index': String(scene.roundIndex) };
    case 'package':
      return {};
  }
}

/**
 * Full-screen game-like preview layer over the mounted editor (PV03 shell).
 * PV04 draws the package, round, board, theme and final screens; question and
 * answer screens stay stubs until PV05–PV06.
 */
export function PreviewOverlay({ pkg, backend, docId, startNodeId, onClose }: PreviewOverlayProps) {
  const { t } = useT();
  const scenes = useMemo(
    () => buildPreviewScenes(pkg, startNodeId === undefined ? {} : { startNodeId }),
    [pkg, startNodeId],
  );
  const [nav, dispatch] = useReducer(previewNavigationReducer, scenes, initPreviewNavigation);
  const rootRef = useRef<HTMLDivElement>(null);
  const frame = currentFrame(nav);
  const position = counterPosition(nav);

  // The editor stays mounted behind the layer. Move focus into it so keys do
  // not reach an editor field and Space does not scroll the hidden page.
  useEffect(() => {
    rootRef.current?.focus();
  }, []);

  useEffect(() => {
    dispatch({ type: 'reset', scenes });
  }, [scenes]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent): void => {
      if (event.ctrlKey || event.metaKey || event.altKey) {
        return;
      }
      switch (event.key) {
        case 'Escape':
          event.preventDefault();
          onClose();
          break;
        case 'ArrowRight':
        case ' ':
        case 'Spacebar':
          event.preventDefault();
          dispatch({ type: 'next' });
          break;
        case 'ArrowLeft':
          event.preventDefault();
          dispatch({ type: 'prev' });
          break;
        default:
          break;
      }
    };
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('keydown', onKey);
    };
  }, [onClose]);

  return (
    <div
      ref={rootRef}
      className={styles.overlay}
      role="dialog"
      aria-modal="true"
      aria-label={t('preview')}
      tabIndex={-1}
      data-testid="preview-overlay"
    >
      <div className={styles.chrome}>
        <div className={styles.brand}>
          <span className={styles.brandMark}>S</span>
          <span className={styles.brandText}>{t('previewBrand')}</span>
        </div>
        <div className={styles.chromeTitle}>
          {frame === null ? t('preview') : t(sceneTitleKey(frame.scene))}
        </div>
        <div className={styles.chromeRight}>
          <span className={styles.packName}>
            {pkg.name.trim() === '' ? t('untitledPack') : pkg.name}
          </span>
          <span className={styles.esc}>
            <span className={styles.kbd}>Esc</span>
            {t('previewEscHint')}
          </span>
          <button
            type="button"
            className={styles.close}
            onClick={onClose}
            data-testid="preview-close"
          >
            <Icon name="x" size={13} />
            {t('close')}
          </button>
        </div>
      </div>

      <div className={styles.inner} data-testid="preview-inner">
        {frame === null ? (
          <div className={styles.empty} data-testid="preview-scene" data-kind="empty">
            {t('previewEmpty')}
          </div>
        ) : (
          <div
            className={styles.scene}
            data-testid="preview-scene"
            data-kind={frame.scene.kind}
            {...sceneAttributes(frame.scene)}
          >
            <SceneBody
              pkg={pkg}
              frame={frame}
              backend={backend}
              docId={docId}
              dispatch={dispatch}
            />
          </div>
        )}
        {frame !== null && (frame.scene.kind === 'question' || frame.scene.kind === 'answer') ? (
          <p className={styles.stubNote}>{t('previewStubNote')}</p>
        ) : null}
      </div>

      <div className={styles.hints}>
        <span className={styles.hintGroup}>
          <span className={styles.kbd}>←</span>
          <span className={styles.kbd}>→</span>
          {t('previewHintSteps')}
        </span>
        <span className={styles.sep} />
        <span className={styles.hintGroup}>
          <span className={styles.kbd}>Space</span>
          {t('previewHintNext')}
        </span>
        <span className={styles.sep} />
        <span className={styles.hintGroup}>
          <span className={styles.kbd}>Esc</span>
          {t('previewHintBack')}
        </span>
        <span className={styles.hintRight}>
          <span className={styles.stepPill} data-testid="preview-counter">
            <span className={styles.dot} />
            {t('previewCounter', { n: position.n, total: position.total })}
          </span>
        </span>
      </div>
    </div>
  );
}
