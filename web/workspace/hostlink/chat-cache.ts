// The chats of the person's hosts as this browser last saw them, kept in it (IndexedDB), so a chat opened again shows at
// once, before the host has answered, or while it can't be reached. The host keeps the chat: what's here is only shown
// first, each with the number of the last event in it, and the host is asked for what came after (host-chats.ts).
//
// Bounded: CHAT_MAX characters a chat, COUNT_MAX chats, the least recently seen let go first; a host forgotten here has
// its chats forgotten too (keepOnly), and one that removed this browser has its own let go (dropHost).
// Anything that fails (no IndexedDB, a full disk) only means the chat is read from its host, as it would be the first
// time; so too where the database doesn't answer: nobody waits for it long.
import type { KeptChat } from "./host-chats";
import type { Thread } from "../agent-chat/events";
import { openDb, within } from "../../board/idb-open";
import { deleteDb, HOST_CHATS_DB, HOSTS_KEY, linkEpoch, undoOnForget } from "./sign-out";

export const CHAT_MAX = 8_000_000, COUNT_MAX = 200;
/** how long a reader waits for what's kept (then none does, till the database has answered): it never holds a chat */
export const READ_WAIT_MS = 1_000;
/** (`part`: what's in it came after event `from`, to `last`, and `events` are its events, as JSON. Where that isn't from the
 *  chat's beginning the row itself has no `last`: an older page, which takes what's kept for the whole chat, reads it from
 *  its host instead) */
type Row = { host: string; chat: string; at: number; last?: number; turnSeq: number; json: string; part?: { from: number; last: number; events: string; /** what waited before them, as JSON */ waiting?: string } };
export type ChatRows = { get(host: string, chat: string): Promise<Row | undefined>; keys(): Promise<{ host: string; chat: string; at: number }[]>; /** `by`, asked as the write begins: whose it is; null, and nothing is written */ put(r: Row, by: () => string | null): Promise<void>; /** the row as it is now read, changed by `f` (null: left as it is) and written in one transaction, so nothing written or taken out meanwhile is undone; `by` as put's */ change(host: string, chat: string, f: (r: Row) => Row | null, by: () => string | null): Promise<void>; del(host: string, chat: string): Promise<void>; /** all that was written with this id, and nothing else, whatever is being written meanwhile */ dropBy(by: string): void };

/** Keep only these hosts' chats of what this browser has: with none, the database goes (and isn't made for looking). Done
 *  in 3 s at most: true when the others' are known to be gone, else the page's next start does it again. */
export const keepOnlyHosts = (hosts: Set<string>, cache = chatCache()): Promise<boolean> => (hosts.size ? within(cache.keepOnly(hosts), 3000, false) : deleteDb(HOST_CHATS_DB, true));

/** The rows in IndexedDB: the chats, and beside them when each was last seen (so listing them reads no chat). */
export function idbChatRows(name = HOST_CHATS_DB): ChatRows {
  let db: Promise<IDBDatabase> | null = null;
  const open = () => (db ??= openDb(name, 1, (d) => { for (const s of ["chats", "seen"]) d.createObjectStore(s, { keyPath: ["host", "chat"] }); }, () => { db = null; })
    .catch((e) => { db = null; throw e; }));
  const run = async <T>(mode: IDBTransactionMode, f: (chats: IDBObjectStore, seen: IDBObjectStore, t: IDBTransaction) => IDBRequest<T>, more = false): Promise<T> => {
    const d = await open();
    let t: IDBTransaction;
    // (closed by the browser meanwhile: opened again by the next)
    try { t = d.transaction(["chats", "seen"], mode); } catch (e) { db = null; throw e; }
    const q = f(t.objectStore("chats"), t.objectStore("seen"), t);
    // (committed at once: a page going away doesn't wait for the answer, and a write left open would be undone. `more`: `f`
    //  still writes, once it has read, and does it then)
    if (mode === "readwrite" && !more) t.commit?.();
    return new Promise((ok, no) => { t.oncomplete = () => ok(q.result); t.onabort = () => no(t.error); });
  };
  return {
    get: (h, c) => run("readonly", (s) => s.get([h, c]) as IDBRequest<Row | undefined>),
    keys: () => run("readonly", (_s, seen) => seen.getAll() as IDBRequest<{ host: string; chat: string; at: number }[]>),
    put: async (r, by) => void (await run("readwrite", (s, seen) => { const w = by(); if (w === null) throw new Error("signed out"); seen.put({ host: r.host, chat: r.chat, at: r.at, by: w }); return s.put(r); })),
    change: async (h, c, f, by) => void (await run("readwrite", (s, seen, t) => {
      const q = s.get([h, c]) as IDBRequest<Row | undefined>;
      q.onsuccess = () => {
        const r = q.result && f(q.result), w = r ? by() : null;
        if (r && w !== null) { seen.put({ host: r.host, chat: r.chat, at: r.at, by: w }); s.put(r); }
        t.commit?.();
      };
      return q;
    }, true)),
    del: async (h, c) => void (await run("readwrite", (s, seen) => { seen.delete([h, c]); return s.delete([h, c]); })),
    dropBy: (by) => dropBy(name, "chats", by),
  };
}

