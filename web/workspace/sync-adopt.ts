// The first sync's adoption journal (design/sync-client.md C3; LIMIT-SC1-R1, R3): a device's existing tree captured
// into `adoptJournal` under `<ns>#adopt`, keyed by identity, each record `{id, parent, name, kind, sha256, size,
// trashed}` with its folder's identity (never a path), then sent as `adopt` records through the bounded outbox
// (Outbox.drainJournal, the same drain as a rebuild's reissue journal).  In order, each step resumable from
// `sync:<ns>:adopt`:
//
//   start   one transaction: W0, the latest op, recorded, and the scan watermark set to it (ops after it kept); and a
//           first visit's notebook nobody has changed listed to be left out (sync-kept.ts);
//   walk    by identity, through the entries' byIdent index, 500 a transaction with its position: each record the
//           entry's state and the pin on its bytes (C2), owned by the journal until it drains;
//   close   one short transaction holding the workspace's lock: W1, the latest op;
//   replay  the ops in (W0, W1] only, 500 a transaction: each one's identity assigned from its `after` (an
//           assignment: an op the walk already saw is harmless), own intents only (wireOf's rule), none of a
//           notebook left out;
//   done    the last replay page sets the watermark to W1 and makes the journal the active one, the tree as of W1.
//
// The account socket is opened only then (sync-client.ts), so welcome's `index` is applied with the journal in the
// view (layer 2).  The scanner stays idle until the journal has drained.
import type { Entry, Op, Workspace } from "./api";
import { inTx, req } from "./db";
import { entriesOf, type EntriesView } from "./sync-rewrite";
import { TRASH, nameOf, parentOf, within } from "./paths";
import { noCopyFrom } from "./sync-nocopy";
import { wireOf } from "./sync-outbox";
import { underLease, pendingOf, pinOfCurrent, pinPresent, sameAgain, type Pin } from "./sync-pins";
import { withBase, type JournalRecord } from "./sync-view";
import { keepPicked, pickKept } from "./sync-kept";
import { keptIn } from "./sync-kept-list";

export const ADOPT = {
  /** entries a walk transaction takes at most */
  page: 500,
  /** ops a replay transaction reads at most */
  replayPage: 500,
  /** (tests: awaited before each step: walk, close, replay) */
  before: null as null | ((step: string) => Promise<void>),
};
type State = { step: "walk" | "close" | "replay"; W0: number; W1?: number; at: string | number };
const stateKey = (ns: string) => `sync:${ns}:adopt`;
export const adoptPrefix = (ns: string) => `${ns}#adopt`;
/** The latest op of the captured tree (W1): an op after it was made since. */
const capturedKey = (ns: string) => `sync:${ns}:captured`;
const META = "meta";

/** Whether `e`, in Trash here, is there for the person's own removal here (of it, or, since the capture, of the folder it is
 * in), not for another device's that this one applied (#22868).  `taken`: ops of the page being applied, whose records are
 * gone already.  A folder that was in Trash as the tree was captured doesn't count: what was in it then is known by
 * `fromTrash` (#22984), so any other `e` is there because another device moved it. */
export async function trashedHere(tx: IDBTransaction, ns: string, device: string, e: Entry, taken: readonly { device: string; op: string; fid?: string }[] = []): Promise<boolean> {
  const id = e.fid!, out = (await req(tx.objectStore("outbox").index("byIdent").getAll([ns, id]))) as { op: { op: string } }[];
  if (out.some((r) => r.op.op === "remove") || taken.some((o) => o.device === device && o.op === "remove" && o.fid === id)) return true;
  if ((await pendingOf(tx, id)).latest?.after?.trashed) return true;
  if (((await req(tx.objectStore("adoptJournal").get([adoptPrefix(ns), id]))) as JournalRecord | undefined)?.trashed) return true;
  const W1 = (await req(tx.objectStore(META).get(capturedKey(ns)))) as number | undefined;
  if (W1 === undefined) return false;
  const cut = e.path.indexOf("/", TRASH.length + 1), top = cut < 0 || !within(e.path, TRASH) ? undefined : (await (await entriesOf(tx)).get(e.path.slice(0, cut)))?.fid;
  return new Promise<boolean>((ok, no) => {
    // (the latest one there that moved either, newest first: a removal, not one taken back since.  What this device
    // applied of another's is in the log too, never to be sent)
    const c = tx.objectStore("ops").openCursor(IDBKeyRange.lowerBound(W1, true), "prev");
    c.onsuccess = () => {
      const cur = c.result, o = cur?.value as Op | undefined;
      if (!cur) return ok(false);
      if ((o!.op === "remove" || o!.op === "restore") && wireOf(o!, 0) !== null && o!.fid !== undefined && (o!.fid === id || o!.fid === top)) return ok(o!.op === "remove");
      cur.continue();
    };
    c.onerror = () => no(c.error);
  });
}

