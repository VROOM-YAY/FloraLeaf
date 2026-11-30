# FloraLeaf

A multi-track video editor, motion graphics maker for Windows. It runs offline with no account, no login and no watermark, and the app's security policy blocks remote connections.

## Run it

```bash
npm install
```

```bash
npm start
```

To build the Windows installer (`release/FloraLeaf Setup.exe`, about 9 MB):

```bash
npm run dist
```

This needs NSIS (`makensis.exe`). The build finds it on `PATH`, in `NSIS_HOME`, in a normal NSIS install, or in an old electron-builder cache. Install it with `winget install NSIS.NSIS` if it is missing.

The installer lets you choose the install folder, adds Start menu and desktop shortcuts, and opens `.flproj` project files with FloraLeaf. Uninstalling keeps your projects. Installing over an older Electron-based FloraLeaf removes its runtime and keeps your projects. The builds are not code-signed, so Windows SmartScreen shows a warning the first time; choose **More info**, then **Run anyway**.

## Desktop shell

FloraLeaf no longer bundles Electron. The window is a small native program (`host/FloraLeaf.cs`) that shows the editor with Microsoft Edge WebView2, the Chromium engine that comes with Windows 11 and nearly all Windows 10 PCs. If a PC is missing it, FloraLeaf offers to open Microsoft's download page. The installed app is about 28 MB instead of about 335 MB.

- `host/FloraLeaf.cs` is the window, the custom title bar, file access, media serving with seeking, Windows speech, dialogs and single-instance handling. It builds with the C# compiler that comes with Windows (.NET Framework 4.8), so no SDK is needed.
- `host/bridge.js` is injected into the page and provides the same `window.floraleaf` API the Electron preload did.
- `host/lib` holds the WebView2 SDK files (from the `Microsoft.Web.WebView2` NuGet package).
- Projects, fonts, stickers and settings stay in `%APPDATA%\FloraLeaf`, the same folder as before.

| Command | Does |
| --- | --- |
| `npm run host` | Builds `release/win-unpacked` from `dist/` |
| `npm start` | Builds everything and opens the app |
| `npm run start:dev` | Opens the built app on the `npm run dev` server, with DevTools |
| `npm run smoke` | Checks WebGL2, WebCodecs, WebAssembly, AudioWorklet, the bundled assets and the network block |

## Motion graphics

The **Motion** tab holds 44 ready-made animations: moving words, titles, loaders, backgrounds, accents, charts and wipes. Click one to add it at the playhead; hover to preview it. Everything stays editable in the **Motion** panel on the right, in three steps:

1. **Shape.** Square, pill, circle, triangle, polygon, star, ring, arc, line, heart, plus, arrow, words, an animated number, bars, a pie or donut, or a trend line. A shape can morph into another.
2. **Copies.** One, a row, a grid, honeycomb, circle, spiral, scatter, flower, wave, heart, infinity or a stack. Grids and scatters can fill the frame at any aspect ratio.
3. **Movement.** Add named moves such as Pop in, Rise up, Draw on, Wave, Wiggle, Orbit, Fall, Twinkle, Moving spotlight, Fade out or Mixed sizes. "One by one" and "Ripple" spread a move across the copies, and **More options** picks the order, the feel and what the move changes.

Layers stack, with palettes, outlines, glow and trails on each. **Loop seamlessly** snaps every repeating move to whole cycles so the last frame leads back into the first. Every slider has the usual keyframe diamond.

A motion clip is an ordinary clip: it trims, splits, takes effects, masks and in and out animations, and it renders in the same export as your video. Scenes are drawn from the time alone, so preview and export match frame for frame, at any resolution.

Not included: a node graph, physics, 3D, scripting, custom bezier path drawing and Lottie export.

## What's new

