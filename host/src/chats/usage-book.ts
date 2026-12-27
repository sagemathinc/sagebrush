// What the host's agents used, added up: the Usage window's numbers (usage.get, usage.rows: verbs/usage.ts), fast however
// many conversations there are.
//   - The logs (log.ts) are the only truth: each turn's record is its last turn_usage event (host/docs/agents.md). This is
//     one SQLite file (usage/usage.db, WAL) beside them, a sum per conversation, quarter hour, agent, model, where it ran and
//     how it was paid. One that's damaged, missing, or of another version is made again from the logs.
//   - Numbers and ids only: no title, no text, nothing of what was said.
//   - Each event is counted once: a conversation's sums, the last event in them (`upto`) and what the turn now running
//     has said so far (`last`; its next record replaces it) are written together. After a start what's newer in the logs
//     is added, in slices with the host's other work between them.
//   - A removed conversation's sums stay. Its log is in chats/.removed: counted from there when the file is made again.
//   - A quarter hour keeps midnight on a boundary even in zones such as Asia/Kathmandu (UTC+05:45).
//   - A cost is what the record says (what the program reported, or what it came to by the prices of its day), else by the
//     price table now (prices.ts). `none`: tokens of a model no price is known of; once there's a newer table, a
//     conversation that has any is counted again.
import { Database, type Statement } from "bun:sqlite";
import { mkdirSync, readdirSync, rmSync } from "node:fs";
import { join } from "node:path";
import { PRICES_VERSION } from "../../../web/workspace/agent-chat/prices.ts";
import { MODEL_RE } from "../../../web/workspace/agent-chat/usage.ts";
import { type Kind, SUMS as COUNTS, type Sums as Counts, type Use, usesOf, zero as noCounts } from "../../../web/workspace/agent-chat/use-sums.ts";
import { CHAT_ID_RE, ConversationLog, type LogEvent } from "./log.ts";

export const BOOK_VERSION = 3;
export const QUARTER_HOUR = 900_000;
/** the conversations given with an answer, the most used first; and the rows in a page of usage.rows */
export const MAX_CHATS = 200, PAGE_ROWS = 2000;
const REST_MS = 2, KEEP_MS = 30_000, RETRY_MS = 5000;

// The estimate is a part of the cost. Keep it through aggregation, as reported and estimated
// charges can have the same model, provider and payment method.
const SUMS = [...COUNTS, "guess"] as const;
type Sums = Counts & { guess: number };
const zero = (): Sums => ({ ...noCounts(), guess: 0 });
const money = (k: keyof Sums) => k === "usd" || k === "guess";

export type DayUse = { day: string } & Kind & Partial<Sums>;
/** `spent`: the part of its usd that was charged by the token (prices.ts isCharged), the rest being what a subscription's part
 *  would have cost; `guess`: the part of that which is an estimate */
export type ChatUse = { chat: string; gone?: true; spent?: number } & Partial<Sums>;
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
  split?: true;
};
type Row = { slot: number } & Kind & Sums;

