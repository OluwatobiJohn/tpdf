import { HEADER_ROW_MARK, NUMPAGES_TOKEN, PAGE_TOKEN } from "./preprocess";

/**
 * docx-preview lays every Word section out as one <section> that simply grows
 * when its content is longer than a page (it only breaks at explicit page
 * breaks and at Word's own "last rendered page break" markers). This module
 * splits overflowing sections into real pages the way Word would:
 *
 *  - between blocks, keeping headings with the paragraph that follows them;
 *  - inside paragraphs at line boundaries, with widow/orphan control;
 *  - inside tables between rows, repeating header rows on the next page;
 *  - header and footer are repeated on every new page.
 */

const CONT_CLASS = "pe-cont";
const EPS = 0.5;

export const PAGINATION_CSS = `
.${CONT_CLASS}::before { content: none !important; display: none !important; }
`;

function pageHeightOf(section: HTMLElement): number {
  const v = parseFloat(section.ownerDocument.defaultView!.getComputedStyle(section).minHeight);
  return Number.isFinite(v) && v > 50 ? v : 0;
}

function isHeading(el: Element) {
  return el.tagName === "P" && /(^|[\s_])(docx_)?(heading|title|subtitle)/i.test(el.className);
}

function hasVisibleContent(el: Element) {
  if ((el.textContent ?? "").replace(/[\s\u200b\uE000-\uF8FF]/g, "").length > 0) return true;
  return !!el.querySelector("img,svg,table,canvas,object,iframe,hr,video");
}

/** Groups a paragraph's line fragments into visual lines (top/bottom in client coords). */
function lineBoxes(p: HTMLElement): { top: number; bottom: number }[] {
  const range = p.ownerDocument.createRange();
  range.selectNodeContents(p);
  const rects = Array.from(range.getClientRects())
    .filter((r) => r.height > 0)
    .sort((a, b) => a.top - b.top);
  const lines: { top: number; bottom: number }[] = [];
  for (const r of rects) {
    const last = lines[lines.length - 1];
    const overlap = last ? Math.min(last.bottom, r.bottom) - Math.max(last.top, r.top) : 0;
    if (last && overlap > Math.min(r.height, last.bottom - last.top) * 0.5) {
      last.top = Math.min(last.top, r.top);
      last.bottom = Math.max(last.bottom, r.bottom);
    } else {
      lines.push({ top: r.top, bottom: r.bottom });
    }
  }
  return lines;
}

function charTop(doc: Document, node: Text, i: number): number | null {
  const r = doc.createRange();
  r.setStart(node, i);
  r.setEnd(node, i + 1);
  const rects = r.getClientRects();
  return rects.length ? rects[rects.length - 1].top : null;
}

/** Finds the DOM position where the line starting at `splitTop` begins. */
function findSplitPoint(p: HTMLElement, splitTop: number, tolerance: number): { node: Node; offset: number } | null {
  const doc = p.ownerDocument;
  const threshold = splitTop - tolerance;
  const walker = doc.createTreeWalker(p, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT);
  let n: Node | null = walker.nextNode();
  while (n) {
    if (n.nodeType === Node.ELEMENT_NODE) {
      const el = n as Element;
      if (/^(IMG|SVG|svg|CANVAS|OBJECT)$/.test(el.tagName)) {
        if (el.getBoundingClientRect().top >= threshold) return { node: el.parentNode!, offset: Array.prototype.indexOf.call(el.parentNode!.childNodes, el) };
      }
    } else {
      const text = n as Text;
      const len = text.data.length;
      if (len > 0) {
        const lastTop = charTop(doc, text, len - 1);
        if (lastTop !== null && lastTop >= threshold) {
          for (let i = 0; i < len; i++) {
            if (/\s/.test(text.data[i])) continue;
            const t = charTop(doc, text, i);
            if (t !== null && t >= threshold) return { node: text, offset: i };
          }
        }
      }
    }
    n = walker.nextNode();
  }
  return null;
}