- **Find a command (Ctrl+K).** Type a few letters of what you want, such as "split", "9:16" or a marker's name, and press Enter. It covers editing, playback, panels, the canvas, markers and the project.
- **Work area.** Press I and O to mark a start and an end on the timeline, or use the In and Out buttons, and drag either end on the ruler. Loop playback stays inside it, and Export offers it as a range. X clears it.
- **Markers you can name.** Right-click or double-click a marker to name it, recolour it or delete it, and drag it to move it. The Markers button lists them, jumps to any of them, and copies them as a chapter list (`0:00 Intro`) for a video description.
- **Colour tags.** Right-click a clip to tag it with a colour, then select every clip with that tag.
- **Timeline editing:** comma and full stop nudge the selection one frame (Shift: ten), "Select everything after the playhead", "Close gaps on this track", and trim to the playhead from the clip menu.
- The timeline remembers its height.
- **Motion graphics**, described above.
- **Saves when you close.** Closing the window saves the open project first, and FloraLeaf reopens it next time (Settings can turn that off). The previous save of every project is kept as a backup and used if the main file is ever damaged. The top bar shows whether everything is saved.
- **Your own fonts and stickers.** Imported fonts (.ttf, .otf, .woff, .woff2) and sticker images are copied into FloraLeaf and show up in every project. Font names come from the font file itself.
- **My templates.** Select clips and save them as a template, then insert it into any project.
- **Project files.** Save a project as a `.flproj` file and open it on another computer. Rename, duplicate and search projects on the home screen.
- **Export** to animated GIF and M4A audio, export only the selected clips, and hear a short chime when an export finishes.
- **Editing:** Q and W trim the start or end of a clip to the playhead, Ctrl+E opens export, pan and zoom moves, six more speed presets (montage, hero moment, bullet time, jumper, flash in and out), and "use this transition on every cut".
- **Text:** ten background shapes (pill, speech bubble, circle, underline, marker, banner, arrow, tag, slant), outline-only text, gradient angle, karaoke word highlighting, 13 new letter animations, 5 new text loops, and 22 new styles.
- **Motion:** 9 new in and out animations (including a draw-on that traces shape stickers) and 7 new loops, including a credits roll and a marquee.
- **More content:** 32 new effects (360° panorama view, tiny planet, twirl, bulge, speed lines, code rain, watercolour, cartoon, embers, lightning, underwater and more), 26 new transitions, 16 new filters, 12 new templates, 12 new sound effects, and about 160 new stickers.
- **Search** in effects, transitions, filters and stickers.

## Settings

- **Settings** (gear icon in the top bar or on the home screen) has the default preview quality, and the default canvas and frame rate for new projects. It also lists every keyboard shortcut.
- Settings are saved in `settings.json` in the app's data folder.

## Features

**Editing**
- Multi-track timeline with a magnetic main track, snapping, markers, zoom, track mute, hide and lock
- Split, trim, ripple delete, duplicate, copy and paste, multi-select, undo and redo
- Freeze frame, reverse, constant speed, and speed ramps with an editable curve
- Keyframes on position, scale, rotation, opacity, volume and every basic colour control
- On-canvas move, scale and rotate

**Look**
- 33 effects, 24 transitions and 20 filters, all written for FloraLeaf
- Colour controls, colour wheels, HSL per hue, RGB curves, and `.cube` LUT import
- Masks (linear, mirror, circle, rectangle, heart, star), chroma key, 14 blend modes
- Crop, border, drop shadow, in and out animations, adjustment layers, split-screen layouts
- Canvas presets from 9:16 to 21:9, with a colour or blurred background

**Text**
- Styled titles with stroke, shadow, gradient and background
- Stickers and shapes
- Captions, with SRT import and export

**Audio**
- Volume, pan, fades, pitch, 10-band equalizer, compressor, reverb, noise cut
- Voice changer, audio ducking, loudness normalizing, synthesized sound effects
- Waveforms and a live level meter

**Capture and output**
- Voiceover, webcam and screen recording
- MP4 (H.264/AAC), WebM (VP9/Opus) and WAV export up to 4K, plus PNG frame snapshots

## Smart tools that run on this computer

These use small models bundled with the app, or speech engines built into Windows. No account, no upload, and no download at run time.

