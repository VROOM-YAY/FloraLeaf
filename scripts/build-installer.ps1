# Packs release\win-unpacked into "release\FloraLeaf Setup.exe" using NSIS.
# Run scripts\build-host.ps1 first.
$ErrorActionPreference = "Stop"
$root = Split-Path -Parent $PSScriptRoot
$src = Join-Path $root "release\win-unpacked"
$release = Join-Path $root "release"
$icon = Join-Path $root "build\icon.ico"
$setupUi = Join-Path $root "build\FloraLeafSetupUI.exe"
$version = (Get-Content (Join-Path $root "package.json") -Raw | ConvertFrom-Json).version

if (-not (Test-Path (Join-Path $src "FloraLeaf.exe"))) { throw "release\win-unpacked\FloraLeaf.exe is missing. Run 'npm run host' first." }
if (-not (Test-Path $setupUi)) { throw "build\FloraLeafSetupUI.exe is missing. Run 'npm run setup-ui' first." }

# makensis: NSIS_HOME, PATH, a normal NSIS install, or the copy electron-builder left in its cache.
$candidates = @()
if ($env:NSIS_HOME) { $candidates += (Join-Path $env:NSIS_HOME "makensis.exe") }
$onPath = Get-Command makensis.exe -ErrorAction SilentlyContinue
if ($onPath) { $candidates += $onPath.Source }
$candidates += "${env:ProgramFiles(x86)}\NSIS\makensis.exe", "$env:ProgramFiles\NSIS\makensis.exe"
$cache = Join-Path $env:LOCALAPPDATA "electron-builder\Cache"
if (Test-Path $cache) { $candidates += (Get-ChildItem $cache -Recurse -Filter makensis.exe -ErrorAction SilentlyContinue | Where-Object { $_.Directory.Name -ne "Bin" } | ForEach-Object FullName) }
$makensis = $candidates | Where-Object { $_ -and (Test-Path $_) } | Select-Object -First 1
if (-not $makensis) { throw "NSIS (makensis.exe) not found. Install it with: winget install NSIS.NSIS" }

function Invoke-Nsis([string]$script, [string]$out, [string[]]$defines) {
    $args = @("/V2", "/INPUTCHARSET", "UTF8", "/DVERSION=$version", "/DSRC=$src", "/DICON=$icon", "/DOUT=$out") + $defines + @($script)
    & $makensis @args
    if ($LASTEXITCODE -ne 0) { throw "makensis failed for $script (exit code $LASTEXITCODE)" }
    Write-Host ("[Installer] {0} ({1:0.0} MB)" -f $out, ((Get-Item $out).Length / 1MB))
}

# Leftovers from the old Electron packaging.
foreach ($old in "FloraLeaf-Setup.exe", "FloraLeaf-portable.exe", "FloraLeaf-Setup.exe.blockmap", "builder-debug.yml", "builder-effective-config.yaml") {
    Remove-Item (Join-Path $release $old) -Force -ErrorAction SilentlyContinue
}

Invoke-Nsis (Join-Path $root "installer\floraleaf.nsi") (Join-Path $release "FloraLeaf Setup.exe") @("/DSETUPUI=$setupUi")
