// FundLedger: one Durable Object per fund, the only writer of that fund's ledger rows in D1 (class GPU budget design
// r5 §3 and §4, with r6 §D).  It holds no money and calls no provider, Stripe or LMS: callers (the provisioner, the
// instructor page, an admin action) bring already-authenticated requests, and this decides whether the money
// allows them.
//
// Every operation runs one at a time (a queue in this object), reads what it needs, checks it and answers with a
// specific refusal, then commits as ONE D1 batch.  Each batch repeats its preconditions as fence statements
// (migrations/0001_fund_ledger.sql), so a batch whose reads went stale (a second instance of this object, or a
// precondition that changed between the read and the commit) aborts whole, and nothing is half-written.
//
// The invariants (r5 §3.3), each enforced by a fence and, where the schema can, by a CHECK as well:
//   per allowance: spent + reserved <= ceiling, when money is added (a lowered ceiling applies to the next addition);
//   per fund: spent + reserved <= ceiling;
//   a group's week: at most seat_ceiling members with a funded allowance, and their ceilings sum to at most weekly_max;
//   a member: at most one reservation that may still bill (active or uncertain) per fund.
// Generations: the fund's (the kill switch bumps it), the allowance's (a revocation bumps it); a renewal must name
// both as they were when its reservation was made.

import { DurableObject } from "cloudflare:workers";

export interface D1Result<T = unknown> { results: T[]; meta: { changes: number } }
export interface D1Prepared { bind(...v: unknown[]): D1Prepared; first<T = Record<string, unknown>>(): Promise<T | null>; all<T = Record<string, unknown>>(): Promise<D1Result<T>>; run(): Promise<D1Result> }
export interface D1 { prepare(sql: string): D1Prepared; batch(stmts: D1Prepared[]): Promise<D1Result[]> }
export interface FundEnv { FUND_DB: D1 }

/** The largest amount anywhere in the ledger, in minor units (the schema's fund ceiling bound). */
export const AMOUNT_MAX = 1_000_000_000_000;
/**
 * The most a fund's lifetime settled charges, its lifetime credits, or its lifetime platform overruns may each sum to,
 * in minor units: so every total the ledger reads, and every difference of two, is an exact integer in a JS number.
 * A write that would pass it is refused, and a month close that reads a total past it refuses rather than round.
 * Every other reader that sums these in JS (reports, the admin views, invoices) is exact only because of this bound:
 * a total over more than one fund's rows can pass it, and must be read as text and summed in BigInt.
 */
export const LIFETIME_MAX = Number.MAX_SAFE_INTEGER;
/** An idle stop's one save window may extend a reservation by at most this much (r6 §C.7: a constant, not a setting). */
export const SAVE_WINDOW_MAX_MS = 5 * 60_000;
/** At most this many overrides in one change of a group's amounts. */
export const OVERRIDES_MAX = 1000;

export type Fail = { ok: false; code: string };
export type Ok<T = object> = { ok: true } & T;
type Stmt = { sql: string; params: unknown[] };

const isId = (s: unknown, max: number): s is string => typeof s === "string" && s.length >= 1 && s.length <= max;
const isAmount = (n: unknown): n is number => typeof n === "number" && Number.isSafeInteger(n) && n >= 0 && n <= AMOUNT_MAX;
const isTime = (n: unknown): n is number => typeof n === "number" && Number.isSafeInteger(n) && n >= 0;
const fail = (code: string): Fail => ({ ok: false, code });
const testMode = (): boolean => (globalThis as { __SAGEBRUSH_FUND_TEST__?: boolean }).__SAGEBRUSH_FUND_TEST__ === true;

/**
 * A precondition the batch re-checks: its row in `fence` aborts the batch when `cond` is false, and also when it is
 * NULL (a subquery that found no row), so a missing row never passes a fence.
 */
export const fence = (cond: string, ...params: unknown[]): Stmt => ({ sql: `INSERT INTO fence (x) SELECT 1 WHERE NOT coalesce((${cond}), 0)`, params });
const st = (sql: string, ...params: unknown[]): Stmt => ({ sql, params });

/** A fund's three lifetime totals, as SQL integer expressions (each a subquery on ?1, the fund). */
const LIFETIME_SUMS = [
  "(SELECT coalesce(sum(charged), 0) FROM segment WHERE fund_id = ?1)",
  "(SELECT coalesce(sum(amount), 0) FROM credit WHERE fund_id = ?1)",
  "(SELECT coalesce(sum(amount), 0) FROM platform_overrun WHERE fund_id = ?1)",
];
/** Re-checked in the batch, after its writes: every lifetime total still within LIFETIME_MAX. */
const lifetimeFence = (fundId: string): Stmt => fence(LIFETIME_SUMS.map((x) => `${x} <= ${LIFETIME_MAX}`).join(" AND "), fundId);

/**
 * The group invariant for one week, on the rows as written: at most seat_ceiling funded allowances, their ceilings
 * summing to at most weekly_max, and what they hold and have spent within weekly_max too.
 */
const groupWeekFence = (fundId: string, groupId: string, week: string): Stmt =>
  fence(
    `(SELECT count(*) FROM allowance WHERE fund_id = ?1 AND group_id = ?2 AND week = ?3 AND ceiling > 0) <= (SELECT seat_ceiling FROM fund_group WHERE fund_id = ?1 AND group_id = ?2)
     AND (SELECT coalesce(sum(ceiling), 0) FROM allowance WHERE fund_id = ?1 AND group_id = ?2 AND week = ?3 AND ceiling > 0) <= (SELECT weekly_max FROM fund_group WHERE fund_id = ?1 AND group_id = ?2)
     AND (SELECT coalesce(sum(spent + reserved), 0) FROM allowance WHERE fund_id = ?1 AND group_id = ?2 AND week = ?3) <= (SELECT weekly_max FROM fund_group WHERE fund_id = ?1 AND group_id = ?2)`,
    fundId, groupId, week,
  );

/** The ISO week ("2026-W48") of an instant, in a time zone. */
export function weekOf(ms: number, tz: string): string {
  const parts = new Intl.DateTimeFormat("en-CA", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(new Date(ms));
  const get = (t: string) => Number(parts.find((p) => p.type === t)!.value);
  const d = new Date(Date.UTC(get("year"), get("month") - 1, get("day")));
  // the week's Thursday decides its ISO year, and its day of that year its number
  d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7) + 3);
  const year = d.getUTCFullYear();
  const week = 1 + Math.floor((d.getTime() - Date.UTC(year, 0, 1)) / 86_400_000 / 7);
  return `${year}-W${String(week).padStart(2, "0")}`;
}
/** The calendar month ("2026-11") of an instant, in UTC: settlement and closing are by UTC month. */
export const monthOf = (ms: number): string => new Date(ms).toISOString().slice(0, 7);
const validTz = (tz: unknown): tz is string => {
  if (!isId(tz, 64)) return false;
  try {
    new Intl.DateTimeFormat("en-CA", { timeZone: tz });
    return true;
  } catch {
    return false;
  }
};

