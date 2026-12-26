// The sync client's outbox (design/sync-client.md §3, C1): the ops of the workspace's log that go up, each an
// immutable record with its device sequence number, made by one scan from a durable watermark.
//
// - Every local change records its op in `ops`, in its own transaction, with its identity (step 2a).  A scan
//   page, in one transaction, reads at most OUTBOX.page ops past the watermark `sync:<ns>:scanned`, makes their
//   records with the next `dseq`s (`sync:<ns>:dseq`), and advances the watermark: all of it or none, so a crash
//   leaves the whole page or nothing, and an op is never made into two records nor skipped.
// - The outbox is bounded by count (OUTBOX.maxRecords) and by the bytes of its records' JSON (OUTBOX.maxBytes),
//   kept in `sync:<ns>:outbox` and checked in the page's transaction.  When it is full the page stops there and
//   the watermark stays: the overflow checkpoint.  Local changes still save; the ops past the watermark are
//   found by the next scan, from it, once records are decided.
// - Ops not sent: those applied from the server (`origin: "server"`); those that change no entry or have no
//   identity yet (no `after`: dropVersions, or before ids were kept).  Emptying Trash and deleting a file too
//   large to move go as `forget`, the server's op for an identity removed for good.
// - A record's op is fixed when it is made and never changes; a `dseq` is never reused in its namespace.  A
//   record goes only when it is decided: refused (at once), or accepted and then confirmed (its echo, or the
//   confirmed index's seq: C3).  An ack alone leaves it "accepted, awaiting echo".  Nothing top-level (order,
//   rate, busy, a rebuild, the socket closing) removes a record.
// - The namespace `ns` is the account's hash, its generation and the device (`welcome`'s); each has its own
//   watermark, sequence and records, and one never sends another's.
// - One sender per device and namespace: the tab holding the Web Lock `sagebrush-sync:<ns>` (sender()).
// - dropOps (Workspace) never deletes ops past any namespace's watermark: they haven't been scanned yet.
import { MAX_DEPTH, MAX_NAME, MAX_PATH, TRASH, parentOf, splitExt, within, type Kind } from "./paths";
import type { Entry, Op, Workspace } from "./api";
import { MY_FILES_KEY } from "./my-files-bind";
import { inTx, req } from "./db";
import { entriesOf } from "./sync-rewrite";
import { markerKey } from "./sync-replay";
import { jsonTextSize } from "../notebook/stores.js";
import { genKey, genPrefix, idbStore, cursorKey, trashTop } from "./sync-confirmed";
import { RELEASE_STORES, afterReleases, metaWrite, newEpoch, epochOf, lifeMarkOf, sameLife, type LifeMark, pendingOf, stateOf, baseOf, sameAgain, again, putPending, release, pinPresent, pinOfCurrent, type NsState, type Pending, type Pin, noteSince, SINCE } from "./sync-pins";
import { LedgerTx, isWire, queueObsolete, cleanObsoleteStep, hubOf } from "./sync-ledger";
import { PROTO, PROTO_KEY, OLD_SYNC_HOOK, OldSyncError, detectOldSync } from "./sync-old";
import type { Sealed } from "./sync-seal";
import { RELEASE_OP, REFS, historyUnder, type RefPair } from "./sync-refs";
import { DOC_KEY_OP } from "./sync-dockeys";
import { MADE_FROM, adoptPrefix, trashedHere } from "./sync-adopt";
import { noCopyFrom } from "./sync-nocopy";

export const OUTBOX = {
  /** ops read per scan page */
  page: 500,
  /** records at most, in a namespace's outbox */
  maxRecords: 10_000,
  /** bytes at most of its records' JSON (UTF-8, keys and all) */
  maxBytes: 2 ** 20,
  /** (tests: called at each point of a page's transaction where it awaits (`at`, 0, 1, 2, …): throwing there
   * aborts the page whole, as a tab closed or killed at that point would) */
  cut: null as null | ((at: number) => void),
};
/** A namespace's lease: the generation of the sync state it was taken in (`sync:current`).  Every change to an
 * outbox, and every read of what to send, is made only under the current lease, checked in its own
 * transaction; a switch of namespace (another account, another generation) or a new connection starts a new
 * generation, so nothing taken under an older one, mid-flight across the switch, is ever sent or changes
 * anything (the coordinator's (4)). */
export type Lease = { ns: string; gen: number };
export class Fenced extends Error {
  constructor(lease: Lease) { super(`sync: the lease for ${lease.ns} (generation ${lease.gen}) is no longer current`); }
}
const CURRENT = "sync:current";

/** An op as the server takes it (design/sync-server.md §5.2's `ops` item). */
export type WireOp = { dseq: number; t: number; by: string; op: string; path: string; to?: string; kind: Kind; ref?: string; fid?: string; parent?: string; sha256?: string; size?: number; base?: string; view?: number; releases?: { address: string; add: number }[]; document?: string; cekId?: string; keyEpoch?: number; wrappedCek?: string };
/** An outbox record: its op, fixed when made, and its decision so far.  `lseq`: the local op it was made from;
 * `id`: the identity it is for (the index byIdent's key); `accepted`: the server's seq, once acked; `heldSeq`: a
 * successor's, the held write it carries (its ledger row is that one's, task #14); `resent`: it goes once more, the
 * server having said it lacks what the op names (sendAgain). */
export type OutboxRecord = { ns: string; dseq: number; lseq: number; id: string; op: WireOp; accepted?: number; pin?: number; heldSeq?: number; retry?: boolean; person?: boolean; at?: number; resent?: true };
/** The ledger row a record owns (task #14, CORR-T14-1): a successor's held write, else its own op; none for a
 * journal's (lseq 0). */
export const ownedSeq = (r: OutboxRecord): number | undefined => r.heldSeq !== undefined ? (r.heldSeq > 0 ? r.heldSeq : undefined) : r.lseq > 0 ? r.lseq : undefined;
/** The outbox's totals: `bytes`, what its records hold now; `charged`, what they may come to hold, each at its
 * largest (accepted with the largest seq there is: chargeOf), the sum the bound is kept on, so accepting never
 * takes `bytes` past it (the hardening review's LIMIT-855-1); `full`: when a scan last stopped at a bound, until one goes on
 * (shown: status()). */
type Totals = { count: number; bytes: number; charged: number; full?: { at: number; count: number; bytes: number } };
/** Why a file's version doesn't go up: too large, its bytes gone here, or the server refused it. */
export type Unsent = "large" | "gone" | "refused";
/** How many files have a version that stays here, and how many of them for it is too large. */
export type Stays = { n: number; large: number };
const NONE: Totals = { count: 0, bytes: 0, charged: 0 };

const key = (ns: string, what: "scanned" | "dseq" | "outbox" | "successors" | "again" | "sealedPrev" | "releaseOut" | "releaseRefused" | "confirmedTop") => `sync:${ns}:${what}`;
/** A release record's refusal (e2e PR 5d), kept until the next read of the log to its end decides what it was: the
 * pairs it named, whether it was a resend after a race, and whether the person asked for it ("delete old versions":
 * a file's history may be released only so).  `checked`: no refusal to explain any more: its pairs are made into records
 * again, those the ledger still has to release when they are. */
export type ReleaseRefused = { pairs: RefPair[]; retried: boolean; person: boolean; at: number; checked?: true };
/** A checked refusal's outcome, for releaseChecked: the pairs to send again (none: done), with what they were; `retried`: the
 * one resend a race allows, never sent a third time. */
export type ReleaseResend = { pairs: RefPair[]; retried: boolean; person: boolean; at: number };
export const isRelease = (r: OutboxRecord) => r.op.op === RELEASE_OP;
/** A document key declaration (sync-dockeys.ts): like a release, an index-only record no logged op made. */
export const isDocKey = (r: OutboxRecord) => r.op.op === DOC_KEY_OP;
/** A record's sealed form (sync-seal.ts), kept in meta beside it until its record goes: the bytes every resend sends. */
const sealedKey = (ns: string, dseq: number) => `sync:${ns}:sealed:${String(dseq).padStart(16, "0")}`;
/**
 * (the rebuild, sync-rebuild.ts `done`) The envelope chain put where the server's log, read back and verified to its end,
 * has it: `last` is this device's newest op there (none: it has none).  Nothing is in flight then, so every sealed form
 * kept is of an op the log has (matched already) or of one never decided: all dropped, what is left sealed again after
 * `last`, under the chain's head then.
 */
export function rechain(meta: IDBObjectStore, ns: string, last: SealedPrev | undefined) {
  meta.delete(IDBKeyRange.bound(`sync:${ns}:sealed:`, `sync:${ns}:sealed;`, false, true));
  if (last) meta.put({ dseq: last.dseq, hash: last.hash } satisfies SealedPrev, `sync:${ns}:sealedPrev`);
  else meta.delete(`sync:${ns}:sealedPrev`);
}
/** Release records' pairs, to be made into records again (the client's `releases`, at the log's end), those that are still
 * to release then: what a rebuild took from the outbox, or passed over in the scan's place, of the person's requests. */
export async function releaseAgain(meta: IDBObjectStore, ns: string, list: ReleaseRefused[]) {
  if (!list.length) return;
  const k = key(ns, "releaseRefused");
  meta.put([...(((await req(meta.get(k))) as ReleaseRefused[] | undefined) ?? []), ...list], k);
}
/** Release record `dseq` gone from the outbox: the next may be made. */
export async function releaseGone(meta: IDBObjectStore, ns: string, dseq: number) {
  if (((await req(meta.get(key(ns, "releaseOut")))) as number | undefined) === dseq) meta.delete(key(ns, "releaseOut"));
}
/** This device's newest accepted envelope (the per-device chain's last link): its dseq and hash. */
export type SealedPrev = { dseq: number; hash: string };
/** The server holds other bytes for one of this device's sealed dseqs than the ones it kept: the log isn't this
 * device's (a halt: "diverged"). */
export class SealedMismatch extends Error {
  constructor(readonly dseq: number) { super(`sync: the server's envelope for dseq ${dseq} isn't the one this device sealed`); }
}
/** The committed reissue journal draining now (sync-rebuild.ts journalKey). */
const JOURNAL = (ns: string) => `sync:${ns}:journal`;
/** The sender's intent revision (D11 r6 §2): incremented by every transaction of the sender's that changes an intent
 * (an ack, an echo's confirmation with its held and successor bookkeeping, a scan, a journal's drain); a plan's
 * publication requires it unchanged since its pass began.  Local saves don't (they are fenced). */
export const intentRevKey = (ns: string) => `sync:${ns}:intentRev`;
export async function bumpIntents(meta: IDBObjectStore, ns: string) {
  meta.put((((await req(meta.get(intentRevKey(ns)))) as number | undefined) ?? 0) + 1, intentRevKey(ns));
}
const JOURNAL_PAGE = 100;
/** What is in Trash here by itself has a place in the queue, `q`: they went to Trash in that order.  A folder of these is
 * `made` first (`mine`: by this drain, at a name of its own), and what is in it follows; `placed`: it is where it was, for
 * what was in it and went to Trash before it.  `used`: something in it was sent, which may have brought it back.  `held`:
 * something in it waits for what had its name before.  `under`: the folder in Trash this one is in. */
type JRec = { ns: string; id: string; parent: string; name: string; kind: Kind; sha256?: string; size?: number; trashed: boolean; gone?: true; view?: number; sent?: true; from?: string; bases?: string[]; made?: true; q?: string; mine?: true; placed?: true; held?: true; under?: string; used?: true; echo?: number };
/** Beside the journal's records, while it drains: the queue ("t:q:<q>"), and what in it had a place ("t:at:<path>", in
 * order: each one's `q`, and its identity if it is a folder that was there). */
type JQueued = { ns: string; id: string; of: string };
type JPlace = { ns: string; id: string; had: [q: string, folder: string][] };
const LAST = "\uffff", PLACE_HAD = 200;
const placeKey = (p: string) => p.normalize("NFC");
/** A record's size, as the bound counts it: its JSON text, keys and all, as the workspace's inert JSON writer
 * writes it (notebook/stores.js, as TimeTravel's backlog counts an entry: 2a), two bytes a character, as the page
 * holds it. */
export function recordBytes(r: OutboxRecord): number {
  const n = jsonTextSize(r, Infinity);
  if (n < 0) throw new Error("sync: an outbox record that isn't plain JSON data");
  return 2 * n;
}
/** A record's charge against the bound: its size at its largest, accepted with the largest seq acked() takes
 * (Number.MAX_SAFE_INTEGER: sixteen digits), whether or not it is accepted yet. */
export const chargeOf = (r: OutboxRecord) => recordBytes({ ...r, accepted: Number.MAX_SAFE_INTEGER });
/** What sendAgain may add to a record's charge. */
const AGAIN_BYTES = 2 * (',"resent":true'.length + 2);
// (a namespace's form: what welcome gives, account hash, generation and device; nothing that could reach
// another's keys)
const NS = /^[0-9a-f]{16,64}:[0-9]{1,15}:[0-9a-f]{16}$/;
function checkNs(ns: string) {
  if (typeof ns !== "string" || !NS.test(ns)) throw new Error(`sync: not a namespace: ${String(ns).slice(0, 80)}`);
}

/** The rebuild's obligation (design/sync-client.md D6, D7 r2): `sync:<ns>:rebuild` = {why, n, at}.  Every write of it
 * increments `n` from a counter that never goes back (`sync:<ns>:rebuildN`, kept when the flag is cleared), in the
 * transaction that records the decision; a rebuild records the `n0` it started from, and only its `done`'s
 * compare-and-swap (n still n0) may clear the flag.  A stronger reason already recorded (invalid, diverged) stays. */
export type Obligation = { why: "refused" | "invalid" | "diverged"; n: number; at: number; detail?: string };
export const rebuildKey = (ns: string) => `sync:${ns}:rebuild`;
export async function obligate(meta: IDBObjectStore, ns: string, why: Obligation["why"], detail?: string): Promise<Obligation> {
  const cur = (await req(meta.get(rebuildKey(ns)))) as Obligation | undefined;
  const n = (((await req(meta.get(`sync:${ns}:rebuildN`))) as number | undefined) ?? cur?.n ?? 0) + 1;
  const keep = cur && cur.why !== "refused" && why === "refused";
  const o: Obligation = { why: keep ? cur!.why : why, n, at: Date.now(), ...(detail ? { detail: detail.slice(0, 300) } : keep && cur!.detail ? { detail: cur!.detail } : {}) };
  meta.put(n, `sync:${ns}:rebuildN`);
  meta.put(o, rebuildKey(ns));
  return o;
}

/** A change that didn't sync, kept for the Sync panel (`sync:<ns>:refused`); `n` counts them, 1, 2, 3, … in the order
 * they came (the panel's "seen" mark is an n: neither a clock nor a dseq, which a rebuild may start again).  Older
 * entries have none.  `id`: of a file whose version stays here (NsState.stays), one entry each, taken back once a later
 * version goes up; `limit`: the largest file that syncs, for one too large. */
