import { useEffect, useRef, useState } from 'react';
import type { AnimKind, BlendMode, Clip, CurvePoint, Curves, LoopKind, MaskShape, RGB, SpeedPoint, TextBgShape, TextStyle } from '../model/types';
import { STICKERS, getFonts, importUserFont, type FontEntry } from '../engine/text';
import { autoAdjustClip, processClipAudio, type AudioTool } from '../ai/smart';
import { beginGesture, endGesture, getState, setState, toast, transport, update, updateLive, useStore, withBusy } from '../model/store';
import { curveValues } from '../engine/compositor';
import { RATIOS, defaultColor, defaultCurves, defaultHsl, defaultWheels, uid } from '../model/defaults';
import { clamp, clipEnd, curveSpeedAt } from '../model/time';
import { copyAttributes, deleteSelected, duplicateSelected, freezeFrame, packMain, pasteAttributes, setSpeed, setSpeedCurve, splitClipAt } from '../model/ops';
import { EFFECTS, FILTERS, TRANSITIONS, effectDefaults } from '../engine/effects';
import { EQ_FREQS, EQ_PRESETS, VOICES } from '../engine/audioGraph';
import { parseCube } from '../analysis/media';
import { detectBeats, detectScenes, detectSilence, loudnessGain, matchColor, motionTrack, stabilize } from '../analysis/tools';
import { Check, Group, Icon, Num, PropSlider, Row, Section, Seg, editClip, editClipLive } from './widgets';
import { engine } from '../engine/preview';
import { MotionPanel } from './MotionPanel';

const BLENDS: BlendMode[] = ['normal', 'multiply', 'screen', 'overlay', 'darken', 'lighten', 'colorDodge', 'colorBurn', 'linearBurn', 'hardLight', 'softLight', 'difference', 'exclusion', 'add'];
const MASKS: MaskShape[] = ['none', 'linear', 'mirror', 'circle', 'rectangle', 'heart', 'star'];
const ANIMS: { v: AnimKind; label: string }[] = [
  { v: 'none', label: 'None' }, { v: 'fade', label: 'Fade' }, { v: 'slideLeft', label: 'Slide from right' }, { v: 'slideRight', label: 'Slide from left' },
  { v: 'slideUp', label: 'Slide from below' }, { v: 'slideDown', label: 'Slide from above' }, { v: 'zoomIn', label: 'Zoom in' }, { v: 'zoomOut', label: 'Zoom out' },
  { v: 'spin', label: 'Spin' }, { v: 'bounce', label: 'Bounce' }, { v: 'blurIn', label: 'Blur' }, { v: 'flipX', label: 'Flip across' },
  { v: 'flipY', label: 'Flip up' }, { v: 'swingIn', label: 'Swing' }, { v: 'rollIn', label: 'Roll in' }, { v: 'dropIn', label: 'Drop in' },
  { v: 'stretch', label: 'Stretch' }, { v: 'wipeIn', label: 'Wipe' },
  { v: 'fadeSlideUp', label: 'Fade and rise' }, { v: 'rotateZoom', label: 'Rotate zoom' }, { v: 'boom', label: 'Boom' },
  { v: 'blurZoom', label: 'Blur zoom' }, { v: 'glitchIn', label: 'Glitch' }, { v: 'expand', label: 'Expand' },
  { v: 'flipDown', label: 'Flip down' }, { v: 'elastic', label: 'Elastic' }, { v: 'drawOn', label: 'Draw on (shapes)' },
];
const LETTER_ANIMS: { v: AnimKind; label: string }[] = [
  { v: 'typewriter', label: 'Typewriter' }, { v: 'lettersPop', label: 'Letters pop' }, { v: 'lettersDrop', label: 'Letters drop' },
  { v: 'lettersRise', label: 'Letters rise' }, { v: 'lettersFade', label: 'Letters fade' }, { v: 'lettersZoom', label: 'Letters zoom' },
  { v: 'lettersSpin', label: 'Letters spin' }, { v: 'lettersFlip', label: 'Letters flip' }, { v: 'lettersWave', label: 'Letters wave' },
  { v: 'wordByWord', label: 'Word by word' }, { v: 'scramble', label: 'Decode' },
  { v: 'wordPop', label: 'Word pop' }, { v: 'lettersRoll', label: 'Roll up' }, { v: 'lettersShake', label: 'Shake in' },
  { v: 'lettersFlash', label: 'Flash' }, { v: 'lettersTumble', label: 'Tumble' }, { v: 'lettersBlur', label: 'Blur in' },
  { v: 'lettersSlide', label: 'Slide in' }, { v: 'lettersElastic', label: 'Elastic' }, { v: 'lettersGlow', label: 'Glow in' },
  { v: 'lettersSwing', label: 'Swing in' }, { v: 'lettersSplit', label: 'Gather' }, { v: 'lettersRandom', label: 'Random fade' },
  { v: 'lettersSqueeze', label: 'Squeeze' },
];
const LOOPS: { v: LoopKind; label: string; text?: boolean }[] = [
  { v: 'none', label: 'None' }, { v: 'pulse', label: 'Pulse' }, { v: 'heartbeat', label: 'Heartbeat' }, { v: 'float', label: 'Float' },
  { v: 'wiggle', label: 'Wiggle' }, { v: 'swing', label: 'Swing' }, { v: 'shake', label: 'Shake' }, { v: 'spin', label: 'Spin' },
  { v: 'flicker', label: 'Flicker' }, { v: 'breathe', label: 'Breathe' }, { v: 'jelly', label: 'Jelly' }, { v: 'orbit', label: 'Orbit' },
  { v: 'tilt', label: '3D tilt' }, { v: 'blink', label: 'Blink' }, { v: 'credits', label: 'Credits roll (bottom to top)' },
  { v: 'marquee', label: 'Marquee (right to left)' },
  { v: 'wave', label: 'Wave', text: true }, { v: 'bounceLetters', label: 'Bouncing letters', text: true },
  { v: 'jitter', label: 'Jitter', text: true }, { v: 'rainbow', label: 'Rainbow', text: true },
  { v: 'karaoke', label: 'Karaoke highlight', text: true }, { v: 'shine', label: 'Shine sweep', text: true },
  { v: 'neonFlicker', label: 'Neon flicker', text: true }, { v: 'glowPulse', label: 'Glow pulse', text: true },
  { v: 'typeLoop', label: 'Typing loop', text: true },
];
const BG_SHAPES: { v: TextBgShape; label: string }[] = [
  { v: 'box', label: 'Box' }, { v: 'pill', label: 'Pill' }, { v: 'bubble', label: 'Speech' }, { v: 'circle', label: 'Circle' },
  { v: 'underline', label: 'Underline' }, { v: 'highlight', label: 'Marker' }, { v: 'banner', label: 'Banner' }, { v: 'arrow', label: 'Arrow' },
  { v: 'tag', label: 'Tag' }, { v: 'slant', label: 'Slant' },
];
const HSL_NAMES = ['Red', 'Orange', 'Yellow', 'Green', 'Aqua', 'Blue', 'Purple', 'Magenta'];
const HSL_SWATCH = ['#e5484d', '#f08c2e', '#f5c542', '#87AD39', '#35c7c7', '#3e7bfa', '#A56FFF', '#e24bd2'];

const label = (s: string) => s.replace(/([A-Z])/g, ' $1').replace(/^./, (c) => c.toUpperCase());

function AnimSection({ clip }: { clip: Clip }) {
  const isText = clip.type === 'text';
  const row = (key: 'animIn' | 'animOut', title: string) => (
    <>
      <Row label={title}>
        <select aria-label={title} value={clip[key].kind} onChange={(e) => editClip(clip.id, (c) => { c[key].kind = e.target.value as AnimKind; })}>
          <optgroup label="Whole clip">{ANIMS.map((o) => <option key={o.v} value={o.v}>{o.label}</option>)}</optgroup>
          {isText && <optgroup label="Letter by letter">{LETTER_ANIMS.map((o) => <option key={o.v} value={o.v}>{o.label}</option>)}</optgroup>}
        </select>
      </Row>
      {clip[key].kind !== 'none' && <Num label="Duration" min={0.1} max={Math.max(0.2, Math.min(5, clip.duration))} value={clip[key].duration} onChange={(v) => editClipLive(clip.id, (c) => { c[key].duration = v; })} />}
    </>
  );
  const loop = clip.animLoop;
  return (
    <Section title="Animation">
      {row('animIn', 'In')}{row('animOut', 'Out')}
      <Row label="Loop">
        <select aria-label="Loop animation" value={loop.kind} onChange={(e) => editClip(clip.id, (c) => { c.animLoop = { ...c.animLoop, kind: e.target.value as LoopKind }; })}>
          {LOOPS.filter((o) => isText || !o.text).map((o) => <option key={o.v} value={o.v}>{o.label}</option>)}
        </select>
      </Row>
      {loop.kind !== 'none' && <>
        <Num label="Strength" min={0} max={1} scale={100} value={loop.amount} onChange={(v) => editClipLive(clip.id, (c) => { c.animLoop.amount = v; })} />
        <Num label="Speed" min={0.1} max={4} value={loop.speed} onChange={(v) => editClipLive(clip.id, (c) => { c.animLoop.speed = v; })} />
      </>}
    </Section>
  );
}

