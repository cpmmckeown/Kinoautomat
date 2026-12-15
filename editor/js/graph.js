/**
 * Kinoautomat — Story Graph
 *
 * The canvas where scenes are cards and links are arrows.
 *
 *   drag a card            move it
 *   drag the + handle      link to another scene (or to empty space to make a new one)
 *   drag the background    pan          mouse wheel   zoom
 *   double-click empty     new scene    right-click   menu
 *   double-click a point-and-click scene      arrange its hotspots
 *
 * Self-contained: only touches #graph and reads/writes Studio.store.
 */

window.Studio = window.Studio || {};

window.Studio.graph = (() => {

  const store = () => window.Studio.store;

  const NODE_W  = 200;
  const THUMB_H = 112;
  const NODE_H  = 148;
  const PORT_R  = 11;

  const C = {
    bg:       '#17171a',
    dot:      'rgba(255,255,255,0.07)',
    card:     '#26262b',
    cardLine: '#3a3a42',
    thumb:    '#101013',
    text:     '#ececf0',
    muted:    '#8d8d99',
    accent:   '#f2b441',
    choice:   '#6fbf8b',
    timer:    '#e0705f',
    end:      '#6fa8e0',
    logic:    '#b58cf0',
    warn:     '#f2b441',
    playing:  '#6fbf8b',
    labelBg:  '#1f1f24',
  };

  let canvas, ctx, menuEl;
  let dpr = 1;
  const view = { x: 60, y: 60, z: 1 };
  let hover = null;        // scene id under the mouse
  let hoverPort = false;
  let drag = null;         // { type: 'node' | 'pan' | 'link', … }
  let mouse = { x: 0, y: 0 };   // world coordinates
  let playing = null;
  let queued = false;
  let reach = new Set();   // scenes the player can get to; the others are drawn faded

  // ── Setup ────────────────────────────────────────────────────
  function init() {
    canvas = document.getElementById('graph');
    ctx    = canvas.getContext('2d');
    menuEl = document.getElementById('contextMenu');

    new ResizeObserver(resize).observe(canvas.parentElement);
    canvas.addEventListener('mousedown',   onDown);
    window.addEventListener('mousemove',   onMove);
    window.addEventListener('mouseup',     onUp);
    canvas.addEventListener('dblclick',    onDouble);
    canvas.addEventListener('wheel',       onWheel, { passive: false });
    canvas.addEventListener('contextmenu', onContext);
    canvas.addEventListener('dragover',    e => { e.preventDefault(); e.dataTransfer.dropEffect = 'copy'; });
    canvas.addEventListener('drop',        onDrop);
    window.addEventListener('mousedown',   e => { if (!menuEl.contains(e.target)) hideMenu(); });

    store().on(kind => {
      if (kind === 'load') { thumbs.clear(); playing = null; requestAnimationFrame(fit); }
      if (kind !== 'status') redraw();
    });
    resize();
  }

  function resize() {
    const box = canvas.parentElement.getBoundingClientRect();
    dpr = window.devicePixelRatio || 1;
    canvas.width  = Math.max(1, Math.round(box.width  * dpr));
    canvas.height = Math.max(1, Math.round(box.height * dpr));
    canvas.style.width  = box.width  + 'px';
    canvas.style.height = box.height + 'px';
    redraw();
  }

  function redraw() {
    if (queued) return;
    queued = true;
    requestAnimationFrame(() => { queued = false; draw(); });
  }

  const scenes = () => (store().game ? store().game.scenes : []);
  const toWorld = (sx, sy) => ({ x: (sx - view.x) / view.z, y: (sy - view.y) / view.z });

  function eventPos(e) {
    const r = canvas.getBoundingClientRect();
    return { sx: e.clientX - r.left, sy: e.clientY - r.top };
  }

  // ── Thumbnails ───────────────────────────────────────────────
  // One small frame per media file, grabbed in the background one at a time.
  const thumbs = new Map();   // key → { canvas | null }
  const queue  = [];
  let busy = false;

  function thumbFor(scene) {
    const first = scene.type === 'closeup' && scene.pages.find(p => p.image);
    const tile = scene.type === 'gallery' && !scene.media.file && scene.tiles.find(t => t.video || t.poster);
    const panel = scene.type === 'panels' && !scene.media.file && scene.panels.find(p => p.kind !== 'text' && p.file);
    const m = panel ? { type: store().isVideoFile(panel.file) ? 'video' : 'image', file: panel.file }
      : scene.type === 'closeup' ? { type: 'image', file: first ? first.image : '' }
      : tile ? (tile.poster ? { type: 'image', file: tile.poster } : { type: 'video', file: tile.video })
      : scene.media;
    if (!m.file || m.type === 'none') return null;
    const key = m.type + ':' + m.file;
    let t = thumbs.get(key);
    if (!t) {
      t = { canvas: null };
      thumbs.set(key, t);
      queue.push({ t, type: m.type, url: mediaUrl(m.file) });
      pump();
    }
    return t.canvas;
  }

  function mediaUrl(file) {
    return store().baseUrl + file.split('/').map(encodeURIComponent).join('/');
  }

  function pump() {
    if (busy || !queue.length) return;
    busy = true;
    const job = queue.shift();
    let finished = false;
    const done = source => {
      if (finished) return;
      finished = true;
      if (source) job.t.canvas = snapshot(source);
      if (job.type === 'video') { el.removeAttribute('src'); el.load(); }
      busy = false;
      redraw();
      pump();
    };
    const el = document.createElement(job.type === 'video' ? 'video' : 'img');
    if (job.type === 'video') {
      el.muted = true;
      el.preload = 'auto';
      el.addEventListener('loadeddata', () => { el.currentTime = Math.min(1, (el.duration || 0) / 2); }, { once: true });
      el.addEventListener('seeked', () => done(el), { once: true });
    } else {
      el.addEventListener('load', () => done(el), { once: true });
    }
    el.addEventListener('error', () => done(null), { once: true });
    setTimeout(() => done(null), 8000);
    el.src = job.url;
  }

  function snapshot(source) {
    const c = document.createElement('canvas');
    c.width  = NODE_W * 2;
    c.height = THUMB_H * 2;
    const sw = source.videoWidth  || source.naturalWidth  || 1;
    const sh = source.videoHeight || source.naturalHeight || 1;
    const scale = Math.max(c.width / sw, c.height / sh);   // cover
    const w = sw * scale, h = sh * scale;
    c.getContext('2d').drawImage(source, (c.width - w) / 2, (c.height - h) / 2, w, h);
    return c;
  }

  // ── Links ────────────────────────────────────────────────────
  /** Every "go to" in a list of actions, including inside "if"s. */
  function gotos(list) {
    const out = [];
    (list || []).forEach(a => {
      if (a.type === 'goto' && a.target) out.push(a);
      if (a.type === 'if') out.push(...gotos(a.then), ...gotos(a.else));
    });
    return out;
  }

  function links() {
    const out = [];
    const st = store();
    const push = (s, to, kind, label) => { if (to) out.push({ from: s.id, to, kind, label }); };
    scenes().forEach(s => {
      gotos(s.actions).forEach(a => push(s, a.target, 'choice', 'on arrival'));
      s.uses.forEach(u => gotos(u.actions).forEach(a =>
        push(s, a.target, 'choice', 'use ' + ((st.game.items.find(i => i.id === u.item) || {}).name || 'item'))));

      if (s.type === 'logic') {
        s.branches.forEach((br, i) => push(s, br.target, 'logic',
          br.conditions.length === 1 ? st.describe(br.conditions[0]) : br.conditions.length ? `check ${i + 1}` : 'always'));
        push(s, s.otherwise, 'logic', 'otherwise');
      } else if (s.type === 'deduction') {
        push(s, s.end.target, 'end', 'answered');
      } else if (s.type === 'closeup') {
        if (s.whenClosed.action === 'goto') push(s, s.whenClosed.target, 'end', 'when closed');
        gotos(s.clickActions).forEach(a => push(s, a.target, 'choice', 'clicked'));
        gotos(s.linger.actions).forEach(a => push(s, a.target, 'choice', 'after a while'));
        s.pages.forEach(pg => (pg.clues || []).forEach(c => gotos(c.actions).forEach(a => push(s, a.target, 'choice', c.name || 'clue'))));
      } else if (s.type === 'puzzle') {
        if (s.whenClosed.action === 'goto') push(s, s.whenClosed.target, 'end', 'when closed');
        gotos(s.solvedActions).forEach(a => push(s, a.target, 'end', 'solved'));
      } else if (s.type === 'gallery') {
        s.tiles.forEach((t, i) => gotos(t.actions).forEach(a => push(s, a.target, 'choice', t.label || `video ${i + 1}`)));
        s.choices.forEach(c => push(s, c.target, 'choice', c.label || '…'));
      } else if (s.type === 'panels') {
        s.panels.forEach(p => gotos(p.actions).forEach(a => push(s, a.target, 'choice', p.name || 'panel')));
        s.moments.forEach((m, i) => gotos(m.actions).forEach(a => push(s, a.target, 'end', m.name || `moment ${i + 1}`)));
        s.choices.forEach(c => push(s, c.target, 'choice', c.label || '…'));
        if (s.timer.enabled) push(s, s.timer.target, 'timer', `after ${s.timer.seconds}s`);
      } else if (s.type === 'hotspots') {
        s.hotspots.forEach(h => gotos(h.actions).forEach(a => push(s, a.target, 'choice', h.name || 'hotspot')));
      } else {
        s.choices.forEach(c => push(s, c.target, 'choice', c.label || '…'));
        if (s.timer.enabled) push(s, s.timer.target, 'timer', `after ${s.timer.seconds}s`);
        if (s.media.type === 'video' && !s.media.loop && s.whenEnds.action === 'goto') push(s, s.whenEnds.target, 'end', 'then');
      }
    });
    // Spread out links that share the same two scenes
    const groups = {};
    out.forEach(l => { (groups[l.from + '>' + l.to] = groups[l.from + '>' + l.to] || []).push(l); });
    Object.values(groups).forEach(g => g.forEach((l, i) => { l.offset = (i - (g.length - 1) / 2) * 34; }));
    // Stagger labels along links leaving the same scene so they don't stack up
    const leaving = {};
    out.forEach(l => {
      const n = leaving[l.from] = (leaving[l.from] || 0) + 1;
      l.labelAt = 0.5 + (((n - 1) % 3) - 1) * 0.14;
    });
    return out;
  }

  function curve(a, b, offset) {
    if (a === b) {   // loops back to itself
      const lift = 80 + Math.abs(offset);
      return [
        { x: a.x + NODE_W, y: a.y + 40 }, { x: a.x + NODE_W + 90, y: a.y - lift },
        { x: a.x - 90, y: a.y - lift },   { x: a.x, y: a.y + 40 },
      ];
    }
    const p0 = { x: a.x + NODE_W, y: a.y + NODE_H / 2 };
    const p3 = { x: b.x,          y: b.y + NODE_H / 2 };
    if (p3.x < p0.x + 40) {   // leads backwards: swing out and round rather than cutting through the cards
      const bow = Math.abs(p3.y - p0.y) < NODE_H ? NODE_H + 40 : 0;
      return [p0, { x: p0.x + 150, y: p0.y + bow + offset }, { x: p3.x - 150, y: p3.y + bow + offset }, p3];
    }
    const dx = Math.max(70, Math.abs(p3.x - p0.x) / 2);
    return [p0, { x: p0.x + dx, y: p0.y + offset }, { x: p3.x - dx, y: p3.y + offset }, p3];
  }

  function bezier(p, t) {
    const u = 1 - t;
    return {
      x: u*u*u*p[0].x + 3*u*u*t*p[1].x + 3*u*t*t*p[2].x + t*t*t*p[3].x,
      y: u*u*u*p[0].y + 3*u*u*t*p[1].y + 3*u*t*t*p[2].y + t*t*t*p[3].y,
    };
  }

  // ── Drawing ──────────────────────────────────────────────────
  function draw() {
    const w = canvas.width / dpr, h = canvas.height / dpr;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.fillStyle = C.bg;
    ctx.fillRect(0, 0, w, h);
    drawGrid(w, h);

    ctx.setTransform(dpr * view.z, 0, 0, dpr * view.z, dpr * view.x, dpr * view.y);
    const list = scenes();
    reach = store().game ? window.Studio.checker.reachable(store().game) : new Set();
    const byId = {};
    list.forEach(s => { byId[s.id] = s; });

    links().forEach(l => { if (byId[l.to]) drawLink(byId[l.from], byId[l.to], l); });
    if (drag && drag.type === 'link') drawDragLink(byId[drag.from]);
    list.forEach(drawNode);
  }

  function drawGrid(w, h) {
    const step = 28 * view.z;
    if (step < 12) return;
    ctx.fillStyle = C.dot;
    for (let x = view.x % step; x < w; x += step) {
      for (let y = view.y % step; y < h; y += step) ctx.fillRect(x, y, 1.5, 1.5);
    }
  }

  function drawLink(a, b, l) {
    const p = curve(a, b, l.offset);
    const color = C[l.kind];
    ctx.strokeStyle = color;
    ctx.lineWidth = 2;
    ctx.setLineDash(l.kind === 'choice' || l.kind === 'logic' ? [] : [7, 5]);
    ctx.beginPath();
    ctx.moveTo(p[0].x, p[0].y);
    ctx.bezierCurveTo(p[1].x, p[1].y, p[2].x, p[2].y, p[3].x, p[3].y);
    ctx.stroke();
    ctx.setLineDash([]);

    // Arrowhead, pointing along the end of the curve
    const ang = Math.atan2(p[3].y - p[2].y, p[3].x - p[2].x);
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.moveTo(p[3].x, p[3].y);
    ctx.lineTo(p[3].x - 11 * Math.cos(ang - 0.4), p[3].y - 11 * Math.sin(ang - 0.4));
    ctx.lineTo(p[3].x - 11 * Math.cos(ang + 0.4), p[3].y - 11 * Math.sin(ang + 0.4));
    ctx.closePath();
    ctx.fill();

    // Label pill at the midpoint
    const mid = bezier(p, a === b ? 0.5 : l.labelAt);
    const text = clip(l.label, 24);
    ctx.font = '12px system-ui, sans-serif';
    const tw = ctx.measureText(text).width + 16;
    roundRect(mid.x - tw / 2, mid.y - 11, tw, 22, 11);
    ctx.fillStyle = C.labelBg;
    ctx.fill();
    ctx.strokeStyle = color;
    ctx.lineWidth = 1;
    ctx.stroke();
    ctx.fillStyle = C.text;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(text, mid.x, mid.y + 0.5);
  }

  function drawDragLink(a) {
    if (!a) return;
    ctx.strokeStyle = C.accent;
    ctx.lineWidth = 2;
    ctx.setLineDash([6, 5]);
    ctx.beginPath();
    ctx.moveTo(a.x + NODE_W, a.y + NODE_H / 2);
    ctx.lineTo(mouse.x, mouse.y);
    ctx.stroke();
    ctx.setLineDash([]);
  }

  function drawNode(s) {
    const st = store();
    const isSelected = st.selected === s.id;
    const isTarget   = drag && drag.type === 'link' && hover === s.id;
    ctx.save();
    if (!reach.has(s.id) && !isSelected) ctx.globalAlpha = 0.45;   // nothing leads here yet

    ctx.shadowColor = 'rgba(0,0,0,0.45)';
    ctx.shadowBlur = 14;
    ctx.shadowOffsetY = 4;
    roundRect(s.x, s.y, NODE_W, NODE_H, 10);
    ctx.fillStyle = C.card;
    ctx.fill();
    ctx.shadowColor = 'transparent';

    // Thumbnail
    ctx.save();
    roundRect(s.x, s.y, NODE_W, NODE_H, 10);
    ctx.clip();
    ctx.fillStyle = C.thumb;
    ctx.fillRect(s.x, s.y, NODE_W, THUMB_H);
    const thumb = thumbFor(s);
    if (s.type === 'logic') {   // never seen by the player, so no picture: show what it checks instead
      ctx.fillStyle = '#211c2b';
      ctx.fillRect(s.x, s.y, NODE_W, THUMB_H);
      ctx.fillStyle = C.logic;
      ctx.font = '600 28px system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('◆', s.x + NODE_W / 2, s.y + 46);
      ctx.fillStyle = C.muted;
      ctx.font = '12px system-ui, sans-serif';
      const n = s.branches.length;
      ctx.fillText(n ? `${n} check${n === 1 ? '' : 's'}, then otherwise` : 'No checks yet', s.x + NODE_W / 2, s.y + 82);
    } else if (thumb) {
      ctx.drawImage(thumb, s.x, s.y, NODE_W, THUMB_H);
    } else {
      ctx.fillStyle = C.muted;
      ctx.font = '12px system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      const hint = s.type === 'closeup' ? (s.pages.some(p => p.image) ? '…' : 'No picture yet')
        : s.type === 'panels' ? 'Nothing in the panels yet'
        : s.media.type === 'none' ? 'No picture' : s.media.file ? '…'
        : s.type === 'hotspots' ? 'No background yet' : s.type === 'puzzle' ? 'No board yet' : `No ${s.media.type} yet`;
      ctx.fillText(hint, s.x + NODE_W / 2, s.y + THUMB_H / 2);
    }
    ctx.restore();

    // Name
    ctx.fillStyle = C.text;
    ctx.font = '600 13px system-ui, sans-serif';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillText(fitText(s.name, NODE_W - 24), s.x + 12, s.y + THUMB_H + (NODE_H - THUMB_H) / 2);

    // Badges
    if (st.game.startScene === s.id) badge(s.x + 8, s.y + 8, 'START', C.accent, '#1b1b1f');
    if (s.type === 'hotspots') badge(s.x + 8, s.y + THUMB_H - 26, 'POINT & CLICK', 'rgba(20,20,24,0.85)', C.text);
    if (s.type === 'closeup')  badge(s.x + 8, s.y + THUMB_H - 26, 'CLOSE-UP', 'rgba(20,20,24,0.85)', C.text);
    if (s.type === 'puzzle')   badge(s.x + 8, s.y + THUMB_H - 26, 'PUZZLE', 'rgba(20,20,24,0.85)', C.text);
    if (s.type === 'deduction') badge(s.x + 8, s.y + THUMB_H - 26, 'QUESTIONS', 'rgba(20,20,24,0.85)', C.text);
    if (s.type === 'gallery')  badge(s.x + 8, s.y + THUMB_H - 26, 'VIDEO WALL', 'rgba(20,20,24,0.85)', C.text);
    if (s.type === 'panels')   badge(s.x + 8, s.y + THUMB_H - 26, 'PANELS', 'rgba(20,20,24,0.85)', C.text);
    if (s.type === 'logic')    badge(s.x + 8, s.y + THUMB_H - 26, 'LOGIC', 'rgba(20,20,24,0.85)', C.logic);
    if (st.problems(s).length) {
      ctx.fillStyle = C.warn;
      ctx.beginPath();
      ctx.arc(s.x + NODE_W - 16, s.y + 16, 9, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#1b1b1f';
      ctx.font = '700 13px system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('!', s.x + NODE_W - 16, s.y + 16.5);
    }

    ctx.restore();

    // Outline
    roundRect(s.x, s.y, NODE_W, NODE_H, 10);
    ctx.lineWidth = isSelected || isTarget ? 2.5 : 1;
    ctx.strokeStyle = isSelected || isTarget ? C.accent : C.cardLine;
    ctx.stroke();
    if (playing === s.id) {
      roundRect(s.x - 5, s.y - 5, NODE_W + 10, NODE_H + 10, 14);
      ctx.lineWidth = 2;
      ctx.strokeStyle = C.playing;
      ctx.stroke();
    }

    // Link handle
    if ((isSelected || hover === s.id) && !(drag && drag.type === 'link' && drag.from !== s.id)) {
      const px = s.x + NODE_W, py = s.y + NODE_H / 2;
      ctx.beginPath();
      ctx.arc(px, py, PORT_R, 0, Math.PI * 2);
      ctx.fillStyle = hoverPort && hover === s.id ? '#ffd27a' : C.accent;
      ctx.fill();
      ctx.strokeStyle = '#1b1b1f';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(px - 5, py); ctx.lineTo(px + 5, py);
      ctx.moveTo(px, py - 5); ctx.lineTo(px, py + 5);
      ctx.stroke();
    }
  }

  function badge(x, y, text, bg, fg) {
    ctx.font = '700 10px system-ui, sans-serif';
    const w = ctx.measureText(text).width + 12;
    roundRect(x, y, w, 18, 4);
    ctx.fillStyle = bg;
    ctx.fill();
    ctx.fillStyle = fg;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillText(text, x + 6, y + 9.5);
  }

  function roundRect(x, y, w, h, r) {
    ctx.beginPath();
    ctx.roundRect(x, y, w, h, r);
  }

  const clip = (text, n) => (text.length > n ? text.slice(0, n - 1) + '…' : text);

  function fitText(text, maxWidth) {
    if (ctx.measureText(text).width <= maxWidth) return text;
    let t = text;
    while (t.length > 1 && ctx.measureText(t + '…').width > maxWidth) t = t.slice(0, -1);
    return t + '…';
  }

  // ── Hit testing ──────────────────────────────────────────────
  function nodeAt(p) {
    const list = scenes();
    for (let i = list.length - 1; i >= 0; i--) {   // topmost first
      const s = list[i];
      if (p.x >= s.x && p.x <= s.x + NODE_W && p.y >= s.y && p.y <= s.y + NODE_H) return s;
    }
    return null;
  }

  function portAt(p) {
    const id = [hover, store().selected].find(i => {
      const s = store().scene(i);
      return s && Math.hypot(p.x - (s.x + NODE_W), p.y - (s.y + NODE_H / 2)) <= PORT_R + 3;
    });
    return id ? store().scene(id) : null;
  }

  // ── Mouse ────────────────────────────────────────────────────
  function onDown(e) {
    if (e.button !== 0 || !store().game) return;
    hideMenu();
    if (document.activeElement && document.activeElement.blur) document.activeElement.blur();
    const { sx, sy } = eventPos(e);
    const p = toWorld(sx, sy);
    const port = portAt(p);
    const node = nodeAt(p);
    if (port) {
      drag = { type: 'link', from: port.id };
    } else if (node) {
      store().select(node.id);
      drag = { type: 'node', id: node.id, dx: p.x - node.x, dy: p.y - node.y, moved: false };
    } else {
      drag = { type: 'pan', sx, sy, vx: view.x, vy: view.y, moved: false };
    }
    document.body.classList.add('dragging');   // lets the mouse-up through even over the preview
    redraw();
  }

  function onMove(e) {
    if (!store().game) return;
    const { sx, sy } = eventPos(e);
    const p = toWorld(sx, sy);
    mouse = p;

    if (drag && e.buttons === 0) {   // the button was let go somewhere we couldn't see: drop the drag
      const d = drag;
      drag = null;
      document.body.classList.remove('dragging');
      if (d.type === 'node' && d.moved) store().commit('edit');
      redraw();
      return;
    }
    if (drag && drag.type === 'node') {
      const s = store().scene(drag.id);
      const x = Math.round(p.x - drag.dx), y = Math.round(p.y - drag.dy);
      if (s && (x !== s.x || y !== s.y)) { s.x = x; s.y = y; drag.moved = true; }
    } else if (drag && drag.type === 'pan') {
      if (Math.abs(sx - drag.sx) + Math.abs(sy - drag.sy) > 3) drag.moved = true;
      view.x = drag.vx + sx - drag.sx;
      view.y = drag.vy + sy - drag.sy;
    } else if (!drag && e.target !== canvas) {
      if (hover) { hover = null; redraw(); }
      return;
    }

    const node = nodeAt(p);
    hoverPort = !!portAt(p);
    hover = node ? node.id : (hoverPort ? hover : null);
    canvas.style.cursor = drag && drag.type === 'pan' ? 'grabbing'
      : hoverPort || (drag && drag.type === 'link') ? 'crosshair'
      : node ? 'move' : 'default';
    redraw();
  }

  function onUp(e) {
    if (!drag) return;
    const d = drag;
    drag = null;
    document.body.classList.remove('dragging');
    const st = store();
    if (d.type === 'node') {
      if (d.moved) st.commit('edit');
    } else if (d.type === 'pan') {
      if (!d.moved) st.select(null);
    } else if (d.type === 'link' && e.target === canvas) {
      const { sx, sy } = eventPos(e);
      const p = toWorld(sx, sy);
      const from = st.scene(d.from);
      let target = nodeAt(p);
      if (!target && Math.hypot(p.x - (from.x + NODE_W), p.y - (from.y + NODE_H / 2)) < 30) {
        redraw();   // let go right on the handle: nothing to do
        return;
      }
      if (!target) target = st.addScene(p.x, p.y - NODE_H / 2);
      if (from.type === 'logic') {      // the first link is "otherwise"; later ones are new checks to fill in
        if (!from.otherwise && !from.branches.length) from.otherwise = target.id;
        else from.branches.push({ id: st.uid('branch'), match: 'all', conditions: [], target: target.id });
      } else if (from.type === 'gallery') {   // a new tile that leads there (it still needs its video)
        from.tiles.push({ id: st.uid('tile'), label: target.name, video: '', poster: '', from: 0, cols: 1, rows: 1, condition: null,
          actions: [Object.assign(st.emptyAction('goto'), { target: target.id })] });
      } else if (from.type === 'deduction') {
        from.end.target = target.id;
      } else if (from.type === 'puzzle') {   // where solving it takes the player
        from.solvedActions.push(Object.assign(st.emptyAction('goto'), { target: target.id }));
      } else if (from.type === 'closeup') {   // where the player goes when they close it
        from.whenClosed = { action: 'goto', target: target.id };
      } else if (from.type === 'hotspots') {   // a new clickable area that leads there; arrange it on the stage
        const hs = st.addHotspot(from, 'To ' + target.name);
        hs.actions.push(Object.assign(st.emptyAction('goto'), { target: target.id }));
      } else {
        st.addChoice(from, target.id, target.name);
      }
      st.select(from.id);
      st.commit('structure');
    }
    redraw();
  }

  function onDouble(e) {
    if (!store().game) return;
    const { sx, sy } = eventPos(e);
    const p = toWorld(sx, sy);
    const node = nodeAt(p);
    if (node) { if (store().hasStage(node)) store().setView('stage', node.id); return; }
    newSceneAt(p.x - NODE_W / 2, p.y - NODE_H / 2);
  }

  function onWheel(e) {
    e.preventDefault();
    const { sx, sy } = eventPos(e);
    zoomAt(sx, sy, e.deltaY < 0 ? 1.1 : 1 / 1.1);
  }

  function zoomAt(sx, sy, factor) {
    const z = Math.min(2, Math.max(0.25, view.z * factor));
    const p = toWorld(sx, sy);
    view.z = z;
    view.x = sx - p.x * z;
    view.y = sy - p.y * z;
    redraw();
  }

  function zoom(factor) {
    zoomAt(canvas.clientWidth / 2, canvas.clientHeight / 2, factor);
  }

  /** Frame every scene in view. */
  function fit() {
    const list = scenes();
    if (!list.length) return;
    const w = canvas.clientWidth, h = canvas.clientHeight;
    const minX = Math.min(...list.map(s => s.x)), maxX = Math.max(...list.map(s => s.x + NODE_W));
    const minY = Math.min(...list.map(s => s.y)), maxY = Math.max(...list.map(s => s.y + NODE_H));
    view.z = Math.min(1, Math.max(0.25, Math.min((w - 160) / (maxX - minX), (h - 160) / (maxY - minY))));
    view.x = (w - (minX + maxX) * view.z) / 2;
    view.y = (h - (minY + maxY) * view.z) / 2;
    redraw();
  }

  // ── Actions ──────────────────────────────────────────────────
  function newSceneAt(x, y, type) {
    const s = store().addScene(x, y, null, type);
    store().select(s.id);
    store().commit('structure');
    return s;
  }

  /** New scene in the middle of whatever is in view (toolbar button). */
  function newSceneInView(type) {
    const p = toWorld(canvas.clientWidth / 2, canvas.clientHeight / 2);
    const n = scenes().length;
    return newSceneAt(p.x - NODE_W / 2 + (n % 5) * 24, p.y - NODE_H / 2 + (n % 5) * 24, type);
  }

  async function removeScene(id) {
    const s = store().scene(id);
    if (!s) return;
    const undo = (window.studio && window.studio.platform === 'darwin') ? '⌘Z' : 'Ctrl+Z';
    const sure = await window.Studio.app.ask(`Delete the scene “${s.name}”?`,
      `Any links that lead to it will be cleared. You can undo this with ${undo}.`, 'Delete scene');
    if (!sure || !store().scene(id)) return;
    store().deleteScene(id);
    store().commit('structure');
  }

  function duplicate(id) {
    const copy = store().duplicateScene(id);
    if (!copy) return;
    store().select(copy.id);
    store().commit('structure');
  }

  function setPlaying(id) {
    playing = id;
    redraw();
  }

  // ── Right-click menu ─────────────────────────────────────────
  function onContext(e) {
    e.preventDefault();
    if (!store().game) return;
    const { sx, sy } = eventPos(e);
    const p = toWorld(sx, sy);
    const node = nodeAt(p);
    const items = [];
    if (node) {
      store().select(node.id);
      if (store().hasStage(node)) items.push([node.type === 'puzzle' ? 'Arrange this puzzle' : node.type === 'panels' ? 'Arrange these panels' : 'Arrange this scene', () => store().setView('stage', node.id)]);
      if (store().game.startScene !== node.id) {
        items.push(['Make this the start scene', () => { store().game.startScene = node.id; store().commit('structure'); }]);
      }
      items.push(['Duplicate', () => duplicate(node.id)]);
      items.push(['Delete', () => removeScene(node.id)]);
    } else {
      items.push(['New video scene here', () => newSceneAt(p.x - NODE_W / 2, p.y - NODE_H / 2)]);
      items.push(['New point-and-click scene here', () => newSceneAt(p.x - NODE_W / 2, p.y - NODE_H / 2, 'hotspots')]);
      items.push(['New close-up here', () => newSceneAt(p.x - NODE_W / 2, p.y - NODE_H / 2, 'closeup')]);
      items.push(['New puzzle here', () => newSceneAt(p.x - NODE_W / 2, p.y - NODE_H / 2, 'puzzle')]);
      items.push(['New questions scene here', () => newSceneAt(p.x - NODE_W / 2, p.y - NODE_H / 2, 'deduction')]);
      items.push(['New logic scene here', () => newSceneAt(p.x - NODE_W / 2, p.y - NODE_H / 2, 'logic')]);
      items.push(['New video wall here', () => newSceneAt(p.x - NODE_W / 2, p.y - NODE_H / 2, 'gallery')]);
      items.push(['New panels scene here', () => newSceneAt(p.x - NODE_W / 2, p.y - NODE_H / 2, 'panels')]);
      items.push(['Fit everything in view', fit]);
    }
    showMenu(items, e.clientX, e.clientY);
  }

  /** Pop up a small menu of [label, action] pairs at a point in the window. */
  function showMenu(items, x, y) {
    menuEl.innerHTML = '';
    items.forEach(([label, fn]) => {
      const b = document.createElement('button');
      b.textContent = label;
      b.addEventListener('click', () => { hideMenu(); fn(); });
      menuEl.appendChild(b);
    });
    menuEl.hidden = false;
    menuEl.style.left = Math.min(x, window.innerWidth  - menuEl.offsetWidth  - 8) + 'px';
    menuEl.style.top  = Math.min(y, window.innerHeight - menuEl.offsetHeight - 8) + 'px';
  }

  function hideMenu() { menuEl.hidden = true; }

  // ── Files dropped from the desktop ───────────────────────────
  // On a scene: becomes that scene's video/image. On empty space: one new scene per file.
  async function onDrop(e) {
    e.preventDefault();
    const st = store();
    if (!st.game || !window.studio) return;
    const paths = [...e.dataTransfer.files].map(f => window.studio.pathForFile(f)).filter(Boolean);
    if (!paths.length) return;
    const { sx, sy } = eventPos(e);
    const p = toWorld(sx, sy);
    const onto = nodeAt(p);

    const imported = await window.studio.importMedia(st.dir, paths);
    const subs = imported.find(m => m.kind === 'subtitles');
    if (subs && onto && onto.type === 'video') {
      onto.subtitles.file = subs.file;
      onto.subtitles.cues = st.parseSubtitles(await window.studio.readText(st.dir, subs.file));
      st.select(onto.id);
      st.commit('structure');
      window.Studio.app.toast(`Subtitles added to “${onto.name}” (${onto.subtitles.cues.length} lines).`);
      return;
    }
    const media = imported.filter(m => m.kind === 'video' || m.kind === 'image');
    if (!media.length) {
      window.Studio.app.toast('Drop video or image files here. Music is added in a scene’s Music section.');
      return;
    }
    if (onto && onto.type === 'gallery') {
      media.filter(m => m.kind === 'video').forEach(m => onto.tiles.push({ id: st.uid('tile'), label: m.name, video: m.file, poster: '',
        from: 0, cols: 1, rows: 1, condition: null, actions: [] }));
      st.select(onto.id);
    } else if (onto && onto.type === 'panels') {   // into the empty panels first, then new ones
      st.select(onto.id);
      media.forEach(m => {
        const p = onto.panels.find(x => x.kind !== 'text' && !x.file) || st.addPanel(onto, 'media', m.name);
        p.file = m.file;
      });
    } else if (onto && onto.type === 'puzzle') {   // a picture becomes the board
      const pic = media.find(m => m.kind === 'image');
      if (pic) { onto.media.type = 'image'; onto.media.file = pic.file; }
      st.select(onto.id);
    } else if (onto && onto.type === 'closeup') {
      media.filter(m => m.kind === 'image').forEach(m => onto.pages.push({ id: st.uid('page'), image: m.file }));
      st.select(onto.id);
    } else if (onto) {
      onto.media.type = media[0].kind;
      onto.media.file = media[0].file;
      st.select(onto.id);
    } else {
      media.forEach((m, i) => {
        const s = st.addScene(p.x - NODE_W / 2 + i * (NODE_W + 60), p.y - NODE_H / 2, m.name);
        s.media.type = m.kind;
        s.media.file = m.file;
        if (i === media.length - 1) st.select(s.id);
      });
    }
    st.commit('structure');
  }

  /** Bring a scene into the middle of the view (used by the project check). */
  function focus(id) {
    const s = store().scene(id);
    if (!s) return;
    view.x = canvas.clientWidth  / 2 - (s.x + NODE_W / 2) * view.z;
    view.y = canvas.clientHeight / 2 - (s.y + NODE_H / 2) * view.z;
    redraw();
  }

  return { _view: () => view, focus, init, redraw, fit, zoom, newSceneInView, removeScene, duplicate, setPlaying, showMenu, NODE_W, NODE_H };
})();
