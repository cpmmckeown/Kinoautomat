// Smoke test for puzzle scenes. Makes its own project in <outDir>/project: a room with a red and a blue
// stick to pick up, and an altar puzzle where the red stick must go in before the blue one (they cross,
// so each slot has a full-size "in place" picture). Checks the editor's forms and stage, then plays it:
// wrong slot, wrong order, taking pieces back, leaving and coming back, and solving it. Run with:
//   npx electron scripts/smoke-puzzle.js <outDir>
const { app, BrowserWindow, nativeImage } = require('electron');
const path = require('path');
const fs = require('fs');
const outDir = path.resolve(process.argv[2] || 'smoke-puzzle-out');
const projectDir = path.join(outDir, 'project');
app.disableHardwareAcceleration();
app.setPath('userData', path.join(outDir, 'userdata'));
require('../main.js');
const wait = ms => new Promise(r => setTimeout(r, ms));
const log = [];

/** A PNG of the given size: transparent, with coloured rectangles [x, y, w, h, [r, g, b]] drawn on it. */
function png(file, width, height, rects, fill) {
  const px = Buffer.alloc(width * height * 4);
  const paint = (x0, y0, w, h, [r, g, b]) => {
    for (let y = y0; y < y0 + h; y++) for (let x = x0; x < x0 + w; x++) {
      const i = (y * width + x) * 4;
      px[i] = b; px[i + 1] = g; px[i + 2] = r; px[i + 3] = 255;   // BGRA
    }
  };
  if (fill) paint(0, 0, width, height, fill);
  rects.forEach(r => paint(...r));
  fs.writeFileSync(path.join(projectDir, 'media', file), nativeImage.createFromBitmap(px, { width, height }).toPNG());
}

function makeProject() {
  fs.rmSync(projectDir, { recursive: true, force: true });   // not outDir: the app is using userdata in there
  fs.mkdirSync(path.join(projectDir, 'media'), { recursive: true });
  png('room.png', 1920, 1080, [], [40, 50, 60]);
  png('altar.png', 1920, 1080, [[660, 240, 600, 600, [90, 70, 50]]], [20, 20, 24]);
  png('red.png', 200, 200, [], [220, 40, 40]);
  png('blue.png', 200, 200, [], [40, 90, 230]);
  png('red-layer.png', 1920, 1080, [[560, 500, 800, 80, [220, 40, 40]]]);    // lies across
  png('blue-layer.png', 1920, 1080, [[920, 300, 80, 480, [40, 90, 230]]]);   // lies down, crossing the red
  const action = (type, extra) => Object.assign({ id: 'a_' + Math.random().toString(36).slice(2, 8), type, condition: null }, extra);
  const hotspot = (id, x, actions) => ({ id, name: id, image: '', x, y: 400, w: 200, h: 200, condition: null, actions });
  const game = {
    format: 'kinoautomat', version: 1, id: 'game_puzzle', title: 'Puzzle test', startScene: 'room',
    items: [
      { id: 'i_red', name: 'Red stick', image: 'media/red.png', description: '', closeup: '' },
      { id: 'i_blue', name: 'Blue stick', image: 'media/blue.png', description: '', closeup: '' },
    ],
    scenes: [
      { id: 'room', name: 'Room', type: 'hotspots', x: 80, y: 80, media: { type: 'image', file: 'media/room.png', fit: 'cover' },
        hotspots: [
          hotspot('h_red', 100, [action('give', { item: 'i_red', already: '' })]),
          hotspot('h_blue', 400, [action('give', { item: 'i_blue', already: '' })]),
          hotspot('h_altar', 1200, [action('goto', { target: 'altar' })]),
        ] },
      { id: 'altar', name: 'Altar', type: 'puzzle', x: 400, y: 80, media: { type: 'image', file: 'media/altar.png', fit: 'contain' },
        hotspots: [
          { id: 's_red', name: 'Across', x: 560, y: 480, w: 800, h: 120, item: 'i_red', layer: 'media/red-layer.png', condition: null, actions: [] },
          { id: 's_blue', name: 'Down', x: 900, y: 300, w: 120, h: 480, item: 'i_blue', layer: 'media/blue-layer.png', condition: null, actions: [] },
        ],
        puzzle: { ordered: true, wrongText: 'The sticks fizzle. Wrong order?', lock: true },
        solvedActions: [action('message', { text: 'The portal opens!' }), action('goto', { target: 'portal' })] },
      { id: 'portal', name: 'Portal', type: 'video', x: 720, y: 80, media: { type: 'image', file: 'media/room.png' } },
    ],
  };
  fs.writeFileSync(path.join(projectDir, 'game.json'), JSON.stringify(game, null, 2));
}