| Tool | How it works |
| --- | --- |
| Remove background | MediaPipe selfie segmenter, per frame (Apache 2.0, bundled) |
| Blur faces | MediaPipe face detector; mosaic, blur or solid block (Apache 2.0, bundled) |
| Auto reframe | Follows the largest face to fit 9:16, 1:1, 4:5 or 16:9 |
| Text to speech | Windows voices through System.Speech |
| Auto captions | Windows offline speech recogniser, with word timings |
| Clean voice | RNNoise neural noise suppression (BSD, bundled) |
| Voice only / remove vocals | Centre-channel filtering and cancellation |
| Detach audio | Moves a video's sound onto its own clip |
| Auto adjust | Exposure, contrast and white balance from frame statistics |

Limits: speech uses whichever Windows voices and recogniser languages are installed. On the test machine that was two English voices and an English recogniser. The face detector is the short-range model, best for faces fairly close to the camera. Vocal removal needs stereo music with the voice mixed to the centre.

## Content

- 105 effects, 74 transitions and 49 filters
- 296 stickers in 16 groups, plus your own imported stickers. The shapes can be recoloured
- 24 bundled fonts (SIL Open Font License or Apache 2.0, licences in `public/fonts`), plus the computer's own fonts, plus your own imported fonts
- Text: 23 letter-by-letter animations, 9 text loops (including karaoke, shine, neon flicker and glow pulse), ten background shapes, curved, outline-only and gradient text, a second outline, 3D depth and 49 style presets
- Clip animations: 27 in and out animations and 15 loops
- Colour: clarity, dehaze, fill light, black & white with a warm or cool tone, and split toning, alongside the earlier controls
- Adjustment tab with quick looks and your own saved presets
- Templates tab with 20 editable templates plus your own saved templates

Scripts:

```bash
powershell -File scripts/fetch-assets.ps1
```

This re-downloads the bundled fonts and models into `public/`. It's only needed after a fresh checkout.

## Features that replace "AI" tools

These run locally with classic signal processing, so they need no model or server. They are simpler than their AI counterparts.

| Tool | Method |
| --- | --- |
| Scene detection | Colour-histogram distance between frames |
| Silence removal | Short-window loudness threshold |
| Beat detection | Onset energy, with tempo from autocorrelation |
| Motion tracking | Block matching, written to position keyframes |
| Stabilization | The same tracker, smoothed and inverted |
| Colour match | Matches per-channel mean and spread to a reference clip |

## Left out on purpose

These need large trained models or a vendor's cloud service, so they were removed rather than faked:

- Auto captions and speech-to-text, AI translation, text-to-speech, voice cloning
- Text-to-video, image-to-video, AI image, music, sticker and copywriting generators
- AI portrait cutout, object remover, video enhancer and stylizer, face mosaic, avatars
- Cloud storage, team spaces, template and stock-media libraries

Face mosaic has a manual substitute: the Region Redact effect.

## How it relates to CapCut and Filmora

The installed CapCut 9.6 and 9.7 and Filmora 16 were inspected only at the level of file layout, module names and resource folder names, to list their feature families. That pointed at speed presets, pan and zoom, text shapes, a draw-on path animation, panorama view, animated captions and motion presets. No code, shaders, presets, fonts, images, sounds or other assets from either product are included. Every effect name, filter, icon and sound here was written for this project. FloraLeaf is independent and is not affiliated with either company. Before distributing it, check each product's licence terms about reverse engineering.

## How motion graphics relates to Cavalry

An installed copy of Cavalry was inspected through its file layout, linked libraries, node and preset names, and the documentation it ships, to understand its feature families: shapes, distributions that place copies, and behaviours that vary each copy. The FloraLeaf engine, presets, names and icons were written from scratch on the existing Canvas and WebGL pipeline, without decompiling Cavalry or copying its code, presets, shaders, icons, fonts or other assets. FloraLeaf is independent and is not affiliated with Cavalry or Scene Group. Check Cavalry's licence terms about reverse engineering before distributing FloraLeaf.

## Known limits

