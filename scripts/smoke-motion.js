// Smoke test for moving hotspots. Makes its own project in <outDir>/project, recording two short videos
// with the browser's own recorder: a spinning "fan" (scenery, over an invisible clickable area) and a
// "character" .mp4 with an outline picture. Checks the editor's forms and stage, then plays it: the videos
// play, the fan lets clicks through, and hovering the character shows its glowing outline. Run with:
//   npx electron scripts/smoke-motion.js <outDir>
const { app, BrowserWindow, nativeImage } = require('electron');
const path = require('path');
const fs = require('fs');
const outDir = path.resolve(process.argv[2] || 'smoke-motion-out');
const projectDir = path.join(outDir, 'project');
const media = path.join(projectDir, 'media');
app.disableHardwareAcceleration();
app.setPath('userData', path.join(outDir, 'userdata'));
require('../main.js');
const wait = ms => new Promise(r => setTimeout(r, ms));
const log = [];

/** A PNG: transparent, or filled, with coloured rectangles [x, y, w, h, [r, g, b]] on it. */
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
  fs.writeFileSync(path.join(media, file), nativeImage.createFromBitmap(px, { width, height }).toPNG());
}

/** Record two seconds of a spinning bar on a canvas, as the given type, into a file. */
async function record(file, mime, colour) {
  const win = new BrowserWindow({ show: false, width: 400, height: 400 });
  await win.loadURL('about:blank');
  const bytes = await win.webContents.executeJavaScript(`new Promise((resolve, reject) => {
    const type = ${JSON.stringify(mime)};
    if (!MediaRecorder.isTypeSupported(type)) { resolve(null); return; }
    const c = document.createElement('canvas'); c.width = 320; c.height = 240;
    const g = c.getContext('2d');
    let t = 0;
    const draw = () => { g.fillStyle = '#223'; g.fillRect(0, 0, 320, 240); g.save(); g.translate(160, 120); g.rotate(t += 0.2);
      g.fillStyle = ${JSON.stringify(colour)}; g.fillRect(-100, -12, 200, 24); g.restore(); };
    const timer = setInterval(draw, 33); draw();
    const rec = new MediaRecorder(c.captureStream(30), { mimeType: type });
    const parts = [];
    rec.ondataavailable = e => parts.push(e.data);
    rec.onstop = async () => { clearInterval(timer); resolve([...new Uint8Array(await new Blob(parts).arrayBuffer())]); };
    rec.start(); setTimeout(() => rec.stop(), 2000);
  })`);
  win.destroy();
  if (!bytes) return false;
  fs.writeFileSync(path.join(media, file), Buffer.from(bytes));
  return true;
}

async function makeProject() {
  fs.rmSync(projectDir, { recursive: true, force: true });   // not outDir: the app is using userdata in there
  fs.mkdirSync(media, { recursive: true });
  png('office.png', 1920, 1080, [], [50, 55, 60]);
  png('outline.png', 320, 240, [[0, 0, 320, 6, [255, 255, 255]], [0, 234, 320, 6, [255, 255, 255]], [0, 0, 6, 240, [255, 255, 255]], [314, 0, 6, 240, [255, 255, 255]]]);
  const fan = await record('fan.webm', 'video/webm;codecs=vp9', '#ddd');
  const mp4 = await record('character.mp4', 'video/mp4', '#e94') || await record('character.mp4', 'video/webm', '#e94');   // named .mp4 either way
  log.push(`(recorded videos: fan.webm ${fan}, character.mp4 ${mp4})`);
  const msg = text => [{ id: 'a_' + text.length, type: 'message', text, condition: null }];
  const hs = (id, x, y, extra) => Object.assign({ id, name: id, image: '', x, y, w: 320, h: 240, condition: null, actions: [] }, extra);
  const game = {
    format: 'kinoautomat', version: 1, id: 'game_motion', title: 'Motion test', startScene: 'office',
    scenes: [{
      id: 'office', name: 'Office', type: 'hotspots', x: 80, y: 80, media: { type: 'image', file: 'media/office.png', fit: 'cover' },
      hotspots: [
        hs('h_under', 200, 200, { actions: msg('Under the fan') }),                                 // an invisible area…
        hs('h_fan', 200, 200, { image: 'media/fan.webm', scenery: true }),                          // …with the fan over it
        hs('h_char', 1000, 400, { image: 'media/character.mp4', outline: 'media/outline.png', actions: msg('Hello there') }),
        hs('h_once', 1400, 700, { image: 'media/fan.webm', loop: false, actions: msg('Once') }),
      ],
    }],
  };
  fs.writeFileSync(path.join(projectDir, 'game.json'), JSON.stringify(game, null, 2));
}

