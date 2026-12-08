import { mkdir, readdir, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

/** One skill as code: OpenCode derives the ID from the directory name. */
export interface AgentSkill {
  /** Directory name and frontmatter `name`; kebab-case. */
  readonly name: string;
  /** Shown to the model in `<available_skills>`; must be non-empty. */
  readonly description: string;
  /** Markdown body after the frontmatter. */
  readonly body: string;
}

/**
 * Renders `SKILL.md` for OpenCode 2.4.6. The frontmatter schema
 * (`packages/core/src/config/plugin/skill-file.ts`) reads `name` and
 * `description`; the description is JSON-quoted so YAML keeps its colons and
 * quotes intact.
 */
export function renderSkill(skill: AgentSkill): string {
  return [
    '---',
    `name: ${skill.name}`,
    `description: ${JSON.stringify(skill.description)}`,
    '---',
    '',
    skill.body.trimEnd(),
    '',
  ].join('\n');
}

/**
 * Writes every skill to `<directory>/<name>/SKILL.md` and removes skill
 * directories that are no longer part of the set. Other files are left alone.
 */
export async function writeAgentSkills(
  directory: string,
  skills: readonly AgentSkill[],
): Promise<void> {
  const names = new Set(skills.map((skill) => skill.name));
  if (names.size !== skills.length) {
    throw new Error('Duplicate agent skill name');
  }

  await mkdir(directory, { recursive: true });
  const entries = await readdir(directory, { withFileTypes: true });
  await Promise.all(
    entries
      .filter((entry) => entry.isDirectory() && !names.has(entry.name))
      .map((entry) => rm(join(directory, entry.name), { recursive: true, force: true })),
  );

  await Promise.all(
    skills.map(async (skill) => {
      const skillDirectory = join(directory, skill.name);
      await mkdir(skillDirectory, { recursive: true });
      await writeFile(join(skillDirectory, 'SKILL.md'), renderSkill(skill), 'utf8');
    }),
  );
}
