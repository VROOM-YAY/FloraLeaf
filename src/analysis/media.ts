import type { MediaAsset, MediaKind, Project } from '../model/types';
import { normalizeProject, uid } from '../model/defaults';
import { patchProject } from '../model/store';
import { loadProjectFont } from '../engine/text';

const desktop = () => window.floraleaf;

const decodeCache = new Map<string, Promise<AudioBuffer>>();
const peakCache = new Map<string, Float32Array>();
const stripCache = new Map<string, (ImageBitmap | null)[]>();
const stripJobs = new Set<string>();
let decodeCtx: OfflineAudioContext | null = null;

/** Windows-safe file name. Project names such as "Project 11/8/2026" contain slashes. */
export const safeName = (s: string) => s.replace(/[\\/:*?"<>|]+/g, '-').replace(/\s+/g, ' ').trim() || 'FloraLeaf';

/** Every channel folded into one, so audio on only one side is never treated as silence. */
export function mono(buf: AudioBuffer): Float32Array {
  if (buf.numberOfChannels === 1) return buf.getChannelData(0);
  const out = new Float32Array(buf.length);
  for (let c = 0; c < buf.numberOfChannels; c++) {
    const d = buf.getChannelData(c);
    for (let i = 0; i < d.length; i++) out[i] += d[i] / buf.numberOfChannels;
  }
  return out;
}

/** Decode a whole asset once. Shared by waveforms, detection tools and export. */
export function decodeAsset(asset: MediaAsset): Promise<AudioBuffer> {
  let job = decodeCache.get(asset.id);
  if (!job) {
    decodeCtx ??= new OfflineAudioContext(2, 1, 48000);
    job = fetch(asset.src).then((r) => r.arrayBuffer()).then((b) => decodeCtx!.decodeAudioData(b));
    job.catch(() => decodeCache.delete(asset.id));
    decodeCache.set(asset.id, job);
  }
  return job;
}

export const PEAKS_PER_SECOND = 60;
export const getPeaks = (id: string) => { const p = peakCache.get(id); return p?.length ? p : undefined; };
export const getStrip = (id: string) => stripCache.get(id);

export async function buildPeaks(asset: MediaAsset) {
  if (peakCache.has(asset.id) || (asset.kind === 'video' && !asset.hasAudio)) return;
  let buf: AudioBuffer;
  try { buf = await decodeAsset(asset); }
  catch (e) {
    // A video with no sound track fails to decode. Record that, so tools and export skip it.
    if ((e as DOMException).name === 'EncodingError' && asset.kind === 'video') {
      patchProject((p) => { const m = p.media.find((x) => x.id === asset.id); if (m) m.hasAudio = false; });
      return;
    }
    throw e;
  }
  const n = Math.ceil(buf.duration * PEAKS_PER_SECOND);
  const peaks = new Float32Array(n);
  const channels = Array.from({ length: buf.numberOfChannels }, (_, c) => buf.getChannelData(c));
  const step = buf.length / n;
  for (let i = 0; i < n; i++) {
    let m = 0;
    const a = Math.floor(i * step), b = Math.min(buf.length, Math.floor((i + 1) * step));
    for (const data of channels) for (let j = a; j < b; j += 8) { const v = Math.abs(data[j]); if (v > m) m = v; }
    peaks[i] = m;
  }
  peakCache.set(asset.id, peaks);
}

function waitEvent(el: EventTarget, ok: string, bad = 'error', ms = 15000) {
  return new Promise<void>((res, rej) => {
    const timer = setTimeout(() => rej(new Error(`Timed out waiting for ${ok}`)), ms);
    el.addEventListener(ok, () => { clearTimeout(timer); res(); }, { once: true });
    el.addEventListener(bad, () => { clearTimeout(timer); rej(new Error('Unsupported or unreadable media')); }, { once: true });
  });
}

/** Seek and wait for `seeked`. Works in a minimized window, because it needs no page rendering. */
export function seekTo(v: HTMLVideoElement, t: number) {
  if (Math.abs(v.currentTime - t) < 1e-3 && v.readyState >= 2) return Promise.resolve();
  return new Promise<void>((resolve) => {
    const timer = window.setTimeout(resolve, 4000);
    v.addEventListener('seeked', () => { clearTimeout(timer); resolve(); }, { once: true });
    v.currentTime = t;
  });
}

export async function openVideo(src: string) {
  const v = document.createElement('video');
  v.crossOrigin = 'anonymous';
  v.muted = true;
  v.preload = 'auto';
  v.src = src;
  await waitEvent(v, 'loadeddata');
  return v;
}

/** Recorded WebM often reports an infinite duration until the end has been seeked. */
async function resolveDuration(el: HTMLMediaElement) {
  if (Number.isFinite(el.duration)) return el.duration;
  const done = waitEvent(el, 'durationchange', 'error', 5000).catch(() => {});
  el.currentTime = 1e7;
  await done;
  const d = el.duration;
  el.currentTime = 0;
  return Number.isFinite(d) ? d : 0;
}

const hasAudioTrack = (v: HTMLVideoElement) => {
  const x = v as HTMLVideoElement & { webkitAudioDecodedByteCount?: number; audioTracks?: { length: number } };
  return x.audioTracks ? x.audioTracks.length > 0 : true;
};

function kindOf(file: { name: string; type: string }): MediaKind | null {
  if (file.type.startsWith('video/')) return 'video';
  if (file.type.startsWith('audio/')) return 'audio';
  if (file.type.startsWith('image/')) return 'image';
  const ext = file.name.split('.').pop()?.toLowerCase() ?? '';
  if (['mp4', 'mov', 'm4v', 'webm', 'mkv', 'avi'].includes(ext)) return 'video';
  if (['mp3', 'wav', 'm4a', 'aac', 'ogg', 'flac', 'opus'].includes(ext)) return 'audio';
  if (['png', 'jpg', 'jpeg', 'webp', 'gif', 'bmp', 'svg', 'avif'].includes(ext)) return 'image';
  return null;
}

/** Order that fills a strip coarse-to-fine, so a usable filmstrip shows up within a few frames. */
function coarseToFine(n: number) {
  const order: number[] = [];
  const seen = new Set<number>();
  for (let stride = 1 << Math.ceil(Math.log2(Math.max(1, n))); stride >= 1; stride >>= 1) {
    for (let i = 0; i < n; i += stride) if (!seen.has(i)) { seen.add(i); order.push(i); }
  }
  return order;
}

/** About one thumbnail per second, up to 240, decoded in the background. */
async function makeStrip(v: HTMLVideoElement, id: string, duration: number) {
  if (stripJobs.has(id)) return;
  stripJobs.add(id);
  try {
    const count = Math.min(240, Math.max(6, Math.ceil(duration)));
    const h = 72, w = Math.max(40, Math.round((h * v.videoWidth) / Math.max(1, v.videoHeight)));
    const frames: (ImageBitmap | null)[] = Array(count).fill(null);
    stripCache.set(id, frames);
    let done = 0;
    for (const i of coarseToFine(count)) {
      await seekTo(v, Math.min(duration - 0.05, ((i + 0.5) / count) * duration));
      frames[i] = await createImageBitmap(v, { resizeWidth: w, resizeHeight: h, resizeQuality: 'medium' });
      if (++done % 12 === 0) window.dispatchEvent(new Event('fl-media'));
    }
  } finally {
    stripJobs.delete(id);
  }
}

/** Nearest decoded thumbnail to slot `i`, while the strip is still filling in. */
export function stripFrame(frames: (ImageBitmap | null)[], i: number) {
  for (let d = 0; d < frames.length; d++) {
    const a = frames[i - d], b = frames[i + d];
    if (a) return a;
    if (b) return b;
  }
  return null;
}

function thumbFrom(el: CanvasImageSource, w: number, h: number) {
  const c = document.createElement('canvas');
  const scale = 240 / Math.max(1, w);
  c.width = 240; c.height = Math.max(1, Math.round(h * scale));
  c.getContext('2d')!.drawImage(el, 0, 0, c.width, c.height);
  return c.toDataURL('image/jpeg', 0.7);
}

/** Read a file's metadata and thumbnails into a media asset. */
/** Drop cached sound and thumbnails for an asset that is no longer needed, such as a converted file. */
export function forgetAsset(id: string) {
  for (const cache of [peakCache, decodeCache, stripCache]) cache.delete(id);
}

export async function probe(file: { name: string; type: string }, src: string, path?: string, opts: { strip?: boolean } = {}): Promise<MediaAsset | null> {
  const kind = kindOf(file);
  if (!kind) return null;
  const asset: MediaAsset = { id: uid('media'), name: file.name, kind, src, path, duration: 0, width: 0, height: 0, hasAudio: kind !== 'image' };
  if (kind === 'image') {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.src = src;
    await waitEvent(img, 'load');
    asset.width = img.naturalWidth; asset.height = img.naturalHeight; asset.duration = 5;
    asset.thumb = thumbFrom(img, asset.width, asset.height);
    return asset;
  }
  if (kind === 'audio') {
    const a = document.createElement('audio');
    a.crossOrigin = 'anonymous';
    a.preload = 'metadata';
    a.src = src;
    await waitEvent(a, 'loadedmetadata');
    asset.duration = await resolveDuration(a);
    return asset;
  }
  const v = await openVideo(src);
  asset.duration = await resolveDuration(v);
  asset.width = v.videoWidth; asset.height = v.videoHeight;
  asset.hasAudio = hasAudioTrack(v);
  await seekTo(v, Math.min(asset.duration * 0.1, 1));
  asset.thumb = thumbFrom(v, asset.width, asset.height);
  // Filmstrip and waveform fill in behind the import, so the UI is not blocked.
  if (opts.strip === false) { v.removeAttribute('src'); v.load(); return asset; }
  makeStrip(v, asset.id, asset.duration).catch(console.warn).finally(() => { v.removeAttribute('src'); v.load(); window.dispatchEvent(new Event('fl-media')); });
  return asset;
}

export async function assetFromFile(file: File): Promise<MediaAsset | null> {
  const d = desktop();
  const path = d ? await d.pathForFile(file) : undefined;
  const src = d && path ? await d.mediaUrl(path) : URL.createObjectURL(file);
  const asset = await probe(file, src, path || undefined);
  if (asset) buildPeaks(asset).then(() => window.dispatchEvent(new Event('fl-media'))).catch(console.warn);
  return asset;
}

function warmUp(m: MediaAsset) {
  if (m.kind !== 'image') buildPeaks(m).then(() => window.dispatchEvent(new Event('fl-media'))).catch(console.warn);
  if (m.kind === 'video' && !stripCache.has(m.id)) {
    openVideo(m.src).then((v) => makeStrip(v, m.id, m.duration).finally(() => { v.removeAttribute('src'); v.load(); window.dispatchEvent(new Event('fl-media')); })).catch(console.warn);
  }
}

/** Re-resolve media URLs and imported fonts after opening a saved project. */
export async function rehydrate(p: Project) {
  normalizeProject(p);
  const d = desktop();
  for (const f of p.fonts) {
    if (d && await d.mediaExists(f.path)) await loadProjectFont(f.family, await d.mediaUrl(f.path)).catch(console.warn);
  }
  for (const m of p.media) {
    if (d && m.path && await d.mediaExists(m.path)) {
      m.src = await d.mediaUrl(m.path);
      m.missing = false;
      warmUp(m);
    } else m.missing = true;
  }
}

/** Point a missing asset at a new file. Its clips keep their edits. */
export async function relinkAsset(p: Project, assetId: string, file: File) {
  const fresh = await assetFromFile(file);
  if (!fresh) throw new Error(`${file.name} is not a supported media file`);
  const old = p.media.find((m) => m.id === assetId);
  if (!old) return;
  if (old.kind !== fresh.kind) throw new Error(`Pick a ${old.kind} file to replace ${old.name}`);
  // Keep the asset id so every clip that uses it picks up the new file. Anything cached
  // under that id came from the old file, so drop it before rebuilding.
  for (const cache of [peakCache, decodeCache, stripCache]) cache.delete(assetId);
  Object.assign(old, { ...fresh, id: assetId, missing: false });
  warmUp(old);
}

/** Parse an Adobe-style .cube 3D LUT into 8-bit RGB. */
export function parseCube(text: string, name: string) {
  let size = 0;
  const vals: number[] = [];
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith('#')) continue;
    const m = /^LUT_3D_SIZE\s+(\d+)/i.exec(line);
    if (m) { size = Number(m[1]); continue; }
    if (/^[A-Za-z]/.test(line)) continue;
    const parts = line.split(/\s+/).map(Number);
    if (parts.length >= 3 && parts.every((n) => !Number.isNaN(n))) vals.push(parts[0], parts[1], parts[2]);
  }
  if (!size || vals.length < size ** 3 * 3) throw new Error('Not a valid 3D .cube LUT');
  const bytes = new Uint8Array(size ** 3 * 3);
  for (let i = 0; i < bytes.length; i++) bytes[i] = Math.round(Math.min(1, Math.max(0, vals[i])) * 255);
  let bin = '';
  for (let i = 0; i < bytes.length; i += 8192) bin += String.fromCharCode(...bytes.subarray(i, i + 8192));
  return { id: uid('lut'), name, size, data: btoa(bin) };
}

