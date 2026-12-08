import { describe, expect, it } from 'vitest';

import { opNameFromToolName, opToolName, OP_TOOL_PREFIX } from './tool-names.js';

describe('MCP operation tool names', () => {
  it('round-trips registry operation names', () => {
    expect(opToolName('question.add')).toBe('op_question_add');
    expect(opNameFromToolName('op_question_add')).toBe('question.add');
    expect(opNameFromToolName(opToolName('media.add'))).toBe('media.add');
    expect(OP_TOOL_PREFIX).toBe('op_');
  });

  it('leaves query tool names and plain names untouched', () => {
    expect(opNameFromToolName('get_tree')).toBe('get_tree');
    expect(opNameFromToolName('search')).toBe('search');
  });
});
