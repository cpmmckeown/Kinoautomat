/**
 * Kinoautomat — Look workspace
 *
 * A full-window place to change how the game's interface looks: fonts, choice buttons, messages,
 * the inventory, close-ups, menus and subtitles. The left is the real player, showing one part of
 * the interface at a time with example content over a still from the game; the right is the
 * settings for that part. Everything is stored in game.theme (and game.subtitles), so undo works.
 * The Frame tab is different: it's arranged by dragging its pieces about on the preview (game.frame).
 */

window.Studio = window.Studio || {};

window.Studio.look = (() => {

  const store = () => window.Studio.store;
  const ui = () => window.Studio.inspector.ui;
  const $ = id => document.getElementById(id);

  const PARTS = [
    ['choices',   'Choices'],
    ['question',  'Questions'],
    ['message',   'Messages'],
    ['talk',      'Conversations'],
    ['items',     'Inventory'],
    ['closeup',   'Close-ups'],
    ['menu',      'Menu'],
    ['subtitles', 'Subtitles'],
    ['frame',     'Frame'],
  ];
  const W = 1920, H = 1080;
  let chosen = null;   // the frame piece being changed ('bag': the inventory button)
  let drag = null;

  let part = 'choices';
  let frame, ready = false, open = false, timer = null;

  function init() {
    frame = $('lookFrame');
    window.addEventListener('message', e => {
      if (e.source !== frame.contentWindow) return;
      if ((e.data || {}).type === 'ready') { ready = true; if (open) send(); }
    });
    $('lookDone').addEventListener('click', close);
    const arrange = document.createElement('div');
    arrange.id = 'lookArrange';
    arrange.className = 'look-arrange';
    frame.parentNode.appendChild(arrange);
    new ResizeObserver(drawFrame).observe(frame);
    arrange.addEventListener('mousedown', onDown);
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
    $('btnLook').addEventListener('click', show);
    const tabs = $('lookTabs');
    PARTS.forEach(([key, label]) => {
      const b = document.createElement('button');
      b.textContent = label;
      b.dataset.part = key;
      b.addEventListener('click', () => { part = key; render(); send(); });
      tabs.appendChild(b);
    });
    store().on(kind => {
      if (!open || kind === 'status' || kind === 'select') return;
      if (kind !== 'edit') render();   // a new field may need showing; sliders mid-drag don't redraw the panel
      if (!drag) drawFrame();
      clearTimeout(timer);
      timer = setTimeout(send, 60);
    });
  }

  function show(at) {
    if (!store().game) return;
    if (typeof at === 'string') part = at;
    open = true;
    $('lookView').hidden = false;
    if (!frame.src) frame.src = '../runtime/preview.html';
    render();
    send();
  }

  function close() {
    open = false;
    $('lookView').hidden = true;
    chosen = null;
  }

  const isOpen = () => open;

  /** A still from the game to show things over: the first scene's picture, or a frame of its video. */
  function sample() {
    const g = store().game;
    const scenes = [g.scenes.find(s => s.id === g.startScene)].concat(g.scenes).filter(Boolean);
    const withPic = scenes.find(s => s.media && s.media.type === 'image' && s.media.file);
    const withVid = scenes.find(s => s.media && s.media.type === 'video' && s.media.file);
    const pick = withPic || withVid;
    const speaker = g.characters.find(c => c.image) || g.characters[0];
    const said = [].concat(...scenes.map(s => [].concat(...store().conversations(s))));
    const line = said.filter(l => speaker && l.character === speaker.id && l.text.length > 20)   // a good long one shows more
      .sort((a, b) => b.text.length - a.text.length)[0];
    return {
      line: { character: speaker && speaker.id, text: line && line.text },
      background: pick ? { type: pick.media.type, file: pick.media.file } : null,
      items: g.items.filter(i => i.name).map(i => ({ name: i.name, image: i.image })),
      sceneId: store().scene(store().selected) ? store().selected : g.startScene,   // the frame shows its name
    };
  }

  function send() {
    if (!ready || !open) return;
    const st = store();
    const w = frame.contentWindow;
    w.postMessage({ type: 'game', game: st.game, baseUrl: st.baseUrl, muted: true }, '*');
    w.postMessage({ type: 'showcase', part, sample: sample() }, '*');
  }

  // ── The settings ─────────────────────────────────────────────
  /** A font dropdown, with a file chooser when it's the Maker's own font. */
  function fontPicker(t, key, fileKey, sameAs) {
    const { h, filePicker } = ui();
    const st = store();
    const choose = h('select', {
      onchange: e => { t[key] = e.target.value; st.commit('structure'); },
    },
    sameAs ? h('option', { value: '' }, sameAs) : null,
    st.FONT_CHOICES.map(([group, list]) => h('optgroup', { label: group },
      list.map(([v, label]) => h('option', { value: v }, label)))));
    choose.value = t[key] || (sameAs ? '' : 'system');
    return [
      choose,
      t[key] === 'file' ? filePicker('font', t[fileKey], v => { t[fileKey] = v; }, { empty: 'No font file chosen' }) : null,
    ];
  }

  // The dropdown on its row, and the file chooser (if any) on its own line under it, so neither is squashed
  const fontRow = (label, [choose, file]) => [ui().row(label, choose), file];

  function textSection(t) {
    const { section, row, hint, checkbox } = ui();
    const own = t.font === 'file' || t.titleFont === 'file';
    const computer = [t.font, t.titleFont].some(k => k && !['system', 'file', 'inter', 'playfair', 'cinzel', 'limelight', 'notable', 'vt323', 'press-start'].includes(k));
    return section('Text',
      ...fontRow('Font', fontPicker(t, 'font', 'fontFile')),
      ...fontRow('Titles', fontPicker(t, 'titleFont', 'titleFontFile', 'Same as the text')),
      own ? hint('Your font file is copied into the project and packed inside the exported game, so it works on itch.io and on computers that don’t have it. Only use fonts you’re allowed to share: most free fonts (from Google Fonts, say) are fine. If it ever can’t load, a plain font is used instead.') : null,
      computer ? hint('Computer fonts are already on most Windows and Mac computers, so they aren’t packed with the game. Where one is missing (on some phones and Linux), a similar font is used.') : null,
      part === 'subtitles' ? checkbox('Subtitles use this font too (otherwise a plain, very readable one)', t.subsGameFont, v => { t.subsGameFont = v; }) : null);
  }

  function buttonRows(t) {
    const { row, slider, colour, checkbox } = ui();
    return [
      row('Text colour', colour(t.buttonText, v => { t.buttonText = v; })),
      row('Button colour', colour(t.buttonColor, v => { t.buttonColor = v; })),
      row('See-through', slider(1 - t.buttonOpacity, 0, 1, 0.05, v => { t.buttonOpacity = Math.round((1 - v) * 100) / 100; })),
      row('Blur behind', slider(t.buttonBlur, 0, 40, 1, v => { t.buttonBlur = v; })),
      checkbox('A different colour when the mouse is over it', !!t.buttonHover, v => { t.buttonHover = v ? t.buttonColor : ''; }, 'structure'),
      t.buttonHover ? row('Mouse-over colour', colour(t.buttonHover, v => { t.buttonHover = v; })) : null,
      row('Text size', slider(t.buttonFontSize, 14, 72, 1, v => { t.buttonFontSize = v; })),
      checkbox('Bold', t.buttonBold, v => { t.buttonBold = v; }),
      checkbox('ALL CAPITALS', t.buttonCaps, v => { t.buttonCaps = v; }),
      row('Roundness', slider(t.buttonRadius, 0, 60, 1, v => { t.buttonRadius = v; })),
      row('Border', colour(t.buttonBorderColor, v => { t.buttonBorderColor = v; })),
      row('Border thickness', slider(t.buttonBorderWidth, 0, 12, 1, v => { t.buttonBorderWidth = v; })),
      row('Border strength', slider(t.buttonBorderOpacity, 0, 1, 0.05, v => { t.buttonBorderOpacity = v; })),
      row('Shadow', slider(t.buttonShadow, 0, 1, 0.05, v => { t.buttonShadow = v; })),
    ];
  }

  function dimRows(t) {
    const { row, slider, colour } = ui();
    return [
      row('Colour', colour(t.dimColor, v => { t.dimColor = v; })),
      row('Darkness', slider(t.dimOpacity, 0, 1, 0.05, v => { t.dimOpacity = v; })),
    ];
  }

  function partSections(t) {
    const { section, row, slider, colour, select, checkbox, hint, soundRow } = ui();
    const g = store().game;
    if (part === 'choices') return [
      section('Choice buttons', ...buttonRows(t),
        hint('The same buttons are used in menus, and the inventory and close-ups follow their colours.')),
      section('Where they go',
        row('Width', slider(t.buttonWidth, 200, 1200, 10, v => { t.buttonWidth = v; })),
        row('Padding', slider(t.buttonPadding, 4, 60, 1, v => { t.buttonPadding = v; })),
        row('Distance from top', slider(t.choicesTop, 0, 1000, 10, v => { t.choicesTop = v; })),
        row('Gap', slider(t.choicesGap, 0, 80, 1, v => { t.choicesGap = v; }))),
      section('Countdown bar',
        row('Colour', colour(t.timerColor, v => { t.timerColor = v; })),
        row('Thickness', slider(t.timerHeight, 2, 40, 1, v => { t.timerHeight = v; })),
        row('Length', slider(t.timerWidth, 200, 1800, 10, v => { t.timerWidth = v; })),
        hint('Shown when a scene’s choices have a time limit.')),
      section('Sounds',
        soundRow('Mouse over a choice', t.choiceSound, v => { t.choiceSound = v; }),
        soundRow('Clicking a choice', t.choiceClickSound, v => { t.choiceClickSound = v; })),
    ];
    if (part === 'question') return [
      section('Question text',
        row('Colour', colour(t.promptColor, v => { t.promptColor = v; })),
        row('Size', slider(t.promptSize, 20, 96, 1, v => { t.promptSize = v; })),
        hint('The question in a Questions scene. Its answers are choice buttons, set under Choices.')),
    ];
    if (part === 'message') return [
      section('Messages',
        row('Text colour', colour(t.sayText, v => { t.sayText = v; })),
        row('Box colour', colour(t.sayColor, v => { t.sayColor = v; })),
        row('See-through', slider(1 - t.sayOpacity, 0, 1, 0.05, v => { t.sayOpacity = Math.round((1 - v) * 100) / 100; })),
        row('Text size', slider(t.saySize, 16, 80, 1, v => { t.saySize = v; })),
        row('Roundness', slider(t.sayRadius, 0, 60, 1, v => { t.sayRadius = v; })),
        row('Where', select([['bottom', 'bottom of the screen'], ['middle', 'middle'], ['top', 'top of the screen']], t.sayPlace, v => { t.sayPlace = v; }, 'structure')),
        t.sayPlace === 'middle' ? null : row('Distance from edge', slider(t.sayOffset, 0, 500, 5, v => { t.sayOffset = v; })),
        hint('What the player is told, from a “Say” action or an item’s description. Each one fades away after a few seconds; here it stays so you can see it.')),
    ];
    if (part === 'talk') return [
      section('The words',
        row('Text colour', colour(t.talkText, v => { t.talkText = v; })),
        row('Text size', slider(t.talkSize, 18, 80, 1, v => { t.talkSize = v; })),
        row('How they appear', select([['typed', 'typed out'], ['once', 'all at once']], t.talkSpeed > 0 ? 'typed' : 'once', v => { t.talkSpeed = v === 'typed' ? 45 : 0; }, 'structure')),
        t.talkSpeed > 0 ? row('Typing speed', slider(t.talkSpeed, 5, 120, 1, v => { t.talkSpeed = v; })) : null,
        checkbox('Show who’s speaking', t.talkName, v => { t.talkName = v; })),
      section('The box',
        row('Box colour', colour(t.talkColor, v => { t.talkColor = v; })),
        row('See-through', slider(1 - t.talkOpacity, 0, 1, 0.05, v => { t.talkOpacity = Math.round((1 - v) * 100) / 100; })),
        row('Roundness', slider(t.talkRadius, 0, 60, 1, v => { t.talkRadius = v; })),
        row('Border', colour(t.talkBorderColor, v => { t.talkBorderColor = v; })),
        row('Border thickness', slider(t.talkBorderWidth, 0, 12, 1, v => { t.talkBorderWidth = v; })),
        row('Width', slider(t.talkWidth, 500, 1800, 10, v => { t.talkWidth = v; })),
        row('Portrait size', slider(t.talkPortrait, 100, 600, 10, v => { t.talkPortrait = v; }))),
      section('Where it goes',
        row('Usual place', select(store().PLACES, t.talkPlace, v => { t.talkPlace = v; })),
        row('Distance from edge', slider(t.talkOffset, 0, 300, 5, v => { t.talkOffset = v; })),
        hint('Each character can have their own place, and so can a single line. Names, portraits and the colour of each name are set with the character.')),
    ];
    if (part === 'items') return [
      section('Behind the inventory, close-ups and menus', ...dimRows(t)),
      section('Items',
        hint('Item cards, and the plain “Items” button, use the choice buttons’ colours, border and roundness (under Choices).' +
          (g.items.length ? ' To use a picture for the button instead, see “Inventory button” in Project settings.' : ' The inventory only appears once the game has items: add them in Project settings.'))),
    ];
    if (part === 'closeup') return [
      section('Behind close-ups, the inventory and menus', ...dimRows(t)),
      section('Glow',
        row('Colour', colour(t.hotspotGlow, v => { t.hotspotGlow = v; })),
        row('Size', slider(t.hotspotGlowSize, 0, 40, 1, v => { t.hotspotGlowSize = v; })),
        hint('Round hotspots when the mouse is over them, and round clues found in close-ups (shown here).')),
      section('Hotspot sounds',
        soundRow('Mouse over a hotspot', t.hotspotSound, v => { t.hotspotSound = v; }),
        soundRow('Clicking a hotspot', t.hotspotClickSound, v => { t.hotspotClickSound = v; }),
        hint('Each hotspot can have its own instead.')),
    ];
    if (part === 'menu') return [
      section('Title',
        row('Colour', colour(t.titleColor, v => { t.titleColor = v; })),
        row('Size', slider(t.titleSize, 24, 160, 1, v => { t.titleSize = v; })),
        hint('The start menu (with the game’s title) and the pause menu (Esc) in exported games. Its buttons are the choice buttons.')),
      section('Behind the menu', ...dimRows(t)),
    ];
    if (part === 'frame') return frameSections();
    if (part === 'subtitles') {
      const subs = g.subtitles;
      return [section('Subtitles',
        row('Text colour', colour(t.subsColor, v => { t.subsColor = v; })),
        row('Where', select([['bottom', 'bottom of the screen'], ['top', 'top of the screen']], subs.position, v => { subs.position = v; })),
        row('Distance from edge', slider(subs.offset, 0, 400, 5, v => { subs.offset = v; })),
        row('Text size', slider(subs.size, 24, 72, 1, v => { subs.size = v; })),
        row('Style', select([['box', 'on a dark box'], ['outline', 'with a dark outline']], subs.style, v => { subs.style = v; })),
        hint('Whether subtitles show at all is in Project settings.'))];
    }
    return [];
  }

  // ── The frame ────────────────────────────────────────────────
  const pieceOf = id => store().game.frame.pieces.find(p => p.id === id);

  function frameSections() {
    const { h, section, row, select, checkbox, hint } = ui();
    const st = store();
    const g = st.game;
    const f = g.frame;
    const add = async kind => {
      let file = '';
      if (kind === 'image') {
        file = await window.studio.chooseMedia(st.dir, 'image');
        if (!file) return;
      }
      const p = st.addFramePiece(kind, kind === 'image' ? file.split('/').pop().replace(/\.[^.]+$/, '') : null);
      p.file = file;
      chosen = p.id;
      st.commit('structure');
    };
    const piece = pieceOf(chosen);
    return [
      section('Frame',
        hint('What stays on screen during play: titles, scores, objectives, the scene’s name, the inventory button. Leave it empty for a pure film. Drag things on the left to place them; drag a corner to resize (hold Alt to stop them snapping).'),
        h('div', { class: 'button-row' },
          h('button', { onclick: () => add('text') }, '+ Words'),
          h('button', { onclick: () => add('image') }, '+ Picture…')),
        f.pieces.length ? h('div', { class: 'piece-list' }, f.pieces.map(p => h('button', {
          class: p.id === chosen ? 'on' : '', onclick: () => { chosen = p.id; render(); drawFrame(); },
        }, (p.kind === 'text' ? '“' + (p.text || '…').slice(0, 40) + '”' : '▣ ' + p.name)))) : null,
        f.pieces.length ? row('Between scenes', select([['stay', 'it stays put'], ['fade', 'it fades with the scene']], f.fade ? 'fade' : 'stay', v => { f.fade = v === 'fade'; })) : null,
        f.pieces.length ? hint('Each scene can switch the frame off, hide a piece or give it different words: see “Frame” when a scene is chosen.') : null),
      piece ? pieceSections(piece) : null,
      g.items.length ? section('Inventory button',
        row('Where', select([['bottom-left', 'bottom left'], ['bottom-right', 'bottom right'], ['top-left', 'top left'], ['top-right', 'top right'],
          ['frame', 'where I put it']], g.inventory.corner, v => { g.inventory.corner = v; }, 'structure')),
        hint('Drag it on the left to put it anywhere. Its picture is in Project settings. It shows in point-and-click scenes, close-ups and puzzles, and in any other scene where you tick “Show the inventory button”.')) : null,
    ].flat();
  }

  function pieceSections(p) {
    const { h, section, row, slider, colour, select, checkbox, hint, filePicker, textInput, textArea, numberInput, conditionEditor } = ui();
    const st = store();
    const list = st.game.frame.pieces;
    const i = list.indexOf(p);
    const move = d => { list.splice(i, 1); list.splice(i + d, 0, p); st.commit('structure'); };
    const pos = (key, label, min) => h('label', { class: 'pos' }, h('span', null, label),
      numberInput(p[key], v => { p[key] = Math.max(min, Math.round(v)); }));
    return [
      section(p.kind === 'text' ? 'Words' : 'Picture',
        textInput(p.name, v => { p.name = v; }, { placeholder: 'Name (just for you)' }),
        p.kind === 'text' ? textArea(p.text, v => { p.text = v; }, { placeholder: 'What it says', vars: true }) : null,
        p.kind === 'text' ? hint('Use {x} to show a variable, or the scene’s name: “Day {day}”, “{scene}”.') : null,
        p.kind === 'text' ? row('Size', slider(p.textSize, 14, 200, 1, v => { p.textSize = v; })) : null,
        p.kind === 'text' ? row('Colour', colour(p.textColor, v => { p.textColor = v; })) : null,
        p.kind === 'text' ? checkbox('Bold', p.bold, v => { p.bold = v; }) : null,
        p.kind === 'text' ? row('Across', select([['left', 'left'], ['center', 'centre'], ['right', 'right']], p.align, v => { p.align = v; })) : null,
        p.kind === 'text' ? row('Down', select([['top', 'top'], ['middle', 'middle'], ['bottom', 'bottom']], p.valign, v => { p.valign = v; })) : null,
        p.kind !== 'text' ? filePicker('image', p.file, v => { p.file = v; }, { empty: 'No picture chosen' }) : null,
        p.kind !== 'text' ? checkbox('Fill the box (crops the edges)', p.fit === 'cover', v => { p.fit = v ? 'cover' : 'contain'; }) : null,
        h('div', { class: 'pos-grid' }, pos('x', 'Left', -9999), pos('y', 'Top', -9999), pos('w', 'Width', 10), pos('h', 'Height', 10))),
      section('Box',
        row('Colour', colour(p.color, v => { p.color = v; })),
        row('See-through', slider(1 - p.opacity, 0, 1, 0.05, v => { p.opacity = Math.round((1 - v) * 100) / 100; })),
        row('Border', colour(p.borderColor, v => { p.borderColor = v; })),
        row('Thickness', slider(p.borderWidth, 0, 30, 1, v => { p.borderWidth = v; })),
        row('Roundness', slider(p.radius, 0, 540, 1, v => { p.radius = v; }))),
      section('Showing it',
        conditionEditor(p, 'Only show if', '+ Only show it if…'),
        p.condition ? null : hint('For objectives and the like: show it only while something is true, such as a variable or carrying an item.')),
      h('div', { class: 'inspector-foot' },
        h('button', { disabled: i === list.length - 1, onclick: () => move(1) }, 'Bring forward'),
        h('button', { disabled: i === 0, onclick: () => move(-1) }, 'Send back'),
        h('button', { class: 'danger', onclick: () => { st.deleteFramePiece(p.id); chosen = null; st.commit('structure'); } }, 'Delete')),
    ];
  }

  /** The boxes to drag about, laid exactly over the preview's screen. */
  function drawFrame() {
    const box = $('lookArrange');
    if (!box) return;
    const on = open && part === 'frame' && !!store().game;
    box.hidden = !on;
    if (!on) return;
    const w = frame.clientWidth, h = frame.clientHeight;
    const s = Math.min(w / W, h / H);
    Object.assign(box.style, {
      left: frame.offsetLeft + (w - W * s) / 2 + 'px', top: frame.offsetTop + (h - H * s) / 2 + 'px',
      transform: `scale(${s})`,
    });
    box.style.setProperty('--inv', 1 / s);
    box.dataset.scale = s;
    const g = store().game;
    const shapes = g.frame.pieces.map(p => ({ id: p.id, name: p.name, at: p }));
    if (g.items.length) shapes.push({ id: 'bag', name: 'Inventory button', at: g.inventory.corner === 'frame' ? g.inventory.place : bagCorner() });
    box.replaceChildren(...shapes.map(x => {
      const el = document.createElement('div');
      el.className = 'frame-box' + (x.id === chosen ? ' selected' : '') + (x.id === 'bag' ? ' bag' : '');
      el.dataset.id = x.id;
      Object.assign(el.style, { left: x.at.x + 'px', top: x.at.y + 'px', width: x.at.w + 'px', height: x.at.h + 'px' });
      const tag = document.createElement('span');
      tag.className = 'hs-name';
      tag.textContent = x.name;
      el.appendChild(tag);
      if (x.id === chosen) ['nw', 'ne', 'sw', 'se'].forEach(c => {
        const handle = document.createElement('i');
        handle.className = 'hs-handle ' + c;
        handle.dataset.corner = c;
        el.appendChild(handle);
      });
      return el;
    }));
  }

  /** Where the inventory button is in its corner, roughly: somewhere to start dragging it from. */
  function bagCorner() {
    const inv = store().game.inventory;
    const size = inv.icon ? inv.size : 150;
    const c = inv.corner || 'bottom-left';
    return { x: c.includes('left') ? 40 : W - 40 - size, y: c.includes('top') ? 40 : H - 40 - size, w: size, h: inv.icon ? size : 80 };
  }

  const shapeOf = id => {
    const g = store().game;
    if (id !== 'bag') return pieceOf(id);
    if (g.inventory.corner !== 'frame') Object.assign(g.inventory.place, bagCorner());
    return g.inventory.place;
  };

  function onDown(e) {
    if (e.button !== 0) return;
    const el = e.target.closest('.frame-box');
    if (!el) { chosen = null; render(); drawFrame(); return; }
    e.preventDefault();
    if (chosen !== el.dataset.id) { chosen = el.dataset.id; render(); }
    const at = shapeOf(chosen);
    drag = { at, id: chosen, corner: e.target.dataset.corner || '', sx: e.clientX, sy: e.clientY, moved: false,
      start: { x: at.x, y: at.y, w: at.w, h: at.h }, scale: Number($('lookArrange').dataset.scale) || 1 };
    drawFrame();
    document.body.classList.add('dragging');
  }

  /** The nearest line (the screen's edges and middle, other pieces' edges) to any of these positions. */
  function snap(points, axis, id) {
    const size = axis === 'x' ? W : H, side = axis === 'x' ? 'w' : 'h';
    const lines = [0, 40, size / 2, size - 40, size];
    store().game.frame.pieces.filter(p => p.id !== id).forEach(p => lines.push(p[axis], p[axis] + p[side]));
    let best = 0, gap = 12 / Math.max(drag.scale, 0.3);
    points.forEach(p => lines.forEach(l => { if (Math.abs(l - p) < gap) { gap = Math.abs(l - p); best = l - p; } }));
    return best;
  }

  function onMove(e) {
    if (!drag) return;
    if (e.buttons === 0) { onUp(); return; }
    const { at, start, corner } = drag;
    const dx = (e.clientX - drag.sx) / drag.scale, dy = (e.clientY - drag.sy) / drag.scale;
    if (!drag.moved && Math.abs(dx) + Math.abs(dy) < 2) return;
    drag.moved = true;
    if (!corner) {
      at.x = Math.round(start.x + dx);
      at.y = Math.round(start.y + dy);
      if (!e.altKey) {
        at.x += snap([at.x, at.x + at.w / 2, at.x + at.w], 'x', drag.id);
        at.y += snap([at.y, at.y + at.h / 2, at.y + at.h], 'y', drag.id);
      }
    } else {
      const west = corner.includes('w'), north = corner.includes('n');
      let w = Math.max(10, start.w + (west ? -dx : dx)), h = Math.max(10, start.h + (north ? -dy : dy));
      if (!e.altKey) {
        w = Math.max(10, west ? w - snap([start.x + start.w - w], 'x', drag.id) : w + snap([start.x + w], 'x', drag.id));
        h = Math.max(10, north ? h - snap([start.y + start.h - h], 'y', drag.id) : h + snap([start.y + h], 'y', drag.id));
      }
      at.w = Math.round(w);
      at.h = Math.round(h);
      at.x = west ? start.x + start.w - at.w : start.x;
      at.y = north ? start.y + start.h - at.h : start.y;
    }
    if (drag.id === 'bag') store().game.inventory.corner = 'frame';
    const el = $('lookArrange').querySelector(`[data-id="${drag.id}"]`);
    if (el) Object.assign(el.style, { left: at.x + 'px', top: at.y + 'px', width: at.w + 'px', height: at.h + 'px' });
    store().touch('edit');
  }

  function onUp() {
    if (!drag) return;
    const moved = drag.moved;
    drag = null;
    document.body.classList.remove('dragging');
    if (moved) { store().commit('structure'); }
  }

  /** Arrow keys nudge the chosen piece (Shift: 10 at a time); Delete removes it. Returns true if the key was used. */
  function onKey(e) {
    if (!open || part !== 'frame' || !chosen || /INPUT|TEXTAREA|SELECT/.test((document.activeElement || {}).tagName)) return false;
    const st = store();
    const step = e.shiftKey ? 10 : 1;
    const nudge = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] }[e.key];
    if (nudge) {
      const at = shapeOf(chosen);
      at.x += nudge[0];
      at.y += nudge[1];
      if (chosen === 'bag') st.game.inventory.corner = 'frame';
      st.commit('edit');
      return true;
    }
    if ((e.key === 'Delete' || e.key === 'Backspace') && chosen !== 'bag') {
      st.deleteFramePiece(chosen);
      chosen = null;
      st.commit('structure');
      return true;
    }
    if (e.key === 'Escape') { chosen = null; render(); drawFrame(); return true; }
    return false;
  }

  function render() {
    if (!open) return;
    const { h, section, hint } = ui();
    const st = store();
    const t = st.game.theme;
    [...$('lookTabs').children].forEach(b => b.classList.toggle('on', b.dataset.part === part));
    const starter = h('select', {
      onchange: async e => {
        const key = e.target.value;
        e.target.value = '';
        if (!key) return;
        const ok = await window.Studio.app.ask(`Use the “${st.LOOKS[key].name}” look?`, 'This replaces the fonts, colours and sizes you’ve set here (not your sounds). Undo puts them back.', 'Use it');
        if (!ok) return;
        st.applyLook(t, key);
        st.commit('structure');
      },
    }, h('option', { value: '' }, 'Start from a ready-made look…'),
    Object.entries(st.LOOKS).map(([key, look]) => h('option', { value: key }, look.name)));

    const panel = $('lookPanel');
    const scroll = panel.scrollTop;
    panel.innerHTML = '';
    panel.append(
      h('div', { class: 'inspector-head' }, h('span', { class: 'eyebrow' }, 'Look of the game')),
      section('Starting point', starter, hint('Then change anything you like. Every change is in the preview straight away.')),
      textSection(t),
      ...partSections(t).filter(Boolean));
    panel.scrollTop = scroll;
    drawFrame();
  }

  return { init, show, close, isOpen, onKey };
})();
