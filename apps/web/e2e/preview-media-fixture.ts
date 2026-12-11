import {
  coreRegistry,
  createEmptyPackage,
  createIdGenerator,
  Doc,
  writePackage,
  type CreatedRef,
  type MediaCategory,
  type Package,
} from '@siqraft/core';

import { demoImageBytes } from './demo-package.js';

/**
 * PV06 e2e fixture: a package with every media state the preview renders —
 * image only, text plus image, sound, video, a dangling file, HTML, answer
 * media, an external link and background sound.
 */

export const IMAGE_ALT_QUESTION = 'Что за город на гравюре?';
export const TEXT_IMAGE_QUESTION = 'Какой город вырос вокруг крепости в устье Невы?';
export const AUDIO_QUESTION = 'Какой гимн звучит в этом вопросе?';
export const VIDEO_QUESTION = 'Какой город показан в коротком ролике?';
export const MISSING_QUESTION = 'Что за город на пропавшей карте?';
export const HTML_QUESTION = 'Какой город открывается в HTML-вставке?';
export const ANSWER_IMAGE_QUESTION = 'Назовите город, к которому ведёт карта.';
export const BACKGROUND_QUESTION = 'Какой город сопровождает этот гимн?';
export const EXTERNAL_QUESTION = 'Какой город скрыт за внешней ссылкой?';
export const ANSWER_VIDEO_QUESTION = 'Какой город показан в ответе?';

export const ANSWER_RIGHT = 'Санкт-Петербург';

const IMAGE_FILE = 'petersburg-gravure.png';
const ANSWER_IMAGE_FILE = 'answer-map.png';
const MISSING_FILE = 'missing-map.png';
const AUDIO_FILE = 'anthem.wav';
const VIDEO_FILE = 'city-clip.webm';
const HTML_FILE = 'quiz.html';
const EXTERNAL_AUDIO = 'https://example.com/anthem.mp3';

