//! Linux-only parts: WebKitGTK settings the editor relies on (camera and microphone for
//! recordings, media playback without a click first, Web Audio).
use tauri::WebviewWindow;
use webkit2gtk::{PermissionRequestExt, SettingsExt, WebViewExt};

pub fn setup_webview(window: &WebviewWindow, devtools: bool) {
    let _ = window.with_webview(move |wv| {
        let view = wv.inner();
        if let Some(s) = WebViewExt::settings(&view) {
            s.set_enable_media_stream(true);
            s.set_enable_mediasource(true);
            s.set_enable_webaudio(true);
            s.set_enable_webgl(true);
            s.set_media_playback_requires_user_gesture(false);
            s.set_enable_developer_extras(devtools);
        }
        // Camera, microphone and screen recording: the editor only asks when the user starts one.
        view.connect_permission_request(|_, request| {
            request.allow();
            true
        });
        if !devtools {
            // No browser context menu (Reload, Back...) that would throw away edits.
            view.connect_context_menu(|_, _, _, _| true);
        }
    });
}
