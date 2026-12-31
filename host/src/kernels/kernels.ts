// Notebooks on this host, run here (P5): a notebook opened from the host's files has its code run on this computer, in
// the notebook's folder, by the sagebrush program's own notebook server (`sagebrush notebook`, src/notebook.ts). One
// server process per open notebook, on 127.0.0.1 with a random token of its own; this host is its only client (the
// token never leaves this process) and carries its messages to the page on the page's own encrypted connection
// (verbs/kernel.ts has the verbs; docs/notebooks.md the whole of it).
//   - A kernel belongs to the device that started it. When its last connection closes it waits detachedMs for that
//     device, keeping its latest messages (keepBytes), then ends (or sooner, the oldest first, when the host is at its limit
//     and another notebook starts). A device that comes back for one that ended is told why.
//   - It ends at once when its device is removed from the host, unless another device uses it too (usedByOthers).
//   - It ends at once, with every process it started that stayed in its process group, on a stop, when its server ends,
//     and when the host stops. A host that was killed outright ends what it left at its next start: a server is known by
//     its process id and that process's start time together, so a process id used again is never ended.
//   - What runs is the person's own code as the person's own user. The path's check (files/place.ts) keeps a mistaken
//     path out of the host's own folder; it doesn't confine the code.
//   - Requests to the server are made with node:http, straight to 127.0.0.1.
import { spawn, type ChildProcess } from "node:child_process";
import { randomBytes } from "node:crypto";
import { existsSync, realpathSync, statSync } from "node:fs";
import http from "node:http";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { StringDecoder } from "node:string_decoder";
import { endMarked, isOf, MARK, mark } from "../agents/marks.ts";
import { agentEnv } from "../agents/turn.ts";
import { absOf, FsError, type Place } from "../files/place.ts";
import { MAX_TEXT } from "../link/channel.mjs";
import { noMemory, placeFor, tooMany } from "../share.ts";
import { readState, writeState, type StateFormat } from "../state-file.ts";
import { OLDEST, olderVersion, ownCopy } from "./copy.ts";
import { notebookProgram, type ProgramOptions } from "./program.ts";
import { startedAt } from "./started.ts";

export const LIMITS = {
  /** kernels one connection may have, and the host */
  perConn: 4, perHost: 12,
  /** messages kept for a page that comes back, in bytes of JSON */
  keepBytes: 8 << 20,
  /** one message for the interpreter, and all that wait for it */
  sendBytes: 4 << 20, queueBytes: 32 << 20,
  /** one message from the interpreter: what fits the channel with its envelope; a larger one is told by its size */
  messageBytes: MAX_TEXT - 4096,
  /** how long the server may take to say where it listens */
  startMs: 300_000,
  /** how long a kernel no page is with waits for its device: a laptop closed for the night, or over lunch, keeps its work */
  detachedMs: 12 * 3600_000,
  /** ended kernels whose reason is remembered for their device */
  remembered: 100,
};

export type Reason = "not_running" | "exists" | "limit" | "no_program" | "not_a_notebook" | "too_large" | "restarting" | "out_of_order";
export class KernelError extends Error { constructor(message: string, readonly reason: Reason, readonly more?: Record<string, unknown>) { super(message); } }

/** A connection a kernel is with: its id, the device's key, and how to tell it something. */
export type Page = { id: string; device: string; notify(method: string, params: unknown): boolean };

