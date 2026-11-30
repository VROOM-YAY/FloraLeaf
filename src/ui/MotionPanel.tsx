import { useState, type ReactNode } from 'react';
import type { Clip, MotionBlend, MotionColorMode, MotionEase, MotionFocus, MotionLayer, MotionMove, MotionOrder, MotionPatternKind, MotionScene, MotionShape, MotionShapeKind, MotionTarget, MotionTextSplit, MotionWaveForm } from '../model/types';
import { makeLayer, motionId, MOVE_RECIPES, PALETTES, recipeMove } from '../model/motion';
import { Check, Group, IconBtn, Num, PropSlider, Row, Section, Seg, editClip, editClipLive } from './widgets';
import { FontPicker } from './Inspector';

// ---- Shapes and patterns, in the words the panel uses ---------------------------------------

const ICONS: Record<string, string> = {
  rect: 'M5 5h14v14H5z', pill: 'M8 8h8a4 4 0 0 1 0 8H8a4 4 0 0 1 0-8z', circle: 'M12 4a8 8 0 1 0 0 16 8 8 0 0 0 0-16z',
  tri: 'M12 4l9 16H3z', hex: 'M12 3l8 4.500v9L12 21l-8-4.500v-9z', star: 'M12 3l2.800 6 6.500.700-4.900 4.400 1.400 6.400L12 17.200 6.200 20.500l1.400-6.400L2.700 9.700l6.500-.700z',
  ring: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zm0 5a4 4 0 1 1 0 8 4 4 0 0 1 0-8z', arc: 'M4 15a8 8 0 0 1 16 0h-3a5 5 0 0 0-10 0z', line: 'M3 11h18v2H3z',
  heart: 'M12 21C5 15 2 11.500 2 8a5 5 0 0 1 10-1 5 5 0 0 1 10 1c0 3.500-3 7-10 13z', cross: 'M9 3h6v6h6v6h-6v6H9v-6H3V9h6z', arrow: 'M2 9.500h11V5l9 7-9 7v-4.500H2z',
  text: 'M4 4h16v4h-2V6h-5v12h2v2H9v-2h2V6H6v2H4z', number: 'M10 3L8.800 9H5v2h3.400l-.800 4H4v2h3.200L6 21h2l1.200-4h4L12 21h2l1.200-4H19v-2h-3.400l.800-4H20V9h-3.200L18 3h-2l-1.200 6h-4L12 3zm.800 8h4l-.800 4h-4z',
  bars: 'M4 20V11h4v9zM10 20V4h4v16zM16 20v-6h4v6z', pie: 'M11 3v10h10A10 10 0 1 1 11 3zM13 3a8 8 0 0 1 8 8h-8z', trend: 'M3 18l6-7 4 3 8-9 1.400 1.400L13.300 17l-4-3-4.800 5.600z',
  single: 'M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8z', stack: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zm0 2a7 7 0 1 1 0 14 7 7 0 0 1 0-14zm0 3a4 4 0 1 0 0 8 4 4 0 0 0 0-8z',
  pline: 'M4 10a2 2 0 1 1 0 4 2 2 0 0 1 0-4zM12 10a2 2 0 1 1 0 4 2 2 0 0 1 0-4zM20 10a2 2 0 1 1 0 4 2 2 0 0 1 0-4z',
  grid: 'M4 4h4v4H4zM10 4h4v4h-4zM16 4h4v4h-4zM4 10h4v4H4zM10 10h4v4h-4zM16 10h4v4h-4zM4 16h4v4H4zM10 16h4v4h-4zM16 16h4v4h-4z',
  honey: 'M7 3a2 2 0 1 1 0 4 2 2 0 0 1 0-4zM17 3a2 2 0 1 1 0 4 2 2 0 0 1 0-4zM2 10a2 2 0 1 1 0 4 2 2 0 0 1 0-4zM12 10a2 2 0 1 1 0 4 2 2 0 0 1 0-4zM22 10a2 2 0 1 1 0 4 2 2 0 0 1 0-4zM7 17a2 2 0 1 1 0 4 2 2 0 0 1 0-4zM17 17a2 2 0 1 1 0 4 2 2 0 0 1 0-4z',
  pcircle: 'M12 2a2 2 0 1 1 0 4 2 2 0 0 1 0-4zM12 18a2 2 0 1 1 0 4 2 2 0 0 1 0-4zM4 10a2 2 0 1 1 0 4 2 2 0 0 1 0-4zM20 10a2 2 0 1 1 0 4 2 2 0 0 1 0-4zM6.300 4.300a2 2 0 1 1 0 4 2 2 0 0 1 0-4zM17.700 4.300a2 2 0 1 1 0 4 2 2 0 0 1 0-4zM6.300 15.700a2 2 0 1 1 0 4 2 2 0 0 1 0-4zM17.700 15.700a2 2 0 1 1 0 4 2 2 0 0 1 0-4z',
  spiral: 'M12 11a1 1 0 1 1 0 2 1 1 0 0 1 0-2zM15 9a1.300 1.300 0 1 1 0 2.600A1.300 1.300 0 0 1 15 9zM9 14a1.500 1.500 0 1 1 0 3 1.500 1.500 0 0 1 0-3zM9 5a1.800 1.800 0 1 1 0 3.600A1.800 1.800 0 0 1 9 5zM18 15a2 2 0 1 1 0 4 2 2 0 0 1 0-4zM3 9a2 2 0 1 1 0 4 2 2 0 0 1 0-4zM18 3a2 2 0 1 1 0 4 2 2 0 0 1 0-4z',
  scatter: 'M5 3a2 2 0 1 1 0 4 2 2 0 0 1 0-4zM15 5a2 2 0 1 1 0 4 2 2 0 0 1 0-4zM9 11a2 2 0 1 1 0 4 2 2 0 0 1 0-4zM20 12a2 2 0 1 1 0 4 2 2 0 0 1 0-4zM4 17a2 2 0 1 1 0 4 2 2 0 0 1 0-4zM14 18a2 2 0 1 1 0 4 2 2 0 0 1 0-4z',
  flower: 'M12 2c3 3 3 6 0 9-3-3-3-6 0-9zM12 22c-3-3-3-6 0-9 3 3 3 6 0 9zM2 12c3-3 6-3 9 0-3 3-6 3-9 0zM22 12c-3 3-6 3-9 0 3-3 6-3 9 0z',
  pwave: 'M2 15a3 3 0 0 1 2-3c3-1 3-6 6-6s3 7 6 7 3-4 5-5v3c-1 1-3 5-5 5-4 0-4-7-6-7s-2 5-6 7c-1 .500-2 0-2-1z',
  pheart: 'M12 20.500a1.500 1.500 0 1 1 0-3 1.500 1.500 0 0 1 0 3zM7 16a1.500 1.500 0 1 1 0-3 1.500 1.500 0 0 1 0 3zM17 16a1.500 1.500 0 1 1 0-3 1.500 1.500 0 0 1 0 3zM3.500 11a1.500 1.500 0 1 1 0-3 1.500 1.500 0 0 1 0 3zM20.500 11a1.500 1.500 0 1 1 0-3 1.500 1.500 0 0 1 0 3zM7 6a1.500 1.500 0 1 1 0-3 1.500 1.500 0 0 1 0 3zM17 6a1.500 1.500 0 1 1 0-3 1.500 1.500 0 0 1 0 3zM12 9a1.500 1.500 0 1 1 0-3 1.500 1.500 0 0 1 0 3z',
  infinity: 'M7 7a5 5 0 0 1 5 2.500A5 5 0 1 1 12 14.500 5 5 0 1 1 7 7zm0 2a3 3 0 1 0 2.500 4.700l.900-1.700-.900-1.700A3 3 0 0 0 7 9zm10 0a3 3 0 0 0-2.500 1.300l-.900 1.700.900 1.700A3 3 0 1 0 17 9z',
};

