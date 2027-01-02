// How often agents' turns begin by themselves. What costs, and what an agent gone wild does harm with, is TURNS, not
// messages: so the host counts the turns that something other than the person began (another agent, a watch, a schedule, a
// program) over a rolling 24 hours, and never refuses anything for it.
//   - The numbers guard the person's money: they hold only for turns that are known to be paid by the piece (an API key, a model
//     that has a price). On a subscription, or while it isn't known, a turn counts for nothing and nobody waits for it. Which one
//     a turn is, is settled once its sign-in is chosen, and it stays so, whatever the agent runs on later.
//   - Up to EACH for one agent, and ALL on this computer, each begins at once. Both are the person's: other numbers, or none
//     (null), and "go on", which lifts one of them for a day. Kept in the same file (an older Sagebrush drops them: the usual numbers).
//   - Past that, what comes for that agent waits, and goes together, in its order: one turn every EVERY_MS. (Past ALL: so
//     for every agent.) What comes while it works goes into its turn, which begins none.
//   - An urgent message begins one all the same: URGENT_HOUR in any 60 minutes for the agent that is woken, whoever sends,
//     URGENT_FROM of them by one sender. The next urgent one goes with the others.
//   - An agent can have what isn't urgent collected (`every`: the collect tool): it begins at most one turn in that time, with all
//     that came. There's no such time unless the agent asks for one, and it's a year at most (EVERY_MAX).
//   - What the person writes begins its turn at once, and isn't counted.
// Kept in <host>/messages/turns.json, so a restart doesn't begin the count anew. Counted by tenths of an hour: a turn counts
// until its slice is a day old, so never too short.
import { readState, type StateFormat, writeState } from "../state-file.ts";

const DAY = 86_400_000, HOUR = 3_600_000, SLICE = 360_000;
export const EACH = 2000, ALL = 20_000, EVERY_MS = 600_000, URGENT_HOUR = 20, URGENT_FROM = 10, EVERY_MAX = 365 * DAY;
/** slices: [which one since 1970, how many turns began in it]; last: when the latest one did; urgent: those of the last hour
 *  that went though the agent was past its number, and by whom */
type One = { slices: [number, number][]; last: number; /** its agent wants a turn by itself at most so often (ms) */ every?: number; /** of those, the ones known to be paid by the piece (an older Sagebrush didn't say), and whether the latest is one */ paid?: [number, number][]; pays?: true; urgent?: { at: number; from: string }[] };
type State = { chats: Record<string, One>; /** the person's own numbers; null: none. What isn't here is the usual one */ limits?: { each?: number | null; all?: number | null }; /** till when one is lifted, by conversation; "": the computer's */ on?: Record<string, number> };
/** the largest number that can be asked for */
export const TURNS_MAX = 1_000_000;
const isLimit = (x: unknown): x is number | null => x === null || (Number.isSafeInteger(x) && (x as number) >= 1 && (x as number) <= TURNS_MAX);
const isNum = (x: unknown): x is number => typeof x === "number" && Number.isFinite(x);
export const TURNS_STATE: StateFormat<State> = {
  name: "count of turns", version: 1, initial: () => ({ chats: {} }),
  check: (d: any) => {
    if (!d || typeof d.chats !== "object" || !d.chats || Array.isArray(d.chats)) throw new Error("not {chats}");
    for (const c of Object.values(d.chats) as any[]) {
      if (!c || !isNum(c.last) || !Array.isArray(c.slices) || !c.slices.every((s: any) => Array.isArray(s) && s.length === 2 && Number.isSafeInteger(s[0]) && Number.isSafeInteger(s[1]) && s[1] > 0)) throw new Error("bad counts");
      if (c.paid !== undefined && !(Array.isArray(c.paid) && c.paid.every((s: any) => Array.isArray(s) && s.length === 2 && Number.isSafeInteger(s[0]) && Number.isSafeInteger(s[1]) && s[1] > 0))) throw new Error("bad counts");
      if (c.every !== undefined && !(isNum(c.every) && c.every > 0)) throw new Error("bad time between turns");
      // (a longer one than is taken now: as the longest)
      if (c.every > EVERY_MAX) c.every = EVERY_MAX;
      if (c.urgent !== undefined && !(Array.isArray(c.urgent) && c.urgent.every((u: any) => u && isNum(u.at) && typeof u.from === "string"))) throw new Error("bad urgent ones");
    }
    if (d.limits !== undefined && !(d.limits && typeof d.limits === "object" && [d.limits.each, d.limits.all].every((x: unknown) => x === undefined || isLimit(x)))) throw new Error("bad limits");
    if (d.on !== undefined && !(d.on && typeof d.on === "object" && !Array.isArray(d.on) && Object.values(d.on).every(isNum))) throw new Error("bad times");
    return d as State;
  },
};

