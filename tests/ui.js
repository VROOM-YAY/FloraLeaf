// UI and render-coverage test. Runs inside the real desktop app (WebView2) against the dev server.
(async () => {
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const errors = [];
  window.addEventListener('error', (e) => errors.push(e.message));
  window.addEventListener('unhandledrejection', (e) => errors.push(String(e.reason?.message ?? e.reason)));
  const out = {};

  const makeClip = async (seconds) => {
    const c = document.createElement('canvas'); c.width = 640; c.height = 360;
    const g = c.getContext('2d');
    const ac = new AudioContext(); await ac.resume();
    const dest = ac.createMediaStreamDestination();
    const o = ac.createOscillator(); const gn = ac.createGain(); gn.gain.value = 0.3;
    o.connect(gn); gn.connect(dest); o.start();
    const stream = new MediaStream([...c.captureStream(30).getVideoTracks(), ...dest.stream.getAudioTracks()]);
    const r = new MediaRecorder(stream, { mimeType: 'video/webm;codecs=vp8,opus', videoBitsPerSecond: 3e6 });
    const parts = []; r.ondataavailable = (e) => parts.push(e.data);
    const t0 = performance.now(); r.start(200);
    await new Promise((res) => {
      const iv = setInterval(() => {
        const t = (performance.now() - t0) / 1000;
        g.fillStyle = `hsl(${t * 60},70%,50%)`; g.fillRect(0, 0, 640, 360);
        if (t > seconds) { clearInterval(iv); res(); }
      }, 33);
    });
    await new Promise((res) => { r.onstop = res; r.stop(); });
    o.stop(); ac.close();
    return new File(parts, 'ui-clip.webm', { type: 'video/webm' });
  };

  const file = await makeClip(4);
  document.querySelector('.btn.primary').click();
  await wait(500);
  const { store, ops, assetFromFile, engine } = window.__fl;
  const asset = await assetFromFile(file);
  store.update((p) => { p.media.push(asset); p.name = 'ui-test'; });
  ops.addMediaToTimeline(asset); ops.addMediaToTimeline(asset);
  await wait(1200);

  // 1. Compile and run every shader directly, so nothing depends on the render loop.
  const { Compositor } = await import('/src/engine/compositor.ts');
  const { EFFECTS, TRANSITIONS, FILTERS } = await import('/src/engine/effects.ts');
  const { makeClip: mk, makeProject } = await import('/src/model/defaults.ts');
  const src = document.createElement('canvas'); src.width = 320; src.height = 180;
  const sg = src.getContext('2d');
  const grad = sg.createLinearGradient(0, 0, 320, 180); grad.addColorStop(0, '#87AD39'); grad.addColorStop(1, '#A56FFF');
  sg.fillStyle = grad; sg.fillRect(0, 0, 320, 180);
  const provider = { get: () => ({ el: src, w: 320, h: 180, key: 'test' }) };
  const canvas = document.createElement('canvas');
  const comp = new Compositor(canvas);
  comp.setSize(320, 180);
  const proj = makeProject('shader-test');
  const track = proj.tracks.find((t) => t.kind === 'video').id;
  const a = mk('image', track, 0, 2, { mediaId: 'x' });
  const b = mk('image', track, 2, 2, { mediaId: 'x' });
  proj.clips = [a, b];
  const rendered = () => {
    const k = document.createElement('canvas'); k.width = 16; k.height = 9;
    const g = k.getContext('2d'); g.drawImage(canvas, 0, 0, 16, 9);
    const d = g.getImageData(0, 0, 16, 9).data; let sum = 0;
    for (let i = 0; i < d.length; i += 4) sum += d[i] + d[i + 1] + d[i + 2];
    return sum;
  };
  const failures = [];
  const attempt = (label, fn, t) => {
    try { fn(); comp.render(proj, t, provider); if (!rendered()) failures.push(`${label}: blank`); }
    catch (e) { failures.push(`${label}: ${e.message.slice(0, 160)}`); }
  };
  // Most blend modes are black over black by definition, so test them on a mid-grey backdrop.
  proj.background.color = '#808080';
  for (const e of EFFECTS) attempt(`fx:${e.id}`, () => { a.effects = [{ id: 'x', effectId: e.id, params: {}, enabled: true }]; }, 1);
  a.effects = [];
  // Sampled off the midpoint: a dip to black is correctly black at exactly 50%.
  for (const t of TRANSITIONS) for (const at of [1.7, 1.95, 2.3]) attempt(`tr:${t.id}`, () => { a.transition = { type: t.id, duration: 1 }; }, at);
  delete a.transition;
  for (const f of FILTERS) attempt(`filter:${f.id}`, () => { a.filterId = f.id; }, 1);
  a.filterId = '';
  for (const m of ['linear', 'mirror', 'circle', 'rectangle', 'heart', 'star']) attempt(`mask:${m}`, () => { a.mask.shape = m; }, 1);
  a.mask.shape = 'none';
  for (const m of ['multiply', 'screen', 'overlay', 'darken', 'lighten', 'colorDodge', 'colorBurn', 'hardLight', 'softLight', 'difference', 'exclusion', 'add', 'linearBurn']) attempt(`blend:${m}`, () => { a.blend = m; }, 1);
  a.blend = 'normal';
  attempt('chroma', () => { a.chroma.enabled = true; }, 1);
  a.chroma.enabled = false;
  attempt('curves', () => { a.curves.rgb = [[0, 0], [0.5, 0.7], [1, 1]]; }, 1);
  attempt('wheels+hsl', () => { a.wheels.gain = [0.2, 0, -0.1]; a.hsl[3] = [0.3, 0.2, 0.1]; }, 1);
  attempt('border+shadow', () => { a.border.width = 0.02; a.border.shadow = 0.6; a.scale = 0.7; }, 1);
  proj.background.type = 'blur';
  attempt('blur background', () => {}, 1);
  comp.destroy();
  out.shaders = { effects: EFFECTS.length, transitions: TRANSITIONS.length, filters: FILTERS.length, failures };

  // 2. Every left panel and every inspector tab, for each clip type.
  const rail = [...document.querySelectorAll('.toptabs button')];
  for (const b2 of rail) { b2.click(); await wait(60); }
  out.leftPanels = rail.length;

  ops.addClipOfType('text', { name: 'Text', text: (await import('/src/model/defaults.ts')).defaultText('Hello') });
  ops.addClipOfType('sticker', { sticker: 'leaf', name: 'Leaf', scale: 0.3 });
  ops.addClipOfType('effect', { name: 'FX', effects: [{ id: 'e', effectId: 'blur', params: { amount: 0.2 }, enabled: true }] }, 2);
  ops.addClipOfType('filter', { name: 'Look', filterId: 'meadow' }, 2);
  ops.addClipOfType('adjust', { name: 'Adjust' }, 2);
  let tabsOpened = 0;
  for (const c of store.getState().project.clips) {
    store.setState({ selection: [c.id] });
    await wait(40);
    for (const t of document.querySelectorAll('.tabs button')) {
      t.click(); await wait(40);
      document.querySelectorAll('details.section').forEach((d) => { d.open = true; });
      await wait(30);
      tabsOpened++;
    }
  }
  store.setState({ selection: [] });
  await wait(60);
  out.inspectorTabs = tabsOpened;
  out.appStillMounted = !!document.querySelector('.timeline') && !!document.querySelector('.inspector');

  // 3. Real pointer gestures on the timeline.
  const pointer = (type, target, x, y) => target.dispatchEvent(new PointerEvent(type, { bubbles: true, cancelable: true, clientX: x, clientY: y, button: 0, pointerId: 1 }));
  const drag = async (el, dx) => {
    const r = el.getBoundingClientRect();
    const x = r.left + r.width / 2, y = r.top + r.height / 2;
    pointer('pointerdown', el, x, y);
    for (let i = 1; i <= 6; i++) { pointer('pointermove', window, x + (dx * i) / 6, y); await wait(16); }
    pointer('pointerup', window, x + dx, y);
    await wait(80);
  };
  store.update((p) => { p.snap = false; });
  const zoom = store.getState().zoom;
  const textClip = () => store.getState().project.clips.find((c) => c.type === 'text');
  const start0 = textClip().start;
  await drag(document.querySelector('.clip.text'), 120);
  const moved = textClip().start - start0;
  const dur0 = textClip().duration;
  await drag(document.querySelector('.clip.text .h.r'), -60);
  const trimmed = textClip().duration - dur0;
  store.undo(); await wait(40);
  const undone = textClip().duration === dur0;
  out.pointer = { expectedMove: +(120 / zoom).toFixed(2), moved: +moved.toFixed(2), expectedTrim: +(-60 / zoom).toFixed(2), trimmed: +trimmed.toFixed(2), undone };

  // Main-track reorder: drag the first clip past the second, magnet keeps it gap-free.
  const mainClips = () => store.getState().project.clips.filter((c) => c.type === 'video').sort((x, y) => x.start - y.start);
  const firstId = mainClips()[0].id;
  await drag(document.querySelector('.track.main .clip'), mainClips()[0].duration * zoom * 1.6);
  const after = mainClips();
  out.reorder = { swapped: after[0].id !== firstId, gapFree: Math.abs(after[0].start) < 1e-3 && Math.abs(after[0].start + after[0].duration - after[1].start) < 1e-3 };

  // 4. Keyboard.
  const key = (k, extra = {}) => { window.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true, ...extra })); };
  engine.seek(1); await wait(100);
  store.setState({ selection: [mainClips()[0].id] });
  const n0 = store.getState().project.clips.length;
  key('s'); await wait(60);
  const n1 = store.getState().project.clips.length;
  key('z', { ctrlKey: true }); await wait(60);
  const n2 = store.getState().project.clips.length;
  out.keyboard = { split: n1 === n0 + 1, undo: n2 === n0 };

  // 5. Speed maths and a full-feature export, reopened to confirm it plays at the right length.
  const clips = mainClips();
  const D = asset.duration;
  store.update((p) => {
    const [c0, c1] = [p.clips.find((c) => c.id === clips[0].id), p.clips.find((c) => c.id === clips[1].id)];
    ops.setSpeed(p, c0, 2);
    c0.transition = { type: 'leafwipe', duration: 0.6 };
    c0.mask = { ...c0.mask, shape: 'heart', w: 1.2, h: 1.2 };
    c0.keyframes['color.saturation'] = [{ t: 0, v: -1, ease: 'linear' }, { t: 1, v: 0.5, ease: 'linear' }];
    c1.reverse = true;
    ops.setSpeedCurve(p, c1, [{ x: 0, y: 0.5 }, { x: 0.5, y: 3 }, { x: 1, y: 0.5 }]);
    c1.audio = { ...c1.audio, eq: c1.audio.eq.map((_, i) => (i % 2 ? 3 : -3)), denoise: 0.5, voice: 'robot', reverb: 0.3, compressor: true, pitch: 2, fadeIn: 0.3 };
    c0.audio.duckOthers = 0.5;
  });
  const p2 = store.getState().project;
  const fast = p2.clips.find((c) => c.id === clips[0].id);
  out.speed = { expected: +(D / 2).toFixed(2), got: +fast.duration.toFixed(2) };
  const ex = await import('/src/engine/export.ts');
  const { projectDuration } = await import('/src/model/time.ts');
  const total = projectDuration(p2);
  const t0 = performance.now();
  const r = await ex.exportProject(p2, { container: 'mp4', width: 640, height: 360, fps: 30, videoBitrate: 2e6, audioBitrate: 128000, rangeStart: 0, rangeEnd: total }, () => {}, new AbortController().signal);
  const v = document.createElement('video'); v.muted = true; v.src = URL.createObjectURL(new Blob([r.bytes], { type: 'video/mp4' }));
  await new Promise((res, rej) => { v.onloadeddata = res; v.onerror = () => rej(new Error('export will not play')); });
  const mix = await ex.renderMix(p2, 0, total);
  let peak = 0; const s = mix.getChannelData(0);
  let finite = true;
  for (let i = 0; i < s.length; i += 8) { if (!Number.isFinite(s[i])) finite = false; peak = Math.max(peak, Math.abs(s[i])); }
  out.fullExport = { seconds: +((performance.now() - t0) / 1000).toFixed(1), expected: +total.toFixed(2), got: +v.duration.toFixed(2), bytes: r.bytes.byteLength, audioPeak: +peak.toFixed(3), audioFinite: finite };

  out.uncaughtErrors = [...new Set(errors)].slice(0, 8);
  return out;
})()
