// What is open on a board to be written in (an item, an arrow's label, the board's title), as others change the board: what
// is typed in it is one person's, kept meanwhile or not (shared-text.ts), whatever the others did to the text, the item, its
// page or its arrow; with the page open (edit.ts), or, for one that ended, as the board is opened next (page.ts). Pure code.
import { canon } from "./merge";
import { takeIn } from "./take";
import { pageId } from "./typed-code";
import { SharedText, type SharedState, type Texts } from "./shared-text";
import type { BoardDoc, BoardPage, DocEdge, DocGroup, DocNode } from "./doc";

/** A field, or an item's, open here while others may write it too. */
export interface Open {
  texts: Texts;
  /** what it is of, in the document shown */
  here(d: BoardDoc): any;
  /** …in a document made of that one, whose page it is on is given: null: it isn't there */
  of(d: BoardDoc, page: BoardPage): any;
  /** …all it might be, in one made elsewhere */
  any(d: BoardDoc, page: BoardPage): any[];
  /** gone from what comes from elsewhere, with something typed in it: put back into `d` (none: it's the caller's to do) */
  back?(d: BoardDoc, page: BoardPage, was: BoardPage): any;
  /** what came from elsewhere is shown, with this in it */
  shown?(d: BoardDoc): void;
  /** theirs is shown until the next key */
  yields?: boolean;
  /** whether a field is still being written, or can't show another text (none given: no) */
  busy?(field: string): boolean;
  /** where it is, to be found again when the board is opened next */
  where(d: BoardDoc): Where | null;
}
type Where = { item: string } | { edge: number } | { title: true };
/** Something open as its page ended: where it was, and its texts. */
export type LeftOpen = Where & { page?: string; texts: SharedState[] };
/** What a page left as it ended: its board, what that was made from, and what was open on it. */
export interface Left { doc: BoardDoc; base: BoardDoc; open: LeftOpen[] }

/** Said as something open closes: nothing of it was the person's, or any more. */
export const DELETED = "**What you had open was deleted elsewhere.**";
/** Whether something of it is the person's still, for a change made of `base` (shared-text.ts `settled`). */
export const atStake = (o: Pick<Open, "texts" | "busy">, base: any) => [...o.texts].some(([k, t]) => t.mine && (!t.settled(base?.[k]) || !!o.busy?.(k)));

/** An item of a page, by its id, with where it is. */
export function find(doc: BoardDoc | BoardPage, id: string): { node: DocNode; parent: DocGroup | null; siblings: DocNode[] } | null {
  const walk = (list: DocNode[], parent: DocGroup | null): ReturnType<typeof find> => {
    for (const n of list) {
      if (n.id === id) return { node: n, parent, siblings: list };
      if (n.kind === "group") {
        const f = walk(n.children, n);
        if (f) return f;
      }
    }
    return null;
  };
  return walk(doc.nodes ?? [], null);
}
export const put = (n: any, k: string, v: unknown) => { if (v === undefined || (v === "" && k !== "code")) delete n[k]; else n[k] = v; };
const copy = <T>(d: T): T => JSON.parse(JSON.stringify(d));

export const itemOf = (id: string) => (_: BoardDoc, p: BoardPage) => find(p, id)?.node ?? null;
/** An item someone was writing in, taken away elsewhere: on its page again, at the top level. */
export const itemBack = (id: string) => (_: BoardDoc, p: BoardPage, was: BoardPage) => {
  const n = find(was, id)?.node;
  if (!n || (!p.id && !p.nodes)) return null;
  const made = copy(n);
  (p.nodes ??= []).push(made);
  return made;
};
/** The arrow `i` of `before`, in `after`: the one between its ends; of several, the one like it, or the only one unlike the
 * others there were. -1: gone, or not to be told. */
