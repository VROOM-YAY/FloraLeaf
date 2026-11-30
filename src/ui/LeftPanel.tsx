import { useCallback, useEffect, useRef, useState } from 'react';
import type { Clip, ColorAdjust, LoopKind, MediaAsset, TextStyle } from '../model/types';
import { LETTER_ANIMS } from '../engine/compositor';
import { FontLibrary } from './library';
import { MyTemplates } from './userTemplates';
import { askConfirm, beginGesture, endGesture, getState, setState, toast, transport, update, updateLive, useStore, withBusy, type LeftTab } from '../model/store';
import { defaultColor, defaultText, uid } from '../model/defaults';
import { saveSettings } from '../model/settings';
import { autoAdjustClip, autoCaptions, autoReframe, listRecognizers, listVoices, processClipAudio, textToSpeech, type AudioTool } from '../ai/smart';
import { TEMPLATES } from './templates';
import { Num, Row } from './widgets';
import { addClipOfType, addMediaToTimeline, packMain, tidyTracks, trackClips, trackWithRoom } from '../model/ops';
import { engine } from '../engine/preview';
import { clipEnd, formatTime } from '../model/time';
import { makeClip } from '../model/defaults';
import { EFFECTS, FILTERS, TRANSITIONS, effectDefaults } from '../engine/effects';
import { STICKERS, renderSticker } from '../engine/text';
import { encodeWav } from '../engine/export';
import { assetFromFile, buildPeaks, downloadBytes, parseSrt, probe, relinkAsset, safeName, toSrt } from '../analysis/media';
import { importFiles } from './App';
import { Icon } from './widgets';
import { MotionTab } from './MotionTab';

export const TABS: { id: LeftTab; label: string; icon: string }[] = [
  { id: 'media', label: 'Media', icon: 'media' }, { id: 'audio', label: 'Audio', icon: 'music' }, { id: 'text', label: 'Text', icon: 'text' },
  { id: 'motion', label: 'Motion', icon: 'motion' }, { id: 'stickers', label: 'Stickers', icon: 'sticker' }, { id: 'effects', label: 'Effects', icon: 'fx' }, { id: 'transitions', label: 'Transitions', icon: 'trans' },
  { id: 'captions', label: 'Captions', icon: 'caption' }, { id: 'filters', label: 'Filters', icon: 'filter' }, { id: 'adjust', label: 'Adjustment', icon: 'adjust' },
  { id: 'templates', label: 'Templates', icon: 'template' }, { id: 'smart', label: 'Smart', icon: 'wand' }, { id: 'split', label: 'Split', icon: 'layout' },
  { id: 'record', label: 'Record', icon: 'mic' },
];

function groupBy<T extends { category: string }>(items: T[]) {
  const out = new Map<string, T[]>();
  for (const i of items) out.set(i.category, [...(out.get(i.category) ?? []), i]);
  return [...out];
}

async function removeAsset(a: MediaAsset) {
  const used = getState().project.clips.filter((c) => c.mediaId === a.id).length;
  const msg = used
    ? `Remove ${a.name} from this project? ${used} clip${used > 1 ? 's' : ''} using it will be removed too. The file stays on disk.`
    : `Remove ${a.name} from this project? The file stays on disk.`;
  if (!await askConfirm(msg, 'Remove')) return;
  update((p) => {
    p.media = p.media.filter((m) => m.id !== a.id);
    p.clips = p.clips.filter((c) => c.mediaId !== a.id);
    packMain(p);
    tidyTracks(p);
  });
  setState({ selection: [] });
}

function MediaTile({ a }: { a: MediaAsset }) {
  const relink = useRef<HTMLInputElement>(null);
  const pickNew = async (file: File) => {
    const p = structuredClone(getState().project);
    try {
      await relinkAsset(p, a.id, file);
      update((x) => { x.media = p.media; });
      toast(`${a.name} now points to ${file.name}`);
    } catch (e) { toast((e as Error).message); }
  };
  return (
    <div className={`tile${a.missing ? ' missing' : ''}`} draggable={!a.missing} role="button" tabIndex={0}
      title={a.missing ? `Missing file: ${a.path ?? a.name}. Click to find it.` : `${a.name}. Double-click or press + to add.`}
      onDragStart={(e) => e.dataTransfer.setData('text/floraleaf-media', a.id)}
      onClick={() => { if (a.missing) relink.current?.click(); }}
      onDoubleClick={() => { if (!a.missing) addMediaToTimeline(a); }}
      onKeyDown={(e) => { if (e.key === 'Enter') { if (a.missing) relink.current?.click(); else addMediaToTimeline(a); } }}>
      <div className="swatch" style={a.thumb ? { backgroundImage: `url(${a.thumb})` } : undefined}>{!a.thumb && <Icon name={a.kind === 'audio' ? 'music' : 'media'} size={24} />}</div>
      {a.kind !== 'image' && <span className="dur">{formatTime(a.duration).slice(0, 5)}</span>}
      <div className="acts">
        {a.missing
          ? <span role="button" title="Find the missing file" aria-label={`Relink ${a.name}`}><Icon name="link" size={14} /></span>
          : <span role="button" title="Add at the end of the main track" aria-label={`Add ${a.name}`} onClick={(e) => { e.stopPropagation(); addMediaToTimeline(a); }}><Icon name="plus" size={14} /></span>}
        <span role="button" title="Remove from project" aria-label={`Remove ${a.name}`} onClick={(e) => { e.stopPropagation(); removeAsset(a); }}><Icon name="trash" size={13} /></span>
      </div>
      <div className="cap">{a.missing ? '⚠ ' : ''}{a.name}</div>
      <input ref={relink} type="file" hidden accept={a.kind === 'audio' ? 'audio/*' : a.kind === 'image' ? 'image/*' : 'video/*,.mkv,.mov'}
        onChange={(e) => { const f = e.target.files?.[0]; if (f) pickNew(f); e.target.value = ''; }} />
    </div>
  );
}

const STOCK_BOARDS: { id: string; name: string; bg: string; draw: (g: CanvasRenderingContext2D, w: number, h: number) => void }[] = [
  {
    id: 'midnight', name: 'Midnight Slate', bg: 'linear-gradient(135deg, #0b1820, #1b2838)',
    draw: (g, w, h) => {
      const gr = g.createLinearGradient(0, 0, w, h);
      gr.addColorStop(0, '#0b1820'); gr.addColorStop(1, '#1b2838');
      g.fillStyle = gr; g.fillRect(0, 0, w, h);
    },
  },
  {
    id: 'forest', name: 'Flora Moss', bg: 'linear-gradient(135deg, #132a13, #4f772d)',
    draw: (g, w, h) => {
      const gr = g.createLinearGradient(0, 0, w, h);
      gr.addColorStop(0, '#132a13'); gr.addColorStop(0.6, '#31572c'); gr.addColorStop(1, '#87AD39');
      g.fillStyle = gr; g.fillRect(0, 0, w, h);
    },
  },
  {
    id: 'nebula', name: 'Violet Nebula', bg: 'linear-gradient(135deg, #190b33, #A56FFF)',
    draw: (g, w, h) => {
      const gr = g.createRadialGradient(w * 0.5, h * 0.45, w * 0.05, w * 0.5, h * 0.5, w * 0.7);
      gr.addColorStop(0, '#A56FFF'); gr.addColorStop(0.5, '#3c166d'); gr.addColorStop(1, '#100720');
      g.fillStyle = gr; g.fillRect(0, 0, w, h);
    },
  },
  {
    id: 'sunset', name: 'Sunset Glow', bg: 'linear-gradient(135deg, #ff5e62, #ff9966)',
    draw: (g, w, h) => {
      const gr = g.createLinearGradient(0, 0, 0, h);
      gr.addColorStop(0, '#2b1055'); gr.addColorStop(0.45, '#d34e6c'); gr.addColorStop(1, '#ff9966');
      g.fillStyle = gr; g.fillRect(0, 0, w, h);
    },
  },
  {
    id: 'cyberboard', name: 'Cyber Grid', bg: 'linear-gradient(180deg, #090d16, #281147)',
    draw: (g, w, h) => {
      const gr = g.createLinearGradient(0, 0, 0, h);
      gr.addColorStop(0, '#090d16'); gr.addColorStop(1, '#281147');
      g.fillStyle = gr; g.fillRect(0, 0, w, h);
      g.strokeStyle = 'rgba(165, 111, 255, 0.28)'; g.lineWidth = 2;
      for (let x = 0; x <= w; x += 80) { g.beginPath(); g.moveTo(x, 0); g.lineTo(x, h); g.stroke(); }
      for (let y = 0; y <= h; y += 80) { g.beginPath(); g.moveTo(0, y); g.lineTo(w, y); g.stroke(); }
    },
  },
  {
    id: 'paper', name: 'Warm Paper', bg: 'linear-gradient(135deg, #f4e7c8, #e0cfa9)',
    draw: (g, w, h) => {
      const gr = g.createLinearGradient(0, 0, w, h);
      gr.addColorStop(0, '#f6ecd4'); gr.addColorStop(1, '#dec99e');
      g.fillStyle = gr; g.fillRect(0, 0, w, h);
    },
  },
  {
    id: 'oceanic', name: 'Deep Ocean', bg: 'linear-gradient(135deg, #06283d, #35c7c7)',
    draw: (g, w, h) => {
      const gr = g.createLinearGradient(0, 0, w, h);
      gr.addColorStop(0, '#06283d'); gr.addColorStop(0.6, '#1363df'); gr.addColorStop(1, '#35c7c7');
      g.fillStyle = gr; g.fillRect(0, 0, w, h);
    },
  },
  {
    id: 'testbars', name: 'Studio Bars', bg: 'linear-gradient(90deg, #e5e5e5 14%, #f5c542 28%, #35c7c7 42%, #87ad39 57%, #a56fff 71%, #e5484d 85%, #1d4ed8 100%)',
    draw: (g, w, h) => {
      const cols = ['#e5e5e5', '#f5c542', '#35c7c7', '#87ad39', '#a56fff', '#e5484d', '#1d4ed8'];
      cols.forEach((c, i) => { g.fillStyle = c; g.fillRect(Math.floor((i * w) / cols.length), 0, Math.ceil(w / cols.length), h); });
    },
  },
];

async function addStockBoard(name: string, draw: (g: CanvasRenderingContext2D, w: number, h: number) => void) {
  const existing = getState().project.media.find((m) => m.kind === 'image' && m.name === name && !m.missing);
  if (existing) { addMediaToTimeline(existing); return; }
  const { width, height } = getState().project;
  const c = document.createElement('canvas');
  c.width = width || 1920; c.height = height || 1080;
  draw(c.getContext('2d')!, c.width, c.height);
  const blob = await new Promise<Blob | null>((r) => c.toBlob(r, 'image/png'));
  if (!blob) return;
  const asset = await fileToProject(new File([blob], `${safeName(name)}-${uid('bg')}.png`, { type: 'image/png' }), name);
  addMediaToTimeline(asset);
  toast(`${name} added to timeline`);
}

