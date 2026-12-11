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
 * PV04 e2e fixtures. They are separate from `demo-package.ts` so the preview
 * review shots can carry a real logo, authors and the credit block without
 * changing the packages other suites assert on.
 */

const LOGO_NAME = 'logo.png';

function createdId(created: CreatedRef | undefined): string {
  if (created === undefined || !('id' in created)) {
    throw new Error('The fixture operation did not return a created node');
  }
  return created.id;
}

function withImages(pkg: Package, names: readonly string[]): Package {
  const bytes = demoImageBytes();
  return {
    ...pkg,
    media: {
      ...pkg.media,
      Images: names.map((name) => ({
        name,
        size: bytes.length,
        data: () => bytes,
      })),
    },
  };
}

interface Builder {
  readonly doc: Doc;
  readonly meta: { readonly author: 'user' };
}

function builder(name: string, logo: boolean): Builder {
  const nextId = createIdGenerator();
  const base = createEmptyPackage(nextId, name, { credit: true, language: 'ru' });
  const doc = new Doc(withImages(base, [LOGO_NAME]), coreRegistry, { newId: nextId });
  const meta = { author: 'user' as const };
  if (logo) {
    doc.apply({ op: 'package.setMeta', params: { logo: LOGO_NAME } }, meta);
  }
  return { doc, meta };
}

function addRound(builderState: Builder, name: string, type?: 'standart' | 'final'): string {
  const { doc, meta } = builderState;
  return createdId(
    doc.apply({ op: 'round.add', params: type === undefined ? { name } : { name, type } }, meta)
      .created,
  );
}

function addTheme(builderState: Builder, roundId: string, name: string): string {
  const { doc, meta } = builderState;
  return createdId(
    doc.apply({ op: 'theme.add', params: { round: { id: roundId }, name } }, meta).created,
  );
}

function addQuestion(builderState: Builder, themeId: string, price: number, text: string): string {
  const { doc, meta } = builderState;
  return createdId(
    doc.apply(
      {
        op: 'question.add',
        params: { theme: { id: themeId }, price, text, answers: [text] },
      },
      meta,
    ).created,
  );
}

function fillTheme(
  builderState: Builder,
  roundId: string,
  name: string,
  prices: readonly number[],
): void {
  const themeId = addTheme(builderState, roundId, name);
  for (const price of prices) {
    addQuestion(builderState, themeId, price, `${name}: вопрос за ${String(price)}`);
  }
}

const ROUND_ONE_THEMES = ['История', 'География', 'Архитектура', 'Литература', 'Наука', 'Спорт'];
const ROUND_TWO_THEMES = ['Кино', 'Музыка', 'Живопись', 'Театр', 'Фотография', 'Дизайн'];
const FINAL_THEMES = [
  'Финал: история',
  'Финал: география',
  'Финал: наука',
  'Финал: культура',
  'Финал: спорт',
  'Финал: искусство',
];
const PRICES = [100, 200, 300, 400, 500];

/** The package used by the PV04 review shots: logo, authors, credit, 3 rounds. */
export function previewPackageBytes(): Uint8Array {
  const state = builder('Города России', true);
  state.doc.apply({ op: 'package.setInfo', params: { authors: ['Иван Петров'] } }, state.meta);

  const roundOne = addRound(state, 'Разминка');
  for (const name of ROUND_ONE_THEMES) {
    fillTheme(state, roundOne, name, PRICES);
  }

  const roundTwo = addRound(state, 'Знатоки');
  for (const name of ROUND_TWO_THEMES) {
    fillTheme(state, roundTwo, name, PRICES);
  }

  // Five questions per final theme keep the package counts close to the mockup;
  // the preview still walks only the first question of every theme.
  const finalRound = addRound(state, 'Выбор темы', 'final');
  for (const name of FINAL_THEMES) {
    fillTheme(state, finalRound, name, [0, 0, 0, 0, 0]);
  }

  return writePackage(state.doc.pkg);
}

/** A single-theme board with one `price === -1` hole between two questions. */
export function holeyBoardPackageBytes(): Uint8Array {
  const state = builder('С дыркой', false);
  const round = addRound(state, 'Раунд с дыркой');
  const theme = addTheme(state, round, 'Тема с дыркой');
  addQuestion(state, theme, 100, 'Первый вопрос');
  const hole = addQuestion(state, theme, 200, 'Пустая клетка');
  state.doc.apply(
    { op: 'question.setPrice', params: { question: { id: hole }, price: -1 } },
    state.meta,
  );
  addQuestion(state, theme, 300, 'Третий вопрос');
  return writePackage(state.doc.pkg);
}

/**
 * A board with the requested theme and price counts, including one long theme
 * name so the scale checks cover ellipsis as well as grid fit.
 */
export function boardPackageBytes(themes: number, prices: number): Uint8Array {
  const state = builder(`Сетка ${String(themes)}×${String(prices)}`, false);
  const round = addRound(state, `Сетка ${String(themes)}×${String(prices)}`);
  for (let themeIndex = 0; themeIndex < themes; themeIndex += 1) {
    const name =
      themeIndex === 0
        ? 'Очень длинное название темы для проверки переноса и обрезки'
        : `Тема ${String(themeIndex + 1)}`;
    fillTheme(
      state,
      round,
      name,
      Array.from({ length: prices }, (_, index) => (index + 1) * 100),
    );
  }
  return writePackage(state.doc.pkg);
}
