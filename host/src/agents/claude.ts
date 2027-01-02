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
import { inOwnRoom } from "../state-file.ts";
import { homedir } from "node:os";
import { basename, delimiter, dirname, join, resolve, sep } from "node:path";
import { Asks, claudeApproval, claudeRules, type Approve } from "./approvals.ts";
import { claudeModel } from "./claude-models.ts";
import { heldFolder } from "./folder.ts";
import { type Line, linesAfter, type Mark, markOf, settled, short } from "./given.ts";
import { inParts } from "./parts.ts";
import { type Commands, commandsNow, holdCommands, programNow } from "./left.ts";
import { shownFile } from "./shown.ts";
import { claudeModeArgs } from "./modes.ts";
import { limitWindows } from "../pool.ts";
import { plainName } from "./record-packed.ts";
import { BUSY_FOR_MS, busyWait, GONE_MS, isBusy, noMemory, placeFor, type Place } from "../share.ts";
import { agentEnv, BACK_MS, copyRecord, endOf, GONE, notSignedIn, noWayBack, steerReads, tailOf, thoughtsApart, toolBody, type Account, type Emit, type Ended, type Spot, type Turn, type WentBack } from "./turn.ts";
import { callRow, HIDDEN_TOOLS, toolOutcome, toolWords, wasKilled } from "./tools.ts";
import { ClaudeMeter, usageEvent } from "../../../web/workspace/agent-chat/meters.mjs";
import { claudeEnd, type EndKind } from "../../../web/workspace/agent-chat/turn-end.ts";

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
/** Whether what a program's folder of transcripts holds can be told: not where it can't be listed. One that isn't there
 *  holds nothing. */
const canList = (configDir?: string) => { try { readdirSync(join(configBase(configDir), "projects")); return true; } catch (e) { return (e as NodeJS.ErrnoException).code === "ENOENT"; } };
/** What Claude Code says when it's to go on with a session it has no transcript of; where that has no message at which it's to
 *  go on; and of an option it doesn't know. */
const NO_SESSION_RE = /No conversation found with session ID/, NO_PLACE_RE = /No message found with message\.uuid/, NO_OPTION_RE = /unknown option/i;
const isGone = (s: string) => NO_SESSION_RE.test(s) || NO_PLACE_RE.test(s);
/** Claude Code removes its transcripts that are older than this many days (30, where nothing says another number), as one
 *  of its sessions begins: also of a chat that nobody wrote in for that long. Nearly never, for what the host starts; but
 *  the person's own number stays, in whichever settings file of theirs it is (the host's would go before it). */
const KEEP_DAYS = 3650;
export function keepsRecords(configDir: string | undefined, cwd: string): { cleanupPeriodDays?: number } {
  const theirs = [join(configBase(configDir), "settings.json"), join(cwd, ".claude", "settings.json"), join(cwd, ".claude", "settings.local.json")]
    .some((f) => { try { return JSON.parse(readFileSync(f, "utf8"))?.cleanupPeriodDays !== undefined; } catch { return false; } });
  return theirs ? {} : { cleanupPeriodDays: KEEP_DAYS };
}
/** Whether a transcript has anything the person said (its first lines may be Claude Code's own). */
function hasBegun(file: string | null): boolean {
  try { return !!file && /"type":\s*"user"/.test(readFileSync(file, "utf8")); } catch { return false; }
}
/** The project folder a kept transcript came from (its name only), noted beside the host's copy: for a working folder
 *  longer than Claude Code keeps in a name, that name ends in a hash of Claude Code's own, which a new account can't
 *  find any other way. */
export const projectNote = (kept: string) => `${plainName(kept)}.project`;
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

type TurnState = { emit: Emit; /** the folder its program works in (the host's, or the conversation's own while it's held to a mode) */ cwd: string; /** its program had no room to start: started again in a moment (false: not any more) */ again?: () => boolean; /** the session it was to go on with isn't there: begun again in a new one (false: it can't) */ anew?: () => boolean; reads: ReturnType<typeof steerReads>; ended: boolean; limited: boolean; /** its program said it was interrupted, which the host never asks of it */ cut?: true; /** Claude Code said that it isn't signed in */ out: boolean; /** the error its last message had; why its result was one (turn-end.ts) */ fault?: string; kind?: EndKind; calls: Map<string, { at: number; tool: string; on: string; input: string }>; /** what it said it runs on, last; when it began, and when it last said what it used */ info: string; at: number; usedAt: number; end(outcome: string, message?: string, ended?: Ended): void };
/** A callback of the host's (persistence, the pool): a throw is the host's failure, never one that stops a turn. */
const safely = (f: () => void): string | null => { try { f(); return null; } catch (e: any) { return String(e?.message ?? e); } };
/** What a line of a transcript says for given.ts. A prompt is a user's line, or one that was put into a running turn; what's
 *  waiting to be ("queue-operation") isn't had yet. */
export function lineOf(l: any): Line | Line[] | null {
  const text = (c: unknown): string => (typeof c === "string" ? c : Array.isArray(c) ? c.map((b: any) => (b?.type === "text" && typeof b.text === "string" ? b.text : "")).join("\n") : "");
  const at = Date.parse(l?.timestamp), did: Line = { did: true, ...(Number.isFinite(at) ? { at } : {}) };
  if (l?.isSidechain === true) return null;
  if (l?.type === "attachment") return l.attachment?.type === "queued_command" && l.attachment.commandMode !== "task-notification" ? { said: text(l.attachment.prompt) } : null;
  if (l?.type === "assistant") return did;
  if (l?.type === "system") return l.subtype === "compact_boundary" ? { anew: true } : null;
  if (l?.type !== "user" || l.isMeta === true || l.isCompactSummary === true) return null;
  const c = l.message?.content, said = text(c);
  return Array.isArray(c) && c.some((b: any) => b?.type === "tool_result") ? (said.trim() ? [did, { said }] : did) : { said };
}

