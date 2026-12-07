// Drafts and recovery copies for a notebook opened from a cocalc.ai project (the plan's document-layer annex §1.11, with
// Codex's final-round F3): the page's own copy of what it hasn't saved yet, and of what it saved recently, kept in this
// origin's IndexedDB (the per-project origin, so one project's drafts never meet another's).
//
//   draft    {kind: "draft", doc, baseSha, editGen, time}: edits not yet in the project; written on every save the
//            notebook asks for (500 ms after a change) and on pagehide
//   recovery {kind: "recovery", doc, savedSha, savedAt, placementAtSave, confirmations: [{placement, at}]}: what a
//            save put in the project, kept until it's confirmed there, because a save can land on a project's old host
//            after a move's final backup (the move fence, G2, is deferred)
//
// A recovery copy is confirmed only when BOTH hold: 24 h have passed since the save, and a read that matches it was
// made on the current placement after the last placement change and after those 24 h.  A matching read never deletes
// it; it only records a confirmation.  Only a confirmed copy may be deleted or evicted.
//
// Keys: sb-cocalc-draft:<project>:<path>:<tab>.  `kv` is {get, put, del, keys(prefix)}: idbKv() below, or a Map in tests.

export const RECOVERY_KEEP_MS = 24 * 60 * 60 * 1000;
/** Unsaved drafts expire after this; an unconfirmed recovery copy never expires by age alone. */
export const DRAFT_EXPIRY_MS = 30 * 24 * 60 * 60 * 1000;

const PREFIX = "sb-cocalc-draft:";
export const draftKey = (project, path, tab) => `${PREFIX}${project}:${path}:${tab}`;
const pathPrefix = (project, path) => `${PREFIX}${project}:${path}:`;

export class Drafts {
  /** @param o.kv storage; o.project, o.path, o.tab ids; o.now clock (ms) */
  constructor({ kv, project, path, tab, now = () => Date.now() }) {
    this.kv = kv; this.project = project; this.path = path; this.tab = tab; this.now = now;
    this.key = draftKey(project, path, tab);
  }

  /** This tab's unsaved edits, as of now. */
  writeDraft(doc, baseSha, editGen) {
    return this.kv.put(this.key, { kind: "draft", doc, baseSha, editGen, time: this.now() });
  }

  /** A save landed: this tab's draft becomes a recovery copy of what was saved (never deleted here). */
  saved(doc, savedSha, placement) {
    return this.kv.put(this.key, { kind: "recovery", doc, savedSha, savedAt: this.now(), placementAtSave: placement, placementChangedAt: null, confirmations: [] });
  }

  /** A read of the file: records confirmations on recovery copies whose save it matches, deletes the ones now confirmed,
   *  and returns the copies a non-matching read leaves unconfirmed elsewhere (for the page to offer). */
  async observedRead(sha, placement) {
    const offers = [];
    for (const key of await this.kv.keys(pathPrefix(this.project, this.path))) {
      const e = await this.kv.get(key);
      if (!e || e.kind !== "recovery") continue;
      if (e.savedSha === sha) {
        e.confirmations = [...(e.confirmations ?? []), { placement, at: this.now() }];
        if (this.confirmed(e, placement)) { await this.kv.del(key); continue; }
        await this.kv.put(key, e);
      } else offers.push({ key, entry: e });
    }
    return offers;
  }

  /** The placement changed: confirmations from before it no longer count (recorded on every copy of this path). */
  async placementChanged(placement) {
    for (const key of await this.kv.keys(pathPrefix(this.project, this.path))) {
      const e = await this.kv.get(key);
      if (e?.kind !== "recovery") continue;
      e.placementChangedAt = this.now(); e.lastPlacement = placement;
      await this.kv.put(key, e);
    }
  }

  /** Whether a recovery copy is confirmed on `placement` now (both conditions of F3). */
  confirmed(e, placement) {
    const due = e.savedAt + RECOVERY_KEEP_MS;
    if (this.now() < due) return false;
    const after = Math.max(due, e.placementChangedAt ?? e.savedAt);
    // (on the CURRENT placement: the one the last change moved it to, else the one the caller is on)
    const current = e.lastPlacement ?? placement;
    return (e.confirmations ?? []).some((c) => c.placement === current && c.at >= after);
  }

  /** On open: the unsaved drafts of this path from tabs that aren't live (any age up to the expiry), and the
   *  recovery copies (handled by observedRead).  Expired drafts are dropped. */
  async offers(isLive = async () => false) {
    const out = [];
    for (const key of await this.kv.keys(pathPrefix(this.project, this.path))) {
      if (key === this.key) continue;
      const e = await this.kv.get(key);
      if (!e || e.kind !== "draft") continue;
      if (this.now() - e.time > DRAFT_EXPIRY_MS) { await this.kv.del(key); continue; }
      if (await isLive(key.slice(key.lastIndexOf(":") + 1))) continue;
      out.push({ key, entry: e });
    }
    return out;
  }

  /** Drop one draft (Discard, or a draft whose content equals the file). */
  drop(key) { return this.kv.del(key); }

  /** Whether any copy in this origin isn't confirmed (sign-out must not clear it silently). */
  async unconfirmed(placement) {
    for (const key of await this.kv.keys(PREFIX)) {
      const e = await this.kv.get(key);
      if (!e) continue;
      if (e.kind === "draft") return true;
      if (e.kind === "recovery" && !this.confirmed(e, placement)) return true;
    }
    return false;
  }

  /** Everything in this origin (sign-out, after the store has checked unsynced() and unconfirmed()). */
  async clearAll() {
    for (const key of await this.kv.keys(PREFIX)) await this.kv.del(key);
  }
}

/** The browser's storage: one IndexedDB object store, `drafts`, in database `sagebrush-cocalc`. */
export function idbKv(dbName = "sagebrush-cocalc") {
  let dbp = null;
  const db = () => (dbp ??= new Promise((resolve, reject) => {
    const r = indexedDB.open(dbName, 1);
    r.onupgradeneeded = () => r.result.createObjectStore("drafts");
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error);
  }));
  const tx = async (mode, f) => {
    const d = await db();
    return new Promise((resolve, reject) => {
      const t = d.transaction("drafts", mode);
      const req = f(t.objectStore("drafts"));
      t.oncomplete = () => resolve(req?.result);
      t.onerror = () => reject(t.error);
      t.onabort = () => reject(t.error);
    });
  };
  return {
    get: (k) => tx("readonly", (s) => s.get(k)),
    put: (k, v) => tx("readwrite", (s) => s.put(v, k)),
    del: (k) => tx("readwrite", (s) => s.delete(k)),
    keys: async (prefix) => ((await tx("readonly", (s) => s.getAllKeys(IDBKeyRange.bound(prefix, prefix + "￿")))) ?? []),
  };
}
