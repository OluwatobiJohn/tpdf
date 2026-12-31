import { v4 as uuidv4 } from "uuid";
import type {
  EditorElement,
  FontKey,
  ImageElement,
  InkElement,
  MarkElement,
  MarkSymbol,
  ShapeElement,
  TextAlign,
  TextElement,
} from "@/types";

/** Inner padding of text boxes, in points. Shared by the preview and the exporter. */
export const TEXT_PAD_X = 2;
export const TEXT_PAD_Y = 1;

export interface TextStyle {
  font: FontKey;
  fontSize: number;
  color: string;
  bold: boolean;
  italic: boolean;
  underline: boolean;
  align: TextAlign;
}

export const DEFAULT_TEXT_STYLE: TextStyle = {
  font: "sans",
  fontSize: 12,
  color: "#111111",
  bold: false,
  italic: false,
  underline: false,
  align: "left",
};

export const DEFAULT_LINE_HEIGHT = 1.2;

export function newId() {
  return uuidv4();
}

export function createText(
  pageId: string,
  x: number,
  y: number,
  style: TextStyle,
  text = "",
  extra: Partial<TextElement> = {}
): TextElement {
  return {
    id: newId(),
    type: "text",
    pageId,
    x,
    y,
    width: 40,
    height: style.fontSize * DEFAULT_LINE_HEIGHT + TEXT_PAD_Y * 2,
    opacity: 1,
    text,
    font: style.font,
    fontSize: style.fontSize,
    color: style.color,
    bold: style.bold,
    italic: style.italic,
    underline: style.underline,
    align: style.align,
    lineHeight: DEFAULT_LINE_HEIGHT,
    autoWidth: true,
    background: null,
    ...extra,
  };
}

export function createMark(pageId: string, cx: number, cy: number, symbol: MarkSymbol, color: string, size = 14): MarkElement {
  return {
    id: newId(),
    type: "mark",
    pageId,
    x: cx - size / 2,
    y: cy - size / 2,
    width: size,
    height: size,
    opacity: 1,
    symbol,
    color,
  };
}

export type ShapePreset = "rect" | "ellipse" | "whiteout" | "highlight";

export function shapeDefaults(preset: ShapePreset): Pick<ShapeElement, "shape" | "fill" | "stroke" | "strokeWidth" | "role" | "opacity"> {
  switch (preset) {
    case "whiteout":
      return { shape: "rect", fill: "#ffffff", stroke: null, strokeWidth: 0, role: "whiteout", opacity: 1 };
    case "highlight":
      return { shape: "rect", fill: "#ffe234", stroke: null, strokeWidth: 0, role: "highlight", opacity: 0.55 };
    case "ellipse":
      return { shape: "ellipse", fill: null, stroke: "#d93025", strokeWidth: 2, opacity: 1 };
    default:
      return { shape: "rect", fill: null, stroke: "#d93025", strokeWidth: 2, opacity: 1 };
  }
}

export function createShape(pageId: string, x: number, y: number, width: number, height: number, preset: ShapePreset): ShapeElement {
  return { id: newId(), type: "shape", pageId, x, y, width, height, ...shapeDefaults(preset) };
}

export function createImage(
  pageId: string,
  src: string,
  x: number,
  y: number,
  width: number,
  height: number,
  role: ImageElement["role"]
): ImageElement {
  return { id: newId(), type: "image", pageId, x, y, width, height, opacity: 1, src, role };
}

/** Builds an ink element from absolute page-space strokes. */
export function createInk(pageId: string, absStrokes: number[][], color: string, strokeWidth: number): InkElement {
  const box = strokesBounds(absStrokes, strokeWidth);
  const strokes = absStrokes.map((s) => s.map((v, i) => (i % 2 === 0 ? v - box.x : v - box.y)));
  return {
    id: newId(),
    type: "ink",
    pageId,
    x: box.x,
    y: box.y,
    width: box.width,
    height: box.height,
    baseWidth: box.width,
    baseHeight: box.height,
    opacity: 1,
    strokes,
    color,
    strokeWidth,
  };
}