// ---- Subtitles ---------------------------------------------------------------

export interface Cue { start: number; end: number; text: string; }

const srtTime = (t: number) => {
  const ms = Math.round(t * 1000);
  const p = (n: number, l = 2) => String(n).padStart(l, '0');
  return `${p(Math.floor(ms / 3600000))}:${p(Math.floor(ms / 60000) % 60)}:${p(Math.floor(ms / 1000) % 60)},${p(ms % 1000, 3)}`;
};

export function toSrt(cues: Cue[]) {
  return cues.map((c, i) => `${i + 1}\n${srtTime(c.start)} --> ${srtTime(c.end)}\n${c.text}\n`).join('\n');
}

export function parseSrt(text: string): Cue[] {
  const secs = (s: string) => {
    const m = /(\d+):(\d+):(\d+)[,.](\d+)/.exec(s);
    return m ? Number(m[1]) * 3600 + Number(m[2]) * 60 + Number(m[3]) + Number(m[4]) / 1000 : 0;
  };
  const cues: Cue[] = [];
  for (const block of text.replace(/\r/g, '').split(/\n\n+/)) {
    const lines = block.trim().split('\n');
    const i = lines.findIndex((l) => l.includes('-->'));
    if (i < 0) continue;
    const [a, b] = lines[i].split('-->');
    cues.push({ start: secs(a), end: secs(b), text: lines.slice(i + 1).join('\n') });
  }
  return cues;
}

export function downloadBytes(bytes: BlobPart, name: string, type = 'application/octet-stream') {
  const url = URL.createObjectURL(new Blob([bytes], { type }));
  const a = document.createElement('a');
  a.href = url; a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 30000);
}
