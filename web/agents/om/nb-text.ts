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
import { fromFile, toIpynb, cellId } from "../../notebook/ipynb.js";
import { fromMyst } from "../../notebook/myst.js";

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

// (a Markdown or raw cell's lines that the plain form would read as its own structure: a cell fence ({code-cell} or
//  {raw-cell}), "+++", or a line starting "<!-- sagebrush-" (read-only comments). Escaped on the way out with one more
//  backslash where it can't be mistaken (after a fence's backticks, so the fence still pairs as a Markdown code block;
//  before "+++" and "<!--"), and the escape taken back as the text is read: a line already escaped gets one more, so the
//  round trip is exact.)
const FENCE_ESC = /^( {0,3}(?:`{3,}|~{3,}))(\\*)(\{(?:code-cell|raw-cell)\}.*)$/;
const LINE_ESC = /^(\\*)(\+\+\+\s*|<!-- sagebrush-.*)$/;
function escapeLines(code: string): string {
  return code.split("\n").map((l) => {
    const f = FENCE_ESC.exec(l);
    if (f) return `${f[1]}\\${f[2]}${f[3]}`;
    const m = LINE_ESC.exec(l);
    return m ? `\\${l}` : l;
  }).join("\n");
}
function unescapeLines(code: string): string {
  return code.split("\n").map((l) => {
    const f = FENCE_ESC.exec(l);
    if (f) return f[2] ? `${f[1]}${f[2].slice(1)}${f[3]}` : l;
    const m = LINE_ESC.exec(l);
    return m && m[1] ? l.slice(1) : l;
  }).join("\n");
}

/** A notebook's .ipynb text as the plain text an agent reads (null: not a notebook this can read). */
export function notebookText(name: string, ipynb: string): string | null {
  let doc: Doc;
  try { doc = fromFile(name, ipynb) as Doc; } catch { return null; }
  const lang = LANG[doc.mode] ?? "python";
  const out: string[] = [headLine(name, lang), ""];
  doc.cells.forEach((c, i) => {
    if (c.type === "markdown") { if (i > 0) out.push("+++", ""); out.push(escapeLines(c.code), ""); return; }
    const body = c.type === "raw" ? escapeLines(c.code) : c.code;
    const f = fenceFor(body);
    out.push(`${f}{${c.type === "raw" ? "raw-cell" : "code-cell"}}${c.type === "raw" ? "" : " " + lang}`, ...(body ? [body] : []), f, "");
    if (c.type !== "raw" && c.outputs?.length) { const t = outputsText(c.outputs); if (t) out.push(`${OUT} (read only):`, t, "-->", ""); }
  });
  return out.join("\n").replace(/\n+$/, "\n");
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
  return d.cells.filter((c, i) => !(d.cells.length === 1 && i === 0 && c.type === "markdown" && !c.code)).map((c) => ({ id: c.id, ...(c.type ? { type: c.type } : {}), code: c.type ? unescapeLines(c.code) : c.code, ...(c.metadata && Object.keys(c.metadata).length ? { metadata: c.metadata } : {}) }));
}

/** Whether a notebook's plain text gives back exactly its cells (each one's kind and text): if not (a code cell whose
 *  text the plain form can't hold, say), the notebook mustn't be read or written in this form, or cells would be lost. */
export function roundTrips(name: string, ipynb: string): boolean {
  let doc: Doc;
  try { doc = fromFile(name, ipynb) as Doc; } catch { return false; }
  const text = notebookText(name, ipynb);
  if (text === null) return false;
  const back = cellsOfText(name, text);
  const key = (c: { type?: string; code: string }) => `${c.type ?? "code"}\u0000${c.code.replace(/^\n+|\n+$/g, "")}`;
  // (a notebook of one empty Markdown cell reads back as none)
  const want = doc.cells.filter((c) => !(doc.cells.length === 1 && c.type === "markdown" && !c.code.trim()));
  return want.length === back.length && want.every((c, i) => key(c) === key(back[i]));
}

/** The .ipynb text of the plain text `text`, the file's cells as it is now (`old`, its .ipynb text; null: a new
 *  notebook) matched to keep their ids, metadata and outputs. */
export function notebookFromText(name: string, text: string, old: string | null): string {
  let was: Doc | null = null;
  if (old && old.trim()) { try { was = fromFile(name, old) as Doc; } catch { was = null; } }
  const cells = cellsOfText(name, text);
  const prev = was?.cells ?? [];
  // (a cell's text as compared: without the blank lines before and after it, which the text form doesn't keep)
  const key = (c: Cell) => `${c.type ?? "code"}\u0000${c.code.replace(/^\n+|\n+$/g, "")}`;
  // (the longest run of cells the same in order: kept whole)
  const n = cells.length, m = prev.length;
  const L: number[][] = Array.from({ length: n + 1 }, () => new Array(m + 1).fill(0));
  for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) L[i][j] = key(cells[i]) === key(prev[j]) ? L[i + 1][j + 1] + 1 : Math.max(L[i + 1][j], L[i][j + 1]);
  const pairs: [number, number][] = [];
  for (let i = 0, j = 0; i < n && j < m; ) { if (key(cells[i]) === key(prev[j])) { pairs.push([i, j]); i++; j++; } else if (L[i + 1][j] >= L[i][j + 1]) i++; else j++; }
  const out: Cell[] = cells.map((c) => ({ ...c, id: cellId(), ...(c.type ? {} : { outputs: [], n: null }) }));
  const used = new Set<number>();
  const keep = (i: number, j: number, same: boolean) => {
    const p = prev[j], c = out[i];
    used.add(j);
    c.id = p.id;
    if (p.metadata && !c.metadata) c.metadata = p.metadata;
    if (c.type === "markdown" && p.attachments) c.attachments = p.attachments;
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
