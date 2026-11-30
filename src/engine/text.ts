import type { AnimKind, Clip, LoopKind, TextStyle } from '../model/types';

export interface StickerDef { id: string; name: string; category: string; emoji?: string; path?: string; color?: string; stroke?: boolean; }

// Shapes are hand-authored paths in a 100x100 box. Emoji are drawn by the system font.
const shape = (id: string, name: string, path: string, color: string, stroke = false): StickerDef => ({ id, name, category: 'Shapes', path, color, stroke });
const badge = (id: string, name: string, path: string, color: string): StickerDef => ({ id, name, category: 'Badges', path, color });
const emoji = (category: string, list: string) => [...list.replace(/\s/g, '')].filter((c) => c !== '️')
  .map((e, i): StickerDef => ({ id: `${category}-${i}`, name: e, category, emoji: e }));

/** Points of a regular star or polygon as a path, for the generated shapes. */
function polygon(points: number, inner: number, rot = -90) {
  const out: string[] = [];
  const n = inner > 0 ? points * 2 : points;
  for (let i = 0; i < n; i++) {
    const r = inner > 0 && i % 2 ? inner : 46;
    const a = ((rot + (360 / n) * i) * Math.PI) / 180;
    out.push(`${i ? 'L' : 'M'}${(50 + r * Math.cos(a)).toFixed(1)} ${(50 + r * Math.sin(a)).toFixed(1)}`);
  }
  return `${out.join(' ')} Z`;
}

