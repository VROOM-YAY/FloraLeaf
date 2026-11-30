import { ArrayBufferTarget as Mp4Target, Muxer as Mp4Muxer, StreamTarget as Mp4Stream } from 'mp4-muxer';
import { ArrayBufferTarget as WebmTarget, Muxer as WebmMuxer, StreamTarget as WebmStream } from 'webm-muxer';
import type { Clip, Project } from '../model/types';
import { clipEnd, projectDuration, sourceTime, rateAt } from '../model/time';
import { Compositor, type FrameSource, type SourceProvider } from './compositor';
import { buildChain, clipGainAt, prepareContext } from './audioGraph';
import { loadImage } from './preview';
import { decodeAsset, seekTo } from '../analysis/media';
import { prepareVision } from '../ai/vision';
import { fontsReady } from './text';
import { GifWriter, Quantizer, buildPalette, samplePixels } from './gif';

export type Container = 'mp4' | 'webm' | 'wav' | 'gif' | 'm4a';

export interface ExportOptions {
  container: Container;
  width: number;
  height: number;
  fps: number;
  videoBitrate: number;
  audioBitrate: number;
  rangeStart: number;
  rangeEnd: number;
  /** GIF only: ordered dithering for smoother gradients. */
  dither?: boolean;
}

export interface ExportResult {
  /** The file, unless it was streamed to a sink. */
  bytes?: ArrayBuffer;
  size: number;
  ext: string;
  videoCodec: string;
  audioCodec: string;
  warnings: string[];
}

/** Receives the file in pieces, so long exports never sit in memory. */
export interface ExportSink { write(data: Uint8Array, position: number): void; }

const SAMPLE_RATE = 48000;

/** Mix every audible clip through the same chains as preview, faster than real time. */
export async function renderMix(project: Project, start: number, end: number, onProgress?: (p: number) => void, warnings: string[] = []): Promise<AudioBuffer> {
  const length = Math.max(1, Math.ceil((end - start) * SAMPLE_RATE));
  const ctx = new OfflineAudioContext(2, length, SAMPLE_RATE);
  await prepareContext(ctx);
  const clips = project.clips.filter((c) => (c.type === 'video' || c.type === 'audio') && c.start < end && clipEnd(c) > start);
  let done = 0;
  for (const clip of clips) {
    onProgress?.(done++ / Math.max(1, clips.length));
    const track = project.tracks.find((t) => t.id === clip.trackId);
    const asset = project.media.find((m) => m.id === clip.mediaId);
    if (!asset || asset.missing || track?.muted || clip.srcDur <= 0) continue;
    if (asset.kind === 'video' && !asset.hasAudio) continue;
    let decoded: AudioBuffer | null = null;
    try { decoded = await decodeAsset(asset); }
    catch (e) {
      // A video with no sound track is expected to fail. Anything else is a real loss: say so.
      if (asset.kind === 'audio' || (e as DOMException).name !== 'EncodingError') {
        const w = `Sound from ${asset.name} could not be read and is missing from the export`;
        if (!warnings.includes(w)) warnings.push(w);
      }
      continue;
    }

    const buffer = clip.reverse ? reversedCopy(ctx, decoded) : decoded;
    const node = ctx.createBufferSource();
    node.buffer = buffer;
    const rate = clip.srcDur / Math.max(1e-6, clip.duration);
    const extra = clip.audio.preservePitch && Math.abs(rate - 1) > 0.01 && !clip.speedCurve ? -12 * Math.log2(rate) : 0;
    const chain = buildChain(ctx, clip.audio, ctx.destination, extra);
    node.connect(chain.input);

    const from = Math.max(clip.start, start);
    const to = Math.min(clipEnd(clip), end);
    const when = from - start;
    const local0 = from - clip.start;
    const steps = Math.max(2, Math.ceil((to - from) * 40));
    const gains = new Float32Array(steps);
    for (let i = 0; i < steps; i++) gains[i] = clipGainAt(project, clip, from + ((to - from) * i) / (steps - 1));
    chain.gain.gain.setValueAtTime(gains[0], 0);
    chain.gain.gain.setValueCurveAtTime(gains, when, Math.max(0.001, to - from));

    if (clip.speedCurve) {
      const rates = new Float32Array(steps);
      for (let i = 0; i < steps; i++) rates[i] = rateAt(clip, local0 + ((to - from) * i) / (steps - 1));
      node.playbackRate.setValueCurveAtTime(rates, when, Math.max(0.001, to - from));
    } else node.playbackRate.value = rate;

    const srcAt = sourceTime(clip, local0);
    const offset = clip.reverse ? decoded.duration - srcAt : srcAt;
    node.start(when, Math.max(0, offset));
    node.stop(to - start);
  }
  onProgress?.(1);
  return ctx.startRendering();
}

