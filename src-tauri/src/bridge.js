// Injected by the FloraLeaf host before any page script runs. It recreates the
// `window.floraleaf` API the editor expects, on top of Tauri (WebView2 on Windows,
// WKWebView on macOS, WebKitGTK on Linux).
//  - Calls go to the host's one command, `fl_ipc`, as raw bytes: the call name and its
//    JSON arguments ride in headers, bytes travel as the body. Nothing reaches the network.
//  - Events come back through window.__flEmit, which the host calls.
(() => {
  'use strict';
  if (window.floraleaf || window.top !== window) return;
  const T = window.__TAURI_INTERNALS__;
  if (!T || typeof T.invoke !== 'function') return;
  const E2E = /*E2E*/false;
  const OS = /*OS*/'windows';
  const enc = new TextEncoder();
  const dec = new TextDecoder();

  const toBytes = async (body) => {
    if (body === undefined || body === null) return new Uint8Array(0);
    if (typeof body === 'string') return enc.encode(body);
    if (body instanceof Uint8Array) return body;
    if (body instanceof ArrayBuffer) return new Uint8Array(body);
    if (ArrayBuffer.isView(body)) return new Uint8Array(body.buffer, body.byteOffset, body.byteLength);
    if (body instanceof Blob) return new Uint8Array(await body.arrayBuffer());
    return enc.encode(String(body));
  };

  const call = async (name, args, body) => {
    const bytes = await toBytes(body);
    let out;
    try {
      out = await T.invoke('fl_ipc', bytes, {
        headers: { 'X-FL-Call': name, 'X-FL-Args': encodeURIComponent(JSON.stringify(args || [])) },
      });
    } catch (e) {
      throw new Error(typeof e === 'string' ? e : (e && e.message) || `FloraLeaf: ${name} failed`);
    }
    const text = out instanceof ArrayBuffer ? dec.decode(out)
      : typeof out === 'string' ? out
      : out == null ? '' : JSON.stringify(out);
    return text ? JSON.parse(text) : undefined;
  };

  const listeners = new Map();
  const on = (type, fn) => {
    if (!listeners.has(type)) listeners.set(type, new Set());
    const set = listeners.get(type);
    set.add(fn);
    return () => set.delete(fn);
  };
  Object.defineProperty(window, '__flEmit', {
    value: (m) => {
      if (!m || typeof m !== 'object') return;
      const set = listeners.get(m.type);
      if (set) for (const fn of set) { try { fn(m.payload); } catch (err) { console.error(err); } }
    },
  });
  const send = (name, payload) => { call(name, payload === undefined ? [] : [payload]).catch(() => {}); };

  // ---- Real paths of dropped or picked files ----------------------------------------
  // Windows: WebView2 hands File objects to the host, which reads their path.
  const replies = new Map();
  let seq = 0;
  const webview = window.chrome && window.chrome.webview;
  if (webview) {
    webview.addEventListener('message', (e) => {
      const m = e.data;
      if (!m || typeof m !== 'object' || m.type !== 'reply') return;
      const done = replies.get(m.id);
      if (done) { replies.delete(m.id); done(m.value); }
    });
  }
  const pathFromWebView2 = (file) => new Promise((resolve) => {
    const id = ++seq;
    replies.set(id, (p) => resolve(p || ''));
    try { webview.postMessageWithAdditionalObjects({ type: 'pathForFile', id }, [file]); }
    catch { replies.delete(id); resolve(''); }
  });
  // macOS and Linux: WebKit never reveals a file's path, so the file is copied into
  // FloraLeaf's own "imported" folder and that copy's path is used. The same file
  // (name and size) is only copied once.
  const copied = new WeakMap();
  const pathFromCopy = async (file) => {
    if (!(file instanceof Blob)) return '';
    if (copied.has(file)) return copied.get(file);
    const opened = await call('importOpen', [file.name || 'file', file.size, file.lastModified || 0]);
    if (opened.path) { copied.set(file, opened.path); return opened.path; }
    const CHUNK = 8 << 20;
    try {
      for (let pos = 0; pos < file.size; pos += CHUNK) await call('importChunk', [opened.id], file.slice(pos, pos + CHUNK));
    } catch (e) {
      await call('importClose', [opened.id, true]).catch(() => {});
      throw e;
    }
    const path = await call('importClose', [opened.id, false]);
    copied.set(file, path);
    return path;
  };

  const api = {
    pathForFile: (file) => (webview && webview.postMessageWithAdditionalObjects ? pathFromWebView2(file) : pathFromCopy(file).catch((e) => { console.warn(e); return ''; })),
    mediaUrl: (p) => call('mediaUrl', [p]),
    mediaExists: (p) => call('mediaExists', [p]),
    listProjects: () => call('listProjects'),
    saveProject: (project) => call('saveProject', [String(project.id), ++seq], JSON.stringify(project)),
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
    closeReady: () => send('closeReady'),
    closeCancel: () => send('closeCancel'),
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

  // Test runs: the host evaluates a script and gets its result back through this.
  Object.defineProperty(window, '__flReport', {
    value: (kind, value) => call('report', [kind, JSON.stringify(value === undefined ? null : value)]).catch(() => {}),
  });

  // ---- Window buttons (Windows) ----------------------------------------------------
  // On Windows the page draws its own title bar and leaves the top-right corner free for
  // these. macOS and Linux keep the system's own title bar and buttons.
  if (OS !== 'windows') return;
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