export const STICKERS: StickerDef[] = [
  shape('leaf', 'Leaf', 'M50 5 C85 25 90 65 50 95 C10 65 15 25 50 5 Z', '#87AD39'),
  shape('heart', 'Heart', 'M50 88 C10 58 5 38 15 24 C27 9 44 16 50 30 C56 16 73 9 85 24 C95 38 90 58 50 88 Z', '#A56FFF'),
  shape('star', 'Star', polygon(5, 20), '#F5C542'),
  shape('circle', 'Circle', 'M50 8 A42 42 0 1 1 49.9 8 Z', '#87AD39'),
  shape('square', 'Square', 'M10 10 H90 V90 H10 Z', '#A56FFF'),
  shape('triangle', 'Triangle', 'M50 10 L92 88 H8 Z', '#87AD39'),
  shape('hexagon', 'Hexagon', polygon(6, 0, 0), '#A56FFF'),
  shape('diamond', 'Diamond', 'M50 4 L94 50 L50 96 L6 50 Z', '#35c7c7'),
  shape('sparkle', 'Sparkle', 'M50 4 C54 38 62 46 96 50 C62 54 54 62 50 96 C46 62 38 54 4 50 C38 46 46 38 50 4 Z', '#ffffff'),
  shape('burst', 'Burst', polygon(12, 30), '#F5C542'),
  shape('arrow', 'Arrow', 'M8 40 H58 V18 L94 50 L58 82 V60 H8 Z', '#ffffff'),
  shape('arrowcurve', 'Curved arrow', 'M14 78 C14 40 40 24 66 24 V8 L94 34 L66 60 V44 C46 44 30 54 30 78 Z', '#ffffff'),
  shape('bubble', 'Speech', 'M12 12 H88 V68 H42 L24 90 V68 H12 Z', '#ffffff'),
  shape('thought', 'Thought', 'M30 20 C40 6 62 6 70 18 C86 16 96 32 88 46 C96 60 82 74 66 70 C58 82 36 82 30 70 C12 72 4 56 14 44 C6 30 16 16 30 20 Z M22 84 A6 6 0 1 1 21.9 84 Z M10 94 A3 3 0 1 1 9.9 94 Z', '#ffffff'),
  shape('cloud', 'Cloud', 'M26 78 C10 78 4 62 16 52 C12 36 30 26 42 34 C48 18 74 18 78 38 C94 38 98 60 86 70 C84 76 78 78 72 78 Z', '#ffffff'),
  shape('bolt', 'Lightning', 'M58 4 L20 56 H46 L38 96 L80 40 H54 Z', '#F5C542'),
  shape('moon', 'Moon', 'M62 6 C30 10 12 42 22 70 C32 94 64 100 86 82 C56 86 36 62 42 36 C46 22 54 12 62 6 Z', '#F5C542'),
  shape('sun', 'Sun', `${polygon(16, 36)} M50 26 A24 24 0 1 1 49.9 26 Z`, '#F5C542'),
  shape('crown', 'Crown', 'M10 80 L16 28 L36 52 L50 18 L64 52 L84 28 L90 80 Z', '#F5C542'),
  shape('pin', 'Map pin', 'M50 96 C30 66 18 52 18 36 A32 32 0 1 1 82 36 C82 52 70 66 50 96 Z M50 24 A12 12 0 1 0 50.1 24 Z', '#e5484d'),
  shape('check', 'Tick', 'M8 52 L22 38 L40 56 L78 16 L92 30 L40 84 Z', '#87AD39'),
  shape('cross', 'Cross', 'M20 8 L50 38 L80 8 L92 20 L62 50 L92 80 L80 92 L50 62 L20 92 L8 80 L38 50 L8 20 Z', '#e5484d'),
  shape('plus', 'Plus', 'M38 8 H62 V38 H92 V62 H62 V92 H38 V62 H8 V38 H38 Z', '#87AD39'),
  shape('play', 'Play button', 'M50 6 A44 44 0 1 1 49.9 6 Z M40 30 V70 L72 50 Z', '#e5484d'),
  shape('ring', 'Ring frame', 'M50 6 A44 44 0 1 1 49.9 6 Z M50 16 A34 34 0 1 0 50.1 16 Z', '#ffffff'),
  shape('frame', 'Square frame', 'M6 6 H94 V94 H6 Z M16 16 V84 H84 V16 Z', '#ffffff'),
  badge('ribbon', 'Ribbon banner', 'M2 36 H18 V26 H82 V36 H98 L88 50 L98 64 H70 V74 H30 V64 H2 L12 50 Z', '#A56FFF'),
  badge('rosette', 'Rosette', `${polygon(16, 40)} M34 80 L26 98 L40 90 L46 98 L50 82 Z M66 80 L74 98 L60 90 L54 98 L50 82 Z`, '#87AD39'),
  badge('tag', 'Price tag', 'M6 40 L40 6 H94 V60 L60 94 Z M74 18 A6 6 0 1 0 74.1 18 Z', '#F5C542'),
  badge('new', 'New badge', polygon(10, 36), '#e5484d'),
  badge('shield', 'Shield', 'M50 4 L90 18 C90 58 74 82 50 96 C26 82 10 58 10 18 Z', '#35c7c7'),
  badge('label', 'Rounded label', 'M14 26 H86 A12 12 0 0 1 98 38 V62 A12 12 0 0 1 86 74 H14 A12 12 0 0 1 2 62 V38 A12 12 0 0 1 14 26 Z', '#A56FFF'),
  badge('subscribe', 'Subscribe pill', 'M20 30 H80 A20 20 0 0 1 80 70 H20 A20 20 0 0 1 20 30 Z M22 40 V60 L38 50 Z', '#e5484d'),
  badge('sale', 'Sale burst', polygon(14, 38, -90), '#e5484d'),
  badge('ticket', 'Ticket', 'M6 24 H94 V40 A10 10 0 0 0 94 60 V76 H6 V60 A10 10 0 0 0 6 40 Z', '#F5C542'),
  badge('medal', 'Medal', 'M30 4 H44 L54 30 H40 Z M70 4 H56 L46 30 H60 Z M50 30 A32 32 0 1 1 49.9 30 Z M50 44 L55 56 L68 56 L58 64 L62 77 L50 69 L38 77 L42 64 L32 56 L45 56 Z', '#F5C542'),
  badge('stamp', 'Round stamp', `${polygon(24, 43)} M50 18 A32 32 0 1 0 50.1 18 Z M50 24 A26 26 0 1 1 49.9 24 Z`, '#87AD39'),
  badge('banner2', 'Fold banner', 'M0 30 H22 V22 H78 V30 H100 L92 46 L100 62 H78 V70 L70 62 H30 L22 70 V62 H0 L8 46 Z', '#35c7c7'),
  ...[
    ['chevron', 'Chevron', 'M20 8 L60 50 L20 92 H44 L84 50 L44 8 Z', '#ffffff'],
    ['dblarrow', 'Double arrow', 'M4 50 L26 26 V40 H74 V26 L96 50 L74 74 V60 H26 V74 Z', '#ffffff'],
    ['arrowup', 'Arrow up', 'M50 4 L90 46 H64 V96 H36 V46 H10 Z', '#87AD39'],
    ['arrowdown', 'Arrow down', 'M50 96 L90 54 H64 V4 H36 V54 H10 Z', '#e5484d'],
    ['circlearrow', 'Round arrow', 'M50 10 A40 40 0 1 1 13 35 L26 40 A27 27 0 1 0 50 23 V36 L28 17 L50 -2 Z', '#ffffff'],
    ['pointer', 'Hand pointer', 'M40 6 A8 8 0 0 1 56 6 V40 L80 44 C90 46 92 54 90 62 L84 88 C82 94 78 96 72 96 H44 C38 96 34 92 30 86 L12 58 C8 52 14 44 22 48 L40 62 Z', '#ffffff'],
  ].map(([id, name, path, color]) => ({ id, name, category: 'Arrows', path, color })),
  ...[
    ['roundbubble', 'Round bubble', 'M50 8 C76 8 96 24 96 44 C96 64 76 80 50 80 C44 80 38 79 33 77 L12 92 L18 70 C9 63 4 54 4 44 C4 24 24 8 50 8 Z', '#ffffff'],
    ['shout', 'Shout', `${polygon(16, 34, -80)}`, '#F5C542'],
    ['rectbubble', 'Box bubble', 'M6 10 H94 V66 H62 L74 92 L44 66 H6 Z', '#ffffff'],
    ['callout', 'Callout line', 'M4 92 L34 52 H96 V60 H38 L10 96 Z M34 14 H96 V48 H34 Z', '#A56FFF'],
    ['heartoutline', 'Heart outline', 'M50 88 C10 58 5 38 15 24 C27 9 44 16 50 30 C56 16 73 9 85 24 C95 38 90 58 50 88 Z M50 72 C78 52 82 40 76 31 C70 22 58 26 50 42 C42 26 30 22 24 31 C18 40 22 52 50 72 Z', '#e5484d'],
    ['staroutline', 'Star outline', `${polygon(5, 20)} ${polygon(5, 20).replace(/(\d+\.\d) (\d+\.\d)/g, (_m, x, y) => `${(50 + (Number(x) - 50) * 0.62).toFixed(1)} ${(50 + (Number(y) - 50) * 0.62).toFixed(1)}`)}`, '#F5C542'],
    ['underlinebrush', 'Brush underline', 'M4 58 C30 50 70 48 96 52 L94 62 C70 58 32 60 6 68 Z', '#87AD39'],
    ['circlescribble', 'Circle mark', 'M50 10 C80 10 96 28 94 50 C92 74 70 90 46 88 C20 86 4 68 8 46 C11 30 24 16 44 13 L45 19 C27 22 15 34 14 47 C12 66 26 81 47 82 C68 83 86 69 88 50 C90 32 76 16 50 16 Z', '#e5484d'],
  ].map(([id, name, path, color]) => ({ id, name, category: 'Callouts', path, color })),
  ...[
    ['octagon', 'Octagon', polygon(8, 0, -67.5), '#e5484d'],
    ['pentagon', 'Pentagon', polygon(5, 0), '#35c7c7'],
    ['star4', 'Four-point star', polygon(4, 14), '#ffffff'],
    ['star6', 'Six-point star', polygon(6, 26), '#A56FFF'],
    ['donut', 'Donut', 'M50 6 A44 44 0 1 1 49.9 6 Z M50 28 A22 22 0 1 0 50.1 28 Z', '#87AD39'],
    ['blob', 'Blob', 'M52 6 C76 4 96 22 92 46 C90 62 98 80 78 90 C58 100 38 92 24 84 C8 74 2 54 10 36 C18 18 32 8 52 6 Z', '#A56FFF'],
    ['splash', 'Splash', 'M50 12 C56 26 62 6 68 22 C74 34 90 18 86 38 C84 48 98 50 88 60 C80 68 94 82 76 82 C64 82 66 96 54 88 C46 82 38 98 32 86 C26 74 10 88 12 72 C14 60 0 56 10 48 C18 40 6 26 20 26 C32 26 30 8 42 16 Z', '#e5484d'],
    ['drop', 'Drop', 'M50 4 C66 30 82 46 82 64 A32 32 0 1 1 18 64 C18 46 34 30 50 4 Z', '#35c7c7'],
    ['flower', 'Flower', 'M50 50 m0-8 a14 14 0 1 1 0.1 0 Z M50 4 A16 16 0 0 1 58 36 A16 16 0 0 1 90 42 A16 16 0 0 1 62 58 A16 16 0 0 1 74 90 A16 16 0 0 1 50 70 A16 16 0 0 1 26 90 A16 16 0 0 1 38 58 A16 16 0 0 1 10 42 A16 16 0 0 1 42 36 A16 16 0 0 1 50 4 Z', '#F5C542'],
    ['wave', 'Wave', 'M0 60 C16 40 34 40 50 60 C66 80 84 80 100 60 V100 H0 Z', '#35c7c7'],
    ['roundsquare', 'Rounded square', 'M26 8 H74 A18 18 0 0 1 92 26 V74 A18 18 0 0 1 74 92 H26 A18 18 0 0 1 8 74 V26 A18 18 0 0 1 26 8 Z', '#87AD39'],
    ['pill', 'Pill', 'M30 30 H70 A20 20 0 0 1 70 70 H30 A20 20 0 0 1 30 30 Z', '#A56FFF'],
    ['bracketframe', 'Corner frame', 'M4 4 H34 V12 H12 V34 H4 Z M96 4 V34 H88 V12 H66 V4 Z M4 96 V66 H12 V88 H34 V96 Z M96 96 H66 V88 H88 V66 H96 Z', '#ffffff'],
    ['roundframe', 'Round frame', 'M24 4 H76 A20 20 0 0 1 96 24 V76 A20 20 0 0 1 76 96 H24 A20 20 0 0 1 4 76 V24 A20 20 0 0 1 24 4 Z M26 12 A14 14 0 0 0 12 26 V74 A14 14 0 0 0 26 88 H74 A14 14 0 0 0 88 74 V26 A14 14 0 0 0 74 12 Z', '#ffffff'],
  ].map(([id, name, path, color]) => ({ id, name, category: 'Shapes', path, color })),
  ...emoji('Faces','😀😂🥰😎🤩🥳😭😡🤔😴🤯😱😇🤪🙄😬🤫🥺😤🤗'),
  ...emoji('Nature', '🌿🍃🌱🌸🌻🌈⭐🔥💧⚡🌙☀️🌊🍁🌵❄️🌺🍀'),
  ...emoji('Reactions', '👍👏🙌💯❤️💜💚✨🎉🎬🎵📣👀💥💫✅❌⚠️'),
  ...emoji('Food', '🍕🍔🍟🌮🍣🍩🍪🎂🍦🍓🍉☕🧋🍿'),
  ...emoji('Animals', '🐶🐱🦊🐼🐨🦁🐸🐵🦄🐝🦋🐢🐙🐧'),
  ...emoji('Objects', '📷🎮🎧💻📱⏰💡🎁📌🔑💎🏆🚀✈️🚗🏠'),
  ...emoji('Hands', '👋🤚✋🖐👌🤌✌🤞🤟🤘🤙👈👉👆👇☝👊✊🤛🤜🙏💪🫶'),
  ...emoji('Weather', '🌤⛅🌥🌦🌧⛈🌩🌨☃⛄🌪🌫🌬☔⚡🌡🌅🌄🌠🌌'),
  ...emoji('Travel', '🗺🧭🏔⛰🏕🏖🏝🏜🗽🗼🏰🎡🎢🚂🚢⛵🚁🛫🏨🧳'),
  ...emoji('Sports', '⚽🏀🏈⚾🎾🏐🏉🎱🏓🏸🥊🥋⛳🏹🎣🛹🏆🥇🥈🥉'),
  ...emoji('Celebrate', '🎈🎂🎊🎉🎆🎇🧨✨🎁🎀🪅🥂🍾🎄🎃💐💍💌🕯🪩'),
  ...emoji('Symbols', '❤🧡💛💚💙💜🖤🤍💔❣💕💞💓💗💖💘⭕✔❗❓💤🔔🔥💯🆗🆕🔝'),
];

