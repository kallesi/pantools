import type { Bookmark } from "./bookmarks";
// Adapted from OpenCut lib/timeline/snap-utils.ts (MIT, see public/OPENCUT-LICENSE.txt)
export interface SnapPoint {
  time: number;
  type: "element-start" | "element-end" | "playhead" | "bookmark" | "keyframe";
  elementId?: string;
  trackId?: string;
}

export interface SnapResult {
  snappedTime: number;
  snapPoint: SnapPoint | null;
  snapDistance: number;
}

const DEFAULT_SNAP_THRESHOLD_PX = 10;

export function snapToNearestPoint({
  targetTime,
  snapPoints,
  zoomLevel,
  snapThreshold = DEFAULT_SNAP_THRESHOLD_PX,
}: {
  targetTime: number;
  snapPoints: Array<SnapPoint>;
  zoomLevel: number;
  snapThreshold?: number;
}): SnapResult {
  const pixelsPerSecond = zoomLevel;
  const thresholdInSeconds = snapThreshold / pixelsPerSecond;

  let closestSnapPoint: SnapPoint | null = null;
  let closestDistance = Infinity;

  for (const snapPoint of snapPoints) {
    const distance = Math.abs(targetTime - snapPoint.time);
    if (distance < thresholdInSeconds && distance < closestDistance) {
      closestDistance = distance;
      closestSnapPoint = snapPoint;
    }
  }

  return {
    snappedTime: closestSnapPoint ? closestSnapPoint.time : targetTime,
    snapPoint: closestSnapPoint,
    snapDistance: closestDistance,
  };
}

import { type Track, endOf, lengthOf } from "../tracks";
export function snapDelta(
  tracks: Track[],
  t: Track,
  playhead: number,
  action: string,
  delta: number,
  unit: number,
  bookmarks: Bookmark[],
) {
  const snapPoints: SnapPoint[] = [
    { time: playhead, type: "playhead" },
    { time: 0, type: "element-start" },
  ];
  for (const { time } of bookmarks) snapPoints.push({ time, type: "bookmark" });
  for (const other of tracks)
    if (other.id !== t.id) {
      snapPoints.push(
        { time: other.start, type: "element-start" },
        { time: endOf(other), type: "element-end" },
      );
    }
  const snap = (time: number) =>
    snapToNearestPoint({
      targetTime: time + delta,
      snapPoints,
      zoomLevel: 1 / unit,
      snapThreshold: Math.min(7, lengthOf(t) / unit / 4),
    });
  const start = snap(t.start),
    end = snap(endOf(t));
  const right =
    action === "right" ||
    (action === "move" && end.snapDistance < start.snapDistance);
  const result = right ? end : start;
  return result.snapPoint
    ? result.snappedTime - (right ? endOf(t) : t.start)
    : delta;
}
