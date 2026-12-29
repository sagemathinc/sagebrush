// What an agent is told of a board it just wrote (web/agents/om/file-tools.ts write and edit): why a text isn't a board
// the page can open (nothing is written then), and else what's wrong with it: `sagebrush board check`'s problems
// (check-text.ts) and formulas damaged on the way (a lost JSON escape, "\frac" become a form feed: nb-check.ts), each
// with the item it's in by id. Only what the change brought is told: what was wrong before it is counted, not listed.
// A file of its own in the page (/agents/board-check.js, web/build.ts), fetched when an agent first writes a board.
import { formatError, isBoard } from "./doc";
import { checkText, isObj } from "./check-text";
import { markdownProblems } from "../agents/om/nb-check";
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

/** What a path is in, by name: its page's id, and its item's id or its arrow's ends ("" for each it isn't in). */
function whereAt(d: any, path: string): { page: string; item: string | null; edge: string } {
  let x = d, id: unknown, page = "", edge = "";
  for (const m of path.matchAll(/\[(\d+)\]|([A-Za-z_$][\w$]*)/g)) {
    const list = Array.isArray(x);
    x = x?.[m[1] ?? m[2]];
    if (x === undefined) break;
    // (an item: in a list of nodes or children, never a page or an edge)
    if (!list || !isObj(x)) continue;
    const to = path.slice(0, m.index! + m[0].length);
    if (x.id != null && /(nodes|children)\[\d+\]$/.test(to)) id = x.id;
    else if (x.id != null && /^pages\[\d+\]$/.test(to)) page = String(x.id);
    else if (/edges\[\d+\]$/.test(to)) edge = JSON.stringify([x.from, x.to]);
  }
  return { page, item: id === undefined ? null : String(id), edge };
}
/** ` (item "c")`, for a path in one. */
const itemAt = (d: any, path: string): string => { const { item } = whereAt(d, path); return item === null ? "" : ` (item ${JSON.stringify(item.slice(0, 60))})`; };
/** A problem's name, the same before and after a change that leaves it: whose it is (its item, by id), the field and what's
 *  wrong, without the numbers of places, which move when an item is added before them. */
const keyOf = (d: any, path: string, message: string): string => { const w = whereAt(d, path); return JSON.stringify([w.page, w.item, w.edge, path.replace(/\d+/g, ""), message]); };

/** JSON's "\n" where a command's "\\n…" was meant: a line break in a formula, then the rest of its name. */
const LOST_N = /\n(abla|eq|eg|otin|exists|mid|subseteq|u)(?![A-Za-z])/;
// (one that starts the formula, "$\nu$", too: after a $ that doesn't end a word or an amount)
const lostN = (text: string) => { for (const m of text.matchAll(/\$\$([\s\S]+?)\$\$|\$(?!\s)([^$]+?)(?<!\s)\$|(?<![\w$])\$(\n[^$\s][^$]*?)(?<!\s)\$/g)) { const n = LOST_N.exec(m[1] ?? m[2] ?? m[3]); if (n) return n[1]; } return null; };

type Found = { key: string; line: string; warning: boolean };
function found(text: string, katex: Katex | null): { doc: any; refused: string | null; list: Found[] } {
  // (a round item with a formula: its size isn't known here, so whether its text is cut isn't said)
  const { problems, doc } = checkText(text, { cuts: (n) => ![n.title, n.text].some((t) => typeof t === "string" && /\$[^$]+\$|\\[([]/.test(t)) });
  // (no document: not JSON, or not an object)
  if (doc === null) return { doc, refused: problems[0]?.message ?? "not a board", list: [] };
  const refused = formatError(doc) ?? (isBoard(doc) ? null : "not a board: a document needs nodes (or pages of them)");
  if (refused) return { doc, refused, list: [] };
  // (the key without the numbers of places, which move when an item is added before them)
  const list: Found[] = problems.map((p) => ({ key: keyOf(doc, p.path, p.message), line: `${p.path || "the board"}${itemAt(doc, p.path)}: ${p.message}`, warning: p.level === "warning" }));
  for (const t of texts(doc)) {
    const of = markdownProblems(t.text, katex), n = lostN(t.text);
    if (n) of.push(`a line break in a formula before "${n}" (a lost \\n: \\n${n}?)`);
    for (const m of of) list.push({ key: keyOf(doc, t.path, m), line: `${t.path}${itemAt(doc, t.path)}: ${m}`, warning: false });
  }
  return { doc, refused: null, list };
}

/** A board's text looked at, against the text it replaces (null: a new file). */
export function lookAtBoard(text: string, was: string | null, katex: Katex | null): BoardLook {
  // (a byte order mark at its start is no part of the JSON: the page reads a file past it)
  text = text.replace(/^\ufeff/, ""); was = was === null ? null : was.replace(/^\ufeff/, "");
  const now = found(text, katex);
  if (now.refused) return { refused: now.refused, told: "" };
  const before = new Map<string, number>();
  if (was !== null) for (const f of found(was, katex).list) before.set(f.key, (before.get(f.key) ?? 0) + 1);
  const fresh = now.list.filter((f) => { const n = before.get(f.key) ?? 0; if (n) before.set(f.key, n - 1); return !n; });
  const old = now.list.length - fresh.length;
  const had = old ? ` (${old} problem${old === 1 ? " was" : "s were"} there before this change.)` : "";
  if (!fresh.length) return { refused: null, told: had };
  // (errors first)
  const lines = [...fresh.filter((f) => !f.warning), ...fresh.filter((f) => f.warning)].slice(0, LISTED).map((f) => `\n- ${f.line.length > LONG ? f.line.slice(0, LONG - 1) + "…" : f.line}`);
  const lost = fresh.some((f) => /a lost \\/.test(f.line)) ? "\nIn a board's JSON a formula's backslash is written twice: \"$\\\\frac{a}{b}$\"." : "";
  return { refused: null, told: `\nProblems in this board, to put right with edit:${lines.join("")}${fresh.length > LISTED ? `\n- and ${fresh.length - LISTED} more` : ""}${lost}${had ? "\n" + had.trim() : ""}` };
}
