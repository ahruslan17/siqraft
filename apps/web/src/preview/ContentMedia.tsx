import { useEffect, useRef, useState } from 'react';
import type { ContentItem, MediaCategory } from '@siqraft/core';

import { base64ToBytes } from '../backend/base64.js';
import type { UiBackend } from '../backend/types.js';
import { Icon, type IconName } from '../components/Icon.js';
import { useT } from '../i18n/index.js';
import { MediaPreview } from '../media/MediaPreview.js';
import {
  isBackgroundAudio,
  mediaKind,
  mediaSource,
  type MediaKind,
  type MediaSource,
} from './content.js';
import styles from './PreviewOverlay.module.css';

type MediaLoad =
  | { readonly status: 'loading' }
  | { readonly status: 'ready'; readonly url: string }
  | { readonly status: 'missing' };

/**
 * Loads package media through `media.get` and keeps an object URL for the
 * lifetime of the component. The URL is revoked when the file or step changes
 * (the caller remounts on a step change) and on unmount.
 */
function useLocalMediaUrl(
  backend: UiBackend,
  docId: string,
  category: MediaCategory,
  name: string,
): MediaLoad {
  const [load, setLoad] = useState<MediaLoad>({ status: 'loading' });

  useEffect(() => {
    let cancelled = false;
    let objectUrl: string | null = null;
    setLoad({ status: 'loading' });

    if (name === '') {
      setLoad({ status: 'missing' });
      return () => {
        cancelled = true;
      };
    }

    void backend['media.get']({ docId, category, name }).then(
      (result) => {
        if (cancelled) {
          return;
        }
        if (typeof URL.createObjectURL !== 'function') {
          setLoad({ status: 'missing' });
          return;
        }
        const bytes = base64ToBytes(result.base64);
        const buffer = new ArrayBuffer(bytes.byteLength);
        new Uint8Array(buffer).set(bytes);
        objectUrl = URL.createObjectURL(new Blob([buffer], { type: result.mime }));
        setLoad({ status: 'ready', url: objectUrl });
      },
      () => {
        if (!cancelled) {
          setLoad({ status: 'missing' });
        }
      },
    );

    return () => {
      cancelled = true;
      if (objectUrl !== null) {
        URL.revokeObjectURL(objectUrl);
      }
    };
  }, [backend, category, docId, name]);

  return load;
}

const KIND_ICON: Record<MediaKind, IconName> = {
  image: 'image',
  audio: 'sound',
  video: 'video',
  html: 'globe',
};

function MediaTag({ category, name }: { readonly category: string; readonly name: string }) {
  return (
    <span className={styles.mediaTag} data-testid="preview-media-tag">
      {category} / {name}
    </span>
  );
}

function MissingMediaCard({
  icon,
  name,
  title,
}: {
  readonly icon: IconName;
  readonly name: string;
  readonly title?: string | undefined;
}) {
  const { t } = useT();
  return (
    <div className={styles.missingCard} data-testid="preview-media-missing" role="alert">
      <span className={styles.missingIcon}>
        <Icon name={icon} size={20} />
      </span>
      <span className={styles.missingBody}>
        <b>{title ?? t('previewMediaMissing')}</b>
        <span className={styles.missingName}>{name}</span>
      </span>
    </div>
  );
}

function ExternalMediaCard({ source }: { readonly source: MediaSource & { kind: 'external' } }) {
  const { t } = useT();
  const label =
    source.mediaKind === 'image'
      ? t('image')
      : source.mediaKind === 'audio'
        ? t('sound')
        : source.mediaKind === 'video'
          ? t('video')
          : t('html');
  return (
    <a
      className={styles.externalCard}
      href={source.url}
      target="_blank"
      rel="noreferrer noopener"
      data-testid="preview-media-external"
      data-media-kind={source.mediaKind}
    >
      <span className={styles.mediaIcon}>
        <Icon name={KIND_ICON[source.mediaKind]} size={17} />
      </span>
      <span className={styles.mediaBody}>
        <b>
          {label} · {t('previewMediaExternal')}
        </b>
        <span className={styles.mediaName}>{source.url}</span>
      </span>
      <span className={styles.mediaPhase}>{t('previewMediaOpenLink')}</span>
    </a>
  );
}

