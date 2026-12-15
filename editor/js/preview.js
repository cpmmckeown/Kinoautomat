/**
 * Kinoautomat — Preview
 *
 * Runs the real runtime player (runtime/preview.html) in an iframe and
 * keeps it in step with the store, so what you see while editing is
 * exactly what the exported game does.
 */

window.Studio = window.Studio || {};

window.Studio.preview = (() => {

  const store = () => window.Studio.store;
  const MUTE_KEY = 'kinoautomat.previewMuted';

  let frame, wrap, muteBtn;
  let ready = false;
  let muted = false;
  let updateTimer = null;
  let shown = null;   // the scene the preview was last asked to play

  function init() {
    frame   = document.getElementById('previewFrame');
    wrap    = document.getElementById('preview');
    muteBtn = document.getElementById('previewMute');
    try { muted = localStorage.getItem(MUTE_KEY) === '1'; } catch (e) { /* storage unavailable */ }
    showMute();

    window.addEventListener('message', e => {
      if (e.source !== frame.contentWindow) return;
      const m = e.data || {};
      if (m.type === 'ready')  { ready = true; if (store().game) reload(); }
      if (m.type === 'scene')  window.Studio.graph.setPlaying(m.id);
      if (m.type === 'escape') exitFull();
    });
    // Loaded only now, so its 'ready' message can't arrive before we're listening
    frame.src = '../runtime/preview.html';

    document.getElementById('previewRestart').addEventListener('click', () => play(currentScene()));
    document.getElementById('previewReveal').addEventListener('click', () => post({ type: 'reveal' }));
    document.getElementById('previewClose').addEventListener('click', exitFull);
    muteBtn.addEventListener('click', () => {
      muted = !muted;
      try { localStorage.setItem(MUTE_KEY, muted ? '1' : '0'); } catch (e) { /* storage unavailable */ }
      showMute();
      post({ type: 'mute', muted });
    });

    store().on(kind => {
      if (kind === 'status') return;
      if (kind === 'load') reload();
      else if (kind === 'select') {
        // 'select' also fires for hotspots and view switches; those shouldn't restart the scene
        if (store().selected && store().selected !== shown) play(store().selected);
        hold();
      }
      else { scheduleUpdate(); hold(); }   // arranging again after watching it play
    });
  }

  function post(msg) {
    if (ready) frame.contentWindow.postMessage(msg, '*');
  }

  function sendGame() {
    post({ type: 'game', game: store().game, baseUrl: store().baseUrl, muted });
  }

  function reload() {
    post({ type: 'reset' });
    sendGame();
    shown = null;
    post({ type: 'start', sceneId: store().game.startScene });
  }

  function scheduleUpdate() {
    clearTimeout(updateTimer);
    updateTimer = setTimeout(sendGame, 120);
  }

  /**
   * While a panels scene is being arranged, the preview stays on the moment that's on the stage, so a change
   * to it can be seen. Back on the map, or after pressing Restart or Play, it plays.
   */
  let held = null;
  function hold() {
    const st = store();
    const s = st.scene(st.selected);
    const now = s && s.type === 'panels' && st.view === 'stage' ? s.id + ':' + st.moment : null;
    if (now === held) return;
    const was = held;
    held = now;
    if (now) { clearTimeout(updateTimer); sendGame(); post({ type: 'moment', index: st.moment, sceneId: s.id }); }
    else if (was && s && was.startsWith(s.id + ':')) play(s.id);
  }

  function currentScene() {
    return store().selected || store().game.startScene;
  }

  /** Play from a given scene, with variables reset to their starting values. */
  function play(sceneId, moment) {
    clearTimeout(updateTimer);
    sendGame();
    shown = sceneId;
    held = null;
    post({ type: 'start', sceneId, moment });
  }

  /** Play the whole game from the start, filling the window. */
  function playFull() {
    wrap.classList.add('full');
    play(store().game.startScene);
    frame.focus();
  }

  /** Leave full-window play. Returns false if it wasn't on. */
  function exitFull() {
    if (!wrap.classList.contains('full')) return false;
    wrap.classList.remove('full');
    return true;
  }

  function showMute() {
    muteBtn.textContent = muted ? 'Sound off' : 'Sound on';
    muteBtn.classList.toggle('off', muted);
  }

  return { init, play, playFull, exitFull };
})();