function reversedCopy(ctx: BaseAudioContext, src: AudioBuffer) {
  const out = ctx.createBuffer(src.numberOfChannels, src.length, src.sampleRate);
  for (let c = 0; c < src.numberOfChannels; c++) {
    const d = out.getChannelData(c);
    d.set(src.getChannelData(c));
    d.reverse();
  }
  return out;
}

export function encodeWav(buf: AudioBuffer): ArrayBuffer {
  const ch = buf.numberOfChannels, n = buf.length;
  const out = new DataView(new ArrayBuffer(44 + n * ch * 2));
  const str = (o: number, s: string) => [...s].forEach((c, i) => out.setUint8(o + i, c.charCodeAt(0)));
  str(0, 'RIFF'); out.setUint32(4, 36 + n * ch * 2, true); str(8, 'WAVEfmt '); out.setUint32(16, 16, true);
  out.setUint16(20, 1, true); out.setUint16(22, ch, true); out.setUint32(24, buf.sampleRate, true);
  out.setUint32(28, buf.sampleRate * ch * 2, true); out.setUint16(32, ch * 2, true); out.setUint16(34, 16, true);
  str(36, 'data'); out.setUint32(40, n * ch * 2, true);
  const data = Array.from({ length: ch }, (_, c) => buf.getChannelData(c));
  let o = 44;
  for (let i = 0; i < n; i++) for (let c = 0; c < ch; c++) {
    const v = Math.max(-1, Math.min(1, data[c][i]));
    out.setInt16(o, v < 0 ? v * 32768 : v * 32767, true);
    o += 2;
  }
  return out.buffer;
}

/** Stereo 48 kHz copy of any decoded audio, for the encoders. */
export async function toStereo48k(buf: AudioBuffer): Promise<AudioBuffer> {
  if (buf.sampleRate === SAMPLE_RATE && buf.numberOfChannels === 2) return buf;
  const ctx = new OfflineAudioContext(2, Math.max(1, Math.ceil(buf.duration * SAMPLE_RATE)), SAMPLE_RATE);
  const s = ctx.createBufferSource();
  s.buffer = buf;
  s.connect(ctx.destination);
  s.start();
  return ctx.startRendering();
}

/** Encode sound alone: AAC in an .m4a file, or Opus in a .webm file. */
export async function encodeAudioOnly(buf: AudioBuffer, kind: 'm4a' | 'webm', bitrate = 192000, signal: AbortSignal = new AbortController().signal): Promise<ArrayBuffer> {
  const stereo = await toStereo48k(buf);
  const config: AudioEncoderConfig = { codec: kind === 'm4a' ? 'mp4a.40.2' : 'opus', sampleRate: SAMPLE_RATE, numberOfChannels: 2, bitrate };
  const ok = await AudioEncoder.isConfigSupported(config).catch(() => null);
  if (!ok?.supported) throw new Error(`This computer has no ${kind === 'm4a' ? 'AAC' : 'Opus'} audio encoder`);
  const mp4 = kind === 'm4a';
  const target = mp4 ? new Mp4Target() : new WebmTarget();
  const muxer = mp4
    ? new Mp4Muxer({ target: target as Mp4Target, fastStart: 'in-memory', firstTimestampBehavior: 'offset', audio: { codec: 'aac', numberOfChannels: 2, sampleRate: SAMPLE_RATE } })
    : new WebmMuxer({ target: target as WebmTarget, firstTimestampBehavior: 'offset', audio: { codec: 'A_OPUS', numberOfChannels: 2, sampleRate: SAMPLE_RATE } });
  let failure: DOMException | null = null;
  const enc = new AudioEncoder({ output: (c, m) => muxer.addAudioChunk(c, m), error: (e) => { failure = e; } });
  try {
    enc.configure(config);
    await encodeAudio(stereo, enc, signal);
    if (signal.aborted) throw new DOMException('Cancelled', 'AbortError');
    await enc.flush();
    if (failure) throw failure;
    muxer.finalize();
    return target.buffer as ArrayBuffer;
  } finally {
    if (enc.state !== 'closed') enc.close();
  }
}

