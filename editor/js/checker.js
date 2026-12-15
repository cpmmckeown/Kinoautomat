/**
 * Kinoautomat — Project checker
 *
 * Looks over the whole game for things that will go wrong, or might, and lists them
 * in the Check panel. Each finding is
 *   { level: 'error' | 'warning' | 'info', text, scene?: id, project?: true }
 *   error    will break when played (a choice that leads nowhere, a missing file)
 *   warning  probably a mistake (a scene nobody can reach, a choice that may never show)
 *   info     worth knowing (where the endings are, a variable that's never used)
 *
 * The checks are plain functions of the game data, except missing files, which needs
 * to ask the computer (see missingFiles).
 */

window.Studio = window.Studio || {};

window.Studio.checker = (() => {

  const store = () => window.Studio.store;
  const sceneOf = (game, id) => game.scenes.find(s => s.id === id);

  // ── Where each scene can lead ─────────────────────────────────
  /** The scenes this one can send the player to, and the items it can hand them. */
  function exits(s) {
    const out = new Set();
    const gives = new Set();
    const add = id => { if (id) out.add(id); };
    store().sceneActionLists(s).forEach(list => list.forEach(a => {
      if (a.type === 'goto') add(a.target);
      if (a.type === 'give' && a.item) gives.add(a.item);
    }));
    if (['video', 'gallery', 'panels'].includes(s.type)) s.choices.forEach(c => add(c.target));
    if (s.type === 'panels' && s.timer.enabled) add(s.timer.target);
    if (s.type === 'video') {
      if (s.timer.enabled) add(s.timer.target);
      if (s.media.type === 'video' && !s.media.loop && s.whenEnds.action === 'goto') add(s.whenEnds.target);
    }
    if (s.type === 'logic') { s.branches.forEach(b => add(b.target)); add(s.otherwise); }
    if (s.type === 'deduction') add(s.end.target);
    if ((s.type === 'closeup' || s.type === 'puzzle') && s.whenClosed.action === 'goto') add(s.whenClosed.target);
    return { out, gives };
  }

  /**
   * Every scene the player can get to from the start. Close-ups can also be opened from the
   * inventory, so an item's close-up counts once something reachable hands over that item.
   */
  function reachable(game) {
    const seen = new Set();
    const given = new Set();
    let queue = sceneOf(game, game.startScene) ? [game.startScene] : [];
    while (queue.length) {
      while (queue.length) {
        const id = queue.shift();
        const s = sceneOf(game, id);
        if (!s || seen.has(id)) continue;
        seen.add(id);
        const { out, gives } = exits(s);
        out.forEach(t => { if (!seen.has(t)) queue.push(t); });
        gives.forEach(i => given.add(i));
      }
      game.items.forEach(item => {
        if (given.has(item.id) && item.closeup && !seen.has(item.closeup)) queue.push(item.closeup);
      });
    }
    return seen;
  }

  // ── The checks ───────────────────────────────────────────────
  function check(game) {
    const st = store();
    const found = [];
    const say = (level, text, where) => found.push(Object.assign({ level, text }, where));
    const atScene = s => ({ scene: s.id });
    const project = { project: true };

    if (!game.scenes.length) { say('error', 'There are no scenes yet.', project); return found; }
    if (!sceneOf(game, game.startScene)) say('error', 'No scene is set as the start.', project);

    // Everything each scene already flags with its "!" badge
    game.scenes.forEach(s => st.problems(s).forEach(p => say('error', p, atScene(s))));

    // Scenes nobody can reach, and where the game ends
    const reach = reachable(game);
    game.scenes.forEach(s => {
      if (!reach.has(s.id)) {
        say('warning', 'Players can never get to this scene: nothing leads here.', atScene(s));
        return;
      }
      const { out } = exits(s);
      if (!out.size && !['closeup', 'puzzle', 'logic'].includes(s.type)) {
        say('info', 'An ending: there’s no way on from here.', atScene(s));
      }
      // Choices that might all be hidden, with nothing else to move the player on
      if (['video', 'gallery', 'panels'].includes(s.type) && s.choices.length && s.choices.every(c => c.condition)) {
        const otherWay = (s.timer.enabled && s.timer.target) || (s.whenEnds.action === 'goto' && s.whenEnds.target)
          || s.tiles.some(t => t.actions.length) || s.panels.some(p => p.actions.length);
        if (!otherWay) say('warning', 'Every choice here is “only shown if…”. If none of them show, the player is stuck.', atScene(s));
      }
    });

    // Logic scenes that can send the player round in a circle without showing them anything
    game.scenes.filter(s => s.type === 'logic').forEach(s => {
      const stack = [...exits(s).out];
      const visited = new Set();
      while (stack.length) {
        const id = stack.pop();
        if (id === s.id) { say('warning', 'This logic scene can lead straight back to itself, which would loop forever.', atScene(s)); break; }
        const next = sceneOf(game, id);
        if (!next || next.type !== 'logic' || visited.has(id)) continue;
        visited.add(id);
        stack.push(...exits(next).out);
      }
    });

    // Two scenes with the same name are easy to mix up in the "go to" lists
    const names = {};
    game.scenes.forEach(s => {
      const key = s.name.trim().toLowerCase();
      if (names[key]) say('warning', `Another scene is also called “${s.name}”, which is easy to mix up.`, atScene(s));
      names[key] = true;
    });

    // Variables: are they ever changed, and ever checked?
    const checked = new Set(), changed = new Set();
    const note = c => { if (c && c.variable) checked.add(c.variable); };
    game.scenes.forEach(s => {
      s.choices.forEach(c => note(c.condition));
      s.hotspots.forEach(h => note(h.condition));
      s.tiles.forEach(t => note(t.condition));
      s.panels.forEach(p => note(p.condition));
      s.moments.forEach(m => { if (m.when.type === 'test') note(m.when.test); });
      s.questions.forEach(q => { if (q.variable) changed.add(q.variable); q.answers.forEach(a => note(a.condition)); });
      st.conversations(s).forEach(lines => lines.forEach(l => note(l.condition)));
      if (s.end.scoreVar) changed.add(s.end.scoreVar);
      s.branches.forEach(b => b.conditions.forEach(note));
      st.sceneActionLists(s).forEach(list => list.forEach(a => {
        note(a.condition);
        if (a.type === 'if') note(a.test);
        if (a.type === 'set' && a.variable) changed.add(a.variable);
      }));
    });
    // The frame
    game.frame.pieces.forEach(p => {
      if (p.kind !== 'text' && !p.file) say('warning', `“${p.name}” in the frame has no picture chosen yet.`, project);
    });

    // Variables shown in text: they count as used, and a name that isn't a variable shows as it's written
    const shown = new Set();
    const known = new Map(game.variables.map(v => [st.varKey(v.name), v.id]));
    const unknown = new Set();
    st.eachText(game, (text, s) => st.varsIn(text).forEach(name => {
      const id = known.get(st.varKey(name));
      if (id) { shown.add(id); return; }
      if (st.varKey(name) === 'scene') return;   // the scene's name, shown by the frame
      const key = (s ? s.id : '') + '|' + st.varKey(name);
      if (unknown.has(key)) return;
      unknown.add(key);
      say('warning', `“{${name}}” isn’t the name of a variable, so players will see it just as it’s written.`, s ? atScene(s) : project);
    }));
    game.variables.forEach(v => {
      const name = `The variable “${v.name}”`;
      if (shown.has(v.id) && !changed.has(v.id)) { if (!checked.has(v.id)) say('info', `${name} is shown, but nothing ever changes it.`, project); return; }
      if (shown.has(v.id)) return;
      if (!checked.has(v.id) && !changed.has(v.id)) say('info', `${name} isn’t used anywhere.`, project);
      else if (!checked.has(v.id)) say('info', `${name} changes, but nothing ever checks it.`, project);
      else if (!changed.has(v.id)) say('warning', `${name} is checked, but nothing ever changes it, so it always has its starting value.`, project);
    });

    // Items the player can never get
    const given = new Set();
    game.scenes.forEach(s => exits(s).gives.forEach(i => given.add(i)));
    game.items.forEach(item => {
      if (!given.has(item.id)) say('warning', `The item “${item.name}” is never given to the player, so they can’t ever have it.`, project);
    });

    // Characters with nothing to say
    const speaking = new Set([].concat(...game.scenes.map(s => [].concat(...st.conversations(s)))).map(l => l.character));
    game.characters.forEach(c => { if (!speaking.has(c.id)) say('info', `The character “${c.name}” never says anything.`, project); });

    return found;
  }

  // ── Missing files ────────────────────────────────────────────
  /** Every file the game uses, with where it's used. */
  function references(game) {
    const refs = [];
    const use = (file, where) => { if (file) refs.push(Object.assign({ file }, where)); };
    const st = store();
    game.scenes.forEach(s => {
      const at = { scene: s.id };
      if (s.media.type !== 'none' && s.type !== 'closeup' && s.type !== 'logic') use(s.media.file, at);
      if (s.music.action === 'play') use(s.music.file, at);
      s.hotspots.forEach(h => {
        use(h.image, at);
        use(h.layer, at);   // puzzle slots
        use(h.outline, at);
        if (h.hoverMode === 'own') use(h.hoverSound, at);
        if (h.clickMode === 'own') use(h.clickSound, at);
      });
      if (s.type === 'closeup') s.pages.forEach(p => use(p.image, at));
      s.panels.forEach(p => { if (p.kind !== 'text') use(p.file, at); });
      if (s.type === 'gallery') s.tiles.forEach(t => { use(t.video, at); use(t.poster, at); });
      st.sceneActionLists(s).forEach(list => list.forEach(a => { if (a.type === 'sound') use(a.file, at); }));
      st.conversations(s).forEach(lines => lines.forEach(l => { use(l.image, at); use(l.sound, at); }));
    });
    const project = { project: true };
    game.items.forEach(i => use(i.image, project));
    game.characters.forEach(c => use(c.image, project));
    use(game.inventory.icon, project);
    use(game.inventory.iconOpen, project);
    ['hotspotSound', 'hotspotClickSound', 'choiceSound', 'choiceClickSound'].forEach(k => use(game.theme[k], project));
    if (game.theme.font === 'file') use(game.theme.fontFile, project);       // the Maker's own fonts
    if (game.theme.titleFont === 'file') use(game.theme.titleFontFile, project);
    use(game.desktop.icon, project);
    return refs;
  }

  /** Ask the computer which of the game's files are missing from the project folder. */
  async function missingFiles(game, dir) {
    if (!window.studio) return [];
    const refs = references(game);
    const missing = new Set(await window.studio.missingFiles(dir, [...new Set(refs.map(r => r.file))]));
    const reported = new Set();
    return refs.filter(r => missing.has(r.file)).filter(r => {
      const key = r.file + '|' + (r.scene || 'project');
      if (reported.has(key)) return false;
      reported.add(key);
      return true;
    }).map(r => Object.assign({
      level: 'error',
      text: `The file “${r.file.split('/').pop()}” is missing from the project’s media folder.`,
    }, r.scene ? { scene: r.scene } : { project: true }));
  }

  return { check, reachable, missingFiles };
})();
