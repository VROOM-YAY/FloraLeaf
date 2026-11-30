//! The bridge calls behind `window.floraleaf` (see bridge.js). Each arrives as one `fl_ipc`
//! invoke: the call name and JSON arguments in headers, bytes as the raw body. The reply is
//! JSON text (empty for none).
use std::fs::{self, File};
use std::io::{Seek, SeekFrom, Write};
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex};

use serde_json::{json, Value};
use tauri::ipc::{InvokeBody, Request, Response};
use tauri::{AppHandle, State, WebviewWindow};
use tauri_plugin_dialog::DialogExt;

use crate::host::{self, ExportFile, Host};
use crate::speech;
use crate::util::{self, arg_bool, arg_f64, arg_str, err, json, CallResult};

const FONT_EXT: &[&str] = &[".ttf", ".otf", ".woff", ".woff2"];
const STICKER_EXT: &[&str] = &[".png", ".jpg", ".jpeg", ".webp", ".gif", ".svg", ".bmp"];
/// Small JSON libraries, such as the user's saved templates.
const LIBRARIES: &[&str] = &["templates"];

#[tauri::command]
pub async fn fl_ipc(
    app: AppHandle,
    window: WebviewWindow,
    host: State<'_, Arc<Host>>,
    request: Request<'_>,
) -> Result<Response, String> {
    let headers = request.headers();
    let name = headers.get("x-fl-call").and_then(|v| v.to_str().ok()).unwrap_or_default().to_string();
    let args: Vec<Value> = headers
        .get("x-fl-args")
        .and_then(|v| v.to_str().ok())
        .map(|s| percent_encoding::percent_decode_str(s).decode_utf8_lossy().to_string())
        .and_then(|s| serde_json::from_str::<Value>(&s).ok())
        .and_then(|v| if let Value::Array(a) = v { Some(a) } else { None })
        .unwrap_or_default();
    let body: Vec<u8> = match request.body() {
        InvokeBody::Raw(bytes) => bytes.clone(),
        InvokeBody::Json(Value::Null) => Vec::new(),
        InvokeBody::Json(v) => serde_json::to_vec(v).unwrap_or_default(),
    };
    let host = host.inner().clone();
    let reply = tauri::async_runtime::spawn_blocking(move || dispatch(&app, &window, &host, &name, &args, body))
        .await
        .map_err(err)??;
    Ok(Response::new(reply.into_bytes()))
}

