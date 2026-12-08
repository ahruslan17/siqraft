import { balanceDifficultySkill } from './balance-difficulty.js';
import { buildPackageSkill } from './build-package.js';
import { checkFactsSkill } from './check-facts.js';
import { findDuplicatesSkill } from './find-duplicates.js';
import { generateThemeSkill } from './generate-theme.js';
import { importTextSkill } from './import-text.js';
import { mediaFromWebSkill } from './media-from-web.js';
import { writeAgentSkills, type AgentSkill } from './skill.js';

export { renderSkill, writeAgentSkills, type AgentSkill } from './skill.js';

/** The skill set written to `<configDir>/skills` at every agent start. */
export const AGENT_SKILLS: readonly AgentSkill[] = [
  buildPackageSkill,
  generateThemeSkill,
  checkFactsSkill,
  findDuplicatesSkill,
  balanceDifficultySkill,
  importTextSkill,
  mediaFromWebSkill,
];

export const AGENT_SKILL_NAMES: readonly string[] = AGENT_SKILLS.map((skill) => skill.name);

/** Synchronizes the skill directory with the code-defined set (H05). */
export function syncAgentSkills(directory: string): Promise<void> {
  return writeAgentSkills(directory, AGENT_SKILLS);
}
