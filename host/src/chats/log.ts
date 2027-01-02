// A conversation's event log. The host is its only writer, and numbers every event (seq, from 1, never reused); a
// client keeps its own copy and asks for "everything after N", and nothing is ever edited in place, so catching up
// costs only what's new. On disk, per conversation (a folder named by its id):
//   meta.json             what the conversation is: a versioned state file (state-file.ts, CHAT_META, CHAT_META_HELD,
//                         CHAT_META_ARCHIVED)
//   live.jsonl            the events since the last closed chunk, one JSON object per line, appended
//   waiting.json          only while messages wait, for the turn before them, for their agent's program, or to be tried
//                         again: what they came with that no event says (Waits), so they're given as they were sent
//   chunks/<a>-<b>.jsonl  closed chunks of events a..b, never changed again (Cloud keeps them as they close). A line that can't
//                         be read stays as it is, and costs its own event alone (gaps)
//   live.kept-<sum>.jsonl a live.jsonl as it was, where it couldn't go on as it was (readLive): nothing reads or removes it
// An event is {seq, t, method, params}: "chat.message" (a message, the person's or an agent's; one that starts a turn of
// its own names it, turn_id), "chat.receipt" (what became of a message: delivered into a running turn, queued for the
// next one, started with the next one, or dropped), "chat.given" (what its agent is about to be given, and where its own
// record ended then: agents/given.ts), "chat.back" (its agent's context is that of the end of an earlier turn again, `to`), "chat.ask" and "chat.dismiss" (questions.ts), "chat.stop" (endings.ts) or "turn.event" (a turn's event, as the drivers emit them, with the
// agent that ran it). Messages and receipts are synced to disk as they're written (what a restart recovers from). The line format's version is meta's `log`; a log newer than this host reads is refused.
import { createHash } from "node:crypto";
import { closeSync, existsSync, fsyncSync, mkdirSync, openSync, readdirSync, readFileSync, renameSync, rmSync, statSync, truncateSync, writeFileSync, writeSync } from "node:fs";
import { basename, join } from "node:path";
import { forThePerson, inOwnRoom, readState, writeFileAtomic, writeState, type StateFormat } from "../state-file.ts";
import { CHAT_AGENTS, type ChatAgent } from "../agents/programs.ts";

export type LogEvent = { seq: number; t: number; method: string; params: Record<string, unknown> };
export type ChatMeta = {
  id: string; title: string; agent: ChatAgent; created: number; updated: number;
  /** the line format of live.jsonl and chunks/ */
  log: number;
  /** Claude Code's session for it (a UUID), and whether Claude Code has started it */
  session: string; started: boolean;
  /** Codex's thread for it, once Codex started one */
  thread?: string;
  /** the person's choices for it: a model, a thinking level */
  model?: string; effort?: string;
  /** an open model's: its temperature, and the most steps of a turn (0: no limit); none: as the host has them. They stay
   *  with the conversation, whichever agent it's on */
  temperature?: number; maxSteps?: number;
  /** what its agent may do without asking (agents/modes.ts); none: everything, as its program's default here */
  mode?: string;
  /** the folder the person chose for it to work in while it's on such a mode (agents/folder.ts); none: the host's */
  folder?: string;
  /** the time zone the person's last message came from (web/workspace/person-time.ts) */
  zone?: string;
  /** it's held back, on an agent that has no modes: the next agent that has them gets one that asks */
  held?: true;
  /** the same choices as they were for the agents it isn't on now: back on one, they're its own again */
  others?: Partial<Record<ChatAgent, { model?: string; effort?: string; mode?: string }>>;
  /** what its agent last asked the person, as a host before questions had ids kept it (questions.ts works them out from
   *  the log instead): read, never written */
  asking?: string;
  /** the key its maker gave it (chat.create key): the same one again is this conversation, never a second */
  key?: string;
  /** taken in from an agent's file: which agent's, so that a second time isn't one unsaid (agentfile/take.ts) */
  came?: string;
  /** where in its log its agent last started afresh (Chats.clear) */
  cleared?: number;
  /** …and what that event says of the turn its agent goes on with, for a host killed before it was written (Chats.clearAndGoOn) */
  goes?: { goes: string; why: "filter" | "full"; again?: true; /** what the person gives it to begin with, till that's a message in the log: never in the event */ note?: Note };
  /** …and which messages went on waiting through that (Chats.clear), for the same */
  stays?: string[];
  /** where its agents' context was at the end of its last turns that ended well, the oldest first (Chats.goBack) */
  places?: Place[];
  /** its agent's context was put back to the end of an earlier turn, and its agent hasn't done anything since that it was told
   *  so with: where in the log that was; person: what was refused was the person's alone; itself: by itself, from which turn, and
   *  who had sent what that was given; did: what it had done since then (went-back.ts) */
  back?: { at: number; agent: ChatAgent; person?: true; itself?: { turn: string; from: string[] }; did?: string };
  /** its agent's program made a summary of its context since that was last empty, which keeps the person's own messages word for
   *  word (Codex's does): places after that still have them */
  summed?: true;
  /** Claude Code's session goes on from another one, from this message of that, and hasn't begun yet */
  from?: Spot;
  /** an open model's session is still to be put back to the end of this turn: before its next one */
  put?: string;
  /** its program no longer had its session, and it goes on in a new one that hasn't been given the end of the chat yet: where
   *  in its log that was, and which agent's (Chats.lost) */
  lost?: { at: number; agent: ChatAgent; };
  /** its person archived it (Chats.archive): since when, what it was called then, and what that stopped */
  archived?: { at: number; title: string; stopped: Stopped; /** whoever waited for it was told */ told?: true };
};
/** What archiving a conversation stopped, a line for each: its watches, its sensors, its jobs, and what they had seen that its
 *  agent wasn't told yet. */
