// The LaTeX editor's drafts (autosave.ts; plan U8 r5): each editor's latest text, kept in this browser until a write
// of the file covers it, so that no edit is lost when the page goes away before its write lands. One record per
// (fid, writerId): a fresh writerId per editor instance, so two tabs never replace each other's draft.
//   - localStorage, written synchronously on every edit (durable before anything else happens), for a draft of up
//     to LS_CHARS characters;
//   - and every one in IndexedDB ("sagebrush-tex-drafts"), durable when its transaction completes: the only store of a
//     larger draft, and of one localStorage has no room for; and a browser that ends as a whole (a crash, the power gone)
//     loses the last seconds of localStorage, not what was written here. One write of a draft at a time, its newest text next.
// The record with the higher gen is the draft, whichever store has it. A removal is conditional, checked at the time of the
// mutation: only this writer's record, and only if its gen is at most the gen acknowledged, so an older acknowledgement
// never removes a newer draft. A removed draft leaves its gen in both stores, and none up to that is found again:
//   - in localStorage ("over"), at once, till the database has let go of its record: for a page that ends in between;
//   - in the database (OVER), with the removal: for a browser that ends as a whole, whose localStorage may have the draft
//     again. It goes after a day, once localStorage has nothing of that writer.
import type { Draft, DraftStore } from "./autosave";
import { EDIT_MAX } from "./save";

export const LS_PREFIX = "sb-tex-draft:";
/** where the database has up to which gen a writer's drafts are over: as rows of this, which is no document's id, each for
 *  "<fid>:<writerId>" */
export const OVER = "over";
const DAY = 86_400_000;
type Over = { fid: typeof OVER; writerId: string; gen: number; t: number };
/** characters (UTF-16 code units: 2 MiB) a draft may have in localStorage */
export const LS_CHARS = 1 << 20;

/** A stored record, if it is a well-formed draft of `fid` (anything else is ignored). */
export function draftOf(v: unknown, fid: string): Draft | null {
  const d = v as Draft;
  if (!d || typeof d !== "object" || d.fid !== fid || typeof d.writerId !== "string" || !/^[0-9a-f]{32}$/.test(d.writerId)) return null;
  if (!Number.isSafeInteger(d.gen) || d.gen < 1 || !Number.isSafeInteger(d.baseRev) || d.baseRev < 0) return null;
  if (typeof d.text !== "string" || d.text.length > EDIT_MAX || typeof d.path !== "string" || typeof d.t !== "number") return null;
  return { fid: d.fid, writerId: d.writerId, gen: d.gen, path: d.path, baseRev: d.baseRev, text: d.text, t: d.t, ...(d.down ? { down: 1 as const } : {}) };
}

/** Up to which gen the drafts of this writer are over (the note above); 0: none is known to be. */
export function overUpTo(ls: Storage, fid: string, w: string): number {
  try { const g = Number(JSON.parse(ls.getItem(LS_PREFIX + fid + ":" + w) ?? "null")?.over); return g > 0 ? g : 0; } catch { return 0; }
}

/** What is found, of the drafts as they're in localStorage and in the database: of each writer of a document the latest, none that
 *  is over (`over`: the gen the database says; a draft turned down at that very gen was marked after it). One that isn't in
 *  localStorage as it is in the database had no room there, or the browser lost it: then nothing may be known of a removal
 *  either, so it counts as turned down, and is asked about. */
function found(inLs: Draft[], inDb: Draft[], over: (d: Draft) => number): Draft[] {
  const best = new Map<string, Draft>(), key = (d: Draft) => d.fid + ":" + d.writerId, here = new Set(inLs.map((d) => key(d) + ":" + d.gen));
  for (const x of [...inLs, ...inDb]) {
    const o = over(x), d: Draft = here.has(key(x) + ":" + x.gen) ? x : { ...x, down: 1 }, b = best.get(key(x));
    if (x.gen > o || (x.gen === o && x.down)) if (!b || d.gen > b.gen || (d.gen === b.gen && d.down)) best.set(key(x), d);
  }
  return [...best.values()];
}

/** An editor that is open holds the lock of this name and its writer id. */
export const DRAFT_OPEN = "sb-tex-draft-open:";

