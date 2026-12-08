import { describe, expect, it } from 'vitest';

import { encodeUtf8 } from '../container/utf8.js';
import { createIdGenerator, type ContentItem, type Question } from '../model/index.js';
import { readContentXml } from './read.js';
import { SIGAME_TEST_CONTENT_XML_BASE64 } from './v4-sigametest-content.js';
import { parseLegacyNumberSet, upgradeV4Question } from './v4.js';

function decodeBase64(data: string): Uint8Array {
  const atob = (globalThis as { atob?: (input: string) => string }).atob;
  if (atob === undefined) {
    throw new Error('atob is not available');
  }
  const binary = atob(data);
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) {
    bytes[index] = binary.charCodeAt(index);
  }
  return bytes;
}

function read(xml: string) {
  return readContentXml({ contentXml: encodeUtf8(xml) }, { newId: createIdGenerator() });
}

function first<T>(items: readonly T[]): T {
  const [item] = items;
  if (item === undefined) {
    throw new Error('Expected a non-empty list');
  }
  return item;
}

function questionXml(question: string, version = '4'): string {
  return (
    `<package version="${version}"><rounds><round name="R"><themes><theme name="T">` +
    `<questions>${question}</questions></theme></themes></round></rounds></package>`
  );
}

function readQuestion(question: string, version = '4'): Question {
  return first(first(first(read(questionXml(question, version)).package.rounds).themes).questions);
}

function textItem(value: string): ContentItem {
  return {
    type: 'text',
    value,
    isRef: false,
    placement: 'screen',
    durationMs: 0,
    waitForFinish: true,
  };
}

function contentParam(name: string, items: readonly ContentItem[]) {
  return { name, isRef: false, kind: 'content' as const, items };
}

function simple(name: string, value: string) {
  return { name, isRef: false, kind: 'simple' as const, value };
}

function numberSet(name: string, minimum: number, maximum: number, step: number) {
  return { name, isRef: false, kind: 'numberSet' as const, minimum, maximum, step };
}

