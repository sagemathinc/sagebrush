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
// Keys: sb-cocalc-draft:<project>:<path>:<tab> for a tab's draft, and the same with "~recovery" for its recovery copy
// (two entries: a new draft never replaces a copy that isn't confirmed yet).  `kv` is {get, put, del, keys(prefix),
// update(key, f)}: idbKv() below, or a Map in tests; update applies f(entry) in one transaction (f returns the new entry,
// null to delete it, undefined to leave it), so a decision made on an entry applies to that entry, never to one another
// tab wrote meanwhile.  One tab's own operations run in the order they're asked for.
//
// The session marker (SESSION_MARKER, beside the entries, never one of them): written when a signed-in notebook opens
// (startSession), turned first by sign-out (endSession) into the record of that sign-out, {out: ms}.  Every write of a draft or recovery copy checks, in its own
// transaction, that the marker is there, and is refused (SIGNED_OUT) if not; so once sign-out has deleted it, no tab of
// this origin can keep anything more, not even an autosave already queued, and one scan after it finds all there is.
// (`kv.putIf(guard, key, value)` does the check and the write in one transaction, as idbKv; else read then write.)

export const RECOVERY_KEEP_MS = 24 * 60 * 60 * 1000;
/** Unsaved drafts expire after this; an unconfirmed recovery copy never expires by age alone. */
export const DRAFT_EXPIRY_MS = 30 * 24 * 60 * 60 * 1000;

const PREFIX = "sb-cocalc-draft:";
export const draftKey = (project, path, tab) => `${PREFIX}${project}:${path}:${tab}`;
const RECOVERY = "~recovery";
const pathPrefix = (project, path) => `${PREFIX}${project}:${path}:`;
/** The session marker's key: outside PREFIX, so no scan of the entries ever counts or deletes it. */
export const SESSION_MARKER = "sb-cocalc-session";
// (a marker that lets drafts be kept: there, and not the record of a sign-out)
const live = (m) => m !== undefined && m !== null && m.out === undefined;
const signedOutFault = () => Object.assign(new Error("signed out of Sagebrush on this computer: not kept"), { code: "SIGNED_OUT" });

export class Drafts {
  /** @param o.kv storage; o.project, o.path, o.tab ids; o.now clock (ms) */
  constructor({ kv, project, path, tab, now = () => Date.now() }) {
    this.kv = kv; this.project = project; this.path = path; this.tab = tab; this.now = now;
    this.key = draftKey(project, path, tab);
    this.recoveryKey = this.key + RECOVERY;
    this.queue = Promise.resolve();
  }

  // (this tab's operations, one after another: a draft kept after a save landed is never removed by that save's cleanup)
  run(f) {
    const p = this.queue.then(f);
    this.queue = p.catch(() => {});
    return p;
  }

  /** A signed-in notebook opened: drafts may be kept (the marker written). */
  /** `since`, when the page's session began (ms): the marker is written only if no sign-out was recorded at or after
   *  it, checked in the write's own transaction, so a notebook opening in another tab as the project is signed out
   *  never keeps drafts again (#6318); resolves whether it was. With no `since` (a refused sign-out putting back the
   *  marker it took), written as it is. */
  async startSession(since) {
    if (since === undefined) { await this.kv.put(SESSION_MARKER, { at: this.now() }); return true; }
    const at = this.now();
    const r = await update(this.kv, SESSION_MARKER, (m) => (m?.out !== undefined && m.out >= since ? undefined : { at }));
    return r !== undefined;
  }
  /** Sign-out's first step: from now on no tab of this origin keeps a draft or recovery copy. */
  endSession() { return this.kv.put(SESSION_MARKER, { out: this.now() }); }

  // (a write of an entry, only while the marker is there, checked in the write's own transaction)
  async guardedPut(key, value) {
    const done = this.kv.putIf ? await this.kv.putIf(SESSION_MARKER, key, value)
      : live(await this.kv.get(SESSION_MARKER)) && (await this.kv.put(key, value), true);
    if (!done) throw signedOutFault();
  }

  /** This tab's unsaved edits, as of now (refused, SIGNED_OUT, once sign-out has begun). */
  writeDraft(doc, baseSha, editGen) {
    return this.run(() => this.guardedPut(this.key, { kind: "draft", path: this.path, doc, baseSha, editGen, time: this.now() }));
  }

  /** A save holding generation `gen` landed: a recovery copy of what was saved is kept (never deleted here), and this
   *  tab's draft is dropped if it holds nothing newer. */
  saved(doc, savedSha, placement, gen = Infinity, savedAt = this.now()) {
    return this.run(async () => {
      await this.guardedPut(this.recoveryKey, { kind: "recovery", path: this.path, doc, savedSha, savedAt, placementAtSave: placement, placementChangedAt: null, confirmations: [] });
      await update(this.kv, this.key, (e) => (e?.kind === "draft" && e.editGen <= gen ? null : undefined));
    });
  }

  /** Discard this tab's draft (the page's Reload: the user discarded those changes). */
  dropDraft() { return this.run(() => this.kv.del(this.key)); }