function SmartVisual({ clip }: { clip: Clip }) {
  const cut = clip.cutout, fb = clip.faceBlur;
  return (
    <>
      <Section title="Remove background" open={cut.enabled}>
        <Check label="Cut out people (on-device model)" checked={cut.enabled} onChange={(v) => editClip(clip.id, (c) => { c.cutout.enabled = v; })} />
        {cut.enabled && <>
          <Num label="Threshold" min={0.05} max={0.95} scale={100} value={cut.threshold} onChange={(v) => editClipLive(clip.id, (c) => { c.cutout.threshold = v; })} />
          <Num label="Soft edge" min={0} max={1} scale={100} value={cut.feather} onChange={(v) => editClipLive(clip.id, (c) => { c.cutout.feather = v; })} />
          <div className="muted" style={{ fontSize: 11 }}>Put a new background on a track below this clip.</div>
        </>}
      </Section>
      <Section title="Blur faces" open={fb.enabled}>
        <Check label="Hide every face (on-device model)" checked={fb.enabled} onChange={(v) => editClip(clip.id, (c) => { c.faceBlur.enabled = v; })} />
        {fb.enabled && <>
          <Seg value={fb.style} onChange={(v) => editClip(clip.id, (c) => { c.faceBlur.style = v; })} options={[{ v: 'mosaic', label: 'Mosaic' }, { v: 'blur', label: 'Blur' }, { v: 'solid', label: 'Block' }]} />
          <Num label="Strength" min={0} max={1} scale={100} value={fb.amount} onChange={(v) => editClipLive(clip.id, (c) => { c.faceBlur.amount = v; })} />
          <Num label="Cover more" min={0} max={1} scale={100} value={fb.expand} onChange={(v) => editClipLive(clip.id, (c) => { c.faceBlur.expand = v; })} />
          <div className="muted" style={{ fontSize: 11 }}>Works best on faces that are near the camera and facing it. Check the result before sharing.</div>
        </>}
      </Section>
    </>
  );
}

function TransformSection({ clip }: { clip: Clip }) {
  return (
    <Section title="Transform">
      <PropSlider clip={clip} prop="x" label="Position X" min={-1.5} max={1.5} />
      <PropSlider clip={clip} prop="y" label="Position Y" min={-1.5} max={1.5} />
      <PropSlider clip={clip} prop="scale" label="Scale" min={0.02} max={5} scale={100} />
      <PropSlider clip={clip} prop="rotation" label="Rotation" min={-360} max={360} step={0.5} />
      <PropSlider clip={clip} prop="opacity" label="Opacity" min={0} max={1} scale={100} />
      <Row label="Blend">
        <select aria-label="Blend mode" value={clip.blend} onChange={(e) => editClip(clip.id, (c) => { c.blend = e.target.value as BlendMode; })}>
          {BLENDS.map((b) => <option key={b} value={b}>{label(b)}</option>)}
        </select>
      </Row>
      <div className="row wrap" style={{ marginTop: 6 }}>
        <button className={`chip${clip.flipH ? ' on' : ''}`} aria-pressed={clip.flipH} onClick={() => editClip(clip.id, (c) => { c.flipH = !c.flipH; })}>Flip H</button>
        <button className={`chip${clip.flipV ? ' on' : ''}`} aria-pressed={clip.flipV} onClick={() => editClip(clip.id, (c) => { c.flipV = !c.flipV; })}>Flip V</button>
        <button className="chip" onClick={() => editClip(clip.id, (c) => { c.x = 0; c.y = 0; c.scale = 1; c.rotation = 0; c.opacity = 1; c.flipH = false; c.flipV = false; for (const k of ['x', 'y', 'scale', 'rotation', 'opacity']) delete c.keyframes[k]; })}>Reset</button>
        <button className="chip" onClick={() => fillCanvas(clip)}>Fill canvas</button>
      </div>
    </Section>
  );
}

function fillCanvas(clip: Clip) {
  const p = getState().project;
  const m = p.media.find((x) => x.id === clip.mediaId);
  if (!m?.width) return;
  const a = m.width / m.height, b = p.width / p.height;
  editClip(clip.id, (c) => { c.scale = Math.max(a / b, b / a); c.x = 0; c.y = 0; });
}

/** Remove a colour. The picker takes the colour straight from the preview, like CapCut. */
function ChromaSection({ clip }: { clip: Clip }) {
  const ck = clip.chroma;
  const picking = useStore((s) => s.chromaPick === clip.id);
  const setKey = (fn: (x: Clip['chroma']) => void) => editClipLive(clip.id, (c) => fn(c.chroma));
  // Leaving this clip (or the panel) ends picking.
  useEffect(() => () => { if (getState().chromaPick === clip.id) setState({ chromaPick: null }); }, [clip.id]);
  const pick = (on: boolean) => {
    if (on) {
      engine.pause();
      if (transport.time < clip.start || transport.time >= clipEnd(clip)) {
        engine.seek(clip.start + Math.min(0.1, clip.duration * 0.5));
      }
    }
    setState({ chromaPick: on ? clip.id : null });
  };
  return (
    <Section title="Chroma key" open={ck.enabled}>
      <Check label="Remove a colour" checked={ck.enabled} onChange={(v) => { editClip(clip.id, (c) => { c.chroma.enabled = v; }); pick(v); }} />
      {ck.enabled && <>
        <Row label="Key colour">
          <button className={`picker-btn${picking ? ' on' : ''}`} title={picking ? 'Click the preview to pick a colour (Esc to cancel)' : 'Pick a colour from the preview'}
            aria-label="Pick key colour from the preview" aria-pressed={picking} onClick={() => pick(!picking)}>
            <Icon name="eyedropper" size={15} />
          </button>
          <input type="color" aria-label="Key colour" value={ck.color} onChange={(e) => editClip(clip.id, (c) => { c.chroma.color = e.target.value; })} />
        </Row>
        {picking && <div className="muted" style={{ fontSize: 11, marginBottom: 6 }}>Click the colour to remove in the preview. Esc cancels.</div>}
        <Num label="Similarity" min={0} max={1} value={ck.similarity} onChange={(v) => setKey((x) => { x.similarity = v; })} />
        <Num label="Smoothness" min={0} max={1} value={ck.smoothness} onChange={(v) => setKey((x) => { x.smoothness = v; })} />
        <Num label="Spill" min={0} max={1} value={ck.spill} onChange={(v) => setKey((x) => { x.spill = v; })} />
      </>}
    </Section>
  );
}

function VideoTab({ clip }: { clip: Clip }) {
  const crop = (k: keyof Clip['crop'], v: number) => editClipLive(clip.id, (c) => { c.crop[k] = v; });
  const m = clip.mask;
  const setMask = (fn: (x: Clip['mask']) => void) => editClipLive(clip.id, (c) => fn(c.mask));
  const media = clip.type === 'video' || clip.type === 'image';
  return (
    <>
      <TransformSection clip={clip} />
      {media && <PanZoomSection clip={clip} />}
      {media && <Section title="Crop" open={false}>
        <Num label="Left" min={0} max={0.9} value={clip.crop.l} scale={100} onChange={(v) => crop('l', v)} />
        <Num label="Right" min={0} max={0.9} value={clip.crop.r} scale={100} onChange={(v) => crop('r', v)} />
        <Num label="Top" min={0} max={0.9} value={clip.crop.t} scale={100} onChange={(v) => crop('t', v)} />
        <Num label="Bottom" min={0} max={0.9} value={clip.crop.b} scale={100} onChange={(v) => crop('b', v)} />
      </Section>}
      <Section title="Mask" open={m.shape !== 'none'}>
        <div className="row wrap">{MASKS.map((s) => <button key={s} className={`chip${m.shape === s ? ' on' : ''}`} aria-pressed={m.shape === s} onClick={() => editClip(clip.id, (c) => { c.mask.shape = s; })}>{label(s)}</button>)}</div>
        {m.shape !== 'none' && <>
          <Num label="Center X" min={-0.5} max={0.5} value={m.x} onChange={(v) => setMask((x) => { x.x = v; })} />
          <Num label="Center Y" min={-0.5} max={0.5} value={m.y} onChange={(v) => setMask((x) => { x.y = v; })} />
          <Num label="Width" min={0.02} max={2} value={m.w} onChange={(v) => setMask((x) => { x.w = v; })} />
          <Num label="Height" min={0.02} max={2} value={m.h} onChange={(v) => setMask((x) => { x.h = v; })} />
          <Num label="Rotation" min={-180} max={180} step={1} value={m.rotation} onChange={(v) => setMask((x) => { x.rotation = v; })} />
          <Num label="Feather" min={0} max={1} value={m.feather} onChange={(v) => setMask((x) => { x.feather = v; })} />
          <Check label="Invert mask" checked={m.invert} onChange={(v) => editClip(clip.id, (c) => { c.mask.invert = v; })} />
        </>}
      </Section>
      {media && <ChromaSection clip={clip} />}
      {media && <SmartVisual clip={clip} />}
      {clip.type === 'sticker' && STICKERS.find((s) => s.id === clip.sticker)?.path && <Section title="Sticker colour">
        <Row label="Colour">
          <input type="color" aria-label="Sticker colour" value={clip.stickerColor ?? STICKERS.find((s) => s.id === clip.sticker)?.color ?? '#ffffff'} onChange={(e) => editClip(clip.id, (c) => { c.stickerColor = e.target.value; })} />
          <button className="chip" onClick={() => editClip(clip.id, (c) => { delete c.stickerColor; })}>Original</button>
        </Row>
      </Section>}
      <Section title="Border and shadow" open={false}>
        <Num label="Border" min={0} max={0.1} step={0.001} value={clip.border.width} onChange={(v) => editClipLive(clip.id, (c) => { c.border.width = v; })} />
        <Row label="Colour"><input type="color" aria-label="Border colour" value={clip.border.color} onChange={(e) => editClip(clip.id, (c) => { c.border.color = e.target.value; })} /></Row>
        <Num label="Shadow" min={0} max={1} value={clip.border.shadow} onChange={(v) => editClipLive(clip.id, (c) => { c.border.shadow = v; })} />
      </Section>
      <AnimSection clip={clip} />
      {clip.transition && <TransitionSection clip={clip} />}
    </>
  );
}