function HtmlCard({ source, name }: { readonly source: MediaSource; readonly name: string }) {
  const { t } = useT();
  return (
    <div className={styles.htmlCard} data-testid="preview-media-html" data-media-kind="html">
      <span className={styles.mediaIcon}>
        <Icon name="globe" size={17} />
      </span>
      <span className={styles.mediaBody}>
        <b>{t('html')}</b>
        <span className={styles.mediaName}>{source.kind === 'external' ? source.url : name}</span>
        <span className={styles.mediaNotice}>{t('previewMediaHtmlNotice')}</span>
      </span>
      {source.kind === 'external' ? (
        <a className={styles.mediaLink} href={source.url} target="_blank" rel="noreferrer noopener">
          {t('previewMediaOpenLink')}
        </a>
      ) : null}
    </div>
  );
}

function UnknownMediaCard({ item }: { readonly item: ContentItem }) {
  const { t } = useT();
  return (
    <div
      className={styles.htmlCard}
      data-testid="preview-media-unknown"
      data-media-kind={item.type}
    >
      <span className={styles.mediaIcon}>
        <Icon name="paperclip" size={17} />
      </span>
      <span className={styles.mediaBody}>
        <b>{t('contentElement')}</b>
        <span className={styles.mediaName}>
          {item.type} · {item.value}
        </span>
      </span>
    </div>
  );
}

function ExternalImage({ source }: { readonly source: MediaSource & { kind: 'external' } }) {
  const [broken, setBroken] = useState(false);
  if (broken) {
    return <MissingMediaCard icon="image" name={source.url} />;
  }
  return (
    <div
      className={styles.mediaFrame}
      data-testid="preview-media-image"
      data-media-source="external"
    >
      <img
        className={styles.mediaImage}
        src={source.url}
        alt=""
        loading="lazy"
        referrerPolicy="no-referrer"
        data-testid="preview-media-image-element"
        onError={() => setBroken(true)}
      />
      <MediaTag category="URL" name={source.url} />
    </div>
  );
}

function LocalImage({
  backend,
  docId,
  category,
  name,
  variant,
}: {
  readonly backend: UiBackend;
  readonly docId: string;
  readonly category: MediaCategory;
  readonly name: string;
  readonly variant: 'stage' | 'answer';
}) {
  const { t } = useT();
  return (
    <div
      className={variant === 'answer' ? styles.answerThumb : styles.mediaFrame}
      data-testid="preview-media-image"
      data-media-source="local"
    >
      <MediaPreview
        backend={backend}
        docId={docId}
        category={category}
        name={name}
        missingLabel={t('previewMediaMissing')}
        testId="preview-media-image-element"
      />
      {variant === 'stage' ? <MediaTag category={category} name={name} /> : null}
    </div>
  );
}

function PlayButton({
  playing,
  disabled = false,
  onClick,
}: {
  readonly playing: boolean;
  readonly disabled?: boolean | undefined;
  readonly onClick: () => void;
}) {
  const { t } = useT();
  return (
    <button
      type="button"
      className={playing ? `${styles.playButton} ${styles.playButtonActive}` : styles.playButton}
      aria-label={playing ? t('previewMediaPause') : t('previewMediaPlay')}
      data-testid="preview-media-play"
      data-playing={playing ? 'true' : 'false'}
      disabled={disabled}
      onClick={onClick}
    >
      <Icon name={playing ? 'stop' : 'sound'} size={14} />
      {playing ? t('previewMediaPause') : t('previewMediaPlay')}
    </button>
  );
}

