/**
 * docx-preview draws list numbers with CSS counters in `::before`
 * (`content: counter(docx-num-3-0) "."`). The page rasteriser snapshots
 * cloned nodes inside an SVG, where counter state is lost, so "1." came out
 * as ".". This evaluates the counters the way the browser does and pins each
 * marker's text as a literal string before pagination and rasterisation.
 */

type Counters = Map<string, number>;

function parseCounterList(value: string, defaultValue: number): [string, number][] {
  if (!value || value === "none") return [];
  const out: [string, number][] = [];
  const tokens = value.trim().split(/\s+/);
  for (let i = 0; i < tokens.length; i++) {
    const name = tokens[i];
    if (/^-?\d+$/.test(name)) continue;
    const next = tokens[i + 1];
    if (next !== undefined && /^-?\d+$/.test(next)) {
      out.push([name, parseInt(next, 10)]);
      i++;
    } else {
      out.push([name, defaultValue]);
    }
  }
  return out;
}

function applyCounters(cs: CSSStyleDeclaration, values: Counters) {
  // CSS Lists 3: resets first, then increments, then sets.
  for (const [n, v] of parseCounterList(cs.counterReset, 0)) values.set(n, v);
  for (const [n, v] of parseCounterList(cs.counterIncrement, 1)) values.set(n, (values.get(n) ?? 0) + v);
  for (const [n, v] of parseCounterList(cs.counterSet, 0)) values.set(n, v);
}

function roman(n: number): string {
  if (n <= 0 || n >= 4000) return String(n);
  const map: [number, string][] = [
    [1000, "m"], [900, "cm"], [500, "d"], [400, "cd"], [100, "c"], [90, "xc"],
    [50, "l"], [40, "xl"], [10, "x"], [9, "ix"], [5, "v"], [4, "iv"], [1, "i"],
  ];
  let out = "";
  for (const [v, s] of map) {
    while (n >= v) {
      out += s;
      n -= v;
    }
  }
  return out;
}

/** Word's letter numbering: a..z, then aa, bb, ... */
function letters(n: number): string {
  if (n <= 0) return String(n);
  const ch = String.fromCharCode(97 + ((n - 1) % 26));
  return ch.repeat(Math.floor((n - 1) / 26) + 1);
}

const DIGIT_BASES: Record<string, number> = {
  devanagari: 0x966,
  thai: 0xe50,
  "arabic-indic": 0x660,
  bengali: 0x9e6,
};

function formatCounter(n: number, style: string): string {
  switch (style) {
    case "none":
      return "";
    case "disc":
      return "•";
    case "circle":
      return "◦";
    case "square":
      return "▪";
    case "decimal-leading-zero":
      return n >= 0 && n < 10 ? `0${n}` : String(n);
    case "lower-alpha":
    case "lower-latin":
      return letters(n);
    case "upper-alpha":
    case "upper-latin":
      return letters(n).toUpperCase();
    case "lower-roman":
      return roman(n);
    case "upper-roman":
      return roman(n).toUpperCase();
    case "lower-greek":
      return n >= 1 && n <= 24 ? String.fromCharCode(0x3b1 + n - 1 + (n > 17 ? 1 : 0)) : String(n);
    default: {
      const base = DIGIT_BASES[style];
      if (base) return String(n).replace(/\d/g, (d) => String.fromCharCode(base + Number(d)));
      return String(n);
    }
  }
}

/** Evaluates a computed `content` value. Returns null if it can't be handled. */
function evaluateContent(content: string, values: Counters, el: Element): string | null {
  let out = "";
  let i = 0;
  const s = content;
  while (i < s.length) {
    const ch = s[i];
    if (ch === " " || ch === "\t" || ch === "\n") {
      i++;
      continue;
    }
    if (ch === '"' || ch === "'") {
      const quote = ch;
      i++;
      while (i < s.length && s[i] !== quote) {
        if (s[i] === "\\") {
          i++;
          const hex = /^[0-9a-fA-F]{1,6}/.exec(s.slice(i));
          if (hex) {
            out += String.fromCodePoint(parseInt(hex[0], 16));
            i += hex[0].length;
            if (s[i] === " ") i++; // a single space terminates a hex escape
          } else if (i < s.length) {
            out += s[i++];
          }
        } else {
          out += s[i++];
        }
      }
      i++; // closing quote
      continue;
    }
    const fn = /^(counters?|attr)\(([^)]*)\)/.exec(s.slice(i));
    if (fn) {
      const args = fn[2].split(",").map((a) => a.trim());
      if (fn[1] === "attr") {
        out += el.getAttribute(args[0]) ?? "";
      } else if (fn[1] === "counter") {
        out += formatCounter(values.get(args[0]) ?? 0, args[1] || "decimal");
      } else {
        // counters(name, "sep", style): docx-preview's counters are flat.
        out += formatCounter(values.get(args[0]) ?? 0, args[2] || "decimal");
      }
      i += fn[0].length;
      continue;
    }
    const word = /^[a-z-]+/i.exec(s.slice(i));
    if (word) {
      if (!/^(none|normal|open-quote|close-quote|no-open-quote|no-close-quote)$/.test(word[0])) return null;
      i += word[0].length;
      continue;
    }
    return null;
  }
  return out;
}

function cssString(text: string) {
  let out = '"';
  for (const ch of text) {
    const code = ch.codePointAt(0)!;
    if (ch === '"' || ch === "\\") out += "\\" + ch;
    else if (code < 0x20 || code === 0x7f) out += `\\${code.toString(16)} `;
    else out += ch;
  }
  return out + '"';
}

export function freezeListMarkers(root: HTMLElement): number {
  const doc = root.ownerDocument;
  const view = doc.defaultView!;
  const values: Counters = new Map();
  // Counters are reset on :root by docx-preview.
  applyCounters(view.getComputedStyle(doc.documentElement), values);
  if (doc.body) applyCounters(view.getComputedStyle(doc.body), values);

  const rules: string[] = [];
  const candidates = root.querySelectorAll<HTMLElement>('[class*="-num-"]');
  let n = 0;
  for (const el of Array.from(candidates)) {
    applyCounters(view.getComputedStyle(el), values);
    const before = view.getComputedStyle(el, "::before");
    applyCounters(before, values);
    const content = before.content;
    if (!content || content === "none" || content === "normal" || !/counters?\(/.test(content)) continue;
    const text = evaluateContent(content, values, el);
    if (text === null) continue;
    const id = String(n++);
    el.setAttribute("data-pe-marker", id);
    rules.push(`[data-pe-marker="${id}"]::before{content:${cssString(text)} !important;}`);
  }
  if (rules.length) {
    const style = doc.createElement("style");
    style.setAttribute("data-pe", "markers");
    style.textContent = rules.join("\n");
    // Before the pagination CSS so continuation paragraphs can still hide markers.
    doc.head.insertBefore(style, doc.head.firstChild);
  }
  return rules.length;
}
