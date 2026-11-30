import type { Clip, Project } from '../model/types';
import { clipEnd, projectDuration, rateAt, sourceTime, workAreaOf } from '../model/time';
import { getState, setState, subscribe, transport } from '../model/store';
import { Compositor, type FrameSource, type SourceProvider } from './compositor';
import { buildChain, chainKey, clipGainAt, prepareContext, type Chain } from './audioGraph';

interface Voice {
  el: HTMLMediaElement;
  node: MediaElementAudioSourceNode | null;
  chain: Chain | null;
  key: string;
  src: string;
  startedAt: number;
}

const LOOKAHEAD = 1.5;
const MAX_IDLE_VOICES = 10;
const PREROLL_MS = 1500;
const MASTER_TOLERANCE = 0.04;

export const loadImage = (src: string) => new Promise<HTMLImageElement>((res, rej) => {
  const img = new Image();
  img.crossOrigin = 'anonymous';
  img.onload = () => res(img);
  img.onerror = () => rej(new Error('Image failed to load'));
  img.src = src;
});

/** Live preview: owns the media elements, the audio graph and the render loop. */
export class Engine implements SourceProvider {
  private comp: Compositor | null = null;
  private voices = new Map<string, Voice>();
  private images = new Map<string, HTMLImageElement>();
  private loading = new Set<string>();
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private analyser: AnalyserNode | null = null;
  private raf = 0;
  private dirty = true;
  private clock = 0;
  private clockTime = 0;
  private unsub: (() => void) | null = null;
  private lastClips: Clip[] | null = null;
  private preroll = 0;
  /** Loop playback. Kept in the store so the transport button and the command palette agree. */
  get loop() { return getState().loop; }
  set loop(on: boolean) { setState({ loop: on }); }
  onFrame: (() => void) | null = null;

  attach(canvas: HTMLCanvasElement) {
    // Building the renderer can fail when the canvas's GPU context was lost, for example
    // after a driver reset or when the same canvas is attached again. Never let that take
    // the whole editor down: ask for the context back and build the renderer when it returns.
    const build = () => {
      try { this.comp = new Compositor(canvas); this.dirty = true; return true; }
      catch (e) { console.warn('Preview renderer is not ready yet', e); this.comp = null; return false; }
    };
    const lost = (e: Event) => { e.preventDefault(); this.comp = null; };
    const restored = () => { build(); };
    canvas.addEventListener('webglcontextlost', lost);
    canvas.addEventListener('webglcontextrestored', restored);
    if (!build()) {
      const gl = canvas.getContext('webgl2');
      if (gl?.isContextLost()) gl.getExtension('WEBGL_lose_context')?.restoreContext();
    }
    this.unsub = subscribe(() => { this.dirty = true; });
    const off = transport.subscribe(() => { this.dirty = true; });
    // A frame can go stale while the window is minimized, so redraw on return.
    const redraw = () => { this.dirty = true; };
    // Also redraw when an on-device model or a font finishes loading.
    const events = ['focus', 'resize', 'fl-ai-ready', 'fl-fonts'];
    events.forEach((ev) => window.addEventListener(ev, redraw));
    document.addEventListener('visibilitychange', redraw);
    document.fonts.addEventListener('loadingdone', redraw);
    const prev = this.unsub;
    this.unsub = () => {
      prev(); off();
      canvas.removeEventListener('webglcontextlost', lost);
      canvas.removeEventListener('webglcontextrestored', restored);
      events.forEach((ev) => window.removeEventListener(ev, redraw));
      document.removeEventListener('visibilitychange', redraw);
      document.fonts.removeEventListener('loadingdone', redraw);
    };
    this.raf = requestAnimationFrame(this.tick);
  }

  detach() {
    cancelAnimationFrame(this.raf);
    if (this.warmJob) { cancelIdleCallback(this.warmJob); this.warmJob = 0; }
    this.unsub?.();
    this.pause();
    for (const v of this.voices.values()) this.dropVoice(v);
    this.voices.clear();
    this.comp?.destroy();
    this.comp = null;
  }

  get canvas() { return this.comp?.canvas as HTMLCanvasElement | undefined; }
  get meter() { return this.analyser; }

  private audio() {
    if (!this.ctx) {
      this.ctx = new AudioContext({ latencyHint: 'playback' });
      this.master = this.ctx.createGain();
      this.analyser = this.ctx.createAnalyser();
      this.analyser.fftSize = 1024;
      this.master.connect(this.analyser);
      this.analyser.connect(this.ctx.destination);
      prepareContext(this.ctx).then(() => { for (const v of this.voices.values()) v.key = ''; this.dirty = true; }).catch(console.error);
    }
    return this.ctx;
  }

