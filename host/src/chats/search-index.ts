// The full-text index of the host's conversations, for the person's searches (chat.search, verbs/chat.ts) and the
// agents' (xchat/xchat.ts): every message and tool call of every conversation, however long, found by any part of a
// word, a path or an identifier.
//   - The index only finds. Which text matches, how often, and what its snippet says come from the conversation's log
//     (log.ts), read as the page reads it (agent-chat/events.ts apply, search.ts fieldsOf) or, for the agents, as their
//     own reading does (xchat/texts.ts). It's one SQLite file (search/index.db, WAL) that can be thrown away at any time:
//     one that's damaged, or another version's, is deleted and made again from the logs.
//   - A unit is what a text belongs to: a person's message, one message of an agent's turn, a tool call. The index keeps
//     which events each is made of, and docs: its texts as they were when it was last read, for finding it. One still
//     growing, or changed since, is `stale`: it has no docs that count, and every search reads it from its events.
//   - How far a conversation is in, its units' events and what's stale are saved together (flush), so the index can stop
//     after any event: what comes after is added to what's there, never begun again.
//   - What looks like a credential is replaced in the whole text ([key]) before it's cut into anything or written.
//   - How it finds: FTS5's trigram tokenizer, without positions (detail=none), so the index of a text is about as big
//     as the text: it gives the docs holding every three letters of the query. Their case is folded here (foldCase), as
//     a regular expression's is, not by FTS5. A query is data: it's cut into quoted trigrams, never read as FTS5's
//     syntax. One of one or two characters has no trigram, so the docs are read, the newest first, as far as the time
//     allows (and so is every query where SQLite has no trigram tokenizer).
//   - Messages and tool calls are searched apart, messages first, so an agent's thousands of commands never crowd out
//     what was said. Every search ends after SEARCH_MS and gives way to the host's other work every SLICE_MS.
//   - An answer says what it leaves out: conversations still being read in (`reading`), and any whose log can't be read
//     (`unread`): the others are searched without it.
import { Database, type Statement } from "bun:sqlite";
import { mkdirSync, rmSync, statfsSync } from "node:fs";
import { join } from "node:path";
import { apply, newThread, type Thread, type Turn } from "../../../web/workspace/agent-chat/events.ts";
import { partKey } from "../../../web/workspace/message-link.ts";
import { fieldsOf, matcher, matches, snippet, type Field, type SearchOptions } from "../../../web/workspace/agent-chat/search.ts";
import { CREDENTIAL, scrubCredentials, scrubPieces } from "../secrets.ts";
import { INVISIBLE_SRC } from "../checks/checks.ts";
import { addText, noTexts, shownOf, takenBack, type Text } from "../xchat/texts.ts";
import type { LogEvent } from "./log.ts";

/** the version of its file: another one's is made again (so is one made when other things looked like a credential, or other characters were invisible) */
export const INDEX_VERSION = 1 + (Number(hash(`5\n${CREDENTIAL.source}\n${INVISIBLE_SRC}`)) % 0x7ffffffe);
export const QUERY_MAX = 500;
/** a doc is this much of a text, at most, and begins again so far before the last one's end that a match is whole in one */
export const DOC = 32_000, OVER = 2 * QUERY_MAX + 2;
/** an entry's or a key's id is given to this length (they're the agent's) */
const ID_MAX = 300;
const FLUSH_MS = 300, SLICE_MS = 10, REST_MS = 5;
/** a conversation of at most so many docs is searched by reading them */
const ALONE = 4000;
/** a unit no event has touched for this many events of its conversation gets its docs (a turn may go on for days) */
const SETTLE_EVENTS = 200;
/** the events of an open unit are kept in memory up to so many characters */
const KEEP = 1 << 20;
/** a log that couldn't be read is tried again after this; so is the index's file */
const AGAIN_MS = 60_000;
/** the index doesn't grow on a disk with less room than this: the conversations' logs need it */
const ROOM_MIN = 256 * 1024 ** 2;
/** a search takes this long at most, and gives this much: the hits in all, the messages' and tool calls' of one
 *  conversation, the texts of a search in one conversation, the matches counted in one text */
export const SEARCH_MS = 1500, MAX_HITS = 300, CHAT_WORDS = 20, CHAT_TOOLS = 5, CHAT_ALL = 2000, PER_TEXT = 1000;

/** A text found. `seq`: the event that began it (a tool call's body too: its call's start). `entry`, `field`, `key`: its
 *  place as the page has it (agent-chat/search.ts FieldRef); `piece`: of a message the person steered into, which part of
 *  it (1: after the first steer). */
export type IndexHit = { conversation: string; seq: number; t: number; entry: string; kind: "user" | "turn"; field: Field; key?: string; piece?: number; n: number; more?: true; snippet?: { text: string; start: number; end: number } };
export type SearchAnswer = {
  /** A wake delivered during a reply splits it into pieces too. */
  wakePieces: true;
  hits: IndexHit[];
  /** there are more than these */
  more: boolean;
  /** the conversations with more hits than are given here */
  cut: string[];
  /** the conversations are still being read into the index: events read, of how many */
  reading?: { done: number; total: number };
  /** the conversations whose logs can't be read (whole): not searched, or not to their end */
  unread?: string[];
};
export type SearchAsk = SearchOptions & { query: string; conversation?: string; max?: number };
/** a text of the agents' search (xchat/texts.ts) */
export type IndexText = Text & { conversation: string };

type LogLike = { readonly last: number; readonly meta: { updated: number }; after(n: number, max?: number, maxBytes?: number): LogEvent[]; pick(seqs: readonly number[], lines?: Map<string, string[]>): LogEvent[] ; gaps?(): [number, number][] };

/** a unit: a message with an id of its own (the person's, another agent's, the host's), an agent's message, a tool call */
const USER = 0, SAID = 1, CALL = 2;
/** a doc's text: what was said, a tool call's line and its body as the page has them, and its line as the agents read it */
const WORDS = 0, LINE = 1, BODY = 2, TOLD = 3;
const TABLE = ["words", "tools", "tools", "lines"] as const, FIELD = ["text", "summary", "body", "text"] as const;
/** whose reading a text is of: the page's, the agents' */
const PAGE = 1, AGENTS = 2;
/** One text of a unit. `p`: where in its turn it is, for the page's order; `raw`: an agents' one as the log has it. */
type Said = { kind: number; by: number; seq: number; t: number; piece: number; p: number; who: string; text: string; raw?: string };

/** `e`, `p`: where the page has it: the event that began its entry (0: the page doesn't show it), and where in that one.
 *  `spans`: its events, from and to, in turn. `evs`: the same, while they're in memory. */
type Unit = { n: number; c: Chat; kind: number; entry: string; key: string; e: number; p: number; spans: number[]; evs: LogEvent[] | null; size: number; dirty: boolean; settled: boolean; queued: boolean; docs: { text: Said; at: number }[] | null };
/** `ended`: the events that ended it; `cuts`: where each steer went in, and where it was taken out again (its message was
 *  sent again; 0: it's there) */