/** What was written with this id (writerOf), out of a database whose rows are in `store`, and in "seen" with the id: one
 *  transaction, which waits for a write under way, on a connection of its own; the database isn't made for it. */
export function dropBy(name: string, store: string, by: string): void {
  const r = indexedDB.open(name);
  r.onupgradeneeded = () => { r.transaction!.abort(); };
  r.onerror = (e) => { e.preventDefault(); };
  r.onsuccess = () => {
    const t = r.result.transaction([store, "seen"], "readwrite"), c = t.objectStore("seen").openCursor();
    r.result.close();
    c.onsuccess = () => { const x = c.result; if (!x) return; if (x.value.by === by) { t.objectStore(store).delete(x.primaryKey); x.delete(); } x.continue(); };
  };
}

/** The id of this tab's writes to a database since the last forget. When another tab's sign-out is heard only after a
 *  write here (its deletion of the database done before), the copies with this id go, at once; what's written after it has
 *  a new id. With no host remembered, the whole database goes a moment later, as at a sign-out. */
export function writerOf(db: string) {
  let mine: { epoch: number; by: string } | null = null;
  return (rows: { dropBy(by: string): void }, epoch: number): string => {
    if (mine?.epoch !== epoch) {
      const by = crypto.randomUUID();
      mine = { epoch, by };
      undoOnForget(() => rows.dropBy(by), true);
      undoOnForget(() => { if ((localStorage.getItem(HOSTS_KEY) ?? "[]") === "[]") void deleteDb(db); });
    }
    return mine.by;
  };
}
const writer = writerOf(HOST_CHATS_DB);

