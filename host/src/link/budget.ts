/** So many calls at once, then so many a minute: spend one (now: ms of a clock that only goes on), and how long until it's
 *  covered, 0 if it is. The host that's called ends a connection that has none left (transport.ts); the one that calls has
 *  a little less, and waits (peers/peers.ts). */
export function budget(burst: number, perMinute: number) {
  let left = burst, at = -Infinity, each = 60_000 / perMinute;
  return {
    spend(now: number): number { left = Math.min(burst, left + (now - at) / each) - 1; at = now; return Math.max(0, Math.ceil(-left * each)); },
    /** From now on so many a minute. (Calls that wait already go when they were to: the next ones come after them) */
    pace(n: number, now: number) { left = Math.min(burst, left + (now - at) / each); at = now; if (left < 0) left *= (each * n) / 60_000; each = 60_000 / n; },
    empty() { left = Math.min(left, 0); },
  };
}
export type Budget = ReturnType<typeof budget>;
