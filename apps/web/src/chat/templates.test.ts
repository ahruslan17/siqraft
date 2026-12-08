import { describe, expect, it } from 'vitest';

import { QUICK_TASKS, quickTaskText } from './templates.js';

const node = { title: 'Прага', path: 'r1.t1' };

describe('quick task templates', () => {
  it('has the five tasks in the mockup order', () => {
    expect(QUICK_TASKS.map((task) => task.id)).toEqual([
      'generateTheme',
      'checkFacts',
      'findDuplicates',
      'balanceDifficulty',
      'importFromText',
    ]);
  });

  it('fills the selected node in both languages', () => {
    for (const task of QUICK_TASKS) {
      const ru = quickTaskText(task.id, 'ru', node);
      const en = quickTaskText(task.id, 'en', node);
      expect(ru).toContain('«Прага» (r1.t1)');
      expect(en).toContain('«Прага» (r1.t1)');
      expect(ru).not.toContain('{node}');
      expect(en).not.toContain('{node}');
      expect(ru).not.toBe(en);
    }
  });

  it('names the matching skill in the filled prompt', () => {
    expect(quickTaskText('generateTheme', 'ru', node)).toMatch(/^Используй скилл generate-theme:/);
    expect(quickTaskText('checkFacts', 'en', node)).toMatch(/^Use the skill check-facts:/);
    expect(QUICK_TASKS.map((task) => task.skill)).toEqual([
      'generate-theme',
      'check-facts',
      'find-duplicates',
      'balance-difficulty',
      'import-text',
    ]);
  });

  it('falls back to the whole package without a selection', () => {
    expect(quickTaskText('generateTheme', 'ru', null)).toContain('весь пакет');
    expect(quickTaskText('generateTheme', 'en', undefined)).toContain('the whole package');
  });

  it('keeps the package node readable when its path is empty', () => {
    expect(quickTaskText('checkFacts', 'ru', { title: 'Пакет', path: '' })).toContain('«Пакет»');
  });
});
