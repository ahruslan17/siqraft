import { z } from 'zod';

import { applyCredit, removeCredit, syncCreditLanguage } from '../../credit.js';
import { GlobalAuthorSchema, GlobalSourceSchema } from '../../model/schemas.js';
import type { Package } from '../../model/types.js';
import { OpError } from '../errors.js';
import { nodeRef } from '../refs.js';
import { defineOp, type OpCall } from '../types.js';

const SetMetaParams = z.strictObject({
  name: z.string().optional(),
  packageId: z.string().optional(),
  restriction: z.string().optional(),
  date: z.string().optional(),
  publisher: z.string().optional(),
  contactUri: z.string().optional(),
  difficulty: z.number().int().min(0).max(10).optional(),
  language: z.string().optional(),
  tags: z.array(z.string()).optional(),
  logo: z.string().nullable().optional(),
});

function isExternalUrl(value: string): boolean {
  return /^[a-z][a-z0-9+.-]*:\/\//iu.test(value);
}

function requireImage(pkg: Package, name: string): string {
  const exists = pkg.media.Images.some((entry) => entry.name === name);
  if (!exists) {
    throw new OpError('media.notFound', `Media file not found: Images/${name}`, `Images/${name}`);
  }
  return `@${name}`;
}

/**
 * `logo` is either a file name in `Images` (stored as `@name`) or an external
 * URL; `null` clears the logo.
 */
function resolveLogo(pkg: Package, logo: string | null): string {
  if (logo === null) {
    return '';
  }
  if (logo.startsWith('@')) {
    return requireImage(pkg, logo.slice(1));
  }
  if (isExternalUrl(logo)) {
    return logo;
  }
  return requireImage(pkg, logo);
}

export const packageSetMetaOp = defineOp({
  name: 'package.setMeta',
  description:
    'Update package metadata partially. `logo` accepts an Images file name (stored as `@name`), an external URL, or null to clear it.',
  params: SetMetaParams,
  apply(pkg, params) {
    const inverse: z.infer<typeof SetMetaParams> = {};
    if (params.name !== undefined) {
      inverse.name = pkg.name;
    }
    if (params.packageId !== undefined) {
      inverse.packageId = pkg.packageId;
    }
    if (params.restriction !== undefined) {
      inverse.restriction = pkg.restriction;
    }
    if (params.date !== undefined) {
      inverse.date = pkg.date;
    }
    if (params.publisher !== undefined) {
      inverse.publisher = pkg.publisher;
    }
    if (params.contactUri !== undefined) {
      inverse.contactUri = pkg.contactUri;
    }
    if (params.difficulty !== undefined) {
      inverse.difficulty = pkg.difficulty;
    }
    if (params.language !== undefined) {
      inverse.language = pkg.language;
    }
    if (params.tags !== undefined) {
      inverse.tags = [...pkg.tags];
    }
    // `logo` is restored through `_package.setLogo`: the previous value may
    // point at a missing Images file (`media.remove --force` or a package read
    // from disk), which the public logo validation would reject.

    const logo = params.logo === undefined ? pkg.logo : resolveLogo(pkg, params.logo);

    // R-CREDIT-1: a language change localizes an exact credit block in place,
    // but never touches a hand-edited one.
    const comments =
      params.language === undefined
        ? pkg.info.comments
        : syncCreditLanguage(pkg.info.comments, params.language);
    const commentsChanged = comments !== pkg.info.comments;

    const inverseCalls: OpCall[] = [];
    if (Object.keys(inverse).length > 0) {
      inverseCalls.push({ op: 'package.setMeta', params: inverse });
    }
    if (params.logo !== undefined) {
      /** Restores the logo verbatim, without validating the media reference. */
      inverseCalls.push({ op: '_package.setLogo', params: { logo: pkg.logo } });
    }
    if (commentsChanged) {
      inverseCalls.push({
        op: 'package.setInfo',
        params: { comments: pkg.info.comments },
      });
    }

    const inverseCall: OpCall =
      inverseCalls.length === 0
        ? { op: 'package.setMeta', params: inverse }
        : inverseCalls.length === 1
          ? (inverseCalls[0] as OpCall)
          : { op: 'batch', params: { ops: inverseCalls } };

    return {
      pkg: {
        ...pkg,
        ...(params.name === undefined ? {} : { name: params.name }),
        ...(params.packageId === undefined ? {} : { packageId: params.packageId }),
        ...(params.restriction === undefined ? {} : { restriction: params.restriction }),
        ...(params.date === undefined ? {} : { date: params.date }),
        ...(params.publisher === undefined ? {} : { publisher: params.publisher }),
        ...(params.contactUri === undefined ? {} : { contactUri: params.contactUri }),
        ...(params.difficulty === undefined ? {} : { difficulty: params.difficulty }),
        ...(params.language === undefined ? {} : { language: params.language }),
        ...(params.tags === undefined ? {} : { tags: params.tags }),
        ...(commentsChanged ? { info: { ...pkg.info, comments } } : {}),
        logo,
      },
      inverse: inverseCall,
      changed: [nodeRef(pkg)],
    };
  },
});

