// Signal-processing tools. Each one covers a job other editors sell as "smart" or "AI",
// using classic algorithms that run locally: no models, no servers.
import type { Clip, MediaAsset, Project } from '../model/types';
import { clamp, sourceTime } from '../model/time';
import { decodeAsset, mono, openVideo, seekTo } from './media';

const ease = 'linear' as const;

/** Beat times in seconds, from spectral-flux onsets and an autocorrelated tempo. */
export async function detectBeats(asset: MediaAsset) {
  const buf = await decodeAsset(asset);
  const data = mono(buf);
  const hop = 512;
  const rate = buf.sampleRate / hop;
  const n = Math.floor(data.length / hop);
  const env = new Float32Array(n);
  let prev = 0;
  for (let i = 0; i < n; i++) {
    let e = 0;
    for (let j = 0; j < hop; j++) { const v = data[i * hop + j]; e += v * v; }
    e = Math.log1p(e * 100);
    env[i] = Math.max(0, e - prev);
    prev = e;
  }
  // Best tempo between 60 and 180 BPM.
  const minLag = Math.floor((rate * 60) / 180), maxLag = Math.ceil((rate * 60) / 60);
  let best = minLag, bestScore = -1;
  for (let lag = minLag; lag <= maxLag; lag++) {
    let s = 0;
    for (let i = lag; i < n; i++) s += env[i] * env[i - lag];
    s /= n - lag;
    if (s > bestScore) { bestScore = s; best = lag; }
  }
  // Best phase for that period, then walk the grid and snap to nearby onsets.
  let phase = 0, phaseScore = -1;
  for (let ph = 0; ph < best; ph++) {
    let s = 0;
    for (let i = ph; i < n; i += best) s += env[i];
    if (s > phaseScore) { phaseScore = s; phase = ph; }
  }
  const beats: number[] = [];
  const win = Math.floor(best * 0.12);
  for (let i = phase; i < n; i += best) {
    let top = i, v = -1;
    for (let j = Math.max(0, i - win); j <= Math.min(n - 1, i + win); j++) if (env[j] > v) { v = env[j]; top = j; }
    beats.push(top / rate);
  }
  return { beats, bpm: Math.round((60 * rate) / best) };
}

/** Quiet ranges in source seconds. */
export async function detectSilence(asset: MediaAsset, from: number, to: number, thresholdDb: number, minLen: number) {
  const buf = await decodeAsset(asset);
  const rate = buf.sampleRate, data = mono(buf);
  const win = Math.floor(rate * 0.05);
  const threshold = Math.pow(10, thresholdDb / 20);
  const out: [number, number][] = [];
  let start = -1;
  const a = Math.floor(from * rate), b = Math.min(data.length, Math.floor(to * rate));
  for (let i = a; i < b; i += win) {
    let e = 0;
    const end = Math.min(b, i + win);
    for (let j = i; j < end; j++) e += data[j] * data[j];
    const quiet = Math.sqrt(e / Math.max(1, end - i)) < threshold;
    if (quiet && start < 0) start = i / rate;
    if (!quiet && start >= 0) {
      if (i / rate - start >= minLen) out.push([start, i / rate]);
      start = -1;
    }
  }
  if (start >= 0 && b / rate - start >= minLen) out.push([start, b / rate]);
  return out;
}

/** Linear gain that brings the clip to a target RMS level. */
export async function loudnessGain(asset: MediaAsset, from: number, to: number, targetDb = -16) {
  const buf = await decodeAsset(asset);
  const rate = buf.sampleRate, data = mono(buf);
  let e = 0, count = 0;
  for (let i = Math.floor(from * rate), end = Math.min(data.length, Math.floor(to * rate)); i < end; i += 4) { e += data[i] * data[i]; count++; }
  const rms = Math.sqrt(e / Math.max(1, count));
  return clamp(Math.pow(10, targetDb / 20) / Math.max(1e-5, rms), 0, 2);
}

function grabber(w: number, h: number) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  const g = c.getContext('2d', { willReadFrequently: true })!;
  return (el: CanvasImageSource) => { g.drawImage(el, 0, 0, w, h); return g.getImageData(0, 0, w, h).data; };
}

