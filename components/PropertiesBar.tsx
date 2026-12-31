"use client";

import type { EditorElement, FontKey, ImageElement, InkElement, MarkElement, MarkSymbol, ShapeElement, TextAlign, TextElement } from "@/types";
import { useEditorStore } from "@/lib/store";
import { FONTS, FONT_KEYS, hasFace } from "@/lib/fonts";
import { DATE_FORMATS, elementLabel } from "@/lib/elements";
import { HIGHLIGHT_COLORS, SHAPE_COLORS, TEXT_COLORS } from "@/lib/colors";
import ColorPicker from "@/components/ColorPicker";
import {
  IconAlignCenter,
  IconAlignLeft,
  IconAlignRight,
  IconBold,
  IconCheck,
  IconCopy,
  IconCross,
  IconDot,
  IconItalic,
  IconLayers,
  IconTrash,
  IconUnderline,
} from "@/components/icons";

const SIZES = [6, 7, 8, 9, 10, 11, 12, 14, 16, 18, 20, 24, 28, 32, 36, 48, 60, 72];

function Toggle({ active, onClick, title, children, disabled }: { active?: boolean; onClick: () => void; title: string; children: React.ReactNode; disabled?: boolean }) {
  return (
    <button
      type="button"
      title={title}
      aria-label={title}
      aria-pressed={active}
      disabled={disabled}
      onMouseDown={(e) => e.preventDefault()} // keep focus (and the caret) in the text box
      onClick={onClick}
      className={`flex h-8 w-8 items-center justify-center rounded-md transition-colors disabled:cursor-not-allowed disabled:opacity-30 ${
        active ? "bg-[#dbeafe] text-[#1d4ed8]" : "text-[#334155] hover:bg-[#f1f5f9]"
      }`}
    >
      {children}
    </button>
  );
}

function Divider() {
  return <div className="mx-1 h-6 w-px shrink-0 bg-[#e2e8f0]" />;
}

function Select({ value, onChange, title, children, className = "" }: { value: string; onChange: (v: string) => void; title: string; children: React.ReactNode; className?: string }) {
  return (
    <select
      title={title}
      aria-label={title}
      value={value}
      onChange={(e) => onChange(e.target.value)}
      className={`h-8 cursor-pointer rounded-md border border-[#e2e8f0] bg-white px-2 text-[13px] text-[#0f172a] outline-none hover:border-[#cbd5e1] focus:border-[#93c5fd] ${className}`}
    >
      {children}
    </select>
  );
}

function OpacitySlider({ value, onChange }: { value: number; onChange: (v: number, commit: boolean) => void }) {
  const beginChange = useEditorStore((s) => s.beginChange);
  const endChange = useEditorStore((s) => s.endChange);
  return (
    <label className="flex items-center gap-2 px-1 text-[12px] text-[#475569]" title="Opacity">
      Opacity
      <input
        type="range"
        min={10}
        max={100}
        step={5}
        value={Math.round(value * 100)}
        onPointerDown={() => beginChange()}
        onPointerUp={() => endChange()}
        onChange={(e) => onChange(Number(e.target.value) / 100, false)}
        className="w-20 accent-[#2563eb]"
      />
      <span className="w-8 tabular-nums">{Math.round(value * 100)}%</span>
    </label>
  );
}

