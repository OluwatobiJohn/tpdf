// Central place to configure pdf.js. Import from here, never from "pdfjs-dist" directly.
import * as pdfjsLib from "pdfjs-dist";
import type { PDFDocumentProxy, PDFPageProxy } from "pdfjs-dist";

// Served from /public/pdfjs (copied there by scripts/copy-pdf-worker.js on install).
// A same-origin worker avoids CDN blocks and version mismatches.
pdfjsLib.GlobalWorkerOptions.workerSrc = "/pdfjs/pdf.worker.min.js";

export default pdfjsLib;
export type { PDFDocumentProxy, PDFPageProxy };

export class PasswordRequiredError extends Error {
  constructor(public incorrect: boolean) {
    super(incorrect ? "Incorrect password" : "Password required");
  }
}

export interface OpenOptions {
  password?: string;
}

/**
 * Opens PDF bytes with safe defaults. pdf.js transfers (detaches) the buffer it
 * is given to its worker, so we always hand it a copy.
 */
export async function openPdf(bytes: ArrayBuffer, opts: OpenOptions = {}): Promise<PDFDocumentProxy> {
  const task = pdfjsLib.getDocument({
    data: new Uint8Array(bytes.slice(0)),
    password: opts.password,
    // Mitigates CVE-2024-4367 (arbitrary JS via crafted fonts) in pdf.js < 4.2.
    isEvalSupported: false,
    // Without these, CJK / many non-Latin PDFs render with missing text and
    // non-embedded standard fonts get substituted by whatever is installed.
    cMapUrl: "/pdfjs/cmaps/",
    cMapPacked: true,
    standardFontDataUrl: "/pdfjs/standard_fonts/",
    enableXfa: false,
  });
  try {
    return await task.promise;
  } catch (err: any) {
    if (err?.name === "PasswordException") {
      throw new PasswordRequiredError(err.code === pdfjsLib.PasswordResponses.INCORRECT_PASSWORD);
    }
    throw err;
  }
}

const docCache = new Map<string, Promise<PDFDocumentProxy>>();

/** Registers an already-opened document (so it isn't parsed twice). */
export function registerPdf(sourceId: string, doc: Promise<PDFDocumentProxy> | PDFDocumentProxy) {
  docCache.set(sourceId, Promise.resolve(doc));
}

export function getPdf(sourceId: string, bytes: () => ArrayBuffer, password?: string): Promise<PDFDocumentProxy> {
  let p = docCache.get(sourceId);
  if (!p) {
    p = openPdf(bytes(), { password });
    p.catch(() => docCache.delete(sourceId));
    docCache.set(sourceId, p);
  }
  return p;
}

export async function releaseAllPdfs() {
  const all = [...docCache.values()];
  docCache.clear();
  await Promise.allSettled(all.map(async (p) => (await p).destroy()));
}

export function isRenderCancelled(err: unknown) {
  return (err as any)?.name === "RenderingCancelledException";
}
