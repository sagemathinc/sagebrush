// A whiteboard as an agent reads and changes it item by item (whiteboard_read and whiteboard_edit of the page's file
// tools, web/agents/om/file-tools.ts): each item one line of JSON with the box it is drawn in, a page or a search at a
// time; and a change of items by their ids, everything else in the document as it was. Pure: text in, text out. In the
// same file as the look at what was written (agent-check.ts).
import { cleanDoc, formatError, isBoard, ITEM_GAP, layout, pageView } from "./doc";
import { serialize } from "./lossless";
import { isObj } from "./check-text";
import { measure } from "./svg";
import { compact } from "../agents/om/read-format";

/** What the agent is told instead of an answer: its message says why. */
export class ItemsError extends Error {}
type Box = { x: number; y: number; w: number; h: number };

function parse(text: string): any {
  // (an empty file on a machine is an empty board)
  if (!text.trim()) return { format: "sagebrush-board", version: 1, title: "Untitled", nodes: [], edges: [] };
  let d: any;
  try { d = JSON.parse(text); } catch { throw new ItemsError("its JSON doesn't parse: put it right with edit"); }
  const bad = formatError(d) ?? (isBoard(d) ? null : "not a board: a document needs nodes (or pages of them)");
  if (bad) throw new ItemsError(`${bad}: put it right with edit`);
  return d;
}
/** Page `page` (from 1; none: the first), the object that holds its nodes and edges. */
function pageAt(d: any, page: unknown): { page: any; index: number; count: number } {
  const count = Array.isArray(d.pages) ? d.pages.length : 1, n = page === undefined || page === null ? 1 : page;
  if (!Number.isInteger(n) || (n as number) < 1 || (n as number) > Math.max(1, count)) throw new ItemsError(`page is a number from 1 to ${count}`);
  const index = (n as number) - 1;
  return { page: Array.isArray(d.pages) ? d.pages[index] ?? {} : d, index, count };
}
/** A page's items in order, those in groups after their group: each with the list that holds it and its group's id. */
function items(page: any): { node: any; list: any[]; group?: string }[] {
  const out: { node: any; list: any[]; group?: string }[] = [];
  const walk = (ns: unknown, group?: string) => { if (Array.isArray(ns)) for (const n of ns) if (isObj(n)) { out.push({ node: n, list: ns, ...(group !== undefined ? { group } : {}) }); if (n.kind === "group") walk(n.children, String(n.id)); } };
  walk(page.nodes);
  return out;
}
/** Where a page's items are drawn, by id (their heights as measured here: a formula's only about); none if it can't be told. */
function boxes(d: any, index: number): Map<string, Box> {
  const out = new Map<string, Box>();
  try { for (const i of layout(pageView(cleanDoc(d), index), measure, { deferRoutes: true }).items) if (!i.inert) out.set(i.id, { x: Math.round(i.x), y: Math.round(i.y), w: Math.round(i.w), h: Math.round(i.h) }); } catch { /* (no boxes) */ }
  return out;
}

/** An item's line: not what's in a group (lines of their own), a run's kept output or a drawing's points. */
const line = (n: any, group: string | undefined, box: Box | undefined) => {
  const { children, preview, points, ...own } = n;
  return `${JSON.stringify({ ...own, ...(group !== undefined ? { in: group } : {}) })}${box ? `  box ${box.x},${box.y} ${box.w}×${box.h}` : ""}`;
};

/** A page's items and edges, those with the words `find` (in any of their text; none: all), from the `offset`th line on,
 *  as many as `room` characters hold. */
