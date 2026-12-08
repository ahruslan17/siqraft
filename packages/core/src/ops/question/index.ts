import { questionSetAnswersOp } from './answers.js';
import { contentSetTextOp, questionSetAnswerContentOp, questionSetContentOp } from './content.js';
import { questionSetInfoOp, roundSetInfoOp, themeSetInfoOp } from './info.js';
import { questionSetOp } from './internal.js';
import {
  questionSetAnswerTypeOp,
  questionSetPriceOp,
  questionSetTypeOp,
  questionSetTypeParamsOp,
} from './type.js';

/**
 * Public question content operations plus the internal replace primitive they
 * use as an inverse (C10).
 */
export const questionOps = [
  questionSetPriceOp,
  questionSetTypeOp,
  questionSetTypeParamsOp,
  questionSetContentOp,
  questionSetAnswerContentOp,
  questionSetAnswersOp,
  questionSetAnswerTypeOp,
  questionSetInfoOp,
  themeSetInfoOp,
  roundSetInfoOp,
  contentSetTextOp,
  questionSetOp,
];
