import type { EditorPage, FontKey, SourceDoc } from "@/types";
import pdfjsLib, { getPdf } from "@/lib/pdfjs";
import { totalRotation } from "@/lib/geometry";
import { getPageCanvas } from "@/lib/canvasRegistry";
import { toHex } from "@/lib/colors";

/** A line (or line fragment) of existing PDF text, in page display points. */
export interface TextSegment {
  str: string;
  x: number;
  top: number;
  width: number;
  height: number;
  baseline: number;
  fontSize: number;
  font: FontKey;
  bold: boolean;
  italic: boolean;
}

const cache = new Map<string, Promise<TextSegment[]>>();

export function guessFont(realName: string, generic: string): { font: FontKey; bold: boolean; italic: boolean } {
  const n = realName.replace(/^[A-Z]{6}\+/, "").toLowerCase();
  const bold = /bold|black|heavy|semibold|demi|[-_,]bd\b|w[6-9]\b/.test(n);
  const italic = /italic|oblique|[-_,]it\b/.test(n);
  let font: FontKey = "sans";
  if (/calibri|carlito/.test(n)) font = "carlito";
  else if (/courier|mono|consol|menlo|typewriter/.test(n) || generic === "monospace") font = "mono";
  else if (/sans|arial|helvet|verdana|tahoma|segoe|roboto|inter|lato|open/.test(n)) font = "sans";
  else if (/times|serif|georgia|garamond|cambria|caladea|book|roman|minion|palatino|baskerville|cochin/.test(n) || generic === "serif") font = "serif";
  return { font, bold, italic };
}

export function getTextSegments(page: EditorPage, source: SourceDoc): Promise<TextSegment[]> {
  const key = `${page.id}|${totalRotation(page)}`;
  let p = cache.get(key);
  if (!p) {
    p = loadSegments(page, source);
    p.catch(() => cache.delete(key));
    cache.set(key, p);
  }
  return p;
}

async function loadSegments(page: EditorPage, source: SourceDoc): Promise<TextSegment[]> {
  const pdf = await getPdf(source.id, () => source.bytes, source.password);
  const p = await pdf.getPage(page.sourceIndex + 1);
  const viewport = p.getViewport({ scale: 1, rotation: totalRotation(page) });
  const content = await p.getTextContent();

  interface Item { str: string; x: number; right: number; baseline: number; fh: number; ascent: number; fontName: string }
  const items: Item[] = [];
  for (const raw of content.items as any[]) {
    if (typeof raw.str !== "string" || raw.str.length === 0) continue;
    const tx = pdfjsLib.Util.transform(viewport.transform, raw.transform);
    const angle = Math.atan2(tx[1], tx[0]);
    if (Math.abs(angle) > 0.02) continue; // only horizontal text is editable in place
    const fh = Math.hypot(tx[2], tx[3]);
    if (fh < 2) continue;
    const style = (content.styles as any)[raw.fontName] ?? {};
    const ascent = style.ascent ? style.ascent : style.descent ? 1 + style.descent : 0.8;
    items.push({ str: raw.str, x: tx[4], right: tx[4] + raw.width, baseline: tx[5], fh, ascent: Math.min(1, Math.max(0.6, ascent)), fontName: raw.fontName });
  }
  items.sort((a, b) => (Math.abs(a.baseline - b.baseline) < Math.min(a.fh, b.fh) * 0.3 ? a.x - b.x : a.baseline - b.baseline));

  // Merge fragments that sit on the same baseline with word-sized gaps.
  const groups: Item[][] = [];
  for (const it of items) {
    const g = groups[groups.length - 1];
    const last = g?.[g.length - 1];
    const sameLine = last && Math.abs(last.baseline - it.baseline) < Math.min(last.fh, it.fh) * 0.3;
    const similarSize = last && it.fh / last.fh < 1.3 && last.fh / it.fh < 1.3;
    const gap = last ? it.x - last.right : 0;
    if (last && sameLine && similarSize && gap < last.fh * 0.9 && gap > -last.fh) g.push(it);
    else groups.push([it]);
  }

  const segments: TextSegment[] = [];
  for (const g of groups) {
    let str = "";
    g.forEach((it, i) => {
      if (i > 0) {
        const gap = it.x - g[i - 1].right;
        if (gap > g[i - 1].fh * 0.12 && !/\s$/.test(str) && !/^\s/.test(it.str)) str += " ";
      }
      str += it.str;
    });
    const text = str.replace(/\s+/g, " ").trim();
    if (!text) continue;
    const first = g[0];
    const fh = Math.max(...g.map((i) => i.fh));
    const baseline = g.reduce((s, i) => s + i.baseline, 0) / g.length;
    const ascent = first.ascent;
    let realName = "";
    try {
      if (p.commonObjs.has(first.fontName)) realName = (p.commonObjs.get(first.fontName) as any)?.name ?? "";
    } catch {
      /* fonts not loaded yet */
    }
    const generic = (content.styles as any)[first.fontName]?.fontFamily ?? "sans-serif";
    const guess = guessFont(realName, generic);
    const x = Math.min(...g.map((i) => i.x));
    const right = Math.max(...g.map((i) => i.right));
    segments.push({
      str: text,
      x,
      top: baseline - ascent * fh,
      width: Math.max(1, right - x),
      height: fh * Math.max(1, ascent + 0.22),
      baseline,
      fontSize: Math.round(fh * 4) / 4,
      ...guess,
    });
  }
  return segments;
}

