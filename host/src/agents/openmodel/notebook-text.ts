// Ported from the Agents page's notebook text form (the same rules, so a notebook reads alike on a host and in a tab).
// A notebook (.ipynb) as an agent reads and writes it: plain text, never its JSON (William, Dec 20: an agent wrote a
// notebook's JSON through write, and its Markdown's LaTeX came out as "fracN_pp", "\n" and a form feed: LaTeX in a
// Markdown string in the notebook's JSON in the tool call's JSON is two levels of escaping, which models get wrong).
//
// The text is Jupytext's MyST Markdown (its body; the front matter left out): Markdown cells are plain Markdown, a code
// cell is a ```{code-cell} <language> fence (a longer fence when its code has one of three backticks), a raw cell a
// ```{raw-cell} fence, and a line "+++" starts a Markdown cell (one after another cell). A fence inside Markdown
// (```python) is Markdown, never a cell: only {code-cell} and {raw-cell} fences are cells (web/notebook/myst.js reads
// it, as "Open as a notebook" does a MyST file). A code cell's outputs from its last run follow it, summarized, in an
// HTML comment that is read only: written back, it's dropped, never a cell.
//
// Written back (notebookFromText), the cells are matched to the file's as it is, in order: a cell with the same kind
// and text keeps its id, metadata and (a code cell) its outputs; a changed one between two kept ones keeps its id and
// metadata (its outputs dropped: its code changed); the rest are new. The notebook's own metadata (its kernel) stays.
// (the page's own notebook formats, shared: web/notebook/ipynb.js and myst.js, plain JavaScript with no DOM)
// @ts-ignore (plain JavaScript)
import { fromFile, toIpynb, cellId } from "../../../../web/notebook/ipynb.js";
// @ts-ignore (plain JavaScript)
import { fromMyst } from "../../../../web/notebook/myst.js";

const FRONT = "---\njupytext:\n  text_representation:\n    format_name: myst\n---\n";
const HEAD = "<!-- sagebrush-notebook";
const OUT = "<!-- sagebrush-output";
/** The first line of a notebook's text: what it is, and how it's written back. */
export const headLine = (name: string, lang: string) => `${HEAD} ${name}: Markdown cells are plain Markdown; a code cell is a \`\`\`{code-cell} ${lang} fence; "+++" starts a Markdown cell. Write and edit it in this form, never as .ipynb JSON. The sagebrush-output comments are the last run's outputs, read only. -->`;
const OUT_MAX = 1500;

type Cell = { id: string; type?: "markdown" | "raw"; code: string; outputs?: any[]; n?: number | null; ms?: number; metadata?: any; attachments?: any };
type Doc = { name: string; mode: string; cells: Cell[]; metadata?: any; nbformat_minor?: number };

