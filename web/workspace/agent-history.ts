// The notebooks' TimeTravel an agent's writes keep versions in (S6; api.ts NB_HISTORY_HOOK): installed by each page that
// runs agents (the Agents page, the notebook page), as only a page has the history's classes (its own bundle,
// sagebrush-history.js). One history per notebook per tab: the "sagebrush-history" channel doesn't bring a tab its own
// messages, so two histories of one notebook in one tab would never see each other's versions and would commit from a
// stale head. So it is the page's own when the page shows that notebook (`shown`), else one this tab opens for agents'
// writes, shared by them while any is under way (api.ts runs them one at a time per notebook), and closed after the
// last. Another tab's history of the notebook hears its versions on the channel, as it hears any tab's.
import { BOARD_HISTORY_HOOK, NB_HISTORY_HOOK, NB_JOURNAL_HOOK, type AuthoredHistory } from "./api";
import { authorOf, type Author } from "./author";

// (an agent's change whose result's version was missed (written, TimeTravel refusing it then): noted per notebook in
// this browser, its version's key and author, so the notebook's next open, recording that version, records it as the
// agent's (takeMissed); one per notebook, the latest)
const MISSED = "sb-agent-missed:";
function noteMissed(ref: string, key: string, author: Author) {
  try { localStorage.setItem(MISSED + ref, JSON.stringify({ key, author })); } catch {}
}
/** The meta of the version the notebook `ref`'s open records, when it is an agent's change whose version was missed
 * (its key `key`, as history.js missedKey makes it): {author, step: "after"}, else null. The note is let go either
 * way: only the first version recorded after it can be that change's. */
export function takeMissed(ref: string, key: string): { author: Author; step: "after" } | null {
  let note: any = null;
  try { note = JSON.parse(localStorage.getItem(MISSED + ref) ?? "null"); localStorage.removeItem(MISSED + ref); } catch { return null; }
  const author = authorOf(note?.author);
  return author && typeof note?.key === "string" && note.key === key ? { author, step: "after" } : null;
}

// (an agent's change of a notebook or a whiteboard, from before its versions are kept till after: a lock of the browser's, shared, so every
//  tab can tell that what is stored now may be its result, whose version it is about to keep as the agent's)
const WRITING = "sagebrush-agent-write:";
async function begun(ref: string): Promise<() => void> {
  const locks = globalThis.navigator?.locks;
  if (!locks) return () => {};
  return new Promise((ready) => { void locks.request(WRITING + ref, { mode: "shared" }, () => new Promise<void>((end) => ready(end))).catch(() => ready(() => {})); });
}
/** Whether an agent is changing the notebook `ref` now, in any tab: null, or `ended`, which resolves once it has. (In an
 *  object: who asks may hold what the agent waits for, so asking never waits for the agent.) */
export async function agentWriting(ref: string): Promise<{ ended: Promise<void> } | null> {
  const locks = globalThis.navigator?.locks;
  if (!locks || !(await locks.query()).held?.some((l) => l.name === WRITING + ref)) return null;
  return { ended: locks.request(WRITING + ref, () => {}).then(() => {}) };
}

/** What `read` gives, read while no agent is changing `ref` in any tab: the version of what it finds is kept by then, as the
 *  agent's, so whoever shows it makes none of its own. (Not longer than this for one that doesn't end: what the person has to
 *  save waits behind it. Never asked while holding the workspace's lock, which the agent's change needs.) */
export async function betweenAgentWrites<T>(ref: string, read: () => Promise<T>, ms = 5_000): Promise<T> {
  const locks = globalThis.navigator?.locks;
  if (!locks) return read();
  let began = false;
  const once = () => { began = true; return read(); };
  try { return await locks.request(WRITING + ref, { signal: AbortSignal.timeout(ms) }, once) as T; } catch (e) { if (began) throw e; return read(); }
}

/** A notebook's TimeTravel as this needs it: history.js NotebookHistory (init, keep, close). */
type History = { init(): Promise<unknown>; keep(doc: unknown, meta: unknown, main: IDBDatabase): Promise<unknown>; fits(from: unknown, doc: unknown, meta: unknown): boolean; versionKey(doc: unknown): string; missedKey(doc: unknown): string; close(): void };
export type AgentHistoryDeps = {
  /** the history's classes (the page's sagebrush-history.js) */
  load: () => Promise<{ NotebookHistory: new (store: unknown) => History; journalClasses?: (stores: { IdbStore: unknown; IdbPatchStore: unknown }) => { JournalStore: new (db: IDBDatabase, hdb: IDBDatabase, id: string, initial: unknown, mod: unknown) => unknown } }>;
  /** TimeTravel's database ("sagebrush-history"), or null where there is none */
  db: () => Promise<IDBDatabase | null>;
  /** the page's IdbPatchStore (notebook/stores.js: its gate, its queue and the workspace's lock are the page's) */
  IdbPatchStore: new (db: IDBDatabase, id: string, opts?: { followPhase?: boolean }) => unknown;
  /** the page's IdbStore (notebook/stores.js): with IdbPatchStore, the journal's stores for a write no tab holds */
  IdbStore?: unknown;
  /** whiteboards' TimeTravel, where the page's agents change them: its database, and the history of the board whose store
   *  is given (agents/om/whiteboard-tools.ts boardHistory) */
  boards?: { db: () => Promise<IDBDatabase | null>; open: (mod: unknown, store: unknown) => Promise<AuthoredHistory> };
  /** the page's own history of `ref`, when the page shows that notebook and keeps it the classic way; else null */
  shown?: (ref: string) => History | null;
};

