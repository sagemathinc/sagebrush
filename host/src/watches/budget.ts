// The host's wake budget (P7). A watch or a sensor costs nearly nothing while it waits; what costs the person is a turn
// their agent starts on its own. So the host counts WAKES (each message from a watch, a sensor or a schedule that starts
// or joins a turn) over a rolling 24 hours, and holds what's past the budget, never drops it.
//   - The host's budget: 50 a day plus 25 for each conversation with something live that can wake it, or a number the
//     person sets instead; "raise" adds 50 for the next 24 hours. Only the person changes it (the sensor.budget verb).
//   - Each conversation's fair share: the budget ÷ the conversations with something live. It may burst to 3× its share
//     while the host's budget has room; the host's budget is the hard line.
//   - Past either, the wake is held by the caller (watches.ts), shown as held, and sent once there's room.
// Kept in <host>/watches/budget.json (a versioned state file; a failed write leaves the budget as it was in memory too).
import { readState, type StateFormat, writeState } from "../state-file.ts";

const DAY = 86_400_000;
export const BUDGET = { base: 50, perChat: 25, raise: 50, burst: 3, min: 1, max: 100_000 };
/** n: wakes counted together (one conversation's within a minute of the first, `from`), so a big budget's count is never
 *  cut; `at`: the last of them, so they count until a day after it (never early; the first at most a minute long) */
type Wake = { at: number; chat: string; n?: number; from?: number };
type State = { daily: number | null; raises: { at: number; n: number }[]; wakes: Wake[] };
const isNum = (x: unknown) => typeof x === "number" && Number.isFinite(x);
export const BUDGET_STATE: StateFormat<State> = {
  name: "wake budget", version: 1, initial: () => ({ daily: null, raises: [], wakes: [] }),
  check: (d: any) => {
    if (!d || typeof d !== "object") throw new Error("not an object");
    if (d.daily !== null && !(Number.isSafeInteger(d.daily) && d.daily >= BUDGET.min && d.daily <= BUDGET.max)) throw new Error("daily isn't a budget");
    if (!Array.isArray(d.raises) || !d.raises.every((r: any) => r && isNum(r.at) && isNum(r.n))) throw new Error("raises aren't a list of raises");
    if (!Array.isArray(d.wakes) || !d.wakes.every((w: any) => w && isNum(w.at) && typeof w.chat === "string" && (w.n === undefined || (Number.isSafeInteger(w.n) && w.n > 0)) && (w.from === undefined || isNum(w.from)))) throw new Error("wakes aren't a list of wakes");
    return { daily: d.daily, raises: d.raises, wakes: d.wakes };
  },
};

export type BudgetOptions = { file: string; now?: () => number; active: () => string[]; log?: (s: string) => void };

export class WakeBudget {
  private st: State;
  readonly now: () => number;
  constructor(private o: BudgetOptions) {
    this.now = o.now ?? Date.now;
    this.st = readState(o.file, BUDGET_STATE);
  }
  private pruned(s: State): State {
    const t = this.now();
    return { daily: s.daily, raises: s.raises.filter((r) => t - r.at < DAY), wakes: s.wakes.filter((w) => t - w.at < DAY) };
  }
  // (on disk first; memory follows only what was written)
  private commit(next: State) { writeState(this.o.file, BUDGET_STATE, next); this.st = next; }

  /** The host's budget now: the person's number or the formula, plus the raises of the last 24 hours. */
  limit(): number {
    const s = this.pruned(this.st);
    return (s.daily ?? BUDGET.base + BUDGET.perChat * this.o.active().length) + s.raises.reduce((n, r) => n + r.n, 0);
  }
  used(chat?: string) { let n = 0; for (const w of this.pruned(this.st).wakes) if (!chat || w.chat === chat) n += w.n ?? 1; return n; }
  /** A conversation's fair share (the budget ÷ the conversations with something live, this one counted). */
  share(chat: string) { const a = new Set(this.o.active()); a.add(chat); return this.limit() / a.size; }
  /** May a wake for this conversation go now? Under the host's budget, and under 3× its share. */
  room(chat: string) { return this.used() < this.limit() && this.used(chat) < BUDGET.burst * this.share(chat); }
  /** Why a conversation's wakes are held, or "". */
  why(chat: string) {
    if (this.used() >= this.limit()) return `this host's wake budget is used (${this.used()} of ${this.limit()} in 24 hours)`;
    if (this.used(chat) >= BUDGET.burst * this.share(chat)) return `this conversation used ${this.used(chat)} wakes in 24 hours, ${BUDGET.burst}× its share`;
    return "";
  }
  /** A wake was sent (counted). Its count is best effort: a failed write is logged, never a reason to hold the wake. */
  record(chat: string) {
    const s = this.pruned(this.st), t = this.now(), last = s.wakes.at(-1);
    // (a conversation's wakes within a minute: one entry with a count (the file stays small however big the budget))
    const from = last?.from ?? last?.at ?? 0;
    const wakes = last && last.chat === chat && t - from < 60_000 ? [...s.wakes.slice(0, -1), { ...last, from, at: Math.max(last.at, t), n: (last.n ?? 1) + 1 }] : [...s.wakes, { at: t, chat }];
    try { this.commit({ ...s, wakes }); }
    catch (e) { this.st = { ...s, wakes }; this.o.log?.(`[budget] a wake couldn't be counted on disk: ${(e as Error).message}`); }
  }
  /** The person's: a daily number (null: the formula again), or +50 for 24 hours. Throws if it can't be written. */
  set(p: { daily?: number | null; raise?: boolean }) {
    const s = this.pruned(this.st);
    let daily = s.daily;
    if (p.daily !== undefined) {
      if (p.daily !== null && !(Number.isSafeInteger(p.daily) && p.daily >= BUDGET.min && p.daily <= BUDGET.max)) throw new Error(`a daily budget is a whole number from ${BUDGET.min} to ${BUDGET.max}, or null`);
      daily = p.daily;
    }
    this.commit({ daily, raises: p.raise ? [...s.raises, { at: this.now(), n: BUDGET.raise }] : s.raises, wakes: s.wakes });
  }
  view() { return { limit: this.limit(), used: this.used(), daily: this.pruned(this.st).daily, formula: `${BUDGET.base} + ${BUDGET.perChat} for each conversation with something live` }; }
}