export function readItems(text: string, a: { page?: unknown; find?: unknown; offset?: unknown }, room: number): string {
  const d = parse(text), { page, index, count } = pageAt(d, a.page), box = boxes(d, index);
  const words = typeof a.find === "string" ? a.find.trim().toLowerCase() : "";
  // (searched as the text is, not as JSON escapes it)
  const has = (x: unknown): boolean => (typeof x === "string" ? x.toLowerCase().includes(words) : typeof x === "number" ? String(x) === words : Array.isArray(x) ? x.some(has) : isObj(x) ? Object.entries(x).some(([k, v]) => k !== "children" && k !== "preview" && k !== "points" && has(v)) : false);
  const all = items(page), edges = (Array.isArray(page.edges) ? page.edges : []).filter(isObj);
  const lines = [
    ...all.filter((i) => !words || has(i.node)).map((i) => line(i.node, i.group, box.get(String(i.node.id)))),
    ...edges.filter((e: any) => !words || has(e)).map((e: any) => `edge ${JSON.stringify(e)}`),
  ];
  const head = `${JSON.stringify(String(page.title ?? d.title ?? "Untitled").slice(0, 200))}${count > 1 ? `, page ${index + 1} of ${count}` : ""}: ${all.length} item${all.length === 1 ? "" : "s"}, ${edges.length} edge${edges.length === 1 ? "" : "s"}${typeof d.mode === "string" ? `, code in ${d.mode}` : ""}${words ? `; ${lines.length} with those words` : ""}`;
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
 *  added, changed (the same from and to) or, with remove: true, taken out. The new text, and what was done. */
export function editItems(text: string, a: Change): { next: string; did: string } {
  const d = parse(text), { page, index } = pageAt(d, a.page), before = boxes(d, index);
  const give = list(a.items, "items"), out = list(a.remove, "remove").map(String), arrows = list(a.edges, "edges");
  if (!give.length && !out.length && !arrows.length) throw new ItemsError("give items, remove or edges");
  if (!Array.isArray(page.nodes)) page.nodes = [];
  const find = (id: string) => items(page).find((i) => String(i.node.id) === id);
  const here = (id: string) => { const f = find(id); if (!f) throw new ItemsError(`no item ${JSON.stringify(id)} on this page`); return f; };
  const said: string[] = [], touched: string[] = [], ids = new Set<string>();
  for (const id of out) {
    const f = here(id), gone = new Set([id, ...(f.node.kind === "group" ? items({ nodes: f.node.children }).map((i) => String(i.node.id)) : [])]);
    f.list.splice(f.list.indexOf(f.node), 1);
    let cut = 0;
    if (Array.isArray(page.edges)) { const kept = page.edges.filter((e: any) => !(isObj(e) && (gone.has(String(e.from)) || gone.has(String(e.to))))); cut = page.edges.length - kept.length; page.edges = kept; }
    said.push(`removed ${id}${gone.size > 1 ? ` and the ${gone.size - 1} in it` : ""}${cut ? ` with ${cut} edge${cut === 1 ? "" : "s"}` : ""}`);
  }
  // (the lowest box, for an item given no place: below everything, at the left)
  const boxed = () => { const b = boxes(d, index); return [...b.values()]; };
  for (const it of give) {
    if (!isObj(it) || (typeof it.id !== "string" && typeof it.id !== "number") || it.id === "") throw new ItemsError("each of items has an id: one that's there to change it, a new one to add it");
    const id = String(it.id), { in: group, below, ...fields } = it;
    if (ids.has(id)) throw new ItemsError(`items has ${JSON.stringify(id)} twice`);
    ids.add(id);
    const had = find(id);
    if (had) {
      if (group !== undefined && String(group) !== (had.group ?? "")) throw new ItemsError(`${JSON.stringify(id)} is there already${had.group !== undefined ? ` in ${JSON.stringify(had.group)}` : ""}: to move it into another group, remove it and add it there`);
      for (const [k, v] of Object.entries(fields)) { if (k === "id") continue; if (v === null) delete had.node[k]; else had.node[k] = v; }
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
        const b = own && node.x === undefined && node.y === undefined ? boxes(d, index).get(String(below)) : undefined;
        if (b && typeof f.node.x === "number" && typeof f.node.y === "number") { node.x = b.x; node.y = b.y + b.h + ITEM_GAP; }
      }
      // (a page whose items have places: a new one never lands on them. One arranged by the board: left to it)
      if (own && node.x === undefined && node.y === undefined && into.some((n: any) => typeof n?.x === "number" && typeof n?.y === "number")) {
        const bs = boxed();
        if (bs.length) { node.x = Math.min(...bs.map((b) => b.x)); node.y = Math.max(...bs.map((b) => b.y + b.h)) + ITEM_GAP; }
      }
      if (at >= 0) into.splice(at, 0, node); else into.push(node);
      said.push(`added ${id}`);
    }
    touched.push(id);
  }
  for (const e of arrows) {
    if (!isObj(e) || e.from == null || e.to == null) throw new ItemsError("each of edges has from and to, the ids of two items");
    const { remove, ...edge } = e;
    here(String(e.from)); here(String(e.to));
    if (!Array.isArray(page.edges)) page.edges = [];
    const same = page.edges.filter((x: any) => isObj(x) && String(x.from) === String(e.from) && String(x.to) === String(e.to));
    const name = `${e.from} → ${e.to}`;
    if (remove === true) {
      if (!same.length) throw new ItemsError(`no edge ${name}`);
      page.edges = page.edges.filter((x: any) => !same.includes(x));
      said.push(`removed the edge ${name}`);
    } else if (same.length === 1) {
      for (const [k, v] of Object.entries(edge)) if (v === null) delete same[0][k]; else same[0][k] = v;
      said.push(`changed the edge ${name}`);
    } else { page.edges.push(Object.fromEntries(Object.entries(edge).filter(([, v]) => v !== null))); said.push(`added the edge ${name}`); }
  }
  // (where the items it touched are now, and which others they lie on: a group and what's in it, a drawing or a sticker
  //  put on a note, aren't said)
  const after = boxes(d, index), solid = items(page).filter((i) => i.node.kind === undefined || i.node.kind === "note" || i.node.kind === "ask"), over: string[] = [];
  const lies = (p: Box, q: Box) => p.x < q.x + q.w - 1 && q.x < p.x + p.w - 1 && p.y < q.y + q.h - 1 && q.y < p.y + p.h - 1;
  for (const id of touched) {
    const p = after.get(id), was = before.get(id);
    if (!p || !solid.some((i) => String(i.node.id) === id)) continue;
    for (const o of solid) {
      const oid = String(o.node.id), q = after.get(oid), qw = before.get(oid);
      // (each pair once; one that overlapped before isn't this change's)
      if (oid === id || !q || !lies(p, q) || (touched.includes(oid) && touched.indexOf(oid) < touched.indexOf(id)) || (was && qw && lies(was, qw))) continue;
      over.push(`${id} and ${oid}`);
    }
  }
  const at = touched.slice(0, 12).flatMap((id) => { const b = after.get(id); return b ? [`${id} ${b.x},${b.y} ${b.w}×${b.h}`] : []; });
  const some = (xs: string[], n: number, by: string) => xs.slice(0, n).join(by) + (xs.length > n ? `${by}and ${xs.length - n} more` : "");
  const did = `${some(said, 12, ", ")}.${at.length ? ` Drawn at: ${at.join("; ")}.` : ""}${over.length ? `\nThese lie on each other: ${some(over, 6, "; ")}. Move one with its x and y.` : ""}`;
  // (the file's own form: compact stays compact, as this browser keeps it; else the form the page writes)
  const end = /\n$/.test(text) ? "\n" : "", body = text.replace(/\n$/, "");
  const next = body && compact(body) === body ? JSON.stringify(d) : serialize(d).replace(/\n$/, "");
  return { next: next + end, did };
}
