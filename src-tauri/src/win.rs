//! Windows-only parts: the WebView2 runtime check and prompt, WebView2 settings the editor
//! relies on, real paths of dropped files, and the end-to-end test helpers.
use std::path::Path;
use std::sync::mpsc;
use std::time::Duration;

use tauri::WebviewWindow;
use webview2_com::Microsoft::Web::WebView2::Win32::*;
use webview2_com::{
    take_pwstr, CallDevToolsProtocolMethodCompletedHandler, CapturePreviewCompletedHandler, PermissionRequestedEventHandler,
    WebMessageReceivedEventHandler,
};
use windows::core::{Interface, HSTRING, PCWSTR, PWSTR};
use windows::Win32::UI::Shell::{SetCurrentProcessExplicitAppUserModelID, ShellExecuteW};
use windows::Win32::UI::WindowsAndMessaging::{
    MessageBoxW, IDYES, MB_ICONERROR, MB_ICONWARNING, MB_OK, MB_SETFOREGROUND, MB_YESNO, SW_SHOWNORMAL,
};

pub const APP_ID: &str = "app.floraleaf.editor";
const WEBVIEW2_DOWNLOAD_URL: &str = "https://developer.microsoft.com/microsoft-edge/webview2/";

pub fn set_app_id() {
    unsafe {
        let _ = SetCurrentProcessExplicitAppUserModelID(&HSTRING::from(APP_ID));
    }
}

/// True when a WebView2 Runtime is installed.
pub fn webview2_ready() -> bool {
    // Lets the "runtime missing" prompt be checked on a PC that has the runtime.
    if std::env::var("FLORALEAF_SIMULATE_NO_WEBVIEW2").as_deref() == Ok("1") {
        return false;
    }
    let mut version = PWSTR::null();
    let ok = unsafe { GetAvailableCoreWebView2BrowserVersionString(PCWSTR::null(), &mut version) }.is_ok();
    ok && !version.is_null() && !take_pwstr(version).is_empty()
}

pub fn message_box(text: &str, question: bool) -> bool {
    let flags = if question { MB_YESNO | MB_ICONWARNING } else { MB_OK | MB_ICONERROR };
    unsafe { MessageBoxW(None, &HSTRING::from(text), &HSTRING::from("FloraLeaf"), flags | MB_SETFOREGROUND) == IDYES }
}

/// Say WebView2 is missing and offer Microsoft's download page.
pub fn ask_for_webview2() {
    let text = "FloraLeaf needs the Microsoft Edge WebView2 Runtime, which is part of Windows 11 and most Windows 10 PCs, but is missing here.\n\nOpen the download page now?";
    if message_box(text, true) {
        unsafe {
            ShellExecuteW(None, &HSTRING::from("open"), &HSTRING::from(WEBVIEW2_DOWNLOAD_URL), None, None, SW_SHOWNORMAL);
        }
    }
}