/** Frame-accurate source: seeks a dedicated element per clip and waits for the frame. */
export class SeekProvider implements SourceProvider {
  private videos = new Map<string, HTMLVideoElement>();
  private images = new Map<string, HTMLImageElement>();
  constructor(private project: Project) {}

  private async video(clip: Clip, src: string) {
    let v = this.videos.get(clip.id);
    if (v) return v;
    v = document.createElement('video');
    v.crossOrigin = 'anonymous';
    v.muted = true;
    v.preload = 'auto';
    v.src = src;
    await new Promise<void>((res, rej) => {
      v!.addEventListener('loadeddata', () => res(), { once: true });
      v!.addEventListener('error', () => rej(new Error(`Could not read ${clip.name}`)), { once: true });
    });
    this.videos.set(clip.id, v);
    return v;
  }

  async prepare(t: number) {
    const p = this.project;
    const jobs: Promise<void>[] = [];
    for (const clip of p.clips) {
      const pad = clip.transition ? clip.transition.duration : 0.5;
      if (t < clip.start - pad || t > clipEnd(clip) + pad) continue;
      const asset = p.media.find((m) => m.id === clip.mediaId);
      if (!asset || asset.missing) continue;
      if (clip.type === 'image' && !this.images.has(asset.id)) {
        jobs.push(loadImage(asset.src).then((img) => { this.images.set(asset.id, img); }));
      }
      if (clip.type === 'video') {
        jobs.push((async () => {
          const v = await this.video(clip, asset.src);
          await seekTo(v, sourceTime(clip, t - clip.start));
        })());
      }
    }
    await Promise.all(jobs);
    // Free decoders once their clips have passed.
    for (const [id, v] of this.videos) {
      const c = p.clips.find((x) => x.id === id);
      if (c && t > clipEnd(c) + 1) { v.removeAttribute('src'); v.load(); this.videos.delete(id); }
    }
  }

  get(clip: Clip): FrameSource | null {
    const asset = this.project.media.find((m) => m.id === clip.mediaId);
    if (!asset) return null;
    if (clip.type === 'image') {
      const img = this.images.get(asset.id);
      return img ? { el: img, w: img.naturalWidth, h: img.naturalHeight, key: asset.id } : null;
    }
    const v = this.videos.get(clip.id);
    return v && v.videoWidth ? { el: v, w: v.videoWidth, h: v.videoHeight } : null;
  }

  dispose() {
    for (const v of this.videos.values()) { v.removeAttribute('src'); v.load(); }
    this.videos.clear();
  }
}

async function pickVideoCodec(o: ExportOptions) {
  const list = o.container === 'mp4'
    ? ['avc1.640033', 'avc1.4d0033', 'avc1.42e033', 'avc1.640028']
    : ['vp09.00.41.08', 'vp09.00.40.08', 'vp8'];
  for (const codec of list) {
    for (const hardwareAcceleration of ['prefer-hardware', 'prefer-software'] as const) {
      const config: VideoEncoderConfig = { codec, width: o.width, height: o.height, bitrate: o.videoBitrate, framerate: o.fps, hardwareAcceleration };
      const r = await VideoEncoder.isConfigSupported(config).catch(() => null);
      if (r?.supported) return config;
    }
  }
  return null;
}

async function pickAudioCodec(o: ExportOptions) {
  const codec = o.container === 'mp4' ? 'mp4a.40.2' : 'opus';
  const config: AudioEncoderConfig = { codec, sampleRate: SAMPLE_RATE, numberOfChannels: 2, bitrate: o.audioBitrate };
  const r = await AudioEncoder.isConfigSupported(config).catch(() => null);
  return r?.supported ? config : null;
}

export async function canEncode(container: Container, width: number, height: number) {
  if (container === 'wav' || container === 'gif') return true;
  if (container === 'm4a') return !!(await AudioEncoder.isConfigSupported({ codec: 'mp4a.40.2', sampleRate: SAMPLE_RATE, numberOfChannels: 2, bitrate: 192000 }).catch(() => null))?.supported;
  return !!(await pickVideoCodec({ container, width, height, fps: 30, videoBitrate: 8e6, audioBitrate: 192000, rangeStart: 0, rangeEnd: 1 }));
}

