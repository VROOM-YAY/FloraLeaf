import type { AnimKind, BlendMode, Clip, ColorAdjust, CurvePoint, Curves, Lut, MaskShape, Project } from '../model/types';
import { clamp, clipEnd, easeOutBack, easeOutCubic, evalProp, hexToRgb, lerp, sourceTime } from '../model/time';
import { EFFECT_BY_ID, FILTER_BY_ID, TRANSITIONS, TRANSITION_BY_ID } from './effects';
import { FRAG_BLEND, FRAG_BLIT, FRAG_LAYER, VERT_FULL, VERT_LAYER, fxFragment, transFragment } from './shaders';
import { NO_TEXT_ANIM, renderSticker, renderText, textCacheKey, type TextAnim } from './text';
import { motionCacheKey, renderMotion, resolveMotion } from './motion';
import { detectFaces, personMask } from '../ai/vision';

export interface FrameSource { el: TexImageSource; w: number; h: number; /** Same key means the upload can be skipped. */ key?: string; }
export interface SourceProvider { get(clip: Clip, local: number): FrameSource | null; }

interface Target { fbo: WebGLFramebuffer; tex: WebGLTexture; }
interface Prog { p: WebGLProgram; u: Map<string, WebGLUniformLocation | null>; }

const BLEND_IDS: Record<BlendMode, number> = {
  normal: 0, multiply: 1, screen: 2, overlay: 3, darken: 4, lighten: 5, colorDodge: 6, colorBurn: 7,
  hardLight: 8, softLight: 9, difference: 10, exclusion: 11, add: 12, linearBurn: 13,
};
const MASK_IDS: Record<MaskShape, number> = { none: 0, linear: 1, mirror: 2, circle: 3, rectangle: 4, heart: 5, star: 6 };
const COLOR_KEYS: (keyof ColorAdjust)[] = [
  'exposure', 'brightness', 'contrast', 'saturation', 'vibrance', 'temperature', 'tint', 'highlights', 'shadows',
  'whites', 'blacks', 'hue', 'fade', 'sharpen', 'vignette', 'grain',
  'clarity', 'dehaze', 'fillLight', 'bw', 'bwTone', 'shadowHue', 'shadowSat', 'highlightHue', 'highlightSat', 'splitBalance',
];

export interface AnimatedTransform {
  x: number; y: number; scale: number; rotation: number; opacity: number; blur: number;
  /** Extra horizontal and vertical squash, for flips and stretches. */
  sx: number; sy: number;
  /** Left-to-right reveal, 0..1. */
  wipe: number;
  /** Outline-then-fill progress for shape stickers, 0..1. */
  draw: number;
  text: TextAnim;
}

export const LETTER_ANIMS = new Set<AnimKind>([
  'lettersPop', 'lettersDrop', 'lettersRise', 'lettersFade', 'lettersZoom', 'lettersSpin', 'lettersFlip', 'lettersWave', 'wordByWord', 'scramble',
  'wordPop', 'lettersRoll', 'lettersShake', 'lettersFlash', 'lettersTumble', 'lettersBlur', 'lettersSlide', 'lettersElastic', 'lettersGlow',
  'lettersSwing', 'lettersSplit', 'lettersRandom', 'lettersSqueeze',
]);
const fract = (v: number) => v - Math.floor(v);
/** Like fract, but whole numbers above zero map to 1, so a roll ends at its end, not its start. */
const cycle = (v: number) => (v <= 0 ? 0 : v - Math.ceil(v) + 1);
const hash1 = (n: number) => fract(Math.sin(n * 91.3458) * 47453.5453);
const elastic = (t: number) => (t <= 0 ? 0 : t >= 1 ? 1 : 1 - Math.cos(t * Math.PI * 4.5) * Math.exp(-t * 6));

