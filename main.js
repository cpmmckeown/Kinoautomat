/**
 * Kinoautomat — Electron Main Process
 *
 * The Node.js side of the app: creates the window and does everything
 * that needs the OS (project folders, copying media, exporting games).
 * The editor reaches these through the bridge in preload.js.
 *
 * A project is a folder:
 *   MyGame/
 *     game.json     ← the whole game (scenes, choices, variables, theme)
 *     media/        ← every video, image and sound the game uses
 */

const { app, BrowserWindow, ipcMain, dialog, Menu, shell, nativeImage } = require('electron');
const path = require('path');
const fs   = require('fs');
const fsp  = fs.promises;
const { pathToFileURL } = require('url');
const { execFile } = require('child_process');
const { promisify } = require('util');
const run = promisify(execFile);

const PROJECT_FILE = 'game.json';
const PROJECT_FORMATS = ['kinoautomat', 'fmv-studio'];   // 'fmv-studio' is from before the rename to Kinoautomat
const MEDIA_DIR    = 'media';
const RUNTIME_DIR  = path.join(__dirname, 'runtime').replace('app.asar', 'app.asar.unpacked');
const DESKTOP_DIR  = path.join(__dirname, 'desktop');   // the shell a desktop game runs in

// Names for the computer Kinoautomat is running on, used in menus and export folders
const OS = {
  win32:  { name: 'Windows', files: 'Explorer' },
  darwin: { name: 'Mac',     files: 'Finder' },
  linux:  { name: 'Linux',   files: 'Files' },
}[process.platform] || { name: process.platform, files: 'Files' };

const EXT = {
  video: ['mp4', 'webm', 'm4v', 'mov', 'ogv'],
  image: ['png', 'jpg', 'jpeg', 'webp', 'gif'],
  audio: ['mp3', 'wav', 'ogg', 'm4a', 'aac', 'flac'],
  subtitles: ['srt', 'vtt'],
  font: ['ttf', 'otf', 'woff', 'woff2'],
};
const FONT_TYPES = { ttf: 'font/ttf', otf: 'font/otf', woff: 'font/woff', woff2: 'font/woff2' };

// Let the preview play video with sound without a click first
app.commandLine.appendSwitch('autoplay-policy', 'no-user-gesture-required');

let mainWindow;

function createWindow() {
  mainWindow = new BrowserWindow({
    width:  1500,
    height: 940,
    minWidth:  1000,
    minHeight: 640,
    backgroundColor: '#17171a',
    icon: path.join(__dirname, 'build', 'icon.png'),   // the window and taskbar icon (the .exe's own icon comes from the build)
    webPreferences: {
      preload:          path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration:  false,
      sandbox:          false,
    },
  });
  mainWindow.loadFile(path.join(__dirname, 'editor', 'index.html'));
  if (process.argv.includes('--inspect')) mainWindow.webContents.openDevTools();
  mainWindow.on('closed', () => { mainWindow = null; });
}

app.whenReady().then(() => {
  createWindow();
  buildMenu();
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});