export type Stopped = { watches: string[]; sensors: string[]; jobs: string[]; wakes: string[] };
export const STOPPED = ["watches", "sensors", "jobs", "wakes"] as const;
/** Somewhere in an agent's own record: of which session, and what stands there (each driver's own). */
export type Spot = { in: string; id: string; /** the session where that turn ran, if `in` began from it (Claude Code): what `in` has of it may begin at a summary */ of?: string };
/** at: when that turn ended, began: when it began; yours: the person's earlier messages are word for word in there, though a
 *  summary was made (ChatMeta.summed). */
export type Place = Spot & { turn: string; at: number; agent: ChatAgent; began?: number; yours?: true };
/** What the person gives an agent with its empty context: a message of theirs, as Chats.send takes it. */
export type Note = { text: string } & Record<string, unknown>;
/** So many of the last places are all kept; of those before, the last of each hour for a day, and of each day before that. (A
 *  host before 0.1.39 keeps the last 8 alone.) */
export const PLACES = 8, PLACES_MAX = 40;
const HOUR = 3_600_000, DAY = 24 * HOUR;
/** Each agent's places by themselves, as one can go back only to its own. */
export function thinned(places: readonly Place[], now: number): Place[] {
  const seen = new Set<string>(), n = new Map<ChatAgent, number>(), kept: Place[] = [];
  for (const p of [...places].reverse()) {
    const k = (n.get(p.agent) ?? 0) + 1, old = now - p.at > DAY, slot = `${p.agent} ${old ? "d" : "h"} ${Math.floor(p.at / (old ? DAY : HOUR))}`;
    n.set(p.agent, k);
    if (k > PLACES && seen.has(slot)) continue;
    if (k > PLACES) seen.add(slot);
    kept.push(p);
  }
  return kept.slice(0, PLACES_MAX).reverse();
}

export const LOG_FORMAT = 1;
export const CHAT_ID_RE = /^[a-z2-7]{16}$/;
/** How the id begins that a message of another host's has here (messages/away.ts). That host sends it again until its agent
 *  has it, so what became of it has to be right whenever this one stops: it counts as had once it's written down that its
 *  agent is being given it (a receipt, "dispatching"). */
export const AWAY_ID = "ap-";
const SESSION_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const THREAD_RE = /^[0-9A-Za-z][0-9A-Za-z_-]{0,127}$/;
// (a model or effort goes on an agent's argv as the value of --model or --effort: it starts with a letter or digit, so
//  it can never be read as a flag of its own)
const OPT_RE = /^[A-Za-z0-9][A-Za-z0-9._:\/-]{0,63}$/;
// (a chunk closes at a turn's end, and every CHUNK_EVENTS events in a long turn)
const CHUNK_EVENTS = 500;

export const isSpot = (x: any): x is Spot => !!x && typeof x === "object" && [x.in, x.id].every((s) => typeof s === "string" && THREAD_RE.test(s));
const isOf = (x: unknown) => x === undefined || typeof x === "string" && THREAD_RE.test(x);
/** What's kept for going back to an earlier turn, and going on afresh. An agent's program makes some of these ids: one that's odd is
 *  left out, and the conversation opens without it. */
