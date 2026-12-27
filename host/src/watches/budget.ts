// The host's wake budget (P7). A watch or a sensor costs nearly nothing while it waits; what costs the person is a turn
// their agent starts on its own. So the host counts WAKES (each message from a watch, a sensor or a schedule that starts
// or joins a turn) over a rolling 24 hours, and holds what's past the budget, never drops it.
//   - The host's budget: 2,000 a day (agents working on a project together use well over 1,000), or a number the person
//     sets instead; "raise" adds 1,000 for the next 24 hours. Only the person changes it (the sensor.budget verb).
//   - Each conversation's fair share: the budget ÷ the conversations with something live. Once half of the budget is
//     used, one that had 3× its share waits, so a watch gone wild can't take what the others need; the host's budget is
//     the hard line.
//   - Past either, the wake is held by the caller (watches.ts), shown as held, and sent once there's room.
// Kept in <host>/watches/budget.json (a versioned state file; a failed write leaves the budget as it was in memory too).
import { readState, type StateFormat, writeState } from "../state-file.ts";

const DAY = 86_400_000;
export const BUDGET = { base: 2000, raise: 1000, burst: 3, min: 1, max: 100_000 };
/** n: wakes counted together (one conversation's within a minute of the first, `from`), so a big budget's count is never
 *  cut; `at`: the last of them, so they count until a day after it (never early; the first at most a minute long) */
