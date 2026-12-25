// A notebook of one of the person's hosts, run on that host: the notebook component's own kernel (WorkerKernel) with
// this in place of its Web Worker. It carries the kernel's messages to the host's kernel.* verbs (host/docs/notebooks.md)
// over the page's one connection to that host (host-live.ts).
//   - A connection that drops loses nothing: what the interpreter said meanwhile is kept by the host and sent when it's
//     back, and what the host hadn't answered is sent again under the same number, which it takes once.
//   - A reloaded page, or this browser opened again within the host's keep time, takes its kernel back with its
//     variables. Which kernel is which notebook's is kept in this browser (KEPT), and one tab has it at a time (a Web
//     Lock). The component numbers its runs from 1 on each load, so they're shifted past the ones the kernel had.
//   - A host that can't (an older one, or one with no sagebrush program) is said, and the notebook still runs in this
//     browser (place-notebook.ts offers it).
import { hostRecords } from "../../workspace/hostlink/hosts";
import type { HostConn } from "../../workspace/hostlink/host-location";
import { HOST_KERNELS } from "../../workspace/hostlink/sign-out";
import type { FileLocation } from "../../workspace/locations";
import { hostConn } from "./host-live";

export type HostPlace = { /** the location's id */ id: string; label: string; conn: HostConn };
/** The host a file's place is, or null: a place that isn't one of this browser's hosts. */
export function hostPlace(loc: FileLocation): HostPlace | null {
  const r = loc.id.startsWith("machine:") ? hostRecords().find((x) => `machine:${x.id}` === loc.id) : undefined;
  return r ? { id: loc.id, label: loc.label, conn: hostConn(r) } : null;
}

/** `k`, a notebook's kernel, with its Stop as a host far away needs it. The kernel itself starts the interpreter anew two
 *  seconds after a Stop that stopped nothing. With a host that's asleep, or slow to answer, the Stop hasn't got there by
 *  then: the restart would reach it right behind, and take the variables for nothing. Here the two seconds count from the
 *  host's answer, and a restart waits till the host can be reached. `there`: its interpreter on the host, if it has one. */
export function stopsThere(k: { interrupt(message?: string): void; restart(message?: string): void; pending: Map<number, unknown> }, there: () => HostKernelWorker | null, label: string, say: (text: string) => void) {
  const interrupt = k.interrupt.bind(k), restart = k.restart.bind(k);
  let words: string | null | undefined; // (the last Stop's; null: the kernel's own)
  k.interrupt = (message) => {
    // (a Stop that can't get there would end in a restart, and the variables there lost, for nothing)
    if (there()?.reachable === false) return say(`${label} can't be reached now, so nothing was stopped: it goes on there.`);
    words = message ?? null;
    interrupt(message);
  };
  k.restart = (message) => {
    const w = there(), runs = [...k.pending.keys()];
    if (!w || !runs.length || message === undefined || (words !== null && message !== words)) return restart(message);
    const why = w.overdue(Math.min(...runs), () => { if (there() === w && runs.some((id) => k.pending.has(id))) restart(message); });
    if (why) say(why === "away" ? `${label} can't be reached now: the cell stops once it's back.` : `${label} hasn't answered yet: the cell stops once it does.`);
  };
}

// ---- what this browser keeps of each notebook's kernels, by its place and path
type Kernel = {
  /** its id there, and the next number for a run on it */
  id: string; next: number; version?: string;
  /** the cells it ran to their end without an error, each with what it ran (ranMark): a page that takes it back runs
   *  none of them again to use its variables */
  ran?: Record<string, string>;
  /** the runs it hasn't ended: each run's number there, its cell, and the last message that had come when it was sent. A
   *  page that takes it back shows what they wrote meanwhile, and what they write on */
  runs?: Run[];
};
/** `text`: the mark of the cell's text it ran (textMark); `book`: of every cell's as Run was pressed */
export type Run = { id: number; cell: string; from: number; text?: string; book?: string };
type Kept = {
  /** (more than one: the notebook open in more than one tab) */
  kernels?: Kernel[];
  /** the person chose to run this notebook in this browser */
  here?: true;
  /** of a place as a whole (path ""): kernels to stop there once it can be reached */
  stop?: string[];
};
const runsOf = (k: Kernel): Run[] => (Array.isArray(k.runs) ? k.runs.filter((r) => Number.isSafeInteger(r?.id) && typeof r.cell === "string" && Number.isSafeInteger(r.from)) : []);
/** how many unfinished runs are kept */
const MAX_RUNS = 100;
/** A run of the page before, till it has ended: what came of it waits here till its cell runs again on this page (`to`:
 *  as that run's number), whenever that is. */
