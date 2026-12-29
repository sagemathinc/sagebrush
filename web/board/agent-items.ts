// A whiteboard as an agent reads and changes it item by item (whiteboard_read and whiteboard_edit of the page's file
// tools, web/agents/om/file-tools.ts): each item one line of JSON with the box it is drawn in, a page or a search at a
// time; and a change of items by their ids, everything else in the document as it was. Pure: text in, text out. In the
// same file as the look at what was written (agent-check.ts).
import { cleanDoc, formatError, isBoard, ITEM_GAP, layout, pageView } from "./doc";
import { serialize } from "./lossless";
import { isObj } from "./check-text";
import { canon } from "./merge";
import { measure } from "./svg";
import { compact } from "../agents/om/read-format";

/** What the agent is told instead of an answer: its message says why. */
export class ItemsError extends Error {}
/** What an answer holds of the places of what was changed (characters). */
const PLACES_MAX = 2400;
/** The pairs lying on each other after which no more are looked for. */
const PAIRS_MAX = 1000;
type Box = { x: number; y: number; w: number; h: number };

/** A board's text read: `d`, in which a number JavaScript would write otherwise (9007199254740993, 1.0, 1e400) is a string
 *  with a mark, `val` what a value is, `back` JSON of it with those numbers as the file has them, `plain` the board as the
 *  page reads it. `more`: other text that goes into it, without the mark. */
