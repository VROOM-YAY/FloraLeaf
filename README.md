# FloraLeaf

A multi-track video editor and motion-graphics studio. It runs offline with no account, no login
and no watermark, and the app's security policy blocks remote connections.

## What it looks like

FloraLeaf is a dark, single-window editor in the shape of a desktop NLE:

- A **top bar** with the project name, save state, and the gear that opens Settings.
- A **media bin** on the left for clips, audio, images, fonts and stickers.
- A large **preview canvas** in the middle with on-canvas move, scale and rotate handles.
- A **timeline** along the bottom: a magnetic main track plus extra video and audio tracks, with
  zoom, snapping, markers, a work area and per-track mute/hide/lock.
- A **right panel** with tabs for **Motion**, **Effects**, **Text**, **Audio**, **Adjust**,
  **Templates** and **Settings**.

The Motion tab is the motion-graphics side: pick a shape, choose how copies are arranged, then add
named moves such as Pop in, Rise up, Draw on, Wave, Wiggle, Orbit or Twinkle. Every control has the
usual keyframe diamond.

## Features

**Editing**
- Multi-track timeline with a magnetic main track, snapping, markers, zoom, track mute, hide and lock
- Split, trim, ripple delete, duplicate, copy and paste, multi-select, undo and redo
- Freeze frame, reverse, constant speed, and speed ramps with an editable curve
- Keyframes on position, scale, rotation, opacity, volume and every basic colour control
- Find a command with `Ctrl+K`

**Look**
- Effects, transitions and filters written for FloraLeaf
- Colour controls, colour wheels, HSL per hue, RGB curves, and `.cube` LUT import
- Masks, chroma key, blend modes, crop, border, drop shadow, in/out animations, adjustment layers
- Canvas presets from 9:16 to 21:9, with a colour or blurred background

**Text and motion graphics**
- Styled titles with stroke, shadow, gradient and background
- Letter-by-letter animations, text loops, shapes and stickers
- 44 ready-made motion presets, editable in three steps: shape, copies, movement

**Audio**
- Volume, pan, fades, pitch, 10-band equalizer, compressor, reverb, noise cut
- Voice changer, audio ducking, loudness normalising, synthesised sound effects
- Waveforms and a live level meter

**Capture and output**
- Voiceover, webcam and screen recording
- MP4 (H.264/AAC), WebM (VP9/Opus) and WAV export up to 4K, plus PNG snapshots
- GIF and M4A export, export only the selected clips

**On-device tools** (no upload, no account)
- Remove background, blur faces, auto reframe
- Text to speech and auto captions using the system's own speech engines
- Clean voice, vocal removal, detach audio, auto adjust

## Install

The app is built from source; the build produces a normal installer for each system.

### Windows

Requires [Node.js 22+](https://nodejs.org), [Rust](https://rustup.rs), the Visual Studio C++ Build
Tools, and NSIS.

```powershell
git clone https://github.com/VROOM-YAY/FloraLeaf.git
cd FloraLeaf
winget install NSIS.NSIS
npm install
npm run dist
```

This produces `release\FloraLeaf Setup.exe` (about 9 MB). Run it to install:

```powershell
.\release\FloraLeaf Setup.exe
```

The installer lets you choose the install folder, adds Start menu and desktop shortcuts, and opens
`.flproj` project files with FloraLeaf. The build is not code-signed, so SmartScreen shows a warning
the first time: choose **More info**, then **Run anyway**.

### macOS

Requires the Xcode command line tools (`xcode-select --install`), Node.js 22+ and Rust.

```bash
git clone https://github.com/VROOM-YAY/FloraLeaf.git
cd FloraLeaf
npm install
npm run dist:mac
open src-tauri/target/universal-apple-darwin/release/bundle/dmg/*.dmg
```

Drag **FloraLeaf** onto **Applications**. The build is not notarised, so the first launch is blocked
by Gatekeeper. Right-click the app and choose **Open**, or clear the quarantine flag:

```bash
xattr -dr com.apple.quarantine "/Applications/FloraLeaf.app"
```

### Linux

Requires Node.js 22+, Rust and the Tauri system libraries.

```bash
git clone https://github.com/VROOM-YAY/FloraLeaf.git
cd FloraLeaf
sudo apt install -y libwebkit2gtk-4.1-dev build-essential file libxdo-dev libssl-dev \
  libayatana-appindicator3-dev librsvg2-dev rpm
npm install
npm run dist:linux
```

Install the package:

```bash
sudo apt install ./src-tauri/target/release/bundle/deb/*.deb
# or
sudo dnf install ./src-tauri/target/release/bundle/rpm/*.rpm
```

## Run from source

```bash
npm install
npm start
```

On Windows, the window is a small native host (`host/FloraLeaf.cs`) that shows the editor with
Microsoft Edge WebView2. The installed app is about 28 MB instead of about 335 MB because it does
not bundle a browser engine.

| Command | Does |
| --- | --- |
| `npm run dev` | Vite dev server for the editor |
| `npm start` | Builds everything and opens the app |
| `npm run start:dev` | Opens the built app on the dev server, with DevTools |
| `npm run smoke` | Checks WebGL2, WebCodecs, WebAssembly, AudioWorklet, bundled assets and the network block |

## Test

The tests drive the real desktop app against the dev server, with their own storage folder, so they
never touch your projects. Start the dev server first:

```bash
npm run dev
```

Then run a suite:

```bash
powershell -File tests/run.ps1 -Name verify-ui -Media "C:\path\to\video.mp4"
```

Suites include `verify-ui`, `verify-tools`, `e2e`, `ui`, `verify-motion`, `verify-v11`,
`verify-record` and `host-bridge`. Screenshots and logs go to `%TEMP%\floraleaf-tests`.

## Known limits

- Exports read each frame by seeking the source, so a 3-minute 1080p video takes several minutes.
- Motion tracking follows what is inside the tracking box; fit the box to the object.
- Heavy stacks or 4K sources can drop frames in preview. Exports are frame-accurate.
- Files must be formats Chromium can decode; HEVC and ProRes depend on the system.
- Speech tools use whichever Windows voices and recogniser languages are installed.

## Credits

Bundled fonts are SIL Open Font License or Apache 2.0 (licences in `public/fonts`). FloraLeaf is an
independent project and is not affiliated with any commercial editor.

## Licence

MIT — see [LICENSE](LICENSE).