type Back = Run & { held: Record<string, unknown>[]; taken?: true; to?: number };
const MAX_KEPT = 200, MAX_TABS = 8, MAX_STOP = 50;
const all = (): Record<string, Kept> => { try { const v = JSON.parse(localStorage.getItem(HOST_KERNELS) ?? "{}"); return v && typeof v === "object" && !Array.isArray(v) ? v : {}; } catch { return {}; } };
const keyOf = (place: string, path: string) => `${place}\u0000${path}`;
const kept = (key: string): Kept => { const v = all(); return Object.hasOwn(v, key) && v[key] && typeof v[key] === "object" ? v[key] : {}; };
const kernelsOf = (k: Kept): Kernel[] => (Array.isArray(k.kernels) ? k.kernels.filter((x) => typeof x?.id === "string" && Number.isSafeInteger(x.next)) : []);
function keep(key: string, k: Kept) {
  const v = all();
  delete v[key];
  if (k.kernels?.length || k.here || k.stop?.length) v[key] = k;
  const keys = Object.keys(v);
  for (const old of keys.slice(0, Math.max(0, keys.length - MAX_KEPT))) delete v[old];
  try { localStorage.setItem(HOST_KERNELS, JSON.stringify(v)); } catch {}
}
/** Kernel `id`'s record changed by `f`, and no other's; null: taken out. */
function edit(key: string, id: string, f: (k: Kernel) => Kernel | null) {
  const k = kept(key), l = kernelsOf(k);
  if (l.some((x) => x.id === id)) keep(key, { ...k, kernels: l.flatMap((x) => { const y = x.id === id ? f(x) : x; return y ? [y] : []; }) });
}
/** Whether the notebook runs in this browser by the person's choice; and that choice. */
export const runsHere = (p: HostPlace, path: string) => kept(keyOf(p.id, path)).here === true;
export function setRunsHere(p: HostPlace, path: string, on: boolean) { const k = keyOf(p.id, path), { here: _, ...rest } = kept(k); keep(k, on ? { ...rest, here: true } : rest); }

const hash = (s: string) => { let a = 0xdeadbeef, b = 0x41c6ce57; for (let i = 0; i < s.length; i++) { const c = s.charCodeAt(i); a = Math.imul(a ^ c, 2654435761); b = Math.imul(b ^ c, 1597334677); } return `${s.length}.${(a >>> 0).toString(36)}${(b >>> 0).toString(36)}`; };
/** What a cell ran, enough to tell that it would run something else now: its text and the code it was sent as (a name
 *  defined in more than one cell is renamed by the cells' order), each with its language. */
export const ranMark = (mode: string, text: string, sent: string) => `${hash(`${mode}\n${text}`)} ${hash(`${mode}\n${sent}`)}`;
export const textMark = (mode: string, text: string) => hash(`${mode}\n${text}`);
export const sameText = (mark: string | undefined, mode: string, text: string) => mark?.split(" ")[0] === textMark(mode, text);
export const sameSent = (mark: string | undefined, mode: string, sent: string) => mark?.split(" ")[1] === hash(`${mode}\n${sent}`);

/** the host's words when the program it found ended before it served */
const NOT_IT = /^it didn't start: (.+?) ended with status \d+/;
export type Offer = { version: string; size: number };
/** Install the sagebrush program on the host (the person's yes), told how far it is; throws why it couldn't. The host
 *  goes on by itself: a dropped connection only waits. */
export async function installProgram(p: HostPlace, far: (part: number) => void, going: () => boolean): Promise<void> {
  for (let start = true; going(); await new Promise((r) => setTimeout(r, 700))) {
    if (!p.conn.online() && !(await p.conn.ensure().catch(() => false))) continue;
    const r = await p.conn.call("kernel.install", start ? { start } : {});
    if (r.error) throw new Error(r.error.message);
    const s = r.result as { state?: string; got?: number; size?: number; error?: string } | undefined;
    if (!s) continue; // (no answer: asked again)
    if (s.state === "installed") return;
    if (s.state === "failed") throw new Error(s.error || "it couldn't be installed");
    // (none: the host was restarted meanwhile; begun again)
    start = s.state === "none";
    if (s.size) far(Math.min(1, (s.got ?? 0) / s.size));
  }
}

