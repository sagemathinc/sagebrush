// A board of a place (a host's .board.json), edited in the board's own frame and saved to its file.  The frame
// (/frame/board/, an origin of its own: a board's code is the file's, never this page's) shows it and sends what the
// person does as edits; this side holds the board, applies them, and has its text for the file
// (web/board-host-protocol.md, "Editing: a host that saves the board").  Saving, conflicts and what's kept while the
// place is away are the file view's, as for any text (location-file.ts, with boardMerge as its merge).
//
// The board is kept twice: as the frame has it (edit-state.ts), and as the file does (lossless.ts), so nothing the
// frame doesn't know of is lost from the file.  Pictures go to the frame apart from the board, and are in the file.

import { BOARD_PAGES } from "../../workspace/hostlink/sign-out";
import { editState, type Change, type EditState } from "../../board/edit-state";
import { bytesAre, editRecords, fromEditRecords, roundTrips, serialize } from "../../board/lossless";
import { boardMerge3, canon, keyOf, type Rec } from "../../board/merge";
import { FORMAT, VERSION, carryFields, formatError, isBoard } from "../../board/doc";
import { imageSizeOf, MAX_PIXELS, MAX_SIDE } from "../../image-size";
import type { Look } from "../../timetravel/space-look";

const uuid = () => crypto.randomUUID();
/** A picture the frame has apart from the board: named by its bytes, of a type and size the frame takes. */
const PICTURE = /^i[0-9a-f]{32}$/, SOURCE = /^data:(image\/(?:png|jpeg|gif|webp));base64,([A-Za-z0-9+/]+={0,2})$/;
/** One picture, all of a board's (as they are kept: base64), and how many may be on their way in at once. */
export const PICTURE_MAX = 2_000_000, PICTURES_MAX = Math.ceil((32 * 2 ** 20 * 4) / 3), PICTURES_AT_ONCE = 4;
const MESSAGE_MAX = 1000 * 1024, CHANGES_MAX = 900;
type Pictures = { [name: string]: { w: number; h: number; src?: string } };
const clone = <T>(x: T): T => JSON.parse(JSON.stringify(x));

interface Read { doc: any; end: string; reopen?: Map<string, string> }
/** A file's text as a board, or why it isn't one.  An empty file is an empty board. */
function parseBoard(text: string): Read {
  if (!text.trim()) return { doc: { format: FORMAT, version: VERSION, title: "Untitled", nodes: [], edges: [] }, end: "\n" };
  let doc: any;
  try { doc = JSON.parse(text); } catch { throw new Error("The file isn't a whiteboard as it is now."); }
  const bad = formatError(doc);
  if (bad) throw new Error(bad);
  if (!isBoard(doc)) throw new Error("The file isn't a whiteboard as it is now.");
  return { doc, end: /\n$/.test(text) ? "\n" : "" };
}
/** Whether a file's text is a board; an empty one may be one that is just being written. */
export function wholeBoard(text: string): boolean { try { return !!text.trim() && !!parseBoard(text); } catch { return false; } }
/** …as one that can be edited without losing anything, or why not.  `like`: the pages it had before (withPageIds). */
export function readBoard(text: string, like?: Page[]): Read {
  const r = parseBoard(text), doc = withPageIds(r.doc, like);
  const same = roundTrips(doc);
  if (same.ok === false) throw new Error(same.at === "format" ? "The file doesn't say it's a Sagebrush whiteboard." : `Part of this whiteboard (${same.at}) can't be edited here.`);
  // A live edit keeps a page's working id. On a fresh read an unnamed
  // page gets an id from its new contents. Remember that one for reload.
  if (like && doc !== r.doc) {
    const fresh = withPageIds(r.doc).pages;
    const reopen = new Map<string, string>();
    doc.pages.forEach((p: Page, i: number) => { if (p.id && p.id !== fresh[i].id) reopen.set(p.id, fresh[i].id); });
    return { doc, end: r.end, reopen };
  }
  return { doc, end: r.end };
}
const write = (r: Read) => serialize(r.doc) + (r.end && !serialize(r.doc).endsWith("\n") ? r.end : "");

// ---- which page is which, where the file gives them no ids
type Page = { id?: string | null; title?: unknown; nodes?: any[]; [k: string]: unknown };
/** An id given here: made of what was on the page then. */
const GIVEN = /^p-[0-9a-f]{14}(-\d+)?$/;
const hash = (s: string) => {
  let a = 0xdeadbeef, b = 0x41c6ce57;
  for (let i = 0; i < s.length; i++) { const c = s.charCodeAt(i); a = Math.imul(a ^ c, 2654435761); b = Math.imul(b ^ c, 1597334677); }
  a = Math.imul(a ^ (a >>> 16), 2246822507) ^ Math.imul(b ^ (b >>> 13), 3266489909);
  b = Math.imul(b ^ (b >>> 16), 2246822507) ^ Math.imul(a ^ (a >>> 13), 3266489909);
  return ((b >>> 0) % 2 ** 24).toString(16).padStart(6, "0") + (a >>> 0).toString(16).padStart(8, "0");
};
const onIt = (p: Page) => { const { id: _, ...rest } = p; return canon(rest); };
/** A page's notes, each as its id, or (`whole`) with all it says of itself. */
const notesOf = (p: Page, whole: boolean) => { const out = new Set<string>(), walk = (l: any[]) => { for (const { children, ...n } of l) { out.add(whole ? canon(n) : String(n.id)); if (Array.isArray(children)) walk(children); } }; walk(p.nodes ?? []); return out; };

/** For each page of `now`, which of `was` it is (at; -1: none that can be told), and those of `was` of which that isn't
 *  sure: gone, or changed past knowing, or there twice.  By its id, else by what's on it, never by its place.  So where it
 *  matters which of two a page is, it's asked, and neither side's words go on the other's page. */