- **Export speed.** Exports read each frame by seeking the source, about 12 frames per second at 1080p on the test machine, so a 3-minute 1080p video takes roughly 7 to 8 minutes. Decoding with WebCodecs, through Mediabunny, would be the way to make this much faster.
- **Motion tracking** follows what is inside the dashed box. Fit the box to the object: a box that is mostly background follows the background.
- Preview plays through browser media elements, so heavy stacks or 4K sources can drop frames. Lower the preview quality if that happens. Exports are frame-accurate and unaffected.
- Reverse clips play silently and slowly in preview. The export is smooth and includes reversed sound.
- Files must be formats Chromium can decode. HEVC and ProRes depend on what the system supports.
- Audio is decoded whole for waveforms, analysis and export, so a source over about 2 GB may lose its waveform and sound. The export dialog warns when that happens.
- Exports stream to disk, but the audio mix is built in memory, which limits exports of several hours.
- `mp4-muxer` and `webm-muxer` are deprecated in favour of Mediabunny. They work today, and a migration is a sensible future step.

## Tests

The tests drive the real desktop app (`release/win-unpacked/FloraLeaf.exe`, built with `npm run host`) against the dev server, with their own storage folder, so they never touch your projects. Add `-Built` to test the built editor instead of the dev server. Start the dev server first:

```bash
npm run dev
```

Then run a suite. The verify suites and `real` need a video file:

```bash
powershell -File tests/run.ps1 -Name verify-ui -Media "C:\path\to\video.mp4"
```

| Suite | What it checks |
| --- | --- |
| `verify-ui` | Ruler and filmstrip layout, preview click-to-select, text box size, shortcuts after clicking controls, Alt+Enter, F11 and the Settings switch, playback sync |
| `verify-tools` | Speed-ramp splits, retiming, track tidying, silence and beat timing, motion tracking, stabilization, colour match, pitch, SRT, LUTs, split screen, streamed export to disk |
| `e2e` | Frame-accurate preview and export, disk media, project save and reopen |
| `ui` | Every shader, every panel and tab, pointer gestures, a full-feature export |
| `verify-new` | New colour controls, face detection, face blur, cutout, fonts, letter animations, stickers, templates, auto adjust, text to speech, auto captions, clean voice, vocal tools, auto reframe, playhead scissors. Needs a folder containing a portrait photo named `portrait.jpg` passed with `-Media` |
| `open-project` | Opens a copy of a real project, passed with `-Seed`, and checks that it renders |
| `real` | Timing measurements on a real file |
| `verify-motion` | Every motion preset draws, loops without a seam and renders the same twice; the Motion panels work; keyframes, splits, save and reopen, and MP4 export of a motion clip. Pass `-Media "<empty output folder>"` |
| `verify-v11` | Text shapes and animations, motions, stickers, templates, font and sticker libraries, my templates, Q/W trim, pan and zoom, speed presets, GIF and M4A export, project files and the home screen. Pass `-Media "<repo folder>\|<empty output folder>"` |
| `savequit` then `savecheck` | Edits a project and quits at once, then reopens storage to confirm the edit was saved on exit. Run `-Name savequit -Data exit`, then `-Name savecheck -Data exit -Keep` |
| `make-media` | Writes a test MP4 to the path given with `-Media` (`"<path>\|<seconds>"` for a length other than 12 s) |
| `visual-v11` | Screenshots of the main screens |
| `verify-record` | Record tab: live webcam and screen preview, the voiceover waveform growing and stopping with the take, each take landing on the timeline. Run with `$env:FLORALEAF_FAKE_MEDIA = '1'` for a fake camera and microphone and no screen picker |
| `host-bridge` | Every `window.floraleaf` call in the desktop shell: saves, ranges, exports, fonts, speech, shortcuts. Pass `-Media "<empty output folder>\|<a .ttf font>"` |

The verify suites seek up to 20 seconds into the media, so give them a clip of 25 seconds or more (`make-media` can make one).

Screenshots and logs go to `%TEMP%\floraleaf-tests`.