function MediaTab({ kind }: { kind?: 'audio' }) {
  const media = useStore((s) => s.project.media);
  const input = useRef<HTMLInputElement>(null);
  const [over, setOver] = useState(false);
  const [filterKind, setFilterKind] = useState<'all' | 'video' | 'audio' | 'image'>('all');
  const [q, setQ] = useState('');
  const [matteColor, setMatteColor] = useState('#1d3557');
  const shown = media.filter((m) => {
    if (kind) return m.kind === 'audio';
    if (filterKind !== 'all' && m.kind !== filterKind) return false;
    if (q.trim() && !m.name.toLowerCase().includes(q.trim().toLowerCase())) return false;
    return true;
  });
  return (
    <>
      <div className={`drop${over ? ' over' : ''}`} onDragOver={(e) => { e.preventDefault(); setOver(true); }} onDragLeave={() => setOver(false)}
        onDrop={(e) => { e.preventDefault(); e.stopPropagation(); setOver(false); importFiles([...e.dataTransfer.files]); }}>
        <button className="btn primary" onClick={() => input.current?.click()}><Icon name="plus" size={15} /> Import</button>
        <div style={{ marginTop: 8 }}>or drop files here</div>
        <input ref={input} type="file" multiple hidden accept={kind ? 'audio/*' : 'video/*,audio/*,image/*,.mkv,.mov'} onChange={(e) => { importFiles([...(e.target.files ?? [])]); e.target.value = ''; }} />
      </div>
      {!kind && media.length > 0 && (
        <div style={{ marginBottom: 8 }}>
          <div className="seg" style={{ marginBottom: 6 }}>
            {(['all', 'video', 'image', 'audio'] as const).map((k) => (
              <button key={k} className={filterKind === k ? 'on' : ''} onClick={() => setFilterKind(k)}>{k === 'all' ? 'All' : k[0].toUpperCase() + k.slice(1)}</button>
            ))}
          </div>
          {media.length > 3 && <SearchBox value={q} onChange={setQ} label="Filter imported media" />}
        </div>
      )}
      {shown.length === 0 && <div className="muted">Nothing imported yet.</div>}
      <div className="grid2">{shown.map((a) => <MediaTile key={a.id} a={a} />)}</div>
      {!kind && (
        <>
          <div className="cat">Color boards & backdrops</div>
          <div className="row" style={{ marginBottom: 8 }}>
            <input type="color" aria-label="Custom board color" value={matteColor} onChange={(e) => setMatteColor(e.target.value)} />
            <button className="btn" style={{ flex: 1 }} onClick={() => addStockBoard(`Color ${matteColor.toUpperCase()}`, (g, w, h) => { g.fillStyle = matteColor; g.fillRect(0, 0, w, h); })}>
              <Icon name="plus" size={14} /> Add solid color board
            </button>
          </div>
          <div className="grid2">
            {STOCK_BOARDS.map((b) => (
              <button key={b.id} className="tile" onClick={() => addStockBoard(b.name, b.draw)} title={`Add ${b.name} backdrop`}>
                <div className="swatch" style={{ background: b.bg }} />
                <div className="cap">{b.name}</div>
              </button>
            ))}
          </div>
        </>
      )}
    </>
  );
}

// Synthesised locally, so the app ships with no third-party audio.
const SOUNDS: { id: string; name: string; dur: number; build: (c: OfflineAudioContext) => void }[] = [
  { id: 'pop', name: 'Pop', dur: 0.25, build: (c) => tone(c, 'sine', 700, 180, 0.2) },
  { id: 'ding', name: 'Ding', dur: 1.2, build: (c) => { tone(c, 'sine', 1320, 1320, 1.1); tone(c, 'sine', 2640, 2640, 0.5, 0.25); } },
  { id: 'whoosh', name: 'Whoosh', dur: 1, build: (c) => noise(c, 300, 5000, 1) },
  { id: 'riser', name: 'Riser', dur: 3, build: (c) => { tone(c, 'sawtooth', 120, 1500, 2.9, 0.18); noise(c, 800, 9000, 3); } },
  { id: 'boom', name: 'Boom', dur: 1.6, build: (c) => { tone(c, 'sine', 110, 32, 1.5, 0.9); noise(c, 2000, 80, 0.5); } },
  { id: 'click', name: 'Click', dur: 0.08, build: (c) => tone(c, 'square', 2200, 1000, 0.05, 0.4) },
  { id: 'coin', name: 'Coin', dur: 0.5, build: (c) => { tone(c, 'square', 988, 988, 0.08, 0.22); tone(c, 'square', 1319, 1319, 0.4, 0.22, 0.08); } },
  { id: 'laser', name: 'Laser', dur: 0.4, build: (c) => tone(c, 'sawtooth', 1800, 120, 0.35, 0.3) },
  { id: 'chime', name: 'Success', dur: 1.2, build: (c) => { tone(c, 'sine', 880, 880, 0.9, 0.4); tone(c, 'sine', 1109, 1109, 0.9, 0.35, 0.12); tone(c, 'sine', 1319, 1319, 1, 0.35, 0.24); } },
  { id: 'error', name: 'Error', dur: 0.45, build: (c) => { tone(c, 'square', 200, 180, 0.15, 0.3); tone(c, 'square', 200, 170, 0.2, 0.3, 0.2); } },
  { id: 'heartbeat', name: 'Heartbeat', dur: 1.6, build: (c) => { for (const at of [0, 0.22, 0.8, 1.02]) tone(c, 'sine', 70, 38, 0.18, 0.9, at); } },
  { id: 'shutter', name: 'Camera', dur: 0.3, build: (c) => { noise(c, 5000, 2500, 0.05, 0, 0.7); noise(c, 3500, 1500, 0.08, 0.1, 0.6); } },
  { id: 'typing', name: 'Typing', dur: 1.6, build: (c) => { for (let i = 0; i < 12; i++) tone(c, 'square', 1800 + (i % 3) * 300, 700, 0.03, 0.25, i * 0.12 + (i % 4) * 0.02); } },
  { id: 'glitchsfx', name: 'Glitch', dur: 0.8, build: (c) => { for (let i = 0; i < 10; i++) tone(c, 'square', 200 + ((i * 7919) % 1800), 120 + ((i * 104729) % 900), 0.05, 0.25, i * 0.075); } },
  { id: 'drumroll', name: 'Drum roll', dur: 2.2, build: (c) => { for (let i = 0; i < 40; i++) noise(c, 180, 260, 0.06, i * 0.05, 0.15 + (i / 40) * 0.5); tone(c, 'sine', 90, 40, 0.5, 0.9, 2); } },
  { id: 'swipe', name: 'Swipe', dur: 0.4, build: (c) => noise(c, 6000, 800, 0.35) },
  { id: 'bell', name: 'Bell', dur: 2.2, build: (c) => { tone(c, 'sine', 660, 660, 2.1, 0.45); tone(c, 'sine', 1320, 1320, 1.2, 0.18); tone(c, 'sine', 1980, 1980, 0.6, 0.08); } },
  { id: 'bubble', name: 'Bubble', dur: 0.15, build: (c) => tone(c, 'sine', 300, 1100, 0.1, 0.5) },
  { id: 'powerup', name: 'Power up', dur: 0.7, build: (c) => { [330, 440, 554, 659, 880].forEach((f, i) => tone(c, 'triangle', f, f * 1.05, 0.14, 0.35, i * 0.1)); } },
  { id: 'powerdown', name: 'Power down', dur: 0.8, build: (c) => { [880, 659, 523, 392, 261].forEach((f, i) => tone(c, 'sawtooth', f, f * 0.85, 0.16, 0.25, i * 0.12)); } },
  { id: 'subdrop', name: 'Sub drop', dur: 2.0, build: (c) => { tone(c, 'sine', 130, 26, 1.9, 0.85); tone(c, 'triangle', 65, 20, 1.5, 0.35); } },
  { id: 'vinyl', name: 'Record stop', dur: 0.65, build: (c) => { tone(c, 'sawtooth', 620, 45, 0.6, 0.3); noise(c, 2400, 200, 0.55, 0, 0.35); } },
  { id: 'scifi', name: 'Sci-Fi ping', dur: 1.4, build: (c) => { tone(c, 'sine', 1760, 880, 0.25, 0.4); tone(c, 'sine', 1760, 1760, 1.1, 0.25, 0.22); } },
  { id: 'applause', name: 'Clap burst', dur: 1.5, build: (c) => { for (let i = 0; i < 22; i++) noise(c, 1200 + (i % 5) * 300, 900, 0.09, i * 0.055, 0.3); } },
];

const MUSIC_LOOPS: { id: string; name: string; dur: number; build: (c: OfflineAudioContext) => void }[] = [
  {
    id: 'bgm-lofi', name: 'Lo-Fi Chill Beat', dur: 8,
    build: (c) => {
      const chords = [[261.6, 329.6, 392.0, 493.9], [220.0, 261.6, 329.6, 392.0], [174.6, 220.0, 261.6, 349.2], [196.0, 246.9, 293.7, 392.0]];
      chords.forEach((ch, bar) => ch.forEach((f) => tone(c, 'triangle', f, f * 0.998, 1.95, 0.09, bar * 2)));
      for (let i = 0; i < 16; i++) {
        const t = i * 0.5;
        if (i % 2 === 0) tone(c, 'sine', 110, 36, 0.22, 0.45, t);
        else noise(c, 2200, 900, 0.12, t, 0.22);
        noise(c, 7000, 5000, 0.04, t + 0.25, 0.1);
      }
    },
  },
  {
    id: 'bgm-synthwave', name: 'Synthwave Pulse', dur: 8,
    build: (c) => {
      const roots = [110, 87.3, 130.8, 98];
      for (let i = 0; i < 32; i++) {
        const root = roots[Math.floor(i / 8)];
        tone(c, 'sawtooth', root, root, 0.2, 0.14, i * 0.25);
        tone(c, 'triangle', root * (i % 2 ? 2 : 3), root * 2, 0.18, 0.08, i * 0.25);
      }
      for (let i = 0; i < 16; i++) {
        if (i % 2 === 0) tone(c, 'sine', 130, 38, 0.2, 0.45, i * 0.5);
        else noise(c, 1800, 600, 0.15, i * 0.5, 0.25);
      }
    },
  },
  {
    id: 'bgm-ambient', name: 'Ambient Pad', dur: 8,
    build: (c) => {
      const notes = [[220, 329.6, 440, 659.3], [196, 293.7, 392, 587.3]];
      notes.forEach((ch, idx) => ch.forEach((f) => {
        tone(c, 'sine', f, f * 1.002, 3.9, 0.12, idx * 4);
        tone(c, 'triangle', f * 0.5, f * 0.5, 3.9, 0.08, idx * 4);
      }));
    },
  },
  {
    id: 'bgm-upbeat', name: 'Upbeat Groove', dur: 8,
    build: (c) => {
      const melody = [523.3, 659.3, 784.0, 659.3, 587.3, 659.3, 523.3, 392.0];
      for (let i = 0; i < 16; i++) {
        const f = melody[i % melody.length];
        tone(c, 'triangle', f, f, 0.35, 0.16, i * 0.5);
        tone(c, 'sine', f * 0.25, f * 0.25, 0.4, 0.2, i * 0.5);
        if (i % 2 === 0) tone(c, 'sine', 120, 42, 0.18, 0.4, i * 0.5);
        noise(c, 6000, 4000, 0.05, i * 0.5 + 0.25, 0.12);
      }
    },
  },
];

