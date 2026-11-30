import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { Clip, Project } from '../model/types';
import { beginGesture, endGesture, getState, setState, toast, transport, update, updateLive, useStore } from '../model/store';
import { clipEnd, formatTime, projectDuration, setPath } from '../model/time';
import { setKeyframe } from '../model/ops';
import { engine } from '../engine/preview';
import { animatedTransform } from '../engine/compositor';
import { textBounds } from '../engine/text';
import { motionContentBox } from '../engine/motion';
import { downloadBytes, safeName } from '../analysis/media';
import { blurActive } from './Timeline';
import { IconBtn, useTransportTime } from './widgets';

function usePlaying() {
  const [p, set] = useState(transport.playing);
  useEffect(() => {
    const on = () => set(transport.playing);
    window.addEventListener('fl-transport', on);
    return () => window.removeEventListener('fl-transport', on);
  }, []);
  return p;
}

function Timecode() {
  const t = useTransportTime();
  const fps = useStore((s) => s.project.fps);
  const dur = useStore((s) => projectDuration(s.project));
  return <div className="tc" aria-label="Timecode"><b>{formatTime(t, fps)}</b> <span className="muted">/ {formatTime(dur, fps)}</span></div>;
}

function LevelMeter() {
  const bar = useRef<HTMLElement>(null);
  useEffect(() => {
    let raf = 0;
    const data = new Float32Array(1024);
    const tick = () => {
      raf = requestAnimationFrame(tick);
      const a = engine.meter;
      if (!a || !bar.current) return;
      a.getFloatTimeDomainData(data);
      let peak = 0;
      for (let i = 0; i < data.length; i++) peak = Math.max(peak, Math.abs(data[i]));
      const db = 20 * Math.log10(Math.max(peak, 1e-4));
      bar.current.style.height = `${Math.max(0, Math.min(100, ((db + 60) / 60) * 100))}%`;
    };
    tick();
    return () => cancelAnimationFrame(raf);
  }, []);
  return <div className="meter" title="Output level"><i ref={bar} style={{ height: 0 }} /></div>;
}

/** Live RGB histogram of the preview frame. */
function Scope() {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const small = document.createElement('canvas');
    small.width = 160; small.height = 90;
    const sg = small.getContext('2d', { willReadFrequently: true })!;
    engine.onFrame = () => {
      const c = ref.current, src = engine.canvas;
      if (!c || !src) return;
      sg.drawImage(src, 0, 0, 160, 90);
      const d = sg.getImageData(0, 0, 160, 90).data;
      const bins = [new Uint32Array(128), new Uint32Array(128), new Uint32Array(128)];
      for (let i = 0; i < d.length; i += 4) { bins[0][d[i] >> 1]++; bins[1][d[i + 1] >> 1]++; bins[2][d[i + 2] >> 1]++; }
      const g = c.getContext('2d')!;
      const W = c.width, H = c.height;
      g.clearRect(0, 0, W, H);
      g.globalCompositeOperation = 'lighter';
      const top = Math.max(1, ...bins.flatMap((b) => Array.from(b.subarray(2, 126))));
      ['#ff4d4d', '#4dff6a', '#4d7dff'].forEach((col, k) => {
        g.fillStyle = col; g.globalAlpha = 0.75;
        g.beginPath(); g.moveTo(0, H);
        for (let i = 0; i < 128; i++) g.lineTo((i / 127) * W, H - Math.min(1, bins[k][i] / top) * (H - 6));
        g.lineTo(W, H); g.fill();
      });
      g.globalCompositeOperation = 'source-over'; g.globalAlpha = 1;
    };
    return () => { engine.onFrame = null; };
  }, []);
  return <canvas ref={ref} className="scope" width={240} height={120} aria-label="RGB histogram" />;
}

const SELECTABLE = new Set(['video', 'image', 'text', 'sticker', 'motion']);

