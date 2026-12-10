import { describe, expect, it } from 'vitest';

import { decodeUtf8, encodeUtf8 } from '../container/utf8.js';
import {
  createIdGenerator,
  emptyInfo,
  type ContentItem,
  type Package,
  type Param,
} from '../model/index.js';
import { createTestPackage } from '../model/test-fixtures.js';
import { SiqWriteError } from './errors.js';
import { readContentXml } from './read.js';
import { formatTimeSpan, writeContentXml } from './write.js';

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

const BOM = [0xef, 0xbb, 0xbf] as const;
const DEMO_FILE_HASH = [{ key: 'Images/pic.png', sha256: 'AABBCC' }];

/**
 * Serialization of the §10 model. It differs from the printed example in two
 * places where `XmlWriter` follows its defaults: every `Author`/`Source` child
 * is written even when empty (`AuthorInfoListSerializer.cs:99-104`,
 * `SourceInfoList.cs:105-110`), and `step@type="showContent"` is the default
 * and is omitted (`Step.cs:14`, `Step.cs:89-97`).
 */
const GOLDEN = `<?xml version="1.0" encoding="utf-8"?><package name="Demo" version="5" id="11111111-1111-1111-1111-111111111111" date="01.01.2026" difficulty="5" language="ru-RU" xmlns="https://github.com/VladimirKhil/SI/blob/master/assets/siq_5.xsd"><tags><tag>demo</tag></tags><global><Authors><Author id="a1"><Name>Имя</Name><SecondName /><Surname /><Country /><City /></Author></Authors><Sources><Source id="s1"><Author>Автор</Author><Title>Книга</Title><Year>2020</Year><Publish /><City /></Source></Sources></global><files><file name="Images/pic.png" hash="AABBCC" /></files><info><authors><author>@a1</author></authors><sources><source>@s1</source></sources><comments>Комментарий</comments></info><rounds><round name="Раунд"><themes><theme name="Тема"><questions><question price="100"><params><param name="question" type="content"><item>Текст</item><item type="image" isRef="True" waitForFinish="False">pic.png</item><item type="audio" isRef="True" placement="background">s.mp3</item><item type="video" isRef="True" duration="00:00:10">v.mp4</item><item type="html" isRef="True">h.html</item></param><param name="answer" type="content"><item type="image" isRef="True">ans.png</item></param></params><right><answer>Ответ</answer></right><wrong><answer>Неверно</answer></wrong></question><question price="200" type="stake"><params><param name="question" type="content"><item>Ставка</item></param></params><right><answer>Ответ</answer></right></question><question price="300" type="stakeAll"><params><param name="question" type="content"><item>Все ставят</item></param></params><right><answer>Ответ</answer></right></question><question price="400" type="secret"><params><param name="theme">Новая тема</param><param name="price" type="numberSet"><numberSet minimum="100" maximum="500" step="100" /></param><param name="selectionMode">exceptCurrent</param><param name="question" type="content"><item>Секрет</item></param></params><right><answer>Ответ</answer></right></question><question price="500" type="secretPublicPrice"><params><param name="theme">Тема 2</param><param name="price" type="numberSet"><numberSet minimum="500" maximum="500" step="0" /></param><param name="selectionMode">any</param><param name="question" type="content"><item>Цена известна</item></param></params><right><answer>Ответ</answer></right></question><question price="600" type="secretNoQuestion"><params><param name="price" type="numberSet"><numberSet minimum="600" maximum="600" step="0" /></param><param name="selectionMode">current</param></params><right><answer /></right></question><question price="700" type="noRisk"><params><param name="question" type="content"><item>Без риска</item></param></params><right><answer>Ответ</answer></right></question><question price="800" type="forAll"><params><param name="question" type="content"><item>Для всех</item></param><param name="completionMode">firstCorrect</param></params><right><answer>Ответ</answer></right></question><question price="900"><script><step><param name="content" type="content"><item>Из скрипта</item></param></step><step type="accept"><param name="answer" type="content"><item>Принять</item></param></step></script><params /><right><answer>Ответ</answer></right></question></questions></theme></themes></round><round name="Финал" type="final"><themes><theme name="Тема финала"><questions><question price="0"><params><param name="question" type="content"><item>Вопрос финала</item></param></params><right><answer>Ответ</answer></right></question></questions></theme></themes></round></rounds></package>`;

function read(xml: string) {
  return readContentXml({ contentXml: encodeUtf8(xml) }, { newId: createIdGenerator() }).package;
}

