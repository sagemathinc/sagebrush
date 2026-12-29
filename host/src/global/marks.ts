// What the person's bookmarks and history are, read from the records of them (records.ts, kinds mark and seen): the same
// in the page (web/agents/global/marks.ts, history.ts, which write them too) and in a host, for its agents' find_bookmark.
// Only what a browser of the person's signed counts.
import { type Again, isSigned, type Kept, tips, latestOf } from "./records.ts";

/** A thing that can be bookmarked: `to` is where it is (a message:… address, a chat's id, a file's address), the rest what
 *  is shown of it, also when it's gone or its computer is off. title: a message's is its chat's; who: whose words a message
 *  has, or a chat's agent; where: its host's name, host: its id. */
export type Thing = { kind: string; to: string; title?: string; lines?: string; where?: string; project?: string; pic?: string; who?: string; host?: string; /** a cell's place in its notebook, the first 0 */ nth?: number; /** a cell's, bookmarked while its notebook's file couldn't be read: whether that keeps its cells' ids isn't known yet */ unsure?: boolean };
/** at: when it was bookmarked, by the clock of the browser it was done in. */
export type Mark = Thing & { at: number } & Made;
/** Whose doing a bookmark or an order is: the key of the browser that added it, and of the one that changed it last, where
 *  another one has said it again since (copy.ts, takeOver). `out`: one of those was taken out of the person's browsers. */
export type Made = { added?: string; last?: string; out?: true } & Again;
/** `theirs`: whether that browser is the person's now. */
export const madeOut = (k: Kept, theirs: (key: string) => boolean): boolean => { const d = k.rec.data as Made, by = (k.rec.by as { key: string }).key; return [d.last ?? by, d.added ?? by].some((x) => typeof x === "string" && !theirs(x)); };
/** One thing opened, or the word that one was removed (kind GONE). `at` only says when, and orders them: a clock may be
 *  wrong. What is removed goes by numbers. n: a removal's, above all that its browser knew of, and by: which tab's it is.
 *  h: the removals of that very thing, or of all, that were known of as it was opened, or removed: of each tab the highest.
 *  So a removal takes what was opened by whoever hadn't heard of it, and nothing after, whatever others were removed
 *  meanwhile. (r: the highest number known of at all. A removal without `by`, from a page before there was that, goes by
 *  it, and so does a thing without `h`.) */
export type Item = Thing & { at: number; r?: number; h?: Record<string, number>; n?: number; by?: string };
export type Device = { id: string; name: string; /** the key it signs with */ key?: string };
export const GONE = "gone", ALL = "*";

function byThing(all: Iterable<Kept>, kind: "mark" | "seen"): Map<string, Kept[]> {
  const by = new Map<string, Kept[]>();
  for (const k of all) if (k.rec.kind === kind && k.person && isSigned(k.rec.by)) { const x = by.get(k.rec.of); if (x) x.push(k); else by.set(k.rec.of, [k]); }
  return by;
}
const FIELDS = ["title", "lines", "where", "who", "host", "project", "pic"] as const;
/** The bookmarks there are, the newest first. `age`: how long a record has been here, for one that doesn't say when. */
export function marksIn(all: Iterable<Kept>, now: number, age: (k: Kept) => number = () => 0, theirs: (key: string) => boolean = () => true): Mark[] {
  const out: Mark[] = [];
  for (const of of byThing(all, "mark").values()) {
    const k = latestOf(of), d = k?.rec.data as (Mark & { gone?: boolean }) | undefined;
    // (one from a clock that is ahead isn't newer than now)
    if (d && !d.gone) out.push({ ...d, out: madeOut(k!, theirs) || undefined, ...Object.fromEntries(FIELDS.map((f) => [f, typeof d[f] === "string" ? d[f] : undefined])), at: Math.min(now, Number.isFinite(d.at) ? d.at : now - age(k!)) });
  }
  return out.sort((a, b) => b.at - a.at || (a.to < b.to ? -1 : 1));
}

const dayOf = (at: number) => new Date(at).toDateString();
const text = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);
/** (of two that are the same in all else, by what they say: one order in every copy) */
const newest = (a: Item, b: Item) => b.at - a.at || text(a.to, b.to) || text(JSON.stringify(a), JSON.stringify(b));
const lineOf = (x: Item) => (x.kind === GONE ? `${x.by ?? ""} ${x.to}` : `${dayOf(x.at)} ${x.to}`);
/** Whether whoever opened a knew of every removal that whoever opened b did (of two removals of one tab: whether a is no earlier). */
const knewAs = (a: Item, b: Item) => (a.kind === GONE ? (a.n ?? 1) >= (b.n ?? 1) : (a.r ?? 0) >= (b.r ?? 0) && Object.entries(b.h ?? {}).every(([who, n]) => (a.h?.[who] ?? 0) >= n));
/** Of each thing on each day one, the newest first: the last that was opened. An earlier one stays beside it where it knew
 *  of a removal that the last didn't: that removal may take the one and not the other, or count no more. */
export function once(l: Item[]): Item[] {
  const by = new Map<string, Item[]>();
  for (const x of [...l].sort(newest)) {
    const k = lineOf(x), had = by.get(k) ?? [];
    if (!had.some((y) => knewAs(y, x))) by.set(k, [...(x.kind === GONE ? had.filter((y) => !knewAs(x, y)) : had), x]);
  }
  return [...by.values()].flat().sort(newest);
}
/** The history's records: each one's id, device, and what it has. Two versions that didn't see each other: both.
 *  split: they say something else (in whatever order), and are still to be made one. */