function samePages(now: Page[], was: Page[]): { at: number[]; unsure: Set<number> } {
  const at = now.map((p) => (p.id == null ? -1 : was.findIndex((q) => q.id === p.id))), byId = new Set(at), had = new Set(at);
  const may = (i: number, j: number) => at[i] < 0 && !had.has(j) && (now[i].id == null || GIVEN.test(String(was[j].id)));
  const take = (i: number, j: number) => { at[i] = j; had.add(j); };
  // (as it was; of several alike, one is as good as another)
  const as = new Map<string, [number[], number[]]>();
  [now, was].forEach((l, k) => l.forEach((p, i) => { const c = onIt(p); (as.get(c) ?? as.set(c, [[], []]).get(c)!)[k].push(i); }));
  const alike = (j: number) => as.get(onIt(was[j]))!;
  for (const [x, y] of as.values()) for (const i of x) { const j = y.find((j) => may(i, j)); if (j !== undefined) take(i, j); }
  const whole = new Set(had);
  // (what tells a page from every other: its title, unless that's another's too but for its number, and each note that's
  //  only on it; `whose`: the page of `was` that has such a mark, or those alike)
  const marks = (p: Page) => { const t = typeof p.title === "string" ? p.title.replace(/\d+/g, "").trim() : ""; return new Set([...(t ? [`title ${t}`] : []), ...[...notesOf(p, true)].map((n) => `note ${n}`)]); };
  const N = now.map(marks), of = (l: Set<string>[], one: (k: number) => boolean = () => true) => { const m = new Map<string, number[]>(); l.forEach((s, k) => { if (one(k)) for (const x of s) (m.get(x) ?? m.set(x, []).get(x)!).push(k); }); return m; };
  const first = (j: number) => alike(j)[1][0] === j, only = (m: Map<string, number[]>, k: string) => (m.get(k)?.length === 1 ? m.get(k)![0] : -1);
  const on = of(N), whose = of(was.map(marks), first), ids = of(was.map((p) => notesOf(p, false)), first);
  // (changed: the two that have such a mark in common, and neither one with any other.  Not where its notes are another's)
  const to = now.map((_, i) => new Set([...N[i]].flatMap((m) => (only(on, m) === i && only(whose, m) >= 0 ? [only(whose, m)] : []))));
  to.forEach((s, i) => {
    const [j] = s, its = [...notesOf(now[i], false)].map((n) => only(ids, n)).filter((k) => k >= 0);
    if (s.size === 1 && alike(j)[1].length === 1 && may(i, j) && to.every((t, x) => x === i || !t.has(j)) && (!its.length || its.includes(j))) take(i, j);
  });
  // (sure: not of a page that's gone; of two alike of which one is; nor of one there as it was, while another page that
  //  is none of these has a mark of it: it may be the copy)
  const copied = new Set(now.flatMap((_, i) => (at[i] < 0 ? [...N[i]].map((m) => only(whose, m)) : [])));
  const unsure = new Set(was.flatMap((_, j) => (byId.has(j) ? [] : !had.has(j) || copied.has(alike(j)[1][0]) || alike(j)[0].length !== alike(j)[1].length && alike(j)[0].length + alike(j)[1].length > 2 ? [j] : [])));
  // (nor of one that's in another place now, from either end, with one note only to say so, where it may be another page with
  //  that note rewritten: one that's nowhere as it was, or of which all the rest is here. Unless the title says which)
  const its = (p: Page) => notesOf(p, false), titleOf = (p: Page) => (typeof p.title === "string" ? p.title.trim() : "");
  at.forEach((j, i) => {
    if (j < 0 || byId.has(j) || alike(j)[1].some((c) => c === i || was.length - c === now.length - i)) return;
    const t = titleOf(was[j]), [own, old] = [now[i], was[j]].map((p) => notesOf(p, true)), ids = its(now[i]);
    if (was.some((q, c) => {
      const w = notesOf(q, true), both = [...its(q)].filter((n) => ids.has(n));
      if (alike(j)[1].includes(c) || t && t === titleOf(now[i]) && t !== titleOf(q) || !both.length) return false;
      return (whole.has(c) ? both.length - [...own].filter((n) => w.has(n)).length : [...own].filter((n) => !w.has(n) && old.has(n)).length) < 2;
    })) unsure.add(j);
  });
  // (not sure, but in its place: the only page changed, none moved, with the same title and a note of the same id. So what's
  //  shown goes on being shown)
  const [i] = at.flatMap((j, i) => (j < 0 ? [i] : []));
  if (i !== undefined && now.length === was.length && at.every((j, k) => (k === i ? j < 0 : j === k)) && may(i, i) && GIVEN.test(String(was[i].id)) && (now[i].title ?? "") === (was[i].title ?? "") && [...its(now[i])].some((n) => its(was[i]).has(n))) at[i] = i;
  return { at, unsure };
}
/** The board with an id for each page: those of `like` that they are, else made of what's on them (never of their place:
 *  a page put before them would have it), the same each time the same file is read. */
function withPageIds(doc: any, like: Page[] = []): any {
  if (!Array.isArray(doc.pages) || !doc.pages.some((p: Page) => p.id == null)) return doc;
  const pages: Page[] = doc.pages, { at } = samePages(pages, like), taken = new Set<string>(JSON.stringify(doc).match(/"p-[0-9a-f-]+"/g)?.map((x) => x.slice(1, -1)) ?? []);
  const ids = pages.map((p, i) => { const id = p.id ?? like[at[i]]?.id ?? null; if (id !== null) taken.add(String(id)); return id; });
  return { ...doc, pages: pages.map((p, i) => {
    if (p.id != null) return p;
    let id = ids[i];
    if (id == null) { const h = `p-${hash(onIt(p))}`; id = h; for (let k = 2; taken.has(id); k++) id = `${h}-${k}`; taken.add(id); }
    return { ...{ id }, ...p, id };
  }) };
}

