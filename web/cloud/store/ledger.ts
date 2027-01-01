// A volume's ledger: the one authority that admits writes to the volume and keeps its accounting exact. One per
// (bucket, volume): a Durable Object on Cloudflare (ledger-do.ts), or a SQLite table under Bun (ledger-disk.ts). Every
// call is serialized per volume.
//
// A write is reserved before its body is sent (reserve), with a deadline: the handler stops sending at it, so no write
// can land after its reservation's grace. It's then committed with the stored object's size (commit), or abandoned when
// it surely didn't happen. A reservation whose outcome is unknown (a dropped reply, a restart) stays open, its bytes
// still counted, until reconcile looks at the object after the grace: there and changed, committed; absent, released;
// an error looking, nothing.
//
// Whenever the order of events on one key is in doubt, the key is marked to check, and reconcile settles it from what
// is actually stored: a commit while another write on the key is open, a commit whose reservation was already settled,
// a delete while a write on the key is open, and every delete from the moment it starts (so a delete whose answer is
// lost is settled too). Each key's record carries a sequence number; a look is used only if the sequence didn't move
// while it was being made.
//
// Admission: the stored bytes, plus every open reservation, plus this one, must fit the volume's byte limit; likewise
// objects. A token minted before the volume's epoch (fence) is refused for every new write and every delete.
//
// Four quantities are kept apart: P, the physical bytes stored (counted here); Q, the logical size the volume is
// authorized for; B, the funded physical ceiling; and L, the logical size of the volume's current snapshot, as the admin
// measured it (never as a writer claims it). Q and B are set by the admin; with Q set and B not, B is K_HEADROOM times
// Q plus an allowance (a save staged before the last prune: about 4Q at peak), else the store's default limit.
//
// A bases/<client>.json record is bound to the host claim of its first writer: only that host may write it again.
//
// It also keeps the volume's usage by day (usage.ts): bytes and objects are counted in the same step that changes the
// stored total. copyUsage writes those records out.
//
// The ledger counts the objects it has seen written: an object stored before the ledger existed isn't in its records.
// `n` rises in the same step as every change of the total, and `line` is a name this ledger gave its count when it began,
// so whoever keeps the total elsewhere knows whether theirs is this one, an older one, or another ledger's. A listing of
// the bucket made while neither changed can be compared with the records (compare): what differs is marked to check.

import { errorLine } from "./log.ts";
import { addDay, emptyDay, oneCount, utcDay, type DayCounts, type DayRecord, type Totals } from "./usage.ts";

export interface Budget { q?: number; b?: number; l?: number; snapshot?: string }
export interface LedgerState { epoch: number; bytes: number; objects: number; nextId: number; outstanding: number; open: number; checking: number; line: string | null; n: number; budget: Budget; ceiling: number | null }
export interface Reservation { id: number; key: string; bytes: number; newObject: boolean; epoch: number; at: number; h?: string; role?: string; u?: 1 }
export interface KeyRec { size: number; etag: string; h?: string }
// What the days have of a key whose requests crossed, until a look tells which came last: the size before (and its
// etag), and each request counted since, in the order of the answers. (d: the day it was counted in; r: its role; s: the
// bytes it left, 0 for a delete; e: the etag it stored; rm: the bytes it was charged with removing; o: from before `u`,
// so counted elsewhere: kept for the order only. cut: older ones were dropped.)
interface Crossed { base: number; be?: string; cut?: 1; ev: { d: string; r?: string; s: number; e?: string; rm: number; o?: 1 }[] }
/** The most requests kept of one crossing: of more, the oldest keep what they were charged. */
const CROSSED_MAX = 32;
// (seq: the key's sequence when the delete was marked. `u`, here and in a reservation: its request is counted by the
//  ledger; one made by a version before was counted elsewhere, its bytes too)
interface Deleting { at: number; seq: number; u?: 1 }
export interface Limits { bytes: number; objects: number }

/** Whether anything was ever asked of a ledger in this state. */
export const everUsed = (s: LedgerState) => s.epoch > 0 || s.nextId > 1 || s.objects > 0 || s.checking > 0 || Object.keys(s.budget).length > 0;

export type ReserveResult =
  | { ok: true; id: number; deadline: number }
  | { ok: false; why: "epoch" | "bytes" | "objects" | "owner" | "busy"; message: string };

/** A transactional key-value store for one ledger: a Durable Object's storage, or a SQLite table. */
export interface LedgerStore {
  get<T>(key: string): Promise<T | undefined>;
  put(key: string, value: unknown): Promise<void>;
  delete(key: string): Promise<void>;
  /** in the order of the keys' bytes; `after`, `to`: only what follows after the prefix from one (without it) to the other (with it) */
  list<T>(prefix: string, after?: string, to?: string): Promise<Map<string, T>>;
}

