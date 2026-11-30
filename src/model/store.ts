import { useSyncExternalStore } from 'react';
import type { Project } from './types';
import { makeProject } from './defaults';

export type View = 'home' | 'editor';
export type LeftTab = 'media' | 'audio' | 'text' | 'motion' | 'stickers' | 'effects' | 'transitions' | 'filters' | 'captions' | 'split' | 'record' | 'adjust' | 'templates' | 'smart';

export interface AdjustPreset { name: string; color: Record<string, number>; }

export interface AppSettings {
  previewQuality: number; defaultRatio: string; defaultFps: number; adjustPresets: AdjustPreset[];
  /** Open the project that was being edited when FloraLeaf closed. */
  reopenLast: boolean;
  /** Project open in the editor when the app last closed, or '' from the home screen. */
  lastProjectId: string;
  /** Play a short chime when an export finishes. */
  exportChime: boolean;
  /** Height of the timeline in the editor, in pixels. */
  timelineHeight: number;
}

export interface UiState {
  view: View;
  project: Project;
  selection: string[];
  leftTab: LeftTab;
  zoom: number;          // pixels per second
  toast: string;
  busy: string;          // label for a running analysis task
  exportOpen: boolean;
  safeZones: boolean;
  scopes: boolean;
  quality: number;       // preview render scale
  playerSrc: { src: string; name: string; kind: string } | null;
  canUndo: boolean;
  canRedo: boolean;
  settingsOpen: boolean;
  settings: AppSettings;
  confirm: { message: string; action: string } | null;
  /** Motion-tracking patch shown on the preview, in fractions of the clip's frame. */
  trackBox: { clipId: string; x: number; y: number; w: number } | null;
  /** Clip whose chroma-key colour is being picked from the preview, if any. */
  chromaPick: string | null;
  saveStatus: 'saved' | 'saving' | 'unsaved';
  savedAt: number;
  /** The command palette (Ctrl+K) is showing. */
  paletteOpen: boolean;
  /** Playback starts again when it reaches the end, or the end of the work area. */
  loop: boolean;
}

export const DEFAULT_SETTINGS: AppSettings = {
  previewQuality: 0.5, defaultRatio: '16:9', defaultFps: 30, adjustPresets: [],
  reopenLast: true, lastProjectId: '', exportChime: true, timelineHeight: 320,
};

let state: UiState = {
  view: 'home', project: makeProject(), selection: [], leftTab: 'media', zoom: 60, toast: '', busy: '',
  exportOpen: false, safeZones: false, scopes: false, quality: 0.5, playerSrc: null, canUndo: false, canRedo: false,
  settingsOpen: false, settings: { ...DEFAULT_SETTINGS },
  confirm: null, trackBox: null, chromaPick: null, saveStatus: 'saved', savedAt: 0,
  paletteOpen: false, loop: false,
};

const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());

export const getState = () => state;
export function setState(patch: Partial<UiState>) { state = { ...state, ...patch }; emit(); }
export const subscribe = (l: () => void) => { listeners.add(l); return () => { listeners.delete(l); }; };
export function useStore<T>(sel: (s: UiState) => T): T {
  return useSyncExternalStore(subscribe, () => sel(state));
}

// ---- Project history -------------------------------------------------------

const MAX_HISTORY = 100;
let past: Project[] = [];
let future: Project[] = [];
let gestureBase: Project | null = null;
const clone = <T,>(v: T): T => structuredClone(v);
const flags = () => ({ canUndo: past.length > 0, canRedo: future.length > 0 });

let autosave: (p: Project) => Promise<void> = async () => {};
let saveTimer = 0;
/** True while the open project has edits that are not on disk yet. */
let dirty = false;
let saving: Promise<void> = Promise.resolve();
export function setAutosave(fn: (p: Project) => Promise<void>) { autosave = fn; }
export const isDirty = () => dirty;

function runSave() {
  saveTimer = 0;
  if (!dirty) return saving;
  dirty = false;
  const snapshot = state.project;
  setState({ saveStatus: 'saving' });
  saving = saving.catch(() => {}).then(() => autosave(snapshot)).then(
    () => { if (!dirty) setState({ saveStatus: 'saved', savedAt: Date.now() }); },
    (e) => { dirty = true; setState({ saveStatus: 'unsaved' }); console.error(e); toast(`Could not save: ${(e as Error).message}`); },
  );
  return saving;
}

