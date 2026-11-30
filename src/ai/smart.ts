// Local "smart" tools: speech, audio clean-up, auto adjust and auto reframe.
// Each one runs on this computer. Speech uses the voices and recogniser built into Windows.
import type { Rnnoise } from '@shiguredo/rnnoise-wasm';
import type { Clip, ColorAdjust, MediaAsset, Project } from '../model/types';
import { makeClip, uid } from '../model/defaults';
import { clamp, sourceTime } from '../model/time';
import { getState, update } from '../model/store';
import { trackWithRoom } from '../model/ops';
import { buildPeaks, decodeAsset, openVideo, probe, seekTo } from '../analysis/media';
import { encodeWav } from '../engine/export';
import { prepareContext } from '../engine/audioGraph';
import { facesInFrame } from './vision';

const desktop = () => {
  const d = window.floraleaf;
  if (!d) throw new Error('This tool needs the FloraLeaf desktop app');
  return d;
};

/** Save audio as a new project asset in the recordings folder. */
async function saveAudioAsset(buf: AudioBuffer, name: string): Promise<MediaAsset> {
  const d = desktop();
  const file = `${name.replace(/[\\/:*?"<>|]+/g, '-')}-${uid('fx').slice(3)}.wav`;
  const saved = await d.saveRecording(file, encodeWav(buf));
  const asset = await probe({ name: file, type: 'audio/wav' }, saved.url, saved.path);
  if (!asset) throw new Error('Could not read the processed audio');
  asset.name = name;
  await buildPeaks(asset).catch(() => {});
  window.dispatchEvent(new Event('fl-media'));
  return asset;
}

// ---- Text to speech -------------------------------------------------------------

export const listVoices = () => desktop().ttsVoices();

/** Speak text with a Windows voice and place the result on an audio track at `at`. */
export async function textToSpeech(text: string, voice: string, rate: number, at: number) {
  if (!text.trim()) throw new Error('Type something to say first');
  const d = desktop();
  const saved = await d.ttsSpeak({ text, voice, rate });
  const asset = await probe({ name: 'speech.wav', type: 'audio/wav' }, saved.url, saved.path);
  if (!asset) throw new Error('The voice did not produce any audio');
  asset.name = `Speech: ${text.slice(0, 32)}${text.length > 32 ? '…' : ''}`;
  await buildPeaks(asset).catch(() => {});
  let id = '';
  update((p) => {
    p.media.push(asset);
    const track = trackWithRoom(p, 'audio', at, asset.duration);
    const clip = makeClip('audio', track.id, at, asset.duration, { mediaId: asset.id, name: asset.name, srcDur: asset.duration });
    id = clip.id;
    p.clips.push(clip);
  });
  window.dispatchEvent(new Event('fl-media'));
  return id;
}

// ---- Auto captions ----------------------------------------------------------------

export const listRecognizers = () => desktop().asrRecognizers();

export interface CaptionCue { start: number; end: number; text: string; }

/** The clip's source audio, resampled to the 16 kHz mono the recogniser expects. */
async function speechWav(asset: MediaAsset, clip: Clip) {
  const buf = await decodeAsset(asset);
  const from = clip.in, len = Math.min(clip.srcDur, buf.duration - from);
  const ctx = new OfflineAudioContext(1, Math.max(1, Math.ceil(len * 16000)), 16000);
  const node = ctx.createBufferSource();
  node.buffer = buf;
  node.connect(ctx.destination);
  node.start(0, from, len);
  return { bytes: encodeWav(await ctx.startRendering()), seconds: len };
}

/**
 * Captions for a clip's speech, grouped into short readable lines.
 * Times are mapped from the source onto the timeline, so trimmed or sped-up clips line up.
 */