const LIMITS_MS = 60_000;
type Proc = {
  p: Subprocess<"pipe", "pipe", "pipe">; place: Place; session: string; account: Account; cwd: string; opts: string; owner: TurnState | null; pending: number;
  idle: ReturnType<typeof setTimeout> | undefined; model: string | null; stale: boolean; dead: boolean;
  /** Claude Code's own /model was sent to it: it may run another model than the one it was started with */
  switched: boolean;
  /** what it asked the person and waits for (a mode that asks) */
  asks: Asks;
  /** what it used (meters.mjs); the thinking level it says it runs at; how it's paid for, as far as it says; and what
   *  we asked it (a control request, by its id) */
  meter: ClaudeMeter; effort: string | null; paid: "plan" | "extra" | "key" | null; asked: Map<string, (r: any) => void>;
  /** how many helpers (subagents) and other things it runs in the background, by its own word. They live in this very process, so they aren't among its commands */
  behind?: number;
  /** the last message of its own agent's: where its session stands */
  spot?: string;
  /** once it has ended: the last it said on its error output */
  ended?: Promise<string>;
  /** what its answer said of its limits, till it's known whether a key pays */
  early?: unknown;
  /** it has said anything yet but what we asked it of itself: before that, nothing of the turn has been done */
  said: boolean;
  /** it was started to go on with a session, and has done nothing yet: only then does it say that there's none */
  resuming: boolean;
  /** what earlier turns left running, as this one began (null: not known) */
  before: Commands | null;
  // (the message streaming now: its id; per content block, the text not yet sent; the streamed text blocks' indexes in
  //  order, and how many of them a whole message has replaced so far)
  live: { id: string; buf: Map<number, string>; timer?: ReturnType<typeof setTimeout>; texts: number[]; replaced: number } | null;
};

/** The first line of a reply of the main agent's own: a subagent's, or a result with nothing before it, isn't one. */
const beginsReply = (m: any): boolean => !m.parent_tool_use_id && (m.type === "stream_event" && m.event?.type === "message_start" || m.type === "assistant" && Array.isArray(m.message?.content) && !m.error);

export type ClaudeOptions = {
  /** Claude Code began a reply with no turn: work it left running has finished, and it goes on by itself. The host opens
   *  a turn for it (`adopt`, before this returns), or doesn't: then what it does is dropped, but for what it used. */
  onOwn?: (chat: string, account: Account) => void;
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
  mcp: (chat: string) => string;
  settings?: (chat: string) => string;
  env?: (chat: string) => Record<string, string>;
  system: string | ((chat: string) => string);
  /** the conversation's session id, and whether Claude Code has started it; started() is called when it has */
  session: (chat: string) => { id: string; started: boolean; /** it goes on from there, and hasn't begun yet (back) */ from?: Spot };
  started: (chat: string) => void;
  /** Claude Code no longer has the session it had started: from when this returns, `session` is a new one */
  onLost?: (chat: string) => void;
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
  /** a process of its own started, or ended (the host keeps which run: agents/left.ts) */
  onProcess?: (pid: number, runs: boolean) => void;
  /** false: its agents don't get what the person connected to their Claude account (asked as each program starts) */
  connectors?: () => boolean;
  /** false: Remote Control can't be on in what it starts, whatever the settings there say. Else as they say (asked as above) */
  remote?: () => boolean;
};

export class ClaudeDriver {
  private procs = new Map<string, Proc>();
  /** every process still running, the conversation's current one or one dropped mid-turn */
  private all = new Set<Proc>();
  /** those whose program hasn't ended yet, also once they're told to */
  private living = new Set<Proc>();
  /** each conversation's place in line: resolved when the last turn asked for is done with the process (one that ended
   *  while still waiting passes on its own wait, so a turn after it never starts beside a running one) */
  private last = new Map<string, Promise<void>>();
  /** turns waiting their go, or for why their program ended, to end if the host stops */
  private waiting = new Set<TurnState>();
  private stopped = false;
  constructor(private o: ClaudeOptions) {}