  play() {
    const p = getState().project;
    if (projectDuration(p) <= 0) return;
    // While looping a work area, playback starts inside it.
    const area = this.loop ? workAreaOf(p) : null;
    if (area && (transport.time < area.in - 1e-3 || transport.time >= area.out - 0.02)) transport.set(area.in);
    else if (transport.time >= projectDuration(p) - 0.02) transport.set(0);
    this.audio().resume();
    transport.playing = true;
    this.clock = transport.time;
    this.clockTime = performance.now();
    this.preroll = performance.now();
    this.dirty = true;
    window.dispatchEvent(new Event('fl-transport'));
  }

  /** Hold the clock until media has really started, so picture and playhead begin together. */
  private prerollDone(project: Project, t: number) {
    if (performance.now() - this.preroll > PREROLL_MS) return true;
    return project.clips.every((c) => {
      if ((c.type !== 'video' && c.type !== 'audio') || t < c.start || t >= clipEnd(c) || c.reverse || c.srcDur <= 0) return true;
      const v = this.voices.get(c.id);
      return !!v && !v.el.paused && v.el.readyState >= 3 && Math.abs(v.el.currentTime - sourceTime(c, t - c.start)) < 0.25 && v.el.currentTime !== v.startedAt;
    });
  }

  /** How far, in timeline seconds, the main-track video is behind the playhead. Null if none is playing. */
  private masterLag(project: Project, t: number): number | null {
    const main = [...project.tracks].reverse().find((tr) => tr.kind === 'video');
    const c = project.clips.find((x) => x.trackId === main?.id && x.type === 'video' && t >= x.start && t < clipEnd(x));
    if (!c || c.reverse || c.srcDur <= 0) return null;
    const v = this.voices.get(c.id);
    if (!v || v.el.paused || v.el.seeking || v.el.readyState < 3) return null;
    const local = t - c.start;
    const lag = (sourceTime(c, local) - v.el.currentTime) / Math.max(0.05, rateAt(c, local));
    // A large gap means a seek is in flight or the clip just changed: let syncMedia handle it.
    return Math.abs(lag) > 1.5 ? null : lag;
  }

  pause() {
    transport.playing = false;
    this.preroll = 0;
    for (const v of this.voices.values()) v.el.pause();
    window.dispatchEvent(new Event('fl-transport'));
  }

  toggle() { if (transport.playing) this.pause(); else this.play(); }

  seek(t: number) {
    const dur = projectDuration(getState().project);
    const next = Math.max(0, Math.min(t, dur));
    transport.set(next);
    if (transport.playing) { this.clock = next; this.clockTime = performance.now(); }
    this.dirty = true;
  }

  invalidate() { this.dirty = true; }

  private voiceFor(clip: Clip, src: string): Voice {
    let v = this.voices.get(clip.id);
    if (v && v.src === src) return v;
    if (v) this.dropVoice(v);
    const el = document.createElement(clip.type === 'audio' ? 'audio' : 'video') as HTMLMediaElement;
    el.crossOrigin = 'anonymous';
    el.preload = 'auto';
    el.src = src;
    if (el instanceof HTMLVideoElement) el.playsInline = true;
    el.addEventListener('seeked', () => { this.dirty = true; });
    el.addEventListener('loadeddata', () => { this.dirty = true; });
    v = { el, node: null, chain: null, key: '', src, startedAt: -1 };
    this.voices.set(clip.id, v);
    return v;
  }

  private dropVoice(v: Voice) {
    v.el.pause();
    v.chain?.dispose();
    v.node?.disconnect();
    v.el.removeAttribute('src');
    v.el.load();
  }

  private updateAudio(v: Voice, clip: Clip, project: Project, t: number) {
    const ctx = this.ctx;
    if (!ctx || !this.master) return;
    if (!v.node) v.node = ctx.createMediaElementSource(v.el);
    const key = chainKey(clip.audio);
    if (key !== v.key || !v.chain) {
      v.node.disconnect();
      v.chain?.dispose();
      v.chain = buildChain(ctx, clip.audio, this.master);
      v.node.connect(v.chain.input);
      v.key = key;
    }
    const track = project.tracks.find((x) => x.id === clip.trackId);
    const silent = track?.muted || clip.reverse;
    v.chain.gain.gain.setTargetAtTime(silent ? 0 : clipGainAt(project, clip, t), ctx.currentTime, 0.015);
  }

