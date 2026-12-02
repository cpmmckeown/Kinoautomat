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
      }
      else scheduleUpdate();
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

  function currentScene() {
    return store().selected || store().game.startScene;
  }

  /** Play from a given scene, with variables reset to their starting values. */
  function play(sceneId) {
    clearTimeout(updateTimer);
    sendGame();
    shown = sceneId;
    post({ type: 'start', sceneId });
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

  return { init, playFull, exitFull };
})();
