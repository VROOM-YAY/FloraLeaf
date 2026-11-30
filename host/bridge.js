// Injected by the FloraLeaf host before any page script runs. It recreates the
// `window.floraleaf` API the editor expects, on top of WebView2.
//  - Calls go out as POST requests to the host's private origin, which the host answers
//    itself (nothing ever reaches the network). Bytes travel as the raw request body.
//  - Events come back through chrome.webview messages.
(() => {
  'use strict';
  if (window.floraleaf || !window.chrome || !window.chrome.webview) return;
  const webview = window.chrome.webview;
  const BASE = 'https://floraleaf.example/__ipc/';
  const E2E = /*E2E*/false;

  const call = async (name, args, body) => {
    const url = BASE + name + '?a=' + encodeURIComponent(JSON.stringify(args || []));
    const r = await fetch(url, { method: 'POST', body: body === undefined ? null : body, cache: 'no-store' });
    const text = await r.text();
    if (!r.ok) throw new Error(text || `FloraLeaf: ${name} failed`);
    return text ? JSON.parse(text) : undefined;
  };

  const listeners = new Map();
  const on = (type, fn) => {
    if (!listeners.has(type)) listeners.set(type, new Set());
    const set = listeners.get(type);
    set.add(fn);
    return () => set.delete(fn);
  };
  const replies = new Map();
  let seq = 0;
  webview.addEventListener('message', (e) => {
    const m = e.data;
    if (!m || typeof m !== 'object') return;
    if (m.type === 'reply') {
      const done = replies.get(m.id);
      if (done) { replies.delete(m.id); done(m.value); }
      return;
    }
    const set = listeners.get(m.type);
    if (set) for (const fn of set) { try { fn(m.payload); } catch (err) { console.error(err); } }
  });
  const send = (type, payload) => webview.postMessage({ type, payload });

  const api = {
    // The real path of a dropped or picked file. WebView2 hands File objects to the host,
    // which reads the path, so this one is asynchronous.
    pathForFile: (file) => new Promise((resolve) => {
      const id = ++seq;
      replies.set(id, (p) => resolve(p || ''));
      try { webview.postMessageWithAdditionalObjects({ type: 'pathForFile', id }, [file]); }
      catch { replies.delete(id); resolve(''); }
    }),
    mediaUrl: (p) => call('mediaUrl', [p]),
    mediaExists: (p) => call('mediaExists', [p]),
    listProjects: () => call('listProjects'),
    saveProject: (project) => call('saveProject', [String(project.id)], JSON.stringify(project)),
    deleteProject: (id) => call('deleteProject', [id]),
    saveRecording: (name, bytes) => call('saveRecording', [name], bytes),
    saveDialog: (name, ext) => call('saveDialog', [name, ext]),
    writeFile: (p, bytes) => call('writeFile', [p], bytes),
    exportOpen: (p) => call('exportOpen', [p]),
    exportChunk: (id, bytes, position) => call('exportChunk', [id, position], bytes),
    exportClose: (id, discard) => call('exportClose', [id, !!discard]),
    showInFolder: (p) => call('showInFolder', [p]),
    getSettings: () => call('getSettings'),
    saveSettings: (value) => call('saveSettings', [], JSON.stringify(value)),
    ttsVoices: () => call('ttsVoices'),
    ttsSpeak: (request) => call('ttsSpeak', [], JSON.stringify(request)),
    asrRecognizers: () => call('asrRecognizers'),
    asrTranscribe: (bytes, culture, seconds) => call('asrTranscribe', [culture, seconds], bytes),
    onAsrProgress: (fn) => on('asr:progress', fn),
    // Save-before-close handshake. `quitting` is true when the whole app is quitting.
    onBeforeClose: (fn) => { on('app:beforeClose', (info) => fn(!!(info && info.quitting))); },
    closeReady: () => send('app:closeReady'),
    closeCancel: () => send('app:closeCancel'),
    takeOpenFile: () => call('takeOpenFile'),
    onOpenFile: (fn) => { on('app:openFile', () => fn()); },
    listFonts: () => call('listFonts'),
    importFont: (p) => call('importFont', [p]),
    removeFont: (p) => call('removeFont', [p]),
    listStickers: () => call('listStickers'),
    importSticker: (p) => call('importSticker', [p]),
    removeSticker: (p) => call('removeSticker', [p]),
    getLibrary: (name) => call('getLibrary', [name]),
    setLibrary: (name, value) => call('setLibrary', [name], JSON.stringify(value)),
    pickFolder: () => call('pickFolder'),
    freeName: (dir, name) => call('freeName', [dir, name]),
  };
  if (E2E) Object.assign(api, {
    e2eShot: (name) => call('e2eShot', [name]),
    e2eKey: (keyCode, modifiers) => call('e2eKey', [keyCode, modifiers || []]),
    e2eAllowOutput: (p) => call('e2eAllowOutput', [p]),
    e2eAllowDir: (p) => call('e2eAllowDir', [p]),
    e2eCloseWindow: () => call('e2eCloseWindow'),
  });
  Object.defineProperty(window, 'floraleaf', { value: Object.freeze(api), enumerable: true });

  // ---- Window buttons -------------------------------------------------------------
  // The page draws its own title bar and leaves the top-right corner free for these.
  const GLYPH = { min: '', max: '', restore: '', close: '' };
  const mountCaption = () => {
    if (document.getElementById('fl-caption')) return;
    const style = document.createElement('style');
    style.textContent = `
      #fl-caption { position: fixed; top: 0; right: 0; height: 40px; display: flex; z-index: 2147483647;
        app-region: no-drag; -webkit-app-region: no-drag; user-select: none; }
      #fl-caption.hidden { display: none; }
      #fl-caption button { width: 46px; height: 100%; border: 0; margin: 0; padding: 0; background: transparent;
        color: #e6eef0; font: 10px 'Segoe Fluent Icons', 'Segoe MDL2 Assets'; cursor: default; outline: none;
        app-region: no-drag; -webkit-app-region: no-drag; transition: background-color .1s; }
      #fl-caption button:hover { background: rgba(255, 255, 255, .09); }
      #fl-caption button:active { background: rgba(255, 255, 255, .05); }
      #fl-caption button.close:hover { background: #c42b1c; color: #fff; }
      #fl-caption button.close:active { background: #b22a1b; }`;
    const bar = document.createElement('div');
    bar.id = 'fl-caption';
    const make = (action, label, glyph) => {
      const b = document.createElement('button');
      b.className = action; b.title = label; b.setAttribute('aria-label', label); b.tabIndex = -1;
      b.textContent = glyph;
      b.addEventListener('click', () => send('win', action));
      bar.appendChild(b);
      return b;
    };
    make('min', 'Minimize', GLYPH.min);
    const max = make('max', 'Maximize', GLYPH.max);
    make('close', 'Close', GLYPH.close);
    on('window:state', (s) => {
      max.textContent = s.maximized ? GLYPH.restore : GLYPH.max;
      max.title = s.maximized ? 'Restore' : 'Maximize';
    });
    document.head.appendChild(style);
    document.documentElement.appendChild(bar);
    send('win', 'ready');
  };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', mountCaption, { once: true });
  else mountCaption();
})();
