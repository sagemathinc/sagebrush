// What is typed in a note that's open and isn't the board's yet (it is once the note is left: inplace.ts), as a small text
// the board's host keeps while it's typed (BoardHost.typed in mount.ts), so that a page that goes, or crashes, loses none
// of it: which note, what its fields said as it was opened, and what they say now. Put back by the rule by which a note
// being written takes in a change made elsewhere: a field only typed in gets what was typed; a text changed on both sides
// has both. Pure code, but for what it's given.
import type { BoardDoc, DocNode } from "./doc";
import { find } from "./edit";
import { TEXT_FIELDS } from "./merge";
import { typedOver } from "./take";

/** What is written in an item where it is. */
export const FIELDS = ["title", "text", "color", "image", "code", "hideCode", "detail", "ref"];
export interface TypedNote {
  id: string;
  page: { at: number; id?: string };
  /** its item as it was opened, or last kept (a group's without what is in it) */
  node: any;
  /** the fields typed in: what they said then, and now (null: nothing) */
  was: { [field: string]: unknown };
  now: { [field: string]: unknown };
}
const same = (a: unknown, b: unknown) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);

/** One field: `now` in the document; `had`, there as the item was opened; `said`, the editor's field then; `typed`, now. */
export function joined(k: string, now: any, had: any, said: any, typed: any): any {
  if (same(now, had) || same(now, typed)) return typed;
  if (same(typed, said)) return now;
  // (a title that has both sides' words already, one after the other: each side's part by itself, as a text's paragraphs are)
  if (k === "title" && [said, typed, now].every((x) => typeof x === "string" && x.includes(" / "))) {
    const [a, b, c] = [said, typed, now].map((x) => x.replaceAll(" / ", "\n\n"));
    return typedOver("text", a, b, c).replaceAll("\n\n", " / ");
  }
  return typeof typed === "string" && typeof now === "string" && TEXT_FIELDS.includes(k) ? typedOver(k, said ?? "", typed, now) : typed ?? now;
}
/** What an item's fields say in its editor as it is opened. */
export function fieldsOf(n: any): any {
  const o: any = {}, set = (k: string, v: unknown) => { if (v) o[k] = v; }, t = (v: unknown) => (typeof v === "string" ? v.trim() : "");
  set("title", t(n.title)); set("text", t(n.text)); set("color", n.color);
  if (n.kind === "group") return o;
  set("image", n.image); set("code", typeof n.code === "string" ? n.code.replace(/\s+$/, "") : ""); set("hideCode", !!o.code && !!n.hideCode);
  set("detail", t(n.detail)); set("ref", t(n.ref));
  return o;
}
/** The note as it's kept: null, nothing typed in it. (A picture is the board's as soon as it's put in.) */
export function typedNote(id: string, page: TypedNote["page"], node: any, said: any, fields: any): TypedNote | null {
  const was: any = {}, now: any = {};
  for (const k of FIELDS) if (k !== "image" && !same(said[k], fields[k])) { was[k] = said[k] ?? null; now[k] = fields[k] ?? null; }
  if (!Object.keys(now).length) return null;
  const { children: _, ...rest } = node;
  return { id, page, node: rest, was, now };
}
/** What was typed, put into the item as it is now. */
export function typedInto(n: any, t: TypedNote): void {
  for (const k of Object.keys(t.now)) {
    const v = joined(k, n[k], t.node[k], t.was[k], t.now[k]);
    if (v === undefined || v === null || v === "" && k !== "code") delete n[k]; else n[k] = v;
  }
}
/** Which of the board's pages, from 0, it is on; null: that page is gone. */
export function pageOfTyped(d: BoardDoc, t: TypedNote): number | null {
  if (!d.pages?.length) return 0;
  const byId = t.page.id === undefined ? -1 : d.pages.findIndex((p) => p.id === t.page.id);
  if (byId >= 0) return byId;
  const at = d.pages[t.page.at];
  if (at && find(at, t.id)) return t.page.at;
  const has = d.pages.findIndex((p) => find(p, t.id));
  return has >= 0 ? has : null;
}
/** The page it goes into: the one it is on, or, that gone, the one at its place. */
const placeOf = (d: BoardDoc, t: TypedNote): number => pageOfTyped(d, t) ?? Math.min(t.page.at, d.pages!.length - 1);
const pageAt = (d: BoardDoc, at: number): any => (d.pages?.length ? d.pages[at] : d);
/** Put back into the board: into its item, or, that gone, as the item it was, at its place. */
export function putBack(d: BoardDoc, t: TypedNote): void {
  const pg = pageAt(d, placeOf(d, t)), n = find(pg, t.id)?.node;
  if (n) return typedInto(n, t);
  // (its words cleared, and then the item deleted: nothing to keep)
  if (!Object.values(t.now).some((v) => typeof v === "string" && v)) return;
  const back = JSON.parse(JSON.stringify(t.node));
  typedInto(back, t);
  if (back.kind === "group") back.children = [];
  delete back.image; // (its picture went with it)
  (pg.nodes ??= []).push(back as DocNode);
}
/** The board's code: that of each item, and a question's check and hints; where it is, and what it says. */
const codes = (d: BoardDoc) => (d.pages?.length ? d.pages : [d]).flatMap((p, i) => {
  const l: { at: string; code: string }[] = [];
  const add = (id: string, k: string, v: unknown) => { if (v && v !== "") l.push({ at: JSON.stringify([i, id, k]), code: typeof v === "string" ? v : JSON.stringify(v, null, 1) }); };
  const walk = (ns: any) => { for (const n of ns ?? []) { for (const k of ["code", "check", "hints"]) add(n.id, k, n[k]); walk(n.children); } };
  walk(p.nodes);
  return l;
});
/** The board's code that would change with it put back: `code`, as it would stand there (what was typed, or that of an item there
 * no more), or, `out`, what would be taken out. */
