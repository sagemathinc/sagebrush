// The host's share of the machine, and what the programs it runs get (the agents and the commands they run, terminals,
// notebooks, sensors): however busy or full they make it, the host goes on answering. Nobody sets any of it, and where
// a part of it isn't allowed, or isn't there, the program simply runs without that part. A program starts through a
// line of sh that takes its place and then becomes it (the same process id), so nothing it does runs before it has it:
//   - less of the CPU than the host when both want it (nice);
//   - on Linux, ended before the host is when the memory is full (oom_score_adj), and never the host for it;
//   - on Linux, in the host's own service (release/service.ts: its unit gives it its cgroup, Delegate=yes), a cgroup of
//     its own. The host has one too, with nearly all the CPU when it wants it; the programs' together may take all the
//     memory but a reserve, so what they take too much of ends one of them, never the host. Each has the same share as
//     any other, so one that starts a hundred processes leaves the next one its half.
// A program that was ended because the memory was full can be told from one that stopped by itself (Place.outOfMemory).
import { existsSync, mkdirSync, readFileSync, readdirSync, rmdirSync, statSync, writeFileSync } from "node:fs";
import { totalmem } from "node:os";
import { join, resolve } from "node:path";

const read = (f: string) => { try { return readFileSync(f, "utf8").trim(); } catch { return null; } };
/** Written if it may be; whether it was. */
const put = (f: string, s: string | number) => { try { writeFileSync(f, String(s)); return true; } catch { return false; } };
const number = (f: string) => { const s = read(f); return s !== null && /^-?\d+$/.test(s) ? Number(s) : null; };

/** How much nicer than the host its programs are; how much sooner than any other of the person's they're ended when the memory is full. */
const NICE = 5, OOM_FIRST = 500;
const HOST_WEIGHT = 10_000, PROGRAMS_WEIGHT = 100;
/** Memory the programs together may not take: a twentieth of what there is, but at least and at most this much. With
 *  less than twice the least there's no such limit: what was left would run no agent. */
const RESERVE_MIN = 256 << 20, RESERVE_MAX = 2 ** 31;
/** Processes and threads kept for the host, where there's a limit on them, its own or one above it (the account's, say): an
 *  eighth of it, but at least and at most this many, and never more than half of what others leave: agents that run, and a
 *  person who wants to end something, need some too. With less than twice the least nothing is kept. The host's own program
 *  ends itself at once when it's refused a thread, and with it every turn. */
const PIDS_KEPT = 256, PIDS_KEPT_MAX = 1024;
/** How often what else runs under the same limit is looked at. */
const PIDS_LOOK_MS = 3000;
/** With fewer than this left for the programs, no more is started that can wait. */
const PIDS_LOW = 32;
/** Set by the unit whose cgroup is the host's to divide. */
export const DELEGATED_ENV = "SB_HOST_CGROUP";

const linux = process.platform === "linux", sh = existsSync("/bin/sh") ? "/bin/sh" : null, nice = sh && process.platform !== "win32" ? Bun.which("nice") : null;

/** A cgroup folder divided: `host` for the host itself, `programs` with one for each program in it. */
export type Division = { programs: string; memoryMax: number | null; /** looks again how many processes and threads the programs may have */ look(): void };

/** Is process `pid` what looks after a new version's start: the shell that runs <dir>/bin/start (release/starter.ts), or
 *  something it started? null: it's gone. */
