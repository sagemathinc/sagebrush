// The rebuild (design/sync-client.md D6 r2–r6, D7 r2; plan-sync-rebuilt r3 §4): when `sync:<ns>:rebuild` is set,
// before anything is sent.  A pass is a sequence of phases recorded in `sync:<ns>:pass`, every phase a series of
// transactions, each writing its own position with its effect:
//
//   clean    the cleanup list (`sync:<ns>:clean`) emptied first, 500 keys a transaction: at most two generations of
//            each store exist at once;
//   stage    a fresh generation `gen`: its staging index under `<ns>#<gen>` in syncIndex, its journal under
//            `<ns>#reissue#<gen>` in adoptJournal, both empty by construction; `n0`, `server_next` recorded once;
//   log      the server's log from seq 0, a page at a time, reduced into the staging index with the pass's own
//            cursor; this device's echoes matched (by the client) and staged in the pass's journal, never applied;
//   capture  the replaced records' identities (and their folders), and earlier journals' undrained records, written
//            to the pass's journal from their present local state; closed at W1, then (scanned, W1] replayed (own
//            intents only, wireOf's rule); a notebook kept off sync (sync-kept.ts) is left out of both;
//   done     ONE transaction, a compare-and-swap on the obligation: n still n0, else the pass is discarded (its
//            generations to the cleanup list: pure deletion) and another begins;
//   view     the union of the active index's identities and the entries', in key order, 100 a transaction, the view
//            recomputed and applied (never deleting: kept and listed);
//   retire   staged confirmations applied; the replaced records and the earlier journals' undrained records removed,
//            each pin handed to the journal record of its identity or released;
//   announce `{t: "rebuilt", through: server_next - 1}`, recorded before it is sent; its ack a compare-and-swap that
//            clears the flag only if n is still n0.
//
// Nothing a pass writes is visible to the view, the scanner or the sender until its `done` succeeds.  Sending is halted
// throughout, until the announce's ack.
import type { Entry, Op, Workspace } from "./api";
import { inTx, req, hex } from "./db";
import { entriesOf, D11, RW, MAPS, queueKey, FENCE_READ, type EntriesView, type ERecord } from "./sync-rewrite";
import { markerKey, type Marker } from "./sync-replay";
import { TRASH, nameOf, parentOf, within } from "./paths";
import { genKey, genPrefix, cursorKey, idbStore, crecordKey, ledgerNs, againNs, sealedPullKey, keepOvertaken, unnoteAgain, backNs, backId, takenBack } from "./sync-confirmed";
import { VIEW_STORES, applyView, withBase, laterGone, unplacedKeys, type JournalRecord, type ListedWhy } from "./sync-view";
import { rebuildKey, obligate, wireOf, recordBytes, chargeOf, ownedSeq, isRelease, isDocKey, rechain, releaseAgain, releaseGone, type Obligation, type OutboxRecord, type ReleaseRefused, type SealedPrev } from "./sync-outbox";
import { historyUnder } from "./sync-refs";
import { underLease, RELEASE_STORES, release, pendingOf, stateOf, putPending, sameAgain, capNow, notOver, afterReleases, type NsState, type Pin } from "./sync-pins";
import { LedgerTx, noteSkip } from "./sync-ledger";
import { noteNoCopy } from "./sync-nocopy";
import type { Outcome, SyncEntry, SyncOp } from "./sync-reduce";
import { keptOut } from "./sync-kept";
import type { PullState } from "./sync-seal";

/** A rebuild page's transaction: each writes its own position with its effect, so a page an OS crash loses (relaxed
 * durability: committed to the browser, not yet flushed) is simply done again; a tab's crash loses nothing committed. */
const RELAXED: IDBTransactionOptions = { durability: "relaxed" };

export const REBUILD = {
  /** records or identities a capture, view or retire transaction takes at most */
  page: 100,
  /** what was deleted for good there that a view transaction takes away here at most, and the entries it looks through */
  gonePage: 30,
  goneLook: 500,
  /** ops a closing replay transaction reads at most */
  replayPage: 500,
  /** keys a cleanup transaction deletes at most */
  cleanPage: 500,
  /** IndexedDB requests a capture or retire transaction makes at most (it stops early to stay under) */
  requests: 400,
  /** (tests: called at each named point of a phase's transaction; throwing there aborts it whole) */
  cut: null as null | ((at: string) => void),
  /** (tests: awaited by the client's driver before each phase it runs, with the phase's name and its page count; and
   * at "rebuilt-ack", inside the announce's answer before it is recorded, with `again`, the driver run once more; and
   * at "halt", between a halt in memory and its flag's write) */
  before: null as null | ((phase: string, ns: string, again?: () => void) => Promise<void>),
};

export type Phase = "stage" | "log" | "capture" | "done" | "view" | "retire" | "announce";
export type Pass = {
  phase: Phase;
  gen: number;
  /** what the pass wrote is as this build writes it (PASS_FORMAT) */
  format?: number;
  /** the folders taken back from Trash here, as its journal is made (sync-confirmed.ts takenBack) */
  backs?: string[];
  /** the obligation counter's value this pass services (D7 r2) */
  n0: number;
  /** welcome.next_dseq of the connection that found the divergence: the server's decided prefix */
  serverNext: number;
  /** a capture ran: the scan watermark moves to W1 at `done` */
  captured?: boolean;
  /** the capture's records and journals were gone through to their end, set there and nowhere else (a build before this one
   * never sets it): only then is a position at "replay" one to go on from */
  whole?: true;
  /** view: the cursor of the index it replaced, whose files are what the person sees till the view is done (api.ts syncView) */
  shown?: number;
  W0?: number;
  W1?: number;
  /** a phase's durable position */
  at?: { step?: string; key?: string; seq?: number; dseq?: number };
  /** the active journal before this pass's `done` (its undrained records are replaced, then cleaned) */
  oldJournal?: string;
  /** announce: through = serverNext - 1 */
  through?: number;
  /** (D11) the view's deferred ranges: debts' confirmed keys */
  deferred?: string[];
  /** counts, for the tests and the foot's progress */
  pages?: { log: number; capture: number; view: number; retire: number; clean: number };
};

/** The form of what a pass stages.  2: a deleted identity's row says by which deletion, and what that was (sync-confirmed.ts
 * goneSince, overOf); its view has the steps "gone", "place" and "rest".  A pass of another form isn't gone on with. */
export const PASS_FORMAT = 2;

const passKey = (ns: string) => `sync:${ns}:pass`;
const passCursorKey = (ns: string) => `sync:${ns}:pass:cursor`;
/** (sealed) What the pass has verified of the log it reads back (sync-seal.ts PullState), kept with its cursor: never the
 * live index's, which it replaces at `done`. */
export const passSealedKey = (ns: string) => `sync:${ns}:pass:sealedPull`;
/** (sealed) The person's "delete old versions" the capture's replay came to, as releases: made once the pass is committed. */
const passReleasesKey = (ns: string) => `sync:${ns}:pass:releases`;
/** This device's writes in the log, past what the live index had, that did nothing there (`{seq, op, …}`), as they are read. */
const passSkippedKey = (ns: string) => `sync:${ns}:pass:skipped`;
/** The pass gone (ended or given up), and what is kept only for it. */
const dropPass = (meta: IDBObjectStore, ns: string) => {
  for (const k of [passKey(ns), passCursorKey(ns), passSealedKey(ns), passReleasesKey(ns), passSkippedKey(ns)]) meta.delete(k);
};
/** A generation's rows, for the cleanup list: its index, its large forget's ledgers, what was brought back too late. */
const genRows = (gp: string) => [gp, ledgerNs(gp), againNs(gp), backNs(gp)].map((x) => "i:" + x);
const genNextKey = (ns: string) => `sync:${ns}:genNext`;
/** The highest generation any namespace had when sync was last reset here (sync-reset.ts): every one after is above it. */
const GEN_TOP = "sync:genTop";
export const cleanKey = (ns: string) => `sync:${ns}:clean`;
/** The committed reissue journal draining now (its prefix in adoptJournal), if any. */
export const journalKey = (ns: string) => `sync:${ns}:journal`;
export const floorKey = (ns: string) => `sync:${ns}:floor`;
export const journalPrefix = (ns: string, gen: number) => `${ns}#reissue#${gen}`;
const echoId = (dseq: number) => "e:" + String(dseq).padStart(16, "0");
const isEcho = (id: string) => id.startsWith("e:");
/** A record of the drain's own, of a place (sync-outbox.ts JPlace): not of an entry. */
const isPlace = (id: string) => id.startsWith("t:");
const META = "meta";
const cut = (at: string) => REBUILD.cut?.(at);
const bump = (p: Pass, k: keyof NonNullable<Pass["pages"]>) => {
  p.pages = { log: 0, capture: 0, view: 0, retire: 0, clean: 0, ...(p.pages ?? {}) };
  p.pages[k]++;
};