const SetQualityParams = z.strictObject({ quality: z.boolean() });

export const packageSetQualityOp = defineOp({
  name: 'package.setQuality',
  description: 'Set the package quality flag.',
  params: SetQualityParams,
  apply(pkg, params) {
    return {
      pkg: { ...pkg, quality: params.quality },
      inverse: { op: 'package.setQuality', params: { quality: pkg.quality } },
      changed: [nodeRef(pkg)],
    };
  },
});

const SetGlobalParams = z.strictObject({
  authors: z.array(GlobalAuthorSchema).optional(),
  sources: z.array(GlobalSourceSchema).optional(),
});

export const packageSetGlobalOp = defineOp({
  name: 'package.setGlobal',
  description:
    'Replace the package global authors and/or sources lists. Omitted lists are left unchanged.',
  params: SetGlobalParams,
  apply(pkg, params) {
    const inverse: z.infer<typeof SetGlobalParams> = {};
    if (params.authors !== undefined) {
      inverse.authors = [...pkg.global.authors];
    }
    if (params.sources !== undefined) {
      inverse.sources = [...pkg.global.sources];
    }

    return {
      pkg: {
        ...pkg,
        global: {
          authors: params.authors === undefined ? pkg.global.authors : params.authors,
          sources: params.sources === undefined ? pkg.global.sources : params.sources,
        },
      },
      inverse: { op: 'package.setGlobal', params: inverse },
      changed: [nodeRef(pkg)],
    };
  },
});

const SetInfoParams = z.strictObject({
  authors: z.array(z.string()).optional(),
  sources: z.array(z.string()).optional(),
  comments: z.string().optional(),
  showmanComments: z.string().optional(),
});

export const packageSetInfoOp = defineOp({
  name: 'package.setInfo',
  description: 'Update the package info block partially.',
  params: SetInfoParams,
  apply(pkg, params) {
    const inverse: z.infer<typeof SetInfoParams> = {};
    if (params.authors !== undefined) {
      inverse.authors = [...pkg.info.authors];
    }
    if (params.sources !== undefined) {
      inverse.sources = [...pkg.info.sources];
    }
    if (params.comments !== undefined) {
      inverse.comments = pkg.info.comments;
    }
    if (params.showmanComments !== undefined) {
      inverse.showmanComments = pkg.info.showmanComments;
    }

    return {
      pkg: {
        ...pkg,
        info: {
          authors: params.authors === undefined ? pkg.info.authors : params.authors,
          sources: params.sources === undefined ? pkg.info.sources : params.sources,
          comments: params.comments === undefined ? pkg.info.comments : params.comments,
          showmanComments:
            params.showmanComments === undefined
              ? pkg.info.showmanComments
              : params.showmanComments,
        },
      },
      inverse: { op: 'package.setInfo', params: inverse },
      changed: [nodeRef(pkg)],
    };
  },
});

const SetCreditParams = z.strictObject({ enabled: z.boolean() });

export const packageSetCreditOp = defineOp({
  name: 'package.setCredit',
  description:
    'Add or remove the Siqraft credit block in package comments. Adding is idempotent, keeps user text and leaves a hand-edited block untouched.',
  params: SetCreditParams,
  apply(pkg, params) {
    const comments = params.enabled
      ? applyCredit(pkg.info.comments, pkg.language)
      : removeCredit(pkg.info.comments);

    return {
      pkg: { ...pkg, info: { ...pkg.info, comments } },
      inverse: { op: 'package.setInfo', params: { comments: pkg.info.comments } },
      changed: [nodeRef(pkg)],
    };
  },
});

export const packageOps = [
  packageSetMetaOp,
  packageSetQualityOp,
  packageSetGlobalOp,
  packageSetInfoOp,
  packageSetCreditOp,
];
