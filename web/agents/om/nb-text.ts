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
// The separator identifies the source cell. Text, position and attachment names never select an owner.
import { sourceOf, withCellIds } from "../../notebook/nbformat.js";
import { fromFile, toIpynb, cellId } from "../../notebook/ipynb.js";
import { fromMyst } from "../../notebook/myst.js";
import { parseNotebook } from "../../../src/exact-json.ts";

const FRONT = "---\njupytext:\n  text_representation:\n    format_name: myst\n---\n";
const HEAD = "<!-- sagebrush-notebook";
const OUT = "<!-- sagebrush-output";
/** The first line of a notebook's text: what it is, and how it's written back. */
export const headLine = (name: string, lang: string) => `${HEAD} ${name}: Markdown cells are plain Markdown; a code cell is a \`\`\`{code-cell} ${lang} fence; Keep each +++ id= line with its cell. Use +++ for new Markdown cells. Write and edit it in this form, never as .ipynb JSON. The sagebrush-output comments are the last run's outputs, read only. -->`;
const OUT_MAX = 1500;

type Cell = { marker?: string; id: string; type?: "markdown" | "raw"; code: string; outputs?: any[]; n?: number | null; ms?: number; metadata?: any; attachments?: any };
type Doc = { name: string; mode: string; cells: Cell[]; metadata?: any; nbformat_minor?: number };

const LANG: Record<string, string> = { python: "python", sage: "sage", magma: "magma", matlab: "matlab", r: "r", cpython: "python", gnur: "r", octave: "octave" };
/** The mode a code fence's language names; a notebook has one, so its fences say it (a model that writes ```{code-cell}
 *  sage has made a Sage notebook). Octave's is MATLAB's here, but in a notebook that's already set to GNU Octave. */
const FENCE_MODE: Record<string, string> = { python: "python", python3: "python", py: "python", ipython: "python", ipython3: "python", sage: "sage", sagemath: "sage", magma: "magma", matlab: "matlab", octave: "matlab", r: "r" };
/** A notebook's language, by its mode, as a person says it. */
export const MODE_NAMES: Record<string, string> = { python: "Python", sage: "Sage", magma: "Magma", matlab: "MATLAB", r: "R", cpython: "standard Python", gnur: "GNU R", octave: "GNU Octave" };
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
  // (never its own end, and no line the text form reads as its structure (a cell fence, "+++"): the comment closes only
  //  where it's meant to, and a comment left open is found, never read on into the cells after it)
  return t.replace(/-->/g, "-- >").replace(/<!--/g, "< !--").split("\n").map((l) => (STRUCTURE.test(l) ? "\\" + l : l)).join("\n");
}
/** A line the text form reads as its own structure: a cell fence, "+++", a comment of its own. */
const STRUCTURE = /^(?: {0,3}(?:`{3,}|~{3,})\{(?:code-cell|raw-cell)\}|\+\+\+|<!-- sagebrush-)/;
/** The plain text isn't a notebook's (an output comment left open, say): said, and nothing is written. */
export class NotebookTextError extends Error {}

// (a Markdown or raw cell's lines that the plain form would read as its own structure: a cell fence ({code-cell} or
//  {raw-cell}), a line starting "+++" (with or without its JSON), or a line starting "<!-- sagebrush-" (read-only
//  comments); in a code cell, marker lines and comments. Escaped on the way out with one more backslash
//  where it can't be mistaken (after a fence's backticks, so the fence still pairs as a Markdown code block; before "+++"
//  and "<!--"), and the escape taken back as the text is read: a line already escaped gets one more, so the round trip
//  is exact.)
const FENCE_ESC = /^( {0,3}(?:`{3,}|~{3,}))(\\*)(\{(?:code-cell|raw-cell)\}.*)$/;
const LINE_ESC = /^(\\*)(\+\+\+.*|<!-- sagebrush-.*)$/;
const CODE_ESC = /^(\\*)(\+\+\+[ \t]*id.*|<!-- sagebrush-.*)$/;
function escapeLines(code: string, inCode = false): string {
  return code.replace(/\r\n?/g, "\n").split("\n").map((l) => {
    const f = inCode ? null : FENCE_ESC.exec(l);
    if (f) return `${f[1]}\\${f[2]}${f[3]}`;
    const m = (inCode ? CODE_ESC : LINE_ESC).exec(l);
    return m ? `\\${l}` : l;
  }).join("\n");
}
function unescapeLines(code: string, inCode = false): string {
  return code.split("\n").map((l) => {
    const f = inCode ? null : FENCE_ESC.exec(l);
    if (f) return f[2] ? `${f[1]}${f[2].slice(1)}${f[3]}` : l;
    const m = (inCode ? CODE_ESC : LINE_ESC).exec(l);
    return m && m[1] ? l.slice(1) : l;
  }).join("\n");
}
/** A cell as compared: its kind and text, without the blank lines before and after it (the text form doesn't keep them)
 *  and with Windows line ends read as "\n" (nor those). */
