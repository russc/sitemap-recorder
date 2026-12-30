import type { Ia } from './ia';
import type { PageDoc } from './types';

const DB_NAME = 'sitemap-recorder';
/** the marks of each page, by page key */
const DOCS = 'docs';
/** the information architecture (one record, key "main") */
const IA = 'ia';
/** the annotated picture of each version in the IA, by `nodeId|slot` */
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
        for (const store of [DOCS, IA, SHOTS]) {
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

// ---------------------------------------------------------------- the IA

export const getIaRecord = () => tx<Ia | undefined>(IA, 'readonly', (s) => s.get('main'));
export const putIaRecord = (ia: Ia) => tx(IA, 'readwrite', (s) => s.put(ia, 'main'));
export const clearIaRecord = () => tx(IA, 'readwrite', (s) => s.clear());

export const getShot = (key: string) => tx<Blob | undefined>(SHOTS, 'readonly', (s) => s.get(key));
export const putShot = (key: string, blob: Blob) => tx(SHOTS, 'readwrite', (s) => s.put(blob, key));
export const deleteShot = (key: string) => tx(SHOTS, 'readwrite', (s) => s.delete(key));
export const clearShots = () => tx(SHOTS, 'readwrite', (s) => s.clear());
