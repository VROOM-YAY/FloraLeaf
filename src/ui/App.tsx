import { Component, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import type { MediaAsset, Project } from '../model/types';
import { answerConfirm, askConfirm, flushSave, getState, markDirty, redo, resetHistory, setAutosave, setState, toast, transport, undo, update, useStore, type View } from '../model/store';
import { RATIOS, uid } from '../model/defaults';
import { addMarker, addMediaToTimeline, clearWorkArea, copyAttributes, copySelected, deleteSelected, duplicateSelected, jumpToCut, nudgeSelected, pasteAttributes, pasteClips, setWorkAreaPoint, splitAtPlayhead, trimToPlayhead } from '../model/ops';
import { projectDuration } from '../model/time';
import { loadSettings, newProject, saveSettings } from '../model/settings';
import { engine } from '../engine/preview';
import { FONT_FILE, loadFonts, loadUserFonts } from '../engine/text';
import { assetFromFile, downloadBytes, rehydrate, safeName } from '../analysis/media';
import { Check, Icon, IconBtn, Row } from './widgets';
import { LeftPanel } from './LeftPanel';
import { Stage } from './Stage';
import { Inspector } from './Inspector';
import { Timeline } from './Timeline';
import { ExportDialog } from './ExportDialog';
import { FontLibrary, importFontFiles } from './library';
import { CommandPalette } from './CommandPalette';

const LOCAL_KEY = 'floraleaf.projects';
const readLocal = (): Project[] => { try { return JSON.parse(localStorage.getItem(LOCAL_KEY) ?? '[]'); } catch { return []; } };

async function listProjects(): Promise<Project[]> {
  const list = window.floraleaf ? await window.floraleaf.listProjects() : readLocal();
  return list.sort((a, b) => b.updatedAt - a.updatedAt);
}

/** Save a project. The thumbnail comes from the preview, so only the open project refreshes it. */
async function saveProject(p: Project, withThumb = true) {
  const canvas = engine.canvas;
  const copy: Project = { ...p };
  if (withThumb && canvas && p.clips.length && getState().project.id === p.id) {
    const c = document.createElement('canvas');
    c.width = 320; c.height = Math.round((320 * canvas.height) / Math.max(1, canvas.width));
    c.getContext('2d')!.drawImage(canvas, 0, 0, c.width, c.height);
    copy.thumb = c.toDataURL('image/jpeg', 0.6);
  }
  if (window.floraleaf) await window.floraleaf.saveProject(copy);
  else {
    const rest = readLocal().filter((x) => x.id !== p.id);
    try { localStorage.setItem(LOCAL_KEY, JSON.stringify([copy, ...rest].slice(0, 20))); } catch { /* storage full: keep working */ }
  }
}

async function removeProject(id: string) {
  if (window.floraleaf) await window.floraleaf.deleteProject(id);
  else localStorage.setItem(LOCAL_KEY, JSON.stringify(readLocal().filter((x) => x.id !== id)));
}

/** Save the open project right now, even with no pending changes. */
export async function saveNow() {
  markDirty();
  await flushSave();
}

function openProject(p: Project) {
  transport.set(0);
  setState({ project: p, selection: [], view: 'editor' });
  resetHistory();
  saveSettings({ lastProjectId: p.id });
}

/** Leave the editor for another screen, saving first. */
export async function leaveEditor(view: View = 'home') {
  engine.pause();
  try { await flushSave(); } catch { /* the save reports its own error */ }
  setState({ view, selection: [], paletteOpen: false });
  saveSettings({ lastProjectId: '' });
}

/** Read a .flproj file (or a raw project JSON) and open it as a project. */
export async function importProjectText(text: string, fileName: string) {
  let data: unknown;
  try { data = JSON.parse(text); } catch { throw new Error(`${fileName} is not a FloraLeaf project file`); }
  const wrapped = data as { floraleaf?: number; project?: Project };
  const p = (wrapped.floraleaf ? wrapped.project : data) as Project;
  if (!p || !Array.isArray(p.clips) || !Array.isArray(p.tracks) || !Array.isArray(p.media)) throw new Error(`${fileName} is not a FloraLeaf project file`);
  const existing = await listProjects();
  // Never overwrite a project already on this computer.
  if (existing.some((x) => x.id === p.id)) { p.id = uid('proj'); p.name = `${p.name} (imported)`; }
  p.updatedAt = Date.now();
  await rehydrate(p);
  openProject(p);
  markDirty();
  const missing = p.media.filter((m) => m.missing).length;
  toast(missing ? `Imported. ${missing} media file${missing > 1 ? 's are' : ' is'} not on this computer: click ${missing > 1 ? 'them' : 'it'} in Media to find ${missing > 1 ? 'them' : 'it'}.` : `Imported ${p.name}`);
}

export async function exportProjectFile(p: Project) {
  const text = JSON.stringify({ floraleaf: 1, savedAt: new Date().toISOString(), project: { ...p, thumb: p.thumb } }, null, 1);
  const name = `${safeName(p.name)}.flproj`;
  const d = window.floraleaf;
  if (d) {
    const path = await d.saveDialog(name, 'flproj');
    if (!path) return;
    await d.writeFile(path, new TextEncoder().encode(text).buffer as ArrayBuffer);
    toast('Project file saved. Media files stay where they are, so copy them too if you move computers.');
  } else downloadBytes(text, name, 'application/json');
}

export async function importFiles(files: File[], toTimeline = false) {
  const added: MediaAsset[] = [];
  if (!files.length) return added;
  // Fonts go to the font library; project files open as projects.
  const fonts = files.filter((f) => FONT_FILE.test(f.name));
  if (fonts.length) await importFontFiles(fonts);
  const projects = files.filter((f) => /\.flproj$/i.test(f.name));
  for (const f of projects) await importProjectText(await f.text(), f.name).catch((e) => toast((e as Error).message));
  const media = files.filter((f) => !fonts.includes(f) && !projects.includes(f));
  if (!media.length) return added;
  setState({ busy: `Importing ${media.length} file${media.length > 1 ? 's' : ''}` });
  try {
    for (const f of media) {
      try {
        const a = await assetFromFile(f);
        if (a) added.push(a);
        else toast(`${f.name} is not a supported media file`);
      } catch (e) { toast(`Could not open ${f.name}: ${(e as Error).message}`); }
    }
  } finally { setState({ busy: '' }); }
  if (added.length) update((p) => { p.media.push(...added); });
  if (toTimeline) for (const a of added) addMediaToTimeline(a);
  return added;
}

function Brand() {
  return <div className="brand"><img src="./logo.png" alt="" /><span><b>Flora</b><i>Leaf</i></span></div>;
}

export function HomeSide({ active }: { active: 'projects' }) {
  const go = (view: View) => setState({ view });
  return (
    <aside className="home-side">
      <Brand />
      <div className="brand-tagline">No account needed. Everything stays on this computer.</div>
      <button className={`side-link${active === 'projects' ? ' on' : ''}`} onClick={() => go('home')}><Icon name="home" /> Projects</button>
      <button className="side-link" onClick={() => setState({ settingsOpen: true })}><Icon name="gear" /> Settings</button>
      <span className="spacer" />
    </aside>
  );
}

function ProjectCard({ p, onChanged }: { p: Project; onChanged: () => void }) {
  const [renaming, setRenaming] = useState(false);
  const [name, setName] = useState(p.name);
  const open = async () => { if (renaming) return; await rehydrate(p); openProject(p); };
  const stop = (e: React.SyntheticEvent) => e.stopPropagation();
  const rename = async () => {
    setRenaming(false);
    const n = name.trim();
    if (!n || n === p.name) { setName(p.name); return; }
    await saveProject({ ...p, name: n, updatedAt: Date.now() }, false);
    onChanged();
  };
  const duplicate = async (e: React.MouseEvent) => {
    stop(e);
    const copy: Project = { ...structuredClone(p), id: uid('proj'), name: `${p.name} copy`, createdAt: Date.now(), updatedAt: Date.now() };
    await saveProject(copy, false);
    toast(`Made "${copy.name}"`);
    onChanged();
  };
  const drop = async (e: React.MouseEvent) => {
    stop(e);
    if (!await askConfirm(`Delete "${p.name}"? This can't be undone. Your media files stay on disk.`, 'Delete project')) return;
    await removeProject(p.id);
    onChanged();
  };
  return (
    <div className="proj" role="button" tabIndex={0} onClick={open} onKeyDown={(e) => { if (e.key === 'Enter' && !renaming) open(); }}>
      <div className="th" style={p.thumb ? { backgroundImage: `url(${p.thumb})` } : undefined}>{!p.thumb && <Icon name="leaf" size={28} />}</div>
      <div className="meta">
        {renaming
          ? <input type="text" autoFocus aria-label="Project name" value={name} onClick={stop} onChange={(e) => setName(e.target.value)} onBlur={rename}
            onKeyDown={(e) => { e.stopPropagation(); if (e.key === 'Enter') (e.target as HTMLInputElement).blur(); if (e.key === 'Escape') { setName(p.name); setRenaming(false); } }} />
          : <div title={p.name}>{p.name}</div>}
        <div className="muted">{new Date(p.updatedAt).toLocaleString()} · {projectDuration(p).toFixed(1)}s · {p.width}×{p.height}</div>
      </div>
      <div className="proj-acts">
        <button className="icon-btn" title="Rename" aria-label={`Rename ${p.name}`} onClick={(e) => { stop(e); setRenaming(true); }}><Icon name="edit" size={15} /></button>
        <button className="icon-btn" title="Duplicate" aria-label={`Duplicate ${p.name}`} onClick={duplicate}><Icon name="copy" size={15} /></button>
        <button className="icon-btn" title="Save as a project file (.flproj)" aria-label={`Export ${p.name}`} onClick={(e) => { stop(e); exportProjectFile(p).catch((err) => toast(err.message)); }}><Icon name="export" size={15} /></button>
        <button className="icon-btn del" title="Delete project" aria-label={`Delete ${p.name}`} onClick={drop}><Icon name="trash" size={15} /></button>
      </div>
    </div>
  );
}

function Home() {
  const [projects, setProjects] = useState<Project[]>([]);
  const [query, setQuery] = useState('');
  const [sort, setSort] = useState<'recent' | 'name' | 'created' | 'duration'>('recent');
  const fileInput = useRef<HTMLInputElement>(null);
  const refresh = () => listProjects().then(setProjects).catch((e) => toast(e.message));
  useEffect(() => { refresh(); }, []);
  const shown = useMemo(() => {
    const q = query.trim().toLowerCase();
    const list = projects.filter((p) => !q || p.name.toLowerCase().includes(q));
    if (sort === 'name') list.sort((a, b) => a.name.localeCompare(b.name));
    else if (sort === 'created') list.sort((a, b) => b.createdAt - a.createdAt);
    else if (sort === 'duration') list.sort((a, b) => projectDuration(b) - projectDuration(a));
    return list;
  }, [projects, query, sort]);
  const totalSecs = useMemo(() => projects.reduce((acc, p) => acc + projectDuration(p), 0), [projects]);
  const startRatio = (label: string) => {
    const r = RATIOS.find((x) => x.label === label)!;
    const p = newProject(`Project ${new Date().toLocaleDateString()}`);
    p.width = r.w; p.height = r.h;
    openProject(p);
  };
  return (
    <div className="home"
      onDragOver={(e) => e.preventDefault()}
      onDrop={(e) => {
        e.preventDefault();
        const files = [...e.dataTransfer.files];
        const proj = files.find((f) => /\.flproj$/i.test(f.name));
        if (proj) { proj.text().then((t) => importProjectText(t, proj.name)).catch((err) => toast(err.message)); return; }
        const fonts = files.filter((f) => FONT_FILE.test(f.name));
        if (fonts.length) { importFontFiles(fonts); return; }
        if (files.length) { openProject(newProject(files[0].name.replace(/\.[^.]+$/, ''))); importFiles(files, true); }
      }}>
      <div className="drag-strip" aria-hidden="true" />
      <HomeSide active="projects" />
      <main className="home-main">
        <section className="hero">
          <h1>Start something new</h1>
          <p>Edit video and make motion graphics on your own machine. Drop video files here to start a project with them.</p>
          <div className="row wrap">
            <button className="btn primary" onClick={() => openProject(newProject(`Project ${new Date().toLocaleDateString()}`))}><Icon name="plus" /> New project</button>
            <button className="btn" onClick={() => { openProject(newProject(`Motion ${new Date().toLocaleDateString()}`)); setState({ leftTab: 'motion' }); }}><Icon name="motion" size={16} /> Motion graphics</button>
            {['9:16', '1:1', '4:5', '16:9'].map((r) => <button key={r} className="btn" onClick={() => startRatio(r)}>{r}</button>)}
            <button className="btn" onClick={() => fileInput.current?.click()}><Icon name="upload" size={16} /> Open project file</button>
            <input ref={fileInput} type="file" hidden accept=".flproj,.json" onChange={async (e) => {
              const f = e.target.files?.[0];
              e.target.value = '';
              if (f) importProjectText(await f.text(), f.name).catch((err) => toast(err.message));
            }} />
          </div>
        </section>
        <div className="row" style={{ margin: '0 0 12px' }}>
          <h3 style={{ margin: 0 }}>Your projects</h3>
          {projects.length > 0 && <span className="muted" style={{ fontSize: 12 }}>{projects.length} project{projects.length > 1 ? 's' : ''} · {totalSecs.toFixed(1)}s total</span>}
          <span className="spacer" />
          <div className="search"><Icon name="search" size={15} /><input type="text" aria-label="Search projects" placeholder="Search" value={query} onChange={(e) => setQuery(e.target.value)} /></div>
          <select aria-label="Sort projects" value={sort} onChange={(e) => setSort(e.target.value as typeof sort)}>
            <option value="recent">Last edited</option><option value="created">Newest</option><option value="name">Name</option><option value="duration">Longest</option>
          </select>
        </div>
        {projects.length === 0 && <div className="muted">Your projects appear here. They save automatically as you edit, and when you close FloraLeaf.</div>}
        {projects.length > 0 && shown.length === 0 && <div className="muted">No project matches "{query}".</div>}
        <div className="proj-grid">{shown.map((p) => <ProjectCard key={p.id} p={p} onChanged={refresh} />)}</div>
      </main>
    </div>
  );
}

function SaveState() {
  const status = useStore((s) => s.saveStatus);
  const at = useStore((s) => s.savedAt);
  const text = status === 'saving' ? 'Saving…' : status === 'unsaved' ? 'Unsaved changes' : at ? `Saved ${new Date(at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}` : 'Saved on this computer';
  return <span className={`save-state ${status}`} role="status" title="FloraLeaf saves as you edit and when you close the app">{text}</span>;
}

function TopBar() {
  const name = useStore((s) => s.project.name);
  const canUndo = useStore((s) => s.canUndo);
  const canRedo = useStore((s) => s.canRedo);
  return (
    <header className="topbar">
      <img src="./logo.png" alt="FloraLeaf home" title="Back to projects (saves first)" onClick={() => leaveEditor('home')} />
      <input className="name" type="text" aria-label="Project name" value={name} onChange={(e) => update((p) => { p.name = e.target.value; })} />
      <IconBtn name="undo" title="Undo (Ctrl+Z)" onClick={undo} disabled={!canUndo} />
      <IconBtn name="redo" title="Redo (Ctrl+Y)" onClick={redo} disabled={!canRedo} />
      <span className="spacer" />
      <button className="find-cmd" title="Find any command (Ctrl+K)" onClick={() => { engine.pause(); setState({ paletteOpen: true }); }}><Icon name="search" size={14} /> Find a command <kbd>Ctrl+K</kbd></button>
      <SaveState />
      <IconBtn name="save" title="Save now (Ctrl+S)" onClick={() => saveNow().then(() => toast('Saved')).catch((e) => toast(`Save failed: ${e.message}`))} />
      <IconBtn name="export" title="Save a copy as a project file (.flproj)" onClick={() => exportProjectFile(getState().project).catch((e) => toast(e.message))} />
      <IconBtn name="gear" title="Settings" onClick={() => setState({ settingsOpen: true })} />
      <button className="btn primary" onClick={() => { engine.pause(); setState({ exportOpen: true }); }}><Icon name="export" size={16} /> Export</button>
    </header>
  );
}

const SHORTCUTS: [string, string][] = [
  ['Space', 'Play or pause'], ['S or Ctrl+B', 'Split at playhead'], ['Q / W', 'Trim the start / end of the selection to the playhead'],
  ['[ / ]', 'Jump to previous / next cut or marker'],
  ['Ctrl+K', 'Find any command by name'], ['I / O', 'Start / end the work area at the playhead'], ['X', 'Clear the work area'],
  [', / .', 'Nudge the selection one frame left / right (Shift: ten)'],
  ['Delete', 'Delete selection'], ['Shift+Delete', 'Delete and close the gap'],
  ['Ctrl+Z / Ctrl+Y', 'Undo / redo'], ['Ctrl+C / Ctrl+V', 'Copy / paste clips'],
  ['Ctrl+Shift+C / V', 'Copy / paste clip attributes (colour, effects, transform)'],
  ['Ctrl+D', 'Duplicate'], ['Ctrl+A', 'Select all'],
  ['Ctrl+S', 'Save now'], ['Ctrl+E', 'Export'], ['M', 'Add marker'], ['J / K / L', 'Back 1s / pause / play'], ['← / →', 'Step one frame (Shift: ten)'],
  ['Home / End', 'Go to start / end'], ['+ / −', 'Zoom timeline'], ['Esc', 'Leave a text box'],
];

function SettingsDialog() {
  const settings = useStore((s) => s.settings);
  const close = () => setState({ settingsOpen: false });
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape' && !getState().confirm) close(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);
  return (
    <div className="scrim" onPointerDown={(e) => { if (e.target === e.currentTarget) close(); }}>
      <div className="modal settings" role="dialog" aria-modal="true" aria-label="Settings">
        <div className="row"><h2 style={{ margin: 0 }}>Settings</h2><span className="spacer" /><IconBtn name="close" title="Close (Esc)" onClick={close} /></div>
        <div className="cat">Saving</div>
        <div className="muted" style={{ fontSize: 12, marginBottom: 4 }}>Projects save as you edit, when you go back to the home screen, and when you close FloraLeaf. The previous save is kept as a backup.</div>
        <Check label="Reopen the project I was editing when FloraLeaf starts" checked={settings.reopenLast} onChange={(v) => saveSettings({ reopenLast: v })} />
        <div className="cat">Preview and export</div>
        <Row label="Quality">
          <select aria-label="Default preview quality" value={settings.previewQuality} onChange={(e) => { const q = Number(e.target.value); saveSettings({ previewQuality: q }); setState({ quality: q }); }}>
            <option value={1}>Full resolution</option><option value={0.5}>Half (smoother)</option><option value={0.25}>Quarter (fastest)</option>
          </select>
        </Row>
        <Check label="Play a short sound when an export finishes" checked={settings.exportChime} onChange={(v) => saveSettings({ exportChime: v })} />
        <div className="cat">New projects</div>
        <Row label="Canvas">
          <select aria-label="Default canvas" value={settings.defaultRatio} onChange={(e) => saveSettings({ defaultRatio: e.target.value })}>
            {RATIOS.map((r) => <option key={r.label} value={r.label}>{r.label} ({r.w}×{r.h})</option>)}
          </select>
        </Row>
        <Row label="Frame rate">
          <select aria-label="Default frame rate" value={settings.defaultFps} onChange={(e) => saveSettings({ defaultFps: Number(e.target.value) })}>
            {[24, 25, 30, 50, 60].map((f) => <option key={f} value={f}>{f} fps</option>)}
          </select>
        </Row>
        <div className="cat">My fonts</div>
        <FontLibrary />
        <div className="cat">Keyboard shortcuts</div>
        <div className="keys">{SHORTCUTS.map(([k, d]) => <div key={k}><kbd>{k}</kbd><span>{d}</span></div>)}</div>
        <div className="muted" style={{ fontSize: 12, marginTop: 14 }}>FloraLeaf works offline. No account, and nothing leaves this computer.</div>
      </div>
    </div>
  );
}

function ConfirmDialog() {
  const confirm = useStore((s) => s.confirm);
  const ok = useRef<HTMLButtonElement>(null);
  useEffect(() => { ok.current?.focus(); }, [confirm]);
  if (!confirm) return null;
  return (
    <div className="scrim" style={{ zIndex: 60 }} onPointerDown={(e) => { if (e.target === e.currentTarget) answerConfirm(false); }}
      onKeyDown={(e) => { if (e.key === 'Escape') { e.stopPropagation(); answerConfirm(false); } }}>
      <div className="modal" role="alertdialog" aria-modal="true" aria-label={confirm.action} style={{ width: 400 }}>
        <div>{confirm.message}</div>
        <div className="row" style={{ marginTop: 16, justifyContent: 'flex-end' }}>
          <button className="btn" onClick={() => answerConfirm(false)}>Cancel</button>
          <button ref={ok} className="btn danger-solid" onClick={() => answerConfirm(true)}>{confirm.action}</button>
        </div>
      </div>
    </div>
  );
}

/** Text-like controls keep their keys. Buttons, checkboxes and sliders do not block shortcuts. */
function isTyping(el: Element | null) {
  if (!el) return false;
  if (el instanceof HTMLTextAreaElement || el instanceof HTMLSelectElement || (el as HTMLElement).isContentEditable) return true;
  return el instanceof HTMLInputElement && !['checkbox', 'radio', 'range', 'button', 'color'].includes(el.type);
}

function useShortcuts() {
  useEffect(() => {
    const step = () => 1 / getState().project.fps;
    const onKey = (e: KeyboardEvent) => {
      const s = getState();
      if (s.view !== 'editor' || s.exportOpen || s.settingsOpen || s.confirm || s.paletteOpen) return;
      const ctrl = e.ctrlKey || e.metaKey;
      const k = e.key.toLowerCase();
      const run = (fn: () => void) => { e.preventDefault(); fn(); };
      // The command palette opens from anywhere in the editor, even from a text box.
      if (ctrl && !e.shiftKey && !e.altKey && k === 'k') return run(() => { engine.pause(); setState({ paletteOpen: true }); });
      if (isTyping(e.target as Element)) {
        if (e.key === 'Escape') (e.target as HTMLElement).blur();
        return;
      }
      if (e.code === 'Space') return run(() => engine.toggle());
      if (ctrl && k === 'z') return run(e.shiftKey ? redo : undo);
      if (ctrl && k === 'y') return run(redo);
      if (ctrl && e.shiftKey && k === 'c') return run(copyAttributes);
      if (ctrl && e.shiftKey && k === 'v') return run(() => pasteAttributes());
      if (ctrl && k === 'c') return run(copySelected);
      if (ctrl && k === 'v') return run(pasteClips);
      if (ctrl && k === 'd') return run(duplicateSelected);
      if (ctrl && k === 'b') return run(splitAtPlayhead);
      if (ctrl && k === 'e') return run(() => { engine.pause(); setState({ exportOpen: true }); });
      if (ctrl && k === 's') return run(() => { saveNow().then(() => toast('Saved')).catch((err) => toast(`Save failed: ${err.message}`)); });
      if (ctrl && k === 'a') return run(() => {
        const locked = new Set(s.project.tracks.filter((t) => t.locked).map((t) => t.id));
        setState({ selection: s.project.clips.filter((c) => !locked.has(c.trackId)).map((c) => c.id) });
      });
      if (ctrl || e.altKey) return;
      if (k === '[') return run(() => jumpToCut(-1));
      if (k === ']') return run(() => jumpToCut(1));
      if (k === 's') return run(splitAtPlayhead);
      if (k === 'q') return run(() => trimToPlayhead('start'));
      if (k === 'w') return run(() => trimToPlayhead('end'));
      if (k === 'delete' || k === 'backspace') return run(() => deleteSelected(e.shiftKey));
      if (k === 'm') return run(() => addMarker());
      if (k === 'i') return run(() => setWorkAreaPoint('in'));
      if (k === 'o') return run(() => setWorkAreaPoint('out'));
      if (k === 'x') return run(clearWorkArea);
      if (k === ',' || k === '<') return run(() => nudgeSelected(e.shiftKey ? -10 : -1));
      if (k === '.' || k === '>') return run(() => nudgeSelected(e.shiftKey ? 10 : 1));
      if (k === 'k') return run(() => engine.pause());
      if (k === 'l') return run(() => engine.play());
      if (k === 'j') return run(() => engine.seek(transport.time - 1));
      if (k === 'escape') return run(() => setState({ selection: [] }));
      if (k === 'arrowleft') return run(() => engine.seek(transport.time - step() * (e.shiftKey ? 10 : 1)));
      if (k === 'arrowright') return run(() => engine.seek(transport.time + step() * (e.shiftKey ? 10 : 1)));
      if (k === 'home') return run(() => engine.seek(0));
      if (k === 'end') return run(() => engine.seek(projectDuration(s.project)));
      if (k === '=' || k === '+') return run(() => setState({ zoom: Math.min(400, s.zoom * 1.25) }));
      if (k === '-') return run(() => setState({ zoom: Math.max(1, s.zoom / 1.25) }));
    };
    // After choosing from a dropdown or ticking a box, give the keyboard back to the editor.
    const onChange = (e: Event) => {
      const t = e.target as HTMLElement;
      if (t instanceof HTMLSelectElement || (t instanceof HTMLInputElement && ['checkbox', 'radio', 'color'].includes(t.type))) t.blur();
    };
    window.addEventListener('keydown', onKey);
    document.addEventListener('change', onChange);
    return () => { window.removeEventListener('keydown', onKey); document.removeEventListener('change', onChange); };
  }, []);
}

function Editor() {
  // The timeline keeps the height it was last dragged to.
  const [tlHeight, setTl] = useState(() => Math.min(Math.max(170, window.innerHeight - 300), Math.max(170, getState().settings.timelineHeight || 320)));
  const drag = useRef<{ y: number; h: number } | null>(null);
  const exportOpen = useStore((s) => s.exportOpen);
  const paletteOpen = useStore((s) => s.paletteOpen);
  return (
    <div className="editor" style={{ '--tl-h': `${tlHeight}px` } as React.CSSProperties}
      onDragOver={(e) => e.preventDefault()}
      onDrop={(e) => { e.preventDefault(); if (e.dataTransfer.files.length) importFiles([...e.dataTransfer.files]); }}>
      <TopBar />
      <div className="workspace">
        <LeftPanel />
        <Stage />
        <Inspector />
      </div>
      <div className="splitter" role="separator" aria-label="Resize timeline"
        onPointerDown={(e) => { drag.current = { y: e.clientY, h: tlHeight }; (e.target as Element).setPointerCapture(e.pointerId); }}
        onPointerMove={(e) => { if (drag.current) setTl(Math.min(window.innerHeight - 300, Math.max(170, drag.current.h - (e.clientY - drag.current.y)))); }}
        onPointerUp={() => { if (drag.current && drag.current.h !== tlHeight) saveSettings({ timelineHeight: tlHeight }); drag.current = null; }} />
      <Timeline />
      {exportOpen && <ExportDialog />}
      {paletteOpen && <CommandPalette />}
    </div>
  );
}

/**
 * The window's close button was pressed. Inside a project (or another screen) it saves and
 * goes back to Home; on Home, or when the whole app is quitting, it saves and closes.
 * The desktop app waits for this.
 */
async function prepareToClose(quitting: boolean) {
  const s = getState();
  if (!quitting && s.view !== 'home') {
    // An export in progress or an open question keeps the user where they are.
    if (s.exportOpen || s.confirm) {
      if (s.exportOpen) toast('Finish or close the export first');
      window.floraleaf?.closeCancel();
      return;
    }
    try {
      if (s.view === 'editor') { await leaveEditor('home'); toast('Project saved'); }
      else setState({ view: 'home' });
    } catch (e) { console.error(e); }
    window.floraleaf?.closeCancel();
    return;
  }
  try {
    if (s.view === 'editor') { engine.pause(); await flushSave(); }
    await saveSettings({ lastProjectId: s.view === 'editor' ? s.project.id : '' });
  } catch (e) { console.error(e); }
  window.floraleaf?.closeReady();
}

/** Open a project file handed over by Explorer, or the project left open last time. */
async function restoreSession(reopen: boolean, lastId: string) {
  const d = window.floraleaf;
  const file = await d?.takeOpenFile().catch(() => null);
  if (file) { await importProjectText(file.text, file.name).catch((e) => toast(e.message)); return; }
  // Test runs start on the home screen every time.
  if (!reopen || !lastId || (d && 'e2eShot' in d)) return;
  const p = (await listProjects()).find((x) => x.id === lastId);
  if (!p || getState().view !== 'home') return;
  await rehydrate(p);
  openProject(p);
  toast(`Reopened "${p.name}" where you left off`);
}

/** Shows a way back instead of a blank window if part of the interface fails to draw. */
class Recover extends Component<{ children: ReactNode }, { error: Error | null }> {
  state = { error: null as Error | null };
  static getDerivedStateFromError(error: Error) { return { error }; }
  componentDidCatch(error: Error) {
    console.error(error);
    // Whatever was being edited is written to disk straight away.
    flushSave().catch(console.error);
  }
  render() {
    if (!this.state.error) return this.props.children;
    const retry = () => this.setState({ error: null });
    return (
      <div className="recover" role="alert">
        <img src="./logo.png" alt="" width={56} />
        <h2>Something went wrong on this screen</h2>
        <p className="muted">Your project has been saved. You can try again, or go back to your projects.</p>
        <code>{this.state.error.message}</code>
        <div className="row" style={{ justifyContent: 'center', marginTop: 14 }}>
          <button className="btn" onClick={() => { setState({ view: 'home', selection: [] }); retry(); }}>Back to projects</button>
          <button className="btn primary" onClick={retry}>Try again</button>
        </div>
      </div>
    );
  }
}

export function App() {
  const view = useStore((s) => s.view);
  const message = useStore((s) => s.toast);
  const busy = useStore((s) => s.busy);
  const settingsOpen = useStore((s) => s.settingsOpen);
  useShortcuts();
  useEffect(() => {
    loadSettings().then((st) => restoreSession(st.reopenLast, st.lastProjectId)).catch(console.error);
    loadFonts().catch(console.error);
    loadUserFonts().catch(console.error);
    // The desktop app draws its own title bar beside the real Windows buttons.
    if (window.floraleaf) document.body.classList.add('native-titlebar');
    setAutosave((p) => saveProject(p));
    window.floraleaf?.onBeforeClose((quitting) => { prepareToClose(quitting); });
    window.floraleaf?.onOpenFile(() => {
      window.floraleaf!.takeOpenFile().then(async (f) => {
        if (!f) return;
        if (getState().view === 'editor') await leaveEditor('home');
        await importProjectText(f.text, f.name);
      }).catch((e) => toast(e.message));
    });
    const stopDrop = (e: DragEvent) => e.preventDefault();
    // In a plain browser there is no close handshake, so save what we can.
    const onClose = () => { flushSave(); };
    window.addEventListener('dragover', stopDrop);
    window.addEventListener('drop', stopDrop);
    window.addEventListener('beforeunload', onClose);
    return () => {
      window.removeEventListener('dragover', stopDrop);
      window.removeEventListener('drop', stopDrop);
      window.removeEventListener('beforeunload', onClose);
    };
  }, []);
  return (
    <>
      <Recover key={view}>
        {view === 'home' && <Home />}
        {view === 'editor' && <Editor />}
      </Recover>
      {settingsOpen && <SettingsDialog />}
      <ConfirmDialog />
      {busy && <div className="busy" role="status">{busy}…</div>}
      {message && <div className="toast" role="status">{message}</div>}
    </>
  );
}
