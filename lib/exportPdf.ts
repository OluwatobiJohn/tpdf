import {
  BlendMode,
  LineCapStyle,
  LineJoinStyle,
  PDFDocument,
  PDFFont,
  PDFImage,
  PDFPage,
  degrees,
  popGraphicsState,
  pushGraphicsState,
  rgb,
  setLineJoin,
} from "pdf-lib";
import fontkit from "@pdf-lib/fontkit";
import type {
  DocumentInfo,
  EditorElement,
  EditorPage,
  ImageElement,
  InkElement,
  MarkElement,
  ShapeElement,
  SourceDoc,
  TextElement,
} from "@/types";
import { displayToPdfMapper, pageDisplaySize, totalRotation } from "@/lib/geometry";
import { FONTS, effectiveStyle, fontFile, loadFontBytes } from "@/lib/fonts";
import { MARK_STROKE, TEXT_PAD_X, TEXT_PAD_Y, inkPath, markGeometry } from "@/lib/elements";
import { layoutText, rasterizeTextElement } from "@/lib/textLayout";
import { parseHex } from "@/lib/colors";
import { getPdf } from "@/lib/pdfjs";

export interface ExportInput {
  doc: DocumentInfo;
  sources: Record<string, SourceDoc>;
  pages: EditorPage[];
  elements: EditorElement[];
}

export interface ExportResult {
  bytes: Uint8Array;
  /** Notes for the user, e.g. pages that had to be flattened. */
  warnings: string[];
}

type Mapper = (x: number, y: number) => { x: number; y: number };

interface DrawContext {
  out: PDFDocument;
  page: PDFPage;
  map: Mapper;
  /** Rotation (degrees, counter-clockwise in PDF space) that makes content upright on screen. */
  rotate: number;
  fonts: FontCache;
  images: Map<string, Promise<PDFImage>>;
  warnings: Set<string>;
}

function color(hex: string) {
  const { r, g, b } = parseHex(hex);
  return rgb(r / 255, g / 255, b / 255);
}

class FontCache {
  private cache = new Map<string, Promise<{ font: PDFFont; charset: Set<number> }>>();
  constructor(private out: PDFDocument) {}

  get(el: TextElement) {
    const s = effectiveStyle(el.font, el.bold, el.italic);
    const url = fontFile(el.font, s.bold, s.italic);
    let p = this.cache.get(url);
    if (!p) {
      p = (async () => {
        const bytes = await loadFontBytes(url);
        const font = await this.out.embedFont(bytes, { subset: FONTS[el.font].subset });
        return { font, charset: new Set(font.getCharacterSet()) };
      })();
      this.cache.set(url, p);
    }
    return p;
  }
}

function dataUrlToBytes(dataUrl: string): { bytes: Uint8Array; mime: string } {
  const [head, body = ""] = dataUrl.split(",");
  const mime = /data:([^;]+)/.exec(head)?.[1] ?? "application/octet-stream";
  const binary = atob(body);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return { bytes, mime };
}

/** Re-encodes anything that isn't PNG/JPEG (webp, gif, svg...) as PNG. */
async function toPngDataUrl(src: string): Promise<string> {
  const img = new Image();
  img.src = src;
  await img.decode();
  const canvas = document.createElement("canvas");
  canvas.width = img.naturalWidth;
  canvas.height = img.naturalHeight;
  canvas.getContext("2d")!.drawImage(img, 0, 0);
  return canvas.toDataURL("image/png");
}

function embedImage(ctx: DrawContext, src: string): Promise<PDFImage> {
  let p = ctx.images.get(src);
  if (!p) {
    p = (async () => {
      let { bytes, mime } = dataUrlToBytes(src);
      if (mime === "image/jpeg" || mime === "image/jpg") return ctx.out.embedJpg(bytes);
      if (mime !== "image/png") ({ bytes } = dataUrlToBytes(await toPngDataUrl(src)));
      return ctx.out.embedPng(bytes);
    })();
    ctx.images.set(src, p);
  }
  return p;
}

// ---------------------------------------------------------------------------
// Element painters. All take display-space (top-left origin, points) geometry
// and map it into the page's PDF user space.
// ---------------------------------------------------------------------------

