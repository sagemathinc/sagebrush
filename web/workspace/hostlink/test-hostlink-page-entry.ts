// The page entry for test-hostlink-page.mjs: the Agents page's hosts module (its pairing link handling and dialogs),
// after the agent link's reader (../pair-link.ts, first, as the Agents page imports it), and this browser's device key,
// with a few probes the test calls. The account menu (../account.ts), whose Sign out forgets this browser's hosts
// (sign-out.ts), in the bar where the page has it.
import { pairLink } from "../pair-link";
import { forget, hostLinkAuth } from "../../agents/page/hosts";
import { linkOf } from "../../agents/page/host-live";
import { updatesOf } from "../../agents/page/host-update";
import { hooks } from "../../agents/page/hooks";
import { mountAccount } from "../account";
import { chatCache } from "./chat-cache";
import { deviceKey, resetDeviceKey } from "./device-key";
import type { HostClient } from "./host-client";
import { forgetHostRecord, hostRecords, keepHost, openHost, pairFromLink, type HostRecord } from "./hosts";
import { readPairing } from "./pair-url";
import { askOwner, FORGET_MARK, forgetHosts, HOST_CHATS_DB, linkEpoch, ownerAsked } from "./sign-out";

const DB = "sagebrush-host-device-v1";
const kept = () => new Promise<CryptoKeyPair | undefined>((resolve, reject) => {
  const r = indexedDB.open(DB, 1);
  r.onupgradeneeded = () => { r.result.createObjectStore("keys"); };
  r.onerror = () => reject(r.error);
  r.onsuccess = () => { const g = r.result.transaction("keys", "readonly").objectStore("keys").get("x25519"); g.onsuccess = () => { r.result.close(); resolve(g.result); }; g.onerror = () => reject(g.error); };
});

/** Until it is so (a write begun, or done: on a busy machine the database may be a while opening), 10 s at most. */
const begun = async (so: () => boolean | Promise<boolean>) => { for (const end = performance.now() + 10_000; !(await so()) && performance.now() < end; ) await new Promise((r) => setTimeout(r, 5)); };

