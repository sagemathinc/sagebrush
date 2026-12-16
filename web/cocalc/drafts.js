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
// Keys (v2): sb-cocalc-draft2:<project>:<account>:<encodeURIComponent(path)>:<tab> for a tab's draft, and the same with
// "~recovery" for its recovery copy (two entries: a new draft never replaces a copy that isn't confirmed yet).  The
// account is the session's (never the URL's or storage's), so on a shared browser one account is never offered
// another's work; the path is encoded, so no path's prefix is another's ("a.ipynb" vs "a.ipynb:b.ipynb").  Keys of the
// first format (sb-cocalc-draft:<project>:<path>:<tab>, no account) are read, never rewritten or dropped silently:
// their writer is unknown, so each is offered once as "from an earlier version", acted on only after a confirm.
// An offer is "handled" only by an explicit action on it (Save as copy, Hide, Discard); a handled copy is no longer
// offered on open but stays listed (kept()) until confirmed or discarded.  Sign-out is still refused while a copy
// isn't confirmed, unless it was saved as a copy in the project (its work is safe there).  `kv` is {get, put, del, keys(prefix),
// update(key, f)}: idbKv() below, or a Map in tests; update applies f(entry) in one transaction (f returns the new entry,
// null to delete it, undefined to leave it), so a decision made on an entry applies to that entry, never to one another
// tab wrote meanwhile.  One tab's own operations run in the order they're asked for.
//
// The session marker (SESSION_MARKER, beside the entries, never one of them): written when a signed-in notebook opens
// (startSession), {at: ms}; an account's sign-out (endSession) records itself first, in the marker's `outBy`, {outBy:
// {<account>: ms}}.  Every write of a draft or recovery copy checks, in its own transaction, that the marker is there
// and its account isn't signed out, and is refused (SIGNED_OUT) if not; so once an account's sign-out began, no tab of
// this origin keeps anything more for that account, not even an autosave already queued, and one scan after it finds
// all there is.  Another account's sign-out never stops this account's drafts (a Codex review: on a shared browser,
// signing out B left A's next edit unkept).  A marker {out: ms} (an origin-wide record) stops every account.
// (`kv.putIf(guard, key, value, ok)` does the check, ok(marker), and the write in one transaction, as idbKv; else read
//  then write.)

export const RECOVERY_KEEP_MS = 24 * 60 * 60 * 1000;
/** Unsaved drafts expire after this; an unconfirmed recovery copy never expires by age alone. */
export const DRAFT_EXPIRY_MS = 30 * 24 * 60 * 60 * 1000;

