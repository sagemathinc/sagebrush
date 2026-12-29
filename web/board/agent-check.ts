// What an agent is told of a board it just wrote, in the browser and on a host, by the file tools' write and edit and by
// the whiteboard tools (agents/om/whiteboard-tools.ts, host/src/tools/whiteboard-tools.ts): why a text isn't a board the
// page can open (nothing is written then), and else what's wrong with it: `sagebrush board check`'s problems
// (check-text.ts) and formulas damaged on the way (a lost JSON escape, "\frac" become a form feed: nb-check.ts), each
// with the item it's in by id. Of a step of the whiteboard tools, only what the step brought is told.
import { formatError, isBoard } from "./doc";
import { checkText, isObj } from "./check-text";
import { besideMath, LINES_MAX, markdownProblems, mathSpans, tooLong } from "../agents/om/nb-check";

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
/** A problem's name, the same before and after a step that leaves it: whose it is (its page and its item, by id), the field
 *  and what's wrong, without the numbers of places, which move when an item is added or deleted before them. */
const keyOf = (d: any, path: string, message: string): string => { const w = whereAt(d, path); return JSON.stringify([w.page, w.item, w.edge, path.replace(/\d+/g, ""), message.replace(/ \(did you mean .*\?\)$/, "").replace(/\(also [^()]*\)/g, (m) => m.replace(/\d+/g, ""))]); };

/** JSON's "\n" where a command's "\\n…" was meant: a line break in a formula, then the rest of its name. */
const LOST_N = /\n(abla|eq|eg|otin|exists|mid|subseteq|u)(?![A-Za-z])/;
const lostN = (text: string): string | null => {
  // (a $$ alone on its line: the line break after it is its own, and a u may start the formula; no formula starts with "abla")
  for (const { tex } of mathSpans(text)) { const n = LOST_N.exec(tex); if (n && !(n[1] === "u" && n.index === 0 && /\n[ \t]*$/.test(tex))) return n[1]; }
  // (one that starts the formula, "$\nu$", is no math to the page: after a $ that doesn't end a word or an amount)
  if (/\$\n/.test(text)) for (const m of besideMath(text).matchAll(/(?<![\w$])\$(\n[^$\s][^$]*?)(?<!\s)\$/g)) { const n = LOST_N.exec(m[1]); if (n) return n[1]; }
  return null;
};

/** `text`: what's wrong is in a text's own words (a formula's), not in the board's form. */
type Found = { path: string; message: string; line: string; warning: boolean; text?: true };
/** How much of round items' texts is read to say whether they are cut: the sum of their lengths' squares, one of 5,000
 *  characters or 250 of 300. */
const CUTS_MAX = 5000 ** 2;
const UNREAD = `than ${LINES_MAX.toLocaleString("en-US")} lines, so its formulas weren't checked.`;
/** `skip`: whether a text's formulas aren't looked at (one the change left as it was). */
function found(text: string, katex: Katex | null, skip?: (d: any, t: { path: string; text: string }) => boolean): { doc: any; refused: string | null; list: Found[]; unread: string[] } {
  // (a round item with a formula: its size isn't known here, so whether its text is cut isn't said)
  // (nor of long ones: some texts, "*a _b *a _b …", take Marked the square of their length, so what is looked at is counted so)
  let left = CUTS_MAX;
  const cuts = (n: any) => {
    // (one that is no text, a list say, is told as such; the board would join it and lay it out, however long)
    const own = [n.title, n.text].filter((t) => t !== undefined && t !== null);
    if (own.some((t) => typeof t !== "string")) return false;
    const size = own.join("\n").length ** 2;
    if (size > left) return false; // (it alone: the others are looked at as far as this goes)
    left -= size;
    return !own.some((t) => mathSpans(t).length > 0);
  };
  const { problems, doc } = checkText(text, { cuts });
  // (no document: not JSON, or not an object)
  if (doc === null) return { doc, refused: problems[0]?.message ?? "not a board", list: [], unread: [] };
  const refused = formatError(doc) ?? (isBoard(doc) ? null : "not a board: a document needs nodes (or pages of them)");
  if (refused) return { doc, refused, list: [], unread: [] };
  const list: Found[] = problems.map((p) => ({ path: p.path, message: p.message, line: `${p.path || "the board"}${itemAt(doc, p.path)}: ${p.message}`, warning: p.level === "warning" }));
  const unread: string[] = [];
  for (const t of texts(doc)) {
    if (skip?.(doc, t)) continue;
    const over = tooLong(t.text), of = markdownProblems(t.text, katex), n = over ? null : lostN(t.text);
    if (over) unread.push(t.path);
    if (n) of.push(`a line break in a formula before "${n}" (a lost \\n: \\n${n}?)`);
    for (const m of of) list.push({ path: t.path, message: m, line: `${t.path}${itemAt(doc, t.path)}: ${m}`, warning: false, text: true });
  }
  return { doc, refused: null, list, unread };
}

