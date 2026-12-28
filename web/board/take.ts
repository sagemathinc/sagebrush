// An open board takes in what was changed elsewhere (another tab, an agent), item by item, whatever the person did
// meanwhile: no second board, and their undo takes back only their own steps. Pure code, on the records boardMerge3 merges
// (merge.ts), which alone would leave a conflict for someone to choose; here, with no one to ask:
//   - one text changed on both sides: merged by lines, or both are there, the page's first;
//   - anything else of one item changed on both sides (its place, its color): the page's, under the person's hand;
//   - an item deleted on one side and changed on the other stays, as does an arrow's end with an arrow made or changed.
import { boardMerge3, canon, keyOf, TEXT_FIELDS, type Rec } from "./merge";
import { editRecords, fromEditRecords } from "./lossless";
import { lineMerge3 } from "../notebook/text-overlap";
import { alignPageOrder } from "./cached";
import { addedBoth } from "./words3";
import { paged, type BoardDoc } from "./doc";

type Recs = Map<string, Rec>;
const records = (d: BoardDoc): Recs => new Map(editRecords(d).map((r) => [keyOf(r), r]));
const KEY = new Set(["type", "page", "id"]), DOC = keyOf({ type: "doc", page: "", id: "" });
// (no limit but each text's own, lineMerge3's: past it the merge is refused)
const work = { work: Number.MAX_SAFE_INTEGER };
export const ONE_LINE = new Set(["title", "label"]);

/** Where only some of them have pages (one was added on one side): the others on the page `paged` makes of them, by which the
 * notes on it are known to be the same (and one changed there while its page was thrown away here has it back). */
function onPages(...ds: BoardDoc[]): BoardDoc[] {
  if (ds.every((d) => !d.pages?.length)) return ds;
  let id: string | undefined;
  return ds.map((d) => { if (d.pages?.length) return d; const c = { ...d }, p = paged(c)[0]; p.id = id ??= p.id; return c; });
}

/** Two texts that can't be merged: both. */
export function bothTexts(field: string, first: string, second: string): string {
  return first.includes(second) ? first : second.includes(first) ? second : first + (ONE_LINE.has(field) ? " / " : "\n\n") + second;
}
/** What was typed, made from `was`, and the text as it is now: merged by lines, or both. */
export function typedOver(field: string, was: string, typed: string, now: string): string {
  const r = lineMerge3(was, typed, now, { left: 20_000_000 });
  return "text" in r ? r.text : joined(field, was, typed, now);
}
// (of code to which both only added, each line once: it runs)
const joined = (field: string, was: unknown, a: string, b: string, left = false) => ((left || field === "code") && typeof was === "string" && addedBoth(was, a, b, left)) || bothTexts(field, a, b);

const samePlaceAside = (x: Rec, y: Rec) => canon({ ...x, pos: 0 }) === canon({ ...y, pos: 0 });
/** Gone in `other`, and in `side` only its place in the list is another (something before it came or went): gone. */
function onlyMoved(base: Recs, side: Recs, other: Recs) {
  for (const [k, r] of side) { const b = base.get(k); if (b && !other.has(k) && samePlaceAside(b, r)) side.delete(k); }
}
/** The board's pictures, name by name, put into both: one taken away stays away, unless the other side changed it; one changed
 * on both is `a`'s. Returns all there are, for `usedImages`. */
function joinImages(base: Recs, a: Recs, b: Recs): Rec {
  const [u, x, y] = [base, a, b].map((m) => (m.get(DOC)?.images ?? {}) as Rec), all = { ...u, ...y, ...x }, out: Rec = {};
  for (const k of Object.keys(all)) {
    const [r, p, q] = [u, x, y].map((o) => (Object.hasOwn(o, k) ? canon(o[k]) : "")), from = p === r || !p ? y : x;
    if (Object.hasOwn(from, k) && (p || q !== r)) out[k] = from[k];
  }
  for (const m of [a, b]) { const d = m.get(DOC); if (d) { const { images: _, ...rest } = d; m.set(DOC, Object.keys(out).length ? { ...rest, images: out } : rest); } }
  return all;
}
/** …and each one that something on the board still shows is there. */
function usedImages(out: Recs, all: Rec) {
  const d = out.get(DOC);
  if (!d) return;
  for (const r of out.values()) for (const k of [r.image, (r.background as Rec)?.image]) if (typeof k === "string" && Object.hasOwn(all, k) && !Object.hasOwn((d.images ?? {}) as Rec, k)) d.images = { ...(d.images as Rec), [k]: all[k] };
}
/** Where both sides changed something other than a text, `first`'s, put into both. (`texts`: but a text taken off on one side and
 * written in on the other is what was written.) */