const OPEN_MS = 5000;
/** The drafts of every document in this browser, only looked at: no database is made. `whole`: all of it could be read. */
export async function draftsHere(): Promise<{ drafts: Draft[]; whole: boolean }> {
  const here: Draft[] = [], there: Draft[] = [], cut = new Map<string, number>(); // (up to where each writer's are over, as the database says)
  let whole = true;
  const add = (to: Draft[], v: unknown) => { const fid = (v as { fid?: unknown } | null)?.fid, d = typeof fid === "string" ? draftOf(v, fid) : null; if (d) to.push(d); };
  for (let i = 0; i < localStorage.length; i++) {
    const k = localStorage.key(i);
    if (k?.startsWith(LS_PREFIX)) try { add(here, JSON.parse(localStorage.getItem(k) ?? "null")); } catch {}
  }
  await new Promise<void>((done) => {
    let made = false;
    const r = indexedDB.open("sagebrush-tex-drafts"), end = (ok: boolean) => { clearTimeout(late); whole &&= ok; done(); }, late = setTimeout(end, OPEN_MS, false);
    r.onupgradeneeded = () => { made = true; r.transaction!.abort(); };
    r.onerror = () => end(made);
    r.onsuccess = () => {
      const db = r.result, over = (ok: boolean) => { db.close(); end(ok); };
      try {
        const q = db.transaction("drafts", "readonly").objectStore("drafts").openCursor();
        q.onsuccess = () => { const c = q.result; if (c) { if (c.value?.fid === OVER) cut.set(c.value.writerId, c.value.gen); else add(there, c.value); c.continue(); } else over(true); };
        q.onerror = () => over(false);
      } catch { over(false); }
    };
  });
  return { drafts: found(here, there, (d) => Math.max(overUpTo(localStorage, d.fid, d.writerId), cut.get(d.fid + ":" + d.writerId) ?? 0)), whole };
}

/** A fresh writer id: 128 random bits, hex. */
export function newWriterId(): string {
  const b = crypto.getRandomValues(new Uint8Array(16));
  return [...b].map((x) => x.toString(16).padStart(2, "0")).join("");
}

const IDBKeyRangeOf = (fid: string) => () => IDBKeyRange.bound([fid, ""], [fid, "\uffff"]);

