import type { EditorPage, SourceDoc, SourceOrigin } from "@/types";
import { newId } from "@/lib/elements";
import { PasswordRequiredError, openPdf, registerPdf } from "@/lib/pdfjs";
import { imageFileToPdf } from "./imageToPdf";

export type FileKind = "pdf" | "docx" | "office" | "image" | "unknown";

const OFFICE_EXT = ["doc", "docm", "dotx", "dot", "odt", "ott", "rtf", "txt", "pptx", "ppt", "odp", "xlsx", "xls", "ods", "csv"];
const IMAGE_EXT = ["png", "jpg", "jpeg", "webp", "gif", "bmp", "avif"];

export const ACCEPT = [".pdf", ".docx", ...OFFICE_EXT.map((e) => `.${e}`), ...IMAGE_EXT.map((e) => `.${e}`), "image/*", "application/pdf"].join(",");

export function fileKind(file: File): FileKind {
  const ext = (file.name.split(".").pop() ?? "").toLowerCase();
  if (ext === "pdf" || file.type === "application/pdf") return "pdf";
  if (ext === "docx") return "docx";
  if (OFFICE_EXT.includes(ext)) return "office";
  if (IMAGE_EXT.includes(ext) || file.type.startsWith("image/")) return "image";
  return "unknown";
}

export type DocxEngine = "auto" | "server" | "browser";

export interface ServerStatus {
  available: boolean;
  engine: "gotenberg" | "libreoffice" | null;
  formats: string[];
}

let statusPromise: Promise<ServerStatus> | null = null;

export function getServerStatus(refresh = false): Promise<ServerStatus> {
  if (!statusPromise || refresh) {
    statusPromise = fetch("/api/convert", { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : { available: false, engine: null, formats: [] }))
      .catch(() => ({ available: false, engine: null, formats: [] }));
  }
  return statusPromise;
}

async function convertOnServer(file: File): Promise<ArrayBuffer> {
  const form = new FormData();
  form.append("file", file);
  const res = await fetch("/api/convert", { method: "POST", body: form });
  if (!res.ok) {
    const body = await res.json().catch(() => ({}));
    throw new Error(body.error || `Conversion failed (${res.status}).`);
  }
  return res.arrayBuffer();
}

export interface PrepareOptions {
  docxEngine: DocxEngine;
  onProgress?: (stage: string, fraction?: number) => void;
  /** Asked when a PDF is password-protected. Return null to cancel. */
  requestPassword?: (fileName: string, incorrect: boolean) => Promise<string | null>;
}

export interface Prepared {
  sources: SourceDoc[];
  pages: EditorPage[];
  notes: string[];
}

function engineLabel(engine: string | null) {
  return engine === "gotenberg" ? "Gotenberg (LibreOffice)" : "LibreOffice";
}