  private syncMedia(project: Project, t: number, playing: boolean) {
    const seen = new Set<string>();
    for (const clip of project.clips) {
      if (clip.type !== 'video' && clip.type !== 'audio') continue;
      const asset = project.media.find((m) => m.id === clip.mediaId);
      if (!asset || asset.missing) continue;
      const pad = clip.transition ? clip.transition.duration : 0.4;
      const nearby = t >= clip.start - LOOKAHEAD && t <= clipEnd(clip) + pad;
      if (!nearby) continue;
      seen.add(clip.id);
      const v = this.voiceFor(clip, asset.src);
      const el = v.el;
      const local = t - clip.start;
      const active = local >= -pad && local <= clip.duration + pad;
      const target = sourceTime(clip, local);
      const inside = local >= 0 && local < clip.duration;
      const held = clip.reverse || clip.srcDur <= 0;

      if (active && playing && inside && !held) {
        const base = Math.min(16, Math.max(0.0625, rateAt(clip, local)));
        // Small drift is steered out by playing slightly faster or slower, which is
        // invisible. A seek is a visible stutter, so it is kept for large jumps only.
        const drift = el.currentTime - target;
        const steer = Math.abs(drift) > 0.03 ? Math.max(-0.08, Math.min(0.08, -drift * 0.6)) : 0;
        const rate = base * (1 + steer);
        if (Math.abs(el.playbackRate - rate) > 0.005) el.playbackRate = rate;
        (el as HTMLMediaElement & { preservesPitch: boolean }).preservesPitch = clip.audio.preservePitch;
        if (Math.abs(drift) > 0.6) el.currentTime = target;
        if (el.paused) { v.startedAt = el.currentTime; el.play().catch(() => {}); }
      } else {
        if (!el.paused) el.pause();
        if (!el.seeking && Math.abs(el.currentTime - target) > 1 / 60) el.currentTime = target;
      }
      this.updateAudio(v, clip, project, t);
    }
    // Keep a small pool of idle elements, and silence the ones that left the window.
    let idle = 0;
    for (const [id, v] of this.voices) {
      if (seen.has(id)) continue;
      if (!v.el.paused) v.el.pause();
      if (++idle > MAX_IDLE_VOICES || !project.clips.some((c) => c.id === id)) { this.dropVoice(v); this.voices.delete(id); }
    }
  }

  get(clip: Clip): FrameSource | null {
    const project = getState().project;
    const asset = project.media.find((m) => m.id === clip.mediaId);
    if (!asset || asset.missing) return null;
    if (clip.type === 'image') {
      const img = this.images.get(asset.id);
      if (img) return { el: img, w: img.naturalWidth, h: img.naturalHeight, key: asset.id };
      if (!this.loading.has(asset.id)) {
        this.loading.add(asset.id);
        loadImage(asset.src).then((i) => { this.images.set(asset.id, i); this.dirty = true; }).catch(console.error).finally(() => this.loading.delete(asset.id));
      }
      return null;
    }
    const el = this.voices.get(clip.id)?.el as HTMLVideoElement | undefined;
    if (!el || el.readyState < 2 || !el.videoWidth) return null;
    return { el, w: el.videoWidth, h: el.videoHeight };
  }

  private tick = () => {
    this.raf = requestAnimationFrame(this.tick);
    const comp = this.comp;
    if (!comp) return;
    const { project, quality } = getState();
    const playing = transport.playing;
    const dur = projectDuration(project);
    if (playing && this.preroll) {
      if (this.prerollDone(project, transport.time)) {
        this.preroll = 0;
        this.clock = transport.time;
        this.clockTime = performance.now();
      }
    } else if (playing) {
      // The main track's video is the master clock: its picture and sound come out
      // together, so the playhead follows it and other media are steered to match.
      const lag = this.masterLag(project, transport.time);
      if (lag !== null && Math.abs(lag) > MASTER_TOLERANCE) this.clock -= lag;
      const t = this.clock + (performance.now() - this.clockTime) / 1000;
      const area = this.loop ? workAreaOf(project) : null;
      if (t >= (area ? area.out : dur)) {
        if (this.loop) { this.seek(area ? area.in : 0); this.preroll = performance.now(); }
        else { transport.set(dur); this.pause(); }
      } else transport.set(t);
    } else if (!this.dirty) return;

    this.dirty = false;
    if (project.clips !== this.lastClips) {
      this.lastClips = project.clips;
      comp.prune(new Set(project.clips.map((c) => c.id)));
      this.scheduleWarm();
    }
    // Clips end just before `dur`, so the very end shows the last frame rather than black.
    const t = dur > 0 ? Math.min(transport.time, dur - 0.5 / project.fps) : transport.time;
    comp.setSize(project.width * quality, project.height * quality);
    this.syncMedia(project, t, transport.playing);
    try {
      comp.render(project, t, this);
      this.renderError = '';
    } catch (e) {
      // Report a failing frame once rather than on every animation frame.
      const msg = (e as Error).message;
      if (msg !== this.renderError) { this.renderError = msg; console.error('Preview frame failed', e); }
    }
    this.onFrame?.();
  };
  private renderError = '';
  private warmJob = 0;

