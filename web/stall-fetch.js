// A fetch that can't hang: given up when no data arrives for STALL_LIMIT_MS, its response first, then each piece of its
// body, so a slow download that keeps moving finishes however long it takes, and one that stops ends in
// STALL_LIMIT_MS.  The library's chunks are fetched with it (web/worker.ts fetchBytes, and the page's fetches for the
// runner, web/notebook/runner-worker.js fetchFor): a chunk request that never settled held a Sage run queued for good,
// and every later Sage run in that page with it (the grader's plain-worker investigation, #488 #552 #529 #551).
//
// 20 s: in a passing run of web/test-runner.mjs's stuck case (Nov 3), the Sage chunks (13.6 MB the largest) were
// answered within 50 ms of being asked for and finished within 250 ms; 20 s is that whole download 80 times over,
// and the bound is between pieces of data, never on the whole download, so a slow network still gets there.
export const STALL_LIMIT_MS = 20000;

/** What a fetch that stalled throws: `stalled` true, saying for how long nothing came. */
export function stalledError(ms) {
  return Object.assign(new Error(`no data for ${ms / 1000} s`), { stalled: true });
}

/**
 * The bytes at `url` (fetch's `init`), or a throw: HTTP <status> (with `status`) for an answer that isn't ok,
 * stalledError for STALL_LIMIT_MS (`stallMs`) without data, or the fetch's own error.
 * @param {string} url
 * @param {RequestInit} [init]
 * @param {number} [stallMs]
 * @returns {Promise<Uint8Array>}
 */
export async function fetchMoving(url, init = {}, stallMs = STALL_LIMIT_MS) {
  const ac = new AbortController();
  // (a caller's own signal aborts it too, as its own error, never as a stall)
  const own = init.signal;
  if (own?.aborted) throw own.reason;
  const relay = () => ac.abort(own.reason);
  own?.addEventListener("abort", relay, { once: true });
  let stalled = false, timer;
  const arm = () => {
    clearTimeout(timer);
    timer = setTimeout(() => ((stalled = true), ac.abort()), stallMs);
  };
  // (an error after the stall's abort is the stall's, whatever the browser calls it)
  const why = (e) => (stalled ? stalledError(stallMs) : e);
  arm();
  try {
    let r;
    try {
      r = await fetch(url, { ...init, signal: ac.signal });
    } catch (e) {
      throw why(e);
    }
    if (!r.ok) {
      // (its body let go at once: a failed answer whose body stays open would hold a connection a later fetch needs)
      // (its rejection, a body already broken off, handled here: never an unhandled rejection in the page)
      try { r.body?.cancel()?.catch(() => {}); } catch {}
      ac.abort();
      throw Object.assign(new Error(r.type === "opaqueredirect" ? "redirected" : `HTTP ${r.status}`), { status: r.status });
    }
    if (!r.body) {
      try {
        return new Uint8Array(await r.arrayBuffer());
      } catch (e) {
        throw why(e);
      }
    }
    const reader = r.body.getReader();
    const parts = [];
    let n = 0;
    for (;;) {
      arm();
      let x;
      try {
        x = await reader.read();
      } catch (e) {
        throw why(e);
      }
      if (x.done) break;
      parts.push(x.value);
      n += x.value.byteLength;
    }
    if (parts.length === 1) return parts[0];
    const out = new Uint8Array(n);
    let o = 0;
    for (const p of parts) {
      out.set(p, o);
      o += p.byteLength;
    }
    return out;
  } finally {
    clearTimeout(timer);
    own?.removeEventListener("abort", relay);
  }
}

// A fetchMoving tried again for a passing failure (plan v3.24 §8.1 item 3; #5398): in a hub or host restart window one
// failed chunk fetch became an ImportError in that cell. The runner's chunks are fetched here, by the page (web/notebook/
// runner-worker.js fetchFor), so this is where Chromium's runs get the retry the plain worker's own synchronous fetch
// has: two more tries, after 250 ms and 1 s, for no answer at all (the fetch threw, no status), a 5xx or 429. Never for
// a stall (it already waited its bound), a caller's abort (the wait between tries ends with it too), a redirect, or
// another status (a 404 is the same next time). A try again goes past the browser's cache (cache: "reload"): a 503
// kept for its max-age is not the server's answer now.
export const RETRY_DELAYS_MS = [250, 1000];
/** Whether a failed fetchMoving is worth another try. */
export function transientFetch(e, signal) {
  if (e?.stalled || signal?.aborted) return false;
  const status = e?.status;
  if (typeof status !== "number") return true;
  return status >= 500 || status === 429;
}
/** A wait of `ms`, ended early (rejected with its reason) by `signal`'s abort. */
export function abortableSleep(ms, signal) {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) return reject(signal.reason);
    const on = () => { clearTimeout(t); reject(signal.reason); };
    const t = setTimeout(() => { signal?.removeEventListener("abort", on); resolve(); }, ms);
    signal?.addEventListener("abort", on, { once: true });
  });
}
/**
 * fetchMoving, again after each of `delays` while it fails for a passing reason; its bytes, or its last error.
 * A caller's `redirect: "error"` is asked as "manual", so a redirect is an answer (status 0, never followed) and never
 * mistaken for a dropped connection.
 * @param {string} url
 * @param {RequestInit} [init]
 * @param {{ delays?: number[], sleep?: (ms: number, signal?: AbortSignal) => Promise<void>, stallMs?: number }} [o]
 * @returns {Promise<Uint8Array>}
 */
export async function fetchMovingRetried(url, init = {}, o = {}) {
  const delays = o.delays ?? RETRY_DELAYS_MS, sleep = o.sleep ?? abortableSleep, signal = init.signal;
  const first = init.redirect === "error" ? { ...init, redirect: "manual" } : init;
  for (let i = 0; ; i++) {
    if (signal?.aborted) throw signal.reason;
    try {
      // (o.stallMs undefined: fetchMoving's own default bound)
      return await fetchMoving(url, i === 0 ? first : { ...first, cache: "reload" }, o.stallMs);
    } catch (e) {
      if (i >= delays.length || !transientFetch(e, signal)) throw e;
      await sleep(delays[i], signal);
    }
  }
}
