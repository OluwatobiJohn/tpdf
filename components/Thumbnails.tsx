"use client";

import { memo, useEffect, useRef, useState } from "react";
import type { EditorPage } from "@/types";
import { useEditorStore } from "@/lib/store";
import { getPdf, isRenderCancelled } from "@/lib/pdfjs";
import { pageDisplaySize, totalRotation } from "@/lib/geometry";
import { ACCEPT, prepareFiles, type DocxEngine } from "@/lib/convert";
import { askPassword } from "@/lib/dialogs";
import { toast } from "@/lib/toast";
import { IconFilePlus, IconPlus, IconRotateCcw, IconRotateCw, IconSpinner, IconTrash } from "@/components/icons";

const THUMB_W = 132;

const Thumb = memo(function Thumb({
  page,
  index,
  active,
  root,
  count,
  onDragStart,
}: {
  page: EditorPage;
  index: number;
  active: boolean;
  root: HTMLElement | null;
  count: number;
  onDragStart: (index: number) => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const holder = useRef<HTMLDivElement>(null);
  const [visible, setVisible] = useState(false);
  const rotatePage = useEditorStore((s) => s.rotatePage);
  const deletePage = useEditorStore((s) => s.deletePage);
  const requestScrollToPage = useEditorStore((s) => s.requestScrollToPage);
  const elementCount = useEditorStore((s) => s.elements.reduce((n, e) => n + (e.pageId === page.id ? 1 : 0), 0));
  const size = pageDisplaySize(page);
  const scale = THUMB_W / size.width;
  const h = Math.round(size.height * scale);
  const rotation = totalRotation(page);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const io = new IntersectionObserver(([e]) => e.isIntersecting && setVisible(true), { root, rootMargin: "400px 0px" });
    io.observe(el);
    return () => io.disconnect();
  }, [root]);

  useEffect(() => {
    if (!visible || !page.sourceId || !holder.current) return;
    let cancelled = false;
    let task: { cancel: () => void; promise: Promise<unknown> } | null = null;
    (async () => {
      try {
        const source = useEditorStore.getState().sources[page.sourceId!];
        if (!source) return;
        const pdf = await getPdf(source.id, () => source.bytes, source.password);
        const p = await pdf.getPage(page.sourceIndex + 1);
        if (cancelled) return;
        const dpr = Math.min(window.devicePixelRatio || 1, 2);
        const viewport = p.getViewport({ scale: scale * dpr, rotation });
        const canvas = document.createElement("canvas");
        canvas.width = Math.ceil(viewport.width);
        canvas.height = Math.ceil(viewport.height);
        canvas.style.cssText = "width:100%;height:100%;display:block;";
        task = p.render({ canvasContext: canvas.getContext("2d", { alpha: false })!, viewport, background: "#ffffff" });
        await task.promise;
        if (cancelled || !holder.current) return;
        holder.current.querySelectorAll("canvas").forEach((c) => {
          c.width = c.height = 0;
          c.remove();
        });
        holder.current.appendChild(canvas);
      } catch (err) {
        if (!isRenderCancelled(err)) console.warn("Thumbnail failed", err);
      }
    })();
    return () => {
      cancelled = true;
      task?.cancel();
    };
  }, [visible, page.sourceId, page.sourceIndex, rotation, scale]);

  return (
    <div
      ref={ref}
      draggable
      data-thumb-index={index}
      onDragStart={(e) => {
        e.dataTransfer.effectAllowed = "move";
        e.dataTransfer.setData("text/plain", String(index));
        onDragStart(index);
      }}
      className="group relative flex cursor-pointer flex-col items-center gap-1.5 rounded-lg px-2 py-2 hover:bg-[#f1f5f9]"
      onClick={() => requestScrollToPage(index)}
    >
      <div
        className={`relative overflow-hidden rounded-[3px] bg-white shadow-[0_1px_3px_rgba(15,23,42,0.18)] ring-2 transition-[box-shadow] ${
          active ? "ring-[#2563eb]" : "ring-transparent"
        }`}
        style={{ width: THUMB_W, height: h }}
      >
        <div ref={holder} className="absolute inset-0" />
        {!page.sourceId && <div className="absolute inset-0 flex items-center justify-center text-[10px] uppercase tracking-wide text-[#94a3b8]">Blank</div>}
        <div className="absolute right-1 top-1 flex gap-0.5 opacity-0 transition-opacity group-hover:opacity-100">
          {[
            { icon: <IconRotateCcw size={13} />, title: "Rotate left", run: () => rotatePage(page.id, -90) },
            { icon: <IconRotateCw size={13} />, title: "Rotate right", run: () => rotatePage(page.id, 90) },
            ...(count > 1 ? [{ icon: <IconTrash size={13} />, title: "Delete page", run: () => deletePage(page.id), danger: true }] : []),
          ].map((a) => (
            <button
              key={a.title}
              type="button"
              title={a.title}
              className={`flex h-6 w-6 items-center justify-center rounded-md bg-white/95 shadow-sm ring-1 ring-[#e2e8f0] ${
                (a as any).danger ? "text-[#dc2626] hover:bg-[#fef2f2]" : "text-[#334155] hover:bg-[#f8fafc]"
              }`}
              onClick={(e) => {
                e.stopPropagation();
                a.run();
              }}
            >
              {a.icon}
            </button>
          ))}
        </div>
        {elementCount > 0 && (
          <div className="absolute bottom-1 right-1 rounded-full bg-[#2563eb] px-1.5 text-[10px] font-semibold leading-4 text-white" title={`${elementCount} edit(s) on this page`}>
            {elementCount}
          </div>
        )}
      </div>
      <span className={`text-[11px] tabular-nums ${active ? "font-semibold text-[#2563eb]" : "text-[#64748b]"}`}>{index + 1}</span>
    </div>
  );
});

