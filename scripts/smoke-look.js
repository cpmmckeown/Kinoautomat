// Smoke test for the Look workspace and fonts. Makes its own project in <outDir>/project (a background
// picture, and a font file copied from the computer), then: opens the Look workspace, checks each part of
// the interface shows in its preview, changes settings and a starter look, tries a computer font and the
// font file, and exports the game. The export is opened from disk to check the font file is packed inside
// it and loads. Run with:
//   npx electron scripts/smoke-look.js <outDir> [path/to/a/font.ttf]
const { app, BrowserWindow, nativeImage } = require('electron');
const path = require('path');
const fs = require('fs');
const outDir = path.resolve(process.argv[2] || 'smoke-look-out');
const fontSrc = process.argv[3] || '/System/Library/Fonts/Supplemental/Apple Chancery.ttf';
const projectDir = path.join(outDir, 'project');
const exportDir = path.join(outDir, 'export');
const media = path.join(projectDir, 'media');
process.env.KINOAUTOMAT_EXPORT_TO = exportDir;
app.disableHardwareAcceleration();
app.setPath('userData', path.join(outDir, 'userdata'));
require('../main.js');
const wait = ms => new Promise(r => setTimeout(r, ms));
const log = [];

function makeProject() {
  fs.rmSync(projectDir, { recursive: true, force: true });   // not outDir: the app is using userdata in there
  fs.rmSync(exportDir, { recursive: true, force: true });
  fs.mkdirSync(media, { recursive: true });
  const w = 1920, h = 1080, px = Buffer.alloc(w * h * 4);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = (y * w + x) * 4;
    px[i] = 120 + (x / w) * 100; px[i + 1] = 80; px[i + 2] = 40 + (y / h) * 60; px[i + 3] = 255;   // BGRA
  }
  fs.writeFileSync(path.join(media, 'room.png'), nativeImage.createFromBitmap(px, { width: w, height: h }).toPNG());
  fs.copyFileSync(fontSrc, path.join(media, 'My Font.ttf'));   // a space in the name, on purpose
  const game = {
    format: 'kinoautomat', version: 1, id: 'game_look', title: 'Look test', startScene: 'room',
    items: [{ id: 'i1', name: 'Brass key', image: '' }],
    scenes: [{ id: 'room', name: 'Room', type: 'video', x: 80, y: 80, media: { type: 'image', file: 'media/room.png', fit: 'cover' },
      choices: [{ id: 'c1', label: 'Leave', target: 'room', condition: null, actions: [] }] }],
  };
  fs.writeFileSync(path.join(projectDir, 'game.json'), JSON.stringify(game, null, 2));
}

