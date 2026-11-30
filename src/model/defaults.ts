import type { AudioSettings, Chroma, Clip, ClipType, ColorAdjust, ColorWheels, Curves, HslBands, Mask, Project, TextStyle, Track, TrackKind } from './types';
import { normalizeMotion } from './motion';

export const uid = (p = 'id') => `${p}_${Math.random().toString(36).slice(2, 10)}${Date.now().toString(36).slice(-3)}`;

export const defaultColor = (): ColorAdjust => ({
  exposure: 0, brightness: 0, contrast: 0, saturation: 0, vibrance: 0, temperature: 0, tint: 0,
  highlights: 0, shadows: 0, whites: 0, blacks: 0, hue: 0, fade: 0, sharpen: 0, vignette: 0, grain: 0,
  clarity: 0, dehaze: 0, fillLight: 0, bw: 0, bwTone: 0,
  shadowHue: 0.58, shadowSat: 0, highlightHue: 0.08, highlightSat: 0, splitBalance: 0,
});
export const defaultWheels = (): ColorWheels => ({ lift: [0, 0, 0], gamma: [0, 0, 0], gain: [0, 0, 0] });
export const defaultHsl = (): HslBands => Array.from({ length: 8 }, () => [0, 0, 0] as [number, number, number]);
export const defaultCurves = (): Curves => ({
  rgb: [[0, 0], [1, 1]], r: [[0, 0], [1, 1]], g: [[0, 0], [1, 1]], b: [[0, 0], [1, 1]],
});
export const defaultMask = (): Mask => ({ shape: 'none', x: 0, y: 0, w: 0.6, h: 0.6, rotation: 0, feather: 0.05, invert: false });
export const defaultChroma = (): Chroma => ({ enabled: false, color: '#00ff00', similarity: 0.3, smoothness: 0.1, spill: 0.3 });
export const defaultAudio = (): AudioSettings => ({
  volume: 1, pan: 0, fadeIn: 0, fadeOut: 0, pitch: 0, preservePitch: true,
  eq: Array(10).fill(0), denoise: 0, voice: 'none', reverb: 0, compressor: false, duckOthers: 0,
});
export const defaultText = (text = 'Your text'): TextStyle => ({
  text, font: 'Segoe UI', size: 96, weight: 700, italic: false, underline: false, color: '#ffffff', align: 'center',
  letterSpacing: 0, lineHeight: 1.2, strokeColor: '#000000', strokeWidth: 0,
  shadowColor: '#000000', shadowBlur: 0, shadowX: 0, shadowY: 0,
  bgColor: '#000000', bgOpacity: 0, bgPadding: 24, bgRadius: 12, gradient: false, gradientColor: '#A56FFF',
  stroke2Color: '#A56FFF', stroke2Width: 0, extrudeColor: '#3b1f72', extrudeDepth: 0, uppercase: false, curve: 0,
  bgShape: 'box', gradientAngle: 90, hollow: false, highlightColor: '#F5C542',
});

export function makeClip(type: ClipType, trackId: string, start: number, duration: number, over: Partial<Clip> = {}): Clip {
  return {
    id: uid('clip'), trackId, type, name: type, start, duration, in: 0, srcDur: duration, speed: 1, reverse: false,
    x: 0, y: 0, scale: 1, rotation: 0, opacity: 1, flipH: false, flipV: false,
    crop: { l: 0, t: 0, r: 0, b: 0 }, blend: 'normal', keyframes: {},
    mask: defaultMask(), chroma: defaultChroma(), color: defaultColor(), wheels: defaultWheels(), hsl: defaultHsl(),
    curves: defaultCurves(), filterId: '', filterAmount: 1, lutId: '', lutAmount: 1, effects: [],
    animIn: { kind: 'none', duration: 0.5 }, animOut: { kind: 'none', duration: 0.5 }, animLoop: { kind: 'none', speed: 1, amount: 0.5 },
    audio: defaultAudio(), border: { width: 0, color: '#ffffff', shadow: 0 },
    cutout: { enabled: false, threshold: 0.5, feather: 0.15 },
    faceBlur: { enabled: false, style: 'mosaic', amount: 0.6, expand: 0.25 },
    ...over,
  };
}

export function makeTrack(kind: TrackKind, index: number): Track {
  const label = { video: 'Video', audio: 'Audio', text: 'Text', fx: 'Effects' }[kind];
  return { id: uid('track'), kind, name: `${label} ${index}`, muted: false, hidden: false, locked: false };
}

export const RATIOS: { label: string; w: number; h: number }[] = [
  { label: '16:9', w: 1920, h: 1080 }, { label: '9:16', w: 1080, h: 1920 }, { label: '1:1', w: 1080, h: 1080 },
  { label: '4:3', w: 1440, h: 1080 }, { label: '4:5', w: 1080, h: 1350 }, { label: '21:9', w: 2520, h: 1080 },
];

export function makeProject(name = 'Untitled project'): Project {
  const now = Date.now();
  return {
    id: uid('proj'), name, width: 1920, height: 1080, fps: 30,
    background: { type: 'color', color: '#000000', blur: 0.5 },
    media: [], clips: [], markers: [], luts: [], fonts: [],
    tracks: [makeTrack('text', 1), makeTrack('video', 1), makeTrack('audio', 1)],
    magnet: true, snap: true, createdAt: now, updatedAt: now,
  };
}

/** Fill in fields added in later versions, so older projects open with sensible defaults. */
export function normalizeProject(p: Project): Project {
  p.fonts ??= [];
  p.luts ??= [];
  p.markers ??= [];
  const base = makeClip('video', '', 0, 1);
  for (const c of p.clips) {
    for (const [k, v] of Object.entries(base)) {
      const key = k as keyof Clip;
      if (c[key] === undefined && key !== 'text' && key !== 'speedCurve' && key !== 'transition' && key !== 'mediaId' && key !== 'sticker') {
        (c as unknown as Record<string, unknown>)[key] = structuredClone(v);
      }
    }
    c.color = { ...defaultColor(), ...c.color };
    c.cutout = { ...base.cutout, ...c.cutout };
    c.faceBlur = { ...base.faceBlur, ...c.faceBlur };
    c.animLoop = { ...base.animLoop, ...c.animLoop };
    if (c.text) c.text = { ...defaultText(), ...c.text };
    if (c.motion) c.motion = normalizeMotion(c.motion);
  }
  return p;
}