const canvases = new Map<string, HTMLCanvasElement>();
function canvasFor(key: string, w: number, h: number) {
  let c = canvases.get(key);
  if (!c) { c = document.createElement('canvas'); canvases.set(key, c); }
  if (c.width !== w || c.height !== h) { c.width = w; c.height = h; }
  return c;
}

const pathLengths = new Map<string, number>();
/** Length of a sticker outline, for the draw-on animation. */
function pathLength(d: string) {
  let n = pathLengths.get(d);
  if (n === undefined) {
    try {
      const el = document.createElementNS('http://www.w3.org/2000/svg', 'path');
      el.setAttribute('d', d);
      n = el.getTotalLength();
    } catch { n = 600; }
    if (!Number.isFinite(n) || n <= 0) n = 600;
    pathLengths.set(d, n);
  }
  return n;
}

const STICKER_BY_ID = new Map(STICKERS.map((s) => [s.id, s]));
export const stickerDef = (id: string) => STICKER_BY_ID.get(id);

/**
 * Sticker bitmap. Shapes can be recoloured; emoji keep their own colours.
 * `draw` below 1 traces the outline first and then fills it in, for the draw-on animation.
 */
export function renderSticker(id: string, color?: string, draw = 1) {
  const size = 512;
  const drawing = draw < 0.999;
  const key = drawing ? `sticker-draw:${id}` : `sticker:${id}:${color ?? ''}`;
  if (!drawing) { const cached = canvases.get(key); if (cached) return cached; }
  const def = STICKER_BY_ID.get(id);
  const c = canvasFor(key, size, size);
  const g = c.getContext('2d')!;
  g.clearRect(0, 0, size, size);
  if (def?.path) {
    g.scale(size / 100, size / 100);
    const fill = color || def.color || '#fff';
    const path = new Path2D(def.path);
    if (drawing) {
      const len = pathLength(def.path);
      const d = Math.max(0, draw);
      g.lineJoin = 'round'; g.lineCap = 'round';
      g.strokeStyle = fill; g.lineWidth = 3.2;
      g.setLineDash([len * Math.min(1, d / 0.7), len]);
      g.stroke(path);
      g.setLineDash([]);
      // The fill fades in during the last part of the animation.
      g.globalAlpha = Math.max(0, (d - 0.55) / 0.45);
    }
    g.fillStyle = fill;
    g.fill(path, 'evenodd');
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.globalAlpha = 1;
  } else if (def?.emoji) {
    const k = drawing ? Math.max(0.01, draw) : 1;
    g.globalAlpha = k;
    g.font = `${size * 0.8 * (0.6 + 0.4 * k)}px "Segoe UI Emoji","Apple Color Emoji","Noto Color Emoji",sans-serif`;
    g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillText(def.emoji, size / 2, size / 2 + size * 0.04);
    g.globalAlpha = 1;
  }
  return c;
}

