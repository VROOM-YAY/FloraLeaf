//! FloraLeaf desktop shell: one window around the system web view (WebView2 on Windows,
//! WKWebView on macOS, WebKitGTK on Linux). Fully offline: no accounts, no telemetry,
//! no network calls.
use std::collections::{HashMap, HashSet};
use std::fs::File;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, AtomicI32, AtomicU64, Ordering};
use std::sync::{Arc, Mutex};
use std::time::Duration;

use serde_json::{json, Value};
use tauri::webview::{NewWindowResponse, PageLoadEvent};
use tauri::{AppHandle, Manager, RunEvent, WebviewUrl, WebviewWindow, WebviewWindowBuilder, WindowEvent};

use crate::{bridge, protocol, util};

pub const SCHEME: &str = "floraleaf";
pub const WINDOW: &str = "main";

/// Where the app is served from. Tauri maps custom schemes to http://<scheme>.localhost on Windows.
pub fn origin() -> &'static str {
    if cfg!(windows) {
        "http://floraleaf.localhost"
    } else {
        "floraleaf://localhost"
    }
}

pub struct ExportFile {
    pub file: File,
    pub path: PathBuf,
}

#[derive(Default)]
pub struct Shared {
    // Media files are only served once the page has been handed them through import, a
    // project file or the recordings folder. Exports may only write to a path the user
    // picked in a save dialog, or into a folder the user picked for batch conversion.
    pub allowed_media: HashSet<String>,
    pub allowed_outputs: HashSet<String>,
    pub allowed_dirs: HashSet<String>,
    pub exports: HashMap<u32, Arc<Mutex<ExportFile>>>,
    pub next_id: u32,
    pub pending_open: Option<PathBuf>,
    /// Newest save each project has written, so a slow write never lands after a newer one.
    pub last_save: HashMap<String, f64>,
}

pub struct Host {
    pub user_data: PathBuf,
    pub smoke: bool,
    pub e2e: Option<PathBuf>,
    pub dev_url: Option<String>,
    pub shared: Mutex<Shared>,
    pub save_locks: Mutex<HashMap<String, Arc<Mutex<()>>>>,
    close_ok: AtomicBool,
    asking: AtomicBool,
    close_round: AtomicU64,
    loaded_once: AtomicBool,
    pub exit_code: AtomicI32,
}

impl Host {
    pub fn projects_dir(&self) -> PathBuf {
        self.user_data.join("projects")
    }
    pub fn recordings_dir(&self) -> PathBuf {
        self.user_data.join("recordings")
    }
    pub fn fonts_dir(&self) -> PathBuf {
        self.user_data.join("fonts")
    }
    pub fn stickers_dir(&self) -> PathBuf {
        self.user_data.join("stickers")
    }
    pub fn imported_dir(&self) -> PathBuf {
        self.user_data.join("imported")
    }
    pub fn settings_file(&self) -> PathBuf {
        self.user_data.join("settings.json")
    }

    pub fn allow_media(&self, file: &Path) -> String {
        let full = util::full(file);
        self.shared.lock().unwrap().allowed_media.insert(util::key(&full));
        format!("{}/media/{}", origin(), util::to_b64url(&full.to_string_lossy()))
    }

    pub fn media_allowed(&self, file: &Path) -> bool {
        self.shared.lock().unwrap().allowed_media.contains(&util::key(file))
    }

    pub fn file_result(&self, file: &Path) -> Value {
        json!({ "path": file.to_string_lossy(), "url": self.allow_media(file) })
    }

    // ---- Close handshake -----------------------------------------------------------
    // Closing the window asks the editor to save first, so the last edits are never lost.
    // Inside a project the close button saves and goes back to Home instead; the page
    // answers closeCancel then. If the page does not answer in time, the window closes.