export type Refusal = { dseq: number; code: string; path: string; at: number; n?: number; id?: string; limit?: number };
/** The refusals `add` kept in `meta`'s transaction: at most the newest REFUSALS_KEPT. */
export const REFUSALS_KEPT = 100;
export async function noteRefused(meta: IDBObjectStore, ns: string, add: Omit<Refusal, "n">[]) {
  const k = `sync:${ns}:refused`, list = ((await req(meta.get(k))) as Refusal[] | undefined) ?? [];
  // (numbered on from the newest kept, and from the newest seen, whose entry may be gone: a new one is never taken for seen)
  const seen = (await req(meta.get(`${k}Seen`))) as number | undefined;
  let n = list.reduce((m, r) => (Number.isSafeInteger(r?.n) && r.n! > m ? r.n! : m), Number.isSafeInteger(seen) ? seen! : 0);
  for (const r of add) {
    // (the same file again, for the same reason: its own entry, seen if it was)
    const i = r.id === undefined ? -1 : list.findIndex((x) => x.id === r.id);
    // (moved on, one the server refused still says how)
    if (i >= 0 && (list[i].code === r.code || (r.code === STAYS_CODE.refused && !Object.values<string>(STAYS_CODE).includes(list[i].code)))) list[i] = { ...r, code: list[i].code, n: list[i].n };
    else {
      if (i >= 0) list.splice(i, 1);
      list.push({ ...r, n: ++n });
    }
  }
  // (every file whose version stays here is kept, one entry each: they are counted, and named)
  let over = list.filter((r) => r.id === undefined).length - REFUSALS_KEPT;
  meta.put(list.filter((r) => r.id !== undefined || over-- <= 0), k);
}
/** The refusals kept for the Sync panel, as they are now: a file whose version stays here under its present name, and only
 * while it is here and stays. */
async function refusalsNow(tx: IDBTransaction, ns: string): Promise<Refusal[]> {
  const list = ((await req(tx.objectStore("meta").get(`sync:${ns}:refused`))) as Refusal[] | undefined) ?? [], out: Refusal[] = [];
  for (const r of list) {
    if (r.id !== undefined) {
      const e = stateOf(await pendingOf(tx, r.id), ns).stays && (await (await entriesOf(tx)).byIdent(r.id));
      if (e) out.push({ ...r, path: e.trashed ? e.trashed.from : e.path });
    } else out.push(r);
  }
  return out;
}
export const refusalsOf = (db: IDBDatabase, ns: string): Promise<Refusal[]> => inTx(db, ["meta", "pending", "entries"], "readonly", (tx) => refusalsNow(tx, ns));
/** A later version of file `id` goes up, or the server has this one: its entry taken back. */
export async function unnoteRefused(meta: IDBObjectStore, ns: string, id: string) {
  const k = `sync:${ns}:refused`, list = ((await req(meta.get(k))) as Refusal[] | undefined) ?? [];
  const left = list.filter((r) => r.id !== id);
  if (left.length !== list.length) meta.put(left, k);
}
const STAYS_CODE = { large: "too_large", gone: "not_sent", refused: "refused" } as const;

/** What the server receives for a local op, or null for one not sent. */
export function wireOf(o: Op, dseq: number): WireOp | null {
  // (what goes up as a record of its own: sync-ledger.ts's isWire, which the ledger's classes ask too)
  if (!isWire(o)) return null;
  const op = o.op === "emptyTrash" || o.op === "discard" ? "forget" : o.op;
  const w: WireOp = { dseq, t: o.t, by: o.by, op, path: o.path, kind: o.kind };
  if (o.to !== undefined && op !== "forget") w.to = o.to;
  for (const k of ["ref", "fid", "parent", "sha256", "size", "base"] as const) if (o[k] !== undefined) (w as any)[k] = o[k];
  return w;
}

/** The sync state's current lease: the namespace in use and its generation; a new lease for `ns` (`switchTo`)
 * starts the next generation, in one transaction, so every lease taken before is fenced. */
export async function switchTo(w: Workspace, ns: string): Promise<Lease> {
  return (await switchToIf(w, ns))!;
}
/** switchTo, and with `expect` only as a compare-and-set (step 5, the correctness review's CORR-PR130-1): if this browser's lifecycle is
 * still the one the action saw, in the same transaction; otherwise nothing is written and null is returned (a late
 * enable never replaces a newer lifecycle).  EXACT-ONLY: refused (OldSyncError, nothing written) where this browser
 * holds sync state from a build before the cutover (sync-old.ts), read afresh; the lease written with this build's
 * marker, in its transaction. */
export async function switchToIf(w: Workspace, ns: string, expect?: LifeMark): Promise<Lease | null> {
  checkNs(ns);
  const old = await detectOldSync(w);
  if (old.old) throw new OldSyncError(old.why ?? "", !!old.unreadable);
  await OLD_SYNC_HOOK.between?.();
  let noted: number | undefined;
  for (;;) {
    const r = await inTx(w.ws, ["meta", "ops", "pending"], "readwrite", async (tx) => {
      const meta = tx.objectStore("meta"), cur = (await req(meta.get(CURRENT))) as (Lease & { off?: boolean }) | undefined;
      // (step 5: the lifecycle the action saw, checked first in this transaction: a late enable writes nothing, not
      // even the ledger's queue)
      if (expect && !sameLife(await lifeMarkOf(meta), expect)) return { stale: true as const };
      // (these files are an account's My files: its own sync carries them, so this one stays off)
      if ((await req(meta.get(MY_FILES_KEY))) !== undefined) return { stale: true as const };
      // (EXACT-ONLY: without the marker, any sync meta written since the detection read is old sync state: refused)
      if ((await req(meta.get(PROTO_KEY))) !== PROTO && ((await req(meta.count(IDBKeyRange.bound("sync:", "sync;", false, true)))) as number) > 0) return { old: true as const };
      // (what was changed here and isn't noted is noted first, a page a transaction, the last of it with the lease: from
      // then on each save notes its own.  The server's log may be read as soon as the lease is there)
      const to = await noteSince(tx, ns, noted);
      if (to !== null) return { noted: to };
      // (task #14: the namespace left queued for its ledger's deletion, the one taken out of the queue; a full queue:
      // nothing done, one cleanup step, and again (the compare-and-set read again in the next transaction))
      if (!(await queueObsolete(meta, cur?.ns, ns))) return null;
      const lease = { ns, gen: (cur?.gen ?? 0) + 1 };
      metaWrite(meta, CURRENT, lease);
      metaWrite(meta, PROTO_KEY, PROTO);
      OLD_SYNC_HOOK.fault?.("lease");
      // (another namespace: a lifecycle change, the previous one's pins purged (sync-pins: newEpoch); a reconnect,
      // or turning sync on again for the same namespace, isn't: its pins are kept)
      let ended: { ns: string; fromEpoch: number } | null = null;
      if (cur && cur.ns !== ns) {
        const fromEpoch = await epochOf(meta);
        await newEpoch(meta);
        if (!cur.off) ended = { ns: cur.ns, fromEpoch };
      }
      return { lease, ended };
    });
    if (!r) {
      await cleanObsoleteStep(w);
      continue;
    }
    if ("noted" in r) {
      noted = r.noted;
      await SINCE.between?.();
      continue;
    }
    if ("stale" in r) return null;
    if ("old" in r) throw new OldSyncError("meta");
    // (the waits of the namespace left told their epoch ended, by type (task #14))
    if (r.ended) hubOf(w.ws).post({ t: "lifecycle", ns: r.ended.ns, fromEpoch: r.ended.fromEpoch, toEpoch: r.ended.fromEpoch + 1, kind: "switch" });
    // (another namespace: the old one's purge, begun)
    afterReleases(w);
    return r.lease;
  }
}
/** A connection's renewal of its lease (step 5, plan r4 §2.1): a compare-and-set in one transaction.  The lease must
 * still be `ns`'s, not off, and the lifecycle epoch still `epoch`: then its generation is raised (the new holder's
 * token, which fences what an older one took), else Fenced and nothing written.  It never clears `off` and never
 * moves the epoch: only the enable flow (switchTo) does that. */
export async function renewLease(w: Workspace, ns: string, epoch: number): Promise<Lease> {
  checkNs(ns);
  for (let noted: number | undefined; ; await SINCE.between?.()) {
    const r = await inTx(w.ws, ["meta", "ops", "pending"], "readwrite", async (tx) => {
      const meta = tx.objectStore("meta"), cur = (await req(meta.get(CURRENT))) as (Lease & { off?: boolean }) | undefined;
      const e = ((await req(meta.get("sync:epoch"))) as number | undefined) ?? 0;
      if (!cur || cur.off || cur.ns !== ns || e !== epoch) throw new Fenced({ ns, gen: cur?.gen ?? 0 });
      const to = await noteSince(tx, ns, noted);
      if (to !== null) return to;
      const lease = { ns, gen: cur.gen + 1 };
      metaWrite(meta, CURRENT, lease);
      return lease;
    });
    if (typeof r !== "number") return r;
    noted = r;
  }
}
/** The current lease, if any. */
export async function currentLease(w: Workspace): Promise<Lease | undefined> {
  return inTx(w.ws, "meta", "readonly", (tx) => req(tx.objectStore("meta").get(CURRENT))) as Promise<Lease | undefined>;
}
/** Whether the bytes journal record `jr` names never came here: its file is only listed (`remote`), and no pin has them. */
async function notHere(tx: IDBTransaction, jr: JRec, jp: string): Promise<boolean> {
  if (!(await (await entriesOf(tx)).byIdent(jr.id))?.remote) return false;
  const pins = (await req(tx.objectStore("pins").getAll(IDBKeyRange.bound([jr.id, -Infinity], [jr.id, Infinity])))) as Pin[];
  return !pins.some((x) => x.owner?.ns === jp && x.sha256 === jr.sha256) && !(await pinOfCurrent(tx, jr.id, jr.sha256));
}
// (the lease checked in `meta`'s transaction: a Fenced error, which aborts it, if it isn't the current one)
async function fence(meta: IDBObjectStore, lease: Lease) {
  const cur = (await req(meta.get(CURRENT))) as Lease | undefined;
  if (!cur || cur.ns !== lease.ns || cur.gen !== lease.gen) throw new Fenced(lease);
}

/** A namespace's outbox in workspace `w`, used under `lease` (its namespace's, and current: checked in every
 * transaction). */
export class Outbox {
  readonly ns: string;
  /** This namespace's records are sealed (e2e PR 5d), set by the client that has the sealing module: a "delete old
   * versions" then waits in the scan until the verified index has this device's own writes. */
  sealing = false;
  /** The largest file that syncs, if one of `size` bytes is larger, set by the client: such a version gets no record, for
   * the server would refuse it, and what is sent after it with it; it stays here (NsState.stays). */
  over: (size: number) => number | undefined = () => undefined;
  /** Whether the server's log goes on past what is applied here, set by the client: what another device deleted for good is
   * made again (#22856) only once it is read to its end, for another device may have made it again, and deleted it since. */
  behind: () => boolean = () => false;
  constructor(readonly w: Workspace, readonly lease: Lease) {
    checkNs(lease.ns);
    this.ns = lease.ns;
  }

  /** The scan's start, for a namespace that has none yet (its first sync's watermark, W1: C3); a later one is
   * left as it is.  Returns the watermark. */
  async begin(at: number): Promise<number> {
    return inTx(this.w.ws, "meta", "readwrite", async (tx) => {
      const meta = tx.objectStore("meta");
      await fence(meta, this.lease);
      const cur = (await req(meta.get(key(this.ns, "scanned")))) as number | undefined;
      if (cur !== undefined) return cur;
      meta.put(at, key(this.ns, "scanned"));
      return at;
    });
  }

  /** The watermark, the next dseq, and the outbox's totals, with `full` when a scan last stopped at a bound (and
   * nothing has gone on since): what the foot and the Sync panel show ("too many changes waiting to sync", §5),
   * so a full outbox is never a silent stall (the coordinator's (3)).  Readable under any lease. */
  async status(): Promise<{ scanned: number | undefined; nextDseq: number; journal: boolean; stays?: Stays } & Totals> {
    const s = await inTx(this.w.ws, "meta", "readonly", async (tx) => {
      const meta = tx.objectStore("meta");
      const scanned = (await req(meta.get(key(this.ns, "scanned")))) as number | undefined;
      const nextDseq = ((await req(meta.get(key(this.ns, "dseq")))) as number | undefined) ?? 1;
      const t = { ...NONE, ...((await req(meta.get(key(this.ns, "outbox")))) as Totals | undefined) };
      // (`journal`: a first sync's or a rebuild's journal is still being sent)
      return { some: ((await req(meta.get(`sync:${this.ns}:refused`))) as Refusal[] | undefined)?.some((r) => r.id !== undefined), scanned, nextDseq, journal: (await req(meta.get(JOURNAL(this.ns)))) !== undefined, ...t };
    });
    const { some, ...st } = s;
    // (`stays`: the files whose version stays here, NsState.stays, as the panel lists them)
    const list = some ? (await refusalsOf(this.w.ws, this.ns)).filter((r) => r.id !== undefined) : [];
    return { ...st, ...(list.length ? { stays: { n: list.length, large: list.filter((r) => r.code === STAYS_CODE.large).length } } : {}) };
  }

  /** The server's next number for this device, `serverNext`, taken as this device's own where this browser started over in
   * the namespace it had (sync-reset.ts keeps its numbers): the numbers after it were given to changes that never went up
   * and were forgotten then (their files go again), and the server takes a device's changes only one after the other. Known
   * by its having nothing else of the namespace: no change here with a number, and nothing read of the server's log. */
  async startedOver(serverNext: number): Promise<void> {
    await inTx(this.w.ws, ["meta", "outbox"], "readwrite", async (tx) => {
      const meta = tx.objectStore("meta");
      await fence(meta, this.lease);
      const next = ((await req(meta.get(key(this.ns, "dseq")))) as number | undefined) ?? 1;
      if (serverNext >= next || (await req(meta.get(cursorKey(this.ns))))) return;
      if (((await req(tx.objectStore("outbox").count(IDBKeyRange.bound([this.ns], [this.ns, []])))) as number) > 0) return;
      meta.put(serverNext, key(this.ns, "dseq"));
      // (and this browser's writes count as new from there, not from the number it had as its files were listed: one that
      // comes to nothing as another device's took its place has its text kept here, sync-nocopy.ts)
      const from = (await req(meta.get(noCopyFrom(this.ns)))) as number | undefined;
      if (from !== undefined && from > serverNext) meta.put(serverNext, noCopyFrom(this.ns));
    });
  }

