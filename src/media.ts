import { timelineCues, lineAt, paint } from "./captions";
import { composited, rate, fades } from "./effects";
import { dimensions, cropFor } from "./opencut/canvas";
import { isFull, pixels } from "./placement";

import { FFmpeg, FFFSType } from "@ffmpeg/ffmpeg";
import coreURL from "@ffmpeg/core?url";
import wasmURL from "@ffmpeg/core/wasm?url";
import { type Mix, type Track, lengthOf, projectLength } from "./tracks";

const pathFor = (track: Track) => "clip" + track.id;
async function probe(engine: FFmpeg, t: Track) {
  const path = pathFor(t);
  const code = await engine.ffprobe([
    "-v",
    "error",
    "-show_entries",
    "stream=codec_type,codec_name,pix_fmt",
    "-of",
    "json",
    "/media/" + path,
    "-o",
    path + ".json",
  ]);
  if (code) throw Error("Cannot read media");
  return JSON.parse(String(await engine.readFile(path + ".json", "utf8")))
    .streams as { codec_name: string; codec_type: string; pix_fmt: string }[];
}

async function compose(engine: FFmpeg, mix: Mix) {
  const duration = projectLength(mix.tracks);
  const { width: w, height: h } = dimensions(mix);
  const fps = mix.fps ?? 30;
  const inputs = mix.tracks.filter(
    (t) => t.start < duration && (t.picture || (t.audible && t.gain)),
  );
  const args: string[] = [],
    graph: string[] = [],
    audio: string[] = [];
  const cues = timelineCues(mix.tracks);
  const visible = inputs.filter((t) => t.picture);
  const single =
    visible.length === 1 &&
    !visible[0].still &&
    !visible[0].fadeIn &&
    !visible[0].fadeOut &&
    (visible[0].opacity ?? 1) === 1 &&
    visible[0].start === 0 &&
    isFull(visible[0].box) &&
    lengthOf(visible[0]) === duration;
  let copy = false;
  if (!single)
    graph.push(`color=black:s=${w}x${h}:r=${fps}:d=${duration}[bg0]`);
  let layer = 0;
  for (const [i, t] of inputs.entries()) {
    const len = Math.min(lengthOf(t), duration - t.start);
    const speed = rate(t);
    if (t.still) args.push("-loop", "1", "-framerate", String(fps));
    args.push(
      "-ss",
      String(t.still ? 0 : t.trim[0]),
      "-t",
      String(len * speed),
      "-i",
      "/media/" + pathFor(t),
    );
    const streams = t.video && !t.still ? await probe(engine, t) : [];
    if (
      t.audible &&
      t.gain &&
      (!t.video || streams.some((s) => s.codec_type === "audio"))
    ) {
      const { enter, exit, length } = fades(t, true);
      const audioFilters = [
        speed !== 1
          ? "aresample=48000,asetrate=" +
            Math.round(speed * 48000) +
            ",aresample=48000"
          : "",
        enter ? "afade=t=in:st=0:d=" + enter : "",
        exit ? "afade=t=out:st=" + (length - exit) + ":d=" + exit : "",
      ]
        .filter(Boolean)
        .map((f) => f + ",")
        .join("");
      const delay = Math.round(t.start * 1000);
      graph.push(
        `[${i}:a:0]asetpts=PTS-STARTPTS,${audioFilters}volume=${t.gain},adelay=${delay}:all=1[a${i}]`,
      );
      audio.push(`[a${i}]`);
    }
    if (!t.picture) continue;
    const stream = streams.find((s) => s.codec_type === "video");
    // Untouched compatible video can be remuxed when only audio changes.
    copy =
      !mix.fps &&
      !composited(t) &&
      !cues.length &&
      single &&
      t.trim[0] === 0 &&
      t.trim[1] === t.duration &&
      t.width === w &&
      t.height === h &&
      stream?.codec_name === "h264" &&
      stream.pix_fmt === "yuv420p";
    if (copy) continue;
    const { x, y, w: width, h: height } = pixels(t.box, w, h);
    const crop = cropFor(t, width, height);
    const fit = crop
      ? `crop=${crop.width}:${crop.height}:${crop.left}:${crop.top}:exact=1,scale=${width}:${height},setsar=1`
      : `scale=${width}:${height}:force_original_aspect_ratio=decrease:force_divisible_by=2,pad=${width}:${height}:(ow-iw)/2:(oh-ih)/2:color=${t.still ? "black@0" : "black"},setsar=1`;
    const { enter, exit, length } = fades(t);
    const filters = [
      t.still ? "format=rgba" : "",
      fit,
      t.flip ? "hflip" : "",
      t.flipY ? "vflip" : "",
      t.brightness || t.saturation || t.contrast
        ? `eq=brightness=${(t.brightness ?? 0) * 0.5}:contrast=${1 + (t.contrast ?? 0)}:saturation=${1 + (t.saturation ?? 0)}`
        : "",
      "setpts=(PTS-STARTPTS)/" + speed,
      enter || exit || t.opacity !== undefined ? "format=yuva420p" : "",
      enter ? "fade=t=in:st=0:alpha=1:d=" + enter : "",
      exit ? "fade=t=out:alpha=1:st=" + (length - exit) + ":d=" + exit : "",
      (t.opacity ?? 1) < 1 ? "colorchannelmixer=aa=" + t.opacity : "",
      "setpts=PTS+" + t.start + "/TB",
    ].filter(Boolean);
    graph.push("[" + i + ":v:0]" + filters.join(",") + "[v" + i + "]");
    if (!single) {
      const position = x + ":" + y;
      graph.push(
        `[bg${layer}][v${i}]overlay=${position}:eof_action=pass:repeatlast=0:enable='gte(t,${t.start})*lt(t,${t.start + len})'[bg${layer + 1}]`,
      );
      layer++;
    }
  }
  if (audio.length > 1)
    graph.push(audio.join("") + `amix=inputs=${audio.length}:normalize=0[mix]`);
  const first = inputs.indexOf(visible[0]);
  let output = copy
    ? first + ":v:0"
    : single
      ? "[v" + first + "]"
      : "[bg" + layer + "]";
  if (cues.length) {
    // One transparent PNG per caption change. The concat demuxer holds each
    // image until the next timestamp, avoiding a video decoder per subtitle.
    const times = [
      ...new Set([0, ...cues.flatMap((c) => [c.start, c.end]), duration]),
    ].sort((a, b) => a - b);
    const canvas = document.createElement("canvas");
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext("2d")!;
    const manifest: string[] = [];
    for (const [i, time] of times.entries()) {
      ctx.clearRect(0, 0, w, h);
      paint(ctx, lineAt(cues, time), mix);
      const blob = await new Promise<Blob>((resolve, reject) =>
        canvas.toBlob((b) =>
          b ? resolve(b) : reject(Error("Caption render failed")),
        ),
      );
      await engine.writeFile(
        "cc" + i + ".png",
        new Uint8Array(await blob.arrayBuffer()),
      );
      manifest.push("file cc" + i + ".png");
      if (i + 1 < times.length)
        manifest.push("duration " + (times[i + 1] - time).toFixed(6));
    }
    await engine.writeFile("cc.txt", manifest.join("\n") + "\n");
    args.push("-f", "concat", "-i", "cc.txt");
    graph.push(output + "[" + inputs.length + ":v]overlay=0:0[captioned]");
    output = "[captioned]";
  }
  if (graph.length) args.push("-filter_complex", graph.join(";"));
  args.push("-t", String(duration), "-map", output);
  if (audio.length)
    args.push("-map", audio.length === 1 ? audio[0] : "[mix]", "-c:a", "aac");
  else args.push("-an");
  if (copy) args.push("-c:v", "copy");
  else
    args.push(
      "-r",
      String(fps),
      "-c:v",
      "libx264",
      "-preset",
      "ultrafast",
      "-crf",
      "22",
      "-pix_fmt",
      "yuv420p",
    );
  return [...args, "-movflags", "+faststart"];
}

