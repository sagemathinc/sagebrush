// A notebook's project writes that aren't in the project yet, kept in this browser (IndexedDB) so that a page left
// without a prompt (no user activation: the browser shows no beforeunload dialog) loses none of them. Each one is pushed
// again, by compare-and-swap or exclusive create, the next time the page attaches the same project for the same account.
//   - one record per (projectId, accountId, path): the latest bytes and the SHA-256 they replace (null: a file to create);
//   - removed when its push lands (only the record that page wrote or replayed: never one another tab kept there since),
//     when the project refuses it for good, at the account's sign-out (every project of it), and after MAX_AGE_MS
//     (checked at every load, for every record); kept when the project can't be reached now (offline, moving);
//   - a replay is authorized now, not then: only for the live session's account, through the server's checks; one
//     tab at a time per path (a Web Lock, held by a page from its write until its push ends, and by a replay), so a
//     draft another tab is still saving isn't replayed, and a tab waiting takes it over if that tab goes first.
// No path or content is logged.
import { openDb } from "../board/idb-open";
import { downloadName } from "../workspace/download-name";

export const DB = "sb-project-drafts";
export const MAX_AGE_MS = 7 * 24 * 3600 * 1000;

export interface Draft {
  projectId: string;
  accountId: string;
  /** the project path (absolute, as the port keeps it) */
  path: string;
  /** Python's path when it was written (the status line's name) */
  p: string;
  bytes: Uint8Array;
  /** the SHA-256 the write replaces, or null for a new file */
  base: string | null;
  /** when it was last written (ms) */
  at: number;
  /** this record's own id (random, per put): a page removes only the record it wrote or replayed, never one another
   * tab wrote since at the same path */
  id?: string;
}
export type DraftKey = [projectId: string, accountId: string, path: string];

export interface DraftStore {
  /** kept (true), or not (false: quota, private mode, blocked): the caller says so; with `ifId`, written only if the
   * record at its path is still the one with that id (false otherwise: another tab kept one there since);
   * `displaced` is told, in the same transaction, the record the put replaced (null: none) */
  put(d: Draft, ifId?: string, displaced?: (prev: Draft | null) => void): Promise<boolean>;
  /** the record at `k`, only if it is still the one with this id (none given: whatever is there) */
  del(k: DraftKey, id?: string): Promise<void>;
  list(projectId: string, accountId: string): Promise<Draft[]>;
  /** every record of the account (projectId null: of every project) */
  clear(projectId: string | null, accountId: string): Promise<void>;
  /** every record older than `before`, whatever its account */
  expire(before: number): Promise<void>;
}

/** A stored record, if well formed (anything else is ignored, and removed by expiry's sweep). */
export function draftOf(v: unknown): Draft | null {
  const d = v as Draft;
  if (!d || typeof d !== "object") return null;
  if (typeof d.projectId !== "string" || typeof d.accountId !== "string" || typeof d.path !== "string" || !d.path.startsWith("/")) return null;
  if (typeof d.p !== "string" || !(d.bytes instanceof Uint8Array) || !(d.base === null || typeof d.base === "string") || typeof d.at !== "number") return null;
  if (d.id !== undefined && typeof d.id !== "string") return null;
  return d;
}

/** The store in this browser's IndexedDB (opened bounded: one that can't be had fails each call, as a full one does). */
// (a sign-out under way in this page: nothing more is kept, so no write still queued lands after the sign-out's clear;
// IndexedDB runs one store's readwrite transactions in the order they were made, so a put already made completes first
// and the clear then removes it)
let signingOut = false;

