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
//
// The agents that run on while the host is away (its option --keepers) can't be in the host's cgroup, which ends with its
// service. Each has a unit of its own (a scope of the user's systemd), all in one slice, sagebrush-agents.slice, which has
// the limits the programs' cgroup has: agentsShare. Without a systemd of this user there's none of that: said, and an
// agent has only what's above the cgroups in this list.
import { existsSync, mkdirSync, readFileSync, readdirSync, rmdirSync, statSync, writeFileSync } from "node:fs";
import { spawn, spawnSync } from "node:child_process";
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
/** Processes and threads kept for the host, where there's a limit. */
const PIDS_KEPT = 256;
/** Set by the unit whose cgroup is the host's to divide. */
export const DELEGATED_ENV = "SB_HOST_CGROUP";

const linux = process.platform === "linux", sh = existsSync("/bin/sh") ? "/bin/sh" : null, nice = sh && process.platform !== "win32" ? Bun.which("nice") : null;

/** What may be used in the cgroup `at`: the least any cgroup above allows, else all there is; and what of it isn't the
 *  programs' (`reserve`). `programs`: how much they may take together; null: too little to divide. */
function memoryFor(at: string, root: string, total = totalmem()) {
  let max = total;
  for (let d = at; d.length > root.length; d = d.slice(0, d.lastIndexOf("/"))) max = Math.min(max, number(join(d, "memory.max")) ?? max);
  const reserve = Math.min(RESERVE_MAX, Math.max(RESERVE_MIN, Math.floor(max / 20)));
  return { reserve, programs: max >= 2 * reserve ? max - reserve : null };
}