type TurnAt = { first: number; ended: number[]; cuts: number[]; dirty: boolean };
/** A conversation as the index knows it. `last`: the last event read; `run`: its last turn, while it runs; `units`: those
 *  open or without their docs yet; `bad`: since when its log couldn't be read. */
type Chat = { n: number; id: string; last: number; saved: number; run: string; units: Map<string, Unit>; turns: Map<string, TurnAt>; bad: number | null };
type Row = { id: number; unit: number; chat: number; kind: number; seq: number; piece: number; t: number; text: string | null };
type Found = { u: Unit; kind: number; seq: number; piece: number; t: number };

/** (cyrb53) */
function hash(s: string): number {
  let a = 0xdeadbeef, b = 0x41c6ce57;
  for (let i = 0; i < s.length; i++) { const c = s.charCodeAt(i); a = Math.imul(a ^ c, 2654435761); b = Math.imul(b ^ c, 1597334677); }
  a = Math.imul(a ^ (a >>> 16), 2246822507) ^ Math.imul(b ^ (b >>> 13), 3266489909);
  b = Math.imul(b ^ (b >>> 16), 2246822507) ^ Math.imul(a ^ (a >>> 13), 3266489909);
  return 4294967296 * (2097151 & b) + (a >>> 0);
}
let folds: Map<string, string> | null = null;
/** Every letter as one of those a regular expression takes for the same when case doesn't matter (σ, ς and Σ; ა and Ა):
 *  those that become the same in capitals or in small letters. */
export function foldCase(s: string): string {
  if (!folds) {
    const up = new Map<string, string>(), to = (x: string): string => { let y = x; while (up.has(y)) y = up.get(y)!; return y; };
    const seen: string[] = [];
    for (let c = 0; c < 0x20000; c++) {
      if (c >= 0xd800 && c < 0xe000) continue;
      const x = String.fromCodePoint(c), l = x.toLowerCase(), u = x.toUpperCase();
      if (l === x && u === x) continue;
      seen.push(x);
      for (const o of [l, u]) { const a = to(x), b = to(o); if (a !== b) up.set(a, b); }
    }
    // (each of them as its first one, an ASCII one's small letter)
    const least = new Map<string, string>();
    for (const x of seen) { const k = to(x); if (!least.has(k)) least.set(k, x.toLowerCase().length === 1 && x < "\x80" ? x.toLowerCase() : x); }
    folds = new Map(seen.filter((x) => x > "\x7f").map((x) => [x, least.get(to(x))!]));
  }
  const f = folds;
  return s.replace(/[^\x00-\x7f]/gu, (c) => f.get(c) ?? c).replace(/[A-Z]+/g, (c) => c.toLowerCase());
}
/** Text as SQLite keeps it whole: no NUL, no half of a letter. (A query is changed the same way, so what it finds here is
 *  never less than what it finds in the text itself.) */
const plain = (s: string) => (s.isWellFormed() ? s : s.toWellFormed()).replaceAll("\0", " ");
/** Whether an error says the file is no use: any of SQLite's but those that are about the disk, or another process. */
const damaged = (e: unknown) => { const c = String((e as { code?: unknown })?.code ?? ""); return c.startsWith("SQLITE_") && !/^SQLITE_(FULL|BUSY|LOCKED|CANTOPEN|READONLY|IOERR|PERM|NOMEM|INTERRUPT|AUTH)/.test(c); };
const rest = (ms = 0) => new Promise<void>((r) => setTimeout(r, ms));
/** A conversation's log that can't be read: the index is as good as it was. */
class Unread extends Error { constructor(readonly c: Chat, e: unknown) { super((e as Error)?.message ?? String(e)); } }

/** The FTS5 query for a text's trigrams: each a quoted string (a quote doubled), at most 24 of a long query's, from all
 *  over it. null: it has none (fewer than three characters). */
export function trigrams(query: string): string | null {
  const c = [...query];
  if (c.length < 3) return null;
  const all = c.slice(0, -2).map((_, i) => c[i] + c[i + 1] + c[i + 2]), step = Math.max(1, all.length / 24);
  const some = new Set<string>();
  for (let i = 0; i < all.length; i += step) some.add(all[Math.floor(i)]);
  some.add(all.at(-1)!);
  return [...some].map((t) => `"${t.replaceAll('"', '""')}"`).join(" AND ");
}

export class ChatIndex {
  private db: Database | null = null;
  private trigram = true;
  private chats = new Map<string, Chat>();
  /** the conversations removed, whose texts are still being deleted: never found */
  private gone = new Set<number>();
  /** the units to be given their docs, in turn */
  private queue: Unit[] = [];
  private timer: ReturnType<typeof setTimeout> | null = null;
  private stopped = false;
  private working = false;
  private lost: string | null = null;
  private retry: ReturnType<typeof setTimeout> | null = null;
  /** when it was last made anew because of damage */
  private anew = -Infinity;
  private q = new Map<string, Statement>();
  private asks = new Map<string, number>();
  /** each search under way: the units an event touched since it began */
  private watching = new Set<Set<Unit>>();
  /** (chunks' lines, for the reads of the searches and the work under way) */
  private lines = new Map<string, string[]>();

  constructor(private o: { dir: string; ids: () => string[]; get: (id: string) => LogLike | null; log?: (s: string) => void; room?: () => number; alone?: number }) {
    try { this.open(); } catch (e) { this.trouble(e, "couldn't be opened"); }
    void this.work();
  }

