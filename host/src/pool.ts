// (from the sb-host prototype, tag landing-spec-2026-12-20 = ce8d52e, src/pool.ts; its file is now a versioned
//  state file, state-file.ts: version 1, read from the prototype's unversioned form)
// Several Claude subscriptions on one host, used in turn: CoCalc's "Auto" pool (cocalc-ai src/packages/util/ai/
// claude-pool.ts, re-implemented here; same constants and rules). Before each turn a subscription is picked:
//   - eligible: a heavy turn still fits its 5-hour window, a typical one its week, and it isn't marked limited;
//   - score: the weekly capacity that would otherwise expire unused, per hour until the week resets, weighted by 5-hour
//     headroom ((1 - week) / hours-until-week-reset * (1 - five)): use first what would be lost soonest;
//   - sticky: the conversation's current subscription is kept while it's eligible, unless another's week has much more to
//     lose: `factor` times as much an hour (switching loses the prompt cache: the next turn reads the whole context
//     again). That is judged by the weeks alone: 5-hour headroom falls as agents work, and would have them hop. And only
//     by numbers that were heard, of one with room in its 5 hours. So the score chooses for a conversation that has none
//     yet, or whose own is out of room;
//   - none eligible: one that isn't at its limit yet, however little is left of it, the conversation's own first
//     (Pool.pick); when every one is, hold until the earliest one is eligible (and which).
// Usage comes from Claude Code's own rate_limit_event (rate_limit_info: status, resetsAt in seconds, rateLimitType
// five_hour or seven_day, utilization 0..1); a "rejected" one marks the subscription limited until its reset. Most of
// those say no utilization: that comes from its answer to get_usage (agents/claude.ts), given here in the same shape.
// Each window is kept by itself: a subscription is free when none that is known holds it.
// Turn costs (the 5-hour share a turn used) are sampled per turn, to tell a typical turn from a heavy one.
import { readState, writeState, type StateFormat } from "./state-file.ts";

const HOUR_MS = 3_600_000, FIVE_HOURS_MS = 5 * HOUR_MS, WEEK_MS = 7 * 24 * HOUR_MS, RESERVATION_MS = 10 * 60_000;
const DEFAULT_TURN_COST = 0.02, DEFAULT_HEAVY_TURN_COST = 0.1, MAX_TURN_COST = 0.5, MIN_SAMPLES = 5;

export type Window = { utilization: number; resets_at: number }; // (resets_at in seconds)
/** A window goes by its length: "five_hour", "seven_day" or "minutes_43200". */
export type Member = {
  id: string; five_hour?: Window; seven_day?: Window;
  /** the windows of other lengths, and those whose length wasn't said: "unknown_" and the place they came in */
  others?: Record<string, Window>;
  /** those of five_hour and seven_day whose length was said. (Codex's first window was kept as five_hour and its second as
   *  seven_day whatever their lengths, and is still when it doesn't say them) */
  named?: string[];
  /** until when (ms) each refused window holds. "seven_day_opus": the week of that model alone. "unknown": a limit that
   *  nothing names; "guess": …nor says until when */
  limited?: Record<string, number>;
  /** those of `limited` whose end the program didn't say */
  guessed?: string[];
  /** the latest of these, and which */
  limited_until?: number; limited_by?: string;
  /** when each of the two was last heard (ms) */
  heard?: { five_hour?: number; seven_day?: number };
  /** its program says that it has no 5-hour window (now) */
  noFive?: true;
  /** the week of one model alone, by the model's name ("opus"): it's full for that one, and says nothing of the others */
  models?: Record<string, Window>;
  /** when its program last said something of it (ms) */
  seen?: number;
  /** whose usage this is, by the account's own mark (accounts.ts); "?": signed in, and its program doesn't say as whom */
  whose?: string;
  reserved?: number;
};
/** What a client is told of a subscription's use: how much of each window (0..1) and when that resets, until when it takes
 *  no turn (limitedUntil: what the picker goes by), and when that was heard (ms, all of them). {}: its program has said
 *  nothing yet. `unsaid`: the end of the limit is this host's guess. `model`: the limit is one model's alone ("opus"). */
