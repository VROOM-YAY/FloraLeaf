import type { Clip, Marker, MediaAsset, Project, SpeedPoint, Track, TrackKind } from './types';
import { makeClip, makeTrack, uid } from './defaults';
import { clamp, clipEnd, curveAverage, curveProgress, evalProp, subCurve } from './time';
import { getState, setState, toast, transport, update } from './store';

export const trackKindFor = (c: Clip['type']): TrackKind =>
  c === 'audio' ? 'audio' : c === 'text' ? 'text' : c === 'effect' || c === 'filter' || c === 'adjust' ? 'fx' : 'video';

export const trackClips = (p: Project, trackId: string) =>
  p.clips.filter((c) => c.trackId === trackId).sort((a, b) => a.start - b.start);

/** The bottom video track carries the main story and honours the magnet. */
export function mainTrack(p: Project): Track | undefined {
  const v = p.tracks.filter((t) => t.kind === 'video');
  return v[v.length - 1];
}

/** Close gaps on the main track when the magnet is on. */
export function packMain(p: Project) {
  if (!p.magnet) return;
  const main = mainTrack(p);
  if (!main) return;
  let t = 0;
  for (const c of trackClips(p, main.id)) { c.start = t; t = clipEnd(c); }
}

function isFree(p: Project, trackId: string, start: number, dur: number, ignore: Set<string>) {
  return !p.clips.some((c) => c.trackId === trackId && !ignore.has(c.id) && start < clipEnd(c) - 1e-4 && start + dur > c.start + 1e-4);
}

/** Remove empty extra tracks, always keeping the main track and one audio track. */
export function tidyTracks(p: Project) {
  const main = mainTrack(p);
  const used = new Set(p.clips.map((c) => c.trackId));
  const keptEmpty = new Set<TrackKind>();
  p.tracks = p.tracks.filter((t) => {
    if (t.id === main?.id || used.has(t.id) || t.locked) return true;
    if (t.kind === 'fx') return false;
    // Keep one empty track of a kind only when that kind has no other track in use.
    const kindInUse = p.tracks.some((o) => o.kind === t.kind && (used.has(o.id) || o.id === main?.id));
    if (kindInUse || keptEmpty.has(t.kind)) return false;
    keptEmpty.add(t.kind);
    return true;
  });
}

/** Find or make a track of `kind` with room at `start`. Overlays never land on the main track. */
export function trackWithRoom(p: Project, kind: TrackKind, start: number, dur: number, overlay = false): Track {
  const main = mainTrack(p);
  const candidates = p.tracks.filter((t) => t.kind === kind && !t.locked && !(overlay && t.id === main?.id));
  const found = [...candidates].reverse().find((t) => isFree(p, t.id, start, dur, new Set()));
  if (found) return found;
  const count = p.tracks.filter((t) => t.kind === kind).length + 1;
  const track = makeTrack(kind, count);
  // Audio tracks stay below the visual stack; visual tracks stack on top of it.
  if (kind === 'audio') p.tracks.push(track);
  else if (kind === 'fx') p.tracks.unshift(track);
  else {
    const first = p.tracks.findIndex((t) => t.kind === kind);
    p.tracks.splice(first < 0 ? 0 : first, 0, track);
  }
  return track;
}

export function addMediaToTimeline(asset: MediaAsset, at?: number, trackId?: string) {
  const dur = asset.kind === 'image' ? 5 : asset.duration;
  update((p) => {
    const kind: TrackKind = asset.kind === 'audio' ? 'audio' : 'video';
    let target = trackId ? p.tracks.find((t) => t.id === trackId) : undefined;
    let start = at ?? transport.time;
    if (!target) {
      if (kind === 'video') {
        const main = mainTrack(p) ?? trackWithRoom(p, 'video', 0, dur);
        target = main;
        if (at === undefined) start = trackClips(p, main.id).reduce((m, c) => Math.max(m, clipEnd(c)), 0);
      } else target = trackWithRoom(p, kind, start, dur);
    }
    const clip = makeClip(asset.kind, target.id, start, dur, { mediaId: asset.id, name: asset.name, in: 0, srcDur: dur });
    if (!isFree(p, target.id, start, dur, new Set())) {
      if (target.id === mainTrack(p)?.id && p.magnet) {
        // Insert on the main track and let later clips ripple along.
        const after = trackClips(p, target.id).filter((c) => clipEnd(c) > start);
        if (after[0]) clip.start = after[0].start - 0.001;
      } else clip.trackId = trackWithRoom(p, kind, start, dur).id;
    }
    p.clips.push(clip);
    packMain(p);
  });
}

