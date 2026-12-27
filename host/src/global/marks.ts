// What the person's bookmarks and history are, read from the records of them (records.ts, kinds mark and seen): the same
// in the page (web/agents/global/marks.ts, history.ts, which write them too) and in a host, for its agents' find_bookmark.
// Only what a browser of the person's signed counts.
import { isSigned, type Kept, tips, latestOf } from "./records.ts";

/** A thing that can be bookmarked: `to` is where it is (a message:… address, a chat's id, a file's address), the rest what
 *  is shown of it, also when it's gone or its computer is off. title: a message's is its chat's; who: whose words a message
 *  has, or a chat's agent; where: its host's name, host: its id. */
export type Thing = { kind: string; to: string; title?: string; lines?: string; where?: string; project?: string; pic?: string; who?: string; host?: string; /** a cell's place in its notebook, the first 0 */ nth?: number };
/** at: when it was bookmarked, by the clock of the browser it was done in. */
export type Mark = Thing & { at: number };
/** One thing opened, or the word that one was removed (kind GONE). `at` only says when, and orders them: a clock may be
 *  wrong. What is removed goes by numbers. n: a removal's, above all that its browser knew of, and by: which tab's it is.
 *  h: of each tab that removed this very thing, or all, the highest that was known of as it was opened (r: the highest there was). So a removal takes what
 *  was opened by whoever hadn't heard of it, and nothing after, whatever others were removed meanwhile. (One without `by`,
 *  from a page before there was that, goes by `r`, and so does a thing without `h`.) */
export type Item = Thing & { at: number; r?: number; h?: Record<string, number>; n?: number; by?: string };
export type Device = { id: string; name: string };
export const GONE = "gone", ALL = "*";

function byThing(all: Iterable<Kept>, kind: "mark" | "seen"): Map<string, Kept[]> {
  const by = new Map<string, Kept[]>();
  for (const k of all) if (k.rec.kind === kind && k.person && isSigned(k.rec.by)) { const x = by.get(k.rec.of); if (x) x.push(k); else by.set(k.rec.of, [k]); }
  return by;
}
const FIELDS = ["title", "lines", "where", "who", "host", "project", "pic"] as const;
/** The bookmarks there are, the newest first. `age`: how long a record has been here, for one that doesn't say when. */
export function marksIn(all: Iterable<Kept>, now: number, age: (k: Kept) => number = () => 0): Mark[] {
  const out: Mark[] = [];
  for (const of of byThing(all, "mark").values()) {
    const k = latestOf(of), d = k?.rec.data as (Mark & { gone?: boolean }) | undefined;
    // (one from a clock that is ahead isn't newer than now)
    if (d && !d.gone) out.push({ ...d, ...Object.fromEntries(FIELDS.map((f) => [f, typeof d[f] === "string" ? d[f] : undefined])), at: Math.min(now, Number.isFinite(d.at) ? d.at : now - age(k!)) });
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
/** Of each thing on each day one, the newest first: the last that was opened, of those that knew of the most removals. Two
 *  that each knew of one the other didn't both stay: a removal may take the one and not the other. */
export function once(l: Item[]): Item[] {
  const by = new Map<string, Item[]>();
  for (const x of [...l].sort(newest)) {
    const k = lineOf(x), had = by.get(k) ?? [];
    if (!had.some((y) => knewAs(y, x))) by.set(k, [...had.filter((y) => !knewAs(x, y)), x]);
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
/** Whether a thing was removed (a note says so: a hash of its address, and the removal's number). */
export function removed(items: Item[], keyOf: (to: string) => string): (x: Item) => boolean {
  // (of each thing, by whose removal: its number)
  const by = new Map<string, Map<string, number>>();
  for (const x of items) if (x.kind === GONE) { const l = by.get(x.to) ?? new Map<string, number>(), who = x.by ?? ""; by.set(x.to, l.set(who, Math.max(l.get(who) ?? 0, x.n ?? 1))); }
  if (!by.size) return () => false;
  const unheard = (x: Item, l?: Map<string, number>) => !!l && [...l].some(([who, n]) => ((who && x.h ? x.h[who] : x.r) ?? 0) < n);
  return (x) => x.kind !== GONE && (unheard(x, by.get(ALL)) || unheard(x, by.get(keyOf(x.to))));
}
/** Of each thing that was removed (as removed says it, or ALL), of each tab the highest number of a removal of its own among those. */
export function heardOf(items: Iterable<Item>): Map<string, Record<string, number>> {
  const out = new Map<string, Record<string, number>>();
  for (const x of items) if (x.kind === GONE && x.by) { const l = out.get(x.to) ?? {}; l[x.by] = Math.max(l[x.by] ?? 0, x.n ?? 1); out.set(x.to, l); }
  return out;
}
/** What was opened on all their devices, the newest first: a thing once a day for each device. `more`: what one of them
 *  hasn't written yet. */
export function seenIn(all: Iterable<Kept>, now: number, keyOf: (to: string) => string, more?: { device: Device; items: Item[] }): (Item & { device: Device })[] {
  // (by their names, so a device is called what its last week says, the same in every copy)
  const recs = seenRecords(all).sort((a, b) => text(b.of, a.of)), l = more?.items.length ? [...recs, more] : recs, gone = removed(l.flatMap((r) => r.items), keyOf), by = new Map<string, { device: Device; items: Item[] }>(), out: (Item & { device: Device })[] = [];
  for (const r of l) { const d = by.get(r.device.id); if (d) d.items.push(...r.items); else by.set(r.device.id, { device: r.device, items: [...r.items] }); }
  for (const { device, items } of by.values()) {
    const lines = new Set<string>();
    for (const x of items.filter((x) => x.kind !== GONE && !gone(x)).sort(newest)) if (!lines.has(lineOf(x))) { lines.add(lineOf(x)); out.push({ ...x, at: Math.min(now, x.at), device }); }
  }
  return out.sort((a, b) => newest(a, b) || text(a.device.id, b.device.id));
}
