// A notebook's Python inside a cocalc.ai project (the Jan 4 plan, section 3, S10): its kernel worker's files are the
// project's, each operation answered live (web/file-relay.ts: a request and its own buffer, relayed by the runner's
// frame where the worker runs there) by the file channel's handler (web/shell/file-channel.ts) over the project's port
// (project-port.ts) and the page session's file-sync client.  Nothing of the project is copied into the worker; the
// worker never holds the token.
//
// The page's session puts its client where the notebook page finds it, before the page starts a kernel:
//   globalThis.__sagebrushProject = { files }     (files: the session's file-sync client, web/cocalc/session.js)
// Python's "/" is the project's home; the notebook's folder is its working folder, sys.path[0], and the only folder
// Python writes in, as the person allows (File > Permissions, the same policy as any notebook's: asked at each change).
// Each write that reaches the project, and each that doesn't, is said in the status line.
// With the session's projectId and accountId (globalThis.__sagebrushProject = { files, projectId, accountId }), each
// write not in the project yet is also kept in this browser (drafts.ts) and pushed again at the next attach, so that a
// page left without a prompt loses none.
import { fileHandler } from "../shell/file-channel";
import { writeAnswer, relayRoom, RELAY_STATUS } from "../file-relay";
import { projectPort } from "./project-port";
import { FileSyncError, type FileSync } from "./file-sync";
import { MAX_AGE_MS, withDraftLock, holdDraftLock, isSigningOut, type Draft, type DraftStore, type DraftKey } from "./drafts";

const sameBytes = (a: Uint8Array, b: Uint8Array) => a.length === b.length && a.every((x, i) => x === b[i]);

// (how long a write waits for this browser to keep it before it is answered anyway (project-port.ts): then said)
const KEEP_MS = 2000;
// (how long an operation on a kept draft's path waits for its replay at most)
const REPLAY_GATE_MS = 60_000;
// (a replayed record without an id: removed whatever is at its path)
const ANY = "\u0000any";

/** The page session's file-sync client, when this page runs inside a cocalc.ai project; else null. */
export function projectFiles(): FileSync | null {
  const p = (globalThis as any).__sagebrushProject;
  return p && typeof p.files?.read === "function" && typeof p.files?.list === "function" ? (p.files as FileSync) : null;
}

/** The live session's project and account (both, or null: then nothing is kept in this browser). */
export function projectIdentity(): { projectId: string; accountId: string } | null {
  const p = (globalThis as any).__sagebrushProject;
  const ok = (v: unknown): v is string => typeof v === "string" && v.length > 0 && v.length <= 200;
  return p && ok(p.projectId) && ok(p.accountId) ? { projectId: p.projectId, accountId: p.accountId } : null;
}

export interface ProjectAttach {
  /** a message from the worker: true if it was a file request (then served) or a read's bytes taken */
  take(m: any): boolean;
  /** every pending write pushed (a cell's end) */
  settle(): Promise<void>;
  /** the worker's end: what is pending pushed, the channel closed */
  close(): Promise<void>;
  /** a Stop: a request that came before it changes nothing in the project from now on (no trash, rename or folder) */
  stop(): void;
  /** a cell's start: what the project has now is seen (the listings read again) */
  fresh(): void;
  /** the replay of the kept drafts (attach's): resolved when every one this page took has landed or been refused */
  replayed: Promise<void>;
}

/**
 * The project's files for one kernel worker `w`, generation `gen`, whose notebook is in `folder` (its Python path):
 * the channel made, the worker told to mediate its files on it.  `wrote` and `failed` report each push, for the status
 * line.
 */