    pub fn begin_close(self: &Arc<Self>, window: &WebviewWindow, quitting: bool) {
        if self.asking.swap(true, Ordering::SeqCst) {
            return;
        }
        let round = self.close_round.fetch_add(1, Ordering::SeqCst) + 1;
        post(window, "app:beforeClose", json!({ "quitting": quitting }));
        let host = self.clone();
        let window = window.clone();
        std::thread::spawn(move || {
            std::thread::sleep(Duration::from_secs(6));
            if host.asking.load(Ordering::SeqCst) && host.close_round.load(Ordering::SeqCst) == round {
                host.finish_close(&window);
            }
        });
    }

    pub fn finish_close(&self, window: &WebviewWindow) {
        if self.close_ok.swap(true, Ordering::SeqCst) {
            return;
        }
        self.asking.store(false, Ordering::SeqCst);
        let _ = window.destroy();
    }

    pub fn close_ready(&self, window: &WebviewWindow) {
        if self.asking.load(Ordering::SeqCst) {
            self.finish_close(window);
        }
    }

    pub fn cancel_close(&self) {
        self.close_round.fetch_add(1, Ordering::SeqCst);
        self.asking.store(false, Ordering::SeqCst);
    }

    /// Close now, without the save handshake (test runs).
    pub fn quit(&self, app: &AppHandle) {
        self.close_ok.store(true, Ordering::SeqCst);
        app.exit(self.exit_code.load(Ordering::SeqCst));
    }
}

/// Send an event to the page (any thread).
pub fn post(window: &WebviewWindow, kind: &str, payload: Value) {
    let msg = json!({ "type": kind, "payload": payload });
    let _ = window.eval(format!("window.__flEmit&&window.__flEmit({msg})"));
}

pub fn post_state(window: &WebviewWindow) {
    let maximized = window.is_maximized().unwrap_or(false);
    post(window, "window:state", json!({ "maximized": maximized }));
}

fn flproj_arg<'a>(args: impl IntoIterator<Item = &'a String>) -> Option<PathBuf> {
    args.into_iter().find(|a| a.to_lowercase().ends_with(".flproj")).map(PathBuf::from)
}

/// A second launch (or a file opened from the file manager) hands its project to the window.
fn open_in_window(app: &AppHandle, file: Option<PathBuf>) {
    let Some(window) = app.get_webview_window(WINDOW) else { return };
    if let Some(file) = file {
        if let Some(host) = app.try_state::<Arc<Host>>() {
            host.shared.lock().unwrap().pending_open = Some(file);
        }
        post(&window, "app:openFile", Value::Null);
    }
    if window.is_minimized().unwrap_or(false) {
        let _ = window.unminimize();
    }
    let _ = window.show();
    let _ = window.set_focus();
}

fn user_data_dir(app: &AppHandle) -> PathBuf {
    if let Ok(dir) = std::env::var("FLORALEAF_USER_DATA") {
        if !dir.is_empty() {
            return PathBuf::from(dir);
        }
    }
    // Windows: %APPDATA%\FloraLeaf, the folder the Electron and WebView2 builds used, so
    // existing projects, fonts and settings carry over. macOS: ~/Library/Application Support.
    // Linux: ~/.local/share.
    app.path().data_dir().map(|d| d.join("FloraLeaf")).unwrap_or_else(|_| PathBuf::from("FloraLeaf"))
}

fn web_data_dir(app: &AppHandle) -> PathBuf {
    if let Ok(dir) = std::env::var("FLORALEAF_USER_DATA") {
        if !dir.is_empty() {
            return PathBuf::from(dir).join("WebView");
        }
    }
    let base = app.path().local_data_dir().unwrap_or_else(|_| std::env::temp_dir()).join("FloraLeaf");
    if cfg!(windows) {
        base.join("WebView2")
    } else {
        base.join("WebView")
    }
}

fn is_app_url(url: &tauri::Url, dev_url: Option<&str>) -> bool {
    let s = url.as_str();
    if s.starts_with(&format!("{}/", origin())) {
        return true;
    }
    // Tauri's own blank page while the window is being set up.
    if s == "about:blank" {
        return true;
    }
    matches!(dev_url, Some(d) if s.starts_with(d))
}

