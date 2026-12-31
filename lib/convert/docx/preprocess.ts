import JSZip from "jszip";

/**
 * Prepares a .docx for the in-browser renderer (docx-preview):
 *
 *  - PAGE / NUMPAGES fields become placeholders, because docx-preview prints a
 *    field's cached result (so every page would say "Page 1") or drops it.
 *    The paginator fills in real numbers once pages are known.
 *  - Repeating table header rows (w:tblHeader) are tagged so the paginator can
 *    repeat them when a table is split across pages, like Word does.
 *  - Section breaks get explicit page breaks so each section starts on its
 *    own page with its own size/orientation (docx-preview gets this wrong).
 *  - Sections inherit the previous section's headers/footers, as in Word.
 *  - The font table and theme fonts are collected so missing fonts can be
 *    mapped to metric-compatible substitutes.
 */

const W = "http://schemas.openxmlformats.org/wordprocessingml/2006/main";
const A = "http://schemas.openxmlformats.org/drawingml/2006/main";

export const PAGE_TOKEN = "\uE000PAGE\uE001";
export const NUMPAGES_TOKEN = "\uE000NUMPAGES\uE001";
export const HEADER_ROW_MARK = "__pe_hdr_row";

export interface DocxFontInfo {
  name: string;
  family?: string; // roman | swiss | modern | script | decorative | auto
  pitch?: string; // fixed | variable
  embedded: boolean;
}

export interface PreprocessResult {
  blob: Blob;
  fonts: DocxFontInfo[];
  themeFonts: string[];
}

function wAttr(el: Element, name: string) {
  return el.getAttributeNS(W, name) ?? el.getAttribute(`w:${name}`);
}

function fieldToken(instr: string): string | null {
  const code = instr.trim().split(/\s+/)[0]?.toUpperCase();
  if (code === "PAGE") return PAGE_TOKEN;
  if (code === "NUMPAGES" || code === "SECTIONPAGES") return NUMPAGES_TOKEN;
  return null;
}

function makeRun(doc: XMLDocument, rPr: Element | null | undefined, text: string) {
  const r = doc.createElementNS(W, "w:r");
  if (rPr) r.appendChild(rPr.cloneNode(true));
  const t = doc.createElementNS(W, "w:t");
  t.setAttribute("xml:space", "preserve");
  t.textContent = text;
  r.appendChild(t);
  return r;
}

function directChildren(el: Element, localName: string) {
  return Array.from(el.childNodes).filter(
    (n): n is Element => n.nodeType === 1 && (n as Element).localName === localName
  );
}

/** Replaces PAGE/NUMPAGES fields with placeholder runs. Returns true if anything changed. */
function transformFields(doc: XMLDocument): boolean {
  let changed = false;

  for (const fld of Array.from(doc.getElementsByTagNameNS(W, "fldSimple"))) {
    const token = fieldToken(wAttr(fld, "instr") ?? "");
    if (!token || !fld.parentNode) continue;
    const firstRun = fld.getElementsByTagNameNS(W, "r")[0];
    const rPr = firstRun ? directChildren(firstRun, "rPr")[0] : null;
    fld.parentNode.replaceChild(makeRun(doc, rPr, token), fld);
    changed = true;
  }

  // Complex fields: <w:fldChar begin/> <w:instrText/> <w:fldChar separate/> result <w:fldChar end/>,
  // spread over one or more runs of a paragraph (or of a hyperlink inside it).
  const containers = [...Array.from(doc.getElementsByTagNameNS(W, "p")), ...Array.from(doc.getElementsByTagNameNS(W, "hyperlink"))];
  for (const container of containers) {
    const runs = directChildren(container, "r");
    if (!runs.some((r) => r.getElementsByTagNameNS(W, "fldChar").length)) continue;

    let depth = 0;
    let instr = "";
    let fieldRuns: Element[] = [];
    let resultRPr: Element | null = null;
    let beginRPr: Element | null = null;
    let inResult = false;

    for (const run of runs) {
      // A run that starts inside an open field belongs to it.
      if (depth > 0) fieldRuns.push(run);
      for (const child of Array.from(run.childNodes)) {
        if (child.nodeType !== 1) continue;
        const el = child as Element;
        if (el.localName === "fldChar") {
          const type = wAttr(el, "fldCharType");
          if (type === "begin") {
            depth++;
            if (depth === 1) {
              instr = "";
              fieldRuns = [run];
              inResult = false;
              resultRPr = null;
              beginRPr = directChildren(run, "rPr")[0] ?? null;
            }
          } else if (type === "separate" && depth === 1) {
            inResult = true;
          } else if (type === "end") {
            if (depth === 1) {
              const token = fieldToken(instr);
              if (token && fieldRuns.length) {
                const placeholder = makeRun(doc, resultRPr ?? beginRPr, token);
                container.insertBefore(placeholder, fieldRuns[0]);
                for (const r of fieldRuns) r.parentNode?.removeChild(r);
                changed = true;
              }
              fieldRuns = [];
            }
            depth = Math.max(0, depth - 1);
          }
        } else if (el.localName === "instrText" && depth === 1 && !inResult) {
          instr += el.textContent ?? "";
        } else if (el.localName === "t" && depth === 1 && inResult && !resultRPr) {
          resultRPr = directChildren(run, "rPr")[0] ?? null;
        }
      }
    }
  }
  return changed;
}

