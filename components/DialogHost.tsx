"use client";

import { useEffect, useRef, useState } from "react";
import { useDialogStore } from "@/lib/dialogs";
import { useToastStore } from "@/lib/toast";
import { IconInfo, IconX } from "@/components/icons";

function Modal({ children, onCancel, label }: { children: React.ReactNode; onCancel: () => void; label: string }) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.stopPropagation();
        onCancel();
      }
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [onCancel]);
  return (
    <div
      className="fixed inset-0 z-[90] flex items-center justify-center bg-[#0f172a]/45 p-4 backdrop-blur-[2px]"
      role="dialog"
      aria-modal="true"
      aria-label={label}
      onMouseDown={onCancel}
    >
      <div
        className="w-[420px] max-w-full rounded-2xl bg-white p-5 shadow-[0_24px_60px_-12px_rgba(15,23,42,0.35)]"
        onMouseDown={(e) => e.stopPropagation()}
      >
        {children}
      </div>
    </div>
  );
}

function PasswordDialog({ fileName, incorrect, resolve }: { fileName: string; incorrect: boolean; resolve: (v: string | null) => void }) {
  const close = useDialogStore((s) => s.close);
  const [value, setValue] = useState("");
  const [show, setShow] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  useEffect(() => inputRef.current?.focus(), []);
  const done = (v: string | null) => {
    close();
    resolve(v);
  };
  return (
    <Modal onCancel={() => done(null)} label="Password required">
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (value) done(value);
        }}
      >
        <h3 className="text-[16px] font-semibold text-[#101828]">Password required</h3>
        <p className="mt-1 break-words text-[13px] text-[#475467]">
          <span className="font-medium text-[#344054]">{fileName}</span> is protected. Enter its password to open it.
        </p>
        <div className="relative mt-4">
          <input
            ref={inputRef}
            type={show ? "text" : "password"}
            value={value}
            onChange={(e) => setValue(e.target.value)}
            autoComplete="off"
            className={`h-10 w-full rounded-lg border px-3 pr-16 text-[14px] outline-none focus:ring-2 ${
              incorrect ? "border-[#fda29b] focus:ring-[#f04438]/20" : "border-[#d0d5dd] focus:border-[#2563eb] focus:ring-[#2563eb]/20"
            }`}
            placeholder="Password"
          />
          <button
            type="button"
            onClick={() => setShow((s) => !s)}
            className="absolute right-2 top-1/2 -translate-y-1/2 rounded px-1.5 py-0.5 text-[12px] text-[#475467] hover:bg-[#f2f4f7]"
          >
            {show ? "Hide" : "Show"}
          </button>
        </div>
        {incorrect && <p className="mt-1.5 text-[12px] text-[#b42318]">That password didn&apos;t work. Try again.</p>}
        <div className="mt-5 flex justify-end gap-2">
          <button type="button" onClick={() => done(null)} className="h-9 rounded-lg border border-[#d0d5dd] px-3.5 text-[13px] font-medium text-[#344054] hover:bg-[#f9fafb]">
            Skip file
          </button>
          <button type="submit" disabled={!value} className="h-9 rounded-lg bg-[#2563eb] px-4 text-[13px] font-semibold text-white hover:bg-[#1d4ed8] disabled:opacity-50">
            Open
          </button>
        </div>
      </form>
    </Modal>
  );
}

export function DialogHost() {
  const dialog = useDialogStore((s) => s.dialog);
  const close = useDialogStore((s) => s.close);
  const confirmRef = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (dialog?.kind === "confirm") confirmRef.current?.focus();
  }, [dialog]);

  if (!dialog) return null;
  if (dialog.kind === "password") {
    return <PasswordDialog key={`${dialog.fileName}-${dialog.incorrect}`} fileName={dialog.fileName} incorrect={dialog.incorrect} resolve={dialog.resolve} />;
  }
  const done = (v: boolean) => {
    close();
    dialog.resolve(v);
  };
  return (
    <Modal onCancel={() => done(false)} label={dialog.title}>
      <h3 className="text-[16px] font-semibold text-[#101828]">{dialog.title}</h3>
      <p className="mt-1.5 text-[13px] leading-relaxed text-[#475467]">{dialog.message}</p>
      <div className="mt-5 flex justify-end gap-2">
        <button type="button" onClick={() => done(false)} className="h-9 rounded-lg border border-[#d0d5dd] px-3.5 text-[13px] font-medium text-[#344054] hover:bg-[#f9fafb]">
          Cancel
        </button>
        <button
          ref={confirmRef}
          type="button"
          onClick={() => done(true)}
          className={`h-9 rounded-lg px-4 text-[13px] font-semibold text-white ${dialog.danger ? "bg-[#d92d20] hover:bg-[#b42318]" : "bg-[#2563eb] hover:bg-[#1d4ed8]"}`}
        >
          {dialog.confirmLabel}
        </button>
      </div>
    </Modal>
  );
}

const TOAST_STYLES = {
  info: "border-[#d0d5dd] bg-white text-[#344054]",
  success: "border-[#abefc6] bg-[#f6fef9] text-[#067647]",
  error: "border-[#fecdca] bg-[#fffbfa] text-[#b42318]",
};

export function Toasts() {
  const toasts = useToastStore((s) => s.toasts);
  const dismiss = useToastStore((s) => s.dismiss);
  return (
    <div className="pointer-events-none fixed bottom-5 left-1/2 z-[100] flex w-[min(440px,calc(100vw-32px))] -translate-x-1/2 flex-col gap-2" aria-live="polite">
      {toasts.map((t) => (
        <div
          key={t.id}
          className={`pe-toast-in pointer-events-auto flex items-start gap-2.5 rounded-xl border px-3.5 py-2.5 text-[13px] shadow-[0_12px_32px_-8px_rgba(15,23,42,0.25)] ${TOAST_STYLES[t.kind]}`}
          role={t.kind === "error" ? "alert" : "status"}
        >
          <IconInfo size={16} className="mt-[1px] shrink-0" />
          <span className="min-w-0 flex-1 whitespace-pre-line break-words">{t.message}</span>
          <button type="button" onClick={() => dismiss(t.id)} className="-mr-1 shrink-0 rounded p-0.5 opacity-60 hover:opacity-100" aria-label="Dismiss">
            <IconX size={14} />
          </button>
        </div>
      ))}
    </div>
  );
}
