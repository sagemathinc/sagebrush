// The person's terminals on this host, for the term.* verbs (verbs/term.ts, which says what each call does).
//   - "main", the shell: one per host, a login shell in the home folder. It outlives every page: whichever of the
//     person's paired browsers joins it sees the same screen. It ends by exit, by End shell, or with the host.
//   - One of a browser's own (a shell in a folder, or a sign-in): kept under that browser's device key, so another
//     device can't attach to it, type in it, or learn that its id exists. With no page it's kept detachedMs for the same
//     device, then ended; when that device is removed from the host it ends at once.
// A shell can do all this OS user can, the host's own folder included: files/place.ts's rule can't hold in one. What
// runs is a login shell, or exactly what the host's own sign-in gave: never a program, a flag or a variable from a page.
// Output is kept in memory only (the last KEEP bytes), and is never logged; neither is input, a folder or a sign-in's id.
//   - A connection is sent at most WINDOW bytes past what it said it has taken (ack). Past that it gets nothing, and goes
//     on later from the oldest byte still kept: a page that stops reading costs no memory and slows no other page.
//     (A program can write faster than any link carries, and Bun's terminal can't be paused: a page then misses the
//     middle of a flood, and can tell, from the byte each piece starts at. What's kept is more than a page scrolls
//     back; the window is well under what a relay holds for a slow reader before it closes the pipe.)
//   - Input a program hasn't read waits here, at most INPUT_WAITING of it. Bun's terminal takes any amount without saying
//     how much is still waiting, and its drain event comes for each write under 4096 bytes but not for some larger ones:
//     so it's given one small piece at a time, the next once that one drained.
import { existsSync, readFileSync, realpathSync, statSync } from "node:fs";
import { randomBytes } from "node:crypto";
import { userInfo } from "node:os";
import { family, table } from "../agents/left.ts";
import { endMarked, isOf, mark, marked } from "../agents/marks.ts";
import { agentEnv } from "../agents/turn.ts";
import type { Place } from "../files/place.ts";
import { fingerprint } from "../sessions.ts";
import { placeFor, tooMany } from "../share.ts";

export const MAIN = "main";
export const KEEP = 1 << 20, WINDOW = 384 << 10, PIECE = 48 << 10, INPUT_WAITING = 1 << 20, OWN_MAX = 4, ALL_MAX = 16;
/** a write to the terminal, at most (see above) */
const WRITE = 2048;
/** pages whose typing a terminal keeps count of. One is let go only past that many, and once it's been silent a day: a
 *  page forgotten earlier could have what it sends again typed twice */
const PAGES_KNOWN = 1000, PAGE_SILENT_MS = 86400_000;
/** how long what ignores the hang-up has, ended by the person, and as the host itself stops (which waits for it, and as long again, at most, for the kill) */
const GRACE_MS = 3000, STOP_MS = 300;
/** What a program asked of its terminal is still answered this long after, when no page was there to: one that waited gives up
 *  in a second or so, and an answer that comes later is typed into whatever reads next. Counted in steps of MARK_MS, never
 *  longer */
const ASKED_MS = 5000, MARK_MS = 50;
/** Output is sent at once, but this often at most: a key's echo doesn't wait, and a program that writes in small bits
 *  doesn't make a message of each. */
const FLUSH_MS = 5;
/** Whether it's asking for a password is looked at with each output, and so long after it: a program may write its prompt
 *  first. */
const HIDES_MS = [20, 250];
/** termios' local flags (what's typed is echoed; it's read a line at a time) */
const ECHO = 8, ICANON = process.platform === "darwin" ? 0x100 : 2;
/** Is it asking for a password: a line is read, and what's typed isn't shown? (A shell that edits its line echoes by itself,
 *  and reads each key) */
function hides(t: Term): boolean {
  try { const f = Number(t.pty?.localFlags); return Number.isInteger(f) && !(f & ECHO) && !!(f & ICANON); } catch { return false; }
}

export type TermReason = "gone" | "limit" | "busy" | "refused" | "unsupported";
export class TermError extends Error { constructor(message: string, readonly reason: TermReason, /** this start of the host's (Terms.life) */ readonly life?: string) { super(message); } }