function scheduleSave() {
  dirty = true;
  if (state.saveStatus !== 'unsaved') setState({ saveStatus: 'unsaved' });
  clearTimeout(saveTimer);
  saveTimer = window.setTimeout(runSave, 800);
}

/** Mark the open project as needing a save, for example a brand new project. */
export function markDirty() { scheduleSave(); }

/** Write pending changes now and wait for them, for moments like closing the window. */
export function flushSave(): Promise<void> {
  clearTimeout(saveTimer);
  return runSave();
}

export function resetHistory() {
  past = []; future = []; gestureBase = null;
  clearTimeout(saveTimer); saveTimer = 0; dirty = false;
  setState({ ...flags(), saveStatus: 'saved', savedAt: state.project.updatedAt });
}

/** Change derived data, such as a detected "no audio" flag, without an undo step. */
export function patchProject(fn: (p: Project) => void) {
  const next = clone(state.project);
  fn(next);
  state = { ...state, project: next };
  emit();
  scheduleSave();
}

let confirmResolve: ((ok: boolean) => void) | null = null;

/** In-app confirmation. Native dialogs break text-box focus in the embedded browser on Windows. */
export function askConfirm(message: string, action: string) {
  confirmResolve?.(false);
  setState({ confirm: { message, action } });
  return new Promise<boolean>((resolve) => { confirmResolve = resolve; });
}

export function answerConfirm(ok: boolean) {
  confirmResolve?.(ok);
  confirmResolve = null;
  setState({ confirm: null });
}

/** One undoable edit. */
export function update(fn: (p: Project) => void) {
  // A control can unmount mid-gesture without its blur firing, so close any open gesture first.
  endGesture();
  const next = clone(state.project);
  fn(next);
  next.updatedAt = Date.now();
  past.push(state.project);
  if (past.length > MAX_HISTORY) past.shift();
  future = [];
  state = { ...state, project: next, ...flags() };
  emit();
  scheduleSave();
}

/** Start a continuous edit, such as a drag or slider move. */
export function beginGesture() { if (!gestureBase) gestureBase = state.project; }

/** Apply a step of a continuous edit. It joins history once on endGesture. */
export function updateLive(fn: (p: Project) => void) {
  if (!gestureBase) gestureBase = state.project;
  const next = clone(state.project);
  fn(next);
  state = { ...state, project: next };
  emit();
}

export function endGesture() {
  if (!gestureBase) return;
  if (gestureBase !== state.project) {
    past.push(gestureBase);
    if (past.length > MAX_HISTORY) past.shift();
    future = [];
    state.project.updatedAt = Date.now();
    scheduleSave();
  }
  gestureBase = null;
  setState(flags());
}

export function undo() {
  const prev = past.pop();
  if (!prev) return;
  future.push(state.project);
  state = { ...state, project: prev, ...flags() };
  emit();
  scheduleSave();
}

export function redo() {
  const next = future.pop();
  if (!next) return;
  past.push(state.project);
  state = { ...state, project: next, ...flags() };
  emit();
  scheduleSave();
}

export function toast(msg: string) {
  setState({ toast: msg });
  window.setTimeout(() => { if (state.toast === msg) setState({ toast: '' }); }, 3500);
}

/** Run a long analysis with a busy label, and report failure as a toast. */
export async function withBusy<T>(label: string, fn: () => Promise<T>): Promise<T | undefined> {
  setState({ busy: label });
  try { return await fn(); }
  catch (e) { console.error(e); toast(`${label} failed: ${(e as Error).message}`); return undefined; }
  finally { setState({ busy: '' }); }
}

// ---- Transport: changes every frame, so it stays outside React state ---------

type TimeListener = (t: number) => void;
const timeListeners = new Set<TimeListener>();
export const transport = {
  time: 0,
  playing: false,
  set(t: number) { this.time = t; timeListeners.forEach((l) => l(t)); },
  subscribe(l: TimeListener) { timeListeners.add(l); return () => { timeListeners.delete(l); }; },
};
