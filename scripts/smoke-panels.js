// Smoke test for panels scenes. Makes its own project in <outDir>/project (recording two short videos with the
// browser's own recorder), then works the editor with a real mouse: making the scene, choosing files, dragging
// panels, adding moments, ready-made layouts. Then plays it: panels glide, appear and leave; videos start
// together and play on; each way a moment can come; conversations, clicks, choices. Then exports it. Run with:
//   npx electron scripts/smoke-panels.js <outDir>
const path = require('path');
const fs = require('fs');
const outDir = path.resolve(process.argv[2] || 'smoke-panels-out');
const projectDir = path.join(outDir, 'project');
const media = path.join(projectDir, 'media');
fs.mkdirSync(path.join(outDir, 'export'), { recursive: true });
process.env.KINOAUTOMAT_EXPORT_TO = path.join(outDir, 'export');
const { app, BrowserWindow, nativeImage, dialog } = require('electron');
let pick = '';   // what the "choose a file" dialog answers
dialog.showOpenDialog = async () => ({ canceled: !pick, filePaths: pick ? [pick] : [] });
app.disableHardwareAcceleration();
app.setPath('userData', path.join(outDir, 'userdata'));
require('../main.js');
const wait = ms => new Promise(r => setTimeout(r, ms));
const log = [];
const check = (what, ok, detail) => log.push(`${ok ? 'PASS' : 'FAIL'}  ${what}${ok ? '' : '  ' + JSON.stringify(detail)}`);

function png(file, width, height, fill, rects) {
  const px = Buffer.alloc(width * height * 4);
  const paint = (x0, y0, w, h, [r, g, b]) => {
    for (let y = y0; y < y0 + h; y++) for (let x = x0; x < x0 + w; x++) {
      const i = (y * width + x) * 4;
      px[i] = b; px[i + 1] = g; px[i + 2] = r; px[i + 3] = 255;   // BGRA
    }
  };
  paint(0, 0, width, height, fill);
  (rects || []).forEach(r => paint(...r));
  fs.writeFileSync(path.join(media, file), nativeImage.createFromBitmap(px, { width, height }).toPNG());
}

async function record(file, back, ms) {
  const win = new BrowserWindow({ show: false, width: 400, height: 400 });
  await win.loadURL('about:blank');
  const bytes = await win.webContents.executeJavaScript(`new Promise(resolve => {
    const c = document.createElement('canvas'); c.width = 320; c.height = 180;
    const g = c.getContext('2d'); let n = 0;
    const draw = setInterval(() => { g.fillStyle = '${back}'; g.fillRect(0, 0, 320, 180); g.fillStyle = '#fff'; g.fillRect(n++ * 3, 70, 40, 40); }, 30);
    const r = new MediaRecorder(c.captureStream(30), { mimeType: 'video/webm' }); const parts = [];
    r.ondataavailable = e => parts.push(e.data);
    r.onstop = async () => { clearInterval(draw); resolve([...new Uint8Array(await new Blob(parts).arrayBuffer())]); };
    r.start(); setTimeout(() => r.stop(), ${ms});
  })`);
  fs.writeFileSync(path.join(media, file), Buffer.from(bytes));
  win.destroy();
}