/** One page's connection. */
export type Viewer = { id: string; key: string; notify: (method: string, params: unknown) => boolean; onClose: (f: () => void) => void };
export type Size = { cols: number; rows: number };
export type SignIn = { agent: string; id: string; /** one of that program's own ways (accounts.list `ways`); none: its usual one */ way?: string };
export type SignInRun = { argv: string[]; env?: Record<string, string> };
export type TermsOptions = {
  place: Place;
  /** what a sign-in runs, worked out by the host from its own list (null: no such sign-in, or its program isn't here) */
  signIn?: (agent: string, id: string, way?: string) => SignInRun | null | Promise<SignInRun | null>;
  /** a sign-in's terminal ended, however it did: its status is read again */
  signInEnded?: (agent: string, id: string) => void;
  log?: (s: string) => void;
  /** a device opened a terminal, or typed in one */
  used?: (key: string) => void;
  /** everything here is stopped (link/stopping.ts): no terminal ends for want of a page */
  halted?: () => boolean;
  /** (tests) */
  detachedMs?: number; graceMs?: number; shell?: string[];
};

type Kind = "shell" | "folder" | "sign-in";
/** `size`: the terminal in that page; `told`: what it was last told of the pages (Terms.pages);
 *  `me`: what this page is called here, for as long as its connection lasts (as its join is told) */
type Sub = { v: Viewer; me: string; sent: number; acked: number; size?: Size; told?: string };
type Term = {
  id: string; run: string; kind: Kind; dev: string; /** the devices that typed in it */ hands: Set<string>; since: number; size: Size; signIn?: SignIn;
  /** a folder's shell: the folder it was opened in */
  folder?: string;
  p: { pid: number; exitCode: number | null; signalCode: unknown; exited: Promise<number>; kill(s?: number): void };
  pty: { write(b: Uint8Array): number; resize(c: number, r: number): void; close(): void; localFlags?: number | bigint } | null;
  ring: Buffer; total: number; subs: Map<string, Sub>;
  /** the page in use: the last one of its pages that the person went to or typed in. It has that page's size, and only
   *  that page answers what a program asks of the terminal (as the page is told: term.pages) */
  user?: string;
  /** the byte up to which its output has gone to the page in use, which answers what's asked in it; the page that
   *  was in use when its connection broke, with none after it, and its device; and when its latest output came: from which byte on */
  asked: number; lost?: { dev: string; me: string }; marks: { at: number; ms: number }[];
  /** typed, not given to the terminal yet; and whether it still has the last piece */
  queue: Uint8Array[]; waiting: number; writing: boolean;
  /** how much of each page's typing it has taken: a page that isn't sure a call arrived sends it again */
  typed: Map<string, { n: number; at: number }>;
  flush?: ReturnType<typeof setTimeout>; flushed?: number; hidden?: boolean; looks?: ReturnType<typeof setTimeout>[]; detached?: ReturnType<typeof setTimeout>;
  /** set once it's over: how it ended */
  over?: { code: number; why?: string };
};
export type Joined = { id: string; run: string; total: number; cols: number; rows: number; joined: boolean; hidden: boolean; asked?: number; lost?: number; by?: string; me?: string; age?: number; cwd?: string; note?: string; life?: string };

export class Terms {
  /** this start of the host's: a page whose shell is gone sees by it that the host was started again meanwhile */
  readonly life = randomBytes(9).toString("base64url");
  private terms = new Map<string, Term>();
  private hooked = new Set<string>();
  private removed = new Set<string>();
  /** sign-ins being looked up, by where they'd be: closed (or their page gone) before they start, they don't */
  private opening = new Map<string, Set<{ stopped: boolean; page: string; signIn: SignIn }>>();
  /** what was hung up on and has GRACE_MS to end by itself: a host that stops meanwhile kills it */
  private dying = new Map<Group[], SignIn | undefined>();
  private stopped = false;
  constructor(private o: TermsOptions) {}

  private uses(key: string) { try { this.o.used?.(key); } catch (e) { this.log(`who used a terminal couldn't be written down: ${(e as Error).message}`); } }
  private log(s: string) { try { this.o.log?.(`[terminal] ${s}`); } catch {} }
  // (the shell is everybody's; any other is found only by its own device's key)
  private at(dev: string, id: string) { return id === MAIN ? MAIN : `${dev}/${id}`; }
  /** The terminal `v` is attached to, running. */
  private mine(v: Viewer, id: string): { t: Term; s: Sub } {
    const t = this.terms.get(this.at(v.key, id)), s = t?.subs.get(v.id);
    if (!t || !s || t.over) throw new TermError("that terminal isn't running", "gone");
    return { t, s };
  }

