import { describe, expect, it } from 'vitest';

import { SiqReadError } from '../container/index.js';
import { buildZip } from '../container/test-utils.js';
import { encodeUtf8 } from '../container/utf8.js';
import { createIdGenerator, type ContentItem, type Param } from '../model/index.js';
import { readContentXml, readPackage } from './read.js';

const EXAMPLE = `<?xml version="1.0" encoding="utf-8"?><package name="Demo" version="5" id="11111111-1111-1111-1111-111111111111" date="01.01.2026" difficulty="5" language="ru-RU" xmlns="https://github.com/VladimirKhil/SI/blob/master/assets/siq_5.xsd">
<tags><tag>demo</tag></tags>
<global><Authors><Author id="a1"><Name>Имя</Name></Author></Authors><Sources><Source id="s1"><Author>Автор</Author><Title>Книга</Title><Year>2020</Year></Source></Sources></global>
<files><file name="Images/pic.png" hash="AABBCC" /></files>
<info><authors><author>@a1</author></authors><sources><source>@s1</source></sources><comments>Комментарий</comments></info>
<rounds>
<round name="Раунд"><themes><theme name="Тема"><questions>
<question price="100"><params><param name="question" type="content"><item>Текст</item><item type="image" isRef="True" waitForFinish="False">pic.png</item><item type="audio" isRef="True" placement="background">s.mp3</item><item type="video" isRef="True" duration="00:00:10">v.mp4</item><item type="html" isRef="True">h.html</item></param><param name="answer" type="content"><item type="image" isRef="True">ans.png</item></param></params><right><answer>Ответ</answer></right><wrong><answer>Неверно</answer></wrong></question>
<question price="200" type="stake"><params><param name="question" type="content"><item>Ставка</item></param></params><right><answer>Ответ</answer></right></question>
<question price="300" type="stakeAll"><params><param name="question" type="content"><item>Все ставят</item></param></params><right><answer>Ответ</answer></right></question>
<question price="400" type="secret"><params><param name="theme">Новая тема</param><param name="price" type="numberSet"><numberSet minimum="100" maximum="500" step="100" /></param><param name="selectionMode">exceptCurrent</param><param name="question" type="content"><item>Секрет</item></param></params><right><answer>Ответ</answer></right></question>
<question price="500" type="secretPublicPrice"><params><param name="theme">Тема 2</param><param name="price" type="numberSet"><numberSet minimum="500" maximum="500" step="0" /></param><param name="selectionMode">any</param><param name="question" type="content"><item>Цена известна</item></param></params><right><answer>Ответ</answer></right></question>
<question price="600" type="secretNoQuestion"><params><param name="price" type="numberSet"><numberSet minimum="600" maximum="600" step="0" /></param><param name="selectionMode">current</param></params><right><answer /></right></question>
<question price="700" type="noRisk"><params><param name="question" type="content"><item>Без риска</item></param></params><right><answer>Ответ</answer></right></question>
<question price="800" type="forAll"><params><param name="question" type="content"><item>Для всех</item></param><param name="completionMode">firstCorrect</param></params><right><answer>Ответ</answer></right></question>
<question price="900"><script><step type="showContent"><param name="content" type="content"><item>Из скрипта</item></param></step><step type="accept"><param name="answer" type="content"><item>Принять</item></param></step></script><params /><right><answer>Ответ</answer></right></question>
</questions></theme></themes></round>
<round name="Финал" type="final"><themes><theme name="Тема финала"><questions>
<question price="0"><params><param name="question" type="content"><item>Вопрос финала</item></param></params><right><answer>Ответ</answer></right></question>
</questions></theme></themes></round>
</rounds></package>`;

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

function textContentParam(name: string, value: string): Param {
  return { name, isRef: false, kind: 'content', items: [textItem(value)] };
}

function read(xml: string) {
  return readContentXml({ contentXml: encodeUtf8(xml) }, { newId: createIdGenerator() });
}

function expectCode(action: () => unknown, code: string): void {
  try {
    action();
  } catch (error) {
    expect(error).toBeInstanceOf(SiqReadError);
    expect((error as SiqReadError).code).toBe(code);
    return;
  }
  throw new Error(`Expected SiqReadError ${code}`);
}