describe('v4 question upgrade (content-xml.md §9)', () => {
  it('maps auction to stake', () => {
    const question = readQuestion(
      '<question price="200"><type name="auction" /><scenario><atom>Body</atom></scenario>' +
        '<right><answer>A</answer></right></question>',
    );
    expect(question.type).toBe('stake');
    expect(question.params).toEqual([contentParam('question', [textItem('Body')])]);
    expect(question.right).toEqual(['A']);
  });

  it('maps sponsored to noRisk', () => {
    const question = readQuestion(
      '<question price="100"><type name="sponsored" /><scenario><atom>Body</atom></scenario>' +
        '<right><answer>A</answer></right></question>',
    );
    expect(question.type).toBe('noRisk');
    expect(question.params).toEqual([contentParam('question', [textItem('Body')])]);
  });

  it('maps bagcat to secretPublicPrice with knows=before and self=true', () => {
    const question = readQuestion(
      '<question price="500"><type name="bagcat">' +
        '<param name="theme">New theme</param><param name="cost">[100;1000]/200</param>' +
        '<param name="self">true</param><param name="knows">before</param></type>' +
        '<scenario><atom>Body</atom></scenario><right><answer>A</answer></right></question>',
    );
    expect(question.type).toBe('secretPublicPrice');
    expect(question.params).toEqual([
      simple('theme', 'New theme'),
      numberSet('price', 100, 1000, 200),
      simple('selectionMode', 'any'),
      contentParam('question', [textItem('Body')]),
    ]);
  });

  it('maps bagcat with knows=after and self=false to secret with exceptCurrent', () => {
    const question = readQuestion(
      '<question price="500"><type name="bagcat">' +
        '<param name="theme">T</param><param name="cost">700</param>' +
        '<param name="self">false</param><param name="knows">after</param></type>' +
        '<scenario><atom>Body</atom></scenario><right><answer>A</answer></right></question>',
    );
    expect(question.type).toBe('secret');
    expect(question.params).toEqual([
      simple('theme', 'T'),
      numberSet('price', 700, 700, 0),
      simple('selectionMode', 'exceptCurrent'),
      contentParam('question', [textItem('Body')]),
    ]);
  });

  it('maps knows=never to secretNoQuestion without question content', () => {
    const question = readQuestion(
      '<question price="700"><type name="bagcat">' +
        '<param name="theme">T</param><param name="cost">[100;500]</param>' +
        '<param name="self">true</param><param name="knows">never</param></type>' +
        '<scenario><atom>Dropped</atom></scenario></question>',
    );
    expect(question.type).toBe('secretNoQuestion');
    expect(question.params).toEqual([
      numberSet('price', 100, 500, 400),
      simple('selectionMode', 'any'),
    ]);
    expect(question.right).toEqual(['']);
  });

  it('maps cat like bagcat with self=false and knows=after', () => {
    const question = readQuestion(
      '<question price="500"><type name="cat">' +
        '<param name="theme">C</param><param name="cost">[100;500]</param>' +
        '<param name="self">true</param><param name="knows">before</param></type>' +
        '<scenario><atom>Body</atom></scenario><right><answer>A</answer></right></question>',
    );
    expect(question.type).toBe('secret');
    expect(question.params).toEqual([
      simple('theme', 'C'),
      numberSet('price', 100, 500, 400),
      simple('selectionMode', 'exceptCurrent'),
      contentParam('question', [textItem('Body')]),
    ]);
  });

  it('maps simple and withButton to the default type', () => {
    expect(readQuestion('<question price="100"><type name="simple" /></question>').type).toBe('');
    expect(readQuestion('<question price="100"><type name="withButton" /></question>').type).toBe(
      '',
    );
  });

  it('maps forYourself to noRisk', () => {
    expect(readQuestion('<question price="100"><type name="forYourself" /></question>').type).toBe(
      'noRisk',
    );
  });

  it('keeps a custom type name and copies its params as simple', () => {
    const question = readQuestion(
      '<question price="100"><type name="myType">' +
        '<param name="a">1</param><param name="b">2</param></type>' +
        '<scenario><atom>Body</atom></scenario></question>',
    );
    expect(question.type).toBe('myType');
    expect(question.params).toEqual([
      simple('a', '1'),
      simple('b', '2'),
      contentParam('question', [textItem('Body')]),
    ]);
  });

  it('is applied to v4 elements even when package version is 5', () => {
    const question = readQuestion(
      '<question price="100"><scenario><atom>Body</atom></scenario></question>',
      '5',
    );
    expect(question.params).toEqual([contentParam('question', [textItem('Body')])]);
  });

  it('keeps a legacy type attribute in a v5 file without v4 elements', () => {
    const question = readQuestion('<question price="100" type="auction" />', '5');
    expect(question.type).toBe('auction');
    expect(question.params).toEqual([]);
  });

  it('applies ConvertType to question@type in a v5 file', () => {
    expect(readQuestion('<question price="100" type="withButton" />', '5').type).toBe('simple');
    expect(readQuestion('<question price="100" type="forYourself" />', '5').type).toBe('noRisk');
  });

  it('maps atom types to v5 content items and placements', () => {
    const question = readQuestion(
      '<question price="100"><scenario>' +
        '<atom>plain</atom><atom type="say">oral</atom><atom type="voice">a.mp3</atom>' +
        '<atom type="image">i.png</atom><atom type="video">v.mp4</atom>' +
        '<atom type="html">h.html</atom></scenario></question>',
    );
    expect(question.params).toEqual([
      contentParam('question', [
        textItem('plain'),
        { ...textItem('oral'), placement: 'replic' },
        { ...textItem('a.mp3'), type: 'audio', placement: 'background' },
        { ...textItem('i.png'), type: 'image' },
        { ...textItem('v.mp4'), type: 'video' },
        { ...textItem('h.html'), type: 'html' },
      ]),
    ]);
  });

  it('maps atom time to duration and waitForFinish', () => {
    const question = readQuestion(
      '<question price="100"><scenario>' +
        '<atom type="image" time="5">five</atom>' +
        '<atom type="image" time="-1">never</atom>' +
        '</scenario></question>',
    );
    expect(question.params).toEqual([
      contentParam('question', [
        { ...textItem('five'), type: 'image', durationMs: 5000, waitForFinish: true },
        { ...textItem('never'), type: 'image', durationMs: 0, waitForFinish: false },
      ]),
    ]);
  });

  it('moves atoms after the first marker into the answer param', () => {
    const question = readQuestion(
      '<question price="100"><scenario><atom>Q</atom><atom type="marker" />' +
        '<atom>A1</atom><atom type="marker" /><atom>A2</atom></scenario></question>',
    );
    expect(question.params).toEqual([
      contentParam('question', [textItem('Q')]),
      contentParam('answer', [textItem('A1'), textItem('A2')]),
    ]);
  });

  it('reads @file atoms as references', () => {
    const question = readQuestion(
      '<question price="100"><scenario>' +
        '<atom type="image">@pic.png</atom><atom>plain@text</atom></scenario></question>',
    );
    expect(question.params).toEqual([
      contentParam('question', [
        { ...textItem('pic.png'), type: 'image', isRef: true },
        textItem('plain@text'),
      ]),
    ]);
  });

  it('creates an empty question param for an empty scenario', () => {
    const question = readQuestion('<question price="100"><type name="auction" /></question>');
    expect(question.params).toEqual([contentParam('question', [])]);
  });

  it('gives price=-1 the default type and no generated params', () => {
    const question = readQuestion(
      '<question price="-1"><type name="auction" /><scenario><atom>Body</atom></scenario>' +
        '<right><answer>A</answer></right></question>',
    );
    expect(question.type).toBe('');
    expect(question.params).toEqual([]);
    expect(question.right).toEqual(['A']);
  });

  it('warns on a bad atom time and reads it as 0', () => {
    const { package: pkg, warnings } = read(
      questionXml(
        '<question price="100"><scenario><atom time="soon">x</atom></scenario></question>',
      ),
    );
    const question = first(first(first(pkg.rounds).themes).questions);
    expect(question.params).toEqual([
      contentParam('question', [{ ...textItem('x'), durationMs: 0, waitForFinish: true }]),
    ]);
    expect(warnings).toEqual([
      {
        code: 'xml.badValue',
        path: 'r1.t1.q1',
        field: 'scenario.atoms[0]@time',
        message: 'Expected an integer, got "soon"',
      },
    ]);
  });
});

