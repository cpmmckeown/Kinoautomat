// Smoke test for conversations. Makes its own project in <outDir>/project (recording a short video with the
// browser's own recorder), writes a conversation through the editor's forms, both line by line and as a
// script, then plays it with real clicks and keys: typing, skipping, conditions, choices and scene changes
// that wait, the video pausing, and actions that carry on once a conversation is over. Then exports it. Run with:
//   npx electron scripts/smoke-talk.js <outDir>
const path = require('path');
const fs = require('fs');
const outDir = path.resolve(process.argv[2] || 'smoke-talk-out');
const projectDir = path.join(outDir, 'project');
const media = path.join(projectDir, 'media');
fs.mkdirSync(path.join(outDir, 'export'), { recursive: true });
process.env.KINOAUTOMAT_EXPORT_TO = path.join(outDir, 'export');
const { app, BrowserWindow, nativeImage } = require('electron');
app.disableHardwareAcceleration();
app.setPath('userData', path.join(outDir, 'userdata'));
require('../main.js');
const wait = ms => new Promise(r => setTimeout(r, ms));
const log = [];
const check = (what, ok, detail) => log.push(`${ok ? 'PASS' : 'FAIL'}  ${what}${ok ? '' : '  ' + JSON.stringify(detail)}`);

/** A PNG filled with a colour, with coloured rectangles [x, y, w, h, [r, g, b]] on it. */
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

