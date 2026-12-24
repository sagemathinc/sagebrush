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
//   - Input a program hasn't read is held for it by Bun, without a limit of its own: so at most INPUT_WAITING here.
import { existsSync, realpathSync, statSync } from "node:fs";
import { randomBytes } from "node:crypto";
import { userInfo } from "node:os";
import { agentEnv } from "../agents/turn.ts";
import type { Place } from "../files/place.ts";
import { fingerprint } from "../sessions.ts";

export const MAIN = "main";
export const KEEP = 1 << 20, WINDOW = 384 << 10, PIECE = 48 << 10, INPUT_WAITING = 1 << 20, OWN_MAX = 4, ALL_MAX = 16;
/** pages whose typing a terminal keeps count of (the ones that typed last) */
const PAGES_KNOWN = 32;
/** Output is sent this often at most, so a program that writes in small bits doesn't make a message of each. */
const FLUSH_MS = 5;

export type TermReason = "gone" | "limit" | "busy" | "refused" | "unsupported";
export class TermError extends Error { constructor(message: string, readonly reason: TermReason) { super(message); } }

/** One page's connection. */
export type Viewer = { id: string; key: string; notify: (method: string, params: unknown) => boolean; onClose: (f: () => void) => void };
export type Size = { cols: number; rows: number };
export type SignIn = { agent: string; id: string };
export type SignInRun = { argv: string[]; env?: Record<string, string> };
export type TermsOptions = {
  place: Place;
  /** what a sign-in runs, worked out by the host from its own list (null: no such sign-in, or its program isn't here) */
  signIn?: (agent: string, id: string) => SignInRun | null | Promise<SignInRun | null>;
  /** a sign-in's terminal ended, however it did: its status is read again */
  signInEnded?: (agent: string, id: string) => void;
  log?: (s: string) => void;
  /** (tests) */
  detachedMs?: number; graceMs?: number; shell?: string[];
};

type Kind = "shell" | "folder" | "sign-in";
type Sub = { v: Viewer; sent: number; acked: number };
type Term = {
  id: string; run: string; kind: Kind; dev: string; since: number; size: Size; signIn?: SignIn;
  p: { pid: number; exitCode: number | null; signalCode: unknown; exited: Promise<number>; kill(s?: number): void };
  pty: { write(b: Uint8Array): number; resize(c: number, r: number): void; close(): void } | null;
  ring: Buffer; total: number; subs: Map<string, Sub>; waiting: number;
  /** how much of each page's typing it has taken: a page that isn't sure a call arrived sends it again */
  typed: Map<string, number>;
  flush?: ReturnType<typeof setTimeout>; detached?: ReturnType<typeof setTimeout>;
  /** set once it's over: how it ended */
  over?: { code: number; why?: string };
};
export type Joined = { id: string; run: string; total: number; cols: number; rows: number; joined: boolean; cwd?: string; note?: string };

