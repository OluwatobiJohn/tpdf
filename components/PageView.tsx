"use client";

import { memo, useCallback, useEffect, useRef, useState } from "react";
import { useShallow } from "zustand/react/shallow";
import type { EditorPage, InkElement } from "@/types";
import { useEditorStore } from "@/lib/store";
import { getPdf, isRenderCancelled } from "@/lib/pdfjs";
import { clamp, pageDisplaySize, totalRotation } from "@/lib/geometry";
import { registerPageCanvas, unregisterPageCanvas } from "@/lib/canvasRegistry";
import {
  DATE_FORMATS,
  DEFAULT_LINE_HEIGHT,
  TEXT_PAD_X,
  TEXT_PAD_Y,
  createInk,
  createMark,
  createShape,
  createText,
  strokesBounds,
  type ShapePreset,
} from "@/lib/elements";
import { baselineK } from "@/lib/fonts";
import { getTextSegments, sampleColors, type TextSegment } from "@/lib/editText";
import OverlayElement from "@/components/elements/OverlayElement";

/** iOS Safari refuses canvases above ~16.7M pixels; also bounds memory per page. */
const MAX_CANVAS_PIXELS = 16_777_216;

type RenderTaskLike = { promise: Promise<unknown>; cancel: () => void };

interface Props {
  page: EditorPage;
  index: number;
  scale: number;
  root: HTMLElement | null;
}

function TextHitLayer({ page, scale }: { page: EditorPage; scale: number }) {
  const [segments, setSegments] = useState<TextSegment[] | null>(null);
  const covers = useEditorStore(
    useShallow((s) => s.elements.filter((e) => e.pageId === page.id && e.type === "shape" && e.role === "cover"))
  );

  useEffect(() => {
    let alive = true;
    const source = page.sourceId ? useEditorStore.getState().sources[page.sourceId] : null;
    if (!source) {
      setSegments([]);
      return;
    }
    getTextSegments(page, source)
      .then((s) => alive && setSegments(s))
      .catch(() => alive && setSegments([]));
    return () => {
      alive = false;
    };
  }, [page]);

  const startEdit = (seg: TextSegment) => {
    const s = useEditorStore.getState();
    const { bg, fg } = sampleColors(page.id, seg);
    const pad = Math.max(0.75, seg.fontSize * 0.08);
    const cover = createShape(page.id, seg.x - pad, seg.top - pad, seg.width + pad * 2, seg.height + pad * 2, "whiteout");
    cover.fill = bg;
    cover.role = "cover";
    const style = { ...s.textStyle, font: seg.font, bold: seg.bold, italic: seg.italic, fontSize: seg.fontSize, color: fg };
    const baselineInBox = TEXT_PAD_Y + (seg.fontSize * DEFAULT_LINE_HEIGHT) / 2 + baselineK(seg.font, seg.bold, seg.italic) * seg.fontSize;
    const text = createText(page.id, seg.x - TEXT_PAD_X, seg.baseline - baselineInBox, style, seg.str, {
      role: "edited",
      linkedId: cover.id,
    });
    s.beginChange();
    s.addElement(cover, { history: false, select: false });
    s.addElement(text, { history: false, edit: true });
  };

  if (!segments) return null;
  const isCovered = (seg: TextSegment) =>
    covers.some((c) => seg.x >= c.x - 1 && seg.x + seg.width <= c.x + c.width + 1 && seg.top >= c.y - 1 && seg.top + seg.height <= c.y + c.height + 1);

  return (
    <div className="absolute inset-0" style={{ zIndex: 30 }}>
      {segments.filter((seg) => !isCovered(seg)).map((seg, i) => (
        <button
          key={i}
          type="button"
          title="Click to edit this text"
          className="absolute cursor-text rounded-[2px] outline-1 outline-[#2563eb] hover:bg-[rgba(37,99,235,0.08)] hover:outline"
          style={{ left: seg.x * scale, top: seg.top * scale, width: seg.width * scale, height: seg.height * scale }}
          onPointerDown={(e) => {
            e.preventDefault();
            e.stopPropagation();
            startEdit(seg);
          }}
        />
      ))}
      {segments.length === 0 && (
        <div className="pointer-events-none absolute left-1/2 top-4 -translate-x-1/2 rounded-md bg-[#0f172a]/80 px-3 py-1.5 text-xs text-white">
          No editable text found on this page (it may be a scan). Use Whiteout + Text instead.
        </div>
      )}
    </div>
  );
}