const LANG: Record<string, string> = { python: "python", sage: "sage", magma: "magma", matlab: "matlab", r: "r", cpython: "python", gnur: "r" };
/** Whether a notebook's text (as written) is its JSON, not the plain form. */
export const looksLikeJson = (text: string) => /^\s*\{/.test(text);

const fenceFor = (code: string) => { let n = 3; for (const m of code.matchAll(/^ {0,3}(`{3,}|~{3,})/gm)) n = Math.max(n, m[1].length + 1); return "`".repeat(n); };
const textOf = (t: unknown) => (Array.isArray(t) ? t.join("") : typeof t === "string" ? t : "");
/** A code cell's outputs, summarized: text as it is (cut), an error's name and message, other kinds by their type. */
function outputsText(outputs: any[]): string {
  const parts: string[] = [];
  for (const o of outputs ?? []) {
    if (o?.output_type === "stream") parts.push(textOf(o.text));
    else if (o?.output_type === "error") parts.push(`${o.ename ?? "Error"}: ${o.evalue ?? ""}`);
    else if (o?.data && typeof o.data === "object") {
      const d = o.data;
      if (d["text/plain"] !== undefined) parts.push(textOf(d["text/plain"]));
      else parts.push(`[${Object.keys(d).filter((k) => k !== "text/plain").join(", ") || "output"}]`);
      for (const k of Object.keys(d)) if (/^image\//.test(k) && d["text/plain"] !== undefined) parts.push(`[${k}]`);
    }
  }
  let t = parts.join(parts.some((p) => !p.endsWith("\n")) ? "\n" : "").replace(/\n+$/, "");
  if (t.length > OUT_MAX) t = t.slice(0, OUT_MAX) + `\n… (${t.length - OUT_MAX} more characters)`;
  // (never its own end: the comment closes only where it's meant to)
  return t.replace(/-->/g, "-- >").replace(/<!--/g, "< !--");
}

/** A notebook's .ipynb text as the plain text an agent reads (null: not a notebook this can read). */
export function notebookText(name: string, ipynb: string): string | null {
  let doc: Doc;
  try { doc = fromFile(name, ipynb) as Doc; } catch { return null; }
  const lang = LANG[doc.mode] ?? "python";
  const out: string[] = [headLine(name, lang), ""];
  doc.cells.forEach((c, i) => {
    if (c.type === "markdown") { if (i > 0) out.push("+++", ""); out.push(c.code, ""); return; }
    const f = fenceFor(c.code);
    out.push(`${f}{${c.type === "raw" ? "raw-cell" : "code-cell"}}${c.type === "raw" ? "" : " " + lang}`, ...(c.code ? [c.code] : []), f, "");
    if (c.type !== "raw" && c.outputs?.length) { const t = outputsText(c.outputs); if (t) out.push(`${OUT} (read only):`, t, "-->", ""); }
  });
  return out.join("\n").replace(/\n+$/, "\n");
}

/** A cell as compared: its kind and its text, line ends as \n and without the blank lines before and after it (which
 *  the text form doesn't keep). */
const cellKey = (c: Cell) => `${c.type ?? "code"}\u0000${c.code.replace(/\r\n?/g, "\n").replace(/^\n+|\n+$/g, "")}`;

/** Whether a notebook's text form gives back exactly its cells (their kinds and texts). Some notebooks don't: a
 *  Markdown cell with an unclosed code fence, or a line "+++" in one, would merge or split cells; those are never
 *  edited in the text form (the tools fall back to their JSON). */
export function roundTrips(name: string, ipynb: string, text: string): boolean {
  let doc: Doc;
  try { doc = fromFile(name, ipynb) as Doc; } catch { return false; }
  let back: Cell[];
  try { back = cellsOfText(name, text); } catch { return false; }
  if (back.length !== doc.cells.length) return false;
  return back.every((c, i) => cellKey(c) === cellKey(doc.cells[i]));
}

/** Whether an edit of a notebook's text form (`text`, one that round-trips; its [at, end) replaced, giving `next`)
 *  keeps every cell it doesn't touch: the cells wholly before the lines it changes, and those wholly after, the same
 *  (kind and text) in `next`; how many of each, or null when it doesn't. A cell is counted by reading the text up to a line's start, so the cells around the
 *  edit's lines count as touched. */
export function editKeepsCells(name: string, text: string, at: number, end: number, next: string): { before: number; after: number } | null {
  let was: Cell[], now: Cell[], upTo: number, through: number;
  try {
    was = cellsOfText(name, text); now = cellsOfText(name, next);
    const from = text.lastIndexOf("\n", at - 1) + 1, nl = text.indexOf("\n", Math.max(at, end - 1)), to = nl < 0 ? text.length : nl + 1;
    upTo = Math.max(0, cellsOfText(name, text.slice(0, from)).length - 1);
    through = to >= text.length ? was.length : cellsOfText(name, text.slice(0, to)).length;
  } catch { return null; }
  const after = Math.max(0, was.length - through);
  if (now.length < upTo + after) return null;
  for (let i = 0; i < upTo; i++) if (cellKey(now[i]) !== cellKey(was[i])) return null;
  for (let i = 1; i <= after; i++) if (cellKey(now[now.length - i]) !== cellKey(was[was.length - i])) return null;
  return { before: upTo, after };
}

/** Where the text form is read only: its head line, and each outputs' comment (offsets into `text`). */
export function readOnlyRanges(text: string): [number, number][] {
  const out: [number, number][] = [];
  let at = 0, open = -1;
  for (const line of text.split("\n")) {
    const end = at + line.length;
    if (open < 0 && line.startsWith(HEAD) && line.trimEnd().endsWith("-->")) out.push([at, end]);
    else if (open < 0 && line.startsWith(OUT)) open = at;
    else if (open >= 0 && line.trim() === "-->") { out.push([open, end]); open = -1; }
    at = end + 1;
  }
  if (open >= 0) out.push([open, text.length]);
  return out;
}

/** The plain text without what's read only (its head line, the outputs' comments). */
function stripReadOnly(text: string): string {
  const lines = text.replace(/\r\n?/g, "\n").split("\n"), keep: string[] = [];
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i];
    if (l.startsWith(HEAD) && l.trimEnd().endsWith("-->")) continue;
    if (l.startsWith(OUT)) { let j = i + 1; while (j < lines.length && lines[j].trim() !== "-->") j++; i = j; continue; }
    keep.push(l);
  }
  return keep.join("\n");
}

/** The cells of the plain text, as a notebook's (myst.js's reading). */
export function cellsOfText(name: string, text: string): Cell[] {
  const body = stripReadOnly(text).replace(/^\n+/, "");
  const d = fromMyst(name.replace(/\.ipynb$/i, ".md"), FRONT + body, cellId) as Doc;
  return d.cells.filter((c, i) => !(d.cells.length === 1 && i === 0 && c.type === "markdown" && !c.code)).map((c) => ({ id: c.id, ...(c.type ? { type: c.type } : {}), code: c.code, ...(c.metadata && Object.keys(c.metadata).length ? { metadata: c.metadata } : {}) }));
}

/** The outputs' comments in a notebook's text form, each by the cell (its place among `n`) it's written after. */
function outputsSaid(name: string, text: string, n: number): Map<number, string> {
  const out = new Map<number, string>(), lines = text.replace(/\r\n?/g, "\n").split("\n");
  // (each is placed by reading the text up to it: only where that is quick; without them, the headings tell)
  if (lines.filter((l) => l.startsWith(OUT)).length * text.length > 60_000_000) return out;
  for (let i = 0; i < lines.length; i++) {
    if (!lines[i].startsWith(OUT)) continue;
    let j = i + 1;
    while (j < lines.length && lines[j].trim() !== "-->") j++;
    let at = -1;
    try { at = cellsOfText(name, lines.slice(0, i).join("\n")).length - 1; } catch {}
    if (at >= 0 && at < n && !out.has(at)) out.set(at, lines.slice(i + 1, j).join("\n").trim());
    i = j;
  }
  return out;
}

/** The .ipynb text of the plain text `text`, the file's cells as it is now (`old`, its .ipynb text; null: a new
 *  notebook) matched to keep their ids, metadata and outputs. kept: how many cells at its start and end an edit left alone
 *  (editKeepsCells): each is the same one as before, by its place. The others (all of them, in a whole text written) are
 *  the longest run of cells the same in order; where the same text is there more than once, the one whose last outputs
 *  are those written after it, else the one after the same cell (its heading), else the one at the same place in as many
 *  cells, else the first. */
export function notebookFromText(name: string, text: string, old: string | null, kept?: { before: number; after: number }): string {
  let was: Doc | null = null;
  if (old && old.trim()) { try { was = fromFile(name, old) as Doc; } catch { was = null; } }
  const cells = cellsOfText(name, text);
  const prev = was?.cells ?? [];
  // (a cell's text as compared: without the blank lines before and after it, which the text form doesn't keep)
  const key = cellKey;
  const n = cells.length, m = prev.length;
  const pairs: [number, number][] = [];
  const keys = cells.map(key), pkeys = prev.map(key);
  let lo = 0, hi = 0;
  const same = (i: number, j: number) => keys[i] === pkeys[j], most = Math.min(n, m);
  // (a huge notebook's: matched from each end first, then as below)
  const ends = kept ?? (n * m > 4_000_000 ? { before: most, after: most } : { before: 0, after: 0 });
  while (lo < ends.before && lo < most && same(lo, lo)) lo++;
  while (hi < ends.after && lo + hi < most && same(n - 1 - hi, m - 1 - hi)) hi++;
  for (let i = 0; i < lo; i++) pairs.push([i, i]);
  const N = n - hi, M = m - hi, w = M - lo;
  if ((N - lo) * w <= 4_000_000) {
    // (the longest run of cells the same in order: kept whole; its table n by m, so only for notebooks of a sane size)
    //  (one more cell matched always counts for more than how well the others are: each well-matched one adds under 1)
    const said = new Set(pkeys).size < m ? outputsSaid(name, text, n) : new Map<number, string>();
    const last = prev.map((c) => (said.size && !c.type ? outputsText(c.outputs ?? []).trim() : null));
    const unit = 8 * (Math.min(N - lo, w) + 1);
    const fit = (i: number, j: number) => {
      if (!same(i, j)) return 0;
      const s = said.get(i);
      return unit + (s !== undefined && s === last[j] ? 4 : 0) + ((i && j ? same(i - 1, j - 1) : i === j) ? 2 : 0) + (n === m && i === j ? 1 : 0);
    };
    const L: number[][] = Array.from({ length: N - lo + 1 }, () => new Array(w + 1).fill(0));
    for (let i = N - lo - 1; i >= 0; i--) for (let j = w - 1; j >= 0; j--) { const f = fit(lo + i, lo + j); L[i][j] = Math.max(f ? f + L[i + 1][j + 1] : 0, L[i + 1][j], L[i][j + 1]); }
    for (let i = 0, j = 0; i < N - lo && j < w; ) { const f = fit(lo + i, lo + j); if (f && L[i][j] === f + L[i + 1][j + 1]) { pairs.push([lo + i, lo + j]); i++; j++; } else if (L[i][j] === L[i + 1][j]) i++; else j++; }
  } else {
    // (a huge notebook: matched greedily in order, in linear memory)
    const at = new Map<string, number[]>();
    pkeys.slice(0, M).forEach((k, j) => { if (j < lo) return; const a = at.get(k); if (a) a.push(j); else at.set(k, [j]); });
    let last = -1;
    keys.slice(0, N).forEach((k, i) => { if (i < lo) return; const js = at.get(k); while (js?.length && js[0] <= last) js.shift(); const j = js?.shift(); if (j !== undefined) { pairs.push([i, j]); last = j; } });
  }
  for (let i = N; i < n; i++) pairs.push([i, M + i - N]);
  const out: Cell[] = cells.map((c) => ({ ...c, id: cellId(), ...(c.type ? {} : { outputs: [], n: null }) }));
  const used = new Set<number>();
  const keep = (i: number, j: number, same: boolean) => {
    const p = prev[j], c = out[i];
    used.add(j);
    c.id = p.id;
    if (p.metadata && !c.metadata) c.metadata = p.metadata;
    // (Markdown and raw cells both may have attachments: nbformat 4)
    if (c.type && p.attachments) c.attachments = p.attachments;
    // (the same cell: its text as it was, byte for byte, and a code cell's outputs)
    if (same) c.code = p.code;
    if (same && !c.type) { c.outputs = p.outputs ?? []; c.n = p.n ?? null; if (p.ms != null) c.ms = p.ms; }
  };
  for (const [i, j] of pairs) keep(i, j, true);
  // (between two kept cells, a changed cell of the same kind takes the old one's place: its id and metadata)
  const anchors: [number, number][] = [[-1, -1], ...pairs, [n, m]];
  for (let k = 0; k + 1 < anchors.length; k++) {
    const [i0, j0] = anchors[k], [i1, j1] = anchors[k + 1];
    for (let i = i0 + 1, j = j0 + 1; i < i1 && j < j1; i++, j++) if ((out[i].type ?? "code") === (prev[j].type ?? "code") && !used.has(j)) keep(i, j, false);
  }
  const doc: Doc = { name: name.replace(/\.ipynb$/i, ""), mode: was?.mode ?? "python", cells: out.length ? out : [{ id: cellId(), code: "", outputs: [], n: null }], ...(was?.metadata ? { metadata: was.metadata } : {}), ...(was?.nbformat_minor ? { nbformat_minor: was.nbformat_minor } : {}) };
  return toIpynb(doc);
}

/** A notebook's text form, if it gives back exactly its cells (roundTrips); else null: the notebook is read and edited as
 *  its JSON, so no cell or output is ever lost to the text form. */
export function notebookForm(name: string, raw: string): string | null {
  const t = notebookText(name, raw);
  return t !== null && roundTrips(name, raw, t) ? t : null;
}
/** A notebook's .ipynb JSON as given: a real notebook (cells, nbformat 4), or a reason it isn't. */
export function notebookJson(name: string, text: string): string | null {
  let v: any;
  try { v = JSON.parse(text); } catch { return "isn't valid JSON"; }
  if (!v || typeof v !== "object" || Array.isArray(v) || !Array.isArray(v.cells) || !Number.isInteger(v.nbformat) || v.nbformat < 4) return "isn't a notebook's JSON (cells, nbformat 4)";
  return notebookText(name, text) === null ? "isn't a notebook this host can read" : null;
}
/** What a whole notebook written by an agent is as its file: `content` in the text form (or its own JSON, checked), over
 *  `old` (the file as it is; null: a new one); or why it can't be. */
export function notebookWritten(name: string, content: string, old: string | null): { text: string } | { why: string } {
  // (JSON that parses: a notebook's own, checked; anything else is the Markdown form (even one that starts with "{"))
  let json = false;
  if (looksLikeJson(content)) { try { JSON.parse(content); json = true; } catch {} }
  if (json) { const why = notebookJson(name, content); return why ? { why: `that ${why}; write the notebook in its Markdown form` } : { text: content }; }
  if (old !== null && notebookText(name, old) !== null && notebookForm(name, old) === null) return { why: "this notebook's Markdown form would lose some of its cells: write it as its .ipynb JSON" };
  return { text: notebookFromText(name, content, old) };
}
/** What a notebook's file is once `from` is `to` in its text form (`form`, of `raw`), at each of `at` (offsets, in their
 *  order), with the unchanged cells' outputs kept; or why it can't be. An edit changes only the cells it touches: one that
 *  would merge or drop another (an unclosed ``` fence in Markdown takes in the cells after it) is refused, so no cell or
 *  output is lost to it. */
export function notebookEdited(name: string, raw: string, form: string, at: number[], from: string, to: string): { text: string } | { why: string } {
  let next = form, kept: { before: number; after: number } | null = null;
  // (the last first, so the places before it stay where they are)
  for (const i of [...at].reverse()) {
    if (readOnlyRanges(next).some(([s, e]) => i < e && i + from.length > s)) return { why: "that's in a read-only part (its head line, or a cell's last outputs): change the cell's code, and run it" };
    const was = next;
    next = next.slice(0, i) + to + next.slice(i + from.length);
    kept = editKeepsCells(name, was, i, i + from.length, next);
    if (!kept) return { why: "that edit would merge or drop cells it doesn't touch (a ``` fence left open in Markdown takes in the cells after it): close the fence, or edit those cells too: nothing changed" };
  }
  return { text: notebookFromText(name, next, raw, at.length === 1 ? kept! : undefined) };
}
