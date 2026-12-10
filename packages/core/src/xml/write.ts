import { encodeUtf8 } from '../container/utf8.js';
import {
  defaultPlacement,
  type ContentItem,
  type Info,
  type Package,
  type Param,
  type Question,
} from '../model/index.js';
import { writeError, type SiqWriteError } from './errors.js';

/**
 * One `<files>` entry: the media key (`<Category>/<name>`) and its SHA-256 hex.
 * C06 computes and ordinal-sorts the list; this writer only serializes it
 * between `global` and `info` (docs/format/content-xml.md §3, §12 item 1).
 */
export interface FileHash {
  readonly key: string;
  readonly sha256: string;
}

export interface WriteXmlOptions {
  readonly fileHashes: ReadonlyArray<FileHash>;
}

const XML_DECLARATION = '<?xml version="1.0" encoding="utf-8"?>';
const PACKAGE_NAMESPACE = 'https://github.com/VladimirKhil/SI/blob/master/assets/siq_5.xsd';
const UTF8_BOM = [0xef, 0xbb, 0xbf] as const;

/**
 * `XmlWriter.Create` without settings writes UTF-8 with a BOM, the declaration
 * above, no indentation, and `\r\n` for line breaks inside element text
 * (docs/format/content-xml.md §7, §12 item 1). Attribute line breaks and tabs
 * are character references, so they survive that normalization.
 *
 * Escaping mirrors dotnet/runtime `XmlEncodedRawTextWriter`:
 * `https://github.com/dotnet/runtime/blob/main/src/libraries/System.Private.Xml/src/System/Xml/Core/XmlEncodedRawTextWriter.cs`
 */
export function writeContentXml(pkg: Package, opts: WriteXmlOptions): Uint8Array {
  validateFileHashes(opts.fileHashes);

  const sink = new XmlSink();
  sink.raw(XML_DECLARATION);
  writePackage(sink, pkg, opts.fileHashes);

  const body = encodeUtf8(sink.finish());
  const bytes = new Uint8Array(UTF8_BOM.length + body.length);
  bytes.set(UTF8_BOM);
  bytes.set(body, UTF8_BOM.length);
  return bytes;
}

function validateFileHashes(fileHashes: ReadonlyArray<FileHash>): void {
  for (let index = 1; index < fileHashes.length; index += 1) {
    const previous = fileHashes[index - 1];
    const current = fileHashes[index];
    if (previous === undefined || current === undefined || !(previous.key < current.key)) {
      // The caller (C06) owns the ordering. Fail loudly instead of writing a
      // section the oracle would sort differently (docs/format/content-xml.md §3).
      throw new Error('fileHashes must be sorted by key in ordinal order without duplicates');
    }
  }
}

type Attribute = readonly [name: string, value: string, path: string];

class XmlSink {
  private readonly parts: string[] = [];
  private readonly open: { readonly name: string; readonly startIndex: number }[] = [];

  raw(text: string): void {
    this.parts.push(text);
  }

  start(name: string, attributes: readonly Attribute[] = []): void {
    let tag = `<${name}`;
    for (const [attribute, value, path] of attributes) {
      tag += ` ${attribute}="${escapeAttribute(value, path)}"`;
    }
    this.parts.push(`${tag}>`);
    this.open.push({ name, startIndex: this.parts.length - 1 });
  }

  end(): void {
    const element = this.open.pop();
    if (element === undefined) {
      throw new Error('Unbalanced XML sink');
    }
    if (this.parts.length === element.startIndex + 1) {
      // `XmlWriter` self-closes an element that received no content: `<x />`.
      const tag = this.parts[element.startIndex];
      if (tag !== undefined) {
        this.parts[element.startIndex] = `${tag.slice(0, -1)} />`;
      }
      return;
    }
    this.parts.push(`</${element.name}>`);
  }

  text(value: string, path: string): void {
    this.parts.push(escapeText(value, path));
  }

  finish(): string {
    if (this.open.length > 0) {
      throw new Error('Unbalanced XML sink');
    }
    return this.parts.join('');
  }
}

function element(
  sink: XmlSink,
  name: string,
  attributes: readonly Attribute[],
  value: string,
  path: string,
): void {
  sink.start(name, attributes);
  if (value !== '') {
    sink.text(value, path);
  }
  sink.end();
}

