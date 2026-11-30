// Runs inside the real desktop app (WebView2) against the dev server. See README for the command.
(async () => {
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const out = { rafPerSecond: 0, visibility: document.visibilityState };
  out.rafPerSecond = await new Promise((res) => {
    let n = 0; const f = () => { n++; requestAnimationFrame(f); };
    requestAnimationFrame(f); setTimeout(() => res(n), 1000);
  });

  // A clip that is blue before source 3s and orange after it, with a tone on the audio track.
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
        g.fillStyle = t < seconds / 2 ? '#2266cc' : '#cc5522'; g.fillRect(0, 0, 640, 360);
        if (t > seconds) { clearInterval(iv); res(); }
      }, 33);
    });
    await new Promise((res) => { r.onstop = res; r.stop(); });
    o.stop(); ac.close();
    return new File(parts, 'test-clip.webm', { type: 'video/webm' });
  };

  const file = await makeClip(6);
  document.querySelector('.btn.primary').click();
  await wait(500);
  const { store, ops, assetFromFile, engine } = window.__fl;
  const asset = await assetFromFile(file);
  store.update((p) => { p.media.push(asset); });
  ops.addMediaToTimeline(asset); ops.addMediaToTimeline(asset);
  await wait(1500);
  const D = asset.duration;
  const expected = (src) => (src < 3 ? 'blue' : 'orange');
  const name = (d) => (d[0] > d[2] ? 'orange' : 'blue');

  // A. Preview: jump around so each element has to move.
  if (out.rafPerSecond > 5) {
    const read = () => {
      const k = document.createElement('canvas'); k.width = 64; k.height = 36;
      const g = k.getContext('2d'); g.drawImage(engine.canvas, 0, 0, 64, 36);
      return name(g.getImageData(32, 18, 1, 1).data);
    };
    const bad = [];
    const plan = [1, 4, 2, 5, D + 1, D + 4, D + 2, 1, 4.5, D + 5, D + 0.5, 2.5];
    for (const t of plan) {
      engine.seek(t); await wait(350);
      const got = read(), want = expected(t >= D ? t - D : t);
      if (got !== want) bad.push([+t.toFixed(2), got, want]);
    }
    out.preview = { checks: plan.length, wrong: bad };
  } else out.preview = 'skipped: no animation frames';

  // B. Does plain `seeked` give the right texture? This is the exporter's exact read path.
  const probe = async () => {
    const { seekTo } = await import('/src/analysis/media.ts');
    const v = document.createElement('video'); v.muted = true; v.src = asset.src;
    await new Promise((r) => v.addEventListener('loadeddata', r, { once: true }));
    const gc = document.createElement('canvas');
    const gl = gc.getContext('webgl2');
    const tex = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
    const fbo = gl.createFramebuffer(); gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
    let wrong = 0; const t0 = performance.now(); const times = [4, 1, 5, 2, 4.5, 0.5, 3.5, 2.5, 5.5, 1.5, 4.2, 2.2, 3.8, 0.8, 5.2, 1.2];
    for (const t of times) {
      await seekTo(v, t);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, v);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
      const px = new Uint8Array(4); gl.readPixels(320, 180, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px);
      if (name(px) !== expected(t)) wrong++;
    }
    return { seeks: times.length, wrong, msPerSeek: Math.round((performance.now() - t0) / times.length) };
  };
  out.seekRead = await probe();

  // C. Export, reopen the file and compare its frames with the timeline.
  const ex = await import('/src/engine/export.ts');
  const { seekTo } = await import('/src/analysis/media.ts');
  const verify = async (bytes, type) => {
    const url = URL.createObjectURL(new Blob([bytes], { type }));
    const v = document.createElement('video'); v.muted = true; v.src = url;
    await new Promise((res, rej) => { v.onloadeddata = res; v.onerror = () => rej(new Error(`output will not play: ${v.error?.message}`)); });
    const k = document.createElement('canvas'); k.width = 32; k.height = 18;
    const g = k.getContext('2d', { willReadFrequently: true });
    const plan = [1, 2.5, 3.6, 5, D + 1, D + 2.5, D + 3.6, D + 5];
    const wrong = [];
    for (const t of plan) {
      await seekTo(v, t);
      g.drawImage(v, 0, 0, 32, 18);
      const got = name(g.getImageData(16, 9, 1, 1).data), want = expected(t >= D ? t - D : t);
      if (got !== want) wrong.push([+t.toFixed(2), got, want]);
    }
    return { size: bytes.byteLength, w: v.videoWidth, h: v.videoHeight, duration: +v.duration.toFixed(2), expected: +(D * 2).toFixed(2), framesChecked: plan.length, wrong };
  };
  const p = store.getState().project;
  for (const [container, type] of [['mp4', 'video/mp4'], ['webm', 'video/webm']]) {
    const t0 = performance.now();
    try {
      if (!(await ex.canEncode(container, 640, 360))) { out[container] = 'no encoder'; continue; }
      const r = await ex.exportProject(p, { container, width: 640, height: 360, fps: 30, videoBitrate: 2e6, audioBitrate: 128000, rangeStart: 0, rangeEnd: D * 2 }, () => {}, new AbortController().signal);
      out[container] = { seconds: +((performance.now() - t0) / 1000).toFixed(1), codecs: [r.videoCodec, r.audioCodec], ...(await verify(r.bytes, type)) };
    } catch (e) { out[container] = `FAILED: ${e.message}`; }
  }
  // D. Real files on disk: app:// media protocol, range requests, and project save and reopen.
  const d = window.floraleaf;
  if (d) {
    const { probe, rehydrate } = await import('/src/analysis/media.ts');
    const saved = await d.saveRecording('e2e-test-clip.webm', await file.arrayBuffer());
    const disk = await probe({ name: 'e2e-test-clip.webm', type: 'video/webm' }, saved.url, saved.path);
    const v = document.createElement('video'); v.crossOrigin = 'anonymous'; v.muted = true; v.src = saved.url;
    await new Promise((res, rej) => { v.onloadeddata = res; v.onerror = () => rej(new Error('app:// video failed')); });
    await seekTo(v, 4);
    const k = document.createElement('canvas'); k.width = 32; k.height = 18;
    const g = k.getContext('2d', { willReadFrequently: true });
    g.drawImage(v, 0, 0, 32, 18);
    const range = await fetch(saved.url, { headers: { Range: 'bytes=0-99' } });
    const forbidden = await fetch(saved.url.replace(/media\/.*/, `media/${btoa('C:\\Windows\\win.ini').replace(/=+$/, '')}`)).then((r) => r.status).catch((e) => e.message);
    const proj = structuredClone(store.getState().project);
    proj.id = 'proj_e2e'; proj.media = [disk];
    await d.saveProject(proj);
    const loaded = (await d.listProjects()).find((x) => x.id === 'proj_e2e');
    loaded.media[0].src = '';
    await rehydrate(loaded);
    await d.deleteProject('proj_e2e');
    const gone = !(await d.listProjects()).some((x) => x.id === 'proj_e2e');
    out.disk = {
      duration: +disk.duration.toFixed(2), frameAt4: name(g.getImageData(16, 9, 1, 1).data), rangeStatus: range.status,
      rangeBytes: (await range.arrayBuffer()).byteLength, otherFileStatus: forbidden, reopened: !!loaded,
      relinked: loaded.media[0].src.startsWith('app://') && !loaded.media[0].missing, deleted: gone,
    };
  }

  const mix = await ex.renderMix(p, 0, D * 2);
  let peak = 0; const samples = mix.getChannelData(0);
  for (let i = 0; i < samples.length; i += 16) peak = Math.max(peak, Math.abs(samples[i]));
  out.audioMix = { seconds: +mix.duration.toFixed(2), peak: +peak.toFixed(3) };
  return out;
})()