/// Settings the WebView2 build had, plus the hook that gives dropped files their real path.
pub fn setup_webview(window: &WebviewWindow, devtools: bool) {
    let _ = window.with_webview(move |wv| unsafe {
        let Ok(core) = wv.controller().CoreWebView2() else { return };
        if let Ok(s) = core.Settings() {
            // The browser's own shortcuts (Ctrl+R reload, Ctrl+P print, F5...) would throw away edits.
            let _ = s.SetAreDefaultContextMenusEnabled(devtools);
            let _ = s.SetIsStatusBarEnabled(false);
            let _ = s.SetIsZoomControlEnabled(false);
            if let Ok(s3) = s.cast::<ICoreWebView2Settings3>() {
                let _ = s3.SetAreBrowserAcceleratorKeysEnabled(devtools);
            }
            if let Ok(s4) = s.cast::<ICoreWebView2Settings4>() {
                let _ = s4.SetIsGeneralAutofillEnabled(false);
                let _ = s4.SetIsPasswordAutosaveEnabled(false);
            }
            if let Ok(s5) = s.cast::<ICoreWebView2Settings5>() {
                let _ = s5.SetIsPinchZoomEnabled(false);
            }
            if let Ok(s6) = s.cast::<ICoreWebView2Settings6>() {
                let _ = s6.SetIsSwipeNavigationEnabled(false);
            }
            // CSS `app-region: drag` areas move the window, like a title bar.
            if let Ok(s9) = s.cast::<ICoreWebView2Settings9>() {
                let _ = s9.SetIsNonClientRegionSupportEnabled(true);
            }
        }

        // Camera, microphone and screen recording: the editor only asks when the user starts one.
        let mut token = 0i64;
        let _ = core.add_PermissionRequested(
            &PermissionRequestedEventHandler::create(Box::new(|_, args| {
                if let Some(args) = args {
                    let _ = args.SetState(COREWEBVIEW2_PERMISSION_STATE_ALLOW);
                }
                Ok(())
            })),
            &mut token,
        );

        // pathForFile: the page posts the File object; WebView2 tells us where it lives.
        let reply_to = core.clone();
        let _ = core.add_WebMessageReceived(
            &WebMessageReceivedEventHandler::create(Box::new(move |_, args| {
                let Some(args) = args else { return Ok(()) };
                let mut raw = PWSTR::null();
                if args.WebMessageAsJson(&mut raw).is_err() {
                    return Ok(());
                }
                let msg: serde_json::Value = serde_json::from_str(&take_pwstr(raw)).unwrap_or_default();
                if msg.get("type").and_then(|t| t.as_str()) != Some("pathForFile") {
                    return Ok(());
                }
                let mut path = String::new();
                if let Ok(args2) = args.cast::<ICoreWebView2WebMessageReceivedEventArgs2>() {
                    if let Ok(objects) = args2.AdditionalObjects() {
                        let mut count = 0u32;
                        let _ = objects.Count(&mut count);
                        for i in 0..count {
                            let Ok(obj) = objects.GetValueAtIndex(i) else { continue };
                            let Ok(file) = obj.cast::<ICoreWebView2File>() else { continue };
                            let mut p = PWSTR::null();
                            if file.Path(&mut p).is_ok() {
                                path = take_pwstr(p);
                                if !path.is_empty() {
                                    break;
                                }
                            }
                        }
                    }
                }
                let reply = serde_json::json!({ "type": "reply", "id": msg.get("id").cloned().unwrap_or(0.into()), "value": path });
                let _ = reply_to.PostWebMessageAsJson(&HSTRING::from(reply.to_string()));
                Ok(())
            })),
            &mut token,
        );
    });
}

// ---- End-to-end test helpers ---------------------------------------------------------

fn wait<T>(rx: mpsc::Receiver<Result<T, String>>) -> Result<T, String> {
    rx.recv_timeout(Duration::from_secs(30)).map_err(|_| "Timed out".to_string())?
}

fn devtools_call(window: &WebviewWindow, method: &str, params: serde_json::Value) -> Result<String, String> {
    let (tx, rx) = mpsc::channel();
    let method = method.to_string();
    window
        .with_webview(move |wv| unsafe {
            let core = match wv.controller().CoreWebView2() {
                Ok(c) => c,
                Err(e) => {
                    let _ = tx.send(Err(e.to_string()));
                    return;
                }
            };
            let done = tx.clone();
            let handler = CallDevToolsProtocolMethodCompletedHandler::create(Box::new(move |hr, json| {
                let _ = done.send(hr.map(|_| json).map_err(|e| e.to_string()));
                Ok(())
            }));
            if let Err(e) = core.CallDevToolsProtocolMethod(&HSTRING::from(method), &HSTRING::from(params.to_string()), &handler) {
                let _ = tx.send(Err(e.to_string()));
            }
        })
        .map_err(|e| e.to_string())?;
    wait(rx)
}