  // ---- the file
  private get file() { return join(this.o.dir, "index.db"); }
  private wipe() { this.anew = performance.now(); for (const x of ["", "-wal", "-shm", "-journal"]) rmSync(this.file + x, { force: true }); }
  private open(again = false) {
    mkdirSync(this.o.dir, { recursive: true, mode: 0o700 });
    let db: Database | null = null;
    try {
      db = new Database(this.file, { create: true });
      // (one host per folder: no shared memory file)
      db.run("PRAGMA locking_mode = EXCLUSIVE");
      db.run("PRAGMA journal_mode = WAL");
      db.run("PRAGMA synchronous = NORMAL");
      db.run("PRAGMA cache_size = -16000");
      const v = (db.query("PRAGMA user_version").get() as { user_version: number }).user_version;
      if (v !== INDEX_VERSION) {
        if (v !== 0 || db.query("SELECT 1 FROM sqlite_master LIMIT 1").get()) throw Object.assign(new Error(`version ${v}`), { code: "SQLITE_SCHEMA", ...(v ? { other: true } : {}) });
        db.transaction(() => {
          db!.run("CREATE TABLE chats (n INTEGER PRIMARY KEY, id TEXT NOT NULL, upto INTEGER NOT NULL, run TEXT NOT NULL, gone INTEGER NOT NULL)");
          db!.run("CREATE TABLE turns (chat INTEGER NOT NULL, turn TEXT NOT NULL, first INTEGER NOT NULL, ended TEXT NOT NULL, cuts TEXT NOT NULL, PRIMARY KEY (chat, turn)) WITHOUT ROWID");
          db!.run("CREATE TABLE units (n INTEGER PRIMARY KEY, chat INTEGER NOT NULL, h INTEGER NOT NULL, kind INTEGER NOT NULL, entry TEXT NOT NULL, key TEXT NOT NULL, e INTEGER NOT NULL, p INTEGER NOT NULL, spans TEXT NOT NULL, stale INTEGER NOT NULL)");
          db!.run("CREATE INDEX unit_at ON units (chat, h)");
          db!.run("CREATE INDEX unit_stale ON units (stale) WHERE stale = 1");
          db!.run("CREATE TABLE docs (id INTEGER PRIMARY KEY, unit INTEGER NOT NULL, chat INTEGER NOT NULL, kind INTEGER NOT NULL, by INTEGER NOT NULL, seq INTEGER NOT NULL, piece INTEGER NOT NULL, t INTEGER NOT NULL, text TEXT NOT NULL)");
          db!.run("CREATE INDEX doc_of ON docs (unit)");
          db!.run("CREATE INDEX doc_in ON docs (chat)");
          db!.run(`PRAGMA user_version = ${INDEX_VERSION}`);
        })();
        // (an older SQLite, a Mac's own, may have no trigrams: then the docs are read)
        try { for (const f of new Set(TABLE)) db.run(`CREATE VIRTUAL TABLE ${f} USING fts5(text, content='', columnsize=0, detail=none, tokenize='trigram case_sensitive 1')`); }
        catch (e) { this.o.log?.(`[search] this SQLite has no trigram index (${(e as Error).message}): searches read the texts`); }
      }
      this.trigram = !!db.query("SELECT 1 FROM sqlite_master WHERE name = 'lines'").get();
      const chats = new Map<string, Chat>(), gone = new Set<number>();
      for (const c of db.query("SELECT n, id, upto, run, gone FROM chats").all() as { n: number; id: string; upto: number; run: string; gone: number }[]) {
        if (c.gone) gone.add(c.n); else chats.set(c.id, { n: c.n, id: c.id, last: c.upto, saved: c.upto, run: c.run, units: new Map(), turns: new Map(), bad: null });
      }
      this.db = db; this.chats = chats; this.gone = gone; this.q.clear(); this.queue = []; this.lost = null;
    } catch (e) {
      try { db?.close(); } catch {}
      if (again || !damaged(e)) throw e;
      this.o.log?.((e as { other?: true }).other ? "[search] the index is another version's: it's made again from the logs" : `[search] the index can't be read (${(e as Error).message}): it's made again from the logs`);
      this.wipe();
      this.open(true);
    }
  }
  /** Something went wrong in it. Damaged: made again (but not twice in a minute); else (a full disk, another process on
   *  it) it's left as it is and opened again in a minute; the logs go on without it. */
  private trouble(e: unknown, what: string) {
    if (this.stopped) return;
    try { this.db?.close(); } catch {}
    this.db = null; this.q.clear(); this.queue = []; this.chats.clear();
    if (damaged(e) && performance.now() - this.anew > AGAIN_MS) {
      this.o.log?.(`[search] the index is damaged (${(e as Error).message}): it's made again from the logs`);
      try { this.wipe(); this.open(true); setTimeout(() => void this.work()); return; } catch (x) { e = x; }
    }
    this.lost = (e as Error).message;
    this.o.log?.(`[search] the index ${what} (${this.lost}): tried again in a minute`);
    this.retry ??= setTimeout(() => { this.retry = null; try { this.open(); void this.work(); } catch (x) { this.trouble(x, "still can't be opened"); } }, AGAIN_MS);
  }
  private st(sql: string): Statement {
    let s = this.q.get(sql);
    if (!s) { s = this.db!.query(sql); this.q.set(sql, s); }
    return s;
  }
  /** (thrown before anything is written: what's read since is read again) */
  private room() {
    let n = Infinity;
    try { if (this.o.room) n = this.o.room(); else { const s = statfsSync(this.o.dir); n = s.bavail * s.bsize; } } catch {}
    if (n < ROOM_MIN) throw Object.assign(new Error("the disk is nearly full"), { code: "ENOSPC" });
  }
  /** What reads a conversation's log: when it can't, that conversation is left as it is. */
  private reads<T>(c: Chat, f: () => T): T {
    try {
      const x = f();
      // (it can be read again: is there more of it?)
      if (c.bad !== null && performance.now() - c.bad > AGAIN_MS) { c.bad = null; void this.work(); }
      return x;
    } catch (e) {
      if (c.bad === null) this.o.log?.(`[search] ${c.id}: its log can't be read (${(e as Error).message}): it's left out of searches from there on`);
      c.bad = performance.now();
      throw new Unread(c, e);
    }
  }

  // ---- an event logged
  /** An event was logged. */
  added(e: LogEvent) {
    if (!this.db) return;
    try {
      const id = e.params.conversation as string, c = this.chats.get(id) ?? (e.seq === 1 ? this.known(id) : undefined);
      // (one the catch-up hasn't come to yet: it reads it from the log)
      if (c && c.last === e.seq - 1) { this.take(c, e); this.soon(); }
      else if (!this.working) void this.work();
    } catch (x) { if (!(x instanceof Unread)) this.trouble(x, "couldn't be written"); }
  }
  /** A conversation was removed: found no more, its texts deleted after. */
  removed(id: string) {
    const c = this.chats.get(id);
    if (!c || !this.db) return;
    this.chats.delete(id);
    this.gone.add(c.n);
    this.queue = this.queue.filter((u) => u.c !== c);
    try { this.st("UPDATE chats SET gone = 1 WHERE n = ?").run(c.n); void this.work(); }
    catch (e) { this.trouble(e, "couldn't be written"); }
  }
  /** A conversation is there again: read from its log. */
  back() { if (this.db) void this.work(); }
  private known(id: string): Chat {
    let c = this.chats.get(id);
    if (!c) {
      const n = Number(this.st("INSERT INTO chats (id, upto, run, gone) VALUES (?, 0, '', 0)").run(id).lastInsertRowid);
      c = { n, id, last: 0, saved: 0, run: "", units: new Map(), turns: new Map(), bad: null };
      this.chats.set(id, c);
    }
    return c;
  }
  private soon() { this.timer ??= setTimeout(() => { this.timer = null; try { this.flush(); void this.work(); } catch (e) { this.trouble(e, "couldn't be written"); } }, FLUSH_MS); }