/** Returns the absolute page-space strokes of an ink element (applying any resize). */
export function inkAbsoluteStrokes(el: InkElement): number[][] {
  const sx = el.width / el.baseWidth;
  const sy = el.height / el.baseHeight;
  return el.strokes.map((s) => s.map((v, i) => (i % 2 === 0 ? el.x + v * sx : el.y + v * sy)));
}

export function strokesBounds(strokes: number[][], strokeWidth: number) {
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const s of strokes) {
    for (let i = 0; i < s.length; i += 2) {
      minX = Math.min(minX, s[i]);
      maxX = Math.max(maxX, s[i]);
      minY = Math.min(minY, s[i + 1]);
      maxY = Math.max(maxY, s[i + 1]);
    }
  }
  const pad = strokeWidth / 2 + 1;
  return { x: minX - pad, y: minY - pad, width: maxX - minX + pad * 2, height: maxY - minY + pad * 2 };
}

/** SVG path data for an ink element's strokes in its *current* box coordinates. */
export function inkPath(el: InkElement, scale = 1): string {
  const sx = (el.width / el.baseWidth) * scale;
  const sy = (el.height / el.baseHeight) * scale;
  return el.strokes
    .map((s) => {
      if (s.length < 2) return "";
      const pts: string[] = [];
      for (let i = 0; i < s.length; i += 2) pts.push(`${(s[i] * sx).toFixed(2)} ${(s[i + 1] * sy).toFixed(2)}`);
      // A single point still needs a visible dot.
      if (pts.length === 1) pts.push(`${(s[0] * sx + 0.01).toFixed(2)} ${(s[1] * sy).toFixed(2)}`);
      return "M" + pts.join(" L");
    })
    .join(" ");
}

/** Path data (in a 0..1 box) for check / cross / dot marks. */
export function markGeometry(symbol: MarkSymbol): { path: string; stroke: boolean } {
  switch (symbol) {
    case "check":
      return { path: "M 0.14 0.54 L 0.40 0.80 L 0.88 0.22", stroke: true };
    case "cross":
      return { path: "M 0.18 0.18 L 0.82 0.82 M 0.82 0.18 L 0.18 0.82", stroke: true };
    default:
      return { path: "", stroke: false };
  }
}

/** Stroke width of a mark, as a fraction of its box size. */
export const MARK_STROKE = 0.14;

export function isText(el: EditorElement | undefined | null): el is TextElement {
  return !!el && el.type === "text";
}

export function elementLabel(el: EditorElement): string {
  switch (el.type) {
    case "text":
      return el.role === "date" ? "Date" : "Text";
    case "image":
      return el.role === "signature" ? "Signature" : "Image";
    case "shape":
      if (el.role === "whiteout" || el.role === "cover") return "Whiteout";
      if (el.role === "highlight") return "Highlight";
      return el.shape === "ellipse" ? "Ellipse" : "Rectangle";
    case "mark":
      return el.symbol === "check" ? "Check mark" : el.symbol === "cross" ? "Cross mark" : "Dot";
    case "ink":
      return "Drawing";
  }
}

export const DATE_FORMATS: { id: string; label: string; format: (d: Date) => string }[] = [
  { id: "locale", label: "Local format", format: (d) => d.toLocaleDateString() },
  { id: "mdy", label: "MM/DD/YYYY", format: (d) => `${pad2(d.getMonth() + 1)}/${pad2(d.getDate())}/${d.getFullYear()}` },
  { id: "dmy", label: "DD/MM/YYYY", format: (d) => `${pad2(d.getDate())}/${pad2(d.getMonth() + 1)}/${d.getFullYear()}` },
  { id: "iso", label: "YYYY-MM-DD", format: (d) => `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}` },
  { id: "long", label: "December 29, 2026", format: (d) => d.toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric" }) },
  { id: "longdmy", label: "29 December 2026", format: (d) => d.toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric" }) },
];

function pad2(n: number) {
  return String(n).padStart(2, "0");
}
