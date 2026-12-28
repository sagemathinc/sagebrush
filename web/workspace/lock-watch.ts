// A Web Lock that the browser doesn't pass on. Chrome (seen in 159) sometimes leaves the requests for a lock waiting when the
// page that held it goes away: navigator.locks.query() shows them pending and nobody holding it, for good, and a request with
// `ifAvailable` is told it isn't free. Its queue is looked at again when one of the requests is given up, so one is made for that.

type Locks = { query(): Promise<{ held?: { name?: string }[]; pending?: { name?: string }[] }>; request(name: string, o: { signal: AbortSignal }, f: () => void): Promise<unknown> };

/** While a request for the lock `name` waits: looked at every `ms`, and the browser made to pass it on where nobody holds it.
 *  Call what this returns once the lock is held, or the request over. */
export function watchLock(locks: Locks, name: string, ms = 1500): () => void {
  let over = false, timer: ReturnType<typeof setTimeout>;
  const its = (l?: { name?: string }[]) => !!l?.some((x) => x.name === name);
  const look = async () => {
    try {
      const q = await locks.query();
      if (!over && its(q.pending) && !its(q.held)) {
        const c = new AbortController(), asked = locks.request(name, { signal: c.signal }, () => {}).catch(() => {});
        // (in the queue by then: given up before that, it would never have been in it)
        try { await locks.query(); } finally { c.abort(); }
        await asked;
      }
    } catch {}
    if (!over) timer = setTimeout(look, ms);
  };
  timer = setTimeout(look, ms);
  return () => { over = true; clearTimeout(timer); };
}
