import type { Question } from '@siqraft/core';

import { paramByName } from '../helpers.js';

/**
 * Values allowed by `question.setTypeParams` (C10). They mirror
 * `StepParameterValues` in SIPackages (content-xml.md §4).
 */
export const SELECTION_MODES = ['any', 'highest', 'allPossible', 'exceptCurrent'] as const;
export type SelectionMode = (typeof SELECTION_MODES)[number];

export const STAKE_VISIBILITIES = ['visible', 'hidden'] as const;
export type StakeVisibility = (typeof STAKE_VISIBILITIES)[number];

export interface PriceSetValue {
  readonly minimum: number;
  readonly maximum: number;
  readonly step: number;
}

function simpleValue(question: Question, name: string): string | undefined {
  const param = paramByName(question, name);
  return param?.kind === 'simple' ? param.value : undefined;
}

export function themeOf(question: Question): string {
  return simpleValue(question, 'theme') ?? '';
}

export function selectionModeOf(question: Question): SelectionMode | undefined {
  const value = simpleValue(question, 'selectionMode');
  return SELECTION_MODES.find((mode) => mode === value);
}

export function stakeVisibilityOf(question: Question): StakeVisibility | undefined {
  const value = simpleValue(question, 'stakeVisibility');
  return STAKE_VISIBILITIES.find((visibility) => visibility === value);
}

export function completionModeOf(question: Question): 'firstCorrect' | undefined {
  return simpleValue(question, 'completionMode') === 'firstCorrect' ? 'firstCorrect' : undefined;
}

export function priceSetOf(question: Question): PriceSetValue | undefined {
  const param = paramByName(question, 'price');
  if (param?.kind !== 'numberSet') {
    return undefined;
  }
  return { minimum: param.minimum, maximum: param.maximum, step: param.step };
}

/** `theme` belongs to the secret types that still show a question. */
export function hasThemeParam(type: string): boolean {
  return type === 'secret' || type === 'secretPublicPrice';
}

export function isSecretType(type: string): boolean {
  return type === 'secret' || type === 'secretPublicPrice' || type === 'secretNoQuestion';
}
