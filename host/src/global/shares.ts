// How much of a copy of the global records others may fill (docs/global.md, Limits), the same in a host and in the page. The
// person's word counts for nothing here.
//   - A host has a share of its own, for what it says it made itself, and half of one for what it brings of others; all of
//     them together have one for that. What comes of a place by way of others has half of one, whoever brings it.
//   - Each is held to so many records in an hour and in a day, and to so many at any time. When they came is by this copy's
//     own clock, never by what a record says.
//   - One whose share is full: what it brought that no longer says anything goes (`spent`), the first in the records' order
//     first, so the same ones in every copy that has the same.
import { boardOf, COPY_BYTES, COPY_MAX, currentOf, inOrder, isSigned, type Kept, type Rec } from "./records.ts";

/** Records in an hour, in a day and at any time; and their bytes, in a day and at any time. */
export const HOST_HOUR = 1000, HOST_DAY = 4000, HOST_SHARE = COPY_MAX / 4, HOST_DAY_BYTES = COPY_BYTES / 6, HOST_SHARE_BYTES = COPY_BYTES / 4;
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
        if (from !== PAGE && (hour >= HOST_HOUR || day >= HOST_DAY || dayBytes > HOST_DAY_BYTES)) return { why: `that host gave as many as it may in ${hour >= HOST_HOUR ? "an hour" : "a day"}`, later: true };
        if (all >= max * part || held > HOST_SHARE_BYTES * part) return { why: "that host's share of this copy is full", later: true, full: s };
      }
      return null;
    },
    /** Of those that may go (`l`: spent), the first of a share: enough for a while. */
    oldest(l: Kept[], share: string): Kept[] {
      return l.filter((k) => each.get(k.id)?.in.includes(share)).sort(byNumber).slice(0, max / 20);
    },
  };
}
export type Shares = ReturnType<typeof openShares>;

const byNumber = (a: Kept, b: Kept) => a.rec.n - b.rec.n || (a.id < b.id ? -1 : 1);
const ends = (l: Kept[]) => { const s = [...l].sort(byNumber); return [s[0], s.at(-1)!]; };

/** What a host brought that says nothing any more, and that nothing else needs: a version of a note between its first and
 *  the current one, every version of a note that is put away, the claims and answers of a thread that has ended, and all of
 *  one that is only its. Not the first and the last by number of what's left, which say where it stands among all
 *  (records.ts, placesOf). */
export function spent(all: Iterable<Kept>, from: string, now: number): Kept[] {
  const about = new Map<string, Kept[]>(), its = (k: Kept) => k.from === from && !k.person && !isSigned(k.rec.by), out: Kept[] = [];
  for (const k of all) if (["note", "post", "claim", "done", "decide"].includes(k.rec.kind)) about.set(k.rec.of, [...(about.get(k.rec.of) ?? []), k]);
  for (const [of, l] of about) {
    if (!l.some(its)) continue;
    const whole = l.every(its);
    if (l[0].rec.kind === "note") {
      const c = currentOf(l)!, stay = [c, inOrder(l)[0], ...ends(l)];
      out.push(...(whole && c.rec.data.archived === true ? l : l.filter((k) => its(k) && !stay.includes(k))));
    } else if (boardOf(l, now, of).get(of)?.done) {
      const stay = ends(l.filter((k) => k.rec.kind === "post"));
      out.push(...(whole ? l : l.filter((k) => its(k) && (k.rec.kind === "claim" || (k.rec.kind === "post" && k.rec.data.title === undefined && !stay.includes(k))))));
    }
  }
  return out;
}
