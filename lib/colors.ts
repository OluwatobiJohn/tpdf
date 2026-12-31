export function parseHex(hex: string): { r: number; g: number; b: number } {
  let m = hex.trim().replace(/^#/, "");
  if (m.length === 3) m = m.split("").map((c) => c + c).join("");
  const n = parseInt(m.slice(0, 6), 16);
  if (!Number.isFinite(n)) return { r: 0, g: 0, b: 0 };
  return { r: (n >> 16) & 255, g: (n >> 8) & 255, b: n & 255 };
}

export function toHex(r: number, g: number, b: number) {
  const h = (v: number) => Math.round(Math.min(255, Math.max(0, v))).toString(16).padStart(2, "0");
  return `#${h(r)}${h(g)}${h(b)}`;
}

export const TEXT_COLORS = ["#111111", "#4b5563", "#1d4ed8", "#0f766e", "#15803d", "#b91c1c", "#c2410c", "#7c3aed", "#db2777", "#ffffff"];
export const SHAPE_COLORS = ["#d93025", "#1d4ed8", "#15803d", "#111111", "#f59e0b", "#7c3aed", "#ffffff"];
export const HIGHLIGHT_COLORS = ["#ffe234", "#a7f3d0", "#bae6fd", "#fbcfe8", "#fed7aa"];