const BACK_KEYS: { [k in "places" | "back" | "from" | "put" | "goes" | "stays"]: (x: any) => boolean } = {
  places: (x) => Array.isArray(x) && x.length > 0,
  back: (x) => !!x && Number.isSafeInteger(x.at) && x.at > 0 && CHAT_AGENTS.includes(x.agent) && (x.person === undefined || x.person === true),
  from: (x) => isSpot(x) && isOf((x as Spot).of),
  put: (x) => typeof x === "string" && THREAD_RE.test(x),
  goes: (x) => !!x && typeof x.goes === "string" && (x.why === "filter" || x.why === "full") && (x.again === undefined || x.again === true) && (x.note === undefined || !!x.note && typeof x.note.text === "string"),
  stays: (x) => Array.isArray(x) && x.every((id) => typeof id === "string"),
};
const isPlace = (p: any): p is Place => isSpot(p) && isOf((p as Place).of) && typeof (p as Place).turn === "string" && Number.isSafeInteger((p as Place).at) && CHAT_AGENTS.includes((p as Place).agent);
const withoutOdd = (d: any) => {
  if (!d || typeof d !== "object") return d;
  const m = { ...d };
  if (Array.isArray(m.places)) m.places = m.places.filter(isPlace).slice(-PLACES_MAX).map(({ began, yours, ...p }: Place) => ({ ...p, ...(Number.isSafeInteger(began) ? { began } : {}), ...(yours === true ? { yours } : {}) }));
  for (const [k, is] of Object.entries(BACK_KEYS)) if (k in m && !is(m[k])) delete m[k];
  return m;
};
const isMeta = (m: any): m is ChatMeta => !!m && typeof m === "object"
  && CHAT_ID_RE.test(m.id) && typeof m.title === "string" && m.title.length <= 200 && CHAT_AGENTS.includes(m.agent)
  && Number.isSafeInteger(m.created) && Number.isSafeInteger(m.updated) && Number.isSafeInteger(m.log) && m.log >= 1
  && typeof m.session === "string" && SESSION_RE.test(m.session) && typeof m.started === "boolean"
  && (m.thread === undefined || (typeof m.thread === "string" && THREAD_RE.test(m.thread)))
  && (m.model === undefined || (typeof m.model === "string" && OPT_RE.test(m.model)))
  && (m.effort === undefined || (typeof m.effort === "string" && OPT_RE.test(m.effort)))
  && (m.temperature === undefined || validTemperature(m.temperature)) && (m.maxSteps === undefined || validSteps(m.maxSteps))
  && (m.mode === undefined || (typeof m.mode === "string" && OPT_RE.test(m.mode)))
  && (m.others === undefined || (typeof m.others === "object" && m.others !== null && Object.entries(m.others).every(([a, c]: [string, any]) => (CHAT_AGENTS as readonly string[]).includes(a) && !!c && typeof c === "object"
    && [c.model, c.effort, c.mode].every((v) => v === undefined || (typeof v === "string" && OPT_RE.test(v))))))
  && (m.folder === undefined || (typeof m.folder === "string" && m.folder.length > 0 && m.folder.length <= 1024))
  && (m.zone === undefined || (typeof m.zone === "string" && m.zone.length <= 100))
  && (m.held === undefined || m.held === true)
  && (m.cleared === undefined || (Number.isSafeInteger(m.cleared) && m.cleared > 0))
  && (m.lost === undefined || (!!m.lost && Number.isSafeInteger(m.lost.at) && m.lost.at > 0 && CHAT_AGENTS.includes(m.lost.agent)))
  && (m.archived === undefined || (!!m.archived && Number.isSafeInteger(m.archived.at) && typeof m.archived.title === "string" && !!m.archived.stopped && STOPPED.every((k) => Array.isArray(m.archived.stopped[k]) && m.archived.stopped[k].every((x: unknown) => typeof x === "string"))))
  && (m.asking === undefined || (typeof m.asking === "string" && m.asking.length <= 4000));

export const CHAT_META: StateFormat<ChatMeta | null> = {
  name: "chat meta",
  version: 1,
  initial: () => null,
  check(d) { const m = withoutOdd(d); if (!isMeta(m)) throw new Error("a conversation's meta"); return m; },
};
/** The same, of a conversation whose agent may not do everything (or one of its agents mayn't): a later version, so a
 *  host put back to one from before modes leaves it closed (it says to upgrade), rather than run it without its limits.
 *  One no longer held back is written as version 1 again. */
const CHAT_META_HELD: StateFormat<ChatMeta | null> = { ...CHAT_META, version: 2 };
/** The same, of an archived one: a host from before there were any leaves it closed, rather than run it. Taken back out, it's
 *  written as before. */
const CHAT_META_ARCHIVED: StateFormat<ChatMeta | null> = { ...CHAT_META, version: 3 };
const isHeld = (m: ChatMeta) => m.mode !== undefined || m.held === true || Object.values(m.others ?? {}).some((c) => c?.mode !== undefined);
export function readMeta(path: string): ChatMeta | null {
  let v: unknown;
  try { v = JSON.parse(readFileSync(path, "utf8"))?.v; } catch {}
  return readState(path, v === 3 ? CHAT_META_ARCHIVED : v === 2 ? CHAT_META_HELD : CHAT_META);
}
export const validOption = (s: string) => OPT_RE.test(s);
export const validTemperature = (n: unknown): n is number => typeof n === "number" && n >= 0 && n <= 2;
export const validSteps = (n: unknown): n is number => Number.isSafeInteger(n) && (n as number) >= 0;

/** What no event says of what waits: the turn that waits for its program (`turn`), with the model and thinking level it
 *  started with; the turn whose agent wasn't signed in, and is by now, but no turn could begin yet (`go`); the turn an update
 *  cut off, which goes on after it (`on`; `stop`: "Stop everything" did), and the one that was to before that, should its agent never have had this one
 *  (`was`); whose the person said that a message is, by its id (`to`: chats.ts promise); and what was
 *  open beside the chat as each message was sent (by the message's id). */