/** Hard cuts inside a clip by colour-histogram distance. Returns timeline times. */
export async function detectScenes(asset: MediaAsset, clip: Clip, sensitivity: number, onProgress?: (p: number) => void) {
  const v = await openVideo(asset.src);
  const grab = grabber(64, 36);
  let step = 0.2;
  const hist = (d: Uint8ClampedArray) => {
    const h = new Float32Array(48);
    for (let i = 0; i < d.length; i += 4) { h[d[i] >> 4]++; h[16 + (d[i + 1] >> 4)]++; h[32 + (d[i + 2] >> 4)]++; }
    return h;
  };
  const cuts: number[] = [];
  let prev: Float32Array | null = null;
  const pixels = 64 * 36;
  const limit = 0.9 - sensitivity * 0.7;
  // Long clips sample less often, so a two-hour file can't take an hour of seeking.
  step = Math.max(step, clip.duration / 1500);
  for (let local = 0; local < clip.duration; local += step) {
    await seekTo(v, sourceTime(clip, local));
    const h = hist(grab(v));
    if (prev) {
      let d = 0;
      for (let i = 0; i < 48; i++) d += Math.abs(h[i] - prev[i]);
      if (d / (pixels * 6) > limit / 3 && (!cuts.length || clip.start + local - cuts[cuts.length - 1] > 0.5)) cuts.push(clip.start + local);
    }
    prev = h;
    onProgress?.(local / clip.duration);
  }
  v.removeAttribute('src'); v.load();
  return cuts;
}

interface Box { x: number; y: number; w: number; h: number; }

/** Follow an image patch with sum-of-absolute-differences block matching. */
async function trackPatch(asset: MediaAsset, clip: Clip, box: Box, onProgress?: (p: number) => void) {
  const v = await openVideo(asset.src);
  const W = 240, H = Math.max(2, Math.round((W * v.videoHeight) / Math.max(1, v.videoWidth)));
  const grab = grabber(W, H);
  const gray = (d: Uint8ClampedArray) => {
    const g = new Uint8Array(W * H);
    for (let i = 0; i < g.length; i++) g[i] = (d[i * 4] * 2 + d[i * 4 + 1] * 5 + d[i * 4 + 2]) >> 3;
    return g;
  };
  const pw = Math.max(8, Math.round(box.w * W)), ph = Math.max(8, Math.round(box.h * H));
  let px = Math.round(box.x * W - pw / 2), py = Math.round(box.y * H - ph / 2);
  const step = 1 / 12;
  await seekTo(v, sourceTime(clip, 0));
  let cur = gray(grab(v));
  let ref = new Uint8Array(pw * ph);
  const copyRef = (img: Uint8Array) => {
    for (let y = 0; y < ph; y++) for (let x = 0; x < pw; x++) {
      ref[y * pw + x] = img[clamp(py + y, 0, H - 1) * W + clamp(px + x, 0, W - 1)];
    }
  };
  copyRef(cur);
  const path: { t: number; x: number; y: number }[] = [{ t: 0, x: 0, y: 0 }];
  const ox = px, oy = py;
  const R = 14;
  // Centre-weighted matching: the object the user pointed at sits in the middle of the patch,
  // while its edges often hold still background that would otherwise outvote the motion.
  const sigma = Math.min(pw, ph) / 3.2;
  const weight = new Float32Array(pw * ph);
  for (let y = 0; y < ph; y++) for (let x = 0; x < pw; x++) {
    weight[y * pw + x] = Math.exp(-(((x - pw / 2) ** 2) + ((y - ph / 2) ** 2)) / (2 * sigma * sigma));
  }
  for (let local = step; local < clip.duration; local += step) {
    await seekTo(v, sourceTime(clip, local));
    cur = gray(grab(v));
    let best = Infinity, bx = px, by = py;
    for (let dy = -R; dy <= R; dy++) for (let dx = -R; dx <= R; dx++) {
      const sx = px + dx, sy = py + dy;
      if (sx < 0 || sy < 0 || sx + pw >= W || sy + ph >= H) continue;
      let s = 0;
      for (let y = 0; y < ph && s < best; y += 2) {
        const row = (sy + y) * W + sx, rr = y * pw;
        for (let x = 0; x < pw; x += 2) s += weight[rr + x] * Math.abs(cur[row + x] - ref[rr + x]);
      }
      if (s < best) { best = s; bx = sx; by = sy; }
    }
    px = bx; py = by;
    copyRef(cur); // refresh so slow appearance changes do not lose the target
    path.push({ t: local, x: (px - ox) / W, y: (py - oy) / H });
    onProgress?.(local / clip.duration);
  }
  v.removeAttribute('src'); v.load();
  return path;
}

