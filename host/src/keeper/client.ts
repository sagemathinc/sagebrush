// Carries out what side.ts decides for one agent: files, the keeper's socket, starting and ending. Nothing is decided
// here. A step's actions are done in their order, and each answer goes back as an event; what has no answer (hello,
// write...) is done before anything else happens.
import { spawn as run } from "node:child_process";
import { endMarked } from "./end.ts";
import { noFolder, noProgram, type NoStart } from "./nostart.ts";
import { closeSync, existsSync, fsyncSync, linkSync, mkdirSync, openSync, readFileSync, readSync, readdirSync, renameSync, rmdirSync, rmSync, symlinkSync, unlinkSync, writeFileSync, writeSync } from "node:fs";
import { connect, type Socket } from "node:net";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { randomBytes } from "node:crypto";
import { aboutOf, folderOf, isAgentFile, isOf, type Of } from "./whose.ts";
import { begin, endable, step, NO_FLOORS, type About, type Act, type Entry, type Event, type Floors, type Line, type Side } from "./side.ts";

/** Whether what's in this folder is another host's: a copy of it, whose agent runs there. */
export const another = (root: string, dir: string): boolean => { const a = aboutOf(dir); return a !== undefined && !isOf(a?.of, dirname(root)); };
/** What an agent is started as. `env` is only ever given to the process: nothing of it is written down. */
export type Program = { argv: string[]; cwd: string; env: Record<string, string>; about: Omit<About, "keeper"> };
export type Folder = About & { host: string; mark: string; cgroup: string | null; of?: Of };
export type Options = {
  /** the keepers' folder (short: a socket's path has at most 103 bytes), this agent's name in it, the keeper's program */
  root: string; name: string; keeper: string;
  /** this host start's number, and how it's read again and raised (side.ts: a copy put back) */
  epoch: number; readEpoch(): number; raiseEpoch(to: number): void;
  hostVersion: string; keeperVersion: number; floors?: Floors;
  log: Iterable<Entry>;
  /** put an entry at the end of the log; `sync`: on the disk itself before it returns */
  append(e: Entry, sync: boolean): void;
  sync(): void;
  program(): Program;
  /** a message's bytes as the agent reads them; what a line of it says; which messages its own session has */
  message(id: string): Buffer; line(text: string): Omit<Line, "end">; session(ids: string[]): string[];
  /** the lines of the running turn that the log has already, after a start: for whoever makes something of them */
  again?(lines: Line[]): void;
  /** a place among the few that are ended and started at a time; given back with the answer */
  place(): Promise<() => void>;
  /** put a program in a unit of its own, if this computer has that: what to start instead, and its cgroup */
  unit?(name: string, argv: string[]): { argv: string[]; cgroup: string | null };
  stop(): void;
  tell?(what: string): void;
  /** give up output of finished turns when it's this much */
  cut?: number;
  /** so much output is read at a time */
  piece?: number;
  /** tests: before and after each action */
  at?(when: "before" | "after", a: Act, name: string): void;
  keeperOptions?: string[];
  /** One program and never another (run.ts): once it's over, but for one that never started, its folder goes and `done` is
   *  called, whatever wasn't given. `asked`: how an order to end it is carried out (default: all that has its mark is
   *  ended); false: that didn't do. `floor`: no output from there on is given up.
   *  `later`: what the log has just been given is still being dealt with, the next comes once that's done. */
  one?: { /** a start of it failed; `nobody`: and none is there that could still begin. Whether that's to be all */ failed(why: NoStart, nobody: boolean): void; gaveUp(): boolean; done(): void; dropped(): boolean; asked(dir: string): Promise<boolean>; floor(): number; later(): boolean };
};
/** How one ended that never began: nothing of it was given. */
export const NEVER_BEGAN = new Set(["void", "late"]);
const WAITS: Record<string, (tries: number) => number> = { starting: (n) => Math.min(250, 5 * (n + 1)), failed: (n) => 1000 * 2 ** n, busy: () => 100, refused: () => 1000, "not ended": (n) => Math.min(30_000, 500 * 2 ** n), trouble: () => 1000 };
/** These have no answer that the next step waits for. */
const NO_ANSWER = new Set<Act["a"]>(["hello", "write", "kept", "hangup", "ask", "release", "stop"]);

