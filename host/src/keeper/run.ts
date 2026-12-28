// One agent's program under a keeper, as its driver has it: what it writes to its input, what it's told line by line, its
// end. It goes on while the host is gone, and the driver with it, which keeps all it knows of a running turn in memory: so
// that's made again from what is written down, by the same code, in the same order.
//
// The journal (`<name>.log`, beside the keepers' folders) has what the program's output doesn't say:
//   {t: "head"}  what it was started as
//   {t: "rest"}  the driver's state between two turns; what came before isn't needed any more
//   {t: "in"}    something came to the driver from outside, but not from the program: a turn, a message into it, the person's
//                answer, a timer; and that the program is over
//   {t: "want"}  the driver wrote this into the program's input (keeper/side.ts gives it, once)
//   {t: "time"}  when something the driver counts from was, or what the machine said of it then (a number)
//   {t: "did"}   something was done elsewhere that needn't be done again
//   {t: "fail"}  its keeper couldn't be started, and why: so many of these, and it isn't tried any more
//   {t: "drop"}  it isn't to run any more, said before it could begin
// and what side.ts notes (send, ending, over). A line it notes only by a "rest": that has where the output is read on from, and
// what was dealt with by then (one row, so that neither is there without the other).
//
// The driver is a function of its lines and of what came in: nothing else may change what it says. Each line it's given, or
// input, may make it say (`place`) and write things: each of those has a place, [which run, the end of the last line, how
// many since]. What it says goes into the conversation's log with its place. After a start the driver is given all of it
// again from the last "rest" on, and what has a place that's written down already isn't said, or written, a second time.
// So there is no "it was said, but not noted": however a host ends, between any two writes, the next one goes on there.
import { spawnSync } from "node:child_process";
import { closeSync, existsSync, fsyncSync, mkdirSync, openSync, readdirSync, readFileSync, renameSync, rmSync, writeSync } from "node:fs";
import { constants } from "node:os";
import { join } from "node:path";
import { bootNow } from "./boot.ts";
import { statOf } from "../kernels/started.ts";
import { another, keep, NEVER_BEGAN, nextEpoch, readEpoch, readLines, writeEpoch, type Options } from "./client.ts";
import { CantBegin, noFolder, noStartLog, TRIES, type NoStart } from "./nostart.ts";
import type { AgentsShare } from "../share.ts";
import { KEEPER_VERSION } from "./floors.ts";
import { standing, type Entry, type Floors } from "./side.ts";
import { aboutOf, begins, isRunFile, markRun, nameFor } from "./whose.ts";

/** Where in what a program's driver does: which run of the conversation's, the end of the last line it was given, how many since. */
export type Place = [run: number, end: number, n: number];
export const isPlace = (x: unknown): x is Place => Array.isArray(x) && x.length === 3 && x.every(Number.isSafeInteger);
export const after = (a: Place, b: Place) => (a[0] !== b[0] ? a[0] > b[0] : a[1] !== b[1] ? a[1] > b[1] : a[2] > b[2]);

/** What all of a host's keepers have in common. */
export type Keepers = Pick<Options, "root" | "keeper" | "epoch" | "readEpoch" | "raiseEpoch" | "hostVersion" | "keeperVersion" | "place" | "unit" | "stop" | "at" | "keeperOptions"> & { floors?: Floors; /** what they may take of the machine */ share?: AgentsShare; log?(line: string): void };
/** key: the conversation, as its driver names it; n: which of its runs; session, data: the driver's own */
export type Head = { key: string; n: number; program: string; version: string | null; argv: string[]; cwd: string; boot: string; at: number; data: Record<string, unknown> };
export type In = { in: string } & Record<string, unknown>;
type Row = Exclude<Entry, { t: "want" }> | { t: "head"; head: Head } | { t: "rest"; at: Place; state: unknown; gen: number; done: string[] } | { t: "in"; at: Place; now: number; what: In } | { t: "time"; at: Place; of: string; now: number } | { t: "did"; at: Place } | { t: "fail"; why: NoStart } | { t: "drop" };
type Want = { t: "want"; id: string; at: Place; text: string };

