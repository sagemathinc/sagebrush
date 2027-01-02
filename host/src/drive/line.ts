// How fast the drive sends (or fetches) so that the person's own traffic on the line stays quick (host/docs/drive.md, "How
// fast"). A line that is full makes everything on it wait: so a tiny request goes to the store once a second beside the
// bytes, on a connection of its own, and what it takes longer than on the line at rest is how long the others wait too,
// whichever device they're on. Longer than BOUND: slower by a third, or by half when it's far longer. Less than half of BOUND: faster
// by a sixteenth (by half, until the line has been full once).
//   - The line at rest is measured before the start and every REST_EVERY, with a quarter of the speed for REST_MS: what
//     we send ourselves would hide it. The least of the last three counts, so one taken while others filled the line
//     does no harm. A line whose answers vary by themselves (Wi-Fi) gets a wider bound.
//   - The lesser of the last two answers is what's compared, and one that this process itself was late for counts for nothing.
//   - "quiet", what goes on by itself: nine tenths of what the line did when it was last full, so that others hardly wait. "wait", when the
//     person waits for it: nearly all of that. Others may have had the line then: so after CALM without a late answer more is tried, and
//     more again, in big steps up to half of the most it ever did.
//   - "all": no brake at all, and nothing is asked (a folder that the person puts away, or a copy that's put back), until
//     the person says "gently": then as "quiet".
//   - On Wi-Fi answers also come late by themselves, now and then, whatever we send. So one late answer makes it slower for a few
//     seconds, but says something of the line only when the next ones are late too, when it comes again at such a speed within AGAIN, or
//     when more had just been tried. One that says nothing also leaves the shorter CALM.
//   - What the person waits for begins with FIRST bytes at BLIND, unmeasured: most saves are over by then. On a slow line these
//     still stand in the queue when it's measured, so a measurement goes on while its answers still come sooner and sooner.
//   - Never slower than LEAST: what's sent in one piece has to arrive before the store's time for it is over.
//   - No answer in time counts as a late one. Where there has never been one, the speed stays at BLIND.
// Line decides (its clock is the caller's, so a test has a clock and a line of its own); giveWay asks and tells the pace.
import { Agent as HttpAgent, request as httpRequest } from "node:http";
import { Agent as HttpsAgent, request as httpsRequest } from "node:https";
import type { Pace } from "./s3.ts";

export type Way = "quiet" | "wait" | "all";
type Gives = Exclude<Way, "all">;
/** bytes a second */
export const LEAST = 50_000, START = 250_000, BLIND = 1_000_000, MOST = 1_000_000_000;
/** bytes */
export const FIRST = 500_000;
const BOUND = { quiet: 20, wait: 60 }, BOUND_MOST = 200, SHARE = { quiet: 0.9, wait: 0.97 }, CALM = { quiet: 60_000, wait: 20_000 };
export const REST_EVERY = 300_000, REST_MS = 3000, REST_MOST = 15_000;
const REST_ASK = 300, ASK = 1000, LATE = 3000, STAYS = 5000, AGAIN = 20_000;

export class Line {
  /** bytes a second, now */
  rate = LEAST;
  /** what's gone back to after the line was measured at rest */
  private going = START;
  private rests: number[] = []; private vary = 0;
  private last: number[] = [];
  private resting: { since: number; took: number[]; falls: boolean } | null = null;
  private rested = -Infinity;
  /** what the line did when it was full; 0: it hasn't been */
  private top = 0;
  /** the most that ever went */
  private best = 0;
  /** when an answer last came late, or nearly */
  private late = 0;
  /** …whether that said nothing of the line; how fast it went then; and when more than `top` was last tried */
  private odd = false; private hit = 0; private tried = 0;
  constructor(public way: Gives) {}
  /** whether it has been full once: until then what goes is only what's tried */
  get full() { return this.top > 0; }
  /** ms until it's to be asked again */
  get next() { return this.resting ? REST_ASK : ASK; }
  private get most() { return this.top ? Math.max(LEAST, this.top * SHARE[this.way]) : MOST; }
  /** What an answer took: `ms`, or null when there was none in time. `went`: the bytes a second since the one before. */
  answer(now: number, ms: number | null, went: number): void {
    if (!this.resting && now - this.rested >= REST_EVERY) {
      if (this.rests.length) this.going = this.rate;
      this.resting = { since: now, took: [], falls: true };
      this.rate = this.rests.length ? Math.max(LEAST, this.going / 4) : LEAST;
      return;
    }
    if (this.resting) {
      const r = this.resting;
      r.falls = ms === null || ms < Math.min(...r.took) - 5;
      // (as long as each comes sooner than the one before, that's a queue running empty, and no line that varies by itself)
      if (ms !== null) { if (r.falls && r.took.length === 1) r.took = [ms]; else r.took.push(ms); }
      if (now - r.since < (r.falls ? REST_MOST : REST_MS)) return;
      this.resting = null; this.rested = now; this.last = [];
      if (r.took.length) {
        const by = r.took.sort((a, b) => a - b), least = by[0];
        this.rests = [...this.rests, least].slice(-3);
        this.vary = by[by.length >> 1] - least;
      }
      this.rate = this.rests.length ? Math.min(this.most, this.going) : BLIND;
      return;
    }
    if (!this.rests.length) { if (ms !== null) this.rested = -Infinity; return; }
    this.best = Math.max(this.best, went);
    this.last.push(ms ?? LATE);
    if (this.last.length < 2) return;
    const over = Math.min(...this.last.slice(-2)) - Math.min(...this.rests), bound = Math.max(BOUND[this.way], Math.min(BOUND_MOST, 3 * this.vary));
    if (over > bound) {
      // (what went is what the line could do, or less, where others were on it: so what it did before counts too)
      const since = now - this.late;
      this.odd = this.top > 0 && now - this.tried > STAYS && since >= STAYS && !(since < AGAIN && this.rate >= 0.8 * this.hit);
      if (since >= STAYS) this.hit = this.rate;
      this.top = Math.max(went, this.odd ? this.top : this.top * 0.9); this.last = []; this.late = now;
      this.rate = Math.max(LEAST, Math.min(this.most, Math.min(this.rate, went) * (over > 2 * bound ? 0.5 : 2 / 3)));
    } else if (this.last.length > 3 && Math.min(...this.last.slice(-4)) - Math.min(...this.rests) > bound / 2) {
      // (all but full, four times running: as it is, for the one who waits)
      this.top = Math.max(went, this.top); this.late = now; this.rate = Math.min(this.rate, this.most);
    } else if (went > 0.7 * this.rate) {
      const calm = now - this.late > (this.odd ? CALM.wait : CALM[this.way]), by = !this.top || (calm && this.rate < this.best / 2) ? 1.5 : 1.06;
      if (calm && this.rate >= this.most) { this.top *= by; this.tried = now; }
      this.rate = Math.min(this.most, this.rate * by);
    }
  }
}

