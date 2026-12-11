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
import { fileHandler } from "../shell/file-channel";
import { writeAnswer, relayRoom, RELAY_STATUS } from "../file-relay";
import { projectPort } from "./project-port";
import { FileSyncError, type FileSync } from "./file-sync";

/** The page session's file-sync client, when this page runs inside a cocalc.ai project; else null. */
export function projectFiles(): FileSync | null {
  const p = (globalThis as any).__sagebrushProject;
  return p && typeof p.files?.read === "function" && typeof p.files?.list === "function" ? (p.files as FileSync) : null;
}

export interface ProjectAttach {
  /** a message from the worker: true if it was a file request (then served) */
  take(m: any): boolean;
  /** every pending write pushed (a cell's end) */
  settle(): Promise<void>;
  /** the worker's end: what is pending pushed, the channel closed */
  close(): Promise<void>;
  /** a Stop: a request that came before it changes nothing in the project from now on (no trash, rename or folder) */
  stop(): void;
  /** a cell's start: what the project has now is seen (the listings read again) */
  fresh(): void;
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
    /** the person's permission for this notebook to change a path: true, or why not */
    allowed?: (path: string) => true | string;
    wrote?: (path: string) => void;
    failed?: (path: string, why: string) => void;
    /** how many writes are pending (not in the project yet), as that changes */
    pending?: (n: number) => void;
    /** writes still pending when a cell's end stopped waiting for them (the service asked to pause; their pushes go on) */
    waiting?: (paths: string[]) => void;
  },
): ProjectAttach {
  // (each request's Stop count when it came, while it is served: a change the project would make for one that came before
  // the last Stop is refused (the worker raised KeyboardInterrupt and gave the request up); a pending write pushed
  // meanwhile was accepted before, and goes)
  let stops = 0;
  const inFlight = new Map<number, number>();
  let reqN = 0;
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
  // (… nor any change here for its push: the port asks again just before each, after every lookup it waited on)
  const port = projectPort(files, { writable: o.folder, allowed: o.allowed, wrote: o.wrote, failed: o.failed, pending: o.pending, waiting: o.waiting, cancelled: stopped });
  const h = fileHandler(port);
  const enc = (v: unknown) => new TextEncoder().encode(JSON.stringify(v));
  w.postMessage({ projectFiles: true });
  // One request: the handler's answer (a write's body admitted at once: it came with its request), written into the
  // request's buffer (a plain worker's), or posted back by its id to the runner's frame, which holds the buffer
  async function serve(m: any) {
    let status: number, bytes: Uint8Array;
    const id = ++reqN;
    inFlight.set(id, stops);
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
      else if ("bytes" in r) [status, bytes] = [RELAY_STATUS.BYTES, r.bytes];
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
    if (m.buffer instanceof SharedArrayBuffer) writeAnswer(m.buffer, status, bytes);
    else if (Number.isSafeInteger(m.fileId)) w.postMessage({ fileAns: m.fileId, status, bytes });
  }
  return {
    take(m: any) {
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
