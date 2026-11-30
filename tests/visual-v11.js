// Screenshots of the 1.1 screens, saved to %TEMP%\floraleaf-tests\shots for a visual check.
(async () => {
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const { store, ops, defaults, engine } = window.__fl;
  const d = window.floraleaf;
  const shot = async (name) => { await wait(450); await d.e2eShot(name); };
  const clickText = (sel, label) => { const el = [...document.querySelectorAll(sel)].find((x) => x.textContent.trim() === label); el?.click(); return !!el; };

  document.querySelector('.hero .btn.primary').click();
  await wait(700);
  const T = (text, style, over = {}) => ops.addClipOfType('text', { name: 'Text', text: { ...defaults.defaultText(text), ...style }, ...over }, 6);
  T('Hello there!', { font: 'Fredoka', size: 70, weight: 600, color: '#1b1033', bgShape: 'bubble', bgColor: '#ffffff', bgOpacity: 1, bgPadding: 26 }, { x: -0.28, y: -0.3 });
  T('BREAKING NEWS', { font: 'Oswald', size: 56, weight: 700, color: '#ffffff', bgShape: 'slant', bgColor: '#e5484d', bgOpacity: 1 }, { x: 0.22, y: -0.3 });
  T('Important bit', { font: 'Permanent Marker', size: 80, weight: 400, color: '#111111', bgShape: 'highlight', bgColor: '#F5C542', bgOpacity: 0.95 }, { x: -0.25, y: -0.05 });
  T('HOLLOW', { font: 'Anton', size: 120, weight: 400, hollow: true, letterSpacing: 6 }, { x: 0.25, y: -0.05 });
  T('Sing along with every word', { size: 60, weight: 800, strokeColor: '#000000', strokeWidth: 4, highlightColor: '#F5C542' }, { y: 0.2, animLoop: { kind: 'karaoke', speed: 1, amount: 0.7 } });
  T('GOLD', { font: 'Playfair Display', size: 110, weight: 800, color: '#fff3b0', gradient: true, gradientColor: '#c8922a', strokeColor: '#5a3d0a', strokeWidth: 2 }, { x: -0.3, y: 0.38 });
  T('#trending', { font: 'Poppins', size: 54, weight: 700, color: '#0c1a26', bgShape: 'pill', bgColor: '#87AD39', bgOpacity: 1, bgPadding: 20 }, { x: 0.3, y: 0.38 });
  ops.addClipOfType('sticker', { sticker: 'medal', name: 'Medal', scale: 0.22, x: 0.02, y: 0.38 }, 6);
  engine.seek(3);
  store.setState({ selection: [] });
  clickText('.toptabs button', 'Text');
  await shot('v11-editor-text');

  clickText('.toptabs button', 'Stickers');
  await wait(200);
  document.querySelector('.panel .panel-body').scrollTop = 360;
  await shot('v11-stickers');

  clickText('.toptabs button', 'Templates');
  await shot('v11-templates');

  const t = store.getState().project.clips.find((c) => c.type === 'text');
  store.setState({ selection: [t.id] });
  await wait(200);
  clickText('.tabs button', 'Text');
  await wait(100);
  const sum = [...document.querySelectorAll('.inspector details.section > summary')].find((s) => s.textContent.startsWith('Animation'));
  sum.scrollIntoView();
  await shot('v11-inspector-anim');

  store.setState({ exportOpen: true });
  await wait(200);
  clickText('.modal .seg button', 'GIF');
  await shot('v11-export-gif');
  store.setState({ exportOpen: false });

  store.setState({ view: 'home', settingsOpen: true });
  await shot('v11-settings');
  store.setState({ settingsOpen: false });
  await shot('v11-home');
  return { shots: 8 };
})()