/** `mark`: it says where a run or the interpreter is (begun, over, asking for a line), not what it printed. */
type Kept = { n: number; bytes: number; m?: unknown; dropped?: number; mark?: boolean };
const isMark = (m: unknown) => { const x = m as Record<string, unknown> | null; return !!x && typeof x === "object" && (x.done === true || x.skipped === true || x.start === true || x.ready === true || !!x.input); };
type Kernel = {
  id: string; path: string; device: string; pages: Map<string, Page>;
  /** by which what it started is found (agents/marks.ts) */
  mark?: string;
  proc: ChildProcess | null; port: number; token: string; session: string;
  ready: Promise<void>; queue: Promise<void>;
  /** its interpreter runs (it said `ready`), and can be interrupted; or it ended */
  up: Promise<void>; isUp: () => void;
  /** a message didn't reach the interpreter: none after it is sent, and it ends */
  broken?: boolean;
  queued: number; stream: http.ClientRequest | null;
  kept: Kept[]; keptBytes: number; n: number;
  /** the last message that's no longer kept (0: none) */
  lostTo: number;
  /** it was given something to run: it may hold variables */
  used: boolean;
  /** when it was started, and the runs it was sent and hasn't ended */
  at: number;
  busy: Set<number>;
  /** the number of the last message its page sent (0: none numbered) */
  seq: number;
  timer?: ReturnType<typeof setTimeout>; ended: boolean;
};

export const NO_PROGRAM = "Notebooks need the sagebrush program, and it isn't installed there. In a terminal on that computer, run: curl -fsSL https://get.sagebrush.space/install.sh | sh   Then run the cell again.";

/** The words of SB_SAGEBRUSH: a command, or a JSON list of its words; null: it can't be read. */
function wordsOf(v: string): string[] | null {
  if (!v.startsWith("[")) return v.split(/\s+/);
  try { const a = JSON.parse(v); return Array.isArray(a) && a.length && a.every((x) => typeof x === "string" && x) ? a : null; } catch { return null; }
}
/** The first of its words that names a file by a path that isn't whole: another file in each notebook's folder, so nobody
 *  knows which version runs. (Of the words after the first: one that begins with a dot, or is a script by its name) */
const notWhole = (w: string[]) => w.find((x, i) => !x.startsWith("/") && (i ? /^\.\.?\/|^[^-][^:]*\.(?:[cm]?[jt]s|sh)$/.test(x) : x.includes("/"))) ?? null;

/** What's wrong with SB_SAGEBRUSH, where it's set and can't be used; null: nothing. Installing the program wouldn't help. */
export function badOverride(env: Record<string, string | undefined> = process.env): string | null {
  const v = env.SB_SAGEBRUSH?.trim(), w = v ? wordsOf(v) : null, part = w && notWhole(w);
  if (!v || (w && !part)) return null;
  return `Sagebrush was started with SB_SAGEBRUSH=${v.slice(0, 80)}, ${part ? `where ${part.slice(0, 80)} isn't a whole path: write it from / on` : "which isn't a command or a JSON list of its words. Correct it"} or take it away, and restart Sagebrush.`;
}

/** Where the person set the command that runs notebooks here, and what to do when it can't; null: they didn't. It's used
 *  before the copy this host installs, so installing wouldn't help, and it's theirs: never written over or passed by. */
export function setCommand(dir: string, env: Record<string, string | undefined> = process.env): string | null {
  const v = env.SB_SAGEBRUSH?.trim(), mine = join(dir, "bin", "sagebrush");
  if (v) return `Sagebrush was started with SB_SAGEBRUSH=${v.slice(0, 80)}, so notebooks run with that command and no other. Correct it or take it away, and restart Sagebrush.`;
  return existsSync(mine) ? `Notebooks here run with ${mine}, and no other, while it's there. Put the right program there or move it away, then run the cell again.` : null;
}

/** The command that runs a kernel: SB_SAGEBRUSH (a command, or a JSON list of its words), else <host folder>/bin/sagebrush, else the copy this host installed (program.ts),
 *  else sagebrush on the PATH, else where its installer puts it (~/.local/bin: a service's PATH may not have it); null
 *  when there's none. One of the last two that's older than `oldest` is passed by, so the page offers to install this host's.
 *  Looked for at each start, so one installed meanwhile is found without a restart. */
