// Codex, native on the host: `codex app-server` (JSON-RPC 2.0, one message per line), one process per conversation.
// The conversation's own Codex thread is started once (thread/start) and resumed in a new process (thread/resume). A
// message sent while a turn runs steers it (turn/steer); one Codex refuses (its turn had just ended) runs next, within
// the same turn, in the order they were sent. Its settings are -c overrides: the person's own config
// (~/.codex/config.toml, or an account's CODEX_HOME) is never written. Codex's account/rateLimits/updated feeds the
// same subscription pool as Claude's. A conversation's turns run one at a time (one asked for while another runs waits
// for it; one that ends while waiting passes its wait on; an interrupted one holds the next until Codex answers the
// interrupt); a thread Codex can't resume for any other reason (a busy database, a provider or folder not found) stays
// the conversation's, and the turn says why; only a thread Codex says it no longer has is replaced.
import { spawn, type Subprocess } from "bun";
import { existsSync, mkdirSync, readdirSync, statSync } from "node:fs";
import { homedir } from "node:os";
import { delimiter, dirname, join, relative } from "node:path";
import { codexInfos } from "./ask-limits.ts";
import { Asks, codexApproval, codexChanges, type Approve } from "./approvals.ts";
import { heldFolder } from "./folder.ts";
import { BadRecord } from "./record-packed.ts";
import { type Line, linesAfter, type Mark, markOf, settled, short } from "./given.ts";
import { asOne, inPieces, type Own } from "./parts.ts";
import { type Commands, commandsNow, holdCommands, programNow } from "./left.ts";
import { codexDiffers, codexModeArgs, codexModeOpts } from "./modes.ts";
import { BUSY_FOR_MS, busyWait, GONE_MS, isBusy, noMemory, placeFor, type Place } from "../share.ts";
import { agentEnv, BACK_MS, copyRecord, endOf, GONE, notSignedIn, noWayBack, steerReads, tailOf, thoughtsApart, toolBody, type Account, type Emit, type Ended, type Spot, type Turn, type WentBack } from "./turn.ts";
import { MAX_DRAWN, tooMany } from "../../../web/workspace/drawn.ts";
import type { Drawn } from "./drawn.ts";
import { callRow, toolOutcome, toolWords, wasKilled } from "./tools.ts";
import { CodexMeter, usageEvent } from "../../../web/workspace/agent-chat/meters.mjs";
import { codexEnd, type EndKind } from "../../../web/workspace/agent-chat/turn-end.ts";