/** What reconcile learns of a key: the object's etag and size, null if there's none, "error" if it couldn't look. */
export type Look = { etag: string; size: number } | null | "error";

/** How long a reservation's outcome may stay unknown; a write is cut off before it (DEADLINE_MARGIN_MS earlier). */
export const GRACE_MS = 10 * 60_000;
export const DEADLINE_MARGIN_MS = 60_000;

/** B from Q when only Q is set: K_HEADROOM saves of Q, plus an allowance for metadata and abandoned uploads. */
export const K_HEADROOM = 4;
/** What prune may write above the ceiling (its lease, new index files). */
export const PRUNE_ALLOWANCE = 64 * 2 ** 20;
/** …and how many new objects above the object limit. */
export const PRUNE_OBJECTS = 1000;
/** Prune's lease is always admitted up to this size: without it nothing could shrink a full volume. */
export const LEASE_MAX = 64 * 1024;
export const ceilingFrom = (b: Budget): number | null =>
  b.b ?? (b.q !== undefined ? K_HEADROOM * b.q + Math.max(64 * 2 ** 20, Math.ceil(b.q / 10)) : null);

// (prune*: the usage and the limit prune's allowance was last counted from)
interface Meta { pruneBase?: number; pruneObjects?: number; pruneCap?: number; pruneCapObjects?: number; epoch: number; bytes: number; objects: number; nextId: number; budget?: Budget; line?: string; n?: number }
// (r: open reservations; k: what the ledger counts for a key; q: a key's sequence; c: keys to check;
//  d: deletes on their way, by key and id; x: requests on one key that crossed; u: a day's usage; w: the usage records changed since they were last copied
//  out, by name: a day, or "total")
const META = "meta", R = "r:", K = "k:", Q = "q:", C = "c:", D = "d:", X = "x:", U = "u:", W = "w:";

/** A day's usage; `seeded` once a record copied out before this ledger had the day has been added to it. */
export interface DayUsage extends DayRecord { seeded?: boolean }
const plainDay = ({ seeded: _s, ...d }: DayUsage): DayRecord => d;

export class LedgerCore {
  constructor(private s: LedgerStore, private now: () => number = Date.now, private graceMs = GRACE_MS) {}

  private async meta(): Promise<Meta> {
    return (await this.s.get<Meta>(META)) ?? { epoch: 0, bytes: 0, objects: 0, nextId: 1 };
  }

  private async openOn(key: string, except?: number): Promise<Reservation[]> {
    return [...(await this.s.list<Reservation>(R)).values()].filter((r) => r.key === key && r.id !== except);
  }

  // (a key holds no control character, so the separator is never part of one)
  private marks(key: string) { return this.s.list<Deleting>(D + key + "\n"); }

  /** Whether a delete of the key may still land: one marked less than the grace ago and not answered. */
  private async beingDeleted(key: string): Promise<boolean> {
    return [...(await this.marks(key)).values()].some((d) => this.now() - d.at < this.graceMs);
  }

  private async seq(key: string): Promise<number> {
    return (await this.s.get<number>(Q + key)) ?? 0;
  }

  private async bump(key: string) {
    await this.s.put(Q + key, (await this.seq(key)) + 1);
  }

  // (each mark is its own, so a look can tell that the key was marked again while it was made. One left by a delete of an
  //  object the ledger never knew is held for the grace: an inventory may have listed the object before it went)
  private async check(key: string, hold = false) {
    const was = await this.s.get<number | string>(C + key), kept = typeof was === "string" && was.startsWith("hold ") ? was.split(" ")[1] : undefined;
    await this.s.put(C + key, `${hold || kept ? "hold" : "look"} ${hold ? this.now() : kept ?? this.now()} ${Math.random().toString(36).slice(2)}`);
  }

  async state(): Promise<LedgerState> {
    const m = await this.meta();
    let outstanding = 0, open = 0;
    for (const r of (await this.s.list<Reservation>(R)).values()) { outstanding += r.bytes; open++; }
    const { budget, pruneBase: _b, pruneObjects: _o, pruneCap: _c, pruneCapObjects: _d, ...rest } = m;
    return { ...rest, outstanding, open, checking: (await this.s.list(C)).size, line: m.line ?? null, n: m.n ?? 0, budget: budget ?? {}, ceiling: ceilingFrom(budget ?? {}) };
  }

  /** The volume's current epoch. */
  async epoch(): Promise<number> {
    return (await this.meta()).epoch;
  }

  /** Whether a token of this epoch may still write or delete. */
  async current(epoch: number): Promise<boolean> {
    return epoch >= (await this.meta()).epoch;
  }