type Draft = { kind: "box"; preset: ShapePreset; x0: number; y0: number; x1: number; y1: number } | { kind: "ink"; points: number[] };

function PageOverlay({ page, scale, width, height }: { page: EditorPage; scale: number; width: number; height: number }) {
  const elements = useEditorStore(useShallow((s) => s.elements.filter((e) => e.pageId === page.id)));
  const tool = useEditorStore((s) => s.tool);
  const [draft, setDraft] = useState<Draft | null>(null);
  const layerRef = useRef<HTMLDivElement>(null);
  const inkSession = useRef<string | null>(null);

  useEffect(() => {
    if (tool !== "draw") inkSession.current = null;
  }, [tool]);

  const toPoint = useCallback(
    (e: { clientX: number; clientY: number }) => {
      const r = layerRef.current!.getBoundingClientRect();
      return { x: clamp((e.clientX - r.left) / scale, 0, width), y: clamp((e.clientY - r.top) / scale, 0, height) };
    },
    [scale, width, height]
  );

  const onPointerDown = (e: React.PointerEvent) => {
    if (e.button !== 0) return;
    if ((e.target as HTMLElement).closest("[data-el]")) return;
    const s = useEditorStore.getState();
    const p = toPoint(e);
    s.setCurrentPage(useEditorStore.getState().pages.findIndex((pg) => pg.id === page.id));

    switch (tool) {
      case "select":
        s.select(null);
        return;
      case "text":
      case "date": {
        e.preventDefault();
        const st = s.textStyle;
        const lineH = st.fontSize * DEFAULT_LINE_HEIGHT;
        const fmt = DATE_FORMATS.find((f) => f.id === (typeof localStorage !== "undefined" && localStorage.getItem("pe.dateFormat"))) ?? DATE_FORMATS[0];
        const text = tool === "date" ? fmt.format(new Date()) : "";
        const el = createText(page.id, Math.max(0, p.x - TEXT_PAD_X), Math.max(0, p.y - lineH / 2 - TEXT_PAD_Y), st, text, tool === "date" ? { role: "date" } : {});
        s.setTool("select");
        if (tool === "date") {
          s.addElement(el);
        } else {
          s.beginChange();
          s.addElement(el, { history: false, edit: true });
        }
        return;
      }
      case "check":
      case "cross":
      case "dot": {
        e.preventDefault();
        s.addElement(createMark(page.id, p.x, p.y, tool, s.markColor, Math.max(10, s.textStyle.fontSize * 1.15)));
        return;
      }
      case "rect":
      case "ellipse":
      case "whiteout":
      case "highlight":
        e.preventDefault();
        (e.target as HTMLElement).setPointerCapture?.(e.pointerId);
        setDraft({ kind: "box", preset: tool, x0: p.x, y0: p.y, x1: p.x, y1: p.y });
        return;
      case "draw":
        e.preventDefault();
        (e.target as HTMLElement).setPointerCapture?.(e.pointerId);
        setDraft({ kind: "ink", points: [p.x, p.y] });
        return;
    }
  };

  const onPointerMove = (e: React.PointerEvent) => {
    if (!draft) return;
    const p = toPoint(e);
    if (draft.kind === "box") {
      setDraft({ ...draft, x1: p.x, y1: p.y });
    } else {
      const n = draft.points.length;
      if (Math.hypot(p.x - draft.points[n - 2], p.y - draft.points[n - 1]) * scale >= 1.5) setDraft({ kind: "ink", points: [...draft.points, p.x, p.y] });
    }
  };

  const onPointerUp = () => {
    if (!draft) return;
    const s = useEditorStore.getState();
    if (draft.kind === "box") {
      let x = Math.min(draft.x0, draft.x1);
      let y = Math.min(draft.y0, draft.y1);
      let w = Math.abs(draft.x1 - draft.x0);
      let h = Math.abs(draft.y1 - draft.y0);
      if (w * scale < 4 && h * scale < 4) {
        // A click: drop a default-sized shape centred on it.
        w = draft.preset === "highlight" ? 120 : 100;
        h = draft.preset === "highlight" ? 16 : 40;
        x = clamp(draft.x0 - w / 2, 0, Math.max(0, width - w));
        y = clamp(draft.y0 - h / 2, 0, Math.max(0, height - h));
      }
      s.addElement(createShape(page.id, x, y, Math.max(w, 2), Math.max(h, 2), draft.preset));
      s.setTool("select");
    } else {
      const { color, strokeWidth } = s.drawStyle;
      const prev = inkSession.current ? (s.elements.find((e) => e.id === inkSession.current) as InkElement | undefined) : undefined;
      if (prev && prev.pageId === page.id && prev.color === color && prev.strokeWidth === strokeWidth) {
        // Consecutive strokes form one drawing (e.g. a hand-drawn signature).
        const sx = prev.width / prev.baseWidth;
        const sy = prev.height / prev.baseHeight;
        const abs = prev.strokes.map((st) => st.map((v, i) => (i % 2 === 0 ? prev.x + v * sx : prev.y + v * sy)));
        abs.push(draft.points);
        const box = strokesBounds(abs, strokeWidth);
        s.updateElement<InkElement>(prev.id, {
          x: box.x,
          y: box.y,
          width: box.width,
          height: box.height,
          baseWidth: box.width,
          baseHeight: box.height,
          strokes: abs.map((st) => st.map((v, i) => (i % 2 === 0 ? v - box.x : v - box.y))),
        });
        s.select(prev.id);
      } else {
        const ink = createInk(page.id, [draft.points], color, strokeWidth);
        s.addElement(ink);
        inkSession.current = ink.id;
      }
    }
    setDraft(null);
  };

  const cursor =
    tool === "select" ? "default" : tool === "text" || tool === "date" ? "text" : tool === "editText" ? "default" : "crosshair";

  return (
    <div
      ref={layerRef}
      className="absolute inset-0"
      style={{ cursor, touchAction: tool === "draw" || draft ? "none" : undefined }}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={() => setDraft(null)}
    >
      {elements.map((el) => (
        <OverlayElement key={el.id} el={el} scale={scale} />
      ))}
      {tool === "editText" && <TextHitLayer page={page} scale={scale} />}
      {draft?.kind === "box" && (
        <div
          className={`pointer-events-none absolute border-[1.5px] border-dashed ${
            draft.preset === "whiteout" ? "border-[#64748b] bg-white" : draft.preset === "highlight" ? "border-transparent bg-[#ffe234]/60" : "border-[#d93025]"
          } ${draft.preset === "ellipse" ? "rounded-[50%]" : ""}`}
          style={{
            left: Math.min(draft.x0, draft.x1) * scale,
            top: Math.min(draft.y0, draft.y1) * scale,
            width: Math.abs(draft.x1 - draft.x0) * scale,
            height: Math.abs(draft.y1 - draft.y0) * scale,
            mixBlendMode: draft.preset === "highlight" ? "multiply" : undefined,
            zIndex: 40,
          }}
        />
      )}
      {draft?.kind === "ink" && (
        <svg className="pointer-events-none absolute inset-0 h-full w-full overflow-visible" style={{ zIndex: 40 }}>
          <polyline
            points={draft.points.map((v) => v * scale).join(" ")}
            fill="none"
            stroke={useEditorStore.getState().drawStyle.color}
            strokeWidth={useEditorStore.getState().drawStyle.strokeWidth * scale}
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      )}
    </div>
  );
}

