import type { PageDoc } from './types';

const DB_NAME = 'sitemap-recorder';
const STORE = 'docs';
let dbPromise: Promise<IDBDatabase> | null = null;

function open(): Promise<IDBDatabase> {
  if (!dbPromise) {
    dbPromise = new Promise((resolve, reject) => {
      const req = indexedDB.open(DB_NAME, 2);
      req.onupgradeneeded = () => {
        const db = req.result;
        // earlier versions kept a site map and screenshots here; this tool keeps one record per page
        for (const old of ['maps', 'shots']) {
          if (db.objectStoreNames.contains(old)) db.deleteObjectStore(old);
        }
        if (!db.objectStoreNames.contains(STORE)) db.createObjectStore(STORE);
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  }
  return dbPromise;
}

function tx<T>(mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  return open().then(
    (db) =>
      new Promise<T>((resolve, reject) => {
        const t = db.transaction(STORE, mode);
        const req = fn(t.objectStore(STORE));
        t.oncomplete = () => resolve(req.result);
        t.onerror = () => reject(t.error);
        t.onabort = () => reject(t.error);
      }),
  );
}

export const getDocRecord = (key: string) => tx<PageDoc | undefined>('readonly', (s) => s.get(key));
export const putDocRecord = (doc: PageDoc) => tx('readwrite', (s) => s.put(doc, doc.key));
export const deleteDocRecord = (key: string) => tx('readwrite', (s) => s.delete(key));
