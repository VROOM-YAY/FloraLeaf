export type MediaKind = 'video' | 'audio' | 'image';

export interface MediaAsset {
  id: string;
  name: string;
  kind: MediaKind;
  /** Playable URL for this session (blob: or app://). Rebuilt from `path` on load. */
  src: string;
  /** Absolute path on disk (desktop app only). */
  path?: string;
  duration: number;
  width: number;
  height: number;
  hasAudio: boolean;
  thumb?: string;
  missing?: boolean;
}

export type TrackKind = 'video' | 'audio' | 'text' | 'fx';

export interface Track {
  id: string;
  kind: TrackKind;
  name: string;
  muted: boolean;
  hidden: boolean;
  locked: boolean;
}

export type Ease = 'linear' | 'in' | 'out' | 'inout' | 'hold';

export interface Keyframe { t: number; v: number; ease: Ease; }

export type BlendMode =
  | 'normal' | 'multiply' | 'screen' | 'overlay' | 'darken' | 'lighten'
  | 'colorDodge' | 'colorBurn' | 'hardLight' | 'softLight' | 'difference' | 'exclusion' | 'add' | 'linearBurn';

export type MaskShape = 'none' | 'linear' | 'mirror' | 'circle' | 'rectangle' | 'heart' | 'star';

export interface Mask {
  shape: MaskShape;
  x: number; y: number;         // center, -0.5..0.5 of clip
  w: number; h: number;         // size, 0..2 of clip
  rotation: number;             // degrees
  feather: number;              // 0..1
  invert: boolean;
}

export interface Chroma {
  enabled: boolean;
  color: string;
  similarity: number;   // 0..1
  smoothness: number;   // 0..1
  spill: number;        // 0..1
}

export interface ColorAdjust {
  exposure: number; brightness: number; contrast: number; saturation: number; vibrance: number;
  temperature: number; tint: number; highlights: number; shadows: number; whites: number; blacks: number;
  hue: number; fade: number; sharpen: number; vignette: number; grain: number;
  /** Local contrast, haze removal and shadow lift. */
  clarity: number; dehaze: number; fillLight: number;
  /** Black & white amount, and a warm-to-cool tone for the grey. */
  bw: number; bwTone: number;
  /** Split toning: hue 0..1 and strength 0..1 for shadows and highlights, plus balance -1..1. */
  shadowHue: number; shadowSat: number; highlightHue: number; highlightSat: number; splitBalance: number;
}

export type RGB = [number, number, number];

export interface ColorWheels { lift: RGB; gamma: RGB; gain: RGB; }

/** Per-hue shifts for red, orange, yellow, green, aqua, blue, purple, magenta: [hue, sat, light]. */
export type HslBands = RGB[];

export type CurvePoint = [number, number];
export interface Curves { rgb: CurvePoint[]; r: CurvePoint[]; g: CurvePoint[]; b: CurvePoint[]; }

export interface EffectInstance { id: string; effectId: string; params: Record<string, number>; enabled: boolean; }

export interface Transition { type: string; duration: number; }

export type AnimKind =
  | 'none' | 'fade' | 'slideLeft' | 'slideRight' | 'slideUp' | 'slideDown'
  | 'zoomIn' | 'zoomOut' | 'spin' | 'bounce' | 'blurIn' | 'typewriter'
  | 'flipX' | 'flipY' | 'swingIn' | 'rollIn' | 'dropIn' | 'stretch' | 'wipeIn'
  | 'fadeSlideUp' | 'rotateZoom' | 'boom' | 'blurZoom' | 'glitchIn' | 'expand' | 'flipDown' | 'elastic' | 'drawOn'
  // Letter-by-letter, for text only.
  | 'lettersPop' | 'lettersDrop' | 'lettersRise' | 'lettersFade' | 'lettersZoom' | 'lettersSpin'
  | 'lettersFlip' | 'lettersWave' | 'wordByWord' | 'scramble'
  | 'wordPop' | 'lettersRoll' | 'lettersShake' | 'lettersFlash' | 'lettersTumble' | 'lettersBlur' | 'lettersSlide'
  | 'lettersElastic' | 'lettersGlow' | 'lettersSwing' | 'lettersSplit' | 'lettersRandom' | 'lettersSqueeze';

export interface ClipAnim { kind: AnimKind; duration: number; }

export type LoopKind =
  | 'none' | 'pulse' | 'float' | 'wiggle' | 'swing' | 'shake' | 'spin' | 'flicker' | 'heartbeat'
  | 'breathe' | 'jelly' | 'orbit' | 'credits' | 'marquee' | 'blink' | 'tilt'
  // Letter-by-letter loops, for text only.
  | 'wave' | 'rainbow' | 'jitter' | 'bounceLetters'
  | 'karaoke' | 'shine' | 'neonFlicker' | 'glowPulse' | 'typeLoop';