type Read = { d: any; val(v: unknown): unknown; id(v: unknown): string; back(json: string): string; plain(): any };
function parse(file: string, more = ""): Read {
  // (a byte-order mark is no part of its JSON; an empty file on a machine is an empty board)
  const text = file.replace(/^\ufeff/, "");
  let d: any;
  try { d = text.trim() ? JSON.parse(text) : { format: "sagebrush-board", version: 1, title: "Untitled", nodes: [], edges: [] }; } catch { throw new ItemsError("its JSON doesn't parse: put it right with edit"); }
  const bad = formatError(d) ?? (isBoard(d) ? null : "not a board: a document needs nodes (or pages of them)");
  if (bad) throw new ItemsError(`${bad}: put it right with edit`);
  let k = 0, some = false;
  // (none that a text has, written with an escape either)
  const said = text.includes("\\u") ? JSON.stringify(d) : "";
  while (text.includes(`#n${k}:`) || said.includes(`#n${k}:`) || more.includes(`#n${k}:`)) k++;
  const mark = `#n${k}:`, own = new RegExp(`"${mark}([-+.\\deE]+)"`, "g");
  const marked = text.replace(/"[^"\\]*(?:\\.[^"\\]*)*"|-?\d[-+.\deE]*/g, (t) => (t[0] === '"' || JSON.stringify(Number(t)) === t ? t : ((some = true), `"${mark}${t}"`)));
  if (some) d = JSON.parse(marked);
  const val = (v: unknown) => (some && typeof v === "string" && v.startsWith(mark) ? Number(v.slice(mark.length)) : v), back = (json: string) => (some ? json.replace(own, "$1") : json);
  return { d, val, id: (v) => String(val(v)), back, plain: () => (some ? JSON.parse(back(JSON.stringify(d))) : d) };
}
/** Page `page` (from 1; none: the first), the object that holds its nodes and edges. */
function pageAt(d: any, page: unknown): { page: any; index: number; count: number } {
  // (no pages in its list: the board itself, as the page draws it)
  const pages = Array.isArray(d.pages) && d.pages.length ? d.pages : null, count = pages ? pages.length : 1, n = page === undefined || page === null ? 1 : page;
  if (!Number.isInteger(n) || (n as number) < 1 || (n as number) > count) throw new ItemsError(`page is a number from 1 to ${count}`);
  const index = (n as number) - 1;
  return { page: pages ? pages[index] : d, index, count };
}
/** A page's items in order, those in groups after their group: each with the list that holds it and its group's id. */
function items(page: any, id: Read["id"]): { node: any; list: any[]; group?: string }[] {
  const out: { node: any; list: any[]; group?: string }[] = [];
  const walk = (ns: unknown, group?: string) => { if (Array.isArray(ns)) for (const n of ns) if (isObj(n)) { out.push({ node: n, list: ns, ...(group !== undefined ? { group } : {}) }); if (n.kind === "group") walk(n.children, id(n.id)); } };
  walk(page.nodes);
  return out;
}
/** Where a page's items are drawn, by id (their heights as measured here: a formula's only about); none if it can't be told. */
function boxes(d: any, index: number): Map<string, Box> {
  const out = new Map<string, Box>();
  try { for (const i of layout(pageView(cleanDoc(d), index), measure, { deferRoutes: true }).items) if (!i.inert) out.set(i.id, { x: Math.round(i.x), y: Math.round(i.y), w: Math.round(i.w), h: Math.round(i.h) }); } catch { /* (no boxes) */ }
  return out;
}

/** A number as it's written (12.50, 1.25E1), in one form for each value, however large or exact; null for no number. */
function exact(s: string): string | null {
  const m = /^(-?)(\d+)(?:\.(\d+))?(?:e([-+]?\d+))?$/i.exec(s);
  if (!m) return null;
  const all = (m[2] + (m[3] ?? "")).replace(/^0+/, ""), digits = all.replace(/0+$/, "");
  return digits ? `${m[1]}${digits}e${BigInt(m[4] ?? 0) - BigInt((m[3] ?? "").length) + BigInt(all.length - digits.length)}` : "0";
}

/** An item's line: not what's in a group (lines of their own), a run's kept output or a drawing's points. */
const line = (n: any, group: string | undefined, box: Box | undefined) => {
  const { children, preview, points, ...own } = n;
  return `${JSON.stringify({ ...own, ...(group !== undefined ? { in: group } : {}) })}${box ? `  box ${box.x},${box.y} ${box.w}×${box.h}` : ""}`;
};

/** A page's items and edges, those with the words `find` (in any of their text; none: all), from the `offset`th line on,
 *  as many as `room` characters hold. */
export function readItems(text: string, a: { page?: unknown; find?: unknown; offset?: unknown }, room: number): string {
  const { d, val, id, back, plain } = parse(text), { page, index, count } = pageAt(d, a.page), box = boxes(plain(), index);
  const words = typeof a.find === "string" ? a.find.trim().toLowerCase() : "";
  // (searched as the text is, not as JSON escapes it; a number by its value, whichever way it's written)
  const number = exact(words);
  const has = (x: unknown): boolean => (typeof val(x) === "number" ? number !== null && exact(back(JSON.stringify(x))) === number : typeof x === "string" ? x.toLowerCase().includes(words) : Array.isArray(x) ? x.some(has) : isObj(x) ? Object.entries(x).some(([k, v]) => k !== "children" && k !== "preview" && k !== "points" && has(v)) : false);
  const all = items(page, id), edges = (Array.isArray(page.edges) ? page.edges : []).filter(isObj);
  const lines = [
    ...all.filter((i) => !words || has(i.node)).map((i) => back(line(i.node, i.group, box.get(id(i.node.id))))),
    ...edges.filter((e: any) => !words || has(e)).map((e: any) => back(`edge ${JSON.stringify(e)}`)),
  ];
  const head = `${JSON.stringify(id(page.title ?? d.title ?? "Untitled").slice(0, 200))}${count > 1 ? `, page ${index + 1} of ${count}` : ""}: ${all.length} item${all.length === 1 ? "" : "s"}, ${edges.length} edge${edges.length === 1 ? "" : "s"}${typeof d.mode === "string" ? `, code in ${d.mode}` : ""}${words ? `; ${lines.length} with those words` : ""}`;
  const from = Number.isSafeInteger(a.offset) && (a.offset as number) > 1 ? (a.offset as number) - 1 : 0;
  const out: string[] = [];
  let n = 0, i = from;
  for (; i < lines.length; i++) {
    // (a line longer than an answer: its start, said)
    const l = lines[i].length > room ? `${lines[i].slice(0, room - 120)} …[${lines[i].length - room + 120} more characters: read gives the whole file]` : lines[i];
    if (out.length && n + l.length + 1 > room) break;
    out.push(l); n += l.length + 1;
  }
  return `${head}\n${out.join("\n")}${i < lines.length ? `\n(${i - from} of ${lines.length} lines; go on with offset ${i + 1}${words ? "" : ", or find words"})` : ""}`;
}

export type Change = { page?: unknown; items?: unknown; remove?: unknown; edges?: unknown };
const list = (v: unknown, what: string): any[] => { if (v === undefined || v === null) return []; if (!Array.isArray(v)) throw new ItemsError(`${what} is a list`); return v; };
/** The change made to a board's text: `items` changed by id (a field null: taken out) or added, `remove`d by id, `edges`
 *  added, changed (the same from and to) or, with remove: true, taken out; where several go the same way, the one meant by
 *  its label (`was`, or the label given). The new text, and what was done. */
export function editItems(text: string, a: Change): { next: string; did: string } {
  const { d, val, id: idOf, back, plain } = parse(text, JSON.stringify(a)), { page, index } = pageAt(d, a.page), now = () => boxes(plain(), index), before = now(), inside = (g: any) => items({ nodes: g.children }, idOf);
  const give = list(a.items, "items"), out = list(a.remove, "remove").map(String), arrows = list(a.edges, "edges");
  if (!give.length && !out.length && !arrows.length) throw new ItemsError("give items, remove or edges");
  if (!Array.isArray(page.nodes)) page.nodes = [];
  // (an empty list of pages: the board itself is the page, and can't have both)
  if (page === d && Array.isArray(d.pages)) delete d.pages;
  const find = (id: string) => items(page, idOf).find((i) => idOf(i.node.id) === id), placed = (n: any) => typeof val(n?.x) === "number" && typeof val(n?.y) === "number";
  const here = (id: string) => { const f = find(id); if (!f) throw new ItemsError(`no item ${JSON.stringify(id)} on this page`); return f; };
  const said: string[] = [], touched: string[] = [], ids = new Set<string>(), under: [string, string][] = [];
  for (const id of out) {
    const f = here(id), gone = new Set([id, ...(f.node.kind === "group" ? inside(f.node).map((i) => idOf(i.node.id)) : [])]);
    f.list.splice(f.list.indexOf(f.node), 1);
    let cut = 0;
    if (Array.isArray(page.edges)) { const kept = page.edges.filter((e: any) => !(isObj(e) && (gone.has(idOf(e.from)) || gone.has(idOf(e.to))))); cut = page.edges.length - kept.length; page.edges = kept; }
    said.push(`removed ${id}${gone.size > 1 ? ` and the ${gone.size - 1} in it` : ""}${cut ? ` with ${cut} edge${cut === 1 ? "" : "s"}` : ""}`);
  }
  // (the lowest box, for an item given no place: below everything, at the left)
  // (laid out again only when something but new items with places on the page changed, or the board arranges any of its
  //  items itself, which a new one moves: a large board takes 50 ms)
  let known: Map<string, Box> | null = out.length ? null : new Map(before);
  const boxed = () => (known ??= now());
  for (const it of give) {
    if (!isObj(it) || (typeof it.id !== "string" && typeof it.id !== "number") || it.id === "") throw new ItemsError("each of items has an id: one that's there to change it, a new one to add it");
    const id = String(it.id), { in: group, below, ...fields } = it;
    if (ids.has(id)) throw new ItemsError(`items has ${JSON.stringify(id)} twice`);
    ids.add(id);
    const has = find(id);
    if (has) {
      if (group !== undefined && String(group) !== (has.group ?? "")) throw new ItemsError(`${JSON.stringify(id)} is there already${has.group !== undefined ? ` in ${JSON.stringify(has.group)}` : ""}: to move it into another group, remove it and add it there`);
      for (const [k, v] of Object.entries(fields)) { if (k === "id") continue; if (v === null) delete has.node[k]; else has.node[k] = v; }
      known = null;
      said.push(`changed ${id}`);
    } else {
      const node = Object.fromEntries(Object.entries({ ...fields, id: it.id }).filter(([, v]) => v !== null)) as any;
      let into: any[] = page.nodes, at = -1, own = true;
      if (group !== undefined && group !== null) {
        const g = here(String(group)).node;
        if (g.kind !== "group") throw new ItemsError(`${JSON.stringify(String(group))} isn't a group`);
        into = Array.isArray(g.children) ? g.children : (g.children = []); own = false;
      } else if (below !== undefined && below !== null) {
        const f = here(String(below));
        into = f.list; at = into.indexOf(f.node) + 1; own = f.group === undefined;
        // (in a group too, whose items' places are in it)
        const b = placed(f.node) && node.x === undefined && node.y === undefined ? boxed().get(String(below)) : undefined;
        if (b) { node.x = val(f.node.x); node.y = Math.round((val(f.node.y) as number) + b.h + ITEM_GAP); }
        if (b || (node.x === undefined && node.y === undefined)) under.push([id, String(below)]);
      }
      // (a page whose items have places: a new one never lands on them. One arranged by the board: left to it)
      if (own && node.x === undefined && node.y === undefined && into.some(placed)) {
        const bs = [...boxed().values()];
        if (bs.length) { node.x = Math.min(...bs.map((b) => b.x)); node.y = Math.max(...bs.map((b) => b.y + b.h)) + ITEM_GAP; }
      }
      if (at >= 0) into.splice(at, 0, node); else into.push(node);
      const alone = known && own && page.nodes.every(placed) ? boxes({ ...plain(), pages: undefined, nodes: [node], edges: [] }, 0) : null;
      if (alone?.size) for (const [k, b] of alone) known!.set(k, b); else known = null;
      said.push(`added ${id}`);
    }
    touched.push(id);
  }
  for (const e of arrows) {
    if (!isObj(e) || e.from == null || e.to == null) throw new ItemsError("each of edges has from and to, the ids of two items");
    const { remove, was, from: _f, to: _t, ...edge } = e;
    here(String(e.from)); here(String(e.to));
    if (!Array.isArray(page.edges)) page.edges = [];
    const way = `${e.from} → ${e.to}`, labelled = (l: unknown) => (l === undefined || l === null || l === "" ? "without a label" : JSON.stringify(idOf(l)));
    const same = page.edges.filter((x: any) => isObj(x) && idOf(x.from) === String(e.from) && idOf(x.to) === String(e.to));
    // (which one is meant: by the label it has. Of several the same in all, any)
    const by = was !== undefined ? was : remove === true || same.length > 1 ? edge.label : undefined;
    const meant = by === undefined ? same : same.filter((x: any) => labelled(x.label) === labelled(by));
    if (!meant.length && (remove === true || was !== undefined || same.length > 1)) throw new ItemsError(`no edge ${way}${by === undefined ? "" : ` ${labelled(by)}`}${same.length ? `: there ${same.length === 1 ? "is one" : `are ${same.length}`}, ${same.map((x: any) => labelled(x.label)).join(", ")} (was: the label of the one to change)` : ""}`);
    if (meant.some((x: any) => canon(x) !== canon(meant[0]))) throw new ItemsError(`${meant.length} edges go ${way}, ${meant.map((x: any) => labelled(x.label)).join(", ")}: ${by === undefined ? "say which with was, the label it has now" : "change one with edit"}`);
    const it = meant[0], name = same.length > 1 ? `${way} ${labelled(it.label)}` : way;
    if (remove === true) {
      page.edges.splice(page.edges.indexOf(it), 1);
      said.push(`removed the edge ${name}${meant.length > 1 ? ` (one of ${meant.length})` : ""}`);
    } else if (it) {
      for (const [k, v] of Object.entries(edge)) if (v === null) delete it[k]; else it[k] = v;
      said.push(`changed the edge ${name}`);
    } else { page.edges.push(Object.fromEntries(Object.entries({ from: e.from, to: e.to, ...edge }).filter(([, v]) => v !== null))); said.push(`added the edge ${way}`); }
  }
  // (where the items it touched are now, and which lie on each other that didn't: also what's in a group, or was moved by
  //  the change. A drawing or a sticker put on a note isn't said, nor a group and what's in it)
  const after = now(), all = items(page, idOf).filter((i) => i.node.kind !== "ink" && i.node.kind !== "sticker").map((i) => ({ id: idOf(i.node.id), group: i.group, frame: i.node.kind === "group" }));
  const up = new Map(all.map((i) => [i.id, i.group])), within = (id: string, g: string) => { for (let x = up.get(id); x !== undefined; x = up.get(x)) if (x === g) return true; return false; };
  const lies = (p: Box, q: Box) => p.x < q.x + q.w - 1 && q.x < p.x + p.w - 1 && p.y < q.y + q.h - 1 && q.y < p.y + p.h - 1;
  const as = (p: Box | undefined, q: Box | undefined) => !!p && !!q && p.x === q.x && p.y === q.y && p.w === q.w && p.h === q.h;
  const first = new Map(touched.map((id, i) => [id, i])), moved = all.filter((i) => after.has(i.id) && !as(before.get(i.id), after.get(i.id))).sort((x, y) => (first.get(x.id) ?? Infinity) - (first.get(y.id) ?? Infinity) || 0), done = new Set<string>();
  type Item = (typeof all)[number];
  const pairs: [Item, Item][] = [];
  for (const i of moved) {
    // (every item put on one place: some of the pairs are enough)
    if (pairs.length > PAIRS_MAX) break;
    const p = after.get(i.id)!, was = before.get(i.id);
    done.add(i.id);
    for (const o of all) {
      const q = after.get(o.id), qw = before.get(o.id);
      // (each pair once; one that overlapped before isn't this change's)
      if (!q || !lies(p, q) || done.has(o.id) || (was && qw && lies(was, qw)) || within(i.id, o.id) || within(o.id, i.id)) continue;
      pairs.push([i, o]);
    }
  }
  // (a group's frame on another: only where nothing in the two is said)
  const of = (x: string, y: string) => x === y || within(x, y), finer = (i: Item, o: Item) => pairs.some(([x, y]) => (x !== i || y !== o) && ((of(x.id, i.id) && of(y.id, o.id)) || (of(x.id, o.id) && of(y.id, i.id))));
  const over = pairs.filter(([i, o]) => !(i.frame || o.frame) || !finer(i, o)).map(([i, o]) => `${i.id} and ${o.id}`);
  const beside = under.filter(([id, on]) => { const p = after.get(id), q = after.get(on); return p && q && !(p.y >= q.y + q.h - 1 && p.x < q.x + q.w && q.x < p.x + p.w); });
  // (as many places as an answer holds beside the rest of it)
  const at: string[] = [];
  let room = PLACES_MAX, more = 0;
  for (const id of touched) { const b = after.get(id); if (!b) continue; const t = `${id} ${b.x},${b.y} ${b.w}×${b.h}`; if ((room -= t.length + 2) >= 0 && !more) at.push(t); else more++; }
  const some = (xs: string[], n: number, by: string) => xs.slice(0, n).join(by) + (xs.length > n ? `${by}and ${xs.length > PAIRS_MAX ? "many" : xs.length - n} more` : "");
  const did = `${some(said, 12, ", ")}.${at.length ? ` Drawn at: ${at.join("; ")}${more ? `; and ${more} more, which whiteboard_read gives` : ""}.` : ""}${beside.length ? `\nNot below, as the board places items without x and y itself: ${some(beside.map(([id, on]) => `${id} (below ${on})`), 6, "; ")}. Give both x and y.` : ""}${over.length ? `\nThese lie on each other: ${some(over, 6, "; ")}. Move one with its x and y.` : ""}`;
  // (the file's own form: compact stays compact, as this browser keeps it; else the form the page writes)
  const lead = text.startsWith("\ufeff") ? "\ufeff" : "", body = text.slice(lead.length).trimEnd(), end = body ? text.slice(lead.length + body.length) : "";
  const next = body && compact(body) === body ? JSON.stringify(d) : serialize(d).replace(/\n$/, "");
  return { next: lead + back(next) + end, did };
}