const ANOTHER = "it's of another host's folder, and is left alone";

type Child = { gen: number; gone: boolean; why: NoStart; told: boolean; /** ends it, and its group */ end?(): void };

export function keep(o: Options) {
  let s: Side = begin(o.log, o.epoch, o.floors ?? NO_FLOORS, o.cut), sock: Socket | null = null, release: (() => void) | null = null, over = false, running = false, last = "";
  for (const e of o.log) if (e.t === "over") last = e.how;
  /** the keeper this process started last: whether it's gone, and why it didn't begin */
  let child: Child | null = null;
  /** the marks of those that never began, and were ended */
  const late = new Set<string>();
  const queue: Event[] = [], dir = (gen: number) => join(o.root, `${o.name}.${gen}`), tell = o.tell ?? (() => {});
  const hear = (e: Event) => { queue.push(e); go(); };
  function go() {
    if (running) return;
    running = true;
    try {
      for (let e; !over && (e = queue.shift()); ) {
        const [next, acts] = step(s, e);
        s = next;
        for (const a of acts) { o.at?.("before", a, o.name); try { act(a); } catch (e) { trouble(a, e as Error); } o.at?.("after", a, o.name); }
      }
    } finally { running = false; }
    if (o.one && !over && !s.wait && s.folder === null && (o.one.dropped() || last && !NEVER_BEGAN.has(last))) finish();
  }
  const finish = () => { over = true; sock?.destroy(); release?.(); release = null; o.one!.done(); };
  const about = (gen: number): Folder => { try { return JSON.parse(readFileSync(join(dir(gen), "about"), "utf8")); } catch { return { keeper: 0, program: "", version: null, host: "", mark: "", cgroup: null }; } };

  // (a disk without room, a folder without rights: said once for as long as it lasts, and tried again each second)
  let said1 = "", asked = false;
  function trouble(a: Act, e: Error) {
    const what = `${o.name}: ${a.a}: ${e.message}`; if (what !== said1) tell((said1 = what));
    if (!NO_ANSWER.has(a.a)) return hear({ e: "failed" });
    const c = sock; if (c) setTimeout(() => c.destroy(), 1000);
  }
  // (a line nobody understands, a new agent's or what a power cut left, is a line like any other, and never the end of the host)
  const said = (text: string): Omit<Line, "end"> => { try { return o.line(text); } catch { tell(`${o.name} said something nobody understands: ${text.slice(0, 80)}`); return { text }; } };

  function act(a: Act): void {
    switch (a.a) {
      case "list": {
        if (o.one && last && !NEVER_BEGAN.has(last) && s.k.over > 0 && !(existsSync(dir(s.k.over)))) return finish();
        const g = (existsSync(o.root) ? readdirSync(o.root) : []).filter((n) => n.startsWith(`${o.name}.`)).map((n) => Number(n.slice(o.name.length + 1))).filter((n) => Number.isInteger(n) && n > 0).sort((a, b) => a - b);
        return hear({ e: "listed", gen: g[0] ?? null });
      }
      case "make": {
        if (o.one && (o.one.dropped() || last && !NEVER_BEGAN.has(last))) return finish();
        if (o.one?.gaveUp()) return finish();
        const d = dir(a.gen);
        try {
          const p = o.program(), of: About = { keeper: o.keeperVersion, ...p.about };
          try { mkdirSync(d, { mode: 0o700 }); } catch (e) { if ((e as NodeJS.ErrnoException).code !== "EEXIST") throw e; return hear({ e: "made", ok: false, about: of }); }
          return hear({ e: "made", ok: true, about: of });
        } catch (e) {
          o.one?.failed(noFolder(d, e), true);
          if (o.one?.gaveUp()) return finish();
          throw e;
        }
      }
      case "spawn": {
        const d = dir(a.gen), mark = randomBytes(12).toString("hex"), me: Child = (child = { gen: a.gen, gone: false, why: { what: "late" }, told: false });
        // (nobody was started: looked at next, and that's found)
        const no = (why: NoStart) => { me.why = why; me.gone = true; return hear({ e: "spawned" }); };
        let p: Program; try { p = o.program(); } catch (e) { if (!o.one) throw e; return no(noFolder(d, e)); }
        let argv = [o.keeper, "run", ...(o.keeperOptions ?? []), d, p.cwd, "--", ...p.argv], cgroup: string | null = null;
        if (o.unit) ({ argv, cgroup } = o.unit(`${o.name}-${a.gen}-${mark.slice(0, 6)}`, argv));
        // (from its birth: before there is a keeper, its folder says what it's going to be and how it's ended)
        const of: Folder = { keeper: o.keeperVersion, ...p.about, host: o.hostVersion, mark, cgroup, of: folderOf(dirname(o.root)) };
        // (what is said before the keeper begins, by it or by what starts it: read if it never does)
        let said = -1;
        try { writeFileSync(join(d, "about.tmp"), JSON.stringify(of)); renameSync(join(d, "about.tmp"), join(d, "about")); said = openSync(join(d, "start"), "w", 0o600); }
        catch (e) { if (!o.one) throw e; return no(noFolder(d, e)); }
        try {
          const c = run(argv[0], argv.slice(1), { env: { ...p.env, SB_KEEPER: mark }, stdio: ["ignore", "ignore", said], detached: true });
          c.on("error", (e) => { if (!me.gone) { me.why = noProgram(o.keeper, !!cgroup, { e }); me.gone = true; } if (!o.one) tell(`the keeper of ${o.name} couldn't start: ${e.message}`); });
          c.on("exit", (code, sig) => {
            if (me.gone) return;
            let said = ""; try { said = readFileSync(join(d, "start"), "utf8").slice(0, 2000); } catch {}
            me.why = noProgram(o.keeper, !!cgroup, { exit: sig ?? String(code), said }); me.gone = true;
          });
          me.end = () => { if (!me.gone && c.pid) try { process.kill(-c.pid, "SIGKILL"); } catch {} };
          c.unref();
        } catch (e) { if (!o.one) throw e; return no(noProgram(o.keeper, !!cgroup, { e })); } finally { closeSync(said); }
        return hear({ e: "spawned" });
      }
      case "look": {
        // (whether the one started here is gone is asked first: what it did before that is there to be read)
        const me = child?.gen === a.gen ? child : null, gone = !!me?.gone;
        let w = "none"; try { w = readFileSync(join(dir(a.gen), "began"), "utf8").startsWith("void") ? "void" : "keeper"; } catch {}
        if (w === "none" && gone) w = "void";
        if (w === "void" && me && !me.told && o.one && !o.one.dropped()) { me.told = true; o.one.failed(me.why, gone); }
        return hear({ e: "looked", began: w as "none", about: about(a.gen) });
      }
      case "void": {
        const d = dir(a.gen);
        if (another(o.root, d)) throw new Error(ANOTHER);
        // (a link: whole at once, and only if nobody was first)
        try { writeFileSync(join(d, "void.tmp"), "void\n"); linkSync(join(d, "void.tmp"), join(d, "began")); } catch (e) { if ((e as NodeJS.ErrnoException).code !== "EEXIST") throw e; }
        return hear({ e: "voided" });
      }
      case "connect": if (another(o.root, dir(a.gen))) throw new Error(ANOTHER); return void link(a.gen);
      case "hello": sock?.write(`hello ${a.epoch}\n`); return;
      case "write": { const b = o.message(a.id); sock?.write(`write ${a.n} ${b.length}\n`); sock?.write(b); return; }
      case "kept": o.sync(); sock?.write(`kept ${Math.min(a.to, o.one?.floor() ?? a.to)}\n`); return;
      case "hangup": { const c = sock; sock = null; c?.destroy(); return; }
      case "ended": {
        let how: string | null = null;
        try { const [w, code, sig] = readFileSync(join(dir(a.gen), "ended"), "utf8").split(" "); if (w === "ended") how = sig !== "0" ? `signal ${sig}` : code; } catch {}
        return hear({ e: "endedIs", how });
      }
      case "endAll": {
        if (another(o.root, dir(a.gen))) throw new Error(ANOTHER);
        const of = about(a.gen);
        if (o.one && s.k.ending === "asked" && !asked) { asked = true; void o.one.asked(dir(a.gen)).catch(() => false).then((ok) => (ok ? hear({ e: "allEnded", ok }) : act(a))); return; }
        // (no mark: its keeper never started)
        if (!of.mark) return hear({ e: "allEnded", ok: true });
        let told = false; const is = (ok: boolean) => { if (!told) { told = true; if (!ok) tell(`something of ${o.name} is still running`); hear({ e: "allEnded", ok }); } };
        // (the program that does it can't be run: then this host does, where it can)
        const self = () => void endMarked(`SB_KEEPER=${of.mark}`, of.cgroup).then(is, () => is(false));
        try {
          const c = run(o.keeper, ["end", `SB_KEEPER=${of.mark}`, ...(of.cgroup ? [of.cgroup] : [])], { stdio: "ignore" });
          c.on("exit", (code) => (code === null || code > 125 ? self() : is(code === 0))); c.on("error", self);
        } catch { self(); }
        return;
      }
      case "remove": {
        // (one that never began may hang where it is, and starts nothing any more: it's ended first)
        const d = dir(a.gen), of = about(a.gen); let never = false; try { never = readFileSync(join(d, "began"), "utf8").startsWith("void"); } catch {}
        if (never && of.mark && child?.gen === a.gen) child.end?.();
        if (never && of.mark && !late.has(of.mark)) { late.add(of.mark); return void endLate(o.keeper, of.mark, of.cgroup).then(() => { if (!over) try { act(a); } catch (e) { trouble(a, e as Error); } }); }
        const other = takeAway(dir(a.gen), join(o.root, `left-${o.name}.${a.gen}-${randomBytes(3).toString("hex")}`));
        if (other) tell(`${o.name}: what isn't a keeper's stays, in ${other}`);
        return hear({ e: "removed" });
      }
      case "read": {
        const r = readLines(dir(a.gen), a.from, a.last ? Infinity : a.to, o.piece), lines = r.lines.map((l) => ({ end: l.end, ...said(l.text) }));
        const old = lines.filter((l) => l.end <= s.k.pos); if (old.length) o.again?.(old);
        return hear({ e: "got", lines, more: r.more });
      }
      case "session": return hear({ e: "sessionIs", seen: o.session(a.ids) });
      case "log": {
        const now = () => { o.append(a.e, a.e.t === "send"); if (a.e.t === "over") last = a.e.how; hear({ e: "logged" }); };
        if (o.one?.later()) return void setImmediate(() => { if (!over) try { now(); } catch (e) { trouble(a, e as Error); } });
        return now();
      }
      case "wait": if (a.why === "failed" && o.one && (o.one.gaveUp() || o.one.dropped())) return finish(); setTimeout(() => hear({ e: "waited" }), WAITS[a.why](a.tries)); return;
      case "epoch": return hear({ e: "epochIs", epoch: o.readEpoch() });
      case "raise": o.raiseEpoch(a.to); return hear({ e: "raised" });
      case "ask": void o.place().then((r) => { if (over) return r(); release = r; hear({ e: "go" }); }); return;
      case "release": { const r = release; release = null; r?.(); return; }
      case "stop": over = true; o.stop(); return;
    }
  }

  function link(gen: number) {
    let path = join(dir(gen), "s"), short: string | null = null;
    if (Buffer.byteLength(path) > 103) { short = join(tmpdir(), `sbk-${randomBytes(6).toString("hex")}`); try { symlinkSync(dir(gen), short); path = join(short, "s"); } catch {} }
    const c = connect(path); let open = false, text = "";
    const gone = () => { if (short) { rmSync(short, { force: true }); short = null; } };
    c.on("connect", () => { open = true; gone(); sock = c; hear({ e: "connected", ok: "yes" }); });
    // (nobody listens, or it never did: dead for good, as `began` was there before this. Anything else says nothing)
    c.on("error", (e: NodeJS.ErrnoException) => { gone(); if (!open) hear({ e: "connected", ok: e.code === "ECONNREFUSED" || e.code === "ENOENT" ? "no" : "later" }); });
    c.on("data", (b) => {
      if (sock !== c) return;
      text += b.toString("latin1");
      const l = text.split("\n"); text = l.pop()!;
      for (const x of l) if (x.startsWith("stale ")) hear({ e: "stale", epoch: Number(x.slice(6)) });
      // (of several only the newest matters)
      const st = l.filter((x) => x.startsWith("s ")).at(-1)?.split(" ");
      if (st) hear({ e: "status", taken: +st[2], first: +st[4], size: +st[5], refusals: +st[6], closed: (st[7] ?? "").includes("c") });
    });
    c.on("close", () => { if (open && sock === c) { sock = null; hear({ e: "closed" }); } });
  }
  go();
  return {
    start: () => hear({ e: "start" }),
    /** (the entry is in the log already) */
    want: (id: string) => hear({ e: "want", id }),
    /** end the agent that runs and start it again, in the middle of its turn too; false: there is none */
    end(): boolean { const gen = endable(s); if (gen === null) return false; o.append({ t: "ending", gen, why: "asked" }, true); hear({ e: "end", gen }); return true; },
    floors: (f: Floors) => hear({ e: "floors", floors: f }),
    state: () => s,
    /** it isn't to run any more, and there is nothing of it yet: false, there is */
    never(): boolean { if (over || s.wait && s.wait.a !== "wait" || s.folder !== null) return over; finish(); return true; },
    /** the host stops: nothing is told to the keeper */
    leave() { over = true; sock?.destroy(); release?.(); release = null; },
  };
}

