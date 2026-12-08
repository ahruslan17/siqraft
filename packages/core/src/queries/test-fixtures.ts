import {
  emptyInfo,
  type ContentItem,
  type MediaEntry,
  type Package,
  type Param,
  type Question,
  type Theme,
} from '../model/index.js';
import { createTestPackage } from '../model/test-fixtures.js';

function must<T>(value: T | undefined, what: string): T {
  if (value === undefined) {
    throw new Error(`Query fixture is missing ${what}`);
  }
  return value;
}

function item(type: string, value: string, isRef = true): ContentItem {
  return {
    type,
    value,
    isRef,
    placement: type === 'audio' ? 'background' : 'screen',
    durationMs: 0,
    waitForFinish: true,
  };
}

function content(name: string, items: ContentItem[]): Param {
  return { name, isRef: false, kind: 'content', items };
}

function media(name: string, size: number): MediaEntry {
  return {
    name,
    size,
    data: () => new Uint8Array(size),
  };
}

/**
 * Model fixture extended with comments, `ё`, long text, all media categories,
 * an unused file, a logo and an empty theme. Tests start from
 * `model/test-fixtures.ts` and add only what the queries need.
 */
export function createQueryTestPackage(): Package {
  const base = createTestPackage();
  const roundOne = must(base.rounds[0], 'round one');
  const themeA = must(roundOne.themes[0], 'theme A');
  const themeB = must(roundOne.themes[1], 'theme B');
  const firstQuestion = must(themeA.questions[0], 'first question');
  const thirdQuestion = must(themeB.questions[0], 'third question');

  const questionWithMedia: Question = {
    ...firstQuestion,
    info: { ...firstQuestion.info, comments: 'Комментарий про ёжика' },
    params: [
      content('question', [
        item('text', 'Ёжик в тумане и ещё', false),
        item('image', 'pic.png'),
        item('image', 'pic.png'),
        item('audio', 's.mp3'),
        item('video', 'v.mp4'),
        item('html', 'h.html'),
      ]),
    ],
  };

  const longQuestion: Question = {
    ...thirdQuestion,
    params: [content('question', [item('text', 'Длинный вопрос '.repeat(10).trim(), false)])],
  };

  const updatedThemeA: Theme = {
    ...themeA,
    questions: [questionWithMedia, ...themeA.questions.slice(1)],
  };
  const updatedThemeB: Theme = {
    ...themeB,
    questions: [longQuestion],
  };
  const emptyTheme: Theme = {
    id: 'n11',
    name: 'Empty Theme',
    info: emptyInfo(),
    questions: [],
  };

  return {
    ...base,
    logo: 'logo.png',
    rounds: [
      { ...roundOne, themes: [updatedThemeA, updatedThemeB, emptyTheme] },
      ...base.rounds.slice(1),
    ],
    media: {
      Images: [media('logo.png', 10), media('pic.png', 20), media('unused.png', 30)],
      Audio: [media('s.mp3', 40), media('unused.mp3', 50)],
      Video: [media('v.mp4', 60)],
      Html: [media('h.html', 70)],
    },
    unknownEntries: [
      {
        name: 'extra.bin',
        method: 0,
        compressed: new Uint8Array([1, 2, 3]),
        crc32: 0,
        size: 3,
      },
    ],
  };
}