export function codeChanged(d: BoardDoc, t: TypedNote): { code: string; out?: true }[] {
  const c = JSON.parse(JSON.stringify(d)), had = codes(d), was = new Map(had.map((x) => [x.at, x.code]));
  putBack(c, t);
  const now = codes(c), is = new Set(now.map((x) => x.at));
  return [...now.filter((x) => was.get(x.at) !== x.code).map(({ code }) => ({ code })), ...had.filter((x) => !is.has(x.at)).map(({ code }) => ({ code, out: true as const }))];
}
/** What was typed in one item (wherever it was then: the one it goes into), one time after another: with code, one note that says the last of it (`keys`: which they were), and the
 * code typed before that, `earlier`, but for what the board has. The others stay each by itself. In their order. */
export interface Folded<K> { keys: K[]; t: TypedNote; earlier: string[] }
export function folded<K>(d: BoardDoc, l: Iterable<readonly [K, TypedNote]>): Folded<K>[] {
  const all = [...l], item = (t: TypedNote) => JSON.stringify([placeOf(d, t), t.id]), coded = new Set(all.filter(([, t]) => Object.hasOwn(t.now, "code")).map(([, t]) => item(t)));
  const by = new Map<unknown, [K, TypedNote][]>();
  for (const x of all) { const at = coded.has(item(x[1])) ? item(x[1]) : x, had = by.get(at); if (had) had.push(x); else by.set(at, [x]); }
  return [...by.values()].map((l) => {
    const ts = l.map(([, t]) => t), n = find(pageAt(d, placeOf(d, ts[0])), ts[0].id)?.node as any;
    const typed = ts.filter((t) => Object.hasOwn(t.now, "code")).map((t) => t.now.code), last = typed.at(-1);
    const earlier = [...new Set(typed.filter((c): c is string => typeof c === "string" && !!c && !same(c, last) && !same(c, n?.code)))];
    return { keys: l.map(([k]) => k), t: ts.length > 1 ? asOne(ts, n) : ts[0], earlier };
  });
}
/** Typed in one item one after another, as one note, on what the item was before them. `n`: the item as it is now: where it has
 * some of them already (saved before the page went), on that. */