function tone(c: OfflineAudioContext, type: OscillatorType, f0: number, f1: number, dur: number, level = 0.6, at = 0) {
  const o = c.createOscillator(), g = c.createGain();
  o.type = type;
  o.frequency.setValueAtTime(f0, at);
  o.frequency.exponentialRampToValueAtTime(Math.max(1, f1), at + dur);
  g.gain.setValueAtTime(level, at);
  g.gain.exponentialRampToValueAtTime(0.0008, at + dur);
  o.connect(g); g.connect(c.destination);
  o.start(at); o.stop(at + dur);
}

function noise(c: OfflineAudioContext, f0: number, f1: number, dur: number, at = 0, level = 0.5) {
  const b = c.createBuffer(1, Math.max(1, Math.floor(c.sampleRate * dur)), c.sampleRate);
  const d = b.getChannelData(0);
  for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  const s = c.createBufferSource(), f = c.createBiquadFilter(), g = c.createGain();
  s.buffer = b;
  f.type = 'bandpass'; f.Q.value = 1.2;
  f.frequency.setValueAtTime(f0, at);
  f.frequency.exponentialRampToValueAtTime(f1, at + dur);
  g.gain.setValueAtTime(0.001, at);
  g.gain.exponentialRampToValueAtTime(level, at + dur * 0.7);
  g.gain.exponentialRampToValueAtTime(0.001, at + dur);
  s.connect(f); f.connect(g); g.connect(c.destination);
  s.start(at);
}

async function fileToProject(file: File, displayName?: string) {
  // Desktop: persist to the recordings folder so the project can reopen it later.
  const d = window.floraleaf;
  let asset: MediaAsset | null;
  if (d) {
    const saved = await d.saveRecording(file.name, await file.arrayBuffer());
    asset = await probe({ name: file.name, type: file.type }, saved.url, saved.path);
    if (asset) buildPeaks(asset).then(() => window.dispatchEvent(new Event('fl-media'))).catch(() => {});
  } else asset = await assetFromFile(file);
  if (!asset) throw new Error('Could not read the recording');
  const a = asset;
  if (displayName) a.name = displayName;
  update((p) => { p.media.push(a); });
  return a;
}

async function addSound(s: (typeof SOUNDS)[number]) {
  // Reuse a sound already in the project rather than writing another copy to disk.
  const existing = getState().project.media.find((m) => m.kind === 'audio' && m.name === s.name && !m.missing);
  if (existing) { addMediaToTimeline(existing, transport.time); return; }
  const ctx = new OfflineAudioContext(2, Math.floor(48000 * s.dur), 48000);
  s.build(ctx);
  const wav = encodeWav(await ctx.startRendering());
  const asset = await fileToProject(new File([wav], `${s.name}-${uid('sfx')}.wav`, { type: 'audio/wav' }), s.name);
  addMediaToTimeline(asset, transport.time);
}

/** Text to speech with the voices installed in Windows. */
function SpeechMaker() {
  const [voices, setVoices] = useState<{ name: string; culture: string; gender: string }[]>([]);
  const [voice, setVoice] = useState('');
  const [text, setText] = useState('');
  const [rate, setRate] = useState(0);
  const [error, setError] = useState('');
  useEffect(() => {
    if (!window.floraleaf) { setError('Text to speech needs the FloraLeaf desktop app.'); return; }
    listVoices().then((v) => { setVoices(v); setVoice((cur) => cur || v[0]?.name || ''); if (!v.length) setError('No Windows voices are installed.'); }).catch((e) => setError(e.message));
  }, []);
  const speak = () => withBusy('Creating speech', async () => {
    const id = await textToSpeech(text, voice, rate, transport.time);
    setState({ selection: [id] });
    toast('Speech added at the playhead');
  });
  return (
    <div className="fx-item">
      <div className="row" style={{ marginBottom: 6 }}><Icon name="speak" size={16} /><strong>Text to speech</strong></div>
      <textarea aria-label="Text to speak" placeholder="Type what the voice should say" value={text} onChange={(e) => setText(e.target.value)} />
      <Row label="Voice">
        <select aria-label="Voice" value={voice} onChange={(e) => setVoice(e.target.value)} disabled={!voices.length}>
          {voices.map((v) => <option key={v.name} value={v.name}>{v.name.replace(/^Microsoft /, '').replace(/ Desktop$/, '')} ({v.culture})</option>)}
        </select>
      </Row>
      <Num label="Speed" min={-10} max={10} step={1} value={rate} onChange={setRate} />
      {error && <div className="muted" style={{ fontSize: 12 }}>{error}</div>}
      <button className="btn primary block" style={{ marginTop: 6 }} onClick={speak} disabled={!text.trim() || !voices.length}>Add speech</button>
      <div className="muted" style={{ fontSize: 11, marginTop: 4 }}>Uses the voices built into Windows. Nothing is sent online.</div>
    </div>
  );
}

function AudioTab() {
  return (
    <>
      <SpeechMaker />
      <div className="cat">Sound effects</div>
      <div className="grid3">{SOUNDS.map((s) => <button key={s.id} className="tile" onClick={() => addSound(s).catch((e) => toast(e.message))}><div className="cap" style={{ padding: 10 }}>{s.name}</div></button>)}</div>
      <div className="cat">Background music loops</div>
      <div className="grid2">{MUSIC_LOOPS.map((m) => <button key={m.id} className="tile" onClick={() => addSound(m).catch((e) => toast(e.message))}><div className="cap" style={{ padding: 10 }}>🎵 {m.name}</div></button>)}</div>
      <div className="cat">Your audio</div>
      <MediaTab kind="audio" />
    </>
  );
}

interface TextPreset {
  name: string; style: Partial<TextStyle>; anim?: Clip['animIn']['kind'];
  /** Words to start with, a loop animation, and the clip's length and height on screen. */
  text?: string; loop?: LoopKind; loopAmount?: number; dur?: number; y?: number;
}

