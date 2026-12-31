// "Stop everything", this host's own rules: what pauses it, which browsers it writes down then, and what lets one in again.
// It keeps the record and answers; who asks (the relay's line, the calls, the command) and what is paused are others'.
//   - A stop has a number, and only the site gives one. The host keeps the highest it has acted on: the same or an older one
//     does nothing. A browser that presses at the host pauses it without a number, which comes with the site's record.
//   - "going N" from the site never has this host go on. One that hadn't heard of N missed that stop, and pauses. Only a new
//     host, with no number and no browser yet, takes it as known.
//   - At a stop the host writes down the browsers it has an answer for, each with the identity it knew then, also one that
//     hadn't come back after the stop before. One first answered for less than BEFORE_MS before the stop, or since, isn't
//     let in by its sign-in. Times only shut out. The stop's is how long ago it was, by the site; the rest is this host's
//     own clock, and what was written while that was ahead, before it was set back, counts as too late.
//   - A browser that was written down is let in by both: its connection, which proves its key, and the site's statement that
//     its identity signed in afresh after the stop. A statement answers one question of this host's, soon, and counts once.
//   - Being let in starts nothing: a browser that is in says so (startAgain), or the computer's own command does.
//   - Going on lets in no other browser: each still owes its own resume, over a restart too. After a stop only those that were
//     let in may do anything (`free`): one this host can't tell, or that came by some other way, may not.
//   - A voucher lifts nothing: a browser that was here before a stop comes back only as said above, also if it was removed
//     since. One never known here is let in by a voucher made since the last stop, and owes its own statement like the others.
//   - Codes and approvals count only while the epoch they were made in lasts: every stop begins a new one.
//   - A command-line device goes on with this host only if the person typed the yes for it at this computer, as for such a one,
//     well before the stop. Any other that says it's one owes as a browser does: that's only what it said itself.
//   - Which browsers' terminals and notebooks needn't stand still is settled at the stop too (`spare`): of those that a sign-in
//     would let in. A yes or a removal later changes nothing of it; another stop meanwhile may only shorten it.
//   - One that is on no list after a stop (the record was lost, or it fell off some other way) is taken at the next one as
//     having come too late.
//   - A record that can't be read is put aside, and the host is paused, with nobody in: only its own command, or a new stop of
//     the site's, goes on from there.
//   - It fails shut: a pause holds though it can't be written down, and going on is written before it's so.
import { randomBytes } from "node:crypto";
import { renameSync } from "node:fs";
import { readState, writeState, type StateFormat } from "../state-file.ts";

/** A browser first answered for this long before a stop, or later, may be why there was one */
const BEFORE_MS = 10 * 60_000;
/** The clock set back by more than this is noted; less is within BEFORE_MS */
const BACK_MS = 60_000;
/** …and written down again once it's this much further */
const CLOCK_MS = 60_000;
/** How long the command waits for the site's record */
export const HEAR_MS = 30_000;
const RANGES = 20;
/** A sign-in is good for no longer than this */
const LEFT_MS = 10 * 60_000;
/** So many names are kept of those that were known before a stop: with more, no voucher counts after it */
const BEFORE = 20_000;
/** An answer of the site's that took longer than this was kept back on the way */
const ANSWER_MS = 30_000;