function watcher(pid: string, seen = 0): boolean | null {
  const line = read(`/proc/${pid}/cmdline`), stat = read(`/proc/${pid}/stat`);
  if (line === null || stat === null) return null;
  const script = line.split("\0")[1] ?? "";
  if (/\/bin\/start$/.test(script) && /^#!\/bin\/sh\n# sagebrush-host start: /.test(headOf(script))) return true;
  const parent = /^\d+ \(.*\) \S (\d+) /s.exec(stat)?.[1];
  return !!parent && seen < 2 && watcher(parent, seen + 1) === true;
}
const headOf = (f: string) => { try { return statSync(f).size < 1 << 16 ? readFileSync(f, "utf8") : ""; } catch { return ""; } };
/** This process, and what looks after its start, from the cgroup `at` into `host`, a part of it: a cgroup that's divided may
 *  hold none itself. false: something else is in it, or comes; then all are where they were. */
function moveIn(at: string, host: string, pid: number): boolean {
  const others = () => (read(join(at, "cgroup.procs")) ?? "").split("\n").filter((p) => p && p !== String(pid)), to = join(host, "cgroup.procs");
  const strange = (ps: string[]) => ps.some((p) => watcher(p) === false);
  if (!(read(join(at, "cgroup.procs")) ?? "").split("\n").includes(String(pid)) || strange(others())) return false;
  mkdirSync(host, { recursive: true });
  if (!put(to, pid)) return false;
  // (it starts a program every second, which is where it is: so again, until none is left)
  for (let i = 0; i < 50; i++) {
    const left = others();
    if (!left.length) return true;
    if (strange(left)) break;
    for (const p of left) put(to, p);
    if (i > 2) Bun.sleepSync(5);
  }
  for (const p of (read(to) ?? "").split("\n").filter(Boolean)) put(join(at, "cgroup.procs"), p);
  return false;
}

/** How many processes and threads the programs may have together now: the least that `at` or any cgroup above it leaves,
 *  less what else runs under the same limit and what is kept for the host. null: there's no limit. */
function pidsFor(at: string, programs: string, root: string): number | null {
  const theirs = number(join(programs, "pids.current")) ?? 0;
  let max: number | null = null;
  for (let d = at; d.length > root.length; d = d.slice(0, d.lastIndexOf("/"))) {
    const m = number(join(d, "pids.max"));
    if (m === null || m <= 2 * PIDS_KEPT) continue;
    // (half of what's left for the programs and the host together, not of what's free just now: that would shrink with each look)
    const beside = Math.max(0, (number(join(d, "pids.current")) ?? theirs) - theirs), left = Math.max(0, m - beside), kept = Math.min(PIDS_KEPT_MAX, Math.max(PIDS_KEPT, Math.floor(m / 8)), Math.floor(left / 2));
    max = Math.min(max ?? Infinity, left - kept);
  }
  return max;
}

/** Divide the cgroup `at` (this process's own, given to it to divide) into the host's part and the programs'. null: it
 *  can't be, and everything stays where it is. `root`: the file system's top; tests give a folder of files. */
export function divide(at: string, o: { root?: string; pid?: number; total?: number } = {}): Division | null {
  const root = o.root ?? "/sys/fs/cgroup", pid = o.pid ?? process.pid, host = join(at, "host"), programs = join(at, "programs");
  const has = (read(join(at, "cgroup.controllers")) ?? "").split(" "), want = ["cpu", "memory", "pids"].filter((c) => has.includes(c));
  try {
    // (only when nothing else is in it but what looks after this start: another program's cgroup is never rearranged)
    if (!moveIn(at, host, pid)) return null;
    // (each by itself: one that's refused doesn't take the others with it)
    for (const c of want) put(join(at, "cgroup.subtree_control"), `+${c}`);
    mkdirSync(programs, { recursive: true });
    for (const c of want) put(join(programs, "cgroup.subtree_control"), `+${c}`);
  } catch { return null; }
  put(join(host, "cpu.weight"), HOST_WEIGHT);
  put(join(programs, "cpu.weight"), PROGRAMS_WEIGHT);
  // (the least any cgroup above allows, else all there is)
  let max = o.total ?? totalmem();
  for (let d = at; d.length > root.length; d = d.slice(0, d.lastIndexOf("/"))) max = Math.min(max, number(join(d, "memory.max")) ?? max);
  const reserve = Math.min(RESERVE_MAX, Math.max(RESERVE_MIN, Math.floor(max / 20)));
  let memoryMax: number | null = null;
  if (max >= 2 * reserve && put(join(programs, "memory.max"), max - reserve)) memoryMax = max - reserve;
  // (the host's own memory isn't taken back to make room for theirs)
  put(join(host, "memory.low"), reserve);
  let pids: number | null = null;
  const look = () => { const n = pidsFor(at, programs, root); if (n !== pids && put(join(programs, "pids.max"), n ?? "max")) pids = n; };
  look();
  return { programs, memoryMax, look };
}

let division: Division | null = null, leaf = 0;
const ended = new Set<string>();

/** The host's own share, as it starts. */
export function protectHost(log: (s: string) => void = () => {}) {
  if (!linux) return;
  // (as low as this user may: 0 needs the right to go below what the service manager gave it)
  for (const v of [0, 100, 150]) { const now = number("/proc/self/oom_score_adj"); if (now === null || now <= v || put("/proc/self/oom_score_adj", v)) break; }
  const given = process.env[DELEGATED_ENV], own = /^0::(\/.*)$/m.exec(read("/proc/self/cgroup") ?? "")?.[1];
  // (its programs don't get it: a host started from one of them has no cgroup of its own)
  delete process.env[DELEGATED_ENV];
  if (given && own && own !== "/" && !own.includes("..")) division = divide(join("/sys/fs/cgroup", own));
  if (division) setInterval(division.look, PIDS_LOOK_MS).unref();
  if (given) log(division ? "[share] the programs Sagebrush runs have their own part of the CPU and the memory" : "[share] this computer's cgroup can't be divided: its programs run with a lower priority only");
}

/** Is there memory kept for the host that no program it runs can take? Then more of them may run at once. */
export const roomKept = () => division !== null && division.memoryMax !== null;

/** Why nothing more is started now that can wait: the programs have all the processes and threads they may. null: there's room.
 *  (`d`: tests) */
export function tooMany(d: Division | null = division): string | null {
  const max = d && number(join(d.programs, "pids.max")), n = d && number(join(d.programs, "pids.current"));
  if (max === null || n === null || max - n >= PIDS_LOW) return null;
  return `this computer allows this account no more processes and threads just now (what runs here has ${n}, with room for ${Math.max(0, max - n)} more): end something first`;
}

/** How many processes and threads there are of how many there may be, where the least is left (this program's own limit, or one
 *  above it), and how often one was refused for it. null: no limit, or not known here. */
export function crowd(own = join("/sys/fs/cgroup", /^0::(\/.*)$/m.exec(read("/proc/self/cgroup") ?? "")?.[1] ?? ""), root = "/sys/fs/cgroup"): { n: number; max: number; refused: number } | null {
  let least: { n: number; max: number; refused: number } | null = null;
  for (let d = own; d.length > root.length; d = d.slice(0, d.lastIndexOf("/"))) {
    const max = number(join(d, "pids.max")), n = number(join(d, "pids.current"));
    if (max !== null && n !== null && (!least || max - n < least.max - least.n)) least = { n, max, refused: Number(/^max (\d+)$/m.exec(read(join(d, "pids.events")) ?? "")?.[1]) || 0 };
  }
  return least;
}

/** How many processes were ended for memory: in a program's own cgroup, or on the whole machine. */
const oomIn = (cg: string | null) => Number(/^oom_kill (\d+)$/m.exec(read(cg ? join(cg, "memory.events") : "/proc/vmstat") ?? "")?.[1] ?? NaN);
/** How many processes and threads were refused for a limit on them: a kernel counts one in the cgroup that asked, or in
 *  the one whose limit it was. */
const refusedIn = (cg: string | null) => (cg ? [join(cg, "pids.events"), join(cg, "..", "pids.events")].reduce((n, f) => n + (Number(/^max (\d+)$/m.exec(read(f) ?? "")?.[1]) || 0), 0) : 0);
// (the whole machine's count says nothing of whose it was: only a rise of the last few seconds is taken as this one's)
const RECENT_MS = 5000;
let samples: { at: number; n: number }[] = [], sampling: ReturnType<typeof setInterval> | undefined, places = 0;
const sample = () => { samples.push({ at: Date.now(), n: oomIn(null) }); samples = samples.slice(-3); };

export type Place = {
  /** what to start instead of `argv`: the program, in its place */
  argv: string[];
  /** Was something in it ended for memory since this was last asked (once it's over: before its end)? Asked only when a
   *  program or a command was killed (SIGKILL, 137), which alone doesn't say why. */
  outOfMemory(): boolean;
  /** whether what outOfMemory() counts is this program's own (its cgroup's), not the whole machine's */
  own: boolean;
  /** Was it refused another process or thread, since it started, for a limit on how many there may be? */
  noRoom(): boolean;
  /** its program is over */
  over(): void;
};

/** A place for a program about to start. `env`: the program's (its PATH is where the program is looked for); `cwd`: the
 *  folder it starts in (a path that isn't whole is from there). A program
 *  that isn't there is given back as it is, so that starting it fails as it always did. */
export function placeFor(argv: string[], env: Record<string, string | undefined> = process.env, cwd: string = process.cwd(), /** a person's own shell */ persons = false): Place {
  const plain: Place = { argv, outOfMemory: () => false, own: false, noRoom: () => false, over() {} };
  if (!sh || !nice || process.platform === "win32" || !(argv[0].includes("/") ? existsSync(resolve(cwd, argv[0])) : Bun.which(argv[0], { PATH: env.PATH ?? "", cwd }))) return plain;
  let cg: string | null = null;
  if (division) {
    for (const d of ended) try { rmdirSync(d); ended.delete(d); } catch (e) { if ((e as NodeJS.ErrnoException).code === "ENOENT") ended.delete(d); }
    const d = join(division.programs, `p${++leaf}`);
    try { mkdirSync(d); cg = d; } catch {}
  }
  // (a person's own shell: beside the programs, under the same limits as they are together, and otherwise as it always was)
  if (persons && !cg) return plain;
  if (persons) return { ...plain, argv: [sh, "-c", '{ echo $$ >"$1/cgroup.procs"; } 2>/dev/null; shift; exec "$@"', "sh", cg!, ...argv], own: true, over() { if (cg) { try { rmdirSync(cg); } catch { ended.add(cg); } cg = null; } } };
  const wrapped = [sh, "-c", '{ [ -z "$1" ] || echo $$ >"$1/cgroup.procs"; [ -z "$2" ] || echo "$2" >/proc/self/oom_score_adj; } 2>/dev/null; n=$3; shift 3; exec "$n" -n ' + NICE + ' "$@"', "sh", cg ?? "", linux ? String(oomScore()) : "", nice, ...argv];
  if (!linux) return { ...plain, argv: wrapped };
  let seen = oomIn(cg), over = false, atEnd = false, noRoomAtEnd = false;
  const refused0 = refusedIn(cg), noRoom = () => refusedIn(cg) > refused0;
  if (!cg && ++places === 1) { sample(); sampling = setInterval(sample, RECENT_MS); sampling.unref?.(); }
  const rose = () => { const n = oomIn(cg), up = n > (cg ? seen : (samples[0]?.n ?? n)); seen = n; return up; };
  return {
    argv: wrapped,
    outOfMemory: () => (over ? atEnd : rose()),
    own: !!cg,
    noRoom: () => (over ? noRoomAtEnd : noRoom()),
    over() {
      if (over) return;
      atEnd = rose(); noRoomAtEnd = noRoom(); over = true;
      // (what it left running keeps it there: it's removed once that has ended too)
      if (cg) { try { rmdirSync(cg); } catch { ended.add(cg); } }
      else if (--places === 0) { clearInterval(sampling); samples = []; }
    },
  };
}
const oomScore = () => Math.min(1000, Math.max(OOM_FIRST, (number("/proc/self/oom_score_adj") ?? 0) + 200));

/** The cgroups there are for programs now (tests). */
export const placesNow = () => (division ? readdirSync(division.programs).filter((n) => /^p\d+$/.test(n)) : []);

/** What to say of a program that was ended for memory. */
export const noMemory = (what: string) => `The computer ran out of memory, so ${what} was stopped.`;

/** The system's errors for a machine that has no room for another process just now: it does later. */
const BUSY = /\b(EAGAIN|ENOMEM|EMFILE|ENFILE|ETXTBSY)\b|resource temporarily unavailable|cannot allocate memory|too many open files|text file busy/i;
export const isBusy = (e: unknown) => BUSY.test(`${(e as NodeJS.ErrnoException)?.code ?? ""} ${(e as Error)?.message ?? e}`);
/** How long a program that can't start for that is tried again before it's an error, and how long from one try to the next. */
export const BUSY_FOR_MS = 15 * 60_000;
/** How long a program that takes no more input may take to be gone, before that alone is what is said of it. */
export const GONE_MS = 5000;
export const busyWait = (tries: number) => Math.min(5000, 200 * 2 ** tries);
