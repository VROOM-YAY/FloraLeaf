import { useEffect, useMemo, useRef, useState } from 'react';
import { getState, setState, useStore } from '../model/store';
import { clipEnd, projectDuration, workAreaOf } from '../model/time';
import { canEncode, exportProject, type Container, type ExportSink } from '../engine/export';
import { playChime } from '../engine/chime';
import { downloadBytes, safeName } from '../analysis/media';
import { Check, Row, Seg } from './widgets';

const RES: { label: string; h: number }[] = [
  { label: '480p', h: 480 }, { label: '720p', h: 720 }, { label: '1080p', h: 1080 }, { label: '1440p', h: 1440 }, { label: '4K', h: 2160 },
];
const GIF_RES: { label: string; h: number }[] = [{ label: '240p', h: 240 }, { label: '360p', h: 360 }, { label: '480p', h: 480 }, { label: '720p', h: 720 }];
const QUALITY = { low: 0.05, recommended: 0.1, high: 0.18 } as const;
type Quality = keyof typeof QUALITY;
const MIME: Record<Container, string> = { mp4: 'video/mp4', webm: 'video/webm', wav: 'audio/wav', gif: 'image/gif', m4a: 'audio/mp4' };

/** Streams the file to disk in order, so a long export never has to fit in memory. */
async function openDiskSink(path: string) {
  const d = window.floraleaf!;
  const id = await d.exportOpen(path);
  let chain = Promise.resolve();
  let failure: Error | null = null;
  const sink: ExportSink = {
    write(data, position) {
      const copy = data.slice().buffer as ArrayBuffer;
      chain = chain.then(() => d.exportChunk(id, copy, position)).catch((e) => { failure ??= e; });
    },
  };
  return {
    sink,
    async close(discard: boolean) {
      await chain;
      await d.exportClose(id, discard || !!failure);
      if (failure && !discard) throw new Error(`Writing the file failed: ${(failure as Error).message}`);
    },
  };
}

