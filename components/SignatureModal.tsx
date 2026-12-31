"use client";

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { SIGNATURE_FONTS } from "@/lib/fonts";
import { IconTrash, IconUpload, IconX } from "@/components/icons";

/**
 * Signature capture: draw, type or upload. Everything is rendered at high
 * resolution (independent of the screen's pixel ratio) and trimmed, so the
 * placed signature stays sharp at any zoom level and in print.
 */

interface Props {
  onSave: (dataUrl: string, width: number, height: number) => void;
  onClose: () => void;
}

type Tab = "draw" | "type" | "upload";

interface SavedSignature {
  src: string;
  width: number;
  height: number;
}

const STORAGE_KEY = "pe.signatures";
const MAX_SAVED = 6;
const INK_COLORS = [
  { value: "#111111", label: "Black" },
  { value: "#1d3fae", label: "Blue" },
  { value: "#0b2566", label: "Navy" },
  { value: "#9f1d1d", label: "Red" },
];

/* ------------------------------------------------------------------ saved */

function loadSaved(): SavedSignature[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    const list = raw ? (JSON.parse(raw) as SavedSignature[]) : [];
    return Array.isArray(list) ? list.filter((s) => typeof s?.src === "string") : [];
  } catch {
    return [];
  }
}

function storeSaved(list: SavedSignature[]) {
  // Drop the oldest entries if the quota is exceeded.
  for (let n = list.length; n >= 0; n--) {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(list.slice(0, n)));
      return;
    } catch {
      /* try with fewer */
    }
  }
}

/* --------------------------------------------------------------- helpers */