  /** What an event changes: the unit it's an event of, and, for what's around it, the page's rules (agent-chat/events.ts,
   *  hostlink/host-chats.ts): which turn runs, and where a steer goes into it. */
  private take(c: Chat, e: LogEvent) {
    c.last = e.seq;
    const p = e.params as Record<string, any>;
    if (e.method === "chat.message" && typeof p.text === "string") {
      const u = this.unit(c, USER, typeof p.id === "string" ? p.id : `#${e.seq}`, "");
      // A wake, like the person's guidance, splits the reply at its delivery. The page keeps its first
      // occurrence and never searches the line itself (made, below).
      if (p.author === "host" && typeof p.id === "string" && !u.e) u.e = e.seq;
      if (p.author === "person" && typeof p.id === "string") {
        // (sent again: it's no longer in the turn it went into)
        this.outOf(c, u, e.seq);
        u.e = e.seq; u.p = 0;
      }
      this.touch(u, e);
      this.settle(u);
    } else if (takenBack(e)) {
      // (it isn't in the chat any more, and has no text; sent again after all, it's as if for the first time)
      const u = this.unit(c, USER, p.id, "", true);
      if (u) { u.e = u.p = 0; this.touch(u, e); this.settle(u); }
    } else if (e.method === "chat.receipt" && p.state === "queued" && typeof p.id === "string") {
      // (nor is one whose turn was over before its agent had it)
      const u = this.unit(c, USER, p.id, "", true);
      if (u?.p) { this.outOf(c, u, e.seq); u.e = u.spans.at(-1)!; u.p = 0; u.dirty = true; c.units.set(at(u), u); if (!u.queued) { u.settled = false; this.settle(u); } }
    } else if (e.method === "chat.receipt" && p.state === "delivered" && typeof p.id === "string" && c.run) {
      const u = this.unit(c, USER, p.id, "", true), t = this.turn(c, c.run)!;
      if (u?.e && !(u.p && u.e === t.first)) { u.e = t.first; u.p = e.seq; u.dirty = true; c.units.set(at(u), u); t.cuts.push(e.seq, 0); t.dirty = true; if (!u.queued) { u.settled = false; this.settle(u); } }
    } else if (e.method === "turn.event" && p.event && typeof p.event === "object" && typeof p.event.type === "string" && typeof p.turn_id === "string" && p.event.type !== "turn_meta") {
      const turn = p.turn_id, ev = p.event;
      let t = this.turn(c, turn);
      if (!t) { t = { first: e.seq, ended: [], cuts: [], dirty: true }; c.turns.set(turn, t); c.run = turn; }
      let u: Unit | null = null;
      switch (ev.type) {
        case "turn_started": if (c.run !== turn) c.run = ""; break;
        case "turn_finished": t.ended.push(e.seq); t.dirty = true; if (c.run === turn) c.run = ""; break;
        case "message_revised": case "text_delta": case "message_truncated": u = this.unit(c, SAID, turn, String(ev.message)); break;
        case "tool_call_started": case "tool_output": case "tool_call_finished": u = this.unit(c, CALL, turn, String(ev.call)); break;
      }
      if (u) { if (!u.e) { u.e = t.first; u.p = e.seq; } this.touch(u, e); if (ev.type === "tool_call_finished") this.settle(u); }
      // (a message is done with as something else of its turn begins, and all is as the turn ends)
      if (u ? u.kind === SAID || ev.type === "tool_call_started" : ev.type === "turn_finished") for (const x of c.units.values()) if (x !== u && !x.settled && x.entry === turn && (!u || x.kind === SAID)) this.settle(x);
    }
    if (c.last % SETTLE_EVENTS === 0) for (const x of c.units.values()) if (!x.settled && e.seq - x.spans.at(-1)! > SETTLE_EVENTS) this.settle(x);
  }
  /** A steer is taken out of the turn it went into. */
  private outOf(c: Chat, u: Unit, seq: number) {
    if (u.p) for (const t of this.turnsAt(c, u.e)) for (let i = 0; i < t.cuts.length; i += 2) if (t.cuts[i] === u.p) { t.cuts[i + 1] = seq; t.dirty = true; }
  }
  private touch(u: Unit, e: LogEvent) {
    if (u.spans.length && u.spans.at(-1) === e.seq - 1) u.spans[u.spans.length - 1] = e.seq; else u.spans.push(e.seq, e.seq);
    if (u.evs) { u.evs.push(e); if ((u.size += sizeOf(e)) > KEEP) u.evs = null; }
    u.dirty = true; u.settled = false; u.docs = null;
    u.c.units.set(at(u), u);
    for (const w of this.watching) w.add(u);
  }
  /** Done with, for now: it gets its docs. */
  private settle(u: Unit) { if (u.settled) return; u.settled = true; if (!u.queued) { u.queued = true; this.queue.push(u); } }
  private turn(c: Chat, turn: string): TurnAt | null {
    let t = c.turns.get(turn);
    if (!t) {
      const r = this.st("SELECT first, ended, cuts FROM turns WHERE chat = ? AND turn = ?").get(c.n, plain(turn)) as { first: number; ended: string; cuts: string } | null;
      if (!r) return null;
      c.turns.set(turn, (t = { first: r.first, ended: nums(r.ended), cuts: nums(r.cuts), dirty: false }));
    }
    return t;
  }
  private turnsAt(c: Chat, first: number): TurnAt[] { return (this.st("SELECT turn FROM turns WHERE chat = ? AND first = ?").all(c.n, first) as { turn: string }[]).map((r) => r.turn).concat([...c.turns].flatMap(([k, t]) => (t.first === first ? [k] : []))).slice(-1).map((k) => this.turn(c, k)!); }
  private unit(c: Chat, kind: number, entry: string, key: string): Unit;
  private unit(c: Chat, kind: number, entry: string, key: string, there: true): Unit | null;
  private unit(c: Chat, kind: number, entry: string, key: string, there = false): Unit | null {
    const h = hash(`${kind}\n${entry}\n${key}`), had = c.units.get(at({ kind, entry, key }));
    if (had) return had;
    for (const r of this.st("SELECT * FROM units WHERE chat = ? AND h = ?").all(c.n, h) as UnitRow[]) if (r.kind === kind && r.entry === plain(entry) && r.key === plain(key)) return { ...ofRow(c, r), entry, key };
    return there ? null : { n: 0, c, kind, entry, key, e: 0, p: 0, spans: [], evs: [], size: 0, dirty: true, settled: false, queued: false, docs: null };
  }
  private byN(c: Chat, n: number): Unit | null {
    for (const u of c.units.values()) if (u.n === n) return u;
    const r = this.st("SELECT * FROM units WHERE n = ?").get(n) as UnitRow | null;
    return r && ofRow(c, r);
  }

