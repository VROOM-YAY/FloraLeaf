import { useEffect, useState, type ReactNode } from 'react';
import type { Clip } from '../model/types';
import { beginGesture, endGesture, toast, transport, update, updateLive, useStore } from '../model/store';
import { evalProp, setPath } from '../model/time';
import { removeKeyframe, setKeyframe } from '../model/ops';

const PATHS: Record<string, string> = {
  play: 'M7 4v16l13-8z', pause: 'M6 4h4v16H6zM14 4h4v16h-4z', prev: 'M6 5h2v14H6zM20 5v14L9 12z', next: 'M16 5h2v14h-2zM4 5v14l11-7z',
  undo: 'M9 7V3L2 10l7 7v-4c5 0 8 1 11 6-1-7-5-12-11-12z', redo: 'M15 7V3l7 7-7 7v-4c-5 0-8 1-11 6 1-7 5-12 11-12z',
  split: 'M11 2h2v20h-2zM4 7l5 5-5 5zM20 7l-5 5 5 5z', trash: 'M6 7h12l-1 14H7zM9 3h6l1 2h4v2H4V5h4z', copy: 'M8 3h12v14h-3v4H4V7h4zm2 4h7v8h1V5h-8z',
  freeze: 'M11 2h2v7l4-4 1.5 1.5L14 11h7v2h-7l4.500 4.500L17 19l-4-4v7h-2v-7l-4 4-1.500-1.500L10 13H3v-2h7L5.500 6.500 7 5l4 4z',
  marker: 'M6 2h12v20l-6-5-6 5z', magnet: 'M5 3h5v9a2 2 0 0 0 4 0V3h5v9a7 7 0 0 1-14 0z', snap: 'M4 3h2v18H4zM8 7h12v4H8zM8 13h8v4H8z',
  plus: 'M11 4h2v7h7v2h-7v7h-2v-7H4v-2h7z', minus: 'M4 11h16v2H4z', eye: 'M12 5C6 5 2 12 2 12s4 7 10 7 10-7 10-7-4-7-10-7zm0 11a4 4 0 1 1 0-8 4 4 0 0 1 0 8z',
  eyeoff: 'M3 4l17 17-1.400 1.400-3.300-3.300A10 10 0 0 1 12 20C6 20 2 13 2 13s1.500-2.600 4.200-4.500L1.600 5.400zM12 6c6 0 10 7 10 7s-.8 1.400-2.200 2.800L8.900 6.500A10 10 0 0 1 12 6z',
  sound: 'M3 9h4l6-5v16l-6-5H3zM16 8a5 5 0 0 1 0 8V8z', mute: 'M3 9h4l6-5v16l-6-5H3zM21 9l-5 6M16 9l5 6',
  lock: 'M7 10V7a5 5 0 0 1 10 0v3h2v11H5V10zm2 0h6V7a3 3 0 0 0-6 0z', unlock: 'M7 10V7a5 5 0 0 1 9.500-2.200l-1.800.900A3 3 0 0 0 9 7v3h10v11H5V10z',
  media: 'M3 5h18v14H3zM5 7v8l4-4 3 3 3-3 4 4V7z', music: 'M9 4l11-2v13a3 3 0 1 1-2-2.800V6.500L11 8v9a3 3 0 1 1-2-2.800z', text: 'M4 4h16v4h-2V6h-5v12h2v2H9v-2h2V6H6v2H4z',
  sticker: 'M4 4h16v10l-6 6H4zm10 14l4-4h-4z', fx: 'M12 2l2.500 6.500L21 11l-6.500 2.500L12 20l-2.500-6.500L3 11l6.500-2.500z', trans: 'M3 5h9v14H3zM14 5l7 7-7 7z',
  filter: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zm0 2v14a7 7 0 0 0 0-14z', caption: 'M3 5h18v14H3zm3 5v4h5v-2H8v-0h3v-2zm7 0v4h5v-2h-3v0h3v-2z',
  layout: 'M3 4h8v7H3zM13 4h8v7h-8zM3 13h8v7H3zM13 13h8v7h-8z', mic: 'M12 2a3 3 0 0 1 3 3v6a3 3 0 0 1-6 0V5a3 3 0 0 1 3-3zM5 11h2a5 5 0 0 0 10 0h2a7 7 0 0 1-6 6.900V21h-2v-3.100A7 7 0 0 1 5 11z',
  full: 'M3 3h7v2H5v5H3zM14 3h7v7h-2V5h-5zM3 14h2v5h5v2H3zM19 14h2v7h-7v-2h5z', camera: 'M4 7h3l2-3h6l2 3h3v13H4zm8 3a4 4 0 1 0 0 8 4 4 0 0 0 0-8z',
  loop: 'M4 12a7 7 0 0 1 7-7h6V2l5 4-5 4V7h-6a5 5 0 0 0-5 5zM20 12a7 7 0 0 1-7 7H7v3l-5-4 5-4v3h6a5 5 0 0 0 5-5z', safe: 'M3 4h18v16H3zm3 3v10h12V7z',
  chart: 'M4 20V10h3v10zM10 20V4h3v16zM16 20v-7h3v7z', home: 'M12 3l10 9h-3v9h-5v-6h-4v6H5v-9H2z', export: 'M11 3h2v11l4-4 1.500 1.500L12 18l-6.500-6.500L7 10l4 4zM4 19h16v2H4z',
  adjust: 'M4 6h9v2H4zM17 6h3v2h-3zM13 4h4v6h-4zM4 16h3v2H4zM11 16h9v2h-9zM7 14h4v6H7z',
  template: 'M3 4h18v6H3zM3 12h8v8H3zM13 12h8v3h-8zM13 17h8v3h-8z',
  wand: 'M3 19L15 7l2 2L5 21zM16 2l1 2.500L19.500 5.500 17 6.500 16 9l-1-2.500L12.500 5.500 15 4.500zM20 10l.700 1.500 1.300.500-1.300.500L20 14l-.700-1.500L18 12l1.300-.500z',
  speak: 'M3 9h4l5-4v14l-5-4H3zM15 8a5 5 0 0 1 0 8V8zM18 5a9 9 0 0 1 0 14v-2a7 7 0 0 0 0-10z',
  scissors: 'M6 3a3 3 0 0 1 2.600 4.500L12 11l6-7h3l-7.800 9.200L16.400 17A3 3 0 1 1 15 18.400L12 15l-3 3.400A3 3 0 1 1 7.600 17L10.800 13.200 7.400 9.500A3 3 0 1 1 6 3zm0 2a1 1 0 1 0 0 2 1 1 0 0 0 0-2zm0 12a1 1 0 1 0 0 2 1 1 0 0 0 0-2zm12 0a1 1 0 1 0 0 2 1 1 0 0 0 0-2z',
  folder: 'M3 5h7l2 2h9v13H3z', close: 'M6 4.600L12 10.600 18 4.600 19.400 6 13.400 12 19.400 18 18 19.400 12 13.400 6 19.400 4.600 18 10.600 12 4.600 6z',
  gear: 'M10.300 2h3.400l.500 2.600a8 8 0 0 1 1.900 1.100l2.500-.900 1.700 2.900-2 1.700a8 8 0 0 1 0 2.200l2 1.700-1.700 2.900-2.500-.900a8 8 0 0 1-1.900 1.100L13.700 22h-3.400l-.500-2.600a8 8 0 0 1-1.900-1.100l-2.500.900-1.700-2.900 2-1.700a8 8 0 0 1 0-2.200l-2-1.700 1.700-2.900 2.500.900A8 8 0 0 1 9.800 4.600zM12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6z',
  fullexit: 'M8 3h2v7H3V8h5zM14 3h2v5h5v2h-7zM3 14h7v7H8v-5H3zM14 14h7v2h-5v5h-2z', link: 'M10 7H7a5 5 0 0 0 0 10h3v-2H7a3 3 0 0 1 0-6h3zM14 7h3a5 5 0 0 1 0 10h-3v-2h3a3 3 0 0 0 0-6h-3zM8 11h8v2H8z', leaf: 'M12 2c6 3 9 8 6 15-2 3-6 4-9 3l-3 3-1.500-1.500L7 19c-3-6 0-13 5-17z', record: 'M12 5a7 7 0 1 0 0 14 7 7 0 0 0 0-14z',
  edit: 'M4 17.200V20h2.800L17.500 9.300l-2.800-2.800zM19.700 7.100a1 1 0 0 0 0-1.400L18.300 4.300a1 1 0 0 0-1.400 0l-1.200 1.200 2.800 2.800z',
  search: 'M10 3a7 7 0 0 1 5.600 11.200l5.100 5.100-1.400 1.400-5.100-5.100A7 7 0 1 1 10 3zm0 2a5 5 0 1 0 0 10 5 5 0 0 0 0-10z',
  upload: 'M11 21h2V10l4 4 1.500-1.500L12 6l-6.500 6.500L7 14l4-4zM4 3h16v2H4z', font: 'M9 4h2l6 16h-2.200l-1.500-4H6.700l-1.500 4H3zm1 2.800L7.400 14h5.200z',
  save: 'M4 3h13l4 4v14H4zm3 2v5h9V5zm5 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6z', star: 'M12 2l3 6.500 7 .800-5.200 4.800 1.400 7L12 17.600 5.800 21.100l1.400-7L2 9.300l7-.800z',
  zoompan: 'M3 3h7v2H5v5H3zM21 21h-7v-2h5v-5h2zM9 9h6v6H9z',
  motion: 'M12 2a2.500 2.500 0 1 1 0 5 2.500 2.500 0 0 1 0-5zM5.500 5a2 2 0 1 1 0 4 2 2 0 0 1 0-4zM18.500 5.500a1.500 1.500 0 1 1 0 3 1.500 1.500 0 0 1 0-3zM3 11.500a1.500 1.500 0 1 1 0 3 1.500 1.500 0 0 1 0-3zM21 11a1 1 0 1 1 0 2 1 1 0 0 1 0-2zM5.500 16a1 1 0 1 1 0 2 1 1 0 0 1 0-2zM18.500 16a1 1 0 1 1 0 2 1 1 0 0 1 0-2zM12 18a1 1 0 1 1 0 2 1 1 0 0 1 0-2zM12 9a3 3 0 1 1 0 6 3 3 0 0 1 0-6z',
  eyedropper: 'M17.700 2.300a2.400 2.400 0 0 1 3.400 0l.600.600a2.400 2.400 0 0 1 0 3.400l-2.600 2.600 1.300 1.300-1.400 1.400-1.300-1.300-7.900 7.900A3 3 0 0 1 7.700 19H6.400L4 21.400 2.600 20 5 17.600v-1.300a3 3 0 0 1 .900-2.100l7.900-7.900-1.300-1.300L13.900 3.600l1.300 1.300zM15.200 7.700l-7.900 7.900a1 1 0 0 0-.300.700V17h.700a1 1 0 0 0 .700-.300l7.900-7.900z',
};

