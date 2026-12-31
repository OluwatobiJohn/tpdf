import type { FontKey } from "@/types";

/**
 * Fonts used for text the user adds. The *same* TTF files are loaded by the
 * browser (via @font-face in app/globals.css) and embedded into the exported
 * PDF, so line breaks, widths and glyph shapes match the preview exactly.
 *
 * Liberation fonts are metric-compatible with Arial / Times New Roman /
 * Courier New, and Carlito with Calibri, so text added on top of a typical
 * document blends in.
 */
export interface FontDef {
  key: FontKey;
  label: string;
  /** Family name declared in globals.css. */
  css: string;
  files: { regular: string; bold?: string; italic?: string; boldItalic?: string };
  /**
   * Whether pdf-lib may subset the font. Carlito's glyph tables break under
   * pdf-lib's subsetter (glyphs go missing), so it is embedded whole.
   */
  subset: boolean;
}

export const FONTS: Record<FontKey, FontDef> = {
  sans: {
    key: "sans",
    label: "Sans (Arial)",
    css: "PE Sans",
    files: {
      regular: "/fonts/liberation/LiberationSans-Regular.ttf",
      bold: "/fonts/liberation/LiberationSans-Bold.ttf",
      italic: "/fonts/liberation/LiberationSans-Italic.ttf",
      boldItalic: "/fonts/liberation/LiberationSans-BoldItalic.ttf",
    },
    subset: true,
  },
  serif: {
    key: "serif",
    label: "Serif (Times)",
    css: "PE Serif",
    files: {
      regular: "/fonts/liberation/LiberationSerif-Regular.ttf",
      bold: "/fonts/liberation/LiberationSerif-Bold.ttf",
      italic: "/fonts/liberation/LiberationSerif-Italic.ttf",
      boldItalic: "/fonts/liberation/LiberationSerif-BoldItalic.ttf",
    },
    subset: true,
  },
  mono: {
    key: "mono",
    label: "Mono (Courier)",
    css: "PE Mono",
    files: {
      regular: "/fonts/liberation/LiberationMono-Regular.ttf",
      bold: "/fonts/liberation/LiberationMono-Bold.ttf",
      italic: "/fonts/liberation/LiberationMono-Italic.ttf",
      boldItalic: "/fonts/liberation/LiberationMono-BoldItalic.ttf",
    },
    subset: true,
  },
  carlito: {
    key: "carlito",
    label: "Calibri-like",
    css: "PE Carlito",
    files: {
      regular: "/fonts/carlito/Carlito-Regular.ttf",
      bold: "/fonts/carlito/Carlito-Bold.ttf",
      italic: "/fonts/carlito/Carlito-Italic.ttf",
      boldItalic: "/fonts/carlito/Carlito-BoldItalic.ttf",
    },
    subset: false,
  },
  script: {
    key: "script",
    label: "Handwriting",
    css: "PE Script",
    files: { regular: "/fonts/script/GreatVibes-Regular.ttf" },
    subset: true,
  },
};

export const FONT_KEYS = Object.keys(FONTS) as FontKey[];

/** Whether the family has a real face for this style (otherwise regular is used everywhere). */
export function hasFace(key: FontKey, bold: boolean, italic: boolean) {
  const f = FONTS[key].files;
  if (bold && italic) return !!f.boldItalic;
  if (bold) return !!f.bold;
  if (italic) return !!f.italic;
  return true;
}

export function fontFile(key: FontKey, bold: boolean, italic: boolean): string {
  const f = FONTS[key].files;
  if (bold && italic && f.boldItalic) return f.boldItalic;
  if (bold && f.bold) return f.bold;
  if (italic && f.italic) return f.italic;
  return f.regular;
}

/** Effective style after falling back to faces that actually exist. */
export function effectiveStyle(key: FontKey, bold: boolean, italic: boolean) {
  if (hasFace(key, bold, italic)) return { bold, italic };
  return { bold: false, italic: false };
}

export function cssFontFamily(key: FontKey) {
  // The generic fallback only matters for glyphs the font lacks (e.g. emoji);
  // such text is rasterised at export so it still matches the preview.
  return `"${FONTS[key].css}", sans-serif`;
}

export function cssFontShorthand(key: FontKey, bold: boolean, italic: boolean, px: number) {
  const s = effectiveStyle(key, bold, italic);
  return `${s.italic ? "italic " : ""}${s.bold ? 700 : 400} ${px}px ${cssFontFamily(key)}`;
}

/** Waits until the browser has the font face loaded (so measurements are real). */
export async function ensureFontLoaded(key: FontKey, bold: boolean, italic: boolean) {
  if (typeof document === "undefined" || !document.fonts) return;
  try {
    await document.fonts.load(cssFontShorthand(key, bold, italic, 16), "Ag");
  } catch {
    /* ignore - measurement falls back to whatever is available */
  }
}

const bytesCache = new Map<string, Promise<ArrayBuffer>>();

export function loadFontBytes(url: string): Promise<ArrayBuffer> {
  let p = bytesCache.get(url);
  if (!p) {
    p = fetch(url).then((r) => {
      if (!r.ok) throw new Error(`Failed to load font ${url} (${r.status})`);
      return r.arrayBuffer();
    });
    p.catch(() => bytesCache.delete(url));
    bytesCache.set(url, p);
  }
  return p;
}

/**
 * Distance from the top of a CSS line box to the text baseline is
 * `lineHeight / 2 + k * fontSize`, where k = (ascent - descent) / 2 as the
 * browser computes it. We measure k with a zero-size inline-block (whose
 * bottom edge sits exactly on the baseline) instead of reading font tables,
 * because browsers pick different ascent/descent tables per platform.
 */
const baselineCache = new Map<string, number>();

export function baselineK(key: FontKey, bold: boolean, italic: boolean): number {
  const id = `${key}|${bold}|${italic}`;
  const cached = baselineCache.get(id);
  if (cached !== undefined) return cached;
  if (typeof document === "undefined") return 0.35;

  const size = 100;
  const lineHeight = 200;
  const box = document.createElement("div");
  box.style.cssText = `position:absolute;left:-10000px;top:0;visibility:hidden;white-space:pre;font:${cssFontShorthand(
    key,
    bold,
    italic,
    size
  )};line-height:${lineHeight}px;font-synthesis:none;`;
  const text = document.createElement("span");
  text.textContent = "Hg";
  const marker = document.createElement("span");
  marker.style.cssText = "display:inline-block;width:0;height:0;vertical-align:baseline;";
  box.append(text, marker);
  document.body.appendChild(box);
  const baseline = marker.getBoundingClientRect().top - box.getBoundingClientRect().top;
  box.remove();
  const k = (baseline - lineHeight / 2) / size;
  const value = Number.isFinite(k) && Math.abs(k) < 1 ? k : 0.35;
  // Only cache once the real face is loaded, otherwise we'd cache fallback metrics.
  if (document.fonts?.check(cssFontShorthand(key, bold, italic, 16))) baselineCache.set(id, value);
  return value;
}

/** Signature fonts for "type your signature". */
export const SIGNATURE_FONTS = [
  { css: "PE Sig GreatVibes", label: "Great Vibes", size: 1 },
  { css: "PE Sig Dancing", label: "Dancing Script", size: 0.9 },
  { css: "PE Sig Allura", label: "Allura", size: 1.05 },
  { css: "PE Sig Sacramento", label: "Sacramento", size: 1.1 },
  { css: "PE Sig Homemade", label: "Homemade Apple", size: 0.72 },
];