/** Samples the background and text colours under a segment from the rendered page. */
export function sampleColors(pageId: string, seg: Pick<TextSegment, "x" | "top" | "width" | "height">): { bg: string; fg: string } {
  const fallback = { bg: "#ffffff", fg: "#111111" };
  const entry = getPageCanvas(pageId);
  if (!entry) return fallback;
  const { canvas, pxPerPt: k } = entry;
  const ctx = canvas.getContext("2d");
  if (!ctx) return fallback;
  const pad = 2;
  const x0 = Math.max(0, Math.floor((seg.x - pad) * k));
  const y0 = Math.max(0, Math.floor((seg.top - pad) * k));
  const x1 = Math.min(canvas.width, Math.ceil((seg.x + seg.width + pad) * k));
  const y1 = Math.min(canvas.height, Math.ceil((seg.top + seg.height + pad) * k));
  const w = x1 - x0;
  const h = y1 - y0;
  if (w < 2 || h < 2) return fallback;
  let data: Uint8ClampedArray;
  try {
    data = ctx.getImageData(x0, y0, w, h).data;
  } catch {
    return fallback;
  }

  // Background: most common colour (quantised) along the sampled frame.
  const counts = new Map<number, { n: number; r: number; g: number; b: number }>();
  const visit = (i: number) => {
    const r = data[i], g = data[i + 1], b = data[i + 2];
    const key = ((r >> 3) << 10) | ((g >> 3) << 5) | (b >> 3);
    const c = counts.get(key) ?? { n: 0, r: 0, g: 0, b: 0 };
    c.n++;
    c.r += r;
    c.g += g;
    c.b += b;
    counts.set(key, c);
  };
  for (let x = 0; x < w; x++) {
    visit(x * 4);
    visit(((h - 1) * w + x) * 4);
  }
  for (let y = 0; y < h; y++) {
    visit(y * w * 4);
    visit((y * w + w - 1) * 4);
  }
  let best = { n: 0, r: 255, g: 255, b: 255 };
  for (const c of counts.values()) if (c.n > best.n) best = c;
  const bg = { r: best.r / best.n || 255, g: best.g / best.n || 255, b: best.b / best.n || 255 };

  // Text: pixels furthest from the background (anti-aliased edges are blends, so use the extremes).
  const samples: { d: number; r: number; g: number; b: number }[] = [];
  for (let i = 0; i < data.length; i += 4) {
    const d = Math.abs(data[i] - bg.r) + Math.abs(data[i + 1] - bg.g) + Math.abs(data[i + 2] - bg.b);
    if (d > 60) samples.push({ d, r: data[i], g: data[i + 1], b: data[i + 2] });
  }
  let fg = { r: 17, g: 17, b: 17 };
  if (samples.length) {
    samples.sort((a, b) => b.d - a.d);
    const top = samples.slice(0, Math.max(1, Math.round(samples.length * 0.2)));
    fg = {
      r: top.reduce((s, p) => s + p.r, 0) / top.length,
      g: top.reduce((s, p) => s + p.g, 0) / top.length,
      b: top.reduce((s, p) => s + p.b, 0) / top.length,
    };
  }
  return { bg: toHex(bg.r, bg.g, bg.b), fg: toHex(fg.r, fg.g, fg.b) };
}
