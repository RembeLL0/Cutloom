// Tarayıcının kendi veritabanı (IndexedDB): uygulama kapanınca da kalır
const NAME = 'editlab', VER = 1;
let dbp = null;

function open() {
  dbp ??= new Promise((ok, no) => {
    const r = indexedDB.open(NAME, VER);
    r.onupgradeneeded = () => {
      const d = r.result;
      d.createObjectStore('media', { keyPath: 'id' });
      d.createObjectStore('blobs');
      d.createObjectStore('kv');
    };
    r.onsuccess = () => ok(r.result);
    r.onerror = () => no(r.error);
  });
  return dbp;
}

async function tx(store, mode, fn) {
  const d = await open();
  return new Promise((ok, no) => {
    const t = d.transaction(store, mode);
    const req = fn(t.objectStore(store));
    t.oncomplete = () => ok(req?.result);
    t.onerror = () => no(t.error);
  });
}

export const dbGet = (store, key) => tx(store, 'readonly', (s) => s.get(key));
export const dbAll = (store) => tx(store, 'readonly', (s) => s.getAll());
export const dbPut = (store, val, key) => tx(store, 'readwrite', (s) => (key === undefined ? s.put(val) : s.put(val, key)));
export const dbDel = (store, key) => tx(store, 'readwrite', (s) => s.delete(key));

// tarayıcı yer açmak için silmesin
navigator.storage?.persist?.();