export function edgeIn(before: BoardPage, after: BoardPage, i: number): number {
  const old = before.edges ?? [], e = old[i], edges = after.edges ?? [];
  if (!e) return -1;
  const ends = (x: DocEdge) => x.from === e.from && x.to === e.to, there = edges.filter(ends), was = old.filter(ends);
  if (there.length === 1 && was.length === 1) return edges.indexOf(there[0]);
  const like = there.filter((x) => canon(x) === canon(e));
  if (like.length === 1 && was.filter((x) => canon(x) === canon(e)).length === 1) return edges.indexOf(like[0]);
  const rest = [...there];
  for (const x of was) if (x !== e) { const k = rest.findIndex((y) => canon(y) === canon(x)); if (k >= 0) rest.splice(k, 1); }
  return rest.length === 1 ? edges.indexOf(rest[0]) : -1;
}
/** …taken away elsewhere with its label being written: again there, if its ends are; its place in the list, or -1. */
export function edgeBack(p: BoardPage, x: DocEdge | undefined): number {
  if (!x || !find(p, x.from) || !find(p, x.to) || p.edges?.some((y) => canon(y) === canon(x))) return -1;
  return (p.edges ??= []).push({ ...x }) - 1;
}

/** A document made without what is typed in what is open, by what is known now. */
export function without(opens: Open[], page: (d: BoardDoc) => BoardPage, texts = opens.map((o) => o.texts)): (d: BoardDoc) => BoardDoc {
  return (d) => {
    const x = copy(d);
    // (the last opened first: what it says was made of what the one before says)
    for (let i = opens.length - 1; i >= 0; i--) for (const n of opens[i].any(x, page(x))) for (const [k, t] of texts[i]) put(n, k, t.bare(n[k]));
    return x;
  };
}
/** The board comes from elsewhere, `base` → `theirs`, as `d` with what the page has of its own (`prev`, shown now) in it:
 * what is typed in what is open is this person's, as if none of it had been kept yet. `d` with it, whether that is more than
 * they have, the documents without it (for Undo), and what is to be told once it is shown. Null: nothing open. */
export function joinOpen(opens: Open[], prev: BoardDoc, base: BoardDoc, theirs: BoardDoc, d: BoardDoc, page: (d: BoardDoc) => BoardPage) {
  if (!opens.length) return null;
  const copies = opens.map((o) => new Map([...o.texts].map(([k, t]) => [k, t.copy()])) as Texts);
  let out = copy(d), own = false;
  const its: { t: any; b: any; n: any }[] = [];
  opens.forEach((o, i) => {
    const b = o.of(base, page(base)), t = o.of(theirs, page(theirs)), mine = atStake(o, b);
    let n = o.of(out, page(out));
    if (!n && mine && o.back) {
      // (taken away there: as anything one side changed and the other took away)
      const r = takeIn(without(opens, page)(prev), prev, out);
      if (r && o.of(r.doc, page(r.doc))) {
        out = r.doc;
        its.forEach((x, j) => { x.n = opens[j].of(out, page(out)); });
        n = o.of(out, page(out));
      } else n = o.back(out, page(out), page(prev));
      own ||= !!n;
    }
    its.push({ t, b, n });
  });
  for (const { t, b, n } of its.filter((x, i) => x.n && its.findIndex((y) => y.n === x.n) === i)) {
    // (left just now, and opened again, once or more: the last that knows what theirs was made of takes it in, then each
    //  opened after it, as made of what it was opened with; those before go on from that, stillLeft)
    const all = opens.flatMap((o, i) => (its[i].n === n ? [{ o, texts: copies[i] }] : []));
    for (const k of all[0].texts.keys()) {
      const xs = all.map((x) => x.texts.get(k)).filter((x): x is SharedText => !!x), i = Math.max(0, b ? xs.findLastIndex((x) => x.knows(b[k])) : 0);
      let v = xs[xs.length - 1].now;
      // (a text as any by now: theirs stands, in the field too)
      if (t && b && (t[k] ?? "") !== (b[k] ?? "") && xs.every((x) => x.settled(b[k])) && !all.some((x) => x.o.busy?.(k))) {
        v = t[k];
        for (const x of all) if (x.texts.has(k)) x.texts.set(k, x.texts.get(k)!.stand(v));
      } else if (t && !(b && xs[i].knows(b[k]) && (t[k] ?? "") === (b[k] ?? ""))) xs.slice(i).forEach((x, j) => { v = x.take(j ? x.opened : b ? b[k] : x.now, j ? v : t[k], all[0].o.yields); });
      put(n, k, v);
      if (!t || (v ?? "") !== (t[k] ?? "")) own = true;
    }
  }
  const bare = without(opens, page, copies);
  return { doc: out, own, bare, shown: (now: BoardDoc) => opens.forEach((o, i) => { for (const [k, t] of copies[i]) o.texts.set(k, t); o.shown?.(now); }) };
}

