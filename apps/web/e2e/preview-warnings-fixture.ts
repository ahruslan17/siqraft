import {
  createEmptyPackage,
  createIdGenerator,
  emptyInfo,
  writePackage,
  type ContentItem,
  type Package,
  type Question,
  type Round,
  type Theme,
} from '@siqraft/core';

/**
 * PV07 e2e fixture: one question that trips every scene check (unknown type,
 * no right answer, HTML content, missing file, text that needs the minimum
 * font size), a long text that also breaks the validator's value limit, and a
 * final round with themes the game drops.
 */

export const BROKEN_QUESTION = Array.from(
  { length: 100 },
  (_, index) => `Строка ${String(index + 1)}: этот текст слишком длинный для экрана вопроса.`,
).join(' ');

export const PLAYABLE_FINAL_THEME = 'Финал играется';

function text(value: string): ContentItem {
  return {
    type: 'text',
    value,
    isRef: false,
    placement: 'screen',
    durationMs: 0,
    waitForFinish: false,
  };
}

function ref(type: 'image' | 'html', value: string): ContentItem {
  return {
    type,
    value,
    isRef: true,
    placement: 'screen',
    durationMs: 0,
    waitForFinish: true,
  };
}

function contentParam(name: string, items: readonly ContentItem[]) {
  return { name, isRef: false, kind: 'content' as const, items };
}

function question(id: string, price: number, overrides: Partial<Question> = {}): Question {
  return {
    id,
    price,
    type: '',
    info: emptyInfo(),
    script: null,
    params: [],
    right: ['Правильный ответ'],
    wrong: [],
    ...overrides,
  };
}

function theme(id: string, name: string, questions: readonly Question[]): Theme {
  return { id, name, info: emptyInfo(), questions };
}

function round(id: string, name: string, themes: readonly Theme[], type = 'standart'): Round {
  return { id, name, type, info: emptyInfo(), themes };
}

function htmlBytes(): Uint8Array {
  return new TextEncoder().encode(
    '<!doctype html><html><body><h1>Предупреждение PV07</h1></body></html>',
  );
}

/** The package used by the PV07 review shots and behaviour checks. */
export function warningsPackageBytes(): Uint8Array {
  const base = createEmptyPackage(createIdGenerator(), 'Предупреждения PV07', {
    credit: false,
    language: 'ru',
  });
  const html = htmlBytes();

  const pkg: Package = {
    ...base,
    name: 'Предупреждения PV07',
    rounds: [
      round('r1', 'Раунд с проблемами', [
        theme('t1', 'Проблемная тема', [
          question('q1', 100, {
            type: 'mystery',
            right: [],
            params: [
              contentParam('question', [
                text(BROKEN_QUESTION),
                ref('image', 'missing.png'),
                ref('html', 'warnings.html'),
              ]),
            ],
          }),
          question('q2', 200, {
            params: [contentParam('question', [text('Обычный вопрос без проблем.')])],
            right: ['Ответ'],
          }),
          // Text only, so the stage uses `FitText` and reports overflow.
          question('q3', 300, {
            params: [contentParam('question', [text(BROKEN_QUESTION)])],
            right: ['Ответ'],
          }),
        ]),
      ]),
      round(
        'r2',
        'Финал',
        [
          theme('tf1', '', [question('f1', 0)]),
          theme('tf2', 'Пустая тема', []),
          theme('tf3', PLAYABLE_FINAL_THEME, [question('f2', 0)]),
        ],
        'final',
      ),
    ],
    media: {
      ...base.media,
      Html: [{ name: 'warnings.html', size: html.length, data: () => html }],
    },
  };

  return writePackage(pkg);
}
