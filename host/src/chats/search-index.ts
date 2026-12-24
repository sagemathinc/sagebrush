// The full-text index of the host's conversations, for the person's searches (chat.search, verbs/chat.ts) and the
// agents' (xchat/xchat.ts): every message and tool call of every conversation, however long, found by any part of a
// word, a path or an identifier.
//   - The logs (log.ts) are the only truth. The index is one SQLite file (search/index.db, WAL) beside them that can be
//     thrown away at any time: one that's damaged, or of another version, is deleted and made again from the logs.
//   - What's in it: the person's messages and the agents' answers, whole (TEXT_MAX); of each tool call its line, and
//     its body (its input and output) cut to TOOL_HEAD characters from its start and TOOL_TAIL from its end. Messages
//     and tool calls are searched apart, messages first, so an agent's thousands of commands never crowd out what was
//     said. Anything shaped like a credential is indexed as [key].
//   - Kept as events are logged (added), written WRITE_MS later in one transaction; what a turn is still saying is
//     searched from memory. After a start it catches up from the logs, the latest conversations first, in slices of
//     SLICE_MS with the host's other work between them, from the last event that was wholly in (`upto`): a host killed
//     half way reads a few events again, and a text read twice is there once.
//   - A removed conversation is found no more from that moment (`gone`), and its texts are deleted in slices after.
//   - How it finds: FTS5's trigram tokenizer, without positions (detail=none), so the index of a text is about as big
//     as the text: it gives the texts holding every three letters of the query, and each is then checked as the page
//     checks its own (agent-chat/search.ts matcher). A query is data: it's cut into quoted trigrams, never read as FTS5's
//     syntax. One of one or two characters has no trigram, so the texts are read, the newest first, as far as the time
//     allows (and so is every query where SQLite has no trigram tokenizer).
import { Database, type Statement } from "bun:sqlite";
import { mkdirSync, rmSync } from "node:fs";
import { join } from "node:path";
import { codeLine } from "../../../web/workspace/agent-chat/events.ts";
import { matcher, snippet, toolLine, type Field, type SearchOptions } from "../../../web/workspace/agent-chat/search.ts";
import { scrubCredentials } from "../secrets.ts";
import type { LogEvent } from "./log.ts";

export const INDEX_VERSION = 1;
export const QUERY_MAX = 500;
export const TEXT_MAX = 200_000, TOOL_LINE_MAX = 2000, TOOL_HEAD = 6000, TOOL_TAIL = 2000;
/** no more tool bodies are added to an index file this big */
export const BIG = 2 * 1024 ** 3;
/** an entry's or a key's id, at most (they're the agent's) */
const ID_MAX = 300;
const WRITE_MS = 300, WRITE_ROWS = 400, SLICE_MS = 10, REST_MS = 5;
/** an open text no event has touched for this many events of its conversation is written (a turn may go on for days) */
const SETTLE_EVENTS = 200;
/** a search takes this long at most, and gives this much: the hits in all, the messages' and tool calls' of one
 *  conversation, the texts of a search in one conversation, the matches counted in one text */
export const SEARCH_MS = 1500, MAX_HITS = 300, CHAT_WORDS = 20, CHAT_TOOLS = 5, CHAT_ALL = 2000, PER_TEXT = 1000;

/** whose a text is: the person's, the agent's, a tool call's line and its body, another agent's message, the host's */
export const WHO = { person: 0, agent: 1, line: 2, body: 3, other: 4, host: 5 } as const;
type Who = (typeof WHO)[keyof typeof WHO];
const FIELD: Record<Who, Field> = { 0: "text", 1: "text", 2: "summary", 3: "body", 4: "text", 5: "text" };

/** A text found. `seq`: the event that began it (a tool call's body too: its call's start). `entry`, `field`, `key`: its place as the page has it (agent-chat/search.ts FieldRef). */
export type IndexHit = { conversation: string; seq: number; t: number; entry: string; kind: "user" | "turn"; field: Field; key?: string; n: number; more?: true; snippet?: { text: string; start: number; end: number } };
export type SearchAnswer = {
  hits: IndexHit[];
  /** there are more than these */
  more: boolean;
  /** the conversations with more hits than are given here */
  cut: string[];
  /** the conversations are still being read into the index: events read, of how many */
  reading?: { done: number; total: number };
};
export type SearchAsk = SearchOptions & { query: string; conversation?: string; max?: number };
/** a text as it is in the index, for the agents' search */
export type IndexText = { conversation: string; seq: number; t: number; who: Who; key: string; text: string };