  async reserve(o: { key: string; bytes: number; epoch: number; limits: Limits; bindH?: string | null; pruning?: boolean; role?: string }): Promise<ReserveResult> {
    const m = await this.meta();
    if (o.epoch < m.epoch) return { ok: false, why: "epoch", message: "the token predates the volume's current epoch; mint a new one" };
    // (a write admitted now could be stored before the delete lands, and be deleted by it)
    if (await this.beingDeleted(o.key)) return { ok: false, why: "busy", message: "this key is being deleted; try again" };
    // (a record bound to its first writer's host: bindH is the writer's host claim, null when it has none)
    if (o.bindH !== undefined) {
      const rec = await this.s.get<KeyRec>(K + o.key);
      // Records from the previous format hold the first six bytes of the same digest.
      // A successful write upgrades the record to the full nine-byte claim.
      const matches = (h?: string) => h === o.bindH ||
        (h !== undefined && o.bindH != null && ((h.length === 8 && o.bindH.length === 12 && o.bindH.startsWith(h)) || (h.length === 12 && o.bindH.length === 8 && h.startsWith(o.bindH))));
      const other = (await this.openOn(o.key)).some((r) => !matches(r.h));
      // (a record with no host is unbound: the next write with a host binds it)
      if (o.bindH === null || (rec?.h !== undefined && !matches(rec.h)) || other) return { ok: false, why: "owner", message: "this record belongs to another host" };
    }
    const ceiling = ceilingFrom(m.budget ?? {});
    // (prune's own small writes, its lease and new index files, get an allowance above the ceiling: a volume over its
    //  ceiling can always be pruned back under it)
    // (counted from the usage at the first prune under this limit, kept across commits and restarts: only shrinkage, an
    //  inventory or a changed limit moves it, never another reservation)
    const cap = ceiling ?? o.limits.bytes;
    const pinned = m.pruneCap === cap && m.pruneCapObjects === o.limits.objects;
    const base = pinned ? Math.min(m.pruneBase ?? m.bytes, m.bytes) : m.bytes;
    const baseObjects = pinned ? Math.min(m.pruneObjects ?? m.objects, m.objects) : m.objects;
    const lease = !!o.pruning && o.bytes <= LEASE_MAX && /^(?:vols\/[^/]+\/)?prune\.lock$/.test(o.key);
    const limits = o.pruning ? { bytes: Math.max(cap, base) + PRUNE_ALLOWANCE, objects: Math.max(o.limits.objects, baseObjects) + PRUNE_OBJECTS } : { bytes: cap, objects: o.limits.objects };
    let outBytes = 0, outObjects = 0;
    const pendingKeys = new Set<string>();
    for (const r of (await this.s.list<Reservation>(R)).values()) {
      outBytes += r.bytes;
      // (an open reservation on a new key may become an object; two on one key become one at most)
      if (r.newObject && !pendingKeys.has(r.key)) { outObjects++; pendingKeys.add(r.key); }
    }
    const prev = await this.s.get<KeyRec>(K + o.key);
    const newObject = !prev;
    // (a write that doesn't grow the volume (an overwrite no larger than what it replaces) is always admitted)
    const growth = o.bytes - (prev?.size ?? 0);
    if (!lease && growth > 0 && m.bytes + outBytes + o.bytes > limits.bytes) {
      return { ok: false, why: "bytes", message: `the volume's quota is ${limits.bytes} bytes; it stores ${m.bytes}, with ${outBytes} more on their way` };
    }
    if (!lease && newObject && !pendingKeys.has(o.key) && m.objects + outObjects + 1 > limits.objects) {
      return { ok: false, why: "objects", message: `the volume's quota is ${limits.objects} objects` };
    }
    const id = m.nextId, at = this.now();
    await this.s.put(R + id, { id, key: o.key, bytes: o.bytes, newObject, epoch: o.epoch, at, ...(o.bindH ? { h: o.bindH } : {}), ...(o.role ? { role: o.role } : {}), u: 1 } satisfies Reservation);
    await this.s.put(META, { ...m, ...(o.pruning ? { pruneBase: base, pruneObjects: baseObjects, pruneCap: cap, pruneCapObjects: o.limits.objects } : {}), nextId: id + 1 });
    return { ok: true, id, deadline: at + this.graceMs - DEADLINE_MARGIN_MS };
  }

  /**
   * The write landed: count the stored object. Recorded at once when this write is the key's only open one; otherwise
   * (another write or a delete on the key is in flight, or this reservation was already settled) recorded as a best
   * guess and the key marked to check.
   */
  async commit(o: { id: number; etag: string; size: number; h?: string; role?: string }, key?: string): Promise<void> {
    const r = await this.s.get<Reservation>(R + o.id);
    const k = r?.key ?? key;
    if (!k) return;
    const doubt = !r || (await this.openOn(k, o.id)).length > 0 || (await this.s.get(C + k)) !== undefined;
    // (a commit whose reservation was already settled can't take a record from the host it was bound to since)
    const rec = await this.s.get<KeyRec>(K + k), role = o.role ?? r?.role, now = { etag: o.etag, size: o.size, h: (r ? undefined : rec?.h) ?? o.h ?? r?.h };
    if (r) await this.write(k, now, role, doubt, !r.u);
    // (settled already, by a look that found it, and may not have known whose it was. Or by one that didn't find it: a look
    //  will say what is stored, and the request goes uncounted, never twice)
    else if (rec?.etag !== o.etag || rec.size !== o.size) await this.store(k, now, "unknown");
    else if (await this.unclaimed(k, o.etag)) await this.write(k, now, role, true, false);
    if (r) await this.s.delete(R + o.id);
    if (doubt) await this.check(k);
  }