export async function passOf(w: Workspace, ns: string): Promise<Pass | undefined> {
  return inTx(w.ws, META, "readonly", (tx) => soundPass(tx.objectStore(META), ns));
}
/** The pass kept, if it can go on.  A build before this one could leave two that can't, its ended connection's driver
 * writing late: a rest of a pass already dropped, without a phase; and a later pass, moved past its `done` without it,
 * whose index was never put in place (its replaced records would go with nothing captured).  Nor one that another build
 * staged (PASS_FORMAT), as long as nothing of it is in place.  `stage` drops those. */
async function soundPass(meta: IDBObjectStore, ns: string): Promise<Pass | undefined> {
  const p = (await req(meta.get(passKey(ns)))) as Pass | undefined;
  if (!p || !Number.isSafeInteger(p.gen) || !PHASES.includes(p.phase)) return undefined;
  if (p.format !== PASS_FORMAT && PHASES.indexOf(p.phase) <= PHASES.indexOf("done")) return undefined;
  if (PHASES.indexOf(p.phase) > PHASES.indexOf("done") && (((await req(meta.get(genKey(ns)))) as number | undefined) ?? 0) !== p.gen) return undefined;
  return p;
}
const PHASES: Phase[] = ["log", "capture", "done", "view", "retire", "announce"];
/** Whether a rebuild has begun to show the files here as the server's log has them, and isn't over: each page of it is whole,
 * but between two of them some files are as the log has them and others as they were.  Not one that ends no more (its server
 * can't lift the refusals, sync-client.ts haltUnsupported): all is shown by then. */
export async function showing(meta: IDBObjectStore, ns: string): Promise<boolean> {
  const p = await soundPass(meta, ns);
  if (!p || PHASES.indexOf(p.phase) <= PHASES.indexOf("done")) return false;
  const flag = (await req(meta.get(rebuildKey(ns)))) as Obligation | undefined, un = (await req(meta.get(`sync:${ns}:resetUnsupported`))) as { n?: number } | undefined;
  return !(p.phase === "announce" && flag?.why === "invalid" && un?.n === flag.n);
}
export async function obligationOf(w: Workspace, ns: string): Promise<Obligation | undefined> {
  return inTx(w.ws, META, "readonly", (tx) => req(tx.objectStore(META).get(rebuildKey(ns)))) as Promise<Obligation | undefined>;
}
/** The pass's own log cursor (its staging index's). */
export async function passCursor(w: Workspace, ns: string): Promise<number> {
  return ((await inTx(w.ws, META, "readonly", (tx) => req(tx.objectStore(META).get(passCursorKey(ns))))) as number | undefined) ?? 0;
}

// ---- clean

/** One cleanup page: at most REBUILD.cleanPage keys of the list's first prefix deleted.  Returns whether any is left. */
export async function cleanStep(w: Workspace, ns: string): Promise<boolean> {
  return inTx(w.ws, [META, "syncIndex", "adoptJournal"], "readwrite", async (tx) => {
    const meta = tx.objectStore(META);
    const list = ((await req(meta.get(cleanKey(ns)))) as string[] | undefined) ?? [];
    if (!list.length) return false;
    const [what, prefix] = [list[0].slice(0, 1), list[0].slice(2)];
    const st = tx.objectStore(what === "i" ? "syncIndex" : "adoptJournal");
    const keys = (await req(st.getAllKeys(IDBKeyRange.bound([prefix, ""], [prefix, "\uffff"]), REBUILD.cleanPage))) as IDBValidKey[];
    for (const k of keys) st.delete(k);
    cut("clean");
    if (keys.length < REBUILD.cleanPage) {
      if (what === "i") {
        // (a generation's large-move record goes with it (D11 r2 §5))
        meta.delete(crecordKey(prefix));
        // (and what a sealed log leaves in meta by generation: its references, key declarations and addresses, as many a
        // page as the rows)
        const beside = (await req(meta.getAllKeys(IDBKeyRange.bound(`sync:${prefix}:`, `sync:${prefix};`, false, true), REBUILD.cleanPage))) as string[];
        for (const k of beside) meta.delete(k);
        if (beside.length === REBUILD.cleanPage) return true;
      }
      list.shift();
      if (list.length) meta.put(list, cleanKey(ns));
      else meta.delete(cleanKey(ns));
    }
    return list.length > 0;
  }, RELAXED);
}

// ---- stage

/**
 * A pass begun (or the current one returned): `n0` and `server_next` recorded once, a fresh generation drawn.  Returns
 * "halt" when the server waits for a dseq this device can't produce (a gap in [server_next, local next) with no
 * record: D6 r2), and "clean" while the cleanup list isn't empty (a new pass's stage waits for it, D6 r3).
 */
export async function stage(w: Workspace, ns: string, serverNext: number, lease?: number): Promise<Pass | "halt" | "clean" | "none"> {
  return inTx(w.ws, [META, "outbox"], "readwrite", async (tx) => {
    const meta = tx.objectStore(META);
    await underLease(meta, ns, lease);
    const cur = await soundPass(meta, ns);
    if (cur) return cur;
    const rest = (await req(meta.get(passKey(ns)))) as Partial<Pass> | undefined;
    if (rest) {
      // (one that can't go on (soundPass): what it staged is cleaned, and the obligation gets a pass of its own)
      if (Number.isSafeInteger(rest.gen)) meta.put([...(((await req(meta.get(cleanKey(ns)))) as string[] | undefined) ?? []), ...genRows(genPrefix(ns, rest.gen!)), "j:" + journalPrefix(ns, rest.gen!)], cleanKey(ns));
      dropPass(meta, ns);
      return "clean";
    }
    const flag = (await req(meta.get(rebuildKey(ns)))) as Obligation | undefined;
    if (!flag) return "none";
    if (((await req(meta.get(cleanKey(ns)))) as string[] | undefined)?.length) return "clean";
    const localNext = ((await req(meta.get(`sync:${ns}:dseq`))) as number | undefined) ?? 1;
    // (the server waits at server_next: every dseq from it to the local next must be a record here, sent in order)
    if (serverNext < localNext) {
      const have = (await req(tx.objectStore("outbox").count(IDBKeyRange.bound([ns, serverNext], [ns, localNext - 1])))) as number;
      if (have !== localNext - serverNext) return "halt";
    }
    // (alloc_floor: the next dseq only rises; a device behind the server (a restored older copy) allocates from it)
    if (serverNext > localNext) meta.put(serverNext, `sync:${ns}:dseq`);
    const last = ((await req(meta.get(genNextKey(ns)))) as number | undefined) ?? ((await req(meta.get(genKey(ns)))) as number | undefined) ?? 0;
    const gen = Math.max(last, ((await req(meta.get(GEN_TOP))) as number | undefined) ?? 0) + 1;
    meta.put(gen, genNextKey(ns));
    const p: Pass = { phase: "log", format: PASS_FORMAT, gen, n0: flag.n, serverNext, pages: { log: 0, capture: 0, view: 0, retire: 0, clean: 0 } };
    dropPass(meta, ns);
    meta.put(p, passKey(ns));
    meta.put(0, passCursorKey(ns));
    return p;
  });
}

// ---- log

/** What a pull has verified, and whose op it ended at (`by`: none in one kept by a build before this). */
export type Verified = PullState & { by?: string };
/** Whether `now`, the state after a log's op `had.seq`, is the one `had` that this device had verified there: the same op, after
 * the same ones in the same order (`log`; a state kept by a build before that says each device's newest only). */
function samePlace(now: Verified | undefined, had: Verified): boolean {
  if (!now || now.seq !== had.seq || now.floor !== had.floor || now.chainGen !== had.chainGen || (had.by !== undefined && now.by !== had.by) || (had.log !== undefined && now.log !== undefined && now.log !== had.log)) return false;
  const a = Object.keys(now.devices), b = Object.keys(had.devices);
  return a.length === b.length && b.every((d) => Object.hasOwn(now.devices, d) && now.devices[d].dseq === had.devices[d].dseq && now.devices[d].hash === had.devices[d].hash);
}
/**
 * Whether the log a pass reads back still is the one this device knows, asked of each page before it is kept: the op at the
 * place its live index had verified up to is the same one, after the same; `prev`, the newest envelope of its own the server
 * accepted, is in it; and at its end (`ended`) it reaches both, and the head the server itself named.  What is wrong, or
 * undefined.  `before`, `after`: the pass's state around the page; `states`: after each of its ops.  (A log with no sealed op
 * may end short of the head: the plain ones before an account's first sealed one aren't served, and are no loss: none of them
 * was verified.)
 */
