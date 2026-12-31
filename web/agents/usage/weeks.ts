// How fast the subscriptions of all the person's computers are used, for the Usage window (view.ts): what each computer
// noted of its sign-ins' weeks (usage.weeks, host/src/verbs/usage.ts), put together for each program and counted by the
// lines agents are told by too (agent-chat/week-rate.ts). Nothing of it is kept.
//   - A subscription signed in on several computers is one: they say the same `of` for it.
//   - A computer's times are by its own clock: they're moved by how far that is from this one's.
//   - One that can't say (not connected, or too old) is named with what it isn't counted in; what it said before stays.
import { type Rate, type Sub, weekRate } from "../../workspace/agent-chat/week-rate";
import { asker, type Computers } from "../window/computers";

const PROGRAMS: [string, string][] = [["claude", "Claude"], ["codex", "Codex"]];
export type Its = { agent: string; id: string; sub: Sub };
type Place = { name: string; asking?: true; its?: Its[]; no?: true };
const time = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v) && v > 0 && v < 8.64e15;

/** A computer's answer, as far as it has the shape expected, by this page's clock. */
export function weeksFrom(a: any, name: string, now = Date.now()): Its[] {
  if (!a || !time(a.now) || !Array.isArray(a.subs)) return [];
  const by = now - a.now, since = (time(a.since) ? a.since : a.now) + by;
  return a.subs.flatMap((s: any): Its[] => {
    if (!s || typeof s.agent !== "string" || typeof s.id !== "string") return [];
    const samples = (Array.isArray(s.samples) ? s.samples : []).filter((x: any) => Array.isArray(x) && time(x[0]) && typeof x[1] === "number" && x[1] >= 0 && x[1] <= 1 && time(x[2])).map(([t, used, resets]: number[]) => ({ t: Math.min(now, t + by), used, resets: resets + by }));
    return [{ agent: s.agent, id: s.id, sub: { name: s.id === "default" ? `${name}'s own` : s.id.slice(0, 64), since, samples, ...(typeof s.of === "string" && s.of ? { who: s.of } : {}), ...(time(s.limited) ? { limited: s.limited + by, ...(s.unsaid === true ? { unsaid: true as const } : {}) } : {}), ...(s.gone === true ? { gone: true as const } : {}), ...(time(s.failing) ? { failing: s.failing + by } : {}), ...(time(s.rose) ? { rose: s.rose + by } : {}) } }];
  });
}

/** A sign-in's number as it's told, in the window and in the menu's line (line.ts): of all the sign-ins of its subscription,
 *  on whatever computers. `its`: what each computer said last. */
export function numberOf(its: ReadonlyMap<string, readonly Its[]>, at: At, now = Date.now()) {
  const mine = its.get(at.place)?.find((x) => x.agent === at.agent && x.id === at.id && !x.sub.gone)?.sub;
  if (!mine) return undefined;
  const all = mine.who === undefined ? [mine] : [...its.values()].flat().filter((x) => x.agent === at.agent && x.sub.who === mine.who).map((x) => x.sub);
  return weekRate(all, now).subs[0];
}
export type Week = { program: string; /** none: nothing has been said yet */ rate?: Rate; /** which of its subscriptions (SubNow.i) the one asked for is */ here?: number };
/** A sign-in on a computer, by its id there; the subscription may be signed in on others too. */
export type At = { place: string; agent: string; id?: string };
export function openWeeks(o: Computers & { changed: () => void }) {
  const call = asker(o);
  let gen = 0, places = new Map<string, Place>();
  async function ask(id: string, dial: boolean) {
    const p = places.get(id), g = gen, r = o.hosts()?.find((x) => x.id === id);
    if (!p || !r || p.asking) return;
    // (one that isn't connected is dialed as the window opens, and not again and again after)
    if (!dial && !o.link(r).client) { p.no = true; return; }
    p.asking = true;
    const a = await call(id, "usage.weeks", {}, 30_000);
    if (g !== gen || places.get(id) !== p) return;
    p.asking = undefined;
    if ("ok" in a) { p.its = weeksFrom(a.ok, p.name); p.no = undefined; } else p.no = true;
    o.changed();
  }
  return {
    refresh(dial = false) {
      const l = o.hosts() ?? [];
      for (const id of places.keys()) if (!l.some((r) => r.id === id)) places.delete(id);
      for (const r of l) { const p = places.get(r.id); if (p) p.name = r.name; else places.set(r.id, { name: r.name }); void ask(r.id, dial); }
    },
    /** nothing of it stays */
    forget() { gen++; places = new Map(); },
    /** Each program that has a subscription on some computer; `has`: whether one is known otherwise, till they answered. */
    weeks(now: number, has: (program: string) => boolean, at?: At | null): Week[] {
      const its = [...places.values()].flatMap((p) => p.its ?? []), waits = [...places.values()].some((p) => p.asking && !p.its);
      return PROGRAMS.flatMap(([agent, program]): Week[] => {
        const subs = its.filter((x) => x.agent === agent).map((x) => x.sub);
        // (a subscription on several is the first of them that's signed in: week-rate.ts)
        const mine = at?.agent === agent && at.id !== undefined ? places.get(at.place)?.its?.find((x) => x.agent === agent && x.id === at.id && !x.sub.gone)?.sub : undefined;
        const i = !mine ? -1 : mine.who === undefined ? subs.indexOf(mine) : subs.findIndex((s) => s.who === mine.who && !s.gone);
        return subs.some((s) => !s.gone) ? [{ program, rate: weekRate(subs, now), ...(i >= 0 ? { here: i } : {}) }] : waits && has(program) ? [{ program }] : [];
      });
    },
    /** The computers whose subscriptions aren't in it, or as they were when last heard (till they answer again); `first`: not
     *  yet, they're being asked. */
    not: () => [...places.values()].filter((p) => p.no || (p.asking && !p.its)).map((p) => ({ name: p.name, before: !!p.its, first: !p.no })),
    /** whether this computer's are in it */
    in: (place: string) => !!places.get(place)?.its,
    /** what it's drawn from, to tell whether that changed */
    sig: () => [...places.values()].map((p) => [p.name, p.its, p.no, !!p.asking && !p.its]),
  };
}
