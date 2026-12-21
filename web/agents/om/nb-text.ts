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
// Unchanged cells may move. Only an isolated replacement between the same unchanged neighbors
// inherits an old cell's identity. Every input attachment must survive under its original cell ID.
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
//  comments); in a code cell, only the last (its fence holds the rest). Escaped on the way out with one more backslash
//  where it can't be mistaken (after a fence's backticks, so the fence still pairs as a Markdown code block; before "+++"
//  and "<!--"), and the escape taken back as the text is read: a line already escaped gets one more, so the round trip
//  is exact.)
const FENCE_ESC = /^( {0,3}(?:`{3,}|~{3,}))(\\*)(\{(?:code-cell|raw-cell)\}.*)$/;
const LINE_ESC = /^(\\*)(\+\+\+.*|<!-- sagebrush-.*)$/;
const CODE_ESC = /^(\\*)(<!-- sagebrush-.*)$/;
function escapeLines(code: string, inCode = false): string {
  return code.split("\n").map((l) => {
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

/** A notebook's .ipynb text as the plain text an agent reads (null: not a notebook this can read). */
export function notebookText(name: string, ipynb: string): string | null {
  let doc: Doc;
  try { doc = fromFile(name, ipynb) as Doc; } catch { return null; }
  const lang = LANG[doc.mode] ?? "python";
  const out: string[] = [headLine(name, lang), ""];
  const comments = outputComments(doc.cells);
  doc.cells.forEach((c, i) => {
    // (a blank Markdown cell: "+++ {}", which keeps it a cell; a "+++" before any other that follows a cell)
    if (c.type === "markdown") { if (!c.code.trim()) out.push("+++ {}", ""); else if (i > 0) out.push("+++", ""); out.push(escapeLines(c.code), ""); return; }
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
function parseCells(name: string, text: string, mark: boolean): { cells: Cell[]; refs: (string | null)[] } {
  const split = splitReadOnly(text, mark);
  const body = split.keep.replace(/^\n+/, "");
  const d = fromMyst(name.replace(/\.ipynb$/i, ".md"), FRONT + body, cellId) as Doc;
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
    cells: d.cells.filter(keepIt).map((c) => ({ id: c.id, ...(c.type ? { type: c.type } : {}), code: unescapeLines(c.code, c.type !== "markdown" && c.type !== "raw"), ...(c.metadata && Object.keys(c.metadata).length ? { metadata: c.metadata } : {}) })),
    refs: refs.filter((_, i) => keepIt(d.cells[i], i)),
  };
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
/** An edit may drop comments. If it changes their order, each must still follow its original code, once. */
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
    if (ref !== null) owners.set(ref, cellKey(prev[i]));
  });
  let matched = 0;
  for (const [i, ref] of outputRefs(name, after, cells).entries()) {
    if (ref === null) continue;
    if (owners.get(ref) !== cellKey(cells[i])) return false;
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
  try { doc = fromFile(name, ipynb) as Doc; } catch { return false; }
  const text = notebookText(name, ipynb);
  if (text === null) return false;
  let back: Cell[];
  try { back = cellsOfText(name, text); } catch { return false; }
  return sameCells(doc.cells, back);
}
/** Whether two lists of cells are the same cells: each one's kind and text, in order. */
export const sameCells = (a: { type?: string; code: string }[], b: { type?: string; code: string }[]) => a.length === b.length && a.every((c, i) => cellKey(c) === cellKey(b[i]));
/** A notebook's cells from its .ipynb text (null: not a notebook). */
export function cellsOfIpynb(name: string, ipynb: string): Cell[] | null {
  try { return (fromFile(name, ipynb) as Doc).cells; } catch { return null; }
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
  throw new NotebookTextError("ambiguous notebook change: cannot verify cell ownership or attachment bytes. Move and edit in two separate operations.");
}

// Sharing an attachment name is insufficient. Only a decreasing ordinal
// in the image caption may differ, leaving the URL and all other text intact.
function renumbered(before: Cell, after: Cell): boolean {
  if (before.type !== "markdown" || after.type !== "markdown") return false;
  const ordinal = /(!\[[^\[\]\n\d]*)(\d+)(?=\]\(attachment:)/;
  const a = ordinal.exec(before.code), b = ordinal.exec(after.code);
  return !!a && !!b && Number(b[2]) < Number(a[2]) &&
    before.code.replace(ordinal, "$1#") === after.code.replace(ordinal, "$1#");
}

/** Match exact source first, consuming repeated occurrences in order. A run comment is
 *  additional evidence for duplicate code. An omitted comment clears the run, not the ID. */
function matchCells(prev: Cell[], cells: Cell[], comments: (string | null)[], refs: (string | null)[]) {
  const source = new Map<number, number>(), used = new Set<number>();
  const keys = prev.map(cellKey), wanted = cells.map(cellKey);
  const runs = new Map<string, number>();
  comments.forEach((comment, j) => { if (comment !== null) runs.set(comment, j); });
  const bind = (i: number, j: number) => {
    if (used.has(j) || source.has(i)) refuse();
    used.add(j);
    source.set(i, j);
  };
  refs.forEach((ref, i) => {
    if (ref === null) return;
    const j = runs.get(ref);
    if (j !== undefined && keys[j] === wanted[i]) bind(i, j);
  });
  // Build queues backwards so taking the earliest remaining source is constant time.
  const byText = new Map<string, number[]>();
  for (let j = prev.length - 1; j >= 0; j--) {
    if (used.has(j)) continue;
    if (!byText.has(keys[j])) byText.set(keys[j], []);
    byText.get(keys[j])!.push(j);
  }
  wanted.forEach((key, i) => {
    if (source.has(i)) return;
    const j = byText.get(key)?.pop();
    if (j !== undefined) bind(i, j);
  });

  // Renumbering a figure after deleting a section can recreate its
  // predecessor's caption. Discount that exact hit only if the old slot
  // is vacant between unchanged neighbors and restoring it leaves a
  // single contiguous deletion. Pure permutations have no vacant slot.
  const removed = prev.length - cells.length;
  if (removed > 0 && source.size === cells.length) {
    const i = cells.findIndex((_, k) => k > 0 && source.get(k)! < source.get(k - 1)!);
    if (i >= 0) {
      const start = cells.findIndex((_, k) => source.get(k) !== k);
      const j = source.get(i)!, slot = source.get(i - 1)! + 1;
      const right = i + 1 === cells.length ? prev.length : source.get(i + 1)!;
      if (start <= j && j < start + removed && right === slot + 1 && !used.has(slot) &&
          keys.indexOf(keys[j]) === keys.lastIndexOf(keys[j]) && renumbered(prev[slot], cells[i]) &&
          cells.every((_, k) => (k === i ? slot : source.get(k)) === (k < start ? k : k + removed))) {
        used.delete(j);
        source.delete(i);
      }
    }
  }

  const exact = new Map(source);
  // Conflicting run comments cannot override stable occurrence order, nor can a
  // comment from a different cell silently clear the run of an unchanged cell.
  const last = new Map<string, number>();
  wanted.forEach((key, i) => {
    const j = exact.get(i);
    if (j === undefined) return;
    if (j <= (last.get(key) ?? -1) || (refs[i] !== null && refs[i] !== comments[j])) refuse();
    last.set(key, j);
  });
  // Only unchanged neighbors or the notebook boundaries can frame a replacement.
  // Never let one changed cell provide evidence for the next one.
  cells.forEach((cell, i) => {
    if (exact.has(i)) return;
    const left = i === 0 ? -1 : exact.get(i - 1);
    const right = i + 1 === cells.length ? prev.length : exact.get(i + 1);
    if (left === undefined || right !== left + 2) return;
    const j = left + 1;
    if (!used.has(j) && cell.type === prev[j].type) bind(i, j);
  });
  // A simultaneous disappearance and addition could be a moved, edited cell.
  // Never infer ownership from an attachment name or the new cell's index.
  if (source.size < cells.length && used.size < prev.length) refuse();
  return source;
}

/** Convert the proposed notebook text only if its cells have a verifiable source. */
export function notebookFromText(name: string, text: string, old: string | null): string {
  const was = old?.trim() ? fromFile(name, old) as Doc : null;
  const cells = cellsOfText(name, text);
  const prev = was?.cells ?? [];
  const refs = outputRefs(name, text, cells), prevOut = outputComments(prev);
  const source = matchCells(prev, cells, prevOut, refs);
  const out: Cell[] = cells.map((cell, i) => {
    const j = source.get(i);
    if (j === undefined) return { ...cell, id: cellId() };
    const p = prev[j], unchanged = cellKey(cell) === cellKey(p);
    const c: Cell = { ...cell, id: p.id, metadata: p.metadata, attachments: p.attachments };
    // Restore source bytes lost to the text format (line endings and exterior blank lines).
    if (unchanged) c.code = p.code;
    if (!c.type && unchanged && refs[i] === prevOut[j]) {
      c.outputs = p.outputs;
      c.n = p.n;
      c.ms = p.ms;
    }
    return c;
  });
  const doc: Doc = { name: name.replace(/\.ipynb$/i, ""), mode: was?.mode ?? "python", cells: out.length ? out : [{ id: cellId(), code: "", outputs: [], n: null }], ...(was?.metadata ? { metadata: was.metadata } : {}), ...(was?.nbformat_minor ? { nbformat_minor: was.nbformat_minor } : {}) };
  const serialized = toIpynb(doc);
  // Check the actual serialized cells against the source plan, before either file tool can write.
  // Every inherited ID is single-use. No execution state travels without its code and comment.
  const saved = (fromFile(name, serialized) as Doc).cells;
  const matched = new Set<number>();
  const ids = new Set<string>(), oldIds = new Set(prev.map(c => c.id));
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
      if (c.id !== p.id || c.type !== p.type || !same(c.metadata ?? {}, p.metadata ?? {})) refuse();
    } else if (oldIds.has(c.id) || !same(c.metadata?.tags, cells[i].metadata?.tags)) refuse();
    const links = attachmentRefs(c);
    if (links.length && !p) refuse();
    for (const link of links) {
      const data = c.attachments?.[link];
      if (!Object.hasOwn(c.attachments ?? {}, link) || !data || typeof data !== "object" || !Object.keys(data).length) refuse();
    }
    if (!same(c.attachments ?? null, p?.attachments ?? null)) refuse();
    if (!c.type) {
      const run = p && j !== undefined && cellKey(c) === cellKey(p) && refs[i] === prevOut[j] ? p : undefined;
      if (c.n !== (run?.n ?? null) || c.ms !== run?.ms || !same(outputs(c), run ? outputs(run) : [])) refuse();
    }
  });
  return serialized;
}
