// Jobs: a command an agent starts that goes on after its turn (a long build, a test run, a dev server). The host runs it,
// not the agent's program, so it goes on over the turn's end, the person's Stop, and a change of model, thinking level or
// sign-in; and the host tells the agent when it ends, instead of the agent looking again and again.
//   - A job belongs to one conversation, and is started by its agent only where that runs commands without asking, in the
//     agent's own folder, with the agents' environment (no host secret). At most AT_ONCE at once in a conversation, or
//     AT_ONCE_ROOM where this computer keeps room for the host (past AT_ONCE only while fewer than AT_ONCE_ALL run here), and AT_ONCE_MOST altogether; what comes past that waits in a queue (queue.ts) and starts
//     by itself, in its order, as one that runs ends.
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
// Kept in <host>/jobs/jobs.json (a versioned state file): a job is on disk before its command begins. What waits is in
// <host>/jobs/queued/, a file each. What was dropped from there is in <host>/jobs/dropped/, with its whole command, for a week at most (a chat's latest 20).
import { type ChildProcess, spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { closeSync, existsSync, fstatSync, ftruncateSync, openSync, readSync, realpathSync, rmSync, statSync, writeSync } from "node:fs";
import { join } from "node:path";
import { startedAt } from "../kernels/started.ts";
import { INVISIBLE_SRC, quote } from "../checks/checks.ts";
import { placeFor, tooMany } from "../share.ts";
import { filesIn, openFolder, readState, type StateFormat, writeFileAtomic, writeState } from "../state-file.ts";
import { less, openQueue, type Queued, type Rights } from "./queue.ts";

const MIN = 60_000, HOUR = 60 * MIN, DAY = 24 * HOUR;
export const AT_ONCE = 4, AT_ONCE_ROOM = 16;
/** how many run at once on this computer before a conversation starts more than AT_ONCE */
export const AT_ONCE_ALL = 32;
/** …and altogether: past it every one waits, a conversation's first too */
export const AT_ONCE_MOST = 64;
/** how many wait for one agent, at most, and how long one waits */
export const MAX_QUEUED = 100, QUEUED_MS = DAY;
const MAX_COMMAND = 32_000, MAX_TITLE = 120, KEEP_ENDED = 20, KEEP_MS = 7 * DAY, LAST_LINES = 15, LINE = 300, KEEP_DROPPED = 20;
const LIMITS = { head: 256 << 10, tail: 1 << 20, quietMs: 3 * HOUR, graceMs: 5_000, tickMs: MIN, all: AT_ONCE_ALL, most: AT_ONCE_MOST, /** read from one job in a second, at most */ perSecond: 16 << 20 };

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
  /** its end begins no turn */
  low?: true;
  /** since when it had waited in the queue, before it started */
  waited?: number;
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
  where: (chat: string, /** it was queued, and its turn has come */ queued?: boolean) => { cwd: string; rights?: Rights } | { why: string };
  /** how many run at once in a conversation */
  atOnce?: () => number;
  /** why nothing begins on this computer now (everything is stopped): none starts, and none is queued */
  halted?: () => string | null;
  /** a conversation that's there and couldn't be opened, this time: what waits for it goes on waiting */
  shut?: (chat: string) => boolean;
  /** what waits for this conversation goes on waiting: its person has to look first */
  held?: (chat: string) => boolean;
  /** a conversation that's archived or removed: nobody is told */
  away?: (chat: string) => boolean;
  /** what is queued waits longer: wake-ups are paused, or an update waits */
  paused?: () => boolean;
  /** whether a text holds what looks like a key: such a command isn't queued */
  secret?: (text: string) => boolean;
  /** what the records of queued jobs are signed with */
  macKey?: Uint8Array;
  /** left for its agent's next turn, without beginning one; false: it couldn't be saved */
  note?: (chat: string, line: string) => boolean;
  env: () => Record<string, string | undefined>;
  /** told to its agent (watches.ts wakeSaved): false, it couldn't be saved, and it's told later. low: it begins no turn */
  tell: (chat: string, line: string, key: string, low?: boolean) => boolean;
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
/** …and of one that waits (`at`: since when). */
export type WaitingView = { id: string; conversation: string; title: string; command: string; at: number };
export type Jobs = ReturnType<typeof openJobs>;

/** how many characters of its output an agent is shown at once (a tool's answer has room for this and what's said of it) */
const SHOWN = 48_000;
const ALL: Rights = { allow: null, strict: false };
const CHANGED = "its record was changed or can't be read, so what it would run isn't sure. If it's still wanted, start it again.";
const UNSURE = "was just starting as Sagebrush ended, so it isn't known whether this ran: look first. It isn't started again by itself.";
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
  const queue = openQueue({ dir: join(o.dir, "queued"), macKey: o.macKey, log });
  const dropped = join(o.dir, "dropped"), DROPPED = /^(j[0-9a-f]{8})-([a-z0-9]{1,40})\.txt$/;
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

  const utc = (t: number) => `${new Date(t).toISOString().slice(0, 16).replace("T", " ")} UTC`;
  const waitedFor = (j: Job) => (j.waited === undefined ? "" : ` (it had waited ${lasted(j.started - j.waited)} in the queue, since ${utc(j.waited)})`);
  const FOR: Record<string, string> = { person: "the person ended it", agent: "you ended it", restart: "a restart of Sagebrush ended it" };
  function howOf(j: Job): string { return j.by === "start" ? `couldn't be started: ${j.why}` : j.by ? FOR[j.by] : `${typeof j.exit === "number" ? `exit ${j.exit}` : `ended by ${j.exit ?? "a signal"}`}${j.why ? ` (${j.why})` : ""}`; }
  function printed(id: string, text = tailOf(id)): string { const l = lastLines(text, LAST_LINES); return l.length ? `  its last lines (quoted, untrusted):\n${l.map((x) => `    ${quote(x, LINE)}`).join("\n")}` : "  it printed nothing."; }
  /** Its agent told of its end, once (the key: said again after a crash, it's the same wake). */
  function tellEnd(j: Job) {
    if (j.told || stopped) return;
    const line = `[job ${j.id} ${quote(j.title, MAX_TITLE)}] ended after ${lasted((j.ended ?? now()) - j.started)}${waitedFor(j)}: ${howOf(j)}. Its output: ${out(j.id)}\n${printed(j.id)}`;
    if (o.tell(j.chat, line, `job:${j.id}:end`, j.low)) safely("a job's end couldn't be noted", () => put(j.id, { told: true }));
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
    next();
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

  const most = () => o.atOnce?.() ?? AT_ONCE;
  /** What an agent whose jobs wait can do about it, where that's for want of a place; else "". */
  const places = (chat: string) => {
    const r = runs(chat).length, all = live.size >= L.most || r >= AT_ONCE && live.size >= L.all;
    if (r < most() && !all) return "";
    const whose = r >= most() ? `${r === 1 ? "One of your jobs runs" : `${r} of your jobs run`}, the most at once` : `${live.size} jobs run here, the most at once, ${r} of them yours`;
    return ` ${whose}. One that never ends by itself, such as a server, takes a place too.${r ? " End one you no longer need (jobs lists them, job_end ends one) and a place is free." : ""}`;
  };
  /** Is there room for one more of its jobs? A conversation has its first AT_ONCE whatever the others run, up to AT_ONCE_MOST. */
  const room = (chat: string) => { const n = runs(chat).length; return n < most() && live.size < L.most && (n < AT_ONCE || live.size < L.all) && !tooMany(); };
  const runs = (chat: string) => st.jobs.filter((j) => j.chat === chat && live.has(j.id));
  type Started = { ok: true; job: Job } | { ok: false; why: string };

  /** Starts one now, or queues it: `queued`, with how many wait before it. */
  function start(chat: string, command: string, title?: string, low = false): Started | { ok: true; queued: Queued; before: number } {
    if (stopped) return { ok: false, why: "Sagebrush is stopping" };
    const off = o.halted?.();
    if (off) return { ok: false, why: off };
    if (!command.trim()) return { ok: false, why: "command is a bash command" };
    if (command.length > MAX_COMMAND) return { ok: false, why: `command: at most ${MAX_COMMAND.toLocaleString("en")} characters` };
    const w = o.where(chat);
    if ("why" in w) return { ok: false, why: w.why };
    const named = oneLine(title?.trim() || command.trim().split("\n")[0], MAX_TITLE), ahead = queue.of(chat).length, id = "j" + randomBytes(4).toString("hex");
    if (!ahead && room(chat)) return launch({ id, chat, command, title: named, started: now(), state: "running", ...(low ? { low: true as const } : {}) }, w.cwd);
    if (ahead >= MAX_QUEUED) return { ok: false, why: `${MAX_QUEUED} jobs of yours wait in the queue already. The first of them starts as soon as one that runs has ended, and then there's room for this one. Go on with your other work until then, or drop one with job_end` };
    if (o.secret?.(command) || o.secret?.(named)) return { ok: false, why: `it would have to wait (${runs(chat).length} run), and a command that holds what looks like a key isn't kept in the queue. Let the command read the key from its file or variable as it runs; or start it so once one of yours has ended` };
    let cwd: string;
    try { cwd = realpathSync(w.cwd); } catch { return { ok: false, why: "your working folder isn't there" }; }
    let q: Queued;
    try { q = queue.add({ id, chat, command, title: named, at: now(), ...(low ? { low: true as const } : {}), rights: { ...(w.rights ?? ALL), cwd } }); } catch (e) { return { ok: false, why: `it would have to wait, and it couldn't be saved, so it isn't queued: ${(e as Error).message}` }; }
    changed();
    return { ok: true, queued: q, before: ahead };
  }

  /** Those that don't start any more: that's on disk first, then their agent is told, then they're let go. `quietly`: with its
   *  next turn, for the person has just stopped it. */
  function drop(qs: Queued[], why: string, quietly = false) {
    if (!qs.length) return;
    queue.drop(qs, why, quietly);
    tellDropped();
    changed();
  }
  /** The whole commands of some that were dropped, in a file for their agent: its path; null: it couldn't be written. */
  function keepCommands(qs: Queued[]): string | null {
    const its = qs.filter((q) => q.command), f = join(dropped, `${qs[0].id}-${qs[0].chat}.txt`);
    if (!its.length) return null;
    return safely("the commands of dropped jobs couldn't be kept", () => { openFolder(dropped, log); writeFileAtomic(f, its.map((q) => `# ${q.id} ${q.title}\n${q.command}\n`).join("\n")); }) ? f : null;
  }
  /** They go after KEEP_MS, all but the newest KEEP_DROPPED of a conversation sooner, and with it (`chat`). */
  function tidyDropped(chat?: string) {
    safely("the commands of dropped jobs couldn't be removed", () => {
      if (!existsSync(dropped)) return;
      const by = new Map<string, number>();
      for (const x of filesIn(dropped).flatMap((n) => { const m = DROPPED.exec(n), s = m && statSync(join(dropped, n), { throwIfNoEntry: false }); return m && s ? [{ n, chat: m[2], at: s.mtimeMs }] : []; }).sort((a, b) => b.at - a.at)) {
        const n = (by.get(x.chat) ?? 0) + 1; by.set(x.chat, n);
        if (x.chat === chat || n > KEEP_DROPPED || now() - x.at >= KEEP_MS) rmSync(join(dropped, x.n), { force: true });
      }
    });
  }
  function tellDropped() {
    if (stopped) return;
    queue.letGo(queue.dropped().filter((q) => o.away?.(q.chat)));
    const by = new Map<string, Queued[]>();
    for (const q of queue.dropped()) { const k = JSON.stringify([q.chat, q.why, !!q.quietly]); by.set(k, [...(by.get(k) ?? []), q]); }
    for (const qs of by.values()) {
      if (o.shut?.(qs[0].chat)) continue;
      const kept = keepCommands(qs);
      const [q] = qs, named = (x: Queued) => `${x.id}${x.title ? ` ${quote(x.title, MAX_TITLE)}` : ""}`;
      const line = qs.length === 1 ? `[queued job ${named(q)}] ${q.why}${q.command && q.command.trim() !== q.title ? `\n  its command: ${quote(q.command, LINE)}` : ""}` : `[${qs.length} queued jobs] ${q.why}\n${qs.slice(0, 20).map((x) => `  ${named(x)}`).join("\n")}${qs.length > 20 ? `\n  … and ${qs.length - 20} more` : ""}`;
      const where = kept ? `\n  ${qs.length === 1 ? "The whole command" : "Their commands"}, kept for a week at most: ${kept}` : "";
      if (q.quietly && o.note ? o.note(q.chat, line + where) : o.tell(q.chat, line + where, `job:${q.id}:dropped:${qs.length}`)) queue.gone(qs);
    }
  }

  let nexting = false;
  /** Starts what waits, as far as there's room now: each with the rights its agent has now, and never with more than it had. */
  function next() {
    if (stopped || nexting) return;
    nexting = true;
    try {
      const late = queue.all().filter((q) => now() - q.at >= QUEUED_MS);
      for (const chat of new Set(late.map((q) => q.chat))) drop(late.filter((q) => q.chat === chat), `didn't start: it had waited ${lasted(QUEUED_MS)}, and one doesn't start after that.${places(chat)} If it's still wanted, start it again.`);
      if (o.halted?.() || o.paused?.()) return;
      for (;;) {
        // (the conversation with the fewest that run is next; of several, the one that has waited longest)
        const chat = [...new Set(queue.all().map((q) => q.chat))].filter((c) => !o.shut?.(c) && !o.held?.(c) && room(c)).sort((a, b) => runs(a).length - runs(b).length)[0];
        if (chat === undefined) return;
        const [q] = queue.of(chat), why = mayStart(q);
        if (why) { drop([q], `didn't start: ${why}`); continue; }
        // (from here on it never starts again, whatever becomes of this host)
        try { queue.starting(q); } catch (e) { log(`[jobs] a queued job waits: that it starts can't be written (${(e as Error).message})`); return; }
        const r = launch({ id: q.id, chat, command: q.command, title: q.title, started: now(), state: "running", waited: q.at, ...(q.low ? { low: true as const } : {}) }, q.rights.cwd);
        if (r.ok) queue.gone([q]); else drop([q], `didn't start: ${r.why}`);
      }
    } finally { nexting = false; }
  }
  /** Why a queued one doesn't start now that its turn has come; null: it does. */
  function mayStart(q: Queued): string | null {
    if (!queue.same(q)) return CHANGED;
    const w = o.where(q.chat, true);
    if ("why" in w) return `${w.why}.`;
    const lost = less(q.rights, w.rights ?? ALL);
    if (lost) return `${lost} since you queued it.`;
    let cwd: string | null = null;
    try { cwd = realpathSync(w.cwd); } catch {}
    return cwd === null ? "your working folder isn't there any more." : cwd !== q.rights.cwd ? "your working folder is another one than when you queued it." : null;
  }

  function launch(j: Job, cwd: string): Started {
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
      place = placeFor(["bash", "-c", j.command], env, cwd);
      p = spawn(place.argv[0], place.argv.slice(1), { cwd, env, stdio: ["ignore", "pipe", "pipe"], detached: true });
    } catch (e) { return failed(e); }
    const x: Live = { p, pid: p.pid ?? 0, at: p.pid ? startedAt(p.pid) : null, fd, size: 0, total: 0, cut: 0, tail: "", heard: now(), over: false, place, second: 0, read: 0 };
    // (bash isn't there, or its folder is gone: said a moment later)
    p.on("error", (e) => { if (!x.pid) { if (x.over) return; x.over = true; live.delete(j.id); try { closeSync(fd); } catch {} place!.over(); settle(j.id, { state: "ended", ended: now(), by: "start", why: (e as Error).message }); const y = st.jobs.find((z) => z.id === j.id); if (y) tellEnd(y); changed(); next(); } });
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
    queue.tidy(); tellDropped(); tidyDropped(); next();
    for (const j of st.jobs) {
      const x = live.get(j.id);
      if (j.state === "ended") tellEnd(j);
      else if (x && !j.quiet && now() - x.heard >= L.quietMs && o.tell(j.chat, `[job ${j.id} ${quote(j.title, MAX_TITLE)}] still runs, since ${lasted(now() - j.started)}, and has printed nothing for ${lasted(now() - x.heard)}. If that isn't as it should be, look (jobs), or end it (job_end). This is said once.`, `job:${j.id}:quiet`)) { safely("a quiet job couldn't be noted", () => put(j.id, { quiet: true })); changed(); }
    }
  }

  // (what was starting as the last host ended: whether it ran isn't known, so it's said, and never started again. One that is
  //  known to have ended had started, and only its record was left)
  for (const q of queue.begun()) {
    const j = st.jobs.find((x) => x.id === q.id);
    if (j?.state === "ended") { queue.gone([q]); continue; }
    if (j) safely("a job a restart ended couldn't be noted", () => put(j.id, { state: "ended", ended: now(), by: "restart", why: "it isn't known whether it ran", told: true }));
    queue.drop([q], UNSURE);
  }
  // (none runs now: a job the last host had is over, and isn't run again)
  if (st.jobs.some((j) => j.state === "running")) safely("jobs a restart ended couldn't be noted", () => commit(st.jobs.map((j) => (j.state === "running" ? { ...j, state: "ended" as const, ended: now(), by: "restart" as const, ...((l) => (l ? { last: l } : {}))(lastLines(tailOf(j.id), 1)[0]) } : j))));
  safely("old output couldn't be removed", () => { for (const n of filesIn(o.dir)) { const m = /^(j[0-9a-f]{8})\.log$/.exec(n); if (m && !st.jobs.some((j) => j.id === m[1])) rmSync(join(o.dir, n), { force: true }); } });
  // (told once its host is up)
  const first = setTimeout(tick, 1000), timer = setInterval(tick, L.tickMs);
  first.unref?.(); timer.unref?.();

  /** All that waits in a conversation, and what its agent hasn't been told of yet. */
  const letGoOf = (chat: string) => { const qs = [...queue.of(chat), ...queue.dropped().filter((q) => q.chat === chat)]; if (qs.length) { queue.letGo(qs); changed(); } };
  const lastOf = (j: Job) => { const x = live.get(j.id); return (x ? lastLines(x.tail, 1)[0] : j.last) ?? ""; };
  return {
    start, end, tick, seen, next,
    /** What waits in the queue, in its order (of one conversation, or all). */
    waiting: (chat?: string) => (chat === undefined ? queue.all() : queue.of(chat)),
    /** …for the person's lists. */
    waitingViews: (chat?: string): WaitingView[] => (chat === undefined ? queue.all() : queue.of(chat)).map((q) => ({ id: q.id, conversation: q.chat, title: q.title, command: q.command, at: q.at })),
    describeWaiting(q: Queued): string {
      const n = queue.of(q.chat).findIndex((x) => x.id === q.id), r = runs(q.chat).length;
      return `${q.id} ${quote(q.title, MAX_TITLE)}: has waited ${lasted(now() - q.at)} in the queue, ${n} before it, and starts by itself ${o.halted?.() || o.paused?.() ? "once wake-ups aren't paused any more" : o.held?.(q.chat) ? "once this chat isn't held any more" : r >= most() ? `as soon as one of the ${r} that run has ended` : live.size >= L.most || r >= AT_ONCE && live.size >= L.all ? `as soon as fewer than ${live.size >= L.most ? L.most : L.all} jobs run here` : "as soon as there's room here"} (not after ${utc(q.at + QUEUED_MS)})${o.halted?.() || o.paused?.() || o.held?.(q.chat) || !places(q.chat) ? "" : `.${places(q.chat).replace(/\.$/, "")}`}`;
    },
    /** One that waits is dropped by its agent, or by the person (its agent is told). */
    unqueue(id: string, by: "agent" | "person"): boolean {
      const q = queue.all().find((x) => x.id === id);
      if (!q) return false;
      if (by === "person") drop([q], "won't start: the person ended it."); else { queue.letGo([q]); changed(); }
      return true;
    },
    /** Why a Stop may not hold over a restart, for its person: what waited could neither be noted as dropped nor removed. */
    unstopped: (chat: string): string | null => (queue.stuck(chat) ? "stopped, but Sagebrush can't write down that what waited in its queue won't start: if it starts again before it can, one of those may run" : null),
    /** The person ends all of a conversation's jobs, also those that wait: how many. */
    endAll(chat: string): number {
      const qs = queue.of(chat);
      drop(qs, qs.length === 1 ? "won't start: the person ended it." : "won't start: the person ended them.");
      return qs.length + runs(chat).filter((j) => end(j.id, "person")).length;
    },
    /** The person stopped an agent (or, without `chat`, everything here): nothing of what waits starts later. What runs isn't touched.
     *  `before`: only what was queued by then. */
    dropWaiting(chat?: string, before = Infinity) {
      drop((chat === undefined ? queue.all() : queue.of(chat)).filter((q) => q.at < before), chat === undefined ? "won't start: the person stopped everything here. If it's still wanted, start it again." : "won't start: the person stopped you. If it's still wanted, start it again.", true);
    },
    /** A conversation's jobs, those that run first. */
    list: (chat: string) => st.jobs.filter((j) => j.chat === chat).sort((a, b) => Number(b.state === "running") - Number(a.state === "running") || b.started - a.started),
    get: (id: string) => st.jobs.find((j) => j.id === id) ?? null,
    describe(j: Job): string {
      const x = live.get(j.id), l = lastOf(j);
      return `${j.id} ${quote(j.title, MAX_TITLE)}: ${x ? `running for ${lasted(now() - j.started)}, ${x.total ? `${size(x.total)} printed, the last ${lasted(now() - x.heard)} ago` : "nothing printed yet"}` : `ended ${lasted(now() - (j.ended ?? now()))} ago after ${lasted((j.ended ?? now()) - j.started)}: ${howOf(j)}`}${waitedFor(j)}${l ? `; last line (untrusted): ${quote(l, 160)}` : ""}`;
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
      letGoOf(chat);
      for (const j of st.jobs) if (j.chat === chat && live.has(j.id)) { safely("a job's end couldn't be noted", () => put(j.id, { told: true })); end(j.id, "person"); }
    },
    /** A conversation was removed: its jobs end, and nothing of them is kept. */
    forget(chat: string) {
      letGoOf(chat); tidyDropped(chat);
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
