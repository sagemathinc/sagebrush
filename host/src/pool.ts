// (from the sb-host prototype, tag landing-spec-2026-12-20 = ce8d52e, src/pool.ts; its file is now a versioned
//  state file, state-file.ts: version 1, read from the prototype's unversioned form)
// Several Claude subscriptions on one host, used in turn: CoCalc's "Auto" pool (cocalc-ai src/packages/util/ai/
// claude-pool.ts, re-implemented here; same constants and rules). Before each turn a subscription is picked:
//   - eligible: a heavy turn still fits its 5-hour window, a typical one its week, and it isn't marked limited;
//   - score: the weekly capacity that would otherwise expire unused, per hour until the week resets, weighted by 5-hour
//     headroom ((1 - week) / hours-until-week-reset * (1 - five)): use first what would be lost soonest;
//   - sticky: the conversation's current subscription is kept while it's eligible, however much better another scores
//     (switching loses the prompt cache: the next turn reads the whole context again; and its idle process is ended, with
//     what that left running). So the score chooses for a conversation that has none yet, or whose own is out of room;
//   - none eligible: one that isn't at its limit yet, however little is left of it, the conversation's own first
//     (Pool.pick); when every one is, hold until the earliest one is eligible (and which).
// Usage comes from Claude Code's own rate_limit_event (rate_limit_info: status, resetsAt in seconds, rateLimitType
// five_hour or seven_day, utilization 0..1); a "rejected" one marks the subscription limited until its reset. Most of
// those say no utilization: that comes from its answer to get_usage (agents/claude.ts), given here in the same shape.
// Turn costs (the 5-hour share a turn used) are sampled per turn, to tell a typical turn from a heavy one.
import { readState, writeState, type StateFormat } from "./state-file.ts";

const HOUR_MS = 3_600_000, FIVE_HOURS_MS = 5 * HOUR_MS, WEEK_MS = 7 * 24 * HOUR_MS, RESERVATION_MS = 10 * 60_000;
const DEFAULT_TURN_COST = 0.02, DEFAULT_HEAVY_TURN_COST = 0.1, MAX_TURN_COST = 0.5, MIN_SAMPLES = 5;

export type Window = { utilization: number; resets_at: number }; // (resets_at in seconds)
export type Member = { id: string; five_hour?: Window; seven_day?: Window; limited_until?: number; /** the window that is used up: "five_hour", "seven_day", or one of another length, "minutes_43200" */ limited_by?: string; /** when its program last said something of it (ms) */ seen?: number; reserved?: number };
/** What a client is told of a subscription's use: how much of each window (0..1) and when that resets, until when it's
 *  limited, and when that was heard (ms, all of them). {}: its program has said nothing yet. */
export type Used = { five?: { used: number; resets: number }; week?: { used: number; resets: number }; limited?: number; at?: number };
export type Cost = { typical: number; heavy: number };
export type Pick = { id: string } | { hold_until?: number; next?: string };

export function turnCost(samples: number[]): Cost {
  const valid = samples.filter((x) => Number.isFinite(x) && x >= 0 && x <= 1);
  const clamp = (x: number) => Math.min(MAX_TURN_COST, Math.max(0.005, x));
  if (valid.length < MIN_SAMPLES) return { typical: DEFAULT_TURN_COST, heavy: clamp(Math.max(DEFAULT_HEAVY_TURN_COST, ...valid)) };
  const sorted = [...valid].sort((a, b) => a - b);
  const mean = sorted.reduce((s, x) => s + x, 0) / sorted.length;
  const p95 = sorted[Math.ceil(0.95 * sorted.length) - 1];
  const typical = clamp(mean);
  return { typical, heavy: Math.max(typical, clamp(p95)) };
}

/** Utilization now: a window whose reset has passed is at 0; never reported is unused. However long ago it was heard it
 *  counts till that reset: what's used of a window only grows until then. */
function windows(m: Member, now: number) {
  const r = (w?: Window) => (!w || w.resets_at * 1000 <= now ? { u: 0, at: undefined } : { u: w.utilization, at: w.resets_at * 1000 });
  const f = r(m.five_hour), w = r(m.seven_day);
  return { five: f.u, fiveAt: f.at, week: w.u, weekAt: w.at };
}

export function usedOf(m: Member | undefined, now = Date.now()): Used {
  const w = (x?: Window) => (x ? { used: x.utilization, resets: x.resets_at * 1000 } : undefined), five = w(m?.five_hour), week = w(m?.seven_day);
  return { ...(five ? { five } : {}), ...(week ? { week } : {}), ...(m?.limited_until && m.limited_until > now ? { limited: m.limited_until } : {}), ...(m?.seen ? { at: m.seen } : {}) };
}

