// The person's agents outside in this page's copy (host/src/global/outside.ts has what one is): what a press of theirs
// makes, each a record signed by this browser. Their hosts go by it.
import { everTheirs, type Whose } from "../../../host/src/global/hostword";
import { called, hangOn, type Outside, OUTSIDE_MAX, OUTSIDE_NAME, type OutsideData, outsideAgents } from "../../../host/src/global/outside";
import { HANDLE_RE, oneLine } from "../../../host/src/memory/read";
import { type Kept, tips } from "../../../host/src/global/records";
import type { Copy } from "./copy";

/** What an agent outside says of itself as it asks to be let in. */
export type Asks = { key: string; id: string; name: string; computer: string };
export type Seen = Outside & { /** as the person's other agents call it */ called: string; /** let in by a browser this one doesn't know: hosts may know it */ elsewhere?: true };
type Done = { key: string } | { why: string };

export function openOutside(copy: Copy, now: () => number = Date.now) {
  const rows = () => [...copy.all()];
  const whose = (): Whose => { const keys = new Set(rows().filter((k) => k.person).map((k) => (k.rec.by as { key: string }).key)).add(copy.key); return { keys, left: keys, ever: everTheirs(keys, rows()) }; };
  /** Those let in, as this browser knows; and those a browser it doesn't know let in, which the person's hosts may know. */
  function all(): Seen[] {
    const w = whose(), l = rows(), mine = outsideAgents(l, w, now()), any = new Set(l.filter((k) => k.rec.kind === "outside").map((k) => (k.rec.by as { key: string }).key));
    const others = [...outsideAgents(l, { keys: any, left: any, ever: any }, now()).values()].filter((x) => !mine.has(x.key) && !copy.of(x.key).some((k) => k.person)), names = called([...mine.values(), ...others]);
    return [...[...mine.values()].map((x) => ({ ...x, called: names.get(x.key)! })), ...others.map((x) => ({ ...x, called: names.get(x.key)!, elsewhere: true as const }))].sort((a, b) => (a.called < b.called ? -1 : 1));
  }
  const get = (key: string) => all().find((x) => x.key === key);
  /** What was last said of one, by whomever: what a later version of the page keeps in it stays. */
  const last = (key: string): OutsideData | undefined => { const l: Kept[] = copy.of(key).filter((k) => k.rec.kind === "outside"); return (tips(l.filter((k) => k.person)).at(-1) ?? tips(l).at(-1))?.rec.data as OutsideData | undefined; };
  const make = async (list: [string, OutsideData][], check = false): Promise<Done> => {
    try { const [r] = await copy.makeAll(list.map(([of, data]) => ({ kind: "outside" as const, of, data, by: "person" as const })), true, check); return r && "why" in r ? r : { key: list[0][0] }; } catch (e) { return { why: String((e as Error)?.message ?? e) }; }
  };
  /** Why it can't have this name, or null. */
  function no(name: string, but: (string | undefined)[]): string | null {
    if (!HANDLE_RE.test(name) || name.length > OUTSIDE_NAME) return `A name: 3 to ${OUTSIDE_NAME} lowercase letters, digits and dashes, not starting or ending with a dash.`;
    return all().some((x) => x.name === name && !but.includes(x.key)) ? `There is an agent outside called ${name} already.` : null;
  }
  const next = (key: string, what: Partial<OutsideData>): Promise<Done> => copy.turn(async () => {
    const was = last(key);
    if (!was) return { why: "That agent isn't in this browser." };
    if (what.name !== undefined) { const why = no(what.name, [key]); if (why) return { why }; }
    return make([[key, { ...was, ...what }]]);
  });
  return {
    all, get, no,
    /** The one of this name on another computer, or with another key, that a new one may take the place of. */
    before: (a: Asks) => all().find((x) => x.name === a.name && x.key !== a.key),
    /** The person lets it in, to these projects. instead: the key of the one whose place it takes (its name, and what waits
     *  for it), which is let in no more: both, or neither. */
    allow: (a: Asks, projects: string[], o: { until?: number; instead?: string; /** nothing is kept: whether it could be */ only?: "check" } = {}): Promise<Done> => copy.turn(async () => {
      const why = no(a.name, [a.key, o.instead]), old = o.instead !== undefined && o.instead !== a.key ? last(o.instead) : undefined, l = all();
      if (why) return { why };
      if (!projects.length) return { why: "Choose a project for it." };
      if (o.until !== undefined && o.until <= now()) return { why: "That day has passed." };
      if (l.filter((x) => x.key !== a.key && x.key !== o.instead).length >= OUTSIDE_MAX) return { why: `There are ${OUTSIDE_MAX} agents outside already.` };
      const { until: _u, replaces: _r, ...was } = last(a.key) ?? ({} as OutsideData);
      const data: OutsideData = { ...was, name: a.name, computer: oneLine(a.computer).replace(/[\p{C}]+/gu, "").slice(0, 80).trim() || "a computer", id: a.id, on: true, projects: [...new Set(projects)], ...(o.until !== undefined ? { until: o.until } : {}), ...(old ? { replaces: o.instead } : {}) };
      return make([[a.key, data], ...(old ? [[o.instead!, { ...old, on: false }] as [string, OutsideData]] : [])], o.only === "check");
    }),
    /** Another name, other projects, another last day (null: none). */
    change: (key: string, what: { name?: string; projects?: string[]; until?: number | null }) => next(key, { ...(what.name !== undefined ? { name: what.name } : {}), ...(what.projects ? { projects: what.projects } : {}), ...(what.until !== undefined ? { until: what.until ?? undefined } : {}) }),
    /** Let in again, by this browser, as it was: also where the browser that did goes. */
    again: (key: string) => next(key, { on: true }),
    /** Not let in any more: at once on every host that hears it. */
    end: (key: string) => next(key, { on: false }),
    /** Those only that browser lets in (one this browser doesn't know too: the hosts may): ended as the person removes it,
     *  unless they're let in again here. */
    hangOn: (browser: string) => { const w = whose(), keys = new Set([...w.keys, browser]); return hangOn(rows(), { keys, left: keys, ever: new Set([...w.ever, browser]) }, browser, now()); },
  };
}
export type OutsidePart = ReturnType<typeof openOutside>;
export type { Outside };