async function drawImageBox(ctx: DrawContext, el: EditorElement, src: string) {
  const image = await embedImage(ctx, src);
  const origin = ctx.map(el.x, el.y + el.height); // local bottom-left
  ctx.page.drawImage(image, {
    x: origin.x,
    y: origin.y,
    width: el.width,
    height: el.height,
    rotate: degrees(ctx.rotate),
    opacity: el.opacity,
  });
}

async function drawText(ctx: DrawContext, el: TextElement) {
  if (!el.text.trim() && !el.background) return;
  const { font, charset } = await ctx.fonts.get(el);
  const printable = el.text.replace(/[\r\n\t]/g, "");
  const encodable = [...printable].every((ch) => charset.has(ch.codePointAt(0)!));

  if (!encodable) {
    // Emoji, CJK, etc.: keep the exact on-screen look by embedding an image.
    ctx.warnings.add("Some text used characters the selected font doesn't include, so it was embedded as an image.");
    await drawImageBox(ctx, el, await rasterizeTextElement(el));
    return;
  }

  if (el.background) drawShapeBox(ctx, el, "rect", el.background, null, 0, el.opacity);

  const layout = await layoutText(el);
  const size = el.fontSize;
  const innerX = el.x + TEXT_PAD_X;
  const innerW = el.width - TEXT_PAD_X * 2;
  const spaceW = font.widthOfTextAtSize(" ", size);
  const tabW = spaceW * 4;
  const fk = (font as any).embedder?.font;
  const upm = fk?.unitsPerEm || 1000;
  const underlineOffset = fk ? (-fk.underlinePosition / upm) * size : size * 0.1;
  const underlineThickness = fk ? Math.max((fk.underlineThickness / upm) * size, 0.5) : size * 0.06;

  layout.lines.forEach((line, i) => {
    // Lay out tab-separated segments on tab stops, like `tab-size: 4`.
    const segments: { text: string; x: number }[] = [];
    let x = 0;
    line.split("\t").forEach((seg, j) => {
      if (j > 0) x = (Math.floor(x / tabW + 1e-6) + 1) * tabW;
      if (seg) segments.push({ text: seg, x });
      x += font.widthOfTextAtSize(seg, size);
    });
    const lineW = x;
    const offset = el.align === "center" ? (innerW - lineW) / 2 : el.align === "right" ? innerW - lineW : 0;
    const baselineY = el.y + TEXT_PAD_Y + i * layout.lineHeight + layout.baseline;

    for (const seg of segments) {
      const p = ctx.map(innerX + offset + seg.x, baselineY);
      ctx.page.drawText(seg.text, {
        x: p.x,
        y: p.y,
        size,
        font,
        color: color(el.color),
        opacity: el.opacity,
        rotate: degrees(ctx.rotate),
      });
    }
    if (el.underline && line.trim()) {
      const trimmedW = font.widthOfTextAtSize(line.replace(/\s+$/, "").replace(/\t/g, "    "), size);
      const y = baselineY + underlineOffset;
      const start = ctx.map(innerX + offset, y);
      const end = ctx.map(innerX + offset + Math.min(trimmedW, lineW), y);
      ctx.page.drawLine({ start, end, thickness: underlineThickness, color: color(el.color), opacity: el.opacity });
    }
  });
}

function drawShapeBox(
  ctx: DrawContext,
  el: Pick<EditorElement, "x" | "y" | "width" | "height">,
  shape: "rect" | "ellipse",
  fill: string | null,
  stroke: string | null,
  strokeWidth: number,
  opacity: number,
  blendMode?: BlendMode
) {
  const common = {
    color: fill ? color(fill) : undefined,
    opacity: fill ? opacity : 0,
    borderColor: stroke && strokeWidth > 0 ? color(stroke) : undefined,
    borderWidth: stroke ? strokeWidth : 0,
    borderOpacity: opacity,
    rotate: degrees(ctx.rotate),
    blendMode,
  };
  if (shape === "ellipse") {
    const c = ctx.map(el.x + el.width / 2, el.y + el.height / 2);
    ctx.page.drawEllipse({ x: c.x, y: c.y, xScale: el.width / 2, yScale: el.height / 2, ...common });
  } else {
    const o = ctx.map(el.x, el.y + el.height);
    ctx.page.drawRectangle({ x: o.x, y: o.y, width: el.width, height: el.height, ...common });
  }
}