/** What a driver does with it. */
export type Driver = {
  /** the environment for its start: made then, and never written down */
  env(): Record<string, string>;
  /** a line is about to come (it may begin something of its own accord); it came; something from outside, as it was then */
  before(text: string): void; line(text: string): void; input(what: In, now: number): void;
  /** its state, if no turn runs (`state` at the start of the next one); null: one does */
  rest(): Record<string, unknown> | null;
  /** it's over: its exit code, or its signal, and the end of its error output; never: it couldn't be started, and so was given nothing */
  over(how: Over): void;
  /** All that came of its lines so far is on the disk itself: the keeper gives up its own copy of them next. Throws if not. */
  sync(): void;
  /** its journal can't be written: said once for as long as it lasts */
  trouble?(why: string): void;
};

export type Over = { code: number | null; signal: string | null; err: string; never?: NoStart };

const LOG = /^(.+)-(\d+)\.log$/, SMALL = 4 << 20;
const signals = Object.fromEntries(Object.entries(constants.signals).map(([k, n]) => [String(n), k]));
const file = (k: Keepers, h: Pick<Head, "key" | "n">) => join(k.root, `${nameFor(h.key, h.n)}.log`);

/** The runs that are written down, each conversation's in their order. */
export function found(k: Keepers): Run[] {
  const all: Run[] = [];
  for (const f of existsSync(k.root) ? readdirSync(k.root) : []) {
    if (!LOG.test(f)) continue;
    try {
      const r = new Run(k, readRows(join(k.root, f)));
      if (r.others) k.log?.(`[keepers] ${r.name} is of another host's folder, and is left alone`); else all.push(r);
    }
    catch (e) {
      // (a beginning that was cut off: nothing was started yet. Anything else isn't a journal, and is left alone)
      const ours = begins(join(k.root, f), 1) !== "" && isRunFile(f, join(k.root, f)) && !readFileSync(join(k.root, f)).includes(10);
      k.log?.(`[keepers] ${f} ${ours ? "was cut off as it began" : "isn't a journal"} (${(e as Error).message})`);
      if (ours) rmSync(join(k.root, f), { force: true });
    }
  }
  return all.sort((a, b) => a.head.n - b.head.n);
}
function readRows(path: string): { rows: Row[]; whole: number } {
  const b = readFileSync(path), rows: Row[] = [];
  let whole = 0;
  // (a last line that was cut off, or what a power cut left)
  for (let i; (i = b.indexOf(10, whole)) >= 0; whole = i + 1) try { rows.push(JSON.parse(b.toString("utf8", whole, i))); } catch { break; }
  if ((rows[0] as { t?: string } | undefined)?.t !== "head") throw new Error("no beginning");
  return { rows, whole };
}

const lineOf = (r: Extract<Row, { t: "rest" }>): Entry => ({ t: "line", gen: r.gen, end: r.at[1], text: "", done: r.done });

export class Run {
  readonly head: Head;
  /** told to end; over */
  dropped = false; ended = false;
  private k: Keepers;
  private d: Driver | null = null;
  private fd: number | null = null;
  private side: ReturnType<typeof keep> | null = null;
  private entries: Entry[] = [];
  private texts = new Map<string, string>();
  private wants = 0;
  private bytes = 0;
  /** where the driver is, and how far the journal says it was */
  private end = 0; private n = 0;
  private last: Place;
  private floor = 0;
  /** what came in since the last rest, to be given again */
  private todo: { at: Place; now: number; what: In }[] = [];
  private times = new Map<string, number>();
  /** the state at the last rest; undefined: there was none yet */
  state: Record<string, unknown> | undefined;
  /** in a line or an input: what the driver does is of that */
  private depth = 0;
  /** a turn began since the last rest */
  private busy = false;
  /** a turn was over with the last line: whoever waits for that comes first, then the next line */
  private over = false;
  private replayed: boolean;
  /** the file's end was looked at: nothing cut off is left there; this host has left it */
  private checked = false; private left = false;
  /** the starts that failed; after the last of them nobody is there who could still begin */
  private fails: NoStart[] = []; private nobody = false;
  /** what was written down is given again now */
  private silent = false;
  private go = false;
  private finish!: () => void;
  /** nothing of it is left: neither a process nor its folder */
  onGone: (() => void) | null = null;
  readonly gone = new Promise<void>((r) => (this.finish = r));