function write(pkg: Package, fileHashes: ReadonlyArray<{ key: string; sha256: string }> = []) {
  return writeContentXml(pkg, { fileHashes });
}

function decode(bytes: Uint8Array): string {
  return decodeUtf8(bytes, false);
}

/** Body without the UTF-8 BOM, as text. */
function body(bytes: Uint8Array): string {
  expect([...bytes.subarray(0, 3)]).toEqual([...BOM]);
  return decode(bytes.subarray(BOM.length));
}

/** The model fields that `content.xml` represents, with in-memory ids removed. */
function contentModel(pkg: Package): unknown {
  return {
    name: pkg.name,
    version: pkg.version,
    packageId: pkg.packageId,
    restriction: pkg.restriction,
    date: pkg.date,
    publisher: pkg.publisher,
    contactUri: pkg.contactUri,
    difficulty: pkg.difficulty,
    logo: pkg.logo,
    language: pkg.language,
    tags: pkg.tags,
    global: pkg.global,
    info: pkg.info,
    rounds: pkg.rounds.map((round) => ({
      name: round.name,
      type: round.type,
      info: round.info,
      themes: round.themes.map((theme) => ({
        name: theme.name,
        info: theme.info,
        questions: theme.questions.map((question) => ({
          price: question.price,
          type: question.type,
          info: question.info,
          script: question.script,
          params: question.params,
          right: question.right,
          wrong: question.wrong,
        })),
      })),
    })),
  };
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

function basePackage(overrides: Partial<Package>): Package {
  return {
    id: 'n1',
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
    info: emptyInfo(),
    rounds: [],
    quality: false,
    media: { Images: [], Audio: [], Video: [], Html: [] },
    unknownEntries: [],
    ...overrides,
  };
}

describe('writeContentXml golden (content-xml.md §10)', () => {
  it('writes the example model byte for byte', () => {
    const pkg = read(EXAMPLE);
    const bytes = write(pkg, DEMO_FILE_HASH);

    const expected = encodeUtf8(GOLDEN);
    const withBom = new Uint8Array(BOM.length + expected.length);
    withBom.set(BOM);
    withBom.set(expected, BOM.length);

    expect([...bytes]).toEqual([...withBom]);
  });

  it('starts with the BOM and declaration, with no line breaks in the document', () => {
    const bytes = write(read('<package name="P" />'));
    expect([...bytes.subarray(0, 3)]).toEqual([...BOM]);
    const text = decode(bytes);
    expect(text.startsWith('\uFEFF<?xml version="1.0" encoding="utf-8"?><package')).toBe(true);
    expect(text).not.toContain('\n');
  });

  it('writes xmlns last and omits empty optional attributes', () => {
    const text = body(write(read('<package name="P" />')));
    expect(text).toBe(
      '<?xml version="1.0" encoding="utf-8"?><package name="P" version="5" difficulty="5" ' +
        'xmlns="https://github.com/VladimirKhil/SI/blob/master/assets/siq_5.xsd" />',
    );
  });
});

describe('writeContentXml roundtrip (INV-F2)', () => {
  it('read(write(m)) equals the content model of the §10 example', () => {
    const pkg = read(EXAMPLE);
    const again = readContentXml(
      { contentXml: write(pkg, DEMO_FILE_HASH) },
      { newId: createIdGenerator() },
    ).package;
    expect(contentModel(again)).toEqual(contentModel(pkg));
  });

  it('read(write(m)) equals the content model of the shared fixture', () => {
    const pkg = createTestPackage();
    const again = readContentXml(
      { contentXml: write(pkg) },
      { newId: createIdGenerator() },
    ).package;
    expect(contentModel(again)).toEqual(contentModel(pkg));
  });
});

describe('escaping (content-xml.md §7, §12 item 1)', () => {
  it('escapes &, < and > in text but not quotes or tabs', () => {
    const pkg = basePackage({ tags: ['a & b < c > d " e\tf'] });
    expect(body(write(pkg))).toContain('<tag>a &amp; b &lt; c &gt; d " e\tf</tag>');
  });

  it('writes element line breaks as CRLF', () => {
    const pkg = basePackage({ tags: ['a\nb', 'c\r\nd', 'e\rf'] });
    const text = body(write(pkg));
    expect(text).toContain('<tag>a\r\nb</tag>');
    expect(text).toContain('<tag>c\r\nd</tag>');
    expect(text).toContain('<tag>e\r\nf</tag>');
  });

  it('escapes attribute &, <, >, quote, tab and line breaks', () => {
    const name = 'a & b < c > d " e\tf\ng\rh';
    const text = body(write(basePackage({ name })));
    expect(text).toContain(
      '<package name="a &amp; b &lt; c &gt; d &quot; e&#x9;f&#xA;g&#xD;h" version="5"',
    );
  });

  it('keeps an apostrophe unescaped in attributes and text', () => {
    const text = body(write(basePackage({ name: "O'Brien", tags: ["it's"] })));
    expect(text).toContain('name="O\'Brien"');
    expect(text).toContain("<tag>it's</tag>");
  });

  it('rejects characters XML 1.0 cannot represent and reports the node path', () => {
    const expectInvalid = (value: string, path: string): void => {
      try {
        write(basePackage({ name: value }));
        throw new Error('Expected SiqWriteError');
      } catch (error) {
        expect(error).toBeInstanceOf(SiqWriteError);
        expect((error as SiqWriteError).code).toBe('siq.invalidXmlChar');
        expect((error as SiqWriteError).path).toBe(path);
      }
    };

    expectInvalid('a\u0001b', '@name');
  });

  it('rejects invalid characters in element text with the text path', () => {
    try {
      write(basePackage({ tags: ['bad\u0000tag'] }));
      throw new Error('Expected SiqWriteError');
    } catch (error) {
      expect(error).toBeInstanceOf(SiqWriteError);
      expect((error as SiqWriteError).path).toBe('tags[0]');
    }
  });
});

describe('duration (content-xml.md §5, §7)', () => {
  it('formats TimeSpan.ToString()', () => {
    expect(formatTimeSpan(5_000)).toBe('00:00:05');
    expect(formatTimeSpan(3_720_000)).toBe('01:02:00');
    expect(formatTimeSpan(1_500)).toBe('00:00:01.5000000');
    expect(formatTimeSpan(86_400_000)).toBe('1.00:00:00');
    expect(formatTimeSpan(123)).toBe('00:00:00.1230000');
    expect(formatTimeSpan(-1_500)).toBe('-00:00:01.5000000');
  });

  it('writes duration only when non-zero', () => {
    const durations = [0, 5_000, 3_720_000, 1_500, 86_400_000];
    const items: Param = {
      name: 'question',
      isRef: false,
      kind: 'content',
      items: durations.map((durationMs) => ({ ...textItem('v'), durationMs })),
    };
    const pkg = basePackage({
      rounds: [
        {
          id: 'n2',
          name: 'R',
          type: 'standart',
          info: emptyInfo(),
          themes: [
            {
              id: 'n3',
              name: 'T',
              info: emptyInfo(),
              questions: [
                {
                  id: 'n4',
                  price: 100,
                  type: '',
                  info: emptyInfo(),
                  script: null,
                  params: [items],
                  right: ['A'],
                  wrong: [],
                },
              ],
            },
          ],
        },
      ],
    });

    const text = body(write(pkg));
    expect(text).toContain('duration="00:00:05"');
    expect(text).toContain('duration="01:02:00"');
    expect(text).toContain('duration="00:00:01.5000000"');
    expect(text).toContain('duration="1.00:00:00"');
    expect(text.match(/ duration="/g)).toHaveLength(4);
  });
});

describe('structure details', () => {
  it('writes an empty params container and self-closes empty elements', () => {
    const text = body(write(read('<package name="P" />')));
    expect(text).toContain(' />');

    const question = body(
      write(
        read(
          '<package><rounds><round name="R"><themes><theme name="T"><questions>' +
            '<question price="100"><script /><params /><right /></question>' +
            '</questions></theme></themes></round></rounds></package>',
        ),
      ),
    );
    expect(question).toContain('<params />');
    // C02 synthesizes one empty right answer for a question without `right`
    // (content-xml.md §12 item 8), so `right` is never empty here.
    expect(question).toContain('<right><answer /></right>');
  });

  it('always writes item placement for audio and omits the default for other types', () => {
    const audio: ContentItem = {
      ...textItem('a.mp3'),
      type: 'audio',
      isRef: true,
      placement: 'background',
    };
    const screen: ContentItem = { ...textItem('v'), type: 'video', placement: 'screen' };
    const replic: ContentItem = { ...textItem('r'), placement: 'replic' };
    const pkg = basePackage({
      rounds: [
        {
          id: 'n2',
          name: 'R',
          type: 'standart',
          info: emptyInfo(),
          themes: [
            {
              id: 'n3',
              name: 'T',
              info: emptyInfo(),
              questions: [
                {
                  id: 'n4',
                  price: 100,
                  type: '',
                  info: emptyInfo(),
                  script: null,
                  params: [
                    {
                      name: 'question',
                      isRef: false,
                      kind: 'content',
                      items: [audio, screen, replic],
                    },
                  ],
                  right: ['A'],
                  wrong: [],
                },
              ],
            },
          ],
        },
      ],
    });

    const text = body(write(pkg));
    expect(text).toContain('<item type="audio" isRef="True" placement="background">a.mp3</item>');
    expect(text).toContain('<item type="video">v</item>');
    expect(text).toContain('<item placement="replic">r</item>');
  });

  it('rejects file hashes that are not ordinal-sorted', () => {
    expect(() =>
      write(basePackage({}), [
        { key: 'Images/b.png', sha256: 'B' },
        { key: 'Images/a.png', sha256: 'A' },
      ]),
    ).toThrow(/sorted by key/);
  });
});

/**
 * SIPackages at pin 5bf9de6 skips the node right after `</global>`
 * (GlobalData.cs:55-59, Package.cs:301-326). A whitespace text node before
 * `info` absorbs that extra read; this keeps SIGame/SIQuester from losing
 * `package.info` (docs/research/oracle-info.md §4, R-ORACLE-INFO-FIX).
 */
describe('separator between </global> and <info> (R-ORACLE-INFO-FIX)', () => {
  const author = {
    id: 'a1',
    name: 'Имя',
    secondName: '',
    surname: '',
    country: '',
    city: '',
  };

  /** Global authors, the credit block and one ordinary round with typed questions. */
  function creditPackage(): Package {
    const question = (id: string, price: number, type: string, text: string) => ({
      id,
      price,
      type,
      info: emptyInfo(),
      script: null,
      params: [
        { name: 'question', isRef: false, kind: 'content' as const, items: [textItem(text)] },
      ],
      right: ['Ответ'],
      wrong: [],
    });
    return basePackage({
      global: { authors: [author], sources: [] },
      info: {
        authors: [],
        sources: [],
        comments: 'Сделано в Siqraft',
        showmanComments: '',
      },
      rounds: [
        {
          id: 'n2',
          name: 'Раунд',
          type: 'standart',
          info: emptyInfo(),
          themes: [
            {
              id: 'n3',
              name: 'Тема',
              info: emptyInfo(),
              questions: [
                question('n4', 100, 'stake', 'Ставка'),
                question('n5', 200, 'noRisk', 'Без риска'),
              ],
            },
          ],
        },
      ],
    });
  }

  it('inserts exactly one CRLF between </global> and <info> without media', () => {
    const text = body(write(creditPackage()));
    expect(text.match(/<\/global>\r\n<info>/g)).toHaveLength(1);
    // Nothing else contains a line break: the rest of the bytes are unchanged.
    expect(text.match(/\r\n/g)).toHaveLength(1);
    expect(text).toContain('<question price="100" type="stake">');
    expect(text).toContain('<question price="200" type="noRisk">');
    expect(text).not.toContain('<script');
  });

  it('keeps global + files + info byte for byte without a separator', () => {
    const text = body(
      write(
        basePackage({
          global: { authors: [author], sources: [] },
          info: {
            authors: [],
            sources: [],
            comments: 'Комментарий',
            showmanComments: '',
          },
        }),
        [{ key: 'Images/pic.png', sha256: 'AABBCC' }],
      ),
    );
    expect(text).toContain(
      '</global><files><file name="Images/pic.png" hash="AABBCC" /></files>' +
        '<info><comments>Комментарий</comments></info>',
    );
    expect(text).not.toContain('\r\n');
  });

  it('does not insert a separator without global or without info', () => {
    const infoOnly = body(
      write(
        basePackage({
          info: {
            authors: [],
            sources: [],
            comments: 'Комментарий',
            showmanComments: '',
          },
        }),
      ),
    );
    expect(infoOnly).toContain('<info><comments>Комментарий</comments></info>');
    expect(infoOnly).not.toContain('</global>');
    expect(infoOnly).not.toContain('\r\n');

    const globalOnly = body(write(basePackage({ global: { authors: [author], sources: [] } })));
    expect(globalOnly).toContain('</global></package>');
    expect(globalOnly).not.toContain('\r\n');
  });
});
