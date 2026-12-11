import {
  buildPreviewScenes,
  createEmptyPackage,
  createIdGenerator,
  emptyInfo,
  type ContentItem,
  type MediaCategory,
  type Package,
  type PreviewScene,
  type Question,
  type Round,
  type Theme,
} from '@siqraft/core';
import { describe, expect, it } from 'vitest';

import { toPackageJson } from '../backend/package-json.js';
import {
  previewNodeIssues,
  previewSceneWarnings,
  sceneNodeId,
  type PreviewWarningCode,
} from './warnings.js';

function content(overrides: Partial<ContentItem> = {}): ContentItem {
  return {
    type: 'text',
    value: 'Вопрос',
    isRef: false,
    placement: 'screen',
    durationMs: 0,
    waitForFinish: true,
    ...overrides,
  };
}

function question(id: string, overrides: Partial<Question> = {}): Question {
  return {
    id,
    price: 100,
    type: '',
    info: emptyInfo(),
    script: null,
    params: [
      {
        name: 'question',
        isRef: false,
        kind: 'content',
        items: [content()],
      },
    ],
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

function packageWith(
  rounds: readonly Round[],
  mediaNames: Partial<Record<MediaCategory, readonly string[]>> = {},
): Package {
  const base = createEmptyPackage(createIdGenerator(), 'Warnings');
  return {
    ...base,
    name: 'Warnings',
    rounds,
    media: {
      Images: (mediaNames.Images ?? []).map((name) => ({
        name,
        size: 1,
        data: () => Uint8Array.of(0),
      })),
      Audio: [],
      Video: [],
      Html: (mediaNames.Html ?? []).map((name) => ({
        name,
        size: 1,
        data: () => Uint8Array.of(0),
      })),
    },
  };
}

function sceneOf<K extends PreviewScene['kind']>(
  scenes: readonly PreviewScene[],
  kind: K,
): Extract<PreviewScene, { kind: K }> {
  const scene = scenes.find((candidate) => candidate.kind === kind);
  if (scene === undefined) {
    throw new Error(`No ${kind} scene`);
  }
  return scene as Extract<PreviewScene, { kind: K }>;
}

function codesOf(warnings: readonly { code: PreviewWarningCode }[]): PreviewWarningCode[] {
  return warnings.map((warning) => warning.code);
}

function warningPackage(): Package {
  return packageWith(
    [
      round('r1', 'Раунд', [
        theme('t1', 'Тема', [
          question('q1', {
            type: 'mystery',
            right: [''],
            params: [
              {
                name: 'question',
                isRef: false,
                kind: 'content',
                items: [
                  content({ value: 'Проблемный вопрос' }),
                  content({ type: 'image', value: 'missing.png', isRef: true }),
                  content({ type: 'html', value: 'quiz.html', isRef: true }),
                ],
              },
              {
                name: 'answer',
                isRef: false,
                kind: 'content',
                items: [content({ type: 'image', value: 'answer-missing.png', isRef: true })],
              },
            ],
          }),
        ]),
      ]),
    ],
    { Html: ['quiz.html'] },
  );
}

describe('previewSceneWarnings', () => {
  it('reports no right answer, unsupported type, HTML, overflow and missing files', () => {
    const pkg = toPackageJson(warningPackage());
    const scenes = buildPreviewScenes(pkg, { startNodeId: 'q1' });
    const scene = sceneOf(scenes, 'question');

    const warnings = previewSceneWarnings(pkg, scene, { textOverflow: true });

    expect(codesOf(warnings)).toEqual([
      'noRightAnswer',
      'unsupportedQuestionType',
      'htmlContent',
      'textOverflow',
      'missingMedia',
    ]);
    expect(warnings.find((warning) => warning.code === 'missingMedia')?.params).toEqual({
      name: 'missing.png',
      category: 'Images',
    });
    expect(warnings.every((warning) => warning.nodeId === 'q1')).toBe(true);
    expect(warnings.find((warning) => warning.code === 'textOverflow')?.params).toEqual({});
  });

  it('does not warn about overflow or files that are present', () => {
    const pkg = toPackageJson(
      packageWith(
        [
          round('r1', 'Раунд', [
            theme('t1', 'Тема', [
              question('q1', {
                params: [
                  {
                    name: 'question',
                    isRef: false,
                    kind: 'content',
                    items: [
                      content({ value: 'Текст' }),
                      content({ type: 'image', value: 'present.png', isRef: true }),
                    ],
                  },
                ],
              }),
            ]),
          ]),
        ],
        { Images: ['present.png'] },
      ),
    );
    const scene = sceneOf(buildPreviewScenes(pkg, { startNodeId: 'q1' }), 'question');

    expect(previewSceneWarnings(pkg, scene)).toEqual([]);
    expect(previewSceneWarnings(pkg, scene, { textOverflow: false })).toEqual([]);
  });

  it('checks answer content on the answer scene', () => {
    const pkg = toPackageJson(warningPackage());
    const scene = sceneOf(buildPreviewScenes(pkg, { startNodeId: 'q1' }), 'answer');

    const warnings = previewSceneWarnings(pkg, scene);

    expect(codesOf(warnings)).toEqual(['noRightAnswer', 'missingMedia']);
    expect(warnings.find((warning) => warning.code === 'missingMedia')?.params).toEqual({
      name: 'answer-missing.png',
      category: 'Images',
    });
  });

  it('reports final themes that the game drops', () => {
    const pkg = toPackageJson(
      packageWith([
        round(
          'rf',
          'Финал',
          [
            theme('tf1', '', [question('f1', { price: 0 })]),
            theme('tf2', 'Пустая', []),
            theme('tf3', 'Играется', [question('f2', { price: 0 })]),
          ],
          'final',
        ),
      ]),
    );
    const scene = sceneOf(buildPreviewScenes(pkg), 'final');

    const warnings = previewSceneWarnings(pkg, scene);

    expect(
      warnings.map((warning) => [warning.code, warning.nodeId, warning.params['name']]),
    ).toEqual([
      ['finalThemeUnplayable', 'tf1', '#1'],
      ['finalThemeUnplayable', 'tf2', 'Пустая'],
    ]);
  });

  it('maps every scene to its tree node', () => {
    const pkg = toPackageJson(warningPackage());
    const scenes = buildPreviewScenes(pkg);

    expect(sceneNodeId(pkg, sceneOf(scenes, 'package'))).toBe(pkg.id);
    expect(sceneNodeId(pkg, sceneOf(scenes, 'round'))).toBe('r1');
    expect(sceneNodeId(pkg, sceneOf(scenes, 'table'))).toBe('r1');
    expect(sceneNodeId(pkg, sceneOf(scenes, 'theme'))).toBe('t1');
    expect(sceneNodeId(pkg, sceneOf(scenes, 'question'))).toBe('q1');
    expect(sceneNodeId(pkg, sceneOf(scenes, 'answer'))).toBe('q1');
  });
});

describe('previewNodeIssues', () => {
  it('keeps issues of the current node and drops duplicates of scene checks', () => {
    const pkg = toPackageJson(warningPackage());
    const scene = sceneOf(buildPreviewScenes(pkg, { startNodeId: 'q1' }), 'question');
    const warnings = previewSceneWarnings(pkg, scene);
    const issues = [
      {
        code: 'question.noRightAnswer',
        severity: 'warning' as const,
        path: 'r1.t1.q1',
        nodeId: 'q1',
        params: {},
      },
      {
        code: 'media.missing',
        severity: 'error' as const,
        path: 'r1.t1.q1',
        nodeId: 'q1',
        params: { name: 'missing.png', category: 'Images' },
      },
      {
        code: 'media.missing',
        severity: 'error' as const,
        path: 'r1.t1.q1',
        nodeId: 'q1',
        params: { name: 'other.png', category: 'Images' },
      },
      {
        code: 'limits.exceeded',
        severity: 'warning' as const,
        path: 'r1.t1.q1',
        nodeId: 'q1',
        params: { kind: 'item.value', actual: 2000, limit: 1500 },
      },
      {
        code: 'question.noRightAnswer',
        severity: 'warning' as const,
        path: 'r1.t1.q2',
        nodeId: 'q2',
        params: {},
      },
    ];

    const kept = previewNodeIssues(pkg, scene, issues, warnings);

    expect(kept.map((issue) => [issue.code, issue.params['name']])).toEqual([
      ['media.missing', 'other.png'],
      ['limits.exceeded', undefined],
    ]);
  });

  it('keeps the empty answer content finding on the answer scene', () => {
    const pkg = toPackageJson(
      packageWith([
        round('r1', 'Раунд', [
          theme('t1', 'Тема', [
            question('q1', {
              params: [
                {
                  name: 'question',
                  isRef: false,
                  kind: 'content',
                  items: [content()],
                },
                { name: 'answer', isRef: false, kind: 'content', items: [] },
              ],
            }),
          ]),
        ]),
      ]),
    );
    const scene = sceneOf(buildPreviewScenes(pkg, { startNodeId: 'q1' }), 'answer');
    const issue = {
      code: 'answer.emptyContent',
      severity: 'warning' as const,
      path: 'r1.t1.q1',
      nodeId: 'q1',
      params: {},
    };

    expect(previewNodeIssues(pkg, scene, [issue], previewSceneWarnings(pkg, scene))).toEqual([
      issue,
    ]);
  });

  it('ignores issues without a node and scenes without a node', () => {
    const pkg = toPackageJson(warningPackage());
    const scene = sceneOf(buildPreviewScenes(pkg, { startNodeId: 'q1' }), 'question');
    const issues = [
      {
        code: 'media.badExtension',
        severity: 'warning' as const,
        path: 'Images/x.png',
        params: {},
      },
    ];

    expect(previewNodeIssues(pkg, scene, issues, [])).toEqual([]);
  });
});