type Noted = { key: string; /** as the host knew it then: none, and no sign-in can let it in */ identity?: string; /** a fresh sign-in lets it in */ may: boolean; /** a command-line device, by the person's yes at this computer: it goes on with the host */ goes?: true };
type Kept = {
  /** the highest stop this host has acted on, or takes as known; 0: none */
  known: number;
  /** whose stops these numbers count: another account's begin anew */
  of?: string;
  paused: boolean;
  /** the stop it's paused for, or went on from last; null: pressed at this host, and the site hasn't given a number */
  stop: number | null;
  /** when the first of the stops it hasn't gone on from was, by its own clock */
  since: number | null;
  /** who pressed: the site's number, the command here, or a browser at this host (what it's called) */
  by: "site" | "command" | { browser: string } | null;
  /** it hadn't heard of that stop while it stood */
  missed: boolean;
  /** the highest stop it went on from */
  went: number;
  /** the browsers there were at the stop that haven't come back */
  owe: Noted[];
  /** those let in since the last stop, once it went on; while it's paused, those the person has answered for since */
  free: string[];
  /** the browsers whose terminals and notebooks go on while it's paused */
  spare: string[];
  /** every one this host knew at a stop, here or gone, answered for, waiting or refused, by its key or its identity (either may
   *  stand as `key`), that wasn't let in since. Never shortened till the next stop writes it anew */
  before: { key: string; identity?: string }[];
  /** …and that nobody is missing there. If somebody is, or may be, no voucher counts after that stop */
  whole: boolean;
  /** how many times it was paused; and when the last stop was, by its own clock */
  epoch: number; at: number;
  /** the statements that were used for this stop */
  used: string[];
  last: Last | null;
  /** the furthest its clock has been, and from where to where it was set back */
  clock: number; back: [number, number][];
};
export type Last = { by: "browser" | "command"; at: number; name?: string };
export type Known = { key: string; identity?: string; /** when it was answered for */ answered: number; /** the person said yes to it at this computer, as to a command-line device; else it counts as a browser */ line?: boolean };
/** What the site says of a sign-in; `after`: how long after the stop it was */
export type Statement = { id: string; /** as it was asked with */ once: string; account: string; host: string; n: number; identity: string; after: number; /** ms it's still good for */ left: number };
export type Row = { n: number; state: "stopped" | "going"; /** how long ago the stop was */ ago?: number };
export type Heard = { n: number; paused: boolean; /** it had missed it */ missed?: true; /** it went on from that very stop: the site is to be told again */ went?: true };
export type In = { in: true } | { no: "paused" | "number" | "unknown" | "identity" | "site" | "sign-in"; why: string };
export type StopOptions = {
  path: string; host: string; account: () => string | null;
  now?: () => number;
  /** a clock that nobody can set */
  steady?: () => number;
  /** whether this host was ever stopped, kept elsewhere than at `path` */
  once?: { get: () => boolean; set: () => void };
  /** what a browser is called here */
  name?: (key: string) => string | undefined;
  /** the browsers there are, that were answered for */
  browsers: () => Known[];
  /** …and those that wait to be */
  waiting?: () => { key: string; identity?: string }[];
  /** every key and identity this host knows of, whatever became of them; `whole`: none was ever forgotten */
  everybody?: () => { names: string[]; whole: boolean };
  /** which connection to the site there is now */
  line?: () => unknown;
  /** the site's statement, asked for on this host's own line */
  ask: (q: { n: number; identity: string; once: string }) => Promise<Statement | null>;
  /** it paused, or went on; `n`: the stop it went on from, which the site is told */
  changed?: (x: { paused: boolean; n: number | null }) => void;
  log?: (s: string) => void;
};

const num = (x: unknown): x is number => typeof x === "number" && Number.isSafeInteger(x) && x >= 0;
const str = (x: unknown, max = 200): x is string => typeof x === "string" && x.length > 0 && x.length <= max;
const STOP: StateFormat<Kept> = {
  name: "stop", version: 1,
  initial: () => ({ known: 0, paused: false, stop: null, since: null, by: null, missed: false, went: 0, owe: [], free: [], spare: [], before: [], whole: true, epoch: 0, at: 0, used: [], last: null, clock: 0, back: [] }),
  check: (d) => {
    const k = d as Kept;
    if (!k || typeof k !== "object" || !num(k.known) || !num(k.went) || !num(k.clock) || typeof k.paused !== "boolean" || typeof k.missed !== "boolean" || !(k.stop === null || num(k.stop)) || !(k.since === null || Number.isFinite(k.since))) throw new Error("not a stop's record");
    if (k.of !== undefined && !str(k.of)) throw new Error("whose stops they are");
    if (!Array.isArray(k.owe) || !k.owe.every((x) => str(x?.key) && (x.identity === undefined || str(x.identity)) && typeof x.may === "boolean")) throw new Error("its browsers");
    if (![k.free, k.spare].every((l) => Array.isArray(l) && l.every((x) => str(x)))) throw new Error("who is in");
    if (!Array.isArray(k.before) || !k.before.every((x) => str(x?.key) && (x.identity === undefined || str(x.identity))) || typeof k.whole !== "boolean" || !num(k.epoch) || !num(k.at)) throw new Error("who was there");
    if (!Array.isArray(k.used) || !k.used.every((x) => str(x)) || !Array.isArray(k.back) || !k.back.every((r) => Array.isArray(r) && r.length === 2 && r.every(num))) throw new Error("what it used");
    if (!(k.by === null || k.by === "site" || k.by === "command" || typeof k.by?.browser === "string")) throw new Error("who paused it");
    if (k.last !== null && !((k.last.by === "browser" || k.last.by === "command") && num(k.last.at))) throw new Error("how it went on");
    return k;
  },
};