describe('readContentXml example (content-xml.md §10)', () => {
  const { package: pkg, warnings } = read(EXAMPLE);

  it('reads package attributes, tags, global and info', () => {
    expect(warnings).toEqual([]);
    expect(pkg).toMatchObject({
      name: 'Demo',
      version: 5,
      packageId: '11111111-1111-1111-1111-111111111111',
      restriction: '',
      date: '01.01.2026',
      publisher: '',
      contactUri: '',
      difficulty: 5,
      logo: '',
      language: 'ru-RU',
      tags: ['demo'],
    });
    expect(pkg.global).toEqual({
      authors: [{ id: 'a1', name: 'Имя', secondName: '', surname: '', country: '', city: '' }],
      sources: [{ id: 's1', author: 'Автор', title: 'Книга', year: 2020, publish: '', city: '' }],
    });
    expect(pkg.info).toEqual({
      authors: ['@a1'],
      sources: ['@s1'],
      comments: 'Комментарий',
      showmanComments: '',
    });
  });

  it('reads content params and items', () => {
    const question = pkg.rounds[0]?.themes[0]?.questions[0];
    expect(question).toBeDefined();
    expect(question).toMatchObject({ price: 100, type: '', script: null });
    expect(question?.right).toEqual(['Ответ']);
    expect(question?.wrong).toEqual(['Неверно']);
    expect(question?.params).toEqual([
      {
        name: 'question',
        isRef: false,
        kind: 'content',
        items: [
          textItem('Текст'),
          {
            type: 'image',
            value: 'pic.png',
            isRef: true,
            placement: 'screen',
            durationMs: 0,
            waitForFinish: false,
          },
          {
            type: 'audio',
            value: 's.mp3',
            isRef: true,
            placement: 'background',
            durationMs: 0,
            waitForFinish: true,
          },
          {
            type: 'video',
            value: 'v.mp4',
            isRef: true,
            placement: 'screen',
            durationMs: 10_000,
            waitForFinish: true,
          },
          {
            type: 'html',
            value: 'h.html',
            isRef: true,
            placement: 'screen',
            durationMs: 0,
            waitForFinish: true,
          },
        ],
      },
      {
        name: 'answer',
        isRef: false,
        kind: 'content',
        items: [
          {
            type: 'image',
            value: 'ans.png',
            isRef: true,
            placement: 'screen',
            durationMs: 0,
            waitForFinish: true,
          },
        ],
      },
    ]);
  });

  it('reads question types and type params', () => {
    const questions = pkg.rounds[0]?.themes[0]?.questions ?? [];
    expect(questions.map((question) => question.type)).toEqual([
      '',
      'stake',
      'stakeAll',
      'secret',
      'secretPublicPrice',
      'secretNoQuestion',
      'noRisk',
      'forAll',
      '',
    ]);

    const secret = questions[3];
    expect(secret?.params).toEqual([
      { name: 'theme', isRef: false, kind: 'simple', value: 'Новая тема' },
      {
        name: 'price',
        isRef: false,
        kind: 'numberSet',
        minimum: 100,
        maximum: 500,
        step: 100,
      },
      { name: 'selectionMode', isRef: false, kind: 'simple', value: 'exceptCurrent' },
      textContentParam('question', 'Секрет'),
    ]);

    const secretNoQuestion = questions[5];
    expect(secretNoQuestion?.right).toEqual(['']);
    expect(secretNoQuestion?.params).toEqual([
      {
        name: 'price',
        isRef: false,
        kind: 'numberSet',
        minimum: 600,
        maximum: 600,
        step: 0,
      },
      { name: 'selectionMode', isRef: false, kind: 'simple', value: 'current' },
    ]);
  });

  it('reads scripts and an empty params element', () => {
    const scripted = pkg.rounds[0]?.themes[0]?.questions[8];
    expect(scripted?.params).toEqual([]);
    expect(scripted?.script).toEqual([
      { type: 'showContent', params: [textContentParam('content', 'Из скрипта')] },
      { type: 'accept', params: [textContentParam('answer', 'Принять')] },
    ]);
  });

  it('reads the final round', () => {
    expect(pkg.rounds[1]).toMatchObject({ name: 'Финал', type: 'final' });
    expect(pkg.rounds[1]?.themes[0]?.questions[0]).toMatchObject({
      price: 0,
      type: '',
      right: ['Ответ'],
    });
  });
});