// ---- two sides' boards joined
/** What says only where a note is: both moved it, and it's where the person put it. */
const PLACE = ["x", "y", "w", "h"];
type Join = { b: any; m: any; t: any };
/** The three with one id for each page; null where that can't be told. */
function onePageId(o: Join): Join | null {
  const b = withPageIds(o.b);
  if (!Array.isArray(b.pages)) return { b, m: withPageIds(o.m), t: withPageIds(o.t) };
  const sides = [o.m, o.t], same = sides.map((d) => samePages(Array.isArray(d.pages) ? d.pages : [], b.pages)), at = same.map((x) => x.at);
  // (a page of which it isn't sure what one side did with it. No matter while the other left it as it was, and those like it;
  //  nor where it's only gone, with none that could be it: that's a page deleted)
  const made = sides.map((d, k) => (d.pages ?? []).filter((p: Page, i: number) => at[k][i] < 0 && (p.id == null || GIVEN.test(p.id))).map(onIt));
  const count = (d: any, c: string) => (d.pages ?? []).filter((p: Page) => onIt(p) === c).length;
  for (const k of [0, 1]) for (const j of same[k].unsure) {
    const c = onIt(b.pages[j]), other = sides[1 - k];
    if (!Array.isArray(other.pages) || !at[k].includes(j) && (!GIVEN.test(b.pages[j].id) || !made[k].length && count(b, c) === 1)) continue;
    if (!at[1 - k].includes(j) || same[1 - k].unsure.has(j) || count(other, c) !== count(b, c) || made[0].some((c: string) => made[1].includes(c))) return null;
  }
  // (an id written into the file since: the page's from then on)
  const now = new Map<string, string>();
  for (const [k, d] of sides.entries()) for (const [i, j] of at[k].entries()) {
    const was = b.pages[j]?.id, id = d.pages[i].id;
    if (j < 0 || id == null || id === was) continue;
    if ((now.get(was) ?? id) !== id) return null;
    now.set(was, id);
  }
  // (…but what names it by the one before would name nothing)
  for (const d of [o.b, ...sides]) for (const was of now.keys()) if (JSON.stringify({ ...d, pages: d.pages?.map((p: Page) => ({ ...p, id: null })) }).includes(was)) return null;
  const called = (id: string) => now.get(id) ?? id, pages = b.pages.map((p: Page) => ({ ...p, id: called(p.id as string) }));
  const side = (d: any, k: number) => withPageIds(Array.isArray(d.pages) ? { ...d, pages: d.pages.map((p: Page, i: number) => (at[k][i] < 0 ? p : { ...{ id: "" }, ...p, id: pages[at[k][i]].id })) } : d);
  const r = { b: { ...b, pages }, m: side(o.m, 0), t: side(o.t, 1) };
  return Object.values(r).some((d) => formatError(d)) ? null : r;
}
/** The pictures of the three, by name: each side's put in, changed or taken out; null where both changed one. */
function joinPictures({ b, m, t }: Join): { all: Pictures; out: Pictures } | null {
  const im = [b, m, t].map((d) => new Map(Object.entries((d.images ?? {}) as Pictures))), all: [string, Pictures[string]][] = [], out: typeof all = [];
  for (const n of new Set(im.flatMap((x) => [...x.keys()]))) {
    const [x, y, z] = im.map((p) => p.get(n)), [cx, cy, cz] = [x, y, z].map((p) => (p === undefined ? "" : canon(p)));
    if (cy !== cz && cy !== cx && cz !== cx) return null;
    const p = cy === cx ? z : y;
    (p === undefined ? out : all).push([n, (p ?? x)!]);
  }
  return { all: Object.fromEntries(all), out: Object.fromEntries(out) };
}
const among = (l: string[], ...of: string[][]) => l.filter((k) => of.every((x) => x.includes(k))).join("\n");
/** Whether both put them in an order of their own, and not the same one. */
const bothMoved = (b: string[], m: string[], t: string[]) => among(b, m) !== among(m, b) && among(b, t) !== among(t, b) && among(m, t) !== among(t, m);
/** Siblings in one order: as the side has them that moved any (both: the person's), the other's own after what they follow. */
function oneOrder(keys: string[], b: string[], m: string[], t: string[]): string[] {
  const moved = (l: string[]) => { const x = new Set(b), y = new Set(l); return b.filter((k) => y.has(k)).join("\n") !== l.filter((k) => x.has(k)).join("\n"); };
  const [first, other] = !moved(m) && moved(t) ? [t, m] : [m, t], want = new Set(keys), out = first.filter((k) => want.has(k)), has = new Set(out);
  const add = (k: string, i: number) => { has.add(k); out.splice(i, 0, k); };
  other.forEach((k, i) => { if (want.has(k) && !has.has(k)) { const p = other.slice(0, i).findLast((x) => has.has(x)); add(k, p === undefined ? 0 : out.indexOf(p) + 1); } });
  for (const k of keys) if (!has.has(k)) add(k, out.length);
  return out;
}

/** The two sides' boards joined, item by item and field by field, each side's changes in it; null where that can't be (the
 *  person is asked): both changed the same words, picture or field, or the pages' order, one deleted what the other changed, or it can't be
 *  told which page is which.  A note both moved is where `mine` has it. */
