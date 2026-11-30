//! Offline text-to-speech and speech recognition, from what the OS already has.
//!  - Windows: System.Speech (the same engine the WebView2 build used), via PowerShell.
//!  - macOS:   `say` for speech; no offline recogniser.
//!  - Linux:   `espeak-ng` / `espeak` for speech, if installed; no offline recogniser.
use std::path::Path;
use std::process::{Command, Stdio};

use serde_json::{json, Value};

#[cfg(windows)]
const SCRIPT: &str = include_str!("speech.ps1");

#[cfg(windows)]
fn powershell(mode: &str, envs: &[(&str, String)]) -> Command {
    use base64::Engine;
    use std::os::windows::process::CommandExt;
    // -EncodedCommand takes the script as base64 UTF-16, so no quoting or temp file is needed.
    let utf16: Vec<u8> = SCRIPT.encode_utf16().flat_map(|u| u.to_le_bytes()).collect();
    let encoded = base64::engine::general_purpose::STANDARD.encode(utf16);
    let mut cmd = Command::new("powershell.exe");
    cmd.args(["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-EncodedCommand", &encoded])
        .env("FL_MODE", mode)
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::null())
        .creation_flags(0x0800_0000); // CREATE_NO_WINDOW
    for (k, v) in envs {
        cmd.env(k, v);
    }
    cmd
}

/// Run the speech script, calling `line` for each line it prints; returns the last "R " result.
#[cfg(windows)]
fn run_script(mode: &str, envs: &[(&str, String)], mut line: impl FnMut(&str)) -> Result<String, String> {
    use std::io::{BufRead, BufReader};
    let mut child = powershell(mode, envs).spawn().map_err(|e| format!("Windows speech is unavailable ({e})"))?;
    let mut result = None;
    let mut error = None;
    for l in BufReader::new(child.stdout.take().unwrap()).lines().map_while(Result::ok) {
        if let Some(r) = l.strip_prefix("R ") {
            result = Some(r.to_string());
        } else if let Some(e) = l.strip_prefix("E ") {
            error = Some(e.to_string());
        } else {
            line(&l);
        }
    }
    let _ = child.wait();
    match (result, error) {
        (_, Some(e)) => Err(e),
        (Some(r), None) => Ok(r),
        (None, None) => Err("Windows speech did not answer".into()),
    }
}

pub fn voices() -> Value {
    #[cfg(windows)]
    {
        run_script("voices", &[], |_| {}).ok().and_then(|r| serde_json::from_str(&r).ok()).unwrap_or_else(|| json!([]))
    }
    #[cfg(target_os = "macos")]
    {
        // "Alex                en_US    # Most people recognize me by my voice."
        let out = Command::new("say").args(["-v", "?"]).output().map(|o| String::from_utf8_lossy(&o.stdout).to_string()).unwrap_or_default();
        let list: Vec<Value> = out
            .lines()
            .filter_map(|l| {
                let head = l.split('#').next()?.trim_end();
                let (name, culture) = head.rsplit_once(char::is_whitespace)?;
                let name = name.trim();
                if name.is_empty() || !culture.contains('_') {
                    return None;
                }
                Some(json!({ "name": name, "culture": culture.replace('_', "-"), "gender": "" }))
            })
            .collect();
        json!(list)
    }
    #[cfg(target_os = "linux")]
    {
        // Pty Language       Age/Gender VoiceName          File                 Other Languages
        //  5  en-gb          --/M       English_(Great_Britain) gmw/en
        let Some(bin) = espeak() else { return json!([]) };
        let out = Command::new(bin).arg("--voices").output().map(|o| String::from_utf8_lossy(&o.stdout).to_string()).unwrap_or_default();
        let list: Vec<Value> = out
            .lines()
            .skip(1)
            .filter_map(|l| {
                let cols: Vec<&str> = l.split_whitespace().collect();
                if cols.len() < 4 {
                    return None;
                }
                let gender = match cols[2].rsplit('/').next() {
                    Some("M") => "Male",
                    Some("F") => "Female",
                    _ => "",
                };
                Some(json!({ "name": cols[3], "culture": cols[1], "gender": gender }))
            })
            .collect();
        json!(list)
    }
}

