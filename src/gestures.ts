import type { Bookmark } from "./opencut/bookmarks";
import { snapPosition, type SnapLine } from "./opencut/preview";
import { snapDelta } from "./opencut/snap";
import { useRef } from "react";
import { useDrag, useGesture } from "@use-gesture/react";
import { type Box, constrain, size, clamp } from "./placement";
import { type Track, lengthOf } from "./tracks";

type Selection = {
  id: number;
  box: Box;
  rect: DOMRect;
  corner: string;
  moving: boolean;
};

export function useCanvasGestures(
  tracks: Track[],
  select: (id: number) => void,
  place: (id: number, b: Box) => void,
  playing: boolean,
  pause: () => void,
  snapping: boolean,
  guides: (lines: SnapLine[]) => void,
) {
  const selection = useRef<Selection | null>(null);
  const pinched = useRef(false);
  const bind = useGesture(
    {
      onDrag: ({
        first,
        last,
        target,
        currentTarget,
        movement: [dx, dy],
        touches,
      }) => {
        if (last) guides([]);
        if (first) {
          if (touches > 1) return;
          selection.current = null;
          pinched.current = false;
          if (playing) return pause();
          const el = target as HTMLElement;
          const id = Number(
            el.closest<HTMLElement>("[data-clip]")?.dataset.clip,
          );
          const track = tracks.find((t) => t.id === id);
          if (!track) return;
          select(id);
          selection.current = {
            id,
            box: track.box,
            rect: (currentTarget as HTMLElement).getBoundingClientRect(),
            corner: el.dataset.corner ?? "",
            moving: false,
          };
          return;
        }
        const g = selection.current;
        // Ignore the remaining finger after a pinch until the next fresh drag.
        if (!g || last || pinched.current || touches > 1) return;
        if (!g.moving && Math.hypot(dx, dy) < 4) return;
        g.moving = true;
        const {
          box: b,
          rect: { width: w, height: h },
          corner,
        } = g;
        if (!corner) {
          const offset = (b.scale - 1) / 2;
          const proposedPosition = {
            x: b.x + dx / w + offset,
            y: b.y + dy / h + offset,
          };
          if (!snapping)
            return place(g.id, constrain(b.x + dx / w, b.y + dy / h, b.scale));
          const { snappedPosition, activeLines } = snapPosition({
            proposedPosition,
            canvasSize: { width: 1, height: 1 },
            elementSize: { width: b.scale, height: b.scale },
            snapThreshold: { x: 6 / w, y: 6 / h },
          });
          guides(activeLines);
          place(
            g.id,
            constrain(
              snappedPosition.x - offset,
              snappedPosition.y - offset,
              b.scale,
            ),
          );
          return;
        }
        // Project the pixel movement onto the diagonal, fixing the far corner.
        const left = corner.includes("w"),
          top = corner.includes("n");
        const scale = size(
          b.scale +
            ((left ? -dx : dx) * w + (top ? -dy : dy) * h) / (w * w + h * h),
        );
        place(
          g.id,
          constrain(
            b.x + (left ? b.scale - scale : 0),
            b.y + (top ? b.scale - scale : 0),
            scale,
          ),
        );
      },
      onPinch: ({ first, last, origin: [x, y], movement: [ratio], memo }) => {
        if (first) guides([]);
        pinched.current = true;
        const g = selection.current;
        if (!g || last || !Number.isFinite(ratio)) return;
        const { left, top, width, height } = g.rect;
        const cx = (x - left) / width,
          cy = (y - top) / height;
        if (first) {
          const b = tracks.find((t) => t.id === g.id)?.box ?? g.box;
          return {
            scale: b.scale,
            x: (cx - b.x) / b.scale,
            y: (cy - b.y) / b.scale,
          };
        }
        if (!memo) return;
        const scale = size(memo.scale * ratio);
        place(g.id, constrain(cx - memo.x * scale, cy - memo.y * scale, scale));
        return memo;
      },
    },
    {
      drag: { pointer: { keys: false } },
      pinch: { pinchOnWheel: false, from: [1, 0] },
    },
  );
  return bind();
}

type Slide = {
  playhead: number;
  track: Track;
  action: string;
  unit: number;
  duration: number;
};
export function useLaneGestures(
  duration: number,
  begin: (t: Track) => void,
  edit: (t: Track, patch: Partial<Track>, position: number) => void,
  finish: () => void,
  tracks: Track[],
  snapping: boolean,
  time: () => number,
  bookmarks: Bookmark[],
) {
  const state = useRef<Slide | null>(null);
  return useDrag(
    ({
      first,
      last,
      tap,
      args: [track],
      target,
      currentTarget,
      xy,
      initial,
    }) => {
      if (tap && !last) return;
      if (first) {
        const el = target as HTMLElement;
        if (!el.closest(".strip")) return;
        state.current = {
          track,
          playhead: time(),
          action: el.dataset.edge ?? "move",
          duration,
          unit:
            duration /
            (currentTarget as HTMLElement).getBoundingClientRect().width,
        };
        begin(track);
      }
      const g = state.current;
      if (!g) return;
      if (last) {
        state.current = null;
        finish();
        return;
      }
      const { track: t, duration: extent } = g;
      const [a, b] = t.trim;
      const raw = Math.round((xy[0] - initial[0]) * g.unit * 100) / 100;
      const delta = snapping
        ? snapDelta(tracks, t, g.playhead, g.action, raw, g.unit, bookmarks)
        : raw;
      const min = Math.min(0.05, lengthOf(t));
      const speed = t.speed ?? 1;
      if (g.action === "left") {
        const d = clamp(
          delta,
          -Math.min(a / speed, t.start),
          (b - a) / speed - min,
        );
        edit(t, { trim: [a + d * speed, b], start: t.start + d }, t.start + d);
      } else if (g.action === "right") {
        const visibleEnd = Math.min(b, a + (extent - t.start) * speed);
        const end = clamp(
          visibleEnd + delta * speed,
          a + min * speed,
          t.duration,
        );
        edit(
          t,
          { trim: [a, end] },
          t.start + Math.max(0, (end - a) / speed - 0.04),
        );
      } else {
        const start = clamp(
          t.start + delta,
          0,
          t.video ? extent : Math.max(0, extent - min),
        );
        edit(t, { start }, start);
      }
    },
    {
      axis: "x",
      filterTaps: true,
      tapsThreshold: 4,
      threshold: 5,
      pointer: { keys: false },
    },
  );
}