/** Keyframes plus in, out and loop animations, evaluated at clip-local time. */
export function animatedTransform(clip: Clip, local: number): AnimatedTransform {
  const r: AnimatedTransform = {
    x: evalProp(clip, 'x', local), y: evalProp(clip, 'y', local), scale: evalProp(clip, 'scale', local),
    rotation: evalProp(clip, 'rotation', local), opacity: evalProp(clip, 'opacity', local), blur: 0,
    sx: 1, sy: 1, wipe: 1, draw: 1, text: { ...NO_TEXT_ANIM, clipP: clamp(local / Math.max(1e-6, clip.duration), 0, 1) },
  };
  const apply = (kind: AnimKind, p: number) => {
    const e = easeOutCubic(p), m = 1 - e;
    if (LETTER_ANIMS.has(kind)) {
      // Letter animations are drawn by the text renderer. A clip that is not text just fades.
      if (clip.type === 'text') r.text = { ...r.text, kind, p };
      else r.opacity *= p;
      return;
    }
    switch (kind) {
      case 'fade': r.opacity *= p; break;
      case 'slideLeft': r.x += m; r.opacity *= Math.min(1, p * 3); break;
      case 'slideRight': r.x -= m; r.opacity *= Math.min(1, p * 3); break;
      case 'slideUp': r.y += m; r.opacity *= Math.min(1, p * 3); break;
      case 'slideDown': r.y -= m; r.opacity *= Math.min(1, p * 3); break;
      case 'zoomIn': r.scale *= lerp(0.4, 1, e); r.opacity *= p; break;
      case 'zoomOut': r.scale *= lerp(1.6, 1, e); r.opacity *= p; break;
      case 'spin': r.rotation += m * 200; r.scale *= e; break;
      case 'bounce': r.scale *= Math.max(0, easeOutBack(p)); break;
      case 'blurIn': r.blur = Math.max(r.blur, m * 0.5); r.opacity *= p; break;
      case 'typewriter': r.text = { ...r.text, reveal: Math.min(r.text.reveal, p) }; break;
      case 'flipX': r.sx *= Math.max(0.001, Math.sin((e * Math.PI) / 2)); break;
      case 'flipY': r.sy *= Math.max(0.001, Math.sin((e * Math.PI) / 2)); break;
      case 'swingIn': r.rotation += Math.sin(p * Math.PI * 3) * m * 25; r.opacity *= Math.min(1, p * 4); break;
      case 'rollIn': r.x -= m * 1.2; r.rotation -= m * 360; r.opacity *= Math.min(1, p * 3); break;
      case 'dropIn': r.y -= (1 - Math.min(1, easeOutBack(p))) * 0.8; r.opacity *= Math.min(1, p * 4); break;
      case 'stretch': r.sx *= lerp(2.2, 1, e); r.sy *= lerp(0.3, 1, e); r.opacity *= Math.min(1, p * 3); break;
      case 'wipeIn': r.wipe = Math.min(r.wipe, e); break;
      case 'fadeSlideUp': r.y += m * 0.12; r.opacity *= p; break;
      case 'rotateZoom': r.rotation -= m * 90; r.scale *= lerp(0.3, 1, e); r.opacity *= Math.min(1, p * 2); break;
      case 'boom': {
        // Lands big, overshoots small, settles with a short shake.
        r.scale *= lerp(2.2, 1, easeOutBack(p));
        r.x += Math.sin(p * 70) * (1 - p) * 0.012; r.y += Math.cos(p * 63) * (1 - p) * 0.012;
        r.opacity *= Math.min(1, p * 5);
        break;
      }
      case 'blurZoom': r.blur = Math.max(r.blur, m * 0.4); r.scale *= lerp(1.35, 1, e); r.opacity *= p; break;
      case 'glitchIn': {
        const step = Math.floor(p * 18);
        r.x += (hash1(step) - 0.5) * 0.1 * m;
        r.opacity *= p > 0.8 || hash1(step + 7) > 0.35 ? 1 : 0.15;
        break;
      }
      case 'expand': r.sx *= Math.max(0.001, e); r.opacity *= Math.min(1, p * 3); break;
      case 'flipDown': r.sy *= Math.max(0.001, Math.sin((e * Math.PI) / 2)); r.y -= m * 0.04; break;
      case 'elastic': r.scale *= Math.max(0, elastic(p)); break;
      case 'drawOn':
        // Shape stickers trace their outline; anything else reveals left to right.
        if (clip.type === 'sticker') r.draw = Math.min(r.draw, p);
        else r.wipe = Math.min(r.wipe, e);
        break;
    }
  };
  if (clip.animIn.kind !== 'none' && clip.animIn.duration > 0 && local < clip.animIn.duration) apply(clip.animIn.kind, clamp(local / clip.animIn.duration, 0, 1));
  const left = clip.duration - local;
  if (clip.animOut.kind !== 'none' && clip.animOut.duration > 0 && left < clip.animOut.duration) apply(clip.animOut.kind, clamp(left / clip.animOut.duration, 0, 1));

  const loop = clip.animLoop;
  if (loop && loop.kind !== 'none' && loop.amount > 0) {
    const t = local * loop.speed, a = loop.amount;
    switch (loop.kind) {
      case 'pulse': r.scale *= 1 + Math.sin(t * Math.PI * 2) * 0.08 * a; break;
      case 'heartbeat': { const q = fract(t); r.scale *= 1 + (Math.exp(-q * 18) + 0.6 * Math.exp(-Math.abs(q - 0.22) * 18)) * 0.12 * a; break; }
      case 'float': r.y += Math.sin(t * Math.PI * 2 * 0.5) * 0.025 * a; break;
      case 'wiggle': r.rotation += Math.sin(t * Math.PI * 2 * 3) * 6 * a; break;
      case 'swing': r.rotation += Math.sin(t * Math.PI * 2 * 0.6) * 14 * a; break;
      case 'shake': r.x += (Math.sin(t * 61.7) * Math.sin(t * 17.3)) * 0.012 * a; r.y += (Math.sin(t * 47.1) * Math.sin(t * 23.9)) * 0.012 * a; break;
      case 'spin': r.rotation += t * 90 * a * 2; break;
      case 'flicker': r.opacity *= 1 - a * 0.6 * (Math.sin(t * 40) * Math.sin(t * 13.7) > 0.3 ? 1 : 0); break;
      case 'breathe': { const b = 0.5 + 0.5 * Math.sin(t * Math.PI * 2 * 0.5); r.scale *= 1 + b * 0.05 * a; r.opacity *= 1 - (1 - b) * 0.3 * a; break; }
      case 'jelly': { const j = Math.sin(t * Math.PI * 2 * 1.5); r.sx *= 1 + j * 0.09 * a; r.sy *= 1 - j * 0.09 * a; break; }
      case 'orbit': r.x += Math.cos(t * Math.PI) * 0.03 * a; r.y += Math.sin(t * Math.PI) * 0.03 * a; break;
      case 'credits': {
        // Rolls from below the frame to above it over the clip's length.
        r.y += (0.5 - cycle(r.text.clipP * loop.speed)) * 2 * (0.6 + a * 0.6);
        break;
      }
      case 'marquee': r.x += (0.5 - cycle(r.text.clipP * loop.speed)) * 2 * (0.6 + a * 0.6); break;
      case 'blink': if (fract(t) >= 0.5) r.opacity *= 1 - a; break;
      case 'tilt': r.sx *= 1 - (0.5 + 0.5 * Math.sin(t * Math.PI)) * 0.35 * a; r.rotation += Math.sin(t * Math.PI) * 3 * a; break;
      default: r.text = { ...r.text, loop: loop.kind, loopT: t, loopAmount: a }; break;
    }
  }
  return r;
}