// ---- Fonts --------------------------------------------------------------------

export interface FontEntry { family: string; source: 'bundled' | 'system' | 'project' | 'user'; path?: string; }

const BUILTIN_SYSTEM = ['Segoe UI', 'Arial', 'Georgia', 'Times New Roman', 'Courier New', 'Consolas', 'Impact', 'Verdana', 'Trebuchet MS', 'Comic Sans MS', 'Palatino Linotype', 'Segoe Script', 'Segoe Print', 'Cambria', 'Calibri', 'Tahoma'];
let fontList: FontEntry[] = BUILTIN_SYSTEM.map((family) => ({ family, source: 'system' }));
const loadedFaces = new Set<string>();

export const getFonts = () => fontList;
export const FONT_FILE = /\.(ttf|otf|woff2?)$/i;

async function registerFont(family: string, url: string, source: FontEntry['source'], path?: string) {
  if (!loadedFaces.has(family)) {
    const face = new FontFace(family, `url("${url}")`);
    await face.load();
    document.fonts.add(face);
    loadedFaces.add(family);
  }
  // A font the user owns moves to the top of the list, in its own group.
  fontList = [{ family, source, path }, ...fontList.filter((f) => f.family !== family)];
  window.dispatchEvent(new Event('fl-fonts'));
}

/** The user's own fonts, imported once and available in every project. */
export async function loadUserFonts() {
  const d = window.floraleaf;
  if (!d) return;
  const list = await d.listFonts().catch(() => [] as LibraryFont[]);
  await Promise.all(list.map((f) => registerFont(f.family, f.url, 'user', f.path).catch((e) => console.warn(`Font ${f.name} could not load`, e))));
}

/** Import a font file into the user's library. Returns the family name to use. */
export async function importUserFont(file: File): Promise<{ family: string; path?: string }> {
  if (!FONT_FILE.test(file.name)) throw new Error(`${file.name} is not a .ttf, .otf, .woff or .woff2 font`);
  const d = window.floraleaf;
  const path = d ? await d.pathForFile(file) : undefined;
  if (d && path) {
    const f = await d.importFont(path);
    await registerFont(f.family, f.url, 'user', f.path);
    return { family: f.family, path: f.path };
  }
  // Without the desktop app the font lasts for this session only.
  const family = file.name.replace(FONT_FILE, '').replace(/[-_]+/g, ' ');
  await registerFont(family, URL.createObjectURL(file), 'user');
  return { family };
}

export async function removeUserFont(path: string) {
  await window.floraleaf?.removeFont(path);
  // The face stays usable until restart, so open projects keep drawing correctly.
  fontList = fontList.filter((f) => f.path !== path);
  window.dispatchEvent(new Event('fl-fonts'));
}

/** Load the fonts bundled with the app, then add the computer's own fonts when allowed. */
export async function loadFonts() {
  const bundled: FontEntry[] = [];
  try {
    const manifest = await fetch(new URL('./fonts/fonts.json', location.href)).then((r) => r.json()) as { family: string; file: string }[];
    await Promise.all(manifest.map(async (f) => {
      const face = new FontFace(f.family, `url(${new URL(`./fonts/${f.file}`, location.href).href})`, { weight: '100 900' });
      await face.load();
      document.fonts.add(face);
      loadedFaces.add(f.family);
      bundled.push({ family: f.family, source: 'bundled' });
    }));
  } catch (e) { console.warn('Bundled fonts unavailable', e); }
  let system = BUILTIN_SYSTEM;
  try {
    const q = (window as unknown as { queryLocalFonts?: () => Promise<{ family: string }[]> }).queryLocalFonts;
    if (q) system = [...new Set((await q()).map((f) => f.family))].sort((a, b) => a.localeCompare(b));
  } catch { /* the user or the platform did not allow it */ }
  // Fonts the user imported earlier may already be in the list; keep them first.
  const own = fontList.filter((f) => f.source === 'user' || f.source === 'project');
  fontList = [
    ...own,
    ...bundled.filter((b) => !own.some((o) => o.family === b.family)).sort((a, b) => a.family.localeCompare(b.family)),
    ...system.filter((f) => !loadedFaces.has(f)).map((family): FontEntry => ({ family, source: 'system' })),
  ];
  window.dispatchEvent(new Event('fl-fonts'));
}