const PREFIX = "sb-cocalc-draft2:";
/** The first key format's prefix (no account, path not encoded): read only. */
const LEGACY = "sb-cocalc-draft:";
const UNKNOWN_ACCOUNT = "unknown";
export const draftKey = (project, path, tab, account = UNKNOWN_ACCOUNT) => `${PREFIX}${project}:${encodeURIComponent(account)}:${encodeURIComponent(path)}:${tab}`;
/** A first-format key (tests, and reading what an earlier version kept). */
export const legacyDraftKey = (project, path, tab) => `${LEGACY}${project}:${path}:${tab}`;
const RECOVERY = "~recovery";
const pathPrefix = (project, path, account) => `${PREFIX}${project}:${encodeURIComponent(account)}:${encodeURIComponent(path)}:`;
// (one account's entries in this project, every path: what its sign-out checks and clears; an earlier version's
//  entries (no account recorded) are counted for every account)
const accountPrefix = (project, account) => `${PREFIX}${project}:${encodeURIComponent(account)}:`;
// (a key's tab id, its recovery suffix removed)
export const tabOfKey = (key) => key.slice(key.lastIndexOf(":") + 1).replace(/~recovery$/, "");
// Only the messages refuse() actually produced can be old placeholders. Keep this list independent of
// future UI wording: changing a message must never make more old drafts disposable.
export function placeholderShape(doc, path) {
  if (!Array.isArray(doc?.cells) || doc.cells.length !== 1 || typeof path !== "string") return false;
  const c = doc.cells[0];
  if (c?.type !== "markdown" || typeof c.id !== "string" || !/^cocalc-refused(-[0-9a-f]{32})?$/.test(c.id)
    || typeof c.code !== "string") return false;
  // An attachment, metadata, a renamed notebook or a different language can be work too.
  if (Object.keys(c).some((k) => !["id", "type", "code"].includes(k))
    || Object.keys(doc).some((k) => !["name", "mode", "cells"].includes(k))
    // (refuse() always writes the name and mode: a document without them isn't one it made)
    || doc.mode !== "python"
    || doc.name !== path.split("/").pop().replace(/\.ipynb$/i, "")) return false;
  const prefix = `**Can't open ${path.replace(/[*_`\\[\]<>]/g, "\\$&")}: `;
  const suffix = ".**\n\nThe file is left as it is: nothing here is saved to it.";
  if (!c.code.startsWith(prefix) || !c.code.endsWith(suffix)) return false;
  const why = c.code.slice(prefix.length, -suffix.length);
  return why === "this file isn't in the project (deleted or renamed?)"
    || why === "it can't be read as a notebook: open it in CoCalc"
    || why === "it couldn't be read from the project"
    || refusedSize(why);
}

// The size refusal, exactly as the store formats it: whole MiB of a file larger than 50 MiB, so from 50 up to
// the largest safe file size (2 ** 53 bytes is 2 ** 33 MiB), written without leading zeros or an exponent.
function refusedSize(why) {
  const m = /^this notebook is ([1-9]\d{1,9}) MB, too large for Sagebrush: open it in CoCalc$/.exec(why);
  return !!m && Number(m[1]) >= 50 && Number(m[1]) <= 2 ** 33;
}

// (an entry that stops sign-out: a draft not expired, or a recovery copy not confirmed and not saved as a copy)
const safeElsewhere = (e) => e?.handled?.how === "copy";
/** Whether `a` is an account id drafts may be kept under (a non-empty string): without one, a page keeps no drafts on
 *  disk (web/cocalc/entry-writes.js keeps them in its memory), so accountless sessions never share them. */
export const keepableAccount = (a) => typeof a === "string" && a.length > 0 && a !== UNKNOWN_ACCOUNT;
/** The session marker's key: outside PREFIX, so no scan of the entries ever counts or deletes it. */
export const SESSION_MARKER = "sb-cocalc-session";
// (a plain object: made by an object literal or with no prototype; not null, an array, a Map, a string or a number)
const plain = (v) => typeof v === "object" && v !== null && [Object.prototype, null].includes(Object.getPrototypeOf(v));
// (a time a record may hold: a finite number of at least 0)
const validTime = (t) => Number.isFinite(t) && t >= 0;
const has = (o, k) => Object.prototype.hasOwnProperty.call(o, k);
// (a marker that lets `account`'s drafts be kept: a plain object, opened at a finite time, with no sign-out of the origin
//  or of that account, and `outBy` absent or a plain object; anything else (a string, an array, {at: null}, an `outBy`
//  of the wrong shape) refuses, so a malformed marker fails closed (a SEC review))
//  (`outBefore`: the latest sign-out no longer kept by name (aged out or past OUT_BY_MAX); a session that began at or
//  before it keeps nothing, whatever its account, so pruning `outBy` never lets an old tab keep drafts again)
//  (an `outBy` that names the account refuses whatever its value, `undefined` included; an `outBefore` that isn't a
//  valid time refuses too (Codex reviews))
const liveFor = (account, since) => (m) =>
  plain(m) && Number.isFinite(m.at) && m.out === undefined
  && (m.outBy === undefined || (plain(m.outBy) && !has(m.outBy, account)))
  && (m.outBefore === undefined || (validTime(m.outBefore) && m.outBefore < since));
/** How many accounts' sign-outs the marker keeps by name; older ones fold into the origin-wide record (`out`). */
export const OUT_BY_MAX = 64;
// (the marker as read by a sign-out or a session opening at `now`: its named sign-outs, a malformed time read as now; and
//  its watermark, raised to now when it can't be trusted: a marker that isn't a plain object, an `outBy` that isn't one,
//  or an `outBefore` that isn't a valid time; so neither ever reopens what a malformed marker refuses (Codex reviews))
const readMarker = (m, now) => {
  const base = plain(m) ? m : {};
  const outByOk = base.outBy === undefined || plain(base.outBy);
  const entries = outByOk ? Object.keys(base.outBy ?? {}).map((a) => [a, validTime(base.outBy[a]) ? base.outBy[a] : now]) : [];
  let outBefore = base.outBefore === undefined ? -Infinity : validTime(base.outBefore) ? base.outBefore : now;
  if (!outByOk || (m !== undefined && m !== null && !plain(m))) outBefore = Math.max(outBefore, now);
  return { base, entries, outBefore };
};
const signedOutFault = () => Object.assign(new Error("signed out of Sagebrush on this computer: not kept"), { code: "SIGNED_OUT" });

export class Drafts {
  /** @param o.kv storage; o.project, o.path, o.tab ids; o.account the session's account id; o.now clock (ms) */
  constructor({ kv, project, path, tab, account = UNKNOWN_ACCOUNT, now = () => Date.now(), clearPlaceholders = true }) {
    this.clearPlaceholders = clearPlaceholders;
    this.kv = kv; this.project = project; this.path = path; this.tab = tab; this.account = String(account || UNKNOWN_ACCOUNT); this.now = now;
    // (when this page's session began: given by startSession; until then, when this object was made)
    this.since = now();
    this.key = draftKey(project, path, tab, this.account);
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
    const at = this.now();
    // (only this account's own sign-out record is lifted: another account's stays, so its drafts stay stopped)
    if (since !== undefined) this.since = since;
    // (the `outBefore` watermark stays: only a session begun after it keeps drafts)
    //  (other accounts' records kept as read, a malformed time as now, never dropped by an opening)
    const opened = (m) => {
      const { entries, outBefore } = readMarker(m, at);
      const o = { at, outBy: Object.fromEntries(entries.filter(([a]) => a !== this.account)) };
      if (outBefore > -Infinity) o.outBefore = outBefore;
      return o;
    };
    if (since === undefined) { await update(this.kv, SESSION_MARKER, opened); return true; }
    const r = await update(this.kv, SESSION_MARKER, (m) => {
      const { base, entries, outBefore } = readMarker(m, at);
      const own = entries.find(([a]) => a === this.account)?.[1] ?? -Infinity;
      const origin = base.out === undefined ? -Infinity : validTime(base.out) ? base.out : at;
      return Math.max(origin, own, outBefore) >= since ? undefined : opened(m);
    });
    return r !== undefined;
  }
  /** Sign-out's first step: from now on no tab of this origin keeps a draft or recovery copy for this account (other
   *  accounts' drafts are kept as before). */
  //  (`outBy` stays bounded: records older than DRAFT_EXPIRY_MS, and past OUT_BY_MAX accounts the oldest, leave it for
  //  the `outBefore` watermark (the latest of them), so pruning never lets a signed-out account's old tab keep drafts:
  //  a session begun at or before it keeps nothing, whatever its account (a SEC review))
  endSession() {
    return update(this.kv, SESSION_MARKER, (m) => {
      const now = this.now();
      // (an entry whose time is malformed (not a finite number of at least 0: null, NaN, Infinity, a string, an object,
      //  a negative number) is read as a sign-out now, never dropped silently (SEC and Codex reviews))
      const { base, entries: all, outBefore: before } = readMarker(m, now);
      const entries = all.filter(([a]) => a !== this.account).sort((x, y) => y[1] - x[1]);
      const fresh = entries.filter(([, t]) => now - t <= DRAFT_EXPIRY_MS);
      const kept = fresh.slice(0, OUT_BY_MAX - 1);
      const dropped = entries.filter((e) => !kept.includes(e));
      const next = { ...base, outBy: { ...Object.fromEntries(kept), [this.account]: now } };
      // (an `outBy` that isn't a plain object can't be read by name: readMarker raised the watermark to now, so no old
      //  tab keeps drafts because it was dropped (a tests review, #13162))
      const outBefore = Math.max(before, ...dropped.map(([, t]) => t));
      if (outBefore > -Infinity) next.outBefore = outBefore; else delete next.outBefore;
      return next;
    });
  }

  // (a write of an entry, only while the marker is there, checked in the write's own transaction)
  async guardedPut(key, value) {
    const ok = liveFor(this.account, this.since);
    const done = this.kv.putIf ? await this.kv.putIf(SESSION_MARKER, key, value, ok)
      : ok(await this.kv.get(SESSION_MARKER)) && (await this.kv.put(key, value), true);
    if (!done) throw signedOutFault();
  }

  // The store filters refusals before both writes. Record that decision outside the notebook so a
  // new user document never falls back to legacy recognition, even if it exactly quotes a refusal.
  /** This tab's unsaved edits, as of now (refused, SIGNED_OUT, once sign-out has begun). */
  writeDraft(doc, baseSha, editGen) {
    return this.run(() => this.guardedPut(this.key, { kind: "draft", path: this.path, placeholder: false, doc, baseSha, editGen, time: this.now() }));
  }

  /** A save holding generation `gen` landed: a recovery copy of what was saved is kept (never deleted here), and this
   *  tab's draft is dropped if it holds nothing newer. */
  saved(doc, savedSha, placement, gen = Infinity, savedAt = this.now()) {
    return this.run(async () => {
      await this.guardedPut(this.recoveryKey, { kind: "recovery", path: this.path, placeholder: false, doc, savedSha, savedAt, placementAtSave: placement, placementChangedAt: null, confirmations: [] });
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
      for (const key of await this.kv.keys(pathPrefix(this.project, this.path, this.account))) {
        let offer = null;
        await update(this.kv, key, (e) => {
          if (e?.kind !== "recovery" || !this.mine(e) || this.placeholder(e, key)) return undefined;
          // (not matching: offered, unless an action on it was taken already; still kept, listed by kept())
          if (!sha || e.savedSha !== sha || current() !== placement) { if (!e.handled) offer = { key, entry: e }; return undefined; }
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
    for (const key of await this.kv.keys(pathPrefix(this.project, this.path, this.account))) {
      const e = await this.kv.get(key);
      const at = e?.kind === "recovery" && this.mine(e) && e.savedSha === sha ? e.savedAt + RECOVERY_KEEP_MS + 1 : null;
      if (at !== null && at > now) due = Math.min(due ?? Infinity, at);
    }
    return due;
  }

  /** The placement changed: confirmations from before it no longer count (recorded on every copy of this path). */
  placementChanged(placement) {
    return this.run(async () => {
      for (const key of await this.kv.keys(pathPrefix(this.project, this.path, this.account))) {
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
    for (const key of await this.kv.keys(pathPrefix(this.project, this.path, this.account))) {
      if (key === this.key) continue;
      const e = await this.kv.get(key);
      if (!e || e.kind !== "draft" || !this.mine(e) || e.handled) continue;
      if (this.expired(e)) { await update(this.kv, key, (x) => (x?.kind === "draft" && this.expired(x) ? null : undefined)); continue; }
      if (await isLive(tabOfKey(key))) continue;
      if (this.placeholder(e, key)) continue;
      out.push({ key, entry: e });
    }
    // (an earlier version's entries for this path: its writer unknown, so offered as such, never confirmed or migrated)
    for (const key of await this.legacyKeys()) {
      const e = await this.kv.get(key);
      if (!e || e.handled || (e.kind !== "draft" && e.kind !== "recovery")) continue;
      if (this.placeholder(e, key)) continue;
      out.push({ key, entry: e, legacy: true });
    }
    return out;
  }
  // (the first format's keys for exactly this path: the rest after "<project>:<path>:" is a tab id, with no ":")
  async legacyKeys() {
    const pre = `${LEGACY}${this.project}:${this.path}:`;
    return (await this.kv.keys(pre)).filter((k) => !k.slice(pre.length).includes(":"));
  }

  /** The copies kept for this path that were acted on already (Hide, Save as copy): listed, never offered again. */
  async kept() {
    const out = [];
    for (const key of [...(await this.kv.keys(pathPrefix(this.project, this.path, this.account))), ...(await this.legacyKeys())]) {
      const e = await this.kv.get(key);
      if (e?.handled && !this.placeholder(e, key)) out.push({ key, entry: e, legacy: key.startsWith(LEGACY) });
    }
    return out;
  }

  /** An explicit action on an offer (`how`: "copy", "hide"): it isn't offered again; the entry itself is kept.  Only if
   *  the entry is still the one offered (`stamp`). Resolves whether it was marked. */
  async markHandled(key, stamp, how) {
    let done = false;
    await update(this.kv, key, (e) => {
      if (!e || !sameStamp(e, stamp)) return undefined;
      done = true;
      // (saved as a copy already, in another tab: that stays; a later Hide never makes it block sign-out again)
      if (safeElsewhere(e)) return undefined;
      return { ...e, handled: { how, at: this.now() } };
    });
    return done;
  }

  /** Discard one offered entry, only if it is still the one offered (`stamp`: its time and editGen, or its savedAt),
   *  checked and deleted in one transaction: a draft its tab kept writing since the offer is never deleted. */
  async discardIf(key, stamp) {
    let done = false;
    await update(this.kv, key, (e) => (e && sameStamp(e, stamp) ? (done = true, null) : undefined));
    return done;
  }

  /** Drop one draft (a draft whose content equals the file). */
  drop(key) { return this.kv.del(key); }

  // (an entry of this path: a key under this path's prefix may be another path's that begins with it and ":"
  //  ("a.ipynb:b.ipynb"), and a tab id may hold ":", so the key can't tell; each entry records its path (one kept
  //  before it did counts as this path's, as the prefix did): #5651, a Codex review)
  mine(e) { return e.path === undefined || e.path === this.path; }

  // An explicit refusal still needs the whole message: never discard edits under a stale marker.
  // Older records may have the path only in the key, including when no notebook is open at sign-out.
  placeholder(e, key) {
    if (!e || (has(e, "placeholder") && e.placeholder !== true)) return false;
    let path = this.path;
    if (key?.startsWith(LEGACY)) path = key.slice(`${LEGACY}${this.project}:`.length, key.lastIndexOf(":"));
    else if (key) {
      const rest = key.slice(accountPrefix(this.project, this.account).length);
      try { path = decodeURIComponent(rest.split(":", 1)[0]); } catch { return false; }
    }
    return (e.path === undefined || e.path === path) && placeholderShape(e.doc, path);
  }

  expired(e) { return e.kind === "draft" && this.now() - e.time > DRAFT_EXPIRY_MS; }
  // (what sign-out must not clear: a draft not yet expired, or a recovery copy not yet confirmed whose work isn't saved
  //  in the project as a copy)
  keep(e, placement, key) {
    if (safeElsewhere(e) || (this.clearPlaceholders && this.placeholder(e, key))) return false;
    return e?.kind === "draft" ? !this.expired(e) : e?.kind === "recovery" && !this.confirmed(e, placement);
  }

  // (what this account's sign-out checks and clears: its own entries in this project and an earlier version's; with no
  //  known account, its own "unknown" entries (a session without one keeps none on disk) and an earlier version's, never
  //  an account's: a Codex review)
  async scopedKeys() {
    return [...(await this.kv.keys(accountPrefix(this.project, this.account))), ...(await this.kv.keys(`${LEGACY}${this.project}:`))];
  }
  /** How many entries this origin keeps for other accounts (said at sign-out; never cleared by it). */
  async othersKept() {
    const mine = new Set(await this.scopedKeys());
    return (await this.kv.keys(PREFIX)).filter((k) => !mine.has(k)).length;
  }

  /** Whether any of this account's copies isn't confirmed (sign-out must not clear it silently). */
  async unconfirmed(placement) {
    for (const key of await this.scopedKeys()) if (this.keep(await this.kv.get(key), placement, key)) return true;
    return false;
  }

  /** Sign-out, after the store has checked unsynced() and unconfirmed(): each entry is deleted only if, read in the
   *  same transaction, it may be; an entry another tab wrote since the check is kept.  Returns how many were kept. */
  async clearAll(placement) {
    let kept = 0;
    for (const key of await this.scopedKeys()) await update(this.kv, key, (e) => (this.keep(e, placement, key) ? (kept++, undefined) : null));
    return kept;
  }
  /** Sign out and discard (the trust bar, when the sign-in can't come back: no longer a collaborator, exam mode, an
   *  archived project): every entry in this origin goes, unsaved drafts and unconfirmed copies included, after the
   *  user chose it. Returns how many were deleted. */
  async discardAll() {
    let n = 0;
    // (each deletion counted only by the call that found the entry there: two at once count it once)
    for (const key of await this.scopedKeys()) await update(this.kv, key, (e) => (e === undefined || e === null ? undefined : (n++, null)));
    return n;
  }
  /** How many entries this origin holds now (a refused discard says the drafts were discarded only if none is left:
   *  another tab may have kept one while the scan ran, #11116's review). */
  async remaining() { return (await this.kv.keys(PREFIX)).length; }
}

// (an entry still the one an offer showed: a draft's time and editGen, a recovery copy's savedAt and savedSha (a save
//  of other content at the same millisecond is another copy: a Codex review))
const sameStamp = (e, s) => (e.kind === "draft" ? e.time === s?.time && e.editGen === s?.editGen : e.savedAt === s?.savedAt && e.savedSha === s?.savedSha);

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
    putIf: (guard, k, v, ok) => {
      let out = false;
      return tx("readwrite", (s) => {
        const g = s.get(guard);
        g.onsuccess = () => { if (ok(g.result)) { s.put(v, k); out = true; } };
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
