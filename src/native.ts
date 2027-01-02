import { timelineCues, lineAt, paint } from "./captions";
import {
  projectTime,
  sourceTime,
  opacity,
  readPhoto,
  composited,
  colorFilter,
  rate,
} from "./effects";
import { dimensions, cropFor } from "./opencut/canvas";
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
      iter: parts(t, t.trim[0], Math.min(t.trim[1], sourceTime(t, duration))),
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
          if (projectTime(t, p.timestamp + p.buffer.duration) > end) break;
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
  const base = baseVideo(tracks);
  const cues = timelineCues(tracks);
  const duration = projectLength(tracks);
  const { width, height } = dimensions(mix);
  const fps = mix.fps ?? 30;
  const inputs = new Map(
    tracks.filter((t) => !t.still).map((t) => [t, inputFor(t.file)]),
  );
  const target = new BufferTarget();
  const output = new Output({ format: new Mp4OutputFormat(), target });
  const layers: {
    t: Track;
    photo?: HTMLCanvasElement;
    frames?: AsyncGenerator<WrappedCanvas | null, void, unknown>;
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
    const video =
      single &&
      !single.still &&
      (await inputs.get(single)!.getPrimaryVideoTrack());
    const copy =
      !cues.length &&
      !mix.fps &&
      single &&
      video &&
      !composited(single) &&
      single.trim[0] === 0 &&
      single.trim[1] === single.duration &&
      single.width === width &&
      single.height === height &&
      (await video.getCodec()) === "avc";
    const sounds: Track[] = [];
    for (const t of tracks)
      if (!t.still && t.audible && t.gain && t.start < duration) {
        if (!t.video || (await inputs.get(t)!.getPrimaryAudioTrack()))
          sounds.push(t);
      }
    const bitrate = Math.min(32e6, Math.max(1.5e6, width * height * 5));
    if (
      !copy &&
      !(await canEncodeVideo("avc", { width, height, bitrate, frameRate: fps }))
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
      output.addVideoTrack(source, { frameRate: fps });
      for (const t of visible) {
        if (colorFilter(t) !== "none" && !("filter" in ctx))
          throw Error("Color filters need compatibility export");
        if (t.still) {
          const { x, y, w, h } = pixels(t.box, width, height);
          const image = await readPhoto(t.file);
          const photo = document.createElement("canvas");
          photo.width = Math.min(w, width);
          photo.height = Math.min(h, height);
          const c = photo.getContext("2d")!;
          const crop = cropFor(t, w, h) ?? {
            left: 0,
            top: 0,
            width: t.width,
            height: t.height,
          };
          const factor = Math.min(
            photo.width / crop.width,
            photo.height / crop.height,
          );
          const dw = crop.width * factor,
            dh = crop.height * factor;
          c.drawImage(
            image,
            crop.left,
            crop.top,
            crop.width,
            crop.height,
            (photo.width - dw) / 2,
            (photo.height - dh) / 2,
            dw,
            dh,
          );
          layers.push({ photo, t, x, y, w, h });
          continue;
        }
        const track = await inputs.get(t)!.getPrimaryVideoTrack();
        if (!track || !(await track.canDecode()))
          throw Error("Native video decoding unavailable");
        const { x, y, w, h } = pixels(t.box, width, height);
        const timestamps = function* () {
          for (let n = Math.ceil(t.start * fps); n / fps < endOf(t); n++)
            yield sourceTime(t, n / fps);
        };
        const frames = new CanvasSink(track, {
          width: Math.min(width, w),
          height: Math.min(height, h),
          crop: cropFor(t, w, h),
          fit: t.fill ? "fill" : "contain",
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
        for (let n = 0; n / fps < duration; n++) {
          signal.throwIfAborted();
          const at = n / fps;
          ctx.fillStyle = "#000";
          ctx.fillRect(0, 0, width, height);
          for (const { t, frames, photo, x, y, w, h } of layers) {
            if (at < t.start || at >= endOf(t)) continue;
            const frame = photo ?? (await frames!.next()).value?.canvas;
            if (frame) {
              ctx.save();
              ctx.globalAlpha = opacity(t, at);
              ctx.translate(x + (t.flip ? w : 0), y + (t.flipY ? h : 0));
              ctx.scale(t.flip ? -1 : 1, t.flipY ? -1 : 1);
              const filter = colorFilter(t);
              if (filter !== "none") ctx.filter = filter;
              ctx.drawImage(frame, 0, 0, w, h);
              ctx.restore();
            }
          }
          paint(ctx, lineAt(cues, at), mix);
          await source.add(at, Math.min(1 / fps, duration - at));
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
      void layer.frames?.return(undefined).catch(() => {});
    for (const input of inputs.values()) input.dispose();
  }
}
