import {
  coreRegistry,
  createEmptyPackage,
  createIdGenerator,
  Doc,
  writePackage,
  type CreatedRef,
  type Package,
} from '@siqraft/core';

/**
 * Demo package for UI screenshots. It mirrors the D00 mockup: three rounds,
 * five-question themes with prices 100–500, a final round and one image
 * question. The package is assembled through the public core ops and written
 * with `writePackage`, so later UI tickets can reuse it without a binary
 * fixture.
 */

const PNG_BASE64 =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=';
const IMAGE_NAME = 'praque.jpg';

function createdId(created: CreatedRef | undefined): string {
  if (created === undefined || !('id' in created)) {
    throw new Error('The demo package operation did not return a created node');
  }
  return created.id;
}

function withImage(pkg: Package, unusedMedia: boolean): Package {
  const bytes = Uint8Array.from(atob(PNG_BASE64), (char) => char.charCodeAt(0));
  const images = [{ name: IMAGE_NAME, size: bytes.length, data: () => bytes }];
  if (unusedMedia) {
    images.push({ name: 'zamek.jpg', size: bytes.length, data: () => bytes });
    images.push({ name: 'missing.jpg', size: bytes.length, data: () => bytes });
  }
  return {
    ...pkg,
    media: {
      ...pkg.media,
      Images: images,
    },
  };
}

export interface DemoPackageOptions {
  /** Adds two errors and two warnings for the D07 validation screenshots. */
  readonly withIssues?: boolean;
}

