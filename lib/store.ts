import { create } from "zustand";
import type { DocumentInfo, EditorElement, EditorPage, InkElement, SourceDoc, ToolId } from "@/types";
import { DEFAULT_TEXT_STYLE, newId, type TextStyle } from "@/lib/elements";
import { clamp, pageDisplaySize, zoomPercentToScale } from "@/lib/geometry";

type Snapshot = { pages: EditorPage[]; elements: EditorElement[] };

export type ZoomMode = "fit-width" | "fit-page" | "custom";

export const MIN_SCALE = zoomPercentToScale(25);
export const MAX_SCALE = zoomPercentToScale(500);

interface EditorState {
  doc: DocumentInfo | null;
  sources: Record<string, SourceDoc>;
  pages: EditorPage[];
  elements: EditorElement[];

  selectedId: string | null;
  /** Text element whose textarea currently has the caret. */
  editingId: string | null;
  tool: ToolId;
  textStyle: TextStyle;
  drawStyle: { color: string; strokeWidth: number };
  markColor: string;

  scale: number;
  zoomMode: ZoomMode;
  currentPage: number;
  scrollRequest: { index: number; nonce: number } | null;
  sidebarOpen: boolean;

  past: Snapshot[];
  future: Snapshot[];
  pending: Snapshot | null;
  /** Increments on every committed change (drives autosave and "unsaved" state). */
  revision: number;
  savedRevision: number;

  clipboard: EditorElement | null;

  loadDocument: (info: DocumentInfo, sources: SourceDoc[], pages: EditorPage[], elements?: EditorElement[]) => void;
  appendDocument: (sources: SourceDoc[], pages: EditorPage[], atIndex?: number) => void;
  closeDocument: () => void;
  setDocInfo: (patch: Partial<DocumentInfo>) => void;

  setTool: (tool: ToolId) => void;
  select: (id: string | null) => void;
  setEditing: (id: string | null) => void;
  setTextStyle: (patch: Partial<TextStyle>) => void;
  setDrawStyle: (patch: Partial<EditorState["drawStyle"]>) => void;
  setMarkColor: (color: string) => void;

  /** With `history: false` the caller must have opened a transaction with beginChange(). */
  addElement: (el: EditorElement, opts?: { select?: boolean; edit?: boolean; history?: boolean }) => void;
  /** "live" changes skip history; wrap them in beginChange/endChange. */
  updateElement: <T extends EditorElement>(id: string, patch: Partial<T>, mode?: "commit" | "live") => void;
  beginChange: () => void;
  endChange: () => void;
  /** Ends text editing: commits the transaction, or drops a text box that was left empty. */
  finishTextEdit: (id: string) => void;
  removeElement: (id: string) => void;
  duplicateElement: (id: string) => void;
  copySelection: () => void;
  paste: () => void;
  reorderElement: (id: string, where: "front" | "back") => void;
  nudge: (id: string, dx: number, dy: number, mode?: "commit" | "live") => void;

  rotatePage: (pageId: string, delta: 90 | -90) => void;
  deletePage: (pageId: string) => void;
  movePage: (from: number, to: number) => void;
  insertBlankPage: (afterIndex: number) => void;

  undo: () => void;
  redo: () => void;

  setScale: (scale: number, mode?: ZoomMode) => void;
  setZoomMode: (mode: ZoomMode) => void;
  setCurrentPage: (index: number) => void;
  requestScrollToPage: (index: number) => void;
  toggleSidebar: (open?: boolean) => void;
  markSaved: () => void;
}

const MAX_HISTORY = 100;

function snap(s: Pick<EditorState, "pages" | "elements">): Snapshot {
  return { pages: s.pages, elements: s.elements };
}

function sameItems<T>(a: T[], b: T[]) {
  return a === b || (a.length === b.length && a.every((x, i) => x === b[i]));
}

/** Pushes `before` (or the pending transaction start) onto the undo stack. */
function historyPatch(state: EditorState, before?: Snapshot) {
  const start = state.pending ?? before ?? snap(state);
  return {
    past: [...state.past, start].slice(-MAX_HISTORY),
    future: [] as Snapshot[],
    pending: null,
    revision: state.revision + 1,
  };
}