function splitParagraph(p: HTMLElement, limit: number): HTMLElement | null {
  const lines = lineBoxes(p);
  // Word's default widow/orphan control: at least two lines on each side, so
  // paragraphs shorter than four lines move to the next page as a whole.
  if (lines.length < 4) return null;
  let keep = 0;
  while (keep < lines.length && lines[keep].bottom <= limit + EPS) keep++;
  if (keep >= lines.length) return null;
  if (lines.length - keep < 2) keep = lines.length - 2;
  if (keep < 2) return null;

  const splitLine = lines[keep];
  const pos = findSplitPoint(p, splitLine.top, (splitLine.bottom - splitLine.top) * 0.35);
  if (!pos) return null;

  const doc = p.ownerDocument;
  const range = doc.createRange();
  range.setStart(pos.node, pos.offset);
  range.setEnd(p, p.childNodes.length);
  const frag = range.extractContents();
  const p2 = p.cloneNode(false) as HTMLElement;
  p2.removeAttribute("id");
  p2.appendChild(frag);
  // The continuation is not a new list item / first line.
  p2.classList.add(CONT_CLASS);
  p2.style.textIndent = "0";
  p2.style.marginTop = "0";
  p2.style.counterIncrement = "none";
  p2.style.counterReset = "none";
  const view = doc.defaultView!;
  if (view.getComputedStyle(p).textAlign === "justify") p.style.textAlignLast = "justify";
  p.after(p2);
  return p2;
}

function splitTable(table: HTMLTableElement, limit: number): HTMLTableElement | null {
  const rows = Array.from(table.rows);
  if (rows.length < 2) return null;
  const headerRows: HTMLTableRowElement[] = [];
  for (const r of rows) {
    if (r.querySelector(`[id="${HEADER_ROW_MARK}"]`)) headerRows.push(r);
    else break;
  }
  let k = 0;
  while (k < rows.length && rows[k].getBoundingClientRect().bottom <= limit + EPS) k++;
  // Never split inside a vertically merged cell.
  for (let changed = true; changed; ) {
    changed = false;
    for (let ri = 0; ri < k; ri++) {
      for (const cell of Array.from(rows[ri].cells)) {
        if (cell.rowSpan > 1 && ri + cell.rowSpan > k) {
          k = ri;
          changed = true;
        }
      }
    }
  }
  if (k <= headerRows.length || k >= rows.length) return null;

  const t2 = table.cloneNode(false) as HTMLTableElement;
  t2.removeAttribute("id");
  const colgroup = Array.from(table.children).find((c) => c.tagName === "COLGROUP");
  if (colgroup) t2.appendChild(colgroup.cloneNode(true));
  const parentClones = new Map<Node, Node>();
  const target = (row: HTMLTableRowElement) => {
    const parent = row.parentNode!;
    if (parent === table) return t2;
    let clone = parentClones.get(parent);
    if (!clone) {
      clone = parent.cloneNode(false);
      t2.appendChild(clone);
      parentClones.set(parent, clone);
    }
    return clone;
  };
  for (const h of headerRows) target(h).appendChild(h.cloneNode(true));
  for (const r of rows.slice(k)) target(r).appendChild(r);
  table.after(t2);
  return t2;
}