export function Icon({ name, size = 18 }: { name: string; size?: number }) {
  return <svg width={size} height={size} viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d={PATHS[name] ?? ''} fillRule="evenodd" /></svg>;
}

export function IconBtn({ name, title, on, onClick, disabled, size }: { name: string; title: string; on?: boolean; onClick?: () => void; disabled?: boolean; size?: number }) {
  return <button className={`icon-btn${on ? ' on' : ''}`} title={title} aria-label={title} aria-pressed={on} onClick={onClick} disabled={disabled}><Icon name={name} size={size} /></button>;
}

/** Collapsible section. Starts open or closed, then remembers what the user chose. */
export function Section({ title, open = true, children, extra, onToggle }: { title: string; open?: boolean; children: ReactNode; extra?: ReactNode; onToggle?: (open: boolean) => void }) {
  const [isOpen, setOpen] = useState(open);
  return (
    <details className="section" open={isOpen} onToggle={(e) => { const o = (e.currentTarget as HTMLDetailsElement).open; setOpen(o); onToggle?.(o); }}>
      <summary>{title}{extra && <><span className="spacer" />{extra}</>}</summary>
      {isOpen && children}
    </details>
  );
}

/** A titled cluster of related controls inside a Section, set apart by a divider. */
export function Group({ title, children }: { title?: string; children: ReactNode }) {
  return <div className="group">{title && <div className="group-title">{title}</div>}{children}</div>;
}

