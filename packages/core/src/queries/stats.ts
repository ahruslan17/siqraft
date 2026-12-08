import { z } from 'zod';

import { QUESTION_TYPES, type NodeId, type Package } from '../model/index.js';
import { questionHasMedia, questionText } from './helpers.js';
import { defineQuery } from './registry.js';

export interface PriceCount {
  readonly price: number;
  readonly count: number;
}

export interface RoundPrices {
  readonly id: NodeId;
  readonly path: string;
  readonly title: string;
  readonly type: string;
  /** Distinct prices in ascending order. */
  readonly prices: PriceCount[];
}

export interface QuestionTypeCount {
  /** `""` is the default question type. */
  readonly type: string;
  readonly count: number;
}

export interface ThemeRef {
  readonly id: NodeId;
  readonly path: string;
  readonly title: string;
}

export interface MediaQuestionStats {
  readonly questions: number;
  readonly withMedia: number;
  /** `withMedia / questions`, or 0 when the package has no questions. */
  readonly ratio: number;
}

export interface StatsResult {
  readonly pricesByRound: RoundPrices[];
  readonly questionTypes: QuestionTypeCount[];
  readonly media: MediaQuestionStats;
  readonly emptyThemes: ThemeRef[];
  /** Average question text length in characters; 0 without questions. */
  readonly averageTextLength: number;
}

function countQuestionTypes(pkg: Package): QuestionTypeCount[] {
  const counts = new Map<string, number>();

  for (const round of pkg.rounds) {
    for (const theme of round.themes) {
      for (const question of theme.questions) {
        counts.set(question.type, (counts.get(question.type) ?? 0) + 1);
      }
    }
  }

  const knownTypes = QUESTION_TYPES as readonly string[];

  return [...counts.entries()]
    .map(([type, count]) => ({ type, count }))
    .sort((left, right) => {
      const leftIndex = knownTypes.indexOf(left.type);
      const rightIndex = knownTypes.indexOf(right.type);

      if (leftIndex === -1 && rightIndex === -1) {
        return left.type < right.type ? -1 : left.type > right.type ? 1 : 0;
      }
      if (leftIndex === -1) {
        return 1;
      }
      if (rightIndex === -1) {
        return -1;
      }
      return leftIndex - rightIndex;
    });
}

export const statsQuery = defineQuery({
  name: 'stats',
  description: 'Return price, question type, media and text statistics',
  params: z.strictObject({}),
  run(pkg): StatsResult {
    const pricesByRound: RoundPrices[] = [];
    const emptyThemes: ThemeRef[] = [];
    let questions = 0;
    let withMedia = 0;
    let textLength = 0;

    for (const [roundIndex, round] of pkg.rounds.entries()) {
      const roundPath = `r${roundIndex + 1}`;
      const prices = new Map<number, number>();

      for (const [themeIndex, theme] of round.themes.entries()) {
        const themePath = `${roundPath}.t${themeIndex + 1}`;

        if (theme.questions.length === 0) {
          emptyThemes.push({ id: theme.id, path: themePath, title: theme.name });
        }

        for (const question of theme.questions) {
          prices.set(question.price, (prices.get(question.price) ?? 0) + 1);
          questions += 1;
          if (questionHasMedia(question)) {
            withMedia += 1;
          }
          textLength += questionText(question).length;
        }
      }

      pricesByRound.push({
        id: round.id,
        path: roundPath,
        title: round.name,
        type: round.type,
        prices: [...prices.entries()]
          .sort(([left], [right]) => left - right)
          .map(([price, count]) => ({ price, count })),
      });
    }

    return {
      pricesByRound,
      questionTypes: countQuestionTypes(pkg),
      media: {
        questions,
        withMedia,
        ratio: questions === 0 ? 0 : withMedia / questions,
      },
      emptyThemes,
      averageTextLength: questions === 0 ? 0 : textLength / questions,
    };
  },
});
