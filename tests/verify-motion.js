// Motion graphics: every preset draws, loops cleanly and is repeatable, and the panels, keyframes,
// splits, save and reopen, and export all work. Pass an empty output folder with -Media.
(async () => {
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const { store, ops, defaults, engine, exporter, motion, motionPresets, motionModel } = window.__fl;
  const d = window.floraleaf;
  const out = window.__e2eMedia;
  const fails = [];
  const check = (name, ok, extra = '') => { if (!ok) fails.push(`${name}${extra ? `: ${extra}` : ''}`); };
  const clickText = (sel, label) => { const el = [...document.querySelectorAll(sel)].find((x) => x.textContent.trim() === label); el?.click(); return !!el; };
  const shot = async (name) => { await wait(350); await d.e2eShot(name); };

  const W = 480, H = 270;
  const pixels = (c) => c.getContext('2d', { willReadFrequently: true }).getImageData(0, 0, c.width, c.height).data;
  const inked = (data) => { let n = 0; for (let i = 3; i < data.length; i += 4) if (data[i] > 8) n++; return n; };
  const difference = (a, b) => { let sum = 0; for (let i = 0; i < a.length; i++) sum += Math.abs(a[i] - b[i]); return sum / a.length; };
  const frame = (scene, t, end) => {
    const c = document.createElement('canvas');
    motion.renderMotion(scene, t, end, W, H, c);
    return pixels(c);
  };

  await window.__fl.text.loadFonts().catch(() => {});
  await wait(300);

  // ---- Every preset ------------------------------------------------------------------------
  const presets = motionPresets.MOTION_PRESETS;
  check('preset ids are unique', new Set(presets.map((p) => p.id)).size === presets.length);
  let slowest = { name: '', ms: 0 };
  for (const p of presets) {
    const scene = p.build();
    const span = scene.loop > 0 ? scene.loop : p.duration;
    const samples = [0.02, 0.12, 0.25, 0.5, 0.75, 0.98].map((f) => frame(scene, span * f, p.duration));
    check(`${p.id} draws something`, samples.some((s) => inked(s) > 50), `ink ${samples.map(inked)}`);
    // Moves at all: some pair of moments must differ. Titles hold still in the middle.
    check(`${p.id} moves`, samples.slice(1).some((s, i) => difference(samples[i], s) > 0.02));
    // Drawing depends on the scene and the time alone, whatever was drawn in between.
    const again = frame(scene, span * 0.5, p.duration);
    check(`${p.id} is repeatable`, difference(samples[3], again) < 0.0001, `diff ${difference(samples[3], again)}`);
    if (scene.loop > 0) {
      const first = frame(scene, 0, p.duration), wrapped = frame(scene, scene.loop * 2 - 1e-6, p.duration);
      check(`${p.id} loops without a seam`, difference(first, wrapped) < 0.7, `diff ${difference(first, wrapped).toFixed(3)}`);
    }
    const c = document.createElement('canvas');
    const t0 = performance.now();
    motion.renderMotion(scene, span * 0.6, p.duration, 1920, 1080, c);
    const ms = performance.now() - t0;
    if (ms > slowest.ms) slowest = { name: p.id, ms: Math.round(ms) };
  }

  // Scenes keep working at other shapes of frame.
  const tall = document.createElement('canvas');
  motion.renderMotion(motionPresets.MOTION_PRESETS.find((p) => p.id === 'halftone').build(), 1, 6, 270, 480, tall);
  const tallData = pixels(tall);
  check('a filled background covers a portrait frame', tallData[3] === 255 && tallData[tallData.length - 1] === 255);

  // ---- Keyframes on a motion value ---------------------------------------------------------
  const m = motionModel;
  const layer = m.makeLayer({ name: 'Dot', shape: { kind: 'circle', size: 200 }, style: { colors: ['#ffffff'] } });
  const key = `motion.layers.${layer.id}.shape.size`;
  const clip = defaults.makeClip('motion', 't', 0, 4, { motion: m.makeScene([layer]) });
  ops.setKeyframe(clip, key, 0, 100);
  ops.setKeyframe(clip, key, 2, 500);
  check('keyframe reads the deep path', window.__fl.time.evalProp(clip, key, 2) === 500);
  check('resolve applies keyframes', motion.resolveMotion(clip, 2).layers[0].shape.size === 500);
  check('resolve leaves the original alone', clip.motion.layers[0].shape.size === 200);
  check('a plain path still works', window.__fl.time.getPath(clip, 'opacity') === 1 && window.__fl.time.getPath(clip, 'color.brightness') === 0);

  // ---- In the editor -----------------------------------------------------------------------
  check('the home screen offers motion graphics', clickText('.hero .btn', 'Motion graphics'));
  await wait(1200);
  check('it opens on the Motion tab', store.getState().view === 'editor' && store.getState().leftTab === 'motion');
  check('the Motion tab lists every preset', document.querySelectorAll('.motion-tile').length === presets.length, `${document.querySelectorAll('.motion-tile').length}`);
  await shot('motion-tab');

  const tile = [...document.querySelectorAll('.motion-tile')].find((t) => t.textContent.includes('Dot ring'));
  tile.click();
  await wait(500);
  let state = store.getState();
  check('clicking a preset adds a motion clip', state.project.clips.length === 1 && state.project.clips[0].type === 'motion');
  check('the new clip is selected', state.selection[0] === state.project.clips[0].id);
  check('the panel opens on Motion', document.querySelector('.inspector .tabs button.on')?.textContent === 'Motion');
  engine.seek(0.7);
  await shot('motion-editor-loader');

  // The preview really shows it.
  await wait(300);
  const preview = await new Promise((r) => engine.canvas.toBlob(r));
  check('the preview draws the clip', preview && preview.size > 2000, `${preview?.size}`);

  // A slider edit reaches the scene and joins undo.
  const before = store.getState().project.clips[0].motion.layers[0].pattern.count;
  const count = document.querySelector('.inspector input[type=range][aria-label="How many"]');
  check('a How many slider is shown', !!count);
  const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
  count.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }));
  set.call(count, '20');
  count.dispatchEvent(new Event('input', { bubbles: true }));
  count.dispatchEvent(new PointerEvent('pointerup', { bubbles: true }));
  await wait(150);
  check('the slider changes the scene', store.getState().project.clips[0].motion.layers[0].pattern.count === 20, `${before}`);
  store.undo();
  await wait(100);
  check('undo restores it', store.getState().project.clips[0].motion.layers[0].pattern.count === before);

  // Adding a move through the gallery.
  const moves = () => store.getState().project.clips[0].motion.layers[0].moves.length;
  const moveCount = moves();
  clickText('.inspector button', '+ Add a move');
  await wait(120);
  clickText('.move-gallery .chip', 'Pop in');
  await wait(150);
  check('adding a move works', moves() === moveCount + 1);

  // Every shape and every pattern button works without an error.
  for (const label of ['Square', 'Pill', 'Circle', 'Triangle', 'Polygon', 'Star', 'Ring', 'Arc', 'Line', 'Heart', 'Plus', 'Arrow', 'Words', 'Number', 'Bars', 'Pie', 'Trend', 'Circle']) {
    const cell = [...document.querySelectorAll('.motion-cell')].find((c) => c.textContent === label);
    check(`shape button ${label}`, !!cell);
    cell?.click();
    await wait(40);
  }
  check('a chart size does not carry over to a shape', store.getState().project.clips[0].motion.layers[0].shape.size === 120, `${store.getState().project.clips[0].motion.layers[0].shape.size}`);
  for (const label of ['Row', 'Grid', 'Honeycomb', 'Spiral', 'Scatter', 'Flower', 'Wave', 'Infinity', 'Stacked', 'One', 'Circle']) {
    const all = [...document.querySelectorAll('.motion-cell')].filter((c) => c.textContent === label);
    const cell = all[all.length - 1];
    check(`pattern button ${label}`, !!cell);
    cell?.click();
    await wait(40);
  }
  await shot('motion-panel');

  // Adding a layer.
  const layers = () => store.getState().project.clips[0].motion.layers.length;
  clickText('.inspector .chip', '+ Words');
  await wait(150);
  check('adding a layer works', layers() === 2);
  check('the new layer is first', store.getState().project.clips[0].motion.layers[0].shape.kind === 'text');

  // ---- Splitting keeps the animation continuous ---------------------------------------------
  const whole = motionPresets.MOTION_PRESETS.find((p) => p.id === 'rise-letters').build();
  const cid = ops.addClipOfType('motion', { name: 'Split me', motion: whole }, 4);
  await wait(50);
  const startAt = store.getState().project.clips.find((c) => c.id === cid).start;
  store.setState({ selection: [cid] });
  window.__fl.store.transport.set(startAt + 2);
  ops.splitAtPlayhead();
  await wait(100);
  const pieces = store.getState().project.clips.filter((c) => c.name === 'Split me').sort((a, b) => a.start - b.start);
  check('split makes two pieces', pieces.length === 2);
  if (pieces.length === 2) {
    check('the right piece carries on from the cut', Math.abs(pieces[1].in - 2) < 1e-3, `${pieces[1].in}`);
    check('the left piece remembers the rest', Math.abs((pieces[0].motion.tail ?? 0) - 2) < 1e-3, `${pieces[0].motion.tail}`);
    const a = pieces[0], b = pieces[1];
    const leftEnd = a.in + a.duration + a.motion.tail, rightEnd = b.in + b.duration + (b.motion.tail ?? 0);
    check('both pieces agree when the scene ends', Math.abs(leftEnd - 4) < 1e-3 && Math.abs(rightEnd - 4) < 1e-3);
  }

  // ---- Saving keeps the scene ---------------------------------------------------------------
  const saved = JSON.parse(JSON.stringify(store.getState().project));
  const normal = defaults.normalizeProject(saved);
  check('a saved scene comes back unchanged', JSON.stringify(normal.clips[0].motion) === JSON.stringify(store.getState().project.clips[0].motion));

  // ---- Export -------------------------------------------------------------------------------
  const sparkle = motionPresets.MOTION_PRESETS.find((p) => p.id === 'dot-ring').build();
  const p = { ...defaults.makeProject('Motion export'), width: 640, height: 360 };
  const track = p.tracks.find((t) => t.kind === 'video');
  p.clips.push(defaults.makeClip('motion', track.id, 0, 2, { name: 'Dots', motion: sparkle }));
  const result = await exporter.exportProject(p, { container: 'mp4', width: 640, height: 360, fps: 30, videoBitrate: 2000000, audioBitrate: 128000, rangeStart: 0, rangeEnd: 1.5 }, () => {}, new AbortController().signal);
  const bytes = result.bytes ?? result.buffer ?? result.data;
  const size = bytes?.byteLength ?? result.size ?? 0;
  check('a motion clip exports to MP4', size > 2000, `${size} bytes, keys ${Object.keys(result)}`);
  let exportedTo = '';
  if (out && bytes && d?.writeFile) {
    const path = `${out}\\motion-export.mp4`;
    await d.e2eAllowOutput?.(path);
    await d.writeFile(path, bytes);
    exportedTo = path;
  }

  // Screens for a visual check.
  store.setState({ selection: [] });
  for (const id of ['sunflower', 'bars', 'wavy-text']) {
    const q = motionPresets.MOTION_PRESETS.find((x) => x.id === id);
    const cl = ops.addClipOfType('motion', { name: q.name, motion: q.build() }, q.duration);
    window.__fl.store.transport.set(store.getState().project.clips.find((c) => c.id === cl).start + q.duration * 0.6);
    engine.seek(window.__fl.store.transport.time);
    await shot(`motion-${id}`);
    ops.deleteSelected();
  }

  return { presets: presets.length, slowest1080p: slowest, bytes: size, exportedTo, fails };
})()