/** Register a font file imported into a project. */
export async function loadProjectFont(family: string, url: string) {
  if (loadedFaces.has(family)) return;
  await registerFont(family, url, 'project');
}

/** Resolve once every font a project uses can be drawn, so exports never fall back. */
export async function fontsReady(families: string[]) {
  await Promise.all([...new Set(families)].map((f) => document.fonts.load(`700 48px "${f}"`).catch(() => [])));
}

// ---- Text ---------------------------------------------------------------------

export interface TextAnim {
  /** Letter-by-letter animation in progress, if any. */
  kind: AnimKind | null;
  /** 0 = start of the in animation, 1 = settled. Out animations run 1 to 0. */
  p: number;
  loop: LoopKind;
  loopT: number;
  loopAmount: number;
  /** Fraction of characters shown, for the typewriter. */
  reveal: number;
  /** How far through the clip, 0..1, for karaoke highlighting. */
  clipP: number;
}

export const NO_TEXT_ANIM: TextAnim = { kind: null, p: 1, loop: 'none', loopT: 0, loopAmount: 0, reveal: 1, clipP: 0 };
const CHAR_LOOPS = new Set<LoopKind>(['wave', 'rainbow', 'jitter', 'bounceLetters', 'karaoke', 'shine', 'neonFlicker', 'typeLoop']);
const SCRAMBLE = 'ABCDEFGHJKLMNPQRSTUVWXYZ0123456789#%&*+=?';

/** Bumped whenever a font finishes loading, so cached text bitmaps and layouts are redrawn. */
let fontEpoch = 0;
/** Goes up whenever a font finishes loading, so anything drawn with text can be redrawn. */
export const getFontEpoch = () => fontEpoch;
interface Layout { lines: string[]; widths: number[]; chars: string[][]; offsets: Float32Array[]; charW: Float32Array[]; }
const layoutCache = new Map<string, Layout>();
if (typeof document !== 'undefined') {
  const bump = () => { fontEpoch++; layoutCache.clear(); };
  document.fonts?.addEventListener?.('loadingdone', bump);
  window.addEventListener('fl-fonts', bump);
}

function layoutLines(g: CanvasRenderingContext2D, text: string, maxW: number) {
  const out: string[] = [];
  for (const para of text.split('\n')) {
    let line = '';
    for (const word of para.split(/(\s+)/)) {
      const next = line + word;
      if (line && g.measureText(next).width > maxW) { out.push(line.trimEnd()); line = word.trimStart(); }
      else line = next;
    }
    out.push(line);
  }
  return out;
}

/**
 * Line breaks plus every character's offset, measured once per text and font. Measuring
 * prefixes keeps the font's own kerning. Characters are code points, so emoji stay whole.
 */
function measureLayout(g: CanvasRenderingContext2D, text: string, maxW: number): Layout {
  const key = `${g.font}|${g.letterSpacing}|${Math.round(maxW)}|${text}`;
  const hit = layoutCache.get(key);
  if (hit) { layoutCache.delete(key); layoutCache.set(key, hit); return hit; }
  const lines = layoutLines(g, text, maxW);
  const chars = lines.map((l) => Array.from(l));
  const offsets: Float32Array[] = [], charW: Float32Array[] = [];
  for (const cs of chars) {
    const off = new Float32Array(cs.length), cw = new Float32Array(cs.length);
    let prefix = '';
    for (let i = 0; i < cs.length; i++) {
      off[i] = i ? g.measureText(prefix).width : 0;
      cw[i] = g.measureText(cs[i]).width;
      prefix += cs[i];
    }
    offsets.push(off); charW.push(cw);
  }
  const layout = { lines, widths: lines.map((l) => g.measureText(l).width), chars, offsets, charW };
  layoutCache.set(key, layout);
  if (layoutCache.size > 300) layoutCache.delete(layoutCache.keys().next().value!);
  return layout;
}

const fontOf = (s: TextStyle, size: number) => `${s.italic ? 'italic ' : ''}${s.weight} ${size}px "${s.font}", "Segoe UI", sans-serif`;
const shown = (s: TextStyle) => (s.uppercase ? s.text.toUpperCase() : s.text);
const back = (t: number) => { const c = 1.70158; return 1 + (c + 1) * Math.pow(t - 1, 3) + c * Math.pow(t - 1, 2); };
const ease = (t: number) => 1 - Math.pow(1 - t, 3);
const elastic = (t: number) => (t <= 0 ? 0 : t >= 1 ? 1 : 1 - Math.cos(t * Math.PI * 4.5) * Math.exp(-t * 6));
const hash = (n: number) => { const x = Math.sin(n * 127.1) * 43758.5453; return x - Math.floor(x); };
const clamp01 = (v: number) => Math.min(1, Math.max(0, v));

interface Glyph { ch: string; x: number; y: number; w: number; index: number; word: number; line: number; }