/** Record a second and a half of a moving square. */
async function record(file) {
  const win = new BrowserWindow({ show: false, width: 400, height: 400 });
  await win.loadURL('about:blank');
  const bytes = await win.webContents.executeJavaScript(`new Promise(resolve => {
    const c = document.createElement('canvas'); c.width = 320; c.height = 180;
    const g = c.getContext('2d'); let n = 0;
    const draw = setInterval(() => { g.fillStyle = '#234'; g.fillRect(0, 0, 320, 180); g.fillStyle = '#fa4'; g.fillRect(n++ * 4, 70, 40, 40); }, 30);
    const r = new MediaRecorder(c.captureStream(30), { mimeType: 'video/webm' }); const parts = [];
    r.ondataavailable = e => parts.push(e.data);
    r.onstop = async () => { clearInterval(draw); resolve([...new Uint8Array(await new Blob(parts).arrayBuffer())]); };
    r.start(); setTimeout(() => r.stop(), 1500);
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
  const section = title => `[...document.querySelectorAll('#inspector section')].find(s => s.querySelector('h3').textContent === '${title}')`;
  const press = text => run(`[...${section('Conversation')}.querySelectorAll('button')].find(b => b.textContent.startsWith('${text}')).click()`);
  const fill = (selector, text) => run(`(() => { const i = ${section('Conversation')}.querySelector(${JSON.stringify(selector)}); i.value = ${JSON.stringify(text)}; i.dispatchEvent(new Event('input')); i.dispatchEvent(new Event('change')); })()`);
  const talk = () => inFrame(`(() => { const b = document.querySelector('.fmv-talk-box'); return { on: !!player.talk && document.querySelector('.fmv-talk').classList.contains('on'),
    name: document.querySelector('.fmv-talk-name').textContent, shown: document.querySelector('.fmv-talk-text').firstChild.textContent, text: document.querySelector('.fmv-talk-text').textContent,
    typed: b.classList.contains('typed'), pic: b.classList.contains('pictured') && document.querySelector('.fmv-talk-pic').getAttribute('src').split('/').pop(), box: b.className,
    scene: player.current, choices: player.choicesShown, items: player.items, vars: player.vars }; })()`);
  const click = () => inFrame(`document.elementFromPoint(innerWidth / 2, innerHeight / 3).click()`);
  const key = k => inFrame(`document.dispatchEvent(new KeyboardEvent('keydown', { key: ${JSON.stringify(k)}, bubbles: true }))`);
  const until = async (test, ms) => { for (let t = 0; t < ms; t += 100) { if (await test()) return true; await wait(100); } return false; };

  try {
    fs.mkdirSync(media, { recursive: true });
    png('room.png', 960, 540, [40, 48, 60], [[0, 360, 960, 180, [70, 58, 48]], [620, 120, 180, 180, [140, 170, 190]]]);
    png('anna.png', 200, 240, [190, 170, 140], [[60, 50, 80, 100, [235, 200, 170]], [30, 160, 140, 80, [90, 50, 110]]]);
    png('ben.png', 200, 240, [120, 130, 140], [[60, 50, 80, 100, [200, 160, 130]], [30, 160, 140, 80, [40, 70, 60]]]);
    png('anna cross.png', 200, 240, [190, 90, 80], [[60, 50, 80, 100, [235, 200, 170]]]);
    await record('clip.webm');

    await run(`(() => {
      const st = Studio.store;
      const g = st.emptyGame('Talking');
      g.items = [{ id: 'key', name: 'Key', image: '', description: '', closeup: '' }];
      g.variables = [{ id: 'met', name: 'met', type: 'flag', value: false }];
      g.theme.transition = { type: 'cut', seconds: 0 };
      g.scenes[0].id = g.startScene = 'clip';
      Object.assign(g.scenes[0].media, { file: 'media/clip.webm', muted: true });
      st.load({ game: g, dir: ${JSON.stringify(projectDir)}, baseUrl: ${JSON.stringify('file://' + projectDir + '/')} });
      const room = st.addScene(400, 80, 'Room', 'video'); room.id = 'room';
      room.media = { type: 'image', file: 'media/room.png', loop: false, muted: false, fit: 'cover' }; room.showChoices.at = 'start';
      const place = st.addScene(800, 80, 'Hall', 'hotspots'); place.id = 'hall'; place.media.file = 'media/room.png';
      st.addChoice(room, 'hall', 'Go to the hall');
      g.scenes[0].whenEnds = { action: 'goto', target: 'room' };
      st.commit('structure');
      document.getElementById('welcome').hidden = true;
      st.select('room');
    })()`);
    await wait(500);

    // ── Writing it ──
    await press('+ Write or paste'); await wait(200);
    await fill('textarea.script', 'Anna: Did you hear that?\nBen: Hear what?\nThe lights go out.\nAnna: That.\n    Right there.\n: Note: this is the narrator too.');
    await wait(300);
    const lines = () => run(`(() => { const st = Studio.store; return st.scene('room').dialogue.lines.map(l => [(st.game.characters.find(c => c.id === l.character) || {}).name || '', l.text]); })()`);
    const want = [['Anna', 'Did you hear that?'], ['Ben', 'Hear what?'], ['', 'The lights go out.'], ['Anna', 'That.\nRight there.'], ['', 'Note: this is the narrator too.']];
    check('a script becomes lines and characters', JSON.stringify(await lines()) === JSON.stringify(want), await lines());
    const ids = await run(`Studio.store.scene('room').dialogue.lines.map(l => l.id)`);
    await run(`Studio.store.scene('room').dialogue.lines[1].place = 'top-right'`);
    const script = await run(`Studio.store.toScript(Studio.store.scene('room').dialogue.lines)`);
    await fill('textarea.script', script.replace('Hear what?', 'Hear… what?') );
    await wait(200);
    const after = await run(`Studio.store.scene('room').dialogue.lines.map(l => [l.id, l.place, l.text])`);
    check('rewording in the script keeps each line’s settings', JSON.stringify(after.map(l => l[0])) === JSON.stringify(ids) && after[1][1] === 'top-right' && after[1][2] === 'Hear… what?', after);
    check('a script comes back the same', await run(`(() => { const st = Studio.store, l = st.scene('room').dialogue.lines, a = st.toScript(l); const n = st.game.characters.length; st.fromScript(l, a); return a === st.toScript(l) && n === st.game.characters.length; })()`));
    await shot('1 script');

    await press('Line by line'); await wait(200);
    await press('+ Add line'); await wait(200);
    check('a new line is ready to type in', await run(`document.activeElement.tagName === 'TEXTAREA' && document.activeElement.closest('.card.line') === [...document.querySelectorAll('.card.line')].pop()`));
    wc.focus();
    await wc.insertText('You should not see this.'); await wait(200);
    await run(`document.activeElement.blur()`);
    check('typing goes into the line', (await lines())[5][1] === 'You should not see this.', await lines());
    await run(`(() => { const st = Studio.store, c = st.game.characters; c[0].image = 'media/anna.png'; c[1].image = 'media/ben.png'; c[1].side = 'right';
      const l = st.scene('room').dialogue.lines; l[3].image = 'media/anna cross.png'; l[5].condition = { variable: 'met', op: 'is', value: true }; st.commit('structure'); })()`);
    await wait(300);
    await run(`${section('Conversation')}.scrollIntoView()`); await shot('2 lines');
    await run(`document.querySelector('details.cast summary').click()`); await wait(200);
    check('characters can be set up right there', await run(`document.querySelectorAll('details.cast .card.item').length === 2`));

    // ── Playing it ──
    await inFrame(`player.start('room')`); await wait(350);
    let t = await talk();
    check('the first line types itself out', t.on && t.name === 'Anna' && !t.typed && t.shown.length > 0 && t.text === 'Did you hear that?', t);
    check('with her portrait', t.pic === 'anna.png', t);
    check('choices wait', !t.choices, t);
    await click(); t = await talk();
    check('a click finishes the line', t.typed && t.shown === 'Did you hear that?', t);
    await shot('3 playing');
    await click(); t = await talk();
    check('another click moves on; Ben is top right, portrait on the right', t.name === 'Ben' && /at-top-right flip/.test(t.box), t);
    await key(' '); await wait(50); await shot('4 other side'); await key('Enter'); t = await talk();
    check('Space and Enter work too; the narrator has no name or portrait', t.text === 'The lights go out.' && !t.name && !t.pic, t);
    await click(); await click(); t = await talk();
    check('a line can have its own portrait', t.pic === 'anna%20cross.png', t);
    await run(`Studio.store.scene('room').dialogue.lines[3].text = 'That. Over there.'; Studio.store.commit('edit')`); await wait(300); t = await talk();
    check('editing a line shows straight away, without starting again', t.text === 'That. Over there.', t);
    await click(); if (!(await talk()).text.startsWith('Note')) await click();
    await click(); await click(); t = await talk();
    check('the line with a condition is skipped, and the choices appear', !t.on && t.choices, t);

    // ── With a video ──
    await run(`(() => { const st = Studio.store, d = st.scene('clip').dialogue, a = st.game.characters[0].id; d.lines = [st.emptyLine(a, 'One.'), st.emptyLine(a, 'Two.')]; st.commit('structure'); })()`); await wait(300);
    await inFrame(`player.start('clip')`);
    await until(() => inFrame(`player.video && player.video.ended`), 5000); await wait(300); t = await talk();
    check('the video ends but waits for the conversation', t.scene === 'clip' && t.on && await inFrame(`player.video.ended`), t);
    for (let i = 0; i < 4; i++) { await click(); await wait(50); }
    t = await talk();
    check('then goes on to the next scene', t.scene === 'room', t);
    const setting = async change => { await run(`Object.assign(Studio.store.scene('clip').dialogue, ${JSON.stringify(change)}); Studio.store.commit('structure')`); await wait(300); await inFrame(`player.start('clip')`); };
    await setting({ pause: true }); await wait(500);
    const paused = await inFrame(`[player.video.paused, player.video.currentTime]`);
    check('“Pause the video while they talk” holds it', paused[0] && paused[1] < 0.5, paused);
    for (let i = 0; i < 4; i++) { await click(); await wait(50); }
    check('and it plays afterwards', !(await inFrame(`player.video.paused`)));
    check('to its end, and on', await until(async () => (await talk()).scene === 'room', 5000));
    await setting({ pause: false, at: 'time', seconds: 0.6 }); await wait(150);
    check('“After a number of seconds” waits', !(await talk()).on);
    check('then starts', await until(async () => (await talk()).on, 3000) && await inFrame(`player.video.currentTime >= 0.6`));
    await setting({ at: 'end' }); await wait(500);
    check('“When the video ends” waits', !(await talk()).on);
    check('then starts, still in the same scene', await until(async () => (await talk()).on, 5000) && (await talk()).scene === 'clip');

    // ── As an action ──
    await run(`(() => { const st = Studio.store, s = st.scene('hall'), a = st.game.characters[0].id;
      const say = text => Object.assign(st.emptyAction('talk'), { lines: [st.emptyLine(a, text)] });
      const man = st.addHotspot(s, 'Anna'); Object.assign(man, { id: 'anna', x: 100, y: 100 });
      const check = st.emptyAction('if'); check.test = { variable: 'met', op: 'is', value: true };
      check.then = [say('You again.')]; check.else = [say('Take this key.'), Object.assign(st.emptyAction('give'), { item: 'key' }), say('Look after it.')];
      man.actions = [check, Object.assign(st.emptyAction('set'), { variable: 'met', op: 'set', value: true })];
      const door = st.addHotspot(s, 'Door'); Object.assign(door, { id: 'door', x: 900, y: 100, condition: { item: 'key', op: 'has' } });
      s.dialogue.lines = [st.emptyLine('', 'The hall is cold.')];
      st.commit('structure'); st.select('hall'); st.setView('stage'); st.selectHotspot('anna'); })()`);
    await wait(400); await shot('5 action');
    const spots = () => inFrame(`[...document.querySelectorAll('.fmv-hotspot')].map(h => h.getAttribute('aria-label'))`);
    const spot = name => inFrame(`document.querySelector('.fmv-hotspot[aria-label="${name}"]').click()`);
    await inFrame(`player.start('hall')`); await wait(300);
    check('a point-and-click scene can open with a conversation', (await talk()).text === 'The hall is cold.');
    check('and nothing behind it can be clicked', await inFrame(`document.querySelector('.fmv-hotspots').inert`));
    await click(); await click();
    check('then the hotspots work', !(await talk()).on && !(await inFrame(`document.querySelector('.fmv-hotspots').inert`)));
    await spot('Anna'); t = await talk();
    check('clicking someone starts their conversation; what follows waits', t.text === 'Take this key.' && !t.items.length && t.vars.met === false, t);
    await click(); await click(); t = await talk();
    check('then the key is given and they go on talking', t.text === 'Look after it.' && t.items.join() === 'key', t);
    await click(); await click(); t = await talk();
    check('actions after the “if” still run', !t.on && t.vars.met === true, t);
    check('and the door appears', (await spots()).join() === 'Anna,Door', await spots());
    await spot('Anna'); t = await talk();
    check('next time they say something else', t.text === 'You again.', t);
    await inFrame(`player.goTo('hall')`); await wait(300);
    check('leaving stops the conversation, and the opening one isn’t repeated', !(await talk()).on);

    // ── Look, checks, undo, deleting ──
    await run(`Studio.look.show('talk')`); await wait(2500);
    const look = wc.mainFrame.frames.find(f => f !== wc.mainFrame.frames[0]);
    check('the Look shows a conversation', await look.executeJavaScript(`document.querySelector('.fmv-talk').classList.contains('on') && document.querySelector('.fmv-talk-name').textContent === 'Anna'`));
    await shot('6 look');
    await run(`Studio.look.close()`);
    const found = () => run(`Studio.checker.check(Studio.store.game).map(f => f.text)`);
    await run(`Studio.store.addCharacter('Cleo'); Studio.store.scene('hall').dialogue.lines.push(Studio.store.emptyLine()); Studio.store.commit('structure')`);
    const says = await found();
    check('Check notices silent characters and empty lines', says.some(x => x.includes('“Cleo” never says')) && says.some(x => x.includes('has no words')), says);
    await run(`Studio.store.undo()`);
    check('undo works', await run(`Studio.store.game.characters.length`) === 2);

    // ── Export ──
    await run(`Studio.store.saveNow()`);
    await run(`Studio.store.scene('room').dialogue.lines[0].image = 'media/missing.png'`);
    check('Check finds a missing portrait', (await run(`Studio.checker.missingFiles(Studio.store.game, Studio.store.dir).then(l => l.map(f => f.text))`)).some(x => x.includes('missing.png')));
    await run(`Studio.store.scene('room').dialogue.lines[0].image = ''`);
    await run(`Object.keys(window.studio).find(k => /exportWeb|exportGame/.test(k)) && window.studio[Object.keys(window.studio).find(k => /exportWeb|exportGame/.test(k))](Studio.store.dir, Studio.store.game)`);
    await wait(800);
    const files = fs.readdirSync(path.join(outDir, 'export'), { recursive: true }).map(String);
    check('exports include the portraits', ['anna.png', 'ben.png', 'anna cross.png'].every(f => files.some(x => x.endsWith(f))), files);
  } catch (e) { log.push('FAIL  ' + (e.stack || e)); }
  fs.writeFileSync(path.join(outDir, 'log.txt'), log.join('\n') + '\n');
  app.exit(log.some(l => l.startsWith('FAIL')) ? 1 : 0);
});
