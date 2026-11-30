// The user's own fonts, shared by every project.
import { useEffect, useRef, useState } from 'react';
import { askConfirm, toast } from '../model/store';
import { FONT_FILE, getFonts, importUserFont, removeUserFont } from '../engine/text';
import { Icon } from './widgets';

export function useFontList() {
  const [fonts, setFonts] = useState(getFonts());
  useEffect(() => {
    const on = () => setFonts(getFonts());
    window.addEventListener('fl-fonts', on);
    return () => window.removeEventListener('fl-fonts', on);
  }, []);
  return fonts;
}

/** Import several font files, reporting each failure without stopping the rest. */
export async function importFontFiles(files: File[]) {
  const added: string[] = [];
  for (const f of files.filter((x) => FONT_FILE.test(x.name))) {
    try { added.push((await importUserFont(f)).family); }
    catch (e) { toast(`Could not add ${f.name}: ${(e as Error).message}`); }
  }
  if (added.length) toast(added.length === 1 ? `${added[0]} is ready in every project` : `${added.length} fonts added to every project`);
  return added;
}

export function FontLibrary({ onPick, compact }: { onPick?: (family: string) => void; compact?: boolean }) {
  const fonts = useFontList().filter((f) => f.source === 'user');
  const input = useRef<HTMLInputElement>(null);
  const [over, setOver] = useState(false);
  const remove = async (path: string, family: string) => {
    if (!await askConfirm(`Remove ${family} from your fonts? Text that uses it keeps working until FloraLeaf restarts.`, 'Remove font')) return;
    await removeUserFont(path);
  };
  return (
    <div className={`font-lib${over ? ' over' : ''}`}
      onDragOver={(e) => { e.preventDefault(); setOver(true); }} onDragLeave={() => setOver(false)}
      onDrop={(e) => { e.preventDefault(); e.stopPropagation(); setOver(false); importFontFiles([...e.dataTransfer.files]); }}>
      <div className="row">
        <button className="btn" onClick={() => input.current?.click()}><Icon name="font" size={15} /> Import fonts</button>
        <span className="muted" style={{ fontSize: 11 }}>.ttf .otf .woff .woff2, or drop them here</span>
      </div>
      <input ref={input} type="file" hidden multiple accept=".ttf,.otf,.woff,.woff2" onChange={(e) => { importFontFiles([...(e.target.files ?? [])]); e.target.value = ''; }} />
      {fonts.length === 0 && <div className="muted" style={{ fontSize: 12, marginTop: 6 }}>Fonts you import are copied into FloraLeaf and show up in every project.</div>}
      <div className="font-list">
        {fonts.slice(0, compact ? 8 : undefined).map((f) => (
          <div key={f.family} className="font-row">
            <button className="font-name" style={{ fontFamily: `"${f.family}"` }} title={onPick ? `Use ${f.family} on the selected text` : f.family} onClick={() => onPick?.(f.family)}>{f.family}</button>
            {f.path && <button className="chip" aria-label={`Remove ${f.family}`} onClick={() => remove(f.path!, f.family)}>✕</button>}
          </div>
        ))}
        {compact && fonts.length > 8 && <div className="muted" style={{ fontSize: 11 }}>and {fonts.length - 8} more in Settings</div>}
      </div>
    </div>
  );
}