/** Shape drawn behind a title. */
export type TextBgShape = 'box' | 'pill' | 'bubble' | 'circle' | 'underline' | 'banner' | 'arrow' | 'tag' | 'slant' | 'highlight';

export interface ClipLoop { kind: LoopKind; speed: number; amount: number; }

export interface Cutout { enabled: boolean; threshold: number; feather: number; }
export interface FaceBlur { enabled: boolean; style: 'mosaic' | 'blur' | 'solid'; amount: number; expand: number; }

export interface TextStyle {
  text: string;
  font: string; size: number; weight: number; italic: boolean; underline: boolean;
  color: string; align: 'left' | 'center' | 'right';
  letterSpacing: number; lineHeight: number;
  strokeColor: string; strokeWidth: number;
  shadowColor: string; shadowBlur: number; shadowX: number; shadowY: number;
  bgColor: string; bgOpacity: number; bgPadding: number; bgRadius: number;
  gradient: boolean; gradientColor: string;
  /** Second outline, drawn outside the first. */
  stroke2Color: string; stroke2Width: number;
  /** Solid 3D depth below and to the right. */
  extrudeColor: string; extrudeDepth: number;
  uppercase: boolean;
  /** Bend the text along an arc, -1..1. */
  curve: number;
  /** Background shape, gradient direction in degrees, outline-only text, and the karaoke colour. */
  bgShape: TextBgShape;
  gradientAngle: number;
  hollow: boolean;
  highlightColor: string;
}

export interface EqBand { freq: number; gain: number; }

export interface AudioSettings {
  volume: number;         // 0..2 (1 = 0 dB)
  pan: number;            // -1..1
  fadeIn: number; fadeOut: number;
  pitch: number;          // semitones
  preservePitch: boolean;
  eq: number[];           // 10 band gains in dB
  denoise: number;        // 0..1
  voice: string;          // voice changer preset id
  reverb: number;         // 0..1 wet
  compressor: boolean;
  duckOthers: number;     // 0..1 how far this clip lowers other audio
}

export interface SpeedPoint { x: number; y: number; }

export type ClipType = 'video' | 'image' | 'audio' | 'text' | 'sticker' | 'effect' | 'filter' | 'adjust' | 'motion';

// ---- Motion graphics -------------------------------------------------------
// A motion clip is a stack of layers. Each layer is one shape, a pattern that copies it,
// and a list of moves that change every copy over time. Sizes are in design pixels on a
// canvas whose short side is 1080, so a scene looks the same at any export size.

export type MotionShapeKind = 'rect' | 'circle' | 'polygon' | 'star' | 'ring' | 'arc' | 'line' | 'heart' | 'cross' | 'arrow' | 'text' | 'number' | 'bars' | 'pie' | 'trend';
export type MotionPatternKind = 'single' | 'stack' | 'line' | 'grid' | 'hex' | 'circle' | 'spiral' | 'scatter' | 'rose' | 'wave' | 'heart' | 'infinity';
export type MotionMoveKind = 'reveal' | 'exit' | 'wave' | 'wiggle' | 'spin' | 'orbit' | 'drift' | 'vary' | 'spotlight';
export type MotionTarget = 'size' | 'width' | 'height' | 'moveX' | 'moveY' | 'outward' | 'rotate' | 'opacity' | 'hue' | 'draw' | 'morph';
export type MotionOrder = 'first' | 'last' | 'middle' | 'edges' | 'random' | 'left' | 'right' | 'top' | 'bottom' | 'centre';
export type MotionEase = 'linear' | 'smooth' | 'snappy' | 'overshoot' | 'bounce' | 'elastic';
export type MotionWaveForm = 'sine' | 'zigzag' | 'pulse' | 'rise' | 'fall';
export type MotionFocus = 'still' | 'orbit' | 'sweepX' | 'sweepY' | 'breathe';
export type MotionColorMode = 'solid' | 'cycle' | 'blend' | 'random';
export type MotionBlend = 'normal' | 'add' | 'screen' | 'multiply' | 'overlay';
export type MotionTextSplit = 'whole' | 'lines' | 'words' | 'letters';

export interface MotionShape {
  kind: MotionShapeKind;
  /** Height in design pixels. */
  size: number;
  /** Width divided by height. */
  stretch: number;
  /** Corner roundness, 0..1. */
  round: number;
  /** Polygon sides or star points. */
  sides: number;
  /** Thickness or inner radius, 0..1. An arc's sweep; a pie's hole. */
  inner: number;
  /** Second shape for morphing, or 'none'. */
  morphTo: MotionShapeKind | 'none';
  text: string; font: string; weight: number; italic: boolean; tracking: number;
  split: MotionTextSplit; align: 'left' | 'center' | 'right';
  /** Number counter. */
  from: number; to: number; decimals: number; prefix: string; suffix: string; countTime: number;
  /** Charts: comma separated values, the gap between bars 0..0.9, and whether to print the numbers. */
  values: string; gap: number; labels: boolean;
}

