import { paint, lineAt, timelineCues } from "./captions";
import { isFull, pixels } from "./placement";
import {
  AudioBufferSource,
  BufferTarget,
  CanvasSink,
  CanvasSource,
  EncodedPacketSink,
  EncodedVideoPacketSource,
  Mp4OutputFormat,
  Output,
  canEncodeAudio,
  canEncodeVideo,
  type WrappedCanvas,
} from "mediabunny";
import {
  type Mix,
  type Track,
  projectLength,
  endOf,
  baseVideo,
  lengthOf,
} from "./tracks";
import { parts, schedule, inputFor, type Part } from "./sound";

async function* mixed(tracks: Track[], duration: number, signal: AbortSignal) {
  const sources = tracks
    .filter((t) => t.audible && t.gain && t.start < duration)
    .map((t) => ({
      t,
      iter: parts(
        t,
        t.trim[0],
        Math.min(t.trim[1], t.trim[0] + duration - t.start),
      ),
      next: null as IteratorResult<Part> | null,
    }));
  try {
    for (let start = 0; start < duration; start += 4) {
      signal.throwIfAborted();
      const end = Math.min(duration, start + 4);
      const ctx = new OfflineAudioContext(
        2,
        Math.max(1, Math.round((end - start) * 48000)),
        48000,
      );
      for (const s of sources) {
        const { t, iter } = s;
        if (t.start >= end || endOf(t) <= start) continue;
        const gain = ctx.createGain();
        gain.gain.value = t.gain;
        gain.connect(ctx.destination);
        while (true) {
          signal.throwIfAborted();
          s.next ??= await iter.next();
          if (s.next.done) break;
          const p = s.next.value;
          schedule(ctx, gain, t, p, -start, start, end);
          if (t.start + p.timestamp + p.buffer.duration - t.trim[0] > end)
            break;
          s.next = null;
        }
      }
      yield await ctx.startRendering();
    }
  } finally {
    for (const { iter } of sources) await iter.return(undefined);
  }
}

async function ensureAAC() {
  if (
    !(await canEncodeAudio("aac", { sampleRate: 48000, numberOfChannels: 2 }))
  ) {
    const { registerAacEncoder } = await import("@mediabunny/aac-encoder");
    registerAacEncoder();
  }
}

export async function nativeExport(
  mix: Mix,
  signal: AbortSignal,
  report: (percent: number) => void,
) {
  const { tracks } = mix;
  const cues = timelineCues(tracks);
  const base = baseVideo(tracks);
  const duration = projectLength(tracks);
  const limit =
    mix.size === "Original" ? Infinity : mix.size === "720p" ? 1280 : 1920;
  const scale = Math.min(1, limit / Math.max(base.width, base.height));
  const width = Math.max(2, Math.round((base.width * scale) / 2) * 2),
    height = Math.max(2, Math.round((base.height * scale) / 2) * 2);
  const inputs = new Map(tracks.map((t) => [t, inputFor(t.file)]));
  const target = new BufferTarget();
  const output = new Output({ format: new Mp4OutputFormat(), target });
  const layers: {
    t: Track;
    frames: AsyncGenerator<WrappedCanvas | null, void, unknown>;
    x: number;
    y: number;
    w: number;
    h: number;
  }[] = [];
  let started = false;
  try {
    const visible = tracks.filter((t) => t.picture);
    const single =
      visible.length === 1 &&
      visible[0].start === 0 &&
      lengthOf(visible[0]) === duration &&
      isFull(visible[0].box)
        ? visible[0]
        : null;
    const video = single && (await inputs.get(single)!.getPrimaryVideoTrack());
    const copy =
      !cues.length &&
      single &&
      video &&
      single.trim[0] === 0 &&
      single.trim[1] === single.duration &&
      single.width === width &&
      single.height === height &&
      (await video.getCodec()) === "avc";
    const sounds: Track[] = [];
    for (const t of tracks)
      if (t.audible && t.gain && t.start < duration) {
        if (!t.video || (await inputs.get(t)!.getPrimaryAudioTrack()))
          sounds.push(t);
      }
    const bitrate = Math.min(32e6, Math.max(1.5e6, width * height * 5));
    if (
      !copy &&
      !(await canEncodeVideo("avc", { width, height, bitrate, frameRate: 30 }))
    )
      throw Error("Native AVC unavailable");
    if (sounds.length) await ensureAAC();
    const audio = sounds.length
      ? new AudioBufferSource({ codec: "aac", bitrate: 192000 })
      : null;
    let writeVideo: () => Promise<void>;
    if (copy && video) {
      const source = new EncodedVideoPacketSource("avc");
      output.addVideoTrack(source, { rotation: await video.getRotation() });
      const decoderConfig = await video.getDecoderConfig();
      if (!decoderConfig) throw Error("Missing AVC config");
      writeVideo = async () => {
        let first = true;
        for await (const packet of new EncodedPacketSink(video).packets()) {
          signal.throwIfAborted();
          await source.add(packet, first ? { decoderConfig } : undefined);
          first = false;
          report(Math.floor((packet.timestamp / duration) * 95));
        }
        source.close();
      };
    } else {
      const canvas = document.createElement("canvas");
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext("2d", { alpha: false })!;
      const source = new CanvasSource(canvas, { codec: "avc", bitrate });
      output.addVideoTrack(source, { frameRate: 30 });
      for (const t of visible) {
        const track = await inputs.get(t)!.getPrimaryVideoTrack();
        if (!track || !(await track.canDecode()))
          throw Error("Native video decoding unavailable");
        const { x, y, w, h } = pixels(t.box, width, height);
        const timestamps = function* () {
          for (let n = Math.ceil(t.start * 30); n / 30 < endOf(t); n++)
            yield t.trim[0] + n / 30 - t.start;
        };
        const frames = new CanvasSink(track, {
          width: Math.min(width, w),
          height: Math.min(height, h),
          fit: "contain",
          poolSize: 2,
        }).canvasesAtTimestamps(timestamps());
        layers.push({
          t,
          frames,
          x,
          y,
          w,
          h,
        });
      }
      writeVideo = async () => {
        for (let n = 0; n / 30 < duration; n++) {
          signal.throwIfAborted();
          const at = n / 30;
          ctx.fillStyle = "#000";
          ctx.fillRect(0, 0, width, height);
          for (const { t, frames, x, y, w, h } of layers) {
            if (at < t.start || at >= endOf(t)) continue;
            const frame = await frames.next();
            if (frame.value) {
              ctx.fillRect(x, y, w, h);
              ctx.drawImage(frame.value.canvas, x, y, w, h);
            }
          }
          paint(ctx, lineAt(cues, at));
          await source.add(at, Math.min(1 / 30, duration - at));
          report(Math.floor((at / duration) * 95));
        }
        source.close();
      };
    }
    if (audio) output.addAudioTrack(audio);
    signal.throwIfAborted();
    await output.start();
    started = true;
    async function writeAudio() {
      if (!audio) return;
      for await (const chunk of mixed(sounds, duration, signal))
        await audio.add(chunk);
      audio.close();
    }
    await Promise.all([writeVideo(), writeAudio()]);
    signal.throwIfAborted();
    await output.finalize();
    started = false;
    if (!target.buffer?.byteLength) throw Error("Empty MP4");
    return new File(
      [target.buffer],
      base.file.name.replace(/\.[^.]+$/, "") + "-edited.mp4",
      { type: "video/mp4" },
    );
  } finally {
    if (started) await output.cancel().catch(() => {});
    for (const layer of layers)
      void layer.frames.return(undefined).catch(() => {});
    for (const input of inputs.values()) input.dispose();
  }
}