/** Splits one overflowing page; returns the new page that holds the overflow, or null. */
function splitSection(section: HTMLElement): HTMLElement | null {
  const pageH = pageHeightOf(section);
  if (!pageH) return null;
  const sRect = section.getBoundingClientRect();
  if (sRect.height <= pageH + 1) return null;

  const kids = Array.from(section.children) as HTMLElement[];
  const articles = kids.filter((k) => k.tagName === "ARTICLE");
  if (!articles.length) return null;
  const lastArticle = articles[articles.length - 1];
  const bottomStack = kids.slice(kids.indexOf(lastArticle) + 1);
  const view = section.ownerDocument.defaultView!;
  const padBottom = parseFloat(view.getComputedStyle(section).paddingBottom) || 0;
  const stackTop = bottomStack.length ? Math.min(...bottomStack.map((e) => e.getBoundingClientRect().top)) : Infinity;
  const reserved = Math.max(padBottom, Number.isFinite(stackTop) ? sRect.bottom - stackTop : 0);
  const limit = sRect.top + pageH - reserved;

  let target: { art: HTMLElement; el: HTMLElement } | null = null;
  outer: for (const art of articles) {
    for (const child of Array.from(art.children) as HTMLElement[]) {
      if (child.getBoundingClientRect().bottom > limit + EPS) {
        target = { art, el: child };
        break outer;
      }
    }
  }
  if (!target) return null;

  const { art, el } = target;
  const isFirstOnPage = art === articles[0] && el === art.firstElementChild;
  let moveFrom: Element | null = null;

  const top = el.getBoundingClientRect().top;
  let part: HTMLElement | null = null;
  if (top < limit - 4) {
    if (el.tagName === "TABLE") part = splitTable(el as HTMLTableElement, limit);
    else if (el.tagName === "P") part = splitParagraph(el, limit);
  }
  if (part) {
    moveFrom = part;
  } else if (isFirstOnPage) {
    // Taller than a whole page and unsplittable: leave it, move what follows.
    moveFrom = el.nextElementSibling;
  } else {
    moveFrom = el;
    // Keep headings with the content that follows them.
    let prev = el.previousElementSibling;
    while (prev && isHeading(prev) && !(art === articles[0] && prev === art.firstElementChild)) {
      moveFrom = prev;
      prev = prev.previousElementSibling;
    }
  }

  const laterArticles = articles.slice(articles.indexOf(art) + 1);
  if (!moveFrom && laterArticles.length === 0) return null;

  const next = section.cloneNode(false) as HTMLElement;
  next.style.height = "";
  const header = kids.find((k) => k.tagName === "HEADER");
  if (header) next.appendChild(header.cloneNode(true));
  if (moveFrom) {
    const newArt = art.cloneNode(false) as HTMLElement;
    let n: Node | null = moveFrom;
    while (n) {
      const following: Node | null = n.nextSibling;
      newArt.appendChild(n);
      n = following;
    }
    next.appendChild(newArt);
    const first = newArt.firstElementChild as HTMLElement | null;
    if (first && first.tagName === "P") first.style.marginTop = "0";
  }
  for (const a of laterArticles) next.appendChild(a);
  const footer = kids.find((k) => k.tagName === "FOOTER");
  if (footer) next.appendChild(footer.cloneNode(true));
  return next;
}

function fillPageNumbers(pages: HTMLElement[]) {
  const total = String(pages.length);
  pages.forEach((page, i) => {
    const walker = page.ownerDocument.createTreeWalker(page, NodeFilter.SHOW_TEXT);
    const nodes: Text[] = [];
    for (let n = walker.nextNode(); n; n = walker.nextNode()) nodes.push(n as Text);
    for (const t of nodes) {
      if (t.data.includes("\uE000")) t.data = t.data.split(PAGE_TOKEN).join(String(i + 1)).split(NUMPAGES_TOKEN).join(total);
    }
  });
}

export function paginate(container: HTMLElement): HTMLElement[] {
  let sections = Array.from(container.children).filter((c): c is HTMLElement => c.tagName === "SECTION");

  // Word's page-break markers sometimes leave a page with nothing but an empty paragraph.
  if (sections.length > 1) {
    for (const s of sections) {
      const articles = Array.from(s.children).filter((c) => c.tagName === "ARTICLE");
      if (!articles.some(hasVisibleContent)) s.remove();
    }
    sections = Array.from(container.children).filter((c): c is HTMLElement => c.tagName === "SECTION");
  }

  const pages: HTMLElement[] = [];
  for (const section of sections) {
    let current: HTMLElement | null = section;
    for (let guard = 0; current && guard < 2000; guard++) {
      pages.push(current);
      const next = splitSection(current);
      if (!next) break;
      current.after(next);
      current = next;
    }
  }
  fillPageNumbers(pages);
  return pages;
}
