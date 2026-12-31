import {
  PDFDocument,
  PDFFont,
  PDFPage,
  TextRenderingMode,
  beginText,
  endText,
  popGraphicsState,
  pushGraphicsState,
  setCharacterSqueeze,
  setFontAndSize,
  setTextMatrix,
  setTextRenderingMode,
  showText,
} from "pdf-lib";
import fontkit from "@pdf-lib/fontkit";
import { preprocessDocx } from "./preprocess";
import { planFontAliases } from "./fontAliases";
import { PAGINATION_CSS, paginate } from "./paginate";
import { freezeListMarkers } from "./counters";
import { FONTS, loadFontBytes } from "@/lib/fonts";

/**
 * High-fidelity DOCX -> PDF conversion entirely in the browser.
 *
 *  1. docx-preview turns the document into styled HTML: fonts, sizes, colours,
 *     highlights, spacing, indents, tabs, lists, tables (borders, shading,
 *     merged cells), images, headers/footers, page size & margins, columns.
 *  2. That HTML lives in an isolated iframe so the editor's own CSS can't leak
 *     in, with metric-compatible substitutes for fonts that aren't installed.
 *  3. Pages are split like Word would split them (see paginate.ts).
 *  4. Each page is rasterised by the browser's own rendering engine at ~240 DPI
 *     and placed on a PDF page of the exact paper size, plus an invisible text
 *     layer so the result stays searchable, selectable and editable.
 */

export interface DocxRenderResult {
  pdf: Uint8Array;
  pageCount: number;
  substitutedFonts: { name: string; with: string }[];
}

const PX_TO_PT = 72 / 96;
/**
 * Raster scale relative to 96 DPI: 3 = 288 DPI. Matches the editor's
 * fit-width zoom on Retina screens (no upscaling blur) and prints sharply.
 */
const RASTER_SCALE = 3;

const BASE_CSS = `
html, body { margin: 0; padding: 0; background: #fff; }
body { -webkit-font-smoothing: antialiased; text-rendering: geometricPrecision; }
#pe-pages { display: flex; flex-direction: column; align-items: flex-start; gap: 24px; padding: 0; }
#pe-pages > section { margin: 0 !important; box-shadow: none !important; flex: none; }
${PAGINATION_CSS}
`;

function wait(ms: number) {
  return new Promise((r) => setTimeout(r, ms));
}

async function createSandbox(): Promise<HTMLIFrameElement> {
  const iframe = document.createElement("iframe");
  iframe.setAttribute("aria-hidden", "true");
  iframe.tabIndex = -1;
  // Off-screen but laid out (display:none would break measurement).
  iframe.style.cssText = "position:fixed;left:-30000px;top:0;width:2400px;height:2400px;border:0;pointer-events:none;";
  iframe.srcdoc = '<!DOCTYPE html><html><head><meta charset="utf-8"></head><body></body></html>';
  const loaded = new Promise<void>((resolve) => (iframe.onload = () => resolve()));
  document.body.appendChild(iframe);
  await loaded;
  return iframe;
}

async function waitForAssets(doc: Document) {
  await doc.fonts.ready;
  await Promise.all(
    Array.from(doc.images).map((img) => (img.complete ? Promise.resolve() : img.decode().catch(() => undefined)))
  );
  await doc.fonts.ready;
}

// ---------------------------------------------------------------------------
// Invisible text layer
// ---------------------------------------------------------------------------

interface TextRun {
  text: string;
  /** Left edge and baseline, in points from the page's top-left. */
  x: number;
  baseline: number;
  width: number;
  size: number;
}