/** Of what was left a moment ago, what still says what was typed there, itself or as what is open there again (`now`)
 * goes on from it; not what the person changed or deleted otherwise, by Undo say. */
export function stillLeft(lately: Open[], now: Open[], d: BoardDoc): Open[] {
  const stay = [...now];
  for (const o of [...lately].reverse()) {
    const n = o.here(d), next = n && stay.find((x) => x.here(d) === n);
    if (n && [...o.texts].every(([k, t]) => { const l = next?.texts.get(k); return l ? t.goesOn(l) : (n[k] ?? "") === (t.now ?? ""); })) stay.unshift(o);
  }
  return stay.slice(0, stay.length - now.length);
}
/** What is open, with something typed in it (taken back since, too), to be kept as the page ends. */
export function leftOpen(opens: Open[], d: BoardDoc, p: BoardPage): LeftOpen[] {
  return opens.flatMap((o) => {
    const w = o.where(d);
    return w && [...o.texts.values()].some((t) => t.seenMine) ? [{ ...w, page: pageId(d, p), texts: [...o.texts].map(([k, t]) => ({ ...t.state, key: k }) as SharedState) }] : [];
  });
}
/** What a page left as it ended, in the board as it is now; null: that can't be told. */
export function joinLeft(l: Left, now: BoardDoc): BoardDoc | null {
  const m = takeIn(l.base, l.doc, now);
  if (!m) return null;
  let d = m.doc;
  for (const id of new Set(l.open.map((o) => o.page))) {
    const page = (x: BoardDoc): BoardPage => (x.pages?.length ? x.pages.find((p) => pageId(x, p) === id) ?? { id: "", nodes: [] } : (x as BoardPage)), where = () => null;
    const opens = l.open.filter((o) => o.page === id).map((o): Open => {
      const texts: Texts = new Map(o.texts.map((s) => [(s as SharedState & { key: string }).key, SharedText.from(s)]));
      if ("item" in o) return { texts, where, here: (x) => itemOf(o.item)(x, page(x)), of: itemOf(o.item), any: (x, p) => [itemOf(o.item)(x, p)].filter(Boolean), back: itemBack(o.item) };
      if ("title" in o) return { texts, where, here: (x) => x, of: (x) => x, any: (x) => [x] };
      const e = page(l.doc).edges?.[o.edge];
      let at = -1;
      return {
        texts, where, here: () => e, of: (_, p) => p.edges?.[edgeIn(page(l.doc), p, o.edge)] ?? p.edges?.[at] ?? null,
        any: (_, p) => (p.edges ?? []).filter((x) => x.from === e?.from && x.to === e?.to),
        back: (_, p) => p.edges?.[(at = edgeBack(p, e))] ?? null,
      };
    });
    // (the board says the very same already: that stands; else whether it was put there before is known by its save, page.ts)
    const has = opens.flatMap((o) => {
      const n = o.of(now, page(now)), was = o.of(l.doc, page(l.doc));
      return n && was ? [...o.texts.keys()].flatMap((k) => ((n[k] ?? "") === (was[k] ?? "") ? [{ o, k, v: n[k] }] : [])) : [];
    });
    for (const { o, k } of has) o.texts.delete(k);
    d = joinOpen(opens, l.doc, l.base, now, d, page)?.doc ?? d;
    for (const { o, k, v } of has) { const n = o.of(d, page(d)); if (n) put(n, k, v); }
  }
  return d;
}
