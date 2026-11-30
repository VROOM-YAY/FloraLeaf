// Draws motion graphics scenes. Every frame is worked out from the time alone, with no state
// carried between frames, so scrubbing, preview and export always agree.
import type {
  Clip, MotionEase, MotionLayer, MotionMove, MotionOrder, MotionScene, MotionShape, MotionShapeKind, MotionTarget, MotionWaveForm,
} from '../model/types';
import { evalKeyframes, setPath } from '../model/time';
import { getFontEpoch } from './text';

const TAU = Math.PI * 2;
const MAX_COPIES = 4000;
const clamp01 = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : v);
const fract = (v: number) => v - Math.floor(v);
const mod = (v: number, m: number) => v - Math.floor(v / m) * m;
const smoothstep = (a: number, b: number, v: number) => { const t = clamp01((v - a) / (b - a)); return t * t * (3 - 2 * t); };
const hash2 = (a: number, b: number) => fract(Math.sin(a * 127.1 + b * 311.7) * 43758.5453);
const hash3 = (a: number, b: number, c: number) => fract(Math.sin(a * 127.1 + b * 311.7 + c * 74.7) * 43758.5453);
function hashString(s: string) { let h = 7; for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) % 65521; return h; }

/** Smooth noise in -1..1. */
function noise3(x: number, y: number, z: number) {
  const xi = Math.floor(x), yi = Math.floor(y), zi = Math.floor(z);
  const fx = x - xi, fy = y - yi, fz = z - zi;
  const u = fx * fx * (3 - 2 * fx), v = fy * fy * (3 - 2 * fy), w = fz * fz * (3 - 2 * fz);
  const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
  const c = (i: number, j: number, k: number) => hash3(xi + i, yi + j, zi + k);
  const n = lerp(
    lerp(lerp(c(0, 0, 0), c(1, 0, 0), u), lerp(c(0, 1, 0), c(1, 1, 0), u), v),
    lerp(lerp(c(0, 0, 1), c(1, 0, 1), u), lerp(c(0, 1, 1), c(1, 1, 1), u), v), w);
  return Math.max(-1, Math.min(1, (n * 2 - 1) * 1.5));
}

function ease(kind: MotionEase, p: number) {
  if (p <= 0) return 0;
  if (p >= 1) return 1;
  switch (kind) {
    case 'linear': return p;
    case 'smooth': return 1 - Math.pow(1 - p, 3);
    case 'snappy': return 1 - Math.pow(1 - p, 5);
    case 'overshoot': { const c = 1.9; return 1 + (c + 1) * Math.pow(p - 1, 3) + c * Math.pow(p - 1, 2); }
    case 'elastic': return 1 - Math.cos(p * Math.PI * 4.5) * Math.exp(-p * 6);
    case 'bounce': {
      const n = 7.5625, d = 2.75;
      if (p < 1 / d) return n * p * p;
      if (p < 2 / d) { const q = p - 1.5 / d; return n * q * q + 0.75; }
      if (p < 2.5 / d) { const q = p - 2.25 / d; return n * q * q + 0.9375; }
      const q = p - 2.625 / d; return n * q * q + 0.984375;
    }
  }
}

function waveValue(form: MotionWaveForm, phase: number) {
  const f = fract(phase);
  switch (form) {
    case 'sine': return Math.sin(f * TAU);
    case 'zigzag': return 1 - 4 * Math.abs(f - 0.5);
    // A quick swell and a slow decay, starting and ending at rest so it can loop.
    case 'pulse': return 2 * smoothstep(0, 0.1, f) * Math.exp(-Math.max(0, f - 0.1) * 7) - 1;
    case 'rise': return 2 * f - 1;
    case 'fall': return 1 - 2 * f;
  }
}

// ---- Geometry -------------------------------------------------------------------------------

/** One outline in unit space. Height is 1, width is the shape's stretch. */
interface Geo {
  key: string;
  path: Path2D;
  /** Main outline as x,y pairs. */
  pts: number[];
  closed: boolean;
  cum: number[];
  total: number;
  sampled?: number[];
}

function chartValues(s: string) {
  const out = s.split(/[,;\s]+/).map(Number).filter((n) => Number.isFinite(n));
  return out.length ? out.slice(0, 64) : [1];
}

function arcPoints(out: number[], cx: number, cy: number, rx: number, ry: number, a0: number, a1: number, steps: number) {
  for (let i = 0; i <= steps; i++) { const a = a0 + ((a1 - a0) * i) / steps; out.push(cx + Math.cos(a) * rx, cy + Math.sin(a) * ry); }
}

