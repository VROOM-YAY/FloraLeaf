//! The app's own origin (floraleaf://localhost, or http://floraleaf.localhost on Windows):
//! the built editor, plus /media/<path> for local files the page was handed, with range
//! support so <video> can seek. The editor and its media share one origin, so canvases that
//! draw video frames are never tainted.
use std::fs::File;
use std::io::{Read, Seek, SeekFrom};
use std::path::{Path, PathBuf};
use std::sync::Arc;

use tauri::http::{header, Request, Response, StatusCode};
use tauri::{AppHandle, Manager, Runtime, UriSchemeContext, UriSchemeResponder};

use crate::host::Host;
use crate::util;

const CSP: &str = "default-src 'self'; script-src 'self' blob: 'wasm-unsafe-eval'; style-src 'self' 'unsafe-inline'; \
    img-src 'self' blob: data:; media-src 'self' blob:; worker-src 'self' blob:; \
    connect-src 'self' blob: ipc: http://ipc.localhost";

/// An open-ended range request gets a bounded piece; the player asks for the rest.
const RANGE_CHUNK: u64 = 4 * 1024 * 1024;

pub fn handle<R: Runtime>(ctx: UriSchemeContext<'_, R>, request: Request<Vec<u8>>, responder: UriSchemeResponder) {
    let app = ctx.app_handle().clone();
    tauri::async_runtime::spawn_blocking(move || {
        let mut res = serve(&app, &request);
        let h = res.headers_mut();
        h.insert(header::ACCESS_CONTROL_ALLOW_ORIGIN, "*".parse().unwrap());
        h.insert(header::CACHE_CONTROL, "no-store".parse().unwrap());
        responder.respond(res);
    });
}

fn text(status: StatusCode, body: &str) -> Response<Vec<u8>> {
    Response::builder()
        .status(status)
        .header(header::CONTENT_TYPE, "text/plain; charset=utf-8")
        .body(body.as_bytes().to_vec())
        .unwrap()
}

fn serve<R: Runtime>(app: &AppHandle<R>, request: &Request<Vec<u8>>) -> Response<Vec<u8>> {
    if request.method() == tauri::http::Method::OPTIONS {
        return Response::builder()
            .status(StatusCode::NO_CONTENT)
            .header(header::ACCESS_CONTROL_ALLOW_METHODS, "GET, HEAD, OPTIONS")
            .header(header::ACCESS_CONTROL_ALLOW_HEADERS, "*")
            .body(Vec::new())
            .unwrap();
    }
    let raw = request.uri().path();
    let path = percent_encoding::percent_decode_str(raw).decode_utf8_lossy().to_string();
    let range = request.headers().get(header::RANGE).and_then(|v| v.to_str().ok()).map(str::to_string);

    if let Some(encoded) = path.strip_prefix("/media/") {
        let Some(host) = app.try_state::<Arc<Host>>() else { return text(StatusCode::SERVICE_UNAVAILABLE, "Starting") };
        let Some(file) = util::from_b64url(encoded) else { return text(StatusCode::NOT_FOUND, "Not found") };
        let file = util::full(file);
        if !host.media_allowed(&file) {
            return text(StatusCode::FORBIDDEN, "Forbidden");
        }
        return serve_file(&file, range.as_deref());
    }

    let rel = if path == "/" || path.is_empty() { "/index.html".to_string() } else { path };
    match app.asset_resolver().get(rel.clone()) {
        Some(asset) => {
            let mut b = Response::builder().status(StatusCode::OK).header(header::CONTENT_TYPE, asset.mime_type.as_str());
            if asset.mime_type.starts_with("text/html") || rel.ends_with(".html") {
                b = b.header("Content-Security-Policy", CSP);
            }
            b.body(asset.bytes).unwrap()
        }
        None => text(StatusCode::NOT_FOUND, "Not found"),
    }
}

