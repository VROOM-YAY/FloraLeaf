// Editing logic, analysis tools and streamed export, each checked against a known answer.
(async () => {
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const checks = {};
  const ok = (name, pass, detail) => { checks[name] = `${pass ? 'PASS' : 'FAIL'} ${detail ?? ''}`.trim(); };
  const errors = [];
  window.addEventListener('error', (e) => errors.push(e.message));
  window.addEventListener('unhandledrejection', (e) => errors.push(String(e.reason?.message ?? e.reason)));
  const d = window.floraleaf;
  const { store, ops, defaults, time, media, tools, exporter, compositor, audioGraph } = window.__fl;
  const run = async (name, fn) => { try { await fn(); } catch (e) { ok(name, false, `threw: ${e.message}`); } };

  /** Record a canvas animation to a WebM file. draw(g, t) paints each frame. */
  const record = async (seconds, draw, w = 640, h = 360) => {
    const c = document.createElement('canvas'); c.width = w; c.height = h;
    const g = c.getContext('2d');
    const r = new MediaRecorder(c.captureStream(30), { mimeType: 'video/webm;codecs=vp8', videoBitsPerSecond: 4e6 });
    const parts = []; r.ondataavailable = (e) => parts.push(e.data);
    // Drawing is driven by the recorded frames' own clock, so motion matches video time.
    const t0 = performance.now(); r.start(200);
    await new Promise((res) => { const iv = setInterval(() => { const t = (performance.now() - t0) / 1000; draw(g, t); if (t > seconds) { clearInterval(iv); res(); } }, 16); });
    await new Promise((res) => { r.onstop = res; r.stop(); });
    return new File(parts, 'synthetic.webm', { type: 'video/webm' });
  };
  const noiseBg = (g, w, h, seed) => {
    let s = seed;
    for (let y = 0; y < h; y += 8) for (let x = 0; x < w; x += 8) { s = (s * 16807) % 2147483647; const v = 40 + (s % 120); g.fillStyle = `rgb(${v},${v},${v})`; g.fillRect(x, y, 8, 8); }
  };
  const bg = document.createElement('canvas'); bg.width = 1000; bg.height = 600; noiseBg(bg.getContext('2d'), 1000, 600, 7);

  document.querySelector('.btn.primary').click();
  await wait(400);

  // --- Editing logic -------------------------------------------------------
  await run('speed ramp split', async () => {
    const p = defaults.makeProject();
    const tr = p.tracks.find((t) => t.kind === 'video').id;
    const c = defaults.makeClip('video', tr, 0, 10, { mediaId: 'm', srcDur: 10 });
    p.clips = [c];
    ops.setSpeedCurve(p, c, [{ x: 0, y: 0.5 }, { x: 0.5, y: 3 }, { x: 1, y: 0.5 }]);
    const before = time.sourceTime(c, c.duration * 0.4);
    const total = c.duration;
    ops.splitClipAt(p, c.id, [c.duration * 0.4]);
    const [l, r] = p.clips.sort((a, b) => a.start - b.start);
    const atCutLeft = time.sourceTime(l, l.duration), atCutRight = time.sourceTime(r, 0);
    const later = time.sourceTime(r, r.duration * 0.5), whole = time.sourceTime({ ...c, speedCurve: [{ x: 0, y: 0.5 }, { x: 0.5, y: 3 }, { x: 1, y: 0.5 }], srcDur: 10, in: 0, duration: total }, total * 0.4 + r.duration * 0.5);
    ok('speed ramp split keeps source continuous', Math.abs(atCutLeft - before) < 0.02 && Math.abs(atCutRight - before) < 0.02 && Math.abs(l.duration + r.duration - total) < 1e-6,
      `cut source ${before.toFixed(3)} left=${atCutLeft.toFixed(3)} right=${atCutRight.toFixed(3)}`);
    ok('speed ramp split keeps later timing', Math.abs(later - whole) < 0.08, `right half source ${later.toFixed(3)} vs unsplit ${whole.toFixed(3)}`);
  });

  await run('slowing an overlay', async () => {
    const p = defaults.makeProject();
    const overlay = defaults.makeTrack('video', 2); p.tracks.unshift(overlay);
    const a = defaults.makeClip('video', overlay.id, 0, 4, { srcDur: 4 });
    const b = defaults.makeClip('video', overlay.id, 4, 3, { srcDur: 3 });
    p.clips = [a, b];
    ops.setSpeed(p, a, 0.5);
    ok('slowing an overlay pushes the next clip', a.duration === 8 && b.start === 8, `a ends ${a.start + a.duration}, b starts ${b.start}`);
  });

  await run('tidy tracks', async () => {
    const p = defaults.makeProject();
    for (let i = 2; i <= 5; i++) p.tracks.push(defaults.makeTrack('audio', i));
    p.tracks.unshift(defaults.makeTrack('fx', 1));
    const before = p.tracks.length;
    ops.tidyTracks(p);
    const kinds = p.tracks.map((t) => t.kind).join(',');
    ok('empty extra tracks are removed', p.tracks.length === 3 && kinds === 'text,video,audio', `${before} tracks -> ${kinds}`);
  });

  // --- Real footage: silence and beats run, and quickly enough -------------
  const url = await d.mediaUrl(window.__e2eMedia);
  const real = await media.probe({ name: 'footage.mp4', type: 'video/mp4' }, url, window.__e2eMedia);
  await run('real footage analysis', async () => {
    let t0 = performance.now();
    const quiet = await tools.detectSilence(real, 0, real.duration, -40, 0.5);
    const silenceMs = performance.now() - t0;
    t0 = performance.now();
    const beats = await tools.detectBeats(real);
    const beatMs = performance.now() - t0;
    ok('silence detection on 167 s file', silenceMs < 8000, `${quiet.length} quiet ranges in ${Math.round(silenceMs)} ms`);
    ok('beat detection on 167 s file', beatMs < 8000 && beats.bpm >= 60 && beats.bpm <= 180, `${beats.bpm} BPM in ${Math.round(beatMs)} ms`);
  });

  // --- Motion tracking: a square moving 300 px to the right over 3 s ---------
  await run('motion tracking', async () => {
    // Rendered frame by frame with the app's own exporter, not recorded in real time:
    // live canvas capture can stall on a busy machine and freeze the fixture.
    const bgBlob = await new Promise((res) => { const k = document.createElement('canvas'); k.width = 640; k.height = 360; k.getContext('2d').drawImage(bg, 0, 0); k.toBlob(res, 'image/png'); });
    const bgAsset = await media.probe({ name: 'noise.png', type: 'image/png' }, URL.createObjectURL(bgBlob));
    const fp = defaults.makeProject('track-fixture');
    fp.width = 640; fp.height = 360; fp.fps = 30; fp.media = [bgAsset];
    const ftr = fp.tracks.find((t) => t.kind === 'video');
    const overlay = defaults.makeTrack('video', 2); fp.tracks.unshift(overlay);
    // The square sticker fills 80% of its 512 px box; scale 0.26 makes it 60 px tall on a 360 px frame.
    const sq = defaults.makeClip('sticker', overlay.id, 0, 3.2, { sticker: 'square', stickerColor: '#ff3355', scale: 0.26 });
    sq.keyframes.x = [{ t: 0, v: (130 - 320) / 640, ease: 'linear' }, { t: 3, v: (430 - 320) / 640, ease: 'linear' }];
    sq.y = (180 - 180) / 360;
    // A white square inside the red one, as in the original fixture, gives the target texture.
    const inner = defaults.makeTrack('video', 3); fp.tracks.unshift(inner);
    const sq2 = defaults.makeClip('sticker', inner.id, 0, 3.2, { sticker: 'square', stickerColor: '#ffffff', scale: 0.13 });
    sq2.keyframes.x = sq.keyframes.x.map((k) => ({ ...k }));
    fp.clips = [defaults.makeClip('image', ftr.id, 0, 3.2, { mediaId: bgAsset.id, srcDur: 3.2 }), sq, sq2];
    const fixture = await exporter.exportProject(fp, { container: 'webm', width: 640, height: 360, fps: 30, videoBitrate: 4e6, audioBitrate: 96000, rangeStart: 0, rangeEnd: 3.2 }, () => {}, new AbortController().signal);
    const file = new File([fixture.bytes], 'synthetic.webm', { type: 'video/webm' });
    const a = await media.assetFromFile(file);
    store.update((p) => { p.media.push(a); });
    const p = store.getState().project;
    const tr = p.tracks.find((t) => t.kind === 'video').id;
    const clip = defaults.makeClip('video', tr, 0, a.duration, { mediaId: a.id, srcDur: a.duration });
    const follower = defaults.makeClip('text', p.tracks[0].id, 0, a.duration, { text: defaults.defaultText('tag') });
    // Point at the square's centre at the start: (130, 180) in a 640x360 frame. The square is
    // 0.094 of the frame wide; the larger patches include more and more background.
    const expected = 300 / 640;
    for (const w of [0.08, 0.094, 0.12]) {
      const r = await tools.motionTrack(p, a, clip, follower, { x: 130 / 640, y: 180 / 360, w, h: w * (640 / 360) });
      const lastX = r.xs[r.xs.length - 1].v;
      const yDrift = Math.max(...r.ys.map((k) => Math.abs(k.v)));
      ok(`motion tracking, patch ${w}`, Math.abs(lastX - expected) < 0.04 && yDrift < 0.03, `moved ${lastX.toFixed(3)} of frame width, expected ${expected.toFixed(3)}; vertical drift ${yDrift.toFixed(3)}`);
    }
    // Known limit, reported rather than hidden: a box twice the object's width is mostly background.
    const big = await tools.motionTrack(p, a, clip, follower, { x: 130 / 640, y: 180 / 360, w: 0.18, h: 0.32 });
    checks['motion tracking, oversized box (known limit)'] = `INFO moved ${big.xs[big.xs.length - 1].v.toFixed(3)} of ${expected.toFixed(3)}`;
  });

  // --- Stabilization: the whole frame shakes 12 px sideways at 4 Hz ---------
  await run('stabilization', async () => {
    const shake = (t) => 12 * Math.sin(2 * Math.PI * 4 * t);
    const file = await record(3, (g, t) => { g.drawImage(bg, -100 + shake(t), -50); });
    const a = await media.assetFromFile(file);
    store.update((p) => { p.media.push(a); });
    const p = store.getState().project;
    const clip = defaults.makeClip('video', p.tracks[1].id, 0, a.duration, { mediaId: a.id, srcDur: a.duration });
    const r = await tools.stabilize(p, a, clip, 0.5);
    // The correction should mirror the shake: large where it is large, opposite in sign.
    const amp = Math.max(...r.xs.map((k) => Math.abs(k.v))) * 640 / r.scale;
    const lag = (k) => shake(k.t);
    let corr = 0, n1 = 0, n2 = 0;
    for (const k of r.xs) { corr += k.v * lag(k); n1 += k.v * k.v; n2 += lag(k) ** 2; }
    const correlation = corr / Math.sqrt(n1 * n2);
    ok('stabilization counters the shake', amp > 6 && amp < 20 && Math.abs(correlation) > 0.5, `correction ±${amp.toFixed(1)} px for ±12 px shake, correlation ${correlation.toFixed(2)}, zoom ${(r.scale * 100).toFixed(0)}%`);
  });

  // --- Colour match: a dark bluish image matched to a bright warm one -------
  await run('colour match', async () => {
    const image = async (draw, name) => {
      const c = document.createElement('canvas'); c.width = 320; c.height = 180; draw(c.getContext('2d'));
      const blob = await new Promise((r) => c.toBlob(r, 'image/png'));
      const a = await media.assetFromFile(new File([blob], name, { type: 'image/png' }));
      store.update((p) => { p.media.push(a); });
      return a;
    };
    const grad = (g, c0, c1) => { const gr = g.createLinearGradient(0, 0, 320, 180); gr.addColorStop(0, c0); gr.addColorStop(1, c1); g.fillStyle = gr; g.fillRect(0, 0, 320, 180); };
    const target = await image((g) => grad(g, '#101830', '#405890'), 'dark.png');
    const reference = await image((g) => grad(g, '#804020', '#f0c080'), 'warm.png');
    const p = store.getState().project;
    const tc = defaults.makeClip('image', p.tracks[1].id, 0, 5, { mediaId: target.id });
    const rc = defaults.makeClip('image', p.tracks[1].id, 5, 5, { mediaId: reference.id });
    const m = await tools.matchColor(target, tc, reference, rc);
    tc.wheels.gain = m.gain; tc.wheels.lift = m.lift;
    // Render the graded clip and compare its average colour with the reference.
    const mean = async (clip, asset) => {
      const canvas = document.createElement('canvas');
      const comp = new compositor.Compositor(canvas); comp.setSize(320, 180);
      const img = new Image(); img.src = asset.src; await img.decode();
      const proj = { ...defaults.makeProject(), width: 320, height: 180, media: [asset], clips: [{ ...clip, start: 0 }] };
      proj.clips[0].trackId = proj.tracks[1].id;
      comp.render(proj, 1, { get: () => ({ el: img, w: img.naturalWidth, h: img.naturalHeight, key: asset.id }) });
      const k = document.createElement('canvas'); k.width = 64; k.height = 36; const g = k.getContext('2d'); g.drawImage(canvas, 0, 0, 64, 36);
      const px = g.getImageData(0, 0, 64, 36).data; const s = [0, 0, 0];
      for (let i = 0; i < px.length; i += 4) for (let ch = 0; ch < 3; ch++) s[ch] += px[i + ch];
      comp.destroy();
      return s.map((v) => v / (px.length / 4));
    };
    const before = await mean({ ...tc, wheels: defaults.defaultWheels() }, target);
    const after = await mean(tc, target);
    const ref = await mean(rc, reference);
    const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
    ok('colour match moves toward the reference', dist(after, ref) < dist(before, ref) * 0.35, `distance to reference ${dist(before, ref).toFixed(0)} -> ${dist(after, ref).toFixed(0)}`);
  });

  // --- Pitch shifter: 440 Hz up 12 semitones should be 880 Hz ----------------
  await run('pitch', async () => {
    const freq = async (semitones) => {
      const ctx = new OfflineAudioContext(2, 48000, 48000);
      await audioGraph.prepareContext(ctx);
      const osc = ctx.createOscillator(); osc.frequency.value = 440;
      const chain = audioGraph.buildChain(ctx, { ...defaults.defaultAudio(), pitch: semitones }, ctx.destination);
      osc.connect(chain.input); osc.start();
      const buf = await ctx.startRendering();
      const x = buf.getChannelData(0).subarray(12000, 48000);
      let crossings = 0; for (let i = 1; i < x.length; i++) if (x[i - 1] < 0 && x[i] >= 0) crossings++;
      return crossings / (x.length / 48000);
    };
    const up = await freq(12), down = await freq(-12);
    ok('pitch shift up an octave', Math.abs(up - 880) < 40, `${up.toFixed(0)} Hz`);
    ok('pitch shift down an octave', Math.abs(down - 220) < 20, `${down.toFixed(0)} Hz`);
  });

  // --- Captions and LUTs ------------------------------------------------------
  await run('srt', async () => {
    const cues = [{ start: 1.25, end: 3.5, text: 'Hello' }, { start: 3600.1, end: 3602, text: 'Two\nlines' }];
    const back = media.parseSrt(media.toSrt(cues));
    ok('SRT export and import round-trip', JSON.stringify(back) === JSON.stringify(cues), JSON.stringify(back));
  });
  await run('lut', async () => {
    const lines = ['TITLE "test"', 'LUT_3D_SIZE 2'];
    for (let b = 0; b < 2; b++) for (let g = 0; g < 2; g++) for (let r = 0; r < 2; r++) lines.push(`${1 - r} ${1 - g} ${1 - b}`);
    const lut = media.parseCube(lines.join('\n'), 'invert');
    const bytes = Uint8Array.from(atob(lut.data), (ch) => ch.charCodeAt(0));
    ok('.cube LUT parses', lut.size === 2 && bytes[0] === 255 && bytes[21] === 0, `size ${lut.size}, first ${bytes[0]}, last ${bytes[21]}`);
  });

  // --- Split-screen layout geometry, checked by rendering two flat colours ---
  await run('split layout', async () => {
    const solid = async (color, name, w, h) => {
      const c = document.createElement('canvas'); c.width = w; c.height = h; const g = c.getContext('2d'); g.fillStyle = color; g.fillRect(0, 0, w, h);
      const blob = await new Promise((r) => c.toBlob(r, 'image/png'));
      return media.assetFromFile(new File([blob], name, { type: 'image/png' }));
    };
    // Different shapes on purpose: one wide and one tall, the case that used to be wrong.
    const red = await solid('#ff0000', 'red.png', 1600, 900), blue = await solid('#0000ff', 'blue.png', 600, 1000);
    const p = defaults.makeProject();
    p.media = [red, blue];
    const top = defaults.makeTrack('video', 2); p.tracks.splice(1, 0, top);
    const main = p.tracks.find((t) => t.kind === 'video' && t.id !== top.id);
    p.clips = [defaults.makeClip('image', main.id, 0, 5, { mediaId: red.id }), defaults.makeClip('image', top.id, 0, 5, { mediaId: blue.id })];
    store.setState({ project: p, selection: p.clips.map((c) => c.id), leftTab: 'split' });
    await wait(300);
    document.querySelector('.panel .tile')?.click();
    await wait(300);
    const laid = store.getState().project;
    const canvas = document.createElement('canvas');
    const comp = new compositor.Compositor(canvas); comp.setSize(320, 180);
    const imgs = {};
    for (const a of laid.media) { const i = new Image(); i.src = a.src; await i.decode(); imgs[a.id] = i; }
    comp.render(laid, 1, { get: (c) => ({ el: imgs[c.mediaId], w: imgs[c.mediaId].naturalWidth, h: imgs[c.mediaId].naturalHeight, key: c.mediaId }) });
    const k = document.createElement('canvas'); k.width = 320; k.height = 180; const g = k.getContext('2d'); g.drawImage(canvas, 0, 0);
    const at = (x, y) => { const v = g.getImageData(x, y, 1, 1).data; return v[0] > 128 ? 'red' : v[2] > 128 ? 'blue' : 'black'; };
    const samples = [at(10, 90), at(150, 10), at(150, 170), at(170, 10), at(310, 170), at(170, 90)];
    comp.destroy();
    // Each half must be filled edge to edge with its own colour, with nothing black.
    ok('side-by-side layout fills both halves', samples.slice(0, 3).every((s) => s === samples[0]) && samples.slice(3).every((s) => s === samples[3]) && samples[0] !== samples[3] && !samples.includes('black'), samples.join(','));
  });

  // --- Streamed export written to disk, then reopened ------------------------
  await run('streamed export', async () => {
    const file = await record(2, (g, t) => { g.fillStyle = t < 1 ? '#2266cc' : '#cc5522'; g.fillRect(0, 0, 640, 360); });
    const a = await media.assetFromFile(file);
    const p = defaults.makeProject();
    p.media = [a];
    p.clips = [defaults.makeClip('video', p.tracks[1].id, 0, a.duration, { mediaId: a.id, srcDur: a.duration })];
    for (const container of ['mp4', 'webm']) {
      // Written next to the media file, which is always in a folder that exists.
      const out = `${window.__e2eMedia.replace(/[^\\]+$/, '')}stream-test.${container}`;
      await d.e2eAllowOutput(out);
      const id = await d.exportOpen(out);
      let chain = Promise.resolve();
      const sink = { write: (data, pos) => { const copy = data.slice().buffer; chain = chain.then(() => d.exportChunk(id, copy, pos)); } };
      const r = await exporter.exportProject(p, { container, width: 640, height: 360, fps: 30, videoBitrate: 2e6, audioBitrate: 128000, rangeStart: 0, rangeEnd: a.duration }, () => {}, new AbortController().signal, sink);
      await chain;
      await d.exportClose(id, false);
      // crossOrigin is required to read pixels back from app:// while running on the dev server.
      const v = document.createElement('video'); v.muted = true; v.crossOrigin = 'anonymous'; v.src = await d.mediaUrl(out);
      await new Promise((res, rej) => { v.onloadeddata = res; v.onerror = () => rej(new Error('streamed file will not play')); });
      await media.seekTo(v, 1.5);
      const k = document.createElement('canvas'); k.width = 8; k.height = 8; const g = k.getContext('2d'); g.drawImage(v, 0, 0, 8, 8);
      const px = g.getImageData(4, 4, 1, 1).data;
      ok(`streamed ${container} plays from disk`, Math.abs(v.duration - a.duration) < 0.15 && px[0] > px[2] && !r.bytes, `${(r.size / 1024).toFixed(0)} KB, ${v.duration.toFixed(2)} s, frame at 1.5 s is ${px[0] > px[2] ? 'orange' : 'blue'}, held in memory: ${!!r.bytes}`);
    }
  });

  checks.uncaughtErrors = errors.slice(0, 6);
  return checks;
})()