export function sagebrushCommand(dir: string, env: Record<string, string | undefined> = process.env, which: (n: string) => string | null = (n) => Bun.which(n), home = homedir(), oldest = OLDEST): string[] | null {
  const v = env.SB_SAGEBRUSH?.trim();
  if (v) { const w = wordsOf(v); return w && !notWhole(w) ? w : null; }
  const mine = join(dir, "bin", "sagebrush");
  if (existsSync(mine)) return [mine];
  const own = ownCopy(dir, oldest);
  if (own) return [own];
  const w = which("sagebrush"), local = join(home, ".local", "bin", "sagebrush");
  // (the same file by two names is asked once: one that says nothing takes seconds)
  const file = (p: string) => { try { return realpathSync(p); } catch { return p; } };
  for (const p of w && existsSync(local) && file(w) !== file(local) ? [w, local] : [w ?? (existsSync(local) ? local : null)]) if (p && !olderVersion([p], oldest)) return [p];
  return null;
}

/** The command for whatever runs the program in a folder of the person's (a kernel, an agent's check or build), or why
 *  there's none though the person set one: that one is never passed by, so it's said. */
export function commandHere(dir: string, home = homedir(), oldest = OLDEST): { cmd: string[] | null; refused: string | null } {
  let cmd = sagebrushCommand(dir, process.env, undefined, home, oldest);
  // (a name looked up once: the file asked its version is the one that runs, whatever folder that is in)
  const at = cmd && !cmd[0].includes("/") ? Bun.which(cmd[0], { PATH: process.env.PATH, cwd: "/" }) : null;
  if (cmd && at) cmd = [at, ...cmd.slice(1)];
  const set = cmd && setCommand(dir), old = cmd && set ? olderVersion(cmd, oldest) : null;
  return { cmd: old ? null : cmd, refused: old ? `Notebooks here need sagebrush ${oldest} or later, and this ${old}. ${set}` : cmd ? null : badOverride() };
}
/** The oldest version for these options: a test's own pin has its own. */
export const oldestFor = (o?: Pick<KernelsOptions, "program">) => (o?.program?.pinned ? o.program.pinned.oldest : OLDEST);

// ---- the servers running, on disk, for the next start of a host that was killed

/** `by`: the host process it belongs to. */
type Server = { pid: number; started: string; by?: { pid: number; started: string } };
const SERVERS: StateFormat<{ servers: Server[] }> = {
  name: "kernels", version: 1, initial: () => ({ servers: [] }),
  check(d) {
    const f = d as { servers: Server[] };
    if (!Array.isArray(f?.servers) || !f.servers.every((s) => Number.isSafeInteger(s?.pid) && s.pid > 1 && typeof s.started === "string" && s.started && (s.by === undefined || (Number.isSafeInteger(s.by?.pid) && typeof s.by.started === "string")))) throw new Error("servers: a list of processes");
    return f;
  },
};
/** Is the host `by` still running? (`started`: when its process did, and a word of its own, so two in one process differ) */
const isRunning = (by: { pid: number; started: string }) => { const at = startedAt(by.pid); return at !== null && by.started.startsWith(`${at} `); };
/** The server and what it started (it leads a process group of its own). */
const killGroup = (pid: number) => { try { process.kill(-pid, "SIGKILL"); } catch {} };

/** What a program that failed said: its own lines first, without stack frames; else its last lines. */
function saidBy(text: string): string {
  const lines = text.trim().split("\n").map((x) => x.trim()).filter(Boolean);
  const said = lines.filter((x) => !/^at\s/.test(x) && !/^(Bun|Node\.js) v\d/.test(x) && !/^\d+\s*\|/.test(x) && !/^\^+$/.test(x));
  return (said.length ? said.slice(0, 4) : lines.slice(-3)).join(" ").slice(0, 400);
}

export type KernelsOptions = {
  /** the host's own folder */
  dir: string;
  place: Place;
  log: (s: string) => void;
  /** the person's home folder */
  home?: string;
  /** the sagebrush command (default: sagebrushCommand) */
  command?: () => string[] | null;
  /** why no kernel starts now (an upgrade is about to restart the host), or null */
  paused?: () => string | null;
  /** a device had a notebook run something */
  used?: (key: string) => void;
  /** everything here is stopped (link/stopping.ts): no kernel ends for want of a page */
  halted?: () => boolean;
  limits?: Partial<typeof LIMITS>;
  /** for tests: another pinned program */
  program?: Omit<ProgramOptions, "dir" | "log">;
};