  /** The write surely didn't happen: release its reservation. `refused`: the store answered it (412), a request to count. */
  async abandon(id: number, refused = false): Promise<void> {
    const r = await this.s.get<Reservation>(R + id);
    if (refused && r) await this.tally(r.role, { A: 1 });
    await this.s.delete(R + id);
  }

  /**
   * A delete is about to be sent: false for a token from before the epoch; "busy" with `alone` while a write on the key
   * is open; otherwise the delete's id. Until it is answered (deleted, undelete) or the grace passes, no write on the key
   * is admitted, so nothing stored later can be deleted by it. The key is marked to check, so that a delete whose answer
   * is lost is still settled.
   */
  async deleting(key: string, epoch: number, alone = false): Promise<false | "busy" | number> {
    const m = await this.meta();
    if (epoch < m.epoch) return false;
    if (alone && (await this.openOn(key)).length > 0) return "busy";
    await this.s.put(D + key + "\n" + m.nextId, { at: this.now(), seq: await this.seq(key), u: 1 } satisfies Deleting);
    await this.s.put(META, { ...m, nextId: m.nextId + 1 });
    // (a mark that is this delete's alone, which undelete may take back)
    if ((await this.s.get(C + key)) === undefined) await this.s.put(C + key, `del ${m.nextId}`);
    return m.nextId;
  }

  /** The delete `id` was never sent: writes on the key are admitted again. */
  async undelete(key: string, id: number): Promise<void> {
    const d = await this.s.get<Deleting>(D + key + "\n" + id);
    if (!d) return;
    await this.s.delete(D + key + "\n" + id);
    // (its mark is kept if a write was counted since, or is open: another delete, answered since, may have crossed it)
    if ((await this.s.get(C + key)) === `del ${id}` && (await this.marks(key)).size === 0 && d.seq === (await this.seq(key)) && (await this.openOn(key)).length === 0) await this.s.delete(C + key);
  }

  /**
   * The key was deleted from the store: uncount it (once), and end the delete `id` (none given: every delete on the
   * key). It stays marked to check while a write on it is open, and when the ledger never knew it (an inventory may have
   * listed it before it went).
   */
  async deleted(key: string, id?: number, role?: string): Promise<number | null> {
    const k = await this.s.get<KeyRec>(K + key);
    const seq = await this.seq(key), known = !!k || seq > 0;
    const d = id === undefined ? undefined : await this.s.get<Deleting>(D + key + "\n" + id);
    // (a delete whose mark lapsed was counted as a request then)
    const A = id !== undefined && !d ? 0 : 1, old = !!d && !d.u, crossed = !!k && id !== undefined && d?.seq !== seq;
    if (id !== undefined) await this.s.delete(D + key + "\n" + id);
    else for (const x of (await this.marks(key)).keys()) await this.s.delete(x);
    // (a write already open when the delete began, or let in once its mark had lapsed, was counted since: only a look can
    //  tell which came last)
    if (crossed) {
      await this.charge(key, { r: role, s: 0 }, A, true, old);
      await this.check(key);
      return null;
    }
    const alone = (await this.openOn(key)).length === 0 && (await this.marks(key)).size === 0;
    await this.charge(key, { r: role, s: 0 }, A, !alone || !known, old);
    if (k) await this.store(key, null, "known", true);
    if (!known || !alone) await this.check(key, !known);
    else { await this.settle(key, null); await this.s.delete(C + key); }
    return k ? k.size : null;
  }

  /** The key's record: its size, etag and the writer's host claim, if the ledger saw it written. */
  async key(key: string): Promise<KeyRec | null> {
    return (await this.s.get<KeyRec>(K + key)) ?? null;
  }

