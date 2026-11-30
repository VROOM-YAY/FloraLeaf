// Interaction and layout checks on a real media file. Each check reports pass/fail with numbers.
(async () => {
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const checks = {};
  const ok = (name, pass, detail) => { checks[name] = pass ? `PASS ${detail ?? ''}`.trim() : `FAIL ${detail ?? ''}`.trim(); };
  const errors = [];
  window.addEventListener('error', (e) => errors.push(e.message));
  window.addEventListener('unhandledrejection', (e) => errors.push(String(e.reason?.message ?? e.reason)));
  const d = window.floraleaf;
  const { store, ops, engine, media, defaults, time } = window.__fl;
  const key = async (k, mods = []) => { await d.e2eKey(k, mods); await wait(250); };
  const center = (el) => { const r = el.getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; };
  const click = (el, x, y) => {
    const [cx, cy] = x === undefined ? center(el) : [x, y];
    for (const type of ['pointerdown', 'pointerup']) el.dispatchEvent(new PointerEvent(type, { bubbles: true, cancelable: true, clientX: cx, clientY: cy, pointerId: 1, button: 0 }));
    el.click();
  };

  // Ctrl+R used to reload the app through the default menu and lose edits.
  window.__alive = 'yes';
  await key('R', ['control']);
  await wait(800);
  ok('ctrlR does not reload', window.__alive === 'yes');

  document.querySelector('.btn.primary').click();
  await wait(400);
  const url = await d.mediaUrl(window.__e2eMedia);
  const asset = await media.probe({ name: 'footage.mp4', type: 'video/mp4' }, url, window.__e2eMedia);
  await media.buildPeaks(asset);
  store.update((p) => { p.media.push(asset); });
  ops.addMediaToTimeline(asset);
  engine.seek(5);
  ops.addClipOfType('text', { name: 'Text', y: -0.3, text: defaults.defaultText('Hello there') });
  await wait(3500);

  // Ruler: fixed height, and never covering the tracks.
  store.setState({ zoom: 240 });
  await wait(600);
  const ruler = document.querySelector('.ruler canvas');
  const rr = ruler.getBoundingClientRect();
  ok('ruler is 28px tall', Math.round(rr.height) === 28, `height=${rr.height.toFixed(1)}`);
  const vclip = document.querySelector('.track.main .clip');
  // Aim inside the visible part of the timeline: a long clip's middle is off screen when zoomed in.
  const sr = document.querySelector('.tl-scroll').getBoundingClientRect();
  const cr = vclip.getBoundingClientRect();
  const vx = Math.max(cr.left, sr.left) + 60, vy = cr.top + cr.height / 2;
  const hitEl = document.elementFromPoint(vx, vy);
  ok('clip under the ruler is clickable', hitEl?.closest('.clip') === vclip, `hit=${hitEl?.className}`);
  const art = vclip.querySelector('canvas');
  const ar = art.getBoundingClientRect();
  ok('filmstrip is not stretched', Math.abs(art.width / (window.devicePixelRatio || 1) - ar.width) < 2, `bitmap=${art.width} css=${ar.width.toFixed(0)}`);
  // Size alone proved nothing last time: count what was actually drawn.
  const artPx = art.getContext('2d').getImageData(0, 0, art.width, art.height).data;
  let drawn = 0; for (let i = 3; i < artPx.length; i += 4) if (artPx[i]) drawn++;
  ok('filmstrip and waveform are drawn', drawn > art.width * art.height * 0.5, `${Math.round((100 * drawn) / (art.width * art.height))}% of pixels drawn`);
  await d.e2eShot('verify-1-zoomed');
  store.setState({ zoom: 8 });
  await wait(500);
  await d.e2eShot('verify-2-overview');
  store.setState({ zoom: 60 });
  await wait(300);

  // Text box fits the text, and clicking the preview selects what is under the pointer.
  const textClip = store.getState().project.clips.find((c) => c.type === 'text');
  store.setState({ selection: [textClip.id] });
  await wait(300);
  const frame = document.querySelector('.frame');
  const fr = frame.getBoundingClientRect();
  const giz = document.querySelector('.gizmo');
  const gr = giz?.getBoundingClientRect();
  ok('text box fits the text', !!gr && gr.width < fr.width * 0.6 && gr.height < fr.height * 0.3, gr ? `box=${gr.width.toFixed(0)}x${gr.height.toFixed(0)} frame=${fr.width.toFixed(0)}x${fr.height.toFixed(0)}` : 'no box');
  await d.e2eShot('verify-3-textbox');
  store.setState({ selection: [] });
  click(frame, fr.left + fr.width / 2, fr.top + fr.height * 0.2);
  await wait(150);
  ok('click on text selects text', store.getState().selection[0] === textClip.id);
  click(frame, fr.left + fr.width * 0.15, fr.top + fr.height * 0.85);
  await wait(150);
  ok('click on video selects video', store.getState().project.clips.find((c) => c.id === store.getState().selection[0])?.type === 'video');

  // Shortcuts keep working after a checkbox or dropdown has been used.
  const vid = store.getState().project.clips.find((c) => c.type === 'video');
  store.setState({ selection: [vid.id], leftTab: 'media' });
  await wait(200);
  document.querySelector('.tabs button:nth-child(1)')?.click();
  await wait(150);
  const box = document.querySelector('.inspector input[type=checkbox]');
  box?.focus(); box?.click();
  await wait(150);
  engine.seek(20); await wait(200);
  const before = store.getState().project.clips.length;
  await key('S');
  ok('S splits after clicking a checkbox', store.getState().project.clips.length === before + 1, `clips ${before} -> ${store.getState().project.clips.length}`);
  await key('Z', ['control']);
  ok('Ctrl+Z undoes it', store.getState().project.clips.length === before);

  store.setState({ settingsOpen: true });
  await wait(300);
  await d.e2eShot('verify-4-settings');
  store.setState({ settingsOpen: false });

  // Preview: the last frame shows at the very end instead of black.
  const dur = time.projectDuration(store.getState().project);
  engine.seek(dur); await wait(900);
  const k = document.createElement('canvas'); k.width = 32; k.height = 18;
  const kg = k.getContext('2d'); kg.drawImage(engine.canvas, 0, 0, 32, 18);
  const px = kg.getImageData(0, 0, 32, 18).data; let sum = 0;
  for (let i = 0; i < px.length; i += 4) sum += px[i] + px[i + 1] + px[i + 2];
  ok('end of timeline is not black', sum > 2000, `brightness=${sum}`);

  // Playback: picture and playhead stay together.
  // Measured from the moment the playhead starts moving, across 4 seconds and two start points.
  const series = [];
  for (const from of [30, 100]) {
    engine.seek(from); await wait(800);
    engine.play();
    const t0 = store.transport.time;
    while (store.transport.time === t0) await wait(20);
    for (let i = 0; i < 16; i++) {
      await wait(250);
      const t = store.transport.time;
      const c = store.getState().project.clips.find((x) => x.type === 'video' && t >= x.start && t < x.start + x.duration);
      const v = c && engine.voices.get(c.id)?.el;
      if (v && c) series.push(Math.round((v.currentTime - time.sourceTime(c, t - c.start)) * 1000));
    }
    engine.pause();
  }
  const worst = Math.max(...series.map(Math.abs));
  ok('playback drift under 80 ms', worst < 80, `worst=${worst}ms series=${series.join(',')}`);

  // Motion tracking: opening the section shows the box, and clicking the preview moves it.
  store.setState({ selection: [vid.id] });
  await wait(200);
  [...document.querySelectorAll('.tabs button')].find((b) => b.textContent === 'Tools')?.click();
  await wait(200);
  const trackSection = [...document.querySelectorAll('details.section')].find((s) => s.querySelector('summary')?.textContent?.startsWith('Motion'));
  engine.seek(10); await wait(300);
  trackSection.querySelector('summary').click();
  await wait(400);
  const tbox = document.querySelector('.trackbox');
  const fr2 = document.querySelector('.frame').getBoundingClientRect();
  click(document.querySelector('.frame'), fr2.left + fr2.width * 0.25, fr2.top + fr2.height * 0.75);
  await wait(300);
  const tb = store.getState().trackBox;
  ok('tracking box shows and follows a click', !!tbox && !!tb && Math.abs(tb.x - 0.25) < 0.02 && Math.abs(tb.y - 0.75) < 0.02, tb ? `box at ${tb.x.toFixed(2)},${tb.y.toFixed(2)}` : 'no box');
  await d.e2eShot('verify-6-trackbox');
  trackSection.querySelector('summary').click();
  await wait(200);
  ok('closing the section hides the box', !document.querySelector('.trackbox') && !store.getState().trackBox);

  // Media library: remove goes through the in-app confirmation.
  const tile = document.querySelector('.panel .tile');
  tile.querySelector('.acts span[aria-label^="Remove"]').click();
  await wait(250);
  ok('remove asks in-app', !!document.querySelector('[role=alertdialog]'));
  [...document.querySelectorAll('[role=alertdialog] button')].find((b) => b.textContent === 'Cancel').click();
  await wait(200);
  ok('cancel keeps the media', store.getState().project.media.length === 1);

  checks.uncaughtErrors = errors.slice(0, 6);
  return checks;
})()