function collectTextRuns(section: HTMLElement): TextRun[] {
  const doc = section.ownerDocument;
  const view = doc.defaultView!;
  const origin = section.getBoundingClientRect();
  const runs: TextRun[] = [];
  const ascentCache = new Map<string, number>();
  const probe = doc.createElement("div");
  probe.style.cssText = "position:absolute;left:-10000px;top:0;visibility:hidden;white-space:pre;line-height:normal;";
  doc.body.appendChild(probe);

  // Distance from the top of a glyph run's box to its baseline for a given font.
  const ascentFor = (el: Element): number => {
    const cs = view.getComputedStyle(el);
    const key = `${cs.fontStyle}|${cs.fontWeight}|${cs.fontSize}|${cs.fontFamily}`;
    let a = ascentCache.get(key);
    if (a === undefined) {
      probe.style.font = `${cs.fontStyle} ${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`;
      probe.innerHTML = '<span>Hg</span><span style="display:inline-block;width:0;height:0;vertical-align:baseline"></span>';
      const text = probe.firstElementChild!.getBoundingClientRect();
      const marker = probe.lastElementChild!.getBoundingClientRect();
      a = marker.top - text.top;
      ascentCache.set(key, a);
    }
    return a;
  };

  const walker = doc.createTreeWalker(section, NodeFilter.SHOW_TEXT);
  const range = doc.createRange();
  for (let n = walker.nextNode(); n; n = walker.nextNode()) {
    const node = n as Text;
    const parent = node.parentElement;
    if (!parent || !node.data.trim()) continue;
    const cs = view.getComputedStyle(parent);
    if (cs.visibility === "hidden" || cs.display === "none" || parseFloat(cs.opacity) === 0) continue;
    const fontPx = parseFloat(cs.fontSize) || 12;
    const ascent = ascentFor(parent);
    const re = /\S+/g;
    let m: RegExpExecArray | null;
    while ((m = re.exec(node.data))) {
      range.setStart(node, m.index);
      range.setEnd(node, m.index + m[0].length);
      const rects = range.getClientRects();
      if (!rects.length) continue;
      const r = rects[0];
      if (r.width <= 0 || r.bottom < origin.top || r.top > origin.bottom) continue;
      runs.push({
        text: m[0],
        x: (r.left - origin.left) * PX_TO_PT,
        baseline: (r.top - origin.top + ascent) * PX_TO_PT,
        width: r.width * PX_TO_PT,
        size: fontPx * PX_TO_PT,
      });
    }
  }
  probe.remove();
  return runs;
}

function drawInvisibleText(page: PDFPage, font: PDFFont, charset: Set<number>, runs: TextRun[], pageHeight: number) {
  if (!runs.length) return;
  const key = page.node.newFontDictionary(font.name, font.ref);
  const ops = [pushGraphicsState(), beginText(), setTextRenderingMode(TextRenderingMode.Invisible)];
  for (const run of runs) {
    const text = [...run.text].filter((ch) => charset.has(ch.codePointAt(0)!)).join("");
    if (!text) continue;
    const natural = font.widthOfTextAtSize(text, run.size);
    if (natural <= 0) continue;
    // Stretch each word to the width it occupies in the rendered image so
    // selection highlights line up with the visible text.
    const squeeze = Math.max(10, Math.min(1000, (run.width / natural) * 100));
    ops.push(
      setFontAndSize(key, run.size),
      setCharacterSqueeze(squeeze),
      setTextMatrix(1, 0, 0, 1, run.x, pageHeight - run.baseline),
      showText(font.encodeText(text))
    );
  }
  ops.push(endText(), popGraphicsState());
  page.pushOperators(...ops);
}

// ---------------------------------------------------------------------------

async function canvasToImage(canvas: HTMLCanvasElement): Promise<{ bytes: Uint8Array; png: boolean }> {
  const encode = (type: string, q?: number) =>
    new Promise<Blob>((res, rej) => canvas.toBlob((b) => (b ? res(b) : rej(new Error("Image encoding failed"))), type, q));
  const png = await encode("image/png");
  // Text-heavy pages compress well as PNG (and stay perfectly sharp); photo-heavy
  // pages are far smaller as high-quality JPEG.
  if (png.size > 1_300_000) {
    const jpg = await encode("image/jpeg", 0.93);
    if (jpg.size < png.size * 0.5) return { bytes: new Uint8Array(await jpg.arrayBuffer()), png: false };
  }
  return { bytes: new Uint8Array(await png.arrayBuffer()), png: true };
}

