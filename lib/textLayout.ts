import type { TextElement } from "@/types";
import { baselineK, cssFontFamily, effectiveStyle, ensureFontLoaded } from "@/lib/fonts";
import { TEXT_PAD_X, TEXT_PAD_Y } from "@/lib/elements";

export interface TextLayout {
  /** Visual lines (soft wraps resolved), trailing whitespace removed. */
  lines: string[];
  /** Line box height in points. */
  lineHeight: number;
  /** Distance from the top of a line box to its baseline, in points. */
  baseline: number;
}

/** Measurement resolution (CSS px per point) for line-break detection. */
const MEASURE = 4;

/**
 * CSS used for text boxes everywhere (overlay textarea, measuring mirror,
 * raster fallback). Keeping one definition guarantees identical wrapping.
 */
export function textBoxStyle(el: TextElement, pxPerPt: number): Record<string, string | number> {
  const s = effectiveStyle(el.font, el.bold, el.italic);
  return {
    // Longhands only: the `font` shorthand would reset font-kerning and
    // font-variant-ligatures to their defaults, overriding .pe-text. The PDF
    // is drawn without kerning or ligatures, so the preview must be too.
    fontFamily: cssFontFamily(el.font),
    fontSize: `${el.fontSize * pxPerPt}px`,
    fontWeight: s.bold ? "700" : "400",
    fontStyle: s.italic ? "italic" : "normal",
    fontKerning: "none",
    fontVariantLigatures: "none",
    fontFeatureSettings: '"kern" 0, "liga" 0, "clig" 0',
    fontSynthesis: "none",
    letterSpacing: "0px",
    lineHeight: String(el.lineHeight),
    color: el.color,
    textAlign: el.align,
    textDecorationLine: el.underline ? "underline" : "none",
    textUnderlineOffset: "auto",
    whiteSpace: el.autoWidth ? "pre" : "pre-wrap",
    overflowWrap: el.autoWidth ? "normal" : "break-word",
    wordBreak: "normal",
    padding: `${TEXT_PAD_Y * pxPerPt}px ${TEXT_PAD_X * pxPerPt}px`,
    boxSizing: "border-box",
  };
}

function applyStyle(node: HTMLElement, style: Record<string, string | number>) {
  for (const [k, v] of Object.entries(style)) (node.style as any)[k] = typeof v === "number" ? `${v}px` : v;
}

export async function layoutText(el: TextElement): Promise<TextLayout> {
  const s = effectiveStyle(el.font, el.bold, el.italic);
  await ensureFontLoaded(el.font, s.bold, s.italic);
  const lineHeight = el.fontSize * el.lineHeight;
  const baseline = lineHeight / 2 + baselineK(el.font, s.bold, s.italic) * el.fontSize;
  const hardLines = el.text.replace(/\r\n?/g, "\n").split("\n");

  if (el.autoWidth || typeof document === "undefined") {
    // `white-space: pre` keeps trailing spaces in the line width (they affect
    // centre/right alignment), so they are kept here too.
    return { lines: hardLines, lineHeight, baseline };
  }

  // Let the browser wrap the text exactly like the on-screen textarea does,
  // then read back where each visual line starts.
  const div = document.createElement("div");
  div.className = "pe-text";
  applyStyle(div, textBoxStyle(el, MEASURE));
  div.style.position = "absolute";
  div.style.left = "-100000px";
  div.style.top = "0";
  div.style.visibility = "hidden";
  div.style.width = `${el.width * MEASURE}px`;
  document.body.appendChild(div);

  const lines: string[] = [];
  const range = document.createRange();
  try {
    for (const hard of hardLines) {
      if (hard.length === 0) {
        lines.push("");
        continue;
      }
      div.textContent = hard;
      const node = div.firstChild as Text;
      let start = 0;
      let lastTop: number | null = null;
      const tolerance = (lineHeight * MEASURE) / 2;
      for (let i = 0; i < hard.length; i++) {
        range.setStart(node, i);
        range.setEnd(node, i + 1);
        const rects = range.getClientRects();
        if (rects.length === 0) continue;
        const top = rects[rects.length - 1].top;
        if (lastTop !== null && top - lastTop > tolerance && i > start) {
          lines.push(hard.slice(start, i).replace(/\s+$/, ""));
          start = i;
        }
        lastTop = top;
      }
      lines.push(hard.slice(start).replace(/\s+$/, ""));
    }
  } finally {
    div.remove();
    range.detach?.();
  }
  return { lines, lineHeight, baseline };
}

/**
 * Renders a text element to a PNG (used at export when the text contains
 * characters the embedded font can't represent, e.g. emoji or CJK).
 */
export async function rasterizeTextElement(el: TextElement): Promise<string> {
  const { domToPng } = await import("modern-screenshot");
  const s = effectiveStyle(el.font, el.bold, el.italic);
  await ensureFontLoaded(el.font, s.bold, s.italic);
  const F = 4;
  const div = document.createElement("div");
  div.className = "pe-text";
  applyStyle(div, textBoxStyle(el, F));
  div.style.position = "fixed";
  div.style.left = "-100000px";
  div.style.top = "0";
  div.style.width = `${el.width * F}px`;
  div.style.height = `${el.height * F}px`;
  div.style.overflow = "hidden";
  if (el.background) div.style.background = el.background;
  div.textContent = el.text;
  document.body.appendChild(div);
  try {
    return await domToPng(div, { width: el.width * F, height: el.height * F, scale: 1 });
  } finally {
    div.remove();
  }
}
