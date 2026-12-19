// Pictures of painted random maps, kept in the browser (IndexedDB) so a reload or Continue opens the same map at once
// instead of painting it again. Keyed by the painter's version, the map number and the width; only the last few are kept.
const DB = 'fjallmark-terrain', STORE = 'maps', KEEP = 4;
interface Entry { key: string; at: number; land: Blob; snow: Blob }

function open(): Promise<IDBDatabase> {
  return new Promise((ok, fail) => {
    if (typeof indexedDB === 'undefined') { fail(new Error('no indexedDB')); return; }
    const r = indexedDB.open(DB, 1);
    r.onupgradeneeded = () => { r.result.createObjectStore(STORE, { keyPath: 'key' }); };
    r.onsuccess = () => ok(r.result); r.onerror = () => fail(r.error);
  });
}
const req = <T>(r: IDBRequest<T>): Promise<T> => new Promise((ok, fail) => { r.onsuccess = () => ok(r.result); r.onerror = () => fail(r.error); });

export async function cachedMap(key: string): Promise<{ land: Blob; snow: Blob } | null> {
  const db = await open();
  try { const e = await req(db.transaction(STORE).objectStore(STORE).get(key)) as Entry | undefined; return e ? { land: e.land, snow: e.snow } : null; }
  finally { db.close(); }
}
export async function storeMap(key: string, land: Blob, snow: Blob): Promise<void> {
  const db = await open();
  try {
    const st = db.transaction(STORE, 'readwrite').objectStore(STORE);
    await req(st.put({ key, at: Date.now(), land, snow } satisfies Entry));
    const all = (await req(db.transaction(STORE).objectStore(STORE).getAll())) as Entry[];
    const old = all.sort((a, b) => b.at - a.at).slice(KEEP);
    if (old.length) { const d = db.transaction(STORE, 'readwrite').objectStore(STORE); for (const e of old) d.delete(e.key); }
  } finally { db.close(); }
}
