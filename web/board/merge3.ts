// Boards merged by records, on documents alone: no page, no store (cached.ts, which opens from a copy, uses it, and so does
// web/workspace/merge-both.ts).
import { cleanDoc, getOwn, setOwn, type BoardDoc } from "./doc";
import { fromRecords, toRecords } from "./history";

/** What both sides changed: kept as ours. */
export interface Conflict { type: string; page: string; id: string; field: string }

// (a record's key: its type, page and id, whatever they hold, CORR-3D2-3)
const recKey = (r: any) => JSON.stringify([r.type, r.page, r.id]);
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
/** Records (a list) as fromRecords reads them. */
export const records = (rs: any[]) => {
  const match = (where: any) => (r: any) => Object.entries(where).every(([k, v]) => r[k] === v);
  return { get: (w: object) => rs.filter(match(w)), getOne: (w: object) => rs.find(match(w)), set: () => { throw new Error("read only"); }, delete: () => { throw new Error("read only"); }, isEqual: () => false } as any;
};

/**
 * Three documents merged by records (history.ts: the document, its pages,
 * items and edges, keyed): from `base`, a record or a field changed on one
 * side only takes that side's change, a record added or removed on one side
 * is added or removed; changed on both sides differently, ours is kept and
 * listed.  The pictures' sizes merge by name.
 */
export function merge3(base: BoardDoc, ours: BoardDoc, theirs: BoardDoc): { doc: BoardDoc; conflicts: Conflict[] } {
  const baseRecs = toRecords(base);
  const by = (rs: any[]) => new Map(rs.map((r) => [recKey(r), r]));
  const oRecs = aligned(baseRecs, toRecords(ours), "o"), tRecs = aligned(baseRecs, toRecords(theirs), "t");
  // (pages that cannot be told apart: ours, and said so, CORR-EB9-2)
  if (!oRecs || !tRecs) return { doc: cleanDoc(ours), conflicts: [{ type: "page", page: "", id: "", field: "pages" }] };
  const B = by(baseRecs), O = by(oRecs), T = by(tRecs), out: any[] = [], conflicts: Conflict[] = [];
  for (const k of new Set([...B.keys(), ...O.keys(), ...T.keys()])) {
    const b = B.get(k), o = O.get(k), t = T.get(k);
    let r: any;
    if (same(o, b)) r = t;
    else if (same(t, b) || same(o, t)) r = o;
    // (removed on one side, changed on the other: kept, changed)
    else if (!o || !t) { r = o ?? t; const x = o ?? t; conflicts.push({ type: x.type, page: x.page, id: x.id, field: "" }); }
    else {
      r = {};
      for (const f of new Set([...Object.keys(b ?? {}), ...Object.keys(o), ...Object.keys(t)])) {
        const fb = getOwn(b, f), fo = getOwn(o, f), ft = getOwn(t, f);
        let v: unknown;
        if (f === "images" && o.type === "doc") {
          // (by name: added on either side, removed on one, changed on both differently: ours, CORR-3D2-4)
          const out: Record<string, unknown> = {};
          for (const name of new Set([...Object.keys(fb ?? {}), ...Object.keys(fo ?? {}), ...Object.keys(ft ?? {})])) {
            const ib = getOwn(fb as Record<string, unknown> | undefined, name), io = getOwn(fo as Record<string, unknown> | undefined, name), it = getOwn(ft as Record<string, unknown> | undefined, name);
            let x: unknown;
            if (same(io, ib)) x = it;
            else if (same(it, ib) || same(io, it)) x = io;
            // (changed on both sides: ours, a removal too, CORR-891-4)
            else { x = io; conflicts.push({ type: "doc", page: "", id: "", field: "images." + name }); }
            if (x !== undefined) setOwn(out, name, x);
          }
          v = Object.keys(out).length ? out : undefined;
        }
        else if (same(fo, fb)) v = ft;
        else if (same(ft, fb) || same(fo, ft)) v = fo;
        else { v = fo; conflicts.push({ type: o.type, page: o.page, id: o.id, field: f }); }
        if (v !== undefined) setOwn(r, f, v);
      }
    }
    if (r) out.push(r);
  }
  // (a page removed on one side: its items, kept by the other, go to the first page; a group removed: its members to the top level)
  const pages = new Set(out.filter((r) => r.type === "page").map((r) => r.page)), paged = out.some((r) => r.type === "doc" && r.paged);
  const first = out.filter((r) => r.type === "page").sort((a, b) => (a.pos ?? 0) - (b.pos ?? 0))[0]?.page ?? "";
  const groups = new Set(out.filter((r) => r.type === "item" && r.kind === "group").map((r) => JSON.stringify([r.page, r.id])));
  for (const r of out) {
    if ((r.type === "item" || r.type === "edge") && paged && !pages.has(r.page)) r.page = first;
    if (r.type === "item" && r.parent && !groups.has(JSON.stringify([r.page, r.parent]))) r.parent = "";
  }
  // (no edges where ours had none: the records always give a list)
  const doc = fromRecords(records(out)) as any;
  const bare = (m: any, o: any) => { if (m && Array.isArray(m.edges) && !m.edges.length && !o?.edges) delete m.edges; };
  bare(doc, ours);
  (doc.pages ?? []).forEach((p: any, i: number) => bare(p, ours.pages?.find((q) => q.id !== undefined && q.id === p.id) ?? (p.id === undefined ? ours.pages?.[i] : undefined)));
  return { doc: cleanDoc(doc), conflicts };
}

