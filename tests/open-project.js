// Opens a copied real project from the home screen and checks that it loads and renders.
(async () => {
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const errors = [];
  window.addEventListener('error', (e) => errors.push(e.message));
  window.addEventListener('unhandledrejection', (e) => errors.push(String(e.reason?.message ?? e.reason)));
  const { store, engine, media } = window.__fl;
  await wait(800);
  const card = document.querySelector('.proj');
  if (!card) return { error: 'no project on the home screen' };
  await window.floraleaf.e2eShot('project-0-home');
  card.click();
  await wait(5000);
  const p = store.getState().project;
  engine.seek(Math.min(4, p.clips.reduce((m, c) => Math.max(m, c.start + c.duration), 0) / 2));
  await wait(1200);
  await window.floraleaf.e2eShot('project-1-open');
  const k = document.createElement('canvas'); k.width = 32; k.height = 18;
  const g = k.getContext('2d'); g.drawImage(engine.canvas, 0, 0, 32, 18);
  const px = g.getImageData(0, 0, 32, 18).data; let sum = 0;
  for (let i = 0; i < px.length; i += 4) sum += px[i] + px[i + 1] + px[i + 2];
  return {
    name: p.name, clips: p.clips.length, tracks: p.tracks.map((t) => t.kind).join(','),
    media: p.media.map((m) => `${m.name}${m.missing ? ' (MISSING)' : ''}`),
    waveforms: p.media.filter((m) => media.getPeaks(m.id)).length,
    previewBrightness: sum, uncaughtErrors: errors.slice(0, 6),
  };
})()
