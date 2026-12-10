// A notebook's project writes that aren't in the project yet, kept in this browser (IndexedDB) so that a page left
// without a prompt (no user activation: the browser shows no beforeunload dialog) loses none of them. Each one is pushed
// again, by compare-and-swap or exclusive create, the next time the page attaches the same project for the same account.
//   - one record per (projectId, accountId, path): the latest bytes and the SHA-256 they replace (null: a file to create);
//   - removed when its push lands, when the project refuses it for good, at the account's sign-out (every project of
//     it), and after MAX_AGE_MS (checked at every load, for every record);
//   - a replay is authorized now, not then: only for the live session's account, through the server's checks; one
//     tab at a time per record (a Web Lock), so two tabs never replay it twice.
// No path or content is logged.
import { openDb } from "../board/idb-open";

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
}
export type DraftKey = [projectId: string, accountId: string, path: string];

export interface DraftStore {
  /** kept (true), or not (false: quota, private mode, blocked): the caller says so */
  put(d: Draft): Promise<boolean>;
  del(k: DraftKey): Promise<void>;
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
    async put(d) {
      if (signingOut) return true;
      try {
        await tx("readwrite", (s) => s.put(d));
        return true;
      } catch {
        return false;
      }
    },
    async del(k) {
      await tx("readwrite", (s) => s.delete(k)).catch(() => {});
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

/** The store in memory (tests; and where IndexedDB isn't there: then nothing outlives the page, as before). */
export function memoryDrafts(): DraftStore & { all(): Draft[]; failPut?: boolean } {
  const m = new Map<string, Draft>();
  const key = (k: DraftKey) => JSON.stringify(k);
  const self = {
    failPut: false,
    all: () => [...m.values()],
    async put(d: Draft) {
      if (signingOut) return true;
      if (self.failPut) return false;
      m.set(key([d.projectId, d.accountId, d.path]), { ...d, bytes: d.bytes.slice() });
      return true;
    },
    async del(k: DraftKey) {
      m.delete(key(k));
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
  return (shared ??= typeof indexedDB === "undefined" ? memoryDrafts() : browserDrafts());
}

/** Every draft of the account, of one project or of all (null): the session's sign-out, here or in another tab. */
export function clearDrafts(projectId: string | null, accountId: string, store: DraftStore = pageDrafts()): Promise<void> {
  signingOut = true;
  return store.clear(projectId, accountId);
}
/** (tests) a new page: sign-out not under way */
export function resetSignOut() {
  signingOut = false;
}

/**
 * `fn` holding this browser's lock on one draft (Web Locks), or not at all if another tab holds it now (that tab is
 * replaying it): true if it ran. Without Web Locks, it runs (one tab).
 */
export async function withDraftLock(k: DraftKey, fn: () => Promise<void>, locks: LockManager | undefined = (globalThis as { navigator?: Navigator }).navigator?.locks): Promise<boolean> {
  if (!locks) {
    await fn();
    return true;
  }
  let ran = false;
  await locks.request(`sb-project-draft:${JSON.stringify(k)}`, { ifAvailable: true }, async (lock) => {
    if (!lock) return;
    ran = true;
    await fn();
  });
  return ran;
}

/** A file name safe to offer for download: the basename only, no control characters, at most 120 characters. */
export function safeBasename(p: string): string {
  const base = p.slice(p.lastIndexOf("/") + 1).replace(/[\u0000-\u001f\u007f\\/:*?"<>|]/g, "_").replace(/^\.+/, "_").slice(0, 120);
  return base || "file";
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