pub fn run() -> i32 {
    let args: Vec<String> = std::env::args().collect();
    let smoke = args.iter().any(|a| a == "--smoke");
    let from_setup = args.iter().any(|a| a == "--from-setup");
    let open_file = flproj_arg(args.iter().skip(1));

    #[cfg(windows)]
    {
        // Matches the installer's shortcuts, so Windows groups the taskbar button correctly.
        crate::win::set_app_id();
        if !crate::win::webview2_ready() {
            // Opened by the installer's "launch when done": stay quiet; the prompt shows when the user opens FloraLeaf.
            if !smoke && !from_setup {
                crate::win::ask_for_webview2();
            }
            println!("SMOKE-FAILED WebView2 runtime not found");
            return 1;
        }
    }
    #[cfg(not(windows))]
    let _ = from_setup;

    let mut builder = tauri::Builder::default();
    // One window at a time, so two copies can't overwrite the same project.
    if !smoke {
        builder = builder.plugin(tauri_plugin_single_instance::init(|app, argv, _cwd| {
            open_in_window(app, flproj_arg(argv.iter().skip(1)));
        }));
    }
    let builder = builder
        .plugin(tauri_plugin_dialog::init())
        .register_asynchronous_uri_scheme_protocol(SCHEME, protocol::handle)
        .invoke_handler(tauri::generate_handler![crate::ipc::fl_ipc])
        .setup(move |app| {
            let handle = app.handle().clone();
            let e2e = std::env::var("FLORALEAF_E2E").ok().filter(|s| !s.is_empty()).map(PathBuf::from);
            let dev_url = std::env::var("FLORALEAF_DEV_URL").ok().filter(|s| !s.is_empty());
            let devtools = cfg!(debug_assertions) || args.iter().any(|a| a == "--devtools") || dev_url.is_some();
            let host = Arc::new(Host {
                user_data: user_data_dir(&handle),
                smoke,
                e2e: e2e.clone(),
                dev_url: dev_url.clone(),
                shared: Mutex::new(Shared { pending_open: open_file.clone(), next_id: 1, ..Default::default() }),
                save_locks: Mutex::new(HashMap::new()),
                close_ok: AtomicBool::new(false),
                asking: AtomicBool::new(false),
                close_round: AtomicU64::new(0),
                loaded_once: AtomicBool::new(false),
                exit_code: AtomicI32::new(0),
            });
            app.manage(host.clone());
            build_window(&handle, &host, devtools)?;
            Ok(())
        });

    let app = match builder.build(tauri::generate_context!()) {
        Ok(app) => app,
        Err(e) => {
            println!("SMOKE-FAILED {e}");
            if !smoke {
                show_error(&format!("FloraLeaf could not start its window:\n\n{e}"));
            }
            return 1;
        }
    };

    app.run_return(|app, event| {
        match event {
            // macOS hands opened files to the running app instead of the command line.
            #[cfg(target_os = "macos")]
            RunEvent::Opened { urls } => {
                let file = urls.iter().filter_map(|u| u.to_file_path().ok()).find(|p| util::ext_of(p) == ".flproj");
                open_in_window(app, file);
            }
            RunEvent::ExitRequested { api, code, .. } => {
                // Quitting from the macOS menu or the dock: run the save handshake first.
                if code.is_none() {
                    if let (Some(host), Some(window)) = (app.try_state::<Arc<Host>>(), app.get_webview_window(WINDOW)) {
                        if !host.close_ok.load(Ordering::SeqCst) {
                            api.prevent_exit();
                            host.begin_close(&window, true);
                        }
                    }
                }
            }
            _ => {}
        }
    })
}