function LocalAudio({
  backend,
  docId,
  category,
  name,
}: {
  readonly backend: UiBackend;
  readonly docId: string;
  readonly category: MediaCategory;
  readonly name: string;
}) {
  const { t } = useT();
  const load = useLocalMediaUrl(backend, docId, category, name);
  const audioRef = useRef<HTMLAudioElement>(null);
  const [playing, setPlaying] = useState(false);
  const [broken, setBroken] = useState(false);

  useEffect(
    () => () => {
      audioRef.current?.pause();
    },
    [],
  );

  if (load.status === 'missing' || broken) {
    return <MissingMediaCard icon="sound" name={name} />;
  }

  const toggle = (): void => {
    const audio = audioRef.current;
    if (audio === null) {
      return;
    }
    if (playing) {
      audio.pause();
    } else {
      void audio.play().catch(() => setBroken(true));
    }
  };

  return (
    <div
      className={styles.playerCard}
      data-testid="preview-media-audio"
      data-playing={playing ? 'true' : 'false'}
    >
      <audio
        ref={audioRef}
        src={load.status === 'ready' ? load.url : undefined}
        preload="metadata"
        className={styles.hiddenMedia}
        data-testid="preview-media-audio-element"
        onPlay={() => setPlaying(true)}
        onPause={() => setPlaying(false)}
        onEnded={() => setPlaying(false)}
        onError={() => setBroken(true)}
      />
      <span className={styles.mediaIcon}>
        <Icon name="sound" size={17} />
      </span>
      <span className={styles.mediaBody}>
        <b>{t('sound')}</b>
        <span className={styles.mediaName}>{name}</span>
        <span className={styles.playerState}>
          {load.status === 'loading'
            ? t('previewMediaLoading')
            : playing
              ? t('previewMediaPlaying')
              : t('previewMediaStopped')}
        </span>
      </span>
      <PlayButton playing={playing} disabled={load.status !== 'ready'} onClick={toggle} />
    </div>
  );
}

function LocalVideo({
  backend,
  docId,
  category,
  name,
}: {
  readonly backend: UiBackend;
  readonly docId: string;
  readonly category: MediaCategory;
  readonly name: string;
}) {
  const { t } = useT();
  const load = useLocalMediaUrl(backend, docId, category, name);
  const videoRef = useRef<HTMLVideoElement>(null);
  const [playing, setPlaying] = useState(false);
  const [broken, setBroken] = useState(false);

  useEffect(
    () => () => {
      videoRef.current?.pause();
    },
    [],
  );

  if (load.status === 'missing' || broken) {
    return <MissingMediaCard icon="video" name={name} title={t('previewMediaFailed')} />;
  }

  const toggle = (): void => {
    const video = videoRef.current;
    if (video === null) {
      return;
    }
    if (playing) {
      video.pause();
    } else {
      void video.play().catch(() => setBroken(true));
    }
  };

  return (
    <div
      className={styles.videoShell}
      data-testid="preview-media-video"
      data-playing={playing ? 'true' : 'false'}
    >
      <video
        ref={videoRef}
        src={load.status === 'ready' ? load.url : undefined}
        preload="metadata"
        playsInline
        className={styles.videoFrame}
        data-testid="preview-media-video-element"
        onClick={toggle}
        onPlay={() => setPlaying(true)}
        onPause={() => setPlaying(false)}
        onEnded={() => setPlaying(false)}
        onError={() => setBroken(true)}
      />
      <MediaTag category={category} name={name} />
      <span className={styles.videoOverlay}>
        <PlayButton playing={playing} disabled={load.status !== 'ready'} onClick={toggle} />
        <span className={styles.videoState}>
          {playing ? t('previewMediaPlaying') : t('previewMediaStopped')}
        </span>
      </span>
    </div>
  );
}

/**
 * One question/answer media item. Local files go through `media.get`, links
 * stay inert cards, and HTML is a placeholder because the preview does not
 * execute package HTML.
 */
export function ContentMedia({
  item,
  backend,
  docId,
  variant = 'stage',
}: {
  readonly item: ContentItem;
  readonly backend: UiBackend;
  readonly docId: string;
  readonly variant?: 'stage' | 'answer';
}) {
  const source = mediaSource(item);
  if (source === null) {
    return <UnknownMediaCard item={item} />;
  }

  if (source.kind === 'unavailable') {
    return <MissingMediaCard icon={KIND_ICON[source.mediaKind]} name={item.value} />;
  }

  if (source.mediaKind === 'html') {
    return <HtmlCard source={source} name={item.value} />;
  }

  if (source.kind === 'external') {
    if (source.mediaKind === 'image') {
      return <ExternalImage source={source} />;
    }
    return <ExternalMediaCard source={source} />;
  }

  if (source.mediaKind === 'image') {
    return (
      <LocalImage
        backend={backend}
        docId={docId}
        category={source.category}
        name={source.name}
        variant={variant}
      />
    );
  }

  if (source.mediaKind === 'video') {
    return (
      <LocalVideo backend={backend} docId={docId} category={source.category} name={source.name} />
    );
  }

  return (
    <LocalAudio backend={backend} docId={docId} category={source.category} name={source.name} />
  );
}

