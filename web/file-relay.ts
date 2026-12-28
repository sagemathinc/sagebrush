// A notebook's file channel onto a cocalc.ai project (the Jan 4 plan, section 3, S10), the worker's side: the shim's
// mediated mode (web/shims/fs.ts MediatedChannel) over one request at a time, each on a shared buffer of its own, as
// input() asks for a line (src/stdin-wait.ts).  In a cross-origin-isolated page the notebook's worker runs in the
// runner's frame (web/runner/index.html), whose opaque origin can't share memory with the page: the frame keeps the
// buffer, the request goes on to the page unchanged, and the frame writes the page's answer into it.  A plain worker's
// page writes the buffer itself.
//
//   {fileReq: {op, args, length?}, body: Uint8Array | null, buffer, rid}  (the worker's request; a write carries its body)
//   {fileTaken: rid}         (after it: a read's bytes are Python's, past the size check and any Stop; the page counts
//                            the file as read by Python only then, audit B2035)
//   buffer: Int32 [0] the state (0 waiting, 1 answered, 2 cancelled), [1] the status (0 bytes, 1 JSON, 2 an error's
//           JSON {code, message}), [2] the answer's length in bytes; the answer from byte 16
//
// It waits in slices, so a Stop (bit 0 of the shared interrupt word) ends it, and a Stop wins over an answer that
// lands in the same wait: the request ends as KeyboardInterrupt.  The answer's room: a read's, what it asks for, at
// most the rest of the file as its last open or stat said (a whole-file read asks for 2^31 - 1 bytes), at most
// RELAY_READ_MAX; a listing's, RELAY_LIST (a folder of 10,000 entries' names fits, however they escape); any other
// operation's, RELAY_JSON.  An answer that doesn't fit is E2BIG.
import type { MediatedChannel } from "./shims/fs";

export const RELAY_HEADER = 16;
/** The room for an answer other than a read's bytes. */
export const RELAY_JSON = 4 << 20;
/** The room for a listing: the names of a folder of RELAY_LIST_ENTRIES entries (PROJECT_BOUNDS.entries,
 * web/project/project-port.ts), each of up to 255 bytes (NAME_MAX) and each byte at worst 6 in JSON (a control
 * character as \u00XX), with its quotes and comma: about 15 MB.  (4 MiB didn't hold 10,000 names of 254 '"': 5 MB as JSON.) */
export const RELAY_LIST_ENTRIES = 10_000;
export const RELAY_LIST = 2 + RELAY_LIST_ENTRIES * (6 * 255 + 3);
/** The room for the answer to an operation other than a read. */
export const relayRoom = (op: string) => (op === "list" ? RELAY_LIST : RELAY_JSON);
/** The largest read one request asks for (the project's per-file bound). */
export const RELAY_READ_MAX = 64 << 20;
export const RELAY_STATE = { WAITING: 0, ANSWERED: 1, CANCELLED: 2 } as const;
export const RELAY_STATUS = { BYTES: 0, JSON: 1, ERROR: 2 } as const;

/** The channel: `post` the worker's postMessage, `intr` the shared interrupt word (bit 0: Stop). */
export function relayChannel(post: (m: unknown) => void, intr: Int32Array, sliceMs = 100): MediatedChannel {
  // (each path's size as the page last said it: an open's, a stat's, a write's)
  const sizes = new Map<string, number>();
  let rid = 0;
  const roomOf = (h: { op: string; args: Record<string, unknown> }) => {
    if (h.op !== "read") return relayRoom(h.op);
    const a = h.args as { path?: string; pos?: number; max?: number };
    const asked = Math.max(0, Number(a.max) || 0), known = sizes.get(String(a.path));
    const rest = known === undefined ? RELAY_READ_MAX : Math.max(0, known - Math.max(0, Number(a.pos) || 0));
    return Math.min(asked, rest, RELAY_READ_MAX);
  };
  return {
    request(h, opts) {
      const room = roomOf(h);
      const buffer = new SharedArrayBuffer(RELAY_HEADER + room);
      const ctl = new Int32Array(buffer, 0, 4);
      const body = opts?.body;
      const id = ++rid;
      post({ fileReq: { op: h.op, args: h.args, ...(body ? { length: body.length } : {}) }, body: body ? body.slice() : null, buffer, rid: id });
      const stopped = () => (Atomics.load(intr, 0) & 1) !== 0;
      for (;;) {
        if (stopped()) throw { cancelled: true };
        if (Atomics.load(ctl, 0) !== RELAY_STATE.WAITING) break;
        Atomics.wait(ctl, 0, RELAY_STATE.WAITING, sliceMs);
      }
      // (the answer is here: a Stop that came with it still wins; so does the frame's cancellation)
      if (stopped() || Atomics.load(ctl, 0) !== RELAY_STATE.ANSWERED) throw { cancelled: true };
      const n = Math.min(Math.max(0, Atomics.load(ctl, 2)), room);
      // (copied out of shared memory first: TextDecoder refuses a shared view)
      const bytes = new Uint8Array(buffer, RELAY_HEADER, n).slice();
      const status = Atomics.load(ctl, 1);
      if (status === RELAY_STATUS.BYTES) {
        post({ fileTaken: id });
        return { bytes };
      }
      let v: any;
      try {
        v = JSON.parse(new TextDecoder().decode(bytes));
      } catch {
        throw Object.assign(new Error("the page's answer wasn't readable"), { code: "EIO" });
      }
      if (status === RELAY_STATUS.ERROR) throw Object.assign(new Error(String(v?.message ?? "refused").slice(0, 1000)), { code: typeof v?.code === "string" ? v.code : "EIO" });
      const p = (h.args as { path?: unknown }).path;
      if (typeof p === "string" && v && typeof v === "object" && Number.isSafeInteger(v.size)) sizes.set(p, v.size);
      return { json: v };
    },
  };
}

/** The page's answer to `m`, a request `worker` posted: in its buffer, or to the runner's frame, which has the buffer. */
export const answerTo = (m: { buffer?: SharedArrayBuffer | null; fileId?: number }, worker: { postMessage(m: unknown): void }) => (status: number, bytes: Uint8Array): void => {
  if (m.buffer) writeAnswer(m.buffer, status, bytes);
  // (a copy of these bytes alone: a message carries the whole buffer of a part of one)
  else worker.postMessage({ fileAns: m.fileId, status, bytes: bytes.byteLength === bytes.buffer.byteLength ? bytes : bytes.slice() });
};

/**
 * The page's side of one answer, written into a request's buffer (the page for a plain worker, the runner's frame for
 * its own): `status` and `bytes` as above; an answer longer than the buffer's room is written as E2BIG.  True if the
 * answer was written as given.
 */
export function writeAnswer(buffer: SharedArrayBuffer, status: number, bytes: Uint8Array): boolean {
  const ctl = new Int32Array(buffer, 0, 4);
  if (Atomics.load(ctl, 0) !== RELAY_STATE.WAITING) return false;
  const room = buffer.byteLength - RELAY_HEADER;
  const fits = bytes.length <= room;
  if (!fits) {
    status = RELAY_STATUS.ERROR;
    bytes = new TextEncoder().encode(JSON.stringify({ code: "E2BIG", message: "the answer is larger than its request allowed" }));
    if (bytes.length > room) bytes = bytes.subarray(0, 0);
  }
  new Uint8Array(buffer, RELAY_HEADER, bytes.length).set(bytes);
  Atomics.store(ctl, 1, status);
  Atomics.store(ctl, 2, bytes.length);
  Atomics.store(ctl, 0, RELAY_STATE.ANSWERED);
  Atomics.notify(ctl, 0);
  return fits;
}