export type Waits = { turn?: { id: string; model?: string; effort?: string }; go?: string; on?: string; stop?: true; was?: string; to?: Record<string, string>; context: Record<string, unknown> };
export const WAITING: StateFormat<Waits | null> = {
  name: "waiting messages",
  version: 1,
  initial: () => null,
  check(d: any) {
    const t = d?.turn ?? { id: "" };
    if (!d?.context || typeof d.context !== "object" || typeof t.id !== "string" || [d.go, d.on, d.was].some((x) => !["undefined", "string"].includes(typeof x)) || [t.model, t.effort].some((v) => v !== undefined && !(typeof v === "string" && OPT_RE.test(v)))) throw new Error("what waits");
    return d;
  },
};

const chunkName = /^(\d{12})-(\d{12})\.jsonl$/;
const pad = (n: number) => String(n).padStart(12, "0");
type Chunk = { a: number; b: number; file: string };
type Range = [number, number];

/** A file's bytes are on the disk. */
function synced(file: string) { const fd = openSync(file, "r"); try { fsyncSync(fd); } finally { closeSync(fd); } }
/** …and a folder's names; throws where they aren't. */
function syncFolder(dir: string) {
  try { synced(dir); } catch (e) {
    // Windows and some file systems don't support syncing a directory.
    const code = (e as NodeJS.ErrnoException).code;
    if (code !== "EINVAL" && code !== "ENOTSUP" && !(process.platform === "win32" && (code === "EPERM" || code === "EISDIR"))) throw e;
  }
}
/** The event in a line; null: it can't be read as one. */
function eventIn(line: string): LogEvent | null {
  let e: LogEvent | null;
  try { e = JSON.parse(line); } catch { return null; }
  // (a number that no chunk's name has room for is none)
  return Number.isSafeInteger(e?.seq) && e!.seq > 0 && e!.seq < 1e12 && typeof e!.method === "string" && !!e!.params && typeof e!.params === "object" ? e : null;
}
/** The most of `all` whose numbers go up, in their order: one whose own number is wrong doesn't take the others with it. */
function ordered<T>(all: T[], num: (x: T) => number): T[] {
  if (all.every((x, i) => !i || num(all[i - 1]) < num(x))) return all;
  // (ends[k]: where the best row of k + 1 ends; was[i]: what comes before all[i] in its row)
  const ends: number[] = [], was: number[] = [];
  all.forEach((x, i) => { let k = ends.findIndex((j) => num(all[j]) >= num(x)); if (k < 0) k = ends.length; was[i] = k ? ends[k - 1] : -1; ends[k] = i; });
  const out: T[] = [];
  for (let i = ends.at(-1)!; i >= 0; i = was[i]) out.push(all[i]);
  return out.reverse();
}
/** A chunk's lines that are events of its numbers, in order. */
const good = (c: Chunk, ls: string[]) => ordered(ls.flatMap((l) => { const e = eventIn(l); return e && e.seq >= c.a && e.seq <= c.b ? [{ l, e }] : []; }), (x) => x.e.seq);
/** What of a..b isn't among these numbers, which go up. */
function between(nums: number[], a: number, b: number): Range[] {
  const out: Range[] = [];
  for (const n of nums) { if (n > a) out.push([a, n - 1]); a = n + 1; }
  if (a <= b) out.push([a, b]);
  return out;
}

export class ConversationLog {
  readonly dir: string;
  meta: ChatMeta;
  /** what no event says of what waits, if anything does (saveWaits) */
  waits: Waits | null = null;
  private live: LogEvent[] = [];
  private chunks: Chunk[] = [];
  last = 0;
  /** the person's latest messages, by id: their receipts are written as theirs */
  private theirs = new Set<string>();
  /** each new event, after it's on disk (the host sends it to every connected client) */
  onEvent: ((e: LogEvent) => void) | null = null;
  /** each chunk as it closes (Cloud keeps it) */
  onChunk: ((file: string) => void) | null = null;
  /** a chunk that didn't close when an event filled it (the event itself is on disk; the chunk closes later) */
  onCloseError: ((e: Error) => void) | null = null;

  /** Open a conversation's log; with `meta`, make a new one. */
  constructor(dir: string, meta?: ChatMeta) {
    this.dir = dir;
    inOwnRoom(dir, () => mkdirSync(join(dir, "chunks"), { recursive: true, mode: 0o700 }));
    if (meta) { this.meta = meta; this.saveMeta(); }
    else {
      const m = readMeta(join(dir, "meta.json"));
      if (!m) throw new Error(`${dir}: no conversation here`);
      if (m.log > LOG_FORMAT) throw new Error(`${dir}: its log was written by a newer Sagebrush (format ${m.log}; this one reads up to ${LOG_FORMAT}): upgrade Sagebrush`);
      this.meta = m;
      // (one that can't be read costs the messages what they came with, never the conversation)
      try { this.waits = readState(join(dir, "waiting.json"), WAITING); } catch {}
    }
    for (const f of readdirSync(join(dir, "chunks"))) {
      const m = chunkName.exec(f);
      if (m) this.chunks.push({ a: Number(m[1]), b: Number(m[2]), file: join(dir, "chunks", f) });
    }
    this.chunks.sort((x, y) => x.a - y.a);
    this.last = this.chunks.at(-1)?.b ?? 0;
    if (existsSync(join(dir, "live.jsonl"))) this.readLive();
  }

