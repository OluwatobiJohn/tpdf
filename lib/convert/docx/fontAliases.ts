import type { DocxFontInfo } from "./preprocess";

/**
 * Word documents name fonts (Calibri, Cambria, Times New Roman...) that often
 * aren't installed, especially on macOS/Linux. Browsers then fall back to a
 * default serif font, which changes widths, line breaks and pagination.
 *
 * For every font the document uses that isn't installed, we declare an
 * @font-face alias with the *same family name* pointing at a bundled,
 * metric-compatible substitute: Carlito = Calibri, Caladea = Cambria,
 * Liberation Sans/Serif/Mono = Arial/Times New Roman/Courier New. Text then
 * occupies exactly the space it does in Word.
 */

type Substitute = "carlito" | "caladea" | "sans" | "serif" | "mono" | "script";

const FILES: Record<Substitute, { regular: string; bold: string; italic: string; boldItalic: string }> = {
  carlito: {
    regular: "/fonts/carlito/Carlito-Regular.ttf",
    bold: "/fonts/carlito/Carlito-Bold.ttf",
    italic: "/fonts/carlito/Carlito-Italic.ttf",
    boldItalic: "/fonts/carlito/Carlito-BoldItalic.ttf",
  },
  caladea: {
    regular: "/fonts/caladea/Caladea-Regular.ttf",
    bold: "/fonts/caladea/Caladea-Bold.ttf",
    italic: "/fonts/caladea/Caladea-Italic.ttf",
    boldItalic: "/fonts/caladea/Caladea-BoldItalic.ttf",
  },
  sans: {
    regular: "/fonts/liberation/LiberationSans-Regular.ttf",
    bold: "/fonts/liberation/LiberationSans-Bold.ttf",
    italic: "/fonts/liberation/LiberationSans-Italic.ttf",
    boldItalic: "/fonts/liberation/LiberationSans-BoldItalic.ttf",
  },
  serif: {
    regular: "/fonts/liberation/LiberationSerif-Regular.ttf",
    bold: "/fonts/liberation/LiberationSerif-Bold.ttf",
    italic: "/fonts/liberation/LiberationSerif-Italic.ttf",
    boldItalic: "/fonts/liberation/LiberationSerif-BoldItalic.ttf",
  },
  mono: {
    regular: "/fonts/liberation/LiberationMono-Regular.ttf",
    bold: "/fonts/liberation/LiberationMono-Bold.ttf",
    italic: "/fonts/liberation/LiberationMono-Italic.ttf",
    boldItalic: "/fonts/liberation/LiberationMono-BoldItalic.ttf",
  },
  script: {
    regular: "/fonts/script/DancingScript-Variable.ttf",
    bold: "/fonts/script/DancingScript-Variable.ttf",
    italic: "/fonts/script/DancingScript-Variable.ttf",
    boldItalic: "/fonts/script/DancingScript-Variable.ttf",
  },
};

/** Fonts Word documents commonly reference even when absent from the font table. */
const COMMON_FONTS = ["Calibri", "Calibri Light", "Cambria", "Arial", "Times New Roman", "Courier New", "Aptos", "Aptos Display", "Symbol"];

function substituteFor(name: string, info?: DocxFontInfo): Substitute | null {
  const n = name.toLowerCase();
  if (/^(symbol|wingdings|webdings|marlett|zapf ?dingbats)/.test(n)) return null; // symbol fonts: no sensible substitute
  if (/calibri|carlito|candara|corbel/.test(n)) return "carlito";
  if (/cambria|caladea/.test(n)) return "caladea";
  if (/courier|consolas|lucida console|lucida sans typewriter|liberation mono|cousine|menlo|monaco|andale mono|source code|fira (code|mono)|jetbrains|\bmono\b/.test(n))
    return "mono";
  if (/times|liberation serif|tinos|georgia|garamond|book antiqua|palatino|baskerville|bodoni|century schoolbook|constantia|didot|minion|perpetua|rockwell|bookman|cochin|charter|\bserif\b/.test(n))
    return "serif";
  if (/script|brush|hand|vivaldi|edwardian|kunstler|freestyle|lucida handwriting|signature|dancing|great vibes/.test(n)) return "script";
  if (info?.pitch === "fixed" || info?.family === "modern") return "mono";
  if (info?.family === "roman") return "serif";
  if (info?.family === "script") return "script";
  return "sans";
}

let probeCtx: CanvasRenderingContext2D | null = null;
const installedCache = new Map<string, boolean>();

/** Classic width-probe: a font is installed if it changes the width of a test string vs. both generic fallbacks. */
export function isFontInstalled(name: string): boolean {
  const cached = installedCache.get(name);
  if (cached !== undefined) return cached;
  probeCtx ??= document.createElement("canvas").getContext("2d");
  if (!probeCtx) return false;
  const sample = "mmmmmmmmmmlli1WQ@#&ÀÉ";
  const quoted = `"${name.replace(/"/g, '\\"')}"`;
  let installed = false;
  for (const fallback of ["monospace", "serif", "sans-serif"]) {
    probeCtx.font = `72px ${fallback}`;
    const base = probeCtx.measureText(sample).width;
    probeCtx.font = `72px ${quoted}, ${fallback}`;
    if (Math.abs(probeCtx.measureText(sample).width - base) > 0.5) {
      installed = true;
      break;
    }
  }
  installedCache.set(name, installed);
  return installed;
}

function cssString(s: string) {
  return `"${s.replace(/\\/g, "\\\\").replace(/"/g, '\\"')}"`;
}

export interface FontAliasPlan {
  css: string;
  /** Families (as written in the document) that will be substituted. */
  substituted: { name: string; with: Substitute }[];
  /** CSS font shorthands to preload before layout. */
  preload: string[];
}

export function planFontAliases(fonts: DocxFontInfo[], themeFonts: string[], origin: string): FontAliasPlan {
  const byName = new Map<string, DocxFontInfo | undefined>();
  for (const f of fonts) byName.set(f.name, f);
  for (const n of [...themeFonts, ...COMMON_FONTS]) if (!byName.has(n)) byName.set(n, undefined);

  const rules: string[] = [];
  const substituted: FontAliasPlan["substituted"] = [];
  const preload: string[] = [];

  for (const [name, info] of byName) {
    if (info?.embedded) continue; // docx-preview loads the document's own embedded font
    if (isFontInstalled(name)) {
      preload.push(`16px ${cssString(name)}`, `bold 16px ${cssString(name)}`);
      continue;
    }
    const sub = substituteFor(name, info);
    if (!sub) continue;
    const files = FILES[sub];
    const faces: [string, string, string][] = [
      [files.regular, "400", "normal"],
      [files.bold, "700", "normal"],
      [files.italic, "400", "italic"],
      [files.boldItalic, "700", "italic"],
    ];
    for (const [file, weight, style] of faces) {
      rules.push(
        `@font-face{font-family:${cssString(name)};src:url(${new URL(file, origin).href}) format("truetype");font-weight:${weight};font-style:${style};font-display:block;}`
      );
    }
    substituted.push({ name, with: sub });
    preload.push(
      `16px ${cssString(name)}`,
      `bold 16px ${cssString(name)}`,
      `italic 16px ${cssString(name)}`,
      `italic bold 16px ${cssString(name)}`
    );
  }
  return { css: rules.join("\n"), substituted, preload };
}
