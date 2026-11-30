// Record tab: the live preview shows what the webcam and screen capture, the voiceover
// waveform grows while recording and stops with it, and each take lands on the timeline.
// Run with fake devices: $env:FLORALEAF_FAKE_MEDIA = '1'; tests/run.ps1 verify-record
(async () => {
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const checks = {};
  const ok = (name, pass, detail) => { checks[name] = pass ? `PASS ${detail ?? ''}`.trim() : `FAIL ${detail ?? ''}`.trim(); };
  const errors = [];
  window.addEventListener('error', (e) => errors.push(e.message));
  window.addEventListener('unhandledrejection', (e) => errors.push(String(e.reason?.message ?? e.reason)));
  const d = window.floraleaf;
  const { store } = window.__fl;

  document.querySelector('.btn.primary').click();
  await wait(600);
  store.setState({ leftTab: 'record' });
  await wait(300);
  const box = document.querySelector('input[type=checkbox]');
  if (box && box.checked) box.click();
  await wait(100);
  const button = (text) => [...document.querySelectorAll('button')].find((b) => b.textContent.includes(text));

  // Width of the waveform drawn so far, in canvas pixels.
  const drawnWidth = () => {
    const c = document.querySelector('.rec-wave');
    if (!c || !c.width) return -1;
    const px = c.getContext('2d').getImageData(0, 0, c.width, c.height).data;
    let last = -1;
    for (let x = 0; x < c.width; x++) {
      for (let y = 0; y < c.height; y++) {
        const i = (y * c.width + x) * 4;
        // Bars are bright purple; the centre line is a faint grey.
        if (px[i + 3] > 200 && px[i] > 120 && px[i + 2] > 180) { last = x; break; }
      }
    }
    return last + 1;
  };

  for (const [mode, label] of [['voice', 'Record voiceover'], ['camera', 'Record webcam'], ['screen', 'Record screen']]) {
    const before = store.getState().project.media.length;
    const startButton = button(label);
    if (!startButton) { ok(`${mode}: start button`, false, store.getState().toast); continue; }
    startButton.click();
    await wait(1200);
    const video = document.querySelector('.rec-preview');
    const status = document.querySelector('.rec-status');
    ok(`${mode}: recording panel shows`, !!status, status?.textContent ?? store.getState().toast);
    if (!status) continue;
    if (mode === 'voice') ok(`${mode}: no video box for sound only`, !video);
    else {
      ok(`${mode}: preview shows the capture`, !!video && video.videoWidth > 0 && !video.paused, video ? `${video.videoWidth}x${video.videoHeight}` : 'no element');
    }
    const w1 = drawnWidth();
    await wait(1500);
    const w2 = drawnWidth();
    if (mode !== 'screen') ok(`${mode}: waveform grows while recording`, w2 > 0 && w2 > w1, `${w1} -> ${w2} px`);
    if (mode === 'voice') await d.e2eShot('record-voice');
    if (mode === 'camera') await d.e2eShot('record-camera');
    if (mode === 'screen') await d.e2eShot('record-screen');
    const stop = button('Stop');
    if (!stop) { ok(`${mode}: still recording after 2.7 s`, false, store.getState().toast); continue; }
    stop.click();
    await wait(300);
    ok(`${mode}: waveform stops with the recording`, !document.querySelector('.rec-wave') && !document.querySelector('.rec-preview'));
    for (let i = 0; i < 40 && store.getState().project.media.length === before; i++) await wait(250);
    const added = store.getState().project.media.slice(before)[0];
    ok(`${mode}: take is added`, !!added, added ? `${added.name} ${added.duration?.toFixed?.(1)}s` : 'nothing added');
    await wait(400);
  }
  checks.uncaughtErrors = errors;
  return checks;
})();