function PageView({ page, index, scale, root }: Props) {
  const { width, height } = pageDisplaySize(page);
  const cssW = Math.max(1, Math.round(width * scale));
  const cssH = Math.max(1, Math.round(height * scale));
  const hostRef = useRef<HTMLDivElement>(null);
  const canvasHostRef = useRef<HTMLDivElement>(null);
  const [near, setNear] = useState(false);
  const [rendered, setRendered] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [dpr, setDpr] = useState(() => (typeof window === "undefined" ? 1 : window.devicePixelRatio || 1));

  // Re-render when the window moves between displays with different pixel densities.
  useEffect(() => {
    const mq = window.matchMedia(`(resolution: ${dpr}dppx)`);
    const onChange = () => setDpr(window.devicePixelRatio || 1);
    mq.addEventListener?.("change", onChange);
    return () => mq.removeEventListener?.("change", onChange);
  }, [dpr]);

  useEffect(() => {
    const el = hostRef.current;
    if (!el) return;
    const io = new IntersectionObserver(([entry]) => setNear(entry.isIntersecting), { root, rootMargin: "150% 0px 150% 0px" });
    io.observe(el);
    return () => io.disconnect();
  }, [root]);

  const rotation = totalRotation(page);

  useEffect(() => {
    const holder = canvasHostRef.current;
    if (!holder) return;
    const release = () => {
      holder.querySelectorAll("canvas").forEach((c) => {
        unregisterPageCanvas(page.id, c);
        c.width = c.height = 0;
        c.remove();
      });
      setRendered(false);
    };
    if (!page.sourceId) return;
    if (!near) {
      release();
      return;
    }

    let cancelled = false;
    let task: RenderTaskLike | null = null;
    const hasCanvas = !!holder.querySelector("canvas");
    // Debounce while zooming; the previous bitmap stays visible (scaled) meanwhile.
    const timer = setTimeout(async () => {
      try {
        const source = useEditorStore.getState().sources[page.sourceId!];
        if (!source) return;
        const pdf = await getPdf(source.id, () => source.bytes, source.password);
        const pdfPage = await pdf.getPage(page.sourceIndex + 1);
        if (cancelled) return;
        const viewport = pdfPage.getViewport({ scale, rotation });

        // Back the canvas with exactly one canvas pixel per device pixel. This
        // is what makes the preview as sharp as the downloaded file.
        let bw = Math.round(cssW * dpr);
        let bh = Math.round(cssH * dpr);
        if (bw * bh > MAX_CANVAS_PIXELS) {
          const f = Math.sqrt(MAX_CANVAS_PIXELS / (bw * bh));
          bw = Math.floor(bw * f);
          bh = Math.floor(bh * f);
        }
        const canvas = document.createElement("canvas");
        canvas.width = bw;
        canvas.height = bh;
        canvas.style.cssText = "position:absolute;left:0;top:0;width:100%;height:100%;display:block;";
        const ctx = canvas.getContext("2d", { alpha: false });
        if (!ctx) throw new Error("Canvas unavailable");
        task = pdfPage.render({
          canvasContext: ctx,
          viewport,
          transform: [bw / viewport.width, 0, 0, bh / viewport.height, 0, 0],
          background: "#ffffff",
        });
        await task.promise;
        if (cancelled) {
          canvas.width = canvas.height = 0;
          return;
        }
        holder.querySelectorAll("canvas").forEach((c) => {
          c.width = c.height = 0;
          c.remove();
        });
        holder.appendChild(canvas);
        registerPageCanvas(page.id, canvas, bw / width);
        setRendered(true);
        setError(null);
      } catch (err) {
        if (cancelled || isRenderCancelled(err)) return;
        console.error("Page render failed:", err);
        setError((err as Error)?.message || "Failed to render this page.");
      }
    }, hasCanvas ? 140 : 0);

    return () => {
      cancelled = true;
      clearTimeout(timer);
      try {
        task?.cancel();
      } catch {
        /* already finished */
      }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [near, scale, rotation, page.sourceId, page.sourceIndex, dpr, cssW, cssH]);

  // Free GPU/CPU memory when the page unmounts (deleted, new document...).
  useEffect(() => {
    const holder = canvasHostRef.current;
    return () => {
      holder?.querySelectorAll("canvas").forEach((c) => {
        unregisterPageCanvas(page.id, c);
        c.width = c.height = 0;
      });
    };
  }, [page.id]);

  return (
    <div className="flex flex-col items-center gap-2">
      <div
        ref={hostRef}
        data-page-index={index}
        data-page-id={page.id}
        className="relative shrink-0 bg-white shadow-[0_1px_3px_rgba(15,23,42,0.12),0_8px_24px_rgba(15,23,42,0.08)]"
        style={{ width: cssW, height: cssH }}
      >
        <div ref={canvasHostRef} className="absolute inset-0 overflow-hidden" />
        {page.sourceId && !rendered && !error && <div className="pe-shimmer absolute inset-0" />}
        {error && (
          <div className="absolute inset-0 flex items-center justify-center p-6 text-center text-sm text-[#b91c1c]">
            Couldn&apos;t render this page: {error}
          </div>
        )}
        <PageOverlay page={page} scale={scale} width={width} height={height} />
      </div>
      <div className="select-none text-[11px] font-medium tabular-nums text-[#64748b]">{index + 1}</div>
    </div>
  );
}

export default memo(PageView);