export function browserDrafts(ls: Storage = localStorage, idb: IDBFactory = indexedDB): DraftStore {
  let db: Promise<IDBDatabase> | null = null;
  const open = () => (db ??= new Promise<IDBDatabase>((res, rej) => {
    const r = idb.open("sagebrush-tex-drafts", 1);
    r.onupgradeneeded = () => { r.result.createObjectStore("drafts", { keyPath: ["fid", "writerId"] }); };
    r.onsuccess = () => res(r.result);
    r.onerror = () => { db = null; rej(r.error); };
  }));
  // (one transaction; resolves when it has completed: the durability point)
  const tx = <T>(mode: IDBTransactionMode, f: (st: IDBObjectStore, out: (v: T) => void) => void) => open().then((d) => new Promise<T>((res, rej) => {
    const t = d.transaction("drafts", mode), st = t.objectStore("drafts");
    let out: T; f(st, (v) => (out = v));
    t.oncomplete = () => res(out); t.onerror = () => rej(t.error); t.onabort = () => rej(t.error ?? new Error("aborted"));
  }));
  const lsKey = (fid: string, w: string) => LS_PREFIX + fid + ":" + w;
  const genOf = (v: string) => { try { const r = JSON.parse(v); return Number(r?.over ?? r?.gen); } catch { return Infinity; } };
  const dropLs = (k: string, upTo: number) => { const v = ls.getItem(k); if (v !== null && !(genOf(v) > upTo)) ls.removeItem(k); };
  // (shorter than the draft it replaces, so a full storage takes it too)
  /** Whether localStorage says now that they're over (a newer draft there says so too). */
  const endLs = (k: string, upTo: number): boolean => {
    const v = ls.getItem(k), note = JSON.stringify({ over: upTo });
    if (v !== null && genOf(v) > upTo) return true;
    try { ls.setItem(k, note); return true; } catch {}
    ls.removeItem(k);
    try { ls.setItem(k, note); return true; } catch { return false; }
  };
  const overs = IDBKeyRangeOf(OVER);
  // (`marked`: one turned down at that very gen stays)
  const dropIdb = (fid: string, w: string, upTo: number, marked = false) => tx<void>("readwrite", (st) => {
    const g = st.get([fid, w]), o = st.getAll(overs());
    g.onsuccess = () => { const r = g.result as Draft | undefined; if (r && !(r.gen > upTo) && !(marked && r.down && r.gen === upTo)) st.delete([fid, w]); };
    o.onsuccess = () => {
      const me = fid + ":" + w, l = o.result as Over[], now = Date.now();
      if (!l.some((x) => x.writerId === me && x.gen >= upTo)) st.put({ fid: OVER, writerId: me, gen: upTo, t: now } satisfies Over);
      for (const x of l) if (x.writerId !== me && !(now - x.t < DAY) && ls.getItem(LS_PREFIX + x.writerId) === null) st.delete([OVER, x.writerId]);
    };
  });
  // (removals that only the database will know of: there was no room for the note)
  const ending = new Map<string, Promise<void>>();
  const newer = (d: Draft, v: Draft | null | undefined) => !!d.down && !!v && v.gen > d.gen;
  // (up to where each writer's are known to be gone from both stores, none put since: said to be over again, as a page does each time
  //  it's left, they need no note, which a page that ends right then couldn't take back)
  const clear = new Map<string, number>(), puts = new Map<string, number>();
  // (each draft's next text for the database, and its write under way)
  const next = new Map<string, Draft>(), storing = new Map<string, Promise<void>>();
  const store = (k: string, d: Draft): Promise<void> => {
    next.set(k, d);
    const now = storing.get(k);
    if (now) return now;
    const p = (async () => {
      try {
        for (let n; (n = next.get(k)); ) {
          const x = n;
          next.delete(k);
          try { await tx<void>("readwrite", (st) => { const g = st.get([x.fid, x.writerId]); g.onsuccess = () => { if (!newer(x, g.result)) st.put(x); }; }); } catch (e) { if (!next.has(k)) throw e; }
        }
      } finally { storing.delete(k); }
    })();
    storing.set(k, p);
    return p;
  };
  const drop = async (fid: string, w: string, upTo: number) => {
    const k = lsKey(fid, w), n = next.get(k);
    if ((clear.get(k) ?? 0) >= upTo) return;
    if (n && n.gen <= upTo) next.delete(k);
    const noted = endLs(k, upTo);
    // (after the write under way: the database takes them in their order)
    const at = puts.get(k), gone = () => { if (overUpTo(ls, fid, w)) dropLs(k, upTo); if (puts.get(k) === at) clear.set(k, upTo); };
    const p = dropIdb(fid, w, upTo).then(gone, (e) => open().then(() => { throw e; }, gone)); // (no database: nothing is in it)
    if (!noted) { ending.set(k, p); const end = () => { if (ending.get(k) === p) ending.delete(k); }; p.then(end, end); }
    await p.catch(() => {});
  };
  return {
    drop,
    put(d) {
      const k = lsKey(d.fid, d.writerId);
      clear.delete(k); puts.set(k, (puts.get(k) ?? 0) + 1);
      if (d.text.length <= LS_CHARS) {
        const was = ls.getItem(k);
        if (d.down && was !== null && genOf(was) > d.gen) return true;
        let room = true;
        try { ls.setItem(k, JSON.stringify(d)); } catch { room = false; }
        const stored = store(k, d);
        // (no room in either: the saver's failed state)
        if (!room) return stored;
        stored.catch(() => {});
        return true;
      }
      // (the smaller draft it replaces, in localStorage, goes once this one is durable)
      return store(k, d).then(() => dropLs(k, d.gen - 1));
    },
    ending: (fid, w) => ending.get(lsKey(fid, w)) ?? null,
    async all(fid) {
      const out: Draft[] = [], look = () => {
        for (let i = 0; i < ls.length; i++) {
          const k = ls.key(i);
          if (!k || !k.startsWith(LS_PREFIX + fid + ":")) continue;
          try { const d = draftOf(JSON.parse(ls.getItem(k) ?? "null"), fid); if (d) out.push(d); } catch {}
        }
      };
      // (before the database is read and after: one that another tab keeps or removes meanwhile is known of)
      look();
      const over = new Map<string, number>();
      const rows = await tx<Draft[]>("readonly", (st, ret) => {
        const o = st.getAll(overs());
        o.onsuccess = () => { for (const x of o.result as Over[]) over.set(x.writerId, x.gen); };
        const q = st.getAll(IDBKeyRange.bound([fid, ""], [fid, "￿"]));
        q.onsuccess = () => ret((q.result as unknown[]).map((v) => draftOf(v, fid)).filter((d): d is Draft => !!d));
      }).catch(() => null);
      look();
      // (a note of a page that ended before the database had let go: done now. One turned down at that gen meanwhile, in another tab
      //  say, stays: looked at as it's done, and in localStorage only the note goes)
      if (rows) for (const k of Array.from({ length: ls.length }, (_, i) => ls.key(i) ?? "")) if (k.startsWith(LS_PREFIX + fid + ":")) {
        const w = k.slice(k.lastIndexOf(":") + 1), o = overUpTo(ls, fid, w);
        if (o) void dropIdb(fid, w, o, true).then(() => { if (overUpTo(ls, fid, w)) dropLs(k, o); }, () => {});
      }
      return found(out, rows ?? [], (d) => Math.max(overUpTo(ls, fid, d.writerId), over.get(fid + ":" + d.writerId) ?? 0));
    },
  };
}