export class Terms {
  private terms = new Map<string, Term>();
  private hooked = new Set<string>();
  private removed = new Set<string>();
  private opening = 0;
  private stopped = false;
  constructor(private o: TermsOptions) {}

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
    if (process.platform === "win32") throw new TermError("this host has no terminal on Windows yet", "unsupported");
    const had = this.running(v, id);
    if (had) return this.join(v, had, null);
    if (id === MAIN && (from.cwd !== undefined || from.signIn)) throw new TermError(`"${MAIN}" is the shell in the home folder`, "refused");
    const kind: Kind = from.signIn ? "sign-in" : id === MAIN ? "shell" : "folder";
    let argv = this.o.shell ?? [loginShell(), "-l"], extra: Record<string, string> = {}, cwd = this.o.place.home, note: string | undefined;
    if (from.signIn) {
      if (!this.o.signIn) throw new TermError("this host can't sign in from here yet", "unsupported");
      // (while it's looked up another call may open more: this one is counted until it's done)
      this.room(v.key);
      this.opening++;
      let run: SignInRun | null;
      try { run = await this.o.signIn(from.signIn.agent, from.signIn.id); } finally { this.opening--; }
      if (!run?.argv.length) throw new TermError("that sign-in can't be started here", "refused");
      argv = run.argv; extra = run.env ?? {};
      const now = this.running(v, id);
      if (now) return this.join(v, now, null);
    } else if (from.cwd !== undefined) {
      const why = this.o.place.whyNot(from.cwd);
      if (why) throw new TermError(why, "refused");
      let there = false;
      try { there = statSync(realpathSync(from.cwd)).isDirectory(); } catch {}
      if (there) cwd = from.cwd; else note = "that folder isn't there any more: this shell starts in your home folder";
    }
    // (the host is stopping, or this device was removed while the sign-in was looked up)
    if (this.stopped || this.removed.has(v.key)) throw new TermError("no new terminal can be opened now", "refused");
    if (id !== MAIN) this.room(v.key);
    this.drop(this.at(v.key, id));
    const t = this.start(id, kind, v.key, size, argv, extra, cwd, from.signIn);
    return { ...this.join(v, t, null), joined: false, cwd, ...(note ? { note } : {}) };
  }

  attach(v: Viewer, id: string, have: number, run?: string): Joined {
    const t = this.terms.get(this.at(v.key, id));
    if (!t) throw new TermError("that terminal isn't running on the host any more", "gone");
    // (bytes counted in another run of it say nothing of this one: all that's kept is sent)
    return this.join(v, t, run === t.run ? have : null);
  }

  /** Type `data`. `src` and `from`: a page's own name for its typing, and the place of this in it: what was taken already
   *  isn't typed again, and nothing is typed ahead of a part that was refused. The answer: how much has been taken. */
  input(v: Viewer, id: string, data: Uint8Array, src?: string, from = 0): { typed?: number } {
    const { t } = this.mine(v, id), key = src === undefined ? undefined : `${v.key}/${src}`;
    if (key !== undefined) {
      const had = t.typed.get(key) ?? from;
      t.typed.delete(key); t.typed.set(key, had);
      if (t.typed.size > PAGES_KNOWN) t.typed.delete(t.typed.keys().next().value!);
      if (from > had) throw new TermError("what was typed before this hasn't been taken yet", "busy");
      data = data.subarray(Math.min(data.length, had - from));
    }
    if (t.waiting + data.length > INPUT_WAITING) throw new TermError("the program isn't reading what's typed: nothing of this was sent to it", "busy");
    if (data.length) { t.waiting += data.length; t.pty!.write(data); }
    if (key === undefined) return {};
    const typed = t.typed.get(key)! + data.length;
    t.typed.set(key, typed);
    return { typed };
  }
  ack(v: Viewer, id: string, at: number) {
    // (an acknowledgement for a terminal that has just ended is no error)
    const t = this.terms.get(this.at(v.key, id)), s = t?.subs.get(v.id);
    if (!t || !s) return;
    s.acked = Math.max(s.acked, Math.min(at, s.sent));
    this.pump(t, s);
  }
  resize(v: Viewer, id: string, size: Size) {
    const { t } = this.mine(v, id);
    t.size = size;
    t.pty!.resize(size.cols, size.rows);
  }
  /** This page is done with it: the shell goes on; one of its device's own ends, unless another page still shows it. */
  close(v: Viewer, id: string) {
    const t = this.terms.get(this.at(v.key, id));
    if (!t) return;
    t.subs.delete(v.id);
    if (t.kind !== "shell" && !t.subs.size) this.end(t, "closed");
  }
  /** End one: this device's (or the shell), or another device's by its fingerprint, as list() gives it. */
  endOne(v: Viewer, id: string, device?: string): boolean {
    const t = device === undefined ? this.terms.get(this.at(v.key, id)) : [...this.terms.values()].find((x) => x.id === id && fingerprint(x.dev) === device);
    if (!t || t.over) return false;
    this.end(t, "ended by the person, in this or another browser");
    return true;
  }
  list(v: Pick<Viewer, "key">) {
    return [...this.terms.values()].filter((t) => !t.over).map((t) => ({ id: t.id, kind: t.kind, since: t.since, attached: t.subs.size, mine: t.dev === v.key, device: fingerprint(t.dev) }));
  }
  /** A device was removed from this host: its own terminals end now, and none of its calls under way opens one. */
  deviceRemoved(key: string) {
    this.removed.add(key);
    for (const t of [...this.terms.values()]) if (t.dev === key && t.kind !== "shell") this.end(t, "its device was removed");
  }
  stop() {
    this.stopped = true;
    for (const t of [...this.terms.values()]) this.end(t, "the host is stopping");
  }

  // ----

  private running(v: Viewer, id: string) { const t = this.terms.get(this.at(v.key, id)); return t && !t.over ? t : null; }
  private room(key: string) {
    const own = [...this.terms.values()].filter((t) => t.kind !== "shell" && !t.over);
    if (own.filter((t) => t.dev === key).length >= OWN_MAX) throw new TermError(`at most ${OWN_MAX} terminals at once in a browser, besides the shell: close one first`, "limit");
    // (one place is always the shell's)
    if (own.length + this.opening >= ALL_MAX - 1) throw new TermError("too many terminals are open on this host: close one first", "limit");
  }

  private start(id: string, kind: Kind, dev: string, size: Size, argv: string[], extra: Record<string, string>, cwd: string, signIn?: SignIn): Term {
    const t: Term = { id, run: randomBytes(9).toString("base64url"), kind, dev, since: Date.now(), size, signIn, p: null as never, pty: null, ring: Buffer.alloc(KEEP), total: 0, subs: new Map(), waiting: 0, typed: new Map() };
    let eof!: () => void;
    const read = new Promise<void>((r) => { eof = r; });
    const p = Bun.spawn(argv, {
      cwd, env: { ...agentEnv(), ...extra, TERM: "xterm-256color", COLORTERM: "truecolor" },
      terminal: {
        ...size,
        data: (_: unknown, d: Uint8Array) => this.took(t, d),
        // (Bun has written all it held)
        drain: () => { t.waiting = 0; },
        exit: () => eof(),
      },
    } as never) as unknown as Term["p"] & { terminal: NonNullable<Term["pty"]> };
    t.p = p; t.pty = p.terminal;
    this.terms.set(this.at(dev, id), t);
    this.log(`${kind} opened by ${fingerprint(dev)}`);
    // (its last output comes before its end is said; something it left running may hold the terminal open: not waited for)
    void p.exited.then(async (code) => { await Promise.race([read, new Promise((r) => setTimeout(r, 200))]); this.exited(t, p.signalCode ? -1 : code); });
    return t;
  }

  private took(t: Term, d: Uint8Array) {
    if (t.over) return;
    // (more at once than is kept: its last part)
    const b = d.length > KEEP ? d.subarray(d.length - KEEP) : d;
    const at = (t.total + d.length - b.length) % KEEP, first = Math.min(b.length, KEEP - at);
    t.ring.set(b.subarray(0, first), at);
    if (first < b.length) t.ring.set(b.subarray(first), 0);
    t.total += d.length;
    t.flush ??= setTimeout(() => { t.flush = undefined; for (const s of t.subs.values()) this.pump(t, s); }, FLUSH_MS);
  }
  /** Send `s` what it lacks, as far as its window goes; and once it has the last of it, that it's over. */
  private pump(t: Term, s: Sub) {
    while (s.sent < t.total && s.sent - s.acked < WINDOW) {
      // (what it lacks and isn't kept any more is skipped, and doesn't count against its window)
      const gap = Math.max(0, t.total - KEEP - s.sent);
      s.sent += gap; s.acked += gap;
      const at = s.sent, from = at % KEEP, n = Math.min(PIECE, t.total - at, KEEP - from);
      s.sent += n;
      if (!s.v.notify("term.data", { id: t.id, run: t.run, at, data: t.ring.subarray(from, from + n).toString("base64") })) return;
    }
    if (t.over && s.sent === t.total && t.subs.get(s.v.id) === s) {
      t.subs.delete(s.v.id);
      s.v.notify("term.exit", { id: t.id, run: t.run, ...t.over });
      if (!t.subs.size) this.drop(this.at(t.dev, t.id), t);
    }
  }

  /** `have`: the bytes of its output this page has already; null: none, all that's kept is sent. */
  private join(v: Viewer, t: Term, have: number | null): Joined {
    clearTimeout(t.detached); t.detached = undefined;
    const sent = have === null ? 0 : Math.min(have, t.total), s: Sub = { v, sent, acked: sent };
    t.subs.set(v.id, s);
    if (!this.hooked.has(v.id)) {
      this.hooked.add(v.id);
      v.onClose(() => { this.hooked.delete(v.id); for (const x of [...this.terms.values()]) if (x.subs.delete(v.id)) this.alone(x); });
    }
    // (the answer to the call goes first)
    setTimeout(() => {
      if (t.subs.get(v.id) === s) this.pump(t, s);
    }, 0);
    return { id: t.id, run: t.run, total: t.total, ...t.size, joined: true };
  }
  /** No page shows it now: the shell goes on; another waits for its device, then ends (or, ended already, is forgotten). */
  private alone(t: Term) {
    if (t.subs.size) return;
    if (t.kind === "shell") { if (t.over) this.drop(MAIN, t); return; }
    clearTimeout(t.detached);
    t.detached = setTimeout(() => (t.over ? this.drop(this.at(t.dev, t.id)) : this.end(t, "no page came back to it")), this.o.detachedMs ?? 10 * 60_000);
  }

  /** End it now: its pages are told why at once, whatever of its output they still lack. */
  private end(t: Term, why: string) {
    if (!t.over) {
      // (closing the terminal is a hang-up, as when an ssh connection ends; then, what ignores it is killed)
      const kill = setTimeout(() => { try { process.kill(-t.p.pid, "SIGKILL"); } catch {} }, this.o.graceMs ?? 3000);
      void t.p.exited.then(() => clearTimeout(kill));
      this.finish(t, { code: -1, why });
    }
    this.drop(this.at(t.dev, t.id), t);
  }
  /** It exited: each of its pages is told once it has the last of its output. With no page, it's kept for its device. */
  private exited(t: Term, code: number) {
    if (t.over) return;
    this.finish(t, { code });
    if (!t.subs.size) { if (!t.detached) this.alone(t); return; }
    for (const s of [...t.subs.values()]) this.pump(t, s);
  }
  private finish(t: Term, over: { code: number; why?: string }) {
    t.over = over;
    clearTimeout(t.flush);
    try { t.pty?.close(); } catch {}
    t.pty = null;
    this.log(`${t.kind} of ${fingerprint(t.dev)} ended after ${Math.round((Date.now() - t.since) / 1000)} s${over.why ? `: ${over.why}` : ` (${over.code})`}`);
    if (t.signIn) try { this.o.signInEnded?.(t.signIn.agent, t.signIn.id); } catch (e) { this.log(`a sign-in's status wasn't read again: ${(e as Error)?.name ?? "error"}`); }
  }
  /** Forget one, its output with it (`t`: only if it's still that one). A page still on it is told that it's over. */
  private drop(key: string, t = this.terms.get(key)) {
    if (!t || this.terms.get(key) !== t) return;
    clearTimeout(t.detached); clearTimeout(t.flush);
    this.terms.delete(key);
    const subs = [...t.subs.values()];
    t.subs.clear();
    for (const s of subs) s.v.notify("term.exit", { id: t.id, run: t.run, ...(t.over ?? { code: -1 }) });
  }
}

/** The person's own login shell (a service's environment may not name it). */
function loginShell(): string {
  let own: string | null = null;
  try { own = userInfo().shell; } catch {}
  return [process.env.SHELL, own, "/bin/bash"].find((s) => !!s && s.startsWith("/") && existsSync(s)) ?? "/bin/sh";
}
