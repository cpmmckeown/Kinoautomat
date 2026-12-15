/**
 * Kinoautomat — Runtime Player
 *
 * Plays a game described by a game.json object. This file (plus
 * player.css) is everything an exported game needs: it has no
 * dependencies and knows nothing about the editor.
 *
 *   const player = FMVPlayer.mount(element, game, { baseUrl: '' });
 *   player.start();
 *
 * Scene types:
 *   video     a video or image with choices, countdown, music
 *   hotspots  a point-and-click picture with clickable hotspots and the inventory
 *   closeup   a picture (or several) looked at closely, laid over the scene underneath
 *   deduction a run of questions over a background; answers can be remembered and scored
 *   logic     never shown: checks conditions and passes the player straight on
 *   gallery   a "video wall": several clips laid out as tiles or a grid, each playing when hovered
 *   puzzle    a board with slots that items from the inventory go into, laid over the scene
 *             underneath like a close-up; when every slot is filled (in order, if that matters)
 *             its "when solved" actions run
 *   panels    videos, pictures and words in boxes that appear, move and change size, one "moment" after another
 *
 * Conversations aren't a scene type: lines said by characters (portrait, name, typed-out text) play over
 * a video or point-and-click scene, or from a "Have a conversation" action. See "Conversations" below.
 */
