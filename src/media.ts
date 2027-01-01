import { FFmpeg, FFFSType } from "@ffmpeg/ffmpeg";
import coreURL from "@ffmpeg/core?url";
import wasmURL from "@ffmpeg/core/wasm?url";

export type Mix = {
  trim: number[];
  picture: boolean;
  original: boolean;
  added: boolean;
  sound?: File;
  volume: number;
  gain: number;
  size: string;
};

export async function render(
  engine: FFmpeg,
  file: File,
  format: string,
  rate: string,
  mix: Mix,
  report: (percent: number) => void,
) {
  const video = format === "MP4";
  const [start, end] = mix.trim;
  const length = end - start;
  const extra = video && mix.added && mix.sound;
  engine.on("progress", ({ time, progress }) => {
    const fraction = video ? time / 1e6 / length : progress;
    if (Number.isFinite(fraction))
      report(Math.min(99, Math.max(1, Math.floor(fraction * 100))));
  });
  await engine.load({ coreURL, wasmURL });
  await engine.createDir("/media");
  const blobs = [{ name: "source", data: file }];
  if (extra) blobs.push({ name: "sound", data: extra });
  await engine.mount(FFFSType.WORKERFS, { blobs }, "/media");
  const args = video ? ["-ss", String(start)] : [];
  args.push("-i", "/media/source");
  if (!video) {
    args.push("-map", "0:a:0", "-vn");
    if (format === "MP3")
      args.push("-c:a", "libmp3lame", "-b:a", rate + "k", "-ac", "2");
    else args.push("-c:a", "pcm_s16le");
  } else {
    if (extra) args.push("-i", "/media/sound");
    args.push("-t", String(length), "-map", "0:v:0");
    // An optional map alone cannot handle a missing input to amix.
    let original = mix.original;
    if (original && extra) {
      await engine.ffprobe([
        "-v",
        "error",
        "-select_streams",
        "a:0",
        "-show_entries",
        "stream=index",
        "-of",
        "csv=p=0",
        "/media/source",
        "-o",
        "tracks",
      ]);
      original = String(await engine.readFile("tracks", "utf8")).trim() !== "";
    }
    if (original && extra) {
      args.push(
        "-filter_complex",
        "[0:a:0]volume=" +
          mix.volume +
          "[a];[1:a:0]volume=" +
          mix.gain +
          "[b];[a][b]amix=inputs=2:normalize=0[out]",
        "-map",
        "[out]",
      );
    } else if (original || extra) {
      args.push(
        "-map",
        original ? "0:a:0?" : "1:a:0",
        "-af",
        "volume=" + (original ? mix.volume : mix.gain),
      );
    } else args.push("-an");
    // Bound the long edge on phones while preserving portrait orientation.
    const limit = mix.size === "720p" ? 1280 : 1920;
    const filters = [
      mix.size === "Original"
        ? "scale=trunc(iw/2)*2:trunc(ih/2)*2"
        : `scale=w='min(iw,${limit})':h='min(ih,${limit})':force_original_aspect_ratio=decrease:force_divisible_by=2`,
    ];
    if (!mix.picture) filters.push("drawbox=color=black:t=fill");
    args.push(
      "-vf",
      filters.join(","),
      "-c:v",
      "libx264",
      "-preset",
      "ultrafast",
      "-crf",
      "22",
      "-pix_fmt",
      "yuv420p",
      "-c:a",
      "aac",
      "-movflags",
      "+faststart",
    );
  }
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
