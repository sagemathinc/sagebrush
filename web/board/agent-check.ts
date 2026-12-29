// What an agent is told of a board it just wrote (web/agents/om/file-tools.ts write and edit): why a text isn't a board
// the page can open (nothing is written then), and else what's wrong with it: `sagebrush board check`'s problems
// (check-text.ts) and formulas damaged on the way (a lost JSON escape, "\frac" become a form feed: nb-check.ts), each
// with the item it's in by id. Only what the change brought is told: what was wrong before it is counted, not listed.
// A file of its own in the page (/agents/board-check.js, web/build.ts), fetched when an agent first writes a board.
import { formatError, isBoard } from "./doc";
import { checkText, isObj } from "./check-text";
import { besideMath, markdownProblems, mathSpans } from "../agents/om/nb-check";
export { editItems, readItems } from "./agent-items";

type Katex = { renderToString(tex: string, o: Record<string, unknown>): string };
export type BoardLook = {
  /** why the page can't open it as a board; null: it can */
  refused: string | null;
  /** what to tell the agent, as sentences ("": nothing) */
  told: string;
};

/** The most problems listed in one answer, the rest counted; the most of one problem's text. */
const LISTED = 6, LONG = 300;

/** The fields shown as text with math, on an item, a page, an edge, a step or the document. */
const TEXTS = new Set(["title", "text", "detail", "intro", "label", "say", "low", "high"]);
/** Every such text of a board, with its path (a question's options and hints too: an option with no label shows its value,
 *  and a hint that isn't code is Markdown). */
function texts(d: any): { path: string; text: string }[] {
  const out: { path: string; text: string }[] = [];
  const walk = (x: any, path: string) => {
    if (Array.isArray(x)) x.forEach((y, i) => walk(y, `${path}[${i}]`));
    else if (isObj(x)) for (const [k, v] of Object.entries(x)) {
      const at = path ? `${path}.${k}` : k;
      if (typeof v === "string") { if (TEXTS.has(k)) out.push({ path: at, text: v }); }
      else if ((k === "options" || k === "hints") && Array.isArray(v)) v.forEach((o, i) => {
        if (typeof o === "string") out.push({ path: `${at}[${i}]`, text: o });
        else if (k === "options" && isObj(o)) { if (typeof o.label !== "string" && typeof o.value === "string") out.push({ path: `${at}[${i}].value`, text: o.value }); walk(o, `${at}[${i}]`); }
      });
      else if (k !== "images" && k !== "preview") walk(v, at);
    }
  };
  walk(d, "");
  return out;
}

/** What a path is in: its page's number (-1: none), and by name its item's id (null: none) or its arrow's ends (""). */
function whereAt(d: any, path: string): { page: number; item: string | null; edge: string } {
  let x = d, id: unknown, page = -1, edge = "";
  for (const m of path.matchAll(/\[(\d+)\]|([A-Za-z_$][\w$]*)/g)) {
    const list = Array.isArray(x);
    x = x?.[m[1] ?? m[2]];
    if (x === undefined) break;
    // (an item: in a list of nodes or children, never a page or an edge)
    if (!list || !isObj(x)) continue;
    const to = path.slice(0, m.index! + m[0].length);
    if (x.id != null && /(nodes|children)\[\d+\]$/.test(to)) id = x.id;
    else if (/^pages\[\d+\]$/.test(to)) page = Number(m[1]);
    else if (/edges\[\d+\]$/.test(to)) edge = JSON.stringify([x.from, x.to]);
  }
  return { page, item: id === undefined ? null : String(id), edge };
}
/** ` (item "c")`, for a path in one. */
const itemAt = (d: any, path: string): string => { const { item } = whereAt(d, path); return item === null ? "" : ` (item ${JSON.stringify(item.slice(0, 60))})`; };
/** A problem's name, the same before and after a change that leaves it: whose it is (its page, as `pages` names it, and
 *  its item, by id), the field and what's wrong, without the numbers of places, which move when an item is added before
 *  them. */
const keyOf = (d: any, path: string, message: string, pages: string[]): string => { const w = whereAt(d, path); return JSON.stringify([pages[w.page] ?? "", w.item, w.edge, path.replace(/\d+/g, ""), message.replace(/\(also [^()]*\)/g, (m) => m.replace(/\d+/g, ""))]); };
/** The names of a board's pages before and after a change (`was`: null, a new file): a page's id; one without is the page
 *  before that is the same all through (the one in its place first), else has its title, else its place; a page of its own when there's none. */
