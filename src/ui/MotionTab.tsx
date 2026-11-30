import { useEffect, useMemo, useRef, useState } from 'react';
import type { MotionScene } from '../model/types';
import { toast } from '../model/store';
import { addClipOfType } from '../model/ops';
import { makeLayer, makeScene, recipeMove, MOVE_RECIPES } from '../model/motion';
import { renderMotion } from '../engine/motion';
import { MOTION_PRESETS, type MotionPreset } from '../engine/motionPresets';
import { Icon } from './widgets';

const THUMB_W = 320, THUMB_H = 200;

/** Shows a still of the preset and plays it while the pointer is over it. */
function PresetTile({ preset, onUse }: { preset: MotionPreset; onUse: () => void }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const raf = useRef(0);
  const scene = useMemo(() => preset.build(), [preset]);
  const span = scene.loop > 0 ? scene.loop : preset.duration;
  const still = useRef(() => {});
  still.current = () => { if (canvas.current) renderMotion(scene, span * 0.55, preset.duration, THUMB_W, THUMB_H, canvas.current); };

  useEffect(() => {
    still.current();
    const redraw = () => still.current();
    window.addEventListener('fl-fonts', redraw);
    return () => { window.removeEventListener('fl-fonts', redraw); cancelAnimationFrame(raf.current); };
  }, []);

  const play = () => {
    cancelAnimationFrame(raf.current);
    const began = performance.now();
    const tick = () => {
      if (!canvas.current) return;
      renderMotion(scene, ((performance.now() - began) / 1000) % span, preset.duration, THUMB_W, THUMB_H, canvas.current);
      raf.current = requestAnimationFrame(tick);
    };
    tick();
  };
  const stop = () => { cancelAnimationFrame(raf.current); still.current(); };

  return (
    <button className="tile motion-tile" aria-label={`Add ${preset.name}`} title={`Add ${preset.name}`} onClick={onUse} onPointerEnter={play} onPointerLeave={stop} onFocus={play} onBlur={stop}>
      <canvas ref={canvas} width={THUMB_W} height={THUMB_H} />
      <div className="cap">{preset.name}</div>
    </button>
  );
}

function addScene(name: string, motion: MotionScene, duration: number) {
  addClipOfType('motion', { name, motion }, duration);
  toast(`${name} added. Change it in the Motion panel on the right.`);
}

const pop = () => recipeMove(MOVE_RECIPES.find((r) => r.id === 'pop')!);

const STARTERS: { label: string; icon: string; build: () => MotionScene }[] = [
  { label: 'Shape', icon: 'star', build: () => makeScene([makeLayer({ name: 'Shape', shape: { kind: 'circle', size: 260 }, moves: [pop()] })]) },
  { label: 'Pattern', icon: 'layout', build: () => makeScene([makeLayer({ name: 'Pattern', shape: { kind: 'circle', size: 60 }, pattern: { kind: 'grid', cols: 8, rows: 5, gap: 110, count: 40 }, style: { mode: 'blend' }, moves: [pop()] })]) },
  { label: 'Words', icon: 'text', build: () => makeScene([makeLayer({ name: 'Words', shape: { kind: 'text', size: 130 }, style: { colors: ['#ffffff'] }, moves: [pop()] })]) },
  { label: 'Number', icon: 'chart', build: () => makeScene([makeLayer({ name: 'Number', shape: { kind: 'number', size: 180, weight: 800, to: 1000 }, style: { colors: ['#ffffff'] }, moves: [pop()] })]) },
];

export function MotionTab() {
  const [q, setQ] = useState('');
  const shown = MOTION_PRESETS.filter((p) => !q.trim() || `${p.name} ${p.category}`.toLowerCase().includes(q.trim().toLowerCase()));
  const groups = [...new Set(shown.map((p) => p.category))];
  return (
    <>
      <div className="muted" style={{ fontSize: 12, marginBottom: 6 }}>Click one to add it at the playhead, then change it on the right. Hover to preview.</div>
      <div className="cat">Start from</div>
      <div className="grid4">{STARTERS.map((s) => (
        <button key={s.label} className="tile motion-start" onClick={() => addScene(s.label, s.build(), 5)}><Icon name={s.icon} size={20} /><div className="cap">{s.label}</div></button>
      ))}</div>
      <div className="search block" style={{ marginTop: 10 }}><Icon name="search" size={14} /><input type="text" aria-label={`Search ${MOTION_PRESETS.length} motion graphics`} placeholder={`Search ${MOTION_PRESETS.length} motion graphics`} value={q} onChange={(e) => setQ(e.target.value)} /></div>
      {shown.length === 0 && <div className="muted" style={{ marginTop: 8 }}>Nothing matches "{q}".</div>}
      {groups.map((cat) => (
        <div key={cat}>
          <div className="cat">{cat}</div>
          <div className="grid2">{shown.filter((p) => p.category === cat).map((p) => <PresetTile key={p.id} preset={p} onUse={() => addScene(p.name, p.build(), p.duration)} />)}</div>
        </div>
      ))}
    </>
  );
}