function Glyph({ name }: { name: string }) {
  return <svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d={ICONS[name] ?? ''} fillRule="evenodd" /></svg>;
}

function Cell({ icon, label, on, onClick }: { icon: string; label: string; on: boolean; onClick: () => void }) {
  return <button className={`motion-cell${on ? ' on' : ''}`} aria-pressed={on} title={label} onClick={onClick}><Glyph name={icon} /><span>{label}</span></button>;
}

const SHAPES: { id: string; label: string; icon: string; apply: Partial<MotionShape> & { kind: MotionShapeKind } }[] = [
  { id: 'rect', label: 'Square', icon: 'rect', apply: { kind: 'rect', stretch: 1, round: 0 } },
  { id: 'pill', label: 'Pill', icon: 'pill', apply: { kind: 'rect', stretch: 2.6, round: 1 } },
  { id: 'circle', label: 'Circle', icon: 'circle', apply: { kind: 'circle', stretch: 1 } },
  { id: 'tri', label: 'Triangle', icon: 'tri', apply: { kind: 'polygon', sides: 3, stretch: 1 } },
  { id: 'poly', label: 'Polygon', icon: 'hex', apply: { kind: 'polygon', sides: 6, stretch: 1 } },
  { id: 'star', label: 'Star', icon: 'star', apply: { kind: 'star', sides: 5, inner: 0.45, stretch: 1 } },
  { id: 'ring', label: 'Ring', icon: 'ring', apply: { kind: 'ring', inner: 0.6, stretch: 1 } },
  { id: 'arc', label: 'Arc', icon: 'arc', apply: { kind: 'arc', inner: 0.5, stretch: 1 } },
  { id: 'line', label: 'Line', icon: 'line', apply: { kind: 'line', stretch: 1 } },
  { id: 'heart', label: 'Heart', icon: 'heart', apply: { kind: 'heart', stretch: 1 } },
  { id: 'cross', label: 'Plus', icon: 'cross', apply: { kind: 'cross', inner: 0.34, stretch: 1 } },
  { id: 'arrow', label: 'Arrow', icon: 'arrow', apply: { kind: 'arrow', inner: 0.36, stretch: 1.3 } },
  { id: 'text', label: 'Words', icon: 'text', apply: { kind: 'text' } },
  { id: 'number', label: 'Number', icon: 'number', apply: { kind: 'number' } },
  { id: 'bars', label: 'Bars', icon: 'bars', apply: { kind: 'bars', stretch: 1.8, size: 500, round: 0.3 } },
  { id: 'pie', label: 'Pie', icon: 'pie', apply: { kind: 'pie', size: 560, inner: 0.5 } },
  { id: 'trend', label: 'Trend', icon: 'trend', apply: { kind: 'trend', size: 420, stretch: 2.4 } },
];