function pageNames(was: any, now: any): { was: string[]; now: string[] } {
  const list = (d: any): any[] => (Array.isArray(d?.pages) ? d.pages : []), a = list(was), b = list(now);
  const id = (p: any) => (isObj(p) && p.id != null ? `id ${p.id}` : null), A = a.map(id), B = b.map(id);
  const pair = (same: (p: any, i: number) => string | null) => {
    const left = new Map<string, number[]>();
    a.forEach((p, i) => { if (A[i] === null) { const k = same(p, i); if (k !== null) left.set(k, [...(left.get(k) ?? []), i]); } });
    b.forEach((p, i) => { if (B[i] === null) { const k = same(p, i), j = k === null ? undefined : left.get(k)?.shift(); if (j !== undefined) A[j] = B[i] = `page ${j}`; } });
  };
  pair((p, i) => i + JSON.stringify(p));
  pair((p) => JSON.stringify(p));
  pair((p) => (isObj(p) && typeof p.title === "string" ? p.title : null));
  pair((_p, i) => String(i));
  return { was: A.map((k, i) => k ?? `gone ${i}`), now: B.map((k, i) => k ?? `new ${i}`) };
}

/** JSON's "\n" where a command's "\\n…" was meant: a line break in a formula, then the rest of its name. */
const LOST_N = /\n(abla|eq|eg|otin|exists|mid|subseteq|u)(?![A-Za-z])/;
const lostN = (text: string): string | null => {
  // (a $$ alone on its line: the line break after it is its own)
  for (const { tex } of mathSpans(text)) { const n = LOST_N.exec(/^\n[\s\S]*\n[ \t]*$/.test(tex) ? tex.slice(1) : tex); if (n) return n[1]; }
  // (one that starts the formula, "$\nu$", is no math to the page: after a $ that doesn't end a word or an amount)
  if (/\$\n/.test(text)) for (const m of besideMath(text).matchAll(/(?<![\w$])\$(\n[^$\s][^$]*?)(?<!\s)\$/g)) { const n = LOST_N.exec(m[1]); if (n) return n[1]; }
  return null;
};

type Found = { path: string; message: string; line: string; warning: boolean };
function found(text: string, katex: Katex | null): { doc: any; refused: string | null; list: Found[] } {
  // (a round item with a formula: its size isn't known here, so whether its text is cut isn't said)
  const { problems, doc } = checkText(text, { cuts: (n) => ![n.title, n.text].some((t) => typeof t === "string" && mathSpans(t).length > 0) });
  // (no document: not JSON, or not an object)
  if (doc === null) return { doc, refused: problems[0]?.message ?? "not a board", list: [] };
  const refused = formatError(doc) ?? (isBoard(doc) ? null : "not a board: a document needs nodes (or pages of them)");
  if (refused) return { doc, refused, list: [] };
  const list: Found[] = problems.map((p) => ({ path: p.path, message: p.message, line: `${p.path || "the board"}${itemAt(doc, p.path)}: ${p.message}`, warning: p.level === "warning" }));
  for (const t of texts(doc)) {
    const of = markdownProblems(t.text, katex), n = lostN(t.text);
    if (n) of.push(`a line break in a formula before "${n}" (a lost \\n: \\n${n}?)`);
    for (const m of of) list.push({ path: t.path, message: m, line: `${t.path}${itemAt(doc, t.path)}: ${m}`, warning: false });
  }
  return { doc, refused: null, list };
}

/** A board's text looked at, against the text it replaces (null: a new file). */
export function lookAtBoard(text: string, was: string | null, katex: Katex | null): BoardLook {
  // (a byte order mark at its start is no part of the JSON: the page reads a file past it)
  text = text.replace(/^\ufeff/, ""); was = was === null ? null : was.replace(/^\ufeff/, "");
  const now = found(text, katex);
  if (now.refused) return { refused: now.refused, told: "" };
  const before = new Map<string, number>(), old0 = was === null ? null : found(was, katex), pages = pageNames(old0?.doc, now.doc);
  for (const f of old0?.list ?? []) { const k = keyOf(old0!.doc, f.path, f.message, pages.was); before.set(k, (before.get(k) ?? 0) + 1); }
  const fresh = now.list.filter((f) => { const k = keyOf(now.doc, f.path, f.message, pages.now), n = before.get(k) ?? 0; if (n) before.set(k, n - 1); return !n; });
  const old = now.list.length - fresh.length;
  const had = old ? ` (${old} problem${old === 1 ? " was" : "s were"} there before this change.)` : "";
  if (!fresh.length) return { refused: null, told: had };
  // (errors first)
  const lines = [...fresh.filter((f) => !f.warning), ...fresh.filter((f) => f.warning)].slice(0, LISTED).map((f) => `\n- ${f.line.length > LONG ? f.line.slice(0, LONG - 1) + "…" : f.line}`);
  const lost = fresh.some((f) => /a lost \\/.test(f.line)) ? "\nIn a board's JSON a formula's backslash is written twice: \"$\\\\frac{a}{b}$\"." : "";
  return { refused: null, told: `\nProblems in this board, to put right with edit:${lines.join("")}${fresh.length > LISTED ? `\n- and ${fresh.length - LISTED} more` : ""}${lost}${had ? "\n" + had.trim() : ""}` };
}
