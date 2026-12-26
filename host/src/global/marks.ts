// What the person's bookmarks and history are, read from the records of them (records.ts, kinds mark and seen): the same
// in the page (web/agents/global/marks.ts, history.ts, which write them too) and in a host, for its agents' find_bookmark.
// Only what a browser of the person's signed counts.
import { isSigned, type Kept, tips } from "./records.ts";

/** A thing that can be bookmarked: `to` is where it is (a message:… address, a chat's id, a file's address), the rest what
 *  is shown of it, also when it's gone or its computer is off. title: a message's is its chat's; who: whose words a message
 *  has, or a chat's agent; where: its host's name, host: its id. */
export type Thing = { kind: string; to: string; title?: string; lines?: string; where?: string; project?: string; pic?: string; who?: string; host?: string };
/** at: when it was bookmarked, by the clock of the browser it was done in. */
export type Mark = Thing & { at: number };
export type Item = Thing & { at: number };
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
    const k = tips(of).at(-1), d = k?.rec.data as (Mark & { gone?: boolean }) | undefined;
    // (one from a clock that is ahead isn't newer than now)
    if (d && !d.gone) out.push({ ...d, ...Object.fromEntries(FIELDS.map((f) => [f, typeof d[f] === "string" ? d[f] : undefined])), at: Math.min(now, Number.isFinite(d.at) ? d.at : now - age(k!)) });
  }
  return out.sort((a, b) => b.at - a.at || (a.to < b.to ? -1 : 1));
}

const dayOf = (at: number) => new Date(at).toDateString();
/** The last of each thing on each day, the newest first. */
export function once(l: Item[]): Item[] {
  const by = new Map<string, Item>();
  for (const x of [...l].sort((a, b) => b.at - a.at)) { const k = x.kind === GONE ? x.to : `${dayOf(x.at)} ${x.to}`; if (!by.has(k)) by.set(k, x); }
  return [...by.values()];
}
/** The history's records: each one's id, device, and what it has. Two versions that didn't see each other: both. */
export function seenRecords(all: Iterable<Kept>): { of: string; device: Device; items: Item[] }[] {
  return [...byThing(all, "seen")].map(([of, x]) => { const t = tips(x).map((k) => k.rec.data as { device: Device; items: Item[] }); return { of, device: t.at(-1)!.device, items: once(t.flatMap((d) => d.items)) }; });
}
/** Whether a thing was removed after it was opened (a note says so: a hash of its address, and when). */
export function removed(items: Item[], keyOf: (to: string) => string): (x: Item) => boolean {
  const at = new Map<string, number>();
  for (const x of items) if (x.kind === GONE) at.set(x.to, Math.max(at.get(x.to) ?? 0, x.at));
  if (!at.size) return () => false;
  const all = at.get(ALL) ?? -1;
  return (x) => x.kind !== GONE && (x.at <= all || x.at <= (at.get(keyOf(x.to)) ?? -1));
}
/** What was opened on all their devices, the newest first: a thing once a day for each device. `more`: what one of them
 *  hasn't written yet. */
export function seenIn(all: Iterable<Kept>, now: number, keyOf: (to: string) => string, more?: { device: Device; items: Item[] }): (Item & { device: Device })[] {
  const recs = seenRecords(all), l = more?.items.length ? [...recs, more] : recs, gone = removed(l.flatMap((r) => r.items), keyOf), by = new Map<string, { device: Device; items: Item[] }>(), out: (Item & { device: Device })[] = [];
  for (const r of l) { const d = by.get(r.device.id); if (d) d.items.push(...r.items); else by.set(r.device.id, { device: r.device, items: [...r.items] }); }
  for (const { device, items } of by.values()) for (const x of once(items)) if (x.kind !== GONE && !gone(x)) out.push({ ...x, at: Math.min(now, x.at), device });
  return out.sort((a, b) => b.at - a.at);
}
