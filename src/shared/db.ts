import { Canvas, normalizeCanvas } from './canvas';
import type { PageDoc } from './types';

const DB_NAME = 'sitemap-recorder';
/** the marks of each page, by page key */
const DOCS = 'docs';
/** the canvas (one record, key "main"); the store keeps the name it had as the "IA" */
const CANVAS = 'ia';
/** the annotated picture of each page on the canvas, by `cardId|platform` */
const SHOTS = 'shots';
let dbPromise: Promise<IDBDatabase> | null = null;

function open(): Promise<IDBDatabase> {
  if (!dbPromise) {
    dbPromise = new Promise((resolve, reject) => {
      const req = indexedDB.open(DB_NAME, 3);
      req.onupgradeneeded = () => {
        const db = req.result;
        // earlier versions kept a site map and thumbnails here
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

// ---------------------------------------------------------------- page marks

export const getDocRecord = (key: string) =>
  tx<PageDoc | undefined>(DOCS, 'readonly', (s) => s.get(key));
export const putDocRecord = (doc: PageDoc) => tx(DOCS, 'readwrite', (s) => s.put(doc, doc.key));
export const deleteDocRecord = (key: string) => tx(DOCS, 'readwrite', (s) => s.delete(key));

// ---------------------------------------------------------------- the canvas

/** The stored canvas, brought up to date (records of the first, tree-shaped version included). */
export async function getCanvasRecord(): Promise<Canvas | undefined> {
  const raw = await tx<unknown>(CANVAS, 'readonly', (s) => s.get('main'));
  return raw ? normalizeCanvas(raw) : undefined;
}
export const putCanvasRecord = (canvas: Canvas) =>
  tx(CANVAS, 'readwrite', (s) => s.put(canvas, 'main'));
export const clearCanvasRecord = () => tx(CANVAS, 'readwrite', (s) => s.clear());

export const getShot = (key: string) => tx<Blob | undefined>(SHOTS, 'readonly', (s) => s.get(key));
export const putShot = (key: string, blob: Blob) => tx(SHOTS, 'readwrite', (s) => s.put(blob, key));
export const deleteShot = (key: string) => tx(SHOTS, 'readwrite', (s) => s.delete(key));
export const clearShots = () => tx(SHOTS, 'readwrite', (s) => s.clear());