/** Colour values after keyframes and the chosen filter look. */
export function effectiveColor(clip: Clip, local: number): ColorAdjust {
  const out = { ...clip.color };
  for (const k of COLOR_KEYS) out[k] = evalProp(clip, `color.${k}`, local);
  const f = clip.filterId ? FILTER_BY_ID.get(clip.filterId) : undefined;
  if (f) for (const [k, v] of Object.entries(f.adjust)) out[k as keyof ColorAdjust] += v * clip.filterAmount;
  return out;
}

export function curveValues(points: CurvePoint[]): Float32Array {
  const pts = [...points].sort((a, b) => a[0] - b[0]);
  const n = pts.length;
  const out = new Float32Array(256);
  // Catmull-Rom through the control points, clamped to the valid range.
  for (let i = 0; i < 256; i++) {
    const x = i / 255;
    let j = 0;
    while (j < n - 2 && x > pts[j + 1][0]) j++;
    const p1 = pts[j], p2 = pts[Math.min(n - 1, j + 1)];
    const p0 = pts[Math.max(0, j - 1)], p3 = pts[Math.min(n - 1, j + 2)];
    const u = clamp((x - p1[0]) / Math.max(1e-5, p2[0] - p1[0]), 0, 1);
    const y = 0.5 * (2 * p1[1] + (-p0[1] + p2[1]) * u + (2 * p0[1] - 5 * p1[1] + 4 * p2[1] - p3[1]) * u * u + (-p0[1] + 3 * p1[1] - 3 * p2[1] + p3[1]) * u * u * u);
    out[i] = clamp(x < pts[0][0] ? pts[0][1] : x > pts[n - 1][0] ? pts[n - 1][1] : y, 0, 1);
  }
  return out;
}

const isIdentityCurve = (p: CurvePoint[]) => p.length === 2 && p[0][0] === 0 && p[0][1] === 0 && p[1][0] === 1 && p[1][1] === 1;
const curvesAreIdentity = (c: Curves) => isIdentityCurve(c.rgb) && isIdentityCurve(c.r) && isIdentityCurve(c.g) && isIdentityCurve(c.b);

export class Compositor {
  readonly canvas: HTMLCanvasElement | OffscreenCanvas;
  private gl: WebGL2RenderingContext;
  private W = 0;
  private H = 0;
  private quad: WebGLVertexArrayObject;
  private layer: Prog;
  private blend: Prog;
  private blit: Prog;
  private fx = new Map<string, Prog>();
  private tr = new Map<string, Prog>();
  private free: Target[] = [];
  private all: Target[] = [];
  private textures = new Map<string, { tex: WebGLTexture; key?: string; w: number; h: number }>();
  private curveTex = new Map<string, WebGLTexture>();
  private segTex = new Map<string, WebGLTexture>();
  private lutTex = new Map<string, WebGLTexture>();
  private blankCurve: WebGLTexture;
  private blankLut: WebGLTexture;
  /** Stands in when a cached texture is reused and no upload will happen. */
  private blankSource = document.createElement('canvas');

  constructor(canvas: HTMLCanvasElement | OffscreenCanvas) {
    this.canvas = canvas;
    const gl = canvas.getContext('webgl2', { alpha: false, antialias: false, preserveDrawingBuffer: true, premultipliedAlpha: false }) as WebGL2RenderingContext | null;
    if (!gl) throw new Error('WebGL2 is not available on this device');
    this.gl = gl;
    this.quad = gl.createVertexArray()!;
    gl.bindVertexArray(this.quad);
    const buf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([0, 0, 1, 0, 0, 1, 1, 1]), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    this.layer = this.program(VERT_LAYER, FRAG_LAYER);
    this.blend = this.program(VERT_FULL, FRAG_BLEND);
    this.blit = this.program(VERT_FULL, FRAG_BLIT);
    this.blankCurve = this.makeTex();
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(4));
    this.blankLut = gl.createTexture()!;
    gl.bindTexture(gl.TEXTURE_3D, this.blankLut);
    gl.texImage3D(gl.TEXTURE_3D, 0, gl.RGBA, 1, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(4));
    gl.texParameteri(gl.TEXTURE_3D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_3D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
  }

