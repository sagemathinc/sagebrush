// For tests: a browser that can't keep X25519 keys, as a script to run in a page before its own (Page.addScriptToEvaluateOnNewDocument
// {source: LOST_X25519}, or P.ev). Everything else works. In it, as in the browser it stands for:
// - what is put into IndexedDB with an X25519 CryptoKey anywhere in it, private or public, is there afterwards as null, the
//   whole of it, and put() and add() say nothing of it;
// - structuredClone and every postMessage with such a key in them throw a DataCloneError;
// - records without one (Ed25519, P-256 and AES keys, bytes) are kept as they are, and an X25519 key works while it is held.
// window.__lostX25519 counts what was lost: {put, clone}.
export const LOST_X25519 = `(() => {
  if (globalThis.__lostX25519) return;
  const n = (globalThis.__lostX25519 = { put: 0, clone: 0 });
  const has = (v, seen = new Set()) => {
    if (typeof v !== "object" || v === null || seen.has(v)) return false;
    seen.add(v);
    if (v instanceof CryptoKey) return v.algorithm.name === "X25519";
    if (v instanceof ArrayBuffer || ArrayBuffer.isView(v) || v instanceof Blob) return false;
    if (v instanceof Map) return [...v].some((x) => has(x, seen));
    if (v instanceof Set) return [...v].some((x) => has(x, seen));
    return Object.values(v).some((x) => has(x, seen));
  };
  for (const name of ["put", "add"]) {
    const real = IDBObjectStore.prototype[name];
    IDBObjectStore.prototype[name] = function (v, ...key) { if (!has(v)) return real.call(this, v, ...key); n.put++; return real.call(this, null, ...key); };
  }
  const no = (v) => { if (has(v)) { n.clone++; throw new DOMException("The object can not be cloned.", "DataCloneError"); } };
  const clone = globalThis.structuredClone;
  globalThis.structuredClone = function (v, ...o) { no(v); return clone.call(globalThis, v, ...o); };
  for (const C of [globalThis.Worker, globalThis.MessagePort, globalThis.BroadcastChannel, globalThis.ServiceWorker].filter(Boolean)) {
    const real = C.prototype.postMessage;
    C.prototype.postMessage = function (v, ...o) { no(v); return real.call(this, v, ...o); };
  }
  const post = globalThis.postMessage;
  globalThis.postMessage = function (v, ...o) { no(v); return post.call(globalThis, v, ...o); };
})()`;