  /** What live.jsonl has. Every whole line of it is kept, with its number. Where the file can't go on as it is (a line
   *  that can't be read, numbers that don't follow, an end cut short), its events become closed chunks, and the file itself
   *  is set aside as it was, beside them (`kept`). A host from before this reads what's then there as this one does. */
  private readLive() {
    const lf = join(this.dir, "live.jsonl"), text = readFileSync(lf), all: { e: LogEvent; start: number; end: number }[] = [];
    // (numbers of lines that can't be read at the end: they were given, so they aren't given again)
    let bad = false, after = 0, at = 0;
    for (let nl; (nl = text.indexOf(10, at)) >= 0; at = nl + 1) {
      const l = text.toString("utf8", at, nl);
      if (!l.trim()) continue;
      const e = eventIn(l);
      if (e) { all.push({ e, start: at, end: nl + 1 }); after = 0; } else { bad = true; after++; }
    }
    // (a last one that lacks only its line's end is whole)
    const rest = eventIn(text.toString("utf8", at));
    if (rest) { all.push({ e: rest, start: at, end: text.length }); bad = true; after = 0; at = text.length; }
    const inOrder = ordered(all, (x) => x.e.seq), runs: { a: number; b: number; lines: typeof all }[] = [], had = this.chunks.length, committed = this.last;
    if (inOrder.length < all.length) bad = true;
    // (lines a closed chunk already holds are skipped: a chunk whose live.jsonl couldn't be emptied leaves its events there.
    //  Where the chunk itself can't give one of them, this file is the one that has it, and isn't emptied later)
    // (several renames can be visible without a successful directory sync. A power cut can spare a later name and lose an
    //  earlier one: what's only here is kept, even below the highest number)
    let k = 0;
    for (const x of inOrder) {
      const n = x.e.seq;
      while (k < had && this.chunks[k].b < n) k++;
      const c = k < had && this.chunks[k].a <= n ? this.chunks[k] : null;
      if (c) { if (!bad) try { bad = this.holes(c).some(([a, b]) => a <= n && n <= b); } catch { bad = true; } continue; }
      const r = runs.at(-1);
      if (r && r.b + 1 === n) { r.b = n; r.lines.push(x); } else runs.push({ a: n, b: n, lines: [x] });
    }
    const later = runs.filter((r) => r.a > committed), earlier = runs.filter((r) => r.a <= committed), bytes = (r: (typeof runs)[number]) => r.lines.map((x) => text.toString("utf8", x.start, x.end).replace(/\n?$/, "\n")).join("");
    const chunk = (a: number, b: number, lines: string) => {
      const file = this.chunkFile(a, b);
      writeFileAtomic(file, lines);
      if (!this.chunks.some((c) => c.file === file)) this.chunks.push({ a, b, file });
      this.chunks.sort((x, y) => x.a - y.a);
    };
    for (const r of later) for (const { e } of r.lines) { this.live.push(e); this.last = e.seq; this.isTheirs(e.method, e.params); }
    // (the list's order: the last event counts, even one whose meta wasn't written after it)
    const t = this.live.at(-1)?.t;
    if (Number.isSafeInteger(t) && t! > this.meta.updated) this.meta.updated = t!;
    // Restore missing ranges as disjoint chunks for every reader, including export. The next close syncs their directory
    // before retiring the live copy.
    for (const r of earlier) chunk(r.a, r.b, bytes(r));
    if (!bad && at === text.length && later.length < 2 && (!later[0] || later[0].a === committed + 1)) return;
    const end = this.last + after, kept = join(this.dir, `live.kept-${createHash("sha256").update(text).digest("hex").slice(0, 16)}.jsonl`);
    this.last = end;
    // (only its end is cut short: as it was is kept, on the disk, and then the end is cut off. The whole lines stay where they
    //  are, those too that a chunk holds: its folder may not have synced yet)
    this.mend = !bad && later.length < 2 && (!later[0] || later[0].a === committed + 1) ? () => {
      const whole = text.lastIndexOf(10) + 1;
      if (!existsSync(kept)) {
        const tmp = join(this.dir, `.${basename(kept)}.tmp`);
        inOwnRoom(kept, () => { try { writeFileSync(tmp, text, { mode: 0o600 }); synced(tmp); } catch (e) { rmSync(tmp, { force: true }); throw e; } }, text.length);
        renameSync(tmp, kept);
        syncFolder(this.dir);
      }
      try { truncateSync(lf, whole); }
      catch (e) {
        // A read-only live file can still be replaced in a writable folder.
        if (!["EACCES", "EPERM"].includes(String((e as NodeJS.ErrnoException).code))) throw e;
        writeFileAtomic(lf, text.toString("utf8", 0, whole));
      }
    } : () => {
      // (one at a time: where the next can't be written, what's read is whole all the same)
      for (const r of later) { chunk(r.a, r.b, bytes(r)); this.live = this.live.filter((e) => e.seq > r.b); }
      // (an empty one holds the numbers that lines at the end had)
      if (after) chunk(end - after + 1, end, "");
      // (the chunks' names and this file are on the disk before it gets its other name)
      syncFolder(join(this.dir, "chunks"));
      synced(lf);
      renameSync(lf, kept);
      syncFolder(this.dir);
    };
    // (on a full disk it's read as it is, and the next event waits for this: until then nothing of the file is changed)
    try { this.mended(); } catch {}
  }
  /** live.jsonl as it can go on, before anything is written to it (readLive); throws where that can't be done now */
  private mended() {
    if (!this.mend) return;
    try { this.mend(); } catch (e) { throw new Error((this.stuck = `a part of this chat's log can't be read, and what's there can't be kept aside now (${(e as Error).message}): nothing is written to it until that can be done`)); }
    this.mend = this.stuck = null;
  }
  private mend: (() => void) | null = null;
  /** Why nothing can be added to it now; null as a rule. */
  stuck: string | null = null;
  private chunkFile = (a: number, b: number) => join(this.dir, "chunks", `${pad(a)}-${pad(b)}.jsonl`);