/** Where a clip sits on the canvas, in project pixels. Text and motion use their real content. */
function clipBox(clip: Clip, local: number, p: Project) {
  const a = animatedTransform(clip, local);
  if (clip.type === 'motion' && clip.motion) {
    const b = motionContentBox(clip.motion, p.width, p.height);
    const r = (a.rotation * Math.PI) / 180;
    const ox = b.cx * a.scale * a.sx, oy = b.cy * a.scale * a.sy;
    return { cx: p.width / 2 + a.x * p.width + ox * Math.cos(r) - oy * Math.sin(r), cy: p.height / 2 + a.y * p.height + ox * Math.sin(r) + oy * Math.cos(r), w: b.w * a.scale * a.sx, h: b.h * a.scale * a.sy, rot: a.rotation, a };
  }
  let w: number, h: number;
  if (clip.type === 'text' && clip.text) {
    const b = textBounds(clip.text, p.width);
    w = b.w * a.scale; h = b.h * a.scale;
  } else {
    const m = p.media.find((x) => x.id === clip.mediaId);
    const sw = clip.type === 'sticker' ? 512 : m?.width || p.width;
    const sh = clip.type === 'sticker' ? 512 : m?.height || p.height;
    const cw = sw * (1 - clip.crop.l - clip.crop.r), ch = sh * (1 - clip.crop.t - clip.crop.b);
    const fit = Math.min(p.width / cw, p.height / ch) * a.scale;
    w = cw * fit * a.sx; h = ch * fit * a.sy;
  }
  return { cx: p.width / 2 + a.x * p.width, cy: p.height / 2 + a.y * p.height, w, h, rot: a.rotation, a };
}

/** The topmost visible clip under a point given in project pixels. */
function clipAt(p: Project, t: number, px: number, py: number): Clip | undefined {
  for (const track of p.tracks) {
    if (track.kind === 'audio' || track.kind === 'fx' || track.hidden || track.locked) continue;
    const c = p.clips.find((x) => x.trackId === track.id && SELECTABLE.has(x.type) && t >= x.start && t < clipEnd(x));
    if (!c) continue;
    const b = clipBox(c, t - c.start, p);
    const r = (-b.rot * Math.PI) / 180;
    const dx = px - b.cx, dy = py - b.cy;
    const lx = dx * Math.cos(r) - dy * Math.sin(r), ly = dx * Math.sin(r) + dy * Math.cos(r);
    if (Math.abs(lx) <= b.w / 2 && Math.abs(ly) <= b.h / 2) return c;
  }
  return undefined;
}

/** Map a point given as a fraction of a clip's own frame to preview pixels. */
function framePoint(clip: Clip, local: number, p: Project, fx: number, fy: number, k: number) {
  const b = clipBox(clip, local, p);
  const r = (b.rot * Math.PI) / 180;
  const dx = (fx - 0.5) * b.w, dy = (fy - 0.5) * b.h;
  return { x: (b.cx + dx * Math.cos(r) - dy * Math.sin(r)) * k, y: (b.cy + dx * Math.sin(r) + dy * Math.cos(r)) * k, b };
}

/** Map a point in project pixels to a fraction of a clip's own frame, or null when it misses the clip. */
function framePos(clip: Clip, local: number, p: Project, px: number, py: number) {
  const b = clipBox(clip, local, p);
  const rot = (-b.rot * Math.PI) / 180;
  const dx = px - b.cx, dy = py - b.cy;
  const lx = dx * Math.cos(rot) - dy * Math.sin(rot), ly = dx * Math.sin(rot) + dy * Math.cos(rot);
  const fx = lx / b.w + 0.5, fy = ly / b.h + 0.5;
  return fx >= 0 && fx <= 1 && fy >= 0 && fy <= 1 ? { fx, fy } : null;
}

/** The colour picker's magnifier: follows the pointer and shows the colour under it. */
function Loupe({ at, width }: { at: { x: number; y: number; color: string | null }; width: number }) {
  return (
    <div className={`loupe${at.x > width - 150 ? ' left' : ''}`} style={{ left: at.x, top: at.y }} aria-hidden="true">
      <i style={{ background: at.color ?? 'transparent' }} />
      <span>{at.color ? at.color.toUpperCase() : 'Outside clip'}</span>
    </div>
  );
}

