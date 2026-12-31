"use client";

import { memo, useEffect, useLayoutEffect, useRef } from "react";
import { Rnd } from "react-rnd";
import type { EditorElement, ImageElement, InkElement, MarkElement, ShapeElement, TextElement } from "@/types";
import { useEditorStore } from "@/lib/store";
import { MARK_STROKE, inkPath, markGeometry } from "@/lib/elements";
import { textBoxStyle } from "@/lib/textLayout";
import { IconCopy, IconTrash } from "@/components/icons";

interface Props {
  el: EditorElement;
  scale: number;
}

const CORNERS = { topLeft: true, topRight: true, bottomLeft: true, bottomRight: true };
const ALL = { ...CORNERS, top: true, right: true, bottom: true, left: true };
const SIDES = { left: true, right: true };

function Handle() {
  return <div className="pe-handle pointer-events-none absolute left-1/2 top-1/2 h-[9px] w-[9px] -translate-x-1/2 -translate-y-1/2" />;
}
const handleComponents = {
  topLeft: <Handle />,
  topRight: <Handle />,
  bottomLeft: <Handle />,
  bottomRight: <Handle />,
  top: <Handle />,
  right: <Handle />,
  bottom: <Handle />,
  left: <Handle />,
};

function TextBody({ el, scale, editing }: { el: TextElement; scale: number; editing: boolean }) {
  const updateElement = useEditorStore((s) => s.updateElement);
  const finishTextEdit = useEditorStore((s) => s.finishTextEdit);
  const beginChange = useEditorStore((s) => s.beginChange);
  const mirrorRef = useRef<HTMLDivElement>(null);
  const taRef = useRef<HTMLTextAreaElement>(null);
  const style = textBoxStyle(el, scale);

  // Auto-size the box from a hidden mirror with identical typography.
  const measure = () => {
    const m = mirrorRef.current;
    if (!m) return;
    const w = m.offsetWidth / scale + (el.autoWidth ? 2 / scale : 0);
    const h = m.offsetHeight / scale;
    const patch: Partial<TextElement> = {};
    if (el.autoWidth && Math.abs(w - el.width) > 0.25) patch.width = w;
    if (Math.abs(h - el.height) > 0.25) patch.height = h;
    if (Object.keys(patch).length) updateElement<TextElement>(el.id, patch, "live");
  };
  useLayoutEffect(measure);
  useEffect(() => {
    const m = mirrorRef.current;
    if (!m || typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(() => measure());
    ro.observe(m);
    return () => ro.disconnect();
  });

  useEffect(() => {
    if (!editing) return;
    const ta = taRef.current;
    if (!ta) return;
    beginChange();
    const focus = () => {
      ta.focus({ preventScroll: true });
      const end = ta.value.length;
      ta.setSelectionRange(end, end);
    };
    focus();
    const raf = requestAnimationFrame(() => document.activeElement !== ta && focus());
    return () => cancelAnimationFrame(raf);
  }, [editing, beginChange]);

  return (
    <>
      <div
        ref={mirrorRef}
        aria-hidden
        className="pe-text pointer-events-none invisible absolute left-0 top-0"
        style={{ ...style, width: el.autoWidth ? "max-content" : el.width * scale, height: "auto" }}
      >
        {(el.text || "Type text") + "\u200b"}
      </div>
      <textarea
        ref={taRef}
        value={el.text}
        placeholder="Type text"
        readOnly={!editing}
        tabIndex={editing ? 0 : -1}
        spellCheck={editing}
        aria-label="Text"
        className={`pe-text absolute inset-0 m-0 block resize-none overflow-hidden border-0 bg-transparent outline-none placeholder:text-[#94a3b8] ${
          editing ? "pe-no-drag cursor-text" : "pointer-events-none select-none"
        }`}
        style={{ ...style, width: "100%", height: "100%", caretColor: el.color }}
        onChange={(e) => updateElement<TextElement>(el.id, { text: e.target.value }, "live")}
        onBlur={() => finishTextEdit(el.id)}
        onKeyDown={(e) => {
          if (e.key === "Escape") {
            e.preventDefault();
            taRef.current?.blur();
          }
        }}
      />
    </>
  );
}

function ImageBody({ el }: { el: ImageElement }) {
  // eslint-disable-next-line @next/next/no-img-element
  return <img src={el.src} alt={el.role} draggable={false} className="pointer-events-none block h-full w-full select-none" style={{ objectFit: "fill" }} />;
}

function ShapeBody({ el, scale }: { el: ShapeElement; scale: number }) {
  const w = el.width * scale;
  const h = el.height * scale;
  const sw = el.stroke ? el.strokeWidth * scale : 0;
  const common = {
    fill: el.fill ?? "none",
    fillOpacity: el.opacity,
    stroke: el.stroke ?? "none",
    strokeOpacity: el.opacity,
    strokeWidth: sw,
  };
  return (
    <svg width={w} height={h} className="pointer-events-none absolute inset-0 overflow-visible">
      {el.shape === "ellipse" ? (
        <ellipse cx={w / 2} cy={h / 2} rx={w / 2} ry={h / 2} {...common} />
      ) : (
        <rect x={0} y={0} width={w} height={h} {...common} />
      )}
    </svg>
  );
}

function MarkBody({ el }: { el: MarkElement }) {
  const g = markGeometry(el.symbol);
  return (
    <svg viewBox="0 0 1 1" preserveAspectRatio="xMidYMid meet" className="pointer-events-none absolute inset-0 h-full w-full overflow-visible" style={{ opacity: el.opacity }}>
      {el.symbol === "dot" ? (
        <circle cx={0.5} cy={0.5} r={0.3} fill={el.color} />
      ) : (
        <path d={g.path} fill="none" stroke={el.color} strokeWidth={MARK_STROKE} strokeLinecap="round" strokeLinejoin="round" />
      )}
    </svg>
  );
}

function InkBody({ el, scale }: { el: InkElement; scale: number }) {
  return (
    <svg width={el.width * scale} height={el.height * scale} className="pointer-events-none absolute inset-0 overflow-visible" style={{ opacity: el.opacity }}>
      <path d={inkPath(el, scale)} fill="none" stroke={el.color} strokeWidth={el.strokeWidth * scale} strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

function OverlayElement({ el, scale }: Props) {
  const selected = useEditorStore((s) => s.selectedId === el.id);
  const editing = useEditorStore((s) => s.editingId === el.id);
  const tool = useEditorStore((s) => s.tool);
  const select = useEditorStore((s) => s.select);
  const setEditing = useEditorStore((s) => s.setEditing);
  const setTool = useEditorStore((s) => s.setTool);
  const updateElement = useEditorStore((s) => s.updateElement);
  const beginChange = useEditorStore((s) => s.beginChange);
  const endChange = useEditorStore((s) => s.endChange);
  const removeElement = useEditorStore((s) => s.removeElement);
  const duplicateElement = useEditorStore((s) => s.duplicateElement);

  const wasSelected = useRef(false);
  const dragStart = useRef<{ x: number; y: number } | null>(null);

  // Drawing tools paint over elements, so elements ignore the pointer then.
  const passive = tool === "draw" || tool === "rect" || tool === "ellipse" || tool === "whiteout" || tool === "highlight" || tool === "editText";
  const isText = el.type === "text";

  const enableResizing = !selected || passive ? false : isText ? SIDES : el.type === "image" || el.type === "mark" ? CORNERS : ALL;

  const outline = selected
    ? "outline outline-[1.5px] outline-[#2563eb]"
    : isText && !el.text
      ? "outline-dashed outline-1 outline-[#94a3b8]"
      : "hover:outline hover:outline-1 hover:outline-[#93c5fd]";

  return (
    <Rnd
      data-el={el.id}
      size={{ width: el.width * scale, height: el.height * scale }}
      position={{ x: el.x * scale, y: el.y * scale }}
      bounds="parent"
      disableDragging={passive}
      enableResizing={enableResizing}
      lockAspectRatio={el.type === "image" || el.type === "mark"}
      resizeHandleComponent={handleComponents}
      cancel=".pe-no-drag"
      minWidth={isText ? 12 * scale : 6 * scale}
      minHeight={isText ? undefined : 6 * scale}
      className={`${outline} ${passive ? "pointer-events-none" : ""} ${editing ? "" : "cursor-move"}`}
      style={{
        zIndex: selected ? 20 : 10,
        mixBlendMode: el.type === "shape" && el.role === "highlight" ? "multiply" : undefined,
        background: isText && el.background ? el.background : undefined,
        opacity: el.type === "image" || isText ? el.opacity : undefined,
      }}
      onMouseDown={(e: MouseEvent) => {
        e.stopPropagation();
        wasSelected.current = selected;
        if (tool !== "select") setTool("select");
        if (!selected) select(el.id);
      }}
      onTouchStart={() => {
        wasSelected.current = selected;
        if (!selected) select(el.id);
      }}
      onDoubleClick={() => isText && setEditing(el.id)}
      onDragStart={(_e, d) => {
        dragStart.current = { x: d.x, y: d.y };
      }}
      onDragStop={(_e, d) => {
        const start = dragStart.current;
        dragStart.current = null;
        const moved = start ? Math.hypot(d.x - start.x, d.y - start.y) > 1 : false;
        if (moved) {
          updateElement(el.id, { x: d.x / scale, y: d.y / scale });
        } else if (isText && wasSelected.current && !editing) {
          setEditing(el.id); // click on selected text = edit it
        }
      }}
      onResizeStart={() => beginChange()}
      onResize={(_e, _dir, ref, _delta, pos) => {
        const patch: { x: number; y: number; width: number; height?: number; autoWidth?: boolean } = {
          width: ref.offsetWidth / scale,
          x: pos.x / scale,
          y: pos.y / scale,
        };
        if (isText) patch.autoWidth = false;
        else patch.height = ref.offsetHeight / scale;
        updateElement(el.id, patch as Partial<EditorElement>, "live");
      }}
      onResizeStop={() => endChange()}
    >
      <div className="relative h-full w-full">
        {el.type === "text" && <TextBody el={el} scale={scale} editing={editing} />}
        {el.type === "image" && <ImageBody el={el} />}
        {el.type === "shape" && <ShapeBody el={el} scale={scale} />}
        {el.type === "mark" && <MarkBody el={el} />}
        {el.type === "ink" && <InkBody el={el} scale={scale} />}
      </div>

      {selected && !passive && (
        <div
          className="pe-no-drag absolute -top-9 right-0 flex items-center gap-0.5 rounded-lg border border-[#e2e8f0] bg-white p-0.5 shadow-[0_4px_14px_rgba(15,23,42,0.12)]"
          onMouseDown={(e) => e.stopPropagation()}
        >
          <button
            type="button"
            title="Duplicate (⌘D)"
            className="flex h-7 w-7 items-center justify-center rounded-md text-[#475569] hover:bg-[#f1f5f9]"
            onClick={() => duplicateElement(el.id)}
          >
            <IconCopy size={15} />
          </button>
          <button
            type="button"
            title="Delete (Del)"
            className="flex h-7 w-7 items-center justify-center rounded-md text-[#dc2626] hover:bg-[#fef2f2]"
            onClick={() => removeElement(el.id)}
          >
            <IconTrash size={15} />
          </button>
        </div>
      )}
    </Rnd>
  );
}

export default memo(OverlayElement);
