/**
 * Coordinate model
 * ----------------
 * Every element is stored in PDF points (1/72 inch) in the page's *display*
 * space: origin at the top-left of the page as the user sees it (after any
 * rotation), x to the right, y downwards. This is independent of the zoom
 * level, so zooming never moves anything and export is a pure transform from
 * display space into the page's PDF user space (see lib/geometry.ts).
 */

export type FontKey = "sans" | "serif" | "mono" | "carlito" | "script";
export type TextAlign = "left" | "center" | "right";
export type MarkSymbol = "check" | "cross" | "dot";

interface BaseElement {
  id: string;
  pageId: string;
  x: number;
  y: number;
  width: number;
  height: number;
  /** 0..1 */
  opacity: number;
}

export interface TextElement extends BaseElement {
  type: "text";
  text: string;
  font: FontKey;
  /** In points. */
  fontSize: number;
  color: string;
  bold: boolean;
  italic: boolean;
  underline: boolean;
  align: TextAlign;
  /** CSS-style multiplier of fontSize. */
  lineHeight: number;
  /** When true the box grows with its longest line and never wraps. */
  autoWidth: boolean;
  /** Optional fill painted behind the text. */
  background: string | null;
  role?: "date" | "edited";
  /** For "edited" text: the whiteout rectangle covering the original text. */
  linkedId?: string;
}

export interface ImageElement extends BaseElement {
  type: "image";
  /** PNG or JPEG data URL. */
  src: string;
  role: "image" | "signature";
}

export interface ShapeElement extends BaseElement {
  type: "shape";
  shape: "rect" | "ellipse";
  fill: string | null;
  stroke: string | null;
  /** In points. */
  strokeWidth: number;
  role?: "whiteout" | "highlight" | "cover";
}

export interface MarkElement extends BaseElement {
  type: "mark";
  symbol: MarkSymbol;
  color: string;
}

export interface InkElement extends BaseElement {
  type: "ink";
  /**
   * Each stroke is a flat [x0, y0, x1, y1, ...] list in the coordinate system
   * of the box at the time it was drawn (baseWidth x baseHeight). Resizing the
   * box scales the drawing.
   */
  strokes: number[][];
  baseWidth: number;
  baseHeight: number;
  color: string;
  /** In points. */
  strokeWidth: number;
}

export type EditorElement = TextElement | ImageElement | ShapeElement | MarkElement | InkElement;
export type ElementType = EditorElement["type"];

/** Where a source document came from (shown to the user, affects nothing else). */
export type SourceOrigin = "pdf" | "image" | "docx-browser" | "server";

export interface SourceDoc {
  id: string;
  name: string;
  /** Original bytes. Never handed to pdf.js directly (it detaches buffers). */
  bytes: ArrayBuffer;
  origin: SourceOrigin;
  numPages: number;
  /** User password, if the PDF needed one to open. */
  password?: string;
}

export interface EditorPage {
  id: string;
  /** null for an inserted blank page. */
  sourceId: string | null;
  /** 0-based index of the page inside its source document. */
  sourceIndex: number;
  /** pdf.js `page.view` - the visible box in PDF user units [x0, y0, x1, y1]. */
  view: [number, number, number, number];
  /** The page's own /Rotate value. */
  baseRotation: number;
  /** Extra rotation applied by the user (multiple of 90). */
  rotation: number;
}

export type ToolId =
  | "select"
  | "text"
  | "editText"
  | "date"
  | "check"
  | "cross"
  | "dot"
  | "rect"
  | "ellipse"
  | "whiteout"
  | "highlight"
  | "draw";

export interface DocumentInfo {
  fileName: string;
  /** Short human note about how the file was produced (e.g. DOCX conversion engine). */
  note?: string;
  /** Name chosen by the user for the downloaded file (without extension). */
  outputName?: string;
}