function asOne(ts: TypedNote[], n: any): TypedNote {
  const last = ts.at(-1)!, node = { ...last.node }, was: any = {}, now: any = {};
  for (const k of new Set(ts.flatMap((t) => Object.keys(t.now)))) {
    let l = ts.filter((t) => Object.hasOwn(t.now, k));
    // (from the first typed on what it has; else from what follows the last it has)
    const on = n ? l.findIndex((t) => same(n[k], t.node[k])) : -1, has = n && on < 0 ? l.findLastIndex((t) => same(n[k], t.now[k])) : -1, known = on >= 0 || has >= 0;
    if (known) l = l.slice(on >= 0 ? on : Math.min(has + 1, l.length - 1));
    const [a, ...more] = l, base = known && k === "code" ? n[k] : a.node[k];
    // (code: the last; words: with those typed before, if they weren't typed over them)
    let v: any = a.now[k];
    for (const b of more) v = k === "code" ? b.now[k] : joined(k, v, b.node[k], b.was[k], b.now[k]);
    if (base === undefined) delete node[k]; else node[k] = base;
    // (as it was, in the end: nothing of it changes)
    now[k] = (on >= 0 && same(v, a.was[k]) ? base : v) ?? null;
    was[k] = a.was[k];
  }
  return { ...last, node, was, now };
}
/** Whether the board has all of it. */
export function hasTyped(d: BoardDoc, t: TypedNote): boolean {
  const c = JSON.parse(JSON.stringify(d));
  putBack(c, t);
  return same(c, d);
}
/** Whether what was typed, in the board since, is wanted there no more: the person deleted its item, or took it back
 * (`undone`). To put it back would be against that. */
export function givenUp(d: BoardDoc, t: TypedNote, undone: boolean): boolean {
  return !(d.pages?.length ? d.pages : [d]).some((p) => find(p, t.id)) || (undone && !hasTyped(d, t));
}
const PARTS = ["id", "page", "node", "was", "now"], NOT_TYPED = ["id", "children", "image", "__proto__"];
/** Whether this page knows all that it says: only then is its note opened again with it. Another is put into the board, whole. */
export function allKnown(t: TypedNote): boolean {
  return Object.keys(t).every((k) => PARTS.includes(k));
}
/** A text kept, read: what is such a note, in the fields this page knows; and what it can't read (`rest`: a newer page kept it,
 * a field of such a note too), to be kept as it is. */
export function readKept(text: string): { notes: TypedNote[]; rest: unknown[] } {
  let l: unknown;
  try { l = JSON.parse(text); } catch { l = text; }
  const ok = ([k, v]: [string, unknown]) => !NOT_TYPED.includes(k) && (!FIELDS.includes(k) || v === null || (k === "hideCode" ? typeof v === "boolean" : typeof v === "string"));
  const all = (o: any) => !!o && typeof o === "object" && !Array.isArray(o) && Object.entries(o).every(ok);
  const notes: TypedNote[] = [], rest: unknown[] = [];
  for (const t of (Array.isArray(l) ? l : [l]) as any[]) {
    const its = typeof t?.id === "string" && t.id && t.node?.id === t.id && Number.isInteger(t.page?.at) && t.page.at >= 0 && all(t.now) && all(t.was) && Object.keys(t.now).length;
    if (!its || notes.length === 50) { if (t !== null && t !== "") rest.push(t); continue; }
    const { children: _, ...node } = t.node, { id, ...page } = t.page, note = { ...t, page: { ...page, ...(typeof id === "string" ? { id } : {}) }, node };
    if (Object.keys(t.now).every((k) => FIELDS.includes(k))) { notes.push(note); continue; }
    // (the board holds no field this page doesn't know: those stay kept by themselves, and the rest is a note like any other)
    const only = (o: any, known: boolean) => Object.fromEntries(Object.entries(o).filter(([k]) => FIELDS.includes(k) === known)), now = only(t.now, true);
    rest.push({ ...t, was: only(t.was, false), now: only(t.now, false) });
    if (Object.keys(now).length) notes.push({ id: t.id, page: note.page, node, was: only(t.was, true), now });
  }
  return { notes, rest };
}
export const readTyped = (text: string): TypedNote[] => readKept(text).notes;