/** What was started as a keeper and never began, and all of it: by this host itself, as it may be that program that hangs.
 *  (Where a host can't look for it, by the keeper's, if that does it in time) */
const endLate = (keeper: string, mark: string, cgroup: string | null): Promise<unknown> => process.platform === "linux" ? endMarked(`SB_KEEPER=${mark}`, cgroup)
  : new Promise((r) => { try { const c = run(keeper, ["end", `SB_KEEPER=${mark}`], { stdio: "ignore", timeout: 5000, killSignal: "SIGKILL" }); c.on("exit", r); c.on("error", r); } catch { r(null); } });

/** An agent's folder goes, file by file, and only what's known there; with anything else in it, it's put `aside` and named. */
function takeAway(dir: string, aside: string): string | null {
  let all: string[];
  try { all = readdirSync(dir); } catch (e) { if ((e as NodeJS.ErrnoException).code === "ENOENT") return null; throw e; }
  // (what says whose it is goes last)
  for (const f of all.sort((a, b) => Number(a === "about") - Number(b === "about"))) if (isAgentFile(f, join(dir, f))) unlinkSync(join(dir, f));
  try { rmdirSync(dir); return null; } catch (e) { if (!["ENOTEMPTY", "EEXIST"].includes(String((e as NodeJS.ErrnoException).code))) throw e; }
  renameSync(dir, aside);
  return aside;
}