/** When the member could take a heavy turn (now if it can). */
export function availableAt(m: Member, cost: Cost, now = Date.now()): number {
  const w = windows(m, now);
  let at = now;
  if (m.limited_until && m.limited_until > now) at = Math.max(at, m.limited_until);
  if (w.week + cost.typical >= 1) at = Math.max(at, w.weekAt ?? now + WEEK_MS);
  if (w.five + cost.heavy > 1) at = Math.max(at, w.fiveAt ?? now + FIVE_HOURS_MS);
  // (turns reserved but not yet reported: wait for them, or for the window's reset if that comes first)
  else if (w.five + (m.reserved ?? 0) + cost.heavy > 1) at = Math.max(at, Math.min(now + RESERVATION_MS, w.fiveAt ?? Infinity));
  return at;
}

/** Until when it takes no turn at all: the end of its limit, and the reset of a window that's all used. undefined: it takes
 *  one now, if perhaps not a heavy one. */
export function limitedUntil(m: Member, now = Date.now()): number | undefined {
  const w = windows(m, now), at = Math.max(m.limited_until ?? 0, w.five >= 1 ? w.fiveAt ?? 0 : 0, w.week >= 1 ? w.weekAt ?? 0 : 0);
  return at > now ? at : undefined;
}

/** The window that leaves no room for the next turn as they are, though it isn't all used: how much of it is, 0..1. */
export function nearlyFull(m: Member, cost: Cost, now = Date.now()): { of: "five" | "week"; used: number } | undefined {
  if (limitedUntil(m, now)) return undefined;
  const w = windows(m, now);
  return w.week + cost.typical >= 1 ? { of: "week", used: w.week } : w.five + cost.heavy > 1 ? { of: "five", used: w.five } : undefined;
}

export function score(m: Member, now = Date.now()): number {
  const w = windows(m, now);
  const untilReset = Math.max(HOUR_MS, (w.weekAt ?? now + WEEK_MS) - now);
  return ((1 - w.week) / (untilReset / HOUR_MS)) * (1 - w.five);
}

export function pick(members: Member[], cost: Cost, current?: string, now = Date.now()): Pick {
  if (!members.length) return {};
  const eligible = members.filter((m) => availableAt(m, cost, now) <= now).map((m) => ({ m, s: score(m, now) }));
  if (!eligible.length) {
    const next = members.map((m) => ({ m, at: availableAt(m, cost, now) })).reduce((a, b) => (b.at < a.at ? b : a));
    return { hold_until: next.at, next: next.m.id };
  }
  if (current !== undefined && eligible.some((x) => x.m.id === current)) return { id: current };
  return { id: eligible.reduce((a, b) => (b.s > a.s ? b : a)).m.id }; // (ties: the earlier member)
}

/** The pool's state on disk (host-local, never synced): each subscription's windows, limits and turn costs. */
type PoolData = { members: Member[]; samples: number[] };
function poolData(d: unknown): PoolData {
  if (!d || typeof d !== "object" || Array.isArray(d)) throw new Error("not an object");
  const o = d as Record<string, unknown>;
  const extra = Object.keys(o).filter((k) => k !== "members" && k !== "samples");
  if (extra.length) throw new Error(`unknown fields: ${extra.slice(0, 3).join(", ")}`);
  if (!Array.isArray(o.members) || !Array.isArray(o.samples)) throw new Error("members and samples must be lists");
  if (!o.members.every((m) => m && typeof m === "object" && typeof (m as Member).id === "string")) throw new Error("every member needs an id");
  if (!o.samples.every((x) => typeof x === "number" && Number.isFinite(x))) throw new Error("samples must be numbers");
  return { members: o.members as Member[], samples: o.samples as number[] };
}
/** pool.json: the subscriptions' last usage and the turn-cost samples. v0 was the prototype's bare {members, samples}. */
export const POOL_FORMAT: StateFormat<PoolData> = {
  name: "subscription pool",
  version: 1,
  initial: () => ({ members: [], samples: [] }),
  // (the prototype's form exactly: an object of members and samples, nothing else; any other JSON is refused, never
  //  read as an empty pool)
  migrations: { 0: (d) => poolData(d) },
  check: (d) => poolData(d),
};