function preferredEngine(): DocxEngine {
  try {
    const e = localStorage.getItem("pe.docxEngine");
    if (e === "server" || e === "browser") return e;
  } catch {
    /* ignore */
  }
  return "auto";
}

export default function Thumbnails() {
  const pages = useEditorStore((s) => s.pages);
  const currentPage = useEditorStore((s) => s.currentPage);
  const movePage = useEditorStore((s) => s.movePage);
  const insertBlankPage = useEditorStore((s) => s.insertBlankPage);
  const appendDocument = useEditorStore((s) => s.appendDocument);
  const [root, setRoot] = useState<HTMLDivElement | null>(null);
  const [dragFrom, setDragFrom] = useState<number | null>(null);
  const [dropAt, setDropAt] = useState<number | null>(null);
  const [adding, setAdding] = useState(false);
  const [menu, setMenu] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  const onDragOver = (e: React.DragEvent) => {
    if (dragFrom === null) return;
    e.preventDefault();
    const items = Array.from(root?.querySelectorAll<HTMLElement>("[data-thumb-index]") ?? []);
    let at = items.length;
    for (const it of items) {
      const r = it.getBoundingClientRect();
      if (e.clientY < r.top + r.height / 2) {
        at = Number(it.dataset.thumbIndex);
        break;
      }
    }
    setDropAt(at);
  };

  const onDrop = (e: React.DragEvent) => {
    e.preventDefault();
    if (dragFrom !== null && dropAt !== null) {
      const to = dropAt > dragFrom ? dropAt - 1 : dropAt;
      if (to !== dragFrom) movePage(dragFrom, to);
    }
    setDragFrom(null);
    setDropAt(null);
  };

  const addFiles = async (files: File[]) => {
    if (!files.length) return;
    setAdding(true);
    try {
      const prepared = await prepareFiles(files, { docxEngine: preferredEngine(), requestPassword: askPassword });
      appendDocument(prepared.sources, prepared.pages, useEditorStore.getState().currentPage + 1);
      toast.success(`Added ${prepared.pages.length} page${prepared.pages.length === 1 ? "" : "s"}.`);
    } catch (err) {
      toast.error((err as Error).message || "Couldn't add that file.");
    } finally {
      setAdding(false);
    }
  };

  return (
    <aside className="hidden w-[172px] shrink-0 flex-col border-r border-[#e4e7ec] bg-white md:flex">
      <div className="relative flex items-center justify-between border-b border-[#eef0f3] px-3 py-2.5">
        <span className="text-xs font-semibold uppercase tracking-[0.06em] text-[#64748b]">Pages · {pages.length}</span>
        <button
          type="button"
          title="Add pages"
          className="flex h-7 w-7 items-center justify-center rounded-md text-[#334155] hover:bg-[#f1f5f9] disabled:opacity-50"
          disabled={adding}
          onClick={() => setMenu((m) => !m)}
        >
          {adding ? <IconSpinner size={15} /> : <IconPlus size={16} />}
        </button>
        {menu && (
          <>
            <div className="fixed inset-0 z-40" onClick={() => setMenu(false)} />
            <div className="absolute right-2 top-10 z-50 w-56 overflow-hidden rounded-lg border border-[#e2e8f0] bg-white py-1 text-[13px] shadow-[0_12px_32px_rgba(15,23,42,0.16)]">
              <button
                type="button"
                className="flex w-full items-center gap-2 px-3 py-2 text-left hover:bg-[#f8fafc]"
                onClick={() => {
                  setMenu(false);
                  insertBlankPage(useEditorStore.getState().currentPage);
                }}
              >
                <IconPlus size={15} /> Blank page after current
              </button>
              <button
                type="button"
                className="flex w-full items-center gap-2 px-3 py-2 text-left hover:bg-[#f8fafc]"
                onClick={() => {
                  setMenu(false);
                  fileRef.current?.click();
                }}
              >
                <IconFilePlus size={15} /> Insert pages from file…
              </button>
            </div>
          </>
        )}
        <input
          ref={fileRef}
          type="file"
          multiple
          accept={ACCEPT}
          className="hidden"
          onChange={(e) => {
            const files = Array.from(e.target.files ?? []);
            e.target.value = "";
            addFiles(files);
          }}
        />
      </div>
      <div ref={setRoot} className="pe-scroll flex-1 overflow-y-auto px-2 py-2" onDragOver={onDragOver} onDrop={onDrop} onDragEnd={() => (setDragFrom(null), setDropAt(null))}>
        {pages.map((p, i) => (
          <div key={p.id} className="relative">
            {dropAt === i && dragFrom !== null && <div className="absolute -top-px left-3 right-3 h-[3px] rounded-full bg-[#2563eb]" />}
            <Thumb page={p} index={i} active={i === currentPage} root={root} count={pages.length} onDragStart={setDragFrom} />
          </div>
        ))}
        {dropAt === pages.length && dragFrom !== null && <div className="mx-3 h-[3px] rounded-full bg-[#2563eb]" />}
      </div>
    </aside>
  );
}
