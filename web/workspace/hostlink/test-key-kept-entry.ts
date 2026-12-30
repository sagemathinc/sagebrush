// The page entry for test-key-kept.mjs: this browser's device keys for its hosts, and what their database holds.
import { deviceKey, hostKey, idbStore, KeyLost } from "./device-key";
import { keepHost, pairFromLink } from "./hosts";
import { DEVICE_DB, forgetHosts } from "./sign-out";

const inKeys = <T>(mode: IDBTransactionMode, run: (s: IDBObjectStore) => IDBRequest<T>) => new Promise<T | undefined>((ok, no) => {
  const r = indexedDB.open(DEVICE_DB, 1);
  r.onupgradeneeded = () => r.transaction!.abort();
  r.onerror = (e) => { e.preventDefault(); ok(undefined); };
  r.onsuccess = () => { const q = run(r.result.transaction("keys", mode).objectStore("keys")); q.onsuccess = () => { r.result.close(); ok(q.result); }; q.onerror = () => { r.result.close(); no(q.error); }; };
});
const hex = (b: Uint8Array) => Array.from(b, (x) => x.toString(16).padStart(2, "0")).join("");
Object.assign(window, {
  K: {
    deviceKey, hostKey, idbStore, KeyLost, forgetHosts, hex,
    /** this browser paired anew with a host whose key it can't read: what a sign-out leaves that has ended just as the
     *  kept key was read for the nth time, or deleted (0) */
    async lostThenOut(n: number) {
      const host = "a".repeat(26), key = "A".repeat(43), P = IDBObjectStore.prototype, real = { get: P.get, delete: P.delete };
      await hostKey(host, false); await this.set(host, null);
      keepHost({ id: host, name: "box", key, port: 9, paired: 1 });
      let reads = 0, out: Promise<void> | undefined;
      const watch = (r: IDBRequest, k: unknown, now: boolean) => { if (k === `x25519:${host}` && now) r.addEventListener("success", () => { out ??= forgetHosts(); }); return r; };
      P.get = function (k) { const r = real.get.call(this, k); return this.transaction.mode === "readonly" ? watch(r, k, ++reads === n) : r; };
      P.delete = function (k) { return watch(real.delete.call(this, k), k, n === 0) as IDBRequest<undefined>; };
      try {
        const r = await pairFromLink({ host, key, code: "ABCD-EFGH", port: 9 } as Parameters<typeof pairFromLink>[0], { relays: [] });
        await out; await new Promise((ok) => setTimeout(ok, 100));
        return { r, out: !!out, names: await this.names() };
      } finally { Object.assign(P, real); }
    },
    /** the key for a host: its public half, or why there's none */
    async key(host: string, paired = false) { try { return { pub: hex((await hostKey(host, paired)).publicRaw) }; } catch (e) { return { error: (e as Error).message, lost: e instanceof KeyLost }; } },
    names: () => inKeys("readonly", (s) => s.getAllKeys()).then((k) => k ?? null),
    row: (host?: string) => inKeys("readonly", (s) => s.get(host === undefined ? "x25519" : `x25519:${host}`)),
    set: (host: string, v: unknown) => inKeys("readwrite", (s) => s.put(v, `x25519:${host}`)),
    /** a row as text: a key by its kind, bytes by their hex */
    async told(host?: string) {
      const v = await this.row(host);
      return v && Object.fromEntries(Object.entries(v).map(([k, x]) => [k, x instanceof CryptoKey ? `${x.algorithm.name} ${x.type} ${x.extractable} ${x.usages}` : x instanceof Uint8Array ? hex(x) : x]));
    },
  },
  ready: true,
});
