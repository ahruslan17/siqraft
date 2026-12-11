import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useReducer,
  useRef,
  useState,
} from 'react';
import type { CSSProperties, Dispatch } from 'react';
import { buildPreviewScenes } from '@siqraft/core';
import type { ContentItem, Issue, PreviewScene } from '@siqraft/core';
import type { PackageJson } from '@siqraft/protocol';

import type { UiBackend } from '../backend/types.js';
import { Icon } from '../components/Icon.js';
import { useT, type MessageKey } from '../i18n/index.js';
import { MediaPreview } from '../media/MediaPreview.js';
import {
  contentItemsUpTo,
  groupContent,
  isStageMedia,
  mediaKind,
  withoutDuplicateAnswerText,
  type ContentGroups,
} from './content.js';
import { BackgroundMedia, ContentMedia } from './ContentMedia.js';
import { FitText } from './FitText.js';
import { isClamped } from './fit.js';
import styles from './PreviewOverlay.module.css';
import {
  counterPosition,
  currentFrame,
  initPreviewNavigation,
  previewNavigationReducer,
  type PreviewFrame,
  type PreviewNavigationAction,
} from './navigation.js';
import { WarningsPanel } from './WarningsPanel.js';
import { previewNodeIssues, previewSceneWarnings } from './warnings.js';

/** Callback for the PV07 text-overflow check, fed by `FitText`. */
export type OverflowReporter = (key: string, overflow: boolean) => void;

