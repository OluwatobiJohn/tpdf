import type { EditorPage } from "@/types";

export type Matrix = [number, number, number, number, number, number];

export function normalizeRotation(r: number): number {
  const n = r % 360;
  return n < 0 ? n + 360 : n;
}

export function totalRotation(page: Pick<EditorPage, "baseRotation" | "rotation">): number {
  return normalizeRotation(page.baseRotation + page.rotation);
}

/** Size of the page in points as displayed (after rotation). */
export function pageDisplaySize(page: Pick<EditorPage, "view" | "baseRotation" | "rotation">) {
  const w = page.view[2] - page.view[0];
  const h = page.view[3] - page.view[1];
  return totalRotation(page) % 180 === 0 ? { width: w, height: h } : { width: h, height: w };
}

/**
 * The transform pdf.js uses for a viewport at scale 1 (PDF user space ->
 * display space, y down). Mirrors PageViewport in pdf.js so that what we draw
 * at export lands exactly where it was shown in the preview.
 */
export function viewportTransform(view: [number, number, number, number], rotation: number): Matrix {
  const [x0, y0, x1, y1] = view;
  const centerX = (x1 + x0) / 2;
  const centerY = (y1 + y0) / 2;
  let a: number, b: number, c: number, d: number;
  switch (normalizeRotation(rotation)) {
    case 90:
      a = 0; b = 1; c = 1; d = 0;
      break;
    case 180:
      a = -1; b = 0; c = 0; d = 1;
      break;
    case 270:
      a = 0; b = -1; c = -1; d = 0;
      break;
    default:
      a = 1; b = 0; c = 0; d = -1;
  }
  let offsetX: number, offsetY: number;
  if (a === 0) {
    offsetX = Math.abs(centerY - y0);
    offsetY = Math.abs(centerX - x0);
  } else {
    offsetX = Math.abs(centerX - x0);
    offsetY = Math.abs(centerY - y0);
  }
  return [a, b, c, d, offsetX - a * centerX - c * centerY, offsetY - b * centerX - d * centerY];
}

export function invert(m: Matrix): Matrix {
  const [a, b, c, d, e, f] = m;
  const det = a * d - b * c;
  return [d / det, -b / det, -c / det, a / det, (c * f - d * e) / det, (b * e - a * f) / det];
}

export function apply(m: Matrix, x: number, y: number): { x: number; y: number } {
  return { x: m[0] * x + m[2] * y + m[4], y: m[1] * x + m[3] * y + m[5] };
}

/** Builds a display->PDF mapper for a page. */
export function displayToPdfMapper(view: [number, number, number, number], rotation: number) {
  const inv = invert(viewportTransform(view, rotation));
  return (x: number, y: number) => apply(inv, x, y);
}

export function clamp(v: number, min: number, max: number) {
  return Math.min(max, Math.max(min, v));
}

/** pdf.js "100%" is 96 CSS px per inch; PDF points are 72 per inch. */
export const CSS_UNITS = 96 / 72;

export function scaleToZoomPercent(scale: number) {
  return Math.round((scale / CSS_UNITS) * 100);
}

export function zoomPercentToScale(percent: number) {
  return (percent / 100) * CSS_UNITS;
}