/** The whole lines of a keeper's output from byte `from` on, before `to`, each with where it ends: about `piece` bytes of
 *  them, at least one if there is one; `more`: there may be others. */
export function readLines(dir: string, from: number, to = Infinity, piece = 4 << 20): { lines: { end: number; text: string }[]; more: boolean } {
  const at = readdirSync(dir).filter((n) => /^out\.\d+$/.test(n)).map((n) => Number(n.slice(4))).sort((a, b) => a - b), parts: Buffer[] = [];
  let pos = from, line = false;
  const enough = () => line && pos - from >= piece;
  for (let i = 0; i < at.length && !enough(); i++) {
    if (i + 1 < at.length && at[i + 1] <= pos) continue;
    if (at[i] > pos) break;
    const fd = openSync(join(dir, `out.${String(at[i]).padStart(15, "0")}`), "r");
    try { while (pos < to && !enough()) { const b = Buffer.allocUnsafe(Math.min(1 << 18, to - pos)), n = readSync(fd, b, 0, b.length, pos - at[i]); if (n <= 0) break; parts.push(b.subarray(0, n)); pos += n; line ||= b.subarray(0, n).includes(10); } } finally { closeSync(fd); }
  }
  const all = Buffer.concat(parts), out: { end: number; text: string }[] = [];
  for (let a = 0; ; ) { const b = all.indexOf(10, a); if (b < 0) return { lines: out, more: enough() }; out.push({ end: from + b + 1, text: all.toString("utf8", a, b) }); a = b + 1; }
}