function writePackage(sink: XmlSink, pkg: Package, fileHashes: ReadonlyArray<FileHash>): void {
  const attributes: Attribute[] = [
    ['name', pkg.name, '@name'],
    ['version', '5', '@version'],
  ];
  addIfPresent(attributes, 'id', pkg.packageId, '@id');
  addIfPresent(attributes, 'restriction', pkg.restriction, '@restriction');
  addIfPresent(attributes, 'date', pkg.date, '@date');
  addIfPresent(attributes, 'publisher', pkg.publisher, '@publisher');
  addIfPresent(attributes, 'contactUri', pkg.contactUri, '@contactUri');
  if (pkg.difficulty > 0) {
    attributes.push(['difficulty', String(pkg.difficulty), '@difficulty']);
  }
  addIfPresent(attributes, 'logo', pkg.logo, '@logo');
  addIfPresent(attributes, 'language', pkg.language, '@language');
  attributes.push(['xmlns', PACKAGE_NAMESPACE, '@xmlns']);

  sink.start('package', attributes);

  if (pkg.tags.length > 0) {
    sink.start('tags');
    pkg.tags.forEach((tag, index) => element(sink, 'tag', [], tag, `tags[${index}]`));
    sink.end();
  }

  const { authors, sources } = pkg.global;
  const hasGlobal = authors.length > 0 || sources.length > 0;
  if (hasGlobal) {
    sink.start('global');

    if (authors.length > 0) {
      sink.start('Authors');
      authors.forEach((author, index) => {
        const base = `global.authors[${index}]`;
        sink.start('Author', [['id', author.id, `${base}@id`]]);
        element(sink, 'Name', [], author.name, `${base}.name`);
        element(sink, 'SecondName', [], author.secondName, `${base}.secondName`);
        element(sink, 'Surname', [], author.surname, `${base}.surname`);
        element(sink, 'Country', [], author.country, `${base}.country`);
        element(sink, 'City', [], author.city, `${base}.city`);
        sink.end();
      });
      sink.end();
    }

    if (sources.length > 0) {
      sink.start('Sources');
      sources.forEach((source, index) => {
        const base = `global.sources[${index}]`;
        sink.start('Source', [['id', source.id, `${base}@id`]]);
        element(sink, 'Author', [], source.author, `${base}.author`);
        element(sink, 'Title', [], source.title, `${base}.title`);
        element(sink, 'Year', [], String(source.year), `${base}.year`);
        element(sink, 'Publish', [], source.publish, `${base}.publish`);
        element(sink, 'City', [], source.city, `${base}.city`);
        sink.end();
      });
      sink.end();
    }

    sink.end();
  }

  if (fileHashes.length > 0) {
    sink.start('files');
    fileHashes.forEach((file, index) => {
      element(
        sink,
        'file',
        [
          ['name', file.key, `files[${index}]@name`],
          ['hash', file.sha256, `files[${index}]@hash`],
        ],
        '',
        `files[${index}]`,
      );
    });
    sink.end();
  } else if (hasGlobal && hasInfoContent(pkg.info)) {
    // SIPackages at pin 5bf9de6 reads one extra node after `</global>`
    // (GlobalData.cs:55-59) and Package.ReadXml does not reset its `read` flag
    // (Package.cs:301-326), so the element right after `</global>` is skipped.
    // For a package with global authors and `info` but no `files`, SIGame and
    // SIQuester would lose the whole `package.info`. One whitespace text node
    // absorbs that extra read; `xs:all` allows it and SIPackages ignores it.
    // See docs/research/oracle-info.md §4 (R-ORACLE-INFO-FIX).
    sink.raw('\r\n');
  }

  writeInfo(sink, pkg.info, '');

  if (pkg.rounds.length > 0) {
    sink.start('rounds');
    pkg.rounds.forEach((round, index) => {
      const path = `r${index + 1}`;
      const roundAttributes: Attribute[] = [['name', round.name, `${path}@name`]];
      if (round.type !== 'standart') {
        roundAttributes.push(['type', round.type, `${path}@type`]);
      }
      sink.start('round', roundAttributes);
      writeInfo(sink, round.info, `${path}.`);
      if (round.themes.length > 0) {
        sink.start('themes');
        round.themes.forEach((theme, themeIndex) => {
          const themePath = `${path}.t${themeIndex + 1}`;
          sink.start('theme', [['name', theme.name, `${themePath}@name`]]);
          writeInfo(sink, theme.info, `${themePath}.`);
          if (theme.questions.length > 0) {
            sink.start('questions');
            theme.questions.forEach((question, questionIndex) => {
              writeQuestion(sink, question, `${themePath}.q${questionIndex + 1}`);
            });
            sink.end();
          }
          sink.end();
        });
        sink.end();
      }
      sink.end();
    });
    sink.end();
  }

  sink.end();
}

function addIfPresent(attributes: Attribute[], name: string, value: string, path: string): void {
  if (value !== '') {
    attributes.push([name, value, path]);
  }
}

