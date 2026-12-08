import type { MediaCategory, RawEntry } from '../container/index.js';

/** Node identifier: `n<number>`, unique within a document, never written to the file. */
export type NodeId = string;

/**
 * v5 question types (content-xml.md §4). Input-only names are not listed:
 * `simple`/`withButton` become `""` and `forYourself` becomes `noRisk` during
 * the v4 upgrade (content-xml.md §9).
 */
export const QUESTION_TYPES = [
  '',
  'stake',
  'stakeAll',
  'secret',
  'secretPublicPrice',
  'secretNoQuestion',
  'noRisk',
  'forAll',
] as const;

/** content-xml.md §6. `standart` is the default and the XML attribute is omitted. */
export const ROUND_TYPES = ['standart', 'final'] as const;

/** content-xml.md §5. Unknown content types are kept as-is. */
export const CONTENT_TYPES = ['text', 'image', 'audio', 'video', 'html'] as const;

/** content-xml.md §5. Unknown placements are kept as-is. */
export const PLACEMENTS = ['screen', 'replic', 'background'] as const;

/**
 * Effective placement for an item that does not state one explicitly
 * (content-xml.md §5): audio plays in the background, everything else on screen.
 */
export function defaultPlacement(type: string): string {
  return type === 'audio' ? 'background' : 'screen';
}

export interface Info {
  readonly authors: readonly string[];
  readonly sources: readonly string[];
  readonly comments: string;
  readonly showmanComments: string;
}

export function emptyInfo(): Info {
  return { authors: [], sources: [], comments: '', showmanComments: '' };
}

export interface ContentItem {
  /** "text" | "image" | "audio" | "video" | "html" | any other value as-is. */
  readonly type: string;
  /** Literal text, or the media file name when `isRef` is true. */
  readonly value: string;
  readonly isRef: boolean;
  /** Effective placement, defaults already applied (content-xml.md §5). */
  readonly placement: string;
  readonly durationMs: number;
  readonly waitForFinish: boolean;
}

interface ParamBase {
  readonly name: string;
  readonly isRef: boolean;
}

export interface SimpleParam extends ParamBase {
  readonly kind: 'simple';
  readonly value: string;
}

export interface ContentParam extends ParamBase {
  readonly kind: 'content';
  readonly items: readonly ContentItem[];
}

export interface GroupParam extends ParamBase {
  readonly kind: 'group';
  readonly params: readonly Param[];
}

export interface NumberSetParam extends ParamBase {
  readonly kind: 'numberSet';
  readonly minimum: number;
  readonly maximum: number;
  readonly step: number;
}

export type Param = SimpleParam | ContentParam | GroupParam | NumberSetParam;

export interface Step {
  readonly type: string;
  readonly params: readonly Param[];
}

export interface Question {
  readonly id: NodeId;
  readonly price: number;
  /** Empty string means the default question type (content-xml.md §4). */
  readonly type: string;
  readonly info: Info;
  /** `null` when the question has no script (content-xml.md §3). */
  readonly script: readonly Step[] | null;
  readonly params: readonly Param[];
  readonly right: readonly string[];
  readonly wrong: readonly string[];
}

export interface Theme {
  readonly id: NodeId;
  readonly name: string;
  readonly info: Info;
  readonly questions: readonly Question[];
}

export interface Round {
  readonly id: NodeId;
  /** "standart" by default (content-xml.md §6). */
  readonly type: string;
  readonly name: string;
  readonly info: Info;
  readonly themes: readonly Theme[];
}

export interface GlobalAuthor {
  readonly id: string;
  readonly name: string;
  readonly secondName: string;
  readonly surname: string;
  readonly country: string;
  readonly city: string;
}

export interface GlobalSource {
  readonly id: string;
  readonly author: string;
  readonly title: string;
  readonly year: number;
  readonly publish: string;
  readonly city: string;
}

export interface GlobalData {
  readonly authors: readonly GlobalAuthor[];
  readonly sources: readonly GlobalSource[];
}

/** Media attached to the package; `name` is the reference used in content.xml. */
export interface MediaEntry {
  readonly name: string;
  readonly size: number;
  data(): Uint8Array;
}

/**
 * Package model. Field names match docs/format/dump.md; the only difference is
 * that the dump calls the XML `id` attribute `package.id`, while the model calls
 * it `packageId` to keep the in-memory node `id` separate (ids are not dumped).
 */
export interface Package {
  /** In-memory node id, not written to the file and absent from the dump. */
  readonly id: NodeId;
  readonly name: string;
  readonly version: 5;
  /** XML `package@id` (dump: `package.id`). */
  readonly packageId: string;
  readonly restriction: string;
  readonly date: string;
  readonly publisher: string;
  readonly contactUri: string;
  readonly difficulty: number;
  readonly logo: string;
  readonly language: string;
  readonly tags: readonly string[];
  readonly global: GlobalData;
  readonly info: Info;
  readonly rounds: readonly Round[];
  readonly quality: boolean;
  readonly media: Record<MediaCategory, readonly MediaEntry[]>;
  readonly unknownEntries: readonly RawEntry[];
}

/**
 * Importable JSON shape of a package: the model without in-memory media and raw
 * ZIP entries, so it contains no functions and validates with zod.
 */
export type PackageInput = Omit<Package, 'media' | 'unknownEntries'>;
