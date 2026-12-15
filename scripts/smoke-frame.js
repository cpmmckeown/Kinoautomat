// Smoke test for the frame: what stays on screen during play. Makes its own project, then works Look → Frame with
// a real mouse (adding words and a picture, dragging, snapping, resizing, moving the inventory button), changes the
// frame for one scene, and plays the game: the frame stays put between scenes (or fades with them), shows the
// scene's name and variables as they change, hides pieces that are "only shown if…", lets clicks through, and goes
// where a scene switches it off. Then Check, saving and exporting. Run with:
//   npx electron scripts/smoke-frame.js <outDir>
const path = require('path');
const fs = require('fs');
const outDir = path.resolve(process.argv[2] || 'smoke-frame-out');
const projectDir = path.join(outDir, 'project');
const media = path.join(projectDir, 'media');
fs.mkdirSync(path.join(outDir, 'export'), { recursive: true });
process.env.KINOAUTOMAT_EXPORT_TO = path.join(outDir, 'export');
const { app, BrowserWindow, nativeImage, dialog } = require('electron');
let pick = '';
dialog.showOpenDialog = async () => ({ canceled: !pick, filePaths: pick ? [pick] : [] });
app.disableHardwareAcceleration();
app.setPath('userData', path.join(outDir, 'userdata'));
require('../main.js');
const wait = ms => new Promise(r => setTimeout(r, ms));
const log = [];
const check = (what, ok, detail) => log.push(`${ok ? 'PASS' : 'FAIL'}  ${what}${ok ? '' : '  ' + JSON.stringify(detail)}`);
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

function png(file, w, h, [r, g, b]) {
  const px = Buffer.alloc(w * h * 4);
  for (let i = 0; i < px.length; i += 4) { px[i] = b; px[i + 1] = g; px[i + 2] = r; px[i + 3] = 255; }
  fs.writeFileSync(path.join(media, file), nativeImage.createFromBitmap(px, { width: w, height: h }).toPNG());
}

