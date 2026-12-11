import {
  coreRegistry,
  createEmptyPackage,
  createIdGenerator,
  Doc,
  writePackage,
  type CreatedRef,
} from '@siqraft/core';

/**
 * X27: a package with one question whose content text is long enough to need
 * several lines, and a second one with a short text, so the auto-growing field
 * can be checked in both states. The answer content carries text with an
 * explicit line break.
 */

export const LONG_QUESTION =
  'В 1348 году чешский король Карл IV основал в Праге университет, который стал первым ' +
  'высшим учебным заведением в Центральной Европе. Студенты съезжались сюда из Германии, ' +
  'Польши, Венгрии и других земель, а лекции читались на латыни. Здание Каролинума на ' +
  'Овощном рынке до сих пор хранит средневековые залы, старинные книги и астрономические ' +
  'инструменты. Вопрос для знатоков: как называется этот университет сегодня, кто такой ' +
  'Ян Гус и почему его имя связано с университетской историей? Его выпускниками были Франц ' +
  'Кафка, Райнер Мария Рильке и Милан Кундера, поэтому университет по праву считают одним ' +
  'из символов чешской культуры и образования.';

export const SHORT_QUESTION = 'Какой мост в Праге украшают тридцать статуй?';

export const LONG_ANSWER_TEXT =
  'Карлов мост был заложен в 1357 году по приказу Карла IV.\n' +
  'Тридцать статуй добавили только в XVII–XVIII веках, поэтому сам мост старше скульптур ' +
  'почти на три столетия. Сегодня это пешеходная зона, которую ежедневно пересекают ' +
  'тысячи туристов и пражан.';

export const ROUND_TRIP_TEXT =
  'Первая строка вопроса.\nВторая строка с переносом.\nТретья строка для проверки.';

function createdId(created: CreatedRef | undefined): string {
  if (created === undefined || !('id' in created)) {
    throw new Error('The fixture operation did not return a created node');
  }
  return created.id;
}

/** `.siq` bytes with a long question, a short question and multiline answer text. */
export function contentTextPackageBytes(): Uint8Array {
  const nextId = createIdGenerator();
  const doc = new Doc(createEmptyPackage(nextId, 'Текст вопроса'), coreRegistry, {
    newId: nextId,
  });
  const meta = { author: 'user' as const };
  const round = createdId(
    doc.apply({ op: 'round.add', params: { name: 'Раунд 1' } }, meta).created,
  );
  const theme = createdId(
    doc.apply({ op: 'theme.add', params: { round: { id: round }, name: 'Прага' } }, meta).created,
  );

  const longQuestion = createdId(
    doc.apply(
      {
        op: 'question.add',
        params: {
          theme: { id: theme },
          price: 300,
          text: LONG_QUESTION,
          answers: ['Карлов университет'],
        },
      },
      meta,
    ).created,
  );
  doc.apply(
    {
      op: 'question.setContent',
      params: { question: { id: longQuestion }, items: [{ type: 'text', value: LONG_QUESTION }] },
    },
    meta,
  );
  doc.apply(
    {
      op: 'question.setAnswerContent',
      params: {
        question: { id: longQuestion },
        items: [{ type: 'text', value: LONG_ANSWER_TEXT }],
      },
    },
    meta,
  );

  const shortQuestion = createdId(
    doc.apply(
      {
        op: 'question.add',
        params: {
          theme: { id: theme },
          price: 200,
          text: SHORT_QUESTION,
          answers: ['Карлов мост'],
        },
      },
      meta,
    ).created,
  );
  doc.apply(
    {
      op: 'question.setContent',
      params: { question: { id: shortQuestion }, items: [{ type: 'text', value: SHORT_QUESTION }] },
    },
    meta,
  );

  return writePackage(doc.pkg);
}

/** Package whose first question text carries the multiline oracle test value. */
export function roundTripPackageBytes(): Uint8Array {
  const nextId = createIdGenerator();
  const doc = new Doc(createEmptyPackage(nextId, 'Перенос строки'), coreRegistry, {
    newId: nextId,
  });
  const meta = { author: 'user' as const };
  const round = createdId(
    doc.apply({ op: 'round.add', params: { name: 'Раунд 1' } }, meta).created,
  );
  const theme = createdId(
    doc.apply({ op: 'theme.add', params: { round: { id: round }, name: 'Тема' } }, meta).created,
  );
  const question = createdId(
    doc.apply(
      {
        op: 'question.add',
        params: {
          theme: { id: theme },
          price: 100,
          text: ROUND_TRIP_TEXT,
          answers: ['Ответ'],
        },
      },
      meta,
    ).created,
  );
  doc.apply(
    {
      op: 'question.setContent',
      params: { question: { id: question }, items: [{ type: 'text', value: ROUND_TRIP_TEXT }] },
    },
    meta,
  );
  doc.apply(
    {
      op: 'question.setAnswerContent',
      params: { question: { id: question }, items: [{ type: 'text', value: ROUND_TRIP_TEXT }] },
    },
    meta,
  );
  return writePackage(doc.pkg);
}