  /** The files in its folder that are a live.jsonl as it was before it was written anew: nothing reads or removes them. */
  get kept(): string[] { return readdirSync(this.dir).filter((f) => /^live\.kept-[0-9a-f]{16}\.jsonl$/.test(f)).sort(); }

  /** A chunk's lines, each of which is an event of its numbers, in order; one that can't be read isn't among them. Throws
   *  where the file can't be read at all. */
  private lines(c: Chunk): string[] {
    const ls = readFileSync(c.file, "utf8").split("\n").filter((l) => l.trim());
    // (also where it has all of them, and a line more)
    return this.look(c, ls).length || ls.length !== c.b - c.a + 1 ? good(c, ls).map((x) => x.l) : ls;
  }
  /** The numbers of a chunk that it has no event for, from and to: found once, by reading all of it. */
  private holes(c: Chunk): readonly Range[] { return this.lacks.get(c.file) ?? this.look(c, readFileSync(c.file, "utf8").split("\n").filter((l) => l.trim())); }
  private look(c: Chunk, ls: string[]): readonly Range[] {
    let out = this.lacks.get(c.file);
    if (!out) this.lacks.set(c.file, (out = between(good(c, ls).map((x) => x.e.seq), c.a, c.b)));
    return out;
  }
  private lacks = new Map<string, readonly Range[]>();

  /** The numbers up to the last that this log has no event for, from and to: a closed chunk that's gone, a line that can't be
   *  read. The chunks that weren't read yet are read for it. */
  gaps(): Range[] {
    const out: Range[] = [], add = (a: number, b: number) => { const was = out.at(-1); if (a > b) return; if (was && was[1] + 1 >= a) was[1] = Math.max(was[1], b); else out.push([a, b]); };
    let last = 0;
    for (const c of this.chunks) { add(last + 1, c.a - 1); for (const [a, b] of this.holes(c)) add(a, b); last = Math.max(last, c.b); }
    for (const [a, b] of between(this.live.map((e) => e.seq), last + 1, this.last)) add(a, b);
    return out;
  }

  private isTheirs(method: string, p: Record<string, unknown>) {
    if (method !== "chat.message" || p?.author !== "person" || typeof p.id !== "string") return;
    this.theirs.add(p.id); if (this.theirs.size > 200) this.theirs.delete(this.theirs.values().next().value!);
  }

  /** Write the meta (or `next`, which becomes the meta only once it's on disk). */
  saveMeta(next: ChatMeta = this.meta) { writeState(join(this.dir, "meta.json"), next.archived ? CHAT_META_ARCHIVED : isHeld(next) ? CHAT_META_HELD : CHAT_META, next); this.meta = next; }

  /** Write what a restart needs of what waits; null: nothing. */
  saveWaits(next: Waits | null) {
    const f = join(this.dir, "waiting.json");
    if (next) writeState(f, WAITING, next); else if (existsSync(f)) rmSync(f, { force: true });
    this.waits = next;
  }