describe('package attributes (content-xml.md §2)', () => {
  it('applies defaults when attributes and children are absent', () => {
    const { package: pkg, warnings } = read('<package />');
    expect(warnings).toEqual([]);
    expect(pkg).toMatchObject({
      name: '',
      version: 5,
      packageId: '',
      restriction: '',
      date: '',
      publisher: '',
      contactUri: '',
      difficulty: 5,
      logo: '',
      language: '',
      tags: [],
      global: { authors: [], sources: [] },
      info: { authors: [], sources: [], comments: '', showmanComments: '' },
      rounds: [],
    });
  });

  it('reads every package attribute', () => {
    const { package: pkg } = read(
      '<package name="N" id="PID" restriction="16+" date="x" publisher="P" ' +
        'contactUri="mailto:a@b" difficulty="7" logo="@l.png" language="en" />',
    );
    expect(pkg).toMatchObject({
      name: 'N',
      packageId: 'PID',
      restriction: '16+',
      date: 'x',
      publisher: 'P',
      contactUri: 'mailto:a@b',
      difficulty: 7,
      logo: '@l.png',
      language: 'en',
    });
  });

  it('reads a bad difficulty as 0 and warns', () => {
    const { package: pkg, warnings } = read('<package difficulty="ten" />');
    expect(pkg.difficulty).toBe(0);
    expect(warnings).toEqual([
      {
        code: 'xml.badValue',
        path: '',
        field: '@difficulty',
        message: 'Expected an integer, got "ten"',
      },
    ]);
  });

  it('rejects version > 5 and keeps 5 when version is absent', () => {
    expectCode(() => read('<package version="6" />'), 'siq.unsupportedVersion');
    expectCode(() => read('<package version="5.5" />'), 'siq.unsupportedVersion');
    expect(read('<package />').package.version).toBe(5);
    expect(read('<package version="5.0" />').package.version).toBe(5);
  });

  it('skips a UTF-8 BOM', () => {
    const bom = new Uint8Array([0xef, 0xbb, 0xbf]);
    const xml = encodeUtf8('<package name="Bom" />');
    const bytes = new Uint8Array(bom.length + xml.length);
    bytes.set(bom);
    bytes.set(xml, bom.length);
    const { package: pkg } = readContentXml({ contentXml: bytes }, { newId: createIdGenerator() });
    expect(pkg.name).toBe('Bom');
  });

  it('rejects an unknown declared encoding', () => {
    expectCode(
      () =>
        readContentXml(
          {
            contentXml: encodeUtf8(
              '<?xml version="1.0" encoding="x-unknown-encoding"?><package />',
            ),
          },
          { newId: createIdGenerator() },
        ),
      'siq.badEncoding',
    );
  });

  it('decodes a declared single-byte encoding through TextDecoder', () => {
    const prefix = encodeUtf8('<?xml version="1.0" encoding="windows-1251"?><package name="');
    const suffix = encodeUtf8('" />');
    const name = new Uint8Array([0xcf, 0xf0, 0xe8, 0xe2, 0xe5, 0xf2]); // Привет
    const bytes = new Uint8Array(prefix.length + name.length + suffix.length);
    bytes.set(prefix);
    bytes.set(name, prefix.length);
    bytes.set(suffix, prefix.length + name.length);
    const { package: pkg } = readContentXml({ contentXml: bytes }, { newId: createIdGenerator() });
    expect(pkg.name).toBe('Привет');
  });
});

