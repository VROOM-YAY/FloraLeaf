// Diagnostic: where is the moving square in the recorded test video, frame by frame?
(async () => {
  const { media, defaults, tools } = window.__fl;
  const c = document.createElement('canvas'); c.width = 640; c.height = 360;
  const g = c.getContext('2d');
  const r = new MediaRecorder(c.captureStream(30), { mimeType: 'video/webm;codecs=vp8', videoBitsPerSecond: 4e6 });
  const parts = []; r.ondataavailable = (e) => parts.push(e.data);
  const t0 = performance.now(); r.start(200);
  let draws = 0;
  await new Promise((res) => { const iv = setInterval(() => { const t = (performance.now() - t0) / 1000; draws++;
    g.fillStyle = '#555'; g.fillRect(0, 0, 640, 360); g.fillStyle = '#ff3355'; g.fillRect(100 + Math.min(1, t / 3) * 300, 150, 60, 60);
    if (t > 3.2) { clearInterval(iv); res(); } }, 16); });
  await new Promise((res) => { r.onstop = res; r.stop(); });
  const file = new File(parts, 'diag.webm', { type: 'video/webm' });
  const a = await media.assetFromFile(file);
  const v = await media.openVideo(a.src);
  const k = document.createElement('canvas'); k.width = 640; k.height = 360; const kg = k.getContext('2d', { willReadFrequently: true });
  const xs = [];
  for (const t of [0, 0.5, 1, 1.5, 2, 2.5, 3]) {
    await media.seekTo(v, t);
    kg.drawImage(v, 0, 0, 640, 360);
    const row = kg.getImageData(0, 180, 640, 1).data;
    let first = -1;
    for (let x = 0; x < 640; x++) if (row[x * 4] > 200 && row[x * 4 + 1] < 120) { first = x; break; }
    xs.push([t, first, +v.currentTime.toFixed(2)]);
  }
  const p = defaults.makeProject('d');
  const clip = defaults.makeClip('video', p.tracks[1].id, 0, a.duration, { mediaId: a.id, srcDur: a.duration });
  const follower = defaults.makeClip('text', p.tracks[0].id, 0, a.duration, { text: defaults.defaultText('t') });
  const tr = await tools.motionTrack(p, a, clip, follower, { x: 130 / 640, y: 180 / 360, w: 0.094, h: 0.094 * 640 / 360 });
  return { draws, duration: a.duration, squareLeftEdge: xs, trackEnd: tr.xs.at(-1).v, expectedEnd: 300 / 640, path: tr.xs.filter((_, i) => i % 6 === 0).map((q) => [+q.t.toFixed(2), +q.v.toFixed(3)]) };
})()
