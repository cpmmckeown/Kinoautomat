/**
 * Kinoautomat — Stage
 *
 * Where a point-and-click scene is arranged: the background at full
 * size with its hotspots laid over it, ready to drag about. Takes over
 * the middle of the window from the story map while store.view is 'stage'.
 * Puzzles are arranged here too: their board, with its slots as the boxes.
 * So are panels scenes, one moment at a time: the bar above the stage picks the moment. Panels snap to the
 * edges and middle of the screen and to each other (hold Alt to place them freely).
 *
 *   drag a hotspot      move it          arrow keys   nudge (Shift = 10)
 *   drag a corner       resize it        [ and ]      send back / bring forward
 *   Shift + corner      free / locked proportions     Delete   remove
 *   drop pictures       new hotspots
 */

window.Studio = window.Studio || {};

window.Studio.stage = (() => {

  const store = () => window.Studio.store;
  const W = 1920, H = 1080;
  const $ = id => document.getElementById(id);

  let scale = 1;
  let drag = null;      // { type: 'move' | 'resize', hs, start, sx, sy, corner, moved }
  let bgKey = '';

  function init() {
    new ResizeObserver(fit).observe($('stageFit'));

    $('stageBack').addEventListener('click', () => store().setView('map'));
    $('stageAddPicture').addEventListener('click', () => (isPanels() ? choosePanel() : choosePicture(scene())));
    $('stageAddArea').addEventListener('click', () => (isPanels() ? addPanel('text') : addArea(scene())));
    $('stageCanvas').addEventListener('dblclick', e => {   // a panel: choose what's in it
      const el = e.target.closest('.hs');
      const p = el && isPanels() && scene().panels.find(x => x.id === el.dataset.id);
      if (p && p.kind !== 'text') fillPanel(p);
    });
    $('stageChooseBg').addEventListener('click', chooseBackground);

    $('stageCanvas').addEventListener('mousedown', onDown);
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);

    const fitEl = $('stageFit');
    fitEl.addEventListener('dragover', e => { e.preventDefault(); e.dataTransfer.dropEffect = 'copy'; });
    fitEl.addEventListener('drop', onDrop);

    store().on(kind => { if (kind !== 'status') render(); });
  }

  const scene = () => store().scene(store().selected);
  const isPanels = () => (scene() || {}).type === 'panels';
  const mediaUrl = file => store().baseUrl + file.split('/').map(encodeURIComponent).join('/');

  function fit() {
    const box = $('stageFit');
    const w = box.clientWidth - 48, h = box.clientHeight - 48;
    if (w <= 0 || h <= 0) return;
    scale = Math.min(w / W, h / H);
    const c = $('stageCanvas');
    c.style.transform = `translate(${(box.clientWidth - W * scale) / 2}px, ${(box.clientHeight - H * scale) / 2}px) scale(${scale})`;
    c.style.setProperty('--inv', 1 / scale);   // lets outlines and handles stay the same size on screen
  }

  // ── Rendering ────────────────────────────────────────────────
  function render() {
    const st = store();
    const s = scene();
    const active = !!st.game && st.view === 'stage' && !!s;
    $('stageView').hidden = !active;
    $('graphArea').classList.toggle('staging', active);
    if (!active) { bgKey = ''; $('stageBg').innerHTML = ''; return; }

    $('stageTitle').textContent = s.name;
    // A puzzle's boxes are its slots: there are no pictures to lay over it, and its background is the board
    const puzzle = s.type === 'puzzle';
    $('stageAddPicture').hidden = puzzle;
    $('stageAddArea').textContent = puzzle ? '+ Slot' : '+ Clickable area';
    $('stageAddArea').title = puzzle ? 'An area of the board that one item goes in' : 'An invisible area the player can click';
    const panels = s.type === 'panels';
    if (panels) {
      $('stageAddArea').textContent = '+ Words';
      $('stageAddArea').title = 'A panel with words in it';
    }
    $('stageAddPicture').title = panels ? 'A panel with a video or picture in it' : 'Lay a picture or a short video over the background';
    $('stageHint').textContent = panels
      ? 'Drag to move (hold Alt to stop it snapping) · drag a corner to resize · double-click a panel to choose its video or picture · Esc to go back'
      : 'Drag to move · drag a corner to resize · arrow keys to nudge · drop pictures or videos here to add them · Esc to go back';
    renderMoments(s);
    $('stageChooseBg').textContent = puzzle ? 'Choose the board picture…' : 'Choose a background…';
    fit();
    renderBackground(s);
    if (!drag) renderHotspots(s);
  }

  function renderBackground(s) {
    const m = s.media;
    const key = [s.id, m.type, m.file, m.fit].join('|');
    $('stageEmpty').hidden = !!m.file || s.type === 'panels';   // panels don't need a background
    if (key === bgKey) return;
    bgKey = key;
    const box = $('stageBg');
    box.innerHTML = '';
    if (!m.file) return;
    const el = document.createElement(m.type === 'video' ? 'video' : 'img');
    if (m.type === 'video') { el.muted = true; el.loop = true; el.autoplay = true; }
    el.draggable = false;
    el.style.objectFit = m.fit || 'cover';
    el.src = mediaUrl(m.file);
    box.appendChild(el);
  }

  // ── Moments (panels scenes) ──────────────────────────────────
  const WHEN = { time: w => `after ${w.seconds}s`, click: () => 'click', ended: () => 'video ends', talk: () => 'after talking', test: () => 'when…' };

  function renderMoments(s) {
    const st = store();
    const bar = $('momentBar');
    bar.hidden = s.type !== 'panels';
    if (bar.hidden) return;
    const button = (label, title, onclick, cls) => {
      const b = document.createElement('button');
      b.textContent = label;
      b.title = title;
      b.className = cls || '';
      b.addEventListener('click', onclick);
      return b;
    };
    const layouts = document.createElement('select');
    [['', 'Ready-made layout…']].concat(Object.entries(st.LAYOUTS).map(([k, l]) => [k, l[0]])).forEach(([v, label]) => {
      const o = document.createElement('option');
      o.value = v;
      o.textContent = label;
      layouts.appendChild(o);
    });
    layouts.title = 'Arrange this moment';
    layouts.addEventListener('change', () => { st.applyLayout(s, layouts.value); st.selectHotspot(null); st.commit('structure'); });
    const list = document.createElement('div');
    list.className = 'moment-list';
    s.moments.forEach((m, i) => list.appendChild(button(`${i + 1}  ${m.name || (i ? WHEN[m.when.type](m.when) : 'start')}`,
      'Arrange this moment', () => st.setMoment(i), i === st.moment ? 'on' : '')));
    list.appendChild(button('+ Moment', 'Add a moment after this one, with everything starting where it is now', () => {
      st.addMoment(s, st.moment);
      st.commit('structure');
      st.setMoment(st.moment + 1);
    }, 'add'));
    const play = button('▶ Play from here', 'Play this scene in the preview from this moment', () => window.Studio.preview.play(s.id, st.moment));
    bar.replaceChildren(list, layouts, play);
  }

  function renderPanels(s) {
    const layer = $('stageLayer');
    const selected = store().selectedHotspot;
    layer.innerHTML = '';
    store().boxes(s).forEach(b => {
      const p = b.panel;
      const el = document.createElement('div');
      const empty = p.kind !== 'text' && !p.file;
      el.className = 'hs panel' + (empty ? ' area' : '') + (b.id === selected ? ' selected' : '');
      el.dataset.id = b.id;
      place(el, b);
      const inner = document.createElement('div');
      inner.className = 'panel-in';
      const n = parseInt(p.color.slice(1), 16);
      Object.assign(inner.style, { background: empty ? '' : `rgba(${n >> 16}, ${(n >> 8) & 255}, ${n & 255}, ${p.opacity})`,
        border: `${p.borderWidth}px solid ${p.borderColor}`, borderRadius: p.radius + 'px' });
      if (p.kind === 'text') {
        inner.classList.add('words');
        const words = document.createElement('span');
        words.textContent = p.text;
        inner.appendChild(words);
        Object.assign(inner.style, { color: p.textColor, fontSize: p.textSize + 'px', textAlign: p.align, fontWeight: p.bold ? '700' : 'normal',
          justifyContent: { top: 'flex-start', bottom: 'flex-end' }[p.valign] || 'center' });
      } else if (empty) {
        inner.classList.add('words', 'empty');
        inner.textContent = 'Double-click to choose a video or picture';
      } else {
        const m = store().isVideoFile(p.file) ? videoFor(p.id, p.file) : document.createElement('img');
        if (m.tagName === 'IMG') { m.draggable = false; m.src = mediaUrl(p.file); }
        m.style.objectFit = p.fit;
        inner.appendChild(m);
      }
      el.appendChild(inner);
      const tag = document.createElement('span');
      tag.className = 'hs-name';
      tag.textContent = p.name || 'Panel';
      el.appendChild(tag);
      layer.appendChild(el);
    });
    // The chosen panel's outline and corners go over everything, so they can be reached behind another panel
    const chosen = store().boxes(s).find(b => b.id === selected);
    if (!chosen) return;
    const grip = document.createElement('div');
    grip.className = 'hs grip selected';
    grip.dataset.id = chosen.id;
    place(grip, chosen);
    ['nw', 'ne', 'sw', 'se'].forEach(corner => {
      const handle = document.createElement('i');
      handle.className = 'hs-handle ' + corner;
      handle.dataset.corner = corner;
      grip.appendChild(handle);
    });
    layer.appendChild(grip);
  }

  /** The nearest line (the screen's edges and middle, other panels' edges) to any of these positions, as how far to move. */
  function snap(points, axis, id) {
    const size = axis === 'x' ? W : H, side = axis === 'x' ? 'w' : 'h';
    const lines = [0, size / 2, size];
    store().boxes(scene()).filter(b => b.id !== id).forEach(b => lines.push(b[axis], b[axis] + b[side]));
    let best = 0, gap = 12 / Math.max(scale, 0.5);
    points.forEach(p => lines.forEach(l => { if (Math.abs(l - p) < gap) { gap = Math.abs(l - p); best = l - p; } }));
    return best;
  }

  function addPanel(kind, file, name, at) {
    const st = store();
    const p = st.addPanel(scene(), kind, name, at);
    if (file) p.file = file;
    if (kind === 'text') p.text = 'Your words';
    st.commit('structure');
    st.selectHotspot(p.id);
  }

  async function choosePanel() {
    const file = await window.studio.chooseMedia(store().dir, 'visual');
    if (file) addPanel('media', file, nameOf(file));
  }

  async function fillPanel(p) {
    const file = await window.studio.chooseMedia(store().dir, 'visual');
    if (!file) return;
    p.file = file;
    store().commit('structure');
  }

  function renderHotspots(s) {
    if (s.type === 'panels') { renderPanels(s); return; }
    const layer = $('stageLayer');
    const selected = store().selectedHotspot;
    const puzzle = s.type === 'puzzle';
    const items = store().game.items;
    layer.innerHTML = '';
    // A puzzle slot's "in place" picture is the size of the board: show the chosen slot's, to line things up by
    const chosen = puzzle && s.hotspots.find(hs => hs.id === selected);
    if (chosen && chosen.layer) {
      const ghost = document.createElement('img');
      ghost.className = 'slot-layer';
      ghost.draggable = false;
      ghost.style.objectFit = s.media.fit || 'contain';
      ghost.src = mediaUrl(chosen.layer);
      layer.appendChild(ghost);
    }
    s.hotspots.forEach(hs => {
      const el = document.createElement('div');
      const picture = puzzle ? '' : hs.image;
      el.className = 'hs' + (picture ? '' : ' area') + (puzzle ? ' slot' : '') + (hs.id === selected ? ' selected' : '');
      el.dataset.id = hs.id;
      place(el, hs);
      // In a puzzle, a faint picture of the item that goes in the slot
      const item = puzzle && !hs.layer && items.find(i => i.id === hs.item);
      const show = picture || (item && item.image);
      if (show && store().isVideoFile(show)) {
        el.appendChild(videoFor(hs.id, show));
        if (hs.scenery) el.classList.add('scenery');
      } else if (show) {
        const img = document.createElement('img');
        img.draggable = false;
        img.src = mediaUrl(show);
        if (puzzle) img.className = 'slot-piece';
        if (hs.scenery) el.classList.add('scenery');
        el.appendChild(img);
      }
      const tag = document.createElement('span');
      tag.className = 'hs-name';
      const goesIn = puzzle && items.find(i => i.id === hs.item);
      tag.textContent = (hs.name || (puzzle ? 'Slot' : 'Hotspot')) + (goesIn ? ' — ' + goesIn.name : '');
      el.appendChild(tag);
      if (hs.id === selected) {
        ['nw', 'ne', 'sw', 'se'].forEach(corner => {
          const handle = document.createElement('i');
          handle.className = 'hs-handle ' + corner;
          handle.dataset.corner = corner;
          el.appendChild(handle);
        });
      }
      layer.appendChild(el);
    });
  }

  // The stage is redrawn on every edit. Videos are kept and moved into the new drawing rather than
  // made again, so they carry on playing instead of jumping back to the start each time.
  const videos = new Map();   // hotspot id → <video>
  function videoFor(id, file) {
    let v = videos.get(id);
    if (!v || v.dataset.file !== file) {
      v = document.createElement('video');
      v.muted = true;
      v.loop = true;   // always loops here, so it can be seen while arranging
      v.playsInline = true;
      v.dataset.file = file;
      v.src = mediaUrl(file);
      videos.set(id, v);
    }
    setTimeout(() => v.play().catch(() => {}), 0);   // taking it out of the page paused it
    return v;
  }

  function place(el, hs) {
    el.style.left   = hs.x + 'px';
    el.style.top    = hs.y + 'px';
    el.style.width  = hs.w + 'px';
    el.style.height = hs.h + 'px';
  }

  // ── Mouse ────────────────────────────────────────────────────
  function onDown(e) {
    if (e.button !== 0) return;
    const st = store();
    const el = e.target.closest('.hs');
    if (document.activeElement && document.activeElement.blur) document.activeElement.blur();
    if (!el) { st.selectHotspot(null); return; }
    e.preventDefault();
    st.selectHotspot(el.dataset.id);
    const hs = st.hotspot(el.dataset.id);
    drag = {
      type: e.target.dataset.corner ? 'resize' : 'move',
      corner: e.target.dataset.corner || '',
      hs, sx: e.clientX, sy: e.clientY, moved: false,
      start: { x: hs.x, y: hs.y, w: hs.w, h: hs.h },
    };
    document.body.classList.add('dragging');   // lets the mouse-up through even over the preview
  }

  function onMove(e) {
    if (!drag) return;
    if (e.buttons === 0) { onUp(); return; }   // the mouse-up was swallowed (released over the preview)
    const { hs, start, corner } = drag;
    const dx = (e.clientX - drag.sx) / scale;
    const dy = (e.clientY - drag.sy) / scale;
    if (!drag.moved && Math.abs(dx) + Math.abs(dy) < 2) return;
    drag.moved = true;

    if (drag.type === 'move') {
      hs.x = Math.round(start.x + dx);
      hs.y = Math.round(start.y + dy);
      if (isPanels() && !e.altKey) {
        hs.x += snap([hs.x, hs.x + hs.w / 2, hs.x + hs.w], 'x', hs.id);
        hs.y += snap([hs.y, hs.y + hs.h / 2, hs.y + hs.h], 'y', hs.id);
      }
    } else {
      const west = corner.includes('w'), north = corner.includes('n');
      let w = Math.max(10, start.w + (west ? -dx : dx));
      let h = Math.max(10, start.h + (north ? -dy : dy));
      // Pictures keep their proportions and areas (and puzzle slots) resize freely; Shift swaps that.
      if ((!!hs.image && scene().type !== 'puzzle') !== e.shiftKey) {
        const ratio = start.w / start.h;
        if (w / h > ratio) h = w / ratio; else w = h * ratio;
      }
      if (isPanels() && !e.altKey && !e.shiftKey) {
        w = Math.max(10, west ? w - snap([start.x + start.w - w], 'x', hs.id) : w + snap([start.x + w], 'x', hs.id));
        h = Math.max(10, north ? h - snap([start.y + start.h - h], 'y', hs.id) : h + snap([start.y + h], 'y', hs.id));
      }
      hs.w = Math.round(w);
      hs.h = Math.round(h);
      hs.x = west  ? start.x + start.w - hs.w : start.x;   // the opposite corner stays put
      hs.y = north ? start.y + start.h - hs.h : start.y;
    }
    $('stageLayer').querySelectorAll(`[data-id="${hs.id}"]`).forEach(el => place(el, hs));
    store().touch('edit');
  }

  function onUp() {
    if (!drag) return;
    const moved = drag.moved;
    drag = null;
    document.body.classList.remove('dragging');
    if (moved) store().commit('edit');
  }

  // ── Keyboard (called by app.js; returns true if the key was used) ──
  function onKey(e) {
    const st = store();
    if (st.view !== 'stage') return false;
    const s = scene();
    const hs = st.hotspot(st.selectedHotspot);
    if (e.key === 'Escape') {
      if (hs) st.selectHotspot(null); else st.setView('map');
      return true;
    }
    if (!hs) return e.key === 'Delete' || e.key === 'Backspace';   // never delete the whole scene from here
    const step = e.shiftKey ? 10 : 1;
    const nudge = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] }[e.key];
    if (nudge) {
      hs.x += nudge[0];
      hs.y += nudge[1];
      st.commit('edit');
      return true;
    }
    if (e.key === 'Delete' || e.key === 'Backspace') { removeHotspot(hs.id); return true; }
    if (e.key === '[' || e.key === ']') {
      const list = s.type === 'panels' ? s.panels : s.hotspots;
      const i = list.findIndex(x => x.id === hs.id), j = i + (e.key === ']' ? 1 : -1);
      if (j >= 0 && j < list.length) {
        [list[i], list[j]] = [list[j], list[i]];
        st.commit('structure');
      }
      return true;
    }
    return false;
  }

  // ── Adding and removing ──────────────────────────────────────
  function imageSize(file) {
    return new Promise(resolve => {
      if (store().isVideoFile(file)) {   // a video: its frame size, once it knows it
        const v = document.createElement('video');
        v.preload = 'metadata';
        v.onloadedmetadata = () => resolve({ w: v.videoWidth || 300, h: v.videoHeight || 300 });
        v.onerror = () => resolve({ w: 300, h: 300 });
        v.src = mediaUrl(file);
        return;
      }
      const img = new Image();
      img.onload  = () => resolve({ w: img.naturalWidth || 300, h: img.naturalHeight || 300 });
      img.onerror = () => resolve({ w: 300, h: 300 });
      img.src = mediaUrl(file);
    });
  }

  /** Size a hotspot to its picture's own pixels (shrunk if it's bigger than the screen). */
  async function useRealSize(hs) {
    const size = await imageSize(hs.image);
    const shrink = Math.min(1, W / size.w, H / size.h);
    hs.w = Math.round(size.w * shrink);
    hs.h = Math.round(size.h * shrink);
  }

  async function addPicture(s, file, name, cx, cy) {
    const st = store();
    const hs = st.addHotspot(s, name);
    hs.image = file;
    await useRealSize(hs);
    if (cx != null) {
      hs.x = Math.round(cx - hs.w / 2);
      hs.y = Math.round(cy - hs.h / 2);
    }
    hs.x = Math.max(0, Math.min(W - hs.w, hs.x));
    hs.y = Math.max(0, Math.min(H - hs.h, hs.y));
    return hs;
  }

  const nameOf = file => file.split('/').pop().replace(/\.[^.]+$/, '');

  async function choosePicture(s) {
    const st = store();
    if (!s) return;
    const file = await window.studio.chooseMedia(st.dir, 'visual');
    if (!file) return;
    const hs = await addPicture(s, file, nameOf(file));
    finishAdd(s, hs);
  }

  function addArea(s) {
    if (!s) return;
    const puzzle = s.type === 'puzzle';
    const hs = store().addHotspot(s, (puzzle ? 'Slot ' : 'Area ') + (s.hotspots.length + 1));
    if (puzzle) { hs.w = 240; hs.h = 240; }
    finishAdd(s, hs);
  }

  function finishAdd(s, hs) {
    const st = store();
    st.setView('stage', s.id);
    st.selectHotspot(hs.id);
    st.commit('structure');
  }

  function removeHotspot(id) {
    const st = store();
    const s = scene();
    if (!s) return;
    if (s.type === 'panels') st.deletePanel(s, id);
    s.hotspots = s.hotspots.filter(h => h.id !== id);
    st.selectHotspot(null);
    st.commit('structure');
  }

  async function chooseBackground() {
    const st = store();
    const s = scene();
    const file = await window.studio.chooseMedia(st.dir, s.media.type === 'video' ? 'video' : 'image');
    if (!file) return;
    s.media.file = file;
    st.commit('structure');
  }

  async function onDrop(e) {
    e.preventDefault();
    const st = store();
    const s = scene();
    if (!s || !window.studio) return;
    const paths = [...e.dataTransfer.files].map(f => window.studio.pathForFile(f)).filter(Boolean);
    const dropped = await window.studio.importMedia(st.dir, paths);
    const images = dropped.filter(m => m.kind === 'image' || (m.kind === 'video' && s.type !== 'puzzle'));   // videos are animated hotspots
    if (!images.length) { window.Studio.app.toast('Drop pictures or short videos here to add them as hotspots.'); return; }

    if (s.type === 'panels') {   // onto a panel: that's what's in it now. Anywhere else: new panels
      const el = e.target.closest('.hs');
      const p = el && s.panels.find(x => x.id === el.dataset.id);
      if (p && p.kind !== 'text') p.file = images.shift().file;
      images.forEach(m => addPanel('media', m.file, m.name));
      st.commit('structure');
      return;
    }

    if (s.type === 'puzzle') {   // a puzzle has no pictures laid over it: a dropped picture becomes the board
      s.media.type = 'image';
      s.media.file = images[0].file;
      st.commit('structure');
      window.Studio.app.toast('That picture is now the board. Pieces are items: give each slot its item in the panel on the right.');
      return;
    }

    if (!s.media.file && images[0].kind === 'image') {   // nothing on the stage yet: the first picture becomes the background
      s.media.type = 'image';
      s.media.file = images.shift().file;
    }
    const r = $('stageCanvas').getBoundingClientRect();
    const cx = (e.clientX - r.left) / scale, cy = (e.clientY - r.top) / scale;
    let last = null;
    for (let i = 0; i < images.length; i++) {
      last = await addPicture(s, images[i].file, images[i].name, cx + i * 40, cy + i * 40);
    }
    if (last) st.selectHotspot(last.id);
    st.commit('structure');
  }

  return { init, onKey, choosePicture, addArea, removeHotspot, useRealSize };
})();