export function logBroken(x: { had?: Verified; prev?: SealedPrev; device: string; before?: PullState; after?: PullState; states: ReadonlyMap<number, unknown>; last: number; head: number; ended: boolean }): string | undefined {
  const { had, prev, device, before, after } = x, own = (s?: PullState) => s?.devices[device]?.dseq ?? 0;
  if (had && had.seq > 0 && (before?.seq ?? 0) < had.seq) {
    if ((after?.seq ?? 0) >= had.seq) {
      if (!samePlace(x.states.get(had.seq) as Verified | undefined, had)) return `the server's log has other changes than those this device had verified, up to ${had.seq}`;
    } else if (x.ended) return `the server's log ends at ${after?.seq ?? 0}, before ${had.seq}, which this device had verified`;
  }
  if (prev && own(before) < prev.dseq) {
    if (own(after) >= prev.dseq) {
      if (![...x.states.values()].some((s) => { const d = (s as PullState).devices[device]; return d?.dseq === prev.dseq && d.hash === prev.hash; })) return `the server's log has another change of this device's than the one it accepted, ${prev.dseq}`;
    } else if (x.ended) return `the server's log lacks this device's change ${prev.dseq}, which it had accepted`;
  }
  if (x.ended && after && after.seq > 0 && x.last < x.head) return `the server's log ends at ${x.last}, before its own newest change, ${x.head}`;
  return undefined;
}

/** Echoes matched by the client in a log page, staged in the pass's journal (D6 r5): `{dseq, seq}`, never applied to
 * the live outbox before `done`.  A failed pass discards them with its generation. */
export async function stageEchoes(w: Workspace, ns: string, p: Pass, echoes: { dseq: number; seq: number }[], lease?: number) {
  if (!echoes.length) return;
  const jp = journalPrefix(ns, p.gen);
  await inTx(w.ws, [META, "adoptJournal"], "readwrite", async (tx) => {
    // (a page still being read for a connection that ended: the pass has gone on, and its journal may be cleaned already)
    if (!(await passIn(tx.objectStore(META), ns, p.gen, "log", lease))) return;
    const st = tx.objectStore("adoptJournal");
    for (const e of echoes) st.put({ ns: jp, id: echoId(e.dseq), dseq: e.dseq, seq: e.seq });
  });
}

/** Of the echoes staged, those whose op gave a file its bytes there, the file itself or a copy beside it (Outcome.holder): only
 * these count as the server's own (basesOf).  An op in the log may have done nothing, as one whose copy's name doesn't fit.
 * Kept after its page: if the browser closes in between, the bytes only count as this device's, which keeps both. */
export async function stageHeld(w: Workspace, ns: string, p: Pass, dseqs: number[], lease?: number) {
  if (!dseqs.length) return;
  const jp = journalPrefix(ns, p.gen);
  await inTx(w.ws, [META, "adoptJournal"], "readwrite", async (tx) => {
    if (!(await passIn(tx.objectStore(META), ns, p.gen, "log", lease))) return;
    const st = tx.objectStore("adoptJournal");
    for (const d of dseqs) {
      const e = (await req(st.get([jp, echoId(d)]))) as object | undefined;
      if (e) st.put({ ...e, held: true });
    }
  });
}

/** Of a log page `taken`, this device's writes that did nothing (a conflict copy whose name doesn't fit, sync-nocopy.ts), kept for
 * `done`: the text may be only here, and its record gone since the echo came.  Not those the live index had: their page has
 * seen to that. */
export async function stageSkipped(meta: IDBObjectStore, ns: string, device: string, taken: SyncOp[], outcomes: Outcome[]) {
  const mine = taken.filter((o, i) => o.device === device && o.op === "write" && o.kind === "file" && outcomes[i]?.skipped !== undefined);
  if (!mine.length) return;
  const at = ((await req(meta.get(cursorKey(ns)))) as number | undefined) ?? 0, had = ((await req(meta.get(passSkippedKey(ns)))) as SyncOp[] | undefined) ?? [];
  const now = mine.filter((o) => o.seq > at).map(({ seq, device: d, dseq, op, path, kind, fid, sha256 }) => ({ seq, device: d, dseq, op, path, kind, fid, sha256 }) as SyncOp);
  if (now.length) meta.put([...had, ...now], passSkippedKey(ns));
}

/** The log read to its end: on to `capture`. */
export async function logDone(w: Workspace, ns: string, gen: number, lease?: number) {
  await setPass(w, ns, lease, (p) => (p.gen === gen && p.phase === "log" ? { ...p, phase: "capture", at: { step: "records", dseq: 0 } } : p));
}
/** Whether pass `gen` still reads the log, asked in the transaction that keeps a page of it (never into a later pass's cursor). */
export const readsLog = (ns: string, gen: number) => async (meta: IDBObjectStore): Promise<boolean> => {
  const p = (await req(meta.get(passKey(ns)))) as Pass | undefined;
  return p?.gen === gen && p.phase === "log";
};

async function setPass(w: Workspace, ns: string, lease: number | undefined, f: (p: Pass) => Pass) {
  await inTx(w.ws, META, "readwrite", async (tx) => {
    const meta = tx.objectStore(META);
    await underLease(meta, ns, lease);
    const p = (await req(meta.get(passKey(ns)))) as Pass | undefined;
    if (p) meta.put(f(p), passKey(ns));
  });
}

/** Pass `gen`, if it is the one kept and still in `phase`: asked in a step's own transaction, as the driver of a
 * connection that ended may come after its successor's (it then does nothing).  Under the lease (`underLease`): a step that comes
 * after sync was turned off here, or another took its place, is refused. */
async function passIn(meta: IDBObjectStore, ns: string, gen: number, phase: Phase, lease?: number): Promise<Pass | undefined> {
  await underLease(meta, ns, lease);
  const p = await soundPass(meta, ns);
  return p?.gen === gen && p.phase === phase ? p : undefined;
}
/** Where a step goes on from: `p`'s position if it is one of this phase's, else the phase's start.  (A build before this
 * one could leave another phase's position here, its ended connection's driver writing late: no step was ever its next,
 * and it went round forever.) */
const placeIn = (p: Pass, steps: string[], start: NonNullable<Pass["at"]>): NonNullable<Pass["at"]> => ({ ...(p.at?.step && steps.includes(p.at.step) ? p.at : start) });

// ---- capture

/** A journal record of `e`'s present state (its folder's identity, or "" for the root). */
async function stateRecord(ev: EntriesView, jp: string, e: Entry, n: { requests: number }): Promise<JournalRecord> {
  let parent = "";
  const folder = parentOf(e.trashed ? e.trashed.from : e.path);
  if (folder !== "/" && folder !== TRASH && !e.trashed) {
    n.requests++;
    parent = (await ev.get(folder))?.fid ?? "";
  }
  return { ns: jp, id: e.ident!, parent, name: nameOf(e.path), kind: e.kind, ...(e.kind === "file" ? { sha256: e.sha256, size: e.size } : {}), trashed: !!e.trashed, ...(e.trashed ? { from: e.trashed.from } : {}) };
}

/** Whether op `o` gave its data file new bytes. */
const editsBytes = (o: { op: string; kind: string; sha256?: string; base?: string }) => o.kind === "file" && !!o.sha256 && (o.op === "create" || o.op === "write" || o.op === "adopt") && !sameAgain(o);
/** Whether data file `id`'s bytes here are a version the server had: the confirmed index's own (never this pass's), or
 * this device's last write, confirmed (its record is gone before the page with it is applied). */
async function serversOwn(tx: IDBTransaction, ns: string, id: string, st: NsState, n: { requests: number }): Promise<boolean> {
  n.requests += 3;
  const sha = (await (await entriesOf(tx)).byIdent(id))?.sha256;
  if (!sha) return false;
  if (st.allocated?.state === "confirmed" && st.allocated.sha256 === sha) return true;
  const gen = ((await req(tx.objectStore(META).get(genKey(ns)))) as number | undefined) ?? 0;
  return (await idbStore(tx, genPrefix(ns, gen)).byId(id))?.sha256 === sha;
}

/** The versions data file `id`'s bytes here were made from (#22836, JournalRecord.bases), from its records not yet
 * confirmed, what of it never went up, and the earlier journal's (`old`) record of it, not yet drained.  Empty ("not
 * edited here": this device's bytes are given up without a word) only when nothing says they were edited AND they are a
 * version the server had (serversOwn); in any doubt undefined, which keeps both.  `now`: the bytes here, and the journal of
 * the pass that read the log: if its newest edit gave a file those bytes there (stageHeld), the server has them too: as the file,
 * in a copy beside it, or written over by a device that had read them.  Sent once more, they would make another copy. */