export function ExportDialog() {
  const project = useStore((s) => s.project);
  const selection = useStore((s) => s.selection);
  const chime = useStore((s) => s.settings.exportChime);
  const dur = projectDuration(project);
  const shortSide = Math.min(project.width, project.height);
  const [container, setContainer] = useState<Container>('mp4');
  // Default to the preset closest to the project's own size, capped at 1080p.
  const [resH, setResH] = useState(() => RES.reduce((best, r) => (Math.abs(r.h - Math.min(1080, shortSide)) < Math.abs(best.h - Math.min(1080, shortSide)) ? r : best)).h);
  const [gifH, setGifH] = useState(360);
  const [fps, setFps] = useState(project.fps);
  const [gifFps, setGifFps] = useState(15);
  const [dither, setDither] = useState(true);
  const [quality, setQuality] = useState<Quality>('recommended');
  const area = workAreaOf(project);
  // A work area is a deliberate choice of what to export, so it starts selected.
  const [range, setRange] = useState<'all' | 'area' | 'selection'>(area ? 'area' : 'all');
  const [progress, setProgress] = useState<{ p: number; label: string } | null>(null);
  const [done, setDone] = useState<{ path?: string; size: number; codec: string; warnings: string[] } | null>(null);
  const [error, setError] = useState('');
  const [supported, setSupported] = useState(true);
  const abort = useRef<AbortController | null>(null);

  const isGif = container === 'gif';
  const audioOnly = container === 'wav' || container === 'm4a';
  const selected = project.clips.filter((c) => selection.includes(c.id));
  const span = range === 'selection' && selected.length
    ? { start: Math.min(...selected.map((c) => c.start)), end: Math.max(...selected.map(clipEnd)) }
    : range === 'area' && area ? { start: area.in, end: area.out }
      : { start: 0, end: dur };
  const partial = span.start > 0 || span.end < dur;
  const ranges: { v: typeof range; label: string }[] = [
    { v: 'all', label: 'Whole video' },
    ...(area ? [{ v: 'area' as const, label: 'Work area' }] : []),
    ...(selected.length ? [{ v: 'selection' as const, label: 'Selected clips' }] : []),
  ];
  const length = Math.max(0, span.end - span.start);
  const rate = isGif ? gifFps : fps;

  const size = useMemo(() => {
    // Resolution names the short side, so portrait exports stay sharp.
    const k = (isGif ? gifH : resH) / shortSide;
    const even = (n: number) => Math.max(2, Math.round(n / 2) * 2);
    return { w: even(project.width * k), h: even(project.height * k) };
  }, [project.width, project.height, resH, gifH, isGif, shortSide]);

  const bitrate = Math.round(size.w * size.h * fps * QUALITY[quality]);
  const estimate = isGif ? (size.w * size.h * gifFps * length * 0.35) / 1e6
    : audioOnly ? ((container === 'wav' ? 192000 * 8 : 192000) / 8 * length) / 1e6
      : (((bitrate + 192000) / 8) * length) / 1e6;

  useEffect(() => { canEncode(container, size.w, size.h).then(setSupported); }, [container, size.w, size.h]);

  const busy = !!progress && !done && !error;
  const close = () => { if (!busy) setState({ exportOpen: false }); };

  const run = async () => {
    setError(''); setDone(null);
    const d = window.floraleaf;
    const ext = container;
    const suffix = partial ? ' (part)' : '';
    const name = `${safeName(project.name)}${suffix}.${ext}`;
    let path: string | null = null;
    if (d) {
      path = await d.saveDialog(name, ext);
      if (!path) return;
    }
    abort.current = new AbortController();
    setProgress({ p: 0, label: 'Starting' });
    const streams = ext === 'mp4' || ext === 'webm';
    const disk = d && path && streams ? await openDiskSink(path) : null;
    try {
      const r = await exportProject(getState().project, {
        container, width: size.w, height: size.h, fps: rate, videoBitrate: bitrate, audioBitrate: 192000,
        rangeStart: span.start, rangeEnd: span.end, dither,
      }, (p, label) => setProgress({ p, label }), abort.current.signal, disk?.sink);
      if (disk) await disk.close(false);
      else if (d && path && r.bytes) await d.writeFile(path, r.bytes);
      else if (r.bytes) downloadBytes(r.bytes, name, MIME[container]);
      setDone({ path: path ?? undefined, size: r.size, codec: `${r.videoCodec} / ${r.audioCodec}`, warnings: r.warnings });
      if (chime) playChime('done');
    } catch (e) {
      // A cancelled or failed export leaves no half-written file behind.
      await disk?.close(true).catch(() => {});
      if ((e as Error).name === 'AbortError') setProgress(null);
      else { console.error(e); setError((e as Error).message); if (chime) playChime('failed'); }
    }
  };

  return (
    <div className="scrim" onPointerDown={(e) => { if (e.target === e.currentTarget) close(); }}>
      <div className="modal" role="dialog" aria-modal="true" aria-label="Export">
        <h2>Export</h2>
        {!progress && !done && (
          <>
            <Row label="Format"><Seg value={container} onChange={setContainer} options={[
              { v: 'mp4', label: 'MP4' }, { v: 'webm', label: 'WebM' }, { v: 'gif', label: 'GIF' }, { v: 'm4a', label: 'M4A audio' }, { v: 'wav', label: 'WAV' },
            ]} /></Row>
            {ranges.length > 1 && <Row label="Range"><Seg value={range} onChange={setRange} options={ranges} /></Row>}
            {!audioOnly && !isGif && <>
              <Row label="Resolution">
                <select aria-label="Resolution" value={resH} onChange={(e) => setResH(Number(e.target.value))}>{RES.map((r) => <option key={r.h} value={r.h}>{r.label}</option>)}</select>
              </Row>
              <Row label="Frame rate">
                <select aria-label="Frame rate" value={fps} onChange={(e) => setFps(Number(e.target.value))}>{[24, 25, 30, 50, 60].map((f) => <option key={f} value={f}>{f} fps</option>)}</select>
              </Row>
              <Row label="Quality"><Seg value={quality} onChange={setQuality} options={[{ v: 'low', label: 'Smaller' }, { v: 'recommended', label: 'Balanced' }, { v: 'high', label: 'Best' }]} /></Row>
            </>}
            {isGif && <>
              <Row label="Size">
                <select aria-label="GIF size" value={gifH} onChange={(e) => setGifH(Number(e.target.value))}>{GIF_RES.map((r) => <option key={r.h} value={r.h}>{r.label}</option>)}</select>
              </Row>
              <Row label="Frame rate">
                <select aria-label="GIF frame rate" value={gifFps} onChange={(e) => setGifFps(Number(e.target.value))}>{[10, 12, 15, 20, 25].map((f) => <option key={f} value={f}>{f} fps</option>)}</select>
              </Row>
              <Check label="Smooth gradients (dithering)" checked={dither} onChange={setDither} />
              {length > 20 && <div style={{ color: '#f5c542', marginTop: 6, fontSize: 12 }}>⚠ GIFs get large quickly. For more than about 20 seconds, MP4 is a better choice.</div>}
            </>}
            <div className="muted" style={{ margin: '10px 0 0' }}>
              {audioOnly ? 'Sound only' : `${size.w}×${size.h}`} · {length.toFixed(1)}s · about {estimate < 1 ? estimate.toFixed(1) : estimate.toFixed(0)} MB{isGif ? ' · no sound' : ''}. No watermark.
            </div>
            {!supported && <div style={{ color: 'var(--danger)', marginTop: 8 }}>This device can't encode {container.toUpperCase()} at this size. Choose another format or a lower resolution.</div>}
            <div className="row" style={{ marginTop: 16, justifyContent: 'flex-end' }}>
              <button className="btn" onClick={close}>Cancel</button>
              <button className="btn primary" onClick={run} disabled={!supported || length <= 0}>Export</button>
            </div>
          </>
        )}
        {progress && !done && (
          <>
            <div className="bar" role="progressbar" aria-valuenow={Math.round(progress.p * 100)} aria-valuemin={0} aria-valuemax={100}><i style={{ width: `${progress.p * 100}%` }} /></div>
            <div className="row" style={{ marginTop: 10 }}>
              <span className="muted" style={error ? { color: 'var(--danger)' } : undefined}>{error || progress.label}</span>
              <span className="spacer" />
              {error ? <button className="btn" onClick={() => { setProgress(null); setError(''); }}>Back</button> : <button className="btn danger" onClick={() => abort.current?.abort()}>Cancel</button>}
            </div>
          </>
        )}
        {done && (
          <>
            <div>Exported {(done.size / 1e6).toFixed(1)} MB{done.path ? ` to ${done.path}` : ''}.</div>
            <div className="muted" style={{ marginTop: 4 }}>Codecs: {done.codec}</div>
            {done.warnings.map((w) => <div key={w} style={{ color: '#f5c542', marginTop: 6 }}>⚠ {w}</div>)}
            <div className="row" style={{ marginTop: 16, justifyContent: 'flex-end' }}>
              {done.path && <button className="btn" onClick={() => window.floraleaf?.showInFolder(done.path!)}>Show in folder</button>}
              <button className="btn primary" onClick={() => setState({ exportOpen: false })}>Done</button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