interface FundRow { fund_id: string; ceiling: number; starts_at: number; ends_at: number; per_member_weekly_max: number; spent: number; reserved: number; generation: number; enabled: number }
interface GroupRow { group_id: string; manager: string; weekly_max: number; seat_ceiling: number; tz: string; default_amount: number; version: number }
interface AllowanceRow { ceiling: number; spent: number; reserved: number; generation: number }
interface ResRow { res_id: string; group_id: string; account: string; week: string; resource_id: string; resource_gen: number; held: number; authorized_until: number; fund_gen: number; allowance_gen: number; renewals: number; save_window: number; state: string }

export class FundLedger extends DurableObject {
  private db: D1;
  private queue: Promise<unknown> = Promise.resolve();
  private clockOffset = 0;

  constructor(ctx: DurableObjectState, env: FundEnv) {
    super(ctx, env as never);
    this.db = env.FUND_DB;
  }

  private now(): number {
    return Date.now() + this.clockOffset;
  }

  /** (tests only) move this object's clock */
  testClock(offsetMs: number): boolean {
    if (!testMode() || !Number.isSafeInteger(offsetMs)) return false;
    this.clockOffset = offsetMs;
    return true;
  }

  private armed = new Set<string>();
  private parked = new Map<string, () => void>();

  /** (tests only) park the next operation that reaches this point, after its reads and before its commit */
  testGate(name: string): boolean {
    if (!testMode() || typeof name !== "string") return false;
    this.armed.add(name);
    return true;
  }
  /** (tests only) whether an operation is parked at the point, and let it go on */
  testParked(name: string): boolean {
    return testMode() && this.parked.has(name);
  }
  testRelease(name: string): boolean {
    if (!testMode()) return false;
    this.armed.delete(name);
    const go = this.parked.get(name);
    this.parked.delete(name);
    go?.();
    return !!go;
  }
  private async hold(name: string): Promise<void> {
    if (!testMode() || !this.armed.delete(name)) return;
    await new Promise<void>((go) => this.parked.set(name, go));
  }

  /** One operation at a time, in arrival order. */
  private serial<T>(f: () => Promise<T>): Promise<T> {
    const run = this.queue.then(f, f);
    this.queue = run.catch(() => undefined);
    return run;
  }

  /** This object serves exactly one fund: the first it was called for. */
  private async bound(fundId: string): Promise<boolean> {
    const mine = await this.ctx.storage.get<string>("fund_id");
    if (mine === undefined) {
      await this.ctx.storage.put("fund_id", fundId);
      return true;
    }
    return mine === fundId;
  }

  /** Runs a batch; a fence (or any constraint) failing aborts all of it. */
  private async commit(stmts: Stmt[]): Promise<Ok | Fail> {
    try {
      await this.db.batch(stmts.map((s) => this.db.prepare(s.sql).bind(...s.params)));
      return { ok: true };
    } catch (e) {
      const msg = String((e as Error)?.message ?? e);
      if (msg.includes("fund_fence")) return fail("fenced");
      if (/UNIQUE constraint|PRIMARY KEY/i.test(msg)) return fail("duplicate");
      if (/CHECK constraint/i.test(msg)) return fail("constraint");
      throw e;
    }
  }

  /** Whether adding these amounts (charged, credited, overrun) would take a lifetime total past LIFETIME_MAX, read exactly. */
  private async pastLifetime(fundId: string, add: [number, number, number]): Promise<boolean> {
    const row = await this.db.prepare(`SELECT ${LIFETIME_SUMS.map((x, i) => `CAST(${x} AS TEXT) AS t${i}`).join(", ")}`).bind(fundId).first<{ t0: string; t1: string; t2: string }>();
    return [row!.t0, row!.t1, row!.t2].some((t, i) => BigInt(t) + BigInt(add[i]) > BigInt(LIFETIME_MAX));
  }

  private fundRow(fundId: string): Promise<FundRow | null> {
    return this.db.prepare("SELECT fund_id, ceiling, starts_at, ends_at, per_member_weekly_max, spent, reserved, generation, enabled FROM fund WHERE fund_id = ?").bind(fundId).first<FundRow>();
  }
  private groupRow(fundId: string, groupId: string): Promise<GroupRow | null> {
    return this.db.prepare("SELECT group_id, manager, weekly_max, seat_ceiling, tz, default_amount, version FROM fund_group WHERE fund_id = ? AND group_id = ?").bind(fundId, groupId).first<GroupRow>();
  }
  private allowanceRow(fundId: string, groupId: string, account: string, week: string): Promise<AllowanceRow | null> {
    return this.db.prepare("SELECT ceiling, spent, reserved, generation FROM allowance WHERE fund_id = ? AND group_id = ? AND account = ? AND week = ?").bind(fundId, groupId, account, week).first<AllowanceRow>();
  }
  private resRow(fundId: string, resId: string): Promise<ResRow | null> {
    return this.db.prepare("SELECT res_id, group_id, account, week, resource_id, resource_gen, held, authorized_until, fund_gen, allowance_gen, renewals, save_window, state FROM reservation WHERE fund_id = ? AND res_id = ?").bind(fundId, resId).first<ResRow>();
  }
  /** The member's amount in the group: their override, else the group's. */
  private async amountOf(fundId: string, g: GroupRow, account: string): Promise<number> {
    const o = await this.db.prepare("SELECT amount FROM member_amount WHERE fund_id = ? AND group_id = ? AND account = ?").bind(fundId, g.group_id, account).first<{ amount: number }>();
    return o ? o.amount : g.default_amount;
  }

  // ---- admin (our admin, under I3's admin proof, outside this object)

  /** A new fund.  Its caps are fixed here; the institution customer and invoicing are the BillingCustomer queue's. */
  createFund(a: { fund_id: string; currency: string; ceiling: number; starts_at: number; ends_at: number; per_member_weekly_max: number; markup_bp: number }): Promise<Ok | Fail> {
    return this.serial(async () => {
      if (!isId(a?.fund_id, 64) || !(await this.bound(a.fund_id))) return fail("wrong_fund");
      if (a.currency !== "GBP" && a.currency !== "EUR") return fail("currency");
      if (!isAmount(a.ceiling) || !isAmount(a.per_member_weekly_max) || a.per_member_weekly_max > a.ceiling) return fail("amount");
      if (!isTime(a.starts_at) || !isTime(a.ends_at) || a.ends_at <= a.starts_at) return fail("validity");
      if (!Number.isSafeInteger(a.markup_bp) || a.markup_bp < 0 || a.markup_bp > 100_000) return fail("markup");
      const r = await this.commit([st("INSERT INTO fund (fund_id, currency, ceiling, starts_at, ends_at, per_member_weekly_max, markup_bp, created) VALUES (?, ?, ?, ?, ?, ?, ?, ?)", a.fund_id, a.currency, a.ceiling, a.starts_at, a.ends_at, a.per_member_weekly_max, a.markup_bp, this.now())]);
      return r.ok ? r : fail(r.code === "duplicate" ? "exists" : r.code);
    });
  }

