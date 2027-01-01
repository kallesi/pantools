import type { Format } from "./opencut/canvas";
import type { Bookmark } from "./opencut/bookmarks";
import { full, type Box } from "./placement";
export type Track = {
  id: number;
  file: File;
  video: boolean;
  duration: number;
  width: number;
  height: number;
  start: number;
  trim: number[];
  picture: boolean;
  audible: boolean;
  gain: number;
  box: Box;
  fill?: boolean;
  focus?: number;
};
export type Mix = {
  tracks: Track[];
  size: string;
  format?: Format;
  fps?: number;
  bookmarks?: Bookmark[];
};
export const lengthOf = (t: Track) => t.trim[1] - t.trim[0];
export const endOf = (t: Track) => t.start + lengthOf(t);
export const projectLength = (tracks: Track[]) =>
  Math.max(0, ...tracks.filter((t) => t.video).map(endOf));

// Layer reordering must not change the project's canvas dimensions.
export function baseVideo(tracks: Track[]) {
  return tracks.filter((t) => t.video).reduce((a, b) => (a.id < b.id ? a : b));
}

let nextId = 0;
export const clipId = () => ++nextId;
// Load metadata serially so a batch of camera clips doesn't open many decoders at once.
export async function importTracks(
  files: File[],
  video: boolean,
  start: number,
) {
  const tracks: Track[] = [];
  for (const file of files) {
    const el = document.createElement(video ? "video" : "audio");
    el.preload = "metadata";
    el.muted = true;
    if (el instanceof HTMLVideoElement) el.playsInline = true;
    const src = URL.createObjectURL(file);
    try {
      await new Promise<void>((resolve, reject) => {
        const timer = setTimeout(
          () => reject(Error("Metadata timeout")),
          15000,
        );
        el.onloadedmetadata = () => {
          clearTimeout(timer);
          resolve();
        };
        el.onerror = () => {
          clearTimeout(timer);
          reject(Error("Unsupported file"));
        };
        el.src = src;
      });
      const duration = el.duration;
      const width = el instanceof HTMLVideoElement ? el.videoWidth : 0;
      const height = el instanceof HTMLVideoElement ? el.videoHeight : 0;
      if (!Number.isFinite(duration) || duration <= 0 || (video && !width))
        throw Error("Invalid duration");
      tracks.push({
        id: ++nextId,
        file,
        video,
        duration,
        width,
        height,
        start,
        trim: [0, duration],
        picture: video,
        audible: true,
        gain: video ? 1 : 0.6,
        box: full,
      });
      if (video) start += duration;
    } finally {
      el.onloadedmetadata = el.onerror = null;
      el.removeAttribute("src");
      el.load();
      URL.revokeObjectURL(src);
    }
  }
  return tracks;
}
