// Checks for the new content and on-device AI features, each against a known answer.
// FLORALEAF_E2E_MEDIA points at a folder holding portrait.jpg (MediaPipe's public test image).
(async () => {
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const checks = {};
  const ok = (name, pass, detail) => { checks[name] = `${pass ? 'PASS' : 'FAIL'} ${detail ?? ''}`.trim(); };
  const run = async (name, fn) => { try { await fn(); } catch (e) { ok(name, false, `threw: ${e.message}`); } };
  const errors = [];
  window.addEventListener('error', (e) => errors.push(e.message));
  window.addEventListener('unhandledrejection', (e) => errors.push(String(e.reason?.message ?? e.reason)));
  const d = window.floraleaf;
  const { store, defaults, compositor, effects, text, smart, vision, templates, media, exporter } = window.__fl;

  document.querySelector('.btn.primary').click();
  await wait(600);

  const portraitUrl = await d.mediaUrl(`${window.__e2eMedia}\\portrait.jpg`);
  const portrait = new Image(); portrait.crossOrigin = 'anonymous'; portrait.src = portraitUrl; await portrait.decode();

  // Render helper: one image clip in a 320x180 (or chosen) project, returns pixel reader.
  const render = async (clipOver, { w = 320, h = 180, img = portrait, bg = '#000000', t = 1, extra = [] } = {}) => {
    const canvas = document.createElement('canvas');
    const comp = new compositor.Compositor(canvas); comp.setSize(w, h);
    const p = defaults.makeProject(); p.width = w; p.height = h; p.background.color = bg;
    const tr = p.tracks.find((x) => x.kind === 'video').id;
    p.clips = [defaults.makeClip('image', tr, 0, 5, { mediaId: 'img', ...clipOver }), ...extra.map((c) => ({ ...c, trackId: c.type === 'text' ? p.tracks[0].id : tr }))];
    comp.render(p, t, { get: () => ({ el: img, w: img.naturalWidth || img.width, h: img.naturalHeight || img.height, key: 'img' }) });
    const k = document.createElement('canvas'); k.width = w; k.height = h; const g = k.getContext('2d', { willReadFrequently: true }); g.drawImage(canvas, 0, 0);
    comp.destroy();
    return { at: (x, y) => [...g.getImageData(Math.floor(x * w), Math.floor(y * h), 1, 1).data], all: g.getImageData(0, 0, w, h).data };
  };
  const stats = (data) => { let s = 0, s2 = 0, sat = 0, n = data.length / 4; for (let i = 0; i < data.length; i += 4) { const l = (data[i] + data[i + 1] + data[i + 2]) / 3; s += l; s2 += l * l; sat += Math.max(data[i], data[i + 1], data[i + 2]) - Math.min(data[i], data[i + 1], data[i + 2]); } return { mean: s / n, std: Math.sqrt(s2 / n - (s / n) ** 2), sat: sat / n }; };

  // --- Every shader compiles and draws -------------------------------------------------
  await run('shaders', async () => {
    const bad = [];
    for (const e of effects.EFFECTS) { try { const r = await render({ effects: [{ id: 'x', effectId: e.id, params: {}, enabled: true }] }, { bg: '#808080' }); if (stats(r.all).mean < 1) bad.push(`${e.id}:blank`); } catch (err) { bad.push(`${e.id}:${err.message.slice(0, 80)}`); } }
    for (const tr of effects.TRANSITIONS) {
      try {
        const a = defaults.makeClip('image', '', 0, 2, { mediaId: 'img', transition: { type: tr.id, duration: 1 } });
        const b = defaults.makeClip('image', '', 2, 2, { mediaId: 'img', flipH: true });
        const canvas = document.createElement('canvas'); const comp = new compositor.Compositor(canvas); comp.setSize(160, 90);
        const p = defaults.makeProject(); const v = p.tracks.find((x) => x.kind === 'video').id; a.trackId = v; b.trackId = v; p.clips = [a, b];
        for (const t of [1.7, 1.95, 2.3]) comp.render(p, t, { get: () => ({ el: portrait, w: portrait.naturalWidth, h: portrait.naturalHeight, key: 'img' }) });
        comp.destroy();
      } catch (err) { bad.push(`${tr.id}:${err.message.slice(0, 80)}`); }
    }
    ok('all effects and transitions compile and draw', bad.length === 0, `${effects.EFFECTS.length} effects, ${effects.TRANSITIONS.length} transitions, ${effects.FILTERS.length} filters${bad.length ? `; problems: ${bad.join(', ')}` : ''}`);
  });

  // --- New colour controls do what they say ----------------------------------------------
  await run('colour', async () => {
    const base = stats((await render({})).all);
    const bw = stats((await render({ color: { ...defaults.defaultColor(), bw: 1 } })).all);
    ok('black & white removes colour', bw.sat < 3 && base.sat > 15, `saturation ${base.sat.toFixed(1)} -> ${bw.sat.toFixed(1)}`);
    const fill = stats((await render({ color: { ...defaults.defaultColor(), fillLight: 1 } })).all);
    ok('fill light brightens', fill.mean > base.mean + 4, `mean ${base.mean.toFixed(1)} -> ${fill.mean.toFixed(1)}`);
    const dh = stats((await render({ color: { ...defaults.defaultColor(), dehaze: 1 } })).all);
    ok('dehaze adds contrast', dh.std > base.std + 2, `contrast ${base.std.toFixed(1)} -> ${dh.std.toFixed(1)}`);
    const edge = (data, w = 320, h = 180) => { let e = 0; for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) { const i = (y * w + x) * 4; e += Math.abs(4 * data[i + 1] - data[i - 3] - data[i + 5] - data[i - w * 4 + 1] - data[i + w * 4 + 1]); } return e / (w * h); };
    const cl = await render({ color: { ...defaults.defaultColor(), clarity: 1 } });
    const b0 = await render({});
    ok('clarity adds local contrast', edge(cl.all) > edge(b0.all) * 1.15, `detail ${edge(b0.all).toFixed(2)} -> ${edge(cl.all).toFixed(2)}`);
    const st = await render({ color: { ...defaults.defaultColor(), shadowHue: 0.62, shadowSat: 1 } });
    const suit0 = b0.at(0.45, 0.85), suit1 = st.at(0.45, 0.85);
    ok('split toning tints the shadows', suit1[2] - suit1[0] > suit0[2] - suit0[0] + 6, `dark suit blue-red ${suit0[2] - suit0[0]} -> ${suit1[2] - suit1[0]}`);
  });

  // --- On-device face detection, face blur and cutout -------------------------------------
  await run('faces', async () => {
    const faces = await vision.facesInFrame(portrait, portrait.naturalWidth, portrait.naturalHeight);
    const f = faces[0];
    ok('face detector finds the face', faces.length === 1 && Math.abs(f.x - 0.49) < 0.08 && Math.abs(f.y - 0.2) < 0.1, faces.map((q) => `(${q.x.toFixed(2)},${q.y.toFixed(2)} ${q.w.toFixed(2)}x${q.h.toFixed(2)})`).join(' '));
    // A frame rendered with face blur must lose detail inside the face and keep it elsewhere.
    const area = (r, x0, y0, x1, y1) => { const px = []; for (let y = y0; y < y1; y += 0.01) for (let x = x0; x < x1; x += 0.01) px.push(...r.at(x, y)); return stats(new Uint8ClampedArray(px)).std; };
    const sq = { w: 400, h: 500 };
    const plain = await render({}, sq);
    const blurred = await render({ faceBlur: { enabled: true, style: 'mosaic', amount: 1, expand: 0.2 } }, sq);
    const faceBefore = area(plain, 0.42, 0.14, 0.56, 0.3), faceAfter = area(blurred, 0.42, 0.14, 0.56, 0.3);
    const tieBefore = area(plain, 0.4, 0.5, 0.5, 0.62), tieAfter = area(blurred, 0.4, 0.5, 0.5, 0.62);
    ok('face mosaic hides the face only', faceAfter < faceBefore * 0.75 && Math.abs(tieAfter - tieBefore) < 2, `face detail ${faceBefore.toFixed(1)} -> ${faceAfter.toFixed(1)}, elsewhere ${tieBefore.toFixed(1)} -> ${tieAfter.toFixed(1)}`);
  });
  await run('cutout', async () => {
    await vision.loadSegmenter();
    const r = await render({ cutout: { enabled: true, threshold: 0.5, feather: 0.1 } }, { w: 400, h: 500, bg: '#00ff00' });
    const isGreen = (p) => p[1] > 200 && p[0] < 60 && p[2] < 60;
    const bgPoints = [[0.03, 0.05], [0.95, 0.05], [0.08, 0.5], [0.95, 0.45]].map(([x, y]) => isGreen(r.at(x, y)));
    const personPoints = [[0.49, 0.2], [0.45, 0.55], [0.55, 0.75], [0.3, 0.65]].map(([x, y]) => !isGreen(r.at(x, y)));
    ok('cutout removes background and keeps the person', bgPoints.filter(Boolean).length >= 3 && personPoints.every(Boolean), `background removed at ${bgPoints.filter(Boolean).length}/4 points, person kept at ${personPoints.filter(Boolean).length}/4`);
  });

  // --- Text: letter animations, loops, curve, fonts ----------------------------------------
  await run('text', async () => {
    await text.loadFonts();
    const bundled = text.getFonts().filter((f) => f.source === 'bundled');
    const g = document.createElement('canvas').getContext('2d');
    g.font = '48px "Bebas Neue", monospace'; const wBebas = g.measureText('FLORALEAF').width;
    g.font = '48px monospace'; const wMono = g.measureText('FLORALEAF').width;
    ok('bundled fonts load and are used', bundled.length === 24 && Math.abs(wBebas - wMono) > 10, `${bundled.length} bundled fonts; Bebas width ${wBebas.toFixed(0)} vs fallback ${wMono.toFixed(0)}; ${text.getFonts().length} fonts listed in total`);
    const lit = (c) => { const px = c.getContext('2d').getImageData(0, 0, c.width, c.height).data; let n = 0; for (let i = 3; i < px.length; i += 4) if (px[i] > 20) n++; return n; };
    const clip = defaults.makeClip('text', '', 0, 3, { text: defaults.defaultText('Hello there') });
    const full = lit(text.renderText(clip, 640, 360, 1080));
    const kinds = ['lettersPop', 'lettersDrop', 'lettersRise', 'lettersFade', 'lettersZoom', 'lettersSpin', 'lettersFlip', 'lettersWave', 'wordByWord', 'scramble'];
    const odd = [];
    for (const kind of kinds) {
      const start = lit(text.renderText(clip, 640, 360, 1080, { ...text.NO_TEXT_ANIM, kind, p: 0.02 }));
      const mid = lit(text.renderText(clip, 640, 360, 1080, { ...text.NO_TEXT_ANIM, kind, p: 0.5 }));
      const end = lit(text.renderText(clip, 640, 360, 1080, { ...text.NO_TEXT_ANIM, kind, p: 1 }));
      if (!(mid > 0 && Math.abs(end - full) < full * 0.08 && start < full * 0.9)) odd.push(`${kind}(start ${start}, mid ${mid}, end ${end})`);
    }
    ok('letter animations build up to the full text', odd.length === 0, odd.length ? odd.join('; ') : `${kinds.length} animations, each ends at the full text (${full} px)`);
    const loops = ['wave', 'rainbow', 'jitter', 'bounceLetters'].map((loop) => lit(text.renderText(clip, 640, 360, 1080, { ...text.NO_TEXT_ANIM, loop, loopT: 0.7, loopAmount: 1 })));
    ok('letter loops draw', loops.every((n) => n > full * 0.7), loops.join(','));
    const curved = defaults.makeClip('text', '', 0, 3, { text: { ...defaults.defaultText('Curved headline text'), curve: 0.6 } });
    const c = text.renderText(curved, 640, 360, 1080);
    const rows = (canvas) => { const px = canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height).data; let top = canvas.height, bot = 0; for (let y = 0; y < canvas.height; y++) for (let x = 0; x < canvas.width; x += 2) if (px[(y * canvas.width + x) * 4 + 3] > 20) { top = Math.min(top, y); bot = Math.max(bot, y); } return bot - top; };
    const flat = defaults.makeClip('text', '', 0, 3, { text: defaults.defaultText('Curved headline text') });
    ok('curved text bends', rows(c) > rows(text.renderText(flat, 640, 360, 1080)) * 1.5, `height ${rows(text.renderText(flat, 640, 360, 1080))} -> ${rows(c)} px`);
    const stickers = text.STICKERS.filter((s) => lit(text.renderSticker(s.id)) < 500);
    ok('every sticker draws', stickers.length === 0, `${text.STICKERS.length} stickers${stickers.length ? `; blank: ${stickers.map((s) => s.id).join(',')}` : ''}`);
  });

  // --- Templates build and render ------------------------------------------------------------
  await run('templates', async () => {
    const asset = await media.probe({ name: 'portrait.jpg', type: 'image/jpeg' }, portraitUrl, `${window.__e2eMedia}\\portrait.jpg`);
    const bad = [];
    for (const tpl of templates.TEMPLATES) {
      const p = defaults.makeProject(); p.media = [asset, { ...asset, id: 'second' }];
      const ids = tpl.build(p, 1, ['second', asset.id].slice(0, Math.max(2, tpl.needsMedia)).map((id) => (id === 'second' ? asset.id : id)));
      const overlaps = p.tracks.some((tr) => { const cs = p.clips.filter((c) => c.trackId === tr.id).sort((a, b) => a.start - b.start); return cs.some((c, i) => cs[i + 1] && c.start + c.duration > cs[i + 1].start + 1e-3); });
      try {
        const canvas = document.createElement('canvas'); const comp = new compositor.Compositor(canvas); comp.setSize(320, 180);
        for (const t of [1.2, 2, 3]) comp.render(p, t, { get: () => ({ el: portrait, w: portrait.naturalWidth, h: portrait.naturalHeight, key: 'img' }) });
        comp.destroy();
      } catch (e) { bad.push(`${tpl.id}: ${e.message}`); }
      if (!ids.length || overlaps) bad.push(`${tpl.id}: ${ids.length} clips, overlaps ${overlaps}`);
    }
    ok('templates build without overlaps and render', bad.length === 0, bad.length ? bad.join('; ') : `${templates.TEMPLATES.length} templates`);
  });

  // --- Auto adjust ------------------------------------------------------------------------------
  await run('auto adjust', async () => {
    const c = document.createElement('canvas'); c.width = 400; c.height = 500; const g = c.getContext('2d');
    g.drawImage(portrait, 0, 0, 400, 500); g.globalCompositeOperation = 'multiply'; g.fillStyle = 'rgb(90,110,190)'; g.fillRect(0, 0, 400, 500);
    const dull = g.getImageData(0, 0, 400, 500).data;
    const adj = smart.autoAdjustFrom(dull);
    const before = await render({}, { img: c, w: 400, h: 500 });
    const after = await render({ color: { ...defaults.defaultColor(), ...adj } }, { img: c, w: 400, h: 500 });
    const cast = (data) => { let r = 0, b = 0; for (let i = 0; i < data.length; i += 4) { r += data[i]; b += data[i + 2]; } return (b - r) / (data.length / 4); };
    ok('auto adjust brightens and removes the blue cast', stats(after.all).mean > stats(before.all).mean + 10 && Math.abs(cast(after.all)) < Math.abs(cast(before.all)) * 0.6,
      `brightness ${stats(before.all).mean.toFixed(0)} -> ${stats(after.all).mean.toFixed(0)}, blue cast ${cast(before.all).toFixed(0)} -> ${cast(after.all).toFixed(0)}; exposure ${adj.exposure.toFixed(2)}, temperature ${adj.temperature.toFixed(2)}`);
  });

  // --- Speech: text to speech, then recognise it back --------------------------------------------
  await run('speech', async () => {
    const voices = await smart.listVoices();
    const phrase = 'hello world this is a test of automatic captions in the editor';
    const id = await smart.textToSpeech(phrase, voices[0].name, 0, 0);
    const p = store.getState().project;
    const clip = p.clips.find((c) => c.id === id);
    const asset = p.media.find((m) => m.id === clip.mediaId);
    const buf = await media.decodeAsset(asset);
    let peak = 0; for (const v of buf.getChannelData(0)) peak = Math.max(peak, Math.abs(v));
    ok('text to speech makes audio', asset.duration > 2 && peak > 0.1, `${voices.length} voices; ${asset.duration.toFixed(2)} s, peak ${peak.toFixed(2)}`);
    const recs = await smart.listRecognizers();
    const t0 = performance.now();
    const cues = await smart.autoCaptions(clip, recs[0].culture, () => {});
    const heard = cues.map((c) => c.text.toLowerCase()).join(' ');
    const want = phrase.split(' ');
    const got = want.filter((w) => heard.split(/\W+/).includes(w)).length;
    const timesOk = cues.every((c, i) => c.start >= 0 && c.end <= asset.duration + 0.5 && (!i || c.start >= cues[i - 1].start));
    ok('auto captions recognise the speech', got / want.length >= 0.6 && timesOk, `${got}/${want.length} words in ${cues.length} captions, ${Math.round(performance.now() - t0)} ms: "${heard}"`);
    // Noise reduction: add hiss, clean it, and compare the quiet tail and the speech.
    const noisy = new AudioBuffer({ length: buf.length + 48000, numberOfChannels: 1, sampleRate: 48000 });
    const nd = noisy.getChannelData(0); const sd = buf.getChannelData(0);
    let seed = 1; const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 1073741823.5 - 1; };
    for (let i = 0; i < nd.length; i++) nd[i] = (sd[i] ?? 0) + rnd() * 0.03;
    const clean = await smart.cleanVoice(noisy);
    const rms = (a, from, to) => { let s = 0; for (let i = from; i < to; i++) s += a[i] * a[i]; return Math.sqrt(s / (to - from)); };
    const tailBefore = rms(nd, buf.length + 9600, nd.length), tailAfter = rms(clean.getChannelData(0), buf.length + 9600, nd.length);
    const speechBefore = rms(sd, 0, buf.length), speechAfter = rms(clean.getChannelData(0), 0, buf.length);
    ok('clean voice removes hiss and keeps speech', tailAfter < tailBefore * 0.25 && speechAfter > speechBefore * 0.5, `hiss ${tailBefore.toFixed(4)} -> ${tailAfter.toFixed(4)}, speech level ${speechBefore.toFixed(3)} -> ${speechAfter.toFixed(3)}`);
  });

  // --- Vocal remover and voice isolation ------------------------------------------------------------
  await run('vocals', async () => {
    const sr = 48000, n = sr * 2;
    const st = new AudioBuffer({ length: n, numberOfChannels: 2, sampleRate: sr });
    const L = st.getChannelData(0), R = st.getChannelData(1);
    for (let i = 0; i < n; i++) { const centre = Math.sin(2 * Math.PI * 440 * i / sr) * 0.4; const side = Math.sin(2 * Math.PI * 660 * i / sr) * 0.3; L[i] = centre + side; R[i] = centre; }
    const out = smart.removeVocals(st).getChannelData(0);
    const tone = (a, f) => { let re = 0, im = 0; for (let i = 0; i < a.length; i++) { re += a[i] * Math.cos(2 * Math.PI * f * i / sr); im += a[i] * Math.sin(2 * Math.PI * f * i / sr); } return Math.hypot(re, im) / a.length; };
    ok('vocal remover cancels the centre', tone(out, 440) < tone(L, 440) * 0.02 && tone(out, 660) > tone(L, 660) * 0.5, `centre 440 Hz ${tone(L, 440).toFixed(3)} -> ${tone(out, 440).toFixed(4)}, side 660 Hz ${tone(L, 660).toFixed(3)} -> ${tone(out, 660).toFixed(3)}`);
    const mono = new AudioBuffer({ length: n, numberOfChannels: 2, sampleRate: sr }); mono.copyToChannel(L, 0); mono.copyToChannel(L, 1);
    let refused = ''; try { smart.removeVocals(mono); } catch (e) { refused = e.message; }
    ok('vocal remover refuses mono', !!refused, refused);
    const iso = await smart.isolateVoice(st);
    let finite = true; for (const v of iso.getChannelData(0)) if (!Number.isFinite(v)) { finite = false; break; }
    ok('voice isolation renders', finite && iso.length === st.length, `${iso.length} samples`);
  });

  // --- Auto reframe follows a face that moves left to right --------------------------------------------
  await run('reframe', async () => {
    const c = document.createElement('canvas'); c.width = 640; c.height = 360; const g = c.getContext('2d');
    const r = new MediaRecorder(c.captureStream(30), { mimeType: 'video/webm;codecs=vp8', videoBitsPerSecond: 4e6 });
    const parts = []; r.ondataavailable = (e) => parts.push(e.data);
    const t0 = performance.now(); r.start(200);
    await new Promise((res) => { const iv = setInterval(() => { const t = (performance.now() - t0) / 1000; g.fillStyle = '#334'; g.fillRect(0, 0, 640, 360); g.drawImage(portrait, 40 + Math.min(1, t / 3) * 300, 0, 288, 360); if (t > 3.3) { clearInterval(iv); res(); } }, 16); });
    await new Promise((res) => { r.onstop = res; r.stop(); });
    const asset = await media.assetFromFile(new File(parts, 'moving.webm', { type: 'video/webm' }));
    const p = store.getState().project;
    const clip = defaults.makeClip('video', p.tracks[1].id, 0, asset.duration, { mediaId: asset.id, srcDur: asset.duration });
    const res = await smart.autoReframe({ ...p, media: [asset] }, clip, 1080, 1920);
    const first = res.xs[0].v, last = res.xs[res.xs.length - 1].v;
    ok('auto reframe pans to follow the face', res.facesFound >= res.samples * 0.8 && first > 0.1 && last < -0.1 && res.scale > 3, `faces in ${res.facesFound}/${res.samples} samples, x ${first.toFixed(2)} -> ${last.toFixed(2)}, cover scale ${res.scale.toFixed(2)}`);
  });

  // --- Export with the new features on ---------------------------------------------------------
  await run('export', async () => {
    const asset = await media.probe({ name: 'portrait.jpg', type: 'image/jpeg' }, portraitUrl, `${window.__e2eMedia}\\portrait.jpg`);
    const p = defaults.makeProject(); p.width = 640; p.height = 360; p.media = [asset];
    const v = p.tracks.find((x) => x.kind === 'video').id;
    p.clips = [
      defaults.makeClip('image', v, 0, 2, { mediaId: asset.id, faceBlur: { enabled: true, style: 'blur', amount: 0.8, expand: 0.2 }, transition: { type: 'cube', duration: 0.8 }, animLoop: { kind: 'pulse', speed: 1, amount: 0.5 } }),
      defaults.makeClip('image', v, 2, 2, { mediaId: asset.id, cutout: { enabled: true, threshold: 0.5, feather: 0.1 }, effects: [{ id: 'e', effectId: 'confetti', params: {}, enabled: true }] }),
      defaults.makeClip('text', p.tracks[0].id, 0, 4, { text: { ...defaults.defaultText('Exported'), font: 'Bebas Neue', curve: 0.3 }, animIn: { kind: 'lettersPop', duration: 1 }, animLoop: { kind: 'wave', speed: 1, amount: 0.5 } }),
    ];
    const t0 = performance.now();
    const res = await exporter.exportProject(p, { container: 'mp4', width: 640, height: 360, fps: 30, videoBitrate: 2e6, audioBitrate: 128000, rangeStart: 0, rangeEnd: 4 }, () => {}, new AbortController().signal);
    const vid = document.createElement('video'); vid.muted = true; vid.src = URL.createObjectURL(new Blob([res.bytes], { type: 'video/mp4' }));
    await new Promise((r2, j) => { vid.onloadeddata = r2; vid.onerror = () => j(new Error('export will not play')); });
    ok('export with cutout, face blur and letter animation', Math.abs(vid.duration - 4) < 0.15, `${(res.size / 1024).toFixed(0)} KB, ${vid.duration.toFixed(2)} s, ${((performance.now() - t0) / 1000).toFixed(1)} s to export`);
  });

  // --- Interface: tabs, panels, playhead scissors --------------------------------------------------------
  await run('ui', async () => {
    const tabs = [...document.querySelectorAll('.toptabs button')];
    for (const b of tabs) { b.click(); await wait(120); }
    ok('all tabs open', tabs.length === 14 && errors.length === 0, `${tabs.length} tabs, errors: ${errors.length}`);
    tabs.find((b) => b.textContent === 'Smart').click(); await wait(200);
    await d.e2eShot('new-1-smart');
    tabs.find((b) => b.textContent === 'Text').click(); await wait(300);
    await d.e2eShot('new-2-text');
    tabs.find((b) => b.textContent === 'Adjustment').click(); await wait(200);
    await d.e2eShot('new-3-adjust');
    const before = store.getState().project.clips.length;
    window.__fl.engine.seek(1); await wait(300);
    const knob = document.querySelector('.playhead-knob'); const kr = knob.getBoundingClientRect();
    for (const type of ['pointerdown', 'pointerup']) knob.dispatchEvent(new PointerEvent(type, { bubbles: true, clientX: kr.left + 10, clientY: kr.top + 10, pointerId: 1 }));
    window.dispatchEvent(new PointerEvent('pointerup', { clientX: kr.left + 10, clientY: kr.top + 10 }));
    await wait(200);
    ok('playhead scissors split', store.getState().project.clips.length === before + 1, `clips ${before} -> ${store.getState().project.clips.length}`);
    await d.e2eShot('new-4-timeline');
  });

  checks.uncaughtErrors = [...new Set(errors)].slice(0, 6);
  return checks;
})()