  /** A group the fund may fund, with its caps (new, or revised: its amounts and their version are kept). */
  setGroup(a: { fund_id: string; group_id: string; manager: string; weekly_max: number; seat_ceiling: number; tz: string }, opts: { skipPrecheck?: boolean } = {}): Promise<Ok | Fail> {
    return this.serial(async () => {
      if (!isId(a?.fund_id, 64) || !(await this.bound(a.fund_id))) return fail("wrong_fund");
      const f = await this.fundRow(a.fund_id);
      if (!f) return fail("no_fund");
      if (!isId(a.group_id, 128) || !isId(a.manager, 128)) return fail("id");
      if (!isAmount(a.weekly_max) || a.weekly_max > f.ceiling) return fail("amount");
      if (!Number.isSafeInteger(a.seat_ceiling) || a.seat_ceiling < 0 || a.seat_ceiling > 10_000) return fail("seats");
      if (!validTz(a.tz)) return fail("tz");
      // (revised caps can't fall below this week's allowances as they stand)
      const week = weekOf(this.now(), a.tz);
      const cur = await this.db.prepare("SELECT count(CASE WHEN ceiling > 0 THEN 1 END) AS n, coalesce(sum(CASE WHEN ceiling > 0 THEN ceiling END), 0) AS c, coalesce(sum(spent + reserved), 0) AS used FROM allowance WHERE fund_id = ? AND group_id = ? AND week = ?").bind(a.fund_id, a.group_id, week).first<{ n: number; c: number; used: number }>();
      const skip = testMode() && opts.skipPrecheck === true;
      if (!skip && (cur!.n > a.seat_ceiling || cur!.c > a.weekly_max || cur!.used > a.weekly_max)) return fail("group_cap_below_allocated");
      // (the manager is never a member: not someone funded in the group, nor holding a reservation of it)
      const MEMBER = `EXISTS (SELECT 1 FROM member_amount WHERE fund_id = ?1 AND group_id = ?2 AND account = ?3 AND amount > 0)
        OR EXISTS (SELECT 1 FROM allowance WHERE fund_id = ?1 AND group_id = ?2 AND account = ?3 AND week >= ?4 AND ceiling > 0)
        OR EXISTS (SELECT 1 FROM reservation WHERE fund_id = ?1 AND group_id = ?2 AND account = ?3 AND state IN ('active', 'uncertain'))`;
      if (!skip && (await this.db.prepare(`SELECT ${MEMBER} AS m`).bind(a.fund_id, a.group_id, a.manager, week).first<{ m: number }>())!.m) return fail("manager_is_member");
      return this.commit([
        st(
          "INSERT INTO fund_group (fund_id, group_id, manager, weekly_max, seat_ceiling, tz) VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT (fund_id, group_id) DO UPDATE SET manager = excluded.manager, weekly_max = excluded.weekly_max, seat_ceiling = excluded.seat_ceiling, tz = excluded.tz, version = version + 1",
          a.fund_id, a.group_id, a.manager, a.weekly_max, a.seat_ceiling, a.tz,
        ),
        groupWeekFence(a.fund_id, a.group_id, week),
        fence(`NOT (${MEMBER})`, a.fund_id, a.group_id, a.manager, week),
      ]);
    });
  }

  /** The kill switch: one batch, the generation bumped and the fund disabled.  Settlement, release and closing go on. */
  kill(a: { fund_id: string }): Promise<Ok<{ generation: number }> | Fail> {
    return this.serial(async () => {
      if (!isId(a?.fund_id, 64) || !(await this.bound(a.fund_id))) return fail("wrong_fund");
      const f = await this.fundRow(a.fund_id);
      if (!f) return fail("no_fund");
      const r = await this.commit([st("UPDATE fund SET generation = generation + 1, enabled = 0 WHERE fund_id = ? AND generation = ?", a.fund_id, f.generation), fence("(SELECT generation FROM fund WHERE fund_id = ?) = ?", a.fund_id, f.generation + 1)]);
      return r.ok ? { ok: true, generation: f.generation + 1 } : r;
    });
  }

  // ---- the manager (an instructor, through the LTI tool's page; authenticated there)