function outlines(shape: MotionShape, kind: MotionShapeKind): { contours: number[][]; closed: boolean } {
  const st = Math.max(0.02, shape.stretch);
  switch (kind) {
    case 'circle': { const p: number[] = []; for (let i = 0; i < 72; i++) { const a = (i / 72) * TAU - Math.PI / 2; p.push(Math.cos(a) * st * 0.5, Math.sin(a) * 0.5); } return { contours: [p], closed: true }; }
    case 'polygon': { const n = Math.max(3, Math.round(shape.sides)); const p: number[] = []; for (let i = 0; i < n; i++) { const a = (i / n) * TAU - Math.PI / 2; p.push(Math.cos(a) * st * 0.5, Math.sin(a) * 0.5); } return { contours: [p], closed: true }; }
    case 'star': {
      const n = Math.max(3, Math.round(shape.sides)); const p: number[] = [];
      for (let i = 0; i < n * 2; i++) { const a = (i / (n * 2)) * TAU - Math.PI / 2; const r = i % 2 ? 0.5 * clamp01(shape.inner) : 0.5; p.push(Math.cos(a) * r * st, Math.sin(a) * r); }
      return { contours: [p], closed: true };
    }
    case 'ring': {
      const a: number[] = [], b: number[] = [], inner = clamp01(shape.inner);
      for (let i = 0; i < 72; i++) { const t = (i / 72) * TAU - Math.PI / 2; a.push(Math.cos(t) * st * 0.5, Math.sin(t) * 0.5); b.push(Math.cos(t) * st * 0.5 * inner, Math.sin(t) * 0.5 * inner); }
      return { contours: [a, b], closed: true };
    }
    case 'arc': {
      const sweep = Math.max(0.01, Math.min(1, shape.inner)) * TAU; const p: number[] = [];
      arcPoints(p, 0, 0, st * 0.5, 0.5, -Math.PI / 2 - sweep / 2, -Math.PI / 2 + sweep / 2, 72);
      return { contours: [p], closed: false };
    }
    case 'line': return { contours: [[-st / 2, 0, st / 2, 0]], closed: false };
    case 'heart': {
      const p: number[] = [];
      for (let i = 0; i < 96; i++) {
        const t = (i / 96) * TAU;
        p.push((16 * Math.pow(Math.sin(t), 3) * st) / 34, (-(13 * Math.cos(t) - 5 * Math.cos(2 * t) - 2 * Math.cos(3 * t) - Math.cos(4 * t)) - 2) / 34);
      }
      return { contours: [p], closed: true };
    }
    case 'cross': {
      const h = clamp01(shape.inner) * 0.5, w = 0.5;
      return { contours: [[-h, -w, h, -w, h, -h, w, -h, w, h, h, h, h, w, -h, w, -h, h, -w, h, -w, -h, -h, -h].map((v, i) => (i % 2 ? v : v * st))], closed: true };
    }
    case 'arrow': {
      const t = clamp01(shape.inner) * 0.5, l = st / 2, head = Math.min(st * 0.55, 0.6);
      return { contours: [[-l, -t, l - head, -t, l - head, -0.5, l, 0, l - head, 0.5, l - head, t, -l, t]], closed: true };
    }
    case 'trend': {
      const vals = chartValues(shape.values), max = Math.max(...vals), min = Math.min(...vals, 0), range = Math.max(1e-6, max - min), p: number[] = [];
      vals.forEach((v, i) => p.push((vals.length > 1 ? i / (vals.length - 1) - 0.5 : 0) * st, 0.5 - (v - min) / range));
      return { contours: [p.length > 2 ? p : [...p, p[0] + 0.01, p[1]]], closed: false };
    }
    case 'rect':
    default: {
      const w = st / 2, h = 0.5, r = clamp01(shape.round) * Math.min(w, h);
      if (r < 1e-3) return { contours: [[-w, -h, w, -h, w, h, -w, h]], closed: true };
      const p: number[] = [], q = Math.PI / 2;
      arcPoints(p, w - r, -h + r, r, r, -q, 0, 10);
      arcPoints(p, w - r, h - r, r, r, 0, q, 10);
      arcPoints(p, -w + r, h - r, r, r, q, 2 * q, 10);
      arcPoints(p, -w + r, -h + r, r, r, 2 * q, 3 * q, 10);
      return { contours: [p], closed: true };
    }
  }
}

function trace(path: Path2D, pts: number[], closed: boolean) {
  path.moveTo(pts[0], pts[1]);
  for (let i = 2; i < pts.length; i += 2) path.lineTo(pts[i], pts[i + 1]);
  if (closed) path.closePath();
}

const geoCache = new Map<string, Geo>();
function geometry(shape: MotionShape, kind: MotionShapeKind): Geo {
  const key = `${kind}|${shape.stretch.toFixed(4)}|${shape.round.toFixed(3)}|${Math.round(shape.sides)}|${shape.inner.toFixed(3)}|${kind === 'trend' ? shape.values : ''}`;
  let g = geoCache.get(key);
  if (g) return g;
  const { contours, closed } = outlines(shape, kind);
  const path = new Path2D();
  for (const c of contours) trace(path, c, closed);
  const pts = contours[0];
  const walk = closed ? [...pts, pts[0], pts[1]] : pts;
  const cum = [0];
  for (let i = 2; i < walk.length; i += 2) cum.push(cum[cum.length - 1] + Math.hypot(walk[i] - walk[i - 2], walk[i + 1] - walk[i - 1]));
  g = { key, path, pts: walk, closed, cum, total: Math.max(1e-6, cum[cum.length - 1]) };
  if (geoCache.size > 400) geoCache.clear();
  geoCache.set(key, g);
  return g;
}

/** The part of an outline between two fractions of its length. */
function trimmedPath(g: Geo, from: number, to: number) {
  const path = new Path2D();
  const a = clamp01(from) * g.total, b = clamp01(to) * g.total;
  if (b <= a) return path;
  let started = false;
  for (let i = 0; i < g.cum.length - 1; i++) {
    const s = g.cum[i], e = g.cum[i + 1];
    if (e < a || s > b || e <= s) continue;
    const at = (d: number): [number, number] => { const u = clamp01((d - s) / (e - s)); return [g.pts[i * 2] + (g.pts[i * 2 + 2] - g.pts[i * 2]) * u, g.pts[i * 2 + 1] + (g.pts[i * 2 + 3] - g.pts[i * 2 + 1]) * u]; };
    if (!started) { const [x, y] = at(Math.max(a, s)); path.moveTo(x, y); started = true; }
    const [x, y] = at(Math.min(b, e));
    path.lineTo(x, y);
  }
  return path;
}

const MORPH_POINTS = 120;
/** The outline resampled evenly, starting from its topmost point so morphs do not twist. */
function sampled(g: Geo) {
  if (g.sampled) return g.sampled;
  let top = 0;
  for (let i = 0; i < g.cum.length; i++) if (g.pts[i * 2 + 1] < g.pts[top * 2 + 1] - 1e-6) top = i;
  const out: number[] = [], offset = g.closed ? g.cum[top] : 0;
  let seg = 0;
  for (let k = 0; k < MORPH_POINTS; k++) {
    const d = g.closed ? mod(offset + (k / MORPH_POINTS) * g.total, g.total) : (k / (MORPH_POINTS - 1)) * g.total;
    if (d < g.cum[seg]) seg = 0;
    while (seg < g.cum.length - 2 && g.cum[seg + 1] < d) seg++;
    const u = clamp01((d - g.cum[seg]) / Math.max(1e-9, g.cum[seg + 1] - g.cum[seg]));
    out.push(g.pts[seg * 2] + (g.pts[seg * 2 + 2] - g.pts[seg * 2]) * u, g.pts[seg * 2 + 1] + (g.pts[seg * 2 + 3] - g.pts[seg * 2 + 1]) * u);
  }
  g.sampled = out;
  return out;
}