export class Pool {
  members: Member[];
  // An estimate can help pick a sign-in but can't authorize an automatic retry.
  private resets = new WeakMap<Member, number>();
  resetAt(m: Member) { return this.resets.get(m); }
  samples: number[] = [];
  /** `file`: null, kept in memory only */
  constructor(private file: string | null, ids: string[]) {
    const old = file === null ? POOL_FORMAT.initial() : readState(file, POOL_FORMAT);
    this.members = ids.map((id) => ({ ...(old.members?.find((m) => m.id === id) ?? {}), id, reserved: 0 }));
    this.samples = (old.samples ?? []).slice(-200);
  }
  save() { if (this.file !== null) writeState(this.file, POOL_FORMAT, { members: this.members.map(({ reserved: _r, ...m }) => m), samples: this.samples }); }
  cost(): Cost { return turnCost(this.samples); }
  /** Among the subscriptions `usable` says can take a turn (signed in), or all when none can (the turn then says why). */
  pick(current?: string, now = Date.now(), usable?: (id: string) => boolean): Pick {
    const ms = usable ? this.members.filter((m) => usable(m.id)) : this.members;
    const all = ms.length ? ms : this.members, p = pick(all, this.cost(), current, now);
    if ("id" in p) return p;
    // (what's left of one is used before anybody waits for another's reset)
    const left = all.filter((m) => !limitedUntil(m, now));
    if (!left.length) return p;
    return { id: (left.find((m) => m.id === current) ?? left.reduce((a, b) => (score(b, now) > score(a, now) ? b : a))).id };
  }
  /** A subscription the person added on this host, or removed. */
  add(id: string) { if (!this.members.some((m) => m.id === id)) { this.members.push({ id, reserved: 0 } as Member); this.save(); } }
  /** Someone else signs in there now: its limits forgotten, its place kept. */
  reset(id: string) { this.members = this.members.map((m) => (m.id === id ? { id, reserved: 0 } as Member : m)); this.save(); }
  remove(id: string) { this.members = this.members.filter((m) => m.id !== id); this.save(); }
  /** What Claude Code reported (a rate_limit_event's rate_limit_info) for a subscription. */
  report(id: string, info: any, now = Date.now()) {
    const m = this.members.find((x) => x.id === id);
    if (!m || !info || typeof info !== "object") return;
    let at = Number(info.resetsAt);
    if (Number.isFinite(at) && at >= 1e11) at = Math.floor(at / 1000); // (milliseconds, as some report it)
    const okAt = Number.isFinite(at) && at * 1000 > now - HOUR_MS && at * 1000 < now + 366 * 24 * HOUR_MS;
    const key = info.rateLimitType === "seven_day" || info.rateLimitType === "seven_day_opus" || info.rateLimitType === "seven_day_sonnet" ? "seven_day" : info.rateLimitType === "five_hour" ? "five_hour" : null;
    if (key && okAt && Number.isFinite(Number(info.utilization))) m[key] = { utilization: Math.min(1, Math.max(0, Number(info.utilization))), resets_at: at };
    if ((key && okAt && Number.isFinite(Number(info.utilization))) || info.status === "rejected") m.seen = now;
    const by = key ?? (/^minutes_\d+$/.test(String(info.rateLimitType)) ? String(info.rateLimitType) : null);
    // (marked when Codex's week was read as its 5 hours: a reset days away is the week's)
    if (key === "seven_day" && m.limited_by === "five_hour" && (m.limited_until ?? 0) > now + FIVE_HOURS_MS + HOUR_MS) { m.limited_by = "seven_day"; delete m.five_hour; }
    if (info.status === "rejected") {
      const until = okAt ? at * 1000 : now + FIVE_HOURS_MS;
      if (okAt && until > now) this.resets.set(m, until);
      else this.resets.delete(m);
      m.limited_until = Math.min(now + WEEK_MS, Math.max(now + 60_000, until));
      if (by) m.limited_by = by; else delete m.limited_by;
      if (key && okAt) m[key] = { utilization: 1, resets_at: at };
    } else if (info.status === "allowed" && m.limited_until && m.limited_until > now && by && by === (m.limited_by ?? "five_hour")) {
      // (a later "allowed" for the window that was refused clears it; a limit of unknown window, the five-hour one's)
      this.resets.delete(m);
      delete m.limited_until; delete m.limited_by;
    }
    this.save();
  }
  /** A turn's 5-hour share, as a sample (the window's utilization at its end minus at its start, same window). */
  sample(x: number) { if (Number.isFinite(x) && x >= 0 && x <= 1) { this.samples.push(x); this.samples = this.samples.slice(-200); this.save(); } }
  five(id: string): Window | undefined { return this.members.find((m) => m.id === id)?.five_hour; }
}