  /**
   * The group's weekly amount and per-member overrides, named by the version the manager saw.  Each amount is at
   * most the fund's per-member maximum; the manager can't be a member; and with overcommit off, a full group at these
   * amounts fits the group's weekly maximum.  The current week's allowances take the new ceilings at once; a lower
   * one applies to the next money added (a running reservation isn't clawed back).
   */
  setAmounts(a: { fund_id: string; group_id: string; actor: string; version: number; default_amount?: number; overrides?: [string, number][] }, opts: { skipPrecheck?: boolean } = {}): Promise<Ok<{ version: number }> | Fail> {
    return this.serial(async () => {
      if (!isId(a?.fund_id, 64) || !(await this.bound(a.fund_id))) return fail("wrong_fund");
      const f = await this.fundRow(a.fund_id);
      const g = f && (await this.groupRow(a.fund_id, a.group_id));
      if (!f || !g) return fail("no_group");
      const overrides = a.overrides ?? [];
      if (!Array.isArray(overrides) || overrides.length > OVERRIDES_MAX) return fail("overrides");
      // (only an absent field keeps the current amount: null, which JSON makes of NaN and Infinity, is refused)
      const def = a.default_amount === undefined ? g.default_amount : a.default_amount;
      if (!isAmount(def) || overrides.some((o) => !Array.isArray(o) || o.length !== 2 || !isId(o[0], 128) || !isAmount(o[1]))) return fail("amount");
      if (new Set(overrides.map((o) => o[0])).size !== overrides.length) return fail("overrides");
      const skip = testMode() && opts.skipPrecheck === true;
      if (!skip) {
        if (a.actor !== g.manager) return fail("not_manager");
        if (a.version !== g.version) return fail("stale_version");
        if (def > f.per_member_weekly_max || overrides.some((o) => o[1] > f.per_member_weekly_max)) return fail("over_member_max");
        if (overrides.some((o) => o[0] === g.manager)) return fail("manager_not_member");
      }
      // the full group at these amounts: every funded override, and the default for every other seat (a zero override
      // funds no one and fills no seat: another member can take that seat at the default)
      const merged = new Map((await this.db.prepare("SELECT account, amount FROM member_amount WHERE fund_id = ? AND group_id = ?").bind(a.fund_id, a.group_id).all<{ account: string; amount: number }>()).results.map((r) => [r.account, r.amount]));
      for (const [acct, amt] of overrides) merged.set(acct, amt);
      const funded = [...merged.values()].filter((v) => v > 0);
      const total = funded.reduce((s, v) => s + v, 0) + def * Math.max(0, g.seat_ceiling - funded.length);
      // and this week's allowances as they will be written: each takes its override, else the new default
      const week = weekOf(this.now(), g.tz);
      const current = (await this.db.prepare("SELECT account FROM allowance WHERE fund_id = ? AND group_id = ? AND week = ?").bind(a.fund_id, a.group_id, week).all<{ account: string }>()).results.map((r) => (merged.has(r.account) ? merged.get(r.account)! : def)).filter((v) => v > 0);
      if (!skip) {
        if (funded.length > g.seat_ceiling || current.length > g.seat_ceiling) return fail("over_seats");
        if (total > g.weekly_max || current.reduce((s, v) => s + v, 0) > g.weekly_max) return fail("overcommit");
      }
      const stmts: Stmt[] = [
        // the batch's own checks: the version, the manager, the per-member maximum, and the overcommit sum, recomputed in SQL
        fence("(SELECT version FROM fund_group WHERE fund_id = ? AND group_id = ?) = ?", a.fund_id, a.group_id, a.version),
        fence("(SELECT manager FROM fund_group WHERE fund_id = ? AND group_id = ?) = ?", a.fund_id, a.group_id, a.actor),
        fence("? <= (SELECT per_member_weekly_max FROM fund WHERE fund_id = ?)", def, a.fund_id),
        st("UPDATE fund_group SET default_amount = ?, version = version + 1 WHERE fund_id = ? AND group_id = ?", def, a.fund_id, a.group_id),
      ];
      for (const [acct, amt] of overrides)
        stmts.push(
          fence("? <> (SELECT manager FROM fund_group WHERE fund_id = ? AND group_id = ?)", acct, a.fund_id, a.group_id),
          fence("? <= (SELECT per_member_weekly_max FROM fund WHERE fund_id = ?)", amt, a.fund_id),
          st("INSERT INTO member_amount (fund_id, group_id, account, amount) VALUES (?, ?, ?, ?) ON CONFLICT (fund_id, group_id, account) DO UPDATE SET amount = excluded.amount", a.fund_id, a.group_id, acct, amt),
        );
      stmts.push(
        fence(
          `(SELECT count(*) FROM member_amount WHERE fund_id = ?1 AND group_id = ?2 AND amount > 0) <= (SELECT seat_ceiling FROM fund_group WHERE fund_id = ?1 AND group_id = ?2)
           AND (SELECT coalesce(sum(amount), 0) FROM member_amount WHERE fund_id = ?1 AND group_id = ?2 AND amount > 0)
             + (SELECT default_amount * max(0, seat_ceiling - (SELECT count(*) FROM member_amount WHERE fund_id = ?1 AND group_id = ?2 AND amount > 0)) FROM fund_group WHERE fund_id = ?1 AND group_id = ?2)
             <= (SELECT weekly_max FROM fund_group WHERE fund_id = ?1 AND group_id = ?2)`,
          a.fund_id, a.group_id,
        ),
        st(
          "UPDATE allowance SET ceiling = coalesce((SELECT m.amount FROM member_amount m WHERE m.fund_id = allowance.fund_id AND m.group_id = allowance.group_id AND m.account = allowance.account), ?) WHERE fund_id = ? AND group_id = ? AND week = ?",
          def, a.fund_id, a.group_id, week,
        ),
        // what was actually written: this week's funded allowances within the group's seats and weekly maximum
        groupWeekFence(a.fund_id, a.group_id, week),
      );
      const r = await this.commit(stmts);
      return r.ok ? { ok: true, version: a.version + 1 } : r;
    });
  }

  /** A member removed (from the roster, or by the manager): their amount is 0 and their allowances' generation moves, so no renewal of theirs passes. */
  revokeMember(a: { fund_id: string; group_id: string; account: string }): Promise<Ok | Fail> {
    return this.serial(async () => {
      if (!isId(a?.fund_id, 64) || !(await this.bound(a.fund_id))) return fail("wrong_fund");
      const g = await this.groupRow(a.fund_id, a.group_id);
      if (!g) return fail("no_group");
      if (!isId(a.account, 128)) return fail("id");
      return this.commit([
        st("INSERT INTO member_amount (fund_id, group_id, account, amount) VALUES (?, ?, ?, 0) ON CONFLICT (fund_id, group_id, account) DO UPDATE SET amount = 0", a.fund_id, a.group_id, a.account),
        st("UPDATE allowance SET generation = generation + 1, ceiling = 0 WHERE fund_id = ? AND group_id = ? AND account = ? AND week >= ?", a.fund_id, a.group_id, a.account, weekOf(this.now(), g.tz)),
      ]);
    });
  }

  // ---- the provisioner (for a member's own start, renewal and stop; the member is the session's, never a request field)