function activeShape(s: MotionShape) {
  if (s.kind === 'rect') return s.round > 0.98 && s.stretch > 1 ? 'pill' : 'rect';
  if (s.kind === 'polygon') return s.sides === 3 ? 'tri' : 'poly';
  return s.kind;
}

const PATTERNS: { id: MotionPatternKind; label: string; icon: string }[] = [
  { id: 'single', label: 'One', icon: 'single' }, { id: 'line', label: 'Row', icon: 'pline' }, { id: 'grid', label: 'Grid', icon: 'grid' },
  { id: 'hex', label: 'Honeycomb', icon: 'honey' }, { id: 'circle', label: 'Circle', icon: 'pcircle' }, { id: 'spiral', label: 'Spiral', icon: 'spiral' },
  { id: 'scatter', label: 'Scatter', icon: 'scatter' }, { id: 'rose', label: 'Flower', icon: 'flower' }, { id: 'wave', label: 'Wave', icon: 'pwave' },
  { id: 'heart', label: 'Heart', icon: 'pheart' }, { id: 'infinity', label: 'Infinity', icon: 'infinity' }, { id: 'stack', label: 'Stacked', icon: 'stack' },
];

const TARGETS: { v: MotionTarget; label: string }[] = [
  { v: 'size', label: 'Size' }, { v: 'width', label: 'Width' }, { v: 'height', label: 'Height' }, { v: 'moveX', label: 'Left and right' }, { v: 'moveY', label: 'Up and down' },
  { v: 'outward', label: 'Away from middle' }, { v: 'rotate', label: 'Rotation' }, { v: 'opacity', label: 'Opacity' }, { v: 'hue', label: 'Colour' }, { v: 'draw', label: 'Draw' }, { v: 'morph', label: 'Morph' },
];
const ORDERS: { v: MotionOrder; label: string }[] = [
  { v: 'first', label: 'First to last' }, { v: 'last', label: 'Last to first' }, { v: 'middle', label: 'Middle outward' }, { v: 'edges', label: 'Ends inward' }, { v: 'random', label: 'Random' },
  { v: 'left', label: 'Left to right' }, { v: 'right', label: 'Right to left' }, { v: 'top', label: 'Top to bottom' }, { v: 'bottom', label: 'Bottom to top' }, { v: 'centre', label: 'From the centre' },
];
const EASES: { v: MotionEase; label: string }[] = [
  { v: 'snappy', label: 'Snappy' }, { v: 'smooth', label: 'Smooth' }, { v: 'overshoot', label: 'Overshoot' }, { v: 'bounce', label: 'Bounce' }, { v: 'elastic', label: 'Springy' }, { v: 'linear', label: 'Even' },
];
const FORMS: { v: MotionWaveForm; label: string }[] = [
  { v: 'sine', label: 'Smooth' }, { v: 'zigzag', label: 'Zigzag' }, { v: 'pulse', label: 'Pulse' }, { v: 'rise', label: 'Build up' }, { v: 'fall', label: 'Die away' },
];
const FOCUSES: { v: MotionFocus; label: string }[] = [
  { v: 'orbit', label: 'Circle around' }, { v: 'sweepX', label: 'Sweep across' }, { v: 'sweepY', label: 'Sweep down' }, { v: 'breathe', label: 'Grow and shrink' }, { v: 'still', label: 'Stay in the middle' },
];

