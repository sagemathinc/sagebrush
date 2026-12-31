// What an agent does with a whiteboard, one small step at a time: read it as text with its items' ids, add an item, change
// or delete one by its id. Pure code on the board's own JSON (a file's, parsed), so a field unknown here stays as it is; no
// DOM, so the browser's agents (agents/om/whiteboard-tools.ts) and a host's have the same tools.
//
// An agent never writes over a text it hasn't read as it is now (`seen`: the texts it was shown whole, or wrote itself; "cut"
// ones, shown in part, may be deleted, not replaced): it's told the text there now instead, and nothing is changed.
import { cleanDoc, codeOrder, formatError, isBoard, ITEM_MODES, LANGUAGE_NAMES, layout, pageView, safeColor, type BoardMode } from "./doc";

/** Said to the agent as it is; nothing was changed. */
export class BoardToolError extends Error {}
const no = (why: string): never => { throw new BoardToolError(why); };
type Json = Record<string, any>;
export type Args = Record<string, unknown>;
export type Seen = { has(key: string): boolean; add(key: string): unknown };
/** A change made in the board given: what to say of it, and the texts it wrote (`Seen`'s keys, once it's saved). */
export type Done = { said: string; wrote: string[]; id?: string; page?: number };

const TEXTS = ["title", "text", "code", "detail", "label"], PREFIX: Json = { note: "n", formula: "n", code: "c", frame: "g" };
/** How much of one item's text a whole page shows. */
const ITEM_MAX = 800;
const one = (s: unknown, n = 60) => { const t = String(s ?? "").replace(/\s+/g, " ").trim(); return t.length > n ? `${t.slice(0, n - 1)}…` : t; };
const some = (l: string[], n = 20) => l.slice(0, n).join(", ") + (l.length > n ? ` and ${l.length - n} more` : "");
const s = (n: number, what: string) => `${n} ${what}${n === 1 ? "" : "s"}`;
const has = (n: Json, k: string) => typeof n[k] === "string" && n[k].trim() !== "";

/** Whether a file's text is a whiteboard, also one that parseBoard doesn't take (a later version's, or for its numbers). */
export const isBoardText = (text: string): boolean => { try { return isBoard(JSON.parse(text.replace(/^\ufeff/, ""))); } catch { return false; } };
const refusedAs = (d: Json) => formatError(d, { reader: "this one", remedy: "update it" });
/** Why the text for a new file wouldn't open as a whiteboard; null: it would. */
export function newBoardProblem(text: string): string | null {
  let d: any;
  try { d = JSON.parse(text); } catch { return "its JSON doesn't parse"; }
  return isBoard(d) ? refusedAs(d) : "it has no nodes, or pages of them";
}
/** The digits of a number's text, without its point, its exponent and the zeros around them. */
const digits = (x: string) => x.replace(/[eE].*$/, "").replace(/[-.]/g, "").replace(/^0+|0+$/g, "");
/** Whether a number is written back as the one it was: the same digits; or, of one that isn't whole, the same number here
 *  given with more digits than it needs (as other programs write them, 17 of them). */
function numberStays(t: string): boolean {
  const x = Number(t), d = digits(t);
  if (!Number.isFinite(x)) return false;
  return d === digits(String(x)) || (x !== 0 && !Number.isInteger(x) && d.length <= 17 && d === digits(x.toPrecision(d.length)));
}
/** The board of a file's text; an error if it isn't one, or has something this couldn't give back as it was. */
export function parseBoard(text: string): Json {
  let d: any;
  try { d = JSON.parse(text); } catch { no("it isn't a whiteboard as it is now (its JSON doesn't parse)"); }
  if (!isBoard(d)) no("it isn't a whiteboard as it is now");
  const refused = refusedAs(d);
  if (refused) no(`it can't be opened as it is: ${refused}`);
  // (a number with up to 15 digits and no exponent always stays)
  for (const [t] of text.replace(/"(?:[^"\\]|\\.)*"/g, '""').matchAll(/-?\d[\d.eE+-]*/g)) {
    if ((t.length > 15 || /[eE]/.test(t)) && !numberStays(t)) no(`it has a number that can't be kept exactly (${t.slice(0, 40)}), so it isn't changed here`);
  }
  return d;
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

