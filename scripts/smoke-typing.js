// Smoke test for typing into the inspector after pop-ups: Kinoautomat's own "Delete scene?" box
// (Esc cancels, Enter confirms) and a file picker, with real key presses. Expects a project with a
// video scene "end" (e.g. the smoke-checker.js project). Run with:
//   npx electron scripts/smoke-typing.js <projectDir> <outDir> <any picture file>
const path = require('path');
const fs = require('fs');
const [projectDir, outDir, picture] = process.argv.slice(2).map(p => path.resolve(p));
const { app, dialog, BrowserWindow } = require('electron');
app.disableHardwareAcceleration();
app.setPath('userData', path.join(outDir, 'userdata'));
dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [picture] });
require('../main.js');
const wait = ms => new Promise(r => setTimeout(r, ms));
const log = [];

app.whenReady().then(async () => {
  await wait(1500);
  const wc = BrowserWindow.getAllWindows()[0].webContents;
  wc.on('console-message', e => log.push(`[console:${e.level}] ${e.message}`));
  const run = code => wc.executeJavaScript(code);
  const click = async selector => {
    const r = await run(`(() => { const e = document.querySelector(${JSON.stringify(selector)}); e.scrollIntoView({ block: 'center' }); const b = e.getBoundingClientRect(); return { x: Math.round(b.left + b.width / 2), y: Math.round(b.top + b.height / 2) }; })()`);
    wc.sendInputEvent({ type: 'mouseDown', x: r.x, y: r.y, button: 'left', clickCount: 1 });
    wc.sendInputEvent({ type: 'mouseUp', x: r.x, y: r.y, button: 'left', clickCount: 1 });
    await wait(200);
  };
  const press = async key => { wc.sendInputEvent({ type: 'keyDown', keyCode: key }); wc.sendInputEvent({ type: 'keyUp', keyCode: key }); await wait(150); };
  const type = async text => { for (const ch of text) { wc.sendInputEvent({ type: 'char', keyCode: ch }); await wait(20); } await wait(200); };
  const nameNow = () => run(`Studio.store.scene('end') ? Studio.store.scene('end').name : '(deleted)'`);
  // Click into the scene's name box, go to the end, and type
  const typeIntoName = async text => { await click('#inspector .title-input'); await press('End'); await type(text); return nameNow(); };

  try {
    await run(`studio.openProject(${JSON.stringify(projectDir)}).then(p => { Studio.store.load(p); document.getElementById('welcome').hidden = true; })`);
    await wait(1200);
    await run(`Studio.store.select('end')`); await wait(400);
    log.push('typing at the start: ' + await typeIntoName(' A'));

    await click('#inspector .inspector-foot .danger'); await wait(300);
    log.push('Delete scene → box shows: ' + await run(`JSON.stringify([!document.getElementById('askDialog').hidden, document.getElementById('askText').textContent, document.getElementById('askYes').textContent])`));
    await press('Escape'); await wait(300);
    log.push('Esc → ' + await run(`document.getElementById('askDialog').hidden ? 'closed' : 'still open'`) + ', scene: ' + await nameNow());
    log.push('typing after cancelling: ' + await typeIntoName('B'));

    await click('#inspector .inspector-foot .danger'); await wait(300);
    await press('Return'); await wait(400);
    log.push('Delete again, Enter → scene: ' + await nameNow());
    await run(`Studio.store.undo()`); await wait(300);
    await run(`Studio.store.select('end')`); await wait(300);
    log.push('undo brings it back: ' + await nameNow());

    // a file picker, then type
    await run(`Studio.store.select('end')`); await wait(300);
    await click('#inspector .file button'); await wait(800);
    log.push('picked a picture: ' + await run(`Studio.store.scene('end').media.file`) + ', page has keyboard focus: ' + wc.isFocused());
    log.push('typing after the file picker: ' + await typeIntoName('C'));
  } catch (e) { log.push('FAILED: ' + (e.stack || e)); }
  fs.writeFileSync(path.join(outDir, 'log.txt'), log.join('\n'));
  app.exit(0);
});