export class Stops {
  private k: Kept;
  /** the browsers let in since the stop. Not kept, but for those the person answered for (`free`): after a restart each
   *  other shows a new statement */
  private in = new Set<string>();
  private now: () => number;
  private steady: () => number;

  constructor(private o: StopOptions) {
    this.now = o.now ?? Date.now;
    this.steady = o.steady ?? (() => performance.now());
    try {
      this.k = readState(o.path, STOP);
      if (!this.k.epoch && o.once?.get()) throw new Error("it's gone, and this computer was stopped before");
      if (this.k.paused) for (const x of this.k.free) this.in.add(x);
    }
    catch (e) {
      const aside = `${o.path}.unread-${Date.now()}`, t = this.now();
      o.log?.(`[stop] this computer's record of stops can't be read (${(e as Error).message}): it's kept as ${aside}, and everything here is paused`);
      try { renameSync(o.path, aside); } catch {}
      // (an epoch that no earlier one was)
      this.k = STOP.initial();
      this.shut({ ...this.k, whole: false, paused: true, since: t, by: "command", epoch: Date.now(), at: t, clock: t });
    }
    this.tick();
  }

  get paused() { return this.k.paused; }
  /** the stop it's paused for; null: not paused, or it has no number yet */
  get n() { return this.k.paused ? this.k.stop : null; }
  /** …or that it went on from last: what a browser that owes names */
  get stop() { return this.k.stop; }
  get missed() { return this.k.paused && this.k.missed; }
  /** how long ago it was paused, by its own clock, and by whom */
  get ago() { return this.k.paused && this.k.since !== null ? Math.max(0, this.now() - this.k.since) : undefined; }
  get by() { return this.k.by; }
  /** What only such browsers used goes on while it's paused. */
  spares(key: string) { return this.k.spare.includes(key); }
  /** How it is with one browser. free: it owes nothing; in: let in, while this host is paused; owes: its own sign-in lets it in; never:
   *  only the person does, at this computer or from a browser that's in. */
  me(key: string): "free" | "in" | "owes" | "never" {
    if (this.mayCall(key)) return this.k.paused ? "in" : "free";
    const x = this.k.owe.find((x) => x.key === key);
    return x?.goes ? "free" : x?.may && x.identity && this.k.stop !== null ? "owes" : "never";
  }
  /** how many still have to be let in */
  get others() { return this.k.owe.filter((x) => !x.goes && !this.in.has(x.key)).length; }
  /** What a code, a voucher or an open approval was made in: it counts for nothing in another. */
  get epoch() { return this.k.epoch; }
  /** when and how it last went on */
  get last(): Last | undefined { return this.k.last ?? undefined; }

  // (that there is such a record is known in another place first: one that's gone is no fresh start)
  private write(k: Kept) {
    let bad: unknown;
    if (k.epoch && !this.o.once?.get()) try { this.o.once?.set(); } catch (e) { bad = e; }
    writeState(this.o.path, STOP, k);
    if (bad) throw bad;
  }
  /** Going on, or less to owe: only once it's written down. */
  private open(k: Kept) { this.write(k); this.k = k; }
  /** Shut at once, written down or not. */
  private shut(k: Kept) {
    this.k = k;
    try { this.write(k); } catch (e) { this.o.log?.(`[stop] paused, but that couldn't be written down: ${(e as Error).message}`); }
  }