/** Render the timeline into an animated GIF. GIFs carry no sound. */
export async function exportGif(project: Project, o: ExportOptions, onProgress: (p: number, label: string) => void, signal: AbortSignal): Promise<ExportResult> {
  const start = o.rangeStart;
  const end = Math.min(o.rangeEnd, projectDuration(project));
  if (end <= start) throw new Error('Nothing to export: the timeline is empty');
  onProgress(0, 'Preparing');
  await prepareVision(project);
  await fontsReady(project.clips.filter((c) => c.text).map((c) => c.text!.font));
  const canvas = document.createElement('canvas');
  const comp = new Compositor(canvas);
  comp.setSize(o.width, o.height);
  const w = canvas.width, h = canvas.height;
  const provider = new SeekProvider(project);
  const read = document.createElement('canvas');
  read.width = w; read.height = h;
  const g = read.getContext('2d', { willReadFrequently: true })!;
  const grab = async (t: number) => {
    await provider.prepare(t);
    comp.render(project, t, provider);
    g.drawImage(canvas, 0, 0);
    return g.getImageData(0, 0, w, h).data;
  };
  const total = Math.max(1, Math.round((end - start) * o.fps));
  try {
    // One palette for the whole GIF, from frames spread across it, so colours never flicker.
    onProgress(0.02, 'Choosing colours');
    const samples: number[] = [];
    const step = Math.max(1, Math.floor((w * h) / 9000));
    for (let k = 0; k < 8; k++) {
      if (signal.aborted) throw new DOMException('Export cancelled', 'AbortError');
      samplePixels(await grab(start + ((end - start) * (k + 0.5)) / 8), step, samples);
    }
    const palette = buildPalette(Uint8Array.from(samples));
    const quant = new Quantizer(palette, o.dither ?? true);
    const gif = new GifWriter(w, h, palette);
    for (let i = 0; i < total; i++) {
      if (signal.aborted) throw new DOMException('Export cancelled', 'AbortError');
      gif.addFrame(quant.map(await grab(start + i / o.fps), w, h), 100 / o.fps);
      if (i % 3 === 0) onProgress(0.05 + (0.94 * i) / total, `Frame ${i + 1} of ${total}`);
    }
    const bytes = gif.finish();
    onProgress(1, 'Done');
    return { bytes: bytes.buffer as ArrayBuffer, size: bytes.byteLength, ext: 'gif', videoCodec: 'gif', audioCodec: 'none', warnings: [] };
  } finally {
    provider.dispose();
    comp.destroy();
  }
}

async function encodeAudio(mix: AudioBuffer, encoder: AudioEncoder, signal: AbortSignal) {
  const frames = 4800;
  const left = mix.getChannelData(0), right = mix.getChannelData(1);
  for (let i = 0; i < mix.length; i += frames) {
    if (signal.aborted) return;
    const n = Math.min(frames, mix.length - i);
    const planar = new Float32Array(n * 2);
    planar.set(left.subarray(i, i + n), 0);
    planar.set(right.subarray(i, i + n), n);
    const data = new AudioData({ format: 'f32-planar', sampleRate: SAMPLE_RATE, numberOfFrames: n, numberOfChannels: 2, timestamp: Math.round((i / SAMPLE_RATE) * 1e6), data: planar });
    encoder.encode(data);
    data.close();
    while (encoder.encodeQueueSize > 20) await new Promise((r) => setTimeout(r, 1));
  }
}