  async open(v: Viewer, id: string, size: Size, from: { cwd?: string; signIn?: SignIn } = {}): Promise<Joined> {
    if (process.platform === "win32") throw new TermError("Sagebrush has no terminal on Windows yet", "unsupported");
    const had = this.live(v, id);
    if (had) return this.join(v, had, null);
    if (id === MAIN && (from.cwd !== undefined || from.signIn)) throw new TermError(`"${MAIN}" is the shell in the home folder`, "refused");
    const kind: Kind = from.signIn ? "sign-in" : id === MAIN ? "shell" : "folder";
    let argv = this.o.shell ?? [loginShell(), "-l"], extra: Record<string, string> = {}, cwd = this.o.place.home, note: string | undefined;
    if (from.signIn) {
      if (!this.o.signIn) throw new TermError("Sagebrush can't sign in from here yet", "unsupported");
      // (while it's looked up another call may open more: this one is counted until it's done)
      const key = this.at(v.key, id);
      this.room(v.key, key);
      const me = { stopped: false, page: v.id, signIn: from.signIn }, now = this.opening.get(key) ?? new Set();
      this.opening.set(key, now.add(me));
      v.onClose(() => { me.stopped = true; });
      let run: SignInRun | null;
      try { run = await this.o.signIn(from.signIn.agent, from.signIn.id, from.signIn.way); } finally { now.delete(me); if (!now.size) this.opening.delete(key); }
      if (me.stopped) throw new TermError("closed before it started", "gone");
      if (!run?.argv.length) throw new TermError("that sign-in can't be started here", "refused");
      argv = run.argv; extra = run.env ?? {};
      const there = this.live(v, id);
      if (there) return this.join(v, there, null);
    } else if (from.cwd !== undefined) {
      const why = this.o.place.whyNot(from.cwd);
      if (why) throw new TermError(why, "refused");
      let there = false;
      try { there = statSync(realpathSync(from.cwd)).isDirectory(); } catch {}
      if (there) cwd = from.cwd; else note = "that folder isn't there any more: this shell starts in your home folder";
    }
    // (the host is stopping, or this device was removed while the sign-in was looked up)
    if (this.stopped || this.removed.has(v.key)) throw new TermError("no new terminal can be opened now", "refused");
    if (id !== MAIN) this.room(v.key, this.at(v.key, id));
    this.drop(this.at(v.key, id));
    const t = this.start(id, kind, v.key, size, argv, extra, cwd, from.signIn);
    if (kind === "folder") t.folder = cwd;
    return { ...this.join(v, t, null), joined: false, cwd, ...(note ? { note } : {}) };
  }

  attach(v: Viewer, id: string, have: number, run?: string): Joined {
    const t = this.terms.get(this.at(v.key, id));
    if (!t) throw new TermError("that terminal isn't running any more", "gone", this.life);
    // (bytes counted in another run of it say nothing of this one: all that's kept is sent)
    return this.join(v, t, run === t.run ? have : null);
  }

