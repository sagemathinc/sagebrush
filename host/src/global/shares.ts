// How much of a copy of the global records others may fill (docs/global.md, Limits), the same in a host and in the page. The
// person's word counts for nothing here.
//   - A host has a share of its own, for what it says it made itself, and half of one for what it brings of others; all of
//     them together have one for that. What comes of a place by way of others has half of one, whoever brings it.
//   - Each is held to so many records in an hour and in a day, and to so many at any time. When they came is by this copy's
//     own clock, never by what a record says.
//   - One whose share is full: what it brought that no longer says anything goes (`spent`), the first in the records' order
//     first, so the same ones in every copy that has the same. A note or a thread goes whole, or what counts of it stays.
import { boardOf, COPY_BYTES, COPY_MAX, currentOf, inOrder, isSigned, type Kept, type Rec, REC_ID } from "./records.ts";

/** Records in an hour, in a day and at any time; and their bytes, in a day and at any time. */
export const HOST_HOUR = COPY_MAX / 20, HOST_DAY = COPY_MAX / 5, HOST_SHARE = COPY_MAX / 4, HOST_DAY_BYTES = COPY_BYTES / 6, HOST_SHARE_BYTES = COPY_BYTES / 4;
/** What all of them together leave for what is made here. */
export const OTHERS_MAX = COPY_MAX * 0.8, OTHERS_BYTES = COPY_BYTES * 0.8;
const HOUR = 3_600_000, DAY = 86_400_000;
export const PAGE = "page";
const placeOf = (r: Rec) => (isSigned(r.by) ? r.by.key : r.by.host);
/** The shares a record from `from` counts for, and how much of one each is. (A page brings what all of the person's hosts
 *  have: only what's of each place counts then.) */
export const sharesOf = (r: Rec, from: string): [name: string, part: number][] => (placeOf(r) === from ? [[from, 1]] : from === PAGE ? [[`of ${placeOf(r)}`, 1]] : [[`of ${placeOf(r)}`, 0.5], [`${from} brought`, 0.5], ["brought", 1]]);

export type No = { why: string; /** it may be taken in a while */ later: true; /** a share is full, whatever the time */ full?: string };
/** max: how many records a share is (tests). */
export function openShares(max = HOST_SHARE) {
  type One = { len: number; got: number; in: string[] };
  const each = new Map<string, One>(), shares = new Map<string, Set<One>>();
  let bytes = 0;
  function drop(id: string) {
    const x = each.get(id);
    if (!x) return;
    each.delete(id); bytes -= x.len;
    for (const s of x.in) { const l = shares.get(s)!; l.delete(x); if (!l.size) shares.delete(s); }
  }
  return {
    /** A record is here, since `got`, or is known for the person's now. One that was here already has been since it came. */
    hold(k: Kept, len: number, got1: number) {
      const got = each.get(k.id)?.got ?? got1;
      drop(k.id);
      if (k.person || !k.from) return;
      const x: One = { len, got, in: sharesOf(k.rec, k.from).map((s) => s[0]) };
      each.set(k.id, x); bytes += len;
      for (const s of x.in) { const l = shares.get(s) ?? new Set(); l.add(x); shares.set(s, l); }
    },
    drop,
    /** Why one more from there can't come now, or null. */
    no(r: Rec, from: string, len: number, now: number): No | null {
      if (each.size >= OTHERS_MAX || bytes + len > OTHERS_BYTES) return { why: "this copy holds what it can of others", later: true };
      for (const [s, part] of sharesOf(r, from)) {
        let hour = 0, day = 0, dayBytes = len, all = 0, held = len;
        for (const x of shares.get(s) ?? []) { all++; held += x.len; if (x.got > now) x.got = now; const t = now - x.got; if (t < DAY) { day++; dayBytes += x.len; } if (t < HOUR) hour++; }
        if (from !== PAGE && (hour >= HOST_HOUR || day >= HOST_DAY || dayBytes > HOST_DAY_BYTES)) return { why: `that computer gave as many as it may in ${hour >= HOST_HOUR ? "an hour" : "a day"}`, later: true };
        if (all >= max * part || held > HOST_SHARE_BYTES * part) return { why: "that computer's share of this copy is full", later: true, full: s };
      }
      return null;
    },
    /** Of what may go (`l`: spent), the first of a share: enough for a while. */
    oldest(l: Spent[], share: string): Spent[] {
      const out: Spent[] = [];
      for (let n = 0, left = l.filter((x) => x.l.some((k) => each.get(k.id)?.in.includes(share))).sort((a, b) => (a.at < b.at ? -1 : 1)); left.length && n < max / 20; ) { const x = left.shift()!; out.push(x); n += x.l.length; }
      return out;
    },
  };
}
export type Shares = ReturnType<typeof openShares>;