/** This tab alone has kernel `id`, till the answer is called (or the page goes); null: another tab has it. */
function claim(id: string): Promise<(() => void) | null> {
  if (!navigator.locks) return Promise.resolve(() => {});
  return new Promise((ok) => {
    navigator.locks.request(`sb-host-kernel:${id}`, { ifAvailable: true }, (l) => (l ? new Promise<void>((free) => ok(() => free())) : void ok(null))).catch(() => ok(() => {}));
  });
}
/** A kernel this browser had for the notebook, which may still run there, now this tab's; null: none, or every one is
 *  another tab's. */
export type Taken = Kernel & { release: () => void };
export async function takeBack(p: HostPlace, path: string): Promise<Taken | null> {
  // (tried again for a moment: a page being reloaded may hold it a little longer)
  for (let i = 0; i < 3; i++) {
    const l = kernelsOf(kept(keyOf(p.id, path)));
    if (!l.length) return null;
    if (i) await new Promise((r) => setTimeout(r, 250));
    for (const k of l.reverse()) { const release = await claim(k.id); if (release) return { ...k, runs: runsOf(k), release }; }
  }
  return null;
}

// ---- kernels to stop. One whose host can't be reached is stopped when it can: by this page once it's connected again,
// else by the next one that opens a notebook there (the host ends it by itself after its keep time).
const stopping = new Set<string>();
export async function stopThere(p: HostPlace, id?: string): Promise<void> {
  const key = keyOf(p.id, ""), left = () => { const s = kept(key).stop; return Array.isArray(s) ? s.filter((x) => typeof x === "string") : []; };
  if (id) keep(key, { stop: [...left().slice(1 - MAX_STOP), id] });
  if (stopping.has(p.id) || !left().length) return;
  stopping.add(p.id);
  try {
    if (!p.conn.online()) await p.conn.ensure().catch(() => false);
    for (let l; (l = left()).length;) {
      if (!p.conn.online()) { const off = p.conn.onState(() => { if (p.conn.online()) { off(); void stopThere(p); } }); return; }
      const r = await p.conn.call("kernel.stop", { id: l[0] });
      // (no answer: asked again, once it's connected if it isn't)
      if (r.result === undefined && !r.error) { await new Promise((f) => setTimeout(f, AGAIN_MS)); continue; }
      keep(key, { stop: left().filter((x) => x !== l[0]) });
    }
  } finally { stopping.delete(p.id); }
}

/** One message at a time may be this large (the host's limit); this many wait for their answers at once (a connection
 *  takes 64 calls). */
const SEND_MAX = 4 << 20, WINDOW = 16;
const RETRY_MIN = 3000, RETRY_MAX = 30_000, AGAIN_MS = 500;
/** how long a run that was told to stop may go on, from the host's answer; how often a Stop is said that a connected
 *  host doesn't answer; and the host's code for a call that came too late, nothing of it done (host/src/protocol.ts) */
const STOP_MS = 2000, STOP_TRIES = 2, LATE = -32005;
/** (what no kernel's message number reaches: attached with it, nothing from before is sent) */
const NOTHING_BEFORE = Number.MAX_SAFE_INTEGER;
const UNKNOWN_METHOD = -32601;

export type HostKernelOptions = {
  place: HostPlace; path: string;
  /** the kernel this browser had, taken back (takeBack): if it's gone, this ends, saying so; else a new one is started */
  took?: Taken;
  /** the connection's word ("" when there's nothing to say) */
  status(text: string): void;
  /** something the person should know that ends nothing (output lost, or too large) */
  say(text: string): void;
  /** it ended by itself, or never started */
  ended(): void;
  /** as it says so: what `tell` makes the page start in its place is `asleep` */
  failing?(tell: () => void): void;
  /** the kernel taken back is there, or it's gone (this has ended then) */
  answered?(there: boolean): void;
  /** nothing is started on the host, or asked of the person, before wake(): the next run's */
  asleep?: boolean;
  /** this host can't run notebooks: why, and what to do. True: the person was asked in a window, and answered (the cell
   *  waited; it runs in this browser if they said so) */
  cannot(text: string): Promise<boolean>;
  /** notebooks need a program there that the host can install: the person asked, and it's installed if they say yes. True:
   *  it's there now, and what waits runs */
  install(text: string, offer: Offer): Promise<boolean>;
  /** the cell of the run the component numbered so */
  cellOf(id: number): string | undefined;
  /** whether runs that no cell here is for go on there (left) has changed */
  leftChanged?(): void;
  /** what's kept of run `id`, for a page that takes it back */
  about?(id: number): Pick<Run, "text" | "book"> | undefined;
};
type Out = { seq: number; m: Record<string, unknown>; flying: boolean };

