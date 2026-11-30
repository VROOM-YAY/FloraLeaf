// Templates the user saves from their own clips, available in every project.
import { useEffect, useState } from 'react';
import type { Clip, MediaAsset } from '../model/types';
import { askConfirm, getState, setState, toast, transport, update, useStore } from '../model/store';
import { uid } from '../model/defaults';
import { clipEnd } from '../model/time';
import { trackKindFor, trackWithRoom } from '../model/ops';
import { Icon } from './widgets';

export interface UserTemplate {
  id: string;
  name: string;
  createdAt: number;
  duration: number;
  /** Clips with start times relative to the template's start. */
  clips: Clip[];
  /** Files the clips use. Only the path is kept; the file is looked up again on insert. */
  media: Pick<MediaAsset, 'id' | 'name' | 'kind' | 'path' | 'duration' | 'width' | 'height' | 'hasAudio' | 'thumb'>[];
}

const LOCAL_KEY = 'floraleaf.templates';

async function loadTemplates(): Promise<UserTemplate[]> {
  try {
    const d = window.floraleaf;
    const raw = d ? await d.getLibrary('templates') : JSON.parse(localStorage.getItem(LOCAL_KEY) ?? '[]');
    return Array.isArray(raw) ? raw as UserTemplate[] : [];
  } catch { return []; }
}

async function storeTemplates(list: UserTemplate[]) {
  const d = window.floraleaf;
  if (d) await d.setLibrary('templates', list);
  else localStorage.setItem(LOCAL_KEY, JSON.stringify(list));
  window.dispatchEvent(new Event('fl-templates'));
}

export async function saveSelectionAsTemplate(name: string) {
  const { project, selection } = getState();
  const picked = project.clips.filter((c) => selection.includes(c.id));
  if (!picked.length) throw new Error('Select the clips to save first (Ctrl+click picks several)');
  const t0 = Math.min(...picked.map((c) => c.start));
  const mediaIds = new Set(picked.map((c) => c.mediaId).filter(Boolean) as string[]);
  const media = project.media.filter((m) => mediaIds.has(m.id) && m.path)
    .map(({ id, name: n, kind, path, duration, width, height, hasAudio }) => ({ id, name: n, kind, path, duration, width, height, hasAudio }));
  // Clips whose file only exists in this browser session can't be reused later.
  const clips = picked.filter((c) => !c.mediaId || media.some((m) => m.id === c.mediaId)).map((c) => ({ ...structuredClone(c), start: c.start - t0 }));
  const skipped = picked.length - clips.length;
  const tpl: UserTemplate = {
    id: uid('tpl'), name: name.trim() || 'My template', createdAt: Date.now(),
    duration: Math.max(...clips.map((c) => clipEnd(c))), clips, media,
  };
  await storeTemplates([tpl, ...(await loadTemplates())]);
  return { tpl, skipped };
}

export async function insertTemplate(tpl: UserTemplate) {
  const d = window.floraleaf;
  const at = transport.time;
  const assets = new Map<string, MediaAsset>();
  const missing: string[] = [];
  const project = getState().project;
  for (const m of tpl.media) {
    const already = project.media.find((x) => x.path && x.path === m.path && !x.missing);
    if (already) { assets.set(m.id, already); continue; }
    if (!d || !m.path || !await d.mediaExists(m.path)) { missing.push(m.name); continue; }
    assets.set(m.id, { ...m, id: uid('media'), src: await d.mediaUrl(m.path) } as MediaAsset);
  }
  const ids: string[] = [];
  update((p) => {
    for (const a of assets.values()) if (!p.media.some((x) => x.id === a.id)) p.media.push(a);
    for (const src of tpl.clips) {
      if (src.mediaId && !assets.has(src.mediaId)) continue;
      const c: Clip = structuredClone(src);
      c.id = uid('clip');
      c.start = at + src.start;
      if (src.mediaId) c.mediaId = assets.get(src.mediaId)!.id;
      // Visual clips go on overlay tracks, so the template never reshuffles the main story.
      const kind = trackKindFor(c.type);
      c.trackId = trackWithRoom(p, kind, c.start, c.duration, kind === 'video').id;
      p.clips.push(c);
      ids.push(c.id);
    }
  });
  setState({ selection: ids });
  if (missing.length) toast(`Added. ${missing.length} file${missing.length > 1 ? 's' : ''} could not be found: ${missing.join(', ')}`);
  else toast(`${tpl.name} added at the playhead`);
}

export function MyTemplates() {
  const [list, setList] = useState<UserTemplate[]>([]);
  const [name, setName] = useState('');
  const count = useStore((s) => s.selection.length);
  useEffect(() => {
    const refresh = () => { loadTemplates().then(setList); };
    refresh();
    window.addEventListener('fl-templates', refresh);
    return () => window.removeEventListener('fl-templates', refresh);
  }, []);
  const save = async () => {
    try {
      const { tpl, skipped } = await saveSelectionAsTemplate(name);
      setName('');
      toast(skipped ? `Saved "${tpl.name}". ${skipped} clip${skipped > 1 ? 's' : ''} without a file on disk were left out.` : `Saved "${tpl.name}" to My templates`);
    } catch (e) { toast((e as Error).message); }
  };
  const remove = async (t: UserTemplate) => {
    if (!await askConfirm(`Delete the template "${t.name}"? Projects that used it are not changed.`, 'Delete template')) return;
    await storeTemplates(list.filter((x) => x.id !== t.id));
  };
  return (
    <>
      <div className="cat">My templates</div>
      <div className="row" style={{ marginBottom: 6 }}>
        <input type="text" aria-label="Template name" placeholder={count ? `Name for ${count} selected clip${count > 1 ? 's' : ''}` : 'Select clips, then name them'} value={name} onChange={(e) => setName(e.target.value)}
          onKeyDown={(e) => { if (e.key === 'Enter' && count) save(); }} />
        <button className="btn" onClick={save} disabled={!count}><Icon name="save" size={14} /> Save</button>
      </div>
      {list.length === 0 && <div className="muted" style={{ fontSize: 12 }}>Save titles, stickers, effects and clips you reuse. They show up here in every project.</div>}
      {list.map((t) => (
        <div key={t.id} className="row" style={{ marginBottom: 4 }}>
          <button className="chip" style={{ flex: 1, textAlign: 'left' }} title={`${t.clips.length} clips, ${t.duration.toFixed(1)}s`} onClick={() => insertTemplate(t).catch((e) => toast(e.message))}>
            {t.name} <span className="muted">· {t.clips.length} clip{t.clips.length > 1 ? 's' : ''} · {t.duration.toFixed(1)}s</span>
          </button>
          <button className="chip" aria-label={`Delete template ${t.name}`} onClick={() => remove(t)}>✕</button>
        </div>
      ))}
    </>
  );
}