export function seenRecords(all: Iterable<Kept>): { of: string; device: Device; items: Item[]; split: boolean }[] {
  return [...byThing(all, "seen")].map(([of, x]) => {
    const t = tips(x).map((k) => k.rec.data as { device: Device; items: Item[] }), one = t.at(-1)!, says = (d: { device: Device; items: Item[] }) => JSON.stringify([d.device, once(d.items)]);
    return { of, device: one.device, items: once(t.flatMap((d) => d.items)), split: t.length > 1 && t.some((d) => says(d) !== says(one)) };
  });
}
/** The highest number of a removal that those know of. */
export const highest = (items: Iterable<Item>): number => { let n = 0; for (const x of items) n = Math.max(n, x.kind === GONE ? x.n ?? 1 : x.r ?? 0); return n; };
type Heard = Record<string, number>;
const more = (l: Heard, who: string, n: number) => { if (n > (l[who] ?? 0)) l[who] = n; };
/** as many tabs a removal names (some 28 KB), and a thing: those with the highest numbers */
const NAMED = 2000, NAMED_WITH = 100;
/** What the removals among those come to. A thing is meant by a note that says a hash of its address (keyOf), or ALL. One
 *  that a later one of the same, or of all, knew of says nothing any more: it goes, and nobody names it. */
export function removals(items: Iterable<Item>, keyOf: (to: string) => string) {
  const notes = [...items].filter((x) => x.kind === GONE), covered = new Map<string, Heard>(), there = new Map<string, Heard>(), left = new Map<string, Heard>();
  const at = (m: Map<string, Heard>, to: string) => { const l = m.get(to) ?? {}; m.set(to, l); return l; };
  for (const x of notes) {
    const c = at(covered, x.to), t = at(there, x.to), n = x.n ?? 1;
    for (const [who, m] of Object.entries(x.h ?? {})) { more(c, who, m); more(t, who, m); }
    if (x.by) { more(c, x.by, n - 1); more(t, x.by, n); }
  }
  const has = (m: Map<string, Heard>, to: string, who: string) => Math.max(m.get(to)?.[who] ?? 0, m.get(ALL)?.[who] ?? 0);
  const over = (x: Item) => !!x.by && has(covered, x.to, x.by) >= (x.n ?? 1);
  for (const x of notes) if (!over(x)) more(at(left, x.to), x.by ?? "", x.n ?? 1);
  /** Whether a thing was removed by who hadn't been heard of as it was opened. (Told by what is here: one that it names
   *  and that isn't here says nothing. That one may have gone after its year, or be nobody's that is known now.) */
  const gone = (x: Item): boolean => {
    if (x.kind === GONE) return over(x);
    return left.size > 0 && [ALL, keyOf(x.to)].some((to) => Object.entries(left.get(to) ?? {}).some(([who, n]) => ((who && x.h ? x.h[who] : x.r) ?? 0) < n));
  };
  /** Of all that is known of the same thing, or of all, also by way of what others name: the highest, so many. */
  const known = (to: string, most: number): Heard => {
    const out: Heard = {};
    for (const l of to === ALL ? there.values() : [there.get(ALL), there.get(to)]) for (const [who, n] of Object.entries(l ?? {})) more(out, who, n);
    const l = Object.entries(out);
    return l.length <= most ? out : Object.fromEntries(l.sort((a, b) => b[1] - a[1]).slice(0, most));
  };
  return {
    gone,
    /** What a thing opened now names (Item, h): all that still stand; and of those they knew of the latest, for a copy that
     *  has an older one and not yet the one that stands for it. */
    named(key: string): Heard { const out = known(key, NAMED_WITH); for (const to of [ALL, key]) for (const [who, n] of Object.entries(left.get(to) ?? {})) if (who) more(out, who, n); return out; },
    /** …and a removal made now */
    known: (to: string, most = NAMED) => known(to, most),
  };
}
/** What was opened on all their devices, the newest first: a thing once a day for each device. `more`: what one of them
 *  hasn't written yet. */
export function seenIn(all: Iterable<Kept>, now: number, keyOf: (to: string) => string, more?: { device: Device; items: Item[] }): (Item & { device: Device })[] {
  // (by their names, so a device is called what its last week says, the same in every copy)
  const recs = seenRecords(all).sort((a, b) => text(b.of, a.of)), l = more?.items.length ? [...recs, more] : recs, { gone } = removals(l.flatMap((r) => r.items), keyOf), by = new Map<string, { device: Device; items: Item[] }>(), out: (Item & { device: Device })[] = [];
  for (const r of l) { const d = by.get(r.device.id); if (d) d.items.push(...r.items); else by.set(r.device.id, { device: r.device, items: [...r.items] }); }
  for (const { device, items } of by.values()) {
    const lines = new Set<string>();
    for (const x of items.filter((x) => x.kind !== GONE && !gone(x)).sort(newest)) if (!lines.has(lineOf(x))) { lines.add(lineOf(x)); out.push({ ...x, device }); }
  }
  // (one from a clock that is ahead is as of now, and still in its place)
  return out.sort((a, b) => newest(a, b) || text(a.device.id, b.device.id)).map((x) => ({ ...x, at: Math.min(now, x.at) }));
}
