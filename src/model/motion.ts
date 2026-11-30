// Building blocks for motion graphics scenes, kept free of drawing code so the model,
// the presets and the panels can all share them.
import type { MotionLayer, MotionMove, MotionPattern, MotionScene, MotionShape, MotionStyle } from './types';

let counter = 0;
/** Ids become part of keyframe paths, so they must never contain a dot. */
export const motionId = (prefix: string) => `${prefix}${Date.now().toString(36)}${(counter++).toString(36)}${Math.random().toString(36).slice(2, 6)}`;

export const defaultShape = (): MotionShape => ({
  kind: 'circle', size: 120, stretch: 1, round: 0, sides: 6, inner: 0.5, morphTo: 'none',
  text: 'Your words', font: 'Poppins', weight: 700, italic: false, tracking: 0, split: 'letters', align: 'center',
  from: 0, to: 100, decimals: 0, prefix: '', suffix: '', countTime: 2,
  values: '30, 70, 45, 90, 60', gap: 0.3, labels: true,
});

export const defaultPattern = (): MotionPattern => ({
  kind: 'single', count: 1, cols: 6, rows: 4, gap: 120, spread: 800, spreadY: 600, radius: 280, sweep: 360, petals: 5, angle: 0, follow: false, fill: false,
});

export const defaultStyle = (): MotionStyle => ({
  colors: ['#87AD39', '#A56FFF', '#F5C542'], mode: 'solid', fill: true, outline: 0, opacity: 1, blend: 'normal', glow: 0, trails: 0, trailGap: 0.05,
});

export const makeMove = (over: Partial<MotionMove> = {}): MotionMove => ({
  id: motionId('v'), label: 'Move', on: true, kind: 'wave', target: 'size', amount: 0.5, speed: 1, time: 0.6, delay: 0, stagger: 0,
  order: 'first', ease: 'snappy', form: 'sine', angle: 90, radius: 320, focus: 'orbit', ...over,
});

export interface LayerParts { name?: string; x?: number; y?: number; shape?: Partial<MotionShape>; pattern?: Partial<MotionPattern>; style?: Partial<MotionStyle>; moves?: MotionMove[]; }

export const makeLayer = (parts: LayerParts = {}): MotionLayer => ({
  id: motionId('l'), name: parts.name ?? 'Layer', on: true, x: parts.x ?? 0, y: parts.y ?? 0,
  shape: { ...defaultShape(), ...parts.shape },
  pattern: { ...defaultPattern(), ...parts.pattern },
  style: { ...defaultStyle(), ...parts.style },
  moves: parts.moves ?? [],
});

export const makeScene = (layers: MotionLayer[], over: Partial<MotionScene> = {}): MotionScene => ({
  layers, bgOn: false, bg: '#0c1a26', loop: 0, seed: 1, ...over,
});

/** Fill in anything a scene saved by an earlier build does not have. */
export function normalizeMotion(s: MotionScene): MotionScene {
  return {
    ...makeScene([]), ...s,
    layers: s.layers.map((l) => ({
      ...l,
      shape: { ...defaultShape(), ...l.shape },
      pattern: { ...defaultPattern(), ...l.pattern },
      style: { ...defaultStyle(), ...l.style },
      moves: l.moves.map((m) => makeMove(m)),
    })),
  };
}

export const PALETTES: { name: string; colors: string[] }[] = [
  { name: 'Leaf', colors: ['#87AD39', '#A56FFF', '#F5C542'] },
  { name: 'Sunset', colors: ['#ff5e62', '#ff9966', '#ffd56b'] },
  { name: 'Ocean', colors: ['#0ea5e9', '#22d3ee', '#a7f3d0'] },
  { name: 'Neon', colors: ['#f0abfc', '#a78bfa', '#22d3ee'] },
  { name: 'Candy', colors: ['#fb7185', '#fbbf24', '#34d399', '#60a5fa'] },
  { name: 'Forest', colors: ['#14532d', '#65a30d', '#d9f99d'] },
  { name: 'Fire', colors: ['#b91c1c', '#ef4444', '#f59e0b', '#fde68a'] },
  { name: 'Mono', colors: ['#ffffff', '#9ca3af', '#374151'] },
];

export interface MoveRecipe { id: string; label: string; group: string; make: () => Partial<MotionMove>; }