function drawShape(ctx: DrawContext, el: ShapeElement) {
  drawShapeBox(
    ctx,
    el,
    el.shape,
    el.fill,
    el.stroke,
    el.strokeWidth,
    el.opacity,
    el.role === "highlight" ? BlendMode.Multiply : undefined
  );
}

function drawMark(ctx: DrawContext, el: MarkElement) {
  const size = Math.min(el.width, el.height);
  if (el.symbol === "dot") {
    const c = ctx.map(el.x + el.width / 2, el.y + el.height / 2);
    ctx.page.drawEllipse({ x: c.x, y: c.y, xScale: size * 0.3, yScale: size * 0.3, color: color(el.color), opacity: el.opacity });
    return;
  }
  const { path } = markGeometry(el.symbol);
  // Scale the 0..1 path into the box (keeping it centered if the box isn't square).
  const ox = (el.width - size) / 2;
  const oy = (el.height - size) / 2;
  let isX = true;
  const scaled = path.replace(/-?\d*\.?\d+/g, (n) => {
    const v = parseFloat(n) * size + (isX ? ox : oy);
    isX = !isX;
    return v.toFixed(3);
  });
  const o = ctx.map(el.x, el.y); // SVG origin is the top-left
  ctx.page.pushOperators(pushGraphicsState(), setLineJoin(LineJoinStyle.Round));
  ctx.page.drawSvgPath(scaled, {
    x: o.x,
    y: o.y,
    rotate: degrees(ctx.rotate),
    borderColor: color(el.color),
    borderWidth: size * MARK_STROKE,
    borderLineCap: LineCapStyle.Round,
    borderOpacity: el.opacity,
  });
  ctx.page.pushOperators(popGraphicsState());
}

function drawInk(ctx: DrawContext, el: InkElement) {
  const path = inkPath(el);
  if (!path) return;
  const o = ctx.map(el.x, el.y);
  ctx.page.pushOperators(pushGraphicsState(), setLineJoin(LineJoinStyle.Round));
  ctx.page.drawSvgPath(path, {
    x: o.x,
    y: o.y,
    rotate: degrees(ctx.rotate),
    borderColor: color(el.color),
    borderWidth: el.strokeWidth,
    borderLineCap: LineCapStyle.Round,
    borderOpacity: el.opacity,
  });
  ctx.page.pushOperators(popGraphicsState());
}

async function drawElement(ctx: DrawContext, el: EditorElement) {
  switch (el.type) {
    case "text":
      return drawText(ctx, el);
    case "image":
      return drawImageBox(ctx, el, (el as ImageElement).src);
    case "shape":
      return drawShape(ctx, el);
    case "mark":
      return drawMark(ctx, el);
    case "ink":
      return drawInk(ctx, el);
  }
}

// ---------------------------------------------------------------------------
// Page assembly
// ---------------------------------------------------------------------------

async function loadForCopy(source: SourceDoc): Promise<PDFDocument | null> {
  if (source.password) return null; // pdf-lib can't decrypt; rasterise instead
  try {
    return await PDFDocument.load(source.bytes, { updateMetadata: false });
  } catch (err) {
    console.warn(`pdf-lib could not open "${source.name}", flattening its pages instead:`, err);
    return null;
  }
}

/** Renders a page with pdf.js (for PDFs pdf-lib can't modify, e.g. encrypted ones). */
async function rasterizePage(source: SourceDoc, page: EditorPage): Promise<{ jpg: Uint8Array; width: number; height: number }> {
  const pdf = await getPdf(source.id, () => source.bytes, source.password);
  const p = await pdf.getPage(page.sourceIndex + 1);
  const base = p.getViewport({ scale: 1, rotation: totalRotation(page) });
  const scale = Math.min(3, Math.sqrt(16_000_000 / (base.width * base.height)));
  const viewport = p.getViewport({ scale, rotation: totalRotation(page) });
  const canvas = document.createElement("canvas");
  canvas.width = Math.ceil(viewport.width);
  canvas.height = Math.ceil(viewport.height);
  const ctx = canvas.getContext("2d")!;
  ctx.fillStyle = "#fff";
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  await p.render({ canvasContext: ctx, viewport }).promise;
  const blob: Blob = await new Promise((res, rej) => canvas.toBlob((b) => (b ? res(b) : rej(new Error("encode failed"))), "image/jpeg", 0.92));
  canvas.width = canvas.height = 0;
  return { jpg: new Uint8Array(await blob.arrayBuffer()), width: base.width, height: base.height };
}