function TransitionSection({ clip }: { clip: Clip }) {
  const t = clip.transition!;
  return (
    <Section title="Transition to next clip">
      <Row label="Type">
        <select aria-label="Transition type" value={t.type} onChange={(e) => editClip(clip.id, (c) => { c.transition!.type = e.target.value; })}>
          {TRANSITIONS.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
        </select>
      </Row>
      <Num label="Duration" min={0.1} max={3} value={t.duration} onChange={(v) => editClipLive(clip.id, (c) => { c.transition!.duration = v; })} />
      <button className="chip" onClick={() => editClip(clip.id, (c) => { delete c.transition; })}>Remove transition</button>
    </Section>
  );
}

/** Hue slider drawn as a rainbow, so the colour being chosen is visible. */
function HueRow({ label, value, onChange }: { label: string; value: number; onChange: (v: number) => void }) {
  return (
    <div className="prop">
      <label>{label}</label>
      <input type="range" className="hue" aria-label={label} min={0} max={1} step={0.005} value={value}
        onPointerDown={beginGesture} onPointerUp={endGesture} onChange={(e) => onChange(Number(e.target.value))} />
      <span style={{ width: 18, height: 18, borderRadius: 4, background: `hsl(${value * 360} 90% 55%)` }} />
      <span />
    </div>
  );
}

function CurveEditor({ clip }: { clip: Clip }) {
  const [ch, setCh] = useState<keyof Curves>('rgb');
  const ref = useRef<HTMLCanvasElement>(null);
  const pts = clip.curves[ch];
  useEffect(() => {
    const c = ref.current;
    if (!c) return;
    const W = c.width, H = c.height;
    const g = c.getContext('2d')!;
    g.clearRect(0, 0, W, H);
    g.strokeStyle = '#27424f';
    g.beginPath();
    for (let i = 1; i < 4; i++) { g.moveTo((W * i) / 4, 0); g.lineTo((W * i) / 4, H); g.moveTo(0, (H * i) / 4); g.lineTo(W, (H * i) / 4); }
    g.stroke();
    const sorted = [...pts].sort((a, b) => a[0] - b[0]);
    // Draw the same smooth curve the renderer applies, not straight segments.
    const values = curveValues(pts);
    g.strokeStyle = { rgb: '#e6eef0', r: '#ff5c5c', g: '#6ee07a', b: '#6c95ff' }[ch];
    g.lineWidth = 2;
    g.beginPath();
    values.forEach((y, i) => { const px = (i / 255) * W, py = (1 - y) * H; if (i) g.lineTo(px, py); else g.moveTo(px, py); });
    g.stroke();
    g.fillStyle = '#A56FFF';
    for (const [x, y] of sorted) { g.beginPath(); g.arc(x * W, (1 - y) * H, 5, 0, 7); g.fill(); }
  }, [pts, ch]);

  const down = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const box = e.currentTarget.getBoundingClientRect();
    const at = (ev: { clientX: number; clientY: number }): CurvePoint => [clamp((ev.clientX - box.left) / box.width, 0, 1), clamp(1 - (ev.clientY - box.top) / box.height, 0, 1)];
    const [px, py] = at(e);
    let idx = pts.findIndex(([x, y]) => Math.hypot(x - px, y - py) < 0.05);
    // Right-click removes a middle point and never adds one.
    if (e.button === 2) {
      if (idx > 0 && idx < pts.length - 1) editClip(clip.id, (c) => { c.curves[ch].splice(idx, 1); });
      return;
    }
    beginGesture();
    if (idx < 0) {
      idx = pts.filter(([x]) => x < px).length;
      editClipLive(clip.id, (c) => { c.curves[ch].splice(idx, 0, [px, py]); });
    }
    const move = (ev: PointerEvent) => {
      const [x, y] = at(ev);
      editClipLive(clip.id, (c) => {
        const list = c.curves[ch];
        const end = idx === 0 || idx === list.length - 1;
        list[idx] = [end ? list[idx][0] : clamp(x, list[idx - 1][0] + 0.01, list[idx + 1][0] - 0.01), y];
      });
    };
    const up = () => { window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); endGesture(); };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  };

  const CURVE_PRESETS: { name: string; pts: CurvePoint[] }[] = [
    { name: 'S-Curve', pts: [[0, 0], [0.25, 0.16], [0.75, 0.84], [1, 1]] },
    { name: 'Matte Fade', pts: [[0, 0.12], [0.3, 0.28], [0.75, 0.78], [1, 0.94]] },
    { name: 'Soft Lift', pts: [[0, 0.05], [0.4, 0.52], [1, 1]] },
    { name: 'High Punch', pts: [[0, 0], [0.22, 0.1], [0.78, 0.9], [1, 1]] },
    { name: 'Invert', pts: [[0, 1], [1, 0]] },
  ];

  return (
    <>
      <div className="row" style={{ marginBottom: 6 }}>
        <Seg value={ch} onChange={setCh} options={[{ v: 'rgb', label: 'RGB' }, { v: 'r', label: 'R' }, { v: 'g', label: 'G' }, { v: 'b', label: 'B' }]} />
        <span className="spacer" />
        <button className="chip" onClick={() => editClip(clip.id, (c) => { c.curves = defaultCurves(); })}>Reset</button>
      </div>
      <div className="row wrap" style={{ marginBottom: 6 }}>
        {CURVE_PRESETS.map((pr) => (
          <button key={pr.name} className="chip" onClick={() => editClip(clip.id, (c) => { c.curves[ch] = pr.pts.map(([x, y]) => [x, y]); })}>{pr.name}</button>
        ))}
      </div>
      <canvas ref={ref} className="curve" width={280} height={190} aria-label="Tone curve. Drag to shape, right-click a point to remove it." onPointerDown={down} onContextMenu={(e) => e.preventDefault()} />
    </>
  );
}

function ColorWheel({ title, value, onChange }: { title: string; value: RGB; onChange: (v: RGB) => void }) {
  const ref = useRef<HTMLCanvasElement>(null);
  // Pull the point toward each primary at 0, 120 and 240 degrees.
  const dirs = [0, 120, 240].map((d) => [Math.cos((d * Math.PI) / 180), Math.sin((d * Math.PI) / 180)]);
  const point = dirs.reduce((acc, d, i) => [acc[0] + d[0] * value[i], acc[1] + d[1] * value[i]], [0, 0]);
  useEffect(() => {
    const c = ref.current;
    if (!c) return;
    const g = c.getContext('2d')!;
    const S = c.width, R = S / 2;
    const conic = g.createConicGradient(0, R, R);
    ['#ff4040', '#ffff40', '#40ff40', '#40ffff', '#4040ff', '#ff40ff', '#ff4040'].forEach((col, i) => conic.addColorStop(i / 6, col));
    g.fillStyle = conic;
    g.fillRect(0, 0, S, S);
    const fade = g.createRadialGradient(R, R, 0, R, R, R);
    fade.addColorStop(0, 'rgba(18,36,47,1)');
    fade.addColorStop(1, 'rgba(18,36,47,.25)');
    g.fillStyle = fade;
    g.fillRect(0, 0, S, S);
    g.fillStyle = '#fff';
    g.beginPath();
    g.arc(R + point[0] * R * 1.6, R + point[1] * R * 1.6, 4, 0, 7);
    g.fill();
  }, [point[0], point[1]]);

  const down = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const box = e.currentTarget.getBoundingClientRect();
    const set = (ev: { clientX: number; clientY: number }) => {
      let x = ((ev.clientX - box.left) / box.width) * 2 - 1, y = ((ev.clientY - box.top) / box.height) * 2 - 1;
      const r = Math.hypot(x, y);
      if (r > 1) { x /= r; y /= r; }
      const v = dirs.map((d) => (d[0] * x + d[1] * y) * 0.4) as RGB;
      onChange(v);
    };
    beginGesture();
    set(e);
    const move = (ev: PointerEvent) => set(ev);
    const up = () => { window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); endGesture(); };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  };
  return <div className="wheel"><canvas ref={ref} width={82} height={82} onPointerDown={down} onDoubleClick={() => onChange([0, 0, 0])} aria-label={`${title} colour wheel, double-click to reset`} />{title}</div>;
}