/** Re-render on every transport tick while `active`. Otherwise reads the time without subscribing. */
export function useTransportTime(active = true) {
  const [t, set] = useState(transport.time);
  useEffect(() => {
    if (!active) return undefined;
    set(transport.time);
    return transport.subscribe(set);
  }, [active]);
  return active ? t : transport.time;
}

export function useSelectedClip(): Clip | undefined {
  return useStore((s) => s.project.clips.find((c) => c.id === s.selection[0]));
}

export const editClip = (id: string, fn: (c: Clip) => void) => update((p) => { const c = p.clips.find((x) => x.id === id); if (c) fn(c); });
export const editClipLive = (id: string, fn: (c: Clip) => void) => updateLive((p) => { const c = p.clips.find((x) => x.id === id); if (c) fn(c); });

interface NumProps { label: string; value: number; min: number; max: number; step?: number; onChange: (v: number) => void; unit?: string; scale?: number; }

/** Plain slider with a number box. `scale` converts stored values to displayed ones. */
export function Num({ label, value, min, max, step = 0.01, onChange, scale = 1 }: NumProps) {
  const shown = Math.round(value * scale * 100) / 100;
  return (
    <div className="prop">
      <label title={label}>{label}</label>
      <input type="range" aria-label={label} min={min} max={max} step={step} value={value}
        onPointerDown={beginGesture} onPointerUp={endGesture} onKeyUp={endGesture} onChange={(e) => onChange(Number(e.target.value))} />
      <input type="number" aria-label={`${label} value`} value={shown} step={step * scale} onFocus={beginGesture} onBlur={endGesture}
        onChange={(e) => { const v = Number(e.target.value) / scale; if (!Number.isNaN(v)) onChange(Math.min(max, Math.max(min, v))); }} />
      <span />
    </div>
  );
}

