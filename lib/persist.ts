import type { DocumentInfo, EditorElement, EditorPage, SourceDoc } from "@/types";

/**
 * Autosave of the current session in IndexedDB (local to this browser only).
 * Source bytes are written once per source; the small page/element state is
 * rewritten on every change.
 */

const DB_NAME = "pdf-editor";
const DB_VERSION = 1;
const SESSION_KEY = "current";

interface SessionRecord {
  id: string;
  doc: DocumentInfo;
  sourceIds: string[];
  pages: EditorPage[];
  elements: EditorElement[];
  savedAt: number;
}

export interface SavedSessionSummary {
  fileName: string;
  savedAt: number;
  pageCount: number;
  elementCount: number;
}

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === "undefined") return reject(new Error("IndexedDB unavailable"));
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains("sources")) db.createObjectStore("sources", { keyPath: "id" });
      if (!db.objectStoreNames.contains("sessions")) db.createObjectStore("sessions", { keyPath: "id" });
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

function tx<T>(db: IDBDatabase, stores: string[], mode: IDBTransactionMode, fn: (t: IDBTransaction) => IDBRequest<T> | void): Promise<T | undefined> {
  return new Promise((resolve, reject) => {
    const t = db.transaction(stores, mode);
    let result: T | undefined;
    const req = fn(t);
    if (req) req.onsuccess = () => (result = req.result);
    t.oncomplete = () => resolve(result);
    t.onerror = () => reject(t.error);
    t.onabort = () => reject(t.error);
  });
}

const writtenSources = new Set<string>();

export async function saveSession(doc: DocumentInfo, sources: Record<string, SourceDoc>, pages: EditorPage[], elements: EditorElement[]) {
  const db = await openDb();
  try {
    const usedIds = [...new Set(pages.map((p) => p.sourceId).filter((x): x is string => !!x))];
    const missing = usedIds.filter((id) => !writtenSources.has(id) && sources[id]);
    if (missing.length) {
      await tx(db, ["sources"], "readwrite", (t) => {
        // Never persist document passwords: they are asked for again on resume.
        for (const id of missing) t.objectStore("sources").put({ ...sources[id], password: undefined });
      });
      missing.forEach((id) => writtenSources.add(id));
    }
    const record: SessionRecord = { id: SESSION_KEY, doc, sourceIds: Object.keys(sources), pages, elements, savedAt: Date.now() };
    await tx(db, ["sessions"], "readwrite", (t) => t.objectStore("sessions").put(record));
  } finally {
    db.close();
  }
}

export async function loadSessionSummary(): Promise<SavedSessionSummary | null> {
  try {
    const db = await openDb();
    try {
      const rec = await tx<SessionRecord>(db, ["sessions"], "readonly", (t) => t.objectStore("sessions").get(SESSION_KEY));
      if (!rec) return null;
      return { fileName: rec.doc.fileName, savedAt: rec.savedAt, pageCount: rec.pages.length, elementCount: rec.elements.length };
    } finally {
      db.close();
    }
  } catch {
    return null;
  }
}

export async function loadSession(): Promise<{ doc: DocumentInfo; sources: SourceDoc[]; pages: EditorPage[]; elements: EditorElement[] } | null> {
  const db = await openDb();
  try {
    const rec = await tx<SessionRecord>(db, ["sessions"], "readonly", (t) => t.objectStore("sessions").get(SESSION_KEY));
    if (!rec) return null;
    const sources: SourceDoc[] = [];
    for (const id of rec.sourceIds) {
      const s = await tx<SourceDoc>(db, ["sources"], "readonly", (t) => t.objectStore("sources").get(id));
      if (s) {
        sources.push(s);
        writtenSources.add(s.id);
      }
    }
    const have = new Set(sources.map((s) => s.id));
    if (rec.pages.some((p) => p.sourceId && !have.has(p.sourceId))) return null;
    return { doc: rec.doc, sources, pages: rec.pages, elements: rec.elements };
  } finally {
    db.close();
  }
}

export async function clearSession() {
  writtenSources.clear();
  try {
    const db = await openDb();
    try {
      await tx(db, ["sessions", "sources"], "readwrite", (t) => {
        t.objectStore("sessions").clear();
        t.objectStore("sources").clear();
      });
    } finally {
      db.close();
    }
  } catch {
    /* nothing saved */
  }
}
