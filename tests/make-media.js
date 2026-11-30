// Writes a test MP4 (12 seconds, or "<path>|<seconds>") (moving shapes, a tone with gaps, and a hard cut) to the
// path given with -Media, for the suites that need a real video file on disk.
(async () => {
  const [out, secs] = String(window.__e2eMedia).split('|');
  const LEN = Number(secs) || 12;
  const { exporter, defaults } = window.__fl;
  const d = window.floraleaf;
  const c = document.createElement('canvas'); c.width = 1280; c.height = 720;
  const g = c.getContext('2d');
  const ac = new AudioContext(); await ac.resume();
  const dest = ac.createMediaStreamDestination();
  const o = ac.createOscillator(); const gn = ac.createGain(); gn.gain.value = 0;
  o.frequency.value = 330; o.connect(gn); gn.connect(dest); o.start();
  const stream = new MediaStream([...c.captureStream(30).getVideoTracks(), ...dest.stream.getAudioTracks()]);
  const r = new MediaRecorder(stream, { mimeType: 'video/webm;codecs=vp9,opus', videoBitsPerSecond: 6e6 });
  const parts = []; r.ondataavailable = (e) => parts.push(e.data);
  const t0 = performance.now(); r.start(250);
  await new Promise((res) => {
    const iv = setInterval(() => {
      const t = (performance.now() - t0) / 1000;
      // A hard cut at 6 s gives scene detection something to find.
      g.fillStyle = t < 6 ? '#1d4e89' : '#8a2d3b'; g.fillRect(0, 0, 1280, 720);
      g.fillStyle = '#f5c542'; g.beginPath(); g.arc(200 + (t % 6) * 150, 360 + Math.sin(t * 2) * 120, 70, 0, 7); g.fill();
      g.fillStyle = '#ffffff'; g.font = 'bold 64px Segoe UI'; g.fillText(`FloraLeaf ${t.toFixed(1)}`, 60, 100);
      // Beeps half a second long, every second, so silence and beats can be found.
      gn.gain.value = (t % 1) < 0.5 ? 0.35 : 0;
      if (t > LEN) { clearInterval(iv); res(); }
    }, 33);
  });
  await new Promise((res) => { r.onstop = res; r.stop(); });
  o.stop(); ac.close();
  const webm = new File(parts, 'source.webm', { type: 'video/webm' });
  const asset = await window.__fl.assetFromFile(webm);
  const p = defaults.makeProject('media');
  p.width = 1280; p.height = 720; p.fps = 30;
  p.media = [asset];
  const main = p.tracks.find((t) => t.kind === 'video');
  p.clips = [defaults.makeClip('video', main.id, 0, asset.duration, { mediaId: asset.id, srcDur: asset.duration })];
  const res = await exporter.exportProject(p, { container: 'mp4', width: 1280, height: 720, fps: 30, videoBitrate: 5e6, audioBitrate: 160000, rangeStart: 0, rangeEnd: asset.duration }, () => {}, new AbortController().signal);
  await d.e2eAllowOutput(out);
  await d.writeFile(out, res.bytes);
  return { path: out, seconds: +asset.duration.toFixed(2), bytes: res.bytes.byteLength };
})()