/** Slider bound to an animatable clip property, with a keyframe toggle. */
export function PropSlider({ clip, prop, label, min, max, step = 0.01, scale = 1 }: { clip: Clip; prop: string; label: string; min: number; max: number; step?: number; scale?: number }) {
  const kfs = clip.keyframes[prop];
  // Only keyframed controls follow the playhead, so playback doesn't re-render every slider.
  const time = useTransportTime(!!kfs?.length);
  const local = time - clip.start;
  const value = evalProp(clip, prop, Math.min(clip.duration, Math.max(0, local)));
  const atKey = !!kfs?.some((k) => Math.abs(k.t - local) < 0.02);
  const now = () => transport.time - clip.start;
  const isInside = (l: number) => l >= 0 && l <= clip.duration;

  const write = (v: number) => editClipLive(clip.id, (c) => {
    const l = now();
    if (c.keyframes[prop]?.length && isInside(l)) setKeyframe(c, prop, l, v);
    else setPath(c, prop, v);
  });

  const toggleKey = () => {
    const l = now();
    if (!isInside(l)) { toast('Move the playhead over this clip to add a keyframe'); return; }
    editClip(clip.id, (c) => {
      if (c.keyframes[prop]?.some((k) => Math.abs(k.t - l) < 0.02)) removeKeyframe(c, prop, l);
      else setKeyframe(c, prop, l, evalProp(c, prop, l));
    });
  };
  const shown = Math.round(value * scale * 100) / 100;

  return (
    <div className="prop">
      <label title={label}>{label}</label>
      <input type="range" aria-label={label} min={min} max={max} step={step} value={value}
        onPointerDown={beginGesture} onPointerUp={endGesture} onKeyUp={endGesture}
        onChange={(e) => write(Number(e.target.value))} />
      <input type="number" aria-label={`${label} value`} value={shown} step={step * scale} onFocus={beginGesture} onBlur={endGesture}
        onChange={(e) => { const v = Number(e.target.value) / scale; if (!Number.isNaN(v)) write(Math.min(max, Math.max(min, v))); }} />
      <button className={`kf${kfs?.length ? ' has' : ''}${atKey ? ' at' : ''}`} title={atKey ? 'Remove keyframe' : 'Add keyframe at playhead'} aria-label={`Keyframe ${label}`} onClick={toggleKey}>
        <svg viewBox="0 0 12 12" fill={kfs?.length ? 'currentColor' : 'none'} stroke="currentColor" strokeWidth="1.400"><path d="M6 1l5 5-5 5-5-5z" /></svg>
      </button>
    </div>
  );
}

/** Put text on the clipboard. Falls back to a hidden text box where the clipboard API is blocked. */
export async function copyText(text: string): Promise<boolean> {
  try { await navigator.clipboard.writeText(text); return true; } catch { /* try the older way */ }
  const box = document.createElement('textarea');
  box.value = text;
  box.style.cssText = 'position:fixed;left:-999px;top:0;opacity:0';
  document.body.appendChild(box);
  box.select();
  let ok = false;
  try { ok = document.execCommand('copy'); } catch { ok = false; }
  box.remove();
  return ok;
}

export function Row({ label, children }: { label: string; children: ReactNode }) {
  return <div className="prop2"><label>{label}</label><div className="row">{children}</div></div>;
}

export function Seg<T extends string>({ value, options, onChange }: { value: T; options: { v: T; label: string }[]; onChange: (v: T) => void }) {
  return <div className="seg" role="group">{options.map((o) => <button key={o.v} className={o.v === value ? 'on' : ''} aria-pressed={o.v === value} onClick={() => onChange(o.v)}>{o.label}</button>)}</div>;
}

export function Check({ label, checked, onChange }: { label: string; checked: boolean; onChange: (v: boolean) => void }) {
  return <label className="row" style={{ minHeight: 26, cursor: 'pointer' }}><input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} /><span>{label}</span></label>;
}