app.whenReady().then(async () => {
  await wait(1500);
  const wc = BrowserWindow.getAllWindows()[0].webContents;
  wc.on('console-message', e => { if (e.level === 'error' || e.level === 3) log.push(`FAIL  console: ${e.message}`); });
  const run = code => wc.executeJavaScript(code);
  const look = code => run(`document.getElementById('lookFrame').contentWindow.eval(${JSON.stringify(code)})`);
  const inFrame = code => run(`document.querySelector('#previewFrame, .preview iframe, iframe:not(#lookFrame)').contentWindow.eval(${JSON.stringify(code)})`);
  const shot = async name => fs.writeFileSync(path.join(outDir, name + '.png'), (await wc.capturePage()).toPNG());
  const until = async (test, ms) => { for (let t = 0; t < ms; t += 50) { if (await test()) return true; await wait(50); } return false; };
  const mouse = (type, x, y, more) => wc.sendInputEvent(Object.assign({ type, x: Math.round(x), y: Math.round(y), button: 'left', clickCount: 1 }, more));
  /** Where a point of the 1920 × 1080 screen is, in the Look preview. */
  const at = (x, y) => run(`(() => { const r = document.getElementById('lookArrange').getBoundingClientRect(); return [r.left + ${x} * r.width / 1920, r.top + ${y} * r.height / 1080]; })()`);
  const drag = async (from, to, modifiers) => {
    const [x1, y1] = await at(...from), [x2, y2] = await at(...to);
    const held = { modifiers: ['leftButtonDown'].concat(modifiers || []) };
    mouse('mouseMove', x1, y1); mouse('mouseDown', x1, y1); await wait(60);
    mouse('mouseMove', (x1 + x2) / 2, (y1 + y2) / 2, held); await wait(60);
    mouse('mouseMove', x2, y2, held); await wait(60);
    mouse('mouseUp', x2, y2); await wait(300);
  };
  const button = (text, where) => run(`[...document.querySelectorAll('${where} button')].find(b => b.textContent.startsWith(${JSON.stringify(text)})).click()`);
  const pieces = () => run(`JSON.parse(JSON.stringify(Studio.store.game.frame.pieces))`);
  const shown = (get) => get(`[...document.querySelectorAll('.fmv-frame.on .fmv-frame-piece')].map(b => b.textContent || (b.querySelector('img') ? 'picture' : ''))`);
  const playing = () => inFrame(`player.current`);

  try {
    fs.mkdirSync(media, { recursive: true });
    png('harbour.png', 1920, 1080, [60, 70, 110]);
    png('cellar.png', 1920, 1080, [50, 40, 30]);
    png('badge.png', 200, 200, [200, 40, 40]);
    await run(`(() => {
      const st = Studio.store, g = st.emptyGame('Frame');
      g.theme.transition = { type: 'cut', seconds: 0 };
      g.variables = [{ id: 'day', name: 'day', type: 'number', value: 1 }, { id: 'done', name: 'found the key', type: 'flag', value: false }];
      g.items = [{ id: 'key', name: 'Key', image: '', description: '' }];
      st.load({ game: g, dir: ${JSON.stringify(projectDir)}, baseUrl: ${JSON.stringify('file://' + projectDir + '/')} });
      const h = st.scene(g.startScene); h.id = 'harbour'; g.startScene = 'harbour'; h.name = 'harbour take 2'; h.title = 'The Harbour';
      h.media = Object.assign(h.media, { type: 'image', file: 'media/harbour.png' });
      const c = st.addScene(500, 80, 'Cellar', 'hotspots'); c.id = 'cellar'; c.media.file = 'media/cellar.png';
      const spot = st.addHotspot(c, 'Shelf'); Object.assign(spot, { x: 0, y: 0, w: 1920, h: 1080 });
      spot.actions = [Object.assign(st.emptyAction('set'), { variable: 'day', op: 'add', value: 1 }), Object.assign(st.emptyAction('set'), { variable: 'done', op: 'set', value: true }),
        Object.assign(st.emptyAction('goto'), { target: 'end' })];
      const e = st.addScene(900, 80, 'The end', 'video'); e.id = 'end'; e.media.type = 'none'; e.frame.off = true;
      st.addChoice(h, 'cellar', 'Go down');
      st.commit('structure');
      document.getElementById('welcome').hidden = true;
      st.select('harbour');
    })()`);
    await wait(400);

    // ── Making it in Look ──
    await run(`Studio.look.show('frame')`); await wait(1500);
    check('Look has a Frame tab, empty to start with', await run(`document.querySelector('#lookTabs button.on').textContent === 'Frame' && !document.querySelectorAll('.frame-box:not(.bag)').length`));
    check('the inventory button can be placed there', await run(`!!document.querySelector('.frame-box.bag')`));
    await button('+ Words', '#lookPanel'); await wait(400);
    check('“+ Words” adds words, ready to change', (await pieces()).length === 1 && await run(`!!document.querySelector('.frame-box.selected') && !!document.querySelector('#lookPanel textarea')`));
    await run(`(() => { const t = document.querySelector('#lookPanel textarea'); t.value = '{scene} · Day {day}'; t.dispatchEvent(new Event('input')); t.dispatchEvent(new Event('change')); })()`);
    check('the preview shows the scene’s “name players see”, and variables', await until(async () => same(await shown(look), ['The Harbour · Day 1']), 2000), await shown(look));
    const p0 = (await pieces())[0];
    await drag([p0.x + 100, p0.y + 40], [p0.x + 100 + (52 - p0.x), p0.y + 40 + (937 - p0.y)]);
    let p = (await pieces())[0];
    check('dragging moves it, snapping to the safe margin', p.x === 40 && p.y + p.h === 1040, [p.x, p.y, p.w, p.h]);
    await drag([p.x + p.w, p.y + p.h], [p.x + p.w + 300, p.y + p.h + 7], ['alt']);
    p = (await pieces())[0];
    check('a corner resizes it, freely with Alt', p.w === 1000 && p.y + p.h === 1047, [p.x, p.y, p.w, p.h]);
    await run(`Studio.store.undo()`); await wait(200);
    check('undo puts it back', (await pieces())[0].w === 700);
    pick = path.join(media, 'badge.png');
    await button('+ Picture', '#lookPanel'); await wait(500);
    check('“+ Picture…” adds the picture chosen', (await pieces()).length === 2 && (await pieces())[1].file === 'media/badge.png');
    check('which shows in the preview', await until(async () => (await shown(look)).includes('picture'), 1500), await shown(look));
    await run(`(() => { const st = Studio.store, w = st.addFramePiece('text', 'Objective'); Object.assign(w, { text: 'Find the key', x: 1400, y: 40, w: 480, h: 80, align: 'right',
      condition: { variable: 'done', op: 'is', value: false } }); st.commit('structure'); })()`); await wait(300);
    const bag = await run(`(() => { const b = document.querySelector('.frame-box.bag').getBoundingClientRect(), r = document.getElementById('lookArrange').getBoundingClientRect(); return [(b.left - r.left) * 1920 / r.width, (b.top - r.top) * 1080 / r.height].map(Math.round); })()`);
    await drag([bag[0] + 20, bag[1] + 20], [1860 - 130, 1040 - 60]);
    const inv = await run(`JSON.parse(JSON.stringify(Studio.store.game.inventory))`);
    check('dragging the inventory button puts it where it was dropped, snapping to the margin', inv.corner === 'frame' && inv.place.x + inv.place.w === 1880, inv);
    check('and the preview shows it there', await until(() => look(`(() => { const b = document.querySelector('.fmv-bag'); return b.classList.contains('on') && b.style.left === '${inv.place.x}px'; })()`), 1500));
    await shot('1 look frame');
    await run(`Studio.look.close()`); await wait(300);

    // ── One scene's own changes ──
    await run(`Studio.store.select('cellar')`); await wait(300);
    check('each scene has a Frame section', await run(`[...document.querySelectorAll('#inspector h3')].some(h => h.textContent === 'Frame')`));
    await run(`(() => { const box = [...document.querySelectorAll('#inspector .frame-piece input[type=text]')][0]; box.value = 'Underground · Day {day}'; box.dispatchEvent(new Event('input')); box.dispatchEvent(new Event('change')); })()`);
    await run(`(() => { const c = [...document.querySelectorAll('#inspector .frame-piece label')].find(l => l.textContent.startsWith('Picture')).querySelector('input'); c.click(); })()`);
    await wait(200);
    const changes = await run(`JSON.parse(JSON.stringify(Studio.store.scene('cellar').frame.changes))`);
    check('it can give a piece other words, and hide one', Object.values(changes).some(c => c.text === 'Underground · Day {day}') && Object.values(changes).some(c => c.hide), changes);
    await run(`Studio.store.select('harbour')`); await wait(200);
    await run(`[...document.querySelectorAll('#inspector label')].find(l => l.textContent === 'Show the inventory button').querySelector('input').click()`); await wait(200);
    check('and show the inventory button where it isn’t usual', await run(`Studio.store.scene('harbour').showInventory === true`));

    // ── Playing ──
    await inFrame(`player.start('harbour')`); await wait(500);
    check('it plays with the frame', same(await shown(inFrame), ['The Harbour · Day 1', 'picture', 'Find the key']), await shown(inFrame));
    await inFrame(`player.items = ['key']; player._renderBag(player._active())`);
    check('the inventory button is where it was put', await inFrame(`(() => { const b = document.querySelector('.fmv-bag.on'); return !!b && b.style.left === '${inv.place.x}px'; })()`));
    const node = `document.querySelector('.fmv-frame-piece')`;
    await inFrame(`window.kept = ${node}`);
    await inFrame(`document.querySelector('.fmv-choice') ? document.querySelector('.fmv-choice').click() : player.goTo('cellar')`);
    await until(async () => (await playing()) === 'cellar', 2000); await wait(200);
    check('in the next scene, it shows that scene’s own words and hides its picture', same(await shown(inFrame), ['Underground · Day 1', 'Find the key']), await shown(inFrame));
    check('and stayed on screen: the same words box, just changed', await inFrame(`${node} === window.kept && !document.querySelector('.fmv-frame').style.animation.includes('fmv-dip')`));
    await shot('2 playing');
    check('clicks go through it to the scene', await inFrame(`(() => { const k = document.querySelector('.fmv-stage').getBoundingClientRect(), s = k.width / 1920;
      const hit = document.elementFromPoint(k.left + 200 * s, k.top + 1000 * s); return !!hit && !hit.closest('.fmv-frame') && !!hit.closest('.fmv-hotspots'); })()`));
    await inFrame(`player._run(player._scene('cellar').hotspots[0].actions.slice(0, 2))`); await wait(100);
    check('variables update on screen, and “only shown if” pieces go', same(await shown(inFrame), ['Underground · Day 2']), await shown(inFrame));
    await inFrame(`player.goTo('end')`); await wait(300);
    check('a scene can switch it off', await inFrame(`!document.querySelector('.fmv-frame').classList.contains('on')`));
    await change(`g.frame.fade = true; g.theme.transition = { type: 'fade', seconds: 0.4 }`);
    await inFrame(`player.goTo('harbour')`); await wait(60);
    check('it can fade with the scene instead', await inFrame(`document.querySelector('.fmv-frame').style.animation.includes('fmv-dip')`));

    // ── Check, saving, exporting ──
    await change(`g.frame.pieces[1].file = ''`);
    let f = await run(`Studio.checker.check(Studio.store.game).map(x => x.text)`);
    check('Check notices a picture that isn’t chosen', f.some(t => t.includes('in the frame has no picture')), f);
    check('and knows {scene} is the scene’s name', !f.some(t => t.includes('{scene}')), f);
    await change(`g.frame.pieces[1].file = 'media/badge.png'`);
    check('opening the project again changes nothing', await run(`(() => { const st = Studio.store; const again = () => st.load({ game: JSON.parse(JSON.stringify(st.game)), dir: st.dir, baseUrl: st.baseUrl }); again(); const before = JSON.stringify(st.game); again(); return JSON.stringify(st.game) === before && st.game.frame.pieces.length === 3; })()`));
    await run(`Studio.store.deleteVariable('done'); Studio.store.commit('structure')`);
    check('deleting a variable a piece depends on leaves the piece showing', await run(`Studio.store.game.frame.pieces[2].condition === null`));
    await run(`window.studio.exportGame(Studio.store.dir, Studio.store.game)`); await wait(800);
    const files = fs.readdirSync(path.join(outDir, 'export'), { recursive: true }).map(String);
    check('exports include the frame’s picture', files.some(x => x.endsWith('badge.png')), files);
  } catch (e) { log.push('FAIL  ' + (e.stack || e)); }
  fs.writeFileSync(path.join(outDir, 'log.txt'), log.join('\n') + '\n');
  app.exit(log.some(l => l.startsWith('FAIL')) ? 1 : 0);

  async function change(code) { await run(`(() => { const st = Studio.store, g = st.game; ${code}; st.commit('structure'); })()`); await wait(250); }
});