  // ---- written
  /** What's been read is saved, all of it at once: how far each conversation is, its turns, its units and their events. */
  private flush() {
    if (!this.db || this.stopped) return;
    const some = [...this.chats.values()].filter((c) => c.last > c.saved);
    if (!some.length) return;
    this.room();
    this.db.transaction(() => {
      for (const c of some) {
        for (const [turn, t] of c.turns) if (t.dirty) { this.st("INSERT OR REPLACE INTO turns (chat, turn, first, ended, cuts) VALUES (?, ?, ?, ?, ?)").run(c.n, plain(turn), t.first, t.ended.join(), t.cuts.join()); }
        for (const u of c.units.values()) if (u.dirty) {
          if (u.n) this.st("UPDATE units SET e = ?, p = ?, spans = ?, stale = 1 WHERE n = ?").run(u.e, u.p, u.spans.join(), u.n);
          else u.n = Number(this.st("INSERT INTO units (chat, h, kind, entry, key, e, p, spans, stale) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1)").run(c.n, hash(at(u)), u.kind, plain(u.entry), plain(u.key), u.e, u.p, u.spans.join()).lastInsertRowid);
        }
        this.st("UPDATE chats SET upto = ?, run = ? WHERE n = ?").run(c.last, plain(c.run), c.n);
      }
    })();
    for (const c of some) {
      c.saved = c.last;
      for (const u of c.units.values()) u.dirty = false;
      for (const [turn, t] of c.turns) { t.dirty = false; if (turn !== c.run && c.turns.size > 50) c.turns.delete(turn); }
    }
  }
  /** The next units' docs, for about SLICE_MS. False: all have theirs. */
  private docs(): boolean {
    if (!this.queue.length) return false;
    this.flush();
    this.room();
    const since = performance.now(), done: Unit[] = [], next = () => { this.queue.shift()!.queued = false; };
    this.db!.transaction(() => {
      while (this.queue.length && performance.now() - since < SLICE_MS) {
        const u = this.queue[0];
        // (one that goes on after all has its docs when it's done)
        if (!u.settled || this.chats.get(u.c.id) !== u.c) { next(); continue; }
        if (!u.docs) {
          let texts: Said[];
          try { texts = this.textsOf(u); } catch (e) { if (!(e instanceof Unread)) throw e; next(); u.c.units.delete(at(u)); continue; }
          for (const d of this.st("SELECT id, kind, text FROM docs WHERE unit = ?").all(u.n) as { id: number; kind: number; text: string }[]) this.drop(d);
          u.docs = texts.map((text) => ({ text, at: 0 }));
        }
        const d = u.docs[0];
        if (d) {
          const s = d.text.text;
          let to = Math.min(s.length, d.at + DOC);
          if (half(s, to)) to--;
          this.put(u, d.text, plain(s.slice(d.at, to)));
          if (to < s.length) { d.at = to - OVER; if (half(s, d.at)) d.at--; } else u.docs.shift();
        }
        if (!u.docs.length) { this.st("UPDATE units SET stale = 0 WHERE n = ?").run(u.n); next(); done.push(u); }
      }
    })();
    for (const u of done) { u.docs = null; u.c.units.delete(at(u)); }
    return this.queue.length > 0;
  }
  private put(u: Unit, x: Said, text: string) {
    if (!text) return;
    // (a doc's id says when its text was said, so the newest come first by themselves: its second, then a place in it)
    const t = Math.min(Math.max(0, Math.floor(x.t) || 0), 2 ** 32 * 1000 - 1), from = Math.floor(t / 1000) * SECOND;
    const id = Math.max(from - 1, (this.st("SELECT MAX(id) AS id FROM docs WHERE id >= ? AND id < ?").get(from, from + SECOND) as { id: number | null }).id ?? 0) + 1;
    this.st("INSERT INTO docs (id, unit, chat, kind, by, seq, piece, t, text) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)").run(id, u.n, u.c.n, x.kind, x.by, x.seq, x.piece, x.t, text);
    if (this.trigram) this.st(`INSERT INTO ${TABLE[x.kind]} (rowid, text) VALUES (?, ?)`).run(id, foldCase(text));
  }
  private drop(d: { id: number; kind: number; text: string }) {
    const f = TABLE[d.kind];
    if (this.trigram) this.st(`INSERT INTO ${f} (${f}, rowid, text) VALUES ('delete', ?, ?)`).run(d.id, foldCase(d.text));
    this.st("DELETE FROM docs WHERE id = ?").run(d.id);
  }

  // ---- a unit's texts, from its events
  private events(u: Unit): LogEvent[] {
    if (u.evs) return u.evs;
    const seqs: number[] = [];
    for (let i = 0; i < u.spans.length; i += 2) for (let s = u.spans[i]; s <= u.spans[i + 1]; s++) seqs.push(s);
    return this.reads(u.c, () => {
      const l = this.o.get(u.c.id);
      if (!l) throw new Error("it was removed");
      if (this.lines.size > 40) this.lines.clear();
      return l.pick(seqs, this.lines);
    });
  }
  /** Its texts as they are now, as the page has them and as the agents' reading has them, each with what looks like a
   *  credential replaced. One the two have alike is there once. None of a unit whose events aren't as they should be. */
  private textsOf(u: Unit): Said[] {
    try { return this.made(u); }
    catch (e) {
      if (!(e instanceof TypeError)) throw e;
      this.o.log?.(`[search] ${u.c.id}: left out what began at event ${u.spans[0]} (${e.message})`);
      return [];
    }
  }
  private made(u: Unit): Said[] {
    const evs = this.events(u), theirs = noTexts(), when = new Map(evs.map((e) => [e.seq, e.t]));
    if (u.kind === USER) {
      for (const e of evs) addText(theirs, e);
      const mine = u.e ? evs.findLast((e) => e.params.author === "person")?.seq : undefined;
      return theirs.texts.flatMap((x) => {
        const said = (by: number, text: string): Said => ({ kind: WORDS, by, seq: x.seq, t: x.t, piece: 0, p: u.p, who: x.who, text, raw: x.text }), page = x.seq === mine ? scrubCredentials(x.text) : null, told = shownOf(x);
        // (the page's reading has what can't be seen, the agents' has it left out)
        return page === null ? [said(AGENTS, told)] : page === told ? [said(PAGE | AGENTS, told)] : [said(PAGE, page), said(AGENTS, told)];
      });
    }
    const at = this.turn(u.c, u.entry)!, from = u.spans[0], to = u.spans.at(-1)!, thread: Thread = newThread("", ""), began = new Map<unknown, number>();
    let n = 0;
    const step = (event: unknown, t: number) => apply(thread, { ...(event as object), seq: ++n, turn_id: u.entry } as Parameters<typeof apply>[1], t);
    step({ type: "turn_state", state: "running" }, evs[0].t);
    const parts = () => (thread.entries[0] as Turn).parts;
    // (between its own events: the steers that went into its turn, or out of it, which part a message, and the turn's
    //  end, after which the agents' reading begins a text anew)
    const between = [...at.cuts.map((seq, i) => ({ seq, cut: i % 2 ? at.cuts[i - 1] : seq })), ...at.ended.map((seq) => ({ seq, cut: 0 }))].filter((x) => x.seq > from && x.seq < to).sort((a, b) => a.seq - b.seq);
    for (const e of evs) {
      while (between.length && between[0].seq < e.seq) {
        const x = between.shift()!;
        if (x.cut === x.seq) parts().push({ kind: "steer", id: `${x.seq}` });
        else if (x.cut) { const l = parts(), i = l.findIndex((q) => q.kind === "steer" && q.id === `${x.cut}`); if (i >= 0) l.splice(i, 1); }
        else addText(theirs, { seq: x.seq, t: e.t, method: "turn.event", params: { turn_id: u.entry, event: { type: "turn_finished" } } });
      }
      step(e.params.event, e.t);
      addText(theirs, e);
      const last = parts().at(-1);
      if (last && !began.has(last)) began.set(last, e.seq);
    }
    const mine = [...fieldsOf(thread)].map((f) => ({ field: f.field, text: typeof f.text === "string" ? f.text : JSON.stringify(f.text) ?? "", p: began.get(parts()[f.part]) ?? from }));
    const told = theirs.texts.map((x): Said => ({ kind: u.kind === CALL ? TOLD : WORDS, by: AGENTS, seq: x.seq, t: x.t, piece: 0, p: 0, who: x.who, text: shownOf(x), raw: x.text }));
    if (u.kind === CALL) {
      const first = mine[0]?.p ?? from;
      return [...mine.map((f): Said => ({ kind: f.field === "summary" ? LINE : BODY, by: PAGE, seq: first, t: when.get(first)!, piece: 0, p: f.p, who: "", text: scrubCredentials(f.text) })), ...told];
    }
    const texts = scrubPieces(mine.map((f) => f.text)).map((text, i): Said => { const seq = (i ? null : theirs.texts[0]?.seq) ?? mine[i].p; return { kind: WORDS, by: PAGE, seq, t: when.get(seq)!, piece: i, p: mine[i].p, who: "", text }; });
    if (texts.length === 1 && told.length === 1 && texts[0].text === told[0].text) return [{ ...told[0], by: PAGE | AGENTS, p: texts[0].p }];
    return [...texts, ...told].filter((x) => x.text);
  }