export interface PreviewOverlayProps {
  readonly pkg: PackageJson;
  /** Backend and document id used to load the package logo through `media.get`. */
  readonly backend: UiBackend;
  readonly docId: string;
  /** Last `doc.issues` snapshot; the warnings panel shows those of the node. */
  readonly issues: readonly Issue[];
  /** Tree node the preview starts from; omitted starts from the package screen. */
  readonly startNodeId?: string | undefined;
  /** PV07: closes the preview and selects the warning's node in the editor. */
  readonly onGoToNode: (nodeId: string) => void;
  readonly onClose: () => void;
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

/** Scene chrome title: the kind of screen currently being shown. */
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

function HostLines({ lines }: { readonly lines: readonly string[] }) {
  const { t } = useT();
  return (
    <div className={styles.hostStrip} data-testid="preview-host-lines">
      {lines.map((line, index) => (
        <div
          className={styles.hostLine}
          key={`${String(index)}-${line}`}
          data-testid="preview-host-line"
        >
          <span className={styles.hostLabel}>
            <Icon name="chat" size={12} />
            {t('previewHost')}
          </span>
          <span className={styles.hostText}>{line}</span>
        </div>
      ))}
    </div>
  );
}

function MediaStrip({
  items,
  backend,
  docId,
  stepKey,
  variant = 'stage',
}: {
  readonly items: readonly ContentItem[];
  readonly backend: UiBackend;
  readonly docId: string;
  readonly stepKey: string;
  readonly variant?: 'stage' | 'answer';
}) {
  return (
    <div className={styles.mediaStrip}>
      {items.map((item, index) => (
        <ContentMedia
          key={`${stepKey}-${item.type}-${String(index)}-${item.value}`}
          item={item}
          backend={backend}
          docId={docId}
          variant={variant}
        />
      ))}
    </div>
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

const SPECIAL_TITLE: Record<string, MessageKey> = {
  stake: 'previewSpecialStakeTitle',
  stakeAll: 'previewSpecialStakeAllTitle',
  secret: 'previewSpecialSecretTitle',
  secretPublicPrice: 'previewSpecialSecretPublicPriceTitle',
  secretNoQuestion: 'previewSpecialSecretNoQuestionTitle',
  noRisk: 'previewSpecialNoRiskTitle',
  forAll: 'previewSpecialForAllTitle',
};

const SPECIAL_DESC: Record<string, MessageKey> = {
  stake: 'previewSpecialStakeDesc',
  stakeAll: 'previewSpecialStakeAllDesc',
  secret: 'previewSpecialSecretDesc',
  secretPublicPrice: 'previewSpecialSecretPublicPriceDesc',
  secretNoQuestion: 'previewSpecialSecretNoQuestionDesc',
  noRisk: 'previewSpecialNoRiskDesc',
  forAll: 'previewSpecialForAllDesc',
};

function QuestionCaption({ theme, price }: { readonly theme: string; readonly price: number }) {
  const { t } = useT();
  return (
    <div className={styles.qCaption} data-testid="preview-caption">
      <div className={styles.qTheme}>
        <span>{t('previewThemeLabel')}</span>
        <b>{theme}</b>
      </div>
      <div className={styles.qPrice}>{price}</div>
    </div>
  );
}

/**
 * PV07: the text+image layout clamps the question heading to two lines. The
 * ellipsis silently hides part of the question, so the same overflow warning
 * as `FitText` is reported when `scrollHeight` exceeds the visible box.
 */
function ClampedHeading({
  text,
  reportOverflow,
}: {
  readonly text: string;
  readonly reportOverflow: OverflowReporter;
}) {
  const ref = useRef<HTMLHeadingElement>(null);
  const reportedRef = useRef(false);
  const overflowRef = useRef(false);

  useLayoutEffect(() => {
    const node = ref.current;
    if (node === null) {
      return;
    }

    const measure = (): void => {
      const overflow = isClamped(node.scrollHeight, node.clientHeight);
      if (!reportedRef.current || overflowRef.current !== overflow) {
        reportedRef.current = true;
        overflowRef.current = overflow;
        reportOverflow('question-heading', overflow);
      }
    };

    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(node);
    return () => {
      observer.disconnect();
    };
  }, [text, reportOverflow]);

  return (
    <h2 ref={ref} className={styles.qName} data-testid="preview-stage-heading">
      {text}
    </h2>
  );
}

function StageBody({
  groups,
  emptyText,
  backend,
  docId,
  stepKey,
  reportOverflow,
}: {
  readonly groups: ContentGroups;
  readonly emptyText: string;
  readonly backend: UiBackend;
  readonly docId: string;
  readonly stepKey: string;
  readonly reportOverflow: OverflowReporter;
}) {
  const stageItems = groups.media.filter(isStageMedia);
  const cardItems = groups.media.filter((item) => !isStageMedia(item));

  return (
    <div className={styles.qBody} data-testid="preview-question-body">
      {stageItems.length > 0 ? (
        <>
          {groups.stageText === '' ? null : (
            <ClampedHeading text={groups.stageText} reportOverflow={reportOverflow} />
          )}
          <div className={styles.qMediaArea} data-testid="preview-stage-media">
            {stageItems.map((item, index) => (
              <div
                className={styles.stageMediaItem}
                key={`${stepKey}-${item.type}-${String(index)}-${item.value}`}
                data-media-type={item.type}
              >
                <ContentMedia item={item} backend={backend} docId={docId} variant="stage" />
              </div>
            ))}
          </div>
        </>
      ) : (
        <div className={styles.qStage}>
          {groups.stageText === '' ? (
            <div className={styles.qEmpty}>{emptyText}</div>
          ) : (
            <FitText
              text={groups.stageText}
              maxFontSize={64}
              testId="preview-stage-text"
              onOverflow={(overflow) => {
                reportOverflow('question-stage', overflow);
              }}
            />
          )}
        </div>
      )}
      {cardItems.length > 0 ? (
        <MediaStrip items={cardItems} backend={backend} docId={docId} stepKey={stepKey} />
      ) : null}
      {groups.hostLines.length > 0 ? <HostLines lines={groups.hostLines} /> : null}
      <BackgroundMedia items={groups.background} backend={backend} docId={docId} />
    </div>
  );
}

function SpecialScreen({
  pkg,
  scene,
  step,
}: {
  readonly pkg: PackageJson;
  readonly scene: Extract<PreviewScene, { kind: 'question' }>;
  readonly step: Extract<PreviewScene, { kind: 'question' }>['steps'][number];
}) {
  const { t } = useT();
  if (step.kind !== 'badge') {
    return null;
  }
  const round = pkg.rounds[scene.roundIndex];
  const titleKey = SPECIAL_TITLE[step.questionType] ?? 'previewSpecialUnknownTitle';
  const descKey = SPECIAL_DESC[step.questionType] ?? 'previewSpecialUnknownDesc';

  return (
    <div className={styles.specialScreen} data-testid="preview-special">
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
      <div className={styles.specialMain}>
        <span className={styles.specialBadge}>
          {t('previewSpecialBadge', { type: step.questionType })}
        </span>
        <h1 className={styles.specialTitle} data-testid="preview-special-title">
          {t(titleKey)}
        </h1>
        <div className={styles.specialDesc}>
          <b>{t('previewSpecialInGame')}</b> {t(descKey)}
        </div>
        <div className={styles.specialNote}>{t('previewSpecialNote')}</div>
      </div>
    </div>
  );
}

function QuestionScreen({
  pkg,
  frame,
  backend,
  docId,
  reportOverflow,
}: {
  readonly pkg: PackageJson;
  readonly frame: PreviewFrame;
  readonly backend: UiBackend;
  readonly docId: string;
  readonly reportOverflow: OverflowReporter;
}) {
  const { t } = useT();
  const scene = frame.scene;
  if (scene.kind !== 'question') {
    return null;
  }

  const step = scene.steps[frame.stepIndex];
  if (step?.kind === 'badge') {
    return <SpecialScreen pkg={pkg} scene={scene} step={step} />;
  }

  const found = questionAt(pkg, scene.roundIndex, scene.themeIndex, scene.questionIndex);
  const groups = groupContent(contentItemsUpTo(scene.steps, frame.stepIndex));
  const waiting = step?.kind === 'ask';
  const stepKey = `question-${String(scene.questionIndex)}-${String(frame.stepIndex)}`;
  const kinds = new Set(groups.media.map(mediaKind));
  const mediaNote = kinds.has('image')
    ? t('previewMediaImageNote')
    : kinds.has('video')
      ? t('previewMediaVideoNote')
      : kinds.has('audio')
        ? t('previewMediaAudioNote')
        : t('previewTextFitNote');

  return (
    <div
      className={styles.questionScreen}
      data-testid="preview-question-screen"
      data-waiting={waiting ? 'true' : 'false'}
    >
      <QuestionCaption theme={found?.theme ?? ''} price={found?.price ?? 0} />
      <StageBody
        groups={groups}
        emptyText={t('previewNoText')}
        backend={backend}
        docId={docId}
        stepKey={stepKey}
        reportOverflow={reportOverflow}
      />
      <div className={styles.qFoot} data-testid="preview-question-foot">
        <span className={styles.qFootLeft}>
          <span className={styles.kbd}>→</span>
          <span className={styles.accent}>
            {waiting ? t('previewQuestionWaiting') : t('previewQuestionShowAnswer')}
          </span>
        </span>
        <span className={styles.qFootRight}>{waiting ? t('previewAskHint') : mediaNote}</span>
      </div>
    </div>
  );
}

function AnswerScreen({
  pkg,
  frame,
  backend,
  docId,
  reportOverflow,
}: {
  readonly pkg: PackageJson;
  readonly frame: PreviewFrame;
  readonly backend: UiBackend;
  readonly docId: string;
  readonly reportOverflow: OverflowReporter;
}) {
  const { t } = useT();
  const scene = frame.scene;
  if (scene.kind !== 'answer') {
    return null;
  }

  const step = scene.steps[frame.stepIndex];
  const first = scene.steps[0];
  const right = first?.kind === 'answerText' ? first.text : '';
  const found = questionAt(pkg, scene.roundIndex, scene.themeIndex, scene.questionIndex);
  const items =
    step?.kind === 'content'
      ? withoutDuplicateAnswerText(contentItemsUpTo(scene.steps, frame.stepIndex), right)
      : [];
  const groups = groupContent(items);
  const visualMedia = groups.media.filter(isStageMedia);
  const cardMedia = groups.media.filter((item) => !isStageMedia(item));
  const hasVisual = visualMedia.length > 0;
  const hasExtras =
    groups.stageText !== '' ||
    groups.hostLines.length > 0 ||
    groups.media.length > 0 ||
    groups.background.length > 0;

  return (
    <div className={styles.questionScreen} data-testid="preview-answer-screen">
      <QuestionCaption theme={found?.theme ?? ''} price={found?.price ?? 0} />
      <div
        className={hasVisual ? `${styles.answerCard} ${styles.answerCardMedia}` : styles.answerCard}
        data-testid="preview-answer"
      >
        <div className={styles.answerLabel}>{t('previewAnswerLabel')}</div>
        {scene.steps.length === 0 ? (
          <div className={styles.qEmpty} data-testid="preview-answer-empty-content">
            {t('previewAnswerEmptyContent')}
          </div>
        ) : right.trim() === '' ? (
          <div className={styles.qEmpty}>{t('previewNoAnswer')}</div>
        ) : (
          <FitText
            text={right}
            maxFontSize={88}
            minFontSize={24}
            className={
              hasVisual
                ? `${styles.answerTextFit} ${styles.answerTextWithMedia}`
                : styles.answerTextFit
            }
            testId="preview-answer-text"
            onOverflow={(overflow) => {
              reportOverflow('answer-text', overflow);
            }}
          />
        )}
        {hasExtras ? (
          <div
            className={
              hasVisual ? `${styles.answerExtra} ${styles.answerExtraMedia}` : styles.answerExtra
            }
            data-testid="preview-answer-extra"
          >
            {groups.stageText === '' ? null : (
              <FitText
                text={groups.stageText}
                maxFontSize={38}
                className={hasVisual ? styles.answerExtraTextCompact : styles.answerExtraText}
                testId="preview-answer-content-text"
                onOverflow={(overflow) => {
                  reportOverflow('answer-extra-text', overflow);
                }}
              />
            )}
            {visualMedia.length > 0 ? (
              <div className={styles.answerMediaArea} data-testid="preview-answer-media">
                {visualMedia.map((item, index) => (
                  <div
                    className={styles.stageMediaItem}
                    key={`answer-${String(index)}-${item.type}-${item.value}`}
                    data-media-type={item.type}
                  >
                    <ContentMedia item={item} backend={backend} docId={docId} variant="stage" />
                  </div>
                ))}
              </div>
            ) : null}
            {cardMedia.length > 0 ? (
              <MediaStrip
                items={cardMedia}
                backend={backend}
                docId={docId}
                stepKey={`answer-${String(scene.questionIndex)}-${String(frame.stepIndex)}`}
                variant="answer"
              />
            ) : null}
            {groups.hostLines.length > 0 ? <HostLines lines={groups.hostLines} /> : null}
            <BackgroundMedia items={groups.background} backend={backend} docId={docId} />
          </div>
        ) : null}
      </div>
      <div className={styles.qFoot}>
        <span className={styles.qFootLeft}>
          <span className={styles.kbd}>→</span>
          <span className={styles.accent}>{t('previewAnswerNextNote')}</span>
        </span>
        <span className={styles.qFootRight}>{t('previewAnswerKeepsNote')}</span>
      </div>
    </div>
  );
}

function SceneBody({
  pkg,
  frame,
  backend,
  docId,
  dispatch,
  reportOverflow,
}: {
  readonly pkg: PackageJson;
  readonly frame: PreviewFrame;
  readonly backend: UiBackend;
  readonly docId: string;
  readonly dispatch: Dispatch<PreviewNavigationAction>;
  readonly reportOverflow: OverflowReporter;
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
      return (
        <QuestionScreen
          pkg={pkg}
          frame={frame}
          backend={backend}
          docId={docId}
          reportOverflow={reportOverflow}
        />
      );
    case 'answer':
      return (
        <AnswerScreen
          pkg={pkg}
          frame={frame}
          backend={backend}
          docId={docId}
          reportOverflow={reportOverflow}
        />
      );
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
 * PV04 draws the package, round, board, theme and final screens, PV05 draws
 * question and answer text with placement and auto-fit, and PV06 plays media
 * through `media.get`: images/video on the stage, sound/HTML as cards.
 */
export function PreviewOverlay({
  pkg,
  backend,
  docId,
  issues,
  startNodeId,
  onGoToNode,
  onClose,
}: PreviewOverlayProps) {
  const { t } = useT();
  const scenes = useMemo(
    () => buildPreviewScenes(pkg, startNodeId === undefined ? {} : { startNodeId }),
    [pkg, startNodeId],
  );
  const [nav, dispatch] = useReducer(previewNavigationReducer, scenes, initPreviewNavigation);
  const rootRef = useRef<HTMLDivElement>(null);
  const frame = currentFrame(nav);
  const position = counterPosition(nav);

  const [warningsOpen, setWarningsOpen] = useState(false);
  const frameKey =
    frame === null ? 'none' : `${String(frame.sceneIndex)}:${String(frame.stepIndex)}`;
  const frameKeyRef = useRef(frameKey);
  frameKeyRef.current = frameKey;
  // The check is per frame: `FitText` reports for the frame it is mounted in,
  // and a report from a previous frame never keeps a warning.
  const [overflowState, setOverflowState] = useState<{
    readonly frame: string;
    readonly keys: ReadonlySet<string>;
  }>(() => ({ frame: frameKey, keys: new Set() }));
  const reportOverflow = useCallback<OverflowReporter>((key, overflow) => {
    const frameAtReport = frameKeyRef.current;
    setOverflowState((current) => {
      const keys = current.frame === frameAtReport ? new Set(current.keys) : new Set<string>();
      if (overflow) {
        keys.add(key);
      } else {
        keys.delete(key);
      }
      return { frame: frameAtReport, keys };
    });
  }, []);
  const textOverflow = overflowState.frame === frameKey && overflowState.keys.size > 0;

  const sceneWarnings = useMemo(
    () => (frame === null ? [] : previewSceneWarnings(pkg, frame.scene, { textOverflow })),
    [pkg, frame, textOverflow],
  );
  const nodeIssues = useMemo(
    () => (frame === null ? [] : previewNodeIssues(pkg, frame.scene, issues, sceneWarnings)),
    [pkg, frame, issues, sceneWarnings],
  );
  const warningCount = sceneWarnings.length + nodeIssues.length;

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
      // A focused button (media play, warning, close) handles Space itself;
      // advancing the step here would act twice.
      if (
        event.key === ' ' &&
        event.target instanceof HTMLElement &&
        event.target.closest('button') !== null
      ) {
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
          <button
            type="button"
            className={styles.warningsToggle}
            aria-expanded={warningsOpen}
            aria-controls="preview-warnings-panel"
            title={t('previewWarningsToggle')}
            aria-label={t('previewWarningsToggle')}
            data-testid="preview-warnings-toggle"
            data-count={warningCount}
            data-tone={warningCount === 0 ? 'none' : 'warning'}
            onClick={() => {
              setWarningsOpen((open) => !open);
            }}
          >
            <Icon name="alertCircle" size={13} />
            <span className={styles.warningsBadge} data-testid="preview-warnings-count">
              {warningCount}
            </span>
          </button>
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
        <div className={styles.stageArea}>
          {frame === null ? (
            <div className={styles.empty} data-testid="preview-scene" data-kind="empty">
              {t('previewEmpty')}
            </div>
          ) : (
            <div
              className={styles.scene}
              data-testid="preview-scene"
              data-kind={frame.scene.kind}
              data-step-index={String(frame.stepIndex)}
              {...sceneAttributes(frame.scene)}
            >
              <SceneBody
                pkg={pkg}
                frame={frame}
                backend={backend}
                docId={docId}
                dispatch={dispatch}
                reportOverflow={reportOverflow}
              />
            </div>
          )}
        </div>
        {warningsOpen ? (
          <WarningsPanel
            warnings={sceneWarnings}
            issues={nodeIssues}
            onGoToNode={onGoToNode}
            onClose={() => {
              setWarningsOpen(false);
            }}
          />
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