  /**
   * Count objects found in the store that the ledger has no record of (an inventory: objects written before the ledger
   * existed). A key with an open write or a mark to check is marked to check instead, so reconcile settles it. Returns
   * how many were counted.
   */
  async adopt(items: { key: string; etag: string; size: number }[]): Promise<number> {
    let n = 0;
    const before = await this.meta();
    for (const it of items) {
      if (await this.s.get<KeyRec>(K + it.key)) continue;
      // (one the ledger has known and uncounted was perhaps deleted since the listing: looked at too)
      if ((await this.openOn(it.key)).length > 0 || (await this.s.get(C + it.key)) !== undefined || (await this.seq(it.key)) > 0) { await this.check(it.key); continue; }
      await this.store(it.key, it, "known");
      n++;
    }
    // (what an inventory finds was stored before: prune's allowance is counted from it too)
    const m = await this.meta();
    if (m.pruneBase !== undefined) await this.s.put(META, { ...m, pruneBase: m.pruneBase + m.bytes - before.bytes, pruneObjects: (m.pruneObjects ?? before.objects) + m.objects - before.objects });
    return n;
  }

  /**
   * Compare the records with a part of a listing of the bucket: `items`, in the order of the keys' bytes, are all there is
   * after the key `after` up to the last of them, or to the end of the volume (`last`). A key with another size, one that
   * only the listing has and one that only the records have are marked to check, so reconcile settles each from what is
   * stored; nothing is counted from the listing. Null, and nothing marked, when the count isn't (`line`, `n`) any more:
   * the listing is of another moment. Returns how many were marked.
   */
  async compare(o: { line: string; n: number; prefix: string; after?: string; items: { key: string; size: number }[]; last: boolean }): Promise<number | null> {
    const m = await this.meta();
    if (m.line !== o.line || (m.n ?? 0) !== o.n) return null;
    const to = o.last ? undefined : o.items.at(-1)?.key;
    if (!o.last && to === undefined) return 0;
    const cut = (k?: string) => k?.slice(o.prefix.length), mine = await this.s.list<KeyRec>(K + o.prefix, cut(o.after), cut(to));
    const differ: string[] = [];
    for (const { key, size } of o.items) {
      if (mine.get(K + key)?.size !== size) differ.push(key);
      mine.delete(K + key);
    }
    for (const k of mine.keys()) differ.push(k.slice(K.length));
    for (const key of differ) await this.check(key);
    return differ.length;
  }

  /** The admin sets the volume's Q, B and L (each optional; null clears one). Returns the budget as it now is. */
  async setBudget(b: { q?: number | null; b?: number | null; l?: number | null; snapshot?: string | null }): Promise<Budget> {
    const m = await this.meta();
    const next: Budget = { ...(m.budget ?? {}) };
    for (const f of ["q", "b", "l", "snapshot"] as const) {
      if (b[f] === null) delete next[f];
      else if (b[f] !== undefined) (next as Record<string, unknown>)[f] = b[f];
    }
    if (ceilingFrom(next) !== ceilingFrom(m.budget ?? {})) delete m.pruneBase;
    await this.s.put(META, { ...m, line: m.line ?? crypto.randomUUID(), budget: next });
    return next;
  }

  /** A new epoch: every token minted before it is refused for new writes and deletes from now on. */
  async fence(): Promise<number> {
    const m = await this.meta();
    await this.s.put(META, { ...m, epoch: m.epoch + 1 });
    return m.epoch + 1;
  }