function ColorTab({ clip }: { clip: Clip }) {
  const [band, setBand] = useState(3);
  const luts = useStore((s) => s.project.luts);
  const lutInput = useRef<HTMLInputElement>(null);
  const prop = (k: string, l: string, min = -1, max = 1) => <PropSlider clip={clip} prop={`color.${k}`} label={l} min={min} max={max} scale={100} />;
  const wheel = (k: 'lift' | 'gamma' | 'gain', t: string) => <ColorWheel title={t} value={clip.wheels[k]} onChange={(v) => editClipLive(clip.id, (c) => { c.wheels[k] = v; })} />;
  const hsl = (i: number, v: number) => editClipLive(clip.id, (c) => { c.hsl[band][i] = v; });
  const importLut = async (f: File) => {
    try {
      const lut = parseCube(await f.text(), f.name.replace(/\.cube$/i, ''));
      update((p) => { p.luts.push(lut); p.clips.find((c) => c.id === clip.id)!.lutId = lut.id; });
    } catch (e) { toast((e as Error).message); }
  };
  return (
    <>
      <div className="row wrap" style={{ padding: '8px 0 2px' }}>
        {(clip.type === 'video' || clip.type === 'image') && <button className="chip" onClick={() => withBusy('Analysing colour', async () => {
          const color = await autoAdjustClip(clip);
          editClip(clip.id, (c) => { c.color = { ...c.color, ...color }; });
          toast('Auto adjust applied');
        })}>Auto adjust</button>}
        <button className="chip" onClick={copyAttributes}>Copy grade</button>
        <button className="chip" onClick={() => pasteAttributes({ color: true })}>Paste grade</button>
        <span className="spacer" />
        <button className="chip" onClick={() => editClip(clip.id, (c) => {
          c.color = defaultColor(); c.wheels = defaultWheels(); c.hsl = defaultHsl(); c.curves = defaultCurves(); c.filterId = ''; c.lutId = '';
          for (const k of Object.keys(c.keyframes)) if (k.startsWith('color.')) delete c.keyframes[k];
        })}>Reset all colour</button>
      </div>
      <Section title="Filter">
        <Row label="Look">
          <select aria-label="Filter" value={clip.filterId} onChange={(e) => editClip(clip.id, (c) => { c.filterId = e.target.value; })}>
            <option value="">None</option>
            {FILTERS.map((f) => <option key={f.id} value={f.id}>{f.name}</option>)}
          </select>
        </Row>
        {clip.filterId && <Num label="Strength" min={0} max={1} scale={100} value={clip.filterAmount} onChange={(v) => editClipLive(clip.id, (c) => { c.filterAmount = v; })} />}
      </Section>
      <Section title="Basic">
        {prop('exposure', 'Exposure')}{prop('brightness', 'Brightness')}{prop('contrast', 'Contrast')}{prop('highlights', 'Highlights')}{prop('shadows', 'Shadows')}
        {prop('whites', 'Whites')}{prop('blacks', 'Blacks')}{prop('saturation', 'Saturation')}{prop('vibrance', 'Vibrance')}
      </Section>
      <Section title="White balance">{prop('temperature', 'Temperature')}{prop('tint', 'Tint')}{prop('hue', 'Hue')}</Section>
      <Section title="Light">{prop('clarity', 'Clarity')}{prop('dehaze', 'Dehaze')}{prop('fillLight', 'Fill light', 0, 1)}</Section>
      <Section title="Black & white" open={clip.color.bw > 0}>{prop('bw', 'Amount', 0, 1)}{prop('bwTone', 'Cool / warm')}</Section>
      <Section title="Split toning" open={clip.color.shadowSat > 0 || clip.color.highlightSat > 0}>
        <HueRow label="Shadow hue" value={clip.color.shadowHue} onChange={(v) => editClipLive(clip.id, (c) => { c.color.shadowHue = v; })} />
        {prop('shadowSat', 'Shadow amount', 0, 1)}
        <HueRow label="Highlight hue" value={clip.color.highlightHue} onChange={(v) => editClipLive(clip.id, (c) => { c.color.highlightHue = v; })} />
        {prop('highlightSat', 'Highlight amount', 0, 1)}
        {prop('splitBalance', 'Balance')}
      </Section>
      <Section title="Finish" open={false}>{prop('sharpen', 'Sharpen', 0, 1)}{prop('fade', 'Fade', 0, 1)}{prop('vignette', 'Vignette', 0, 1)}{prop('grain', 'Grain', 0, 1)}</Section>
      <Section title="Colour wheels" open={false}><div className="row" style={{ justifyContent: 'space-between' }}>{wheel('lift', 'Shadows')}{wheel('gamma', 'Midtones')}{wheel('gain', 'Highlights')}</div></Section>
      <Section title="Curves" open={false}><CurveEditor clip={clip} /></Section>
      <Section title="HSL" open={false}>
        <div className="row" style={{ marginBottom: 6 }}>{HSL_SWATCH.map((c, i) => <button key={c} title={HSL_NAMES[i]} aria-label={HSL_NAMES[i]} aria-pressed={band === i} onClick={() => setBand(i)} style={{ width: 22, height: 22, borderRadius: '50%', background: c, outline: band === i ? '2px solid #fff' : 'none', outlineOffset: 1 }} />)}</div>
        <Num label="Hue" min={-1} max={1} scale={100} value={clip.hsl[band][0]} onChange={(v) => hsl(0, v)} />
        <Num label="Saturation" min={-1} max={1} scale={100} value={clip.hsl[band][1]} onChange={(v) => hsl(1, v)} />
        <Num label="Lightness" min={-1} max={1} scale={100} value={clip.hsl[band][2]} onChange={(v) => hsl(2, v)} />
      </Section>
      <Section title="LUT" open={false}>
        <Row label="3D LUT">
          <select aria-label="LUT" value={clip.lutId} onChange={(e) => editClip(clip.id, (c) => { c.lutId = e.target.value; })}>
            <option value="">None</option>
            {luts.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}
          </select>
        </Row>
        {clip.lutId && <Num label="Strength" min={0} max={1} scale={100} value={clip.lutAmount} onChange={(v) => editClipLive(clip.id, (c) => { c.lutAmount = v; })} />}
        <button className="chip" onClick={() => lutInput.current?.click()}>Import .cube</button>
        <input ref={lutInput} type="file" hidden accept=".cube" onChange={(e) => { const f = e.target.files?.[0]; if (f) importLut(f); e.target.value = ''; }} />
      </Section>
    </>
  );
}

const RAMPS: { name: string; points: SpeedPoint[] }[] = [
  { name: 'Slow middle', points: [{ x: 0, y: 2 }, { x: 0.4, y: 2 }, { x: 0.5, y: 0.3 }, { x: 0.6, y: 2 }, { x: 1, y: 2 }] },
  { name: 'Fast middle', points: [{ x: 0, y: 0.6 }, { x: 0.35, y: 0.6 }, { x: 0.5, y: 4 }, { x: 0.65, y: 0.6 }, { x: 1, y: 0.6 }] },
  { name: 'Build up', points: [{ x: 0, y: 0.4 }, { x: 1, y: 4 }] },
  { name: 'Wind down', points: [{ x: 0, y: 4 }, { x: 1, y: 0.4 }] },
  { name: 'Double pulse', points: [{ x: 0, y: 1 }, { x: 0.25, y: 3 }, { x: 0.5, y: 0.5 }, { x: 0.75, y: 3 }, { x: 1, y: 1 }] },
  { name: 'Montage', points: [{ x: 0, y: 2.5 }, { x: 0.25, y: 0.6 }, { x: 0.5, y: 2.5 }, { x: 0.75, y: 0.6 }, { x: 1, y: 2.5 }] },
  { name: 'Hero moment', points: [{ x: 0, y: 1 }, { x: 0.35, y: 1 }, { x: 0.47, y: 0.2 }, { x: 0.63, y: 0.2 }, { x: 0.78, y: 1 }, { x: 1, y: 1 }] },
  { name: 'Bullet time', points: [{ x: 0, y: 3 }, { x: 0.38, y: 3 }, { x: 0.45, y: 0.15 }, { x: 0.6, y: 0.15 }, { x: 0.67, y: 3 }, { x: 1, y: 3 }] },
  { name: 'Jumper', points: [{ x: 0, y: 1.5 }, { x: 0.3, y: 4 }, { x: 0.45, y: 0.4 }, { x: 0.55, y: 0.4 }, { x: 0.7, y: 4 }, { x: 1, y: 1.5 }] },
  { name: 'Flash in', points: [{ x: 0, y: 5 }, { x: 0.3, y: 3 }, { x: 0.5, y: 1 }, { x: 1, y: 1 }] },
  { name: 'Flash out', points: [{ x: 0, y: 1 }, { x: 0.5, y: 1 }, { x: 0.7, y: 3 }, { x: 1, y: 5 }] },
];

/** Pan and zoom moves: scale multiplier and position offset at the start and end of the clip. */
const PAN_ZOOM: { name: string; from: [number, number, number]; to: [number, number, number] }[] = [
  { name: 'Zoom in', from: [1, 0, 0], to: [1.3, 0, 0] },
  { name: 'Zoom out', from: [1.3, 0, 0], to: [1, 0, 0] },
  { name: 'Pan left', from: [1.25, 0.1, 0], to: [1.25, -0.1, 0] },
  { name: 'Pan right', from: [1.25, -0.1, 0], to: [1.25, 0.1, 0] },
  { name: 'Pan up', from: [1.25, 0, 0.1], to: [1.25, 0, -0.1] },
  { name: 'Pan down', from: [1.25, 0, -0.1], to: [1.25, 0, 0.1] },
  { name: 'Zoom to top left', from: [1, 0, 0], to: [1.45, 0.16, 0.16] },
  { name: 'Zoom to top right', from: [1, 0, 0], to: [1.45, -0.16, 0.16] },
  { name: 'Zoom to bottom left', from: [1, 0, 0], to: [1.45, 0.16, -0.16] },
  { name: 'Zoom to bottom right', from: [1, 0, 0], to: [1.45, -0.16, -0.16] },
];