  /** Whether the conversation's process is running. */
  running(chat: string) { return this.procs.has(chat); }
  /** Whether its idle process still runs something it began (a server, a build, a helper of its own): that would lose its agent with it. One that
   *  can't be told counts. */
  holds(chat: string) { const me = this.procs.get(chat), c = me && commandsNow(me.p.pid); return !!me && (!!me.behind || !c || c.size > 1); }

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
    if (me.owner) me.stale = true; else this.kill(me);
  }
  /** Every conversation's process on this sign-in ends, as drop() does. */
  dropAccount(id: string) { for (const [chat, me] of [...this.procs]) if (me.account.id === id) this.drop(chat); }
  /** Every process ends now, a dropped one finishing its turn too, and every turn running or waiting ends interrupted
   *  (the host is stopping): nothing is delivered after. */
  stopAll() {
    this.stopped = true;
    for (const t of [...this.waiting]) t.end("interrupted");
    this.waiting.clear();
    this.procs.clear();
    for (const me of [...this.all]) { const t = this.letGo(me); this.kill(me); t?.end("interrupted"); }
  }

  private privateFile(chat: string, name: string, text: string): string {
    const dir = join(this.o.privateDir ?? join(homedir(), ".sagebrush-host-private"), chat.replace(/[^A-Za-z0-9_-]/g, "_"));
    inOwnRoom(dir, () => mkdirSync(dir, { recursive: true, mode: 0o700 }));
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
    inOwnRoom(tmp, () => { try { unlinkSync(tmp); } catch {} writeFileSync(tmp, text, { mode: 0o600, flag: "wx" }); }, Buffer.byteLength(text));
    renameSync(tmp, f);
    return f;
  }

  /** Its session is gone: what its agent was told in it is too. Why the conversation couldn't get a new one, if so. */
  private lost(chat: string) { return safely(() => { if (!this.o.onLost) return this.o.onCompact?.(chat); this.o.onLost(chat); this.renewed.add(chat); }); }
  /** whose next prompt has to be made again, as it goes to a new session */
  private renewed = new Set<string>();

  private ensure(chat: string, account: Account): Proc {
    const have = this.procs.get(chat);
    // (the standing instructions are per conversation and rarely change; a change, like another model or thinking level,
    //  or mode, restarts the process on the same session)
    const system = typeof this.o.system === "function" ? this.o.system(chat) : this.o.system;
    // (always an exact model ID: the saved one's line's current model, or the default (claude-models.ts), never an alias
    //  Claude Code resolves on its own, so the model the person sees is the one that runs)
    const o = this.o.opts?.(chat) ?? {}, cwd = o.mode === undefined ? this.o.cwd : heldFolder(this.o.heldIn, chat);
    const model = claudeModel(o.model), opts = `${model}/${o.effort ?? ""}/${o.mode ?? ""}/${cwd}/${this.o.connectors?.() ?? true}/${this.o.remote?.() ?? true}/${system.length}:${Bun.hash(system)}`;
    if (have && have.account.id === account.id && have.opts === opts) return have;
    if (have) this.drop(chat);
    // (one this host doesn't know throws: nothing starts)
    const mode = claudeModeArgs(o.mode, this.o.quiet ?? []);
    let s: { id: string; started: boolean; from?: Spot } = this.going.get(chat) ?? this.o.session(chat);
    // (there before its transcripts are looked for: their folder is named by its real path)
    mkdirSync(cwd, { recursive: true });
    // (the newest there is: the host's copy; or Claude Code's own, which is in another place when it last ran in another
    //  folder, and has more than the copy after a turn that was cut short, or that a host was killed in; or another
    //  account's, when that ran it last)
    const bring = (id: string, started: boolean, own = true) => {
      const from: { f: string; at: number }[] = [], may = (f: string | null) => { try { if (f) from.push({ f, at: statSync(f).mtimeMs }); } catch {} };
      if (started && own && this.o.kept) may(this.o.kept(chat));
      // (this account's own too where the start wasn't noted: an older host may have put it under a linked folder's given path)
      const mine = findTranscript(id, account.configDir, cwd);
      if (started ? this.o.kept : hasBegun(mine)) may(mine);
      for (const d of new Set((this.o.configDirs?.() ?? []).map((c) => configBase(c)))) {
        const f = d === configBase(account.configDir) ? null : findTranscript(id, d, cwd);
        if (f && (started || hasBegun(f))) may(f);
      }
      from.sort((a, b) => b.at - a.at).some((x) => placeTranscript(x.f, cwd, id, account.configDir));
    };
    bring(s.id, s.started && !s.from);
    // (the host may have been killed before it could note that Claude Code began the session: it goes on, for the same id
    //  can't begin another; or before Claude Code wrote anything of it: there's nothing to go on with, and it begins again)
    const file = findTranscript(s.id, account.configDir, cwd), began = s.started && !s.from ? !!file || !canList(account.configDir) : hasBegun(file);
    // (it goes on from another one: Claude Code copies that, up to there, as its first message comes)
    let spot = began ? undefined : s.from;
    // (from the session where that turn ran, if that's still there: one that began from another has nothing from before the last
    //  summary up to there. The host's copy is never that session's, and mustn't be put in its place)
    if (spot?.of !== undefined && spot.of !== spot.in) { bring(spot.of, true, false); if (findTranscript(spot.of, account.configDir, cwd)) spot = { in: spot.of, id: spot.id }; }
    const first = spot !== undefined && spot !== s.from;
    if (spot && !first) { bring(spot.in, true); if (!findTranscript(spot.in, account.configDir, cwd) && canList(account.configDir)) { if (this.going.has(chat)) throw new Error(GONE); spot = undefined; } }
    if ((s.started || s.from) && !began && !spot) { this.lost(chat); s = this.o.session(chat); }
    const settings = JSON.stringify({ ...keepsRecords(account.configDir, cwd), ...(this.o.settings ? JSON.parse(this.o.settings(chat)) : {}), ...(this.o.remote?.() === false ? { disableRemoteControl: true } : {}) });
    const args = [
      "-p", "--input-format", "stream-json", "--output-format", "stream-json", "--verbose", "--include-partial-messages", ...mode,
      "--mcp-config", this.privateFile(chat, "mcp.json", this.o.mcp(chat)),
      ...(settings === "{}" ? [] : ["--settings", this.privateFile(chat, "settings.json", settings)]),
      "--append-system-prompt-file", this.privateFile(chat, "system.txt", system),
      ...(this.o.dirs ?? []).flatMap((d) => ["--add-dir", d]),
      ...(began ? ["--resume", s.id] : [...(spot ? ["--resume", spot.in, "--resume-session-at", spot.id, "--fork-session"] : []), "--session-id", s.id]),
      "--model", model, ...(o.effort ? ["--effort", o.effort] : []),
    ];
    const dirs = this.o.pathDirs?.() ?? [];
    const env: Record<string, string | undefined> = {
      ...agentEnv(), ...(this.o.env?.(chat) ?? {}), DISABLE_AUTOUPDATER: "1", CLAUDE_CODE_DISABLE_FILE_MENTIONS: "1",
      // (one memory: the person's, which this host keeps and their other agents read; not Claude Code's own beside it)
      CLAUDE_CODE_DISABLE_AUTO_MEMORY: "1",
      // (the person's own servers there stay, and the host's)
      ...(this.o.connectors?.() === false ? { ENABLE_CLAUDEAI_MCP_SERVERS: "false" } : {}),
      // (how long it waits for the host's tools to start: on a busy machine they're late, not missing)
      MCP_TIMEOUT: process.env.MCP_TIMEOUT ?? "300000",
      ...(dirs.length ? { PATH: [...dirs, process.env.PATH ?? ""].join(delimiter) } : {}),
      ...(account.configDir ? { CLAUDE_CONFIG_DIR: account.configDir } : {}),
    };
    const place = placeFor([this.o.bin(), ...args], env, cwd);
    let p: Proc["p"];
    try { p = spawn(place.argv, { cwd, stdin: "pipe", stdout: "pipe", stderr: "pipe", env }); } catch (e) { place.over(); throw e; }
    void p.exited.then(() => place.over());
    const me: Proc = { p, place, session: s.id, account, cwd, opts, owner: null, pending: 0, idle: undefined, model: null, stale: false, dead: false, switched: false, said: false, resuming: began || !!spot, before: programNow(p.pid), live: null, asks: new Asks(this.o.approve, chat), meter: new ClaudeMeter(began || !!spot), effort: null, paid: null, asked: new Map() };
    this.procs.set(chat, me);
    this.all.add(me); this.living.add(me);
    this.o.onProcess?.(p.pid, true);
    void p.exited.then(() => { this.living.delete(me); this.o.onProcess?.(p.pid, false); });
    // (a session going on: how much it had used already, before anything more is)
    if (began || spot) this.limitsAt.set(account.configDir ?? "", Date.now());
    if (began || spot) this.query(me, { subtype: "get_usage", skip_behaviors: true }, (r) => { me.meter.totals(r?.session?.model_usage); if (me.paid === null) me.early = r; else this.limits(me, r); });
    let errTail = "";
    const errDone = (async () => { for await (const b of p.stderr) errTail = (errTail + new TextDecoder().decode(b)).slice(-4000); })().catch(() => {});
    me.ended = p.exited.then(() => Promise.race([errDone, new Promise((r) => setTimeout(r, 500))])).then(() => errTail);
    (async () => {
      const dec = new TextDecoder();
      let buf = "";
      for await (const b of p.stdout) {
        buf += dec.decode(b, { stream: true });
        for (let i; (i = buf.indexOf("\n")) >= 0;) {
          const line = buf.slice(0, i); buf = buf.slice(i + 1);
          if (!line.trim()) continue;
          let m: any; try { m = JSON.parse(line); } catch { continue; }
          if (m.type !== "control_response") me.said = true;
          const its = me.owner;
          // (one line's handling never stops the reading: a throw is logged as the turn's, and the next line is read)
          try { if (!me.dead) this.line(chat, me, m); }
          catch (e: any) {
            const t = me.owner, why = String(e?.message ?? e).slice(0, 2000);
            // (a result's handling failing still ends its turn: never one left waiting)
            if (t && !t.ended && m?.type === "result") this.release(chat, me, t, "error", why);
            else t?.emit({ type: "turn_error", code: "host", message: why });
          }
          // (its turn ended with that line, and the next one may begin a reply of its own already: that's a turn's too, once
          //  all that waits for this one's end has run)
          if (its?.ended) await new Promise((r) => setImmediate(r));
        }
      }
      this.all.delete(me);
      me.asks.end();
      if (this.procs.get(chat) === me) this.procs.delete(chat);
      const t = this.letGo(me);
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
      if (me.resuming && isGone(errTail) && t.anew?.()) return;
      t.end("error", tailOf(errTail, "Claude Code stopped."), me.said || ended.why === "signal" ? ended : undefined);
    })().catch(() => {});
    return me;
  }

  private queries = 0;
  /** Ask Claude Code something of itself: no turn of its own, and nothing waits for it (one too old to know it says so). */
  private query(me: Proc, request: Record<string, unknown>, then: (r: any) => void) {
    const id = `host-${++this.queries}`;
    me.asked.set(id, then);
    try { me.p.stdin.write(JSON.stringify({ type: "control_request", request_id: id, request }) + "\n"); me.p.stdin.flush(); } catch {}
  }
  /** How much of the subscription is used, from its answer to get_usage (utilization in percent, resets_at as ISO time): to
   *  onRateLimit as rate_limit_event says it, but with no status. A limit hit is told, and lifted, by that event alone:
   *  the week of one model may be full while the whole week isn't. */
  private limits(me: Proc, r: any) {
    if (me.paid === "key") return;
    for (const w of limitWindows(r?.rate_limits)) safely(() => this.o.onRateLimit?.(me.account.id, w));
  }
  /** when each sign-in (by its folder) was last asked how much of it is used */
  private limitsAt = new Map<string, number>();
  /** Asked as a turn ends, at most once in this long for a sign-in, whichever chats use it (Claude Code asks its server for
   *  it), never of a key, and not while it waits for the person's answer. One that fails is let go: the numbers stay as they were. */
  private askLimits(me: Proc) {
    const now = Date.now(), at = me.account.configDir ?? "";
    if (me.paid === "key" || me.asks.waited(0) || now - (this.limitsAt.get(at) ?? 0) < LIMITS_MS) return;
    this.limitsAt.set(at, now);
    this.query(me, { subtype: "get_usage", skip_behaviors: true }, (r) => this.limits(me, r));
  }
  /** What the turn runs on, said when it's known and when it changes. */
  private runsOn(me: Proc, t: TurnState | null) {
    if (!t || t.ended || !me.model) return;
    const e = { type: "turn_info", model: me.model, ...(me.effort ? { effort: me.effort } : {}) }, s = JSON.stringify(e);
    if (t.info !== s) { t.info = s; t.emit(e); }
  }
  /** What the turn used, so far or (`over`) in all. */
  private used(me: Proc, t: TurnState, over = false) {
    const list = over ? me.meter.end(me.model, me.effort) : me.meter.soFar(me.model, me.effort), e = usageEvent(list, { duration_ms: Date.now() - t.at, paid: me.paid, context: me.meter.context });
    t.usedAt = Date.now();
    if (e) t.emit(e);
  }

  private line(chat: string, me: Proc, m: any) {
    if (m.type === "control_response") { const id = String(m.response?.request_id), f = me.asked.get(id); me.asked.delete(id); if (f && m.response?.subtype === "success") f(m.response.response); return; }
    // (the only thing it says then, and it ends: nothing was done)
    if (me.resuming && m.type === "result" && m.is_error && !(m.num_turns > 0) && (m.startup_failure_reason === "resume_target_not_found" || Array.isArray(m.errors) && m.errors.some((e: unknown) => isGone(String(e)))) && me.owner?.anew?.()) return;
    if (["assistant", "stream_event", "user", "control_request", "result"].includes(m.type)) me.resuming = false;
    me.meter.note(m);
    if (m.type === "rate_limit_event") {
      me.paid = m.rate_limit_info?.isUsingOverage === true ? "extra" : "plan";
      safely(() => this.o.onRateLimit?.(me.account.id, m.rate_limit_info));
      if (m.rate_limit_info?.status === "rejected" && me.owner) me.owner.limited = true;
      return;
    }
    // (each names all there are now, so none has to be counted up or down. ambient: Claude Code's own, or a watch)
    if (m.type === "system" && m.subtype === "background_tasks_changed") { me.behind = Array.isArray(m.tasks) ? m.tasks.filter((t: any) => t?.ambient !== true).length : 0; return; }
    if (m.type === "system" && m.subtype === "compact_boundary") { me.meter.context = null; safely(() => this.o.onCompact?.(chat)); return; }
    if (m.type === "system" && m.subtype === "init") {
      if (typeof m.model === "string") { me.model = m.model.slice(0, 64); this.runsOn(me, me.owner); }
      // (a key of the person's pays for each request; none: their subscription, unless this host is set to go elsewhere)
      if (typeof m.apiKeySource === "string") me.paid = m.apiKeySource !== "none" && m.apiKeySource !== "oauth" ? "key" : me.paid ?? (Object.keys(agentEnv()).some((k) => /^(ANTHROPIC_(BASE_URL|AUTH_TOKEN)|CLAUDE_CODE_USE_)/.test(k)) ? null : "plan");
      if (me.early && me.paid) { this.limits(me, me.early); me.early = undefined; }
      const bad = safely(() => this.o.started(chat));
      if (bad) me.owner?.emit({ type: "turn_error", code: "persist", message: `Couldn't keep that the conversation's session started: ${bad}`.slice(0, 2000) });
    }
    // (counted whether or not a turn waits for it: what Claude Code did between two turns is the next one's)
    if (m.type === "result") { me.meter.result(m, me.model, me.effort); this.askLimits(me); }
    let t = me.owner;
    if (m.type === "control_cancel_request") return me.asks.cancel(String(m.request_id));
    if (m.type === "control_request") return this.asked(chat, me, m);
    if (!t || t.ended) {
      if (!beginsReply(m) || me.dead || me.stale || this.stopped || this.last.has(chat) || !this.o.onOwn || this.procs.get(chat) !== me) return;
      safely(() => this.o.onOwn!(chat, me.account));
      t = me.owner;
      if (!t || t.ended) return;
    }
    clearTimeout(me.idle);
    if (Date.now() - t.usedAt > USED_MS) this.used(me, t);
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
        me.live.timer ??= setTimeout(() => this.flush(me), FLUSH_MS);
      } else if (ev.type === "message_stop") this.flush(me);
      return;
    }
    // (its own words for a sign-in it doesn't have: the turn's end says it, once. A key given to the host as it started
    //  is no sign-in: what it says of that is shown)
    if (m.type === "assistant" && m.error === "authentication_failed" && !/api[ -]key/i.test(JSON.stringify(m.message?.content ?? ""))) { t.out = true; return; }
    if (m.type === "assistant" && Array.isArray(m.message?.content)) {
      t.out = false;
      t.fault = typeof m.error === "string" ? m.error : undefined;
      if (typeof m.uuid === "string" && !m.parent_tool_use_id && !m.error) me.spot = m.uuid;
      t.reads.work();
      this.flush(me);
      const L = me.live && me.live.id === String(m.message.id) ? me.live : null;
      for (const [k, c] of m.message.content.entries()) {
        if (c.type === "text" && c.text) {
          // (the whole text replaces the streamed text block it is, matched by order: Claude Code sends a message's
          //  blocks one message each, so a block's index here isn't its index in the stream)
          const at = L && L.replaced < L.texts.length ? L.texts[L.replaced++] : null;
          const id = `${m.message.id ?? "m"}:${at ?? `w${k}`}`, rev = at !== null ? 2 : 1;
          // (its program's own words for what went wrong are no answer)
          const notice = t.fault !== undefined && m.message.model === "<synthetic>" ? { notice: true } : {};
          t.emit({ type: "message_revised", message: id, revision: rev, ...notice });
          t.emit({ type: "text_delta", message: id, revision: rev, text: c.text, ...notice });
        } else if (c.type === "thinking" && c.thinking) t.emit({ type: "thinking_delta", text: c.thinking });
        else if (c.type === "tool_use" && !HIDDEN_TOOLS.has(c.name)) this.toolStarted(t, c.id, c.name, JSON.stringify(c.input ?? {}));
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
          if (kept) inOwnRoom(kept, () => writeFileSync(projectNote(kept), basename(join(f, "..")) + "\n", { mode: 0o600 }));
        });
        if (bad) t.emit({ type: "turn_error", code: "persist", message: `Couldn't keep Claude Code's transcript: ${bad}`.slice(0, 2000) });
      }
      // (its program is on its way out: the next turn has another)
      if (t.cut) { me.stale = true; this.release(chat, me, t, "error", "Something outside Sagebrush interrupted Claude Code.", { by: "program", why: "signal" }); }
      // (its process ends with it: the next one reads the sign-in anew)
      else if (m.is_error && t.out) { me.stale = true; this.release(chat, me, t, "error"); }
      // (the provider's filter: Claude Code can count that as an answer)
      else if (m.is_error || m.stop_reason === "refusal" && me.pending === 0) {
        const words = String(m.result ?? m.subtype ?? "error"), kind = claudeEnd({ error: t.fault, status: m.api_error_status, stop: m.stop_reason, words });
        t.kind = kind === "unknown" && t.limited ? "limit" : kind;
        this.release(chat, me, t, "error", words);
      }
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
      if (me.asks.waited(ms)) this.idleOut(chat, me, t); else this.release(chat, me, t, "completed");
    }, ms);
  }

  /** Claude Code asks before it uses a tool (a mode that asks): the person decides, and it waits. With no turn running
   *  (something it left running asks) no one is asked, and it's refused. */
  private asked(chat: string, me: Proc, m: any) {
    const id = String(m.request_id), r = m.request;
    const reply = (response: unknown) => { if (me.dead) return; try { me.p.stdin.write(JSON.stringify({ type: "control_response", response: { request_id: id, ...(response as object) } }) + "\n"); me.p.stdin.flush(); } catch {} };
    if (r?.subtype !== "can_use_tool") return reply({ subtype: "error", error: "not supported here" });
    if (me.owner && !me.owner.ended) clearTimeout(me.idle);
    me.asks.ask(id, me.owner && !me.owner.ended ? claudeApproval(r) : null, (a, why) => {
      const rules = a === "chat" ? claudeRules(r) : null;
      reply({ subtype: "success", response: a === "no" ? { behavior: "deny", message: why } : { behavior: "allow", updatedInput: r.input, ...(rules ? { updatedPermissions: [rules] } : {}) } });
    });
  }

  /** The turn ends. Its process stays the conversation's only if it owes nothing more (every line answered) and wasn't
   *  dropped; else it ends, so a late answer can't reach the next turn. */
  private release(chat: string, me: Proc, t: TurnState, outcome: string, message?: string, ended?: Ended) {
    clearTimeout(me.idle);
    // (something it left running may still ask: refused)
    me.asks.refuse();
    if (me.owner === t) this.letGo(me);
    if (me.pending > 0 || me.stale) this.retire(chat, me);
    t.end(outcome, message, ended);
  }

  /** Its turn is over for a process: what the turn has had of a reply so far is written first. */
  private letGo(me: Proc): TurnState | null {
    const t = me.owner;
    safely(() => this.flush(me));
    me.owner = null;
    return t;
  }

  /** The streamed text not yet sent, as one text_delta per content block. */
  private flush(me: Proc) {
    const L = me.live, t = me.owner;
    if (!L) return;
    clearTimeout(L.timer); L.timer = undefined;
    if (t && !t.ended) for (const [k, text] of L.buf) if (text) t.emit({ type: "text_delta", message: `${L.id}:${k}`, revision: 1, text });
    L.buf.clear();
  }

  private toolStarted(t: TurnState, id: string, tool: string, input: string) {
    if (t.calls.has(id)) return;
    const [what, on] = toolWords(tool, input);
    t.calls.set(id, { at: Date.now(), tool, on, input });
    t.emit({ type: "tool_call_started", call: id, tool: what, name: what, summary: on.slice(0, 200), input: input.slice(0, 16384) });
  }
  private toolFinished(me: Proc, t: TurnState, id: string, ok: boolean, output: string) {
    const c = t.calls.get(id);
    if (!c) return;
    const line = callRow(c.on, wasKilled(output) && me.place.outOfMemory() ? noMemory("it") : null, toolOutcome(c.tool, output, ok), ok);
    t.emit({ type: "tool_call_finished", call: id, status: ok ? "ok" : "error", summary: line, ...toolBody(c.input, output), duration_ms: Date.now() - c.at });
    if (ok && /^(Write|Edit|MultiEdit|NotebookEdit)$/.test(c.tool)) this.artifact(t, c.input);
  }

  /** A file the agent wrote in the folder it works in, or the host's working folder, shown beside the chat (its text, as
   *  it is now). Only a real file inside one of them: never through a link the agent made to a file elsewhere. One not in
   *  the host's is named by its whole path (`file`). */
  private artifact(t: TurnState, input: string) {
    let path: unknown;
    try { const a = JSON.parse(input); path = a.file_path ?? a.notebook_path; } catch {}
    if (typeof path !== "string") return;
    let root: string, own: string, abs: string;
    try { root = realpathSync(this.o.cwd); own = realpathSync(t.cwd); abs = realpathSync(resolve(t.cwd, path)); } catch { return; }
    const inside = (dir: string) => abs.startsWith(dir + sep);
    if (!inside(root) && !inside(own)) return;
    const ev = shownFile(abs, root);
    if (ev) t.emit(ev as Parameters<typeof t.emit>[0]);
  }

  /** What a conversation's agent is given next is this command of the person's, and nothing else. */
  commandIs(chat: string, text: string) { this.commands.set(chat, text); }
  private commands = new Map<string, string>();
  private write(chat: string, me: Proc, text: string) {
    if (/^\s*\/model(\s|$)/.test(text)) me.switched = true;
    me.p.stdin.write(JSON.stringify({ type: "user", message: { role: "user", content: this.commands.get(chat) === text ? text : inParts(text) } }) + "\n");
    me.p.stdin.flush();
  }

  /** Where the session's transcript ends now, noted before the agent is given anything (given.ts); null: that can't be told. */
  mark(chat: string): Mark | null {
    const p = this.procs.get(chat), { id, from } = this.o.session(chat);
    if (!p) return null;
    try { const m = markOf({ id, in: configBase(p.account.configDir), file: findTranscript(id, p.account.configDir, p.cwd) }); return from && m.f === undefined ? { ...m, from: from.id } : m; } catch { return null; }
  }
  /** What that transcript says after a mark; null while its program runs (`live`: also then, for what's there already), or where it can't be told. */
  after(p: Mark, live = false): Line[] | null | "none" {
    if (!live && !this.ended(p)) return null;
    const f = this.record(p);
    // (it had none then: whatever there is now is all of it)
    if (f === null || f === "") return f === null ? null : "none";
    // (…but for what it copied from another, first of all: that says nothing of what came since)
    let copied = p.f === undefined && p.from !== undefined;
    const l = linesAfter(f, p.f === undefined ? 0 : p.size, (x) => (copied ? ((copied = x.uuid !== p.from && x.forkedFrom?.messageUuid !== p.from), null) : lineOf(x)), live);
    return copied ? null : l;
  }
  /** What it says after a mark as far as it's written now, its program running or not: what's there the agent has. */
  seen(p: Mark): Line[] | null { const l = this.after(p, true); return Array.isArray(l) ? l : null; }
  /** The host is stopping (stopAll): whether that transcript is on the disk as it stays (given.ts, settled). */
  settled(p: Mark, until: number): boolean { const f = this.record(p); return f !== null && settled(this.of(p).map((x) => x.p.pid), f || null, until); }
  /** (one that was told to end does, in a moment) */
  private ended(p: Mark) { const l = this.of(p); return l.every((x) => x.dead) && settled(l.map((x) => x.p.pid), null, Date.now() + 500); }
  private of(p: Mark) { return [...this.living].filter((x) => x.session === p.id); }
  /** A mark's transcript; "": there's none, nor was there one then; null: that can't be told. */
  private record(p: Mark): string | null {
    const dir = [...new Set((this.o.configDirs?.() ?? [undefined]).map((c) => configBase(c)))].find((d) => short(d) === p.in);
    if (dir === undefined || !p.id) return null;
    let all: string[];
    try { all = readdirSync(join(dir, "projects")).map((d) => join(dir, "projects", d, `${p.id}.jsonl`)).filter((f) => existsSync(f)); }
    catch (e) { return (e as NodeJS.ErrnoException).code === "ENOENT" && !p.f ? "" : null; }
    if (p.f === undefined) return all.length > 1 ? null : all[0] ?? "";
    return all.find((x) => short(x) === p.f) ?? null;
  }

  /** A turn for the reply its process has begun by itself (onOwn): nothing is sent to it. */
  adopt(chat: string, turnId: string, emit: Emit, account: Account): Turn {
    const me = this.procs.get(chat);
    if (!me || me.dead || me.owner && !me.owner.ended || this.last.has(chat)) throw new Error("Claude Code isn't replying by itself");
    this.adopting = me;
    try { return this.turn(chat, turnId, "", emit, account); } finally { this.adopting = undefined; }
  }
  /** the process whose own reply the turn that is made now is for */
  private adopting: Proc | undefined;

  /** where conversations are being put back to, and the session they'll have */
  private going = new Map<string, { id: string; started: boolean; from: Spot }>();
  /** The conversation goes on from an earlier place of its session, in a new one: `to`. That's looked at now, with no message
   *  sent (its program ends at once where it has no such place, or no way to do that); nothing is written of it till the next turn. */
  async back(chat: string, from: Spot, to: string, account: Account): Promise<WentBack> {
    this.drop(chat);
    this.going.set(chat, { id: to, started: false, from });
    let me: Proc;
    try { me = this.ensure(chat, account); }
    catch (e) { const no = String((e as Error)?.message ?? e); return { no, ...(no === GONE ? { cant: true } : {}) }; }
    finally { this.going.delete(chat); }
    let late: ReturnType<typeof setTimeout> | undefined;
    const said = await Promise.race([
      new Promise<true>((r) => this.query(me, { subtype: "get_settings" }, () => r(true))),
      me.ended!,
      new Promise<null>((r) => { late = setTimeout(() => r(null), BACK_MS); }),
    ]).finally(() => clearTimeout(late));
    if (said === true && !me.dead) return { in: to };
    this.drop(chat);
    if (typeof said !== "string" || me.dead) return { no: "Claude Code didn't answer" };
    return NO_OPTION_RE.test(said) ? { no: noWayBack("claude"), cant: true } : isGone(said) ? { no: GONE, cant: true } : { no: tailOf(said, "Claude Code stopped.") };
  }

  /** A turn: `prompt` to the conversation's process, its events to `emit`. A turn asked for while another runs in the
   *  same conversation waits for it to end. `anew`: the prompt for a new session, where its own turns out to be gone;
   *  `handing`: called just before a session is given it, so for that one again. */
  turn(chat: string, turnId: string, prompt: string, emit: Emit, account: Account = { id: "default" }, anew?: () => string, handing?: (text: string) => string): Turn {
    emit = thoughtsApart(emit);
    let finish!: (o: string) => void;
    const done = new Promise<string>((r) => (finish = r));
    let me: Proc | null = null, began = false;
    const self = this, own = this.adopting;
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
        if (outcome === "error" && t.out) emit(notSignedIn("claude", account.id));
        else if (outcome === "error") emit({ type: "turn_error", code: "claude", message: String(message ?? "Claude Code's turn failed.").slice(0, 2000), kind: t.kind ?? "program" });
        emit({ type: "turn_finished", outcome, ...(ended ? { ended } : {}), ...(outcome === "completed" && began && me?.spot ? { place: { in: me.session, id: me.spot } satisfies Spot } : {}) });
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
    let tries = 0, since = 0, handed = false, refused = false;
    /** what was sent to it, till it says something: sent again to the next one if this one couldn't start */
    let lines = own ? [] : [prompt];
    t.again = () => {
      if (t.ended || self.stopped || Date.now() - since > BUSY_FOR_MS) return false;
      me = null;
      self.waiting.add(t);
      setTimeout(run, busyWait(tries++));
      return true;
    };
    // (Claude Code has no transcript of the session it was to go on with, though a file was there: once, in a new one)
    t.anew = () => {
      const p = me;
      if (t.ended || self.stopped || refused || !p || own) return false;
      refused = true;
      if (self.lost(chat) || !self.renewed.has(chat)) return false;
      p.owner = me = null;
      self.retire(chat, p);
      run();
      return true;
    };
    const run = () => {
      self.waiting.delete(t);
      if (t.ended) return;
      try { me = own ?? self.ensure(chat, account); }
      catch (e: any) {
        if (isBusy(e) && t.again!()) return;
        return t.end("error", `Couldn't start Claude Code: ${e?.message ?? e}`);
      }
      me.owner = t; t.cwd = me.cwd;
      if (!own && self.renewed.delete(chat)) { if (anew) lines[0] = anew(); handed = false; }
      if (me.said) me.before = commandsNow(me.p.pid);
      self.runsOn(me, t);
      // (its own reply has a result too)
      if (own) { handed = true; me.pending++; }
      const p = me;
      self.query(p, { subtype: "get_settings" }, (r) => {
        const a = r?.applied;
        if (!a) return;
        if (typeof a.model === "string") p.model ??= a.model.slice(0, 64);
        p.effort = typeof a.effort === "string" ? a.effort.slice(0, 16) : null;
        self.runsOn(p, p.owner);
      });
      me.pending += lines.length;
      try { if (!handed) { handed = true; lines[0] = handing?.(lines[0]) ?? lines[0]; } for (const l of lines) self.write(chat, me, l); } catch (e: any) {
        // (it's gone before it said anything: its end, read in a moment, says why, and whether it's to start again)
        const its = me;
        setTimeout(() => { if (me === its && its.owner === t) self.release(chat, its, t, "error", `Couldn't reach Claude Code: ${e?.message ?? e}`); }, its.said ? 0 : GONE_MS);
      }
    };
    this.last.set(chat, slot);
    void slot.then(() => { if (this.last.get(chat) === slot) this.last.delete(chat); });
    if (before) { this.waiting.add(t); void before.then(begin, begin); } else begin();
    const canSteer = () => { const p = me; return !(t.ended || !began || !p || p.owner !== t || p.dead); };
    return {
      id: turnId,
      get ended() { return t.ended; },
      get limited() { return t.limited; },
      canSteer: () => canSteer(),
      steer(text: string, read?: () => void) {
        const p = me;
        if (!p || !canSteer()) return false;
        p.pending++;
        clearTimeout(p.idle);
        try { self.write(chat, p, text); } catch { p.pending--; return false; }
        if (!p.said) lines.push(text);
        t.reads.add(read);
        return true;
      },
      // (only this turn's own process, and only while this turn runs: a late interrupt never touches a later turn; the
      //  commands it began first, for they'd go on without it)
      interrupt() {
        if (t.ended) return;
        const p = me;
        if (p && p.owner === t) { self.letGo(p); holdCommands(p.p.pid, p.before)(); self.retire(chat, p); }
        t.end("interrupted");
      },
      done,
    };
  }
}
