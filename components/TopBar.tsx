"use client";

import { useEffect, useRef, useState } from "react";
import { useShallow } from "zustand/react/shallow";
import { hasUnsavedChanges, useEditorStore } from "@/lib/store";
import { scaleToZoomPercent, zoomPercentToScale } from "@/lib/geometry";
import { setFitMode, zoomBy, zoomTo } from "@/lib/viewerController";
import { exportPdf } from "@/lib/exportPdf";
import { prepareFiles } from "@/lib/convert";
import { editedFileName, openBytesInNewTab, saveBytes } from "@/lib/download";
import { releaseAllPdfs } from "@/lib/pdfjs";
import { clearSession } from "@/lib/persist";
import { askPassword, confirmDialog } from "@/lib/dialogs";
import { toast } from "@/lib/toast";
import {
  IconChevronDown,
  IconDownload,
  IconFile,
  IconFilePlus,
  IconInfo,
  IconKeyboard,
  IconMinus,
  IconPlus,
  IconPrinter,
  IconRedo,
  IconSidebar,
  IconSpinner,
  IconUndo,
  IconX,
} from "@/components/icons";

const ZOOM_PRESETS = [50, 75, 100, 125, 150, 200, 300, 400];

function useDismiss(open: boolean, close: () => void, ref: React.RefObject<HTMLElement>) {
  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) close();
    };
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && close();
    window.addEventListener("mousedown", onDown);
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("mousedown", onDown);
      window.removeEventListener("keydown", onKey);
    };
  }, [open, close, ref]);
}