async function basesOf(tx: IDBTransaction, ns: string, old: string | undefined, id: string, n: { requests: number }, now?: { sha256?: string; jp: string }): Promise<string[] | undefined> {
  n.requests += old ? 3 : 2;
  const was = old ? ((await req(tx.objectStore("adoptJournal").get([old, id]))) as JournalRecord | undefined) : undefined;
  // (the earlier journal's, `[]` too: shown then to be the server's, and an edit since has a record or an op of its own)
  const kept = was && !was.sent && !was.gone ? was : undefined;
  let bases = kept?.bases;
  const recs = (await req(tx.objectStore("outbox").index("byIdent").getAll([ns, id]))) as OutboxRecord[];
  for (const r of recs.sort((a, b) => a.dseq - b.dseq)) if (editsBytes(r.op)) bases = withBase(withBase(bases, r.op.base), r.op.sha256);
  const st = stateOf(await pendingOf(tx, id), ns), { unsent, held, successor } = st;
  const edit = recs.filter((r) => editsBytes(r.op)).at(-1);
  if (now?.sha256 && edit?.op.sha256 === now.sha256 && !held && !successor && (!unsent || unsent.sha256 === now.sha256)) {
    n.requests++;
    if (((await req(tx.objectStore("adoptJournal").get([now.jp, echoId(edit.dseq)]))) as { held?: true } | undefined)?.held) return [];
  }
  if (unsent) return withBase(bases, unsent.base);
  // (a write an earlier build held: it has no `unsent`, and its records may be gone; made on its successor's base)
  if (held || successor) return withBase(bases, successor?.base);
  if (kept || bases) return bases;
  // (`[]`: no record, nothing unsent or held, and the bytes are the server's own)
  return (await serversOwn(tx, ns, id, st, n)) ? [] : undefined;
}

/** The least that this device had read of the log as the person here deleted something for good that is still to go up. */
async function forgotAt(tx: IDBTransaction, ns: string): Promise<number | undefined> {
  const sent = ((await req(tx.objectStore("outbox").getAll(IDBKeyRange.bound([ns], [ns, []])))) as OutboxRecord[]).map((r) => r.op?.view);
  const since = ((await req(tx.objectStore(META).get(`sync:${ns}:scanned`))) as number | undefined) ?? 0;
  const local = ((await req(tx.objectStore("ops").getAll(IDBKeyRange.lowerBound(since, true)))) as Op[]).map((o) => (o.op !== "dropVersions" && o.viewNs === ns ? o.view : undefined));
  const all = [...sent, ...local].filter((v) => v !== undefined);
  return all.length ? all.reduce((a, b) => Math.min(a, b)) : undefined;
}
/** `id`'s present state, and its folders', into journal `jp` (an identity already there is left: the walk's record
 * stands until the replay assigns it). */
async function captureId(tx: IDBTransaction, ns: string, old: string | undefined, jp: string, id: string, kind: Entry["kind"], n: { requests: number; forgot?: Promise<number | undefined> }, back = false, view?: number) {
  const ev = await entriesOf(tx), j = tx.objectStore("adoptJournal");
  n.requests += 2;
  const had = (await req(j.get([jp, id]))) as JournalRecord | undefined;
  if (had) {
    if (back && !had.back && !had.gone) j.put({ ...had, back: true });
    if (had.gone && view !== undefined) j.put({ ...had, view });
    return;
  }
  const e = await ev.byIdent(id);
  if (!e) {
    n.requests++;
    // (gone with a folder deleted for good here, whose own record says it: the least any of those still to go had read)
    const said = view ?? (await (n.forgot ??= forgotAt(tx, ns)));
    j.put({ ns: jp, id, parent: "~gone", name: "", kind, trashed: false, gone: true, ...(said !== undefined ? { view: said } : {}) } satisfies JournalRecord);
    return;
  }
  n.requests++;
  const rec = await stateRecord(ev, jp, e, n);
  // (its folder deleted by another device since, while it was left here for a change of its own: the folder that change
  // names, if it is still in Trash, for the change brings it back)
  if (e.kind === "file" && !rec.parent && !e.trashed && parentOf(e.path) !== "/") {
    n.requests += 2;
    const last = ((await req(tx.objectStore("outbox").index("byIdent").getAll([ns, id]))) as OutboxRecord[]).sort((a, b) => b.dseq - a.dseq)[0]?.op.parent;
    if (last && (await ev.byIdent(last))?.kind === "folder") rec.parent = last;
  }
  const bases = e.kind === "file" ? await basesOf(tx, ns, old, id, n, { sha256: e.sha256, jp }) : undefined;
  j.put({ ...rec, ...(bases ? { bases } : {}), ...(back ? { back } : {}) } satisfies JournalRecord);
  // (its folders, to the root: a folder made or moved here and not yet confirmed is where its entries go)
  if (e.trashed) return;
  for (let p = parentOf(e.path); p !== "/" && p !== TRASH; p = parentOf(p)) {
    n.requests += 2;
    const f = await ev.get(p);
    if (!f?.ident) break;
    if ((await req(j.getKey([jp, f.ident]))) !== undefined) break;
    n.requests++;
    j.put(await stateRecord(ev, jp, f, n));
  }
}

/**
 * One capture transaction (D6 r3, A3, A4).  Steps, each resumable from its position:
 * - records: the replaced records (dseq < server_next, in dseq order) and their folders;
 * - journals: the earlier journals' undrained records (the active reissue journal, and the first sync's);
 * - close: W1 the latest op, W0 the scan watermark, in one short transaction holding the workspace's lock;
 * - replay: the ops in (W0, W1], 500 a transaction, own intents only (wireOf's rule): each one's identity assigned
 *   from its `after` (null: gone).
 * Returns whether the capture is done.
 */
