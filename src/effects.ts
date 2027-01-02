import { type Track, lengthOf } from "./tracks";
export const rate = (t: Track) => t.speed ?? 1;
export const sourceTime = (t: Track, at: number) =>
  t.trim[0] + (at - t.start) * rate(t);
export const projectTime = (t: Track, source: number) =>
  t.start + (source - t.trim[0]) / rate(t);
export function fades(t: Track, audio = false) {
  const length = lengthOf(t);
  const enter = audio ? (t.audioIn ?? 0) : (t.fadeIn ?? 0);
  const exit = audio ? (t.audioOut ?? 0) : (t.fadeOut ?? 0);
  const scale = Math.min(1, length / (enter + exit || 1));
  return { enter: enter * scale, exit: exit * scale, length };
}
export function opacity(t: Track, at: number, audio = false) {
  const { enter, exit, length } = fades(t, audio);
  const pos = at - t.start;
  return (
    (audio ? 1 : (t.opacity ?? 1)) *
    Math.max(
      0,
      Math.min(1, enter ? pos / enter : 1, exit ? (length - pos) / exit : 1),
    )
  );
}
export function colorFilter(t: Track) {
  return t.brightness || t.contrast || t.saturation
    ? "brightness(" +
        (1 + (t.brightness ?? 0)) +
        ") contrast(" +
        (1 + (t.contrast ?? 0)) +
        ") saturate(" +
        (1 + (t.saturation ?? 0)) +
        ")"
    : "none";
}
export function composited(t: Track) {
  return !!(
    t.still ||
    t.flip ||
    t.flipY ||
    t.fadeIn ||
    t.fadeOut ||
    (t.opacity ?? 1) < 1 ||
    rate(t) !== 1 ||
    colorFilter(t) !== "none"
  );
}
export async function readPhoto(file: File) {
  const image = new Image();
  const url = URL.createObjectURL(file);
  try {
    image.src = url;
    await image.decode();
    return image;
  } finally {
    URL.revokeObjectURL(url);
  }
}
