// The host's wake budget (P7). A watch or a sensor costs nearly nothing while it waits; what costs the person is a turn
// their agent starts on its own. So the host counts WAKES (each message from a watch, a sensor or a schedule that starts
// or joins a turn) over a rolling 24 hours, and holds what's past the budget, never drops it.
//   - By itself the host sets no number that holds wakes: how many turns begin without the person is counted for all that
//     begins them (chats/turn-rate.ts), and past that they come together, never not at all.
//   - A number the person sets is kept to: what's past it waits. "raise" adds 1,000 for the next 24 hours. Only the person
//     changes it (the sensor.budget verb).
//   - With such a number each conversation has its fair share: the budget ÷ the conversations with something live. Once half of
//     the budget is used, one that had 3× its share waits, so a watch gone wild can't take what the others need.
//   - Each chat with an open model that's paid for by use (paidByUse) has a second daily limit within this one.
//   - Past a limit, the wake is held by the caller (watches.ts), shown as held, and sent once there's room. The person and
//     the agent are told so, once a day for each limit, with what most of the conversation's wakes came from (`by`).
// Kept in <host>/watches/budget.json (a versioned state file; a failed write leaves the budget as it was in memory too).
import { readState, type StateFormat, writeState } from "../state-file.ts";
import { ALL } from "../chats/turn-rate.ts";
import type { Spent } from "./held.ts";

const DAY = 86_400_000, QUARTER = 900_000;
/** WakeBudget.times */
export type WakeTimes = { from: number; sources: string[]; chats: Record<string, [number, ...number[][]][]> };
/** base: shown where the person set none (turn-rate.ts ALL) */
export const BUDGET = { base: ALL, paidDaily: 100, reminderMinutes: 5, raise: 1000, burst: 3, min: 1, max: 100_000 };
/** n: wakes counted together (one conversation's within a minute of the first, `from`), so a big budget's count is never
 *  cut; `at`: the last of them, so they count until a day after it (never early; the first at most a minute long) */
type Wake = { at: number; chat: string; n?: number; from?: number; reminder?: number; /** how many of them each watch, sensor or other source had a part in (watches.ts sourceOf) */ by?: Record<string, number>;
  /** how many had exactly these causes, in the order they came, a space between (`record`): each wake is in one of them */ sets?: Record<string, number> };
const sourceIn = (cause: string) => cause.split(":")[1] ?? cause;
/** last: each conversation's last wake counted, by its message's id: one counted again after a crash counts once */
type State = { paidDaily?: number; daily: number | null; raises: { at: number; n: number }[]; wakes: Wake[]; last?: Record<string, string>; /** when each conversation was last told of each limit ("conversation/limit"; a paid chat's own with its number: a new one is said again) */ said?: Record<string, number> };
/** Which causes came together in how many of these wakes. An older host kept only in how many each source had a part: that
 *  says it where each had one source, or all had the same ones. */
function setsOf(w: Wake): [string, number][] {
  if (w.sets) return Object.entries(w.sets);
  const by = Object.entries(w.by ?? {}), n = w.n ?? 1;
  return by.every(([, k]) => k === n) && by.length ? [[by.map(([k]) => k).join(" "), n]] : by.reduce((m, [, k]) => m + k, 0) === n ? by : [];
}
/** how many conversations' last wakes are kept */
const MAX_LAST = 2000;
const validPaid = (n: number) => Number.isSafeInteger(n) && n >= BUDGET.paidDaily && n <= BUDGET.max;
const isNum = (x: unknown) => typeof x === "number" && Number.isFinite(x);
export const BUDGET_STATE: StateFormat<State> = {
  name: "wake budget", version: 1, initial: () => ({ daily: null, raises: [], wakes: [] }),
  check: (d: any) => {
    if (!d || typeof d !== "object") throw new Error("not an object");
    if (d.daily !== null && !(Number.isSafeInteger(d.daily) && d.daily >= BUDGET.min && d.daily <= BUDGET.max)) throw new Error("daily isn't a budget");
    if (d.paidDaily !== undefined && !validPaid(d.paidDaily)) throw new Error("invalid paid chat budget");
    if (!Array.isArray(d.raises) || !d.raises.every((r: any) => r && isNum(r.at) && isNum(r.n))) throw new Error("raises aren't a list of raises");
    if (!Array.isArray(d.wakes) || !d.wakes.every((w: any) => w && isNum(w.at) && typeof w.chat === "string" && (w.n === undefined || (Number.isSafeInteger(w.n) && w.n > 0)) && (w.from === undefined || isNum(w.from)) && (w.reminder === undefined || isNum(w.reminder)))) throw new Error("wakes aren't a list of wakes");
    if (!d.wakes.every((w: any) => w.by === undefined || (w.by && typeof w.by === "object" && Object.values(w.by).every((n) => Number.isSafeInteger(n))))) throw new Error("what wakes came from isn't counts");
    if (!d.wakes.every((w: any) => w.sets === undefined || (w.sets && typeof w.sets === "object" && Object.values(w.sets).every((n) => Number.isSafeInteger(n))))) throw new Error("the causes of wakes aren't counts");
    const said = d.said ?? {};
    if (typeof said !== "object" || Array.isArray(said) || !Object.values(said).every(isNum)) throw new Error("said isn't when limits were told of");
    const last = d.last ?? {};
    if (typeof last !== "object" || Array.isArray(last) || !Object.values(last).every((x) => typeof x === "string")) throw new Error("last isn't wakes' ids");
    // (a count an older host saved says only when its first wake was: its last may have been up to a minute later)
    const wakes = d.wakes.map((w: Wake) => ((w.n ?? 1) > 1 && w.from === undefined ? { ...w, from: w.at, at: w.at + 60_000 } : w));
    return { paidDaily: d.paidDaily, daily: d.daily, raises: d.raises, wakes, last, said };
  },
};