  /** Type `data`. `src` and `from`: a page's own name for its typing, and the place of this in it: what was taken already
   *  isn't typed again, and nothing is typed ahead of a part that was refused, or that never came (the rest of a line
   *  without its beginning is another command). The answer: how much has been taken. */
  input(v: Viewer, id: string, data: Uint8Array, src?: string, from = 0): { typed?: number; hidden?: true } {
    const { t } = this.mine(v, id), key = src === undefined ? undefined : `${v.key}/${src}`;
    if (key !== undefined) {
      if (from > 0 && !t.typed.has(key)) throw new TermError("what was typed before this didn't arrive", "refused");
      const now = Date.now(), had = t.typed.get(key) ?? { n: 0, at: now };
      if (!t.typed.has(key) && t.typed.size >= PAGES_KNOWN) {
        for (const [k, x] of t.typed) if (now - x.at > PAGE_SILENT_MS) t.typed.delete(k);
        if (t.typed.size >= PAGES_KNOWN) throw new TermError("too many pages have typed in this terminal: end it, and open a new one", "limit");
      }
      had.at = now;
      t.typed.set(key, had);
      if (from > had.n) throw new TermError("what was typed before this hasn't been taken yet", "busy");
      data = data.subarray(Math.min(data.length, had.n - from));
    }
    if (t.waiting + data.length > INPUT_WAITING) throw new TermError("the program isn't reading what's typed: nothing of this was sent to it", "busy");
    for (let i = 0; i < data.length; i += WRITE) t.queue.push(data.subarray(i, i + WRITE));
    t.waiting += data.length;
    if (data.length && !t.hands.has(v.key)) { t.hands.add(v.key); this.uses(v.key); }
    this.write(t);
    if (key === undefined) return {};
    return { typed: (t.typed.get(key)!.n += data.length), ...(hides(t) ? { hidden: true as const } : {}) };
  }
  /** Give the terminal the next piece, if it has written the last. */
  private write(t: Term) {
    if (t.writing || t.over || !t.queue.length) return;
    const b = t.queue.shift()!;
    t.writing = true; t.waiting -= b.length;
    t.pty!.write(b);
  }
  ack(v: Viewer, id: string, at: number) {
    // (an acknowledgement for a terminal that has just ended is no error)
    const t = this.terms.get(this.at(v.key, id)), s = t?.subs.get(v.id);
    if (!t || !s) return;
    s.acked = Math.max(s.acked, Math.min(at, s.sent));
    this.pump(t, s);
  }
  /** The size of it in this page; `use`: the person is using this page now. Another page's size waits until it's used. */
  resize(v: Viewer, id: string, size: Size, use = false) {
    const { t, s } = this.mine(v, id);
    s.size = size;
    if (use) { t.user = v.id; t.lost = undefined; }
    this.fit(t);
    this.pages(t);
  }
  /** Give it the size it has in the page in use. */
  private fit(t: Term) {
    const size = t.user === undefined ? undefined : t.subs.get(t.user)?.size;
    if (!size || t.over || (size.cols === t.size.cols && size.rows === t.size.rows)) return;
    t.size = size;
    t.pty!.resize(size.cols, size.rows);
  }
  /** Tell its pages how many they are, and which is in use, where that changed. */
  private pages(t: Term) {
    if (t.over) return;
    for (const s of t.subs.values()) {
      const now = { yours: s.v.id === t.user, attached: t.subs.size }, told = JSON.stringify(now);
      if (s.told === told) continue;
      s.told = told;
      s.v.notify("term.pages", { id: t.id, run: t.run, ...now });
    }
  }
  /** A page left it (`cut`: its connection broke): were it the one in use, the one that came last is. */
  private left(t: Term, page: string, cut = false) {
    const s = t.subs.get(page);
    if (!s) return;
    t.subs.delete(page);
    if (t.user === page) { t.user = [...t.subs.keys()].at(-1); t.lost = cut && t.user === undefined ? { dev: s.v.key, me: s.me } : undefined; this.fit(t); }
    this.pages(t);
  }
  /** This page is done with it: the shell goes on; one of its device's own ends, unless another page still shows it. */
  close(v: Viewer, id: string) {
    const key = this.at(v.key, id), t = this.terms.get(key);
    for (const o of this.opening.get(key) ?? []) if (o.page === v.id) o.stopped = true;
    if (!t) return;
    this.left(t, v.id);
    if (t.kind !== "shell" && !t.subs.size) this.end(t, "closed");
  }
  /** End one: this device's (or the shell), or another device's by its fingerprint, as list() gives it. `run`: only that
   *  run of it: one started since under the same name isn't what the person meant. Without it, this device's own that is
   *  still being looked up never starts, whichever of its pages asked for it. */
  endOne(v: Viewer, id: string, device?: string, run?: string): boolean {
    const soon = device === undefined && run === undefined ? [...(this.opening.get(this.at(v.key, id)) ?? [])] : [];
    for (const o of soon) o.stopped = true;
    const t = device === undefined ? this.terms.get(this.at(v.key, id)) : [...this.terms.values()].find((x) => x.id === id && fingerprint(x.dev) === device);
    if (!t || t.over || (run !== undefined && t.run !== run)) return soon.length > 0;
    this.end(t, "ended by the person, in this or another browser");
    return true;
  }
  /** While everything is stopped: the shell ends, and with it all that was ever started in it, also what was put in the
   *  background to go on, before the shell does (its end would wake that). Held till then, nothing of it goes on after. How
   *  many were ended, and how many couldn't be. It throws if what runs can't be told: nothing is said to be ended then. */
  endShell(): { ended: number; left: number } {
    if (!this.o.halted?.()) throw new TermError("that's for while everything here is stopped: end the shell instead", "refused");
    for (const o of this.opening.get(MAIN) ?? []) o.stopped = true;
    const t = this.terms.get(MAIN), were = endMarked(t && !t.over ? [t.p.pid] : [], (m) => isOf(m, "shell"));
    if (t) this.end(t, "ended by the person, with all that was started in it");
    return { ended: were.filter(Boolean).length, left: were.filter((x) => !x).length };
  }
  /** While everything is stopped: how many programs there are that were started in the shell, besides itself. */
  inShell(): number | undefined {
    if (!this.o.halted?.()) return undefined;
    const t = this.terms.get(MAIN), all = table(), its = new Set(t && !t.over ? family(all, t.p.pid) : []);
    for (const [p, m] of marked()) if (isOf(m, "shell") && all.started.has(p) && !family(all, p).has(process.pid)) for (const x of family(all, p)) its.add(x);
    if (t) its.delete(t.p.pid);
    return its.size;
  }
  /** Those running now. The folder of one is said to its own browser only. */
  list(v: Pick<Viewer, "key">) {
    return [...this.terms.values()].filter((t) => !t.over).map((t) => ({ id: t.id, run: t.run, kind: t.kind, since: t.since, attached: t.subs.size, mine: t.dev === v.key, device: fingerprint(t.dev), ...(t.folder !== undefined && t.dev === v.key ? { folder: t.folder } : {}) }));
  }
  /** How many run now, everybody's. */
  running() { return [...this.terms.values()].filter((t) => !t.over).length; }
  /** A device was removed from this host: its own terminals end now, and none of its calls under way opens one. */
  deviceRemoved(key: string) {
    this.removed.add(key);
    // (while everything is stopped, all that its terminals ever started ends with them, and before their shells do: with
    //  its shell gone the system would wake what was put in the background to go on)
    if (this.o.halted?.()) try {
      const its = [...this.terms.values()].filter((t) => t.dev === key && t.kind !== "shell" && !t.over).map((t) => t.p.pid);
      endMarked(its, (m) => isOf(m, key));
    } catch (e) { this.log(`not all that a removed device had left here was ended: ${(e as Error).message}`); }
    for (const t of [...this.terms.values()]) if (t.dev === key && t.kind !== "shell") this.end(t, "its device was removed");
  }
  /** End the terminals signing one of these in, whichever device's; when this returns, what ran in them is gone
   *  (false: something still runs, killed as it was). */
  async endSignIns(agent: string, ids: string[]): Promise<boolean> {
    for (const l of this.opening.values()) for (const o of l) if (o.signIn.agent === agent && ids.includes(o.signIn.id)) o.stopped = true;
    const mine = [...this.terms.values()].filter((t) => !t.over && t.signIn?.agent === agent && ids.includes(t.signIn.id));
    // (and those closed or ended a moment ago, which still have their time to end by themselves)
    const left = [...[...this.dying].filter(([, s]) => s?.agent === agent && ids.includes(s.id)).map(([g]) => g), ...mine.map((t) => this.groups(t))];
    for (const t of mine) this.end(t, "that sign-in is being signed out or removed");
    const gone = async () => { for (const end = Date.now() + STOP_MS; Date.now() < end && left.some((g) => g.some(runs)); ) await Bun.sleep(10); };
    await gone();
    for (const g of left) kill(g);
    await gone();
    return !left.some((g) => g.some(runs));
  }
  /** The host is stopping, and exits right after this: what ignores the hang-up is killed before it returns. */
  stop() {
    this.stopped = true;
    const left = [...this.dying.keys(), ...[...this.terms.values()].filter((t) => !t.over).map((t) => this.groups(t))];
    for (const t of [...this.terms.values()]) this.end(t, "the host is stopping", false);
    const until = Date.now() + STOP_MS;
    while (Date.now() < until && left.some((g) => g.some(runs))) Bun.sleepSync(10);
    for (const g of left) kill(g);
    // (a kill takes effect a moment after it's sent)
    for (const end = Date.now() + STOP_MS; Date.now() < end && left.some((g) => g.some(runs)); ) Bun.sleepSync(5);
  }

