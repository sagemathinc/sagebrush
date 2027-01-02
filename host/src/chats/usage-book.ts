// What the host's agents used, added up: the Usage window's numbers (usage.get, usage.rows: verbs/usage.ts), fast however
// many conversations there are.
//   - The logs (log.ts) are the only truth: each turn's record is its last turn_usage event (host/docs/agents.md). This is
//     one SQLite file (usage/usage.db, WAL) beside them, a sum per conversation, quarter hour, agent, model, where it ran and
//     how it was paid. One that's damaged, missing, or of another version is made again from the logs.
//   - Numbers and ids only: no title, no text, nothing of what was said.
//   - Each event is counted once: a conversation's sums, the last event in them (`upto`) and what the turn now running
//     has said so far (`last`; its next record replaces it) are written together. After a start what's newer in the logs
//     is added, in slices with the host's other work between them.
//   - A turn is all in the quarter hour of its last record, as the page has its own (web/agents/usage/data.ts): one that
//     goes on past midnight is on the day it ended, never part of it on each.
//   - A removed conversation's sums stay. Its log is in chats/.removed: counted from there when the file is made again.
//   - By quarter hour, so that a day is one where the person is, not where the host is: every zone's days begin on one.
//   - A cost is what the record says (what the program reported, or what it came to by the prices of its day), else by the
//     price table now (prices.ts). `none`: tokens of a model no price is known of; once there's a newer table, a
//     conversation that has any is counted again.
import { Database, type Statement } from "bun:sqlite";
import { mkdirSync, readdirSync, rmSync } from "node:fs";
import { join } from "node:path";
import { PRICES_VERSION } from "../../../web/workspace/agent-chat/prices.ts";
import { MODEL_RE } from "../../../web/workspace/agent-chat/usage.ts";
import { type Kind, SUMS, type Sums, type Use, usesOf, zero } from "../../../web/workspace/agent-chat/use-sums.ts";
import { SUB_RE } from "../agents/paid-by.ts";
import { CHAT_ID_RE, ConversationLog, type LogEvent } from "./log.ts";

export const BOOK_VERSION = 4;
export const QUARTER_HOUR = 900_000;
/** the conversations given with an answer, the most used first; and the rows in a page of usage.rows */
export const MAX_CHATS = 200, PAGE_ROWS = 2000;
const REST_MS = 2, KEEP_MS = 30_000;

export type DayUse = { day: string } & Kind & Partial<Sums>;
/** `spent`: the part of its usd that was charged by the token (prices.ts isCharged), the rest being what a subscription's part
 *  would have cost; `guess`: the part of that which is an estimate */
export type ChatUse = { chat: string; gone?: true; spent?: number; apart?: number; paidNone?: number; apartNone?: number; unpriced?: ({ model: string } & Partial<Sums>)[] } & Partial<Sums>;
export type UsageAsk = { from: number; to: number; tz: string };
export type UsageAnswer = {
  days: DayUse[]; chats: ChatUse[];
  /** conversations that used something then, and aren't in `chats` */
  more: number;
  /** when the first of all was, or null */
  first: number | null;
  /** the logs are still being read: conversations done, of how many */
  reading?: { done: number; total: number };
  /** conversations whose log couldn't be read: what they used isn't all in here */
  unread?: string[];
  /** each conversation's `spent` is said (none: an older host's) */
  split?: true; byPayment?: true;
};
/** `half`: which quarter hour, counted from 1970 (once they were half hours) */
type Row = { half: number; pending: number; /** the subscription's number (agents/paid-by.ts); "": none said */ sub: string } & Kind & Sums;