export function chatCache(rows: ChatRows = idbChatRows(), now: () => number = Date.now) {
  const quiet = (p: Promise<unknown>) => void p.catch(() => {});
  let changing: Promise<void> = Promise.resolve();
  const each = async (words: string, f: (t: Thread) => boolean, epoch: number) => {
    const has = JSON.stringify(words).slice(1, -1);
    const one = (r: Row) => {
      if (!r.json.includes(has)) return null;
      try { const t = JSON.parse(r.json) as Thread; return Array.isArray(t?.artifacts) && f(t) ? { ...r, json: JSON.stringify(t) } : null; } catch { return null; }
    };
    for (const x of await rows.keys()) await rows.change(x.host, x.chat, one, () => (linkEpoch() === epoch ? writer(rows, epoch) : null));
  };
  let slow = false; // (the database hasn't answered in time, or since)
  const soon = async <T>(ask: () => Promise<T>, none: T): Promise<T> => {
    if (slow) return none;
    const asked = ask(), r = await within<T | "late">(asked, READ_WAIT_MS, "late");
    if (r !== "late") return r as T;
    slow = true;
    quiet(asked.finally(() => { slow = false; }));
    return none;
  };
  return {
    /** (once the changes asked for before are made) */
    async get(host: string, chat: string): Promise<KeptChat | null> {
      await changing;
      try {
        const r = await soon(() => rows.get(host, chat), undefined);
        if (!r) return null;
        const thread = JSON.parse(r.json) as Thread;
        const p = r.part, last = p ? p.last : r.last;
        if (!thread || thread.id !== chat || !Array.isArray(thread.entries) || !Array.isArray(thread.artifacts) || !Number.isSafeInteger(last) || !Number.isSafeInteger(r.turnSeq)) return null;
        if (!p) return { thread, last: last!, turnSeq: r.turnSeq };
        const events = JSON.parse(p.events) as KeptChat["events"];
        const waiting = p.waiting === undefined ? undefined : JSON.parse(p.waiting) as KeptChat["waiting"];
        return Array.isArray(events) && events.length === last! - p.from && events[0].seq === p.from + 1 ? { thread, last: last!, turnSeq: r.turnSeq, from: p.from, events, ...(Array.isArray(waiting) ? { waiting } : {}) } : null;
      } catch { return null; }
    },
    /** (`end`: what to keep of one that's too big: its end) */
    put(host: string, chat: string, k: KeptChat, end?: () => KeptChat | null) {
      // (a sign-out meanwhile, in this tab or another, forgot these copies (sign-out.ts): none is written after it)
      const epoch = linkEpoch();
      const json = JSON.stringify(k.thread);
      let part = k.events ? { from: k.from ?? 0, last: k.last, events: JSON.stringify(k.events), ...(k.waiting ? { waiting: JSON.stringify(k.waiting) } : {}) } : undefined;
      // (one that's all here is kept without them where that's too much)
      if (part && !part.from && json.length + part.events.length > CHAT_MAX) part = undefined;
      if (json.length + (part?.events.length ?? 0) + (part?.waiting?.length ?? 0) > CHAT_MAX) {
        const less = end?.();
        if (less) this.put(host, chat, less); else quiet(rows.del(host, chat));
        return;
      }
      quiet((async () => {
        if (linkEpoch() !== epoch) return;
        // (asked again as the write begins: the database may have been a while opening)
        await rows.put({ host, chat, at: now(), ...(part ? { part } : {}), ...(k.from ? {} : { last: k.last }), turnSeq: k.turnSeq, json }, () => (linkEpoch() === epoch ? writer(rows, epoch) : null));
        const all = await rows.keys();
        if (all.length > COUNT_MAX) for (const x of all.sort((a, b) => a.at - b.at).slice(0, all.length - COUNT_MAX)) await rows.del(x.host, x.chat);
      })());
    },
    /** The kept chats whose text has `words` in it, each changed by `f` (true: it was) and kept again, still as recent as
     *  it was. */
    change(words: string, f: (t: Thread) => boolean): Promise<void> {
      const epoch = linkEpoch();
      // (one after the other, in the order asked: a file moved twice is where it was moved last)
      return (changing = changing.then(() => each(words, f, epoch)).catch(() => {}));
    },
    /** Changes that come before all that's asked for from here on: `f` is given what makes one. */
    first(f: (change: (words: string, f: (t: Thread) => boolean) => Promise<void>) => Promise<void>): void {
      const epoch = linkEpoch();
      changing = changing.then(() => f((words, g) => each(words, g, epoch))).catch(() => {});
    },
    drop(host: string, chat: string) { quiet(rows.del(host, chat)); },
    /** All of a host's chats. */
    dropHost(host: string) { quiet((async () => { for (const x of await rows.keys()) if (x.host === host) await rows.del(x.host, x.chat); })()); },
    /** The chats kept, and when each was last written (no chat is read for it). */
    async list(): Promise<{ host: string; chat: string; at: number }[]> { try { return await soon(() => rows.keys(), []); } catch { return []; } },
    async keepOnly(hosts: Set<string>): Promise<boolean> { try { for (const x of await rows.keys()) if (!hosts.has(x.host)) await rows.del(x.host, x.chat); return true; } catch { return false; } },
  };
}