export function mergeBoards(base: string, mine: string, theirs: string): string | null {
  try {
    const T = parseBoard(theirs), o = onePageId({ b: parseBoard(base).doc, m: parseBoard(mine).doc, t: T.doc }), pics = o && joinPictures(o);
    if (!o || !pics) return null;
    const docs = [o.b, o.m, o.t], any = Object.keys(pics.all).length > 0;
    if (docs.some((d) => !roundTrips(d).ok)) return null;
    // (the pictures joined already: the same in the three)
    const images = any || (!!o.m.images === !!o.t.images ? !!o.m.images : !o.b.images);
    for (const d of docs) if (images) d.images = pics.all; else delete d.images;
    // (one's place among its siblings apart: an item put before it doesn't change it)
    const recs = docs.map(editRecords), [B, M, S] = recs.map((l) => new Map(l.map(({ pos: _, ...r }) => [keyOf(r), r as Rec])));
    // (two made with one id are two; of edges, both are kept)
    for (const [k, r] of M) if (r.type !== "edge" && !B.has(k) && S.has(k) && canon(r) !== canon(S.get(k))) return null;
    // (edges between the same two are told apart by their order only, so what each side did with them is sure where it
    //  changed at most one, in its place, or put others after them; else, both having changed any, it's asked)
    const [eb, em, et] = [B, M, S].map((x) => { const l = new Map<string, unknown[]>(); for (const { id: _, ...r } of x.values()) if (r.type === "edge") { const k = canon([r.page, r.from, r.to]); l.set(k, [...(l.get(k) ?? []), r]); } return l; });
    for (const [k, x] of eb) {
      const y = em.get(k) ?? [], z = et.get(k) ?? [], as = canon(x), sure = (l: unknown[]) => { const n = x.filter((e, i) => canon(e) !== canon(l[i] ?? null)).length; return l.length === x.length ? n < 2 : l.length > x.length ? !n : x.length === 1; };
      if (canon(y) !== canon(z) && canon(y) !== as && canon(z) !== as && !(sure(y) && sure(z))) return null;
    }
    // (an edge that led nowhere before stays as it is in the file)
    const nowhere = [...M].filter(([k, r]) => r.type === "edge" && S.has(k) && canon(r) === canon(S.get(k)) && [M, S].every((x) => [r.from, r.to].some((id) => !x.has(keyOf({ type: "item", page: r.page, id })))));
    for (const [k] of nowhere) for (const x of [B, M, S]) x.delete(k);
    const r = boardMerge3([...B.values()], [...M.values()], [...S.values()], { work: 2_000_000 });
    if ("refused" in r) return null;
    const at = new Map(r.records.map(({ pos: _, ...x }) => [keyOf(x), x as Rec]));
    for (const p of r.reports) {
      if (p.kind === "reordered" || p.kind === "both-added-edge") continue;
      if (p.kind !== "conflict" || !PLACE.includes(p.field)) return null;
      const x = at.get(p.key)!, own = M.get(p.key)!;
      for (const f of p.field === "x" || p.field === "y" ? ["x", "y"] : [p.field]) if (Object.hasOwn(own, f)) x[f] = own[f]; else delete x[f];
    }
    for (const [k, x] of nowhere) at.set(k, x);
    // (the order again, of each group's, page's and board's own)
    const of = (r: Rec) => (r.type === "item" ? canon([r.page, r.parent]) : canon([r.type, r.type === "edge" ? r.page : ""]));
    const lists = [[...at.values()], ...recs].map((l) => { const m = new Map<string, string[]>(); for (const r of l) (m.get(of(r)) ?? m.set(of(r), []).get(of(r))!).push(keyOf(r)); return m; });
    for (const [g, keys] of lists[0]) {
      const type = at.get(keys[0])!.type, [b, m, t] = lists.slice(1).map((l) => l.get(g) ?? []);
      if (type === "doc") continue;
      if (type === "page" && bothMoved(b, m, t)) return null;
      oneOrder(keys, b, m, t).forEach((k, pos) => { at.get(k)!.pos = pos; });
    }
    const doc = fromEditRecords([...at.values()]);
    // (a picture one side took out, and the board has: still there.  One nothing names is out)
    const { images: _, ...rest } = doc, named = new Set<string>(), look = (x: any) => { if (x && typeof x === "object") for (const [f, v] of Object.entries(x)) { if (f === "image" && typeof v === "string") named.add(v); look(v); } };
    look(rest);
    for (const [n, p] of Object.entries(pics.out)) if (p && named.has(n)) doc.images = { ...doc.images, [n]: p };
    const out = write({ doc, end: T.end });
    return bytesAre(out, doc).ok && roundTrips(doc).ok ? out : null;
  } catch { return null; }
}

/** The board's two forms, and the edits between them: no page here. */
export class BoardFile {
  readonly pictures = new Map<string, string>(); // (a picture's name -> its data: URL)
  private file: Map<string, Rec>;
  private end: string;
  private state: EditState;
  reopen?: Map<string, string>;
  /** the file's text as it is now */
  text: string;