/** Turns one uploaded file into PDF bytes plus a note about how it was produced. */
async function toPdfBytes(file: File, opts: PrepareOptions): Promise<{ bytes: ArrayBuffer; origin: SourceOrigin; note?: string }> {
  const kind = fileKind(file);
  if (kind === "pdf") return { bytes: await file.arrayBuffer(), origin: "pdf" };
  if (kind === "image") {
    opts.onProgress?.(`Converting ${file.name}…`, 0.3);
    return { bytes: await imageFileToPdf(file), origin: "image" };
  }
  if (kind === "docx" || kind === "office") {
    const status = await getServerStatus();
    const useServer = kind === "office" || opts.docxEngine === "server" || (opts.docxEngine === "auto" && status.available);
    if (useServer && status.available) {
      try {
        opts.onProgress?.(`Converting ${file.name} with ${engineLabel(status.engine)}…`, 0.2);
        const bytes = await convertOnServer(file);
        return { bytes, origin: "server", note: `Converted with ${engineLabel(status.engine)}.` };
      } catch (err) {
        if (kind === "office") throw err;
        console.warn("Server conversion failed; using the in-browser renderer.", err);
      }
    } else if (kind === "office") {
      throw new Error(
        `.${file.name.split(".").pop()} files need LibreOffice on the server. Install it (e.g. "brew install --cask libreoffice") or set GOTENBERG_URL, then try again. .docx files work without it.`
      );
    } else if (opts.docxEngine === "server") {
      throw new Error("No server converter is available. Install LibreOffice or set GOTENBERG_URL, or choose the browser renderer.");
    }
    const { renderDocxToPdf } = await import("./docx/renderDocx");
    const result = await renderDocxToPdf(await file.arrayBuffer(), opts.onProgress);
    const subs = result.substitutedFonts.filter((s) => !/^symbol$/i.test(s.name));
    const note =
      subs.length > 0
        ? `Converted in your browser. Fonts not installed on this device were replaced with metric-compatible equivalents (${subs
            .slice(0, 3)
            .map((s) => s.name)
            .join(", ")}${subs.length > 3 ? "…" : ""}).`
        : "Converted in your browser.";
    return { bytes: result.pdf.slice().buffer as ArrayBuffer, origin: "docx-browser", note };
  }
  throw new Error(`"${file.name}" isn't a supported file. Use PDF, Word, or an image.`);
}

export async function prepareFiles(files: File[], opts: PrepareOptions): Promise<Prepared> {
  const sources: SourceDoc[] = [];
  const pages: EditorPage[] = [];
  const notes: string[] = [];

  for (const file of files) {
    const { bytes, origin, note } = await toPdfBytes(file, opts);
    if (note) notes.push(files.length > 1 ? `${file.name}: ${note}` : note);

    let password: string | undefined;
    let pdf;
    for (let attempt = 0; ; attempt++) {
      try {
        opts.onProgress?.(`Opening ${file.name}…`, 0.95);
        pdf = await openPdf(bytes, { password });
        break;
      } catch (err) {
        if (err instanceof PasswordRequiredError && opts.requestPassword && attempt < 5) {
          const pw = await opts.requestPassword(file.name, err.incorrect);
          if (pw === null) throw new Error(`"${file.name}" is password-protected.`);
          password = pw;
          continue;
        }
        if (err instanceof PasswordRequiredError) throw new Error(`"${file.name}" is password-protected.`);
        throw new Error(`Couldn't open "${file.name}". It may be damaged or not a valid PDF.`);
      }
    }

    const source: SourceDoc = { id: newId(), name: file.name, bytes, origin, numPages: pdf.numPages, password };
    registerPdf(source.id, pdf);
    sources.push(source);

    for (let i = 1; i <= pdf.numPages; i++) {
      const page = await pdf.getPage(i);
      pages.push({
        id: newId(),
        sourceId: source.id,
        sourceIndex: i - 1,
        view: [page.view[0], page.view[1], page.view[2], page.view[3]],
        baseRotation: page.rotate || 0,
        rotation: 0,
      });
    }
  }
  return { sources, pages, notes };
}

/**
 * Re-opens sources restored from autosave (passwords are not stored, so
 * protected files ask for theirs again). Returns the sources that opened.
 */
export async function reopenSources(
  sources: SourceDoc[],
  requestPassword: (fileName: string, incorrect: boolean) => Promise<string | null>
): Promise<SourceDoc[]> {
  const opened: SourceDoc[] = [];
  for (const source of sources) {
    let password: string | undefined;
    for (let attempt = 0; attempt < 6; attempt++) {
      try {
        const pdf = await openPdf(source.bytes, { password });
        registerPdf(source.id, pdf);
        opened.push({ ...source, password });
        break;
      } catch (err) {
        if (err instanceof PasswordRequiredError && attempt < 5) {
          const pw = await requestPassword(source.name, err.incorrect);
          if (pw === null) break;
          password = pw;
          continue;
        }
        break;
      }
    }
  }
  return opened;
}
