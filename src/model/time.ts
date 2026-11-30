import type { Clip, Ease, Keyframe, Project, SpeedPoint } from './types';

export const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));
export const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
export const clipEnd = (c: Clip) => c.start + c.duration;

export function projectDuration(p: Project): number {
  let d = 0;
  for (const c of p.clips) d = Math.max(d, clipEnd(c));
  return d;
}

/** The project's work area when it is usable: inside the project and longer than a frame. */
export function workAreaOf(p: Project): { in: number; out: number } | null {
  const w = p.workArea;
  if (!w) return null;
  const a = Math.max(0, w.in), b = Math.min(w.out, projectDuration(p));
  return b - a > 1 / p.fps ? { in: a, out: b } : null;
}

export function formatTime(t: number, fps = 30): string {
  const s = Math.max(0, t);
  const hh = Math.floor(s / 3600), mm = Math.floor((s % 3600) / 60), ss = Math.floor(s % 60);
  const ff = Math.floor((s % 1) * fps + 1e-6);
  const p = (n: number) => String(n).padStart(2, '0');
  return `${hh ? `${p(hh)}:` : ''}${p(mm)}:${p(ss)}:${p(ff)}`;
}

const easeFn = (e: Ease, t: number) => {
  switch (e) {
    case 'in': return t * t;
    case 'out': return 1 - (1 - t) * (1 - t);
    case 'inout': return t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2;
    case 'hold': return 0;
    default: return t;
  }
};

export function evalKeyframes(kfs: Keyframe[], t: number): number {
  if (t <= kfs[0].t) return kfs[0].v;
  const last = kfs[kfs.length - 1];
  if (t >= last.t) return last.v;
  for (let i = 0; i < kfs.length - 1; i++) {
    const a = kfs[i], b = kfs[i + 1];
    if (t >= a.t && t <= b.t) return lerp(a.v, b.v, easeFn(a.ease, (t - a.t) / Math.max(1e-6, b.t - a.t)));
  }
  return last.v;
}

/** One step along a property path. Inside a list, a step names the item with that id. */
function stepInto(node: unknown, part: string): unknown {
  if (Array.isArray(node)) return node.find((item) => (item as { id?: string }).id === part);
  return (node as Record<string, unknown> | undefined)?.[part];
}

/** Read a dotted property such as `x`, `color.brightness` or `motion.layers.<id>.shape.size`. */
export function getPath(clip: Clip, key: string): number {
  let node: unknown = clip;
  for (const part of key.split('.')) node = stepInto(node, part);
  return node as number;
}

export function setPath(clip: Clip, key: string, v: number) {
  const parts = key.split('.');
  const last = parts.pop() as string;
  let node: unknown = clip;
  for (const part of parts) node = stepInto(node, part);
  if (node) (node as Record<string, number>)[last] = v;
}

/** Value of an animatable property at clip-local time `t`. */
export function evalProp(clip: Clip, key: string, t: number): number {
  const k = clip.keyframes[key];
  return k && k.length ? evalKeyframes(k, t) : getPath(clip, key);
}

// ---- Speed and time remapping --------------------------------------------

export function curveSpeedAt(curve: SpeedPoint[], x: number): number {
  if (x <= curve[0].x) return curve[0].y;
  for (let i = 0; i < curve.length - 1; i++) {
    const a = curve[i], b = curve[i + 1];
    if (x <= b.x) {
      const u = (x - a.x) / Math.max(1e-6, b.x - a.x);
      return lerp(a.y, b.y, u * u * (3 - 2 * u));
    }
  }
  return curve[curve.length - 1].y;
}

const STEPS = 128;
const tableCache = new WeakMap<SpeedPoint[], Float64Array>();

/** Cumulative source-progress table for a speed curve, normalised to 0..1. */
function curveTable(curve: SpeedPoint[]): Float64Array {
  let table = tableCache.get(curve);
  if (table) return table;
  table = new Float64Array(STEPS + 1);
  let acc = 0;
  for (let i = 1; i <= STEPS; i++) {
    acc += curveSpeedAt(curve, (i - 0.5) / STEPS);
    table[i] = acc;
  }
  for (let i = 1; i <= STEPS; i++) table[i] /= acc;
  tableCache.set(curve, table);
  return table;
}

export function curveAverage(curve: SpeedPoint[]): number {
  let acc = 0;
  for (let i = 0; i < STEPS; i++) acc += curveSpeedAt(curve, (i + 0.5) / STEPS);
  return acc / STEPS;
}

/** How far through the source a speed curve has travelled at timeline fraction `p`. */
export function curveProgress(curve: SpeedPoint[], p: number): number {
  const table = curveTable(curve);
  const f = clamp(p, 0, 1) * STEPS, i = Math.min(STEPS - 1, Math.floor(f));
  return lerp(table[i], table[i + 1], f - i);
}

/** The part of a speed curve between two timeline fractions, rescaled to 0..1. */
export function subCurve(curve: SpeedPoint[], a: number, b: number): SpeedPoint[] {
  const inner = curve.filter((q) => q.x > a + 1e-4 && q.x < b - 1e-4).map((q) => ({ x: (q.x - a) / (b - a), y: q.y }));
  return [{ x: 0, y: curveSpeedAt(curve, a) }, ...inner, { x: 1, y: curveSpeedAt(curve, b) }];
}

/** Source-media time for clip-local time. `local` may run outside 0..duration for transitions. */
export function sourceTime(clip: Clip, local: number): number {
  const p = clamp(local / Math.max(1e-6, clip.duration), 0, 1);
  const progress = clip.speedCurve && clip.speedCurve.length > 1 ? curveProgress(clip.speedCurve, p) : p;
  return clip.reverse ? clip.in + clip.srcDur * (1 - progress) : clip.in + clip.srcDur * progress;
}

/** Instantaneous playback rate at clip-local time. */
export function rateAt(clip: Clip, local: number): number {
  if (!clip.speedCurve || clip.speedCurve.length < 2) return clip.speed;
  const avg = curveAverage(clip.speedCurve);
  const base = clip.srcDur / Math.max(1e-6, clip.duration);
  return base * curveSpeedAt(clip.speedCurve, clamp(local / clip.duration, 0, 1)) / avg;
}

export function easeOutCubic(t: number) { return 1 - Math.pow(1 - t, 3); }
export function easeOutBack(t: number) { const c = 1.70158; return 1 + (c + 1) * Math.pow(t - 1, 3) + c * Math.pow(t - 1, 2); }

export const hexToRgb = (hex: string): [number, number, number] => {
  const h = hex.replace('#', '');
  const n = parseInt(h.length === 3 ? h.split('').map((c) => c + c).join('') : h, 16);
  return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
};