fn dispatch(app: &AppHandle, window: &WebviewWindow, host: &Arc<Host>, name: &str, a: &[Value], body: Vec<u8>) -> CallResult {
    match name {
        "mediaUrl" => json(host.allow_media(Path::new(&arg_str(a, 0)))),
        "mediaExists" => {
            let p = PathBuf::from(arg_str(a, 0));
            json(!arg_str(a, 0).is_empty() && p.exists())
        }

        "listProjects" => Ok(list_projects(host)),
        "saveProject" => save_project(host, &arg_str(a, 0), arg_f64(a, 1), &body),
        "deleteProject" => {
            let file = host.projects_dir().join(format!("{}.json", util::safe_id(&arg_str(a, 0))));
            util::try_delete(&file);
            util::try_delete(&util::with_suffix(&file, ".bak"));
            Ok(String::new())
        }

        "listFonts" => {
            let list: Vec<Value> = util::list_library(&host.fonts_dir(), FONT_EXT).iter().map(|f| font_entry(host, f)).collect();
            json(list)
        }
        "importFont" => {
            let src = PathBuf::from(arg_str(a, 0));
            if !FONT_EXT.contains(&util::ext_of(&src).as_str()) {
                return Err("Choose a .ttf, .otf, .woff or .woff2 font".into());
            }
            let dest = util::copy_into(&host.fonts_dir(), &src).map_err(err)?;
            json(font_entry(host, &dest))
        }
        "removeFont" => {
            let f = PathBuf::from(arg_str(a, 0));
            if util::inside_dir(&host.fonts_dir(), &f) {
                util::try_delete(&f);
            }
            Ok(String::new())
        }
        "listStickers" => {
            let list: Vec<Value> = util::list_library(&host.stickers_dir(), STICKER_EXT).iter().map(|f| library_entry(host, f)).collect();
            json(list)
        }
        "importSticker" => {
            let src = PathBuf::from(arg_str(a, 0));
            if !STICKER_EXT.contains(&util::ext_of(&src).as_str()) {
                return Err("Choose a PNG, JPG, WebP, GIF or SVG image".into());
            }
            let dest = util::copy_into(&host.stickers_dir(), &src).map_err(err)?;
            json(library_entry(host, &dest))
        }
        "removeSticker" => {
            let f = PathBuf::from(arg_str(a, 0));
            if util::inside_dir(&host.stickers_dir(), &f) {
                util::try_delete(&f);
            }
            Ok(String::new())
        }
        "getLibrary" => {
            let lib = arg_str(a, 0);
            if !LIBRARIES.contains(&lib.as_str()) {
                return Err("Unknown library".into());
            }
            Ok(util::read_json_file(&host.user_data.join(format!("{lib}.json"))).unwrap_or_else(|| "[]".into()))
        }
        "setLibrary" => {
            let lib = arg_str(a, 0);
            if !LIBRARIES.contains(&lib.as_str()) {
                return Err("Unknown library".into());
            }
            util::write_atomic(&host.user_data.join(format!("{lib}.json")), &body).map_err(err)?;
            Ok(String::new())
        }

        "pickFolder" => {
            let picked = app.dialog().file().set_parent(window).blocking_pick_folder();
            let Some(dir) = picked.and_then(|p| p.into_path().ok()) else { return json(Value::Null) };
            let dir = util::full(dir);
            host.shared.lock().unwrap().allowed_dirs.insert(util::key(&dir));
            json(dir.to_string_lossy())
        }
        "freeName" => {
            // A name in the chosen folder that does not overwrite anything already there.
            let dir = util::full(arg_str(a, 0));
            if !host.shared.lock().unwrap().allowed_dirs.contains(&util::key(&dir)) {
                return Err("Folder was not chosen in a dialog".into());
            }
            let file_name = arg_str(a, 1);
            let ext = Path::new(&file_name).extension().map(|e| format!(".{}", e.to_string_lossy())).unwrap_or_default();
            let stem = file_name_safe(&util::stem_of(Path::new(&file_name)));
            let mut out = dir.join(format!("{stem}{ext}"));
            let mut i = 2;
            while out.exists() {
                out = dir.join(format!("{stem} ({i}){ext}"));
                i += 1;
            }
            json(out.to_string_lossy())
        }

        "saveRecording" => {
            let dir = host.recordings_dir();
            fs::create_dir_all(&dir).map_err(err)?;
            let name = Path::new(&arg_str(a, 0)).file_name().map(|n| n.to_owned()).ok_or("Missing file name")?;
            let file = dir.join(name);
            fs::write(&file, &body).map_err(err)?;
            json(host.file_result(&file))
        }

        "saveDialog" => {
            let default_name = arg_str(a, 0);
            let ext = arg_str(a, 1);
            let default_path = Path::new(&default_name);
            let mut dialog = app.dialog().file().set_parent(window);
            if let Some(n) = default_path.file_name() {
                dialog = dialog.set_file_name(n.to_string_lossy());
            }
            if let Some(dir) = default_path.parent().filter(|d| !d.as_os_str().is_empty() && d.is_dir()) {
                dialog = dialog.set_directory(dir);
            }
            if !ext.is_empty() {
                dialog = dialog.add_filter(ext.to_uppercase(), &[ext.as_str()]);
            }
            let Some(mut chosen) = dialog.blocking_save_file().and_then(|p| p.into_path().ok()) else { return json(Value::Null) };
            // Some file pickers (GTK) leave the extension off.
            if !ext.is_empty() && chosen.extension().is_none() {
                chosen.set_extension(&ext);
            }
            host.shared.lock().unwrap().allowed_outputs.insert(util::key(&util::full(&chosen)));
            json(chosen.to_string_lossy())
        }
        "writeFile" => {
            let p = assert_output(host, &arg_str(a, 0))?;
            fs::write(&p, &body).map_err(err)?;
            Ok(String::new())
        }
        // Streaming writes keep long exports out of memory.
        "exportOpen" => {
            let p = assert_output(host, &arg_str(a, 0))?;
            let file = File::create(&p).map_err(err)?;
            open_handle(host, ExportFile { file, path: p })
        }
        "exportChunk" => {
            let f = handle(host, arg_f64(a, 0) as u32).ok_or("Export file is not open")?;
            let mut f = f.lock().unwrap();
            f.file.seek(SeekFrom::Start(arg_f64(a, 1).max(0.0) as u64)).map_err(err)?;
            f.file.write_all(&body).map_err(err)?;
            Ok(String::new())
        }
        "exportClose" => {
            let Some(f) = close_handle(host, arg_f64(a, 0) as u32) else { return Ok(String::new()) };
            let f = f.lock().unwrap();
            let _ = f.file.sync_all();
            if arg_bool(a, 1) {
                util::try_delete(&f.path);
            }
            Ok(String::new())
        }

        // macOS and Linux: dropped or picked files are copied into FloraLeaf's own folder,
        // since WebKit never reveals their real path (see pathForFile in bridge.js).
        "importOpen" => {
            let dir = host.imported_dir();
            fs::create_dir_all(&dir).map_err(err)?;
            let size = arg_f64(a, 1).max(0.0) as u64;
            match util::free_library_name(&dir, &arg_str(a, 0), size) {
                util::Dest::Existing(p) => json(json!({ "path": p.to_string_lossy() })),
                util::Dest::New(p) => {
                    let part = util::with_suffix(&p, ".part");
                    let file = File::create(&part).map_err(err)?;
                    let id = open_handle(host, ExportFile { file, path: p })?;
                    Ok(format!("{{\"id\":{id}}}"))
                }
            }
        }
        "importChunk" => {
            let f = handle(host, arg_f64(a, 0) as u32).ok_or("Import is not open")?;
            f.lock().unwrap().file.write_all(&body).map_err(err)?;
            Ok(String::new())
        }
        "importClose" => {
            let f = close_handle(host, arg_f64(a, 0) as u32).ok_or("Import is not open")?;
            let f = f.lock().unwrap();
            let part = util::with_suffix(&f.path, ".part");
            if arg_bool(a, 1) {
                util::try_delete(&part);
                return Ok(String::new());
            }
            f.file.sync_all().map_err(err)?;
            util::replace(&part, &f.path).map_err(err)?;
            json(f.path.to_string_lossy())
        }

        "showInFolder" => {
            show_in_folder(Path::new(&arg_str(a, 0)));
            Ok(String::new())
        }

        "getSettings" => {
            let text = util::read_json_file(&host.settings_file());
            Ok(text.filter(|t| t.trim_start().starts_with('{')).unwrap_or_else(|| "{}".into()))
        }
        "saveSettings" => {
            util::write_atomic(&host.settings_file(), &body).map_err(err)?;
            Ok(String::new())
        }

        "ttsVoices" => json(speech::voices()),
        "ttsSpeak" => {
            let req: Value = serde_json::from_slice(&body).map_err(|_| "Nothing to say")?;
            let dir = host.recordings_dir();
            fs::create_dir_all(&dir).map_err(err)?;
            let file = dir.join(format!("Speech-{}.wav", util::now_ms()));
            let rate = req.get("rate").and_then(|r| r.as_f64().or_else(|| r.as_str().and_then(|s| s.parse().ok()))).unwrap_or(0.0);
            let rate = rate.round().clamp(-10.0, 10.0) as i32;
            let text = req.get("text").and_then(Value::as_str).unwrap_or_default();
            let voice = req.get("voice").and_then(Value::as_str).unwrap_or_default();
            speech::speak(text, voice, rate, &file)?;
            json(host.file_result(&file))
        }
        "asrRecognizers" => json(speech::recognizers()),
        "asrTranscribe" => {
            let culture = arg_str(a, 0);
            let seconds = arg_f64(a, 1).max(1.0);
            let tmp = std::env::temp_dir().join(format!("floraleaf-asr-{}.wav", util::now_ms()));
            fs::write(&tmp, &body).map_err(err)?;
            let w = window.clone();
            let result = speech::transcribe(&tmp, &culture, move |p| host::post(&w, "asr:progress", json!((p / seconds).min(1.0))));
            util::try_delete(&tmp);
            json(result?)
        }

        "takeOpenFile" => {
            // A .flproj file opened from the file manager (or passed on the command line).
            let file = host.shared.lock().unwrap().pending_open.take();
            let Some(file) = file.filter(|f| f.is_file()) else { return json(Value::Null) };
            let text = fs::read_to_string(&file).map_err(err)?;
            let text = text.strip_prefix('\u{feff}').unwrap_or(&text);
            json(json!({ "name": file.file_name().map(|n| n.to_string_lossy()).unwrap_or_default(), "text": text }))
        }

        // ---- The window itself -----------------------------------------------------
        "win" => {
            match arg_str(a, 0).as_str() {
                "min" => {
                    let _ = window.minimize();
                }
                "max" => {
                    if window.is_maximized().unwrap_or(false) {
                        let _ = window.unmaximize();
                    } else {
                        let _ = window.maximize();
                    }
                }
                "close" => {
                    let _ = window.close();
                }
                _ => host::post_state(window),
            }
            Ok(String::new())
        }
        "closeReady" => {
            host.close_ready(window);
            Ok(String::new())
        }
        "closeCancel" => {
            host.cancel_close();
            Ok(String::new())
        }
        "report" if host.smoke => {
            host::report(host, app, &arg_str(a, 0), &arg_str(a, 1));
            Ok(String::new())
        }

        _ if host.e2e.is_some() => dispatch_e2e(window, host, name, a),
        _ => Err(format!("Unknown call: {name}")),
    }
}