const cellKey = (c: { type?: string; code: string }) => `${c.type ?? "code"}\u0000${c.code.replace(/\r\n?/g, "\n").replace(/^\n+|\n+$/g, "")}`;

// Older notebooks may lack IDs. fromFile generates random ones at import,
// so assign the same stable fallbacks on read and on revision-checked write.
function readDoc(name: string, text: string): Doc {
  const doc = fromFile(name, text) as Doc;
  const raw = parseNotebook(text);
  const cells = raw.cells ?? raw.worksheets.flatMap((w: Doc) => w.cells ?? []);
  const ids = withCellIds(name, cells);
  doc.cells.forEach((cell, i) => {
    cell.id = ids[i].id;
    // Include even nonstandard code attachments in the ownership check.
    if (ids[i].attachments) cell.attachments = ids[i].attachments;
  });
  return doc;
}

/** A notebook's .ipynb text as the plain text an agent reads (null: not a notebook this can read). */
export function notebookText(name: string, ipynb: string): string | null {
  let doc: Doc;
  try { doc = readDoc(name, ipynb); } catch { return null; }
  return renderNotebook(name, doc);
}

function renderNotebook(name: string, doc: Doc): string {
  const lang = LANG[doc.mode] ?? "python";
  const out: string[] = [headLine(name, lang), ""];
  const comments = outputComments(doc.cells);
  doc.cells.forEach((c, i) => {
    out.push(`+++ id=${c.id}`, "");
    if (c.type === "markdown") { if (!c.code.trim()) out.push("+++ {}", ""); out.push(escapeLines(c.code), ""); return; }
    const body = escapeLines(c.code, c.type !== "raw");
    const f = fenceFor(body);
    out.push(`${f}{${c.type === "raw" ? "raw-cell" : "code-cell"}}${c.type === "raw" ? "" : " " + lang}`, ...(body ? [body] : []), f, "");
    if (comments[i]) out.push(comments[i]!, "");
  });
  return out.join("\n").replace(/\n+$/, "\n");
}

/** The plain text's read-only parts (the outputs' comments, each whole) and the rest. An output comment must close (a
 *  "-->" line) before anything the text form reads as its structure: one left open is refused, never read on into the
 *  cells after it (which would drop them). */
function splitReadOnly(text: string, mark = false): { keep: string; blocks: string[] } {
  const lines = text.replace(/\r\n?/g, "\n").split("\n"), keep: string[] = [], blocks: string[] = [];
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i];
    if (l.startsWith(HEAD) && l.trimEnd().endsWith("-->")) continue;
    if (l.startsWith(OUT)) {
      let j = i + 1;
      while (j < lines.length && lines[j].trim() !== "-->") {
        if (STRUCTURE.test(lines[j])) break;
        j++;
      }
      if (j >= lines.length || lines[j].trim() !== "-->") throw new NotebookTextError(`the output comment at line ${i + 1} ("${OUT} …") has no closing "-->" line before what follows it: leave the sagebrush-output comments as read shows them (read only), or remove one whole`);
      // (marked: a line where the comment was, naming it, so the cell it follows can be told: outputRefs)
      if (mark) keep.push(`${REF}${blocks.length} -->`);
      blocks.push(lines.slice(i, j + 1).join("\n"));
      i = j;
      continue;
    }
    keep.push(l);
  }
  return { keep: keep.join("\n"), blocks };
}
const stripReadOnly = (text: string) => splitReadOnly(text).keep;
/** The output comments of a notebook's plain text, each whole, in order (throws NotebookTextError for one left open). */
export const readOnlyBlocks = (text: string) => splitReadOnly(text).blocks;