export type TurnRateOptions = { file: string; now?: () => number; log?: (s: string) => void; /** other numbers (tests) */ limits?: Partial<{ each: number; all: number; everyMs: number; urgentHour: number; urgentFrom: number }>;
  /** whether this agent's turns are known to be paid by the piece, on what it runs on now. Asked before a turn, and once more when its sign-in is chosen. Without this: they are */ paid?: (chat: string) => boolean;
  /** one is past its number, or the computer is (chat: undefined): said once a day */ past?: (p: { chat?: string; n: number; limit: number; /** those that took most, the most first */ top: { chat: string; n: number }[] }) => void };
export type TurnRate = ReturnType<typeof openTurnRate>;

export function openTurnRate(o: TurnRateOptions) {
  const now = o.now ?? Date.now, log = o.log ?? (() => {});
  const usual = { each: EACH, all: ALL, everyMs: EVERY_MS, urgentHour: URGENT_HOUR, urgentFrom: URGENT_FROM, ...o.limits }, L: Omit<typeof usual, "each" | "all"> & { each: number | null; all: number | null } = { ...usual };
  let st: State = TURNS_STATE.initial(), writable = true, failed = false;
  // (one it can't read, of a newer version or damaged, is left as it is: counted afresh, and never written over)
  try { st = readState(o.file, TURNS_STATE); } catch (e) { writable = false; log(`[turns] the count of turns can't be read (${(e as Error).message}): counted afresh, the file left as it is`); }
  const chats = new Map<string, One>(Object.entries(st.chats)), said = new Map<string, number>();
  let own = { ...st.limits }; const on = new Map<string, number>(Object.entries(st.on ?? {}));
  const use = () => { L.each = own.each === undefined ? usual.each : own.each; L.all = own.all === undefined ? usual.all : own.all; };
  use();
  /** Whether the person lifted this one's number for now. (A clock that was set back never makes that longer than a day.) */
  const lifted = (key: string) => { const until = on.get(key), t = now(); return until !== undefined && t < until && until - t <= DAY; };
  // (a clock that was set back: what is dated later than now counts as of now, for a day at most)
  const lives = (slice: number, t: number) => t < (slice + 1) * SLICE + DAY && slice * SLICE < t + DAY;
  const tidy = (t: number) => {
    for (const [c, x] of chats) {
      x.slices = x.slices.filter(([s]) => lives(s, t));
      if (x.paid) { x.paid = x.paid.filter(([s]) => lives(s, t)); if (!x.paid.length) delete x.paid; }
      if (x.urgent) { x.urgent = x.urgent.filter((u) => Math.abs(t - u.at) < HOUR); if (!x.urgent.length) delete x.urgent; }
      if (!x.slices.length && !x.every) chats.delete(c);
    }
    for (const k of on.keys()) if (!lifted(k)) on.delete(k);
  };
  const sum = (l: [number, number][] | undefined) => { const t = now(); return (l ?? []).reduce((n, [s, k]) => n + (lives(s, t) ? k : 0), 0); };
  const count = (chat: string) => sum(chats.get(chat)?.slices);
  /** …those of them that are paid by the piece */
  const paid = (chat: string) => sum(chats.get(chat)?.paid);
  const add = (l: [number, number][], slice: number, n: 1 | -1) => { const its = l.find(([s]) => s === slice); if (its) its[1] += n; else if (n > 0) l.push([slice, n]); return l.filter(([, k]) => k > 0); };
  const pays = (chat: string) => { try { return o.paid ? o.paid(chat) : true; } catch { return false; } };
  const all = () => { let n = 0; for (const c of chats.keys()) n += paid(c); return n; };
  const over = (key: string, n: number, limit: number | null): limit is number => limit !== null && n >= limit && !lifted(key);
  const isPast = (chat: string) => pays(chat) && (over(chat, paid(chat), L.each) || over("", all(), L.all));
  const whole = (): State => ({ chats: Object.fromEntries(chats), ...(Object.keys(own).length ? { limits: own } : {}), ...(on.size ? { on: Object.fromEntries(on) } : {}) });
  const save = () => {
    if (!writable) return;
    try { writeState(o.file, TURNS_STATE, whole()); failed = false; }
    catch (e) { if (!failed) log(`[turns] the count of turns wasn't written (it goes on in memory): ${(e as Error).message}`); failed = true; }
  };
  const top = () => [...chats.keys()].map((chat) => ({ chat, n: paid(chat) })).filter((x) => x.n).sort((a, b) => b.n - a.n).slice(0, 3);
  const say = (key: string, p: Parameters<NonNullable<TurnRateOptions["past"]>>[0]) => {
    const t = now();
    if (Math.abs(t - (said.get(key) ?? -Infinity)) < DAY) return;
    said.set(key, t);
    try { o.past?.(p); } catch (e) { log(`[turns] that couldn't be said: ${(e as Error).message}`); }
  };
  /** Whether one of these senders' urgent messages may begin a turn now, though the agent is past its number. */
  const mayUrgent = (chat: string, from: readonly string[]) => {
    const t = now(), l = (chats.get(chat)?.urgent ?? []).filter((u) => Math.abs(t - u.at) < HOUR);
    return l.length < L.urgentHour ? from.find((f) => l.filter((u) => u.from === f).length < L.urgentFrom) : undefined;
  };
  const tell = (chat: string) => {
    const n = paid(chat), sum = all(), { each, all: most } = L;
    if (over(chat, n, each)) say(chat, { chat, n, limit: each, top: top() });
    if (over("", sum, most)) say("", { n: sum, limit: most, top: top() });
  };
  /** What the person chose, on disk before it holds; else nothing of it holds. */
  const choose = (change: () => void) => {
    if (!writable) throw new Error("the count of turns on this computer can't be read, so nothing can be changed in it");
    const was = { own, on: [...on] };
    try { change(); writeState(o.file, TURNS_STATE, whole()); }
    catch (e) { own = was.own; on.clear(); for (const [k, v] of was.on) on.set(k, v); throw e; }
    finally { use(); }
  };
  return {
    /** When a turn of its own may begin for this agent that the person didn't: 0, now; else then. urgent: who sent what is
     *  urgent of what it would be given. */
    wait(chat: string, urgent: readonly string[] = []): number {
      const past = isPast(chat), every = chats.get(chat)?.every ?? 0;
      if (!past && (!every || urgent.length)) return 0;
      const t = now(), last = chats.get(chat)?.last ?? 0, at = last + Math.max(every, past ? L.everyMs : 0);
      // (a clock that was set back never holds one for longer than the time between two)
      if (t >= at || last > t || past && mayUrgent(chat, urgent) !== undefined) return 0;
      return at;
    },
    /** How often its agent wants one at most (ms; 0: as it comes). Throws if it can't be kept. */
    every: (chat: string) => chats.get(chat)?.every ?? 0,
    setEvery(chat: string, ms: number) {
      if (ms > EVERY_MAX) throw new Error("minutes is at most 525,600, which is a year");
      const x = chats.get(chat) ?? { slices: [], last: 0 }, was = x.every;
      if (ms) x.every = ms; else delete x.every;
      chats.set(chat, x); save();
      if (failed || !writable) { if (was) x.every = was; else delete x.every; throw new Error("the disk can't be written now"); }
    },
    /** One began, that the person didn't. */
    begun(chat: string, urgent: readonly string[] = []) {
      const t = now(), before = isPast(chat), x: One = chats.get(chat) ?? { slices: [], last: 0 }, slice = Math.floor(t / SLICE), costs = pays(chat);
      // (counted as urgent only where it wouldn't have gone otherwise)
      const by = before && x.last <= t && t < x.last + L.everyMs ? mayUrgent(chat, urgent) : undefined;
      x.slices = add(x.slices, slice, 1);
      if (costs) { x.paid = add(x.paid ?? [], slice, 1); x.pays = true; } else delete x.pays;
      x.last = t;
      if (by !== undefined) x.urgent = [...(x.urgent ?? []), { at: t, from: by }];
      chats.set(chat, x); tidy(t); save();
      if (costs) tell(chat);
    },
    /** The sign-in of the latest one counted is chosen now: it's counted as what it runs on. */
    runsOn(chat: string) {
      const x = chats.get(chat), costs = pays(chat); if (!x || !!x.pays === costs) return;
      const l = add(x.paid ?? [], Math.floor(x.last / SLICE), costs ? 1 : -1);
      if (l.length) x.paid = l; else delete x.paid;
      if (costs) x.pays = true; else delete x.pays;
      save();
      if (costs) tell(chat);
    },
    count, all, past: isPast, limits: L,
    /** The person's choice: a number, null for none, undefined as it is. Throws if it can't be kept. */
    set(x: { each?: number | null; all?: number | null }) {
      for (const k of ["each", "all"] as const) if (x[k] !== undefined && !isLimit(x[k])) throw new Error(`${k}: a whole number from 1 to ${TURNS_MAX.toLocaleString("en-US")}, or null for none`);
      choose(() => { own = { ...own, ...(x.each !== undefined ? { each: x.each } : {}), ...(x.all !== undefined ? { all: x.all } : {}) }; });
      // (past the new one, it's said anew)
      said.clear();
    },
    /** The person lets one agent, or ("") the computer, go on past its number for a day; till when. Throws if it can't be kept. */
    goOn(key: string): number {
      const until = now() + DAY;
      choose(() => on.set(key, until)); said.delete(key);
      return until;
    },
    /** …as the person's page shows it. usual: the numbers without a choice. */
    shown: () => ({ each: L.each, all: L.all, usual: { each: usual.each, all: usual.all }, goesOn: [...on].filter(([k]) => lifted(k)).map(([k, until]) => ({ ...(k ? { conversation: k } : {}), until })) }),
    /** The conversation was removed. */
    forget(chat: string) { const was = on.delete(chat); if (chats.delete(chat) || was) save(); },
  };
}
