//! Small file and path helpers shared by the bridge calls.
use std::fs;
use std::io::Write;
use std::path::{Path, PathBuf};

use base64::engine::general_purpose::URL_SAFE_NO_PAD;
use base64::Engine;
use serde_json::Value;

pub type CallResult = Result<String, String>;

/// JSON text for a reply.
pub fn json(v: impl serde::Serialize) -> CallResult {
    serde_json::to_string(&v).map_err(|e| e.to_string())
}

pub fn err(e: impl std::fmt::Display) -> String {
    e.to_string()
}

pub fn arg_str(a: &[Value], i: usize) -> String {
    match a.get(i) {
        Some(Value::String(s)) => s.clone(),
        Some(Value::Null) | None => String::new(),
        Some(v) => v.to_string(),
    }
}
pub fn arg_f64(a: &[Value], i: usize) -> f64 {
    match a.get(i) {
        Some(Value::Number(n)) => n.as_f64().unwrap_or(0.0),
        Some(Value::String(s)) => s.parse().unwrap_or(0.0),
        _ => 0.0,
    }
}
pub fn arg_bool(a: &[Value], i: usize) -> bool {
    matches!(a.get(i), Some(Value::Bool(true)))
}

/// An absolute, normalized path (like .NET's Path.GetFullPath; symlinks are not resolved).
pub fn full(p: impl AsRef<Path>) -> PathBuf {
    let p = p.as_ref();
    let abs = std::path::absolute(p).unwrap_or_else(|_| p.to_path_buf());
    let mut out = PathBuf::new();
    for c in abs.components() {
        match c {
            std::path::Component::ParentDir => {
                out.pop();
            }
            std::path::Component::CurDir => {}
            other => out.push(other.as_os_str()),
        }
    }
    out
}

/// A key for comparing paths: Windows and macOS file systems ignore case.
pub fn key(p: &Path) -> String {
    let s = p.to_string_lossy().to_string();
    if cfg!(any(windows, target_os = "macos")) {
        s.to_lowercase()
    } else {
        s
    }
}

pub fn inside_dir(dir: &Path, file: &Path) -> bool {
    let d = key(&full(dir));
    let f = key(&full(file));
    let sep = std::path::MAIN_SEPARATOR;
    let d = if d.ends_with(sep) { d } else { format!("{d}{sep}") };
    f.starts_with(&d)
}

pub fn safe_id(id: &str) -> String {
    id.chars().filter(|c| c.is_ascii_alphanumeric() || *c == '_' || *c == '-').collect()
}

/// Keep letters, digits and a few safe marks; everything else becomes "-".
pub fn clean_stem(stem: &str, keep: &str) -> String {
    let mut out = String::new();
    let mut dash = false;
    for c in stem.chars() {
        if c.is_alphanumeric() || c == '_' || keep.contains(c) {
            out.push(c);
            dash = false;
        } else if !dash {
            out.push('-');
            dash = true;
        }
    }
    out
}

pub fn ext_of(p: &Path) -> String {
    p.extension().map(|e| format!(".{}", e.to_string_lossy().to_lowercase())).unwrap_or_default()
}

pub fn stem_of(p: &Path) -> String {
    p.file_stem().map(|s| s.to_string_lossy().to_string()).unwrap_or_default()
}

pub fn to_b64url(s: &str) -> String {
    URL_SAFE_NO_PAD.encode(s.as_bytes())
}
pub fn from_b64url(s: &str) -> Option<String> {
    let bytes = URL_SAFE_NO_PAD.decode(s.trim_end_matches('=')).ok()?;
    String::from_utf8(bytes).ok()
}

/// The file's text if it holds valid JSON, otherwise None.
pub fn read_json_file(file: &Path) -> Option<String> {
    let text = fs::read_to_string(file).ok()?;
    let text = text.strip_prefix('\u{feff}').unwrap_or(&text).to_string();
    serde_json::from_str::<Value>(&text).ok()?;
    Some(text)
}

/// Write to a temp file, flush it to disk, then swap it in, so a crash never leaves half a file.
pub fn write_atomic(file: &Path, data: &[u8]) -> std::io::Result<()> {
    if let Some(dir) = file.parent() {
        fs::create_dir_all(dir)?;
    }
    let tmp = tmp_of(file);
    {
        let mut f = fs::File::create(&tmp)?;
        f.write_all(data)?;
        f.sync_all()?;
    }
    replace(&tmp, file)
}

pub fn tmp_of(file: &Path) -> PathBuf {
    let mut s = file.as_os_str().to_owned();
    s.push(".tmp");
    PathBuf::from(s)
}

pub fn with_suffix(file: &Path, suffix: &str) -> PathBuf {
    let mut s = file.as_os_str().to_owned();
    s.push(suffix);
    PathBuf::from(s)
}