  // ----

  private live(v: Viewer, id: string) { const t = this.terms.get(this.at(v.key, id)); return t && !t.over ? t : null; }
  /** Is there room for one more of `key`'s, at `place` (one that's over there already is replaced, and isn't counted)?
   *  One that's over counts: it has output its page hasn't had yet, which isn't thrown away for a new one. */
  private room(key: string, place: string) {
    const own = [...this.terms.entries()].filter(([at, t]) => t.kind !== "shell" && at !== place).map(([, t]) => t), its = own.filter((t) => t.dev === key);
    const opening = [...this.opening.values()].reduce((n, x) => n + x.size, 0);
    if (its.length >= OWN_MAX) throw new TermError(`at most ${OWN_MAX} terminals at once in a browser, besides the shell${its.some((t) => t.over) ? " (one that ended counts until its page has the last of its output)" : ""}: close one first`, "limit");
    // (one place is always the shell's)
    if (own.length + opening >= ALL_MAX - 1) throw new TermError("too many terminals are open here: close one first", "limit");
  }

  private start(id: string, kind: Kind, dev: string, size: Size, argv: string[], extra: Record<string, string>, cwd: string, signIn?: SignIn): Term {
    this.uses(dev);
    const t: Term = { id, run: randomBytes(9).toString("base64url"), kind, dev, hands: new Set(), since: Date.now(), size, signIn, p: null as never, pty: null, ring: Buffer.alloc(KEEP), total: 0, subs: new Map(), queue: [], waiting: 0, writing: false, typed: new Map(), asked: 0, marks: [] };
    let eof!: () => void;
    const read = new Promise<void>((r) => { eof = r; });
    const env = { ...agentEnv(), ...extra, ...(kind === "shell" ? mark("shell") : mark(dev)), TERM: "xterm-256color", COLORTERM: "truecolor" };
    const full = tooMany();
    if (full) throw new TermError(full, "limit");
    const place = placeFor(argv, env, cwd, true);
    let p!: Term["p"] & { terminal: NonNullable<Term["pty"]> };
    try { p = Bun.spawn(place.argv, {
      cwd, env,
      terminal: {
        ...size,
        data: (_: unknown, d: Uint8Array) => this.took(t, d),
        drain: () => { t.writing = false; this.write(t); },
        exit: () => eof(),
      },
    } as never) as unknown as typeof p; } catch (e) { place.over(); throw e; }
    t.p = p; t.pty = p.terminal;
    this.terms.set(this.at(dev, id), t);
    this.log(`${kind} opened by ${fingerprint(dev)}`);
    // (its last output comes before its end is said; something it left running may hold the terminal open: not waited for)
    void p.exited.then(async (code) => { place.over(); await Promise.race([read, new Promise((r) => setTimeout(r, 200))]); this.exited(t, p.signalCode ? -1 : code); });
    return t;
  }