export class HostKernelWorker {
  onmessage: ((ev: { data: unknown }) => void) | null = null;
  onerror: ((e: { message: string; whole: string }) => void) | null = null;
  /** ended: nothing more goes to it (place-notebook.ts starts another at the next Run) */
  dead = false;
  /** made in the place of one that ended, and nothing has been run since: nothing of it is on the host */
  asleep = false;
  id = "";
  private key: string;
  private live = false;
  /** (the kernel from before has answered) */
  private taken = false;
  /** (the host started it, or had it from before) */
  private there = false;
  /** (the questions asked of it, a completion say, that aren't answered yet) */
  private asked = new Set<number>();
  /** (the interpreter said it's ready) */
  private ready = false;
  private joining = false;
  private base = 0;
  private load = crypto.randomUUID().slice(0, 8);
  private have = 0;
  private seq = 0;
  /** (what was sent before the interpreter said it's ready: sent again to another one, if that wasn't the right program) */
  private begun: Record<string, unknown>[] = [];
  private wrong = false;
  private asking = false;
  /** (the runs of the page before that haven't ended as far as this page knows, by their number there) */
  private back = new Map<number, Back>();
  /** (…and those the host says go on that no cell of this page is for: it was deleted, say. Stop reaches them; and the
   *  ones that ended since: its answer may be from before) */
  readonly left = new Set<number>();
  private past = new Set<number>();
  /** (what it last said goes on there; null: it hasn't, or it's too old to) */
  private onHost: number[] | null = null;
  /** (a Stop no answer has come to: said again once it's connected) */
  private stopTo = 0;
  private stopTries = 0;
  /** (the Stops it has answered, by the last run each is for, and when) */
  private stopped: { upTo: number; at: number }[] = [];
  /** (a run that went on after its Stop, and what ends it) */
  private late: { run: number; then: () => void } | null = null;
  private lateTimer: ReturnType<typeof setTimeout> | undefined;
  /** (it has ended, which is told once a cell is there to tell: fail) */
  private toEnd: (() => void) | null = null;
  /** why it ended, as a run that waited for it is told */
  why = "";
  private waiting: Record<string, unknown>[] = [];
  private out: Out[] = [];
  private again: ReturnType<typeof setTimeout> | undefined;
  private retry: ReturnType<typeof setTimeout> | undefined;
  private wait = RETRY_MIN;
  private release: (() => void) | null = null;
  private off: (() => void)[] = [];

  constructor(private readonly o: HostKernelOptions) {
    this.key = keyOf(o.place.id, o.path);
    // (what they wrote waits for their cells, however long the notebook takes to run those again)
    if (o.took) for (const r of runsOf(o.took)) this.back.set(r.id, { ...r, held: [] });
    this.off.push(o.place.conn.onNotify((m, p) => this.told(m, p)), o.place.conn.onState(() => this.changed()));
    // (after the constructor: the kernel sets onmessage and onerror on what it was given)
    if (o.asleep) this.asleep = true; else queueMicrotask(() => void this.begin());
  }
  wake() { if (!this.asleep || this.dead) return; this.asleep = false; void this.begin(); }