  /**
   * Money held before any provider call: the boot, the first interval and the stop margin, priced by the caller from
   * the quote.  Refused unless the fund is live, the member's allowance for this week and the fund both have room,
   * the group has a seat for a new member this week, and the member has no other reservation that may still bill.
   */
  reserve(
    a: { fund_id: string; group_id: string; account: string; resource_id: string; resource_gen: number; amount: number; until: number },
    opts: { skipPrecheck?: boolean } = {},
  ): Promise<Ok<{ res_id: string; week: string; fund_gen: number; allowance_gen: number }> | Fail> {
    return this.serial(async () => {
      if (!isId(a?.fund_id, 64) || !(await this.bound(a.fund_id))) return fail("wrong_fund");
      const f = await this.fundRow(a.fund_id);
      const g = f && (await this.groupRow(a.fund_id, a.group_id));
      if (!f || !g) return fail("no_group");
      if (!isId(a.account, 128) || !isId(a.resource_id, 128) || !Number.isSafeInteger(a.resource_gen) || a.resource_gen < 1) return fail("id");
      if (!isAmount(a.amount) || a.amount === 0 || !isTime(a.until)) return fail("amount");
      const now = this.now();
      const week = weekOf(now, g.tz);
      const ceiling = await this.amountOf(a.fund_id, g, a.account);
      let al = await this.allowanceRow(a.fund_id, a.group_id, a.account, week);
      const skip = testMode() && opts.skipPrecheck === true;
      if (!skip) {
        if (a.account === g.manager) return fail("manager_not_member");
        if (!f.enabled) return fail("fund_disabled");
        if (now < f.starts_at || now >= f.ends_at) return fail("fund_not_live");
        if (a.until <= now || a.until > f.ends_at) return fail("until");
        const live = await this.db.prepare("SELECT count(*) AS n FROM reservation WHERE fund_id = ? AND account = ? AND state IN ('active', 'uncertain')").bind(a.fund_id, a.account).first<{ n: number }>();
        if (live!.n > 0) return fail("busy");
        if (!al) {
          if (ceiling === 0) return fail("no_allowance");
          const wk = await this.db.prepare("SELECT count(*) AS n, coalesce(sum(ceiling), 0) AS total FROM allowance WHERE fund_id = ? AND group_id = ? AND week = ? AND ceiling > 0").bind(a.fund_id, a.group_id, week).first<{ n: number; total: number }>();
          if (wk!.n >= g.seat_ceiling) return fail("over_seats");
          if (wk!.total + ceiling > g.weekly_max) return fail("group_weekly_max");
        }
        const used = await this.db.prepare("SELECT coalesce(sum(spent + reserved), 0) AS u FROM allowance WHERE fund_id = ? AND group_id = ? AND week = ?").bind(a.fund_id, a.group_id, week).first<{ u: number }>();
        if (used!.u + a.amount > g.weekly_max) return fail("group_weekly_max");
        const cur = al ?? { ceiling, spent: 0, reserved: 0, generation: 1 };
        if (cur.spent + cur.reserved + a.amount > cur.ceiling) return fail("allowance_ceiling");
        if (f.spent + f.reserved + a.amount > f.ceiling) return fail("fund_ceiling");
      }
      const resId = crypto.randomUUID();
      const stmts: Stmt[] = [];
      if (!al) {
        stmts.push(
          // (a new member's week: its seat and weekly room are fenced below, on the group's week as written)
          st("INSERT INTO allowance (fund_id, group_id, account, week, ceiling) VALUES (?, ?, ?, ?, ?)", a.fund_id, a.group_id, a.account, week, ceiling),
        );
        al = { ceiling, spent: 0, reserved: 0, generation: 1 };
      }
      stmts.push(
        fence("(SELECT manager FROM fund_group WHERE fund_id = ? AND group_id = ?) <> ?", a.fund_id, a.group_id, a.account),
        fence("(SELECT enabled = 1 AND generation = ?2 AND ?3 >= starts_at AND ?3 < ends_at AND ?4 > ?3 AND ?4 <= ends_at AND spent + reserved + ?5 <= ceiling FROM fund WHERE fund_id = ?1)", a.fund_id, f.generation, now, a.until, a.amount),
        fence("(SELECT generation = ?5 AND spent + reserved + ?6 <= ceiling FROM allowance WHERE fund_id = ?1 AND group_id = ?2 AND account = ?3 AND week = ?4)", a.fund_id, a.group_id, a.account, week, al.generation, a.amount),
        fence("(SELECT count(*) FROM reservation WHERE fund_id = ? AND account = ? AND state IN ('active', 'uncertain')) = 0", a.fund_id, a.account),
        st("UPDATE fund SET reserved = reserved + ? WHERE fund_id = ?", a.amount, a.fund_id),
        st("UPDATE allowance SET reserved = reserved + ? WHERE fund_id = ? AND group_id = ? AND account = ? AND week = ?", a.amount, a.fund_id, a.group_id, a.account, week),
        groupWeekFence(a.fund_id, a.group_id, week),
        st(
          "INSERT INTO reservation (res_id, fund_id, group_id, account, week, resource_id, resource_gen, held, authorized_until, fund_gen, allowance_gen, state, created) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'active', ?)",
          resId, a.fund_id, a.group_id, a.account, week, a.resource_id, a.resource_gen, a.amount, a.until, f.generation, al.generation, now,
        ),
      );
      const r = await this.commit(stmts);
      return r.ok ? { ok: true, res_id: resId, week, fund_gen: f.generation, allowance_gen: al.generation } : r;
    });
  }

  /**
   * The next interval, held before it starts: only for an active reservation, as its next renewal (`seq`), under
   * the generations it was made with, in the same week, within the fund's end, and with room in the allowance and
   * the fund.  A new week ends the reservation: the caller reserves on the new week's allowance.
   */
  renew(a: { fund_id: string; res_id: string; seq: number; amount: number; until: number }, opts: { skipPrecheck?: boolean } = {}): Promise<Ok<{ authorized_until: number }> | Fail> {
    return this.serial(() => this.extend(a, "renew", opts));
  }

  /**
   * The idle stop's one save window (r6 §C.7, §D.3): at most once per RUN, the run being the resource and its
   * generation (a new week's reservation for the same run can't take a second), and only from active.  It ends the
   * reservation: running, then saving, then deleting, with no way back to running.  It extends `authorized_until`
   * by at most SAVE_WINDOW_MAX_MS, never past the fund's end, with room in the allowance and the fund.
   */
  saveWindow(a: { fund_id: string; res_id: string; amount: number; until: number }, opts: { skipPrecheck?: boolean } = {}): Promise<Ok<{ authorized_until: number }> | Fail> {
    return this.serial(() => this.extend({ ...a, seq: 0 }, "save", opts));
  }

  /** Whether a month (or a later one) is closed: a closed month takes no new segment or credit. */
  private async monthClosed(fundId: string, month: string): Promise<boolean> {
    return !!(await this.db.prepare("SELECT 1 FROM month_close WHERE fund_id = ? AND month >= ?").bind(fundId, month).first());
  }

  /** Whether the run (resource and generation) has had its save window, under any reservation. */
  private async saveTaken(fundId: string, res: ResRow): Promise<boolean> {
    return !!(await this.db.prepare("SELECT 1 FROM reservation WHERE fund_id = ? AND resource_id = ? AND resource_gen = ? AND save_window = 1").bind(fundId, res.resource_id, res.resource_gen).first());
  }

