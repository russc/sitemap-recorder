import { Canvas, LEGACY_CANVAS_ID, emptyCanvas, normalizeCanvas } from './canvas';
import type { PageDoc } from './types';

const DB_NAME = 'sitemap-recorder';
/** the marks of each page, by page key */
const DOCS = 'docs';
/** one record per canvas id, plus `__meta__` for the list and active canvas */
const CANVAS = 'ia';
/** annotated pictures, keyed by `canvasId|cardId|platform` */
const SHOTS = 'shots';

export const CANVAS_META_KEY = '__meta__';

export interface CanvasMeta {
  activeId: string;
  list: { id: string; title: string; updatedAt: number }[];
}

let dbPromise: Promise<IDBDatabase> | null = null;
let metaPromise: Promise<CanvasMeta> | null = null;

function open(): Promise<IDBDatabase> {
  if (!dbPromise) {
    dbPromise = new Promise((resolve, reject) => {
      const req = indexedDB.open(DB_NAME, 4);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (db.objectStoreNames.contains('maps')) db.deleteObjectStore('maps');
        for (const store of [DOCS, CANVAS, SHOTS]) {
          if (!db.objectStoreNames.contains(store)) db.createObjectStore(store);
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  }
  return dbPromise;
}

function tx<T>(
  store: string,
  mode: IDBTransactionMode,
  fn: (s: IDBObjectStore) => IDBRequest<T>,
): Promise<T> {
  return open().then(
    (db) =>
      new Promise<T>((resolve, reject) => {
        const t = db.transaction(store, mode);
        const req = fn(t.objectStore(store));
        t.oncomplete = () => resolve(req.result);
        t.onerror = () => reject(t.error);
        t.onabort = () => reject(t.error);
      }),
  );
}

function txAll<T>(stores: string[], mode: IDBTransactionMode, fn: (s: Record<string, IDBObjectStore>) => T) {
  return open().then(
    (db) =>
      new Promise<T>((resolve, reject) => {
        const t = db.transaction(stores, mode);
        const map: Record<string, IDBObjectStore> = {};
        for (const name of stores) map[name] = t.objectStore(name);
        const result = fn(map);
        t.oncomplete = () => resolve(result);
        t.onerror = () => reject(t.error);
        t.onabort = () => reject(t.error);
      }),
  );
}

// ---------------------------------------------------------------- page marks

export const getDocRecord = (key: string) =>
  tx<PageDoc | undefined>(DOCS, 'readonly', (s) => s.get(key));
export const putDocRecord = (doc: PageDoc) => tx(DOCS, 'readwrite', (s) => s.put(doc, doc.key));
export const deleteDocRecord = (key: string) => tx(DOCS, 'readwrite', (s) => s.delete(key));

// ---------------------------------------------------------------- canvases

async function readMetaRaw(): Promise<CanvasMeta | undefined> {
  return tx<CanvasMeta | undefined>(CANVAS, 'readonly', (s) => s.get(CANVAS_META_KEY));
}

async function writeMeta(meta: CanvasMeta): Promise<void> {
  metaPromise = Promise.resolve(meta);
  await tx(CANVAS, 'readwrite', (s) => s.put(meta, CANVAS_META_KEY));
}

async function migrateLegacyShots(canvasId: string): Promise<void> {
  const keys = await listShotKeys();
  for (const key of keys) {
    const parts = key.split('|');
    if (parts.length !== 2) continue;
    if (parts[1] !== 'web' && parts[1] !== 'mobile') continue;
    const blob = await getShot(key);
    if (!blob) continue;
    await putShot(`${canvasId}|${key}`, blob);
    await deleteShot(key);
  }
}

/** The canvas list and which one is active. Creates one canvas when the store is empty. */
export async function ensureCanvasMeta(): Promise<CanvasMeta> {
  if (metaPromise) return metaPromise;
  metaPromise = (async () => {
    let meta = await readMetaRaw();
    if (meta?.activeId && meta.list?.length) return meta;

    const legacy = await tx<unknown>(CANVAS, 'readonly', (s) => s.get(LEGACY_CANVAS_ID));
    const now = Date.now();
    if (legacy) {
      const canvas = normalizeCanvas(legacy);
      meta = {
        activeId: LEGACY_CANVAS_ID,
        list: [{ id: LEGACY_CANVAS_ID, title: canvas.title, updatedAt: canvas.updatedAt }],
      };
      await writeMeta(meta);
      await migrateLegacyShots(LEGACY_CANVAS_ID);
      return meta;
    }

    const canvas = emptyCanvas(undefined, now);
    const id = LEGACY_CANVAS_ID;
    await putCanvasRecord(id, canvas);
    meta = { activeId: id, list: [{ id, title: canvas.title, updatedAt: now }] };
    await writeMeta(meta);
    return meta;
  })();
  return metaPromise;
}

export async function setActiveCanvasId(id: string): Promise<void> {
  const meta = await ensureCanvasMeta();
  if (!meta.list.some((e) => e.id === id)) throw new Error('Unknown canvas.');
  meta.activeId = id;
  await writeMeta(meta);
}

export async function touchCanvasMeta(
  id: string,
  title: string,
  updatedAt: number,
): Promise<CanvasMeta> {
  const meta = await ensureCanvasMeta();
  const entry = meta.list.find((e) => e.id === id);
  if (entry) {
    entry.title = title;
    entry.updatedAt = updatedAt;
  } else {
    meta.list.push({ id, title, updatedAt });
  }
  meta.list.sort((a, b) => a.updatedAt - b.updatedAt || a.id.localeCompare(b.id));
  await writeMeta(meta);
  return meta;
}

export async function addCanvasMetaEntry(
  id: string,
  title: string,
  updatedAt: number,
): Promise<CanvasMeta> {
  const meta = await ensureCanvasMeta();
  if (meta.list.some((e) => e.id === id)) return meta;
  meta.list.push({ id, title, updatedAt });
  meta.list.sort((a, b) => a.updatedAt - b.updatedAt || a.id.localeCompare(b.id));
  await writeMeta(meta);
  return meta;
}

export async function removeCanvasMetaEntry(id: string): Promise<CanvasMeta> {
  const meta = await ensureCanvasMeta();
  meta.list = meta.list.filter((e) => e.id !== id);
  if (!meta.list.length) throw new Error('Cannot remove the last canvas.');
  if (meta.activeId === id) meta.activeId = meta.list[0]!.id;
  await writeMeta(meta);
  return meta;
}

export async function getCanvasRecord(id: string): Promise<Canvas | undefined> {
  const raw = await tx<unknown>(CANVAS, 'readonly', (s) => s.get(id));
  return raw ? normalizeCanvas(raw) : undefined;
}

export const putCanvasRecord = (id: string, canvas: Canvas) =>
  tx(CANVAS, 'readwrite', (s) => s.put(canvas, id));

export const deleteCanvasRecord = (id: string) =>
  tx(CANVAS, 'readwrite', (s) => s.delete(id));

export const getShot = (key: string) => tx<Blob | undefined>(SHOTS, 'readonly', (s) => s.get(key));
export const putShot = (key: string, blob: Blob) => tx(SHOTS, 'readwrite', (s) => s.put(blob, key));
export const deleteShot = (key: string) => tx(SHOTS, 'readwrite', (s) => s.delete(key));

export const listShotKeys = (): Promise<string[]> =>
  tx<string[]>(SHOTS, 'readonly', (s) => {
    const req = s.getAllKeys();
    return req as IDBRequest<string[]>;
  });

export async function deleteShotsForCanvas(canvasId: string): Promise<void> {
  const prefix = `${canvasId}|`;
  const keys = await listShotKeys();
  await txAll([SHOTS], 'readwrite', (stores) => {
    const s = stores[SHOTS]!;
    for (const key of keys) {
      if (key.startsWith(prefix)) s.delete(key);
    }
  });
}