(window as any).t = {
  pairLink: () => pairLink(),
  deviceKey: () => deviceKey(),
  async kept() { const k = await kept(); return k ? { extractable: k.privateKey.extractable, alg: k.privateKey.algorithm.name } : null; },
  async exportPrivate(format: "pkcs8" | "jwk" | "raw") { const k = await kept(); return crypto.subtle.exportKey(format, k!.privateKey); },
  async withoutX25519() {
    const store = { k: undefined as CryptoKeyPair | undefined, get: async () => store.k, put: async (p: CryptoKeyPair) => ((store.k = p), "put" as const), clear: async () => { store.k = undefined; } };
    const real = crypto.subtle.generateKey.bind(crypto.subtle);
    (crypto.subtle as any).generateKey = async () => { throw new Error("no X25519"); };
    try { await deviceKey(store); return { message: "", kept: store.k !== undefined }; } catch (e) { return { message: (e as Error).message, kept: store.k !== undefined }; } finally { (crypto.subtle as any).generateKey = real; }
  },
};
// (this tab's open host links, and how each ended)
const links: { client: HostClient; ended: { code: number; reason: string } | null }[] = [];
(window as any).h = {
  records: () => hostRecords(),
  plant: (r: HostRecord) => keepHost(r),
  epoch: () => linkEpoch(),
  unplant: (id: string) => forgetHostRecord(id),
  /** how many here are told of news about each host's version */
  told: () => hostRecords().map((r) => updatesOf(linkOf(r)).told.size).join(),
  /** who is signed in was asked, and the page hasn't read the answer yet */
  asking: () => ownerAsked(),
  forget: () => forgetHosts(),
  /** somebody signed in, the key's deletion unanswered: how that ended, whose hosts these are, and how many */
  async seen(id: string) {
    const real = indexedDB.deleteDatabase; indexedDB.deleteDatabase = (() => ({})) as unknown as IDBFactory["deleteDatabase"];
    try { return [await askOwner(async () => ({ state: "in", id })), localStorage.getItem("sb-hosts-owner"), hostRecords().length]; } finally { indexedDB.deleteDatabase = real; }
  },
  /** hold the device key's database open here (another tab's use of it), and let it go */
  hold: () => new Promise((r) => { const o = indexedDB.open(DB); o.onsuccess = () => { (window as any).heldDb = o.result; r(true); }; }),
  release: () => ((window as any).heldDb.close(), true),
  resetKey: () => resetDeviceKey(),
  async open(r?: HostRecord) {
    const o = await openHost(r ?? hostRecords()[0], { relays: [] });
    if ("failed" in o) return { failed: o.failed };
    const l = { client: o.client, ended: null as { code: number; reason: string } | null };
    void o.client.closed.then((c) => { l.ended = c; });
    links.push(l);
    return { open: links.length };
  },
  ended: () => links.map((l) => l.ended),
  publicKey: () => deviceKey().then((d) => [...d.publicRaw].join(",")),
  hasDeviceDb: () => indexedDB.databases().then((d) => d.some((x) => x.name === DB)),
};
// (operations held part way: a relay's sign-in that waits for free(), and sockets counted, never opened)
let free = () => {};
const held = () => new Promise<undefined>((r) => { free = () => r(undefined); });
let sockets = 0;
class Counted { constructor() { sockets++; throw new Error("counted, not opened"); } }
const results: Record<string, unknown> = {};
const later = (name: string, p: Promise<unknown>) => { results[name] = null; void p.then((r) => { results[name] = r; }, (e) => { results[name] = { threw: String(e) }; }); };
(window as any).o = {
  result: (name: string) => results[name],
  free: () => free(),
  holdRelay: () => { hostLinkAuth.token = held; },
  /** pair from a link, its relay's sign-in held if asked */
  pair: (name: string, link: string, hold: boolean) => { const r = readPairing(link); if (!("pairing" in r)) throw new Error("not a link"); later(name, pairFromLink(r.pairing, { relays: [], ...(hold ? { token: held } : {}) })); },
  /** connect to a remembered host over loopback, with a sign-out in the same moment (while its key is looked up) */
  async openThenForget(r: HostRecord) {
    sockets = 0;
    const p = openHost(r, { relays: [], WebSocketImpl: Counted as unknown as typeof WebSocket }).catch((e) => ({ threw: String(e) }));
    await forgetHosts();
    return { result: await p, sockets };
  },
  /** a first pairing (no device key here yet) with a sign-out: at once, `ms` later, or as the key is being made */
  async pairThenForget(link: string, when: number | "making") {
    await forgetHosts();
    const r = readPairing(link); if (!("pairing" in r)) throw new Error("not a link");
    const real = crypto.subtle.generateKey.bind(crypto.subtle);
    let gone: Promise<void> | undefined;
    if (when === "making") (crypto.subtle as any).generateKey = async (...a: any[]) => { const k = await (real as any)(...a); gone = forgetHosts(); return k; };
    try {
      const p = pairFromLink(r.pairing, { relays: [], WebSocketImpl: Counted as unknown as typeof WebSocket }).catch((e) => ({ threw: String(e) }));
      if (when !== "making") { if (when) await new Promise((f) => setTimeout(f, when)); gone = forgetHosts(); }
      const result = await p; await gone;
      // (a database deleted while it was in use is gone once that use ends)
      await new Promise((f) => setTimeout(f, 20));
      return { result, records: hostRecords().length, db: (await indexedDB.databases()).some((x) => x.name === DB) };
    } finally { (crypto.subtle as any).generateKey = real; }
  },
  /** from now on, a database's deletion here gets no answer; and what this browser keeps as the server's asked to sign out */
  stall: () => {
    indexedDB.deleteDatabase = (() => ({})) as unknown as IDBFactory["deleteDatabase"];
    const real = window.fetch;
    // (a turn later: how each link ended is a promise's answer)
    window.fetch = (async (u: RequestInfo, i?: RequestInit) => { await new Promise((r) => setTimeout(r)); if (String(u) === "/auth/logout") sessionStorage.setItem("asked", JSON.stringify({ records: hostRecords().length, ended: links.map((l) => l.ended?.reason) })); return real(u, i); }) as typeof fetch;
  },
  /** a first device key here, or a host's chat kept, with another tab's sign-out heard just as the write is under way
   *  (`when` "write"; its deletion was done before) or as the database is still being opened ("open"): what's left */
  async lateWrite(what: "key" | "chat", when: "write" | "open", ids: string[] = []) {
    const put = IDBObjectStore.prototype.put, open = indexedDB.open;
    let heard = 0, at = 0;
    const hear = () => { if (!heard) { heard = 1; at = performance.now(); (window as any).o.hear(); } };
    if (when === "write") IDBObjectStore.prototype.put = function (this: IDBObjectStore, ...a: any[]) { const r = (put as any).apply(this, a); hear(); return r; } as typeof put;
    else indexedDB.open = function (this: IDBFactory, ...a: any[]) { const r = (open as any).apply(indexedDB, a); hear(); return r; } as typeof open;
    const cache = chatCache();
    const chat = (id: string) => ({ thread: { id, entries: [], artifacts: [] } as any, last: 1, turnSeq: 0 });
    try {
      if (what === "key") await deviceKey().catch(() => {}); else { cache.put("host-1", "late", chat("late")); await begun(() => !!heard); }
    } finally { IDBObjectStore.prototype.put = put; indexedDB.open = open; }
    // (written after the sign-out was heard: stays)
    for (const id of ids) cache.put("host-1", id, chat(id));
    await new Promise((r) => setTimeout(r, 200));
    // (gone at once, before the whole database goes, a second after it was heard)
    const there = async () => !!(what === "key" ? await kept() : await cache.get("host-1", "late"));
    let before = await there();
    while (what === "chat" && before && performance.now() - at < 900) { await new Promise((r) => setTimeout(r, 20)); before = await there(); }
    await new Promise((r) => setTimeout(r, 2000));
    const after = what === "key" ? [!!(await kept())] : await Promise.all(["late", ...ids].map(async (id) => !!(await cache.get("host-1", id))));
    return { heard, before, after };
  },
  /** one host forgotten, a chat of it kept here (and one of `other`, which stays): what is said, and the copies there as it
   *  is; the copies' database answers only `late` ms after it's asked (null: never) */
  async forgetOne(r: HostRecord, other: HostRecord | null, late: number | null) {
    const chat = (id: string) => ({ thread: { id, entries: [], artifacts: [] } as any, last: 1, turnSeq: 0 }), ids = [r, other].flatMap((x) => (x ? [x.id] : []));
    for (const x of [r, other]) if (x) keepHost(x);
    const cache = chatCache(); for (const id of ids) cache.put(id, "kept", chat("kept"));
    await begun(async () => (await cache.list()).length === ids.length);
    const F = indexedDB, open = F.open, del = F.deleteDatabase, toast = document.getElementById("toast")!; toast.textContent = "";
    const held = (real: any) => ((name: string, ...a: any[]) => {
      if (name !== HOST_CHATS_DB) return real.call(F, name, ...a);
      const q: any = {};
      if (late !== null) setTimeout(() => { const w = real.call(F, name, ...a); for (const k of ["onsuccess", "onerror", "onblocked", "onupgradeneeded"]) w[k] = (e: Event) => { try { q.result = w.result; } catch {} q[k]?.(e); }; }, late);
      return q;
    }) as any;
    F.open = held(open); F.deleteDatabase = held(del);
    const kept = ids.length;
    try { await forget(r); } finally { F.open = open; F.deleteDatabase = del; }
    return { kept, said: toast.textContent, left: (await chatCache().list()).map((x) => x.host) };
  },
  /** a host's chat kept (its copy 1) as another tab's sign-out is heard, and what's left of it: copy 3 kept just after, in the
   *  same millisecond ("same"), or as the copies to take back are being looked up ("between"); copy 1 kept and copy 2 not,
   *  for lack of room, before the sign-out is heard ("fails"); "closed": not waited for, as the tab is closed */
  async lateChat(how: "same" | "between" | "fails" | "closed") {
    const P = IDBObjectStore.prototype, put = P.put, getAll = P.getAll, openCursor = P.openCursor, pause = (ms: number) => new Promise((r) => setTimeout(r, ms));
    const cache = chatCache(undefined, how === "same" ? () => 1000 : Date.now);
    const keep = (last: number) => cache.put("host-1", "late", { thread: { id: "late", entries: [], artifacts: [] } as any, last, turnSeq: 0 });
    const last = async () => (await cache.get("host-1", "late"))?.last ?? null;
    let heard = 0, looked = false;
    const hear = () => { if (!heard) { heard = performance.now(); (window as any).o.hear(); } };
    try {
      if (how !== "fails") P.put = function (this: IDBObjectStore, ...a: any[]) { const r = (put as any).apply(this, a); if (this.name === "chats") hear(); return r; } as typeof put;
      if (how === "between") for (const [k, real] of [["getAll", getAll], ["openCursor", openCursor]] as const) (P as any)[k] = function (this: IDBObjectStore, ...a: any[]) {
        const r = (real as any).apply(this, a);
        // (keeping a chat lists them too, right after the write: not that one)
        if (this.name === "seen" && heard && !looked && (k === "openCursor" || performance.now() - heard > 900)) { looked = true; keep(3); }
        return r;
      };
      keep(1);
      if (how !== "fails") await begun(() => !!heard);
      if (how === "closed") return { heard: !!heard };
      if (how === "same") keep(3);
      if (how === "fails") {
        await begun(async () => (await last()) === 1);
        P.put = function (this: IDBObjectStore, ...a: any[]) { const r = (put as any).apply(this, a); if (this.name === "chats") this.transaction.abort(); return r; } as typeof put;
        keep(2); await pause(200);
        if ((await last()) !== 1) return { last: "not kept first" };
        hear();
      }
      await pause(2200);
      return { heard: !!heard, looked, last: await last() };
    } finally { P.put = put; P.getAll = getAll; P.openCursor = openCursor; }
  },
  chatLast: async () => (await chatCache().get("host-1", "late"))?.last ?? null,
  /** the word of another tab's sign-out, alone, heard by this tab only */
  hear: () => { window.dispatchEvent(new StorageEvent("storage", { key: FORGET_MARK, newValue: "1" })); },
};
const slot = document.getElementById("acct");
if (slot) mountAccount(slot);
(window as any).hooksRun = () => { for (const f of hooks.headerRender) f(undefined as any); };
(window as any).ready = true;
