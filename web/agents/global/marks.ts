// The person's bookmarks in this page's copy (host/src/global/records.ts, kind mark): one record for
// one thing, its id from the thing's address, so that two browsers that bookmark the same thing make one bookmark. Only
// what a browser of the person's signed counts.
import { hasCredential, scrubCredentials } from "../../../host/src/secrets";
import { cutLine } from "../../../host/src/memory/read";
import { type Made, type Mark, marksIn, type Thing } from "../../../host/src/global/marks";
import { addressOk, TO_MAX } from "../../../host/src/global/records";
import { hashOf, type Copy } from "./copy";

export type { Mark, Thing };
type Done = { id: string } | { why: string };

/** Some text's first lines: with no key in it, no line empty twice over, at most so many characters. */
export function firstLines(s: string, max = 600): string {
  // (cut a first time before it's looked through: a message may be hundreds of thousands of characters)
  const l = scrubCredentials(s.slice(0, max * 12)).replace(/\r\n?|[\u0085\u2028\u2029\v\f]/g, "\n").replace(/[^\P{C}\n\t]/gu, "").replace(/[ \t]+\n/g, "\n").replace(/\n{3,}/g, "\n\n").trim();
  return l.length <= max ? l : `${l.slice(0, max - 1).replace(/[\ud800-\udbff]$/, "").trimEnd()}…`;
}
const line = (s: string | undefined, max: number) => (s === undefined ? undefined : cutLine(scrubCredentials(s.slice(0, max * 12)), max) || undefined);
/** Why a thing with this address can't be kept, or null. */
export const whyNotKept = (to: string): string | null => (to.length > TO_MAX ? "its address is too long" : !addressOk(to) ? "its name has a character in it that can't be shown" : hasCredential(to) ? "its address has what looks like a key in it" : null);
/** Where a bookmark goes whose address another file has now: what was kept of it stays, and it opens nothing. */
export const OLD = /^old:[0-9a-f]{8} /;
/** …of an address that leaves no room for that, as much of its end as fits. */
const oldAt = (was: Mark): string => { const as = `old:${hashOf(JSON.stringify(was)).slice(0, 8)} `; return as + was.to.slice(-(TO_MAX - as.length)).replace(/^[\udc00-\udfff]/, ""); };
/** One taken off: nothing of it but that it was one, its address neither (the record's id is a hash of that). */
const off = (kind: string) => ({ kind, to: "-", gone: true });
/** What is kept of one. */
export const shown = ({ added: _a, last: _l, out: _o, again: _g, times: _n, ...t }: Thing & Made): Thing => ({ ...t, title: line(t.title, 200), where: line(t.where, 300), who: line(t.who, 80), lines: t.lines === undefined ? undefined : firstLines(t.lines) || undefined });

export function openMarks(copy: Copy, now: () => number = Date.now) {
  const idOf = (to: string) => `mk-${hashOf(to).slice(0, 32)}`;
  let l: Map<string, Mark> | null = null;
  copy.onChange(() => { l = null; });
  // (copy.rev: whether they may be read now is asked each time, also of what is kept here)
  const each = (): Map<string, Mark> => (copy.rev, l ??= new Map(marksIn(copy.all(), now(), copy.age, copy.theirs).map((m) => [m.to, m])));
  /** (whose it is stays as it is changed, as long as that browser is the person's) */
  const added = (m?: Mark) => ({ added: m?.added && copy.theirs(m.added) ? m.added : copy.key });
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
    set: (t: Thing & { at?: number }): Promise<Done> => copy.turn(async () => { const why = whyNotKept(t.to); return each().has(t.to) ? { id: idOf(t.to) } : why ? { why } : make(t.to, { ...shown(t), at: t.at ?? now(), ...added() }); }),
    /** One of a cell whose notebook couldn't be read (`unsure`): it could now, and keeps its cells' ids, or not. Found out by the
     *  page, not said by the person: taken off anywhere, whichever came first, it stays off. */
    sure: (to: string, ids: boolean): Promise<Done> => copy.turn(async () => {
      const m = each().get(to);
      if (!m?.unsure) return { id: idOf(to) };
      try { await copy.workedOut(idOf(to), { unsure: undefined, ...(ids ? { nth: undefined } : {}) }); return { id: idOf(to) }; }
      catch (e) { return { why: String((e as Error)?.message ?? e) }; } finally { l = null; }
    }),
    /** Taken off: what was shown of it goes with it. */
    remove: (to: string): Promise<Done> => copy.turn(async () => { const m = each().get(to); return m ? make(to, off(m.kind)) : { id: idOf(to) }; }),
    /** The thing is at another address now: its bookmark is, as it was set. One that is there already is of what was there
     *  before: it keeps its words, beside it. All of it is written, or nothing. */
    move: (from: string, t: Mark): Promise<Done> => copy.turn(async () => {
      const m = each().get(from), was = each().get(t.to), put = (to: string, data: object) => ({ kind: "mark" as const, of: idOf(to), data, by: "person" as const });
      if (!m || from === t.to) return { id: idOf(t.to) };
      const why = whyNotKept(t.to), old = was && oldAt(was), why1 = old && whyNotKept(old);
      if (why || why1) return { why: (why || why1)! };
      try {
        const r = await copy.makeAll([...(was && old ? [put(old, { ...was, out: undefined, again: undefined, times: undefined, to: old })] : []), put(t.to, { ...shown(t), at: m.at, ...added(m) }), put(from, off(m.kind))], true);
        const no = r.find((x): x is { why: string } => "why" in x);
        return no ?? { id: idOf(t.to) };
      } catch (e) { return { why: String((e as Error)?.message ?? e) }; } finally { l = null; }
    }),
  };
}
export type Marks = ReturnType<typeof openMarks>;