  constructor(k: Keepers, from: Omit<Head, "boot" | "at"> | { rows: Row[]; whole: number }) {
    this.k = k;
    if (!("rows" in from)) {
      this.head = { ...from, boot: bootNow(), at: Date.now() };
      this.replayed = true; this.low = null;
      this.last = [this.head.n, 0, -1];
      try { mkdirSync(k.root, { recursive: true, mode: 0o700 }); markRun(k.root); this.put([{ t: "head", head: this.head }]); }
      catch (e) { throw new CantBegin(noFolder(k.root, e), e); }
      return;
    }
    const { rows, whole } = from;
    this.head = (rows[0] as { head: Head }).head;
    this.last = [this.head.n, 0, -1];
    this.replayed = false;
    this.bytes = whole;
    const to = (at: Place) => { if (after(at, this.last)) this.last = at; };
    let over = false;
    for (const r of rows) {
      if (r.t === "head") continue;
      // (its program's end was noted, and the driver's state after it: all that came of the end was dealt with, and it isn't
      //  one to be given anything more, though the host went before it had the keeper's word whole)
      if (r.t === "rest" && over) this.ended = true;
      if (r.t === "in" && r.what.in === "over") over = true;
      if (r.t === "rest") { this.entries.push(lineOf(r)); this.state = r.state as Record<string, unknown>; this.end = this.floor = r.at[1]; this.n = r.at[2] + 1; this.todo = []; this.times.clear(); to(r.at); }
      else if (r.t === "in") { this.todo.push(r); to(r.at); }
      else if (r.t === "time") { this.times.set(r.of, r.now); to(r.at); }
      else if (r.t === "did") to(r.at);
      else if (r.t === "drop") this.dropped = true;
      else if (r.t === "fail") this.fails.push(r.why);
      else {
        if ((r as { t: string }).t === "want") { const w = r as unknown as Want; this.wants++; this.texts.set(w.id, w.text); to(w.at); this.entries.push({ t: "want", id: w.id }); }
        else this.entries.push(r);
        if (r.t === "ending") this.dropped = true;
        if (r.t === "over" && !NEVER_BEGAN.has(r.how)) this.ended = true;
      }
    }
  }
  /** Whether anyone goes on with it. */
  get driven() { return this.d !== null; }
  get key() { return this.head.key; }
  get name() { return nameFor(this.head.key, this.head.n); }
  /** The computer was started anew since: nothing of it runs any more, and its last writes may be lost. */
  get old() { return this.head.boot !== bootNow(); }
  /** Whether this release lets it go on: "now", it's to end at once; "replace", once its turn is over. As it was when this
   *  host found it: a release doesn't change while it runs. (One that never began has none yet) */
  get below(): "now" | "replace" | null {
    if (this.low !== undefined) return this.low;
    let a: any = null; if (!this.others) try { a = JSON.parse(readFileSync(join(this.dir(), "about"), "utf8")); } catch {}
    return (this.low = a && this.k.floors ? standing({ keeper: Number(a.keeper) || 0, program: String(a.program), version: typeof a.version === "string" ? a.version : null }, this.k.floors) : null);
  }
  private low: "now" | "replace" | null | undefined;
  /** What came in since the last rest (after a start, till it's given again). */
  get came(): readonly In[] { return this.todo.map((x) => x.what); }
  /** Where the journal says the driver was. */
  get reached(): Place { return this.last; }