describe('v4 round and package upgrade (content-xml.md §9)', () => {
  it('maps table to standart and themeList to final', () => {
    const { package: pkg } = read(
      '<package version="4"><rounds><round name="R" type="table" />' +
        '<round name="F" type="themeList" /></rounds></package>',
    );
    expect(pkg.rounds.map((round) => round.type)).toEqual(['standart', 'final']);
  });

  it('maps these round types in a v5 file too', () => {
    const { package: pkg } = read(
      '<package version="5"><rounds><round name="R" type="table" /></rounds></package>',
    );
    expect(pkg.rounds[0]?.type).toBe('standart');
  });

  it('raises the package version to 5', () => {
    expect(read('<package version="4" />').package.version).toBe(5);
    expect(read('<package version="3" />').package.version).toBe(5);
  });
});

describe('parseLegacyNumberSet (NumberSetTypeConverter.cs:40-72)', () => {
  it('parses a single integer, ranges and explicit steps', () => {
    expect(parseLegacyNumberSet('700')).toEqual({ minimum: 700, maximum: 700, step: 0 });
    expect(parseLegacyNumberSet('[100;500]')).toEqual({ minimum: 100, maximum: 500, step: 400 });
    expect(parseLegacyNumberSet('[100;1000]/200')).toEqual({
      minimum: 100,
      maximum: 1000,
      step: 200,
    });
  });

  it('returns an empty set for unparsable values', () => {
    expect(parseLegacyNumberSet('')).toEqual({ minimum: 0, maximum: 0, step: 0 });
    expect(parseLegacyNumberSet('x')).toEqual({ minimum: 0, maximum: 0, step: 0 });
  });
});

describe('upgradeV4Question keeps already-read params', () => {
  it('replaces same-name params in place', () => {
    const result = upgradeV4Question(
      {
        price: 100,
        typeName: 'myType',
        typeParams: [{ name: 'a', value: 'new' }],
        atoms: [],
      },
      [simple('a', 'old'), simple('keep', 'v')],
    );
    expect(result.params).toEqual([
      simple('a', 'new'),
      simple('keep', 'v'),
      contentParam('question', []),
    ]);
  });
});

describe('SIGameTest.siq content.xml (SI clone)', () => {
  const bytes = decodeBase64(SIGAME_TEST_CONTENT_XML_BASE64);

  it('reads without warnings and upgrades every v4 question', () => {
    const { package: pkg, warnings } = readContentXml(
      { contentXml: bytes },
      { newId: createIdGenerator() },
    );
    expect(warnings).toEqual([]);
    expect(pkg.version).toBe(5);

    const rounds = pkg.rounds;
    expect(rounds.map((round) => round.type)).toEqual(['standart', 'final']);

    const types = rounds.flatMap((round) =>
      round.themes.flatMap((theme) => theme.questions.map((question) => question.type)),
    );
    expect(types).toEqual([
      '',
      'stake',
      'secret',
      'secret',
      'secret',
      'secretPublicPrice',
      'secretNoQuestion',
      'noRisk',
      '',
      'custom',
      '',
      '',
      '',
      '',
      '',
      '',
      '',
      '',
      '',
      '',
      '',
      '',
      '',
      '',
      '',
    ]);
    for (const type of types) {
      expect(type).not.toMatch(/^(auction|bagcat|cat|sponsored|withButton|forYourself)$/);
    }
  });
});
