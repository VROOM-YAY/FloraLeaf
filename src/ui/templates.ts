// Ready-made arrangements built from FloraLeaf's own titles, shapes and animations.
import type { Clip, Project, TextStyle } from '../model/types';
import { defaultText, makeClip } from '../model/defaults';
import { trackWithRoom } from '../model/ops';

export interface Template { id: string; name: string; category: string; duration: number; needsMedia: number; build: (p: Project, at: number, mediaIds: string[]) => string[]; }

type ClipSpec = Partial<Clip> & { type: Clip['type']; at: number; dur: number };

/** Add clips at `at`, each on a free track of its kind. Returns their ids. */
function place(p: Project, at: number, specs: ClipSpec[]): string[] {
  const ids: string[] = [];
  for (const { type, at: offset, dur, ...rest } of specs) {
    const kind = type === 'text' ? 'text' : type === 'effect' || type === 'filter' || type === 'adjust' ? 'fx' : type === 'audio' ? 'audio' : 'video';
    const track = trackWithRoom(p, kind, at + offset, dur, type === 'sticker' || type === 'image');
    const clip = makeClip(type, track.id, at + offset, dur, rest);
    if (clip.mediaId) clip.srcDur = dur;
    p.clips.push(clip);
    ids.push(clip.id);
  }
  return ids;
}

const text = (s: string, style: Partial<TextStyle>): TextStyle => ({ ...defaultText(s), ...style });
const anim = (kind: Clip['animIn']['kind'], duration = 0.6) => ({ kind, duration });