  private took(t: Term, d: Uint8Array) {
    if (t.over) return;
    // (more at once than is kept: its last part)
    const b = d.length > KEEP ? d.subarray(d.length - KEEP) : d;
    const at = (t.total + d.length - b.length) % KEEP, first = Math.min(b.length, KEEP - at);
    t.ring.set(b.subarray(0, first), at);
    if (first < b.length) t.ring.set(b.subarray(first), 0);
    const ms = performance.now();
    this.old(t, ms);
    if (!t.marks.length || ms - t.marks.at(-1)!.ms >= MARK_MS) t.marks.push({ at: t.total, ms });
    t.total += d.length;
    t.flush ??= setTimeout(() => { t.flush = undefined; t.flushed = performance.now(); for (const s of t.subs.values()) this.pump(t, s); this.look(t); }, Math.max(0, FLUSH_MS - (performance.now() - (t.flushed ?? -FLUSH_MS))));
  }
  /** Tell its pages when typing begins, or ceases, to be hidden. */
  private look(t: Term) {
    for (const x of t.looks ?? []) clearTimeout(x);
    const tell = () => {
      const now = hides(t);
      if (t.over || now === !!t.hidden) return;
      t.hidden = now;
      for (const s of t.subs.values()) s.v.notify("term.hidden", { id: t.id, run: t.run, hidden: now });
    };
    tell();
    t.looks = HIDES_MS.map((ms) => setTimeout(tell, ms));
  }
  /** The byte before which its output is too old for an answer to what's asked in it. */
  private old(t: Term, now = performance.now()): number {
    while (t.marks.length && t.marks[0].ms <= now - ASKED_MS) t.marks.shift();
    return t.marks[0]?.at ?? t.total;
  }
  /** Send `s` what it lacks, as far as its window goes; and once it has the last of it, that it's over. */
  private pump(t: Term, s: Sub) {
    while (s.sent < t.total && s.sent - s.acked < WINDOW) {
      // (what it lacks and isn't kept any more is skipped, and doesn't count against its window)
      const gap = Math.max(0, t.total - KEEP - s.sent);
      s.sent += gap; s.acked += gap;
      const at = s.sent, from = at % KEEP, n = Math.min(PIECE, t.total - at, KEEP - from, WINDOW - (at - s.acked));
      s.sent += n;
      if (!s.v.notify("term.data", { id: t.id, run: t.run, at, data: t.ring.subarray(from, from + n).toString("base64") })) return;
      if (s.v.id === t.user) t.asked = Math.max(t.asked, s.sent);
    }
    if (t.over && s.sent === t.total && t.subs.get(s.v.id) === s) {
      t.subs.delete(s.v.id);
      s.v.notify("term.exit", { id: t.id, run: t.run, ...t.over });
      if (!t.subs.size) this.drop(this.at(t.dev, t.id), t);
    }
  }