/** Crops a canvas to the bounding box of its non-transparent pixels plus padding. */
function trimCanvas(src: HTMLCanvasElement, pad = 8): HTMLCanvasElement | null {
  const ctx = src.getContext("2d", { willReadFrequently: true })!;
  const { width, height } = src;
  const data = ctx.getImageData(0, 0, width, height).data;
  let minX = width,
    minY = height,
    maxX = -1,
    maxY = -1;
  for (let y = 0; y < height; y++) {
    const row = y * width * 4;
    for (let x = 0; x < width; x++) {
      if (data[row + x * 4 + 3] > 8) {
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
    }
  }
  if (maxX < 0) return null;
  minX = Math.max(0, minX - pad);
  minY = Math.max(0, minY - pad);
  maxX = Math.min(width - 1, maxX + pad);
  maxY = Math.min(height - 1, maxY + pad);
  const out = document.createElement("canvas");
  out.width = maxX - minX + 1;
  out.height = maxY - minY + 1;
  out.getContext("2d")!.drawImage(src, minX, minY, out.width, out.height, 0, 0, out.width, out.height);
  return out;
}

function toResult(canvas: HTMLCanvasElement): SavedSignature {
  return { src: canvas.toDataURL("image/png"), width: canvas.width, height: canvas.height };
}

/* ------------------------------------------------------------------ draw */

interface Pt {
  x: number;
  y: number;
  t: number;
  p: number;
}

/** Per-point pen width from speed (and pressure for pens), smoothed. */
function strokeWidths(points: Pt[], base: number): number[] {
  const out: number[] = [];
  let w = base;
  for (let i = 0; i < points.length; i++) {
    const a = points[Math.max(0, i - 1)];
    const b = points[i];
    const dt = Math.max(1, b.t - a.t);
    const v = Math.hypot(b.x - a.x, b.y - a.y) / dt; // px per ms
    const pressure = b.p > 0 && b.p !== 0.5 ? 0.6 + b.p * 0.8 : 1;
    const target = Math.max(base * 0.45, Math.min(base * 1.5, (base * 1.55) / (1 + v * 0.9))) * pressure;
    w = i === 0 ? target : w * 0.65 + target * 0.35;
    out.push(w);
  }
  return out;
}

function paintStrokes(ctx: CanvasRenderingContext2D, strokes: Pt[][], scale: number, color: string, base: number) {
  ctx.strokeStyle = color;
  ctx.fillStyle = color;
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  for (const pts of strokes) {
    if (pts.length === 0) continue;
    const widths = strokeWidths(pts, base);
    if (pts.length < 3) {
      // A dot or a tiny tick.
      const p = pts[0];
      ctx.beginPath();
      ctx.arc(p.x * scale, p.y * scale, (widths[0] * scale) / 1.6, 0, Math.PI * 2);
      ctx.fill();
      if (pts.length === 2) {
        ctx.lineWidth = widths[1] * scale;
        ctx.beginPath();
        ctx.moveTo(pts[0].x * scale, pts[0].y * scale);
        ctx.lineTo(pts[1].x * scale, pts[1].y * scale);
        ctx.stroke();
      }
      continue;
    }
    // Quadratic segments between midpoints; each segment gets its own width,
    // round caps hide the joins.
    let prevMid = { x: pts[0].x, y: pts[0].y };
    for (let i = 1; i < pts.length; i++) {
      const p = pts[i - 1];
      const q = pts[i];
      const mid = i === pts.length - 1 ? { x: q.x, y: q.y } : { x: (p.x + q.x) / 2, y: (p.y + q.y) / 2 };
      ctx.lineWidth = ((widths[i - 1] + widths[i]) / 2) * scale;
      ctx.beginPath();
      ctx.moveTo(prevMid.x * scale, prevMid.y * scale);
      ctx.quadraticCurveTo(p.x * scale, p.y * scale, mid.x * scale, mid.y * scale);
      ctx.stroke();
      prevMid = mid;
    }
  }
}

function DrawPad({ color, thickness, onChange }: { color: string; thickness: number; onChange: (sig: (() => SavedSignature | null) | null) => void }) {
  const wrapRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const strokes = useRef<Pt[][]>([]);
  const active = useRef<Pt[] | null>(null);
  const size = useRef({ w: 0, h: 0, dpr: 1 });
  const [empty, setEmpty] = useState(true);

  const redraw = useCallback(() => {
    const c = canvasRef.current;
    if (!c) return;
    const ctx = c.getContext("2d")!;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, c.width, c.height);
    paintStrokes(ctx, active.current ? [...strokes.current, active.current] : strokes.current, size.current.dpr, color, thickness);
  }, [color, thickness]);

  // Canvas backing store matches the device pixel ratio.
  useLayoutEffect(() => {
    const wrap = wrapRef.current;
    const c = canvasRef.current;
    if (!wrap || !c) return;
    const resize = () => {
      const r = wrap.getBoundingClientRect();
      const dpr = Math.min(window.devicePixelRatio || 1, 3);
      size.current = { w: r.width, h: r.height, dpr };
      c.width = Math.round(r.width * dpr);
      c.height = Math.round(r.height * dpr);
      redraw();
    };
    resize();
    const ro = new ResizeObserver(resize);
    ro.observe(wrap);
    return () => ro.disconnect();
  }, [redraw]);

  useEffect(() => {
    redraw();
  }, [redraw]);

  const exportSig = useCallback((): SavedSignature | null => {
    if (strokes.current.length === 0) return null;
    const { w, h } = size.current;
    const scale = 4;
    const c = document.createElement("canvas");
    c.width = Math.round(w * scale);
    c.height = Math.round(h * scale);
    paintStrokes(c.getContext("2d")!, strokes.current, scale, color, thickness);
    const trimmed = trimCanvas(c, 12);
    return trimmed ? toResult(trimmed) : null;
  }, [color, thickness]);

  useEffect(() => {
    onChange(empty ? null : exportSig);
  }, [empty, exportSig, onChange]);

  const point = (e: React.PointerEvent | PointerEvent): Pt => {
    const r = canvasRef.current!.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top, t: e.timeStamp, p: e.pointerType === "pen" ? e.pressure : 0 };
  };

  return (
    <div>
      <div
        ref={wrapRef}
        className="relative h-[200px] w-full overflow-hidden rounded-xl border border-[#d0d5dd] bg-white"
        style={{ touchAction: "none" }}
      >
        <div className="pointer-events-none absolute bottom-12 left-6 right-6 border-b border-dashed border-[#cbd5e1]" />
        <span className="pointer-events-none absolute bottom-[54px] left-6 text-[18px] text-[#cbd5e1]">×</span>
        {empty && (
          <span className="pointer-events-none absolute inset-x-0 top-1/2 -translate-y-1/2 text-center text-[13px] text-[#98a2b3]">
            Sign here with your mouse, finger or stylus
          </span>
        )}
        <canvas
          ref={canvasRef}
          className="absolute inset-0 h-full w-full cursor-crosshair"
          onPointerDown={(e) => {
            if (e.button !== 0) return;
            e.currentTarget.setPointerCapture(e.pointerId);
            active.current = [point(e)];
            redraw();
          }}
          onPointerMove={(e) => {
            if (!active.current) return;
            const native = e.nativeEvent;
            const events = typeof native.getCoalescedEvents === "function" ? native.getCoalescedEvents() : [];
            for (const ev of events.length ? events : [native]) {
              const p = point(ev);
              const last = active.current[active.current.length - 1];
              if (Math.hypot(p.x - last.x, p.y - last.y) >= 0.75) active.current.push(p);
            }
            redraw();
          }}
          onPointerUp={() => {
            if (!active.current) return;
            strokes.current.push(active.current);
            active.current = null;
            setEmpty(false);
            redraw();
          }}
          onPointerCancel={() => {
            active.current = null;
            redraw();
          }}
        />
      </div>
      <div className="mt-2 flex items-center justify-end gap-2 text-[12px]">
        <button
          type="button"
          disabled={empty}
          className="rounded-md px-2 py-1 text-[#475467] hover:bg-[#f2f4f7] disabled:opacity-40"
          onClick={() => {
            strokes.current.pop();
            setEmpty(strokes.current.length === 0);
            redraw();
          }}
        >
          Undo stroke
        </button>
        <button
          type="button"
          disabled={empty}
          className="rounded-md px-2 py-1 text-[#475467] hover:bg-[#f2f4f7] disabled:opacity-40"
          onClick={() => {
            strokes.current = [];
            setEmpty(true);
            redraw();
          }}
        >
          Clear
        </button>
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ type */

async function renderTyped(text: string, fontCss: string, sizeFactor: number, color: string): Promise<SavedSignature | null> {
  const px = Math.round(150 * sizeFactor);
  const font = `${px}px "${fontCss}"`;
  try {
    await document.fonts.load(font, text);
  } catch {
    /* fall back to whatever is available */
  }
  const measure = document.createElement("canvas").getContext("2d")!;
  measure.font = font;
  const m = measure.measureText(text);
  // Script fonts have big swashes: leave generous room and trim afterwards.
  const w = Math.ceil(Math.max(m.width, (m.actualBoundingBoxRight ?? 0) + (m.actualBoundingBoxLeft ?? 0)) + px * 1.2);
  const h = Math.ceil(px * 2.4);
  const c = document.createElement("canvas");
  c.width = Math.min(w, 8000);
  c.height = h;
  const ctx = c.getContext("2d")!;
  ctx.font = font;
  ctx.fillStyle = color;
  ctx.textBaseline = "alphabetic";
  ctx.fillText(text, px * 0.6, px * 1.5);
  const trimmed = trimCanvas(c, 10);
  return trimmed ? toResult(trimmed) : null;
}

function TypePad({ color, onChange }: { color: string; onChange: (sig: (() => Promise<SavedSignature | null>) | null) => void }) {
  const [name, setName] = useState(() => {
    try {
      return localStorage.getItem("pe.signatureName") ?? "";
    } catch {
      return "";
    }
  });
  const [font, setFont] = useState(0);

  useEffect(() => {
    const text = name.trim();
    if (!text) {
      onChange(null);
      return;
    }
    const f = SIGNATURE_FONTS[font];
    onChange(() => {
      try {
        localStorage.setItem("pe.signatureName", text);
      } catch {
        /* ignore */
      }
      return renderTyped(text, f.css, f.size, color);
    });
  }, [name, font, color, onChange]);

  return (
    <div>
      <input
        autoFocus
        value={name}
        onChange={(e) => setName(e.target.value)}
        placeholder="Type your name"
        maxLength={60}
        className="h-11 w-full rounded-xl border border-[#d0d5dd] px-3 text-[15px] outline-none focus:border-[#2563eb] focus:ring-2 focus:ring-[#2563eb]/20"
      />
      <div className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-2">
        {SIGNATURE_FONTS.map((f, i) => (
          <button
            key={f.css}
            type="button"
            onClick={() => setFont(i)}
            className={`flex h-[74px] items-center overflow-hidden rounded-xl border px-4 text-left transition-colors ${
              font === i ? "border-[#2563eb] bg-[#eff4ff] ring-2 ring-[#2563eb]/20" : "border-[#e4e7ec] hover:border-[#c4cbd6]"
            }`}
            title={f.label}
          >
            <span className="truncate" style={{ fontFamily: `"${f.css}"`, fontSize: 34 * f.size, color, lineHeight: 1.3 }}>
              {name.trim() || "Your Name"}
            </span>
          </button>
        ))}
      </div>
    </div>
  );
}

/* ---------------------------------------------------------------- upload */

async function processUpload(file: File, removeBg: boolean): Promise<SavedSignature | null> {
  const bitmap = await createImageBitmap(file);
  const f = Math.min(1, 1800 / Math.max(bitmap.width, bitmap.height));
  const c = document.createElement("canvas");
  c.width = Math.max(1, Math.round(bitmap.width * f));
  c.height = Math.max(1, Math.round(bitmap.height * f));
  const ctx = c.getContext("2d", { willReadFrequently: true })!;
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(bitmap, 0, 0, c.width, c.height);
  bitmap.close();
  if (removeBg) {
    const img = ctx.getImageData(0, 0, c.width, c.height);
    const d = img.data;
    // Paper is light: fade pixels to transparent as they approach white,
    // keeping anti-aliased ink edges smooth.
    for (let i = 0; i < d.length; i += 4) {
      const lum = 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2];
      const alpha = lum >= 225 ? 0 : lum <= 150 ? 1 : (225 - lum) / 75;
      d[i + 3] = Math.round(d[i + 3] * alpha);
    }
    ctx.putImageData(img, 0, 0);
  }
  const trimmed = trimCanvas(c, 6) ?? c;
  return toResult(trimmed);
}