  // ---- the Worker's side
  postMessage(m: unknown) {
    if (this.dead || !m || typeof m !== "object" || "init" in m) return; // (the host's own limits are its interpreter's)
    const x = m as Record<string, unknown>;
    // (a cell that still runs there from before: nothing is sent, its output comes to this run)
    const cell = typeof x.id === "number" && x.code !== undefined ? this.o.cellOf(x.id as number) : undefined, b = cell === undefined ? undefined : this.waits(cell);
    if (b) { b.taken = true; this.o.leftChanged?.(); queueMicrotask(() => { b.to = x.id as number; this.give(b); this.toEnd?.(); }); return; }
    if (typeof x.id === "number" && x.code === undefined && x.interact === undefined) this.asked.add(x.id);
    this.waiting.push(x);
    this.pump();
  }
  /** Stop: the runs up to `upTo`. */
  interrupt(upTo: number) { if (!this.dead && this.live) { this.stopTo = upTo + this.base; this.stopTries = 0; void this.stop(); } }
  private async stop() {
    const upTo = this.stopTo, r = await this.o.place.conn.call("kernel.interrupt", { id: this.id, upTo });
    if (this.dead || this.stopTo !== upTo || r.closed) return; // (closed: said again once it's joined)
    // (a host that's connected and doesn't answer: said once more, and then it counts as answered, so Stop always ends)
    if ((r.timeout || r.error?.code === LATE) && ++this.stopTries < STOP_TRIES) { setTimeout(() => { if (this.live && this.stopTo === upTo) void this.stop(); }, AGAIN_MS); return; }
    this.stopTo = 0;
    this.stopped = [...this.stopped, { upTo, at: performance.now() }].slice(-20);
    this.look();
  }
  /** `then`, once run `run` has gone on for two seconds after the host answered its Stop, and the host can be reached: at
   *  once if that's so now. What it's waiting for till then, if it's worth saying. */
  overdue(run: number, then: () => void): "" | "away" | "unanswered" {
    this.late = { run: run + this.base, then };
    this.look();
    return !this.late ? "" : !this.reachable ? "away" : this.stopTo ? "unanswered" : "";
  }
  private look() {
    clearTimeout(this.lateTimer);
    const l = this.late, at = l && this.stopped.find((s) => s.upTo >= l.run)?.at;
    if (this.dead || !l || at === null || at === undefined || !this.reachable) return;
    const left = at + STOP_MS - performance.now();
    if (left > 0) { this.lateTimer = setTimeout(() => this.look(), left); return; }
    this.late = null;
    l.then();
  }
  private waits(cell: string) { for (const b of this.back.values()) if (b.cell === cell && !b.taken) return b; return undefined; }
  /** How many runs go on there that no cell here shows: those of no cell of this page, and those whose cell hasn't come
   *  back to them yet. */
  get unshown() { let n = this.left.size; for (const b of this.back.values()) if (!b.taken && !this.past.has(b.id) && this.onHost?.includes(b.id)) n++; return n; }
  /** Whether the cell's next run here is the one of the page before, which is never sent again. */
  goesOn(cell: string) { return !this.dead && !!this.waits(cell); }
  /** No cells but these run here for the page before: its other runs go on by themselves. */
  only(cells: Set<string>) {
    let more = false;
    for (const b of [...this.back.values()]) if (!b.taken && !cells.has(b.cell)) {
      this.back.delete(b.id);
      if (this.past.has(b.id)) this.over(b.id); else if (this.onHost?.includes(b.id)) { this.left.add(b.id); more = true; }
    }
    if (more) this.o.leftChanged?.();
    this.toEnd?.();
  }
  /** A run that has ended, and its cell has what came of it: not kept any more. (One whose cell doesn't yet is: this page
   *  may be loaded again before it does.) */
  private over(id: number) { edit(this.key, this.id, (k) => (k.runs ? { ...k, runs: runsOf(k).filter((r) => r.id !== id) } : k)); }
  /** What came of a run of the page before, to its cell's run here. */
  private give(b: Back) {
    for (let m; !this.dead && b.to !== undefined && (m = b.held.shift());) { if (m.done || m.skipped) { this.back.delete(b.id); this.over(b.id); } this.onmessage?.({ data: { ...m, id: b.to } }); }
  }
  /** Whether a Stop would reach it now. */
  get reachable() { return this.live && this.o.place.conn.online(); }
  terminate() {
    if (this.dead) return;
    const { id } = this;
    this.finish();
    if (id) void stopThere(this.o.place, id);
  }