export async function captureStep(w: Workspace, ns: string, gen: number, lease?: number): Promise<boolean> {
  const p0 = await passOf(w, ns);
  if (p0?.gen !== gen || p0.phase !== "capture") return true;
  if (p0.at?.step === "close") {
    // (the boundary: inside the lock, every local change's op is either at most W1 or after it)
    await w.locked(() => inTx(w.ws, [META, "ops"], "readwrite", async (tx) => {
      const meta = tx.objectStore(META), p = await passIn(meta, ns, gen, "capture", lease);
      // (closed already: its replay goes on from where it is)
      if (p?.at?.step !== "close") return;
      const W1 = await new Promise<number>((ok, no) => { const c = tx.objectStore("ops").openKeyCursor(null, "prev"); c.onsuccess = () => ok((c.result?.key as number | undefined) ?? 0); c.onerror = () => no(c.error); });
      const W0 = ((await req(meta.get(`sync:${ns}:scanned`))) as number | undefined) ?? W1;
      meta.put({ ...p, W0, W1, at: { step: "replay", seq: W0 } }, passKey(ns));
    }));
    return false;
  }
  return inTx(w.ws, [META, "outbox", "entries", "adoptJournal", "ops", "pending", "syncIndex"], "readwrite", async (tx) => {
    const meta = tx.objectStore(META);
    const p = await passIn(meta, ns, gen, "capture", lease);
    if (!p) return true;
    // (come to its boundary meanwhile: taken by the next step, inside the lock)
    if (p.at?.step === "close") return false;
    const jp = journalPrefix(ns, p.gen), n = { requests: 3 };
    // (the journal still draining, if any: an earlier pass's reissue journal, or the first sync's adoption journal)
    const active = (await req(meta.get(journalKey(ns)))) as string | undefined;
    // (at "replay" before the records and journals were all gone through: the late closing of a build before this one, with
    // its W0 and W1.  From the records again: what is in the journal already stays)
    const at = placeIn(p, p.whole ? ["records", "journals", "replay"] : ["records", "journals"], { step: "records", dseq: 0 });
    // (a notebook kept off sync, which only a tab of an older build's ops name: left out)
    const kept = await keptOut(tx, ns);
    n.requests += 1 + (kept.size && 2 + 3 * kept.size);
    bump(p, "capture");
    if (at.step === "records") {
      const lo = (at.dseq ?? 0) + 1;
      const recs = lo <= p.serverNext - 1 ? ((await req(tx.objectStore("outbox").getAll(IDBKeyRange.bound([ns, lo], [ns, p.serverNext - 1]), REBUILD.page))) as OutboxRecord[]) : [];
      n.requests++;
      for (const r of recs) {
        if (n.requests > REBUILD.requests - 40) break;
        at.dseq = r.dseq;
        // (a release's or a key declaration's record is of no entry: nothing to capture; `retire` sees to it)
        if (isRelease(r) || isDocKey(r)) continue;
        if (!kept.has(r.id)) await captureId(tx, ns, active, jp, r.id, r.op.kind, n, takenBack((p.backs ??= []), r.op), r.op.view);
        p.captured = true;
      }
      if (recs.length === 0 || (recs.length < REBUILD.page && at.dseq === recs[recs.length - 1].dseq)) Object.assign(at, { step: "journals", key: "", dseq: undefined });
    } else if (at.step === "journals") {
      const prefixes = active ? [active] : [];
      if (!prefixes.length) {
        Object.assign(at, { step: p.captured ? "close" : "skip", key: undefined });
        p.whole = true;
        if (!p.captured) {
          meta.put({ ...p, phase: "done", at: undefined }, passKey(ns));
          cut("capture");
          return true;
        }
        meta.put({ ...p, at }, passKey(ns));
        cut("capture");
        return false;
      }
      const [which, from] = (at.key ?? "").includes("\u0001") ? (at.key as string).split("\u0001") : [prefixes[0], ""];
      const j = tx.objectStore("adoptJournal");
      const recs = (await req(j.getAll(IDBKeyRange.bound([which, from], [which, "\uffff"], true), REBUILD.page))) as JournalRecord[];
      n.requests++;
      let last = from;
      for (const r of recs) {
        if (n.requests > REBUILD.requests - 40) break;
        last = r.id;
        if (isEcho(r.id) || isPlace(r.id) || r.sent) continue;
        const at0 = r.back && r.kind === "folder" ? await (await entriesOf(tx)).byIdent(r.id) : undefined;
        if (at0) (p.backs ??= []).push(at0.trashed?.from ?? at0.path);
        await captureId(tx, ns, active, jp, r.id, r.kind, n, r.back, r.view);
        p.captured = true;
      }
      if (recs.length < REBUILD.page && (recs.length === 0 || last === recs[recs.length - 1].id)) {
        const i = prefixes.indexOf(which);
        if (i + 1 < prefixes.length) at.key = prefixes[i + 1] + "\u0001";
        else {
          Object.assign(at, { step: p.captured ? "close" : "skip", key: undefined });
          p.whole = true;
        }
      } else at.key = which + "\u0001" + last;
      if ((at.step as string) === "skip") {
        // (nothing replaced, nothing undrained: no capture, the watermark stays; straight to done)
        meta.put({ ...p, phase: "done", at: undefined }, passKey(ns));
        cut("capture");
        return true;
      }
    } else if (at.step === "replay") {
      // (an empty (W0, W1]: nothing logged since the watermark)
      const ops = (at.seq ?? 0) < p.W1! ? ((await req(tx.objectStore("ops").getAll(IDBKeyRange.bound(at.seq ?? 0, p.W1!, true, false), REBUILD.replayPage))) as Op[]) : [];
      const j = tx.objectStore("adoptJournal");
      // (a file's bases, read once a page, then each op's own added: #22836)
      const known = new Map<string, string[] | undefined>();
      let stopped = false;
      for (const o of ops) {
        if ((stopped = n.requests > REBUILD.requests - 40)) break;
        at.seq = o.seq;
        // (the person's "delete old versions", which the scan would have come to: what it releases, as the scan finds it
        // (sync-outbox.ts), by the log just read; an edit of this device's not there yet is no version they saw)
        if (o.op === "dropVersions" && !o.partial && o.viewNs === ns && (await req(meta.getKey(passSealedKey(ns)))) !== undefined) {
          const gp = genPrefix(ns, p.gen), below = ((await req(meta.get(`sync:${ns}:dseq`))) as number | undefined) ?? 1;
          const pairs = await historyUnder(meta, idbStore(tx, gp), gp, o.path, o.keep ?? 0, { view: o.view ?? 0, device: ns.split(":")[2], dseqBelow: below, ...(o.fids ? { fids: o.fids } : {}) });
          if (pairs.length) {
            const had = ((await req(meta.get(passReleasesKey(ns)))) as ReleaseRefused[] | undefined) ?? [];
            meta.put([...had, { pairs, retried: false, person: true, at: ((await req(meta.get(passCursorKey(ns)))) as number | undefined) ?? 0, checked: true } satisfies ReleaseRefused], passReleasesKey(ns));
          }
          continue;
        }
        // (own intents only: what the server applied, and ops without an identity yet pass (D6 r4))
        if (wireOf(o, 0) === null) continue;
        const id = (o.after?.id ?? o.fid ?? o.ref)!;
        if (kept.has(id)) continue;
        n.requests++;
        if (o.after === null) {
          known.set(id, undefined);
          j.put({ ns: jp, id, parent: "~gone", name: "", kind: o.kind, trashed: false, gone: true, ...(o.view !== undefined && o.viewNs === ns ? { view: o.view } : {}) } satisfies JournalRecord);
          continue;
        }
        const a = o.after!;
        n.requests++;
        const back = takenBack((p.backs ??= []), o) || !!((await req(j.get([jp, id]))) as JournalRecord | undefined)?.back;
        let from: string | undefined;
        if (a.trashed) { n.requests++; from = (await (await entriesOf(tx)).byIdent(id))?.trashed?.from; }
        if (a.kind === "file") {
          if (!known.has(id)) {
            n.requests++;
            const had = (await req(j.get([jp, id]))) as JournalRecord | undefined;
            known.set(id, had && !had.gone ? had.bases : await basesOf(tx, ns, active, id, n));
          }
          if (editsBytes(o)) known.set(id, withBase(known.get(id), o.base));
        }
        const bases = known.get(id);
        j.put({ ns: jp, id, parent: a.parent ?? "", name: a.name, kind: a.kind, ...(a.kind === "file" ? { sha256: a.sha256, size: a.size } : {}), trashed: a.trashed, ...(bases ? { bases } : {}), ...(from ? { from } : {}), ...(back ? { back } : {}) } satisfies JournalRecord);
      }
      if ((ops.length < REBUILD.replayPage && !stopped) || at.seq === p.W1) {
        meta.put({ ...p, phase: "done", at: undefined }, passKey(ns));
        cut("capture");
        return true;
      }
    }
    cut("capture");
    meta.put({ ...p, at }, passKey(ns));
    return false;
  }, RELAXED);
}

// ---- done

/**
 * `done`: ONE transaction, a compare-and-swap on the obligation (D6 r3, D7 r2).  n still n0: the active generation
 * switches to the pass's, the old one to the cleanup list; the live cursor is the pass's; the scan watermark W1 if a
 * capture ran, and the pass's journal is the active one.  Otherwise the pass's generations go to the cleanup list and
 * the pass is dropped: nothing live was touched, so this is pure deletion.  The flag stays set either way: only the
 * announce's ack clears it.
 */
