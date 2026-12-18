// A synchronous fetch, tried again when it failed for a passing reason (plan v3.24 §8.1 item 3: one failed lazy asset
// fetch became an ImportError in that cell, in a hub restart window; the next import tried again, but that cell had
// already failed).  web/lib-lazy.ts fetchSync uses it: two more tries, after 250 ms and 1 s, then the last error.
// A passing reason: no answer at all (a dropped connection: the request threw, with no status), a 5xx, or 429.  Not
// a timeout (the request already waited its whole bound: a third of that again is no help), nor any other status (a
// 404 is the same next time).

export const RETRY_DELAYS_MS = [250, 1000];

/** Whether a failed attempt's error is worth another try. */
export function transient(e: any): boolean {
  if (e?.timeout) return false;
  const status = e?.status;
  if (typeof status !== "number") return true;
  return status >= 500 || status === 429;
}

// Wait, synchronously: Atomics.wait where it may block (a worker), else a bounded busy loop (a page's main thread,
// which may not block: never reached by the worker's fetches, kept so the function is total)
export function sleepSync(ms: number) {
  try {
    Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
    return;
  } catch {}
  const end = Date.now() + ms;
  while (Date.now() < end) {}
}

/** `attempt()`, again after each of `delays` while it fails for a passing reason; its value, or its last error. */
export function retrySync<T>(attempt: () => T, delays: number[] = RETRY_DELAYS_MS, sleep: (ms: number) => void = sleepSync): T {
  for (let i = 0; ; i++) {
    try {
      return attempt();
    } catch (e) {
      if (i >= delays.length || !transient(e)) throw e;
      sleep(delays[i]);
    }
  }
}