function PanZoomSection({ clip }: { clip: Clip }) {
  const has = !!(clip.keyframes.scale && clip.keyframes.x);
  const apply = (m: (typeof PAN_ZOOM)[number]) => editClip(clip.id, (c) => {
    const base = c.scale;
    const d = c.duration;
    c.keyframes.scale = [{ t: 0, v: base * m.from[0], ease: 'inout' }, { t: d, v: base * m.to[0], ease: 'inout' }];
    c.keyframes.x = [{ t: 0, v: c.x + m.from[1], ease: 'inout' }, { t: d, v: c.x + m.to[1], ease: 'inout' }];
    c.keyframes.y = [{ t: 0, v: c.y + m.from[2], ease: 'inout' }, { t: d, v: c.y + m.to[2], ease: 'inout' }];
  });
  return (
    <Section title="Pan and zoom" open={false}>
      <div className="muted" style={{ fontSize: 12, marginBottom: 6 }}>A slow camera move across the whole clip, written as keyframes you can fine-tune.</div>
      <div className="row wrap">
        {PAN_ZOOM.map((m) => <button key={m.name} className="chip" onClick={() => apply(m)}>{m.name}</button>)}
        {has && <button className="chip" onClick={() => editClip(clip.id, (c) => { delete c.keyframes.scale; delete c.keyframes.x; delete c.keyframes.y; })}>Remove move</button>}
      </div>
    </Section>
  );
}

function SpeedGraph({ clip }: { clip: Clip }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const pts = clip.speedCurve!;
  useEffect(() => {
    const c = ref.current;
    if (!c) return;
    const W = c.width, H = c.height, g = c.getContext('2d')!;
    const toY = (s: number) => H - (Math.log2(s) + 3.4) / 6.8 * H;
    g.clearRect(0, 0, W, H);
    g.strokeStyle = '#27424f';
    g.beginPath(); g.moveTo(0, toY(1)); g.lineTo(W, toY(1)); g.stroke();
    g.strokeStyle = '#87AD39'; g.lineWidth = 2;
    g.beginPath();
    for (let x = 0; x <= W; x += 2) { const y = toY(curveSpeedAt(pts, x / W)); if (x) g.lineTo(x, y); else g.moveTo(x, y); }
    g.stroke();
    g.fillStyle = '#A56FFF';
    for (const p of pts) { g.beginPath(); g.arc(p.x * W, toY(p.y), 5, 0, 7); g.fill(); }
  }, [pts]);
  const down = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const box = e.currentTarget.getBoundingClientRect();
    const pos = (ev: { clientX: number; clientY: number }) => ({
      x: clamp((ev.clientX - box.left) / box.width, 0, 1),
      y: clamp(Math.pow(2, (1 - (ev.clientY - box.top) / box.height) * 6.8 - 3.4), 0.1, 10),
    });
    const p0 = pos(e);
    const idx = pts.findIndex((p) => Math.abs(p.x - p0.x) < 0.05);
    if (idx < 0) return;
    beginGesture();
    const move = (ev: PointerEvent) => {
      const p = pos(ev);
      update2(clip.id, (list) => {
        const end = idx === 0 || idx === list.length - 1;
        list[idx] = { x: end ? list[idx].x : clamp(p.x, list[idx - 1].x + 0.02, list[idx + 1].x - 0.02), y: p.y };
      });
    };
    const up = () => { window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); endGesture(); };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  };
  return <canvas ref={ref} className="curve" style={{ height: 130 }} width={280} height={130} aria-label="Speed curve. Drag points to change speed." onPointerDown={down} />;
}

/** Edit a speed curve on the project copy being changed, so retiming packs that copy. */
function update2(id: string, fn: (list: SpeedPoint[]) => void) {
  updateLive((p) => {
    const c = p.clips.find((x) => x.id === id);
    if (!c?.speedCurve) return;
    const list = c.speedCurve.map((q) => ({ ...q }));
    fn(list);
    setSpeedCurve(p, c, list);
  });
}

function SpeedTab({ clip }: { clip: Clip }) {
  const ramp = !!clip.speedCurve;
  type P = Parameters<Parameters<typeof update>[0]>[0];
  const apply = (fn: (c: Clip, p: P) => void) => update((p) => { const c = p.clips.find((x) => x.id === clip.id); if (c) { fn(c, p); packMain(p); } });
  // Slider drags join history as one step.
  const applyLive = (fn: (c: Clip, p: P) => void) => updateLive((p) => { const c = p.clips.find((x) => x.id === clip.id); if (c) { fn(c, p); packMain(p); } });
  return (
    <>
      <Section title="Speed">
        <Seg value={ramp ? 'ramp' : 'constant'} onChange={(v) => apply((c, p) => setSpeedCurve(p, c, v === 'ramp' ? RAMPS[0].points : undefined))} options={[{ v: 'constant', label: 'Constant' }, { v: 'ramp', label: 'Speed ramp' }]} />
        {!ramp && <div style={{ marginTop: 6 }}>
          <div className="prop">
            <label>Speed</label>
            <input type="range" aria-label="Speed" min={-3.32} max={3.32} step={0.01} value={Math.log2(clip.speed)}
              onPointerDown={beginGesture} onPointerUp={endGesture} onKeyUp={endGesture}
              onChange={(e) => applyLive((c, p) => setSpeed(p, c, Math.pow(2, Number(e.target.value))))} />
            <input type="number" aria-label="Speed value" min={0.1} max={10} step={0.1} value={Number(clip.speed.toFixed(2))} onChange={(e) => { const v = Number(e.target.value); if (v > 0) apply((c, p) => setSpeed(p, c, v)); }} />
            <span>x</span>
          </div>
          <div className="row wrap" style={{ marginTop: 6 }}>{[0.25, 0.5, 1, 1.5, 2, 4].map((s) => <button key={s} className={`chip${clip.speed === s ? ' on' : ''}`} onClick={() => apply((c, p) => setSpeed(p, c, s))}>{s}x</button>)}</div>
        </div>}
        {ramp && <div style={{ marginTop: 8 }}>
          <SpeedGraph clip={clip} />
          <div className="row wrap" style={{ marginTop: 6 }}>{RAMPS.map((r) => <button key={r.name} className="chip" onClick={() => apply((c, p) => setSpeedCurve(p, c, r.points))}>{r.name}</button>)}</div>
        </div>}
        <div className="muted" style={{ fontSize: 12, marginTop: 8 }}>Length: {clip.duration.toFixed(2)}s</div>
      </Section>
      <Section title="Direction">
        <Check label="Play in reverse" checked={clip.reverse} onChange={(v) => editClip(clip.id, (c) => { c.reverse = v; })} />
        <div className="muted" style={{ fontSize: 12 }}>Reverse clips play silently and slower in preview. The exported file is smooth and includes reversed sound.</div>
      </Section>
    </>
  );
}

function AudioTab({ clip }: { clip: Clip }) {
  const a = clip.audio;
  const set = (fn: (x: Clip['audio']) => void) => editClipLive(clip.id, (c) => fn(c.audio));
  return (
    <>
      <Section title="Basic">
        <PropSlider clip={clip} prop="audio.volume" label="Volume" min={0} max={2} scale={100} />
        <Num label="Pan" min={-1} max={1} value={a.pan} onChange={(v) => set((x) => { x.pan = v; })} />
        <Num label="Fade in" min={0} max={Math.min(10, clip.duration)} value={a.fadeIn} onChange={(v) => set((x) => { x.fadeIn = v; })} />
        <Num label="Fade out" min={0} max={Math.min(10, clip.duration)} value={a.fadeOut} onChange={(v) => set((x) => { x.fadeOut = v; })} />
        <Num label="Pitch" min={-12} max={12} step={1} value={a.pitch} onChange={(v) => set((x) => { x.pitch = v; })} />
        <Check label="Keep pitch when speed changes" checked={a.preservePitch} onChange={(v) => editClip(clip.id, (c) => { c.audio.preservePitch = v; })} />
      </Section>
      <Section title="Voice changer">
        <div className="row wrap">{VOICES.map((v) => <button key={v.id} className={`chip${a.voice === v.id ? ' on' : ''}`} aria-pressed={a.voice === v.id} onClick={() => editClip(clip.id, (c) => { c.audio.voice = v.id; })}>{v.name}</button>)}</div>
      </Section>
      <Section title="Clean up">
        <Num label="Noise cut" min={0} max={1} scale={100} value={a.denoise} onChange={(v) => set((x) => { x.denoise = v; })} />
        <Num label="Reverb" min={0} max={1} scale={100} value={a.reverb} onChange={(v) => set((x) => { x.reverb = v; })} />
        <Check label="Compressor" checked={a.compressor} onChange={(v) => editClip(clip.id, (c) => { c.audio.compressor = v; })} />
      </Section>
      <Section title="Smart audio">
        <div className="row wrap">
          {([['clean', 'Clean voice'], ['voice', 'Voice only'], ['novocals', 'Remove vocals'], ['detach', 'Detach audio']] as [AudioTool, string][])
            .filter(([t]) => t !== 'detach' || clip.type === 'video')
            .map(([tool, label]) => (
              <button key={tool} className="chip" onClick={() => withBusy(label, async () => {
                const id = await processClipAudio(clip.id, tool, (p) => setState({ busy: `${label} ${Math.round(p * 100)}%` }));
                setState({ selection: [id] });
                toast(`${label} done`);
              })}>{label}</button>
            ))}
        </div>
        <div className="muted" style={{ fontSize: 11, marginTop: 4 }}>Clean voice uses an on-device noise model (RNNoise). Vocal removal needs stereo music with the voice in the centre.</div>
      </Section>
      <Section title="Ducking" open={false}>
        <Num label="Lower others" min={0} max={1} scale={100} value={a.duckOthers} onChange={(v) => set((x) => { x.duckOthers = v; })} />
        <div className="muted" style={{ fontSize: 12 }}>While this clip plays, all other audio drops by this much. Use it on a voiceover to make music dip.</div>
      </Section>
      <Section title="10-band equalizer" open={false}>
        <div className="row wrap" style={{ marginBottom: 6 }}>
          {EQ_PRESETS.map((pr) => (
            <button key={pr.id} className="chip" onClick={() => editClip(clip.id, (c) => { c.audio.eq = [...pr.gains]; })}>{pr.name}</button>
          ))}
        </div>
        {EQ_FREQS.map((f, i) => <Num key={f} label={f >= 1000 ? `${f / 1000} kHz` : `${f} Hz`} min={-12} max={12} step={0.5} value={a.eq[i]} onChange={(v) => set((x) => { x.eq[i] = v; })} />)}
      </Section>
    </>
  );
}

