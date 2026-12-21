// The notebooks' TimeTravel an agent's writes keep versions in (S6; api.ts NB_HISTORY_HOOK): installed by each page that
// runs agents (the Agents page, the notebook page), as only a page has the history's classes (its own bundle,
// sagebrush-history.js). One history per notebook per tab: the "sagebrush-history" channel doesn't bring a tab its own
// messages, so two histories of one notebook in one tab would never see each other's versions and would commit from a
// stale head. So it is the page's own when the page shows that notebook (`shown`), else one this tab opens for agents'
// writes, shared by them while any is under way (api.ts runs them one at a time per notebook), and closed after the
// last. Another tab's history of the notebook hears its versions on the channel, as it hears any tab's.
import { NB_HISTORY_HOOK, type AuthoredHistory } from "./api";

/** A notebook's TimeTravel as this needs it: history.js NotebookHistory (init, keep, close). */
type History = { init(): Promise<unknown>; keep(doc: unknown, meta: unknown): Promise<unknown>; fits(from: unknown, doc: unknown, meta: unknown): boolean; close(): void };
export type AgentHistoryDeps = {
  /** the history's classes (the page's sagebrush-history.js) */
  load: () => Promise<{ NotebookHistory: new (store: unknown) => History }>;
  /** TimeTravel's database ("sagebrush-history"), or null where there is none */
  db: () => Promise<IDBDatabase | null>;
  /** the page's IdbPatchStore (notebook/stores.js: its gate, its queue and the workspace's lock are the page's) */
  IdbPatchStore: new (db: IDBDatabase, id: string) => unknown;
  /** the page's own history of `ref`, when the page shows that notebook and keeps it the classic way; else null */
  shown?: (ref: string) => History | null;
};

/** The hook (api.ts NB_HISTORY_HOOK.open), installed: replaces one installed before. Returns the uninstall, and `idle(ref)`,
 *  which resolves once no agent's history of `ref` is open in this tab (the page awaits it before opening its own). */
export function installAgentHistory(d: AgentHistoryDeps): { uninstall(): void; idle(ref: string): Promise<void> } {
  const open = new Map<string, { h: Promise<History>; users: number; done: Promise<void>; end: () => void }>();
  NB_HISTORY_HOOK.open = async (ref: string): Promise<AuthoredHistory | null> => {
    const own = d.shown?.(ref) ?? null;
    if (own) return { keep: (doc, meta) => own.keep(doc, meta), fits: (from, doc, meta) => own.fits(from, doc, meta), close() {} };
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
    return { keep: (doc, meta) => h.keep(doc, meta), fits: (from, doc, meta) => h.fits(from, doc, meta), close() { if (!closed) { closed = true; release(); } } };
  };
  return {
    uninstall() { if (NB_HISTORY_HOOK.open) NB_HISTORY_HOOK.open = undefined; },
    idle: (ref) => open.get(ref)?.done ?? Promise.resolve(),
  };
}