(function () {
  'use strict';

  const FONTS = {
    system:       { stack: "system-ui, -apple-system, 'Segoe UI', sans-serif" },
    // These ship with the game in fonts/ (see scripts/fetch-fonts.js), so no internet is needed
    cinzel:       { stack: "'Cinzel', serif",                    bundled: true },
    playfair:     { stack: "'Playfair Display', Georgia, serif", bundled: true },
    inter:        { stack: "'Inter', Arial, sans-serif",         bundled: true },
    limelight:    { stack: "'Limelight', serif",                 bundled: true },
    notable:      { stack: "'Notable', Impact, sans-serif",      bundled: true },
    vt323:        { stack: "'VT323', monospace",                 bundled: true },
    'press-start':{ stack: "'Press Start 2P', monospace",        bundled: true },
    // Fonts already on most computers. Each lists look-alikes, then a general kind, for computers
    // (and phones) that don't have it, so the game always shows something close.
    arial:        { stack: "Arial, Helvetica, 'Liberation Sans', sans-serif" },
    helvetica:    { stack: "Helvetica, Arial, 'Liberation Sans', sans-serif" },
    verdana:      { stack: "Verdana, Geneva, 'DejaVu Sans', sans-serif" },
    tahoma:       { stack: "Tahoma, Verdana, 'DejaVu Sans', sans-serif" },
    trebuchet:    { stack: "'Trebuchet MS', 'Lucida Grande', Helvetica, sans-serif" },
    'gill-sans':  { stack: "'Gill Sans', 'Gill Sans MT', Calibri, sans-serif" },
    'arial-black':{ stack: "'Arial Black', 'Arial Bold', Gadget, Arial, sans-serif" },
    impact:       { stack: "Impact, Haettenschweiler, 'Arial Narrow Bold', 'Arial Black', sans-serif" },
    georgia:      { stack: "Georgia, 'Times New Roman', 'Liberation Serif', serif" },
    times:        { stack: "'Times New Roman', Times, 'Liberation Serif', serif" },
    palatino:     { stack: "Palatino, 'Palatino Linotype', 'Book Antiqua', Georgia, serif" },
    garamond:     { stack: "Garamond, 'EB Garamond', Baskerville, 'Times New Roman', serif" },
    courier:      { stack: "'Courier New', Courier, 'Liberation Mono', monospace" },
    'lucida-console': { stack: "'Lucida Console', Monaco, 'DejaVu Sans Mono', monospace" },
    'comic-sans': { stack: "'Comic Sans MS', 'Comic Sans', 'Chalkboard SE', 'Comic Neue', cursive" },
    'brush-script': { stack: "'Brush Script MT', 'Brush Script Std', 'Segoe Script', cursive" },
  };
  // If the Maker's own font file can't load, this is used instead
  const FALLBACK = "system-ui, -apple-system, 'Segoe UI', sans-serif";


  function el(tag, cls) {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    return e;
  }

  function rgba(hex, alpha) {
    const m = /^#?([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(hex || '');
    const c = m ? m.slice(1).map(x => parseInt(x, 16)) : [80, 80, 80];
    return `rgba(${c[0]},${c[1]},${c[2]},${alpha})`;
  }

  class Player {
    constructor(root, game, opts) {
      this.root    = root;
      this.opts    = opts || {};
      this.muted   = !!this.opts.muted;
      this.token   = 0;       // bumped on every scene change; stale callbacks compare against it
      this.vars    = {};
      this.current = null;
      this.layers  = [];      // media elements currently on screen
      this.pending = null;    // media element still loading
      this.video   = null;
      this.music   = null;
      this.musicFile = null;
      this.timers  = [];
      this.choicesShown = false;
      this.pendingTarget = null;   // a choice made in "wait for the video to finish" mode
      this.items   = [];           // ids of items being carried, in pick-up order
      this.found   = new Set();    // every item ever picked up (even if since used up)
      this.closeup = null;         // id of the close-up (or puzzle) scene that's open over the current scene
      this.pageAt  = {};           // close-up scene id → which of its pictures is showing
      this.placed  = {};           // puzzle scene id → ids of its filled slots, in the order they were filled
      this.holding = null;         // id of the item picked out of the inventory to put in a puzzle slot
      this.tr      = { type: 'cut', ms: 0 };   // the transition into the current scene
      this.fadeUntil = 0;
      this.whenArrived = null;     // run once the new scene's picture is actually on screen
      this.hops    = 0;            // logic scenes passed through in a row (to catch endless loops)
      this.quiz    = null;         // { index, picked: [answer…] } while a deduction scene is running
      this.sfx     = {};           // file → Audio, kept so a sound starts the instant it's needed
      this.hovering = null;        // the hover sound that's playing, so it can stop when the mouse leaves
      this.ctx     = undefined;    // Web Audio context: undefined = not tried yet, false = can't be used here
      this.musicGain = null;       // the music's volume control when it runs through Web Audio
      this.musicBase = 1;          // the track's own volume, before ducking
      this.duck    = 1;            // 1 = music at full, lower while a clip is talking
      this.duckTimer = null;
      this.musicSpec = null;       // { file, loop, volume } of the track playing, so a save can restart it
      this.paused  = false;
      this.talk    = null;         // the conversation on screen: { lines, at, done, … }
      this.held    = null;         // a scene's own conversation, not finished yet, and what's waiting for it: { started, then, final }
      this.voice   = null;         // the recorded line being played
      this.panels  = null;         // a panels scene being played: { at, els, waited, busy, … }
      this.holdAt  = null;         // the editor is showing this moment of a panels scene, without playing on

      root.classList.add('fmv-root');
      root.innerHTML = '';
      this.stage     = el('div', 'fmv-stage');
      this.mediaBox  = el('div', 'fmv-layer');
      this.timerEl   = el('div', 'fmv-timer');
      this.timerBar  = el('div', 'fmv-timer-bar');
      this.choicesEl = el('div', 'fmv-choices');
      this.promptEl  = el('div', 'fmv-prompt');
      this.subsEl    = el('div', 'fmv-subs');
      this.subsText  = el('span');
      this.subsEl.appendChild(this.subsText);
      this.hotspotsEl = el('div', 'fmv-hotspots');
      this.frameEl   = el('div', 'fmv-frame');   // what stays on screen: titles, scores and so on (see _renderFrame)
      this.frameEls  = new Map();
      this.sayEl     = el('div', 'fmv-say');
      this.invEl     = el('div', 'fmv-inventory');
      this.bagEl     = el('button', 'fmv-bag');
      this.bagEl.setAttribute('aria-label', 'Inventory');
      this.bagEl.addEventListener('click', () => this._toggleInventory());
      this.invEl.addEventListener('click', e => { if (e.target === this.invEl) this._toggleInventory(false); });
      this.noteEl    = el('div', 'fmv-note');
      this.menuEl    = el('div', 'fmv-menu');
      this.closeEl   = el('div', 'fmv-closeup');
      this.closeBox  = el('div', 'fmv-closeup-box');
      this.closePic  = el('img', 'fmv-closeup-pic');
      this.closePic.alt = '';
      this.closePic.draggable = false;
      this.lensEl    = el('div', 'fmv-lens');
      this.closeX    = el('button', 'fmv-closeup-x');
      this.closeX.textContent = '×';
      this.closeX.setAttribute('aria-label', 'Close');
      this.marksEl   = el('div', 'fmv-marks');
      this.lensMarks = el('div', 'fmv-lens-marks');
      this.lensEl.appendChild(this.lensMarks);
      this.closeBox.append(this.closePic, this.marksEl, this.lensEl);
      // A puzzle's board fills the screen: its picture, the pieces put in so far, and the slots to click on top
      this.boardEl   = el('div', 'fmv-board');
      this.boardPic  = el('img', 'fmv-board-pic');
      this.boardPic.alt = '';
      this.boardPic.draggable = false;
      this.piecesEl  = el('div', 'fmv-pieces');
      this.slotsEl   = el('div', 'fmv-slots');
      this.handEl    = el('img', 'fmv-hand');   // the item being held follows the mouse
      this.handEl.alt = '';
      this.handEl.draggable = false;
      this.boardEl.append(this.boardPic, this.piecesEl, this.slotsEl, this.handEl);
      this.boardEl.addEventListener('click', e => { if (!e.target.closest('.fmv-slot')) this._letGo(); });
      this.boardEl.addEventListener('pointermove', e => this._moveHand(e));
      this.closeEl.append(this.closeBox, this.boardEl, this.closeX);
      this.closeEl.addEventListener('click', e => { if (e.target === this.closeEl) this._closeCloseup(); });
      this.closeX.addEventListener('click', () => this._closeCloseup());
      this.closePic.addEventListener('click', () => this._clickCloseup());
      this.closePic.addEventListener('mousemove', e => this._inspect(e));
      this.closePic.addEventListener('mouseleave', () => { this.lensEl.classList.remove('on'); this._light(null); });
      // Conversations: covers the screen so a click anywhere moves on
      this.talkEl    = el('div', 'fmv-talk');
      this.talkBox   = el('div', 'fmv-talk-box');
      this.talkPic   = el('img', 'fmv-talk-pic');
      this.talkPic.alt = '';
      this.talkPic.draggable = false;
      this.talkPic.addEventListener('error', () => { this.badPic = this.talkPic.getAttribute('src'); this.talkBox.classList.remove('pictured'); });
      this.talkPanel = el('div', 'fmv-talk-panel');
      this.talkName  = el('div', 'fmv-talk-name');
      this.talkText  = el('div', 'fmv-talk-text');
      this.talkText.setAttribute('aria-hidden', 'true');   // screen readers get the whole line at once instead
      this.talkShown = el('span');
      this.talkRest  = el('span', 'fmv-talk-rest');        // not typed yet: takes up its space, so nothing jumps
      this.talkText.append(this.talkShown, this.talkRest);
      this.talkSaid  = el('div', 'fmv-talk-said');
      this.talkSaid.setAttribute('aria-live', 'polite');
      this.talkPanel.append(this.talkName, this.talkText, el('span', 'fmv-talk-more'));
      this.talkBox.append(this.talkPic, this.talkPanel);
      this.talkEl.append(this.talkBox, this.talkSaid);
      this.talkEl.addEventListener('click', () => this._advance());
      // Panels: a click anywhere can bring on the next moment
      this.hotspotsEl.addEventListener('click', () => { if (this.panels && !this.paused) this._nextMoment(true); });
      this.onKey = e => {
        if (!this.talk && this.hotspotsEl.classList.contains('next') && !this.paused && !e.repeat && !this.closeup
          && (e.key === 'Enter' || e.key === ' ') && !(e.target.closest && e.target.closest('button'))) {
          e.preventDefault();
          this._nextMoment(true);
          return;
        }
        if (!this.talk || this.paused || e.repeat || (e.key !== 'Enter' && e.key !== ' ')) return;
        if (this.menuEl.classList.contains('on') || this.gateEl.classList.contains('on')) return;
        e.preventDefault();
        this._advance();
      };
      document.addEventListener('keydown', this.onKey);
      this.gateEl    = el('button', 'fmv-gate');
      this.gateEl.textContent = 'Click to play';
      this.gateEl.addEventListener('click', () => this._openGate());
      this.timerEl.appendChild(this.timerBar);
      this.stage.append(this.mediaBox, this.hotspotsEl, this.frameEl, this.timerEl, this.promptEl, this.subsEl, this.choicesEl, this.closeEl, this.invEl, this.bagEl, this.talkEl, this.sayEl, this.noteEl);
      this.stage.appendChild(this.menuEl);
      root.append(this.stage, this.gateEl);

      root.addEventListener('pointerdown', () => this._wake());
      this.ro = new ResizeObserver(() => this._fit());
      this.ro.observe(root);
      this._setGame(game);
    }

    // ── Public API ─────────────────────────────────────────────
    /** (The editor can start a panels scene from one of its later moments.) */
    start(sceneId, moment) {
      this.holdAt = null;
      this.firstMoment = moment || 0;
      this.vars = {};
      this.items = [];
      this.found = new Set();
      this.pageAt = {};
      this.placed = {};
      this.noticed = new Set();
      this._blank();
      (this.game.variables || []).forEach(v => { this.vars[v.id] = this._typed(v, v.value); });
      this._stopMusic();
      const first = this._scene(sceneId) || this._scene(this.game.startScene) || this.game.scenes[0];
      this.goTo(first ? first.id : null);
    }

    goTo(id) {
      const scene = this._scene(id);
      if (scene && (scene.type === 'closeup' || scene.type === 'puzzle')) { this._openCloseup(scene); return; }
      if (scene && scene.type === 'logic')   { this._decide(scene); return; }
      this.hops = 0;

      const token = ++this.token;
      this._clearTimers();
      this._endTalk();
      this.held = null;
      this._hideChoices();
      this._toggleInventory(false);
      this._closeCloseup(true);
      this._clearOverlay();
      this._followSubtitles(null);
      this.bagEl.className = 'fmv-bag';
      this.pendingTarget = null;
      this.whenArrived = null;
      if (this.pending) { this._dispose(this.pending); this.pending = null; }

      // A fade through black starts straight away, while the next scene loads
      const tr = this.tr = this._transition(scene);
      this.fadeUntil = 0;
      if (tr.type === 'fade' && this.layers.length) {
        this.layers.forEach(o => { o.style.transitionDuration = tr.ms / 2 + 'ms'; o.classList.remove('on'); });
        this.fadeUntil = performance.now() + tr.ms / 2;
      }

      if (!scene) {
        this.current = null;
        this._bringIn(null, token);
        this._note('This path doesn’t lead to a scene yet.');
        return;
      }
      this.current = scene.id;
      this._note('');
      this._frameIn(tr);
      this._autosave(scene);
      if (this._run(scene.actions)) return;   // an action sent the player somewhere else
      this._applyMusic(scene);
      this._showMedia(scene, token);
      if (this.opts.onScene) this.opts.onScene(scene.id);
    }

    /** Clear the screen completely (a new game is starting). */
    _blank() {
      this.token++;
      this._clearTimers();
      this._endTalk();
      this.held = null;
      this._hideChoices();
      this._toggleInventory(false);
      this._closeCloseup(true);
      this.layers.concat(this.pending || []).forEach(l => this._dispose(l));
      this.layers = [];
      this.pending = null;
      this.video = null;
      this.current = null;
      this._clearOverlay();
      this._followSubtitles(null);
      this.bagEl.className = 'fmv-bag';
      this._renderFrame();
    }

    /** How to move into a scene: its own setting, or the project's. */
    _transition(scene) {
      const own  = scene && scene.transition;
      const base = (this.game.theme || {}).transition || {};
      const pick = own && own.type && own.type !== 'default' ? own : base;
      const type = ['cut', 'fade', 'cross'].includes(pick.type) ? pick.type : 'fade';
      const seconds = typeof pick.seconds === 'number' ? pick.seconds : 0.6;
      return { type, ms: type === 'cut' ? 0 : Math.max(0, seconds * 1000) };
    }

    /**
     * Start an exported game: offer "Continue" if there's a save, otherwise begin.
     * (The editor's preview calls start() directly and never saves.)
     */
    boot() {
      if (this._saved()) {
        this._menu(this.game.title || '', [
          ['Continue', () => this._continue()],
          ['New game', () => { this._forget(); this.start(); }],
        ]);
      } else {
        this.start();
      }
    }

    /** Esc in an exported game: pause and show the menu, or carry on. */
    togglePause() {
      if (!this.opts.menu) return;
      if (this.paused) { this._resume(); return; }
      if (this.menuEl.classList.contains('on')) return;   // the start menu is up
      this.paused = true;
      this.wasPlaying = [...new Set([this.video, this.music, this.voice, ...this._panelVideos()])].filter(m => m && !m.paused);
      this.wasPlaying.forEach(m => m.pause());
      const items = [
        ['Carry on', () => this._resume()],
        ['Full screen', () => this.toggleFullscreen()],
        ['Start again from the beginning', () => { this._closeMenu(); this.paused = false; this._forget(); this.start(); }],
      ];
      if (this._hasSubtitles()) {
        const label = () => 'Subtitles: ' + (this.subsOn ? 'on' : 'off');
        items.splice(2, 0, [label(), button => { this.setSubtitles(!this.subsOn); button.textContent = label(); }]);
      }
      if (this.opts.desktop) items.push(['Quit', () => this.opts.desktop.quit()]);
      this._menu('Paused', items);
    }

    toggleFullscreen() {
      if (this.opts.desktop) { this.opts.desktop.toggleFullscreen(); return; }
      if (document.fullscreenElement) document.exitFullscreen();
      else if (document.documentElement.requestFullscreen) document.documentElement.requestFullscreen().catch(() => {});
    }

    /** Swap in edited game data without restarting, where possible (used by the editor preview). */
    update(game) {
      if (this.showing) {   // the Look workspace: the new look is already applied; redraw the example
        this._setGame(game);
        this.showcase(...this.showing);
        return;
      }
      const key = s => s && JSON.stringify([s.type, s.media, s.showChoices, s.timer, s.whenEnds, s.choiceMode, (s.questions || []).length,
        s.dialogue && [s.dialogue.at, s.dialogue.seconds, s.dialogue.pause, !(s.dialogue.lines || []).length]]);
      const before = key(this._scene(this.current));
      this._setGame(game);
      const now = this._scene(this.current);
      if (!now) return;
      if (this.closeup && !this._scene(this.closeup)) this._closeCloseup(true);
      if (key(now) !== before) { this.goTo(now.id); return; }
      this._renderHotspots(now);
      this._renderBag(this._active());
      this._renderFrame();
      this._refreshTalk(now);
      if (this.closeup) this._renderCloseup();
      if (this.choicesShown && this.pendingTarget === null) this._renderChoices(now);
      if (this.quiz && now.type === 'deduction') this._ask(now);   // show edits to the wording straight away
      this._syncDucking();
    }

    /** The editor's stage: show one moment of the panels scene on screen, and stay there. */
    showMoment(i, sceneId) {
      if (sceneId && sceneId !== this.current) this.start(sceneId);   // it had played on to another scene
      this.holdAt = i;
      if (!this.panels) return;   // not on screen yet: _startPanels will see holdAt
      const scene = this._scene(this.current);
      this._endTalk();
      this._hideChoices();
      this.panels.at = Math.max(0, Math.min(i, (scene.moments || []).length - 1));
      this._drawPanels(scene);
    }

    revealChoices() {
      const scene = this._scene(this.current);
      this._endTalk();
      this.held = null;
      if (scene) this._showChoices(scene, true);
    }

    setMuted(muted) {
      this.muted = !!muted;
      const scene = this._scene(this.current);
      if (this.video) this.video.muted = this.muted || !!(scene && scene.media && scene.media.muted);
      if (this.music) this.music.muted = this.muted;
      if (this.voice) this.voice.muted = this.muted;
      this._panelVideos().forEach(v => { v.muted = this.muted || v.dataset.sound !== '1'; });
    }

    setBaseUrl(url) { this.opts.baseUrl = url; }

    destroy() {
      this.token++;
      this._endTalk();
      this._clearOverlay();
      document.removeEventListener('keydown', this.onKey);
      this._clearTimers();
      this.layers.concat(this.pending || []).forEach(l => this._dispose(l));
      if (this.music) this.music.pause();
      this._stopDucking();
      clearInterval(this.subsTimer);
      Object.values(this.sfx).forEach(a => a.pause());
      if (this.ctx) this.ctx.close().catch(() => {});
      this.ro.disconnect();
      this.root.innerHTML = '';
    }

    // ── Setup ──────────────────────────────────────────────────
    _setGame(game) {
      this.game = game || { scenes: [] };
      this.game.scenes = this.game.scenes || [];
      const size = this.game.stage || {};
      this.W = size.width  || 1920;
      this.H = size.height || 1080;
      this.stage.style.width  = this.W + 'px';
      this.stage.style.height = this.H + 'px';
      this._applyTheme(this.game.theme || {});
      this._fit();
    }

    /**
     * The CSS font-family for a font choice, loading it if it needs loading. Built-in fonts come from
     * fonts/ next to the page; a Maker's own font file comes from the project's media (or, in an
     * exported game, from inside game.js, so it can't go missing).
     */
    _fontStack(key, file) {
      if (key === 'file') {
        if (!file) return FONTS.system.stack;
        const url = (this.game.fontData || {})[file] || this._url(file);
        this.fontFaces = this.fontFaces || {};
        if (!this.fontFaces[url]) {
          const name = 'KAM font ' + (Object.keys(this.fontFaces).length + 1);
          this.fontFaces[url] = name;
          try {
            // display 'block': text waits a moment for the font rather than flashing up in another one
            const face = new FontFace(name, `url("${url}")`, { display: 'block' });
            document.fonts.add(face);
            face.load().catch(() => console.warn('Kinoautomat: couldn’t load the font ' + file + '; using a plain one.'));
          } catch (e) { /* not a font: the fallback shows */ }
        }
        return `'${this.fontFaces[url]}', ${FALLBACK}`;
      }
      const font = FONTS[key] || FONTS.system;
      if (font.bundled && !document.querySelector(`link[data-fmv-font="${key}"]`)) {
        const link = document.createElement('link');
        link.rel = 'stylesheet';
        link.href = `fonts/${key}.css`;   // next to the page, in both the preview and exported games
        link.dataset.fmvFont = key;
        document.head.appendChild(link);
      }
      return font.stack;
    }

    _applyTheme(t) {
      const num = (v, d) => (typeof v === 'number' && !isNaN(v) ? v : d);
      const opacity = num(t.buttonOpacity, 0.45);
      const set = (k, v) => this.stage.style.setProperty(k, v);
      const text = this._fontStack(t.font || 'system', t.fontFile);
      set('--fmv-font', text);
      set('--fmv-title-font', t.titleFont ? this._fontStack(t.titleFont, t.titleFontFile) : text);
      set('--fmv-subs-font', t.subsGameFont ? text : FONTS.system.stack);
      set('--fmv-btn-color', t.buttonText || '#ffffff');
      set('--fmv-btn-bg', rgba(t.buttonColor || '#505050', opacity));
      set('--fmv-btn-bg-hover', t.buttonHover ? rgba(t.buttonHover, Math.max(opacity, 0.6))
        : rgba(t.buttonColor || '#505050', Math.min(1, opacity + 0.2)));
      set('--fmv-btn-radius', num(t.buttonRadius, 16) + 'px');
      set('--fmv-btn-size', num(t.buttonFontSize, 32) + 'px');
      set('--fmv-btn-width', num(t.buttonWidth, 500) + 'px');
      set('--fmv-btn-pad', num(t.buttonPadding, 20) + 'px');
      set('--fmv-btn-blur', num(t.buttonBlur, 12) + 'px');
      set('--fmv-btn-border', num(t.buttonBorderWidth, 1) + 'px solid ' + rgba(t.buttonBorderColor || '#ffffff', num(t.buttonBorderOpacity, 0.15)));
      set('--fmv-btn-shadow', rgba('#000000', num(t.buttonShadow, 0.35)));
      set('--fmv-btn-weight', t.buttonBold ? '700' : 'normal');
      set('--fmv-btn-case', t.buttonCaps ? 'uppercase' : 'none');
      set('--fmv-choices-top', num(t.choicesTop, 850) + 'px');
      set('--fmv-choices-gap', num(t.choicesGap, 18) + 'px');
      set('--fmv-timer-color', t.timerColor || '#ffffff');
      set('--fmv-timer-height', num(t.timerHeight, 8) + 'px');
      set('--fmv-timer-width', num(t.timerWidth, 800) + 'px');
      set('--fmv-prompt-color', t.promptColor || '#ffffff');
      set('--fmv-prompt-size', num(t.promptSize, 46) + 'px');
      set('--fmv-say-color', t.sayText || '#ffffff');
      set('--fmv-say-bg', rgba(t.sayColor || '#000000', num(t.sayOpacity, 0.7)));
      set('--fmv-say-radius', num(t.sayRadius, 12) + 'px');
      set('--fmv-say-size', num(t.saySize, 34) + 'px');
      const sayAt = num(t.sayOffset, 70);
      set('--fmv-say-top', t.sayPlace === 'top' ? sayAt + 'px' : t.sayPlace === 'middle' ? '50%' : 'auto');
      set('--fmv-say-bottom', t.sayPlace === 'top' || t.sayPlace === 'middle' ? 'auto' : sayAt + 'px');
      set('--fmv-say-shift', t.sayPlace === 'middle' ? '-50%' : '0');
      set('--fmv-talk-color', t.talkText || '#ffffff');
      set('--fmv-talk-bg', rgba(t.talkColor || '#000000', num(t.talkOpacity, 0.8)));
      set('--fmv-talk-size', num(t.talkSize, 38) + 'px');
      set('--fmv-talk-radius', num(t.talkRadius, 12) + 'px');
      set('--fmv-talk-border', num(t.talkBorderWidth, 0) + 'px solid ' + (t.talkBorderColor || '#ffffff'));
      set('--fmv-talk-width', num(t.talkWidth, 1300) + 'px');
      set('--fmv-talk-pic', num(t.talkPortrait, 240) + 'px');
      set('--fmv-talk-edge', num(t.talkOffset, 70) + 'px');
      set('--fmv-dim', rgba(t.dimColor || '#000000', num(t.dimOpacity, 0.8)));
      set('--fmv-title-color', t.titleColor || '#ffffff');
      set('--fmv-title-size', num(t.titleSize, 72) + 'px');
      set('--fmv-subs-color', t.subsColor || '#ffffff');
      set('--fmv-glow', t.hotspotGlow || '#ffee88');
      set('--fmv-glow-size', num(t.hotspotGlowSize, 6) + 'px');
      set('--fmv-bag-size', num((this.game.inventory || {}).size, 150) + 'px');
      const subs = this.game.subtitles || {};
      set('--fmv-subs-size', num(subs.size, 40) + 'px');
      set('--fmv-subs-offset', num(subs.offset, 60) + 'px');
      this.subsEl.className = 'fmv-subs ' + (subs.position === 'top' ? 'top' : 'bottom') + ' ' + (subs.style === 'outline' ? 'outline' : 'box');
      // The editor preview always follows the project setting; a real game keeps the player's own choice
      if (this.subsOn === undefined || !this.opts.saves) this.subsOn = this._subsPreference();
      if (this.subsText) this._showSubtitle();
    }

    _fit() {
      const w = this.root.clientWidth, h = this.root.clientHeight;
      if (!w || !h) return;
      const s = Math.min(w / this.W, h / this.H);
      this.stage.style.transform =
        `translate(${(w - this.W * s) / 2}px, ${(h - this.H * s) / 2}px) scale(${s})`;
    }

    _scene(id) { return id ? this.game.scenes.find(s => s.id === id) : null; }

    _url(file) {
      return (this.opts.baseUrl || '') + String(file).split('/').map(encodeURIComponent).join('/');
    }

    // ── Media ──────────────────────────────────────────────────
    _showMedia(scene, token) {
      const m    = scene.media || {};
      const show = scene.showChoices || { at: 'end' };
      const live = () => token === this.token;
      const hotspots  = scene.type === 'hotspots';
      const deduction = scene.type === 'deduction';
      const gallery   = scene.type === 'gallery';
      const panels    = scene.type === 'panels';
      const still = hotspots || deduction || panels;   // no choices (or, for panels, not yet), and a background video loops
      const reveal = () => {
        if (!live()) return;
        if (deduction) this._startQuestions(scene);
        else if (panels) this._startPanels(scene);
        else if (!still) hold(() => this._showChoices(scene));
      };
      // A scene's own conversation. Choices, and moving on when the video ends, wait until it's over.
      const said  = scene.dialogue || {};
      const heard = 'talk:' + scene.id;
      const talks = (scene.type === 'video' || hotspots) && (said.lines || []).length
        && !(said.once && this.noticed && this.noticed.has(heard));
      this.held = talks ? { started: false, then: null, final: false } : null;
      const hold = (fn, final) => {
        const h = this.held;
        if (!h) { fn(); return; }
        if (!h.final) { h.then = fn; h.final = !!final; }
      };
      const talk = () => {
        const h = this.held;
        if (!live() || !h || h.started) return;
        if (this.talk) {   // they're already in another conversation (they clicked someone): wait for it
          const done = this.talk.done;
          this.talk.done = () => { done(); talk(); };
          return;
        }
        h.started = true;
        if (!this.noticed) this.noticed = new Set();
        this.noticed.add(heard);
        const v = said.pause && this.video && !this.video.ended ? this.video : null;
        if (v) v.pause();
        this._talk(said.lines, () => {
          if (this.held !== h) return;
          this.held = null;
          if (v && v === this.video) this._play(v);
          if (h.then) h.then();
        });
      };
      const playsOnce = m.type === 'video' && m.file && !m.loop && !still;
      const opening   = said.at !== 'time' && !(said.at === 'end' && playsOnce);   // nothing to wait for: start with the scene
      const fit = m.fit || (hotspots ? 'cover' : 'contain');
      this.video = null;

      if (m.type === 'video' && m.file) {
        const v = el('video', 'fmv-media');
        v.playsInline = true;
        v.preload = 'auto';
        v.loop  = !!m.loop || still || gallery;
        v.style.objectFit = fit;
        v.muted = this.muted || !!m.muted;
        v.src   = this._url(m.file);
        this._tap(v);
        this._followSubtitles(v);
        this.video = v;
        this.pending = v;
        v.addEventListener('loadeddata', () => this._bringIn(v, token), { once: true });
        v.addEventListener('error', () => {
          if (!live()) return;
          this._bringIn(v, token);
          this._note(`Can’t play “${m.file}”`);
          reveal();
          talk();
        }, { once: true });
        if (talks && said.at === 'time') {
          v.addEventListener('timeupdate', () => { if (v.currentTime >= (said.seconds || 0)) talk(); });
        }
        if (show.at === 'time') {
          v.addEventListener('timeupdate', () => {
            if (!this.choicesShown && v.currentTime >= (show.seconds || 0)) reveal();
          });
        }
        v.addEventListener('ended', () => {
          if (!live()) return;
          if (this.pendingTarget !== null) { this.goTo(this.pendingTarget); return; }
          const end = scene.whenEnds || {};
          if (end.action === 'goto' && end.target) hold(() => this.goTo(end.target), true);
          else reveal();
          talk();   // "when the video ends", or a set time the video never reached
        });
        if (still || gallery || show.at === 'start' || (show.at === 'end' && m.loop)) this.whenArrived = reveal;
        if (talks && opening) { const then = this.whenArrived; this.whenArrived = () => { if (then) then(); talk(); }; }
        this.mediaBox.appendChild(v);
        if (this.tr.type !== 'fade') this._play(v);   // a fade holds the clip until the screen is black
        return;
      }

      // Stills have no "end", so anything other than a set time means as soon as they're on screen.
      this.whenArrived = show.at === 'time' && !still
        ? () => this._after((show.seconds || 0) * 1000, reveal)
        : reveal;
      if (talks) {
        const then = this.whenArrived;
        this.whenArrived = () => {
          then();
          if (opening) talk(); else this._after(said.at === 'time' ? (said.seconds || 0) * 1000 : 0, talk);
        };
      }

      if (m.type === 'image' && m.file) {
        const img = el('img', 'fmv-media');
        img.alt = '';
        img.style.objectFit = fit;
        this.pending = img;
        img.addEventListener('load',  () => this._bringIn(img, token), { once: true });
        img.addEventListener('error', () => {
          if (!live()) return;
          this._bringIn(img, token);
          this._note(`Can’t show “${m.file}”`);
        }, { once: true });
        img.src = this._url(m.file);
        this.mediaBox.appendChild(img);
      } else {
        this._bringIn(null, token);
        if (m.type === 'video' || m.type === 'image') this._note('No file chosen for this scene yet.');
      }
    }

    _play(v) {
      const p = v.play();
      if (p) p.catch(err => { if (v === this.video && err.name === 'NotAllowedError') this._showGate(); });
    }

    /**
     * Put a loaded element on screen using the scene's transition, then discard the old layers.
     *   cut    swap instantly
     *   cross  fade the new picture in over the old one
     *   fade   the old one has been fading to black since goTo(); wait for that, then fade in
     */
    _bringIn(elm, token) {
      if (token !== this.token) { if (elm) this._dispose(elm); return; }
      if (this.pending === elm) this.pending = null;
      const tr  = this.tr;
      const old = this.layers;
      this.layers = elm ? [elm] : [];
      const inMs = tr.type === 'fade' ? tr.ms / 2 : tr.ms;

      const arrive = () => {
        old.forEach(o => { if (o.tagName === 'VIDEO') o.pause(); });
        if (token !== this.token) { old.forEach(o => this._dispose(o)); return; }
        if (elm) {
          elm.style.transitionDuration = inMs + 'ms';
          if (elm.tagName === 'VIDEO' && tr.type === 'fade') this._play(elm);
          void elm.offsetWidth;   // settle the starting opacity so the fade has something to fade from
          elm.classList.add('on');
        } else {
          old.forEach(o => o.classList.remove('on'));
        }
        setTimeout(() => old.forEach(o => this._dispose(o)), tr.type === 'cross' ? inMs + 50 : 50);

        // Everything that sits on top of the picture appears with it, not before
        const scene = this._scene(this.current);
        this.hotspotsEl.style.setProperty('--fmv-in', inMs + 'ms');
        this.hotspotsEl.style.animation = 'none';
        void this.hotspotsEl.offsetWidth;
        this.hotspotsEl.style.animation = '';
        this._renderHotspots(scene);
        this._renderBag(this._active());
        const then = this.whenArrived;
        this.whenArrived = null;
        if (then) then();
      };

      const wait = Math.max(0, this.fadeUntil - performance.now());
      if (wait) setTimeout(arrive, wait); else arrive();
    }

    _dispose(elm) {
      if (elm.tagName === 'VIDEO') {
        elm.pause();
        elm.removeAttribute('src');
        elm.load();
      }
      elm.remove();
    }

    // ── Choices and countdown ─────────────────────────────────
    _showChoices(scene, force) {
      if (this.choicesShown && !force) return;
      const first = !this.choicesShown;
      this.choicesShown = true;
      this._renderChoices(scene);
      const t = scene.timer;
      if (first && t && t.enabled && t.seconds > 0) {
        this.timerEl.classList.add('on');
        this.timerBar.style.transition = 'none';
        this.timerBar.style.transform  = 'scaleX(1)';
        void this.timerBar.offsetWidth; // restart the transition
        this.timerBar.style.transition = `transform ${t.seconds}s linear`;
        this.timerBar.style.transform  = 'scaleX(0)';
        this._after(t.seconds * 1000, () => {
          this.timerEl.classList.remove('on');
          if (t.target) this._choose(scene, t.target, null);
        });
      }
    }

    _renderChoices(scene) {
      this.choicesEl.innerHTML = '';
      (scene.choices || []).filter(c => this._test(c.condition)).forEach(c => {
        const b = el('button', 'fmv-choice');
        b.textContent = this._fill(c.label) || '…';
        b.addEventListener('click', () => this._choose(scene, c.target, b));
        this._voice(b);
        this.choicesEl.appendChild(b);
      });
      this.choicesEl.classList.remove('locked');
      this.choicesEl.classList.add('on');
    }

    /** Follow a choice: straight away, or (if the scene says so) once the video has finished. */
    _choose(scene, target, button) {
      if (this.pendingTarget !== null) return;
      const v = this.video;
      const wait = scene.choiceMode === 'end' && v && !v.loop && !v.ended && !v.error;
      if (!wait) { this.goTo(target); return; }
      this.pendingTarget = target || '';
      this._clearTimers();
      this.timerEl.classList.remove('on');
      this.choicesEl.classList.add('locked');
      if (button) button.classList.add('chosen');
      this._after(button ? 900 : 0, () => this.choicesEl.classList.remove('on'));
    }

    _hideChoices() {
      this.quiz = null;
      this.promptEl.classList.remove('on');
      this.choicesShown = false;
      this.choicesEl.classList.remove('on', 'locked');
      this.choicesEl.innerHTML = '';
      this.timerEl.classList.remove('on');
    }

    _after(ms, fn) {
      const token = this.token;
      this.timers.push(setTimeout(() => { if (token === this.token) fn(); }, ms));
    }

    _clearTimers() {
      this.timers.forEach(clearTimeout);
      this.timers = [];
    }

    // ── Variables ──────────────────────────────────────────────
    _var(id) { return (this.game.variables || []).find(v => v.id === id); }

    /**
     * Text with variables filled in: "{days left}" becomes the value of the variable called "days left"
     * (capitals and spaces at the ends don't matter). Anything in curly brackets that isn't a variable's
     * name is left as it is. Yes/no variables show as "yes" or "no".
     */
    _fill(text) {
      const s = text == null ? '' : String(text);
      if (!s.includes('{')) return s;
      const vars = this.game.variables || [];
      return s.replace(/\{([^{}\n]{1,80})\}/g, (all, name) => {
        const key = name.trim().toLowerCase();
        const def = vars.find(v => String(v.name || '').trim().toLowerCase() === key);
        if (!def && key === 'scene') {   // the name players see for the scene they're in
          const here = this._scene(this.current);
          return here ? String(here.title || here.name || '') : '';
        }
        if (!def) return all;
        const v = this.vars[def.id];
        if (def.type === 'flag') return v ? 'yes' : 'no';
        if (def.type === 'number') { const n = Number(v) || 0; return String(Math.round(n * 100) / 100); }
        return v == null ? '' : String(v);
      });
    }

    /** Words already on screen that show variables, and frame pieces that are "only shown if…". */
    _varsChanged() {
      this._renderFrame();
      if (!this.panels) return;
      const scene = this._scene(this.current);
      this.panels.els.forEach((box, id) => {
        const panel = scene && (scene.panels || []).find(p => p.id === id);
        const words = box.querySelector('.fmv-panel-text');
        if (panel && words && words.textContent !== this._fill(panel.text)) words.textContent = this._fill(panel.text);
      });
    }

    _typed(def, value) {
      if (def.type === 'number') return Number(value) || 0;
      if (def.type === 'flag')   return value === true || value === 'true';
      return value == null ? '' : String(value);
    }

    /**
     * Run a list of actions in order. Returns true if one of them moved to another scene, or started a
     * conversation: then the rest of the list (and `after`, what follows the list itself) runs once it's over.
     */
    _run(actions, after) {
      const list = actions || [];
      for (let i = 0; i < list.length; i++) {
        const a = list[i];
        const rest = () => list.slice(i + 1).concat(after || []);
        if (!this._test(a.condition)) continue;
        switch (a.type || 'set') {
          case 'set': {
            const def = this._var(a.variable);
            if (!def) break;
            const now = Number(this.vars[def.id]) || 0;
            if (a.op === 'add')           this.vars[def.id] = now + (Number(a.value) || 0);
            else if (a.op === 'subtract') this.vars[def.id] = now - (Number(a.value) || 0);
            else                          this.vars[def.id] = this._typed(def, a.value);
            this._varsChanged();
            break;
          }
          case 'give':
            if (!this._item(a.item)) break;
            if (this.found.has(a.item)) {          // each item can only be picked up once
              if (a.already) this._say(this._fill(a.already));
            } else {
              this.found.add(a.item);
              this.items.push(a.item);
              this.bagEl.classList.remove('pulse');
              void this.bagEl.offsetWidth;
              this.bagEl.classList.add('pulse');
            }
            this._renderFrame();
            break;
          case 'take':
            this.items = this.items.filter(i => i !== a.item);
            this._renderFrame();
            break;
          case 'message':
            this._say(this._fill(a.text));
            break;
          case 'then':
            a.fn();
            break;
          case 'sound':
            if (a.file) this._sound(a.file);
            break;
          case 'next':
            this._turnPage();
            break;
          case 'close':
            if (this.closeup) {
              const where = this.current;
              this._closeCloseup();
              if (this.current !== where) return true;   // "when closed" sent the player elsewhere
            }
            break;
          case 'if':
            if (this._run(this._test(a.test) ? a.then : a.else, rest())) return true;
            break;
          case 'talk': {
            if (!(a.lines || []).length) break;
            const then = rest();
            this._talk(a.lines, () => {
              if (this._run(then)) return;
              // Things may have appeared, disappeared or been picked up
              if (this.panels) this._drawPanels(this._scene(this.current));
              else if (this._visibleHotspots(this._scene(this.current)).map(h => h.id).join() !== this.shownHotspots) this._renderHotspots(this._scene(this.current));
              this._renderBag(this._active());
            });
            return true;
          }
          case 'moment': {   // panels scenes: jump to another moment (just after this, so moments that point at each other can't lock up)
            const to = this.panels ? (this._scene(this.current).moments || []).findIndex(x => x.id === a.moment) : -1;
            if (to < 0) break;
            this.panels.busy = true;
            this._after(0, () => this._moment(to));
            return true;
          }
          case 'goto': {
            const target = this._scene(a.target);
            this.goTo(a.target);
            if (target && (target.type === 'closeup' || target.type === 'puzzle')) break;   // it opens over this scene, so carry on
            return true;
          }
        }
      }
      return false;
    }

    _test(cond) {
      if (!cond) return true;
      if (cond.item) {
        if (!this._item(cond.item)) return true;
        const carrying = this.items.includes(cond.item);
        const found    = this.found.has(cond.item);
        switch (cond.op) {
          case 'hasnt':    return !carrying;
          case 'found':    return found;
          case 'notfound': return !found;
          default:         return carrying;
        }
      }
      if (!cond.variable) return true;
      const def = this._var(cond.variable);
      if (!def) return true;
      const a = this.vars[def.id];
      const b = this._typed(def, cond.value);
      switch (cond.op) {
        case 'isnt': return a !== b;
        case 'gt':   return a >  b;
        case 'lt':   return a <  b;
        case 'gte':  return a >= b;
        case 'lte':  return a <= b;
        default:     return a === b;
      }
    }

    // ── Logic ──────────────────────────────────────────────────
    /** Check a logic scene's conditions in order and pass the player on. */
    _decide(scene) {
      if (++this.hops > 50) {   // logic scenes sending the player round in a circle
        this.hops = 0;
        this._note(`“${scene.name}” keeps leading back round in a loop.`);
        return;
      }
      if (this._run(scene.actions)) return;
      const branch = (scene.branches || []).find(b => this._testAll(b));
      this.goTo(branch ? branch.target : scene.otherwise);
    }

    /** A branch passes if all (or any) of its conditions do. No conditions means it always passes. */
    _testAll(branch) {
      const list = branch.conditions || [];
      if (!list.length) return true;
      return branch.match === 'any' ? list.some(c => this._test(c)) : list.every(c => this._test(c));
    }

    // ── Deduction ──────────────────────────────────────────────
    _startQuestions(scene) {
      this.quiz = { index: 0, picked: [] };
      this._ask(scene);
    }

    /** Show the current question, or the summary once they're all answered. */
    _ask(scene) {
      const quiz = this.quiz;
      const questions = scene.questions || [];
      if (quiz.index >= questions.length) { this._summary(scene); return; }
      const q = questions[quiz.index];
      this._buttons(q.text, (q.answers || []).filter(a => this._test(a.condition)).map(a => [a.label, () => {
        quiz.picked[quiz.index] = a;
        const def = this._var(q.variable);
        if (def) this.vars[def.id] = this._typed(def, a.label);
        this._varsChanged();
        quiz.index++;
        this._ask(scene);
      }]));
    }

    _summary(scene) {
      const end = scene.end || {};
      const finish = () => {
        const def = this._var(end.scoreVar);
        if (def) this.vars[def.id] = this.quiz.picked.filter(a => a && a.correct).length;
        this.goTo(end.target);
      };
      if (end.confirm === false) { finish(); return; }
      const chosen = this.quiz.picked.filter(Boolean).map(a => a.label).join('  ·  ');
      this._buttons(`${chosen}\n${end.text || ''}`, [
        [end.confirmLabel || 'Yes', finish],
        [end.retryLabel || 'Think again', () => this._startQuestions(scene)],
      ]);
    }

    /** A line of text with a row of buttons under it, using the same look as choices. */
    _buttons(text, buttons) {
      this.promptEl.textContent = this._fill(text);
      this.promptEl.classList.remove('on');
      void this.promptEl.offsetWidth;
      this.promptEl.classList.toggle('on', !!text);
      this.choicesEl.innerHTML = '';
      this.choicesEl.classList.remove('on', 'locked');
      buttons.forEach(([label, fn]) => {
        const b = el('button', 'fmv-choice');
        b.textContent = this._fill(label) || '…';
        b.addEventListener('click', fn);
        this._voice(b);
        this.choicesEl.appendChild(b);
      });
      void this.choicesEl.offsetWidth;
      this.choicesEl.classList.add('on');
    }

    // ── The overlay layer (hotspots, or a video wall) ──────────
    _clearOverlay() {
      if (this.panels) clearInterval(this.panels.timer);
      this.panels = null;
      this.hotspotsEl.classList.remove('next');
      this.hotspotsEl.querySelectorAll('video').forEach(v => this._dispose(v));
      this.hotspotsEl.innerHTML = '';
    }

    // ── Video wall ─────────────────────────────────────────────
    /**
     * Lay a gallery scene's clips out as a wall. Two layouts:
     *   tiles  a centred menu of same-shaped tiles, so many per row (a DVD menu)
     *   grid   columns × rows filling the screen; a tile can span several cells
     * Tiles sit dimmed and still until hovered, then light up, zoom in and play.
     */
    _renderWall(scene) {
      const w = scene.wall || {};
      const num = (v, d) => (typeof v === 'number' && !isNaN(v) ? v : d);
      const wall = el('div', 'fmv-wall ' + (w.layout === 'grid' ? 'grid' : 'tiles') + (w.labels === false ? '' : ' labelled'));
      const set = (k, v) => wall.style.setProperty(k, v);
      set('--w-cols', Math.max(1, num(w.columns, 4)));
      set('--w-rows', Math.max(1, num(w.rows, 2)));
      set('--w-size', num(w.size, 90) + '%');
      set('--w-aspect', w.aspect || '16 / 9');
      set('--w-gap', num(w.gap, 24) + 'px');
      set('--w-pad', num(w.padding, 60) + 'px');
      set('--w-radius', num(w.radius, 8) + 'px');
      set('--w-fit', w.fill === 'fit' ? 'contain' : 'cover');
      set('--w-dim', num(w.dim, 0.45));
      set('--w-grey', w.grey === false ? 0 : 1);
      set('--w-zoom', num(w.zoom, 1.06));
      const grid = el('div', 'fmv-wall-inner');
      wall.appendChild(grid);

      const theme = this.game.theme || {};
      (scene.tiles || []).filter(t => this._test(t.condition)).forEach(t => {
        const tile = el('button', 'fmv-tile');
        tile.setAttribute('aria-label', t.label || 'Video');
        if (w.layout === 'grid') {
          tile.style.gridColumn = 'span ' + Math.max(1, num(t.cols, 1));
          tile.style.gridRow    = 'span ' + Math.max(1, num(t.rows, 1));
        }
        const from = Math.max(0, num(t.from, 0));
        let v = null;
        if (t.video) {
          v = el('video', 'fmv-tile-media');
          v.muted = this.muted || !w.sound;
          v.loop = true;
          v.playsInline = true;
          v.preload = 'auto';
          if (t.poster) v.poster = this._url(t.poster);
          // Sit on the chosen frame, so the paused clip doubles as its own still picture
          v.addEventListener('loadedmetadata', () => { v.currentTime = Math.min(from || 0.1, (v.duration || 1) - 0.1); }, { once: true });
          v.src = this._url(t.video);
          tile.appendChild(v);
        } else if (t.poster) {
          const img = el('img', 'fmv-tile-media');
          img.alt = '';
          img.src = this._url(t.poster);
          tile.appendChild(img);
        }
        if (t.label) {
          const label = el('span', 'fmv-tile-label');
          label.textContent = this._fill(t.label);
          tile.appendChild(label);
        }
        const start = () => {
          if (theme.hotspotSound) this._hoverOn(theme.hotspotSound);
          if (v) { v.muted = this.muted || !w.sound; const p = v.play(); if (p) p.catch(() => {}); }
        };
        const stop = () => { this._hoverOff(); if (v) v.pause(); };
        tile.addEventListener('mouseenter', start);
        tile.addEventListener('mouseleave', stop);
        tile.addEventListener('focus', start);
        tile.addEventListener('blur', stop);
        tile.addEventListener('click', () => {
          stop();
          if (theme.hotspotClickSound) this._sound(theme.hotspotClickSound);
          this._run(t.actions);
        });
        grid.appendChild(tile);
      });
      this.hotspotsEl.appendChild(wall);
    }

    // ── Panels ─────────────────────────────────────────────────
    // scene.panels are the boxes (what's in each, and how it looks); scene.moments say where they are, one
    // after another. Each moment has its places ({ panel id: { on, x, y, w, h } }), how long everything takes to
    // get there, what brings it on (`when`) and the actions to run as it arrives. A moment never cuts off a
    // conversation: the next one waits until it's over. Choices come after the last moment.

    _startPanels(scene) {
      if (!this.panels) {
        const p = this.panels = { at: -1, els: new Map(), waited: 0, busy: false, timer: null };
        let last = performance.now();
        p.timer = setInterval(() => {
          const now = performance.now();
          const passed = (now - last) / 1000;
          last = now;
          if (p !== this.panels || p.busy || this.paused || this.talk || this.closeup || this.holdAt !== null) return;
          p.waited += passed;
          this._nextMoment();
        }, 50);
      }
      if (this.holdAt !== null) { this.showMoment(this.holdAt); return; }
      const first = this.firstMoment;
      this.firstMoment = 0;
      this._moment(first);
    }

    /** Move everything to where it is in this moment, then run its actions. */
    _moment(i) {
      const scene = this._scene(this.current);
      const moments = (scene && scene.moments) || [];
      const p = this.panels;
      if (!p || !moments.length) return;
      p.at = Math.max(0, Math.min(i, moments.length - 1));
      p.waited = 0;
      p.busy = true;
      this._hideChoices();
      this._drawPanels(scene);
      // 'then' isn't an action a Maker can add: it's how we hear that the list (and any conversation in it) is over
      this._run((moments[p.at].actions || []).concat({ type: 'then', fn: () => {
        if (p !== this.panels) return;
        p.busy = false;
        p.waited = 0;
        this._drawPanels(scene);   // an action may have changed which panels show
        if (p.at >= moments.length - 1) this._showChoices(scene);
      } }));
    }

    /** Is it time for the next moment? (clicked: the player just clicked) */
    _nextMoment(clicked) {
      const p = this.panels;
      const scene = this._scene(this.current);
      const next = p && ((scene && scene.moments) || [])[p.at + 1];
      if (!next || p.busy || this.talk || this.holdAt !== null) return;
      const when = next.when || {};
      const el = when.type === 'ended' && p.els.get(when.panel);
      const video = el && el.querySelector('video');
      const go = when.type === 'click' ? clicked
        : when.type === 'ended' ? !!video && (video.ended || !!video.error)
        : when.type === 'talk'  ? true    // not talking any more, or we wouldn't have got here
        : when.type === 'test'  ? !!when.test && this._test(when.test)
        : p.waited >= (when.seconds || 0);
      if (go) this._moment(p.at + 1);
    }

    _panelVideos() {
      return this.panels ? [...this.hotspotsEl.querySelectorAll('.fmv-panel video')] : [];
    }

    /** Draw the panels as they are in the current moment. Ones already there are kept, so they glide and their videos play on. */
    _drawPanels(scene) {
      const p = this.panels;
      const moment = p && (scene.moments || [])[Math.max(0, p.at)];
      if (!moment) return;
      const ms = this._stillness() ? 0 : Math.max(0, typeof moment.move === 'number' ? moment.move : 0.8) * 1000;
      const fresh = [];   // videos to start, all together
      const list = scene.panels || [];
      p.els.forEach((box, id) => { if (!list.some(x => x.id === id)) { this._dropPanel(box); p.els.delete(id); } });
      list.forEach((panel, i) => {
        const at = (moment.places || {})[panel.id];
        const on = !!at && at.on !== false && this._test(panel.condition);
        let box = p.els.get(panel.id);
        const made = JSON.stringify([panel.kind, panel.file, !!(panel.actions || []).length, panel.loop]);
        if (box && box.dataset.made !== made) { this._dropPanel(box); p.els.delete(panel.id); box = null; }
        if (!box && !on) return;
        if (!box) {
          box = this._makePanel(panel);
          box.dataset.made = made;
          p.els.set(panel.id, box);
          this.hotspotsEl.appendChild(box);
        }
        this._stylePanel(box, panel, i);
        const video = box.querySelector('video');
        const was = !box.classList.contains('off');
        const enter = panel.enter || 'fade';
        box.style.setProperty('--p-ms', (enter === 'cut' && was !== on ? 0 : ms) + 'ms');
        if (on) {
          const put = () => Object.assign(box.style, { left: at.x + 'px', top: at.y + 'px', width: at.w + 'px', height: at.h + 'px' });
          if (!was) {   // arriving: put it in its place unseen, then let it in
            box.style.transition = 'none';
            put();
            void box.offsetWidth;
            box.style.transition = '';
            box.classList.remove('off');
            if (video) fresh.push(video);
          } else put();
        } else if (was) {
          box.classList.add('off');
          if (video) setTimeout(() => { if (box.classList.contains('off')) video.pause(); }, ms);
        }
      });
      // Whichever panel can be heard is the one the music dips for
      const heard = this._panelVideos().find(v => v.dataset.sound === '1' && !v.closest('.off'));
      if (heard) this.video = heard;
      if (fresh.length) this._playTogether(fresh);
      const next = (scene.moments || [])[p.at + 1];
      this.hotspotsEl.classList.toggle('next', !!next && (next.when || {}).type === 'click' && this.holdAt === null);
    }

    _stillness() { return matchMedia('(prefers-reduced-motion: reduce)').matches; }

    _makePanel(panel) {
      const clicks = (panel.actions || []).length > 0;
      const box = el(clicks ? 'button' : 'div', 'fmv-panel off' + (clicks ? ' clicks' : ''));
      if (panel.kind === 'text') box.appendChild(el('div', 'fmv-panel-text'));
      else if (panel.file) {
        const video = /\.(mp4|webm|m4v|mov|ogv)$/i.test(panel.file);
        const m = el(video ? 'video' : 'img', 'fmv-panel-media');
        if (video) {
          m.playsInline = true;
          m.preload = 'auto';
          m.loop = panel.loop !== false;
          m.disablePictureInPicture = true;
          m.dataset.sound = panel.sound ? '1' : '0';
          m.muted = this.muted || !panel.sound;
          m.addEventListener('error', () => { if (m.getAttribute('src')) this._note(`Can’t play “${panel.file}”`); });
        } else {
          m.alt = panel.name || '';
          m.draggable = false;
        }
        m.src = this._url(panel.file);
        if (video && panel.sound) this._tap(m);
        box.appendChild(m);
      }
      if (clicks) {
        box.setAttribute('aria-label', panel.kind === 'text' ? this._fill(panel.text) || panel.name : panel.name || 'Panel');
        box.addEventListener('click', e => {
          e.stopPropagation();   // this click is for the panel, not for moving on
          if (this.holdAt !== null) return;
          const scene = this._scene(this.current);
          const now = (scene.panels || []).find(x => x.id === panel.id) || panel;
          if (this._run(now.actions)) return;
          this._drawPanels(scene);
          this._nextMoment();
        });
      }
      return box;
    }

    _stylePanel(box, panel, i) {
      const num = (v, d) => (typeof v === 'number' && !isNaN(v) ? v : d);
      box.dataset.enter = panel.enter || 'fade';
      Object.assign(box.style, {
        zIndex: i + 1,
        background: rgba(panel.color || '#000000', num(panel.opacity, 1)),
        border: num(panel.borderWidth, 0) + 'px solid ' + (panel.borderColor || '#ffffff'),
        borderRadius: num(panel.radius, 0) + 'px',
      });
      const words = box.querySelector('.fmv-panel-text');
      if (words) {
        if (words.textContent !== this._fill(panel.text)) words.textContent = this._fill(panel.text);
        Object.assign(words.style, { color: panel.textColor || '#ffffff', fontSize: num(panel.textSize, 40) + 'px',
          textAlign: panel.align || 'left', fontWeight: panel.bold ? '700' : 'normal' });
        words.style.justifyContent = { top: 'flex-start', bottom: 'flex-end' }[panel.valign] || 'center';
      }
      const m = box.querySelector('.fmv-panel-media');
      if (m) {
        m.style.objectFit = panel.fit || 'cover';
        m.className = 'fmv-panel-media' + (panel.drift && panel.drift !== 'none' ? ' drift ' + panel.drift : '');
        m.style.setProperty('--p-drift', Math.max(1, num(panel.driftSeconds, 20)) + 's');
        if (m.tagName === 'VIDEO') { m.dataset.sound = panel.sound ? '1' : '0'; m.muted = this.muted || !panel.sound; }
      }
    }

    _dropPanel(box) {
      box.querySelectorAll('video').forEach(v => this._dispose(v));
      box.remove();
    }

    /** Start several videos at the same time, once they're all ready (or have had long enough). */
    _playTogether(videos) {
      const p = this.panels;
      const ready = v => new Promise(done => {
        if (v.readyState >= 3 || v.error) { done(); return; }
        ['canplay', 'error'].forEach(e => v.addEventListener(e, done, { once: true }));
        setTimeout(done, 4000);
      });
      Promise.all(videos.map(ready)).then(() => {
        if (p !== this.panels) return;
        videos.filter(v => v.isConnected && !v.closest('.off')).forEach(v => {
          if (this.paused) { (this.wasPlaying = this.wasPlaying || []).push(v); return; }   // they'll start when the game carries on
          v.play().catch(err => { if (err.name === 'NotAllowedError') this._showGate(); });
        });
      });
    }

    // ── Hotspots ───────────────────────────────────────────────
    _visibleHotspots(scene) {
      if (!scene || scene.type !== 'hotspots') return [];
      return (scene.hotspots || []).filter(h => this._test(h.condition));
    }

    /** A hotspot's picture, or its video: silent, playing straight away, looping unless told not to. */
    _visual(h) {
      if (!/\.(mp4|webm|m4v|mov|ogv)$/i.test(h.image)) {
        const img = el('img');
        img.alt = '';
        img.draggable = false;
        img.src = this._url(h.image);
        return img;
      }
      const v = el('video');
      v.muted = true;
      v.defaultMuted = true;
      v.playsInline = true;
      v.autoplay = true;
      v.loop = h.loop !== false;   // played once, it stops on its last frame
      v.preload = 'auto';
      v.disablePictureInPicture = true;
      v.src = this._url(h.image);
      v.play().catch(() => { /* starts when the page may play video */ });
      return v;
    }

    _renderHotspots(scene) {
      if (scene && scene.type === 'panels') { this._drawPanels(scene); return; }
      this._clearOverlay();
      this.shownHotspots = this._visibleHotspots(scene).map(h => h.id).join();
      if (scene && scene.type === 'gallery') { this._renderWall(scene); return; }
      this._visibleHotspots(scene).forEach(h => {
        // Scenery is just part of the background (a spinning fan): drawn, but not clickable
        const b = el(h.scenery ? 'div' : 'button', 'fmv-hotspot' + (h.image ? '' : ' area') + (h.scenery ? ' scenery' : '') + (h.outline ? ' outlined' : ''));
        b.style.left   = h.x + 'px';
        b.style.top    = h.y + 'px';
        b.style.width  = h.w + 'px';
        b.style.height = h.h + 'px';
        if (h.image) b.appendChild(this._visual(h));
        if (h.scenery) { this.hotspotsEl.appendChild(b); return; }
        b.setAttribute('aria-label', h.name || 'Hotspot');
        if (h.outline) {   // glows on hover instead of the picture (for videos that can't be see-through)
          const line = el('img', 'fmv-outline');
          line.alt = '';
          line.draggable = false;
          line.src = this._url(h.outline);
          b.appendChild(line);
        }
        // Each hotspot can use the project's sounds, its own, or none
        const theme = this.game.theme || {};
        const pick  = (mode, own, usual) => (mode === 'none' ? '' : mode === 'own' ? own : usual) || '';
        const hover = pick(h.hoverMode, h.hoverSound, theme.hotspotSound);
        const click = pick(h.clickMode, h.clickSound, theme.hotspotClickSound);
        [hover, click].forEach(file => { if (file) this._sfx(file); });   // load now so the first play isn't late
        b.addEventListener('mouseenter', () => { if (hover) this._hoverOn(hover); });
        b.addEventListener('mouseleave', () => this._hoverOff());
        b.addEventListener('click', () => {
          this._hoverOff();
          if (click) this._sound(click);
          const ids = () => this._visibleHotspots(scene).map(x => x.id).join();
          const before = ids();
          if (this._run(h.actions)) return;
          if (ids() !== before) this._renderHotspots(scene);   // something appeared or disappeared
          this._renderBag(this._active());
        });
        this.hotspotsEl.appendChild(b);
      });
    }

    // ── Inventory ──────────────────────────────────────────────
    _item(id) { return (this.game.items || []).find(i => i.id === id); }

    _renderBag(scene) {
      const inv = this.game.inventory || {};
      const show = !!scene && (['hotspots', 'closeup', 'puzzle'].includes(scene.type) ? scene.inventory !== false : scene.showInventory === true)
        && (this.game.items || []).length > 0;
      if (!show) {
        this.bagEl.className = 'fmv-bag';
        this._toggleInventory(false);
        return;
      }
      const open  = this.invEl.classList.contains('on');
      const pulse = this.bagEl.classList.contains('pulse');
      const file  = open ? (inv.iconOpen || inv.icon) : inv.icon;
      this.bagEl.className = 'fmv-bag on ' + (inv.corner || 'bottom-left') + (file ? '' : ' plain') + (pulse ? ' pulse' : '');
      this._placeBag();
      this.bagEl.innerHTML = '';
      if (file) {
        const img = el('img');
        img.alt = '';
        img.draggable = false;
        img.src = this._url(file);
        this.bagEl.appendChild(img);
      } else {
        this.bagEl.textContent = open ? 'Close' : 'Items';
      }
    }

    /** The inventory button's place, when it's been put somewhere in the frame rather than in a corner. */
    _placeBag() {
      const inv = this.game.inventory || {};
      const at = inv.corner === 'frame' && inv.place;
      Object.assign(this.bagEl.style, at ? { left: at.x + 'px', top: at.y + 'px', width: at.w + 'px', height: at.h + 'px' }
        : { left: '', top: '', width: '', height: '' });
    }

    // ── The frame ──────────────────────────────────────────────
    /**
     * Draw the frame for the scene the player is in: game.frame's pieces, less any this scene hides or that are
     * "only shown if…" something that isn't true, with this scene's own words where it has them. Pieces already
     * on screen are kept, so nothing flickers. In the Look workspace (`always`) it shows even where it's off.
     */
    _renderFrame(always) {
      const f = this.game.frame || {};
      const scene = this._scene(this.current);
      const own = (scene && scene.frame) || {};
      const on = !!scene && (always || !own.off) && (f.pieces || []).length > 0;
      this.frameEl.classList.toggle('on', on);
      const now = new Map();
      const num = (v, d) => (typeof v === 'number' && !isNaN(v) ? v : d);
      (on ? f.pieces : []).forEach(p => {
        const change = (own.changes || {})[p.id] || {};
        if ((change.hide && !always) || !this._test(p.condition)) return;
        const kind = p.kind === 'text' ? 'text' : 'image|' + (p.file || '');
        let box = this.frameEls.get(p.id);
        if (!box || box.dataset.kind !== kind) {
          box = el('div', 'fmv-frame-piece');
          box.dataset.kind = kind;
          if (p.kind === 'text') box.appendChild(el('div', 'fmv-frame-text'));
          else if (p.file) { const img = el('img'); img.alt = ''; img.draggable = false; img.src = this._url(p.file); box.appendChild(img); }
        }
        Object.assign(box.style, {
          left: num(p.x, 0) + 'px', top: num(p.y, 0) + 'px', width: num(p.w, 100) + 'px', height: num(p.h, 100) + 'px',
          background: rgba(p.color || '#000000', num(p.opacity, 0)),
          border: num(p.borderWidth, 0) + 'px solid ' + (p.borderColor || '#ffffff'),
          borderRadius: num(p.radius, 0) + 'px',
        });
        const words = box.querySelector('.fmv-frame-text');
        if (words) {
          const text = this._fill(change.text && change.text.trim() ? change.text : p.text);
          if (words.textContent !== text) words.textContent = text;
          Object.assign(words.style, { color: p.textColor || '#ffffff', fontSize: num(p.textSize, 40) + 'px',
            textAlign: p.align || 'left', fontWeight: p.bold ? '700' : 'normal',
            justifyContent: { top: 'flex-start', bottom: 'flex-end' }[p.valign] || 'center' });
        }
        const img = box.querySelector('img');
        if (img) img.style.objectFit = p.fit === 'cover' ? 'cover' : 'contain';
        now.set(p.id, box);
      });
      const list = [...now.values()];
      if (list.length !== this.frameEl.children.length || list.some((b, i) => this.frameEl.children[i] !== b)) this.frameEl.replaceChildren(...list);
      this.frameEls = now;
    }

    /** A new scene: the frame stays put and just changes, or (if the Maker chose) fades with the scene. */
    _frameIn(tr) {
      clearTimeout(this.frameTimer);
      const fade = (this.game.frame || {}).fade && tr && tr.ms > 0;
      this.frameEl.style.animation = 'none';
      if (!fade) { this._renderFrame(); return; }
      void this.frameEl.offsetWidth;
      if (this.frameEl.classList.contains('on')) {   // out and back in, changing while it can't be seen
        this.frameEl.style.animation = `fmv-dip ${tr.ms}ms ease both`;
        this.frameTimer = setTimeout(() => this._renderFrame(), tr.ms / 2);
      } else {                                         // it was off: in with the new scene
        this.frameEl.style.animation = `fmv-dip ${tr.ms}ms ease both`;
        this._renderFrame();
        this.frameEl.style.animationDelay = `-${tr.ms / 2}ms`;   // start from the dark middle of the dip
      }
    }

    _toggleInventory(open) {
      const now = open === undefined ? !this.invEl.classList.contains('on') : open;
      if (now === this.invEl.classList.contains('on')) return;
      this.invEl.classList.toggle('on', now);
      this.invEl.innerHTML = '';
      if (now) {
        const grid = el('div', 'fmv-inventory-grid');
        const carried = this.items.map(id => this._item(id)).filter(Boolean);
        if (!carried.length) {
          const empty = el('p', 'fmv-inventory-empty');
          empty.textContent = 'You aren’t carrying anything yet.';
          grid.appendChild(empty);
        }
        carried.forEach(item => {
          const b = el('button', 'fmv-item');
          if (item.image) {
            const img = el('img');
            img.alt = '';
            img.draggable = false;
            img.src = this._url(item.image);
            b.appendChild(img);
          }
          const name = el('span');
          name.textContent = item.name;
          b.appendChild(name);
          b.addEventListener('click', e => {
            // Where the mouse is, so a held item appears right there (from the keyboard: where the item was)
            const r = b.getBoundingClientRect();
            this._useItem(item, e.detail ? { clientX: e.clientX, clientY: e.clientY }
              : { clientX: r.left + r.width / 2, clientY: r.top + r.height / 2 });
          });
          grid.appendChild(b);
        });
        this.invEl.appendChild(grid);
      }
      this._renderBag(this._active());
    }

    /** The scene the player is looking at: the open close-up if there is one, otherwise the current scene. */
    _active() { return this._scene(this.closeup) || this._scene(this.current); }

    /**
     * An item was clicked in the inventory. In order of preference:
     *   1. a puzzle is open with a slot for it → hold it, ready to put in
     *   2. the scene has a rule for using that item here → run it
     *   3. the item has a close-up → look at it
     *   4. otherwise just say its description
     */
    _useItem(item, at) {
      const scene = this._active();
      if (scene && scene.type === 'puzzle' && !this._solved(scene) && (scene.hotspots || []).some(s => s.item === item.id)) {
        this._toggleInventory(false);
        this._hold(item, at);
        return;
      }
      const rule = ((scene && scene.uses) || []).find(u => u.item === item.id);
      if (rule) {
        this._toggleInventory(false);
        if (this._run(rule.actions)) return;
        this._renderHotspots(this._scene(this.current));
        this._renderBag(this._active());
        return;
      }
      if (item.closeup && this._scene(item.closeup) && item.closeup !== this.closeup) {
        this._toggleInventory(false);
        this.goTo(item.closeup);
        return;
      }
      this._say(this._fill(item.description) || item.name);
    }

    // ── Close-ups ──────────────────────────────────────────────
    // A close-up doesn't replace the current scene: it opens over it, and closing it
    // puts the player back where they were (unless the close-up says to go elsewhere).
    _openCloseup(scene) {
      this._toggleInventory(false);
      if (this._run(scene.actions)) return;
      this._applyMusic(scene);
      if (this.video && !this.video.paused && !this.closeup) { this.video.pause(); this.heldVideo = this.video; }
      this.closeup = scene.id;
      this._renderCloseup();
      this._renderBag(scene);
      this._startLinger(scene);
      if (this.opts.onScene) this.opts.onScene(scene.id);
    }

    /** "After a while": once the player has been looking for long enough, run the close-up's actions. */
    _startLinger(scene) {
      clearTimeout(this.lingerTimer);
      const linger = scene.linger || {};
      if (!linger.enabled || !(linger.actions || []).length) return;
      const key = 'linger:' + scene.id;
      if (linger.once !== false && this.noticed && this.noticed.has(key)) return;
      this.lingerTimer = setTimeout(() => {
        if (this.closeup !== scene.id) return;
        if (!this.noticed) this.noticed = new Set();
        this.noticed.add(key);
        this._run(linger.actions);
      }, Math.max(0, (linger.seconds || 0) * 1000));
    }

    _pages(scene) { return (scene.pages || []).filter(p => p.image); }

    _renderCloseup() {
      const scene = this._scene(this.closeup);
      if (!scene) return;
      this.closeEl.classList.add('on');
      this.closeEl.classList.toggle('puzzle', scene.type === 'puzzle');
      if (scene.type === 'puzzle') { this.closeEl.classList.remove('empty'); this._renderBoard(scene); return; }
      const pages = this._pages(scene);
      const at = Math.min(this.pageAt[scene.id] || 0, pages.length - 1);
      const mag = scene.magnifier || {};
      this.closeEl.classList.add('on');
      this.closeEl.classList.toggle('empty', !pages.length);
      this.lensEl.classList.remove('on');
      if (!pages.length) { this.closePic.removeAttribute('src'); return; }
      const url = this._url(pages[at].image);
      if (this.closePic.getAttribute('src') !== url) this.closePic.src = url;
      this.closePic.classList.toggle('magnify', mag.enabled !== false);
      this.closePic.classList.toggle('clickable', scene.pageClick !== 'none');
      this.lensEl.style.backgroundImage = `url("${url}")`;
      this.lensEl.style.width = this.lensEl.style.height = (mag.size || 300) + 'px';
      this._renderMarks(pages[at]);
    }

    /** One glowing mark per clue, on the picture and again inside the lens. Positions are % of the picture. */
    _renderMarks(page) {
      this.lit = null;
      this.clues = (page && page.clues) || [];
      [this.marksEl, this.lensMarks].forEach(box => {
        box.innerHTML = '';
        this.clues.forEach(c => {
          const m = el('div', 'fmv-mark');
          m.dataset.id = c.id;
          Object.assign(m.style, { left: c.x + '%', top: c.y + '%', width: c.w + '%', height: c.h + '%' });
          box.appendChild(m);
        });
      });
    }

    /** Light up one clue's marks (or none). */
    _light(clue) {
      const id = clue ? clue.id : null;
      if (id === this.lit) return;
      this.lit = id;
      [this.marksEl, this.lensMarks].forEach(box => box.querySelectorAll('.fmv-mark').forEach(m => m.classList.toggle('lit', m.dataset.id === id)));
    }

    _clickCloseup() {
      const scene = this._scene(this.closeup);
      if (!scene || scene.pageClick === 'none') return;
      if (scene.pageClick === 'actions') {   // e.g. pick up the thing in the picture, then close
        if (this._run(scene.clickActions)) return;
        if (this.closeup === scene.id) this._renderBag(scene);
        return;
      }
      const last = this._pages(scene).length - 1;
      if (scene.pageClick === 'close' || (this.pageAt[scene.id] || 0) >= last) this._closeCloseup();
      else this._turnPage();
    }

    _turnPage() {
      const scene = this._scene(this.closeup);
      if (!scene) return;
      const last = this._pages(scene).length - 1;
      this.pageAt[scene.id] = Math.min(last, (this.pageAt[scene.id] || 0) + 1);
      this._renderCloseup();
    }

    /** Close the open close-up. `silent` skips its "when closed" behaviour (the scene is changing anyway). */
    _closeCloseup(silent) {
      const scene = this._scene(this.closeup);
      const held = this.heldVideo;
      this.closeup = null;
      this.heldVideo = null;
      this._letGo();
      this.closeEl.classList.remove('on', 'puzzle');
      this.lensEl.classList.remove('on');
      clearTimeout(this.lingerTimer);
      this._light(null);
      if (!scene) return;
      // Pictures the player pages through start again next time; ones changed by the story stay as they are
      if (scene.pageClick !== 'none') delete this.pageAt[scene.id];
      if (silent) return;
      const end = scene.whenClosed || {};
      if (end.action === 'goto' && end.target) { this.goTo(end.target); return; }
      if (held && held === this.video) this._play(held);
      const under = this._scene(this.current);
      this._renderHotspots(under);
      this._renderBag(under);
      if (under && this.opts.onScene) this.opts.onScene(under.id);
    }

    // ── Puzzles ────────────────────────────────────────────────
    // A puzzle opens over the scene like a close-up. Its slots are hotspots that each take one item:
    // the player picks the item from their inventory (it's then "held"), and clicks its slot to put it in.
    // Clicking a filled slot takes the item back. Pieces are drawn in the order they were put in, so a
    // later one covers an earlier one, which is how overlapping things (sticks on a pentagram) work.

    _solved(scene) { return !!this.noticed && this.noticed.has('solved:' + scene.id); }

    _renderBoard(scene) {
      const placed = this.placed[scene.id] || [];
      const fit = (scene.media || {}).fit || 'contain';
      const file = (scene.media || {}).file;
      if (file) {
        const url = this._url(file);
        if (this.boardPic.getAttribute('src') !== url) this.boardPic.src = url;
      } else {
        this.boardPic.removeAttribute('src');
      }
      this.boardPic.style.objectFit = fit;
      const solved = this._solved(scene);
      const locked = solved && (scene.puzzle || {}).lock !== false;
      this.boardEl.classList.toggle('solved', solved);
      this.boardEl.classList.toggle('holding', !!this.holding);

      const box = (e, s) => Object.assign(e.style, { left: s.x + 'px', top: s.y + 'px', width: s.w + 'px', height: s.h + 'px' });
      // Pieces already on the board keep their element, so they don't blink when another one goes in
      const before = {};
      [...this.piecesEl.children].forEach(p => { before[p.dataset.slot] = p; });
      this.piecesEl.innerHTML = '';
      placed.forEach(id => {
        const slot = (scene.hotspots || []).find(s => s.id === id);
        const item = slot && this._item(slot.item);
        if (!slot || !item) return;
        const img = before[scene.id + '/' + slot.id] || el('img');
        img.className = 'fmv-piece' + (slot.layer ? ' layer' : '');
        img.dataset.slot = scene.id + '/' + slot.id;
        img.alt = '';
        img.draggable = false;
        const url = this._url(slot.layer || item.image || '');
        if (img.getAttribute('src') !== url) img.src = url;
        img.style.cssText = '';
        if (slot.layer) img.style.objectFit = fit;   // the same size as the board, so it lines up with it
        else box(img, slot);
        if (item.image || slot.layer) this.piecesEl.appendChild(img);
      });

      this.slotsEl.innerHTML = '';
      (scene.hotspots || []).forEach(slot => {
        const filled = placed.includes(slot.id);
        const b = el('button', 'fmv-slot' + (filled ? ' filled' : ''));
        b.setAttribute('aria-label', slot.name || 'Slot');
        b.disabled = filled && locked;
        box(b, slot);
        b.addEventListener('click', () => this._clickSlot(scene, slot));
        this.slotsEl.appendChild(b);
      });
    }

    /** Pick an item out of the inventory, ready to put it in a slot. `at` is where the mouse is: { clientX, clientY }. */
    _hold(item, at) {
      this.holding = item.id;
      this.handEl.src = item.image ? this._url(item.image) : '';
      if (at) this._moveHand(at);   // before it shows, or it would sit in its last place until the mouse moved
      this.handEl.classList.toggle('on', !!item.image);
      this.boardEl.classList.add('holding');
      this._say(`Where does ${item.name} go?`);
    }

    /** Put the held item back (it never left the inventory). */
    _letGo() {
      if (!this.holding) return;
      this.holding = null;
      this.handEl.classList.remove('on');
      this.boardEl.classList.remove('holding');
    }

    _moveHand(e) {
      if (!this.holding) return;
      const r = this.boardEl.getBoundingClientRect();
      if (!r.width) return;
      const k = this.boardEl.offsetWidth / r.width;   // screen pixels → stage pixels
      this.handEl.style.left = (e.clientX - r.left) * k + 'px';
      this.handEl.style.top  = (e.clientY - r.top)  * k + 'px';
    }

    _clickSlot(scene, slot) {
      const placed = this.placed[scene.id] = this.placed[scene.id] || [];
      const filled = placed.includes(slot.id);
      if (this.holding) {
        if (filled) { this._say('There’s already something there.'); return; }
        if (slot.item !== this.holding) { this._say('That doesn’t go there.'); return; }
        // In it goes
        this.items = this.items.filter(i => i !== slot.item);
        placed.push(slot.id);
        this._letGo();
        this._renderBoard(scene);
        this._checkPuzzle(scene);
        return;
      }
      if (filled) {
        if (this._solved(scene) && (scene.puzzle || {}).lock !== false) return;
        // Take it back out
        placed.splice(placed.indexOf(slot.id), 1);
        if (this._item(slot.item) && !this.items.includes(slot.item)) this.items.push(slot.item);
        this.bagEl.classList.remove('pulse');
        void this.bagEl.offsetWidth;
        this.bagEl.classList.add('pulse');
        this._renderBoard(scene);
        this._renderBag(scene);
      }
    }

    /** Every slot full? Then it's solved, unless the order matters and it's wrong. */
    _checkPuzzle(scene) {
      if (this._solved(scene)) return;
      const slots = scene.hotspots || [];
      const placed = this.placed[scene.id] || [];
      if (!slots.length || !slots.every(s => placed.includes(s.id))) return;
      const p = scene.puzzle || {};
      if (p.ordered && !slots.every((s, i) => placed[i] === s.id)) {
        this._say(this._fill(p.wrongText) || 'Nothing happens.');
        return;
      }
      if (!this.noticed) this.noticed = new Set();
      this.noticed.add('solved:' + scene.id);
      this._renderBoard(scene);
      if (this._run(scene.solvedActions)) return;
      if (this.closeup === scene.id) this._renderBag(scene);
    }

    /**
     * The mouse moving over a close-up picture. Moves the magnifying glass, and when it
     * finds a clue, lights it up and runs its actions (only the first time, unless set otherwise).
     * Works in picture pixels, so the stage's scaling doesn't matter.
     */
    _inspect(e) {
      const scene = this._scene(this.closeup);
      if (!scene) return;
      const pic  = this.closePic;
      const rect = pic.getBoundingClientRect();
      if (!rect.width) return;
      const fx = (e.clientX - rect.left) / rect.width;    // 0–1 across the picture
      const fy = (e.clientY - rect.top)  / rect.height;
      const w = pic.offsetWidth, h = pic.offsetHeight;
      const x = fx * w, y = fy * h;

      const mag = scene.magnifier || {};
      if (mag.enabled !== false) {
        const zoom = mag.zoom || 3;
        const size = mag.size || 300;
        const lens = this.lensEl;
        lens.style.left = (pic.offsetLeft + x - size / 2) + 'px';
        lens.style.top  = (pic.offsetTop  + y - size / 2) + 'px';
        lens.style.backgroundSize = `${w * zoom}px ${h * zoom}px`;
        lens.style.backgroundPosition = `${size / 2 - x * zoom}px ${size / 2 - y * zoom}px`;
        // the marks inside the lens are the picture's marks, zoomed and moved exactly like the picture is
        Object.assign(this.lensMarks.style, {
          width: w * zoom + 'px', height: h * zoom + 'px',
          transform: `translate(${size / 2 - x * zoom}px, ${size / 2 - y * zoom}px)`,
        });
        lens.classList.add('on');
      }

      const px = fx * 100, py = fy * 100;
      const clue = (this.clues || []).slice().reverse()   // later clues sit on top
        .find(c => px >= c.x && px <= c.x + c.w && py >= c.y && py <= c.y + c.h) || null;
      const entering = clue && clue.id !== this.lit;
      this._light(clue);
      if (!entering) return;
      if (!this.noticed) this.noticed = new Set();
      if (clue.once !== false && this.noticed.has(clue.id)) return;
      this.noticed.add(clue.id);
      this._run(clue.actions);
    }

    // ── Conversations ──────────────────────────────────────────
    // Lines said one at a time: { id, character, text, image, place, sound, condition }. The character gives
    // the name, portrait, colour and usual place; a line can have its own picture or place instead. A click
    // (or Space, or Enter) finishes the line being typed, then moves on to the next.

    /** Say these lines, then call done(). */
    _talk(lines, done) {
      this._endTalk();
      this.talk = { lines, done, at: -1, typed: 0, letters: [], timer: null };
      this.sayEl.classList.remove('on');
      this._toggleInventory(false);
      if (document.activeElement && this.stage.contains(document.activeElement)) document.activeElement.blur();
      this._behindTalk().forEach(e => { e.inert = true; });
      this._nextLine();
    }

    /** What the player can't click while people are talking. */
    _behindTalk() { return [this.hotspotsEl, this.choicesEl, this.closeEl, this.invEl, this.bagEl]; }

    _nextLine() {
      const t = this.talk;
      do { t.at++; } while (t.at < t.lines.length && !(String(t.lines[t.at].text || '').trim() && this._test(t.lines[t.at].condition)));
      if (t.at >= t.lines.length) {
        this._endTalk();
        t.done();
        return;
      }
      const line = t.lines[t.at];
      this._drawLine(line);
      this._stopVoice();
      if (line.sound) this.voice = this._sound(line.sound);
      this._type();
    }

    /** Everything about a line except the typing. */
    _drawLine(line) {
      const theme = this.game.theme || {};
      const who   = (this.game.characters || []).find(c => c.id === line.character) || null;
      const image = line.image || (who && who.image) || '';
      const name  = who && theme.talkName !== false ? who.name : '';
      const place = line.place || (who && who.place) || theme.talkPlace || 'bottom';
      const look  = `fmv-talk-box at-${place}${who && who.side === 'right' ? ' flip' : ''}`;
      const key   = look + (who ? who.id : '');
      this.talkBox.className = look + (image && this._url(image) !== this.badPic ? ' pictured' : '') + (name ? ' named' : '');
      if (image && this.talkPic.getAttribute('src') !== this._url(image)) this.talkPic.src = this._url(image);
      this.talkName.textContent = name;
      this.talkName.style.color = (who && who.color) || '';
      const said = this._fill(line.text);
      this.talkSaid.textContent = (who ? who.name + ': ' : '') + said;
      this.talk.letters = Array.from(said);
      this.talkEl.classList.add('on');
      if (key !== this.talk.key) {   // someone else is speaking, or they've moved: bring the box in afresh
        this.talkBox.style.animation = 'none';
        void this.talkBox.offsetWidth;
        this.talkBox.style.animation = '';
      }
      this.talk.key = key;
    }

    /** Type the current line out, a letter at a time (or all at once, if that's the look). */
    _type() {
      const t = this.talk;
      const speed = (this.game.theme || {}).talkSpeed;
      const rate  = typeof speed === 'number' ? speed : 45;   // letters a second; 0 = all at once
      clearInterval(t.timer);
      t.typed = 0;
      if (rate <= 0 || matchMedia('(prefers-reduced-motion: reduce)').matches) { this._typeAll(); return; }
      this._showTyped();
      let last = performance.now();
      t.timer = setInterval(() => {
        const now = performance.now();
        if (!this.paused) t.typed += (now - last) / 1000 * rate;
        last = now;
        if (t.typed >= t.letters.length) this._typeAll(); else this._showTyped();
      }, 25);
    }

    _typeAll() {
      clearInterval(this.talk.timer);
      this.talk.typed = this.talk.letters.length;
      this._showTyped();
    }

    _showTyped() {
      const t = this.talk;
      const n = Math.floor(t.typed);
      this.talkShown.textContent = t.letters.slice(0, n).join('');
      this.talkRest.textContent  = t.letters.slice(n).join('');
      this.talkBox.classList.toggle('typed', n >= t.letters.length);
    }

    _advance() {
      const t = this.talk;
      if (!t || this.paused || this.showing) return;
      if (t.typed < t.letters.length) this._typeAll();
      else this._nextLine();
    }

    _stopVoice() {
      if (this.voice) this.voice.pause();
      this.voice = null;
    }

    /** Take the conversation off the screen, without doing what comes after it. */
    _endTalk() {
      if (!this.talk) return;
      clearInterval(this.talk.timer);
      this.talk = null;
      this._stopVoice();
      this.talkEl.classList.remove('on');
      this.talkSaid.textContent = '';
      this._behindTalk().forEach(e => { e.inert = false; });
    }

    /** The game was edited while people were talking (in the editor's preview): carry on with the new wording. */
    _refreshTalk(scene) {
      const t = this.talk;
      if (!t) return;
      const now = t.lines[t.at];
      let found = null;
      const look = x => {   // the list holding this line, wherever it is in the scene
        if (found || !x || typeof x !== 'object') return;
        if (Array.isArray(x) && x.some(l => l && l.id === now.id && 'character' in l)) { found = x; return; }
        Object.values(x).forEach(look);
      };
      look(scene);
      (this.game.scenes || []).filter(s => s.id === this.closeup).forEach(look);
      if (!found) { this._endTalk(); t.done(); return; }   // the line was deleted
      t.lines = found;
      t.at = found.findIndex(l => l.id === now.id);
      const line = found[t.at];
      const was  = t.letters.join('');
      this._drawLine(line);
      if (this._fill(line.text) !== was) this._typeAll();
    }

    // ── Messages and sounds ────────────────────────────────────
    _say(text) {
      if (!text) return;
      this.sayEl.textContent = text;
      this.sayEl.classList.remove('on');
      void this.sayEl.offsetWidth;   // restart the fade
      this.sayEl.classList.add('on');
    }

    // Sound effects are kept and reused, so they start instantly and repeat cleanly.
    _sfx(file) {
      let a = this.sfx[file];
      if (!a) {
        a = this.sfx[file] = new Audio(this._url(file));
        a.preload = 'auto';
      }
      return a;
    }

    _sound(file) {
      if (!file) return null;
      const a = this._sfx(file);
      a.muted = this.muted;
      a.currentTime = 0;
      const p = a.play();
      if (p) p.catch(() => {});
      return a;
    }

    /** A hover sound stops when the mouse moves off again, so long ones don't pile up. */
    _hoverOn(file) {
      this._hoverOff();
      this.hovering = this._sound(file);
    }

    _hoverOff() {
      const a = this.hovering;
      this.hovering = null;
      if (a) { a.pause(); a.currentTime = 0; }
    }

    /** Give a choice button the project's hover and click sounds. */
    _voice(button) {
      const theme = this.game.theme || {};
      if (theme.choiceSound) {
        this._sfx(theme.choiceSound);
        button.addEventListener('mouseenter', () => this._hoverOn(theme.choiceSound));
        button.addEventListener('mouseleave', () => this._hoverOff());
      }
      if (theme.choiceClickSound) {
        this._sfx(theme.choiceClickSound);
        button.addEventListener('click', () => { this._hoverOff(); this._sound(theme.choiceClickSound); });
      }
    }

    // ── Ducking (music dips while a clip is talking) ───────────
    // Where Web Audio can hear the clip, the music follows how loud it actually is.
    // Where it can't (a game opened straight from a folder in a browser), the music
    // simply stays down for as long as a clip with sound is playing.

    /** How far to turn the music down, 0–1. 0 means ducking is off. */
    _ducking() {
      const a = this.game.audio || {};
      if (a.duck !== true) return 0;
      return Math.min(1, Math.max(0, typeof a.duckAmount === 'number' ? a.duckAmount : 0.7));
    }

    _mixer() {
      if (this.ctx === undefined) {
        // From file:// a browser hands Web Audio silence (and the clip would go silent too),
        // so only use it on a web server or inside Electron, where it gets the real sound.
        const usable = /^https?:$/.test(location.protocol) || /Electron/.test(navigator.userAgent);
        const AC = window.AudioContext || window.webkitAudioContext;
        this.ctx = usable && AC ? new AC() : false;
      }
      return this.ctx || null;
    }

    /** Browsers keep Web Audio asleep until the player has clicked; nudge it awake whenever they do. */
    _wake() {
      if (this.ctx && this.ctx.state === 'suspended') this.ctx.resume().catch(() => {});
    }

    /** Let the mixer listen to a clip's sound (it still plays normally). */
    _tap(video) {
      if (!this._ducking()) return;
      const ctx = this._mixer();
      if (!ctx) return;
      try {
        const source = ctx.createMediaElementSource(video);
        const analyser = ctx.createAnalyser();
        analyser.fftSize = 1024;
        source.connect(analyser);
        source.connect(ctx.destination);
        video.fmvAnalyser = analyser;
        this._wake();
      } catch (e) { /* carry on without listening to this clip */ }
    }

    _setMusicLevel(instantly) {
      const a = this.music;
      if (!a) return;
      const level = Math.max(0, Math.min(1, this.musicBase * this.duck));
      if (!this.musicGain) { a.volume = level; return; }
      a.volume = 1;
      if (instantly) this.musicGain.gain.value = level;
      else this.musicGain.gain.setTargetAtTime(level, this.ctx.currentTime, 0.04);
    }

    _startDucking() {
      this._stopDucking();
      if (!this._ducking()) return;
      const samples = new Uint8Array(1024);
      this.duckTimer = setInterval(() => this._duckTick(samples), 50);
    }

    _stopDucking() {
      clearInterval(this.duckTimer);
      this.duckTimer = null;
    }

    /** Editing the setting in the editor takes effect on the track that's already playing. */
    _syncDucking() {
      if (this.music && this._ducking() && !this.duckTimer) this._startDucking();
      if (!this._ducking() && this.duckTimer) {
        this._stopDucking();
        this.duck = 1;
        this._setMusicLevel();
      }
    }

    _duckTick(samples) {
      const amount = this._ducking();
      const v = this.video;
      let loud = this.voice && !this.voice.paused && !this.voice.ended ? 1 : 0;   // 0 = the clip is quiet, 1 = someone's talking
      if (v && !v.paused && !v.ended && !v.muted && v.readyState > 2) {
        if (v.fmvAnalyser) {
          v.fmvAnalyser.getByteTimeDomainData(samples);
          let sum = 0;
          for (let i = 0; i < samples.length; i++) { const x = (samples[i] - 128) / 128; sum += x * x; }
          const rms = Math.sqrt(sum / samples.length);
          loud = Math.max(loud, Math.min(1, Math.max(0, (rms - 0.008) / 0.04)));
        } else {
          loud = 1;
        }
      }
      const target = 1 - amount * loud;
      // Drop quickly when speech starts; come back up gently so gaps between words don't pump
      this.duck += (target - this.duck) * (target < this.duck ? 0.45 : 0.06);
      this._setMusicLevel();
    }

    // ── Music ──────────────────────────────────────────────────
    _applyMusic(scene) {
      const mu = scene.music || {};
      if (mu.action === 'stop') { this._stopMusic(); return; }
      if (mu.action !== 'play' || !mu.file) return;
      const volume = typeof mu.volume === 'number' ? mu.volume : 1;
      if (this.music && this.musicFile === mu.file) {   // same track carries on across scenes
        this.music.loop = mu.loop !== false;
        this.musicBase = volume;
        this.musicSpec = { file: mu.file, loop: mu.loop !== false, volume };
        this._setMusicLevel();
        return;
      }
      this._stopMusic();
      const a = new Audio(this._url(mu.file));
      a.loop  = mu.loop !== false;
      a.muted = this.muted;
      this.music = a;
      this.musicFile = mu.file;
      this.musicSpec = { file: mu.file, loop: mu.loop !== false, volume };
      this.musicBase = volume;
      this.duck = 1;
      const ctx = this._ducking() ? this._mixer() : null;
      if (ctx) {
        try {   // through a gain node, so the level can glide (and so it works on phones, which ignore .volume)
          const gain = ctx.createGain();
          ctx.createMediaElementSource(a).connect(gain);
          gain.connect(ctx.destination);
          this.musicGain = gain;
          this._wake();
        } catch (e) { this.musicGain = null; }
      }
      this._setMusicLevel(true);
      const p = a.play();
      if (p) p.catch(() => {});
      this._startDucking();
    }

    _stopMusic() {
      const a = this.music;
      const gain = this.musicGain;
      if (!a) return;
      this.music = null;
      this.musicFile = null;
      this.musicGain = null;
      this.musicSpec = null;
      this._stopDucking();
      if (gain) {
        gain.gain.cancelScheduledValues(this.ctx.currentTime);
        gain.gain.setTargetAtTime(0, this.ctx.currentTime, 0.12);
        setTimeout(() => a.pause(), 500);
        return;
      }
      const fade = setInterval(() => {
        a.volume = Math.max(0, a.volume - 0.1);
        if (a.volume <= 0) { clearInterval(fade); a.pause(); }
      }, 40);
    }

    // ── Subtitles ──────────────────────────────────────────────
    // The lines are stored in the game itself (the editor reads the .srt), so nothing extra has to load.
    setSubtitles(on) {
      this.subsOn = !!on;
      if (this.opts.saves) {
        try { localStorage.setItem('fmv-subs:' + (this.game.id || this.game.title), this.subsOn ? '1' : '0'); } catch (e) { /* not remembered */ }
      }
      this._showSubtitle();
    }

    /** The player's own choice if they've made one (exported games), otherwise the project's setting. */
    _subsPreference() {
      if (this.opts.saves) {
        try {
          const saved = localStorage.getItem('fmv-subs:' + (this.game.id || this.game.title));
          if (saved !== null) return saved === '1';
        } catch (e) { /* use the project's setting */ }
      }
      return (this.game.subtitles || {}).on !== false;
    }

    _hasSubtitles() {
      return (this.game.scenes || []).some(s => s.subtitles && (s.subtitles.cues || []).length);
    }

    /** Keep the subtitle line in step with a clip (or stop, given null). */
    _followSubtitles(video) {
      clearInterval(this.subsTimer);
      this.subsVideo = video;
      this._showSubtitle();
      if (video) this.subsTimer = setInterval(() => this._showSubtitle(), 100);
    }

    _showSubtitle() {
      const v = this.subsVideo;
      const scene = this._scene(this.current);
      const cues = (scene && scene.subtitles && scene.subtitles.cues) || [];
      let text = '';
      if (v && this.subsOn && cues.length && !this.closeup) {
        const t = v.currentTime;
        const cue = cues.find(c => t >= c.start && t < c.end);
        if (cue) text = cue.text;
      }
      if (text !== this.subsText.textContent) this.subsText.textContent = text;
      this.subsEl.classList.toggle('on', !!text);
    }

    // ── Saving ─────────────────────────────────────────────────
    // A save is the moment the player arrived in a scene: where they were, what they carried,
    // every variable and the music. Continuing replays that scene from its start.
    _savesOn() {
      return !!this.opts.saves && (this.game.saving || {}).enabled !== false;
    }

    _saveKey() { return 'fmv-save:' + (this.game.id || this.game.title || 'game'); }

    _autosave(scene) {
      if (!this._savesOn() || ['logic', 'closeup', 'puzzle'].includes(scene.type)) return;
      const save = {
        scene: scene.id, vars: this.vars, items: this.items, found: [...this.found],
        pageAt: this.pageAt, placed: this.placed, noticed: [...(this.noticed || [])], music: this.musicSpec, at: Date.now(),
      };
      try { localStorage.setItem(this._saveKey(), JSON.stringify(save)); } catch (e) { /* storage full or blocked: play on */ }
    }

    _saved() {
      if (!this._savesOn()) return null;
      try {
        const save = JSON.parse(localStorage.getItem(this._saveKey()) || 'null');
        return save && this._scene(save.scene) ? save : null;   // ignore saves from an older version of the game
      } catch (e) { return null; }
    }

    _forget() {
      try { localStorage.removeItem(this._saveKey()); } catch (e) { /* nothing to forget */ }
    }

    _continue() {
      const save = this._saved();
      this._closeMenu();
      if (!save) { this.start(); return; }
      this._blank();
      this._stopMusic();
      this.vars   = Object.assign({}, save.vars);
      this.items  = (save.items || []).filter(id => this._item(id));
      this.found  = new Set(save.found || []);
      this.pageAt = save.pageAt || {};
      this.placed = save.placed || {};
      this.noticed = new Set(save.noticed || []);
      if (save.music) this._applyMusic({ music: Object.assign({ action: 'play' }, save.music) });
      this.goTo(save.scene);
    }

    // ── Menus ──────────────────────────────────────────────────
    _menu(title, items) {
      this.menuEl.innerHTML = '';
      const heading = el('div', 'fmv-menu-title');
      heading.textContent = title;
      const list = el('div', 'fmv-menu-items');
      items.forEach(([label, fn]) => {
        const b = el('button', 'fmv-choice');
        b.textContent = label;
        b.addEventListener('click', () => { this._wake(); fn(b); });
        this._voice(b);
        list.appendChild(b);
      });
      this.menuEl.append(heading, list);
      this.menuEl.classList.add('on');
      this.gateEl.classList.remove('on');   // a click on the menu counts as the click browsers wait for
    }

    _closeMenu() { this.menuEl.classList.remove('on'); }

    _resume() {
      this._closeMenu();
      this.paused = false;
      (this.wasPlaying || []).forEach(m => { const p = m.play(); if (p) p.catch(() => {}); });
      this.wasPlaying = null;
    }

    // ── Showcase (the editor's Look workspace) ─────────────────
    /**
     * Show one part of the interface, filled with example content, over a still from the game, so a
     * Maker can see their look while they change it. Everything is drawn by the real styles.
     *   part: 'choices' | 'question' | 'message' | 'items' | 'closeup' | 'menu' | 'subtitles' | 'talk'
     *   sample: { background: { type, file }, items: [{ name, image }], title, line: { character, text } }
     */
    showcase(part, sample) {
      const s = sample || {};
      this.showing = [part, s];
      this._blank();
      [this.timerEl, this.choicesEl, this.promptEl, this.subsEl, this.closeEl, this.invEl, this.sayEl, this.menuEl, this.gateEl]
        .forEach(e => e.classList.remove('on', 'held', 'puzzle'));
      this.bagEl.className = 'fmv-bag';
      this.choicesEl.innerHTML = '';
      const bg = s.background || {};
      const had = this.mediaBox.firstChild;
      if (had && had.dataset.file === bg.file) { /* the same still: keep it, so it doesn't flicker */ }
      else if (bg.file) {
        this.mediaBox.innerHTML = '';
        const m = el(bg.type === 'video' ? 'video' : 'img', 'fmv-media on');
        if (bg.type === 'video') { m.muted = true; m.preload = 'auto'; m.src = this._url(bg.file) + '#t=1'; }
        else m.src = this._url(bg.file);
        m.dataset.file = bg.file;
        this.mediaBox.appendChild(m);
      } else this.mediaBox.innerHTML = '';
      const choices = labels => {
        labels.forEach(label => {
          const b = el('button', 'fmv-choice');
          b.textContent = label;
          this.choicesEl.appendChild(b);
        });
        this.choicesEl.classList.add('on');
      };
      if (part === 'choices') {
        choices(['Open the door', 'Hide under the desk', 'Call out']);
        this.timerEl.classList.add('on');
        this.timerBar.style.transition = 'none';
        this.timerBar.style.transform = 'scaleX(0.6)';
      } else if (part === 'question') {
        this.promptEl.textContent = 'Who was in the room when the lights went out?';
        this.promptEl.classList.add('on');
        choices(['The gardener', 'The housekeeper', 'Nobody']);
      } else if (part === 'message') {
        this.sayEl.textContent = 'The drawer is locked.';
        this.sayEl.classList.add('on', 'held');
      } else if (part === 'talk') {
        const text = (s.line && s.line.text) || 'I was here all evening. Ask anyone. Well, anyone who’s still talking to me.';
        this.talk = { lines: [], at: 0, typed: 0, letters: [], timer: null, done() {} };
        if (!(this.game.characters || []).length) this.game = Object.assign({}, this.game, { characters: [{ id: 'example', name: 'Example' }] });
        this._drawLine({ character: (s.line && s.line.character) || this.game.characters[0].id, text });
        this.talkBox.style.animation = 'none';
        // Type it out when the speed changes; otherwise leave the words up while other things are adjusted
        const speed = (this.game.theme || {}).talkSpeed;
        if (speed !== this.shownSpeed) this._type(); else this._typeAll();
        this.shownSpeed = speed;
      } else if (part === 'frame') {
        this.current = s.sceneId || this.game.startScene;   // for {scene}; it isn't started
        (this.game.variables || []).forEach(v => { this.vars[v.id] = this._typed(v, v.value); });   // their starting values
        this._renderFrame(true);
        const inv = this.game.inventory || {};
        if ((this.game.items || []).length) {
          this.bagEl.className = 'fmv-bag on ' + (inv.corner || 'bottom-left') + (inv.icon ? '' : ' plain');
          this._placeBag();
          this.bagEl.innerHTML = '';
          if (inv.icon) { const img = el('img'); img.src = this._url(inv.icon); this.bagEl.appendChild(img); }
          else this.bagEl.textContent = 'Items';
        }
      } else if (part === 'items') {
        const inv = this.game.inventory || {};
        this.bagEl.className = 'fmv-bag on ' + (inv.corner || 'bottom-left') + (inv.icon ? '' : ' plain');
        this._placeBag();
        this.bagEl.innerHTML = '';
        if (inv.iconOpen || inv.icon) {
          const img = el('img');
          img.src = this._url(inv.iconOpen || inv.icon);
          this.bagEl.appendChild(img);
        } else this.bagEl.textContent = 'Close';
        const grid = el('div', 'fmv-inventory-grid');
        const items = (s.items && s.items.length ? s.items : [{ name: 'Old key' }, { name: 'Torn letter' }, { name: 'Matches' }]).slice(0, 6);
        items.forEach(item => {
          const b = el('button', 'fmv-item');
          if (item.image) { const img = el('img'); img.src = this._url(item.image); b.appendChild(img); }
          const name = el('span');
          name.textContent = item.name;
          b.appendChild(name);
          grid.appendChild(b);
        });
        this.invEl.innerHTML = '';
        this.invEl.appendChild(grid);
        this.invEl.classList.add('on');
      } else if (part === 'closeup') {
        this.closeEl.classList.remove('empty');
        this.closeBox.hidden = false;
        this.boardEl.classList.remove('on');
        this.closePic.src = bg.file && bg.type !== 'video' ? this._url(bg.file) : '';
        this.closePic.style.width = '1200px';
        this.closePic.style.height = '675px';
        this.closePic.style.objectFit = 'cover';
        this.closePic.style.background = '#333';
        this.marksEl.innerHTML = '';
        const mark = el('div', 'fmv-mark lit');
        Object.assign(mark.style, { left: '38%', top: '35%', width: '22%', height: '26%' });
        this.marksEl.appendChild(mark);
        this.closeEl.classList.add('on');
      } else if (part === 'menu') {
        this._menu(s.title || this.game.title || 'Your game', [['Continue', () => {}], ['New game', () => {}]]);
      } else if (part === 'subtitles') {
        this.subsText.textContent = 'I never meant for any of this to happen.';
        this.subsEl.classList.add('on');
      }
    }

    // ── Misc ───────────────────────────────────────────────────
    _note(text) {
      this.noteEl.textContent = text;
      this.noteEl.classList.toggle('on', !!text);
    }

    /** Browsers block sound until the player clicks once; show a start button when that happens. */
    _showGate() { this.gateEl.classList.add('on'); }

    _openGate() {
      this.gateEl.classList.remove('on');
      this._wake();
      if (this.video) this.video.play().catch(() => {});
      this._panelVideos().filter(v => !v.closest('.off') && !v.ended).forEach(v => v.play().catch(() => {}));
      if (this.music) this.music.play().catch(() => {});
      if (this.voice && !this.voice.ended) this.voice.play().catch(() => {});
    }
  }

  window.FMVPlayer = {
    fonts: FONTS,
    mount(root, game, opts) { return new Player(root, game, opts); },
  };
})();