  /**
   * Settle, from what is stored: reservations older than the grace (committed if their key's object changed, else
   * released), and keys marked to check that have no write in flight. A look is used only if the key's sequence didn't
   * move while it was made; an error looking settles nothing. Returns the counts and how many remain.
   */
  async reconcile(look: (key: string) => Promise<Look>): Promise<{ committed: number; released: number; checked: number; remaining: number }> {
    let committed = 0, released = 0, checked = 0, remaining = 0;
    const rs = [...(await this.s.list<Reservation>(R)).values()].sort((a, b) => a.id - b.id);
    for (const r of rs) {
      if (this.now() - r.at < this.graceMs) { remaining++; continue; }
      const before = await this.seq(r.key);
      const l = await look(r.key);
      // (after the look: settled meanwhile, or the key changed under it, means this look says nothing)
      if (l === "error" || !(await this.s.get<Reservation>(R + r.id)) || (await this.seq(r.key)) !== before) { remaining++; continue; }
      const rec = await this.s.get<KeyRec>(K + r.key);
      const others = await this.openOn(r.key, r.id), theirs = !!l && others.some((x) => x.bytes === l.size), fits = !!l && l.size === r.bytes;
      // An identical overwrite of an inventoried record can lose its commit
      // too. In doubt preserve the only admitted host, even for equal bytes.
      if (l && (!rec || rec.etag !== l.etag || rec.size !== l.size || (r.h && !rec.h))) {
        const now = { ...l, h: r.h ?? rec?.h }, crossed = await this.s.get<Crossed>(X + r.key);
        // Whose write is it? One from before `u` was counted elsewhere; and on a key never counted here, an object of no
        // open write's length was there before. This one's, if the length is right, no other open write's is, and none
        // that crossed stored it. Else it's stored, and counted once its commit, its own turn here or a look says whose.
        if (!crossed && (!r.u || (!rec && before === 0 && !fits && !theirs))) await this.store(r.key, now, "known");
        else if (fits && !theirs && (!crossed || await this.unclaimed(r.key, l.etag))) await this.write(r.key, now, r.role, others.length > 0, !r.u);
        else { await this.store(r.key, now, "unknown"); await this.check(r.key); }
        committed++;
      } else {
        // (found by an earlier look, and of this write's length only: this write's)
        if (l && fits && !theirs && await this.unclaimed(r.key, l.etag)) await this.write(r.key, { ...l, h: r.h ?? rec?.h }, r.role, true, !r.u);
        released++;
      }
      await this.s.delete(R + r.id);
      // (another write on the key is open: it may have landed before this one, and its commit can't tell once this is gone)
      if ((await this.openOn(r.key)).length > 0) await this.check(r.key);
    }
    // (a delete whose answer never came: its request is counted now, and the look below settles the bytes)
    for (const [d, x] of await this.s.list<Deleting>(D)) if (this.now() - x.at >= this.graceMs) { await this.s.delete(d); if (x.u) await this.tally(undefined, { A: 1 }); }
    for (const [ck, mark] of await this.s.list<number | string>(C)) {
      const key = ck.slice(C.length);
      if ((await this.openOn(key)).length > 0) { remaining++; continue; }
      // (a held mark stays for its time; what is recorded meanwhile is settled all the same)
      const held = typeof mark === "string" && mark.startsWith("hold ") && this.now() - Number(mark.split(" ")[1]) < this.graceMs;
      if (held && !(await this.s.get(K + key))) { remaining++; continue; }
      const before = await this.seq(key);
      const l = await look(key);
      if (l === "error" || (await this.seq(key)) !== before || (await this.openOn(key)).length > 0 || (await this.s.get(C + key)) !== mark) { remaining++; continue; }
      const rec = await this.s.get<KeyRec>(K + key);
      // (a delete marked before or during the look: there, it may land yet; gone, it's uncounted, but an inventory may
      //  have listed it before. Looked at again once the delete's mark is gone)
      if ((await this.marks(key)).size > 0) {
        if (!l && rec) await this.store(key, null, typeof mark === "number" && !(await this.s.get(X + key)) ? "known" : "unknown");
        remaining++;
        continue;
      }
      // (every write and delete here was counted as a request when it was answered or lapsed. A key never counted here, and
      //  there: an inventory met it, so it was stored before, not written now. A mark that is a number is from a version
      //  before `u`)
      const known = ((before === 0 && !rec) || typeof mark === "number") && !(await this.s.get(X + key));
      if (l ? !rec || rec.etag !== l.etag || rec.size !== l.size : rec) await this.store(key, l && { ...l, h: rec?.h }, known ? "known" : "unknown");
      await this.settle(key, l);
      if (held) { remaining++; continue; }
      await this.s.delete(C + key);
      checked++;
    }
    return { committed, released, checked, remaining };
  }

  /** Count these requests (a store's reads and lists, handed over by day). */
  async count(days: Record<string, DayRecord>): Promise<void> {
    for (const [day, d] of Object.entries(days)) {
      const cur = (await this.s.get<DayUsage>(U + day)) ?? emptyDay();
      addDay(cur, d);
      await this.s.put(U + day, cur);
      await this.s.put(W + day, 1);
    }
  }

  private tally(role: string | undefined, c: Partial<DayCounts>) {
    return this.count({ [utcDay(this.now())]: oneCount(role, c) });
  }

  /**
   * A day's usage, or null if this ledger has none. `old` is the record found in the volume's bucket (null: none there): it
   * is added once, to a day that hasn't been seeded. Nothing is copied out over it before that.
   */
  async usage(day: string, old?: DayRecord | null): Promise<DayUsage | null> {
    const cur = await this.s.get<DayUsage>(U + day);
    if (!cur) return null;
    if (!cur.seeded && old !== undefined) {
      if (old) addDay(cur, old);
      cur.seeded = true;
      await this.s.put(U + day, cur);
    }
    return cur;
  }

  /** The names of the usage records that changed since they were copied out. */
  async uncopied(): Promise<string[]> {
    return [...(await this.s.list(W)).keys()].map((k) => k.slice(W.length));
  }

  /** The record `name` as it is now: whole, to be written over the copy. */
  async usageRecord(name: string): Promise<DayRecord | Totals> {
    if (name !== "total") return plainDay((await this.s.get<DayUsage>(U + name)) ?? emptyDay());
    const { bytes, objects } = await this.meta();
    return { bytes, objects };
  }

  /** `v` was copied out as `name`: false if the record has changed since, so there's another to copy. */
  async copied(name: string, v: DayRecord | Totals): Promise<boolean> {
    if (JSON.stringify(await this.usageRecord(name)) !== JSON.stringify(v)) {
      // (and marked again: a slow copy may have landed over a newer one that had cleared the mark)
      await this.s.put(W + name, 1);
      return false;
    }
    await this.s.delete(W + name);
    return true;
  }