const morphCache = new Map<string, Path2D>();
function morphPath(a: Geo, b: Geo, m: number) {
  const q = Math.round(clamp01(m) * 48);
  const key = `${a.key}>${b.key}:${q}`;
  let p = morphCache.get(key);
  if (p) return p;
  const A = sampled(a), B = sampled(b), t = q / 48, pts = A.map((v, i) => v + (B[i] - v) * t);
  p = new Path2D();
  trace(p, pts, a.closed && b.closed);
  if (morphCache.size > 600) morphCache.clear();
  morphCache.set(key, p);
  return p;
}

// ---- Layout ---------------------------------------------------------------------------------

interface Item {
  x: number; y: number; rot: number;
  /** Width and height, for text and charts. */
  w: number; h: number;
  str?: string;
  /** Text drawn together as one piece. */
  lines?: { str: string; x: number; y: number }[];
  value?: number;
  a0?: number; a1?: number;
}

interface Env { W: number; H: number; S: number; hw: number; hh: number; end: number; loop: number; seed: number; }

let measurer: CanvasRenderingContext2D | null = null;
const fontString = (s: MotionShape, px: number) => `${s.italic ? 'italic ' : ''}${s.weight} ${px}px "${s.font}", "Segoe UI", sans-serif`;

function measureWith(shape: MotionShape) {
  measurer ??= document.createElement('canvas').getContext('2d')!;
  measurer.font = fontString(shape, shape.size);
  measurer.letterSpacing = `${shape.tracking}px`;
  return measurer;
}

const textCache = new Map<string, Item[]>();
function textItems(shape: MotionShape): Item[] {
  const key = `${getFontEpoch()}|${shape.text}|${shape.font}|${shape.weight}|${shape.italic}|${shape.size}|${shape.tracking}|${shape.split}|${shape.align}`;
  const hit = textCache.get(key);
  if (hit) return hit;
  const g = measureWith(shape);
  const lines = shape.text.split('\n');
  const lineH = shape.size * 1.2;
  const items: Item[] = [];
  const widths = lines.map((l) => g.measureText(l).width);
  const widest = Math.max(1, ...widths);
  const whole: { str: string; x: number; y: number }[] = [];
  lines.forEach((line, li) => {
    const y = (li - (lines.length - 1) / 2) * lineH;
    const w = widths[li];
    const left = shape.align === 'left' ? -widest / 2 : shape.align === 'right' ? widest / 2 - w : -w / 2;
    if (shape.split === 'whole') { if (line) whole.push({ str: line, x: left + w / 2, y }); return; }
    if (shape.split === 'lines') { if (line) items.push({ x: left + w / 2, y, rot: 0, w, h: lineH, str: line }); return; }
    if (shape.split === 'words') {
      for (const m of line.matchAll(/\S+/g)) {
        const before = g.measureText(line.slice(0, m.index)).width, ww = g.measureText(m[0]).width;
        items.push({ x: left + before + ww / 2, y, rot: 0, w: ww, h: lineH, str: m[0] });
      }
      return;
    }
    const chars = [...line];
    let prefix = '';
    for (const ch of chars) {
      if (ch.trim()) {
        const before = g.measureText(prefix).width, cw = g.measureText(ch).width;
        items.push({ x: left + before + cw / 2, y, rot: 0, w: cw, h: lineH, str: ch });
      }
      prefix += ch;
    }
  });
  if (shape.split === 'whole' && whole.length) items.push({ x: 0, y: 0, rot: 0, w: widest, h: lineH * lines.length, lines: whole });
  if (textCache.size > 200) textCache.clear();
  textCache.set(key, items);
  return items;
}

function chartItems(shape: MotionShape): Item[] {
  const vals = chartValues(shape.values);
  if (shape.kind === 'bars') {
    const max = Math.max(1e-6, ...vals.map(Math.abs)), width = shape.size * shape.stretch, step = width / vals.length, barW = step * (1 - Math.min(0.9, shape.gap));
    return vals.map((v, i) => ({ x: (i + 0.5) * step - width / 2, y: shape.size / 2, rot: 0, w: barW, h: (Math.abs(v) / max) * shape.size, value: v }));
  }
  const total = Math.max(1e-6, vals.reduce((a, b) => a + Math.abs(b), 0));
  let at = -Math.PI / 2;
  return vals.map((v) => { const a0 = at; at += (Math.abs(v) / total) * TAU; return { x: 0, y: 0, rot: 0, w: shape.size, h: shape.size, value: v, a0, a1: at }; });
}