describe('tree, global and info (content-xml.md §3)', () => {
  it('reads tags', () => {
    const { package: pkg } = read('<package><tags><tag>one</tag><tag>two</tag></tags></package>');
    expect(pkg.tags).toEqual(['one', 'two']);
  });

  it('reads every global author and source field', () => {
    const { package: pkg } = read(
      '<package><global>' +
        '<Authors><Author id="a"><Name>N</Name><SecondName>S</SecondName>' +
        '<Surname>L</Surname><Country>C</Country><City>T</City></Author></Authors>' +
        '<Sources><Source id="s"><Author>A</Author><Title>T</Title><Year>1999</Year>' +
        '<Publish>P</Publish><City>C</City></Source></Sources>' +
        '</global></package>',
    );
    expect(pkg.global.authors[0]).toEqual({
      id: 'a',
      name: 'N',
      secondName: 'S',
      surname: 'L',
      country: 'C',
      city: 'T',
    });
    expect(pkg.global.sources[0]).toEqual({
      id: 's',
      author: 'A',
      title: 'T',
      year: 1999,
      publish: 'P',
      city: 'C',
    });
  });

  it('appends Texts/authors.xml and Texts/sources.xml to global', () => {
    const result = readContentXml(
      {
        contentXml: encodeUtf8(
          '<package><global><Authors><Author id="a1"><Name>One</Name></Author></Authors></global></package>',
        ),
        authorsXml: encodeUtf8('<Authors><Author id="a2"><Name>Two</Name></Author></Authors>'),
        sourcesXml: encodeUtf8(
          '<Sources><Source id="s1"><Author>A</Author><Title>T</Title><Year>2020</Year></Source></Sources>',
        ),
      },
      { newId: createIdGenerator() },
    );
    expect(result.package.global.authors.map((author) => author.id)).toEqual(['a1', 'a2']);
    expect(result.package.global.sources).toEqual([
      { id: 's1', author: 'A', title: 'T', year: 2020, publish: '', city: '' },
    ]);
  });

  it('treats empty or whitespace/BOM-only Texts files as absent', () => {
    const bomAndWhitespace = new Uint8Array([0xef, 0xbb, 0xbf, 0x20, 0x0a, 0x09, 0x0d]);
    const result = readContentXml(
      {
        contentXml: encodeUtf8(
          '<package><global><Authors><Author id="a1"><Name>One</Name></Author></Authors></global></package>',
        ),
        authorsXml: new Uint8Array(0),
        sourcesXml: bomAndWhitespace,
      },
      { newId: createIdGenerator() },
    );
    expect(result.package.global.authors.map((author) => author.id)).toEqual(['a1']);
    expect(result.package.global.sources).toEqual([]);
    expect(result.warnings).toEqual([]);
  });

  it('reads global and files together without losing global', () => {
    const { package: pkg } = read(
      '<package><global><Authors><Author id="a"><Name>N</Name></Author></Authors></global>' +
        '<files><file name="Images/a.png" hash="AA" /></files>' +
        '<info><comments>C</comments></info></package>',
    );
    expect(pkg.global.authors).toHaveLength(1);
    expect(pkg.info.comments).toBe('C');
  });

  it('keeps element-name case significant', () => {
    const { package: pkg } = read(
      '<package><global><authors><Author id="wrong" /></authors>' +
        '<Authors><Author id="right" /></Authors></global>' +
        '<info><Author>wrong</Author><authors><author>right</author></authors></info></package>',
    );
    expect(pkg.global.authors.map((author) => author.id)).toEqual(['right']);
    expect(pkg.info.authors).toEqual(['right']);
  });

  it('reads info comments and showman comments', () => {
    const { package: pkg } = read(
      '<package><info><comments>a\r\nb</comments><showmanComments>s</showmanComments></info></package>',
    );
    expect(pkg.info.comments).toBe('a\nb');
    expect(pkg.info.showmanComments).toBe('s');
  });
});