export type Used = { five?: { used: number; resets: number }; week?: { used: number; resets: number }; limited?: number; unsaid?: true; model?: string; at?: number };
/** How much more another's week must have to lose for a conversation to move to it: while its prompt cache is there, and
 *  once that's gone, when a move costs next to nothing. (Simulated with a dozen subscriptions and 7 to 40 agents: 2 to 3 lose
 *  least; less makes them hop, and staying till there's no room lets most weeks expire.) */
export const MOVE_WARM = 3, MOVE_COLD = 1.2;
/** …and that one's 5 hours are used no further than this; its numbers are no older. */
const MOVE_FIVE = 0.6, MOVE_HEARD_MS = 2 * HOUR_MS;
export type Cost = { typical: number; heavy: number };
const MODEL_WEEK = /^seven_day_(opus|sonnet)$/;
/** Whether what's known of its week is of now: heard not long ago, and that week isn't over. */
const weekIsNow = (m: Member, now: number) => !!m.seven_day && m.seven_day.resets_at * 1000 > now && now - (m.heard?.seven_day ?? 0) <= MOVE_HEARD_MS;
/** What turns begun on it may take of its 5 hours, if it has such a limit. */
const begun = (m: Member) => (m.noFive ? 0 : m.reserved ?? 0);
/** The model's own week, while it leaves no room for a turn on it. */
const modelFull = (m: Member, model: string | undefined, cost: Cost, now: number): Window | undefined => {
  for (const [name, w] of Object.entries(m.models ?? {})) if (model?.includes(name) && w.resets_at * 1000 > now && w.utilization + cost.typical >= 1) return w;
};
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

/** What holds it now, each with its end (ms): the refused windows, and those that are all used. */
function holds(m: Member, now: number): { until: number; key: string; guessed: boolean }[] {
  const full = Object.entries({ five_hour: m.five_hour, seven_day: m.seven_day, ...m.others }).flatMap(([key, w]) => (w && w.utilization >= 1 ? [{ until: w.resets_at * 1000, key, guessed: false }] : []));
  // (kept by an older host: one limit for all, and whether its end was said only as far as a window has the same)
  const refused = m.limited ? Object.entries(m.limited).map(([key, until]) => ({ until, key, guessed: !!m.guessed?.includes(key) }))
    : m.limited_until ? [{ until: m.limited_until, key: m.limited_by ?? "unknown", guessed: !full.some((f) => f.until === m.limited_until) }] : [];
  return [...full, ...refused].filter((x) => x.until > now);
}
/** (the one that ends last; of two that end together, one whose end was said) */
const last = (l: ReturnType<typeof holds>) => l.reduce<(typeof l)[number] | undefined>((a, b) => (!a || b.until > a.until || (b.until === a.until && a.guessed && !b.guessed) ? b : a), undefined);

export function usedOf(m: Member | undefined, now = Date.now()): Used {
  if (!m) return {};
  const w = (x?: Window) => (x ? { used: x.utilization, resets: x.resets_at * 1000 } : undefined), five = w(m.five_hour), week = w(m.seven_day), at = last(holds(m, now)), model = at && MODEL_WEEK.exec(at.key)?.[1];
  return { ...(five ? { five } : {}), ...(week ? { week } : {}), ...(at ? { limited: at.until, ...(at.guessed ? { unsaid: true } : {}), ...(model ? { model } : {}) } : {}), ...(m.seen ? { at: m.seen } : {}) };
}

/** When the member could take a heavy turn (now if it can), on this model (its exact ID). */
export function availableAt(m: Member, cost: Cost, now = Date.now(), model?: string): number {
  const w = windows(m, now), own = modelFull(m, model, cost, now);
  let at = own ? own.resets_at * 1000 : now;
  if (m.limited_until && m.limited_until > now) at = Math.max(at, m.limited_until);
  for (const x of Object.values(m.others ?? {})) if (x.utilization + cost.typical >= 1) at = Math.max(at, x.resets_at * 1000);
  if (w.week + cost.typical >= 1) at = Math.max(at, w.weekAt ?? now + WEEK_MS);
  if (w.five + cost.heavy > 1) at = Math.max(at, w.fiveAt ?? now + FIVE_HOURS_MS);
  // (turns reserved but not yet reported: wait for them, or for the window's reset if that comes first)
  else if (w.five + begun(m) + cost.heavy > 1) at = Math.max(at, Math.min(now + RESERVATION_MS, w.fiveAt ?? Infinity));
  return at;
}