export async function autoCaptions(clip: Clip, culture: string, onProgress: (p: number) => void): Promise<CaptionCue[]> {
  if (clip.reverse || clip.speedCurve) throw new Error('Auto captions work on forward clips at a constant speed');
  const asset = getState().project.media.find((m) => m.id === clip.mediaId);
  if (!asset) throw new Error('This clip has no media');
  const d = desktop();
  const { bytes, seconds } = await speechWav(asset, clip);
  const stop = d.onAsrProgress(onProgress);
  let phrases: AsrPhrase[];
  try { phrases = await d.asrTranscribe(bytes, culture, seconds); } finally { stop(); }
  const rate = clip.srcDur / clip.duration;
  const toTimeline = (s: number) => clip.start + s / rate;
  const cues: CaptionCue[] = [];
  for (const ph of phrases) {
    const words = (Array.isArray(ph.words) ? ph.words : [ph.words]).filter((w) => w && w.t);
    if (!words.length) {
      cues.push({ start: toTimeline(ph.start), end: toTimeline(ph.start + ph.dur), text: ph.text });
      continue;
    }
    // At most 7 words or 3.5 seconds per caption, breaking where speech pauses.
    let group: typeof words = [];
    const flush = () => {
      if (!group.length) return;
      cues.push({ start: toTimeline(group[0].s), end: toTimeline(group[group.length - 1].s + group[group.length - 1].d), text: group.map((w) => w.t).join(' ') });
      group = [];
    };
    for (const w of words) {
      const prev = group[group.length - 1];
      if (group.length >= 7 || (group.length && w.s + w.d - group[0].s > 3.5) || (prev && w.s - (prev.s + prev.d) > 0.6)) flush();
      group.push(w);
    }
    flush();
  }
  return cues.filter((c) => c.end > c.start && c.text.trim());
}

// ---- Audio clean-up ---------------------------------------------------------------

let rnnoise: Promise<Rnnoise> | null = null;

/** Remove background noise with RNNoise, a small recurrent neural network (BSD licence). */
export async function cleanVoice(buf: AudioBuffer, onProgress?: (p: number) => void): Promise<AudioBuffer> {
  // The model is several megabytes, so it loads the first time it is needed, not at startup.
  rnnoise ??= import('@shiguredo/rnnoise-wasm').then((m) => m.Rnnoise.load());
  const rn = await rnnoise;
  const n = rn.frameSize;
  // RNNoise is built for 48 kHz, which is the rate every asset is decoded at.
  const out = new AudioBuffer({ length: buf.length, numberOfChannels: buf.numberOfChannels, sampleRate: buf.sampleRate });
  const frame = new Float32Array(n);
  for (let c = 0; c < buf.numberOfChannels; c++) {
    const src = buf.getChannelData(c), dst = out.getChannelData(c);
    const state = rn.createDenoiseState();
    for (let i = 0; i < src.length; i += n) {
      frame.fill(0);
      for (let j = 0; j < n && i + j < src.length; j++) frame[j] = src[i + j] * 32768;
      state.processFrame(frame);
      for (let j = 0; j < n && i + j < src.length; j++) dst[i + j] = frame[j] / 32768;
      if (onProgress && i % (n * 400) === 0) onProgress((c + i / src.length) / buf.numberOfChannels);
    }
    state.destroy();
  }
  return out;
}

/** How alike the two channels are: about 1 for mono audio, lower for real stereo. */
function channelCorrelation(buf: AudioBuffer) {
  if (buf.numberOfChannels < 2) return 1;
  const l = buf.getChannelData(0), r = buf.getChannelData(1);
  let lr = 0, ll = 0, rr = 0;
  for (let i = 0; i < l.length; i += 4) { lr += l[i] * r[i]; ll += l[i] * l[i]; rr += r[i] * r[i]; }
  return lr / Math.sqrt(ll * rr + 1e-12);
}

/**
 * Vocal remover: lead vocals are usually mixed to the centre, equally in both channels,
 * so subtracting one channel from the other cancels them. Works on stereo music only.
 */
export function removeVocals(buf: AudioBuffer): AudioBuffer {
  if (buf.numberOfChannels < 2 || channelCorrelation(buf) > 0.985) throw new Error('This audio is mono, so the voice cannot be separated from the music');
  const l = buf.getChannelData(0), r = buf.getChannelData(1);
  const out = new AudioBuffer({ length: buf.length, numberOfChannels: 2, sampleRate: buf.sampleRate });
  const a = out.getChannelData(0), b = out.getChannelData(1);
  for (let i = 0; i < l.length; i++) { const side = (l[i] - r[i]) * 0.7; a[i] = side; b[i] = side; }
  return out;
}