/**
 * True when `writeInfo` would emit an `<info>` element. Shared with the
 * `</global>` separator decision so both agree on emptiness.
 */
function hasInfoContent(info: Info): boolean {
  return (
    info.authors.length > 0 ||
    info.sources.length > 0 ||
    info.comments.length > 0 ||
    info.showmanComments.length > 0
  );
}

function writeInfo(sink: XmlSink, info: Info, prefix: string): void {
  if (!hasInfoContent(info)) {
    return;
  }

  sink.start('info');

  const anyAuthors = info.authors.length > 0;
  const anySources = info.sources.length > 0;
  const anyComments = info.comments.length > 0;
  const anyShowmanComments = info.showmanComments.length > 0;

  if (anyAuthors) {
    sink.start('authors');
    info.authors.forEach((author, index) =>
      element(sink, 'author', [], author, `${prefix}info.authors[${index}]`),
    );
    sink.end();
  }

  if (anySources) {
    sink.start('sources');
    info.sources.forEach((source, index) =>
      element(sink, 'source', [], source, `${prefix}info.sources[${index}]`),
    );
    sink.end();
  }

  if (anyComments) {
    element(sink, 'comments', [], info.comments, `${prefix}info.comments`);
  }

  if (anyShowmanComments) {
    element(sink, 'showmanComments', [], info.showmanComments, `${prefix}info.showmanComments`);
  }

  sink.end();
}

function writeQuestion(sink: XmlSink, question: Question, path: string): void {
  const attributes: Attribute[] = [['price', String(question.price), `${path}@price`]];
  if (question.type !== '') {
    attributes.push(['type', question.type, `${path}@type`]);
  }

  sink.start('question', attributes);
  writeInfo(sink, question.info, `${path}.`);

  if (question.script !== null) {
    sink.start('script');
    question.script.forEach((step, index) => {
      const stepPath = `${path}.script.steps[${index}]`;
      // Step.cs:14: `showContent` is the default type and is not written.
      const stepAttributes: Attribute[] =
        step.type === 'showContent' ? [] : [['type', step.type, `${stepPath}@type`]];
      sink.start('step', stepAttributes);
      writeParams(sink, step.params, stepPath);
      sink.end();
    });
    sink.end();
  }

  // Question.cs:257-262: the `params` container is always written, even empty.
  sink.start('params');
  writeParams(sink, question.params, path);
  sink.end();

  // Question.cs:264-271: `right` is always written.
  sink.start('right');
  question.right.forEach((answer, index) =>
    element(sink, 'answer', [], answer, `${path}.right[${index}]`),
  );
  sink.end();

  if (question.wrong.length > 0) {
    sink.start('wrong');
    question.wrong.forEach((answer, index) =>
      element(sink, 'answer', [], answer, `${path}.wrong[${index}]`),
    );
    sink.end();
  }

  sink.end();
}

function writeParams(sink: XmlSink, params: readonly Param[], parentPath: string): void {
  params.forEach((param, index) => writeParam(sink, param, `${parentPath}.params[${index}]`));
}

function writeParam(sink: XmlSink, param: Param, path: string): void {
  const attributes: Attribute[] = [['name', param.name, `${path}@name`]];
  if (param.kind !== 'simple') {
    attributes.push(['type', param.kind, `${path}@type`]);
  }
  if (param.isRef) {
    attributes.push(['isRef', 'True', `${path}@isRef`]);
  }

  sink.start('param', attributes);

  if (param.isRef) {
    // StepParameter.cs:311-315: a ref parameter stores text only.
    if (param.kind === 'simple' && param.value !== '') {
      sink.text(param.value, `${path}.value`);
    }
  } else {
    switch (param.kind) {
      case 'simple':
        if (param.value !== '') {
          sink.text(param.value, `${path}.value`);
        }
        break;
      case 'content':
        param.items.forEach((item, index) => writeItem(sink, item, `${path}.items[${index}]`));
        break;
      case 'group':
        writeParams(sink, param.params, path);
        break;
      case 'numberSet':
        element(
          sink,
          'numberSet',
          [
            ['minimum', String(param.minimum), `${path}.numberSet@minimum`],
            ['maximum', String(param.maximum), `${path}.numberSet@maximum`],
            ['step', String(param.step), `${path}.numberSet@step`],
          ],
          '',
          `${path}.numberSet`,
        );
        break;
    }
  }

  sink.end();
}