export function openKernels(o: KernelsOptions) {
  const L = { ...LIMITS, ...o.limits }, command = () => (o.command ? { cmd: o.command(), refused: null } : commandHere(o.dir, o.home, oldestFor(o)));
  const setHere = () => (o.command ? null : badOverride() ?? setCommand(o.dir));
  const program = notebookProgram({ ...o.program, dir: o.dir, log: o.log });
  const kernels = new Map<string, Kernel>(), file = join(o.dir, "kernels.json");
  const servers = new Map<number, string>();
  /** why each of the latest ended kernels did, for the device it was of */
  const over = new Map<string, { device: string; why: string }>();
  // (a list this host can't read, a newer host's say, is left as it is, and nothing is ended by it)
  let keeps = true;
  // (another host can be running on this folder: its servers are its own, and stay in the list)
  const me = { pid: process.pid, started: `${startedAt(process.pid) ?? ""} ${randomBytes(6).toString("hex")}` };
  const theirs = () => readState(file, SERVERS).servers.filter((s) => s.by && s.by.started !== me.started && isRunning(s.by));
  const save = () => { if (keeps) try { writeState(file, SERVERS, { servers: [...theirs(), ...[...servers].map(([pid, started]) => ({ pid, started, by: me }))] }); } catch (e) { o.log(`[notebooks] the list of running kernels wasn't written: ${(e as Error).message}`); } };
  try {
    const left = readState(file, SERVERS).servers.filter((s) => !(s.by && isRunning(s.by)));
    for (const s of left) if (startedAt(s.pid) === s.started) { killGroup(s.pid); o.log(`[notebooks] ended a kernel left from before (process ${s.pid})`); }
    if (left.length) save();
  } catch (e) { keeps = false; o.log(`[notebooks] ${(e as Error).message}`); }

  const tell = (k: Kernel, method: string, params: unknown) => { for (const p of k.pages.values()) p.notify(method, params); };
  const said = (k: Kernel, x: Kept) => ({ id: k.id, n: x.n, ...(x.dropped === undefined ? { m: x.m } : { dropped: x.dropped }) });

  function end(k: Kernel, why: string) {
    if (k.ended) return;
    k.ended = true;
    kernels.delete(k.id);
    clearTimeout(k.timer);
    k.isUp();
    k.stream?.destroy();
    const pid = k.proc?.pid;
    if (pid) { killGroup(pid); servers.delete(pid); save(); }
    tell(k, "kernel.exit", { id: k.id, why });
    over.delete(k.id); over.set(k.id, { device: k.device, why });
    if (over.size > L.remembered) over.delete(over.keys().next().value!);
    k.pages.clear(); k.kept = [];
    // (never what it printed: that's the person's)
    o.log(`[notebooks] ${k.path}: kernel ${k.id} ended`);
  }

  function deliver(k: Kernel, x: { m: unknown; bytes: number } | { dropped: number }) {
    const kept: Kept = "dropped" in x ? { n: ++k.n, bytes: 0, dropped: x.dropped } : { n: ++k.n, bytes: x.bytes, m: x.m, mark: isMark(x.m) };
    k.kept.push(kept); k.keptBytes += kept.bytes;
    // (output goes first, the oldest before the newest, which alone may be more than what's kept; where runs began and
    //  ended goes last, or the page would wait for a run's end for ever)
    while (k.keptBytes > L.keepBytes) {
      const i = k.kept.findIndex((y) => !y.mark && y.bytes), [old] = k.kept.splice(Math.max(i, 0), 1);
      k.keptBytes -= old.bytes; k.lostTo = Math.max(k.lostTo, old.n);
    }
    const { ready, done, skipped, id: run } = (kept.m ?? {}) as { ready?: unknown; done?: unknown; skipped?: unknown; id?: unknown };
    if (ready === true) k.isUp();
    if ((done || skipped) && typeof run === "number") k.busy.delete(run);
    tell(k, "kernel.msg", said(k, kept));
  }

  /** It ended before it served: why, and where the person set the command it was. */
  const notStarted = (k: Kernel, why: string) => { const set = setHere(); end(k, `it didn't start: ${why}${set ? `${/\.$/.test(why) ? "" : "."} ${set}` : ""}`); };

  /** The server's address and token, from the line it prints once it listens. */
  function serve(k: Kernel, cmd: string[], folder: string) {
    return new Promise<void>((resolve, reject) => {
      // (a port to try first: the server takes the first free one from there)
      const port = 20000 + Math.floor(Math.random() * 40000), full = tooMany();
      if (full) return reject(new Error(full));
      const its = mark(`notebooks of ${k.device}`), env = { ...agentEnv(), ...its } as NodeJS.ProcessEnv, place = placeFor([...cmd, "notebook", folder, "--no-browser", "--port", String(port)], env);
      const p = spawn(place.argv[0], place.argv.slice(1), { cwd: folder, stdio: ["ignore", "pipe", "pipe"], detached: true, env });
      k.proc = p; k.mark = its[MARK];
      const started = p.pid ? startedAt(p.pid) : null;
      if (p.pid && started) { servers.set(p.pid, started); save(); }
      let out = "", err = "", serving = false;
      const timer = setTimeout(() => reject(new Error("its server didn't start in time")), L.startMs);
      p.stderr!.on("data", (b: Buffer) => { err = (err + b.toString()).slice(-4000); });
      p.stdout!.on("data", (b: Buffer) => {
        if (serving) return; // (read and dropped, so the pipe never fills)
        out = (out + b.toString()).slice(-4000);
        const m = /http:\/\/127\.0\.0\.1:(\d+)\/\?token=([0-9a-f]{16,})\s/.exec(out);
        if (!m) return;
        serving = true; out = "";
        clearTimeout(timer);
        k.port = Number(m[1]); k.token = m[2];
        resolve();
      });
      p.on("error", (e) => { place.over(); clearTimeout(timer); reject(new Error(`${cmd[0]} couldn't be run (${(e as NodeJS.ErrnoException).code ?? "error"})`)); });
      // (a moment after: what it printed last is read by then; not "close", which waits for whatever it started)
      p.on("exit", (code, signal) => setTimeout(() => {
        clearTimeout(timer);
        const s = [saidBy(err), serving ? "" : saidBy(out)].filter(Boolean).join(" | "), how = signal ? `by ${signal}` : `with status ${code}`;
        // (its programs may be what was ended, and it with them)
        const full = (signal === "SIGKILL" || code !== 0) && place.outOfMemory();
        place.over();
        if (full) { end(k, noMemory("the kernel")); reject(new Error("ended")); return; }
        if (serving) end(k, `the kernel's process ended ${how}${s ? `: ${s}` : ""}`);
        else notStarted(k, `${cmd.join(" ")} ended ${how}${s ? `: ${s}` : ", and it printed nothing"}`);
        reject(new Error("ended"));
      }, 100));
    });
  }

  const request = (k: Kernel, method: string, what: string) => http.request({ host: "127.0.0.1", port: k.port, method, path: `/nb/notebook.ipynb/api/session/${k.session}/${what}`, headers: { cookie: `sagebrush_token=${k.token}` }, agent: false });

  /** The session's messages (it starts as this stream opens), each an event "data: JSON\n\n". */
  function listen(k: Kernel) {
    return new Promise<void>((resolve, reject) => {
      const r = (k.stream = request(k, "GET", "events"));
      // (a moment first: when the server itself ended, that says why)
      const lost = () => { setTimeout(() => { reject(new Error("its server closed the connection")); end(k, "the kernel's connection to its server ended"); }, 1000); };
      r.on("error", lost);
      r.on("response", (res) => {
        if (res.statusCode !== 200) { res.resume(); reject(new Error(`its server refused the session (${res.statusCode})`)); return; }
        resolve();
        // (buf: the event so far; at: where to look for its end; skipped: the bytes of one too large to keep)
        const dec = new StringDecoder("utf8");
        let buf = "", at = 0, skipped = 0;
        res.on("data", (b: Buffer) => {
          buf += dec.write(b);
          for (let i: number; (i = buf.indexOf("\n\n", at)) >= 0; at = 0) {
            const ev = buf.slice(0, i); buf = buf.slice(i + 2);
            if (skipped) { deliver(k, { dropped: skipped + Buffer.byteLength(ev) - 6 }); skipped = 0; continue; }
            if (!ev.startsWith("data: ")) continue;
            const text = ev.slice(6), bytes = Buffer.byteLength(text);
            if (bytes > L.messageBytes) { deliver(k, { dropped: bytes }); continue; }
            let m: unknown;
            try { m = JSON.parse(text); } catch { continue; }
            deliver(k, { m, bytes });
          }
          if (buf.length > L.messageBytes + 6) { const keep = buf.endsWith("\n") ? 1 : 0; skipped += Buffer.byteLength(buf) - keep; buf = keep ? "\n" : ""; }
          at = Math.max(0, buf.length - 1);
        });
        res.on("close", lost); res.on("error", lost);
      });
      r.end();
    });
  }

  /** Whether a device other than `device` has it open. */
  const usedByOthers = (k: Kernel, device: string) => [...k.pages.values()].some((p) => p.device !== device);

  /** One request after the ones before it (a run's message, then its interrupt: in that order). One the server doesn't
   *  take ends the kernel, and the page is told: its run would never end, and the ones after it would run without it. */
  function post(k: Kernel, what: "send" | "interrupt", body: string) {
    const bytes = Buffer.byteLength(body);
    if (k.queued + bytes > L.queueBytes) throw new KernelError("too much is waiting for this kernel: wait for it to catch up", "limit");
    k.queued += bytes;
    // (the server drops an interrupt that comes before its interpreter runs)
    k.queue = k.queue.then(() => k.ready).then(() => (what === "interrupt" ? k.up : undefined)).then(() => new Promise<void>((resolve) => {
      if (k.ended || k.broken) return resolve();
      const r = request(k, "POST", what);
      // (a moment first: when the server itself ended, that says why)
      r.on("error", () => { k.broken = true; setTimeout(() => end(k, "a message couldn't be given to its server"), 1000); resolve(); });
      r.on("response", (res) => {
        if (res.statusCode !== 200) { k.broken = true; end(k, `its server refused a message (${res.statusCode})`); }
        res.resume(); res.on("close", resolve);
      });
      r.end(body);
    })).catch(() => {}).finally(() => { k.queued -= bytes; });
  }

  /** Not running (or another device's, which is said the same way); why it ended, to the device it was of. */
  const gone = (page: Page, id: string): never => {
    const e = over.get(id), why = e?.device === page.device ? e.why : null;
    // (`why` whole as well: an error's message is cut short)
    throw new KernelError(`this kernel isn't running any more${why ? `: ${why}` : ""}`, "not_running", why ? { why } : undefined);
  };
  /** The kernel, for a connection that is with it. */
  const mine = (page: Page, id: string): Kernel => { const k = kernels.get(id); return k?.pages.has(page.id) ? k : gone(page, id); };

  const room = (page: Page) => { if ([...kernels.values()].filter((k) => k.pages.has(page.id)).length >= L.perConn) throw new KernelError(`at most ${L.perConn} notebooks run at once from one page: close one first`, "limit"); };

  const alone = (k: Kernel) => { clearTimeout(k.timer); k.timer = setTimeout(() => (o.halted?.() ? alone(k) : end(k, "its page didn't come back")), L.detachedMs); };

  return {
    /** Everything here goes on after a stop: a kernel no page is with has its whole time to be come back to. */
    goOn() { for (const k of kernels.values()) if (!k.pages.size) alone(k); },
    /** The processes of those started from devices of which `its` is so: nobody else can give one anything to run. */
    only: (its: (key: string) => boolean) => [...kernels.values()].flatMap((k) => (its(k.device) && k.proc?.pid ? [k.proc.pid] : [])),
    start(page: Page, id: string, path: string) {
      const why = o.paused?.();
      if (why) throw new KernelError(why, "restarting");
      if (kernels.has(id)) throw new KernelError("a kernel with that id is already running", "exists");
      const abs = absOf(path), no = o.place.whyNot(abs);
      if (no) throw new FsError(no, "denied");
      // (a LaTeX document's code runs as a notebook's cells do)
      if (!/[^/]\.(ipynb|tex)$/i.test(abs)) throw new KernelError("neither a notebook nor a LaTeX document: its name ends in .ipynb or .tex", "not_a_notebook");
      // (the notebook itself may not be written yet; its folder is there)
      const folder = realpathSync(dirname(abs));
      if (!statSync(folder).isDirectory()) throw new FsError("its folder isn't a folder", "not_a_folder");
      room(page);
      const { cmd, refused } = command();
      if (refused) throw new KernelError(refused, "no_program");
      if (!cmd) { const offer = program.offer(); throw new KernelError(NO_PROGRAM, "no_program", offer ? { offer } : {}); }
      // (at the host's limit: the oldest that no page is with and that runs nothing makes room)
      if (kernels.size >= L.perHost) { const old = [...kernels.values()].find((k) => !k.pages.size && !k.busy.size); if (old) end(old, "no page was open on it, and it made room for another notebook"); }
      if (kernels.size >= L.perHost) throw new KernelError(`Sagebrush runs at most ${L.perHost} notebooks at once: close one first`, "limit");
      let isUp = () => {};
      const up = new Promise<void>((r) => { isUp = r; });
      const k: Kernel = { id, path: abs, device: page.device, at: Date.now(), busy: new Set(), pages: new Map([[page.id, page]]), proc: null, port: 0, token: "", session: randomBytes(12).toString("hex"), ready: Promise.resolve(), up, isUp, queue: Promise.resolve(), queued: 0, stream: null, kept: [], keptBytes: 0, n: 0, lostTo: 0, used: false, seq: 0, ended: false };
      kernels.set(id, k);
      o.log(`[notebooks] ${abs}: kernel ${id} starting`);
      k.ready = (async () => { await serve(k, cmd, folder); if (!k.ended) await listen(k); })();
      k.ready.catch((e) => notStarted(k, (e as Error).message));
      return { id, path: abs };
    },
    /** A message for the interpreter. `seq`: the page's own number for it, 1 up: one the host had already is taken once
     *  (a page whose connection dropped sends again what wasn't answered, and nothing runs twice). */
    send(page: Page, id: string, m: unknown, seq?: number) {
      const k = mine(page, id), body = JSON.stringify(m);
      // (a page's last words that come after the next page took the kernel: that one has said they never did)
      if (seq !== undefined && [...k.pages.keys()].at(-1) !== page.id) throw new KernelError("another page has this kernel now", "taken");
      if (Buffer.byteLength(body) > L.sendBytes) throw new KernelError(`too large for the kernel (at most ${L.sendBytes >> 20} MB)`, "too_large");
      if (seq !== undefined && seq <= k.seq) return {};
      // (one before it was refused: this one waits for it, so they're never taken out of order)
      if (seq !== undefined && seq > k.seq + 1) throw new KernelError(`message ${k.seq + 1} comes first`, "out_of_order");
      post(k, "send", body);
      if (seq !== undefined) k.seq = seq;
      const { id: run, code } = m as { id?: unknown; code?: unknown };
      if (code !== undefined) { if (!k.used) try { o.used?.(page.device); } catch (e) { o.log(`[notebooks] who ran one couldn't be written down: ${(e as Error).message}`); } k.used = true; if (typeof run === "number" && k.busy.size < 10_000) k.busy.add(run); }
      return {};
    },
    interrupt(page: Page, id: string, upTo: number) { post(mine(page, id), "interrupt", JSON.stringify({ upTo })); return {}; },
    /** The same device back: the messages after `have` go first, then the answer (so once it's here, nothing is missing
     *  but what `lost` says). Another device's: as if it weren't running. */
    attach(page: Page, id: string, have: number) {
      const k = kernels.get(id);
      if (!k || k.device !== page.device) return gone(page, id);
      if (!k.pages.has(page.id)) room(page);
      clearTimeout(k.timer);
      k.pages.delete(page.id); k.pages.set(page.id, page); // (the last one: send)
      for (const x of k.kept) if (x.n > have) page.notify("kernel.msg", said(k, x));
      return { id, n: k.n, seq: k.seq, runs: [...k.busy], ...(have < k.lostTo ? { lost: true } : {}) };
    },
    /** The person's running notebooks, whichever of their browsers started them: what's listed, and stopped from any of
     *  them (`any`, said by the person). What they ran and wrote stays with the browser that has them. */
    list(page: Page) { return { kernels: [...kernels.values()].map((k) => ({ id: k.id, path: k.path, running: k.busy.size > 0, started: k.at, mine: k.device === page.device, open: k.pages.size > 0 })) }; },
    /** A file or folder was renamed or moved by one of the person's browsers: a notebook's kernel is that notebook's still. */
    moved(from: string, to: string) { for (const k of kernels.values()) if (k.path === from || k.path.startsWith(`${from}/`)) k.path = to + k.path.slice(from.length); },
    /** By any connection of its device: one whose own had dropped is on another by now. */
    stop(page: Page, id: string, any = false) {
      const k = kernels.get(id);
      if (!k || (k.device !== page.device && !any)) return { stopped: false };
      end(k, k.device === page.device ? "stopped" : "stopped from another of your browsers");
      return { stopped: true };
    },
    /** A connection closed: its kernels that no other is with wait for the device. */
    closed(connId: string) {
      for (const k of kernels.values()) if (k.pages.delete(connId) && !k.pages.size) { alone(k); }
    },
    /** A device was removed from this host: the kernels it started that nobody else uses end now. */
    deviceRemoved(device: string) {
      // (while everything is stopped, all that they ever started ends with them, and before they do: see term/terms.ts)
      if (o.halted?.()) try {
        const stay = new Set<string | undefined>(), under: number[] = [];
        for (const k of kernels.values()) if (k.device === device) { if (usedByOthers(k, device)) stay.add(k.mark); else if (k.proc?.pid) under.push(k.proc.pid); }
        endMarked(under, (m) => isOf(m, `notebooks of ${device}`) && !stay.has(m));
      } catch (e) { o.log(`[notebooks] not all that a removed device had left here was ended: ${(e as Error).message}`); }
      for (const k of [...kernels.values()]) if (k.device === device && !usedByOthers(k, device)) end(k, "the browser it was started from was removed there");
    },
    /** kernels that were given something to run, so a restart would lose their variables (release/admin.ts waits for them) */
    holding: () => [...kernels.values()].filter((k) => k.used).length,
    count: () => kernels.size,
    /** the sagebrush program installed for the person (program.ts): how it goes, begun with `start` */
    install(start: boolean) {
      const set = setHere();
      if (set) throw new KernelError(set, "no_program");
      const r = program.install(start);
      if (!r) throw new KernelError("there's no sagebrush program for this kind of computer to install", "no_program");
      return r;
    },
    stopAll(why = "Sagebrush stopped") { for (const k of [...kernels.values()]) end(k, why); },
  };
}
export type Kernels = ReturnType<typeof openKernels>;
