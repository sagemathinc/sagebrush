// Jobs: a command an agent starts that goes on after its turn (a long build, a test run, a dev server). The host runs it,
// not the agent's program, so it goes on over the turn's end, the person's Stop, and a change of model, thinking level or
// sign-in; and the host tells the agent when it ends, instead of the agent looking again and again.
//   - A job belongs to one conversation, and is started by its agent only where that runs commands without asking, in the
//     agent's own folder, with the agents' environment (no host secret). At most MAX_AT_ONCE at once in a conversation.
//     Nothing here limits how long one runs: the person and the agent see it (since when, its last line), and either ends it.
//   - Its end wakes the agent once (watches.ts wakeSaved: held, paused and counted as every wake), with how it ended and
//     its last lines, quoted: they're what a program printed, not instructions. An end the agent asked for isn't told.
//     One that has printed nothing for QUIET_MS is said once, too.
//   - What it prints goes to a file of its own, <host>/jobs/<id>.log: the first HEAD bytes and the last TAIL ones, in their
//     order, with a line between them that says how much was left out.
//   - It leads a process group of its own. Ending it ends the whole group (asked first, then made to; what left the group,
//     by `set -m` or setsid, goes on), and only a group
//     whose number this host was given as it started it, while its leader is known to be the same process.
//   - It ends with its conversation, and as the host stops. A host that was killed leaves it to the next start, which ends
//     what's still running of it (agents/left.ts). It never runs again by itself: the next start tells the agent that a
//     restart ended it, with its last lines.
// Kept in <host>/jobs/jobs.json (a versioned state file): a job is on disk before its command begins.
import { type ChildProcess, spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { closeSync, fstatSync, ftruncateSync, openSync, readSync, rmSync, writeSync } from "node:fs";
import { join } from "node:path";
import { startedAt } from "../kernels/started.ts";
import { INVISIBLE_SRC, quote } from "../checks/checks.ts";
import { placeFor, tooMany } from "../share.ts";
import { filesIn, openFolder, readState, type StateFormat, writeState } from "../state-file.ts";

const MIN = 60_000, HOUR = 60 * MIN, DAY = 24 * HOUR;
export const MAX_AT_ONCE = 4;
const MAX_COMMAND = 32_000, MAX_TITLE = 120, KEEP_ENDED = 20, KEEP_MS = 7 * DAY, LAST_LINES = 15, LINE = 300;
const LIMITS = { head: 256 << 10, tail: 1 << 20, quietMs: 3 * HOUR, graceMs: 5_000, tickMs: MIN, /** read from one job in a second, at most */ perSecond: 16 << 20 };

export type Job = {
  id: string; chat: string; command: string; title: string; started: number;
  state: "running" | "ended";
  ended?: number;
  /** how it ended: its exit code, or the signal; or that this host ended it, and for whom */
  exit?: number | string;
  by?: "agent" | "person" | "restart" | "start";
  why?: string;
  /** its last line, as it ended */
  last?: string;
  /** the agent was told of its end (or needn't be) */
  told?: true;
  /** …that it's been quiet for long */
  quiet?: true;
};
type State = { jobs: Job[] };
const isObj = (x: unknown): x is Record<string, any> => !!x && typeof x === "object" && !Array.isArray(x);
export const JOBS_STATE: StateFormat<State> = {
  name: "jobs", version: 1, initial: () => ({ jobs: [] }),
  check: (d: any) => {
    if (!isObj(d) || !Array.isArray(d.jobs) || !d.jobs.every((j: any) => isObj(j) && /^j[0-9a-f]{8}$/.test(j.id) && typeof j.chat === "string" && typeof j.command === "string" && typeof j.title === "string" && Number.isFinite(j.started) && (j.state === "running" || j.state === "ended"))) throw new Error("jobs aren't a list of jobs");
    return { jobs: d.jobs };
  },
};

export type JobsOptions = {
  dir: string;
  /** the folder a conversation's agent works in, or why it may start no job there now */
  where: (chat: string) => { cwd: string } | { why: string };
  env: () => Record<string, string | undefined>;
  /** told to its agent (watches.ts wakeSaved): false, it couldn't be saved, and it's told later */
  tell: (chat: string, line: string, key: string) => boolean;
  /** its agent has seen that itself: what waits under these keys isn't told any more */
  shown?: (chat: string, keys: string[]) => void;
  onProcess?: (pid: number | undefined, on: boolean) => void;
  /** something changed that the person's lists show */
  changed?: () => void;
  log?: (s: string) => void;
  now?: () => number;
  limits?: Partial<typeof LIMITS>;
};
/** What the person's lists show of one. */
export type JobView = { id: string; conversation: string; title: string; command: string; started: number; last: string; heard: number; quiet: boolean };
export type Jobs = ReturnType<typeof openJobs>;

/** how many characters of its output an agent is shown at once (a tool's answer has room for this and what's said of it) */
const SHOWN = 48_000;
const oneLine = (s: string, n = LINE) => {
  // (colours and cursor moves say nothing here)
  const t = s.replace(/\x1b\[[0-?]*[ -/]*[@-~]|\x1b\][^\x07\x1b]*(?:\x07|\x1b\\)/g, "").replace(new RegExp(`[\\p{Cc}\\p{Zl}\\p{Zp}]|[${INVISIBLE_SRC}]`, "gu"), " ").trim();
  return t.length > n ? `${t.slice(0, n - 1)}…` : t;
};
/** The last lines of what was printed that say something; a progress line written over itself counts as it is now. */
const lastLines = (text: string, n: number) => text.split("\n").map((l) => oneLine(l.split("\r").filter((x) => x.trim()).at(-1) ?? "")).filter(Boolean).slice(-n);
const lasted = (ms: number) => { const m = Math.round(ms / MIN); return ms < 2 * MIN ? `${Math.max(1, Math.round(ms / 1000))} s` : m < 120 ? `${m} min` : `${(m / 60).toFixed(1).replace(/\.0$/, "")} hours`; };
const size = (n: number) => (n < 1024 ? `${n} bytes` : n < 1 << 20 ? `${Math.round(n / 1024)} KB` : `${(n / (1 << 20)).toFixed(1)} MB`);

export function openJobs(o: JobsOptions) {
  const L = { ...LIMITS, ...o.limits }, now = o.now ?? Date.now, log = o.log ?? (() => {});
  openFolder(o.dir, log);
  const file = join(o.dir, "jobs.json"), out = (id: string) => join(o.dir, `${id}.log`);
  let st = readState(file, JOBS_STATE), stopped = false, /** how a job ended is known here and not on disk yet */ owed = false;
  type Live = { p: ChildProcess; pid: number; at: string | null; fd: number; size: number; total: number; cut: number; tail: string; heard: number; asked?: Job["by"]; /** its leader has ended */ gone?: true; over: boolean; place: ReturnType<typeof placeFor>; kill?: ReturnType<typeof setTimeout>; second: number; read: number };
  const live = new Map<string, Live>();
  const changed = () => { try { o.changed?.(); } catch {} };
  /** (on disk first; memory follows what was written) */
  const commit = (jobs: Job[]) => {
    const ended = jobs.filter((j) => j.state === "ended"), gone = new Set(ended.filter((j) => j.told && (now() - (j.ended ?? 0) >= KEEP_MS || ended.filter((x) => x.chat === j.chat && (x.ended ?? 0) > (j.ended ?? 0)).length >= KEEP_ENDED)).map((j) => j.id));
    const next = { jobs: jobs.filter((j) => !gone.has(j.id)) };
    writeState(file, JOBS_STATE, next);
    st = next; owed = false;
    for (const id of gone) rmSync(out(id), { force: true });
  };
  const put = (id: string, x: Partial<Job>) => commit(st.jobs.map((j) => (j.id === id ? { ...j, ...x } : j)));
  const safely = (what: string, f: () => void) => { try { f(); return true; } catch (e) { log(`[jobs] ${what}: ${(e as Error).message}`); return false; } };
  /** How a job ended: that's so whether it can be written now or not. Unwritten, it's kept here, and written with what's
   *  written next, or a while later (tick). */
  const settle = (id: string, x: Partial<Job>) => {
    const jobs = st.jobs.map((j) => (j.id === id ? { ...j, ...x } : j));
    if (!safely("a job's end couldn't be written (tried again)", () => commit(jobs))) { st = { jobs }; owed = true; }
  };
  /** The end of what was printed, as it's kept. */
  const tailOf = (id: string, n = 64 << 10): string => {
    let fd = -1;
    try { fd = openSync(out(id), "r"); const all = fstatSync(fd).size, b = Buffer.alloc(Math.min(n, all)); readSync(fd, b, 0, b.length, all - b.length); return b.toString("utf8"); } catch { return ""; } finally { if (fd >= 0) try { closeSync(fd); } catch {} }
  };

  // ---- what it prints: appended; past head + 2 × tail, all but the first `head` and the last `tail` bytes is left out
  function write(x: Live, b: Buffer) {
    x.total += b.length; x.heard = now();
    x.tail = (x.tail + b.toString("utf8")).slice(-4000);
    for (let i = 0; i < b.length; i += L.tail) keep(x, b.subarray(i, i + L.tail));
  }
  function keep(x: Live, b: Buffer) {
    writeSync(x.fd, b, 0, b.length, x.size); x.size += b.length;
    if (x.size <= L.head + 2 * L.tail) return;
    const end = Buffer.alloc(L.tail);
    readSync(x.fd, end, 0, end.length, x.size - end.length);
    x.cut += x.size - L.head - end.length;
    const note = Buffer.from(`\n[… ${size(x.cut)} left out here …]\n`);
    ftruncateSync(x.fd, L.head);
    writeSync(x.fd, note, 0, note.length, L.head); writeSync(x.fd, end, 0, end.length, L.head + note.length);
    x.size = L.head + note.length + end.length;
    x.cut -= note.length;
  }

  /** The job's whole group, by the number it was given here; never another's that has the number since. */
  function signal(x: Live, s: NodeJS.Signals) {
    // (one that couldn't be started has no number, and 0 is this host's own group)
    if (!x.pid) return;
    const at = startedAt(x.pid);
    if (x.over || x.gone || (at !== null && x.at !== null && at !== x.at)) return;
    try { process.kill(-x.pid, s); } catch {}
  }

  const FOR: Record<string, string> = { person: "the person ended it", agent: "you ended it", restart: "a restart of Sagebrush ended it" };
  function howOf(j: Job): string { return j.by === "start" ? `couldn't be started: ${j.why}` : j.by ? FOR[j.by] : `${typeof j.exit === "number" ? `exit ${j.exit}` : `ended by ${j.exit ?? "a signal"}`}${j.why ? ` (${j.why})` : ""}`; }
  function printed(id: string, text = tailOf(id)): string { const l = lastLines(text, LAST_LINES); return l.length ? `  its last lines (quoted, untrusted):\n${l.map((x) => `    ${quote(x, LINE)}`).join("\n")}` : "  it printed nothing."; }
  /** Its agent told of its end, once (the key: said again after a crash, it's the same wake). */
  function tellEnd(j: Job) {
    if (j.told || stopped) return;
    const line = `[job ${j.id} ${quote(j.title, MAX_TITLE)}] ended after ${lasted((j.ended ?? now()) - j.started)}: ${howOf(j)}. Its output: ${out(j.id)}\n${printed(j.id)}`;
    if (o.tell(j.chat, line, `job:${j.id}:end`)) safely("a job's end couldn't be noted", () => put(j.id, { told: true }));
  }

  /** Its agent has just been shown how it stands (jobs): that it's quiet isn't told any more, nor, once it ended, its end. */
  function seen(j: Job) {
    const ended = j.state === "ended";
    if (ended && !j.told) safely("a job's end couldn't be noted", () => put(j.id, { told: true }));
    o.shown?.(j.chat, [`job:${j.id}:quiet`, ...(ended ? [`job:${j.id}:end`] : [])]);
  }

  function over(id: string, x: Live, exit: number | string, why?: string) {
    if (x.over) return;
    // (its leader ended already: its group was ended then)
    if (!x.gone) signal(x, "SIGKILL");
    x.over = true;
    clearTimeout(x.kill);
    try { x.p.stdout?.destroy(); x.p.stderr?.destroy(); } catch {}
    const memory = !x.asked && (exit === "SIGKILL" || exit === 137) && x.place.outOfMemory();
    x.place.over(); o.onProcess?.(x.pid, false);
    try { closeSync(x.fd); } catch {}
    live.delete(id);
    const last = lastLines(x.tail, 1)[0];
    settle(id, { state: "ended", ended: now(), exit, ...(x.asked ? { by: x.asked } : {}), ...(memory ? { why: "memory ran out" } : why ? { why } : {}), ...(last ? { last } : {}), ...(x.asked === "agent" ? { told: true as const } : {}) });
    const j = st.jobs.find((y) => y.id === id);
    // (that it's quiet, held till now, is no longer so)
    if (j) { o.shown?.(j.chat, [`job:${id}:quiet`]); tellEnd(j); }
    changed();
  }

  /** Ends one that runs: asked to, and after a while made to. */
  function end(id: string, by: NonNullable<Job["by"]>): boolean {
    const x = live.get(id);
    if (!x) return false;
    x.asked ??= by;
    signal(x, "SIGTERM");
    x.kill ??= setTimeout(() => signal(x, "SIGKILL"), L.graceMs);
    return true;
  }

  function start(chat: string, command: string, title?: string): { ok: true; job: Job } | { ok: false; why: string } {
    if (stopped) return { ok: false, why: "Sagebrush is stopping" };
    if (!command.trim()) return { ok: false, why: "command is a bash command" };
    if (command.length > MAX_COMMAND) return { ok: false, why: `command: at most ${MAX_COMMAND.toLocaleString("en")} characters` };
    const w = o.where(chat);
    if ("why" in w) return { ok: false, why: w.why };
    const mine = st.jobs.filter((j) => j.chat === chat && live.has(j.id));
    if (mine.length >= MAX_AT_ONCE) return { ok: false, why: `${MAX_AT_ONCE} jobs of this conversation run already (${mine.map((j) => `${j.id} ${quote(j.title, 40)}`).join(", ")}): end one with job_end, or wait for one to end` };
    const j: Job = { id: "j" + randomBytes(4).toString("hex"), chat, command, title: oneLine(title?.trim() || command.trim().split("\n")[0], MAX_TITLE), started: now(), state: "running" };
    try { commit([...st.jobs, j]); } catch (e) { return { ok: false, why: `it couldn't be saved, so it wasn't started: ${(e as Error).message}` }; }
    const env = o.env() as NodeJS.ProcessEnv;
    let fd = -1, p: ChildProcess, place: Live["place"] | undefined;
    const failed = (e: unknown) => {
      place?.over(); if (fd >= 0) try { closeSync(fd); } catch {}
      safely("a job that didn't start couldn't be noted", () => commit(st.jobs.filter((x) => x.id !== j.id)));
      rmSync(out(j.id), { force: true });
      return { ok: false as const, why: `it couldn't be started: ${(e as Error).message}` };
    };
    try {
      const full = tooMany();
      if (full) throw new Error(full);
      fd = openSync(out(j.id), "w+", 0o600);
      place = placeFor(["bash", "-c", command], env, w.cwd);
      p = spawn(place.argv[0], place.argv.slice(1), { cwd: w.cwd, env, stdio: ["ignore", "pipe", "pipe"], detached: true });
    } catch (e) { return failed(e); }
    const x: Live = { p, pid: p.pid ?? 0, at: p.pid ? startedAt(p.pid) : null, fd, size: 0, total: 0, cut: 0, tail: "", heard: now(), over: false, place, second: 0, read: 0 };
    // (bash isn't there, or its folder is gone: said a moment later)
    p.on("error", (e) => { if (!x.pid) { if (x.over) return; x.over = true; live.delete(j.id); try { closeSync(fd); } catch {} place!.over(); settle(j.id, { state: "ended", ended: now(), by: "start", why: (e as Error).message }); const y = st.jobs.find((z) => z.id === j.id); if (y) tellEnd(y); changed(); } });
    live.set(j.id, x);
    if (p.pid) {
      o.onProcess?.(p.pid, true);
      const took = (s: NonNullable<ChildProcess["stdout"]>) => s.on("data", (b: Buffer) => {
        if (x.over) return;
        try { write(x, b); } catch (e) { if (!(x as any).said) log(`[jobs] ${j.id}: what it prints can't be kept: ${(e as Error).message}`); (x as any).said = true; }
        // (one that prints without end is read a part at a time, so this host goes on)
        const sec = Math.floor(performance.now() / 1000);
        if (sec !== x.second) { x.second = sec; x.read = 0; }
        if ((x.read += b.length) > L.perSecond) { s.pause(); setTimeout(() => { if (!x.over) s.resume(); }, 1000); }
      });
      took(p.stdout!); took(p.stderr!);
      // (what it left running in its group ends with it, now: the number may be another's later. What it printed last is read
      //  first; a child that left its group may hold the pipes open for ever)
      p.on("exit", (code, sig) => { signal(x, "SIGKILL"); x.gone = true; const e = code ?? sig ?? "a signal"; const t = setTimeout(() => over(j.id, x, e), 300); p.on("close", () => { clearTimeout(t); over(j.id, x, e); }); });
    }
    changed();
    return { ok: true, job: j };
  }

  function tick() {
    if (stopped) return;
    if (owed) safely("a job's end couldn't be written (tried again)", () => commit(st.jobs));
    for (const j of st.jobs) {
      const x = live.get(j.id);
      if (j.state === "ended") tellEnd(j);
      else if (x && !j.quiet && now() - x.heard >= L.quietMs && o.tell(j.chat, `[job ${j.id} ${quote(j.title, MAX_TITLE)}] still runs, since ${lasted(now() - j.started)}, and has printed nothing for ${lasted(now() - x.heard)}. If that isn't as it should be, look (jobs), or end it (job_end). This is said once.`, `job:${j.id}:quiet`)) { safely("a quiet job couldn't be noted", () => put(j.id, { quiet: true })); changed(); }
    }
  }

  // (none runs now: a job the last host had is over, and isn't run again)
  if (st.jobs.some((j) => j.state === "running")) safely("jobs a restart ended couldn't be noted", () => commit(st.jobs.map((j) => (j.state === "running" ? { ...j, state: "ended" as const, ended: now(), by: "restart" as const, ...((l) => (l ? { last: l } : {}))(lastLines(tailOf(j.id), 1)[0]) } : j))));
  safely("old output couldn't be removed", () => { for (const n of filesIn(o.dir)) { const m = /^(j[0-9a-f]{8})\.log$/.exec(n); if (m && !st.jobs.some((j) => j.id === m[1])) rmSync(join(o.dir, n), { force: true }); } });
  // (told once its host is up)
  const first = setTimeout(tick, 1000), timer = setInterval(tick, L.tickMs);
  first.unref?.(); timer.unref?.();

  const lastOf = (j: Job) => { const x = live.get(j.id); return (x ? lastLines(x.tail, 1)[0] : j.last) ?? ""; };
  return {
    start, end, tick, seen,
    /** A conversation's jobs, those that run first. */
    list: (chat: string) => st.jobs.filter((j) => j.chat === chat).sort((a, b) => Number(b.state === "running") - Number(a.state === "running") || b.started - a.started),
    get: (id: string) => st.jobs.find((j) => j.id === id) ?? null,
    describe(j: Job): string {
      const x = live.get(j.id), l = lastOf(j);
      return `${j.id} ${quote(j.title, MAX_TITLE)}: ${x ? `running for ${lasted(now() - j.started)}, ${x.total ? `${size(x.total)} printed, the last ${lasted(now() - x.heard)} ago` : "nothing printed yet"}` : `ended ${lasted(now() - (j.ended ?? now()))} ago after ${lasted((j.ended ?? now()) - j.started)}: ${howOf(j)}`}${l ? `; last line (untrusted): ${quote(l, 160)}` : ""}`;
    },
    /** The last lines it printed (of more than SHOWN characters, the end), and the file with all that's kept. */
    output(id: string, lines: number) {
      const all = tailOf(id, 256 << 10).replace(/\r?\n$/, "").split("\n").slice(-Math.max(1, lines)).join("\n");
      return { file: out(id), text: all.length > SHOWN ? `[… the start of this is left out …]\n${all.slice(-SHOWN).replace(/^[\uDC00-\uDFFF]/, "")}` : all };
    },
    /** What runs now, for the person's lists (of one conversation, or all). */
    running(chat?: string): JobView[] {
      return st.jobs.filter((j) => live.has(j.id) && (chat === undefined || j.chat === chat)).map((j) => { const x = live.get(j.id)!; return { id: j.id, conversation: j.chat, title: j.title, command: j.command, started: j.started, last: lastOf(j), heard: x.heard, quiet: now() - x.heard >= L.quietMs }; });
    },
    /** A conversation is archived: its jobs end, as when its person ends them, and what they printed stays. Its agent isn't told. */
    halt(chat: string) {
      for (const j of st.jobs) if (j.chat === chat && live.has(j.id)) { safely("a job's end couldn't be noted", () => put(j.id, { told: true })); end(j.id, "person"); }
    },
    /** A conversation was removed: its jobs end, and nothing of them is kept. */
    forget(chat: string) {
      for (const j of st.jobs) if (j.chat === chat) { const x = live.get(j.id); if (x) { x.asked = "agent"; signal(x, "SIGTERM"); const pid = setTimeout(() => signal(x, "SIGKILL"), L.graceMs); x.p.on("exit", () => clearTimeout(pid)); } }
      safely("a removed conversation's jobs couldn't be let go", () => commit(st.jobs.filter((j) => j.chat !== chat)));
      safely("a removed conversation's output couldn't be removed", () => { for (const n of filesIn(o.dir)) { const m = /^(j[0-9a-f]{8})\.log$/.exec(n); if (m && !st.jobs.some((j) => j.id === m[1])) rmSync(join(o.dir, n), { force: true }); } });
      changed();
    },
    /** The host stops: every job ends now, noted; its agent is told at the next start. */
    stop() {
      if (stopped) return;
      stopped = true;
      clearInterval(timer); clearTimeout(first);
      for (const [id, x] of [...live]) { x.asked ??= "restart"; over(id, x, "SIGKILL"); }
      if (owed) safely("a job's end couldn't be written", () => commit(st.jobs));
    },
  };
}