export async function renderDocxToPdf(
  bytes: ArrayBuffer,
  onProgress?: (stage: string, fraction?: number) => void
): Promise<DocxRenderResult> {
  onProgress?.("Reading document…", 0.05);
  const prep = await preprocessDocx(bytes);
  const { renderAsync } = await import("docx-preview");
  const { domToCanvas } = await import("modern-screenshot");

  const iframe = await createSandbox();
  try {
    const idoc = iframe.contentDocument!;
    const plan = planFontAliases(prep.fonts, prep.themeFonts, window.location.origin);

    const base = idoc.createElement("style");
    base.textContent = BASE_CSS + "\n" + plan.css;
    idoc.head.appendChild(base);

    // docx-preview clears its style container, so it gets its own.
    const styleHost = idoc.createElement("div");
    styleHost.id = "pe-docx-styles";
    const pagesHost = idoc.createElement("div");
    pagesHost.id = "pe-pages";
    idoc.body.append(styleHost, pagesHost);

    // Load fonts *before* layout: docx-preview measures text for tab stops.
    onProgress?.("Loading fonts…", 0.12);
    await Promise.all(plan.preload.map((f) => idoc.fonts.load(f).catch(() => undefined)));

    onProgress?.("Laying out pages…", 0.2);
    await renderAsync(prep.blob, pagesHost, styleHost, {
      inWrapper: false,
      ignoreWidth: false,
      ignoreHeight: false,
      ignoreFonts: false,
      breakPages: true,
      ignoreLastRenderedPageBreak: false,
      experimental: true,
      renderHeaders: true,
      renderFooters: true,
      renderFootnotes: true,
      renderEndnotes: true,
      renderComments: false,
      renderChanges: false,
      useBase64URL: true,
      className: "docx",
    });
    await waitForAssets(idoc);
    // docx-preview positions tab stops 500ms after rendering.
    await wait(650);
    await waitForAssets(idoc);

    // List numbers come from CSS counters, which don't survive rasterisation.
    freezeListMarkers(pagesHost);
    const pages = paginate(pagesHost);
    if (!pages.length) throw new Error("The document appears to be empty.");
    await waitForAssets(idoc);

    const pdf = await PDFDocument.create();
    pdf.registerFontkit(fontkit);
    pdf.setTitle("Converted document");
    pdf.setProducer("PDF Editor (docx-preview + pdf-lib)");
    let textFont: { font: PDFFont; charset: Set<number> } | null = null;
    try {
      const font = await pdf.embedFont(await loadFontBytes(FONTS.sans.files.regular), { subset: true });
      textFont = { font, charset: new Set(font.getCharacterSet()) };
    } catch (err) {
      console.warn("Text layer font unavailable; output will not be searchable.", err);
    }

    for (let i = 0; i < pages.length; i++) {
      onProgress?.(`Rendering page ${i + 1} of ${pages.length}…`, 0.25 + (0.7 * i) / pages.length);
      const section = pages[i];
      const pageH = parseFloat(iframe.contentWindow!.getComputedStyle(section).minHeight) || section.offsetHeight;
      const width = section.offsetWidth;
      const height = Math.max(pageH, section.scrollHeight);
      section.style.height = `${height}px`;

      const runs = textFont ? collectTextRuns(section) : [];
      const canvas = await domToCanvas(section, {
        scale: RASTER_SCALE,
        width,
        height,
        backgroundColor: "#ffffff",
        timeout: 60_000,
      });
      const image = await canvasToImage(canvas);
      canvas.width = canvas.height = 0;

      const wPt = width * PX_TO_PT;
      const hPt = height * PX_TO_PT;
      const page = pdf.addPage([wPt, hPt]);
      const embedded = image.png ? await pdf.embedPng(image.bytes) : await pdf.embedJpg(image.bytes);
      page.drawImage(embedded, { x: 0, y: 0, width: wPt, height: hPt });
      if (textFont) drawInvisibleText(page, textFont.font, textFont.charset, runs, hPt);
    }

    onProgress?.("Finishing…", 0.97);
    return { pdf: await pdf.save(), pageCount: pages.length, substitutedFonts: plan.substituted };
  } finally {
    iframe.remove();
  }
}