  private async extend(a: { fund_id: string; res_id: string; seq: number; amount: number; until: number }, kind: "renew" | "save", opts: { skipPrecheck?: boolean }): Promise<Ok<{ authorized_until: number }> | Fail> {
    if (!isId(a?.fund_id, 64) || !(await this.bound(a.fund_id))) return fail("wrong_fund");
    if (!isId(a.res_id, 64)) return fail("id");
    if (!isAmount(a.amount) || a.amount === 0 || !isTime(a.until)) return fail("amount");
    if (kind === "renew" && !Number.isSafeInteger(a.seq)) return fail("seq");
    const f = await this.fundRow(a.fund_id);
    const res = f && (await this.resRow(a.fund_id, a.res_id));
    if (!f || !res) return fail("no_reservation");
    const g = (await this.groupRow(a.fund_id, res.group_id))!;
    const now = this.now();
    const skip = testMode() && opts.skipPrecheck === true;
    if (!skip) {
      if (kind === "save" && (await this.saveTaken(a.fund_id, res))) return fail("save_window_used");
      if (res.state !== "active") return fail("not_active");
      if (res.account === g.manager) return fail("manager_not_member");
      if (kind === "renew" && a.seq !== res.renewals + 1) return fail("stale_renewal");
      if (!f.enabled) return fail("fund_disabled");
      if (res.fund_gen !== f.generation) return fail("stale_generation");
      const al = (await this.allowanceRow(a.fund_id, res.group_id, res.account, res.week))!;
      if (res.allowance_gen !== al.generation) return fail("stale_generation");
      if (weekOf(now, g.tz) !== res.week) {
        // (a new week: this reservation renews no more; it keeps its money until settled and released)
        await this.commit([st("UPDATE reservation SET state = 'ended' WHERE res_id = ? AND state = 'active'", a.res_id)]);
        return fail("week_ended");
      }
      if (now >= f.ends_at || a.until > f.ends_at) return fail("past_fund_end");
      if (a.until <= res.authorized_until) return fail("until");
      if (kind === "save" && a.until > res.authorized_until + SAVE_WINDOW_MAX_MS) return fail("save_window_too_long");
      if (al.spent + al.reserved + a.amount > al.ceiling) return fail("allowance_ceiling");
      const used = await this.db.prepare("SELECT coalesce(sum(spent + reserved), 0) AS u FROM allowance WHERE fund_id = ? AND group_id = ? AND week = ?").bind(a.fund_id, res.group_id, res.week).first<{ u: number }>();
      if (used!.u + a.amount > g.weekly_max) return fail("group_weekly_max");
      if (f.spent + f.reserved + a.amount > f.ceiling) return fail("fund_ceiling");
    }
    const r = await this.commit([
      fence(
        `(SELECT state = 'active' AND fund_gen = (SELECT generation FROM fund WHERE fund_id = ?1) AND allowance_gen = (SELECT generation FROM allowance WHERE fund_id = ?1 AND group_id = reservation.group_id AND account = reservation.account AND week = reservation.week)
           AND ?3 > authorized_until AND (?4 = 'renew' AND renewals = ?5 - 1 OR ?4 = 'save' AND ?3 <= authorized_until + ?6)
         FROM reservation WHERE fund_id = ?1 AND res_id = ?2)`,
        a.fund_id, a.res_id, a.until, kind, a.seq, SAVE_WINDOW_MAX_MS,
      ),
      fence("(SELECT enabled = 1 AND ?2 < ends_at AND ?3 <= ends_at AND spent + reserved + ?4 <= ceiling FROM fund WHERE fund_id = ?1)", a.fund_id, now, a.until, a.amount),
      fence("(SELECT spent + reserved + ?5 <= ceiling FROM allowance WHERE fund_id = ?1 AND group_id = ?2 AND account = ?3 AND week = ?4)", a.fund_id, res.group_id, res.account, res.week, a.amount),
      fence("? = ?", weekOf(now, g.tz), res.week),
      fence("(SELECT manager FROM fund_group WHERE fund_id = ? AND group_id = ?) <> ?", a.fund_id, res.group_id, res.account),
      // (a save window: none yet for this run, under any of its reservations)
      fence("?1 <> 'save' OR NOT EXISTS (SELECT 1 FROM reservation WHERE fund_id = ?2 AND resource_id = ?3 AND resource_gen = ?4 AND save_window = 1)", kind, a.fund_id, res.resource_id, res.resource_gen),
      st("UPDATE fund SET reserved = reserved + ? WHERE fund_id = ?", a.amount, a.fund_id),
      st("UPDATE allowance SET reserved = reserved + ? WHERE fund_id = ? AND group_id = ? AND account = ? AND week = ?", a.amount, a.fund_id, res.group_id, res.account, res.week),
      groupWeekFence(a.fund_id, res.group_id, res.week),
      kind === "renew"
        ? st("UPDATE reservation SET held = held + ?, authorized_until = ?, renewals = renewals + 1 WHERE res_id = ?", a.amount, a.until, a.res_id)
        : st("UPDATE reservation SET held = held + ?, authorized_until = ?, save_window = 1, state = 'ended' WHERE res_id = ?", a.amount, a.until, a.res_id),
    ]);
    return r.ok ? { ok: true, authorized_until: a.until } : r;
  }

  /**
   * One provider-observed interval's cost, written once under its business key (resource, generation, interval).
   * What the reservation still holds pays for it; anything past that is a platform overrun, never the member's or the
   * institution's.  A second write of the same key changes nothing.
   */
  settle(a: { fund_id: string; res_id: string; interval_idx: number; cost: number }, opts: { skipPrecheck?: boolean } = {}): Promise<Ok<{ charged: number; overrun: number; duplicate?: true }> | Fail> {
    return this.serial(async () => {
      if (!isId(a?.fund_id, 64) || !(await this.bound(a.fund_id))) return fail("wrong_fund");
      if (!isId(a.res_id, 64) || !Number.isSafeInteger(a.interval_idx) || a.interval_idx < 0) return fail("id");
      if (!isAmount(a.cost)) return fail("amount");
      const res = await this.resRow(a.fund_id, a.res_id);
      if (!res) return fail("no_reservation");
      const skip = testMode() && opts.skipPrecheck === true;
      const seen = await this.db.prepare("SELECT res_id, cost, charged FROM segment WHERE resource_id = ? AND resource_gen = ? AND interval_idx = ?").bind(res.resource_id, res.resource_gen, a.interval_idx).first<{ res_id: string; cost: number; charged: number }>();
      // (the key is the provider's resource: written under another reservation, it is never this one's)
      if (seen && seen.res_id !== a.res_id) return fail("segment_conflict");
      if (seen && !skip) return { ok: true, charged: seen.charged, overrun: seen.cost - seen.charged, duplicate: true };
      const charged = Math.min(a.cost, res.held);
      const overrun = a.cost - charged;
      const now = this.now();
      // (a segment belongs to the month it is written in, which must still be open: a closed month never gains a row)
      if (!skip && (await this.monthClosed(a.fund_id, monthOf(now)))) return fail("month_closed");
      if (!skip && (await this.pastLifetime(a.fund_id, [charged, 0, overrun]))) return fail("lifetime_max");
      await this.hold("settle_after_reads");
      const stmts: Stmt[] = [
        fence("(SELECT held FROM reservation WHERE res_id = ?) = ?", a.res_id, res.held),
        fence("NOT EXISTS (SELECT 1 FROM month_close WHERE fund_id = ? AND month >= ?)", a.fund_id, monthOf(now)),
        st("INSERT INTO segment (resource_id, resource_gen, interval_idx, res_id, fund_id, cost, charged, month, at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)", res.resource_id, res.resource_gen, a.interval_idx, a.res_id, a.fund_id, a.cost, charged, monthOf(now), now),
        st("UPDATE reservation SET held = held - ? WHERE res_id = ?", charged, a.res_id),
        st("UPDATE allowance SET reserved = reserved - ?1, spent = spent + ?1 WHERE fund_id = ?2 AND group_id = ?3 AND account = ?4 AND week = ?5", charged, a.fund_id, res.group_id, res.account, res.week),
        st("UPDATE fund SET reserved = reserved - ?1, spent = spent + ?1 WHERE fund_id = ?2", charged, a.fund_id),
      ];
      if (overrun > 0) stmts.push(st("INSERT INTO platform_overrun (fund_id, source, ref, amount, at) VALUES (?, 'settle', ?, ?, ?)", a.fund_id, `${res.resource_id}:${res.resource_gen}:${a.interval_idx}`, overrun, now));
      stmts.push(lifetimeFence(a.fund_id));
      const r = await this.commit(stmts);
      if (!r.ok && r.code === "duplicate") {
        const again = await this.db.prepare("SELECT res_id, cost, charged FROM segment WHERE resource_id = ? AND resource_gen = ? AND interval_idx = ?").bind(res.resource_id, res.resource_gen, a.interval_idx).first<{ res_id: string; cost: number; charged: number }>();
        if (again && again.res_id !== a.res_id) return fail("segment_conflict");
        if (again && !skip) return { ok: true, charged: again.charged, overrun: again.cost - again.charged, duplicate: true };
      }
      return r.ok ? { ok: true, charged, overrun } : r;
    });
  }

