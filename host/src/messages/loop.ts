// A loop, seen by what is said: two agents that send each other the same words, apart from numbers, over and over. LOOP times
// within an hour from one, with answers that are the same too, and THOSE words wait: 10 minutes, then 20, 40, and an hour at
// most. They go by themselves, and nothing is refused. Anything else that either of the two writes goes at once, also past the
// ones that wait, and then those words go too, until they have gone round so often again. Each has to answer the one before, one
// after the other, and nothing else may have been said between the two meanwhile: in doubt it goes, and the person is told. A count
// alone is never a loop: work reported in the same words ("pack 7 done") goes on as long as it isn't answered in the same words each
// time as well.
//   - Round three agents or more it's the same: what one sends waits once its words have gone to the next, that one's to the one
//     after, and so on back to it, 20 times within an hour in the same words, each time once the last is back. So what goes in
//     batches, all of one and then all of the next, is none; and one where several go round at a time is seen later.
//   - Each computer looks at what its own agents send, and counts what comes from another one's for that. So a loop between
//     two computers is slowed by either, also where the other has an older Sagebrush. What two agents of another computer say
//     to each other isn't seen here: they count as one step of a ring.
// What is kept is a hash of each text, never the text (messages/rates.json).
export const LOOP = 20;
const MIN = 60_000, HOUR = 60 * MIN;
export const WAITS = [10 * MIN, 20 * MIN, 40 * MIN, HOUR];
/** texts kept from one to another, the latest */
const SEEN = 200;
type Rest = { n: number; at: number; until: number; /** the answer that came each time; "": it goes round more than two */ to: string; /** …then the rest of the way: who to whom, and the words */ ring?: [string, string][] };
/** what one agent sent another in the last hour (when, and the hash of its words), and which words of it wait */
export type Said = { seen: [number, string][]; rest?: Record<string, Rest> };
export type Loops = Record<string, Said>;
const isNum = (x: unknown) => typeof x === "number" && Number.isFinite(x);
export const isLoops = (d: any): d is Loops => !!d && typeof d === "object" && !Array.isArray(d) && Object.values(d).every((s: any) => s && Array.isArray(s.seen) && s.seen.every((x: any) => Array.isArray(x) && isNum(x[0]) && typeof x[1] === "string")
  && (s.rest === undefined || (s.rest && typeof s.rest === "object" && Object.values(s.rest).every((r: any) => r && Number.isSafeInteger(r.n) && r.n >= 0 && r.n < WAITS.length && isNum(r.at) && isNum(r.until) && typeof r.to === "string" && (r.ring === undefined || (Array.isArray(r.ring) && r.ring.every((e: any) => Array.isArray(e) && typeof e[0] === "string" && typeof e[1] === "string")))))));
/** The words of a text, whatever its numbers, spaces and capitals. */
export const wordsOf = (t: string) => t.toLowerCase().replace(/\d+(?:[.,:]\d+)*/g, "#").replace(/\s+/g, " ").trim();
/** Whether one that's held waits for this now. (A clock set back never makes it wait longer than the longest.) */
export const rests = (m: { notBefore?: number }, t: number) => m.notBefore !== undefined && m.notBefore > t && m.notBefore - t <= HOUR;

/** who writes, of "who>whom", and to whom */
const ends = (key: string): [string, string] => { const i = key.indexOf(">"); return [key.slice(0, i), key.slice(i + 1)]; };
/** the most steps of a ring that is looked for */
const RING_MOST = 50;

