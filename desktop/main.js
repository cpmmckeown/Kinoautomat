/**
 * Kinoautomat — desktop game shell
 *
 * This is the whole "app" part of a game exported as a desktop program. Kinoautomat
 * copies it, with settings.json, preload.js, icon.png and the web export (game/),
 * into a copy of its own Electron runtime.
 */

const { app, BrowserWindow, Menu, ipcMain, shell } = require('electron');
const path = require('path');
const settings = require('./settings.json');   // { title, fullscreen }

// Clips can start with sound without waiting for a click
app.commandLine.appendSwitch('autoplay-policy', 'no-user-gesture-required');

let win;

function createWindow() {
  win = new BrowserWindow({
    width: 1280,
    height: 720,
    minWidth: 640,
    minHeight: 360,
    title: settings.title,
    backgroundColor: '#000000',
    fullscreen: !!settings.fullscreen,
    autoHideMenuBar: true,
    icon: path.join(__dirname, 'icon.png'),
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });
  win.loadFile(path.join(__dirname, 'game', 'index.html'));
  // Any link in the game opens in the player's browser, not inside the game window
  win.webContents.setWindowOpenHandler(({ url }) => { shell.openExternal(url); return { action: 'deny' }; });
}

// A Mac app needs its usual menu (so ⌘Q works); Windows and Linux games are cleaner without one
Menu.setApplicationMenu(process.platform === 'darwin'
  ? Menu.buildFromTemplate([{ role: 'appMenu' }, { role: 'windowMenu' }])
  : null);

ipcMain.on('quit', () => app.quit());
ipcMain.on('fullscreen', () => { if (win) win.setFullScreen(!win.isFullScreen()); });

app.whenReady().then(createWindow);
app.on('window-all-closed', () => app.quit());
