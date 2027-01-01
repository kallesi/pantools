// Adapted from OpenCut lib/preview/preview-snap.ts (MIT, see public/OPENCUT-LICENSE.txt)
export interface SnapLine {
  type: "horizontal" | "vertical";
  position: number;
}

export const MIN_SCALE = 0.01;
export const SNAP_THRESHOLD_SCREEN_PIXELS = 8;

export interface SnapResult {
  snappedPosition: { x: number; y: number };
  activeLines: SnapLine[];
}

export function snapPosition({
  proposedPosition,
  canvasSize,
  elementSize,
  snapThreshold,
}: {
  proposedPosition: { x: number; y: number };
  canvasSize: { width: number; height: number };
  elementSize: { width: number; height: number };
  snapThreshold: { x: number; y: number };
}): SnapResult {
  const centerX = 0;
  const centerY = 0;
  const left = -canvasSize.width / 2;
  const right = canvasSize.width / 2;
  const top = -canvasSize.height / 2;
  const bottom = canvasSize.height / 2;

  const halfWidth = elementSize.width / 2;
  const halfHeight = elementSize.height / 2;
  const activeLines: SnapLine[] = [];

  type AxisSnapCandidate = {
    snappedPosition: number;
    line: SnapLine;
    distance: number;
  };

  function getClosestAxisSnap({
    candidates,
    threshold,
  }: {
    candidates: AxisSnapCandidate[];
    threshold: number;
  }): AxisSnapCandidate | null {
    const snapCandidatesWithinThreshold = candidates.filter(
      (candidate) => candidate.distance <= threshold,
    );
    if (snapCandidatesWithinThreshold.length === 0) {
      return null;
    }
    return snapCandidatesWithinThreshold.reduce((closest, current) =>
      current.distance < closest.distance ? current : closest,
    );
  }

  const verticalTargets = [left, centerX, right];
  const horizontalTargets = [top, centerY, bottom];

  const xCandidates: AxisSnapCandidate[] = [];
  for (const targetX of verticalTargets) {
    xCandidates.push({
      snappedPosition: targetX,
      line: { type: "vertical", position: targetX },
      distance: Math.abs(proposedPosition.x - targetX),
    });
    xCandidates.push({
      snappedPosition: targetX + halfWidth,
      line: { type: "vertical", position: targetX },
      distance: Math.abs(proposedPosition.x - halfWidth - targetX),
    });
    xCandidates.push({
      snappedPosition: targetX - halfWidth,
      line: { type: "vertical", position: targetX },
      distance: Math.abs(proposedPosition.x + halfWidth - targetX),
    });
  }
  const yCandidates: AxisSnapCandidate[] = [];
  for (const targetY of horizontalTargets) {
    yCandidates.push({
      snappedPosition: targetY,
      line: { type: "horizontal", position: targetY },
      distance: Math.abs(proposedPosition.y - targetY),
    });
    yCandidates.push({
      snappedPosition: targetY + halfHeight,
      line: { type: "horizontal", position: targetY },
      distance: Math.abs(proposedPosition.y - halfHeight - targetY),
    });
    yCandidates.push({
      snappedPosition: targetY - halfHeight,
      line: { type: "horizontal", position: targetY },
      distance: Math.abs(proposedPosition.y + halfHeight - targetY),
    });
  }

  const closestX = getClosestAxisSnap({
    candidates: xCandidates,
    threshold: snapThreshold.x,
  });
  const closestY = getClosestAxisSnap({
    candidates: yCandidates,
    threshold: snapThreshold.y,
  });

  const x = closestX?.snappedPosition ?? proposedPosition.x;
  const y = closestY?.snappedPosition ?? proposedPosition.y;
  if (closestX) {
    activeLines.push(closestX.line);
  }
  if (closestY) {
    activeLines.push(closestY.line);
  }

  return {
    snappedPosition: { x, y },
    activeLines,
  };
}