  /** A new event: numbered, and on disk before anyone hears of it; with `sync` (messages and receipts, what a restart
   *  recovers from), synced to the disk too before this returns. */
  append(method: string, params: Record<string, unknown>, sync = false): LogEvent {
    this.mended();
    const e: LogEvent = { seq: this.last + 1, t: Date.now(), method, params: { ...params, conversation: this.meta.id } };
    const lf = join(this.dir, "live.jsonl");
    let size = 0, isNew = false;
    try { size = statSync(lf).size; } catch { isNew = true; }
    const line = Buffer.from(JSON.stringify(e) + "\n"), put = () => inOwnRoom(lf, () => { try {
      const fd = openSync(lf, "a", 0o600);
      try {
        for (let at = 0; at < line.length;) at += writeSync(fd, line, at, line.length - at);
        if (sync) fsyncSync(fd);
      } finally { closeSync(fd); }
      // (a new live.jsonl: its folder's entry too, so the file itself survives a power cut)
      if (sync && isNew) { try { const d = openSync(this.dir, "r"); try { fsyncSync(d); } finally { closeSync(d); } } catch {} }
    }
    catch (err) {
      // (an append that failed part way leaves no part of its line behind, or the next event would run into it)
      try { if (existsSync(lf) && statSync(lf).size > size) truncateSync(lf, size); }
      // (…and if a part is left all the same, it isn't tried again: the whole line would run into that)
      catch { throw new Error((err as Error).message); }
      throw err;
    } }, line.length);
    // (the person's own message, and what became of it)
    const ids = method === "chat.receipt" ? [params.id, ...(Array.isArray(params.ids) ? params.ids : [])] : [];
    if (method === "chat.message" && params.author === "person" && typeof params.id === "string") { forThePerson(put); this.isTheirs(method, params); }
    else if (ids.some((x) => typeof x === "string" && this.theirs.has(x))) forThePerson(put); else put();
    this.live.push(e);
    this.last = e.seq;
    this.meta.updated = e.t;
    try { this.onEvent?.(e); } catch {}
    // (the event is on disk: a chunk that can't close now doesn't undo it, and closes later; the caller goes on)
    if (this.live.length >= CHUNK_EVENTS) { try { this.close(); } catch (err) { try { this.onCloseError?.(err as Error); } catch {} } }
    return e;
  }

  /** The live events become a closed chunk (at a turn's end, and every CHUNK_EVENTS events). Once the chunk is in
   *  place its events are closed, whatever follows: emptying live.jsonl and writing the meta are tried, and a reader
   *  of the folder skips what a chunk already holds. */
  close() {
    // (on a full disk it can wait: never from the person's part of the host's own room, whoever's write it came after)
    forThePerson(() => this.closes(), { left: 0 });
  }
  private closes() {
    this.mended();
    if (!this.live.length) { this.saveMeta(); return; }
    const a = this.live[0].seq, b = this.live.at(-1)!.seq;
    const file = this.chunkFile(a, b);
    // A failed file sync leaves the log open. After the rename the chunk owns these numbers even if
    // the folder sync fails. In that case keep the live copy too, until a later close syncs the folder.
    let failed: Error | null = null;
    writeFileAtomic(file, this.live.map((e) => JSON.stringify(e)).join("\n") + "\n", (dir) => {
      try { syncFolder(dir); } catch (e) { failed = e as Error; }
    });
    this.chunks.push({ a, b, file });
    this.live = [];
    try { this.onChunk?.(file); } catch {}
    if (!failed) try { writeFileSync(join(this.dir, "live.jsonl"), "", { mode: 0o600 }); } catch (e) { failed = e as Error; }
    try { this.saveMeta(); } catch (e) { failed ??= e as Error; }
    if (failed) throw failed;
  }

  /** The events of these numbers (each once, going up): only their lines are parsed. `lines`: the chunks' lines read
   *  before, for a caller that asks again and again. Throws where one isn't there, or can't be read. */
  pick(seqs: readonly number[], lines = new Map<string, string[]>()): LogEvent[] {
    let k = 0;
    return seqs.map((n) => {
      while (k < this.chunks.length && this.chunks[k].b < n) k++;
      const c = this.chunks[k];
      let e: LogEvent | undefined;
      if (c && c.a <= n) {
        let ls = lines.get(c.file);
        if (!ls) lines.set(c.file, (ls = this.lines(c)));
        e = this.holes(c).length ? ls.map((l) => JSON.parse(l) as LogEvent).find((x) => x.seq === n) : JSON.parse(ls[n - c.a] ?? "null");
      } else e = this.live[n - (this.live[0]?.seq ?? 0)]?.seq === n ? this.live[n - this.live[0].seq] : this.live.find((x) => x.seq === n);
      if (e?.seq !== n) throw new Error(`event ${n} isn't in its log`);
      return e;
    });
  }

  /** Events after `n` whose line has one of `words`, a chunk's at a time, each with the number of the last event looked at
   *  (only those lines are parsed: a long log's few events of one kind, cheaply). */
  *having(n: number, words: readonly string[]): Generator<{ events: LogEvent[]; upto: number }> {
    const has = (l: string) => words.some((w) => l.includes(w));
    let upto = n;
    // (by its number, not its place: chunks are added while this is read)
    for (let c; (c = this.chunks.find((c) => c.b > upto));) {
      const events = this.lines(c).filter(has).map((l) => JSON.parse(l) as LogEvent).filter((e) => e.seq > upto);
      upto = c.b;
      yield { events, upto };
    }
    if (this.last > upto) yield { events: this.live.filter((e) => e.seq > upto && has(JSON.stringify(e))), upto: this.last };
  }

