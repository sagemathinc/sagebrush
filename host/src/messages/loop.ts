// A loop, seen by what is said: two agents that send each other the same words, apart from numbers, over and over. LOOP times
// within an hour from one, with answers that are the same too, and THOSE words wait: 10 minutes, then 20, 40, and an hour at
// most. They go by themselves, and nothing is refused. Anything else that either of the two writes goes at once, also past the
// ones that wait, and has the waits begin at 10 minutes again. A count alone is never a loop: work reported in the same
// words ("pack 7 done") goes on as long as it isn't answered in the same words each time as well.
//   - Each computer looks at what its own agents send, and counts what comes from another one's for that. So a loop between
//     two computers is slowed by either, also where the other has an older Sagebrush.
// What is kept is a hash of each text, never the text (messages/rates.json).
export const LOOP = 20;
const MIN = 60_000, HOUR = 60 * MIN;
export const WAITS = [10 * MIN, 20 * MIN, 40 * MIN, HOUR];
/** texts kept from one to another, the latest */
const SEEN = 200;
type Rest = { n: number; at: number; until: number; /** the answer that came each time */ to: string };
/** what one agent sent another in the last hour (when, and the hash of its words), and which words of it wait */
export type Said = { seen: [number, string][]; rest?: Record<string, Rest> };
export type Loops = Record<string, Said>;
const isNum = (x: unknown) => typeof x === "number" && Number.isFinite(x);
export const isLoops = (d: any): d is Loops => !!d && typeof d === "object" && !Array.isArray(d) && Object.values(d).every((s: any) => s && Array.isArray(s.seen) && s.seen.every((x: any) => Array.isArray(x) && isNum(x[0]) && typeof x[1] === "string")
  && (s.rest === undefined || (s.rest && typeof s.rest === "object" && Object.values(s.rest).every((r: any) => r && Number.isSafeInteger(r.n) && r.n >= 0 && r.n < WAITS.length && isNum(r.at) && isNum(r.until) && typeof r.to === "string"))));
/** The words of a text, whatever its numbers, spaces and capitals. */
export const wordsOf = (t: string) => t.toLowerCase().replace(/\d+(?:[.,:]\d+)*/g, "#").replace(/\s+/g, " ").trim();
/** Whether one that's held waits for this now. (A clock set back never makes it wait longer than the longest.) */
export const rests = (m: { notBefore?: number }, t: number) => m.notBefore !== undefined && m.notBefore > t && m.notBefore - t <= HOUR;

export function openLoops(saved: Loops | undefined, hash: (s: string) => string) {
  const all = new Map<string, Said>(Object.entries(saved ?? {}));
  const near = (t: number, at: number, ms = HOUR) => Math.abs(t - at) < ms;
  const lately = (key: string, t: number) => (all.get(key)?.seen ?? []).filter(([at]) => near(t, at));
  const id = (text: string) => hash(wordsOf(text)).slice(0, 16);
  return {
    /** Until when this text of one agent's to another waits; first: it's the first that does. null: it goes now. count: once it's
     *  taken. */
    look(from: string, to: string, text: string, t: number): { until: number | null; first: boolean; count(): void } {
      const a = `${from}>${to}`, b = `${to}>${from}`, w = id(text), mine = lately(a, t), was = all.get(a)?.rest?.[w];
      let rest: Rest | undefined, first = false;
      // (one of these words waits: this goes with it)
      if (was && was.until > t && was.until - t <= HOUR) rest = was;
      else {
        const answers = new Map<string, number>();
        for (const [, x] of lately(b, t)) answers.set(x, (answers.get(x) ?? 0) + 1);
        // (they waited, and nothing else was said since: the next wait is longer)
        const on = was && near(t, was.until, 2 * HOUR) && !(all.get(a)?.seen ?? []).some(([at, x]) => at > was.at && x !== w) && !(all.get(b)?.seen ?? []).some(([at, x]) => at > was.at && x !== was.to);
        const [to, times] = [...answers].reduce((m, x) => (x[1] > m[1] ? x : m), ["", 0]);
        first = !on;
        if (on || (mine.filter(([, x]) => x === w).length >= LOOP && times >= LOOP - 1)) {
          const n = on ? Math.min(was.n + 1, WAITS.length - 1) : 0;
          rest = { n, at: t, until: t + WAITS[n], to: on ? was.to : to };
        }
      }
      return { until: rest?.until ?? null, first: !!rest && first, count: () => {
        const s = all.get(a) ?? { seen: [] };
        all.set(a, { seen: [...s.seen, [t, w] as [number, string]].slice(-SEEN), ...(rest ? { rest: { ...s.rest, [w]: rest } } : s.rest ? { rest: s.rest } : {}) });
      } };
    },
    /** What's kept: nothing older than it's needed. */
    save(t: number): Loops {
      for (const [k, s] of all) {
        const rest = Object.fromEntries(Object.entries(s.rest ?? {}).filter(([, r]) => near(t, r.until, 2 * HOUR)));
        // (while words wait, what was said since is looked at however long ago)
        const since = Math.min(t - HOUR, ...Object.values(rest).map((r) => r.at)), seen = s.seen.filter(([at]) => at > since && at - t < HOUR);
        if (seen.length || Object.keys(rest).length) all.set(k, { seen, ...(Object.keys(rest).length ? { rest } : {}) }); else all.delete(k);
      }
      return Object.fromEntries(all);
    },
  };
}