function Choice<T extends string>({ label, value, options, onChange }: { label: string; value: T; options: { v: T; label: string }[]; onChange: (v: T) => void }) {
  return <Row label={label}><select aria-label={label} value={value} onChange={(e) => onChange(e.target.value as T)}>{options.map((o) => <option key={o.v} value={o.v}>{o.label}</option>)}</select></Row>;
}

// ---- One move -------------------------------------------------------------------------------

function MoveCard({ clip, layer, move }: { clip: Clip; layer: MotionLayer; move: MotionMove }) {
  const base = `motion.layers.${layer.id}.moves.${move.id}`;
  const set = (fn: (m: MotionMove) => void) => editClip(clip.id, (c) => { const m = c.motion?.layers.find((l) => l.id === layer.id)?.moves.find((x) => x.id === move.id); if (m) fn(m); });
  const remove = () => editClip(clip.id, (c) => {
    const l = c.motion?.layers.find((x) => x.id === layer.id);
    if (l) l.moves = l.moves.filter((m) => m.id !== move.id);
    for (const k of Object.keys(c.keyframes)) if (k.includes(`.${move.id}.`)) delete c.keyframes[k];
  });
  const slider = (field: keyof MotionMove, label: string, min: number, max: number, step = 0.01, scale = 1) => <PropSlider clip={clip} prop={`${base}.${String(field)}`} label={label} min={min} max={max} step={step} scale={scale} />;
  const oneShot = move.kind === 'reveal' || move.kind === 'exit';
  const repeating = move.kind === 'wave' || move.kind === 'wiggle' || move.kind === 'spotlight';
  const usesTarget = oneShot || repeating || move.kind === 'vary';
  return (
    <div className={`move-card${move.on ? '' : ' off'}`}>
      <div className="row">
        <input type="checkbox" aria-label={`Turn ${move.label} on or off`} checked={move.on} onChange={(e) => set((m) => { m.on = e.target.checked; })} />
        <b>{move.label}</b>
        <span className="spacer" />
        <IconBtn name="trash" size={13} title={`Remove ${move.label}`} onClick={remove} />
      </div>
      {move.on && <>
        {usesTarget && slider('amount', 'Amount', -2, 2, 0.01, 100)}
        {oneShot && slider('time', 'Length', 0.02, 4)}
        {oneShot && slider('delay', 'Wait', 0, 8)}
        {oneShot && slider('stagger', 'One by one', 0, 5)}
        {(repeating || move.kind === 'spin' || move.kind === 'orbit') && slider('speed', 'Speed', move.kind === 'spin' || move.kind === 'orbit' ? -3 : 0, move.kind === 'spin' || move.kind === 'orbit' ? 3 : 8)}
        {(move.kind === 'wave' || move.kind === 'wiggle' || move.kind === 'spin' || move.kind === 'orbit') && slider('stagger', 'Ripple', 0, 8)}
        {move.kind === 'drift' && slider('speed', 'Speed', 0, 8)}
        {move.kind === 'drift' && slider('angle', 'Direction', 0, 360, 1)}
        {move.kind === 'drift' && slider('stagger', 'Mixed speeds', 0, 1, 0.01, 100)}
        {move.kind === 'spotlight' && slider('radius', 'Reach', 40, 1400, 1)}
        <details className="move-more">
          <summary>More options</summary>
          {usesTarget && <Choice label="Changes" value={move.target} options={TARGETS} onChange={(v) => set((m) => { m.target = v; })} />}
          <Choice label="Order" value={move.order} options={ORDERS} onChange={(v) => set((m) => { m.order = v; })} />
          {oneShot && <Choice label="Feel" value={move.ease} options={EASES} onChange={(v) => set((m) => { m.ease = v; })} />}
          {move.kind === 'wave' && <Choice label="Rhythm" value={move.form} options={FORMS} onChange={(v) => set((m) => { m.form = v; })} />}
          {move.kind === 'spotlight' && <Choice label="Path" value={move.focus} options={FOCUSES} onChange={(v) => set((m) => { m.focus = v; })} />}
        </details>
      </>}
    </div>
  );
}

function MoveGallery({ onPick }: { onPick: (id: string) => void }) {
  const groups = [...new Set(MOVE_RECIPES.map((r) => r.group))];
  return (
    <div className="move-gallery">
      {groups.map((g) => (
        <div key={g}>
          <div className="cat">{g}</div>
          <div className="row wrap">{MOVE_RECIPES.filter((r) => r.group === g).map((r) => <button key={r.id} className="chip" onClick={() => onPick(r.id)}>{r.label}</button>)}</div>
        </div>
      ))}
    </div>
  );
}

