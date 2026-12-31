"use client";

import { useRef, useState } from "react";
import type { ToolId } from "@/types";
import { useEditorStore } from "@/lib/store";
import { createImage } from "@/lib/elements";
import { pageDisplaySize } from "@/lib/geometry";
import { visibleCenter } from "@/lib/viewerController";
import { toast } from "@/lib/toast";
import SignatureModal from "@/components/SignatureModal";
import {
  IconCalendar,
  IconCheck,
  IconCircle,
  IconCross,
  IconCursor,
  IconDot,
  IconEditText,
  IconEraser,
  IconHighlighter,
  IconImage,
  IconPen,
  IconSignature,
  IconSquare,
  IconText,
} from "@/components/icons";

const MAX_IMAGE_PX = 2400;

/** Reads an image file as a PNG/JPEG data URL, downscaling very large photos. */
export async function readImage(file: File): Promise<{ src: string; width: number; height: number }> {
  const bitmap = await createImageBitmap(file);
  const f = Math.min(1, MAX_IMAGE_PX / Math.max(bitmap.width, bitmap.height));
  const w = Math.max(1, Math.round(bitmap.width * f));
  const h = Math.max(1, Math.round(bitmap.height * f));
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d")!;
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(bitmap, 0, 0, w, h);
  bitmap.close();
  const isJpeg = /jpe?g/i.test(file.type);
  const src = canvas.toDataURL(isJpeg ? "image/jpeg" : "image/png", 0.92);
  canvas.width = canvas.height = 0;
  return { src, width: w, height: h };
}

/** Places an image centred in the visible part of the current page. */
export function placeImage(src: string, width: number, height: number, role: "image" | "signature") {
  const s = useEditorStore.getState();
  const index = s.currentPage;
  const page = s.pages[index];
  if (!page) return;
  const size = pageDisplaySize(page);
  const maxW = role === "signature" ? Math.min(180, size.width * 0.4) : size.width * 0.5;
  const maxH = role === "signature" ? 70 : size.height * 0.4;
  const f = Math.min(maxW / width, maxH / height, role === "signature" ? Infinity : 0.75);
  const w = width * f;
  const h = height * f;
  const c = visibleCenter(index) ?? { x: size.width / 2, y: size.height / 2 };
  const x = Math.min(Math.max(0, c.x - w / 2), size.width - w);
  const y = Math.min(Math.max(0, c.y - h / 2), size.height - h);
  s.setTool("select");
  s.addElement(createImage(page.id, src, x, y, w, h, role));
}

interface ToolDef {
  id: ToolId;
  label: string;
  icon: React.ReactNode;
  key?: string;
  hint: string;
}

const TOOLS: ToolDef[] = [
  { id: "select", label: "Select", icon: <IconCursor size={17} />, key: "V", hint: "Select and move items" },
  { id: "text", label: "Add text", icon: <IconText size={17} />, key: "T", hint: "Click anywhere to type" },
  { id: "editText", label: "Edit text", icon: <IconEditText size={17} />, key: "E", hint: "Change text that's already in the PDF" },
];

const MARKS: ToolDef[] = [
  { id: "check", label: "Check", icon: <IconCheck size={17} />, key: "K", hint: "Tick a box" },
  { id: "cross", label: "Cross", icon: <IconCross size={17} />, key: "X", hint: "Cross a box" },
  { id: "dot", label: "Dot", icon: <IconDot size={17} />, hint: "Fill a bubble" },
];

const SHAPES: ToolDef[] = [
  { id: "whiteout", label: "Whiteout", icon: <IconEraser size={17} />, key: "W", hint: "Cover up content" },
  { id: "highlight", label: "Highlight", icon: <IconHighlighter size={17} />, key: "H", hint: "Highlight an area" },
  { id: "rect", label: "Rectangle", icon: <IconSquare size={17} />, key: "R", hint: "Draw a box" },
  { id: "ellipse", label: "Ellipse", icon: <IconCircle size={17} />, key: "O", hint: "Draw an ellipse" },
  { id: "draw", label: "Draw", icon: <IconPen size={17} />, key: "P", hint: "Freehand pen" },
];

