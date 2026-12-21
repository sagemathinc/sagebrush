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

/** Plan ownership before matching neighboring cells. A source is a particular old cell, never
 *  a filename, caption or position in the longest common subsequence. */
function attachmentSources(prev: Cell[], cells: Cell[]): Map<Cell, Cell> {
  const owners = new Map<Cell, Cell>();
  const groups = (list: Cell[]) => {
    const byLinks = new Map<string, Cell[]>();
    for (const c of list) {
      const links = attachmentRefs(c);
      if (!links.length) continue;
      const signature = JSON.stringify(links);
      if (!byLinks.has(signature)) byLinks.set(signature, []);
      byLinks.get(signature)!.push(c);
    }
    return byLinks;
  };
  function ambiguous(): never {
    throw new NotebookTextError("ambiguous attachment ownership: move complete cells or edit one caption at a time");
  }
  // Positions separated by an unchanged cell are distinct places for a caption edit.
  const region = new Map<Cell, number>();
  let boundary = 0;
  cells.forEach((c, i) => {
    region.set(c, boundary);
    if (prev[i]) {
      region.set(prev[i], boundary);
      if (cellKey(c) === cellKey(prev[i])) boundary++;
    }
  });
  const originalGroups = groups(prev);
  for (const [signature, targets] of groups(cells)) {
    const sources = originalGroups.get(signature);
    if (!sources) ambiguous();
    // Pair the kth identical caption with the kth original, even when the entire group
    // looks unchanged. A changed multiplicity cannot identify which duplicate survived.
    const occurrences = (list: Cell[]) => {
      const byText = new Map<string, Cell[]>();
      for (const c of list) {
        const text = cellKey(c);
        if (!byText.has(text)) byText.set(text, []);
        byText.get(text)!.push(c);
      }
      return byText;
    };
    const src = occurrences(sources), dst = occurrences(targets);
    for (const [text, copies] of dst) {
      const originals = src.get(text) ?? [];
      if (copies.length === 1 && originals.length <= 1) continue;
      if (copies.length !== originals.length) ambiguous();
      copies.forEach((c, k) => owners.set(c, originals[k]));
    }
    const old = sources.filter(c => src.get(cellKey(c))!.length === 1);
    const next = targets.filter(c => !owners.has(c));
    const before = new Map(old.map((c, i) => [cellKey(c), i]));
    const after = new Map(next.map((c, i) => [cellKey(c), i]));
    const pair = (i: number, j: number) => owners.set(next[i], old[j]);
    // Keep complete permutations, even across a heading. A chain of partial matches can
    // instead be a renumbering (1, 2 -> 2, 3). Leave the whole chain for the position check.
    const exact = new Map<number, number>();
    for (const [text, i] of after) {
      const j = before.get(text);
      if (j !== undefined) exact.set(i, j);
    }
    if (old.length === next.length) {
      for (const [text, start] of before) {
        if (after.has(text)) continue;
        let i = start;
        while (exact.has(i)) {
          const j = exact.get(i)!;
          exact.delete(i);
          i = j;
        }
      }
    }
    for (const [i, j] of exact) pair(i, j);
    const taken = new Set(exact.values());
    const left = old.map((_, j) => j).filter(j => !taken.has(j));
    const right = next.map((_, i) => i).filter(i => !owners.has(next[i]));
    if (!right.length) continue;
    if (left.length !== right.length || sources.some(c => !dst.has(cellKey(c)) && src.get(cellKey(c))!.length > 1)) ambiguous();
    if (left.length > 1) {
      const seen = new Set<number>();
      for (const [k, j] of left.entries()) {
        const place = region.get(old[j]);
        if (place === undefined || place !== region.get(next[right[k]]) || seen.has(place)) ambiguous();
        seen.add(place);
      }
    }
    right.forEach((i, k) => pair(i, left[k]));
  }
  return owners;
}

