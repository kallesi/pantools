// Adapted from OpenCut lib/text/layout.ts (MIT, OPENCUT-LICENSE.txt).
export interface TextBlockMeasurement {
  visualCenterOffset: number;
  height: number;
  maxWidth: number;
}

export function getMetricAscent({
  metrics,
  fallbackFontSize,
}: {
  metrics: TextMetrics;
  fallbackFontSize: number;
}): number {
  return metrics.actualBoundingBoxAscent ?? fallbackFontSize * 0.8;
}

export function getMetricDescent({
  metrics,
  fallbackFontSize,
}: {
  metrics: TextMetrics;
  fallbackFontSize: number;
}): number {
  return metrics.actualBoundingBoxDescent ?? fallbackFontSize * 0.2;
}

export function measureTextBlock({
  lineMetrics,
  lineHeightPx,
  fallbackFontSize,
}: {
  lineMetrics: TextMetrics[];
  lineHeightPx: number;
  fallbackFontSize: number;
}): TextBlockMeasurement {
  let top = Number.POSITIVE_INFINITY;
  let bottom = Number.NEGATIVE_INFINITY;
  let maxWidth = 0;

  for (let index = 0; index < lineMetrics.length; index++) {
    const metrics = lineMetrics[index];
    const lineY = index * lineHeightPx;
    top = Math.min(top, lineY - getMetricAscent({ metrics, fallbackFontSize }));
    bottom = Math.max(
      bottom,
      lineY + getMetricDescent({ metrics, fallbackFontSize }),
    );
    maxWidth = Math.max(maxWidth, metrics.width);
  }

  const height = bottom - top;
  const visualCenterOffset = (top + bottom) / 2;

  return { visualCenterOffset, height, maxWidth };
}