  // ---- starting, and joining again
  private async begin() {
    const k = this.o.took;
    if (!k) { await this.fresh(); return; }
    if (this.dead) { k.release(); return; }
    this.release = k.release; this.id = k.id; this.base = k.next; this.have = NOTHING_BEFORE; this.there = true;
    const runs = [...this.back.values()];
    if (runs.length) {
      this.have = Math.min(...runs.map((r) => r.from));
      this.isReady(k.version ?? "");
    }
    await this.join();
  }
  private async fresh() {
    if (this.dead) return;
    this.id = "nb" + crypto.randomUUID().replace(/-/g, "").slice(0, 24);
    this.release = await claim(this.id);
    if (this.dead) { this.release?.(); return; }
    await this.start();
  }
  private isReady(version: string) { if (this.ready) return; this.ready = true; this.onmessage?.({ data: { ready: true, version } }); }
  private async start() {
    if (this.asking) return;
    const { conn, label } = this.o.place;
    if (!conn.online() && !(await conn.ensure().catch(() => false))) { this.later(() => void this.start()); return; }
    if (this.dead) return;
    // (the location's paths are under the host's home folder)
    const h = await conn.call("fs.home", {}), home = (h.result as { home?: unknown } | undefined)?.home;
    // (closed meanwhile: nothing is started that nobody would stop)
    if (this.dead) return;
    const r = typeof home === "string" ? await conn.call("kernel.start", { id: this.id, path: home.replace(/\/+$/, "") + this.o.path }) : h;
    if (this.dead) return;
    const reason = (r.error?.data as { reason?: string } | undefined)?.reason;
    if (r.result !== undefined || reason === "exists") {
      this.there = true;
      const k = kept(this.key), l = kernelsOf(k);
      if (!l.some((x) => x.id === this.id)) keep(this.key, { ...k, kernels: [...l.slice(1 - MAX_TABS), { id: this.id, next: 0 }] });
      // (exists: it was started by a call whose answer was lost)
      if (reason === "exists") { await this.join(); return; }
      this.joined();
      return;
    }
    if (!r.error) { this.later(() => void this.start()); return; }
    if (r.error.code === UNKNOWN_METHOD) { await this.old(); return; }
    if (reason === "no_program") {
      const f = (r.error.data as { offer?: { version?: unknown; size?: unknown } }).offer, offer = f && typeof f.version === "string" && typeof f.size === "number" ? { version: f.version, size: f.size } : undefined;
      if (offer) { if (await this.agreed(`Running notebooks on ${label} needs a small program there.`, offer)) await this.start(); return; }
      await this.refused(r.error.message); return;
    }
    this.fail(r.error.message);
  }
  /** The sagebrush on the host ended at once: another program of that name, or one from before notebooks. The host can
   *  install the right one beside it, and uses that from then on. */
  private async wrongProgram(why: string) {
    const { conn, label } = this.o.place, r = await conn.call("kernel.install", {});
    if (this.dead) return;
    const f = r.result as { version?: unknown; size?: unknown; state?: string } | undefined;
    const t = `the kernel on ${label} ended: ${why.slice(0, 20_000)}`;
    if (!f || f.state === "installed" || typeof f.version !== "string" || typeof f.size !== "number") { this.fail(t); return; }
    if (await this.agreed(`The sagebrush program on ${label} can't run notebooks: it's an older one, or another program. The right one goes beside it; yours stays as it is.`, { version: f.version, size: f.size })) {
      // (what the one that ended was sent is for the next)
      edit(this.key, this.id, () => null);
      this.release?.(); this.release = null;
      this.waiting = [...this.begun, ...this.waiting]; this.begun = []; this.out = []; this.seq = this.have = 0; this.there = this.wrong = false;
      await this.fresh();
    }
  }
  /** The program is missing there: the person asked, and it's installed if they say so (true); else what waited ends. */
  private async agreed(text: string, offer: Offer): Promise<boolean> {
    if (this.asking) return false;
    this.asking = true;
    const yes = await this.o.install(text, offer).catch(() => false);
    this.asking = false;
    if (this.dead) return false;
    if (!yes) this.fail("", true, false, "Not run.");
    return yes;
  }
  /** The host has no notebooks (it's older, or was put back to an older version). */
  private old() { return this.refused(`${this.o.place.label} runs an older Sagebrush host, which can't run notebooks: update it.`); }
  private async refused(why: string) {
    if (this.asking) return;
    this.asking = true;
    const asked = await this.o.cannot(why).catch(() => false);
    this.asking = false;
    if (asked) this.fail("", true, false, "Not run."); else this.fail(why);
  }
  /** Take the kernel back: the messages after the last one had come first, then the answer. */
  private async join() {
    if (this.joining || this.dead) return;
    this.joining = true;
    this.live = false;
    const { conn, label } = this.o.place, first = !!this.o.took && !this.taken;
    try {
      if (!conn.online() && !(await conn.ensure().catch(() => false))) { this.later(() => void this.join()); return; }
      if (this.dead) return;
      const r = await conn.call("kernel.attach", { id: this.id, have: this.have });
      if (this.dead) return;
      const a = r.result as { n: number; seq: number; runs?: unknown; lost?: boolean } | undefined;
      if (a) {
        if (this.base && Array.isArray(a.runs)) {
          this.onHost = a.runs.filter((x) => typeof x === "number");
          this.left.clear();
          for (const x of this.onHost) if (x <= this.base && !this.back.has(x) && !this.past.has(x)) this.left.add(x);
          // (one that neither goes on there nor has ended never came: the connection went, or the page did, before it was
          //  sent. It isn't sent now, its text may be another)
          for (const b of [...this.back.values()]) if (!this.past.has(b.id) && !this.onHost.includes(b.id)) this.never(b);
        }
        if (first) {
          this.taken = true;
          this.have = a.n; this.seq = a.seq;
          this.isReady(this.o.took?.version ?? "");
        }
        if (a.lost && (!first || this.back.size)) {
          this.o.say(`Some of what the kernel on ${label} wrote while the connection was down wasn't kept.`);
          // (where its runs ended is kept; an answer to a question may not be)
          this.unanswered();
        }
        for (const x of this.out) x.flying = false;
        this.out = this.out.filter((x) => x.seq > a.seq);
        this.joined();
        if (first) this.o.answered?.(true);
        if (this.unshown) this.o.leftChanged?.();
        return;
      }
      if (!r.error) { this.later(() => void this.join()); return; }
      if (r.error.code === UNKNOWN_METHOD) { await this.old(); return; }
      if ((r.error.data as { reason?: string } | undefined)?.reason !== "not_running") { this.fail(r.error.message); return; }
      // (it ended while this browser was away)
      const why = /: (.+)$/.exec(r.error.message)?.[1];
      this.fail(`the kernel on ${label} ended while this page was away${why ? ` (${why})` : ""}`, true, true, undefined, () => { if (first) this.o.answered?.(false); });
    } finally { this.joining = false; }
  }
  private never(b: Back) {
    this.past.add(b.id);
    b.held.push({ start: true }, { stream: "stderr", text: `Not run: it never reached ${this.o.place.label}. Run it again.\n` }, { done: true, ms: 0, error: true });
    this.give(b);
  }
  private joined() { this.live = true; this.wait = RETRY_MIN; this.o.status(""); if (this.stopTo) { this.stopTries = 0; void this.stop(); } this.pump(); this.look(); }
  private changed() {
    if (this.dead || !this.id) return;
    if (this.o.place.conn.online()) { if (!this.live && !this.retry) return; clearTimeout(this.retry); this.retry = undefined; if (this.there) void this.join(); else void this.start(); }
    else { this.live = false; for (const x of this.out) x.flying = false; this.later(() => void (this.there ? this.join() : this.start())); }
  }
  private later(f: () => void) {
    if (this.dead || this.retry) return;
    this.o.status(`reconnecting to ${this.o.place.label}…`);
    this.retry = setTimeout(() => { this.retry = undefined; f(); }, this.wait);
    this.wait = Math.min(this.wait * 2, RETRY_MAX);
  }