  /** A read of the file: records confirmations on recovery copies whose save it matches, deletes the ones now confirmed,
   *  and returns the copies a non-matching read leaves unconfirmed elsewhere (for the page to offer).  `sha` null (a
   *  read without a checksum, or one whose placement changed while it was out): nothing is confirmed, every copy is
   *  offered.  `current()`, the placement now: checked again as each copy is decided, so a move while this runs
   *  confirms nothing (a Codex review). */
  observedRead(sha, placement, current = () => placement) {
    return this.run(async () => {
      const offers = [];
      for (const key of await this.kv.keys(pathPrefix(this.project, this.path))) {
        let offer = null;
        await update(this.kv, key, (e) => {
          if (e?.kind !== "recovery" || !this.mine(e)) return undefined;
          if (!sha || e.savedSha !== sha || current() !== placement) { offer = { key, entry: e }; return undefined; }
          const n = { ...e, confirmations: [...(e.confirmations ?? []), { placement, at: this.now() }] };
          return this.confirmed(n, placement) ? null : n;
        });
        if (offer) offers.push(offer);
      }
      return offers;
    });
  }

  /** When a read matching `sha` can next confirm one of this path's recovery copies of it (24 h after the save of the
   *  oldest one not yet that old, as `confirmed` counts), or null if there is none: a notebook reopened before then
   *  reads its unchanged file again at that time, and after that read at the next copy's time (#5651). */
  async confirmDue(sha) {
    if (!sha) return null;
    let due = null;
    const now = this.now();
    for (const key of await this.kv.keys(pathPrefix(this.project, this.path))) {
      const e = await this.kv.get(key);
      const at = e?.kind === "recovery" && this.mine(e) && e.savedSha === sha ? e.savedAt + RECOVERY_KEEP_MS + 1 : null;
      if (at !== null && at > now) due = Math.min(due ?? Infinity, at);
    }
    return due;
  }

  /** The placement changed: confirmations from before it no longer count (recorded on every copy of this path). */
  placementChanged(placement) {
    return this.run(async () => {
      for (const key of await this.kv.keys(pathPrefix(this.project, this.path))) {
        await update(this.kv, key, (e) => (e?.kind === "recovery" && this.mine(e) ? { ...e, placementChangedAt: this.now(), lastPlacement: placement } : undefined));
      }
    });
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
      if (!e || e.kind !== "draft" || !this.mine(e)) continue;
      if (this.expired(e)) { await update(this.kv, key, (x) => (x?.kind === "draft" && this.expired(x) ? null : undefined)); continue; }
      if (await isLive(key.slice(key.lastIndexOf(":") + 1))) continue;
      out.push({ key, entry: e });
    }
    return out;
  }

  /** Drop one draft (Discard, or a draft whose content equals the file). */
  drop(key) { return this.kv.del(key); }

  // (an entry of this path: a key under this path's prefix may be another path's that begins with it and ":"
  //  ("a.ipynb:b.ipynb"), and a tab id may hold ":", so the key can't tell; each entry records its path (one kept
  //  before it did counts as this path's, as the prefix did): #5651, a Codex review)
  mine(e) { return e.path === undefined || e.path === this.path; }

  expired(e) { return e.kind === "draft" && this.now() - e.time > DRAFT_EXPIRY_MS; }
  // (what sign-out must not clear: a draft not yet expired, or a recovery copy not yet confirmed)
  keep(e, placement) { return e?.kind === "draft" ? !this.expired(e) : e?.kind === "recovery" && !this.confirmed(e, placement); }

  /** Whether any copy in this origin isn't confirmed (sign-out must not clear it silently). */
  async unconfirmed(placement) {
    for (const key of await this.kv.keys(PREFIX)) if (this.keep(await this.kv.get(key), placement)) return true;
    return false;
  }

  /** Sign-out, after the store has checked unsynced() and unconfirmed(): each entry is deleted only if, read in the
   *  same transaction, it may be; an entry another tab wrote since the check is kept.  Returns how many were kept. */
  async clearAll(placement) {
    let kept = 0;
    for (const key of await this.kv.keys(PREFIX)) await update(this.kv, key, (e) => (this.keep(e, placement) ? (kept++, undefined) : null));
    return kept;
  }
  /** Sign out and discard (the trust bar, when the sign-in can't come back: no longer a collaborator, exam mode, an
   *  archived project): every entry in this origin goes, unsaved drafts and unconfirmed copies included, after the
   *  user chose it. Returns how many were deleted. */
  async discardAll() {
    let n = 0;
    // (each deletion counted only by the call that found the entry there: two at once count it once)
    for (const key of await this.kv.keys(PREFIX)) await update(this.kv, key, (e) => (e === undefined || e === null ? undefined : (n++, null)));
    return n;
  }
}

// (f applied to the entry at `key` in one transaction when the storage can, as idbKv; else read then write)
async function update(kv, key, f) {
  if (kv.update) return kv.update(key, f);
  const r = f(await kv.get(key));
  if (r === null) await kv.del(key);
  else if (r !== undefined) await kv.put(key, r);
  return r;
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
    // (the write only while `guard` is there, checked in the same readwrite transaction: true if written)
    putIf: (guard, k, v) => {
      let out = false;
      return tx("readwrite", (s) => {
        const g = s.get(guard);
        g.onsuccess = () => { if (live(g.result)) { s.put(v, k); out = true; } };
        return null;
      }).then(() => out);
    },
    // (read and write in one readwrite transaction: f runs synchronously in the get's success, before the commit)
    update: (k, f) => {
      let out;
      return tx("readwrite", (s) => {
        const g = s.get(k);
        g.onsuccess = () => { out = f(g.result); if (out === null) s.delete(k); else if (out !== undefined) s.put(out, k); };
        return null;
      }).then(() => out);
    },
  };
}