export function addClipOfType(type: Clip['type'], over: Partial<Clip>, duration = 5) {
  let id = '';
  update((p) => {
    const start = transport.time;
    const track = trackWithRoom(p, trackKindFor(type), start, duration, type === 'sticker' || type === 'motion');
    const clip = makeClip(type, track.id, start, duration, over);
    id = clip.id;
    p.clips.push(clip);
  });
  setState({ selection: [id] });
  return id;
}

export function deleteSelected(ripple = false) {
  const { project, selection } = getState();
  const locked = new Set(project.tracks.filter((t) => t.locked).map((t) => t.id));
  const sel = new Set(project.clips.filter((c) => selection.includes(c.id) && !locked.has(c.trackId)).map((c) => c.id));
  if (!sel.size) return;
  update((p) => {
    // Last first, so each gap closes without disturbing the ones before it.
    for (const c of p.clips.filter((x) => sel.has(x.id)).sort((a, b) => b.start - a.start)) {
      if (ripple) {
        for (const o of p.clips) if (o.trackId === c.trackId && !sel.has(o.id) && o.start >= clipEnd(c) - 1e-4) o.start -= c.duration;
      }
    }
    p.clips = p.clips.filter((c) => !sel.has(c.id));
    packMain(p);
    tidyTracks(p);
  });
  setState({ selection: [] });
}

function shiftKeyframes(clip: Clip, offset: number, duration: number) {
  for (const key of Object.keys(clip.keyframes)) {
    const kfs = clip.keyframes[key].map((k) => ({ ...k, t: k.t - offset })).filter((k) => k.t >= -1e-6 && k.t <= duration + 1e-6);
    if (kfs.length) clip.keyframes[key] = kfs;
    else delete clip.keyframes[key];
  }
}

function splitOne(p: Project, c: Clip, t: number): Clip | null {
  if (t <= c.start + 0.02 || t >= clipEnd(c) - 0.02) return null;
  const local = t - c.start;
  const ratio = local / c.duration;
  const right: Clip = structuredClone(c);
  right.id = uid('clip');
  // Bake the current value so a keyframed property does not jump at the cut.
  for (const key of Object.keys(c.keyframes)) {
    const v = evalProp(c, key, local);
    c.keyframes[key] = [...c.keyframes[key].filter((k) => k.t < local), { t: local, v, ease: 'linear' }];
    right.keyframes[key] = [{ t: local, v, ease: 'linear' }, ...right.keyframes[key].filter((k) => k.t > local)];
  }
  const span = c.srcDur;
  // With a speed ramp, source progress is not proportional to timeline position.
  const curve = c.speedCurve;
  const progress = curve ? curveProgress(curve, ratio) : ratio;
  if (curve) { c.speedCurve = subCurve(curve, 0, ratio); right.speedCurve = subCurve(curve, ratio, 1); }
  if (c.reverse) {
    right.in = c.in;
    right.srcDur = span * (1 - progress);
    c.in = c.in + right.srcDur;
    c.srcDur = span * progress;
  } else {
    c.srcDur = span * progress;
    right.in = c.in + c.srcDur;
    right.srcDur = span * (1 - progress);
  }
  right.start = t;
  right.duration = c.duration - local;
  c.duration = local;
  // The left piece still ends where the whole scene ends, so its exit moves stay put.
  if (c.motion) c.motion.tail = (c.motion.tail ?? 0) + right.duration;
  right.animIn = { ...right.animIn, kind: 'none' };
  c.animOut = { ...c.animOut, kind: 'none' };
  c.audio.fadeOut = 0;
  right.audio.fadeIn = 0;
  delete c.transition;
  shiftKeyframes(right, local, right.duration);
  p.clips.push(right);
  return right;
}

/** Split the selection at the playhead, or everything under it when nothing is selected. */
export function splitAtPlayhead() {
  const t = transport.time;
  const sel = getState().selection;
  update((p) => {
    const targets = p.clips.filter((c) => {
      const locked = p.tracks.find((tr) => tr.id === c.trackId)?.locked;
      return !locked && t > c.start && t < clipEnd(c) && (!sel.length || sel.includes(c.id));
    });
    for (const c of targets) splitOne(p, c, t);
  });
}

/**
 * Cut away the part of each selected clip before (Q) or after (W) the playhead.
 * With nothing selected, it works on the clips under the playhead on the main track.
 */