function patternItems(layer: MotionLayer, env: Env, hash: number): Item[] {
  const p = layer.pattern, out: Item[] = [];
  const add = (x: number, y: number, rot = 0) => out.push({ x, y, rot, w: 0, h: 0 });
  let n = Math.max(1, Math.min(MAX_COPIES, Math.floor(p.count)));
  const u = (i: number) => (n > 1 ? i / (n - 1) : 0.5);
  switch (p.kind) {
    case 'single': add(0, 0); break;
    case 'stack': for (let i = 0; i < n; i++) add(0, 0); break;
    case 'line': for (let i = 0; i < n; i++) add((u(i) - 0.5) * p.spread, 0); break;
    case 'grid': case 'hex': {
      const gap = Math.max(4, p.gap), rowH = p.kind === 'hex' ? gap * 0.866 : gap;
      let cols = Math.max(1, Math.floor(p.cols)), rows = Math.max(1, Math.floor(p.rows));
      if (p.fill) {
        // Reach past the corners so a turned grid still covers the frame.
        const reach = p.angle ? Math.hypot(env.hw, env.hh) : 0;
        cols = Math.ceil(((reach || env.hw) * 2) / gap) + 2;
        rows = Math.ceil(((reach || env.hh) * 2) / rowH) + 2;
        while (cols * rows > MAX_COPIES) { cols = Math.max(1, cols - 1); rows = Math.max(1, rows - 1); }
      }
      for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
        add((c - (cols - 1) / 2 + (p.kind === 'hex' && r % 2 ? 0.5 : 0)) * gap, (r - (rows - 1) / 2) * rowH);
      }
      break;
    }
    case 'circle': {
      const full = p.sweep >= 359.5, sweep = (p.sweep * Math.PI) / 180, start = -Math.PI / 2 - (full ? 0 : sweep / 2);
      for (let i = 0; i < n; i++) {
        const a = start + (full ? i / n : u(i)) * sweep;
        add(Math.cos(a) * p.radius, Math.sin(a) * p.radius, p.follow ? a + Math.PI / 2 : 0);
      }
      break;
    }
    case 'spiral': {
      const golden = Math.PI * (3 - Math.sqrt(5));
      for (let i = 0; i < n; i++) { const a = i * golden; const r = p.radius * Math.sqrt((i + 0.5) / n); add(Math.cos(a) * r, Math.sin(a) * r, p.follow ? a : 0); }
      break;
    }
    case 'scatter': {
      const w = p.fill ? env.hw * 2 + 120 : p.spread, h = p.fill ? env.hh * 2 + 120 : p.spreadY;
      for (let i = 0; i < n; i++) add((hash3(i, hash, env.seed) - 0.5) * w, (hash3(i + 311, hash, env.seed + 17) - 0.5) * h);
      break;
    }
    case 'rose': {
      const k = Math.max(1, Math.round(p.petals));
      for (let i = 0; i < n; i++) { const a = (i / n) * TAU; const r = p.radius * Math.cos(k * a); add(Math.cos(a) * r, Math.sin(a) * r, p.follow ? a : 0); }
      break;
    }
    case 'wave': {
      const k = p.petals * 0.5;
      for (let i = 0; i < n; i++) {
        const q = u(i), x = (q - 0.5) * p.spread, y = Math.sin(q * TAU * k) * p.radius * 0.5;
        const slope = (Math.cos(q * TAU * k) * p.radius * 0.5 * TAU * k) / Math.max(1, p.spread);
        add(x, y, p.follow ? Math.atan(slope) : 0);
      }
      break;
    }
    case 'heart':
      for (let i = 0; i < n; i++) {
        const t = (i / n) * TAU, q = p.radius / 16;
        add(16 * Math.pow(Math.sin(t), 3) * q, -(13 * Math.cos(t) - 5 * Math.cos(2 * t) - 2 * Math.cos(3 * t) - Math.cos(4 * t)) * q);
      }
      break;
    case 'infinity':
      for (let i = 0; i < n; i++) {
        const t = (i / n) * TAU, d = 1 + Math.sin(t) * Math.sin(t);
        add((p.radius * 1.6 * Math.cos(t)) / d, (p.radius * 1.6 * Math.sin(t) * Math.cos(t)) / d);
      }
      break;
  }
  n = out.length;
  if (p.angle) {
    const a = (p.angle * Math.PI) / 180, c = Math.cos(a), s = Math.sin(a);
    for (const it of out) { const x = it.x; it.x = x * c - it.y * s; it.y = x * s + it.y * c; it.rot += a; }
  }
  return out;
}

function layoutLayer(layer: MotionLayer, env: Env, hash: number): Item[] {
  const k = layer.shape.kind;
  if (k === 'text') return textItems(layer.shape);
  if (k === 'number') return [{ x: 0, y: 0, rot: 0, w: layer.shape.size * 3, h: layer.shape.size * 1.2 }];
  if (k === 'bars' || k === 'pie') return chartItems(layer.shape);
  if (k === 'trend') return [{ x: 0, y: 0, rot: 0, w: 0, h: 0 }];
  return patternItems(layer, env, hash);
}

// ---- Moves ----------------------------------------------------------------------------------

interface Inst { x: number; y: number; rot: number; sx: number; sy: number; alpha: number; hue: number; trim: number; trim0: number; morph: number; }

function orderValues(order: MotionOrder, items: Item[], hash: number) {
  const n = items.length, out = new Float32Array(n);
  if (n === 1) return out;
  let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity, far = 1e-6;
  if (order === 'left' || order === 'right' || order === 'top' || order === 'bottom' || order === 'centre') {
    for (const it of items) { minX = Math.min(minX, it.x); maxX = Math.max(maxX, it.x); minY = Math.min(minY, it.y); maxY = Math.max(maxY, it.y); far = Math.max(far, Math.hypot(it.x, it.y)); }
  }
  const dx = Math.max(1e-6, maxX - minX), dy = Math.max(1e-6, maxY - minY);
  for (let i = 0; i < n; i++) {
    const u = i / (n - 1), it = items[i];
    switch (order) {
      case 'first': out[i] = u; break;
      case 'last': out[i] = 1 - u; break;
      case 'middle': out[i] = Math.abs(2 * u - 1); break;
      case 'edges': out[i] = 1 - Math.abs(2 * u - 1); break;
      case 'random': out[i] = hash2(i + 0.5, hash); break;
      case 'left': out[i] = (it.x - minX) / dx; break;
      case 'right': out[i] = (maxX - it.x) / dx; break;
      case 'top': out[i] = (it.y - minY) / dy; break;
      case 'bottom': out[i] = (maxY - it.y) / dy; break;
      case 'centre': out[i] = Math.hypot(it.x, it.y) / far; break;
    }
  }
  return out;
}

function outwardOf(inst: Inst): [number, number] {
  const d = Math.hypot(inst.x, inst.y);
  return d < 1e-3 ? [0, -1] : [inst.x / d, inst.y / d];
}

/** `off` is 0 at rest and 1 at the far end of an in or out move. */
function applyOff(inst: Inst, target: MotionTarget, off: number, amount: number, exit: boolean) {
  const v = off * amount;
  switch (target) {
    case 'size': { const k = Math.max(0, 1 - v); inst.sx *= k; inst.sy *= k; break; }
    case 'width': inst.sx *= Math.max(0, 1 - v); break;
    case 'height': inst.sy *= Math.max(0, 1 - v); break;
    case 'moveX': inst.x += v * 400; break;
    case 'moveY': inst.y += v * 400; break;
    case 'outward': { const [ox, oy] = outwardOf(inst); inst.x += ox * v * 400; inst.y += oy * v * 400; break; }
    case 'rotate': inst.rot += v * Math.PI; break;
    case 'opacity': inst.alpha *= clamp01(1 - v); break;
    case 'hue': inst.hue += v * 180; break;
    case 'draw': if (exit) inst.trim0 = Math.max(inst.trim0, clamp01(v)); else inst.trim = Math.min(inst.trim, clamp01(1 - v)); break;
    case 'morph': inst.morph += v; break;
  }
}