  constructor(text: string) {
    const r = readBoard(text);
    this.end = r.end;
    this.file = this.apart(r.doc);
    this.state = this.open();
    this.text = text;
  }
  private open() { return editState(this.shown(), { pictures: "by-reference", pictureAllowed: (n) => this.pictures.has(n) }); }
  /** The board's records, with the pictures the frame has apart taken out of them. */
  private apart(doc: any): Map<string, Rec> {
    const im = doc.images as Pictures | undefined;
    if (im && typeof im === "object") {
      const left: Pictures = {};
      for (const [name, p] of Object.entries(im)) {
        const src = PICTURE.test(name) && typeof p?.src === "string" && p.src.length < PICTURE_MAX * 1.34 && SOURCE.test(p.src) ? p.src : null;
        if (src) { this.pictures.set(name, src); const { src: _, ...rest } = p; left[name] = rest; } else left[name] = p;
      }
      doc = { ...doc, images: left };
    }
    return new Map(editRecords(doc).map((r) => [keyOf(r), r]));
  }
  private coming = 0;
  /** A picture from the frame, checked and had from here on; or why it isn't. */
  async take(m: { name?: unknown; type?: unknown; bytes?: unknown }): Promise<{ name: string } | { reason: string; message: string; what?: string; limit?: number; size?: number; retryAfter?: number }> {
    const { name, type, bytes } = m, invalid = (message: string) => ({ reason: "invalid", message });
    if (typeof name !== "string" || !PICTURE.test(name) || !(bytes instanceof ArrayBuffer) || typeof type !== "string" || !/^image\/(png|jpeg|gif|webp)$/.test(type)) return invalid("Not a picture a whiteboard takes.");
    if (bytes.byteLength > PICTURE_MAX) return { reason: "too-large", message: "The picture is too large.", what: "image", limit: PICTURE_MAX, size: bytes.byteLength };
    if (this.pictures.has(name)) return { name };
    if (this.coming >= PICTURES_AT_ONCE) return { reason: "busy", message: "Too many pictures at once.", retryAfter: 1000 };
    const b = new Uint8Array(bytes), size = imageSizeOf(type, b);
    if (!size || !(size.w > 0 && size.h > 0)) return invalid("Not a picture a whiteboard takes.");
    if (size.w > MAX_SIDE || size.h > MAX_SIDE || size.w * size.h > MAX_PIXELS) return invalid("The picture has too many pixels.");
    this.coming++;
    try {
      const d = new Uint8Array(await crypto.subtle.digest("SHA-256", b));
      if (`i${[...d.slice(0, 16)].map((x) => x.toString(16).padStart(2, "0")).join("")}` !== name) return invalid("Not that picture.");
    } finally { this.coming--; }
    let s = "";
    for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode(...b.subarray(i, i + 0x8000));
    const src = `data:${type};base64,${btoa(s)}`, held = this.room(src.length);
    if (held + src.length > PICTURES_MAX) return { reason: "too-large", message: "This whiteboard has as many pictures as it can hold.", what: "images", limit: 32 * 2 ** 20, size: Math.floor((held + src.length) * 0.75) };
    this.pictures.set(name, src);
    return { name };
  }
  /** Room made for `more`: those not on the board now (taken off it, or never put on it), the oldest first. How much is held then. */
  private room(more: number): number {
    let held = 0;
    for (const p of this.pictures.values()) held += p.length;
    if (held + more <= PICTURES_MAX) return held;
    const on = new Set<string>();
    for (const r of this.file.values()) if (r.type === "doc") for (const n of Object.keys((r.images as Pictures | undefined) ?? {})) on.add(n);
    for (const [n, p] of this.pictures) { if (held + more <= PICTURES_MAX) break; if (!on.has(n)) { this.pictures.delete(n); held -= p.length; } }
    return held;
  }
  hasCode(): boolean { for (const r of this.file.values()) if (typeof r.code === "string" && r.code.trim()) return true; return false; }
  private pages(): Page[] { return fromEditRecords([...this.file.values()]).pages ?? []; }
  /** The board as the frame is given it. */
  shown(): string { return serialize(fromEditRecords([...this.file.values()])); }
  private whole(): string {
    const doc = fromEditRecords([...this.file.values()].map((r) => ({ ...r })));
    if (doc.images) {
      const im: Pictures = {};
      for (const [name, p] of Object.entries(doc.images as Pictures)) { const src = p.src ?? this.pictures.get(name); im[name] = { ...p, ...(src ? { src } : {}) }; }
      doc.images = im;
    }
    return write({ doc, end: this.end });
  }

  /** The person's edit, from the frame: merged into both, and the file's text with it; or why not. */
  edit(m: unknown) {
    const a = this.state.apply(m, Date.now());
    if (a.ok === false) return a;
    for (const c of a.changes) this.put(c);
    this.text = this.whole();
    this.reopen = undefined; // the file now includes the working ids
    return a;
  }
  private put(c: Change) {
    const k = keyOf(c.key as unknown as Rec);
    if (c.op === "delete") { this.file.delete(k); return; }
    const r: Rec = { ...(this.file.get(k) ?? { ...c.key }) };
    for (const [f, v] of Object.entries(c.fields)) if (v === null || v === undefined) delete r[f]; else Object.defineProperty(r, f, { value: clone(v), enumerable: true, writable: true, configurable: true });
    this.file.set(k, r);
  }

  /** The file's text as it is now, changed elsewhere: the changes for the frame, or null (too many: the whole board). */
  now(text: string): Change[] | null {
    const r = readBoard(text, this.pages()), before = new Map(this.state.records().map((x) => [keyOf(x), x as Rec])), was = this.file;
    this.file = this.apart(r.doc);
    let next: EditState;
    try { next = this.open(); } catch (e) { this.file = was; throw e; }
    this.end = r.end;
    this.text = text;
    this.reopen = r.reopen;
    this.room(0);
    const changes: Change[] = [], after = new Map(next.records().map((x) => [keyOf(x), x as Rec]));
    for (const [k, x] of after) {
      const o = before.get(k), key = { type: x.type, page: x.page, id: x.id } as Change["key"], fields: Record<string, unknown> = {};
      for (const f of new Set([...Object.keys(o ?? {}), ...Object.keys(x)])) {
        if (f === "type" || f === "page" || f === "id" || (o && Object.hasOwn(o, f) && Object.hasOwn(x, f) && canon(o[f]) === canon(x[f]))) continue;
        fields[f] = Object.hasOwn(x, f) ? x[f] : null;
      }
      if (!o || Object.keys(fields).length) changes.push({ op: "set", key, fields, ...(o ? {} : { create: true }) });
    }
    for (const [k, o] of before) if (!after.has(k)) changes.push({ op: "delete", key: { type: o.type, page: o.page, id: o.id } as Change["key"] });
    // (applied to the state the frame's edits are answered from; past its bounds, begun again)
    if (changes.length <= CHANGES_MAX && JSON.stringify(changes).length < MESSAGE_MAX && this.state.remote(changes).ok) return changes;
    this.state = next;
    return null;
  }
}