  // ---- messages out, in order, each till the host has it
  private pump() {
    while (this.live && this.out.length < WINDOW && this.waiting.length) {
      const m = this.waiting.shift()!, x: Record<string, unknown> = { ...m };
      if (!this.ready) this.begun.push(m);
      for (const k of ["id", "runnerInput"]) if (typeof x[k] === "number") x[k] = (x[k] as number) + this.base;
      // (a Run all's name, which the page counts from 1 at each load: one that failed is remembered there)
      if (typeof x.stopGroup === "string") x.stopGroup = `${this.load}.${x.stopGroup}`;
      if (new TextEncoder().encode(JSON.stringify(x)).length > SEND_MAX) { this.refuse(m, "it's larger than the 4 MB a cell may be"); continue; }
      if (typeof x.id === "number") {
        const run = x.id, cell = m.code !== undefined ? this.o.cellOf(m.id as number) : undefined, from = this.have;
        edit(this.key, this.id, (k) => ({ ...k, next: Math.max(k.next, run), ...(cell ? { runs: [...runsOf(k).filter((r) => r.cell !== cell), { id: run, cell, from, ...this.o.about?.(m.id as number) }].slice(-MAX_RUNS) } : {}) }));
      }
      this.out.push({ seq: ++this.seq, m: x, flying: false });
    }
    if (!this.live || this.again) return;
    for (const x of this.out) if (!x.flying) { x.flying = true; void this.send(x); }
  }
  private async send(x: Out) {
    const r = await this.o.place.conn.call("kernel.send", { id: this.id, seq: x.seq, m: x.m });
    if (this.dead || !this.out.includes(x)) return;
    if (r.result !== undefined) { this.out = this.out.filter((y) => y !== x); this.pump(); return; }
    x.flying = false;
    if (!r.error) { if (r.timeout && this.live) this.soon(); return; } // (closed: sent again once it's joined)
    const reason = (r.error.data as { reason?: string } | undefined)?.reason;
    if (reason === "not_running") { this.fail(r.error.message, true, true); return; }
    this.soon();
  }
  private soon() { this.again ??= setTimeout(() => { this.again = undefined; this.pump(); }, AGAIN_MS); }
  /** A message that can't be sent: its run or question ends, saying so. */
  private refuse(m: Record<string, unknown>, why: string) {
    if (typeof m.id !== "number") return;
    this.onmessage?.({ data: { id: m.id, start: true } });
    this.onmessage?.({ data: { id: m.id, stream: "stderr", text: `Not run: ${why}.\n` } });
    this.onmessage?.({ data: { id: m.id, done: true, ms: 0, error: true } });
  }