describe('content params (content-xml.md §5)', () => {
  function firstQuestion(xml: string) {
    return read(
      `<package><rounds><round name="R"><themes><theme name="T">${xml}</theme></themes></round></rounds></package>`,
    ).package.rounds[0]?.themes[0]?.questions[0];
  }

  it('applies item defaults and the audio background placement', () => {
    const question = firstQuestion(
      '<questions><question><params><param name="q" type="content">' +
        '<item>text</item><item type="audio">a.mp3</item></param></params></question></questions>',
    );
    const param = question?.params[0];
    expect(param).toEqual({
      name: 'q',
      isRef: false,
      kind: 'content',
      items: [textItem('text'), { ...textItem('a.mp3'), type: 'audio', placement: 'background' }],
    });
  });

  it('reads explicit item attributes and TimeSpan formats', () => {
    const question = firstQuestion(
      '<questions><question><params><param name="q" type="content">' +
        '<item type="video" placement="replic" duration="1.00:00:00" waitForFinish="False">a</item>' +
        '<item duration="00:00:05.250" isRef="True">b</item>' +
        '<item duration="00:00:00.1234567">c</item>' +
        '<item isRef="TRUE">d</item>' +
        '</param></params></question></questions>',
    );
    expect(question?.params[0]).toMatchObject({
      kind: 'content',
      items: [
        { placement: 'replic', durationMs: 86_400_000, waitForFinish: false },
        { durationMs: 5250, isRef: true },
        { durationMs: 123 },
        { isRef: true },
      ],
    });
  });

  it('warns on bad bool, int and TimeSpan values, reading SIPackages defaults', () => {
    const question = firstQuestion(
      '<questions><question price="x"><params><param name="q" type="content">' +
        '<item duration="soon" waitForFinish="maybe" isRef="nah">a</item>' +
        '</param></params></question></questions>',
    );
    expect(question?.price).toBe(0);
    expect(question?.params[0]).toMatchObject({
      kind: 'content',
      items: [{ durationMs: 0, waitForFinish: false, isRef: false }],
    });
    const { warnings } = read(
      `<package><rounds><round name="R"><themes><theme name="T"><questions><question price="x">` +
        '<params><param name="q" type="content"><item duration="soon" waitForFinish="maybe" isRef="nah">a</item></param></params>' +
        '</question></questions></theme></themes></round></rounds></package>',
    );
    expect(warnings.map((warning) => warning.code)).toEqual([
      'xml.badValue',
      'xml.badValue',
      'xml.badValue',
      'xml.badValue',
    ]);
    expect(warnings.map((warning) => [warning.path, warning.field])).toEqual([
      ['r1.t1.q1', '@price'],
      ['r1.t1.q1', 'params.q.items[0]@isRef'],
      ['r1.t1.q1', 'params.q.items[0]@duration'],
      ['r1.t1.q1', 'params.q.items[0]@waitForFinish'],
    ]);
  });

  it('reads isRef params, numberSet defaults and groups', () => {
    const question = firstQuestion(
      '<questions><question><params>' +
        '<param name="ref" type="content" isRef="True">file.png</param>' +
        '<param name="set" type="numberSet"><numberSet minimum="1" maximum="9" step="2" /></param>' +
        '<param name="emptySet" type="numberSet"></param>' +
        '<param name="group" type="group"><param name="inner">v</param></param>' +
        '</params></question></questions>',
    );
    expect(question?.params).toEqual([
      { name: 'ref', isRef: true, kind: 'simple', value: 'file.png' },
      { name: 'set', isRef: false, kind: 'numberSet', minimum: 1, maximum: 9, step: 2 },
      { name: 'emptySet', isRef: false, kind: 'numberSet', minimum: 0, maximum: 0, step: 0 },
      {
        name: 'group',
        isRef: false,
        kind: 'group',
        params: [{ name: 'inner', isRef: false, kind: 'simple', value: 'v' }],
      },
    ]);
  });

  it('skips self-closing params but keeps explicit empty params', () => {
    const question = firstQuestion(
      '<questions><question><params><param name="a" /><param name="b"></param></params></question></questions>',
    );
    expect(question?.params).toEqual([{ name: 'b', isRef: false, kind: 'simple', value: '' }]);
  });

  it('reads default question fields and synthesizes an empty right answer', () => {
    const question = firstQuestion('<questions><question /></questions>');
    expect(question).toMatchObject({
      price: 0,
      type: '',
      info: { authors: [], sources: [], comments: '', showmanComments: '' },
      script: null,
      params: [],
      right: [''],
      wrong: [],
    });
  });

  it('puts answers before the first wrong into right and later answers into wrong', () => {
    const question = firstQuestion(
      '<questions><question><right><answer>A</answer></right>' +
        '<wrong><answer>W</answer></wrong><answer>Late</answer></question></questions>',
    );
    expect(question).toMatchObject({ right: ['A'], wrong: ['W', 'Late'] });
  });

  it('rejects v4 question and round input until C03', () => {
    expectCode(
      () => firstQuestion('<questions><question type="auction" /></questions>'),
      'siq.v4NotImplemented',
    );
    expectCode(
      () =>
        firstQuestion(
          '<questions><question><scenario><atom type="say">x</atom></scenario></question></questions>',
        ),
      'siq.v4NotImplemented',
    );
    expectCode(
      () =>
        read(
          '<package version="4"><rounds><round><themes><theme><questions><question /></questions></theme></themes></round></rounds></package>',
        ),
      'siq.v4NotImplemented',
    );
    expectCode(
      () => read('<package><rounds><round type="table" /></rounds></package>'),
      'siq.v4NotImplemented',
    );
  });
});

