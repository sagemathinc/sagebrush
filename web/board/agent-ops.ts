// What an agent does with a whiteboard, one small step at a time: read it as text with its items' ids, add an item, change
// or delete one by its id. Pure code on the board's own JSON (a file's, parsed), so a field unknown here stays as it is; no
// DOM, so the browser's agents (agents/om/whiteboard-tools.ts) and a host's have the same tools.
//
// An edit needs the item as last shown in this file. A cut answer cannot authorize a change.
import { boardText, cleanDoc, codeOrder, formatError, isBoard, ITEM_MODES, LANGUAGE_NAMES, layout, pageView, safeColor, type BoardMode } from "./doc";

/** Said to the agent as it is; nothing was changed. */
export class BoardToolError extends Error {}
const no = (why: string): never => { throw new BoardToolError(why); };
type Json = Record<string, any>;
export type Args = Record<string, unknown>;
/** An item or arrow whose text a call gave (agent-check.ts lookAtStep), and which of its texts (none: all). */
export type Own = { page: number; id: string; arrow?: boolean; fields?: string[] };
export type Done = { said: string; wrote: Stamp[]; own: Own[]; targetsArrow?: boolean };
/** Whether what a call gave has a formula, to be typeset. */
export function ownMath(d: Json, own: Own[]): boolean {
  const pages = pagesOf(d), at = (page: number, arrow: boolean, id: string) => JSON.stringify([page, arrow, id]), mine = new Map(own.map((o) => [at(o.page, !!o.arrow, o.id), o]));
  const math = (n: Json, k: string) => { const o = mine.get(k); return !!o && (o.fields ?? ["title", "text", "label"]).some((f) => typeof n[f] === "string" && /\$|\\[([]/.test(n[f])); };
  return [...new Set(own.map((o) => o.page))].some((i) => [...items(pages[i], i)].some(({ n }) => math(n, at(i, false, String(n.id)))) || arrows(pages[i]).some(({ e, id }) => math(e, at(i, true, id))));
}

const TEXTS = ["title", "text", "code", "detail", "label"], PREFIX: Json = { note: "n", formula: "n", code: "c", frame: "g" };
/** How much of one item's text a whole page shows. */
const ITEM_MAX = 800;
/** How much a call says of its items, one by one: what is wrong with them has its place after that. */
const SAID_MAX = 3000;
const one = (s: unknown, n = 60) => { const t = String(s ?? "").replace(/\s+/g, " ").trim(); return t.length > n ? `${t.slice(0, n - 1)}…` : t; };
const some = (l: string[], n = 20) => l.slice(0, n).join(", ") + (l.length > n ? ` and ${l.length - n} more` : "");
const s = (n: number, what: string) => `${n} ${what}${n === 1 ? "" : "s"}`;
const has = (n: Json, k: string) => typeof n[k] === "string" && n[k].trim() !== "";

/** Numbers as the file writes them, where JavaScript would write another text (9007199254740993, 1.0, 1e400): by the object
 *  or list that holds them. In the board itself they are plain numbers, for all that reads it; textOf writes them back. */
const asWritten = new WeakMap<object, Map<string, string>>();
/** A mark that isn't in `texts`: by chance, so that no board can be written to make this look for long. */
function freeMark(...texts: string[]): string {
  for (;;) {
    const mark = `#n${[...crypto.getRandomValues(new Uint8Array(8))].map((b) => b.toString(16).padStart(2, "0")).join("")}:`;
    if (!texts.some((t) => t.includes(mark))) return mark;
  }
}
/** Every object and list in `d`. */
function* within(d: unknown): Generator<Json> {
  const left: any[] = [d];
  while (left.length) {
    const x = left.pop();
    if (!x || typeof x !== "object") continue;
    yield x;
    for (const k of Object.keys(x)) if (x[k] && typeof x[k] === "object") left.push(x[k]);
  }
}
/** The numbers of a JSON text that JavaScript would write as another text, by their places. */
function otherNumbers(text: string): [number, number][] {
  // The text is known to be JSON. Walk past strings (including escaped quotes) without
  // putting a long note or picture on the regular expression engine's stack.
  const other: [number, number][] = [];
  for (let i = 0; i < text.length; i++) {
    if (text[i] === '"') {
      while (++i < text.length && text[i] !== '"') if (text[i] === "\\") i++;
      continue;
    }
    if (text[i] !== "-" && (text[i] < "0" || text[i] > "9")) continue;
    const start = i;
    while (i + 1 < text.length && /[\d.eE+-]/.test(text[i + 1])) i++;
    const t = text.slice(start, i + 1);
    if (JSON.stringify(Number(t)) !== t) other.push([start, i + 1]);
  }
  return other;
}
/** A number of a board's text that is another once it is a JavaScript number (12345678901234567890, not 1.50), or null: a
 *  whiteboard kept in the browser is kept as those. */
export function roundedNumber(text: string): string | null {
  for (const [from, to] of otherNumbers(text)) { const t = text.slice(from, to); if (isRounded(t)) return t; }
  return null;
}
/** The board of a file's text; an error if it isn't one. */
export function parseBoard(text: string): Json {
  let d: any;
  try { d = JSON.parse(text); } catch { no("it isn't a whiteboard as it is now (its JSON doesn't parse)"); }
  if (!isBoard(d)) no("it isn't a whiteboard as it is now");
  const problem = formatError(d);
  if (problem) no(problem);
  const other = otherNumbers(text);
  if (!other.length) return d;
  // (such a number read as a marked string, then put in its place as the number it is, its text kept)
  const mark = freeMark(text, text.includes("\\u") ? JSON.stringify(d) : "");
  let marked = "", at = 0;
  for (const [from, to] of other) { marked += `${text.slice(at, from)}"${mark}${text.slice(from, to)}"`; at = to; }
  d = JSON.parse(marked + text.slice(at));
  for (const x of within(d)) for (const k of Object.keys(x)) {
    const v = x[k];
    if (typeof v !== "string" || !v.startsWith(mark)) continue;
    const t = v.slice(mark.length);
    if (!asWritten.has(x)) asWritten.set(x, new Map());
    asWritten.get(x)!.set(k, t);
    x[k] = Number(t);
  }
  return d;
}
/** The value of a number's text: its digits without zeros at either end, and where the point is. */
const valueOf = (x: string) => {
  const [base, exp] = x.toLowerCase().split("e"), [whole, fraction = ""] = base.replace("-", "").split("."), digits = (whole + fraction).replace(/^0+/, "");
  let end = digits.length;
  while (end && digits[end - 1] === "0") end--;
  return end ? `${base[0] === "-" ? "-" : ""}${digits.slice(0, end)}@${Number(exp ?? 0) - fraction.length + digits.length}` : "0";
};
/** Whether a number's text is another number once it is JavaScript's (9007199254740993, 1e400; not 1.50). */
const isRounded = (t: string) => { const n = Number(t); return !Number.isFinite(n) || valueOf(t) !== valueOf(String(n)); };
/** `x[k]` as the file has it, where it's a number JavaScript can't hold; else undefined. */
function written(x: Json, k: string): string | undefined {
  const t = asWritten.get(x)?.get(k);
  return t !== undefined && Object.is(x[k], Number(t)) && isRounded(t) ? t : undefined;
}
/** A field given a new value: a number is then written as given, not as the file had one that JavaScript reads as the same. */
function put(x: Json, k: string, v: unknown) { x[k] = v; asWritten.get(x)?.delete(k); }
/** `to`, made of the fields of `from`: their numbers written as `from`'s were. */
function sameNumbers<T extends Json>(from: Json, to: T): T { const t = asWritten.get(from); if (t) asWritten.set(to, t); return to; }
/** The board as its file's text: each number the tools left alone digit for digit as the file had it. */
export function textOf(d: Json): string {
  const kept: { x: Json; k: string; v: number; t: string }[] = [];
  for (const x of within(d)) for (const [k, t] of asWritten.get(x) ?? []) if (Object.is(x[k], Number(t))) kept.push({ x, k, v: x[k], t });
  if (!kept.length) return boardText(d as any);
  const mark = freeMark(JSON.stringify(d));
  for (const { x, k, t } of kept) x[k] = mark + t;
  try { return boardText(d as any).replace(new RegExp(`"${mark}([-+.\\deE]+)"`, "g"), "$1"); } finally { for (const { x, k, v } of kept) x[k] = v; }
}

const pagesOf = (d: Json): Json[] => (Array.isArray(d.pages) && d.pages.length ? d.pages : [d]);
type At = { n: Json; list: Json[]; parent: Json | null; depth: number; page: number };
function* items(p: Json, page: number, list: Json[] = p.nodes ?? [], parent: Json | null = null, depth = 0): Generator<At> {
  for (const n of list) {
    if (!n || typeof n !== "object") continue;
    yield { n, list, parent, depth, page };
    if (n.kind === "group" && Array.isArray(n.children)) yield* items(p, page, n.children, n, depth + 1);
  }
}
/** A page's arrows, each by its ends ("n1->c1"; another between the same two, "n1->c1#2"). */
function arrows(p: Json): { e: Json; id: string }[] {
  const seen = new Map<string, number>();
  return (Array.isArray(p.edges) ? p.edges : []).filter(Boolean).map((e: Json) => {
    const id = `${e.from}->${e.to}`, n = (seen.get(id) ?? 0) + 1;
    seen.set(id, n);
    return { e, id: n > 1 ? `${id}#${n}` : id };
  });
}
export const kindOf = (n: Json): string => n.kind === "group" ? "frame" : n.kind === "ink" ? "pen stroke" : n.kind === "sticker" ? "sticker" : n.kind === "ask" ? "question"
  : n.kind === "code" || typeof n.code === "string" ? "code" : has(n, "image") && !has(n, "text") ? "picture" : /^\s*\$\$[^$]+\$\$\s*$/.test(n.text ?? "") ? "formula" : "note";
const named = (n: Json) => `${kindOf(n)} [${n.id}]${has(n, "title") ? ` ${JSON.stringify(one(n.title))}` : has(n, "text") ? ` ${JSON.stringify(one(n.text, 40))}` : ""}`;

// The last complete item or consecutive prefix this conversation saw in this file.
// Keep an exact comparison, independent of the order in which a file writes object keys.
type Stamp = { slot: string; value: string };
export type Seen = Map<string, { value: string; end?: number }>;
export function remember(seen: Seen, stamp: Stamp, end?: number) {
  seen.set(stamp.slot, { value: stamp.value, end });
}
function known(seen: Seen, stamp: Stamp) {
  const last = seen.get(stamp.slot);
  return last?.value === stamp.value && last.end === undefined;
}
// A number JavaScript can't hold counts by its digits: two such may be the same number to it.
function exact(x: any): string {
  if (!x || typeof x !== "object") return JSON.stringify(x) ?? "null";
  const of = (k: string) => written(x, k) ?? exact(x[k]);
  return Array.isArray(x) ? `[${x.map((_, i) => of(String(i))).join(",")}]` : `{${Object.keys(x).sort().filter((k) => x[k] !== undefined).map((k) => `${JSON.stringify(k)}:${of(k)}`).join(",")}}`;
}
const titleOf = (d: Json, i?: number): Stamp => {
  const p = i === undefined ? d : pagesOf(d)[i];
  return { slot: JSON.stringify(p === d ? ["board"] : ["page", i, p.id]), value: exact([p.title]) };
};
function tours(p: Json) {
  const map = new Map<string, Json[]>();
  if (Array.isArray(p.steps)) for (const step of p.steps) {
    const focus = step?.focus;
    for (const id of Array.isArray(focus) ? focus : typeof focus === "string" ? [focus] : []) {
      const key = String(id);
      if (!map.has(key)) map.set(key, []);
      map.get(key)!.push(step);
    }
  }
  return map;
}
// Each child of a frame is checked in its own right. Keep its enclosing frame and
// the steps that deleting this item would remove, including their narration.
function snapshot(d: Json, f: Found, steps = tours(pagesOf(d)[f.page])) {
  const p = pagesOf(d)[f.page], n = f.arrow ?? f.at!.n;
  const slot = JSON.stringify([f.page, p.id, f.arrow ? "arrow" : "item", f.id]);
  const tour = f.arrow ? undefined : steps.get(f.id);
  const own = f.at && n.kind === "group" ? sameNumbers(n, { ...n, children: undefined }) : n;
  const value = exact([f.at?.parent?.id, own, tour, n.image ? d.images?.[n.image] : undefined]);
  return { slot, value, tour };
}
const itemAt = (at: At): Found => ({ at, id: String(at.n.id), page: at.page });

// ---- numbers and places
function num(a: Args, k: string): number | undefined {
  const v = a[k];
  if (v === undefined || v === null || v === "") return undefined;
  const n = typeof v === "number" ? v : typeof v === "string" ? Number(v) : NaN;
  if (!Number.isFinite(n) || Math.abs(n) > 1e6) no(`${k} is a number of pixels`);
  if ((k === "w" || k === "h") && (n < 20 || n > 10000)) no(`${k} is from 20 to 10000`);
  return n;
}
const str = (a: Args, k: string): string | undefined => { const v = a[k]; if (v === undefined || v === null) return undefined; return typeof v === "string" ? v : typeof v === "number" ? String(v) : no(`${k} is text`); };
const colorOf = (a: Args) => { const c = str(a, "color"); return c === undefined || c === "" ? c : safeColor(c) ?? no("color is a CSS color, as #e8f0fb or orange"); };
/** A page by its number (or its id, or its title). */
function pageAt(d: Json, v: unknown): number | undefined {
  if (v === undefined || v === null || v === "") return undefined;
  const ps = pagesOf(d), n = Number(v);
  if (Number.isInteger(n) && n >= 1 && n <= ps.length) return n - 1;
  const i = ps.findIndex((p) => p.id === v || p.title === v);
  return i >= 0 ? i : no(`the whiteboard has ${s(ps.length, "page")}: page is from 1 to ${ps.length}`);
}
/** The items a call added so far: were it refused, none was ever saved, so none is named as there. */
const unsaved = new WeakSet<Json>();
type Found = { at?: At; arrow?: Json; id: string; page: number };
function find(d: Json, id: unknown, page?: unknown): Found {
  return findAll(d, [id], page)[0];
}
/** One pass for all the ids in a request. As for a single item, a node takes precedence over an arrow. */
function findAll(d: Json, ids: unknown[], page?: unknown): Found[] {
  const wants = ids.map((id) => String(id ?? "")), only = pageAt(d, page);
  const hits = new Map<string, Found[]>(wants.map((id) => [id, []]));
  pagesOf(d).forEach((p, i) => {
    if (only !== undefined && i !== only) return;
    for (const at of items(p, i)) {
      const id = String(at.n.id);
      hits.get(id)?.push({ at, id, page: i });
    }
  });
  if (wants.some((id) => !hits.get(id)!.length)) pagesOf(d).forEach((p, i) => {
    if (only !== undefined && i !== only) return;
    for (const { e, id } of arrows(p)) {
      const out = hits.get(id);
      if (out && !out[0]?.at) out.push({ arrow: e, id, page: i });
    }
  });
  return wants.map((want) => {
    const out = hits.get(want)!;
    if (!want) no("give id, as whiteboard_read shows it");
    if (out.length > 1) no(`[${want}] is on pages ${out.map((x) => x.page + 1).join(" and ")}: give page too`);
    if (!out.length) no(`there's no item [${want}] (someone may have deleted it). The items there now: ${some(pagesOf(d).flatMap((p, i) => (only === undefined || i === only ? [...items(p, i)].filter((x) => !unsaved.has(x.n)).map((x) => `[${x.n.id}]`) : [])), 40) || "none"}`);
    return out[0];
  });
}
/** `id` where a place in a frame may be; "" and "none": the page itself. */
function frameOf(d: Json, v: unknown, page?: unknown): At | null | undefined {
  if (v === undefined || v === null) return undefined;
  if (v === "" || v === "none") return null;
  const f = find(d, v, page).at;
  return f?.n.kind === "group" ? f : no(`[${String(v)}] isn't a frame`);
}

// ---- reading
const block = (text: string, pad: string) => text.split("\n").map((l) => `${pad}| ${l}`).join("\n");
function placeOf(n: Json, inFrame: boolean): string {
  const at = typeof n.x === "number" && typeof n.y === "number" ? `at ${Math.round(n.x)},${Math.round(n.y)}${inFrame ? " in the frame" : ""}` : "placed by the board";
  return [at, typeof n.w === "number" ? `${Math.round(n.w)} wide` : "", typeof n.h === "number" ? `${Math.round(n.h)} high` : "", has(n, "color") ? n.color : ""].filter(Boolean).join(", ");
}
const langOf = (d: Json, n: Json) => LANGUAGE_NAMES[n.mode ?? d.mode ?? "python"] ?? "Python";
const head = (d: Json, n: Json, inFrame: boolean) => `[${n.id}] ${kindOf(n)}${kindOf(n) === "code" ? ` (${langOf(d, n)})` : ""}, ${placeOf(n, inFrame)}`;
const extras = (n: Json) => [has(n, "image") && has(n, "text") ? `picture ${JSON.stringify(one(n.image, 100))}` : "",
  n.kind === "group" && n.layout ? `a ${n.layout}` : "",
  n.kind === "ask" ? n.input : "", n.kind === "sticker" ? String(n.emoji ?? n.icon ?? "") : ""].filter(Boolean).join("; ");

// Every user text is part of the same paginated stream, even a question's
// answer or a label. No offset into a different version can complete a read.
function fields(n: Json, tour?: Json[]): [string, string][] {
  const parts: [string, string][] = [];
  for (const k of [...TEXTS, "ref", "options", "answer", "note", "low", "high", "check", "hints", "decide", "example", "preview"]) {
    const v = n[k];
    if (v != null && v !== "") parts.push([k, typeof v === "string" ? v : written(n, k) ?? exact(v)]);
  }
  if (tour) parts.push(["tour", exact(tour)]);
  return parts;
}
function itemHead(d: Json, f: Found) {
  if (f.arrow) return `[${f.id}] arrow`;
  const { n, parent } = f.at!, more = extras(n);
  return head(d, n, !!parent) + (more ? `; ${more}` : "") + (parent ? `, in frame [${parent.id}]` : "");
}
function readItem(d: Json, f: Found, seen: Seen, max: number, from: number) {
  const stamp = snapshot(d, f), parts = fields(f.arrow ?? f.at!.n, stamp.tour);
  let out = itemHead(d, f) + pageSaid(d, f.page);
  if (out.length > max - 200) no("the item's name is too long to show here");
  const last = seen.get(stamp.slot), follows = from === 0 || last?.value === stamp.value && last.end === from;
  let skip = from, end = from;
  for (const [k, text] of parts) {
    if (skip >= text.length) { skip -= text.length; continue; }
    const line = `\nIts ${k === "text" ? "words" : k}${skip ? `, from character ${skip + 1}` : ""}:\n`;
    const room = Math.max(0, max - out.length - line.length - 80);
    let size = Math.min(room, text.length - skip);
    if (size < text.length - skip && /[\uD800-\uDBFF]/.test(text[skip + size - 1])) size--;
    if (size > 0) { out += line + text.slice(skip, skip + size); end += size; }
    if (skip + size < text.length) {
      if (end === from) no("no room here to show the item");
      if (follows && !known(seen, stamp)) remember(seen, stamp, end);
      return `${out}\n(more: read on with offset ${end})`;
    }
    skip = 0;
  }
  if (follows && !skip) remember(seen, stamp);
  return parts.length ? out : `${out}\n(no text)`;
}
export function readBoard(d: Json, a: Args, seen: Seen, max: number): string {
  const from = Number(a.offset ?? 0);
  if (!Number.isSafeInteger(from) || from < 0) no("offset is a whole number from 0");
  if (a.id !== undefined && a.id !== null && a.id !== "") return readItem(d, find(d, a.id, a.page), seen, max, from);
  const pages = pagesOf(d), only = pageAt(d, a.page), first = only ?? 0, last = only ?? pages.length - 1;
  const words = typeof a.find === "string" ? a.find.trim().toLowerCase() : "", found = new Map<number, number[]>();
  // (what is shown of a page, by its place among the items and then the arrows: with find, those with the words in an id or a text)
  const shown = (i: number, all: At[], lines: ReturnType<typeof arrows>, steps: ReturnType<typeof tours>) => {
    if (!found.has(i)) {
      const of = (n: Json, id: string, tour?: Json[]) => !words || [id, extras(n), ...fields(n, tour).map(([, t]) => t)].some((t) => t.toLowerCase().includes(words));
      found.set(i, [...all.flatMap(({ n }, k) => (of(n, String(n.id), steps.get(String(n.id))) ? [k] : [])), ...lines.flatMap(({ e, id }, k) => (of(e, id) ? [all.length + k] : []))]);
    }
    return found.get(i)!;
  };
  let out = `Whiteboard ${has(d, "title") ? JSON.stringify(d.title.slice(0, 200)) : "with no title"}${pages.length > 1 ? `, ${pages.length} pages` : ""}; its code is ${langOf(d, {})}.`;
  if (words) {
    let hits = 0, of = 0;
    for (let i = first; i <= last; i++) { const p = pages[i], all = [...items(p, i)], lines = arrows(p); hits += shown(i, all, lines, tours(p)).length; of += all.length + lines.length; }
    out += ` ${hits || "None"} of its ${of} items and arrows${only !== undefined && pages.length > 1 ? ` on page ${only + 1}` : ""} ${hits === 1 ? "has" : "have"} the words ${JSON.stringify(one(a.find, 100))}${hits ? ":" : "."}`;
  }
  if (out.length > max - 160) no("no room here to show the whiteboard");
  if (has(d, "title") && d.title.length <= 200) remember(seen, titleOf(d));
  let none = true;
  for (let i = first; i <= last; i++) {
    const p = pages[i], all = [...items(p, i)], lines = arrows(p), steps = tours(p), here = shown(i, all, lines, steps);
    if (words && !here.length) continue;
    if (pages.length > 1) {
      const line = `\n\nPage ${i + 1}${has(p, "title") ? ` ${JSON.stringify(p.title.slice(0, 200))}` : ""}:`;
      if (out.length + line.length > max - 160) return `${out}\n(read on with ${words ? "the same find, " : ""}page ${i + 1})`;
      out += line;
      if (has(p, "title") && p.title.length <= 200) remember(seen, titleOf(d, i));
    }
    if (!all.length) out += "\n(no items)";
    for (let at = i === first ? from : 0; at < here.length; at++) {
      const k0 = here[at], l = lines[k0 - all.length], f = l ? { arrow: l.e, id: l.id, page: i } : itemAt(all[k0]);
      const stamp = snapshot(d, f, steps), n = l ? l.e : all[k0].n, parent = l ? null : all[k0].parent, pad = "  ".repeat(l ? 1 : words ? 0 : all[k0].depth);
      const more = extras(n);
      let line = l ? `${at === 0 || here[at - 1] < all.length ? "Arrows:\n" : ""}  [${f.id}]` : pad + head(d, n, !!parent) + (more ? `; ${more}` : "") + (words && parent ? `, in frame [${parent.id}]` : "");
      let complete = true;
      for (const [k, t] of fields(n, stamp.tour)) {
        const cut = t.length > ITEM_MAX, part = cut ? t.slice(0, ITEM_MAX) + "…" : t;
        if (k === "title" || (l && k === "label")) line += " " + JSON.stringify(part);
        else line += `${k === "text" && !has(n, "code") || k === "code" ? "" : `\n${pad}  ${k}:`}\n${block(part, pad + "  ")}`;
        if (cut) { complete = false; line += `\n${pad}  (cut: ${t.length} characters in all; whole with id ${JSON.stringify(f.id)})`; }
      }
      if (line.length > max - 500) { line = `[${one(f.id)}] (cut: read this item by id)`; complete = false; }
      // (the first one of an answer is always shown, if only by its id: else reading on would come back here for ever)
      if (none && out.length + line.length > max - 180) { line = `[${one(f.id)}] (cut: read this item by id)`; complete = false; }
      if (!none && out.length + line.length > max - 180) return `${out}\n(${here.length - at} more here${i < last ? `, and ${s(last - i, "page")}` : ""}: read on with ${words ? "the same find, " : ""}${pages.length > 1 ? `page ${i + 1}, ` : ""}offset ${at})`;
      out += "\n" + line;
      none = false;
      if (complete) remember(seen, stamp);
    }
  }
  return out;
}


// ---- changing
/** It opens, or the change isn't made. */
function check(d: Json, page: number): void {
  try { layout(pageView(cleanDoc(d), page), undefined, { deferRoutes: true }); } catch (e) { no(`the whiteboard wouldn't open after that (${one((e as Error)?.message, 200)})`); }
}
/** What the items placed by the call cover of the others around them, by about their sizes: by id. */
function covers(d: Json, page: number, ids: string[]): Map<string, string> {
  const said = new Map<string, string>();
  try {
    const { items: l } = layout(pageView(cleanDoc(d), page), undefined, { deferRoutes: true });
    for (const id of ids) {
      const me = l.find((x) => x.id === id);
      if (!me) continue;
      const over = l.filter((x) => x !== me && x.parent === me.parent && (x as any).outline === undefined && Math.min(x.x + x.w, me.x + me.w) - Math.max(x.x, me.x) > 8 && Math.min(x.y + x.h, me.y + me.h) - Math.max(x.y, me.y) > 8);
      if (over.length) said.set(id, ` It covers ${some(over.map((x) => `[${x.id}]`), 5)}: move it if that's not meant (it's about ${Math.round(me.w)} wide and ${Math.round(me.h)} high).`);
    }
  } catch { /* (not told) */ }
  return said;
}
/** How many of `lines`, the first at least, a call says. */
function fits(lines: string[]): number {
  let n = 0, size = 0;
  while (n < lines.length && (n === 0 || size + lines[n].length < SAID_MAX)) size += lines[n++].length + 2;
  return n;
}
/** One step of a call: what it says, and what it made or changed. `placed`: at a place it was given; `own`: its text given. */
type Step = { said: string; page: number; id?: string; title?: number; arrow?: boolean; placed?: boolean; own?: boolean | string[]; opens?: boolean };
/** A call's steps on the board, all or none: one (the call's own fields), or each of its `items`. Then, once for the whole:
 *  that it opens, what covers what, and the items as the agent knows them now. */
function steps(d: Json, a: Args, one: (d: Json, a: Args) => Step): Done {
  if (a.items !== undefined && (!Array.isArray(a.items) || !a.items.length)) no("items is a list of them");
  // (a text beside the list is another item's, or was meant for one of them: never left out without a word)
  const extra = a.items !== undefined ? Object.keys(a).filter((k) => !["path", "page", "items"].includes(k) && a[k] !== undefined && a[k] !== null) : [];
  if (extra.length) no(`${extra.join(", ")} beside items: put ${extra.length > 1 ? "them" : "it"} in the list, as an item's own field${extra.length > 1 ? "s" : ""}`);
  const list = a.items as Args[] | undefined, done = !list ? [one(d, a)] : list.map((x, i) => {
    if (!x || typeof x !== "object" || Array.isArray(x)) no(`items[${i}] isn't an item's fields`);
    try { return one(d, { ...(a.page !== undefined ? { page: a.page } : {}), ...x }); } catch (e) { if (e instanceof BoardToolError) no(`items[${i}]: ${e.message}`); throw e; }
  });
  const beside = new Map<number, Map<string, string>>(), wrote: Stamp[] = [];
  for (const page of new Set(done.map((x) => x.page))) {
    const here = done.filter((x) => x.page === page), placed = here.filter((x) => x.placed && x.id !== undefined).map((x) => x.id!), idsOf = (arrow: boolean) => [...new Set(here.flatMap((x) => (x.id !== undefined && !!x.arrow === arrow ? [x.id] : [])))], ids = idsOf(false), lines = new Set(idsOf(true));
    if (here.some((x) => x.opens !== false)) check(d, page);
    if (placed.length) beside.set(page, covers(d, page, placed));
    for (const f of ids.length ? findAll(d, ids, page + 1) : []) wrote.push(snapshot(d, f));
    // (an arrow itself: an item may have its name, and nobody read that one)
    if (lines.size) for (const { e, id } of arrows(pagesOf(d)[page])) if (lines.has(id)) wrote.push(snapshot(d, { arrow: e, id, page }));
  }
  for (const x of done) if (x.id === undefined) wrote.push(titleOf(d, x.title));
  const lines = done.map((x) => x.said + (x.id !== undefined ? beside.get(x.page)?.get(x.id) ?? "" : ""));
  const n = fits(lines);
  return { said: lines.slice(0, n).join("\n") + (n < lines.length ? `\n(and ${lines.length - n} more, done too: whiteboard_read shows them)` : ""), wrote,
    own: done.flatMap((x) => (x.own && x.id !== undefined ? [{ page: x.page, id: x.id, ...(x.arrow ? { arrow: true } : {}), ...(x.own === true ? {} : { fields: x.own }) }] : [])), targetsArrow: done.some((x) => x.arrow && x.opens === false) };
}
const taken = (d: Json) => new Set(pagesOf(d).flatMap((p, i) => [...items(p, i)].map((x) => String(x.n.id))));
// (as the editor's own: random, so that one the person hasn't saved yet, or one brought back by an undo, is never another's)
function newId(d: Json, prefix: string): string { const t = taken(d); let id; do id = prefix + Math.random().toString(36).slice(2, 8); while (t.has(id)); return id; }
const modeOf = (a: Args): BoardMode | undefined => {
  const m = str(a, "mode")?.toLowerCase();
  return !m ? undefined : (ITEM_MODES as readonly string[]).includes(m) ? m as BoardMode : no(`mode is one of ${ITEM_MODES.join(", ")}`);
};
const pageSaid = (d: Json, i: number) => (pagesOf(d).length > 1 ? ` on page ${i + 1}` : "");

const itemText = (kind: string, text: string) => kind === "formula" && text.trim() && !text.includes("$") ? `$$${text.trim().replace(/^\\\[|\\\]$/g, "")}$$` : text;

/** One item, or each of `items` in turn, whose `as` names it for the ones after it (from, to, in). */
export function addTo(d: Json, a: Args): Done {
  const names = new Map<string, string>(), ref = (v: unknown) => (typeof v === "string" ? names.get(v) ?? v : v);
  return steps(d, a, (d, x) => {
    const as = str(x, "as");
    if (as !== undefined && (!as || names.has(as) || taken(d).has(as))) no(`as is a name of its own for this item: ${JSON.stringify(one(as))} is ${as ? "taken" : "empty"}`);
    const step = addOne(d, { ...x, ...(x.from !== undefined ? { from: ref(x.from) } : {}), ...(x.to !== undefined ? { to: ref(x.to) } : {}), ...(x.in !== undefined ? { in: ref(x.in) } : {}) });
    if (as && step.id) names.set(as, step.id);
    return as && step.id ? { ...step, said: `${as}: ${step.said}` } : step;
  });
}
function addOne(d: Json, a: Args): Step {
  const kind = str(a, "kind") ?? (a.from !== undefined || a.to !== undefined ? "arrow" : "note"), text = str(a, "text") ?? "", title = str(a, "title");
  if (kind === "arrow") {
    const f = find(d, a.from ?? no("an arrow needs from and to, two items' ids"), a.page), t = find(d, a.to ?? no("an arrow needs from and to, two items' ids"), f.page + 1);
    if (!f.at || !t.at) no("an arrow goes from one item to another, not to an arrow");
    if (f.id === t.id) no("an arrow joins two different items");
    const p = pagesOf(d)[f.page], label = text || title;
    (p.edges ??= []).push({ from: f.at!.n.id, to: t.at!.n.id, ...(label ? { label } : {}) });
    const id = arrows(p).at(-1)!.id;
    return { said: `Added arrow [${id}]${pageSaid(d, f.page)}.`, id, page: f.page, arrow: true, own: !!label };
  }
  if (!Object.hasOwn(PREFIX, kind)) no("kind is note, formula, code, arrow or frame");
  const into = frameOf(d, a.in, a.page), page = into?.page ?? pageAt(d, a.page) ?? 0, x = num(a, "x"), y = num(a, "y"), w = num(a, "w"), h = num(a, "h"), color = colorOf(a), mode = kind === "code" ? modeOf(a) : undefined;
  if ((x === undefined) !== (y === undefined)) no("give x and y together, or neither (the board finds a place)");
  if (!text.trim() && !title?.trim() && kind !== "frame") no(`give text, the ${kind}'s own`);
  const n: Json = { id: newId(d, PREFIX[kind]), ...(kind === "frame" ? { kind: "group" } : {}), ...(title ? { title } : {}),
    ...(kind === "code" ? { code: text } : text ? { text: itemText(kind, text) } : {}),
    ...(mode && mode !== (d.mode ?? "python") ? { mode } : {}), ...(kind === "frame" ? { children: [] } : {}), ...(color ? { color } : {}),
    ...(x !== undefined ? { x, y } : {}), ...(w !== undefined ? { w } : {}), ...(h !== undefined ? { h } : {}) };
  (into ? (into.n.children ??= []) : (pagesOf(d)[page].nodes ??= [])).push(n);
  unsaved.add(n);
  return { said: `Added ${kind} [${n.id}]${into ? ` in frame [${into.n.id}]` : ""}${pageSaid(d, page)}, ${placeOf(n, !!into)}.`, id: n.id, page, placed: x !== undefined, own: true };
}

/** A short refusal shows the current words in full. A longer one grants
 * nothing: the caller must finish the paginated read of this very item. */
function requireRead(d: Json, f: Found, seen: Seen, max: number, field?: string, steps?: ReturnType<typeof tours>) {
  const stamp = snapshot(d, f, steps);
  if (known(seen, stamp)) return;
  const parts = fields(f.arrow ?? f.at!.n, stamp.tour);
  const first = parts.find(([k]) => k === field) ?? parts[0];
  const why = `you haven't read ${field ? `the ${field} of ` : ""}[${f.id}] as it is now (someone may have changed it)`;
  const rest = parts.filter((x) => x !== first).map(([k, t]) => `\nIts ${k}:\n${t}`).join("");
  const message = `${why}. ${itemHead(d, f)}${pageSaid(d, f.page)}. It is:\n${first?.[1] ?? "(no text)"}${rest}\nTake what's there into account, then make your change again`;
  if (message.length > max) no(`${why}: read it with whiteboard_read, page ${f.page + 1}, id ${JSON.stringify(f.id)} and each continuation offset`);
  remember(seen, stamp);
  no(message);
}

/** One item, or each of `items` in turn. */
export function changeIn(d: Json, a: Args, seen: Seen, max: number): Done {
  const had = new Set<string>();
  return steps(d, a, (d, x) => {
    return changeOne(d, x, seen, max, (what, slot) => {
      if (had.has(slot)) no(`${what} is there twice: give its fields together`);
      had.add(slot);
    });
  });
}
/** `once`: what it is to change, by its place in the board, however the call names it. */
function changeOne(d: Json, a: Args, seen: Seen, max: number, once: (what: string, slot: string) => void): Step {
  const given = (k: string) => a[k] !== undefined && a[k] !== null;
  if (!given("id") || a.id === "") {
    // (no item: the board's own title, or a page's)
    const title = str(a, "title") ?? no("give id, the item to change (or, with no id, title: the whiteboard's own, or with page, that page's)"), page = pageAt(d, a.page), on = page === undefined || pagesOf(d)[page] === d ? d : pagesOf(d)[page], id = on === d ? "" : `page ${on.id ?? page}`;
    const before = titleOf(d, page);
    once("the title", before.slot);
    if (has(on, "title") && !known(seen, before)) {
      const msg = `you haven't read the title of [${id}] as it is now. It is:\n${on.title}`;
      if (msg.length > max) no("the current title is too long to show in full here");
      remember(seen, before);
      no(msg);
    }
    on.title = title;
    return { said: `${on === d ? "The whiteboard" : `Page ${page! + 1}`} is called ${JSON.stringify(one(title))} now.`, page: page ?? 0, title: page };
  }
  const f = find(d, a.id, a.page);
  once(`[${f.id}]`, JSON.stringify([f.page, !!f.arrow, f.id]));
  if (f.arrow) {
    const label = str(a, "text") ?? str(a, "title") ?? no("an arrow's text can be changed; to join other items, delete it and add another");
    requireRead(d, f, seen, max, "label");
    if (label) f.arrow.label = label; else delete f.arrow.label;
    return { said: `Changed arrow [${f.id}].`, id: f.id, page: f.page, arrow: true, own: true, opens: false };
  }
  const { n, list, parent } = f.at!, kind = kindOf(n), did: string[] = [], code = typeof n.code === "string" || n.kind === "code";
  if ((given("text") || given("title") || given("code")) && (kind === "pen stroke" || kind === "sticker")) no(`a ${kind} has no text; its place${kind === "sticker" ? " and size" : ""} and color can be changed`);
  // (a code item's text is its code, unless it has words beside it)
  const both = code && has(n, "text"), set: [string, string | undefined][] = [["title", str(a, "title")], [code && !both ? "code" : "text", str(a, "text")], ["code", str(a, "code")]];
  if (given("code") && !code) no(`[${f.id}] is a ${kind}, not code: give text, or add a code item`);
  const changed = set.find(([field, value]) => value !== undefined && value !== n[field]);
  if (!changed && !known(seen, snapshot(d, f))) no(`read [${f.id}] with whiteboard_read before changing it`);
  requireRead(d, f, seen, max, changed?.[0]);
  for (const [field, value] of set) {
    if (value === undefined) continue;
    const v = field === "text" ? itemText(kind, value) : value;
    if (v === n[field]) continue;
    if (v || field === "code") n[field] = v; else delete n[field];
    // (the output kept of the code there was)
    if (field === "code") delete n.preview;
    did.push(field);
  }
  const mode = modeOf(a);
  if (mode) { if (!code) no(`[${f.id}] has no code, so no mode`); if (mode !== (n.mode ?? d.mode ?? "python")) { if (mode === (d.mode ?? "python")) delete n.mode; else n.mode = mode; delete n.preview; did.push("language"); } }
  const color = colorOf(a);
  if (color !== undefined && color !== n.color) { if (color) n.color = color; else delete n.color; did.push("color"); }
  const to = frameOf(d, a.in, f.page + 1), x = num(a, "x"), y = num(a, "y"), w = num(a, "w"), h = num(a, "h");
  if (to !== undefined && (to?.n ?? null) !== parent) {
    if (to && (to.n === n || [...items({}, 0, n.children ?? [])].some((c) => c.n === to.n))) no("a frame can't go into itself");
    list.splice(list.indexOf(n), 1);
    (to ? (to.n.children ??= []) : (pagesOf(d)[f.page].nodes ??= [])).push(n);
    // (a place is counted from its frame's corner: the board finds one there, unless it's given)
    if (kind !== "pen stroke") { delete n.x; delete n.y; }
    did.push(to ? `into frame [${to.n.id}]` : "out of its frame");
  }
  if (x !== undefined || y !== undefined) {
    if ((x ?? n.x) === undefined || (y ?? n.y) === undefined) no("give x and y together: the board places it now");
    if (x !== undefined) put(n, "x", x);
    if (y !== undefined) put(n, "y", y);
    did.push("place");
  }
  if ((w !== undefined || h !== undefined) && kind === "pen stroke") no("a pen stroke's size can't be changed");
  if (w !== undefined) put(n, "w", w);
  if (h !== undefined) put(n, "h", h);
  if (w !== undefined || h !== undefined) did.push("size");
  if (!did.length) no(`nothing to change: [${f.id}] is like that already, or no field was given (text, title, color, x, y, w, h, in)`);
  return { said: `Changed ${kind} [${f.id}]${pageSaid(d, f.page)}: ${did.join(", ")}.`, id: f.id, page: f.page, placed: did.includes("place"), own: ["title", "text"].filter(given) };
}

export function deleteFrom(d: Json, a: Args, seen: Seen, max: number): Done {
  const ids = (Array.isArray(a.ids) ? a.ids : a.ids !== undefined ? String(a.ids).split(/\s*,\s*/) : a.id !== undefined ? [a.id] : []).filter((x) => x !== "");
  if (!ids.length) no("give ids, a list of the items to delete");
  const all = a.with_contents === true || a.with_contents === "true", said: string[] = [], lines: string[] = [];
  let tour = 0;
  // (all found and allowed before any goes)
  const found = findAll(d, [...new Set(ids.map(String))], a.page), gone = new Map<number, Set<string>>();
  const removed = new Set<Json>(), lists = new Set<Json[]>(), pages = pagesOf(d);
  const steps = pages.map(tours);
  const requireSeen = (f: Found) => requireRead(d, f, seen, max, undefined, steps[f.page]);
  for (const f of found) {
    if (f.arrow) {
      requireSeen(f);
      removed.add(f.arrow); lists.add(pages[f.page].edges);
      said.push(`arrow [${f.id}]`);
      continue;
    }
    const inside = f.at?.n.kind === "group" ? [...items({}, f.page, f.at.n.children ?? [], f.at.n)] : [];
    if (inside.length && !all) no(`frame [${f.id}] has ${s(inside.length, "item")} in it (${some(inside.map((x) => `[${x.n.id}]`))}): give with_contents true to delete them too, or move them out first (whiteboard_change, in "")`);
    const g = gone.get(f.page) ?? new Set<string>();
    gone.set(f.page, g);
    for (const at of [f.at!, ...inside]) { requireSeen(itemAt(at)); g.add(String(at.n.id)); }
    removed.add(f.at!.n); lists.add(f.at!.list);
    said.push(`${named(f.at!.n)}${inside.length ? ` and the ${s(inside.length, "item")} in it` : ""}`);
  }
  // Check the arrows that go with the nodes while all still have their original ids.
  for (const [i, g] of gone) for (const { e, id } of arrows(pages[i])) {
    if (removed.has(e) || !(g.has(String(e.from)) || g.has(String(e.to)))) continue;
    requireSeen({ arrow: e, page: i, id });
    removed.add(e); lists.add(pages[i].edges);
    lines.push(`${e.from}->${e.to}`);
  }
  // Compact each affected list once, preserving the order of the survivors.
  for (const list of lists) {
    let keep = 0;
    for (const n of list) if (!removed.has(n)) list[keep++] = n;
    list.length = keep;
  }
  const wrote: Stamp[] = [];
  for (const [i, g] of gone) {
    const p = pages[i];
    // (the tour's steps, as the editor's own Delete leaves them)
    if (Array.isArray(p.steps)) p.steps = p.steps.map((t: Json) => (Array.isArray(t?.focus) && t.focus.some((x: unknown) => g.has(String(x))) ? (tour++, sameNumbers(t, { ...t, focus: t.focus.filter((x: unknown) => !g.has(String(x))) })) : t)).filter((t: Json) => !(typeof t?.focus === "string" && g.has(t.focus) && ++tour));
    // An array focus may also name a survivor. Carry an existing read across
    // our own removal of a sibling from that focus, never across an unseen edit.
    if (tour) {
      const updated = tours(p);
      for (const at of items(p, i)) if (steps[i].has(String(at.n.id)) && known(seen, snapshot(d, itemAt(at), steps[i]))) wrote.push(snapshot(d, itemAt(at), updated));
    }
    check(d, i);
  }
  const n = fits(said);
  return { said: `Deleted ${said.slice(0, n).join(", ")}${n < said.length ? ` and ${said.length - n} more` : ""}${lines.length ? `; with ${lines.length === 1 ? "its arrow" : "their arrows"} ${some(lines)}` : ""}${tour ? `; ${s(tour, "step")} of the tour changed` : ""}.`, wrote, own: [], targetsArrow: found.some((f) => f.arrow) };
}

/** The code that a run of item `id` needs, in the order the board runs it: the cells of its language up to it. */
export function runOf(d: Json, a: Args): { id: string; mode: BoardMode; cells: string[]; keys: string[]; seed: string } {
  const f = find(d, a.id, a.page);
  if (!f.at || kindOf(f.at.n) !== "code") no(`[${f.id}] isn't code`);
  const doc = cleanDoc(d), order = codeOrder(doc), i = order.findIndex((c) => c.page === f.page && c.item === f.id);
  if (i < 0) no(`[${f.id}] can't be run`);
  const cells = order.slice(0, i + 1).filter((c) => c.mode === order[i].mode);
  return { id: f.id, mode: order[i].mode, cells: cells.map((c) => c.code), keys: cells.map((c) => c.id), seed: doc.seed ?? "0".repeat(64) };
}

/** What a person would miss of a board: each item including its parent, picture and preview, except for a move,
 *  resize or recolor. Arrows and tour steps count separately, including repeated ones. A change after which one isn't there any more took something away. */
export function contentsOf(d: Json): string[] {
  const out: string[] = [exact(["board", d.title])];
  pagesOf(d).forEach((p, i) => {
    const page = [i, p.id];
    if (p !== d && has(p, "title")) out.push(exact(["page", page, p.title]));
    for (const { n, parent } of items(p, i)) {
      const { x, y, w, h, color, ...own } = n;
      if (n.kind === "group") delete own.children;
      sameNumbers(n, own);
      out.push(exact(["item", page, parent?.id, own, n.image ? d.images?.[n.image] : undefined]));
    }
    for (const { e, id } of arrows(p)) out.push(exact(["arrow", page, id, e]));
    if (Array.isArray(p.steps)) p.steps.forEach((step: Json, index: number) => out.push(exact(["step", page, index, step])));
  });
  return out;
}