// ─── Menu ─────────────────────────────────────────────────────────────────────
function buildMenu() {
  const send = action => () => mainWindow && mainWindow.webContents.send('menu', action);
  const template = [
    ...(process.platform === 'darwin' ? [{ role: 'appMenu' }] : []),
    {
      label: 'File',
      submenu: [
        { label: 'Start Window',  accelerator: 'CmdOrCtrl+Shift+O', click: send('welcome') },
        { type: 'separator' },
        { label: 'New Project…',  accelerator: 'CmdOrCtrl+N', click: send('new') },
        { label: 'Open Project…', accelerator: 'CmdOrCtrl+O', click: send('open') },
        { type: 'separator' },
        { label: 'Save',          accelerator: 'CmdOrCtrl+S', click: send('save') },
        { label: 'Export for the Web…', accelerator: 'CmdOrCtrl+E', click: send('export') },
        { label: `Export as a ${OS.name} App…`, accelerator: 'CmdOrCtrl+Shift+E', click: send('exportDesktop') },
        { label: `Show Project in ${OS.files}`, click: send('reveal') },
        { type: 'separator' },
        { role: process.platform === 'darwin' ? 'close' : 'quit' },
      ],
    },
    {
      label: 'Edit',
      submenu: [
        { role: 'cut' }, { role: 'copy' }, { role: 'paste' }, { role: 'selectAll' },
      ],
    },
    {
      label: 'View',
      submenu: [
        { role: 'reload' }, { role: 'toggleDevTools' }, { type: 'separator' }, { role: 'togglefullscreen' },
      ],
    },
  ];
  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

// ─── File pickers ─────────────────────────────────────────────────────────────
/**
 * Show the system's file picker. When a native dialog closes, Electron can leave the page
 * without keyboard focus: text boxes look normal but ignore typing until something else is
 * clicked. Handing focus straight back to the window and page prevents that.
 */
async function openDialog(options) {
  const result = await dialog.showOpenDialog(mainWindow, options);
  if (mainWindow) {
    mainWindow.focus();
    mainWindow.webContents.focus();
  }
  return result;
}

// ─── Recent projects ──────────────────────────────────────────────────────────
const recentsFile = () => path.join(app.getPath('userData'), 'recents.json');

async function getRecents() {
  // The app was called FMV Studio before, so its settings lived in a folder of that name. Carry the list over once.
  const oldFile = path.join(app.getPath('appData'), 'FMV Studio', 'recents.json');
  if (!fs.existsSync(recentsFile()) && fs.existsSync(oldFile)) {
    try { await fsp.copyFile(oldFile, recentsFile()); } catch (e) { /* start with an empty list */ }
  }
  try {
    const list = JSON.parse(await fsp.readFile(recentsFile(), 'utf8'));
    return list.filter(r => fs.existsSync(path.join(r.dir, PROJECT_FILE)));
  } catch (e) {
    return [];
  }
}

async function addRecent(dir, title) {
  const list = (await getRecents()).filter(r => r.dir !== dir);
  list.unshift({ dir, title });
  await fsp.writeFile(recentsFile(), JSON.stringify(list.slice(0, 8), null, 2));
}

// ─── Projects ─────────────────────────────────────────────────────────────────
function baseUrl(dir) {
  return pathToFileURL(dir).href.replace(/\/?$/, '/');
}

function safeName(name) {
  return String(name || '').replace(/[<>:"/\\|?*\x00-\x1f]/g, '').trim().replace(/\.+$/, '') || 'Untitled';
}

async function readProject(dir) {
  dir = path.resolve(dir);
  const game = JSON.parse(await fsp.readFile(path.join(dir, PROJECT_FILE), 'utf8'));
  if (!PROJECT_FORMATS.includes(game.format)) throw new Error('That file isn’t a Kinoautomat project.');
  await addRecent(dir, game.title || path.basename(dir));
  return { dir, baseUrl: baseUrl(dir), game };
}

async function writeProject(dir, game) {
  const file = path.join(dir, PROJECT_FILE);
  const tmp  = file + '.tmp';
  await fsp.writeFile(tmp, JSON.stringify(game, null, 2));
  await fsp.rename(tmp, file); // never leave a half-written game.json behind
}

ipcMain.handle('project:new', async (_e, name, game) => {
  const pick = await openDialog({
    title: 'Choose where to keep your project',
    buttonLabel: 'Create project here',
    properties: ['openDirectory', 'createDirectory'],
  });
  if (pick.canceled) return null;
  const dir = path.join(pick.filePaths[0], safeName(name));
  if (fs.existsSync(dir) && (await fsp.readdir(dir)).length) {
    throw new Error(`A folder called “${path.basename(dir)}” already exists there. Pick a different name or place.`);
  }
  await fsp.mkdir(path.join(dir, MEDIA_DIR), { recursive: true });
  await writeProject(dir, game);
  return readProject(dir);
});

ipcMain.handle('project:open', async (_e, dir) => {
  if (!dir) {
    const pick = await openDialog({
      title: 'Open a project — choose its game.json',
      filters: [{ name: 'Kinoautomat project (game.json)', extensions: ['json'] }],
      properties: ['openFile'],
    });
    if (pick.canceled) return null;
    dir = path.dirname(pick.filePaths[0]);
  }
  return readProject(dir);
});

ipcMain.handle('project:save', async (_e, dir, game) => {
  await writeProject(dir, game);
  return true;
});

ipcMain.handle('recents:get', () => getRecents());

// ─── Media ────────────────────────────────────────────────────────────────────
function kindOf(file) {
  const ext = path.extname(file).slice(1).toLowerCase();
  return Object.keys(EXT).find(k => EXT[k].includes(ext)) || null;
}

/** Copy a file into the project's media folder (unless it's already there) and return its project-relative path. */
async function importFile(dir, src) {
  const mediaDir = path.join(dir, MEDIA_DIR);
  await fsp.mkdir(mediaDir, { recursive: true });
  const rel = path.relative(mediaDir, src);
  if (!rel.startsWith('..') && !path.isAbsolute(rel)) {
    return MEDIA_DIR + '/' + rel.split(path.sep).join('/');
  }
  const { name, ext } = path.parse(src);
  const size = (await fsp.stat(src)).size;
  let file = name + ext;
  for (let i = 2; fs.existsSync(path.join(mediaDir, file)); i++) {
    // Same name and size: treat it as the same file rather than making a copy
    if ((await fsp.stat(path.join(mediaDir, file))).size === size) return MEDIA_DIR + '/' + file;
    file = `${name}-${i}${ext}`;
  }
  await fsp.copyFile(src, path.join(mediaDir, file));
  return MEDIA_DIR + '/' + file;
}

ipcMain.handle('media:import', async (_e, dir, paths) => {
  const out = [];
  for (const src of paths) {
    const kind = kindOf(src);
    if (!kind) continue;
    out.push({ kind, file: await importFile(dir, src), name: path.parse(src).name });
  }
  return out;
});

/** Read a text file from the project's media folder (subtitles). */
/** Which of these project files don't exist (for the project checker). */
ipcMain.handle('media:missing', async (_e, dir, files) => files.filter(f => !fs.existsSync(path.join(dir, f))));

ipcMain.handle('media:readText', async (_e, dir, file) => {
  const full = path.resolve(dir, file);
  if (path.relative(dir, full).startsWith('..')) throw new Error('That file isn’t in the project.');
  return (await fsp.readFile(full, 'utf8')).replace(/^\uFEFF/, '');
});

ipcMain.handle('media:choose', async (_e, dir, kind) => {
  const labels = { video: 'Videos', image: 'Images', audio: 'Sounds', subtitles: 'Subtitles (.srt or .vtt)', font: 'Fonts (.ttf, .otf, .woff, .woff2)', visual: 'Pictures and videos' };
  // 'visual': a picture or a video, for things laid over a background that may move (hotspots)
  const extensions = kind === 'visual' ? EXT.image.concat(EXT.video) : EXT[kind] || [];
  const pick = await openDialog({
    title: 'Choose a file',
    filters: [{ name: labels[kind] || 'Media', extensions }],
    properties: ['openFile'],
  });
  if (pick.canceled) return null;
  return importFile(dir, pick.filePaths[0]);
});

// ─── Export ───────────────────────────────────────────────────────────────────
/** Every media file the game refers to, so export only copies what's needed. */
function usedMedia(game) {
  const files = new Set();
  const add = f => { if (f) files.add(f); };
  const addLines = list => (list || []).forEach(l => { add(l.image); add(l.sound); });   // a conversation
  const addActions = list => (list || []).forEach(a => {
    if (a.type === 'sound') add(a.file);
    if (a.type === 'talk') addLines(a.lines);
    if (a.type === 'if') { addActions(a.then); addActions(a.else); }
  });
  (game.scenes || []).forEach(s => {
    if (s.media && s.media.type !== 'none') add(s.media.file);
    if (s.music && s.music.action === 'play') add(s.music.file);
    addActions(s.actions);
    addLines((s.dialogue || {}).lines);
    (s.panels || []).forEach(p => { if (p.kind !== 'text') add(p.file); addActions(p.actions); });
    (s.moments || []).forEach(m => addActions(m.actions));
    (s.tiles || []).forEach(t => { add(t.video); add(t.poster); addActions(t.actions); });
    (s.hotspots || []).forEach(h => {
      add(h.image);
      add(h.layer);   // a puzzle slot's picture of its piece in place
      add(h.outline); // a hotspot's outline, shown on hover
      addActions(h.actions);
      if (h.hoverMode === 'own') add(h.hoverSound);
      if (h.clickMode === 'own') add(h.clickSound);
    });
    (s.pages || []).forEach(p => add(p.image));
    (s.uses || []).forEach(u => addActions(u.actions));
    addActions(s.clickActions);
    addActions(s.solvedActions);
    addActions((s.linger || {}).actions);
    (s.pages || []).forEach(pg => (pg.clues || []).forEach(c => addActions(c.actions)));
  });
  (game.items || []).forEach(i => add(i.image));
  ((game.frame || {}).pieces || []).forEach(p => { if (p.kind !== 'text') add(p.file); });
  (game.characters || []).forEach(c => add(c.image));
  add((game.inventory || {}).icon);
  add((game.inventory || {}).iconOpen);
  ['hotspotSound', 'hotspotClickSound', 'choiceSound', 'choiceClickSound'].forEach(k => add((game.theme || {})[k]));
  return [...files];
}

/** Ask where to put an export. (Smoke tests set KINOAUTOMAT_EXPORT_TO to skip the dialog.) */
async function chooseExportFolder(title) {
  if (process.env.KINOAUTOMAT_EXPORT_TO) return process.env.KINOAUTOMAT_EXPORT_TO;
  const pick = await openDialog({
    title, buttonLabel: 'Export here', properties: ['openDirectory', 'createDirectory'],
  });
  return pick.canceled ? null : pick.filePaths[0];
}

/** Write the web version of a game into `out`. A desktop app has exactly this inside it too. */
/** The Maker's own font files the game uses (not the built-in ones). */
function fontFiles(game) {
  const t = game.theme || {};
  return [t.font === 'file' && t.fontFile, t.titleFont === 'file' && t.titleFontFile].filter(Boolean);
}

async function writeWebGame(dir, game, out) {
  const missing = [];
  await fsp.mkdir(path.join(out, MEDIA_DIR), { recursive: true });
  for (const f of ['index.html', 'player.js', 'player.css']) {
    await fsp.writeFile(path.join(out, f), await fsp.readFile(path.join(RUNTIME_DIR, f)));
  }
  // The Maker's own fonts go inside game.js itself, so they can't be left behind when the folder is
  // uploaded (to itch.io, say), and no browser can refuse to load them from a file on disk.
  const fontData = {};
  for (const file of new Set(fontFiles(game))) {
    const src = path.join(dir, file);
    if (!fs.existsSync(src)) { missing.push(file); continue; }
    const type = FONT_TYPES[path.extname(file).slice(1).toLowerCase()] || 'font/ttf';
    fontData[file] = `data:${type};base64,${(await fsp.readFile(src)).toString('base64')}`;
  }
  // The game data ships as a script so the game runs by double-clicking index.html
  const data = JSON.stringify(Object.assign({}, game, { fontData })).replace(/</g, '\\u003c');
  await fsp.writeFile(path.join(out, 'game.js'), `window.FMV_GAME = ${data};\n`);

  // The built-in fonts the game uses, with their licences, so the game needs no internet
  const fontDir = path.join(RUNTIME_DIR, 'fonts');
  for (const font of new Set([(game.theme || {}).font, (game.theme || {}).titleFont])) {
    if (!font || font === 'system' || !fs.existsSync(path.join(fontDir, font + '.css'))) continue;
    await fsp.mkdir(path.join(out, 'fonts', 'licenses'), { recursive: true });
    for (const f of await fsp.readdir(fontDir)) {
      if (f === font + '.css' || f.startsWith(font + '-')) await fsp.copyFile(path.join(fontDir, f), path.join(out, 'fonts', f));
    }
    await fsp.copyFile(path.join(fontDir, 'licenses', font + '.txt'), path.join(out, 'fonts', 'licenses', font + '.txt'));
  }

  for (const file of usedMedia(game)) {
    const src = path.join(dir, file);
    if (!fs.existsSync(src)) { missing.push(file); continue; }
    const dest = path.join(out, file);
    await fsp.mkdir(path.dirname(dest), { recursive: true });
    await fsp.copyFile(src, dest);
  }
  return missing;
}

ipcMain.handle('game:export', async (_e, dir, game) => {
  const parent = await chooseExportFolder('Choose where to put the finished game');
  if (!parent) return null;
  const out = path.join(parent, safeName(game.title) + ' (web)');
  const missing = await writeWebGame(dir, game, out);
  return { out, run: path.join(out, 'index.html'), missing };
});

// ─── Desktop apps ─────────────────────────────────────────────────────────────
// Kinoautomat is itself an Electron app, so a desktop game is made by copying Kinoautomat's
// own Electron runtime and putting the game in place of the editor. No build tools, no
// downloads, and the game runs on exactly the engine the preview used. It makes an app for
// the kind of computer Kinoautomat is running on.

const MARKER = '.kinoautomat-build';   // marks a folder as ours, so re-exporting may replace it
const OLD_MARKER = '.fmv-studio-build';   // the same, left by exports made before the rename to Kinoautomat

/** The game's icon as square PNGs, from the project's chosen picture or Kinoautomat's own. */
function iconImages(dir, game, sizes) {
  const chosen = game.desktop && game.desktop.icon ? path.join(dir, game.desktop.icon) : '';
  let img = chosen && fs.existsSync(chosen) ? nativeImage.createFromPath(chosen) : nativeImage.createEmpty();
  if (img.isEmpty()) img = nativeImage.createFromPath(path.join(__dirname, 'build', 'icon.png'));
  const { width, height } = img.getSize();
  const side = Math.min(width, height);   // crop to the middle square rather than squash
  img = img.crop({ x: Math.floor((width - side) / 2), y: Math.floor((height - side) / 2), width: side, height: side });
  return sizes.map(size => [size, img.resize({ width: size, height: size, quality: 'best' }).toPNG()]);
}

/** A Windows .ico holding PNG images (allowed since Windows Vista). */
function toIco(images) {
  const head = Buffer.alloc(6);
  head.writeUInt16LE(1, 2);
  head.writeUInt16LE(images.length, 4);
  const entries = Buffer.alloc(16 * images.length);
  let offset = 6 + entries.length;
  images.forEach(([size, png], i) => {
    const o = i * 16;
    entries.writeUInt8(size >= 256 ? 0 : size, o);       // 0 means 256
    entries.writeUInt8(size >= 256 ? 0 : size, o + 1);
    entries.writeUInt16LE(1, o + 4);
    entries.writeUInt16LE(32, o + 6);
    entries.writeUInt32LE(png.length, o + 8);
    entries.writeUInt32LE(offset, o + 12);
    offset += png.length;
  });
  return Buffer.concat([head, entries, ...images.map(([, png]) => png)]);
}

/** A Mac .icns holding PNG images. */
function toIcns(images) {
  const types = { 16: 'icp4', 32: 'icp5', 64: 'icp6', 128: 'ic07', 256: 'ic08', 512: 'ic09', 1024: 'ic10' };
  const parts = images.map(([size, png]) => {
    const h = Buffer.alloc(8);
    h.write(types[size], 0, 'ascii');
    h.writeUInt32BE(png.length + 8, 4);
    return Buffer.concat([h, png]);
  });
  const body = Buffer.concat(parts);
  const h = Buffer.alloc(8);
  h.write('icns', 0, 'ascii');
  h.writeUInt32BE(body.length + 8, 4);
  return Buffer.concat([h, body]);
}

const xml = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const slug = s => String(s).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'game';

ipcMain.handle('game:exportDesktop', async (_e, dir, game) => {
  const parent = await chooseExportFolder(`Choose where to put the ${OS.name} app`);
  if (!parent) return null;
  const mac = process.platform === 'darwin';
  const win = process.platform === 'win32';
  const name = safeName(game.title);
  const out = path.join(parent, `${name} (${OS.name})`);

  if (fs.existsSync(out)) {
    if (!fs.existsSync(path.join(out, MARKER)) && !fs.existsSync(path.join(out, OLD_MARKER))) {
      throw new Error(`A folder called “${path.basename(out)}” is already there. Move it, or export somewhere else.`);
    }
    await fsp.rm(out, { recursive: true, force: true });   // an earlier export of this game: replace it
  }

  // 1. Copy the Electron runtime Kinoautomat is running on, leaving out Kinoautomat itself
  const source    = mac ? path.resolve(process.execPath, '..', '..', '..') : path.dirname(process.execPath);
  const target    = mac ? path.join(out, name + '.app') : out;
  const sourceRes = mac ? path.join(source, 'Contents', 'Resources') : path.join(source, 'resources');
  const resources = mac ? path.join(target, 'Contents', 'Resources') : path.join(target, 'resources');
  const skip = new Set(['app.asar', 'app.asar.unpacked', 'default_app.asar', 'app'].map(n => path.join(sourceRes, n)));
  await fsp.mkdir(out, { recursive: true });
  await fsp.cp(source, target, {
    recursive: true,
    verbatimSymlinks: true,   // Mac frameworks are full of symlinks that must stay symlinks
    filter: src => !skip.has(path.resolve(src)) && !/^(Uninstall |elevate.exe$)/.test(path.basename(src)),   // installer leftovers
  });

  // 2. The game, and the small shell that opens it in a window
  const appDir = path.join(resources, 'app');
  const missing = await writeWebGame(dir, game, path.join(appDir, 'game'));
  for (const f of ['main.js', 'preload.js']) await fsp.copyFile(path.join(DESKTOP_DIR, f), path.join(appDir, f));
  const desktop = game.desktop || {};
  await fsp.writeFile(path.join(appDir, 'settings.json'), JSON.stringify({ title: game.title, fullscreen: !!desktop.fullscreen }, null, 2));
  // productName also names the folder the game keeps its saves in, so each game gets its own
  await fsp.writeFile(path.join(appDir, 'package.json'), JSON.stringify({
    name: slug(game.title), productName: game.title, version: '1.0.0', main: 'main.js',
  }, null, 2));
  await fsp.writeFile(path.join(appDir, 'icon.png'), iconImages(dir, game, [256])[0][1]);

  // 3. Give the program the game's name and icon
  let program;
  const warnings = [];
  if (mac) {
    program = target;
    await fsp.writeFile(path.join(resources, 'game.icns'), toIcns(iconImages(dir, game, [16, 32, 64, 128, 256, 512, 1024])));
    const plistFile = path.join(target, 'Contents', 'Info.plist');
    let plist = await fsp.readFile(plistFile, 'utf8');
    const setKey = (key, value) => {
      const re = new RegExp(`(<key>${key}</key>\\s*<string>)[^<]*(</string>)`);
      plist = re.test(plist) ? plist.replace(re, (m, open, close) => open + xml(value) + close)
        : plist.replace('<dict>', `<dict>\n\t<key>${key}</key>\n\t<string>${xml(value)}</string>`);
    };
    setKey('CFBundleName', game.title);
    setKey('CFBundleDisplayName', game.title);
    setKey('CFBundleIdentifier', 'com.kinoautomat.game.' + slug(game.title));
    setKey('CFBundleIconFile', 'game.icns');
    await fsp.writeFile(plistFile, plist);
    // Changing an app breaks its signature, and Apple Silicon Macs won't run an unsigned app.
    // An "ad-hoc" signature, made here on the Mac, fixes that (players still right-click → Open the first time).
    try { await run('codesign', ['--force', '--deep', '--sign', '-', target]); }
    catch (e) { warnings.push('The app couldn’t be signed, so newer Macs may refuse to open it.'); }
  } else {
    const exe = path.basename(process.execPath);
    program = path.join(target, win ? name + '.exe' : name);
    await fsp.rename(path.join(target, exe), program);
    if (win) {
      const ico = path.join(out, 'icon.ico');
      await fsp.writeFile(ico, toIco(iconImages(dir, game, [16, 24, 32, 48, 64, 128, 256])));
      const rcedit = path.join(__dirname, 'node_modules', 'rcedit', 'bin', 'rcedit-x64.exe').replace('app.asar', 'app.asar.unpacked');
      try {
        await run(rcedit, [program, '--set-icon', ico,
          '--set-version-string', 'ProductName', game.title,
          '--set-version-string', 'FileDescription', game.title,
          '--set-version-string', 'OriginalFilename', name + '.exe',
          '--set-version-string', 'InternalName', name,
          '--set-version-string', 'CompanyName', '',
          '--set-file-version', '1.0.0', '--set-product-version', '1.0.0']);
      } catch (e) {
        warnings.push('The game’s icon couldn’t be added to the program, so it shows Kinoautomat’s.');
      }
      await fsp.rm(ico, { force: true });
    }
  }

  await fsp.writeFile(path.join(out, MARKER), 'Made by Kinoautomat. Exporting this game again replaces this folder.\n');
  return { out, run: program, missing, warnings, os: OS.name };
});

// ─── Shell ────────────────────────────────────────────────────────────────────
ipcMain.handle('shell:open', (_e, target) => shell.openPath(target));