// A side's pages without ids (a document from elsewhere: the store gives
// pages ids at open, CORR-DB8-1), keyed as the base's they are: records key
// such a page by its place, which a page put in front of it changes
// (CORR-891-2).  Each is matched to the base page (one this side does not
// have by its id) it shares most with: its items, its title, and each of
// its other fields (intro, slide, background, tour, template) with the same
// value.  Only a match that is the one best both ways is taken: the base
// page is this page's unique best, and this page the base page's unique best
// among this side's (CORR-DAF-3).  Otherwise (a tie, a page whose best
// prefers another, or a page matching none while a base page is left) which
// page it is cannot be told: null (the caller keeps ours, and says so,
// CORR-DB8-3).  Never a guess, by place or otherwise.
function aligned(baseRecs: any[], recs: any[], side: string): any[] | null {
  const pagesOf = (rs: any[]) => rs.filter((r) => r.type === "page").sort((a, b) => (a.pos ?? 0) - (b.pos ?? 0));
  const sp = pagesOf(recs).filter((r) => r.anon === true);
  if (!sp.length) return recs;
  const own = new Set(pagesOf(recs).filter((r) => r.anon !== true).map((r) => r.page));
  const bp = pagesOf(baseRecs).filter((r) => !own.has(r.page));
  const itemsOf = (rs: any[], pid: string) => new Set(rs.filter((r) => r.type === "item" && r.page === pid).map((r) => r.id));
  const bItems = bp.map((p) => itemsOf(baseRecs, p.page)), sItems = sp.map((p) => itemsOf(recs, p.page));
  const fields = (r: any) => Object.entries(r).filter(([k]) => !["type", "page", "id", "pos", "anon", "title"].includes(k));
  const score = (j: number, i: number) => {
    const p = sp[j], q = bp[i];
    let n = 0;
    for (const id of sItems[j]) if (bItems[i].has(id)) n++;
    if (p.title && p.title === q.title) n += 0.5;
    for (const [k, v] of fields(p)) if (k in q && same(v, q[k])) n += 0.25;
    return n;
  };
  const S = sp.map((_, j) => bp.map((_, i) => score(j, i)));
  // (the one best of a row of scores, -1 for a tie; none above 0: undefined)
  const unique = (v: number[]) => { const best = Math.max(0, ...v); if (best === 0) return undefined; const at = v.flatMap((x, k) => (x === best ? [k] : [])); return at.length === 1 ? at[0] : -1; };
  const to = new Map<number, number>(), chosen = new Map<number, number>();
  for (let j = 0; j < sp.length; j++) {
    const i = unique(S[j]);
    if (i === undefined) continue;
    // (a tie for its best: which it is cannot be told)
    if (i < 0) return null;
    // (its best base page's best is another page, or a tie: not mutual)
    if (unique(S.map((row) => row[i])) !== j) return null;
    chosen.set(i, j);
    to.set(j, i);
  }
  // (a page matching none while a base page is left: it may be that one)
  if (sp.some((_, j) => !to.has(j)) && bp.some((_, i) => !chosen.has(i))) return null;
  // (keys: the base page's; a new page's, none any page has)
  const used = new Set([...baseRecs, ...recs].filter((r) => r.type === "page").map((r) => r.page));
  const key = new Map<string, string>();
  sp.forEach((p, j) => {
    const i = to.get(j);
    if (i !== undefined) key.set(p.page, bp[i].page);
    else { let k = `#${side}${j}`; while (used.has(k)) k += "#"; used.add(k); key.set(p.page, k); }
  });
  return recs.map((r) => (key.has(r.page) ? { ...r, page: key.get(r.page) } : r));
}

/** A document from elsewhere whose pages lack ids, after the store gave its
 * pages ids: each such page given the id of the page of `base` it is
 * (aligned(), strictly), a new one an id of its own; `theirs` itself if
 * every page has an id; null if which page is which cannot be told. */
export function adopted(base: BoardDoc, theirs: BoardDoc): BoardDoc | null {
  if (!theirs.pages?.some((p) => p.id == null)) return theirs;
  const baseRecs = toRecords(base), recs = aligned(baseRecs, toRecords(theirs), "t");
  if (!recs) return null;
  const known = new Set(baseRecs.filter((r) => r.type === "page").map((r) => r.page));
  const taken = new Set(recs.filter((r) => r.type === "page").map((r) => r.page));
  const fresh = new Map<string, string>();
  for (const r of recs) if (r.type === "page" && r.anon === true && !known.has(r.page)) {
    let k; do k = "p" + Math.random().toString(36).slice(2, 10); while (taken.has(k));
    taken.add(k);
    fresh.set(r.page, k);
  }
  const out = recs.map((r) => {
    const page = fresh.get(r.page) ?? r.page;
    if (r.type === "page" && r.anon === true) { const { anon: _a, ...x } = r; return { ...x, page, anon: false }; }
    return page === r.page ? r : { ...r, page };
  });
  return identified(cleanDoc(fromRecords(records(out))));
}

/** `d` with an id for each page without one (the file keeps them: a page's
 * identity in a merge, CORR-EB9-2); `d` itself if every page has one. */
export function identified(d: BoardDoc): BoardDoc {
  if (!d.pages?.some((p) => p.id == null)) return d;
  const taken = new Set(d.pages.map((p) => p.id).filter((x) => x != null) as string[]);
  const fresh = () => { let k; do k = "p" + Math.random().toString(36).slice(2, 10); while (taken.has(k)); taken.add(k); return k; };
  return { ...d, pages: d.pages.map((p) => (p.id == null ? { ...p, id: fresh() } : p)) };
}