/** One small request to the store that needs no access and touches nothing there: a HEAD of the bucket. Its ms; null: no answer
 *  in time; undefined: this process was busy itself meanwhile, so it says nothing. */
export function asker(url: () => string | null): { ask: () => Promise<number | null | undefined>; close: () => void } {
  const agents = { http: new HttpAgent({ keepAlive: true, maxSockets: 1 }), https: new HttpsAgent({ keepAlive: true, maxSockets: 1 }) };
  const ask = () => new Promise<number | null | undefined>((resolve) => {
    const u = url();
    if (!u) return resolve(undefined);
    const t0 = performance.now(); let beat = t0, busy = false, over = false;
    const seen = () => { const t = performance.now(); if (t - beat > 40) busy = true; beat = t; };
    const beats = setInterval(seen, 10);
    const end = (v: number | null) => { if (over) return; over = true; seen(); clearInterval(beats); clearTimeout(late); resolve(busy ? undefined : v); };
    const https = u.startsWith("https:");
    const req = (https ? httpsRequest : httpRequest)(u, { method: "HEAD", agent: https ? agents.https : agents.http }, (res) => { end(performance.now() - t0); res.resume(); res.on("error", () => {}); });
    const late = setTimeout(() => { end(null); req.destroy(); }, LATE);
    req.on("error", () => end(null));
    req.end();
  });
  return { ask, close: () => { agents.http.destroy(); agents.https.destroy(); } };
}

/** Have `pace` go as fast as the line allows, until it's stopped. */
export function giveWay(pace: Pace, way: Way, ask: () => Promise<number | null | undefined>): { line: Line; hurry: () => void; /** as what goes by itself, from now on */ gently: () => void; stop: () => void } {
  const line = new Line(way === "all" ? "quiet" : way);
  let stopped = false, timer: ReturnType<typeof setTimeout> | null = null, went = pace.went, at = performance.now();
  let braked = way !== "all";
  pace.rate = braked ? line.rate : 0;
  const hurry = () => { if (!braked) return; line.way = "wait"; pace.first = { bytes: FIRST, rate: BLIND }; };
  if (way === "wait") hurry();
  const round = async () => {
    // (nothing goes while files are read: then nothing is asked either; nor during the first bytes)
    if (pace.went !== went && pace.went > pace.first.bytes) {
      const ms = await ask(), now = performance.now(), n = pace.went;
      if (stopped) return;
      if (ms !== undefined) { line.answer(now, ms, ((n - went) * 1000) / (now - at)); pace.rate = line.rate; }
      went = n; at = now;
    } else { went = pace.went; at = performance.now(); }
    if (!stopped) timer = setTimeout(() => void round(), line.next);
  };
  const start = () => { timer = setTimeout(() => void round(), 0); };
  const gently = () => {
    line.way = "quiet"; pace.first = { bytes: 0, rate: 0 };
    if (braked || stopped) return;
    braked = true; pace.rate = line.rate; went = pace.went; at = performance.now(); start();
  };
  if (braked) start();
  return { line, hurry, gently, stop: () => { stopped = true; if (timer) clearTimeout(timer); } };
}