  // ---- the journal
  private put(rows: (Row | Want)[], sync = false) {
    if (this.left) return;
    if (this.owed.length) this.pay();
    this.write1(rows, sync);
  }
  /** What the driver wrote and the journal couldn't take: nothing else goes there before it. */
  private owed: Want[] = [];
  private pay() { for (let w; (w = this.owed[0]); this.give(w)) { this.write1([w]); this.owed.shift(); } }
  private give(w: Want) { this.texts.set(w.id, w.text); this.entries.push({ t: "want", id: w.id }); this.side?.want(w.id); }
  /** its file's entry in the folder is on the disk itself */
  private entered = false;
  /** What's after its last whole line goes. */
  private back() { const f = file(this.k, this.head), all = existsSync(f) ? readFileSync(f) : Buffer.alloc(0); if (all.length > this.bytes) this.replace(all.subarray(0, this.bytes)); }
  private open(): number { if (!this.checked) { this.back(); this.checked = true; } return (this.fd ??= openSync(file(this.k, this.head), "a", 0o600)); }
  /** All that's in it is on the disk itself, as it is now. */
  private synced() {
    fsyncSync(this.open());
    // (some file systems refuse that for a folder)
    if (!this.entered) try { const d = openSync(this.k.root, "r"); try { fsyncSync(d); } finally { closeSync(d); } } catch {}
    this.entered = true;
  }
  /** Another in its place, whole on the disk before it's that. */
  private replace(b: Uint8Array) {
    const f = file(this.k, this.head), fd = openSync(`${f}.part`, "w", 0o600);
    try { for (let at = 0; at < b.length;) at += writeSync(fd, b, at, b.length - at); fsyncSync(fd); } finally { closeSync(fd); }
    renameSync(`${f}.part`, f); this.entered = false;
  }
  private write1(rows: (Row | Want)[], sync = false) {
    const b = Buffer.from(rows.map((r) => JSON.stringify(r) + "\n").join("")), fd = this.open();
    try { for (let at = 0; at < b.length;) at += writeSync(fd, b, at, b.length - at); if (sync) this.synced(); }
    catch (e) {
      // (nothing of it stays, or the next would run into it)
      try { closeSync(fd); this.fd = null; this.checked = false; this.back(); this.checked = true; } catch {}
      throw e;
    }
    this.bytes += b.length;
    for (const r of rows) if ("at" in r && after(r.at, this.last)) this.last = r.at;
  }
  /** Where it is now: the line that comes next is the first after this. */
  get here(): Place { return [this.head.n, this.end, this.n]; }
  /** The next place. */
  place(): Place { return [this.head.n, this.end, this.n++]; }
  private is(p: Place) { return after(p, this.last); }

  // ---- what its driver does
  /** Something comes to the driver from outside: noted, then done (`f`). What it does itself, in a line or in another
   *  input, is noted with that. Throws, with nothing done, if it can't be noted. */
  input(what: In, f: (now: number) => void) {
    if (this.left) return;
    this.replay();
    if (this.depth) return f(Date.now());
    const now = Date.now();
    this.put([{ t: "in", at: this.place(), now, what }]);
    this.within(() => f(now));
  }
  /** A turn begins: the state till then, and what it's given, in one write. */
  turn(what: In, state: Record<string, unknown>, f: (now: number) => void) {
    this.replay();
    const now = Date.now(), rest = this.rested(state);
    this.put([...rest, { t: "in", at: this.place(), now, what }]);
    this.state = state; this.floor = this.end;
    this.busy = true;
    this.within(() => f(now));
  }
  /** Into the program's input, once, when its turn comes. */
  write(text: string) {
    if (this.left) return;
    const at = this.place();
    if (!this.is(at)) return;
    const w: Want = { t: "want", id: String(++this.wants), at, text };
    // (what the driver knows says that it's given: so it is, as soon as it can be written down)
    try { this.put([w]); } catch (e) {
      if (this.owed.push(w) > 1) return;
      this.d?.trouble?.((e as Error).message);
      const again = () => { if (this.left || !this.owed.length) return; try { this.pay(); } catch { setTimeout(again, 1000); } };
      setTimeout(again, 1000);
      return;
    }
    this.give(w);
  }
  /** When that was, also after a start: now, the first time it's asked. */
  time(of: string): number { return this.fact(of, Date.now); }
  /** Something that can only be asked once, as it was then. */
  fact(of: string, ask: () => number): number {
    const at = this.place(), was = this.times.get(of);
    if (was !== undefined) return was;
    const now = ask();
    this.times.set(of, now);
    try { if (this.is(at)) this.put([{ t: "time", at, of, now }]); } catch {}
    return now;
  }
  /** Something elsewhere that a second time may harm, or is too late for. */
  once(f: () => void) {
    const at = this.place();
    if (!this.is(at)) return;
    f();
    try { this.put([{ t: "did", at }]); } catch {}
  }