  /** One scan page, in ONE transaction (the coordinator's (1)): the lease checked; records made for the ops past the
   * watermark, with the next dseqs; the watermark advanced past every op looked at (made or not sent); the
   * next dseq and the totals written; the bounds kept.  A crash at any point of it leaves all of it or none.
   * `full`: it stopped at a bound (said in status() until a page goes on); `more`: ops may remain. */
  async scanPage(): Promise<{ made: number; full: boolean; more: boolean }> {
    const cut = (at: number) => OUTBOX.cut?.(at);
    const r = await inTx(this.w.ws, ["ops", "outbox", "adoptJournal", "syncIndex", "syncLedger", ...RELEASE_STORES], "readwrite", async (tx) => {
      const meta = tx.objectStore("meta"), out = tx.objectStore("outbox");
      await fence(meta, this.lease);
      await bumpIntents(meta, this.ns);
      // (each local op passed gets its ledger row, in this page's transaction: task #14)
      const lg = new LedgerTx(tx, this.ns);
      cut(0);
      const scanned = (await req(meta.get(key(this.ns, "scanned")))) as number | undefined;
      cut(1);
      if (scanned === undefined) throw new Error(`sync: ${this.ns} has no scan watermark yet (begin)`);
      // (a committed journal still draining: the scanner waits, so the journal's records come before any made for ops
      // after W1 (C3, the correctness review's (b)))
      if ((await req(meta.get(JOURNAL(this.ns)))) !== undefined) return { made: 0, full: false, more: false };
      let dseq = ((await req(meta.get(key(this.ns, "dseq")))) as number | undefined) ?? 1;
      cut(2);
      const t = { ...NONE, ...((await req(meta.get(key(this.ns, "outbox")))) as Totals | undefined) };
      cut(3);
      const ops = (await req(tx.objectStore("ops").getAll(IDBKeyRange.lowerBound(scanned, true), OUTBOX.page))) as Op[];
      cut(4);
      let made = 0, full = false, waiting = false, forgot = false;
      const fits = (r: OutboxRecord) => this.room(t, chargeOf(r));
      const admit = (r: OutboxRecord) => {
        out.add(r);
        t.count++;
        t.bytes += recordBytes(r);
        t.charged += chargeOf(r);
        dseq++;
        made++;
      };
      let at = scanned;
      // (first what another device deleted for good without having read that it was in place (#22856): made again as it is
      // here now, under its own identity, before the ops on it, which would find nothing there, and before what is made in
      // it; its folder before it.  One put in Trash here since waits there, as a successor does)
      const againKey = key(this.ns, "again"), agains = ((await req(meta.get(againKey))) as string[] | undefined) ?? [], kept: string[] = [];
      // (not while a large deletion's view is under way: its folders are noted after what is in them)
      const replaying = agains.length > 0 && (this.behind() || (await req(meta.get(markerKey(this.ns)))) !== undefined);
      let folderFirst = false;
      const goneThere = async (id: string) => {
        const gen = genPrefix(this.ns, ((await req(meta.get(genKey(this.ns)))) as number | undefined) ?? 0);
        if (!((await req(tx.objectStore("syncIndex").get([gen, id]))) as { gone?: true } | undefined)?.gone) return false;
        // (nor on its way already)
        return !((await req(out.index("byIdent").getAll([this.ns, id]))) as OutboxRecord[]).some((r) => r.op.op === "mkdir");
      };
      // (its removal by the person here, still to go up)
      const removalWaits = async (id: string) => ((await pendingOf(tx, id)).latest?.seq ?? -1) > scanned || ((await req(out.index("byIdent").getAll([this.ns, id]))) as OutboxRecord[]).some((r) => r.op.op === "remove");
      const makeAgain = async (id: string, holds = false): Promise<boolean> => {
        const p = await pendingOf(tx, id), { again: noted, ...st } = stateOf(p, this.ns);
        // (`holds`: a folder with something to be made again in it.  If it was deleted for good too, as one another device
        // made again and then deleted, it is made with that, under its own identity: else it would be there twice)
        if (!noted && !(holds && (await goneThere(id)))) return true;
        const ev = await entriesOf(tx), e = await ev.byIdent(id);
        if (!e || p.latest?.after === null || (e.kind === "file" && !e.sha256)) { putPending(tx, p, this.ns, st, at); return true; }
        // (its bytes still to be downloaded: once they are.  Not to be had: it stays listed here, which says so)
        if (e.kind === "file" && e.remote) {
          if (e.fetch) return false;
          putPending(tx, p, this.ns, st, at);
          return true;
        }
        // (in Trash with a folder another device put there, not having read of it: made again where it was, which brings that
        // folder back, as anything new in it does.  One the person here put there waits: sync-confirmed.ts trashedSince)
        let path = e.path, up = parentOf(path);
        if (within(path, TRASH)) {
          const top = await trashTop(ev, path);
          if (!top?.trashed || (await removalWaits(top.ident!))) return false;
          path = top.trashed.from + path.slice(top.path.length);
          if (top.ident === id) up = parentOf(path);
        }
        const folder = up !== "/" ? await ev.get(up) : undefined;
        if (folder?.ident && !(await makeAgain(folder.ident, true))) return false;
        // (a folder made, moved or brought back here since: its own op first, below)
        if (folder?.ident && ((await pendingOf(tx, folder.ident)).latest?.seq ?? -1) > scanned) { folderFirst = true; return false; }
        const file = e.kind === "file", ident = file || e.kind === "folder" ? { fid: e.fid! } : { ref: id };
        const op: WireOp = { dseq, t: Date.now(), by: p.latest?.by ?? "person", op: e.kind === "folder" ? "mkdir" : "adopt", path, kind: e.kind, ...ident, ...(file ? { sha256: e.sha256!, size: e.size ?? 0 } : {}), ...(folder?.fid ? { parent: folder.fid } : {}) };
        const lseq = p.latest?.seq ?? 0, r: OutboxRecord = { ns: this.ns, dseq, lseq, id, op, heldSeq: 0 };
        if (!file) {
          if (!fits(r)) { full = true; return false; }
          admit(r);
          putPending(tx, p, this.ns, st, at);
          return true;
        }
        // (its bytes can't go: made again once they can)
        const why = this.cantGo(st, e.sha256!, e.size);
        if (why) {
          if (st.stays?.sha256 !== e.sha256) await this.staysHere(tx, p, { ...st, again: true }, { sha256: e.sha256!, path: e.path, size: e.size }, why, at);
          return false;
        }
        const cur = await pinOfCurrent(tx, e.fid!, e.sha256!);
        r.pin = cur ? cur.seq : lseq;
        if (!fits(r)) { full = true; return false; }
        if (cur) tx.objectStore("pins").put({ ...cur, owner: { ns: this.ns, dseq } } satisfies Pin);
        else await pinPresent(tx, id, lseq, e.path, e.sha256!, e.size ?? 0, e.fid!, { ns: this.ns, dseq });
        admit(r);
        // (its writes so far are in it)
        const { unsent: _u, stays, ...was } = st;
        if (stays) await unnoteRefused(meta, this.ns, id);
        putPending(tx, p, this.ns, { ...was, cutoff: Math.max(st.cutoff ?? 0, lseq), allocated: { dseq: r.dseq, sha256: e.sha256!, pinned: true, state: "undecided" } }, at);
        return true;
      };
      for (const id of agains) if (full || replaying || !(await makeAgain(id))) kept.push(id);
      if (kept.length !== agains.length) meta.put(kept, againKey);
      for (const o of full ? [] : ops) {
        const op = wireOf(o, dseq);
        if (op) {
          const id = (o.after?.id ?? o.fid ?? o.ref)!;
          // (a deletion for good says what this device had read of the log by then, so that nothing newer goes with it on any
          // device: sealed only, for the server of the readable sync knows no such field)
          if (this.sealing && op.op === "forget" && o.view !== undefined && o.viewNs === this.ns) op.view = o.view;
          const r: OutboxRecord = { ns: this.ns, dseq, lseq: o.seq!, id, op };
          // (the same bytes again: nothing for the server to do, unless they never went up)
          // (sealed: a move, a removal and what brings one back say nothing of the file's contents, which the log has already,
          // under the epoch they went up in, or can't have (NsState.stays): the op would name a blob the server hasn't)
          if (this.sealing && !(o.op === "create" || o.op === "write" || o.op === "adopt")) {
            delete op.sha256;
            delete op.size;
          }
          if (sameAgain(o) && !again(stateOf(await pendingOf(tx, id), this.ns), o)) {
            await lg.scanned(o.seq!, "none", { reason: "not-synced" });
            at = o.seq!;
            continue;
          }
          if (o.kind === "file" && o.sha256 && (o.op === "create" || o.op === "write" || o.op === "adopt")) {
            const p = await pendingOf(tx, id), { stays, ...st } = stateOf(p, this.ns);
            const pin = (await req(tx.objectStore("pins").get([id, o.seq!]))) as Pin | undefined;
            const waiting = st.successor !== undefined || st.held || (st.allocated?.state === "undecided" && !st.allocated.pinned);
            const covered = o.seq! <= (st.collapsed ?? -1) || o.seq! <= (st.cutoff ?? -1);
            // (its base: the version it was made from (#22836), whatever has come down since: this device's own last
            // write, sent or not, or the server's version it was made on)
            const base = baseOf(st, o);
            // (one held by an earlier build has no `unsent`: none is begun here, and its successor goes on its record's answer)
            const unsent = (st.held || st.successor) && !st.unsent ? undefined : { sha256: o.sha256, ...(base !== undefined ? { base } : {}) };
            // (collapsed or already represented: not sent, its pin let go; while a successor waits or an unpinned
            // record awaits its decision: held, not sent, its pin let go: its state goes as the current one)
            if (covered || waiting) {
              if (pin && !pin.owner) await release(tx, pin, true);
              if (covered) {
                await lg.scanned(o.seq!, "superseded", { reason: "local" });
                // (one already in a successor's snapshot did go up, with it)
                if (o.seq! > (st.cutoff ?? -1)) putPending(tx, p, this.ns, { ...st, ...(stays ? { stays } : {}), ...(unsent ? { unsent } : {}) }, o.seq!);
              } else {
                // (held: the identity's newest held write, whose row the successor will own; an earlier held one is
                // superseded by it, its content going with the same successor)
                if (st.heldSeq !== undefined) await lg.supersede(st.heldSeq, "local", o.seq!);
                await lg.scanned(o.seq!, "local");
                // (what stays here is still said until its successor goes up; the same bytes saved again are looked for again)
                const same = stays?.sha256 === o.sha256;
                if (same) await unnoteRefused(meta, this.ns, id);
                putPending(tx, p, this.ns, { ...st, ...(stays && !same ? { stays } : {}), ...(st.successor === undefined ? { held: true } : {}), heldSeq: o.seq!, ...(unsent ? { unsent } : {}) }, o.seq!);
              }
              at = o.seq!;
              continue;
            }
            // (too large: no record, and it stays here.  Bytes that were gone may be here again: sent)
            const why = this.cantGo(stays ? { ...st, stays } : st, o.sha256, o.size);
            if (why === "large") {
              if (pin && !pin.owner) await release(tx, pin);
              await this.staysHere(tx, p, st, { sha256: o.sha256, base, path: o.path, size: o.size }, why, o.seq!);
              await lg.refuse(o.seq!, STAYS_CODE[why]);
              at = o.seq!;
              continue;
            }
            if (base === undefined) delete op.base;
            else op.base = base;
            if (pin) r.pin = pin.seq;
            if (!fits(r)) { full = true; break; }
            if (pin) tx.objectStore("pins").put({ ...pin, owner: { ns: this.ns, dseq } } satisfies Pin);
            if (stays) await unnoteRefused(meta, this.ns, id);
            const { unsent: _u, ...sent } = st;
            putPending(tx, p, this.ns, { ...sent, allocated: { dseq, sha256: o.sha256, pinned: !!pin, state: "undecided" } }, o.seq!);
            admit(r);
            await lg.scanned(o.seq!, "local", { dseq: r.dseq });
            at = o.seq!;
            continue;
          }
          // (a file whose version here can't go, moved or deleted: it still stays, under its name now)
          const held = this.sealing && o.kind === "file" ? await pendingOf(tx, id) : undefined, hst = held && stateOf(held, this.ns);
          const cant = hst && (o.sha256 ? this.cantGo(hst, o.sha256, o.size) : undefined);
          if (!fits(r)) { full = true; break; }
          admit(r);
          if (hst?.stays && op.op === "forget") {
            const { stays: _s, unsent: _u, ...rest } = hst;
            putPending(tx, held!, this.ns, rest, o.seq!);
            await unnoteRefused(meta, this.ns, id);
          } else if (hst?.stays && cant) await this.staysHere(tx, held!, hst, { sha256: o.sha256!, base: hst.unsent?.base, path: o.to ?? o.path, size: o.size }, cant, o.seq!);
          if (op.op === "forget") forgot = true;
          await lg.scanned(o.seq!, "local", { dseq: r.dseq });
        } else if (o.origin !== "server") {
          // (the person's "delete old versions" (e2e PR 5d): the history of the files there, as this device verified it,
          // released by release records; none without the index's references (a plaintext account's ledger is empty))
          // (one that named only some versions: those are this device's own, which name no add; nothing released)
          // (a request asked in another sync namespace (another server generation, after a purge and turning sync on
          // again, or another account): its view is that log's, never this one's, so it releases nothing here)
          if (o.op === "dropVersions" && !o.partial && o.viewNs === this.ns) {
            // (not before the verified index has this device's own ops: none still in the outbox, and the index's cursor
            // past the newest confirmed; the op waits here, scanned on a later run, so its history is the one the person saw)
            const top = ((await req(meta.get(key(this.ns, "confirmedTop")))) as number | undefined) ?? 0;
            if (this.sealing && (t.count > 0 || (((await req(meta.get(cursorKey(this.ns)))) as number | undefined) ?? 0) < top)) { waiting = true; break; }
            const gen = genPrefix(this.ns, ((await req(meta.get(genKey(this.ns)))) as number | undefined) ?? 0);
            // (bounded by what the person saw: the verified index then, this device's own ops before the request, and its
            // files by identity)
            const pairs = await historyUnder(meta, idbStore(tx, gen), gen, o.path, o.keep ?? 0, { view: o.view ?? 0, device: this.w.device, dseqBelow: dseq, ...(o.fids ? { fids: o.fids } : {}) });
            const atCursor = ((await req(meta.get(cursorKey(this.ns)))) as number | undefined) ?? 0;
            // (all its records or none: the op is scanned only once they are all made, so none is made twice)
            const recs: OutboxRecord[] = [];
            for (let i = 0, d = dseq; i < pairs.length; i += REFS.page, d++) {
              const releases = pairs.slice(i, i + REFS.page).map((p) => ({ address: p.address, add: p.add }));
              recs.push({ ns: this.ns, dseq: d, lseq: 0, id: `release:${d}`, op: { dseq: d, t: Date.now(), by: o.by ?? "person", op: RELEASE_OP, path: "/", kind: "folder", releases }, at: atCursor, person: true });
            }
            if (!this.room(t, recs.reduce((n, r) => n + chargeOf(r), 0), recs.length)) { full = true; break; }
            for (const r of recs) admit(r);
            if (recs.length) meta.put(recs[recs.length - 1].dseq, key(this.ns, "releaseOut"));
          }
          await lg.scanned(o.seq!, "none", { reason: "not-synced" });
        }
        at = o.seq!;
      }
      // (then, once this page has read every op logged (caught up, in this transaction), held identities'
      // successors whose records were decided: each the identity's current state, while there is room (C2, the correctness review's
      // schedules 1, 2 and 5).  Only then: every op before it, of the identity and of the folders it is in (a
      // mkdir, a rename, a move, a removal), already has its record, so the successor comes after all of them,
      // with the state and place they left (the correctness review's CORR-E5C-1).  One in Trash (itself, or a folder it is in)
      // waits there: a write would bring it back, and its removal stands (no resurrection, CORR-E5C-2); it goes
      // once restored, or ends as gone if it is deleted for good)
      const succKey = key(this.ns, "successors");
      const succ = ((await req(meta.get(succKey))) as string[] | undefined) ?? [];
      const caughtUp = !full && !waiting && ops.length < OUTBOX.page;
      const left: string[] = [];
      for (const id of succ) {
        if (full || !caughtUp) { left.push(id); continue; }
        const p = await pendingOf(tx, id), st = stateOf(p, this.ns);
        if (!st.successor) continue;
        const e = await (await entriesOf(tx)).byIdent(id);
        const lseq = p.latest?.seq ?? 0;
        const next: NsState = { ...st, held: false, cutoff: Math.max(st.cutoff ?? 0, lseq) };
        delete next.successor;
        delete next.heldSeq;
        delete next.unsent;
        delete next.stays;
        // (its current state gone (a forget or emptying Trash came first): no write made, no identity brought back;
        // the held write's row superseded by the op that took it)
        if (!e || e.kind !== "file" || !e.migrated || !e.sha256 || p.latest?.after === null) {
          if (st.heldSeq !== undefined) await lg.supersede(st.heldSeq, "local", p.latest?.seq);
          if (st.stays) await unnoteRefused(meta, this.ns, id);
          putPending(tx, p, this.ns, next, at);
          continue;
        }
        // (but one another device put in Trash under other bytes, this device's never having gone up, goes: the edit wins)
        if (within(e.path, TRASH) && (!st.successor.out || (await trashedHere(tx, this.ns, this.w.device, e)))) { left.push(id); continue; }
        // (its base: what the held writes were made from; one held before `unsent` was kept: its record's answer)
        const base = st.unsent?.sha256 === e.sha256 ? st.unsent.base : st.successor.base;
        const why = this.cantGo(st, e.sha256, e.size);
        if (why) {
          if (st.heldSeq) await lg.refuse(st.heldSeq, STAYS_CODE[why]);
          await this.staysHere(tx, p, next, { sha256: e.sha256, base, path: e.path, size: e.size }, why, at);
          continue;
        }
        const op: WireOp = { dseq, t: Date.now(), by: p.latest?.by ?? "person", op: "write", path: e.path, kind: "file", fid: e.fid!, sha256: e.sha256, size: e.size ?? 0, ...(base ? { base } : {}), ...(p.latest?.after?.parent ? { parent: p.latest.after.parent } : {}) };
        // (heldSeq always set on a successor: 0 when its held write isn't known (held before task #14): then it owns no
        // row, never its bookkeeping lseq's)
        const r: OutboxRecord = { ns: this.ns, dseq, lseq, id, op, heldSeq: st.heldSeq ?? 0 };
        // (its present bytes pinned for it: the pin on them now, else a new one, owned by this record)
        const cur = await pinOfCurrent(tx, e.fid!, e.sha256);
        r.pin = cur ? cur.seq : lseq;
        if (!fits(r)) { full = true; left.push(id); continue; }
        if (cur) tx.objectStore("pins").put({ ...cur, owner: { ns: this.ns, dseq } } satisfies Pin);
        else await pinPresent(tx, id, lseq, e.path, e.sha256, e.size ?? 0, e.fid!, { ns: this.ns, dseq });
        next.allocated = { dseq, sha256: e.sha256, pinned: true, state: "undecided" };
        admit(r);
        // (the held write's row now this record's: its decisions are that write's)
        if (r.heldSeq) await lg.own(r.heldSeq, r.dseq);
        if (st.stays) await unnoteRefused(meta, this.ns, id);
        putPending(tx, p, this.ns, next, at);
      }
      if (succ.length && left.length !== succ.length) meta.put(left, succKey);
      // (deleted for good, with a folder: what was in it is no longer named)
      if (forgot && ((await req(meta.get(`sync:${this.ns}:refused`))) as Refusal[] | undefined)?.some((r) => r.id !== undefined)) meta.put(await refusalsNow(tx, this.ns), `sync:${this.ns}:refused`);
      // (a page that stopped at a bound says so, until one goes on)
      if (full) t.full = { at: Date.now(), count: t.count, bytes: t.bytes };
      else delete t.full;
      meta.put(at, key(this.ns, "scanned"));
      meta.put(dseq, key(this.ns, "dseq"));
      meta.put(t, key(this.ns, "outbox"));
      await lg.finish();
      cut(5);
      // (waiting at a "delete old versions": no more this run, whatever the page held; the watermark stays before it, so
      // the next run reads it again in order, once what it waits for has come)
      return { made, full, more: !waiting && (full || folderFirst || ops.length === OUTBOX.page) };
    });
    // (a pin released by the scan: its version prunable again, its file due; the cleanup begun)
    afterReleases(this.w);
    return r;
  }

