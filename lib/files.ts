/**
 * The raw captures of the studio's project, kept in IndexedDB so a draft
 * survives a reload. Nothing here leaves the browser.
 */

const DB_NAME = "appshots";
const STORE = "files";
const PREFIX = "capture:";

let dbPromise: Promise<IDBDatabase> | null = null;

function openDb(): Promise<IDBDatabase> {
  if (!dbPromise) {
    dbPromise = new Promise((resolve, reject) => {
      const req = indexedDB.open(DB_NAME, 1);
      req.onupgradeneeded = () => req.result.createObjectStore(STORE);
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
    dbPromise.catch(() => { dbPromise = null; });
  }
  return dbPromise;
}

async function tx<T>(mode: IDBTransactionMode, fn: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const req = fn(db.transaction(STORE, mode).objectStore(STORE));
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

/** Every stored capture, by shot key. Empty when storage is unavailable (private mode). */
export async function loadCaptures(): Promise<Record<string, Blob>> {
  try {
    const range = IDBKeyRange.bound(PREFIX, `${PREFIX}￿`);
    const [keys, values] = await Promise.all([
      tx("readonly", (s) => s.getAllKeys(range)),
      tx("readonly", (s) => s.getAll(range)),
    ]);
    return Object.fromEntries(keys.map((k, i) => [String(k).slice(PREFIX.length), values[i] as Blob]));
  } catch {
    return {};
  }
}

export async function saveCapture(key: string, file: Blob): Promise<void> {
  try {
    await tx("readwrite", (s) => s.put(file, PREFIX + key));
  } catch {
    // The studio keeps working from memory.
  }
}

export async function deleteCapture(key: string): Promise<void> {
  try {
    await tx("readwrite", (s) => s.delete(PREFIX + key));
  } catch {
    // Nothing to delete.
  }
}

/** Removes everything, including what earlier versions of the app stored. */
export async function clearCaptures(): Promise<void> {
  try {
    await tx("readwrite", (s) => s.clear());
  } catch {
    // Nothing to clear.
  }
}