function IconButton({ title, onClick, disabled, children, active }: { title: string; onClick: () => void; disabled?: boolean; children: React.ReactNode; active?: boolean }) {
  return (
    <button
      type="button"
      title={title}
      aria-label={title}
      onClick={onClick}
      disabled={disabled}
      className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-[#475467] transition-colors enabled:hover:bg-[#f2f4f7] enabled:hover:text-[#101828] disabled:opacity-35 ${active ? "bg-[#f2f4f7] text-[#101828]" : ""}`}
    >
      {children}
    </button>
  );
}

function ZoomControl() {
  const { scale, zoomMode } = useEditorStore(useShallow((s) => ({ scale: s.scale, zoomMode: s.zoomMode })));
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useDismiss(open, () => setOpen(false), ref);
  const percent = scaleToZoomPercent(scale);
  const item = "flex w-full items-center justify-between rounded-md px-2.5 py-1.5 text-left text-[13px] text-[#344054] hover:bg-[#f2f4f7]";
  return (
    <div className="flex items-center rounded-lg border border-[#e4e7ec] bg-white" ref={ref}>
      <IconButton title="Zoom out (⌘−)" onClick={() => zoomBy(1 / 1.2)}>
        <IconMinus size={16} />
      </IconButton>
      <div className="relative">
        <button
          type="button"
          onClick={() => setOpen((o) => !o)}
          className="flex h-8 min-w-[64px] items-center justify-center gap-0.5 px-1 text-[13px] font-medium tabular-nums text-[#344054] hover:bg-[#f9fafb]"
          title="Zoom"
        >
          {percent}%
          <IconChevronDown size={13} />
        </button>
        {open && (
          <div className="absolute left-1/2 top-[calc(100%+6px)] z-50 w-44 -translate-x-1/2 rounded-xl border border-[#e4e7ec] bg-white p-1 shadow-[0_12px_32px_-8px_rgba(15,23,42,0.25)]">
            <button type="button" className={item} onClick={() => (setFitMode("fit-width"), setOpen(false))}>
              Fit width {zoomMode === "fit-width" && <span className="text-[#2563eb]">✓</span>}
            </button>
            <button type="button" className={item} onClick={() => (setFitMode("fit-page"), setOpen(false))}>
              Fit page {zoomMode === "fit-page" && <span className="text-[#2563eb]">✓</span>}
            </button>
            <div className="my-1 h-px bg-[#eaecf0]" />
            {ZOOM_PRESETS.map((p) => (
              <button key={p} type="button" className={item} onClick={() => (zoomTo(zoomPercentToScale(p)), setOpen(false))}>
                {p}% {zoomMode === "custom" && percent === p && <span className="text-[#2563eb]">✓</span>}
              </button>
            ))}
          </div>
        )}
      </div>
      <IconButton title="Zoom in (⌘+)" onClick={() => zoomBy(1.2)}>
        <IconPlus size={16} />
      </IconButton>
    </div>
  );
}

function PageJump() {
  const { current, count, requestScrollToPage } = useEditorStore(
    useShallow((s) => ({ current: s.currentPage, count: s.pages.length, requestScrollToPage: s.requestScrollToPage }))
  );
  const [value, setValue] = useState(String(current + 1));
  const [focused, setFocused] = useState(false);
  useEffect(() => {
    if (!focused) setValue(String(current + 1));
  }, [current, focused]);
  const go = () => {
    const n = Math.round(Number(value));
    if (Number.isFinite(n) && n >= 1 && n <= count) requestScrollToPage(n - 1);
    else setValue(String(current + 1));
  };
  return (
    <div className="hidden items-center gap-1.5 text-[13px] text-[#475467] sm:flex">
      <input
        value={value}
        onChange={(e) => setValue(e.target.value.replace(/[^\d]/g, ""))}
        onFocus={(e) => {
          setFocused(true);
          e.target.select();
        }}
        onBlur={() => {
          setFocused(false);
          go();
        }}
        onKeyDown={(e) => {
          if (e.key === "Enter") (e.target as HTMLInputElement).blur();
        }}
        className="h-8 w-11 rounded-lg border border-[#e4e7ec] text-center tabular-nums text-[#101828] outline-none focus:border-[#2563eb] focus:ring-2 focus:ring-[#2563eb]/20"
        aria-label="Page number"
      />
      <span className="tabular-nums">/ {count}</span>
    </div>
  );
}

const SHORTCUTS: [string, string][] = [
  ["V", "Select tool"],
  ["T", "Add text"],
  ["E", "Edit existing text"],
  ["D", "Date"],
  ["K / X", "Check / cross mark"],
  ["W / H", "Whiteout / highlight"],
  ["R / O", "Rectangle / ellipse"],
  ["P", "Draw"],
  ["Esc", "Deselect, back to Select"],
  ["Delete", "Remove selected item"],
  ["Arrows", "Nudge (Shift: 10pt)"],
  ["⌘Z / ⇧⌘Z", "Undo / redo"],
  ["⌘D", "Duplicate"],
  ["⌘C / ⌘V", "Copy / paste item"],
  ["⌘B / I / U", "Bold / italic / underline"],
  ["⌘+ / ⌘− / ⌘0", "Zoom in / out / fit width"],
  ["⌘ + scroll", "Zoom around the pointer"],
  ["⌘S", "Download PDF"],
];

function ShortcutsButton() {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useDismiss(open, () => setOpen(false), ref);
  return (
    <div className="relative hidden lg:block" ref={ref}>
      <IconButton title="Keyboard shortcuts" onClick={() => setOpen((o) => !o)} active={open}>
        <IconKeyboard size={17} />
      </IconButton>
      {open && (
        <div className="absolute right-0 top-[calc(100%+6px)] z-50 w-72 rounded-xl border border-[#e4e7ec] bg-white p-3 shadow-[0_12px_32px_-8px_rgba(15,23,42,0.25)]">
          <div className="mb-2 text-[12px] font-semibold uppercase tracking-wide text-[#667085]">Keyboard shortcuts</div>
          <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1.5 text-[12.5px]">
            {SHORTCUTS.map(([k, v]) => (
              <div key={k} className="contents">
                <dt>
                  <kbd className="rounded border border-[#e4e7ec] bg-[#f9fafb] px-1.5 py-0.5 font-mono text-[11px] text-[#344054]">{k}</kbd>
                </dt>
                <dd className="text-[#475467]">{v}</dd>
              </div>
            ))}
          </dl>
        </div>
      )}
    </div>
  );
}

function FileName() {
  const { doc, setDocInfo } = useEditorStore(useShallow((s) => ({ doc: s.doc, setDocInfo: s.setDocInfo })));
  const [editing, setEditing] = useState(false);
  const [value, setValue] = useState("");
  if (!doc) return null;
  const output = editedFileName(doc.fileName, doc.outputName);
  const shown = output.replace(/\.pdf$/i, "");
  return (
    <div className="flex min-w-0 items-center gap-2">
      <div className="hidden h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[#eff6ff] text-[#2563eb] sm:flex">
        <IconFile size={17} />
      </div>
      {editing ? (
        <input
          autoFocus
          value={value}
          onChange={(e) => setValue(e.target.value)}
          onFocus={(e) => e.target.select()}
          onBlur={() => {
            setEditing(false);
            const v = value.trim().replace(/\.pdf$/i, "");
            if (v && v !== shown) setDocInfo({ outputName: v });
          }}
          onKeyDown={(e) => {
            if (e.key === "Enter") (e.target as HTMLInputElement).blur();
            if (e.key === "Escape") {
              setValue(shown);
              setEditing(false);
            }
          }}
          className="h-8 w-[min(320px,40vw)] rounded-lg border border-[#2563eb] px-2 text-[14px] font-medium text-[#101828] outline-none ring-2 ring-[#2563eb]/20"
          aria-label="Output file name"
        />
      ) : (
        <button
          type="button"
          onClick={() => {
            setValue(shown);
            setEditing(true);
          }}
          className="min-w-0 truncate rounded-lg px-1.5 py-1 text-left text-[14px] font-medium text-[#101828] hover:bg-[#f2f4f7]"
          title={`Saves as ${output} — click to rename`}
        >
          {shown}
          <span className="text-[#98a2b3]">.pdf</span>
        </button>
      )}
      {doc.note && (
        <span className="hidden shrink-0 text-[#98a2b3] md:inline" title={doc.note}>
          <IconInfo size={15} />
        </span>
      )}
    </div>
  );
}

/** Commits any text being edited before reading the state for export. */
async function settleEditing() {
  const active = document.activeElement as HTMLElement | null;
  if (active && active.tagName === "TEXTAREA") active.blur();
  await new Promise((r) => setTimeout(r, 0));
}

export async function buildPdf(onProgress?: (fraction: number) => void) {
  await settleEditing();
  const s = useEditorStore.getState();
  if (!s.doc) return null;
  return exportPdf({ doc: s.doc, sources: s.sources, pages: s.pages, elements: s.elements }, (done, total) => onProgress?.(done / total));
}

let exportingNow = false;

export async function downloadPdf(setProgress?: (p: number | null) => void) {
  if (exportingNow) return;
  exportingNow = true;
  setProgress?.(0);
  try {
    const result = await buildPdf((f) => setProgress?.(f));
    if (!result) return;
    const s = useEditorStore.getState();
    const name = editedFileName(s.doc!.fileName, s.doc!.outputName);
    saveBytes(result.bytes, name);
    s.markSaved();
    toast.success(`Downloaded ${name}`);
    for (const w of result.warnings) toast.info(w, 7000);
  } catch (err) {
    console.error(err);
    toast.error("Couldn't create the PDF. " + (err instanceof Error ? err.message : ""));
  } finally {
    exportingNow = false;
    setProgress?.(null);
  }
}

export default function TopBar() {
  const { canUndo, canRedo, undo, redo, sidebarOpen, toggleSidebar, closeDocument, editCount } = useEditorStore(
    useShallow((s) => ({
      canUndo: s.past.length > 0,
      canRedo: s.future.length > 0,
      undo: s.undo,
      redo: s.redo,
      sidebarOpen: s.sidebarOpen,
      toggleSidebar: s.toggleSidebar,
      closeDocument: s.closeDocument,
      editCount: s.elements.length,
    }))
  );
  const dirty = useEditorStore((s) => s.revision !== s.savedRevision);
  const [progress, setProgress] = useState<number | null>(null);
  const [printing, setPrinting] = useState(false);
  const [merging, setMerging] = useState(false);
  const mergeInputRef = useRef<HTMLInputElement>(null);

  const mergePdfs = async (files: File[]) => {
    if (files.length === 0 || merging) return;
    if (files.some((file) => !file.name.toLowerCase().endsWith(".pdf") && file.type !== "application/pdf")) {
      toast.error("Choose PDF files to merge.");
      return;
    }

    setMerging(true);
    try {
      const prepared = await prepareFiles(files, {
        docxEngine: "auto",
        requestPassword: askPassword,
      });
      const state = useEditorStore.getState();
      if (!state.doc) return;
      state.appendDocument(prepared.sources, prepared.pages);
      if (!state.doc.outputName) {
        const baseName = state.doc.fileName.replace(/\.pdf$/i, "");
        state.setDocInfo({ outputName: `${baseName} (merged)` });
      }
      toast.success(`Merged ${files.length} PDF${files.length === 1 ? "" : "s"} (${prepared.pages.length} pages) into this document.`);
    } catch (err) {
      console.error(err);
      toast.error(err instanceof Error ? err.message : "Couldn't merge those PDF files.");
    } finally {
      setMerging(false);
    }
  };

  const close = async () => {
    if (
      hasUnsavedChanges() &&
      !(await confirmDialog({
        title: "Close this document?",
        message: "You have changes that haven't been downloaded yet. Closing discards them.",
        confirmLabel: "Discard and close",
        danger: true,
      }))
    )
      return;
    await clearSession();
    closeDocument();
    await releaseAllPdfs();
  };

  const print = async () => {
    if (printing) return;
    // Open synchronously so popup blockers allow it, then point it at the PDF.
    const win = window.open("", "_blank");
    if (win) win.document.title = "Preparing PDF…";
    setPrinting(true);
    try {
      const result = await buildPdf();
      if (!result) {
        win?.close();
        return;
      }
      if (!openBytesInNewTab(result.bytes, win)) toast.error("Allow pop-ups to print, or download the PDF and print it.");
    } catch (err) {
      win?.close();
      toast.error("Couldn't create the PDF. " + (err instanceof Error ? err.message : ""));
    } finally {
      setPrinting(false);
    }
  };

  return (
    <header className="flex h-14 shrink-0 items-center gap-2 border-b border-[#e4e7ec] bg-white px-2 sm:gap-3 sm:px-3">
      <IconButton title={sidebarOpen ? "Hide pages" : "Show pages"} onClick={() => toggleSidebar()} active={sidebarOpen}>
        <IconSidebar size={18} />
      </IconButton>
      <div className="min-w-0 flex-1">
        <FileName />
      </div>

      <div className="flex items-center gap-0.5">
        <IconButton title="Undo (⌘Z)" onClick={undo} disabled={!canUndo}>
          <IconUndo size={17} />
        </IconButton>
        <IconButton title="Redo (⇧⌘Z)" onClick={redo} disabled={!canRedo}>
          <IconRedo size={17} />
        </IconButton>
      </div>
      <div className="hidden h-6 w-px bg-[#e4e7ec] sm:block" />
      <PageJump />
      <ZoomControl />
      <div className="hidden h-6 w-px bg-[#e4e7ec] sm:block" />
      <IconButton title="Merge PDF files into this document" onClick={() => mergeInputRef.current?.click()} disabled={merging}>
        {merging ? <IconSpinner size={16} /> : <IconFilePlus size={17} />}
      </IconButton>
      <input
        ref={mergeInputRef}
        type="file"
        accept=".pdf,application/pdf"
        multiple
        className="hidden"
        onChange={(e) => {
          const files = Array.from(e.target.files ?? []);
          e.target.value = "";
          void mergePdfs(files);
        }}
      />
      <ShortcutsButton />
      <div className="hidden sm:block">
        <IconButton title="Print" onClick={print} disabled={printing}>
          {printing ? <IconSpinner size={16} /> : <IconPrinter size={17} />}
        </IconButton>
      </div>
      <button
        type="button"
        onClick={() => downloadPdf(setProgress)}
        disabled={progress !== null}
        className="relative flex h-9 shrink-0 items-center gap-2 overflow-hidden rounded-lg bg-[#2563eb] px-3 text-[13px] font-semibold text-white shadow-[0_1px_2px_rgba(37,99,235,0.35)] transition-colors hover:bg-[#1d4ed8] disabled:cursor-wait sm:px-3.5"
        title="Download the edited PDF (⌘S)"
      >
        {progress !== null && (
          <span className="absolute inset-y-0 left-0 bg-white/20 transition-[width] duration-200" style={{ width: `${Math.round(progress * 100)}%` }} />
        )}
        {progress !== null ? <IconSpinner size={16} /> : <IconDownload size={16} />}
        <span className="relative hidden sm:inline">{progress !== null ? "Preparing…" : "Download"}</span>
        {dirty && progress === null && editCount > 0 && (
          <span className="relative h-1.5 w-1.5 rounded-full bg-[#fde68a]" title="Changes not downloaded yet" />
        )}
      </button>
      <IconButton title="Close document" onClick={close}>
        <IconX size={18} />
      </IconButton>
    </header>
  );
}
