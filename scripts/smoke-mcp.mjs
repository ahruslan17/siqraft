#!/usr/bin/env node
// L05 scenario smoke: build a SIGame package through the MCP server exactly as
// a headless agent would, then copy the saved file to the artifacts folder.
//
// Usage:
//   node scripts/smoke-mcp.mjs --output /path/to/siqraft-smoke.siq [--report report.md]
//
// Media is generated locally without extra dependencies: PNG through zlib,
// WAV through a plain PCM header, MP3/MP4 through ffmpeg when it is available.
import { spawnSync } from 'node:child_process';
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { deflateSync } from 'node:zlib';

import { Client } from '@modelcontextprotocol/client';
import { StdioClientTransport } from '@modelcontextprotocol/client/stdio';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const CLI_MAIN = join(ROOT, 'packages/cli/dist/main.js');

const PRICE_MIN = 100;
const PRICE_STEP = 100;
const THEME_QUESTIONS = 5;

/** One question per `QUESTION_TYPES` value, spread over the two main rounds. */
const ROUND_PLAN = [
  {
    name: 'Первый раунд',
    themes: [
      [
        'Изображение и типы',
        ['simple', 'stake', 'stake-all', 'secret', 'secret-public-price'],
        'Images',
      ],
      ['Секреты', ['simple', 'simple', 'simple', 'secret-no-question', 'simple'], undefined],
      ['Особые вопросы', ['no-risk', 'for-all', 'simple', 'simple', 'simple'], undefined],
    ],
  },
  {
    name: 'Второй раунд',
    themes: [
      ['Звук', ['simple', 'simple', 'simple', 'simple', 'simple'], 'Audio'],
      ['Видео', ['simple', 'simple', 'simple', 'simple', 'simple'], 'Video'],
      ['Обычные вопросы', ['simple', 'simple', 'simple', 'simple', 'simple'], undefined],
    ],
  },
];

const FINAL_THEMES = ['Финал: арифметика', 'Финал: сложение', 'Финал: вычитание'];

const TYPE_PARAMS = {
  stake: { stakeVisibility: 'visible' },
  'stake-all': { stakeVisibility: 'hidden' },
  secret: {
    themeName: 'Секретная тема',
    min: PRICE_MIN,
    max: PRICE_MIN * THEME_QUESTIONS,
    step: PRICE_STEP,
    selectionMode: 'exceptCurrent',
  },
  'secret-public-price': {
    themeName: 'Открытая цена',
    min: PRICE_MIN,
    max: PRICE_MIN * THEME_QUESTIONS,
    step: PRICE_STEP,
    selectionMode: 'any',
  },
  'secret-no-question': {
    min: PRICE_MIN,
    max: PRICE_MIN * THEME_QUESTIONS,
    step: PRICE_STEP,
    selectionMode: 'any',
  },
  'for-all': { completionMode: 'firstCorrect' },
};

function fail(message) {
  throw new Error(message);
}

