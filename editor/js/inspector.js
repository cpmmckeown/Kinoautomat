/**
 * Kinoautomat — Inspector
 *
 * The form on the right. Depending on what's selected it shows:
 *   a hotspot            (when one is selected on the stage)
 *   a video scene
 *   a point-and-click scene
 *   a close-up
 *   a questions (deduction) scene
 *   a logic scene
 *   the project settings (when nothing is selected)
 *
 * The form is rebuilt from the store on 'select', 'structure', 'reset'
 * and 'load'. It is deliberately NOT rebuilt on 'edit', so typing in
 * a field never loses focus.
 */

window.Studio = window.Studio || {};

window.Studio.inspector = (() => {

  const store = () => window.Studio.store;
  let root;
  let positionInputs = null;   // the hotspot form's X/Y/W/H boxes, kept in step while dragging on the stage
  let byKeyboard = false;      // was the form last used with the keyboard rather than the mouse?
  let cluePage = null;         // the close-up picture whose clues are open for editing
  let clueId = null;           // the clue selected on it
  const scripts = new Set();     // conversations being written as a script rather than line by line
  const opened = new Set();      // lines whose extra settings are showing
  let castOpen = false;          // is the list of characters under a conversation unfolded?
  let formScene = null;        // the scene the form was last built for

  const OPS = [['is', 'is'], ['isnt', 'is not'], ['gt', 'is more than'], ['lt', 'is less than'],
               ['gte', 'is at least'], ['lte', 'is at most']];
  const ITEM_OPS = [['has', 'is being carried'], ['hasnt', 'is not being carried'],
                    ['found', 'has been picked up'], ['notfound', 'has not been picked up yet']];
  const ACTIONS = {
    goto:    'Go to a scene',
    give:    'Give the player an item',
    take:    'Take an item away',
    talk:    'Have a conversation',
    message: 'Show a message',
    set:     'Change a variable',
    moment:  'Jump to another moment',
    sound:   'Play a sound',
    next:    'Show the next picture',
    if:      'If… otherwise… (check something first)',
    close:   'Close the close-up',
  };
  const TRANSITIONS = [['cut', 'Cut (instant)'], ['fade', 'Fade through black'], ['cross', 'Crossfade']];

  function init() {
    root = document.getElementById('inspector');
    root.addEventListener('keydown',   () => { byKeyboard = true; });
    root.addEventListener('mousedown', () => { byKeyboard = false; });
    store().on(kind => {
      if (kind === 'select' || kind === 'structure' || kind === 'reset' || kind === 'load') render();
      else if (kind === 'edit') syncPosition();
    });
  }

  function render() {
    const st = store();
    if (!st.game) return;
    const scroll = root.scrollTop;
    const scene = st.scene(st.selected);
    const hotspot = st.hotspot(st.selectedHotspot);

    // Rebuilding the form throws away keyboard focus. When someone is working through
    // the form with the keyboard, put focus back on the control in the same position.
    const controls = () => [...root.querySelectorAll('input, select, button')];
    const active = document.activeElement;
    const at = byKeyboard && root.contains(active) ? controls().indexOf(active) : -1;

    positionInputs = null;
    if (formScene !== st.selected) { cluePage = null; clueId = null; formScene = st.selected; }
    root.innerHTML = '';
    const form = (
      hotspot ? (scene.type === 'panels' ? panelForm(scene, hotspot) : scene.type === 'puzzle' ? slotForm(scene, hotspot) : hotspotForm(scene, hotspot))
      : !scene ? projectForm()
      : scene.type === 'hotspots' ? placeForm(scene)
      : scene.type === 'closeup' ? closeupForm(scene)
      : scene.type === 'puzzle' ? puzzleForm(scene)
      : scene.type === 'deduction' ? deductionForm(scene)
      : scene.type === 'logic' ? logicForm(scene)
      : scene.type === 'gallery' ? wallForm(scene)
      : scene.type === 'panels' ? panelsForm(scene)
      : sceneForm(scene));
    if (scene && !hotspot) form.push(frameSection(scene));
    root.append(...form.filter(part => part != null && part !== false));   // append() would print a null as the word "null"
    root.scrollTop = scroll;

    const again = at >= 0 ? controls()[at] : null;
    if (again && again.tagName === active.tagName) again.focus();
  }

  function syncPosition() {
    const hs = store().hotspot(store().selectedHotspot);
    if (!hs || !positionInputs) return;
    Object.entries(positionInputs).forEach(([k, input]) => {
      if (input !== document.activeElement) input.value = hs[k];
    });
  }

  // ── Small DOM helpers ────────────────────────────────────────
  function h(tag, props, ...children) {
    const e = document.createElement(tag);
    Object.entries(props || {}).forEach(([k, v]) => {
      if (k === 'class') e.className = v;
      else if (k.startsWith('on')) e.addEventListener(k.slice(2), v);
      else if (v === true) e.setAttribute(k, '');
      else if (v !== false && v != null) e.setAttribute(k, v);
    });
    children.flat().forEach(c => { if (c != null && c !== false) e.append(c); });
    return e;
  }

  const section = (title, ...children) => h('section', { class: 'group' }, h('h3', null, title), ...children);
  const row     = (label, ...children) => h('label', { class: 'row' }, h('span', { class: 'row-label' }, label), ...children);
  const hint    = text => h('p', { class: 'hint' }, text);

  /** Text box. Updates the preview as you type; adds one undo step when you leave the field. */
  function textInput(value, set, props) {
    const { vars, ...rest } = props || {};
    const box = h('input', Object.assign({
      type: 'text', value: value == null ? '' : value,
      oninput:  e => { set(e.target.value); store().touch('edit'); },
      onchange: () => store().commit('edit'),
    }, rest));
    return vars ? withVars(box) : box;
  }

  /**
   * Writing that players read can show variables: a box with { vars: true } gets a button that puts
   * "{name}" in at the cursor. The player fills in the value.
   */
  function withVars(box) {
    const button = h('button', { type: 'button', class: 'var-button', title: 'Show a variable here', 'aria-label': 'Insert a variable' }, '{x}');
    button.addEventListener('mousedown', e => e.preventDefault());   // keep the cursor where it is in the box
    button.addEventListener('click', e => { e.preventDefault(); varMenu(button, box); });
    return h('div', { class: 'with-vars' + (box.tagName === 'TEXTAREA' ? ' tall' : '') }, box, button);
  }

  function varMenu(button, box) {
    const open = document.querySelector('.var-menu');
    if (open) { open.remove(); if (open.owner === button) return; }
    const vars = store().game.variables;
    const menu = h('div', { class: 'var-menu', role: 'menu' },
      vars.length ? h('div', { class: 'var-menu-head' }, 'Show the value of…') : null,
      vars.map(v => h('button', { type: 'button', role: 'menuitem', onclick: () => put(v.name) }, v.name || '(no name)')),
      vars.some(v => store().varKey(v.name) === 'scene') ? null
        : h('button', { type: 'button', role: 'menuitem', class: 'builtin', title: 'Its “name players see”, or its own name', onclick: () => put('scene') }, 'scene  (this scene’s name)'),
      h('p', { class: 'hint' }, vars.length
        ? 'Players see what it is at that moment: “There are {days left} days left” becomes “There are 3 days left”. Yes/no ones show as “yes” or “no”.'
        : 'There are no variables yet. Add them in Project settings (click empty space on the map), then show them in any text players read.'));
    menu.owner = button;
    const r = button.getBoundingClientRect();
    Object.assign(menu.style, { top: r.bottom + 4 + 'px', right: Math.max(8, innerWidth - r.right) + 'px' });
    document.body.appendChild(menu);
    const first = menu.querySelector('button');
    if (first) first.focus();
    const close = () => { menu.remove(); removeEventListener('mousedown', away, true); removeEventListener('keydown', esc, true); };
    const away = e => { if (!menu.contains(e.target) && e.target !== button) close(); };
    const esc = e => { if (e.key === 'Escape') { e.stopPropagation(); close(); box.focus(); } };
    addEventListener('mousedown', away, true);
    addEventListener('keydown', esc, true);
    function put(name) {
      close();
      box.focus();
      const from = box.selectionStart == null ? box.value.length : box.selectionStart;
      const to = box.selectionEnd == null ? from : box.selectionEnd;
      box.setRangeText('{' + name.trim() + '}', from, to, 'end');
      box.dispatchEvent(new Event('input', { bubbles: true }));
      box.dispatchEvent(new Event('change', { bubbles: true }));
    }
  }

  /** A box for several lines of writing, as tall as what's in it. */
  function textArea(value, set, props) {
    const { vars, ...rest } = props || {};
    props = rest;
    const fit = e => { e.style.height = 'auto'; if (e.scrollHeight) e.style.height = e.scrollHeight + 2 + 'px'; };
    const box = h('textarea', Object.assign({
      rows: 1,
      oninput:  e => { fit(e.target); set(e.target.value); store().touch('edit'); },
      onchange: () => store().commit('edit'),
    }, props));
    box.value = value || '';
    requestAnimationFrame(() => fit(box));
    return vars ? withVars(box) : box;
  }

  function numberInput(value, set, props) {
    return h('input', Object.assign({
      type: 'number', value,
      oninput:  e => { set(Number(e.target.value) || 0); store().touch('edit'); },
      onchange: () => store().commit('edit'),
    }, props));
  }

  function slider(value, min, max, step, set) {
    return h('input', {
      type: 'range', min, max, step, value,
      oninput:  e => { set(Number(e.target.value)); store().touch('edit'); },
      onchange: () => store().commit('edit'),
    });
  }

  function colour(value, set) {
    return h('input', {
      type: 'color', value,
      oninput:  e => { set(e.target.value); store().touch('edit'); },
      onchange: () => store().commit('edit'),
    });
  }

  /** Dropdown. `kind` is 'structure' when the choice changes which fields are shown. */
  function select(options, value, set, kind, props) {
    const s = h('select', Object.assign({
      onchange: e => { set(e.target.value); store().commit(kind || 'edit'); },
    }, props), options.map(([v, label]) => h('option', { value: v }, label)));
    s.value = value;
    return s;
  }

  function checkbox(label, value, set, kind) {
    return h('label', { class: 'check' },
      h('input', { type: 'checkbox', checked: !!value, onchange: e => { set(e.target.checked); store().commit(kind || 'edit'); } }),
      label);
  }

  function segmented(options, value, set) {
    return h('div', { class: 'segmented' }, options.map(([v, label]) =>
      h('button', { class: v === value ? 'on' : '', onclick: () => { set(v); store().commit('structure'); } }, label)));
  }

  const iconButton = (label, title, onclick) => h('button', { class: 'icon', title, onclick }, label);

  /** ↑ ↓ × buttons for an entry in a list. */
  function listButtons(list, i, removeTitle) {
    return [
      iconButton('↑', 'Move up', () => move(list, i, -1)),
      iconButton('↓', 'Move down', () => move(list, i, 1)),
      iconButton('×', removeTitle, () => { list.splice(i, 1); store().commit('structure'); }),
    ];
  }

  function move(list, i, delta) {
    const j = i + delta;
    if (j < 0 || j >= list.length) return;
    [list[i], list[j]] = [list[j], list[i]];
    store().commit('structure');
  }

  /** "Go to" dropdown listing every scene, plus a shortcut to make a new one. */
  function sceneSelect(from, value, set) {
    const st = store();
    const options = [['', '— nowhere yet —']]
      .concat(st.game.scenes.map(s => [s.id, s.name]))
      .concat([['__new', '＋ New scene…']]);
    const s = h('select', {
      class: value ? '' : 'unset',
      onchange: e => {
        let v = e.target.value;
        if (v === '__new') {
          const G = window.Studio.graph;
          v = st.addScene(from.x + G.NODE_W + 120, from.y + from.choices.length * 40).id;
        }
        set(v);
        st.commit('structure');
      },
    }, options.map(([v, label]) => h('option', { value: v }, label)));
    s.value = value || '';
    return s;
  }

  /** Item dropdown. "New item" borrows the name and picture of whatever it's being made from. */
  function itemSelect(value, set, defaults) {
    const st = store();
    const options = [['', '— choose an item —']]
      .concat(st.game.items.map(i => [i.id, i.name]))
      .concat([['__new', '＋ New item…']]);
    const s = h('select', {
      class: value ? '' : 'unset',
      onchange: e => {
        let v = e.target.value;
        if (v === '__new') {
          v = st.addItem(defaults && defaults.name, defaults && defaults.image).id;
          window.Studio.app.toast('Item created. Change its name, picture and description in Project settings.');
        }
        set(v);
        st.commit('structure');
      },
    }, options.map(([v, label]) => h('option', { value: v }, label)));
    s.value = value || '';
    return s;
  }

  function filePicker(kind, file, set, opts) {
    const st = store();
    const o = opts || {};
    const what = kind === 'audio' ? 'sound' : kind === 'image' ? 'picture' : kind === 'subtitles' ? 'subtitles' : kind;
    const name = file ? file.split('/').pop() : '';
    return h('div', { class: 'file' },
      h('span', { class: 'file-name' + (file || o.optional ? '' : ' empty'), title: file }, name || o.empty || `No ${what} chosen`),
      h('button', {
        onclick: async () => {
          const picked = await window.studio.chooseMedia(st.dir, kind);
          if (!picked) return;
          await set(picked);
          st.commit('structure');
        },
      }, file ? 'Change…' : 'Choose…'),
      file && o.optional ? iconButton('×', 'Remove', () => { set(''); st.commit('structure'); }) : null);
  }

  /** Value field that matches a variable's type. */
  function valueInput(variable, value, set) {
    if (variable && variable.type === 'flag') {
      return select([['true', 'yes'], ['false', 'no']], String(value === true || value === 'true'), v => set(v === 'true'));
    }
    if (variable && variable.type === 'number') return numberInput(Number(value) || 0, set, { class: 'small' });
    return textInput(value, set, { class: 'small', placeholder: 'value' });
  }

  const variableOptions = () => store().game.variables.map(v => [v.id, v.name]);
  const variable = id => store().game.variables.find(v => v.id === id);

  // ── Conditions ───────────────────────────────────────────────
  // Shared by choices, actions and hotspots: anything with a `.condition`.
  function conditionEditor(holder, label, addLabel) {
    const st = store();
    const g = st.game;
    const cond = holder.condition;
    const subjectFor = key => {
      const id = key.slice(2);
      if (key[0] === 'i') return { item: id, op: 'has' };
      return { variable: id, op: 'is', value: variable(id).value };
    };

    if (!cond) {
      if (!g.variables.length && !g.items.length) return null;
      return h('button', { class: 'link', onclick: () => {
        holder.condition = subjectFor(g.variables.length ? 'v:' + g.variables[0].id : 'i:' + g.items[0].id);
        st.commit('structure');
      } }, addLabel || '+ Only if…');
    }

    const subjects = g.variables.map(v => ['v:' + v.id, v.name]).concat(g.items.map(i => ['i:' + i.id, 'item: ' + i.name]));
    const v = variable(cond.variable);
    return h('div', { class: 'cond' },
      h('span', { class: 'row-label' }, label || 'Only if'),
      select(subjects, cond.item ? 'i:' + cond.item : 'v:' + cond.variable, key => { holder.condition = subjectFor(key); }, 'structure'),
      cond.item
        ? select(ITEM_OPS, cond.op, val => { cond.op = val; }, 'edit', { class: 'span2' })
        : select(v && v.type !== 'number' ? OPS.slice(0, 2) : OPS, cond.op, val => { cond.op = val; }),
      cond.item ? null : valueInput(v, cond.value, val => { cond.value = val; }),
      iconButton('×', 'Remove this condition', () => { holder.condition = null; st.commit('structure'); }));
  }

  // ── Actions ──────────────────────────────────────────────────
  // Shared by "when this scene starts" and a hotspot's "when clicked".
  function actionList(scene, list, types, defaults) {
    const st = store();
    const cards = list.map((a, i) => h('div', { class: 'card action' },
      h('div', { class: 'card-row' },
        select(types.map(t => [t, ACTIONS[t]]), a.type, type => {
          list[i] = Object.assign(st.emptyAction(type), { id: a.id, condition: a.condition });
        }, 'structure'),
        ...listButtons(list, i, 'Remove this action')),
      ...actionFields(scene, a, defaults, types),
      a.type === 'if' ? null : conditionEditor(a)));

    const add = h('select', { class: 'add', onchange: e => {
      list.push(st.emptyAction(e.target.value));
      st.commit('structure');
    } }, h('option', { value: '' }, '+ Add an action…'), types.map(t => h('option', { value: t }, ACTIONS[t])));

    return [...cards, add];
  }

  function actionFields(scene, a, defaults, types) {
    const st = store();
    switch (a.type) {
      case 'if': {
        const test = conditionEditor({ get condition() { return a.test; }, set condition(v) { a.test = v; } }, 'If', '+ Choose what to check…');
        return [
          test || hint('Make a variable or an item first, so there’s something to check.'),
          h('div', { class: 'branch' }, h('span', { class: 'branch-label' }, 'Then'), ...actionList(scene, a.then, types, defaults)),
          h('div', { class: 'branch' }, h('span', { class: 'branch-label' }, 'Otherwise'), ...actionList(scene, a.else, types, defaults)),
        ];
      }
      case 'goto':
        return [row('Scene', sceneSelect(scene, a.target, v => { a.target = v; }))];
      case 'moment':
        return [row('Moment', select([['', '— choose a moment —']].concat(scene.moments.map((m, i) => [m.id, momentName(m, i)])), a.moment || '', v => { a.moment = v; }, 'structure'))];
      case 'give':
        return [
          row('Item', itemSelect(a.item, v => { a.item = v; }, defaults)),
          textInput(a.already, v => { a.already = v; }, { placeholder: 'What to say if they already took it (optional)', vars: true }),
        ];
      case 'take':
        return [row('Item', itemSelect(a.item, v => { a.item = v; }, defaults))];
      case 'message':
        return [textInput(a.text, v => { a.text = v; }, { placeholder: 'What the player is told', vars: true })];
      case 'talk':
        return conversation(a.id, a.lines);
      case 'sound':
        return [filePicker('audio', a.file, v => { a.file = v; })];
      case 'next':
      case 'close':
        return [];
      default: {
        if (!st.game.variables.length) return [hint('There are no variables yet. Create one in Project settings.')];
        const v = variable(a.variable);
        const ops = v && v.type === 'number' ? [['set', 'set to'], ['add', 'add'], ['subtract', 'subtract']] : [['set', 'set to']];
        return [h('div', { class: 'cond three' },
          select(variableOptions(), a.variable, val => { a.variable = val; a.op = 'set'; a.value = variable(val).value; }, 'structure'),
          select(ops, a.op, val => { a.op = val; }),
          valueInput(v, a.value, val => { a.value = val; }))];
      }
    }
  }

  // ── Conversations ────────────────────────────────────────────
  /** Who says a line: a character, the narrator, or someone new. */
  function characterSelect(line) {
    const st = store();
    const options = [['', 'Narrator (no name)']]
      .concat(st.game.characters.map(c => [c.id, c.name || 'No name']))
      .concat([['__new', '＋ New character…']]);
    return select(options, line.character, v => {
      if (v === '__new') { v = st.addCharacter().id; castOpen = true; }
      line.character = v;
    }, 'structure', { class: 'speaker' });
  }

  const placeOptions = usual => [['', usual]].concat(store().PLACES);

  /** The cards for setting up characters: shown under conversations and in Project settings. */
  function characterCards() {
    const st = store();
    return [
      ...st.game.characters.map(c => h('div', { class: 'card item' },
        h('div', { class: 'card-row' },
          textInput(c.name, v => { c.name = v; }, { placeholder: 'Name' }),
          h('span', { title: 'The colour of their name' }, colour(c.color || '#ffffff', v => { c.color = v; })),
          iconButton('×', 'Delete this character (their lines stay, as the narrator’s)', () => { st.deleteCharacter(c.id); st.commit('structure'); })),
        row('Portrait', filePicker('image', c.image, v => { c.image = v; }, { optional: true, empty: 'None' })),
        row('It goes', select([['left', 'left of their words'], ['right', 'right of their words']], c.side, v => { c.side = v; })),
        row('Box', select(placeOptions('in the usual place'), c.place, v => { c.place = v; })))),
      h('button', { class: 'add', onclick: () => { st.addCharacter(); castOpen = true; st.commit('structure'); } }, '+ Add character'),
    ];
  }

  /**
   * A conversation: its lines as cards, or all of it as a script. `id` is anything that stays the same
   * for this conversation, so it's remembered which way it's being written.
   */
  function conversation(id, lines) {
    const st = store();
    const asScript = scripts.has(id);
    const way = h('div', { class: 'segmented' }, [[false, 'Line by line'], [true, 'As a script']].map(([on, label]) =>
      h('button', { class: on === asScript ? 'on' : '', onclick: () => { if (on) scripts.add(id); else scripts.delete(id); render(); } }, label)));

    let body;
    if (asScript) {
      body = [
        textArea(st.toScript(lines), () => {}, {
          class: 'script', rows: 8, vars: true, placeholder: 'Anna: Did you hear that?\nBen: Hear what?\nThe lights go out.',
          // Read when you leave the box rather than at every key, so half-typed names don't become characters
          onchange: e => {
            const made = st.fromScript(lines, e.target.value);
            st.commit('edit');
            if (made.length) window.Studio.app.toast(`New character${made.length === 1 ? '' : 's'}: ${made.join(', ')}. Add a portrait under “Characters”.`);
          },
        }),
        hint('One line each: a name, a colon, then what they say. Without a name, it’s the narrator. You can paste a script in. Start a row with a space to carry on the line above.'),
      ];
    } else {
      body = [
        ...lines.map((l, i) => {
          const more = opened.has(l.id);
          const extras = [l.image, l.place, l.sound].filter(Boolean).length;
          return h('div', { class: 'card line', 'data-line': l.id },
            h('div', { class: 'card-row' }, characterSelect(l), ...listButtons(lines, i, 'Remove this line')),
            textArea(l.text, v => { l.text = v; }, { placeholder: l.character ? 'What they say' : 'What the narrator says', vars: true }),
            more ? h('div', { class: 'row' }, h('span', { class: 'row-label' }, 'Portrait'),
              filePicker('image', l.image, v => { l.image = v; }, { optional: true, empty: 'Their usual one' })) : null,
            more ? h('div', { class: 'row' }, h('span', { class: 'row-label' }, 'Voice'),
              filePicker('audio', l.sound, v => { l.sound = v; }, { optional: true, empty: 'None' })) : null,
            more ? row('Box', select(placeOptions('in their usual place'), l.place, v => { l.place = v; })) : null,
            h('div', { class: 'line-foot' },
              conditionEditor(l, 'Only say if', '+ Only say it if…'),
              h('button', { class: 'link', onclick: () => { if (more) opened.delete(l.id); else opened.add(l.id); render(); } },
                more ? 'Less' : 'Portrait, voice, place' + (extras ? ` (${extras})` : '') + '…')));
        }),
        h('button', { class: 'add', onclick: () => {
          // Two people usually take turns, so guess whoever spoke the time before last
          const n = lines.length;
          const who = n > 1 ? lines[n - 2].character : n ? lines[0].character : (st.game.characters[0] || {}).id;
          const line = st.emptyLine(who);
          lines.push(line);
          st.commit('structure');
          const box = root.querySelector(`[data-line="${line.id}"] textarea`);
          if (box) box.focus();
        } }, '+ Add line'),
      ];
    }

    const cast = h('details', { class: 'cast', open: castOpen },
      h('summary', { onclick: e => { e.preventDefault(); castOpen = !castOpen; render(); } }, `Characters (${st.game.characters.length})`),
      castOpen ? characterCards() : null);
    return [way, ...body, cast];
  }

  function dialogueSection(s) {
    const d = s.dialogue;
    const st = store();
    if (!d.lines.length && !scripts.has(s.id)) {
      return section('Conversation',
        h('div', { class: 'card-row' },
          h('button', { class: 'add', onclick: () => {
            d.lines.push(st.emptyLine((st.game.characters[0] || {}).id));
            st.commit('structure');
          } }, '+ Add a conversation'),
          h('button', { class: 'add', onclick: () => { scripts.add(s.id); render(); } }, '+ Write or paste a script')),
        hint(s.type === 'hotspots'
          ? 'People talking when the player arrives. For someone they can click to talk to, give a hotspot the action “Have a conversation”.'
          : 'People talking over the scene, with their names and portraits. The player clicks to move on.'));
    }
    const video = s.media.type === 'video';
    const playsOnce = s.type === 'video' && video && !s.media.loop;
    const timing = [['start', 'when the scene starts'], ['time', 'after a number of seconds']];
    if (playsOnce) timing.push(['end', 'when the video ends']);
    const at = timing.some(([v]) => v === d.at) ? d.at : 'start';
    return section('Conversation',
      row('It starts', select(timing, at, v => { d.at = v; }, 'structure')),
      at === 'time' ? row('Seconds', numberInput(d.seconds, v => { d.seconds = Math.max(0, v); }, { min: 0, step: 0.5, class: 'small' })) : null,
      video && at !== 'end' ? checkbox('Pause the video while they talk', d.pause, v => { d.pause = v; }) : null,
      checkbox('Only the first time the player comes here', d.once, v => { d.once = v; }),
      ...conversation(s.id, d.lines),
      s.type === 'video' ? hint('Choices, and going on to another scene when the video ends, wait until the conversation is over.') : null);
  }

  // ── Sections shared by both scene types ──────────────────────
  function head(s, label) {
    const st = store();
    const problems = st.problems(s);
    return [
      h('div', { class: 'inspector-head' },
        h('span', { class: 'eyebrow' }, label),
        st.game.startScene === s.id
          ? h('span', { class: 'tag' }, 'Start scene')
          : h('button', { class: 'link', onclick: () => { st.game.startScene = s.id; st.commit('structure'); } }, 'Make start scene')),
      textInput(s.name, v => { s.name = v; }, { class: 'title-input', placeholder: 'Scene name' }),
      problems.length ? h('ul', { class: 'problems' }, problems.map(p => h('li', null, p))) : null,
    ];
  }

  function foot(s) {
    return h('div', { class: 'inspector-foot' },
      h('button', { onclick: () => window.Studio.graph.duplicate(s.id) }, 'Duplicate scene'),
      h('button', { class: 'danger', onclick: () => window.Studio.graph.removeScene(s.id) }, 'Delete scene'));
  }

  const fillCheck = m => checkbox('Fill the screen (crops the edges)', m.fit === 'cover', v => { m.fit = v ? 'cover' : 'contain'; });

  function musicSection(s) {
    const mu = s.music;
    return section('Music',
      select([['continue', 'Keep playing whatever is already on'], ['play', 'Play a track'], ['stop', 'Stop the music']],
        mu.action, v => { mu.action = v; }, 'structure'),
      mu.action === 'play' ? filePicker('audio', mu.file, v => { mu.file = v; }) : null,
      mu.action === 'play' ? h('div', { class: 'checks' }, checkbox('Loop', mu.loop, v => { mu.loop = v; })) : null,
      mu.action === 'play' ? row('Volume', slider(mu.volume, 0, 1, 0.05, v => { mu.volume = v; })) : null);
  }

  function transitionRows(tr, isScene) {
    const options = isScene ? [['default', 'The project’s usual way']].concat(TRANSITIONS) : TRANSITIONS;
    const timed = tr.type === 'fade' || tr.type === 'cross';
    return [
      select(options, tr.type, v => { tr.type = v; }, 'structure'),
      timed ? row('Seconds', numberInput(tr.seconds, v => { tr.seconds = Math.max(0, v); }, { min: 0, max: 10, step: 0.1, class: 'small' })) : null,
    ];
  }

  const arrivingSection = s => section('How this scene appears', ...transitionRows(s.transition, true));

  function inventorySection(s) {
    const st = store();
    return section('Inventory',
      checkbox('Show the inventory button in this scene', s.inventory !== false, v => { s.inventory = v; }),
      st.game.items.length ? null : hint('The button appears once the game has at least one item. Items are made in Project settings, or from a hotspot’s “Give the player an item” action.'));
  }

  /** "Using items here": what happens when the player picks an item from their inventory in this scene. */
  function usesSection(s) {
    const st = store();
    const types = s.type === 'closeup'
      ? ['next', 'close', 'take', 'give', 'message', 'talk', 'set', 'sound', 'goto', 'if']
      : ['take', 'give', 'message', 'talk', 'set', 'sound', 'goto', 'if'];
    const rules = s.uses.map((u, i) => h('div', { class: 'card rule' },
      h('div', { class: 'card-row' },
        itemSelect(u.item, v => { u.item = v; }),
        iconButton('×', 'Remove this rule', () => { s.uses.splice(i, 1); st.commit('structure'); })),
      ...actionList(s, u.actions, types)));
    return section('Using items here',
      ...rules,
      h('button', { class: 'add', onclick: () => {
        s.uses.push({ id: st.uid('use'), item: st.game.items[0] ? st.game.items[0].id : '', actions: [] });
        st.commit('structure');
      } }, '+ When the player uses an item…'),
      hint('The player opens their inventory and clicks an item. If there’s a rule for that item here, it happens instead of the item’s usual close-up or description.'));
  }

  const startSection = s => section('When this scene starts',
    ...actionList(s, s.actions, ['set', 'give', 'take', 'message', 'sound', 'if']));

  // ── Video scene ──────────────────────────────────────────────
  function sceneForm(s) {
    return [
      ...head(s, 'Video scene'),
      mediaSection(s),
      dialogueSection(s),
      choicesSection(s),
      timerSection(s),
      musicSection(s),
      startSection(s),
      arrivingSection(s),
      foot(s),
    ];
  }

  /** Load a subtitles file into the scene. The lines are kept in the project, so exports need no extra files. */
  async function loadSubtitles(s, file) {
    const st = store();
    s.subtitles.file = file;
    s.subtitles.cues = [];
    if (!file) return;
    try {
      s.subtitles.cues = st.parseSubtitles(await window.studio.readText(st.dir, file));
      if (!s.subtitles.cues.length) window.Studio.app.toast('No subtitles were found in that file. Is it an .srt or .vtt?');
    } catch (e) {
      window.Studio.app.toast('That subtitles file couldn’t be read.');
    }
  }

  function subtitleRows(s) {
    const sub = s.subtitles;
    const n = sub.cues.length;
    return [
      h('div', { class: 'row' }, h('span', { class: 'row-label' }, 'Subtitles'),
        filePicker('subtitles', sub.file, v => loadSubtitles(s, v), { optional: true, empty: 'None' })),
      sub.file ? h('div', { class: 'row' }, h('span', { class: 'row-label' }),
        h('span', { class: 'hint' }, `${n} line${n === 1 ? '' : 's'}`),
        h('button', { class: 'link', title: 'Read the file again after changing it', onclick: async () => {
          await loadSubtitles(s, sub.file);
          store().commit('structure');
        } }, 'Reload')) : null,
    ];
  }

  function mediaSection(s) {
    const m = s.media;
    const parts = [
      segmented([['video', 'Video'], ['image', 'Image'], ['none', 'Nothing']], m.type, v => {
        if (v !== m.type) m.file = '';
        m.type = v;
      }),
    ];
    if (m.type !== 'none') parts.push(filePicker(m.type, m.file, v => { m.file = v; }));
    if (m.type === 'video') parts.push(...subtitleRows(s));
    if (m.type === 'video') {
      parts.push(h('div', { class: 'checks' },
        checkbox('Loop', m.loop, v => { m.loop = v; }, 'structure'),
        checkbox('Silent', m.muted, v => { m.muted = v; })));
    }
    if (m.type !== 'none') parts.push(fillCheck(m));
    if (m.type === 'video' && !m.loop) {
      const e = s.whenEnds;
      parts.push(row('When it ends',
        select([['stay', 'hold on the last frame'], ['goto', 'go to another scene']], e.action, v => { e.action = v; }, 'structure')));
      if (e.action === 'goto') parts.push(row('Go to', sceneSelect(s, e.target, v => { e.target = v; })));
    }
    return section('On screen', ...parts);
  }

  function choicesSection(s) {
    const st = store();
    const show = s.showChoices;
    const playsOnce = s.media.type === 'video' && !s.media.loop;
    const timing = [['start', 'straight away'], ['time', 'after a number of seconds']];
    if (playsOnce) timing.push(['end', 'when the video ends']);
    const at = timing.some(([v]) => v === show.at) ? show.at : 'start';
    const panels = s.type === 'panels';   // always after the last moment

    const list = s.choices.map((c, i) => h('div', { class: 'card' },
      h('div', { class: 'card-row' },
        textInput(c.label, val => { c.label = val; }, { placeholder: 'What the button says', vars: true }),
        ...listButtons(s.choices, i, 'Remove this choice')),
      row('Goes to', sceneSelect(s, c.target, val => { c.target = val; })),
      conditionEditor(c, 'Only show if', '+ Only show if…')));

    return section('Choices',
      panels ? hint('They appear at the last moment, once any conversation in it is over.') : row('Show them', select(timing, at, v => { show.at = v; }, 'structure')),
      at === 'time' && !panels ? row('Seconds', numberInput(show.seconds, v => { show.seconds = v; }, { min: 0, step: 0.5, class: 'small' })) : null,
      playsOnce && at !== 'end' && !panels
        ? row('When clicked', select([['now', 'go straight away'], ['end', 'let the video finish first']], s.choiceMode, v => { s.choiceMode = v; }))
        : null,
      ...list,
      h('button', { class: 'add', onclick: () => { st.addChoice(s); st.commit('structure'); } }, '+ Add choice'),
      s.choices.length ? null : hint('Tip: drag the + handle on a scene in the map to link it to another scene.'));
  }

  function timerSection(s) {
    const t = s.timer;
    return section('Countdown',
      checkbox('Give the player a time limit', t.enabled, v => { t.enabled = v; }, 'structure'),
      t.enabled ? row('Seconds', numberInput(t.seconds, v => { t.seconds = v; }, { min: 1, step: 1, class: 'small' })) : null,
      t.enabled ? row('If time runs out', sceneSelect(s, t.target, v => { t.target = v; })) : null,
      t.enabled ? hint('The countdown starts when the choices appear.') : null);
  }

  // ── Point-and-click scene ────────────────────────────────────
  function placeForm(s) {
    const st = store();
    const m = s.media;
    const stage = window.Studio.stage;

    const hotspots = s.hotspots.map((hs, i) => h('div', { class: 'card-row' },
      h('button', { class: 'list-name', onclick: () => { st.setView('stage'); st.selectHotspot(hs.id); } }, (hs.name || 'Hotspot') + (hs.scenery ? ' (scenery)' : '')),
      ...listButtons(s.hotspots, i, 'Delete this hotspot')));

    return [
      ...head(s, 'Point-and-click scene'),

      st.view === 'stage' ? null
        : h('button', { class: 'primary wide', onclick: () => st.setView('stage') }, 'Arrange this scene'),

      section('Background',
        segmented([['image', 'Picture'], ['video', 'Looping video']], m.type === 'video' ? 'video' : 'image', v => {
          if (v !== m.type) m.file = '';
          m.type = v;
        }),
        filePicker(m.type === 'video' ? 'video' : 'image', m.file, v => { m.file = v; }),
        m.type === 'video' ? h('div', { class: 'checks' }, checkbox('Silent', m.muted, v => { m.muted = v; })) : null,
        fillCheck(m)),

      section('Hotspots',
        ...hotspots,
        h('div', { class: 'card-row' },
          h('button', { class: 'add', onclick: () => stage.choosePicture(s) }, '+ Picture or video…'),
          h('button', { class: 'add', onclick: () => stage.addArea(s) }, '+ Clickable area')),
        hint('A hotspot is something the player can click: a picture or short video laid over the background, or an invisible area. Moving things that are just scenery, like a fan, can be hotspots too: tick “Just scenery”. Later hotspots sit on top of earlier ones.')),

      dialogueSection(s),
      inventorySection(s),
      usesSection(s),
      musicSection(s),
      startSection(s),
      arrivingSection(s),
      foot(s),
    ];
  }

  /** A condition held in a list: clearing it removes it from the list. */
  const listCondition = (list, i) => ({
    get condition() { return list[i]; },
    set condition(v) { if (v) list[i] = v; else list.splice(i, 1); },
  });

  /** Variable picker limited to one type, with a shortcut to make a new one. */
  function variableSelect(value, set, type, newName) {
    const st = store();
    const options = [['', '— don’t —']]
      .concat(st.game.variables.filter(v => v.type === type).map(v => [v.id, v.name]))
      .concat([['__new', '＋ New variable…']]);
    const s = h('select', { onchange: e => {
      let v = e.target.value;
      if (v === '__new') v = st.addVariable(newName, type).id;
      set(v);
      st.commit('structure');
    } }, options.map(([v, label]) => h('option', { value: v }, label)));
    s.value = value || '';
    return s;
  }

  function backgroundSection(s) {
    const m = s.media;
    return section('Background',
      segmented([['image', 'Picture'], ['video', 'Looping video'], ['none', 'Nothing']], m.type, v => {
        if (v !== m.type) m.file = '';
        m.type = v;
      }),
      m.type !== 'none' ? filePicker(m.type, m.file, v => { m.file = v; }) : null,
      m.type === 'video' ? h('div', { class: 'checks' }, checkbox('Silent', m.muted, v => { m.muted = v; })) : null,
      m.type !== 'none' ? fillCheck(m) : null);
  }

  // ── Questions (deduction) ────────────────────────────────────
  function deductionForm(s) {
    const st = store();
    const end = s.end;

    const questions = s.questions.map((q, i) => h('div', { class: 'card question' },
      h('div', { class: 'card-row' },
        h('span', { class: 'card-title' }, `Question ${i + 1}`),
        ...listButtons(s.questions, i, 'Remove this question')),
      textInput(q.text, v => { q.text = v; }, { placeholder: 'What the player is asked', vars: true }),
      ...q.answers.map((a, j) => h('div', { class: 'answer' },
        h('div', { class: 'card-row' },
          textInput(a.label, v => { a.label = v; }, { placeholder: 'An answer' }),
          h('label', { class: 'check right', title: 'Tick the right answer(s)' },
            h('input', { type: 'checkbox', checked: !!a.correct, onchange: e => { a.correct = e.target.checked; st.commit('edit'); } }),
            'right'),
          iconButton('×', 'Remove this answer', () => { q.answers.splice(j, 1); st.commit('structure'); })),
        conditionEditor(a, 'Only show if', '+ Only show if…'))),
      h('button', { class: 'add', onclick: () => {
        q.answers.push({ id: st.uid('answer'), label: '', correct: false, condition: null });
        st.commit('structure');
      } }, '+ Add answer'),
      row('Remember it in', variableSelect(q.variable, v => { q.variable = v; }, 'text', 'answer' + (i + 1)))));

    return [
      ...head(s, 'Questions'),
      hint('The player answers each question in turn, then sees what they chose. Answers can be remembered in variables, and the right ones counted.'),
      backgroundSection(s),
      section('Questions',
        ...questions,
        h('button', { class: 'add', onclick: () => {
          const answer = () => ({ id: st.uid('answer'), label: '', correct: false, condition: null });
          s.questions.push({ id: st.uid('question'), text: '', variable: '', answers: [answer(), answer()] });
          st.commit('structure');
        } }, '+ Add question')),
      section('After the last question',
        checkbox('Show their answers and ask if they’re sure', end.confirm, v => { end.confirm = v; }, 'structure'),
        end.confirm ? textInput(end.text, v => { end.text = v; }, { placeholder: 'Are you sure?', vars: true }) : null,
        end.confirm ? row('“Yes” button', textInput(end.confirmLabel, v => { end.confirmLabel = v; })) : null,
        end.confirm ? row('“No” button', textInput(end.retryLabel, v => { end.retryLabel = v; })) : null,
        end.confirm ? hint('“No” lets them answer all the questions again.') : null,
        row('Count right answers in', variableSelect(end.scoreVar, v => { end.scoreVar = v; }, 'number', 'score')),
        row('Then go to', sceneSelect(s, end.target, v => { end.target = v; })),
        hint('Tip: send them to a Logic scene that checks the score, or the remembered answers, to decide what happens next.')),
      musicSection(s),
      startSection(s),
      arrivingSection(s),
      foot(s),
    ];
  }

  // ── Video wall ───────────────────────────────────────────────
  function wallForm(s) {
    const st = store();
    const w = s.wall;
    const grid = w.layout === 'grid';
    const shapes = [['16 / 9', 'widescreen (16:9)'], ['4 / 3', 'old TV (4:3)'], ['21 / 9', 'cinema (21:9)'], ['1 / 1', 'square'], ['9 / 16', 'phone (9:16)']];
    const count = (value, set, max) => numberInput(value, v => { set(Math.max(1, Math.min(max, Math.round(v)))); }, { min: 1, max, step: 1, class: 'small' });

    const tiles = s.tiles.map((t, i) => h('div', { class: 'card tile' },
      h('div', { class: 'card-row' },
        textInput(t.label, v => { t.label = v; }, { placeholder: 'Label (optional)', vars: true }),
        ...listButtons(s.tiles, i, 'Remove this video')),
      filePicker('video', t.video, v => { t.video = v; }),
      h('div', { class: 'row' }, h('span', { class: 'row-label' }, 'Still picture'),
        filePicker('image', t.poster, v => { t.poster = v; }, { optional: true, empty: 'A frame from the video' })),
      row('Start from (s)', numberInput(t.from || 0, v => { t.from = Math.max(0, v); }, { min: 0, step: 0.5, class: 'small' })),
      grid ? row('Takes up', count(t.cols || 1, v => { t.cols = v; }, w.columns), h('span', { class: 'hint' }, 'columns ×'),
        count(t.rows || 1, v => { t.rows = v; }, w.rows), h('span', { class: 'hint' }, 'rows')) : null,
      h('span', { class: 'branch-label' }, 'When clicked'),
      ...actionList(s, t.actions, ['goto', 'if', 'talk', 'set', 'give', 'message', 'sound'], { name: t.label }),
      conditionEditor(t, 'Only show if', '+ Only show it if…')));

    return [
      ...head(s, 'Video wall'),
      hint('Several videos at once. Each sits still and dimmed until the player points at it, then lights up and plays.'),
      backgroundSection(s),

      section('Layout',
        segmented([['tiles', 'Tiles (like a DVD menu)'], ['grid', 'Grid (fills the screen)']], w.layout, v => { w.layout = v; }),
        grid
          ? row('Grid', count(w.columns, v => { w.columns = v; }, 8), h('span', { class: 'hint' }, 'columns ×'), count(w.rows, v => { w.rows = v; }, 8), h('span', { class: 'hint' }, 'rows'))
          : row('Videos per row', count(w.columns, v => { w.columns = v; }, 8)),
        grid ? null : row('Shape', select(shapes, w.aspect, v => { w.aspect = v; })),
        grid ? null : row('Size', slider(w.size, 30, 100, 1, v => { w.size = v; })),
        row('Space between', slider(w.gap, 0, 80, 1, v => { w.gap = v; })),
        row('Space around', slider(w.padding, 0, 240, 2, v => { w.padding = v; })),
        row('Rounded corners', slider(w.radius, 0, 60, 1, v => { w.radius = v; })),
        checkbox('Crop videos to fill their space', w.fill !== 'fit', v => { w.fill = v ? 'crop' : 'fit'; }),
        hint(grid
          ? 'For two videos side by side across the whole screen: 2 columns × 1 row, no space between or around, and cropping on.'
          : 'Tiles keep their shape and wrap onto a new row when one is full.')),

      section('Until they’re pointed at',
        row('Brightness', slider(w.dim, 0.1, 1, 0.05, v => { w.dim = v; })),
        checkbox('Black and white', w.grey !== false, v => { w.grey = v; }),
        row('Zoom when pointed at', slider(w.zoom, 1, 1.3, 0.01, v => { w.zoom = v; })),
        checkbox('Play sound while pointed at', w.sound, v => { w.sound = v; }),
        checkbox('Show labels', w.labels !== false, v => { w.labels = v; })),

      section('Videos',
        ...tiles,
        h('button', { class: 'add', onclick: async () => {
          const file = await window.studio.chooseMedia(st.dir, 'video');
          if (!file) return;
          s.tiles.push({ id: st.uid('tile'), label: file.split('/').pop().replace(/\.[^.]+$/, ''), video: file, poster: '',
            from: 0, cols: 1, rows: 1, condition: null, actions: [] });
          st.commit('structure');
        } }, '+ Add video…'),
        hint('You can also drop video files onto this scene’s card on the map.')),

      choicesSection(s),
      musicSection(s),
      startSection(s),
      arrivingSection(s),
      foot(s),
    ];
  }

  // ── Panels ───────────────────────────────────────────────────
  const momentName = (m, i) => `${i + 1}. ${m.name || (i ? 'Moment ' + (i + 1) : 'Start')}`;
  const PANEL_ACTIONS = ['moment', 'goto', 'if', 'talk', 'set', 'give', 'take', 'message', 'sound'];

  function panelsForm(s) {
    const st = store();
    const onStage = st.view === 'stage';

    const panels = s.panels.map((p, i) => h('div', { class: 'card-row' },
      h('button', { class: 'list-name', onclick: () => {
        st.setView('stage');
        const at = s.moments[st.moment].places[p.id];
        if (!at || !at.on) st.setMoment(s.moments.findIndex(m => (m.places[p.id] || {}).on));   // go to where it can be seen
        st.selectHotspot(p.id);
      } }, (p.name || 'Panel') + (p.kind === 'text' || p.file ? '' : ' (empty)')),
      iconButton('↑', 'Further back', () => move(s.panels, i, -1)),
      iconButton('↓', 'Further forward', () => move(s.panels, i, 1)),
      iconButton('×', 'Delete this panel', () => { st.deletePanel(s, p.id); st.commit('structure'); })));

    return [
      ...head(s, 'Panels'),
      hint('Videos, pictures and words in boxes, which can appear, move and change size as the scene goes on.'),
      onStage ? null : h('button', { class: 'primary wide', onclick: () => st.setView('stage') }, 'Arrange the panels'),

      section('Moments',
        hint(onStage ? 'Each moment says where the panels are. Pick one, then arrange it on the stage; the panels glide from one moment to the next.'
          : 'Each moment says where the panels are, and what brings it on.'),
        ...s.moments.map((m, i) => momentCard(s, m, i)),
        h('button', { class: 'add', onclick: () => { st.addMoment(s, s.moments.length - 1); st.commit('structure'); st.setMoment(s.moments.length - 1); } }, '+ Add a moment')),

      section('Panels',
        ...panels,
        h('div', { class: 'card-row' },
          h('button', { class: 'add', onclick: () => { st.addPanel(s, 'media'); st.commit('structure'); } }, '+ Video or picture'),
          h('button', { class: 'add', onclick: () => { st.addPanel(s, 'text').text = 'Your words'; st.commit('structure'); } }, '+ Words')),
        hint('Lower ones in the list sit in front. Click one to change it.')),

      backgroundSection(s),
      choicesSection(s),
      timerSection(s),
      musicSection(s),
      startSection(s),
      arrivingSection(s),
      foot(s),
    ];
  }

  /** A moment: its name, and (for the one being arranged) what brings it on and what happens then. */
  function momentCard(s, m, i) {
    const st = store();
    const open = i === st.moment;
    const top = h('div', { class: 'card-row' },
      open ? textInput(m.name, v => { m.name = v; }, { placeholder: momentName({}, i) })
        : h('button', { class: 'list-name', onclick: () => st.setMoment(i) }, momentName(m, i)),
      iconButton('↑', 'Earlier', () => { if (i) { move(s.moments, i, -1); st.setMoment(i - 1); } }),
      iconButton('↓', 'Later', () => { if (i < s.moments.length - 1) { move(s.moments, i, 1); st.setMoment(i + 1); } }),
      s.moments.length > 1 ? iconButton('×', 'Delete this moment', () => { st.deleteMoment(s, i); st.commit('structure'); }) : null);
    if (!open) return h('div', { class: 'card moment' }, top);

    const w = m.when;
    const videos = s.panels.filter(p => st.isVideoFile(p.file));
    const test = { get condition() { return w.test; }, set condition(v) { w.test = v; } };
    return h('div', { class: 'card moment open' },
      top,
      i ? row('Comes', select([['time', 'after some seconds'], ['click', 'when the player clicks'], ['ended', 'when a video ends'],
        ['talk', 'when the talking is over'], ['test', 'when something is true…']], w.type, v => {
        w.type = v;
        if (v === 'ended' && !w.panel && videos.length) w.panel = (videos.find(p => !p.loop) || videos[0]).id;
        if (v === 'test' && !w.test) w.test = st.firstCondition();
      }, 'structure')) : null,
      i && w.type === 'time' ? row('Seconds', numberInput(w.seconds, v => { w.seconds = Math.max(0, v); }, { min: 0, step: 0.5, class: 'small' })) : null,
      i && w.type === 'time' ? hint('Counted from the moment before, once any conversation in it is over.') : null,
      i && w.type === 'ended' ? (videos.length
        ? row('Video', select([['', '— choose —']].concat(videos.map(p => [p.id, p.name])), w.panel, v => { w.panel = v; }, 'structure'))
        : hint('None of the panels has a video in it yet.')) : null,
      i && w.type === 'test' ? (conditionEditor(test, 'When', '+ Choose what to check…') || hint('Make a variable or an item first, so there’s something to check.')) : null,
      i && w.type === 'test' ? hint('For example, once the player has clicked a panel that changes a variable.') : null,
      i ? row('Glide for (s)', numberInput(m.move, v => { m.move = Math.max(0, v); }, { min: 0, max: 20, step: 0.1, class: 'small' })) : null,
      h('span', { class: 'branch-label' }, i ? 'Then' : 'When it starts'),
      ...actionList(s, m.actions, ['talk', 'goto', 'sound', 'set', 'give', 'take', 'message', 'moment', 'if']));
  }

  function panelForm(s, box) {
    const st = store();
    const p = box.panel;
    const i = s.panels.indexOf(p);
    const text = p.kind === 'text';
    const video = st.isVideoFile(p.file);
    const seeThrough = slider(1 - p.opacity, 0, 1, 0.05, v => { p.opacity = Math.round((1 - v) * 100) / 100; });

    const pos = {};
    const field = (key, label, min) => {
      pos[key] = numberInput(box[key], v => { box[key] = Math.max(min, Math.round(v)); }, { min: min === 10 ? 10 : null });
      return h('label', { class: 'pos' }, h('span', null, label), pos[key]);
    };
    const position = h('div', { class: 'pos-grid' }, field('x', 'Left', -9999), field('y', 'Top', -9999), field('w', 'Width', 10), field('h', 'Height', 10));
    positionInputs = pos;

    return [
      h('div', { class: 'inspector-head' },
        h('span', { class: 'eyebrow' }, text ? 'Words' : 'Panel'),
        h('button', { class: 'link', onclick: () => st.selectHotspot(null) }, '← ' + s.name)),
      textInput(p.name, v => { p.name = v; }, { class: 'title-input', placeholder: 'Panel name' }),

      text ? section('Words',
        textArea(p.text, v => { p.text = v; }, { placeholder: 'What it says', vars: true }),
        row('Size', slider(p.textSize, 14, 200, 1, v => { p.textSize = v; })),
        row('Colour', colour(p.textColor, v => { p.textColor = v; })),
        checkbox('Bold', p.bold, v => { p.bold = v; }),
        row('Across', select([['left', 'left'], ['center', 'centre'], ['right', 'right']], p.align, v => { p.align = v; })),
        row('Down', select([['top', 'top'], ['middle', 'middle'], ['bottom', 'bottom']], p.valign, v => { p.valign = v; })),
        hint('The font is the game’s, set under Look.'))
      : section('Video or picture',
        filePicker('visual', p.file, v => { p.file = v; }, { empty: 'Nothing chosen' }),
        video ? h('div', { class: 'checks' },
          checkbox('Loop', p.loop, v => { p.loop = v; }, 'structure'),
          checkbox('Play its sound', p.sound, v => { p.sound = v; })) : null,
        checkbox('Fill the panel (crops the edges)', p.fit === 'cover', v => { p.fit = v ? 'cover' : 'contain'; }),
        row('Slow movement', select([['none', 'none'], ['across', 'side to side'], ['down', 'up and down'], ['in', 'in and out']], p.drift, v => { p.drift = v; }, 'structure')),
        p.drift !== 'none' ? row('Seconds each way', numberInput(p.driftSeconds, v => { p.driftSeconds = Math.max(1, v); }, { min: 1, step: 1, class: 'small' })) : null),

      section(`In moment ${st.moment + 1}`,
        checkbox('Show it in this moment', box.on, v => { st.showPanel(s, p, v); if (!v) st.selectHotspot(null); }, 'structure'),
        box.on ? position : null,
        s.moments.length > 1 && box.on ? h('button', { class: 'link', onclick: () => {
          const at = s.moments[st.moment].places[p.id];
          s.moments.forEach(m => { if (m.places[p.id]) Object.assign(m.places[p.id], { x: at.x, y: at.y, w: at.w, h: at.h }); });
          st.commit('structure');
        } }, 'Put it here in every moment') : null,
        row('It arrives by', select([['fade', 'fading in'], ['grow', 'growing'], ['left', 'sliding in from the left'], ['right', 'sliding in from the right'],
          ['up', 'sliding in from above'], ['down', 'sliding in from below'], ['cut', 'just appearing']], p.enter, v => { p.enter = v; })),
        hint('It leaves the same way.')),

      section('Box',
        row('Colour', colour(p.color, v => { p.color = v; })),
        row('See-through', seeThrough),
        row('Border', colour(p.borderColor, v => { p.borderColor = v; })),
        row('Thickness', slider(p.borderWidth, 0, 30, 1, v => { p.borderWidth = v; })),
        row('Roundness', slider(p.radius, 0, 540, 1, v => { p.radius = v; }))),

      section('When clicked',
        ...actionList(s, p.actions, PANEL_ACTIONS, { name: p.name }),
        p.actions.length ? null : hint('Give it something to do and it glows when the mouse is over it.')),

      section('Showing it',
        conditionEditor(p, 'Only show if', '+ Only show it if…'),
        p.condition ? null : hint('In the moments it’s in. Add a condition to hide it unless something is true.')),

      h('div', { class: 'inspector-foot' },
        h('button', { disabled: i === s.panels.length - 1, onclick: () => move(s.panels, i, 1) }, 'Bring forward'),
        h('button', { disabled: i === 0, onclick: () => move(s.panels, i, -1) }, 'Send back'),
        h('button', { class: 'danger', onclick: () => window.Studio.stage.removeHotspot(p.id) }, 'Delete')),
    ];
  }

  // ── The frame, in each scene ─────────────────────────────────
  /** Whether this scene shows the frame, its own words for it, and the name players see. */
  function frameSection(s) {
    const st = store();
    const g = st.game;
    const pieces = g.frame.pieces;
    const items = g.items.length > 0;
    const ownBag = !['hotspots', 'closeup', 'puzzle'].includes(s.type) && s.type !== 'logic';
    if (s.type === 'logic' || (s.type === 'closeup' || s.type === 'puzzle')) return null;   // these show the frame of the scene they open over
    const showsName = pieces.some(p => p.kind === 'text' && /\{\s*scene\s*\}/i.test(p.text));
    const change = p => s.frame.changes[p.id] || { hide: false, text: '' };
    return section('Frame',
      pieces.length ? checkbox('Show the frame in this scene', !s.frame.off, v => { s.frame.off = !v; }, 'structure') : null,
      pieces.length && !s.frame.off ? pieces.map(p => h('div', { class: 'card frame-piece' },
        checkbox(p.kind === 'text' ? `“${p.name}”` : `Picture: “${p.name}”`, !change(p).hide, v => { st.frameChange(s, p.id).hide = !v; }, 'structure'),
        p.kind === 'text' && !change(p).hide ? textInput(change(p).text, v => { st.frameChange(s, p.id).text = v; },
          { placeholder: p.text + '  (the usual words)', vars: true, 'aria-label': `Words for “${p.name}” in this scene` }) : null)) : null,
      showsName || s.title ? row('Name players see', textInput(s.title, v => { s.title = v; }, { placeholder: s.name })) : null,
      items && ownBag ? checkbox('Show the inventory button', s.showInventory, v => { s.showInventory = v; }) : null,
      hint(pieces.length
        ? 'Leave words empty to use the usual ones. Changing the frame itself (for every scene) is in Look → Frame.'
        : 'Titles, scores, objectives or the scene’s name that stay on screen during play. Make one in Look → Frame.'),
      h('button', { class: 'link', onclick: () => window.Studio.look.show('frame') }, pieces.length ? 'Change the frame…' : 'Make a frame…'));
  }

  // ── Logic ────────────────────────────────────────────────────
  function logicForm(s) {
    const st = store();
    const canCheck = st.game.variables.length || st.game.items.length;

    const branches = s.branches.map((b, i) => h('div', { class: 'card check' },
      h('div', { class: 'card-row' },
        h('span', { class: 'card-title' }, `Check ${i + 1}`),
        ...listButtons(s.branches, i, 'Remove this check')),
      b.conditions.length > 1
        ? row('Passes when', select([['all', 'all of these are true'], ['any', 'any of these is true']], b.match, v => { b.match = v; }, 'structure'))
        : null,
      ...b.conditions.map((c, j) => conditionEditor(listCondition(b.conditions, j), j === 0 ? 'If' : b.match === 'any' ? 'Or if' : 'And if')),
      canCheck
        ? h('button', { class: 'link', onclick: () => { b.conditions.push(st.firstCondition()); st.commit('structure'); } }, '+ Add a condition')
        : hint('Make a variable or an item first, so there’s something to check.'),
      row('Go to', sceneSelect(s, b.target, v => { b.target = v; }))));

    return [
      ...head(s, 'Logic'),
      hint('Players never see this scene. It checks what they’ve done and sends them straight on. The first check that passes decides where they go.'),
      section('Checks, in order',
        ...branches,
        h('button', { class: 'add', onclick: () => {
          const first = st.firstCondition();
          s.branches.push({ id: st.uid('branch'), match: 'all', conditions: first ? [first] : [], target: '' });
          st.commit('structure');
        } }, '+ Add a check')),
      section('Otherwise',
        row('Go to', sceneSelect(s, s.otherwise, v => { s.otherwise = v; }))),
      startSection(s),
      foot(s),
    ];
  }

  const CLUE_ACTIONS = ['message', 'set', 'give', 'sound', 'if', 'next', 'close', 'goto'];

  /**
   * The picture at the width of the panel with its clue spots on it. Drag a spot to move it,
   * drag its corner to resize. Positions are kept as % of the picture, so they fit however
   * big the picture ends up on screen.
   */
  function clueEditor(s, page) {
    const st = store();
    page.clues = page.clues || [];
    const clue = page.clues.find(c => c.id === clueId) || null;
    const board = h('div', { class: 'clue-board' },
      h('img', { src: st.baseUrl + page.image.split('/').map(encodeURIComponent).join('/'), draggable: 'false' }));
    page.clues.forEach(c => {
      const spot = h('div', { class: 'clue-spot' + (c.id === clueId ? ' selected' : ''), 'data-id': c.id },
        h('span', { class: 'clue-name' }, c.name || 'Clue'),
        c.id === clueId ? h('i', { class: 'clue-handle' }) : null);
      Object.assign(spot.style, { left: c.x + '%', top: c.y + '%', width: c.w + '%', height: c.h + '%' });
      board.appendChild(spot);
    });

    board.addEventListener('mousedown', e => {
      if (e.button !== 0) return;
      e.preventDefault();
      const spotEl = e.target.closest('.clue-spot');
      if (!spotEl) { if (clueId) { clueId = null; render(); } return; }
      const c = page.clues.find(x => x.id === spotEl.dataset.id);
      const resize = e.target.classList.contains('clue-handle');
      const box = board.getBoundingClientRect();
      const start = { x: c.x, y: c.y, w: c.w, h: c.h, sx: e.clientX, sy: e.clientY };
      let moved = false;
      const move = ev => {
        if (ev.buttons === 0) { up(); return; }
        const dx = (ev.clientX - start.sx) / box.width * 100;
        const dy = (ev.clientY - start.sy) / box.height * 100;
        if (Math.abs(dx) + Math.abs(dy) > 0.3) moved = true;
        const r1 = v => Math.round(v * 10) / 10;
        if (resize) {
          c.w = r1(Math.max(2, Math.min(100 - c.x, start.w + dx)));
          c.h = r1(Math.max(2, Math.min(100 - c.y, start.h + dy)));
        } else {
          c.x = r1(Math.max(0, Math.min(100 - c.w, start.x + dx)));
          c.y = r1(Math.max(0, Math.min(100 - c.h, start.y + dy)));
        }
        const el = root.querySelector(`.clue-spot[data-id="${c.id}"]`);
        if (el) Object.assign(el.style, { left: c.x + '%', top: c.y + '%', width: c.w + '%', height: c.h + '%' });
        st.touch('edit');
      };
      const up = () => {
        window.removeEventListener('mousemove', move);
        window.removeEventListener('mouseup', up);
        document.body.classList.remove('dragging');
        if (moved) st.commit('edit');
      };
      window.addEventListener('mousemove', move);
      window.addEventListener('mouseup', up);
      document.body.classList.add('dragging');
      if (clueId !== c.id) { clueId = c.id; render(); }
    });

    const parts = [
      board,
      h('div', { class: 'card-row' },
        h('button', { class: 'add', onclick: () => {
          const c = { id: st.uid('clue'), name: 'Clue ' + (page.clues.length + 1), x: 40, y: 40, w: 20, h: 14, once: true,
            actions: [st.emptyAction('message')] };
          page.clues.push(c);
          clueId = c.id;
          st.commit('structure');
        } }, '+ Add a clue spot')),
    ];
    if (clue) {
      parts.push(h('div', { class: 'card clue' },
        h('div', { class: 'card-row' },
          textInput(clue.name, v => { clue.name = v; }, { placeholder: 'Name (just for you)' }),
          iconButton('×', 'Delete this clue', () => {
            page.clues = page.clues.filter(c => c.id !== clue.id);
            clueId = null;
            st.commit('structure');
          })),
        h('span', { class: 'branch-label' }, 'When the player finds it'),
        ...actionList(s, clue.actions, CLUE_ACTIONS),
        checkbox('Only the first time', clue.once !== false, v => { clue.once = v; })));
    } else {
      parts.push(hint(page.clues.length
        ? 'Click a spot to choose what happens when the player finds it.'
        : 'A clue spot glows when the player’s mouse (or magnifying glass) passes over it, and can show a message or change a variable.'));
    }
    return h('div', { class: 'clue-editor' }, ...parts);
  }

  // ── Close-up ─────────────────────────────────────────────────
  function closeupForm(s) {
    const st = store();
    const mag = s.magnifier;
    const end = s.whenClosed;

    const pages = s.pages.map((p, i) => [
      h('div', { class: 'thumb-row' },
        h('span', { class: 'page-no' }, String(i + 1)),
        filePicker('image', p.image, v => { p.image = v; }),
        p.image ? h('button', {
          class: 'clue-toggle' + (cluePage === p.id ? ' on' : ''),
          title: 'Spots on this picture that glow and say something when the player finds them',
          onclick: () => { cluePage = cluePage === p.id ? null : p.id; clueId = null; render(); },
        }, `Clues (${(p.clues || []).length})`) : null,
        ...listButtons(s.pages, i, 'Remove this picture')),
      cluePage === p.id ? clueEditor(s, p) : null,
    ]);

    return [
      ...head(s, 'Close-up'),
      hint('A picture the player looks at closely. It opens over the scene they’re in, and closing it puts them back.'),

      section('Pictures',
        ...pages,
        h('button', { class: 'add', onclick: async () => {
          const file = await window.studio.chooseMedia(st.dir, 'image');
          if (!file) return;
          s.pages.push({ id: st.uid('page'), image: file });
          st.commit('structure');
        } }, '+ Add picture…'),
        s.pages.length === 1 ? hint('Add a second picture for something that opens or turns over, like a folder or a letter.') : null),

      section('Looking at it',
        row('Clicking it', select([['next', 'shows the next picture, then closes'], ['close', 'closes it'],
          ['actions', 'does something (choose below)'], ['none', 'does nothing']],
          s.pageClick, v => { s.pageClick = v; }, 'structure')),
        s.pageClick === 'actions' ? h('div', { class: 'branch' },
          h('span', { class: 'branch-label' }, 'When the picture is clicked'),
          ...actionList(s, s.clickActions, ['give', 'close', 'message', 'talk', 'take', 'set', 'sound', 'next', 'goto', 'if'],
            { name: s.name, image: (s.pages.find(p => p.image) || {}).image }),
          s.clickActions.length ? null : hint('For something the player can pick up: “Give the player an item”, then “Close the close-up”.')) : null,
        checkbox('Magnifying glass', mag.enabled, v => { mag.enabled = v; }, 'structure'),
        mag.enabled ? row('Strength', slider(mag.zoom, 1.5, 6, 0.5, v => { mag.zoom = v; })) : null,
        mag.enabled ? row('Size', slider(mag.size, 150, 600, 10, v => { mag.size = v; })) : null),

      section('While they look',
        checkbox('After a while, something happens', s.linger.enabled, v => {
          s.linger.enabled = v;
          if (v && !s.linger.actions.length) s.linger.actions.push(st.emptyAction('message'));
        }, 'structure'),
        s.linger.enabled ? row('After (seconds)', numberInput(s.linger.seconds, v => { s.linger.seconds = Math.max(0, v); }, { min: 0, step: 0.5, class: 'small' })) : null,
        s.linger.enabled ? checkbox('Only the first time they look', s.linger.once !== false, v => { s.linger.once = v; }) : null,
        s.linger.enabled ? h('div', { class: 'branch' }, ...actionList(s, s.linger.actions, CLUE_ACTIONS)) : null,
        hint('Good for a detective’s thought once they’ve studied something. For things to find on the picture, use the Clues button next to it.')),

      section('When it’s closed',
        select([['back', 'Go back to where the player was'], ['goto', 'Go to another scene']], end.action, v => { end.action = v; }, 'structure'),
        end.action === 'goto' ? row('Go to', sceneSelect(s, end.target, v => { end.target = v; })) : null),

      inventorySection(s),
      usesSection(s),
      musicSection(s),
      startSection(s),
      foot(s),
    ];
  }

  // ── Puzzle ───────────────────────────────────────────────────
  // A board picture with slots (kept in s.hotspots, so the stage can arrange them). Each slot takes one item.
  function puzzleForm(s) {
    const st = store();
    const m = s.media;
    const p = s.puzzle;
    const end = s.whenClosed;
    const stage = window.Studio.stage;
    const itemName = id => (st.game.items.find(i => i.id === id) || {}).name;

    const slots = s.hotspots.map((slot, i) => h('div', { class: 'card-row' },
      p.ordered ? h('span', { class: 'page-no' }, String(i + 1)) : null,
      h('button', { class: 'list-name', onclick: () => { st.setView('stage'); st.selectHotspot(slot.id); } },
        (slot.name || 'Slot') + (itemName(slot.item) ? ` — ${itemName(slot.item)}` : ' — no item yet')),
      ...listButtons(s.hotspots, i, 'Delete this slot')));

    return [
      ...head(s, 'Puzzle'),
      hint('A board with slots. The player finds the pieces, then picks each one from their inventory and clicks the slot it goes in. It opens over the scene they’re in, like a close-up.'),

      st.view === 'stage' ? null
        : h('button', { class: 'primary wide', onclick: () => st.setView('stage') }, 'Arrange this puzzle'),

      section('Board',
        filePicker('image', m.file, v => { m.type = 'image'; m.file = v; }),
        fillCheck(m),
        hint('The picture the pieces go on: an empty frame, an altar, a map. A 1920 × 1080 picture fits the screen exactly.')),

      section('Slots',
        ...slots,
        h('button', { class: 'add', onclick: () => stage.addArea(s) }, '+ Slot'),
        hint('A slot is an area of the board that one item goes in. Pick the item for each slot, then place it on the stage.')),

      section('Solving it',
        checkbox('The order matters', p.ordered, v => { p.ordered = v; }, 'structure'),
        p.ordered ? hint('The slots must be filled from the first in the list to the last. Pieces put in later are drawn on top, so for things that overlap, give each slot a picture of its piece in place (choose the slot to set it).') : null,
        p.ordered ? textInput(p.wrongText, v => { p.wrongText = v; }, { placeholder: 'What to say when it’s full but in the wrong order (“Nothing happens.”)', vars: true }) : null,
        checkbox('Once it’s solved, the pieces stay put', p.lock, v => { p.lock = v; })),

      section('When it’s solved',
        ...actionList(s, s.solvedActions, ['message', 'talk', 'sound', 'set', 'give', 'take', 'goto', 'close', 'if']),
        hint('Happens once, when every slot holds its item. For example: play a sound, show “The portal opens!”, then go to the next scene.')),

      section('When it’s closed',
        select([['back', 'Go back to where the player was'], ['goto', 'Go to another scene']], end.action, v => { end.action = v; }, 'structure'),
        end.action === 'goto' ? row('Go to', sceneSelect(s, end.target, v => { end.target = v; })) : null),

      inventorySection(s),
      usesSection(s),
      musicSection(s),
      startSection(s),
      foot(s),
    ];
  }

  function slotForm(s, slot) {
    const st = store();
    const stage = window.Studio.stage;
    const i = s.hotspots.indexOf(slot);
    const item = st.game.items.find(x => x.id === slot.item);

    const pos = {};
    const box = (key, label, min) => {
      pos[key] = numberInput(slot[key], v => { slot[key] = Math.max(min, Math.round(v)); }, { min: min === 0 ? null : min });
      return h('label', { class: 'pos' }, h('span', null, label), pos[key]);
    };
    const position = h('div', { class: 'pos-grid' }, box('x', 'Left', 0), box('y', 'Top', 0), box('w', 'Width', 10), box('h', 'Height', 10));
    positionInputs = pos;

    return [
      h('div', { class: 'inspector-head' },
        h('span', { class: 'eyebrow' }, s.puzzle.ordered ? `Slot ${i + 1} of ${s.hotspots.length}` : 'Slot'),
        h('button', { class: 'link', onclick: () => st.selectHotspot(null) }, '← ' + s.name)),
      textInput(slot.name, v => { slot.name = v; }, { class: 'title-input', placeholder: 'Slot name' }),

      section('What goes here',
        itemSelect(slot.item, v => { slot.item = v; }, { name: slot.name }),
        hint('The player picks this item from their inventory, then clicks this slot to put it in. Remember to hide the item somewhere for them to find, with “Give the player an item”.')),

      section('Picture of it in place',
        filePicker('image', slot.layer, v => { slot.layer = v; }, { optional: true, empty: item && item.image ? 'The item’s own picture, fitted to the slot' : 'None yet' }),
        hint('Optional. A picture the same size as the board, see-through except for this piece, drawn exactly where it sits. Use it for pieces that overlap or lie at an angle, like sticks across a pentagram.')),

      section('Position', position,
        hint('The area the player clicks, measured on a 1920 × 1080 screen. Drag it on the stage, or nudge with the arrow keys.')),

      h('div', { class: 'inspector-foot' },
        h('button', { disabled: i === s.hotspots.length - 1, onclick: () => move(s.hotspots, i, 1) }, s.puzzle.ordered ? 'Later in the order' : 'Move down the list'),
        h('button', { disabled: i === 0, onclick: () => move(s.hotspots, i, -1) }, s.puzzle.ordered ? 'Earlier in the order' : 'Move up the list'),
        h('button', { class: 'danger', onclick: () => stage.removeHotspot(slot.id) }, 'Delete')),
    ];
  }

  /** A labelled, optional sound file. */
  const soundRow = (label, file, set) => h('div', { class: 'row' },
    h('span', { class: 'row-label' }, label),
    filePicker('audio', file, set, { optional: true, empty: 'None' }));

  function hotspotSound(hs, modeKey, fileKey, label) {
    return [
      row(label, select([['default', 'the usual sound'], ['none', 'no sound'], ['own', 'its own sound']],
        hs[modeKey], v => { hs[modeKey] = v; }, 'structure')),
      hs[modeKey] === 'own' ? filePicker('audio', hs[fileKey], v => { hs[fileKey] = v; }) : null,
    ];
  }

  // ── Hotspot ──────────────────────────────────────────────────
  function hotspotForm(s, hs) {
    const st = store();
    const stage = window.Studio.stage;
    const i = s.hotspots.indexOf(hs);

    const pos = {};
    const box = (key, label, min) => {
      pos[key] = numberInput(hs[key], v => { hs[key] = Math.max(min, Math.round(v)); }, { min: min === 0 ? null : min });
      return h('label', { class: 'pos' }, h('span', null, label), pos[key]);
    };
    const position = h('div', { class: 'pos-grid' }, box('x', 'Left', 0), box('y', 'Top', 0), box('w', 'Width', 10), box('h', 'Height', 10));
    positionInputs = pos;
    const video = st.isVideoFile(hs.image);
    const see = /\.webm$/i.test(hs.image);   // .webm can carry a see-through background; .mp4 can't

    return [
      h('div', { class: 'inspector-head' },
        h('span', { class: 'eyebrow' }, hs.scenery ? 'Scenery' : 'Hotspot'),
        h('button', { class: 'link', onclick: () => st.selectHotspot(null) }, '← ' + s.name)),
      textInput(hs.name, v => { hs.name = v; }, { class: 'title-input', placeholder: 'Hotspot name' }),

      section('Picture or animation',
        filePicker('visual', hs.image, async v => {
          hs.image = v;
          if (v) await stage.useRealSize(hs);
        }, { optional: true, empty: 'Nothing (invisible area)' }),
        hs.image ? h('button', { class: 'link', onclick: async () => { await stage.useRealSize(hs); st.commit('structure'); } }, 'Use its real size') : null,
        video ? checkbox('Loop (otherwise it plays once and stops on the last frame)', hs.loop !== false, v => { hs.loop = v; }) : null,
        hs.image ? null : hint('A picture or a short video laid over the background. Videos play silently. For something moving that’s cut from the background itself, like a fan, an .mp4 is fine.'),
        checkbox('Just scenery: part of the background, can’t be clicked', hs.scenery, v => { hs.scenery = v; }, 'structure'),
        hs.scenery ? hint('Drawn on the background with no glow, and clicks pass straight through it. Good for a spinning fan, a flickering sign, rain on a window.') : null),

      video && !hs.scenery ? section('Glow when the mouse is over it',
        filePicker('image', hs.outline, v => { hs.outline = v; }, { optional: true, empty: see ? 'Follows its shape' : 'Glows round the whole rectangle' }),
        see ? hint('A .webm video can have a see-through background, so the glow follows the character’s shape. Add an outline picture only if you want a different look.')
          : hint('An .mp4 can’t have a see-through background, so on its own it glows as a rectangle. Add an outline picture instead: a PNG the same size as the video, see-through except for a line drawn round the character. It fades in, glowing, when the mouse is over it. (Or use a .webm with a see-through background, or an animated .webp.)')) : null,

      section('Position', position,
        hint('Measured on a 1920 × 1080 screen. Drag it on the stage, or nudge with the arrow keys.')),

      hs.scenery ? null : section('When clicked',
        ...actionList(s, hs.actions, ['goto', 'if', 'talk', 'give', 'take', 'message', 'set', 'sound'], { name: hs.name, image: video ? '' : hs.image }),
        hint('These happen in order. To do different things depending on what the player has done, add “If… otherwise…”: for example, open a close-up if an item is still to be found, otherwise say “Empty”.')),

      hs.scenery ? null : section('Sounds',
        ...hotspotSound(hs, 'hoverMode', 'hoverSound', 'Mouse over it'),
        ...hotspotSound(hs, 'clickMode', 'clickSound', 'Clicking it'),
        hint('The usual sounds are set in Project settings, under Hotspots.')),

      section('Showing it',
        conditionEditor(hs, 'Only show if', '+ Only show it if…'),
        hs.condition ? null : hint('Always there. Add a condition to make it appear or disappear, for example once an item has been picked up.')),

      h('div', { class: 'inspector-foot' },
        h('button', { disabled: i === s.hotspots.length - 1, onclick: () => move(s.hotspots, i, 1) }, 'Bring forward'),
        h('button', { disabled: i === 0, onclick: () => move(s.hotspots, i, -1) }, 'Send back'),
        h('button', { class: 'danger', onclick: () => stage.removeHotspot(hs.id) }, 'Delete')),
    ];
  }

  /** What clicking an item in the inventory shows: its description, or a close-up scene. */
  function closeupSelect(item) {
    const st = store();
    const options = [['', 'shows its description']]
      .concat(st.game.scenes.filter(s => s.type === 'closeup').map(s => [s.id, 'opens “' + s.name + '”']))
      .concat([['__new', '＋ opens a new close-up…']]);
    const s = h('select', { onchange: e => {
      let v = e.target.value;
      if (v === '__new') {
        const lowest = Math.max(...st.game.scenes.map(x => x.y));
        const scene = st.addScene(80 + st.game.scenes.filter(x => x.type === 'closeup').length * 260, lowest + 220, item.name, 'closeup');
        if (item.image) scene.pages.push({ id: st.uid('page'), image: item.image });
        v = scene.id;
      }
      item.closeup = v;
      st.commit('structure');
    } }, options.map(([v, label]) => h('option', { value: v }, label)));
    s.value = item.closeup || '';
    return s;
  }

  // ── Project ──────────────────────────────────────────────────
  function projectForm() {
    const st = store();
    const g = st.game;
    const t = g.theme;
    const inv = g.inventory;

    const variables = g.variables.map(v => h('div', { class: 'cond' },
      textInput(v.name, val => { v.name = val; }, {
        placeholder: 'name',
        'data-was': v.name,   // its name before this edit, so text showing it can follow
        onchange: e => { st.renameInText(e.target.dataset.was, v.name); e.target.dataset.was = v.name; st.commit('edit'); },
      }),
      select([['number', 'number'], ['text', 'text'], ['flag', 'yes / no']], v.type, val => {
        v.type = val;
        v.value = val === 'number' ? 0 : val === 'flag' ? false : '';
      }, 'structure'),
      valueInput(v, v.value, val => { v.value = val; }),
      iconButton('×', 'Delete this variable', () => { st.deleteVariable(v.id); st.commit('structure'); })));

    const items = g.items.map(item => h('div', { class: 'card item' },
      h('div', { class: 'card-row' },
        textInput(item.name, val => { item.name = val; }, { placeholder: 'Item name' }),
        iconButton('×', 'Delete this item', () => { st.deleteItem(item.id); st.commit('structure'); })),
      filePicker('image', item.image, val => { item.image = val; }, { optional: true, empty: 'No picture' }),
      textInput(item.description, val => { item.description = val; }, { placeholder: 'What the player reads when they click it (optional)', vars: true }),
      row('Clicking it', closeupSelect(item))));

    return [
      h('div', { class: 'inspector-head' }, h('span', { class: 'eyebrow' }, 'Project')),
      textInput(g.title, v => { g.title = v; }, { class: 'title-input', placeholder: 'Game title' }),
      hint(`${g.scenes.length} scene${g.scenes.length === 1 ? '' : 's'}. Click a scene in the map to edit it.`),

      section('Start',
        row('First scene', select(g.scenes.map(s => [s.id, s.name]), g.startScene, v => { g.startScene = v; }, 'structure'))),

      section('Variables',
        g.variables.length ? h('div', { class: 'cond head' }, h('span', null, 'Name'), h('span', null, 'Type'), h('span', null, 'Starts as'), h('span')) : null,
        ...variables,
        h('button', { class: 'add', onclick: () => { st.addVariable(); st.commit('structure'); } }, '+ Add variable'),
        g.variables.length ? null : hint('Variables remember things, like a score or which answer the player gave.')),

      section('Items',
        ...items,
        h('button', { class: 'add', onclick: () => { st.addItem(); st.commit('structure'); } }, '+ Add item'),
        g.items.length ? null : hint('Items are things the player can pick up in point-and-click scenes and carry in their inventory.')),

      section('Characters',
        ...characterCards(),
        g.characters.length ? null : hint('People who talk in conversations. Set up a name and portrait once, and every line they say uses them.')),

      g.items.length ? section('Inventory button',
        filePicker('image', inv.icon, v => { inv.icon = v; }, { optional: true, empty: 'Plain “Items” button' }),
        inv.icon ? filePicker('image', inv.iconOpen, v => { inv.iconOpen = v; }, { optional: true, empty: 'Same picture when open' }) : null,
        row('Where', select([['bottom-left', 'bottom left'], ['bottom-right', 'bottom right'], ['top-left', 'top left'], ['top-right', 'top right'],
          ['frame', 'where I put it (Look → Frame)']], inv.corner, v => { inv.corner = v; if (v === 'frame') window.Studio.look.show('frame'); }, 'structure')),
        inv.icon ? row('Size', slider(inv.size, 60, 400, 5, v => { inv.size = v; })) : null) : null,

      section('Subtitles',
        checkbox('Show subtitles (players can turn them off)', g.subtitles.on, v => { g.subtitles.on = v; }),
        hint('Each video scene takes its own .srt (or .vtt) file, under “On screen”. In exported games, players can switch subtitles on or off from the pause menu (Esc). How they look is under Look.')),

      section('Saving',
        checkbox('Let players carry on where they left off', g.saving.enabled, v => { g.saving.enabled = v; }),
        hint('The game remembers each scene the player reaches. Next time, they’re offered “Continue” or “New game”. Esc opens a pause menu.')),

      section('Desktop app',
        h('div', { class: 'row' }, h('span', { class: 'row-label' }, 'Icon'),
          filePicker('image', g.desktop.icon, v => { g.desktop.icon = v; }, { optional: true, empty: 'Kinoautomat’s icon' })),
        checkbox('Start in full screen', g.desktop.fullscreen, v => { g.desktop.fullscreen = v; }),
        hint('Used when you export as an app. A square picture works best for the icon.')),

      section('Scene changes',
        ...transitionRows(t.transition, false),
        hint('How one scene gives way to the next. Any scene can have its own under “How this scene appears”.')),

      section('Music',
        checkbox('Turn the music down while a video is talking', g.audio.duck, v => { g.audio.duck = v; }, 'structure'),
        g.audio.duck ? row('How far down', slider(g.audio.duckAmount, 0.1, 1, 0.05, v => { g.audio.duckAmount = v; })) : null,
        g.audio.duck ? hint('The music dips when there’s sound in a clip and comes back in the gaps. Takes full effect from the next scene.') : null),

      section('Look',
        h('button', { class: 'add', onclick: () => window.Studio.look.show() }, 'Change the look of the game…'),
        hint('Fonts (including your own), and the colours and sizes of the choice buttons, messages, inventory, close-ups, menus and subtitles. Also the hover and click sounds.')),
    ];
  }

  // The form pieces, for the Look workspace (look.js)
  return { init, render, ui: { h, section, row, slider, colour, select, checkbox, hint, filePicker, soundRow, textInput, textArea, numberInput, conditionEditor } };
})();