const WORDS = ['"type":"turn_usage"', '"type":"turn_info"'];
const damaged = (e: unknown) => /^SQLITE_(CORRUPT|NOTADB|FORMAT|SCHEMA|MISMATCH|CONSTRAINT)/.test(String((e as { code?: unknown })?.code)) || /malformed|not a database|no such (table|column)/.test(String((e as Error)?.message));
/** The book's own file failed, not a conversation's log. */
const own = (e: unknown) => damaged(e) || /^SQLITE_/.test(String((e as { code?: unknown })?.code));
const cents = (x: number) => Math.round(x * 1e6) / 1e6;
/** (isCharged, as SQL) */
const KEYED = "u.src = '' AND u.paid IN ('key', 'extra')", CHARGED = `(u.src IN ('openrouter', 'own') OR ${KEYED})`;
const slim = (s: Sums): Partial<Sums> => Object.fromEntries(SUMS.filter((k) => s[k]).map((k) => [k, money(k) ? cents(s[k]) : s[k]]));
/** The day a time is in, where the person is ("2026-12-24"). Throws for a time zone there isn't. */
export function dayIn(tz: string): (slot: number) => string {
  const f = new Intl.DateTimeFormat("en-US", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit" }), had = new Map<number, string>();
  return (slot) => {
    let d = had.get(slot);
    if (!d) { const p = Object.fromEntries(f.formatToParts(slot * QUARTER_HOUR).map((x) => [x.type, x.value])); had.set(slot, (d = `${p.year}-${p.month}-${p.day}`)); }
    return d;
  };
}

type Chat = { n: number; id: string; upto: number; turn: string; last: Use[]; /** what the turn read runs on, for old records */ model: string };

export class UsageBook {
  private db: Database | null = null;
  private chats = new Map<string, Chat>();
  /** the conversations whose events are counted as they come; the others' logs are still to be read */
  private caught = new Set<string>();
  private waiting = new Set<string>();
  /** Logs that could not be read, reported until the next attempt. */
  private unread = new Set<string>();
  private progress: { done: number; total: number } | null = { done: 0, total: 0 };
  private q = new Map<string, Statement>();
  private stopped = false;
  private retry: ReturnType<typeof setTimeout> | null = null;
  private delay = RETRY_MS;
  private lost = "";
  private page: { key: string; at: number; rows: (DayUse & { chat: string })[] } | null = null;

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
          db!.run("CREATE TABLE chats (n INTEGER PRIMARY KEY, id TEXT NOT NULL UNIQUE, upto INTEGER NOT NULL, turn TEXT NOT NULL, last TEXT NOT NULL, gone INTEGER NOT NULL, prices TEXT NOT NULL)");
          db!.run(`CREATE TABLE used (slot INTEGER NOT NULL, chat INTEGER NOT NULL, agent TEXT NOT NULL, model TEXT NOT NULL, src TEXT NOT NULL, paid TEXT NOT NULL, ${SUMS.map((k) => `"${k}" ${money(k) ? "REAL" : "INTEGER"} NOT NULL`).join(", ")}, PRIMARY KEY (slot, chat, agent, model, src, paid)) WITHOUT ROWID`);
          db!.run("CREATE INDEX by_chat ON used (chat)");
          db!.run(`PRAGMA user_version = ${BOOK_VERSION}`);
        })();
      }
      const rows = db.query("SELECT n, id, upto, turn, last FROM chats").all() as { n: number; id: string; upto: number; turn: string; last: string }[];
      this.chats = new Map(rows.map((r) => [r.id, { ...r, last: JSON.parse(r.last) as Use[], model: "" }]));
      this.db = db; this.lost = "";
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
    this.retryLater();
  }
  /** The logs keep growing while the book or a log is unavailable. Catch up from disk
   *  after a short delay, backing off if the problem persists. */
  private retryLater() {
    if (this.stopped || this.retry) return;
    this.retry = setTimeout(() => {
      this.retry = null;
      this.delay = Math.min(300_000, this.delay * 2);
      if (!this.db) try { this.open(); } catch (e) { return this.trouble(e); }
      this.unread.clear();
      void this.work();
    }, this.delay);
    this.retry.unref?.();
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
    for (const e of events) {
      if (e.seq <= c.upto || e.method !== "turn.event") continue;
      const p = e.params as { turn_id?: unknown; agent?: unknown; event?: Record<string, any> }, turn = String(p.turn_id ?? ""), v = p.event;
      if (turn !== c.turn) { c.turn = turn; c.last = []; c.model = ""; }
      if (v?.type === "turn_info" && typeof v.model === "string" && MODEL_RE.test(v.model)) c.model = v.model;
      if (v?.type !== "turn_usage") continue;
      const slot = Math.floor((Number.isFinite(e.t) ? e.t : 0) / QUARTER_HOUR), next = usesOf(typeof p.agent === "string" ? p.agent.slice(0, 40) : "", v, c.model);
      // (what the turn said before is in the sums already: only the rest of it is new)
      for (const [list, by] of [[next, 1], [c.last, -1]] as const) for (const { agent, model, src, paid, ...x } of list) {
        const key = JSON.stringify([slot, agent, model, src, paid]), r = add.get(key) ?? { slot, agent, model, src, paid, ...zero() };
        for (const k of SUMS) r[k] += by * (x[k] ?? 0);
        add.set(key, r);
      }
      c.last = next;
    }
    c.upto = Math.max(c.upto, at);
    db.transaction(() => {
      if (c.n) this.stmt("UPDATE chats SET upto = ?, turn = ?, last = ?, gone = MAX(gone, ?) WHERE n = ?").run(c.upto, c.turn, JSON.stringify(c.last), gone ? 1 : 0, c.n);
      else c.n = (this.stmt("INSERT INTO chats (id, upto, turn, last, gone, prices) VALUES (?, ?, ?, ?, ?, ?) RETURNING n").get(id, c.upto, c.turn, JSON.stringify(c.last), gone ? 1 : 0, PRICES_VERSION) as { n: number }).n;
      for (const r of add.values()) this.stmt(`INSERT INTO used VALUES (?, ?, ?, ?, ?, ?, ${SUMS.map(() => "?").join(", ")}) ON CONFLICT DO UPDATE SET ${SUMS.map((k) => `"${k}" = "${k}" + excluded."${k}"`).join(", ")}`).run(r.slot, c.n, r.agent, r.model, r.src, r.paid, ...SUMS.map((k) => r[k]));
    })();
    this.chats.set(id, c);
  }
  /** What's newer in its log than in the sums, a slice at a time. */
  private *catching(id: string, l: ConversationLog, gone = false): Generator<void> {
    const upto = this.chats.get(id)?.upto ?? 0;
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
    this.retryLater();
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
    this.retryLater();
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
    // (a newer table of prices: those with a model it had none for are counted again)
    const stale = new Set((this.stmt("SELECT id FROM chats WHERE prices < ? AND n IN (SELECT chat FROM used WHERE none > 0)").all(PRICES_VERSION) as { id: string }[]).map((r) => r.id));
    // The book can reach disk ahead of the log. Mark short logs before yielding:
    // a new turn can reuse their lost event numbers while another log is read.
    for (const id of ids) {
      this.waiting.add(id);
      const l = this.o.get(id);
      if (l && l.last < (this.chats.get(id)?.upto ?? 0)) stale.add(id);
    }
    const anew = (id: string, l: ConversationLog) => {
      const c = this.chats.get(id);
      if (!c || (!stale.delete(id) && l.last >= c.upto)) return;
      this.db!.transaction(() => { this.stmt("DELETE FROM used WHERE chat = ?").run(c.n); this.stmt("UPDATE chats SET upto = 0, turn = '', last = '[]', gone = 0, prices = ? WHERE n = ?").run(PRICES_VERSION, c.n); })();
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
        anew(id, l);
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
        anew(id, l);
        for (const _ of this.catching(id, l, true)) { await breathe(); if (off()) return; }
        this.stmt("UPDATE chats SET gone = 1 WHERE id = ?").run(id);
      } catch (e) { if (own(e)) throw e; this.skip(id, e); }
      this.progress.done++;
      await breathe();
      if (off()) return;
    }
    this.stmt("UPDATE chats SET prices = ? WHERE prices < ? AND n NOT IN (SELECT chat FROM used WHERE none > 0)").run(PRICES_VERSION, PRICES_VERSION);
    this.progress = null;
    if (!this.retry) this.delay = RETRY_MS;
  }
  /** All that's in the logs now is counted (tests). */
  async done() { while (this.working) await this.working; }

  // ---- asking
  private range(a: UsageAsk) { return [Math.floor(a.from / QUARTER_HOUR), Math.ceil(a.to / QUARTER_HOUR)] as const; }
  private ready(): Database { if (!this.db) throw new Error(`what was used couldn't be added up on this host: ${this.lost || "it has stopped"}`); return this.db; }
  get(a: UsageAsk): UsageAnswer {
    this.ready();
    const day = dayIn(a.tz), [from, to] = this.range(a), sum = SUMS.map((k) => `SUM(u."${k}") AS "${k}"`).join(", "), days = new Map<string, { day: string } & Kind & Sums>();
    for (const r of this.stmt(`SELECT slot, agent, model, src, paid, ${sum} FROM used u WHERE slot >= ? AND slot < ? GROUP BY slot, agent, model, src, paid`).all(from, to) as Row[]) {
      const { slot, agent, model, src, paid } = r, d = day(slot), key = JSON.stringify([d, agent, model, src, paid]), x = days.get(key) ?? { day: d, agent, model, src, paid, ...zero() };
      for (const k of SUMS) x[k] += r[k];
      days.set(key, x);
    }
    const chats = this.stmt(`SELECT c.id AS chat, c.gone AS gone, ${sum}, SUM(CASE WHEN ${CHARGED} THEN u.usd ELSE 0 END) AS spent FROM used u JOIN chats c ON c.n = u.chat WHERE slot >= ? AND slot < ? GROUP BY c.n ORDER BY SUM(u.usd) DESC, SUM(u.input + u.read + u.write + u.output) DESC, c.id`).all(from, to) as ({ chat: string; gone: number; spent: number } & Sums)[];
    const first = (this.stmt("SELECT MIN(slot) AS h FROM used").get() as { h: number | null }).h;
    return {
      days: [...days.values()].map(({ day, agent, model, src, paid, ...s }) => ({ day, agent, model, src, paid, ...slim(s) })).sort((x, y) => (x.day < y.day ? -1 : x.day > y.day ? 1 : 0)),
      chats: chats.slice(0, MAX_CHATS).map(({ chat, gone, spent, ...s }) => ({ chat, ...(gone ? { gone: true as const } : {}), ...slim(s), ...(spent ? { spent: cents(spent) } : {}) })),
      more: Math.max(0, chats.length - MAX_CHATS), first: first === null ? null : first * QUARTER_HOUR, ...(this.progress ? { reading: { ...this.progress } } : {}),
      split: true, ...(this.unread.size ? { unread: [...this.unread].slice(0, MAX_CHATS) } : {}),
    };
  }
  /** The same, whole: per day, conversation, agent and model, a page at a time from row `at` (for a file of it). */
  rows(a: UsageAsk, at: number): { rows: (DayUse & { chat: string })[]; next: number | null } {
    this.ready();
    const now = (this.o.now ?? Date.now)(), key = JSON.stringify(a);
    // (the pages of one asking are of one moment)
    if (at === 0 || this.page?.key !== key || now - this.page.at > KEEP_MS) {
      const day = dayIn(a.tz), [from, to] = this.range(a), all = new Map<string, { day: string; chat: string } & Kind & Sums>();
      for (const r of this.stmt("SELECT c.id AS id, u.* FROM used u JOIN chats c ON c.n = u.chat WHERE slot >= ? AND slot < ?").all(from, to) as (Row & { id: string })[]) {
        const { slot, id: chat, agent, model, src, paid } = r, d = day(slot), k = JSON.stringify([d, chat, agent, model, src, paid]), x = all.get(k) ?? { day: d, chat, agent, model, src, paid, ...zero() };
        for (const s of SUMS) x[s] += r[s];
        all.set(k, x);
      }
      this.page = { key, at: now, rows: [...all.values()].map(({ day, chat, agent, model, src, paid, ...s }) => ({ day, chat, agent, model, src, paid, ...slim(s) })).sort((x, y) => (`${x.day} ${x.chat} ${x.model}` < `${y.day} ${y.chat} ${y.model}` ? -1 : 1)) };
    }
    const p = this.page!, rows = p.rows.slice(at, at + PAGE_ROWS), next = at + PAGE_ROWS < p.rows.length ? at + PAGE_ROWS : null;
    p.at = now;
    if (next === null) this.page = null;
    return { rows, next };
  }
  stop() { this.stopped = true; if (this.retry) clearTimeout(this.retry); this.close(); }
}