export interface BoardFrame {
  el: HTMLElement;
  /** the file's text, as it is now: whether the board shows it (else it isn't a whiteboard as it is, and the one before stays) */
  show(text: string): boolean;
  /** whether it can be edited now, and if not, why */
  allow(on: boolean, why: string): void;
  /** what's being written there kept, and every edit of it here: whether that's so */
  settle(): Promise<boolean>;
  /** whether it has code, which runs in this browser wherever the file is */
  hasCode(): boolean;
  /** whether something is being written there that isn't an edit yet */
  writing(): boolean;
  noteChanged(): boolean;
  /** whether the frame keeps changes that couldn't be saved, for the person to download */
  kept(): boolean;
  dispose(): void;
}

const ENGINE_AT_ONCE = 16, ENGINE_WAITING = 400;
/** A part of Sagebrush's engine for a whiteboard's code, from this site's public files and through this page's cache: the
 *  frame's own origin has none, and would download 12 MB and more at each opening. The library's parts are the notebook's
 *  own files (named by their hash). Null: it isn't there, and the frame asks the site itself. A few are had at once, the
 *  others wait their turn, more than an engine has are given none; and none once it isn't `wanted` (the frame is gone). */
export function engineParts(): (engine: unknown, name: unknown, wanted: () => boolean) => Promise<ArrayBuffer | null> {
  let going = 0;
  const waiting: (() => void)[] = [];
  return async (engine, name, wanted) => {
    if (typeof engine !== "string" || !/^[0-9a-f]{20}$/.test(engine) || typeof name !== "string" || !/^(sagebrush-[a-z0-9-]+\.(js|wasm)|lib\/[\w.-]{1,120}\.[0-9a-f]{16}\.json)$/.test(name)) return null;
    if (going < ENGINE_AT_ONCE) going++;
    else if (waiting.length >= ENGINE_WAITING) return null;
    else await new Promise<void>((r) => waiting.push(r));
    try {
      for (const at of [...(name.startsWith("lib/") ? [`/${name}`] : []), `/engine/${engine}/${name}`]) {
        if (!wanted()) return null;
        try { const r = await fetch(at, { credentials: "omit", signal: AbortSignal.timeout(60_000) }); if (r.ok && !/^text\/html/.test(r.headers.get("content-type") ?? "")) return await r.arrayBuffer(); } catch { /* (the next, or the frame's own way) */ }
      }
      return null;
    } finally { const next = waiting.shift(); if (next) next(); else going--; }
  };
}

/** "Opening…" over a whiteboard's frame until its page says the board is drawn; seen only when that takes a moment. Drawn by
 *  the browser's compositor (index.html .frame-opening), so it turns also while this page itself is busy. Gives what takes
 *  it away. */
export function openingOver(frame: HTMLIFrameElement): { el: HTMLElement; done: () => void } {
  const el = Object.assign(document.createElement("div"), { className: "frame-opening", textContent: "Opening…" });
  el.setAttribute("role", "status");
  const done = () => { removeEventListener("message", heard); clearTimeout(late); el.remove(); };
  const heard = (e: MessageEvent) => { if (e.source === frame.contentWindow && e.source && (e.data?.sagebrush === "shown" || e.data?.sagebrush === "error")) done(); };
  addEventListener("message", heard);
  // (a page that never says so: what it shows is seen in any case)
  const late = setTimeout(done, 60_000);
  return { el, done };
}

/** A board's file as it was, `was`, for the board as it is, `now`: with the pictures `now` still has, where the version only
 *  names them (one made on the board's own page), `now`'s toolbar, which is a setting, and what it says that this editor doesn't
 *  know of, which a version may not have (doc.ts carryFields). */
export function asWas(was: string, now: string): string {
  try {
    const d = JSON.parse(was), r = readBoard(now), pics = (r.doc.images ?? {}) as Pictures;
    for (const [n, p] of Object.entries((d.images ?? {}) as Pictures)) if (!p.src && Object.hasOwn(pics, n) && pics[n].src) p.src = pics[n].src;
    if (r.doc.tools === undefined) delete d.tools; else d.tools = r.doc.tools;
    return write({ doc: carryFields(r.doc, d), end: r.end });
  } catch { return was; }
}
/** A board only looked at, in the same frame from one to the next: its code isn't run, and nothing can be changed on it. */
export function boardLook(name: string): Look {
  const el = Object.assign(document.createElement("div"), { className: "board-host" }), f = document.createElement("iframe");
  const note = Object.assign(document.createElement("p"), { className: "tt-note", hidden: true });
  let text: string | null = null, ready = false, nth = 0, there = (_: boolean) => {};
  note.setAttribute("role", "status");
  f.className = "board-frame";
  f.title = `${name}, as it was`;
  f.style.cssText = "display:block;width:100%;height:100%;border:0;background:#fafaf7";
  f.setAttribute("sandbox", "allow-scripts allow-popups allow-popups-to-escape-sandbox allow-downloads");
  f.src = "/frame/board/?pane=1&look=1";
  const post = () => { if (ready && text !== null) f.contentWindow?.postMessage({ sagebrush: "board", version: 1, text, name, look: nth }, "*"); };
  const heard = (e: MessageEvent) => {
    const m = e.data;
    if (!e.source || e.source !== f.contentWindow || m?.version !== 1) return;
    if (m.sagebrush === "ready") { ready = true; post(); }
    // (it's drawn; or it can't be, and the one before is no longer in sight)
    else if (m.sagebrush === "looked" && m.look === nth) {
      note.hidden = !m.error; note.textContent = m.error ? `This version can't be shown: ${m.error}` : "";
      f.style.visibility = m.error ? "hidden" : "";
      there(!m.error);
    }
  };
  addEventListener("message", heard);
  const cover = openingOver(f);
  el.append(note, f, cover.el);
  return { el, show(t) { text = t; nth++; const done = new Promise<boolean>((ok) => { there = ok; }); post(); return done; }, end() { removeEventListener("message", heard); cover.done(); el.remove(); } };
}