  // ---- catching up, and deleting: a slice at a time
  private async work() {
    if (this.working || this.stopped) return;
    this.working = true;
    try {
      await rest();
      if (!this.db) return;
      // (removed while the index wasn't looking, or whose log is shorter than what was read of it (a disk that lost its
      //  last writes, a copy put back): not that conversation any more)
      for (const c of [...this.chats.values()]) { const l = this.o.get(c.id); if (!l || l.last < c.last) this.removed(c.id); }
      while (this.db && !this.stopped) {
        const next = this.behind().sort((a, b) => b.l.meta.updated - a.l.meta.updated)[0];
        if (next) {
          try { await this.catchUp(next.id); } catch (e) { if (!(e instanceof Unread)) throw e; }
          continue;
        }
        if (this.docs()) { await rest(REST_MS); continue; }
        // (those that were still open as the host stopped)
        if (this.left()) continue;
        if (!this.gone.size) return;
        this.forget([...this.gone][0]);
        await rest(REST_MS);
      }
    } catch (e) { this.trouble(e, "couldn't be brought up to date"); }
    finally { this.working = false; if (!this.searching()) this.lines.clear(); }
  }
  /** The conversations with events that aren't in yet, but for those whose logs couldn't be read a moment ago. */
  private behind(): { id: string; l: LogLike }[] {
    const out: { id: string; l: LogLike }[] = [];
    for (const id of this.o.ids()) { const l = this.o.get(id), c = this.chats.get(id); if (l && l.last > (c?.last ?? 0) && !(c && c.bad !== null && performance.now() - c.bad < AGAIN_MS)) out.push({ id, l }); }
    return out;
  }
  private left(): boolean {
    const byN = new Map([...this.chats.values()].map((c) => [c.n, c]));
    let some = false;
    for (const r of this.st("SELECT * FROM units WHERE stale = 1 LIMIT 200").all() as UnitRow[]) {
      const c = byN.get(r.chat);
      if (!c || c.bad !== null || c.units.has(at(r))) continue;
      const u = ofRow(c, r);
      u.settled = false; c.units.set(at(u), u); this.settle(u); some = true;
    }
    return some;
  }
  /** One conversation, to its log's end. */
  private async catchUp(id: string) {
    while (this.db && !this.stopped) {
      const l = this.o.get(id);
      if (!l) return;
      const c = this.known(id), evs = this.reads(c, () => l.after(c.last, 500, 2 * 1024 * 1024));
      // (numbers at its end that the log has no event for)
      if (!evs.length && l.last > c.last && l.gaps?.().some(([a, b]) => a <= c.last + 1 && b >= l.last)) { c.last = l.last; break; }
      if (!evs.length) { if (l.last > c.last) this.reads(c, () => { throw new Error("its end is missing"); }); break; }
      let since = performance.now(), size = 0;
      const breathe = async () => { await rest(REST_MS); since = performance.now(); };
      for (const e of evs) {
        // (removed, or read as it was logged, while this rested)
        if (this.chats.get(id) !== c || !this.db) return;
        if (e.seq <= c.last) continue;
        // (numbers that the log has no event for)
        if (e.seq !== c.last + 1 && !l.gaps?.().some(([a, b]) => a <= c.last + 1 && b >= e.seq - 1)) this.reads(c, () => { throw new Error(`event ${c.last + 1} is missing`); });
        this.take(c, e);
        c.bad = null;
        if ((size += sizeOf(e)) > 1 << 17) { size = 0; while (this.docs()) await breathe(); }
        if (performance.now() - since > SLICE_MS) await breathe();
      }
      while (this.db && this.docs()) await breathe();
      if (!this.db) return;
      this.flush();
      await rest(REST_MS);
    }
  }
  private forget(n: number) {
    this.db!.transaction(() => {
      const units = this.st("SELECT n FROM units WHERE chat = ? LIMIT 20").all(n) as { n: number }[];
      for (const u of units) {
        for (const d of this.st("SELECT id, kind, text FROM docs WHERE unit = ?").all(u.n) as { id: number; kind: number; text: string }[]) this.drop(d);
        this.st("DELETE FROM units WHERE n = ?").run(u.n);
      }
      if (units.length) return;
      this.st("DELETE FROM turns WHERE chat = ?").run(n);
      this.st("DELETE FROM chats WHERE n = ?").run(n);
      this.gone.delete(n);
    })();
  }

  // ---- searching
  /** Why it can't be searched now, or null. */
  get problem(): string | null { return this.db ? null : this.lost ?? "it's closed"; }
  /** Whether every conversation is in it, but for those whose logs can't be read. */
  get ready(): boolean { return !!this.db && !this.reading(); }
  /** Whether there's nothing left for it to do. */
  get idle(): boolean { return this.ready && !this.working && !this.queue.length && !this.timer && !this.gone.size; }
  private reading(): { done: number; total: number } | null {
    let done = 0, total = 0, all = true;
    for (const id of this.o.ids()) {
      const l = this.o.get(id), c = this.chats.get(id);
      if (!l || (c && c.bad !== null)) continue;
      done += Math.min(l.last, c?.last ?? 0); total += l.last;
      if ((c?.last ?? 0) !== l.last) all = false;
    }
    return all ? null : { done, total };
  }
  private unread(ids: Iterable<string>): string[] { return [...ids].filter((id) => { const c = this.chats.get(id); return !!c && c.bad !== null && !!this.o.get(id); }); }
  private searching() { return this.watching.size > 0; }

