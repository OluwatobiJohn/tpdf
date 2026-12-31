import { execFile } from "node:child_process";
import { constants } from "node:fs";
import { access, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";

/**
 * Server-side office -> PDF conversion with a real layout engine.
 *
 * Engines, in order of preference:
 *   1. Gotenberg (https://gotenberg.dev) when GOTENBERG_URL is set, e.g.
 *        docker run --rm -p 3001:3000 gotenberg/gotenberg:8
 *        GOTENBERG_URL=http://localhost:3001
 *   2. A local LibreOffice install (auto-detected, or LIBREOFFICE_PATH), e.g.
 *        macOS:  brew install --cask libreoffice
 *        Debian: apt-get install -y libreoffice-writer-nogui fonts-crosextra-carlito fonts-crosextra-caladea
 *
 * When neither is available the browser falls back to its built-in renderer
 * (lib/convert/docx), which works for .docx only.
 */

export const OFFICE_EXTENSIONS = [
  "docx", "doc", "docm", "dotx", "dot", "odt", "ott", "rtf", "txt",
  "pptx", "ppt", "odp", "xlsx", "xls", "ods", "csv",
];

export type EngineName = "gotenberg" | "libreoffice";

export interface ConverterStatus {
  available: boolean;
  engine: EngineName | null;
  formats: string[];
}

export class ConverterUnavailableError extends Error {
  constructor() {
    super("No document converter is configured (install LibreOffice or set GOTENBERG_URL).");
  }
}

const CANDIDATES: Record<string, string[]> = {
  darwin: [
    "/Applications/LibreOffice.app/Contents/MacOS/soffice",
    "/opt/homebrew/bin/soffice",
    "/usr/local/bin/soffice",
  ],
  win32: [
    "C:\\Program Files\\LibreOffice\\program\\soffice.exe",
    "C:\\Program Files (x86)\\LibreOffice\\program\\soffice.exe",
  ],
  linux: [
    "/usr/bin/soffice",
    "/usr/bin/libreoffice",
    "/usr/local/bin/soffice",
    "/opt/libreoffice/program/soffice",
    "/snap/bin/libreoffice",
  ],
};

async function isExecutable(p: string) {
  try {
    await access(p, process.platform === "win32" ? constants.F_OK : constants.X_OK);
    return true;
  } catch {
    return false;
  }
}

let cachedBinary: { value: string | null; at: number } | null = null;

/** Finds soffice; re-checks every 30s so installing LibreOffice doesn't need a restart. */
export async function findLibreOffice(): Promise<string | null> {
  if (cachedBinary && Date.now() - cachedBinary.at < 30_000) return cachedBinary.value;
  const explicit = process.env.LIBREOFFICE_PATH || process.env.SOFFICE_PATH;
  const candidates = [
    ...(explicit ? [explicit] : []),
    ...(CANDIDATES[process.platform] ?? CANDIDATES.linux),
    ...(process.env.PATH ?? "")
      .split(path.delimiter)
      .filter(Boolean)
      .flatMap((dir) =>
        process.platform === "win32"
          ? [path.join(dir, "soffice.exe")]
          : [path.join(dir, "soffice"), path.join(dir, "libreoffice")]
      ),
  ];
  let found: string | null = null;
  for (const c of candidates) {
    if (await isExecutable(c)) {
      found = c;
      break;
    }
  }
  cachedBinary = { value: found, at: Date.now() };
  return found;
}

export async function getConverterStatus(): Promise<ConverterStatus> {
  if (process.env.GOTENBERG_URL) return { available: true, engine: "gotenberg", formats: OFFICE_EXTENSIONS };
  const bin = await findLibreOffice();
  return { available: !!bin, engine: bin ? "libreoffice" : null, formats: bin ? OFFICE_EXTENSIONS : [] };
}

// LibreOffice can't run two conversions against one profile, so jobs are serialized.
let queue: Promise<unknown> = Promise.resolve();
function enqueue<T>(job: () => Promise<T>): Promise<T> {
  const run = queue.then(job, job);
  queue = run.catch(() => undefined);
  return run;
}

function runProcess(bin: string, args: string[], timeoutMs: number): Promise<void> {
  return new Promise((resolve, reject) => {
    execFile(bin, args, { timeout: timeoutMs, killSignal: "SIGKILL", maxBuffer: 10 * 1024 * 1024 }, (err, _stdout, stderr) => {
      if (err) {
        const reason = (err as any).killed ? `timed out after ${Math.round(timeoutMs / 1000)}s` : stderr?.toString().trim() || err.message;
        reject(new Error(`LibreOffice conversion failed: ${reason}`));
      } else {
        resolve();
      }
    });
  });
}

async function convertWithLibreOffice(input: Buffer, ext: string): Promise<Buffer> {
  const bin = await findLibreOffice();
  if (!bin) throw new ConverterUnavailableError();
  return enqueue(async () => {
    const dir = await mkdtemp(path.join(os.tmpdir(), "pe-convert-"));
    // A dedicated profile keeps us independent of (and from colliding with) a desktop LibreOffice.
    const profile = pathToFileURL(path.join(os.tmpdir(), "pe-libreoffice-profile")).href;
    try {
      const inputPath = path.join(dir, `input.${ext}`);
      await writeFile(inputPath, input);
      await runProcess(
        bin,
        [
          "--headless",
          "--norestore",
          "--nolockcheck",
          "--nodefault",
          "--nofirststartwizard",
          `-env:UserInstallation=${profile}`,
          "--convert-to",
          "pdf",
          "--outdir",
          dir,
          inputPath,
        ],
        120_000
      );
      return await readFile(path.join(dir, "input.pdf"));
    } finally {
      await rm(dir, { recursive: true, force: true }).catch(() => undefined);
    }
  });
}

async function convertWithGotenberg(input: Buffer, ext: string): Promise<Buffer> {
  const base = (process.env.GOTENBERG_URL ?? "").replace(/\/+$/, "");
  const form = new FormData();
  form.append("files", new Blob([new Uint8Array(input)]), `document.${ext}`);
  const res = await fetch(`${base}/forms/libreoffice/convert`, {
    method: "POST",
    body: form,
    signal: AbortSignal.timeout(120_000),
  });
  if (!res.ok) {
    const detail = await res.text().catch(() => "");
    throw new Error(`Gotenberg conversion failed (${res.status})${detail ? `: ${detail.slice(0, 200)}` : ""}`);
  }
  return Buffer.from(await res.arrayBuffer());
}

export async function convertOfficeToPdf(input: Buffer, ext: string): Promise<{ pdf: Buffer; engine: EngineName }> {
  const status = await getConverterStatus();
  if (!status.available || !status.engine) throw new ConverterUnavailableError();
  const pdf = status.engine === "gotenberg" ? await convertWithGotenberg(input, ext) : await convertWithLibreOffice(input, ext);
  if (pdf.subarray(0, 5).toString("latin1") !== "%PDF-") throw new Error("The converter did not return a PDF.");
  return { pdf, engine: status.engine };
}