export function trimToPlayhead(side: 'start' | 'end') {
  const t = transport.time;
  const { project, selection } = getState();
  const main = mainTrack(project);
  const locked = new Set(project.tracks.filter((tr) => tr.locked).map((tr) => tr.id));
  const targets = project.clips.filter((c) => !locked.has(c.trackId) && t > c.start + 0.02 && t < clipEnd(c) - 0.02
    && (selection.length ? selection.includes(c.id) : c.trackId === main?.id));
  if (!targets.length) { toast('Put the playhead inside a clip first'); return; }
  const keep: string[] = [];
  update((p) => {
    for (const src of targets) {
      const c = p.clips.find((x) => x.id === src.id);
      if (!c) continue;
      const right = splitOne(p, c, t);
      if (!right) continue;
      if (side === 'start') {
        p.clips = p.clips.filter((x) => x.id !== c.id);
        // Keep the original id on the surviving piece, so the selection stays put.
        right.id = c.id;
        keep.push(right.id);
      } else {
        p.clips = p.clips.filter((x) => x.id !== right.id);
        keep.push(c.id);
      }
    }
    packMain(p);
  });
  setState({ selection: keep });
  if (side === 'start') {
    // The playhead follows the new start of the first trimmed clip.
    const first = getState().project.clips.find((c) => c.id === keep[0]);
    if (first) transport.set(first.start);
  }
}

export function splitClipAt(p: Project, clipId: string, times: number[]) {
  let cur = p.clips.find((c) => c.id === clipId);
  for (const t of [...times].sort((a, b) => a - b)) {
    if (!cur) break;
    cur = splitOne(p, cur, t) ?? cur;
  }
}

export function duplicateSelected() {
  const sel = getState().selection;
  const made: string[] = [];
  update((p) => {
    for (const id of sel) {
      const c = p.clips.find((x) => x.id === id);
      if (!c) continue;
      const copy = structuredClone(c);
      copy.id = uid('clip');
      copy.start = clipEnd(c);
      const kind = p.tracks.find((t) => t.id === c.trackId)!.kind;
      if (!isFree(p, c.trackId, copy.start, copy.duration, new Set())) {
        if (c.trackId === mainTrack(p)?.id && p.magnet) copy.start -= 0.001;
        else copy.trackId = trackWithRoom(p, kind, copy.start, copy.duration).id;
      }
      p.clips.push(copy);
      made.push(copy.id);
    }
    packMain(p);
  });
  setState({ selection: made });
}

let clipboard: Clip[] = [];
export function copySelected() {
  const { project, selection } = getState();
  clipboard = project.clips.filter((c) => selection.includes(c.id)).map((c) => structuredClone(c));
  if (clipboard.length) toast(`Copied ${clipboard.length} clip${clipboard.length > 1 ? 's' : ''}`);
}
export function pasteClips() {
  if (!clipboard.length) return;
  const base = Math.min(...clipboard.map((c) => c.start));
  const made: string[] = [];
  update((p) => {
    for (const src of clipboard) {
      const c = structuredClone(src);
      c.id = uid('clip');
      c.start = transport.time + (src.start - base);
      const original = p.tracks.find((t) => t.id === src.trackId);
      const kind = original?.kind ?? trackKindFor(c.type);
      if (!original || !isFree(p, original.id, c.start, c.duration, new Set())) c.trackId = trackWithRoom(p, kind, c.start, c.duration).id;
      p.clips.push(c);
      made.push(c.id);
    }
    packMain(p);
  });
  setState({ selection: made });
}

/** Constant speed. Keeps the source range and changes the timeline length. */
export function setSpeed(p: Project, c: Clip, speed: number) {
  delete c.speedCurve;
  c.speed = clamp(speed, 0.1, 100);
  retime(p, c, c.srcDur / c.speed);
}

/** Speed ramp. Timeline length follows the curve's average speed. */
export function setSpeedCurve(p: Project, c: Clip, curve: SpeedPoint[] | undefined) {
  if (!curve) { delete c.speedCurve; retime(p, c, c.srcDur / c.speed); return; }
  c.speedCurve = curve;
  retime(p, c, c.srcDur / Math.max(0.05, curveAverage(curve)));
}

