/**
 * Kinoautomat — App
 *
 * Bootstraps the editor: wires the modules together and owns the
 * welcome screen, the top bar, keyboard shortcuts and export.
 */

window.Studio = window.Studio || {};

window.Studio.app = (() => {

  const $ = id => document.getElementById(id);
  const store = () => window.Studio.store;

  // The computer Kinoautomat is running on, for wording and what "export as an app" makes
  const OS = {
    win32:  { name: 'Windows', files: 'Explorer', mod: 'Ctrl+' },
    darwin: { name: 'Mac',     files: 'Finder',   mod: '⌘' },
    linux:  { name: 'Linux',   files: 'Files',    mod: 'Ctrl+' },
  }[(window.studio && window.studio.platform) || 'win32'] || { name: 'this computer', files: 'Files', mod: 'Ctrl+' };
  let toastTimer = null;

  function init() {
    window.Studio.graph.init();
    initChecker();
    window.Studio.stage.init();
    window.Studio.inspector.init();
    window.Studio.preview.init();
    window.Studio.look.init();

    // Top bar
    $('btnAddScene').addEventListener('click', e => {
      const r = e.currentTarget.getBoundingClientRect();
      const add = type => () => { store().setView('map'); window.Studio.graph.newSceneInView(type); };
      window.Studio.graph.showMenu([
        ['Video scene', add('video')],
        ['Point-and-click scene', add('hotspots')],
        ['Close-up', add('closeup')],
        ['Puzzle (items go in slots)', add('puzzle')],
        ['Questions (deduction)', add('deduction')],
        ['Logic (an invisible branch)', add('logic')],
        ['Video wall', add('gallery')],
        ['Panels (split screens, moving boxes)', add('panels')],
      ], r.left, r.bottom + 4);
      e.stopPropagation();
    });
    $('btnUndo').addEventListener('click', () => store().undo());
    $('btnRedo').addEventListener('click', () => store().redo());
    $('btnProjects').addEventListener('click', showWelcome);
    $('btnProject').addEventListener('click', () => { store().setView('map'); store().select(null); });
    $('btnPlay').addEventListener('click', () => window.Studio.preview.playFull());
    $('btnExport').addEventListener('click', showExport);
    $('exportClose').addEventListener('click', () => { $('exportDialog').hidden = true; });
    $('exportWeb').addEventListener('click', () => { $('exportDialog').hidden = true; exportGame('web'); });
    $('exportDesktop').addEventListener('click', () => { $('exportDialog').hidden = true; exportGame('desktop'); });
    $('exportDesktopTitle').textContent = `As a ${OS.name} app`;
    $('exportDesktopText').textContent = `A program that runs on its own, no browser needed. It’s bigger (a folder of around 350 MB plus your videos, roughly a third of that once zipped) and runs on ${OS.name} computers.`
      + (OS.name === 'Mac' ? '' : ' To make a Mac version, export from Kinoautomat on a Mac.');
    $('btnUndo').title = `Undo (${OS.mod}Z)`;
    if (window.studio && window.studio.version) $('appVersion').textContent = 'Version ' + window.studio.version;
    $('btnRedo').title = `Redo (${OS.mod === '⌘' ? '⇧⌘Z' : 'Ctrl+Y'})`;
    $('btnZoomIn').addEventListener('click', () => window.Studio.graph.zoom(1.2));
    $('btnZoomOut').addEventListener('click', () => window.Studio.graph.zoom(1 / 1.2));
    $('btnFit').addEventListener('click', () => window.Studio.graph.fit());

    // Welcome screen
    $('btnNew').addEventListener('click', newProject);
    $('btnOpen').addEventListener('click', () => openProject());
    $('newName').addEventListener('keydown', e => { if (e.key === 'Enter') newProject(); });

    store().on(kind => {
      if (kind === 'status') showStatus();
      else showTopBar();
    });

    document.addEventListener('keydown', onKey);
    window.addEventListener('beforeunload', () => { store().saveNow(); });
    initResizer();

    if (window.studio) {
      window.studio.onMenu(action => {
        if (action === 'new' || action === 'welcome') showWelcome();
        if (action === 'open')   openProject();
        if (action === 'save')   store().saveNow();
        if (action === 'export') exportGame('web');
        if (action === 'exportDesktop') exportGame('desktop');
        if (action === 'reveal' && store().dir) window.studio.openPath(store().dir);
      });
    }
    showWelcome();
  }

  // ── Welcome screen ───────────────────────────────────────────
  /** The start window. Shown when Kinoautomat opens, and again from Projects in the top bar or the File menu. */
  async function showWelcome() {
    if (store().game) store().saveNow();   // so reopening this project from the list can't bring back an older copy
    $('welcome').hidden = false;
    $('welcomeClose').hidden = !store().game;
    $('welcomeClose').onclick = () => { $('welcome').hidden = true; };
    const list = $('recents');
    list.innerHTML = '';
    const recents = window.studio ? await window.studio.getRecents() : [];
    $('recentsBlock').hidden = !recents.length;
    recents.forEach(r => {
      const b = document.createElement('button');
      b.className = 'recent';
      const title = document.createElement('strong');
      title.textContent = r.title;
      const where = document.createElement('span');
      where.textContent = r.dir;
      b.append(title, where);
      b.addEventListener('click', () => openProject(r.dir));
      list.appendChild(b);
    });
    $('newName').focus();
  }

  async function newProject() {
    const name = $('newName').value.trim();
    if (!name) { $('newName').focus(); toast('Give your game a name first.'); return; }
    try {
      const project = await window.studio.newProject(name, store().emptyGame(name));
      if (project) enter(project);
    } catch (e) {
      toast(cleanError(e));
    }
  }

  async function openProject(dir) {
    try {
      const project = await window.studio.openProject(dir);
      if (project) enter(project);
    } catch (e) {
      toast(cleanError(e));
    }
  }

  async function enter(project) {
    await store().saveNow();   // finish saving whatever was open before
    window.Studio.look.close();   // it was showing the last project
    store().load(project);
    $('welcome').hidden = true;
    $('newName').value = '';
  }

  const cleanError = e => String(e.message || e).replace(/^Error invoking remote method '[^']+': (Error: )?/, '');

  // ── Top bar ──────────────────────────────────────────────────
  function showTopBar() {
    const st = store();
    $('projectTitle').textContent = st.game ? st.game.title : '';
    document.title = st.game ? `${st.game.title} — Kinoautomat` : 'Kinoautomat';
    $('btnUndo').disabled = !st.canUndo;
    $('btnRedo').disabled = !st.canRedo;
    $('btnProject').classList.toggle('on', !!st.game && !st.selected);
  }

  function showStatus() {
    const s = store().status;
    const e = $('saveStatus');
    e.textContent = s === 'saved' ? 'All changes saved' : s === 'saving' ? 'Saving…' : 'Couldn’t save!';
    e.className = 'save-status ' + s;
  }

  // ── Export ───────────────────────────────────────────────────
  async function showExport() {
    if (!store().game) return;
    $('exportWarning').hidden = true;
    $('exportDialog').hidden = false;
    // Not a gate: just make sure nobody exports a broken game without knowing
    const errors = (await runCheck(true)).filter(f => f.level === 'error').length;
    if (errors) {
      $('exportWarningText').textContent = `The project check found ${errors} thing${errors === 1 ? '' : 's'} that will go wrong when played. You can still export.`;
      $('exportWarning').hidden = false;
    }
  }

  // ── Project check ────────────────────────────────────────────
  let findings = [];
  let missing = [];          // missing-file findings, from the last time the files were looked at
  let checkTimer = null;
  const LEVELS = [
    ['error',   'Will go wrong'],
    ['warning', 'Worth a look'],
    ['info',    'Good to know'],
  ];

  function initChecker() {
    $('btnCheck').addEventListener('click', () => { $('checkPanel').hidden ? openCheck() : closeCheck(); });
    $('checkClose').addEventListener('click', closeCheck);
    $('checkAgain').addEventListener('click', () => runCheck(true));
    $('exportReview').addEventListener('click', () => { $('exportDialog').hidden = true; openCheck(); });
    store().on(kind => {
      if (kind === 'status' || kind === 'select') return;
      clearTimeout(checkTimer);
      // Files are only looked for again when something was added or removed; the rest is instant
      checkTimer = setTimeout(() => runCheck(kind === 'load' || kind === 'structure' || kind === 'reset'), kind === 'load' ? 0 : 400);
    });
  }

  async function runCheck(withFiles) {
    const st = store();
    if (!st.game) return [];
    if (withFiles) {
      try { missing = await window.Studio.checker.missingFiles(st.game, st.dir); } catch (e) { missing = []; }
    }
    findings = missing.concat(window.Studio.checker.check(st.game));
    const serious = findings.filter(f => f.level !== 'info').length;
    $('checkCount').textContent = serious;
    $('checkCount').hidden = !serious;
    $('checkCount').classList.toggle('bad', findings.some(f => f.level === 'error'));
    if (!$('checkPanel').hidden) showFindings();
    return findings;
  }

  function openCheck() {
    $('checkPanel').hidden = false;
    $('btnCheck').classList.add('on');
    runCheck(true);
    showFindings();
  }

  function closeCheck() {
    $('checkPanel').hidden = true;
    $('btnCheck').classList.remove('on');
  }

  function showFindings() {
    const st = store();
    const list = $('checkList');
    list.innerHTML = '';
    if (!findings.some(f => f.level !== 'info')) {
      const ok = document.createElement('p');
      ok.className = 'check-ok';
      ok.textContent = 'Nothing wrong found. Every scene can be reached and every link goes somewhere.';
      list.appendChild(ok);
    }
    LEVELS.forEach(([level, title]) => {
      const group = findings.filter(f => f.level === level);
      if (!group.length) return;
      const h = document.createElement('h4');
      h.className = 'check-level ' + level;
      h.textContent = `${title} (${group.length})`;
      list.appendChild(h);
      group.forEach(f => {
        const b = document.createElement('button');
        b.className = 'check-item ' + level;
        const where = document.createElement('strong');
        const scene = f.scene && st.scene(f.scene);
        where.textContent = scene ? scene.name : 'Project settings';
        const what = document.createElement('span');
        what.textContent = f.text;
        b.append(where, what);
        b.addEventListener('click', () => {
          st.setView('map');
          if (scene) { st.select(scene.id); window.Studio.graph.focus(scene.id); }
          else st.select(null);
        });
        list.appendChild(b);
      });
    });
  }

  async function exportGame(kind) {
    const st = store();
    if (!st.game) return;
    await st.saveNow();
    if (kind === 'desktop') toast(`Making the ${OS.name} app… this can take a little while.`);
    try {
      const result = kind === 'desktop'
        ? await window.studio.exportDesktop(st.dir, st.game)
        : await window.studio.exportGame(st.dir, st.game);
      if (!result) { $('toast').hidden = true; return; }
      const notes = (result.warnings || []).slice();
      if (result.missing.length) {
        notes.push(`${result.missing.length} file${result.missing.length === 1 ? ' was' : 's were'} missing: ${result.missing.join(', ')}`);
      }
      toast((kind === 'desktop' ? `${OS.name} app made.` : 'Game exported for the web.') + (notes.length ? ' ' + notes.join(' ') : ''), [
        ['Play it', () => window.studio.openPath(result.run)],
        [`Show in ${OS.files}`, () => window.studio.openPath(result.out)],
      ]);
    } catch (e) {
      toast(cleanError(e));
    }
  }

  // ── Keyboard ─────────────────────────────────────────────────
  function onKey(e) {
    const st = store();
    if (!$('askDialog').hidden) return;   // the "are you sure?" box handles its own keys
    if (!st.game) return;
    if (!$('welcome').hidden) { if (e.key === 'Escape') $('welcome').hidden = true; return; }
    const typing = /^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement.tagName);
    const mod = e.ctrlKey || e.metaKey;

    if (e.key === 'Escape' && !$('exportDialog').hidden) { $('exportDialog').hidden = true; return; }
    if (e.key === 'Escape' && window.Studio.preview.exitFull()) return;
    if (window.Studio.look.isOpen()) {   // the Look workspace covers the map: only Esc, undo and redo here
      if (!mod && window.Studio.look.onKey(e)) { e.preventDefault(); return; }   // nudging the frame
      if (e.key === 'Escape') { window.Studio.look.close(); return; }
      if (typing) return;
      if (mod && e.key.toLowerCase() === 'z') { e.preventDefault(); e.shiftKey ? st.redo() : st.undo(); }
      else if (mod && e.key.toLowerCase() === 'y') { e.preventDefault(); st.redo(); }
      return;
    }
    if (typing) return;   // let text boxes handle their own keys (including their own undo)
    if (window.Studio.stage.onKey(e)) { e.preventDefault(); return; }

    if (mod && e.key.toLowerCase() === 'z') { e.preventDefault(); e.shiftKey ? st.redo() : st.undo(); }
    else if (mod && e.key.toLowerCase() === 'y') { e.preventDefault(); st.redo(); }
    else if (mod && e.key.toLowerCase() === 'd' && st.selected) { e.preventDefault(); window.Studio.graph.duplicate(st.selected); }
    else if ((e.key === 'Delete' || e.key === 'Backspace') && st.selected) { e.preventDefault(); window.Studio.graph.removeScene(st.selected); }
  }

  // ── Side panel resize ────────────────────────────────────────
  function initResizer() {
    const side = $('side');
    let startX = 0, startW = 0;
    const move = e => {
      if (e.buttons === 0) { up(); return; }
      const w = Math.min(760, Math.max(360, startW + startX - e.clientX));
      side.style.width = w + 'px';
    };
    const up = () => {
      document.body.classList.remove('resizing');
      window.removeEventListener('mousemove', move);
      window.removeEventListener('mouseup', up);
    };
    $('resizer').addEventListener('mousedown', e => {
      startX = e.clientX;
      startW = side.getBoundingClientRect().width;
      document.body.classList.add('resizing');   // stops the preview iframe swallowing the drag
      window.addEventListener('mousemove', move);
      window.addEventListener('mouseup', up);
      e.preventDefault();
    });
  }

  // ── Toast ────────────────────────────────────────────────────
  function toast(text, actions) {
    const t = $('toast');
    t.innerHTML = '';
    const span = document.createElement('span');
    span.textContent = text;
    t.appendChild(span);
    (actions || []).forEach(([label, fn]) => {
      const b = document.createElement('button');
      b.textContent = label;
      b.addEventListener('click', fn);
      t.appendChild(b);
    });
    t.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { t.hidden = true; }, actions ? 12000 : 5000);
  }

  document.addEventListener('DOMContentLoaded', init);

  /**
   * Ask a yes/no question in Kinoautomat's own box. (The browser's confirm() is a native
   * dialog, which can leave text boxes unable to take typing afterwards.) Resolves true for yes.
   */
  function ask(text, more, yesLabel) {
    return new Promise(resolve => {
      const box = $('askDialog');
      const before = document.activeElement;
      $('askText').textContent = text;
      $('askMore').textContent = more || '';
      $('askYes').textContent = yesLabel || 'OK';
      box.hidden = false;
      $('askYes').focus();
      const done = answer => {
        box.hidden = true;
        $('askYes').onclick = $('askNo').onclick = null;
        document.removeEventListener('keydown', keys, true);
        if (before && before.focus && document.contains(before)) before.focus();
        resolve(answer);
      };
      const keys = e => {
        if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); done(false); }
        if (e.key === 'Enter')  { e.preventDefault(); e.stopPropagation(); done(document.activeElement !== $('askNo')); }
      };
      $('askYes').onclick = () => done(true);
      $('askNo').onclick  = () => done(false);
      document.addEventListener('keydown', keys, true);
    });
  }

  return { toast, ask };
})();
