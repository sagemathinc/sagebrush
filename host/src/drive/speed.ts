// How fast a save, or a copy put back, really went the last times (host/docs/drive.md, "How fast it was"): numbers for a
// forecast ("100 GB takes about …"), so only of runs that say something of this computer and its line.
//   - Meter, in the saving process: from the first piece of a file's bytes to the last, without what it waited for the site, the
//     person or a line, and the time the computer slept. Where our own brake holds it, only from when the line has been full, and for a minute at least. What came before (walking the folder, reading the copy's lists) doesn't grow with the bytes.
//   - Speeds, in the host: the last KEEPS of each kind, in speeds.json beside the drive's other files. Numbers alone: no
//     name, no path, no address.
import { readFileSync, renameSync, rmSync, writeFileSync, mkdirSync } from "node:fs";
import { dirname } from "node:path";

const LIMITS = ["line", "processor", "disk", "storage", "unknown"] as const, KINDS = ["up", "down", "put", "back"] as const;
/** `at`: when it was over, ms; `bytes`: what really went over the line; `ms`: how long that took; `limit`: what kept it from going faster */
export type Speed = { at: number; bytes: number; ms: number; limit: (typeof LIMITS)[number] };
/** a save; a saved copy put back; a folder put away, read back and compared; one brought back */
export type SpeedKind = (typeof KINDS)[number];
/** …with the middle of the last KEEPS, bytes a second */
export type SpeedsNow = { [K in SpeedKind]?: Speed & { usual: number } };
const KEEPS = 5;

/** Whether it says anything: 20 MB, or 5 MB that took ten seconds. A smaller one is mostly beginning and end. */
export const tells = (s: Pick<Speed, "bytes" | "ms">) => s.ms > 0 && (s.bytes >= 20_000_000 || (s.bytes >= 5_000_000 && s.ms >= 10_000));

/** With a brake of ours, how long it has to go on once the line has been full. */
const STEADY = 60_000;
/** No beat for so long: the computer slept. */
const SLEPT = 30_000;

/** When something began: a piece, or a wait. */
export type Since = { at: number; asleep: number; pieces: number };