/** `.siq` bytes of the shared demo package. */
export function demoPackageBytes(options: DemoPackageOptions = {}): Uint8Array {
  const withIssues = options.withIssues === true;
  const nextId = createIdGenerator();
  const doc = new Doc(
    withImage(createEmptyPackage(nextId, 'Прага и окрестности'), withIssues),
    coreRegistry,
    {
      newId: nextId,
    },
  );
  const meta = { author: 'user' as const };

  const round = (name: string, type?: 'standart' | 'final'): string =>
    createdId(
      doc.apply({ op: 'round.add', params: type === undefined ? { name } : { name, type } }, meta)
        .created,
    );
  const theme = (roundId: string, name: string): string =>
    createdId(
      doc.apply({ op: 'theme.add', params: { round: { id: roundId }, name } }, meta).created,
    );
  const question = (
    themeId: string,
    price: number,
    text: string,
    answers: readonly string[],
    image = false,
  ): string => {
    const id = createdId(
      doc.apply(
        {
          op: 'question.add',
          params: { theme: { id: themeId }, price, text, answers: [...answers] },
        },
        meta,
      ).created,
    );
    if (image) {
      doc.apply(
        {
          op: 'question.setContent',
          params: {
            question: { id },
            items: [
              { type: 'text', value: text },
              { type: 'image', value: IMAGE_NAME },
            ],
          },
        },
        meta,
      );
    }
    return id;
  };

  const roundOne = round('Раунд 1');
  const prague = theme(roundOne, 'Прага');
  question(prague, 100, 'Какой чешский город называют «городом ста шпилей»?', ['Прага']);
  question(prague, 200, 'На какой реке стоит Прага?', ['Влтава']);
  question(prague, 300, 'Как называется главная площадь Праги с астрономическими часами?', [
    'Староместская площадь',
  ]);
  question(prague, 400, 'Сколько пролётов у Карлова моста?', ['16']);
  question(
    prague,
    500,
    'Какой пражский замок считается крупнейшим в мире по площади?',
    ['Пражский град'],
    true,
  );

  const cuisine = theme(roundOne, 'Чешская кухня');
  question(cuisine, 100, 'Какое блюдо из свинины и капусты подают с кнедликами?', [
    'Вепрево колено',
  ]);
  question(cuisine, 200, 'Из чего варят чешский суп «чеснечка»?', ['Из чеснока']);
  question(cuisine, 300, 'Какое чешское пиво варят в Пльзене?', ['Pilsner Urquell']);
  question(cuisine, 400, 'Что такое трдельник?', ['Сладкая спиральная булочка']);
  question(cuisine, 500, 'Какой десерт из яблок и взбитых сливок любят в Чехии?', [
    'Яблочный штрудель',
  ]);

  const cities = theme(roundOne, 'Города Чехии');
  question(cities, 100, 'Какой город известен своими лечебными источниками?', ['Карловы Вары']);
  question(cities, 200, 'В каком городе находится костница из человеческих костей?', [
    'Кутна Гора',
  ]);
  question(cities, 300, 'Какой город называют столицей моравского вина?', ['Микулов']);
  question(cities, 400, 'Где находится знаменитая пивоварня Budvar?', ['Ческе-Будеёвице']);
  question(cities, 500, 'Какой город Чехии стоит на реке Огрже?', ['Лоуни']);
  if (withIssues) {
    const broken = question(cities, 100, 'Какой город Чехии известен пряниками?', ['Пардубице']);
    doc.apply(
      {
        op: 'question.setContent',
        params: {
          question: { id: broken },
          items: [
            { type: 'text', value: 'Какой город Чехии известен пряниками?' },
            { type: 'image', value: 'missing.jpg' },
          ],
        },
      },
      meta,
    );
    doc.apply(
      {
        op: 'media.remove',
        params: { category: 'Images', name: 'missing.jpg', force: true },
      },
      meta,
    );
  }

  const roundTwo = round('Раунд 2');
  const castles = theme(roundTwo, 'Замки и крепости');
  question(castles, 100, 'Какой замок называют «чешским Нойшванштайном»?', ['Глубока-над-Влтавой']);
  question(castles, 200, 'Где находится замок Карлштейн?', ['Под Прагой']);
  question(castles, 300, 'Какой замок внесён в список ЮНЕСКО в Чехии?', ['Литомишль']);
  question(castles, 400, 'Как называется крепость над городом Брно?', ['Шпильберк']);
  question(castles, 500, 'Какой замок построил король Пршемысл Отакар II?', ['Глубока']);

  const language = theme(roundTwo, 'Чешский язык');
  question(language, 100, 'Как по-чешски будет «спасибо»?', ['Děkuji']);
  question(language, 200, 'Что означает чешское слово «pozor»?', ['Внимание']);
  question(language, 300, 'Как по-чешски называется пиво?', ['Pivo']);
  question(language, 400, 'Что значит «dobrý den»?', ['Добрый день']);
  question(language, 500, 'Как переводится «miluji tě»?', ['Я тебя люблю']);

  const music = theme(roundTwo, 'Музыка и кино');
  question(music, 100, 'Кто написал «Славянские танцы»?', ['Антонин Дворжак']);
  question(music, 200, 'Какой чешский композитор написал «Мою родину»?', ['Бедржих Сметана']);
  question(music, 300, 'Какой фильм получил «Оскар» в 1997 году?', ['Коля']);
  question(music, 400, 'Кто исполнил роль Швейка в классическом фильме?', ['Ярослав Гашек']);
  question(music, 500, 'Как называется пражский оперный театр в стиле модерн?', [
    'Государственная опера',
  ]);

  const finalRound = round('Раунд 3', 'final');
  const history = theme(finalRound, 'Финал: история');
  question(history, 0, 'В каком году основан Карлов университет?', ['1348']);
  const culture = theme(finalRound, 'Финал: культура');
  question(culture, 0, 'Кто был первым президентом Чехословакии?', ['Томаш Гарриг Масарик']);
  const finalPrague = theme(finalRound, 'Финал: Прага');
  question(finalPrague, 0, 'Какая улица Праги считается самой узкой?', ['Улица Винарна Чертова']);
  if (withIssues) {
    theme(finalRound, 'Финал: пустая тема');
  }

  return writePackage(doc.pkg);
}