app.whenReady().then(async () => {
  makeProject();
  await wait(1000);
  const win = BrowserWindow.getAllWindows().find(w => w.isVisible()) || BrowserWindow.getAllWindows()[0];
  const wc = win.webContents;
  wc.on('console-message', e => { if (e.level === 'error' || e.level === 3) log.push(`[console error] ${e.message}`); });
  const run = code => wc.executeJavaScript(code);
  const look = code => run(`document.getElementById('lookFrame').contentWindow.eval(${JSON.stringify(code)})`);
  const check = (label, ok, detail) => log.push(`${ok ? 'PASS' : 'FAIL'} ${label}${detail ? ' — ' + detail : ''}`);
  const shot = async name => { try { fs.writeFileSync(path.join(outDir, name), (await wc.capturePage()).toPNG()); } catch (e) { /* no screenshot */ } };

  try {
    await run(`studio.openProject(${JSON.stringify(projectDir)}).then(p => { Studio.store.load(p); document.getElementById('welcome').hidden = true; })`);
    await wait(1200);

    // ── Opening it ──
    await run(`document.getElementById('btnLook').click()`); await wait(1500);
    const opened = await run(`JSON.stringify({ shown: !document.getElementById('lookView').hidden,
      tabs: [...document.querySelectorAll('#lookTabs button')].map(b => b.textContent),
      sections: [...document.querySelectorAll('#lookPanel h3')].map(h => h.textContent) })`);
    check('the Look button opens the workspace, with a tab for each part', /"shown":true/.test(opened) && opened.includes('Subtitles') && opened.includes('Choice buttons'), opened);

    // ── Every part shows in the preview ──
    const visible = {
      choices: `document.querySelectorAll('.fmv-choices.on .fmv-choice').length === 3 && document.querySelector('.fmv-timer.on') !== null`,
      question: `document.querySelector('.fmv-prompt.on').textContent.length > 0 && document.querySelectorAll('.fmv-choices.on .fmv-choice').length === 3`,
      message: `getComputedStyle(document.querySelector('.fmv-say')).opacity === '1'`,
      items: `document.querySelector('.fmv-inventory.on .fmv-item span').textContent === 'Brass key' && document.querySelector('.fmv-bag.on') !== null`,
      closeup: `document.querySelector('.fmv-closeup.on .fmv-mark.lit') !== null`,
      menu: `document.querySelector('.fmv-menu.on .fmv-menu-title').textContent === 'Look test'`,
      subtitles: `document.querySelector('.fmv-subs.on span').textContent.length > 0`,
    };
    const seen = [];
    for (const [part, test] of Object.entries(visible)) {
      await run(`document.querySelector('#lookTabs [data-part="${part}"]').click()`); await wait(500);
      if (await look(test)) seen.push(part);
      if (part === 'items') await shot('look-items.png');
    }
    check('each tab shows its part of the interface in the preview', seen.length === 7, 'shown: ' + seen.join(', '));
    const bg = await look(`(document.querySelector('.fmv-media.on') || {}).src || ''`);
    check('the preview is drawn over a still from the game', bg.endsWith('room.png'), bg);

    // ── Changing things ──
    await run(`document.querySelector('#lookTabs [data-part="choices"]').click()`); await wait(400);
    await run(`{ const t = Studio.store.game.theme; t.buttonColor = '#ff0000'; t.buttonOpacity = 1; t.buttonBorderWidth = 6; t.buttonCaps = true; Studio.store.commit('edit') }`);
    await wait(500);
    const btn = await look(`(() => { const s = getComputedStyle(document.querySelector('.fmv-choice')); return JSON.stringify([s.backgroundColor, s.borderTopWidth, s.textTransform]); })()`);
    check('a change shows in the preview straight away', btn === '["rgb(255, 0, 0)","6px","uppercase"]', btn);

    await run(`Studio.store.applyLook(Studio.store.game.theme, 'pixel'); Studio.store.commit('structure')`); await wait(800);
    const pixel = await look(`(() => { const s = getComputedStyle(document.querySelector('.fmv-choice')); return JSON.stringify([s.fontFamily, s.borderTopWidth, s.borderTopLeftRadius]); })()`);
    check('a starter look changes the whole look', pixel.includes('Press Start 2P') && pixel.includes('"4px","0px"'), pixel);
    await run(`Studio.store.undo()`); await wait(600);
    const undone = await run(`Studio.store.game.theme.font + ' ' + Studio.store.game.theme.buttonColor`);
    check('undo takes a starter look back off', undone === 'system #ff0000', undone);

    await run(`Studio.store.game.theme.font = 'georgia'; Studio.store.commit('structure')`); await wait(500);
    const georgia = await look(`getComputedStyle(document.querySelector('.fmv-choice')).fontFamily`);
    check('a computer font comes with look-alikes to fall back on', /^Georgia, "Times New Roman", "Liberation Serif", serif$/.test(georgia), georgia);

    // ── The Maker's own font ──
    await run(`{ const t = Studio.store.game.theme; t.font = 'file'; t.fontFile = 'media/My Font.ttf'; t.titleFont = 'cinzel'; Studio.store.commit('structure') }`);
    await wait(1500);
    const own = await look(`(async () => { await document.fonts.ready; const f = [...document.fonts].find(x => x.family.includes('KAM font'));
      return JSON.stringify({ status: f && f.status, family: getComputedStyle(document.querySelector('.fmv-choice')).fontFamily }); })()`);
    check('a font file loads in the preview', /"status":"loaded"/.test(own) && /KAM font \d.*sans-serif/.test(own), own);
    const panel = await run(`JSON.stringify({ file: (document.querySelector('#lookPanel .file-name') || {}).textContent, hint: document.getElementById('lookPanel').textContent.includes('packed inside the exported game') })`);
    check('the panel shows the font file and says it will be packed', panel === '{"file":"My Font.ttf","hint":true}', panel);
    await shot('look-font.png');

    // ── Keys ──
    await run(`Studio.store.select('room')`); await wait(200);
    await run(`document.body.focus(); document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Delete', bubbles: true }))`); await wait(300);
    const still = await run(`Studio.store.game.scenes.length`);
    await run(`document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))`); await wait(300);
    const closed = await run(`document.getElementById('lookView').hidden`);
    check('Delete does nothing to the map while the Look is open, and Esc closes it', still === 1 && closed === true, `scenes ${still}, closed ${closed}`);

    // ── Exporting ──
    const res = await run(`studio.exportGame(Studio.store.dir, Studio.store.game)`); await wait(1000);
    const gameJs = fs.readFileSync(path.join(res.out, 'game.js'), 'utf8');
    const packed = gameJs.includes('"media/My Font.ttf":"data:font/ttf;base64,');
    const cinzel = fs.existsSync(path.join(res.out, 'fonts', 'cinzel.css')) && fs.existsSync(path.join(res.out, 'fonts', 'licenses', 'cinzel.txt'));
    check('the export packs the font file inside game.js, and the built-in title font with its licence', packed && cinzel && !res.missing.length,
      `packed ${packed}, cinzel ${cinzel}, missing ${JSON.stringify(res.missing)}`);

    // Open the exported game from disk, as a student would by double-clicking it, with the media folder's copy gone
    fs.rmSync(path.join(res.out, 'media', 'My Font.ttf'), { force: true });
    const game = new BrowserWindow({ show: false, width: 1280, height: 720 });
    await game.loadFile(res.run); await wait(2000);
    await game.webContents.executeJavaScript(`document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }))`); await wait(1500);   // the pause menu, with its title
    const exported = await game.webContents.executeJavaScript(`(async () => { await document.fonts.ready;
      const f = [...document.fonts].filter(x => x.family.includes('KAM font') || x.family.includes('Cinzel'));
      const title = document.querySelector('.fmv-menu-title');
      return JSON.stringify({ fonts: f.map(x => x.family + ':' + x.status), title: title && getComputedStyle(title).fontFamily,
        text: getComputedStyle(document.querySelector('.fmv-stage')).fontFamily }); })()`);
    try { fs.writeFileSync(path.join(outDir, 'exported.png'), (await game.webContents.capturePage()).toPNG()); } catch (e) { /* no screenshot */ }
    game.destroy();
    check('the exported game, opened from disk, loads the packed font', /KAM font \d\W*:loaded/.test(exported) && /Cinzel:loaded/.test(exported) && /KAM font/.test(JSON.parse(exported).text), exported);
  } catch (e) { log.push('FAILED: ' + (e.stack || e)); }
  const text = log.join('\n');
  fs.writeFileSync(path.join(outDir, 'log.txt'), text);
  console.log(text);
  app.exit(/FAIL/.test(text) ? 1 : 0);
});
