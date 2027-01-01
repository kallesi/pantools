import type { Bookmark } from "./opencut/bookmarks";
import { memo, useLayoutEffect, useRef, useState } from "react";
import {
  formatRulerLabel,
  getRulerConfig,
  shouldShowLabel,
} from "./opencut/ruler";
import { clamp } from "./placement";
import type { Transport } from "./Player";

export const Ruler = memo(function Ruler({
  duration,
  bookmarks,
  fps,
  clock,
}: {
  duration: number;
  bookmarks: Bookmark[];
  fps: number;
  clock: Transport;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(300);
  useLayoutEffect(() => {
    const observer = new ResizeObserver(([entry]) =>
      setWidth(Math.max(1, entry.contentRect.width)),
    );
    observer.observe(ref.current!);
    return () => observer.disconnect();
  }, []);

  const { tickIntervalSeconds: tick, labelIntervalSeconds } = getRulerConfig({
    zoomLevel: width / duration,
    fps,
  });
  function seek(x: number) {
    const rect = ref.current!.getBoundingClientRect();
    clock.seek(clamp((x - rect.left) / rect.width, 0, 1) * duration);
  }
  return (
    <div
      ref={ref}
      className="scaleRuler"
      onPointerDown={(e) => {
        e.currentTarget.setPointerCapture(e.pointerId);
        seek(e.clientX);
      }}
      onPointerMove={(e) => {
        if (e.currentTarget.hasPointerCapture(e.pointerId)) seek(e.clientX);
      }}
    >
      {Array.from(
        { length: Math.min(3000, Math.floor(duration / tick) + 1) },
        (_, i) => {
          const time = i * tick;
          const label =
            shouldShowLabel({ time, labelIntervalSeconds }) &&
            (time / duration) * width < width - 40;
          return (
            <i key={i} style={{ left: (time / duration) * 100 + "%" }}>
              {label && formatRulerLabel({ timeInSeconds: time, fps })}
            </i>
          );
        },
      )}
      {bookmarks
        .filter((b) => b.time <= duration)
        .map(({ time }) => (
          <button
            key={time}
            aria-label={"Jump to marker " + time.toFixed(2)}
            className="beatMarker"
            style={{ left: (time / duration) * 100 + "%" }}
            onPointerDown={(e) => e.stopPropagation()}
            onClick={() => clock.seek(time)}
          />
        ))}
    </div>
  );
});