// ---- One layer ------------------------------------------------------------------------------

function LayerEditor({ clip, layer }: { clip: Clip; layer: MotionLayer }) {
  const [adding, setAdding] = useState(false);
  const base = `motion.layers.${layer.id}`;
  const s = layer.shape, p = layer.pattern, st = layer.style;
  const change = (fn: (l: MotionLayer) => void) => editClip(clip.id, (c) => { const l = c.motion?.layers.find((x) => x.id === layer.id); if (l) fn(l); });
  const live = (fn: (l: MotionLayer) => void) => editClipLive(clip.id, (c) => { const l = c.motion?.layers.find((x) => x.id === layer.id); if (l) fn(l); });
  const slider = (path: string, label: string, min: number, max: number, step = 1, scale = 1) => <PropSlider clip={clip} prop={`${base}.${path}`} label={label} min={min} max={max} step={step} scale={scale} />;

  const textual = s.kind === 'text' || s.kind === 'number';
  const chart = s.kind === 'bars' || s.kind === 'pie' || s.kind === 'trend';
  const copies = !textual && !chart;
  const insideLabel: Partial<Record<MotionShapeKind, string>> = { star: 'Inner size', ring: 'Hole', arc: 'Sweep', cross: 'Thickness', arrow: 'Thickness', pie: 'Hole' };
  const inner = insideLabel[s.kind];
  const stretchable = s.kind === 'rect' || s.kind === 'circle' || s.kind === 'line' || s.kind === 'arrow' || s.kind === 'polygon';
  const numberField = (label: string, value: number, set: (l: MotionLayer, v: number) => void) => <Row label={label}><input type="number" aria-label={label} value={value} onChange={(e) => { const v = Number(e.target.value); if (!Number.isNaN(v)) live((l) => set(l, v)); }} /></Row>;

  const needsMany = p.kind !== 'single' && p.kind !== 'grid' && p.kind !== 'hex';
  const usesRadius = ['circle', 'spiral', 'rose', 'wave', 'heart', 'infinity'].includes(p.kind);
  const canFollow = ['circle', 'spiral', 'rose', 'wave'].includes(p.kind);

  return (
    <>
      <Section title="1. Shape">
        <div className="motion-cells">{SHAPES.map((o) => <Cell key={o.id} icon={o.icon} label={o.label} on={activeShape(s) === o.id} onClick={() => change((l) => {
          // Charts are drawn much larger than a single shape, so their size does not carry over.
          const fromChart = ['bars', 'pie', 'trend'].includes(l.shape.kind) && !['bars', 'pie', 'trend'].includes(o.apply.kind);
          Object.assign(l.shape, o.apply);
          if (fromChart) l.shape.size = 120;
        })} />)}</div>
        {s.kind === 'text' && <Group title="Words">
          <textarea aria-label="Words" rows={2} value={s.text} style={{ width: '100%' }} onChange={(e) => live((l) => { l.shape.text = e.target.value; })} />
          <Row label="Move each">
            <Seg<MotionTextSplit> value={s.split} onChange={(v) => change((l) => { l.shape.split = v; })} options={[{ v: 'letters', label: 'Letter' }, { v: 'words', label: 'Word' }, { v: 'lines', label: 'Line' }, { v: 'whole', label: 'All' }]} />
          </Row>
        </Group>}
        {textual && <Group title="Font">
          <FontPicker value={s.font} onChange={(f) => change((l) => { l.shape.font = f; })} />
          <Choice label="Weight" value={String(s.weight)} options={[300, 400, 500, 600, 700, 800, 900].map((w) => ({ v: String(w), label: String(w) }))} onChange={(v) => change((l) => { l.shape.weight = Number(v); })} />
          {s.kind === 'text' && slider('shape.tracking', 'Spacing', -20, 120)}
        </Group>}
        {s.kind === 'number' && <Group title="Counting">
          {numberField('From', s.from, (l, v) => { l.shape.from = v; })}
          {numberField('To', s.to, (l, v) => { l.shape.to = v; })}
          {slider('shape.countTime', 'Count for', 0.1, 20, 0.05)}
          {slider('shape.decimals', 'Decimals', 0, 4)}
          <Row label="Before"><input type="text" aria-label="Text before the number" value={s.prefix} onChange={(e) => live((l) => { l.shape.prefix = e.target.value; })} /></Row>
          <Row label="After"><input type="text" aria-label="Text after the number" value={s.suffix} onChange={(e) => live((l) => { l.shape.suffix = e.target.value; })} /></Row>
        </Group>}
        {chart && <Group title="Data">
          <Row label="Values"><input type="text" aria-label="Chart values, separated by commas" value={s.values} onChange={(e) => live((l) => { l.shape.values = e.target.value; })} /></Row>
          <Check label="Show the numbers" checked={s.labels} onChange={(v) => change((l) => { l.shape.labels = v; })} />
          {s.kind === 'bars' && slider('shape.gap', 'Gap', 0, 0.9, 0.01, 100)}
        </Group>}
        <Group title="Size and form">
        {slider('shape.size', 'Size', 4, Math.max(1500, s.size))}
        {(stretchable || s.kind === 'bars' || s.kind === 'trend') && slider('shape.stretch', s.kind === 'line' ? 'Length' : 'Width', 0.02, 12, 0.01)}
        {(s.kind === 'rect' || s.kind === 'bars') && slider('shape.round', 'Round corners', 0, 1, 0.01, 100)}
        {(s.kind === 'polygon' || s.kind === 'star') && slider('shape.sides', s.kind === 'star' ? 'Points' : 'Sides', 3, 16)}
        {inner && slider('shape.inner', inner, 0.02, 1, 0.01, 100)}
        {copies && <Row label="Morph to">
          <select aria-label="Morph to" value={s.morphTo} onChange={(e) => change((l) => {
            l.shape.morphTo = e.target.value as MotionShapeKind | 'none';
            // Choosing a shape to morph into is only useful with a move that drives it.
            if (l.shape.morphTo !== 'none' && !l.moves.some((m) => m.target === 'morph')) l.moves.push(recipeMove({ id: 'morph', label: 'Morph', group: '', make: () => ({ kind: 'wave', target: 'morph', amount: 1, speed: 0.5 }) }));
          })}>
            <option value="none">Nothing</option><option value="rect">Square</option><option value="circle">Circle</option><option value="polygon">Polygon</option>
            <option value="star">Star</option><option value="heart">Heart</option><option value="cross">Plus</option><option value="arrow">Arrow</option>
          </select>
        </Row>}
        </Group>
      </Section>

      {copies && <Section title="2. Copies">
        <div className="motion-cells">{PATTERNS.map((o) => <Cell key={o.id} icon={o.icon} label={o.label} on={p.kind === o.id} onClick={() => change((l) => { l.pattern.kind = o.id; if (o.id !== 'single' && l.pattern.count < 2) l.pattern.count = 12; })} />)}</div>
        {needsMany && slider('pattern.count', 'How many', 1, 1000)}
        {(p.kind === 'grid' || p.kind === 'hex' || p.kind === 'scatter') && <Check label="Fill the whole frame" checked={p.fill} onChange={(v) => change((l) => { l.pattern.fill = v; })} />}
        {(p.kind === 'grid' || p.kind === 'hex') && !p.fill && <>{slider('pattern.cols', 'Across', 1, 60)}{slider('pattern.rows', 'Down', 1, 60)}</>}
        {(p.kind === 'grid' || p.kind === 'hex') && slider('pattern.gap', 'Spacing', 8, 500)}
        {(p.kind === 'line' || p.kind === 'wave') && slider('pattern.spread', 'Length', 20, 4000)}
        {p.kind === 'scatter' && !p.fill && <>{slider('pattern.spread', 'Area width', 20, 4000)}{slider('pattern.spreadY', 'Area height', 20, 4000)}</>}
        {usesRadius && slider('pattern.radius', p.kind === 'wave' ? 'Height' : 'Radius', 10, 1400)}
        {p.kind === 'circle' && slider('pattern.sweep', 'How far round', 10, 360)}
        {p.kind === 'rose' && slider('pattern.petals', 'Petals', 1, 16)}
        {p.kind === 'wave' && slider('pattern.petals', 'Waves', 1, 16, 0.5)}
        {p.kind !== 'single' && p.kind !== 'stack' && slider('pattern.angle', 'Turn all', -180, 180)}
        {canFollow && <Check label="Each copy follows the curve" checked={p.follow} onChange={(v) => change((l) => { l.pattern.follow = v; })} />}
      </Section>}

      <Section title={copies ? '3. Movement' : '2. Movement'}>
        {layer.moves.length === 0 && <div className="muted" style={{ fontSize: 12 }}>Nothing moves yet. Add a move to bring this layer to life.</div>}
        {layer.moves.map((m) => <MoveCard key={m.id} clip={clip} layer={layer} move={m} />)}
        <button className="btn block" style={{ marginTop: 6 }} aria-expanded={adding} onClick={() => setAdding(!adding)}>{adding ? 'Close' : '+ Add a move'}</button>
        {adding && <MoveGallery onPick={(id) => { const r = MOVE_RECIPES.find((x) => x.id === id)!; change((l) => { l.moves.push(recipeMove(r)); }); setAdding(false); }} />}
      </Section>

      <Section title="Colour and look">
        <Group title="Colours">
        <div className="palette-row">
          {PALETTES.map((pal) => <button key={pal.name} className="palette" title={pal.name} aria-label={`Use the ${pal.name} colours`} style={{ background: `linear-gradient(90deg, ${pal.colors.join(', ')})` }} onClick={() => change((l) => { l.style.colors = [...pal.colors]; if (l.style.mode === 'solid') l.style.mode = 'blend'; })} />)}
        </div>
        <div className="row wrap">
          {st.colors.map((col, i) => (
            <input key={i} type="color" aria-label={`Colour ${i + 1}`} value={col} onChange={(e) => live((l) => { l.style.colors[i] = e.target.value; })} />
          ))}
          {st.colors.length < 8 && <button className="chip" title="Add a colour" onClick={() => change((l) => { l.style.colors.push(l.style.colors[l.style.colors.length - 1] ?? '#ffffff'); })}>+</button>}
          {st.colors.length > 1 && <button className="chip" title="Remove the last colour" onClick={() => change((l) => { l.style.colors.pop(); })}>−</button>}
        </div>
        <Row label="Across copies">
          <Seg<MotionColorMode> value={st.mode} onChange={(v) => change((l) => { l.style.mode = v; })} options={[{ v: 'solid', label: 'One' }, { v: 'cycle', label: 'Repeat' }, { v: 'blend', label: 'Blend' }, { v: 'random', label: 'Mixed' }]} />
        </Row>
        </Group>
        <Group title="Appearance">
        {s.kind !== 'line' && s.kind !== 'arc' && s.kind !== 'trend' && <Check label="Filled" checked={st.fill} onChange={(v) => change((l) => { l.style.fill = v; })} />}
        {slider('style.outline', 'Outline', 0, 80, 0.5)}
        {slider('style.opacity', 'Opacity', 0, 1, 0.01, 100)}
        {slider('style.glow', 'Glow', 0, 1, 0.01, 100)}
        <Choice<MotionBlend> label="Blend" value={st.blend} onChange={(v) => change((l) => { l.style.blend = v; })} options={[{ v: 'normal', label: 'Normal' }, { v: 'add', label: 'Light (add)' }, { v: 'screen', label: 'Screen' }, { v: 'multiply', label: 'Multiply' }, { v: 'overlay', label: 'Overlay' }]} />
        </Group>
        <Group title="Trails">
        {slider('style.trails', 'Trails', 0, 16)}
        {st.trails > 0 && slider('style.trailGap', 'Trail spacing', 0.005, 0.4, 0.005)}
        </Group>
      </Section>

      <Section title="Position" open={false}>
        {slider('x', 'Across', -2000, 2000)}
        {slider('y', 'Down', -2000, 2000)}
      </Section>
    </>
  );
}