export type BudgetOptions = { file: string; /** this computer's name, for the person's lines */ place?: string; now?: () => number; active: () => string[]; costs?: (chat: string) => boolean; /** a line for the person, in the conversation */ notice?: (chat: string, text: string) => void; /** …and one for its agent, now or with its next turn */ tell?: (chat: string, text: string) => void; /** a source of wakes, in words */ called?: (source: string) => string; log?: (s: string) => void };

export class WakeBudget {
  private st: State;
  readonly now: () => number;
  constructor(private o: BudgetOptions) {
    this.now = o.now ?? Date.now;
    this.st = readState(o.file, BUDGET_STATE);
  }
  private pruned(s: State): State {
    const t = this.now();
    return { ...s, raises: s.raises.filter((r) => t - r.at < DAY), wakes: s.wakes.filter((w) => t - w.at < DAY) };
  }
  // (on disk first; memory follows only what was written)
  private commit(next: State) { writeState(this.o.file, BUDGET_STATE, next); this.st = next; }

  /** The host's budget now: the person's number or the formula, plus the raises of the last 24 hours. */
  limit(): number {
    const s = this.pruned(this.st);
    return (s.daily ?? BUDGET.base) + s.raises.reduce((n, r) => n + r.n, 0);
  }
  used(chat?: string) { let n = 0; for (const w of this.pruned(this.st).wakes) if (!chat || w.chat === chat) n += w.n ?? 1; return n; }
  private paidDaily() { return this.st.paidDaily ?? BUDGET.paidDaily; }
  costs(chat: string) { return this.o.costs?.(chat) ?? false; }
  private capped(chat: string) { return this.costs(chat) && this.used(chat) >= this.paidDaily(); }
  // One-off reminders and repeats set before a model change share this interval.
  nextReminder(chat: string) {
    if (!this.costs(chat)) return 0;
    const last = this.st.wakes.findLast((w) => w.chat === chat && w.reminder !== undefined);
    return last?.reminder === undefined ? 0 : last.reminder + BUDGET.reminderMinutes * 60_000;
  }
  /** What had a part in the most of a conversation's wakes in the last 24 hours, or null. */
  most(chat: string): { source: string; n: number } | null {
    const by = new Map<string, number>();
    for (const w of this.pruned(this.st).wakes) if (w.chat === chat) for (const [k, n] of Object.entries(w.by ?? {})) by.set(k, (by.get(k) ?? 0) + n);
    const top = [...by].sort((a, b) => b[1] - a[1])[0];
    return top ? { source: top[0], n: top[1] } : null;
  }
  /** …said, "" where that isn't known (they were counted by an older host). */
  private from(chat: string, whose: string) {
    const top = this.most(chat), all = this.used(chat);
    return top ? ` Of ${whose} ${all}, ${Math.min(top.n, all)} came from ${this.o.called?.(top.source) ?? top.source}.` : "";
  }
  private tellAgent(chat: string, why: string) {
    try { this.o.tell?.(chat, `[From this host (Sagebrush): ${why}, so nothing more wakes you by itself for now.${this.from(chat, "your")} What comes meanwhile waits, and reaches you as those 24 hours pass, or once the person allows more. If you don't need all of it, end that watch or sensor, or have it say less.]`); }
    catch (e) { this.o.log?.(`[budget] an agent couldn't be told of the wake limit: ${(e as Error).message}`); }
  }
  /** A limit holds a conversation's wakes: said once a day, also over restarts. */
  private say(chat: string) {
    const s = this.spent(chat);
    if (!s) return;
    const t = this.now(), own = s.of === "chat", key = `${chat}/${s.of}${own ? `/${s.limit}` : ""}`;
    if (t - (this.st.said?.[key] ?? -Infinity) < DAY || !this.o.notice && !this.o.tell) return;
    const said = Object.fromEntries(Object.entries(this.st.said ?? {}).filter(([, at]) => t - at < DAY));
    // (noted first: a host that can't write it says nothing, rather than the same at every try)
    try { this.commit({ ...this.st, said: { ...said, [key]: t } }); this.o.notice?.(chat, own
      ? `This chat reached its limit of ${s.limit} automatic wakes in 24 hours on a model that's paid for by use.${this.from(chat, "its")} Further wakes will wait. To change the limit, open Activity and choose “Paid OpenRouter wakes per chat” in ${this.o.place ? `${this.o.place}’s` : "the computer’s"} ⋯ menu.`
      : `Its agent isn't woken by itself for now: ${s.why}.${this.from(chat, "this chat's")} Further wakes wait. To allow more, open Activity.`); }
    catch (e) { this.o.log?.(`[budget] couldn't say that a wake limit is reached: ${(e as Error).message}`); return; }
    this.tellAgent(chat, s.why);
  }
  /** A conversation's fair share (the budget ÷ the conversations with something live, this one counted). */
  share(chat: string) { const a = new Set(this.o.active()); a.add(chat); return this.limit() / a.size; }
  /** Has this conversation had more than its part, now that half of the budget is gone? */
  private over(chat: string) { return 2 * this.used() >= this.limit() && this.used(chat) >= BUDGET.burst * this.share(chat); }
  /** May a wake for this conversation go now? Under the host's budget, and not over its part. */
  room(chat: string) {
    if (!this.spent(chat)) return true;
    this.say(chat);
    return false;
  }
  /** The limit that holds a conversation's wakes, in words too, or null: its own (a paid model's chat), the host's, or
   *  its share of the host's. */
  spent(chat: string): (Spent & { why: string }) | null {
    const used = this.used(), limit = this.limit(), its = this.used(chat);
    if (this.capped(chat)) return { of: "chat", used: its, limit: this.paidDaily(), why: `this chat's model is paid for by use, and it reached its limit of ${this.paidDaily()} wakes in 24 hours` };
    if (this.st.daily === null) return null;
    if (used >= limit) return { of: "host", used, limit, why: `${this.o.place ?? "the computer"}'s wake budget is used (${used} of ${limit} in 24 hours)` };
    if (this.over(chat)) return { of: "share", used: its, limit, why: `this conversation used ${its} wakes in 24 hours, ${BUDGET.burst}× its share` };
    return null;
  }
  /** Is this wake (its message's id) the conversation's last one counted, in the last 24 hours? */
  paid(chat: string, id: string) { return this.st.last?.[chat] === id && this.used(chat) > 0; }
  /** A wake was sent at `at` (counted, once for its message's `id`: the conversation's last one said again, after a crash
   *  or because it went again, is counted at the time said now). Its count is best effort: a failed write is logged,
   *  never a reason to hold the wake. causes: what came together in it, first the one that set it off, each
   *  "cause:source" (cause: end, quiet, news, script, time, other), for a sensor's or a schedule's with ":version"; a source
   *  alone where its cause isn't known. */
  record(chat: string, id?: string, at = this.now(), reminder = false, causes: readonly string[] = []) {
    const parts = [...new Set(causes)], set = parts.join(" "), sources = [...new Set(parts.map(sourceIn))];
    const s = this.pruned(this.st), t = this.now(), wakes = [...s.wakes];
    const retry = id !== undefined && s.last?.[chat] === id;
    if (retry) {
      const i = wakes.findLastIndex((w) => w.chat === chat), n = wakes[i]?.n ?? 1;
      const less = Object.fromEntries(Object.entries(wakes[i]?.by ?? {}).map(([k, m]) => [k, m - (sources.includes(k) ? 1 : 0)] as const).filter(([, m]) => m > 0));
      const sets = Object.fromEntries(Object.entries(wakes[i]?.sets ?? {}).map(([k, m]) => [k, m - (k === set ? 1 : 0)] as const).filter(([, m]) => m > 0));
      if (n > 1) wakes[i] = { ...wakes[i], n: n - 1, ...(wakes[i].by ? { by: less } : {}), ...(wakes[i].sets ? { sets } : {}) }; else if (i >= 0) wakes.splice(i, 1);
    }
    // (a conversation's wakes within a minute, of one quarter of an hour (`times`): one entry with a count (the file stays
    //  small however big the budget))
    const last = wakes.at(-1), from = last?.from ?? last?.at ?? 0;
    if (t - at < DAY) {
      if (last && last.chat === chat && at >= from && at - from < 60_000 && Math.floor(at / QUARTER) === Math.floor(from / QUARTER)) wakes[wakes.length - 1] = { ...last, from, at: Math.max(last.at, at), n: (last.n ?? 1) + 1 };
      else wakes.push({ at, chat });
      const counted = wakes.at(-1)!;
      if (set) { counted.by = { ...counted.by, ...Object.fromEntries(sources.map((k) => [k, (counted.by?.[k] ?? 0) + 1])) }; counted.sets = { ...counted.sets, [set]: (counted.sets?.[set] ?? 0) + 1 }; }
      if (reminder) counted.reminder = at;
    }
    const { [chat]: _, ...others } = s.last ?? {};
    const next = { ...s, wakes, last: id === undefined ? s.last : Object.fromEntries([...Object.entries(others), [chat, id]].slice(-MAX_LAST)) };
    try { this.commit(next); }
    catch (e) { this.st = next; this.o.log?.(`[budget] a wake couldn't be counted on disk: ${(e as Error).message}`); }
    if (this.capped(chat)) this.say(chat);
  }
  /** When the last 24 hours' wakes were and what they came from, small, for the person's picture of them (it goes with
   *  every sensor.list): `chats` has each conversation's rows, one for each quarter of an hour with any, oldest first:
   *  [which quarter since 1970 less `from`, then for each set of causes that came together: [how many wakes had just these,
   *  then each cause's place in `sources`, first the one that set them off]]. Each wake is in one set; [n] alone: n of which
   *  it isn't known (an older host counted them). */
  times(): WakeTimes {
    const wakes = this.pruned(this.st).wakes, from = wakes.length ? Math.floor(Math.min(...wakes.map((w) => w.at)) / QUARTER) : 0;
    const place = new Map<string, number>(), per = new Map<string, Map<number, Map<string, number>>>();
    for (const w of wakes) {
      const q = Math.floor(w.at / QUARTER) - from, its = per.get(w.chat) ?? new Map<number, Map<string, number>>(), row = its.get(q) ?? new Map<string, number>();
      let left = w.n ?? 1;
      for (const [k, n] of setsOf(w)) { const x = Math.min(left, n); if (x > 0) row.set(k, (row.get(k) ?? 0) + x); left -= x; }
      if (left > 0) row.set("", (row.get("") ?? 0) + left);
      its.set(q, row); per.set(w.chat, its);
    }
    const at = (k: string) => { const i = place.get(k) ?? place.size; place.set(k, i); return i; };
    return { from, chats: Object.fromEntries([...per].map(([chat, its]) => [chat, [...its].sort((a, b) => a[0] - b[0]).map(([q, row]): [number, ...number[][]] => [q, ...[...row].map(([k, n]) => [n, ...(k ? k.split(" ").map(at) : [])])])])), sources: [...place.keys()] };
  }
  /** The person's: a daily number (null: the formula again), or +1,000 for 24 hours. Throws if it can't be written. */
  set(p: { paidDaily?: number; daily?: number | null; raise?: boolean }) {
    const s = this.pruned(this.st);
    let daily = s.daily;
    if (p.daily !== undefined) {
      if (p.daily !== null && !(Number.isSafeInteger(p.daily) && p.daily >= BUDGET.min && p.daily <= BUDGET.max)) throw new Error(`a daily budget is a whole number from ${BUDGET.min} to ${BUDGET.max}, or null`);
      daily = p.daily;
    }
    const paidDaily = p.paidDaily ?? s.paidDaily;
    if (paidDaily !== undefined && !validPaid(paidDaily)) throw new Error(`a paid chat budget is a whole number from ${BUDGET.paidDaily} to ${BUDGET.max}`);
    this.commit({ paidDaily, daily, raises: p.raise ? [...s.raises, { at: this.now(), n: BUDGET.raise }] : s.raises, wakes: s.wakes, last: s.last, said: s.said });
  }
  /** `raised`: how much of the limit was allowed for 24 hours, on top of the daily number. */
  view() { const s = this.pruned(this.st), limit = this.limit(); return { limit, paidDaily: this.paidDaily(), used: this.used(), daily: s.daily, raised: limit - (s.daily ?? BUDGET.base), formula: `${BUDGET.base} a day` }; }
}