/** The unit of its own a keeper gets where there is a systemd of this user: the host's service may be stopped, and what
 *  is in its cgroup with it, and the keepers aren't. */
export function scope(prefix: string): NonNullable<Options["unit"]> | undefined {
  if (process.platform !== "linux" || !process.env.XDG_RUNTIME_DIR || !existsSync(join(process.env.XDG_RUNTIME_DIR, "systemd/private")) || !Bun.which("systemd-run")) return undefined;
  const uid = process.getuid!();
  return (name, argv) => {
    const unit = `${prefix}-${name}.scope`;
    return { argv: ["systemd-run", "--user", "--scope", "--collect", "--quiet", `--unit=${unit}`, "--slice=sagebrush-agents.slice", "--", ...argv], cgroup: `/sys/fs/cgroup/user.slice/user-${uid}.slice/user@${uid}.service/sagebrush.slice/sagebrush-agents.slice/${unit}` };
  };
}

/** This start's number: one more than the last one's, on the disk itself before it's used. A file a power cut left empty
 *  or full of zeros counts as none: no keeper lives through a power cut, and one that knows a higher number says so. */
export function nextEpoch(file: string): number { const n = readEpoch(file) + 1; writeEpoch(file, n); return n; }
export const readEpoch = (file: string): number => { try { const t = readFileSync(file, "utf8"); return /^\d{1,15}\n?$/.test(t) ? Number(t) : 0; } catch { return 0; } };
export function writeEpoch(file: string, n: number) {
  const put = (path: string, how: string, text?: string) => { const fd = openSync(path, how); try { if (text) writeSync(fd, text); fsyncSync(fd); } finally { closeSync(fd); } };
  put(`${file}.tmp`, "w", `${n}\n`); renameSync(`${file}.tmp`, file); put(dirname(file), "r");
}

/** A log as lines of JSON in one file: a last line that was cut off is taken away at the start. */
export function fileLog(file: string) {
  const text = existsSync(file) ? readFileSync(file, "utf8") : ""; let whole = text.slice(0, text.lastIndexOf("\n") + 1);
  // (nor what a power cut made of the lines after the last sync)
  for (let at = 0, n; (n = whole.indexOf("\n", at)) >= 0; at = n + 1) try { JSON.parse(whole.slice(at, n)); } catch { whole = whole.slice(0, at); break; }
  if (whole !== text) writeFileSync(file, whole);
  const fd = openSync(file, "a"), entries: Entry[] = whole.split("\n").filter(Boolean).map((l) => JSON.parse(l));
  return { entries, append(e: Entry, sync: boolean) { writeSync(fd, JSON.stringify(e) + "\n"); if (sync) fsyncSync(fd); }, sync: () => fsyncSync(fd) };
}