  /**
   * One page of the committed journal's drain (C3, D6's reissue rules), in ONE transaction under the lease, as the
   * outbox has room.  Journal records are taken in rounds over their key order: a record goes once its folder has
   * gone (or is no journal record, or is the root), so parents go before their children.  Each is diffed against the
   * active confirmed index:
   * - present here, absent there: `mkdir`, or `adopt` (which syncs as a create; a data file with its bytes' pin).
   *   Another device may have put a data file there, unseen here: the adopt then does nothing, and if the bytes are
   *   others, this device's go up after it as a write (sync-confirmed.ts adoptedOver, #22868);
   * - present in both, another folder or name: `rename`, its `parent` the folder's identity;
   * - another hash: `write`, its `base` the index's hash if this device's bytes were made from that version (`bases`,
   *   #22836), else the last version they were made from (the server then keeps both); nothing if they weren't edited
   *   here (the index's version is shown).  With an earlier write of it still in the outbox, its `base` is that one's;
   * - in Trash here, not there: `remove` (a folder's after what is in it); out of Trash here, in it there: `restore` (in a first sync `mkdir` or `adopt`:
   *   nothing says the person here took it out);
   * - gone here, present there (`forget`), after every present record has gone.
   * Each record is marked sent with its outbox records made, its pin handed to them.  When nothing is left the
   * journal is done: its key cleared and its prefix to the cleanup list; the scanner, idle until then, goes on from
   * the watermark (C3: the journal drains before anything the scanner makes for ops after W1).
   * `indexed`: whether this device has read the server's log to where it was as it connected; if not, a journal with
   * something in Trash waits for that (`wait`); and one whose bytes a record of the queue took up waits for that page,
   * unless no page is applied now (`applying`): it then goes, at worst for one copy more.
   */
  async drainJournal(indexed = true, applying = true): Promise<{ made: number; full: boolean; more: boolean; wait?: true }> {
    // (no journal (the usual case, and always without the confirmed index): one read, nothing else)
    if ((await inTx(this.w.ws, "meta", "readonly", (tx) => req(tx.objectStore("meta").get(JOURNAL(this.ns))))) === undefined) return { made: 0, full: false, more: false };
    const r = await inTx(this.w.ws, ["outbox", "adoptJournal", "entries", "syncIndex", ...RELEASE_STORES], "readwrite", async (tx) => {
      const meta = tx.objectStore("meta"), out = tx.objectStore("outbox"), j = tx.objectStore("adoptJournal"), ix = tx.objectStore("syncIndex");
      await fence(meta, this.lease);
      await bumpIntents(meta, this.ns);
      const jp = (await req(meta.get(JOURNAL(this.ns)))) as string | undefined;
      if (!jp) return { made: 0, full: false, more: false };
      const posKey = JOURNAL(this.ns) + ":at";
      // (the position is the journal's own: one recorded for another generation (an earlier journal a rebuild
      // replaced) never applies, the correctness review's CORR-PR65-IMPL-1; the installer also clears it with the switch)
      // (`stage`: undefined, the queue made first; then 0 to 3, below.  `q`: how far the queue is done; `todo`:
      // what goes before the next in it, `all`: with what is in it; `back`: which one that was for.
      // `leave`: stage 1 over, but for what must leave a folder of the queue first)
      const fresh = { jp, round: 0, key: "", progress: false, tops: false, stage: undefined as undefined | 0 | 1 | 2 | 3, gone: false, q: "", back: "", todo: [] as [id: string, all: boolean][], leave: false };
      const saved = (await req(meta.get(posKey))) as typeof fresh | undefined;
      // (a drain an earlier build began: its records sent stay so; the rest from the start)
      const pos = saved && saved.jp === jp && "stage" in saved ? saved : fresh;
      const gp = genPrefix(this.ns, ((await req(meta.get(genKey(this.ns)))) as number | undefined) ?? 0);
      let dseq = ((await req(meta.get(key(this.ns, "dseq")))) as number | undefined) ?? 1;
      const t = { ...NONE, ...((await req(meta.get(key(this.ns, "outbox")))) as Totals | undefined) };
      const scanned = (await req(meta.get(key(this.ns, "scanned")))) as number | undefined;
      const page = async () => pos.stage === 2 && pos.todo.length ? (pos.todo.slice(0, JOURNAL_PAGE).map(([id]) => ({ ns: jp, id })) as JRec[]) : (await req(j.getAll(pos.stage === 2 ? IDBKeyRange.bound([jp, "t:q:" + pos.q], [jp, "t:q:" + LAST], true) : IDBKeyRange.bound([jp, pos.key], [jp, "t:"], true), JOURNAL_PAGE))) as (JRec | JQueued)[];
      let recs = await page();
      let made = 0, full = false, wait = false;
      const now = Date.now(), applied = ((await req(meta.get(cursorKey(this.ns)))) as number | undefined) ?? 0;
      const fits = (r: OutboxRecord) => this.room(t, chargeOf(r));
      // (what is under a folder another device put in Trash goes up at the place it had: nothing can be made in Trash, and
      // its `parent` brings the folder back, for what is here may be an edit (#22868))
      const outOfTrash = async (p: string): Promise<string> => {
        const cut = within(p, TRASH) ? p.indexOf("/", TRASH.length + 1) : -1;
        if (cut < 0) return p;
        const was = ((await (await entriesOf(tx)).get(p.slice(0, cut)))?.trashed?.from ?? p.slice(TRASH.length, cut)) + p.slice(cut);
        // (too long there, for the folder was moved before it went: by its folder's name alone, which `parent` places)
        return was.length > MAX_PATH ? p.slice(TRASH.length) : was;
      };
      // (a folder's path, here or in the index: where a record's own path is derived from; its `parent` decides)
      const pathOf = async (fid: string): Promise<string | undefined> => ((await (await entriesOf(tx)).byIdent(fid))?.path) ?? (((await req(ix.get([gp, fid]))) as { path?: string } | undefined)?.path);
      const recOf = async (id: string) => (await req(j.get([jp, id]))) as JRec | undefined;
      const confOf = async (id: string) => (await req(ix.get([gp, id]))) as (Record<string, unknown> & { path?: string; sha256?: string; trashed?: unknown; gone?: true }) | undefined;
      const hadAt = async (p: string) => ((await req(j.get([jp, "t:at:" + placeKey(p)]))) as JPlace | undefined)?.had ?? [];
      /** Whether something still in the queue, before `end`, had the place `p`: what is there now goes up after it, or one
       * of them would have to give way. */
      const waits = async (p: string, end = LAST) => pos.tops && (await hadAt(p)).some(([q]) => q > pos.q && q < end);
      /** Whether what `there` names is in Trash there only inside another folder that isn't in Trash here (`q`: its own place in
       * the queue; a folder that held it and went to Trash here later has one after it). */
      const amiss = async (there: { path?: string; trashed?: unknown } | undefined, p: string, q: string) => {
        if (!there?.path || !within(there.path, TRASH) || there.trashed) return false;
        for (let a = parentOf(p); a !== "/"; a = parentOf(a)) if ((await hadAt(a)).some(([k, f]) => f && k > q)) return false;
        return true;
      };
      /** Whether `jr`, still to go to its place here, is in a folder of the queue on the server: out of that one first, under
       * a name of its own, or it would go to Trash with it.  (What moves with the folder it is in goes with that.) */
      const leaves = async (jr: JRec, live: { path?: string } | undefined) => {
        if (jr.trashed || jr.placed || !live?.path || within(live.path, TRASH)) return false;
        const up = parentOf(live.path);
        if (jr.parent && (await confOf(jr.parent))?.path === up) return false;
        for (let a = up; a !== "/"; a = parentOf(a)) if (await waits(a)) return true;
        return false;
      };
      const fromOf = (jr: JRec) => jr.from ?? "/" + jr.name;
      /** A name of its own at the root: never longer than its path in Trash, so all that is in it fits. */
      const ownName = (jr: JRec) => {
        const [base, ext] = jr.kind === "folder" || splitExt(jr.name)[1].length > 100 ? [jr.name, ""] : splitExt(jr.name), end = ` ${jr.id.slice(0, 5)}${ext}`;
        return "/" + base.slice(0, Math.max(0, MAX_NAME - end.length)).replace(/[\ud800-\udbff]$/, "") + end;
      };
      /** Whether the server has it at its place to go to Trash from: in that very folder, not one that had the name before,
       * which may have gone to Trash with it since (what this device sent is in the index only once its echo has come). */
      const sits = async (there: { path?: string }, place: { to: string; parent?: string }) => {
        if (placeKey(there.path!) !== placeKey(place.to)) return false;
        const up = parentOf(there.path!);
        return !place.parent || up === "/" || ((await req(ix.index("byKey").get([gp, placeKey(up)]))) as { id?: string } | undefined)?.id === place.parent;
      };
      /** Where one goes to Trash from if the folder it was in is there no more: by its name alone, if that is free. */
      const alone = async (jr: JRec) => {
        const [base, ext] = splitExt(jr.name);
        for (const p of ["/" + jr.name, `/${base} (2)${ext}`]) if (p.length <= MAX_NAME && placeKey(p) !== TRASH && !(await (await entriesOf(tx)).get(p)) && !(await hadAt(p)).length) return p;
        return ownName(jr);
      };
      /** The folder that held `p` when `q` went to Trash, on the server: by identity (none: the root), with the steps that
       * put it there again (`steps`), if it is in Trash by itself since.  `wait`: one still to be sent first.  `none`: not there now,
       * or in Trash there, where another device put it: it isn't brought back for this. */
      type Step = { rec: JRec; to: string; parent?: string; now: Partial<JRec> };
      const folderOf = async (p: string, q: string, steps: Step[]): Promise<{ id?: string; wait?: string; none?: true }> => {
        const up = parentOf(p);
        if (up === "/") return {};
        const ev = await entriesOf(tx);
        let best: [q: string, folder: string, at: string] | undefined;
        for (let a = up; a !== "/"; a = parentOf(a)) for (const [k, f] of await hadAt(a)) if (f && k > q && (!best || k < best[0])) best = [k, f, a];
        const t = best && (await recOf(best[1]));
        if (best && t && !t.sent && t.made) {
          const rest = up.slice(best[2].length), top = await ev.byIdent(t.id), f = rest ? top && (await ev.get(top.path + rest)) : top;
          const there = await confOf(t.id), fr = rest && f?.ident ? await recOf(f.ident) : undefined;
          // (that one made again where another in the queue was, say: it had to wait for that)
          if (f?.kind === "folder" && f.ident && fr && !fr.sent && !fr.gone) return { wait: f.ident };
          if (f?.kind === "folder" && f.ident && (!rest || fr?.sent !== undefined) && (t.mine || t.used || t.placed || !there?.path || !within(there.path, TRASH))) {
            if (t.placed || steps.some((s) => s.rec.id === t.id)) return { id: f.ident };
            const c = await folderOf(best[2], best[0], steps);
            if (c.wait) return c;
            if (!c.none) {
              steps.push({ rec: t, to: fromOf(t), ...(c.id ? { parent: c.id } : {}), now: { placed: true } });
              return { id: f.ident };
            }
          }
        }
        const here = await ev.get(up);
        if (here?.kind !== "folder" || !here.ident) return { none: true };
        const rec = await recOf(here.ident), there = await confOf(here.ident);
        if (rec && !rec.sent && !rec.gone) return { wait: here.ident };
        if (there ? there.gone || within(there.path!, TRASH) : !rec?.sent) return { none: true };
        return { id: here.ident };
      };
      // (the queue, first; a journal of one page goes on at once, so its first records go up now)
      if (pos.stage === undefined) {
        for (const r of recs) {
          pos.key = r.id;
          const jr = r as JRec;
          if (jr.id.startsWith("e:") || jr.sent || jr.gone) continue;
          // (a file whose bytes never came here goes only by what the server has of it)
          if (!indexed && jr.kind === "file" && jr.bases?.length === 0) return { made: 0, full: false, more: true, wait: true as const };
          if (!jr.trashed) continue;
          // (what is in Trash goes by where the server has things: nothing goes before that is known)
          if (!indexed) return { made: 0, full: false, more: true, wait: true as const };
          pos.tops = true;
          // (by when each went; at the same moment what was deeper first)
          const from = fromOf(jr), at = (await (await entriesOf(tx)).byIdent(jr.id))?.trashed?.at;
          const q = `${String(Math.max(0, Math.floor(at || 0))).padStart(16, "0")}:${String(999 - from.split("/").length)}:${jr.id}`;
          j.put({ ...jr, q });
          j.put({ ns: jp, id: "t:q:" + q, of: jr.id } satisfies JQueued);
          const there = await confOf(jr.id);
          const places = [from, ...(there?.path && !there.gone && !within(there.path, TRASH) && placeKey(there.path) !== placeKey(from) ? [there.path] : [])];
          for (const [i, p] of places.entries()) {
            const had: JPlace["had"] = [...(await hadAt(p)), [q, i === 0 && jr.kind === "folder" ? jr.id : ""]];
            j.put({ ns: jp, id: "t:at:" + placeKey(p), had: had.sort((a, b) => (a[0] < b[0] ? -1 : 1)).slice(-PLACE_HAD) } satisfies JPlace);
          }
        }
        if (recs.length === JOURNAL_PAGE) {
          meta.put(pos, posKey);
          return { made: 0, full: false, more: true };
        }
        // (read again, from the first)
        Object.assign(pos, { stage: 0, key: "" });
        recs = await page();
      }
      const todo = pos.stage === 2 && pos.todo.length > 0, stage = todo ? 1 : (pos.stage ?? 0);
      const inside = async (id: string) => ((await req(j.index("byParent").getAll([jp, id]))) as JRec[]).map((x): [string, boolean] => [x.id, true]);
      let back = false;
      for (const r of recs) {
        // (its place in `todo` left once it is done, or can't be; what is in it after it)
        const beforeTodo = todo ? [...pos.todo] : [], one = todo ? pos.todo.shift() : undefined;
        if (one?.[1]) pos.todo.push(...(await inside(one[0])));
        const before = pos.key, beforeQ = pos.q, q = stage === 2 ? r.id.slice(4) : "";
        if (!todo && stage !== 2) pos.key = r.id;
        if (r.id.startsWith("e:")) continue;
        // (as it is now: what went before it in this page may have noted something on it)
        const jr: JRec | undefined = pos.tops ? await recOf(stage === 2 ? (r as JQueued).of : r.id) : (r as JRec);
        if (!jr || jr.sent) {
          if (stage === 2) pos.q = q;
          continue;
        }
        // (stages, each but 2 of its own rounds.  0: what is in place.  1: the folders in Trash, each at a name of its own,
        // with all that is in them, so the server has those files too (#22984).  2: what is in Trash by itself, in the order it
        // went there: put where it was, in the folder it was in, and to Trash from there.  That is where a restore puts it back,
        // on every device.  What has such a place now goes after it, and keeps its name: in stage 1 again if a folder in the
        // queue needs it first, else in 3.  Then what is gone)
        const top = jr.trashed && jr.kind === "folder" && !jr.gone;
        if (!!jr.gone !== pos.gone) continue;
        if (stage !== 2 && jr.trashed && !jr.gone && !(top && stage === 1 && !jr.made)) continue;
        // (its bytes went up by a record of the queue, whose page is being applied: once it is, read again from just before it)
        if (applying && jr.echo !== undefined && jr.echo > applied) { wait = true; pos.key = before; pos.q = beforeQ; pos.todo = beforeTodo; break; }
        const conf = await confOf(jr.id);
        const live = conf && !conf.gone ? conf : undefined;
        const ops: WireOp[] = [];
        /** what the record becomes, if not sent; the folders put where they were for it; whether it only asks for its place there */
        let next: Partial<JRec> | undefined, asks = false, out1 = false, unsaid = false;
        const steps: Step[] = [];
        /** where it goes to Trash from, and that folder */
        let place: { to: string; parent?: string; none?: true } = { to: fromOf(jr) };
        if (stage === 2) {
          // (`back`: what this one waited for last; nothing twice)
          const wait = top && jr.held && !pos.back.startsWith(q);
          // (by itself, then)
          out1 = !jr.mine && (await amiss(live, fromOf(jr), q));
          const c = wait || jr.placed || (live && within(live.path!, TRASH) && !jr.used && !jr.mine && !out1) ? {} : await folderOf(fromOf(jr), q, steps);
          if (wait || (c.wait && pos.back !== `${q}:${c.wait}`)) {
            // (first what waits in it, or the folder it goes in, after those that one is in)
            if (wait) pos.todo = await inside(jr.id);
            else for (let f = await recOf(c.wait!); f && !f.sent && !f.trashed && pos.todo.length < MAX_DEPTH; f = await recOf(f.parent)) pos.todo.unshift([f.id, false]);
            pos.back = wait ? q : `${q}:${c.wait}`;
            back = true;
            break;
          }
          if (c.none || c.wait) {
            steps.length = 0;
            place = { to: await alone(jr), none: true };
          } else if (c.id) place.parent = c.id;
          pos.q = q;
        }
        const ident: Partial<WireOp> = jr.kind === "file" || jr.kind === "folder" ? { fid: jr.id } : { ref: jr.id };
        const mk = (op: string, path: string, more: Partial<WireOp> = {}): WireOp => ({ dseq: 0, t: now, by: "person", op, path, kind: jr.kind, ...ident, ...more });
        let under: string | undefined;
        if (jr.gone) {
          if (live) ops.push(mk("forget", live.path!, this.sealing && jr.view !== undefined ? { view: jr.view } : {}));
        } else if (top && stage === 1) {
          // (there already at that name: from a drain a rebuild cut short)
          const own = ownName(jr);
          // (or in Trash there inside another folder, which isn't in Trash here: out of it, or it would come back with that one)
          const out = await amiss(live, fromOf(jr), jr.q!);
          next = { made: true, ...(!live || out || placeKey(live.path!) === placeKey(own) ? { mine: true as const } : {}) };
          if (!live) ops.push(mk("mkdir", own));
          else if (out) ops.push(mk("rename", live.path!, { to: own }));
        } else if (top) {
          // (one in Trash there too, with nothing sent under it, stays as it is)
          if (jr.mine || jr.used || jr.placed || out1 || !live || !within(live.path!, TRASH)) {
            const at = live && !within(live.path!, TRASH) ? live.path! : place.to, stays = place.none && !jr.mine && !out1;
            if (!jr.placed && !(live && (await sits(live, place))) && !stays) ops.push(mk("rename", at, { to: place.to, ...(place.parent ? { parent: place.parent } : {}) }));
            ops.push(mk("remove", stays ? at : place.to, { to: TRASH + "/" + jr.name }));
          }
        } else if (pos.leave && stage === 1 && !todo && (await leaves(jr, live))) {
          next = { placed: true };
          ops.push(mk("rename", live!.path!, { to: ownName(jr) }));
        } else {
          // (its folder first: a parent still unsent in this journal waits for the next round)
          if (jr.parent) {
            const pj = (await req(j.get([jp, jr.parent]))) as (JRec & { skipped?: true }) | undefined;
            // (under one that is gone: not sent.  Nor once the `remove` of a folder in Trash is sent (by an earlier build's
            // drain, before what is in it): nothing may bring it back)
            if (pj && (pj.gone || pj.skipped || (pj.trashed && pj.sent))) {
              // (but a file still here, out of Trash, though its folder was deleted for good: its text isn't up yet
              // (sync-view.ts left it for that).  It goes at the root)
              if (jr.kind === "file" && !(pj.trashed && !pj.gone)) {
                const e = await (await entriesOf(tx)).byIdent(jr.id);
                if (e && !within(e.path, TRASH)) {
                  j.put({ ...jr, parent: "" });
                  pos.progress = true;
                  continue;
                }
              }
              j.put({ ...jr, sent: true, skipped: true });
              pos.progress = true;
              continue;
            }
            if (pj && !pj.sent && !pj.made) continue;
            under = pj?.trashed ? pj.id : pj?.under;
          }
          const folder = jr.parent ? ((await pathOf(jr.parent)) ?? "/") : "/";
          const placed = (folder === "/" ? "" : folder) + "/" + jr.name;
          const parent = jr.parent ? { parent: jr.parent } : {};
          const content = jr.kind === "file" ? { ...(jr.sha256 ? { sha256: jr.sha256 } : {}), ...(jr.size !== undefined ? { size: jr.size } : {}) } : {};
          const trashTo = TRASH + "/" + jr.name;
          // (something in the queue had its place: after it.  In a folder in Trash, the place it had there)
          if (pos.tops && !jr.trashed) {
            const f = under === undefined ? undefined : await recOf(under), was = f && (await pathOf(f.id));
            const inPlace = live && !(jr.placed && !f) && placeKey(live.path!) === placeKey(f ? `${(await confOf(jr.parent))?.path}/${jr.name}` : placed);
            if (!inPlace && (!f || was) && (await waits(f ? fromOf(f) + placed.slice(was!.length) : await outOfTrash(placed), f?.q))) {
              if (f && !f.held) j.put({ ...f, held: true });
              continue;
            }
          }
          // (a file whose earlier write is still in the outbox (the server hadn't decided it when the rebuild began): that
          // write goes up first, so this one is made on it, not on the index's version: #22836)
          const before = jr.kind === "file" ? ((await req(out.index("byIdent").getAll([this.ns, jr.id]))) as OutboxRecord[]).filter((r) => r.op.sha256 && (r.op.op === "create" || r.op.op === "write" || r.op.op === "adopt")).sort((a, b) => b.dseq - a.dseq)[0]?.op : undefined;
          // (a first sync can't say its person took anything out of Trash, only that it is here: what another device put there
          // since goes up as if unknown, which leaves it there but for other bytes (sync-confirmed.ts adoptedOver))
          unsaid = live !== undefined && !jr.trashed && jp === adoptPrefix(this.ns) && within(live.path!, TRASH);
          if (!live && before) {
            const at = jr.trashed ? place.to : await outOfTrash(placed), into = jr.trashed ? (place.parent ? { parent: place.parent } : {}) : parent;
            if (before.path !== at) ops.push(mk("rename", before.path, { to: at, ...into }));
            if (jr.sha256 !== before.sha256) ops.push(mk("write", at, { ...(jr.trashed ? {} : parent), ...content, base: before.sha256 }));
            if (jr.trashed) ops.push(mk("remove", at, { to: trashTo }));
          } else if (!live || unsaid) {
            const at = jr.trashed ? place.to : await outOfTrash(placed), into = jr.trashed ? (place.parent ? { parent: place.parent } : {}) : parent;
            ops.push(mk(jr.kind === "folder" ? "mkdir" : "adopt", at, { ...into, ...content }));
            if (jr.trashed) ops.push(mk("remove", at, { to: trashTo }));
          } else {
            const inTrash = !!live.trashed;
            if (under !== undefined) {
              // (in a folder in Trash here: there by its folder's place in the index, not by its place here, in Trash)
              const f = ((await req(ix.get([gp, jr.parent]))) as { path?: string } | undefined)?.path;
              if (!within(live.path!, TRASH) && (f === undefined || live.path!.normalize("NFC") !== `${f}/${jr.name}`.normalize("NFC"))) ops.push(mk("rename", live.path!, { to: await outOfTrash(placed), ...parent }));
            } else if (!jr.trashed && inTrash) ops.push(mk("restore", live.path!, { to: placed, ...parent }));
            // (one that left a folder of the queue is at a name of its own, whatever the index has yet)
            else if (!jr.trashed && (jr.placed || live.path!.normalize("NFC") !== placed.normalize("NFC"))) {
              // (in a folder that went to Trash: that one comes back for an edit, and the file has its name there, not in Trash)
              const edited = jr.kind === "file" && (!!before || (!!jr.sha256 && jr.sha256 !== live.sha256 && jr.bases?.length !== 0 && !!jr.bases));
              ops.push(mk("rename", jr.placed ? ownName(jr) : live.path!, { to: edited ? await outOfTrash(placed) : placed, ...parent }));
            }
            if (jr.kind === "file" && jr.sha256 && jr.sha256 !== (before ?? live).sha256 && jr.bases?.length !== 0 && !((jr.trashed || under !== undefined) && !jr.bases)) {
              // (one in Trash here whose bytes aren't known to be an edit isn't brought out for them; never its own bytes,
              // which a rebuild after an earlier one's drain names too: "the same again" isn't sent)
              const base = before?.sha256 ?? (live.sha256 && jr.bases?.includes(live.sha256) ? live.sha256 : jr.bases?.filter((b) => b !== jr.sha256).at(-1));
              ops.push(mk("write", jr.trashed || under !== undefined ? live.path! : placed, { ...parent, ...content, ...(base ? { base } : {}) }));
            }
            // (after its write, which would bring it back out)
            // (nor one in Trash there in a folder, but for what was sent of it)
            if (jr.trashed && !inTrash && (ops.length || out1 || !within(live.path!, TRASH))) {
              const moved = out1 || (!within(live.path!, TRASH) && !place.none && !(await sits(live, place)));
              if (moved) ops.push(mk("rename", live.path!, { to: place.to, ...(place.parent ? { parent: place.parent } : {}) }));
              ops.push(mk("remove", moved ? place.to : live.path!, { to: trashTo }));
            }
          }
        }
        // (a version that can't go: what else there is to say of its file does, and it stays here)
        const with1 = jr.kind === "file" && jr.sha256 ? ops.findIndex((o) => o.op === "adopt" || o.op === "write") : -1;
        const cant = with1 < 0 ? undefined : this.cantGo(stateOf(await pendingOf(tx, jr.id), this.ns), jr.sha256!, jr.size), unsentOp = cant && ops[with1];
        if (unsentOp) unsentOp.op === "adopt" ? (ops.length = 0) : ops.splice(with1, 1);
        // (nor is a version sent whose bytes aren't here, listed from the server and never downloaded: no other device could
        // open it.  It stays listed, as not here (sync-fetch.ts AWAY), until a device that has it sends it; where another put it
        // in Trash since, it goes there with the echo of an op that does nothing)
        else if (with1 >= 0 && (await notHere(tx, jr, jp))) {
          if (ops[with1].op === "write") ops.splice(with1, 1);
          else if (live) ops.splice(0, ops.length, mk("rename", live.path!, { to: live.path! }));
          else ops.length = 0;
        }
        // (something new in a folder in Trash here.  Those it is in that are in Trash by themselves there: each into its own
        // first, or it would come back alone, and stay.  And the one in Trash here, if it is inside another in Trash there, or in
        // the very one that goes in it: out of it, or that one would come back, or couldn't go)
        if (under !== undefined && ops.length && !(unsaid && ops.length === 1)) {
          const f = (await recOf(under))!, was = await pathOf(f.id), top = await confOf(f.id);
          for (let g = await recOf(jr.parent); was && g && g.id !== f.id; g = await recOf(g.parent)) {
            const here = (await (await entriesOf(tx)).byIdent(g.id))?.path, there = await confOf(g.id);
            if (here && there?.trashed && !g.placed) steps.unshift({ rec: g, to: fromOf(f) + here.slice(was.length), parent: g.parent, now: { placed: true } });
          }
          if (top?.path && !f.mine && (within(top.path, TRASH) ? !top.trashed : live && within(top.path, live.path!))) steps.unshift({ rec: f, to: ownName(f), now: { mine: true } });
        }
        // (in Trash on both sides, but elsewhere there, and nothing to send: another device put it there by itself, say.  This
        // device takes the server's place for it with the echo of its next op, so it asks with one that does nothing there, whatever it is by then)
        if (!ops.length && !next && live && (jr.trashed || under !== undefined) && within(live.path!, TRASH)) {
          const f = under === undefined ? undefined : ((await req(ix.get([gp, jr.parent]))) as { path?: string } | undefined)?.path;
          const here = under === undefined ? (await (await entriesOf(tx)).byIdent(jr.id))?.path : f === undefined ? undefined : `${f}/${jr.name}`;
          if (here !== undefined && placeKey(here) !== placeKey(live.path!)) {
            ops.push(mk("rename", live.path!, { to: live.path! }));
            asks = true;
          }
        }
        // (all of its records fit, or none of them now: the page stops, the record waits for room)
        const first = ops.length ? steps.map((s) => ({ ...mk("rename", s.to, { to: s.to, ...(s.parent ? { parent: s.parent } : {}) }), kind: "folder" as const, ref: undefined, fid: s.rec.id })) : [];
        const made1: OutboxRecord[] = [...first.map(({ ref: _r, ...op }) => op as WireOp), ...ops].map((op, i) => ({ ns: this.ns, dseq: dseq + i, lseq: 0, id: first[i]?.fid ?? jr.id, op: { ...op, dseq: dseq + i } }));
        let room = true;
        const tt = { ...t };
        for (const r of made1) {
          if (!this.room(tt, chargeOf(r))) { room = false; break; }
          tt.count++;
          tt.charged += chargeOf(r);
        }
        // (no room: read again from just before it once records are decided)
        if (!room) { full = true; pos.key = before; pos.q = beforeQ; pos.todo = beforeTodo; break; }
        if (cant && unsentOp) {
          for (const x of (await req(tx.objectStore("pins").getAll(IDBKeyRange.bound([jr.id, -Infinity], [jr.id, Infinity])))) as Pin[]) if (x.owner?.ns === jp) await release(tx, { ...x, owner: undefined });
          const pd = await pendingOf(tx, jr.id);
          await this.staysHere(tx, pd, stateOf(pd, this.ns), { sha256: jr.sha256!, base: unsentOp.base, path: (await (await entriesOf(tx)).byIdent(jr.id))?.path ?? unsentOp.path, size: jr.size }, cant, scanned);
        }
        for (const r of made1) {
          // (a data file's bytes: its pin (the journal's, from retire), else its present bytes' if they are the record's)
          if ((r.op.op === "adopt" || r.op.op === "write") && r.op.sha256) {
            const owned = ((await req(tx.objectStore("pins").getAll(IDBKeyRange.bound([jr.id, -Infinity], [jr.id, Infinity])))) as Pin[]).find((x) => x.owner?.ns === jp && x.sha256 === r.op.sha256);
            const pin = owned ?? (await pinOfCurrent(tx, jr.id, r.op.sha256));
            if (pin) {
              r.pin = pin.seq;
              tx.objectStore("pins").put({ ...pin, owner: { ns: this.ns, dseq: r.dseq } } satisfies Pin);
            } else {
              const e = await (await entriesOf(tx)).byIdent(jr.id);
              if (e?.kind === "file" && e.migrated && e.sha256 === r.op.sha256 && !e.remote) {
                const np = await pinPresent(tx, jr.id, scanned ?? 0, e.path, e.sha256, e.size ?? 0, jr.id, { ns: this.ns, dseq: r.dseq });
                r.pin = np.seq;
              }
            }
            const pd = await pendingOf(tx, jr.id), { unsent: _u, fromTrash: _f, stays, ...st } = stateOf(pd, this.ns);
            if (stays) await unnoteRefused(meta, this.ns, jr.id);
            putPending(tx, pd, this.ns, { ...st, ...(under !== undefined && r.op.op === "adopt" ? { fromTrash: true as const } : {}), allocated: { dseq: r.dseq, sha256: r.op.sha256, pinned: r.pin !== undefined, state: "undecided" } }, scanned);
          }
          out.add(r);
          t.count++;
          t.bytes += recordBytes(r);
          t.charged += chargeOf(r);
          made++;
        }
        dseq += made1.length;
        j.put({ ...jr, ...(next ?? { sent: true as const }), ...(under !== undefined ? { under } : {}) });
        const uses = async (id: string) => {
          const t = (await req(j.get([jp, id]))) as JRec | undefined;
          if (t && !t.used) j.put({ ...t, used: true });
        };
        if (under !== undefined && made1.length && !asks) await uses(under);
        if (first.length) for (const s of steps) j.put({ ...((await recOf(s.rec.id)) ?? s.rec), ...s.now });
        pos.progress = true;
      }
      let more = true;
      if (wait) { /* (this page again) */ } else if (back || todo) pos.progress = false;
      else if (!full && recs.length < JOURNAL_PAGE) {
        // (the end of a round: another, while the last one made progress; then the next stage; then what is gone; then done)
        if (stage === 2) Object.assign(pos, { stage: 3, round: 0, key: "", progress: false, q: LAST });
        else if (pos.progress) Object.assign(pos, { round: pos.round + 1, key: "", progress: false });
        else if (stage === 1 && !pos.leave) Object.assign(pos, { leave: true, round: 0, key: "" });
        else if (pos.tops && !pos.gone && stage < 3) Object.assign(pos, { stage: stage + 1, round: 0, key: "" });
        else if (!pos.gone) Object.assign(pos, { gone: true, round: 0, key: "", progress: false });
        else {
          // (drained: what is left unsent (under a folder that never went: the server refuses it, or a cycle) is
          // dropped with the journal; the journal's prefix to the cleanup list; the scanner goes on)
          meta.delete(JOURNAL(this.ns));
          meta.delete(posKey);
          if (jp === adoptPrefix(this.ns)) meta.delete(MADE_FROM);
          const clean = ((await req(meta.get(`sync:${this.ns}:clean`))) as string[] | undefined) ?? [];
          meta.put([...clean, "j:" + jp], `sync:${this.ns}:clean`);
          more = false;
        }
      }
      if (more) meta.put(pos, posKey);
      if (full) t.full = { at: Date.now(), count: t.count, bytes: t.bytes };
      meta.put(dseq, key(this.ns, "dseq"));
      meta.put(t, key(this.ns, "outbox"));
      return { made, full, more, ...(wait ? { wait: true as const } : {}) };
    });
    return r;
  }

