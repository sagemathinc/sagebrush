// The host's own time, for clients to say until when a call of theirs may still be done (transport.ts).
//
// A client stops waiting for an answer after a while, but its call may still lie in a connection that has frozen (a
// laptop asleep, a network gone) and arrive much later. By then the person has been told, and has done something else.
// So the host gives its time (`beat`: with hello, and with each ping), a client's call carries until when, in that
// time, it may be begun (`by`), and one that comes later is refused, not done (transport.ts). The two computers'
// clocks are never compared: a client adds only the time it has itself waited since the beat came.
//
// The time (`t`, ms) is this process's steady clock, within a run of it (`e`, random). A steady clock may stand still
// while the computer sleeps, and the wall clock may be set: whenever the two move apart, by either, a new run begins,
// and a call with a time of another run is refused. So a sleep or a set clock may refuse a call, and never lets one in
// that is over MARGIN_MS late; the client takes that margin off (host-client.ts). (A virtual machine paused from
// outside stops both clocks, and can't tell.)
import { randomBytes } from "node:crypto";

export type Beat = { e: string; t: number };
export type Clocks = { steady: () => number; wall: () => number };
/** how far the two clocks may move apart within a run */
export const APART_MS = 500;
/** how late a call may at most be taken: the clocks APART_MS one way as the beat was given, and the other way now */
export const MARGIN_MS = 2 * APART_MS;

export class Beats {
  private e = ""; private from = 0; private apart = 0;
  constructor(private c: Clocks = { steady: () => performance.now(), wall: () => Date.now() }) { this.begin(this.c.steady(), this.c.wall()); }
  private begin(steady: number, wall: number) { this.e = randomBytes(9).toString("base64url"); this.from = steady; this.apart = wall - steady; }
  /** The host's time now. */
  now(): Beat {
    const steady = this.c.steady(), wall = this.c.wall();
    // (compared with the run's start, never with the last look: many short sleeps add up)
    if (!(Math.abs(wall - steady - this.apart) <= APART_MS) || steady < this.from) this.begin(steady, wall);
    return { e: this.e, t: Math.floor(steady - this.from) };
  }
  /** Whether a call that may be begun until `by` comes too late (or isn't one of this run's, or says no time at all). */
  late(by: unknown): boolean {
    const n = this.now(), b = by as Partial<Beat> | null;
    return !(b && typeof b === "object" && b.e === n.e && typeof b.t === "number" && n.t <= b.t);
  }
}