  private program(vs: string, fs: string): Prog {
    const gl = this.gl;
    const compile = (type: number, src: string) => {
      const s = gl.createShader(type)!;
      gl.shaderSource(s, src);
      gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(`Shader error: ${gl.getShaderInfoLog(s)}`);
      return s;
    };
    const p = gl.createProgram()!;
    gl.attachShader(p, compile(gl.VERTEX_SHADER, vs));
    gl.attachShader(p, compile(gl.FRAGMENT_SHADER, fs));
    gl.bindAttribLocation(p, 0, 'aPos');
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(`Link error: ${gl.getProgramInfoLog(p)}`);
    return { p, u: new Map() };
  }

  private loc(pr: Prog, name: string) {
    if (!pr.u.has(name)) pr.u.set(name, this.gl.getUniformLocation(pr.p, name));
    return pr.u.get(name)!;
  }

  private makeTex() {
    const gl = this.gl;
    const t = gl.createTexture()!;
    gl.bindTexture(gl.TEXTURE_2D, t);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    return t;
  }

  private makeTarget(): Target {
    const gl = this.gl;
    const tex = this.makeTex();
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, this.W, this.H, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
    const fbo = gl.createFramebuffer()!;
    gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
    const t = { fbo, tex };
    this.all.push(t);
    return t;
  }

  private acquire(): Target { return this.free.pop() ?? this.makeTarget(); }
  private release(t: Target) { this.free.push(t); }

  setSize(w: number, h: number) {
    w = Math.max(2, Math.round(w / 2) * 2);
    h = Math.max(2, Math.round(h / 2) * 2);
    if (w === this.W && h === this.H) return;
    const gl = this.gl;
    for (const t of this.all) { gl.deleteFramebuffer(t.fbo); gl.deleteTexture(t.tex); }
    this.all = []; this.free = [];
    this.W = w; this.H = h;
    this.canvas.width = w; this.canvas.height = h;
    // Text bitmaps depend on render size, so cached uploads are stale now.
    for (const t of this.textures.values()) t.key = undefined;
  }

  private drawFull(target: Target | null) {
    const gl = this.gl;
    gl.bindFramebuffer(gl.FRAMEBUFFER, target ? target.fbo : null);
    gl.viewport(0, 0, this.W, this.H);
    gl.bindVertexArray(this.quad);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
  }

  private bind(unit: number, tex: WebGLTexture, pr: Prog, name: string) {
    const gl = this.gl;
    gl.activeTexture(gl.TEXTURE0 + unit);
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.uniform1i(this.loc(pr, name), unit);
  }

  private upload(id: string, src: FrameSource) {
    const gl = this.gl;
    let entry = this.textures.get(id);
    if (!entry) { entry = { tex: this.makeTex(), w: 0, h: 0 }; this.textures.set(id, entry); }
    if (src.key && entry.key === src.key) return entry;
    gl.bindTexture(gl.TEXTURE_2D, entry.tex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, src.el);
    entry.key = src.key; entry.w = src.w; entry.h = src.h;
    return entry;
  }

  private curveTexture(c: Curves): WebGLTexture {
    const key = JSON.stringify(c);
    let tex = this.curveTex.get(key);
    if (tex) return tex;
    const master = curveValues(c.rgb);
    const ch = [curveValues(c.r), curveValues(c.g), curveValues(c.b)];
    const px = new Uint8Array(256 * 4);
    for (let i = 0; i < 256; i++) {
      const m = Math.round(master[i] * 255);
      for (let k = 0; k < 3; k++) px[i * 4 + k] = Math.round(ch[k][m] * 255);
      px[i * 4 + 3] = 255;
    }
    tex = this.makeTex();
    this.gl.texImage2D(this.gl.TEXTURE_2D, 0, this.gl.RGBA, 256, 1, 0, this.gl.RGBA, this.gl.UNSIGNED_BYTE, px);
    if (this.curveTex.size > 64) {
      for (const old of this.curveTex.values()) this.gl.deleteTexture(old);
      this.curveTex.clear();
    }
    this.curveTex.set(key, tex);
    return tex;
  }