/** Until when it takes no turn at all: the last end of what holds it, and the reset of a window that's all used. undefined:
 *  it takes one now, if perhaps not a heavy one. */
export const limitedUntil = (m: Member, now = Date.now()): number | undefined => last(holds(m, now))?.until;

/** The window that leaves no room for the next turn as they are, though it isn't all used: how much of it is, 0..1. */
export function nearlyFull(m: Member, cost: Cost, now = Date.now(), model?: string): { of: "five" | "week" | "other" | "model"; used: number } | undefined {
  if (limitedUntil(m, now)) return undefined;
  const w = windows(m, now), other = Object.values(m.others ?? {}).find((x) => x.resets_at * 1000 > now && x.utilization + cost.typical >= 1);
  const own = modelFull(m, model, cost, now);
  if (own) return { of: "model", used: own.utilization };
  return other ? { of: "other", used: other.utilization } : w.week + cost.typical >= 1 ? { of: "week", used: w.week } : w.five + cost.heavy > 1 ? { of: "five", used: w.five } : undefined;
}

export function score(m: Member, now = Date.now()): number {
  const w = windows(m, now);
  const untilReset = Math.max(HOUR_MS, (w.weekAt ?? now + WEEK_MS) - now);
  // (turns begun and not yet reported count, so that many that begin at once don't all take the same one)
  return ((1 - w.week) / (untilReset / HOUR_MS)) * Math.max(0, 1 - w.five - begun(m));
}

/** What its week has to lose an hour until its reset; undefined: how much of it is used was never heard. */
export function weekScore(m: Member, now = Date.now()): number | undefined {
  if (!m.seven_day) return undefined;
  const w = windows(m, now);
  return (1 - w.week) / (Math.max(HOUR_MS, (w.weekAt ?? now + WEEK_MS) - now) / HOUR_MS);
}
/** The one worth moving to from `current`, which still has room. Whether to move is judged by the weeks alone; to which of
 *  those, as for a new conversation (score), so that many that move together don't all fill the same 5 hours. */
function better(eligible: Member[], current: Member, factor: number, now: number): Member | undefined {
  const mine = weekScore(current, now);
  if (mine === undefined || !weekIsNow(current, now)) return undefined;
  let best: Member | undefined, most = -1;
  for (const m of eligible) {
    const w = weekScore(m, now), s = score(m, now);
    if (m === current || w === undefined || w <= mine * factor || s <= most || !weekIsNow(m, now) || windows(m, now).five + begun(m) >= MOVE_FIVE) continue;
    best = m; most = s;
  }
  return best;
}

