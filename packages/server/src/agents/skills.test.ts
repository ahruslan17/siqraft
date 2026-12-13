import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { toolDefinitions } from '@siqraft/mcp';
import { afterEach, describe, expect, it } from 'vitest';

import {
  AGENT_SKILL_NAMES,
  AGENT_SKILLS,
  renderSkill,
  syncAgentSkills,
  type AgentSkill,
} from './skills/index.js';

const directories: string[] = [];

afterEach(async () => {
  while (directories.length > 0) {
    await rm(directories.pop() ?? '', { recursive: true, force: true });
  }
});

interface Frontmatter {
  readonly name: string;
  readonly description: string;
  readonly body: string;
}

/** Parses the exact frontmatter shape OpenCode reads: `name` and a JSON string `description`. */
function frontmatter(text: string): Frontmatter {
  const match = /^---\n([\s\S]*?)\n---\n\n([\s\S]*)$/u.exec(text);
  if (match === null) {
    throw new Error('SKILL.md has no frontmatter');
  }
  const lines = match[1]?.split('\n') ?? [];
  const nameLine = lines.find((line) => line.startsWith('name: '));
  const descriptionLine = lines.find((line) => line.startsWith('description: '));
  if (nameLine === undefined || descriptionLine === undefined) {
    throw new Error('SKILL.md frontmatter needs name and description');
  }
  return {
    name: nameLine.slice('name: '.length),
    description: JSON.parse(descriptionLine.slice('description: '.length)) as string,
    body: match[2] ?? '',
  };
}

function skillBody(skill: AgentSkill): string {
  return frontmatter(renderSkill(skill)).body;
}

describe('agent skills (H05)', () => {
  it('ships the seven skills with the expected names', () => {
    expect(AGENT_SKILL_NAMES).toEqual([
      'build-package',
      'generate-theme',
      'check-facts',
      'find-duplicates',
      'balance-difficulty',
      'import-text',
      'media-from-web',
    ]);
  });

  it('renders valid OpenCode frontmatter and ends with validate', () => {
    for (const skill of AGENT_SKILLS) {
      const text = renderSkill(skill);
      expect(text).toMatchSnapshot(skill.name);
      const parsed = frontmatter(text);
      expect(parsed.name).toBe(skill.name);
      expect(parsed.description).toBe(skill.description);
      expect(parsed.description.trim()).not.toBe('');
      expect(parsed.body).toContain('`get_guide`');
      expect(parsed.body).toContain('`validate`');
      expect(parsed.body).toContain('`save`');
    }
  });

  it('documents an attachment from the chat with the exact media_add example (X26)', () => {
    const skill = AGENT_SKILLS.find((candidate) => candidate.name === 'media-from-web');
    if (skill === undefined) {
      throw new Error('media-from-web is missing from AGENT_SKILLS');
    }
    const body = skillBody(skill);
    expect(body).toContain('## Вложение из чата');
    expect(body).toContain('media_add source="/абсолютный/путь/01-photo.png" category="Images"');
    expect(body).toContain('question_set_content ref="r1.t1.q1"');
  });

  it('names only MCP tools that exist in the command registry', () => {
    const registered = new Set(toolDefinitions().map((definition) => definition.name));
    const mentioned = new Set(
      AGENT_SKILLS.flatMap(
        (skill) => skillBody(skill).match(/\b[a-z][a-z0-9]*(?:_[a-z0-9]+)+\b/gu) ?? [],
      ),
    );
    expect(mentioned.size).toBeGreaterThan(0);
    expect([...mentioned].filter((name) => !registered.has(name))).toEqual([]);
  });

  it('defaults questions to simple and allows special types only on request (X33)', () => {
    for (const name of ['build-package', 'generate-theme']) {
      const skill = AGENT_SKILLS.find((candidate) => candidate.name === name);
      if (skill === undefined) {
        throw new Error(`${name} is missing from AGENT_SKILLS`);
      }
      const body = skillBody(skill);
      expect(body).toContain('По умолчанию все вопросы — обычные (`simple`)');
      expect(body).toContain('(`stake`, `no-risk`, `for-all`, `secret`, `stake-all`)');
      expect(body).toContain('не больше двух на раунд');
      expect(body).not.toContain('Чередуй типы');
      expect(body).not.toContain('разными типами');
    }
  });

  it('writes SKILL.md into <dir>/<name> and removes stale skills', async () => {
    const directory = await mkdtemp(join(tmpdir(), 'siqraft-skills-'));
    directories.push(directory);
    const stale = join(directory, 'removed-skill');
    await mkdir(stale, { recursive: true });
    await writeFile(join(stale, 'SKILL.md'), 'stale', 'utf8');

    await syncAgentSkills(directory);
    await syncAgentSkills(directory);

    expect((await readdir(directory)).sort()).toEqual([...AGENT_SKILL_NAMES].sort());
    for (const name of AGENT_SKILL_NAMES) {
      const text = await readFile(join(directory, name, 'SKILL.md'), 'utf8');
      const expected = AGENT_SKILLS.find((skill) => skill.name === name);
      if (expected === undefined) {
        throw new Error(`skill ${name} is missing from AGENT_SKILLS`);
      }
      expect(text).toBe(renderSkill(expected));
    }
  });
});