  // What the key holds now, in the stored total. `days`: "known" if the days have it already or needn't (and then nothing
  // of a crossing is left to settle, unless `keep`); "unknown" if they don't have it yet, so the key is as crossed.
  private async store(key: string, now: { etag: string; size: number; h?: string } | null, days: "known" | "unknown", keep = false) {
    const m = await this.meta(), prev = await this.s.get<KeyRec>(K + key);
    if (days === "unknown") await this.crossed(key);
    else if (!keep) await this.s.delete(X + key);
    const h = now?.h ?? prev?.h;
    if (now) await this.s.put(K + key, { size: now.size, etag: now.etag, ...(h ? { h } : {}) } satisfies KeyRec);
    else if (prev) await this.s.delete(K + key);
    await this.bump(key);
    await this.s.put(META, { ...m, line: m.line ?? crypto.randomUUID(), n: (m.n ?? 0) + 1, bytes: Math.max(0, m.bytes - (prev?.size ?? 0) + (now?.size ?? 0)), objects: Math.max(0, m.objects - (prev ? 1 : 0) + (now ? 1 : 0)) });
    await this.s.put(W + "total", 1);
  }

  // A write of ours: stored, and counted. `doubt`: another request on the key may have landed after it. `old`: counted
  // elsewhere, by the version before.
  private async write(key: string, now: { etag: string; size: number; h?: string }, role: string | undefined, doubt: boolean, old: boolean) {
    await this.charge(key, { r: role, s: now.size, e: now.etag }, 1, doubt, old);
    await this.store(key, now, "known", true);
  }

  private async crossed(key: string): Promise<Crossed> {
    const was = await this.s.get<Crossed>(X + key);
    if (was) return was;
    const rec = await this.s.get<KeyRec>(K + key), x: Crossed = { base: rec?.size ?? 0, ...(rec ? { be: rec.etag } : {}), ev: [] };
    await this.s.put(X + key, x);
    return x;
  }

  /** Whether a look found this object while requests on the key crossed, and no answer has said whose it is (nor may
   *  have, among those dropped). */
  private async unclaimed(key: string, etag: string): Promise<boolean> {
    const x = await this.s.get<Crossed>(X + key);
    return !!x && !x.cut && x.be !== etag && !x.ev.some((v) => v.e === etag);
  }

  // Count a request in its day and role: what it left, and what the days had of the key as removed.
  private async charge(key: string, v: { r?: string; s: number; e?: string }, A: number, doubt: boolean, old: boolean) {
    const x = doubt ? await this.crossed(key) : await this.s.get<Crossed>(X + key);
    const rm = x ? x.ev.at(-1)?.s ?? x.base : (await this.s.get<KeyRec>(K + key))?.size ?? 0, d = utcDay(this.now());
    if (!old) await this.tally(v.r, { A, bytesAdded: v.s, bytesRemoved: rm });
    if (!x) return;
    x.ev.push({ d, ...v, rm, ...(old ? { o: 1 as const } : {}) });
    if (x.ev.length > CROSSED_MAX) { const [first] = x.ev.splice(0, 1); x.cut = 1; x.base = first.s; if (first.e) x.be = first.e; else delete x.be; }
    await this.s.put(X + key, x);
  }

  // Which of the requests that crossed came last is known: `l` is stored, and nothing more is on its way. Each is charged
  // with what it replaced in that order, in the day it was counted in.
  private async settle(key: string, l: { etag: string; size: number } | null) {
    const x = await this.s.get<Crossed>(X + key);
    if (!x) return;
    await this.s.delete(X + key);
    const last = x.ev.findLastIndex((v) => v.e === l?.etag && v.s === (l?.size ?? 0));
    if (last >= 0) x.ev.push(...x.ev.splice(last, 1));
    let had = x.base;
    for (const v of x.ev) {
      if (had !== v.rm && !v.o) await this.count({ [v.d]: oneCount(v.r, { bytesRemoved: had - v.rm }) });
      had = v.s;
    }
    // (none of them: a write or a delete whose answer was lost. Its bytes are counted, in no role)
    const more = (l?.size ?? 0) - had;
    if (!more) return;
    // (or what was stored before them all, or was dropped: it landed after these, so the first of them didn't replace it)
    const first = x.ev[0];
    if (last < 0 && l && first && (x.cut || x.be === l.etag)) { if (!first.o) await this.count({ [first.d]: oneCount(first.r, { bytesRemoved: -more }) }); }
    else await this.tally(undefined, more > 0 ? { bytesAdded: more } : { bytesRemoved: -more });
  }
}