const TEXT_PRESETS: TextPreset[] = [
  { name: 'Plain', style: {} },
  { name: 'Title', style: { size: 140, weight: 800 }, anim: 'fade' },
  { name: 'Outline', style: { color: '#ffffff', strokeColor: '#111111', strokeWidth: 6, size: 110 } },
  { name: 'Leaf', style: { color: '#87AD39', strokeColor: '#ffffff', strokeWidth: 3, size: 120 }, anim: 'bounce' },
  { name: 'Violet', style: { color: '#ffffff', gradient: true, gradientColor: '#A56FFF', size: 130, weight: 800 }, anim: 'zoomIn' },
  { name: 'Label', style: { size: 64, bgColor: '#A56FFF', bgOpacity: 1, color: '#190b33' }, anim: 'slideLeft' },
  { name: 'Lower Third', style: { size: 56, align: 'left', bgColor: '#12242f', bgOpacity: 0.85, color: '#ffffff' }, anim: 'slideRight' },
  { name: 'Neon', style: { color: '#ffffff', shadowColor: '#A56FFF', shadowBlur: 34, size: 120 } },
  { name: 'Shadow', style: { size: 110, shadowColor: '#000000', shadowBlur: 10, shadowX: 6, shadowY: 6 } },
  { name: 'Typewriter', style: { font: 'Consolas', size: 72, weight: 400 }, anim: 'typewriter' },
  { name: 'Serif', style: { font: 'Georgia', italic: true, weight: 400, size: 100 }, anim: 'fade' },
  { name: 'Subtitle', style: { size: 54, weight: 600, bgColor: '#000000', bgOpacity: 0.55, bgPadding: 14 } },
  { name: 'Headline', style: { font: 'Anton', size: 150, weight: 400, uppercase: true, letterSpacing: 4 }, anim: 'lettersRise' },
  { name: 'Cinematic', style: { font: 'Bebas Neue', size: 140, weight: 400, letterSpacing: 24 }, anim: 'lettersFade' },
  { name: '3D Pop', style: { font: 'Bangers', size: 160, weight: 400, color: '#F5C542', strokeColor: '#1b1033', strokeWidth: 5, extrudeDepth: 14, extrudeColor: '#A56FFF' }, anim: 'lettersPop' },
  { name: 'Double Line', style: { font: 'Montserrat', size: 120, weight: 900, color: '#ffffff', strokeColor: '#87AD39', strokeWidth: 5, stroke2Color: '#1b1033', stroke2Width: 5 }, anim: 'zoomIn' },
  { name: 'Retro Sunset', style: { font: 'Righteous', size: 130, weight: 400, color: '#ffb347', gradient: true, gradientColor: '#ff3d7f', strokeColor: '#2a0b45', strokeWidth: 4 }, anim: 'lettersDrop' },
  { name: 'Arcade', style: { font: 'Press Start 2P', size: 64, weight: 400, color: '#87AD39', shadowColor: '#000000', shadowX: 6, shadowY: 6 }, anim: 'typewriter' },
  { name: 'Handwritten', style: { font: 'Caveat', size: 130, weight: 600, color: '#ffffff' }, anim: 'typewriter' },
  { name: 'Elegant', style: { font: 'Great Vibes', size: 140, weight: 400, color: '#f4e7c8', shadowColor: '#000000', shadowBlur: 12 }, anim: 'fade' },
  { name: 'Marker', style: { font: 'Permanent Marker', size: 120, weight: 400, color: '#ffffff', bgColor: '#e5484d', bgOpacity: 1, bgPadding: 20, bgRadius: 4 }, anim: 'stretch' },
  { name: 'Neon Sign', style: { font: 'Monoton', size: 130, weight: 400, color: '#ffd2ff', shadowColor: '#ff3df5', shadowBlur: 40 }, anim: 'scramble' },
  { name: 'Bubble', style: { font: 'Fredoka', size: 140, weight: 700, color: '#A56FFF', strokeColor: '#ffffff', strokeWidth: 10 }, anim: 'bounce' },
  { name: 'Curved', style: { font: 'Poppins', size: 110, weight: 700, curve: 0.5 }, anim: 'lettersWave' },
  { name: 'Tech', style: { font: 'Orbitron', size: 96, weight: 700, color: '#87AD39', letterSpacing: 8 }, anim: 'scramble' },
  { name: 'Stamp', style: { font: 'Black Ops One', size: 120, weight: 400, color: '#e5484d', uppercase: true }, anim: 'zoomOut' },
  { name: 'Gold', style: { font: 'Playfair Display', size: 130, weight: 800, color: '#fff3b0', gradient: true, gradientColor: '#c8922a', strokeColor: '#5a3d0a', strokeWidth: 2, shadowColor: '#000000', shadowBlur: 14 }, anim: 'lettersGlow', loop: 'shine' },
  { name: 'Chrome', style: { font: 'Orbitron', size: 120, weight: 900, color: '#ffffff', gradient: true, gradientColor: '#5c6b77', strokeColor: '#1d2329', strokeWidth: 3 }, anim: 'lettersSlide', loop: 'shine' },
  { name: 'Fire', style: { font: 'Bangers', size: 160, weight: 400, color: '#ffe066', gradient: true, gradientColor: '#ff3d00', shadowColor: '#ff6a00', shadowBlur: 30 }, anim: 'lettersShake', loop: 'glowPulse' },
  { name: 'Ice', style: { font: 'Montserrat', size: 120, weight: 900, color: '#e6fbff', gradient: true, gradientColor: '#58c7ff', strokeColor: '#0b3954', strokeWidth: 3 }, anim: 'lettersBlur' },
  { name: 'Hollow', text: 'HOLLOW', style: { font: 'Anton', size: 170, weight: 400, color: '#ffffff', hollow: true, letterSpacing: 6 }, anim: 'lettersSqueeze' },
  { name: 'Karaoke', text: 'Sing along with every word', style: { size: 70, weight: 800, color: '#ffffff', strokeColor: '#000000', strokeWidth: 4, highlightColor: '#F5C542' }, loop: 'karaoke', dur: 4 },
  { name: 'Speech', text: 'Hello there!', style: { font: 'Fredoka', size: 76, weight: 600, color: '#1b1033', bgShape: 'bubble', bgColor: '#ffffff', bgOpacity: 1, bgPadding: 30 }, anim: 'boom' },
  { name: 'Highlighter', text: 'Important bit', style: { font: 'Permanent Marker', size: 96, weight: 400, color: '#111111', bgShape: 'highlight', bgColor: '#F5C542', bgOpacity: 0.95 }, anim: 'wipeIn' },
  { name: 'Pill Tag', text: '#trending', style: { font: 'Poppins', size: 60, weight: 700, color: '#0c1a26', bgShape: 'pill', bgColor: '#87AD39', bgOpacity: 1, bgPadding: 22 }, anim: 'expand' },
  { name: 'Banner', text: 'GRAND OPENING', style: { font: 'Oswald', size: 74, weight: 700, color: '#ffffff', uppercase: true, bgShape: 'banner', bgColor: '#e5484d', bgOpacity: 1, bgPadding: 20 }, anim: 'wipeIn' },
  { name: 'Breaking', text: 'BREAKING NEWS', style: { font: 'Oswald', size: 62, weight: 700, color: '#ffffff', uppercase: true, bgShape: 'slant', bgColor: '#e5484d', bgOpacity: 1, align: 'left' }, anim: 'slideRight', y: 0.33 },
  { name: 'Arrow', text: 'Look here', style: { font: 'Montserrat', size: 58, weight: 700, color: '#ffffff', bgShape: 'arrow', bgColor: '#A56FFF', bgOpacity: 1 }, anim: 'slideRight' },
  { name: 'Glitch', text: 'GLITCH', style: { font: 'Orbitron', size: 130, weight: 800, color: '#ffffff', shadowColor: '#ff00e6', shadowX: 5, shadowY: 0, shadowBlur: 0, stroke2Color: '#00e5ff', stroke2Width: 0 }, anim: 'glitchIn', loop: 'neonFlicker' },
  { name: 'Vapor', text: 'VAPOR', style: { font: 'Righteous', size: 150, weight: 400, color: '#ff71ce', gradient: true, gradientColor: '#01cdfe', gradientAngle: 0, extrudeColor: '#b967ff', extrudeDepth: 10 }, anim: 'lettersElastic' },
  { name: 'Comic', text: 'KAPOW!', style: { font: 'Bangers', size: 170, weight: 400, color: '#F5C542', strokeColor: '#000000', strokeWidth: 8, extrudeColor: '#000000', extrudeDepth: 8, curve: 0.2 }, anim: 'wordPop', loop: 'jelly' },
  { name: 'Minimal', text: 'minimal', style: { font: 'Inter', size: 72, weight: 300, letterSpacing: 30, color: '#ffffff' }, anim: 'lettersRandom' },
  { name: 'Credits', text: 'Directed by\nYour Name\n\nMusic by\nSomeone Great\n\nThanks for watching', style: { font: 'Playfair Display', size: 56, weight: 500, lineHeight: 1.6, color: '#ffffff' }, loop: 'credits', dur: 8, loopAmount: 0.4 },
  { name: 'Ticker', text: '• Latest update  • More news here  • Stay tuned', style: { font: 'Inter', size: 46, weight: 600, color: '#ffffff', bgColor: '#12242f', bgOpacity: 0.85, bgPadding: 12, bgRadius: 0 }, loop: 'marquee', dur: 8, y: 0.42 },
  { name: 'Love', text: 'Forever', style: { font: 'Great Vibes', size: 150, weight: 400, color: '#ff8fb1', shadowColor: '#ff3d7f', shadowBlur: 22 }, anim: 'lettersGlow', loop: 'breathe' },
  { name: 'Game Over', text: 'GAME OVER', style: { font: 'Press Start 2P', size: 70, weight: 400, color: '#e5484d', strokeColor: '#ffffff', strokeWidth: 3 }, anim: 'lettersFlash', loop: 'blink', loopAmount: 0.3 },
  { name: 'Loading', text: 'loading...', style: { font: 'Consolas', size: 64, weight: 400, color: '#87AD39' }, loop: 'typeLoop' },
  { name: 'Badge', text: 'NEW', style: { font: 'Anton', size: 90, weight: 400, color: '#0c1a26', bgShape: 'circle', bgColor: '#87AD39', bgOpacity: 1, bgPadding: 30 }, anim: 'elastic', loop: 'pulse' },
  { name: 'Cinema Sub', text: '“I knew this moment would come.”', style: { font: 'Arial', italic: true, size: 52, weight: 700, color: '#ffd166', strokeColor: '#000000', strokeWidth: 4, shadowColor: '#000000', shadowBlur: 8 }, anim: 'fade', y: 0.36 },
  { name: 'Podcast Host', text: '@host_handle', style: { font: 'Poppins', size: 52, weight: 700, color: '#ffffff', bgShape: 'pill', bgColor: '#190b33', bgOpacity: 0.9, bgPadding: 18 }, anim: 'slideRight', y: 0.32 },
  { name: 'Cyber Alert', text: 'SYSTEM ONLINE', style: { font: 'Orbitron', size: 84, weight: 800, color: '#35c7c7', strokeColor: '#0b1820', strokeWidth: 4, shadowColor: '#35c7c7', shadowBlur: 24 }, anim: 'scramble', loop: 'glowPulse' },
  { name: 'Luxury Serif', text: 'COLLECTION', style: { font: 'Cinzel', size: 110, weight: 700, letterSpacing: 18, color: '#f4e7c8', shadowColor: '#000000', shadowBlur: 16 }, anim: 'lettersFade' },
];

function addText(preset: (typeof TEXT_PRESETS)[number]) {
  const letters = preset.anim === 'typewriter' || preset.anim === 'scramble' || !!(preset.anim && LETTER_ANIMS.has(preset.anim));
  addClipOfType('text', {
    name: 'Text', text: { ...defaultText(preset.text ?? (preset.name === 'Plain' ? 'Your text' : preset.name)), ...preset.style },
    y: preset.y ?? (preset.name === 'Lower Third' ? 0.34 : 0),
    animIn: { kind: preset.anim ?? 'none', duration: letters ? 1.2 : 0.5 },
    animLoop: { kind: preset.loop ?? 'none', speed: 1, amount: preset.loopAmount ?? 0.6 },
  }, preset.dur ?? 5);
}

function TextTab() {
  const [q, setQ] = useState('');
  const apply = (family: string) => {
    const { project, selection } = getState();
    const ids = project.clips.filter((c) => selection.includes(c.id) && c.type === 'text').map((c) => c.id);
    if (!ids.length) { toast('Select a text clip to use this font'); return; }
    update((p) => { for (const c of p.clips) if (ids.includes(c.id) && c.text) c.text.font = family; });
  };
  const filtered = TEXT_PRESETS.filter((p) => matches(q, p.name, p.style.font ?? ''));
  return (
    <>
      <SearchBox value={q} onChange={setQ} label={`Search ${TEXT_PRESETS.length} text styles`} />
      <div className="grid2">{filtered.map((p) => (
        <button key={p.name} className="tile" onClick={() => addText(p)} title={p.loop && p.loop !== 'none' ? `${p.name}, with a ${p.loop} loop` : p.name}>
          <div className="swatch" style={{ background: '#0b1820' }}>
            <span className="text-sample" style={{
              fontFamily: p.style.font ? `"${p.style.font}"` : undefined, fontWeight: p.style.weight ?? 700, fontStyle: p.style.italic ? 'italic' : undefined,
              color: p.style.hollow ? 'transparent' : p.style.color ?? '#fff',
              backgroundColor: p.style.bgOpacity ? p.style.bgColor : undefined,
              backgroundImage: p.style.gradient && !p.style.bgOpacity ? `linear-gradient(${(p.style.gradientAngle ?? 90) + 90}deg, ${p.style.color}, ${p.style.gradientColor})` : undefined,
              WebkitBackgroundClip: p.style.gradient && !p.style.bgOpacity ? 'text' : undefined,
              WebkitTextStroke: p.style.hollow ? `1px ${p.style.color}` : p.style.strokeWidth ? `1px ${p.style.strokeColor}` : undefined,
              textShadow: p.style.shadowBlur ? `0 0 ${p.style.shadowBlur / 3}px ${p.style.shadowColor}` : undefined,
              borderRadius: p.style.bgShape === 'pill' || p.style.bgShape === 'circle' ? 999 : p.style.bgOpacity ? 4 : undefined,
              transform: p.style.bgShape === 'slant' ? 'skewX(-12deg)' : undefined,
            }}>Aa</span>
          </div>
          <div className="cap">{p.name}</div>
        </button>
      ))}</div>
      <div className="cat">My fonts</div>
      <FontLibrary onPick={apply} compact />
    </>
  );
}

function StickerThumb({ id }: { id: string }) {
  const ref = useRef<HTMLCanvasElement | null>(null);
  return <canvas width={72} height={72} style={{ width: 44, height: 44 }} ref={(c) => {
    if (c && ref.current !== c) { ref.current = c; c.getContext('2d')!.drawImage(renderSticker(id), 0, 0, 72, 72); }
  }} />;
}