  /** `have`: the bytes of its output this page has already; null: none, all that's kept is sent. */
  private join(v: Viewer, t: Term, have: number | null): Joined {
    if (!t.over) { clearTimeout(t.detached); t.detached = undefined; }
    const sent = have === null ? 0 : Math.min(have, t.total), s: Sub = { v, me: randomBytes(9).toString("base64url"), sent, acked: sent };
    // (what was asked in the output from here on, this page may answer: the page whose connection broke knows by itself how
    //  far it got; for any other, all that went to a page in use has been answered, or never will be)
    const old = this.old(t), may = { asked: Math.max(t.asked, old), ...(t.lost?.dev === v.key ? { lost: old, by: t.lost.me } : {}) };
    t.subs.set(v.id, s);
    if (t.user === undefined) { t.user = v.id; t.lost = undefined; }
    if (!this.hooked.has(v.id)) {
      this.hooked.add(v.id);
      v.onClose(() => { this.hooked.delete(v.id); for (const x of [...this.terms.values()]) if (x.subs.has(v.id)) { this.left(x, v.id, true); this.alone(x); } });
    }
    // (the answer to the call goes first)
    setTimeout(() => {
      this.pages(t);
      if (t.subs.get(v.id) === s) this.pump(t, s);
    }, 0);
    return { id: t.id, run: t.run, total: t.total, ...t.size, joined: true, hidden: !t.over && hides(t), me: s.me, age: Math.max(0, Date.now() - t.since), life: this.life, ...may };
  }
  /** No page shows it now: the shell goes on; another waits for its device, then ends. One that's over
   *  already is kept as long as it was going to be, for a page that comes back for the last of its output. */
  private alone(t: Term) {
    if (t.subs.size) return;
    if (t.over ? !t.detached : t.kind !== "shell") this.expire(t);
  }
  /** Not kept longer than this: one no page shows, and one that's over whose pages haven't taken the last of its output. */
  private expire(t: Term) {
    clearTimeout(t.detached);
    const ms = this.o.detachedMs ?? 10 * 60_000, over = () => {
      if (t.over) this.drop(this.at(t.dev, t.id)); else if (this.o.halted?.()) t.detached = setTimeout(over, ms); else this.end(t, "no page came back to it");
    };
    t.detached = setTimeout(over, ms);
  }
  /** Everything here goes on after a stop: a terminal no page shows has its whole time to be opened again. */
  goOn() { for (const t of this.terms.values()) if (!t.over && t.detached) this.expire(t); }
  /** The processes of those that only devices opened and typed in of which `its` is so. */
  only(its: (key: string) => boolean) { return [...this.terms.values()].filter((t) => !t.over && [t.dev, ...t.hands].every(its)).map((t) => t.p.pid); }

