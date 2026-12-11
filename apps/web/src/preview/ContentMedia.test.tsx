// @vitest-environment jsdom
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import type { ReactElement } from 'react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';

import type { ContentItem } from '@siqraft/core';

import type { UiBackend } from '../backend/types.js';
import { I18nProvider } from '../i18n/index.js';
import { BackgroundMedia, ContentMedia } from './ContentMedia.js';

function item(overrides: Partial<ContentItem> = {}): ContentItem {
  return {
    type: 'image',
    value: 'map.png',
    isRef: true,
    placement: 'screen',
    durationMs: 0,
    waitForFinish: true,
    ...overrides,
  };
}

function backendWith(bytes: string): UiBackend {
  return {
    'media.get': vi.fn().mockResolvedValue({ base64: bytes, mime: 'image/png' }),
  } as unknown as UiBackend;
}

function renderMedia(element: ReactElement): ReturnType<typeof render> {
  window.localStorage.setItem('siqraft.lang', 'ru');
  return render(<I18nProvider>{element}</I18nProvider>);
}

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe('ContentMedia', () => {
  it('loads a package image through media.get and revokes it on unmount', async () => {
    const create = vi.fn(() => 'blob:preview-image');
    const revoke = vi.fn();
    Object.defineProperty(URL, 'createObjectURL', { configurable: true, value: create });
    Object.defineProperty(URL, 'revokeObjectURL', { configurable: true, value: revoke });

    const backend = backendWith('AA==');
    const view = renderMedia(<ContentMedia item={item()} backend={backend} docId="doc-1" />);

    await waitFor(() =>
      expect(screen.getByTestId('preview-media-image-element').tagName).toBe('IMG'),
    );
    const image = screen.getByTestId('preview-media-image-element');
    expect(image.getAttribute('src')).toBe('blob:preview-image');
    expect(backend['media.get']).toHaveBeenCalledWith({
      docId: 'doc-1',
      category: 'Images',
      name: 'map.png',
    });

    view.unmount();
    expect(revoke).toHaveBeenCalledWith('blob:preview-image');
  });

  it('renders a missing-file card instead of crashing', async () => {
    const backend = {
      'media.get': vi.fn().mockRejectedValue(new Error('media.notFound')),
    } as unknown as UiBackend;

    renderMedia(<ContentMedia item={item()} backend={backend} docId="doc-1" />);

    const missing = await screen.findByTestId('preview-media-image');
    await waitFor(() => expect(missing.textContent ?? '').toContain('Файл отсутствует'));
    expect(missing.textContent ?? '').toContain('map.png');
  });

  it('starts audio by button and shows the playing state', async () => {
    Object.defineProperty(URL, 'createObjectURL', {
      configurable: true,
      value: () => 'blob:preview-audio',
    });
    Object.defineProperty(URL, 'revokeObjectURL', { configurable: true, value: () => undefined });

    vi.spyOn(HTMLMediaElement.prototype, 'play').mockImplementation(function (
      this: HTMLMediaElement,
    ) {
      this.dispatchEvent(new Event('play'));
      return Promise.resolve();
    });
    vi.spyOn(HTMLMediaElement.prototype, 'pause').mockImplementation(function (
      this: HTMLMediaElement,
    ) {
      this.dispatchEvent(new Event('pause'));
    });

    const backend = backendWith('AA==');
    renderMedia(
      <ContentMedia
        item={item({ type: 'audio', value: 'theme.mp3' })}
        backend={backend}
        docId="doc-1"
      />,
    );

    const player = await screen.findByTestId('preview-media-audio');
    await waitFor(() => expect(player.getAttribute('data-playing')).toBe('false'));

    const play = screen.getByTestId('preview-media-play');
    await userEvent.click(play);
    await waitFor(() => expect(player.getAttribute('data-playing')).toBe('true'));
    expect(play.textContent ?? '').toContain('Пауза');

    await userEvent.click(play);
    await waitFor(() => expect(player.getAttribute('data-playing')).toBe('false'));
  });

  it('does not autoplay background sound and starts it by button', async () => {
    Object.defineProperty(URL, 'createObjectURL', {
      configurable: true,
      value: () => 'blob:preview-background',
    });
    Object.defineProperty(URL, 'revokeObjectURL', { configurable: true, value: () => undefined });

    const play = vi.spyOn(HTMLMediaElement.prototype, 'play').mockImplementation(function (
      this: HTMLMediaElement,
    ) {
      this.dispatchEvent(new Event('play'));
      return Promise.resolve();
    });
    vi.spyOn(HTMLMediaElement.prototype, 'pause').mockImplementation(function (
      this: HTMLMediaElement,
    ) {
      this.dispatchEvent(new Event('pause'));
    });

    const backend = backendWith('AA==');
    renderMedia(
      <BackgroundMedia
        items={[
          item({
            type: 'audio',
            value: 'theme.mp3',
            placement: 'background',
          }),
        ]}
        backend={backend}
        docId="doc-1"
      />,
    );

    const background = await screen.findByTestId('preview-background-audio');
    expect(background.textContent ?? '').toContain('Фон');
    await waitFor(() =>
      expect(screen.getByTestId('preview-background-play').hasAttribute('disabled')).toBe(false),
    );
    expect(play).not.toHaveBeenCalled();
    expect(background.getAttribute('data-playing')).toBe('false');

    await userEvent.click(screen.getByTestId('preview-background-play'));
    await waitFor(() => expect(background.getAttribute('data-playing')).toBe('true'));
    expect(play).toHaveBeenCalledTimes(1);
  });

  it('renders HTML as a placeholder card without loading it', () => {
    const backend = backendWith('AA==');
    renderMedia(
      <ContentMedia
        item={item({ type: 'html', value: 'page.html' })}
        backend={backend}
        docId="doc-1"
      />,
    );

    const card = screen.getByTestId('preview-media-html');
    expect(card.textContent ?? '').toContain('HTML');
    expect(card.textContent ?? '').toContain('page.html');
    expect(backend['media.get']).not.toHaveBeenCalled();
  });

  it('links external media instead of embedding it', () => {
    const backend = backendWith('AA==');
    renderMedia(
      <ContentMedia
        item={item({
          type: 'video',
          value: 'https://example.com/clip.webm',
          isRef: false,
        })}
        backend={backend}
        docId="doc-1"
      />,
    );

    const link = screen.getByTestId('preview-media-external');
    expect(link.getAttribute('href')).toBe('https://example.com/clip.webm');
    expect(link.getAttribute('rel')).toBe('noreferrer noopener');
    expect(backend['media.get']).not.toHaveBeenCalled();
  });
});