function retime(p: Project, c: Clip, duration: number) {
  const ratio = duration / c.duration;
  const shift = duration - c.duration;
  const oldEnd = clipEnd(c);
  for (const key of Object.keys(c.keyframes)) c.keyframes[key] = c.keyframes[key].map((k) => ({ ...k, t: k.t * ratio }));
  c.duration = duration;
  // Later clips on the track move with it, so a slowed clip can't run into the next one.
  for (const o of p.clips) if (o.trackId === c.trackId && o.id !== c.id && o.start >= oldEnd - 1e-3) o.start += shift;
  packMain(p);
}

/** Insert a held frame of the selected video at the playhead. */
export function freezeFrame(holdSeconds = 3) {
  const { selection, project } = getState();
  const c = project.clips.find((x) => x.id === selection[0]);
  const t = transport.time;
  if (!c || c.type !== 'video' || t < c.start || t > clipEnd(c)) { toast('Select a video clip under the playhead first'); return; }
  update((p) => {
    const clip = p.clips.find((x) => x.id === c.id)!;
    const right = splitOne(p, clip, t);
    const freeze: Clip = structuredClone(clip);
    freeze.id = uid('clip');
    freeze.name = `${clip.name} (freeze)`;
    freeze.in = clip.reverse ? clip.in : clip.in + clip.srcDur;
    freeze.srcDur = 0;
    freeze.start = t;
    freeze.duration = holdSeconds;
    freeze.speed = 1;
    delete freeze.speedCurve;
    freeze.keyframes = {};
    freeze.audio.volume = 0;
    delete freeze.transition;
    p.clips.push(freeze);
    for (const o of p.clips) {
      if (o.trackId === clip.trackId && o.id !== freeze.id && o.start >= t - 1e-4 && o.id !== clip.id) o.start += holdSeconds;
    }
    if (right) right.start = t + holdSeconds;
    packMain(p);
  });
}

export function addMarker(t = transport.time, label = '', color = '#A56FFF') {
  const id = uid('mk');
  update((p) => { p.markers.push({ id, t, label, color }); });
  return id;
}

export function setKeyframe(c: Clip, key: string, local: number, v: number) {
  const list = c.keyframes[key] ?? [];
  const hit = list.find((k) => Math.abs(k.t - local) < 0.02);
  if (hit) hit.v = v;
  else list.push({ t: local, v, ease: 'inout' });
  list.sort((a, b) => a.t - b.t);
  c.keyframes[key] = list;
}

export function removeKeyframe(c: Clip, key: string, local: number) {
  const list = (c.keyframes[key] ?? []).filter((k) => Math.abs(k.t - local) >= 0.02);
  if (list.length) c.keyframes[key] = list;
  else delete c.keyframes[key];
}

/** Other clips on the same track that a dragged clip could snap to, plus markers and the playhead. */
export function snapPoints(p: Project, ignore: Set<string>): number[] {
  const pts = [0, transport.time];
  for (const c of p.clips) if (!ignore.has(c.id)) pts.push(c.start, clipEnd(c));
  for (const m of p.markers) pts.push(m.t);
  return pts;
}

export function trackAcceptsClip(track: Track, c: Clip) {
  return track.kind === trackKindFor(c.type);
}

let copiedAttr: Partial<Clip> | null = null;
export function hasClipboardAttributes() { return copiedAttr !== null; }

/** Copy look, effects, transform, and audio settings from the primary selected clip. */
export function copyAttributes() {
  const { project, selection } = getState();
  const c = project.clips.find((x) => x.id === selection[0]);
  if (!c) { toast('Select a clip to copy attributes from'); return; }
  copiedAttr = structuredClone({
    x: c.x, y: c.y, scale: c.scale, rotation: c.rotation,
    flipH: c.flipH, flipV: c.flipV, opacity: c.opacity, blend: c.blend, border: c.border,
    color: c.color, wheels: c.wheels, hsl: c.hsl, curves: c.curves,
    filterId: c.filterId, filterAmount: c.filterAmount, lutId: c.lutId, lutAmount: c.lutAmount,
    effects: c.effects, audio: c.audio, animIn: c.animIn, animOut: c.animOut, animLoop: c.animLoop,
  });
  toast(`Copied attributes from ${c.name}`);
}