  /** The texts that match, newest first, of the reading `by`: found by the docs of `table`, or in the units that have none
   *  that count, then read from their events. Each is given to `each`, which says "stop" to end, "skip" for no more of that
   *  conversation; till `until` (ms, performance.now) or `ended`. False: it stopped before the last. */
  private async scan(q: string, o: SearchOptions, table: (typeof TABLE)[number], by: number, chats: Map<number, Chat>, until: number, ended: () => boolean, each: (u: Unit, x: Said, first: [number, number], n: number, more: boolean) => "stop" | "skip" | void): Promise<boolean> {
    const find = matcher(plain(q), o)!, want = this.trigram ? trigrams(foldCase(plain(q))) : null, kinds = TABLE.flatMap((t, i) => (t === table ? [i] : []));
    const skip = new Set<number>(), seen = new Set<string>(), touched = new Set<Unit>(), one = chats.size === 1 ? [...chats.keys()][0] : null;
    let since = performance.now(), last: { u: Unit; spans: string; texts: Said[] } | null = null;
    /** The host's other work, now and then; false: the search is over. */
    const go = async () => {
      if (performance.now() > until) return false;
      if (performance.now() - since > SLICE_MS) { await rest(); since = performance.now(); if (!this.db) throw new Error(this.problem!); }
      return !ended();
    };
    /** A unit's texts now; none of one whose conversation went, or can't be read. */
    const now = (u: Unit): Said[] => {
      const spans = u.spans.join();
      if (last?.u.n === u.n && last.spans === spans) return last.texts;
      if (this.chats.get(u.c.id) !== u.c || !this.o.get(u.c.id)) return [];
      try { last = { u, spans, texts: this.textsOf(u).filter((x) => x.by & by && kinds.includes(x.kind)) }; return last.texts; }
      catch (e) { if (e instanceof Unread) return []; throw e; }
    };
    const see = async (f: Found): Promise<"stop" | "out" | void> => {
      const c = f.u.c, id = `${f.u.n} ${f.kind} ${f.seq} ${f.piece}`;
      if (skip.has(c.n) || seen.has(id)) return;
      const x = now(f.u).find((x) => x.kind === f.kind && x.seq === f.seq && x.piece === f.piece);
      if (!x) return;
      let first: [number, number] | null = null, n = 0;
      for (const m of matches(x.text, q, o)) {
        if (m) { first ??= m; if (++n > PER_TEXT) break; }
        // (out of time in the middle of a long one: what was found in it is a hit, with more)
        else if (!(await go())) { if (first) each(f.u, x, first, n, true); return "out"; }
      }
      if (!first) return;
      seen.add(id);
      const say = each(f.u, x, first, Math.min(n, PER_TEXT), n > PER_TEXT);
      if (say === "skip") skip.add(c.n);
      if (say === "stop") return say;
    };
    const order = (a: Found, b: Found) => b.t - a.t || b.seq - a.seq || a.kind - b.kind || a.piece - b.piece || a.u.n - b.u.n;
    const ofUnit = (u: Unit): Found[] => now(u).map((x) => ({ u, kind: x.kind, seq: x.seq, piece: x.piece, t: x.t }));
    this.watching.add(touched);
    try {
      this.flush();
      // (what's still growing, or has no docs yet)
      let loose: Found[] = [];
      for (const r of this.st("SELECT * FROM units WHERE stale = 1").all() as UnitRow[]) {
        const c = chats.get(r.chat);
        if (!c || (r.kind === CALL) !== (table !== "words")) continue;
        loose.push(...ofUnit(c.units.get(at(r)) ?? ofRow(c, r)));
        if (!(await go())) return false;
      }
      loose.sort(order);
      let page: Found[] = [], second = Infinity;
      /** Those said from this second on, in order. */
      const give = async (from: number): Promise<"stop" | "out" | void> => {
        const k = loose.findIndex((f) => secondOf(f.t) < from), some = [...page, ...(k < 0 ? loose : loose.slice(0, k))].sort(order);
        page = []; loose = k < 0 ? [] : loose.slice(k);
        for (const f of some) { const s = await see(f); if (s) return s; if (!(await go())) return "out"; }
      };
      // (a few docs at a time, however many are passed over (another conversation's, say). A short conversation's are all
      //  read: quicker than finding them among everyone's)
      const few = this.o.alone ?? ALONE, alone = one !== null && (!want || (this.st("SELECT COUNT(*) AS n FROM (SELECT 1 FROM docs WHERE chat = ? LIMIT ?)").get(one, few + 1) as { n: number }).n <= few);
      const from = alone ? "id FROM docs WHERE chat = ? AND id < ? ORDER BY id" : want ? `rowid AS id FROM ${table} WHERE ${table} MATCH ? AND rowid < ? ORDER BY rowid` : "id FROM docs WHERE id < ? ORDER BY id", args = alone ? [one] : want ? [want] : [];
      const list = this.st(`SELECT d.id, d.unit, d.kind, d.seq, d.piece, d.t, d.chat, CASE WHEN u.stale = 0 AND d.by & ${by} AND d.kind IN (${kinds.join()}) THEN d.text END AS text FROM (SELECT ${from} DESC LIMIT ?) x CROSS JOIN docs d ON d.id = x.id CROSS JOIN units u ON u.n = d.unit ORDER BY d.id DESC`);
      for (let before = Number.MAX_SAFE_INTEGER, size = 32; ; ) {
        const t = performance.now(), rows = list.all(...args, before, size) as Row[], took = performance.now() - t;
        for (const r of rows) {
          const c = chats.get(r.chat);
          before = r.id;
          if (!c || r.text === null || skip.has(r.chat)) continue;
          const s = secondOf(r.t);
          if (s !== second) { if (await give(s + 1)) return false; second = s; }
          let some = false;
          find(r.text, () => { some = true; return false; });
          if (some) { const u = this.byN(c, r.unit); if (u) page.push({ u, kind: r.kind, seq: r.seq, piece: r.piece, t: r.t }); }
          if (!(await go())) return false;
        }
        if (rows.length < size) break;
        if (!(await go())) return false;
        size = took > SLICE_MS / 2 ? Math.max(16, size >> 1) : Math.min(1000, size * 2);
      }
      if (await give(-Infinity)) return false;
      // (changed while this looked)
      for (const u of touched) {
        if (chats.get(u.c.n) !== u.c || (u.kind === CALL) !== (table !== "words")) continue;
        this.flush();
        for (const f of ofUnit(u)) if (await see(f)) return false;
        if (!(await go())) return false;
      }
      return true;
    } finally { this.watching.delete(touched); if (!this.searching() && !this.working) this.lines.clear(); }
  }

  /** A search; one that finds the index damaged has it made again, and says so. */
  private async guarded<T>(f: () => Promise<T>): Promise<T> {
    try { return await f(); }
    catch (e) {
      if (!this.db || !damaged(e)) throw e;
      this.trouble(e, "couldn't be searched");
      throw new Error("the index was damaged and is being made again: search again in a moment");
    }
  }

