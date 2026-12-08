import type { McpServer } from '@modelcontextprotocol/server';
import { z } from 'zod';

/** Shared hint appended to every MCP prompt; A08 keeps it next to the tools. */
export const GUIDE_HINT =
  'Call get_guide (or read the resource siqraft://guide) first. Use tree before editing.';

/** Prompt names as they appear in `prompts/list`. */
export const PROMPT_NAMES = [
  'generate_theme',
  'check_facts',
  'find_duplicates',
  'balance_prices',
  'import_from_text',
] as const;

export type PromptName = (typeof PROMPT_NAMES)[number];

function promptResult(text: string): {
  messages: Array<{ role: 'user'; content: { type: 'text'; text: string } }>;
} {
  return { messages: [{ role: 'user', content: { type: 'text', text } }] };
}

function scope(node: string | undefined, fallback = 'the open package'): string {
  return node === undefined || node.trim() === '' ? fallback : node;
}

/**
 * MCP prompts are the headless equivalent of the web quick tasks (A08): the
 * same five jobs, with an optional package node and a theme name.
 */
export function registerPrompts(server: McpServer): void {
  server.registerPrompt(
    'generate_theme',
    {
      title: 'Generate a theme',
      description: 'Draft a theme with questions for the open package.',
      argsSchema: z.strictObject({
        theme: z.string(),
        node: z.string().optional(),
        questions: z.string().optional(),
      }),
    },
    ({ theme, node, questions }) =>
      promptResult(
        `Write a SIGame theme named "${theme}" in ${scope(node)} with ${questions ?? 'five'} questions. ` +
          `Prices must grow with difficulty, each question has exactly one right answer, and each fact must have a source. ` +
          `${GUIDE_HINT} Add the theme with theme_add and each question with question_add, then call validate.`,
      ),
  );

  server.registerPrompt(
    'check_facts',
    {
      title: 'Check facts',
      description: 'Review factual claims in the open package.',
      argsSchema: z.strictObject({
        node: z.string().optional(),
        scope: z.string().optional(),
      }),
    },
    ({ node, scope: explicitScope }) =>
      promptResult(
        `Check every factual claim in ${scope(node, explicitScope)}. ` +
          `Find wrong, ambiguous or unsourced claims and list them with paths and sources. ` +
          `Do not edit anything yet. ${GUIDE_HINT} Use tree and show to read questions.`,
      ),
  );

  server.registerPrompt(
    'find_duplicates',
    {
      title: 'Find duplicates',
      description: 'Find duplicate or near-duplicate questions and answers.',
      argsSchema: z.strictObject({
        node: z.string().optional(),
        scope: z.string().optional(),
      }),
    },
    ({ node, scope: explicitScope }) =>
      promptResult(
        `Find duplicate and near-duplicate questions in ${scope(node, explicitScope)}: ` +
          `the same answer, the same wording or the same fact. ` +
          `Report pairs with paths and propose a fix. ${GUIDE_HINT}`,
      ),
  );

  server.registerPrompt(
    'balance_prices',
    {
      title: 'Balance difficulty',
      description: 'Check that prices grow with difficulty inside each theme.',
      argsSchema: z.strictObject({
        node: z.string().optional(),
        round: z.string().optional(),
      }),
    },
    ({ node, round }) =>
      promptResult(
        `Balance difficulty and prices in ${round ?? scope(node)} of the open package. ` +
          `In a standard round, price must match difficulty and not repeat within a theme. ` +
          `Show the plan, then apply question_set_price fixes and call validate. ${GUIDE_HINT}`,
      ),
  );

  server.registerPrompt(
    'import_from_text',
    {
      title: 'Import questions from text',
      description: 'Turn pasted text into package operations.',
      argsSchema: z.strictObject({
        text: z.string(),
        node: z.string().optional(),
      }),
    },
    ({ text, node }) =>
      promptResult(
        `Turn this text into SIGame questions for ${scope(node)}. ` +
          `Keep the original facts, split it into themes or questions only where it is unambiguous, and cite the source. ` +
          `${GUIDE_HINT} Then add them with question_add or an apply script and call validate.\n\n${text}`,
      ),
  );
}