/** `w` swings between -1 and 1. */
function applySwing(inst: Inst, target: MotionTarget, w: number, amount: number) {
  const dim = 1 - amount * (0.5 - 0.5 * w);
  switch (target) {
    case 'size': { const k = Math.max(0, 1 + w * amount); inst.sx *= k; inst.sy *= k; break; }
    case 'width': inst.sx *= Math.max(0, 1 + w * amount); break;
    case 'height': inst.sy *= Math.max(0, 1 + w * amount); break;
    case 'moveX': inst.x += w * amount * 300; break;
    case 'moveY': inst.y += w * amount * 300; break;
    case 'outward': { const [ox, oy] = outwardOf(inst); inst.x += ox * w * amount * 300; inst.y += oy * w * amount * 300; break; }
    case 'rotate': inst.rot += w * amount * Math.PI; break;
    case 'opacity': inst.alpha *= clamp01(dim); break;
    case 'hue': inst.hue += w * amount * 180; break;
    case 'draw': inst.trim = Math.min(inst.trim, clamp01(dim)); break;
    case 'morph': inst.morph += amount * (0.5 + 0.5 * w); break;
  }
}

/** `f` is 1 inside the spotlight and 0 outside it. */
function applyFocus(inst: Inst, target: MotionTarget, f: number, amount: number) {
  switch (target) {
    case 'size': { const k = Math.max(0, 1 + f * amount); inst.sx *= k; inst.sy *= k; break; }
    case 'width': inst.sx *= Math.max(0, 1 + f * amount); break;
    case 'height': inst.sy *= Math.max(0, 1 + f * amount); break;
    case 'moveX': inst.x += f * amount * 300; break;
    case 'moveY': inst.y += f * amount * 300; break;
    case 'outward': { const [ox, oy] = outwardOf(inst); inst.x += ox * f * amount * 300; inst.y += oy * f * amount * 300; break; }
    case 'rotate': inst.rot += f * amount * Math.PI; break;
    case 'opacity': inst.alpha *= clamp01(1 - amount * (1 - f)); break;
    case 'hue': inst.hue += f * amount * 180; break;
    case 'draw': inst.trim = Math.min(inst.trim, clamp01(1 - amount * (1 - f))); break;
    case 'morph': inst.morph += f * amount; break;
  }
}

/** A repeating speed, snapped to whole cycles when the scene loops so the end meets the start. */
function cyclesPerSecond(speed: number, loop: number) {
  if (loop <= 0 || Math.abs(speed) < 1e-4) return speed;
  const whole = Math.round(speed * loop);
  return (whole === 0 ? Math.sign(speed) : whole) / loop;
}

function applyMove(move: MotionMove, items: Item[], insts: Inst[], t: number, layer: MotionLayer, env: Env, hash: number) {
  const order = orderValues(move.order, items, hash);
  const loop = env.loop;
  const cycles = cyclesPerSecond(move.speed, loop);
  const time = Math.max(0.001, move.time);
  for (let i = 0; i < insts.length; i++) {
    const inst = insts[i], o = order[i];
    switch (move.kind) {
      case 'reveal': {
        const p = (t - move.delay - o * move.stagger) / time;
        applyOff(inst, move.target, 1 - ease(move.ease, p), move.amount, false);
        break;
      }
      case 'exit': {
        const end = loop > 0 ? loop : env.end;
        const finish = end - move.delay - (1 - o) * move.stagger;
        const p = clamp01(1 - (finish - t) / time);
        applyOff(inst, move.target, 1 - ease(move.ease, 1 - p), move.amount, true);
        break;
      }
      case 'wave':
        applySwing(inst, move.target, waveValue(move.form, t * cycles - o * move.stagger), move.amount);
        break;
      case 'wiggle': {
        const z = move.stagger > 0 ? o * move.stagger * 3 : hash2(i + 0.5, hash + 3) * 57;
        let w: number;
        if (loop > 0) {
          // A circle through the noise field comes back to where it began.
          const a = (TAU * t) / loop, r = Math.max(0.25, (Math.abs(move.speed) * loop) / TAU);
          w = noise3(Math.cos(a) * r + 31.4, Math.sin(a) * r + 17.2, z);
        } else w = noise3(t * move.speed + 31.4, 17.2, z);
        applySwing(inst, move.target, w, move.amount);
        break;
      }
      case 'spin': inst.rot += (t * cycles - o * move.stagger) * TAU; break;
      case 'orbit': {
        const a = (t * cycles - o * move.stagger) * TAU, c = Math.cos(a), s = Math.sin(a), x = inst.x;
        inst.x = x * c - inst.y * s; inst.y = x * s + inst.y * c;
        if (layer.pattern.follow) inst.rot += a;
        break;
      }
      case 'drift': {
        const margin = (layer.shape.size * Math.max(1, Math.abs(layer.shape.stretch))) / 2 + 40;
        const bw = (env.hw + margin) * 2, bh = (env.hh + margin) * 2;
        const pace = move.speed * 200 * (1 + (hash2(i + 0.5, hash + 9) - 0.5) * 2 * move.stagger);
        const a = (move.angle * Math.PI) / 180;
        let dx: number, dy: number;
        if (loop > 0) {
          // Each copy crosses the frame a whole number of times per loop.
          let kx = Math.round((Math.cos(a) * pace * loop) / bw), ky = Math.round((Math.sin(a) * pace * loop) / bh);
          if (!kx && !ky && pace) { if (Math.abs(Math.cos(a)) > Math.abs(Math.sin(a))) kx = Math.sign(Math.cos(a)); else ky = Math.sign(Math.sin(a)); }
          dx = (kx * bw * t) / loop; dy = (ky * bh * t) / loop;
        } else { dx = Math.cos(a) * pace * t; dy = Math.sin(a) * pace * t; }
        const ax = inst.x + layer.x + dx + bw / 2, ay = inst.y + layer.y + dy + bh / 2;
        inst.x = mod(ax, bw) - bw / 2 - layer.x;
        inst.y = mod(ay, bh) - bh / 2 - layer.y;
        break;
      }
      case 'vary':
        applySwing(inst, move.target, move.order === 'random' ? 2 * hash2(i + 0.5, hash + 5) - 1 : 2 * o - 1, move.amount);
        break;
      case 'spotlight': {
        const q = t * cycles, reach = Math.max(1, move.radius);
        let fx = 0, fy = 0, r = reach;
        if (move.focus === 'orbit') { const R = Math.min(env.hw, env.hh) * 0.6; fx = Math.cos(q * TAU) * R; fy = Math.sin(q * TAU) * R; }
        else if (move.focus === 'sweepX') fx = (fract(q) * 2 - 1) * (env.hw + reach);
        else if (move.focus === 'sweepY') fy = (fract(q) * 2 - 1) * (env.hh + reach);
        else if (move.focus === 'breathe') r = reach * (0.55 + 0.45 * Math.sin(q * TAU));
        applyFocus(inst, move.target, 1 - smoothstep(0, Math.max(1, r), Math.hypot(inst.x + layer.x - fx, inst.y + layer.y - fy)), move.amount);
        break;
      }
    }
  }
}