  /** Whether `n` more records, charged `bytes`, keep the outbox in its bounds.  (Sealed: with what sendAgain may add to each
   * record: `resent`, once, and a digit in its two dseqs, one at most, since fewer were before it than its number) */
  private room(t: Totals, bytes: number, n = 1): boolean {
    return t.count + n <= OUTBOX.maxRecords && t.charged + bytes + (this.sealing ? AGAIN_BYTES * (t.count + n) : 0) <= OUTBOX.maxBytes;
  }

  /** Why `sha`, a version of a file, isn't sent, if it isn't: too large, or it was found before not to go. */
  private cantGo(st: NsState, sha: string, size: number | undefined): Unsent | undefined {
    return this.over(size ?? 0) !== undefined ? "large" : st.stays?.sha256 === sha ? st.stays.why : undefined;
  }
  /** File `p`'s version `f` stays here (`base`: the version the server knows that it was made from), and the person is told. */
  private async staysHere(tx: IDBTransaction, p: Pending, st: NsState, f: { sha256: string; base?: string; path: string; size?: number }, why: Unsent, scanned: number | undefined) {
    putPending(tx, p, this.ns, { ...st, unsent: { sha256: f.sha256, ...(f.base !== undefined ? { base: f.base } : {}) }, stays: { sha256: f.sha256, why } }, scanned);
    const limit = this.over(f.size ?? 0);
    await noteRefused(tx.objectStore("meta"), this.ns, [{ dseq: 0, id: p.id, code: STAYS_CODE[why], path: f.path, at: Date.now(), ...(limit !== undefined ? { limit } : {}) }]);
  }

