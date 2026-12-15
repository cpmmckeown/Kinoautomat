// Smoke test for variables shown in text ("There are {days left} days left"). Makes its own project, then checks
// that the player fills values in (in speech, messages, choices and panel words, which change as the value does),
// that the editor's {x} button puts a variable in at the cursor, that renaming a variable keeps text in step, and
// what Check says. Run with:  npx electron scripts/smoke-vars.js <outDir>
const path = require('path');
const fs = require('fs');
const outDir = path.resolve(process.argv[2] || 'smoke-vars-out');
const projectDir = path.join(outDir, 'project');
fs.mkdirSync(projectDir, { recursive: true });
const { app, BrowserWindow } = require('electron');
app.disableHardwareAcceleration();
app.setPath('userData', path.join(outDir, 'userdata'));
require('../main.js');
const wait = ms => new Promise(r => setTimeout(r, ms));
const log = [];
const check = (what, ok, detail) => log.push(`${ok ? 'PASS' : 'FAIL'}  ${what}${ok ? '' : '  ' + JSON.stringify(detail)}`);

app.whenReady().then(async () => {
  await wait(1500);
  const wc = BrowserWindow.getAllWindows()[0].webContents;
  wc.on('console-message', e => { if (e.level === 'error' || e.level === 3) log.push(`FAIL  console: ${e.message}`); });
  const run = code => wc.executeJavaScript(code);
  const inFrame = code => wc.mainFrame.frames[0].executeJavaScript(code);
  const shot = async name => fs.writeFileSync(path.join(outDir, name + '.png'), (await wc.capturePage()).toPNG());
  const until = async (test, ms) => { for (let t = 0; t < ms; t += 50) { if (await test()) return true; await wait(50); } return false; };
  const said = () => inFrame(`document.querySelector('.fmv-talk.on') ? document.querySelector('.fmv-talk-text').textContent : null`);
  const words = () => inFrame(`(document.querySelector('.fmv-panel-text') || {}).textContent`);
  const findings = () => run(`Studio.checker.check(Studio.store.game).map(f => f.text)`);

  try {
    await run(`(() => {
      const st = Studio.store, g = st.emptyGame('Variables');
      g.theme.transition = { type: 'cut', seconds: 0 };
      g.theme.talkSpeed = 0;
      g.variables = [{ id: 'd', name: 'days left', type: 'number', value: 3 }, { id: 'n', name: 'name', type: 'text', value: 'Ana' },
                     { id: 'f', name: 'found it', type: 'flag', value: false }, { id: 'h', name: 'half', type: 'number', value: 0.3333333 }];
      st.load({ game: g, dir: ${JSON.stringify(projectDir)}, baseUrl: ${JSON.stringify('file://' + projectDir + '/')} });
      const s = st.addScene(100, 100, 'Countdown', 'panels'); s.id = 'p'; g.startScene = 'p';
      const w = st.addPanel(s, 'text'); w.text = 'Day {Days Left } · {half}';
      s.moments[0].places[w.id] = { on: true, x: 100, y: 100, w: 800, h: 200 };
      const anna = st.addCharacter('Anna');
      s.moments[0].actions = [
        Object.assign(st.emptyAction('message'), { text: 'Found it? {found it}. {nobody}' }),
        Object.assign(st.emptyAction('talk'), { lines: [st.emptyLine(anna.id, 'There are {days left} days left, {name}!')] }),
        Object.assign(st.emptyAction('set'), { variable: 'd', op: 'subtract', value: 1 }),
      ];
      const end = st.addScene(600, 100, 'After', 'video'); end.id = 'end'; end.media.type = 'none';
      st.addChoice(s, 'end', 'Wait ({days left} left)');
      st.commit('structure');
      document.getElementById('welcome').hidden = true;
      st.select('p');
    })()`);
    await wait(500);

    // ── Playing ──
    await inFrame(`player.start('p')`); await wait(400);
    check('speech shows the value', await until(async () => (await said()) === 'There are 3 days left, Ana!', 1500), await said());
    check('so do messages; yes/no shows as “no”, and a name that isn’t a variable is left alone',
      (await inFrame(`document.querySelector('.fmv-say').textContent`)) === 'Found it? no. {nobody}', await inFrame(`document.querySelector('.fmv-say').textContent`));
    check('and panel words, whatever the capitals and spaces, with numbers rounded', (await words()) === 'Day 3 · 0.33', await words());
    check('what screen readers hear is filled in too', (await inFrame(`document.querySelector('.fmv-talk-said').textContent`)) === 'Anna: There are 3 days left, Ana!');
    await shot('1 playing');
    await inFrame(`document.querySelector('.fmv-talk').click()`); await wait(150);
    await inFrame(`document.querySelector('.fmv-talk').click()`); await wait(300);
    check('words on screen change as soon as the variable does', await until(async () => (await words()) === 'Day 2 · 0.33', 1000), await words());
    check('choices show the value when they appear', await until(() => inFrame(`[...document.querySelectorAll('.fmv-choice')].map(b => b.textContent).join() === 'Wait (2 left)'`), 1500),
      await inFrame(`[...document.querySelectorAll('.fmv-choice')].map(b => b.textContent)`));
    check('the game itself still says “{days left}”', await run(`Studio.store.scene('p').choices[0].label`) === 'Wait ({days left} left)');

    // ── The {x} button ──
    const box = `document.querySelector('#inspector [data-line] textarea')`;
    check('text players read has a {x} button', await run(`!!document.querySelector('#inspector [data-line] .with-vars .var-button')`));
    check('names and placeholders don’t', await run(`!document.querySelector('#inspector .title-input').closest('.with-vars')`));
    await run(`(() => { const b = ${box}; b.focus(); b.setSelectionRange(10, 10); document.querySelector('#inspector [data-line] .var-button').click(); })()`); await wait(200);
    check('it lists the variables, and the scene’s name', same(await run(`[...document.querySelectorAll('.var-menu > button:not(.builtin)')].map(b => b.textContent)`), ['days left', 'name', 'found it', 'half']) && await run(`!!document.querySelector('.var-menu > button.builtin')`));
    await shot('2 menu');
    await run(`[...document.querySelectorAll('.var-menu > button')].find(b => b.textContent === 'found it').click()`); await wait(250);
    const line = () => run(`Studio.store.scene('p').moments[0].actions[1].lines[0].text`);
    check('choosing one puts it in where the cursor was', (await line()) === 'There are {found it}{days left} days left, {name}!', await line());
    check('and the menu closes', await run(`!document.querySelector('.var-menu')`));
    await run(`Studio.store.undo()`); await wait(200);
    check('one undo takes it out again', (await line()) === 'There are {days left} days left, {name}!', await line());
    await run(`document.querySelector('#inspector [data-line] .var-button').click()`); await wait(150);
    await run(`document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))`); await wait(100);
    check('Esc closes the menu without changing anything', await run(`!document.querySelector('.var-menu')`) && (await line()) === 'There are {days left} days left, {name}!');

    // ── Renaming, and Check ──
    let f = await findings();
    check('Check points out a name that isn’t a variable', f.some(t => t.includes('“{nobody}” isn’t the name of a variable')), f);
    check('variables that are only shown don’t count as unused', !f.some(t => /“(days left|name|half)” isn’t used/.test(t)), f);
    await run(`Studio.store.select(null)`); await wait(300);
    await run(`(() => { const i = [...document.querySelectorAll('#inspector input')].find(x => x.value === 'days left'); i.focus(); i.value = 'days to go'; i.dispatchEvent(new Event('input')); i.dispatchEvent(new Event('change')); })()`);
    await wait(200);
    const texts = await run(`(() => { const s = Studio.store.scene('p'); return [s.moments[0].actions[1].lines[0].text, s.choices[0].label, s.panels.find(p => p.kind === 'text').text]; })()`);
    check('renaming a variable changes the text that shows it', same(texts, ['There are {days to go} days left, {name}!', 'Wait ({days to go} left)', 'Day {days to go} · {half}']), texts);
    await run(`Studio.store.undo()`); await wait(200);
    check('and one undo puts it all back', await run(`Studio.store.game.variables[0].name === 'days left' && Studio.store.scene('p').choices[0].label === 'Wait ({days left} left)'`));
    await run(`Studio.store.deleteVariable('n'); Studio.store.commit('structure')`); await wait(200);
    f = await findings();
    check('deleting one leaves the text, and Check says so', f.some(t => t.includes('“{name}” isn’t')) && (await line()).includes('{name}'), f);

    // ── Exported games ──
    await inFrame(`player.start('p')`);
    check('a deleted variable shows as written', await until(async () => (await said()) === 'There are 3 days left, {name}!', 1500), await said());
  } catch (e) { log.push('FAIL  ' + (e.stack || e)); }
  fs.writeFileSync(path.join(outDir, 'log.txt'), log.join('\n') + '\n');
  app.exit(log.some(l => l.startsWith('FAIL')) ? 1 : 0);
});
function same(a, b) { return JSON.stringify(a) === JSON.stringify(b); }
