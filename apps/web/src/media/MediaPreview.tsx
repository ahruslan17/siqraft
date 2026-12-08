import { useEffect, useState } from 'react';
import type { MediaCategory } from '@siqraft/core';

import { base64ToBytes } from '../backend/base64.js';
import type { UiBackend } from '../backend/types.js';
import { Icon } from '../components/Icon.js';
import { useT } from '../i18n/index.js';
import { KIND_BY_CATEGORY } from './media-utils.js';
import styles from './MediaPreview.module.css';

export interface MediaPreviewProps {
  readonly backend: UiBackend;
  readonly docId: string;
  readonly category: MediaCategory | undefined;
  readonly name: string;
  /** `full` renders controls; `thumb` keeps sound/video as an icon inside the grid. */
  readonly variant?: 'full' | 'thumb';
  readonly missingLabel?: string | undefined;
  readonly testId?: string | undefined;
}

/**
 * Loads media bytes through `media.get` and renders them from an object URL.
 * The URL is revoked on unmount or when the file name changes.
 */
export function MediaPreview({
  backend,
  docId,
  category,
  name,
  variant = 'full',
  missingLabel,
  testId,
}: MediaPreviewProps) {
  const { t } = useT();
  const [url, setUrl] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  const [broken, setBroken] = useState(false);

  useEffect(() => {
    let cancelled = false;
    let objectUrl: string | null = null;
    setUrl(null);
    setFailed(false);
    setBroken(false);

    if (category === undefined || name === '') {
      setFailed(true);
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
          return;
        }
        const bytes = base64ToBytes(result.base64);
        const buffer = new ArrayBuffer(bytes.byteLength);
        new Uint8Array(buffer).set(bytes);
        objectUrl = URL.createObjectURL(new Blob([buffer], { type: result.mime }));
        setUrl(objectUrl);
      },
      () => {
        if (!cancelled) {
          setFailed(true);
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

  const kind = category === undefined ? undefined : KIND_BY_CATEGORY[category];

  if (failed || broken) {
    return (
      <span
        className={failed ? styles.missing : styles.broken}
        data-testid={testId}
        role="img"
        aria-label={failed ? missingLabel : t('mediaPreviewFailed')}
      >
        <Icon name={kind === 'audio' ? 'sound' : kind === 'video' ? 'video' : 'image'} size={22} />
        <span>{failed ? missingLabel : t('mediaPreviewFailed')}</span>
      </span>
    );
  }

  if (url === null) {
    return (
      <span className={styles.loading} data-testid={testId}>
        <Icon name={kind === 'audio' ? 'sound' : kind === 'video' ? 'video' : 'image'} size={20} />
      </span>
    );
  }

  if (kind === 'image') {
    return (
      <img
        className={styles.image}
        src={url}
        alt=""
        data-testid={testId}
        onError={() => setBroken(true)}
      />
    );
  }

  if (kind === 'audio') {
    if (variant === 'thumb') {
      return (
        <span className={styles.sound} data-testid={testId}>
          <Icon name="sound" size={26} />
        </span>
      );
    }
    return (
      <audio
        className={styles.audio}
        src={url}
        controls
        preload="metadata"
        data-testid={testId}
        onError={() => setBroken(true)}
      />
    );
  }

  if (kind === 'video') {
    if (variant === 'thumb') {
      return (
        <span className={styles.sound} data-testid={testId}>
          <Icon name="video" size={26} />
        </span>
      );
    }
    return (
      <video
        className={styles.video}
        src={url}
        controls
        preload="metadata"
        data-testid={testId}
        onError={() => setBroken(true)}
      />
    );
  }

  return (
    <span className={styles.loading} data-testid={testId}>
      <Icon name="globe" size={22} />
    </span>
  );
}