/** Put an image on an overlay track at the playhead, sized like a sticker. */
function addImageOverlay(asset: MediaAsset) {
  let id = '';
  update((p) => {
    if (!p.media.some((m) => m.id === asset.id)) p.media.push(asset);
    const start = transport.time;
    const track = trackWithRoom(p, 'video', start, 5, true);
    const clip = makeClip('image', track.id, start, 5, { mediaId: asset.id, name: asset.name, srcDur: 5, scale: 0.35 });
    id = clip.id;
    p.clips.push(clip);
  });
  setState({ selection: [id] });
}

/** Stickers the user imported, kept in FloraLeaf's own folder and shared by every project. */
function MyStickers() {
  const [list, setList] = useState<LibraryFile[]>([]);
  const input = useRef<HTMLInputElement>(null);
  const d = window.floraleaf;
  const refresh = () => { d?.listStickers().then(setList).catch(console.warn); };
  useEffect(refresh, []);
  const importFiles = async (files: File[]) => {
    for (const f of files) {
      try {
        if (d) { const path = await d.pathForFile(f); if (path) await d.importSticker(path); }
        else { const a = await assetFromFile(f); if (a) addImageOverlay(a); }
      } catch (e) { toast(`Could not add ${f.name}: ${(e as Error).message}`); }
    }
    refresh();
  };
  const use = async (s: LibraryFile) => {
    const existing = getState().project.media.find((m) => m.path === s.path && !m.missing);
    if (existing) { addImageOverlay(existing); return; }
    const asset = await probe({ name: s.name + s.path.slice(s.path.lastIndexOf('.')), type: '' }, s.url, s.path);
    if (asset) { asset.name = s.name; addImageOverlay(asset); }
  };
  const remove = async (s: LibraryFile) => {
    if (!await askConfirm(`Remove "${s.name}" from your stickers? Projects that use it keep a link to the file until you remove it here.`, 'Remove sticker')) return;
    await d?.removeSticker(s.path);
    refresh();
  };
  return (
    <>
      <div className="row" style={{ marginBottom: 6 }}>
        <button className="btn" onClick={() => input.current?.click()}><Icon name="upload" size={15} /> Import stickers</button>
        <span className="muted" style={{ fontSize: 11 }}>PNG, GIF, WebP or SVG</span>
      </div>
      <input ref={input} type="file" hidden multiple accept=".png,.jpg,.jpeg,.webp,.gif,.svg,.bmp" onChange={(e) => { importFiles([...(e.target.files ?? [])]); e.target.value = ''; }} />
      {list.length > 0 && <div className="grid4">{list.map((s) => (
        <div key={s.path} className="tile user-sticker" role="button" tabIndex={0} title={`${s.name}. Click to add.`} onClick={() => use(s).catch((e) => toast(e.message))}
          onKeyDown={(e) => { if (e.key === 'Enter') use(s); }}>
          <div className="swatch" style={{ aspectRatio: '1', backgroundImage: `url("${s.url}")`, backgroundSize: 'contain', backgroundRepeat: 'no-repeat', backgroundPosition: 'center' }} />
          <span className="del" role="button" aria-label={`Remove ${s.name}`} onClick={(e) => { e.stopPropagation(); remove(s); }}>✕</span>
        </div>
      ))}</div>}
    </>
  );
}

function SearchBox({ value, onChange, label }: { value: string; onChange: (v: string) => void; label: string }) {
  return <div className="search block"><Icon name="search" size={14} /><input type="text" aria-label={label} placeholder={label} value={value} onChange={(e) => onChange(e.target.value)} /></div>;
}

const matches = (q: string, ...fields: string[]) => !q || fields.some((f) => f.toLowerCase().includes(q.trim().toLowerCase()));

function StickersTab() {
  const [q, setQ] = useState('');
  const list = STICKERS.filter((s) => matches(q, s.name, s.category));
  return (
    <>
      <SearchBox value={q} onChange={setQ} label="Search stickers" />
      {!q && <><div className="cat">My stickers</div><MyStickers /></>}
      {q && !list.length && <div className="muted" style={{ marginTop: 8 }}>No sticker matches "{q}".</div>}
      {groupBy(list).map(([cat, items]) => (
        <div key={cat}>
          <div className="cat">{cat}</div>
          <div className="grid4">{items.map((s) => (
            <button key={s.id} className="tile" title={s.name} aria-label={`Add sticker ${s.name}`} onClick={() => addClipOfType('sticker', { sticker: s.id, name: s.name, scale: 0.35 })}>
              <div className="swatch" style={{ aspectRatio: '1' }}><StickerThumb id={s.id} /></div>
            </button>
          ))}</div>
        </div>
      ))}
    </>
  );
}

function selectedVisual() {
  const { project, selection } = getState();
  return project.clips.find((c) => c.id === selection[0] && ['video', 'image', 'text', 'sticker', 'motion'].includes(c.type));
}

function EffectsTab() {
  const [q, setQ] = useState('');
  const add = (id: string, name: string) => {
    const def = EFFECTS.find((e) => e.id === id)!;
    const inst = { id: uid('fx'), effectId: id, params: effectDefaults(def), enabled: true };
    const target = selectedVisual();
    if (target) {
      update((p) => { p.clips.find((c) => c.id === target.id)!.effects.push(inst); });
      toast(`${name} added to ${target.name}`);
    } else addClipOfType('effect', { name, effects: [inst] }, 3);
  };
  return (
    <>
      <div className="muted" style={{ fontSize: 12 }}>Select a clip to apply an effect to it. With nothing selected, the effect goes on its own track and affects everything below it.</div>
      <button className="btn block" style={{ margin: '8px 0' }} onClick={() => addClipOfType('adjust', { name: 'Adjustment layer' }, 5)}><Icon name="plus" size={15} /> Adjustment layer</button>
      <SearchBox value={q} onChange={setQ} label={`Search ${EFFECTS.length} effects`} />
      {groupBy(EFFECTS.filter((e) => matches(q, e.name, e.category))).map(([cat, list]) => (
        <div key={cat}>
          <div className="cat">{cat}</div>
          <div className="grid2">{list.map((e) => <button key={e.id} className="tile" onClick={() => add(e.id, e.name)}><div className="cap" style={{ padding: 9 }}>{e.name}</div></button>)}</div>
        </div>
      ))}
    </>
  );
}

/** Put a transition on the cut nearest the playhead, on the selected clip's track or the main track. */
function applyTransition(type: string) {
  const { project, selection } = getState();
  const sel = project.clips.find((c) => c.id === selection[0]);
  const trackIds = sel ? [sel.trackId] : project.tracks.filter((t) => t.kind === 'video').map((t) => t.id);
  let best: Clip | null = null, dist = Infinity;
  for (const id of trackIds) {
    const cs = trackClips(project, id);
    cs.forEach((c, i) => {
      const n = cs[i + 1];
      if (!n || Math.abs(clipEnd(c) - n.start) > 0.01) return;
      const d = sel ? (c.id === sel.id ? -1 : n.id === sel.id ? 0 : Infinity) : Math.abs(clipEnd(c) - transport.time);
      if (d < dist) { dist = d; best = c; }
    });
  }
  if (!best) { toast('A transition needs two clips touching on the same track'); return; }
  const id = (best as Clip).id;
  update((p) => {
    const c = p.clips.find((x) => x.id === id)!;
    c.transition = { type, duration: c.transition?.duration ?? 1 };
  });
  setState({ selection: [id] });
}

/** Put the same transition on every cut of the main track, like an "apply to all" button. */
function transitionAll(type: string) {
  const { project } = getState();
  const main = project.tracks.filter((t) => t.kind === 'video').at(-1);
  if (!main) return;
  const cs = trackClips(project, main.id);
  const ids = cs.filter((c, i) => cs[i + 1] && Math.abs(clipEnd(c) - cs[i + 1].start) < 0.01).map((c) => c.id);
  if (!ids.length) { toast('The main track needs two or more clips touching'); return; }
  update((p) => { for (const c of p.clips) if (ids.includes(c.id)) c.transition = { type, duration: c.transition?.duration ?? 0.8 }; });
  toast(`Added to ${ids.length} cut${ids.length > 1 ? 's' : ''}`);
}

function TransitionsTab() {
  const [q, setQ] = useState('');
  const sel = useStore((s) => s.project.clips.find((c) => c.id === s.selection[0])?.transition?.type);
  return (
    <>
      <div className="muted" style={{ fontSize: 12, marginBottom: 8 }}>Applies to the selected clip's cut, or to the cut nearest the playhead.</div>
      {sel && <button className="btn block" style={{ marginBottom: 8 }} onClick={() => transitionAll(sel)}>Use this transition on every cut</button>}
      <SearchBox value={q} onChange={setQ} label={`Search ${TRANSITIONS.length} transitions`} />
      {groupBy(TRANSITIONS.filter((t) => matches(q, t.name, t.category))).map(([cat, list]) => (
        <div key={cat}>
          <div className="cat">{cat}</div>
          <div className="grid2">{list.map((t) => <button key={t.id} className="tile" onClick={() => applyTransition(t.id)}><div className="cap" style={{ padding: 9 }}>{t.name}</div></button>)}</div>
        </div>
      ))}
    </>
  );
}

function FiltersTab() {
  const apply = (id: string, name: string) => {
    const target = selectedVisual();
    if (target) update((p) => { const c = p.clips.find((x) => x.id === target.id)!; c.filterId = c.filterId === id ? '' : id; });
    else addClipOfType('filter', { name, filterId: id }, 5);
  };
  const current = useStore((s) => s.project.clips.find((c) => c.id === s.selection[0])?.filterId);
  const [q, setQ] = useState('');
  return <><SearchBox value={q} onChange={setQ} label={`Search ${FILTERS.length} filters`} />{groupBy(FILTERS.filter((f) => matches(q, f.name, f.category))).map(([cat, list]) => (
    <div key={cat}>
      <div className="cat">{cat}</div>
      <div className="grid2">{list.map((f) => <button key={f.id} className={`tile${current === f.id ? ' on' : ''}`} aria-pressed={current === f.id} onClick={() => apply(f.id, f.name)}><div className="cap" style={{ padding: 9 }}>{f.name}</div></button>)}</div>
    </div>
  ))}</>;
}

const CAPTION = 'Caption';
const captionStyle = (text: string): TextStyle => ({ ...defaultText(text), size: 54, weight: 600, bgColor: '#000000', bgOpacity: 0.55, bgPadding: 14 });

const addCue = (start: number, end: number, text: string) => (p: Parameters<Parameters<typeof update>[0]>[0]) => {
  const track = trackWithRoom(p, 'text', start, end - start);
  p.clips.push(makeClip('text', track.id, start, end - start, { name: CAPTION, y: 0.38, text: captionStyle(text) }));
};

