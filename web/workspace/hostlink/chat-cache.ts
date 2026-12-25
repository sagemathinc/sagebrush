// The chats of the person's hosts as this browser last saw them, kept in it (IndexedDB), so a chat opened again shows at
// once, before the host has answered, or while it can't be reached. The host keeps the chat: what's here is only shown
// first, each with the number of the last event in it, and the host is asked for what came after (host-chats.ts).
//
// Bounded: CHAT_MAX characters a chat, COUNT_MAX chats, the least recently seen let go first; a host forgotten here has
// its chats forgotten too (keepOnly). Anything that fails (no IndexedDB, a full disk) only means the chat is read from
// its host, as it would be the first time.
import type { KeptChat } from "./host-chats";
import type { Thread } from "../agent-chat/events";
import { deleteDb, HOST_CHATS_DB, linkEpoch } from "./sign-out";

export const CHAT_MAX = 8_000_000, COUNT_MAX = 200;
type Row = { host: string; chat: string; at: number; last: number; turnSeq: number; json: string };
export type ChatRows = { get(host: string, chat: string): Promise<Row | undefined>; keys(): Promise<{ host: string; chat: string; at: number }[]>; put(r: Row): Promise<void>; del(host: string, chat: string): Promise<void> };

/** Keep only these hosts' chats of what this browser has: with none, the database goes (and isn't made for looking). */
export const keepOnlyHosts = (hosts: Set<string>, cache = chatCache()): Promise<unknown> => (hosts.size ? cache.keepOnly(hosts) : deleteDb(HOST_CHATS_DB));

/** The rows in IndexedDB: the chats, and beside them when each was last seen (so listing them reads no chat). */
export function idbChatRows(name = HOST_CHATS_DB): ChatRows {
  let db: Promise<IDBDatabase> | null = null;
  const open = () => (db ??= new Promise<IDBDatabase>((ok, no) => {
    const r = indexedDB.open(name, 1);
    r.onupgradeneeded = () => { for (const s of ["chats", "seen"]) r.result.createObjectStore(s, { keyPath: ["host", "chat"] }); };
    r.onsuccess = () => { r.result.onversionchange = () => { r.result.close(); db = null; }; ok(r.result); };
    r.onerror = () => no(r.error);
  }).catch((e) => { db = null; throw e; }));
  const run = async <T>(mode: IDBTransactionMode, f: (chats: IDBObjectStore, seen: IDBObjectStore) => IDBRequest<T>): Promise<T> => {
    const t = (await open()).transaction(["chats", "seen"], mode), q = f(t.objectStore("chats"), t.objectStore("seen"));
    return new Promise((ok, no) => { t.oncomplete = () => ok(q.result); t.onerror = t.onabort = () => no(t.error ?? q.error); });
  };
  return {
    get: (h, c) => run("readonly", (s) => s.get([h, c]) as IDBRequest<Row | undefined>),
    keys: () => run("readonly", (_s, seen) => seen.getAll() as IDBRequest<{ host: string; chat: string; at: number }[]>),
    put: async (r) => void (await run("readwrite", (s, seen) => { seen.put({ host: r.host, chat: r.chat, at: r.at }); return s.put(r); })),
    del: async (h, c) => void (await run("readwrite", (s, seen) => { seen.delete([h, c]); return s.delete([h, c]); })),
  };
}

export function chatCache(rows: ChatRows = idbChatRows(), now: () => number = Date.now) {
  const quiet = (p: Promise<unknown>) => void p.catch(() => {});
  return {
    async get(host: string, chat: string): Promise<KeptChat | null> {
      try {
        const r = await rows.get(host, chat);
        if (!r) return null;
        const thread = JSON.parse(r.json) as Thread;
        if (!thread || thread.id !== chat || !Array.isArray(thread.entries) || !Array.isArray(thread.artifacts) || !Number.isSafeInteger(r.last) || !Number.isSafeInteger(r.turnSeq)) return null;
        return { thread, last: r.last, turnSeq: r.turnSeq };
      } catch { return null; }
    },
    put(host: string, chat: string, k: KeptChat) {
      // (a sign-out meanwhile, in this tab or another, forgot these copies (sign-out.ts): none is written after it)
      const epoch = linkEpoch();
      const json = JSON.stringify(k.thread);
      if (json.length > CHAT_MAX) { quiet(rows.del(host, chat)); return; }
      quiet((async () => {
        if (linkEpoch() !== epoch) return;
        await rows.put({ host, chat, at: now(), last: k.last, turnSeq: k.turnSeq, json });
        const all = await rows.keys();
        if (all.length > COUNT_MAX) for (const x of all.sort((a, b) => a.at - b.at).slice(0, all.length - COUNT_MAX)) await rows.del(x.host, x.chat);
      })());
    },
    drop(host: string, chat: string) { quiet(rows.del(host, chat)); },
    /** The chats kept, and when each was last written (no chat is read for it). */
    async list(): Promise<{ host: string; chat: string; at: number }[]> { try { return await rows.keys(); } catch { return []; } },
    async keepOnly(hosts: Set<string>) { try { for (const x of await rows.keys()) if (!hosts.has(x.host)) await rows.del(x.host, x.chat); } catch {} },
  };
}