/// Save a PNG of the page.
pub fn capture_png(window: &WebviewWindow, file: &Path) -> Result<(), String> {
    use windows::Win32::Storage::FileSystem::FILE_ATTRIBUTE_NORMAL;
    use windows::Win32::System::Com::{STGM_CREATE, STGM_READWRITE};
    use windows::Win32::UI::Shell::SHCreateStreamOnFileEx;
    let (tx, rx) = mpsc::channel();
    let file = HSTRING::from(file.as_os_str());
    window
        .with_webview(move |wv| unsafe {
            let started = (|| -> windows::core::Result<()> {
                let core = wv.controller().CoreWebView2()?;
                let stream = SHCreateStreamOnFileEx(&file, (STGM_CREATE | STGM_READWRITE).0, FILE_ATTRIBUTE_NORMAL.0, true, None)?;
                let done = tx.clone();
                let keep = stream.clone();
                let handler = CapturePreviewCompletedHandler::create(Box::new(move |hr| {
                    drop(keep);
                    let _ = done.send(hr.map_err(|e| e.to_string()));
                    Ok(())
                }));
                core.CapturePreview(COREWEBVIEW2_CAPTURE_PREVIEW_IMAGE_FORMAT_PNG, &stream, &handler)
            })();
            if let Err(e) = started {
                let _ = tx.send(Err(e.to_string()));
            }
        })
        .map_err(|e| e.to_string())?;
    wait(rx)
}

/// Press a key in the page the way the user would (trusted key events).
pub fn send_key(window: &WebviewWindow, key: &str, mods: &[String]) -> Result<(), String> {
    let mut flags = 0;
    for m in mods {
        match m.as_str() {
            "alt" => flags |= 1,
            "control" | "ctrl" | "commandorcontrol" => flags |= 2,
            "meta" | "cmd" | "command" => flags |= 4,
            "shift" => flags |= 8,
            _ => {}
        }
    }
    let (vk, k, code) = key_info(key);
    let mut ev = serde_json::json!({ "type": "rawKeyDown", "modifiers": flags, "windowsVirtualKeyCode": vk, "key": k, "code": code });
    devtools_call(window, "Input.dispatchKeyEvent", ev.clone())?;
    if k.chars().count() == 1 && flags & 7 == 0 {
        ev["type"] = "char".into();
        ev["text"] = k.clone().into();
        devtools_call(window, "Input.dispatchKeyEvent", ev.clone())?;
        ev.as_object_mut().unwrap().remove("text");
    }
    ev["type"] = "keyUp".into();
    devtools_call(window, "Input.dispatchKeyEvent", ev)?;
    Ok(())
}

fn key_info(key: &str) -> (u32, String, String) {
    let up = key.to_uppercase();
    if key.chars().count() == 1 {
        let c = up.chars().next().unwrap();
        if c == ' ' {
            return (32, " ".into(), "Space".into());
        }
        let code = if c.is_ascii_digit() {
            format!("Digit{c}")
        } else if c.is_alphabetic() {
            format!("Key{c}")
        } else {
            key.to_string()
        };
        return (c as u32, key.to_lowercase(), code);
    }
    let bare = if up.starts_with("ARROW") { &key[5..] } else { key };
    let named: &[(&str, u32, &str)] = &[
        ("backspace", 8, "Backspace"),
        ("tab", 9, "Tab"),
        ("enter", 13, "Enter"),
        ("return", 13, "Enter"),
        ("escape", 27, "Escape"),
        ("esc", 27, "Escape"),
        ("space", 32, " "),
        ("pageup", 33, "PageUp"),
        ("pagedown", 34, "PageDown"),
        ("end", 35, "End"),
        ("home", 36, "Home"),
        ("left", 37, "ArrowLeft"),
        ("up", 38, "ArrowUp"),
        ("right", 39, "ArrowRight"),
        ("down", 40, "ArrowDown"),
        ("insert", 45, "Insert"),
        ("delete", 46, "Delete"),
    ];
    if let Some((_, vk, k)) = named.iter().find(|(n, _, _)| n.eq_ignore_ascii_case(bare)) {
        let code = if *k == " " { "Space".to_string() } else { k.to_string() };
        return (*vk, k.to_string(), code);
    }
    if let Some(n) = up.strip_prefix('F').and_then(|n| n.parse::<u32>().ok()) {
        return (0x6F + n, up.clone(), up);
    }
    (0, key.to_string(), key.to_string())
}
