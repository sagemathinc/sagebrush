// The runner's brokered fetch (web/worker.ts): the interpreter's worker has no network, so a file it needs is fetched by
// the page and copied through two SharedArrayBuffers, a chunk at a time, while the worker waits on Atomics.wait. The
// page answers every request, a failure too (web/runner/index.html answer), but a wait must never be the only thing
// between a run and its end: each is bounded, and a request with no answer in time fails, naming the file, rather than
// holding the run for good (#4894). The page's own fetch gives up after 20 s without data (web/stall-fetch.js), so the
// bound is only for an answer that is lost; it allows a whole chunk's download on a slow connection. The buffers carry no
// request's name, so once a request has gone unanswered its late answer could be read as the next one's: the broker is
// then given up, and every later request fails, saying to restart the interpreter (a new worker, a new broker).
export const BROKER_WAIT_MS = 600000;

/** A fetch through the broker `ctrl`/`chunk`, asked of the page by `post`: `ctrl` [0] answered, [1] 1 = bytes (else
 * failed; 3 = failed, and the piece is the reason, as text), [2] this piece's length, [3] the file's. Returns the file's bytes for a URL, or throws. `again`: the first
 * answer had the wrong bytes (web/lib-lazy.ts fetchChecked), so the page asks the server past the browser's cache. */
export function brokerFetcher(ctrl: Int32Array, chunk: Uint8Array, post: (m: unknown) => void, waitMs = BROKER_WAIT_MS): (url: string, again?: boolean) => Uint8Array {
  let lost: string | null = null;
  return (url, again = false) => {
    if (lost) throw new Error(`could not fetch ${url}: the page stopped answering (${lost}); restart the interpreter`);
    const parts: Uint8Array[] = [];
    let off = 0, total = 0;
    do {
      Atomics.store(ctrl, 0, 0);
      post({ brokerFetch: url, offset: off, ...(again && off === 0 ? { again: true } : {}) });
      if (Atomics.wait(ctrl, 0, 0, waitMs) === "timed-out") {
        lost = `no answer for ${url} in ${waitMs / 1000} s`;
        throw new Error(`could not fetch ${url}: the page did not answer in ${waitMs / 1000} s`);
      }
      if (ctrl[1] !== 1) throw new Error("could not fetch " + url + (ctrl[1] === 3 ? ": " + new TextDecoder().decode(chunk.slice(0, ctrl[2])) : ""));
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
  };
}