  /** Look at the clock: also called now and then while nothing happens. */
  tick(): number {
    const t = this.now(), { clock } = this.k;
    if (clock - t > BACK_MS) {
      const back = [...this.k.back, [t, clock] as [number, number]].sort((a, b) => a[0] - b[0]);
      // (only so many are kept: the two that are nearest become one, with what's between them)
      while (back.length > RANGES) { let i = 0; for (let j = 1; j < back.length - 1; j++) if (back[j + 1][0] - back[j][1] < back[i + 1][0] - back[i][1]) i = j; back.splice(i, 2, [back[i][0], Math.max(back[i][1], back[i + 1][1])]); }
      this.shut({ ...this.k, clock: t, back });
    } else if (t - clock > CLOCK_MS) this.shut({ ...this.k, clock: t });
    return t;
  }

  private pause(n: number | null, ago: number, missed: boolean, by: NonNullable<Kept["by"]>) {
    const t = this.tick(), k = this.k, at = Math.max(0, t - ago);
    const since = k.paused && k.since !== null ? Math.min(k.since, at) : at, noted = new Map(k.owe.map((x) => [x.key, x])), letIn = new Set([...k.free, ...this.in]);
    const owe = this.o.browsers().map((b): Noted => {
      const had = noted.get(b.key), identity = had ? had.identity : b.identity;
      const early = b.answered < since - BEFORE_MS && b.answered <= t && !k.back.some(([from, to]) => b.answered >= from && b.answered <= to);
      // (there was a stop, and it's on no list since: nobody can tell when it came)
      const may = (had ? had.may : !k.epoch || letIn.has(b.key)) && early;
      return { key: b.key, ...(identity ? { identity } : {}), may, ...(may && b.line ? { goes: true as const } : {}) };
    });
    const late = new Set(owe.flatMap((x) => (x.may ? [] : [x.key])));
    const spare = k.paused ? k.spare.filter((x) => !(noted.has(x) && late.has(x))) : owe.flatMap((x) => (x.may && !x.goes ? [x.key] : []));
    const before = new Map([...k.before, ...owe, ...(this.o.waiting?.() ?? [])].map((x) => [x.key, { key: x.key, ...(x.identity ? { identity: x.identity } : {}) }]));
    // (what can't be told counts as somebody missing)
    let all = { names: [] as string[], whole: false };
    try { all = this.o.everybody?.() ?? { names: [], whole: true }; } catch (e) { this.o.log?.(`[stop] who was known here couldn't be told: ${(e as Error).message}`); }
    for (const key of all.names) if (!before.has(key)) before.set(key, { key });
    this.in.clear();
    // (a stop that doesn't say when it was: now)
    this.shut({ ...k, epoch: k.epoch + 1, at: Math.max(k.at, Math.ceil(Number.isFinite(ago) ? at : t)), before: [...before.values()].slice(-BEFORE), whole: all.whole && before.size <= BEFORE, free: [], spare, paused: true, stop: n, known: Math.max(k.known, n ?? 0), since, by: k.paused && k.by ? k.by : by, missed, owe, used: [] });
    this.o.log?.(`[stop] paused${n === null ? "" : `: stop ${n}`}${missed ? ", which this computer had missed" : ""}`);
    this.o.changed?.({ paused: true, n });
  }

  /** The site's record, as this host links or as it changes. */
  heard(r: Row): Heard {
    const { n } = r, of = this.o.account();
    // (linked for another account now: what this host knew of the first one's stops says nothing of this one's)
    if (of && of !== this.k.of) this.k = { ...this.k, of, ...(this.k.of === undefined ? {} : { known: 0, went: 0 }) };
    const says = (): Heard => ({ n: this.k.known, paused: this.k.paused, ...(this.missed ? { missed: true as const } : {}), ...(!this.k.paused && r.state === "stopped" && this.k.went === n ? { went: true as const } : {}) });
    if (!Number.isSafeInteger(n) || n < 1 || (r.state !== "stopped" && r.state !== "going") || n <= this.k.known) return says();
    if (r.state === "going" && !this.k.known && !this.k.paused && !this.o.browsers().length) { this.open({ ...this.k, known: n }); return says(); }
    // (one that doesn't say how long ago: nobody can be told to have been there before it)
    this.pause(n, typeof r.ago === "number" && !Number.isNaN(r.ago) ? Math.max(0, r.ago) : Infinity, r.state === "going", "site");
    return says();
  }

