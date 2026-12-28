import type { SiteMap } from './types';

const DB_NAME = 'sitemap-recorder';
let dbPromise: Promise<IDBDatabase> | null = null;

function open(): Promise<IDBDatabase> {
  if (!dbPromise) {
    dbPromise = new Promise((resolve, reject) => {
      const req = indexedDB.open(DB_NAME, 1);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains('maps')) db.createObjectStore('maps');
        if (!db.objectStoreNames.contains('shots')) db.createObjectStore('shots');
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  }
  return dbPromise;
}

function tx<T>(
  store: 'maps' | 'shots',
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

export const getMapRecord = (origin: string) =>
  tx<SiteMap | undefined>('maps', 'readonly', (s) => s.get(origin));
export const putMapRecord = (map: SiteMap) =>
  tx('maps', 'readwrite', (s) => s.put(map, map.origin));
export const deleteMapRecord = (origin: string) => tx('maps', 'readwrite', (s) => s.delete(origin));
export const listOrigins = () =>
  tx<IDBValidKey[]>('maps', 'readonly', (s) => s.getAllKeys()).then((k) => k as string[]);

export const putShotBlob = (id: string, blob: Blob) =>
  tx('shots', 'readwrite', (s) => s.put(blob, id));
export const getShotBlob = (id: string) =>
  tx<Blob | undefined>('shots', 'readonly', (s) => s.get(id));
export const deleteShotBlob = (id: string) => tx('shots', 'readwrite', (s) => s.delete(id));
