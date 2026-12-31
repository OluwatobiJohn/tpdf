"use client";

import { useEffect, useRef } from "react";
import { useEditorStore } from "@/lib/store";
import { hasFace } from "@/lib/fonts";
import { setFitMode, zoomBy } from "@/lib/viewerController";
import { saveSession } from "@/lib/persist";
import { toast } from "@/lib/toast";
import UploadDropzone from "@/components/UploadDropzone";
import TopBar, { downloadPdf } from "@/components/TopBar";
import ToolBar, { TOOL_SHORTCUTS, placeImage, readImage } from "@/components/ToolBar";
import Thumbnails from "@/components/Thumbnails";
import Viewer from "@/components/Viewer";
import PropertiesBar from "@/components/PropertiesBar";
import { DialogHost, Toasts } from "@/components/DialogHost";

function isTypingTarget(target: EventTarget | null) {
  const el = target as HTMLElement | null;
  if (!el || !el.tagName) return false;
  const tag = el.tagName;
  return tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || el.isContentEditable;
}

const modalOpen = () => !!document.querySelector('[aria-modal="true"]');

const ARROWS: Record<string, [number, number]> = {
  ArrowLeft: [-1, 0],
  ArrowRight: [1, 0],
  ArrowUp: [0, -1],
  ArrowDown: [0, 1],
};

/** Keyboard shortcuts for the editor (ignored while typing or in a dialog). */
function useShortcuts() {
  const nudging = useRef(false);

  useEffect(() => {
    const store = useEditorStore;

    const endNudge = () => {
      if (nudging.current) {
        nudging.current = false;
        store.getState().endChange();
      }
    };

    const onKeyDown = (e: KeyboardEvent) => {
      if (modalOpen()) return;
      const s = store.getState();
      if (!s.doc) return;
      const meta = e.metaKey || e.ctrlKey;
      const key = e.key.toLowerCase();
      const typing = isTypingTarget(e.target);
      const selected = s.elements.find((el) => el.id === s.selectedId) ?? null;

      // Zoom and download work everywhere (and beat the browser's own zoom/save).
      if (meta && (key === "=" || key === "+")) {
        e.preventDefault();
        zoomBy(1.2);
        return;
      }
      if (meta && key === "-") {
        e.preventDefault();
        zoomBy(1 / 1.2);
        return;
      }
      if (meta && key === "0") {
        e.preventDefault();
        setFitMode("fit-width");
        return;
      }
      if (meta && key === "s") {
        e.preventDefault();
        downloadPdf();
        return;
      }

      // Text formatting for the selected (or edited) text box.
      if (meta && (key === "b" || key === "i" || key === "u") && selected?.type === "text") {
        e.preventDefault();
        const prop = key === "b" ? "bold" : key === "i" ? "italic" : "underline";
        const next = !selected[prop];
        if (prop !== "underline") {
          const bold = prop === "bold" ? next : selected.bold;
          const italic = prop === "italic" ? next : selected.italic;
          if (next && !hasFace(selected.font, bold, italic)) return;
        }
        s.updateElement(selected.id, { [prop]: next });
        s.setTextStyle({ [prop]: next });
        return;
      }

      if (typing) return; // let inputs/textareas handle everything else natively

      if (meta && key === "z") {
        e.preventDefault();
        if (e.shiftKey) s.redo();
        else s.undo();
        return;
      }
      if (meta && key === "y") {
        e.preventDefault();
        s.redo();
        return;
      }
      if (meta && key === "d") {
        e.preventDefault();
        if (selected) s.duplicateElement(selected.id);
        return;
      }
      if (meta && key === "c") {
        if (selected && (window.getSelection()?.isCollapsed ?? true)) s.copySelection();
        return;
      }
      if (meta) return;

      if (e.key === "Escape") {
        if (s.tool !== "select") s.setTool("select");
        else s.select(null);
        return;
      }
      if ((e.key === "Delete" || e.key === "Backspace") && selected) {
        e.preventDefault();
        s.removeElement(selected.id);
        return;
      }
      if (e.key === "Enter" && selected?.type === "text") {
        e.preventDefault();
        s.setEditing(selected.id);
        return;
      }
      const arrow = ARROWS[e.key];
      if (arrow && selected) {
        e.preventDefault();
        if (!nudging.current) {
          nudging.current = true;
          s.beginChange();
        }
        const step = e.shiftKey ? 10 : 1;
        s.nudge(selected.id, arrow[0] * step, arrow[1] * step, "live");
        return;
      }
      if (!e.altKey && !e.shiftKey && key.length === 1 && TOOL_SHORTCUTS[key]) {
        e.preventDefault();
        s.setTool(TOOL_SHORTCUTS[key]);
      }
    };

    const onKeyUp = (e: KeyboardEvent) => {
      if (ARROWS[e.key]) endNudge();
    };

    // Paste an image from the clipboard, or the last copied item.
    const onPaste = (e: ClipboardEvent) => {
      const s = store.getState();
      if (!s.doc || modalOpen() || isTypingTarget(e.target)) return;
      const image = [...(e.clipboardData?.files ?? [])].find((f) => f.type.startsWith("image/"));
      if (image) {
        e.preventDefault();
        readImage(image)
          .then((img) => placeImage(img.src, img.width, img.height, "image"))
          .catch(() => toast.error("Couldn't paste that image."));
        return;
      }
      if (s.clipboard) {
        e.preventDefault();
        s.paste();
      }
    };

    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("keyup", onKeyUp);
    window.addEventListener("blur", endNudge);
    window.addEventListener("paste", onPaste);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("keyup", onKeyUp);
      window.removeEventListener("blur", endNudge);
      window.removeEventListener("paste", onPaste);
    };
  }, []);
}

