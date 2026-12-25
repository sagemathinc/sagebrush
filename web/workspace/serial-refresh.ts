// One refresh at a time, for the file sidebar (browser.ts): a refresh asked for while another runs is made once more
// after it, so an older list, answered late, never draws over a newer one, and each caller's promise ends after a list
// read since its call. The running promise is cleared in the same step as the last `again` is read, never a microtask
// later: one asked for in between would get a promise no read follows (#1805). Unit-tested on its own, with list
// answers the test controls: web/workspace/test-refresh-serial.mjs.

/** `once` serialized: the returned refresh runs it now, or, if a run is going, once more after that run (however many
 *  ask meanwhile); its promise ends when the run that covers the caller ends. */
export function serialRefresh(once: () => Promise<void>): () => Promise<void> {
  let refreshing: Promise<void> | null = null, again = false;
  return function refresh(): Promise<void> {
    if (refreshing) { again = true; return refreshing; }
    refreshing = (async () => { try { do { again = false; await once(); } while (again); } finally { refreshing = null; } })();
    return refreshing;
  };
}
