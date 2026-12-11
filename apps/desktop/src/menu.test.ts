import { describe, expect, it } from 'vitest';
import type { MenuItemConstructorOptions } from 'electron';

import { buildMenuTemplate, menuLabels } from './menu.js';

type Template = MenuItemConstructorOptions[];

function submenu(template: Template, index: number): MenuItemConstructorOptions[] | undefined {
  const value = template[index]?.submenu;
  return Array.isArray(value) ? value : undefined;
}

function submenuRoles(template: Template, index: number): (string | undefined)[] {
  return (submenu(template, index) ?? []).map((item) =>
    item.type === 'separator' ? 'separator' : (item.role ?? 'click'),
  );
}

/** Comparable shape of a submenu: labels, roles and accelerators, not closures. */
function submenuShape(template: Template, index: number): unknown[] {
  return (submenu(template, index) ?? []).map((item) => ({
    label: item.label,
    role: item.role,
    accelerator: item.accelerator,
    type: item.type,
  }));
}

function invokeItemClick(template: Template, menuIndex: number, itemIndex: number): void {
  const click = submenu(template, menuIndex)?.[itemIndex]?.click as unknown as
    (() => void) | undefined;
  click?.();
}

describe('menuLabels', () => {
  it('uses Russian for ru locales and English otherwise', () => {
    expect(menuLabels('ru').file).toBe('Файл');
    expect(menuLabels('ru-RU').edit).toBe('Правка');
    expect(menuLabels('en-US').file).toBe('File');
    expect(menuLabels('de-DE').file).toBe('File');
  });
});

describe('buildMenuTemplate', () => {
  it('builds the four top-level menus in both languages on Linux', () => {
    expect(buildMenuTemplate('ru-RU', () => {}, 'linux').map((item) => item.label)).toEqual([
      'Файл',
      'Правка',
      'Вид',
      'Справка',
    ]);
    expect(buildMenuTemplate('en-US', () => {}, 'linux').map((item) => item.label)).toEqual([
      'File',
      'Edit',
      'View',
      'Help',
    ]);
  });

  it('keeps the renderer-driven undo/redo with accelerators on every platform', () => {
    for (const platform of ['linux', 'win32', 'darwin'] as const) {
      const offset = platform === 'darwin' ? 1 : 0;
      const template = buildMenuTemplate('en-US', () => {}, platform);
      expect(submenuRoles(template, offset + 1), platform).toEqual([
        'click',
        'click',
        'separator',
        'cut',
        'copy',
        'paste',
        'delete',
        'separator',
        'selectAll',
      ]);
      const edit = submenu(template, offset + 1) ?? [];
      expect(edit[0]?.accelerator, platform).toBe('CmdOrCtrl+Z');
      expect(edit[1]?.accelerator, platform).toBe('CmdOrCtrl+Shift+Z');
    }
  });

  it('sends document undo/redo commands on macOS as well', () => {
    const sent: string[] = [];
    const template = buildMenuTemplate('en-US', (command) => sent.push(command), 'darwin');
    invokeItemClick(template, 2, 0);
    invokeItemClick(template, 2, 1);
    expect(sent).toEqual(['edit.undo', 'edit.redo']);
  });

  it('prepends the application menu on macOS and keeps the rest identical', () => {
    const linux = buildMenuTemplate('en-US', () => {}, 'linux');
    const darwin = buildMenuTemplate('en-US', () => {}, 'darwin');

    expect(darwin[0]?.role).toBe('appMenu');
    expect(darwin.slice(1).map((item) => item.label)).toEqual(linux.map((item) => item.label));
    for (let index = 0; index < linux.length; index += 1) {
      expect(submenuShape(darwin, index + 1)).toEqual(submenuShape(linux, index));
    }
  });
});