export const TEMPLATES: Template[] = [
  {
    id: 'title-intro', name: 'Big title intro', category: 'Titles', duration: 4, needsMedia: 0,
    build: (p, at) => place(p, at, [
      { type: 'text', at: 0, dur: 4, name: 'Text', text: text('YOUR TITLE', { font: 'Bebas Neue', size: 220, letterSpacing: 18, weight: 400 }), animIn: anim('lettersRise', 1), animOut: anim('fade', 0.5), y: -0.04 },
      { type: 'text', at: 0.6, dur: 3.4, name: 'Text', text: text('a short line about it', { font: 'Montserrat', size: 48, weight: 500, color: '#87AD39' }), animIn: anim('fade', 0.8), animOut: anim('fade', 0.5), y: 0.14 },
      { type: 'effect', at: 0, dur: 4, name: 'Light Leak', effects: [{ id: 'fx1', effectId: 'lightleak', params: { amount: 0.5, speed: 0.3 }, enabled: true }] },
    ]),
  },
  {
    id: 'lower-third', name: 'Name lower third', category: 'Titles', duration: 5, needsMedia: 0,
    build: (p, at) => place(p, at, [
      { type: 'sticker', at: 0, dur: 5, name: 'Bar', sticker: 'label', stickerColor: '#A56FFF', scale: 0.42, x: -0.3, y: 0.33, animIn: anim('wipeIn', 0.5), animOut: anim('fade', 0.4) },
      { type: 'text', at: 0.2, dur: 4.8, name: 'Text', text: text('Your Name', { font: 'Poppins', size: 58, color: '#ffffff', align: 'left' }), x: -0.31, y: 0.315, animIn: anim('slideRight', 0.5), animOut: anim('fade', 0.4) },
      { type: 'text', at: 0.45, dur: 4.55, name: 'Text', text: text('Title or role', { font: 'Inter', size: 32, weight: 500, color: '#dfe9c9', align: 'left' }), x: -0.31, y: 0.37, animIn: anim('fade', 0.5), animOut: anim('fade', 0.4) },
    ]),
  },
  {
    id: 'countdown', name: '3-2-1 countdown', category: 'Openers', duration: 3, needsMedia: 0,
    build: (p, at) => place(p, at, ['3', '2', '1'].flatMap((n, i): ClipSpec[] => [
      { type: 'text', at: i, dur: 1, name: 'Text', text: text(n, { font: 'Anton', size: 360, weight: 400, strokeColor: '#87AD39', strokeWidth: 6 }), animIn: anim('zoomOut', 0.35), animOut: anim('fade', 0.2), animLoop: { kind: 'pulse', speed: 2, amount: 0.6 } },
      { type: 'sticker', at: i, dur: 1, name: 'Ring', sticker: 'ring', stickerColor: '#A56FFF', scale: 0.7, animIn: anim('zoomIn', 0.3), animLoop: { kind: 'spin', speed: 1, amount: 0.5 } },
    ])),
  },
  {
    id: 'quote', name: 'Quote card', category: 'Social', duration: 6, needsMedia: 0,
    build: (p, at) => place(p, at, [
      { type: 'sticker', at: 0, dur: 6, name: 'Quote mark', sticker: 'bubble', stickerColor: '#87AD39', scale: 0.18, x: -0.33, y: -0.3, animIn: anim('bounce', 0.6) },
      { type: 'text', at: 0, dur: 6, name: 'Text', text: text('“A line worth sharing goes right here.”', { font: 'Playfair Display', size: 84, weight: 600, italic: true }), animIn: anim('wordByWord', 1.6), animOut: anim('fade', 0.5) },
      { type: 'text', at: 1.6, dur: 4.4, name: 'Text', text: text('— Someone wise', { font: 'Caveat', size: 64, color: '#A56FFF' }), y: 0.2, animIn: anim('fade', 0.6), animOut: anim('fade', 0.5) },
    ]),
  },
  {
    id: 'follow', name: 'Follow reminder', category: 'Social', duration: 4, needsMedia: 0,
    build: (p, at) => place(p, at, [
      { type: 'sticker', at: 0, dur: 4, name: 'Badge', sticker: 'label', stickerColor: '#e5484d', scale: 0.34, y: 0.3, animIn: anim('bounce', 0.5), animOut: anim('zoomIn', 0.4), animLoop: { kind: 'pulse', speed: 1.2, amount: 0.5 } },
      { type: 'text', at: 0, dur: 4, name: 'Text', text: text('FOLLOW FOR MORE', { font: 'Montserrat', size: 46, weight: 800 }), y: 0.3, animIn: anim('bounce', 0.5), animOut: anim('zoomIn', 0.4) },
      { type: 'sticker', at: 0.6, dur: 3.4, name: 'Pointer', sticker: 'Reactions-0', scale: 0.12, x: 0.2, y: 0.34, animIn: anim('dropIn', 0.5), animLoop: { kind: 'wiggle', speed: 1.5, amount: 0.7 } },
    ]),
  },
  {
    id: 'chapter', name: 'Chapter card', category: 'Titles', duration: 3, needsMedia: 0,
    build: (p, at) => place(p, at, [
      { type: 'text', at: 0, dur: 3, name: 'Text', text: text('CHAPTER ONE', { font: 'Orbitron', size: 40, weight: 600, letterSpacing: 14, color: '#87AD39' }), y: -0.08, animIn: anim('scramble', 1), animOut: anim('fade', 0.4) },
      { type: 'text', at: 0.3, dur: 2.7, name: 'Text', text: text('The Beginning', { font: 'Abril Fatface', size: 130, weight: 400 }), y: 0.05, animIn: anim('lettersFade', 1), animOut: anim('fade', 0.4) },
      { type: 'effect', at: 0, dur: 3, name: 'Cinema Bars', effects: [{ id: 'fx1', effectId: 'letterbox', params: { size: 0.7 }, enabled: true }] },
    ]),
  },
  {
    id: 'party', name: 'Celebration', category: 'Openers', duration: 4, needsMedia: 0,
    build: (p, at) => place(p, at, [
      { type: 'text', at: 0, dur: 4, name: 'Text', text: text('CONGRATS!', { font: 'Bangers', size: 210, weight: 400, color: '#F5C542', strokeColor: '#1b1033', strokeWidth: 6, extrudeDepth: 12, extrudeColor: '#A56FFF', curve: 0.25 }), animIn: anim('lettersPop', 0.9), animOut: anim('zoomIn', 0.4), animLoop: { kind: 'wave', speed: 1, amount: 0.6 } },
      { type: 'effect', at: 0, dur: 4, name: 'Confetti', effects: [{ id: 'fx1', effectId: 'confetti', params: { amount: 0.7, speed: 0.4 }, enabled: true }] },
    ]),
  },
  {
    id: 'subscribe', name: 'Subscribe reminder', category: 'Social', duration: 5, needsMedia: 0,
    build: (p, at) => place(p, at, [
      { type: 'sticker', at: 0, dur: 5, name: 'Button', sticker: 'subscribe', stickerColor: '#e5484d', scale: 0.4, x: 0.02, y: 0.32, animIn: anim('elastic', 0.7), animOut: anim('zoomIn', 0.4), animLoop: { kind: 'pulse', speed: 1, amount: 0.4 } },
      { type: 'text', at: 0.2, dur: 4.8, name: 'Text', text: text('SUBSCRIBE', { font: 'Montserrat', size: 44, weight: 900, letterSpacing: 4 }), x: 0.05, y: 0.32, animIn: anim('lettersSlide', 0.8), animOut: anim('fade', 0.3) },
      { type: 'sticker', at: 1, dur: 3.6, name: 'Pointer', sticker: 'pointer', scale: 0.11, x: 0.15, y: 0.38, animIn: anim('dropIn', 0.5), animOut: anim('fade', 0.3), animLoop: { kind: 'float', speed: 2, amount: 0.8 } },
      { type: 'sticker', at: 1.4, dur: 3.2, name: 'Bell', sticker: 'Symbols-21', scale: 0.1, x: 0.24, y: 0.3, animIn: anim('bounce', 0.5), animLoop: { kind: 'wiggle', speed: 1.5, amount: 0.8 } },
    ]),
  },
  {
    id: 'news', name: 'Breaking news bar', category: 'Titles', duration: 6, needsMedia: 0,
    build: (p, at) => place(p, at, [
      { type: 'text', at: 0, dur: 6, name: 'Text', text: text('BREAKING NEWS', { font: 'Oswald', size: 60, weight: 700, uppercase: true, bgShape: 'slant', bgColor: '#e5484d', bgOpacity: 1, bgPadding: 18 }), x: -0.3, y: 0.3, animIn: anim('slideRight', 0.4), animOut: anim('fade', 0.3) },
      { type: 'text', at: 0, dur: 6, name: 'Text', text: text('•  Your headline scrolls along here  •  Add the details  •  ', { font: 'Inter', size: 42, weight: 600, bgColor: '#12242f', bgOpacity: 0.92, bgPadding: 14, bgRadius: 0 }), y: 0.4, animLoop: { kind: 'marquee', speed: 1, amount: 0.5 } },
    ]),
  },
  {
    id: 'endscreen', name: 'End screen', category: 'Openers', duration: 8, needsMedia: 0,
    build: (p, at) => place(p, at, [
      { type: 'text', at: 0, dur: 8, name: 'Text', text: text('Thanks for watching', { font: 'Poppins', size: 96, weight: 700 }), y: -0.3, animIn: anim('lettersRise', 1), animOut: anim('fade', 0.5) },
      { type: 'sticker', at: 0.4, dur: 7.6, name: 'Video slot', sticker: 'roundframe', stickerColor: '#87AD39', scale: 0.42, x: -0.2, y: 0.1, animIn: anim('drawOn', 1.2), animOut: anim('fade', 0.4) },
      { type: 'sticker', at: 0.6, dur: 7.4, name: 'Video slot', sticker: 'roundframe', stickerColor: '#A56FFF', scale: 0.42, x: 0.2, y: 0.1, animIn: anim('drawOn', 1.2), animOut: anim('fade', 0.4) },
      { type: 'text', at: 1.2, dur: 6.8, name: 'Text', text: text('Watch next', { font: 'Inter', size: 40, weight: 600, color: '#dfe9c9' }), x: -0.2, y: 0.34, animIn: anim('fade', 0.6) },
      { type: 'text', at: 1.4, dur: 6.6, name: 'Text', text: text('More like this', { font: 'Inter', size: 40, weight: 600, color: '#e4d6ff' }), x: 0.2, y: 0.34, animIn: anim('fade', 0.6) },
    ]),
  },
  {
    id: 'vlog', name: 'Vlog title', category: 'Titles', duration: 4, needsMedia: 0,
    build: (p, at) => place(p, at, [
      { type: 'text', at: 0, dur: 4, name: 'Text', text: text('day in my life', { font: 'Caveat', size: 150, weight: 700, color: '#ffffff', shadowColor: '#000000', shadowBlur: 16 }), y: -0.05, animIn: anim('typewriter', 1.2), animOut: anim('fade', 0.4) },
      { type: 'sticker', at: 0.9, dur: 3.1, name: 'Underline', sticker: 'underlinebrush', stickerColor: '#F5C542', scale: 0.55, y: 0.12, animIn: anim('drawOn', 0.6), animOut: anim('fade', 0.4) },
      { type: 'sticker', at: 1.2, dur: 2.8, name: 'Sparkle', sticker: 'sparkle', scale: 0.1, x: 0.28, y: -0.16, animIn: anim('elastic', 0.6), animLoop: { kind: 'spin', speed: 0.5, amount: 0.4 } },
    ]),
  },
  {
    id: 'travel', name: 'Travel opener', category: 'Openers', duration: 5, needsMedia: 0,
    build: (p, at) => place(p, at, [
      { type: 'text', at: 0, dur: 5, name: 'Text', text: text('EXPLORE', { font: 'Anton', size: 260, weight: 400, hollow: true, letterSpacing: 20 }), y: -0.04, animIn: anim('lettersSplit', 1.2), animOut: anim('blurZoom', 0.6) },
      { type: 'text', at: 0.8, dur: 4.2, name: 'Text', text: text('Iceland · 2026', { font: 'Montserrat', size: 46, weight: 600, letterSpacing: 10, color: '#87AD39' }), y: 0.16, animIn: anim('fadeSlideUp', 0.7), animOut: anim('fade', 0.4) },
      { type: 'effect', at: 0, dur: 5, name: 'Slow drift', effects: [{ id: 'fx1', effectId: 'kenburns', params: { amount: 0.4, speed: 0.2 }, enabled: true }] },
    ]),
  },
  {
    id: 'birthday', name: 'Happy birthday', category: 'Celebrations', duration: 5, needsMedia: 0,
    build: (p, at) => place(p, at, [
      { type: 'text', at: 0, dur: 5, name: 'Text', text: text('Happy Birthday!', { font: 'Pacifico', size: 150, weight: 400, color: '#ffd166', strokeColor: '#7a2e8e', strokeWidth: 5, shadowColor: '#000000', shadowBlur: 12 }), animIn: anim('lettersElastic', 1.2), animOut: anim('zoomIn', 0.4), animLoop: { kind: 'wave', speed: 1, amount: 0.4 } },
      { type: 'sticker', at: 0.5, dur: 4.5, name: 'Cake', sticker: 'Celebrate-1', scale: 0.16, x: -0.32, y: 0.26, animIn: anim('bounce', 0.6), animLoop: { kind: 'swing', speed: 1, amount: 0.6 } },
      { type: 'sticker', at: 0.7, dur: 4.3, name: 'Balloon', sticker: 'Celebrate-0', scale: 0.16, x: 0.32, y: -0.24, animIn: anim('dropIn', 0.6), animLoop: { kind: 'float', speed: 1, amount: 1 } },
      { type: 'effect', at: 0, dur: 5, name: 'Confetti', effects: [{ id: 'fx1', effectId: 'confetti', params: { amount: 0.6, speed: 0.35 }, enabled: true }] },
    ]),
  },
  {
    id: 'wedding', name: 'Elegant names', category: 'Celebrations', duration: 6, needsMedia: 0,
    build: (p, at) => place(p, at, [
      { type: 'text', at: 0, dur: 6, name: 'Text', text: text('Anna & James', { font: 'Great Vibes', size: 170, weight: 400, color: '#f4e7c8', shadowColor: '#000000', shadowBlur: 10 }), animIn: anim('lettersGlow', 1.6), animOut: anim('fade', 0.8) },
      { type: 'text', at: 1, dur: 5, name: 'Text', text: text('12 · 06 · 2026', { font: 'Playfair Display', size: 44, weight: 500, letterSpacing: 12, color: '#e9dcc0' }), y: 0.17, animIn: anim('fade', 1), animOut: anim('fade', 0.8) },
      { type: 'effect', at: 0, dur: 6, name: 'Dream glow', effects: [{ id: 'fx1', effectId: 'dreamglow', params: { amount: 0.45 }, enabled: true }, { id: 'fx2', effectId: 'sparkle', params: { amount: 0.4, speed: 0.4 }, enabled: true }] },
    ]),
  },
  {
    id: 'gaming', name: 'Gaming intro', category: 'Openers', duration: 4, needsMedia: 0,
    build: (p, at) => place(p, at, [
      { type: 'text', at: 0, dur: 4, name: 'Text', text: text('LEVEL UP', { font: 'Press Start 2P', size: 110, weight: 400, color: '#87AD39', strokeColor: '#0c1a26', strokeWidth: 6, extrudeColor: '#A56FFF', extrudeDepth: 10 }), animIn: anim('glitchIn', 0.8), animOut: anim('blurZoom', 0.4), animLoop: { kind: 'neonFlicker', speed: 1, amount: 0.5 } },
      { type: 'effect', at: 0, dur: 4, name: 'Glitch', effects: [{ id: 'fx1', effectId: 'rgbsplit', params: { amount: 0.3, speed: 0.6 }, enabled: true }, { id: 'fx2', effectId: 'scanlines', params: { amount: 0.4 }, enabled: true }] },
    ]),
  },
  {
    id: 'steps', name: 'Three steps', category: 'Social', duration: 6, needsMedia: 0,
    build: (p, at) => place(p, at, ['Plan it', 'Shoot it', 'Share it'].flatMap((label, i): ClipSpec[] => [
      { type: 'text', at: i * 0.5, dur: 6 - i * 0.5, name: 'Text', text: text(String(i + 1), { font: 'Anton', size: 90, weight: 400, color: '#0c1a26', bgShape: 'circle', bgColor: i === 1 ? '#A56FFF' : '#87AD39', bgOpacity: 1, bgPadding: 18 }), x: -0.22, y: -0.22 + i * 0.22, animIn: anim('elastic', 0.6), animOut: anim('fade', 0.3) },
      { type: 'text', at: i * 0.5 + 0.2, dur: 5.8 - i * 0.5, name: 'Text', text: text(label, { font: 'Poppins', size: 72, weight: 700, align: 'left' }), x: 0.06, y: -0.22 + i * 0.22, animIn: anim('lettersSlide', 0.7), animOut: anim('fade', 0.3) },
    ])),
  },
  {
    id: 'sale', name: 'Sale promo', category: 'Social', duration: 5, needsMedia: 0,
    build: (p, at) => place(p, at, [
      { type: 'sticker', at: 0, dur: 5, name: 'Burst', sticker: 'sale', stickerColor: '#e5484d', scale: 0.62, animIn: anim('boom', 0.6), animOut: anim('zoomIn', 0.4), animLoop: { kind: 'spin', speed: 0.15, amount: 0.3 } },
      { type: 'text', at: 0.15, dur: 4.85, name: 'Text', text: text('50% OFF', { font: 'Bangers', size: 190, weight: 400, color: '#ffffff', strokeColor: '#5b0e10', strokeWidth: 6 }), y: -0.02, animIn: anim('wordPop', 0.7), animOut: anim('zoomIn', 0.4), animLoop: { kind: 'pulse', speed: 1.5, amount: 0.6 } },
      { type: 'text', at: 0.6, dur: 4.4, name: 'Text', text: text('this weekend only', { font: 'Montserrat', size: 44, weight: 700, color: '#0c1a26', bgShape: 'pill', bgColor: '#F5C542', bgOpacity: 1, bgPadding: 16 }), y: 0.3, animIn: anim('expand', 0.5), animOut: anim('fade', 0.3) },
    ]),
  },
  {
    id: 'countdown10', name: '10-second countdown', category: 'Openers', duration: 10, needsMedia: 0,
    build: (p, at) => place(p, at, Array.from({ length: 10 }, (_, i): ClipSpec => ({
      type: 'text', at: i, dur: 1, name: 'Text', text: text(String(10 - i), { font: 'Orbitron', size: 300, weight: 800, color: i >= 7 ? '#e5484d' : '#ffffff', strokeColor: '#0c1a26', strokeWidth: 4 }),
      animIn: anim('blurZoom', 0.3), animOut: anim('fade', 0.15),
    }))),
  },
  {
    id: 'karaoke', name: 'Karaoke lyrics', category: 'Titles', duration: 6, needsMedia: 0,
    build: (p, at) => place(p, at, [
      { type: 'text', at: 0, dur: 3, name: 'Text', text: text('Every word lights up', { font: 'Poppins', size: 74, weight: 800, strokeColor: '#000000', strokeWidth: 4, highlightColor: '#F5C542' }), y: 0.3, animLoop: { kind: 'karaoke', speed: 1, amount: 0.7 } },
      { type: 'text', at: 3, dur: 3, name: 'Text', text: text('as the song goes on', { font: 'Poppins', size: 74, weight: 800, strokeColor: '#000000', strokeWidth: 4, highlightColor: '#87AD39' }), y: 0.3, animLoop: { kind: 'karaoke', speed: 1, amount: 0.7 } },
    ]),
  },
  {
    id: 'podcast-card', name: 'Podcast episode', category: 'Social', duration: 5, needsMedia: 0,
    build: (p, at) => place(p, at, [
      { type: 'sticker', at: 0, dur: 5, name: 'Badge', sticker: 'pill', stickerColor: '#87AD39', scale: 0.28, x: -0.32, y: -0.26, animIn: anim('wipeIn', 0.4), animOut: anim('fade', 0.4) },
      { type: 'text', at: 0.1, dur: 4.9, name: 'Text', text: text('EPISODE 42', { font: 'Montserrat', size: 32, weight: 800, color: '#0c1a26' }), x: -0.32, y: -0.26, animIn: anim('fade', 0.4), animOut: anim('fade', 0.4) },
      { type: 'text', at: 0.2, dur: 4.8, name: 'Text', text: text('Creative Conversations', { font: 'Poppins', size: 84, weight: 800, align: 'left' }), x: -0.05, y: -0.06, animIn: anim('lettersRise', 0.8), animOut: anim('fade', 0.4) },
      { type: 'text', at: 0.5, dur: 4.5, name: 'Text', text: text('Hosted by Alex & Sam', { font: 'Inter', size: 42, weight: 500, color: '#A56FFF', align: 'left' }), x: -0.18, y: 0.1, animIn: anim('fadeSlideUp', 0.6), animOut: anim('fade', 0.4) },
    ]),
  },
  {
    id: 'tech-review', name: 'Product callout', category: 'Titles', duration: 5, needsMedia: 0,
    build: (p, at) => place(p, at, [
      { type: 'sticker', at: 0, dur: 5, name: 'Callout', sticker: 'callout', stickerColor: '#35c7c7', scale: 0.36, x: 0.18, y: -0.12, animIn: anim('drawOn', 0.7), animOut: anim('fade', 0.4) },
      { type: 'text', at: 0.35, dur: 4.65, name: 'Text', text: text('4K 60FPS SENSOR', { font: 'Orbitron', size: 40, weight: 700, color: '#ffffff' }), x: 0.24, y: -0.2, animIn: anim('scramble', 0.7), animOut: anim('fade', 0.4) },
      { type: 'text', at: 0.55, dur: 4.45, name: 'Text', text: text('Ultra-crisp low light', { font: 'Inter', size: 28, weight: 500, color: '#35c7c7' }), x: 0.24, y: -0.08, animIn: anim('fade', 0.5), animOut: anim('fade', 0.4) },
    ]),
  },
  {
    id: 'trailer-epic', name: 'Cinematic trailer', category: 'Openers', duration: 5, needsMedia: 0,
    build: (p, at) => place(p, at, [
      { type: 'text', at: 0, dur: 2.4, name: 'Text', text: text('THIS SUMMER', { font: 'Cinzel', size: 92, weight: 700, letterSpacing: 22, color: '#e9dcc0' }), animIn: anim('lettersBlur', 1.1), animOut: anim('fade', 0.5) },
      { type: 'text', at: 2.4, dur: 2.6, name: 'Text', text: text('BEYOND THE HORIZON', { font: 'Cinzel', size: 110, weight: 700, letterSpacing: 16, color: '#ffffff', shadowColor: '#000000', shadowBlur: 24 }), animIn: anim('lettersSplit', 1.1), animOut: anim('fade', 0.5) },
      { type: 'effect', at: 0, dur: 5, name: 'Cinema Look', effects: [{ id: 'fx1', effectId: 'letterbox', params: { size: 0.65 }, enabled: true }, { id: 'fx2', effectId: 'anamorphic', params: { amount: 0.5, threshold: 0.65 }, enabled: true }] },
    ]),
  },
  {
    id: 'neon-outro', name: 'Neon cyber card', category: 'Openers', duration: 5, needsMedia: 0,
    build: (p, at) => place(p, at, [
      { type: 'text', at: 0, dur: 5, name: 'Text', text: text('STAY TUNED', { font: 'Orbitron', size: 140, weight: 800, color: '#35c7c7', strokeColor: '#A56FFF', strokeWidth: 4, shadowColor: '#A56FFF', shadowBlur: 28 }), y: -0.04, animIn: anim('glitchIn', 0.8), animOut: anim('fade', 0.4), animLoop: { kind: 'glowPulse', speed: 1.4, amount: 0.7 } },
      { type: 'text', at: 0.5, dur: 4.5, name: 'Text', text: text('@YOURCHANNEL', { font: 'Montserrat', size: 44, weight: 700, letterSpacing: 10, color: '#ffffff' }), y: 0.18, animIn: anim('fadeSlideUp', 0.6), animOut: anim('fade', 0.4) },
      { type: 'effect', at: 0, dur: 5, name: 'Cyber Grid', effects: [{ id: 'fx1', effectId: 'cybergrid', params: { amount: 0.65, speed: 0.4 }, enabled: true }] },
    ]),
  },
  {
    id: 'social-hook', name: 'Wait for it hook', category: 'Social', duration: 3.5, needsMedia: 0,
    build: (p, at) => place(p, at, [
      { type: 'text', at: 0, dur: 3.5, name: 'Text', text: text('WAIT FOR IT… 👀', { font: 'Montserrat', size: 78, weight: 900, color: '#0c1a26', bgShape: 'pill', bgColor: '#F5C542', bgOpacity: 1, bgPadding: 22 }), y: -0.32, animIn: anim('bounce', 0.5), animOut: anim('zoomIn', 0.35), animLoop: { kind: 'wiggle', speed: 1.2, amount: 0.35 } },
    ]),
  },
  {
    id: 'slideshow', name: 'Photo slideshow', category: 'Media', duration: 0, needsMedia: 2,
    build: (p, at, mediaIds) => {
      const types = ['zoomblur', 'slideleft', 'dissolve', 'swirl', 'leafwipe'];
      let t = at;
      const ids: string[] = [];
      const main = [...p.tracks].reverse().find((tr) => tr.kind === 'video')!;
      mediaIds.forEach((id, i) => {
        const m = p.media.find((x) => x.id === id)!;
        const dur = m.kind === 'image' ? 3 : Math.min(4, m.duration);
        const clip = makeClip(m.kind === 'image' ? 'image' : 'video', main.id, t, dur, {
          mediaId: id, name: m.name, srcDur: dur,
          effects: [{ id: `kb${i}`, effectId: 'kenburns', params: { amount: 0.45, speed: 0.25 }, enabled: true }],
          transition: i < mediaIds.length - 1 ? { type: types[i % types.length], duration: 0.8 } : undefined,
        });
        p.clips.push(clip);
        ids.push(clip.id);
        t += dur;
      });
      return ids;
    },
  },
];