/** Background shape behind the text block. */
function drawBackground(g: CanvasRenderingContext2D, s: TextStyle, x: number, y: number, w: number, h: number, k: number) {
  const r = s.bgRadius * k;
  g.fillStyle = s.bgColor;
  g.beginPath();
  switch (s.bgShape) {
    case 'pill': g.roundRect(x, y, w, h, h / 2); break;
    case 'circle': g.ellipse(x + w / 2, y + h / 2, (w / 2) * 1.16, (h / 2) * 1.5, 0, 0, Math.PI * 2); break;
    case 'underline': { const bh = Math.max(4 * k, h * 0.16); g.roundRect(x, y + h - bh, w, bh, bh / 2); break; }
    case 'bubble': {
      g.roundRect(x, y, w, h, Math.max(r, h * 0.22));
      const tw = Math.min(w * 0.2, h * 0.7);
      g.moveTo(x + w * 0.16, y + h - 1); g.lineTo(x + w * 0.12, y + h + tw * 0.75); g.lineTo(x + w * 0.16 + tw, y + h - 1); g.closePath();
      break;
    }
    case 'banner': { const n = h * 0.4; g.moveTo(x - n, y); g.lineTo(x + w + n, y); g.lineTo(x + w + n * 0.3, y + h / 2); g.lineTo(x + w + n, y + h); g.lineTo(x - n, y + h); g.lineTo(x - n * 0.3, y + h / 2); g.closePath(); break; }
    case 'arrow': { const n = h * 0.5; g.moveTo(x, y); g.lineTo(x + w, y); g.lineTo(x + w + n, y + h / 2); g.lineTo(x + w, y + h); g.lineTo(x, y + h); g.closePath(); break; }
    case 'tag': { const n = h * 0.5; g.moveTo(x - n, y + h / 2); g.lineTo(x, y); g.lineTo(x + w - r, y); g.arcTo(x + w, y, x + w, y + h, r); g.arcTo(x + w, y + h, x, y + h, r); g.lineTo(x, y + h); g.closePath(); break; }
    case 'slant': { const n = h * 0.28; g.moveTo(x + n, y); g.lineTo(x + w + n, y); g.lineTo(x + w - n, y + h); g.lineTo(x - n, y + h); g.closePath(); break; }
    case 'highlight': {
      // A marker stroke across the lower part of the words.
      const top = y + h * 0.42, bh = h * 0.5;
      g.moveTo(x - 6 * k, top + bh * 0.12); g.lineTo(x + w + 8 * k, top); g.lineTo(x + w + 3 * k, top + bh); g.lineTo(x - 3 * k, top + bh * 0.94); g.closePath();
      break;
    }
    default: g.roundRect(x, y, w, h, r);
  }
  g.fill();
}

/** Extra room a background shape needs around the padded block, as fractions of its height. */
function shapeExtra(shape: TextStyle['bgShape'], w: number, h: number) {
  switch (shape) {
    case 'circle': return { w: w * 0.2, h: h * 0.55 };
    case 'banner': case 'tag': return { w: h * 0.9, h: 0 };
    case 'arrow': return { w: h * 0.6, h: 0 };
    case 'slant': return { w: h * 0.6, h: 0 };
    case 'bubble': return { w: 0, h: h * 0.45 };
    default: return { w: 0, h: 0 };
  }
}