  /** A browser presses Stop at this host. What it says of a number counts for nothing. */
  pressed(key: string, _said?: unknown): { paused: boolean } {
    if (!this.k.paused && this.o.browsers().some((b) => b.key === key)) this.pause(null, 0, false, { browser: this.o.name?.(key) ?? "" });
    return { paused: this.k.paused };
  }

  /** A browser that was there at stop `n` asks to be let in; `identity`: what it says that it is. */
  async resume(who: { key: string; identity?: string }, n: number): Promise<In> {
    const no = (code: Exclude<In, { in: true }>["no"], why: string): In => ({ no: code, why });
    const its = () => this.k.owe.find((x) => x.key === who.key && this.o.browsers().some((b) => b.key === x.key));
    const mine = () => this.k.stop === n && this.k.stop !== null;
    if (this.mayCall(who.key)) return { in: true };
    if (!mine()) return no("number", this.k.stop === null ? "it was paused there without the site's knowing: only its own command helps, or a stop that the site records" : "that isn't the last stop");
    const x = its();
    if (x?.goes) return no("unknown", "it goes on with that computer");
    if (!x) return no("unknown", "this browser wasn't there at the stop");
    if (!x.may) return no("unknown", "this browser came too shortly before the stop, or after it");
    if (!x.identity || who.identity !== x.identity) return no("identity", "that computer knows this browser under no identity, or another one");
    let s: Statement | null;
    const once = randomBytes(24).toString("base64url"), asked = this.steady(), line = this.o.line?.();
    try { s = await this.o.ask({ n, identity: x.identity, once }); } catch { return no("site", "the site couldn't be asked"); }
    if (this.steady() - asked > ANSWER_MS) return no("site", "the site's answer took too long");
    if (this.o.line?.() !== line) return no("site", "the connection to the site changed meanwhile");
    if (!s || s.once !== once || !str(s.id) || s.account !== this.o.account() || s.host !== this.o.host || s.n !== n || s.identity !== x.identity || !(typeof s.after === "number" && s.after > 0) || !(typeof s.left === "number" && s.left > 0 && s.left <= LEFT_MS)) return no("sign-in", "the site doesn't say that this browser signed in afresh since the stop");
    // (another stop, or its removal, may have come meanwhile)
    if (!mine() || its()?.identity !== x.identity || !its()?.may) return no("number", "there was another stop meanwhile");
    if (this.k.used.includes(s.id)) return no("sign-in", "that sign-in was used already");
    const used = [...this.k.used, s.id];
    const before = this.without(who.key);
    if (this.k.paused) { this.open({ ...this.k, used, before }); this.in.add(who.key); }
    else this.open({ ...this.k, used, before, free: [...this.k.free, who.key], owe: this.k.owe.filter((y) => y.key !== who.key) });
    return { in: true };
  }

  private go(last: Last) {
    const n = this.k.stop, went = Math.max(this.k.went, n ?? 0);
    this.open({ ...this.k, paused: false, since: null, by: null, missed: false, went, last, free: [...this.in, ...this.k.owe.flatMap((x) => (x.goes ? [x.key] : []))], spare: [], owe: this.k.owe.filter((x) => !x.goes && !this.in.has(x.key)) });
    this.in.clear();
    this.o.log?.(`[stop] going on${n === null ? "" : ` from stop ${n}`}: ${last.by === "command" ? "by the command on this computer" : "a browser pressed Start again"}`);
    this.o.changed?.({ paused: false, n });
  }
  /** "Start again", from a browser that is in. */
  startAgain(key: string): boolean {
    if (!this.k.paused || !this.in.has(key)) return false;
    this.go({ by: "browser", at: this.tick(), ...(this.o.name?.(key) ? { name: this.o.name(key) } : {}) });
    return true;
  }
  /** The computer's own command, right away. */
  command(what: "resume" | "pause" = "resume"): boolean {
    if ((what === "pause") === this.k.paused) return false;
    if (what === "pause") this.pause(null, 0, false, "command"); else this.go({ by: "command", at: this.tick() });
    return true;
  }
  /** `resume` as somebody types it: a host that isn't paused may not have heard yet. `heard`: the stop that the site's record
   *  names (0: none), or false when none came in time. A newer one that comes meanwhile stays. */
  async typed(o: { heard: () => Promise<number | false> }): Promise<{ on: true } | { nothing: true } | { newer: true } | { no: "site" }> {
    if (this.command()) return { on: true };
    const n = await o.heard();
    if (n === false) return { no: "site" };
    if (!this.k.paused) return { nothing: true };
    if (this.k.stop !== n) return { newer: true };
    this.command();
    return { on: true };
  }