  /** End it now: its pages are told why at once, whatever of its output they still lack. */
  private end(t: Term, why: string, later = true) {
    if (!t.over) {
      // (closing the terminal is a hang-up, as when an ssh connection ends; then, what ignores it is killed: the shell, and
      //  what runs in front in it. What was put in the background to go on (nohup, tmux) goes on, as with ssh)
      if (later) { const g = this.groups(t); this.dying.set(g, t.signIn); setTimeout(() => { this.dying.delete(g); kill(g); }, this.o.graceMs ?? GRACE_MS); }
      this.finish(t, { code: -1, why });
    }
    this.drop(this.at(t.dev, t.id), t);
  }
  /** Its shell's process group, and that of the program in front in its terminal now. */
  private groups(t: Term): Group[] {
    const front = frontOf(t.p.pid);
    return [...new Set([t.p.pid, ...(front && front > 1 ? [front] : [])])].map((id) => ({ id, session: t.p.pid }));
  }
  /** It exited: each of its pages is told once it has the last of its output. With no page, it's kept for its device. */
  private exited(t: Term, code: number) {
    if (t.over) return;
    this.finish(t, { code });
    clearTimeout(t.detached);
    this.expire(t);
    for (const s of [...t.subs.values()]) this.pump(t, s);
  }
  private finish(t: Term, over: { code: number; why?: string }) {
    t.over = over;
    clearTimeout(t.flush);
    for (const x of t.looks ?? []) clearTimeout(x);
    try { t.pty?.close(); } catch {}
    t.pty = null; t.queue = []; t.waiting = 0; t.typed.clear();
    this.log(`${t.kind} of ${fingerprint(t.dev)} ended after ${Math.round((Date.now() - t.since) / 1000)} s${over.why ? `: ${over.why}` : ` (${over.code})`}`);
    if (t.signIn) try { this.o.signInEnded?.(t.signIn.agent, t.signIn.id); } catch (e) { this.log(`a sign-in's status wasn't read again: ${(e as Error)?.name ?? "error"}`); }
  }
  /** Forget one, its output with it (`t`: only if it's still that one). A page still on it is told that it's over. */
  private drop(key: string, t = this.terms.get(key)) {
    if (!t || this.terms.get(key) !== t) return;
    clearTimeout(t.detached); clearTimeout(t.flush);
    this.terms.delete(key);
    const subs = [...t.subs.values()], over = t.over ?? { code: -1 };
    t.subs.clear();
    // (one that lacks some of its output is told so: it doesn't look like all of it)
    for (const s of subs) s.v.notify("term.exit", { id: t.id, run: t.run, ...over, ...(s.sent < t.total && !over.why ? { why: "the last of its output wasn't taken in time, and isn't kept any more" } : {}) });
  }
}

type Group = { id: number; session: number };
/** A process's fields in /proc after its name, or null: it isn't there (or there's no /proc). [1]: its state, [3]:
 *  its group, [4]: its session, [6]: the group in front in its terminal. */
const stat = (pid: number): string[] | null => { try { const s = readFileSync(`/proc/${pid}/stat`, "utf8"); return ["", ...s.slice(s.lastIndexOf(")") + 2).split(" ")]; } catch { return null; } };
/** The process group in front in the terminal of the session `pid` leads. */
function frontOf(pid: number): number | null {
  if (process.platform === "linux") return Number(stat(pid)?.[6]) || null;
  const r = Bun.spawnSync(["ps", "-o", "tpgid=", "-p", String(pid)], { stdout: "pipe", stderr: "ignore", timeout: 1000 });
  return Number(r.stdout.toString().trim()) || null;
}
const runs = (g: Group) => { try { process.kill(-g.id, 0); return stat(g.id)?.[1] !== "Z"; } catch { return false; } };
/** Kill what's left of these groups (never another program that has the number since: its session is another). */
function kill(l: Group[]) {
  for (const g of l) {
    const now = stat(g.id);
    if (now && Number(now[4]) !== g.session) continue;
    try { process.kill(-g.id, "SIGKILL"); } catch {}
  }
}

/** The person's own login shell (a service's environment may not name it). */
function loginShell(): string {
  let own: string | null = null;
  try { own = userInfo().shell; } catch {}
  return [process.env.SHELL, own, "/bin/bash"].find((s) => !!s && s.startsWith("/") && existsSync(s)) ?? "/bin/sh";
}