/** Transcribe clips with the offline Windows recogniser and add the result as caption clips. */
export async function runAutoCaptions(culture: string) {
  const { project, selection } = getState();
  const sel = project.clips.filter((c) => selection.includes(c.id) && (c.type === 'video' || c.type === 'audio'));
  const main = project.tracks.filter((t) => t.kind === 'video').at(-1);
  const targets = sel.length ? sel : project.clips.filter((c) => c.trackId === main?.id && c.type === 'video');
  if (!targets.length) { toast('Select a clip with speech, or put one on the main track'); return; }
  const all: { start: number; end: number; text: string }[] = [];
  for (const [i, clip] of targets.entries()) {
    const cues = await autoCaptions(clip, culture, (p) => setState({ busy: `Listening to clip ${i + 1} of ${targets.length}: ${Math.round(p * 100)}%` }));
    all.push(...cues);
  }
  if (!all.length) { toast('No speech was recognised'); return; }
  update((p) => { for (const c of all) addCue(c.start, Math.max(c.end, c.start + 0.6), c.text)(p); });
  toast(`Added ${all.length} captions. Check them against the audio, then fix any wrong words.`);
}

function AutoCaptions() {
  const [langs, setLangs] = useState<{ name: string; culture: string }[]>([]);
  const [lang, setLang] = useState('');
  const [error, setError] = useState('');
  useEffect(() => {
    if (!window.floraleaf) { setError('Auto captions need the FloraLeaf desktop app.'); return; }
    listRecognizers().then((r) => { setLangs(r); setLang(r[0]?.culture ?? ''); if (!r.length) setError('Windows has no offline speech recogniser installed.'); }).catch((e) => setError(e.message));
  }, []);
  return (
    <div className="fx-item" style={{ marginBottom: 10 }}>
      <div className="row" style={{ marginBottom: 6 }}><Icon name="wand" size={16} /><strong>Auto captions</strong></div>
      <Row label="Language">
        <select aria-label="Caption language" value={lang} onChange={(e) => setLang(e.target.value)} disabled={!langs.length}>
          {langs.map((l) => <option key={l.culture} value={l.culture}>{l.culture}</option>)}
        </select>
      </Row>
      <button className="btn primary block" style={{ marginTop: 6 }} disabled={!lang} onClick={() => withBusy('Creating captions', () => runAutoCaptions(lang))}>Generate from speech</button>
      <div className="muted" style={{ fontSize: 11, marginTop: 4 }}>{error || 'Uses the speech recogniser built into Windows, on this computer. Works on the selected clips, or the whole main track.'}</div>
    </div>
  );
}

function CaptionsTab() {
  const clips = useStore((s) => s.project.clips);
  const sel = useStore((s) => s.selection);
  const [q, setQ] = useState('');
  const cues = clips.filter((c) => c.type === 'text' && c.name === CAPTION).sort((a, b) => a.start - b.start);
  const shown = cues.filter((c) => !q.trim() || (c.text?.text ?? '').toLowerCase().includes(q.trim().toLowerCase()));
  const input = useRef<HTMLInputElement>(null);

  const importSrt = async (file: File) => {
    const list = parseSrt(await file.text());
    update((p) => { for (const c of list) addCue(c.start, c.end, c.text)(p); });
    toast(`Imported ${list.length} captions`);
  };

  const exportSrt = async () => {
    const text = toSrt(cues.map((c) => ({ start: c.start, end: clipEnd(c), text: c.text?.text ?? '' })));
    const d = window.floraleaf;
    const name = `${safeName(getState().project.name)}.srt`;
    if (d) {
      const path = await d.saveDialog(name, 'srt');
      if (path) await d.writeFile(path, new TextEncoder().encode(text).buffer as ArrayBuffer);
    } else downloadBytes(text, name, 'text/plain');
  };

  const exportTxt = () => {
    const text = cues.map((c) => c.text?.text ?? '').join('\n');
    downloadBytes(text, `${safeName(getState().project.name)}-transcript.txt`, 'text/plain');
    toast('Exported plain text transcript');
  };

  const syncCaptionStyle = () => {
    const src = cues.find((c) => sel.includes(c.id)) ?? cues[0];
    if (!src?.text) return;
    const { text: _ignored, ...styleOnly } = src.text;
    update((p) => {
      for (const c of p.clips) {
        if (c.type === 'text' && c.name === CAPTION && c.text) {
          c.text = { ...styleOnly, text: c.text.text };
          c.y = src.y;
        }
      }
    });
    toast(`Applied caption style to all ${cues.length} captions`);
  };

  return (
    <>
      <AutoCaptions />
      <div className="row wrap">
        <button className="btn primary" onClick={() => update(addCue(transport.time, transport.time + 3, 'New caption'))}><Icon name="plus" size={15} /> Add</button>
        <button className="btn" onClick={() => input.current?.click()}>Import SRT</button>
        <button className="btn" onClick={exportSrt} disabled={!cues.length}>Export SRT</button>
        <button className="btn" onClick={exportTxt} disabled={!cues.length}>Export TXT</button>
        <input ref={input} type="file" hidden accept=".srt" onChange={(e) => { const f = e.target.files?.[0]; if (f) importSrt(f); e.target.value = ''; }} />
      </div>
      {cues.length > 1 && (
        <button className="btn block" style={{ marginTop: 6 }} onClick={syncCaptionStyle}>Apply selected caption style to all ({cues.length})</button>
      )}
      {cues.length > 3 && <div style={{ marginTop: 6 }}><SearchBox value={q} onChange={setQ} label="Filter captions…" /></div>}
      <div style={{ marginTop: 10 }}>
        {cues.length === 0 && <div className="muted">No captions yet. Add one at the playhead, or import an SRT file.</div>}
        {shown.map((c) => (
          <div key={c.id} className="fx-item">
            <div className="row" style={{ justifyContent: 'space-between' }}>
              <button className="muted" style={{ fontSize: 11, padding: 0 }} onClick={() => { setState({ selection: [c.id] }); engine.seek(c.start); }}>{formatTime(c.start)} → {formatTime(clipEnd(c))}</button>
              <button className="icon-btn" title="Delete caption" onClick={() => update((p) => { p.clips = p.clips.filter((x) => x.id !== c.id); })}><Icon name="close" size={12} /></button>
            </div>
            <textarea aria-label="Caption text" style={{ minHeight: 40, marginTop: 3 }} value={c.text?.text ?? ''} onFocus={beginGesture} onBlur={endGesture}
              onChange={(e) => updateLive((p) => { const x = p.clips.find((y) => y.id === c.id); if (x?.text) x.text.text = e.target.value; })} />
          </div>
        ))}
      </div>
    </>
  );
}

const LAYOUTS: { name: string; cells: [number, number, number, number][] }[] = [
  { name: 'Side by side', cells: [[0, 0, 0.5, 1], [0.5, 0, 0.5, 1]] },
  { name: 'Stacked', cells: [[0, 0, 1, 0.5], [0, 0.5, 1, 0.5]] },
  { name: 'Three columns', cells: [[0, 0, 1 / 3, 1], [1 / 3, 0, 1 / 3, 1], [2 / 3, 0, 1 / 3, 1]] },
  { name: 'Three rows', cells: [[0, 0, 1, 1 / 3], [0, 1 / 3, 1, 1 / 3], [0, 2 / 3, 1, 1 / 3]] },
  { name: 'One + two', cells: [[0, 0, 0.5, 1], [0.5, 0, 0.5, 0.5], [0.5, 0.5, 0.5, 0.5]] },
  { name: 'Two + one', cells: [[0, 0, 0.5, 0.5], [0, 0.5, 0.5, 0.5], [0.5, 0, 0.5, 1]] },
  { name: 'Top + two', cells: [[0, 0, 1, 0.5], [0, 0.5, 0.5, 0.5], [0.5, 0.5, 0.5, 0.5]] },
  { name: 'Four grid', cells: [[0, 0, 0.5, 0.5], [0.5, 0, 0.5, 0.5], [0, 0.5, 0.5, 0.5], [0.5, 0.5, 0.5, 0.5]] },
  { name: 'Six grid', cells: [[0, 0, 1 / 3, 0.5], [1 / 3, 0, 1 / 3, 0.5], [2 / 3, 0, 1 / 3, 0.5], [0, 0.5, 1 / 3, 0.5], [1 / 3, 0.5, 1 / 3, 0.5], [2 / 3, 0.5, 1 / 3, 0.5]] },
  { name: 'PiP corner R', cells: [[0, 0, 1, 1], [0.64, 0.62, 0.32, 0.32]] },
  { name: 'PiP corner L', cells: [[0, 0, 1, 1], [0.04, 0.62, 0.32, 0.32]] },
];

/** Crop-to-fill each selected clip into a cell. Clips keep their timing and tracks. */
function applyLayout(cells: (typeof LAYOUTS)[number]['cells']) {
  const { selection, project } = getState();
  const picked = project.clips.filter((c) => selection.includes(c.id) && (c.type === 'video' || c.type === 'image'));
  if (picked.length < 2) { toast('Select two or more video or image clips first (Ctrl+click)'); return; }
  update((p) => {
    picked.slice(0, cells.length).forEach((src, i) => {
      const c = p.clips.find((x) => x.id === src.id)!;
      const m = p.media.find((x) => x.id === c.mediaId);
      const [cx, cy, cw, ch] = cells[i];
      const cellAspect = (cw * p.width) / (ch * p.height);
      const srcAspect = (m?.width || 16) / (m?.height || 9);
      c.crop = { l: 0, t: 0, r: 0, b: 0 };
      if (srcAspect > cellAspect) { const k = (1 - cellAspect / srcAspect) / 2; c.crop.l = k; c.crop.r = k; }
      else { const k = (1 - srcAspect / cellAspect) / 2; c.crop.t = k; c.crop.b = k; }
      c.x = cx + cw / 2 - 0.5;
      c.y = cy + ch / 2 - 0.5;
      // After the crop every clip has the cell's shape. Scale is relative to a
      // contain-fit of that shape, which fills the canvas width only when it is wider.
      const canvasAspect = p.width / p.height;
      const fitW = cellAspect > canvasAspect ? 1 : cellAspect / canvasAspect;
      c.scale = cw / fitW;
    });
  });
}

function SplitTab() {
  return (
    <>
      <div className="muted" style={{ fontSize: 12 }}>Put clips on separate tracks, select them with Ctrl+click, then pick a layout.</div>
      <div className="grid2" style={{ marginTop: 10 }}>{LAYOUTS.map((l) => (
        <button key={l.name} className="tile" onClick={() => applyLayout(l.cells)}>
          <div className="swatch" style={{ position: 'relative', background: '#0b1820' }}>
            {l.cells.map(([x, y, w, h], i) => <span key={i} style={{ position: 'absolute', left: `${x * 100}%`, top: `${y * 100}%`, width: `${w * 100}%`, height: `${h * 100}%`, border: '1px solid #0b1820', background: i % 2 ? '#A56FFF' : '#87AD39' }} />)}
          </div>
          <div className="cap">{l.name}</div>
        </button>
      ))}</div>
    </>
  );
}

type RecMode = 'voice' | 'camera' | 'screen';

