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
import { mergeReader, type ReaderState } from "../agent-chat/reader-model";
import { openDb, within } from "../../board/idb-open";
import { filesBy, marksFrom, marksMoved, merge, type FileMark } from "./open-files";
import { deleteDb, HOST_CHATS_DB, HOSTS_KEY, linkEpoch, undoOnForget } from "./sign-out";

export const CHAT_MAX = 8_000_000, COUNT_MAX = 200;
/** how long a reader waits for what's kept (then none does, till the database has answered): it never holds a chat */
export const READ_WAIT_MS = 1_000;
type Row = { host: string; chat: string; at: number; /** none where only the end of the chat is here: a page from before there was such a thing would take it for all of it, and leaves one without a number alone */ last?: number; /** …and then what `json` is made of (Part), as JSON */ part?: string; turnSeq: number; json: string; named?: boolean; /** its marks (Thread.reader), which several tabs change: kept beside it; null: none */ reader?: ReaderState | null; /** the files open beside it, likewise (open-files.ts); none said by a page from before they were */ files?: FileMark[] };
type Part = { last: number } & Required<Pick<KeptChat, "from" | "events" | "lead">>;
/** All its turns are here, but not all of its tools' outputs or its files' texts: kept like a part, from 0 on, as a page from
 *  before there was such a thing would show those empty. */
const lacks = (t: Thread) => t.artifacts.some((a) => a.left) || t.entries.some((e) => e.kind === "turn" && Object.values(e.tools).some((x) => x.left));
/** a chat as it's kept, but for whose it is; null: too long */
function rowOf(k: KeptChat): Pick<Row, "last" | "part" | "turnSeq" | "json" | "named"> | null {
  const json = JSON.stringify(k.thread), part = k.from || lacks(k.thread) ? JSON.stringify({ last: k.last, from: k.from ?? 0, events: k.events ?? [], lead: k.lead ?? [] } satisfies Part) : undefined;
  return json.length + (part?.length ?? 0) > CHAT_MAX ? null : { ...(part ? { part } : { last: k.last }), turnSeq: k.turnSeq, json, named: k.named };
}
function partOf(json: string): Part | null {
  const p = JSON.parse(json) as Part | null, n = Number.isSafeInteger;
  // (its events are all those after `from`, to its last)
  if (p?.from === 0) return n(p.last) && p.last > 0 && Array.isArray(p.events) && !p.events.length ? { ...p, lead: [] } : null;
  return p && n(p.from) && p.from > 0 && n(p.last) && Array.isArray(p.lead) && Array.isArray(p.events) && p.events.length === p.last - p.from && p.events.every((e, i) => e?.seq === p.from + 1 + i) ? p : null;
}
/** …when it was last seen, and by which page's writes (writer) */
type Seen = { host: string; chat: string; at: number; by?: string; reader?: ReaderState | null; files?: FileMark[] };
export type ChatRows = { get(host: string, chat: string): Promise<Row | undefined>; keys(): Promise<{ host: string; chat: string; at: number }[]>; /** `by`, asked as the write begins: whose it is; null, and nothing is written */ put(r: Row, by: () => string | null, marks?: (kept: ReaderState | undefined) => ReaderState | undefined, /** its files, which go with those kept, and the text with all of them */ files?: { mine: FileMark[]; json(all: FileMark[]): string }): Promise<void>; /** the chat alone, at once and without a read, as the page goes: when it was seen and its marks stay as they are; `by` as put's */ leave(r: Row, by: () => string | null): Promise<void>; /** only the marks, of one that's here */ mark(host: string, chat: string, by: () => string | null, marks: (kept: ReaderState | undefined) => ReaderState | undefined): Promise<void>; /** the row as it is now read, changed by `f` (null: left as it is) and written in one transaction, so nothing written or taken out meanwhile is undone; `by` as put's */ change(host: string, chat: string, /** the row with its files */ f: (r: Row) => Row | null, by: () => string | null): Promise<void>; del(host: string, chat: string): Promise<void>; /** all that was written with this id, and nothing else, whatever is being written meanwhile */ dropBy(by: string): void };