/** Paste copied attributes onto all currently selected clips. */
export function pasteAttributes(parts: { color?: boolean; effects?: boolean; transform?: boolean; audio?: boolean } = { color: true, effects: true, transform: true, audio: true }) {
  if (!copiedAttr) { toast('Copy attributes from a clip first'); return; }
  const sel = getState().selection;
  if (!sel.length) { toast('Select one or more clips to paste attributes onto'); return; }
  const src = copiedAttr;
  update((p) => {
    for (const id of sel) {
      const c = p.clips.find((x) => x.id === id);
      if (!c) continue;
      if (parts.color && src.color) {
        c.color = structuredClone(src.color);
        if (src.wheels) c.wheels = structuredClone(src.wheels);
        if (src.hsl) c.hsl = structuredClone(src.hsl);
        if (src.curves) c.curves = structuredClone(src.curves);
        c.filterId = src.filterId ?? '';
        c.filterAmount = src.filterAmount ?? 1;
        c.lutId = src.lutId ?? '';
        c.lutAmount = src.lutAmount ?? 1;
      }
      if (parts.effects && src.effects) {
        c.effects = structuredClone(src.effects).map((e) => ({ ...e, id: uid('fx') }));
      }
      if (parts.transform) {
        if (src.x !== undefined) c.x = src.x;
        if (src.y !== undefined) c.y = src.y;
        if (src.scale !== undefined) c.scale = src.scale;
        if (src.rotation !== undefined) c.rotation = src.rotation;
        if (src.flipH !== undefined) c.flipH = src.flipH;
        if (src.flipV !== undefined) c.flipV = src.flipV;
        if (src.opacity !== undefined) c.opacity = src.opacity;
        if (src.blend !== undefined) c.blend = src.blend;
        if (src.border) c.border = structuredClone(src.border);
      }
      if (parts.audio && src.audio) {
        c.audio = structuredClone(src.audio);
      }
    }
  });
  toast(`Pasted attributes to ${sel.length} clip${sel.length > 1 ? 's' : ''}`);
}

/** Toggle reverse playback on selected video/audio clips. */
export function reverseSelected() {
  const { selection } = getState();
  if (!selection.length) return;
  update((p) => {
    for (const id of selection) {
      const c = p.clips.find((x) => x.id === id);
      if (c && (c.type === 'video' || c.type === 'audio')) c.reverse = !c.reverse;
    }
  });
}

/** Jump playhead to the previous or next clip edge or marker. */
export function jumpToCut(dir: -1 | 1) {
  const p = getState().project;
  const cur = transport.time;
  const pts = new Set<number>([0]);
  for (const c of p.clips) { pts.add(c.start); pts.add(clipEnd(c)); }
  for (const m of p.markers) pts.add(m.t);
  const sorted = [...pts].sort((a, b) => a - b);
  if (dir < 0) {
    const prev = [...sorted].reverse().find((t) => t < cur - 0.02);
    transport.set(prev ?? 0);
  } else {
    const next = sorted.find((t) => t > cur + 0.02);
    if (next !== undefined) transport.set(next);
  }
}

/** Clear beat markers or all timeline markers. */
export function clearMarkers(onlyBeats = false) {
  update((p) => {
    p.markers = onlyBeats ? p.markers.filter((m) => !m.beat) : [];
  });
}

export const MARKER_COLORS = ['#A56FFF', '#87AD39', '#F5C542', '#FF6B6B', '#4DB6FF', '#FF8A3D', '#F06FC2', '#E6EEF0'];

export function updateMarker(id: string, patch: Partial<Pick<Marker, 'label' | 'color' | 't'>>) {
  update((p) => { const m = p.markers.find((x) => x.id === id); if (m) Object.assign(m, patch); });
}

export function removeMarker(id: string) {
  update((p) => { p.markers = p.markers.filter((m) => m.id !== id); });
}

/** Markers the user placed, in order. Beat markers are left out. */
export const namedMarkers = (p: Project) => p.markers.filter((m) => !m.beat).sort((a, b) => a.t - b.t);

/**
 * Markers as a chapter list for a video description: one "m:ss Title" per line.
 * Video sites want the first chapter at 0:00, so one is added when the first marker is later.
 */
export function chaptersText(p: Project): string {
  const stamp = (t: number) => {
    const s = Math.floor(t + 1e-6), h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60);
    const ss = String(s % 60).padStart(2, '0');
    return h ? `${h}:${String(m).padStart(2, '0')}:${ss}` : `${m}:${ss}`;
  };
  const marks = namedMarkers(p);
  const lines = marks.map((m, i) => `${stamp(m.t)} ${m.label.trim() || `Chapter ${i + 1}`}`);
  if (marks.length && marks[0].t >= 1) lines.unshift('0:00 Start');
  return lines.join('\n');
}

// ---- Work area --------------------------------------------------------------