/** Tags header rows so they can be repeated on continuation pages. */
function tagHeaderRows(doc: XMLDocument): boolean {
  let changed = false;
  let id = 900000;
  for (const tr of Array.from(doc.getElementsByTagNameNS(W, "tr"))) {
    const trPr = directChildren(tr, "trPr")[0];
    const hdr = trPr && directChildren(trPr, "tblHeader")[0];
    if (!hdr) continue;
    const val = wAttr(hdr, "val");
    if (val === "0" || val === "false" || val === "off") continue;
    const p = tr.getElementsByTagNameNS(W, "p")[0];
    if (!p) continue;
    const bm = doc.createElementNS(W, "w:bookmarkStart");
    bm.setAttributeNS(W, "w:id", String(id++));
    bm.setAttributeNS(W, "w:name", HEADER_ROW_MARK);
    const pPr = directChildren(p, "pPr")[0];
    if (pPr && pPr.nextSibling) p.insertBefore(bm, pPr.nextSibling);
    else if (pPr) p.appendChild(bm);
    else p.insertBefore(bm, p.firstChild);
    changed = true;
  }
  return changed;
}

function pageSizeKey(sectPr: Element) {
  const sz = directChildren(sectPr, "pgSz")[0];
  return sz ? `${wAttr(sz, "w")}x${wAttr(sz, "h")}` : "";
}

/**
 * Word starts every section on a new page unless it is "continuous" (and even
 * then when the paper size changes). docx-preview only breaks between sections
 * when the size changes, and one section too late, so a landscape appendix
 * ends up glued to the previous portrait page. An explicit page break at the
 * end of each section's last paragraph gives it the right page boundaries.
 */
function fixSectionBreaks(doc: XMLDocument): boolean {
  const body = doc.getElementsByTagNameNS(W, "body")[0];
  if (!body) return false;
  const ends: { p: Element | null; sectPr: Element }[] = [];
  for (const sectPr of Array.from(body.getElementsByTagNameNS(W, "sectPr"))) {
    const parent = sectPr.parentNode as Element | null;
    if (parent === body) ends.push({ p: null, sectPr });
    else if (parent?.localName === "pPr" && (parent.parentNode as Element | null)?.localName === "p") {
      ends.push({ p: parent.parentNode as Element, sectPr });
    }
  }
  let changed = false;
  for (let i = 0; i < ends.length - 1; i++) {
    const { p, sectPr } = ends[i];
    if (!p) continue;
    const next = ends[i + 1].sectPr;
    const typeEl = directChildren(next, "type")[0];
    const type = (typeEl && wAttr(typeEl, "val")) || "nextPage";
    if ((type === "continuous" || type === "nextColumn") && pageSizeKey(sectPr) === pageSizeKey(next)) continue;
    const lastRun = directChildren(p, "r").pop();
    const brs = lastRun ? Array.from(lastRun.getElementsByTagNameNS(W, "br")) : [];
    if (brs.some((b) => wAttr(b, "type") === "page")) continue;
    const r = doc.createElementNS(W, "w:r");
    const br = doc.createElementNS(W, "w:br");
    br.setAttributeNS(W, "w:type", "page");
    r.appendChild(br);
    p.appendChild(r);
    changed = true;
  }
  return changed;
}