fn dispatch_e2e(window: &WebviewWindow, host: &Arc<Host>, name: &str, a: &[Value]) -> CallResult {
    match name {
        "e2eAllowOutput" => {
            host.shared.lock().unwrap().allowed_outputs.insert(util::key(&util::full(arg_str(a, 0))));
            Ok(String::new())
        }
        "e2eAllowDir" => {
            let dir = util::full(arg_str(a, 0));
            fs::create_dir_all(&dir).map_err(err)?;
            host.shared.lock().unwrap().allowed_dirs.insert(util::key(&dir));
            Ok(String::new())
        }
        "e2eCloseWindow" => {
            // Ask the window to close the way the user would, so the save-on-exit path runs.
            let w = window.clone();
            std::thread::spawn(move || {
                std::thread::sleep(std::time::Duration::from_millis(50));
                let _ = w.close();
            });
            Ok(String::new())
        }
        #[cfg(windows)]
        "e2eShot" => {
            let dir = std::env::var("FLORALEAF_SHOTS").map(PathBuf::from).unwrap_or_else(|_| std::env::temp_dir());
            crate::win::capture_png(window, &dir.join(format!("{}.png", arg_str(a, 0))))?;
            Ok(String::new())
        }
        #[cfg(windows)]
        "e2eKey" => {
            let mods: Vec<String> = match a.get(1) {
                Some(Value::Array(m)) => m.iter().map(|v| v.as_str().unwrap_or_default().to_lowercase()).collect(),
                _ => Vec::new(),
            };
            crate::win::send_key(window, &arg_str(a, 0), &mods)?;
            Ok(String::new())
        }
        _ => Err(format!("Unknown call: {name}")),
    }
}