/** Draw a text clip into a full-canvas transparent bitmap. */
export function renderText(clip: Clip, W: number, H: number, projectH: number, anim: TextAnim = NO_TEXT_ANIM) {
  const s = clip.text as TextStyle;
  const k = H / projectH;
  const c = canvasFor(`text:${clip.id}`, W, H);
  const g = c.getContext('2d')!;
  g.clearRect(0, 0, W, H);
  const size = s.size * k;
  g.font = fontOf(s, size);
  g.textBaseline = 'alphabetic';
  g.letterSpacing = `${s.letterSpacing * k}px`;
  g.lineJoin = 'round';
  const text = shown(s);
  const L = measureLayout(g, text, W * 0.92);
  const { lines, widths } = L;
  const lh = size * s.lineHeight;
  const blockW = Math.max(1, ...widths);
  const blockH = lh * lines.length;
  const top = (H - blockH) / 2;
  const left = (W - blockW) / 2;

  if (s.bgOpacity > 0) {
    const pad = s.bgPadding * k;
    g.save();
    g.globalAlpha = s.bgOpacity * (anim.kind ? Math.min(1, anim.p * 2) : 1);
    drawBackground(g, s, left - pad, top - pad, blockW + pad * 2, blockH + pad * 2, k);
    g.restore();
  }

  // Lay out every glyph from the cached prefix widths.
  const glyphs: Glyph[] = [];
  let index = 0, word = 0;
  const lineX: number[] = [], lineY: number[] = [];
  lines.forEach((_, li) => {
    const lx = s.align === 'left' ? left : s.align === 'right' ? left + blockW - widths[li] : (W - widths[li]) / 2;
    const y = top + lh * li + (lh + size * 0.72) / 2;
    lineX.push(lx); lineY.push(y);
    const cs = L.chars[li];
    for (let i = 0; i < cs.length; i++) {
      const ch = cs[i];
      if (/\s/.test(ch)) word++;
      glyphs.push({ ch, x: lx + L.offsets[li][i], y, w: L.charW[li][i], index: index++, word, line: li });
    }
    word++;
  });
  const total = Math.max(1, glyphs.length);
  const words = Math.max(1, word);
  let reveal = anim.reveal;
  if (anim.loop === 'typeLoop' && anim.loopAmount > 0) reveal = Math.min(reveal, clamp01((anim.loopT * 0.35 % 1) * 1.35));
  const visible = reveal >= 1 ? total : Math.floor(total * reveal);

  // Gradient across the whole block, in the chosen direction.
  let grad: [number, number, number, number] | null = null;
  if (s.gradient) {
    const a = ((s.gradientAngle ?? 90) * Math.PI) / 180, dx = Math.cos(a), dy = Math.sin(a);
    const half = (Math.abs(dx) * blockW + Math.abs(dy) * blockH) / 2;
    const cx0 = W / 2, cy0 = top + blockH / 2;
    grad = [cx0 - dx * half, cy0 - dy * half, cx0 + dx * half, cy0 + dy * half];
  }
  // Each unit is drawn in its own coordinates, so the gradient is placed relative to it.
  const fillFor = (ox: number, oy: number): string | CanvasGradient => {
    if (!grad) return s.color;
    const gr = g.createLinearGradient(grad[0] - ox, grad[1] - oy, grad[2] - ox, grad[3] - oy);
    gr.addColorStop(0, s.color);
    gr.addColorStop(1, s.gradientColor);
    return gr;
  };

  const loopOn = anim.loop !== 'none' && anim.loopAmount > 0;
  const perChar = !!anim.kind || (loopOn && CHAR_LOOPS.has(anim.loop)) || s.curve !== 0 || reveal < 1;
  // Fast path: whole lines, which keeps the font's kerning exactly.
  const units: { text: string; x: number; y: number; w: number; i: number; word: number }[] = perChar
    ? glyphs.map((q) => ({ text: q.ch, x: q.x, y: q.y, w: q.w, i: q.index, word: q.word }))
    : lines.map((line, li) => ({ text: line, x: lineX[li], y: lineY[li], w: widths[li], i: 0, word: 0 }));

  const radius = s.curve !== 0 ? blockW / (Math.abs(s.curve) * Math.PI) : 0;
  const cx = W / 2;
  const sung = anim.loop === 'karaoke' ? anim.clipP * words : -1;
  const glowPulse = anim.loop === 'glowPulse' && loopOn ? (0.5 + 0.5 * Math.sin(anim.loopT * 4)) * anim.loopAmount : 0;

  for (const u of units) {
    if (perChar && u.i >= visible) continue;
    if (!u.text.trim()) continue;
    let dx = 0, dy = 0, rot = 0, sx = 1, sy = 1, alpha = 1, blur = 0, glow = 0, shine = 0;
    let ch = u.text;
    let color: string | CanvasGradient | null = null;

    if (anim.kind && perChar) {
      const stagger = (n: number, of: number) => clamp01((anim.p - (n / of) * 0.6) / 0.4);
      const q = stagger(u.i, total);
      const e = ease(q);
      switch (anim.kind) {
        case 'lettersPop': sx = sy = Math.max(0, back(q)); alpha = q; break;
        case 'lettersDrop': dy = -(1 - e) * size * 1.2; alpha = q; break;
        case 'lettersRise': dy = (1 - e) * size; alpha = q; break;
        case 'lettersFade': alpha = q; break;
        case 'lettersZoom': sx = sy = 1 + (1 - e) * 2; alpha = q; break;
        case 'lettersSpin': rot = (1 - e) * Math.PI * 1.5; sx = sy = e; break;
        case 'lettersFlip': sx = Math.cos((1 - e) * Math.PI / 2); alpha = q > 0 ? 1 : 0; break;
        case 'lettersWave': dy = Math.sin(q * Math.PI) * -size * 0.5 * (1 - q * 0.5); alpha = q; break;
        case 'wordByWord': alpha = anim.p >= u.word / words ? 1 : 0; dy = (1 - stagger(u.word, words)) * size * 0.3; break;
        case 'scramble': {
          const settled = anim.p >= (u.i + 1) / total * 0.85 + 0.1;
          if (!settled) ch = SCRAMBLE[Math.floor(hash(u.i * 13 + Math.floor(anim.p * 40)) * SCRAMBLE.length)];
          alpha = anim.p > (u.i / total) * 0.6 ? 1 : 0;
          break;
        }
        case 'wordPop': { const w = stagger(u.word, words); sx = sy = w <= 0 ? 0 : 1 + Math.sin(w * Math.PI) * 0.55; alpha = w > 0 ? 1 : 0; break; }
        case 'lettersRoll': sy = Math.max(0.02, e); dy = (1 - e) * size * 0.55; alpha = q; break;
        case 'lettersShake': dx = Math.sin(q * 46 + u.i * 2) * (1 - q) * size * 0.28; dy = Math.cos(q * 39 + u.i) * (1 - q) * size * 0.12; alpha = Math.min(1, q * 3); break;
        case 'lettersFlash': alpha = q <= 0 ? 0 : q >= 1 ? 1 : (hash(u.i * 3 + Math.floor(anim.p * 30)) > 0.45 ? 1 : 0.12); break;
        case 'lettersTumble': rot = -(1 - e) * Math.PI * 2; dx = -(1 - e) * size * 1.6; alpha = q; break;
        case 'lettersBlur': blur = (1 - e) * size * 0.18; alpha = q; break;
        case 'lettersSlide': dx = -(1 - e) * size * 2.2; alpha = q; break;
        case 'lettersElastic': sy = elastic(q); sx = 1 + (1 - Math.min(1, elastic(q))) * 0.3; alpha = Math.min(1, q * 4); break;
        case 'lettersGlow': glow = (1 - e) * size * 0.7; alpha = q; break;
        case 'lettersSwing': rot = Math.sin((1 - e) * Math.PI * 3) * (1 - e) * 0.9; alpha = q; break;
        case 'lettersSplit': {
          // Letters gather from both sides, the middle ones first.
          const fromMid = Math.abs(u.i - (total - 1) / 2) / Math.max(1, total / 2);
          const q2 = clamp01((anim.p - fromMid * 0.5) / 0.5);
          dx = (u.x + u.w / 2 - W / 2) * (1 - ease(q2)) * 1.4; alpha = q2;
          break;
        }
        case 'lettersRandom': { const q2 = clamp01((anim.p - hash(u.i * 7.3) * 0.6) / 0.4); alpha = q2; dy = (1 - ease(q2)) * size * 0.15; break; }
        case 'lettersSqueeze': sx = Math.max(0.01, e); alpha = q; break;
      }
    }
    if (perChar && loopOn) {
      const t = anim.loopT, a = anim.loopAmount;
      switch (anim.loop) {
        case 'wave': dy += Math.sin(t * 5 - u.i * 0.6) * size * 0.18 * a; break;
        case 'bounceLetters': dy -= Math.abs(Math.sin(t * 4 - u.i * 0.4)) * size * 0.25 * a; break;
        case 'jitter': dx += (hash(u.i + Math.floor(t * 12)) - 0.5) * size * 0.08 * a; dy += (hash(u.i * 7 + Math.floor(t * 12)) - 0.5) * size * 0.08 * a; break;
        case 'rainbow': color = `hsl(${(u.i * 24 + t * 160) % 360} 90% 62%)`; break;
        case 'karaoke':
          if (u.word < sung) {
            color = s.highlightColor;
            // The word being sung right now pops up a little.
            if (u.word >= Math.floor(sung)) { const w = sung - Math.floor(sung); sx = sy = 1 + Math.sin(Math.min(1, w * 3) * Math.PI) * 0.12 * a; }
          }
          break;
        case 'shine': { const sweep = ((t * 0.6) % 1.4) * (total + 8) - 4; shine = Math.max(0, 1 - Math.abs(u.i - sweep) / 3) * a; break; }
        case 'neonFlicker': if (hash(u.i * 7.1 + Math.floor(t * 14)) > 1 - 0.18 * a) alpha *= 0.2; break;
      }
    }
    if (alpha <= 0.001) continue;

    // Position, then bend along the arc when curved.
    let px = u.x + u.w / 2, py = u.y;
    if (radius) {
      const sign = Math.sign(s.curve);
      const a = (px - cx) / radius;
      const cyArc = py + sign * radius;
      px = cx + Math.sin(a) * radius;
      py = cyArc - sign * Math.cos(a) * radius;
      rot += a * sign;
    }
    g.save();
    g.globalAlpha = alpha;
    if (blur > 0.3) g.filter = `blur(${blur.toFixed(1)}px)`;
    g.translate(px + dx, py + dy - size * 0.36);
    g.rotate(rot);
    g.scale(sx, sy);
    g.translate(-u.w / 2, size * 0.36);
    const fill = color ?? fillFor(u.x, u.y);
    if (s.extrudeDepth > 0) {
      g.fillStyle = s.extrudeColor;
      const steps = Math.ceil(s.extrudeDepth * k);
      for (let i = steps; i > 0; i--) g.fillText(ch, i * 0.7, i * 0.9);
    }
    const extraGlow = glow + glowPulse * size * 0.5;
    if (s.shadowBlur > 0 || s.shadowX || s.shadowY || extraGlow > 0) {
      g.shadowColor = s.shadowBlur > 0 || s.shadowX || s.shadowY ? s.shadowColor : (typeof fill === 'string' ? fill : s.color);
      g.shadowBlur = s.shadowBlur * k + extraGlow;
      g.shadowOffsetX = s.shadowX * k; g.shadowOffsetY = s.shadowY * k;
    }
    if (s.stroke2Width > 0) {
      g.strokeStyle = s.stroke2Color; g.lineWidth = (s.strokeWidth + s.stroke2Width) * k * 2;
      g.strokeText(ch, 0, 0);
      g.shadowColor = 'transparent';
    }
    if (s.strokeWidth > 0) {
      g.strokeStyle = s.strokeColor; g.lineWidth = s.strokeWidth * k * 2;
      g.strokeText(ch, 0, 0);
      g.shadowColor = 'transparent';
    }
    if (s.hollow) {
      // Outline-only text: with no stroke set, the text colour becomes the outline.
      if (s.strokeWidth <= 0) { g.strokeStyle = fill; g.lineWidth = Math.max(2 * k, size * 0.035); g.strokeText(ch, 0, 0); }
    } else {
      g.fillStyle = fill;
      g.fillText(ch, 0, 0);
    }
    g.shadowColor = 'transparent';
    if (shine > 0.01) { g.globalAlpha = alpha * shine * 0.85; g.fillStyle = '#ffffff'; g.fillText(ch, 0, 0); g.globalAlpha = alpha; }
    if (s.underline && !radius) { g.fillStyle = typeof fill === 'string' ? fill : s.color; g.fillRect(0, size * 0.1, u.w, Math.max(1, size * 0.06)); }
    g.restore();
  }
  return c;
}

