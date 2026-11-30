import { memo, useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { Clip, Marker, MediaAsset, Project, Track } from '../model/types';
import { beginGesture, endGesture, getState, redo, setState, toast, transport, undo, update, updateLive, useStore } from '../model/store';
import { clamp, clipEnd, formatTime, projectDuration, sourceTime, workAreaOf } from '../model/time';
import { CLIP_LABELS, MARKER_COLORS, addMarker, addMediaToTimeline, chaptersText, clearMarkers, clearWorkArea, closeGaps, copyAttributes, deleteSelected, duplicateSelected, freezeFrame, isFree, jumpToCut, mainTrack, namedMarkers, packMain, pasteAttributes, removeMarker, reverseSelected, selectFromPlayhead, selectSameLabel, setClipLabel, setWorkAreaPoint, snapPoints, splitAtPlayhead, tidyTracks, trackAcceptsClip, trimToPlayhead, updateMarker } from '../model/ops';
import { makeTrack } from '../model/defaults';
import { engine } from '../engine/preview';
import { PEAKS_PER_SECOND, getPeaks, getStrip, stripFrame } from '../analysis/media';
import { importFiles } from './App';
import { Icon, IconBtn, copyText } from './widgets';

const HEIGHTS: Record<Track['kind'], number> = { video: 62, audio: 46, text: 34, fx: 30 };
const RULER_H = 28;
const SNAP_PX = 8;
/** Clip art is drawn only for what is on screen, plus this margin, in steps of TILE px. */
const MARGIN = 400;
const TILE = 256;

interface View { left: number; width: number; }

/** A small floating panel on the timeline: a clip's menu, one marker's editor, or the marker list. */
type Pop =
  | { kind: 'clip'; x: number; y: number; clip: Clip }
  | { kind: 'marker'; x: number; y: number; id: string }
  | { kind: 'markers'; x: number; y: number };

export const blurActive = () => { const el = document.activeElement as HTMLElement | null; if (el && el !== document.body) el.blur(); };

function useMediaTick() {
  const [n, set] = useState(0);
  useEffect(() => {
    const on = () => set((x) => x + 1);
    window.addEventListener('fl-media', on);
    return () => window.removeEventListener('fl-media', on);
  }, []);
  return n;
}

/**
 * Filmstrip and waveform, drawn at the screen's real pixel density and only across the
 * visible span, so a long clip zoomed far in is still sharp and costs little.
 */
const ClipArt = memo(function ClipArt({ clip, asset, zoom, h, from, to, tick }: {
  clip: Clip; asset?: MediaAsset; zoom: number; h: number; from: number; to: number; tick: number;
}) {
  const ref = useRef<HTMLCanvasElement>(null);
  const W = Math.max(1, to - from);
  useLayoutEffect(() => {
    const c = ref.current;
    if (!c || !asset) return;
    const dpr = window.devicePixelRatio || 1;
    c.width = Math.round(W * dpr); c.height = Math.round(h * dpr);
    const g = c.getContext('2d')!;
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.clearRect(0, 0, W, h);
    const src = (px: number) => sourceTime(clip, (from + px) / zoom);

    const strip = getStrip(asset.id);
    if (asset.kind === 'video' && strip?.length) {
      const sample = strip.find(Boolean);
      if (sample) {
        const fw = sample.width * (h / sample.height);
        // Tiles line up with the clip's start, so they do not shimmer while scrolling.
        for (let x = Math.floor(from / fw) * fw - from; x < W; x += fw) {
          const at = src(x + fw / 2) / Math.max(0.01, asset.duration);
          const frame = stripFrame(strip, Math.min(strip.length - 1, Math.max(0, Math.floor(at * strip.length))));
          if (frame) g.drawImage(frame, x, 0, fw, h);
        }
      }
    }

    const peaks = getPeaks(asset.id);
    if (peaks && asset.kind !== 'image' && clip.type !== 'image') {
      const top = asset.kind === 'video' ? h * 0.6 : 12;
      const area = h - top;
      const mid = top + area / 2;
      if (asset.kind === 'video') { g.fillStyle = 'rgba(8,18,25,.55)'; g.fillRect(0, top, W, area); }
      g.fillStyle = '#a0c64e';
      const gain = Math.min(1.5, clip.audio.volume);
      for (let x = 0; x < W; x++) {
        let a = Math.floor(src(x) * PEAKS_PER_SECOND), b = Math.floor(src(x + 1) * PEAKS_PER_SECOND);
        if (a > b) [a, b] = [b, a];
        let v = 0;
        for (let i = a; i <= b; i++) v = Math.max(v, peaks[i] ?? 0);
        // A gentle curve, so quiet speech is still visible next to loud music.
        const ph = Math.min(area, Math.max(1, Math.pow(v * gain, 0.7) * area));
        g.fillRect(x, mid - ph / 2, 1, ph);
      }
    }
  }, [clip.in, clip.srcDur, clip.reverse, clip.speedCurve, clip.duration, clip.audio.volume, asset, zoom, h, from, W, tick]);
  return <canvas ref={ref} aria-hidden="true" style={{ position: 'absolute', top: 0, left: from, width: W, height: h }} />;
});

function ClipView({ clip, zoom, height, selected, asset, tick, locked, view, onDown, onContext }: {
  clip: Clip; zoom: number; height: number; selected: boolean; asset?: MediaAsset; tick: number; locked: boolean; view: View;
  onDown: (e: React.PointerEvent, clip: Clip, mode: 'move' | 'left' | 'right') => void;
  onContext: (e: React.MouseEvent, clip: Clip) => void;
}) {
  const x = clip.start * zoom;
  const w = clip.duration * zoom;
  const from = Math.max(0, Math.floor((view.left - x - MARGIN) / TILE) * TILE);
  const to = Math.min(w, Math.ceil((view.left + view.width - x + MARGIN) / TILE) * TILE);
  const keys = [...new Set(Object.values(clip.keyframes).flat().map((k) => k.t))];
  const speedTag = clip.speedCurve ? ' · ramp' : clip.speed !== 1 ? ` · ${clip.speed.toFixed(2)}x` : '';
  const image = asset?.kind === 'image' && asset.thumb ? { backgroundImage: `url(${asset.thumb})`, backgroundSize: 'auto 100%', backgroundRepeat: 'repeat-x' } : {};
  return (
    <div className={`clip ${clip.type}${selected ? ' sel' : ''}${asset?.missing ? ' missing' : ''}${clip.label ? ' tagged' : ''}`} style={{ left: x, width: w, ...image }}
      data-clip={clip.id} data-locked={locked ? '1' : undefined}
      title={asset?.missing ? `Missing file: ${asset.path ?? asset.name}` : clip.name}
      onPointerDown={(e) => { if (!locked && e.button === 0) onDown(e, clip, 'move'); }}
      onContextMenu={(e) => { if (!locked) onContext(e, clip); }}>
      {to > from && <ClipArt clip={clip} asset={asset} zoom={zoom} h={height - 6} from={from} to={to} tick={tick} />}
      <div className="label">{asset?.missing ? '⚠ ' : ''}{clip.reverse ? '◀ ' : ''}{clip.type === 'text' ? clip.text?.text.split('\n')[0] : clip.name}{speedTag}</div>
      {clip.label && <i className="clip-tag" style={{ background: clip.label }} />}
      {keys.map((t) => <span key={t} className="kfdot" style={{ left: t * zoom }} />)}
      {selected && !locked && <>
        <div className="h l" onPointerDown={(e) => { e.stopPropagation(); onDown(e, clip, 'left'); }} />
        <div className="h r" onPointerDown={(e) => { e.stopPropagation(); onDown(e, clip, 'right'); }} />
      </>}
    </div>
  );
}

/** Name, colour and delete for one marker. */
function MarkerEditor({ marker, fps, x, y, onClose }: { marker: Marker; fps: number; x: number; y: number; onClose: () => void }) {
  // Typing a name is one undo step, even if the panel closes without the box losing focus.
  useEffect(() => endGesture, []);
  return (
    <div className="ctx-menu marker-edit" role="dialog" aria-label="Edit marker" style={{ left: x, top: y }} onPointerDown={(e) => e.stopPropagation()}>
      <div className="pop-title">Marker <span className="muted">· {formatTime(marker.t, fps)}</span></div>
      <input type="text" autoFocus aria-label="Marker name" placeholder="Name, for example Intro" value={marker.label}
        onFocus={beginGesture} onBlur={endGesture}
        onChange={(e) => updateLive((p) => { const m = p.markers.find((k) => k.id === marker.id); if (m) m.label = e.target.value; })}
        onKeyDown={(e) => { if (e.key === 'Enter' || e.key === 'Escape') { e.stopPropagation(); (e.target as HTMLInputElement).blur(); onClose(); } }} />
      <div className="swatches" role="group" aria-label="Marker colour">
        {MARKER_COLORS.map((c) => <button key={c} className={marker.color === c ? 'on' : ''} style={{ background: c }} aria-label={`Marker colour ${c}`} onClick={() => updateMarker(marker.id, { color: c })} />)}
      </div>
      <div className="row" style={{ justifyContent: 'space-between' }}>
        <button className="chip" onClick={() => { removeMarker(marker.id); onClose(); }}>Delete marker</button>
        <button className="chip on" onClick={onClose}>Done</button>
      </div>
    </div>
  );
}

/**
 * Playhead with a handle: drag it to scrub, or click its scissors to split at that point.
 * The selected clips are split, or everything under the playhead when nothing is selected.
 */
function Playhead({ zoom, toTime }: { zoom: number; toTime: (x: number) => number }) {
  const ref = useRef<HTMLDivElement>(null);
  const knob = useRef<HTMLButtonElement>(null);
  const onKnob = (e: React.PointerEvent) => {
    e.stopPropagation();
    e.preventDefault();
    blurActive();
    const x0 = e.clientX;
    let dragged = false;
    const scroll = ref.current?.closest('.tl-scroll') as HTMLElement | null;
    if (scroll) scroll.dataset.scrubbing = '1';
    const move = (ev: PointerEvent) => {
      if (!dragged && Math.abs(ev.clientX - x0) < 3) return;
      dragged = true;
      engine.seek(toTime(ev.clientX));
    };
    const up = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      if (scroll) delete scroll.dataset.scrubbing;
      if (!dragged) splitAtPlayhead();
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  };
  useEffect(() => {
    const place = (t: number) => {
      const el = ref.current;
      if (!el) return;
      el.style.transform = `translateX(${t * zoom}px)`;
      if (knob.current) knob.current.style.transform = `translateX(${t * zoom}px)`;
      // Keep the playhead on screen when it moves by playing, stepping or jumping.
      const scroll = el.closest('.tl-scroll') as HTMLElement | null;
      if (scroll && !scroll.dataset.scrubbing) {
        const x = t * zoom;
        if (x > scroll.scrollLeft + scroll.clientWidth - 40) scroll.scrollLeft = x - 80;
        else if (x < scroll.scrollLeft) scroll.scrollLeft = Math.max(0, x - 80);
      }
    };
    place(transport.time);
    return transport.subscribe(place);
  }, [zoom]);
  return (
    <>
      <div className="playhead" ref={ref} />
      <button ref={knob} className="playhead-knob" title="Drag to move the playhead. Click to split here (S)." aria-label="Split at playhead" onPointerDown={onKnob}>
        <Icon name="scissors" size={14} />
      </button>
    </>
  );
}

/** Fixed to the visible width and drawn at device resolution, never stretched. */
function Ruler({ zoom, view, fps }: { zoom: number; view: View; fps: number }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useLayoutEffect(() => {
    const c = ref.current;
    if (!c || view.width <= 0) return;
    const dpr = window.devicePixelRatio || 1;
    c.width = Math.round(view.width * dpr); c.height = Math.round(RULER_H * dpr);
    const g = c.getContext('2d')!;
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.clearRect(0, 0, view.width, RULER_H);
    const steps = [1 / fps, 5 / fps, 0.5, 1, 2, 5, 10, 30, 60, 120, 300, 600, 1800];
    const major = steps.find((x) => x * zoom >= 90) ?? 3600;
    const minor = major / 5;
    const first = Math.floor(view.left / zoom / minor) * minor;
    g.fillStyle = '#93a8b1'; g.strokeStyle = '#3a5766'; g.lineWidth = 1;
    g.font = '10px "Segoe UI", sans-serif';
    g.textBaseline = 'top';
    g.beginPath();
    for (let i = 0; ; i++) {
      const t = first + i * minor;
      const x = Math.round(t * zoom - view.left) + 0.5;
      if (x > view.width) break;
      const isMajor = Math.abs(t / major - Math.round(t / major)) < 1e-6;
      g.moveTo(x, RULER_H); g.lineTo(x, isMajor ? 14 : 21);
      if (isMajor) g.fillText(formatTime(t, fps), x + 4, 3);
    }
    g.stroke();
  }, [zoom, view.left, view.width, fps]);
  return <canvas ref={ref} aria-hidden="true" style={{ position: 'sticky', left: 0, display: 'block', width: view.width, height: RULER_H }} />;
}

export function Timeline() {
  const project = useStore((s) => s.project);
  const selection = useStore((s) => s.selection);
  const zoom = useStore((s) => s.zoom);
  const tick = useMediaTick();
  const scroller = useRef<HTMLDivElement>(null);
  const heads = useRef<HTMLDivElement>(null);
  const [snapAt, setSnapAt] = useState<number | null>(null);
  const [dropTrack, setDropTrack] = useState('');
  const [marquee, setMarquee] = useState<{ x0: number; y0: number; x1: number; y1: number; add: boolean } | null>(null);
  const [view, setView] = useState<View>({ left: 0, width: 0 });
  const dur = projectDuration(project);
  const width = Math.max((dur + 30) * zoom, view.width + 200);
  const main = mainTrack(project);

  // Track what is visible, at most once per frame.
  useLayoutEffect(() => {
    const s = scroller.current!;
    let raf = 0;
    const read = () => { raf = 0; setView({ left: s.scrollLeft, width: s.clientWidth }); if (heads.current) heads.current.scrollTop = s.scrollTop; };
    const queue = () => { if (!raf) raf = requestAnimationFrame(read); };
    read();
    s.addEventListener('scroll', queue);
    const ro = new ResizeObserver(queue);
    ro.observe(s);
    return () => { s.removeEventListener('scroll', queue); ro.disconnect(); cancelAnimationFrame(raf); };
  }, []);

  const toTime = (clientX: number) => {
    const s = scroller.current!;
    return (clientX - s.getBoundingClientRect().left + s.scrollLeft) / zoom;
  };

  const scrub = (e: React.PointerEvent) => {
    blurActive();
    const s = scroller.current!;
    s.dataset.scrubbing = '1';
    const go = (x: number) => engine.seek(toTime(x));
    go(e.clientX);
    const move = (ev: PointerEvent) => go(ev.clientX);
    const up = () => { delete s.dataset.scrubbing; window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  };

  /**
   * Press on empty timeline: a click deselects and moves the playhead there; a drag draws a
   * selection box and selects every clip it touches. Ctrl or Shift adds to the selection.
   */
  const backgroundDown = (e: React.PointerEvent) => {
    if (e.button !== 0) return;
    e.preventDefault();
    blurActive();
    const s = scroller.current!;
    const inner = s.querySelector('.tl-inner') as HTMLElement;
    const additive = e.ctrlKey || e.metaKey || e.shiftKey;
    const base = additive ? getState().selection : [];
    const toInner = (cx: number, cy: number) => { const r = inner.getBoundingClientRect(); return { x: cx - r.left, y: cy - r.top }; };
    const anchor = toInner(e.clientX, e.clientY);
    const x0 = e.clientX, y0 = e.clientY, clickTime = toTime(e.clientX);
    let last = { x: e.clientX, y: e.clientY };
    let dragging = false, raf = 0;
    const apply = () => {
      const r = s.getBoundingClientRect();
      // Keep the box inside the visible tracks, below the ruler.
      const b = toInner(Math.min(r.right, Math.max(r.left, last.x)), Math.min(r.bottom, Math.max(r.top + RULER_H, last.y)));
      const box = { x0: Math.min(anchor.x, b.x), y0: Math.min(anchor.y, b.y), x1: Math.max(anchor.x, b.x), y1: Math.max(anchor.y, b.y), add: additive };
      setMarquee(box);
      const ir = inner.getBoundingClientRect();
      const hits: string[] = [];
      inner.querySelectorAll<HTMLElement>('.clip[data-clip]').forEach((el) => {
        if (el.dataset.locked) return;
        const cr = el.getBoundingClientRect();
        const l = cr.left - ir.left, t = cr.top - ir.top;
        if (l < box.x1 && l + cr.width > box.x0 && t < box.y1 && t + cr.height > box.y0) hits.push(el.dataset.clip!);
      });
      const next = [...new Set([...base, ...hits])];
      const cur = getState().selection;
      if (next.length !== cur.length || next.some((id, i) => id !== cur[i])) setState({ selection: next });
    };
    // Scroll when the pointer is held near an edge, so the box can reach clips off screen.
    const edgeScroll = () => {
      raf = 0;
      const r = s.getBoundingClientRect();
      const dx = last.x < r.left + 30 ? -14 : last.x > r.right - 30 ? 14 : 0;
      const dy = last.y < r.top + RULER_H + 16 ? -10 : last.y > r.bottom - 16 ? 10 : 0;
      if (!dx && !dy) return;
      const before = [s.scrollLeft, s.scrollTop];
      s.scrollLeft += dx; s.scrollTop += dy;
      if (s.scrollLeft === before[0] && s.scrollTop === before[1]) return;
      apply();
      raf = requestAnimationFrame(edgeScroll);
    };
    const move = (ev: PointerEvent) => {
      last = { x: ev.clientX, y: ev.clientY };
      if (!dragging && Math.hypot(ev.clientX - x0, ev.clientY - y0) < 4) return;
      dragging = true;
      apply();
      if (!raf) raf = requestAnimationFrame(edgeScroll);
    };
    const up = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      cancelAnimationFrame(raf);
      setMarquee(null);
      if (!dragging) {
        if (!additive) setState({ selection: [] });
        engine.seek(clickTime);
      }
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  };

  const onClipDown = (e: React.PointerEvent, clip: Clip, mode: 'move' | 'left' | 'right') => {
    e.preventDefault();
    e.stopPropagation();
    blurActive();
    const state = getState();
    const locked = new Set(state.project.tracks.filter((t) => t.locked).map((t) => t.id));
    let sel = state.selection;
    if (e.ctrlKey || e.metaKey || e.shiftKey) sel = sel.includes(clip.id) ? sel.filter((x) => x !== clip.id) : [...sel, clip.id];
    else if (!sel.includes(clip.id)) sel = [clip.id];
    setState({ selection: sel });
    const x0 = e.clientX;
    const p0 = state.project;
    const ids = new Set(mode === 'move' ? sel.filter((id) => !locked.has(p0.clips.find((c) => c.id === id)?.trackId ?? '')) : [clip.id]);
    const originals = new Map(p0.clips.filter((c) => ids.has(c.id)).map((c) => [c.id, structuredClone(c)]));
    const anchor = originals.get(clip.id)!;
    const points = p0.snap ? snapPoints(p0, ids) : [];
    const asset = p0.media.find((m) => m.id === clip.mediaId);
    let moved = false;
    beginGesture();

    const snap = (t: number) => {
      let best = t, dist = SNAP_PX / zoom, hit: number | null = null;
      for (const p of points) if (Math.abs(p - t) < dist) { dist = Math.abs(p - t); best = p; hit = p; }
      return [best, hit] as const;
    };

    const move = (ev: PointerEvent) => {
      const dt = (ev.clientX - x0) / zoom;
      if (!moved && Math.abs(ev.clientX - x0) < 3) return;
      moved = true;
      let hit: number | null = null;
      if (mode === 'move') {
        const el = document.elementFromPoint(ev.clientX, ev.clientY)?.closest('[data-track]') as HTMLElement | null;
        const overId = el?.dataset.track;
        let t = Math.max(0, anchor.start + dt);
        const [a, ha] = snap(t);
        const [b, hb] = snap(t + anchor.duration);
        if (ha !== null) { t = a; hit = ha; } else if (hb !== null) { t = b - anchor.duration; hit = hb; }
        const delta = t - anchor.start;
        updateLive((p) => {
          const m = mainTrack(p);
          for (const c of p.clips) {
            const o = originals.get(c.id);
            if (!o) continue;
            const start = Math.max(0, o.start + delta);
            let trackId = c.trackId;
            if (ids.size === 1 && overId) {
              const tr = p.tracks.find((x) => x.id === overId);
              if (tr && !tr.locked && trackAcceptsClip(tr, c)) trackId = tr.id;
            }
            const rippling = p.magnet && trackId === m?.id;
            if (rippling || isFree(p, trackId, start, c.duration, ids)) { c.start = start; c.trackId = trackId; }
          }
        });
      } else {
        // A freeze frame holds one source frame, so trimming changes only its length.
        const held = anchor.srcDur <= 0;
        const timed = (anchor.type === 'video' || anchor.type === 'audio') && !held;
        const rate = timed ? anchor.srcDur / Math.max(1e-6, anchor.duration) : 1;
        updateLive((p) => {
          const c = p.clips.find((x) => x.id === clip.id);
          if (!c) return;
          const others = p.clips.filter((o) => o.trackId === c.trackId && o.id !== c.id);
          const onMain = p.magnet && c.trackId === mainTrack(p)?.id;
          if (mode === 'left') {
            let t = anchor.start + dt;
            const [s, h] = snap(t);
            t = s; hit = h;
            const prevEnd = others.filter((o) => clipEnd(o) <= anchor.start + 1e-3).reduce((m, o) => Math.max(m, clipEnd(o)), 0);
            t = Math.max(t, onMain ? 0 : prevEnd, 0);
            let d = t - anchor.start;
            if (timed && asset) {
              // Room to extend left: earlier source when playing forward, later source in reverse.
              const room = anchor.reverse ? asset.duration - (anchor.in + anchor.srcDur) : anchor.in;
              d = Math.max(d, -room / rate);
            }
            d = Math.min(d, anchor.duration - 0.05);
            c.start = anchor.start + d;
            c.duration = anchor.duration - d;
            if (timed) { c.srcDur = c.duration * rate; if (!anchor.reverse) c.in = anchor.in + d * rate; }
            else if (!held) c.srcDur = c.duration;
            for (const k of Object.keys(anchor.keyframes)) c.keyframes[k] = anchor.keyframes[k].map((f) => ({ ...f, t: f.t - d }));
          } else {
            let t = anchor.start + anchor.duration + dt;
            const [s, h] = snap(t);
            t = s; hit = h;
            const nextStart = others.filter((o) => o.start >= clipEnd(anchor) - 1e-3).reduce((m, o) => Math.min(m, o.start), Infinity);
            if (!onMain) t = Math.min(t, nextStart);
            let d = Math.max(0.05, t - anchor.start);
            if (timed && asset) {
              const room = anchor.reverse ? anchor.in + anchor.srcDur : asset.duration - anchor.in;
              d = Math.min(d, room / rate);
            }
            c.duration = d;
            if (timed) {
              c.srcDur = d * rate;
              if (anchor.reverse) c.in = anchor.in + anchor.srcDur - c.srcDur;
            } else if (!held) c.srcDur = d;
          }
        });
      }
      setSnapAt(hit);
    };

    const up = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      setSnapAt(null);
      if (moved) updateLive((p) => { packMain(p); tidyTracks(p); });
      endGesture();
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  };

  const onDrop = async (e: React.DragEvent, track?: Track) => {
    e.preventDefault();
    e.stopPropagation();
    setDropTrack('');
    const at = Math.max(0, toTime(e.clientX));
    // Files dragged in from Explorer are imported and placed where they were dropped.
    if (e.dataTransfer.files.length) {
      const added = await importFiles([...e.dataTransfer.files]);
      let t = at;
      for (const a of added) {
        const wanted = a.kind === 'audio' ? 'audio' : 'video';
        addMediaToTimeline(a, t, track?.kind === wanted ? track.id : undefined);
        t += a.kind === 'image' ? 5 : a.duration;
      }
      return;
    }
    const id = e.dataTransfer.getData('text/floraleaf-media');
    const asset = getState().project.media.find((m) => m.id === id);
    if (!asset) return;
    const wanted = asset.kind === 'audio' ? 'audio' : 'video';
    addMediaToTimeline(asset, at, track?.kind === wanted ? track.id : undefined);
  };

  const onWheel = (e: React.WheelEvent) => {
    if (!e.ctrlKey) return;
    const s = scroller.current!;
    const anchor = toTime(e.clientX);
    const next = Math.min(400, Math.max(1, zoom * (e.deltaY < 0 ? 1.15 : 1 / 1.15)));
    setState({ zoom: next });
    requestAnimationFrame(() => { s.scrollLeft = anchor * next - (e.clientX - s.getBoundingClientRect().left); });
  };

  const fitAll = () => {
    const s = scroller.current;
    if (s && dur > 0) { setState({ zoom: Math.min(400, Math.max(1, (s.clientWidth - 60) / dur)) }); s.scrollLeft = 0; }
  };

  const trackPatch = (id: string, patch: Partial<Track>) => update((p) => { Object.assign(p.tracks.find((t) => t.id === id)!, patch); });
  const canUndo = useStore((s) => s.canUndo);
  const canRedo = useStore((s) => s.canRedo);
  const hasSel = selection.length > 0;
  const [ctxMenu, setCtxMenu] = useState<Pop | null>(null);
  const area = workAreaOf(project);
  const marks = namedMarkers(project);
  const beats = project.markers.length - marks.length;

  useEffect(() => {
    if (!ctxMenu) return;
    const close = () => setCtxMenu(null);
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') close(); };
    window.addEventListener('pointerdown', close);
    window.addEventListener('keydown', onKey);
    return () => { window.removeEventListener('pointerdown', close); window.removeEventListener('keydown', onKey); };
  }, [ctxMenu]);

  const onClipContext = (e: React.MouseEvent, clip: Clip) => {
    e.preventDefault();
    e.stopPropagation();
    const cur = getState().selection;
    if (!cur.includes(clip.id)) setState({ selection: [clip.id] });
    setCtxMenu({ kind: 'clip', x: Math.min(window.innerWidth - 230, e.clientX), y: Math.max(8, Math.min(window.innerHeight - 470, e.clientY)), clip });
  };

  const openMarker = (e: React.MouseEvent, id: string) => {
    e.preventDefault();
    e.stopPropagation();
    setCtxMenu({ kind: 'marker', x: Math.min(window.innerWidth - 250, e.clientX), y: Math.max(8, Math.min(window.innerHeight - 190, e.clientY + 14)), id });
  };

  /** Press on a marker: a click moves the playhead to it, a drag moves the marker. */
  const markerDown = (e: React.PointerEvent, m: Marker) => {
    e.stopPropagation();
    if (e.button !== 0) return;
    blurActive();
    if (m.beat) { engine.seek(m.t); return; }
    const x0 = e.clientX;
    let moved = false;
    const move = (ev: PointerEvent) => {
      if (!moved && Math.abs(ev.clientX - x0) < 3) return;
      if (!moved) { moved = true; beginGesture(); }
      const t = Math.max(0, toTime(ev.clientX));
      updateLive((p) => { const k = p.markers.find((x) => x.id === m.id); if (k) k.t = t; });
    };
    const up = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      if (moved) endGesture(); else engine.seek(m.t);
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  };

  /** Drag one end of the work area along the ruler. */
  const areaDown = (e: React.PointerEvent, side: 'in' | 'out') => {
    e.stopPropagation();
    e.preventDefault();
    blurActive();
    const p0 = getState().project;
    const from = workAreaOf(p0);
    if (!from) return;
    const points = p0.snap ? snapPoints(p0, new Set()) : [];
    const total = projectDuration(p0), min = 1 / p0.fps;
    beginGesture();
    const move = (ev: PointerEvent) => {
      let t = toTime(ev.clientX), hit: number | null = null, dist = SNAP_PX / zoom;
      for (const q of points) if (Math.abs(q - t) < dist) { dist = Math.abs(q - t); hit = q; }
      if (hit !== null) t = hit;
      const at = side === 'in' ? clamp(t, 0, from.out - min) : clamp(t, from.in + min, total);
      setSnapAt(hit !== null && Math.abs(hit - at) < 1e-6 ? hit : null);
      updateLive((p) => { p.workArea = side === 'in' ? { in: at, out: from.out } : { in: from.in, out: at }; });
    };
    const up = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      setSnapAt(null);
      endGesture();
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  };

  const copyChapters = async () => {
    const text = chaptersText(getState().project);
    if (!text) { toast('Add a marker first (M)'); return; }
    toast(await copyText(text) ? 'Chapter list copied. Paste it into your video description.' : 'Could not reach the clipboard');
  };

  const addNewTrack = (kind: Track['kind']) => update((p) => {
    const count = p.tracks.filter((t) => t.kind === kind).length + 1;
    const track = makeTrack(kind, count);
    if (kind === 'audio') p.tracks.push(track);
    else p.tracks.unshift(track);
  });

  return (
    <section className="timeline" aria-label="Timeline">
      <div className="tl-tools">
        <IconBtn name="undo" title="Undo (Ctrl+Z)" onClick={undo} disabled={!canUndo} />
        <IconBtn name="redo" title="Redo (Ctrl+Y)" onClick={redo} disabled={!canRedo} />
        <span className="sep" />
        <IconBtn name="split" title="Split at playhead (S)" onClick={splitAtPlayhead} />
        <IconBtn name="trash" title="Delete (Del). Shift+Del closes the gap" onClick={() => deleteSelected()} disabled={!hasSel} />
        <IconBtn name="copy" title="Duplicate (Ctrl+D)" onClick={duplicateSelected} disabled={!hasSel} />
        <IconBtn name="freeze" title="Freeze frame at playhead" onClick={() => freezeFrame()} disabled={!hasSel} />
        <IconBtn name="marker" title="Add marker (M)" onClick={() => addMarker()} />
        <button className={`chip${ctxMenu?.kind === 'markers' ? ' on' : ''}`} title="Markers: jump to one, rename, or copy them as a chapter list" aria-haspopup="true"
          onPointerDown={(e) => e.stopPropagation()}
          onClick={(e) => { const r = e.currentTarget.getBoundingClientRect(); setCtxMenu(ctxMenu?.kind === 'markers' ? null : { kind: 'markers', x: Math.min(window.innerWidth - 300, r.left), y: window.innerHeight - r.top + 6 }); }}>
          Markers{marks.length ? ` (${marks.length})` : ''}
        </button>
        <span className="sep" />
        <button className="chip" title="Start the work area at the playhead (I)" onClick={() => setWorkAreaPoint('in')}>In</button>
        <button className="chip" title="End the work area at the playhead (O)" onClick={() => setWorkAreaPoint('out')}>Out</button>
        {area && <button className="chip on" title="Clear the work area (X)" onClick={clearWorkArea}>{(area.out - area.in).toFixed(1)}s ✕</button>}
        <span className="sep" />
        <IconBtn name="magnet" title="Magnet: keep the main track gap-free" on={project.magnet} onClick={() => update((p) => { p.magnet = !p.magnet; packMain(p); })} />
        <IconBtn name="snap" title="Snapping" on={project.snap} onClick={() => update((p) => { p.snap = !p.snap; })} />
        <span className="sep" />
        <button className="chip" title="Jump to previous cut or marker ([)" onClick={() => jumpToCut(-1)}>◀ Cut</button>
        <button className="chip" title="Jump to next cut or marker (])" onClick={() => jumpToCut(1)}>Cut ▶</button>
        {hasSel && <button className="chip" title="Copy look, effects and transform from selected clip" onClick={copyAttributes}>Copy attr</button>}
        {hasSel && <button className="chip" title="Paste copied attributes onto selected clips" onClick={() => pasteAttributes()}>Paste attr</button>}
        <button className="chip" title="Add an overlay video track" onClick={() => addNewTrack('video')}>+ Video track</button>
        <button className="chip" title="Add an audio track" onClick={() => addNewTrack('audio')}>+ Audio track</button>
        <span className="spacer" />
        <button className="chip" onClick={fitAll}>Fit</button>
        <IconBtn name="minus" title="Zoom out (-)" onClick={() => setState({ zoom: Math.max(1, zoom / 1.25) })} />
        <input type="range" aria-label="Timeline zoom" style={{ width: 120 }} min={0} max={Math.log(400)} step={0.01} value={Math.log(zoom)} onChange={(e) => setState({ zoom: Math.exp(Number(e.target.value)) })} />
        <IconBtn name="plus" title="Zoom in (+)" onClick={() => setState({ zoom: Math.min(400, zoom * 1.25) })} />
      </div>
      <div className="tl-body">
        <div className="tl-heads" ref={heads}>
          <div className="tl-head-ruler" />
          {project.tracks.map((t) => (
            <div key={t.id} className="tl-head" style={{ height: HEIGHTS[t.kind] }}>
              <span title={t.name}>{t.id === main?.id ? 'Main' : t.name}</span>
              {t.kind !== 'fx' && t.kind !== 'text' && <IconBtn name={t.muted ? 'mute' : 'sound'} size={13} title={t.muted ? 'Unmute track' : 'Mute track'} on={t.muted} onClick={() => trackPatch(t.id, { muted: !t.muted })} />}
              {t.kind !== 'audio' && <IconBtn name={t.hidden ? 'eyeoff' : 'eye'} size={13} title={t.hidden ? 'Show track' : 'Hide track'} on={t.hidden} onClick={() => trackPatch(t.id, { hidden: !t.hidden })} />}
              <IconBtn name={t.locked ? 'lock' : 'unlock'} size={13} title={t.locked ? 'Unlock track' : 'Lock track'} on={t.locked} onClick={() => trackPatch(t.id, { locked: !t.locked })} />
            </div>
          ))}
        </div>
        <div className="tl-scroll" ref={scroller} onWheel={onWheel} onDragOver={(e) => e.preventDefault()} onDrop={(e) => onDrop(e)}>
          <div className="tl-inner" style={{ width }} onPointerDown={(e) => { if (e.target === e.currentTarget) backgroundDown(e); }}>
            <div className="ruler" style={{ width }} onPointerDown={scrub}>
              <Ruler zoom={zoom} view={view} fps={project.fps} />
              {area && (
                <div className="work-area" style={{ left: area.in * zoom, width: (area.out - area.in) * zoom }}>
                  <i className="l" title="Drag to move the start of the work area" onPointerDown={(e) => areaDown(e, 'in')} />
                  <i className="r" title="Drag to move the end of the work area" onPointerDown={(e) => areaDown(e, 'out')} />
                </div>
              )}
              {project.markers.map((m) => (
                <div key={m.id} className={`marker${m.beat ? ' beat' : ''}`} style={{ left: m.t * zoom, background: m.color }}
                  title={m.beat ? 'Beat' : `${m.label || 'Marker'} · ${formatTime(m.t, project.fps)}. Drag to move, right-click to edit.`}
                  onPointerDown={(e) => markerDown(e, m)}
                  onDoubleClick={(e) => { if (!m.beat) openMarker(e, m.id); }}
                  onContextMenu={(e) => { if (m.beat) { e.preventDefault(); removeMarker(m.id); } else openMarker(e, m.id); }}>
                  {!m.beat && m.label && <span className="marker-label" style={{ color: m.color }}>{m.label}</span>}
                </div>
              ))}
            </div>
            {project.tracks.map((t) => (
              <TrackRow key={t.id} track={t} project={project} zoom={zoom} tick={tick} view={view} selection={selection} isMain={t.id === main?.id} dropOn={dropTrack === t.id}
                onClipDown={onClipDown}
                onClipContext={onClipContext}
                onDragOver={(e) => { e.preventDefault(); setDropTrack(t.id); }}
                onDragLeave={() => setDropTrack('')} onDrop={(e) => onDrop(e, t)}
                onBackground={backgroundDown} />
            ))}
            {marquee && <div className={`marquee${marquee.add ? ' add' : ''}`} aria-hidden="true"
              style={{ left: marquee.x0, top: marquee.y0, width: marquee.x1 - marquee.x0, height: marquee.y1 - marquee.y0 }} />}
            {area && <div className="work-shade" aria-hidden="true" style={{ left: area.in * zoom, width: (area.out - area.in) * zoom, top: RULER_H }} />}
            {snapAt !== null && <div className="snap-line" style={{ left: snapAt * zoom }} />}
            <Playhead zoom={zoom} toTime={toTime} />
            {!project.clips.length && <div className="empty-tl"><Icon name="media" /> Add media from the left panel, or drag files here.</div>}
          </div>
        </div>
      </div>
      {ctxMenu?.kind === 'clip' && (() => {
        const act = (fn: () => void) => () => { fn(); setCtxMenu(null); };
        const clip = ctxMenu.clip;
        return (
          <div className="ctx-menu" role="menu" style={{ left: ctxMenu.x, top: ctxMenu.y }} onPointerDown={(e) => e.stopPropagation()}>
            <button className="mp-item" onClick={act(splitAtPlayhead)}>Split at playhead <kbd>S</kbd></button>
            <button className="mp-item" onClick={act(() => trimToPlayhead('start'))}>Trim start to playhead <kbd>Q</kbd></button>
            <button className="mp-item" onClick={act(() => trimToPlayhead('end'))}>Trim end to playhead <kbd>W</kbd></button>
            <button className="mp-item" onClick={act(duplicateSelected)}>Duplicate <kbd>Ctrl+D</kbd></button>
            <hr />
            <button className="mp-item" onClick={act(copyAttributes)}>Copy attributes</button>
            <button className="mp-item" onClick={act(() => pasteAttributes())}>Paste attributes</button>
            {(clip.type === 'video' || clip.type === 'audio') && <button className="mp-item" onClick={act(reverseSelected)}>{clip.reverse ? 'Play forward' : 'Play in reverse'}</button>}
            {clip.type === 'video' && <button className="mp-item" onClick={act(() => freezeFrame())}>Freeze frame (3s)</button>}
            <hr />
            <button className="mp-item" onClick={act(selectFromPlayhead)}>Select everything after the playhead</button>
            <button className="mp-item" onClick={act(closeGaps)}>Close gaps on this track</button>
            <div className="swatches" role="group" aria-label="Colour tag">
              <span className="muted">Tag</span>
              {CLIP_LABELS.map((c) => <button key={c} className={clip.label === c ? 'on' : ''} style={{ background: c }} title="Tag the selected clips with this colour" aria-label={`Colour tag ${c}`} onClick={act(() => setClipLabel(c))} />)}
              <button className="none" title="Remove the colour tag" aria-label="Remove colour tag" onClick={act(() => setClipLabel(''))}>✕</button>
            </div>
            {clip.label && <button className="mp-item" onClick={act(selectSameLabel)}>Select clips with this tag</button>}
            <hr />
            <button className="mp-item" onClick={act(() => deleteSelected(false))}>Delete <kbd>Del</kbd></button>
            <button className="mp-item" onClick={act(() => deleteSelected(true))}>Ripple delete <kbd>Shift+Del</kbd></button>
          </div>
        );
      })()}
      {ctxMenu?.kind === 'marker' && (() => {
        const m = project.markers.find((x) => x.id === ctxMenu.id);
        return m ? <MarkerEditor marker={m} fps={project.fps} x={ctxMenu.x} y={ctxMenu.y} onClose={() => setCtxMenu(null)} /> : null;
      })()}
      {ctxMenu?.kind === 'markers' && (
        <div className="ctx-menu markers-pop" role="dialog" aria-label="Markers" style={{ left: ctxMenu.x, bottom: ctxMenu.y }} onPointerDown={(e) => e.stopPropagation()}>
          <div className="pop-title">Markers</div>
          {marks.length === 0 && <div className="muted pop-note">No markers yet. Press M to drop one at the playhead, then right-click it to name it.</div>}
          <div className="marker-list">
            {marks.map((m) => (
              <div key={m.id} className="marker-row">
                <button className="mp-item" title="Go to this marker" onClick={() => engine.seek(m.t)}>
                  <i style={{ background: m.color }} /><span className="t">{formatTime(m.t, project.fps)}</span><span>{m.label || 'Marker'}</span>
                </button>
                <button className="icon-btn" title="Rename or recolour" aria-label={`Edit marker ${m.label}`}
                  onClick={(e) => { const r = e.currentTarget.getBoundingClientRect(); setCtxMenu({ kind: 'marker', x: Math.min(window.innerWidth - 250, r.left - 200), y: Math.max(8, Math.min(window.innerHeight - 190, r.top - 80)), id: m.id }); }}><Icon name="edit" size={13} /></button>
              </div>
            ))}
          </div>
          <div className="row wrap pop-acts">
            <button className="chip" onClick={() => addMarker()}>+ Add at playhead</button>
            <button className="chip" title="Copy the markers as a chapter list for a video description" onClick={copyChapters} disabled={!marks.length}>Copy chapters</button>
            {beats > 0 && <button className="chip" onClick={() => update((p) => { p.markers = p.markers.filter((x) => !x.beat); })}>Clear beats ({beats})</button>}
            {project.markers.length > 0 && <button className="chip" onClick={() => { clearMarkers(false); setCtxMenu(null); }}>Clear all</button>}
          </div>
        </div>
      )}
    </section>
  );
}

function TrackRow({ track, project, zoom, tick, view, selection, isMain, dropOn, onClipDown, onClipContext, onDragOver, onDragLeave, onDrop, onBackground }: {
  track: Track; project: Project; zoom: number; tick: number; view: View; selection: string[]; isMain: boolean; dropOn: boolean;
  onClipDown: (e: React.PointerEvent, c: Clip, mode: 'move' | 'left' | 'right') => void;
  onClipContext: (e: React.MouseEvent, c: Clip) => void;
  onDragOver: (e: React.DragEvent) => void; onDragLeave: () => void; onDrop: (e: React.DragEvent) => void; onBackground: (e: React.PointerEvent) => void;
}) {
  const clips = project.clips.filter((c) => c.trackId === track.id).sort((a, b) => a.start - b.start);
  const height = HEIGHTS[track.kind];
  return (
    <div className={`track${isMain ? ' main' : ''}${dropOn ? ' drop-on' : ''}${track.locked ? ' locked' : ''}`} data-track={track.id} style={{ height }}
      onPointerDown={onBackground} onDragOver={onDragOver} onDragLeave={onDragLeave} onDrop={onDrop}>
      {clips.map((c) => (
        <ClipView key={c.id} clip={c} zoom={zoom} height={height} tick={tick} view={view} locked={track.locked} selected={selection.includes(c.id)}
          asset={project.media.find((m) => m.id === c.mediaId)} onDown={onClipDown} onContext={onClipContext} />
      ))}
      {clips.map((c, i) => c.transition && clips[i + 1] && Math.abs(clipEnd(c) - clips[i + 1].start) < 0.01 && (
        <button key={`t${c.id}`} className="trans-badge" style={{ left: clipEnd(c) * zoom }} title={`Transition: ${c.transition.type}`} aria-label="Select transition"
          onPointerDown={(e) => { e.stopPropagation(); setState({ selection: [c.id] }); }}><Icon name="trans" size={13} /></button>
      ))}
    </div>
  );
}