fn file_name_safe(stem: &str) -> String {
    let mut out = String::new();
    let mut dash = false;
    for c in stem.chars() {
        if "\\/:*?\"<>|".contains(c) {
            if !dash {
                out.push('-');
            }
            dash = true;
        } else {
            out.push(c);
            dash = false;
        }
    }
    out
}

fn library_entry(host: &Host, file: &Path) -> Value {
    let mut r = host.file_result(file);
    r["name"] = Value::String(util::stem_of(file));
    r
}

fn font_entry(host: &Host, file: &Path) -> Value {
    let mut r = library_entry(host, file);
    let fallback: String = util::stem_of(file).split(['-', '_']).filter(|s| !s.is_empty()).collect::<Vec<_>>().join(" ");
    let bytes = fs::read(file).unwrap_or_default();
    r["family"] = Value::String(util::font_name(&bytes, &fallback));
    r
}

fn assert_output(host: &Host, file: &str) -> Result<PathBuf, String> {
    let p = util::full(file);
    let shared = host.shared.lock().unwrap();
    if shared.allowed_outputs.contains(&util::key(&p)) {
        return Ok(p);
    }
    if let Some(dir) = p.parent() {
        if shared.allowed_dirs.contains(&util::key(dir)) {
            return Ok(p);
        }
    }
    Err("Output path was not chosen in a save dialog".into())
}