  /** The lines of the events before `before`, a chunk's at a time, the last first (each chunk's in order). */
  *back(before: number): Generator<string[]> {
    // (what's live now: it may close into a chunk while this is read)
    const live = this.live.filter((e) => e.seq < before).map((e) => JSON.stringify(e)), chunks = this.chunks.filter((c) => c.a < before);
    if (live.length) yield live;
    for (const c of chunks.reverse()) {
      const lines = this.lines(c);
      yield c.b < before ? lines : this.holes(c).length ? lines.filter((l) => (JSON.parse(l) as LogEvent).seq < before) : lines.slice(0, before - c.a);
    }
  }

  /** The last of the events after `n` and before `before`, in order: at most `max` of them and about `maxBytes` of JSON
   *  (always at least one). Only what's near the end is read, however long the log. `as`: each as it's given. */
  end(n: number, max: number, maxBytes: number, before = Infinity, as = (e: LogEvent) => e): LogEvent[] {
    const out: LogEvent[] = [];
    let bytes = 0;
    for (const lines of this.back(before)) {
      for (let i = lines.length - 1; i >= 0; i--) {
        const was: LogEvent = JSON.parse(lines[i]);
        if (was.seq <= n || out.length >= max) return out.reverse();
        const e = as(was), size = Buffer.byteLength(e === was ? lines[i] : JSON.stringify(e));
        if (out.length && bytes + size > maxBytes) return out.reverse();
        out.push(e); bytes += size;
      }
      if (out.length >= max) break;
    }
    return out.reverse();
  }

  /** What the agent's files are: the latest event of each, the latest `max` of them, in order. A long log is read a chunk
   *  at a time, the host's other work going on between them, and only what came since the next time. */
  async files(max: number): Promise<LogEvent[]> {
    for (const { events, upto } of this.having(this.filesTo, ['"type":"artifact"'])) {
      for (const e of events) {
        const x = e.params.event as { type?: unknown; id?: unknown; path?: unknown; body?: unknown } | undefined;
        // (asked for twice at once: what's newer stays)
        if (x?.type !== "artifact" || typeof x.id !== "string" || (this.filesAt.get(x.id)?.seq ?? 0) > e.seq) continue;
        // (its text isn't kept: the page reads the file itself; that of one it can't, if it's short)
        const body = x.path === undefined && typeof x.body === "string" && x.body.length <= 4000 ? x.body : "", left = typeof x.body === "string" && x.body !== body ? { body_left: x.body.length } : {};
        this.filesAt.delete(x.id);
        this.filesAt.set(x.id, { ...e, params: { ...e.params, event: { ...x, body, ...left } } });
      }
      this.filesTo = Math.max(this.filesTo, upto);
      await new Promise<void>((r) => setImmediate(r));
    }
    return [...this.filesAt.values()].sort((a, b) => a.seq - b.seq).slice(-max);
  }
  private filesAt = new Map<string, LogEvent>();
  private filesTo = 0;

  /** The ids of all the messages it says anything of: what came, and what was taken back before it did. Read as files() is. */
  async messages(): Promise<ReadonlySet<string>> {
    for (const { events, upto } of this.having(this.idsTo, ['"method":"chat.message"', '"method":"chat.receipt"'])) {
      for (const e of events) if ((e.method === "chat.message" || e.method === "chat.receipt") && typeof e.params.id === "string") this.ids.add(e.params.id);
      this.idsTo = Math.max(this.idsTo, upto);
      await new Promise<void>((r) => setImmediate(r));
    }
    return this.ids;
  }
  private ids = new Set<string>();
  private idsTo = 0;

  /** Events after `n`, in order, at most `max` of them and about `maxBytes` of JSON (always at least one): the rest
   *  is had by asking again after the last one given. `as`: each as it's given. */
  after(n: number, max = 2000, maxBytes = Infinity, as?: (e: LogEvent) => LogEvent): LogEvent[] {
    const out: LogEvent[] = [];
    let bytes = 0;
    const take = (was: LogEvent, line?: string) => {
      const e = as ? as(was) : was, size = Buffer.byteLength(line !== undefined && e === was ? line : JSON.stringify(e));
      if (out.length && bytes + size > maxBytes) return false;
      out.push(e); bytes += size;
      return out.length < max;
    };
    for (const c of this.chunks) {
      if (c.b <= n) continue;
      for (const l of this.lines(c)) {
        const e: LogEvent = JSON.parse(l);
        if (e.seq > n && !take(e, l)) return out;
      }
    }
    for (const e of this.live) if (e.seq > n && !take(e)) return out;
    return out;
  }
}
