// Geometry uses fractions of the project canvas, independent of export size.
export type Box = { x: number; y: number; scale: number };
export const full: Box = { x: 0, y: 0, scale: 1 };
export const inset: Box = { x: 0.6, y: 0.04, scale: 0.36 };
export const isFull = (b: Box) => b.x === 0 && b.y === 0 && b.scale === 1;
export const isInset = (b: Box) =>
  b.x === inset.x && b.y === inset.y && b.scale === inset.scale;
export const clamp = (n: number, min: number, max: number) =>
  Math.max(min, Math.min(n, max));
export const size = (n: number) => clamp(n, 0.1, 3);
export function constrain(x: number, y: number, scale: number): Box {
  const visible = Math.min(scale, 0.12);
  return {
    x: clamp(x, visible - scale, 1 - visible),
    y: clamp(y, visible - scale, 1 - visible),
    scale,
  };
}
export function resize(b: Box, s: number) {
  const scale = size(s),
    d = (b.scale - scale) / 2;
  return constrain(b.x + d, b.y + d, scale);
}
export function pixels(b: Box, width: number, height: number) {
  const even = (v: number) => Math.round(v / 2) * 2;
  return {
    x: even(b.x * width),
    y: even(b.y * height),
    w: Math.max(2, even(width * b.scale)),
    h: Math.max(2, even(height * b.scale)),
  };
}
