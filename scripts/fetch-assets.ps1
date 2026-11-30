# Downloads the open-licence fonts and on-device models FloraLeaf bundles.
# Fonts: SIL Open Font License or Apache 2.0 (google/fonts). Models: Apache 2.0 (Google MediaPipe).
$ErrorActionPreference = 'Stop'
$root = Split-Path $PSScriptRoot -Parent
$fonts = Join-Path $root 'public\fonts'
$models = Join-Path $root 'public\models'
New-Item -ItemType Directory -Force $fonts, $models | Out-Null

$base = 'https://raw.githubusercontent.com/google/fonts/main'
$list = @(
  @('Bebas Neue', 'ofl/bebasneue/BebasNeue-Regular.ttf'),
  @('Anton', 'ofl/anton/Anton-Regular.ttf'),
  @('Pacifico', 'ofl/pacifico/Pacifico-Regular.ttf'),
  @('Lobster', 'ofl/lobster/Lobster-Regular.ttf'),
  @('Bangers', 'ofl/bangers/Bangers-Regular.ttf'),
  @('Permanent Marker', 'apache/permanentmarker/PermanentMarker-Regular.ttf'),
  @('Righteous', 'ofl/righteous/Righteous-Regular.ttf'),
  @('Press Start 2P', 'ofl/pressstart2p/PressStart2P-Regular.ttf'),
  @('Abril Fatface', 'ofl/abrilfatface/AbrilFatface-Regular.ttf'),
  @('Montserrat', 'ofl/montserrat/Montserrat[wght].ttf'),
  @('Oswald', 'ofl/oswald/Oswald[wght].ttf'),
  @('Playfair Display', 'ofl/playfairdisplay/PlayfairDisplay[wght].ttf'),
  @('Dancing Script', 'ofl/dancingscript/DancingScript[wght].ttf'),
  @('Caveat', 'ofl/caveat/Caveat[wght].ttf'),
  @('Orbitron', 'ofl/orbitron/Orbitron[wght].ttf'),
  @('Fredoka', 'ofl/fredoka/Fredoka[wdth,wght].ttf'),
  @('Inter', 'ofl/inter/Inter[opsz,wght].ttf'),
  @('Roboto Slab', 'apache/robotoslab/RobotoSlab[wght].ttf'),
  @('Monoton', 'ofl/monoton/Monoton-Regular.ttf'),
  @('Black Ops One', 'ofl/blackopsone/BlackOpsOne-Regular.ttf'),
  @('Great Vibes', 'ofl/greatvibes/GreatVibes-Regular.ttf'),
  @('Shadows Into Light', 'ofl/shadowsintolight/ShadowsIntoLight.ttf'),
  @('Poppins', 'ofl/poppins/Poppins-Bold.ttf'),
  @('Satisfy', 'apache/satisfy/Satisfy-Regular.ttf')
)
$manifest = @()
foreach ($f in $list) {
  $file = ($f[0] -replace ' ', '') + '.ttf'
  $out = Join-Path $fonts $file
  try {
    Invoke-WebRequest -Uri "$base/$($f[1])" -OutFile $out -UseBasicParsing
    $manifest += [ordered]@{ family = $f[0]; file = $file; license = ($f[1] -split '/')[0] }
    "font ok  $($f[0]) $([math]::Round((Get-Item $out).Length / 1KB)) KB"
  } catch { "font FAIL $($f[0]): $($_.Exception.Message)" }
}
$manifest | ConvertTo-Json | Set-Content (Join-Path $fonts 'fonts.json') -Encoding utf8
Invoke-WebRequest -Uri "$base/ofl/montserrat/OFL.txt" -OutFile (Join-Path $fonts 'OFL.txt') -UseBasicParsing
Invoke-WebRequest -Uri 'https://www.apache.org/licenses/LICENSE-2.0.txt' -OutFile (Join-Path $fonts 'APACHE-2.0.txt') -UseBasicParsing

$mp = 'https://storage.googleapis.com/mediapipe-models'
foreach ($m in @(
  @('selfie_segmenter.tflite', "$mp/image_segmenter/selfie_segmenter/float16/latest/selfie_segmenter.tflite"),
  @('face_detector.tflite', "$mp/face_detector/blaze_face_short_range/float16/latest/blaze_face_short_range.tflite")
)) {
  $out = Join-Path $models $m[0]
  try { Invoke-WebRequest -Uri $m[1] -OutFile $out -UseBasicParsing; "model ok  $($m[0]) $([math]::Round((Get-Item $out).Length / 1KB)) KB" }
  catch { "model FAIL $($m[0]): $($_.Exception.Message)" }
}

# MediaPipe's WebAssembly runtime ships inside its npm package.
$wasm = Join-Path $root 'node_modules\@mediapipe\tasks-vision\wasm'
if (Test-Path $wasm) {
  $dest = Join-Path $root 'public\mediapipe'
  New-Item -ItemType Directory -Force $dest | Out-Null
  Copy-Item "$wasm\vision_wasm_internal.*" $dest -Force
  "wasm ok   $((Get-ChildItem $dest).Count) files"
} else { 'wasm FAIL: run npm install first' }