// ---- Colour ---------------------------------------------------------------------------------

type Rgb = [number, number, number];
const rgbCache = new Map<string, Rgb>();
function parseHex(hex: string): Rgb {
  let c = rgbCache.get(hex);
  if (c) return c;
  const h = hex.replace('#', '');
  const n = parseInt(h.length === 3 ? h.split('').map((x) => x + x).join('') : h, 16) || 0;
  c = [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  rgbCache.set(hex, c);
  return c;
}

function shiftHue([r, g, b]: Rgb, degrees: number): Rgb {
  const R = r / 255, G = g / 255, B = b / 255, max = Math.max(R, G, B), min = Math.min(R, G, B), l = (max + min) / 2, d = max - min;
  if (d < 1e-5) return [r, g, b];
  const s = d / (1 - Math.abs(2 * l - 1));
  let h = max === R ? ((G - B) / d) % 6 : max === G ? (B - R) / d + 2 : (R - G) / d + 4;
  h = mod(h * 60 + degrees, 360);
  const c = (1 - Math.abs(2 * l - 1)) * s, x = c * (1 - Math.abs(((h / 60) % 2) - 1)), m = l - c / 2;
  const [a, e, f] = h < 60 ? [c, x, 0] : h < 120 ? [x, c, 0] : h < 180 ? [0, c, x] : h < 240 ? [0, x, c] : h < 300 ? [x, 0, c] : [c, 0, x];
  return [(a + m) * 255, (e + m) * 255, (f + m) * 255];
}

function colourOf(layer: MotionLayer, i: number, n: number, hash: number, hue: number) {
  const st = layer.style, list = st.colors.length ? st.colors : ['#ffffff'];
  let c: Rgb;
  if (st.mode === 'cycle') c = parseHex(list[i % list.length]);
  else if (st.mode === 'random') c = parseHex(list[Math.floor(hash2(i + 0.5, hash + 11) * list.length) % list.length]);
  else if (st.mode === 'blend' && list.length > 1) {
    const q = (n > 1 ? i / (n - 1) : 0) * (list.length - 1), a = Math.min(list.length - 2, Math.floor(q)), u = q - a, A = parseHex(list[a]), B = parseHex(list[a + 1]);
    c = [A[0] + (B[0] - A[0]) * u, A[1] + (B[1] - A[1]) * u, A[2] + (B[2] - A[2]) * u];
  } else c = parseHex(list[0]);
  if (hue) c = shiftHue(c, hue);
  return `rgb(${Math.round(c[0])},${Math.round(c[1])},${Math.round(c[2])})`;
}

// ---- Painting -------------------------------------------------------------------------------

function formatNumber(shape: MotionShape, v: number) {
  const d = Math.max(0, Math.min(6, Math.round(shape.decimals)));
  return `${shape.prefix}${v.toLocaleString('en-US', { minimumFractionDigits: d, maximumFractionDigits: d })}${shape.suffix}`;
}

function paintLayer(g: CanvasRenderingContext2D, layer: MotionLayer, rawT: number, env: Env, hash: number, fade: number) {
  const { S } = env, shape = layer.shape, st = layer.style;
  const t = env.loop > 0 ? mod(rawT, env.loop) : rawT;
  const items = layoutLayer(layer, env, hash);
  if (!items.length) return;
  const insts: Inst[] = items.map((it) => ({ x: it.x, y: it.y, rot: it.rot, sx: 1, sy: 1, alpha: 1, hue: 0, trim: 1, trim0: 0, morph: 0 }));
  for (const m of layer.moves) if (m.on) applyMove(m, items, insts, t, layer, env, hash);

  const ox = env.W / 2 + layer.x * S, oy = env.H / 2 + layer.y * S, n = insts.length;
  const textual = shape.kind === 'text' || shape.kind === 'number';
  const unit = shape.size * S;
  const base = textual || shape.kind === 'bars' || shape.kind === 'pie' ? null : geometry(shape, shape.kind);
  const morphGeo = base && shape.morphTo !== 'none' ? geometry(shape, shape.morphTo) : null;
  if (textual) { g.font = fontString(shape, unit); g.letterSpacing = `${shape.tracking * S}px`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.lineJoin = 'round'; }
  else { g.lineJoin = 'round'; g.lineCap = 'round'; }

  let numberText = '';
  if (shape.kind === 'number') {
    const p = clamp01(t / Math.max(0.01, shape.countTime)), e = p * p * (3 - 2 * p);
    numberText = formatNumber(shape, shape.from + (shape.to - shape.from) * e);
  }

  for (let i = 0; i < n; i++) {
    const inst = insts[i], it = items[i];
    const alpha = clamp01(inst.alpha * st.opacity * fade);
    if (alpha < 0.003 || Math.abs(inst.sx) < 1e-4 || Math.abs(inst.sy) < 1e-4) continue;
    const c = Math.cos(inst.rot), s = Math.sin(inst.rot), px = ox + inst.x * S, py = oy + inst.y * S;
    const colour = colourOf(layer, i, n, hash, inst.hue);
    g.globalAlpha = alpha;
    g.fillStyle = colour;
    g.strokeStyle = colour;

    if (textual) {
      g.setTransform(c * inst.sx, s * inst.sx, -s * inst.sy, c * inst.sy, px, py);
      const parts = it.lines ?? [{ str: shape.kind === 'number' ? numberText : it.str ?? '', x: 0, y: 0 }];
      for (const part of parts) {
        if (st.outline > 0) { g.lineWidth = st.outline * S; g.strokeText(part.str, part.x * S, part.y * S); }
        if (st.fill || st.outline <= 0) g.fillText(part.str, part.x * S, part.y * S);
      }
      continue;
    }

    if (shape.kind === 'bars') {
      g.setTransform(c * inst.sx, s * inst.sx, -s * inst.sy, c * inst.sy, px, py);
      const bw = it.w * S, bh = it.h * S;
      g.beginPath();
      g.roundRect(-bw / 2, -bh, bw, bh, Math.min(bw / 2, bh, clamp01(shape.round) * bw * 0.5));
      if (st.fill) g.fill();
      if (st.outline > 0) { g.lineWidth = st.outline * S; g.stroke(); }
      if (shape.labels) {
        g.setTransform(1, 0, 0, 1, px, py - bh * inst.sy - 10 * S);
        g.font = fontString({ ...shape, weight: 600 }, Math.max(8, 30 * S));
        g.textAlign = 'center'; g.textBaseline = 'alphabetic';
        g.fillText(String(Math.round((it.value ?? 0) * clamp01(inst.sy))), 0, 0);
      }
      continue;
    }

    if (shape.kind === 'pie') {
      const a0 = it.a0 ?? 0, sweep = ((it.a1 ?? 0) - a0) * clamp01(inst.trim), R = (unit / 2) * inst.sx;
      if (sweep <= 1e-4 || R <= 0) continue;
      const rIn = R * clamp01(shape.inner);
      g.setTransform(1, 0, 0, 1, px, py);
      g.beginPath();
      g.arc(0, 0, R, a0, a0 + sweep);
      if (rIn > 0.5) g.arc(0, 0, rIn, a0 + sweep, a0, true); else g.lineTo(0, 0);
      g.closePath();
      g.fill();
      if (shape.labels && inst.trim > 0.85) {
        const mid = a0 + sweep / 2, lr = (R + rIn) / 2, total = chartValues(shape.values).reduce((x, y) => x + Math.abs(y), 0) || 1;
        g.save();
        g.globalAlpha = alpha * smoothstep(0.85, 1, inst.trim);
        g.fillStyle = '#ffffff';
        g.font = fontString({ ...shape, weight: 700 }, Math.max(8, 30 * S));
        g.textAlign = 'center'; g.textBaseline = 'middle';
        g.fillText(`${Math.round((Math.abs(it.value ?? 0) / total) * 100)}%`, Math.cos(mid) * lr, Math.sin(mid) * lr);
        g.restore();
      }
      continue;
    }

    const geo = base as Geo;
    const k = unit;
    g.setTransform(c * k * inst.sx, s * k * inst.sx, -s * k * inst.sy, c * k * inst.sy, px, py);
    const lineScale = Math.max(1e-4, k * (Math.abs(inst.sx) + Math.abs(inst.sy)) * 0.5);
    const openShape = !geo.closed;
    const outline = st.outline > 0 ? st.outline : openShape ? 6 : 0;
    const trimmed = inst.trim < 0.999 || inst.trim0 > 0.001;

    if (morphGeo && inst.morph > 0.001) {
      const path = morphPath(geo, morphGeo, inst.morph);
      if (st.fill && geo.closed && morphGeo.closed) g.fill(path);
      if (outline > 0) { g.lineWidth = (outline * S) / lineScale; g.stroke(path); }
    } else if (trimmed) {
      const path = trimmedPath(geo, inst.trim0, inst.trim);
      g.lineWidth = (Math.max(outline, geo.closed ? 3 : 0) * S) / lineScale;
      g.stroke(path);
      if (st.fill && geo.closed && inst.trim0 < 0.001) {
        // A filled shape traces its outline first, then fills in near the end.
        g.globalAlpha = alpha * smoothstep(0.6, 1, inst.trim);
        g.fill(geo.path, 'evenodd');
      }
    } else {
      if (st.fill && !openShape) g.fill(geo.path, 'evenodd');
      if (outline > 0) { g.lineWidth = (outline * S) / lineScale; g.stroke(geo.path); }
    }

    if (shape.kind === 'trend' && shape.labels) {
      const vals = chartValues(shape.values), span = geo.cum.length - 1;
      g.setTransform(1, 0, 0, 1, px, py);
      g.font = fontString({ ...shape, weight: 600 }, Math.max(8, 26 * S));
      g.textAlign = 'center'; g.textBaseline = 'alphabetic';
      for (let v = 0; v < vals.length && v <= span; v++) {
        if (geo.cum[v] / geo.total > inst.trim + 1e-3) break;
        const vx = geo.pts[v * 2] * k * inst.sx, vy = geo.pts[v * 2 + 1] * k * inst.sy;
        g.beginPath(); g.arc(vx, vy, Math.max(2, 9 * S), 0, TAU); g.fill();
        g.fillText(String(vals[v]), vx, vy - 20 * S);
      }
    }
  }
  g.setTransform(1, 0, 0, 1, 0, 0);
  g.globalAlpha = 1;
  g.letterSpacing = '0px';
}

const CANVAS_BLEND: Record<string, GlobalCompositeOperation> = { normal: 'source-over', add: 'lighter', screen: 'screen', multiply: 'multiply', overlay: 'overlay' };

const scratch = new Map<string, HTMLCanvasElement>();
function scratchCanvas(w: number, h: number, tag: string) {
  const key = `${tag}:${w}x${h}`;
  let c = scratch.get(key);
  if (!c) {
    if (scratch.size > 12) scratch.clear();
    c = document.createElement('canvas'); c.width = w; c.height = h; scratch.set(key, c);
  }
  return c;
}

function paintWithTrails(g: CanvasRenderingContext2D, layer: MotionLayer, t: number, env: Env, hash: number) {
  const trails = Math.max(0, Math.min(16, Math.round(layer.style.trails)));
  for (let k = trails; k >= 1; k--) paintLayer(g, layer, t - k * Math.max(0.005, layer.style.trailGap), env, hash, Math.pow(1 - k / (trails + 1), 1.5) * 0.8);
  paintLayer(g, layer, t, env, hash, 1);
}

function drawLayer(g: CanvasRenderingContext2D, layer: MotionLayer, t: number, env: Env) {
  const hash = hashString(layer.id) + env.seed * 13;
  const blend = CANVAS_BLEND[layer.style.blend] ?? 'source-over';
  if (layer.style.glow <= 0.001) {
    g.globalCompositeOperation = blend;
    paintWithTrails(g, layer, t, env, hash);
    g.globalCompositeOperation = 'source-over';
    return;
  }
  // Glow is the layer blurred at quarter size and added back underneath the sharp copy.
  const sharp = scratchCanvas(env.W, env.H, 'sharp');
  const sg = sharp.getContext('2d')!;
  sg.setTransform(1, 0, 0, 1, 0, 0);
  sg.clearRect(0, 0, env.W, env.H);
  paintWithTrails(sg, layer, t, env, hash);
  const qw = Math.max(2, Math.ceil(env.W / 4)), qh = Math.max(2, Math.ceil(env.H / 4));
  const soft = scratchCanvas(qw, qh, 'soft');
  const bg = soft.getContext('2d')!;
  bg.clearRect(0, 0, qw, qh);
  bg.filter = `blur(${Math.max(0.5, layer.style.glow * 15 * env.S)}px)`;
  bg.drawImage(sharp, 0, 0, qw, qh);
  bg.filter = 'none';
  g.globalCompositeOperation = 'lighter';
  g.globalAlpha = Math.min(1, layer.style.glow * 1.5);
  g.imageSmoothingEnabled = true;
  g.imageSmoothingQuality = 'high';
  g.drawImage(soft, 0, 0, env.W, env.H);
  g.globalAlpha = 1;
  g.globalCompositeOperation = blend;
  g.drawImage(sharp, 0, 0);
  g.globalCompositeOperation = 'source-over';
}

let mainCanvas: HTMLCanvasElement | null = null;

/** Draw a scene. `time` runs from the start of the scene and `end` is when it finishes. */
export function renderMotion(scene: MotionScene, time: number, end: number, W: number, H: number, target?: HTMLCanvasElement) {
  const c = target ?? (mainCanvas ??= document.createElement('canvas'));
  if (c.width !== W || c.height !== H) { c.width = W; c.height = H; }
  const g = c.getContext('2d')!;
  g.setTransform(1, 0, 0, 1, 0, 0);
  g.globalAlpha = 1;
  g.globalCompositeOperation = 'source-over';
  g.clearRect(0, 0, W, H);
  if (scene.bgOn) { g.fillStyle = scene.bg; g.fillRect(0, 0, W, H); }
  const S = Math.min(W, H) / 1080;
  const env: Env = { W, H, S, hw: W / 2 / S, hh: H / 2 / S, end, loop: scene.loop, seed: scene.seed };
  for (let i = scene.layers.length - 1; i >= 0; i--) if (scene.layers[i].on) drawLayer(g, scene.layers[i], time, env);
  return c;
}

/** The scene with its keyframed values worked out for this moment. */
export function resolveMotion(clip: Clip, local: number): MotionScene {
  const scene = clip.motion as MotionScene;
  const keys = Object.keys(clip.keyframes).filter((k) => k.startsWith('motion.') && clip.keyframes[k].length);
  if (!keys.length) return scene;
  const holder = { motion: structuredClone(scene) } as unknown as Clip;
  for (const k of keys) setPath(holder, k, evalKeyframes(clip.keyframes[k], local));
  return holder.motion as MotionScene;
}

const jsonCache = new WeakMap<MotionScene, string>();
function sceneJson(scene: MotionScene) {
  let j = jsonCache.get(scene);
  if (j === undefined) { j = JSON.stringify(scene); jsonCache.set(scene, j); }
  return j;
}

const isAnimated = (s: MotionScene) => s.layers.some((l) => l.on && (l.shape.kind === 'number' || l.moves.some((m) => m.on)));

/** Identifies one drawn frame, so an unchanged frame is not drawn twice. */
export function motionCacheKey(scene: MotionScene, time: number, end: number, W: number, H: number) {
  return `${getFontEpoch()}|${sceneJson(scene)}|${W}x${H}|${isAnimated(scene) ? `${time.toFixed(4)}|${end.toFixed(3)}` : 'still'}`;
}

/** Where the scene's content sits, in project pixels from the middle of the frame, before any movement. */
export interface MotionBox { cx: number; cy: number; w: number; h: number; }
const boxCache = new WeakMap<MotionScene, { W: number; H: number; box: MotionBox }>();

export function motionContentBox(scene: MotionScene, W: number, H: number): MotionBox {
  const hit = boxCache.get(scene);
  if (hit && hit.W === W && hit.H === H) return hit.box;
  const S = Math.min(W, H) / 1080, hw = W / 2 / S, hh = H / 2 / S;
  let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
  if (scene.bgOn) { minX = -hw; maxX = hw; minY = -hh; maxY = hh; }
  else {
    const env: Env = { W, H, S, hw, hh, end: 1, loop: scene.loop, seed: scene.seed };
    for (const l of scene.layers) {
      if (!l.on) continue;
      const sized = l.shape.kind === 'trend' || l.shape.kind === 'bars';
      for (const it of layoutLayer(l, env, hashString(l.id) + scene.seed * 13)) {
        const half = (it.w ? Math.max(it.w, sized ? l.shape.size * l.shape.stretch : 0) : l.shape.size * Math.max(1, l.shape.stretch)) / 2;
        const halfH = (it.h || l.shape.size) / 2;
        const x = l.x + (l.shape.kind === 'bars' ? 0 : it.x), y = l.y + (l.shape.kind === 'bars' ? 0 : it.y);
        minX = Math.min(minX, x - half); maxX = Math.max(maxX, x + half);
        minY = Math.min(minY, y - halfH); maxY = Math.max(maxY, y + halfH);
      }
    }
    if (!Number.isFinite(minX)) { minX = -hw; maxX = hw; minY = -hh; maxY = hh; }
    minX = Math.max(-hw, minX); maxX = Math.min(hw, maxX); minY = Math.max(-hh, minY); maxY = Math.min(hh, maxY);
    if (maxX < minX) { minX = -hw; maxX = hw; }
    if (maxY < minY) { minY = -hh; maxY = hh; }
  }
  const box = { cx: ((minX + maxX) / 2) * S, cy: ((minY + maxY) / 2) * S, w: Math.max(40, maxX - minX) * S, h: Math.max(40, maxY - minY) * S };
  boxCache.set(scene, { W, H, box });
  return box;
}
