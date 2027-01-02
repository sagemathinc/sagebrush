// What this host's agents run now (Claude Code, Codex, an open model's command, a scheduled script, and every command
// under them), on disk, so that a host that was killed outright ends what it left at its next start: an agent left
// running still writes the conversation's session, and what its commands do nobody sees. The list is looked over every
// second or so, so a command is known also when what started it is gone by then. What had left its agent before the host
// was killed (a server started to stay) isn't in it, and stays.
// And what the person's Stop ends beside the turn: the commands it began (holdCommands).
// A process is known by its id and when it started, so no other program that was given the same id is ever ended.
import { spawnSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { mkdirSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { inOwnRoom } from "../state-file.ts";
import { join } from "node:path";
import { startedAt, statOf } from "../kernels/started.ts";

type Run = { pid: number; started: string };
/** `by`: the host process they belong to. */
type Kept = { by: Run; runs: Run[] };
const isRun = (x: any): x is Run => Number.isSafeInteger(x?.pid) && x.pid > 1 && typeof x.started === "string" && !!x.started;

/** Whether the host that wrote a list still runs; while a process has its number, a host whose start isn't known, in the
 *  list or now, counts as running. */
function runsStill(by: any): boolean {
  if (!Number.isSafeInteger(by?.pid) || by.pid <= 1) return false;
  const at = startedAt(by.pid);
  if (at !== null) return !by.started || at === by.started;
  if (process.platform === "linux") return false; // (it has ended: one that only waits to be collected too)
  try { process.kill(by.pid, 0); return true; } catch (e) { return (e as NodeJS.ErrnoException).code === "EPERM"; }
}

/** Every process now (none that has ended and only waits to be collected), with what's right under each, which lead a
 *  session, and which this system tells nothing about. Throws if the list can't be read, or not all of it. */
/** halted: those that are stopped already */
export type Table = { started: Map<number, string>; under: Map<number, number[]>; leads: Set<number>; kept: number[]; halted: Set<number> };
export function table(): Table {
  const started = new Map<number, string>(), under = new Map<number, number[]>(), leads = new Set<number>(), kept: number[] = [], halted = new Set<number>();
  const add = (pid: number, parent: number, at: string, leader: boolean) => { started.set(pid, at); if (leader) leads.add(pid); const u = under.get(parent); if (u) u.push(pid); else under.set(parent, [pid]); };
  if (process.platform === "linux") {
    for (const n of readdirSync("/proc")) if (/^\d+$/.test(n)) { const s = statOf(Number(n), true); if (s === "kept") kept.push(Number(n)); else if (s) { add(Number(n), s.parent, s.started, s.session === Number(n)); if (s.halted) halted.add(Number(n)); } }
  } else {
    const r = spawnSync("ps", ["-A", "-o", "pid=,ppid=,stat=,lstart="], { encoding: "utf8", env: { PATH: "/usr/bin:/bin", LC_ALL: "C" }, timeout: 10_000, maxBuffer: 16 << 20 });
    if (r.status !== 0) throw r.error ?? new Error("the list of processes couldn't be read");
    // (its state says it with an "s")
    for (const l of (r.stdout ?? "").split("\n")) { const m = /^\s*(\d+)\s+(\d+)\s+(\S+)\s+(\S.*?)\s*$/.exec(l); if (m && !m[3].startsWith("Z") && Number(m[1]) !== r.pid) { add(Number(m[1]), Number(m[2]), m[4], m[3].slice(1).includes("s")); if (/^[Tt]/.test(m[3])) halted.add(Number(m[1])); } }
  }
  return { started, under, leads, kept, halted };
}
/** `pid` and every process under it. `within`: but for what leads a session of its own there, and what's under that. */
export function family(t: Table, pid: number, within = false): Set<number> {
  const all = new Set([pid]);
  for (const p of all) for (const u of t.under.get(p) ?? []) if (!within || !t.leads.has(u)) all.add(u);
  return all;
}

/** To end all that `find` finds. `hold`: stops them, till nothing new is found, so one that's starting another can't slip
 *  through. `end`: holds what's new since and ends them, also when the list can't be read by then (which it throws after);
 *  whether each could be ended, by process. */
function ending(find: (t: Table) => Set<number>) {
  const all = new Map<number, string>(), sig = (p: number, s: NodeJS.Signals) => { try { process.kill(p, s); return true; } catch (e) { return (e as NodeJS.ErrnoException).code === "ESRCH"; } };
  let now: Table | undefined;
  const hold = () => {
    for (let i = 0; i < 20; i++) {
      const t = now = table(), more = [...find(t)].filter((p) => !all.has(p));
      if (!more.length) break;
      for (const p of more) { all.set(p, t.started.get(p)!); sig(p, "SIGSTOP"); }
    }
  };
  const end = () => {
    let ended: boolean[] = [];
    try { hold(); } finally {
      // (what's under one before it: were it gone while those are still held, the system would send a hangup to all of its
      //  process group, others' programs in it too)
      // (one may have been ended by its program meanwhile, and its id given to another)
      ended = [...all].reverse().map(([p, at]) => (now?.started.get(p) ?? at) !== at || sig(p, "SIGKILL"));
      all.clear();
    }
    return ended;
  };
  return { hold, end };
}
/** All that `find` finds ends now; whether each could be ended. */
export const endAll = (find: (t: Table) => Set<number>) => ending(find).end();

/** The commands an agent's program runs: what's under it in a session of its own. Claude Code and Codex both give each
 *  command one, and neither ends it when its turn is stopped; their helpers have none. By process, when it started
 *  ("": it ran, and nothing more was told); the program itself is in it too, as the one they're looked for under. */
export type Commands = Map<number, string>;
/** Those of the program `pid`, but for `but` and what's under those. */
function commandsIn(t: Table, pid: number, but?: Commands): Commands {
  const out: Commands = new Map(), all = new Set([pid]);
  for (const p of all) for (const u of t.under.get(p) ?? []) {
    const at = t.started.get(u)!, was = but?.get(u);
    // (one that nothing was told about may be an earlier turn's command, or a later process with its number: it goes on.
    //  A helper is no command, and what it began since is looked at)
    if (was === at || (was === "" && t.leads.has(u))) continue;
    if (t.leads.has(u)) out.set(u, at); else all.add(u);
  }
  return out;
}
/** A program that was just started, and runs nothing yet. */
export const programNow = (pid: number): Commands => new Map([[pid, startedAt(pid) ?? ""]]);
/** What it runs as a turn begins: an earlier turn's, which it left running (a server, say). null: that can't be told now. */
export const commandsNow = (pid: number): Commands | null => {
  try {
    const t = table(), all = commandsIn(t, pid);
    // (and what's under one that nothing is told about: whose that is can't be told either)
    for (const p of t.kept) { for (const [c, at] of commandsIn(t, p)) all.set(c, at); all.set(p, ""); }
    return all.set(pid, t.started.get(pid) ?? "");
  } catch { return null; }
};
/** The person stopped that turn: the commands it began are held at once, with what's under them, and ended by what this
 *  gives (called again, it ends what's new since). What `before` lists goes on, and all that runs when that isn't known;
 *  so does what was started to stay: in a session of its own below a command, or no longer under the program. */
export function holdCommands(pid: number, before: Commands | null): () => void {
  if (!before) return () => {};
  // (the program as it was then, or is now: never one that has its number later)
  const own = before.get(pid) || startedAt(pid), of = (t: Table) => (own && t.started.get(pid) === own ? [...commandsIn(t, pid, before).keys()] : []);
  const them = ending((t) => new Set(of(t).flatMap((c) => [...family(t, c, true)])));
  // (whatever goes wrong here, the turn ends)
  const safely = (f: () => unknown) => { try { f(); } catch {} };
  safely(them.hold);
  return () => safely(them.end);
}

/** How often the list is looked over while anything runs: at least this long between, and never more than a fiftieth of
 *  the time (a computer with very many processes). */
const LOOK_MS = 1000, LOOK_SHARE = 50;
const LIST = /^(\d{1,10})-[0-9a-f]{8}\.json(\.part)?$/;

/** Keeps this host's list in the folder `dir`, a file for each host process, so none writes over another's. `endLeft`:
 *  what a killed host left there is ended (once, before anything runs). `onProcess`: a program of its own started, or
 *  ended. */
export function runningPrograms(dir: string, log: (s: string) => void = () => {}) {
  const me: Run = { pid: process.pid, started: startedAt(process.pid) ?? "" }, file = join(dir, `${me.pid}-${randomBytes(4).toString("hex")}.json`);
  const runs = new Map<number, string>();
  // (what the last look found under each: written again with whatever starts or ends before the next one)
  let found = new Map<number, Map<number, string>>();
  let written = "", said = "", timer: ReturnType<typeof setTimeout> | undefined;
  /** The list as it is now, written if it's another than the last one that was (one that couldn't be is tried again at
   *  the next look; not flushed to the disk: what a power cut loses, it ended too). */
  const save = (t?: Table) => {
    if (t) { found = new Map(); for (const [pid, at] of runs) if (t.started.get(pid) === at) found.set(pid, new Map([...family(t, pid)].map((p) => [p, t.started.get(p)!]))); }
    const all = new Map<number, string>();
    for (const [pid, at] of runs) { for (const [p, s] of found.get(pid) ?? []) all.set(p, s); all.set(pid, at); }
    me.started ||= startedAt(me.pid) ?? "";
    const text = JSON.stringify({ by: me, runs: [...all].map(([pid, started]) => ({ pid, started })) } satisfies Kept);
    if (text === written) return;
    try {
      inOwnRoom(dir, () => mkdirSync(dir, { recursive: true, mode: 0o700 }));
      if (runs.size) { inOwnRoom(file, () => writeFileSync(`${file}.part`, text, { mode: 0o600 }), Buffer.byteLength(text)); renameSync(`${file}.part`, file); } else rmSync(file, { force: true });
      written = text; said = "";
    } catch (e) { const why = (e as Error).message; if (why !== said) log(`[agents] the list of running programs wasn't written, and is tried again: ${why}`); said = why; }
  };
  const look = () => {
    timer = undefined;
    const from = performance.now();
    try { save(runs.size ? table() : undefined); } catch (e) { log(`[agents] the running programs weren't looked over: ${(e as Error).message}`); }
    if (runs.size || said) again(Math.max(LOOK_MS, (performance.now() - from) * LOOK_SHARE));
  };
  const again = (ms: number) => { timer ??= setTimeout(look, ms); (timer as { unref?: () => void }).unref?.(); };

  /** What `kept` lists that still runs, and what's under it: never this host itself, nor what it has started (an agent
   *  that was left may be what started it). */
  const left = (kept: Kept, t: Table) => {
    const mine = family(t, process.pid), out = new Set<number>();
    for (const r of kept.runs) if (isRun(r) && t.started.get(r.pid) === r.started) for (const p of family(t, r.pid)) if (!mine.has(p)) out.add(p);
    return out;
  };
  return {
    /** false: one that it left may still run. */
    endLeft(): boolean {
      let names: string[], all = true;
      try { names = readdirSync(dir); } catch (e) { if ((e as NodeJS.ErrnoException).code !== "ENOENT") log(`[agents] what a killed Sagebrush left running couldn't be looked up: ${(e as Error).message}`); return (e as NodeJS.ErrnoException).code === "ENOENT"; }
      for (const n of names) {
        const m = LIST.exec(n), f = join(dir, n);
        if (!m) continue;
        if (m[2]) { if (startedAt(Number(m[1])) === null) try { rmSync(f, { force: true }); } catch {} continue; }
        let text: string, k: Kept;
        // (one that can't be read is left for the next start)
        try { text = readFileSync(f, "utf8"); } catch (e) { log(`[agents] a list of what Sagebrush left running couldn't be read; it's kept: ${(e as Error).message}`); all = false; continue; }
        try { k = JSON.parse(text); if (!Array.isArray(k?.runs)) throw 0; } catch { log("[agents] a list of what Sagebrush left running wasn't one; it's removed"); all = false; try { rmSync(f, { force: true }); } catch {} continue; }
        // (another host running on this folder: they're its own)
        if (runsStill(k.by)) continue;
        try {
          const ended = ending((t) => left(k, t)).end();
          if (ended.length) log(`[agents] ended ${ended.length} process${ended.length === 1 ? "" : "es"} left from before Sagebrush was killed`);
          if (ended.every(Boolean)) rmSync(f, { force: true }); else { all = false; log("[agents] …but not all of them could be; tried again at the next start"); }
        } catch (e) { log(`[agents] what a killed Sagebrush left running couldn't be ended; tried again at the next start: ${(e as Error).message}`); all = false; }
      }
      return all;
    },
    /** Each process known to be an agent's, a job's or a script's, or to have been under one, by when it started. */
    known(): Map<number, string> {
      const all = new Map(runs);
      for (const l of found.values()) for (const [p, at] of l) all.set(p, at);
      return all;
    },
    onProcess(pid: number | undefined, on: boolean) {
      if (!pid) return;
      found.delete(pid);
      if (on) { const at = startedAt(pid); if (!at) return; runs.set(pid, at); } else if (!runs.delete(pid)) return;
      save(); again(on ? LOOK_MS / 4 : LOOK_MS);
    },
  };
}
