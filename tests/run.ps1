# Runs one test script in the real desktop app (release\win-unpacked\FloraLeaf.exe), with isolated storage.
# Usage: tests/run.ps1 <name> [media path] [timeout seconds]. Needs `npm run dev` running,
# unless -Built is given, which tests the built editor inside the app instead.
# -Data names a storage folder to share between runs (for example a save-then-reopen pair);
# -Keep leaves it in place instead of starting empty.
param([string]$Name, [string]$Media = '', [int]$Timeout = 170, [string]$Seed = '', [string]$Data = '', [switch]$Keep, [switch]$Built, [string]$DevUrl = 'http://localhost:5183')

$root = Split-Path $PSScriptRoot -Parent
$work = Join-Path $env:TEMP 'floraleaf-tests'
$shots = Join-Path $work 'shots'
$data = Join-Path $work ("data-" + $(if ($Data) { $Data } else { $Name }))
if (-not $Keep) { Remove-Item $data -Recurse -Force -ErrorAction SilentlyContinue }
New-Item -ItemType Directory -Force $shots, $data | Out-Null
# Optional: a copy of a real project to open. The original is never touched.
if ($Seed) {
  New-Item -ItemType Directory -Force (Join-Path $data 'projects') | Out-Null
  Copy-Item -LiteralPath $Seed (Join-Path $data 'projects')
}

if ($Built) { Remove-Item Env:FLORALEAF_DEV_URL -ErrorAction SilentlyContinue } else { $env:FLORALEAF_DEV_URL = $DevUrl }
$env:FLORALEAF_E2E = Join-Path $PSScriptRoot "$Name.js"
$env:FLORALEAF_E2E_MEDIA = $Media
$env:FLORALEAF_USER_DATA = $data
$env:FLORALEAF_SHOTS = $shots

$log = Join-Path $work "$Name.log"
$exe = Join-Path $root 'release\win-unpacked\FloraLeaf.exe'
if (-not (Test-Path $exe)) { throw "Build the app first: npm run host" }
$p = Start-Process -FilePath $exe -ArgumentList '--smoke' -NoNewWindow -PassThru -RedirectStandardOutput $log -RedirectStandardError "$log.err"
if (-not $p.WaitForExit($Timeout * 1000)) { $p.Kill(); "$Name TIMED OUT after $Timeout s" }
Get-Content $log | Select-String 'E2E|renderer:error' | Select-Object -First 12 | ForEach-Object { $_.Line }