/** What went from a copy to make room, by what it's of, with the ids of its records: those aren't taken again. As many ids as
 *  a copy holds records, the latest; all of one thing or none, so no part of it comes back by itself. (What went because
 *  nobody had said anything for weeks is records.ts' Gone.) */
export class LetGo {
  private of = new Map<string, string[]>();
  private ids = new Set<string>();
  constructor(l: [string, string[]][] = []) { for (const [of, ids] of l) this.add(of, ids); }
  add(of: string, ids: string[]) {
    const l = [...new Set([...(this.back(of) ?? []), ...ids])];
    this.of.set(of, l);
    for (const id of l) this.ids.add(id);
    for (const old of this.of.keys()) { if (this.ids.size <= COPY_MAX) break; this.back(old); }
  }
  has(id: string): boolean { return this.ids.has(id); }
  /** whether something of that went */
  some(of: string): boolean { return this.of.has(of); }
  /** it's wanted again: what was known of it */
  back(of: string): string[] | undefined {
    const l = this.of.get(of);
    if (l) { this.of.delete(of); for (const id of l) this.ids.delete(id); }
    return l;
  }
  list(): [string, string[]][] { return [...this.of]; }
  static check(d: unknown): [string, string[]][] {
    if (!Array.isArray(d) || !d.every((x) => Array.isArray(x) && x.length === 2 && typeof x[0] === "string" && Array.isArray(x[1]) && x[1].every((id: unknown) => typeof id === "string" && REC_ID.test(id)))) throw new Error("not what records are of, and their ids");
    return d as [string, string[]][];
  }
}

/** Of what these say something new of: what is wanted again. All that went whole; and where only some of it went, if the
 *  person says it, or an agent of this place. about: all there are here, by what they're of, these among them. */
export function whatWent(came: Kept[], about: Map<string, Kept[]>, gone: LetGo): string[] {
  const ids = new Set(came.map((k) => k.id));
  return [...new Set(came.map((k) => k.rec.of))].filter((of) => gone.some(of) && (about.get(of) ?? []).every((k, _, l) => ids.has(k.id) || l.some((x) => ids.has(x.id) && (x.person || !x.from))));
}

/** Records that go together, or not at all; at: the place of the latest of them. */
export type Spent = { of: string; l: Kept[]; at: string };
/** What a host brought that says nothing any more, and that nothing else needs: a version of a note between its first and
 *  the current one, the claims and answers of a thread that has ended; and, all of it at once, a note that is put away and a
 *  thread that has ended, where every record of it is that host's. Not the first and the last of what's left, which say
 *  where it stands among all (records.ts, placesOf). over: a thread that went from here already, of which only its end is
 *  left (records.ts, goesNow): that may go too. */
export function spent(all: Iterable<Kept>, from: string, now: number, over: (thread: string) => boolean = () => false): Spent[] {
  const about = new Map<string, Kept[]>(), its = (k: Kept) => k.from === from && !k.person && !isSigned(k.rec.by), out: Spent[] = [];
  for (const k of all) if (["note", "post", "claim", "done", "decide"].includes(k.rec.kind)) { const l = about.get(k.rec.of); if (l) l.push(k); else about.set(k.rec.of, [k]); }
  for (const [of, l0] of about) {
    if (!l0.some(its)) continue;
    const l = inOrder(l0), whole = l.every(its), at = (k: Kept) => `${String(k.rec.n).padStart(16, "0")} ${k.id}`, one = (k: Kept): Spent => ({ of, l: [k], at: at(k) }), all1 = (): Spent => ({ of, l, at: at(l.at(-1)!) });
    // (a number that isn't above those of all it names: what's left could stand otherwise once those go)
    const n = new Map(l.map((k) => [k.id, k.rec.n])), plain = l.every((k) => k.rec.after.every((x) => (n.get(x) ?? -1) < k.rec.n));
    if (l[0].rec.kind === "note") {
      const c = currentOf(l)!, stay = [c, l[0], l.at(-1)!];
      // (not one that stands in for another: that one would count again)
      if (whole && c.rec.data.archived === true && l.every((k) => k.rec.data.replaces === undefined)) out.push(all1());
      else if (plain) out.push(...l.filter((k) => its(k) && !stay.includes(k)).map(one));
    } else {
      // (one whose start isn't here: that may be on its way)
      const done = (x: Kept[]) => { const t = boardOf(x, now, of).get(of); return t?.noStart ? undefined : t?.done; };
      if (over(of)) { if (whole) out.push(all1()); continue; }
      if (!done(l)) continue;
      const posts = l.filter((k) => k.rec.kind === "post"), stay = [posts[0], posts.at(-1)!], go = l.filter((k) => its(k) && !stay.includes(k) && (k.rec.kind === "claim" || (k.rec.kind === "post" && k.rec.data.title === undefined)));
      if (whole) out.push(all1());
      else if (plain && done(l.filter((k) => !go.includes(k)))) out.push(...go.map(one));
    }
  }
  return out;
}