export async function done(w: Workspace, ns: string, gen: number, lease?: number): Promise<"committed" | "failed" | "wait" | "passed"> {
  return inTx(w.ws, [META, "entries", "syncIndex", "outbox", "fileBytes", "versions", "versionBytes"], "readwrite", async (tx) => {
    const meta = tx.objectStore(META), st = tx.objectStore("entries");
    const p = await passIn(meta, ns, gen, "done", lease);
    // (switched already: once more would put the generation now in use on the cleanup list)
    if (!p) return "passed";
    // (that late write of a build before this one (placeIn), here: W1 moved on past what was captured.  The capture
    // replays from the watermark again, or the scan would pass over the edits between)
    if (p.at?.step === "replay") {
      meta.put({ ...p, phase: "capture" } satisfies Pass, passKey(ns));
      return "passed";
    }
    // (D11 r4 §4: the timed interval starts with no entries record pending: a local large move made since `stage`
    // is waited for (its own 300 s), this compare-and-swap retried after it; a published plan likewise)
    FENCE_READ.add(tx);
    const rw = (await req(st.get(RW))) as ERecord | undefined;
    if (rw && (rw.kind === "local" || rw.published)) return "wait";
    const flag = (await req(meta.get(rebuildKey(ns)))) as Obligation | undefined;
    const clean = ((await req(meta.get(cleanKey(ns)))) as string[] | undefined) ?? [];
    const jp = journalPrefix(ns, p.gen);
    cut("done");
    if (!flag || flag.n !== p.n0) {
      meta.put([...clean, ...genRows(genPrefix(ns, p.gen)), "j:" + jp], cleanKey(ns));
      dropPass(meta, ns);
      return "failed";
    }
    const old = ((await req(meta.get(genKey(ns)))) as number | undefined) ?? 0;
    meta.put(p.gen, genKey(ns));
    // (the replaced generation's view work superseded, in this transaction (r5 §4, N6 §3): its replay marker, its
    // debts, an unpublished plan; this pass's view recomputes every identity)
    const mk = (await req(meta.get(markerKey(ns)))) as Marker | undefined;
    if (mk && mk.gen !== genPrefix(ns, p.gen)) meta.delete(markerKey(ns));
    meta.delete(IDBKeyRange.bound(`sync:${ns}:debt:`, `sync:${ns}:debt;`, false, true));
    meta.delete(`sync:${ns}:moreDebts`);
    // (and what that one couldn't place)
    meta.delete(unplacedKeys(ns));
    if (rw && !rw.published) {
      st.delete(RW);
      st.delete(IDBKeyRange.bound(`${MAPS}${rw.rid}/`, `${MAPS}${rw.rid}0`, false, true));
      st.delete(queueKey(rw.rid));
    }
    // (with it, its large forget's ledgers, if any (N6 §3): cleaned with their generation)
    meta.put([...clean, ...genRows(genPrefix(ns, old))], cleanKey(ns));
    const shown = ((await req(meta.get(cursorKey(ns)))) as number | undefined) ?? 0;
    meta.put((await req(meta.get(passCursorKey(ns)))) ?? 0, cursorKey(ns));
    // (sealed: what the pass verified goes with its index and its cursor, and this device's envelope chain goes on from
    // its newest op in that log, whatever this device took to be the last.  None verified: a log with no sealed op)
    const verified = (await req(meta.get(passSealedKey(ns)))) as { devices?: Record<string, SealedPrev> } | undefined;
    // (a text of this device's that no file there has: kept, as its ordinary page would.  One whose record is still here goes
    // up again with this pass's journal)
    const skipped: SyncOp[] = [];
    for (const o of ((await req(meta.get(passSkippedKey(ns)))) as SyncOp[] | undefined) ?? []) if ((await req(tx.objectStore("outbox").getKey([ns, o.dseq]))) === undefined) skipped.push(o);
    if (skipped.length) await noteNoCopy(tx, ns, idbStore(tx, genPrefix(ns, p.gen)), w.device, skipped, skipped.map(() => ({ skipped: "" }) as unknown as Outcome));
    meta.delete(passSkippedKey(ns));
    if (verified) meta.put(verified, sealedPullKey(ns));
    else meta.delete(sealedPullKey(ns));
    rechain(meta, ns, verified?.devices?.[ns.split(":")[2]]);
    await releaseAgain(meta, ns, ((await req(meta.get(passReleasesKey(ns)))) as ReleaseRefused[] | undefined) ?? []);
    meta.delete(passReleasesKey(ns));
    const next: Pass = { ...p, shown, phase: "view", at: { step: "gone", key: "" } };
    if (p.captured) {
      // (the local ops past the old watermark go up through this journal, not as records of their own: their ledger
      // answer is the rebuild's, task #14 delta 1 r2)
      if (p.W0 !== undefined && p.W1 !== undefined) await noteSkip(meta, ns, p.W0, p.W1, flag.why);
      meta.put(p.W1, `sync:${ns}:scanned`);
      const active = (await req(meta.get(journalKey(ns)))) as string | undefined;
      if (active) next.oldJournal = active;
      meta.put(jp, journalKey(ns));
      // (the drain's position goes with the switch: the new journal is walked from its start (CORR-PR65-IMPL-1))
      meta.delete(journalKey(ns) + ":at");
    }
    meta.put(next, passKey(ns));
    return "committed";
  });
}

// ---- view

type Look = { id: string; gone?: true; lastPath?: string; by?: number; over?: string; since?: string[]; unsure?: true; own?: true };
/** The entries after identity `at` in their order (at most REBUILD.goneLook), and what the index has of each: as far as both
 * were read (`to`, undefined with none left). */
async function lookOn(tx: IDBTransaction, gp: string, at: string): Promise<{ here: Map<string, Entry>; rows: Map<string, Look>; to?: string }> {
  const ents = (await req(tx.objectStore("entries").index("byIdent").getAll(IDBKeyRange.lowerBound(at, true), REBUILD.goneLook))) as Entry[];
  if (!ents.length) return { here: new Map(), rows: new Map() };
  const last = ents[ents.length - 1].ident!, most = 4 * REBUILD.goneLook;
  const rows = (await req(tx.objectStore("syncIndex").getAll(IDBKeyRange.bound([gp, at], [gp, last], true), most))) as Look[];
  const to = rows.length === most && rows[most - 1].id < last ? rows[most - 1].id : last;
  return { here: new Map(ents.filter((e) => e.ident! <= to).map((e) => [e.ident!, e])), rows: new Map(rows.map((r) => [r.id, r])), to };
}

/** What the log says was deleted for good, gone here too, before anything is placed (one deleted there may have the name of one
 * made since): by an ordinary page's rules (sync-confirmed.ts keepOvertaken), from what its gone row says.
 * - One in the rebuild's journal stays, and goes up.  What is in a folder there is made again with it only if the person here
 *   took that back from Trash: any other change to it, or in it, brings nothing back.
 * - One deleted though in place (`over`) is made again, if it is in place here too with the text it had then.  Not a text written since, there or here: that write's copy has it.
 * - One of a large deletion of something in place (`unsure`) stays, listed, as nothing says which of those it was.
 * - Any other goes; a folder that still holds something is looked at again at the end (placeAgain).
 * One page: at most REBUILD.gonePage of them.  Returns what went. */
async function goneStep(w: Workspace, tx: IDBTransaction, ns: string, p: Pass, cap: number): Promise<{ ops: Op[]; gone: Entry[] }> {
  const meta = tx.objectStore(META), gp = genPrefix(ns, p.gen), jp = journalPrefix(ns, p.gen), ev = await entriesOf(tx);
  const { here, rows, to } = await lookOn(tx, gp, p.at?.key ?? "");
  if (to === undefined) { meta.put({ ...p, at: { step: "place", key: "" } }, passKey(ns)); return { ops: [], gone: [] }; }
  const all = [...rows.values()].filter((r) => r.gone && here.has(r.id)), page = all.slice(0, REBUILD.gonePage);
  const index = tx.objectStore("syncIndex"), j = tx.objectStore("adoptJournal"), look = new Map<string, Look>(), back = new Set<string>(), dirs = new Set<string>();
  const journaled = page.length > 0 && ((await req(j.count(IDBKeyRange.bound([jp, ""], [jp, "\uffff"])))) as number) > 0;
  const mine = async (id: string) => (journaled ? ((await req(j.get([jp, id]))) as JournalRecord | undefined) : undefined);
  // (brought back too late here, by the log: that very one; or what it was in as the same deletion took them)
  const tops = new Map<string, Promise<boolean>>();
  const isBack = (by: number | undefined, path: string) => {
    const k = backId(by, path);
    if (!tops.has(k)) tops.set(k, req(index.getKey([backNs(gp), k])).then((x) => x !== undefined));
    return tops.get(k)!;
  };
  const brought = async (id: string) => {
    const r = look.get(id)!;
    // (a deletion of this device's own: what is still here in place isn't what the person deleted)
    if (r.own) return true;
    for (let d = r.lastPath!; d !== "/" && d !== TRASH; d = parentOf(d)) if (await isBack(r.by, d)) return true;
    return false;
  };
  for (const r of page) {
    // (the folders it is in here that are gone there too, or in Trash, but brought back here: in the log, or by the journal)
    for (let d = parentOf(here.get(r.id)!.path); d !== "/" && !dirs.has(d); d = parentOf(d)) {
      dirs.add(d);
      const id = (await ev.get(d))?.ident, there = id ? ((await req(index.get([gp, id]))) as (Look & { path?: string }) | undefined) : undefined;
      if (!there || (!there.gone && !within(there.path!, TRASH))) continue;
      const late = !!there.gone && (await isBack(there.by, there.lastPath!)), m = late ? undefined : await mine(id!);
      if (late || (m?.back && !m.trashed)) back.add(id!);
    }
    if (!r.unsure && !(await mine(r.id))) look.set(r.id, r);
  }
  const ids = [...look.keys()], store = idbStore(tx, gp);
  await unnoteAgain(tx, ns, ids);
  await keepOvertaken(tx, ns, store, ids, [...back].map((fid) => ({ op: "restore", fid })), (_was, id) => {
    const { over, own } = look.get(id)!, e = here.get(id)!;
    return own || (over !== undefined && (e.kind !== "file" || e.sha256 === over)) ? true : "goes";
  }, brought, (id) => { const e = here.get(id)!; return e.kind === "file" && !!e.sha256 && !!look.get(id)!.since?.includes(e.sha256); });
  // (what is made again, or has something of its own still to go, is left by the view, which looks for that)
  const v = ids.length ? await applyView({ w, tx, ns, store, journalNs: jp, cap, replacedBelow: p.serverNext, notEmpty: (id) => laterGone(meta, ns, id) }, ids) : { ops: [], gone: [] as Entry[] };
  meta.put({ ...p, at: { step: "gone", key: page.length < all.length ? page[page.length - 1].id : to } }, passKey(ns));
  return { ops: v.ops, gone: v.gone };
}

/** One view page (D6 r4), the view recomputed against the now-active index and applied, never deleting, the position in the
 * same transaction.  Returns whether the walk is done.  Its steps:
 * - gone: those of goneStep;
 * - place: what the index has, REBUILD.page rows in the order of their paths: a folder before what is in it, so that each is
 *   put in its own folder;
 * - rest: what is here and isn't in the index, at most REBUILD.page. */