/** Fonts grouped by where they come from, with each name shown in its own typeface. */
export function FontPicker({ value, onChange }: { value: string; onChange: (f: string) => void }) {
  const [fonts, setFonts] = useState(getFonts());
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => {
    const on = () => setFonts(getFonts());
    window.addEventListener('fl-fonts', on);
    return () => window.removeEventListener('fl-fonts', on);
  }, []);
  const groups: [string, FontEntry['source']][] = [['My fonts', 'user'], ['In this project', 'project'], ['FloraLeaf fonts', 'bundled'], ['On this computer', 'system']];
  const importFont = async (file: File) => {
    try {
      const { family, path } = await importUserFont(file);
      // The project remembers the file too, so it still opens on a computer without this library.
      update((p) => { if (path && !p.fonts.some((f) => f.path === path)) p.fonts.push({ family, path }); });
      onChange(family);
      toast(`${family} added to your fonts. It's available in every project.`);
    } catch (e) { toast(`Could not load that font: ${(e as Error).message}`); }
  };
  return (
    <Row label="Font">
      <select aria-label="Font" value={value} style={{ fontFamily: `"${value}"` }} onChange={(e) => onChange(e.target.value)}>
        {!fonts.some((f) => f.family === value) && <option value={value}>{value}</option>}
        {groups.map(([label, source]) => {
          const list = fonts.filter((f) => f.source === source);
          return list.length ? <optgroup key={source} label={label}>{list.map((f) => <option key={f.family} value={f.family} style={{ fontFamily: `"${f.family}"` }}>{f.family}</option>)}</optgroup> : null;
        })}
      </select>
      <button className="chip" title="Import a .ttf or .otf font" onClick={() => input.current?.click()}>+</button>
      <input ref={input} type="file" hidden accept=".ttf,.otf,.woff,.woff2" onChange={(e) => { const f = e.target.files?.[0]; if (f) importFont(f); e.target.value = ''; }} />
    </Row>
  );
}

function TextTab({ clip }: { clip: Clip }) {
  const s = clip.text!;
  const set = (fn: (x: TextStyle) => void) => editClipLive(clip.id, (c) => fn(c.text!));
  const once = (fn: (x: TextStyle) => void) => editClip(clip.id, (c) => fn(c.text!));
  return (
    <>
      <Section title="Text">
        <textarea aria-label="Text content" value={s.text} onFocus={beginGesture} onBlur={endGesture} onChange={(e) => set((x) => { x.text = e.target.value; })} />
        <Group title="Font">
        <FontPicker value={s.font} onChange={(f) => once((x) => { x.font = f; })} />
        <Num label="Size" min={12} max={400} step={1} value={s.size} onChange={(v) => set((x) => { x.size = v; })} />
        <Num label="Weight" min={100} max={900} step={100} value={s.weight} onChange={(v) => set((x) => { x.weight = v; })} />
        </Group>
        <Group title="Layout">
        <Num label="Spacing" min={-10} max={60} step={1} value={s.letterSpacing} onChange={(v) => set((x) => { x.letterSpacing = v; })} />
        <Num label="Line height" min={0.8} max={2.5} value={s.lineHeight} onChange={(v) => set((x) => { x.lineHeight = v; })} />
        <Num label="Curve" min={-1} max={1} scale={100} value={s.curve} onChange={(v) => set((x) => { x.curve = v; })} />
        <div className="row wrap">
          <Seg value={s.align} onChange={(v) => once((x) => { x.align = v; })} options={[{ v: 'left', label: 'Left' }, { v: 'center', label: 'Center' }, { v: 'right', label: 'Right' }]} />
          <button className={`chip${s.italic ? ' on' : ''}`} aria-pressed={s.italic} onClick={() => once((x) => { x.italic = !x.italic; })}>Italic</button>
          <button className={`chip${s.underline ? ' on' : ''}`} aria-pressed={s.underline} onClick={() => once((x) => { x.underline = !x.underline; })}>Underline</button>
          <button className={`chip${s.uppercase ? ' on' : ''}`} aria-pressed={s.uppercase} onClick={() => once((x) => { x.uppercase = !x.uppercase; })}>ABC</button>
        </div>
        </Group>
        <Group title="Colour">
        <Row label="Colour"><input type="color" aria-label="Text colour" value={s.color} onChange={(e) => set((x) => { x.color = e.target.value; })} />
          <Check label="Gradient" checked={s.gradient} onChange={(v) => once((x) => { x.gradient = v; })} />
          {s.gradient && <input type="color" aria-label="Gradient colour" value={s.gradientColor} onChange={(e) => set((x) => { x.gradientColor = e.target.value; })} />}
        </Row>
        {s.gradient && <Num label="Gradient angle" min={0} max={360} step={1} value={s.gradientAngle} onChange={(v) => set((x) => { x.gradientAngle = v; })} />}
        <Check label="Outline only (hollow)" checked={s.hollow} onChange={(v) => once((x) => { x.hollow = v; })} />
        {clip.animLoop.kind === 'karaoke' && <Row label="Highlight"><input type="color" aria-label="Karaoke highlight colour" value={s.highlightColor} onChange={(e) => set((x) => { x.highlightColor = e.target.value; })} /></Row>}
        </Group>
      </Section>
      <Section title="Stroke" open={false}>
        <Row label="Colour"><input type="color" aria-label="Stroke colour" value={s.strokeColor} onChange={(e) => set((x) => { x.strokeColor = e.target.value; })} /></Row>
        <Num label="Width" min={0} max={30} step={0.5} value={s.strokeWidth} onChange={(v) => set((x) => { x.strokeWidth = v; })} />
        <Row label="Outer colour"><input type="color" aria-label="Second outline colour" value={s.stroke2Color} onChange={(e) => set((x) => { x.stroke2Color = e.target.value; })} /></Row>
        <Num label="Outer width" min={0} max={30} step={0.5} value={s.stroke2Width} onChange={(v) => set((x) => { x.stroke2Width = v; })} />
      </Section>
      <Section title="3D depth" open={s.extrudeDepth > 0}>
        <Row label="Colour"><input type="color" aria-label="Depth colour" value={s.extrudeColor} onChange={(e) => set((x) => { x.extrudeColor = e.target.value; })} /></Row>
        <Num label="Depth" min={0} max={40} step={1} value={s.extrudeDepth} onChange={(v) => set((x) => { x.extrudeDepth = v; })} />
      </Section>
      <Section title="Shadow" open={false}>
        <Row label="Colour"><input type="color" aria-label="Shadow colour" value={s.shadowColor} onChange={(e) => set((x) => { x.shadowColor = e.target.value; })} /></Row>
        <Num label="Blur" min={0} max={80} step={1} value={s.shadowBlur} onChange={(v) => set((x) => { x.shadowBlur = v; })} />
        <Num label="Offset X" min={-40} max={40} step={1} value={s.shadowX} onChange={(v) => set((x) => { x.shadowX = v; })} />
        <Num label="Offset Y" min={-40} max={40} step={1} value={s.shadowY} onChange={(v) => set((x) => { x.shadowY = v; })} />
      </Section>
      <Section title="Background shape" open={s.bgOpacity > 0}>
        <div className="row wrap" style={{ marginBottom: 6 }}>{BG_SHAPES.map((b) => (
          <button key={b.v} className={`chip${s.bgShape === b.v && s.bgOpacity > 0 ? ' on' : ''}`} aria-pressed={s.bgShape === b.v && s.bgOpacity > 0}
            onClick={() => once((x) => { x.bgShape = b.v; if (x.bgOpacity === 0) x.bgOpacity = 1; })}>{b.label}</button>
        ))}<button className="chip" onClick={() => once((x) => { x.bgOpacity = 0; })}>None</button></div>
        <Row label="Colour"><input type="color" aria-label="Background colour" value={s.bgColor} onChange={(e) => set((x) => { x.bgColor = e.target.value; })} /></Row>
        <Num label="Opacity" min={0} max={1} scale={100} value={s.bgOpacity} onChange={(v) => set((x) => { x.bgOpacity = v; })} />
        <Num label="Padding" min={0} max={100} step={1} value={s.bgPadding} onChange={(v) => set((x) => { x.bgPadding = v; })} />
        <Num label="Radius" min={0} max={80} step={1} value={s.bgRadius} onChange={(v) => set((x) => { x.bgRadius = v; })} />
      </Section>
      <TransformSection clip={clip} />
      <AnimSection clip={clip} />
    </>
  );
}