/** The moves offered by "Add a move". Each is an ordinary move with sensible settings. */
export const MOVE_RECIPES: MoveRecipe[] = [
  { id: 'pop', label: 'Pop in', group: 'Come in', make: () => ({ kind: 'reveal', target: 'size', amount: 1, ease: 'overshoot', time: 0.5, stagger: 0.5 }) },
  { id: 'fade', label: 'Fade in', group: 'Come in', make: () => ({ kind: 'reveal', target: 'opacity', amount: 1, ease: 'smooth', time: 0.5, stagger: 0.3 }) },
  { id: 'rise', label: 'Rise up', group: 'Come in', make: () => ({ kind: 'reveal', target: 'moveY', amount: 0.6, ease: 'snappy', time: 0.7, stagger: 0.5 }) },
  { id: 'drop', label: 'Drop in', group: 'Come in', make: () => ({ kind: 'reveal', target: 'moveY', amount: -0.8, ease: 'bounce', time: 0.9, stagger: 0.5 }) },
  { id: 'slide', label: 'Slide in', group: 'Come in', make: () => ({ kind: 'reveal', target: 'moveX', amount: -1, ease: 'snappy', time: 0.7, stagger: 0.4 }) },
  { id: 'burst', label: 'Burst out', group: 'Come in', make: () => ({ kind: 'reveal', target: 'outward', amount: -0.8, ease: 'overshoot', time: 0.7, stagger: 0.2, order: 'centre' }) },
  { id: 'spinin', label: 'Spin in', group: 'Come in', make: () => ({ kind: 'reveal', target: 'rotate', amount: 1, ease: 'elastic', time: 1, stagger: 0.4 }) },
  { id: 'draw', label: 'Draw on', group: 'Come in', make: () => ({ kind: 'reveal', target: 'draw', amount: 1, ease: 'smooth', time: 1, stagger: 0.4 }) },
  { id: 'wave', label: 'Wave', group: 'Keep moving', make: () => ({ kind: 'wave', target: 'moveY', amount: 0.25, speed: 0.8, stagger: 1 }) },
  { id: 'breathe', label: 'Breathe', group: 'Keep moving', make: () => ({ kind: 'wave', target: 'size', amount: 0.25, speed: 0.6, stagger: 0.8 }) },
  { id: 'beat', label: 'Heartbeat', group: 'Keep moving', make: () => ({ kind: 'wave', target: 'size', amount: 0.3, speed: 1.2, form: 'pulse' }) },
  { id: 'wiggle', label: 'Wiggle', group: 'Keep moving', make: () => ({ kind: 'wiggle', target: 'rotate', amount: 0.2, speed: 1.5 }) },
  { id: 'float', label: 'Float around', group: 'Keep moving', make: () => ({ kind: 'wiggle', target: 'moveX', amount: 0.25, speed: 0.4 }) },
  { id: 'spin', label: 'Spin', group: 'Keep moving', make: () => ({ kind: 'spin', target: 'rotate', speed: 0.4 }) },
  { id: 'orbit', label: 'Orbit', group: 'Keep moving', make: () => ({ kind: 'orbit', target: 'rotate', speed: 0.2 }) },
  { id: 'fall', label: 'Fall or drift', group: 'Keep moving', make: () => ({ kind: 'drift', target: 'moveY', speed: 1, angle: 90, stagger: 0.5 }) },
  { id: 'twinkle', label: 'Twinkle', group: 'Keep moving', make: () => ({ kind: 'wiggle', target: 'opacity', amount: 0.9, speed: 1.5 }) },
  { id: 'colour', label: 'Colour shift', group: 'Keep moving', make: () => ({ kind: 'wave', target: 'hue', amount: 0.4, speed: 0.3, stagger: 1 }) },
  { id: 'spot', label: 'Moving spotlight', group: 'Keep moving', make: () => ({ kind: 'spotlight', target: 'size', amount: 0.9, speed: 0.3, focus: 'orbit' }) },
  { id: 'popout', label: 'Pop out', group: 'Go out', make: () => ({ kind: 'exit', target: 'size', amount: 1, ease: 'smooth', time: 0.4, stagger: 0.3 }) },
  { id: 'fadeout', label: 'Fade out', group: 'Go out', make: () => ({ kind: 'exit', target: 'opacity', amount: 1, ease: 'smooth', time: 0.5, stagger: 0.2 }) },
  { id: 'flyup', label: 'Fly away', group: 'Go out', make: () => ({ kind: 'exit', target: 'moveY', amount: -1, ease: 'smooth', time: 0.6, stagger: 0.3 }) },
  { id: 'erase', label: 'Erase', group: 'Go out', make: () => ({ kind: 'exit', target: 'draw', amount: 1, ease: 'smooth', time: 0.7, stagger: 0.3 }) },
  { id: 'rsize', label: 'Mixed sizes', group: 'Mix it up', make: () => ({ kind: 'vary', target: 'size', amount: 0.6, order: 'random' }) },
  { id: 'rturn', label: 'Mixed angles', group: 'Mix it up', make: () => ({ kind: 'vary', target: 'rotate', amount: 1, order: 'random' }) },
  { id: 'rfade', label: 'Mixed opacity', group: 'Mix it up', make: () => ({ kind: 'vary', target: 'opacity', amount: 0.8, order: 'random' }) },
  { id: 'ramp', label: 'Size ramp', group: 'Mix it up', make: () => ({ kind: 'vary', target: 'size', amount: 0.8, order: 'first' }) },
];

export const recipeMove = (r: MoveRecipe) => makeMove({ label: r.label, ...r.make() });