function BackgroundAudioTrack({
  item,
  backend,
  docId,
}: {
  readonly item: ContentItem;
  readonly backend: UiBackend;
  readonly docId: string;
}) {
  const { t } = useT();
  const source = mediaSource(item);
  const local = source?.kind === 'local' ? source : null;
  const load = useLocalMediaUrl(backend, docId, local?.category ?? 'Audio', local?.name ?? '');
  const audioRef = useRef<HTMLAudioElement>(null);
  const [playing, setPlaying] = useState(false);
  const [blocked, setBlocked] = useState(false);
  const [broken, setBroken] = useState(false);

  useEffect(() => {
    if (load.status !== 'ready') {
      return;
    }
    const audio = audioRef.current;
    if (audio === null) {
      return;
    }
    // The game starts background media with the content. Browsers may still
    // block sound before a gesture, so the button below is the fallback.
    void audio.play().then(
      () => setBlocked(false),
      () => setBlocked(true),
    );
    return () => {
      audio.pause();
    };
  }, [load.status]);

  if (source === null) {
    return null;
  }

  if (source.kind === 'external') {
    return <ExternalMediaCard source={source} />;
  }

  const name = source.kind === 'local' ? source.name : item.value;

  if (source.kind === 'unavailable' || load.status === 'missing' || broken) {
    return (
      <div className={styles.backgroundTrack} data-testid="preview-background-audio">
        <Icon name="alertCircle" size={13} />
        <span>{t('previewMediaMissing')}</span>
        <span className={styles.backgroundName}>{name}</span>
      </div>
    );
  }

  const toggle = (): void => {
    const audio = audioRef.current;
    if (audio === null) {
      return;
    }
    if (playing) {
      audio.pause();
    } else {
      setBlocked(false);
      void audio.play().catch(() => setBlocked(true));
    }
  };

  return (
    <div
      className={styles.backgroundTrack}
      data-testid="preview-background-audio"
      data-playing={playing ? 'true' : 'false'}
    >
      <audio
        ref={audioRef}
        src={load.status === 'ready' ? load.url : undefined}
        preload="metadata"
        className={styles.hiddenMedia}
        data-testid="preview-background-audio-element"
        onPlay={() => setPlaying(true)}
        onPause={() => setPlaying(false)}
        onEnded={() => setPlaying(false)}
        onError={() => setBroken(true)}
      />
      <Icon name="sound" size={13} />
      <span>{t('previewBackgroundLabel')}</span>
      <span className={styles.backgroundName}>{name}</span>
      <span className={styles.backgroundState}>
        {playing
          ? t('previewBackgroundPlaying')
          : blocked
            ? t('previewBackgroundBlocked')
            : t('previewMediaStopped')}
      </span>
      {playing ? null : (
        <button
          type="button"
          className={styles.backgroundButton}
          data-testid="preview-background-play"
          disabled={load.status !== 'ready'}
          onClick={toggle}
        >
          {t('previewBackgroundStart')}
        </button>
      )}
    </div>
  );
}

function BackgroundOther({ item }: { readonly item: ContentItem }) {
  const { t } = useT();
  const kind = mediaKind(item);
  const label =
    kind === 'image'
      ? t('image')
      : kind === 'video'
        ? t('video')
        : kind === 'html'
          ? t('html')
          : t('sound');
  return (
    <div className={styles.backgroundTrack} data-testid="preview-background-item">
      <Icon name={kind === null ? 'paperclip' : KIND_ICON[kind]} size={13} />
      <span>{t('previewBackgroundLabel')}</span>
      <span className={styles.backgroundName}>
        {label} · {item.value}
      </span>
    </div>
  );
}

export function BackgroundMedia({
  items,
  backend,
  docId,
}: {
  readonly items: readonly ContentItem[];
  readonly backend: UiBackend;
  readonly docId: string;
}) {
  if (items.length === 0) {
    return null;
  }
  return (
    <div className={styles.backgroundBar} data-testid="preview-background-media">
      {items.map((item, index) =>
        isBackgroundAudio(item) ? (
          <BackgroundAudioTrack
            key={`${item.type}-${String(index)}-${item.value}`}
            item={item}
            backend={backend}
            docId={docId}
          />
        ) : (
          <BackgroundOther key={`${item.type}-${String(index)}-${item.value}`} item={item} />
        ),
      )}
    </div>
  );
}
