// Claude Code, native on the host: print mode with stream-json both ways, one long-lived process per conversation on
// the conversation's own session (--session-id the first time, --resume after). Its output becomes the page's turn
// events (turn.ts). A message sent while a turn runs is one more user line into the same process (a steer); the turn
// ends when every line sent has its result, or STEER_IDLE_MS after the last one if Claude Code answered a steer early.
// A conversation's turns run one at a time (a turn asked for while one runs waits for it), and each turn owns what its
// process writes: a turn that ends with lines still unanswered (an error, the idle wait, an interrupt) ends its process
// too, so nothing it was still owed can reach the next turn, which resumes the session in a new process.
//
// What other users of this computer must not read (the agents' token in the MCP config, the conversation's standing
// instructions) goes to Claude Code in files only this user can read (0600 in a 0700 folder), never in argv, which any
// local user can see with ps.
import { spawn, type Subprocess } from "bun";
import { chmodSync, existsSync, lstatSync, mkdirSync, readdirSync, readFileSync, realpathSync, renameSync, statSync, unlinkSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { basename, delimiter, dirname, join, resolve, sep } from "node:path";
import { Asks, claudeApproval, claudeRules, type Approve } from "./approvals.ts";
import { claudeModel } from "./claude-models.ts";
import { heldFolder } from "./folder.ts";
import { found, type In, type Keepers, type Over, type Place as LinePlace, Run } from "../keeper/run.ts";
import { CantBegin, noStartWords } from "../keeper/nostart.ts";
import { type Commands, commandsNow, holdCommands, programNow } from "./left.ts";
import { shownFile } from "./shown.ts";
import { claudeModeArgs } from "./modes.ts";
import { BUSY_FOR_MS, busyWait, GONE_MS, isBusy, noMemory, placeFor, type Place } from "../share.ts";
import { agentEnv, copyRecord, endOf, notSignedIn, steerReads, tailOf, thoughtsApart, toolBody, type Account, type Emit, type Ended, type Turn } from "./turn.ts";
import { callRow, HIDDEN_TOOLS, toolOutcome, toolWords, wasKilled } from "./tools.ts";
import { ClaudeMeter, usageEvent } from "../../../web/workspace/agent-chat/meters.mjs";

/** how long the turn waits, after a result with lines still unanswered, for Claude Code to go on: not long when it has had
 *  them all (it answered them early); when it hasn't had one, for as long as a busy machine or service may take */
const STEER_IDLE_MS = 15_000, STEER_UNREAD_MS = 10 * 60_000;
// (the streamed text not yet sent goes out at most this often)
const FLUSH_MS = 200;
// (what a long turn used so far is logged this often, so a host killed outright loses no more than that of it)
const USED_MS = 60_000;
// (a file the agent wrote is shown beside the chat with its text up to this size)

const configBase = (configDir?: string) => configDir ?? process.env.CLAUDE_CONFIG_DIR ?? join(homedir(), ".claude");
// (Claude Code names a working folder's project folder by the folder's real path, links followed, every character but a
//  letter or digit as -; a name longer than this is cut, and Claude Code adds a short hash of its own after it)
const PROJECT_NAME_MAX = 200;
const dashed = (path: string) => path.replace(/[^A-Za-z0-9]/g, "-");
const projectName = (cwd: string) => { try { return dashed(realpathSync(cwd)); } catch { return dashed(cwd); } };

/** Where Claude Code keeps a session's transcript for a working folder: projects/<the folder, every character but a
 *  letter or digit as ->/<session>.jsonl (on Windows too: C:\Users\x -> C--Users-x). For a folder whose name is longer
 *  than Claude Code keeps, its project folder is the one already there that starts with the cut name, or null if there
 *  isn't one yet (its hash isn't ours to guess). */
export const transcriptPath = (cwd: string, session: string, configDir?: string): string | null => transcriptPaths(cwd, session, configDir)[0] ?? null;
/** Every place that may be it: more than one only where folders with long names begin alike, which the hash alone tells
 *  apart. */
function transcriptPaths(cwd: string, session: string, configDir?: string): string[] {
  const projects = join(configBase(configDir), "projects"), name = projectName(cwd);
  if (name.length <= PROJECT_NAME_MAX) return [join(projects, name, `${session}.jsonl`)];
  const cut = name.slice(0, PROJECT_NAME_MAX);
  try { return readdirSync(projects).filter((d) => d.startsWith(cut + "-") && d.length > cut.length + 1).map((d) => join(projects, d, `${session}.jsonl`)); } catch { return []; }
}
/** The session's transcript wherever Claude Code put it (projects/<any>/<session>.jsonl, the newest), or null. `cwd`: the
 *  working folder, whose own is found also where the folder of them all can't be listed (and one that an older host put
 *  under the folder's path as given, where that is a link). */
export function findTranscript(session: string, configDir?: string, cwd?: string): string | null {
  if (!/^[0-9A-Za-z-]{1,64}$/.test(session)) return null;
  const projects = join(configBase(configDir), "projects");
  let best: string | null = null, at = -1;
  const look = (f: string | null) => { try { const st = f ? statSync(f) : null; if (st?.isFile() && st.mtimeMs > at) { best = f; at = st.mtimeMs; } } catch {} };
  if (cwd !== undefined) { look(transcriptPath(cwd, session, configDir)); look(join(projects, dashed(cwd), `${session}.jsonl`)); }
  try { for (const d of readdirSync(projects)) look(join(projects, d, `${session}.jsonl`)); } catch {}
  return best;
}
/** Whether what a program's folder of transcripts holds can be told: not where there is none, or it can't be listed. */
const canList = (configDir?: string) => { try { readdirSync(join(configBase(configDir), "projects")); return true; } catch { return false; } };
/** Whether a transcript has anything the person said (its first lines may be Claude Code's own). */
function hasBegun(file: string | null): boolean {
  try { return !!file && /"type":\s*"user"/.test(readFileSync(file, "utf8")); } catch { return false; }
}
/** The project folder a kept transcript came from (its name only), noted beside the host's copy: for a working folder
 *  longer than Claude Code keeps in a name, that name ends in a hash of Claude Code's own, which a new account can't
 *  find any other way. */
export const projectNote = (kept: string) => `${kept}.project`;
const PROJECT_RE = /^[A-Za-z0-9-]{1,255}$/;
/** A transcript (the host's copy, or Claude Code's own from another folder or another account), put where Claude Code
 *  looks for it, when it's newer than what's there (a new account, another working folder, or a new host restoring the
 *  conversation). False when there's nowhere it can go (never a throw). */
export function placeTranscript(from: string, cwd: string, session: string, configDir?: string): boolean {
  try {
    if (!existsSync(from)) return false;
    const to = new Set(transcriptPaths(cwd, session, configDir)), cut = projectName(cwd);
    // (a long folder: also the project folder named as where the transcript came from, if that's this folder's cut name
    //  and a hash: it may be new to this account, which may have another's that begins alike)
    if (cut.length > PROJECT_NAME_MAX) {
      const name = existsSync(projectNote(from)) ? readFileSync(projectNote(from), "utf8").trim() : basename(dirname(from));
      if (PROJECT_RE.test(name) && name.startsWith(cut.slice(0, PROJECT_NAME_MAX) + "-")) to.add(join(configBase(configDir), "projects", name, `${session}.jsonl`));
    }
    let put = false;
    // (another folder's place that can't be written keeps nothing from this one's)
    for (const f of to) try {
      mkdirSync(join(f, ".."), { recursive: true });
      if (!existsSync(f) || statSync(from).mtimeMs > statSync(f).mtimeMs) copyRecord(from, f);
      put = true;
    } catch {}
    return put;
  } catch { return false; }
}

/** Whether a folder's mode bits say only its owner can use it. On Windows they don't reflect its ACLs (a folder reads as
 *  about 0o40666 whatever its ACLs say), so there the owner check alone stands and the bits aren't read. */
export function privateMode(mode: number, platform: string = process.platform): boolean {
  return platform === "win32" || (mode & 0o077) === 0;
}

type TurnState = { emit: Emit; /** its program couldn't be started, and was given nothing: what is wrong, and what to do */ never?: string; /** the folder its program works in (the host's, or the conversation's own while it's held to a mode) */ cwd: string; /** its program had no room to start: started again in a moment (false: not any more) */ again?: () => boolean; /** a message goes into it */ steered?: (text: string, read?: () => void, ids?: string[]) => void; reads: ReturnType<typeof steerReads>; ended: boolean; limited: boolean; /** its program said it was interrupted, which the host never asks of it */ cut?: true; /** Claude Code said that it isn't signed in */ out: boolean; calls: Map<string, { at: number; tool: string; on: string; input: string }>; /** what it said it runs on, last; when it began, and when it last said what it used */ info: string; at: number; usedAt: number; end(outcome: string, message?: string, ended?: Ended): void };
/** A callback of the host's (persistence, the pool): a throw is the host's failure, never one that stops a turn. */
const safely = (f: () => void): string | null => { try { f(); return null; } catch (e: any) { return String(e?.message ?? e); } };
/** Its process, as this driver has it: its own child, or one under a keeper (keeper/run.ts). */
type Prog = { readonly pid: number; stdin: { write(s: string): unknown; flush(): unknown }; kill(signal?: number): void; exited: Promise<unknown>; exitCode: number | null; signalCode: string | null };
/** What the host's end left of a turn of a conversation: `at`, which run its events' places are of; dropped: its program was told to end. */
export type Kept = { turn: string; run: number; account: Account; note: unknown; session: string; /** what was put into it, by their ids */ steers: string[][]; dropped: boolean; /** nothing of it goes on: the computer was started anew, or its end is noted */ lost: boolean };
/** a turn's beginning, as a run's journal has it. before: what earlier turns left running ("first": there was none) */
type Begins = { in: "turn"; id: string; lines: string[]; /** the ids of what was put into the turn and is in those lines, for a program that takes it over from one that couldn't start */ put?: string[][]; account: Account; note?: unknown; before: "first" | [number, string][] | null; since: number };
type Proc = {
  p: Prog; /** it's under a keeper, and goes on without this host */ run?: Run; /** what we asked it that is still to be answered, by what for; how much was asked */ kinds: Map<string, string>; queries: number; /** its first turn hasn't begun, or is that one */ first: boolean; /** a turn that ran as the host ended is taken up again */ take?: (b: Begins, now: number) => void; readOf?: (ids: string[]) => (() => void) | undefined; place: Place; account: Account; cwd: string; opts: string; owner: TurnState | null; pending: number;
  idle: ReturnType<typeof setTimeout> | undefined; model: string | null; stale: boolean; dead: boolean;
  /** Claude Code's own /model was sent to it: it may run another model than the one it was started with */
  switched: boolean;
  /** under a keeper: what the turn asked it first, before it was given anything (none for a program just started) */
  begins?: string;
  /** what it asked the person and waits for (a mode that asks) */
  asks: Asks;
  /** what it used (meters.mjs); the thinking level it says it runs at; how it's paid for, as far as it says; and what
   *  we asked it (a control request, by its id) */
  meter: ClaudeMeter; effort: string | null; paid: "plan" | "extra" | "key" | null; asked: Map<string, (r: any) => void>;
  /** it has said anything yet but what we asked it of itself: before that, nothing of the turn has been done */
  said: boolean;
  /** what earlier turns left running, as this one began (null: not known) */
  before: Commands | null;
  // (the message streaming now: its id; per content block, the text not yet sent; the streamed text blocks' indexes in
  //  order, and how many of them a whole message has replaced so far)
  live: { id: string; buf: Map<number, string>; timer?: ReturnType<typeof setTimeout>; texts: number[]; replaced: number } | null;
};

export type ClaudeOptions = {
  /** the working folder its conversations run in; and the one of a conversation on any mode but the default (folder.ts:
   *  without this, one starts nothing) */
  cwd: string;
  heldIn?: (chat: string) => string;
  /** the program (programs.ts find()), and folders for its PATH */
  bin: () => string;
  pathDirs?: () => string[];
  /** where each conversation's private files go (default ~/.sagebrush-host-private/<chat>) */
  privateDir?: string;
  /** more folders it may use (--add-dir) */
  dirs?: string[];
  /** the conversation's MCP config (JSON), its settings (JSON), its environment, its standing instructions */
  mcp: (chat: string) => string | { text: string; /** what its tools' key is known by, never the key (tools/keys.ts): noted with its program */ key: string };
  /** under a keeper: what this conversation's log has so far is on the disk itself, when this returns */
  sync?: (chat: string) => void;
  /** under a keeper: the program that had this key has ended, or never began */
  over?: (chat: string, key: string) => void;
  settings?: (chat: string) => string;
  env?: (chat: string) => Record<string, string>;
  system: string | ((chat: string) => string);
  /** the conversation's session id, and whether Claude Code has started it; started() is called when it has */
  session: (chat: string) => { id: string; started: boolean };
  started: (chat: string) => void;
  /** the conversation's chosen model and thinking level (--model: always its exact ID, claude-models.ts; --effort), and
   *  its permission mode (modes.ts; none: every permission check bypassed) */
  opts?: (chat: string) => { model?: string; effort?: string; mode?: string };
  /** what it asks before doing it, in a mode that asks (without this, all of it is refused), and the host's own tools
   *  it needn't ask about */
  approve?: Approve;
  quiet?: readonly string[];
  /** the session's transcript after each result (the host keeps a copy), and the host's copy to put back */
  onTranscript?: (chat: string, file: string) => void;
  kept?: (chat: string) => string | null;
  /** every account's folder: a conversation the host was killed in has its newest words there, not in the host's copy */
  configDirs?: () => (string | undefined)[];
  /** what Claude Code says of the subscription's limits (its rate_limit_event's rate_limit_info) */
  onRateLimit?: (account: string, info: unknown) => void;
  /** how long a turn whose steers have no result yet may be silent after one: Claude Code has read them all, or isn't known to have */
  steerIdleMs?: number;
  steerUnreadMs?: number;
  /** a conversation's context was compacted: what its agent was told earlier may be gone from it */
  onCompact?: (chat: string) => void;
  /** its programs run under keepers, and go on while this host is stopped or started again; none: they end with it */
  keepers?: Keepers;
  /** the program's version, if it's known (a release says which are to be ended) */
  version?: () => string | null;
  /** the host's own log */
  log?: (line: string) => void;
  /** a process of its own started, or ended (the host keeps which run: agents/left.ts) */
  onProcess?: (pid: number, runs: boolean) => void;
};

export class ClaudeDriver {
  private procs = new Map<string, Proc>();
  /** every process still running, the conversation's current one or one dropped mid-turn */
  private all = new Set<Proc>();
  /** each conversation's place in line: resolved when the last turn asked for is done with the process (one that ended
   *  while still waiting passes on its own wait, so a turn after it never starts beside a running one) */
  private last = new Map<string, Promise<void>>();
  /** turns waiting their go, or for why their program ended, to end if the host stops */
  private waiting = new Set<TurnState>();
  private stopped = false;
  /** under keepers: every run whose program or folder isn't gone, by conversation, in order */
  private runs = new Map<string, Run[]>();
  constructor(private o: ClaudeOptions) { if (o.keepers) for (const r of found(o.keepers)) this.adds(r); }
  /** The conversations that have a program under a keeper that may run now. */
  kept(): Set<string> { return new Set([...this.runs].filter(([, all]) => all.some((r) => !r.old && r.below !== "now")).map(([chat]) => chat)); }
  private adds(r: Run) {
    this.runs.set(r.key, [...(this.runs.get(r.key) ?? []), r]);
    const key = r.head.data.key;
    if (typeof key === "string") r.onGone = () => { safely(() => this.o.over?.(r.key, key)); };
    void r.gone.then(() => { const all = (this.runs.get(r.key) ?? []).filter((x) => x !== r); if (all.length) this.runs.set(r.key, all); else this.runs.delete(r.key); });
  }

  // ---- under keepers: what a host that ended left, taken up again
  /** The turn a conversation's program was in as the last host ended; null: none is noted. */
  still(chat: string): Kept | null {
    const r = this.runs.get(chat)?.at(-1), b = r?.came.findLast((x) => x.in === "turn") as Begins | undefined;
    if (!r || !b) return null;
    return { turn: b.id, run: r.head.n, account: b.account, note: b.note, session: String(r.head.data.session), steers: [...(b.put ?? []), ...r.came.flatMap((x) => (x.in === "steer" && Array.isArray(x.ids) ? [x.ids as string[]] : []))], dropped: r.dropped, lost: r.old || r.ended || r.below === "now" };
  }
  /** The turn it was in, if this release doesn't let its program go on: it's ended, and that turn goes on in another. */
  floored(chat: string): string | null { const r = this.runs.get(chat)?.at(-1), k = r && !r.old && !r.ended && !r.dropped && r.below === "now" ? this.still(chat) : null; return k?.turn ?? null; }
  /** That turn goes on. `read`: what's to be done once its agent is known to have a message that was put into it. Its events
   *  come again from its beginning, each with its place: those the log has, by that, are for whoever makes something of them. */
  takeUp(chat: string, emit: Emit, o: { /** the last of those the log has */ reached?: LinePlace | null; handing?: (text: string) => string; read(ids: string[]): (() => void) | undefined }): Turn {
    const r = this.runs.get(chat)!.at(-1)!, k = this.still(chat)!, me = this.revive(chat, r, k.account);
    me.readOf = o.read;
    const t = this.begin(chat, k.turn, null, emit, k.account, o.handing, k.note, me);
    queueMicrotask(() => { if (!this.stopped) { r.replay(o.reached); this.follows(chat, r); } });
    return t;
  }
  /** Every other program goes on too, for its conversation's next turn (`its`: the session that has now; null: there's no
   *  such conversation); what was told to end does. Once, after every takeUp. */
  wake(its: (chat: string) => string | null) {
    for (const [chat, all] of [...this.runs]) for (const r of [...all]) {
      if (r.driven) continue;
      if (r !== all.at(-1) || r.dropped || r.old || r.ended || r.below !== null || its(chat) !== r.head.data.session) { if (r.below && !r.old) this.o.log?.(`[claude] ${chat}: its program (keeper or Claude Code) is below what this release lets go on: ended`); r.discard(); continue; }
      const k = this.still(chat);
      if (!k) { const me = this.revive(chat, r, r.head.data.account as Account), opened = !!r.state || r.came.length > 0; r.replay(); if (!opened) this.opens(me); this.follows(chat, r); continue; }
      // (its turn's end is in the log, and wasn't noted here: it comes to it again, and nobody is told)
      const t = this.takeUp(chat, () => {}, { read: () => undefined });
      setTimeout(() => { if (!t.ended && !this.stopped) { this.o.log?.(`[claude] ${chat}: its program goes on with a turn that is over: it's ended`); t.interrupt(); } }, 30_000).unref?.();
    }
  }
  /** The program of a turn the person stopped, as the host ended: it ends, with the commands that turn began. */
  leaveOff(chat: string) {
    const r = this.runs.get(chat)?.at(-1), b = r?.came.findLast((x) => x.in === "turn") as Begins | undefined;
    if (!r || !b || r.driven) return;
    if (!r.old) holdCommands(r.pid, b.before === "first" ? programNow(r.pid) : b.before && new Map(b.before))();
    r.discard();
  }
  /** A session going on in it: how much that had used already, before anything more is. */
  private opens(me: Proc) { this.comes(me, { in: "opened" }, () => { if (me.run!.head.data.counted) this.query(me, { subtype: "get_usage", skip_behaviors: true }, "totals"); }); }
  /** It runs once no other of its conversation is left: two would write one session. */
  private follows(chat: string, r: Run) {
    const before = (this.runs.get(chat) ?? []).filter((x) => x.head.n < r.head.n);
    if (before.length) void Promise.all(before.map((x) => x.gone)).then(() => { if (!this.stopped) r.start(); }); else r.start();
  }
  /** Its process, and what this driver knew of it as its last turn ended. */
  private revive(chat: string, run: Run, account: Account): Proc {
    const d = run.head.data as { opts: string; counted: boolean }, x = run.state as ReturnType<ClaudeDriver["restOf"]> | undefined;
    const me = this.keptProc(chat, run, { account, cwd: run.head.cwd, opts: d.opts, meter: x ? ClaudeMeter.from(x.meter) : new ClaudeMeter(d.counted) });
    if (x) {
      const { meter: _, asked, ...rest } = x;
      Object.assign(me, rest);
      for (const [id, kind] of asked) { me.kinds.set(id, kind); me.asked.set(id, this.hears(me, kind)); }
    }
    // (below what this release lets go on: it ends with its turn)
    if (run.below) me.stale = true;
    if (me.stale) this.procs.delete(chat);
    return me;
  }
  private restOf(me: Proc) {
    return { model: me.model, effort: me.effort, paid: me.paid, said: me.said, switched: me.switched, stale: me.stale, pending: me.pending, queries: me.queries, first: me.first, asked: [...me.kinds], meter: me.meter.save() };
  }
  private keptProc(chat: string, run: Run, x: Pick<Proc, "account" | "cwd" | "opts" | "meter">): Proc {
    let gone!: () => void;
    const ended = new Promise<void>((r) => (gone = r));
    const p: Prog = { get pid() { return run.pid; }, stdin: { write: (s) => run.write(s), flush() {} }, kill() { run.kill(); }, exited: ended, exitCode: null, signalCode: null };
    const place: Place = { argv: run.head.argv, get own() { return seat?.own ?? false; }, outOfMemory: () => run.fact(`memory ${run.here}`, () => Number(seat?.outOfMemory() ?? false)) === 1, noRoom: () => run.fact(`room ${run.here}`, () => Number(seat?.noRoom() ?? false)) === 1, over() {} };
    const me: Proc = {
      ...x, p, run, place, owner: null, pending: 0, idle: undefined, model: null, stale: false, dead: false, switched: false, said: false, before: null, first: true, live: null,
      asks: new Asks(this.o.approve, chat, (id) => ({ key: `${run.name}/${id}`, at: run.time(`ask:${id}`) })), effort: null, paid: null, asked: new Map(), kinds: new Map(), queries: 0,
    };
    this.procs.set(chat, me); this.all.add(me);
    // (its counts begin where this host first hears it: what was before is no news. What they said is noted, as they say it once)
    // (never told to onProcess: that's the list of what the next host is to end)
    let seat: Omit<Place, "argv"> | undefined;
    const sits = () => { const share = this.o.keepers!.share; if (!seat && share && run.pid) seat = share.place(run.cgroup ?? null); };
    run.drive({
      env: () => this.envOf(chat, x.account),
      before: () => { sits(); this.ahead(me); },
      line: (text) => { let m: any; try { m = JSON.parse(text); } catch { return; } if (m && typeof m === "object") this.heard(chat, me, m); },
      input: (what, now) => this.came(chat, me, what, now),
      rest: () => (me.owner && !me.owner.ended ? null : this.restOf(me)),
      over: (how) => { p.exitCode = how.code; p.signalCode = how.signal; seat?.over(); this.exited(chat, me, how.err, how.never); gone(); },
      sync: () => this.o.sync?.(chat),
      trouble: (why) => this.o.log?.(`[claude] ${chat}: what its program is told can't be written down yet: ${why}`),
    });
    return me;
  }
  /** Before a line of it: what the time that has passed brings. */
  private ahead(me: Proc) { const t = me.owner; if (t && !t.ended && Date.now() - t.usedAt > USED_MS) me.run!.input({ in: "used" }, () => this.used(me, t)); }
  /** What came to this driver from outside before the host's start, again. */
  private came(chat: string, me: Proc, x: In, now: number) {
    const t = me.owner;
    if (x.in === "turn") return me.take?.(x as unknown as Begins, now);
    if (x.in === "stale") { me.stale = true; return; }
    if (x.in === "opened") { if (me.run!.head.data.counted) this.query(me, { subtype: "get_usage", skip_behaviors: true }, "totals"); return; }
    if (x.in === "answer") return me.asks.given(String(x.id), x.a as "once", x.why as string | undefined);
    if (x.in === "flush") return this.flush(me);
    if (!t) return;
    if (x.in === "used") return this.used(me, t);
    if (x.in === "idle") return this.release(chat, me, t, "completed");
    if (x.in === "steer") { const ids = (x.ids as string[] | undefined) ?? []; return t.steered?.(String(x.text), me.readOf?.(ids), ids); }
  }
  /** Something that isn't its program's comes to this driver: a timer's, the person's. Under a keeper it's noted first
   *  (tried again, as long as it can't be). */
  private comes(me: Proc, x: In, f: (now: number) => void) {
    if (!me.run) return f(Date.now());
    try { me.run.input(x, f); } catch { setTimeout(() => { if (!me.dead && !this.stopped) this.comes(me, x, f); }, 1000); }
  }
  /** What's told to others, once. */
  private once(me: Proc, f: () => void) { if (me.run) me.run.once(f); else f(); }

  /** Whether the conversation's process is running. */
  running(chat: string) { return this.procs.has(chat); }

  private kill(me: Proc) { me.dead = true; me.asks.end(); this.all.delete(me); try { me.p.kill(9); } catch {} }
  /** The process stops being the conversation's (the next turn starts a new one), and ends. */
  private retire(chat: string, me: Proc) { if (this.procs.get(chat) === me) this.procs.delete(chat); this.kill(me); }

  /** A model was chosen for the conversation (chat.set): a process that Claude Code's own /model switched ends (now if
   *  idle, else when its turn ends), so the next turn runs the chosen one, even the one it was started with. Comparing
   *  the chosen model with the one it was started with alone wouldn't see that switch. */
  modelChosen(chat: string) { if (this.procs.get(chat)?.switched) this.drop(chat); }
  /** The conversation's process ends (Clear, a switch): now if idle, else when its turn ends. */
  drop(chat: string) {
    const me = this.procs.get(chat);
    if (!me) return;
    this.procs.delete(chat);
    if (me.owner) this.comes(me, { in: "stale" }, () => { me.stale = true; }); else this.kill(me);
  }
  /** Every conversation's process on this sign-in ends, as drop() does. */
  dropAccount(id: string) { for (const [chat, me] of [...this.procs]) if (me.account.id === id) this.drop(chat); }
  /** Every process ends now, a dropped one finishing its turn too, and every turn running or waiting ends interrupted
   *  (the host is stopping): nothing is delivered after. */
  stopAll() {
    this.stopped = true;
    // (under keepers: nothing of one that waits is noted, so the next start begins it)
    if (!this.o.keepers) for (const t of [...this.waiting]) t.end("interrupted");
    this.waiting.clear();
    this.procs.clear();
    // (under a keeper it goes on, with its turn: the next start takes it up)
    for (const all of this.runs.values()) for (const r of all) r.leave();
    for (const me of [...this.all]) if (me.run) { this.all.delete(me); clearTimeout(me.idle); clearTimeout(me.live?.timer); }
    for (const me of [...this.all]) { const t = me.owner; me.owner = null; this.kill(me); t?.end("interrupted"); }
  }

  private privateFile(chat: string, name: string, text: string): string {
    const dir = join(this.o.privateDir ?? join(homedir(), ".sagebrush-host-private"), chat.replace(/[^A-Za-z0-9_-]/g, "_"));
    mkdirSync(dir, { recursive: true, mode: 0o700 });
    // (only a real folder of this user's, made private: never one someone else made, or a link to one (checked before
    //  anything is changed through it))
    const refuse = () => { throw new Error(`${dir} isn't this user's private folder: not writing the conversation's private files there`); };
    const st = lstatSync(dir);
    if (!st.isDirectory() || (process.getuid && st.uid !== process.getuid())) refuse();
    try { chmodSync(dir, 0o700); } catch {}
    if (!privateMode(lstatSync(dir).mode)) refuse();
    const f = join(dir, name);
    // (never through a link left there: a new file, created exclusively, renamed into place)
    const tmp = `${f}.${process.pid}.part`;
    try { unlinkSync(tmp); } catch {}
    writeFileSync(tmp, text, { mode: 0o600, flag: "wx" });
    renameSync(tmp, f);
    return f;
  }

  private envOf(chat: string, account: Account): Record<string, string> {
    const dirs = this.o.pathDirs?.() ?? [];
    return Object.fromEntries(Object.entries({
      ...agentEnv(), ...(this.o.env?.(chat) ?? {}), DISABLE_AUTOUPDATER: "1",
      // (one memory: the person's, which this host keeps and their other agents read; not Claude Code's own beside it)
      CLAUDE_CODE_DISABLE_AUTO_MEMORY: "1",
      // (how long it waits for the host's tools to start: on a busy machine they're late, not missing)
      MCP_TIMEOUT: process.env.MCP_TIMEOUT ?? "300000",
      ...(dirs.length ? { PATH: [...dirs, process.env.PATH ?? ""].join(delimiter) } : {}),
      ...(account.configDir ? { CLAUDE_CONFIG_DIR: account.configDir } : {}),
    } as Record<string, string | undefined>).filter((x): x is [string, string] => x[1] !== undefined));
  }

  private ensure(chat: string, account: Account): Proc {
    const have = this.procs.get(chat);
    // (the standing instructions are per conversation and rarely change; a change, like another model or thinking level,
    //  or mode, restarts the process on the same session)
    const system = typeof this.o.system === "function" ? this.o.system(chat) : this.o.system;
    // (always an exact model ID: the saved one's line's current model, or the default (claude-models.ts), never an alias
    //  Claude Code resolves on its own, so the model the person sees is the one that runs)
    const o = this.o.opts?.(chat) ?? {}, cwd = o.mode === undefined ? this.o.cwd : heldFolder(this.o.heldIn, chat);
    const model = claudeModel(o.model), opts = `${model}/${o.effort ?? ""}/${o.mode ?? ""}/${cwd}/${system.length}:${Bun.hash(system)}`;
    if (have && have.account.id === account.id && have.opts === opts) return have;
    if (have) this.drop(chat);
    // (one this host doesn't know throws: nothing starts)
    const mode = claudeModeArgs(o.mode, this.o.quiet ?? []);
    const s = this.o.session(chat);
    // (there before its transcripts are looked for: their folder is named by its real path)
    mkdirSync(cwd, { recursive: true });
    // (the newest there is: the host's copy; or Claude Code's own, which is in another place when it last ran in another
    //  folder, and has more than the copy after a turn that was cut short, or that a host was killed in; or another
    //  account's, when that ran it last)
    const from: { f: string; at: number }[] = [], may = (f: string | null) => { try { if (f) from.push({ f, at: statSync(f).mtimeMs }); } catch {} };
    if (s.started && this.o.kept) may(this.o.kept(chat));
    // (this account's own too where the start wasn't noted: an older host may have put it under a linked folder's given path)
    const mine = findTranscript(s.id, account.configDir, cwd);
    if (s.started ? this.o.kept : hasBegun(mine)) may(mine);
    for (const d of new Set((this.o.configDirs?.() ?? []).map((c) => configBase(c)))) {
      const f = d === configBase(account.configDir) ? null : findTranscript(s.id, d, cwd);
      if (f && (s.started || hasBegun(f))) may(f);
    }
    from.sort((a, b) => b.at - a.at).some((x) => placeTranscript(x.f, cwd, s.id, account.configDir));
    // (the host may have been killed before it could note that Claude Code began the session: it goes on, for the same id
    //  can't begin another; or before Claude Code wrote anything of it: there's nothing to go on with, and it begins again)
    const file = findTranscript(s.id, account.configDir, cwd), began = s.started ? !!file || !canList(account.configDir) : hasBegun(file);
    if (s.started && !began) safely(() => this.o.onCompact?.(chat));
    const mcp = this.o.mcp(chat), key = typeof mcp === "string" ? undefined : mcp.key;
    const args = [
      "-p", "--input-format", "stream-json", "--output-format", "stream-json", "--verbose", "--include-partial-messages", ...mode,
      "--mcp-config", this.privateFile(chat, "mcp.json", typeof mcp === "string" ? mcp : mcp.text),
      ...(this.o.settings ? ["--settings", this.privateFile(chat, "settings.json", this.o.settings(chat))] : []),
      "--append-system-prompt-file", this.privateFile(chat, "system.txt", system),
      ...(this.o.dirs ?? []).flatMap((d) => ["--add-dir", d]),
      ...(began ? ["--resume", s.id] : ["--session-id", s.id]),
      "--model", model, ...(o.effort ? ["--effort", o.effort] : []),
    ];
    const its = { account, cwd, opts };
    if (this.o.keepers) {
      // (one from before this host's start that nobody has taken up by now isn't for this conversation any more)
      for (const r of this.runs.get(chat) ?? []) if (!r.driven) r.discard();
      let run: Run;
      // (its version is known once it's found)
      try { const bin = this.o.bin(); run = new Run(this.o.keepers, { key: chat, n: Math.max(Date.now(), (this.runs.get(chat)?.at(-1)?.head.n ?? 0) + 1), program: "claude", version: this.o.version?.() ?? null, argv: [bin, ...args], cwd, data: { ...its, session: s.id, counted: began, ...(key ? { key } : {}) } }); }
      catch (e) { if (key) safely(() => this.o.over?.(chat, key)); throw e; }
      const me = this.keptProc(chat, run, { ...its, meter: new ClaudeMeter(began) });
      this.adds(run);
      this.opens(me);
      this.follows(chat, run);
      return me;
    }
    const env = this.envOf(chat, account);
    const place = placeFor([this.o.bin(), ...args], env, cwd);
    let p: Subprocess<"pipe", "pipe", "pipe">;
    try { p = spawn(place.argv, { cwd, stdin: "pipe", stdout: "pipe", stderr: "pipe", env }); } catch (e) { place.over(); throw e; }
    void p.exited.then(() => place.over());
    const me: Proc = { ...its, p, place, first: false, kinds: new Map(), queries: 0, owner: null, pending: 0, idle: undefined, model: null, stale: false, dead: false, switched: false, said: false, before: programNow(p.pid), live: null, asks: new Asks(this.o.approve, chat), meter: new ClaudeMeter(began), effort: null, paid: null, asked: new Map() };
    this.procs.set(chat, me);
    this.all.add(me);
    this.o.onProcess?.(p.pid, true);
    void p.exited.then(() => this.o.onProcess?.(p.pid, false));
    // (a session going on: how much it had used already, before anything more is)
    if (began) this.query(me, { subtype: "get_usage", skip_behaviors: true }, "totals");
    let errTail = "";
    const errDone = (async () => { for await (const b of p.stderr) errTail = (errTail + new TextDecoder().decode(b)).slice(-4000); })().catch(() => {});
    (async () => {
      const dec = new TextDecoder();
      let buf = "";
      for await (const b of p.stdout) {
        buf += dec.decode(b, { stream: true });
        for (let i; (i = buf.indexOf("\n")) >= 0;) {
          const line = buf.slice(0, i); buf = buf.slice(i + 1);
          if (!line.trim()) continue;
          let m: any; try { m = JSON.parse(line); } catch { continue; }
          this.heard(chat, me, m);
        }
      }
      this.all.delete(me);
      me.asks.end();
      if (this.procs.get(chat) === me) this.procs.delete(chat);
      const t = me.owner; me.owner = null;
      if (me.dead || !t || t.ended) return;
      // (the host may stop meanwhile, as when its service is stopped, its agents with it: the turn has an end then too)
      this.waiting.add(t);
      const over = await Promise.race([p.exited, Bun.sleep(2000)]) !== undefined;
      await Promise.race([errDone, Bun.sleep(500)]);
      if (over && p.signalCode === "SIGKILL" && place.outOfMemory()) return t.end("error", noMemory("Claude Code"), { by: "program", why: "memory" });
      // (the machine had no room for its processes as it started, or for its file, being written: it has some later)
      if (!me.said && (isBusy(errTail) || place.noRoom()) && t.again?.()) return;
      // (one that never said anything, and wasn't ended by a signal, couldn't start: it never had the message)
      const ended = endOf(p);
      t.end("error", tailOf(errTail, "Claude Code stopped."), me.said || ended.why === "signal" ? ended : undefined);
    })().catch(() => {});
    return me;
  }

  /** A line of its output. */
  private heard(chat: string, me: Proc, m: any) {
    if (m.type !== "control_response") me.said = true;
    // (one line's handling never stops the reading: a throw is logged as the turn's, and the next line is read)
    try { if (!me.dead) this.line(chat, me, m); }
    catch (e: any) {
      const t = me.owner, why = String(e?.message ?? e).slice(0, 2000);
      // (a result's handling failing still ends its turn: never one left waiting)
      if (t && !t.ended && m?.type === "result") this.release(chat, me, t, "error", why);
      else t?.emit({ type: "turn_error", code: "host", message: why });
    }
  }
  /** One under a keeper has ended, and all it said was read. */
  private exited(chat: string, me: Proc, err: string, never?: Over["never"]) {
    this.all.delete(me);
    me.asks.end();
    clearTimeout(me.idle);
    if (this.procs.get(chat) === me) this.procs.delete(chat);
    const t = me.owner; me.owner = null;
    if (me.dead || !t || t.ended) return;
    if (never) { t.never = noStartWords("Claude Code", never); return t.end("error"); }
    if (me.p.signalCode === "SIGKILL" && me.place.outOfMemory()) return t.end("error", noMemory("Claude Code"), { by: "program", why: "memory" });
    if (!me.said && (isBusy(err) || me.place.noRoom()) && t.again?.()) return;
    const ended = endOf(me.p);
    t.end("error", tailOf(err, "Claude Code stopped."), me.said || ended.why === "signal" ? ended : undefined);
  }

  private queries = 0;
  /** What's made of its answers, by what they were asked for. */
  private hears(me: Proc, kind: string): (r: any) => void {
    if (kind === "totals") return (r) => me.meter.totals(r?.session?.model_usage);
    return (r) => {
      const a = r?.applied;
      if (!a) return;
      if (typeof a.model === "string") me.model ??= a.model.slice(0, 64);
      me.effort = typeof a.effort === "string" ? a.effort.slice(0, 16) : null;
      this.runsOn(me, me.owner);
    };
  }
  /** Ask Claude Code something of itself: no turn of its own, and nothing waits for it (one too old to know it says so). */
  private query(me: Proc, request: Record<string, unknown>, then: "totals" | "settings" | ((r: any) => void)) {
    const id = `host-${me.run ? ++me.queries : ++this.queries}`;
    if (typeof then === "string") me.kinds.set(id, then);
    me.asked.set(id, typeof then === "string" ? this.hears(me, then) : then);
    try { me.p.stdin.write(JSON.stringify({ type: "control_request", request_id: id, request }) + "\n"); me.p.stdin.flush(); } catch {}
    return id;
  }
  /** What the turn runs on, said when it's known and when it changes. */
  private runsOn(me: Proc, t: TurnState | null) {
    if (!t || t.ended || !me.model) return;
    const e = { type: "turn_info", model: me.model, ...(me.effort ? { effort: me.effort } : {}) }, s = JSON.stringify(e);
    if (t.info !== s) { t.info = s; t.emit(e); }
  }
  /** What the turn used, so far or (`over`) in all. */
  private used(me: Proc, t: TurnState, over = false) {
    const list = over ? me.meter.end(me.model, me.effort) : me.meter.soFar(me.model, me.effort), e = usageEvent(list, { duration_ms: Date.now() - t.at, paid: me.paid });
    t.usedAt = Date.now();
    if (e) t.emit(e);
  }

  private line(chat: string, me: Proc, m: any) {
    if (m.type === "control_response") { const id = String(m.response?.request_id), f = me.asked.get(id); me.asked.delete(id); me.kinds.delete(id); if (f && m.response?.subtype === "success") f(m.response.response); return; }
    me.meter.note(m);
    if (m.type === "rate_limit_event") {
      me.paid = m.rate_limit_info?.isUsingOverage === true ? "extra" : "plan";
      this.once(me, () => safely(() => this.o.onRateLimit?.(me.account.id, m.rate_limit_info)));
      if (m.rate_limit_info?.status === "rejected" && me.owner) me.owner.limited = true;
      return;
    }
    if (m.type === "system" && m.subtype === "compact_boundary") { this.once(me, () => safely(() => this.o.onCompact?.(chat))); return; }
    if (m.type === "system" && m.subtype === "init") {
      if (typeof m.model === "string") { me.model = m.model.slice(0, 64); this.runsOn(me, me.owner); }
      // (a key of the person's pays for each request; none: their subscription, unless this host is set to go elsewhere)
      if (typeof m.apiKeySource === "string") me.paid = m.apiKeySource !== "none" && m.apiKeySource !== "oauth" ? "key" : me.paid ?? (Object.keys(agentEnv()).some((k) => /^(ANTHROPIC_(BASE_URL|AUTH_TOKEN)|CLAUDE_CODE_USE_)/.test(k)) ? null : "plan");
      const bad = safely(() => this.o.started(chat));
      if (!bad) me.run?.place(); else me.owner?.emit({ type: "turn_error", code: "persist", message: `Couldn't keep that the conversation's session started: ${bad}`.slice(0, 2000) });
    }
    // (counted whether or not a turn waits for it: what Claude Code did between two turns is the next one's)
    if (m.type === "result") me.meter.result(m, me.model, me.effort);
    const t = me.owner;
    if (m.type === "control_cancel_request") return me.asks.cancel(String(m.request_id));
    if (m.type === "control_request") return this.asked(chat, me, m);
    if (!t || t.ended) return;
    // (what it said while there was no host is read only now: what comes before its answer to what this turn asked it first was
    //  said before it had the turn, and is no part of it)
    if (me.begins && me.asked.has(me.begins)) return;
    clearTimeout(me.idle);
    if (!me.run && Date.now() - t.usedAt > USED_MS) this.used(me, t);
    // (the reply's words as they're written: partial messages, sent in batches; the whole message, when it comes,
    //  replaces them as revision 2, so nothing is shown twice)
    if (m.type === "stream_event" && m.event) {
      const ev = m.event;
      if (ev.type === "message_start") { if (!m.parent_tool_use_id) t.reads.request(); this.flush(me); me.live = { id: String(ev.message?.id ?? `m${Date.now()}`), buf: new Map(), texts: [], replaced: 0 }; }
      else if (ev.type === "content_block_delta" && ev.delta?.type === "text_delta" && me.live) {
        t.reads.work();
        const k = Number(ev.index ?? 0), id = `${me.live.id}:${k}`;
        if (!me.live.texts.includes(k)) { me.live.texts.push(k); t.emit({ type: "message_revised", message: id, revision: 1 }); }
        me.live.buf.set(k, (me.live.buf.get(k) ?? "") + String(ev.delta.text ?? ""));
        me.live.timer ??= setTimeout(() => { if (!me.run || me.live?.buf.size) this.comes(me, { in: "flush" }, () => this.flush(me)); }, FLUSH_MS);
      } else if (ev.type === "message_stop") this.flush(me);
      return;
    }
    // (its own words for a sign-in it doesn't have: the turn's end says it, once. A key given to the host as it started
    //  is no sign-in: what it says of that is shown)
    if (m.type === "assistant" && m.error === "authentication_failed" && !/api[ -]key/i.test(JSON.stringify(m.message?.content ?? ""))) { t.out = true; return; }
    if (m.type === "assistant" && Array.isArray(m.message?.content)) {
      t.out = false;
      t.reads.work();
      this.flush(me);
      const L = me.live && me.live.id === String(m.message.id) ? me.live : null;
      for (const [k, c] of m.message.content.entries()) {
        if (c.type === "text" && c.text) {
          // (the whole text replaces the streamed text block it is, matched by order: Claude Code sends a message's
          //  blocks one message each, so a block's index here isn't its index in the stream)
          const at = L && L.replaced < L.texts.length ? L.texts[L.replaced++] : null;
          const id = `${m.message.id ?? "m"}:${at ?? `w${k}`}`, rev = at !== null ? 2 : 1;
          t.emit({ type: "message_revised", message: id, revision: rev });
          t.emit({ type: "text_delta", message: id, revision: rev, text: c.text });
        } else if (c.type === "thinking" && c.thinking) t.emit({ type: "thinking_delta", text: c.thinking });
        else if (c.type === "tool_use" && !HIDDEN_TOOLS.has(c.name)) this.toolStarted(me, t, c.id, c.name, JSON.stringify(c.input ?? {}));
      }
    } else if (m.type === "user" && Array.isArray(m.message?.content)) {
      for (const c of m.message.content) if (c.type === "tool_result") this.toolFinished(me, t, c.tool_use_id, !c.is_error, typeof c.content === "string" ? c.content : (c.content ?? []).map((x: any) => x?.text ?? "").join(""));
      if (!m.parent_tool_use_id) t.reads.step();
      // (an interrupt it was sent by something else here (SIGINT): it says the person did it, gives its result and ends.
      //  The host's own way to stop it is to end it, so this is never the person's Stop)
      if (!m.parent_tool_use_id && m.message.content.some((c: any) => c.type === "text" && String(c.text).startsWith("[Request interrupted by user"))) t.cut = true;
    } else if (m.type === "result") {
      t.reads.next();
      me.pending = Math.max(0, me.pending - 1);
      // (the session's transcript, kept by the host, before the turn ends: a failure to keep it is said, never a hang)
      if (this.o.onTranscript) {
        const bad = safely(() => {
          const f = findTranscript(this.o.session(chat).id, me.account.configDir);
          if (!f) return;
          this.o.onTranscript!(chat, f);
          const kept = this.o.kept?.(chat);
          if (kept) writeFileSync(projectNote(kept), basename(join(f, "..")) + "\n", { mode: 0o600 });
        });
        if (!bad) me.run?.place(); else t.emit({ type: "turn_error", code: "persist", message: `Couldn't keep Claude Code's transcript: ${bad}`.slice(0, 2000) });
      }
      // (its program is on its way out: the next turn has another)
      if (t.cut) { me.stale = true; this.release(chat, me, t, "error", "Something on this computer interrupted Claude Code.", { by: "program", why: "signal" }); }
      // (its process ends with it: the next one reads the sign-in anew)
      else if (m.is_error && t.out) { me.stale = true; this.release(chat, me, t, "error"); }
      else if (m.is_error) this.release(chat, me, t, "error", String(m.result ?? m.subtype ?? "error"));
      else if (me.pending === 0) this.release(chat, me, t, "completed");
      else this.idleOut(chat, me, t);
    }
  }

  /** A result came with lines still unanswered: silent from now on, the turn ends; but never while Claude Code waits for
   *  the person's answer, however long they take. */
  private idleOut(chat: string, me: Proc, t: TurnState) {
    const ms = t.reads.waits() ? this.o.steerUnreadMs ?? STEER_UNREAD_MS : this.o.steerIdleMs ?? STEER_IDLE_MS;
    me.idle = setTimeout(() => {
      if (me.owner !== t) return;
      if (me.asks.waited(ms)) this.idleOut(chat, me, t); else this.comes(me, { in: "idle" }, () => { if (me.owner === t) this.release(chat, me, t, "completed"); });
    }, ms);
  }

  /** Claude Code asks before it uses a tool (a mode that asks): the person decides, and it waits. With no turn running
   *  (something it left running asks) no one is asked, and it's refused. */
  private asked(chat: string, me: Proc, m: any) {
    const id = String(m.request_id), r = m.request;
    const reply = (response: unknown) => { if (me.dead) return; try { me.p.stdin.write(JSON.stringify({ type: "control_response", response: { request_id: id, ...(response as object) } }) + "\n"); me.p.stdin.flush(); } catch {} };
    if (r?.subtype !== "can_use_tool") return reply({ subtype: "error", error: "not supported here" });
    if (me.owner && !me.owner.ended) clearTimeout(me.idle);
    let now = true;
    me.asks.ask(id, me.owner && !me.owner.ended ? claudeApproval(r) : null, (a, why) => {
      // (the person's comes on its own)
      const say = (f: () => void) => (now ? f() : this.comes(me, { in: "answer", id, a, ...(why === undefined ? {} : { why }) }, f)), rules = a === "chat" ? claudeRules(r) : null;
      say(() => reply({ subtype: "success", response: a === "no" ? { behavior: "deny", message: why } : { behavior: "allow", updatedInput: r.input, ...(rules ? { updatedPermissions: [rules] } : {}) } }));
    });
    now = false;
  }

  /** The turn ends. Its process stays the conversation's only if it owes nothing more (every line answered) and wasn't
   *  dropped; else it ends, so a late answer can't reach the next turn. */
  private release(chat: string, me: Proc, t: TurnState, outcome: string, message?: string, ended?: Ended) {
    clearTimeout(me.idle);
    // (something it left running may still ask: refused)
    me.asks.refuse();
    if (me.owner === t) me.owner = null;
    // (under a keeper its program is told to end after the turn's end is said: that's noted for good)
    const over = me.pending > 0 || me.stale;
    if (me.run) { t.end(outcome, message, ended); if (over) this.retire(chat, me); return; }
    if (over) this.retire(chat, me);
    t.end(outcome, message, ended);
  }

  /** The streamed text not yet sent, as one text_delta per content block. */
  private flush(me: Proc) {
    const L = me.live, t = me.owner;
    if (!L) return;
    clearTimeout(L.timer); L.timer = undefined;
    if (t && !t.ended) for (const [k, text] of L.buf) if (text) t.emit({ type: "text_delta", message: `${L.id}:${k}`, revision: 1, text });
    L.buf.clear();
  }

  private toolStarted(me: Proc, t: TurnState, id: string, tool: string, input: string) {
    if (t.calls.has(id)) return;
    const [what, on] = toolWords(tool, input);
    t.calls.set(id, { at: me.run ? me.run.time(`call:${id}`) : Date.now(), tool, on, input });
    t.emit({ type: "tool_call_started", call: id, tool: what, name: what, summary: on.slice(0, 200), input: input.slice(0, 16384) });
  }
  private toolFinished(me: Proc, t: TurnState, id: string, ok: boolean, output: string) {
    const c = t.calls.get(id);
    if (!c) return;
    const line = callRow(c.on, wasKilled(output) && me.place.outOfMemory() ? noMemory("it") : null, toolOutcome(c.tool, output, ok), ok);
    t.emit({ type: "tool_call_finished", call: id, status: ok ? "ok" : "error", summary: line, ...toolBody(c.input, output), duration_ms: Date.now() - c.at });
    if (ok && /^(Write|Edit|MultiEdit|NotebookEdit)$/.test(c.tool)) { const ev = this.artifact(t, c.input); if (ev) t.emit(ev); else me.run?.place(); }
  }

  /** A file the agent wrote in the folder it works in, or the host's working folder, shown beside the chat (its text, as
   *  it is now). Only a real file inside one of them: never through a link the agent made to a file elsewhere. One not in
   *  the host's is named by its whole path (`file`). */
  private artifact(t: TurnState, input: string): Parameters<Emit>[0] | null {
    let path: unknown;
    try { const a = JSON.parse(input); path = a.file_path ?? a.notebook_path; } catch {}
    if (typeof path !== "string") return null;
    let root: string, own: string, abs: string;
    try { root = realpathSync(this.o.cwd); own = realpathSync(t.cwd); abs = realpathSync(resolve(t.cwd, path)); } catch { return null; }
    const inside = (dir: string) => abs.startsWith(dir + sep);
    if (!inside(root) && !inside(own)) return null;
    return (shownFile(abs, root) as Parameters<Emit>[0] | null | undefined) ?? null;
  }

  private write(me: Proc, text: string) {
    if (/^\s*\/model(\s|$)/.test(text)) me.switched = true;
    me.p.stdin.write(JSON.stringify({ type: "user", message: { role: "user", content: text } }) + "\n");
    me.p.stdin.flush();
  }

  /** A turn: `prompt` to the conversation's process, its events to `emit`. A turn asked for while another runs in the
   *  same conversation waits for it to end. `handing`: called just before a session is given it. */
  turn(chat: string, turnId: string, prompt: string, emit: Emit, account: Account = { id: "default" }, _anew?: () => string, handing?: (text: string) => string, /** kept with it (still) */ note?: unknown): Turn { return this.begin(chat, turnId, prompt, emit, account, handing, note); }

  /** `prompt` null: `taken` is its program, where this turn goes on after a start. */
  private begin(chat: string, turnId: string, prompt: string | null, emit: Emit, account: Account, handing?: (text: string) => string, note?: unknown, taken?: Proc): Turn {
    const to = emit;
    emit = thoughtsApart((e) => to(me?.run && began ? { ...e, ...(e.error ? { error: { ...(e.error as object), at: me.run.place() satisfies LinePlace } } : {}), at: me.run.place() satisfies LinePlace } : e));
    let finish!: (o: string) => void;
    const done = new Promise<string>((r) => (finish = r));
    let me: Proc | null = null, began = false;
    const self = this;
    let freeSlot!: () => void;
    const slot = new Promise<void>((r) => (freeSlot = r));
    const before = this.last.get(chat);
    const t: TurnState = {
      emit, cwd: this.o.cwd, reads: steerReads(), ended: false, limited: false, out: false, calls: new Map(), info: "", at: 0, usedAt: 0,
      end(outcome, message, ended) {
        if (t.ended) return;
        // (its own process's, also one just ended for it: never what another turn's used)
        if (me && began) self.used(me, t, true);
        t.ended = true;
        self.waiting.delete(t);
        if (began || !before) freeSlot(); else void before.then(freeSlot, freeSlot);
        const error = outcome !== "error" ? null : t.never ? { type: "model_prep", state: "failed", program: "Claude Code", text: t.never } : t.out ? notSignedIn("claude", account.id) : { type: "turn_error", code: "claude", message: String(message ?? "Claude Code's turn failed.").slice(0, 2000) };
        // (under a keeper the two are written at once: the host may be killed between any two lines of a log)
        if (error && !self.o.keepers) emit(error);
        emit({ type: "turn_finished", outcome, ...(error && self.o.keepers ? { error } : {}), ...(ended ? { ended } : {}) });
        finish(outcome);
      },
    };
    const begin = () => {
      if (t.ended) return;
      self.waiting.delete(t);
      if (self.stopped) return t.end("interrupted");
      began = true;
      since = t.at = t.usedAt = Date.now();
      emit({ type: "turn_started" });
      run();
    };
    // (a machine with no room for another process just now has some later: the turn starts late)
    let tries = 0, since = 0, handed = false;
    /** what was sent to it, till it says something: sent again to the next one if this one couldn't start */
    let lines = prompt === null ? [] : [prompt], put: string[][] = [];
    t.again = () => {
      if (t.ended || self.stopped || Date.now() - since > BUSY_FOR_MS) return false;
      me = null;
      self.waiting.add(t);
      setTimeout(run, busyWait(tries++));
      return true;
    };
    const run = () => {
      self.waiting.delete(t);
      if (t.ended) return;
      try { me = self.ensure(chat, account); }
      catch (e: any) {
        if (isBusy(e) && t.again!()) return;
        if (e instanceof CantBegin) t.never = noStartWords("Claude Code", e.why);
        return t.end("error", `Couldn't start Claude Code: ${e?.message ?? e}`);
      }
      me.owner = t; t.cwd = me.cwd;
      if (me.run) return kept(me);
      if (me.said) me.before = commandsNow(me.p.pid);
      self.runsOn(me, t);
      const p = me;
      self.query(p, { subtype: "get_settings" }, "settings");
      me.pending += lines.length;
      try { if (!handed) { handed = true; lines[0] = handing?.(lines[0]) ?? lines[0]; } for (const l of lines) self.write(me, l); } catch (e: any) {
        // (it's gone before it said anything: its end, read in a moment, says why, and whether it's to start again)
        const its = me;
        setTimeout(() => { if (me === its && its.owner === t) self.release(chat, its, t, "error", `Couldn't reach Claude Code: ${e?.message ?? e}`); }, its.said ? 0 : GONE_MS);
      }
    };
    /** Under a keeper: what it's given is noted whole, with what this driver needs to go on with it after a start. */
    const kept = (p: Proc) => {
      p.owner = null;
      try {
        if (!handed && lines.length) { handed = true; lines[0] = handing?.(lines[0]) ?? lines[0]; }
        const now = p.said ? commandsNow(p.p.pid) : null;
        const b: Begins = { in: "turn", id: turnId, lines, ...(put.length ? { put } : {}), account, ...(note === undefined ? {} : { note }), before: p.said ? now && [...now] : "first", since };
        p.run!.turn(b as unknown as In, self.restOf(p), () => takes(p, b));
      } catch (e: any) { p.owner = null; t.end("error", `Couldn't reach Claude Code: ${e?.message ?? e}`); }
    };
    const takes = (p: Proc, b: Begins) => {
      p.owner = t; t.cwd = p.cwd;
      p.first = b.before === "first"; p.before = Array.isArray(b.before) ? new Map(b.before) : null;
      self.runsOn(p, t);
      const asks = self.query(p, { subtype: "get_settings" }, "settings"); p.begins = p.said ? asks : undefined;
      p.pending += b.lines.length;
      for (const l of b.lines) self.write(p, l);
    };
    t.steered = (text, read, ids) => {
      const p = me!;
      p.pending++;
      clearTimeout(p.idle);
      self.write(p, text);
      if (!p.said) { lines.push(text); if (ids?.length) put.push(ids); }
      t.reads.add(read);
    };
    this.last.set(chat, slot);
    void slot.then(() => { if (this.last.get(chat) === slot) this.last.delete(chat); });
    if (before) { this.waiting.add(t); void before.then(begin, begin); } else if (taken) {
      me = taken; began = handed = true; t.cwd = me.cwd;
      taken.take = (b, now) => { lines = b.lines; put = [...(b.put ?? [])]; for (const ids of put) t.reads.add(taken.readOf?.(ids)); since = b.since; t.at = b.since; t.usedAt = now; takes(taken, b); };
    } else begin();
    const canSteer = () => { const p = me; return !(t.ended || !began || !p || p.owner !== t || p.dead); };
    return {
      id: turnId,
      get ended() { return t.ended; },
      get limited() { return t.limited; },
      canSteer: () => canSteer(),
      steer(text: string, read?: () => void, _person?: boolean | null, ids?: string[]) {
        const p = me;
        if (!p || !canSteer()) return false;
        if (p.run) { try { p.run.input({ in: "steer", text, ...(ids ? { ids } : {}) }, () => t.steered!(text, read, ids)); return true; } catch { return false; } }
        p.pending++;
        clearTimeout(p.idle);
        try { self.write(p, text); } catch { p.pending--; return false; }
        if (!p.said) lines.push(text);
        t.reads.add(read);
        return true;
      },
      // (only this turn's own process, and only while this turn runs: a late interrupt never touches a later turn; the
      //  commands it began first, for they'd go on without it)
      interrupt() {
        if (t.ended) return;
        const p = me;
        if (p && p.owner === t) {
          p.owner = null;
          // (noted first: a host that ends now has it end all the same)
          if (p.run) safely(() => p.run!.stop());
          holdCommands(p.p.pid, p.before ?? (p.run && p.first ? programNow(p.p.pid) : null))(); self.retire(chat, p);
        }
        t.end("interrupted");
      },
      done,
    };
  }
}
