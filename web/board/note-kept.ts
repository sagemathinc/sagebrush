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
/** Put back into the board: into its item, or, that gone, as the item it was, at its place. */
export function putBack(d: BoardDoc, t: TypedNote): void {
  const at = pageOfTyped(d, t), pg = d.pages?.length ? d.pages[at ?? Math.min(t.page.at, d.pages.length - 1)] : d, n = find(pg, t.id)?.node;
  if (n) return typedInto(n, t);
  // (its words cleared, and then the item deleted: nothing to keep)
  if (!Object.values(t.now).some((v) => typeof v === "string" && v)) return;
  const back = JSON.parse(JSON.stringify(t.node));
  typedInto(back, t);
  if (back.kind === "group") back.children = [];
  delete back.image; // (its picture went with it)
  (pg.nodes ??= []).push(back as DocNode);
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
/** A text kept, read: only what is such a note. */
export function readTyped(text: string): TypedNote[] {
  let l: unknown;
  try { l = JSON.parse(text); } catch { return []; }
  const ok = (v: unknown, k: string) => v === null || (k === "hideCode" ? typeof v === "boolean" : typeof v === "string");
  const some = (o: any): any => (o && typeof o === "object" ? Object.fromEntries(FIELDS.filter((k) => k !== "image" && Object.hasOwn(o, k) && ok(o[k], k)).map((k) => [k, o[k]])) : {});
  return (Array.isArray(l) ? l.slice(0, 50) : []).flatMap((t: any) => {
    if (typeof t?.id !== "string" || !t.id || t.node?.id !== t.id || typeof t.node !== "object" || !Number.isInteger(t.page?.at) || t.page.at < 0) return [];
    const now = some(t.now), { children: _, ...node } = t.node;
    return Object.keys(now).length ? [{ id: t.id, page: { at: t.page.at, ...(typeof t.page.id === "string" ? { id: t.page.id } : {}) }, node, was: some(t.was), now }] : [];
  });
}