  /** Pages scanned until nothing is left past the watermark or the outbox is full. */
  async scan(): Promise<{ made: number; full: boolean }> {
    let made = 0;
    for (;;) {
      const r = await this.scanPage();
      made += r.made;
      if (r.full) return { made, full: true };
      if (!r.more) return { made, full: false };
    }
  }

  /** The records to send, in dseq order, from `from` (at most `n`), read under the lease: what is sent, and
   * resent unchanged after a reconnect (the server answers a resent one with its stored decision).  The lease
   * goes with them: the sender sends them only on its own connection, made under that lease (step 3). */
  async records(from = 1, n = 500): Promise<OutboxRecord[]> {
    return inTx(this.w.ws, ["meta", "outbox"], "readonly", async (tx) => {
      await fence(tx.objectStore("meta"), this.lease);
      return (await req(tx.objectStore("outbox").getAll(IDBKeyRange.bound([this.ns, from], [this.ns, Infinity]), n))) as OutboxRecord[];
    });
  }

  /** An `ack`'s per-op decisions, under the lease, in one transaction: accepted (`seq`), the record kept until
   * it is confirmed (its pin with it), its identity's newest accepted noted (`acceptedTip`, by dseq); refused
   * (`code`), the record removed at once and its pin released.  Either decides a held identity's record: its
   * successor (its current state, based on that answer) is then scheduled for the scan.  A dseq with no record
   * (decided before) is passed over.  `unsent`: the refused records whose file's bytes couldn't be sent, and why;
   * returns what becomes of them: the version is still the file's newest here, and so "stays" (NsState.stays), or a "newer"
   * one is to go up.  `again`: the refused records to go once more, in their place ("again" of those that do).  What the
   * person has to know is noted in the same transaction (`at`, the time). */
  async acked(results: ({ dseq: number; seq: number; env_sha256?: string } | { dseq: number; code: string } | { dseq: number; undecided: true })[], unsent: ReadonlyMap<number, Unsent> = new Map(), again: ReadonlySet<number> = new Set(), at = Date.now()): Promise<Map<number, "stays" | "newer" | "again">> {
    const stay = new Map<number, "stays" | "newer" | "again">(), notes: Omit<Refusal, "n">[] = [];
    await inTx(this.w.ws, ["outbox", "syncIndex", "syncLedger", ...RELEASE_STORES], "readwrite", async (tx) => {
      const out = tx.objectStore("outbox"), meta = tx.objectStore("meta");
      await fence(meta, this.lease);
      await bumpIntents(meta, this.ns);
      const t = { ...NONE, ...((await req(meta.get(key(this.ns, "outbox")))) as Totals | undefined) };
      const scanned = (await req(meta.get(key(this.ns, "scanned")))) as number | undefined;
      const lg = new LedgerTx(tx, this.ns);
      let refused = false, cuts = 100, undecidedFrom: number | undefined, resend: number | undefined;
      let prev = (await req(meta.get(key(this.ns, "sealedPrev")))) as SealedPrev | undefined;
      for (const d of results) {
        OUTBOX.cut?.(cuts++);
        // (a sealed op the server didn't decide (after a refusal in its message): its sealed form, and every later one's,
        // which chain after it, are dropped, to be sealed again after the newest accepted; the record stays)
        if ("undecided" in d) {
          if (!Number.isSafeInteger(d.dseq) || d.dseq < 1 || d.undecided !== true) throw new Error("sync: an undecided answer that isn't one");
          undecidedFrom = Math.min(undecidedFrom ?? d.dseq, d.dseq);
          continue;
        }
        // (what the server says, checked at the boundary: a dseq and a seq are positive safe integers, a code a
        // short string; anything else refused whole, nothing changed)
        if (!Number.isSafeInteger(d.dseq) || d.dseq < 1) throw new Error("sync: an ack for a dseq that isn't a positive safe integer");
        if ("seq" in d ? !Number.isSafeInteger(d.seq) || d.seq < 0 : typeof (d as { code: unknown }).code !== "string" || (d as { code: string }).code.length > 64) throw new Error("sync: an ack whose decision isn't a non-negative safe integer seq (sixteen digits at most) or a short code");
        const r = (await req(out.get([this.ns, d.dseq]))) as OutboxRecord | undefined;
        if (!r) continue;
        const sealed = (await req(meta.get(sealedKey(this.ns, d.dseq)))) as Sealed | undefined;
        if ("seq" in d) {
          // (a sealed record's ack names the envelope the log holds: it must be the one kept here, which becomes the chain's
          // last link in this transaction, with the acceptance)
          if (sealed) {
            if (d.env_sha256 !== sealed.envHash) throw new SealedMismatch(d.dseq);
            if (!prev || prev.dseq < d.dseq) meta.put((prev = { dseq: d.dseq, hash: sealed.envHash }), key(this.ns, "sealedPrev"));
          } else if (d.env_sha256 !== undefined) throw new SealedMismatch(d.dseq);
          if (r.accepted === undefined) {
            // (the record as it is now held, its seq with it: the totals count what it holds)
            const next = { ...r, accepted: d.seq };
            out.put(next);
            t.bytes += recordBytes(next) - recordBytes(r);
            if (!isRelease(r) && !isDocKey(r)) await this.decided(tx, r, "accepted", scanned);
            const own = ownedSeq(r);
            if (own !== undefined) await lg.decide(own, r.dseq, "accepted");
          }
        } else if (again.has(d.dseq) && !r.resent && r.accepted === undefined && !results.some((x) => x.dseq > d.dseq && !("undecided" in x))) {
          // (it stays, and what is sealed is sealed again from it on)
          resend = d.dseq;
          undecidedFrom = Math.min(undecidedFrom ?? Infinity, d.dseq);
          stay.set(d.dseq, "again");
          refused = true;
        } else {
          out.delete([this.ns, d.dseq]);
          // (what was sealed after it names its envelope, which the log will never have: sealed again)
          if (sealed) {
            meta.delete(sealedKey(this.ns, d.dseq));
            undecidedFrom = Math.min(undecidedFrom ?? Infinity, d.dseq + 1);
          }
          t.count--;
          t.bytes -= recordBytes(r);
          t.charged -= chargeOf(r);
          // (a release refused (e2e PR 5d): another device released an add first, or the log isn't what this device
          // verified. No rebuild: the next read of the log to its end decides which (sync-client.ts releaseCheck))
          const code = d.code.slice(0, 64);
          if (isRelease(r) || isDocKey(r)) notes.push({ dseq: r.dseq, code, path: r.op.path, at });
          if (isRelease(r)) {
            const list = ((await req(meta.get(key(this.ns, "releaseRefused")))) as ReleaseRefused[] | undefined) ?? [];
            meta.put([...list, { pairs: r.op.releases ?? [], retried: !!r.retry, person: !!r.person, at: r.at ?? 0 } satisfies ReleaseRefused], key(this.ns, "releaseRefused"));
            if (((await req(meta.get(key(this.ns, "releaseOut")))) as number | undefined) === r.dseq) meta.delete(key(this.ns, "releaseOut"));
            continue;
          }
          // (a declaration refused: its declare told (sync-client.ts), nothing to rebuild; the provider mints again)
          if (isDocKey(r)) continue;
          // (sealed: a file's version the server refused, whatever for, stays here as the file, never put back to the version
          // before it without a word)
          const why = unsent.get(r.dseq) ?? (this.sealing && r.op.kind === "file" && r.op.sha256 !== undefined && ["create", "write", "adopt"].includes(r.op.op) ? "refused" : undefined);
          const left = await this.decided(tx, r, "refused", scanned, why, t);
          if (left && left !== "gone") stay.set(r.dseq, left);
          // (an earlier version's bytes, a newer one going up, or a file since deleted for good: nothing for the person to do)
          if (left !== "newer" && left !== "gone") {
            const limit = why === "large" ? this.over(r.op.size ?? 0) : undefined;
            notes.push({ dseq: r.dseq, path: r.op.path, at, ...(left === "stays" ? { id: r.id } : {}), code: why && why !== "refused" ? STAYS_CODE[why] : code, ...(limit !== undefined ? { limit } : {}) });
          }
          const own = ownedSeq(r);
          if (own !== undefined) await lg.decide(own, r.dseq, "refused", { code });
          refused = true;
        }
      }
      // (a refusal's obligation, the rebuild (design/sync-client.md D6, D7), recorded in the transaction that removes
      // the record: a crash leaves both or neither.  A stronger reason already recorded (invalid, diverged) stays)
      if (refused) await obligate(meta, this.ns, "refused");
      if (notes.length) await noteRefused(meta, this.ns, notes);
      if (undecidedFrom !== undefined) await this.unseal(tx, undecidedFrom);
      if (resend !== undefined) await this.sendAgain(tx, lg, resend, scanned, t);
      OUTBOX.cut?.(cuts);
      meta.put(t, key(this.ns, "outbox"));
      await lg.finish();
    });
    afterReleases(this.w);
    return stay;
  }