/**
 * Copy the usage records that changed out to its bucket, each step its own call on the ledger, so it isn't held
 * while the bucket answers. A day is seeded (and that is kept) before its first copy, so a copy is never added to
 * itself. Returns how many are left to copy: failed, or changed meanwhile.
 */
export async function copyUsage(l: Pick<LedgerCore, "uncopied" | "usage" | "usageRecord" | "copied">, read: (name: string) => Promise<DayRecord | null>,
    write: (name: string, v: DayRecord | Totals) => Promise<void>): Promise<number> {
  let left = 0;
  for (const name of await l.uncopied()) {
    try {
      if (name !== "total" && !(await l.usage(name))?.seeded) await l.usage(name, await read(name));
      const v = await l.usageRecord(name);
      await write(name, v);
      if (!(await l.copied(name, v))) left++;
    } catch (e) {
      left++;
      console.error("sb-store: usage copy failed: " + errorLine(e));
    }
  }
  return left;
}

/** An in-memory LedgerStore (tests). */
export class MemStore implements LedgerStore {
  constructor(public data: Record<string, unknown> = {}) {}
  async get<T>(k: string) { return structuredClone(this.data[k]) as T | undefined; }
  async put(k: string, v: unknown) { this.data[k] = structuredClone(v); }
  async delete(k: string) { delete this.data[k]; }
  async list<T>(prefix: string, after?: string, to?: string) {
    const m = new Map<string, T>();
    for (const [k, v] of Object.entries(this.data)) if (k.startsWith(prefix) && (after === undefined || k > prefix + after) && (to === undefined || k <= prefix + to)) m.set(k, structuredClone(v) as T);
    return m;
  }
}

/** What the handler calls: one volume's ledger (a Durable Object stub, or the in-process one). */
export interface Ledger {
  state(): Promise<LedgerState>;
  epoch(): Promise<number>;
  current(epoch: number): Promise<boolean>;
  reserve(o: { key: string; bytes: number; epoch: number; limits: Limits; bindH?: string | null; pruning?: boolean; role?: string }): Promise<ReserveResult>;
  setBudget(b: { q?: number | null; b?: number | null; l?: number | null; snapshot?: string | null }): Promise<Budget>;
  adopt(items: { key: string; etag: string; size: number }[]): Promise<number>;
  compare(o: { line: string; n: number; prefix: string; after?: string; items: { key: string; size: number }[]; last: boolean }): Promise<number | null>;
  commit(o: { id: number; etag: string; size: number; h?: string; role?: string }, key?: string): Promise<void>;
  abandon(id: number, refused?: boolean): Promise<void>;
  deleting(key: string, epoch: number, alone?: boolean): Promise<false | "busy" | number>;
  undelete(key: string, id: number): Promise<void>;
  deleted(key: string, id?: number, role?: string): Promise<number | null>;
  count(days: Record<string, DayRecord>): Promise<void>;
  usage(day: string, old?: DayRecord | null): Promise<DayUsage | null>;
  key(key: string): Promise<KeyRec | null>;
  fence(): Promise<number>;
}

/** Ledgers kept in memory, one call at a time per volume (the handler's default: tests, and a store with no ledger).
 *  Their usage isn't copied out. */
export class MemLedgers {
  private stores = new Map<string, { core: LedgerCore; chain: Promise<unknown> }>();
  constructor(private now: () => number = Date.now, private graceMs = GRACE_MS) {}
  for(bucket: string, volume: string): Ledger {
    const id = `${bucket}/${volume}`;
    let e = this.stores.get(id);
    if (!e) this.stores.set(id, (e = { core: new LedgerCore(new MemStore(), this.now, this.graceMs), chain: Promise.resolve() }));
    const entry = e;
    const run = <T>(f: (c: LedgerCore) => Promise<T>): Promise<T> => {
      const p = entry.chain.then(() => f(entry.core));
      entry.chain = p.catch(() => {});
      return p;
    };
    return {
      state: () => run((c) => c.state()),
      epoch: () => run((c) => c.epoch()),
      current: (epoch) => run((c) => c.current(epoch)),
      reserve: (o) => run((c) => c.reserve(o)),
      setBudget: (b) => run((c) => c.setBudget(b)),
      adopt: (items) => run((c) => c.adopt(items)),
      compare: (o) => run((c) => c.compare(o)),
      commit: (o, key) => run((c) => c.commit(o, key)),
      abandon: (id, refused) => run((c) => c.abandon(id, refused)),
      deleting: (key, epoch, alone) => run((c) => c.deleting(key, epoch, alone)),
      undelete: (key, id) => run((c) => c.undelete(key, id)),
      deleted: (key, id, role) => run((c) => c.deleted(key, id, role)),
      count: (days) => run((c) => c.count(days)),
      usage: (day, old) => run((c) => c.usage(day, old)),
      key: (key) => run((c) => c.key(key)),
      fence: () => run((c) => c.fence()),
    };
  }
}