  private within(f: () => void) {
    this.depth++;
    try { f(); } finally { this.depth--; }
    if (this.depth === 0) this.settle();
  }
  private rested(state: Record<string, unknown>): Row[] {
    const its = this.entries.flatMap((e) => (e.t === "send" ? [e.id] : [])), gen = this.gen();
    return [{ t: "rest", at: this.place(), state, gen, done: its }];
  }
  private gen() { let g = 1; for (const e of this.entries) if (e.t === "over") g = e.gen + 1; return g; }
  /** Once a turn is over the driver's state is noted: what came before it isn't read again. */
  private settle(always = false) {
    if (!this.replayed || !this.d || !this.busy && !always) return;
    const state = this.d.rest();
    if (!state) return;
    try {
      this.put(this.rested(state));
      this.state = state; this.floor = this.end; this.busy = false; this.times.clear();
      const taken = this.side?.state().status?.taken ?? 0;
      let n = 0;
      for (const e of this.entries.slice(this.entries.findLastIndex((x) => x.t === "over") + 1)) if (e.t === "send" && ++n <= taken) this.texts.delete(e.id);
      if (this.bytes > SMALL) this.tidy();
    } catch (e) { this.d.trouble?.((e as Error).message); }
  }
  /** The journal without what isn't needed any more. */
  private tidy() {
    const f = file(this.k, this.head), rows = readRows(f).rows, from = rows.findLastIndex((r) => r.t === "rest");
    const kept = rows.filter((r, i) => i >= from || !["rest", "in", "time", "did"].includes(r.t)).map((r) => ((r as { t: string }).t === "want" && !this.texts.has((r as unknown as Want).id) ? { ...r, text: "" } : r));
    const b = Buffer.from(kept.map((r) => JSON.stringify(r) + "\n").join(""));
    this.replace(b);
    if (this.fd !== null) closeSync(this.fd);
    this.fd = null; this.bytes = b.length;
  }

  // ---- after a start
  /** Its driver is there. (`start`: once no other program of the conversation runs) */
  drive(d: Driver) { this.d = d; if (this.todo.some((x) => x.what.in === "turn")) this.busy = true; }
  /** All that was written down since the last rest, again, at once: the lines, and between them what came in. `reached`: the
   *  place of the last thing the conversation's log has of it: whatever comes from outside comes after that too. */
  replay(reached?: Place | null) {
    if (this.replayed || !this.d) return;
    this.replayed = this.silent = true;
    const inputs = () => {
      while (this.todo.length && this.todo[0].at[1] <= this.end) {
        const x = this.todo.shift()!;
        this.n = x.at[2]; this.place();
        this.depth++;
        try { if (x.what.in === "over") this.isOver(x.what as unknown as Parameters<Run["isOver"]>[0]); else this.d!.input(x.what, x.now); } finally { this.depth--; }
      }
    };
    const dir = this.dir(), last = reached && after(reached, this.last) ? reached : this.last, to = last[1];
    inputs();
    for (let more = true; more && this.end < to;) {
      const r = readLines(dir, this.end, to);
      for (const l of r.lines) { this.feed(l.end, l.text); inputs(); }
      more = r.more;
      // (they're given up only after a rest: missing, they were taken away)
      if (!r.lines.length) { this.k.log?.(`[keepers] ${this.name}: its output is missing from ${this.end} on`); this.end = to; inputs(); }
    }
    this.silent = false;
    // (all of this line's was done again: what comes now is after it)
    if (this.end === to) this.n = Math.max(this.n, last[2] + 1);
    this.settle();
  }
  /** Whether what was written down is being given again: no timer of the driver's counts then. */
  get again() { return this.silent; }
  private feed(end: number, text: string) {
    if (end <= this.end) return;
    if (!this.silent) try { this.d!.before(text); } catch (e) { this.k.log?.(`[keepers] ${this.name}: ${(e as Error).message}`); }
    this.end = end; this.n = 0;
    this.depth++;
    try { this.d!.line(text); } catch (e) { this.k.log?.(`[keepers] ${this.name}: ${(e as Error).message}`); } finally { this.depth--; }
  }