function TextControls({
  style,
  onChange,
  el,
}: {
  style: Pick<TextElement, "font" | "fontSize" | "color" | "bold" | "italic" | "underline" | "align">;
  onChange: (patch: Partial<TextElement>) => void;
  el?: TextElement;
}) {
  const boldOk = hasFace(style.font, true, style.italic);
  const italicOk = hasFace(style.font, style.bold, true);
  return (
    <>
      <Select title="Font" value={style.font} onChange={(v) => onChange({ font: v as FontKey })} className="w-[132px]">
        {FONT_KEYS.map((k) => (
          <option key={k} value={k} style={{ fontFamily: `"${FONTS[k].css}"` }}>
            {FONTS[k].label}
          </option>
        ))}
      </Select>
      <div className="flex items-center">
        <input
          type="number"
          min={4}
          max={200}
          step={0.5}
          title="Font size (pt)"
          aria-label="Font size"
          value={style.fontSize}
          onChange={(e) => {
            const v = Number(e.target.value);
            if (v >= 4 && v <= 200) onChange({ fontSize: v });
          }}
          className="h-8 w-[52px] rounded-l-md border border-[#e2e8f0] px-2 text-[13px] tabular-nums outline-none focus:border-[#93c5fd]"
        />
        <select
          aria-label="Font size presets"
          title="Font size presets"
          value=""
          onChange={(e) => e.target.value && onChange({ fontSize: Number(e.target.value) })}
          className="h-8 w-6 cursor-pointer rounded-r-md border border-l-0 border-[#e2e8f0] bg-white text-[12px] outline-none"
        >
          <option value="" />
          {SIZES.map((s) => (
            <option key={s} value={s}>
              {s}
            </option>
          ))}
        </select>
      </div>
      <Divider />
      <Toggle title="Bold (⌘B)" active={style.bold} disabled={!boldOk && !style.bold} onClick={() => onChange({ bold: !style.bold })}>
        <IconBold size={16} strokeWidth={2.2} />
      </Toggle>
      <Toggle title="Italic (⌘I)" active={style.italic} disabled={!italicOk && !style.italic} onClick={() => onChange({ italic: !style.italic })}>
        <IconItalic size={16} />
      </Toggle>
      <Toggle title="Underline (⌘U)" active={style.underline} onClick={() => onChange({ underline: !style.underline })}>
        <IconUnderline size={16} />
      </Toggle>
      <ColorPicker title="Text colour" variant="text" value={style.color} colors={TEXT_COLORS} onChange={(c) => c && onChange({ color: c })} />
      <Divider />
      {(["left", "center", "right"] as TextAlign[]).map((a) => (
        <Toggle key={a} title={`Align ${a}`} active={style.align === a} onClick={() => onChange({ align: a })}>
          {a === "left" ? <IconAlignLeft size={16} /> : a === "center" ? <IconAlignCenter size={16} /> : <IconAlignRight size={16} />}
        </Toggle>
      ))}
      {el && (
        <>
          <Divider />
          <ColorPicker
            title="Background"
            value={el.background}
            allowNone
            colors={["#ffffff", "#fef9c3", "#dbeafe", "#dcfce7", "#fee2e2", "#f1f5f9"]}
            onChange={(c) => onChange({ background: c })}
          />
          {el.role === "date" && (
            <Select
              title="Date format"
              value=""
              onChange={(id) => {
                const f = DATE_FORMATS.find((d) => d.id === id);
                if (!f) return;
                localStorage.setItem("pe.dateFormat", id);
                onChange({ text: f.format(new Date()) });
              }}
              className="w-[150px]"
            >
              <option value="">Date format…</option>
              {DATE_FORMATS.map((f) => (
                <option key={f.id} value={f.id}>
                  {f.label} — {f.format(new Date())}
                </option>
              ))}
            </Select>
          )}
        </>
      )}
    </>
  );
}

function ElementActions({ el }: { el: EditorElement }) {
  const duplicateElement = useEditorStore((s) => s.duplicateElement);
  const removeElement = useEditorStore((s) => s.removeElement);
  const reorderElement = useEditorStore((s) => s.reorderElement);
  return (
    <>
      <Divider />
      <Toggle title="Bring to front" onClick={() => reorderElement(el.id, "front")}>
        <IconLayers size={16} />
      </Toggle>
      <Toggle title="Duplicate (⌘D)" onClick={() => duplicateElement(el.id)}>
        <IconCopy size={16} />
      </Toggle>
      <Toggle title="Delete (Del)" onClick={() => removeElement(el.id)}>
        <span className="text-[#dc2626]">
          <IconTrash size={16} />
        </span>
      </Toggle>
    </>
  );
}

