// A file's new bytes sent to a host in pieces, each a call of its own (host/src/verbs/fs.ts: fs.part, then fs.write
// with `save`), so that a click made meanwhile waits for a piece and not for the whole file. Only as many pieces are on
// their way as the line carries in about QUEUE_MS: few on a slow one, and more as the answers come faster.
import type { Reply } from "./host-client";

/** a file smaller than this goes in one call */
export const PIECES_MIN = 32 << 10;
/** how long (ms) what is on its way may hold up another call, on a line slower than it could fill */
const QUEUE_MS = 200;
/** a piece's bytes, at the least and at the most, and the least there may be on the way (two of the smallest, so that the
 *  line isn't idle while an answer comes back) */
const PIECE_MIN = 8 << 10, PIECE_MAX = 256 << 10, WAY_MIN = 2 * PIECE_MIN;
/** the calls on their way at once, at most (the host takes 64 of a connection) */
const CALLS_MAX = 16;

export type Piecewise = {
  call(method: string, params: unknown, ms?: number): Promise<Reply>;
  /** base64 */
  b64(bytes: Uint8Array): string;
  /** given up: no more of it is sent */
  signal?: AbortSignal;
  /** told each time a piece has arrived, with how many bytes there are now */
  arrived?(have: number): void;
  now?(): number;
};

const hex = (b: ArrayBuffer) => Array.from(new Uint8Array(b), (x) => x.toString(16).padStart(2, "0")).join("");

/** Sends `bytes` in pieces, then `fs.write` with `params` and their name: its answer. An answer with an error or without
 *  a result, to a piece, ends it, and is what's returned; so does `signal`, with `stopped`. Whatever it is, nothing more
 *  of this save is sent afterwards. */
export async function writeInPieces(bytes: Uint8Array, params: Record<string, unknown>, o: Piecewise): Promise<Reply | { stopped: true }> {
  const now = o.now ?? (() => performance.now()), save = crypto.randomUUID();
  // (what is sent is what was there as it began)
  const all = bytes.slice(), sha256 = hex(await crypto.subtle.digest("SHA-256", all));
  if (o.signal?.aborted) return { stopped: true };
  /** bytes a ms, as the last answers have shown it, and the shortest time to an answer */
  const rates: number[] = [];
  let trip = Infinity, sent = 0, have = 0, calls = 0, bad: Reply | null = null, wake = () => {};
  const way = () => (rates.length ? Math.max(WAY_MIN, Math.max(...rates) * (trip + QUEUE_MS)) : WAY_MIN);
  const stop = () => wake();
  o.signal?.addEventListener("abort", stop);
  const over = () => bad !== null || !!o.signal?.aborted;
  try {
    while (have < all.length && !over()) {
      const w = way(), n = Math.min(all.length - sent, PIECE_MAX, Math.max(PIECE_MIN, w >> 2));
      if (n > 0 && calls < CALLS_MAX && sent - have < w) {
        const at = sent, had = have, since = now();
        sent += n;
        calls++;
        void o.call("fs.part", { save, at, data: o.b64(all.subarray(at, at + n)) }).then((r) => {
          calls--;
          if ((r.result as { have?: unknown } | undefined)?.have !== at + n) { bad ??= r; return; }
          const ms = Math.max(1, now() - since);
          have = Math.max(have, at + n);
          trip = Math.min(trip, ms);
          rates.push((have - had) / ms);
          if (rates.length > 8) rates.shift();
          if (!over()) o.arrived?.(have);
        }).finally(() => wake());
        continue;
      }
      await new Promise<void>((done) => { wake = done; });
    }
    if (over()) {
      // (the host forgets it now, not only after a while; nothing waits for that)
      if (sent) void o.call("fs.drop", { save }).catch(() => {});
      return bad ?? { stopped: true };
    }
    return await o.call("fs.write", { ...params, save, size: all.length, sha256 });
  } finally { o.signal?.removeEventListener("abort", stop); }
}

/** Whether the host has no use for the pieces, and takes the file in one call. */
export const wantsWhole = (r: Reply) => { const why = (r.error?.data as { reason?: unknown } | undefined)?.reason; return why === "parts" || why === "busy"; };