/**
 * True when the edited document is exactly the original single PDF, page for
 * page. Then we modify the original in place, which preserves bookmarks, form
 * fields, metadata and tags. Otherwise a fresh document is assembled, so that
 * deleted pages don't linger inside the file.
 */
function canEditInPlace(input: ExportInput) {
  const ids = new Set(input.pages.map((p) => p.sourceId));
  if (ids.size !== 1) return null;
  const source = input.sources[[...ids][0] ?? ""];
  if (!source || source.password || input.pages.length !== source.numPages) return null;
  return input.pages.every((p, i) => p.sourceIndex === i) ? source : null;
}

export async function exportPdf(input: ExportInput, onProgress?: (done: number, total: number) => void): Promise<ExportResult> {
  const warnings = new Set<string>();
  const byPage = new Map<string, EditorElement[]>();
  for (const el of input.elements) {
    const list = byPage.get(el.pageId) ?? [];
    list.push(el);
    byPage.set(el.pageId, list);
  }

  const inPlace = canEditInPlace(input);
  let out: PDFDocument | null = inPlace ? await loadForCopy(inPlace) : null;
  const usingOriginal = !!out;
  if (!out) out = await PDFDocument.create();
  out.registerFontkit(fontkit);

  const fonts = new FontCache(out);
  const images = new Map<string, Promise<PDFImage>>();
  const loaded = new Map<string, Promise<PDFDocument | null>>();
  const total = input.pages.length;

  for (let i = 0; i < total; i++) {
    const page = input.pages[i];
    const source = page.sourceId ? input.sources[page.sourceId] : null;
    let target: PDFPage;
    let view = page.view;
    let rotation = totalRotation(page);

    if (usingOriginal) {
      target = out.getPage(i);
      if (page.rotation) target.setRotation(degrees(rotation));
    } else if (!source) {
      const w = view[2] - view[0];
      const h = view[3] - view[1];
      target = out.addPage([w, h]);
      view = [0, 0, w, h];
      rotation = page.rotation;
      if (rotation) target.setRotation(degrees(rotation));
    } else {
      if (!loaded.has(source.id)) loaded.set(source.id, loadForCopy(source));
      const src = await loaded.get(source.id)!;
      if (src) {
        const [copied] = await out.copyPages(src, [page.sourceIndex]);
        target = out.addPage(copied);
        target.setRotation(degrees(rotation));
      } else {
        warnings.add(`"${source.name}" is protected or damaged, so its pages were flattened to images.`);
        const r = await rasterizePage(source, page);
        target = out.addPage([r.width, r.height]);
        target.drawImage(await out.embedJpg(r.jpg), { x: 0, y: 0, width: r.width, height: r.height });
        view = [0, 0, r.width, r.height];
        rotation = 0;
      }
    }

    const ctx: DrawContext = {
      out,
      page: target,
      map: displayToPdfMapper(view, rotation),
      rotate: rotation,
      fonts,
      images,
      warnings,
    };
    for (const el of byPage.get(page.id) ?? []) {
      await drawElement(ctx, el);
    }
    onProgress?.(i + 1, total);
  }

  const title = input.doc.fileName.replace(/\.[^.]+$/, "");
  if (!usingOriginal || !out.getTitle()) out.setTitle(title);
  out.setProducer("PDF Editor (pdf-lib)");
  out.setModificationDate(new Date());

  return { bytes: await out.save(), warnings: [...warnings] };
}

export function pageSizeLabel(page: EditorPage) {
  const { width, height } = pageDisplaySize(page);
  return `${Math.round(width)} × ${Math.round(height)} pt`;
}