  private lutTexture(lut: Lut): WebGLTexture {
    const gl = this.gl;
    let tex = this.lutTex.get(lut.id);
    if (tex) return tex;
    const raw = Uint8Array.from(atob(lut.data), (c) => c.charCodeAt(0));
    const n = lut.size;
    const px = new Uint8Array(n * n * n * 4);
    for (let i = 0; i < n * n * n; i++) { px[i * 4] = raw[i * 3]; px[i * 4 + 1] = raw[i * 3 + 1]; px[i * 4 + 2] = raw[i * 3 + 2]; px[i * 4 + 3] = 255; }
    tex = gl.createTexture()!;
    gl.bindTexture(gl.TEXTURE_3D, tex);
    gl.texImage3D(gl.TEXTURE_3D, 0, gl.RGBA, n, n, n, 0, gl.RGBA, gl.UNSIGNED_BYTE, px);
    for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_R, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_3D, k, v);
    this.lutTex.set(lut.id, tex);
    return tex;
  }

  private setGrade(pr: Prog, clip: Clip, local: number, project: Project) {
    const gl = this.gl;
    const col = effectiveColor(clip, local);
    gl.uniform1fv(this.loc(pr, 'uC'), COLOR_KEYS.map((k) => col[k]));
    gl.uniform3fv(this.loc(pr, 'uLift'), clip.wheels.lift);
    gl.uniform3fv(this.loc(pr, 'uGamma'), clip.wheels.gamma);
    gl.uniform3fv(this.loc(pr, 'uGain'), clip.wheels.gain);
    gl.uniform3fv(this.loc(pr, 'uHsl'), clip.hsl.flat());
    const useCurve = !curvesAreIdentity(clip.curves);
    gl.uniform1f(this.loc(pr, 'uUseCurve'), useCurve ? 1 : 0);
    this.bind(1, useCurve ? this.curveTexture(clip.curves) : this.blankCurve, pr, 'uCurve');
    const lut = clip.lutId ? project.luts.find((l) => l.id === clip.lutId) : undefined;
    gl.activeTexture(gl.TEXTURE2);
    gl.bindTexture(gl.TEXTURE_3D, lut ? this.lutTexture(lut) : this.blankLut);
    gl.uniform1i(this.loc(pr, 'uLut'), 2);
    gl.uniform1f(this.loc(pr, 'uLutAmt'), lut ? clip.lutAmount : 0);
  }

  private neutralLayerState(pr: Prog) {
    const gl = this.gl;
    gl.uniform4f(this.loc(pr, 'uCrop'), 0, 0, 0, 0);
    gl.uniform2f(this.loc(pr, 'uFlip'), 0, 0);
    gl.uniform4f(this.loc(pr, 'uChroma'), 0, 0, 0, 0);
    gl.uniform4f(this.loc(pr, 'uMaskA'), 0, 0, 1, 1);
    gl.uniform4f(this.loc(pr, 'uMaskB'), 0, 0, 0, 0);
    gl.uniform1f(this.loc(pr, 'uBorderW'), 0);
    gl.uniform1f(this.loc(pr, 'uShadow'), 0);
    gl.uniform1f(this.loc(pr, 'uOpacity'), 1);
    gl.uniform2f(this.loc(pr, 'uTexel'), 1 / this.W, 1 / this.H);
    gl.uniform2f(this.loc(pr, 'uCanvas'), this.W, this.H);
    gl.uniform2f(this.loc(pr, 'uCenter'), this.W / 2, this.H / 2);
    gl.uniform2f(this.loc(pr, 'uHalf'), this.W / 2, this.H / 2);
    gl.uniform1f(this.loc(pr, 'uRot'), 0);
    gl.uniform1f(this.loc(pr, 'uAspect'), this.W / this.H);
    gl.uniform1f(this.loc(pr, 'uWipe'), 1.01);
    gl.uniform3f(this.loc(pr, 'uSegP'), 0, 0.5, 0.1);
    gl.uniform1i(this.loc(pr, 'uFaceCount'), 0);
    // Every sampler needs a texture bound, even when the feature is off.
    this.bind(3, this.blankCurve, pr, 'uSeg');
  }

  private clipSource(clip: Clip, local: number, project: Project, provider: SourceProvider, anim: AnimatedTransform): FrameSource | null {
    if (clip.type === 'text' && clip.text) {
      const key = textCacheKey(clip, this.W, this.H, anim.text);
      // Drawing text is expensive, so skip it entirely when the texture is already current.
      const entry = this.textures.get(`c:${clip.id}`);
      if (entry?.key === key) return { el: this.blankSource, w: this.W, h: this.H, key };
      return { el: renderText(clip, this.W, this.H, project.height, anim.text), w: this.W, h: this.H, key };
    }
    if (clip.type === 'sticker' && clip.sticker) {
      const draw = anim.draw >= 0.999 ? 1 : Math.round(anim.draw * 120) / 120;
      const key = `${clip.sticker}:${clip.stickerColor ?? ''}:${draw}`;
      const entry = this.textures.get(`c:${clip.id}`);
      if (entry?.key === key) return { el: this.blankSource, w: 512, h: 512, key };
      return { el: renderSticker(clip.sticker, clip.stickerColor, draw), w: 512, h: 512, key };
    }
    if (clip.type === 'motion' && clip.motion) {
      const scene = resolveMotion(clip, local);
      const time = clip.in + local, end = clip.in + clip.duration + (scene.tail ?? 0);
      const key = motionCacheKey(scene, time, end, this.W, this.H);
      const entry = this.textures.get(`c:${clip.id}`);
      if (entry?.key === key) return { el: this.blankSource, w: this.W, h: this.H, key };
      return { el: renderMotion(scene, time, end, this.W, this.H), w: this.W, h: this.H, key };
    }
    return provider.get(clip, local);
  }

  /** Person mask and face boxes from the on-device models, computed once per source frame. */
  private applyVision(pr: Prog, clip: Clip, local: number, src: FrameSource | null) {
    const gl = this.gl;
    if (!src || !(clip.type === 'video' || clip.type === 'image')) return;
    const frameKey = `${clip.id}:${clip.type === 'video' ? sourceTime(clip, local).toFixed(3) : 'still'}`;
    if (clip.cutout?.enabled) {
      const m = personMask(frameKey, src.el);
      let tex = this.segTex.get(clip.id);
      if (m) {
        if (!tex) { tex = this.makeTex(); this.segTex.set(clip.id, tex); }
        gl.bindTexture(gl.TEXTURE_2D, tex);
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.LUMINANCE, m.w, m.h, 0, gl.LUMINANCE, gl.UNSIGNED_BYTE, m.data);
      }
      if (tex) {
        this.bind(3, tex, pr, 'uSeg');
        gl.uniform3f(this.loc(pr, 'uSegP'), 1, clip.cutout.threshold, Math.max(0.01, clip.cutout.feather * 0.5));
      }
    }
    if (clip.faceBlur?.enabled) {
      const faces = detectFaces(frameKey, clip.id, local, src.el, src.w, src.h) ?? [];
      const grow = 1 + clip.faceBlur.expand;
      const data = new Float32Array(24);
      faces.slice(0, 6).forEach((f, i) => data.set([f.x, f.y, f.w * grow, f.h * grow * 1.15], i * 4));
      gl.uniform4fv(this.loc(pr, 'uFaces'), data);
      gl.uniform1i(this.loc(pr, 'uFaceCount'), Math.min(6, faces.length));
      gl.uniform2f(this.loc(pr, 'uFaceP'), { mosaic: 0, blur: 1, solid: 2 }[clip.faceBlur.style], clip.faceBlur.amount);
    }
  }

  /** Draw one clip with transform, grading, mask and effects. Caller releases the returned target. */
  private renderClip(clip: Clip, local: number, t: number, project: Project, provider: SourceProvider): Target | null {
    const gl = this.gl;
    const anim = animatedTransform(clip, local);
    const src = this.clipSource(clip, local, project, provider, anim);
    const cached = this.textures.get(clip.mediaId ? `m:${clip.id}` : `c:${clip.id}`);
    if (!src && !cached) return null;
    const texId = clip.mediaId ? `m:${clip.id}` : `c:${clip.id}`;
    const entry = src ? this.upload(texId, src) : cached!;
    const W = this.W, H = this.H;
    const cw = entry.w * (1 - clip.crop.l - clip.crop.r), ch = entry.h * (1 - clip.crop.t - clip.crop.b);
    const fit = Math.min(W / Math.max(1, cw), H / Math.max(1, ch)) * anim.scale;
    const hw = (cw * fit * anim.sx) / 2, hh = (ch * fit * anim.sy) / 2;
    const cx = W / 2 + anim.x * W, cy = H / 2 + anim.y * H;
    const rot = (anim.rotation * Math.PI) / 180;

    const out = this.acquire();
    gl.bindFramebuffer(gl.FRAMEBUFFER, out.fbo);
    gl.viewport(0, 0, W, H);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);

    const pr = this.layer;
    gl.useProgram(pr.p);
    this.neutralLayerState(pr);
    this.bind(0, entry.tex, pr, 'uTex');
    this.setGrade(pr, clip, local, project);
    gl.uniform1f(this.loc(pr, 'uTime'), t);
    gl.uniform1f(this.loc(pr, 'uOpacity'), clamp(anim.opacity, 0, 1));
    gl.uniform2f(this.loc(pr, 'uCenter'), cx, cy);
    gl.uniform1f(this.loc(pr, 'uRot'), rot);
    gl.uniform1f(this.loc(pr, 'uAspect'), hw / Math.max(1, hh));
    gl.uniform4f(this.loc(pr, 'uCrop'), clip.crop.l, clip.crop.t, clip.crop.r, clip.crop.b);
    gl.uniform2f(this.loc(pr, 'uFlip'), clip.flipH ? 1 : 0, clip.flipV ? 1 : 0);
    gl.uniform2f(this.loc(pr, 'uTexel'), 1 / Math.max(1, entry.w), 1 / Math.max(1, entry.h));
    const k = clip.chroma;
    gl.uniform4f(this.loc(pr, 'uChroma'), k.enabled ? 1 : 0, k.similarity, k.smoothness, k.spill);
    gl.uniform3fv(this.loc(pr, 'uKey'), hexToRgb(k.color));
    const m = clip.mask;
    gl.uniform4f(this.loc(pr, 'uMaskA'), m.x, m.y, m.w, m.h);
    gl.uniform4f(this.loc(pr, 'uMaskB'), MASK_IDS[m.shape], m.rotation, m.feather, m.invert ? 1 : 0);
    gl.uniform1f(this.loc(pr, 'uWipe'), anim.wipe >= 1 ? 1.01 : anim.wipe);
    this.applyVision(pr, clip, local, src);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    if (clip.border.shadow > 0) {
      gl.uniform1f(this.loc(pr, 'uShadow'), clip.border.shadow);
      gl.uniform2f(this.loc(pr, 'uCenter'), cx + W * 0.008, cy + W * 0.008);
      gl.uniform2f(this.loc(pr, 'uHalf'), hw * 1.05, hh * 1.05);
      gl.bindVertexArray(this.quad);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
      gl.uniform1f(this.loc(pr, 'uShadow'), 0);
      gl.uniform2f(this.loc(pr, 'uCenter'), cx, cy);
    }
    gl.uniform2f(this.loc(pr, 'uHalf'), hw, hh);
    const bc = hexToRgb(clip.border.color);
    gl.uniform4f(this.loc(pr, 'uBorder'), bc[0], bc[1], bc[2], 1);
    gl.uniform1f(this.loc(pr, 'uBorderW'), clip.border.width);
    gl.bindVertexArray(this.quad);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    gl.disable(gl.BLEND);

    let cur = out;
    for (const e of clip.effects) if (e.enabled) cur = this.runEffect(e.effectId, e.params, cur, t);
    if (anim.blur > 0) cur = this.runEffect('blur', { amount: anim.blur }, cur, t);
    return cur;
  }

  private fxProgram(id: string, glsl: string) {
    let pr = this.fx.get(id);
    if (!pr) { pr = this.program(VERT_FULL, fxFragment(glsl)); this.fx.set(id, pr); }
    return pr;
  }

  private trProgram(id: string, glsl: string) {
    let pr = this.tr.get(id);
    if (!pr) { pr = this.program(VERT_FULL, transFragment(glsl)); this.tr.set(id, pr); }
    return pr;
  }

  /**
   * Compile the effect and transition programs a project uses ahead of time, a few at a
   * time, so the first frame that needs one does not stall. Returns true when all are ready.
   */
  warm(project: Project, budgetMs = 6): boolean {
    const started = performance.now();
    const wanted: [string, 'fx' | 'tr'][] = [];
    for (const c of project.clips) {
      for (const e of c.effects) if (e.enabled) wanted.push([e.effectId, 'fx']);
      if (c.transition) wanted.push([c.transition.type, 'tr']);
      if (['blurIn', 'blurZoom'].includes(c.animIn.kind) || ['blurIn', 'blurZoom'].includes(c.animOut.kind)) wanted.push(['blur', 'fx']);
    }
    if (project.background.type === 'blur') wanted.push(['blur', 'fx']);
    for (const [id, kind] of wanted) {
      if (kind === 'fx' ? this.fx.has(id) : this.tr.has(id)) continue;
      if (performance.now() - started > budgetMs) return false;
      try {
        const def = kind === 'fx' ? EFFECT_BY_ID.get(id) : TRANSITION_BY_ID.get(id);
        if (def) { if (kind === 'fx') this.fxProgram(id, def.glsl); else this.trProgram(id, def.glsl); }
      } catch (e) { console.warn(`Could not prepare ${id}`, e); }
    }
    return true;
  }

  private runEffect(effectId: string, params: Record<string, number>, input: Target, t: number): Target {
    const def = EFFECT_BY_ID.get(effectId);
    if (!def) return input;
    const gl = this.gl;
    const pr = this.fxProgram(effectId, def.glsl);
    const out = this.acquire();
    gl.useProgram(pr.p);
    this.bind(0, input.tex, pr, 'uTex');
    gl.uniform2f(this.loc(pr, 'uRes'), this.W, this.H);
    gl.uniform1f(this.loc(pr, 'uTime'), t);
    def.params.forEach((q, i) => gl.uniform1f(this.loc(pr, `P${i}`), params[q.key] ?? q.def));
    this.drawFull(out);
    this.release(input);
    return out;
  }

  private runTransition(type: string, a: Target, b: Target, p: number): Target {
    const def = TRANSITION_BY_ID.get(type) ?? TRANSITIONS[0];
    const gl = this.gl;
    const pr = this.trProgram(def.id, def.glsl);
    const out = this.acquire();
    gl.useProgram(pr.p);
    this.bind(0, a.tex, pr, 'uA');
    this.bind(1, b.tex, pr, 'uB');
    gl.uniform2f(this.loc(pr, 'uRes'), this.W, this.H);
    gl.uniform1f(this.loc(pr, 'uT'), p);
    this.drawFull(out);
    this.release(a); this.release(b);
    return out;
  }

  private composite(acc: Target, layer: Target, mode: BlendMode): Target {
    const gl = this.gl;
    const out = this.acquire();
    const pr = this.blend;
    gl.useProgram(pr.p);
    this.bind(0, acc.tex, pr, 'uDst');
    this.bind(1, layer.tex, pr, 'uSrc');
    gl.uniform1i(this.loc(pr, 'uMode'), BLEND_IDS[mode]);
    this.drawFull(out);
    this.release(acc); this.release(layer);
    return out;
  }

  /** Effect, filter and adjustment clips act on everything beneath them. */
  private applyToStack(clip: Clip, local: number, t: number, project: Project, acc: Target): Target {
    const gl = this.gl;
    let cur = acc;
    const graded = clip.type !== 'effect';
    if (graded) {
      const out = this.acquire();
      const pr = this.layer;
      gl.useProgram(pr.p);
      this.neutralLayerState(pr);
      this.bind(0, cur.tex, pr, 'uTex');
      this.setGrade(pr, clip, local, project);
      gl.uniform1f(this.loc(pr, 'uTime'), t);
      this.drawFull(out);
      this.release(cur);
      cur = out;
    }
    for (const e of clip.effects) if (e.enabled) cur = this.runEffect(e.effectId, e.params, cur, t);
    return cur;
  }

  /** Fill behind the main track with a blurred, cover-fit copy of the active clip. */
  private blurBackground(acc: Target, clip: Clip, local: number, t: number, project: Project, provider: SourceProvider): Target {
    const gl = this.gl;
    const src = provider.get(clip, local);
    if (!src) return acc;
    const entry = this.upload(`m:${clip.id}`, src);
    const out = this.acquire();
    gl.bindFramebuffer(gl.FRAMEBUFFER, out.fbo);
    gl.viewport(0, 0, this.W, this.H);
    const pr = this.layer;
    gl.useProgram(pr.p);
    this.neutralLayerState(pr);
    this.bind(0, entry.tex, pr, 'uTex');
    const neutral: Clip = { ...clip, color: { ...clip.color }, keyframes: {}, filterId: '' };
    this.setGrade(pr, neutral, local, project);
    const cover = Math.max(this.W / entry.w, this.H / entry.h);
    gl.uniform2f(this.loc(pr, 'uHalf'), (entry.w * cover) / 2, (entry.h * cover) / 2);
    gl.uniform1f(this.loc(pr, 'uTime'), t);
    gl.bindVertexArray(this.quad);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    this.release(acc);
    return this.runEffect('blur', { amount: project.background.blur }, out, t);
  }

  render(project: Project, t: number, provider: SourceProvider) {
    const gl = this.gl;
    let acc = this.acquire();
    const bg = hexToRgb(project.background.color);
    gl.bindFramebuffer(gl.FRAMEBUFFER, acc.fbo);
    gl.viewport(0, 0, this.W, this.H);
    gl.clearColor(bg[0], bg[1], bg[2], 1);
    gl.clear(gl.COLOR_BUFFER_BIT);

    const visual = project.tracks.filter((tr) => tr.kind !== 'audio');
    const mainId = [...visual].reverse().find((tr) => tr.kind === 'video')?.id;
    for (let i = visual.length - 1; i >= 0; i--) {
      const track = visual[i];
      if (track.hidden) continue;
      const clips = project.clips.filter((c) => c.trackId === track.id).sort((a, b) => a.start - b.start);

      if (track.kind === 'fx') {
        for (const c of clips) if (t >= c.start && t < clipEnd(c)) acc = this.applyToStack(c, t - c.start, t, project, acc);
        continue;
      }

      let pair: [Clip, Clip, number] | null = null;
      for (let j = 0; j < clips.length - 1; j++) {
        const a = clips[j], b = clips[j + 1];
        if (!a.transition || Math.abs(clipEnd(a) - b.start) > 0.01) continue;
        // A transition can't be longer than the clips on either side of it.
        const half = Math.min(a.transition.duration, a.duration, b.duration) / 2;
        if (Math.abs(t - b.start) < half) { pair = [a, b, (t - (b.start - half)) / (half * 2)]; break; }
      }

      if (pair) {
        const [a, b, p] = pair;
        if (track.id === mainId && project.background.type === 'blur') acc = this.blurBackground(acc, p < 0.5 ? a : b, t - (p < 0.5 ? a : b).start, t, project, provider);
        const la = this.renderClip(a, t - a.start, t, project, provider);
        const lb = this.renderClip(b, t - b.start, t, project, provider);
        if (la && lb) acc = this.composite(acc, this.runTransition(a.transition!.type, la, lb, p), 'normal');
        else if (la || lb) acc = this.composite(acc, (la ?? lb)!, 'normal');
        continue;
      }

      const c = clips.find((x) => t >= x.start && t < clipEnd(x));
      if (!c) continue;
      if (track.id === mainId && project.background.type === 'blur' && c.mediaId) acc = this.blurBackground(acc, c, t - c.start, t, project, provider);
      const layer = this.renderClip(c, t - c.start, t, project, provider);
      if (layer) acc = this.composite(acc, layer, c.blend);
    }

    const pr = this.blit;
    gl.useProgram(pr.p);
    this.bind(0, acc.tex, pr, 'uTex');
    this.drawFull(null);
    this.release(acc);
  }

  /** Drop per-clip textures for clips no longer on the timeline. */
  prune(live: Set<string>) {
    for (const [id, e] of this.textures) {
      if (!live.has(id.slice(2))) { this.gl.deleteTexture(e.tex); this.textures.delete(id); }
    }
    for (const [id, tex] of this.segTex) {
      if (!live.has(id)) { this.gl.deleteTexture(tex); this.segTex.delete(id); }
    }
  }

  destroy() { this.gl.getExtension('WEBGL_lose_context')?.loseContext(); }
}