  // ---- the program
  private dir() { return join(this.k.root, `${this.name}.${this.gen()}`); }
  /** It's in a copy of another host's folder: what it names is that one's. */
  get others() { return another(this.k.root, this.dir()); }
  /** Its cgroup; null: it has none of its own; undefined: it isn't there yet. */
  get cgroup(): string | null | undefined { const a = aboutOf(this.dir()); return a ? a.cgroup : undefined; }
  /** Its process, once it's there; 0: not yet, or not any more (whoever has its number now is another's). */
  get pid(): number { return this.others || this.old ? 0 : living(this.k.keeper, join(this.dir(), "agent")); }
  /** Nobody goes on with it: it ends, and nothing is made of what it said. Its process is gone as this returns: what it was
   *  given is looked up in its own record next, and that's to stay as it is. */
  discard() {
    this.d = { env: () => ({}), before() {}, line() {}, input() {}, rest: () => null, over() {}, sync() {} };
    this.replayed = true; this.end = Number.MAX_SAFE_INTEGER;
    this.stop();
    if (!this.ended && !this.left && !this.others && !this.old && this.endIt(this.dir()))
      for (const t = Date.now(); living(this.k.keeper, join(this.dir(), "agent")) && Date.now() - t < 2000;) Bun.sleepSync(2);
    this.start();
  }
  /** It may run now. */
  start() {
    if (this.go) return;
    this.go = true;
    this.replay();
    if (this.left) return;
    if (this.dropped && !this.entries.some((e) => e.t === "send" || e.t === "ending") && !existsSync(this.dir())) return this.done();
    // (nor its floors: what's below one is ended by its driver, which knows its turn)
    const { log: _, floors: _f, ...k } = this.k;
    this.side = keep({
      ...k, name: this.name, log: [...this.entries], tell: (s) => this.k.log?.(`[keepers] ${s}`),
      append: (e, sync) => this.append(e, sync), sync: () => { this.synced(); this.d!.sync(); },
      program: () => { const env = this.d!.env(); return { argv: this.k.share?.program(this.head.argv, env, this.head.cwd) ?? this.head.argv, cwd: this.head.cwd, env, about: { program: this.head.program, version: this.head.version } }; },
      // (what a host before this one wrote there last may not be on the disk yet)
      message: (id) => { if (!this.entered) this.synced(); return Buffer.from(this.texts.get(id) ?? ""); }, line: (text) => ({ text }),
      // (nothing is given to another one by itself: that's its driver's to say. One that never began had none of it)
      session: (ids) => (this.side?.state().began === "void" ? [] : ids),
      one: { failed: (why, nobody) => this.failed(why, nobody), gaveUp: () => this.gaveUp, done: () => this.done(), dropped: () => this.dropped, asked: (dir) => this.endOne(dir), floor: () => this.floor, later: () => { const x = this.over; this.over = false; return x; } },
    });
    this.side.start();
    if (this.dropped) this.stop();
  }
  private append(e: Entry, sync: boolean) {
    if (e.t === "line") {
      const rests = this.busy;
      this.feed(e.end, e.text);
      if (!rests || this.d!.rest() === null) { if (!rests && this.end - this.floor > SMALL / 4) this.settle(true); return; }
      // (the turn is over with this line, and all it was given is dealt with)
      e.done = this.entries.flatMap((x) => (x.t === "send" ? [x.id] : []));
      this.settle();
      if (this.busy) throw new Error("the turn's end isn't noted");
      this.over = true;
      return;
    }
    if (e.t === "over" && !NEVER_BEGAN.has(e.how)) this.tell(e.how);
    // (of one that never began, and can't any more, there is nothing to know: without room for this it's as if it hadn't been)
    if (e.t !== "want") try { this.put([e], sync); } catch (x) { if (!(this.nobody && e.t === "over" && NEVER_BEGAN.has(e.how))) throw x; }
    this.entries.push(e);
  }
  /** Its keeper couldn't be started. Noted, so that a host that ends meanwhile doesn't begin to count anew. */
  private failed(why: NoStart, nobody: boolean) {
    this.fails.push(why); this.nobody = nobody;
    this.k.log?.(`[keepers] ${this.name} ${noStartLog(why, this.fails.length)}`);
    try { this.put([{ t: "fail", why }]); } catch {}
  }
  private get gaveUp() { return this.fails.length >= TRIES || this.entries.filter((e) => e.t === "over" && e.how === "late").length >= TRIES; }
  private tell(how: string) {
    if (this.ended) return;
    let err = "";
    for (const f of ["err.1", "err"]) try { err += readFileSync(join(this.dir(), f), "utf8"); } catch {}
    const sig = /^signal (\d+)$/.exec(how)?.[1], code = /^\d+$/.test(how) ? Number(how) : null;
    // (noted as what comes from outside is: what the driver makes of it has places too)
    const x = { in: "over", code, signal: sig ? signals[sig] ?? "SIGKILL" : code === null ? "SIGKILL" : null, err: err.slice(-4000) };
    this.put([{ t: "in", at: this.place(), now: Date.now(), what: x }]);
    this.isOver(x);
  }
  private isOver(x: Over) {
    if (this.ended) return;
    this.ended = true;
    this.depth++;
    try { this.d!.over({ code: x.code, signal: x.signal, err: x.err, ...(x.never ? { never: x.never } : {}) }); } finally { this.depth--; }
  }
  private done() {
    if (this.fd !== null) closeSync(this.fd);
    this.fd = null;
    if (!this.ended && !this.dropped && this.gaveUp) {
      const x: In & Over = { in: "over", code: null, signal: null, err: "", never: this.fails.at(-1) ?? { what: "late" } };
      // (without room for that it's over all the same: its journal goes)
      try { this.put([{ t: "in", at: this.place(), now: Date.now(), what: x }]); } catch (e) { this.k.log?.(`[keepers] ${this.name}: its end isn't noted (${(e as Error).message})`); }
      this.isOver(x);
      if (this.fd !== null) closeSync(this.fd);
      this.fd = null;
    }
    if (!this.ended) { this.ended = true; this.depth++; try { this.d?.over({ code: null, signal: null, err: "" }); } finally { this.depth--; } }
    // (before its journal goes: a host killed in between does it again)
    this.onGone?.();
    // (nor does anything that comes after, a timer's say, make it anew)
    this.left = true;
    try { rmSync(file(this.k, this.head), { force: true }); } catch (e) { this.k.log?.(`[keepers] ${this.name}: its journal can't be removed (${(e as Error).message})`); }
    this.finish();
  }
  /** It's to end: noted first, so that it does whatever becomes of this host. */
  stop() {
    if (this.ended || this.left) return;
    if (!this.side) { if (!this.dropped) { this.dropped = true; this.put([{ t: "drop" }]); } return; }
    this.dropped = true;
    if (!this.side.end()) this.side.never();
  }
  /** …and its process ends now, alone: what it left running goes on. */
  kill() {
    try { this.stop(); } catch (e) { this.k.log?.(`[keepers] ${this.name}: its end isn't noted (${(e as Error).message})`); }
    if (this.ended || this.left) return;
    if (!this.others && !this.old) this.endIt(this.dir());
  }
  private unsure = false;
  /** false: whether it's still that one can't be told, said once */
  private endIt(dir: string): boolean {
    const pid = endProgram(this.k.keeper, dir);
    if (!pid || this.unsure) return !pid;
    this.unsure = true;
    this.k.log?.(`[keepers] ${this.key}: when process ${pid} began can't be told, so it isn't ended by its number`);
    return false;
  }
  private async endOne(dir: string): Promise<boolean> {
    // (from before the computer was started anew: its numbers are anybody's now. What has its mark is ended, if there is any)
    if (this.others || this.old) return false;
    for (let i = 0; i < 500; i++) {
      if (existsSync(join(dir, "ended"))) return true;
      // (then by its mark)
      if (!this.endIt(dir) || !living(this.k.keeper, join(dir, "began"))) return false;
      await Bun.sleep(20);
    }
    return false;
  }
  /** The host stops, and it goes on. */
  leave() { this.left = this.go = true; this.side?.leave(); if (this.fd !== null) closeSync(this.fd); this.fd = null; }
}

