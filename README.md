# Pantools

[Open Pantools](https://kallesi.github.io/pantools/)

An installable React and TypeScript converter and video editor. Files stay in the browser. The editor uses [Mediabunny](https://mediabunny.dev/), WebCodecs and Web Audio. [FFmpeg.wasm](https://ffmpegwasm.netlify.app/) handles file conversion and export when a browser lacks the required codecs. The interface uses Radix UI, Lucide, and Inter.

- Extract MP3 or WAV from video, including MOV and MP4, or convert an audio file.
- Select several videos to lay them end to end. Add video appends clips. Select a track, open Position and edit Start (s) or choose At playhead to overlap clips. The last visible layer covers earlier ones. Open Layer to use Inset for picture-in-picture or To front to reorder.
- Add sound accepts multiple audio files or local videos. New sounds start together at the playhead. Trim each track using the handles or Set start and Set end. Open Audio to set the level. Tap the speaker beside any track to mute it. The meter below each speaker shows live levels. Added sounds up to three minutes long also show a waveform. Audio stops at the last video frame.
- Back retains the project for this tab. Choose Resume project to reopen it. Reloading discards edits.
- Export as H.264 MP4 with AAC audio. The editor remuxes untrimmed H.264 video when the source dimensions, pixel format and layout permit. Composite projects use a 30 fps canvas.
- Session history holds outputs in memory until reload. Download files before leaving.
- The production service worker caches the app and the single-threaded FFmpeg core (about 35 MB uncompressed). Allow the first load to finish online. Install on iPhone via Safari → Share → Add to Home Screen.

## Captions

Select a video or sound clip and tap CC beside the time display. Choose English or Chinese to match the speech and tap Generate captions. Keep Pantools in the foreground. Whisper Tiny runs in a worker on the device. The first run downloads roughly 65 MB of engine and model files from Pantools and Hugging Face. The files may need to download again if the browser clears its cache. No media leaves the device.

Review the transcript and adjust each line’s start and end in project seconds. Whisper supplies segment timestamps. Long segments are split into shorter lines with estimated timings. Add line works without a model. Captions follow the clip when it moves, splits or trims. Hide excludes that clip’s captions from preview and export. SRT downloads the visible project captions. Export burns visible captions into the video, which requires re-encoding. Speech recognition does not translate between languages.

## Timeline

Tap or drag across the ruler to seek. Select a clip and choose Split to cut it at the playhead. Duplicate places a copy after the clip, or layers it at the same time if a sound already reaches the end of the video. The magnet toggles snapping to clip boundaries and the playhead, plus edge and center alignment guides in the preview. Zoom up to 32× and use the scroll slider to pan. Tap the resolution beside Export to change the output size.

Undo and redo retain up to 60 edits per project, including changes made before returning home or exporting. On a keyboard use Ctrl or Command with Z, adding Shift to redo.

## iPhone

In Safari, choose a video from Photos or Files. Use Play below the preview. While paused, tap a visible video to select it. Drag the picture to reposition it or pinch with two fingers to scale around their midpoint. You can also drag a corner or open Layer for the scale slider and Reset. Drag a clip horizontally in the timeline to change its start. Drag its edge handles to trim without changing playback speed. The editor uses Web Audio for independent preview levels. Turning off Video reveals the layer underneath, or black when no layer is visible. Export size caps the longer edge at 1280 pixels for 720p or 1920 for 1080p. Choose Original for full resolution. Use Share on the result to save the MP4 to Photos when iOS offers Save Video.

Pantools processes local files. The static site does not run YouTube downloaders.

## Development

Use Node 24 and run `npm ci`, then `npm run dev`. For the installable version run `npm run build` and serve `dist/` at /pantools/ over HTTPS or localhost.

For an offline smoke test, run `npm run preview -- --port 3000` after building, then `npm test` in another terminal. Install ffmpeg, ffprobe and Chromium first. Set CHROMIUM to the browser executable if it differs from /usr/bin/chromium. The test generates synthetic tones and video, disconnects the browser after the app is cached and measures the live preview mix and verifies exported frequencies, picture-in-picture, sequencing, trimming and track switches.

## Limitations

Inline playback depends on the browser's codecs. Preview uses a single Web Audio clock. Browsers without native decoding may not preview large or unsupported audio streams. The exported mix uses the selected levels. Keep the app in the foreground during export. Longer videos and high resolutions can exceed mobile memory or take a long time to encode.

Run `node check-cut.mjs` against the IPv4 production preview on port 3000 for split export, snapping, zoom and history tests.

## Credits

The editor adapts the MIT-licensed TypeScript [OpenCut editor](https://github.com/OpenCut-app/editor/tree/85f41756d18d586377823eaac26117f3c8ccb9ba/apps/web/src) by OpenCut. The command manager, split logic, timeline ruler, snap calculations and preview guides live in `src/opencut`. Pantools uses one clip per layer, a mobile React workspace and local media processing. See [OpenCut license](public/OPENCUT-LICENSE.txt).

The filmstrip and file helpers adapt [OsiVibe](https://github.com/JemaOS/osivibe/tree/6aa8c3ecc19c09035c6a4bd1af8632e064ed1a75/src/utils) by Jema Technology under the [MIT license](public/OSIVIBE-LICENSE.txt). See [third-party notices](public/NOTICES.txt) and the [FFmpeg core license](public/FFMPEG-LICENSE.txt).

## Settings and updates

Use the gear on the home screen to save dark mode, the size for new projects and MP3 quality. Tap Update app to check for a release. If one is available, choose Later to keep editing or Apply update and reload after saving your work. Reloading clears session files and edits.

Run `node check-settings.mjs` after building to exercise update detection, offline behavior, deferral, activation and preference persistence against a temporary local server.

Run `node check-gestures.mjs` against the local production preview to test touch gestures and verify video placement and sound timing in the downloaded MP4. Use `FALLBACK=1 node check-gestures.mjs` to exercise the compatibility encoder.

Preview and timeline controls use [use-gesture](https://github.com/pmndrs/use-gesture) under the MIT license. See [third-party notices](public/NOTICES.txt).

Run `node check-captions.mjs` to verify multilingual preview, SRT and burned-in MP4 timing. Use `FALLBACK=1` for FFmpeg or `WHISPER=1` for the network-dependent model test with synthetic speech. The latter requires FFmpeg with the flite filter.
