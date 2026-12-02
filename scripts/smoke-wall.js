// Smoke test for the video wall: hover to play, click to go somewhere, both layouts, export.
// Expects a project whose start scene "wall" is a video wall with at least 4 video tiles, the first of which
// goes to scene "full1" when clicked. Run with:
//   npx electron scripts/smoke-wall.js <projectDir> <outDir>
const path = require('path');
const fs = require('fs');
const [projectDir, outDir] = process.argv.slice(2).map(p => path.resolve(p));
process.env.KINOAUTOMAT_EXPORT_TO = outDir;
const { app, BrowserWindow } = require('electron');
app.disableHardwareAcceleration();
app.setPath('userData', path.join(outDir, 'userdata'));
require('../main.js');
const wait = ms => new Promise(r => setTimeout(r, ms));
const log = [];

app.whenReady().then(async () => {
  await wait(1500);
  const wc = BrowserWindow.getAllWindows()[0].webContents;
  wc.on('console-message', e => log.push(`[console:${e.level}] ${e.message}`));
  const run = code => wc.executeJavaScript(code);
  const inFrame = code => wc.mainFrame.frames[0].executeJavaScript(code);
  const shot = async name => { try { fs.writeFileSync(path.join(outDir, name + '.png'), (await wc.capturePage()).toPNG()); } catch (e) { log.push(`(no screenshot ${name})`); } };
  const tiles = () => inFrame(`JSON.stringify([...document.querySelectorAll('.fmv-tile')].map(t => {
    const v = t.querySelector('video'), m = t.querySelector('.fmv-tile-media'), r = t.getBoundingClientRect(), s = document.querySelector('.fmv-stage').getBoundingClientRect();
    return { label: t.getAttribute('aria-label'), playing: v ? !v.paused : null, at: v ? +v.currentTime.toFixed(1) : null,
      filter: getComputedStyle(m).filter.replace(/\s+/g, ' '),
      box: [r.left - s.left, r.top - s.top, r.width, r.height].map(n => Math.round(n / s.width * 1920)) };
  }))`);
  const hover = (i, type) => inFrame(`document.querySelectorAll('.fmv-tile')[${i}].dispatchEvent(new MouseEvent('${type}'))`);
  try {
    await run(`studio.openProject(${JSON.stringify(projectDir)}).then(p => { Studio.store.load(p); document.getElementById('welcome').hidden = true; })`);
    await wait(3500);
    log.push('tiles, nothing hovered: ' + await tiles());
    await hover(1, 'mouseenter'); await wait(1500);
    log.push('hovering "The client": ' + await tiles());
    await run(`Studio.store.select('wall')`); await wait(400);
    await shot('1-tiles');
    await hover(1, 'mouseleave'); await wait(300);
    log.push('mouse off it again: ' + await tiles());

    // Two clips side by side filling the screen: grid 2 × 1, no spacing, cropped
    await run(`(() => { const w = Studio.store.scene('wall').wall; Object.assign(w, { layout: 'grid', columns: 2, rows: 1, gap: 0, padding: 0, radius: 0, fill: 'crop' });
      Studio.store.scene('wall').tiles.splice(2); Studio.store.commit('structure'); })()`);
    await wait(2500);
    log.push('grid 2×1, no gaps: ' + await tiles());
    await hover(0, 'mouseenter'); await wait(800);
    await shot('2-side-by-side');
    await inFrame(`document.querySelectorAll('.fmv-tile')[0].click()`); await wait(1500);
    log.push('clicked the first tile: ' + await inFrame(`JSON.stringify({ scene: player.current, wallVideosLeft: document.querySelectorAll('.fmv-tile video').length })`));
    await run(`Studio.store.undo()`); await wait(300);

    log.push('form sections: ' + await run(`[...document.querySelectorAll('#inspector h3')].map(h => h.textContent).join(' | ')`));
    log.push('problems: ' + await run(`JSON.stringify(Studio.store.problems(Studio.store.scene('wall')))`));
    await run(`studio.exportGame(Studio.store.dir, Studio.store.game)`); await wait(4000);
    log.push('web export media: ' + JSON.stringify(fs.readdirSync(path.join(outDir, 'Wall Test (web)', 'media'))));
  } catch (e) { log.push('FAILED: ' + (e.stack || e)); }
  fs.writeFileSync(path.join(outDir, 'log.txt'), log.join('\n'));
  app.exit(0);
});