const WORDS = ['"type":"turn_usage"', '"type":"turn_info"'];
const damaged = (e: unknown) => /^SQLITE_(CORRUPT|NOTADB|FORMAT|SCHEMA|MISMATCH|CONSTRAINT)/.test(String((e as { code?: unknown })?.code)) || /malformed|not a database|no such (table|column)/.test(String((e as Error)?.message));
/** The book's own file failed, not a conversation's log. */
const own = (e: unknown) => damaged(e) || /^SQLITE_/.test(String((e as { code?: unknown })?.code));
const cents = (x: number) => Math.round(x * 1e6) / 1e6;
/** (isCharged, as SQL) */
const KEYED = "u.src = '' AND u.paid IN ('key', 'extra')", CHARGED = `(u.src IN ('openrouter', 'own') OR ${KEYED})`;
const unknown = "(u.src = '' AND u.paid = '')";
const dollars = (k: string) => k === "usd" || k === "guess";
const slim = (s: Sums): Partial<Sums> => Object.fromEntries(SUMS.filter((k) => s[k]).map((k) => [k, dollars(k) ? cents(s[k]) : s[k]]));
/** The day a time is in, where the person is ("2026-12-24"). Throws for a time zone there isn't. */
export function dayIn(tz: string): (half: number) => string {
  const f = new Intl.DateTimeFormat("en-US", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit" }), had = new Map<number, string>();
  return (half) => {
    let d = had.get(half);
    if (!d) { const p = Object.fromEntries(f.formatToParts(half * QUARTER_HOUR).map((x) => [x.type, x.value])); had.set(half, (d = `${p.year}-${p.month}-${p.day}`)); }
    return d;
  };
}

type Chat = { n: number; id: string; upto: number; turn: string; /** each with where it's counted */ last: (Use & { half: number; sub: string })[]; /** what the turn read runs on, for old records */ model: string };

/** Its tables, as they are written in the file itself: one that has others is made again. */
const TABLES = [
  "CREATE TABLE chats (n INTEGER PRIMARY KEY, id TEXT NOT NULL UNIQUE, upto INTEGER NOT NULL, turn TEXT NOT NULL, last TEXT NOT NULL, gone INTEGER NOT NULL, prices TEXT NOT NULL)",
  `CREATE TABLE used (half INTEGER NOT NULL, chat INTEGER NOT NULL, agent TEXT NOT NULL, model TEXT NOT NULL, src TEXT NOT NULL, paid TEXT NOT NULL, pending INTEGER NOT NULL, sub TEXT NOT NULL, ${SUMS.map((k) => `"${k}" ${dollars(k) ? "REAL" : "INTEGER"} NOT NULL`).join(", ")}, PRIMARY KEY (half, chat, agent, model, src, paid, pending, sub)) WITHOUT ROWID`,
];

export class UsageBook {
  private db: Database | null = null;
  private chats = new Map<string, Chat>();
  /** the conversations whose events are counted as they come; the others' logs are still to be read */
  private caught = new Set<string>();
  private waiting = new Set<string>();
  /** those whose log couldn't be read: left as they are till the host starts again, and said */
  private unread = new Set<string>();
  private progress: { done: number; total: number } | null = { done: 0, total: 0 };
  private q = new Map<string, Statement>();
  private stopped = false;
  private lost = "";
  private page: { key: string; at: number; rows: (DayUse & { chat: string; sub?: string })[] } | null = null;

  constructor(private o: { dir: string; chatsDir: string; ids: () => string[]; get: (id: string) => ConversationLog | null; log?: (s: string) => void; now?: () => number }) {
    try { this.open(); } catch (e) { this.trouble(e); }
    void this.work();
  }

  // ---- the file
  private get file() { return join(this.o.dir, "usage.db"); }
  private open(again = false) {
    mkdirSync(this.o.dir, { recursive: true, mode: 0o700 });
    let db: Database | null = null;
    try {
      db = new Database(this.file, { create: true });
      db.run("PRAGMA locking_mode = EXCLUSIVE");
      db.run("PRAGMA journal_mode = WAL");
      db.run("PRAGMA synchronous = NORMAL");
      const v = (db.query("PRAGMA user_version").get() as { user_version: number }).user_version;
      if (v !== BOOK_VERSION) {
        if (v !== 0) throw Object.assign(new Error(`version ${v}`), { code: "SQLITE_SCHEMA" });
        db.transaction(() => {
          for (const t of TABLES) db!.run(t);
          db!.run("CREATE INDEX by_chat ON used (chat)");
          db!.run(`PRAGMA user_version = ${BOOK_VERSION}`);
        })();
      }
      // (the number alone doesn't say it: a host that was never released wrote other columns under the same one)
      const has = new Set((db.query("SELECT sql FROM sqlite_master WHERE type = 'table'").all() as { sql: string }[]).map((x) => x.sql));
      if (TABLES.some((t) => !has.has(t))) throw Object.assign(new Error("its columns are other ones"), { code: "SQLITE_SCHEMA" });
      const rows = db.query("SELECT n, id, upto, turn, last FROM chats").all() as { n: number; id: string; upto: number; turn: string; last: string }[];
      this.chats = new Map(rows.map((r) => [r.id, { ...r, last: JSON.parse(r.last) as Chat["last"], model: "" }]));
      this.db = db;
    } catch (e) {
      try { db?.close(); } catch {}
      if (again || !damaged(e) && !(e instanceof SyntaxError)) throw e;
      this.o.log?.(`[usage] what was added up is made again from the logs: ${(e as Error).message}`);
      for (const x of ["", "-wal", "-shm", "-journal"]) rmSync(this.file + x, { force: true });
      this.open(true);
    }
  }
  private trouble(e: unknown) {
    this.lost = (e as Error).message;
    this.o.log?.(`[usage] not added up: ${this.lost}`);
    this.close();
  }
  /** (its statements ended too: an open one would keep the file locked) */
  private close() {
    for (const s of this.q.values()) try { s.finalize(); } catch {}
    this.q.clear();
    try { this.db?.close(); } catch {}
    this.db = null;
  }
  private stmt(sql: string): Statement { let s = this.q.get(sql); if (!s) this.q.set(sql, (s = this.db!.prepare(sql))); return s; }

  // ---- counting
  /** A conversation's events counted, all or none: `at` is the last event looked at. */
  private count(id: string, events: LogEvent[], at: number, gone = false) {
    const db = this.db!, was = this.chats.get(id), c: Chat = was ? { ...was } : { n: 0, id, upto: 0, turn: "", last: [], model: "" }, add = new Map<string, Row>();
    let moved = false;
    for (const e of events) {
      if (e.seq <= c.upto || e.method !== "turn.event") continue;
      const p = e.params as { turn_id?: unknown; agent?: unknown; event?: Record<string, any> }, turn = String(p.turn_id ?? ""), v = p.event;
      if (turn !== c.turn) { c.turn = turn; c.last = []; c.model = ""; }
      if (v?.type === "turn_info" && typeof v.model === "string" && MODEL_RE.test(v.model)) c.model = v.model;
      if (v?.type !== "turn_usage") continue;
      const sub = typeof v.sub === "string" && SUB_RE.test(v.sub) ? v.sub : "", now = Math.floor((Number.isFinite(e.t) ? e.t : 0) / QUARTER_HOUR), next = usesOf(typeof p.agent === "string" ? p.agent.slice(0, 40) : "", v, c.model).map((u) => ({ ...u, half: now, sub }));
      // (what the turn said before is in the sums already, where it was counted: taken out there)
      for (const [list, by] of [[next, 1], [c.last, -1]] as const) for (const { half, agent, model, src, paid, sub, ...x } of list) {
        if (half !== now) moved = true;
        // Keep only the unpriced OpenRouter counts separate. A browser with the public list can estimate
        // them without charging again for another turn on the same model that already has a cost.
        const pending = Number(src === "openrouter" && !x.usd && !!(x.none || x.missingSearches));
        const key = JSON.stringify([half, agent, model, src, paid, pending, sub]), r = add.get(key) ?? { half, agent, model, src, paid, pending, sub, ...zero() };
        for (const k of SUMS) r[k] += by * x[k];
        add.set(key, r);
      }
      c.last = next;
    }
    c.upto = Math.max(c.upto, at);
    db.transaction(() => {
      if (c.n) this.stmt("UPDATE chats SET upto = ?, turn = ?, last = ?, gone = MAX(gone, ?) WHERE n = ?").run(c.upto, c.turn, JSON.stringify(c.last), gone ? 1 : 0, c.n);
      else c.n = (this.stmt("INSERT INTO chats (id, upto, turn, last, gone, prices) VALUES (?, ?, ?, ?, ?, ?) RETURNING n").get(id, c.upto, c.turn, JSON.stringify(c.last), gone ? 1 : 0, PRICES_VERSION) as { n: number }).n;
      for (const r of add.values()) this.stmt(`INSERT INTO used VALUES (?, ?, ?, ?, ?, ?, ?, ?, ${SUMS.map(() => "?").join(", ")}) ON CONFLICT DO UPDATE SET ${SUMS.map((k) => `"${k}" = "${k}" + excluded."${k}"`).join(", ")}`).run(r.half, c.n, r.agent, r.model, r.src, r.paid, r.pending, r.sub, ...SUMS.map((k) => r[k]));
      // (nothing is left where a turn was counted before)
      if (moved) this.stmt(`DELETE FROM used WHERE chat = ? AND ${SUMS.map((k) => `ABS("${k}") < 1e-9`).join(" AND ")}`).run(c.n);
    })();
    this.chats.set(id, c);
  }
  /** What's newer in its log than in the sums, a slice at a time. */
  private *catching(id: string, l: ConversationLog, gone = false): Generator<void> {
    const upto = this.chats.get(id)?.upto ?? 0;
    // (a log shorter than what was counted isn't the one that was: never counted twice)
    for (const s of l.having(upto, WORDS)) { this.count(id, s.events, s.upto, gone); yield; }
    if (gone && !this.chats.has(id)) this.count(id, [], l.last, true);
  }
  private catchUp(id: string, l: ConversationLog) { for (const _ of this.catching(id, l)); this.caught.add(id); this.waiting.delete(id); }

  /** An event, as it's logged (chats.ts onEvent). */
  added(e: LogEvent) {
    const type = (e.params.event as { type?: unknown } | undefined)?.type, id = String(e.params.conversation);
    if (type !== "turn_usage" && type !== "turn_finished" || !this.db || this.waiting.has(id) || this.unread.has(id)) return;
    try {
      if (this.caught.has(id)) return this.count(id, [e], e.seq);
      const l = this.o.get(id);
      if (l) this.catchUp(id, l);
    } catch (x) { if (own(x)) this.failed(x); else this.skip(id, x); }
  }
  private skip(id: string, e: unknown) {
    this.caught.delete(id); this.waiting.delete(id); this.unread.add(id);
    this.o.log?.(`[usage] a conversation isn't counted: ${(e as Error).message}`);
  }
  /** A conversation was removed: what it used stays. */
  removed(id: string) {
    this.unread.delete(id);
    if (!this.db) return;
    // (one whose log wasn't read to its end yet: read where it was put aside)
    const known = this.caught.delete(id);
    if (this.waiting.delete(id) || !known) { void this.work(); return; }
    try { this.stmt("UPDATE chats SET gone = 1 WHERE id = ?").run(id); } catch (x) { this.failed(x); }
  }
  /** (a write that failed: what it would have added is in the logs, and is read from there) */
  private failed(e: unknown) {
    if (this.stopped) return;
    this.o.log?.(`[usage] not counted yet: ${(e as Error).message}`);
    this.caught.clear();
    if (damaged(e)) { try { this.close(); this.open(); } catch (x) { return this.trouble(x); } }
    setTimeout(() => void this.work(), 5000).unref?.();
  }

  private working: Promise<void> | null = null;
  private again = false;
  /** Reads what isn't counted yet: the conversations' logs, the latest first, then those of the removed. */
  private work(): Promise<void> {
    if (this.working) { this.again = true; return this.working; }
    return (this.working = this.read().catch((e) => this.failed(e)).finally(() => { this.working = null; if (this.again && !this.stopped) { this.again = false; void this.work(); } }));
  }
  private async read() {
    const rest = () => new Promise<void>((r) => setTimeout(r, REST_MS)), off = () => this.stopped || !this.db;
    if (off()) return;
    const ids = this.o.ids().filter((id) => !this.caught.has(id) && !this.unread.has(id)).sort((a, b) => (this.o.get(b)?.meta.updated ?? 0) - (this.o.get(a)?.meta.updated ?? 0));
    for (const id of ids) this.waiting.add(id);
    // (a newer table of prices: those with a model it had none for are counted again)
    const stale = new Set((this.stmt("SELECT id FROM chats WHERE prices < ? AND n IN (SELECT chat FROM used WHERE none > 0)").all(PRICES_VERSION) as { id: string }[]).map((r) => r.id));
    const anew = (id: string) => {
      const c = this.chats.get(id);
      if (!c || !stale.delete(id)) return;
      this.db!.transaction(() => { this.stmt("DELETE FROM used WHERE chat = ?").run(c.n); this.stmt("UPDATE chats SET upto = 0, turn = '', last = '[]', prices = ? WHERE n = ?").run(PRICES_VERSION, c.n); })();
      this.chats.set(id, { ...c, upto: 0, turn: "", last: [], model: "" });
    };
    // (a conversation the host couldn't open is in none of its lists: only its folder says that there is one)
    try { for (const n of readdirSync(this.o.chatsDir)) if (CHAT_ID_RE.test(n) && !this.o.get(n)) this.unread.add(n); } catch {}
    const aside: { id: string; dir: string }[] = [];
    try { for (const n of readdirSync(join(this.o.chatsDir, ".removed"))) { const id = n.slice(0, 16); if (CHAT_ID_RE.test(id) && n[16] === "-") aside.push({ id, dir: join(this.o.chatsDir, ".removed", n) }); } } catch {}
    const gone = new Set((this.stmt("SELECT id FROM chats WHERE gone = 1").all() as { id: string }[]).map((r) => r.id));
    const old = aside.filter((x) => (!gone.has(x.id) || stale.has(x.id)) && !this.o.get(x.id) && !this.unread.has(x.id));
    this.progress = { done: 0, total: ids.length + old.length };
    let t = performance.now();
    const breathe = async () => { if (performance.now() - t > 10) { await rest(); t = performance.now(); } };
    for (const id of ids) {
      const l = this.o.get(id);
      // (one that can't be read doesn't keep the others from being counted)
      if (l) try {
        anew(id);
        for (const _ of this.catching(id, l)) { await breathe(); if (off()) return; if (!this.o.get(id)) break; }
        // (nothing between this and its last event: it's counted as it comes from here on)
        if (this.o.get(id) === l) this.catchUp(id, l);
      } catch (e) { if (own(e)) throw e; this.skip(id, e); }
      this.waiting.delete(id);
      this.progress.done++;
      await breathe();
      if (off()) return;
    }
    for (const { id, dir } of old) {
      try {
        const l = new ConversationLog(dir);
        anew(id);
        for (const _ of this.catching(id, l, true)) { await breathe(); if (off()) return; }
        this.stmt("UPDATE chats SET gone = 1 WHERE id = ?").run(id);
      } catch (e) { if (own(e)) throw e; this.skip(id, e); }
      this.progress.done++;
      await breathe();
      if (off()) return;
    }
    this.stmt("UPDATE chats SET prices = ? WHERE prices < ? AND n NOT IN (SELECT chat FROM used WHERE none > 0)").run(PRICES_VERSION, PRICES_VERSION);
    this.progress = null;
  }
  /** All that's in the logs now is counted (tests). */
  async done() { while (this.working) await this.working; }

  // ---- asking
  private range(a: UsageAsk) { return [Math.floor(a.from / QUARTER_HOUR), Math.ceil(a.to / QUARTER_HOUR)] as const; }
  private ready(): Database { if (!this.db) throw new Error(`what was used couldn't be added up here: ${this.lost || "it has stopped"}`); return this.db; }
  get(a: UsageAsk): UsageAnswer {
    this.ready();
    const day = dayIn(a.tz), [from, to] = this.range(a), sum = SUMS.map((k) => `SUM(u."${k}") AS "${k}"`).join(", "), days = new Map<string, { day: string } & Kind & Sums>();
    for (const r of this.stmt(`SELECT half, agent, model, src, paid, pending, ${sum} FROM used u WHERE half >= ? AND half < ? GROUP BY half, agent, model, src, paid, pending`).all(from, to) as Row[]) {
      const { half, agent, model, src, paid } = r, d = day(half), key = JSON.stringify([d, agent, model, src, paid, r.pending]), x = days.get(key) ?? { day: d, agent, model, src, paid, ...zero() };
      for (const k of SUMS) x[k] += r[k];
      days.set(key, x);
    }
    const chats = this.stmt(`SELECT c.id AS chat, c.gone AS gone, ${sum},
      SUM(CASE WHEN ${CHARGED} THEN u.usd ELSE 0 END) AS spent, SUM(CASE WHEN ${unknown} THEN u.usd ELSE 0 END) AS apart,
      SUM(CASE WHEN ${CHARGED} THEN u.none ELSE 0 END) AS paidNone, SUM(CASE WHEN ${unknown} THEN u.none ELSE 0 END) AS apartNone
      FROM used u JOIN chats c ON c.n = u.chat WHERE half >= ? AND half < ? GROUP BY c.n
      ORDER BY SUM(u.usd) DESC, SUM(u.input + u.read + u.write + u.output) DESC, c.id`).all(from, to) as
      ({ chat: string; gone: number; spent: number; apart: number; paidNone: number; apartNone: number } & Sums)[];
    const top = new Map(chats.slice(0, MAX_CHATS).map(({ chat, gone, spent, apart, paidNone, apartNone, ...s }) => {
      const row: ChatUse = { chat, ...(gone ? { gone: true } : {}), ...slim(s), ...(spent ? { spent: cents(spent) } : {}),
        ...(apart ? { apart: cents(apart) } : {}), ...(paidNone ? { paidNone } : {}), ...(apartNone ? { apartNone } : {}) };
      return [chat, row];
    }));
    if ([...days.values()].some((d) => d.src === "openrouter" && (d.none || d.missingSearches))) {
      for (const r of this.stmt(`SELECT c.id AS chat, model, ${sum} FROM used u JOIN chats c ON c.n = u.chat
        WHERE half >= ? AND half < ? AND pending = 1 GROUP BY u.chat, model`).all(from, to) as ({ chat: string; model: string } & Sums)[]) {
        const row = top.get(r.chat);
        if (row && (r.none || r.missingSearches)) (row.unpriced ??= []).push({ model: r.model, ...slim(r) });
      }
    }
    const first = (this.stmt("SELECT MIN(half) AS h FROM used").get() as { h: number | null }).h;
    return {
      days: [...days.values()].map(({ day, agent, model, src, paid, ...s }) => ({ day, agent, model, src, paid, ...slim(s) })).sort((x, y) => (x.day < y.day ? -1 : x.day > y.day ? 1 : 0)),
      chats: [...top.values()],
      more: Math.max(0, chats.length - MAX_CHATS), first: first === null ? null : first * QUARTER_HOUR, ...(this.progress ? { reading: { ...this.progress } } : {}),
      split: true, byPayment: true, ...(this.unread.size ? { unread: [...this.unread].slice(0, MAX_CHATS) } : {}),
    };
  }
  /** The same, whole: per day, conversation, agent and model, a page at a time from row `at` (for a file of it).
   *  `split`: also by the subscription's number, where one was said. */
  rows(a: UsageAsk, at: number, split = false): { rows: (DayUse & { chat: string; sub?: string })[]; next: number | null } {
    this.ready();
    const now = (this.o.now ?? Date.now)(), key = JSON.stringify([a, split]);
    // (the pages of one asking are of one moment)
    if (at === 0 || this.page?.key !== key || now - this.page.at > KEEP_MS) {
      const day = dayIn(a.tz), [from, to] = this.range(a), all = new Map<string, { day: string; chat: string; sub: string } & Kind & Sums>();
      for (const r of this.stmt("SELECT c.id AS id, u.* FROM used u JOIN chats c ON c.n = u.chat WHERE half >= ? AND half < ?").all(from, to) as (Row & { id: string })[]) {
        const { half, id: chat, agent, model, src, paid } = r, sub = split ? r.sub : "", d = day(half), k = JSON.stringify([d, chat, agent, model, src, paid, r.pending, sub]), x = all.get(k) ?? { day: d, chat, agent, model, src, paid, sub, ...zero() };
        for (const s of SUMS) x[s] += r[s];
        all.set(k, x);
      }
      this.page = { key, at: now, rows: [...all.values()].map(({ day, chat, agent, model, src, paid, sub, ...s }) => ({ day, chat, agent, model, src, paid, ...(sub ? { sub } : {}), ...slim(s) })).sort((x, y) => (`${x.day} ${x.chat} ${x.model}` < `${y.day} ${y.chat} ${y.model}` ? -1 : 1)) };
    }
    const p = this.page!, rows = p.rows.slice(at, at + PAGE_ROWS), next = at + PAGE_ROWS < p.rows.length ? at + PAGE_ROWS : null;
    p.at = now;
    if (next === null) this.page = null;
    return { rows, next };
  }
  stop() { this.stopped = true; this.close(); }
}