fn open_handle(host: &Host, f: ExportFile) -> CallResult {
    let mut shared = host.shared.lock().unwrap();
    let id = shared.next_id;
    shared.next_id += 1;
    shared.exports.insert(id, Arc::new(Mutex::new(f)));
    json(id)
}

fn handle(host: &Host, id: u32) -> Option<Arc<Mutex<ExportFile>>> {
    host.shared.lock().unwrap().exports.get(&id).cloned()
}

fn close_handle(host: &Host, id: u32) -> Option<Arc<Mutex<ExportFile>>> {
    host.shared.lock().unwrap().exports.remove(&id)
}

fn list_projects(host: &Host) -> String {
    let dir = host.projects_dir();
    let _ = fs::create_dir_all(&dir);
    let mut items = Vec::new();
    if let Ok(rd) = fs::read_dir(&dir) {
        for entry in rd.flatten() {
            let file = entry.path();
            if util::ext_of(&file) != ".json" {
                continue;
            }
            // Falls back to the backup when the main copy is damaged.
            if let Some(text) = util::read_json_file(&file).or_else(|| util::read_json_file(&util::with_suffix(&file, ".bak"))) {
                items.push(text);
            }
        }
    }
    format!("[{}]", items.join(","))
}

fn save_project(host: &Host, id: &str, seq: f64, json_bytes: &[u8]) -> CallResult {
    let id = util::safe_id(id);
    if id.is_empty() {
        return Err("Project has no id".into());
    }
    // Saves of one project run one at a time, newest wins.
    let lock = host.save_locks.lock().unwrap().entry(id.clone()).or_default().clone();
    let _guard = lock.lock().unwrap();
    {
        let mut shared = host.shared.lock().unwrap();
        let last = shared.last_save.entry(id.clone()).or_insert(0.0);
        if seq > 0.0 && seq < *last {
            return Ok(String::new());
        }
        *last = seq;
    }
    let dir = host.projects_dir();
    fs::create_dir_all(&dir).map_err(err)?;
    let file = dir.join(format!("{id}.json"));
    let tmp = util::tmp_of(&file);
    {
        let mut f = File::create(&tmp).map_err(err)?;
        f.write_all(json_bytes).map_err(err)?;
        f.sync_all().map_err(err)?;
    }
    // Keep the previous good copy, so a crash mid-write can never lose the project.
    if file.exists() {
        let _ = fs::copy(&file, util::with_suffix(&file, ".bak"));
    }
    util::replace(&tmp, &file).map_err(err)?;
    Ok(String::new())
}

fn show_in_folder(file: &Path) {
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        let _ = std::process::Command::new("explorer.exe").raw_arg(format!("/select,\"{}\"", file.display())).spawn();
    }
    #[cfg(target_os = "macos")]
    {
        let _ = std::process::Command::new("open").arg("-R").arg(file).spawn();
    }
    #[cfg(target_os = "linux")]
    {
        // The file manager's own "show this file" (Nautilus, Dolphin, Nemo...), else open the folder.
        let uri = format!("file://{}", percent_encoding::utf8_percent_encode(&file.to_string_lossy(), percent_encoding::NON_ALPHANUMERIC).to_string().replace("%2F", "/"));
        let shown = std::process::Command::new("dbus-send")
            .args([
                "--session",
                "--print-reply",
                "--dest=org.freedesktop.FileManager1",
                "/org/freedesktop/FileManager1",
                "org.freedesktop.FileManager1.ShowItems",
                &format!("array:string:{uri}"),
                "string:",
            ])
            .status()
            .map(|s| s.success())
            .unwrap_or(false);
        if !shown {
            let dir = file.parent().unwrap_or(file);
            let _ = std::process::Command::new("xdg-open").arg(dir).spawn();
        }
    }

}
