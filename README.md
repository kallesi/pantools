# Pantools

An installable React and TypeScript converter and video editor. Files are processed in the browser using [FFmpeg.wasm](https://ffmpegwasm.netlify.app/). The interface uses Radix UI, Lucide, and Inter.

- Extract MP3 or WAV from video, including MOV and MP4, or convert an audio file.
- Trim a video and layer one sound file starting at the trim point. Switch picture, source audio and added sound on or off independently. Export as H.264 MP4 with AAC audio.
- Session history holds outputs in memory until reload. Download files before leaving.
- The production service worker caches the app and the single-threaded FFmpeg core (about 35 MB uncompressed). Allow the first load to finish online. Install on iPhone via Safari → Share → Add to Home Screen.

## Development

Use Node 24 and run `npm ci`, then `npm run dev`. For the installable version run `npm run build` and serve `dist/` at the site root over HTTPS or localhost.

For an offline smoke test, run `npm run preview -- --port 3000` after building, then `npm test` in another terminal. Install ffmpeg, ffprobe and Chromium first. Set CHROMIUM to the browser executable if it differs from /usr/bin/chromium. The test generates synthetic tones and video, disconnects the browser after the app is cached and verifies the exported streams.

## Limitations

Inline playback depends on the browser's codecs. Preview volume controls may be limited on iOS. The exported mix uses the selected levels. Keep the app in the foreground during export. Longer videos and high resolutions can exceed mobile memory or take a long time to encode.

Before redistributing the bundled media engine, review the licenses and source distribution obligations of [FFmpeg and its codecs](https://github.com/ffmpegwasm/ffmpeg.wasm#license).
