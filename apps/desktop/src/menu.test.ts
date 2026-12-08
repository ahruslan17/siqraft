import { describe, expect, it } from 'vitest';

import { buildMenuTemplate, menuLabels } from './menu.js';

describe('menuLabels', () => {
  it('uses Russian for ru locales and English otherwise', () => {
    expect(menuLabels('ru').file).toBe('Файл');
    expect(menuLabels('ru-RU').edit).toBe('Правка');
    expect(menuLabels('en-US').file).toBe('File');
    expect(menuLabels('de-DE').file).toBe('File');
  });
});

describe('buildMenuTemplate', () => {
  it('builds the four top-level menus in both languages', () => {
    expect(buildMenuTemplate('ru-RU', () => {}).map((item) => item.label)).toEqual([
      'Файл',
      'Правка',
      'Вид',
      'Справка',
    ]);
    expect(buildMenuTemplate('en-US', () => {}).map((item) => item.label)).toEqual([
      'File',
      'Edit',
      'View',
      'Help',
    ]);
  });
});