/** placeOf: which other computer an agent is on; null: this one */
export function openLoops(saved: Loops | undefined, hash: (s: string) => string, placeOf: (id: string) => string | null = () => null) {
  const all = new Map<string, Said>(Object.entries(saved ?? {}));
  const near = (t: number, at: number, ms = HOUR) => Math.abs(t - at) < ms;
  const lately = (key: string, t: number) => (all.get(key)?.seen ?? []).filter(([at]) => near(t, at));
  /** The way that the words w of from's to `to` come back to it: who to whom, and in which words. null: they don't. sure: nothing
   *  else was said on that way in between. */
  function ring(from: string, to: string, w: string, t: number): { way: [string, string][]; sure: boolean } | null {
    type Step = { key: string; word: string; a: string; b: string; at: number[] };
    const steps: Step[] = [];
    for (const [key, s] of all) {
      const by = new Map<string, number[]>(); for (const [at, x] of s.seen) if (near(t, at)) by.set(x, [...(by.get(x) ?? []), at]);
      const [a, b] = ends(key); for (const [word, at] of by) if (at.length >= LOOP) steps.push({ key, word, a, b, at });
    }
    /** one goes, one comes, one goes…: no way round without it */
    const turns = (x: number[], y: number[]) => { let n = 0, last = 0; for (const [, who] of [...x.map((at) => [at, 1]), ...y.map((at) => [at, 2])].sort((p, q) => p[0] - q[0] || p[1] - q[1])) if (who !== last) { n++; last = who; } return n >= 2 * LOOP - 1; };
    /** how often it went all the way, one after the other: the first step, the next one after that, … and the first again once the last was */
    const times = (l: number[][]) => {
      const a = l.map((x) => [...x].sort((p, q) => p - q)), i = a.map(() => 0); let t = -Infinity;
      for (let n = 0; ; n++) for (let k = 0; k < a.length; k++) { while (i[k] < a[k].length && a[k][i[k]] < t) i[k]++; if (i[k] === a[k].length) return n; t = a[k][i[k]++]; }
    };
    let doubt: { way: [string, string][]; sure: boolean } | null = null;
    const begin = steps.find((s) => s.key === `${from}>${to}` && s.word === w); if (!begin) return null;
    const seen = new Set([begin]); let ways: { last: Step; way: Step[] }[] = [{ last: begin, way: [] }];
    for (let n = 1; n < RING_MOST && ways.length; n++) {
      const next: typeof ways = [];
      for (const { last, way } of ways) for (const s of steps) {
        if (seen.has(s)) continue;
        const there = placeOf(last.b);
        if (s.a !== last.b && !(there !== null && placeOf(s.a) === there) || !turns(last.at, s.at)) continue;
        const on = [...way, s];
        if (s.b === from) {
          const round = [begin, ...on]; if (times(round.map((x) => x.at)) < LOOP) continue;
          const other = Math.max(-Infinity, ...round.flatMap((x) => lately(x.key, t).filter(([, y]) => !round.some((z) => z.key === x.key && z.word === y)).map(([at]) => at)));
          const way = on.map((x): [string, string] => [x.key, x.word]);
          if (times(round.map((x) => x.at.filter((at) => at > other))) >= LOOP) return { way, sure: true };
          doubt ??= { way, sure: false }; continue;
        }
        seen.add(s); next.push({ last: s, way: on });
      }
      ways = next;
    }
    return doubt;
  }
  const id = (text: string) => hash(wordsOf(text)).slice(0, 16);
  return {
    /** Until when this text of one agent's to another waits; first: it's the first that does. null: it goes now. round: the agents
     *  it goes round, where they're more than those two. doubt: the same words went round so often, but others were said in between: it goes, and the person is told. count: once it's taken. */
    look(from: string, to: string, text: string, t: number): { until: number | null; first: boolean; round?: string[]; doubt?: true; count(): void } {
      const a = `${from}>${to}`, b = `${to}>${from}`, w = id(text), mine = lately(a, t), was = all.get(a)?.rest?.[w];
      let rest: Rest | undefined, first = false, maybe: [string, string][] | undefined; const direct = (way: [string, string][]) => way[0][0] === b;
      // (one of these words waits: this goes with it)
      if (was && was.until > t && was.until - t <= HOUR) rest = was;
      else {
        // (they waited, and nothing else was said since: the next wait is longer)
        const on = was && near(t, was.until, 2 * HOUR) && !(all.get(a)?.seen ?? []).some(([at, x]) => at > was.at && x !== w) && !(all.get(b)?.seen ?? []).some(([at, x]) => at > was.at && x !== was.to && !was.ring)
          && !(was.ring ?? []).some(([k, word]) => (all.get(k)?.seen ?? []).some(([at, x]) => at > was.at && x !== word));
        first = !on;
        const found = !on && mine.filter(([, x]) => x === w).length >= LOOP ? ring(from, to, w, t) : null, way = on ? was.ring : found && !direct(found.way) ? found.way : undefined;
        if (found && !found.sure) maybe = found.way;
        if (on || found?.sure) {
          const n = on ? Math.min(was.n + 1, WAITS.length - 1) : 0;
          rest = { n, at: t, until: t + WAITS[n], to: on ? was.to : way ? "" : found!.way[0][1], ...(way ? { ring: way } : {}) };
        }
      }
      const more = rest ? rest.ring : maybe && !direct(maybe) ? maybe : undefined;
      return { until: rest?.until ?? null, first: !!rest && first, ...(more ? { round: [...new Set([from, to, ...more.flatMap(([k]) => ends(k))])] } : {}), ...(maybe && !rest ? { doubt: true as const } : {}), count: () => {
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