/** Voice isolation: the centre channel, band-limited to speech and gated between words. */
export async function isolateVoice(buf: AudioBuffer): Promise<AudioBuffer> {
  const ctx = new OfflineAudioContext(2, buf.length, buf.sampleRate);
  await prepareContext(ctx);
  const mid = ctx.createBuffer(1, buf.length, buf.sampleRate);
  const m = mid.getChannelData(0);
  for (let c = 0; c < buf.numberOfChannels; c++) { const d = buf.getChannelData(c); for (let i = 0; i < d.length; i++) m[i] += d[i] / buf.numberOfChannels; }
  const src = ctx.createBufferSource(); src.buffer = mid;
  const hp = ctx.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = 110;
  const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 7500;
  const presence = ctx.createBiquadFilter(); presence.type = 'peaking'; presence.frequency.value = 2800; presence.gain.value = 3;
  const gate = new AudioWorkletNode(ctx, 'fl-gate', { numberOfOutputs: 1, outputChannelCount: [2] });
  gate.parameters.get('amount')!.value = 0.6;
  src.connect(hp); hp.connect(lp); lp.connect(presence); presence.connect(gate); gate.connect(ctx.destination);
  src.start();
  return ctx.startRendering();
}

export type AudioTool = 'clean' | 'novocals' | 'voice' | 'detach';
const TOOL_NAMES: Record<AudioTool, string> = { clean: 'clean voice', novocals: 'no vocals', voice: 'voice only', detach: 'audio' };

/**
 * Apply an audio tool to a clip. Audio clips get the processed sound in place. A video
 * clip keeps its picture, is muted, and gains a matching audio clip below it.
 */
export async function processClipAudio(clipId: string, tool: AudioTool, onProgress?: (p: number) => void) {
  const p0 = getState().project;
  const clip = p0.clips.find((c) => c.id === clipId);
  const asset = p0.media.find((m) => m.id === clip?.mediaId);
  if (!clip || !asset) throw new Error('Select a clip with sound first');
  let target: MediaAsset = asset;
  if (tool !== 'detach') {
    const buf = await decodeAsset(asset);
    const out = tool === 'clean' ? await cleanVoice(buf, onProgress) : tool === 'novocals' ? removeVocals(buf) : await isolateVoice(buf);
    target = await saveAudioAsset(out, `${asset.name} (${TOOL_NAMES[tool]})`);
  }
  let made = '';
  update((p) => {
    if (target !== asset) p.media.push(target);
    const c = p.clips.find((x) => x.id === clipId)!;
    if (c.type === 'audio') { c.mediaId = target.id; c.name = target.name; made = c.id; return; }
    // Same timing as the video, so the new sound stays in sync.
    const track = trackWithRoom(p, 'audio', c.start, c.duration);
    const audio = makeClip('audio', track.id, c.start, c.duration, {
      mediaId: target.id, name: target.name, in: c.in, srcDur: c.srcDur, speed: c.speed, reverse: c.reverse,
      speedCurve: c.speedCurve ? structuredClone(c.speedCurve) : undefined, audio: structuredClone(c.audio),
      keyframes: c.keyframes['audio.volume'] ? { 'audio.volume': structuredClone(c.keyframes['audio.volume']) } : {},
    });
    p.clips.push(audio);
    c.audio.volume = 0;
    delete c.keyframes['audio.volume'];
    made = audio.id;
  });
  return made;
}

// ---- Auto adjust ----------------------------------------------------------------------

function frameData(el: CanvasImageSource) {
  const c = document.createElement('canvas'); c.width = 96; c.height = 54;
  const g = c.getContext('2d', { willReadFrequently: true })!;
  g.drawImage(el, 0, 0, 96, 54);
  return g.getImageData(0, 0, 96, 54).data;
}

/**
 * One-click correction from the frame's own statistics: exposure brings the median to
 * mid-grey, contrast spreads the 5th to 95th percentiles, and white balance removes
 * most of an overall colour cast.
 */
export function autoAdjustFrom(d: Uint8ClampedArray): Partial<ColorAdjust> {
  const lum: number[] = [];
  let r = 0, g = 0, b = 0, sat = 0;
  for (let i = 0; i < d.length; i += 4) {
    const R = d[i] / 255, G = d[i + 1] / 255, B = d[i + 2] / 255;
    r += R; g += G; b += B;
    lum.push(0.2126 * R + 0.7152 * G + 0.0722 * B);
    sat += Math.max(R, G, B) - Math.min(R, G, B);
  }
  const n = lum.length;
  lum.sort((a, z) => a - z);
  const pct = (q: number) => lum[Math.min(n - 1, Math.floor(q * n))];
  r /= n; g /= n; b /= n; sat /= n;
  const median = Math.max(0.02, pct(0.5)), spread = Math.max(0.05, pct(0.95) - pct(0.05));
  const exposure = clamp(Math.log2(0.46 / median) / 2, -0.6, 0.6);
  // The shader brightens first and white-balances after, so a cast is measured at the
  // brightened level. Temperature moves red and blue 0.18 each way (0.36 apart) and tint
  // moves green 0.21 against red and blue, so each correction is the scaled cast over that.
  const gain = Math.pow(2, exposure * 2);
  return {
    exposure,
    contrast: clamp(0.78 / spread - 1, -0.3, 0.4),
    temperature: clamp(((b - r) * gain / 0.36) * 0.85, -0.5, 0.5),
    tint: clamp(((g - (r + b) / 2) * gain / 0.21) * 0.85, -0.4, 0.4),
    vibrance: sat < 0.18 ? 0.2 : 0,
    highlights: pct(0.98) > 0.97 ? -0.15 : 0,
    shadows: pct(0.05) < 0.03 ? 0.12 : 0,
  };
}