  /** A provider reply was lost: the reservation's money stays held, and it renews no more, until inventory says. */
  markUncertain(a: { fund_id: string; res_id: string }): Promise<Ok | Fail> {
    return this.serial(async () => {
      if (!isId(a?.fund_id, 64) || !(await this.bound(a.fund_id))) return fail("wrong_fund");
      const res = await this.resRow(a.fund_id, a.res_id);
      if (!res) return fail("no_reservation");
      if (res.state === "closed") return fail("closed");
      return this.commit([st("UPDATE reservation SET state = 'uncertain' WHERE res_id = ? AND state <> 'closed'", a.res_id)]);
    });
  }

  /** Inventory has answered: the resource is gone (or never was), so the reservation may be released. */
  resolveUncertain(a: { fund_id: string; res_id: string }): Promise<Ok | Fail> {
    return this.serial(async () => {
      if (!isId(a?.fund_id, 64) || !(await this.bound(a.fund_id))) return fail("wrong_fund");
      const res = await this.resRow(a.fund_id, a.res_id);
      if (!res) return fail("no_reservation");
      if (res.state !== "uncertain") return fail("not_uncertain");
      return this.commit([st("UPDATE reservation SET state = 'ended' WHERE res_id = ? AND state = 'uncertain'", a.res_id)]);
    });
  }

  /** The resource is confirmed gone: what the reservation still holds goes back.  Never while uncertain. */
  release(a: { fund_id: string; res_id: string }, opts: { skipPrecheck?: boolean } = {}): Promise<Ok<{ released: number }> | Fail> {
    return this.serial(async () => {
      if (!isId(a?.fund_id, 64) || !(await this.bound(a.fund_id))) return fail("wrong_fund");
      const res = await this.resRow(a.fund_id, a.res_id);
      if (!res) return fail("no_reservation");
      const skip = testMode() && opts.skipPrecheck === true;
      if (!skip) {
        if (res.state === "uncertain") return fail("uncertain");
        if (res.state === "closed") return fail("closed");
      }
      const r = await this.commit([
        fence("(SELECT state IN ('active', 'ended') AND held = ? FROM reservation WHERE res_id = ?)", res.held, a.res_id),
        st("UPDATE allowance SET reserved = reserved - ? WHERE fund_id = ? AND group_id = ? AND account = ? AND week = ?", res.held, a.fund_id, res.group_id, res.account, res.week),
        st("UPDATE fund SET reserved = reserved - ? WHERE fund_id = ?", res.held, a.fund_id),
        st("UPDATE reservation SET held = 0, state = 'closed' WHERE res_id = ?", a.res_id),
      ]);
      return r.ok ? { ok: true, released: res.held } : r;
    });
  }

  // ---- money after the fact

  /** A provider's credit (e.g. a failed boot refunded to us): back to the fund, once per ref, never to an allowance. */
  credit(a: { fund_id: string; ref: string; amount: number }, opts: { skipPrecheck?: boolean } = {}): Promise<Ok<{ duplicate?: true }> | Fail> {
    return this.serial(async () => {
      if (!isId(a?.fund_id, 64) || !(await this.bound(a.fund_id))) return fail("wrong_fund");
      if (!isId(a.ref, 128) || !isAmount(a.amount) || a.amount === 0) return fail("amount");
      const f = await this.fundRow(a.fund_id);
      if (!f) return fail("no_fund");
      if (await this.db.prepare("SELECT 1 FROM credit WHERE fund_id = ? AND ref = ?").bind(a.fund_id, a.ref).first()) return { ok: true, duplicate: true };
      const now = this.now();
      if (!(testMode() && opts.skipPrecheck === true)) {
        if (a.amount > f.spent) return fail("credit_exceeds_spent");
        // (a credit belongs to the month it is written in, which must still be open; a refund of an already closed
        // month's usage lands in the open month and comes back through its invoice or carry)
        if (await this.monthClosed(a.fund_id, monthOf(now))) return fail("month_closed");
        if (await this.pastLifetime(a.fund_id, [0, a.amount, 0])) return fail("lifetime_max");
      }
      await this.hold("credit_after_reads");
      const r = await this.commit([
        fence("NOT EXISTS (SELECT 1 FROM month_close WHERE fund_id = ? AND month >= ?)", a.fund_id, monthOf(now)),
        st("INSERT INTO credit (fund_id, ref, amount, month, at) VALUES (?, ?, ?, ?, ?)", a.fund_id, a.ref, a.amount, monthOf(now), now),
        st("UPDATE fund SET spent = spent - ? WHERE fund_id = ?", a.amount, a.fund_id),
        lifetimeFence(a.fund_id),
      ]);
      return r.ok ? { ok: true } : r.code === "duplicate" ? { ok: true, duplicate: true } : r;
    });
  }

  /** A reconciliation found the provider charged more than our meter: an overrun row (and the caller's alarm), never a re-rating (r6 §D.2). */
  recordOverrun(a: { fund_id: string; ref: string; amount: number }): Promise<Ok<{ duplicate?: true }> | Fail> {
    return this.serial(async () => {
      if (!isId(a?.fund_id, 64) || !(await this.bound(a.fund_id))) return fail("wrong_fund");
      if (!isId(a.ref, 160) || !isAmount(a.amount) || a.amount === 0) return fail("amount");
      // (a replay of a written row is its duplicate, before the precheck: at the bound, a lost reply's retry is not refused)
      if (await this.db.prepare("SELECT 1 FROM platform_overrun WHERE fund_id = ? AND source = 'reconcile' AND ref = ?").bind(a.fund_id, a.ref).first()) return { ok: true, duplicate: true };
      if (await this.pastLifetime(a.fund_id, [0, 0, a.amount])) return fail("lifetime_max");
      const r = await this.commit([st("INSERT INTO platform_overrun (fund_id, source, ref, amount, at) VALUES (?, 'reconcile', ?, ?, ?)", a.fund_id, a.ref, a.amount, this.now()), lifetimeFence(a.fund_id)]);
      return r.ok ? { ok: true } : r.code === "duplicate" ? { ok: true, duplicate: true } : r;
    });
  }