// ---- The whole panel ------------------------------------------------------------------------

function LayerRow({ layer, active, first, last, onSelect, onToggle, onUp, onDown, onCopy, onDelete, children }: { layer: MotionLayer; active: boolean; first: boolean; last: boolean; onSelect: () => void; onToggle: () => void; onUp: () => void; onDown: () => void; onCopy: () => void; onDelete: () => void; children?: ReactNode }) {
  return (
    <div className={`motion-layer${active ? ' on' : ''}${layer.on ? '' : ' hidden'}`}>
      <button className="name" aria-pressed={active} onClick={onSelect} title={layer.name}>{layer.name}</button>
      {children}
      <IconBtn name={layer.on ? 'eye' : 'eyeoff'} size={14} title={layer.on ? 'Hide layer' : 'Show layer'} onClick={onToggle} />
      <button className="icon-btn" title="Move up" aria-label={`Move ${layer.name} up`} disabled={first} onClick={onUp}>↑</button>
      <button className="icon-btn" title="Move down" aria-label={`Move ${layer.name} down`} disabled={last} onClick={onDown}>↓</button>
      <IconBtn name="copy" size={14} title="Duplicate layer" onClick={onCopy} />
      <IconBtn name="trash" size={14} title="Delete layer" onClick={onDelete} />
    </div>
  );
}

