// The runner's brokered fetch (web/worker.ts): the interpreter's worker has no network, so a file it needs is fetched by
// the page and copied through two SharedArrayBuffers, a chunk at a time, while the worker waits on Atomics.wait. The
// page answers every request, a failure too (web/runner/index.html answer), but a wait must never be the only thing
// between a run and its end: each is bounded, and a request with no answer in time fails, naming the file, rather than
// holding the run for good (#4894). The page's own fetch gives up after 20 s without data (web/stall-fetch.js), so the
// bound is only for an answer that is lost; it allows a whole chunk's download on a slow connection.
export const BROKER_WAIT_MS = 300000;

/** The bytes of `url`, asked of the page by `post` and read from `chunk` as `ctrl` says: [0] answered, [1] 1 = bytes
 * (else failed), [2] this piece's length, [3] the file's. */
export function brokerFetchSync(ctrl: Int32Array, chunk: Uint8Array, post: (m: unknown) => void, url: string, waitMs = BROKER_WAIT_MS): Uint8Array {
  const parts: Uint8Array[] = [];
  let off = 0, total = 0;
  do {
    Atomics.store(ctrl, 0, 0);
    post({ brokerFetch: url, offset: off });
    if (Atomics.wait(ctrl, 0, 0, waitMs) === "timed-out") throw new Error(`could not fetch ${url}: the page did not answer in ${waitMs / 1000} s`);
    if (ctrl[1] !== 1) throw new Error("could not fetch " + url);
    const n = ctrl[2];
    total = ctrl[3];
    parts.push(chunk.slice(0, n));
    off += n;
    if (n === 0 && off < total) throw new Error("could not fetch " + url);
  } while (off < total);
  const out = new Uint8Array(total);
  let at = 0;
  for (const p of parts) out.set(p, (at += p.length) - p.length);
  return out;
}
