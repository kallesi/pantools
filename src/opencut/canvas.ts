// Adapted from OpenCut constants/project-constants.ts (MIT, OPENCUT-LICENSE.txt).
import { baseVideo, type Mix, type Track } from "../tracks";
export const formats = {
  "9:16": { width: 1080, height: 1920, label: "Reels" },
  "4:5": { width: 1080, height: 1350, label: "Feed" },
  "1:1": { width: 1080, height: 1080, label: "Square" },
  "16:9": { width: 1920, height: 1080, label: "Wide" },
} as const;
export type Format = keyof typeof formats;
export const frameRates = [24, 25, 30, 60] as const;
const even = (v: number) => Math.max(2, Math.round(v / 2) * 2);
export function dimensions(mix: Mix) {
  const base = baseVideo(mix.tracks);
  const longest = Math.max(base.width, base.height);
  const { width, height } = mix.format ? formats[mix.format] : base;
  const scale =
    mix.size === "Original"
      ? longest / Math.max(width, height)
      : mix.format
        ? mix.size === "720p"
          ? 2 / 3
          : 1
        : Math.min(1, (mix.size === "720p" ? 1280 : 1920) / longest);
  return { width: even(width * scale), height: even(height * scale) };
}
// Match CSS object-position in display pixels, after camera rotation.
export function cropFor(t: Track, w: number, h: number) {
  if (!t.fill) return;
  const factor = Math.min(t.width / w, t.height / h);
  const width = Math.min(t.width, even(w * factor)),
    height = Math.min(t.height, even(h * factor));
  const focus = t.focus ?? 0.5;
  return {
    width,
    height,
    left: Math.round((t.width - width) * focus),
    top: Math.round((t.height - height) * focus),
  };
}