app.whenReady().then(async () => {
  await wait(1500);
  const wc = BrowserWindow.getAllWindows()[0].webContents;
  wc.on('console-message', e => { if (e.level === 'error' || e.level === 3) log.push(`FAIL  console: ${e.message}`); });
  const run = code => wc.executeJavaScript(code);
  const inFrame = code => wc.mainFrame.frames[0].executeJavaScript(code);
  const shot = async name => fs.writeFileSync(path.join(outDir, name + '.png'), (await wc.capturePage()).toPNG());
  const until = async (test, ms) => { for (let t = 0; t < ms; t += 50) { if (await test()) return true; await wait(50); } return false; };
  const mouse = (type, x, y, more) => wc.sendInputEvent(Object.assign({ type, x: Math.round(x), y: Math.round(y), button: 'left', clickCount: 1 }, more));
  /** Where a point of the 1920 × 1080 stage is in the window. */
  const at = (x, y) => run(`(() => { const r = document.getElementById('stageCanvas').getBoundingClientRect(); return [r.left + ${x} * r.width / 1920, r.top + ${y} * r.height / 1080]; })()`);
  const drag = async (from, to, modifiers) => {
    const [x1, y1] = await at(...from), [x2, y2] = await at(...to);
    const held = { modifiers: ['leftButtonDown'].concat(modifiers || []) };
    mouse('mouseMove', x1, y1); mouse('mouseDown', x1, y1); await wait(60);
    mouse('mouseMove', (x1 + x2) / 2, (y1 + y2) / 2, held); await wait(60);
    mouse('mouseMove', x2, y2, held); await wait(60);
    mouse('mouseUp', x2, y2); await wait(250);
  };
  const twice = async (x, y) => {
    const [px, py] = await at(x, y);
    [1, 2].forEach(clickCount => { mouse('mouseDown', px, py, { clickCount }); mouse('mouseUp', px, py, { clickCount }); });
    await wait(700);
  };
  const button = (text, where) => run(`[...document.querySelectorAll('${where || '#inspector'} button')].find(b => b.textContent.startsWith(${JSON.stringify(text)})).click()`);
  const scene = () => run(`JSON.parse(JSON.stringify(Studio.store.scene('p')))`);
  const places = async i => { const s = await scene(); return s.panels.map(p => { const a = s.moments[i].places[p.id]; return a && a.on ? [a.x, a.y, a.w, a.h] : null; }); };
  const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
  /** The panels as they are on screen in the preview, in stage pixels. */
  const seen = () => inFrame(`(() => { const k = document.querySelector('.fmv-stage').getBoundingClientRect(), z = 1920 / k.width;
    return Object.fromEntries([...(player.panels ? player.panels.els : [])].filter(([, b]) => !b.classList.contains('off')).map(([id, b]) => { const r = b.getBoundingClientRect();
      return [player._scene(player.current).panels.find(p => p.id === id).name, [r.left - k.left, r.top - k.top, r.width, r.height].map(v => Math.round(v * z))]; })); })()`);
  const state = () => inFrame(`({ scene: player.current, at: player.panels && player.panels.at, talking: !!player.talk, choices: player.choicesShown })`);
  const near = (a, b) => !!a && a.every((v, i) => Math.abs(v - b[i]) <= 6);
  const click = (x, y) => inFrame(`(() => { const k = document.querySelector('.fmv-stage').getBoundingClientRect(); document.elementFromPoint(k.left + ${x} * k.width / 1920, k.top + ${y} * k.height / 1080).click(); })()`);
  const change = async code => { await run(`(() => { const st = Studio.store, s = st.scene('p'); ${code}; st.commit('structure'); })()`); await wait(250); };
  const play = async from => { await inFrame(`player.start('p', ${from || 0})`); };

  try {
    fs.mkdirSync(media, { recursive: true });
    png('wide.png', 1600, 400, [40, 48, 60], [[0, 260, 1600, 140, [70, 58, 48]], [300, 80, 300, 140, [140, 170, 190]], [1100, 60, 200, 200, [190, 150, 90]]]);
    await record('left.webm', '#246', 1500);
    await record('right.webm', '#642', 1500);
    await run(`(() => {
      const st = Studio.store, g = st.emptyGame('Panels');
      g.variables = [{ id: 'found', name: 'found it', type: 'flag', value: false }];
      g.theme.transition = { type: 'cut', seconds: 0 };
      st.load({ game: g, dir: ${JSON.stringify(projectDir)}, baseUrl: ${JSON.stringify('file://' + projectDir + '/')} });
      const end = st.addScene(700, 80, 'After', 'video'); end.id = 'end'; end.media.type = 'none';
      document.getElementById('welcome').hidden = true;
    })()`);

    // ── Making one ──
    await run(`document.getElementById('btnAddScene').click()`); await wait(100);
    await run(`[...document.querySelectorAll('button')].find(b => b.textContent.startsWith('Panels (split')).click()`); await wait(300);
    await run(`Studio.store.scene(Studio.store.selected).id = 'p'; Studio.store.select('p')`); await wait(300);
    check('a new panels scene starts as a split screen', same(await places(0), [[0, 0, 960, 1080], [960, 0, 960, 1080]]), await places(0));
    await button('Arrange the panels'); await wait(400);
    check('it can be arranged on the stage', await run(`!document.getElementById('momentBar').hidden && document.querySelectorAll('.hs.panel').length === 2`));
    pick = path.join(media, 'left.webm'); await twice(400, 500);
    pick = path.join(media, 'right.webm'); await twice(1400, 500);
    check('double-clicking a panel chooses its video', same((await scene()).panels.map(p => p.file), ['media/left.webm', 'media/right.webm']), (await scene()).panels.map(p => p.file));
    check('only the first is heard', same((await scene()).panels.map(p => p.sound), [true, false]));
    await shot('1 split');

    // ── A second moment, arranged by dragging ──
    await button('+ Moment', '#momentBar'); await wait(300);
    check('the new moment starts where things are', (await scene()).moments.length === 2 && await run(`Studio.store.moment`) === 1 && same(await places(1), await places(0)));
    const [cx, cy] = await at(400, 500); mouse('mouseDown', cx, cy); mouse('mouseUp', cx, cy); await wait(200);
    await drag([960, 1080], [1915, 1076]);
    check('dragging a corner resizes, and snaps to the edge of the screen', same((await places(1))[0], [0, 0, 1920, 1080]), await places(1));
    check('and the first moment is untouched', same((await places(0))[0], [0, 0, 960, 1080]));
    const [rx, ry] = await at(1400, 500); mouse('mouseDown', rx, ry); mouse('mouseUp', rx, ry); await wait(200);
    await drag([960, 0], [1300, 690]);
    check('the panel in front can be made small', near((await places(1))[1], [1300, 690, 620, 390]), await places(1));
    check('the preview is held on this moment, and shows it', await until(async () => near((await seen())['Panel 2'], [1300, 690, 620, 390]), 2500), await seen());
    await shot('2 second moment');
    await drag([1600, 900], [1570, 870], ['alt']);
    check('holding Alt places it freely', near((await places(1))[1], [1270, 660, 620, 390]), await places(1));
    await button('+ Words', '.stage-bar'); await wait(300);
    check('words are added from this moment on', same((await scene()).moments.map(m => Object.keys(m.places).length), [2, 3]));
    await run(`(() => { const t = document.querySelector('#inspector textarea'); t.value = 'Heinous Crimes Unit'; t.dispatchEvent(new Event('input')); t.dispatchEvent(new Event('change')); })()`);
    await wait(200);
    check('and show on the stage', (await run(`document.querySelector('.panel-in.words').textContent`)) === 'Heinous Crimes Unit');
    await run(`Studio.store.undo()`); await wait(150); await run(`Studio.store.redo()`); await wait(150);
    check('undo and redo stay on the moment', await run(`Studio.store.moment`) === 1 && (await scene()).panels[2].text === 'Heinous Crimes Unit');

    // ── Playing: gliding, and time ──
    const ids = (await scene()).panels.map(p => p.id);
    await change(`s.moments[1].when = { type: 'time', seconds: 0.8 }; s.moments[1].move = 0.6; s.panels.forEach(p => { p.loop = false; })`);
    await button('▶ Play from here', '#momentBar'); await wait(400);
    check('it can be played from the moment being arranged', (await state()).at === 1, await state());
    await play(); await wait(400);
    let s1 = await seen();
    check('it opens on the split screen, without the words', near(s1['Panel 1'], [0, 0, 960, 1080]) && near(s1['Panel 2'], [960, 0, 960, 1080]) && !s1['Words 3'], s1);
    await until(() => inFrame(`player._panelVideos().every(v => v.currentTime > 0.1)`), 3000);
    const times = await inFrame(`player._panelVideos().map(v => v.currentTime)`);
    check('both videos play, in step', times.length === 2 && Math.abs(times[0] - times[1]) < 0.15, times);
    check('one is silent', same(await inFrame(`player._panelVideos().map(v => v.muted)`), [false, true]));
    await until(async () => (await state()).at === 1, 2000); await wait(200);
    s1 = await seen();
    check('after its seconds, they glide', s1['Panel 1'][2] > 980 && s1['Panel 1'][2] < 1900, s1);
    const mid = await inFrame(`player._panelVideos().map(v => v.currentTime)`);
    await wait(700); s1 = await seen();
    check('to their new places, with the words', near(s1['Panel 1'], [0, 0, 1920, 1080]) && near(s1['Panel 2'], [1270, 660, 620, 390]) && !!s1['Words 3'], s1);
    check('without the videos starting again', mid.every((t, i) => t > times[i]), [times, mid]);

    // ── The other ways a moment can come ──
    await change(`s.moments[1].when = { type: 'click' }`); await play(); await wait(900);
    check('“when the player clicks” waits', (await state()).at === 0);
    check('and shows there’s something to click for', await inFrame(`document.querySelector('.fmv-hotspots').classList.contains('next')`));
    await click(500, 500); check('a click brings it on', (await state()).at === 1);
    await play(); await wait(300);
    await inFrame(`document.dispatchEvent(new KeyboardEvent('keydown', { key: ' ', bubbles: true }))`);
    check('so does Space', (await state()).at === 1);

    await change(`s.moments[1].when = { type: 'ended', panel: '${ids[1]}' }`); await play(); await wait(500);
    check('“when a video ends” waits', (await state()).at === 0);
    check('then comes', await until(async () => (await state()).at === 1, 4000) && await inFrame(`player._panelVideos()[1].ended`));

    await change(`const a = st.addCharacter('Kusabi'); s.moments[0].actions = [Object.assign(st.emptyAction('talk'), { lines: [st.emptyLine(a.id, 'Well?'), st.emptyLine('', 'Nobody speaks.')] })]; s.moments[1].when = { type: 'talk' }`);
    await play(); await wait(500);
    check('a moment can start a conversation, and the next waits for it', (await state()).talking && (await state()).at === 0, await state());
    await shot('3 talking');
    for (let i = 0; i < 4; i++) { await click(900, 300); await wait(40); }
    check('“when the talking is over” comes straight after', await until(async () => (await state()).at === 1, 500) && !(await state()).talking, await state());

    await change(`s.moments[0].actions = []; s.moments[1].when = { type: 'test', test: { variable: 'found', op: 'is', value: true } };
      s.panels[1].actions = [Object.assign(st.emptyAction('set'), { variable: 'found', op: 'set', value: true })]; s.moments[1].actions = [Object.assign(st.emptyAction('moment'), { moment: '' })]`);
    check('Check notices an unfinished jump', (await run(`Studio.store.problems(Studio.store.scene('p'))`)).some(x => x.startsWith('Moment 2')));
    await change(`s.moments[1].actions = []`);
    await play(); await wait(600);
    await click(400, 500); await wait(150);
    check('clicking elsewhere does nothing', (await state()).at === 0);
    await click(1400, 500); await wait(100);
    check('clicking a panel runs its actions, which brings on “when something is true”', (await state()).at === 1, await state());

    // ── Panels that come and go, jumping, choices ──
    await change(`s.panels[1].actions = []; s.moments[1].when = { type: 'time', seconds: 0.3 }; st.addMoment(s, 1); s.moments[2].when = { type: 'time', seconds: 0.3 };
      s.moments[2].places['${ids[1]}'].on = false; s.moments[2].move = 0.2; s.panels[0].loop = s.panels[1].loop = true; st.addChoice(s, 'end', 'Go on')`);
    await play(); await wait(250);
    check('choices wait for the last moment', !(await state()).choices);
    await until(async () => (await state()).at === 2, 3000); await wait(400);
    check('then appear', (await state()).choices);
    s1 = await seen();
    check('a panel can leave', !s1['Panel 2'] && !!s1['Panel 1'], s1);
    check('and its video stops', same(await inFrame(`player._panelVideos().map(v => v.paused)`), [false, true]));
    await inFrame(`document.querySelector('.fmv-choice').click()`); await wait(200);
    check('a choice goes on, and nothing is left playing', (await state()).scene === 'end' && await inFrame(`!player.panels && !document.querySelector('.fmv-panel')`));
    await change(`s.moments[2].actions = [Object.assign(st.emptyAction('moment'), { moment: s.moments[0].id })]`);
    await play(); await until(async () => (await state()).at === 2, 3000);
    check('a moment can jump back to an earlier one', await until(async () => (await state()).at === 0, 1000));
    await wait(200); check('and it carries on from there', await until(async () => (await state()).at === 1, 2000));
    await change(`s.moments[2].actions = [Object.assign(st.emptyAction('goto'), { target: 'end' })]; s.choices = []`);
    await play(); check('or go to another scene', await until(async () => (await state()).scene === 'end', 4000));
    await run(`Studio.store.game.startScene = 'p'`);
    check('which the checker can follow', await run(`Studio.checker.reachable(Studio.store.game).has('end')`));

    // ── Ready-made layouts ──
    const layout = async key => { await run(`(() => { const s = document.querySelector('#momentBar select'); s.value = '${key}'; s.dispatchEvent(new Event('change')); })()`); await wait(250); };
    await run(`Studio.store.setView('stage', 'p'); Studio.store.setMoment(0)`); await wait(200);
    await layout('three');
    check('“Three across” makes the panel it’s missing', (await places(0)).filter(Boolean).length === 3 && (await scene()).panels.length === 4, await places(0));
    await layout('inset');
    check('“Picture in picture” hides the rest', same((await places(0)).filter(Boolean), [[0, 0, 1920, 1080], [1300, 690, 560, 315]]), await places(0));
    check('and clears away the empty one it no longer needs', (await scene()).panels.length === 3, (await scene()).panels.map(p => p.name));
    await layout('framed');
    await change(`const w = s.panels.filter(p => p.kind === 'media' && s.moments[0].places[p.id].on)[0]; w.file = 'media/wide.png'; w.drift = 'across'; w.driftSeconds = 2; w.borderWidth = 2; w.borderColor = '#cc0000';
      s.panels.filter(p => p.kind === 'text').forEach(p => { p.color = '#cc0000'; p.opacity = 1; p.textColor = '#000000'; }); s.media.type = 'video'; s.media.file = 'media/left.webm'; s.moments.splice(1);
      st.game.characters[0].place = 'bottom'; s.moments[0].actions = [Object.assign(st.emptyAction('talk'), { lines: [st.emptyLine(st.game.characters[0].id, 'If so, then I’ll handle it.')] })]`);
    check('changing the background while arranging still shows this moment', await until(async () => Object.keys(await seen()).length === 3, 3000) && !(await state()).talking, await seen());
    await wait(500); await shot('4 framed on the stage');
    await run(`Studio.store.setView('map')`); await wait(1200);
    check('a framed scene plays, over a video, with someone talking', (await state()).talking && Object.keys(await seen()).length === 3 && await inFrame(`document.querySelector('.fmv-layer video') && !document.querySelector('.fmv-layer video').paused`), await seen());
    const drift = () => inFrame(`getComputedStyle(document.querySelector('.fmv-panel-media.drift')).objectPosition`);
    const d1 = await drift(); await wait(400);
    check('the picture in its window drifts', d1 !== await drift(), d1);
    await run(`document.getElementById('btnPlay').click()`); await wait(1500); await shot('5 framed playing');
    await run(`Studio.preview.exitFull()`);
    await run(`Studio.graph.duplicate('p')`); await wait(300);
    check('a copy is complete', await run(`(() => { const st = Studio.store, c = st.scene(st.selected); return c.id !== 'p' && c.panels.length === st.scene('p').panels.length && c.panels.every(p => c.moments[0].places[p.id]); })()`));

    // ── Saving, loading, exporting ──
    const again = await run(`(() => { const st = Studio.store; const before = JSON.stringify(st.scene('p')); const g = JSON.parse(JSON.stringify(st.game)); st.load({ game: g, dir: st.dir, baseUrl: st.baseUrl }); return before === JSON.stringify(st.scene('p')); })()`);
    check('opening the project again changes nothing', again);
    await run(`window.studio.exportGame(Studio.store.dir, Studio.store.game)`); await wait(600);
    const files = fs.readdirSync(path.join(outDir, 'export'), { recursive: true }).map(String);
    check('exports include what’s in the panels', ['wide.png', 'left.webm', 'right.webm'].every(f => files.some(x => x.endsWith(f))), files);
  } catch (e) { log.push('FAIL  ' + (e.stack || e)); }
  fs.writeFileSync(path.join(outDir, 'log.txt'), log.join('\n') + '\n');
  app.exit(log.some(l => l.startsWith('FAIL')) ? 1 : 0);
});
