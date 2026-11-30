import type { Project } from './types';
import { RATIOS, makeProject } from './defaults';
import { DEFAULT_SETTINGS, setState, type AppSettings } from './store';

export type Settings = AppSettings;

const DEFAULTS: Settings = DEFAULT_SETTINGS;
const KEY = 'floraleaf.settings';

let current: Settings = { ...DEFAULTS };
export const getSettings = () => current;

export async function loadSettings(): Promise<Settings> {
  const d = window.floraleaf;
  let saved: Partial<Settings> = {};
  try { saved = d ? await d.getSettings() as Partial<Settings> : JSON.parse(localStorage.getItem(KEY) ?? '{}'); } catch { /* use defaults */ }
  current = { ...DEFAULTS, ...saved };
  setState({ quality: current.previewQuality, settings: current });
  return current;
}

export function saveSettings(patch: Partial<Settings>): Promise<void> {
  current = { ...current, ...patch };
  setState({ settings: current });
  const d = window.floraleaf;
  if (d) return d.saveSettings(current).catch(console.error);
  try { localStorage.setItem(KEY, JSON.stringify(current)); } catch { /* storage unavailable */ }
  return Promise.resolve();
}

/** A new project using the defaults chosen in Settings. */
export function newProject(name?: string): Project {
  const p = makeProject(name);
  const ratio = RATIOS.find((r) => r.label === current.defaultRatio) ?? RATIOS[0];
  p.width = ratio.w; p.height = ratio.h; p.fps = current.defaultFps;
  return p;
}