pub fn replace(from: &Path, to: &Path) -> std::io::Result<()> {
    fs::rename(from, to).map_err(|e| {
        std::io::Error::new(
            e.kind(),
            format!("Could not save {} ({e})", to.file_name().map(|n| n.to_string_lossy()).unwrap_or_default()),
        )
    })
}

pub fn try_delete(file: &Path) {
    if file.is_file() {
        let _ = fs::remove_file(file);
    }
}

pub fn list_library(dir: &Path, exts: &[&str]) -> Vec<PathBuf> {
    let _ = fs::create_dir_all(dir);
    let mut files: Vec<PathBuf> = fs::read_dir(dir)
        .map(|rd| {
            rd.filter_map(|e| e.ok().map(|e| e.path()))
                .filter(|p| p.is_file() && exts.contains(&ext_of(p).as_str()))
                .collect()
        })
        .unwrap_or_default();
    files.sort_by_key(|p| p.to_string_lossy().to_lowercase());
    files
}

/// Copy a file into one of the library folders without overwriting another file.
/// The same file imported twice (same name and size) is reused rather than copied again.
pub fn copy_into(dir: &Path, src: &Path) -> std::io::Result<PathBuf> {
    fs::create_dir_all(dir)?;
    let size = fs::metadata(src)?.len();
    let dest = free_library_name(dir, &src.file_name().map(|n| n.to_string_lossy().to_string()).unwrap_or_default(), size);
    if let Dest::Existing(p) = &dest {
        return Ok(p.clone());
    }
    let Dest::New(p) = dest else { unreachable!() };
    fs::copy(src, &p)?;
    Ok(p)
}

pub enum Dest {
    Existing(PathBuf),
    New(PathBuf),
}

pub fn free_library_name(dir: &Path, file_name: &str, size: u64) -> Dest {
    let name = Path::new(file_name);
    let ext = ext_of(name);
    let mut stem = clean_stem(&stem_of(name), " .()-");
    if stem.chars().count() > 60 {
        stem = stem.chars().take(60).collect();
    }
    if stem.is_empty() {
        stem = "file".into();
    }
    let mut dest = dir.join(format!("{stem}{ext}"));
    let mut i = 2;
    while dest.exists() {
        if fs::metadata(&dest).map(|m| m.len() == size).unwrap_or(false) {
            return Dest::Existing(dest);
        }
        dest = dir.join(format!("{stem} ({i}){ext}"));
        i += 1;
    }
    Dest::New(dest)
}

pub fn now_ms() -> u128 {
    std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|d| d.as_millis()).unwrap_or(0)
}

/// Read the full name (or family name) from a TrueType/OpenType 'name' table, so an imported
/// font shows up as "Roboto Bold" rather than its file name. WOFF files are compressed, so they
/// fall back to the file name.
pub fn font_name(buf: &[u8], fallback: &str) -> String {
    fn u16at(b: &[u8], o: usize) -> Option<usize> {
        Some(((*b.get(o)? as usize) << 8) | *b.get(o + 1)? as usize)
    }
    fn u32at(b: &[u8], o: usize) -> Option<usize> {
        Some((u16at(b, o)? << 16) | u16at(b, o + 2)?)
    }
    let read = || -> Option<String> {
        let tag = buf.get(0..4)?;
        if tag == b"wOFF" || tag == b"wOF2" {
            return None;
        }
        let num_tables = u16at(buf, 4)?;
        let mut name_offset = None;
        for i in 0..num_tables {
            let rec = 12 + i * 16;
            if buf.get(rec..rec + 4)? == b"name" {
                name_offset = Some(u32at(buf, rec + 8)?);
                break;
            }
        }
        let no = name_offset?;
        let count = u16at(buf, no + 2)?;
        let strings = no + u16at(buf, no + 4)?;
        let mut found: [Option<(String, usize)>; 5] = Default::default();
        for i in 0..count {
            let r = no + 6 + i * 12;
            let platform = u16at(buf, r)?;
            let name_id = u16at(buf, r + 6)?;
            let len = u16at(buf, r + 8)?;
            let off = strings + u16at(buf, r + 10)?;
            if name_id != 1 && name_id != 4 {
                continue;
            }
            let raw = buf.get(off..off + len)?;
            let s: String = if platform == 3 || platform == 0 {
                let units: Vec<u16> = raw.chunks_exact(2).map(|c| ((c[0] as u16) << 8) | c[1] as u16).collect();
                String::from_utf16_lossy(&units)
            } else if platform == 1 {
                raw.iter().map(|&b| b as char).collect()
            } else {
                continue;
            };
            let s: String = s.chars().filter(|c| (*c as u32) >= 0x20 && *c != '"' && *c != '\\').collect();
            let s = s.trim().to_string();
            if !s.is_empty() && (found[name_id].is_none() || platform == 3) {
                found[name_id] = Some((s, platform));
            }
        }
        found[4].clone().or_else(|| found[1].clone()).map(|(s, _)| s)
    };
    let name = read().unwrap_or_else(|| fallback.to_string());
    name.chars().take(80).collect()
}
