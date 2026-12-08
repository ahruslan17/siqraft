import { describe, expect, it } from 'vitest';

import { commandNameFromToolName } from './tool-names.js';

describe('MCP command tool names', () => {
  it('removes the OpenCode server prefix', () => {
    expect(commandNameFromToolName('siqraft_question_add')).toBe('question_add');
    expect(commandNameFromToolName('siqraft_get_guide')).toBe('get_guide');
    expect(commandNameFromToolName('siqraft_apply')).toBe('apply');
  });

  it('removes the mcp__server__ prefix', () => {
    expect(commandNameFromToolName('mcp__siqraft__question_add')).toBe('question_add');
    expect(commandNameFromToolName('mcp__siqraft__theme_rename')).toBe('theme_rename');
  });

  it('leaves unprefixed tool names untouched', () => {
    expect(commandNameFromToolName('question_add')).toBe('question_add');
    expect(commandNameFromToolName('get_tree')).toBe('get_tree');
    expect(commandNameFromToolName('websearch')).toBe('websearch');
    expect(commandNameFromToolName('mcp__')).toBe('mcp__');
  });
});