  /**
   * Closes a past month, in order (every earlier month with rows closed first).  Invoicing is on the cumulative net
   * (settled charges less provider credits, through this month), so a credit gives back what it refunds: the
   * institution owes min(max(net, 0), ceiling) in all; the month invoices what that adds to earlier months, and when
   * credits make it fall, invoices nothing and records the shortfall as credit_carry (owed back: later usage uses it
   * up, and what is left at the fund's end is a credit note, `creditCarry`).  Net usage past the ceiling, which the
   * fund's own invariant prevents, would be a platform overrun.  Closing twice is a no-op on the key.  The invoice is
   * the payer's BillingCustomer queue's (r5 §3.4): this never calls Stripe.  A segment's or credit's month is when it
   * was written (settled or credited), not when the usage ran.
   */
  closeMonth(a: { fund_id: string; month: string }): Promise<Ok<{ charged: number; credited: number; net_to_date: number; invoiced_total: number; credit_carry: number; duplicate?: true }> | Fail> {
    return this.serial(async () => {
      if (!isId(a?.fund_id, 64) || !(await this.bound(a.fund_id))) return fail("wrong_fund");
      if (typeof a.month !== "string" || !/^\d{4}-(0[1-9]|1[0-2])$/.test(a.month)) return fail("month");
      const f = await this.fundRow(a.fund_id);
      if (!f) return fail("no_fund");
      const done = await this.db.prepare("SELECT charged, credited, net_to_date, invoiced_total, credit_carry FROM month_close WHERE fund_id = ? AND month = ?").bind(a.fund_id, a.month).first<{ charged: number; credited: number; net_to_date: number; invoiced_total: number; credit_carry: number }>();
      if (done) return { ok: true, ...done, duplicate: true };
      const now = this.now();
      if (a.month >= monthOf(now)) return fail("month_open");
      const OPEN_EARLIER = `SELECT 1 FROM (SELECT month FROM segment WHERE fund_id = ?1 AND month < ?2 UNION SELECT month FROM credit WHERE fund_id = ?1 AND month < ?2) m
        WHERE m.month NOT IN (SELECT month FROM month_close WHERE fund_id = ?1)`;
      if (await this.db.prepare(OPEN_EARLIER + " LIMIT 1").bind(a.fund_id, a.month).first()) return fail("earlier_month_open");
      if (await this.db.prepare("SELECT 1 FROM month_close WHERE fund_id = ? AND month > ?").bind(a.fund_id, a.month).first()) return fail("out_of_order");
      // (every total read exactly, as text, and refused past LIFETIME_MAX, so the arithmetic below, in BigInt, never
      // rounds and what is recorded is exact; the writes keep a fund within it, so a refusal here means rows the
      // ledger itself did not write)
      const sum = async (sql: string, ...p: unknown[]) => BigInt((await this.db.prepare(`SELECT CAST((${sql}) AS TEXT) AS s`).bind(...p).first<{ s: string }>())!.s);
      const charged = await sum("SELECT coalesce(sum(charged), 0) FROM segment WHERE fund_id = ? AND month = ?", a.fund_id, a.month);
      const credited = await sum("SELECT coalesce(sum(amount), 0) FROM credit WHERE fund_id = ? AND month = ?", a.fund_id, a.month);
      const chargedToDate = await sum("SELECT coalesce(sum(charged), 0) FROM segment WHERE fund_id = ? AND month <= ?", a.fund_id, a.month);
      const creditedToDate = await sum("SELECT coalesce(sum(amount), 0) FROM credit WHERE fund_id = ? AND month <= ?", a.fund_id, a.month);
      const billedB = await sum("SELECT coalesce(sum(invoiced_total), 0) FROM month_close WHERE fund_id = ?", a.fund_id);
      const priorOverB = await sum("SELECT coalesce(sum(amount), 0) FROM platform_overrun WHERE fund_id = ? AND source = 'month'", a.fund_id);
      const MAXB = BigInt(LIFETIME_MAX);
      if ([charged, credited, chargedToDate, creditedToDate, billedB, priorOverB].some((v) => v < 0n || v > MAXB)) return fail("lifetime_max");
      const netB = chargedToDate - creditedToDate;
      const ceilB = BigInt(f.ceiling);
      const owedB = netB < 0n ? 0n : netB > ceilB ? ceilB : netB;
      const invoicedB = owedB > billedB ? owedB - billedB : 0n;
      const carryB = billedB > owedB ? billedB - owedB : 0n;
      const overB = (netB > ceilB ? netB - ceilB : 0n) - priorOverB;
      // (all within LIFETIME_MAX in magnitude, so exact as numbers)
      const [chargedN, creditedN, net, billed, invoiced, carry, over] = [charged, credited, netB, billedB, invoicedB, carryB, overB].map(Number);
      await this.hold("close_after_reads");
      const stmts: Stmt[] = [
        // (the month's own sums, exactly as frozen: a settle or credit written since the reads aborts the close)
        fence("(SELECT coalesce(sum(charged), 0) FROM segment WHERE fund_id = ?1 AND month = ?2) = ?3", a.fund_id, a.month, chargedN),
        fence("(SELECT coalesce(sum(amount), 0) FROM credit WHERE fund_id = ?1 AND month = ?2) = ?3", a.fund_id, a.month, creditedN),
        // (what the batch was computed from: no month closed and no row written for these months since the reads)
        fence("(SELECT coalesce(sum(invoiced_total), 0) FROM month_close WHERE fund_id = ?) = ?", a.fund_id, billed),
        fence(`NOT EXISTS (${OPEN_EARLIER})`, a.fund_id, a.month),
        st("INSERT INTO month_close (fund_id, month, charged, credited, net_to_date, invoiced_total, credit_carry, at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)", a.fund_id, a.month, chargedN, creditedN, net, invoiced, carry, now),
        fence("(SELECT coalesce(sum(invoiced_total), 0) FROM month_close WHERE fund_id = ?1) <= (SELECT ceiling FROM fund WHERE fund_id = ?1)", a.fund_id),
      ];
      if (over > 0) stmts.push(st("INSERT INTO platform_overrun (fund_id, source, ref, amount, at) VALUES (?, 'month', ?, ?, ?)", a.fund_id, a.month, over, now), lifetimeFence(a.fund_id));
      const r = await this.commit(stmts);
      return r.ok ? { ok: true, charged: chargedN, credited: creditedN, net_to_date: net, invoiced_total: invoiced, credit_carry: carry } : r;
    });
  }

  /** What is owed back to the institution after its latest closed month (at the fund's end: the credit note's amount). */
  creditCarry(a: { fund_id: string }): Promise<Ok<{ month: string | null; credit_carry: number; fund_ended: boolean }> | Fail> {
    return this.serial(async () => {
      if (!isId(a?.fund_id, 64) || !(await this.bound(a.fund_id))) return fail("wrong_fund");
      const f = await this.fundRow(a.fund_id);
      if (!f) return fail("no_fund");
      const last = await this.db.prepare("SELECT month, credit_carry FROM month_close WHERE fund_id = ? ORDER BY month DESC LIMIT 1").bind(a.fund_id).first<{ month: string; credit_carry: number }>();
      return { ok: true, month: last?.month ?? null, credit_carry: last?.credit_carry ?? 0, fund_ended: this.now() >= f.ends_at };
    });
  }

  /** (tests and operators) the fund's numbers */
  inspect(a: { fund_id: string }): Promise<Ok<{ fund: FundRow | null }> | Fail> {
    return this.serial(async () => {
      if (!isId(a?.fund_id, 64) || !(await this.bound(a.fund_id))) return fail("wrong_fund");
      return { ok: true, fund: await this.fundRow(a.fund_id) };
    });
  }
}