  // ---- messages in
  private told(method: string, params: unknown) {
    const p = params as { id?: unknown; n?: unknown; m?: unknown; dropped?: unknown; why?: unknown } | null;
    if (this.dead || !p || p.id !== this.id) return;
    if (this.wrong) return;
    if (method === "kernel.exit") { if (!this.ready && NOT_IT.test(String(p.why ?? ""))) { this.wrong = true; this.live = false; void this.wrongProgram(String(p.why)); return; } this.fail(`the kernel on ${this.o.place.label} ended: ${String(p.why ?? "").slice(0, 20_000)}`, true, this.ready); return; }
    const x = p.m as { id?: unknown; done?: unknown; skipped?: unknown } | null | undefined;
    if (typeof x?.id === "number" && (x.done || x.skipped) && x.id <= this.base) { const n = this.unshown; this.past.add(x.id); this.left.delete(x.id); if (n && !this.unshown) this.o.leftChanged?.(); }
    if (method !== "kernel.msg" || typeof p.n !== "number" || p.n <= this.have) return;
    this.have = p.n;
    if (typeof p.dropped === "number") { this.o.say(`An output of ${Math.ceil(p.dropped / 1e6)} MB was too large to show.`); return; }
    const m = p.m as Record<string, unknown> | null;
    if (!m || typeof m !== "object") return;
    if (m.ready === true) { this.ready = true; this.begun = []; }
    if (typeof m.id === "number" && (m.done || m.skipped) && !this.back.has(m.id)) this.over(m.id);
    if (m.ready === true && typeof m.version === "string") { const version = m.version; edit(this.key, this.id, (k) => ({ ...k, version })); }
    if (typeof m.id === "number" && this.base) {
      // (a run from before this page's: its cell has what was saved of it)
      if (m.id <= this.base) { const b = this.back.get(m.id); if (b) { b.held.push(m); this.give(b); } return; }
      this.asked.delete(m.id - this.base);
      this.onmessage?.({ data: { ...m, id: m.id - this.base } });
      return;
    }
    if (typeof m.id === "number") this.asked.delete(m.id);
    this.onmessage?.({ data: m });
  }

  // ---- its end, and what's kept of it
  /** The questions no answer will come to, ended. */
  private unanswered() { const ids = [...this.asked]; this.asked.clear(); for (const id of ids) this.onmessage?.({ data: { id, unanswered: true } }); }
  /** What it ran, by cell (ranMark): kept for a page that takes it back. */
  setRan(ran: Map<string, string>) { if (!this.dead) edit(this.key, this.id, (k) => ({ ...k, ran: Object.fromEntries(ran) })); }
  /** `ran`: it was running, so what's told says its variables are gone; else that nothing ran */
  private fail(message: string, gone = true, ran = false, whole?: string, then?: () => void) {
    if (this.dead) return;
    // (a cell of the page before that ran on it, and hasn't come back to it here yet, is told as well: it waits for one)
    if (this.back.size && ![...this.back.values()].some((b) => b.taken)) { this.live = false; this.toEnd = () => { this.toEnd = null; this.fail(message, gone, ran, whole, then); }; return; }
    // (only a run waiting for it is told what happened: a question never makes the page start another)
    this.unanswered();
    this.finish(gone);
    const why = this.why = whole ?? (ran ? `${message[0].toUpperCase()}${message.slice(1)}\nIts variables are gone.` : `Not run: ${message}`);
    const tell = () => this.onerror?.({ message, whole: why });
    if (this.o.failing) this.o.failing(tell); else tell();
    this.o.ended();
    then?.();
  }
  private finish(gone = true) {
    this.dead = true; this.live = false; this.left.clear();
    clearTimeout(this.again); clearTimeout(this.retry); clearTimeout(this.lateTimer);
    for (const f of this.off) f();
    if (gone) edit(this.key, this.id, () => null);
    this.release?.();
    this.o.status("");
  }
}
