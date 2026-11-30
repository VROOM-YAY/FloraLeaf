# Starts the built desktop app.
#   -Dev    load the editor from the vite dev server (npm run dev) instead of the built files
#   -Smoke  check the window's capabilities, print the report and exit
param([switch]$Dev, [switch]$Smoke)
$root = Split-Path -Parent $PSScriptRoot
$exe = Join-Path $root "release\win-unpacked\FloraLeaf.exe"
if (-not (Test-Path $exe)) { throw "Build the app first: npm run host" }
if ($Dev) { $env:FLORALEAF_DEV_URL = "http://localhost:5183" }
if ($Smoke) {
    $env:FLORALEAF_USER_DATA = Join-Path $env:TEMP "floraleaf-smoke"
    $log = Join-Path $env:TEMP "floraleaf-smoke.log"
    $p = Start-Process $exe -ArgumentList "--smoke" -PassThru -RedirectStandardOutput $log
    if (-not $p.WaitForExit(90000)) { $p.Kill(); throw "Smoke test timed out" }
    Get-Content $log
    if (-not (Select-String -Path $log -Pattern '^SMOKE \{' -Quiet)) { exit 1 }
} else {
    Start-Process $exe
}
