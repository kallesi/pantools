import { useRef, type PointerEvent } from "react";
import { type Box, constrain, size, clamp } from "./placement";
import { type Track, lengthOf } from "./tracks";

type Point = { x: number; y: number };
const center = (a: Point, b: Point) => ({
  x: (a.x + b.x) / 2,
  y: (a.y + b.y) / 2,
});
const distance = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y);
type Gesture = {
  id: number;
  box: Box;
  initial: Box;
  origin: Point;
  distance: number;
  corner: string;
};

export function useCanvasGestures(
  tracks: Track[],
  select: (id: number) => void,
  place: (id: number, b: Box) => void,
  playing: boolean,
  pause: () => void,
) {
  const pointers = useRef(new Map<number, Point>()).current;
  const gesture = useRef<Gesture | null>(null);
  function point(e: PointerEvent) {
    const rect = e.currentTarget.getBoundingClientRect();
    return {
      x: (e.clientX - rect.left) / rect.width,
      y: (e.clientY - rect.top) / rect.height,
    };
  }
  function down(e: PointerEvent) {
    if (e.button !== 0 || pointers.size >= 2) return;
    if (playing) {
      pause();
      return;
    }
    const p = point(e);
    if (!gesture.current) {
      const target = e.target as HTMLElement;
      const track = tracks.find(
        (t) =>
          t.id ===
          Number(target.closest<HTMLElement>("[data-clip]")?.dataset.clip),
      );
      if (!track) return;
      select(track.id);
      gesture.current = {
        id: track.id,
        box: track.box,
        initial: track.box,
        origin: p,
        distance: 0,
        corner: target.dataset.corner ?? "",
      };
    } else {
      const g = gesture.current,
        first = [...pointers.values()][0];
      g.initial = g.box;
      g.origin = center(first, p);
      g.distance = Math.max(0.001, distance(first, p));
      g.corner = "";
    }
    pointers.set(e.pointerId, p);
    e.currentTarget.setPointerCapture(e.pointerId);
  }
  function move(e: PointerEvent) {
    const g = gesture.current;
    if (!g || !pointers.has(e.pointerId)) return;
    const p = point(e);
    pointers.set(e.pointerId, p);
    const b = g.initial;
    if (pointers.size === 2) {
      const [a, c] = [...pointers.values()],
        mid = center(a, c);
      const scale = size((b.scale * distance(a, c)) / g.distance);
      g.box = constrain(
        mid.x - ((g.origin.x - b.x) * scale) / b.scale,
        mid.y - ((g.origin.y - b.y) * scale) / b.scale,
        scale,
      );
    } else {
      const dx = p.x - g.origin.x,
        dy = p.y - g.origin.y;
      if (g.corner) {
        const left = g.corner.includes("w"),
          top = g.corner.includes("n");
        const scale = size(
          b.scale + ((left ? -dx : dx) + (top ? -dy : dy)) / 2,
        );
        g.box = constrain(
          b.x + (left ? b.scale - scale : 0),
          b.y + (top ? b.scale - scale : 0),
          scale,
        );
      } else g.box = constrain(b.x + dx, b.y + dy, b.scale);
    }
    place(g.id, g.box);
  }
  function up(e: PointerEvent) {
    if (!pointers.delete(e.pointerId)) return;
    const g = gesture.current;
    if (pointers.size && g) {
      g.initial = g.box;
      g.origin = [...pointers.values()][0];
      g.corner = "";
    } else gesture.current = null;
  }
  return {
    onPointerDown: down,
    onPointerMove: move,
    onPointerUp: up,
    onPointerCancel: up,
    onLostPointerCapture: up,
  };
}

type Slide = {
  track: Track;
  action: string;
  origin: number;
  unit: number;
  pointer: number;
  moved: boolean;
};
export function useLaneGestures(
  duration: number,
  begin: (t: Track) => void,
  edit: (t: Track, patch: Partial<Track>, position: number) => void,
  finish: () => void,
) {
  const state = useRef<Slide | null>(null);
  const suppress = useRef(false);
  function down(e: PointerEvent, t: Track) {
    if (e.button !== 0 || state.current) return;
    suppress.current = false;
    const action = (e.target as HTMLElement).dataset.edge ?? "move";
    state.current = {
      track: t,
      action,
      origin: e.clientX,
      unit: duration / e.currentTarget.getBoundingClientRect().width,
      pointer: e.pointerId,
      moved: false,
    };
    e.currentTarget.setPointerCapture(e.pointerId);
  }
  function move(e: PointerEvent) {
    const g = state.current;
    if (!g || g.pointer !== e.pointerId) return;
    const dx = e.clientX - g.origin;
    if (!g.moved) {
      if (Math.abs(dx) < 4) return;
      g.moved = true;
      suppress.current = true;
      begin(g.track);
    }
    const t = g.track,
      [a, b] = t.trim;
    const delta = Math.round(dx * g.unit * 100) / 100;
    const min = Math.min(0.05, lengthOf(t));
    if (g.action === "left") {
      const d = clamp(delta, -Math.min(a, t.start), b - a - min);
      edit(t, { trim: [a + d, b], start: t.start + d }, t.start + d);
    } else if (g.action === "right") {
      const visibleEnd = Math.min(b, a + duration - t.start);
      const end = clamp(visibleEnd + delta, a + min, t.duration);
      edit(t, { trim: [a, end] }, t.start + Math.max(0, end - a - 0.04));
    } else {
      const start = clamp(
        t.start + delta,
        0,
        t.video ? duration : Math.max(0, duration - min),
      );
      edit(t, { start }, start);
    }
  }
  function up(e: PointerEvent) {
    if (state.current?.pointer !== e.pointerId) return;
    if (state.current.moved) finish();
    state.current = null;
  }
  return { down, move, up, suppress };
}