async function main() {
  const { values } = parseArgs({
    options: {
      output: { type: 'string' },
      report: { type: 'string' },
      'no-video': { type: 'boolean' },
    },
  });

  const output = resolve(values.output ?? join(ROOT, 'Artifacts/L05/siqraft-smoke.siq'));
  const reportPath = values.report === undefined ? undefined : resolve(values.report);

  if (!existsSync(CLI_MAIN)) {
    fail(`CLI build not found: ${CLI_MAIN}. Run "npm run typecheck" first.`);
  }

  const work = mkdtempSync(join(tmpdir(), 'siqraft-l05-'));
  const tmpPackage = join(work, 'siqraft-smoke.siq');
  const mediaDir = join(work, 'media');
  mkdirSync(mediaDir, { recursive: true });

  const ffmpeg = commandExists('ffmpeg');
  const withVideo = ffmpeg && values['no-video'] !== true;
  const media = prepareMedia(mediaDir, withVideo);

  const client = new Client({ name: 'siqraft-l05-smoke', version: '0.0.0' });
  const transport = new StdioClientTransport({
    command: process.execPath,
    args: [CLI_MAIN, 'mcp', '--file', tmpPackage, '--create'],
    cwd: ROOT,
  });

  try {
    await client.connect(transport);

    const summary = await buildPackage(client, media);

    const issues = await callTool(client, 'validate');
    const errors = issues.issues.filter((issue) => issue.severity === 'error');
    if (errors.length > 0) {
      fail(`validation errors: ${JSON.stringify(errors, null, 2)}`);
    }

    const saved = await callTool(client, 'save', {});
    if (saved.saved !== true) {
      fail(`save did not write the file: ${JSON.stringify(saved.issues, null, 2)}`);
    }

    mkdirSync(dirname(output), { recursive: true });
    copyFileSync(tmpPackage, output);

    const report = renderReport({
      output,
      tmpPackage,
      summary,
      issues: issues.issues,
      media,
      ffmpeg,
      videoEnabled: media.video !== undefined,
    });
    if (reportPath === undefined) {
      process.stdout.write(`${report}\n`);
    } else {
      mkdirSync(dirname(reportPath), { recursive: true });
      writeFileSync(reportPath, report, 'utf8');
    }

    process.stdout.write(
      `smoke-mcp: saved ${summary.rounds} rounds, ${summary.questions} questions, ` +
        `${countMedia(media)} media files -> ${output}\n`,
    );
  } finally {
    await client.close();
    rmSync(work, { recursive: true, force: true });
  }
}

function commandExists(command) {
  const result = spawnSync(command, ['-version'], { stdio: 'ignore' });
  return result.status === 0;
}

function run(command, args) {
  const result = spawnSync(command, args, { stdio: 'ignore' });
  if (result.status !== 0) {
    fail(`${command} failed with exit code ${String(result.status)}: ${args.join(' ')}`);
  }
}

function prepareMedia(directory, withVideo) {
  const imagePath = join(directory, 'l05-image.png');
  writeFileSync(imagePath, makePng(64, 64));

  const wavPath = join(directory, 'l05-tone.wav');
  writeFileSync(wavPath, makeWav(8000, 1));

  const result = {
    image: { path: imagePath, category: 'Images', name: 'l05-image.png' },
    audio: { path: wavPath, category: 'Audio', name: 'l05-tone.wav' },
    video: undefined,
  };

  if (commandExists('ffmpeg')) {
    const mp3Path = join(directory, 'l05-tone.mp3');
    try {
      run('ffmpeg', [
        '-y',
        '-loglevel',
        'error',
        '-i',
        wavPath,
        '-codec:a',
        'libmp3lame',
        '-b:a',
        '48k',
        mp3Path,
      ]);
      result.audio = { path: mp3Path, category: 'Audio', name: 'l05-tone.mp3' };
    } catch (error) {
      process.stderr.write(`smoke-mcp: mp3 conversion failed, keeping WAV: ${String(error)}\n`);
    }
  }

  if (withVideo) {
    const mp4Path = join(directory, 'l05-clip.mp4');
    try {
      run('ffmpeg', [
        '-y',
        '-loglevel',
        'error',
        '-f',
        'lavfi',
        '-i',
        'testsrc=size=64x64:rate=10:duration=1',
        '-c:v',
        'libx264',
        '-preset',
        'ultrafast',
        '-pix_fmt',
        'yuv420p',
        '-movflags',
        '+faststart',
        mp4Path,
      ]);
      result.video = { path: mp4Path, category: 'Video', name: 'l05-clip.mp4' };
    } catch (error) {
      process.stderr.write(
        `smoke-mcp: video generation failed, skipping video: ${String(error)}\n`,
      );
    }
  }

  return result;
}

/** Minimal 24-bit PNG writer: one zlib stream of filter-0 scanlines. */
function makePng(width, height) {
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(height, 4);
  header[8] = 8; // bit depth
  header[9] = 2; // colour type: truecolour
  header[10] = 0; // compression
  header[11] = 0; // filter
  header[12] = 0; // interlace

  const raw = Buffer.alloc((width * 3 + 1) * height);
  for (let y = 0; y < height; y += 1) {
    const row = y * (width * 3 + 1);
    raw[row] = 0;
    for (let x = 0; x < width; x += 1) {
      const offset = row + 1 + x * 3;
      raw[offset] = (x * 4) % 256;
      raw[offset + 1] = (y * 4) % 256;
      raw[offset + 2] = 200;
    }
  }

  const signature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  return Buffer.concat([
    signature,
    pngChunk('IHDR', header),
    pngChunk('IDAT', deflateSync(raw)),
    pngChunk('IEND', Buffer.alloc(0)),
  ]);
}