/**
 * A section without its own header/footer of a given type uses the previous
 * section's (ECMA-376 17.10.5). docx-preview doesn't inherit them, so later
 * sections would lose their headers and page numbers; copy the references.
 */
function inheritHeaderFooters(doc: XMLDocument): boolean {
  const body = doc.getElementsByTagNameNS(W, "body")[0];
  if (!body) return false;
  const sections = Array.from(body.getElementsByTagNameNS(W, "sectPr")).filter((el) => {
    const parent = el.parentNode as Element | null;
    return parent === body || parent?.localName === "pPr";
  });
  const last = new Map<string, Element>();
  let changed = false;
  for (const sectPr of sections) {
    for (const kind of ["headerReference", "footerReference"]) {
      const own = directChildren(sectPr, kind);
      const types = new Set(own.map((r) => wAttr(r, "type") || "default"));
      for (const type of ["default", "first", "even"]) {
        const key = `${kind}:${type}`;
        if (types.has(type)) continue;
        const prev = last.get(key);
        if (!prev) continue;
        const firstOther = Array.from(sectPr.childNodes).find(
          (n) => n.nodeType === 1 && !/^(header|footer)Reference$/.test((n as Element).localName)
        );
        sectPr.insertBefore(prev.cloneNode(true), firstOther ?? null);
        changed = true;
      }
      for (const r of directChildren(sectPr, kind)) last.set(`${kind}:${wAttr(r, "type") || "default"}`, r);
    }
  }
  return changed;
}

function parseFontTable(xml: string | null): DocxFontInfo[] {
  if (!xml) return [];
  const doc = new DOMParser().parseFromString(xml, "application/xml");
  return Array.from(doc.getElementsByTagNameNS(W, "font")).map((f) => {
    const family = directChildren(f, "family")[0];
    const pitch = directChildren(f, "pitch")[0];
    const embedded = ["embedRegular", "embedBold", "embedItalic", "embedBoldItalic"].some((n) => directChildren(f, n).length > 0);
    return {
      name: wAttr(f, "name") ?? "",
      family: family ? wAttr(family, "val") ?? undefined : undefined,
      pitch: pitch ? wAttr(pitch, "val") ?? undefined : undefined,
      embedded,
    };
  }).filter((f) => f.name);
}

function parseThemeFonts(xml: string | null): string[] {
  if (!xml) return [];
  const doc = new DOMParser().parseFromString(xml, "application/xml");
  const out: string[] = [];
  for (const tag of ["majorFont", "minorFont"]) {
    const el = doc.getElementsByTagNameNS(A, tag)[0];
    const latin = el && directChildren(el, "latin")[0];
    const face = latin?.getAttribute("typeface");
    if (face) out.push(face);
  }
  return out;
}

export async function preprocessDocx(bytes: ArrayBuffer): Promise<PreprocessResult> {
  const zip = await JSZip.loadAsync(bytes);
  const serializer = new XMLSerializer();

  const parts = Object.keys(zip.files).filter((p) => /^word\/(document|header\d*|footer\d*)\.xml$/i.test(p));
  for (const path of parts) {
    const file = zip.file(path);
    if (!file) continue;
    const xml = await file.async("string");
    const doc = new DOMParser().parseFromString(xml, "application/xml");
    if (doc.getElementsByTagName("parsererror").length) continue;
    const a = transformFields(doc);
    const isBody = /document\.xml$/i.test(path);
    const b = isBody ? tagHeaderRows(doc) : false;
    const c = isBody ? fixSectionBreaks(doc) : false;
    const d = isBody ? inheritHeaderFooters(doc) : false;
    if (a || b || c || d) zip.file(path, serializer.serializeToString(doc));
  }

  const fontTable = await zip.file("word/fontTable.xml")?.async("string");
  const themePath = Object.keys(zip.files).find((p) => /^word\/theme\/theme\d*\.xml$/i.test(p));
  const theme = themePath ? await zip.file(themePath)?.async("string") : null;

  return {
    blob: await zip.generateAsync({ type: "blob", mimeType: "application/vnd.openxmlformats-officedocument.wordprocessingml.document" }),
    fonts: parseFontTable(fontTable ?? null),
    themeFonts: parseThemeFonts(theme ?? null),
  };
}