/** Set the work area's in or out point at the playhead (I and O). */
export function setWorkAreaPoint(side: 'in' | 'out', t = transport.time) {
  const p = getState().project;
  const dur = p.clips.reduce((m, c) => Math.max(m, clipEnd(c)), 0);
  if (dur <= 0) { toast('Add something to the timeline first'); return; }
  const at = clamp(t, 0, dur);
  const cur = p.workArea ?? { in: 0, out: dur };
  const next = side === 'in' ? { in: at, out: cur.out > at ? Math.min(cur.out, dur) : dur } : { in: cur.in < at ? cur.in : 0, out: at };
  if (next.out - next.in < 1 / p.fps) { toast(side === 'in' ? 'Move the playhead before the end to set the in point' : 'Move the playhead past the start to set the out point'); return; }
  update((q) => { q.workArea = next; });
}

export function clearWorkArea() {
  if (!getState().project.workArea) return;
  update((p) => { delete p.workArea; });
}

// ---- Selection helpers ------------------------------------------------------

const unlockedSelection = () => {
  const { project, selection } = getState();
  const locked = new Set(project.tracks.filter((t) => t.locked).map((t) => t.id));
  return project.clips.filter((c) => selection.includes(c.id) && !locked.has(c.trackId));
};

/** Move the selected clips left or right by a number of frames, when there is room. */
export function nudgeSelected(frames: number) {
  const { project } = getState();
  const main = mainTrack(project);
  // The magnet keeps the main track packed, so a nudge there would be undone straight away.
  const targets = unlockedSelection().filter((c) => !(project.magnet && c.trackId === main?.id));
  if (!targets.length) {
    if (getState().selection.length) toast('Turn the magnet off to nudge clips on the main track');
    return;
  }
  const ids = new Set(targets.map((c) => c.id));
  let dt = frames / project.fps;
  // Stop at the start of the timeline rather than refusing the move.
  dt = Math.max(dt, -Math.min(...targets.map((c) => c.start)));
  if (Math.abs(dt) < 1e-6) return;
  if (!targets.every((c) => isFree(project, c.trackId, c.start + dt, c.duration, ids))) { toast('No room to move there'); return; }
  update((p) => { for (const c of p.clips) if (ids.has(c.id)) c.start += dt; });
}

/** Select every clip that starts at or after the playhead, on unlocked tracks. */
export function selectFromPlayhead() {
  const { project } = getState();
  const t = transport.time;
  const locked = new Set(project.tracks.filter((tr) => tr.locked).map((tr) => tr.id));
  const ids = project.clips.filter((c) => !locked.has(c.trackId) && c.start >= t - 1e-3).map((c) => c.id);
  setState({ selection: ids });
  toast(ids.length ? `Selected ${ids.length} clip${ids.length > 1 ? 's' : ''} after the playhead` : 'No clips after the playhead');
}

/** Close the gaps between clips on every track that holds a selected clip. The first clip stays put. */
export function closeGaps() {
  const sel = unlockedSelection();
  if (!sel.length) { toast('Select a clip on the track you want to tidy'); return; }
  const tracks = new Set(sel.map((c) => c.trackId));
  let closed = 0;
  update((p) => {
    for (const id of tracks) {
      const list = trackClips(p, id);
      for (let i = 1; i < list.length; i++) {
        const end = clipEnd(list[i - 1]);
        if (list[i].start > end + 1e-4) { list[i].start = end; closed++; }
      }
    }
    packMain(p);
  });
  toast(closed ? `Closed ${closed} gap${closed > 1 ? 's' : ''}` : 'No gaps on this track');
}

export const CLIP_LABELS = ['#FF6B6B', '#FF8A3D', '#F5C542', '#87AD39', '#4DB6FF', '#A56FFF', '#F06FC2'];

/** Tag the selected clips with a colour, or clear the tag with ''. */
export function setClipLabel(color: string) {
  const ids = new Set(getState().selection);
  if (!ids.size) return;
  update((p) => {
    for (const c of p.clips) {
      if (!ids.has(c.id)) continue;
      if (color) c.label = color; else delete c.label;
    }
  });
}

/** Select every clip carrying the same colour tag as the first selected clip. */
export function selectSameLabel() {
  const { project, selection } = getState();
  const label = project.clips.find((c) => c.id === selection[0])?.label;
  if (!label) { toast('Give the clip a colour tag first'); return; }
  setState({ selection: project.clips.filter((c) => c.label === label).map((c) => c.id) });
}

export { isFree };