export async function viewStep(w: Workspace, ns: string, gen: number, lease?: number): Promise<{ done: boolean; ops: Op[]; listed: [string, ListedWhy][] }> {
  const cap = await capNow();
  const r = await w.locked(() => inTx(w.ws, [...new Set([...VIEW_STORES, "syncIndex", META])], "readwrite", async (tx) => {
    const meta = tx.objectStore(META), p = await passIn(meta, ns, gen, "view", lease);
    if (!p) return { done: true, ops: [], listed: [], gone: [] };
    await notOver(tx, ns);
    if (p.at?.step === "gone") {
      bump(p, "view");
      const g = await goneStep(w, tx, ns, p, cap);
      cut("view");
      return { done: false, ops: g.ops, listed: [], gone: g.gone };
    }
    const gp = genPrefix(ns, p.gen), step = p.at?.step === "rest" ? "rest" : "place", at = (p.at?.step === step && p.at.key) || "";
    let ids: string[], next: NonNullable<Pass["at"]> | undefined;
    const rows = new Map<string, SyncEntry>(), skip = new Set<string>();
    // (D11 r4 §4: a lift of more than D11.chunk entries is never made here: a debt (one row), replayed after resume;
    // identities in a deferred range passed over)
    const deferred = p.deferred ?? [];
    if (step === "place") {
      // (one past the page, to know whether this page is the last)
      const got = (await req(tx.objectStore("syncIndex").index("byKey").getAll(IDBKeyRange.bound([gp, at], [gp, "\uffff"], true), REBUILD.page + 1))) as (SyncEntry & { ns: string; key: string; parentKey: string })[];
      const page = got.slice(0, REBUILD.page);
      for (const { ns: _n, key, parentKey: _p, ...e } of page) {
        rows.set(e.id, e as SyncEntry);
        if (deferred.some((d) => key === d || key.startsWith(d + "/"))) skip.add(e.id);
      }
      ids = page.map((e) => e.id);
      next = got.length > REBUILD.page ? { step, key: page[page.length - 1].key } : { step: "rest", key: "" };
    } else {
      const { here, rows: known, to } = await lookOn(tx, gp, at), all = [...here.keys()].filter((id) => { const x = known.get(id); return !x || x.gone; });
      ids = all.slice(0, REBUILD.page);
      next = to === undefined ? undefined : { step, key: ids.length < all.length ? ids[ids.length - 1] : to };
    }
    const debts = new Set<string>();
    const v = ids.length ? await applyView({ w, tx, ns, store: idbStore(tx, gp), journalNs: journalPrefix(ns, p.gen), cap, keepGone: true, settle: true, prefetch: { ids, prefix: gp, rows }, replacedBelow: p.serverNext, large: { chunk: D11.chunk, debt: (it) => debts.add(it.id), deferred: (id) => skip.has(id) } }, ids) : { ops: [], gone: [] as Entry[], listed: [] };
    if (debts.size) {
      let nd = (await req(meta.count(IDBKeyRange.bound(`sync:${ns}:debt:`, `sync:${ns}:debt;`, false, true)))) as number;
      for (const id of debts) {
        const c = (await req(tx.objectStore("syncIndex").get([gp, id]))) as { key?: string } | undefined;
        if (!c?.key || deferred.includes(c.key)) continue;
        deferred.push(c.key);
        // (at the cap: one "more debts" row, replayed after resume as a walk of the whole generation (r6))
        if (nd < D11.debts) meta.put(c.key, `sync:${ns}:debt:${String(nd++).padStart(4, "0")}`);
        else meta.put(true, `sync:${ns}:moreDebts`);
      }
      p.deferred = deferred;
    }
    bump(p, "view");
    cut("view");
    meta.put(next ? { ...p, at: next } : { ...p, phase: "retire", at: { step: "echoes", key: "" } }, passKey(ns));
    return { done: !next, ops: v.ops, listed: v.listed, gone: v.gone };
  }, RELAXED));
  if (r.gone.length) await w.dropContents(r.gone, "free").catch((err) => console.warn("sync: dropping forgotten contents:", err));
  return r;
}

// ---- retire

/**
 * One retire transaction (D6 r3, r5): its steps, each a page of at most REBUILD.page records:
 * - echoes: the staged confirmations applied: each matched record removed, its pin released (Outbox semantics);
 * - replaced: the records with dseq < server_next left, removed, each pin handed to the pass's journal record of its
 *   identity when that record wants the same bytes, else released; the identity's pending state cut at W1 (A3);
 * - old: the earlier journals' undrained records removed the same way (their prefix then to the cleanup list).
 * Returns whether retire is done (the phase then `announce`, with through = server_next - 1).
 */