export function textCacheKey(clip: Clip, W: number, H: number, anim: TextAnim) {
  const loopKey = anim.loop !== 'none' && (CHAR_LOOPS.has(anim.loop) || anim.loop === 'glowPulse') ? Math.round(anim.loopT * 30) : 0;
  const sungKey = anim.loop === 'karaoke' ? Math.round(anim.clipP * 400) : 0;
  return `${fontEpoch}|${JSON.stringify(clip.text)}|${W}x${H}|${anim.kind}|${anim.p.toFixed(3)}|${anim.loop}|${loopKey}|${sungKey}|${anim.loopAmount}|${anim.reveal.toFixed(3)}`;
}

let measurer: CanvasRenderingContext2D | null = null;

/** Size of the visible text block in project pixels, for the selection box and click testing. */
export function textBounds(s: TextStyle, projectW: number) {
  measurer ??= document.createElement('canvas').getContext('2d')!;
  const g = measurer;
  g.font = fontOf(s, s.size);
  g.letterSpacing = `${s.letterSpacing}px`;
  const L = measureLayout(g, shown(s), projectW * 0.92);
  const pad = s.bgOpacity > 0 ? s.bgPadding * 2 : 0;
  const outline = (s.strokeWidth + s.stroke2Width) * 2 + s.extrudeDepth;
  let w = Math.max(s.size, ...L.widths) + pad + outline;
  let h = s.size * s.lineHeight * L.lines.length + pad + outline;
  if (s.bgOpacity > 0) { const extra = shapeExtra(s.bgShape, w, h); w += extra.w; h += extra.h; }
  // A curve lifts the ends of the line, so the box grows to hold the arc.
  const arc = s.curve !== 0 ? w * Math.abs(s.curve) * 0.32 : 0;
  return { w, h: h + arc };
}