  /** Records confirmed (their echo in an `index`, or the confirmed index past their seq: C3), removed under the
   * lease, in one transaction, their pins released, whether their ack came first or not (an echo first decides a
   * held identity's record as accepted). */
  async confirmed(dseqs: number[], echoed: Map<number, string> = new Map(), seqs: Map<number, number> = new Map()): Promise<void> {
    await inTx(this.w.ws, ["outbox", "adoptJournal", "syncIndex", "syncLedger", ...RELEASE_STORES], "readwrite", async (tx) => {
      const out = tx.objectStore("outbox"), meta = tx.objectStore("meta");
      await fence(meta, this.lease);
      await bumpIntents(meta, this.ns);
      let jp: string | null | undefined;
      let prev = (await req(meta.get(key(this.ns, "sealedPrev")))) as SealedPrev | undefined;
      const t = { ...NONE, ...((await req(meta.get(key(this.ns, "outbox")))) as Totals | undefined) };
      const scanned = (await req(meta.get(key(this.ns, "scanned")))) as number | undefined;
      const lg = new LedgerTx(tx, this.ns);
      // (the newest seq of this device's confirmed records: a "delete old versions" waits until the index has it, e2e PR 5d)
      let top = ((await req(meta.get(key(this.ns, "confirmedTop")))) as number | undefined) ?? 0;
      for (const dseq of dseqs) {
        const r = (await req(out.get([this.ns, dseq]))) as OutboxRecord | undefined;
        if (!r) continue;
        top = Math.max(top, r.accepted ?? seqs.get(dseq) ?? 0);
        // (a sealed record confirmed: its echo must be the envelope kept for it (or its ack already said so), and that
        // envelope becomes the chain's last link here, before its sealed form goes: an echo that comes before a lost
        // ack's resend still advances the chain, so the next envelope is sealed after this one)
        const sealed = (await req(meta.get(sealedKey(this.ns, dseq)))) as Sealed | undefined;
        if (sealed) {
          const served = echoed.get(dseq);
          if (served !== undefined ? served !== sealed.envHash : r.accepted === undefined) throw new SealedMismatch(dseq);
          if (!prev || prev.dseq < dseq) meta.put((prev = { dseq, hash: sealed.envHash }), key(this.ns, "sealedPrev"));
          meta.delete(sealedKey(this.ns, dseq));
        }
        out.delete([this.ns, dseq]);
        t.count--;
        t.bytes -= recordBytes(r);
        t.charged -= chargeOf(r);
        if (isRelease(r)) {
          if (((await req(meta.get(key(this.ns, "releaseOut")))) as number | undefined) === r.dseq) meta.delete(key(this.ns, "releaseOut"));
          continue;
        }
        if (isDocKey(r)) continue;
        await this.decided(tx, r, "confirmed", scanned);
        // (a journal's record of the same bytes, still to go: not before the page with this op is applied, which says whether
        // the server has them now (sync-confirmed.ts textsUp).  Until here the record itself said that they go.  Another text
        // of the file after it, which these bytes came after in turn: that op's page then, and they go on it)
        const seq = seqs.get(dseq);
        if (seq !== undefined && r.op.kind === "file" && r.op.sha256) {
          if (jp === undefined) jp = ((await req(meta.get(JOURNAL(this.ns)))) as string | undefined) ?? null;
          const jr = jp === null ? undefined : ((await req(tx.objectStore("adoptJournal").get([jp, r.id]))) as JRec | undefined);
          if (jr && !jr.sent && !jr.gone && (jr.sha256 === r.op.sha256 || jr.echo !== undefined)) tx.objectStore("adoptJournal").put({ ...jr, echo: seq });
        }
        // (an echo first: accepted and confirmed at once; the row moves from local or accepted to confirmed)
        const own = ownedSeq(r);
        if (own !== undefined) await lg.decide(own, r.dseq, "confirmed");
      }
      meta.put(t, key(this.ns, "outbox"));
      meta.put(top, key(this.ns, "confirmedTop"));
      await lg.finish();
    });
    afterReleases(this.w);
  }

  /**
   * Release records (e2e PR 5d) for `pairs`, at most REFS.page each, made under the lease with the next dseqs: none
   * if one is still in flight (one batch at a time), or the outbox has no room. The last one's dseq, or null.
   * `retry`: the one resend a release race allows.
   */
  async addReleases(pairs: readonly RefPair[], opts: { retry?: boolean; person?: boolean } = {}): Promise<number | null> {
    if (!pairs.length) return null;
    return inTx(this.w.ws, ["outbox", "meta"], "readwrite", async (tx) => {
      const out = tx.objectStore("outbox"), meta = tx.objectStore("meta");
      await fence(meta, this.lease);
      if ((await req(meta.get(key(this.ns, "releaseOut")))) !== undefined) return null;
      let dseq = ((await req(meta.get(key(this.ns, "dseq")))) as number | undefined) ?? 1;
      const t = { ...NONE, ...((await req(meta.get(key(this.ns, "outbox")))) as Totals | undefined) };
      const at = ((await req(meta.get(cursorKey(this.ns)))) as number | undefined) ?? 0;
      let last: number | null = null;
      for (let i = 0; i < pairs.length; i += REFS.page) {
        const releases = pairs.slice(i, i + REFS.page).map((p) => ({ address: p.address, add: p.add }));
        const r: OutboxRecord = { ns: this.ns, dseq, lseq: 0, id: `release:${dseq}`, op: { dseq, t: Date.now(), by: "person", op: RELEASE_OP, path: "/", kind: "folder", releases }, at, ...(opts.retry ? { retry: true } : {}), ...(opts.person ? { person: true } : {}) };
        if (!this.room(t, chargeOf(r))) break;
        out.add(r);
        t.count++;
        t.bytes += recordBytes(r);
        t.charged += chargeOf(r);
        last = dseq++;
      }
      if (last === null) return null;
      meta.put(dseq, key(this.ns, "dseq"));
      meta.put(t, key(this.ns, "outbox"));
      meta.put(last, key(this.ns, "releaseOut"));
      return last;
    });
  }
  /** A document key declaration's record (sync-dockeys.ts docKeyOp, without its dseq), at the next dseq, under the lease;
   * its dseq, or null while the outbox has no room for it (the declare waits and tries again). */
  async addDocKey(op: (dseq: number) => WireOp): Promise<number | null> {
    return inTx(this.w.ws, ["outbox", "meta"], "readwrite", async (tx) => {
      const out = tx.objectStore("outbox"), meta = tx.objectStore("meta");
      await fence(meta, this.lease);
      const dseq = ((await req(meta.get(key(this.ns, "dseq")))) as number | undefined) ?? 1;
      const t = { ...NONE, ...((await req(meta.get(key(this.ns, "outbox")))) as Totals | undefined) };
      const at = ((await req(meta.get(cursorKey(this.ns)))) as number | undefined) ?? 0;
      const r: OutboxRecord = { ns: this.ns, dseq, lseq: 0, id: `dockey:${dseq}`, op: op(dseq), at };
      if (!this.room(t, chargeOf(r))) return null;
      out.add(r);
      t.count++;
      t.bytes += recordBytes(r);
      t.charged += chargeOf(r);
      meta.put(dseq + 1, key(this.ns, "dseq"));
      meta.put(t, key(this.ns, "outbox"));
      return dseq;
    });
  }
  /** The release refusals waiting for their check (none: an empty list). */
  async releaseRefused(): Promise<ReleaseRefused[]> {
    return inTx(this.w.ws, ["meta"], "readonly", async (tx) => ((await req(tx.objectStore("meta").get(key(this.ns, "releaseRefused")))) as ReleaseRefused[] | undefined) ?? []);
  }
  /**
   * The first `n` refusals checked (`resends`, in their order): in one transaction under the lease, each one's pairs to
   * send again made into release records (marked as resends if they are: a resend refused is never sent a third time) as far as the
   * outbox has room, by its record and byte bounds; the pairs left over kept in their place, checked, with what they
   * were, for when there is room (none lost, none made twice: a crash leaves all of it or none). Refusals that came in
   * meanwhile (after the first `n`) stay as they are. Whether everything was made.
   */
  async releaseChecked(resends: readonly ReleaseResend[], n: number): Promise<boolean> {
    return inTx(this.w.ws, ["outbox", "meta"], "readwrite", async (tx) => {
      const out = tx.objectStore("outbox"), meta = tx.objectStore("meta"), k = key(this.ns, "releaseRefused");
      await fence(meta, this.lease);
      const list = ((await req(meta.get(k))) as ReleaseRefused[] | undefined) ?? [];
      let dseq = ((await req(meta.get(key(this.ns, "dseq")))) as number | undefined) ?? 1;
      const t = { ...NONE, ...((await req(meta.get(key(this.ns, "outbox")))) as Totals | undefined) };
      const at = ((await req(meta.get(cursorKey(this.ns)))) as number | undefined) ?? 0;
      const left: ReleaseRefused[] = [];
      let full = false, last: number | null = null;
      for (const x of resends) {
        let i = 0;
        for (; !full && i < x.pairs.length; i += REFS.page) {
          const releases = x.pairs.slice(i, i + REFS.page).map((p) => ({ address: p.address, add: p.add }));
          const r: OutboxRecord = { ns: this.ns, dseq, lseq: 0, id: `release:${dseq}`, op: { dseq, t: Date.now(), by: "person", op: RELEASE_OP, path: "/", kind: "folder", releases }, at, ...(x.retried ? { retry: true } : {}), ...(x.person ? { person: true } : {}) };
          if (!this.room(t, chargeOf(r))) { full = true; break; }
          out.add(r);
          t.count++;
          t.bytes += recordBytes(r);
          t.charged += chargeOf(r);
          last = dseq++;
          OUTBOX.cut?.(300);
        }
        if (i < x.pairs.length) left.push({ pairs: x.pairs.slice(i).map((p) => ({ address: p.address, add: p.add })), retried: x.retried, person: x.person, at: x.at, checked: true });
      }
      const rest = [...left, ...list.slice(n)];
      if (rest.length) meta.put(rest, k);
      else meta.delete(k);
      OUTBOX.cut?.(301);
      if (last !== null) {
        meta.put(dseq, key(this.ns, "dseq"));
        meta.put(t, key(this.ns, "outbox"));
        meta.put(last, key(this.ns, "releaseOut"));
      }
      return left.length === 0;
    });
  }
  /** Whether a release record is in flight. */
  async releaseOut(): Promise<boolean> {
    return inTx(this.w.ws, ["meta"], "readonly", async (tx) => (await req(tx.objectStore("meta").get(key(this.ns, "releaseOut")))) !== undefined);
  }

