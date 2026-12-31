"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useEditorStore } from "@/lib/store";
import { ACCEPT, getServerStatus, prepareFiles, reopenSources, type DocxEngine, type ServerStatus } from "@/lib/convert";
import { clearSession, loadSession, loadSessionSummary, type SavedSessionSummary } from "@/lib/persist";
import { askPassword } from "@/lib/dialogs";
import { toast } from "@/lib/toast";
import { IconFile, IconSpinner } from "@/components/icons";

const ENGINE_KEY = "pe.docxEngine";

function relativeTime(ts: number) {
  const s = Math.max(0, (Date.now() - ts) / 1000);
  if (s < 60) return "just now";
  if (s < 3600) return `${Math.round(s / 60)} min ago`;
  if (s < 86400) return `${Math.round(s / 3600)} h ago`;
  return new Date(ts).toLocaleDateString();
}

function documentName(files: File[]) {
  if (files.length === 1) return files[0].name;
  const base = files[0].name.replace(/\.[^.]+$/, "");
  return `${base} (merged).pdf`;
}

export default function UploadDropzone() {
  const loadDocument = useEditorStore((s) => s.loadDocument);
  const inputRef = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [stage, setStage] = useState<{ text: string; fraction?: number } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [dragging, setDragging] = useState(false);
  const dragDepth = useRef(0);
  const [engine, setEngine] = useState<DocxEngine>("auto");
  const [status, setStatus] = useState<ServerStatus | null>(null);
  const [saved, setSaved] = useState<SavedSessionSummary | null>(null);

  useEffect(() => {
    try {
      const e = localStorage.getItem(ENGINE_KEY) as DocxEngine | null;
      if (e === "auto" || e === "server" || e === "browser") setEngine(e);
    } catch {
      /* ignore */
    }
    getServerStatus(true).then(setStatus);
    loadSessionSummary().then(setSaved);
  }, []);

  const chooseEngine = (e: DocxEngine) => {
    setEngine(e);
    try {
      localStorage.setItem(ENGINE_KEY, e);
    } catch {
      /* ignore */
    }
  };

  const handleFiles = useCallback(
    async (list: File[]) => {
      if (busy || list.length === 0) return;
      setError(null);
      setBusy(true);
      setStage({ text: list.length > 1 ? `Preparing ${list.length} files…` : `Opening ${list[0].name}…`, fraction: 0.05 });
      try {
        const prepared = await prepareFiles(list, {
          docxEngine: engine,
          requestPassword: askPassword,
          onProgress: (text, fraction) => setStage({ text, fraction }),
        });
        await clearSession();
        const note = prepared.notes.join(" ");
        loadDocument({ fileName: documentName(list), note: note || undefined }, prepared.sources, prepared.pages);
        if (note) toast.info(note, 6500);
      } catch (err) {
        console.error(err);
        setError(err instanceof Error ? err.message : "Couldn't open this file. Please try again.");
      } finally {
        setBusy(false);
        setStage(null);
      }
    },
    [busy, engine, loadDocument]
  );

  // Paste a file from the clipboard.
  useEffect(() => {
    const onPaste = (e: ClipboardEvent) => {
      const files = [...(e.clipboardData?.files ?? [])];
      if (files.length) {
        e.preventDefault();
        handleFiles(files);
      }
    };
    window.addEventListener("paste", onPaste);
    return () => window.removeEventListener("paste", onPaste);
  }, [handleFiles]);

  const resume = async () => {
    setBusy(true);
    setError(null);
    setStage({ text: "Restoring your last session…", fraction: 0.4 });
    try {
      const session = await loadSession();
      if (!session) throw new Error("The saved session couldn't be restored.");
      const sources = await reopenSources(session.sources, askPassword);
      const ok = new Set(sources.map((s) => s.id));
      const pages = session.pages.filter((p) => !p.sourceId || ok.has(p.sourceId));
      if (pages.length === 0) throw new Error("The saved session couldn't be restored.");
      const pageIds = new Set(pages.map((p) => p.id));
      loadDocument(
        session.doc,
        sources,
        pages,
        session.elements.filter((e) => pageIds.has(e.pageId))
      );
      // Restored edits have not been downloaded yet.
      if (session.elements.length > 0) useEditorStore.setState({ savedRevision: -1 });
    } catch (err) {
      setError(err instanceof Error ? err.message : "The saved session couldn't be restored.");
      setSaved(null);
    } finally {
      setBusy(false);
      setStage(null);
    }
  };

  const serverLine =
    status === null
      ? "Checking for a document converter…"
      : status.available
        ? `${status.engine === "gotenberg" ? "Gotenberg" : "LibreOffice"} is available: Word files convert with exact layout.`
        : "No LibreOffice on the server: Word files are rendered in your browser with matching fonts.";

  return (
    <main className="min-h-dvh bg-[#f7f8fa] px-3 py-6 text-[#0f172a] sm:px-5 sm:py-10">
      <div className="mx-auto flex min-h-[calc(100dvh-48px)] w-full max-w-[960px] flex-col justify-center sm:min-h-[calc(100dvh-80px)]">
        <div className="mb-8 text-center sm:mb-10">
          <div className="mx-auto mb-5 flex h-12 w-12 items-center justify-center rounded-xl border border-[#dbeafe] bg-white text-[#2563eb] shadow-[0_2px_8px_rgba(15,23,42,0.05)]">
            <svg width="25" height="25" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg">
              <path d="M14 2H6C4.895 2 4 2.895 4 4V20C4 21.105 4.895 22 6 22H18C19.105 22 20 21.105 20 20V8L14 2Z" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
              <path d="M14 2V8H20" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
              <path d="M8 13H16M8 17H13" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
            </svg>
          </div>
          <h1 className="m-0 text-[27px] font-[650] leading-[1.2] tracking-[-0.5px] text-[#0f172a] sm:text-[38px] sm:tracking-[-0.8px]">
            Edit your documents with ease
          </h1>
          <p className="mx-auto mt-3.5 max-w-[600px] text-sm leading-[1.6] text-[#64748b] sm:text-base sm:leading-[1.7]">
            Upload a PDF, Word document or image to add text, dates and signatures, edit existing text, and rearrange pages. Make your changes and download when you&apos;re done.
          </p>
        </div>

        {saved && !busy && (
          <div className="mb-4 flex flex-col gap-3 rounded-[14px] border border-[#dbeafe] bg-white p-4 shadow-[0_4px_16px_rgba(15,23,42,0.04)] sm:flex-row sm:items-center sm:justify-between">
            <div className="flex min-w-0 items-center gap-3">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-[#eff6ff] text-[#2563eb]">
                <IconFile size={20} />
              </div>
              <div className="min-w-0">
                <div className="truncate text-[14px] font-semibold text-[#0f172a]">Continue editing {saved.fileName}</div>
                <div className="text-[12px] text-[#64748b]">
                  {saved.pageCount} page{saved.pageCount === 1 ? "" : "s"} · {saved.elementCount} edit{saved.elementCount === 1 ? "" : "s"} · saved {relativeTime(saved.savedAt)} on this device
                </div>
              </div>
            </div>
            <div className="flex shrink-0 gap-2">
              <button
                type="button"
                onClick={async () => {
                  await clearSession();
                  setSaved(null);
                }}
                className="h-9 rounded-lg border border-[#e2e8f0] px-3.5 text-[13px] font-medium text-[#475569] hover:bg-[#f8fafc]"
              >
                Discard
              </button>
              <button type="button" onClick={resume} className="h-9 rounded-lg bg-[#2563eb] px-4 text-[13px] font-semibold text-white hover:bg-[#1d4ed8]">
                Continue
              </button>
            </div>
          </div>
        )}

        <section
          className="rounded-[14px] border border-[#e2e8f0] bg-white p-3.5 shadow-[0_8px_30px_rgba(15,23,42,0.06)] sm:rounded-[18px] sm:p-8"
          onDragEnter={(e) => {
            if (![...e.dataTransfer.types].includes("Files")) return;
            e.preventDefault();
            dragDepth.current++;
            setDragging(true);
          }}
          onDragOver={(e) => {
            if (![...e.dataTransfer.types].includes("Files")) return;
            e.preventDefault();
            e.dataTransfer.dropEffect = "copy";
          }}
          onDragLeave={() => {
            dragDepth.current = Math.max(0, dragDepth.current - 1);
            if (dragDepth.current === 0) setDragging(false);
          }}
          onDrop={(e) => {
            e.preventDefault();
            dragDepth.current = 0;
            setDragging(false);
            handleFiles([...e.dataTransfer.files]);
          }}
        >
          <button
            type="button"
            className={`group flex min-h-[250px] w-full flex-col items-center justify-center rounded-[13px] border-2 border-dashed p-8 text-center font-[inherit] text-inherit transition-[border-color,background-color,box-shadow] duration-[180ms] ease-out focus-visible:border-[#2563eb] focus-visible:shadow-[0_0_0_4px_rgba(37,99,235,0.1)] focus-visible:outline-none disabled:cursor-not-allowed sm:min-h-[270px] sm:p-8 md:min-h-[300px] md:p-10 ${
              dragging ? "border-[#2563eb] bg-[#eff6ff] shadow-[0_0_0_4px_rgba(37,99,235,0.1)]" : "border-[#d7dee8] bg-[#fafbfc] hover:border-[#93c5fd] hover:bg-[#f8fbff]"
            }`}
            disabled={busy}
            onClick={() => inputRef.current?.click()}
          >
            {busy && stage ? (
              <div className="flex w-full max-w-[360px] flex-col items-center">
                <div className="mb-5 flex h-14 w-14 items-center justify-center rounded-full bg-[#eff6ff] text-[#2563eb]">
                  <IconSpinner size={26} />
                </div>
                <h2 className="m-0 text-base font-semibold leading-[1.4] text-[#0f172a]">Preparing your document</h2>
                <p className="mt-[7px] max-w-full truncate text-sm text-[#64748b]">{stage.text}</p>
                <div className="mt-5 h-1.5 w-full overflow-hidden rounded-full bg-[#e2e8f0]">
                  <div
                    className="h-full rounded-full bg-[#2563eb] transition-[width] duration-300 ease-out"
                    style={{ width: `${Math.round(Math.min(1, Math.max(0.04, stage.fraction ?? 0.3)) * 100)}%` }}
                  />
                </div>
              </div>
            ) : (
              <>
                <div className="mb-5 flex h-14 w-14 items-center justify-center rounded-full bg-[#eff6ff] text-[#2563eb] transition-[background-color,transform] duration-[180ms] ease-out group-hover:-translate-y-0.5 group-hover:bg-[#dbeafe]">
                  <svg width="26" height="26" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg">
                    <path d="M12 16V4" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
                    <path d="M8 8L12 4L16 8" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
                    <path d="M5 13V19C5 20.105 5.895 21 7 21H17C18.105 21 19 20.105 19 19V13" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
                  </svg>
                </div>
                <h2 className="m-0 text-base font-semibold leading-[1.4] text-[#0f172a]">
                  {dragging ? "Drop to open" : "Choose files or drag and drop"}
                </h2>
                <p className="mt-[7px] text-sm text-[#64748b]">PDF, Word (DOCX) or images · select several to merge them</p>
                <span className="mt-[22px] inline-flex items-center justify-center gap-2 rounded-lg bg-[#2563eb] px-[18px] py-2.5 text-sm font-semibold text-white shadow-[0_2px_5px_rgba(37,99,235,0.2)] transition-[background-color,box-shadow,transform] duration-[180ms] ease-out group-hover:bg-[#1d4ed8] group-hover:shadow-[0_4px_10px_rgba(37,99,235,0.25)]">
                  <svg width="17" height="17" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg">
                    <path d="M12 3V15" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
                    <path d="M8 11L12 15L16 11" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
                    <path d="M5 21H19" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
                  </svg>
                  Choose files
                </span>
              </>
            )}
          </button>
          <input
            ref={inputRef}
            type="file"
            multiple
            accept={ACCEPT}
            disabled={busy}
            className="hidden"
            onChange={(e) => {
              const files = [...(e.target.files ?? [])];
              e.target.value = "";
              handleFiles(files);
            }}
          />

          <div className="flex flex-col items-start gap-4 border-b border-[#eef2f6] py-5 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex flex-wrap items-center gap-2 text-[13px] text-[#64748b]">
              <span className="mr-[3px] font-medium text-[#475569]">Supported formats</span>
              {["PDF", "DOCX", ...(status?.available ? ["DOC", "ODT", "RTF", "PPTX", "XLSX"] : []), "PNG", "JPG"].map((f) => (
                <span key={f} className="rounded-[5px] border border-[#e2e8f0] bg-white px-[7px] py-1 text-[11px] font-bold tracking-[0.3px] text-[#475569]">
                  {f}
                </span>
              ))}
            </div>
            <label className="flex items-center gap-2 text-[13px] text-[#475569]">
              <span className="font-medium">Word conversion</span>
              <select
                value={engine}
                onChange={(e) => chooseEngine(e.target.value as DocxEngine)}
                disabled={busy}
                className="h-8 rounded-md border border-[#e2e8f0] bg-white px-2 text-[13px] text-[#0f172a] outline-none focus:border-[#93c5fd]"
              >
                <option value="auto">Automatic</option>
                <option value="server" disabled={status !== null && !status.available}>
                  LibreOffice (exact)
                </option>
                <option value="browser">In my browser</option>
              </select>
            </label>
          </div>

          <div className="flex items-start gap-[7px] border-b border-[#eef2f6] py-3.5 text-[12px] leading-[1.5] text-[#64748b]">
            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" className="mt-[1px] shrink-0" xmlns="http://www.w3.org/2000/svg">
              <path d="M12 22C17.523 22 22 17.523 22 12C22 6.477 17.523 2 12 2C6.477 2 2 6.477 2 12C2 17.523 6.477 22 12 22Z" stroke="currentColor" strokeWidth="1.7" />
              <path d="M12 16V12" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" />
              <path d="M12 8H12.01" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
            </svg>
            <span>
              {serverLine} Your files stay in this browser
              {status?.available ? " (Word files are sent to your own server only to convert them)" : ""}.
            </span>
          </div>

          <div className="grid grid-cols-1 gap-[18px] pt-6 sm:grid-cols-3 sm:gap-6">
            <div className="flex items-start gap-3">
              <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-[#f1f5f9] text-[#475569]">
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none">
                  <path d="M4 4H20V20H4V4Z" stroke="currentColor" strokeWidth="1.7" />
                  <path d="M8 9H16M8 13H16M8 17H13" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" />
                </svg>
              </div>
              <div className="flex flex-col gap-1">
                <strong className="text-[13px] font-semibold leading-[1.4] text-[#0f172a]">Faithful Word import</strong>
                <span className="text-xs leading-[1.5] text-[#64748b]">Fonts, colours, tables, headers and page layout are kept</span>
              </div>
            </div>
            <div className="flex items-start gap-3">
              <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-[#f1f5f9] text-[#475569]">
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none">
                  <path d="M4 20L8.5 18.5L19 8C20.105 6.895 20.105 5.105 19 4C17.895 2.895 16.105 2.895 15 4L4.5 14.5L4 20Z" stroke="currentColor" strokeWidth="1.7" strokeLinejoin="round" />
                  <path d="M13.5 5.5L18.5 10.5" stroke="currentColor" strokeWidth="1.7" />
                </svg>
              </div>
              <div className="flex flex-col gap-1">
                <strong className="text-[13px] font-semibold leading-[1.4] text-[#0f172a]">What you see is what you get</strong>
                <span className="text-xs leading-[1.5] text-[#64748b]">Sharp preview that matches the downloaded PDF</span>
              </div>
            </div>
            <div className="flex items-start gap-3">
              <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-[#f1f5f9] text-[#475569]">
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none">
                  <path d="M12 3L20 6V11C20 16.2 16.7 20.4 12 21C7.3 20.4 4 16.2 4 11V6L12 3Z" stroke="currentColor" strokeWidth="1.7" strokeLinejoin="round" />
                  <path d="M8.5 12L11 14.5L15.5 10" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" />
                </svg>
              </div>
              <div className="flex flex-col gap-1">
                <strong className="text-[13px] font-semibold leading-[1.4] text-[#0f172a]">Private & autosaved</strong>
                <span className="text-xs leading-[1.5] text-[#64748b]">Edits are saved on this device as you work</span>
              </div>
            </div>
          </div>

          {error && (
            <div className="mt-5 flex items-start gap-2.5 rounded-lg border border-[#fecaca] bg-[#fef2f2] p-3.5 text-[13px] text-[#b91c1c]" role="alert">
              <svg className="mt-0.5 shrink-0" width="17" height="17" viewBox="0 0 24 24" fill="none">
                <circle cx="12" cy="12" r="9" stroke="currentColor" strokeWidth="1.8" />
                <path d="M12 8V12" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
                <path d="M12 16H12.01" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
              </svg>
              <span>{error}</span>
            </div>
          )}
        </section>

        <p className="mt-[22px] text-center text-xs text-[#94a3b8]">No account required · you can also paste a file with Ctrl/⌘+V</p>
      </div>
    </main>
  );
}