type Who = { pid: number; /** when it began, as its system counts that, in the keeper's words (keeper/src/sys.rs began) */ at: string; /** it's still that one; null: that can't be told */ is: boolean | null };
const ask = (keeper: string, what: "is" | "kill", pid: number, at: string) => { const { status } = spawnSync(keeper, [what, String(pid), at], { stdio: "ignore", timeout: 5000 }); return status === 0 ? true : status === 1 ? false : null; };
/** The process a file of a keeper's names ("[keeper <version>] <pid> <start>"), and whether that's still who has the number.
 *  (Linux says it in /proc. What a Mac's ps says is whole seconds, and other words: there the keeper's own program looks) */
function who(keeper: string, path: string): Who | null {
  let w: string[];
  try { w = readFileSync(path, "utf8").trim().split(" "); } catch { return null; }
  if (w[0] === "keeper") w = w.slice(2);
  const pid = /^[1-9]\d{0,9}$/.test(w[0]) ? Number(w[0]) : 0, at = w[1] ?? "";
  if (pid < 2) return null;
  // (a start of 0: the keeper couldn't tell it)
  if (!/^[1-9]\d{0,19}$/.test(at)) return { pid, at, is: null };
  if (process.platform !== "linux") return { pid, at, is: ask(keeper, "is", pid, at) };
  try { const now = statOf(pid, true); return { pid, at, is: now === "kept" ? null : now?.started.split(" ")[1] === at }; } catch { return { pid, at, is: null }; }
}
/** …its number, if it's still that one; else 0. */
const living = (keeper: string, path: string): number => { const x = who(keeper, path); return x?.is ? x.pid : 0; };