export default function PropertiesBar() {
  const selected = useEditorStore((s) => s.elements.find((e) => e.id === s.selectedId) ?? null);
  const tool = useEditorStore((s) => s.tool);
  const textStyle = useEditorStore((s) => s.textStyle);
  const drawStyle = useEditorStore((s) => s.drawStyle);
  const markColor = useEditorStore((s) => s.markColor);
  const setTextStyle = useEditorStore((s) => s.setTextStyle);
  const setDrawStyle = useEditorStore((s) => s.setDrawStyle);
  const setMarkColor = useEditorStore((s) => s.setMarkColor);
  const updateElement = useEditorStore((s) => s.updateElement);

  const update = <T extends EditorElement>(patch: Partial<T>, commit = true) => {
    if (selected) updateElement<T>(selected.id, patch, commit ? "commit" : "live");
  };

  let content: React.ReactNode = null;
  let label = "";

  if (selected?.type === "text") {
    label = elementLabel(selected);
    content = (
      <>
        <TextControls
          el={selected}
          style={selected}
          onChange={(patch) => {
            update<TextElement>(patch);
            const { text: _t, background: _b, ...style } = patch;
            if (Object.keys(style).length) setTextStyle(style);
          }}
        />
        <ElementActions el={selected} />
      </>
    );
  } else if (selected?.type === "shape") {
    const s = selected as ShapeElement;
    label = elementLabel(s);
    const isHighlight = s.role === "highlight";
    const isCover = s.role === "whiteout" || s.role === "cover";
    content = (
      <>
        <span className="px-1 text-[12px] text-[#475569]">Fill</span>
        <ColorPicker
          title="Fill colour"
          value={s.fill}
          allowNone={!isHighlight && !isCover}
          colors={isHighlight ? HIGHLIGHT_COLORS : isCover ? ["#ffffff", "#f8fafc", "#f1f5f9", "#fefce8", "#000000"] : SHAPE_COLORS}
          onChange={(c) => update<ShapeElement>({ fill: c })}
        />
        {!isHighlight && !isCover && (
          <>
            <span className="px-1 text-[12px] text-[#475569]">Border</span>
            <ColorPicker title="Border colour" variant="stroke" value={s.stroke} allowNone colors={SHAPE_COLORS} onChange={(c) => update<ShapeElement>({ stroke: c, strokeWidth: c && !s.strokeWidth ? 2 : s.strokeWidth })} />
            <Select title="Border width" value={String(s.strokeWidth)} onChange={(v) => update<ShapeElement>({ strokeWidth: Number(v) })} className="w-[72px]">
              {[0.5, 1, 1.5, 2, 3, 4, 6, 8].map((w) => (
                <option key={w} value={w}>
                  {w} pt
                </option>
              ))}
            </Select>
          </>
        )}
        <Divider />
        <OpacitySlider value={s.opacity} onChange={(v, commit) => update<ShapeElement>({ opacity: v }, commit)} />
        <ElementActions el={s} />
      </>
    );
  } else if (selected?.type === "image") {
    const s = selected as ImageElement;
    label = elementLabel(s);
    content = (
      <>
        <OpacitySlider value={s.opacity} onChange={(v, commit) => update<ImageElement>({ opacity: v }, commit)} />
        <span className="px-2 text-[12px] text-[#64748b]">Drag a corner to resize (keeps proportions)</span>
        <ElementActions el={s} />
      </>
    );
  } else if (selected?.type === "mark") {
    const s = selected as MarkElement;
    label = elementLabel(s);
    content = (
      <>
        {(["check", "cross", "dot"] as MarkSymbol[]).map((sym) => (
          <Toggle key={sym} title={sym} active={s.symbol === sym} onClick={() => update<MarkElement>({ symbol: sym })}>
            {sym === "check" ? <IconCheck size={16} /> : sym === "cross" ? <IconCross size={16} /> : <IconDot size={16} />}
          </Toggle>
        ))}
        <ColorPicker title="Colour" value={s.color} colors={TEXT_COLORS} onChange={(c) => c && (update<MarkElement>({ color: c }), setMarkColor(c))} />
        <ElementActions el={s} />
      </>
    );
  } else if (selected?.type === "ink") {
    const s = selected as InkElement;
    label = elementLabel(s);
    content = (
      <>
        <ColorPicker title="Colour" value={s.color} colors={SHAPE_COLORS} onChange={(c) => c && update<InkElement>({ color: c })} />
        <Select title="Thickness" value={String(s.strokeWidth)} onChange={(v) => update<InkElement>({ strokeWidth: Number(v) })} className="w-[72px]">
          {[0.75, 1, 1.5, 2, 3, 4, 6, 8].map((w) => (
            <option key={w} value={w}>
              {w} pt
            </option>
          ))}
        </Select>
        <Divider />
        <OpacitySlider value={s.opacity} onChange={(v, commit) => update<InkElement>({ opacity: v }, commit)} />
        <ElementActions el={s} />
      </>
    );
  } else if (tool === "text" || tool === "date") {
    label = tool === "date" ? "New date" : "New text";
    content = <TextControls style={textStyle} onChange={setTextStyle} />;
  } else if (tool === "draw") {
    label = "Pen";
    content = (
      <>
        <ColorPicker title="Pen colour" value={drawStyle.color} colors={SHAPE_COLORS} onChange={(c) => c && setDrawStyle({ color: c })} />
        <Select title="Thickness" value={String(drawStyle.strokeWidth)} onChange={(v) => setDrawStyle({ strokeWidth: Number(v) })} className="w-[72px]">
          {[0.75, 1, 1.5, 2, 3, 4, 6, 8].map((w) => (
            <option key={w} value={w}>
              {w} pt
            </option>
          ))}
        </Select>
        <span className="px-2 text-[12px] text-[#64748b]">Draw on the page. Strokes in a row become one drawing.</span>
      </>
    );
  } else if (tool === "check" || tool === "cross" || tool === "dot") {
    label = "Mark";
    content = (
      <>
        <ColorPicker title="Colour" value={markColor} colors={TEXT_COLORS} onChange={(c) => c && setMarkColor(c)} />
        <span className="px-2 text-[12px] text-[#64748b]">Click a box on the page to tick it.</span>
      </>
    );
  } else if (tool === "editText") {
    label = "Edit text";
    content = (
      <span
        className="px-1 text-[12px] text-[#475569]"
        title="The original words are covered on the page, but they remain in the file's data. To truly remove sensitive text, use a redaction tool."
      >
        Click any line of text in the document to change it.
      </span>
    );
  } else if (tool === "whiteout" || tool === "highlight" || tool === "rect" || tool === "ellipse") {
    label = tool === "whiteout" ? "Whiteout" : tool === "highlight" ? "Highlight" : "Shape";
    content = <span className="px-1 text-[12px] text-[#475569]">Drag on the page to draw{tool === "whiteout" ? " over anything you want to hide (covered visually; not a secure redaction)" : ""}.</span>;
  }

  if (!content) return null;
  return (
    <div className="pointer-events-none absolute inset-x-0 top-3 z-30 flex justify-center px-3">
      <div
        className="pointer-events-auto flex max-w-full items-center gap-1 overflow-x-auto rounded-xl border border-[#e2e8f0] bg-white/95 px-2 py-1.5 shadow-[0_8px_28px_rgba(15,23,42,0.14)] backdrop-blur"
        onMouseDown={(e) => {
          // Clicking the bar must not blur the text being edited (unless it's a form control).
          const t = e.target as HTMLElement;
          if (!t.closest("input,select,label")) e.preventDefault();
        }}
      >
        <span className="mr-1 whitespace-nowrap rounded-md bg-[#f1f5f9] px-2 py-1 text-[11px] font-semibold uppercase tracking-[0.05em] text-[#475569]">{label}</span>
        {content}
      </div>
    </div>
  );
}