fn build_window(app: &AppHandle, host: &Arc<Host>, devtools: bool) -> tauri::Result<()> {
    let url = match &host.dev_url {
        Some(dev) => WebviewUrl::External(dev.parse().map_err(|e| tauri::Error::AssetNotFound(format!("{e}")))?),
        None => WebviewUrl::CustomProtocol(format!("{}/index.html", origin()).parse().unwrap()),
    };
    let os = if cfg!(windows) {
        "windows"
    } else if cfg!(target_os = "macos") {
        "macos"
    } else {
        "linux"
    };
    let dev = host.dev_url.clone();
    let load_host = host.clone();
    let mut b = WebviewWindowBuilder::new(app, WINDOW, url)
        .title("FloraLeaf")
        .inner_size(1500.0, 920.0)
        .min_inner_size(1100.0, 680.0)
        .center()
        .background_color(tauri::window::Color(0x0c, 0x1a, 0x26, 0xff))
        .initialization_script(bridge::script(host.e2e.is_some(), os))
        // HTML drag and drop stays with the page (dropping files, dragging clips to the timeline).
        .disable_drag_drop_handler()
        .zoom_hotkeys_enabled(false)
        .devtools(devtools)
        // Exports keep running at full speed while the window is covered or minimised.
        .background_throttling(tauri::utils::config::BackgroundThrottlingPolicy::Disabled)
        .data_directory(web_data_dir(app))
        .on_navigation(move |url| is_app_url(url, dev.as_deref()))
        .on_new_window(|_, _| NewWindowResponse::Deny)
        .on_page_load(move |webview, payload| {
            if payload.event() != PageLoadEvent::Finished {
                return;
            }
            if let Some(window) = webview.app_handle().get_webview_window(WINDOW) {
                post_state(&window);
                if !load_host.loaded_once.swap(true, Ordering::SeqCst) && load_host.smoke {
                    run_smoke(load_host.clone(), window);
                }
            }
        });

    #[cfg(windows)]
    {
        // FloraLeaf draws its own title bar on Windows (CSS app-region areas move the window).
        let mut flags = String::from(
            "--disable-features=msWebOOUI,msPdfOOUI,msSmartScreenProtection,CalculateNativeWinOcclusion \
             --disable-renderer-backgrounding --disable-background-timer-throttling \
             --disable-backgrounding-occluded-windows --autoplay-policy=no-user-gesture-required",
        );
        // Test runs only: a fake camera and microphone, and the whole screen picked without asking.
        if host.smoke && std::env::var("FLORALEAF_FAKE_MEDIA").as_deref() == Ok("1") {
            flags.push_str(
                " --use-fake-device-for-media-stream --use-fake-ui-for-media-stream \
                 --auto-select-desktop-capture-source=\"Entire screen\"",
            );
        }
        b = b.decorations(false).additional_browser_args(&flags);
    }
    if !host.smoke {
        // Opens maximized; the centred size is what Restore goes back to.
        b = b.maximized(true);
    }

    let window = b.build()?;

    #[cfg(windows)]
    crate::win::setup_webview(&window, devtools);
    #[cfg(target_os = "linux")]
    crate::linux::setup_webview(&window, devtools);

    let event_host = host.clone();
    let event_window = window.clone();
    window.on_window_event(move |event| match event {
        WindowEvent::CloseRequested { api, .. } => {
            if !event_host.close_ok.load(Ordering::SeqCst) {
                api.prevent_close();
                event_host.begin_close(&event_window, false);
            }
        }
        WindowEvent::Resized(_) => post_state(&event_window),
        _ => {}
    });
    Ok(())
}

// ---- Smoke and end-to-end test runs ------------------------------------------------

