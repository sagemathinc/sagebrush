// How often agents' turns begin by themselves. What costs, and what an agent gone wild does harm with, is TURNS, not
// messages: so the host counts the turns that something other than the person began (another agent, a watch, a schedule, a
// program) over a rolling 24 hours, and never refuses anything for it.
//   - Up to EACH for one agent, and ALL on this computer, each begins at once.
//   - Past that, what comes for that agent waits, and goes together, in its order: one turn every EVERY_MS. (Past ALL: so
//     for every agent.) What comes while it works goes into its turn, which begins none.
//   - An urgent message begins one all the same: URGENT_HOUR in any 60 minutes for the agent that is woken, whoever sends,
//     URGENT_FROM of them by one sender. The next urgent one goes with the others.
//   - What the person writes begins its turn at once, and isn't counted.
// Kept in <host>/messages/turns.json, so a restart doesn't begin the count anew. Counted by tenths of an hour: a turn counts
// until its slice is a day old, so never too short.
import { readState, type StateFormat, writeState } from "../state-file.ts";

const DAY = 86_400_000, HOUR = 3_600_000, SLICE = 360_000;
export const EACH = 2000, ALL = 20_000, EVERY_MS = 600_000, URGENT_HOUR = 20, URGENT_FROM = 10;
/** slices: [which one since 1970, how many turns began in it]; last: when the latest one did; urgent: those of the last hour
 *  that went though the agent was past its number, and by whom */
type One = { slices: [number, number][]; last: number; urgent?: { at: number; from: string }[] };
type State = { chats: Record<string, One> };
const isNum = (x: unknown): x is number => typeof x === "number" && Number.isFinite(x);
export const TURNS_STATE: StateFormat<State> = {
  name: "count of turns", version: 1, initial: () => ({ chats: {} }),
  check: (d: any) => {
    if (!d || typeof d.chats !== "object" || !d.chats || Array.isArray(d.chats)) throw new Error("not {chats}");
    for (const c of Object.values(d.chats) as any[]) {
      if (!c || !isNum(c.last) || !Array.isArray(c.slices) || !c.slices.every((s: any) => Array.isArray(s) && s.length === 2 && Number.isSafeInteger(s[0]) && Number.isSafeInteger(s[1]) && s[1] > 0)) throw new Error("bad counts");
      if (c.urgent !== undefined && !(Array.isArray(c.urgent) && c.urgent.every((u: any) => u && isNum(u.at) && typeof u.from === "string"))) throw new Error("bad urgent ones");
    }
    return d as State;
  },
};

export type TurnRateOptions = { file: string; now?: () => number; log?: (s: string) => void; /** other numbers (tests) */ limits?: Partial<{ each: number; all: number; everyMs: number; urgentHour: number; urgentFrom: number }>;
  /** one is past its number, or the computer is (chat: undefined): said once a day */ past?: (p: { chat?: string; n: number; limit: number; /** those that took most, the most first */ top: { chat: string; n: number }[] }) => void };
export type TurnRate = ReturnType<typeof openTurnRate>;

export function openTurnRate(o: TurnRateOptions) {
  const now = o.now ?? Date.now, log = o.log ?? (() => {});
  const L = { each: EACH, all: ALL, everyMs: EVERY_MS, urgentHour: URGENT_HOUR, urgentFrom: URGENT_FROM, ...o.limits };
  let st: State = TURNS_STATE.initial(), writable = true, failed = false;
  // (one it can't read, of a newer version or damaged, is left as it is: counted afresh, and never written over)
  try { st = readState(o.file, TURNS_STATE); } catch (e) { writable = false; log(`[turns] the count of turns can't be read (${(e as Error).message}): counted afresh, the file left as it is`); }
  const chats = new Map<string, One>(Object.entries(st.chats)), said = new Map<string, number>();
  // (a clock that was set back: what is dated later than now counts as of now, for a day at most)
  const lives = (slice: number, t: number) => t < (slice + 1) * SLICE + DAY && slice * SLICE < t + DAY;
  const tidy = (t: number) => {
    for (const [c, x] of chats) {
      x.slices = x.slices.filter(([s]) => lives(s, t));
      if (x.urgent) { x.urgent = x.urgent.filter((u) => Math.abs(t - u.at) < HOUR); if (!x.urgent.length) delete x.urgent; }
      if (!x.slices.length) chats.delete(c);
    }
  };
  const count = (chat: string) => { const t = now(); return (chats.get(chat)?.slices ?? []).reduce((n, [s, k]) => n + (lives(s, t) ? k : 0), 0); };
  const all = () => { let n = 0; for (const c of chats.keys()) n += count(c); return n; };
  const isPast = (chat: string) => count(chat) >= L.each || all() >= L.all;
  const save = () => {
    if (!writable) return;
    try { writeState(o.file, TURNS_STATE, { chats: Object.fromEntries(chats) }); failed = false; }
    catch (e) { if (!failed) log(`[turns] the count of turns wasn't written (it goes on in memory): ${(e as Error).message}`); failed = true; }
  };
  const top = () => [...chats.keys()].map((chat) => ({ chat, n: count(chat) })).sort((a, b) => b.n - a.n).slice(0, 3);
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
  return {
    /** When a turn of its own may begin for this agent that the person didn't: 0, now; else then. urgent: who sent what is
     *  urgent of what it would be given. */
    wait(chat: string, urgent: readonly string[] = []): number {
      if (!isPast(chat)) return 0;
      const t = now(), last = chats.get(chat)?.last ?? 0, at = last + L.everyMs;
      // (a clock that was set back never holds one for longer than the time between two)
      if (t >= at || last > t || mayUrgent(chat, urgent) !== undefined) return 0;
      return at;
    },
    /** One began, that the person didn't. */
    begun(chat: string, urgent: readonly string[] = []) {
      const t = now(), before = isPast(chat), x = chats.get(chat) ?? { slices: [], last: 0 }, slice = Math.floor(t / SLICE), its = x.slices.find(([s]) => s === slice);
      // (counted as urgent only where it wouldn't have gone otherwise)
      const by = before && x.last <= t && t < x.last + L.everyMs ? mayUrgent(chat, urgent) : undefined;
      if (its) its[1]++; else x.slices.push([slice, 1]);
      x.last = t;
      if (by !== undefined) x.urgent = [...(x.urgent ?? []), { at: t, from: by }];
      chats.set(chat, x); tidy(t); save();
      const n = count(chat), sum = all();
      if (n >= L.each) say(chat, { chat, n, limit: L.each, top: top() });
      if (sum >= L.all) say("", { n: sum, limit: L.all, top: top() });
    },
    count, all, past: isPast, limits: L,
    /** The conversation was removed. */
    forget(chat: string) { if (chats.delete(chat)) save(); },
  };
}