export interface MotionPattern {
  kind: MotionPatternKind;
  count: number; cols: number; rows: number;
  /** Distance between grid cells. */
  gap: number;
  /** Length of a line or wave, width of a scatter. */
  spread: number;
  /** Height of a scatter. */
  spreadY: number;
  radius: number;
  /** Degrees of a circle that are used. */
  sweep: number;
  /** Petals of a flower, or cycles of a wave. */
  petals: number;
  /** Turns the whole pattern, in degrees. */
  angle: number;
  /** Turn each copy to face along the pattern. */
  follow: boolean;
  /** Grow the grid or scatter until it covers the frame. */
  fill: boolean;
}

export interface MotionStyle {
  colors: string[];
  mode: MotionColorMode;
  fill: boolean;
  /** Outline width in design pixels. */
  outline: number;
  opacity: number;
  blend: MotionBlend;
  glow: number;
  /** Fading copies of earlier moments drawn behind the layer. */
  trails: number;
  trailGap: number;
}

export interface MotionMove {
  id: string;
  /** Name shown on the card. */
  label: string;
  on: boolean;
  kind: MotionMoveKind;
  target: MotionTarget;
  amount: number;
  /** Cycles or turns per second. */
  speed: number;
  /** Seconds one copy takes to come in or go out. */
  time: number;
  delay: number;
  /** Seconds across all copies for in and out moves, cycles across all copies for repeating moves. */
  stagger: number;
  order: MotionOrder;
  ease: MotionEase;
  form: MotionWaveForm;
  /** Drift direction in degrees; 90 is straight down. */
  angle: number;
  /** Spotlight reach in design pixels and how the spotlight travels. */
  radius: number;
  focus: MotionFocus;
}

export interface MotionLayer {
  id: string;
  name: string;
  on: boolean;
  /** Offset from the middle of the frame, in design pixels. */
  x: number; y: number;
  shape: MotionShape;
  pattern: MotionPattern;
  style: MotionStyle;
  moves: MotionMove[];
}

export interface MotionScene {
  /** Index 0 is drawn on top. */
  layers: MotionLayer[];
  bgOn: boolean;
  bg: string;
  /** Length of a seamless loop in seconds, or 0 for a one-shot animation. */
  loop: number;
  seed: number;
  /** Seconds of this scene that continue in a later clip, after a split. */
  tail?: number;
}

export interface Clip {
  id: string;
  trackId: string;
  type: ClipType;
  name: string;
  start: number;          // timeline seconds
  duration: number;       // timeline seconds
  mediaId?: string;
  in: number;             // source offset, seconds
  srcDur: number;         // seconds of source covered
  speed: number;
  reverse: boolean;
  speedCurve?: SpeedPoint[];

  x: number; y: number;   // fraction of canvas from center
  scale: number; rotation: number; opacity: number;
  flipH: boolean; flipV: boolean;
  crop: { l: number; t: number; r: number; b: number };
  blend: BlendMode;
  keyframes: Record<string, Keyframe[]>;

  mask: Mask;
  chroma: Chroma;
  color: ColorAdjust;
  wheels: ColorWheels;
  hsl: HslBands;
  curves: Curves;
  filterId: string;
  filterAmount: number;
  lutId: string;
  lutAmount: number;

  effects: EffectInstance[];
  transition?: Transition;   // transition into the next adjacent clip
  animIn: ClipAnim;
  animOut: ClipAnim;
  animLoop: ClipLoop;

  audio: AudioSettings;
  text?: TextStyle;
  sticker?: string;
  stickerColor?: string;
  /** Scene drawn by a motion clip. */
  motion?: MotionScene;
  /** On-device person cutout and face blur. */
  cutout: Cutout;
  faceBlur: FaceBlur;
  /** Outline width as a fraction of clip height, plus drop-shadow strength. */
  border: { width: number; color: string; shadow: number };
  /** Colour tag shown on the timeline, to tell clips apart at a glance. */
  label?: string;
}

export interface Marker { id: string; t: number; label: string; color: string; beat?: boolean; }

export interface WorkArea { in: number; out: number; }

export interface Lut { id: string; name: string; size: number; data: string; }

export interface CanvasBackground { type: 'color' | 'blur'; color: string; blur: number; }

export interface Project {
  id: string;
  name: string;
  width: number;
  height: number;
  fps: number;
  background: CanvasBackground;
  media: MediaAsset[];
  tracks: Track[];      // index 0 is drawn on top of the track stack
  clips: Clip[];
  markers: Marker[];
  luts: Lut[];
  /** Font files imported into this project. */
  fonts: { family: string; path: string }[];
  magnet: boolean;
  snap: boolean;
  /** In and out points on the timeline. Loop playback stays inside them, and export can use them. */
  workArea?: WorkArea;
  createdAt: number;
  updatedAt: number;
  thumb?: string;
}
