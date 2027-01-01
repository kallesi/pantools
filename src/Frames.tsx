import { memo, useEffect, useState } from "react";
import { filmstrip } from "./osivibe";
const thumbnails = new WeakMap<File, string[]>();
const cleaners = new WeakMap<File, () => void>();
const subscriptions = new WeakMap<File, Set<(images: string[]) => void>>();
export const Frames = memo(function Frames({
  file,
  paused,
  range,
}: {
  file: File;
  paused: boolean;
  range?: number[];
}) {
  const [images, set] = useState(thumbnails.get(file) ?? []);
  useEffect(() => {
    if (paused || thumbnails.has(file)) return;
    const listeners =
      subscriptions.get(file) ?? new Set<(images: string[]) => void>();
    subscriptions.set(file, listeners);
    listeners.add(set);
    const timer = setTimeout(() => {
      if (thumbnails.has(file)) {
        set(thumbnails.get(file)!);
        return;
      }
      if (listeners.values().next().value !== set) return;
      const close = filmstrip(file, (frames) => {
        if (frames.length === 8) thumbnails.set(file, frames);
        if (frames.length === 1 || frames.length === 8)
          for (const listener of listeners) listener(frames);
      });
      cleaners.set(file, close);
    }, 180);
    return () => {
      clearTimeout(timer);
      listeners.delete(set);
      if (!listeners.size) {
        cleaners.get(file)?.();
        cleaners.delete(file);
      }
    };
  }, [file, paused]);
  const visible =
    range && images.length === 8
      ? Array.from(
          { length: 8 },
          (_, i) =>
            images[
              Math.min(7, Math.floor((range[0] + (range[1] * i) / 8) * 8))
            ],
        )
      : images;
  return (
    <div className="frames">
      {visible.map((src, i) => (
        <img key={i} src={src} alt="" />
      ))}
    </div>
  );
});