/** `factor`: MOVE_WARM or MOVE_COLD; none: it stays while there's room. */
export function pick(members: Member[], cost: Cost, current?: string, now = Date.now(), factor = Infinity, model?: string): Pick {
  if (!members.length) return {};
  // (others' turns on its own may delay a new conversation, never drive this one away)
  const own = current === undefined ? undefined : members.find((m) => m.id === current);
  if (own && availableAt({ ...own, reserved: 0 }, cost, now, model) <= now) {
    const to = factor === Infinity ? undefined : better(members.filter((m) => m === own || availableAt(m, cost, now, model) <= now), own, factor, now);
    return { id: (to ?? own).id };
  }
  const eligible = members.filter((m) => availableAt(m, cost, now, model) <= now).map((m) => ({ m, s: score(m, now) }));
  if (!eligible.length) {
    const next = members.map((m) => ({ m, at: availableAt(m, cost, now, model) })).reduce((a, b) => (b.at < a.at ? b : a));
    return { hold_until: next.at, next: next.m.id };
  }
  // (one that nothing was ever heard of isn't taken for an unused one, nor one whose week was over since: only while no other
  //  has room)
  const heard = eligible.filter(({ m }) => (m.seven_day ? m.seven_day.resets_at * 1000 > now : m.seen !== undefined || !!m.five_hour));
  return { id: (heard.length ? heard : eligible).reduce((a, b) => (b.s > a.s ? b : a)).m.id }; // (ties: the earlier member)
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

/** The windows of Claude Code's answer to get_usage (percent, its finer number where it gives one; resets_at as ISO time),
 *  as report() takes them: the two, and one model's own week (`model`), which it says by the model's name. `none`: it says
 *  the week, and that there's no 5-hour window. */
export function limitWindows(limits: any): { rateLimitType: string; utilization: number; resetsAt: number; model?: string; none?: true }[] {
  const scoped = (Array.isArray(limits?.model_scoped) ? limits.model_scoped.slice(0, 20) : []).map((w: any) => [w, String(w?.display_name ?? "").toLowerCase()] as const);
  const all: (readonly [string, any, string?])[] = [...SLOTS.map((k) => [k, limits?.[k]] as const), ...[...["opus", "sonnet"].map((k) => [limits?.[`seven_day_${k}`], k] as const), ...scoped].flatMap(([w, k]) => (/^[a-z]{3,20}$/.test(k) ? [[`seven_day_${k}`, w, k] as const] : []))];
  const none = limits?.five_hour === null && limits.seven_day ? [{ rateLimitType: "five_hour", utilization: 0, resetsAt: 0, none: true as const }] : [];
  return [...none, ...all.flatMap(([type, w, model]) => {
    const u = typeof w?.utilization_precise === "number" ? w.utilization_precise : w?.utilization, resetsAt = Math.floor(Date.parse(w?.resets_at) / 1000);
    return typeof u === "number" && Number.isFinite(u) && Number.isFinite(resetsAt) ? [{ rateLimitType: type, utilization: u / 100, resetsAt, ...(model ? { model } : {}) }] : [];
  })];
}

const SLOTS = ["five_hour", "seven_day"] as const;
const isSlot = (k: unknown): k is (typeof SLOTS)[number] => SLOTS.includes(k as any);

export class Pool {
  members: Member[];
  // An estimate can help pick a sign-in but can't authorize an automatic retry.
  resetAt(m: Member, now = Date.now()): number | undefined {
    const on = m.limited ? holds(m, now) : [];
    return on.length && !on.some((x) => x.guessed) ? Math.max(...on.map((x) => x.until)) : undefined;
  }
  /** For display only. A refused window can still have its reported reset after a restart or a refusal
   *  without a time. A guess alone tells us nothing, and a window allowed again no longer counts. */
  reportedReset(m: Member, now = Date.now()): number | undefined {
    let last = 0;
    for (const [name, until] of Object.entries(m.limited ?? {})) {
      if (until <= now) continue;
      const w = isSlot(name) ? m[name] : m.others?.[name];
      if (w && w.utilization >= 1) last = Math.max(last, w.resets_at * 1000);
      else if (name !== "guess" && !m.guessed?.includes(name)) last = Math.max(last, until);
    }
    return last > now ? last : undefined;
  }
  samples: number[] = [];
  /** `file`: null, kept in memory only */
  constructor(private file: string | null, ids: string[]) {
    const old = file === null ? POOL_FORMAT.initial() : readState(file, POOL_FORMAT);
    this.members = ids.map((id) => ({ ...(old.members?.find((m) => m.id === id) ?? {}), id, reserved: 0 }));
    this.samples = (old.samples ?? []).slice(-200);
    // (kept by an older host, which didn't say which ends it had guessed, nor when it last heard: said is only what a window
    //  that's used up says too)
    for (const m of this.members) if (m.limited && !m.guessed && m.seen === undefined) {
      const g = Object.keys(m.limited).filter((k) => { const w = isSlot(k) ? m[k] : m.others?.[k]; return !(w && w.utilization >= 1 && w.resets_at * 1000 === m.limited![k]); });
      if (g.length) m.guessed = g;
    }
  }
  save() { if (this.file !== null) writeState(this.file, POOL_FORMAT, { members: this.members.map(({ reserved: _r, ...m }) => m), samples: this.samples }); }
  cost(): Cost { return turnCost(this.samples); }
  /** Among the subscriptions `usable` says can take a turn (signed in), or all when none can (the turn then says why). */
  pick(current?: string, now = Date.now(), usable?: (id: string) => boolean, factor?: number, model?: string): Pick {
    const ms = usable ? this.members.filter((m) => usable(m.id)) : this.members;
    const all = ms.length ? ms : this.members, p = pick(all, this.cost(), current, now, factor, model);
    if ("id" in p) return p;
    // (what's left of one is used before anybody waits for another's reset)
    const some = all.filter((m) => !limitedUntil(m, now)), room = some.filter((m) => !modelFull(m, model, { typical: 0, heavy: 0 }, now)), left = room.length ? room : some;
    if (!left.length) return p;
    return { id: (left.find((m) => m.id === current) ?? left.reduce((a, b) => (score(b, now) > score(a, now) ? b : a))).id };
  }
  /** A subscription the person added on this host, or removed. */
  add(id: string) { if (!this.members.some((m) => m.id === id)) { this.members.push({ id, reserved: 0 } as Member); this.save(); } }
  /** Someone else signs in there now: its limits forgotten, its place kept. */
  reset(id: string) { this.members = this.members.map((m) => (m.id === id ? { id, reserved: 0 } as Member : m)); this.save(); }
  remove(id: string) { this.members = this.members.filter((m) => m.id !== id); this.save(); }
  /** What Claude Code reported (a rate_limit_event's rate_limit_info) for a subscription, or Codex, in the same shape and with
   *  the `place` of the window (codex.ts). It replaces all that was said of that window, and nothing of another. */
  report(id: string, info: any, now = Date.now()) {
    const m = this.members.find((x) => x.id === id);
    if (!m || !info || typeof info !== "object") return;
    let at = Number(info.resetsAt ?? NaN);
    if (at >= 1e11) at = Math.floor(at / 1000); // (milliseconds, as some report it)
    const okAt = at * 1000 > now - HOUR_MS && at * 1000 < now + 366 * 24 * HOUR_MS;
    const used = Number(info.utilization ?? NaN), u = Number.isFinite(used) ? Math.min(1, Math.max(0, used)) : undefined;

    const others = (m.others ??= {}), named = (m.named ??= []), guessed = new Set(m.guessed);
    // (kept by an older host, one limit for all: the used-up window's that lasts as long, if it doesn't say whose)
    if (!m.limited) {
      const full = SLOTS.find((k) => m[k] && m[k].utilization >= 1 && m[k].resets_at * 1000 >= (m.limited_until ?? Infinity));
      const by = m.limited_by ?? full ?? "unknown";
      if (m.limited_until && holds(m, now).some((x) => x.until === m.limited_until && x.guessed)) guessed.add(by);
      m.limited = m.limited_until ? { [by]: m.limited_until } : {};
    }
    const limited = m.limited;
    const get = (k: string) => (isSlot(k) ? m[k] : others[k]);
    const put = (k: string, w?: Window) => { if (isSlot(k)) { if (w) { m[k] = w; if (k === "five_hour") delete m.noFive; m.heard = { ...m.heard, [k]: now }; } else { delete m[k]; if (m.heard) delete m.heard[k]; } } else if (w) others[k] = w; else delete others[k]; };
    const free = (k: string) => { delete limited[k]; guessed.delete(k); };
    /** (with the last window known to be refused goes what was guessed) */
    const allowed = (k: string) => { const was = !!limited[k]; free(k); if (was && Object.keys(limited).every((x) => x === "guess")) free("guess"); };
    const drop = (k: string) => { put(k); free(k); };
    /** …its reset known, and all of it used: that says until when, whatever told it */
    const usedUp = (k: string) => { const w = get(k); return !!w && w.utilization >= 1 && w.resets_at * 1000 > now; };

    const settled = () => {
      if (guessed.size) m.guessed = [...guessed]; else delete m.guessed;
      const latest = Object.keys(limited).reduce<string | undefined>((a, b) => (a !== undefined && limited[a] >= limited[b] ? a : b), undefined);
      delete m.limited_until; delete m.limited_by;
      if (latest !== undefined) { m.limited_until = limited[latest]; if (latest !== "unknown" && latest !== "guess") m.limited_by = latest; }
      this.save();
    };

    // (none, so what was kept of one, a refusal too, is no more: a subscription can lose its 5-hour limit)
    if (info.none === true && info.rateLimitType === "five_hour") { drop("five_hour"); m.noFive = true; return settled(); }
    // (one model's own week, as get_usage says it)
    if (typeof info.model === "string" && u !== undefined && okAt) {
      const all: Record<string, Window> = { ...m.models, [info.model]: { utilization: u, resets_at: at } };
      m.models = Object.fromEntries(Object.entries(all).filter(([, w]) => w.resets_at * 1000 > now).slice(-20));
      return this.save();
    }
    const type = String(info.rateLimitType), place: string | undefined = isSlot(info.place) ? info.place : undefined;
    // (one model's week is beside the whole week, whose numbers it says nothing of)
    const model = MODEL_WEEK.test(type) ? type : null;
    let name = isSlot(type) || /^minutes_\d+$/.test(type) ? type : null;
    if (place && info.unsaid) name = named.includes(place) ? `unknown_${place}` : place;
    else if (place && name) {
      // (what came in this place before, its length not said, was this window)
      drop(`unknown_${place}`);
      if (name !== place && !named.includes(place)) drop(place);
      // (…and what came in the other isn't)
      if (name !== place && isSlot(name) && !named.includes(name)) {
        const k = `unknown_${name}`;
        put(k, get(name));
        if (limited[name]) { limited[k] = limited[name]; if (guessed.has(name)) guessed.add(k); }
        drop(name);
      }
    }
    if (name && isSlot(name) && !info.unsaid && !named.includes(name)) named.push(name);

    if (info.status === "rejected") {
      // (as the program says it, to the second; what it doesn't say is a guess)
      const ahead = okAt && at * 1000 > now, k = model ?? name ?? (okAt ? "unknown" : "guess"), until = ahead ? at * 1000 : now + (okAt ? 60_000 : FIVE_HOURS_MS);
      // (a guess is for want of anything said: none beside a limit whose reset was, nor a window that's used up)
      if (k === "guess" ? !Object.keys(limited).some((x) => !guessed.has(x) && limited[x] > now) && ![...SLOTS, ...Object.keys(others)].some(usedUp) : k !== "unknown" || until >= (limited[k] ?? 0)) {
        limited[k] = until;
        if (ahead) { guessed.delete(k); free("guess"); } else guessed.add(k);
      }
      if (name && okAt) put(name, { utilization: 1, resets_at: at });
    } else if (model) {
      if (/^allowed/.test(String(info.status))) allowed(model);
    } else if (name) {
      if (/^allowed/.test(String(info.status))) {
        allowed(name);
        if (name === "five_hour") free("guess");
      }
      const old = get(name);
      // (a new week that began early is a new one for each model too)
      if (name === "seven_day" && old && u !== undefined && u < old.utilization && okAt && at - old.resets_at > 3600) for (const k of Object.keys(limited)) if (MODEL_WEEK.test(k)) free(k);
      if (u !== undefined && okAt) put(name, { utilization: u, resets_at: at });
      // (no reset said: the one known holds while no less is used than before; less is a new window)
      else if (u !== undefined && info.resetsAt == null) put(name, old && u >= old.utilization ? { ...old, utilization: u } : undefined);
      // (allowed, and how much is used not said: no longer used up)
      else if (u === undefined && old && old.utilization >= 1 && !limited[name]) put(name);
    }
    // (so a guess goes as an answer of any kind says when a window that's used up resets: also what was guessed of it. One
    //  that doesn't say when takes none away, whatever was known of that window before)
    if (name && okAt && usedUp(name)) { free("guess"); if (guessed.has(name)) free(name); }
    if (info.status === "rejected" || (name && u !== undefined && (okAt || info.resetsAt == null))) m.seen = now;
    for (const k of Object.keys(others)) if (others[k].resets_at * 1000 <= now) delete others[k];
    for (const k of Object.keys(limited)) if (limited[k] <= now) free(k);
    settled();
  }
  /** A turn's 5-hour share, as a sample (the window's utilization at its end minus at its start, same window). */
  sample(x: number) { if (Number.isFinite(x) && x >= 0 && x <= 1) { this.samples.push(x); this.samples = this.samples.slice(-200); this.save(); } }
  five(id: string): Window | undefined { return this.members.find((m) => m.id === id)?.five_hour; }
}
