// The page's one reservation for bytes read whole into memory
// (design/capabilities.md §8, §2b): the migrator now, the file broker's
// reads later.  A read reserves its size before it reads anything; while the
// reservation can't hold it, it waits, first come first served.  One larger
// than the whole reservation waits until nothing else is held, then has it
// alone.  Released when done, in a finally, and idempotently.

/** The page-wide reservation: 256 MiB. */
export const RESERVE_BYTES = 256 * 2 ** 20;

// (one for the page, whichever of its scripts asks: the Agents page's older-files.js has this file's code too)
const R: { held: number; waiting: { n: number; go: () => void }[] } = ((globalThis as any)[Symbol.for("sagebrush.reserve")] ??= { held: 0, waiting: [] }), waiting = R.waiting;

/** A reservation, its own: called, it is released (idempotently); `n` its size, `live()` whether it is still
 * held.  Whoever reads bytes whole in its name is given it, and checks it (the hardening review: the page's total alone
 * can't say whose a reservation is). */
export type Release = (() => void) & { readonly n: number; live(): boolean };
function token(n: number): Release {
  let done = false;
  const release = (() => {
    if (done) return;
    done = true;
    R.held -= n;
    next();
  }) as Release;
  Object.defineProperty(release, "n", { value: n });
  (release as { live: () => boolean }).live = () => !done;
  return release;
}

function fits(n: number) {
  return R.held === 0 || R.held + n <= RESERVE_BYTES;
}
function next() {
  while (waiting.length && fits(waiting[0].n)) {
    const w = waiting.shift()!;
    R.held += w.n;
    w.go();
  }
}

/** `n` bytes reserved (waiting for room, in order); resolves to the release, which may be called more than once. */
export function reserve(n: number): Promise<Release> {
  n = Math.max(0, Math.ceil(n));
  const release = token(n);
  if (!waiting.length && fits(n)) {
    R.held += n;
    return Promise.resolve(release);
  }
  return new Promise((ok) => {
    waiting.push({ n, go: () => ok(release) });
  });
}

/** `n` bytes reserved now, if they can be at once (nothing waiting, and room, as reserve's rule); else null,
 * nothing reserved.  For a holder of the workspace's lock, which may never wait for a reservation (a reader
 * reserves before taking the lock: waiting here could wait for ever on one holding a reservation that waits
 * for the lock). */
export function tryReserve(n: number): Release | null {
  n = Math.max(0, Math.ceil(n));
  if (waiting.length || !fits(n)) return null;
  R.held += n;
  return token(n);
}

/** What is reserved now, and how many wait (for tests and the Storage panel). */
export function reserved(): { held: number; waiting: number } {
  return { held: R.held, waiting: waiting.length };
}