function EffectsTab({ clip }: { clip: Clip }) {
  const move = (idx: number, dir: -1 | 1) => editClip(clip.id, (c) => {
    const next = idx + dir;
    if (next < 0 || next >= c.effects.length) return;
    const [item] = c.effects.splice(idx, 1);
    c.effects.splice(next, 0, item);
  });
  return (
    <div style={{ paddingTop: 8 }}>
      {clip.effects.length === 0 && <div className="muted">No effects yet. Open the Effects panel on the left to add one.</div>}
      {clip.effects.map((e, idx) => {
        const def = EFFECTS.find((x) => x.id === e.effectId);
        if (!def) return null;
        return (
          <div key={e.id} className="fx-item">
            <div className="row">
              <Check label={def.name} checked={e.enabled} onChange={(v) => editClip(clip.id, (c) => { c.effects.find((x) => x.id === e.id)!.enabled = v; })} />
              <span className="spacer" />
              {clip.effects.length > 1 && (
                <>
                  <button className="chip" disabled={idx === 0} title="Move effect up" onClick={() => move(idx, -1)}>↑</button>
                  <button className="chip" disabled={idx === clip.effects.length - 1} title="Move effect down" onClick={() => move(idx, 1)}>↓</button>
                </>
              )}
              <button className="chip" title="Reset effect parameters" onClick={() => editClip(clip.id, (c) => { c.effects.find((x) => x.id === e.id)!.params = effectDefaults(def); })}>Reset</button>
              <button className="chip" aria-label={`Remove ${def.name}`} onClick={() => editClip(clip.id, (c) => { c.effects = c.effects.filter((x) => x.id !== e.id); })}>Remove</button>
            </div>
            {def.params.map((q) => <Num key={q.key} label={q.label} min={q.min} max={q.max} scale={100} value={e.params[q.key] ?? q.def} onChange={(v) => editClipLive(clip.id, (c) => { c.effects.find((x) => x.id === e.id)!.params[q.key] = v; })} />)}
          </div>
        );
      })}
    </div>
  );
}

function ToolsTab({ clip }: { clip: Clip }) {
  const project = useStore((s) => s.project);
  const asset = project.media.find((m) => m.id === clip.mediaId);
  const [sens, setSens] = useState(0.5);
  const [silenceDb, setDb] = useState(-40);
  const [minLen, setMinLen] = useState(0.5);
  const [follower, setFollower] = useState('');
  const [trackOpen, setTrackOpen] = useState(false);
  const [stab, setStab] = useState(0.5);
  const [reference, setReference] = useState('');
  // The patch lives in the store so the preview can draw it and set it by clicking.
  const storedBox = useStore((s) => (s.trackBox?.clipId === clip.id ? s.trackBox : null));
  const box = storedBox ?? { x: 0.5, y: 0.5, w: 0.08 };
  const setBox = (b: { x: number; y: number; w: number }) => setState({ trackBox: { clipId: clip.id, ...b } });
  useEffect(() => {
    if (trackOpen) setState({ trackBox: { clipId: clip.id, x: box.x, y: box.y, w: box.w } });
    else setState({ trackBox: null });
    return () => setState({ trackBox: null });
  }, [trackOpen, clip.id]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!asset) return <div className="muted" style={{ paddingTop: 8 }}>Tools work on video and audio clips.</div>;

  const isVideo = clip.type === 'video';
  const hasAudio = asset.kind === 'audio' || asset.hasAudio;
  const followers = project.clips.filter((c) => (c.type === 'text' || c.type === 'sticker' || c.type === 'image') && c.id !== clip.id && c.start < clipEnd(clip) && clipEnd(c) > clip.start);
  const references = project.clips.filter((c) => (c.type === 'video' || c.type === 'image') && c.id !== clip.id);
  const progress = (name: string) => (n: number) => setState({ busy: `${name} ${Math.round(n * 100)}%` });

  const scenes = () => withBusy('Finding scenes', async () => {
    const cuts = await detectScenes(asset, clip, sens, progress('Finding scenes'));
    if (!cuts.length) { toast('No hard cuts found. Try a higher sensitivity.'); return; }
    update((p) => splitClipAt(p, clip.id, cuts));
    toast(`Split into ${cuts.length + 1} scenes`);
  });

  const silence = () => withBusy('Finding silence', async () => {
    if (clip.reverse || clip.speedCurve) { toast('Silence removal works on forward clips at constant speed'); return; }
    const lo = clip.in, hi = clip.in + clip.srcDur;
    const ranges = await detectSilence(asset, lo, hi, silenceDb, minLen);
    if (!ranges.length) { toast('No silence found at this level'); return; }
    const rate = clip.srcDur / clip.duration;
    const times = ranges.flatMap(([a, b]) => [clip.start + (a - lo) / rate, clip.start + (b - lo) / rate]);
    update((p) => {
      splitClipAt(p, clip.id, times);
      const inRange = (c: Clip) => c.trackId === clip.trackId && ranges.some(([a, b]) => {
        const s = clip.start + (a - lo) / rate, e = clip.start + (b - lo) / rate;
        return c.start >= s - 0.02 && clipEnd(c) <= e + 0.02;
      });
      const removed = p.clips.filter(inRange);
      p.clips = p.clips.filter((c) => !removed.includes(c));
      // Close each hole, from the last to the first.
      for (const r of [...removed].sort((a, b) => b.start - a.start)) {
        for (const c of p.clips) if (c.trackId === r.trackId && c.start >= clipEnd(r) - 0.02) c.start -= r.duration;
      }
      packMain(p);
    });
    setState({ selection: [] });
    toast(`Removed ${ranges.length} silent section${ranges.length > 1 ? 's' : ''}`);
  });

  const beats = () => withBusy('Finding beats', async () => {
    const { beats: list, bpm } = await detectBeats(asset);
    const rate = clip.srcDur / clip.duration;
    const marks = list.filter((b) => b >= clip.in && b <= clip.in + clip.srcDur).map((b) => clip.start + (b - clip.in) / rate);
    update((p) => {
      p.markers = p.markers.filter((m) => !m.beat);
      p.markers.push(...marks.map((t) => ({ id: uid('mk'), t, label: 'Beat', color: '#87AD39', beat: true })));
    });
    toast(`${marks.length} beats at about ${bpm} BPM. Clips now snap to them.`);
  });

  const cutToBeats = () => {
    const main = project.markers.filter((m) => m.beat).map((m) => m.t).filter((t) => t > clip.start && t < clipEnd(clip));
    if (!main.length) { toast('Run beat detection on your music first'); return; }
    update((p) => splitClipAt(p, clip.id, main));
    toast(`Cut into ${main.length + 1} pieces on the beat`);
  };

  const normalize = () => withBusy('Measuring loudness', async () => {
    const g = await loudnessGain(asset, clip.in, clip.in + clip.srcDur);
    editClip(clip.id, (c) => { c.audio.volume = g; });
    toast(`Volume set to ${Math.round(g * 100)}%`);
  });

  const track = () => withBusy('Tracking', async () => {
    const f = project.clips.find((c) => c.id === follower);
    if (!f) { toast('Pick something to attach first'); return; }
    const r = await motionTrack(project, asset, clip, f, { x: box.x, y: box.y, w: box.w, h: box.w * (asset.width / Math.max(1, asset.height)) }, progress('Tracking'));
    editClip(f.id, (c) => { c.keyframes.x = r.xs; c.keyframes.y = r.ys; });
    toast('Motion path applied');
  });

  const steady = () => withBusy('Stabilizing', async () => {
    const r = await stabilize(project, asset, clip, stab, progress('Stabilizing'));
    editClip(clip.id, (c) => { c.keyframes.x = r.xs; c.keyframes.y = r.ys; c.scale = r.scale; });
    toast('Stabilized. Remove the X and Y keyframes to undo it, or press Ctrl+Z.');
  });

  const match = () => withBusy('Matching colour', async () => {
    const ref = project.clips.find((c) => c.id === reference);
    const refAsset = project.media.find((m) => m.id === ref?.mediaId);
    if (!ref || !refAsset) { toast('Pick a reference clip first'); return; }
    const r = await matchColor(asset, clip, refAsset, ref);
    editClip(clip.id, (c) => { c.wheels.gain = r.gain; c.wheels.lift = r.lift; });
    toast('Colour matched');
  });

  return (
    <>
      {isVideo && <Section title="Scene detection">
        <Num label="Sensitivity" min={0} max={1} scale={100} value={sens} onChange={setSens} />
        <button className="btn block" onClick={scenes}>Split at scene changes</button>
      </Section>}
      {hasAudio && <Section title="Silence removal">
        <Num label="Threshold dB" min={-70} max={-15} step={1} value={silenceDb} onChange={setDb} />
        <Num label="Min length" min={0.1} max={3} value={minLen} onChange={setMinLen} />
        <button className="btn block" onClick={silence}>Cut silent parts</button>
      </Section>}
      {hasAudio && <Section title="Beats and loudness">
        <div className="row wrap">
          <button className="btn" onClick={beats}>Detect beats</button>
          <button className="btn" onClick={normalize}>Normalize loudness</button>
        </div>
      </Section>}
      {isVideo && <Section title="Cut to beat" open={false}>
        <button className="btn block" onClick={cutToBeats}>Split this clip on beat markers</button>
      </Section>}
      {isVideo && <Section title="Motion tracking" open={false} onToggle={setTrackOpen}>
        <div className="muted" style={{ fontSize: 12, marginBottom: 6 }}>Click the object in the preview, then shrink the dashed box until it just fits the object. A box that is mostly background follows the background.</div>
        <Num label="Point X" min={0} max={1} scale={100} value={box.x} onChange={(x) => setBox({ ...box, x })} />
        <Num label="Point Y" min={0} max={1} scale={100} value={box.y} onChange={(y) => setBox({ ...box, y })} />
        <Num label="Box size" min={0.03} max={0.4} scale={100} value={box.w} onChange={(w) => setBox({ ...box, w })} />
        <Row label="Attach">
          <select aria-label="Clip to attach" value={follower} onChange={(e) => setFollower(e.target.value)}>
            <option value="">Choose a clip</option>
            {followers.map((c) => <option key={c.id} value={c.id}>{c.type === 'text' ? c.text?.text.slice(0, 24) : c.name}</option>)}
          </select>
        </Row>
        <button className="btn block" onClick={track} disabled={!follower}>Track and attach</button>
      </Section>}
      {isVideo && <Section title="Stabilization" open={false}>
        <Num label="Smoothing" min={0} max={1} scale={100} value={stab} onChange={setStab} />
        <button className="btn block" onClick={steady}>Stabilize clip</button>
      </Section>}
      {clip.type !== 'audio' && <Section title="Colour match" open={false}>
        <Row label="Match to">
          <select aria-label="Reference clip" value={reference} onChange={(e) => setReference(e.target.value)}>
            <option value="">Choose a clip</option>
            {references.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
        </Row>
        <button className="btn block" onClick={match} disabled={!reference}>Match colour</button>
      </Section>}
      {isVideo && <Section title="Freeze frame" open={false}>
        <button className="btn block" onClick={() => { transport.time < clip.start ? toast('Move the playhead over this clip') : freezeFrame(); }}>Hold frame for 3 seconds</button>
      </Section>}
    </>
  );
}

/** Free typing, applied on Enter or leaving the box, so "1920" can be typed digit by digit. */
function SizeField({ label, value, max, onCommit }: { label: string; value: number; max: number; onCommit: (v: number) => void }) {
  const [draft, setDraft] = useState(String(value));
  useEffect(() => setDraft(String(value)), [value]);
  const commit = () => {
    const v = Math.round(Number(draft) / 2) * 2;
    if (Number.isFinite(v) && v >= 64 && v <= max) { if (v !== value) onCommit(v); }
    else { setDraft(String(value)); toast(`${label} must be between 64 and ${max}`); }
  };
  return <input type="number" aria-label={label} value={draft} onChange={(e) => setDraft(e.target.value)} onBlur={commit} onKeyDown={(e) => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur(); }} />;
}