/** What the camera or screen recording is capturing, live. */
function LivePreview({ stream }: { stream: MediaStream }) {
  // Attached as soon as the element exists, so the first frames are never missed.
  const attach = useCallback((v: HTMLVideoElement | null) => {
    if (!v || v.srcObject === stream) return;
    v.srcObject = stream;
    v.play().catch(() => {});
  }, [stream]);
  return (
    <video ref={attach} className="rec-preview" autoPlay muted playsInline />
  );
}

/**
 * The sound being recorded, drawn as it arrives: the waveform grows while recording and
 * stops when the recording does. Long recordings squeeze to fit, so the whole take stays visible.
 */
function LiveWaveform({ stream, height = 64 }: { stream: MediaStream; height?: number }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const [silent, setSilent] = useState(false);
  useEffect(() => {
    if (!stream.getAudioTracks().length) { setSilent(true); return; }
    const ctx = new AudioContext();
    const source = ctx.createMediaStreamSource(stream);
    const analyser = ctx.createAnalyser();
    analyser.fftSize = 2048;
    source.connect(analyser);
    const buf = new Float32Array(analyser.fftSize);
    const peaks: number[] = [];
    let windowPeak = 0, windowStart = performance.now(), raf = 0;
    const STEP = 50; // one bar per 50 ms of sound
    const draw = () => {
      const c = canvas.current;
      if (c) {
        const dpr = window.devicePixelRatio || 1;
        const w = Math.max(1, Math.round(c.clientWidth * dpr)), h = Math.max(1, Math.round(c.clientHeight * dpr));
        if (c.width !== w || c.height !== h) { c.width = w; c.height = h; }
        const g = c.getContext('2d')!;
        g.clearRect(0, 0, w, h);
        const bar = 3 * dpr, gap = 1 * dpr, cols = Math.floor(w / (bar + gap));
        const mid = h / 2;
        g.fillStyle = 'rgba(255,255,255,.08)';
        g.fillRect(0, mid - dpr / 2, w, dpr);
        // Every bar is a slice of the take; once it outgrows the box, bars cover more time.
        const n = Math.min(peaks.length, cols), per = peaks.length / Math.max(1, n);
        g.fillStyle = getComputedStyle(c).color;
        for (let i = 0; i < n; i++) {
          let p = 0;
          for (let j = Math.floor(i * per); j < Math.floor((i + 1) * per) || j === Math.floor(i * per); j++) p = Math.max(p, peaks[j] ?? 0);
          const amp = Math.max(dpr, Math.min(1, Math.sqrt(p) * 1.15) * (h - 2 * dpr));
          g.fillRect(i * (bar + gap), mid - amp / 2, bar, amp);
        }
      }
    };
    const tick = () => {
      analyser.getFloatTimeDomainData(buf);
      for (let i = 0; i < buf.length; i++) windowPeak = Math.max(windowPeak, Math.abs(buf[i]));
      const now = performance.now();
      while (now - windowStart >= STEP) { peaks.push(windowPeak); windowPeak = 0; windowStart += STEP; }
      draw();
      raf = requestAnimationFrame(tick);
    };
    ctx.resume().catch(() => {}).finally(() => { raf = requestAnimationFrame(tick); });
    return () => { cancelAnimationFrame(raf); source.disconnect(); ctx.close().catch(() => {}); };
  }, [stream]);
  if (silent) return <div className="muted rec-nosound">No sound is being recorded</div>;
  return <canvas ref={canvas} className="rec-wave" style={{ height }} aria-label="Live recording level" />;
}

function RecordTab() {
  const [active, setActive] = useState<RecMode | null>(null);
  const [live, setLive] = useState<MediaStream | null>(null);
  const [seconds, setSeconds] = useState(0);
  const [countdown, setCountdown] = useState(true);
  const [counting, setCounting] = useState(0);
  const rec = useRef<MediaRecorder | null>(null);

  const start = async (mode: RecMode) => {
    try {
      if (countdown) {
        for (let c = 3; c >= 1; c--) {
          setCounting(c);
          await new Promise((r) => setTimeout(r, 700));
        }
        setCounting(0);
      }
      const stream = mode === 'voice' ? await navigator.mediaDevices.getUserMedia({ audio: true })
        : mode === 'camera' ? await navigator.mediaDevices.getUserMedia({ audio: true, video: { width: 1920, height: 1080 } })
          : await navigator.mediaDevices.getDisplayMedia({ video: { frameRate: 30 }, audio: true });
      const type = mode === 'voice' ? 'audio/webm;codecs=opus' : 'video/webm;codecs=vp9,opus';
      const r = new MediaRecorder(stream, { mimeType: MediaRecorder.isTypeSupported(type) ? type : undefined, videoBitsPerSecond: 8_000_000 });
      const parts: Blob[] = [];
      r.ondataavailable = (e) => { if (e.data.size) parts.push(e.data); };
      r.onstop = async () => {
        stream.getTracks().forEach((t) => t.stop());
        setActive(null);
        setLive(null);
        const what = mode === 'voice' ? 'microphone' : mode === 'camera' ? 'camera' : 'screen capture';
        if (parts.reduce((n, p) => n + p.size, 0) < 2048 || Date.now() - startAt < 600) {
          toast(`Nothing was recorded: the ${what} stopped right away. Another app may be using it.`);
          return;
        }
        const stamp = new Date().toISOString().replace(/[:.]/g, '-');
        const name = `${mode === 'voice' ? 'Voiceover' : mode === 'camera' ? 'Camera' : 'Screen'}-${stamp}.webm`;
        try {
          const a = await fileToProject(new File(parts, name, { type: mode === 'voice' ? 'audio/webm' : 'video/webm' }));
          addMediaToTimeline(a, mode === 'voice' ? transport.time : undefined);
          toast(`${name} added`);
        } catch (e) { toast((e as Error).message); }
      };
      r.start(1000);
      // Ending a screen share from Windows' own controls should finish the recording too.
      stream.getTracks().forEach((t) => { t.onended = () => { if (r.state !== 'inactive') r.stop(); }; });
      rec.current = r;
      setLive(stream);
      setActive(mode);
      setSeconds(0);
      const startAt = Date.now();
      const timer = setInterval(() => { if (r.state === 'inactive') clearInterval(timer); else setSeconds((Date.now() - startAt) / 1000); }, 250);
    } catch (e) { setCounting(0); toast(`Recording failed: ${(e as Error).message}`); }
  };
  const clock = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;

  return (
    <>
      {counting > 0 ? (
        <div className="fx-item" style={{ textAlign: 'center', padding: 24 }}>
          <div style={{ fontSize: 38, fontWeight: 800, color: '#87AD39' }}>{counting}</div>
          <div className="muted">Starting recording…</div>
        </div>
      ) : active && live ? (
        <>
          <div className="rec-live">
            <div className="rec-status"><span className="rec-dot" />REC <span className="rec-time">{clock(seconds)}</span>
              <span className="muted" style={{ marginLeft: 'auto' }}>{active === 'voice' ? 'Voiceover' : active === 'camera' ? 'Webcam' : 'Screen'}</span></div>
            {active !== 'voice' && <LivePreview stream={live} />}
            <LiveWaveform stream={live} height={active === 'voice' ? 72 : 36} />
          </div>
          <button className="btn accent block" onClick={() => rec.current?.stop()}><Icon name="record" size={15} /> Stop ({seconds.toFixed(0)}s)</button>
        </>
      ) : (
        <>
          <label className="row" style={{ marginBottom: 8, cursor: 'pointer' }}>
            <input type="checkbox" checked={countdown} onChange={(e) => setCountdown(e.target.checked)} />
            <span>3-second countdown before recording</span>
          </label>
          <div className="grid2" style={{ gridTemplateColumns: '1fr' }}>
            <button className="btn block" onClick={() => start('voice')}><Icon name="mic" size={15} /> Record voiceover</button>
            <button className="btn block" onClick={() => start('camera')}><Icon name="camera" size={15} /> Record webcam</button>
            <button className="btn block" onClick={() => start('screen')}><Icon name="media" size={15} /> Record screen</button>
          </div>
        </>
      )}
      <div className="muted" style={{ fontSize: 12, marginTop: 10 }}>Recordings go straight onto the timeline and stay on this computer.</div>
    </>
  );
}

// ---- Adjustment --------------------------------------------------------------------

const ADJUST_PRESETS: { name: string; color: Partial<ColorAdjust> }[] = [
  { name: 'Brighten', color: { exposure: 0.2, shadows: 0.15, fillLight: 0.2 } },
  { name: 'Warm', color: { temperature: 0.25, tint: 0.04 } },
  { name: 'Cool', color: { temperature: -0.25 } },
  { name: 'Punchy', color: { contrast: 0.22, vibrance: 0.3, clarity: 0.2 } },
  { name: 'Matte', color: { fade: 0.25, contrast: -0.1, saturation: -0.1 } },
  { name: 'Clarity', color: { clarity: 0.5, sharpen: 0.2 } },
  { name: 'Dehaze', color: { dehaze: 0.5, vibrance: 0.1 } },
  { name: 'Moody', color: { exposure: -0.12, contrast: 0.2, saturation: -0.2, vignette: 0.4 } },
  { name: 'Soft B&W', color: { bw: 1, contrast: -0.05, fade: 0.1 } },
  { name: 'Teal & Orange', color: { shadowHue: 0.52, shadowSat: 0.6, highlightHue: 0.07, highlightSat: 0.55, contrast: 0.1 } },
];

/** Apply colour values to the selected visual clips, or to a new adjustment layer when none are selected. */
function applyAdjust(color: Partial<ColorAdjust>, name: string) {
  const { project, selection } = getState();
  const targets = project.clips.filter((c) => selection.includes(c.id) && ['video', 'image', 'sticker', 'adjust', 'filter', 'motion'].includes(c.type));
  if (targets.length) {
    update((p) => { for (const t of targets) { const c = p.clips.find((x) => x.id === t.id)!; c.color = { ...defaultColor(), ...c.color, ...color }; } });
    toast(`${name} applied to ${targets.length} clip${targets.length > 1 ? 's' : ''}`);
  } else addClipOfType('adjust', { name: `Adjust: ${name}`, color: { ...defaultColor(), ...color } }, 5);
}

