// Exercises every window.floraleaf call against the native host.
// Run: tests/run.ps1 host-bridge "<a folder to write into>|<a .ttf font path>"
(async () => {
  const checks = {};
  const ok = (name, pass, detail) => { checks[name] = pass ? `PASS ${detail ?? ''}`.trim() : `FAIL ${detail ?? ''}`.trim(); };
  const tryCheck = async (name, fn) => { try { await fn(); } catch (e) { ok(name, false, e.message); } };
  const d = window.floraleaf;
  const [dir, font] = String(window.__e2eMedia).split('|');
  ok('bridge', !!d && typeof d.saveProject === 'function');

  await tryCheck('recording+range', async () => {
    const bytes = new Uint8Array(3 * 1024 * 1024);
    for (let i = 0; i < bytes.length; i++) bytes[i] = i % 251;
    const r = await d.saveRecording('bridge-test.bin', bytes.buffer);
    ok('recording', /recordings/.test(r.path) && r.url.startsWith('https://floraleaf.example/media/'), r.path);
    const part = await fetch(r.url, { headers: { Range: 'bytes=1000-1999' } });
    const buf = new Uint8Array(await part.arrayBuffer());
    ok('range', part.status === 206 && buf.length === 1000 && buf[0] === 1000 % 251 && buf[999] === 1999 % 251, `${part.status} ${buf.length}`);
    const whole = await fetch(r.url);
    ok('whole', (await whole.arrayBuffer()).byteLength === bytes.length);
    ok('exists', (await d.mediaExists(r.path)) === true && (await d.mediaExists(r.path + '.nope')) === false);
    const forbidden = await fetch('https://floraleaf.example/media/' + btoa('C:\\Windows\\win.ini').replace(/=+$/, ''));
    ok('media-allowlist', forbidden.status === 403, String(forbidden.status));
  });

  await tryCheck('projects', async () => {
    const p = { id: 'bridge-test', name: 'Bridge “test” ✓', tracks: [], value: 0.1 + 0.2 };
    await Promise.all([1, 2, 3].map((n) => d.saveProject({ ...p, n })));
    const list = await d.listProjects();
    const got = list.find((x) => x.id === 'bridge-test');
    ok('projects', got && got.n === 3 && got.name === p.name && got.value === p.value, JSON.stringify(got));
    await d.deleteProject('bridge-test');
    ok('project-delete', !(await d.listProjects()).some((x) => x.id === 'bridge-test'));
  });

  await tryCheck('settings', async () => {
    const before = await d.getSettings();
    await d.saveSettings({ ...before, bridgeTest: 'yes' });
    ok('settings', (await d.getSettings()).bridgeTest === 'yes');
    await d.setLibrary('templates', [{ a: 1 }]);
    ok('library', JSON.stringify(await d.getLibrary('templates')) === '[{"a":1}]');
    ok('library-guard', await d.getLibrary('nope').then(() => false, () => true));
  });

  await tryCheck('export', async () => {
    const out = `${dir}\\bridge-export.bin`;
    ok('export-guard', await d.exportOpen(out).then(() => false, (e) => /save dialog/.test(e.message)));
    await d.e2eAllowOutput(out);
    const id = await d.exportOpen(out);
    await d.exportChunk(id, new Uint8Array([5, 6, 7]).buffer, 3);
    await d.exportChunk(id, new Uint8Array([1, 2, 3]).buffer, 0);
    await d.exportClose(id, false);
    await d.writeFile(out, new Uint8Array([9, 9]).buffer);
    ok('export', true);
    await d.e2eAllowDir(dir);
    const free = await d.freeName(dir, 'bridge-export.bin');
    ok('freeName', /bridge-export \(2\)\.bin$/.test(free), free);
  });

  await tryCheck('fonts', async () => {
    if (!font) return;
    const f = await d.importFont(font);
    ok('font-import', !!f.family && f.url.includes('/media/'), f.family);
    const face = new FontFace('BridgeTest', `url(${f.url})`);
    await face.load();
    ok('font-load', face.status === 'loaded');
    ok('font-list', (await d.listFonts()).some((x) => x.path === f.path));
    await d.removeFont(f.path);
    ok('font-remove', !(await d.listFonts()).some((x) => x.path === f.path));
  });

  await tryCheck('speech', async () => {
    const voices = await d.ttsVoices();
    ok('voices', voices.length > 0, voices.map((v) => v.name).join(', '));
    const said = await d.ttsSpeak({ text: 'FloraLeaf bridge test.', voice: voices[0]?.name ?? '', rate: 2 });
    const a = new Audio(said.url);
    await new Promise((res, rej) => { a.onloadedmetadata = res; a.onerror = () => rej(new Error('audio failed')); });
    ok('tts', a.duration > 0.3, `${a.duration.toFixed(2)}s`);
    const recs = await d.asrRecognizers();
    ok('recognizers', Array.isArray(recs), recs.map((r) => r.culture).join(', '));
  });

  await tryCheck('window', async () => {
    ok('pathForFile', (await d.pathForFile(new File(['x'], 'x.txt'))) === '');
    ok('openFile', (await d.takeOpenFile()) === null);
    window.__bridgeMarker = 1;
    await d.e2eKey('R', ['control']);
    await new Promise((r) => setTimeout(r, 500));
    ok('no-reload', window.__bridgeMarker === 1);
    await d.e2eShot('host-bridge');
    ok('shot', true);
  });

  return checks;
})();
