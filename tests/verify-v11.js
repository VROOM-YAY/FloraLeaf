// Checks the 1.1 additions in the real desktop app (WebView2): text shapes and animations,
// clip motions, stickers, templates, the font and sticker libraries, user templates,
// trim to playhead, pan and zoom, speed presets, GIF and M4A export,
// project files and the home screen. Pass -Media "<repo root>|<scratch output folder>".
(async () => {
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const errors = [];
  window.addEventListener('error', (e) => errors.push(e.message));
  window.addEventListener('unhandledrejection', (e) => errors.push(String(e.reason?.message ?? e.reason)));
  const [root, outDir] = String(window.__e2eMedia || '').split('|');
  const fl = window.__fl;
  const { store, ops, defaults, text, compositor, exporter, userTemplates, templates, app, media, engine } = fl;
  const d = window.floraleaf;
  const out = {};
  const section = async (name, fn) => {
    try { out[name] = await fn(); } catch (e) { out[name] = { error: String(e?.message ?? e).slice(0, 300) }; }
  };
  const coverage = (c) => {
    const g = c.getContext('2d'); const data = g.getImageData(0, 0, c.width, c.height).data; let n = 0;
    for (let i = 3; i < data.length; i += 16) if (data[i] > 10) n++;
    return n;
  };
  const channelSum = (c, ch) => {
    const data = c.getContext('2d').getImageData(0, 0, c.width, c.height).data; let s = 0;
    for (let i = ch; i < data.length; i += 16) s += data[i];
    return s;
  };
  const setInput = (el, value) => {
    const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
    Object.getOwnPropertyDescriptor(proto, 'value').set.call(el, value);
    el.dispatchEvent(new Event('input', { bubbles: true }));
  };
  const clickText = (selector, label) => { const el = [...document.querySelectorAll(selector)].find((x) => x.textContent.trim() === label); el?.click(); return !!el; };

  const makeVideo = async (seconds) => {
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
        g.fillStyle = `hsl(${t * 90},70%,50%)`; g.fillRect(0, 0, 640, 360);
        g.fillStyle = '#fff'; g.fillRect(40 + t * 80, 140, 80, 80);
        if (t > seconds) { clearInterval(iv); res(); }
      }, 33);
    });
    await new Promise((res) => { r.onstop = res; r.stop(); });
    o.stop(); ac.close();
    return new File(parts, 'v11-clip.webm', { type: 'video/webm' });
  };

  // ---- Text engine ----
  await section('text', async () => {
    const clip = defaults.makeClip('text', 't', 0, 4, { id: 'txt', text: defaults.defaultText('Hello FloraLeaf world') });
    const blankLetters = [];
    for (const k of compositor.LETTER_ANIMS) {
      const c = text.renderText(clip, 640, 360, 1080, { ...text.NO_TEXT_ANIM, kind: k, p: 0.75 });
      if (!coverage(c)) blankLetters.push(k);
    }
    const blankLoops = [];
    for (const loop of ['wave', 'rainbow', 'jitter', 'bounceLetters', 'karaoke', 'shine', 'neonFlicker', 'glowPulse', 'typeLoop']) {
      const c = text.renderText(clip, 640, 360, 1080, { ...text.NO_TEXT_ANIM, loop, loopT: 1.3, loopAmount: 0.8, clipP: 0.5 });
      if (!coverage(c)) blankLoops.push(loop);
    }
    const plain = coverage(text.renderText(clip, 640, 360, 1080));
    const shapes = {};
    for (const shape of ['box', 'pill', 'bubble', 'circle', 'underline', 'banner', 'arrow', 'tag', 'slant', 'highlight']) {
      const c2 = { ...clip, text: { ...clip.text, bgShape: shape, bgOpacity: 1, bgColor: '#A56FFF' } };
      const b = text.textBounds(c2.text, 1920);
      shapes[shape] = coverage(text.renderText(c2, 640, 360, 1080)) > plain && Number.isFinite(b.w) && Number.isFinite(b.h);
    }
    // Outline-only text, measured at full size: solid pixels only.
    const solid = (c) => { const data = c.getContext('2d').getImageData(0, 0, c.width, c.height).data; let n = 0; for (let i = 3; i < data.length; i += 8) if (data[i] > 200) n++; return n; };
    const big = defaults.makeClip('text', 't', 0, 4, { id: 'big', text: { ...defaults.defaultText('HOLLOW'), font: 'Anton', size: 200 } });
    const filledPx = solid(text.renderText(big, 1920, 1080, 1080));
    const hollowPx = solid(text.renderText({ ...big, text: { ...big.text, hollow: true } }, 1920, 1080, 1080));
    const k0 = text.renderText(clip, 640, 360, 1080, { ...text.NO_TEXT_ANIM, loop: 'karaoke', loopT: 1, loopAmount: 0.8, clipP: 0 });
    const blue0 = channelSum(k0, 2);
    const k1 = text.renderText(clip, 640, 360, 1080, { ...text.NO_TEXT_ANIM, loop: 'karaoke', loopT: 1, loopAmount: 0.8, clipP: 1 });
    const blue1 = channelSum(k1, 2);
    const gradA = channelSum(text.renderText({ ...clip, text: { ...clip.text, gradient: true, gradientAngle: 0 } }, 640, 360, 1080), 0);
    const gradB = channelSum(text.renderText({ ...clip, text: { ...clip.text, gradient: true, gradientAngle: 90 } }, 640, 360, 1080), 0);
    return {
      letterAnims: compositor.LETTER_ANIMS.size, blankLetters, blankLoops, shapes,
      hollowThinner: hollowPx > 0 && hollowPx < filledPx * 0.7, karaokeChangesColour: blue1 < blue0 * 0.8, gradientAngleMatters: gradA !== gradB,
    };
  });

  // ---- Clip motions ----
  await section('motion', () => {
    const bad = [];
    const kinds = ['fadeSlideUp', 'rotateZoom', 'boom', 'blurZoom', 'glitchIn', 'expand', 'flipDown', 'elastic', 'drawOn'];
    for (const kind of kinds) for (const type of ['image', 'sticker']) {
      const c = defaults.makeClip(type, 't', 0, 4, { animIn: { kind, duration: 1 }, animOut: { kind, duration: 1 } });
      for (const t of [0.05, 0.5, 3.5]) {
        const a = compositor.animatedTransform(c, t);
        if (![a.x, a.y, a.scale, a.rotation, a.opacity, a.sx, a.sy, a.wipe, a.draw].every(Number.isFinite)) bad.push(`${kind}/${type}@${t}`);
      }
    }
    const loops = ['breathe', 'jelly', 'orbit', 'credits', 'marquee', 'blink', 'tilt'];
    for (const kind of loops) {
      const c = defaults.makeClip('image', 't', 0, 4, { animLoop: { kind, speed: 1, amount: 0.6 } });
      for (const t of [0, 1.3, 3.9]) { const a = compositor.animatedTransform(c, t); if (![a.x, a.y, a.scale, a.rotation, a.opacity, a.sx, a.sy].every(Number.isFinite)) bad.push(`${kind}@${t}`); }
    }
    const credits = defaults.makeClip('text', 't', 0, 4, { animLoop: { kind: 'credits', speed: 1, amount: 0.5 } });
    const draw = defaults.makeClip('sticker', 't', 0, 4, { sticker: 'heart', animIn: { kind: 'drawOn', duration: 1 } });
    return {
      checked: kinds.length * 2 + loops.length, bad,
      creditsRises: compositor.animatedTransform(credits, 0.1).y > compositor.animatedTransform(credits, 3.9).y,
      drawProgress: +compositor.animatedTransform(draw, 0.5).draw.toFixed(2),
    };
  });

  // ---- Stickers ----
  await section('stickers', () => {
    const blank = text.STICKERS.filter((s) => !coverage(text.renderSticker(s.id))).map((s) => s.id);
    const full = coverage(text.renderSticker('heart'));
    const half = coverage(text.renderSticker('heart', undefined, 0.3));
    return { total: text.STICKERS.length, categories: new Set(text.STICKERS.map((s) => s.category)).size, blank: blank.slice(0, 12), blankCount: blank.length, drawOnPartial: half > 0 && half < full };
  });

  // ---- Every built-in template builds and renders ----
  await section('templates', () => {
    const src = document.createElement('canvas'); src.width = 320; src.height = 180;
    const sg = src.getContext('2d'); sg.fillStyle = '#356'; sg.fillRect(0, 0, 320, 180);
    const provider = { get: () => ({ el: src, w: 320, h: 180, key: 'tpl' }) };
    const canvas = document.createElement('canvas');
    const comp = new compositor.Compositor(canvas);
    comp.setSize(320, 180);
    const results = {};
    for (const t of templates.TEMPLATES) {
      try {
        const p = defaults.makeProject('tpl');
        const fake = ['m1', 'm2', 'm3'].map((id) => ({ id, name: id, kind: 'image', src: '', duration: 5, width: 320, height: 180, hasAudio: false }));
        p.media = fake;
        const ids = t.build(p, 0, fake.map((m) => m.id));
        const dur = Math.max(...p.clips.map((c) => c.start + c.duration));
        for (const f of [0.1, 0.5, 0.9]) comp.render(p, dur * f, provider);
        results[t.id] = ids.length;
      } catch (e) { results[t.id] = `error: ${e.message}`; }
    }
    comp.destroy();
    return { count: templates.TEMPLATES.length, results };
  });

  // ---- Font library ----
  await section('fonts', async () => {
    if (!d) return 'no desktop';
    const f = await d.importFont(`${root}\\public\\fonts\\Lobster.ttf`);
    await text.loadUserFonts();
    await document.fonts.load(`20px "${f.family}"`);
    const listed = text.getFonts().some((x) => x.source === 'user' && x.family === f.family);
    const again = await d.importFont(`${root}\\public\\fonts\\Lobster.ttf`);
    const count1 = (await d.listFonts()).length;
    await text.removeUserFont(f.path);
    const count2 = (await d.listFonts()).length;
    return { family: f.family, listed, drawable: document.fonts.check(`20px "${f.family}"`), dedupe: again.path === f.path, count1, count2 };
  });

  // ---- Sticker library ----
  await section('stickerLibrary', async () => {
    if (!d) return 'no desktop';
    const s = await d.importSticker(`${root}\\public\\logo.png`);
    const n1 = (await d.listStickers()).length;
    let rejected = false;
    try { await d.importSticker(`${root}\\package.json`); } catch { rejected = true; }
    await d.removeSticker(s.path);
    const n2 = (await d.listStickers()).length;
    return { added: n1 === 1, removed: n2 === 0, rejectsNonImages: rejected };
  });

  // ---- Editor: user templates, trim, pan and zoom, speed presets ----
  document.querySelector('.hero .btn.primary').click();
  await wait(600);
  const file = await makeVideo(4);
  const asset = await fl.assetFromFile(file);
  store.update((p) => { p.media.push(asset); p.name = 'v11-test'; });
  ops.addMediaToTimeline(asset);
  await wait(800);
  const video = () => store.getState().project.clips.find((c) => c.type === 'video');

  await section('userTemplates', async () => {
    ops.addClipOfType('text', { name: 'Text', text: { ...defaults.defaultText('Saved title'), bgShape: 'pill', bgOpacity: 1 } }, 2);
    const textId = store.getState().selection[0];
    ops.addClipOfType('sticker', { sticker: 'star', name: 'Star', scale: 0.3 }, 2);
    const stickerId = store.getState().selection[0];
    store.setState({ selection: [textId, stickerId] });
    const { tpl } = await userTemplates.saveSelectionAsTemplate('Test template');
    const n0 = store.getState().project.clips.length;
    engine.seek(2);
    await userTemplates.insertTemplate(tpl);
    const n1 = store.getState().project.clips.length;
    store.update((p) => { p.clips = p.clips.filter((c) => c.type === 'video'); });
    return { saved: tpl.clips.length, inserted: n1 - n0 };
  });

  await section('trim', async () => {
    const d0 = video().duration;
    engine.seek(1); await wait(50);
    store.setState({ selection: [video().id] });
    ops.trimToPlayhead('start'); await wait(50);
    const afterStart = { start: +video().start.toFixed(2), duration: +video().duration.toFixed(2) };
    engine.seek(1.5); await wait(50);
    ops.trimToPlayhead('end'); await wait(50);
    const afterEnd = +video().duration.toFixed(2);
    store.undo(); store.undo(); await wait(50);
    return { original: +d0.toFixed(2), afterStart, afterEnd, restored: Math.abs(video().duration - d0) < 1e-3 };
  });

  await section('panZoom', async () => {
    store.setState({ selection: [video().id] }); await wait(150);
    clickText('.tabs button', 'Video'); await wait(100);
    const sum = [...document.querySelectorAll('details.section > summary')].find((s) => s.textContent.startsWith('Pan and zoom'));
    sum.parentElement.open = true; await wait(100);
    const clicked = clickText('.inspector .chip', 'Zoom in'); await wait(100);
    const kf = video().keyframes;
    return { clicked, scaleKeys: kf.scale?.length ?? 0, grows: kf.scale ? kf.scale[1].v > kf.scale[0].v : false };
  });

  await section('speedPreset', async () => {
    store.setState({ selection: [video().id] }); await wait(100);
    clickText('.tabs button', 'Speed'); await wait(100);
    clickText('.inspector .seg button', 'Speed ramp'); await wait(100);
    const clicked = clickText('.inspector .chip', 'Bullet time'); await wait(100);
    const curve = video().speedCurve;
    store.undo(); store.undo(); await wait(50);
    return { clicked, points: curve?.length ?? 0 };
  });

  await section('searchAndSounds', async () => {
    clickText('.toptabs button', 'Effects'); await wait(150);
    const search = document.querySelector('.panel-body .search input');
    setInput(search, 'twirl'); await wait(150);
    const effectTiles = document.querySelectorAll('.panel-body .grid2 .tile').length;
    clickText('.toptabs button', 'Audio'); await wait(150);
    const soundTiles = document.querySelectorAll('.panel-body .grid3 .tile').length;
    const m0 = store.getState().project.media.length;
    clickText('.panel-body .grid3 .tile', 'Coin'); await wait(1500);
    return { effectTiles, soundTiles, soundAdded: store.getState().project.media.length === m0 + 1 };
  });

  // ---- GIF and M4A export ----
  await section('gifExport', async () => {
    const p = store.getState().project;
    const r = await exporter.exportProject(p, { container: 'gif', width: 160, height: 90, fps: 8, videoBitrate: 0, audioBitrate: 0, rangeStart: 0, rangeEnd: 1.5, dither: true }, () => {}, new AbortController().signal);
    const head = String.fromCharCode(...new Uint8Array(r.bytes, 0, 6));
    const dec = new ImageDecoder({ data: r.bytes, type: 'image/gif' });
    await dec.tracks.ready;
    const frames = dec.tracks.selectedTrack.frameCount;
    const first = await dec.decode({ frameIndex: 0 });
    const size = [first.image.displayWidth, first.image.displayHeight];
    first.image.close(); dec.close();
    return { head, frames, size, bytes: r.bytes.byteLength };
  });

  await section('m4aExport', async () => {
    const p = store.getState().project;
    const r = await exporter.exportProject(p, { container: 'm4a', width: 0, height: 0, fps: 30, videoBitrate: 0, audioBitrate: 128000, rangeStart: 0, rangeEnd: 2, }, () => {}, new AbortController().signal);
    const buf = await new OfflineAudioContext(2, 1, 48000).decodeAudioData(r.bytes.slice(0));
    return { seconds: +buf.duration.toFixed(2), bytes: r.bytes.byteLength };
  });

  // ---- Project files and the home screen ----
  await section('projectFiles', async () => {
    await app.saveNow();
    const before = store.getState().project;
    await app.importProjectText(JSON.stringify({ floraleaf: 1, project: before }), 'copy.flproj');
    await wait(200);
    const after = store.getState().project;
    let rejected = false;
    try { await app.importProjectText('{"hello":1}', 'bad.flproj'); } catch { rejected = true; }
    return { newId: after.id !== before.id, renamed: after.name.endsWith('(imported)'), clips: after.clips.length === before.clips.length, rejectsBadFile: rejected };
  });

  await section('home', async () => {
    await app.saveNow();
    await app.leaveEditor('home');
    await wait(600);
    const n0 = document.querySelectorAll('.proj').length;
    document.querySelector('.proj [title="Duplicate"]').click();
    await wait(800);
    const n1 = document.querySelectorAll('.proj').length;
    document.querySelector('.proj [title="Rename"]').click(); await wait(100);
    const input = document.querySelector('.proj .meta input');
    setInput(input, 'Renamed project'); input.blur(); await wait(800);
    const renamed = [...document.querySelectorAll('.proj .meta div')].some((x) => x.textContent === 'Renamed project');
    setInput(document.querySelector('.home-main .search input'), 'Renamed'); await wait(150);
    const filtered = document.querySelectorAll('.proj').length;
    store.setState({ view: 'home', settingsOpen: true }); await wait(200);
    const settingsHasFonts = [...document.querySelectorAll('.modal .cat')].some((x) => x.textContent === 'My fonts');
    store.setState({ settingsOpen: false });
    return { n0, duplicated: n1 === n0 + 1, renamed, filtered, settingsHasFonts };
  });

  if (d?.e2eShot) await d.e2eShot('v11-home');
  out.uncaughtErrors = [...new Set(errors)].slice(0, 8);
  return out;
})()