function firstWins(base: Recs, first: Recs, second: Recs, texts = false) {
  for (const [k, x] of first) {
    const y = second.get(k), b = base.get(k) ?? {};
    if (!y || (x.type === "edge" && !base.has(k)) || canon(x) === canon(y)) continue;
    const to: Rec = { ...y };
    for (const f of new Set([...Object.keys(x), ...Object.keys(y)])) {
      if (KEY.has(f) || (TEXT_FIELDS.includes(f) && typeof x[f] === "string" && typeof y[f] === "string")) continue;
      const [u, v, w] = [b[f], x[f], y[f]].map(canon);
      if (v === u || w === u || v === w) continue;
      if (texts && TEXT_FIELDS.includes(f) && !(f in x)) { first.set(k, { ...first.get(k)!, [f]: y[f] }); continue; }
      if (f in x) to[f] = x[f]; else delete to[f];
    }
    second.set(k, to);
  }
}
/** The ends of an arrow made or changed on `side`, gone in `other`: not gone. */
function keepEnds(base: Recs, side: Recs, other: Recs) {
  for (const [k, r] of side) {
    const b = base.get(k);
    if (r.type !== "edge" || (b && samePlaceAside(b, r))) continue;
    for (const id of [r.from, r.to]) { const e = keyOf({ type: "item", page: r.page, id }), was = side.get(e); if (was && !other.has(e)) other.set(e, base.get(e) ?? was); }
  }
}

/** Parallel arrows have no stable ids. Match unchanged ones by their fields before
 * pairing a single remaining edit. Never infer identity from a shifted ordinal. */
function matchEdges(base: Recs, left: Recs, right: Recs, undo = false): boolean {
  const groups = new Map<string, Rec[][]>();
  [base, left, right].forEach((side, i) => {
    for (const r of side.values()) if (r.type === "edge") {
      const pair = JSON.stringify([r.page, r.from, r.to]);
      let lists = groups.get(pair);
      if (!lists) groups.set(pair, lists = [[], [], []]);
      lists[i].push(r);
    }
  });
  const fields = ({ id, pos, ...r }: Rec) => canon(r);
  for (const [old, a, b] of groups.values()) {
    // An unchanged list on either side takes the other list as is.
    if (canon(old) === canon(a) || canon(old) === canon(b)) continue;
    if (old.length && Math.max(old.length, a.length, b.length) > 1) {
      const index = new Map(old.map(r => [fields(r), r.id]));
      const match = (side: Recs, list: Rec[]) => {
        if (!list.length || canon(list) === canon(old)) return true;
        if (index.size !== old.length) return false;
        const unused = new Set(index.values()), changed: Rec[] = [], assigned = new Map<Rec, unknown>();
        for (const r of list) {
          const id = index.get(fields(r));
          if (!id) changed.push(r);
          else if (unused.delete(id)) assigned.set(r, id);
          else return false;
        }
        if (changed.length && unused.size) {
          if (changed.length !== 1 || unused.size !== 1) return false;
          assigned.set(changed[0], unused.values().next().value);
        }
        let slot = old.length;
        for (const r of list) side.delete(keyOf(r));
        for (const r of list) {
          r.id = assigned.get(r) ?? JSON.stringify([r.from, r.to, ++slot]);
          side.set(keyOf(r), r);
        }
        return true;
      };
      if (!match(left, a) || !match(right, b)) return false;
    }
    // With no arrows left between the two ends, a new one is independent.
    // Restoring a deletion into a parallel slot now occupied by another arrow
    // would duplicate the arrow that the other writer changed.
    if (undo && old.length) for (const r of a) {
      const k = keyOf(r);
      if (!base.has(k) && right.has(k)) left.delete(k);
    }
  }
  return true;
}
const unnamed = (d: BoardDoc) => d.pages?.some(p => !p.id);

/** `theirs`, with what the page has of its own since `base` (what both were made from) in it; `same`: it has nothing of its
 * own. Null: a text is too long or the page or arrow identities are ambiguous. Each as cleanDoc gives it. (`left`: `mine` is what
 * a page left as it ended, and `theirs` may have been made of it.) */
