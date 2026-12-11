import type { MenuItemConstructorOptions } from 'electron';

/** Commands the renderer handles; they mirror the web `DesktopMenuCommand`. */
export type DesktopMenuCommand =
  'file.new' | 'file.open' | 'file.save' | 'file.saveAs' | 'edit.undo' | 'edit.redo' | 'help.about';

export interface MenuLabels {
  readonly file: string;
  readonly fileNew: string;
  readonly fileOpen: string;
  readonly fileSave: string;
  readonly fileSaveAs: string;
  readonly fileExit: string;
  readonly edit: string;
  readonly editUndo: string;
  readonly editRedo: string;
  readonly editCut: string;
  readonly editCopy: string;
  readonly editPaste: string;
  readonly editDelete: string;
  readonly editSelectAll: string;
  readonly view: string;
  readonly viewReload: string;
  readonly viewForceReload: string;
  readonly viewDevTools: string;
  readonly viewActualSize: string;
  readonly viewZoomIn: string;
  readonly viewZoomOut: string;
  readonly viewFullscreen: string;
  readonly help: string;
  readonly helpAbout: string;
  readonly unsavedMessage: string;
  readonly unsavedDetail: string;
  readonly unsavedSave: string;
  readonly unsavedDiscard: string;
  readonly unsavedCancel: string;
  readonly dialogOpenTitle: string;
  readonly dialogSaveTitle: string;
}

const RU: MenuLabels = {
  file: 'Файл',
  fileNew: 'Новый',
  fileOpen: 'Открыть…',
  fileSave: 'Сохранить',
  fileSaveAs: 'Сохранить как…',
  fileExit: 'Выход',
  edit: 'Правка',
  editUndo: 'Отменить',
  editRedo: 'Повторить',
  editCut: 'Вырезать',
  editCopy: 'Копировать',
  editPaste: 'Вставить',
  editDelete: 'Удалить',
  editSelectAll: 'Выделить всё',
  view: 'Вид',
  viewReload: 'Перезагрузить',
  viewForceReload: 'Перезагрузить без кэша',
  viewDevTools: 'Инструменты разработчика',
  viewActualSize: 'Масштаб 100%',
  viewZoomIn: 'Увеличить',
  viewZoomOut: 'Уменьшить',
  viewFullscreen: 'Полный экран',
  help: 'Справка',
  helpAbout: 'О программе',
  unsavedMessage: 'Закрыть пакет без сохранения?',
  unsavedDetail: 'В пакете есть несохранённые изменения.',
  unsavedSave: 'Сохранить',
  unsavedDiscard: 'Не сохранять',
  unsavedCancel: 'Отмена',
  dialogOpenTitle: 'Открыть пакет',
  dialogSaveTitle: 'Сохранить пакет',
};

const EN: MenuLabels = {
  file: 'File',
  fileNew: 'New',
  fileOpen: 'Open…',
  fileSave: 'Save',
  fileSaveAs: 'Save As…',
  fileExit: 'Exit',
  edit: 'Edit',
  editUndo: 'Undo',
  editRedo: 'Redo',
  editCut: 'Cut',
  editCopy: 'Copy',
  editPaste: 'Paste',
  editDelete: 'Delete',
  editSelectAll: 'Select All',
  view: 'View',
  viewReload: 'Reload',
  viewForceReload: 'Force Reload',
  viewDevTools: 'Developer Tools',
  viewActualSize: 'Actual Size',
  viewZoomIn: 'Zoom In',
  viewZoomOut: 'Zoom Out',
  viewFullscreen: 'Full Screen',
  help: 'Help',
  helpAbout: 'About',
  unsavedMessage: 'Close the package without saving?',
  unsavedDetail: 'The package has unsaved changes.',
  unsavedSave: 'Save',
  unsavedDiscard: "Don't Save",
  unsavedCancel: 'Cancel',
  dialogOpenTitle: 'Open package',
  dialogSaveTitle: 'Save package',
};

/** Russian for `ru*` locales; English for everything else. */
export function menuLabels(locale: string): MenuLabels {
  return locale.toLowerCase().startsWith('ru') ? RU : EN;
}

/**
 * Application menu. File, document undo/redo and Help → About are sent to the
 * renderer; the remaining entries are standard Electron roles.
 *
 * macOS gets the conventional application menu first (`role: 'appMenu'` fills
 * About/Hide/Quit and localizes them). Its Edit menu uses native roles for
 * undo/redo, because a custom accelerator would keep Cmd+Z away from the
 * focused input field. Linux and Windows keep the renderer-driven undo/redo.
 */
export function buildMenuTemplate(
  locale: string,
  send: (command: DesktopMenuCommand) => void,
  platform: NodeJS.Platform = process.platform,
): MenuItemConstructorOptions[] {
  const labels = menuLabels(locale);
  const isMac = platform === 'darwin';

  const editMenu: MenuItemConstructorOptions = isMac
    ? {
        label: labels.edit,
        submenu: [
          { label: labels.editUndo, role: 'undo' },
          { label: labels.editRedo, role: 'redo' },
          { type: 'separator' },
          { label: labels.editCut, role: 'cut' },
          { label: labels.editCopy, role: 'copy' },
          { label: labels.editPaste, role: 'paste' },
          { label: labels.editDelete, role: 'delete' },
          { type: 'separator' },
          { label: labels.editSelectAll, role: 'selectAll' },
        ],
      }
    : {
        label: labels.edit,
        submenu: [
          {
            label: labels.editUndo,
            accelerator: 'CmdOrCtrl+Z',
            click: () => send('edit.undo'),
          },
          {
            label: labels.editRedo,
            accelerator: 'CmdOrCtrl+Shift+Z',
            click: () => send('edit.redo'),
          },
          { type: 'separator' },
          { label: labels.editCut, role: 'cut' },
          { label: labels.editCopy, role: 'copy' },
          { label: labels.editPaste, role: 'paste' },
          { label: labels.editDelete, role: 'delete' },
          { type: 'separator' },
          { label: labels.editSelectAll, role: 'selectAll' },
        ],
      };

  return [
    ...(isMac ? [{ role: 'appMenu' } as MenuItemConstructorOptions] : []),
    {
      label: labels.file,
      submenu: [
        {
          label: labels.fileNew,
          accelerator: 'CmdOrCtrl+N',
          click: () => send('file.new'),
        },
        {
          label: labels.fileOpen,
          accelerator: 'CmdOrCtrl+O',
          click: () => send('file.open'),
        },
        { type: 'separator' },
        {
          label: labels.fileSave,
          accelerator: 'CmdOrCtrl+S',
          click: () => send('file.save'),
        },
        {
          label: labels.fileSaveAs,
          accelerator: 'CmdOrCtrl+Shift+S',
          click: () => send('file.saveAs'),
        },
        { type: 'separator' },
        { label: labels.fileExit, role: 'quit' },
      ],
    },
    editMenu,
    {
      label: labels.view,
      submenu: [
        { label: labels.viewReload, role: 'reload' },
        { label: labels.viewForceReload, role: 'forceReload' },
        { label: labels.viewDevTools, role: 'toggleDevTools' },
        { type: 'separator' },
        { label: labels.viewActualSize, role: 'resetZoom' },
        { label: labels.viewZoomIn, role: 'zoomIn' },
        { label: labels.viewZoomOut, role: 'zoomOut' },
        { type: 'separator' },
        { label: labels.viewFullscreen, role: 'togglefullscreen' },
      ],
    },
    {
      label: labels.help,
      submenu: [{ label: labels.helpAbout, click: () => send('help.about') }],
    },
  ];
}
