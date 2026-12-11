import { useEffect, useMemo, useReducer, useRef } from 'react';
import { buildPreviewScenes } from '@siqraft/core';
import type { ContentItem, Param, PreviewScene } from '@siqraft/core';
import type { PackageJson } from '@siqraft/protocol';

import { Icon } from '../components/Icon.js';
import { useT, type MessageKey } from '../i18n/index.js';
import styles from './PreviewOverlay.module.css';
import {
  counterPosition,
  currentFrame,
  initPreviewNavigation,
  previewNavigationReducer,
  type PreviewFrame,
} from './navigation.js';

export interface PreviewOverlayProps {
  readonly pkg: PackageJson;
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

function roundName(pkg: PackageJson, roundIndex: number): string {
  return pkg.rounds[roundIndex]?.name ?? '';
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

function SceneBody({ pkg, frame }: { readonly pkg: PackageJson; readonly frame: PreviewFrame }) {
  const { t } = useT();
  const scene = frame.scene;

  switch (scene.kind) {
    case 'package': {
      const totals = counts(pkg);
      return (
        <>
          <div className={styles.eyebrow}>{t('previewKindPackage')}</div>
          <h1 className={styles.title}>
            {scene.name.trim() === '' ? t('untitledPack') : scene.name}
          </h1>
          <p className={styles.sub}>
            {t('previewPackageCounts', {
              rounds: totals.rounds,
              themes: totals.themes,
              questions: totals.questions,
            })}
          </p>
          <div className={styles.meta}>
            {pkg.info.authors.length > 0 ? pkg.info.authors.join(', ') : t('noAuthor')}
            {scene.logo.trim() === '' ? '' : ` · ${t('previewLogo', { name: scene.logo })}`}
          </div>
          {scene.comments.trim() === '' ? null : (
            <div className={styles.comment}>
              <div className={styles.commentTitle}>{t('previewCommentTitle')}</div>
              <div className={styles.commentText}>{scene.comments}</div>
            </div>
          )}
        </>
      );
    }
    case 'round':
      return (
        <>
          <div className={styles.eyebrow}>
            {t('previewRoundOf', { n: scene.roundIndex + 1, total: pkg.rounds.length })}
          </div>
          <h1 className={styles.title}>{scene.name}</h1>
        </>
      );
    case 'table':
      return (
        <>
          <div className={styles.eyebrow}>{roundName(pkg, scene.roundIndex)}</div>
          <h1 className={styles.title}>{t('previewKindTable')}</h1>
          <p className={styles.sub}>{t('previewPlayed', { n: scene.played.size })}</p>
        </>
      );
    case 'theme':
      return (
        <>
          <div className={styles.eyebrow}>{roundName(pkg, scene.roundIndex)}</div>
          <h1 className={styles.title}>{scene.name}</h1>
        </>
      );
    case 'question':
    case 'answer': {
      const found = questionAt(pkg, scene.roundIndex, scene.themeIndex, scene.questionIndex);
      const steps = scene.steps.length;
      const step = scene.steps[frame.stepIndex];
      return (
        <>
          <div className={styles.caption}>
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
    case 'final':
      return (
        <>
          <div className={styles.eyebrow}>
            {t('previewFinalThemes', { n: scene.themes.length })}
          </div>
          <h1 className={styles.title}>{scene.name}</h1>
          <ul className={styles.themes}>
            {scene.themes.map((theme) => (
              <li key={`${theme.themeIndex}-${theme.name}`} className={styles.themeRow}>
                {theme.name}
              </li>
            ))}
          </ul>
          <p className={styles.sub}>{t('previewFinalNote')}</p>
        </>
      );
  }
}

/**
 * PV03 shell: a full-screen layer over the mounted editor with the mockup's
 * chrome, key hints and step counter. Screens stay minimal stubs until PV04–PV06.
 */
export function PreviewOverlay({ pkg, startNodeId, onClose }: PreviewOverlayProps) {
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

      <div className={styles.inner}>
        {frame === null ? (
          <div className={styles.empty} data-testid="preview-scene" data-kind="empty">
            {t('previewEmpty')}
          </div>
        ) : (
          <div className={styles.scene} data-testid="preview-scene" data-kind={frame.scene.kind}>
            <SceneBody pkg={pkg} frame={frame} />
          </div>
        )}
        <p className={styles.stubNote}>{t('previewStubNote')}</p>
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