function rotatePoint90(cx: number, cy: number, w: number, h: number, delta: 90 | -90) {
  // Page of size w x h rotates; returns the point in the new (h x w) page.
  return delta === 90 ? { x: h - cy, y: cx } : { x: cy, y: w - cx };
}

function rotateInk(el: InkElement, delta: 90 | -90): Pick<InkElement, "strokes" | "baseWidth" | "baseHeight"> {
  const { baseWidth: w, baseHeight: h } = el;
  const strokes = el.strokes.map((s) => {
    const out: number[] = [];
    for (let i = 0; i < s.length; i += 2) {
      const p = rotatePoint90(s[i], s[i + 1], w, h, delta);
      out.push(p.x, p.y);
    }
    return out;
  });
  return { strokes, baseWidth: h, baseHeight: w };
}

const initialView = {
  selectedId: null,
  editingId: null,
  tool: "select" as ToolId,
  currentPage: 0,
  scrollRequest: null,
  past: [] as Snapshot[],
  future: [] as Snapshot[],
  pending: null,
  clipboard: null,
};

export const useEditorStore = create<EditorState>((set, get) => ({
  doc: null,
  sources: {},
  pages: [],
  elements: [],
  ...initialView,
  textStyle: DEFAULT_TEXT_STYLE,
  drawStyle: { color: "#1d4ed8", strokeWidth: 2 },
  markColor: "#111111",
  scale: zoomPercentToScale(100),
  zoomMode: "fit-width",
  sidebarOpen: true,
  revision: 0,
  savedRevision: 0,

  loadDocument: (info, sources, pages, elements = []) =>
    set({
      doc: info,
      sources: Object.fromEntries(sources.map((s) => [s.id, s])),
      pages,
      elements,
      ...initialView,
      zoomMode: "fit-width",
      revision: 0,
      savedRevision: 0,
    }),

  appendDocument: (sources, pages, atIndex) =>
    set((state) => {
      const at = atIndex === undefined ? state.pages.length : clamp(atIndex, 0, state.pages.length);
      const next = [...state.pages.slice(0, at), ...pages, ...state.pages.slice(at)];
      return {
        sources: { ...state.sources, ...Object.fromEntries(sources.map((s) => [s.id, s])) },
        pages: next,
        ...historyPatch(state),
      };
    }),

  closeDocument: () =>
    set({ doc: null, sources: {}, pages: [], elements: [], ...initialView, revision: 0, savedRevision: 0 }),

  setDocInfo: (patch) => set((s) => (s.doc ? { doc: { ...s.doc, ...patch } } : {})),

  setTool: (tool) => set({ tool, selectedId: tool === "select" ? get().selectedId : null, editingId: null }),
  select: (id) => set((s) => ({ selectedId: id, editingId: id && s.editingId === id ? id : null })),
  setEditing: (id) => set({ editingId: id, selectedId: id ?? get().selectedId }),
  setTextStyle: (patch) => set((s) => ({ textStyle: { ...s.textStyle, ...patch } })),
  setDrawStyle: (patch) => set((s) => ({ drawStyle: { ...s.drawStyle, ...patch } })),
  setMarkColor: (markColor) => set({ markColor }),

  addElement: (el, opts = {}) =>
    set((state) => ({
      elements: [...state.elements, el],
      selectedId: opts.select === false ? state.selectedId : el.id,
      editingId: opts.edit ? el.id : opts.select === false ? state.editingId : null,
      ...(opts.history === false ? { revision: state.revision + 1 } : historyPatch(state)),
    })),

  updateElement: (id, patch, mode = "commit") =>
    set((state) => {
      let changed = false;
      const elements = state.elements.map((e) => {
        if (e.id !== id) return e;
        for (const k of Object.keys(patch) as (keyof typeof patch)[]) {
          if ((e as any)[k] !== patch[k]) {
            changed = true;
            break;
          }
        }
        return changed ? ({ ...e, ...patch } as EditorElement) : e;
      });
      if (!changed) return {};
      if (mode === "live") return { elements };
      return { elements, ...historyPatch(state) };
    }),

  beginChange: () => set((s) => (s.pending ? {} : { pending: snap(s) })),

  endChange: () =>
    set((state) => {
      if (!state.pending) return {};
      const changed = !sameItems(state.pending.elements, state.elements) || !sameItems(state.pending.pages, state.pages);
      if (!changed) return { pending: null };
      return historyPatch(state);
    }),

  finishTextEdit: (id) => {
    const state = get();
    const el = state.elements.find((e) => e.id === id);
    if (state.editingId === id) set({ editingId: null });
    if (!el || el.type !== "text") {
      get().endChange();
      return;
    }
    if (el.text.trim() || el.background) {
      get().endChange();
      return;
    }
    // Empty box: remove it. If it only existed inside this transaction it
    // leaves no trace in history; clearing pre-existing text stays undoable.
    const existedBefore = !state.pending || state.pending.elements.some((e) => e.id === id);
    if (existedBefore && !state.pending) {
      get().removeElement(id);
      return;
    }
    set((s) => ({
      elements: s.elements.filter((e) => e.id !== id),
      selectedId: s.selectedId === id ? null : s.selectedId,
    }));
    get().endChange();
  },

  removeElement: (id) =>
    set((state) => {
      const target = state.elements.find((e) => e.id === id);
      if (!target) return {};
      const ids = new Set([id]);
      if (target.type === "text" && target.linkedId) ids.add(target.linkedId);
      return {
        elements: state.elements.filter((e) => !ids.has(e.id)),
        selectedId: state.selectedId && ids.has(state.selectedId) ? null : state.selectedId,
        editingId: state.editingId && ids.has(state.editingId) ? null : state.editingId,
        ...historyPatch(state),
      };
    }),

  duplicateElement: (id) => {
    const el = get().elements.find((e) => e.id === id);
    if (!el) return;
    const page = get().pages.find((p) => p.id === el.pageId);
    const size = page ? pageDisplaySize(page) : { width: Infinity, height: Infinity };
    const copy = {
      ...el,
      id: newId(),
      x: clamp(el.x + 12, 0, Math.max(0, size.width - el.width)),
      y: clamp(el.y + 12, 0, Math.max(0, size.height - el.height)),
    } as EditorElement;
    if (copy.type === "text") delete copy.linkedId;
    get().addElement(copy);
  },

  copySelection: () => {
    const { selectedId, elements } = get();
    const el = elements.find((e) => e.id === selectedId);
    if (el) set({ clipboard: el });
  },

  paste: () => {
    const { clipboard, pages, currentPage } = get();
    if (!clipboard) return;
    const page = pages[currentPage] ?? pages[0];
    if (!page) return;
    const size = pageDisplaySize(page);
    const sameSpot = clipboard.pageId !== page.id;
    const copy = {
      ...clipboard,
      id: newId(),
      pageId: page.id,
      x: clamp(clipboard.x + (sameSpot ? 0 : 12), 0, Math.max(0, size.width - clipboard.width)),
      y: clamp(clipboard.y + (sameSpot ? 0 : 12), 0, Math.max(0, size.height - clipboard.height)),
    } as EditorElement;
    if (copy.type === "text") delete copy.linkedId;
    get().addElement(copy);
    set({ clipboard: copy });
  },

  reorderElement: (id, where) =>
    set((state) => {
      const el = state.elements.find((e) => e.id === id);
      if (!el) return {};
      const rest = state.elements.filter((e) => e.id !== id);
      return { elements: where === "front" ? [...rest, el] : [el, ...rest], ...historyPatch(state) };
    }),

  nudge: (id, dx, dy, mode = "commit") => {
    const state = get();
    const el = state.elements.find((e) => e.id === id);
    const page = el && state.pages.find((p) => p.id === el.pageId);
    if (!el || !page) return;
    const size = pageDisplaySize(page);
    state.updateElement(id, {
      x: clamp(el.x + dx, 0, Math.max(0, size.width - el.width)),
      y: clamp(el.y + dy, 0, Math.max(0, size.height - el.height)),
    }, mode);
  },

  rotatePage: (pageId, delta) =>
    set((state) => {
      const page = state.pages.find((p) => p.id === pageId);
      if (!page) return {};
      const { width: w, height: h } = pageDisplaySize(page);
      const pages = state.pages.map((p) => (p.id === pageId ? { ...p, rotation: (p.rotation + delta + 360) % 360 } : p));
      // Keep elements attached to the same spot of the page content; boxes stay upright.
      const elements = state.elements.map((e) => {
        if (e.pageId !== pageId) return e;
        const c = rotatePoint90(e.x + e.width / 2, e.y + e.height / 2, w, h, delta);
        if (e.type === "ink") {
          const rotated = rotateInk(e, delta);
          const width = e.height;
          const height = e.width;
          return { ...e, ...rotated, width, height, x: c.x - width / 2, y: c.y - height / 2 };
        }
        return { ...e, x: clamp(c.x - e.width / 2, 0, Math.max(0, h - e.width)), y: clamp(c.y - e.height / 2, 0, Math.max(0, w - e.height)) };
      });
      return { pages, elements, ...historyPatch(state) };
    }),

  deletePage: (pageId) =>
    set((state) => {
      if (state.pages.length <= 1) return {};
      const index = state.pages.findIndex((p) => p.id === pageId);
      if (index < 0) return {};
      return {
        pages: state.pages.filter((p) => p.id !== pageId),
        elements: state.elements.filter((e) => e.pageId !== pageId),
        selectedId: null,
        editingId: null,
        currentPage: Math.min(state.currentPage, state.pages.length - 2),
        ...historyPatch(state),
      };
    }),

  movePage: (from, to) =>
    set((state) => {
      if (from === to || from < 0 || from >= state.pages.length) return {};
      const pages = [...state.pages];
      const [moved] = pages.splice(from, 1);
      pages.splice(clamp(to, 0, pages.length), 0, moved);
      return { pages, ...historyPatch(state) };
    }),

  insertBlankPage: (afterIndex) =>
    set((state) => {
      const ref = state.pages[afterIndex] ?? state.pages[state.pages.length - 1];
      const size = ref ? pageDisplaySize(ref) : { width: 612, height: 792 };
      const blank: EditorPage = {
        id: newId(),
        sourceId: null,
        sourceIndex: 0,
        view: [0, 0, size.width, size.height],
        baseRotation: 0,
        rotation: 0,
      };
      const pages = [...state.pages];
      pages.splice(afterIndex + 1, 0, blank);
      return { pages, ...historyPatch(state) };
    }),

  undo: () => {
    const state = get();
    if (state.pending) state.endChange();
    const { past, future } = get();
    if (past.length === 0) return;
    const previous = past[past.length - 1];
    set((s) => ({
      past: past.slice(0, -1),
      future: [snap(s), ...future].slice(0, MAX_HISTORY),
      pages: previous.pages,
      elements: previous.elements,
      selectedId: previous.elements.some((e) => e.id === s.selectedId) ? s.selectedId : null,
      editingId: null,
      revision: s.revision + 1,
    }));
  },

  redo: () => {
    const { future, past } = get();
    if (future.length === 0) return;
    const next = future[0];
    set((s) => ({
      future: future.slice(1),
      past: [...past, snap(s)].slice(-MAX_HISTORY),
      pages: next.pages,
      elements: next.elements,
      selectedId: next.elements.some((e) => e.id === s.selectedId) ? s.selectedId : null,
      editingId: null,
      revision: s.revision + 1,
    }));
  },

  setScale: (scale, mode = "custom") => set({ scale: clamp(scale, MIN_SCALE, MAX_SCALE), zoomMode: mode }),
  setZoomMode: (zoomMode) => set({ zoomMode }),
  setCurrentPage: (currentPage) => set((s) => (s.currentPage === currentPage ? {} : { currentPage })),
  requestScrollToPage: (index) => set({ scrollRequest: { index, nonce: Date.now() + Math.random() }, currentPage: index }),
  toggleSidebar: (open) => set((s) => ({ sidebarOpen: open ?? !s.sidebarOpen })),
  markSaved: () => set((s) => ({ savedRevision: s.revision })),
}));

export function hasUnsavedChanges() {
  const s = useEditorStore.getState();
  return s.revision !== s.savedRevision;
}