/** The motion-tracking patch, drawn where the tracker will look. */
function TrackBox({ size }: { size: { w: number; h: number } }) {
  const tb = useStore((s) => s.trackBox);
  const project = useStore((s) => s.project);
  const time = useTransportTime();
  const clip = project.clips.find((c) => c.id === tb?.clipId);
  if (!tb || !clip || time < clip.start || time >= clipEnd(clip)) return null;
  const k = size.w / project.width;
  const { x, y, b } = framePoint(clip, time - clip.start, project, tb.x, tb.y, k);
  const side = tb.w * b.w * k;
  return <div className="trackbox" style={{ left: x - side / 2, top: y - side / 2, width: side, height: side }} aria-hidden="true" />;
}

/** Move, scale and rotate the selected clip directly on the preview. */
function Gizmo({ clip, size }: { clip: Clip; size: { w: number; h: number } }) {
  const time = useTransportTime();
  const project = useStore((s) => s.project);
  const local = time - clip.start;
  if (local < 0 || time >= clipEnd(clip)) return null;
  const box = clipBox(clip, local, project);
  const a = box.a;
  const k = size.w / project.width;
  const w = box.w * k, h = box.h * k;
  const cx = box.cx * k, cy = box.cy * k;

  const writeProp = (key: string, v: number) => updateLive((p) => {
    const c = p.clips.find((x) => x.id === clip.id);
    if (!c) return;
    if (c.keyframes[key]?.length) setKeyframe(c, key, local, v);
    else setPath(c, key, v);
  });

  const start = (e: React.PointerEvent, mode: 'move' | 'scale' | 'rotate') => {
    e.stopPropagation();
    e.preventDefault();
    beginGesture();
    const box = (e.currentTarget.closest('.frame') as HTMLElement).getBoundingClientRect();
    const px = box.left + cx, py = box.top + cy;
    const x0 = e.clientX, y0 = e.clientY, ax = a.x, ay = a.y, as = a.scale, ar = a.rotation;
    const d0 = Math.hypot(x0 - px, y0 - py);
    const a0 = Math.atan2(y0 - py, x0 - px);
    const move = (ev: PointerEvent) => {
      if (mode === 'move') {
        let nx = ax + (ev.clientX - x0) / size.w, ny = ay + (ev.clientY - y0) / size.h;
        if (Math.abs(nx) < 0.012) nx = 0;
        if (Math.abs(ny) < 0.012) ny = 0;
        writeProp('x', nx); writeProp('y', ny);
      } else if (mode === 'scale') {
        writeProp('scale', Math.max(0.02, as * (Math.hypot(ev.clientX - px, ev.clientY - py) / Math.max(1, d0))));
      } else {
        let r = ar + ((Math.atan2(ev.clientY - py, ev.clientX - px) - a0) * 180) / Math.PI;
        if (ev.shiftKey) r = Math.round(r / 15) * 15;
        writeProp('rotation', r);
      }
    };
    const up = () => { window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); endGesture(); };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  };

  return (
    <div className="gizmo" style={{ left: cx - w / 2, top: cy - h / 2, width: w, height: h, transform: `rotate(${a.rotation}deg)` }} onPointerDown={(e) => start(e, 'move')}>
      {[[0, 0, 'nwse'], [100, 0, 'nesw'], [0, 100, 'nesw'], [100, 100, 'nwse']].map(([l, t, c]) => (
        <i key={`${l}${t}`} style={{ left: `${l}%`, top: `${t}%`, cursor: `${c}-resize` }} onPointerDown={(e) => start(e, 'scale')} />
      ))}
      <i className="rot" onPointerDown={(e) => start(e, 'rotate')} />
    </div>
  );
}

