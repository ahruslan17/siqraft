import { describe, expect, it } from 'vitest';

import { commandRegistry, createCommandRegistry } from './registry.js';
import { readCommandDefinitions } from './read.js';
import { commandCliName, commandMcpName } from './command.js';
import { toAnyCommand } from './registry.js';

describe('command registry', () => {
  it('lists every command with a summary, schema and examples', () => {
    const commands = commandRegistry.list();
    expect(commands.map(commandCliName)).toEqual([
      'info',
      'stats',
      'tree',
      'show',
      'search',
      'media list',
      'validate',
      'guide',
      'help',
      'round add',
      'round rename',
      'round move',
      'round remove',
      'round set-type',
      'theme add',
      'theme rename',
      'theme move',
      'theme duplicate',
      'theme remove',
      'question add',
      'question duplicate',
      'question move',
      'question remove',
      'question set-price',
      'question set-type',
      'question set-text',
      'question set-content',
      'question set-answer-content',
      'question set-answers',
      'question set-answer-type',
      'question set-info',
      'theme set-info',
      'round set-info',
      'package set',
      'package set-info',
      'package set-credit',
      'media add',
      'media rename',
      'media remove',
      'media get',
      'history',
      'undo',
      'redo',
      'revert',
      'save',
      'apply',
    ]);

    for (const definition of commands) {
      expect(definition.summary.length).toBeGreaterThan(0);
      expect(definition.examples.length).toBeGreaterThan(0);
      expect(definition.params).toBeDefined();
      for (const example of definition.examples) {
        expect(example.cli.startsWith('siqraft ')).toBe(true);
        expect(example.description.length).toBeGreaterThan(0);
      }
    }
  });

  it('finds commands by CLI, dotted and MCP names', () => {
    expect(commandRegistry.get('media list')).toBeDefined();
    expect(commandRegistry.get('media.list')).toBeDefined();
    expect(commandRegistry.get('media_list')).toBeDefined();
    expect(commandRegistry.find('media')?.name).toEqual(['media', 'list']);
    expect(commandMcpName(commandRegistry.get('show')!)).toBe('show');
  });

  it('resolves every MCP name, including multiword verbs', () => {
    for (const definition of commandRegistry.list()) {
      expect(commandRegistry.get(commandMcpName(definition)), commandCliName(definition)).toBe(
        definition,
      );
    }
  });

  it('rejects duplicate names', () => {
    const definition = toAnyCommand(readCommandDefinitions[0]);
    expect(() => createCommandRegistry([definition, definition])).toThrow(/Duplicate command/);
  });
});