  /** Compile the shaders the project uses while the app is idle, a few at a time. */
  private scheduleWarm() {
    if (this.warmJob) return;
    const run = () => {
      this.warmJob = 0;
      const comp = this.comp;
      if (comp && !comp.warm(getState().project)) this.warmJob = requestIdleCallback(run, { timeout: 500 });
    };
    this.warmJob = requestIdleCallback(run, { timeout: 500 });
  }

  /** Save the current frame as a PNG blob. */
  async snapshot(): Promise<Blob | null> {
    const c = this.canvas;
    return c ? new Promise((res) => c.toBlob(res, 'image/png')) : null;
  }

  private pickCanvas: HTMLCanvasElement | null = null;
  /**
   * The source colour of a clip at a point given as a fraction of its frame (before crop and
   * flip are applied), averaged over a small patch so video noise doesn't skew it.
   * Reads the original picture, so it works even where a chroma key has already removed it.
   */
  sampleClip(clip: Clip, fx: number, fy: number): string | null {
    const src = this.get(clip);
    if (!src) return null;
    let u = Math.min(1, Math.max(0, fx)), v = Math.min(1, Math.max(0, fy));
    if (clip.flipH) u = 1 - u;
    if (clip.flipV) v = 1 - v;
    const sx = (clip.crop.l + u * (1 - clip.crop.l - clip.crop.r)) * src.w;
    const sy = (clip.crop.t + v * (1 - clip.crop.t - clip.crop.b)) * src.h;
    const R = 2, N = R * 2 + 1;
    const c = this.pickCanvas ??= document.createElement('canvas');
    c.width = N; c.height = N;
    const g = c.getContext('2d', { willReadFrequently: true })!;
    try {
      g.clearRect(0, 0, N, N);
      g.drawImage(src.el as CanvasImageSource, Math.round(sx) - R, Math.round(sy) - R, N, N, 0, 0, N, N);
      const d = g.getImageData(0, 0, N, N).data;
      let r = 0, gr = 0, b = 0, n = 0;
      for (let i = 0; i < d.length; i += 4) { if (d[i + 3] < 8) continue; r += d[i]; gr += d[i + 1]; b += d[i + 2]; n++; }
      if (!n) return null;
      const hex = (x: number) => Math.round(x / n).toString(16).padStart(2, '0');
      return `#${hex(r)}${hex(gr)}${hex(b)}`;
    } catch { return null; }
  }

  /**
   * Sample any pixel on the rendered preview canvas (0..1 across width and height).
   * Used as a fallback when the pointer is not directly inside the selected clip's source frame.
   */
  sampleCanvas(nx: number, ny: number): string | null {
    const src = this.canvas;
    if (!src || !src.width || !src.height) return null;
    const sx = Math.min(src.width - 1, Math.max(0, Math.round(nx * src.width)));
    const sy = Math.min(src.height - 1, Math.max(0, Math.round(ny * src.height)));
    const R = 2, N = R * 2 + 1;
    const c = this.pickCanvas ??= document.createElement('canvas');
    c.width = N; c.height = N;
    const g = c.getContext('2d', { willReadFrequently: true })!;
    try {
      g.clearRect(0, 0, N, N);
      g.drawImage(src, sx - R, sy - R, N, N, 0, 0, N, N);
      const d = g.getImageData(0, 0, N, N).data;
      let r = 0, gr = 0, b = 0, n = 0;
      for (let i = 0; i < d.length; i += 4) { r += d[i]; gr += d[i + 1]; b += d[i + 2]; n++; }
      if (!n) return null;
      const hex = (x: number) => Math.round(x / n).toString(16).padStart(2, '0');
      return `#${hex(r)}${hex(gr)}${hex(b)}`;
    } catch { return null; }
  }
}

export const engine = new Engine();
