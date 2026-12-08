import type {
  ContentItem,
  Info,
  Package,
  PackageInput,
  Param,
  Question,
  Round,
  Step,
  Theme,
} from './types.js';
import { emptyInfo } from './types.js';

export function textItem(value: string): ContentItem {
  return {
    type: 'text',
    value,
    isRef: false,
    placement: 'screen',
    durationMs: 0,
    waitForFinish: true,
  };
}

export function contentParam(name: string, ...items: ContentItem[]): Param {
  return { name, isRef: false, kind: 'content', items };
}

function info(): Info {
  return emptyInfo();
}

function question(id: string, price: number, type: string, params: Param[]): Question {
  return {
    id,
    price,
    type,
    info: info(),
    script: null,
    params,
    right: ['Right'],
    wrong: [],
  };
}

/**
 * Canonical valid package input (no media/unknownEntries). Shared by the schema
 * tests and the model fixture so both stay in sync.
 */
export function createTestPackageInput(): PackageInput {
  const script: Step[] = [
    {
      type: 'showContent',
      params: [
        contentParam('content', textItem('From the script')),
        {
          name: 'grouped',
          isRef: false,
          kind: 'group',
          params: [{ name: 'inner', isRef: false, kind: 'simple', value: 'value' }],
        },
      ],
    },
    {
      type: 'accept',
      params: [contentParam('answer', textItem('Accept'))],
    },
  ];

  const themeA: Theme = {
    id: 'n3',
    name: 'Theme A',
    info: info(),
    questions: [
      question('n4', 100, '', [contentParam('question', textItem('First question'))]),
      {
        id: 'n5',
        price: 200,
        type: 'secret',
        info: info(),
        script,
        params: [
          { name: 'theme', isRef: false, kind: 'simple', value: 'New theme' },
          {
            name: 'price',
            isRef: false,
            kind: 'numberSet',
            minimum: 100,
            maximum: 500,
            step: 100,
          },
          { name: 'selectionMode', isRef: false, kind: 'simple', value: 'exceptCurrent' },
          contentParam('question', textItem('Second question')),
        ],
        right: ['Right', 'Also right'],
        wrong: ['Wrong'],
      },
    ],
  };

  const themeB: Theme = {
    id: 'n6',
    name: 'Theme B',
    info: info(),
    questions: [
      {
        id: 'n7',
        price: 300,
        type: 'noRisk',
        info: info(),
        script: null,
        params: [contentParam('question', textItem('Third question'))],
        right: ['Right'],
        wrong: [],
      },
    ],
  };

  const roundOne: Round = {
    id: 'n2',
    name: 'Round One',
    type: 'standart',
    info: info(),
    themes: [themeA, themeB],
  };

  const roundTwo: Round = {
    id: 'n8',
    name: 'Final',
    type: 'final',
    info: info(),
    themes: [
      {
        id: 'n9',
        name: 'Theme F',
        info: info(),
        questions: [
          {
            id: 'n10',
            price: 0,
            type: '',
            info: info(),
            script: null,
            params: [contentParam('question', textItem('Final question'))],
            right: ['Right'],
            wrong: [],
          },
        ],
      },
    ],
  };

  return {
    id: 'n1',
    name: 'Fixture',
    version: 5,
    packageId: '11111111-1111-1111-1111-111111111111',
    restriction: '',
    date: '01.01.2026',
    publisher: '',
    contactUri: '',
    difficulty: 7,
    logo: '',
    language: 'ru-RU',
    tags: ['demo'],
    global: {
      authors: [
        {
          id: 'a1',
          name: 'Name',
          secondName: 'Second',
          surname: 'Surname',
          country: 'Country',
          city: 'City',
        },
      ],
      sources: [
        {
          id: 's1',
          author: 'Author',
          title: 'Title',
          year: 2020,
          publish: 'Publisher',
          city: 'City',
        },
      ],
    },
    info: info(),
    rounds: [roundOne, roundTwo],
    quality: true,
  };
}

/** Full in-memory package: the input plus empty media and unknown entries. */
export function createTestPackage(): Package {
  return {
    ...createTestPackageInput(),
    media: { Images: [], Audio: [], Video: [], Html: [] },
    unknownEntries: [],
  };
}
