"use client";

import { useState } from "react";

interface Props {
  value: string | null;
  onChange: (color: string | null) => void;
  colors: string[];
  allowNone?: boolean;
  title: string;
  /** Visual style of the trigger: a filled swatch or an underlined letter (text colour). */
  variant?: "swatch" | "text" | "stroke";
}

export default function ColorPicker({ value, onChange, colors, allowNone, title, variant = "swatch" }: Props) {
  const [open, setOpen] = useState(false);
  const none = value === null;

  return (
    <div className="relative">
      <button
        type="button"
        title={title}
        aria-label={title}
        className="flex h-8 min-w-8 items-center justify-center gap-1 rounded-md px-1.5 hover:bg-[#f1f5f9]"
        onClick={() => setOpen((o) => !o)}
      >
        {variant === "text" ? (
          <span className="flex flex-col items-center leading-none">
            <span className="text-[13px] font-bold text-[#0f172a]">A</span>
            <span className="mt-0.5 h-[3px] w-4 rounded-full border border-black/10" style={{ background: value ?? "transparent" }} />
          </span>
        ) : (
          <span
            className={`h-[18px] w-[18px] rounded-[5px] border ${variant === "stroke" ? "border-[3px]" : ""} border-black/15`}
            style={
              variant === "stroke"
                ? { borderColor: value ?? "#cbd5e1", background: "transparent" }
                : { background: none ? "repeating-linear-gradient(45deg,#fff 0 3px,#e2e8f0 3px 6px)" : value! }
            }
          />
        )}
      </button>
      {open && (
        <>
          <div className="fixed inset-0 z-40" onClick={() => setOpen(false)} />
          <div className="absolute left-0 top-10 z-50 w-[188px] rounded-xl border border-[#e2e8f0] bg-white p-2.5 shadow-[0_12px_32px_rgba(15,23,42,0.16)]">
            <div className="mb-1.5 text-[11px] font-semibold uppercase tracking-[0.05em] text-[#64748b]">{title}</div>
            <div className="grid grid-cols-6 gap-1.5">
              {allowNone && (
                <button
                  type="button"
                  title="None"
                  className={`h-6 w-6 rounded-md border ${none ? "ring-2 ring-[#2563eb] ring-offset-1" : "border-black/15"}`}
                  style={{ background: "linear-gradient(135deg,#fff 45%,#ef4444 45%,#ef4444 55%,#fff 55%)" }}
                  onClick={() => {
                    onChange(null);
                    setOpen(false);
                  }}
                />
              )}
              {colors.map((c) => (
                <button
                  key={c}
                  type="button"
                  title={c}
                  className={`h-6 w-6 rounded-md border border-black/15 ${value?.toLowerCase() === c ? "ring-2 ring-[#2563eb] ring-offset-1" : ""}`}
                  style={{ background: c }}
                  onClick={() => {
                    onChange(c);
                    setOpen(false);
                  }}
                />
              ))}
            </div>
            <label className="mt-2.5 flex cursor-pointer items-center gap-2 rounded-md border border-[#e2e8f0] px-2 py-1.5 text-[12px] text-[#334155] hover:bg-[#f8fafc]">
              <input
                type="color"
                value={value ?? "#000000"}
                onChange={(e) => onChange(e.target.value)}
                className="h-5 w-6 cursor-pointer border-0 bg-transparent p-0"
              />
              Custom colour
            </label>
          </div>
        </>
      )}
    </div>
  );
}
