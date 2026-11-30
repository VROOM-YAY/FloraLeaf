import { useEffect, useMemo, useRef, useState } from 'react';
import { getState, redo, setState, toast, transport, undo, update } from '../model/store';
import { RATIOS } from '../model/defaults';
import { formatTime, projectDuration } from '../model/time';
import {
  addMarker, chaptersText, clearMarkers, clearWorkArea, closeGaps, copyAttributes, copySelected, deleteSelected, duplicateSelected,
  freezeFrame, jumpToCut, namedMarkers, nudgeSelected, packMain, pasteAttributes, pasteClips, reverseSelected, selectFromPlayhead,
  setWorkAreaPoint, splitAtPlayhead, trimToPlayhead,
} from '../model/ops';
import { engine } from '../engine/preview';
import { exportProjectFile, leaveEditor, saveNow } from './App';
import { TABS } from './LeftPanel';
import { Icon, copyText } from './widgets';

interface Command { group: string; label: string; keys?: string; run: () => void; }

/** Everything the palette can do right now. Built when it opens, so marker and canvas entries are current. */
function buildCommands(): Command[] {
  const s = getState();
  const p = s.project;
  const list: Command[] = [];
  const add = (group: string, label: string, run: () => void, keys?: string) => list.push({ group, label, run, keys });

  add('Playback', transport.playing ? 'Pause' : 'Play', () => engine.toggle(), 'Space');
  add('Playback', 'Go to the start', () => engine.seek(0), 'Home');
  add('Playback', 'Go to the end', () => engine.seek(projectDuration(p)), 'End');
  add('Playback', 'Jump to the previous cut or marker', () => jumpToCut(-1), '[');
  add('Playback', 'Jump to the next cut or marker', () => jumpToCut(1), ']');
  add('Playback', s.loop ? 'Turn loop playback off' : 'Turn loop playback on', () => setState({ loop: !s.loop }));

  add('Edit', 'Split at the playhead', splitAtPlayhead, 'S');
  add('Edit', 'Trim the start to the playhead', () => trimToPlayhead('start'), 'Q');
  add('Edit', 'Trim the end to the playhead', () => trimToPlayhead('end'), 'W');
  add('Edit', 'Duplicate the selection', duplicateSelected, 'Ctrl+D');
  add('Edit', 'Delete the selection', () => deleteSelected(false), 'Del');
  add('Edit', 'Delete and close the gap (ripple delete)', () => deleteSelected(true), 'Shift+Del');
  add('Edit', 'Copy clips', copySelected, 'Ctrl+C');
  add('Edit', 'Paste clips', pasteClips, 'Ctrl+V');
  add('Edit', 'Copy attributes (colour, effects, transform)', copyAttributes, 'Ctrl+Shift+C');
  add('Edit', 'Paste attributes', () => pasteAttributes(), 'Ctrl+Shift+V');
  add('Edit', 'Freeze frame at the playhead', () => freezeFrame());
  add('Edit', 'Reverse the selected clips', reverseSelected);
  add('Edit', 'Nudge the selection one frame left', () => nudgeSelected(-1), ',');
  add('Edit', 'Nudge the selection one frame right', () => nudgeSelected(1), '.');
  add('Edit', 'Close gaps on the selected clip\'s track', closeGaps);
  add('Edit', 'Undo', undo, 'Ctrl+Z');
  add('Edit', 'Redo', redo, 'Ctrl+Y');

  add('Select', 'Select all clips', () => {
    const locked = new Set(p.tracks.filter((t) => t.locked).map((t) => t.id));
    setState({ selection: p.clips.filter((c) => !locked.has(c.trackId)).map((c) => c.id) });
  }, 'Ctrl+A');
  add('Select', 'Select everything after the playhead', selectFromPlayhead);
  add('Select', 'Select nothing', () => setState({ selection: [] }), 'Esc');

  add('Work area', 'Start the work area at the playhead', () => setWorkAreaPoint('in'), 'I');
  add('Work area', 'End the work area at the playhead', () => setWorkAreaPoint('out'), 'O');
  if (p.workArea) add('Work area', 'Clear the work area', clearWorkArea, 'X');

  add('Markers', 'Add a marker at the playhead', () => { addMarker(); }, 'M');
  const marks = namedMarkers(p);
  if (marks.length) {
    add('Markers', 'Copy markers as a chapter list', async () => {
      toast(await copyText(chaptersText(getState().project)) ? 'Chapter list copied. Paste it into your video description.' : 'Could not reach the clipboard');
    });
    add('Markers', 'Remove all markers', () => clearMarkers(false));
    marks.forEach((m, i) => add('Go to marker', `${m.label || `Marker ${i + 1}`} · ${formatTime(m.t, p.fps)}`, () => engine.seek(m.t)));
  }

  for (const t of TABS) add('Open', `${t.label} panel`, () => setState({ leftTab: t.id }));

  add('Timeline', p.magnet ? 'Turn the magnet off' : 'Turn the magnet on', () => update((q) => { q.magnet = !q.magnet; packMain(q); }));
  add('Timeline', p.snap ? 'Turn snapping off' : 'Turn snapping on', () => update((q) => { q.snap = !q.snap; }));
  add('Timeline', 'Zoom in', () => setState({ zoom: Math.min(400, getState().zoom * 1.5) }), '+');
  add('Timeline', 'Zoom out', () => setState({ zoom: Math.max(1, getState().zoom / 1.5) }), '−');

  add('View', s.safeZones ? 'Hide safe zones' : 'Show safe zones', () => setState({ safeZones: !s.safeZones }));
  add('View', s.scopes ? 'Hide the RGB histogram' : 'Show the RGB histogram', () => setState({ scopes: !s.scopes }));
  for (const [q, name] of [[1, 'full'], [0.5, 'half'], [0.25, 'quarter']] as const) {
    if (s.quality !== q) add('View', `Preview at ${name} resolution`, () => setState({ quality: q }));
  }

  for (const r of RATIOS) {
    if (p.width !== r.w || p.height !== r.h) add('Canvas', `Change the canvas to ${r.label} (${r.w}×${r.h})`, () => update((q) => { q.width = r.w; q.height = r.h; }));
  }

  add('Project', 'Export video', () => { engine.pause(); setState({ exportOpen: true }); }, 'Ctrl+E');
  add('Project', 'Save now', () => { saveNow().then(() => toast('Saved')).catch((e) => toast(`Save failed: ${e.message}`)); }, 'Ctrl+S');
  add('Project', 'Save a copy as a project file (.flproj)', () => { exportProjectFile(getState().project).catch((e) => toast(e.message)); });
  add('Project', 'Open settings and keyboard shortcuts', () => setState({ settingsOpen: true }));
  add('Project', 'Back to all projects', () => { leaveEditor('home'); });
  return list;
}