/** The frame.  `edited`: the file's new text, by the person; `say`: what's wrong with the board as it is, or null. */
export function boardFrame(o: { file: string; name: string; edited: (text: string) => void; say: (why: string | null) => void; /** its code is about to run */ runs?: () => void; travel?: () => void; /** what writing() or kept() says has changed */ holds?: () => void }): BoardFrame {
  // Only this tab, by file and page id. An insertion can change the
  // page's number while the board is closed.
  const places = (): Record<string, string> => {
    try { return JSON.parse(sessionStorage.getItem(BOARD_PAGES) ?? "{}") ?? {}; } catch { return {}; }
  };
  let saved = places()[o.file];
  let page = typeof saved === "string" ? saved : "";
  const remember = (id: string) => {
    page = id;
    id = board?.reopen?.get(id) ?? id;
    if (saved === id) return;
    saved = id;
    try {
      const all = places();
      delete all[o.file];
      if (id) all[o.file] = id;
      sessionStorage.setItem(BOARD_PAGES, JSON.stringify(Object.fromEntries(Object.entries(all).slice(-200))));
    } catch {}
  };
  const el = Object.assign(document.createElement("div"), { className: "board-host" });
  let cover: ReturnType<typeof openingOver> | null = null;
  let pagePort: MessagePort | null = null;
  let frame: HTMLIFrameElement | null = null, nonce = "", port: MessagePort | null = null, board: BoardFile | null = null;
  let text: string | null = null, can = false, why = "", alive = true, writing = false, changed = false, kept = false, stale = false, ran = false, code = false, shownOnly = "";
  let rev = 0, last = 0, timer = 0, waiting: Change[] | null = []; // (null: the whole board is to be sent)
  const settling = new Map<string, (ok: boolean) => void>(), enginePart = engineParts();
  const post = (m: object, t: Transferable[] = []) => port?.postMessage({ version: 1, ...m }, t);
  const drop = () => {
    clearTimeout(timer); timer = 0;
    pagePort?.close(); pagePort = null;
    port?.close(); port = null; board = null; waiting = []; writing = changed = kept = stale = false;
    for (const f of settling.values()) f(false);
    settling.clear();
  };
  /** The frame afresh: with its channel where the board can be edited, else only shown. Not while it keeps changes that
   *  couldn't be saved: once they're downloaded or discarded. */
  const load = () => {
    if (kept) { stale = true; return o.say("Not up to date: some of your changes couldn't be saved. Download or discard them first"); }
    drop();
    if (!alive || text === null) return;
    shownOnly = "";
    page = typeof saved === "string" ? saved : "";
    let given = text;
    try { board = new BoardFile(text); given = board.shown(); code = board.hasCode(); o.say(null); }
    catch (e) { shownOnly = (e as Error).message; o.say(shownOnly); }
    if (!can) board = null;
    nonce = uuid();
    const f = document.createElement("iframe"), mine = nonce;
    f.className = "board-frame";
    f.title = o.name;
    f.style.cssText = "display:block;width:100%;height:100%;border:0;background:#fafaf7";
    // (an origin of its own by its page's own headers; and by this, where a server sends none)
    f.setAttribute("sandbox", "allow-scripts allow-popups allow-popups-to-escape-sandbox allow-downloads");
    f.src = `/frame/board/?pane=1#sb-nonce=${mine}`;
    let loads = 0;
    // (another document in it: the channel isn't that one's)
    f.onload = () => { if (++loads > 1 && f === frame && port) { kept = false; load(); } };
    frame = f;
    ready = () => {
      const ch = new MessageChannel();
      if (!board) {
        // A viewer reports its page without an editing or answers channel.
        pagePort?.close();
        pagePort = ch.port1;
        pagePort.onmessage = (e) => { if (f === frame && e.data?.sagebrush === "page") from(e.data); };
        return f.contentWindow!.postMessage({ sagebrush: "board", version: 1, text: given, name: o.name, page, pageOnly: true }, "*", [ch.port2]);
      }
      port = ch.port1;
      port.onmessage = (e) => { if (f === frame) from(e.data); };
      // (as it is by now: what came while the frame was loading is in it)
      waiting = []; last = Date.now();
      f.contentWindow!.postMessage({ sagebrush: "board", version: 1, text: board.shown(), name: o.name, page, revision: `r${++rev}`, edit: true, pictures: "by-reference", ...(o.travel ? { timetravel: true } : {}) }, "*", [ch.port2]);
    };
    cover?.done(); cover = openingOver(f);
    el.replaceChildren(f, cover.el);
  };
  let ready = () => {};
  const onMessage = (e: MessageEvent) => {
    if (!alive || !frame || e.source !== frame.contentWindow || e.data?.version !== 1) return;
    if (e.data.sagebrush === "ready") { kept = false; if (board && (port || e.data.nonce !== nonce)) return load(); ready(); }
    else if (e.data.sagebrush === "error") o.say(`Not shown as a whiteboard: ${String(e.data.message ?? "").slice(0, 200)}`);
  };
  addEventListener("message", onMessage);

  /** What changed elsewhere, sent: at most four times a second, the whole board every two. */
  const send = () => {
    timer = 0;
    if (!port || !board) return;
    const base = `r${rev}`;
    if (waiting && !waiting.length) return;
    if (waiting && waiting.length <= CHANGES_MAX && JSON.stringify(waiting).length < MESSAGE_MAX) post({ sagebrush: "remote", base, revision: `r${++rev}`, changes: waiting });
    else post({ sagebrush: "replace", revision: `r${++rev}`, text: board.shown(), answered: [] });
    waiting = []; last = Date.now();
  };
  const later = () => { if (!timer) timer = window.setTimeout(send, Math.max(0, last + (waiting ? 250 : 2000) - Date.now())); };

  async function from(m: any) {
    if (!m || typeof m !== "object" || m.version !== 1) return;
    if (m.sagebrush === "page" && typeof m.page === "string" && m.page.length <= 512) return remember(m.page);
    const id = typeof m.id === "string" ? m.id.slice(0, 100) : "";
    // (also for a board that can't be edited now: its code still runs)
    if (m.sagebrush === "engineGet") {
      if (!ran) { ran = true; o.runs?.(); }
      const to = port, bytes = await enginePart(m.engine, m.name, () => port === to);
      return void (port === to && post({ sagebrush: "enginePart", id, ...(bytes ? { bytes } : {}) }, bytes ? [bytes] : []));
    }
    // (and one that no longer can: what's kept there of its last edits)
    if (m.sagebrush === "settled") { settling.get(id)?.(m.ok === true); settling.delete(id); return; }
    if (m.sagebrush === "writing") { writing = m.on === true; changed = writing && m.changed === true; kept = m.kept === true; if (!kept && stale) load(); o.holds?.(); return; }
    if (!board) return;
    switch (m.sagebrush) {
      case "timetravel": if (navigator.userActivation?.isActive !== false) o.travel?.(); return;
      case "edit": {
        // (what changed elsewhere before it, first: its answer follows from that)
        if (timer) { clearTimeout(timer); send(); }
        const a = board.edit(m);
        if (a.ok === false) {
          if (a.ignore) return;
          post({ sagebrush: "refused", id, message: a.message.slice(0, 500), ...(a.reason ? { reason: a.reason } : {}), ...(a.what ? { what: a.what, limit: a.limit, size: a.size } : {}), ...(a.retryAfter ? { retryAfter: a.retryAfter } : {}) });
          if (!a.retryAfter) { waiting = null; later(); }
          return;
        }
        const base = `r${rev}`, revision = `r${++rev}`;
        if (a.changes.length <= CHANGES_MAX && JSON.stringify(a.changes).length < MESSAGE_MAX) post({ sagebrush: "saved", id, base, revision, changes: a.changes, dropped: a.dropped });
        else post({ sagebrush: "replace", revision, text: board.shown(), answered: [{ id, outcome: "saved", dropped: a.dropped }] });
        if (board.text !== text) {
          text = board.text;
          remember(page);
          if (shownOnly) o.say((shownOnly = "") || null);
          o.edited(text);
        }
        return;
      }
      case "resync": waiting = null; later(); return;
      case "imageGet": {
        const images: { name: string; type: string; bytes: ArrayBuffer }[] = [], missing: string[] = [], more: string[] = [];
        let size = 0;
        for (const n of Array.isArray(m.names) ? m.names.slice(0, 32) : []) {
          const p = SOURCE.exec(board.pictures.get(n) ?? "");
          if (!p) { missing.push(String(n)); continue; }
          if (size + p[2].length * 0.75 > 7.5 * 2 ** 20) { more.push(n); continue; }
          const bytes = Uint8Array.from(atob(p[2]), (c) => c.charCodeAt(0)).buffer;
          size += bytes.byteLength;
          images.push({ name: n, type: p[1], bytes });
        }
        return post({ sagebrush: "images", id, images, missing, more }, images.map((x) => x.bytes));
      }
      case "imagePut": {
        const r = await board.take(m);
        return post("name" in r ? { sagebrush: "imageSaved", id, name: r.name } : { sagebrush: "refused", id, ...r });
      }
      case "answers": case "decide": return post({ sagebrush: "refused", id, message: "Nobody is waiting for answers to this whiteboard here. They stay on it while it's open." });
    }
  }
  return {
    el,
    writing: () => writing,
    noteChanged: () => changed || kept,
    kept: () => kept,
    hasCode: () => board?.hasCode() ?? code,
    show(t) {
      if (t === text) return !shownOnly;
      text = t;
      // (only shown: posted again, as the frame begins again with it)
      if (!frame || !board) { load(); return !shownOnly; }
      let c: Change[] | null;
      // (not a board as it is now, half of what an agent is writing, say: said, and the one before stays with what's being
      //  written there; an edit of it is asked about: location-file.ts)
      try { c = board.now(t); } catch (e) { o.say((shownOnly = (e as Error).message)); return false; }
      if (shownOnly) o.say((shownOnly = "") || null);
      remember(page);
      if (!port) return true; // (loading: it's given the board as it is then)
      waiting = c && waiting ? [...waiting, ...c] : null;
      if (!waiting || waiting.length) later();
      return true;
    },
    allow(on, reason) {
      why = reason;
      if (on === can) return;
      can = on;
      if (text === null) return;
      // (allowed again before the board here was let go: it goes on)
      if (on) return void (board || load());
      // (what's being written there is an edit first, kept with the text that isn't saved yet)
      const was = board;
      void this.settle().then(() => {
        if (can || !was || board !== was) return;
        // (what changed elsewhere till now is on it)
        if (timer) { clearTimeout(timer); send(); }
        post({ sagebrush: "editing", allowed: false, message: why || "This whiteboard can't be edited now.", keepUnsaved: true });
        board = null;
      });
    },
    async settle() {
      if (!port) return true;
      const id = uuid();
      return new Promise<boolean>((r) => {
        const t = setTimeout(() => { settling.delete(id); r(false); }, 9000);
        settling.set(id, (ok) => { clearTimeout(t); r(ok); });
        post({ sagebrush: "settle", id });
      });
    },
    dispose() { alive = false; drop(); cover?.done(); removeEventListener("message", onMessage); frame?.remove(); frame = null; },
  };
}