export function browserDrafts(): DraftStore {
  let db: Promise<IDBDatabase> | null = null;
  const open = () => (db ??= openDb(DB, 1, (d) => { d.createObjectStore("drafts", { keyPath: ["projectId", "accountId", "path"] }); }, () => { db = null; })
    .catch((e) => { db = null; throw e; }));
  const tx = async <T>(mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T> | void): Promise<T | undefined> => {
    const s = (await open()).transaction("drafts", mode);
    const store = s.objectStore("drafts");
    const r = fn(store);
    return new Promise((ok, no) => {
      s.oncomplete = () => ok(r ? (r.result as T) : undefined);
      s.onerror = s.onabort = () => no(s.error ?? new Error("aborted"));
    });
  };
  const each = (pred: (d: Draft | null) => boolean) => tx("readwrite", (s) => {
    const c = s.openCursor();
    c.onsuccess = () => {
      const cur = c.result;
      if (!cur) return;
      if (pred(draftOf(cur.value))) cur.delete();
      cur.continue();
    };
  });
  return {
    async put(d, ifId, displaced) {
      if (signingOut) return true;
      try {
        let wrote = true, prev: Draft | null = null;
        await tx("readwrite", (s) => {
          if (ifId === undefined && !displaced) return s.put(d);
          // (read and written in one transaction: another tab's put at this path can't come between)
          const g = s.get([d.projectId, d.accountId, d.path]);
          g.onsuccess = () => {
            prev = draftOf(g.result);
            if (ifId === undefined || prev?.id === ifId) s.put(d);
            else wrote = false;
          };
        });
        if (wrote) displaced?.(prev);
        return wrote;
      } catch {
        return false;
      }
    },
    async del(k, id) {
      await tx("readwrite", (s) => {
        if (id === undefined) return s.delete(k);
        // (read and removed in one transaction: another tab's put at this path can't come between)
        const g = s.get(k);
        g.onsuccess = () => { if (draftOf(g.result)?.id === id) s.delete(k); };
      }).catch(() => {});
    },
    async list(projectId, accountId) {
      const all = (await tx<unknown[]>("readonly", (s) => s.getAll(IDBKeyRange.bound([projectId, accountId, ""], [projectId, accountId, "￿"]))).catch(() => [])) ?? [];
      return all.map(draftOf).filter((d): d is Draft => d !== null && d.projectId === projectId && d.accountId === accountId);
    },
    async clear(projectId, accountId) {
      await each((d) => d !== null && d.accountId === accountId && (projectId === null || d.projectId === projectId)).catch(() => {});
    },
    async expire(before) {
      await each((d) => d === null || d.at < before).catch(() => {});
    },
  };
}

/**
 * The store in memory: the tests'; and the page's where IndexedDB isn't there (durable false), where nothing outlives
 * the page: each put then says it wasn't kept (false), so the page says so, as for a full store.
 */
export function memoryDrafts(o: { durable?: boolean } = {}): DraftStore & { all(): Draft[]; failPut?: boolean } {
  const m = new Map<string, Draft>();
  const key = (k: DraftKey) => JSON.stringify(k);
  const self = {
    failPut: o.durable === false,
    all: () => [...m.values()],
    async put(d: Draft, ifId?: string, displaced?: (prev: Draft | null) => void) {
      if (signingOut) return true;
      if (self.failPut) return false;
      const k = key([d.projectId, d.accountId, d.path]);
      if (ifId !== undefined && m.get(k)?.id !== ifId) return false;
      const prev = m.get(k) ?? null;
      m.set(k, { ...d, bytes: d.bytes.slice() });
      displaced?.(prev);
      return true;
    },
    async del(k: DraftKey, id?: string) {
      if (id === undefined || m.get(key(k))?.id === id) m.delete(key(k));
    },
    async list(projectId: string, accountId: string) {
      return [...m.values()].filter((d) => d.projectId === projectId && d.accountId === accountId);
    },
    async clear(projectId: string | null, accountId: string) {
      for (const [k, d] of m) if (d.accountId === accountId && (projectId === null || d.projectId === projectId)) m.delete(k);
    },
    async expire(before: number) {
      for (const [k, d] of m) if (d.at < before) m.delete(k);
    },
  };
  return self;
}