function UploadPad({ onChange }: { onChange: (sig: (() => Promise<SavedSignature | null>) | null) => void }) {
  const [file, setFile] = useState<File | null>(null);
  const [removeBg, setRemoveBg] = useState(true);
  const [preview, setPreview] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!file) {
      setPreview(null);
      onChange(null);
      return;
    }
    let cancelled = false;
    setError(null);
    processUpload(file, removeBg)
      .then((res) => {
        if (cancelled) return;
        setPreview(res?.src ?? null);
        onChange(res ? async () => res : null);
      })
      .catch(() => {
        if (cancelled) return;
        setError("That image couldn't be read. Try a PNG or JPEG.");
        onChange(null);
      });
    return () => {
      cancelled = true;
    };
  }, [file, removeBg, onChange]);

  return (
    <div>
      <button
        type="button"
        onClick={() => inputRef.current?.click()}
        onDragOver={(e) => e.preventDefault()}
        onDrop={(e) => {
          e.preventDefault();
          const f = e.dataTransfer.files?.[0];
          if (f && f.type.startsWith("image/")) setFile(f);
        }}
        className="pe-checker flex h-[200px] w-full items-center justify-center overflow-hidden rounded-xl border border-dashed border-[#c4cbd6] hover:border-[#2563eb]"
      >
        {preview ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={preview} alt="Signature preview" className="max-h-[180px] max-w-[90%] object-contain" />
        ) : (
          <span className="flex flex-col items-center gap-2 text-[13px] text-[#667085]">
            <IconUpload size={22} />
            Choose or drop a photo of your signature
          </span>
        )}
      </button>
      <input
        ref={inputRef}
        type="file"
        accept="image/*"
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          e.target.value = "";
          if (f) setFile(f);
        }}
      />
      <label className="mt-2 flex cursor-pointer items-center gap-2 text-[13px] text-[#344054]">
        <input type="checkbox" checked={removeBg} onChange={(e) => setRemoveBg(e.target.checked)} className="accent-[#2563eb]" />
        Remove white background
      </label>
      {error && <p className="mt-1 text-[12px] text-[#b42318]">{error}</p>}
    </div>
  );
}

