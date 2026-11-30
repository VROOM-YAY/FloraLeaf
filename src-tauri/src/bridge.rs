//! The page-side half of the bridge (bridge.js), injected before any page script runs.
const BRIDGE: &str = include_str!("bridge.js");

pub fn script(e2e: bool, os: &str) -> String {
    BRIDGE
        .replace("/*E2E*/false", if e2e { "true" } else { "false" })
        .replace("/*OS*/'windows'", &format!("'{os}'"))
}