/** A short 8 kHz mono WAV. Browsers decode it, so playback state is real. */
function wavBytes(): Uint8Array {
  const sampleRate = 8000;
  const seconds = 0.8;
  const samples = Math.round(sampleRate * seconds);
  const bytes = new Uint8Array(44 + samples * 2);
  const view = new DataView(bytes.buffer);
  const ascii = (offset: number, text: string): void => {
    for (let index = 0; index < text.length; index += 1) {
      view.setUint8(offset + index, text.charCodeAt(index));
    }
  };
  ascii(0, 'RIFF');
  view.setUint32(4, 36 + samples * 2, true);
  ascii(8, 'WAVE');
  ascii(12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  ascii(36, 'data');
  view.setUint32(40, samples * 2, true);
  for (let index = 0; index < samples; index += 1) {
    const value = Math.sin((2 * Math.PI * 440 * index) / sampleRate);
    view.setInt16(44 + index * 2, Math.round(value * 6000), true);
  }
  return bytes;
}

/** One second of VP8 video from `ffmpeg -f lavfi -i color=...:d=1`. */
const VIDEO_BASE64 =
  'GkXfo59ChoEBQveBAULygQRC84EIQoKEd2VibUKHgQJChYECGFOAZwEAAAAAAAN4EU2bdLpNu4tTq4QVSalmU6yBoU27i1OrhBZUrmtTrIHWTbuMU6uEElTDZ1OsggEkTbuMU6uEHFO7a1OsggNi7AEAAAAAAABZAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAVSalmsCrXsYMPQkBNgIxMYXZmNjIuMy4xMDBXQYxMYXZmNjIuMy4xMDBEiYhAj0AAAAAAABZUrmvJrgEAAAAAAABA14EBc8WIOlIYjeU+2OmcgQAitZyDdW5kiIEAhoVWX1ZQOIOBASPjg4QF9eEA4JGwggFAuoG0moECVbCEVbmBARJUw2f7c3OfY8CAZ8iZRaOHRU5DT0RFUkSHjExhdmY2Mi4zLjEwMHNz1mPAi2PFiDpSGI3lPtjpZ8ihRaOHRU5DT0RFUkSHlExhdmM2Mi4xMS4xMDAgbGlidnB4Z8ihRaOIRFVSQVRJT05Eh5MwMDowMDowMS4wMDAwMDAwMDAAH0O2dUG454EAo0CcgQAAgFAPAJ0BKkABtAAARwiFhYiFhIgCAgJ1qgIGZmVpfa9ubJzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7JzeAP7+77pf+cS/kj9Au7P/uOwN13iAo52BAGQAsQIAARAQABgAGFgv9AAIgAQzX61yT5WAAKOdgQDIALECAAEQEAAYABhYL/QACIAEM1+tck+VgACjnYEBLACxAgABEBAAGAAYWC/0AAiABDNfrXJPlYAAo52BAZAAsQIAARAQABgAGFgv9AAIgAQzX61yT5WAAKOdgQH0ALECAAEQEAAYABhYL/QACIAEM1+tck+VgACjnYECWACxAgABEBAAGAAYWC/0AAiABDNfrXJPlYAAo5yBArwAkQIAARAQFGAAYWC/0AAiABDNfrXJPlYAo52BAyAAsQIAARAQABgAGFgv9AAIgAQzX61yT5WAAKOdgQOEALECAAEQEAAYABhYL/QACIAEM1+tck+VgAAcU7trkbuPs4EAt4r3gQHxggGk8IED';

function videoBytes(): Uint8Array {
  return Uint8Array.from(Buffer.from(VIDEO_BASE64, 'base64'));
}

function htmlBytes(): Uint8Array {
  return new TextEncoder().encode(
    '<!doctype html><html><body><h1>Санкт-Петербург</h1></body></html>',
  );
}

function mediaEntry(
  name: string,
  bytes: Uint8Array,
): {
  name: string;
  size: number;
  data: () => Uint8Array;
} {
  return { name, size: bytes.length, data: () => bytes };
}

function withMedia(pkg: Package): Package {
  const image = demoImageBytes();
  return {
    ...pkg,
    media: {
      Images: [
        mediaEntry(IMAGE_FILE, image),
        mediaEntry(ANSWER_IMAGE_FILE, image),
        mediaEntry(MISSING_FILE, image),
      ],
      Audio: [mediaEntry(AUDIO_FILE, wavBytes())],
      Video: [mediaEntry(VIDEO_FILE, videoBytes())],
      Html: [mediaEntry(HTML_FILE, htmlBytes())],
    },
  };
}

function createdId(created: CreatedRef | undefined): string {
  if (created === undefined || !('id' in created)) {
    throw new Error('The fixture operation did not return a created node');
  }
  return created.id;
}

function withoutMedia(pkg: Package, category: MediaCategory, name: string): Package {
  return {
    ...pkg,
    media: {
      ...pkg.media,
      [category]: pkg.media[category].filter((entry) => entry.name !== name),
    },
  };
}

/** The package used by the PV06 review shots and behaviour checks. */
export function mediaPreviewPackageBytes(): Uint8Array {
  const nextId = createIdGenerator();
  const base = createEmptyPackage(nextId, 'Медиа PV06', { credit: false, language: 'ru' });
  const doc = new Doc(withMedia(base), coreRegistry, { newId: nextId });
  const meta = { author: 'user' as const };

  const round = createdId(
    doc.apply({ op: 'round.add', params: { name: 'Медиа-раунд' } }, meta).created,
  );
  const theme = createdId(
    doc.apply({ op: 'theme.add', params: { round: { id: round }, name: 'Архитектура' } }, meta)
      .created,
  );

  const add = (price: number, text: string): string =>
    createdId(
      doc.apply(
        {
          op: 'question.add',
          params: { theme: { id: theme }, price, text, answers: [ANSWER_RIGHT] },
        },
        meta,
      ).created,
    );

  const setContent = (question: string, items: readonly Record<string, unknown>[]): void => {
    doc.apply({ op: 'question.setContent', params: { question: { id: question }, items } }, meta);
  };

  const setAnswerContent = (question: string, items: readonly Record<string, unknown>[]): void => {
    doc.apply(
      { op: 'question.setAnswerContent', params: { question: { id: question }, items } },
      meta,
    );
  };

  const imageOnly = add(100, '');
  setContent(imageOnly, [{ type: 'image', value: IMAGE_FILE }]);

  const textImage = add(200, TEXT_IMAGE_QUESTION);
  setContent(textImage, [
    { type: 'text', value: TEXT_IMAGE_QUESTION, waitForFinish: false },
    { type: 'image', value: IMAGE_FILE },
  ]);

  const audio = add(300, AUDIO_QUESTION);
  setContent(audio, [
    { type: 'text', value: AUDIO_QUESTION, waitForFinish: false },
    { type: 'audio', value: AUDIO_FILE, placement: 'screen' },
  ]);

  const video = add(400, VIDEO_QUESTION);
  setContent(video, [
    { type: 'text', value: VIDEO_QUESTION, waitForFinish: false },
    { type: 'video', value: VIDEO_FILE },
  ]);

  const missing = add(500, MISSING_QUESTION);
  setContent(missing, [
    { type: 'text', value: MISSING_QUESTION, waitForFinish: false },
    { type: 'image', value: MISSING_FILE },
  ]);

  const html = add(100, HTML_QUESTION);
  setContent(html, [
    { type: 'text', value: HTML_QUESTION, waitForFinish: false },
    { type: 'html', value: HTML_FILE },
  ]);

  const answerImage = add(200, ANSWER_IMAGE_QUESTION);
  setContent(answerImage, [{ type: 'text', value: ANSWER_IMAGE_QUESTION }]);
  setAnswerContent(answerImage, [{ type: 'image', value: ANSWER_IMAGE_FILE }]);

  const external = add(300, EXTERNAL_QUESTION);
  setContent(external, [
    { type: 'text', value: EXTERNAL_QUESTION, waitForFinish: false },
    { type: 'audio', value: EXTERNAL_AUDIO, external: true, placement: 'screen' },
  ]);

  const background = add(400, BACKGROUND_QUESTION);
  setContent(background, [
    { type: 'text', value: BACKGROUND_QUESTION, waitForFinish: false },
    { type: 'audio', value: AUDIO_FILE, placement: 'background' },
  ]);

  const answerVideo = add(500, ANSWER_VIDEO_QUESTION);
  setContent(answerVideo, [{ type: 'text', value: ANSWER_VIDEO_QUESTION }]);
  setAnswerContent(answerVideo, [{ type: 'video', value: VIDEO_FILE }]);

  // `question.setContent` refuses a missing file, so the reference is created
  // while the entry exists and the bytes are removed from the written package.
  return writePackage(withoutMedia(doc.pkg, 'Images', MISSING_FILE));
}