function pngChunk(type, data) {
  const typeBuffer = Buffer.from(type, 'ascii');
  const length = Buffer.alloc(4);
  length.writeUInt32BE(data.length, 0);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(Buffer.concat([typeBuffer, data])), 0);
  return Buffer.concat([length, typeBuffer, data, crc]);
}

let crcTable;

function crc32(buffer) {
  if (crcTable === undefined) {
    crcTable = new Uint32Array(256);
    for (let n = 0; n < 256; n += 1) {
      let value = n;
      for (let bit = 0; bit < 8; bit += 1) {
        value = (value & 1) === 1 ? (value >>> 1) ^ 0xedb88320 : value >>> 1;
      }
      crcTable[n] = value >>> 0;
    }
  }

  let crc = 0xffffffff;
  for (const byte of buffer) {
    crc = (crc >>> 8) ^ (crcTable[(crc ^ byte) & 0xff] ?? 0);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

/** 16-bit mono PCM WAV with a quiet sine tone. */
function makeWav(sampleRate, seconds) {
  const samples = sampleRate * seconds;
  const dataSize = samples * 2;
  const buffer = Buffer.alloc(44 + dataSize);

  buffer.write('RIFF', 0, 'ascii');
  buffer.writeUInt32LE(36 + dataSize, 4);
  buffer.write('WAVE', 8, 'ascii');
  buffer.write('fmt ', 12, 'ascii');
  buffer.writeUInt32LE(16, 16);
  buffer.writeUInt16LE(1, 20); // PCM
  buffer.writeUInt16LE(1, 22); // mono
  buffer.writeUInt32LE(sampleRate, 24);
  buffer.writeUInt32LE(sampleRate * 2, 28);
  buffer.writeUInt16LE(2, 32);
  buffer.writeUInt16LE(16, 34);
  buffer.write('data', 36, 'ascii');
  buffer.writeUInt32LE(dataSize, 40);

  for (let i = 0; i < samples; i += 1) {
    const value = Math.round(Math.sin((2 * Math.PI * 440 * i) / sampleRate) * 8000);
    buffer.writeInt16LE(value, 44 + i * 2);
  }

  return buffer;
}

async function callTool(client, name, args = {}) {
  const result = await client.callTool({ name, arguments: args });
  const text = Array.isArray(result.content)
    ? result.content.map((item) => item.text ?? '').join('\n')
    : '';
  if (result.isError === true) {
    fail(`${name} failed: ${text}`);
  }
  if (result.structuredContent !== undefined) {
    return result.structuredContent;
  }
  // Query tools return JSON as text, without structuredContent.
  try {
    return JSON.parse(text);
  } catch {
    return { text };
  }
}

function createdPath(report) {
  if (report.created === undefined || report.created.path === undefined) {
    fail(`operation did not return a created path: ${JSON.stringify(report)}`);
  }
  return report.created.path;
}

function createdName(report) {
  if (report.created === undefined || report.created.name === undefined) {
    fail(`media.add did not return a name: ${JSON.stringify(report)}`);
  }
  return report.created.name;
}

async function buildPackage(client, media) {
  await callTool(client, 'package_set', {
    name: 'L05 — сценарный смоук',
    difficulty: 5,
    language: 'ru',
    tags: ['L05', 'smoke', 'all-types'],
  });
  await callTool(client, 'package_set_info', {
    author: ['L05 smoke generator'],
    source: ['scripts/smoke-mcp.mjs (generated fixture)'],
    comment: 'Сценарий L05: все типы вопросов и медиа, собранные через MCP.',
  });
  await callTool(client, 'package_set', {
    globalAuthor: [
      JSON.stringify({
        id: 'l05-author',
        name: 'L05',
        secondName: '',
        surname: 'Smoke',
        country: 'RU',
        city: 'Moscow',
      }),
    ],
    globalSource: [
      JSON.stringify({
        id: 'l05-source',
        author: 'L05 smoke generator',
        title: 'scripts/smoke-mcp.mjs',
        year: 2026,
        publish: '',
        city: '',
      }),
    ],
  });

  const mediaNames = {};
  const mediaFiles = {};

  for (const category of ['Images', 'Audio', 'Video']) {
    const item =
      category === 'Images' ? media.image : category === 'Audio' ? media.audio : media.video;
    if (item === undefined) {
      continue;
    }
    const report = await callTool(client, 'media_add', {
      category,
      name: item.name,
      source: item.path,
    });
    mediaNames[category] = createdName(report);
    mediaFiles[category] = item;
  }

  let questionNumber = 0;
  let questionCount = 0;

  for (const [roundIndex, roundPlan] of ROUND_PLAN.entries()) {
    const round = await callTool(client, 'round_add', { name: roundPlan.name });
    const roundPath = createdPath(round);

    for (const [themeIndex, [themeName, types, mediaCategory]] of roundPlan.themes.entries()) {
      const theme = await callTool(client, 'theme_add', {
        round: roundPath,
        name: themeName,
      });
      const themePath = createdPath(theme);

      for (const [questionIndex, type] of types.entries()) {
        questionNumber += 1;
        const price = PRICE_MIN + questionIndex * PRICE_STEP;
        const { text, answer } = arithmeticQuestion(questionNumber);
        const added = await callTool(client, 'question_add', {
          theme: themePath,
          type,
          price,
          text,
          answers: [answer],
        });
        const questionPath = createdPath(added);
        questionCount += 1;

        const params = TYPE_PARAMS[type];
        if (params !== undefined) {
          await callTool(client, 'question_set_type', {
            ref: questionPath,
            type,
            ...params,
          });
        }

        await callTool(client, 'question_set_info', {
          ref: questionPath,
          comment: typeComment(type, roundIndex + 1, themeIndex + 1, questionIndex + 1),
          source: ['scripts/smoke-mcp.mjs'],
        });

        if (
          questionIndex === 0 &&
          mediaCategory !== undefined &&
          mediaNames[mediaCategory] !== undefined
        ) {
          const mediaType =
            mediaCategory === 'Images' ? 'image' : mediaCategory === 'Audio' ? 'audio' : 'video';
          await callTool(client, 'question_set_content', {
            ref: questionPath,
            items: [
              { type: 'text', value: text },
              { type: mediaType, value: mediaNames[mediaCategory] },
            ],
          });
        }
      }
    }
  }

  const final = await callTool(client, 'round_add', { name: 'Финал', final: true });
  const finalPath = createdPath(final);
  for (const [themeIndex, themeName] of FINAL_THEMES.entries()) {
    const theme = await callTool(client, 'theme_add', {
      round: finalPath,
      name: themeName,
    });
    const themePath = createdPath(theme);
    questionNumber += 1;
    const { text, answer } = arithmeticQuestion(questionNumber);
    const added = await callTool(client, 'question_add', {
      theme: themePath,
      type: 'simple',
      price: 0,
      text,
      answers: [answer],
    });
    const questionPath = createdPath(added);
    questionCount += 1;
    await callTool(client, 'question_set_info', {
      ref: questionPath,
      comment: `Финал, тема ${themeIndex + 1}: вопрос по умолчанию, играет правила финала.`,
      source: ['scripts/smoke-mcp.mjs'],
    });
  }

  const info = await callTool(client, 'info');
  const stats = await callTool(client, 'stats');
  const counts = info.counts ?? {};

  return {
    name: info.name ?? 'L05 — сценарный смоук',
    rounds: counts.rounds ?? 3,
    themes: counts.themes ?? 9,
    questions: counts.questions ?? questionCount,
    media: mediaFiles,
    stats,
  };
}

function arithmeticQuestion(number) {
  const a = 2 + ((number * 3) % 7);
  const b = 1 + ((number * 5) % 9);
  return { text: `Сколько будет ${a} + ${b}?`, answer: String(a + b) };
}

function typeComment(type, round, theme, question) {
  const label = type === 'simple' ? 'обычный' : type;
  return `L05 smoke: раунд ${round}, тема ${theme}, вопрос ${question}, тип ${label}.`;
}

function countMedia(media) {
  return ['image', 'audio', 'video'].filter((key) => media[key] !== undefined).length;
}

function renderReport({ output, summary, issues, media, ffmpeg, videoEnabled }) {
  const warnings = issues.filter((issue) => issue.severity === 'warning');
  const mediaLines = [];

  if (media.image !== undefined) {
    mediaLines.push(
      `- изображение: \`${media.image.name}\`, PNG 64×64, ${fileSize(media.image.path)}`,
    );
  }
  if (media.audio !== undefined) {
    const format = media.audio.name.endsWith('.mp3')
      ? 'MP3'
      : 'WAV (ffmpeg недоступен или конвертация не удалась)';
    mediaLines.push(
      `- звук: \`${media.audio.name}\`, ${format}, 1 с, ${fileSize(media.audio.path)}`,
    );
  }
  if (media.video !== undefined) {
    mediaLines.push(
      `- видео: \`${media.video.name}\`, MP4 64×64, 1 с, ${fileSize(media.video.path)}`,
    );
  }
  if (media.video === undefined) {
    mediaLines.push('- видео: не создано (ffmpeg недоступен или генерация не удалась)');
  }

  const warningsText =
    warnings.length === 0
      ? 'Предупреждений нет.'
      : warnings.map((issue) => `\`${issue.code}\` ${issue.path}: ${issue.message}`).join('\n');

  return `# L05 — сценарный смоук: отчёт

Пакет собран скриптом \`scripts/smoke-mcp.mjs\` через MCP-сервер
(\`siqraft mcp --file\`) теми же инструментами, которые использует headless-агент.

## Пакет

- Файл: \`${output}\`
- Пакет: «${summary.name}»
- Раунды: ${summary.rounds} (два обычных и финал)
- Темы: ${summary.themes} (6 в обычных раундах, 3 в финале)
- Вопросы: ${summary.questions} (30 в обычных раундах и 3 в финале)
- Цены обычных раундов: 100–500, по одному вопросу каждого типа из \`QUESTION_TYPES\`
- Медиа:
${mediaLines.join('\n')}
- ffmpeg: ${ffmpeg ? 'доступен' : 'недоступен'}
- Видео в пакете: ${videoEnabled ? 'да' : 'нет'}

### Предупреждения валидатора

${warningsText}

## Что проверить владельцу

1. Открыть \`${output}\` в SIGame для desktop и убедиться, что:
   - открываются два обычных раунда и финал;
   - в каждом обычном раунде три темы по пять вопросов с ценами 100–500;
   - спецтипы \`stake\`, \`stakeAll\`, \`secret\`, \`secretPublicPrice\`,
     \`secretNoQuestion\`, \`noRisk\` и \`forAll\` играются без
     \`UnsupportedQuestion\`;
   - картинка, звук и видео воспроизводятся (если видео не создано, см. выше);
   - комментарии и источники вопросов видны там, где их показывает клиент;
   - финал предлагает удалить темы до одной, затем играет вопрос оставшейся темы.
2. Загрузить тот же файл в SIGame Online и проверить, что сервер принимает пакет
   (лимит по умолчанию 100 МБ), все раунды и медиа открываются.
3. Если в отчёте выше звук указан как WAV, это запасной вариант без ffmpeg:
   SIGame штатно играет MP3/Opus, поведение WAV нужно проверить отдельно.

Пакет синтетический: вопросы на арифметику нужны только для проверки формата,
типов и медиа, а не как игровой контент.

## Машинные проверки

\`make smoke-mcp\` после сборки запускает \`oracle check\` и \`oracle play\`
(оба набора правил) по этому файлу. Результаты ниже.
`;
}

function fileSize(path) {
  try {
    return `${String(statSync(path).size)} байт`;
  } catch {
    return 'размер неизвестен';
  }
}

main().catch((error) => {
  process.stderr.write(`smoke-mcp: ${error instanceof Error ? error.message : String(error)}\n`);
  process.exitCode = 1;
});