type Wake = { at: number; chat: string; n?: number; from?: number };
/** last: each conversation's last wake counted, by its message's id: one counted again after a crash counts once */
type State = { daily: number | null; raises: { at: number; n: number }[]; wakes: Wake[]; last?: Record<string, string> };
/** how many conversations' last wakes are kept */
const MAX_LAST = 2000;
const isNum = (x: unknown) => typeof x === "number" && Number.isFinite(x);
export const BUDGET_STATE: StateFormat<State> = {
  name: "wake budget", version: 1, initial: () => ({ daily: null, raises: [], wakes: [] }),
  check: (d: any) => {
    if (!d || typeof d !== "object") throw new Error("not an object");
    if (d.daily !== null && !(Number.isSafeInteger(d.daily) && d.daily >= BUDGET.min && d.daily <= BUDGET.max)) throw new Error("daily isn't a budget");
    if (!Array.isArray(d.raises) || !d.raises.every((r: any) => r && isNum(r.at) && isNum(r.n))) throw new Error("raises aren't a list of raises");
    if (!Array.isArray(d.wakes) || !d.wakes.every((w: any) => w && isNum(w.at) && typeof w.chat === "string" && (w.n === undefined || (Number.isSafeInteger(w.n) && w.n > 0)) && (w.from === undefined || isNum(w.from)))) throw new Error("wakes aren't a list of wakes");
    const last = d.last ?? {};
    if (typeof last !== "object" || Array.isArray(last) || !Object.values(last).every((x) => typeof x === "string")) throw new Error("last isn't wakes' ids");
    // (a count an older host saved says only when its first wake was: its last may have been up to a minute later)
    const wakes = d.wakes.map((w: Wake) => ((w.n ?? 1) > 1 && w.from === undefined ? { ...w, from: w.at, at: w.at + 60_000 } : w));
    return { daily: d.daily, raises: d.raises, wakes, last };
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
    return { daily: s.daily, raises: s.raises.filter((r) => t - r.at < DAY), wakes: s.wakes.filter((w) => t - w.at < DAY), last: s.last };
  }
  // (on disk first; memory follows only what was written)
  private commit(next: State) { writeState(this.o.file, BUDGET_STATE, next); this.st = next; }

  /** The host's budget now: the person's number or the formula, plus the raises of the last 24 hours. */
  limit(): number {
    const s = this.pruned(this.st);
    return (s.daily ?? BUDGET.base) + s.raises.reduce((n, r) => n + r.n, 0);
  }
  used(chat?: string) { let n = 0; for (const w of this.pruned(this.st).wakes) if (!chat || w.chat === chat) n += w.n ?? 1; return n; }
  /** A conversation's fair share (the budget ÷ the conversations with something live, this one counted). */
  share(chat: string) { const a = new Set(this.o.active()); a.add(chat); return this.limit() / a.size; }
  /** Has this conversation had more than its part, now that half of the budget is gone? */
  private over(chat: string) { return 2 * this.used() >= this.limit() && this.used(chat) >= BUDGET.burst * this.share(chat); }
  /** May a wake for this conversation go now? Under the host's budget, and not over its part. */
  room(chat: string) { return this.used() < this.limit() && !this.over(chat); }
  /** Why a conversation's wakes are held, or "". */
  why(chat: string) {
    if (this.used() >= this.limit()) return `this host's wake budget is used (${this.used()} of ${this.limit()} in 24 hours)`;
    if (this.over(chat)) return `this conversation used ${this.used(chat)} wakes in 24 hours, ${BUDGET.burst}× its share`;
    return "";
  }
  /** Is this wake (its message's id) the conversation's last one counted, in the last 24 hours? */
  paid(chat: string, id: string) { return this.st.last?.[chat] === id && this.used(chat) > 0; }
  /** A wake was sent at `at` (counted, once for its message's `id`: the conversation's last one said again, after a crash
   *  or because it went again, is counted at the time said now). Its count is best effort: a failed write is logged,
   *  never a reason to hold the wake. */
  record(chat: string, id?: string, at = this.now()) {
    const s = this.pruned(this.st), t = this.now(), wakes = [...s.wakes];
    if (id !== undefined && s.last?.[chat] === id) {
      const i = wakes.findLastIndex((w) => w.chat === chat), n = wakes[i]?.n ?? 1;
      if (n > 1) wakes[i] = { ...wakes[i], n: n - 1 }; else if (i >= 0) wakes.splice(i, 1);
    }
    // (a conversation's wakes within a minute: one entry with a count (the file stays small however big the budget))
    const last = wakes.at(-1), from = last?.from ?? last?.at ?? 0;
    if (t - at < DAY) {
      if (last && last.chat === chat && at >= from && at - from < 60_000) wakes[wakes.length - 1] = { ...last, from, at: Math.max(last.at, at), n: (last.n ?? 1) + 1 };
      else wakes.push({ at, chat });
    }
    const { [chat]: _, ...others } = s.last ?? {};
    const next = { ...s, wakes, last: id === undefined ? s.last : Object.fromEntries([...Object.entries(others), [chat, id]].slice(-MAX_LAST)) };
    try { this.commit(next); }
    catch (e) { this.st = next; this.o.log?.(`[budget] a wake couldn't be counted on disk: ${(e as Error).message}`); }
  }
  /** The person's: a daily number (null: the formula again), or +1,000 for 24 hours. Throws if it can't be written. */
  set(p: { daily?: number | null; raise?: boolean }) {
    const s = this.pruned(this.st);
    let daily = s.daily;
    if (p.daily !== undefined) {
      if (p.daily !== null && !(Number.isSafeInteger(p.daily) && p.daily >= BUDGET.min && p.daily <= BUDGET.max)) throw new Error(`a daily budget is a whole number from ${BUDGET.min} to ${BUDGET.max}, or null`);
      daily = p.daily;
    }
    this.commit({ daily, raises: p.raise ? [...s.raises, { at: this.now(), n: BUDGET.raise }] : s.raises, wakes: s.wakes, last: s.last });
  }
  /** `raised`: how much of the limit was allowed for 24 hours, on top of the daily number. */
  view() { const s = this.pruned(this.st), limit = this.limit(); return { limit, used: this.used(), daily: s.daily, raised: limit - (s.daily ?? BUDGET.base), formula: `${BUDGET.base} a day` }; }
}