export async function render(
  engine: FFmpeg,
  file: File,
  format: string,
  rate: string,
  mix: Mix,
  report: (percent: number) => void,
) {
  const video = format === "MP4",
    length = projectLength(mix.tracks);
  let last = 0;
  engine.on("progress", ({ time, progress }) => {
    const percent = Math.min(
      99,
      Math.floor(100 * (video ? time / 1e6 / length : progress)),
    );
    if (percent > last) {
      last = percent;
      report(percent);
    }
  });
  await engine.load({ coreURL, wasmURL });
  await engine.createDir("/media");
  const blobs = video
    ? mix.tracks.map((t) => ({ name: pathFor(t), data: t.file }))
    : [{ name: "source", data: file }];
  await engine.mount(FFFSType.WORKERFS, { blobs }, "/media");
  const args = video
    ? await compose(engine, mix)
    : ["-i", "/media/source", "-map", "0:a:0", "-vn"];
  if (format === "MP3")
    args.push("-c:a", "libmp3lame", "-b:a", rate + "k", "-ac", "2");
  if (format === "WAV") args.push("-c:a", "pcm_s16le");
  const path = "result." + format.toLowerCase();
  if ((await engine.exec([...args, path])) !== 0)
    throw Error("Encoding failed");
  const bytes = await engine.readFile(path);
  if (typeof bytes === "string" || !bytes.length) throw Error("Empty output");
  return new File(
    [bytes as Uint8Array<ArrayBuffer>],
    file.name.replace(/\.[^.]+$/, "") +
      (video ? "-edited" : "") +
      path.slice(6),
    {
      type: video ? "video/mp4" : format === "MP3" ? "audio/mpeg" : "audio/wav",
    },
  );
}