export function attachProjectFiles(
  w: { postMessage(m: unknown): void },
  o: {
    files: FileSync;
    gen: number;
    folder: string;
    /** the person's permission for this notebook to change a path (`what`: the change): true, or why not */
    allowed?: (path: string, what?: string) => true | string;
    wrote?: (path: string) => void;
    failed?: (path: string, why: string) => void;
    /** how many writes are pending (not in the project yet), as that changes */
    pending?: (n: number) => void;
    /** writes still pending when a cell's end stopped waiting for them (the service asked to pause; their pushes go on) */
    waiting?: (paths: string[]) => void;
    /** where pending writes are kept in this browser, for the live session's project and account (all three, or none
     * kept); `signedOutAt(projectId)` is the account's last sign-out of the project seen by any tab (drafts written
     * before it are dropped, not replayed) */
    drafts?: { store: DraftStore; projectId: string; accountId: string; signedOutAt?: (projectId: string) => number; now?: () => number; locks?: LockManager };
    /** a write that couldn't be kept in this browser (quota, private mode): it stays pending here, as before */
    unkept?: (path: string) => void;
    /** a kept write the project refused at its replay: its bytes, to offer as a download */
    lost?: (path: string, bytes: Uint8Array) => void;
  },
): ProjectAttach {
  // (each request's Stop count when it came, while it is served: a change the project would make for one that came before
  // the last Stop is refused (the worker raised KeyboardInterrupt and gave the request up); a pending write pushed
  // meanwhile was accepted before, and goes)
  let stops = 0;
  const inFlight = new Map<number, number>();
  let reqN = 0;
  // (the last read whose bytes went to the worker: counted as read by Python when the worker says it has them, under
  // the request's own id, with no Stop since the request came (audit B2035).  The worker asks one at a time)
  let taking: { rid: number; at: number; taken: () => void } | null = null;
  const stopped = () => [...inFlight.values()].some((at) => at < stops);
  const guard = <A extends unknown[], R>(f: (...a: A) => Promise<R>) => (...a: A): Promise<R> =>
    stopped() ? Promise.reject(new FileSyncError("CANCELLED", "stopped")) : f(...a);
  const f = o.files;
  const files: FileSync = {
    list: (...a) => f.list(...a),
    versions: (...a) => f.versions(...a),
    read: (...a) => f.read(...a),
    writeIfUnchanged: (...a) => f.writeIfUnchanged(...a),
    create: (...a) => f.create(...a),
    rename: guard((...a: Parameters<FileSync["rename"]>) => f.rename(...a)),
    trash: guard((...a: Parameters<FileSync["trash"]>) => f.trash(...a)),
    ...(f.mkdir ? { mkdir: guard((...a: Parameters<NonNullable<FileSync["mkdir"]>>) => f.mkdir!(...a)) } : {}),
  };
  // (each path's store operations in order: a drop never overtaken by an earlier put still in flight)
  // (mine: per path, the id of the record this page wrote or replayed there: a drop removes that record only, never one
  // another tab wrote since; held: the lock this page holds on a path while its own write there is pending, so no other
  // tab replays it meanwhile, and one waiting takes it over if this page goes first)
  const dr = o.drafts;
  const locks = dr ? dr.locks ?? (globalThis as { navigator?: Navigator }).navigator?.locks : undefined;
  const chains = new Map<string, Promise<void>>();
  const mine = new Map<string, string>();
  const held = new Map<string, () => void>();
  const key = (pp: string): DraftKey => [dr!.projectId, dr!.accountId, pp];
  const newId = () => (globalThis.crypto?.randomUUID?.() ?? `${Date.now()}-${Math.random()}`);
  const inOrder = (pp: string, op: () => Promise<void>) => {
    const next = (chains.get(pp) ?? Promise.resolve()).then(op).catch(() => {});
    chains.set(pp, next);
    void next.then(() => { if (chains.get(pp) === next) chains.delete(pp); });
    return next;
  };
  const unhold = (pp: string) => {
    held.get(pp)?.();
    held.delete(pp);
  };
  // (keptId: per path, the record this page has in the store now (its last put that succeeded); keptNow: whether that is
  // its latest write (the last put succeeded))
  const keptId = new Map<string, string>();
  const keptNow = new Map<string, boolean>();
  const keep = dr && {
    put(pp: string, p: string, bytes: Uint8Array, base: string | null) {
      if (!held.has(pp)) held.set(pp, holdDraftLock(key(pp), locks));
      const id = newId();
      mine.set(pp, id);
      keptNow.set(pp, false);
      let settled = false;
      // (not kept within KEEP_MS while still pending: said now, as Python's write is answered then)
      const slow = setTimeout(() => { if (!settled && port.isPending(pp)) o.unkept?.(p); }, KEEP_MS);
      return inOrder(pp, async () => {
        // (the record this write displaces, seen in the put's own transaction: one this page didn't store (another
        // page's, an earlier page's not yet replayed, or one this page let go of) is offered, never dropped unseen)
        const own = keptId.get(pp);
        let prev: Draft | null = null;
        const kept = await dr.store.put({ projectId: dr.projectId, accountId: dr.accountId, path: pp, p, bytes, base, at: (dr.now ?? Date.now)(), id }, undefined, (x) => { prev = x; });
        const shown = prev as Draft | null;
        if (shown && (own === undefined || (own !== ANY && shown.id !== own)) && !sameBytes(shown.bytes, bytes) && !isSigningOut()) o.lost?.(shown.p, shown.bytes);
        settled = true;
        clearTimeout(slow);
        if (mine.get(pp) !== id) {
          // (a newer write came meanwhile: its own put decides)
          if (kept) keptId.set(pp, id);
          return;
        }
        if (kept) {
          keptId.set(pp, id);
          keptNow.set(pp, true);
          return;
        }
        // (not kept: the older bytes this page kept at that path are stale now, never replayed over this write)
        const old = keptId.get(pp);
        keptId.delete(pp);
        if (old !== undefined) await dr.store.del(key(pp), old === ANY ? undefined : old);
        // (said only while it is still pending here: one the project has taken meanwhile is saved)
        if (port.isPending(pp)) o.unkept?.(p);
      });
    },
    // (this page's pending write rebased on the version its older push just saved: kept only over this page's own
    // record; if another tab kept one there since, that one stays, and this write is said as not kept here)
    rebase(pp: string, p: string, bytes: Uint8Array, base: string | null) {
      const id = newId();
      mine.set(pp, id);
      keptNow.set(pp, false);
      void inOrder(pp, async () => {
        const prev = keptId.get(pp);
        const kept = prev !== undefined && (await dr.store.put({ projectId: dr.projectId, accountId: dr.accountId, path: pp, p, bytes, base, at: (dr.now ?? Date.now)(), id }, prev === ANY ? undefined : prev));
        if (mine.get(pp) !== id) {
          if (kept) keptId.set(pp, id);
          return;
        }
        if (kept) {
          keptId.set(pp, id);
          keptNow.set(pp, true);
          return;
        }
        keptId.delete(pp);
        if (port.isPending(pp)) o.unkept?.(p);
      });
    },
    drop(pp: string) {
      mine.delete(pp);
      keptNow.delete(pp);
      void inOrder(pp, async () => {
        const id = keptId.get(pp);
        keptId.delete(pp);
        if (id !== undefined) await dr.store.del(key(pp), id === ANY ? undefined : id);
      }).then(() => unhold(pp));
    },
    leave(pp: string) {
      mine.delete(pp);
      keptNow.delete(pp);
      void inOrder(pp, async () => { keptId.delete(pp); }).then(() => unhold(pp));
    },
    kept: (pp: string) => keptNow.get(pp) === true,
  };
  // (… nor any change here for its push: the port asks again just before each, after every lookup it waited on)
  const port = projectPort(files, { writable: o.folder, allowed: o.allowed, wrote: o.wrote, failed: o.failed, pending: o.pending, waiting: o.waiting, cancelled: stopped, ...(keep ? { keep, lost: (p: string, b: Uint8Array) => { if (!isSigningOut()) o.lost?.(p, b); } } : {}) });
  const h = fileHandler(port);
  const enc = (v: unknown) => new TextEncoder().encode(JSON.stringify(v));
  w.postMessage({ projectFiles: true });
  // One request: the handler's answer (a write's body admitted at once: it came with its request), written into the
  // request's buffer (a plain worker's), or posted back by its id to the runner's frame, which holds the buffer
  async function serve(m: any) {
    let status: number, bytes: Uint8Array;
    const id = ++reqN, at = stops;
    inFlight.set(id, stops);
    taking = null;
    try {
      const q = m.fileReq;
      let r: any = await h.handler({ op: q?.op, args: q?.args, ...(typeof q?.length === "number" ? { length: q.length } : {}) });
      if ("admit" in r) {
        if (!(m.body instanceof Uint8Array)) throw new Error("a write without its body");
        // (a write stopped before its body is admitted: not written)
        if (stopped()) throw new Error("stopped");
        r = await r.admit(m.body);
      }
      if ("error" in r) [status, bytes] = [RELAY_STATUS.ERROR, enc(r.error)];
      else if ("bytes" in r) {
        [status, bytes] = [RELAY_STATUS.BYTES, r.bytes];
        if (r.taken && Number.isSafeInteger(m.rid)) taking = { rid: m.rid, at, taken: r.taken };
      }
      else [status, bytes] = [RELAY_STATUS.JSON, enc(r.json)];
      // (an answer its request has no room for, refused here in words, not as the buffer's bare E2BIG.  The words name
      // no path, which Python's error carries as its filename, and have no ", ": os's strerror ends at one)
      if (status === RELAY_STATUS.JSON && bytes.length > relayRoom(String(q.op))) {
        const what = q.op === "list" ? "the folder's listing" : `the answer to ${q.op}`;
        [status, bytes] = [RELAY_STATUS.ERROR, enc({ code: "E2BIG", message: `${what} is ${bytes.length} bytes: more than the ${relayRoom(String(q.op))} a file request carries` })];
      }
    } catch {
      // (a request not in its exact shape: refused, never served)
      [status, bytes] = [RELAY_STATUS.ERROR, enc({ code: "EINVAL", message: "a malformed file request" })];
    } finally {
      inFlight.delete(id);
    }
    if (m.buffer instanceof SharedArrayBuffer) {
      // (an answer not written as given (too large for its room, or the request already over): nothing to be taken)
      if (!writeAnswer(m.buffer, status, bytes)) taking = null;
    } else if (Number.isSafeInteger(m.fileId)) w.postMessage({ fileAns: m.fileId, status, bytes });
  }
  // The drafts kept by an earlier page: expired ones (any account's) and ones from before the account's last sign-out
  // removed; each other one of this project and account replayed through the port, all at once (one paused by the
  // project holds up no other), each holding its lock (waiting while another tab holds it: that tab's own pending write
  // or replay; taken over if that tab goes first), and read again under the lock (another tab may have just saved it)
  const bounded = <T>(p: Promise<T>, ms: number) => Promise.race([p, new Promise<void>((r) => setTimeout(r, ms))]);
  let listedNow!: () => void;
  if (dr) port.gateAll(bounded(new Promise<void>((r) => (listedNow = r)), 5000));
  const replayed = (async () => {
    if (!dr) return;
    const now = (dr.now ?? Date.now)();
    let drafts: Awaited<ReturnType<DraftStore["list"]>> = [];
    try {
      await dr.store.expire(now - MAX_AGE_MS);
      drafts = await dr.store.list(dr.projectId, dr.accountId);
    } finally {
      // (each draft's path held until its replay ends; then every other operation goes on)
      const ends = drafts.map((d) => {
        let end!: () => void;
        const p = new Promise<void>((r) => (end = r));
        port.gate(d.path, bounded(p, REPLAY_GATE_MS));
        return end;
      });
      listedNow();
      await Promise.all(drafts.map((d, i) => replayOne(d).finally(ends[i])));
    }
  })().catch(() => {});
  // (the account's last sign-out of this project, asked again under the lock: one that came while this waited drops it)
  async function replayOne(d: Awaited<ReturnType<DraftStore["list"]>>[number]) {
    const stale = (x: { at: number }) => x.at < (dr!.signedOutAt?.(dr!.projectId) ?? 0);
    if (stale(d)) return dr!.store.del(key(d.path), d.id);
    await withDraftLock(key(d.path), async () => {
      const again = (await dr!.store.list(dr!.projectId, dr!.accountId)).find((x) => x.path === d.path);
      if (!again || !port.live() || isSigningOut()) return;
      if (stale(again)) return dr!.store.del(key(again.path), again.id);
      const pp = again.path;
      if (port.isPending(pp)) return;
      // (the replayed record is this page's now: its push landing or refused for good removes it; one without an id
      // (an earlier version's) whatever is there)
      const id = again.id ?? ANY;
      mine.set(pp, id);
      keptId.set(pp, id);
      keptNow.set(pp, true);
      if (await port.replay(again)) await (chains.get(pp) ?? Promise.resolve());
      else if (mine.get(pp) === id) {
        mine.delete(pp);
        keptId.delete(pp);
        keptNow.delete(pp);
      }
    }, locks);
  }
  return {
    replayed,
    take(m: any) {
      if (m && m.fileTaken !== undefined) {
        const t = taking;
        if (t && t.rid === m.fileTaken && t.at === stops) {
          taking = null;
          t.taken();
        }
        return true;
      }
      if (!m || m.fileReq === undefined) return false;
      void serve(m);
      return true;
    },
    settle: () => port.settle(),
    close: () => port.close(),
    stop() {
      stops++;
    },
    fresh: () => port.invalidate(),
  };
}