/** The .ipynb text of the plain text `text`, the file's cells as it is now (`old`, its .ipynb text; null: a new
 *  notebook) matched to keep their ids, metadata and outputs. */
export function notebookFromText(name: string, text: string, old: string | null): string {
  let was: Doc | null = null;
  if (old && old.trim()) { try { was = fromFile(name, old) as Doc; } catch { was = null; } }
  const cells = cellsOfText(name, text);
  const prev = was?.cells ?? [];
  const owners = attachmentSources(prev, cells);
  const identities = new Map<Cell, string>();
  prev.forEach((c, i) => { if (attachmentRefs(c).length) identities.set(c, `attachment:${i}`); });
  const key = (c: Cell) => identities.get(owners.get(c) ?? c) ?? cellKey(c);
  // (which old cell each new one is. A code cell is the same as an old one only when its code is the same AND it is
  //  surely that cell: the output comment read gave it follows it, unchanged; with no comment after it, only an old
  //  cell that never ran (no outputs, no count). Never a guess from the code alone: the same code once more (an
  //  appended copy), a cell taken out between two others, a comment moved or dropped leave a cell new, with no output,
  //  never another cell's. Then the most cells the same, in order; where several ways match as many, the one that
  //  moves cells least)
  const refs = outputRefs(name, text, cells);
  const n = cells.length, m = prev.length;
  const prevOut = outputComments(prev);
  const eq = (i: number, j: number) => {
    const c = cells[i], p = prev[j];
    if (key(c) !== key(p)) return false;
    if (c.type) return true;
    return refs[i] === prevOut[j];
  };
  let pre = 0;
  while (pre < n && pre < m && eq(pre, pre)) pre++;
  const pairs: [number, number][] = [];
  for (let k = 0; k < pre; k++) pairs.push([k, k]);
  {
    const ni = n - pre, mj = m - pre;
    // (C: cells matched from (i, j) on; K: their total move, the lesser for as many)
    const C: number[][] = Array.from({ length: ni + 1 }, () => new Array(mj + 1).fill(0));
    const K: number[][] = Array.from({ length: ni + 1 }, () => new Array(mj + 1).fill(0));
    const same = (i: number, j: number) => eq(pre + i, pre + j);
    const better = (c1: number, k1: number, c2: number, k2: number) => c1 > c2 || (c1 === c2 && k1 < k2);
    for (let i = ni - 1; i >= 0; i--) for (let j = mj - 1; j >= 0; j--) {
      let c = C[i + 1][j], k = K[i + 1][j];
      if (better(C[i][j + 1], K[i][j + 1], c, k)) { c = C[i][j + 1]; k = K[i][j + 1]; }
      if (same(i, j) && better(C[i + 1][j + 1] + 1, K[i + 1][j + 1] + Math.abs(i - j), c, k)) { c = C[i + 1][j + 1] + 1; k = K[i + 1][j + 1] + Math.abs(i - j); }
      C[i][j] = c; K[i][j] = k;
    }
    for (let i = 0, j = 0; i < ni && j < mj; ) {
      if (same(i, j) && C[i][j] === C[i + 1][j + 1] + 1 && K[i][j] === K[i + 1][j + 1] + Math.abs(i - j)) { pairs.push([pre + i, pre + j]); i++; j++; }
      else if (C[i][j] === C[i + 1][j] && K[i][j] === K[i + 1][j]) i++;
      else j++;
    }
  }
  const out: Cell[] = cells.map((c) => ({ ...c, id: cellId(), ...(c.type ? {} : { outputs: [], n: null }) }));
  const used = new Set<number>();
  const source = new Map<number, number>();
  const keep = (i: number, j: number, same: boolean) => {
    const p = prev[j], c = out[i];
    source.set(i, j);
    used.add(j);
    c.id = p.id;
    if (p.metadata && !c.metadata) c.metadata = p.metadata;
    if (c.type === "markdown" && p.attachments) c.attachments = p.attachments;
    // (the same cell: its text as it was, byte for byte, and a code cell's outputs)
    if (same && cellKey(c) === cellKey(p)) c.code = p.code;
    if (same && !c.type) { c.outputs = p.outputs ?? []; c.n = p.n ?? null; if (p.ms != null) c.ms = p.ms; }
  };
  for (const [i, j] of pairs) keep(i, j, true);
  // A move can cross an ordered pair. Recover exact matches left on both sides, without using
  // crossing pairs as anchors for changed cells. A repeated key without a unique match is ambiguous.
  const unmatched = (list: Cell[], comments: (string | null)[], taken: Set<number> | Map<number, number>) => {
    const byKey = new Map<string, number>();
    list.forEach((cell, index) => {
      if (taken.has(index)) return;
      const id = JSON.stringify([key(cell), comments[index]]);
      byKey.set(id, byKey.has(id) ? -1 : index);
    });
    return byKey;
  };
  if (pairs.length < Math.min(n, m)) {
    const old = unmatched(prev, prevOut, used);
    for (const [id, i] of unmatched(cells, refs, source)) {
      const j = old.get(id);
      if (i >= 0 && j !== undefined && j >= 0) keep(i, j, true);
    }
  }
  // (between two kept cells, a changed cell of the same kind takes the old one's place: its id and metadata)
  const anchors: [number, number][] = [[-1, -1], ...pairs, [n, m]];
  for (let k = 0; k + 1 < anchors.length; k++) {
    const [i0, j0] = anchors[k], [i1, j1] = anchors[k + 1];
    // (only where as many cells stand between them as before (each one changed in place): never a cell taken out's id
    //  and metadata given to the one after it)
    if (i1 - i0 !== j1 - j0) continue;
    for (let i = i0 + 1, j = j0 + 1; i < i1; i++, j++) {
      if (source.has(i) || used.has(j) || owners.has(cells[i]) || identities.has(prev[j])) continue;
      // A same-code cell that lost its run comment did not prove ownership of its old ID.
      if (out[i].type === prev[j].type && cellKey(cells[i]) !== cellKey(prev[j])) keep(i, j, false);
    }
  }
  const doc: Doc = { name: name.replace(/\.ipynb$/i, ""), mode: was?.mode ?? "python", cells: out.length ? out : [{ id: cellId(), code: "", outputs: [], n: null }], ...(was?.metadata ? { metadata: was.metadata } : {}), ...(was?.nbformat_minor ? { nbformat_minor: was.nbformat_minor } : {}) };
  const serialized = toIpynb(doc);
  // Check the actual serialized cells against the source plan, before either file tool can write.
  // Every inherited ID is single-use. No execution state travels without its code and comment.
  const saved = (fromFile(name, serialized) as Doc).cells;
  const lastOccurrence = new Map<string, number>();
  const ids = new Set<string>(), oldIds = new Set(prev.map(c => c.id));
  const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
  const outputs = (c: Cell) => (c.outputs ?? []).map(o => o.output_type === "stream" ? { ...o, text: textOf(o.text) } : o);
  function refuse(): never {
    throw new NotebookTextError("cannot verify notebook cell ownership or attachment bytes");
  }
  if (saved.length !== out.length) refuse();
  saved.forEach((c, i) => {
    const j = source.get(i), p = j === undefined ? undefined : prev[j];
    if (ids.has(c.id) || cellKey(c) !== cellKey(cells[i])) refuse();
    ids.add(c.id);
    if (p) {
      if (c.id !== p.id || c.type !== p.type || !same(c.metadata?.tags, p.metadata?.tags)) refuse();
    } else if (oldIds.has(c.id) || !same(c.metadata?.tags, cells[i].metadata?.tags)) refuse();
    const links = attachmentRefs(c);
    if (links.length) {
      if (!p || j === undefined || owners.get(cells[i]) !== p) refuse();
      const caption = cellKey(c);
      if (j <= (lastOccurrence.get(caption) ?? -1)) refuse();
      lastOccurrence.set(caption, j);
    }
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
