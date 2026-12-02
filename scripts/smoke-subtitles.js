// Smoke test for subtitles: add an .srt to a video scene through the form, check lines appear on time,
// the look settings, and the on/off switch in an exported game's pause menu. Run with:
//   npx electron scripts/smoke-subtitles.js <projectDir> <outDir> <an .srt file>
// The project's start scene "clip" should be a video scene with a clip at least 5 seconds long.
const path = require('path');
const fs = require('fs');
const [projectDir, outDir, srt] = process.argv.slice(2).map(p => path.resolve(p));
process.env.KINOAUTOMAT_EXPORT_TO = outDir;
const { app, dialog, BrowserWindow } = require('electron');
app.disableHardwareAcceleration();
app.setPath('userData', path.join(outDir, 'userdata'));
dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [srt] });
require('../main.js');
const wait = ms => new Promise(r => setTimeout(r, ms));
const log = [];

app.whenReady().then(async () => {
  await wait(1500);
  const wc = BrowserWindow.getAllWindows()[0].webContents;
  wc.on('console-message', e => log.push(`[console:${e.level}] ${e.message}`));
  const run = code => wc.executeJavaScript(code);
  const inFrame = code => wc.mainFrame.frames[0].executeJavaScript(code);
  const subtitle = async at => {
    await inFrame(`player.video.pause(); player.video.currentTime = ${at}`); await wait(350);
    return inFrame(`JSON.stringify([document.querySelector('.fmv-subs').className, document.querySelector('.fmv-subs').textContent])`);
  };
  try {
    await run(`studio.openProject(${JSON.stringify(projectDir)}).then(p => { Studio.store.load(p); document.getElementById('welcome').hidden = true; })`);
    await wait(1200);
    await run(`Studio.store.select('clip')`); await wait(800);
    // the Subtitles row's "Choose…" button (the folder dialog is stubbed to pick the .srt)
    await run(`[...document.querySelectorAll('#inspector .row')].find(r => r.textContent.startsWith('Subtitles')).querySelector('button').click()`);
    await wait(800);
    log.push('scene subtitles: ' + await run(`JSON.stringify(Studio.store.scene('clip').subtitles)`));
    log.push('form: ' + await run(`[...document.querySelectorAll('#inspector .row')].filter(r => /Subtitles|lines?Reload/.test(r.textContent)).map(r => r.textContent).join(' / ')`));
    await wait(1500);
    for (const at of [0.2, 1, 3.5, 6]) log.push(`at ${at}s: ` + await subtitle(at));

    await run(`Object.assign(Studio.store.game.subtitles, { position: 'top', style: 'outline', size: 52 }); Studio.store.commit('edit')`); await wait(400);
    log.push('top, outline, 52px: ' + await subtitle(1) + ' ' + await inFrame(`getComputedStyle(document.querySelector('.fmv-subs')).fontSize`));
    await run(`Studio.store.game.subtitles.on = false; Studio.store.commit('edit')`); await wait(400);
    log.push('switched off in Project settings: ' + await subtitle(1));
    await run(`Studio.store.game.subtitles.on = true; Studio.store.commit('edit')`); await wait(300);

    // Exported game: the lines travel inside game.js; Esc menu switches them, and the choice is remembered
    await run(`studio.exportGame(Studio.store.dir, Studio.store.game)`); await wait(3000);
    const index = path.join(outDir, 'Subs Test (web)', 'index.html');
    log.push('game.js has the lines: ' + fs.readFileSync(path.join(outDir, 'Subs Test (web)', 'game.js'), 'utf8').includes('Shaw was working with someone.'));
    const game = new BrowserWindow({ width: 960, height: 540 });
    await game.loadFile(index); await wait(2500);
    const g = code => game.webContents.executeJavaScript(code);
    log.push('exported, at 1s: ' + await g(`player.video.pause(); player.video.currentTime = 1; new Promise(r => setTimeout(() => r(document.querySelector('.fmv-subs').textContent), 350))`));
    await g(`player.togglePause()`); await wait(200);
    log.push('pause menu: ' + await g(`JSON.stringify([...document.querySelectorAll('.fmv-menu .fmv-choice')].map(b => b.textContent))`));
    await g(`[...document.querySelectorAll('.fmv-menu .fmv-choice')].find(b => b.textContent.startsWith('Subtitles')).click()`); await wait(200);
    log.push('after clicking it: ' + await g(`JSON.stringify([[...document.querySelectorAll('.fmv-menu .fmv-choice')].map(b => b.textContent)[2], player.subsOn])`));
    await game.loadFile(index); await wait(2000);
    log.push('reopened, still off: ' + await g(`String(player.subsOn)`));
  } catch (e) { log.push('FAILED: ' + (e.stack || e)); }
  fs.writeFileSync(path.join(outDir, 'log.txt'), log.join('\n'));
  app.exit(0);
});