/** A line of a Markdown or raw cell, as the text form gives it, that is the form's own structure unescaped (a cell
 *  fence, "+++"): the form never writes one there (escapeLines), so one read there means a fence left open in the
 *  Markdown before it took in what follows (the next cells, a code cell's outputs gone with it). */
const SWALLOWED = /^(?: {0,3}(?:`{3,}|~{3,})\{(?:code-cell|raw-cell)\}|\+\+\+)/;

/** The cells of the plain text, as a notebook's (myst.js's reading). Throws NotebookTextError where a Markdown or raw
 *  cell took in the cells after it (a fence opened in its Markdown and never closed): never read as fewer cells. */
export function cellsOfText(name: string, text: string): Cell[] {
  return parseCells(name, text, false).cells;
}
/** A marked comment's line (splitReadOnly's mark): never one of a cell's own (escapeLines escapes "<!-- sagebrush-"). */
const REF = "<!-- sagebrush-ref ";
const REF_LINE = /^<!-- sagebrush-ref (\d+) -->$/;
function parseCells(name: string, text: string, mark: boolean): { cells: Cell[]; refs: (string | null)[]; langs: string[] } {
  const split = splitReadOnly(text, mark);
  const body = split.keep.replace(/^\n+/, "");
  const d = fromMyst(name.replace(/\.ipynb$/i, ".md"), FRONT + body, cellId) as Doc;
  // Use the separators recognized by MyST, so a marker belongs to the
  // following cell even when its body is a code or raw fence.
  const { seps, tail }: { seps: string[]; tail: string } = d.metadata.sagebrush.myst;
  // MyST supplies a placeholder cell without a separator for an empty body.
  const markerLine = /^\+\+\+[ \t]*id\b/;
  // (the language each code cell's fence names: the last fence line before its code)
  const langs = new Set(d.cells.flatMap((c, i) => (c.type ? [] : [[...(seps[i] ?? "").matchAll(/^ {0,3}(?:`{3,}|~{3,})\{code-cell\}[ \t]*(\S*)/gm)].at(-1)?.[1].toLowerCase() ?? ""])).filter(Boolean));
  d.cells.forEach((cell, i) => {
    let inFence = false;
    for (const line of (seps[i] ?? "").split("\n")) {
      if (/^ {0,3}(`{3,}|~{3,})\{(?:code-cell|raw-cell)\}/.test(line)) inFence = true;
      if (!markerLine.test(line)) continue;
      const match = /^\+\+\+ id=([a-zA-Z0-9_-]{1,64})[ \t]*$/.exec(line);
      if (!match || cell.marker || inFence) refuse();
      cell.marker = match[1];
    }
    if (!cell.type && cell.code.split("\n").some(line => markerLine.test(line))) refuse();
  });
  if (tail.split("\n").some(line => markerLine.test(line))) refuse();
  // (marked: each output comment that follows a code cell directly (the next thing after its fence, as read gives it)
  //  is that cell's; the marks taken out, wherever they are, and a Markdown cell of nothing but marks is none)
  const refs: (string | null)[] = d.cells.map(() => null);
  if (mark) {
    const kept: Cell[] = [], keptRefs: (string | null)[] = [];
    for (const c of d.cells) {
      let lead = true, ref: string | null = null;
      const lines = c.code.split("\n").filter((l) => {
        const m = REF_LINE.exec(l);
        if (m) { if (lead && ref === null) ref = split.blocks[+m[1]] ?? null; return false; }
        if (l.trim()) lead = false;
        return true;
      });
      c.code = lines.join("\n").replace(/^\n+|\n+$/g, "");
      if (ref !== null && c.type === "markdown" && kept.length && !kept.at(-1)!.type) keptRefs[kept.length - 1] = ref;
      if (c.type === "markdown" && !c.code.trim() && !c.metadata) continue;
      kept.push(c); keptRefs.push(null);
    }
    d.cells = kept;
    refs.length = 0; refs.push(...keptRefs);
  }
  for (const c of d.cells) {
    if (c.type !== "markdown" && c.type !== "raw") continue;
    const l = c.code.split("\n").find((x) => SWALLOWED.test(x));
    if (l !== undefined) throw new NotebookTextError(`a fence opened in a ${c.type === "raw" ? "raw" : "Markdown"} cell (a \`\`\` or ~~~ line) isn't closed before the cell line ${JSON.stringify(l.slice(0, 60))}, so it would take in the cells after it (their code and outputs): close the fence where its block ends`);
  }
  // (an empty text's one blank Markdown cell is none; a "+++ {}" one, written for a blank cell, is kept)
  const keepIt = (c: Cell, i: number) => !(d.cells.length === 1 && i === 0 && c.type === "markdown" && !c.code && !c.metadata);
  return {
    cells: d.cells.filter(keepIt).map((c) => ({ id: c.id, marker: c.marker, ...(c.type ? { type: c.type } : {}), code: unescapeLines(c.code, c.type !== "markdown" && c.type !== "raw"), ...(c.metadata && Object.keys(c.metadata).length ? { metadata: c.metadata } : {}) })),
    refs: refs.filter((_, i) => keepIt(d.cells[i], i)),
    langs: [...langs],
  };
}
/** The mode a notebook's plain text says by its code fences; `was`: the mode it has (kept where the fences name the
 *  language it's shown in, or none). Refused: fences of two languages, or of one no notebook here runs. */
export function modeOfText(name: string, text: string, was?: string): string {
  const { langs } = parseCells(name, text, false), shown = was === undefined ? null : LANG[was] ?? "python";
  const modes = new Set(langs.map((l) => {
    if (l === shown) return was!;
    if (!Object.hasOwn(FENCE_MODE, l)) throw new NotebookTextError(`a code fence names the language ${JSON.stringify(l.slice(0, 40))}, which no notebook here runs: write \`\`\`{code-cell} sage, python, magma, matlab or r (code only to be read goes in a Markdown cell's own \`\`\` fence)`);
    return FENCE_MODE[l];
  }));
  if (modes.size > 1) throw new NotebookTextError(`its code fences name ${modes.size} languages (${langs.join(", ")}), and a notebook has one: give every \`\`\`{code-cell} fence the same (to change them all: edit with replace_all: true)`);
  return [...modes][0] ?? was ?? "python";
}
/** The cells as an agent finds them after its change: each one's marker, kind and first line. */
export function cellLines(name: string, ipynb: string, most = 40): string[] {
  const doc = readDoc(name, ipynb), lang = LANG[doc.mode] ?? "python";
  const lines = doc.cells.map((c) => { const l = c.code.split("\n").find((x) => x.trim())?.trim() ?? "(blank)"; return `+++ id=${c.id} (${c.type === "markdown" ? "Markdown" : c.type === "raw" ? "raw" : lang}): ${l.length > 60 ? `${l.slice(0, 60)}…` : l}`; });
  return lines.length > most ? [...lines.slice(0, most), `(${lines.length - most} more cells)`] : lines;
}
/** The cells of a notebook's plain text (as notebookText gives it) that aren't in another's, as they stand there. */
export function cellsChanged(before: string, after: string): string[] {
  const cut = (t: string) => t.split(/^(?=\+\+\+ id=)/m).slice(1).map((x) => x.trimEnd()), had = new Set(cut(before));
  return cut(after).filter((x) => !had.has(x));
}
/** For each cell of the plain text, the output comment that follows it (a code cell's, as read gave it; null: none),
 *  read only where the marked reading gives exactly the cells the plain one does (else all null: nothing told). */
function outputRefs(name: string, text: string, cells: Cell[]): (string | null)[] {
  try {
    const m = parseCells(name, text, true);
    if (sameCells(m.cells, cells)) return m.refs;
  } catch { /* (as none) */ }
  return cells.map(() => null);
}
/** An edit may drop comments. If it changes their order, each must still follow its original marker, once. */
export function preservesOutputComments(name: string, before: string, after: string): boolean {
  const old = readOnlyBlocks(before), next = readOnlyBlocks(after);
  let j = 0;
  if (next.every(block => {
    while (j < old.length && old[j] !== block) j++;
    return j++ < old.length;
  })) return true;

  const remaining = new Set(old);
  if (!next.every(block => remaining.delete(block))) return false;
  const owners = new Map<string, string>();
  const prev = cellsOfText(name, before), cells = cellsOfText(name, after);
  outputRefs(name, before, prev).forEach((ref, i) => {
    const marker = prev[i].marker;
    if (ref !== null && marker) owners.set(ref, marker);
  });
  let matched = 0;
  for (const [i, ref] of outputRefs(name, after, cells).entries()) {
    if (ref === null) continue;
    if (!cells[i].marker || owners.get(ref) !== cells[i].marker) return false;
    owners.delete(ref);
    matched++;
  }
  return matched === next.length;
}

/** A silent run still carries execution state. Summaries can coincide (two different PNGs, truncated streams, etc.).
 *  Distinguish those comments by cell number in the revision read, never by their position in the edited text. */
function outputComments(cells: Cell[]): (string | null)[] {
  const counts = new Map<string, number>();
  const summaries = cells.map((c) => {
    if (c.type || (!c.outputs?.length && c.n == null && c.ms == null)) return null;
    const summary = outputsText(c.outputs ?? []).replace(/\r\n?/g, "\n") || "[no visible output]";
    counts.set(summary, (counts.get(summary) ?? 0) + 1);
    return summary;
  });
  return summaries.map((s, i) => s === null ? null :
    `${OUT}${counts.get(s)! > 1 ? ` cell ${i + 1}` : ""} (read only):\n${s}\n-->`);
}

/** Whether a notebook's plain text gives back exactly its cells (each one's kind and text): if not (a code cell whose
 *  text the plain form can't hold, say), the notebook mustn't be read or written in this form, or cells would be lost. */
export function roundTrips(name: string, ipynb: string): boolean {
  let doc: Doc;
  try { doc = readDoc(name, ipynb); } catch { return false; }
  const text = renderNotebook(name, doc);
  let back: Cell[];
  try { back = cellsOfText(name, text); } catch { return false; }
  return doc.cells.length === back.length && doc.cells.every((c, i) => c.id === back[i].marker && cellKey(c) === cellKey(back[i]));
}
/** Whether two lists of cells are the same cells: each one's marker, kind and text, in order. */
export const sameCells = (a: { type?: string; code: string; marker?: string }[], b: { type?: string; code: string; marker?: string }[]) => a.length === b.length && a.every((c, i) => c.marker === b[i].marker && cellKey(c) === cellKey(b[i]));
/** A notebook's cells from its .ipynb text (null: not a notebook). */
export function cellsOfIpynb(name: string, ipynb: string): Cell[] | null {
  try { return readDoc(name, ipynb).cells; } catch { return null; }
}

/** Notebook Markdown uses both Markdown links and HTML images (including pasted HiDPI images).
 *  Include missing names: checking only names the old file knows would let dangling references pass. */
function attachmentRefs(c: Cell): string[] {
  if (c.type !== "markdown") return [];
  const refs = new Set<string>();
  for (const m of c.code.matchAll(/(?:\(\s*|<|\]:\s*|\bsrc\s*=\s*["']?\s*)attachment:([^\s)"'<>]+)/gi)) refs.add(m[1]);
  return [...refs].sort();
}

function refuse(): never {
  throw new NotebookTextError("cannot verify notebook cell ownership or attachment bytes. Keep the +++ id= lines with their original cells, once each. Omit markers only for new cells");
}

function matchCells(prev: Cell[], cells: Cell[]) {
  const remaining = new Map(prev.map((cell, j) => [cell.id, j]));
  const source = new Map<number, number>();
  cells.forEach((cell, i) => {
    if (!cell.marker) return;
    const j = remaining.get(cell.marker);
    if (j === undefined || prev[j].type !== cell.type) refuse();
    remaining.delete(cell.marker);
    source.set(i, j);
  });
  // An unchanged copy without its vanished marker likely lost the separator.
  // A copy of a cell that still has its marker is a legitimate new cell.
  const deleted = new Set<string>();
  for (const j of remaining.values()) deleted.add(cellKey(prev[j]));
  for (const cell of cells) if (!cell.marker && deleted.has(cellKey(cell))) refuse();
  return source;
}

/** Convert the proposed notebook text only if its cells have a verifiable source. */
export function notebookFromText(name: string, text: string, old: string | null): string {
  const was = old?.trim() ? readDoc(name, old) : null;
  const cells = cellsOfText(name, text);
  // (its language: what its fences say. Another than it had: its outputs were the old language's, and go)
  const mode = modeOfText(name, text, was?.mode), sameMode = !was || mode === was.mode;
  const prev = was?.cells ?? [];
  const refs = outputRefs(name, text, cells), prevOut = outputComments(prev);
  const source = matchCells(prev, cells);
  const out: Cell[] = cells.map((cell, i) => {
    const j = source.get(i);
    if (j === undefined) return { ...cell, id: cellId() };
    const p = prev[j], unchanged = cellKey(cell) === cellKey(p);
    const c: Cell = { ...cell, id: p.id, metadata: p.metadata, attachments: p.attachments };
    // Restore source bytes lost to the text format (line endings and exterior blank lines).
    if (unchanged) c.code = p.code;
    if (!c.type && unchanged && sameMode && refs[i] === prevOut[j]) {
      c.outputs = p.outputs;
      c.n = p.n;
      c.ms = p.ms;
    }
    return c;
  });
  const doc: Doc = { name: name.replace(/\.ipynb$/i, ""), mode, cells: out.length ? out : [{ id: cellId(), code: "", outputs: [], n: null }], ...(was?.metadata ? { metadata: was.metadata } : {}), ...(was?.nbformat_minor ? { nbformat_minor: was.nbformat_minor } : {}) };
  const serialized = toIpynb(doc);
  // Check the actual serialized cells against the source plan, before either file tool can write.
  // Every inherited ID is single-use. No execution state travels without its code and comment.
  const saved = (fromFile(name, serialized) as Doc).cells;
  const matched = new Set<number>();
  const ids = new Set<string>(), oldIds = new Set(prev.map(c => c.id));
  // (a cell's metadata as its file has it: the note of its line ends goes when its text changed)
  const metadataOf = (c: Cell) => sourceOf(c).metadata;
  const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
  const outputs = (c: Cell) => (c.outputs ?? []).map(o => o.output_type === "stream" ? { ...o, text: textOf(o.text) } : o);
  if (saved.length !== doc.cells.length) refuse();

  saved.forEach((c, i) => {
    if (!out.length) return; // The format supplies one blank cell for an empty document.
    const j = source.get(i), p = j === undefined ? undefined : prev[j];
    if (ids.has(c.id) || c.code !== out[i].code || c.type !== cells[i].type) refuse();
    ids.add(c.id);
    if (p && j !== undefined) {
      if (matched.has(j)) refuse();
      matched.add(j);
      if (c.id !== p.id || c.type !== p.type || !same(metadataOf(c), metadataOf(p))) refuse();
    } else if (oldIds.has(c.id) || !same(c.metadata?.tags, cells[i].metadata?.tags)) refuse();
    const links = attachmentRefs(c);
    if (links.length && !p) refuse();
    for (const link of links) {
      const data = c.attachments?.[link];
      if (!Object.hasOwn(c.attachments ?? {}, link) || !data || typeof data !== "object" || !Object.keys(data).length) refuse();
    }
    if (!same(c.attachments ?? null, p?.attachments ?? null)) refuse();
    if (!c.type) {
      const run = p && j !== undefined && sameMode && cellKey(c) === cellKey(p) && refs[i] === prevOut[j] ? p : undefined;
      if (c.n !== (run?.n ?? null) || c.ms !== run?.ms || !same(outputs(c), run ? outputs(run) : [])) refuse();
    }
  });
  return serialized;
}