/** Debounced autosave of the session to IndexedDB. */
function useAutosave() {
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | null = null;
    let warned = false;
    const save = () => {
      timer = null;
      const s = useEditorStore.getState();
      if (!s.doc) return;
      saveSession(s.doc, s.sources, s.pages, s.elements).catch((err) => {
        console.warn("Autosave failed", err);
        if (!warned) {
          warned = true;
          toast.info("Autosave isn't available in this browser (storage is full or disabled). Remember to download your PDF.", 8000);
        }
      });
    };
    const unsub = useEditorStore.subscribe((state, prev) => {
      if (!state.doc) return;
      if (state.revision === prev.revision && state.doc === prev.doc && state.sources === prev.sources) return;
      if (timer) clearTimeout(timer);
      timer = setTimeout(save, 600);
    });
    // Save immediately once a document is opened (so a reload can resume it).
    if (useEditorStore.getState().doc) save();
    const flush = () => {
      if (timer) {
        clearTimeout(timer);
        save();
      }
    };
    window.addEventListener("pagehide", flush);
    return () => {
      unsub();
      if (timer) clearTimeout(timer);
      window.removeEventListener("pagehide", flush);
    };
  }, []);
}

/** Warns before leaving the page with edits that were never downloaded. */
function useLeaveWarning() {
  useEffect(() => {
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      const s = useEditorStore.getState();
      if (s.doc && s.revision !== s.savedRevision && s.elements.length > 0) {
        e.preventDefault();
        e.returnValue = "";
      }
    };
    window.addEventListener("beforeunload", onBeforeUnload);
    return () => window.removeEventListener("beforeunload", onBeforeUnload);
  }, []);
}

export default function Editor() {
  const hasDoc = useEditorStore((s) => s.doc !== null);
  const sidebarOpen = useEditorStore((s) => s.sidebarOpen);
  useShortcuts();
  useAutosave();
  useLeaveWarning();

  return (
    <>
      {hasDoc ? (
        <div className="flex min-h-0 flex-1 flex-col bg-[#eef0f4]">
          <TopBar />
          <ToolBar />
          <div className="flex min-h-0 flex-1 overflow-hidden">
            {sidebarOpen && <Thumbnails />}
            <div className="relative flex min-w-0 flex-1 flex-col">
              <Viewer />
              <PropertiesBar />
            </div>
          </div>
        </div>
      ) : (
        <div className="min-h-0 flex-1 overflow-y-auto">
          <UploadDropzone />
        </div>
      )}
      <DialogHost />
      <Toasts />
    </>
  );
}