/** What the files edited here and not synced yet were made from, as this browser's sync was started over (sync-reset.ts): by
 * identity, the SHA-256 of the texts each was made from, the newest last (sync-reset.ts madeFrom).  Kept until the first sync after it has drained. */
export const MADE_FROM = "sync:madeFrom";
/** A journal record of `e`'s present state (its folder's identity, or "" for the root, or for Trash itself). A file whose
 * bytes never came here wasn't edited here (`bases` empty): the account's version of it is taken.  `from`: MADE_FROM. */
async function recordOf(ev: EntriesView, jp: string, e: Entry, from: Record<string, string[]>): Promise<JournalRecord> {
  let parent = "";
  const folder = parentOf(e.path);
  if (!e.trashed && folder !== "/" && folder !== TRASH) parent = (await ev.get(folder))?.fid ?? "";
  return { ns: jp, id: e.ident!, parent, name: nameOf(e.path), kind: e.kind, ...(e.kind === "file" ? { sha256: e.sha256, size: e.size, ...(e.remote ? { bases: [] } : Object.hasOwn(from, e.ident!) && from[e.ident!].length && !from[e.ident!].includes(e.sha256!) ? { bases: from[e.ident!] } : {}) } : {}), trashed: !!e.trashed, ...(e.trashed ? { from: e.trashed.from } : {}) };
}

/** Whether `ns` has begun syncing (its watermark is set) and its adoption, if any, is captured. */
export async function adopted(w: Workspace, ns: string): Promise<boolean> {
  return inTx(w.ws, META, "readonly", async (tx) => {
    const meta = tx.objectStore(META);
    return (await req(meta.get(`sync:${ns}:scanned`))) !== undefined && (await req(meta.get(stateKey(ns)))) === undefined;
  });
}