/** A cgroup folder divided: `host` for the host itself, `programs` with one for each program in it. */
export type Division = { programs: string; memoryMax: number | null };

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
  const m = memoryFor(at, root, o.total), reserve = m.reserve;
  let memoryMax: number | null = null;
  if (m.programs !== null && put(join(programs, "memory.max"), m.programs)) memoryMax = m.programs;
  // (the host's own memory isn't taken back to make room for theirs)
  put(join(host, "memory.low"), reserve);
  const pids = number(join(at, "pids.max"));
  if (pids !== null && pids > 2 * PIDS_KEPT) put(join(programs, "pids.max"), pids - PIDS_KEPT);
  return { programs, memoryMax };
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
  if (given) log(division ? "[share] the programs this host runs have their own part of the CPU and the memory" : "[share] this host's cgroup can't be divided: its programs run with a lower priority only");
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
export function placeFor(argv: string[], env: Record<string, string | undefined> = process.env, cwd: string = process.cwd()): Place {
  const plain: Place = { argv, outOfMemory: () => false, own: false, noRoom: () => false, over() {} };
  if (!startable(argv, env, cwd)) return plain;
  let cg: string | null = null;
  if (division) {
    for (const d of ended) try { rmdirSync(d); ended.delete(d); } catch (e) { if ((e as NodeJS.ErrnoException).code === "ENOENT") ended.delete(d); }
    const d = join(division.programs, `p${++leaf}`);
    try { mkdirSync(d); cg = d; } catch {}
  }
  const wrapped = through(argv, cg);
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
const startable = (argv: string[], env: Record<string, string | undefined>, cwd: string) => !!sh && !!nice && process.platform !== "win32" && !!(argv[0].includes("/") ? existsSync(resolve(cwd, argv[0])) : Bun.which(argv[0], { PATH: env.PATH ?? "", cwd }));
/** The line of sh that takes a program's place and becomes it. */
const through = (argv: string[], cg: string | null): string[] => [sh!, "-c", '{ [ -z "$1" ] || echo $$ >"$1/cgroup.procs"; [ -z "$2" ] || echo "$2" >/proc/self/oom_score_adj; } 2>/dev/null; n=$3; shift 3; exec "$n" -n ' + NICE + ' "$@"', "sh", cg ?? "", linux ? String(oomScore()) : "", nice!, ...argv];
const oomScore = () => Math.min(1000, Math.max(OOM_FIRST, (number("/proc/self/oom_score_adj") ?? 0) + 200));

// ---- the agents that run on while the host is away
const TOP = "sagebrush", AGENTS = "-agents.slice";
/** All of theirs against all else of this user's that systemd started, the host's service too, when both want the CPU: a
 *  fifth. (A slice's name says where it is: sagebrush-agents.slice is in
 *  sagebrush.slice, which has nothing else in it) */
const AGENTS_WEIGHT = 25;
/** From this version on a scope is ended when one process in it is, for memory, unless it's told otherwise; before, it
 *  can't be told. */
const SCOPE_OOM_SINCE = 253;

export type AgentsShare = {
  /** what to start instead of a keeper's `argv`: the same in a unit of its own; and its cgroup */
  unit(name: string, argv: string[]): { argv: string[]; cgroup: string | null };
  /** the agent's program as its keeper starts it: it gives way to the host, and is ended before it, and before its keeper */
  program(argv: string[], env?: Record<string, string | undefined>, cwd?: string): string[];
  /** Of the agent in this cgroup (its folder's `about` says which), from now on: placeFor's answers. */
  place(cgroup: string | null): Omit<Place, "argv">;
  /** whether the limits are there; false: said */
  limits: Promise<boolean>;
};
/** The slice of this host's agents, with its limits; null: no systemd of this user is here to give it. `run`, `total`,
 *  `top`: tests' own. */
export function agentsShare(prefix: string, log: (s: string) => void = () => {}, o: { run?: string; total?: number; top?: string } = {}): AgentsShare | null {
  if (!linux) return null;
  const root = "/sys/fs/cgroup", top = o.top ?? TOP, name = `${top}${AGENTS}`, run = o.run ?? process.env.XDG_RUNTIME_DIR, uid = process.getuid!(), user = join(root, "user.slice", `user-${uid}.slice`, `user@${uid}.service`);
  const systemd = run && existsSync(join(run, "systemd/private")) && Bun.which("systemd-run") && Bun.which("systemctl") ? Number(/^systemd (\d+)/.exec(spawnSync("systemd-run", ["--version"], { encoding: "utf8", timeout: 5000 }).stdout ?? "")?.[1] ?? NaN) : NaN;
  if (!(systemd > 0) || !existsSync(user)) {
    log("[share] there's no systemd of this user here, so the agents have no unit of their own: they have a lower priority only, and where this host is a service, stopping it ends them");
    return null;
  }
  const env = { ...process.env, XDG_RUNTIME_DIR: run }, slice = join(user, `${top}.slice`, name), m = memoryFor(user, root, o.total);
  let pids = Infinity; for (let d = user; d.length > root.length; d = d.slice(0, d.lastIndexOf("/"))) pids = Math.min(pids, number(join(d, "pids.max")) ?? pids);
  const set = (unit: string, ...what: string[]) => new Promise<boolean>((ok) => {
    const c = spawn("systemctl", ["--user", "set-property", "--runtime", unit, ...what], { env, stdio: ["ignore", "ignore", "pipe"], timeout: 30_000 }); let said = "";
    c.stderr!.on("data", (b) => { said += b; });
    c.on("error", (e) => { log(`[share] the agents' limits: ${e.message}`); ok(false); });
    c.on("close", (code) => { if (code !== 0) log(`[share] the agents' limits couldn't be set (${said.trim() || `systemctl ended with ${code}`}): they have a lower priority only`); ok(code === 0); });
  });
  // (kept by systemd while this user's session is, also while no host runs; said again at each start, as the machine may be another size)
  const limits = Promise.all([set(name, `MemoryMax=${m.programs ?? "infinity"}`, `TasksMax=${pids < Infinity && pids > 2 * PIDS_KEPT ? pids - PIDS_KEPT : "infinity"}`), set(`${top}.slice`, `CPUWeight=${AGENTS_WEIGHT}`)]).then((r) => r.every(Boolean));

  // An agent's cgroup goes with its last process, and its count with it, before the host hears of the end. The slice's own
  // count stays, and has all of theirs: what in it is no other agent's that's known is that one's. (Two killed at the same
  // moment, one of them for memory: the first asked about has it)
  const live = new Set<{ now(): number }>(); let base = oomIn(slice) || 0, gone = 0;
  const unknown = () => { const n = oomIn(slice); if (Number.isNaN(n)) return 0; if (n < base) { base = n; gone = 0; } return n - base - gone - [...live].reduce((s, x) => s + x.now(), 0); };
  return {
    limits,
    unit(of, argv) {
      const unit = `${prefix}-${of}.scope`;
      return { argv: ["systemd-run", "--user", "--scope", "--collect", "--quiet", `--unit=${unit}`, `--slice=${name}`, ...(systemd >= SCOPE_OOM_SINCE ? ["--property=OOMPolicy=continue"] : []), "--", ...argv], cgroup: join(slice, unit) };
    },
    program: (argv, env = process.env, cwd = process.cwd()) => (startable(argv, env, cwd) ? through(argv, null) : argv),
    place(cg) {
      if (!cg) return { outOfMemory: () => false, own: false, noRoom: () => false, over() {} };
      // (one that's there already: what was before this host is no news)
      const start = oomIn(cg) || 0, refused0 = refusedIn(cg); let had = start, seen = start, over = false, atEnd = false, noRoomAtEnd = false;
      const me = { now() { const n = oomIn(cg); if (n > had) had = n; return had - start; } };
      live.add(me);
      const rose = () => { me.now(); if (Number.isNaN(oomIn(cg))) had += Math.max(0, unknown()); const up = had > seen; seen = had; return up; };
      const noRoom = () => refusedIn(cg) > refused0;
      return {
        own: true,
        outOfMemory: () => (over ? atEnd : rose()),
        noRoom: () => (over ? noRoomAtEnd : noRoom()),
        over() { if (over) return; atEnd = rose(); noRoomAtEnd = noRoom(); over = true; live.delete(me); gone += me.now(); },
      };
    },
  };
}

/** The cgroups there are for programs now (tests). */
export const placesNow = () => (division ? readdirSync(division.programs).filter((n) => /^p\d+$/.test(n)) : []);

/** What to say of a program that was ended for memory. */
export const noMemory = (what: string) => `This host ran out of memory, so ${what} was stopped.`;

/** The system's errors for a machine that has no room for another process just now: it does later. */
const BUSY = /\b(EAGAIN|ENOMEM|EMFILE|ENFILE|ETXTBSY)\b|resource temporarily unavailable|cannot allocate memory|too many open files|text file busy/i;
export const isBusy = (e: unknown) => BUSY.test(`${(e as NodeJS.ErrnoException)?.code ?? ""} ${(e as Error)?.message ?? e}`);
/** How long a program that can't start for that is tried again before it's an error, and how long from one try to the next. */
export const BUSY_FOR_MS = 15 * 60_000;
/** How long a program that takes no more input may take to be gone, before that alone is what is said of it. */
export const GONE_MS = 5000;
export const busyWait = (tries: number) => Math.min(5000, 200 * 2 ** tries);
