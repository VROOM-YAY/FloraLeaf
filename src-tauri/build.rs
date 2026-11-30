fn main() {
    // `fl_ipc` is the one command the page calls; declaring it lets capabilities allow it.
    tauri_build::try_build(
        tauri_build::Attributes::new()
            .app_manifest(tauri_build::AppManifest::new().commands(&["fl_ipc"])),
    )
    .expect("failed to run tauri-build");
}