// ---- which texts it has read
/** A text's key: its item, its field and the text itself, in short (two 32-bit hashes and its length). */
function key(id: unknown, field: string, text: string, how = ""): string {
  let a = 0xdeadbeef, b = 0x41c6ce57;
  for (let i = 0; i < text.length; i++) { const c = text.charCodeAt(i); a = Math.imul(a ^ c, 2654435761); b = Math.imul(b ^ c, 1597334677); }
  return `whiteboard ${how}${JSON.stringify([String(id), field])} ${(a >>> 0).toString(36)}.${(b >>> 0).toString(36)}.${text.length}`;
}
const keysOf = (n: Json, id: unknown = n.id) => TEXTS.filter((f) => has(n, f)).map((f) => key(id, f, n[f]));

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
type Found = { at?: At; arrow?: Json; id: string; page: number };
function find(d: Json, id: unknown, page?: unknown): Found {
  const want = String(id ?? "").trim().replace(/^\[(.*)\]$/, "$1").replace(/\s*->\s*/, "->"), only = pageAt(d, page), out: Found[] = [];
  if (!want) no("give id, as whiteboard_read shows it");
  pagesOf(d).forEach((p, i) => {
    if (only !== undefined && i !== only) return;
    for (const at of items(p, i)) if (String(at.n.id) === want) out.push({ at, id: want, page: i });
  });
  if (!out.length) pagesOf(d).forEach((p, i) => { if (only === undefined || i === only) for (const a of arrows(p)) if (a.id === want) out.push({ arrow: a.e, id: want, page: i }); });
  if (out.length > 1) no(`[${want}] is on pages ${out.map((x) => x.page + 1).join(" and ")}: give page too`);
  if (!out.length) no(`there's no item [${want}] (someone may have deleted it). The items there now: ${some(pagesOf(d).flatMap((p, i) => (only === undefined || i === only ? [...items(p, i)].map((x) => `[${x.n.id}]`) : [])), 40) || "none"}`);
  return out[0];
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
const extras = (n: Json) => [has(n, "ref") ? `link ${one(n.ref, 200)}` : "", has(n, "image") && kindOf(n) !== "picture" ? "with a picture" : "", n.kind === "group" && n.layout ? `a ${n.layout}` : "",
  n.kind === "ask" ? `${n.input}${Array.isArray(n.options) ? `: ${some(n.options.map((o: any) => one(o?.label ?? o?.value ?? o)))}` : ""}${n.answer !== undefined ? `; answered ${one(JSON.stringify(n.answer))}` : ""}` : "", n.kind === "sticker" ? String(n.emoji ?? n.icon ?? "") : ""].filter(Boolean).join("; ");
/** An item's lines, its long texts cut; what was shown whole, and what in part, noted. */
function shown(d: Json, x: At, max: number): { text: string; keys: string[] } {
  const { n, depth, parent } = x, pad = "  ".repeat(depth), keys: string[] = [], more = extras(n);
  let out = `${pad}${head(d, n, !!parent)}${more ? `; ${more}` : ""}`;
  for (const f of TEXTS) {
    if (f === "label" || !has(n, f)) continue;
    const t: string = n[f], cut = t.length > max;
    keys.push(key(n.id, f, t, cut ? "cut " : ""));
    const part = cut ? `${t.slice(0, max)}…` : t, tail = cut ? `\n${pad}  (cut: ${t.length} characters in all; whole with id ${JSON.stringify(n.id)})` : "";
    if (f === "title") out += ` ${JSON.stringify(part)}${tail}`;
    else out += `${f === "detail" ? `\n${pad}  shown when zoomed in:` : f === "text" && typeof n.code === "string" ? `\n${pad}  its words:` : ""}\n${block(part, `${pad}  `)}${tail}`;
  }
  return { text: out, keys };
}
/** The board, a page or one item as text, in at most `max` characters (it says where to read on). */
export function readBoard(d: Json, a: Args, seen: Seen, max: number): string {
  const from = Math.max(0, Math.floor(num(a, "offset") ?? 0));
  if (a.id !== undefined && a.id !== null && a.id !== "") {
    const f = find(d, a.id, a.page);
    if (f.arrow) { for (const k of keysOf(f.arrow, f.id)) seen.add(k); return `[${f.id}] arrow${has(f.arrow, "label") ? ` ${JSON.stringify(f.arrow.label)}` : ""}`; }
    const { n, parent } = f.at!, more = extras(n), parts = TEXTS.filter((k) => k !== "label" && has(n, k));
    let out = `${head(d, n, !!parent)}${more ? `; ${more}` : ""}${parent ? `, in frame [${parent.id}]` : ""}${pagesOf(d).length > 1 ? `, page ${f.page + 1}` : ""}`, left = max - out.length - 200;
    // (its texts one after the other, `from` counted over them all; one shown to its end after all before it: read)
    let skip = from;
    for (const k of parts) {
      const t: string = n[k];
      if (skip >= t.length) { skip -= t.length; continue; }
      const part = t.slice(skip, skip + Math.max(0, left)), end = skip + part.length;
      const upTo = (e: number) => key(n.id, k, t, `to ${e} `);
      out += `\nIts ${k === "title" ? "title" : k === "code" ? "code" : k === "detail" ? "words shown when zoomed in" : "words"}${skip ? `, from character ${skip + 1}` : ""}:\n${part}`;
      left -= part.length + 60;
      if (!skip || seen.has(upTo(skip))) seen.add(end >= t.length ? key(n.id, k, t) : upTo(end));
      seen.add(key(n.id, k, t, "cut "));
      if (end < t.length) return `${out}\n(more: read on with offset ${parts.slice(0, parts.indexOf(k)).reduce((m, x) => m + n[x].length, 0) + end})`;
      skip = 0;
    }
    return parts.length ? out : `${out}\n(no text)`;
  }
  const pages = pagesOf(d), only = pageAt(d, a.page), first = only ?? 0, last = only ?? pages.length - 1;
  let out = `Whiteboard ${has(d, "title") ? JSON.stringify(one(d.title, 200)) : "with no title"}${pages.length > 1 ? `, ${pages.length} pages` : ""}; its code is ${langOf(d, {})}.`;
  if (has(d, "title") && d.title.length <= 200) seen.add(key("", "title", d.title));
  for (let i = first; i <= last; i++) {
    const p = pages[i], all = [...items(p, i)], lines = arrows(p);
    if (pages.length > 1) { out += `\n\nPage ${i + 1}${has(p, "title") ? ` ${JSON.stringify(one(p.title, 200))}` : ""}:`; if (has(p, "title") && p.title.length <= 200) seen.add(key(`page ${p.id ?? i}`, "title", p.title)); }
    if (!all.length) out += "\n(no items)";
    // (`offset` counts the items of one page, then its arrows: the first page's shown)
    for (let at = i === first ? from : 0; at < all.length + lines.length; at++) {
      const l = lines[at - all.length], it = l ? { text: `${at === all.length ? "Arrows:\n" : ""}  [${l.id}]${has(l.e, "label") ? ` ${JSON.stringify(l.e.label)}` : ""}`, keys: keysOf(l.e, l.id) } : shown(d, all[at], Math.min(ITEM_MAX, max / 2));
      if (out.length + it.text.length > max - 200) return `${out}\n(${all.length + lines.length - at} more here${i < last ? `, and ${s(last - i, "page")}` : ""}: read on with ${pages.length > 1 ? `page ${i + 1}, ` : ""}offset ${at})`;
      out += `\n${it.text}`;
      for (const k of it.keys) seen.add(k);
    }
  }
  return out;
}

// ---- changing
/** It opens, or the change isn't made. */
function check(d: Json, page: number): void {
  try { layout(pageView(cleanDoc(d), page), undefined, { deferRoutes: true }); } catch (e) { no(`the whiteboard wouldn't open after that (${one((e as Error)?.message, 200)})`); }
}
/** What an item with a place covers of the others around it, by about their sizes. */
function covers(d: Json, page: number, id: unknown): string {
  try {
    const { items: l } = layout(pageView(cleanDoc(d), page), undefined, { deferRoutes: true }), me = l.find((x) => x.id === String(id));
    if (!me) return "";
    const over = l.filter((x) => x !== me && x.parent === me.parent && (x as any).outline === undefined && Math.min(x.x + x.w, me.x + me.w) - Math.max(x.x, me.x) > 8 && Math.min(x.y + x.h, me.y + me.h) - Math.max(x.y, me.y) > 8);
    return over.length ? ` It covers ${some(over.map((x) => `[${x.id}]`), 5)}: move it if that's not meant (it's about ${Math.round(me.w)} wide and ${Math.round(me.h)} high).` : "";
  } catch { return ""; }
}
const taken = (d: Json) => new Set(pagesOf(d).flatMap((p, i) => [...items(p, i)].map((x) => String(x.n.id))));
// (as the editor's own: random, so that one the person hasn't saved yet, or one brought back by an undo, is never another's)
function newId(d: Json, prefix: string): string { const t = taken(d); let id; do id = prefix + Math.random().toString(36).slice(2, 8); while (t.has(id)); return id; }
const modeOf = (a: Args): BoardMode | undefined => {
  const m = str(a, "mode")?.toLowerCase();
  return !m ? undefined : (ITEM_MODES as readonly string[]).includes(m) ? m as BoardMode : no(`mode is one of ${ITEM_MODES.join(", ")}`);
};
const pageSaid = (d: Json, i: number) => (pagesOf(d).length > 1 ? ` on page ${i + 1}` : "");

export function addTo(d: Json, a: Args): Done {
  const kind = str(a, "kind") ?? (a.from !== undefined || a.to !== undefined ? "arrow" : "note"), text = str(a, "text") ?? "", title = str(a, "title");
  if (kind === "arrow") {
    const f = find(d, a.from ?? no("an arrow needs from and to, two items' ids"), a.page), t = find(d, a.to ?? no("an arrow needs from and to, two items' ids"), f.page + 1);
    if (!f.at || !t.at) no("an arrow goes from one item to another, not to an arrow");
    if (f.id === t.id) no("an arrow joins two different items");
    const p = pagesOf(d)[f.page], label = text || title;
    (p.edges ??= []).push({ from: f.at!.n.id, to: t.at!.n.id, ...(label ? { label } : {}) });
    check(d, f.page);
    const id = arrows(p).at(-1)!.id;
    return { said: `Added arrow [${id}]${pageSaid(d, f.page)}.`, id, page: f.page, wrote: label ? [key(id, "label", label)] : [] };
  }
  if (!Object.hasOwn(PREFIX, kind)) no("kind is note, formula, code, arrow or frame");
  const into = frameOf(d, a.in, a.page), page = into?.page ?? pageAt(d, a.page) ?? 0, x = num(a, "x"), y = num(a, "y"), w = num(a, "w"), h = num(a, "h"), color = colorOf(a), mode = kind === "code" ? modeOf(a) : undefined;
  if ((x === undefined) !== (y === undefined)) no("give x and y together, or neither (the board finds a place)");
  if (!text.trim() && !title?.trim() && kind !== "frame") no(`give text, the ${kind}'s own`);
  const n: Json = { id: newId(d, PREFIX[kind]), ...(kind === "frame" ? { kind: "group" } : {}), ...(title ? { title } : {}),
    ...(kind === "code" ? { code: text } : text ? { text: kind === "formula" && !text.includes("$") ? `$$${text.trim().replace(/^\\\[|\\\]$/g, "")}$$` : text } : {}),
    ...(mode && mode !== (d.mode ?? "python") ? { mode } : {}), ...(kind === "frame" ? { children: [] } : {}), ...(color ? { color } : {}),
    ...(x !== undefined ? { x, y } : {}), ...(w !== undefined ? { w } : {}), ...(h !== undefined ? { h } : {}) };
  (into ? (into.n.children ??= []) : (pagesOf(d)[page].nodes ??= [])).push(n);
  check(d, page);
  return { said: `Added ${kind} [${n.id}]${into ? ` in frame [${into.n.id}]` : ""}${pageSaid(d, page)}, ${placeOf(n, !!into)}.${x !== undefined ? covers(d, page, n.id) : ""}`, id: n.id, page, wrote: keysOf(n) };
}

/** Not to be written over unless read as it is: the text now, as read from here on. */
function mustHaveRead(n: Json, field: string, id: unknown, seen: Seen, max: number): void {
  const now = n[field];
  if (typeof now !== "string" || !now.trim() || seen.has(key(id, field, now))) return;
  if (now.length > max) no(`you haven't read the ${field} of [${id}] as it is now, and it's long: read it with whiteboard_read and id ${JSON.stringify(id)}, then change it`);
  seen.add(key(id, field, now));
  no(`you haven't read the ${field} of [${id}] as it is now (someone may have changed it). It is:\n${now}\nTake what's there into account, then make your change again`);
}
export function changeIn(d: Json, a: Args, seen: Seen, max: number): Done {
  const given = (k: string) => a[k] !== undefined && a[k] !== null;
  if (!given("id") || a.id === "") {
    // (no item: the board's own title, or a page's)
    const title = str(a, "title") ?? no("give id, the item to change (or, with no id, title: the whiteboard's own, or with page, that page's)"), page = pageAt(d, a.page), on = page === undefined || pagesOf(d)[page] === d ? d : pagesOf(d)[page], id = on === d ? "" : `page ${on.id ?? page}`;
    mustHaveRead(on, "title", id, seen, max);
    on.title = title;
    check(d, page ?? 0);
    return { said: `${on === d ? "The whiteboard" : `Page ${page! + 1}`} is called ${JSON.stringify(one(title))} now.`, wrote: [key(id, "title", title)] };
  }
  const f = find(d, a.id, a.page);
  if (f.arrow) {
    const label = str(a, "text") ?? str(a, "title") ?? no("an arrow's text can be changed; to join other items, delete it and add another");
    mustHaveRead(f.arrow, "label", f.id, seen, max);
    if (label) f.arrow.label = label; else delete f.arrow.label;
    return { said: `Changed arrow [${f.id}].`, id: f.id, page: f.page, wrote: keysOf(f.arrow, f.id) };
  }
  const { n, list, parent } = f.at!, kind = kindOf(n), did: string[] = [], wrote: string[] = [], code = typeof n.code === "string" || n.kind === "code";
  if ((given("text") || given("title") || given("code")) && (kind === "pen stroke" || kind === "sticker")) no(`a ${kind} has no text; its place${kind === "sticker" ? " and size" : ""} and color can be changed`);
  // (a code item's text is its code, unless it has words beside it)
  const both = code && has(n, "text"), set: [string, string | undefined][] = [["title", str(a, "title")], [code && !both ? "code" : "text", str(a, "text")], ["code", str(a, "code")]];
  if (given("code") && !code) no(`[${f.id}] is a ${kind}, not code: give text, or add a code item`);
  for (const [field, v] of set) {
    if (v === undefined || v === n[field]) continue;
    mustHaveRead(n, field, n.id, seen, max);
    if (v || field === "code") n[field] = v; else delete n[field];
    // (the output kept of the code there was)
    if (field === "code") delete n.preview;
    // (only what it wrote itself: a move doesn't show it the text)
    if (has(n, field)) wrote.push(key(n.id, field, n[field]));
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
    if (x !== undefined) n.x = x;
    if (y !== undefined) n.y = y;
    did.push("place");
  }
  if ((w !== undefined || h !== undefined) && kind === "pen stroke") no("a pen stroke's size can't be changed");
  if (w !== undefined) n.w = w;
  if (h !== undefined) n.h = h;
  if (w !== undefined || h !== undefined) did.push("size");
  if (!did.length) no(`nothing to change: [${f.id}] is like that already, or no field was given (text, title, color, x, y, w, h, in)`);
  check(d, f.page);
  return { said: `Changed ${kind} [${f.id}]${pageSaid(d, f.page)}: ${did.join(", ")}.${did.includes("place") ? covers(d, f.page, n.id) : ""}`, id: f.id, page: f.page, wrote };
}

export function deleteFrom(d: Json, a: Args, seen: Seen): Done {
  const ids = (Array.isArray(a.ids) ? a.ids : a.ids !== undefined ? String(a.ids).split(/\s*,\s*/) : a.id !== undefined ? [a.id] : []).filter((x) => x !== "");
  if (!ids.length) no("give ids, a list of the items to delete");
  const all = a.with_contents === true || a.with_contents === "true", said: string[] = [], lines: string[] = [];
  let tour = 0, words = 0;
  // (all found and allowed before any goes)
  const found = [...new Set(ids.map(String))].map((id) => find(d, id, a.page)), gone = new Map<number, Set<string>>();
  for (const f of found) {
    const inside = f.at?.n.kind === "group" ? [...items({}, f.page, f.at.n.children ?? [])] : [];
    if (inside.length && !all) no(`frame [${f.id}] has ${s(inside.length, "item")} in it (${some(inside.map((x) => `[${x.n.id}]`))}): give with_contents true to delete them too, or move them out first (whiteboard_change, in "")`);
    const nodes = f.arrow ? [] : [f.at!.n, ...inside.map((x) => x.n)], out = new Set(nodes.map((n) => String(n.id)));
    // (each text that goes: the items', and their arrows')
    const texts: [Json, unknown][] = [...nodes.map((n): [Json, unknown] => [n, n.id]), ...arrows(pagesOf(d)[f.page]).filter((l) => l.id === f.id && f.arrow || out.has(String(l.e.from)) || out.has(String(l.e.to))).map((l): [Json, unknown] => [l.e, l.id])];
    for (const [n, id] of texts) for (const k of TEXTS) if (has(n, k) && !seen.has(key(id, k, n[k])) && !seen.has(key(id, k, n[k], "cut "))) {
      seen.add(key(id, k, n[k], "cut "));
      no(`you haven't read [${id}] as it is now (someone may have changed it). Its ${k} is:\n${n[k].slice(0, ITEM_MAX)}${n[k].length > ITEM_MAX ? "…" : ""}\nIf it should still go, delete it again`);
    }
    if (nodes.length) gone.set(f.page, new Set([...(gone.get(f.page) ?? []), ...out]));
    said.push(f.arrow ? `arrow [${f.id}]` : `${named(f.at!.n)}${inside.length ? ` and the ${s(inside.length, "item")} in it` : ""}`);
  }
  for (const f of found) {
    const p = pagesOf(d)[f.page];
    if (f.arrow) p.edges = p.edges.filter((e: Json) => e !== f.arrow);
    // (its list, in case the frame it was in went first)
    else { const i = f.at!.list.indexOf(f.at!.n); if (i >= 0) f.at!.list.splice(i, 1); }
  }
  for (const [i, g] of gone) {
    const p = pagesOf(d)[i];
    if (Array.isArray(p.edges)) p.edges = p.edges.filter((e: Json) => { const cut = !!e && (g.has(String(e.from)) || g.has(String(e.to))); if (cut) lines.push(`${e.from}->${e.to}`); return !cut; });
    // (the tour's steps, as the editor's own Delete leaves them)
    if (Array.isArray(p.steps)) p.steps = p.steps.map((t: Json) => (Array.isArray(t?.focus) && t.focus.some((x: unknown) => g.has(String(x))) ? (tour++, { ...t, focus: t.focus.filter((x: unknown) => !g.has(String(x))) }) : t)).filter((t: Json) => !(typeof t?.focus === "string" && g.has(t.focus) && (has(t, "say") ? ++words : ++tour)));
    check(d, i);
  }
  return { said: `Deleted ${said.join(", ")}${lines.length ? `; with ${lines.length === 1 ? "its arrow" : "their arrows"} ${some(lines)}` : ""}${words ? `; with ${s(words, "step")} of the tour and ${words === 1 ? "its caption" : "their captions"}` : ""}${tour ? `; ${s(tour, "step")} of the tour changed` : ""}.`, wrote: [] };
}

/** The code that a run of item `id` needs, in the order the board runs it: the cells of its language up to it. */
export function runOf(d: Json, a: Args): { id: string; mode: BoardMode; cells: string[] } {
  const f = find(d, a.id, a.page);
  if (!f.at || kindOf(f.at.n) !== "code") no(`[${f.id}] isn't code`);
  const order = codeOrder(cleanDoc(d)), i = order.findIndex((c) => c.page === f.page && c.item === f.id);
  if (i < 0) no(`[${f.id}] can't be run`);
  return { id: f.id, mode: order[i].mode, cells: order.slice(0, i + 1).filter((c) => c.mode === order[i].mode).map((c) => c.code) };
}

/** What is wrong with the math an agent wrote (`problems`: of a Markdown text), said as notebook_check says it of a
 *  notebook's; "" when nothing is. */
export function mathSaid(d: Json, a: Args, done: Done, problems: (md: string) => string[]): string {
  if (!done.id || typeof a.text !== "string" || !/[\\$]/.test(a.text)) return "";
  const p = pagesOf(d)[done.page ?? 0], text = p && [...items(p, 0)].find((x) => x.n.id === done.id)?.n.text;
  const bad = typeof text === "string" ? problems(text) : [];
  return bad.length ? ` Its math has a problem, correct it with whiteboard_change: ${bad.slice(0, 3).join("; ")}.` : "";
}

/** What a person would miss of a board: each item with all it has but its place, its looks and the output kept of it; each
 *  arrow; each title; each step of the tour, with its words. A change after which one isn't there any more took something away. */
export function contentsOf(d: Json): string[] {
  const { nodes: _n, edges: _e, pages: _p, steps: _s, images: _i, ...own } = d, out = [JSON.stringify(["board", own])];
  pagesOf(d).forEach((p, i) => {
    if (has(p, "title")) out.push(JSON.stringify(["page", p.title]));
    for (const { n } of items(p, i)) { const { x: _x, y: _y, w: _w, h: _h, color: _c, children: _k, preview: _v, ...its } = n; out.push(JSON.stringify(its)); }
    for (const { e } of arrows(p)) out.push(JSON.stringify(["arrow", e]));
    for (const t of Array.isArray(p.steps) ? p.steps : []) out.push(JSON.stringify(["step", t]));
  });
  return out;
}
