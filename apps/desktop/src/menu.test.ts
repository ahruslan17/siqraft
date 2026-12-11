import { describe, expect, it } from 'vitest';

import { buildMenuTemplate, menuLabels } from './menu.js';

function submenuRoles(
  template: ReturnType<typeof buildMenuTemplate>,
  index: number,
): (string | undefined)[] {
  const submenu = template[index]?.submenu;
  if (!Array.isArray(submenu)) {
    return [];
  }
  return submenu.map((item) => (item.type === 'separator' ? 'separator' : (item.role ?? 'click')));
}

/** Comparable shape of a submenu: labels, roles and accelerators, not closures. */
function submenuShape(template: ReturnType<typeof buildMenuTemplate>, index: number): unknown[] {
  const submenu = template[index]?.submenu;
  if (!Array.isArray(submenu)) {
    return [];
  }
  return submenu.map((item) => ({
    label: item.label,
    role: item.role,
    accelerator: item.accelerator,
    type: item.type,
  }));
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

  it('keeps the renderer-driven undo/redo on Linux and Windows', () => {
    for (const platform of ['linux', 'win32'] as const) {
      const template = buildMenuTemplate('en-US', () => {}, platform);
      expect(
        template.map((item) => item.label),
        platform,
      ).toEqual(['File', 'Edit', 'View', 'Help']);
      expect(submenuRoles(template, 1), platform).toEqual([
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
    }
  });

  it('starts the macOS menu with the application menu', () => {
    const template = buildMenuTemplate('en-US', () => {}, 'darwin');
    expect(template[0]?.role).toBe('appMenu');
    expect(template.map((item) => item.label)).toEqual([undefined, 'File', 'Edit', 'View', 'Help']);
  });

  it('uses native editing roles in the macOS Edit menu', () => {
    const template = buildMenuTemplate('ru-RU', () => {}, 'darwin');
    expect(submenuRoles(template, 2)).toEqual([
      'undo',
      'redo',
      'separator',
      'cut',
      'copy',
      'paste',
      'delete',
      'separator',
      'selectAll',
    ]);
    // Roles still carry the localized labels.
    const edit = template[2]?.submenu;
    expect(Array.isArray(edit) && edit[0]?.label).toBe('Отменить');
  });

  it('keeps the File, View and Help menus identical on every platform', () => {
    const linux = buildMenuTemplate('en-US', () => {}, 'linux');
    const darwin = buildMenuTemplate('en-US', () => {}, 'darwin');
    // macOS prepends the application menu.
    const darwinOffset = 1;
    expect(submenuShape(darwin, darwinOffset)).toEqual(submenuShape(linux, 0));
    expect(submenuShape(darwin, darwinOffset + 2)).toEqual(submenuShape(linux, 2));
    expect(submenuShape(darwin, darwinOffset + 3)).toEqual(submenuShape(linux, 3));
  });
});