let shared: DraftStore | null = null;
/** this page's store (IndexedDB, or memory where there is none) */
export function pageDrafts(): DraftStore {
  return (shared ??= typeof indexedDB === "undefined" ? memoryDrafts({ durable: false }) : browserDrafts());
}

/** Every draft of the account, of one project or of all (null): the session's sign-out, here or in another tab. */
export function clearDrafts(projectId: string | null, accountId: string, store: DraftStore = pageDrafts()): Promise<void> {
  signingOut = true;
  return store.clear(projectId, accountId);
}
/** whether a sign-out is under way in this page (nothing of the account is kept, replayed or offered then) */
export function isSigningOut(): boolean {
  return signingOut;
}
/** (tests) a new page: sign-out not under way */
export function resetSignOut() {
  signingOut = false;
}

const lockName = (k: DraftKey) => `sb-project-draft:${JSON.stringify(k)}`;
const browserLocks = () => (globalThis as { navigator?: Navigator }).navigator?.locks;

/**
 * `fn` holding this browser's lock on one draft (Web Locks), waiting for it while another tab holds it (that tab is
 * pushing the same path: its own pending write, or its replay). Without Web Locks, it runs at once (a second replay of
 * the same bytes is then seen as saved: project-port.ts).
 */
export async function withDraftLock(k: DraftKey, fn: () => Promise<void>, locks: LockManager | undefined = browserLocks()): Promise<void> {
  if (!locks) return fn();
  await locks.request(lockName(k), async () => { await fn(); });
}

/**
 * The lock on one draft held from now until `release()` (a page's own pending write at that path: no other tab replays
 * it meanwhile; if this page goes first, the lock goes with it and a tab waiting for it takes the draft over). Taken as
 * soon as the lock is free; released at once if `release()` came first.
 */
export function holdDraftLock(k: DraftKey, locks: LockManager | undefined = browserLocks()): () => void {
  if (!locks) return () => {};
  let release!: () => void;
  const done = new Promise<void>((r) => (release = r));
  void locks.request(lockName(k), () => done).catch(() => {});
  return release;
}

/**
 * A file name safe to offer for download: the basename only, no control characters (C0, C1), no invisible or
 * direction-changing format characters, at most 120 bytes, its extension kept.
 */
export function safeBasename(p: string): string {
  const base = p.slice(p.lastIndexOf("/") + 1).replace(/[\u0000-\u001f\u007f-\u009f\u00ad\u061c\u180e\u200b-\u200f\u2028-\u202e\u2060-\u206f\ufeff\ufff9-\ufffb\\/:*?"<>|]/g, "_").replace(/^\.+/, "_");
  return downloadName(base, 120) || "file";
}

/**
 * A button that offers `bytes` as a download named `name` (sanitized here), only when the person clicks it: a Blob of
 * application/octet-stream through an anchor with the download attribute, never navigated to or opened by this origin,
 * so a draft of an HTML file can never render as this page. Nothing is downloaded without that click (the bytes come
 * from notebook code). The bytes stay in the button until the page goes or `dismiss` removes it.
 */
export function downloadButton(name: string, bytes: Uint8Array, doc: Document = document, dismiss?: () => void): HTMLButtonElement {
  const b = doc.createElement("button");
  b.type = "button";
  b.textContent = `Download your version of ${safeBasename(name)}`;
  b.addEventListener("click", () => {
    offerDownload(name, bytes, doc);
    dismiss?.();
  });
  return b;
}

/** The download itself (downloadButton's click only). */
function offerDownload(name: string, bytes: Uint8Array, doc: Document): void {
  const url = URL.createObjectURL(new Blob([bytes as BlobPart], { type: "application/octet-stream" }));
  const a = doc.createElement("a");
  a.href = url;
  a.download = safeBasename(name);
  a.rel = "noopener";
  a.style.display = "none";
  doc.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}