  /** This device's newest accepted envelope (the chain's last link), if any. */
  async sealedLast(): Promise<SealedPrev | undefined> {
    return inTx(this.w.ws, "meta", "readonly", async (tx) => (await req(tx.objectStore("meta").get(key(this.ns, "sealedPrev")))) as SealedPrev | undefined);
  }

  /** The sealed forms kept for these dseqs (sync-seal.ts): what a resend sends again, unchanged. */
  async sealed(dseqs: number[]): Promise<Map<number, Sealed>> {
    return inTx(this.w.ws, "meta", "readonly", async (tx) => {
      const meta = tx.objectStore("meta"), m = new Map<number, Sealed>();
      for (const d of dseqs) {
        const s = (await req(meta.get(sealedKey(this.ns, d)))) as Sealed | undefined;
        if (s) m.set(d, s);
      }
      return m;
    });
  }

  /** The prev the next sealing after `dseq` chains from: the sealed form kept for `dseq` itself if its record is still
   * undecided (in flight), else this device's newest accepted envelope, else none yet (null). */
  async chainAfter(dseq: number): Promise<string | null> {
    return inTx(this.w.ws, ["outbox", "meta"], "readonly", async (tx) => {
      const meta = tx.objectStore("meta");
      const s = dseq > 0 ? ((await req(meta.get(sealedKey(this.ns, dseq)))) as Sealed | undefined) : undefined;
      const r = dseq > 0 ? ((await req(tx.objectStore("outbox").get([this.ns, dseq]))) as OutboxRecord | undefined) : undefined;
      if (s && r && r.accepted === undefined) return s.envHash;
      return ((await req(meta.get(key(this.ns, "sealedPrev")))) as SealedPrev | undefined)?.hash ?? null;
    });
  }

  /**
   * Keep freshly sealed forms, before they are sent: all of them or none, under the lease. Each must be for a record
   * still here and not yet decided, with none kept yet, and the first must chain from what chainAfter gives now (so a
   * sealing that raced an ack or a drop is never kept). Returns false when they can't be kept (seal again).
   */
  async keepSealed(list: Sealed[], prev: string | null): Promise<boolean> {
    if (list.length === 0) return true;
    return inTx(this.w.ws, ["outbox", "meta"], "readwrite", async (tx) => {
      const out = tx.objectStore("outbox"), meta = tx.objectStore("meta");
      await fence(meta, this.lease);
      const first = list[0].dseq;
      const before = first > 1 ? ((await req(meta.get(sealedKey(this.ns, first - 1)))) as Sealed | undefined) : undefined;
      const beforeRec = first > 1 ? ((await req(out.get([this.ns, first - 1]))) as OutboxRecord | undefined) : undefined;
      const want = before && beforeRec && beforeRec.accepted === undefined
        ? before.envHash
        : (((await req(meta.get(key(this.ns, "sealedPrev")))) as SealedPrev | undefined)?.hash ?? null);
      if (want !== prev) return false;
      for (const [i, s] of list.entries()) {
        if (i > 0 && s.dseq !== list[i - 1].dseq + 1) return false;
        const r = (await req(out.get([this.ns, s.dseq]))) as OutboxRecord | undefined;
        if (!r || r.accepted !== undefined || (await req(meta.get(sealedKey(this.ns, s.dseq)))) !== undefined) return false;
      }
      for (const s of list) meta.put(s, sealedKey(this.ns, s.dseq));
      return true;
    });
  }

  /** Drop the sealed forms of every record not yet accepted from dseq `from` on (what the server hasn't decided: the key
   * chain moved, or an earlier op of the message was refused): they are sealed again before they go. */
  async dropSealed(from = 1): Promise<void> {
    await inTx(this.w.ws, ["outbox", "meta"], "readwrite", async (tx) => {
      await fence(tx.objectStore("meta"), this.lease);
      await this.unseal(tx, from);
    });
  }
  /** This device's newest op in the log, read to its end and verified: the one the next envelope follows, and what isn't
   * accepted yet is sealed again after it.  Unless the log lacks a change of this device's the server had accepted, or has
   * another in its place: what is wrong is returned, and all stays as it was. */
  async follow(last: SealedPrev | undefined): Promise<string | undefined> {
    return inTx(this.w.ws, ["outbox", "meta"], "readwrite", async (tx) => {
      const meta = tx.objectStore("meta"), k = key(this.ns, "sealedPrev");
      await fence(meta, this.lease);
      const prev = (await req(meta.get(k))) as SealedPrev | undefined, end = last?.dseq ?? 0;
      if (prev && prev.dseq === end && prev.hash !== last!.hash) return `the server's log has another change of this device's than the one it accepted, ${end}`;
      const after = (await req(tx.objectStore("outbox").getAll(IDBKeyRange.bound([this.ns, end + 1], [this.ns, Number.MAX_SAFE_INTEGER])))) as OutboxRecord[];
      const lost = prev && prev.dseq > end ? prev.dseq : after.find((r) => r.accepted !== undefined)?.dseq;
      if (lost !== undefined) return `the server's log lacks this device's change ${lost}, which it had accepted`;
      if (last) meta.put({ dseq: last.dseq, hash: last.hash } satisfies SealedPrev, k);
      else meta.delete(k);
      await this.unseal(tx, 1);
      return undefined;
    });
  }
  private async unseal(tx: IDBTransaction, from: number) {
    const out = tx.objectStore("outbox"), meta = tx.objectStore("meta");
    const recs = (await req(out.getAll(IDBKeyRange.bound([this.ns, from], [this.ns, Number.MAX_SAFE_INTEGER])))) as OutboxRecord[];
    for (const r of recs) if (r.accepted === undefined) meta.delete(sealedKey(this.ns, r.dseq));
  }

  /** Record `from`, refused, sent once more: its number is used up, so it takes the next, and every one after it, none
   * decided or in flight, the one after its own.  So what is in a folder still goes after the folder. */
  private async sendAgain(tx: IDBTransaction, lg: LedgerTx, from: number, scanned: number | undefined, t: Totals) {
    const out = tx.objectStore("outbox"), meta = tx.objectStore("meta"), pins = tx.objectStore("pins"), mark = (d: number) => `sync:${this.ns}:mismatch:${String(d).padStart(16, "0")}`;
    const recs = (await req(out.getAll(IDBKeyRange.bound([this.ns, from], [this.ns, Number.MAX_SAFE_INTEGER])))) as OutboxRecord[];
    const marks = new Set((await req(meta.getAllKeys(IDBKeyRange.bound(mark(from), mark(Number.MAX_SAFE_INTEGER))))) as string[]);
    for (const r of recs.reverse()) {
      const was = r.dseq, dseq = was + 1, next: OutboxRecord = { ...r, dseq, op: { ...r.op, dseq }, ...(was === from ? { resent: true as const } : {}) };
      out.delete([this.ns, was]);
      out.add(next);
      t.bytes += recordBytes(next) - recordBytes(r);
      t.charged += chargeOf(next) - chargeOf(r);
      if (marks.has(mark(was))) {
        meta.delete(mark(was));
        meta.put(1, mark(dseq));
      }
      if (isRelease(r) || isDocKey(r)) continue;
      if (r.pin !== undefined) {
        const pin = (await req(pins.get([r.id, r.pin]))) as Pin | undefined;
        if (pin && pin.owner?.ns === this.ns && pin.owner.dseq === was) pins.put({ ...pin, owner: { ns: this.ns, dseq } } satisfies Pin);
      }
      const p = await pendingOf(tx, r.id), st = stateOf(p, this.ns);
      if (st.allocated?.dseq === was) putPending(tx, p, this.ns, { ...st, allocated: { ...st.allocated, dseq } }, scanned);
      const own = ownedSeq(r);
      if (own !== undefined) await lg.own(own, dseq);
    }
    const rel = (await req(meta.get(key(this.ns, "releaseOut")))) as number | undefined;
    if (rel !== undefined && rel >= from) meta.put(rel + 1, key(this.ns, "releaseOut"));
    meta.put((((await req(meta.get(key(this.ns, "dseq")))) as number | undefined) ?? 1) + 1, key(this.ns, "dseq"));
  }

  /** File `id`'s present version to go up as a record of its own (scanPage), made from `base`. */
  private async successor(tx: IDBTransaction, id: string, st: NsState, base: string | undefined) {
    st.successor = base !== undefined ? { base } : {};
    const meta = tx.objectStore("meta"), k = key(this.ns, "successors");
    const list = ((await req(meta.get(k))) as string[] | undefined) ?? [];
    if (!list.includes(id)) meta.put([...list, id], k);
  }
  // (a record's decision, for its identity's pending state and its pin, in the deciding transaction: C2.  Of one refused for
  // its bytes couldn't be sent (`unsent`): whether its version stays here, or a newer one of the file is to go up)
  private async decided(tx: IDBTransaction, r: OutboxRecord, how: "accepted" | "refused" | "confirmed", scanned: number | undefined, unsent?: Unsent, t?: Totals): Promise<"stays" | "newer" | "gone" | undefined> {
    const p = await pendingOf(tx, r.id), st: NsState = { ...stateOf(p, this.ns) };
    const mine = st.allocated?.dseq === r.dseq;
    const sha = r.op.sha256;
    let gone = false;
    // (its pin: kept while accepted (until the echo); released once refused or confirmed, not said as skipped: it
    // was decided)
    if (how !== "accepted" && r.pin !== undefined) {
      const pin = (await req(tx.objectStore("pins").get([r.id, r.pin]))) as Pin | undefined;
      if (pin && pin.owner?.ns === this.ns && pin.owner.dseq === r.dseq) await release(tx, { ...pin, owner: undefined });
    }
    if (how === "accepted") {
      if (mine) st.allocated = { ...st.allocated!, state: "accepted" };
      // (the newest accepted not yet confirmed, by dseq, whatever order acks come in)
      if (sha !== undefined && (!st.acceptedTip || st.acceptedTip.dseq < r.dseq)) st.acceptedTip = { dseq: r.dseq, sha256: sha };
    } else if (how === "confirmed") {
      if (mine) st.allocated = { ...st.allocated!, state: "confirmed" };
      // (its newest write is the server's, and nothing here is unscanned or held: no write is made from unsent bytes)
      if (mine && !st.held && !st.successor && !st.stays && (!p.latest || (scanned !== undefined && p.latest.seq <= scanned))) delete st.unsent;
      if (st.acceptedTip && st.acceptedTip.dseq <= r.dseq) delete st.acceptedTip;
    } else {
      if (mine) delete st.allocated;
      delete st.fromTrash;
      // (refused: its bytes never went up, so what was made from them was made from its own base)
      if (sha !== undefined) {
        // (sealed: the record's own base is set right as each write before it is refused, below)
        const base = this.sealing ? r.op.base : baseOf(st, r.op), u = st.unsent, here = unsent === undefined || (await (await entriesOf(tx)).byIdent(r.id)) !== undefined;
        // (sealed: a later write waiting in the outbox too: on this one's base it is no conflict with it.  It wasn't placed,
        // and is sealed again)
        // (in their order, to the next write of the same content: what comes after that one was made from it, not from this)
        let later = false, same = false;
        if (this.sealing) for (const x of ((await req(tx.objectStore("outbox").index("byIdent").getAll([this.ns, r.id]))) as OutboxRecord[]).sort((p, q) => p.dseq - q.dseq)) {
          if (x.dseq <= r.dseq || x.op.sha256 === undefined || isRelease(x) || isDocKey(x)) continue;
          if (x.accepted === undefined) {
            later = true;
            if (!same && x.op.base === sha) {
              const { base: _b, ...op } = x.op, next: OutboxRecord = { ...x, op: { ...op, ...(base !== undefined ? { base } : {}) } };
              tx.objectStore("outbox").put(next);
              t!.bytes += recordBytes(next) - recordBytes(x);
              t!.charged += chargeOf(next) - chargeOf(x);
            }
          }
          if (x.op.sha256 === sha) same = true;
        }
        if (!here) {
          gone = true;
          delete st.unsent;
          delete st.stays;
        } else if (u && u.base === sha) {
          if (!same) st.unsent = { sha256: u.sha256, ...(base !== undefined ? { base } : {}) };
        } else if (!st.held && !st.successor && !later) {
          st.unsent = { sha256: sha, ...(base !== undefined ? { base } : {}) };
          // (its bytes couldn't be sent, and it is the newest here: not tried again as it is)
          if (unsent && mine) st.stays = { sha256: sha, why: unsent };
        }
      }
    }
    // (a held identity's record decided: its successor scheduled, based on the answer: this record's hash if it was
    // accepted (an echo first counts so), else what this record was made from)
    if (st.held && mine) {
      const base = how === "refused" ? r.op.base : sha;
      st.held = false;
      await this.successor(tx, r.id, st, base);
    }
    putPending(tx, p, this.ns, st, scanned);
    if (unsent === undefined) return undefined;
    if (gone) return "gone";
    return st.stays ? "stays" : st.held || st.successor || (st.allocated && st.allocated.dseq > r.dseq) ? "newer" : undefined;
  }
}

/** `f` as this device's one sender for `ns`: holding the Web Lock `sagebrush-sync:<ns>` (C1), the only tab with
 * the account socket and the only allocator of dseqs; the lock passes on when this tab closes, and the next
 * holder resumes from the durable state.  `ifAvailable`: not waiting for it (f gets false if another tab has it). */
export async function sender<T>(ns: string, f: (held: boolean) => Promise<T>, opts: { ifAvailable?: boolean; signal?: AbortSignal } = {}): Promise<T> {
  checkNs(ns);
  const locks = (globalThis.navigator as any)?.locks;
  if (!locks?.request) throw new Error("sync: this browser has no Web Locks");
  return locks.request(`sagebrush-sync:${ns}`, { ifAvailable: !!opts.ifAvailable, ...(opts.signal ? { signal: opts.signal } : {}) }, (lock: unknown) => f(!!lock));
}
