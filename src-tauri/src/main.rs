// FloraLeaf desktop app (Windows, macOS, Linux). See host.rs.
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod bridge;
mod host;
mod ipc;
mod protocol;
mod speech;
mod util;

#[cfg(target_os = "linux")]
mod linux;
#[cfg(windows)]
mod win;

fn main() {
    std::process::exit(host::run());
}
