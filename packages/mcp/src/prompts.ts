import type { McpServer } from '@modelcontextprotocol/server';
import { z } from 'zod';

/** Shared hint appended to every MCP prompt; A08 keeps it next to the tools. */
export const GUIDE_HINT =
  'Call get_guide (or read the resource siqraft://guide) first. Use tree before editing.';

/**
 * Prompt names as they appear in `prompts/list`. The five headless tasks mirror
 * five of the agent skills (H05); `build-package` and `media-from-web` stay
 * skill-only because they need the built-in agent's session.
 */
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
 * MCP prompts are the headless equivalent of the web quick tasks (A08). Each
 * text names the matching Siqraft skill so a client with the skill set loads
 * it, and still spells out the steps for a client without one.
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
        `Use the skill \`generate-theme\` if it is available. ` +
          `Write a SIGame theme named "${theme}" in ${scope(node)} with ${questions ?? 'five'} questions. ` +
          `Prices grow with difficulty inside the theme, each question has exactly one right answer, and each fact has a source. ` +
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
        `Use the skill \`check-facts\` if it is available. ` +
          `Check every factual claim in ${scope(node, explicitScope)} with websearch and webfetch. ` +
          `List wrong, ambiguous or unsourced claims with paths and sources and do not edit anything yet. ` +
          `${GUIDE_HINT} Use tree and show to read questions.`,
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
        `Use the skill \`find-duplicates\` if it is available. ` +
          `Find duplicate and near-duplicate questions in ${scope(node, explicitScope)}: ` +
          `the same answer, the same wording or the same fact. ` +
          `Report pairs with paths and propose a fix; apply it only with the user's consent. ${GUIDE_HINT}`,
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
        `Use the skill \`balance-difficulty\` if it is available. ` +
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
        `Use the skill \`import-text\` if it is available. ` +
          `Turn this text into SIGame questions for ${scope(node)}. ` +
          `Keep the original facts, split it into themes or questions only where it is unambiguous, and cite the source. ` +
          `${GUIDE_HINT} Then add them with question_add or one apply call with inline steps and call validate.\n\n${text}`,
      ),
  );
}