type LogLike = { readonly last: number; readonly meta: { updated: number }; after(n: number, max?: number, maxBytes?: number): LogEvent[] };
type Row = { seq: number; t: number; who: Who; entry: string; key: string; text: string };
type Open = Row & { touched: number; rev: number; line?: { tool: string; name?: string; summary?: string } };
/** A conversation as the index knows it. `last`: the last event read; `open`: its texts still growing, by their key;
 *  `written`: the running turns' texts already written, in case one goes on after all. */
type Chat = { n: number; id: string; last: number; saved: number; open: Map<string, Open>; written: Map<string, { seq: number; rev: number }> };

const cutBody = (s: string) => (s.length <= TOOL_HEAD + TOOL_TAIL ? s : `${s.slice(0, TOOL_HEAD)}\n…\n${s.slice(-TOOL_TAIL)}`);
const wellFormed = (s: string) => (s.isWellFormed() ? s : s.toWellFormed()).replaceAll("\0", " ");
const clean = (s: string) => scrubCredentials(wellFormed(s));
const damaged = (e: unknown) => /^SQLITE_(CORRUPT|NOTADB|FORMAT|SCHEMA|MISMATCH|CONSTRAINT)/.test(String((e as { code?: unknown })?.code)) || /malformed|not a database|no such (table|column)/.test(String((e as Error)?.message));
const rest = (ms = 0) => new Promise<void>((r) => setTimeout(r, ms));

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
  private queue: { chat: Chat; row: Row }[] = [];
  private timer: ReturnType<typeof setTimeout> | null = null;
  private stopped = false;
  private working = false;
  private bigFile = false;
  private lost: string | null = null;
  private retry: ReturnType<typeof setTimeout> | null = null;
  private q = new Map<string, Statement>();
  private asks = new Map<string, number>();
  /** events read since the start, of how many there were to read (null: it has caught up) */
  private progress: { done: number; total: number } | null = { done: 0, total: 0 };

  constructor(private o: { dir: string; ids: () => string[]; get: (id: string) => LogLike | null; log?: (s: string) => void; now?: () => number }) {
    try { this.open(); } catch (e) { this.trouble(e, "couldn't be opened"); }
    void this.work();
  }

  // ---- the file
  private get file() { return join(this.o.dir, "index.db"); }
  private wipe() { for (const x of ["", "-wal", "-shm", "-journal"]) rmSync(this.file + x, { force: true }); }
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
        if (v !== 0) throw Object.assign(new Error(`version ${v}`), { code: "SQLITE_SCHEMA" });
        db.transaction(() => {
          db!.run("CREATE TABLE chats (n INTEGER PRIMARY KEY, id TEXT NOT NULL, upto INTEGER NOT NULL, gone INTEGER NOT NULL)");
          db!.run("CREATE TABLE texts (id INTEGER PRIMARY KEY, chat INTEGER NOT NULL, seq INTEGER NOT NULL, who INTEGER NOT NULL, t INTEGER NOT NULL, entry TEXT NOT NULL, key TEXT NOT NULL, text TEXT NOT NULL)");
          db!.run("CREATE UNIQUE INDEX place ON texts (chat, seq, who)");
          db!.run(`PRAGMA user_version = ${INDEX_VERSION}`);
        })();
        // (messages and tool calls apart. An older SQLite, a Mac's own, may have no trigrams: then texts are read)
        try { for (const f of ["words", "tools"]) db.run(`CREATE VIRTUAL TABLE ${f} USING fts5(text, content='', columnsize=0, detail=none, tokenize='trigram')`); }
        catch (e) { this.o.log?.(`[search] this SQLite has no trigram index (${(e as Error).message}): searches read the texts`); }
      }
      this.trigram = !!db.query("SELECT 1 FROM sqlite_master WHERE name = 'tools'").get();
      const chats = new Map<string, Chat>(), gone = new Set<number>();
      for (const c of db.query("SELECT n, id, upto, gone FROM chats").all() as { n: number; id: string; upto: number; gone: number }[]) {
        if (c.gone) gone.add(c.n); else chats.set(c.id, { n: c.n, id: c.id, last: c.upto, saved: c.upto, open: new Map(), written: new Map() });
      }
      this.db = db; this.chats = chats; this.gone = gone; this.q.clear(); this.queue = []; this.lost = null; this.bigFile = false;
    } catch (e) {
      try { db?.close(); } catch {}
      if (again || !damaged(e)) throw e;
      this.o.log?.(`[search] the index can't be read (${(e as Error).message}): it's made again from the logs`);
      this.wipe();
      this.open(true);
    }
  }
  /** Something went wrong in it. Damaged: made again; else (a full disk, another process on it) it's left as it is and
   *  opened again in a minute; the logs go on without it. */
  private trouble(e: unknown, what: string) {
    if (this.stopped) return;
    try { this.db?.close(); } catch {}
    this.db = null; this.q.clear(); this.queue = []; this.chats.clear(); this.progress = { done: 0, total: 0 };
    if (damaged(e)) {
      this.o.log?.(`[search] the index is damaged (${(e as Error).message}): it's made again from the logs`);
      try { this.wipe(); this.open(true); setTimeout(() => void this.work()); return; } catch (x) { e = x; }
    }
    this.lost = (e as Error).message;
    this.o.log?.(`[search] the index ${what} (${this.lost}): tried again in a minute`);
    this.retry ??= setTimeout(() => { this.retry = null; try { this.open(); void this.work(); } catch (x) { this.trouble(x, "still can't be opened"); } }, 60_000);
  }
  private st(sql: string): Statement {
    let s = this.q.get(sql);
    if (!s) { s = this.db!.query(sql); this.q.set(sql, s); }
    return s;
  }

  // ---- what's written
  /** An event was logged. */
  added(e: LogEvent) {
    if (!this.db) return;
    try {
      const id = e.params.conversation as string, c = this.chats.get(id) ?? (e.seq === 1 ? this.known(id) : undefined);
      // (one the catch-up hasn't come to yet: it reads it from the log)
      if (c && c.last === e.seq - 1) { this.read(c, e); this.soon(); }
      else if (!this.working) void this.work();
    } catch (x) { this.trouble(x, "couldn't be written"); }
  }
  /** A conversation was removed: found no more, its texts deleted after. */
  removed(id: string) {
    const c = this.chats.get(id);
    if (!c || !this.db) return;
    this.chats.delete(id);
    this.gone.add(c.n);
    this.queue = this.queue.filter((x) => x.chat !== c);
    try { this.st("UPDATE chats SET gone = 1 WHERE n = ?").run(c.n); void this.work(); }
    catch (e) { this.trouble(e, "couldn't be written"); }
  }
  private known(id: string): Chat {
    let c = this.chats.get(id);
    if (!c) {
      const n = Number(this.st("INSERT INTO chats (id, upto, gone) VALUES (?, 0, 0)").run(id).lastInsertRowid);
      c = { n, id, last: 0, saved: 0, open: new Map(), written: new Map() };
      this.chats.set(id, c);
    }
    return c;
  }
  private soon() {
    if (this.queue.length >= WRITE_ROWS) this.write();
    else this.timer ??= setTimeout(() => this.write(), WRITE_MS);
  }
  /** What's queued is written, with how far each conversation is in. */
  private write() {
    if (this.timer) { clearTimeout(this.timer); this.timer = null; }
    if (!this.db || this.stopped) return;
    const rows = this.queue;
    this.queue = [];
    try {
      this.db.transaction(() => {
        for (const { chat, row } of rows) this.put(chat, row);
        for (const c of this.chats.values()) {
          let upto = c.last;
          for (const x of c.open.values()) upto = Math.min(upto, x.seq - 1);
          if (upto > c.saved) { this.st("UPDATE chats SET upto = ? WHERE n = ?").run(upto, c.n); c.saved = upto; }
        }
      })();
      this.bigFile = Number((this.db.query("SELECT page_count * page_size AS n FROM pragma_page_count, pragma_page_size").get() as { n: number }).n) > BIG;
    } catch (e) { this.trouble(e, "couldn't be written"); }
  }
  private fts(who: number) { return who === WHO.line || who === WHO.body ? "tools" : "words"; }
  private put(c: Chat, r: Row) {
    const had = this.st("SELECT id, text FROM texts WHERE chat = ? AND seq = ? AND who = ?").get(c.n, r.seq, r.who) as { id: number; text: string } | null;
    if (had?.text === r.text) return;
    if (had) this.unput(had.id, r.who, had.text);
    if (!r.text) return;
    // (a text's id says when it was logged, so the newest come first by themselves: its millisecond, then a place in it)
    const t = Math.min(Math.max(0, Math.floor(r.t) || 0), 2 ** 42 - 1), add = this.st("INSERT OR IGNORE INTO texts (id, chat, seq, who, t, entry, key, text) VALUES (?, ?, ?, ?, ?, ?, ?, ?)");
    let id = t * 2048 + ((r.seq * 4 + r.who + c.n * 977) & 2047);
    while (!add.run(id, c.n, r.seq, r.who, t, r.entry, r.key, r.text).changes) id++;
    if (this.trigram) this.st(`INSERT INTO ${this.fts(r.who)} (rowid, text) VALUES (?, ?)`).run(id, r.text);
  }
  private unput(id: number, who: number, text: string) {
    if (this.trigram) { const f = this.fts(who); this.st(`INSERT INTO ${f} (${f}, rowid, text) VALUES ('delete', ?, ?)`).run(id, text); }
    this.st("DELETE FROM texts WHERE id = ?").run(id);
  }

  // ---- what's read: an event's texts, as the page's thread has them (agent-chat/events.ts apply)
  private read(c: Chat, e: LogEvent) {
    c.last = e.seq;
    const p = e.params as Record<string, any>;
    if (e.method === "chat.message" && typeof p.text === "string" && typeof p.id === "string") {
      const who = p.author === "agent" ? WHO.other : p.author === "host" ? WHO.host : WHO.person;
      this.settle(c, { seq: e.seq, t: e.t, who, entry: p.id, key: who === WHO.other ? String(p.from ?? "").slice(0, 40) : "", text: p.text });
    } else if (e.method === "turn.event" && p.event && typeof p.event === "object" && typeof p.turn_id === "string") this.turn(c, e, p.turn_id, p.event);
    for (const [k, x] of c.open) if (e.seq - x.touched > SETTLE_EVENTS) this.close(c, k, x);
  }
  private turn(c: Chat, e: LogEvent, turn: string, ev: Record<string, any>) {
    const open = (k: string, who: Who, key: string, text = ""): Open => { const x: Open = { seq: e.seq, t: e.t, who, entry: turn, key, text, touched: e.seq, rev: 0 }; c.open.set(k, x); return x; };
    const at = (k: string) => { const x = c.open.get(k) ?? this.reopen(c, k); if (x) x.touched = e.seq; return x; };
    const m = `${turn}\n${String(ev.message)}`, tool = `${turn}\ntool\n${String(ev.call)}`;
    switch (ev.type) {
      case "message_revised": {
        const x = at(m) ?? open(m, WHO.agent, String(ev.message));
        x.text = ""; x.rev = Number(ev.revision) || 0;
        break;
      }
      case "text_delta": {
        if (typeof ev.text !== "string") break;
        const x = at(m) ?? open(m, WHO.agent, String(ev.message)), rev = Number(ev.revision) || 0;
        if (rev > x.rev) { x.text = ""; x.rev = rev; }
        if (rev === x.rev && x.text.length < TEXT_MAX) x.text += ev.text;
        break;
      }
      case "tool_call_started": {
        const line = { tool: String(ev.tool ?? ""), name: typeof ev.name === "string" ? ev.name : undefined, summary: typeof ev.summary === "string" ? ev.summary : undefined };
        if (line.tool === "run_python" && !line.summary?.trim()) line.summary = codeLine(ev.input);
        open(tool, WHO.line, String(ev.call), toolLine(line)).line = line;
        break;
      }
      case "tool_output": {
        if (typeof ev.text !== "string" || !c.open.has(tool)) break;
        const k = `${tool}\nout`, x = at(k) ?? open(k, WHO.body, String(ev.call));
        // (its start and its end, whatever's between)
        x.text += ev.text;
        if (x.text.length > 4 * (TOOL_HEAD + TOOL_TAIL)) x.text = cutBody(x.text);
        break;
      }
      case "tool_call_finished": {
        const x = at(tool), out = c.open.get(`${tool}\nout`);
        if (x) { if (typeof ev.summary === "string" && x.line) x.text = toolLine({ ...x.line, summary: ev.summary }); this.close(c, tool, x); }
        const body = ev.diff && typeof ev.diff === "object" ? `${ev.diff.path}\n${ev.diff.after}` : typeof ev.body === "string" ? ev.body : out?.text;
        c.open.delete(`${tool}\nout`);
        if (x && body && !this.bigFile) this.settle(c, { seq: x.seq, t: e.t, who: WHO.body, entry: turn, key: String(ev.call), text: body });
        break;
      }
      case "turn_finished":
        for (const [k, x] of c.open) if (x.entry === turn) this.close(c, k, x);
        for (const k of c.written.keys()) if (k.startsWith(`${turn}\n`)) c.written.delete(k);
        break;
    }
  }
  private settle(c: Chat, r: Row) {
    const text = clean(r.who === WHO.line ? r.text.slice(0, TOOL_LINE_MAX) : r.who === WHO.body ? cutBody(r.text) : r.text.slice(0, TEXT_MAX));
    this.queue.push({ chat: c, row: { ...r, entry: r.entry.slice(0, ID_MAX), key: r.key.slice(0, ID_MAX), text } });
  }
  /** A text is done with. */
  private close(c: Chat, k: string, x: Open) {
    c.open.delete(k);
    c.written.set(k, { seq: x.seq, rev: x.rev });
    this.settle(c, { seq: x.seq, t: x.t, who: x.who, entry: x.entry, key: x.key, text: x.text });
  }
  /** One written already goes on after all: as it was written. */
  private reopen(c: Chat, k: string): Open | null {
    const w = c.written.get(k);
    if (!w) return null;
    this.write();
    if (!this.db) return null;
    const r = this.st("SELECT seq, t, who, entry, key, text FROM texts WHERE chat = ? AND seq = ? AND who = ?").get(c.n, w.seq, !k.includes("\ntool\n") ? WHO.agent : k.endsWith("\nout") ? WHO.body : WHO.line) as Row | null;
    if (!r) return null;
    const x: Open = { ...r, touched: c.last, rev: w.rev };
    c.written.delete(k); c.open.set(k, x);
    return x;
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
      for (;;) {
        const todo = this.o.ids().map((id) => ({ id, l: this.o.get(id) })).filter((x) => x.l && x.l.last > (this.chats.get(x.id)?.last ?? 0)).sort((a, b) => b.l!.meta.updated - a.l!.meta.updated);
        if (!this.db || this.stopped) return;
        if (!todo.length) {
          this.progress = null;
          if (!this.gone.size) return;
          this.forget([...this.gone][0]);
          await rest(REST_MS);
          continue;
        }
        this.progress ??= { done: 0, total: 0 };
        this.progress.total = this.progress.done + todo.reduce((n, x) => n + x.l!.last - (this.chats.get(x.id)?.last ?? 0), 0);
        await this.catchUp(todo[0].id);
      }
    } catch (e) { this.trouble(e, "couldn't be brought up to date"); }
    finally { this.working = false; }
  }
  /** One conversation, to its log's end. */
  private async catchUp(id: string) {
    while (this.db && !this.stopped) {
      const l = this.o.get(id);
      if (!l) return;
      const c = this.known(id), evs = l.after(c.last, 500, 2 * 1024 * 1024);
      if (!evs.length) break;
      let since = performance.now();
      for (const e of evs) {
        // (removed, or read as it was logged, while this rested)
        if (this.chats.get(id) !== c || !this.db) return;
        if (e.seq !== c.last + 1) { if (e.seq <= c.last) continue; throw new Error(`${id}: event ${e.seq} follows ${c.last}`); }
        this.read(c, e);
        if (this.progress) this.progress.done++;
        if (this.queue.length >= 32) this.write();
        if (performance.now() - since > SLICE_MS) { await rest(REST_MS); since = performance.now(); }
      }
      this.write();
      await rest(REST_MS);
    }
  }
  private forget(n: number) {
    this.db!.transaction(() => {
      const rows = this.st("SELECT id, who, text FROM texts WHERE chat = ? LIMIT 50").all(n) as { id: number; who: number; text: string }[];
      for (const r of rows) this.unput(r.id, r.who, r.text);
      if (!rows.length) { this.st("DELETE FROM chats WHERE n = ?").run(n); this.gone.delete(n); }
    })();
  }

  // ---- searching
  /** Why it can't be searched now, or null. */
  get problem(): string | null { return this.db ? null : this.lost ?? "it's closed"; }
  /** Whether every conversation is in it. */
  get ready(): boolean { return !!this.db && !this.progress; }

  /** The texts that match, newest first, each checked and given to `each`, which says "stop" to end, "skip" for no more
   *  of that conversation; till `until` (ms, performance.now) or `ended`. False: it stopped before the last. */
  private async scan(q: string, o: SearchOptions, whos: Who[], chat: Chat | null, until: number, ended: () => boolean, each: (r: Row & { chat: number }, first: [number, number], n: number, more: boolean) => "stop" | "skip" | void): Promise<boolean> {
    const m = matcher(q, o)!, fts = this.trigram ? trigrams(q) : null, tool = whos[0] === WHO.line || whos[0] === WHO.body, skip = new Set<number>(), names = new Set([...this.chats.values()].map((c) => c.n));
    const see = (r: Row & { chat: number }) => {
      if (skip.has(r.chat)) return;
      let first: [number, number] | null = null, n = 0;
      m(r.text, (a, b) => { first ??= [a, b]; return ++n <= PER_TEXT; });
      if (!first) return;
      const say = each(r, first, Math.min(n, PER_TEXT), n > PER_TEXT);
      if (say === "skip") skip.add(r.chat);
      return say;
    };
    // (what's still being said, then what's written)
    for (const c of this.chats.values()) if (!chat || c === chat) for (const x of c.open.values()) if (whos.includes(x.who) && x.text) if (see({ ...x, text: clean(x.text), chat: c.n }) === "stop") return false;
    let before = Number.MAX_SAFE_INTEGER, size = 32, since = performance.now();
    for (;;) {
      if (!this.db) throw new Error(this.problem!);
      const not = [...skip, ...this.gone].slice(0, 500);
      const where = `${chat ? `t.chat = ${chat.n} AND ` : not.length ? `t.chat NOT IN (${not.join()}) AND ` : ""}t.who IN (${whos.join()})`;
      // (the trigrams' texts first, whatever SQLite makes of the sizes: a CROSS JOIN is never turned round)
      const f = tool ? "tools" : "words", from = fts ? `${f} CROSS JOIN texts t ON t.id = ${f}.rowid WHERE ${f} MATCH ? AND ${f}.rowid < ?` : "texts t WHERE t.id < ?";
      const st = this.db.prepare(`SELECT t.id, t.chat, t.seq, t.who, t.t, t.entry, t.key, t.text FROM ${from} AND ${where} ORDER BY ${fts ? `${f}.rowid` : "t.id"} DESC LIMIT ?`);
      let rows: (Row & { id: number; chat: number })[];
      try { rows = st.all(...(fts ? [fts, before, size] : [before, size])) as typeof rows; } finally { st.finalize(); }
      for (const r of rows) if (names.has(r.chat) && !this.gone.has(r.chat) && see(r) === "stop") return false;
      if (rows.length < size) return true;
      before = rows.at(-1)!.id;
      size = Math.min(256, size * 2);
      if (performance.now() - since > SLICE_MS) { await rest(); since = performance.now(); if (ended()) return false; }
      if (performance.now() > until) return false;
    }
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
    const q = wellFormed(a.query).slice(0, QUERY_MAX), hits: IndexHit[] = [], cut = new Set<string>(), one = a.conversation !== undefined;
    const at = `${who}\n${one}`, mine = (this.asks.get(at) ?? 0) + 1, ended = () => this.stopped || (who !== "" && this.asks.get(at) !== mine);
    if (who) { this.asks.delete(at); this.asks.set(at, mine); if (this.asks.size > 1000) this.asks.delete(this.asks.keys().next().value!); }
    const say = (more: boolean): SearchAnswer => ({ hits, more, cut: [...cut], ...(this.progress ? { reading: { ...this.progress } } : {}) });
    if (!this.db) throw new Error(this.problem!);
    this.write();
    const chat = one ? this.chats.get(a.conversation!) ?? null : null, max = Math.min(a.max ?? Infinity, one ? CHAT_ALL : MAX_HITS);
    if (!q.trim() || (one && !chat)) return say(false);
    const byN = new Map([...this.chats.values()].map((c) => [c.n, c.id])), until = performance.now() + SEARCH_MS;
    let whole = true;
    // (what was said first, then what was run: each with its own share of the hits)
    for (const [whos, per, room] of one ? [[[WHO.person, WHO.agent], Infinity, max], [[WHO.line, WHO.body], Infinity, max]] as const : [[[WHO.person, WHO.agent], CHAT_WORDS, Math.ceil(max * 2 / 3)], [[WHO.line, WHO.body], CHAT_TOOLS, max]] as const) {
      const each = new Map<number, number>(), seen = new Set<string>();
      const done = await this.scan(q, a, [...whos], chat, until, ended, (r, first, n, more) => {
        const id = byN.get(r.chat);
        if (id === undefined) return "skip";
        // (a message sent again after it was dropped is one message)
        const place = `${r.chat}\n${r.entry}\n${r.who}\n${r.key}`;
        if (seen.has(place)) return;
        seen.add(place);
        if (hits.length >= room) return "stop";
        const k = (each.get(r.chat) ?? 0) + 1;
        if (k > per) { cut.add(id); return "skip"; }
        each.set(r.chat, k);
        hits.push({ conversation: id, seq: r.seq, t: r.t, entry: r.entry, kind: r.who === WHO.person ? "user" : "turn", field: FIELD[r.who], ...(r.key ? { key: r.key } : {}), n, ...(more ? { more: true as const } : {}), ...(one ? {} : { snippet: snippet(r.text, first[0], first[1]) }) });
      });
      whole &&= done;
    }
    if (one) hits.sort((x, y) => x.seq - y.seq);
    return say(!whole || cut.size > 0);
  }

  /** The agents' search (xchat.ts): the texts that hold the query (any case), newest first, whoever's they are but the
   *  tool calls' bodies; those of the conversations `may` allows. */
  texts(query: string, may: (id: string) => boolean, max: number): Promise<{ hits: IndexText[]; more: boolean; whole: boolean }> { return this.guarded(() => this.textsNow(query, may, max)); }
  private async textsNow(query: string, may: (id: string) => boolean, max: number) {
    const hits: IndexText[] = [];
    if (!this.db) throw new Error(this.problem!);
    this.write();
    const byN = new Map([...this.chats.values()].map((c) => [c.n, c.id])), until = performance.now() + SEARCH_MS;
    let more = false, whole = true;
    for (const whos of [[WHO.person, WHO.agent, WHO.other, WHO.host], [WHO.line]] as Who[][]) {
      let n = 0;
      whole = (await this.scan(query, {}, whos, null, until, () => this.stopped, (r) => {
        const id = byN.get(r.chat);
        if (id === undefined || !may(id)) return "skip";
        if (++n > max) { more = true; return "stop"; }
        hits.push({ conversation: id, seq: r.seq, t: r.t, who: r.who, key: r.key, text: r.text });
      })) && whole;
    }
    hits.sort((a, b) => b.t - a.t || b.seq - a.seq);
    return { hits: hits.slice(0, max), more: more || hits.length > max, whole: whole || more };
  }

  /** Everything read so far is written, and the file closed. */
  stop() {
    if (this.stopped) return;
    this.write();
    this.stopped = true;
    if (this.retry) clearTimeout(this.retry);
    if (this.timer) clearTimeout(this.timer);
    try { this.db?.close(); } catch {}
    this.db = null;
  }
}