#[cfg(target_os = "linux")]
fn espeak() -> Option<&'static str> {
    ["espeak-ng", "espeak"].into_iter().find(|b| Command::new(b).arg("--version").stdout(Stdio::null()).stderr(Stdio::null()).status().is_ok())
}

/// Speak `text` into a WAV file. `rate` is -10 (slowest) .. 10 (fastest), 0 is normal.
pub fn speak(text: &str, voice: &str, rate: i32, file: &Path) -> Result<(), String> {
    let text_file = std::env::temp_dir().join(format!("floraleaf-tts-{}.txt", crate::util::now_ms()));
    std::fs::write(&text_file, text).map_err(|e| e.to_string())?;
    let result = speak_file(&text_file, voice, rate, file);
    let _ = std::fs::remove_file(&text_file);
    result
}

fn speak_file(text_file: &Path, voice: &str, rate: i32, file: &Path) -> Result<(), String> {
    #[cfg(windows)]
    {
        run_script(
            "speak",
            &[
                ("FL_TEXT_FILE", text_file.to_string_lossy().to_string()),
                ("FL_VOICE", voice.to_string()),
                ("FL_RATE", rate.to_string()),
                ("FL_OUT", file.to_string_lossy().to_string()),
            ],
            |_| {},
        )
        .map(|_| ())
    }
    #[cfg(not(windows))]
    {
        // Words per minute: 175 is normal; ±10 is about 3x faster or slower, like Windows.
        let wpm = (175.0 * 3f64.powf(rate as f64 / 10.0)).round() as i32;
        #[cfg(target_os = "macos")]
        let mut cmd = {
            let mut c = Command::new("say");
            if !voice.is_empty() {
                c.args(["-v", voice]);
            }
            c.args(["-r", &wpm.to_string(), "--file-format=WAVE", "--data-format=LEI16@48000", "-o"]).arg(file).arg("-f").arg(text_file);
            c
        };
        #[cfg(target_os = "linux")]
        let mut cmd = {
            let bin = espeak().ok_or("Text to speech needs espeak-ng (for example: sudo apt install espeak-ng)")?;
            let mut c = Command::new(bin);
            if !voice.is_empty() {
                c.args(["-v", voice]);
            }
            c.args(["-s", &wpm.to_string(), "-w"]).arg(file).arg("-f").arg(text_file);
            c
        };
        let out = cmd.stdout(Stdio::null()).stderr(Stdio::piped()).output().map_err(|e| e.to_string())?;
        if !out.status.success() || !file.exists() {
            let msg = String::from_utf8_lossy(&out.stderr).trim().to_string();
            return Err(if msg.is_empty() { format!("The voice \"{voice}\" could not speak") } else { msg });
        }
        Ok(())
    }
}

pub fn recognizers() -> Value {
    #[cfg(windows)]
    {
        run_script("recognizers", &[], |_| {}).ok().and_then(|r| serde_json::from_str(&r).ok()).unwrap_or_else(|| json!([]))
    }
    #[cfg(not(windows))]
    {
        json!([])
    }
}

/// Offline dictation over a 16 kHz mono WAV, with word timings. `progress` gets seconds done.
pub fn transcribe(wav: &Path, culture: &str, progress: impl Fn(f64)) -> Result<Value, String> {
    #[cfg(windows)]
    {
        let r = run_script(
            "transcribe",
            &[("FL_WAV", wav.to_string_lossy().to_string()), ("FL_CULTURE", culture.to_string())],
            |l| {
                if let Some(p) = l.strip_prefix("P ").and_then(|p| p.trim().parse::<f64>().ok()) {
                    progress(p);
                }
            },
        )?;
        serde_json::from_str(&r).map_err(|e| e.to_string())
    }
    #[cfg(not(windows))]
    {
        let _ = (wav, culture, progress);
        Err("Offline speech recognition is only available on Windows".into())
    }
}
