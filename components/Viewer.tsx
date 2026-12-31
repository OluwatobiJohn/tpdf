"use client";

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { useEditorStore } from "@/lib/store";
import { pageDisplaySize } from "@/lib/geometry";
import { registerViewer } from "@/lib/viewerController";
import PageView from "@/components/PageView";

const PAD_X = 24; // horizontal padding around pages (px)
const PAD_Y = 24;

interface Anchor {
  index: number;
  relX: number;
  relY: number;
  clientX: number;
  clientY: number;
  /** Centre-anchored zoom while scrolled to the very top keeps the top in view. */
  pinTop: boolean;
}

export default function Viewer() {
  const pages = useEditorStore((s) => s.pages);
  const scale = useEditorStore((s) => s.scale);
  const zoomMode = useEditorStore((s) => s.zoomMode);
  const scrollRequest = useEditorStore((s) => s.scrollRequest);
  const [root, setRoot] = useState<HTMLDivElement | null>(null);
  const anchor = useRef<Anchor | null>(null);
  const restoring = useRef(false);

  const pageEl = useCallback((index: number) => root?.querySelector<HTMLElement>(`[data-page-index="${index}"]`) ?? null, [root]);

  const captureAnchor = useCallback(
    (clientX?: number, clientY?: number) => {
      if (!root) return;
      const box = root.getBoundingClientRect();
      const cx = clientX ?? box.left + box.width / 2;
      const cy = clientY ?? box.top + box.height / 2;
      const els = Array.from(root.querySelectorAll<HTMLElement>("[data-page-index]"));
      let best: HTMLElement | null = null;
      let bestDist = Infinity;
      for (const el of els) {
        const r = el.getBoundingClientRect();
        const d = cy < r.top ? r.top - cy : cy > r.bottom ? cy - r.bottom : 0;
        if (d < bestDist) {
          bestDist = d;
          best = el;
        }
        if (d === 0) break;
      }
      if (!best) return;
      const r = best.getBoundingClientRect();
      anchor.current = {
        index: Number(best.dataset.pageIndex),
        relX: (cx - r.left) / r.width,
        relY: (cy - r.top) / r.height,
        clientX: cx,
        clientY: cy,
        pinTop: clientY === undefined && root.scrollTop <= 1,
      };
    },
    [root]
  );

  // Expose zoom anchoring + visible-area lookup to toolbar code.
  useEffect(
    () =>
      registerViewer({
        captureAnchor,
        visibleCenter: (index) => {
          const el = pageEl(index);
          const page = useEditorStore.getState().pages[index];
          if (!el || !root || !page) return null;
          const r = el.getBoundingClientRect();
          const v = root.getBoundingClientRect();
          const top = Math.max(r.top, v.top);
          const bottom = Math.min(r.bottom, v.bottom);
          const left = Math.max(r.left, v.left);
          const right = Math.min(r.right, v.right);
          const s = useEditorStore.getState().scale;
          if (bottom <= top || right <= left) {
            const size = pageDisplaySize(page);
            return { x: size.width / 2, y: size.height / 2 };
          }
          return { x: ((left + right) / 2 - r.left) / s, y: ((top + bottom) / 2 - r.top) / s };
        },
      }),
    [captureAnchor, pageEl, root]
  );

  // Fit-to-width / fit-to-page.
  useLayoutEffect(() => {
    if (!root || zoomMode === "custom" || pages.length === 0) return;
    const compute = () => {
      const s = useEditorStore.getState();
      const availW = root.clientWidth - PAD_X * 2;
      const availH = root.clientHeight - PAD_Y * 2 - 24;
      const maxW = Math.max(...s.pages.map((p) => pageDisplaySize(p).width));
      const cur = s.pages[s.currentPage] ?? s.pages[0];
      const size = pageDisplaySize(cur);
      let next = availW / maxW;
      if (s.zoomMode === "fit-page") next = Math.min(next, availH / size.height);
      // Don't blow small pages up to absurd sizes on wide screens.
      if (s.zoomMode === "fit-width") next = Math.min(next, 2.2);
      if (Number.isFinite(next) && next > 0 && Math.abs(next - s.scale) > 0.002) {
        captureAnchor();
        s.setScale(next, s.zoomMode);
      }
    };
    compute();
    const ro = new ResizeObserver(() => compute());
    ro.observe(root);
    return () => ro.disconnect();
  }, [root, zoomMode, pages, captureAnchor]);

  // Keep the anchored document point fixed on screen across zoom changes.
  useLayoutEffect(() => {
    const a = anchor.current;
    if (!root || !a) return;
    const el = pageEl(a.index);
    if (!el) return;
    const r = el.getBoundingClientRect();
    restoring.current = true;
    if (a.pinTop) root.scrollTop = 0;
    else root.scrollTop += r.top + a.relY * r.height - a.clientY;
    root.scrollLeft += r.left + a.relX * r.width - a.clientX;
    requestAnimationFrame(() => (restoring.current = false));
  }, [scale, root, pageEl]);

  // Ctrl/⌘ + wheel (and trackpad pinch, which arrives as ctrl+wheel) zooms around the cursor.
  useEffect(() => {
    if (!root) return;
    const onWheel = (e: WheelEvent) => {
      if (!e.ctrlKey && !e.metaKey) return;
      e.preventDefault();
      const s = useEditorStore.getState();
      const factor = Math.exp(-e.deltaY * (e.deltaMode === 1 ? 0.05 : 0.0025));
      captureAnchor(e.clientX, e.clientY);
      s.setScale(s.scale * factor, "custom");
    };
    root.addEventListener("wheel", onWheel, { passive: false });
    return () => root.removeEventListener("wheel", onWheel);
  }, [root, captureAnchor]);

  // Track the current page and remember the centre anchor while scrolling.
  useEffect(() => {
    if (!root) return;
    let raf = 0;
    const onScroll = () => {
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(() => {
        if (!restoring.current) captureAnchor();
        const a = anchor.current;
        if (a) useEditorStore.getState().setCurrentPage(a.index);
      });
    };
    root.addEventListener("scroll", onScroll, { passive: true });
    return () => {
      root.removeEventListener("scroll", onScroll);
      cancelAnimationFrame(raf);
    };
  }, [root, captureAnchor]);

  useEffect(() => {
    if (!scrollRequest || !root) return;
    const el = pageEl(scrollRequest.index);
    if (!el) return;
    const r = el.getBoundingClientRect();
    const v = root.getBoundingClientRect();
    root.scrollTo({ top: root.scrollTop + r.top - v.top - 16, behavior: "smooth" });
  }, [scrollRequest, root, pageEl]);

  return (
    <div
      ref={setRoot}
      className="pe-scroll relative min-h-0 min-w-0 flex-1 overflow-auto bg-[#e9ecf1]"
      onPointerDown={(e) => {
        if (e.target === e.currentTarget || (e.target as HTMLElement).dataset.viewerBg !== undefined) {
          useEditorStore.getState().select(null);
        }
      }}
    >
      <div data-viewer-bg="" className="flex min-w-full w-max flex-col items-center gap-4" style={{ padding: `${PAD_Y}px ${PAD_X}px` }}>
        {pages.map((p, i) => (
          <PageView key={p.id} page={p} index={i} scale={scale} root={root} />
        ))}
      </div>
    </div>
  );
}