const SMOKE_SCRIPT: &str = r#"(async () => ({
  title: document.title,
  root: document.getElementById('root').children.length,
  text: document.body.innerText.slice(0, 200),
  webgl2: !!document.createElement('canvas').getContext('webgl2'),
  desktop: !!window.floraleaf,
  worklet: await new AudioContext().audioWorklet.addModule(URL.createObjectURL(new Blob(['registerProcessor("x",class extends AudioWorkletProcessor{process(){return true}})'], { type: 'text/javascript' }))).then(() => true).catch((e) => e.message),
  networkBlocked: await fetch('https://example.com/').then(() => false).catch(() => true),
  wasmAllowed: await WebAssembly.compile(new Uint8Array([0, 97, 115, 109, 1, 0, 0, 0])).then(() => true).catch((e) => e.message),
  bundledAssets: Object.fromEntries(await Promise.all(['./fonts/fonts.json', './models/selfie_segmenter.tflite', './models/face_detector.tflite', './mediapipe/vision_wasm_internal.wasm', './mediapipe/vision_wasm_internal.js']
    .map(async (u) => [u, await fetch(u).then((r) => (r.ok ? r.arrayBuffer().then((b) => b.byteLength) : 'HTTP ' + r.status)).catch((e) => e.message)]))),
  fontsLoaded: await document.fonts.ready.then(() => document.fonts.check('48px "Bebas Neue"')),
  hostCall: await window.floraleaf.getSettings().then(() => true).catch((e) => e.message),
  h264: typeof VideoEncoder === 'undefined' ? 'no WebCodecs' : await VideoEncoder.isConfigSupported({ codec: 'avc1.640028', width: 1280, height: 720, bitrate: 4e6, framerate: 30 }).then(r => r.supported).catch(() => false),
  vp9: typeof VideoEncoder === 'undefined' ? 'no WebCodecs' : await VideoEncoder.isConfigSupported({ codec: 'vp09.00.40.08', width: 1280, height: 720, bitrate: 4e6, framerate: 30 }).then(r => r.supported).catch(() => false),
  aac: typeof AudioEncoder === 'undefined' ? 'no WebCodecs' : await AudioEncoder.isConfigSupported({ codec: 'mp4a.40.2', sampleRate: 48000, numberOfChannels: 2, bitrate: 192000 }).then(r => r.supported).catch(() => false),
  opus: typeof AudioEncoder === 'undefined' ? 'no WebCodecs' : await AudioEncoder.isConfigSupported({ codec: 'opus', sampleRate: 48000, numberOfChannels: 2, bitrate: 192000 }).then(r => r.supported).catch(() => false),
}))()"#;

fn run_smoke(host: Arc<Host>, window: WebviewWindow) {
    std::thread::spawn(move || {
        std::thread::sleep(Duration::from_millis(2500));
        if let Some(e2e) = &host.e2e {
            if std::env::var("FLORALEAF_E2E_MINIMIZE").map(|v| !v.is_empty()).unwrap_or(false) {
                let _ = window.minimize();
                std::thread::sleep(Duration::from_millis(800));
            }
            let media = Value::String(std::env::var("FLORALEAF_E2E_MEDIA").unwrap_or_default());
            let code = match std::fs::read_to_string(e2e) {
                Ok(c) => c,
                Err(e) => {
                    println!("E2E-FAILED {e}");
                    host.exit_code.store(1, Ordering::SeqCst);
                    host.quit(window.app_handle());
                    return;
                }
            };
            let _ = window.eval(format!(
                "window.__e2eMedia={media};\nPromise.resolve((\n{code}\n)).then((r) => window.__flReport('E2E', r), (e) => window.__flReport('E2E-FAILED', String(e && e.message || e)));"
            ));
        } else {
            let _ = window.eval(format!(
                "{SMOKE_SCRIPT}.then((r) => window.__flReport('SMOKE', r), (e) => window.__flReport('SMOKE-FAILED', String(e && e.message || e)));"
            ));
        }
    });
}

/// A test run's result: print it, then quit.
pub fn report(host: &Arc<Host>, app: &AppHandle, kind: &str, value: &str) {
    println!("{kind} {value}");
    if kind == "SMOKE-FAILED" {
        host.exit_code.store(1, Ordering::SeqCst);
    }
    let host = host.clone();
    let app = app.clone();
    std::thread::spawn(move || {
        std::thread::sleep(Duration::from_millis(100));
        host.quit(&app);
    });
}

pub fn show_error(text: &str) {
    #[cfg(windows)]
    crate::win::message_box(text, false);
    #[cfg(not(windows))]
    eprintln!("{text}");
}