/** That the formulas of a text or more weren't checked, the first by name ("": all were). */
const unreadSaid = (l: string[], name: (path: string) => string) => (l.length ? `\n${name(l[0]!)} has more ${UNREAD}${l.length > 1 ? ` So have ${l.length - 1} more.` : ""}` : "");
/** Problems as an answer lists them, the errors first. */
function listed(l: Found[], line: (f: Found) => string): string {
  const lines = [...l.filter((f) => !f.warning), ...l.filter((f) => f.warning)].slice(0, LISTED).map(line).map((x) => `\n- ${x.length > LONG ? x.slice(0, LONG - 1) + "…" : x}`);
  return lines.join("") + (l.length > LISTED ? `\n- and ${l.length - LISTED} more` : "");
}
/** A board's whole text looked at, as write and edit have it (a new board, or one that didn't open put right). */
export function lookAtBoard(text: string, katex: Katex | null): BoardLook {
  // (a byte order mark at its start is no part of the JSON: the page reads a file past it)
  const { doc, refused, list, unread } = found(text.replace(/^\ufeff/, ""), katex), also = unreadSaid(unread, (p) => `${p}${itemAt(doc, p)}`);
  if (refused || !list.length) return { refused, told: refused ? "" : also };
  const lost = list.some((f) => /a lost \\/.test(f.line)) ? "\nIn a board's JSON a formula's backslash is written twice: \"$\\\\frac{a}{b}$\"." : "";
  return { refused: null, told: `\nProblems in this board, to put right:${listed(list, (f) => f.line)}${lost}${also}` };
}

/** What a whiteboard tool's step brought that's wrong, named as whiteboard_read names items ("": nothing). `text` and `was`:
 *  the board's JSON after the step and before it. `own`: the items and arrows whose text the agent just gave: what is
 *  wrong in their words is always said, also when it was there before. The formulas of the other items aren't typeset again. */
export function lookAtStep(text: string, was: string, katex: Katex | null, own: { page: number; id: string }[] = []): string {
  type W = ReturnType<typeof whereAt>;
  const ends = (w: W) => (w.edge ? (JSON.parse(w.edge) as unknown[]).join("->") : "");
  const mine = new Set(own.flatMap(({ page, id }) => [JSON.stringify([page, id]), JSON.stringify([page, id.replace(/#\d+$/, "")])]));
  const isOwn = (w: W) => mine.has(JSON.stringify([Math.max(w.page, 0), w.item ?? ends(w)]));
  const keyed = (d: any, t: { path: string; text: string }) => { const w = whereAt(d, t.path); return { w, k: JSON.stringify([w.page, w.item, w.edge, t.path.replace(/\d+/g, ""), t.text]) }; };
  const list = (s: string) => { let d: any; try { d = JSON.parse(s); } catch { return new Set<string>(); } return new Set(texts(d).map((t) => keyed(d, t).k)); };
  const before = list(was), after = list(text), same = (d: any, t: { path: string; text: string }) => { const { w, k } = keyed(d, t); return !isOwn(w) && before.has(k) && after.has(k); };
  const now = found(text, katex, same), old = found(was, katex, same);
  if (now.refused) return "";
  const had = new Map<string, number>();
  for (const f of old.list) { const k = keyOf(old.doc, f.path, f.message); had.set(k, (had.get(k) ?? 0) + 1); }
  const fresh = now.list.filter((f) => { const k = keyOf(now.doc, f.path, f.message), n = had.get(k) ?? 0; if (n) had.set(k, n - 1); return !n || (f.text === true && isOwn(whereAt(now.doc, f.path))); });
  const many = Array.isArray(now.doc.pages) && now.doc.pages.length > 1;
  const at = (path: string) => {
    const w = whereAt(now.doc, path), field = /([A-Za-z_$][\w$]*)(?:\[\d+\])*$/.exec(path)?.[1] ?? "";
    const it = w.item !== null ? `[${w.item}]` : w.edge ? `[${ends(w)}]` : w.page >= 0 ? "" : "the whiteboard", on = many && w.page >= 0 ? `page ${w.page + 1}` : "";
    return `${[it, on].filter(Boolean).join(" on ")}${field && !/^(nodes|children|edges|pages)$/.test(field) ? `, ${field}` : ""}`;
  };
  return (fresh.length ? `\nProblems now, to put right:${listed(fresh, (f) => `${at(f.path)}: ${f.message}`)}` : "") + unreadSaid(now.unread, at);
}
