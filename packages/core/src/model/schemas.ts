import { z } from 'zod';

import type { NodeRef } from './refs.js';
import type {
  ContentItem,
  GlobalAuthor,
  GlobalData,
  GlobalSource,
  Info,
  PackageInput,
  Param,
  Question,
  Round,
  Step,
  Theme,
} from './types.js';

export const NodeIdSchema = z.string().min(1);

/**
 * Zod schemas mirror the immutable model. Objects are strict: unknown keys are
 * rejected, so imported JSON cannot smuggle fields the model does not keep.
 */

export const InfoSchema: z.ZodType<Info> = z.strictObject({
  authors: z.array(z.string()),
  sources: z.array(z.string()),
  comments: z.string(),
  showmanComments: z.string(),
});

export const ContentItemSchema: z.ZodType<ContentItem> = z.strictObject({
  type: z.string(),
  value: z.string(),
  isRef: z.boolean(),
  placement: z.string(),
  durationMs: z.number().int(),
  waitForFinish: z.boolean(),
});

export const ParamSchema: z.ZodType<Param> = z.lazy(() =>
  z.discriminatedUnion('kind', [
    z.strictObject({
      name: z.string(),
      isRef: z.boolean(),
      kind: z.literal('simple'),
      value: z.string(),
    }),
    z.strictObject({
      name: z.string(),
      isRef: z.boolean(),
      kind: z.literal('content'),
      items: z.array(ContentItemSchema),
    }),
    z.strictObject({
      name: z.string(),
      isRef: z.boolean(),
      kind: z.literal('group'),
      params: z.array(ParamSchema),
    }),
    z.strictObject({
      name: z.string(),
      isRef: z.boolean(),
      kind: z.literal('numberSet'),
      minimum: z.number().int(),
      maximum: z.number().int(),
      step: z.number().int(),
    }),
  ]),
);

export const StepSchema: z.ZodType<Step> = z.strictObject({
  type: z.string(),
  params: z.array(ParamSchema),
});

export const QuestionSchema: z.ZodType<Question> = z.strictObject({
  id: NodeIdSchema,
  price: z.number().int(),
  type: z.string(),
  info: InfoSchema,
  script: z.array(StepSchema).nullable(),
  params: z.array(ParamSchema),
  right: z.array(z.string()),
  wrong: z.array(z.string()),
});

export const ThemeSchema: z.ZodType<Theme> = z.strictObject({
  id: NodeIdSchema,
  name: z.string(),
  info: InfoSchema,
  questions: z.array(QuestionSchema),
});

export const RoundSchema: z.ZodType<Round> = z.strictObject({
  id: NodeIdSchema,
  name: z.string(),
  type: z.string(),
  info: InfoSchema,
  themes: z.array(ThemeSchema),
});

export const GlobalAuthorSchema: z.ZodType<GlobalAuthor> = z.strictObject({
  id: z.string(),
  name: z.string(),
  secondName: z.string(),
  surname: z.string(),
  country: z.string(),
  city: z.string(),
});

export const GlobalSourceSchema: z.ZodType<GlobalSource> = z.strictObject({
  id: z.string(),
  author: z.string(),
  title: z.string(),
  year: z.number().int(),
  publish: z.string(),
  city: z.string(),
});

export const GlobalDataSchema: z.ZodType<GlobalData> = z.strictObject({
  authors: z.array(GlobalAuthorSchema),
  sources: z.array(GlobalSourceSchema),
});

/**
 * Validates imported JSON for the package without `media` and `unknownEntries`:
 * those are attached by the container reader (C05) and have no JSON form.
 */
export const PackageSchema: z.ZodType<PackageInput> = z.strictObject({
  id: NodeIdSchema,
  name: z.string(),
  version: z.literal(5),
  packageId: z.string(),
  restriction: z.string(),
  date: z.string(),
  publisher: z.string(),
  contactUri: z.string(),
  difficulty: z.number().int(),
  logo: z.string(),
  language: z.string(),
  tags: z.array(z.string()),
  global: GlobalDataSchema,
  info: InfoSchema,
  rounds: z.array(RoundSchema),
  quality: z.boolean(),
});

export const NodeRefSchema: z.ZodType<NodeRef> = z.union([
  z.strictObject({ id: NodeIdSchema }),
  z.strictObject({ path: z.string() }),
]);
