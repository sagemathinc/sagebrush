// IndexedDB as copy-access.ts uses it, for suites that run without a browser: databases by name, each a Map of its
// stores. `hold.opened` is told of each open, and of which one, before it's answered; `log.puts` counts the writes.
export const dbs = new Map(), log = { puts: 0 };
/** (what writes waits for the one before, as in a real one) */
let writing = Promise.resolve();
export const hold = { opened: null };
const later = (run) => { const r = {}; setTimeout(async () => { try { await run(r); } catch (e) { r.error = e; r.onerror?.(); } }); return r; };
globalThis.indexedDB = {
  open: (name) => later(async (r) => {
    await hold.opened?.(name);
    const fresh = !dbs.has(name);
    if (fresh) dbs.set(name, new Map());
    const stores = dbs.get(name);
    r.result = {
      createObjectStore: (n) => stores.set(n, new Map()), close() {},
      transaction(_names, mode) {
        // (complete once no request is open any more, as a real one)
        let end;
        const before = mode === "readwrite" ? writing : Promise.resolve(), t = { open: 0 }, over = () => { if (!t.open) setTimeout(() => { if (!t.open) { end(); t.oncomplete?.(); } }); };
        const ended = new Promise((r) => (end = r));
        if (mode === "readwrite") writing = before.then(() => ended);
        const ask = (run) => { const q = {}; t.open++; before.then(() => setTimeout(() => { let bad = false; try { q.result = run(); } catch (e) { q.error = t.error = e; bad = true; } if (bad) { t.open--; end(); t.onabort?.(); return; } q.onsuccess?.(); t.open--; over(); })); return q; };
        t.objectStore = (n) => { const s = stores.get(n); return {
          get: (k) => ask(() => s.get(k)), getAllKeys: () => ask(() => [...s.keys()]), delete: (k) => ask(() => void s.delete(k)),
          put: (v, k) => ask(() => { log.puts++; s.set(k ?? v.host, v); }), add: (v, k) => ask(() => { if (s.has(k)) throw new Error("there is one"); s.set(k, v); }),
        }; };
        return t;
      },
    };
    // (one that gives up making it has none after that, and is told so)
    let no = false;
    if (fresh) { r.transaction = { abort: () => { no = true; } }; r.onupgradeneeded?.(); r.transaction = null; }
    if (no) { dbs.delete(name); r.error = new Error("aborted"); r.onerror?.({ preventDefault() {} }); return; }
    r.onsuccess?.();
  }),
  databases: async () => [...dbs.keys()].map((name) => ({ name })),
  deleteDatabase: (name) => later(async (r) => { dbs.delete(name); r.onsuccess?.(); }),
};
