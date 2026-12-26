// The person's bookmarks in this page's copy (host/src/global/records.ts, kind mark; design/bookmarks.md): one record for
// one thing, its id from the thing's address, so that two browsers that bookmark the same thing make one bookmark. Only
// what a browser of the person's signed counts.
import { scrubCredentials } from "../../../host/src/secrets";
import { cutLine } from "../../../host/src/memory/read";
import { isSigned, type Kept, tips } from "../../../host/src/global/records";
import { hashOf, type Copy } from "./copy";

/** A thing that can be bookmarked: `to` is where it is (a message:… address, a chat's id, a file's address), the rest what
 *  is shown of it, also when it's gone or its computer is off. title: a message's is its chat's; who: whose words a message
 *  has, or a chat's agent; where: its host's name, host: its id. */
export type Thing = { kind: string; to: string; title?: string; lines?: string; where?: string; project?: string; pic?: string; who?: string; host?: string };
/** at: when it was bookmarked, by the clock of the browser it was done in. */
export type Mark = Thing & { at: number };
type Done = { id: string } | { why: string };

/** Some text's first lines: with no key in it, no line empty twice over, at most so many characters. */
export function firstLines(s: string, max = 600): string {
  // (cut a first time before it's looked through: a message may be hundreds of thousands of characters)
  const l = scrubCredentials(s.slice(0, max * 12)).replace(/\r\n?|[\u0085\u2028\u2029\v\f]/g, "\n").replace(/[^\P{C}\n\t]/gu, "").replace(/[ \t]+\n/g, "\n").replace(/\n{3,}/g, "\n\n").trim();
  return l.length <= max ? l : `${l.slice(0, max - 1).replace(/[\ud800-\udbff]$/, "").trimEnd()}…`;
}
const line = (s: string | undefined, max: number) => (s === undefined ? undefined : cutLine(scrubCredentials(s.slice(0, max * 12)), max) || undefined);
/** What is kept of one. */
export const shown = (t: Thing): Thing => ({ ...t, title: line(t.title, 200), where: line(t.where, 300), who: line(t.who, 80), lines: t.lines === undefined ? undefined : firstLines(t.lines) || undefined });

export function openMarks(copy: Copy, now: () => number = Date.now) {
  const idOf = (to: string) => `mk-${hashOf(to).slice(0, 32)}`;
  let l: Map<string, Mark> | null = null;
  copy.onChange(() => { l = null; });
  const last = (of: Kept[]) => tips(of.filter((k) => k.person && isSigned(k.rec.by))).at(-1);
  function each(): Map<string, Mark> {
    if (l) return l;
    const by = new Map<string, Kept[]>(), out: Mark[] = [];
    for (const k of copy.all()) if (k.rec.kind === "mark") { const x = by.get(k.rec.of); if (x) x.push(k); else by.set(k.rec.of, [k]); }
    for (const of of by.values()) {
      const k = last(of), d = k?.rec.data as (Mark & { gone?: boolean }) | undefined;
      // (one from a clock that is ahead isn't newer than now)
      if (d && !d.gone) out.push({ ...d, ...Object.fromEntries(("title lines where who host project pic".split(" ") as (keyof Mark)[]).map((f) => [f, typeof d[f] === "string" ? d[f] : undefined])), at: Math.min(now(), Number.isFinite(d.at) ? d.at : now() - copy.age(k!)) });
    }
    return (l = new Map(out.sort((a, b) => b.at - a.at || (a.to < b.to ? -1 : 1)).map((m) => [m.to, m])));
  }
  const make = async (to: string, data: object): Promise<Done> => {
    try { await copy.make("mark", idOf(to), data, "person"); return { id: idOf(to) }; }
    catch (e) { return { why: String((e as Error)?.message ?? e) }; }
    finally { l = null; }
  };
  return {
    idOf,
    /** all of them, the newest first */
    all: (): Mark[] => [...each().values()],
    has: (to: string): boolean => each().has(to),
    /** Set; one there is already stays as it is. `at`: when it was set first, for one put back. */
    set: (t: Thing & { at?: number }): Promise<Done> => copy.turn(async () => (each().has(t.to) ? { id: idOf(t.to) } : make(t.to, { ...shown(t), at: t.at ?? now() }))),
    /** Taken off: what was shown of it goes with it. */
    remove: (to: string): Promise<Done> => copy.turn(async () => { const m = each().get(to); return m ? make(to, { kind: m.kind, to, gone: true }) : { id: idOf(to) }; }),
    /** The thing is at another address now: its bookmark is, as it was set. */
    move: (from: string, t: Mark): Promise<Done> => copy.turn(async () => {
      const m = each().get(from);
      if (!m) return { id: idOf(t.to) };
      const r = each().has(t.to) ? { id: idOf(t.to) } : await make(t.to, { ...shown(t), at: m.at });
      return "why" in r ? r : make(from, { kind: m.kind, to: from, gone: true });
    }),
  };
}
export type Marks = ReturnType<typeof openMarks>;
