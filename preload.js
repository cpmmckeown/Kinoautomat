/**
 * Kinoautomat — Preload Bridge
 *
 * The only place the editor (renderer) touches the OS. Each function
 * here maps to one ipcMain handler in main.js. To add an OS-level
 * feature: add the handler there, then expose it here.
 */

const { contextBridge, ipcRenderer, webUtils } = require('electron');

contextBridge.exposeInMainWorld('studio', {
  version: require('./package.json').version,

  newProject:   (name, game) => ipcRenderer.invoke('project:new', name, game),
  openProject:  dir          => ipcRenderer.invoke('project:open', dir),
  saveProject:  (dir, game)  => ipcRenderer.invoke('project:save', dir, game),
  getRecents:   ()           => ipcRenderer.invoke('recents:get'),

  importMedia:  (dir, paths) => ipcRenderer.invoke('media:import', dir, paths),
  chooseMedia:  (dir, kind)  => ipcRenderer.invoke('media:choose', dir, kind),
  readText:     (dir, file)  => ipcRenderer.invoke('media:readText', dir, file),
  missingFiles: (dir, files) => ipcRenderer.invoke('media:missing', dir, files),

  exportGame:   (dir, game)  => ipcRenderer.invoke('game:export', dir, game),
  exportDesktop:(dir, game)  => ipcRenderer.invoke('game:exportDesktop', dir, game),

  /** 'win32' | 'darwin' | 'linux' — for wording ("Finder" or "Explorer") and the export options. */
  platform: process.platform,
  openPath:     target       => ipcRenderer.invoke('shell:open', target),

  /** Real path of a file dragged in from the desktop. */
  pathForFile:  file => webUtils.getPathForFile(file),

  onMenu: handler => ipcRenderer.on('menu', (_e, action) => handler(action)),
});
