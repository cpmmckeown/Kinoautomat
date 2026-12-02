// Renders build/icon.svg to build/icon.png (1024×1024), which electron-builder turns into the app icons.
// Run with: npx electron scripts/render-icon.js
const { app, BrowserWindow } = require('electron');
const fs = require('fs');
const path = require('path');

app.whenReady().then(async () => {
  const svg = path.join(__dirname, '..', 'build', 'icon.svg');
  const win = new BrowserWindow({ width: 1024, height: 1024, show: false, transparent: true, frame: false,
    webPreferences: { offscreen: true } });
  await win.loadURL('data:text/html,' + encodeURIComponent(
    `<style>html,body{margin:0;background:transparent}</style>${fs.readFileSync(svg, 'utf8')}`));
  await new Promise(r => setTimeout(r, 500));
  const img = (await win.webContents.capturePage()).resize({ width: 1024, height: 1024 });
  fs.writeFileSync(path.join(__dirname, '..', 'build', 'icon.png'), img.toPNG());
  app.quit();
});