function writeItem(sink: XmlSink, item: ContentItem, path: string): void {
  const attributes: Attribute[] = [];
  if (item.type !== 'text') {
    attributes.push(['type', item.type, `${path}@type`]);
  }
  if (item.isRef) {
    attributes.push(['isRef', 'True', `${path}@isRef`]);
  }
  // ContentItem.cs:234-241: audio always states its placement; other types only
  // when the value differs from the default.
  if (item.placement !== defaultPlacement(item.type) || item.type === 'audio') {
    attributes.push(['placement', item.placement, `${path}@placement`]);
  }
  if (item.durationMs !== 0) {
    attributes.push(['duration', formatTimeSpan(item.durationMs), `${path}@duration`]);
  }
  if (!item.waitForFinish) {
    attributes.push(['waitForFinish', 'False', `${path}@waitForFinish`]);
  }

  element(sink, 'item', attributes, item.value, `${path}.value`);
}

const MILLISECONDS_PER_DAY = 86_400_000;
const MILLISECONDS_PER_HOUR = 3_600_000;
const MILLISECONDS_PER_MINUTE = 60_000;
const MILLISECONDS_PER_SECOND = 1_000;

/**
 * `TimeSpan.ToString()` uses the constant `c` format:
 * `[-][d.]hh:mm:ss[.fffffff]`. The fractional part is seven digits and is only
 * present for a non-zero fraction (docs/format/content-xml.md §7).
 */
export function formatTimeSpan(milliseconds: number): string {
  const negative = milliseconds < 0;
  let remainder = Math.abs(Math.trunc(milliseconds));

  const days = Math.floor(remainder / MILLISECONDS_PER_DAY);
  remainder -= days * MILLISECONDS_PER_DAY;
  const hours = Math.floor(remainder / MILLISECONDS_PER_HOUR);
  remainder -= hours * MILLISECONDS_PER_HOUR;
  const minutes = Math.floor(remainder / MILLISECONDS_PER_MINUTE);
  remainder -= minutes * MILLISECONDS_PER_MINUTE;
  const seconds = Math.floor(remainder / MILLISECONDS_PER_SECOND);
  const fraction = remainder - seconds * MILLISECONDS_PER_SECOND;

  let result = `${negative ? '-' : ''}${days > 0 ? `${days}.` : ''}`;
  result += `${pad2(hours)}:${pad2(minutes)}:${pad2(seconds)}`;
  if (fraction !== 0) {
    // One millisecond is 10,000 ticks out of the seven-digit fraction.
    result += `.${String(fraction * 10_000).padStart(7, '0')}`;
  }
  return result;
}

function pad2(value: number): string {
  return String(value).padStart(2, '0');
}

function isInvalidXmlChar(codePoint: number): boolean {
  return !(
    codePoint === 0x09 ||
    codePoint === 0x0a ||
    codePoint === 0x0d ||
    (codePoint >= 0x20 && codePoint <= 0xd7ff) ||
    (codePoint >= 0xe000 && codePoint <= 0xfffd) ||
    (codePoint >= 0x10000 && codePoint <= 0x10ffff)
  );
}

function invalidCharacter(codePoint: number, path: string): SiqWriteError {
  const hex = codePoint.toString(16).toUpperCase().padStart(4, '0');
  return writeError('siq.invalidXmlChar', `Invalid XML 1.0 character U+${hex} at ${path}`, path);
}

/** Text escaping: `&`, `<`, `>`; line breaks become `\r\n` (NewLineHandling.Replace). */
function escapeText(value: string, path: string): string {
  const normalized = value.replace(/\r\n?/g, '\n');
  let result = '';
  for (const char of normalized) {
    const codePoint = char.codePointAt(0) ?? 0;
    if (isInvalidXmlChar(codePoint)) {
      throw invalidCharacter(codePoint, path);
    }
    switch (char) {
      case '&':
        result += '&amp;';
        break;
      case '<':
        result += '&lt;';
        break;
      case '>':
        result += '&gt;';
        break;
      case '\n':
        result += '\r\n';
        break;
      default:
        result += char;
    }
  }
  return result;
}

/** Attribute escaping: `&`, `<`, `>`, `"`, and `&#x9;`/`&#xA;`/`&#xD;` references. */
function escapeAttribute(value: string, path: string): string {
  let result = '';
  for (const char of value) {
    const codePoint = char.codePointAt(0) ?? 0;
    if (isInvalidXmlChar(codePoint)) {
      throw invalidCharacter(codePoint, path);
    }
    switch (char) {
      case '&':
        result += '&amp;';
        break;
      case '<':
        result += '&lt;';
        break;
      case '>':
        result += '&gt;';
        break;
      case '"':
        result += '&quot;';
        break;
      case '\t':
        result += '&#x9;';
        break;
      case '\n':
        result += '&#xA;';
        break;
      case '\r':
        result += '&#xD;';
        break;
      default:
        result += char;
    }
  }
  return result;
}