export const TOOL_SHORTCUTS: Record<string, ToolId> = Object.fromEntries(
  [...TOOLS, ...MARKS, ...SHAPES].filter((t) => t.key).map((t) => [t.key!.toLowerCase(), t.id])
);
TOOL_SHORTCUTS.d = "date";

function ToolButton({ def, active, onClick, compact }: { def: ToolDef; active: boolean; onClick: () => void; compact?: boolean }) {
  return (
    <button
      type="button"
      title={`${def.label}${def.key ? ` (${def.key})` : ""} — ${def.hint}`}
      aria-pressed={active}
      onClick={onClick}
      className={`flex h-9 shrink-0 items-center gap-1.5 rounded-lg px-2.5 text-[13px] font-medium transition-colors ${
        active ? "bg-[#2563eb] text-white shadow-[0_1px_2px_rgba(37,99,235,0.4)]" : "text-[#334155] hover:bg-[#f1f5f9]"
      } ${compact ? "px-2" : ""}`}
    >
      {def.icon}
      {!compact && <span className="hidden lg:inline">{def.label}</span>}
    </button>
  );
}

export default function ToolBar() {
  const tool = useEditorStore((s) => s.tool);
  const setTool = useEditorStore((s) => s.setTool);
  const [signing, setSigning] = useState(false);
  const imageRef = useRef<HTMLInputElement>(null);

  const pick = (id: ToolId) => setTool(tool === id && id !== "select" ? "select" : id);

  return (
    <div className="flex items-center gap-1 overflow-x-auto border-b border-[#e4e7ec] bg-white px-3 py-1.5">
      {TOOLS.map((t) => (
        <ToolButton key={t.id} def={t} active={tool === t.id} onClick={() => pick(t.id)} />
      ))}
      <div className="mx-1.5 h-6 w-px shrink-0 bg-[#e4e7ec]" />
      <button
        type="button"
        title="Sign — draw, type or upload your signature"
        onClick={() => setSigning(true)}
        className="flex h-9 shrink-0 items-center gap-1.5 rounded-lg px-2.5 text-[13px] font-medium text-[#334155] hover:bg-[#f1f5f9]"
      >
        <IconSignature size={17} />
        <span className="hidden lg:inline">Sign</span>
      </button>
      <ToolButton def={{ id: "date", label: "Date", icon: <IconCalendar size={17} />, key: "D", hint: "Click to stamp today's date" }} active={tool === "date"} onClick={() => pick("date")} />
      {MARKS.map((t) => (
        <ToolButton key={t.id} def={t} compact active={tool === t.id} onClick={() => pick(t.id)} />
      ))}
      <button
        type="button"
        title="Insert an image (logo, stamp, photo)"
        onClick={() => imageRef.current?.click()}
        className="flex h-9 shrink-0 items-center gap-1.5 rounded-lg px-2.5 text-[13px] font-medium text-[#334155] hover:bg-[#f1f5f9]"
      >
        <IconImage size={17} />
        <span className="hidden lg:inline">Image</span>
      </button>
      <div className="mx-1.5 h-6 w-px shrink-0 bg-[#e4e7ec]" />
      {SHAPES.map((t) => (
        <ToolButton key={t.id} def={t} compact={t.id === "rect" || t.id === "ellipse"} active={tool === t.id} onClick={() => pick(t.id)} />
      ))}

      <input
        ref={imageRef}
        type="file"
        accept="image/png,image/jpeg,image/webp,image/gif,image/bmp"
        className="hidden"
        onChange={async (e) => {
          const file = e.target.files?.[0];
          e.target.value = "";
          if (!file) return;
          try {
            const img = await readImage(file);
            placeImage(img.src, img.width, img.height, "image");
          } catch {
            toast.error("Couldn't read that image.");
          }
        }}
      />
      {signing && (
        <SignatureModal
          onClose={() => setSigning(false)}
          onSave={(src, w, h) => {
            setSigning(false);
            placeImage(src, w, h, "signature");
          }}
        />
      )}
    </div>
  );
}