/** Every word typed must appear somewhere in the command. Matches at the start of the name come first. */
function search(list: Command[], query: string): Command[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  if (!words.length) return list;
  const scored: { c: Command; score: number }[] = [];
  for (const c of list) {
    const label = c.label.toLowerCase();
    const hay = `${c.group} ${label} ${c.keys ?? ''}`.toLowerCase();
    if (!words.every((w) => hay.includes(w))) continue;
    const at = label.indexOf(words[0]);
    scored.push({ c, score: at === 0 ? 0 : at > 0 && label[at - 1] === ' ' ? 1 : at > 0 ? 2 : 3 });
  }
  return scored.sort((a, b) => a.score - b.score).map((x) => x.c);
}

/** Ctrl+K: type a few letters of what you want to do, then press Enter. */
export function CommandPalette() {
  const [query, setQuery] = useState('');
  const [index, setIndex] = useState(0);
  const all = useMemo(buildCommands, []);
  const shown = useMemo(() => search(all, query), [all, query]);
  const listRef = useRef<HTMLDivElement>(null);
  const close = () => setState({ paletteOpen: false });
  const active = Math.min(index, Math.max(0, shown.length - 1));

  useEffect(() => {
    listRef.current?.querySelector('.on')?.scrollIntoView({ block: 'nearest' });
  }, [active, shown]);

  const run = (c: Command | undefined) => {
    if (!c) return;
    close();
    try { c.run(); } catch (e) { console.error(e); toast((e as Error).message); }
  };

  const onKey = (e: React.KeyboardEvent) => {
    if (e.key === 'Escape') { e.stopPropagation(); close(); return; }
    if (e.key === 'ArrowDown') { e.preventDefault(); setIndex(shown.length ? (active + 1) % shown.length : 0); return; }
    if (e.key === 'ArrowUp') { e.preventDefault(); setIndex(shown.length ? (active - 1 + shown.length) % shown.length : 0); return; }
    if (e.key === 'Enter') { e.preventDefault(); run(shown[active]); }
  };

  return (
    <div className="scrim palette-scrim" onPointerDown={(e) => { if (e.target === e.currentTarget) close(); }}>
      <div className="palette-box" role="dialog" aria-modal="true" aria-label="Find a command">
        <div className="palette-input">
          <Icon name="search" size={17} />
          <input type="text" autoFocus aria-label="Find a command" placeholder="What do you want to do?" value={query}
            role="combobox" aria-expanded="true" aria-controls="palette-list" aria-activedescendant={shown.length ? `palette-${active}` : undefined}
            onChange={(e) => { setQuery(e.target.value); setIndex(0); }} onKeyDown={onKey} />
          <kbd>Esc</kbd>
        </div>
        <div className="palette-list" id="palette-list" role="listbox" ref={listRef}>
          {shown.map((c, i) => (
            <button key={`${c.group}/${c.label}`} id={`palette-${i}`} role="option" aria-selected={i === active} className={`palette-item${i === active ? ' on' : ''}`}
              onPointerMove={() => { if (i !== active) setIndex(i); }} onClick={() => run(c)}>
              <span className="group">{c.group}</span>
              <span className="label">{c.label}</span>
              {c.keys && <kbd>{c.keys}</kbd>}
            </button>
          ))}
          {!shown.length && <div className="muted palette-empty">Nothing matches "{query}". Try a simpler word, such as "split" or "marker".</div>}
        </div>
        <div className="palette-foot muted"><kbd>↑</kbd><kbd>↓</kbd> to choose <kbd>Enter</kbd> to run</div>
      </div>
    </div>
  );
}