function ProjectPanel() {
  const p = useStore((s) => s.project);
  const sel = useStore((s) => s.selection);
  const set = (fn: (x: typeof p) => void) => update(fn);
  return (
    <div className="panel-body" style={{ paddingTop: 10 }}>
      {sel.length > 1 && (
        <Section title={`Batch actions (${sel.length} clips)`}>
          <div className="row wrap">
            <button className="chip" onClick={() => pasteAttributes({ color: true, effects: true, transform: true, audio: true })}>Paste all attributes</button>
            <button className="chip" onClick={() => pasteAttributes({ color: true })}>Paste colour grade</button>
            <button className="chip" onClick={() => pasteAttributes({ effects: true })}>Paste effects</button>
            <button className="chip" onClick={() => update((pr) => {
              for (const id of sel) {
                const c = pr.clips.find((x) => x.id === id);
                if (c) { c.x = 0; c.y = 0; c.scale = 1; c.rotation = 0; }
              }
            })}>Center & reset transform</button>
            <button className="chip" onClick={() => update((pr) => {
              for (const id of sel) {
                const c = pr.clips.find((x) => x.id === id);
                if (c) { c.color = defaultColor(); c.wheels = defaultWheels(); c.hsl = defaultHsl(); c.curves = defaultCurves(); c.filterId = ''; }
              }
            })}>Reset colour</button>
            <button className="chip" onClick={() => update((pr) => {
              for (const id of sel) {
                const c = pr.clips.find((x) => x.id === id);
                if (c) c.audio.volume = c.audio.volume > 0 ? 0 : 1;
              }
            })}>Mute / unmute</button>
            <button className="chip" onClick={duplicateSelected}>Duplicate all</button>
            <button className="chip" onClick={() => deleteSelected(true)}>Ripple delete</button>
          </div>
        </Section>
      )}
      <Section title="Canvas">
        <div className="row wrap">{RATIOS.map((r) => <button key={r.label} className={`chip${p.width === r.w && p.height === r.h ? ' on' : ''}`} aria-pressed={p.width === r.w && p.height === r.h} onClick={() => set((x) => { x.width = r.w; x.height = r.h; })}>{r.label}</button>)}</div>
        <div style={{ marginTop: 8 }}>
          <Row label="Size">
            <SizeField label="Width" value={p.width} max={7680} onCommit={(v) => set((x) => { x.width = v; })} />×
            <SizeField label="Height" value={p.height} max={4320} onCommit={(v) => set((x) => { x.height = v; })} />
          </Row>
          <Row label="Frame rate">
            <select aria-label="Frame rate" value={p.fps} onChange={(e) => set((x) => { x.fps = Number(e.target.value); })}>{[24, 25, 30, 50, 60].map((f) => <option key={f} value={f}>{f} fps</option>)}</select>
          </Row>
        </div>
      </Section>
      <Section title="Background">
        <Seg value={p.background.type} onChange={(v) => set((x) => { x.background.type = v; })} options={[{ v: 'color', label: 'Colour' }, { v: 'blur', label: 'Blur' }]} />
        <div style={{ marginTop: 8 }}>
          {p.background.type === 'color'
            ? <Row label="Colour"><input type="color" aria-label="Background colour" value={p.background.color} onChange={(e) => set((x) => { x.background.color = e.target.value; })} /></Row>
            : <Num label="Blur" min={0.05} max={1} scale={100} value={p.background.blur} onChange={(v) => set((x) => { x.background.blur = v; })} />}
        </div>
      </Section>
      <Section title="Shortcuts" open={false}>
        <div className="muted" style={{ fontSize: 12, lineHeight: 1.8 }}>
          Space play · S split · Del delete · Shift+Del ripple delete<br />
          Ctrl+Z undo · Ctrl+Y redo · Ctrl+C/V copy and paste<br />
          Ctrl+D duplicate · M marker · J/K/L shuttle<br />
          Arrows step a frame · Shift+Arrows step 10 · +/- zoom
        </div>
      </Section>
    </div>
  );
}

type Tab = 'motion' | 'video' | 'text' | 'color' | 'speed' | 'audio' | 'effects' | 'tools';
const TAB_NAMES: Record<Tab, string> = { motion: 'Motion', video: 'Video', text: 'Text', color: 'Colour', speed: 'Speed', audio: 'Audio', effects: 'Effects', tools: 'Tools' };

function tabsFor(c: Clip): Tab[] {
  switch (c.type) {
    case 'video': return ['video', 'color', 'speed', 'audio', 'effects', 'tools'];
    case 'image': return ['video', 'color', 'effects', 'tools'];
    case 'audio': return ['audio', 'speed', 'tools'];
    case 'text': return ['text', 'effects'];
    case 'sticker': return ['video', 'color', 'effects'];
    case 'effect': return ['effects'];
    case 'filter': return ['color'];
    case 'adjust': return ['color', 'effects'];
    case 'motion': return ['motion', 'video', 'color', 'effects'];
  }
}

export function Inspector() {
  const clip = useStore((s) => (s.selection.length === 1 ? s.project.clips.find((c) => c.id === s.selection[0]) : undefined));
  const count = useStore((s) => s.selection.length);
  const [tab, setTab] = useState<Tab>('video');
  const clipType = clip?.type;
  const clipId = clip?.id;
  // A motion clip opens on its own controls, which is what you came to change.
  useEffect(() => { if (clipType === 'motion') setTab('motion'); }, [clipId, clipType]);
  if (!clip) {
    return (
      <aside className="inspector" aria-label="Inspector">
        <div className="panel-head">{count > 1 ? `${count} clips selected` : 'Project settings'}</div>
        <ProjectPanel />
      </aside>
    );
  }
  const tabs = tabsFor(clip);
  const active = tabs.includes(tab) ? tab : tabs[0];
  return (
    <aside className="inspector" aria-label="Inspector">
      <div className="tabs" role="tablist">
        {tabs.map((t) => <button key={t} role="tab" aria-selected={active === t} className={active === t ? 'on' : ''} onClick={() => setTab(t)}>{TAB_NAMES[t]}</button>)}
      </div>
      <div className="panel-body" key={clip.id}>
        {active === 'motion' && <MotionPanel clip={clip} />}
        {active === 'video' && <VideoTab clip={clip} />}
        {active === 'text' && <TextTab clip={clip} />}
        {active === 'color' && <ColorTab clip={clip} />}
        {active === 'speed' && <SpeedTab clip={clip} />}
        {active === 'audio' && <AudioTab clip={clip} />}
        {active === 'effects' && <EffectsTab clip={clip} />}
        {active === 'tools' && <ToolsTab clip={clip} />}
      </div>
    </aside>
  );
}
