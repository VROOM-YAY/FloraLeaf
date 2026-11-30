// Measures behaviour on a real media file passed in by run.ps1. Read-only on that file.
(async () => {
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const out = {};
  const errors = [];
  window.addEventListener('error', (e) => errors.push(e.message));
  window.addEventListener('unhandledrejection', (e) => errors.push(String(e.reason?.message ?? e.reason)));
  const d = window.floraleaf;
  const { store, ops, engine, media, defaults, exporter: ex } = window.__fl;

  document.querySelector('.btn.primary').click();
  await wait(400);
  const url = await d.mediaUrl(window.__e2eMedia);
  let t0 = performance.now();
  const name = window.__e2eMedia.split('\\').pop();
  const asset = await media.probe({ name, type: 'video/mp4' }, url, window.__e2eMedia);
  out.probeMs = Math.round(performance.now() - t0);
  t0 = performance.now();
  await media.buildPeaks(asset);
  out.peaksMs = Math.round(performance.now() - t0);
  store.update((p) => { p.media.push(asset); });
  ops.addMediaToTimeline(asset);
  ops.addClipOfType('text', { name: 'Text', text: defaults.defaultText('Hello') });
  await wait(4000);
  await d.e2eShot('real-1-default');
  store.setState({ zoom: 240 });
  await wait(800);
  await d.e2eShot('real-2-zoomed');

  // Frame-by-frame seeking cost: what an export pays per frame.
  const v = await media.openVideo(url);
  const step = async (from, n) => {
    const s = performance.now();
    for (let i = 0; i < n; i++) await media.seekTo(v, from + i / 30);
    return +((performance.now() - s) / n).toFixed(1);
  };
  out.msPerFrameSeek = { at10s: await step(10, 45), at80s: await step(80, 45), at150s: await step(150, 45) };

  // Preview playback: does the picture keep up with the clock?
  engine.seek(20); await wait(800);
  const el = [...engine.voices.values()][0]?.el;
  engine.play();
  const drift = []; let frames = 0;
  const count = () => { frames++; if (transport.playing) el.requestVideoFrameCallback(count); };
  const { transport } = store;
  el.requestVideoFrameCallback(count);
  for (let i = 0; i < 16; i++) { await wait(250); drift.push(+(el.currentTime - transport.time).toFixed(3)); }
  engine.pause();
  out.playback = { secs: 4, videoFrames: frames, drift: [Math.min(...drift), Math.max(...drift)] };

  // Short 1080p export for real throughput.
  t0 = performance.now();
  const r = await ex.exportProject(store.getState().project, { container: 'mp4', width: 1920, height: 1080, fps: 30, videoBitrate: 6e6, audioBitrate: 192000, rangeStart: 30, rangeEnd: 36 }, () => {}, new AbortController().signal);
  const secs = (performance.now() - t0) / 1000;
  out.export = { seconds: +secs.toFixed(1), fps: +(180 / secs).toFixed(1), bytes: r.bytes.byteLength, codecs: [r.videoCodec, r.audioCodec] };
  out.errors = errors.slice(0, 6);
  return out;
})()