/** Keep only these hosts' chats of what this browser has: with none, the database goes (and isn't made for looking). Done
 *  in 3 s at most: true when the others' are known to be gone, else the page's next start does it again. */
export const keepOnlyHosts = (hosts: Set<string>, cache = chatCache()): Promise<boolean> => (hosts.size ? within(cache.keepOnly(hosts), 3000, false) : deleteDb(HOST_CHATS_DB, true));

/** The rows in IndexedDB: the chats, and beside them when each was last seen (so listing them reads no chat). */
export function idbChatRows(name = HOST_CHATS_DB): ChatRows {
  let db: Promise<IDBDatabase> | null = null;
  const open = () => (db ??= openDb(name, 1, (d) => { for (const s of ["chats", "seen"]) d.createObjectStore(s, { keyPath: ["host", "chat"] }); }, () => { db = null; })
    .catch((e) => { db = null; throw e; }));
  // (one that couldn't be written, a full disk's, is over by then: `run` says so)
  const go = (t: IDBTransaction) => { try { t.commit?.(); } catch {} };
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
  // (the writes under way that read first, by chat)
  const putting = new Map<string, IDBTransaction>(), keyOf = (r: Row) => JSON.stringify([r.host, r.chat]);
  const marksOf = (s: IDBObjectStore, seen: IDBObjectStore, h: string, c: string, then: (x: Seen | undefined, kept: ReaderState | undefined) => void) => {
    const q = seen.get([h, c]) as IDBRequest<Seen | undefined>;
    q.onsuccess = () => {
      const x = q.result;
      if (!x || x.reader !== undefined) return then(x, x?.reader ?? undefined);
      // (written by a page from before the marks were beside it)
      const o = s.get([h, c]) as IDBRequest<Row | undefined>;
      o.onsuccess = () => { let kept: ReaderState | undefined; try { kept = (JSON.parse(o.result!.json) as Thread).reader; } catch {} then(x, kept); };
    };
    return q;
  };
  return {
    async get(h, c) {
      let x: Seen | undefined;
      const r = await run("readonly", (s, seen) => { const q = seen.get([h, c]) as IDBRequest<Seen | undefined>; q.onsuccess = () => { x = q.result; }; return s.get([h, c]) as IDBRequest<Row | undefined>; });
      return r && { ...r, ...(x?.reader !== undefined ? { reader: x.reader } : {}), ...(x?.files ? { files: x.files } : {}) };
    },
    // (a chat written as a page went, after its other half had been let go: as the least recent)
    async keys() {
      let all: IDBValidKey[] = [];
      const its = await run("readonly", (s, seen) => { const q = s.getAllKeys(); q.onsuccess = () => { all = q.result; }; return seen.getAll() as IDBRequest<{ host: string; chat: string; at: number }[]>; });
      const had = new Set(its.map((x) => JSON.stringify([x.host, x.chat])));
      return [...its, ...(all as [string, string][]).filter((k) => !had.has(JSON.stringify(k))).map(([host, chat]) => ({ host, chat, at: 0 }))];
    },
    // (the marks read, changed and written in one go: no other tab's write comes between)
    put: async (r, by, marks = () => undefined, files) => {
      let its: IDBTransaction | undefined;
      const k = keyOf(r);
      try {
        await run("readwrite", (s, seen, t) => { putting.set(k, (its = t)); return marksOf(s, seen, r.host, r.chat, (x, kept) => {
          const w = by();
          if (w === null) return go(t);
          const write = (had: FileMark[] | undefined) => {
            const all = files && merge(files.mine, had ?? []);
            seen.put({ host: r.host, chat: r.chat, at: r.at, by: w, reader: marks(kept) ?? null, ...(all ? { files: all } : {}) });
            s.put(all ? { ...r, json: files!.json(all) } : r);
            go(t);
          };
          if (!files || !x || x.files) return write(x?.files);
          // (kept by a page from before they were beside it)
          const o = s.get([r.host, r.chat]) as IDBRequest<Row | undefined>;
          o.onsuccess = () => { let had: FileMark[] | undefined; try { had = marksFrom(JSON.parse(o.result!.json) as Thread, o.result!.at); } catch {} write(had); };
        }); }, true);
      } finally { if (putting.get(k) === its) putting.delete(k); }
    },
    // (one with nothing beside it yet: whose it is and when, for dropBy. Where there is, that stays, with its marks: in a
    //  write of its own, as that one fails then, and the page isn't there to say the chat's is to go on)
    //  (one under way for the chat would be undone with the page, and this one, which waits for it, too: it's given up first)
    leave: async ({ files, ...r }, by) => {
      try { putting.get(keyOf(r))?.abort(); } catch {}
      await run("readwrite", (s, _seen, t) => {
      const w = by();
      if (w === null) throw new Error("signed out");
      const beside = t.db.transaction("seen", "readwrite");
      beside.objectStore("seen").add({ host: r.host, chat: r.chat, at: r.at, by: w, ...(files ? { files } : {}) }).onerror = (e) => { e.preventDefault(); e.stopPropagation(); };
      beside.commit?.();
      return s.put(r);
      });
    },
    mark: async (h, c, by, marks) => void (await run("readwrite", (s, seen, t) => marksOf(s, seen, h, c, (x, kept) => {
      const w = x ? by() : null;
      if (w !== null) seen.put({ ...x, host: h, chat: c, by: w, reader: marks(kept) ?? null });
      go(t);
    }), true)),
    change: async (h, c, f, by) => void (await run("readwrite", (s, seen, t) => {
      const q = s.get([h, c]) as IDBRequest<Row | undefined>;
      q.onsuccess = () => {
        const x = seen.get([h, c]) as IDBRequest<Seen | undefined>;
        x.onsuccess = () => {
          const had = x.result?.files, r = q.result && f(had ? { ...q.result, files: had } : q.result), w = r ? by() : null;
          if (r && w !== null) {
            const { files, ...row } = r;
            seen.put({ ...x.result, host: h, chat: c, at: r.at, by: w, ...(files ? { files } : {}) });
            s.put(row);
          }
          go(t);
        };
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

/** A chat as it's kept here; `files`: those open beside it, and when each was (open-files.ts) */
export type Kept = KeptChat & { files: FileMark[] };
export function chatCache(rows: ChatRows = idbChatRows(), now: () => number = Date.now) {
  const quiet = (p: Promise<unknown>) => void p.catch(() => {});
  let changing: Promise<void> = Promise.resolve();
  const each = async (words: string, f: (t: Thread) => boolean, epoch: number) => {
    const has = JSON.stringify(words).slice(1, -1);
    const one = (r: Row) => {
      if (!r.json.includes(has) && !(r.files && JSON.stringify(r.files).includes(has))) return null;
      try {
        const t = JSON.parse(r.json) as Thread;
        if (!Array.isArray(t?.artifacts)) return null;
        if (r.files) Object.assign(t, filesBy(t, r.files));
        const files = marksMoved(t, r.files ?? marksFrom(t, r.at), () => f(t), now());
        return files && { ...r, json: JSON.stringify(t), files };
      } catch { return null; }
    };
    for (const x of await rows.keys()) await rows.change(x.host, x.chat, one, () => (linkEpoch() === epoch ? writer(rows, epoch) : null));
  };
  let slow = false; // (the database hasn't answered in time, or since)
  const soon = async <T>(ask: () => Promise<T>, none: T, later?: (value: T) => void): Promise<T> => {
    if (slow) return none;
    const asked = ask(), r = await within<T | "late">(asked, READ_WAIT_MS, "late");
    if (r !== "late") return r as T;
    slow = true;
    quiet(asked.finally(() => { slow = false; }).then(later));
    return none;
  };
  return {
    /** Once earlier changes are made. A page can still take its tabs if the host went ahead without waiting. */
    async get(host: string, chat: string, later?: (kept: Kept) => void): Promise<Kept | null> {
      await changing;
      const read = async () => {
        const r = await rows.get(host, chat);
        if (!r) return null;
        const thread = JSON.parse(r.json) as Thread, part = r.part === undefined ? undefined : partOf(r.part), last = part ? part.last : r.last;
        if (part === null || !thread || thread.id !== chat || !Array.isArray(thread.entries) || !Array.isArray(thread.artifacts) || !Number.isSafeInteger(last) || !Number.isSafeInteger(r.turnSeq)) return null;
        if (r.reader) thread.reader = r.reader; else if (r.reader === null) delete thread.reader;
        const files = r.files ?? marksFrom(thread, r.at);
        if (r.files) Object.assign(thread, filesBy(thread, files));
        return { files, thread, last: last!, turnSeq: r.turnSeq, named: r.named === true, ...(part?.from ? { from: part.from, events: part.events, lead: part.lead } : {}) };
      };
      try { return await soon(read, null, k => { if (k) later?.(k); }); } catch { return null; }
    },
    /** `base`: its marks as this tab last had them from here: what it changed since goes with what the other tabs did. Its
     *  marks as they're kept now; null: it wasn't. `files`: this tab's, which go with the other tabs' (open-files.ts). */
    async put(host: string, chat: string, k: KeptChat, base?: ReaderState, files?: FileMark[]): Promise<ReaderState | null> {
      // (a sign-out meanwhile, in this tab or another, forgot these copies (sign-out.ts): none is written after it)
      const epoch = linkEpoch();
      const row = rowOf(k);
      if (!row) { quiet(rows.del(host, chat)); return null; }
      const mine = k.thread.reader ?? {};
      let marks: ReaderState | null = null, wrote = false;
      const say = (l: FileMark[]) => JSON.stringify(l.map((f) => (f.s === "gone" || (f.s === "open" && !f.a) ? null : [f.id, f.s, f.a])).filter(Boolean));
      const { json } = row, over = files && { mine: files, json(all: FileMark[]) { if (say(all) === say(files)) return json; const both = JSON.stringify({ ...(JSON.parse(json) as Thread), ...filesBy(k.thread, all) }); return both.length + (row.part?.length ?? 0) > CHAT_MAX ? json : both; } };
      try {
        if (linkEpoch() !== epoch) return null;
        // (asked again as the write begins: the database may have been a while opening)
        await rows.put({ host, chat, at: now(), ...row }, () => (linkEpoch() === epoch ? writer(rows, epoch) : null), (kept) => (marks = mergeReader(base, mine, kept) ?? {}), over);
        wrote = true;
        const all = await rows.keys();
        if (all.length > COUNT_MAX) for (const x of all.sort((a, b) => a.at - b.at).slice(0, all.length - COUNT_MAX)) await rows.del(x.host, x.chat);
      } catch {}
      return wrote ? marks : null;
    },
    /** …as the page goes, which waits for no answer: the chat alone. Its marks and files are left apart (page/host-reader.ts). */
    leave(host: string, chat: string, k: KeptChat, files?: FileMark[]): void {
      const epoch = linkEpoch(), row = rowOf(k);
      if (row) quiet(rows.leave({ host, chat, at: now(), ...row, files }, () => (linkEpoch() === epoch ? writer(rows, epoch) : null)));
    },
    /** Only its marks, at once, if it's kept: as put. */
    async mark(host: string, chat: string, mine: ReaderState, base?: ReaderState): Promise<ReaderState | null> {
      const epoch = linkEpoch();
      let marks: ReaderState | null = null;
      try { await rows.mark(host, chat, () => (linkEpoch() === epoch ? writer(rows, epoch) : null), (kept) => (marks = mergeReader(base, mine, kept) ?? {})); } catch {}
      return marks;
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