/** This host's keepers: their folder, and this start's number. `at a time`: so many are ended and started again at once. */
export function openKeepers(o: { root: string; keeper: string; hostVersion: string; keeperVersion?: number; floors?: Floors; unit?: Options["unit"]; share?: AgentsShare; stop?(): void; log?(line: string): void; at?: Options["at"]; keeperOptions?: string[] }, most = 4): Keepers {
  mkdirSync(o.root, { recursive: true, mode: 0o700 }); markRun(o.root);
  const file = join(o.root, "epoch"), waiting: (() => void)[] = [];
  let epoch = nextEpoch(file), used = 0;
  const free = () => { const w = waiting.shift(); if (w) w(); else used--; };
  return {
    ...o, keeperVersion: o.keeperVersion ?? KEEPER_VERSION, stop: o.stop ?? (() => o.log?.("[keepers] another host has taken over")),
    get epoch() { return epoch; }, readEpoch: () => readEpoch(file), raiseEpoch(to) { writeEpoch(file, to); epoch = to; },
    place: async () => { if (used < most) used++; else await new Promise<void>((r) => waiting.push(r)); let had = true; return () => { if (had) { had = false; free(); } }; },
  };
}
/** Ends the agent alone, if that's still who has its number: the keeper's program looks and ends it, in one (where that
 *  program can't be run, and the system says here who it is, it's ended from here). The number of one of which that can't be
 *  told, and which isn't ended for that; else 0. */
function endProgram(keeper: string, dir: string): number {
  const x = existsSync(join(dir, "ended")) ? null : who(keeper, join(dir, "agent"));
  if (!x || x.is === false) return 0;
  if (x.is === null) return x.pid;
  if (ask(keeper, "kill", x.pid, x.at) === null && process.platform === "linux" && living(keeper, join(dir, "agent"))) try { process.kill(x.pid, "SIGKILL"); } catch {}
  return 0;
}
