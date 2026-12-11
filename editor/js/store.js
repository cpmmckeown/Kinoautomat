/**
 * Kinoautomat — Store
 *
 * The single source of truth for the open project. Holds the game
 * object (exactly what gets written to game.json), the selection,
 * undo history and autosave. Nothing in here touches the DOM.
 *
 * Other modules change the game object directly, then call:
 *   touch(kind)   — while the user is mid-edit (typing, dragging a slider)
 *   commit(kind)  — when an edit is finished; adds an undo step
 *
 * and listen with on(kind => …). Kinds:
 *   'load'       a project was opened
 *   'select'     the selected scene or hotspot changed, or the map/stage view switched
 *   'edit'       a value changed (forms keep their focus)
 *   'structure'  something was added/removed, so forms must rebuild
 *   'reset'      undo/redo replaced the whole game
 *   'status'     save status changed
 */

window.Studio = window.Studio || {};

window.Studio.store = (() => {

  const SAVE_DELAY = 600;

  let game = null;
  let dir = null;
  let baseUrl = '';
  let selected = null;
  let selectedHotspot = null;
  let view = 'map';       // 'map' | 'stage' (arranging the selected point-and-click scene)
  let history = [];
  let hIndex = -1;
  let saveTimer = null;
  let status = 'saved';   // 'saved' | 'saving' | 'error'
  const listeners = [];

  const uid = prefix => prefix + '_' + Math.random().toString(36).slice(2, 10);

  // ── Schema ───────────────────────────────────────────────────
  // The canonical shape of each object. When adding a field, add it
  // here; normalise() fills it in for older project files.
  /** Everything about how the game looks (not its sounds or scene changes): what the Look workspace sets. */
  function defaultLook() {
    return {
      font:           'system',
      fontFile:       '',      // when font is 'file': a .ttf/.otf/.woff/.woff2 in the project's media
      titleFont:      '',      // the pause/start menu title: '' = the same as the text
      titleFontFile:  '',
      buttonText:     '#ffffff',
      buttonColor:    '#505050',
      buttonOpacity:  0.45,
      buttonRadius:   16,
      buttonFontSize: 32,
      buttonWidth:    500,
      buttonPadding:  20,
      buttonBlur:     12,
      buttonBorderColor: '#ffffff',
      buttonBorderOpacity: 0.15,
      buttonBorderWidth: 1,
      buttonShadow:   0.35,
      buttonBold:     false,
      buttonCaps:     false,
      buttonHover:    '',      // '' = the same colour, a little more solid
      choicesTop:     850,
      choicesGap:     18,
      timerColor:     '#ffffff',
      timerHeight:    8,
      timerWidth:     800,
      promptColor:    '#ffffff',
      promptSize:     46,
      sayText:        '#ffffff',
      sayColor:       '#000000',
      sayOpacity:     0.7,
      sayRadius:      12,
      saySize:        34,
      sayPlace:       'bottom',   // 'bottom' | 'middle' | 'top'
      sayOffset:      70,
      dimColor:       '#000000',  // behind close-ups, the inventory and menus
      dimOpacity:     0.8,
      titleColor:     '#ffffff',
      titleSize:      72,
      subsColor:      '#ffffff',
      subsGameFont:   false,      // subtitles in the game's font (otherwise a plain, very readable one)
      hotspotGlow:    '#ffee88',
      hotspotGlowSize: 6,
    };
  }

  // Fonts offered for the game. Built-in ones ship inside every exported game; computer fonts are already
  // on most Windows and Mac computers (each falls back to a look-alike where it isn't); 'file' is the Maker's own.
  const FONT_CHOICES = [
    ['Built in (always look the same)', [['system', 'Plain (the computer’s own)'], ['inter', 'Inter'], ['playfair', 'Playfair Display'], ['cinzel', 'Cinzel'],
      ['limelight', 'Limelight'], ['notable', 'Notable'], ['vt323', 'VT323'], ['press-start', 'Press Start 2P']]],
    ['Computer fonts (most Windows and Mac computers)', [['arial', 'Arial'], ['helvetica', 'Helvetica'], ['verdana', 'Verdana'], ['tahoma', 'Tahoma'],
      ['trebuchet', 'Trebuchet MS'], ['gill-sans', 'Gill Sans'], ['arial-black', 'Arial Black'], ['impact', 'Impact'], ['georgia', 'Georgia'],
      ['times', 'Times New Roman'], ['palatino', 'Palatino'], ['garamond', 'Garamond'], ['courier', 'Courier New'], ['lucida-console', 'Lucida Console'],
      ['comic-sans', 'Comic Sans MS'], ['brush-script', 'Brush Script']]],
    ['Your own', [['file', 'A font file (.ttf, .otf, .woff)…']]],
  ];

  // Starter looks: a whole look to begin from. Anything not listed is the plain default.
  const LOOKS = {
    kinoautomat: { name: 'Kinoautomat (glassy grey)' },
    documentary: { name: 'Clean documentary', font: 'inter', buttonColor: '#ffffff', buttonText: '#111111', buttonOpacity: 0.92, buttonRadius: 4,
      buttonBlur: 0, buttonBorderWidth: 0, buttonShadow: 0.2, buttonFontSize: 28, sayColor: '#ffffff', sayText: '#111111', sayOpacity: 0.92,
      sayRadius: 4, saySize: 30, dimColor: '#0b0b0b', dimOpacity: 0.88, hotspotGlow: '#ffffff' },
    noir: { name: 'Noir', font: 'playfair', buttonColor: '#000000', buttonText: '#f2efe6', buttonOpacity: 0.78, buttonRadius: 0, buttonBlur: 0,
      buttonBorderColor: '#f2efe6', buttonBorderOpacity: 0.7, buttonCaps: true, buttonFontSize: 28, sayColor: '#000000', sayText: '#f2efe6',
      sayOpacity: 0.85, sayRadius: 0, timerColor: '#f2efe6', dimOpacity: 0.9, titleColor: '#f2efe6', hotspotGlow: '#ffffff' },
    pixel: { name: 'Retro pixel', font: 'press-start', buttonFontSize: 22, buttonColor: '#1d1d6b', buttonText: '#ffffff', buttonOpacity: 1,
      buttonRadius: 0, buttonBlur: 0, buttonBorderColor: '#ffffff', buttonBorderOpacity: 1, buttonBorderWidth: 4, buttonShadow: 0,
      sayColor: '#1d1d6b', sayText: '#ffffff', sayOpacity: 1, sayRadius: 0, saySize: 24, timerColor: '#00ff88', timerHeight: 12,
      titleSize: 48, promptSize: 30, hotspotGlow: '#00ff88' },
    parchment: { name: 'Parchment', font: 'cinzel', buttonColor: '#e8d5a9', buttonText: '#3b2a14', buttonOpacity: 0.95, buttonRadius: 6,
      buttonBlur: 0, buttonBorderColor: '#7a5a2b', buttonBorderOpacity: 0.9, buttonBorderWidth: 2, buttonBold: true, sayColor: '#e8d5a9',
      sayText: '#3b2a14', sayOpacity: 0.95, sayRadius: 6, timerColor: '#e8d5a9', dimColor: '#1a1208', titleColor: '#e8d5a9', hotspotGlow: '#ffcc66' },
    neon: { name: 'Neon', font: 'vt323', buttonFontSize: 40, buttonColor: '#0a0014', buttonText: '#ff4fd8', buttonOpacity: 0.75, buttonRadius: 30,
      buttonBorderColor: '#ff4fd8', buttonBorderOpacity: 1, buttonBorderWidth: 2, buttonShadow: 0.6, sayColor: '#0a0014', sayText: '#00e5ff',
      saySize: 40, timerColor: '#ff4fd8', titleColor: '#ff4fd8', promptColor: '#00e5ff', hotspotGlow: '#00e5ff' },
  };

  /** Put a starter look on the game, keeping its sounds and scene changes. */
  function applyLook(t, key) {
    const look = Object.assign({}, LOOKS[key] || {});
    delete look.name;
    Object.assign(t, defaultLook(), look);
  }

  function defaultTheme() {
    return Object.assign(defaultLook(), {
      hotspotSound:   '',     // played when the mouse moves onto a hotspot
      hotspotClickSound: '',  // …and when one is clicked. Each hotspot can override both.
      choiceSound:    '',     // the same two for choice buttons
      choiceClickSound: '',
      transition:     { type: 'fade', seconds: 0.6 },   // how scenes change: 'cut' | 'fade' (through black) | 'cross'
    });
  }

  function defaultSubtitles() {
    // on: shown unless the player turns them off (from the pause menu, in exported games)
    return { on: true, position: 'bottom', offset: 60, size: 40, style: 'box' };   // style: 'box' | 'outline'
  }

  /**
   * Read an .srt or .vtt file into [{ start, end, text }] (seconds). Formatting tags like <i>
   * are dropped; line breaks within a subtitle are kept.
   */
  function parseSubtitles(text) {
    const time = t => {
      const m = /(?:(\d+):)?(\d{1,2}):(\d{2})[,.](\d{1,3})/.exec(t);
      return m ? (+(m[1] || 0)) * 3600 + (+m[2]) * 60 + (+m[3]) + (+m[4].padEnd(3, '0')) / 1000 : NaN;
    };
    const cues = [];
    String(text).replace(/\r/g, '').split(/\n\s*\n/).forEach(block => {
      const lines = block.split('\n').filter(l => l.trim() !== '');
      const at = lines.findIndex(l => l.includes('-->'));
      if (at < 0) return;
      const [a, b] = lines[at].split('-->');
      const start = time(a), end = time(b);
      const words = lines.slice(at + 1).join('\n').replace(/<[^>]+>/g, '').replace(/\{\\[^}]*\}/g, '').trim();
      if (!isNaN(start) && !isNaN(end) && words) cues.push({ start, end, text: words });
    });
    return cues.sort((x, y) => x.start - y.start);
  }

  function defaultAudio() {
    return { duck: true, duckAmount: 0.7 };   // turn the music down while a clip is talking, and by how much (0–1)
  }

  function defaultInventory() {
    return { icon: '', iconOpen: '', corner: 'bottom-left', size: 150 };
  }

  // Scene types:
  //   'video'      a video or image with choices
  //   'hotspots'   point-and-click
  //   'closeup'    a picture looked at closely, opened over whatever scene the player is in
  //   'deduction'  a run of questions; the answers can be remembered and scored
  //   'logic'      never seen by the player: checks conditions and sends them on
  //   'gallery'    a video wall: clips as tiles or a grid, each playing when hovered
  //   'puzzle'     a board with slots for items, opened over whatever scene the player is in
  // Every scene carries every field so switching code paths never hits a missing one;
  // each type simply ignores the fields it doesn't use.
  function emptyScene(name, x, y, type) {
    const hotspots = type === 'hotspots';
    return {
      id:   uid('scene'),
      name: name || 'New scene',
      type: ['hotspots', 'closeup', 'deduction', 'logic', 'gallery', 'puzzle'].includes(type) ? type : 'video',
      transition:  { type: 'default', seconds: 0.6 },   // 'default' = use the project's
      x: x || 0,
      y: y || 0,
      media:       { type: hotspots || type === 'deduction' || type === 'puzzle' ? 'image' : 'video', file: '', loop: type === 'deduction', muted: false, fit: hotspots ? 'cover' : 'contain' },   // type: 'video' | 'image' | 'none'
      whenEnds:    { action: 'stay', target: '' },                          // action: 'stay' | 'goto'
      showChoices: { at: 'end', seconds: 2 },                               // at: 'start' | 'time' | 'end'
      choiceMode:  'now',   // 'now' = go as soon as a choice is clicked | 'end' = wait for the video to finish
      choices:     [],   // [{ id, label, target, condition }]
      timer:       { enabled: false, seconds: 10, target: '' },
      music:       { action: 'continue', file: '', loop: true, volume: 1 }, // action: 'continue' | 'play' | 'stop'
      actions:     [],   // run when the scene starts — see "Actions" below
      hotspots:    [],   // [{ id, name, image, x, y, w, h, condition, actions }]
                         // In a puzzle these are its slots: the areas items can be put in. Each slot also has
                         //   item   the item that goes there
                         //   layer  optional: a picture the same size as the board, showing the item in place.
                         //          Shown instead of the item's own picture; later layers cover earlier ones,
                         //          which is how things that overlap (sticks across a pentagram) are drawn.
      // Video wall only:
      tiles:       [],   // [{ id, label, video, poster, from (seconds), cols, rows (grid spans), condition, actions }]
      wall: {
        layout: 'tiles',   // 'tiles' (a centred menu, so many per row) | 'grid' (columns × rows filling the screen)
        columns: 4, rows: 2, size: 90, aspect: '16 / 9',
        gap: 24, padding: 60, radius: 8, fill: 'crop',   // fill: 'crop' (fill the tile) | 'fit' (show the whole frame)
        dim: 0.45, grey: true, zoom: 1.06,               // how tiles look until they're hovered
        sound: false, labels: true,
      },
      inventory:   true, // point-and-click, close-up and puzzle: show the inventory button here
      subtitles:   { file: '', cues: [] },   // video scenes: the .srt/.vtt it came from, and its lines [{ start, end, text }] in seconds
      uses:        [],   // point-and-click, close-up and puzzle: [{ id, item, actions }] — what using an item here does
      // Close-up only:
      pages:       [],   // [{ id, image }] — the pictures, in order
      pageClick:   'next',   // clicking the picture: 'next' (turn to the next, close after the last) | 'close' | 'none' | 'actions'
      clickActions: [],      // run when the picture is clicked and pageClick is 'actions'
      linger: { enabled: false, seconds: 5, once: true, actions: [] },   // after looking for a while, run these
      // Each picture can also hold clues: pages[i].clues = [{ id, name, x, y, w, h (% of the picture), once, actions }]
      magnifier:   { enabled: true, zoom: 3, size: 300 },
      // Close-up and puzzle:
      whenClosed:  { action: 'back', target: '' },   // 'back' to the scene underneath | 'goto'
      // Puzzle only (the board is media.file; the slots are in hotspots):
      puzzle: {
        ordered:   false,   // the slots must be filled in their listed order (for things that overlap, like sticks)
        wrongText: '',      // said when every slot is full but in the wrong order
        lock:      true,    // once solved, pieces can't be taken back off
      },
      solvedActions: [],   // run once, when every slot holds its item (in order, if that matters)
      // Deduction only:
      questions:   [],   // [{ id, text, variable, answers: [{ id, label, correct, condition }] }]
      end: {             // after the last question
        confirm: true, text: 'Are you sure?', confirmLabel: 'Yes, I’m sure', retryLabel: 'Think again',
        scoreVar: '',    // a number variable that gets the count of right answers
        target: '',
      },
      // Logic only:
      branches:    [],   // [{ id, match: 'all'|'any', conditions: [condition…], target }] — checked in order
      otherwise:   '',   // where to go if no branch matches
    };
  }

  // Actions (a scene's "when this starts" list, a hotspot's "when clicked" list):
  //   { id, type: 'set',     variable, op: 'set'|'add'|'subtract', value }
  //   { id, type: 'give',    item, already }     already = message if they've had it before
  //   { id, type: 'take',    item }
  //   { id, type: 'goto',    target }
  //   { id, type: 'message', text }
  //   { id, type: 'sound',   file }
  //   { id, type: 'next' }                       close-ups: show the next picture
  //   { id, type: 'close' }                      close-ups: close it
  //   { id, type: 'if', test, then: [actions], else: [actions] }
  // Any action, choice or hotspot may also have a condition:
  //   { variable, op: 'is'|'isnt'|'gt'|'lt'|'gte'|'lte', value }
  //   { item,     op: 'has'|'hasnt'|'found'|'notfound' }
  function emptyAction(type) {
    const a = { id: uid('action'), type, condition: null };
    if (type === 'set') {
      const v = game.variables[0];
      Object.assign(a, { variable: v ? v.id : '', op: 'set', value: v ? v.value : 0 });
    }
    if (type === 'give')    Object.assign(a, { item: game.items[0] ? game.items[0].id : '', already: '' });
    if (type === 'take')    a.item = game.items[0] ? game.items[0].id : '';
    if (type === 'goto')    a.target = '';
    if (type === 'message') a.text = '';
    if (type === 'sound')   a.file = '';
    if (type === 'if')      Object.assign(a, { test: firstCondition(), then: [], else: [] });
    return a;
  }

  /** A starting condition for a new "if": the first variable, or failing that the first item. */
  function firstCondition() {
    if (game.variables[0]) return { variable: game.variables[0].id, op: 'is', value: game.variables[0].value };
    if (game.items[0]) return { item: game.items[0].id, op: 'has' };
    return null;
  }

  /** Plain-English version of a condition, for labels on the map. */
  function describe(c) {
    if (!c) return 'always';
    if (c.item) {
      const item = game.items.find(i => i.id === c.item);
      const ops = { has: 'carrying', hasnt: 'not carrying', found: 'found', notfound: 'not found' };
      return `${ops[c.op] || 'carrying'} ${item ? item.name : '?'}`;
    }
    const v = game.variables.find(x => x.id === c.variable);
    const ops = { is: 'is', isnt: 'is not', gt: '>', lt: '<', gte: '≥', lte: '≤' };
    const value = typeof c.value === 'boolean' ? (c.value ? 'yes' : 'no') : c.value;
    return `${v ? v.name : '?'} ${ops[c.op] || 'is'} ${value}`;
  }

  function emptyHotspot(name) {
    return Object.assign({ id: uid('hotspot'), name: name || 'Hotspot', image: '', x: 760, y: 390, w: 400, h: 300, condition: null, actions: [] },
      hotspotSounds(), slotFields(), motionFields());
  }

  /**
   * A hotspot's `image` can also be a video (an .mp4 or .webm), so things on a background can move.
   *   loop     play it round and round (otherwise it plays once and stays on its last frame)
   *   scenery  just part of the background: drawn, but can't be clicked and doesn't glow
   *   outline  optional picture shown, glowing, when the mouse is over it: a transparent PNG with
   *            just the line round the character. For videos with no see-through background
   *            (.mp4), which would otherwise glow as a rectangle.
   */
  function motionFields() {
    return { loop: true, scenery: false, outline: '' };
  }

  const VIDEO_FILE = /\.(mp4|webm|m4v|mov|ogv)$/i;
  const isVideoFile = file => VIDEO_FILE.test(file || '');

  /** What a hotspot needs to work as a puzzle slot (other scene types ignore these). */
  function slotFields() {
    return { item: '', layer: '' };
  }

  /** A hotspot's sounds: each is 'default' (the project's), 'none', or 'own' (its own file). */
  function hotspotSounds() {
    return { hoverMode: 'default', hoverSound: '', clickMode: 'default', clickSound: '' };
  }

  function emptyGame(title) {
    const first = emptyScene('Opening', 80, 80);
    return {
      format:     'kinoautomat',
      version:    1,
      id:         uid('game'),   // keeps each game's saved progress separate in the player's browser
      title:      title || 'Untitled',
      stage:      { width: 1920, height: 1080 },
      startScene: first.id,
      theme:      defaultTheme(),
      variables:  [],   // [{ id, name, type: 'number'|'text'|'flag', value }]
      items:      [],   // [{ id, name, image, description }]
      inventory:  defaultInventory(),
      audio:      defaultAudio(),
      saving:     { enabled: true },                    // let players continue where they left off
      subtitles:  defaultSubtitles(),                   // how subtitles look (each video scene has its own lines)
      desktop:    { icon: '', fullscreen: false },      // for "Export as a … app"
      scenes:     [first],
    };
  }

  function normalise(g) {
    const base = emptyGame(g.title);
    g.stage     = Object.assign(base.stage, g.stage);
    g.theme     = Object.assign(defaultTheme(), g.theme);
    g.theme.transition = Object.assign(defaultTheme().transition, g.theme.transition);
    g.variables = g.variables || [];
    g.items     = g.items || [];
    g.inventory = Object.assign(defaultInventory(), g.inventory);
    g.audio     = Object.assign(defaultAudio(), g.audio);
    g.id        = g.id || uid('game');
    g.saving    = Object.assign({ enabled: true }, g.saving);
    g.subtitles = Object.assign(defaultSubtitles(), g.subtitles);
    g.desktop   = Object.assign({ icon: '', fullscreen: false }, g.desktop);
    g.scenes    = (g.scenes || []).map(s => {
      const d = emptyScene(s.name, s.x, s.y, s.type);
      ['media', 'whenEnds', 'showChoices', 'timer', 'music', 'transition', 'magnifier', 'whenClosed', 'end', 'linger', 'wall', 'subtitles', 'puzzle'].forEach(k => { s[k] = Object.assign(d[k], s[k]); });
      const scene = Object.assign(d, s);
      scene.actions.forEach(a => { a.type = a.type || 'set'; });   // projects from before actions had types
      scene.hotspots = scene.hotspots.map(h => Object.assign(hotspotSounds(), slotFields(), motionFields(), h));
      scene.pages.forEach(pg => { pg.clues = pg.clues || []; });
      return scene;
    });
    if (!g.scenes.some(s => s.id === g.startScene)) g.startScene = g.scenes[0] ? g.scenes[0].id : '';
    return g;
  }

  // ── Events ───────────────────────────────────────────────────
  function on(fn) { listeners.push(fn); }
  function emit(kind) { listeners.forEach(fn => fn(kind)); }

  // ── Loading, saving, history ─────────────────────────────────
  function load(project) {
    game     = normalise(project.game);
    dir      = project.dir;
    baseUrl  = project.baseUrl;
    selected = null;
    selectedHotspot = null;
    view     = 'map';
    history  = [JSON.stringify(game)];
    hIndex   = 0;
    setStatus('saved');
    emit('load');
  }

  function setStatus(s) { status = s; emit('status'); }

  function scheduleSave() {
    setStatus('saving');
    clearTimeout(saveTimer);
    saveTimer = setTimeout(saveNow, SAVE_DELAY);
  }

  async function saveNow() {
    clearTimeout(saveTimer);
    if (!game || !window.studio) return;
    try {
      await window.studio.saveProject(dir, game);
      setStatus('saved');
    } catch (e) {
      console.error(e);
      setStatus('error');
    }
  }

  function touch(kind) {
    scheduleSave();
    emit(kind || 'edit');
  }

  function commit(kind) {
    const snap = JSON.stringify(game);
    if (snap !== history[hIndex]) {
      history = history.slice(0, hIndex + 1);
      history.push(snap);
      if (history.length > 200) history.shift();
      hIndex = history.length - 1;
    }
    touch(kind);
  }

  function step(delta) {
    const i = hIndex + delta;
    if (i < 0 || i >= history.length) return;
    hIndex = i;
    game = JSON.parse(history[i]);
    if (!scene(selected)) selected = null;
    if (!hotspot(selectedHotspot)) selectedHotspot = null;
    if (!selected || !hasStage(scene(selected))) view = 'map';
    scheduleSave();
    emit('reset');
  }

  // ── Scenes ───────────────────────────────────────────────────
  function scene(id) { return game && id ? game.scenes.find(s => s.id === id) || null : null; }

  function select(id) {
    const next = scene(id) ? id : null;
    if (next === selected && !selectedHotspot) return;
    selected = next;
    selectedHotspot = null;
    if (!next) view = 'map';
    emit('select');
  }

  /** The hotspot with this id in the selected scene. */
  function hotspot(id) {
    const s = scene(selected);
    return (s && id && s.hotspots.find(h => h.id === id)) || null;
  }

  function selectHotspot(id) {
    const next = hotspot(id) ? id : null;
    if (next === selectedHotspot) return;
    selectedHotspot = next;
    emit('select');
  }

  /** Scenes laid out on the stage: point-and-click scenes (their hotspots) and puzzles (their slots). */
  const hasStage = s => !!s && (s.type === 'hotspots' || s.type === 'puzzle');

  /** Switch between the story map and arranging a point-and-click scene or puzzle. */
  function setView(next, sceneId) {
    if (sceneId) selected = sceneId;
    const s = scene(selected);
    view = next === 'stage' && hasStage(s) ? 'stage' : 'map';
    selectedHotspot = null;
    emit('select');
  }

  function uniqueName(base) {
    const names = new Set(game.scenes.map(s => s.name));
    if (!names.has(base)) return base;
    let i = 2;
    while (names.has(`${base} ${i}`)) i++;
    return `${base} ${i}`;
  }

  function addScene(x, y, name, type) {
    const base = name || { hotspots: 'New place', closeup: 'New close-up', deduction: 'Questions', logic: 'Check', gallery: 'Video wall', puzzle: 'New puzzle' }[type] || 'New scene';
    const s = emptyScene(uniqueName(base), Math.round(x), Math.round(y), type);
    game.scenes.push(s);
    if (!game.startScene) game.startScene = s.id;
    return s;
  }

  function duplicateScene(id) {
    const src = scene(id);
    if (!src) return null;
    const copy = JSON.parse(JSON.stringify(src));
    copy.id   = uid('scene');
    copy.name = uniqueName(src.name + ' copy');
    copy.x += 40;
    copy.y += 40;
    copy.choices.forEach(c => { c.id = uid('choice'); });
    copy.actions.forEach(a => { a.id = uid('action'); });
    copy.hotspots.forEach(h => { h.id = uid('hotspot'); h.actions.forEach(a => { a.id = uid('action'); }); });
    copy.tiles.forEach(t => { t.id = uid('tile'); t.actions.forEach(a => { a.id = uid('action'); }); });
    copy.uses.forEach(u => { u.id = uid('use'); u.actions.forEach(a => { a.id = uid('action'); }); });
    copy.questions.forEach(q => { q.id = uid('question'); q.answers.forEach(a => { a.id = uid('answer'); }); });
    copy.branches.forEach(b => { b.id = uid('branch'); });
    copy.pages.forEach(p => { p.id = uid('page'); });
    copy.clickActions.forEach(a => { a.id = uid('action'); });
    copy.solvedActions.forEach(a => { a.id = uid('action'); });
    copy.pages.forEach(pg => (pg.clues || []).forEach(c => { c.id = uid('clue'); }));
    game.scenes.push(copy);
    return copy;
  }

  /** Remove a scene and clear every link that pointed at it. */
  function deleteScene(id) {
    game.scenes = game.scenes.filter(s => s.id !== id);
    game.scenes.forEach(s => {
      s.choices.forEach(c => { if (c.target === id) c.target = ''; });
      if (s.timer.target === id)    s.timer.target = '';
      if (s.whenEnds.target === id) s.whenEnds.target = '';
      if (s.whenClosed.target === id) s.whenClosed.target = '';
      if (s.end.target === id) s.end.target = '';
      if (s.otherwise === id) s.otherwise = '';
      s.branches.forEach(b => { if (b.target === id) b.target = ''; });
    });
    game.items.forEach(i => { if (i.closeup === id) i.closeup = ''; });
    actionLists().forEach(list => list.forEach(a => { if (a.type === 'goto' && a.target === id) a.target = ''; }));
    if (game.startScene === id) game.startScene = game.scenes[0] ? game.scenes[0].id : '';
    if (selected === id) { selected = null; selectedHotspot = null; view = 'map'; }
  }

  /** Every list of actions in a scene (its start, hotspot clicks, item rules, and the insides of any "if"). */
  function sceneActionLists(s) {
    const lists = [];
    const add = list => {
      lists.push(list);
      list.forEach(a => { if (a.type === 'if') { add(a.then); add(a.else); } });
    };
    add(s.actions);
    s.hotspots.forEach(h => add(h.actions));
    s.tiles.forEach(t => add(t.actions));
    s.uses.forEach(u => add(u.actions));
    add(s.clickActions);
    add(s.solvedActions);
    add(s.linger.actions);
    s.pages.forEach(pg => (pg.clues || []).forEach(c => add(c.actions)));
    return lists;
  }

  function actionLists() {
    return [].concat(...game.scenes.map(sceneActionLists));
  }

  /** Everything that can carry a condition: choices, hotspots, answers and actions. */
  function conditionHolders() {
    const out = [];
    game.scenes.forEach(s => {
      out.push(...s.choices, ...s.hotspots);
      s.questions.forEach(q => out.push(...q.answers));
      out.push(...s.tiles);
    });
    actionLists().forEach(list => out.push(...list));
    return out;
  }

  /** Remove matching actions everywhere, and drop any condition that `gone` says refers to something deleted. */
  function prune(removeAction, gone) {
    actionLists().forEach(list => {
      for (let i = list.length - 1; i >= 0; i--) if (removeAction(list[i])) list.splice(i, 1);
      list.forEach(a => { if (a.type === 'if' && gone(a.test)) a.test = null; });
    });
    conditionHolders().forEach(h => { if (h.condition && gone(h.condition)) h.condition = null; });
    game.scenes.forEach(s => s.branches.forEach(b => { b.conditions = b.conditions.filter(c => !gone(c)); }));
  }

  function addHotspot(s, name) {
    const h = emptyHotspot(name);
    const n = s.hotspots.length;
    h.x += (n % 6) * 40;
    h.y += (n % 6) * 40;
    s.hotspots.push(h);
    return h;
  }

  function addItem(name, image) {
    const names = new Set(game.items.map(i => i.name));
    let n = name || 'New item';
    for (let i = 2; names.has(n); i++) n = `${name || 'New item'} ${i}`;
    const item = { id: uid('item'), name: n, image: image || '', description: '', closeup: '' };   // closeup = scene id
    game.items.push(item);
    return item;
  }

  /** Remove an item along with any action or condition that used it. */
  function deleteItem(id) {
    game.items = game.items.filter(i => i.id !== id);
    game.scenes.forEach(s => {
      s.uses = s.uses.filter(u => u.item !== id);
      s.hotspots.forEach(h => { if (h.item === id) h.item = ''; });   // puzzle slots it went in
    });
    prune(a => (a.type === 'give' || a.type === 'take') && a.item === id, c => !!c && c.item === id);
  }

  function addChoice(s, target, label) {
    const c = { id: uid('choice'), label: label || '', target: target || '', condition: null };
    s.choices.push(c);
    return c;
  }

  function addVariable(name, type) {
    const names = new Set(game.variables.map(v => v.name));
    let n = name;
    if (!n || names.has(n)) {
      const base = name || 'variable';
      let i = name ? 2 : 1;
      while (names.has(base + i)) i++;
      n = base + i;
    }
    const kind = type || 'number';
    const v = { id: uid('var'), name: n, type: kind, value: kind === 'number' ? 0 : kind === 'flag' ? false : '' };
    game.variables.push(v);
    return v;
  }

  /** Remove a variable along with any action or condition that used it. */
  function deleteVariable(id) {
    game.variables = game.variables.filter(v => v.id !== id);
    prune(a => a.type === 'set' && a.variable === id, c => !!c && c.variable === id);
    game.scenes.forEach(s => {
      if (s.end.scoreVar === id) s.end.scoreVar = '';
      s.questions.forEach(q => { if (q.variable === id) q.variable = ''; });
    });
  }

  /** Things a student should fix before the scene will play properly. */
  function problems(s) {
    const out = [];
    const badAction = a => (a.type === 'goto' && !a.target) || ((a.type === 'give' || a.type === 'take') && !a.item)
      || (a.type === 'if' && (!a.test || a.then.some(badAction) || a.else.some(badAction)));
    s.uses.forEach(u => {
      if (!u.item) out.push('An item rule has no item chosen');
      else if (!u.actions.length) out.push('An item rule doesn’t do anything');
      else if (u.actions.some(badAction)) out.push('An item rule has an unfinished action');
    });
    if (s.type === 'gallery') {
      if (!s.tiles.length) out.push('No videos yet');
      s.tiles.forEach((t, i) => {
        const name = t.label || `Video ${i + 1}`;
        if (!t.video && !t.poster) out.push(`“${name}” has no video chosen`);
        if (t.actions.some(badAction)) out.push(`“${name}” has an unfinished action`);
      });
      if (s.actions.some(badAction)) out.push('“When this scene starts” has an unfinished action');
      if (s.choices.some(c => !c.target)) out.push('A choice doesn’t lead anywhere');
      return out;
    }
    if (s.type === 'logic') {
      if (!s.branches.length && !s.otherwise) out.push('Doesn’t lead anywhere yet');
      s.branches.forEach((b, i) => {
        if (!b.target) out.push(`Check ${i + 1} doesn’t lead anywhere`);
        if (!b.conditions.length) out.push(`Check ${i + 1} has no conditions, so it always passes`);
      });
      if (s.branches.length && !s.otherwise) out.push('“Otherwise” doesn’t lead anywhere');
      if (s.actions.some(badAction)) out.push('“When this scene starts” has an unfinished action');
      return out;
    }
    if (s.type === 'deduction') {
      if (!s.questions.length) out.push('No questions yet');
      s.questions.forEach((q, i) => {
        if (!q.text) out.push(`Question ${i + 1} has no wording`);
        if (q.answers.length < 2) out.push(`Question ${i + 1} needs at least two answers`);
        else if (q.answers.some(a => !a.label)) out.push(`Question ${i + 1} has a blank answer`);
      });
      if (!s.end.target) out.push('Doesn’t lead anywhere after the last question');
      if (s.actions.some(badAction)) out.push('“When this scene starts” has an unfinished action');
      return out;
    }
    if (s.type === 'closeup') {
      if (!s.pages.some(p => p.image)) out.push('No picture chosen');
      if (s.whenClosed.action === 'goto' && !s.whenClosed.target) out.push('“When closed” doesn’t lead anywhere');
      if (s.pageClick === 'actions' && !s.clickActions.length) out.push('Clicking the picture is set to do something, but nothing is chosen');
      if (s.linger.enabled && (!s.linger.actions.length || s.linger.actions.some(badAction))) out.push('“After a while” isn’t finished');
      s.pages.forEach((pg, i) => (pg.clues || []).forEach(c => {
        if (!c.actions.length || c.actions.some(badAction)) out.push(`Clue “${c.name}” on picture ${i + 1} isn’t finished`);
      }));
      if (s.clickActions.some(badAction)) out.push('“When the picture is clicked” has an unfinished action');
      return out;
    }
    if (s.type === 'puzzle') {
      if (!s.media.file) out.push('No board picture chosen');
      if (!s.hotspots.length) out.push('No slots yet');
      const wanted = new Set();
      s.hotspots.forEach(slot => {
        const item = game.items.find(i => i.id === slot.item);
        if (!item) out.push(`Slot “${slot.name}” has no item chosen`);
        else if (wanted.has(item.id)) out.push(`“${item.name}” goes in more than one slot, but the player only ever has one`);
        else if (!slot.layer && !item.image) out.push(`“${item.name}” has no picture, so it can’t be seen in slot “${slot.name}”`);
        if (item) wanted.add(item.id);
      });
      if (!s.solvedActions.length) out.push('Nothing happens when it’s solved');
      else if (s.solvedActions.some(badAction)) out.push('“When it’s solved” has an unfinished action');
      if (s.whenClosed.action === 'goto' && !s.whenClosed.target) out.push('“When closed” doesn’t lead anywhere');
      if (s.actions.some(badAction)) out.push('“When this scene starts” has an unfinished action');
      return out;
    }
    if (s.type === 'hotspots') {
      if (!s.media.file) out.push('No background chosen');
      if (!s.hotspots.some(h => !h.scenery)) out.push('Nothing to click on yet');
      s.hotspots.forEach(h => {
        if (h.scenery) return;   // just part of the background
        if (!h.actions.length) out.push(`“${h.name}” doesn’t do anything when clicked`);
        else if (h.actions.some(badAction)) out.push(`“${h.name}” has an unfinished action`);
      });
      return out;
    }
    if (s.media.type !== 'none' && !s.media.file) out.push('No ' + s.media.type + ' chosen');
    if (s.actions.some(badAction)) out.push('“When this scene starts” has an unfinished action');
    if (s.choices.some(c => !c.target)) out.push('A choice doesn’t lead anywhere');
    if (s.timer.enabled && !s.timer.target) out.push('The countdown doesn’t lead anywhere');
    if (s.whenEnds.action === 'goto' && !s.whenEnds.target && s.media.type === 'video' && !s.media.loop) {
      out.push('“When the video ends” doesn’t lead anywhere');
    }
    return out;
  }

  return {
    get game()     { return game; },
    get dir()      { return dir; },
    get baseUrl()  { return baseUrl; },
    get selected() { return selected; },
    get selectedHotspot() { return selectedHotspot; },
    get view()     { return view; },
    get status()   { return status; },
    get canUndo()  { return hIndex > 0; },
    get canRedo()  { return hIndex < history.length - 1; },
    uid, emptyGame, on, load, touch, commit, saveNow, isVideoFile, FONT_CHOICES, LOOKS, applyLook, defaultLook,
    undo: () => step(-1),
    redo: () => step(1),
    scene, select, hotspot, selectHotspot, setView, hasStage,
    addScene, duplicateScene, deleteScene, addChoice, addHotspot, emptyAction,
    addVariable, deleteVariable, addItem, deleteItem, problems, parseSubtitles, describe, firstCondition, sceneActionLists,
  };
})();