describe('XML security (INV-S3)', () => {
  it('rejects a DOCTYPE', () => {
    expectCode(
      () => read('<!DOCTYPE package [<!ENTITY x "y">]><package>&x;</package>'),
      'siq.dtdForbidden',
    );
  });

  it('rejects an external entity declaration', () => {
    expectCode(
      () =>
        read(
          '<!DOCTYPE package [<!ENTITY xxe SYSTEM "file:///etc/passwd">]><package name="&xxe;" />',
        ),
      'siq.dtdForbidden',
    );
  });

  it('rejects a billion laughs payload', () => {
    expectCode(
      () =>
        read(
          '<!DOCTYPE lolz [<!ENTITY lol "lol">' +
            '<!ENTITY lol2 "&lol;&lol;&lol;&lol;&lol;&lol;&lol;&lol;&lol;&lol;">]>' +
            '<package name="&lol2;" />',
        ),
      'siq.dtdForbidden',
    );
  });
});

describe('readPackage', () => {
  it('reads media, quality, unknown entries and container warnings', () => {
    const image = encodeUtf8('png-bytes');
    const content = encodeUtf8(
      '<package name="P"><rounds><round name="R"><themes><theme name="T"><questions>' +
        '<question price="100"><params><param name="question" type="content">' +
        '<item type="image" isRef="True">pic.png</item></param></params>' +
        '<right><answer>A</answer></right></question>' +
        '</questions></theme></themes></round></rounds></package>',
    );
    const zip = buildZip([
      { name: 'content.xml', data: content },
      { name: 'Images/pic.png', data: image, method: 0 },
      { name: 'quality.marker', data: new Uint8Array(0) },
      { name: 'Other/extra.bin', data: encodeUtf8('x') },
    ]);

    const { package: pkg, warnings } = readPackage(zip);
    expect(pkg.quality).toBe(true);
    expect(pkg.media.Images.map((entry) => entry.name)).toEqual(['pic.png']);
    expect(pkg.media.Images[0]?.size).toBe(image.length);
    expect(pkg.media.Images[0]?.data()).toEqual(image);
    expect(pkg.unknownEntries.map((entry) => entry.name)).toEqual(['Other/extra.bin']);
    expect(warnings).toEqual([]);
    expect(pkg.rounds[0]?.themes[0]?.questions[0]?.params).toEqual([
      {
        name: 'question',
        isRef: false,
        kind: 'content',
        items: [
          {
            type: 'image',
            value: 'pic.png',
            isRef: true,
            placement: 'screen',
            durationMs: 0,
            waitForFinish: true,
          },
        ],
      },
    ]);
  });

  it('merges v4 Texts files into global', () => {
    const zip = buildZip([
      { name: 'content.xml', data: encodeUtf8('<package name="P" />') },
      {
        name: 'Texts/authors.xml',
        data: encodeUtf8('<Authors><Author id="a"><Name>A</Name></Author></Authors>'),
      },
      {
        name: 'Texts/sources.xml',
        data: encodeUtf8('<Sources><Source id="s"><Title>T</Title></Source></Sources>'),
      },
    ]);
    const { package: pkg } = readPackage(zip);
    expect(pkg.global.authors).toEqual([
      { id: 'a', name: 'A', secondName: '', surname: '', country: '', city: '' },
    ]);
    expect(pkg.global.sources).toEqual([
      { id: 's', author: '', title: 'T', year: 0, publish: '', city: '' },
    ]);
  });
});