export async function exportProject(project: Project, o: ExportOptions, onProgress: (p: number, label: string) => void, signal: AbortSignal, sink?: ExportSink): Promise<ExportResult> {
  const start = o.rangeStart;
  const end = Math.min(o.rangeEnd, projectDuration(project));
  if (end <= start) throw new Error('Nothing to export: the timeline is empty');

  if (o.container === 'gif') return exportGif(project, o, onProgress, signal);
  const warnings: string[] = [];
  // Models and fonts must be ready before frame one, or the opening frames would differ.
  onProgress(0, 'Preparing');
  if (o.container !== 'wav' && o.container !== 'm4a') {
    await prepareVision(project);
    await fontsReady(project.clips.filter((c) => c.text).map((c) => c.text!.font));
  }
  onProgress(0, 'Mixing audio');
  const mix = await renderMix(project, start, end, (p) => onProgress(p * (o.container === 'wav' || o.container === 'm4a' ? 0.8 : 0.05), 'Mixing audio'), warnings);
  if (o.container === 'wav') {
    const bytes = encodeWav(mix);
    return { bytes, size: bytes.byteLength, ext: 'wav', videoCodec: 'none', audioCodec: 'pcm', warnings };
  }
  if (o.container === 'm4a') {
    onProgress(0.85, 'Encoding sound');
    const bytes = await encodeAudioOnly(mix, 'm4a', o.audioBitrate, signal);
    onProgress(1, 'Done');
    return { bytes, size: bytes.byteLength, ext: 'm4a', videoCodec: 'none', audioCodec: 'aac', warnings };
  }

  const vconf = await pickVideoCodec(o);
  if (!vconf) throw new Error(`This device cannot encode ${o.container.toUpperCase()} at ${o.width}x${o.height}. Try WebM or a lower resolution.`);
  const aconf = await pickAudioCodec(o);

  let size = 0;
  const onData = (data: Uint8Array, position: number) => { size = Math.max(size, position + data.byteLength); sink!.write(data, position); };
  const target = sink
    ? (o.container === 'mp4' ? new Mp4Stream({ onData, chunked: true }) : new WebmStream({ onData, chunked: true }))
    : (o.container === 'mp4' ? new Mp4Target() : new WebmTarget());
  const muxer = o.container === 'mp4'
    ? new Mp4Muxer({
      // Streaming puts the index at the end. Both layouts play and seek normally.
      target: target as Mp4Target, fastStart: sink ? false : 'in-memory', firstTimestampBehavior: 'offset',
      video: { codec: 'avc', width: o.width, height: o.height, frameRate: o.fps },
      ...(aconf ? { audio: { codec: 'aac' as const, numberOfChannels: 2, sampleRate: SAMPLE_RATE } } : {}),
    })
    : new WebmMuxer({
      target: target as WebmTarget, firstTimestampBehavior: 'offset',
      video: { codec: vconf.codec.startsWith('vp8') ? 'V_VP8' : 'V_VP9', width: o.width, height: o.height, frameRate: o.fps },
      ...(aconf ? { audio: { codec: 'A_OPUS', numberOfChannels: 2, sampleRate: SAMPLE_RATE } } : {}),
    });

  let failure: Error | null = null;
  const fail = (e: DOMException) => { failure = e; };
  const venc = new VideoEncoder({ output: (c, m) => muxer.addVideoChunk(c, m), error: fail });
  venc.configure(vconf);
  const aenc = aconf ? new AudioEncoder({ output: (c, m) => muxer.addAudioChunk(c, m), error: fail }) : null;
  if (aenc && aconf) aenc.configure(aconf);

  const canvas = document.createElement('canvas');
  const comp = new Compositor(canvas);
  comp.setSize(o.width, o.height);
  const provider = new SeekProvider(project);
  const total = Math.max(1, Math.round((end - start) * o.fps));
  const startedAt = performance.now();

  try {
    if (aenc) await encodeAudio(mix, aenc, signal);
    for (let i = 0; i < total; i++) {
      if (signal.aborted) throw new DOMException('Export cancelled', 'AbortError');
      if (failure) throw failure;
      const t = start + i / o.fps;
      await provider.prepare(t);
      comp.render(project, t, provider);
      const frame = new VideoFrame(canvas, { timestamp: Math.round((i / o.fps) * 1e6), duration: Math.round(1e6 / o.fps) });
      venc.encode(frame, { keyFrame: i % (o.fps * 2) === 0 });
      frame.close();
      while (venc.encodeQueueSize > 8) await new Promise((r) => setTimeout(r, 2));
      if (i % 5 === 0) {
        const fps = (i + 1) / ((performance.now() - startedAt) / 1000);
        onProgress(0.05 + (0.93 * i) / total, `Rendering frame ${i + 1} of ${total} (${fps.toFixed(1)} fps)`);
      }
    }
    onProgress(0.98, 'Finishing file');
    await venc.flush();
    await aenc?.flush();
    if (failure) throw failure;
    muxer.finalize();
    const bytes = sink ? undefined : (target as Mp4Target).buffer as ArrayBuffer;
    onProgress(1, 'Done');
    if (!aconf) warnings.push('This device has no audio encoder for this format, so the file is silent');
    return { bytes, size: bytes ? bytes.byteLength : size, ext: o.container, videoCodec: vconf.codec, audioCodec: aconf?.codec ?? 'none', warnings };
  } finally {
    if (venc.state !== 'closed') venc.close();
    if (aenc && aenc.state !== 'closed') aenc.close();
    provider.dispose();
    comp.destroy();
  }
}