  /** The person's search. `who`: whose it is (a connection): a newer one of theirs ends this one, which gives what it has. */
  search(a: SearchAsk, who = ""): Promise<SearchAnswer> { return this.guarded(() => this.find(a, who)); }
  private async find(a: SearchAsk, who: string): Promise<SearchAnswer> {
    const q = a.query.slice(0, QUERY_MAX), hits: IndexHit[] = [], cut = new Set<string>(), one = a.conversation !== undefined, places = new Map<IndexHit, number[]>();
    const at = `${who}\n${one}`, mine = (this.asks.get(at) ?? 0) + 1, ended = () => this.stopped || (who !== "" && this.asks.get(at) !== mine);
    if (who) { this.asks.delete(at); this.asks.set(at, mine); if (this.asks.size > 1000) this.asks.delete(this.asks.keys().next().value!); }
    if (!this.db) throw new Error(this.problem!);
    // (as it was when this began: what comes in meanwhile may have been passed over)
    const reading = this.reading(), chats = new Map([...this.chats.values()].filter((c) => (!one || c.id === a.conversation) && this.o.get(c.id)).map((c) => [c.n, c]));
    const max = Math.min(a.max ?? Infinity, one ? CHAT_ALL : MAX_HITS), until = performance.now() + SEARCH_MS;
    let whole = true;
    // (what was said first, then what was run: each with its own share of the hits)
    if (q.trim() && chats.size) for (const [table, per, room] of one ? [["words", Infinity, max], ["tools", Infinity, max]] as const : [["words", CHAT_WORDS, Math.ceil(max * 2 / 3)], ["tools", CHAT_TOOLS, max]] as const) {
      const each = new Map<string, number>();
      whole = (await this.scan(q, a, table, PAGE, chats, until, ended, (u, x, first, n, more) => {
        if (hits.length >= room) return "stop";
        const id = u.c.id, k = (each.get(id) ?? 0) + 1;
        if (k > per) { cut.add(id); return "skip"; }
        each.set(id, k);
        const h: IndexHit = { conversation: id, seq: x.seq, t: x.t, entry: u.entry.slice(0, ID_MAX), kind: u.kind === USER ? "user" : "turn", field: FIELD[x.kind], ...(u.key ? { key: u.key.slice(0, ID_MAX) } : {}), ...(x.piece ? { piece: x.piece } : {}), n, ...(more ? { more: true as const } : {}), ...(one ? {} : { snippet: snippet(x.text, first[0], first[1]) }) };
        places.set(h, one ? [u.e, x.p, x.kind] : [x.kind === WORDS ? 0 : 1, -x.t, -x.seq, x.kind]);
        hits.push(h);
      })) && whole;
    }
    // (one conversation's: as the page has them)
    hits.sort((x, y) => { const a = places.get(x)!, b = places.get(y)!, i = a.findIndex((v, k) => v !== b[k]); return i < 0 ? 0 : a[i] - b[i]; });
    // (removed meanwhile: not found)
    const left = hits.filter((h) => this.o.get(h.conversation)), unread = this.unread(one ? [a.conversation!] : this.o.ids());
    return { hits: left, wakePieces: true, more: !whole || cut.size > 0, cut: [...cut].filter((id) => this.o.get(id)), ...(reading ? { reading } : {}), ...(unread.length ? { unread } : {}) };
  }

  /** Where a message is in its conversation's log: the event that has the person's message `entry` (sent again: the last),
   *  or the first of the turn `entry`, or of the message of that turn whose id has the digest `part`
   *  (web/workspace/message-link.ts). null: it isn't in the index. */
  seqOf(conversation: string, entry: string, part?: string): number | null {
    const c = this.chats.get(conversation);
    if (!c || !this.db) return null;
    try {
      if (part === undefined) return this.unit(c, USER, entry, "", true)?.spans.at(-1) ?? this.turn(c, entry)?.first ?? null;
      const open = [...c.units.values()].filter((u) => u.kind === SAID && u.entry === entry).map((u) => ({ key: u.key, first: u.spans[0] }));
      const kept = (this.st("SELECT key, spans FROM units WHERE chat = ? AND kind = ? AND entry = ?").all(c.n, SAID, plain(entry)) as { key: string; spans: string }[]).map((r) => ({ key: r.key, first: nums(r.spans)[0] }));
      return [...open, ...kept].find((u) => partKey(u.key) === part)?.first ?? null;
    } catch (e) { this.trouble(e, "couldn't be read"); return null; }
  }

  /** The agents' search (xchat.ts): the texts of their reading that hold the query (any case), newest first, but not the
   *  tool calls' bodies; of the conversations `may` allows. `also`: what else is asked of one that holds it (its
   *  conversation and seq too). It's given the texts as the log has them, and so is who asked, who cleans each whole
   *  before any of it is shown. */
  texts(query: string, may: (id: string) => boolean, max: number, also: (text: string, conversation: string, seq: number) => boolean = () => true): Promise<{ hits: IndexText[]; more: boolean; whole: boolean; unread: string[] }> { return this.guarded(() => this.textsNow(query, may, max, also)); }
  private async textsNow(query: string, may: (id: string) => boolean, max: number, also: (text: string, conversation: string, seq: number) => boolean) {
    if (!this.db) throw new Error(this.problem!);
    const all = !this.reading(), chats = new Map([...this.chats.values()].filter((c) => may(c.id) && this.o.get(c.id)).map((c) => [c.n, c])), until = performance.now() + SEARCH_MS, hits: IndexText[] = [];
    let more = false, whole = all;
    for (const table of ["words", "lines"] as const) {
      let n = 0, full = false;
      const done = await this.scan(query, {}, table, AGENTS, chats, until, () => this.stopped, (u, x) => {
        if (!also(x.raw!, u.c.id, x.seq)) return;
        if (++n > max) { more = full = true; return "stop"; }
        hits.push({ conversation: u.c.id, seq: x.seq, t: x.t, who: x.who, text: x.raw! });
      });
      whole &&= done || full;
    }
    hits.sort((a, b) => b.t - a.t || b.seq - a.seq);
    return { hits: hits.slice(0, max).filter((h) => this.o.get(h.conversation)), more: more || hits.length > max, whole, unread: this.unread(this.o.ids().filter(may)) };
  }

  /** Everything read so far is saved, and the file closed. */
  stop() {
    if (this.stopped) return;
    try { this.flush(); } catch {}
    this.stopped = true;
    if (this.retry) clearTimeout(this.retry);
    if (this.timer) clearTimeout(this.timer);
    try { this.db?.close(); } catch {}
    this.db = null;
  }
}

type UnitRow = { n: number; chat: number; kind: number; entry: string; key: string; e: number; p: number; spans: string };
/** the docs' ids of one second */
const SECOND = 2 ** 21;
const secondOf = (t: number) => Math.floor(Math.min(Math.max(0, Math.floor(t) || 0), 2 ** 32 * 1000 - 1) / 1000);
const nums = (s: string) => (s ? s.split(",").map(Number) : []);
const at = (u: { kind: number; entry: string; key: string }) => `${u.kind}\n${u.entry}\n${u.key}`;
const ofRow = (c: Chat, r: UnitRow): Unit => ({ n: r.n, c, kind: r.kind, entry: r.entry, key: r.key, e: r.e, p: r.p, spans: nums(r.spans), evs: null, size: 0, dirty: false, settled: true, queued: false, docs: null });
/** whether a text cut here is cut between the two halves of one letter */
const half = (s: string, i: number) => i > 0 && i < s.length && /[\udc00-\udfff]/.test(s[i]) && /[\ud800-\udbff]/.test(s[i - 1]);
/** about how many characters an event holds */
function sizeOf(e: LogEvent): number {
  const p = e.params as Record<string, any>, ev = p.event;
  let n = 100;
  for (const x of [p.text, ev?.text, ev?.body, ev?.input, ev?.summary, ev?.diff?.after, ev?.detail]) if (typeof x === "string") n += x.length;
  return n;
}