/* ----------------------------------------------------------------- modal */

export default function SignatureModal({ onSave, onClose }: Props) {
  const [tab, setTab] = useState<Tab>("draw");
  const [color, setColor] = useState(INK_COLORS[0].value);
  const [thickness, setThickness] = useState(2.6);
  const [saved, setSaved] = useState<SavedSignature[]>([]);
  const [remember, setRemember] = useState(true);
  const [busy, setBusy] = useState(false);
  const producer = useRef<(() => SavedSignature | null | Promise<SavedSignature | null>) | null>(null);
  const [ready, setReady] = useState(false);

  useEffect(() => setSaved(loadSaved()), []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [onClose]);

  const setProducer = useCallback((p: (() => SavedSignature | null | Promise<SavedSignature | null>) | null) => {
    producer.current = p;
    setReady(!!p);
  }, []);

  const submit = async () => {
    if (!producer.current || busy) return;
    setBusy(true);
    try {
      const sig = await producer.current();
      if (!sig) return;
      if (remember) {
        const next = [sig, ...saved.filter((s) => s.src !== sig.src)].slice(0, MAX_SAVED);
        storeSaved(next);
      }
      onSave(sig.src, sig.width, sig.height);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-[80] flex items-center justify-center bg-[#0f172a]/45 p-4 backdrop-blur-[2px]"
      onMouseDown={onClose}
      role="dialog"
      aria-modal="true"
      aria-label="Add signature"
    >
      <div
        className="w-[600px] max-w-full overflow-hidden rounded-2xl bg-white shadow-[0_24px_60px_-12px_rgba(15,23,42,0.35)]"
        onMouseDown={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-[#eaecf0] px-5 py-3.5">
          <h3 className="text-[16px] font-semibold text-[#101828]">Add your signature</h3>
          <button type="button" onClick={onClose} className="rounded-lg p-1.5 text-[#667085] hover:bg-[#f2f4f7]" aria-label="Close">
            <IconX size={18} />
          </button>
        </div>

        <div className="max-h-[calc(100vh-180px)] overflow-y-auto px-5 py-4">
          {saved.length > 0 && (
            <div className="mb-4">
              <div className="mb-2 text-[12px] font-medium uppercase tracking-wide text-[#667085]">Saved signatures</div>
              <div className="flex gap-2 overflow-x-auto pb-1">
                {saved.map((s, i) => (
                  <div key={i} className="group relative shrink-0">
                    <button
                      type="button"
                      onClick={() => onSave(s.src, s.width, s.height)}
                      className="flex h-16 w-36 items-center justify-center rounded-lg border border-[#e4e7ec] bg-white p-1.5 hover:border-[#2563eb]"
                      title="Use this signature"
                    >
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img src={s.src} alt="" className="max-h-full max-w-full object-contain" />
                    </button>
                    <button
                      type="button"
                      title="Forget this signature"
                      onClick={() => {
                        const next = saved.filter((_, j) => j !== i);
                        setSaved(next);
                        storeSaved(next);
                      }}
                      className="absolute -right-1.5 -top-1.5 hidden rounded-full border border-[#e4e7ec] bg-white p-1 text-[#667085] shadow-sm hover:text-[#b42318] group-hover:block"
                    >
                      <IconTrash size={12} />
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}

          <div className="mb-3 flex items-center justify-between gap-3">
            <div className="inline-flex rounded-lg bg-[#f2f4f7] p-0.5">
              {(["draw", "type", "upload"] as Tab[]).map((t) => (
                <button
                  key={t}
                  type="button"
                  onClick={() => setTab(t)}
                  className={`rounded-md px-3.5 py-1.5 text-[13px] font-medium capitalize ${
                    tab === t ? "bg-white text-[#101828] shadow-sm" : "text-[#475467] hover:text-[#101828]"
                  }`}
                >
                  {t}
                </button>
              ))}
            </div>
            {tab !== "upload" && (
              <div className="flex items-center gap-1.5">
                {INK_COLORS.map((c) => (
                  <button
                    key={c.value}
                    type="button"
                    title={c.label}
                    onClick={() => setColor(c.value)}
                    className={`h-6 w-6 rounded-full border-2 ${color === c.value ? "border-[#2563eb]" : "border-white shadow-[0_0_0_1px_#d0d5dd]"}`}
                    style={{ background: c.value }}
                  />
                ))}
                {tab === "draw" && (
                  <select
                    value={thickness}
                    onChange={(e) => setThickness(Number(e.target.value))}
                    className="ml-1 h-7 rounded-md border border-[#d0d5dd] bg-white px-1.5 text-[12px] text-[#344054]"
                    title="Pen thickness"
                  >
                    <option value={1.8}>Fine</option>
                    <option value={2.6}>Medium</option>
                    <option value={3.8}>Bold</option>
                  </select>
                )}
              </div>
            )}
          </div>

          {tab === "draw" && <DrawPad color={color} thickness={thickness} onChange={setProducer} />}
          {tab === "type" && <TypePad color={color} onChange={setProducer} />}
          {tab === "upload" && <UploadPad onChange={setProducer} />}
        </div>

        <div className="flex items-center justify-between gap-3 border-t border-[#eaecf0] bg-[#fcfcfd] px-5 py-3">
          <label className="flex cursor-pointer items-center gap-2 text-[13px] text-[#475467]">
            <input type="checkbox" checked={remember} onChange={(e) => setRemember(e.target.checked)} className="accent-[#2563eb]" />
            Save for next time (on this device)
          </label>
          <div className="flex gap-2">
            <button type="button" onClick={onClose} className="h-9 rounded-lg border border-[#d0d5dd] bg-white px-3.5 text-[13px] font-medium text-[#344054] hover:bg-[#f9fafb]">
              Cancel
            </button>
            <button
              type="button"
              disabled={!ready || busy}
              onClick={submit}
              className="h-9 rounded-lg bg-[#2563eb] px-4 text-[13px] font-semibold text-white hover:bg-[#1d4ed8] disabled:cursor-not-allowed disabled:opacity-50"
            >
              Place signature
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