function freshCopy(layer: MotionLayer): MotionLayer {
  const copy = structuredClone(layer);
  copy.id = motionId('l');
  copy.name = `${layer.name} copy`;
  copy.moves = copy.moves.map((m) => ({ ...m, id: motionId('v') }));
  return copy;
}

const pop = () => recipeMove(MOVE_RECIPES.find((r) => r.id === 'pop')!);

export function MotionPanel({ clip }: { clip: Clip }) {
  const scene = clip.motion as MotionScene;
  const [activeId, setActiveId] = useState(scene.layers[0]?.id ?? '');
  const layer = scene.layers.find((l) => l.id === activeId) ?? scene.layers[0];
  const edit = (fn: (s: MotionScene) => void) => editClip(clip.id, (c) => { if (c.motion) fn(c.motion); });

  const addLayer = (l: MotionLayer) => { edit((s) => { s.layers.unshift(l); }); setActiveId(l.id); };
  const move = (i: number, dir: -1 | 1) => edit((s) => { const [l] = s.layers.splice(i, 1); s.layers.splice(i + dir, 0, l); });
  const remove = (id: string) => editClip(clip.id, (c) => {
    if (!c.motion) return;
    c.motion.layers = c.motion.layers.filter((l) => l.id !== id);
    for (const k of Object.keys(c.keyframes)) if (k.includes(`.${id}.`)) delete c.keyframes[k];
  });

  return (
    <>
      <Section title="Layers">
        {scene.layers.map((l, i) => (
          <LayerRow key={l.id} layer={l} active={l.id === layer?.id} first={i === 0} last={i === scene.layers.length - 1}
            onSelect={() => setActiveId(l.id)}
            onToggle={() => edit((s) => { const x = s.layers.find((y) => y.id === l.id); if (x) x.on = !x.on; })}
            onUp={() => move(i, -1)} onDown={() => move(i, 1)}
            onCopy={() => { const c = freshCopy(l); edit((s) => { s.layers.splice(i, 0, c); }); setActiveId(c.id); }}
            onDelete={() => remove(l.id)} />
        ))}
        {scene.layers.length === 0 && <div className="muted" style={{ fontSize: 12 }}>This clip is empty. Add a layer to start.</div>}
        <Group title="Add a layer">
        <div className="add-grid">
          <button className="chip" onClick={() => addLayer(makeLayer({ name: 'Shape', shape: { kind: 'circle', size: 240 }, moves: [pop()] }))}>+ Shape</button>
          <button className="chip" onClick={() => addLayer(makeLayer({ name: 'Words', shape: { kind: 'text', size: 120 }, style: { colors: ['#ffffff'] }, moves: [pop()] }))}>+ Words</button>
          <button className="chip" onClick={() => addLayer(makeLayer({ name: 'Number', shape: { kind: 'number', size: 180, weight: 800 }, style: { colors: ['#ffffff'] }, moves: [pop()] }))}>+ Number</button>
          <button className="chip" onClick={() => addLayer(makeLayer({ name: 'Chart', shape: { kind: 'bars', size: 500, stretch: 1.8, round: 0.3 }, style: { mode: 'blend' }, moves: [recipeMove({ id: 'grow', label: 'Grow up', group: '', make: () => ({ kind: 'reveal', target: 'height', amount: 1, ease: 'overshoot', time: 0.8, stagger: 0.7 }) })] }))}>+ Chart</button>
        </div>
        </Group>
        {layer && <Group title="Selected layer"><Row label="Name"><input type="text" aria-label="Layer name" value={layer.name} onChange={(e) => editClipLive(clip.id, (c) => { const l = c.motion?.layers.find((x) => x.id === layer.id); if (l) l.name = e.target.value; })} /></Row></Group>}
      </Section>

      {layer && <LayerEditor key={layer.id} clip={clip} layer={layer} />}

      <Section title="Whole scene">
        <Check label="Background colour" checked={scene.bgOn} onChange={(v) => edit((s) => { s.bgOn = v; })} />
        {scene.bgOn && <Row label="Colour"><input type="color" aria-label="Background colour" value={scene.bg} onChange={(e) => editClipLive(clip.id, (c) => { if (c.motion) c.motion.bg = e.target.value; })} /></Row>}
        <Check label="Loop seamlessly" checked={scene.loop > 0} onChange={(v) => edit((s) => { s.loop = v ? Math.min(4, Math.max(0.5, clip.duration)) : 0; })} />
        {scene.loop > 0 && <Num label="Loop every" min={0.25} max={30} step={0.05} value={scene.loop} onChange={(v) => editClipLive(clip.id, (c) => { if (c.motion) c.motion.loop = v; })} />}
        <button className="btn block" style={{ marginTop: 6 }} title="Gives every random pattern and mixed setting a new arrangement" onClick={() => edit((s) => { s.seed = Math.floor(Math.random() * 9998) + 1; })}>Shuffle the randomness</button>
      </Section>
    </>
  );
}