app.whenReady().then(async () => {
  makeProject();
  await wait(1500);
  const wc = BrowserWindow.getAllWindows()[0].webContents;
  wc.on('console-message', e => { if (e.level === 'error' || e.level === 3) log.push(`[console error] ${e.message}`); });
  const run = code => wc.executeJavaScript(code);
  const inFrame = code => wc.mainFrame.frames[0].executeJavaScript(code);
  const check = (label, ok, detail) => log.push(`${ok ? 'PASS' : 'FAIL'} ${label}${detail ? ' — ' + detail : ''}`);
  const shot = async name => {
    try { fs.writeFileSync(path.join(outDir, name + '.png'), (await wc.capturePage()).toPNG()); }
    catch (e) { log.push(`(no screenshot ${name}: ${e.message})`); }
  };
  const play = () => inFrame(`JSON.stringify({ scene: player.current, open: player.closeup, items: player.items,
    placed: player.placed.altar || [], holding: player.holding, solved: player.noticed.has('solved:altar'),
    say: document.querySelector('.fmv-say.on') ? document.querySelector('.fmv-say').textContent : null })`).then(JSON.parse);
  const slot = i => inFrame(`document.querySelectorAll('.fmv-slot')[${i}].click()`).then(() => wait(250));
  const useItem = async name => {
    await inFrame(`document.querySelector('.fmv-bag').click()`); await wait(200);
    await inFrame(`[...document.querySelectorAll('.fmv-item')].find(b => b.textContent.includes(${JSON.stringify(name)})).click()`);
    await wait(250);
  };

  try {
    await run(`studio.openProject(${JSON.stringify(projectDir)}).then(p => { Studio.store.load(p); document.getElementById('welcome').hidden = true; })`);
    await wait(1200);

    // ── The editor ──
    await run(`Studio.store.select('altar')`); await wait(300);
    const form = await run(`document.querySelector('#inspector .eyebrow').textContent + ' | ' + [...document.querySelectorAll('#inspector h3')].map(h => h.textContent).join(', ')`);
    check('puzzle form shows', form.startsWith('Puzzle'), form);
    const problems = await run(`JSON.stringify(Studio.store.problems(Studio.store.scene('altar')))`);
    check('finished puzzle has no problems', problems === '[]', problems);
    await run(`Studio.store.setView('stage', 'altar'); Studio.store.selectHotspot('s_red')`); await wait(400);
    const stage = await run(`JSON.stringify({ slots: document.querySelectorAll('#stageLayer .hs.slot').length, ghost: !!document.querySelector('#stageLayer .slot-layer'),
      pictureButton: document.getElementById('stageAddPicture').hidden, area: document.getElementById('stageAddArea').textContent,
      form: document.querySelector('#inspector .eyebrow').textContent })`);
    check('stage shows slots and the chosen slot\'s layer', /"slots":2,"ghost":true,"pictureButton":true,"area":"\+ Slot","form":"Slot 1 of 2"/.test(stage), stage);
    await shot('1-stage');
    // A new, empty puzzle lists what's missing
    await run(`Studio.store.setView('map'); window.__p = Studio.store.addScene(100, 500, null, 'puzzle'); Studio.store.commit('structure')`); await wait(200);
    const fresh = await run(`JSON.stringify(Studio.store.problems(window.__p))`);
    check('empty puzzle lists its problems', fresh.includes('No board picture') && fresh.includes('No slots yet') && fresh.includes('Nothing happens when it’s solved'), fresh);
    const checker = await run(`JSON.stringify(Studio.checker.check(Studio.store.game).filter(f => f.scene === 'altar'))`);
    check('checker is happy with the altar', checker === '[]', checker);
    await run(`Studio.store.deleteScene(window.__p.id); Studio.store.select(null); Studio.store.commit('structure')`); await wait(300);

    // ── Playing it ──
    await inFrame(`player.start('room')`); await wait(800);
    await inFrame(`document.querySelectorAll('.fmv-hotspot')[0].click()`); await wait(150);
    await inFrame(`document.querySelectorAll('.fmv-hotspot')[1].click()`); await wait(150);
    await inFrame(`document.querySelectorAll('.fmv-hotspot')[2].click()`); await wait(400);
    let p = await play();
    // Really on screen, not just in the page: the top-most thing in the middle of the stage is the board
    const board = await inFrame(`(() => {
      const r = document.querySelector('.fmv-board').getBoundingClientRect();
      const top = document.elementFromPoint(r.left + r.width * 0.2, r.top + r.height * 0.2);
      return JSON.stringify({ visible: !!top && !!top.closest('.fmv-board'), slots: document.querySelectorAll('.fmv-slot').length,
        bag: document.querySelector('.fmv-bag').classList.contains('on') });
    })()`);
    check('the altar opens over the room, with its slots and the inventory', p.open === 'altar' && p.scene === 'room' && board === '{"visible":true,"slots":2,"bag":true}', board);

    await useItem('Blue stick');
    p = await play();
    check('picking the blue stick holds it', p.holding === 'i_blue' && p.items.includes('i_blue'), JSON.stringify(p));
    await slot(0);
    p = await play();
    check('wrong slot is refused', p.say === 'That doesn’t go there.' && !p.placed.length && p.holding === 'i_blue', JSON.stringify(p));
    await slot(1);
    p = await play();
    check('blue goes in its slot and leaves the inventory', p.placed.join() === 's_blue' && !p.items.includes('i_blue') && !p.holding, JSON.stringify(p));

    await useItem('Red stick'); await slot(0);
    p = await play();
    check('wrong order: full but not solved', p.placed.join() === 's_blue,s_red' && !p.solved && p.say === 'The sticks fizzle. Wrong order?', JSON.stringify(p));
    const order = await inFrame(`[...document.querySelectorAll('.fmv-piece')].map(i => i.src.split('/').pop()).join()`);
    check('later pieces are drawn on top', order === 'blue-layer.png,red-layer.png', order);
    await shot('2-wrong-order');

    await slot(1); await slot(0);
    p = await play();
    check('taking both back returns them to the inventory', !p.placed.length && p.items.includes('i_red') && p.items.includes('i_blue'), JSON.stringify(p));

    await useItem('Red stick'); await slot(0);
    await inFrame(`document.querySelector('.fmv-closeup-x').click()`); await wait(300);
    await inFrame(`document.querySelectorAll('.fmv-hotspot')[2].click()`); await wait(400);
    p = await play();
    const pieces = await inFrame(`document.querySelectorAll('.fmv-piece').length`);
    check('leaving and coming back keeps the red stick in place', p.open === 'altar' && p.placed.join() === 's_red' && pieces === 1, JSON.stringify(p));

    await useItem('Blue stick'); await slot(1);
    p = await play();
    check('right order solves it: message, then on to the portal', p.solved && p.scene === 'portal' && !p.open && p.say === 'The portal opens!', JSON.stringify(p));
  } catch (e) { log.push('FAILED: ' + (e.stack || e)); }
  const text = log.join('\n');
  fs.writeFileSync(path.join(outDir, 'log.txt'), text);
  console.log(text);
  app.exit(/FAIL/.test(text) ? 1 : 0);
});