app.whenReady().then(async () => {
  await makeProject();
  await wait(1000);
  const win = BrowserWindow.getAllWindows().find(w => w.isVisible()) || BrowserWindow.getAllWindows()[0];
  const wc = win.webContents;
  wc.on('console-message', e => { if (e.level === 'error' || e.level === 3) log.push(`[console error] ${e.message}`); });
  const run = code => wc.executeJavaScript(code);
  const inFrame = code => wc.mainFrame.frames[0].executeJavaScript(code);
  const check = (label, ok, detail) => log.push(`${ok ? 'PASS' : 'FAIL'} ${label}${detail ? ' — ' + detail : ''}`);

  try {
    await run(`studio.openProject(${JSON.stringify(projectDir)}).then(p => { Studio.store.load(p); document.getElementById('welcome').hidden = true; })`);
    await wait(1200);

    // ── The editor ──
    const problems = await run(`JSON.stringify(Studio.store.problems(Studio.store.scene('office')))`);
    check('scenery isn’t flagged for doing nothing', problems === '[]', problems);
    await run(`Studio.store.setView('stage', 'office'); Studio.store.selectHotspot('h_fan')`); await wait(500);
    const fanForm = await run(`JSON.stringify({ head: document.querySelector('#inspector .eyebrow').textContent, sections: [...document.querySelectorAll('#inspector h3')].map(h => h.textContent) })`);
    check('scenery form has no "When clicked"', fanForm.includes('"head":"Scenery"') && !fanForm.includes('When clicked'), fanForm);
    await run(`Studio.store.selectHotspot('h_char')`); await wait(300);
    const charForm = await run(`[...document.querySelectorAll('#inspector h3')].map(h => h.textContent).join(', ')`);
    check('an .mp4 hotspot offers a glow outline', charForm.includes('Glow when the mouse is over it') && charForm.includes('When clicked'), charForm);
    const videos = await run(`(() => { const v = document.querySelectorAll('#stageLayer video'); v.forEach(x => { x.__kept = true; }); return v.length; })()`);
    await run(`Studio.store.hotspot('h_char').x += 5; Studio.store.commit('edit')`); await wait(400);
    const kept = await run(`[...document.querySelectorAll('#stageLayer video')].every(v => v.__kept && !v.paused)`);
    check('the stage shows the videos and keeps them playing through edits', videos === 3 && kept, `videos ${videos}, kept playing ${kept}`);
    await run(`Studio.store.setView('map'); Studio.store.select(null)`); await wait(300);

    // ── Playing it ──
    await inFrame(`player.start('office')`); await wait(1500);
    const playing = await inFrame(`JSON.stringify([...document.querySelectorAll('.fmv-hotspot video')].map(v => ({ t: +v.currentTime.toFixed(2), paused: v.paused, loop: v.loop, muted: v.muted })))`);
    const pv = JSON.parse(playing);
    check('videos play silently, looping unless told not to', pv.length === 3 && pv.every(v => v.muted && v.t > 0) && pv[0].loop && pv[1].loop && !pv[2].loop, playing);
    const fan = await inFrame(`(() => { const f = document.querySelector('.fmv-hotspot.scenery'); const r = f.getBoundingClientRect();
      const under = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
      return JSON.stringify({ tag: f.tagName, under: under && under.closest('.fmv-hotspot') ? under.closest('.fmv-hotspot').getAttribute('aria-label') : null }); })()`);
    check('the fan is scenery: not a button, and clicks reach the area under it', fan === '{"tag":"DIV","under":"h_under"}', fan);

    // Hover the character with the real mouse, to see the outline glow
    const at = await inFrame(`(() => { const r = document.querySelector('[aria-label="h_char"]').getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; })()`);
    const frame = await run(`(() => { const r = document.querySelector('iframe').getBoundingClientRect(); return { x: r.left, y: r.top }; })()`);
    const before = await inFrame(`getComputedStyle(document.querySelector('[aria-label="h_char"] .fmv-outline')).opacity`);
    wc.sendInputEvent({ type: 'mouseMove', x: Math.round(frame.x + at.x), y: Math.round(frame.y + at.y) });
    await wait(500);
    const after = await inFrame(`(() => { const o = document.querySelector('[aria-label="h_char"] .fmv-outline'); const b = o.parentNode;
      return JSON.stringify({ opacity: getComputedStyle(o).opacity, glow: getComputedStyle(o).filter.includes('drop-shadow'), box: getComputedStyle(b).filter }); })()`);
    check('hovering the character fades in its glowing outline (not a glowing rectangle)', before === '0' && /"opacity":"1","glow":true,"box":"none"/.test(after), `before ${before}, after ${after}`);
    try { fs.writeFileSync(path.join(outDir, 'hover.png'), (await wc.capturePage()).toPNG()); } catch (e) { /* no screenshot */ }
    await inFrame(`document.querySelector('[aria-label="h_char"]').click()`); await wait(300);
    const said = await inFrame(`document.querySelector('.fmv-say').textContent`);
    check('clicking the character runs its actions', said === 'Hello there', said);
  } catch (e) { log.push('FAILED: ' + (e.stack || e)); }
  const text = log.join('\n');
  fs.writeFileSync(path.join(outDir, 'log.txt'), text);
  console.log(text);
  app.exit(/FAIL/.test(text) ? 1 : 0);
});
