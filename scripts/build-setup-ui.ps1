$ErrorActionPreference = "Stop"
$root = Split-Path -Parent $PSScriptRoot
$csc = "$env:WINDIR\Microsoft.NET\Framework64\v4.0.30319\csc.exe"
if (-not (Test-Path $csc)) {
    $csc = "$env:WINDIR\Microsoft.NET\Framework\v4.0.30319\csc.exe"
}
if (-not (Test-Path $csc)) {
    throw "csc.exe not found in .NET Framework folder."
}

$wpfDir = "$env:WINDIR\Microsoft.NET\Framework64\v4.0.30319\WPF"
if (-not (Test-Path $wpfDir)) {
    $wpfDir = "$env:WINDIR\Microsoft.NET\Framework\v4.0.30319\WPF"
}

$src = Join-Path $root "scripts\FloraLeafSetupUI.cs"
$outExe = Join-Path $root "build\FloraLeafSetupUI.exe"
$iconIco = Join-Path $root "build\icon.ico"
$iconPng = Join-Path $root "build\icon.png"
$licenseTxt = Join-Path $root "build\license.txt"

if (-not (Test-Path $iconIco)) {
    $cachedIco = Join-Path $root "release\.icon-ico\icon.ico"
    if (Test-Path $cachedIco) {
        Copy-Item $cachedIco $iconIco -Force
    }
}

$cscArgs = @(
    "/nologo",
    "/target:winexe",
    "/optimize+",
    "/out:$outExe",
    "/r:$wpfDir\PresentationFramework.dll",
    "/r:$wpfDir\PresentationCore.dll",
    "/r:$wpfDir\WindowsBase.dll",
    "/r:System.Xaml.dll",
    "/r:System.Windows.Forms.dll",
    "/r:System.Drawing.dll",
    "/resource:$iconPng,icon.png",
    "/resource:$licenseTxt,license.txt"
)

if (Test-Path $iconIco) {
    $cscArgs += "/win32icon:$iconIco"
}

$cscArgs += $src

Write-Host "[SetupUI] Compiling FloraLeafSetupUI.exe..."
& $csc @cscArgs
if ($LASTEXITCODE -ne 0) {
    throw "Failed to compile FloraLeafSetupUI.cs (exit code $LASTEXITCODE)"
}
Write-Host "[SetupUI] Built $outExe successfully."
