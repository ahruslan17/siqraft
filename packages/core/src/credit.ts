/**
 * `R-CREDIT-1`: the "Made with Siqraft" credit block in `package.info.comments`.
 *
 * The block is ordinary model content, never added during `writePackage`
 * (INV-F2). It always sits at the end of the comment, separated from user text
 * by exactly one blank line. Only an exact block is ours: a hand-edited block
 * is user text and is never removed or duplicated.
 */

/** Owner decision (`docs/research/pack-credit.md` §9): two lines, no `https://`. */
export const CREDIT_BLOCK_RU =
  'Сделано в Siqraft — github.com/ahruslan17/siqraft\nПоддержать: boosty.to/ahruslan17';

export const CREDIT_BLOCK_EN =
  'Made with Siqraft — github.com/ahruslan17/siqraft\nSupport: boosty.to/ahruslan17';

const CREDIT_BLOCKS: readonly string[] = [CREDIT_BLOCK_RU, CREDIT_BLOCK_EN];

/** First-line markers for a hand-edited block (docs/research/pack-credit.md §9). */
const CREDIT_MARKERS: readonly string[] = ['Сделано в Siqraft', 'Made with Siqraft'];

const SEPARATOR = '\n\n';

/** `ru`, `ru-RU`, `RU` → RU; everything else, including an empty language → EN. */
export function creditBlockFor(language: string): string {
  return /^ru(?:-|$)/iu.test(language) ? CREDIT_BLOCK_RU : CREDIT_BLOCK_EN;
}

/** True when the exact RU or EN block is present. */
export function hasCredit(text: string): boolean {
  return CREDIT_BLOCKS.some((block) => text.includes(block));
}

/**
 * True when a line starts with our marker but the exact block is absent: the
 * user edited the block by hand, so it is treated as their own text.
 */
export function isEditedCredit(text: string): boolean {
  if (hasCredit(text)) {
    return false;
  }
  return text.split('\n').some((line) => CREDIT_MARKERS.some((marker) => line.startsWith(marker)));
}

/** Removes one `\n\n` before the block; at the start of the text, one after it. */
function removeBlockAt(text: string, index: number, length: number): string {
  const before = text.slice(0, index);
  const after = text.slice(index + length);
  if (before.endsWith(SEPARATOR)) {
    return `${before.slice(0, -SEPARATOR.length)}${after}`;
  }
  if (before === '' && after.startsWith(SEPARATOR)) {
    return after.slice(SEPARATOR.length);
  }
  return `${before}${after}`;
}

/** Removes every exact block, keeping the rest of the text intact. */
function removeExactBlocks(text: string): string {
  let result = text;
  let found = true;
  while (found) {
    found = false;
    for (const block of CREDIT_BLOCKS) {
      const index = result.indexOf(block);
      if (index !== -1) {
        result = removeBlockAt(result, index, block.length);
        found = true;
        break;
      }
    }
  }
  return result;
}

/** Trailing blank lines left by our separator are not user text. */
function trimTrailingNewlines(text: string): string {
  return text.replace(/\n+$/u, '');
}

/** Appends the block after the cleaned text, or returns it alone when empty. */
function appendBlock(text: string, block: string): string {
  const cleaned = trimTrailingNewlines(removeExactBlocks(text));
  return cleaned === '' ? block : `${cleaned}${SEPARATOR}${block}`;
}

/**
 * Adds the credit block in the package language. Idempotent: applying it twice
 * returns the same text. A hand-edited block is left untouched.
 */
export function applyCredit(text: string, language: string): string {
  if (isEditedCredit(text)) {
    return text;
  }
  return appendBlock(text, creditBlockFor(language));
}

/**
 * Removes only exact blocks and the one separator we added. User text, before
 * and after the block, stays byte-for-byte identical apart from trailing blank
 * lines left by the separator.
 */
export function removeCredit(text: string): string {
  return trimTrailingNewlines(removeExactBlocks(text));
}

/**
 * Replaces an exact block with the block for `language`. A hand-edited block,
 * or a text without our block, is returned unchanged.
 */
export function syncCreditLanguage(text: string, language: string): string {
  if (!hasCredit(text)) {
    return text;
  }
  return appendBlock(text, creditBlockFor(language));
}