export function Stage() {
  const view = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const width = useStore((s) => s.project.width);
  const height = useStore((s) => s.project.height);
  const selected = useStore((s) => (s.selection.length === 1 ? s.project.clips.find((c) => c.id === s.selection[0]) : undefined));
  const safeZones = useStore((s) => s.safeZones);
  const scopes = useStore((s) => s.scopes);
  const quality = useStore((s) => s.quality);
  const fps = useStore((s) => s.project.fps);
  const playing = usePlaying();
  const trackBoxOn = useStore((s) => !!s.trackBox);
  const chromaPick = useStore((s) => s.chromaPick);
  const [loupe, setLoupe] = useState<{ x: number; y: number; color: string | null } | null>(null);
  const [size, setSize] = useState({ w: 640, h: 360 });
  const loop = useStore((s) => s.loop);
  const [grid, setGrid] = useState<'off' | 'thirds' | 'cross' | 'both'>('off');

  // Esc cancels the colour picker before any other shortcut sees the key.
  useEffect(() => {
    if (!chromaPick) { setLoupe(null); return; }
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      e.preventDefault(); e.stopImmediatePropagation();
      setState({ chromaPick: null });
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [chromaPick]);

  /**
   * The colour under a pointer event on the preview: prefers the clip's un-keyed source frame
   * when the playhead is over the clip and the pointer is inside it, and falls back to reading
   * the rendered preview canvas so picking always works regardless of playhead position.
   */
  const colourAt = (e: React.PointerEvent<HTMLElement>) => {
    const s = getState();
    const p = s.project;
    const r = e.currentTarget.getBoundingClientRect();
    const nx = (e.clientX - r.left) / Math.max(1, r.width);
    const ny = (e.clientY - r.top) / Math.max(1, r.height);
    const clip = p.clips.find((c) => c.id === s.chromaPick);
    const dur = projectDuration(p);
    const t = dur > 0 ? Math.min(transport.time, dur - 0.5 / p.fps) : transport.time;
    if (clip && t >= clip.start && t < clipEnd(clip)) {
      const at = framePos(clip, t - clip.start, p, nx * p.width, ny * p.height);
      const sampled = at ? engine.sampleClip(clip, at.fx, at.fy) : null;
      if (sampled) return sampled;
    }
    return engine.sampleCanvas(nx, ny);
  };

  useEffect(() => {
    engine.attach(canvas.current!);
    return () => engine.detach();
  }, []);

  useLayoutEffect(() => {
    const el = view.current!;
    const fit = () => {
      const r = el.getBoundingClientRect();
      const aw = r.width - 20, ah = r.height - 20;
      const s = Math.max(0.01, Math.min(aw / width, ah / height));
      setSize({ w: Math.floor(width * s), h: Math.floor(height * s) });
    };
    fit();
    const ro = new ResizeObserver(fit);
    ro.observe(el);
    return () => ro.disconnect();
  }, [width, height]);

  const snapshot = async () => {
    const b = await engine.snapshot();
    if (!b) return;
    const name = `${safeName(getState().project.name)} ${formatTime(transport.time, fps).replace(/:/g, '-')}.png`;
    const bytes = await b.arrayBuffer();
    const d = window.floraleaf;
    if (d) {
      const path = await d.saveDialog(name, 'png');
      if (path) { await d.writeFile(path, bytes); toast('Snapshot saved'); }
    } else downloadBytes(bytes, name, 'image/png');
  };

  const gizmoClip = selected && SELECTABLE.has(selected.type) ? selected : undefined;

  return (
    <section className="stage" aria-label="Preview">
      <div className="stage-view" ref={view}>
        <div className={`frame${chromaPick ? ' picking' : ''}`} style={{ width: size.w, height: size.h }}
          onPointerMove={(e) => {
            if (!getState().chromaPick) return;
            const r = e.currentTarget.getBoundingClientRect();
            setLoupe({ x: e.clientX - r.left, y: e.clientY - r.top, color: colourAt(e) });
          }}
          onPointerLeave={() => setLoupe(null)}
          onPointerDown={(e) => {
          blurActive();
          // While the chroma-key picker is on, a click takes the colour under the pointer.
          const pickId = getState().chromaPick;
          if (pickId) {
            e.preventDefault();
            const color = colourAt(e);
            if (!color) { toast('Click on the clip you are keying to pick its colour'); return; }
            update((p) => { const c = p.clips.find((x) => x.id === pickId); if (c) { c.chroma.color = color; c.chroma.enabled = true; } });
            setState({ chromaPick: null });
            return;
          }
          const r = e.currentTarget.getBoundingClientRect();
          const p = getState().project;
          const px = ((e.clientX - r.left) / r.width) * p.width, py = ((e.clientY - r.top) / r.height) * p.height;
          // While motion tracking is open, a click picks the point to follow.
          const tb = getState().trackBox;
          const tc = tb && p.clips.find((c) => c.id === tb.clipId);
          if (tb && tc && transport.time >= tc.start && transport.time < clipEnd(tc)) {
            const b = clipBox(tc, transport.time - tc.start, p);
            const rot = (-b.rot * Math.PI) / 180;
            const dx = px - b.cx, dy = py - b.cy;
            const lx = dx * Math.cos(rot) - dy * Math.sin(rot), ly = dx * Math.sin(rot) + dy * Math.cos(rot);
            setState({ trackBox: { ...tb, x: Math.min(1, Math.max(0, lx / b.w + 0.5)), y: Math.min(1, Math.max(0, ly / b.h + 0.5)) } });
            return;
          }
          const hit = clipAt(p, transport.time, px, py);
          setState({ selection: hit ? [hit.id] : [] });
        }}>
          <canvas ref={canvas} className="out" aria-label="Video preview" />
          {safeZones && <><div className="safe" style={{ inset: '5%' }} /><div className="safe" style={{ inset: '10%' }} /></>}
          {(grid === 'thirds' || grid === 'both') && (
            <>
              <div className="safe" style={{ left: '33.33%', right: '33.33%', top: 0, bottom: 0, borderTop: 'none', borderBottom: 'none' }} />
              <div className="safe" style={{ top: '33.33%', bottom: '33.33%', left: 0, right: 0, borderLeft: 'none', borderRight: 'none' }} />
            </>
          )}
          {(grid === 'cross' || grid === 'both') && (
            <>
              <div className="safe" style={{ left: '50%', right: 'auto', top: 0, bottom: 0, width: 0, borderColor: 'rgba(135,173,57,0.65)' }} />
              <div className="safe" style={{ top: '50%', bottom: 'auto', left: 0, right: 0, height: 0, borderColor: 'rgba(135,173,57,0.65)' }} />
            </>
          )}
          {gizmoClip && !playing && !trackBoxOn && !chromaPick && <Gizmo clip={gizmoClip} size={size} />}
          <TrackBox size={size} />
          {chromaPick && loupe && <Loupe at={loupe} width={size.w} />}
        </div>
        {scopes && <Scope />}
      </div>
      <div className="transport">
        <button className="chip" title="Jump to start (Home)" onClick={() => engine.seek(0)}>0:00</button>
        <IconBtn name="prev" title="Back one frame (Left arrow)" onClick={() => engine.seek(transport.time - 1 / fps)} />
        <IconBtn name={playing ? 'pause' : 'play'} title="Play or pause (Space)" onClick={() => engine.toggle()} size={22} />
        <IconBtn name="next" title="Forward one frame (Right arrow)" onClick={() => engine.seek(transport.time + 1 / fps)} />
        <IconBtn name="loop" title="Loop playback. With a work area set (I and O), it loops just that part" on={loop} onClick={() => setState({ loop: !loop })} />
        <Timecode />
        <span className="spacer" />
        <LevelMeter />
        <select aria-label="Preview quality" style={{ width: 92 }} value={quality} onChange={(e) => setState({ quality: Number(e.target.value) })}>
          <option value={1}>Full</option><option value={0.5}>1/2 res</option><option value={0.25}>1/4 res</option>
        </select>
        <button className={`chip${grid !== 'off' ? ' on' : ''}`} title="Cycle composition grid (Rule of thirds / Center crosshair)" onClick={() => setGrid((g) => (g === 'off' ? 'thirds' : g === 'thirds' ? 'cross' : g === 'cross' ? 'both' : 'off'))}>
          Grid{grid !== 'off' ? `: ${grid}` : ''}
        </button>
        <IconBtn name="safe" title="Safe zones" on={safeZones} onClick={() => setState({ safeZones: !safeZones })} />
        <IconBtn name="chart" title="RGB histogram" on={scopes} onClick={() => setState({ scopes: !scopes })} />
        <IconBtn name="camera" title="Save frame as PNG" onClick={snapshot} />
      </div>
    </section>
  );
}