/** Width and height of the clip on the canvas, as fractions of the canvas. */
function displayedFraction(p: Project, asset: MediaAsset, clip: Clip) {
  const aspect = (asset.width / Math.max(1, asset.height)) / (p.width / p.height);
  return aspect >= 1 ? { fx: clip.scale, fy: clip.scale / aspect } : { fx: clip.scale * aspect, fy: clip.scale };
}

/** Attach `follower` to a point in `clip`: writes position keyframes on the follower. */
export async function motionTrack(p: Project, asset: MediaAsset, clip: Clip, follower: Clip, box: Box, onProgress?: (n: number) => void) {
  const path = await trackPatch(asset, clip, box, onProgress);
  const { fx, fy } = displayedFraction(p, asset, clip);
  const offset = clip.start - follower.start;
  const xs = path.map((q) => ({ t: q.t + offset, v: follower.x + q.x * fx, ease })).filter((k) => k.t >= 0 && k.t <= follower.duration);
  const ys = path.map((q) => ({ t: q.t + offset, v: follower.y + q.y * fy, ease })).filter((k) => k.t >= 0 && k.t <= follower.duration);
  return { xs, ys };
}

/** Smooth camera shake away: track the frame centre and counter the high-frequency part. */
export async function stabilize(p: Project, asset: MediaAsset, clip: Clip, strength: number, onProgress?: (n: number) => void) {
  const path = await trackPatch(asset, clip, { x: 0.5, y: 0.5, w: 0.5, h: 0.5 }, onProgress);
  const radius = Math.max(2, Math.round(4 + strength * 20));
  const smooth = (i: number, k: 'x' | 'y') => {
    let s = 0, n = 0;
    for (let j = Math.max(0, i - radius); j <= Math.min(path.length - 1, i + radius); j++) { s += path[j][k]; n++; }
    return s / n;
  };
  let worst = 0;
  const offsets = path.map((q, i) => {
    const dx = smooth(i, 'x') - q.x, dy = smooth(i, 'y') - q.y;
    worst = Math.max(worst, Math.abs(dx), Math.abs(dy));
    return { t: q.t, dx, dy };
  });
  // Zoom in just enough to hide the moving edges, then convert frame shifts to canvas
  // shifts at that final size, so the correction matches what is on screen.
  const scale = clip.scale * (1 + Math.min(0.25, worst * 2.2));
  const { fx, fy } = displayedFraction(p, asset, { ...clip, scale });
  return {
    xs: offsets.map((o) => ({ t: o.t, v: clip.x + o.dx * fx, ease })),
    ys: offsets.map((o) => ({ t: o.t, v: clip.y + o.dy * fy, ease })),
    scale,
  };
}

async function frameStats(asset: MediaAsset, clip: Clip, local: number) {
  const grab = grabber(96, 54);
  let d: Uint8ClampedArray;
  if (asset.kind === 'image') {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.src = asset.src;
    await img.decode();
    d = grab(img);
  } else {
    const v = await openVideo(asset.src);
    await seekTo(v, sourceTime(clip, local));
    d = grab(v);
    v.removeAttribute('src'); v.load();
  }
  const mean = [0, 0, 0], sq = [0, 0, 0];
  const n = d.length / 4;
  for (let i = 0; i < d.length; i += 4) for (let c = 0; c < 3; c++) { const v = d[i + c] / 255; mean[c] += v; sq[c] += v * v; }
  const m = mean.map((x) => x / n);
  return { mean: m, std: sq.map((x, c) => Math.sqrt(Math.max(1e-6, x / n - m[c] * m[c]))) };
}

/**
 * Colour Match: per channel, find the straight-line map c' = m*c + n that gives the reference's
 * mean and spread, then express it in the shader's terms, c' = (c(1 - L/2) + L/2)(1 + G).
 * Matching coefficients gives exactly 1 + G = m + n and L = 2n / (m + n).
 */
export async function matchColor(target: MediaAsset, clip: Clip, reference: MediaAsset, refClip: Clip) {
  const [a, b] = await Promise.all([frameStats(target, clip, clip.duration / 2), frameStats(reference, refClip, refClip.duration / 2)]);
  const gain: number[] = [], lift: number[] = [];
  for (let c = 0; c < 3; c++) {
    const m = clamp(b.std[c] / a.std[c], 0.5, 2);
    const n = b.mean[c] - m * a.mean[c];
    const k = Math.max(0.1, m + n);
    gain.push(clamp(k - 1, -0.9, 1));
    lift.push(clamp((2 * n) / k, -1, 1));
  }
  return { gain: gain as [number, number, number], lift: lift as [number, number, number] };
}
