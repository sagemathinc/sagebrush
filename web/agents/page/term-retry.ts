// Waits between attempts to reach a terminal's host. The first attempt is immediate.
// If the host said it was stopping, split the two-second wait in two: a quick restart
// gets one more chance, and the later waits stay the same.
const AGAIN_MS = [500, 1000, 2000, 4000, 8000, 15_000];
const RESTART_MS = [500, 1000, 1000, 1000, ...AGAIN_MS.slice(3)];

export function retryAfter(tries: number, restarting: boolean): number {
  const waits = restarting ? RESTART_MS : AGAIN_MS;
  return tries ? waits[Math.min(tries, waits.length) - 1] : 0;
}