function AdjustmentTab() {
  const presets = useStore((s) => s.settings.adjustPresets);
  const selected = useStore((s) => s.project.clips.find((c) => c.id === s.selection[0]));
  const [name, setName] = useState('');
  const auto = () => withBusy('Analysing colour', async () => {
    if (!selected) { toast('Select a video or image clip first'); return; }
    const color = await autoAdjustClip(selected);
    update((p) => { const c = p.clips.find((x) => x.id === selected.id)!; c.color = { ...c.color, ...color }; });
    toast('Auto adjust applied. Fine-tune it in the Colour tab.');
  });
  const save = () => {
    if (!selected || !name.trim()) return;
    const changed = Object.fromEntries(Object.entries(selected.color).filter(([k, v]) => v !== defaultColor()[k as keyof ColorAdjust]));
    if (!Object.keys(changed).length) { toast('This clip has no colour changes to save'); return; }
    saveSettings({ adjustPresets: [...presets.filter((x) => x.name !== name.trim()), { name: name.trim(), color: changed }] });
    setName('');
    toast(`Saved "${name.trim()}"`);
  };
  return (
    <>
      <div className="row wrap">
        <button className="btn primary" onClick={auto}><Icon name="wand" size={15} /> Auto adjust</button>
        <button className="btn" onClick={() => addClipOfType('adjust', { name: 'Adjustment layer' }, 5)}><Icon name="plus" size={15} /> Adjustment layer</button>
      </div>
      <div className="muted" style={{ fontSize: 12, marginTop: 6 }}>Presets change the selected clips. With nothing selected they add an adjustment layer that affects everything below it.</div>
      <div className="cat">Quick looks</div>
      <div className="grid2">{ADJUST_PRESETS.map((a) => <button key={a.name} className="tile" onClick={() => applyAdjust(a.color, a.name)}><div className="cap" style={{ padding: 9 }}>{a.name}</div></button>)}</div>
      <div className="cat">My presets</div>
      {presets.length === 0 && <div className="muted" style={{ fontSize: 12 }}>Grade a clip, then save its colour here to reuse it.</div>}
      {presets.map((pr) => (
        <div key={pr.name} className="row" style={{ marginBottom: 4 }}>
          <button className="chip" style={{ flex: 1, textAlign: 'left' }} onClick={() => applyAdjust(pr.color as Partial<ColorAdjust>, pr.name)}>{pr.name}</button>
          <button className="chip" aria-label={`Delete preset ${pr.name}`} onClick={() => saveSettings({ adjustPresets: presets.filter((x) => x.name !== pr.name) })}>✕</button>
        </div>
      ))}
      <div className="row" style={{ marginTop: 6 }}>
        <input type="text" aria-label="Preset name" placeholder="Name for the selected clip's colour" value={name} onChange={(e) => setName(e.target.value)} />
        <button className="btn" onClick={save} disabled={!selected || !name.trim()}>Save</button>
      </div>
    </>
  );
}

// ---- Templates ---------------------------------------------------------------------

function TemplatesTab() {
  const media = useStore((s) => s.project.media);
  const [q, setQ] = useState('');
  const use = (t: (typeof TEMPLATES)[number]) => {
    const visual = media.filter((m) => (m.kind === 'image' || m.kind === 'video') && !m.missing).slice(0, 12).map((m) => m.id);
    if (visual.length < t.needsMedia) { toast(`Import at least ${t.needsMedia} photos or videos first`); return; }
    let ids: string[] = [];
    update((p) => { ids = t.build(p, transport.time, visual); });
    setState({ selection: ids.slice(0, 1) });
    toast(`${t.name} added. Select a text to change its words.`);
  };
  const filtered = TEMPLATES.filter((t) => matches(q, t.name, t.category));
  return (
    <>
      <div className="muted" style={{ fontSize: 12, marginBottom: 6 }}>Templates are added at the playhead. Every part stays editable.</div>
      <SearchBox value={q} onChange={setQ} label={`Search ${TEMPLATES.length} templates`} />
      {!q && <MyTemplates />}
      {groupBy(filtered).map(([cat, list]) => (
        <div key={cat}>
          <div className="cat">{cat}</div>
          <div className="grid2">{list.map((t) => (
            <button key={t.id} className="tile" onClick={() => use(t)}>
              <div className="swatch template-swatch"><span>{t.name}</span></div>
              <div className="cap">{t.needsMedia ? 'Uses your media' : `${t.duration}s`}</div>
            </button>
          ))}</div>
        </div>
      ))}
    </>
  );
}

// ---- Smart tools -------------------------------------------------------------------

function SmartCard({ icon, title, text, children }: { icon: string; title: string; text: string; children: React.ReactNode }) {
  return (
    <div className="fx-item smart">
      <div className="row"><Icon name={icon} size={16} /><strong>{title}</strong></div>
      <div className="muted" style={{ fontSize: 12, margin: '3px 0 6px' }}>{text}</div>
      <div className="row wrap">{children}</div>
    </div>
  );
}

function SmartTab() {
  const clip = useStore((s) => s.project.clips.find((c) => c.id === s.selection[0]));
  const isVisual = clip && (clip.type === 'video' || clip.type === 'image');
  const hasSound = clip && (clip.type === 'video' || clip.type === 'audio');
  const need = (ok: boolean | undefined, what: string) => { if (!ok) toast(`Select ${what} first`); return !!ok; };
  const toggle = (key: 'cutout' | 'faceBlur') => {
    if (!need(isVisual, 'a video or image clip')) return;
    update((p) => {
      const c = p.clips.find((x) => x.id === clip!.id)!;
      if (key === 'cutout') c.cutout = { ...c.cutout, enabled: !c.cutout.enabled };
      else c.faceBlur = { ...c.faceBlur, enabled: !c.faceBlur.enabled };
    });
  };
  const audio = (tool: AudioTool, label: string) => {
    if (!need(hasSound, 'a clip with sound')) return;
    withBusy(label, async () => {
      const id = await processClipAudio(clip!.id, tool, (p) => setState({ busy: `${label} ${Math.round(p * 100)}%` }));
      setState({ selection: [id] });
      toast(tool === 'detach' ? 'Audio is now its own clip, and the video is muted' : `${label} done. The original stays in your library.`);
    });
  };
  const reframe = (w: number, h: number, label: string) => {
    if (!need(clip?.type === 'video', 'a video clip')) return;
    withBusy('Reframing', async () => {
      const r = await autoReframe(getState().project, clip!, w, h, (n) => setState({ busy: `Finding faces ${Math.round(n * 100)}%` }));
      update((p) => {
        p.width = w; p.height = h;
        const c = p.clips.find((x) => x.id === clip!.id)!;
        c.scale = r.scale; c.x = 0; c.y = 0;
        c.keyframes.x = r.xs; c.keyframes.y = r.ys;
      });
      toast(r.facesFound ? `Reframed to ${label}, following faces in ${r.facesFound} of ${r.samples} samples` : `Reframed to ${label}. No faces were found, so it stays centred.`);
    });
  };
  const autoColour = () => {
    if (!need(isVisual, 'a video or image clip')) return;
    withBusy('Analysing colour', async () => {
      const color = await autoAdjustClip(clip!);
      update((p) => { const c = p.clips.find((x) => x.id === clip!.id)!; c.color = { ...c.color, ...color }; });
      toast('Auto adjust applied');
    });
  };
  return (
    <>
      <div className="muted" style={{ fontSize: 12, marginBottom: 8 }}>Smart tools run on this computer with small built-in models and Windows' own speech engine. Nothing is uploaded.</div>
      <SmartCard icon="media" title="Remove background" text="Cuts out people from the background, frame by frame.">
        <button className={`chip${clip?.cutout?.enabled ? ' on' : ''}`} onClick={() => toggle('cutout')}>{clip?.cutout?.enabled ? 'On, click to turn off' : 'Turn on for selected clip'}</button>
      </SmartCard>
      <SmartCard icon="eyeoff" title="Blur faces" text="Finds faces in every frame and hides them with mosaic, blur or a solid block.">
        <button className={`chip${clip?.faceBlur?.enabled ? ' on' : ''}`} onClick={() => toggle('faceBlur')}>{clip?.faceBlur?.enabled ? 'On, click to turn off' : 'Turn on for selected clip'}</button>
      </SmartCard>
      <SmartCard icon="layout" title="Auto reframe" text="Changes the canvas shape and pans to keep faces in frame.">
        <button className="chip" onClick={() => reframe(1080, 1920, '9:16')}>9:16</button>
        <button className="chip" onClick={() => reframe(1080, 1080, '1:1')}>1:1</button>
        <button className="chip" onClick={() => reframe(1080, 1350, '4:5')}>4:5</button>
        <button className="chip" onClick={() => reframe(1920, 1080, '16:9')}>16:9</button>
      </SmartCard>
      <SmartCard icon="caption" title="Auto captions" text="Turns speech into captions with Windows' offline recogniser.">
        <button className="chip" onClick={() => setState({ leftTab: 'captions' })}>Open captions</button>
      </SmartCard>
      <SmartCard icon="speak" title="Text to speech" text="Reads typed text aloud with a Windows voice.">
        <button className="chip" onClick={() => setState({ leftTab: 'audio' })}>Open text to speech</button>
      </SmartCard>
      <SmartCard icon="mic" title="Voice and music" text="Clean up speech with an on-device noise model, or separate voice from music.">
        <button className="chip" onClick={() => audio('clean', 'Cleaning voice')}>Clean voice</button>
        <button className="chip" onClick={() => audio('voice', 'Isolating voice')}>Voice only</button>
        <button className="chip" onClick={() => audio('novocals', 'Removing vocals')}>Remove vocals</button>
        <button className="chip" onClick={() => audio('detach', 'Detaching audio')}>Detach audio</button>
      </SmartCard>
      <SmartCard icon="filter" title="Auto adjust" text="Balances exposure, contrast and white balance from the frame.">
        <button className="chip" onClick={autoColour}>Adjust selected clip</button>
      </SmartCard>
      <SmartCard icon="fx" title="More in the clip's Tools tab" text="Scene detection, silence removal, beat sync, stabilization, motion tracking and colour match.">
        <button className="chip" onClick={() => { if (need(!!clip, 'a clip')) toast('Open the Tools tab on the right'); }}>Show me</button>
      </SmartCard>
    </>
  );
}

export function LeftPanel() {
  const tab = useStore((s) => s.leftTab);
  const label = TABS.find((t) => t.id === tab)!.label;
  return (
    <>
      <nav className="toptabs" aria-label="Asset panels">
        {TABS.map((t) => <button key={t.id} className={tab === t.id ? 'on' : ''} aria-current={tab === t.id} onClick={() => setState({ leftTab: t.id })}><Icon name={t.icon} size={19} />{t.label}</button>)}
      </nav>
      <section className="panel" aria-label={label}>
        <div className="panel-head">{label}</div>
        <div className="panel-body">
          {tab === 'media' && <MediaTab />}
          {tab === 'audio' && <AudioTab />}
          {tab === 'text' && <TextTab />}
          {tab === 'motion' && <MotionTab />}
          {tab === 'stickers' && <StickersTab />}
          {tab === 'effects' && <EffectsTab />}
          {tab === 'transitions' && <TransitionsTab />}
          {tab === 'filters' && <FiltersTab />}
          {tab === 'captions' && <CaptionsTab />}
          {tab === 'split' && <SplitTab />}
          {tab === 'record' && <RecordTab />}
          {tab === 'adjust' && <AdjustmentTab />}
          {tab === 'templates' && <TemplatesTab />}
          {tab === 'smart' && <SmartTab />}
        </div>
      </section>
    </>
  );
}