export const THREAD_RE = /^[0-9A-Za-z][0-9A-Za-z_-]{0,127}$/;
// (what Codex says of a THREAD it doesn't have: only then is a new one started for the conversation; anything else not
//  found (a model provider, the working folder) keeps the thread, and the turn says why)
export const NO_THREAD_RE = /\b(thread|rollout|conversation|session)\b[^.\n]{0,40}\b(not found|does not exist|doesn't exist|missing)\b|\bno (such )?(thread|rollout)\b|\bunknown (thread|conversation)\b|\bno rollout found\b/i;
/** How long an interrupted turn's process gets to answer turn/interrupt before it's ended (the next turn waits for it). */
const INTERRUPT_MS = 5_000;
/** …and how long the commands of that turn are only held meanwhile, not ended yet. */
const HELD_MS = 1_000;
// (what a long turn used so far is logged this often, so a host killed outright loses no more than that of it)
const USED_MS = 60_000;
/** How long a turn waits to hear what Codex runs on by default (it says so in milliseconds). */
const USUAL_MS = 3_000;
/** Whether an error Codex reports is its subscription's limit: its structured kind first, then its words. */
export function isLimitError(err: any): boolean {
  if (!err) return false;
  const info = err.codexErrorInfo ?? err.data?.codexErrorInfo;
  const kind = typeof info === "string" ? info : info && typeof info === "object" ? Object.keys(info).join(" ") : "";
  if (/rateLimit|usageLimit/i.test(kind)) return true;
  return /usage limit|rate limit|too many requests|\b429\b/i.test(String(err.message ?? err));
}
const word = (x: unknown): x is string => typeof x === "string" && /^[A-Za-z0-9][A-Za-z0-9._:\/-]{0,127}$/.test(x);
/** What a process's thread runs on now. */
const runs = (me: Proc) => { const model = me.moved ?? me.model ?? undefined; return { model, effort: me.effort ?? (model ? me.levels.get(model) : undefined) }; };
/** Whether an error Codex reports is its service refusing its sign-in, or the lack of one. (Another service it was set up
 *  with has a key of its own: what that says is shown.) */
export function isSignedOut(err: any): boolean {
  if (!err) return false;
  const info = err.codexErrorInfo ?? err.data?.codexErrorInfo, says = `${err.message ?? ""} ${err.additionalDetails ?? ""}`;
  if (info === "unauthorized") return true;
  const status = info && typeof info === "object" ? (Object.values(info)[0] as any)?.httpStatusCode : undefined;
  return (status === 401 || /\b401 Unauthorized\b/.test(says)) && /\burl: (?:https|wss):\/\/(?:[a-z0-9-]+\.)*(?:openai|chatgpt)\.com\//.test(says);
}
const safely = (f: () => void): string | null => { try { f(); return null; } catch (e: any) { return String(e?.message ?? e); } };
type ModeOpts = ReturnType<typeof codexModeOpts>;
type Msg = { method?: string; params?: any; id?: unknown; result?: any; error?: any };
type Hooks = { onNote(m: Msg): void; /** what it runs on is known, or changed */ runsOn(): void; end(outcome: string, message?: string, ended?: Ended): void };
type Proc = {
  p: Subprocess<"pipe", "pipe", "pipe">; place: Place; account: Account; dead: boolean; stale: boolean; wait: Map<number, (m: Msg) => void>;
  turn: Hooks | null; thread: string | null; /** the thread it was asked to go on with: Codex speaks of it as soon as it has it */ resumes: string | null; errTail: string; ready?: Promise<void>;
  /** turns starting on it (between ensure() and taking it): a drop then lets them finish, as one running does */
  claims: number;
  /** it was started with what's connected to the person's account */
  apps: boolean;
  /** it has answered anything yet; it stopped before that, for want of room for its processes */
  said: boolean; noRoom: boolean;
  /** its thread was made from another */
  forked?: true;
  /** what earlier turns left running, as this one began (their terminals stay with the thread; null: not known) */
  before: Commands | null;
  /** the turn stopped last, till Codex has answered that: ends its commands, which are held */
  stopping?: () => void;
  /** its thread replaced one that was lost: the next turn's message is made again for it */
  anew?: boolean;
  /** while it starts: whether each turn that asked for it still wants it (the first, and every one that joined);
   *  read once its thread is known, then emptied */
  lives: (() => boolean)[];
  /** its mode (another one: another process, the same thread), what it asked the person and waits for, and the changes
   *  of files it said it would make, by item: what an approval of them is for */
  mode: string; cwd: string; asks: Asks; changes: Map<string, string>;
  /** the request that waits for each such item, with the changes the person is shown */
  shown: Map<string, { ask: string; changes: string }>;
  /** what it used (meters.mjs); the model and thinking level its thread runs on, as Codex says and as a turn chose since
   *  (no level: the model's own default, `levels`); a model Codex moved this turn to; and how it's paid for */
  meter: CodexMeter; model: string | null; effort: string | null; moved: string | null; levels: Map<string, string>; paid: "plan" | "key" | null;
  /** what Codex runs on when nothing is chosen, as its configuration and its list have it */
  usual: { model?: string; effort?: string }; asked: Promise<unknown>;
  req(method: string, params: unknown): Promise<Msg>; note(method: string, params?: unknown): void;
};

export const codexHome = (a: Account) => a.configDir ?? process.env.CODEX_HOME ?? join(homedir(), ".codex");

/** Where each was found: it's asked for each time an agent is given something, and there may be thousands. */
const found = new Map<string, string>(), FOUND = 1000;
/** The thread's rollout (Codex's own record of the conversation) under a CODEX_HOME, if it has one. */
export function findRollout(home: string, thread: string): string | null {
  if (!THREAD_RE.test(thread)) return null;
  const key = join(home, thread), was = found.get(key);
  if (was && existsSync(was)) return was;
  found.delete(key);
  const now = lookFor(home, thread);
  if (now) { if (found.size >= FOUND) found.delete(found.keys().next().value!); found.set(key, now); }
  return now;
}
function lookFor(home: string, thread: string): string | null {
  const root = join(home, "sessions");
  if (!existsSync(root)) return null;
  const walk = (d: string): string | null => {
    for (const e of readdirSync(d, { withFileTypes: true })) {
      const p = join(d, e.name);
      if (e.isDirectory()) { const r = walk(p); if (r) return r; }
      else if (e.isFile() && e.name.endsWith(`${thread}.jsonl`)) return p;
    }
    return null;
  };
  return walk(root);
}

/** What Codex itself puts before a model as the user's words: where it runs, its folder's instructions. */
export const CODEX_OWN = /^\s*(?:<(?:environment_context|user_instructions|skills_instructions|permissions instructions|collaboration_mode|apps_instructions|INSTRUCTIONS)\b|# AGENTS\.md instructions)/;
/** …as it writes them, from the first word to the last. A person's own message may begin the same. */
const OWN_WHOLE = /^\s*(?:# AGENTS\.md instructions[^\n]*\n\s*<INSTRUCTIONS>[^]*<\/INSTRUCTIONS>|<([a-z_]+)( instructions)?>[^]*<\/\1\2>)\s*$/;
/** What a line of a rollout says for given.ts. A prompt is the user's message in it; what Codex itself tells a model of where
 *  it runs is marked as such, or as what may be that. */
export function lineOf(l: any): Line | Line[] | null {
  const p = l?.payload, at = Date.parse(l?.timestamp), did: Line = { did: true, ...(Number.isFinite(at) ? { at } : {}) };
  if (l?.type === "compacted") return { anew: true };
  if (l?.type !== "response_item") return null;
  if (p?.type !== "message" || p.role === "assistant") return did;
  const texts: string[] = (Array.isArray(p.content) ? p.content : []).flatMap((c: any) => (p.role === "user" && typeof c?.text === "string" ? c.text : [])), said = asOne(texts.filter((t) => !CODEX_OWN.test(t)));
  return [...texts.flatMap((t) => { const own = CODEX_OWN.exec(t)?.[0]; return own ? [{ said: t, own: OWN_WHOLE.test(t) ? "" : own.trim() }] : []; }), ...(said.trim() ? [{ said }] : [])];
}

/** Items with a row of their own (toolWords has their words), besides commands, tools, edits, searches and pictures. */
const ROWS = new Set(["collabAgentToolCall", "sleep", "plan"]);
/** Items without one: what only repeats another's, or was said to the model alone. */
const NO_ROW = new Set(["userMessage", "agentMessage", "reasoning", "contextCompaction", "hookPrompt", "functionCallOutput", "subAgentActivity"]);
/** Why Codex drew no picture; for its picture limit also until when, if it names a time that can be (in seconds). */
const undrawn = (failure: any): string => {
  if (failure?.type !== "usageLimitExceeded") return "not drawn";
  const until = typeof failure.resetsAt === "number" ? failure.resetsAt * 1000 : 0, now = Date.now();
  return `not drawn: its picture limit is reached${until > now && until < now + 366 * 86_400_000 ? ` until ${new Date(until).toISOString().slice(0, 16).replace("T", " ")} UTC` : ""}`;
};

export type CodexOptions = {
  /** the working folder its conversations run in; and the one of a conversation on any mode but the default (folder.ts:
   *  without this, one starts nothing), with the temporary folders its sandbox must leave out */
  cwd: string;
  heldIn?: (chat: string) => string;
  temps?: () => { slashTmp: boolean; tmpdir: boolean };
  /** the program (programs.ts find()), and folders for its PATH (its helpers, rg among them) */
  bin: () => string;
  pathDirs?: () => string[];
  /** -c overrides (the MCP server, the model's instructions, ...) */
  overrides: string[] | ((chat: string) => string[]);
  env?: (chat: string) => Record<string, string>;
  /** the conversation's thread, if it has one; setThread when Codex started one */
  thread: (chat: string) => string | undefined;
  setThread: (chat: string, thread: string) => void;
  /** the host's copy of the thread's rollout (file, and its path under CODEX_HOME), to put back; and each new one */
  kept?: (chat: string) => { file: string; rel: string } | null;
  onRollout?: (chat: string, file: string, rel: string) => void;
  onRateLimit?: (account: string, info: unknown) => void;
  /** keeps a picture Codex drew (base64), to be shown in the chat (drawn.ts); without this, only its step is */
  keepDrawn?: (data: unknown) => Drawn | { why: string };
  log?: (s: string) => void;
  /** a conversation's context was compacted: what its agent was told earlier may be gone from it */
  onCompact?: (chat: string) => void;
  /** Codex no longer has the conversation's thread: a new one begins */
  onLost?: (chat: string) => void;
  /** a process of its own started, or ended (the host keeps which run: agents/left.ts) */
  onProcess?: (pid: number, runs: boolean) => void;
  /** false: its agents don't get what the person connected to their ChatGPT account (asked as each program starts) */
  connectors?: () => boolean;
  /** every sign-in's own CODEX_HOME (undefined: the program's default) */
  homes?: () => (string | undefined)[];
  /** the conversation's chosen model and thinking level (turn/start's model and effort), and its sandbox and approval
   *  policy (modes.ts; none: full access, never asking) */
  opts?: (chat: string) => { model?: string; effort?: string; mode?: string };
  /** what it asks before doing it, in a mode that asks (without this, all of it is refused), and -c overrides of any mode
   *  but the default: the host's own tools it needn't ask about */
  approve?: Approve;
  /** where the person's own words stand in a text that a conversation is given (`begins`: as its turn begins; else put into it): a
   *  skill is theirs to call (parts.ts inPieces) */
  own?: (chat: string, text: string, begins: boolean) => Own;
  quiet?: string[];
};

export class CodexDriver {
  /** the kinds of item it has said in the log that it can't show */
  private odd = new Set<string>();
  private procs = new Map<string, Proc>();
  /** every process still running, the conversation's current one or one dropped mid-turn */
  private all = new Set<Proc>();
  /** those whose program hasn't ended yet, also once they're told to */
  private living = new Set<Proc>();
  /** each conversation's place in line: resolved when the last turn asked for is done with its process (an interrupted
   *  one once Codex has answered the interrupt; one that ended while still waiting passes on its own wait) */
  private last = new Map<string, Promise<void>>();
  private waiting = new Set<() => void>();
  private stopped = false;
  constructor(private o: CodexOptions) {}

  running(chat: string) { return this.procs.has(chat); }
  /** …and whether that still runs something it began (claude.ts holds). */
  holds(chat: string) { const me = this.procs.get(chat), c = me && commandsNow(me.p.pid); return !!me && (!c || c.size > 1); }
  /** Where the thread's rollout ends now, noted before the agent is given anything (given.ts); null: that can't be told. */
  mark(chat: string): Mark | null {
    const p = this.procs.get(chat);
    if (!p?.thread) return null;
    // (a thread made from another begins with a copy of that one's: till it's in a file, where the copy ends can't be told)
    try { const home = codexHome(p.account), file = findRollout(home, p.thread); return p.forked && !file ? null : markOf({ id: p.thread, in: home, file }); } catch { return null; }
  }
  /** What that rollout says after a mark; null while its program runs (`live`: also then, for what's there already), or where it can't be told. */
  after(m: Mark, live = false): Line[] | null | "none" {
    if (!live && !this.ended(m)) return null;
    const f = this.record(m);
    return f === null ? null : f === "" ? "none" : linesAfter(f, m.f === undefined ? 0 : m.size, lineOf, live);
  }
  /** What it says after a mark as far as it's written now, its program running or not: what's there the agent has. */
  seen(m: Mark): Line[] | null { const l = this.after(m, true); return Array.isArray(l) ? l : null; }
  /** The host is stopping (stopAll): whether that rollout is on the disk as it stays (given.ts, settled). */
  settled(m: Mark, until: number): boolean { const f = this.record(m); return f !== null && settled(this.of(m).map((x) => x.p.pid), f || null, until); }
  /** (one that was told to end does, in a moment) */
  private ended(m: Mark) { const l = this.of(m); return l.every((x) => x.dead) && settled(l.map((x) => x.p.pid), null, Date.now() + 500); }
  private of(m: Mark) { return [...this.living].filter((x) => x.thread === m.id); }
  /** A mark's rollout; "": there's none, nor was there one then; null: that can't be told. */
  private record(m: Mark): string | null {
    const home = [...new Set((this.o.homes?.() ?? [undefined]).map((configDir) => codexHome({ id: "", configDir })))].find((d) => short(d) === m.in);
    if (home === undefined || !m.id) return null;
    try { const f = findRollout(home, m.id); return m.f === undefined ? f ?? "" : f && short(f) === m.f ? f : null; } catch { return null; }
  }
  /** The process ends, with the commands of a turn being stopped; a turn still on it ends too (never one left waiting on a process that's gone). */
  private kill(me: Proc) {
    me.dead = true; this.all.delete(me); me.asks.end();
    const h = me.turn; me.turn = null;
    me.stopping?.();
    try { me.p.kill(9); } catch {}
    h?.end("error", "Codex stopped.");
  }

  /** The conversation's process ends (Clear, a switch): now if idle, else when its turn (running or starting) ends. */
  drop(chat: string) {
    const me = this.procs.get(chat);
    if (!me) return;
    this.procs.delete(chat);
    if (me.turn || me.claims > 0) me.stale = true; else this.kill(me);
  }
  /** Every conversation's process on this sign-in ends, as drop() does. */
  dropAccount(id: string) { for (const [chat, me] of [...this.procs]) if (me.account.id === id) this.drop(chat); }
  /** Every process ends now, a dropped one finishing its turn too, and every turn running or waiting ends interrupted
   *  (the host is stopping): nothing is delivered after. */
  stopAll() {
    this.stopped = true;
    for (const stop of [...this.waiting]) stop();
    this.waiting.clear();
    this.procs.clear();
    for (const me of [...this.all]) { const h = me.turn; me.turn = null; this.kill(me); h?.end("interrupted"); }
  }

  /** The conversation's process for `account`. `live`: whether the turn asking still wants it (a turn that ended while
   *  the process started doesn't, so a dropped process starting for it never records a thread). */
  private async ensure(chat: string, account: Account, live: () => boolean = () => true, tries = 0, since = Date.now()): Promise<Proc> {
    // (a machine with no room for another process just now has some later: the turn starts late)
    const later = async (e: unknown) => {
      const wanted = () => live() && !this.stopped;
      if (!wanted() || Date.now() - since > BUSY_FOR_MS) throw e;
      await Bun.sleep(busyWait(tries));
      if (!wanted()) throw e;
      return this.ensure(chat, account, live, tries + 1, since);
    };
    const have = this.procs.get(chat), mode = this.o.opts?.(chat).mode, apps = this.o.connectors?.() ?? true;
    // (one this host doesn't know throws: nothing starts)
    const may: ModeOpts = codexModeOpts(mode), cwd = mode === undefined ? this.o.cwd : heldFolder(this.o.heldIn, chat);
    if (have && !have.dead && have.account.id === account.id && have.mode === (mode ?? "") && have.cwd === cwd && have.apps === apps) {
      have.claims++;
      // (a turn joining a process that's still starting wants it too: its thread is recorded even if the process is
      //  dropped meanwhile, as long as some turn that asked for it still runs)
      if (have.thread === null) have.lives.push(live);
      try { await have.ready; } catch (e) { have.claims--; if (have.noRoom) return later(e); throw e; }
      return have;
    }
    if (have) this.drop(chat);
    const home = codexHome(account);
    // (the conversation's thread when this process started: if another process records one meanwhile, this one is
    //  stale and never records over it)
    const atSpawn = this.o.thread(chat);
    mkdirSync(home, { recursive: true });
    mkdirSync(cwd, { recursive: true });
    // (the conversation's thread as the host kept it, put where this account's Codex looks for it, if newer)
    const k = this.o.kept?.(chat);
    if (k && existsSync(k.file) && !k.rel.split(/[\\/]/).includes("..")) {
      const to = join(home, k.rel);
      if (!existsSync(to) || statSync(k.file).mtimeMs > statSync(to).mtimeMs) { mkdirSync(dirname(to), { recursive: true }); try { copyRecord(k.file, to); } catch (e) { if (!(e instanceof BadRecord)) throw e; this.o.log?.(`[codex] ${chat}: ${e.message}: Sagebrush's copy isn't used`); } }
    }
    const dirs = this.o.pathDirs?.() ?? [];
    const env: Record<string, string | undefined> = {
      ...agentEnv(), ...(this.o.env?.(chat) ?? {}), SB_CHAT: chat, CODEX_HOME: home,
      ...(dirs.length ? { PATH: [...dirs, process.env.PATH ?? ""].join(delimiter) } : {}),
    };
    const overrides = typeof this.o.overrides === "function" ? this.o.overrides(chat) : this.o.overrides;
    let p!: Proc["p"], place: Place | undefined;
    try { place = placeFor([this.o.bin(), ...overrides, ...(apps ? [] : ["-c", "features.apps=false"]), ...codexModeArgs(mode, this.o.temps?.()), ...(mode === undefined ? [] : this.o.quiet ?? []), "app-server"], env, cwd); p = spawn(place.argv, { cwd, stdin: "pipe", stdout: "pipe", stderr: "pipe", env }); }
    catch (e) { place?.over(); if (isBusy(e)) return later(e); throw e; }
    const its = place;
    void p.exited.then(() => its.over());
    let n = 0;
    const send = (m: unknown) => { p.stdin.write(JSON.stringify(m) + "\n"); p.stdin.flush(); };
    const me: Proc = {
      p, place: its, account, dead: false, stale: false, wait: new Map(), turn: null, thread: null, resumes: null, errTail: "", claims: 1, lives: [live], said: false, noRoom: false, before: programNow(p.pid),
      mode: mode ?? "", cwd, apps, asks: new Asks(this.o.approve, chat), changes: new Map(), shown: new Map(),
      meter: new CodexMeter(), model: null, effort: null, moved: null, levels: new Map(), paid: null, usual: {}, asked: Promise.resolve(),
      req: (method, params) => new Promise((resolve) => {
        if (me.dead) return resolve({ error: { message: "Codex stopped." } });
        const rid = ++n;
        me.wait.set(rid, resolve);
        try { send({ jsonrpc: "2.0", id: rid, method, params }); } catch (e: any) {
          // (it's gone before it said anything: its end, read in a moment, says why, and whether it's to start again)
          setTimeout(() => { if (me.wait.delete(rid)) resolve({ error: { message: String(e?.message ?? e) } }); }, me.said ? 0 : GONE_MS);
        }
      }),
      note: (method, params) => { try { send({ jsonrpc: "2.0", method, ...(params ? { params } : {}) }); } catch {} },
    };
    this.o.onProcess?.(p.pid, true);
    void p.exited.then(() => { this.living.delete(me); this.o.onProcess?.(p.pid, false); });
    this.procs.set(chat, me);
    this.all.add(me); this.living.add(me);
    const errDone = (async () => { for await (const b of p.stderr) me.errTail = (me.errTail + new TextDecoder().decode(b)).slice(-4000); })().catch(() => {});
    (async () => {
      const dec = new TextDecoder();
      let buf = "";
      for await (const b of p.stdout) {
        buf += dec.decode(b, { stream: true });
        for (let i; (i = buf.indexOf("\n")) >= 0;) {
          const line = buf.slice(0, i); buf = buf.slice(i + 1);
          if (!line.trim()) continue;
          let m: Msg; try { m = JSON.parse(line); } catch { continue; }
          me.said = true;
          if (m.id !== undefined && !m.method && me.wait.has(m.id as number)) { me.wait.get(m.id as number)!(m); me.wait.delete(m.id as number); continue; }
          if (m.id !== undefined && m.method) { this.asked(me, m, (x) => { if (!me.dead) try { send({ jsonrpc: "2.0", id: m.id, ...x }); } catch {} }); continue; }
          if (me.dead) continue;
          if (m.method === "serverRequest/resolved") { me.asks.cancel(String(m.params?.requestId)); continue; }
          // (as it last said them: they can still grow after it named them first)
          const it = m.method === "item/started" && m.params?.item?.type === "fileChange" ? m.params.item : m.method === "item/fileChange/patchUpdated" ? { id: m.params?.itemId, changes: m.params?.changes } : null;
          if (it) { const c = codexChanges(it.changes); if (c) me.changes.set(String(it.id), c); else me.changes.delete(String(it.id)); this.changed(me, String(it.id)); }
          else if (m.method === "item/completed") { me.changes.delete(String(m.params?.item?.id)); me.shown.delete(String(m.params?.item?.id)); }
          if (m.method === "account/rateLimits/updated") safely(() => this.rateLimits(account.id, m.params?.rateLimits ?? m.params));
          // (counted whether or not a turn waits for it: what comes between two turns is the next one's)
          safely(() => {
            const on = runs(me);
            me.meter.note(m, me.thread ?? me.resumes, on.model, on.effort);
            if (m.method === "thread/settings/updated" && m.params?.threadId === me.thread) { const x = m.params.threadSettings; if (word(x?.model)) me.model = x.model; me.effort = word(x?.effort) ? x.effort : null; me.turn?.runsOn(); }
            if (m.method === "model/rerouted" && m.params?.threadId === me.thread && word(m.params.toModel)) { me.moved = m.params.toModel; me.turn?.runsOn(); }
          });
          try { me.turn?.onNote(m); } catch {}
        }
      }
      const killed = me.dead;
      me.dead = true;
      this.all.delete(me);
      me.asks.end();
      if (this.procs.get(chat) === me) this.procs.delete(chat);
      const h = me.turn; me.turn = null;
      // (why, for what waits for its answers too: it may be ended as it starts)
      let why = "";
      // (the host may stop meanwhile, as when its service is stopped, its agents with it: the turn has an end then too)
      const stopping = () => h?.end("interrupted");
      this.waiting.add(stopping);
      if (!killed) {
        const over = await Promise.race([p.exited, Bun.sleep(2000)]) !== undefined;
        await Promise.race([errDone, Bun.sleep(500)]);
        if (over && p.signalCode === "SIGKILL" && its.outOfMemory()) why = noMemory("Codex");
        else me.noRoom = !me.said && (isBusy(me.errTail) || its.noRoom());
      }
      this.waiting.delete(stopping);
      for (const r of me.wait.values()) r({ error: { message: why || "Codex stopped." } });
      me.wait.clear();
      if (!killed) h?.end("error", why || tailOf(me.errTail, "Codex stopped."), why ? { by: "program", why: "memory" } : endOf(p));
    })().catch(() => {});
    me.ready = (async () => {
      const init = await me.req("initialize", { clientInfo: { name: "sagebrush-host", version: "1" } });
      if (init.error) throw new Error(String(init.error.message));
      me.note("initialized");
      const opts = { cwd, ...may };
      const known = this.o.thread(chat);
      if (known && THREAD_RE.test(known)) me.resumes = known;
      const spot = this.going.get(chat);
      let r: Msg | null = spot ? await this.forked(me, spot, opts) : me.resumes ? await me.req("thread/resume", { threadId: me.resumes, ...opts, excludeTurns: true }) : null;
      // (a passing failure (a busy database, a stopped process) keeps the conversation's thread: the turn fails and says
      //  why, and the next one tries again; only a thread Codex no longer has is replaced)
      if (r?.error && !NO_THREAD_RE.test(String(r.error.message ?? ""))) throw new Error(`Couldn't resume the conversation's Codex thread: ${String(r.error.message ?? "error")}`);
      // (a new thread for a conversation that had one: what its agent was told before is gone)
      if (r?.error) { me.anew = true; safely(() => (this.o.onLost ?? this.o.onCompact)?.(chat)); }
      if (!r || r.error) r = await me.req("thread/start", opts);
      if (r.error) throw new Error(String(r.error.message));
      // (as this computer's Codex settings, or its administrator's, have it: never run with more than was chosen)
      const no = codexDiffers(mode, r.result);
      if (no) throw new Error(`Codex doesn't keep to what this conversation may do: ${no}. Nothing was run`);
      const thread = r.result?.thread?.id;
      if (typeof thread !== "string" || !THREAD_RE.test(thread)) throw new Error("Codex didn't start a thread");
      me.thread = thread;
      if (word(r.result.model)) me.model = r.result.model;
      if (word(r.result.reasoningEffort)) me.effort = r.result.reasoningEffort;
      // (each model's own thinking level, for a thread that names none; what runs when nothing is chosen; and whose
      //  sign-in pays. Only a turn that goes back to that default waits for them)
      const list = me.req("model/list", { includeHidden: true }).then((x) => {
        for (const y of Array.isArray(x.result?.data) ? x.result.data : []) if (word(y?.model)) { if (word(y.defaultReasoningEffort)) me.levels.set(y.model, y.defaultReasoningEffort); if (y.isDefault === true) me.usual.model ??= y.model; }
        me.turn?.runsOn();
      });
      const set = me.req("config/read", { cwd }).then((x) => { const c = x.result?.config; if (word(c?.model)) me.usual.model = c.model; if (word(c?.model_reasoning_effort)) me.usual.effort = c.model_reasoning_effort; });
      me.asked = Promise.all([list, set]);
      const provider = r.result.modelProvider;
      void me.req("account/read", {}).then((x) => { const k = x.result?.account?.type; if (provider === undefined || provider === "openai") me.paid = k === "chatgpt" ? "plan" : k === "apiKey" ? "key" : null; });
      const wanted = me.lives.some((f) => f());
      me.lives = [];
      if (spot) return;
      // (the thread is the conversation's even when this process was dropped while starting, if a turn that asked for
      //  it (the first or one that joined) still runs in it: kept then, unless another process has given the
      //  conversation a thread since this one started. A dropped process whose turns have all ended records nothing: a
      //  newer thread is never written over)
      if (this.procs.get(chat) === me || (wanted && this.o.thread(chat) === atSpawn)) { const bad = safely(() => this.o.setThread(chat, thread)); if (bad) throw new Error(`Couldn't keep the conversation's Codex thread: ${bad}`); }
    })();
    try { await me.ready; }
    catch (e) { if (this.procs.get(chat) === me) this.procs.delete(chat); this.kill(me); if (me.noRoom) return later(e); throw e; }
    return me;
  }

  /** where conversations are being put back to */
  private going = new Map<string, Spot>();
  /** The conversation goes on from the end of an earlier turn of its thread, in a new thread that Codex makes with what the
   *  old one had till then; the old one stays as it was. The host has to note which (`setThread` isn't called). */
  async back(chat: string, from: Spot, _to: string, account: Account): Promise<WentBack> {
    this.drop(chat);
    this.going.set(chat, from);
    let late: ReturnType<typeof setTimeout> | undefined;
    const has = this.ensure(chat, account);
    try {
      const me = await Promise.race([has, new Promise<null>((r) => { late = setTimeout(() => r(null), BACK_MS); })]);
      if (!me) { this.drop(chat); void has.then((x) => { x.claims--; this.kill(x); }, () => {}); return { no: "Codex didn't answer" }; }
      me.claims--;
      const home = codexHome(account), f = findRollout(home, me.thread!);
      // (one that can't be copied now is after its next turn)
      if (f && this.o.onRollout) safely(() => this.o.onRollout!(chat, f, relative(home, f)));
      return { in: me.thread! };
    } catch (e) { const x = e as Error & { cant?: boolean }; return { no: x.message, ...(x.cant ? { cant: true } : {}) }; }
    finally { clearTimeout(late); this.going.delete(chat); }
  }
  /** …and that it did end there: a version that doesn't know `lastTurnId` takes the whole thread. */
  private async forked(me: Proc, from: Spot, opts: object): Promise<Msg> {
    const cant = (no: string) => Object.assign(new Error(no), { cant: true }), no = (r: Msg) => String(r.error?.message ?? "error"), lacks = (r: Msg) => r.error?.code === -32601 || /unknown (variant|method|field)/i.test(no(r));
    const r = await me.req("thread/fork", { threadId: from.in, lastTurnId: from.id, ...opts, excludeTurns: true });
    if (r.error) throw me.dead ? new Error(no(r)) : lacks(r) ? cant(noWayBack("codex")) : /turn not found/i.test(no(r)) || NO_THREAD_RE.test(no(r)) ? cant(GONE) : new Error(no(r));
    const id = r.result?.thread?.id, l = await me.req("thread/turns/list", { threadId: id, limit: 1, sortDirection: "desc" });
    if (l.error && !lacks(l)) throw new Error(no(l));
    if (typeof id !== "string" || id === from.in || l.result?.data?.[0]?.id !== from.id) throw cant(noWayBack("codex"));
    me.forked = true;
    return r;
  }

  /** Codex asks before it does something (a mode that asks): the person decides, and it waits. Anything else it asks, or
   *  with no turn running, is answered no, so nothing waits. */
  private asked(me: Proc, m: Msg, send: (x: { result: unknown } | { error: unknown }) => void) {
    const item = String(m.params?.itemId), changes = me.changes.get(item) ?? null, q = codexApproval(m.method!, m.params, changes);
    if (!q) return send({ error: { code: -32601, message: "not supported here" } });
    if (changes !== null && m.method === "item/fileChange/requestApproval") me.shown.set(item, { ask: String(m.id), changes });
    me.asks.ask(String(m.id), me.turn ? q.a : null, (r) => send({ result: q.reply(r) }));
  }

  /** An item's changes were said again: the person was shown others, so their yes wouldn't be to these. */
  private changed(me: Proc, item: string) {
    const s = me.shown.get(item);
    if (s && s.changes !== me.changes.get(item)) { me.shown.delete(item); me.asks.stale(s.ask); }
  }

  private rateLimits(account: string, rl: any) { for (const x of codexInfos(rl)) this.o.onRateLimit?.(account, x); }

  /** A turn: `prompt` to the conversation's thread, its events to `emit`. A turn asked for while another runs in the
   *  same conversation waits for it to end. `anew` makes the prompt again, for a thread that replaced a lost one (it has
   *  nothing of what the conversation was given before). */
  turn(chat: string, turnId: string, prompt: string, emit: Emit, account: Account = { id: "default" }, anew?: () => string, handing?: (text: string) => string): Turn {
    emit = thoughtsApart(emit);
    let finishP!: (o: string) => void;
    const done = new Promise<string>((r) => (finishP = r));
    const calls = new Map<string, { at: number; tool: string; on: string; input: string }>();
    const st = { ended: false, limited: false, began: false, out: false };
    let freeSlot!: () => void;
    const slot = new Promise<void>((r) => (freeSlot = r));
    const before = this.last.get(chat);
    // (what the next turn waits for besides this one's end: Codex's answer to its interrupt)
    let hold: Promise<unknown> | null = null;
    let mine: Proc | null = null, codexTurn: string | null = null, lastError: string | null = null, early: Msg[] = [], steering = 0, fault: unknown = null, ended: { status: string; err?: string; limit?: boolean } | null = null;
    // (steers Codex refused, by the order they were sent, run next as one message)
    const followUps: { n: number; text: string; read?: () => void; peer: boolean }[] = [];
    // (a steer Codex took goes in with its next request: after a tool it ran, or as the person's message in its items)
    const reads = steerReads();
    let steerN = 0, sawFull = false, asked = "", prompted = false;
    let at = 0, usedAt = 0, told = "";
    // (what the turn used, so far or, at its end, in all)
    const used = (over = false) => {
      if (!mine) return;
      usedAt = Date.now();
      const e = usageEvent(over ? mine.meter.sum.take() : mine.meter.sum.list(), { duration_ms: usedAt - at, paid: mine.paid, context: mine.meter.context });
      if (e) emit(e);
    };

    const end = (outcome: string, message?: string, by?: Ended, kind: EndKind = "program") => {
      if (st.ended) return;
      used(true);
      st.ended = true;
      this.waiting.delete(stopWaiting);
      if (!st.began && before) void before.then(freeSlot, freeSlot);
      else if (hold) void hold.then(freeSlot, freeSlot);
      else freeSlot();
      // (Codex's record of the thread, kept with the conversation, before the turn ends: always this turn's own process
      //  (its account's CODEX_HOME); a failure to keep it is said, never a hang)
      const me = mine;
      if (st.began && me?.thread && this.o.onRollout) {
        const bad = safely(() => { const home = codexHome(me.account), f = findRollout(home, me.thread!); if (f) this.o.onRollout!(chat, f, relative(home, f)); });
        if (bad) emit({ type: "turn_error", code: "persist", message: `Couldn't keep Codex's record of the conversation: ${bad}`.slice(0, 2000) });
      }
      if (outcome === "error" && st.out) emit(notSignedIn("codex", account.id));
      else if (outcome === "error") emit({ type: "turn_error", code: "codex", message: String(message ?? "Codex's turn failed.").slice(0, 2000), kind });
      emit({ type: "turn_finished", outcome, ...(by ? { ended: by } : {}), ...(outcome === "completed" && me?.thread && codexTurn ? { place: { in: me.thread, id: codexTurn } satisfies Spot } : {}) });
      finishP(outcome);
    };
    const toolStarted = (id: string, tool: string, input: string) => {
      if (calls.has(id)) return;
      const [what, on] = toolWords(tool, input);
      calls.set(id, { at: Date.now(), tool, on, input });
      emit({ type: "tool_call_started", call: id, tool: what, name: what, summary: on.slice(0, 200), input: input.slice(0, 16384) });
    };
    const toolFinished = (id: string, ok: boolean, output: string, killed = wasKilled(output), drew?: { of: string; why?: string; picture?: Drawn }) => {
      const c = calls.get(id);
      if (!c) return;
      if (drew) { c.on = drew.why ? "" : drew.of; c.input = drew.of; }
      const line = callRow(c.on, drew?.why ?? (killed && mine?.place.outOfMemory() ? noMemory("it") : null), toolOutcome(c.tool, output, ok), ok);
      emit({ type: "tool_call_finished", call: id, status: ok ? "ok" : "error", summary: line, ...toolBody(c.input, output), duration_ms: Date.now() - c.at, ...(drew?.picture ? { picture: drew.picture } : {}) });
    };
    // (a picture it drew comes with the item: kept, and shown at its step. A file it names is never read)
    let shown = 0;
    const drew = (it: any) => {
      const failed = it.status === "failed" || !!it.failure, of = typeof it.revisedPrompt === "string" ? it.revisedPrompt : "";
      const d = failed ? { why: undrawn(it.failure) } : shown >= MAX_DRAWN ? { why: tooMany } : this.o.keepDrawn?.(it.result) ?? { why: "drawn, but it can't be shown here" };
      if (!("why" in d)) { shown++; return toolFinished(it.id, true, "", false, { of, picture: d }); }
      toolFinished(it.id, false, `${d.why}${!failed && typeof it.savedPath === "string" ? `\nCodex has it at ${it.savedPath}` : ""}`, false, { of, why: d.why });
    };
    const text = (id: string, t: string) => { emit({ type: "message_revised", message: id, revision: 1 }); emit({ type: "text_delta", message: id, revision: 1, text: t }); };
    const TOOLISH = new Set(["commandExecution", "mcpToolCall", "fileChange", "webSearch", "imageGeneration", "imageView"]);
    // (these run within one answer of the model's: no request of their own comes after them)
    const WITHIN = new Set(["webSearch", "imageGeneration"]);
    const label = (it: any) => it.type === "commandExecution" ? "shell" : it.type === "mcpToolCall" ? `${it.server ?? "mcp"}.${it.tool ?? "tool"}` : it.type === "fileChange" ? "edit" : it.type === "webSearch" ? "web_search" : String(it.type);
    const what = (it: any) => it.type === "commandExecution" ? String(it.command ?? "")
      : it.type === "mcpToolCall" ? JSON.stringify(it.arguments ?? {})
      : it.type === "fileChange" ? JSON.stringify({ path: (it.changes ?? []).map((x: any) => String(x?.path ?? "")).join(", ") })
      : it.type === "webSearch" ? JSON.stringify({ query: it.query || it.action?.query || "", ...(it.action ? { action: it.action } : {}) })
      : JSON.stringify({ path: it.path, prompt: it.prompt, text: it.text, ms: it.durationMs });
    // (what else it did: a row in plain words; one of a kind from after this version is said once a turn, and once in the log)
    const odd = new Set<string>();
    const other = (it: any) => {
      if (NO_ROW.has(it.type)) return;
      if (ROWS.has(it.type)) { toolStarted(it.id, label(it), what(it)); return toolFinished(it.id, it.status !== "failed", ""); }
      const kind = typeof it.type === "string" && /^[A-Za-z_]{1,40}$/.test(it.type) ? it.type : "unnamed";
      if (!this.odd.has(kind)) { this.odd.add(kind); this.o.log?.(`[codex] it did something this version can't show: ${kind}`); }
      if (odd.has(kind)) return;
      odd.add(kind);
      toolStarted(it.id, "unshown", JSON.stringify({ kind }));
      toolFinished(it.id, it.status !== "failed", "");
    };
    const textOf = (x: any) => Array.isArray(x) ? x.map((y) => (typeof y === "string" ? y : y?.text ?? "")).join("\n") : typeof x === "string" ? x : "";

    // (this turn lets go of its process: a dropped one ends now)
    const letGo = () => {
      const me = mine;
      if (me?.turn === hooks) { me.turn = null; me.asks.refuse(); }
      if (me?.stale && !me.turn && !me.claims) this.kill(me);
    };
    const finish = (status: string, err?: string, limit = false, by?: Ended, gone = false) => {
      if (st.ended) return;
      // (its process ends with it: the next one reads the sign-in anew)
      if (st.out && status === "failed" && mine && this.procs.get(chat) === mine) this.drop(chat);
      letGo();
      if (status === "completed") end("completed");
      else if (status === "interrupted") end("interrupted");
      else {
        const words = err ?? lastError ?? "Codex's turn failed.";
        if (limit || sawFull || isLimitError({ message: words })) st.limited = true;
        const kind = gone ? "program" : codexEnd(fault);
        end("error", words, by, kind === "unknown" && st.limited ? "limit" : kind);
      }
    };
    const ownIn = (t: string, begins: boolean): Own => this.o.own?.(chat, t, begins) ?? [];
    const compacted = () => { try { this.o.onCompact?.(chat); } catch {} };
    // (Codex keeps the sign-in it has in memory, also when it's refused and the person has signed in with another account
    //  since: its process ends with this turn, and the next one reads the sign-in there is)
    const refused = () => { if (this.procs.get(chat) === mine) this.drop(chat); };
    const hooks: Hooks = {
      end: (outcome, message, by) => finish(outcome === "error" ? "failed" : outcome, message, false, by, true),
      runsOn: () => {
        if (st.ended || !mine) return;
        const { model, effort } = runs(mine), e = { type: "turn_info", ...(model ? { model } : {}), ...(effort ? { effort } : {}) }, s = JSON.stringify(e);
        if ((model || effort) && s !== told) { told = s; emit(e); }
      },
      onNote(m) {
        if (st.ended) return;
        if (Date.now() - usedAt > USED_MS) used();
        const pr = m.params ?? {};
        // (the subscription full while this turn runs: a failure then is its limit)
        if (m.method === "account/rateLimits/updated") {
          const rl = pr.rateLimits ?? pr;
          if ([rl?.primary, rl?.secondary].some((w: any) => typeof w?.usedPercent === "number" && w.usedPercent >= 100)) sawFull = true;
          return;
        }
        // (notes that come before turn/start answers are held, then replayed for this turn)
        if (!codexTurn) { early.push(m); return; }
        if (pr.turnId && pr.turnId !== codexTurn) return;
        const it = pr.item;
        // (a call the model makes is an answer to a request, also when it says nothing with it)
        if (m.method === "item/started" && it && TOOLISH.has(it.type)) reads.work();
        if (m.method === "item/started" && it && TOOLISH.has(it.type) && it.type !== "webSearch") toolStarted(it.id, label(it), what(it));
        else if (m.method === "item/completed" && it) {
          if (it.type === "agentMessage" || it.type === "reasoning") { reads.request(); reads.work(); }
          else if (it.type === "userMessage") {
            // Confirmation is enough for another agent's message. The person's own words,
            // including answers to questions, still need work in response.
            const said = Array.isArray(it.content) ? asOne(it.content.map((y: any) => (typeof y === "string" ? y : y?.text ?? ""))) : textOf(it.content);
            if (!prompted && said === asked) { prompted = true; reads.prompt(); }
            else if (!said) { reads.step(); reads.request(); }
            else if (!reads.took(said)) reads.step();
          }
          else if (TOOLISH.has(it.type)) { if (!calls.has(it.id)) reads.work(); if (!WITHIN.has(it.type)) reads.step(); }
          if (it.type === "agentMessage" && it.text) text(`codex:${mine?.thread ?? "t"}:${it.id}`, it.text);
          else if (it.type === "contextCompaction") compacted();
          else if (it.type === "reasoning") { const r = textOf(it.summary) || textOf(it.content); if (r) emit({ type: "thinking_delta", text: r }); }
          else if (it.type === "imageGeneration") { toolStarted(it.id, label(it), what(it)); drew(it); }
          else if (TOOLISH.has(it.type)) {
            toolStarted(it.id, label(it), what(it));
            const ok = !["failed", "declined"].includes(it.status) && !it.error && (it.exitCode === undefined || it.exitCode === null || it.exitCode === 0);
            const out = it.type === "commandExecution" ? it.aggregatedOutput : it.type === "mcpToolCall" ? (it.error?.message ?? (it.result?.content ?? []).map((x: any) => x?.text ?? "").join("")) : it.type === "imageView" ? "" : what(it);
            toolFinished(it.id, ok, String(out ?? ""), it.exitCode === 137 || wasKilled(String(out ?? "")));
          } else other(it);
        } else if (m.method === "error" && pr.error?.message && !pr.willRetry) {
          lastError = String(pr.error.message); fault = pr.error;
          if (isLimitError(pr.error)) st.limited = true;
          if (pr.error.codexErrorInfo === "unauthorized") refused();
          st.out = isSignedOut(pr.error);
        } else if (m.method === "turn/completed" && pr.turn && pr.turn.id === codexTurn) {
          if (pr.turn.error) { st.out = isSignedOut(pr.turn.error); fault = pr.turn.error; }
          ended = { status: pr.turn.status, err: pr.turn.error?.message, limit: isLimitError(pr.turn.error) };
          if (pr.turn.error?.codexErrorInfo === "unauthorized") refused();
          settle();
        }
      },
    };
    const settle = () => {
      if (st.ended || !ended || steering > 0) return;
      if (ended.status === "completed" && followUps.length) {
        ended = null;
        const next = followUps.splice(0).sort((a, b) => a.n - b.n);
        for (const f of next) reads.inPrompt(f.read, f.peer);
        let all = ""; const own: [number, number][] = [];
        for (const f of next) { if (all) all += "\n\n"; for (const [a, b] of ownIn(f.text, false)) own.push([all.length + a, all.length + b]); all += f.text; }
        void start(all, own).then(() => reads.step());
        return;
      }
      finish(ended.status, ended.err, ended.limit || st.limited);
    };
    const start = async (t: string, own?: Own) => {
      const came = t;
      codexTurn = null; early = []; prompted = false;
      const o = { ...this.o.opts?.(chat) };
      // (Codex keeps what a turn chose for the thread's next ones, a thinking level for another model too: with nothing
      //  chosen now, the thread goes back to what it runs on by default, as the page says it does)
      const me = mine!;
      me.moved = null;
      if (!o.model || !o.effort) {
        await Promise.race([me.asked, Bun.sleep(USUAL_MS)]);
        if (st.ended) return;
        const now = runs(me), model = o.model ?? me.usual.model, effort = o.effort ?? me.usual.effort ?? (model ? me.levels.get(model) : undefined);
        if (!o.model && model && model !== now.model) o.model = model;
        if (!o.effort && effort && effort !== (me.effort ?? me.levels.get(o.model ?? now.model ?? ""))) o.effort = effort;
      }
      try { asked = t = handing?.(t) ?? t; } catch (e: any) { return finish("failed", `Codex wasn't given the message: ${e?.message ?? e}`); }
      if (o.model) me.model = o.model;
      if (o.effort) me.effort = o.effort;
      hooks.runsOn();
      const r = await mine!.req("turn/start", { threadId: mine!.thread, input: inPieces(t, own ? (t === came ? own : []) : ownIn(t, true)), ...(o.model ? { model: o.model } : {}), ...(o.effort ? { effort: o.effort } : {}) });
      if (st.ended) return;
      if (r.error) { fault = r.error; return finish("failed", String(r.error.message), isLimitError(r.error)); }
      codexTurn = r.result?.turn?.id ?? null;
      if (codexTurn) mine!.meter.turns.add(codexTurn);
      if (!codexTurn) return finish("failed", "Codex didn't start a turn");
      const held = early; early = [];
      for (const m of held) { const pr = m.params ?? {}; const of = pr.turnId ?? pr.turn?.id; if (!of || of === codexTurn) hooks.onNote(m); }
    };
    const stopWaiting = () => end("interrupted");
    const begin = async () => {
      if (st.ended) return;
      if (this.stopped) return end("interrupted");
      st.began = true;
      at = usedAt = Date.now();
      emit({ type: "turn_started" });
      try {
        const me = await this.ensure(chat, account, () => !st.ended);
        me.claims--;
        if (st.ended || this.stopped || me.dead) {
          if (me.stale && !me.turn && !me.claims) this.kill(me);
          return end(this.stopped ? "interrupted" : "error", "Codex stopped.");
        }
        mine = me;
        if (me.said) me.before = commandsNow(me.p.pid);
        me.turn = hooks;
        this.waiting.delete(stopWaiting);
        // (its thread was lost: the message again, with what the new one hasn't been told)
        const lost = me.anew;
        me.anew = false;
        await start(lost && anew ? anew() : prompt);
      } catch (e: any) { end(this.stopped ? "interrupted" : "error", `Couldn't start Codex: ${e?.message ?? e}`); }
    };
    this.last.set(chat, slot);
    void slot.then(() => { if (this.last.get(chat) === slot) this.last.delete(chat); });
    // (till it has its process, which stopAll ends with its turn)
    this.waiting.add(stopWaiting);
    if (before) { void before.then(begin, begin); } else void begin();
    const self = this;
    const canSteer = () => !(st.ended || !mine || mine.dead || mine.turn !== hooks || !codexTurn);
    return {
      id: turnId,
      get ended() { return st.ended; },
      get limited() { return st.limited; },
      // (only this turn's own process, and only while this turn runs: a late interrupt never touches a later turn)
      interrupt() {
        if (st.ended) return;
        const me = mine;
        if (me && me.turn === hooks) {
          me.turn = null;
          const cmds = me.stopping = holdCommands(me.p.pid, me.before);
          const endIt = () => { if (self.procs.get(chat) === me) self.procs.delete(chat); if (!me.dead) self.kill(me); };
          // (the next turn waits for Codex's answer: a refusal, or none in time, ends this process (it may still be
          //  running this turn); either way the next turn starts on its own, never beside this one. The commands it
          //  began are held till then, so it takes none of them for one that failed, and goes on; but not for long)
          if (codexTurn && !me.stale && !me.dead) {
            const soon = setTimeout(cmds, HELD_MS);
            hold = Promise.race([me.req("turn/interrupt", { threadId: me.thread, turnId: codexTurn }), Bun.sleep(INTERRUPT_MS).then(() => ({ error: { message: "no answer" } }))])
              .then((r: Msg) => { clearTimeout(soon); cmds(); me.stopping = undefined; if (r.error && !me.turn && !me.claims) endIt(); });
            me.asks.refuse();
          } else endIt();
        }
        end("interrupted");
      },
      canSteer: () => canSteer(),
      steer(t: string, read?: () => void, person: boolean | null = true) {
        if (!mine || !canSteer()) return false;
        const n = ++steerN, peer = person === false;
        const received = read ? reads.sending(t, read, peer) : undefined;
        steering++;
        void mine.req("turn/steer", { threadId: mine.thread, expectedTurnId: codexTurn, input: inPieces(t, ownIn(t, false)) }).then((r) => {
          steering--;
          const accepted = received ? received(!r.error) : !r.error;
          if (!accepted) followUps.push({ n, text: t, read, peer });
          settle();
        });
        return true;
      },
      done,
    };
  }
}
