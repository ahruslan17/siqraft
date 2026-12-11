import {
  coreRegistry,
  createEmptyPackage,
  createIdGenerator,
  Doc,
  writePackage,
  type CreatedRef,
  type Package,
} from '@siqraft/core';

import { demoImageBytes } from './demo-package.js';

/**
 * PV05 e2e fixture: questions whose text, placement, auto-fit, answer content
 * and special badge states can be reached from their tree nodes. Media bytes
 * exist only to satisfy `media.setContent`; PV05 renders placeholder cards.
 */

export const SHORT_QUESTION =
  'В 1703 году в устье Невы начали строить крепость. Какой город вырос вокруг неё и почему его называют «окном в Европу»?';

export const LONG_QUESTION = `${'Длинный вопрос про историю городов России, реки, крепости и торговые пути. '.repeat(7)}Какой город вырос на этом месте?`;

export const VERY_LONG_QUESTION = `${'Очень длинный текст вопроса нужен, чтобы проверить минимальный кегль. '.repeat(110)}Конец.`;

export const MULTI_STEP_FIRST = 'Первая часть вопроса: перед вами старинная карта.';
export const MULTI_STEP_SECOND =
  'Вторая часть: назовите город, который вырос вокруг крепости в устье Невы.';

export const ANSWER_RIGHT = 'Санкт-Петербург';
export const ANSWER_EXTRA =
  'Город основан в 1703 году как крепость Санкт-Питер-Бурх и позже стал столицей Российской империи.';

export const REPLIC_QUESTION = 'Какой город называют «окном в Европу»?';
export const REPLIC_LINE =
  'Ведущий напоминает: речь идёт о городе, основанном Петром I в устье Невы.';

export const MEDIA_QUESTION = 'Что за город изображён на старинной карте?';
export const BACKGROUND_QUESTION = 'Какой звук сопровождает этот вопрос?';

const STORY_THEME = 'История';
const GEOGRAPHY_THEME = 'География';
const ARCHITECTURE_THEME = 'Архитектура';

const MAP_IMAGE = 'map.png';
const THEME_AUDIO = 'theme.mp3';

function createdId(created: CreatedRef | undefined): string {
  if (created === undefined || !('id' in created)) {
    throw new Error('The fixture operation did not return a created node');
  }
  return created.id;
}

function addTheme(
  doc: Doc,
  meta: { readonly author: 'user' },
  roundId: string,
  name: string,
): string {
  return createdId(
    doc.apply({ op: 'theme.add', params: { round: { id: roundId }, name } }, meta).created,
  );
}

function addQuestion(
  doc: Doc,
  meta: { readonly author: 'user' },
  themeId: string,
  price: number,
  text: string,
  right: string,
  type?: string,
): string {
  return createdId(
    doc.apply(
      {
        op: 'question.add',
        params: {
          theme: { id: themeId },
          price,
          text,
          answers: [right],
          ...(type === undefined ? {} : { type }),
        },
      },
      meta,
    ).created,
  );
}

function setContent(
  doc: Doc,
  meta: { readonly author: 'user' },
  question: string,
  items: readonly Record<string, unknown>[],
): void {
  doc.apply(
    {
      op: 'question.setContent',
      params: {
        question: { id: question },
        items,
      },
    },
    meta,
  );
}

function setAnswerContent(
  doc: Doc,
  meta: { readonly author: 'user' },
  question: string,
  items: readonly Record<string, unknown>[],
): void {
  doc.apply(
    {
      op: 'question.setAnswerContent',
      params: {
        question: { id: question },
        items,
      },
    },
    meta,
  );
}

function withMedia(pkg: Package): Package {
  const image = demoImageBytes();
  const audio = new Uint8Array([0x49, 0x44, 0x33, 0x04, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00]);
  return {
    ...pkg,
    media: {
      ...pkg.media,
      Images: [{ name: MAP_IMAGE, size: image.length, data: () => image }],
      Audio: [{ name: THEME_AUDIO, size: audio.length, data: () => audio }],
    },
  };
}

/** The package used by the PV05 review shots and behaviour checks. */
export function questionPreviewPackageBytes(): Uint8Array {
  const nextId = createIdGenerator();
  const base = createEmptyPackage(nextId, 'Тексты PV05', { credit: false, language: 'ru' });
  const doc = new Doc(withMedia(base), coreRegistry, { newId: nextId });
  const meta = { author: 'user' as const };

  const round = createdId(
    doc.apply({ op: 'round.add', params: { name: 'Раунд текстов' } }, meta).created,
  );

  const story = addTheme(doc, meta, round, STORY_THEME);
  addQuestion(doc, meta, story, 100, SHORT_QUESTION, 'Санкт-Петербург');
  addQuestion(doc, meta, story, 200, LONG_QUESTION, LONG_QUESTION);
  const multi = addQuestion(doc, meta, story, 300, MULTI_STEP_FIRST, 'Санкт-Петербург');
  setContent(doc, meta, multi, [
    { type: 'text', value: MULTI_STEP_FIRST },
    { type: 'text', value: MULTI_STEP_SECOND },
  ]);
  addQuestion(doc, meta, story, 400, VERY_LONG_QUESTION, VERY_LONG_QUESTION);

  const geography = addTheme(doc, meta, round, GEOGRAPHY_THEME);
  const withAnswerContent = addQuestion(doc, meta, geography, 100, SHORT_QUESTION, ANSWER_RIGHT);
  setContent(doc, meta, withAnswerContent, [{ type: 'text', value: SHORT_QUESTION }]);
  setAnswerContent(doc, meta, withAnswerContent, [{ type: 'text', value: ANSWER_EXTRA }]);
  addQuestion(doc, meta, geography, 200, 'Назовите столицу России.', 'Москва');

  const architecture = addTheme(doc, meta, round, ARCHITECTURE_THEME);
  const special = addQuestion(
    doc,
    meta,
    architecture,
    100,
    'Вопрос со ставкой о первом российском городе-порте.',
    'Санкт-Петербург',
    'stake',
  );
  setContent(doc, meta, special, [
    { type: 'text', value: 'Вопрос со ставкой о первом российском городе-порте.' },
  ]);

  const replic = addQuestion(doc, meta, architecture, 200, REPLIC_QUESTION, 'Санкт-Петербург');
  setContent(doc, meta, replic, [
    { type: 'text', value: REPLIC_QUESTION, waitForFinish: false },
    { type: 'text', value: REPLIC_LINE, placement: 'replic' },
  ]);

  const media = addQuestion(doc, meta, architecture, 300, MEDIA_QUESTION, 'Санкт-Петербург');
  setContent(doc, meta, media, [
    { type: 'text', value: MEDIA_QUESTION, waitForFinish: false },
    { type: 'image', value: MAP_IMAGE },
  ]);

  const background = addQuestion(doc, meta, architecture, 400, BACKGROUND_QUESTION, 'Гимн города');
  setContent(doc, meta, background, [
    { type: 'text', value: BACKGROUND_QUESTION, waitForFinish: false },
    { type: 'audio', value: THEME_AUDIO, placement: 'background' },
  ]);

  // Three more themes keep the special-question shot close to mockup 06,
  // where the theme column has six rows.
  for (const name of ['Литература', 'Наука', 'Спорт']) {
    const theme = addTheme(doc, meta, round, name);
    addQuestion(doc, meta, theme, 100, `Вопрос темы «${name}».`, 'Ответ');
  }

  return writePackage(doc.pkg);
}