  /** Those from before a stop, but for this browser, which is let in: by its key and who it is. */
  private without(key: string) {
    const id = this.o.browsers().find((b) => b.key === key)?.identity ?? this.k.owe.find((x) => x.key === key)?.identity;
    return this.k.before.filter((x) => x.key !== key && !(id && (x.identity === id || x.key === id)));
  }
  /** The person answered for it anew, at the computer or from a browser that is in: it owes nothing. */
  answered(key: string) {
    if (!this.k.epoch) return;
    const { owe, free } = this.k;
    this.open({ ...this.k, owe: owe.filter((x) => x.key !== key), before: this.without(key), ...(free.includes(key) ? {} : { free: [...free, key] }) });
    if (this.k.paused) this.in.add(key);
  }
  /** The same browser has another key here now, or is known by who it is only since. */
  rekeyed(was: string, key: string, identity?: string) {
    const k = this.k, its = <T extends { key: string; identity?: string }>(l: T[]) => l.map((x) => (x.key === was || x.key === key ? { ...x, key, ...(x.identity || !identity ? {} : { identity }) } : x)).filter((x, i, all) => all.findIndex((y) => y.key === x.key) === i);
    if (!k.epoch) return;
    // (known by two keys, one let in and one not: not)
    const lets = (l: Iterable<string>) => { const all = [...l]; return all.includes(was) ? [...all.filter((x) => x !== was && x !== key), key] : all; }, owes = k.owe.some((x) => x.key === key || x.key === was);
    const inNow = lets(this.in); this.in.clear(); for (const x of inNow) this.in.add(x);
    this.shut({ ...k, owe: its(k.owe), before: its(k.before), free: owes ? k.free.filter((x) => x !== was && x !== key) : lets(k.free) });
  }
  /** A browser that isn't here comes with a voucher of one that is, made `at` (by that one's clock, which may be ahead: not
   *  one of the first BACK_MS after the stop). {ok}: it may be let in, and owes its own
   *  statement if there ever was a stop. */
  vouched(key: string, v: { by: string; at: unknown; identity?: string }): { ok: true } | { no: string } {
    const k = this.k, t = this.tick();
    if (!k.epoch) return { ok: true };
    if (!this.o.browsers().some((b) => b.key === v.by) || !this.mayCall(v.by)) return { no: "the browser that vouches for it still has to sign in again itself" };
    if (!k.whole) return { no: "this computer can't tell any more who was here before everything was stopped: it needs a new code from this computer" };
    if (k.owe.some((x) => x.key === key && x.may) && !k.before.some((x) => x.key === key)) return { ok: true };
    if (k.before.some((x) => x.key === key || (v.identity !== undefined && (x.identity === v.identity || x.key === v.identity))) || k.owe.some((x) => x.key === key)) return { no: "it was here before everything was stopped: it signs in again, or needs a new code from this computer" };
    if (!str(v.identity) || typeof v.at !== "number" || !(v.at >= k.at + BACK_MS) || v.at > t + BACK_MS) return { no: "that was said before everything was stopped: it needs a new code from this computer" };
    if (k.free.includes(key)) return { ok: true };
    try { this.open({ ...k, owe: [...k.owe, { key, identity: v.identity, may: true }] }); } catch { return { no: "this computer can't write it down now" }; }
    return { ok: true };
  }
  removed(key: string) {
    this.in.delete(key);
    const { owe, free } = this.k;
    if (free.includes(key) || owe.some((x) => x.key === key)) this.shut({ ...this.k, owe: owe.filter((x) => x.key !== key), free: free.filter((x) => x !== key) });
  }

  /** Whether that browser may make this call. */
  mayCall(key: string, method?: string): boolean {
    return method === "host.resume" || (this.k.paused ? this.in.has(key) : !this.k.epoch || this.k.free.includes(key));
  }
}