export class Meter {
  private from = 0; private cpu0 = 0; private was = false; private all = 0; private pieces = 0;
  private sum = { bytes: 0, pieces: 0, flight: 0, slow: 0, waited: 0, to: 0, cpu: 0 };
  /** since the last piece: they count once another one came after them */
  private slow = 0; private waits = 0;
  private last = 0; private asleep = 0;
  /** how many are on their way, and since when at least one is (counted up to then): several at once take the time of one */
  private open = 0; private busy: Since = { at: 0, asleep: 0, pieces: 0 };
  private now: () => number; private cpu: () => number; private full: (() => boolean) | null;
  /** `full`: where a brake of ours holds it, whether the line has been full since it began */
  constructor(o: { full?: () => boolean; now?: () => number; cpu?: () => number } = {}) {
    this.full = o.full ?? null; this.now = o.now ?? (() => performance.now());
    this.cpu = o.cpu ?? (() => { const c = process.cpuUsage(); return (c.user + c.system) / 1000; });
    this.last = this.now();
  }
  /** Once a second: a clock that went on by far more means that the computer slept. */
  beat() { const t = this.now(), d = t - this.last; this.last = t; if (d > SLEPT) { this.asleep += d; this.waits += d; } }
  /** From here on. */
  since(): Since { this.beat(); return { at: this.now(), asleep: this.asleep, pieces: this.pieces }; }
  /** ms since then, awake */
  private awake(s: Since) { this.beat(); return Math.max(0, this.now() - s.at - (this.asleep - s.asleep)); }
  private starts() { this.from = this.now() || 1e-9; this.cpu0 = this.cpu(); this.slow = this.waits = 0; }
  /** A piece is about to go, or to be fetched. */
  begins(): Since { const s = this.since(); if (!this.from) this.starts(); if (!this.open++) this.busy = s; return s; }
  private over() { const ms = this.awake(this.busy); this.busy = this.since(); this.open--; return ms; }
  /** …and it did. */
  moved(bytes: number) {
    const s = this.sum;
    s.flight += this.over(); s.bytes += bytes; s.pieces++; s.slow += this.slow; s.waited += this.waits; s.to = this.now(); s.cpu = this.cpu() - this.cpu0;
    this.slow = this.waits = 0; this.all += bytes; this.pieces++;
    // (until then it went as fast as was tried, which says nothing of the line: it begins anew)
    if (this.full && !this.was && this.full()) { this.was = true; this.sum = { bytes: 0, pieces: 0, flight: 0, slow: 0, waited: 0, to: 0, cpu: 0 }; this.starts(); }
  }
  /** …or it didn't: there was no line, or something was wrong with the store. (While others go, it held up nothing.) */
  failed(s: Since) { const ms = this.awake(s); this.over(); if (!this.open && s.pieces === this.pieces) this.waits += ms; }
  /** …or the store said that it's asked too much. */
  refused(s: Since) { const ms = this.awake(s); this.over(); this.slowed(ms); }
  /** It waited because the store said so. */
  slowed(ms: number) { if (!this.open) this.slow += ms; }
  /** It waited for a line. */
  waited(ms: number) { if (!this.open) this.waits += ms; }
  /** …for the site's or the person's word, since then. */
  asked(s: Since) { this.waited(this.awake(s)); }
  /** What it came to; null: it says nothing. `of`: the bytes of the files that were done with. Where far less went, most of it was there
   *  already, and that isn't how long as much takes that isn't. (What's compressed well isn't kept either, then.) */
  end(of = 0, at = Date.now()): Speed | null {
    const s = this.sum, ms = Math.round(s.to - this.from - s.waited), net = s.flight >= ms / 2, slow = s.slow >= ms / 5;
    if (!this.from || !tells({ bytes: s.bytes, ms }) || this.all < of / 4) return null;
    // (our own brake: it says something only of a line that has been full, or where something else was slower)
    if (this.full && (ms < STEADY || (!this.was && net && !slow))) return null;
    // (small pieces: most of it is the way there and back, not the line's width)
    return { at, bytes: s.bytes, ms, limit: slow ? "storage" : net ? (s.bytes / s.pieces < 1_000_000 ? "unknown" : "line") : s.cpu >= 0.7 * ms ? "processor" : "disk" };
  }
}

const good = (x: unknown): x is Speed => { const s = x as Speed; return !!s && [s.at, s.bytes, s.ms].every((n) => Number.isSafeInteger(n) && n > 0) && LIMITS.includes(s.limit); };
const only = ({ at, bytes, ms, limit }: Speed): Speed => ({ at, bytes, ms, limit });

export class Speeds {
  private kept: { [K in SpeedKind]?: Speed[] } = {};
  constructor(private file: string) {
    // (not there, or damaged: nothing is known, and the next run begins it anew)
    try { const x = JSON.parse(readFileSync(file, "utf8")) as Record<string, unknown>; for (const k of KINDS) { const l = x?.[k]; if (Array.isArray(l) && l.some(good)) this.kept[k] = l.filter(good).map(only).slice(-KEEPS); } } catch {}
  }
  /** Keep one; false: it says too little, or isn't one. */
  add(kind: SpeedKind, s: Speed): boolean {
    if (!KINDS.includes(kind) || !good(s) || !tells(s)) return false;
    this.kept[kind] = [...(this.kept[kind] ?? []), only(s)].slice(-KEEPS);
    // (no room for it: it's known till the host ends)
    const part = this.file + ".part";
    try { mkdirSync(dirname(this.file), { recursive: true, mode: 0o700 }); writeFileSync(part, JSON.stringify(this.kept), { mode: 0o600 }); renameSync(part, this.file); } catch { try { rmSync(part, { force: true }); } catch {} }
    return true;
  }
  now(): SpeedsNow {
    const out: SpeedsNow = {};
    for (const k of KINDS) {
      const l = this.kept[k];
      if (!l?.length) continue;
      const by = l.map((s) => (s.bytes * 1000) / s.ms).sort((a, b) => a - b), n = by.length;
      out[k] = { ...l[n - 1], usual: Math.round((by[(n - 1) >> 1] + by[n >> 1]) / 2) };
    }
    return out;
  }
}