export async function autoAdjustClip(clip: Clip): Promise<Partial<ColorAdjust>> {
  const asset = getState().project.media.find((m) => m.id === clip.mediaId);
  if (!asset) throw new Error('Auto adjust works on video and image clips');
  if (asset.kind === 'image') {
    const img = new Image(); img.crossOrigin = 'anonymous'; img.src = asset.src; await img.decode();
    return autoAdjustFrom(frameData(img));
  }
  const v = await openVideo(asset.src);
  try {
    await seekTo(v, sourceTime(clip, clip.duration / 2));
    return autoAdjustFrom(frameData(v));
  } finally { v.removeAttribute('src'); v.load(); }
}

// ---- Auto reframe ---------------------------------------------------------------------

/**
 * Reframe a clip for a new canvas shape by following the largest face. Returns the
 * cover scale and position keyframes. Without faces it holds the centre.
 */
export async function autoReframe(p: Project, clip: Clip, targetW: number, targetH: number, onProgress?: (n: number) => void) {
  const asset = p.media.find((m) => m.id === clip.mediaId);
  if (!asset || asset.kind !== 'video') throw new Error('Auto reframe works on video clips');
  const srcA = asset.width / asset.height, dstA = targetW / targetH;
  // Contain-fit leaves bars; this scale makes the clip cover the new canvas.
  const scale = Math.max(srcA / dstA, dstA / srcA);
  const dw = srcA >= dstA ? scale : scale * (srcA / dstA);   // displayed width, in canvas widths
  const dh = srcA >= dstA ? scale * (dstA / srcA) : scale;   // displayed height, in canvas heights
  const v = await openVideo(asset.src);
  const step = Math.max(0.5, clip.duration / 240);
  const samples: { t: number; x: number; y: number; found: boolean }[] = [];
  try {
    for (let local = 0; local <= clip.duration; local += step) {
      await seekTo(v, sourceTime(clip, local));
      const faces = await facesInFrame(v, v.videoWidth, v.videoHeight);
      const best = faces.sort((a, b) => b.w * b.h - a.w * a.h)[0];
      samples.push(best ? { t: local, x: best.x, y: best.y, found: true } : { t: local, x: NaN, y: NaN, found: false });
      onProgress?.(local / clip.duration);
    }
  } finally { v.removeAttribute('src'); v.load(); }
  // Fill gaps from the nearest detection, then smooth so the frame glides instead of jumping.
  let last = { x: 0.5, y: 0.45 };
  const firstHit = samples.find((s) => s.found);
  if (firstHit) last = { x: firstHit.x, y: firstHit.y };
  for (const s of samples) { if (s.found) last = { x: s.x, y: s.y }; else { s.x = last.x; s.y = last.y; } }
  const smooth = samples.map((s, i) => {
    let sx = 0, sy = 0, n = 0;
    for (let j = Math.max(0, i - 3); j <= Math.min(samples.length - 1, i + 3); j++) { sx += samples[j].x; sy += samples[j].y; n++; }
    return { t: s.t, x: sx / n, y: sy / n };
  });
  const limX = Math.max(0, (dw - 1) / 2), limY = Math.max(0, (dh - 1) / 2);
  return {
    scale,
    facesFound: samples.filter((s) => s.found).length,
    samples: samples.length,
    xs: smooth.map((s) => ({ t: s.t, v: clamp(-(s.x - 0.5) * dw, -limX, limX), ease: 'inout' as const })),
    ys: smooth.map((s) => ({ t: s.t, v: clamp(-(s.y - 0.45) * dh, -limY, limY), ease: 'inout' as const })),
  };
}
