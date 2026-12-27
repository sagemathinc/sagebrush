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
import { chatCache, idbChatRows, keepOnlyHosts, type ChatRows } from "./chat-cache";
import { accessStore, type CopyAccess } from "./copy-access";
import { deviceKey, hostKey, resetDeviceKey } from "./device-key";
import type { HostClient } from "./host-client";
import { forgetHostRecord, hostRecords, keepHost, openHost, pairFromLink, type HostRecord } from "./hosts";
import { readPairing } from "./pair-url";
import { askOwner, copySettled, copyWaits, FORGET_MARK, forgetHosts, HOST_CHATS_DB, linkEpoch, ownerAsked } from "./sign-out";

const DB = "sagebrush-host-device-v1";
// (a host's own key or the shared one: the first there)
const kept = () => new Promise<CryptoKeyPair | undefined>((resolve, reject) => {
  const r = indexedDB.open(DB, 1);
  r.onupgradeneeded = () => { r.result.createObjectStore("keys"); };
  r.onerror = () => reject(r.error);
  r.onsuccess = () => { const g = r.result.transaction("keys", "readonly").objectStore("keys").getAll(); g.onsuccess = () => { r.result.close(); resolve(g.result[0]); }; g.onerror = () => reject(g.error); };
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
  /** the person said whose the global copy is */
  answered: () => (copySettled(), true),
  /** whether it waits for that */
  waits: () => copyWaits(),
  /** somebody signed in (null: nobody), the key's deletion unanswered: how that ended, whose hosts these are, and how many */
  async seen(id: string | null, answers = false) {
    const real = indexedDB.deleteDatabase; if (!answers) indexedDB.deleteDatabase = (() => ({})) as unknown as IDBFactory["deleteDatabase"];
    try { return [await askOwner(async () => (id === null ? { state: "out" } : { state: "in", id })), localStorage.getItem("sb-hosts-owner"), hostRecords().length]; } finally { indexedDB.deleteDatabase = real; }
  },
  /** what opens a host's saved copy, after each of these in turn, and with both of the last at once */
  async copies(first: CopyAccess, seen: CopyAccess[], both: [CopyAccess, CopyAccess]) {
    const S = accessStore("test-copies"), out: (CopyAccess | null)[] = [], list = localStorage.getItem("sb-hosts-v1");
    // (only a host in the list keeps what opens its copy)
    localStorage.setItem("sb-hosts-v1", '[{"id":"x"}]');
    await S.put("x", first);
    for (const a of seen) { await S.saw("x", a); out.push(await S.get("x")); }
    let kept = 0;
    for (let i = 0; i < 40; i++) {
      await S.put("x", first);
      await Promise.all([S.saw("x", both[0]), new Promise((r) => setTimeout(r, i % 5)).then(() => S.put("x", both[1]))]);
      if ((await S.get("x"))?.volume === both[1].volume) kept++;
    }
    await S.drop("x"); await S.saw("x", first); out.push(await S.get("x"));
    indexedDB.deleteDatabase("test-copies");
    if (list === null) localStorage.removeItem("sb-hosts-v1"); else localStorage.setItem("sb-hosts-v1", list);
    return { out, kept };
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
  /** the key the first host here knows this browser by; with none here, the shared one, made */
  publicKey: () => (hostRecords()[0] ? hostKey(hostRecords()[0].id, true) : deviceKey()).then((d) => [...d.publicRaw].join(",")),
  hasDeviceDb: () => indexedDB.databases().then((d) => d.some((x) => x.name === DB)),
};
// (operations held part way: a relay's sign-in that waits for free(), and sockets counted, never opened)
let free = () => {};
const held = () => new Promise<undefined>((r) => { free = () => r(undefined); });
let sockets = 0;
class Counted { constructor() { sockets++; throw new Error("counted, not opened"); } }
const late: (() => void)[] = [], gone: string[] = [];
let clock = 0, timers: { at: number; run: () => void }[] = [], realTimeout: typeof setTimeout | null = null;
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
  /** a first pairing (no device key here yet) with a sign-out: at once, `ms` later, as the key is being made, or just before its database is opened for the 1st to 3rd time */
  async pairThenForget(link: string, when: number | "making" | "look 1" | "look 2" | "look 3") {
    await forgetHosts();
    const r = readPairing(link); if (!("pairing" in r)) throw new Error("not a link");
    const real = crypto.subtle.generateKey.bind(crypto.subtle);
    let gone: Promise<void> | undefined;
    const open = indexedDB.open, at = typeof when === "string" && when.startsWith("look ") ? +when.slice(5) : 0;
    let looks = 0;
    if (at) indexedDB.open = (name: string, v?: number) => { if (name === DB && ++looks === at) gone = forgetHosts(); return open.call(indexedDB, name, v); };
    if (when === "making") (crypto.subtle as any).generateKey = async (...a: any[]) => { const k = await (real as any)(...a); gone = forgetHosts(); return k; };
    try {
      const p = pairFromLink(r.pairing, { relays: [], WebSocketImpl: Counted as unknown as typeof WebSocket }).catch((e) => ({ threw: String(e) }));
      if (typeof when === "number") { if (when) await new Promise((f) => setTimeout(f, when)); gone = forgetHosts(); }
      const result = await p; await gone;
      indexedDB.open = open;
      // (a database deleted while it was in use is gone once that use ends)
      await new Promise((f) => setTimeout(f, 20));
      return { result, records: hostRecords().length, db: (await indexedDB.databases()).some((x) => x.name === DB) };
    } finally { (crypto.subtle as any).generateKey = real; indexedDB.open = open; }
  },
  /** from now on, a database's deletion here gets no answer; and what this browser keeps as the server's asked to sign out */
  stall: () => {
    indexedDB.deleteDatabase = (() => ({})) as unknown as IDBFactory["deleteDatabase"];
    const real = window.fetch;
    // (a turn later: how each link ended is a promise's answer)
    window.fetch = (async (u: RequestInfo, i?: RequestInit) => { await new Promise((r) => setTimeout(r)); if (String(u) === "/auth/logout") sessionStorage.setItem("asked", JSON.stringify({ records: hostRecords().length, ended: links.map((l) => l.ended?.reason) })); return real(u, i); }) as typeof fetch;
  },
  /** from now on, the global records here are read only once readNow() says so ("late"), or can't be; and what is deleted
   *  of them is noted */
  reading(how: "late" | "fails") {
    const real = IDBObjectStore.prototype.getAll, del = IDBCursor.prototype.delete, drop = indexedDB.deleteDatabase;
    const by = (what: string) => void gone.push(`${what} by ${(new Error().stack ?? "").split("\n").slice(3, 8).map((l) => l.trim().split(" ")[1]).join(" < ")}`);
    IDBCursor.prototype.delete = function (this: IDBCursor) { by(String(this.primaryKey)); return del.call(this); };
    indexedDB.deleteDatabase = function (this: IDBFactory, name: string) { by(name); return drop.call(indexedDB, name); };
    IDBObjectStore.prototype.getAll = function (this: IDBObjectStore, ...a: any[]) {
      if (this.name !== "records") return (real as any).apply(this, a);
      const r = (real as any).apply(this, a), its: any = { result: undefined };
      if (how === "late") r.onsuccess = () => late.push(() => { its.result = r.result; its.onsuccess?.(); }); else setTimeout(() => its.onerror?.());
      return its;
    } as typeof real;
    return true;
  },
  /** every reading that waits is answered: how many */
  readNow: () => { const l = late.splice(0); for (const f of l) f(); return l.length; },
  waiting: () => late.length,
  gone: () => gone,
  /** the page's clock stands still: what it sets for a second or more from now on runs only as pass() reaches it */
  still() {
    const real = realTimeout = window.setTimeout;
    window.setTimeout = ((f: () => void, ms = 0, ...a: unknown[]) => { if (ms < 1000) return real.call(window, f, ms, ...a); timers.push({ at: clock + ms, run: f }); return real.call(window, () => {}, 0); }) as typeof setTimeout;
    return true;
  },
  /** that clock goes on by `ms` (what the page sets after this is the browser's own again): how many timers that ran */
  pass(ms: number) {
    if (realTimeout) { window.setTimeout = realTimeout; realTimeout = null; }
    clock += ms;
    const due = timers.filter((t) => t.at <= clock); timers = timers.filter((t) => t.at > clock);
    for (const t of due) t.run();
    return due.length;
  },
  /** the next time this page has looked at the global copy and goes on to change or delete it: first, as another tab, a note
   *  is written to it ("writes"), or it's deleted ("deletes") */
  between(what: "writes" | "deletes") {
    const F = indexedDB, name = "sagebrush-global-v1", open = F.open, del = F.deleteDatabase; let opened = 0, done = false;
    const act = () => new Promise<void>((ok) => {
      if (what === "deletes") { const q = del.call(F, name); q.onsuccess = () => ok(); return; }
      const q = open.call(F, name, 1); q.onsuccess = () => { const t = q.result.transaction("records", "readwrite"); t.objectStore("records").put({ id: "late", rec: {}, got: 1 }); t.oncomplete = () => { q.result.close(); ok(); }; };
    });
    const first = (real: any) => ((n: string, ...a: any[]) => {
      if (n !== name || done || (real === open && !opened++)) return real.call(F, n, ...a);
      done = true; F.open = open; F.deleteDatabase = del;
      const q: any = {};
      void act().then(() => { const w = real.call(F, n, ...a); for (const k of ["onsuccess", "onerror", "onblocked", "onupgradeneeded"]) w[k] = (e: Event) => { q.transaction = w.transaction; try { q.result = w.result; } catch {} q[k]?.(e); }; });
      return q;
    }) as any;
    F.open = first(open); F.deleteDatabase = first(del);
    return true;
  },
  /** the next time this page takes out of the global copy what a host has: a note that another tab writes to it meanwhile, which
   *  waits its turn behind that */
  behind() {
    const P = IDBObjectStore.prototype, real = P.getAll;
    P.getAll = function (this: IDBObjectStore, ...a: any[]) {
      if (this.name === "records" && this.transaction.mode === "readwrite") {
        P.getAll = real;
        const q = indexedDB.open("sagebrush-global-v1", 1); q.onsuccess = () => { const t = q.result.transaction("records", "readwrite"); t.objectStore("records").put({ id: "late", rec: {}, got: 1 }); t.oncomplete = () => q.result.close(); };
      }
      return (real as any).apply(this, a);
    } as typeof real;
    return true;
  },
  /** the tables of the global copy ("": it has none, null: there is no copy); `hollow`: one without any is made first */
  async tables(hollow = false): Promise<string | null> {
    if (hollow) await new Promise<void>((ok) => { const q = indexedDB.deleteDatabase("sagebrush-global-v1"); q.onsuccess = () => { const o = indexedDB.open("sagebrush-global-v1", 1); o.onsuccess = () => { o.result.close(); ok(); }; }; });
    if (!(await indexedDB.databases()).some((d) => d.name === "sagebrush-global-v1")) return null;
    return new Promise((ok) => { const o = indexedDB.open("sagebrush-global-v1"); o.onsuccess = () => { const l = [...o.result.objectStoreNames].join(); o.result.close(); ok(l); }; });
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
  /** a chat kept here of each of these hosts, all remembered */
  async keepOf(...hosts: HostRecord[]) {
    for (const x of hosts) keepHost(x);
    const cache = chatCache();
    for (const x of hosts) cache.put(x.id, "kept", { thread: { id: "kept", entries: [], artifacts: [] } as any, last: 1, turnSeq: 0 });
    await begun(async () => (await cache.list()).length === hosts.length);
  },
  /** whose chats are kept here */
  copies: async () => (await chatCache().list()).map((x) => x.host),
  /** one host forgotten, a chat of it kept here (and one of `other`, which stays): what is said, how long after, whether the
   *  copies' database had answered by then, and the copies there as it is; it answers only `late` ms after it's asked
   *  (null: never). `out`: another tab's sign-out heard while it's asked */
  async forgetOne(r: HostRecord, other: HostRecord | null, late: number | null, out = false) {
    await (window as any).o.keepOf(...(other ? [r, other] : [r]));
    const F = indexedDB, open = F.open, del = F.deleteDatabase, toast = document.getElementById("toast")!; toast.textContent = "";
    let asked = false, answered = false, first: { at: number; answered: boolean } | null = null;
    const held = (real: any) => ((name: string, ...a: any[]) => {
      if (name !== HOST_CHATS_DB) return real.call(F, name, ...a);
      // (its events: by its own handlers, and by listeners)
      const on: Record<string, ((e: Event) => void)[]> = {}, q: any = { addEventListener: (type: string, f: (e: Event) => void) => void (on[`on${type}`] ??= []).push(f) };
      if (out && !asked) setTimeout(() => (window as any).o.hear(), 50);
      asked = true;
      if (late !== null) setTimeout(() => { const w = real.call(F, name, ...a); for (const k of ["onsuccess", "onerror", "onblocked", "onupgradeneeded"]) w[k] = (e: Event) => { answered = true; q.transaction = w.transaction; try { q.result = w.result; } catch {} q[k]?.(e); for (const f of on[k] ?? []) f(e); }; }, late);
      return q;
    }) as any;
    const from = performance.now(), look = new MutationObserver(() => { if (toast.textContent) first ??= { at: Math.round(performance.now() - from), answered }; });
    look.observe(toast, { childList: true, characterData: true, subtree: true });
    F.open = held(open); F.deleteDatabase = held(del);
    let told: boolean;
    try { told = await forget(r); } finally { F.open = open; F.deleteDatabase = del; }
    await new Promise((f) => setTimeout(f)); look.disconnect();
    return { told, first, said: toast.textContent, left: await (window as any).o.copies() };
  },
  /** what is known of the copies to delete: a chat's deletion answers `ms` later ("slow"), or fails; the whole database held
   *  open by another tab for `ms` ("held") */
  async known(how: "slow" | "fails" | "held", ms = 0) {
    const pause = () => new Promise((f) => setTimeout(f, ms)), from = performance.now();
    let gone = false;
    const rows = { keys: async () => [{ host: "host-1", chat: "kept", at: 1 }], del: async () => { await pause(); if (how === "fails") throw new Error("no room"); gone = true; } } as unknown as ChatRows;
    if (how === "held") {
      // (as a page that doesn't let go of it when asked to)
      const db = await new Promise<IDBDatabase>((f) => { const o = indexedDB.open(HOST_CHATS_DB, 1); o.onupgradeneeded = () => { for (const x of ["chats", "seen"]) o.result.createObjectStore(x, { keyPath: ["host", "chat"] }); }; o.onsuccess = () => f(o.result); });
      void pause().then(() => { gone = true; db.close(); });
    }
    return { known: how === "held" ? await keepOnlyHosts(new Set()) : await keepOnlyHosts(new Set(["host-2"]), chatCache(rows)), gone, ms: Math.round(performance.now() - from) };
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
  /** two chats kept, a file renamed in the one that has it open: their files after, and when each was last seen */
  async renamedInChats() {
    let t = 1000;
    const cache = chatCache(undefined, () => t++), pause = () => new Promise((r) => setTimeout(r, 200));
    const at = async () => (await idbChatRows().keys()).filter((x) => x.host === "host-1").map((x) => x.at);
    for (const [id, path] of [["with", "/proj/a.txt"], ["without", "/proj/b.txt"]]) { cache.put("host-1", id, { thread: { id, entries: [], artifacts: [{ id: path, path }] } as any, last: 1, turnSeq: 0 }); await pause(); }
    const before = await at();
    await cache.change("/proj/a.txt", (x) => { for (const a of x.artifacts) if (a.path === "/proj/a.txt") { a.path = "/proj/new.txt"; return true; } return false; });
    return { paths: await Promise.all(["with", "without"].map(async (id) => (await cache.get("host-1", id))?.thread.artifacts[0].path)), before, after: await at() };
  },
  /** two files of a kept chat moved at once, in two tabs; then a chat taken out, and one written anew, as another tab's
   *  change to them is being made: what's kept of each after */
  async movedAtOnce() {
    const one = chatCache(), two = chatCache(), pause = () => new Promise((r) => setTimeout(r, 300));
    const keep = (id: string, last = 1) => one.put("host-1", id, { thread: { id, entries: [], artifacts: ["/a.ipynb", "/b.ipynb"].map((path) => ({ id: path, path })) } as any, last, turnSeq: 0 });
    const move = (path: string, meanwhile = () => {}) => (t: any) => { meanwhile(); for (const a of t.artifacts) if (a.path === path) { a.path = `/sub${path}`; return true; } return false; };
    const paths = async (id: string) => (await one.get("host-1", id))?.thread.artifacts.map((a) => a.path).join() ?? null;
    keep("both"); await pause();
    await Promise.all([one.change("/a.ipynb", move("/a.ipynb")), two.change("/b.ipynb", move("/b.ipynb"))]);
    const both = await paths("both");
    await one.change("/a.ipynb", move("/sub/a.ipynb", () => two.drop("host-1", "both"))); await pause();
    keep("newer"); await pause();
    await one.change("/a.ipynb", move("/a.ipynb", () => keep("newer", 2))); await pause();
    const r = { both, dropped: await paths("both"), last: (await one.get("host-1", "newer"))?.last };
    one.drop("host-1", "newer");
    return r;
  },
  /** a host's chat kept as the page goes (chatCache leave), never kept before, as another tab's sign-out is heard: whether
   *  it's found by whose it is, and what's left of it */
  async lateLeave() {
    const P = IDBObjectStore.prototype, put = P.put, cache = chatCache();
    let heard = false;
    try {
      P.put = function (this: IDBObjectStore, ...a: any[]) { const r = (put as any).apply(this, a); if (this.name === "chats" && !heard) { heard = true; setTimeout(() => (window as any).o.hear(), 200); } return r; } as typeof put;
      cache.leave("host-1", "late", { thread: { id: "late", entries: [], artifacts: [] } as any, last: 1, turnSeq: 0 });
      await begun(() => heard);
    } finally { P.put = put; }
    await new Promise((r) => setTimeout(r, 100));
    const kept = await cache.get("host-1", "late");
    await new Promise((r) => setTimeout(r, 900));
    return { heard, was: kept?.last ?? null, left: (await cache.get("host-1", "late"))?.last ?? null };
  },
  /** two chats kept, one with a star, that one then kept as a page goes (chatCache leave): when each was seen, its text and
   *  star; then as it's kept again, and let go; and one another page kept, left by this one, as a sign-out is heard */
  async leftAgain() {
    let t = 1000;
    const rows = idbChatRows(), cache = chatCache(rows, () => (t += 1000)), pause = () => new Promise((r) => setTimeout(r, 200));
    const k = (id: string, last: number, reader?: any) => ({ thread: { id, entries: [], artifacts: [], ...(reader && { reader }) } as any, last, turnSeq: 0 });
    const seen = async () => (await cache.list()).filter((x) => x.host === "host-1").map((x) => `${x.chat} ${x.at}`).sort().join();
    const its = async (id: string) => { const c = await cache.get("host-1", id); return c && { last: c.last, stars: c.thread.reader?.s?.length ?? 0 }; };
    const star = { s: ["m"] };
    await cache.put("host-1", "a", k("a", 1, star)); await cache.put("host-1", "b", k("b", 1)); const kept = await seen();
    cache.leave("host-1", "a", k("a", 2)); await pause(); const left = await seen(), as = await its("a");
    await cache.put("host-1", "a", k("a", 3, star), star as any); const again = await seen(), then = await its("a");
    cache.leave("host-1", "a", k("a", 4)); await pause(); cache.drop("host-1", "a"); await pause(); const dropped = await seen();
    await rows.put({ host: "host-1", chat: "c", at: 1, last: 1, turnSeq: 0, json: JSON.stringify(k("c", 1).thread) }, () => "another page");
    cache.leave("host-1", "c", k("c", 2)); await pause(); const c = await its("c");
    (window as any).o.hear(); await new Promise((r) => setTimeout(r, 900));
    return { kept, left, as, again, then, dropped, c, out: await its("c") };
  },
  chatLast: async () => (await chatCache().get("host-1", "late"))?.last ?? null,
  /** the word of another tab's sign-out, alone, heard by this tab only */
  hear: () => { window.dispatchEvent(new StorageEvent("storage", { key: FORGET_MARK, newValue: "1" })); },
};
const slot = document.getElementById("acct");
if (slot) mountAccount(slot);
(window as any).hooksRun = () => { for (const f of hooks.headerRender) f(undefined as any); };
(window as any).ready = true;
