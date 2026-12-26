// As much of IndexedDB as web/workspace/record-store.ts uses, in memory, for the tests of the sync that run in node: stores
// without key paths, keys that are strings, numbers or lists of them, get, getAll, getAllKeys, put, delete, one version. A
// transaction is all there or not at all; writers take turns. `full()`: true for a commit to be refused as by a full disk;
// `count`: the commits and what was written in all. A page that is gone: what it hadn't committed never happened (`gone`).
// Real browsers: test-my-files.mjs.
const type = (k) => (typeof k === "number" ? 0 : typeof k === "string" ? 1 : 2);
function cmp(a, b) {
  if (type(a) !== type(b)) return type(a) - type(b);
  if (type(a) < 2) return a < b ? -1 : a > b ? 1 : 0;
  for (let i = 0; i < Math.min(a.length, b.length); i++) { const c = cmp(a[i], b[i]); if (c) return c; }
  return a.length - b.length;
}
export const KeyRange = { bound: (lower, upper) => ({ lower, upper }) };
const within = (r, k) => (r && r.upper !== undefined ? cmp(r.lower, k) <= 0 && cmp(k, r.upper) <= 0 : cmp(r, k) === 0);
// (after whatever awaits what came before: a transaction with nothing asked of it by then is over. By turns of the promises'
// own, not by a timer, so that a run is the same every time)
const later = (f) => { let n = 24; const t = () => { if (n--) void Promise.resolve().then(t); else f(); }; t(); };
const err = (name, message) => Object.assign(new Error(message ?? name), { name });

export function fakeIndexedDB(o = {}, dbs = new Map(), turns = { last: Promise.resolve() }) {
  const count = { commits: 0, put: 0, deleted: 0, refused: 0 };
  const open = (name) => {
    const r = { onsuccess: null, onerror: null, onupgradeneeded: null, result: null };
    later(() => {
      const fresh = !dbs.has(name), stores = dbs.get(name) ?? dbs.set(name, new Map()).get(name);
      r.result = { createObjectStore: (s) => void stores.set(s, new Map()), close() {}, transaction: (names, mode) => transaction(stores, mode) };
      if (fresh) r.onupgradeneeded?.();
      r.onsuccess?.();
    });
    return r;
  };
  const transaction = (stores, mode) => {
    const t = { oncomplete: null, onabort: null, error: null, abort() { if (over) throw err("InvalidStateError"); end(null, true); } };
    // (what is changed here, by store and key; seen here at once, by others once it's kept)
    const queue = [], mine = new Map(), changed = (s) => mine.get(s) ?? mine.set(s, new Map()).get(s);
    let over = false, release = () => {};
    const end = (error, aborted) => {
      if (over) return;
      over = true;
      if (!aborted && mine.size && o.full?.()) { error = err("QuotaExceededError"); aborted = true; count.refused++; }
      if (!aborted && !o.gone?.()) { for (const [s, m] of mine) for (const [id, e] of m) if (e === null) { stores.get(s).delete(id); count.deleted++; } else { stores.get(s).set(id, e); count.put++; } if (mine.size) count.commits++; }
      release();
      if (o.gone?.()) return; // (nobody is there to hear it)
      t.error = error;
      later(() => (aborted ? t.onabort?.() : t.oncomplete?.()));
    };
    const step = () => {
      if (over) return;
      const q = queue.shift();
      if (!q) return end(null, false);
      try { q.r.result = q.f(); } catch (e) { q.r.error = e; q.r.onerror?.(); return end(e, true); }
      q.r.onsuccess?.();
      later(step);
    };
    const start = () => later(step);
    if (mode === "readwrite") { const before = turns.last; turns.last = new Promise((r) => { release = r; }); void before.then(start); } else start();
    t.objectStore = (s) => {
      if (over) throw err("TransactionInactiveError");
      const ask = (f) => { if (over) throw err("TransactionInactiveError"); const r = { onsuccess: null, onerror: null, result: undefined, error: null }; queue.push({ r, f }); return r; };
      const all = (range) => [...new Map([...stores.get(s), ...(mine.get(s) ?? [])]).values()].filter((e) => e !== null).filter((e) => within(range, e.key) && mine.get(s)?.get(JSON.stringify(e.key)) !== null).sort((a, b) => cmp(a.key, b.key));
      return {
        get: (k) => ask(() => structuredClone(all(k)[0]?.value)),
        getAll: (r) => ask(() => all(r).map((e) => structuredClone(e.value))),
        getAllKeys: (r) => ask(() => all(r).map((e) => structuredClone(e.key))),
        put: (value, key) => { const e = { key: structuredClone(key), value: structuredClone(value) }; return ask(() => void changed(s).set(JSON.stringify(key), e)); },
        delete: (r) => ask(() => { for (const e of all(r)) changed(s).set(JSON.stringify(e.key), null); }),
      };
    };
    return t;
  };
  /** …as another page sees it */
  const page = (more) => fakeIndexedDB({ ...o, ...more }, dbs, turns);
  return { open, count, dbs, page };
}
