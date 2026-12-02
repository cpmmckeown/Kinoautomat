// Smoke test for exporting: the export dialog, the web export (with its bundled font) and the
// desktop app export (twice, to check it replaces its own earlier build). Run with:
//   npx electron scripts/smoke-export.js <projectDir> <outDir>
// The project should use a bundled font (e.g. Cinzel). Then run scripts/smoke-exported-app.js on the app it makes.
const path = require('path');
const fs = require('fs');
const [projectDir, outDir] = process.argv.slice(2).map(p => path.resolve(p));
process.env.KINOAUTOMAT_EXPORT_TO = outDir;   // export straight into outDir, no folder dialog

const { app, BrowserWindow } = require('electron');
app.disableHardwareAcceleration();
app.setPath('userData', path.join(outDir, 'userdata'));
require('../main.js');

const wait = ms => new Promise(r => setTimeout(r, ms));
const log = [];
const until = async (test, ms) => { for (let t = 0; t < ms; t += 250) { if (test()) return true; await wait(250); } return false; };
const tree = (dir, depth = 0) => fs.readdirSync(dir).filter(f => depth < 1 || !/\.(pak|dll|bin|dat)$/.test(f)).sort();

app.whenReady().then(async () => {
  await wait(1500);
  const wc = BrowserWindow.getAllWindows()[0].webContents;
  wc.on('console-message', e => log.push(`[console:${e.level}] ${e.message}`));
  const run = code => wc.executeJavaScript(code);
  try {
    await run(`studio.openProject(${JSON.stringify(projectDir)}).then(p => { Studio.store.load(p); document.getElementById('welcome').hidden = true; })`);
    await wait(1500);
    const title = await run(`Studio.store.game.title`);
    const frame = wc.mainFrame.frames[0];
    await frame.executeJavaScript(`player.goTo('clip')`); await wait(2500);
    log.push('preview font: ' + await frame.executeJavaScript(`document.fonts.ready.then(() => JSON.stringify([document.querySelector('link[data-fmv-font]').href.split('/').slice(-2).join('/'), document.fonts.check('32px Cinzel')]))`));
    await run(`document.getElementById('btnExport').click()`); await wait(200);
    log.push('export dialog: ' + await run(`JSON.stringify([!document.getElementById('exportDialog').hidden, document.getElementById('exportDesktopTitle').textContent, document.getElementById('exportDesktopText').textContent])`));
    log.push('wording: ' + await run(`JSON.stringify([studio.platform, document.getElementById('btnUndo').title])`));

    // ── Web ──
    await run(`document.getElementById('exportWeb').click()`);
    const web = path.join(outDir, title + ' (web)');
    await until(() => fs.existsSync(path.join(web, 'game.js')), 15000); await wait(1500);
    log.push('web export: ' + JSON.stringify(tree(web)) + ' fonts: ' + JSON.stringify(fs.existsSync(path.join(web, 'fonts')) ? fs.readdirSync(path.join(web, 'fonts')) : null));
    log.push('toast: ' + await run(`document.getElementById('toast').textContent`));

    // ── Desktop, twice ──
    for (const round of [1, 2]) {
      const started = Date.now();
      await run(`document.getElementById('btnExport').click(); document.getElementById('exportDesktop').click()`);
      const desk = path.join(outDir, `${title} (Windows)`);
      if (round === 2) await wait(1500);   // let the first build's folder be removed and remade
      const done = await until(() => fs.existsSync(path.join(desk, '.kinoautomat-build')), 120000);
      await wait(500);
      log.push(`desktop export ${round}: ${done ? 'done' : 'TIMED OUT'} in ${((Date.now() - started) / 1000).toFixed(1)}s`);
      if (done) {
        log.push('  top level: ' + JSON.stringify(tree(desk)));
        log.push('  resources: ' + JSON.stringify(fs.readdirSync(path.join(desk, 'resources'))));
        log.push('  app: ' + JSON.stringify(fs.readdirSync(path.join(desk, 'resources', 'app'))) + ' settings: ' + fs.readFileSync(path.join(desk, 'resources', 'app', 'settings.json'), 'utf8').replace(/\s+/g, ' '));
      }
      log.push('  toast: ' + await run(`document.getElementById('toast').textContent`));
    }
  } catch (e) {
    log.push('FAILED: ' + (e.stack || e));
  }
  fs.writeFileSync(path.join(outDir, 'log.txt'), log.join('\n'));
  app.exit(0);
});