/** The hook (api.ts NB_HISTORY_HOOK.open), installed: replaces one installed before. Returns the uninstall, and `idle(ref)`,
 *  which resolves once no agent's history of `ref` is open in this tab (the page awaits it before opening its own). */
export function installAgentHistory(d: AgentHistoryDeps): { uninstall(): void; idle(ref: string): Promise<void> } {
  const open = new Map<string, { h: Promise<History>; users: number; done: Promise<void>; end: () => void }>();
  // If the page leaves during keep(), the shown history can still be
  // draining autosaves. Wait for it too before reopening the same notebook.
  const keeping = new Map<string, Promise<void>>();
  NB_HISTORY_HOOK.open = async (ref: string, main: IDBDatabase): Promise<AuthoredHistory | null> => {
    const ended = await begun(ref);
    try {
      const h = await openFor(ref, main), close = h.close;
      return { ...h, close() { try { close(); } finally { ended(); } } };
    } catch (e) { ended(); throw e; }
  };
  const openFor = async (ref: string, main: IDBDatabase): Promise<AuthoredHistory> => {
    const own = d.shown?.(ref) ?? null;
    if (own) return { keep: async (doc, meta) => {
      const result = own.keep(doc, meta, main);
      const done = result.then(() => {}, () => {});
      keeping.set(ref, done);
      try { return await result; }
      finally { if (keeping.get(ref) === done) keeping.delete(ref); }
    }, fits: (from, doc, meta) => own.fits(from, doc, meta), same: (a, b) => own.versionKey(a) === own.versionKey(b), missed: (doc, a) => noteMissed(ref, own.missedKey(doc), a), close() {} };
    let o = open.get(ref);
    if (!o) {
      let end!: () => void;
      const done = new Promise<void>((r) => (end = r));
      const h = (async () => {
        const [mod, db] = await Promise.all([d.load(), d.db()]);
        if (!db) throw new Error("TimeTravel needs this browser's storage, which isn't available here");
        const h = new mod.NotebookHistory(new d.IdbPatchStore(db, ref));
        await h.init();
        return h;
      })();
      o = { h, users: 0, done, end };
      open.set(ref, o);
    }
    o.users++;
    const mine = o;
    const release = () => {
      if (--mine.users > 0) return;
      if (open.get(ref) === mine) open.delete(ref);
      void mine.h.then((h) => h.close(), () => {}).finally(mine.end);
    };
    let h: History;
    try { h = await mine.h; } catch (e) { release(); throw e; }
    let closed = false;
    return { keep: (doc, meta) => h.keep(doc, meta, main), fits: (from, doc, meta) => h.fits(from, doc, meta), same: (a, b) => h.versionKey(a) === h.versionKey(b), missed: (doc, a) => noteMissed(ref, h.missedKey(doc), a), close() { if (!closed) { closed = true; release(); } } };
  };
  // (a whiteboard's, by the name its page keeps it under (web/board/page.ts documentId, historyKey), made here for one no
  // page has opened yet; opened anew for each write, api.ts running them one at a time for each board)
  const boards = d.boards;
  if (boards) BOARD_HISTORY_HOOK.open = async (ref) => {
    const ended = await begun(ref);
    try {
      const name = "sagebrush-board:local:" + ref + "#outputs";
      let id = localStorage.getItem(name);
      if (!id || !/^[0-9a-f]{32}$/.test(id)) localStorage.setItem(name, id = [...crypto.getRandomValues(new Uint8Array(16))].map((b) => b.toString(16).padStart(2, "0")).join(""));
      const [mod, db] = await Promise.all([d.load(), boards.db()]);
      const h = db ? await boards.open(mod, new d.IdbPatchStore(db, `board:local:${ref}:${id}`, { followPhase: true })) : null;
      if (!h) { ended(); return null; }
      return { ...h, close() { try { h.close(); } finally { ended(); } } };
    } catch (e) { ended(); throw e; }
  };
  // (an agent's write of a notebook under sync's journal that no tab holds: a fresh journal store for it, of the
  // page's own classes and stores (api.ts NB_JOURNAL_HOOK), never one the page shows)
  let kit: { JournalStore: new (db: IDBDatabase, hdb: IDBDatabase, id: string, initial: unknown, mod: unknown) => unknown } | null = null;
  if (d.IdbStore) NB_JOURNAL_HOOK.store = async (main: IDBDatabase, ref: string) => {
    const [mod, db] = await Promise.all([d.load(), d.db()]);
    if (!db) throw new Error("TimeTravel needs this browser's storage, which isn't available here");
    if (typeof mod.journalClasses !== "function") throw new Error("this page's TimeTravel can't write a notebook under sync's journal");
    kit ??= mod.journalClasses({ IdbStore: d.IdbStore, IdbPatchStore: d.IdbPatchStore });
    return new kit.JournalStore(main, db, ref, undefined, mod);
  };
  return {
    uninstall() { if (NB_HISTORY_HOOK.open) NB_HISTORY_HOOK.open = undefined; BOARD_HISTORY_HOOK.open = undefined; NB_JOURNAL_HOOK.store = undefined; },
    idle: (ref) => open.get(ref)?.done ?? keeping.get(ref) ?? Promise.resolve(),
  };
}