export function takeIn(base: BoardDoc, mine: BoardDoc, theirs: BoardDoc, left = false): { doc: BoardDoc; same: boolean } | null {
  if (canon(base) === canon(mine)) return { doc: theirs, same: true };
  if ([base, mine, theirs].some(unnamed)) return null;
  const [B, A, C] = onPages(base, mine, theirs).map(records);
  alignPageOrder([...B.values()], [...A.values()], [...C.values()]);
  if (!matchEdges(B, A, C)) return null;
  keepEnds(B, A, C);
  keepEnds(B, C, A);
  onlyMoved(B, A, C);
  onlyMoved(B, C, A);
  const all = joinImages(B, A, C);
  firstWins(B, A, C, true);
  const r = boardMerge3([...B.values()], [...A.values()], [...C.values()], work);
  if ("refused" in r) return null;
  const out: Recs = new Map(r.records.map((x) => [keyOf(x), x]));
  for (const c of r.reports) if (c.kind === "text-overlap") {
    const a = A.get(c.key)?.[c.field], b = C.get(c.key)?.[c.field], to = out.get(c.key);
    // (the board's own title is its file's name: the page's)
    if (to && typeof a === "string" && typeof b === "string") to[c.field] = c.key === DOC && c.field === "title" ? a : joined(c.field, B.get(c.key)?.[c.field], a, b, left);
  }
  usedImages(out, all);
  const doc = fromEditRecords([...out.values()]) as BoardDoc;
  // (each side threw away what the other left: a board has a page, so the person's stay)
  if (out.get(DOC)?.paged && !doc.pages?.length) return { doc: mine, same: false };
  return { doc, same: canon(doc) === canon(theirs) };
}

/** The two orders, woven together if the entries they share are still in order. Keep a new
 * prefix before the first old entry and a new suffix after the last, even if a step restores
 * entries at either end. */
function weave(left: string[], right: string[]): string[] | null {
  const at = new Map(left.map((k, i) => [k, i])), out: string[] = [];
  let i = 0, j = 0;
  for (let n = 0; n < right.length; n++) {
    const k = at.get(right[n]);
    if (k === undefined) continue;
    if (k < i) return null;
    while (j < n) out.push(right[j++]);
    while (i <= k) out.push(left[i++]);
    j++;
  }
  return out.concat(left.slice(i), right.slice(j));
}

/** Number each sibling list on one scale before merging an undo. Otherwise restoring a
 * deletion can put two notes at the same position and their ids decide which comes first. */
function alignOrder(from: Recs, step: Recs, to: Recs) {
  const sides = [from, step, to], lists = new Map<string, string[][]>();
  sides.forEach((records, i) => {
    for (const [key, r] of records) {
      if (r.type === "doc") continue;
      const group = r.type === "page" ? "pages" : JSON.stringify([r.type, r.page, r.type === "item" ? r.parent : ""]);
      let list = lists.get(group);
      if (!list) lists.set(group, list = [[], [], []]);
      list[i].push(key);
    }
  });
  for (const list of lists.values()) {
    // Re-keying a parallel group may have moved its entries to the end of the map.
    list.forEach((keys, i) => {
      if (sides[i].get(keys[0])?.type === "edge") keys.sort((a, b) => Number(sides[i].get(a)!.pos) - Number(sides[i].get(b)!.pos));
    });
    const [before, undo, current] = list;
    if ([undo, current].some((side) => side.length === before.length && side.every((k, i) => k === before[i]))) continue;

    // Give the surviving entries their old slots in order, even when the entries
    // have traded places. E.g. from BC to DCB uses slots D,B,C: the merge sees
    // B and C move, but an insertion of D alone would leave both in place.
    const old = new Set(before);
    const slots = (side: string[]) => {
      const present = new Set(side), kept = before.filter((k) => present.has(k));
      let i = 0;
      return side.map((k) => old.has(k) ? kept[i++] : k);
    };
    const orders = [before, slots(undo), slots(current)];
    const both = weave(before, orders[1]), all = both && weave(both, orders[2]);
    if (!all) continue;
    const pos = new Map(all.map((k, i) => [k, i]));
    list.forEach((keys, i) => keys.forEach((k, j) => { sides[i].get(k)!.pos = pos.get(orders[i][j]); }));
  }
}

/** An undo step (a whole board, from before the board went `from` → `to` elsewhere) with that change in it: what the person
 * did since the step is all that going back to it takes away. Null: it can't be. */
export function carry(step: BoardDoc, from: BoardDoc, to: BoardDoc): BoardDoc | null {
  if ([from, step, to].some(unnamed)) return null;
  const [P, U, M] = onPages(from, step, to).map(records);
  if (!matchEdges(P, U, M, true)) return null;
  alignOrder(P, U, M);
  for (const k of [...U.keys()]) if (P.has(k) && !M.has(k)) U.delete(k);
  keepEnds(P, M, U);
  onlyMoved(P, M, U);
  const all = joinImages(P, M, U);
  firstWins(P, M, U);
  const r = boardMerge3([...P.values()], [...U.values()], [...M.values()], work);
  if ("refused" in r) return null;
  const out: Recs = new Map(r.records.map((x) => [keyOf(x), x]));
  for (const c of r.reports) if (c.kind === "text-overlap") { const to1 = out.get(c.key), m = M.get(c.key); if (to1 && m) to1[c.field] = m[c.field]; }
  usedImages(out, all);
  const doc = fromEditRecords([...out.values()]) as BoardDoc;
  return out.get(DOC)?.paged && !doc.pages?.length ? to : doc;
}