fn mime_of(file: &Path) -> &'static str {
    match util::ext_of(file).as_str() {
        ".mp4" | ".m4v" => "video/mp4",
        ".mov" => "video/quicktime",
        ".webm" => "video/webm",
        ".mkv" => "video/x-matroska",
        ".avi" => "video/x-msvideo",
        ".mp3" => "audio/mpeg",
        ".wav" => "audio/wav",
        ".m4a" => "audio/mp4",
        ".aac" => "audio/aac",
        ".ogg" | ".opus" => "audio/ogg",
        ".flac" => "audio/flac",
        ".png" => "image/png",
        ".jpg" | ".jpeg" => "image/jpeg",
        ".webp" => "image/webp",
        ".gif" => "image/gif",
        ".bmp" => "image/bmp",
        ".svg" => "image/svg+xml",
        ".ico" => "image/x-icon",
        ".ttf" => "font/ttf",
        ".otf" => "font/otf",
        ".woff" => "font/woff",
        ".woff2" => "font/woff2",
        ".json" => "application/json",
        ".txt" | ".srt" => "text/plain",
        _ => "application/octet-stream",
    }
}

/// Serve a local file with HTTP range support, so <video> can seek.
fn serve_file(file: &PathBuf, range: Option<&str>) -> Response<Vec<u8>> {
    let Ok(meta) = std::fs::metadata(file) else { return text(StatusCode::NOT_FOUND, "Not found") };
    if !meta.is_file() {
        return text(StatusCode::NOT_FOUND, "Not found");
    }
    let size = meta.len();
    let mime = mime_of(file);

    if let Some((start, end)) = range.and_then(|r| parse_range(r, size)) {
        if start >= size || end < start {
            return Response::builder()
                .status(StatusCode::RANGE_NOT_SATISFIABLE)
                .header(header::CONTENT_RANGE, format!("bytes */{size}"))
                .body(Vec::new())
                .unwrap();
        }
        let len = end - start + 1;
        let mut buf = vec![0u8; len as usize];
        let read = File::open(file).and_then(|mut f| {
            f.seek(SeekFrom::Start(start))?;
            f.read_exact(&mut buf)
        });
        if read.is_err() {
            return text(StatusCode::NOT_FOUND, "Not found");
        }
        return Response::builder()
            .status(StatusCode::PARTIAL_CONTENT)
            .header(header::CONTENT_TYPE, mime)
            .header(header::ACCEPT_RANGES, "bytes")
            .header(header::CONTENT_RANGE, format!("bytes {start}-{end}/{size}"))
            .header(header::CONTENT_LENGTH, len.to_string())
            .body(buf)
            .unwrap();
    }

    match std::fs::read(file) {
        Ok(bytes) => Response::builder()
            .status(StatusCode::OK)
            .header(header::CONTENT_TYPE, mime)
            .header(header::ACCEPT_RANGES, "bytes")
            .header(header::CONTENT_LENGTH, bytes.len().to_string())
            .body(bytes)
            .unwrap(),
        Err(_) => text(StatusCode::NOT_FOUND, "Not found"),
    }
}

/// "bytes=a-b", "bytes=a-" or "bytes=-n" → inclusive (start, end). Open-ended requests are capped.
fn parse_range(range: &str, size: u64) -> Option<(u64, u64)> {
    let spec = range.trim().strip_prefix("bytes=")?.split(',').next()?.trim();
    let (a, b) = spec.split_once('-')?;
    let (a, b) = (a.trim(), b.trim());
    if a.is_empty() && b.is_empty() {
        return None;
    }
    let last = size.saturating_sub(1);
    let start = if !a.is_empty() { a.parse::<u64>().ok()? } else { size.saturating_sub(b.parse::<u64>().ok()?) };
    let mut end = if !a.is_empty() && !b.is_empty() { b.parse::<u64>().ok()?.min(last) } else { last };
    if a.is_empty() || b.is_empty() {
        end = end.min(start.saturating_add(RANGE_CHUNK - 1));
    }
    Some((start, end))
}

#[cfg(test)]
mod tests {
    use super::parse_range;

    #[test]
    fn ranges() {
        assert_eq!(parse_range("bytes=0-99", 1000), Some((0, 99)));
        assert_eq!(parse_range("bytes=900-", 1000), Some((900, 999)));
        assert_eq!(parse_range("bytes=-100", 1000), Some((900, 999)));
        assert_eq!(parse_range("bytes=0-", 100 << 20), Some((0, (4 << 20) - 1)));
        assert_eq!(parse_range("bytes=0-5000", 1000), Some((0, 999)));
        assert_eq!(parse_range("bytes=-", 1000), None);
    }
}