const TEXTS = new Set(["create", "write", "adopt"]);
export async function retireStep(w: Workspace, ns: string, gen: number, lease?: number): Promise<boolean> {
  const r = await inTx(w.ws, ["outbox", "adoptJournal", "syncLedger", "syncIndex", ...RELEASE_STORES], "readwrite", async (tx) => {
    const meta = tx.objectStore(META), out = tx.objectStore("outbox"), j = tx.objectStore("adoptJournal"), pins = tx.objectStore("pins");
    const p = await passIn(meta, ns, gen, "retire", lease);
    if (!p) return true;
    // (the ledger (task #14): an echo's record confirms the row it owns; a replaced record's row, and a held write's,
    // are superseded by this rebuild, only while still local or accepted)
    const lg = new LedgerTx(tx, ns);
    const why = (((await req(meta.get(rebuildKey(ns)))) as Obligation | undefined)?.why) ?? "invalid";
    const jp = journalPrefix(ns, p.gen);
    const at = placeIn(p, ["echoes", "replaced", "old"], { step: "echoes", key: "" });
    const totalsKey = `sync:${ns}:outbox`;
    const t = { count: 0, bytes: 0, charged: 0, ...((await req(meta.get(totalsKey))) as object | undefined) } as { count: number; bytes: number; charged: number };
    const scanned = (await req(meta.get(`sync:${ns}:scanned`))) as number | undefined;
    bump(p, "retire");
    // (pending states exist only for identities with local changes: their keys read once a page when there are few,
    // so a record without one costs no request for it)
    const npend = (await req(tx.objectStore("pending").count())) as number;
    const pendKeys = npend <= 2_000 ? new Set((await req(tx.objectStore("pending").getAllKeys())) as string[]) : null;
    /** A record removed: its totals, its pin handed to `to` (a journal record wanting its bytes) or released. */
    const remove = async (rec: OutboxRecord, keepFor?: JournalRecord, echoed = false) => {
      const own = ownedSeq(rec);
      if (own !== undefined) {
        if (echoed) await lg.decide(own, rec.dseq, "confirmed");
        else await lg.supersede(own, why);
      }
      out.delete([ns, rec.dseq]);
      t.count--;
      t.bytes -= recordBytes(rec);
      t.charged -= chargeOf(rec);
      // (a release or a key declaration is of no entry.  One the log doesn't have: the person's release is made again from
      // the index as it is now; a sweep finds its own again; a declaration's page is told (sync-client.ts dkSettle))
      if (isRelease(rec)) {
        await releaseGone(meta, ns, rec.dseq);
        if (rec.person && !echoed) await releaseAgain(meta, ns, [{ pairs: rec.op.releases ?? [], retried: !!rec.retry, person: true, at: rec.at ?? 0, checked: true }]);
        return;
      }
      if (isDocKey(rec)) return;
      if (rec.pin !== undefined) {
        const pin = (await req(pins.get([rec.id, rec.pin]))) as Pin | undefined;
        if (pin && pin.owner?.ns === ns && pin.owner.dseq === rec.dseq) {
          if (keepFor && !keepFor.gone && keepFor.sha256 === pin.sha256) pins.put({ ...pin, owner: { ns: keepFor.ns, dseq: 0 } } satisfies Pin);
          else await release(tx, { ...pin, owner: undefined });
        }
      }
      if (pendKeys && !pendKeys.has(rec.id)) return;
      const pd = await pendingOf(tx, rec.id), st = { ...stateOf(pd, ns) };
      if (st.heldSeq !== undefined) await lg.supersede(st.heldSeq, why);
      delete st.heldSeq;
      if (st.allocated?.dseq === rec.dseq) delete st.allocated;
      if (st.acceptedTip?.dseq === rec.dseq) delete st.acceptedTip;
      delete st.held;
      delete st.successor;
      delete st.fromTrash;
      delete st.again;
      delete st.goes;
      delete st.unsent;
      // (never past what is scanned, which is at W1 or after it since `done`: that late write could move W1 on too, and an
      // edit made since the capture would count as sent)
      if (p.W1 !== undefined) st.cutoff = Math.max(st.cutoff ?? 0, Math.min(p.W1, scanned ?? p.W1));
      putPending(tx, pd, ns, st, scanned);
    };
    // (a page takes REBUILD.page items across its steps, in order; each step's read asks for one more than the room
    // left, so a step that ends is passed at once, and a page with no room left only peeks: the walk ends on its
    // last full page, never an empty one)
    let fin = false, room = REBUILD.page;
    while (at.step !== "end") {
      if (at.step === "echoes") {
        const echoes = (await req(j.getAll(IDBKeyRange.bound([jp, at.key || "e:"], [jp, "e:\uffff"], !!at.key), room + 1))) as { id: string; dseq: number; seq: number }[];
        // (their records read by one range: staged in dseq order)
        const page = echoes.slice(0, room);
        const byDseq = new Map(page.length ? ((await req(out.getAll(IDBKeyRange.bound([ns, page[0].dseq], [ns, page[page.length - 1].dseq])))) as OutboxRecord[]).map((r) => [r.dseq, r]) : []);
        for (const e of page) {
          const rec = byDseq.get(e.dseq);
          if (rec) await remove(rec, undefined, true);
          j.delete([jp, e.id]);
          at.key = e.id;
        }
        const took = Math.min(room, echoes.length);
        room -= took;
        if (echoes.length > took) break;
        Object.assign(at, { step: "replaced", dseq: 0, key: undefined });
      } else if (at.step === "replaced") {
        const lo = (at.dseq ?? 0) + 1;
        const recs = lo <= p.serverNext - 1 ? ((await req(out.getAll(IDBKeyRange.bound([ns, lo], [ns, p.serverNext - 1]), room + 1))) as OutboxRecord[]) : [];
        for (const rec of recs.slice(0, room)) {
          // (its journal record read only when it has bytes to hand over)
          const jr = rec.pin !== undefined ? ((await req(j.get([jp, rec.id]))) as JournalRecord | undefined) : undefined;
          await remove(rec, jr);
          // (a later write of its file, in the queue already, was made from this one, which the server never had: from what
          // this one was made from, then, or it would be taken for another device's, and kept beside the file)
          if (rec.op.sha256 && TEXTS.has(rec.op.op)) {
            const next = ((await req(out.index("byIdent").getAll([ns, rec.id]))) as OutboxRecord[]).filter((r) => r.dseq > rec.dseq && r.op.sha256 && TEXTS.has(r.op.op)).sort((a, b) => a.dseq - b.dseq)[0];
            // (unless the server has that very text by now, from another device: then it was made from that, as it says)
            const there = next?.op.op === "write" && next.op.base === rec.op.sha256 ? ((await req(tx.objectStore("syncIndex").get([genPrefix(ns, p.gen), rec.id]))) as { sha256?: string } | undefined)?.sha256 : undefined;
            if (next?.op.op === "write" && next.op.base === rec.op.sha256 && there !== rec.op.sha256) {
              // (the page's own object of it, if it goes too)
              const r = recs.find((x) => x.dseq === next.dseq) ?? next, was = [recordBytes(r), chargeOf(r)], { base: _b, ...op } = r.op;
              r.op = rec.op.base === undefined ? op : { ...op, base: rec.op.base };
              out.put(r);
              t.bytes += recordBytes(r) - was[0];
              t.charged += chargeOf(r) - was[1];
            }
          }
          at.dseq = rec.dseq;
        }
        const took = Math.min(room, recs.length);
        room -= took;
        if (recs.length > took) break;
        Object.assign(at, { step: p.oldJournal ? "old" : "end", key: "", dseq: undefined });
      } else if (at.step === "old") {
        const old = p.oldJournal!;
        const recs = (await req(j.getAll(IDBKeyRange.bound([old, at.key ?? ""], [old, "\uffff"], !!at.key), room + 1))) as JournalRecord[];
        for (const r of recs.slice(0, room)) {
          // (an undrained record's pin (C3: the journal owns its records' pins until they drain), handed on or released)
          const owned = r.sha256 ? ((await req(pins.getAll(IDBKeyRange.bound([r.id, -Infinity], [r.id, Infinity])))) as Pin[]).filter((x) => x.owner?.ns === old) : [];
          if (owned.length) {
            const mine = (await req(j.get([jp, r.id]))) as JournalRecord | undefined;
            for (const pin of owned) {
              if (mine && !mine.gone && mine.sha256 === pin.sha256) pins.put({ ...pin, owner: { ns: jp, dseq: 0 } } satisfies Pin);
              else await release(tx, { ...pin, owner: undefined });
            }
          }
          j.delete([old, r.id]);
          at.key = r.id;
        }
        const took = Math.min(room, recs.length);
        room -= took;
        if (recs.length > took) break;
        Object.assign(at, { step: "end", key: undefined });
      }
    }
    if (at.step === "end") {
      fin = true;
      const clean = ((await req(meta.get(cleanKey(ns)))) as string[] | undefined) ?? [];
      // (the old journal's prefix to the cleanup list; an uncaptured pass's journal (staged echoes only) too)
      const more = [...(p.oldJournal ? ["j:" + p.oldJournal] : []), ...(!p.captured ? ["j:" + jp] : [])];
      if (more.length) meta.put([...clean, ...more], cleanKey(ns));
      meta.put({ ...p, phase: "announce", at: undefined, through: p.serverNext - 1 }, passKey(ns));
    } else meta.put({ ...p, at }, passKey(ns));
    meta.put(t, totalsKey);
    await lg.finish();
    cut("retire");
    return fin;
  }, RELAXED);
  afterReleases(w);
  return r;
}

// ---- announce

/**
 * The announce's ack (plan-sync-rebuilt r3 §4), ONE transaction: the acknowledged floor recorded, kept whatever
 * happens next; then, only if the obligation counter is still the `n0` this pass's `done` serviced, the flag cleared
 * and the pass ended (sending resumes).  Otherwise the flag stays, and another pass runs.
 * A later pass (its own announce answered on the next connection already) is left as it is, with its flag.
 */
export async function acked(w: Workspace, ns: string, gen: number, floor: number, lease?: number): Promise<"resumed" | "again"> {
  return inTx(w.ws, [META, "entries"], "readwrite", async (tx) => {
    const meta = tx.objectStore(META);
    await underLease(meta, ns, lease);
    const p = (await req(meta.get(passKey(ns)))) as Pass | undefined;
    const prev = (await req(meta.get(floorKey(ns)))) as number | undefined;
    meta.put(Math.max(prev ?? 0, floor), floorKey(ns));
    if (p && p.gen !== gen) return "again";
    // (D11 r4 §4: the view's debts, replayed after resume as one logical move, its own deadline; a later confirmed
    // page waits for it (r5 §4))
    const debts = (await req(meta.getAll(IDBKeyRange.bound(`sync:${ns}:debt:`, `sync:${ns}:debt;`, false, true)))) as string[];
    const more = (await req(meta.get(`sync:${ns}:moreDebts`))) !== undefined;
    if (p && (debts.length || more) && !(await req(meta.get(markerKey(ns))))) {
      const now = Date.now(), rid = hex(8);
      meta.put({ gen: genPrefix(ns, p.gen), rid, kind: "debts", ranges: more ? ["/"] : debts, phase: "pass", start: now, deadline: now + D11.deadlineMs, times: {} } satisfies Marker, markerKey(ns));
      meta.delete(IDBKeyRange.bound(`sync:${ns}:debt:`, `sync:${ns}:debt;`, false, true));
      meta.delete(`sync:${ns}:moreDebts`);
      FENCE_READ.add(tx);
      const st = tx.objectStore("entries");
      if ((await req(st.getKey(RW))) === undefined) st.put({ path: RW, rid, kind: "reserved", published: false, rev: 1, n: 0, fails: 0, at: now } satisfies ERecord);
    }
    dropPass(meta, ns);
    // (one that another build put in place, PASS_FORMAT: what it didn't note, one more finds)
    if (p && p.format !== PASS_FORMAT) await obligate(meta, ns, "diverged", "read back by another version of this page");
    const flag = (await req(meta.get(rebuildKey(ns)))) as Obligation | undefined;
    if (p && flag && flag.n === p.n0) {
      meta.delete(rebuildKey(ns));
      return "resumed";
    }
    return flag ? "again" : "resumed";
  });
}

/** `invalid` on the announce (through >= next_dseq: server_next was stale): the pass is ended, the flag kept, and
 * the next pass starts from `stage` with the newest welcome (its committed index stays). */
export async function announceInvalid(w: Workspace, ns: string, gen: number, lease?: number) {
  await inTx(w.ws, META, "readwrite", async (tx) => {
    const meta = tx.objectStore(META);
    await underLease(meta, ns, lease);
    if (((await req(meta.get(passKey(ns)))) as Pass | undefined)?.gen !== gen) return;
    dropPass(meta, ns);
  });
}
