# Builds the FloraLeaf desktop app (Tauri v2, src-tauri\) into release\win-unpacked:
#   FloraLeaf.exe   the native window around the WebView2 runtime Windows already has,
#                   with the built editor (vite's dist\) embedded in it
# Run `npm run build` first so dist\ is current.
#
# Needs Rust (rustup.rs) and the Visual Studio C++ Build Tools, like any Tauri app on Windows:
#   winget install Microsoft.VisualStudio.2022.BuildTools --override "--quiet --add Microsoft.VisualStudio.Workload.VCTools --includeRecommended"
$ErrorActionPreference = "Stop"
$root = Split-Path -Parent $PSScriptRoot
$out = Join-Path $root "release\win-unpacked"
$dist = Join-Path $root "dist"

if (-not (Test-Path (Join-Path $dist "index.html"))) { throw "dist\index.html is missing. Run 'npm run build' first." }
if (-not (Get-Command cargo -ErrorAction SilentlyContinue)) { throw "Rust is not installed (cargo not found). Get it from https://rustup.rs" }

Push-Location $root
try {
    Write-Host "[Host] Building FloraLeaf.exe (Tauri)..."
    & npx.cmd tauri build --no-bundle
    if ($LASTEXITCODE -ne 0) { throw "tauri build failed (exit code $LASTEXITCODE)" }
} finally { Pop-Location }

$built = @("FloraLeaf.exe", "floraleaf.exe") | ForEach-Object { Join-Path $root "src-tauri\target\release\$_" } | Where-Object { Test-Path $_ } | Select-Object -First 1
if (-not $built) { throw "src-tauri\target\release\FloraLeaf.exe was not produced." }

# Start clean so nothing from an older build (the WebView2 SDK DLLs, the old app\ folder) is left behind.
Get-Process FloraLeaf -ErrorAction SilentlyContinue | Where-Object { $_.Path -and $_.Path.StartsWith($out, [StringComparison]::OrdinalIgnoreCase) } | Stop-Process -Force -ErrorAction SilentlyContinue
if (Test-Path $out) { Remove-Item $out -Recurse -Force }
New-Item -ItemType Directory -Force $out | Out-Null
Copy-Item $built (Join-Path $out "FloraLeaf.exe") -Force

$size = (Get-ChildItem $out -Recurse -File | Measure-Object Length -Sum).Sum
Write-Host ("[Host] Built {0} ({1:0.0} MB)" -f $out, ($size / 1MB))