/** The capture run to its end (each step its own transactions, resumable after a crash), each under the lease (`underLease`). */
export async function capture(w: Workspace, ns: string, lease?: number): Promise<void> {
  // (start: W0 and the watermark, once)
  const begun = await inTx(w.ws, META, "readonly", (tx) => req(tx.objectStore(META).getKey(`sync:${ns}:scanned`)));
  const kept = begun === undefined ? await pickKept(w) : null;
  await inTx(w.ws, [META, "ops"], "readwrite", async (tx) => {
    const meta = tx.objectStore(META);
    if ((await req(meta.get(`sync:${ns}:scanned`))) !== undefined) return;
    await underLease(meta, ns, lease);
    const W0 = await new Promise<number>((ok, no) => { const c = tx.objectStore("ops").openKeyCursor(null, "prev"); c.onsuccess = () => ok((c.result?.key as number | undefined) ?? 0); c.onerror = () => no(c.error); });
    meta.put(W0, `sync:${ns}:scanned`);
    // (after a reset the log is read again from its start: this device's writes before now aren't new conflicts, #22928)
    meta.put(((await req(meta.get(`sync:${ns}:dseq`))) as number | undefined) ?? 1, noCopyFrom(ns));
    meta.put({ step: "walk", W0, at: "" } satisfies State, stateKey(ns));
    if (kept) await keepPicked(tx, kept);
  });
  const jp = adoptPrefix(ns);
  for (;;) {
    const s = (await inTx(w.ws, META, "readonly", (tx) => req(tx.objectStore(META).get(stateKey(ns))))) as State | undefined;
    if (!s) return;
    if (ADOPT.before) await ADOPT.before(s.step);
    if (s.step === "walk") {
      await inTx(w.ws, [META, "entries", "adoptJournal", "pins"], "readwrite", async (tx) => {
        const meta = tx.objectStore(META), st = tx.objectStore("entries"), j = tx.objectStore("adoptJournal");
        await underLease(meta, ns, lease);
        // (through the read model: the tree as it is after a large move being applied (D11))
        const ev = await entriesOf(tx), kept = new Set(await keptIn(meta)), from = ((await req(meta.get(MADE_FROM))) as Record<string, string[]> | undefined) ?? {};
        // (by identity: a rename or a move during the walk doesn't change an identity's place in this order, so
        // nothing is hidden or seen twice)
        const list = await new Promise<Entry[]>((ok, no) => {
          const out: Entry[] = [];
          const c = st.index("byIdent").openCursor(s.at === "" ? null : IDBKeyRange.lowerBound(s.at as string, true));
          c.onsuccess = () => {
            const cur = c.result;
            if (!cur || out.length >= ADOPT.page) return ok(out);
            out.push(ev.logical(cur.value as Entry));
            cur.continue();
          };
          c.onerror = () => no(c.error);
        });
        for (const e of list) {
          if (!e.ident || kept.has(e.ident)) continue;
          j.put(await recordOf(ev, jp, e, from));
          // (its bytes pinned for the journal until it drains: the pin on them now, else a new one)
          if (e.kind === "file" && e.migrated && e.sha256 && e.fid && !e.remote) {
            const cur = await pinOfCurrent(tx, e.fid, e.sha256);
            if (cur && !cur.owner) tx.objectStore("pins").put({ ...cur, owner: { ns: jp, dseq: 0 } } satisfies Pin);
            else if (!cur) await pinPresent(tx, e.fid, s.W0, e.path, e.sha256, e.size ?? 0, e.fid, { ns: jp, dseq: 0 });
          }
        }
        const next: State = list.length < ADOPT.page ? { ...s, step: "close", at: 0 } : { ...s, at: list[list.length - 1].ident! };
        meta.put(next, stateKey(ns));
      });
    } else if (s.step === "close") {
      // (the boundary: inside the lock, every local change's op is either at most W1 or after it, never both)
      await w.locked(() => inTx(w.ws, [META, "ops"], "readwrite", async (tx) => {
        await underLease(tx.objectStore(META), ns, lease);
        const W1 = await new Promise<number>((ok, no) => { const c = tx.objectStore("ops").openKeyCursor(null, "prev"); c.onsuccess = () => ok((c.result?.key as number | undefined) ?? 0); c.onerror = () => no(c.error); });
        tx.objectStore(META).put({ ...s, step: "replay", W1, at: s.W0 } satisfies State, stateKey(ns));
      }));
    } else {
      await inTx(w.ws, [META, "ops", "entries", "adoptJournal"], "readwrite", async (tx) => {
        const meta = tx.objectStore(META), j = tx.objectStore("adoptJournal"), st = tx.objectStore("entries");
        await underLease(meta, ns, lease);
        const from = s.at as number, kept = new Set(await keptIn(meta));
        const ops = from < s.W1! ? ((await req(tx.objectStore("ops").getAll(IDBKeyRange.bound(from, s.W1!, true, false), ADOPT.replayPage))) as Op[]) : [];
        let at = from;
        for (const o of ops) {
          at = o.seq!;
          if (wireOf(o, 0) === null) continue;
          const id = (o.after?.id ?? o.fid ?? o.ref)!;
          // (one kept off sync stays out, whatever a tab of an older build did to it, unless that tab's replay put it in)
          if (kept.has(id) && (await req(j.getKey([jp, id]))) === undefined) continue;
          if (o.after === null) {
            j.put({ ns: jp, id, parent: "~gone", name: "", kind: o.kind, trashed: false, gone: true } satisfies JournalRecord);
            continue;
          }
          const a = o.after!;
          const from = a.trashed ? (await (await entriesOf(tx)).byIdent(id))?.trashed?.from : undefined;
          // (an edit made here during the walk names the version it was made from (#22836); the walk's own says nothing of
          // what its bytes were made from)
          const had = a.kind === "file" ? ((await req(j.get([jp, id]))) as JournalRecord | undefined)?.bases : undefined;
          const bases = a.kind === "file" && o.op === "write" && !sameAgain(o) ? withBase(had, o.base) : had;
          j.put({ ns: jp, id, parent: a.parent ?? "", name: a.name, kind: a.kind, ...(a.kind === "file" ? { sha256: a.sha256, size: a.size } : {}), trashed: a.trashed, ...(bases ? { bases } : {}), ...(from ? { from } : {}) } satisfies JournalRecord);
        }
        if (ops.length < ADOPT.replayPage || at >= s.W1!) {
          // (captured: the tree as of W1, the active journal; the watermark at W1, the scanner idle until it drains)
          meta.put(s.W1, `sync:${ns}:scanned`);
          meta.put(s.W1, capturedKey(ns));
          meta.put(jp, `sync:${ns}:journal`);
          // (the drain's position goes with the install (CORR-PR65-IMPL-1))
          meta.delete(`sync:${ns}:journal:at`);
          meta.delete(stateKey(ns));
        } else meta.put({ ...s, at }, stateKey(ns));
      });
    }
  }
}
