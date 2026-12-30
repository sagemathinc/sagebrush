// One batch per open, writable project notebook. Only counts, ids and event
// kinds cross the editor boundary. In particular, never queue an InputEvent.
import { joinText } from "../notebook/nbformat.js";
import { parseExact } from "../../src/exact-json.ts";
import { leadingLines } from "../../src/leading-lines.ts";

// A notebook file's cells as the comparison of two disk versions needs them. `id`: the file's own, null for a cell
// without one (older notebooks) or repeating another's.
function sources(text) {
  const doc = parseExact(text), seen = new Set();
  const cells = doc.cells ?? doc.worksheets.flatMap((w) => w.cells ?? []);
  return cells.map((c) => {
    const id = typeof c.id === "string" && !seen.has(c.id) ? c.id : null;
    seen.add(id);
    return { id, type: c.cell_type, code: String(joinText(c.source ?? c.input)) };
  });
}

// Which old cell each new one is: by its id; then a cell with the same type and text (ids given to cells that had none, or
// new ones, change no source: #16228), in the order they stand in as far as they can be, else wherever it is; then, where
// one of the two has no id, the next one left.
// -> for each new cell, the old one's index, or -1
function pairCells(old, current) {
  const from = current.map(() => -1), ids = new Map(), left = new Set(old.keys());
  const take = (i, j) => { from[i] = j; left.delete(j); };
  for (const [j, c] of old.entries()) if (c.id !== null) ids.set(c.id, j);
  for (const [i, c] of current.entries()) if (c.id !== null && ids.has(c.id)) take(i, ids.get(c.id));
  const key = (c) => JSON.stringify([c.type, c.code]), was = [...left], now = [...from.keys()].filter((i) => from[i] < 0);
  for (const [i, j] of inOrder(now.map((i) => key(current[i])), was.map((j) => key(old[j])))) take(now[i], was[j]);
  const same = new Map();
  for (const j of left) { const k = key(old[j]); if (!same.has(k)) same.set(k, []); same.get(k).push(j); }
  for (const list of same.values()) list.reverse();
  for (const [i, c] of current.entries()) {
    const j = from[i] < 0 ? same.get(key(c))?.pop() : undefined;
    if (j !== undefined) take(i, j);
  }
  const rest = [...left], open = [...from.keys()].filter((i) => from[i] < 0);
  for (const [i, j] of nearest(open.map((i) => current[i]), rest.map((j) => old[j]))) take(open[i], rest[j]);
  return from;
}

// Pairs [i, j] of the cells `now` and `was` left over, in one order in both and one of each pair without an id: those with
// the least text changed in all (an edited cell beside a new one isn't taken for the new one); with many, the next ones.
function nearest(now, was) {
  const n = now.length, m = was.length, pairs = [], can = (i, j) => now[i].id === null || was[j].id === null;
  const size = (l) => l.reduce((s, c) => s + c.code.length, 0);
  if (n * m > 2500 || n * size(was) + m * size(now) > 5e7) {
    for (let i = 0, j = 0; i < n && j < m; i++) if (can(i, j)) pairs.push([i, j++]);
    return pairs;
  }
  // (how much differs between two: by characters, in larger cells by lines, in very long ones by their two ends)
  const lines = (l) => l.reduce((s, c) => s + c.code.split("\n").length, 0);
  const apart = size(now) * size(was) <= 2e7 ? (a, b) => distance(a, b, () => 1, () => 1)
    : lines(now) * lines(was) > 2e6 ? between : (a, b) => distance(a.split("\n"), b.split("\n"), (l) => l.length + 1, between);
  // (cost[i][j]: of what comes after; a cell counts as one character, so of two equal ways the one with fewer cells)
  const alone = (c) => c.code.length + 1, cost = Array.from({ length: n + 1 }, () => new Array(m + 1).fill(0)), both = cost.map((l) => [...l]);
  for (let i = n; i >= 0; i--) for (let j = m; j >= 0; j--) {
    if (i === n && j === m) continue;
    both[i][j] = i < n && j < m && can(i, j) ? apart(now[i].code, was[j].code) + 1 + cost[i + 1][j + 1] : Infinity;
    cost[i][j] = Math.min(both[i][j], i < n ? alone(now[i]) + cost[i + 1][j] : Infinity, j < m ? alone(was[j]) + cost[i][j + 1] : Infinity);
  }
  for (let i = 0, j = 0; i < n && j < m;) {
    if (cost[i][j] === both[i][j]) pairs.push([i++, j++]);
    else if (cost[i][j] === alone(now[i]) + cost[i + 1][j]) i++; else j++;
  }
  return pairs;
}
// The least that turns a into b (texts, or lists of lines): each part put in or taken out as `size` says, one in place of
// another as `swap` does. What both begin and end with is left aside first.
function distance(a, b, size, swap) {
  let s = 0, x = a.length, y = b.length;
  while (s < x && s < y && a[s] === b[s]) s++;
  while (x > s && y > s && a[x - 1] === b[y - 1]) { x--; y--; }
  const row = [0];
  for (let j = s; j < y; j++) row.push(row[j - s] + size(b[j]));
  for (let i = s; i < x; i++) {
    let up = row[0]; // (row[j] as it was a line of the table before)
    const out = size(a[i]);
    row[0] += out;
    for (let j = s; j < y; j++) {
      const k = j - s + 1, was = row[k];
      row[k] = a[i] === b[j] ? up : Math.min(was + out, row[k - 1] + size(b[j]), up + swap(a[i], b[j]));
      up = was;
    }
  }
  return row[y - s];
}
// (the length left of the longer text once what both begin and end with is taken off)
function between(a, b) {
  const n = Math.min(a.length, b.length);
  let i = 0, j = 0;
  while (i < n && a[i] === b[i]) i++;
  while (j < n - i && a[a.length - 1 - j] === b[b.length - 1 - j]) j++;
  return Math.max(a.length, b.length) - i - j;
}

// The most pairs [i, j] of equal texts a[i], b[j] in one order in both: what both begin and end with, then a longest common
// subsequence of the middle (left out when that would take more than a few million steps).
function inOrder(a, b) {
  const pairs = [];
  let s = 0, x = a.length, y = b.length;
  while (s < x && s < y && a[s] === b[s]) pairs.push([s, s++]);
  while (x > s && y > s && a[x - 1] === b[y - 1]) pairs.push([--x, --y]);
  const n = x - s, m = y - s, w = m + 1;
  if (!n || !m || n * m > 4e6) return pairs;
  const most = new Uint16Array((n + 1) * w);
  for (let i = n; i--;) for (let j = m; j--;) most[i * w + j] = a[s + i] === b[s + j] ? most[(i + 1) * w + j + 1] + 1 : Math.max(most[(i + 1) * w + j], most[i * w + j + 1]);
  for (let i = 0, j = 0; i < n && j < m;) {
    if (a[s + i] === b[s + j]) pairs.push([s + i++, s + j++]);
    else if (most[(i + 1) * w + j] >= most[i * w + j + 1]) i++; else j++;
  }
  return pairs;
}

// The cells moved, of those `kept` says are otherwise as they were (an edited cell is a changed one anyway, wherever it
// is): the fewest whose move gives the new order, those outside a longest increasing run of the old places.
function movedCells(from, kept) {
  const ends = [], before = new Map();
  for (const [i, j] of from.entries()) {
    if (j < 0 || !kept(i, j)) continue;
    let a = 0, b = ends.length;
    while (a < b) { const m = (a + b) >> 1; if (from[ends[m]] < j) a = m + 1; else b = m; }
    before.set(i, a ? ends[a - 1] : -1);
    ends[a] = i;
  }
  const moved = new Set(before.keys());
  for (let i = ends.at(-1) ?? -1; i >= 0; i = before.get(i)) moved.delete(i);
  return moved;
}

const WINDOW_MS = 2000, MAX_BYTES = 64000;
const bytes = (v) => new TextEncoder().encode(JSON.stringify(v)).length;
const offset = (ta) => ta.selectionDirection === "backward" ? ta.selectionStart : ta.selectionEnd;

// A run's error lines: the locations its error names in the cell, never text that only looks like one (#16225).
// - A raised error's own output (a <pre> marked sbKind "error", web/notebook/notebook.js appendText): its message
//   (sbError.evalue) taken out, then traceback frames and IPython cell headers (indented as IPython prints them).
//   A Python or Sage cell's own lines count from its first line that isn't blank, as IPython's do: its leading blank
//   lines are added, so the line is the editor's (#15968): counted in `typed`, the cell as the person wrote it, since
//   page-order scoping can put a line of its own above them in the source sent. A frame of a function an earlier cell
//   defined says "<cell>" too, and its line is that cell's, so it is left as it is: a function's frame is this cell's
//   only when the source line it shows is this cell's there (a top-level frame always is).
// - A MATLAB or Magma run's own error shapes, raised or on stderr, only in a run of that language: prose on stderr in
//   another language's cell never counts (#18305). The run's language and source are the ones it was sent with, so an
//   edit or a language switch while it runs changes nothing.
//   - MATLAB's stack (lib/_matlab.py report_cell: each "Error in f (line N)" after an empty line);
//   - a MATLAB syntax error (src/matlab.ts matlabSyntaxMessage: "line N", the message, an empty line, then the run's
//     own line N exactly as sent and its caret, #18256): text in that shape that doesn't quote the run's line N is
//     not one;
//   - a Magma syntax error (src/notebook-session.ts: the ">>" line, the caret line, then "User error: bad syntax: ...
//     (line N)").
const FRAMES = /^\s*File "([^"\n]+)", line (\d+)\b(?:, in ([^\n]*))?(?=(?:\n([^\n]*))?)|^\s*Cell In\[\d*\], line (\d+)\s*$/gm;
// (a source line to compare: page-order scoping's xʹ2 as the x it was written as)
const plain = (line) => String(line ?? "").replace(/ʹ\d+/g, "").trim();
const MATLAB = /\n\nError in [^\n]*? \(line (\d+)\)(?=\n|$)/g;
const MATLAB_SYNTAX = /^line (\d+)\n[^\n]+\n\n([^\n]*)\n *\^$/gm;
const MAGMA = /^>> [^\n]*\n *\^\nUser error: bad syntax: [^\n]* \(line (\d+)\)$/gm;
export function errorLines(el, { mode = null, source = "", typed = source } = {}) {
  let text = String(el.textContent ?? "");
  const found = [];
  if (el.sbKind === "error") {
    const message = el.sbError?.evalue;
    if (typeof message === "string" && message) {
      const at = text.lastIndexOf(message);
      if (at >= 0) text = text.slice(0, at) + text.slice(at + message.length);
    }
    const above = mode === "python" || mode === "sage" ? leadingLines(String(typed)) : 0;
    const lines = above ? String(typed).split(/\r\n?|\n/) : [];
    for (const [, file, at, name, shown, header] of text.matchAll(FRAMES)) {
      const here = file === undefined || (file === "<cell>" && (name === undefined || name === "<module>" || (plain(shown) !== "" && plain(lines[at - 1 + above]) === plain(shown))));
      found.push(Number(at ?? header) + (here ? above : 0));
    }
  }
  if (mode === "matlab") {
    for (const m of text.matchAll(MATLAB)) found.push(m[1]);
    const lines = String(source).split("\n");
    for (const m of text.matchAll(MATLAB_SYNTAX)) if (lines[Number(m[1]) - 1] === m[2]) found.push(m[1]);
  } else if (mode === "magma") for (const m of text.matchAll(MAGMA)) found.push(m[1]);
  return found.map(Number).filter((n) => Number.isSafeInteger(n) && n > 0);
}

// How `old` cells became the `current` ones: `cells` changed, the texts of those edited (`pairs`), and `chars`, those of the
// cells added or deleted.
function compare(old, current) {
  const from = pairCells(old, current), kept = new Set(from), pairs = [];
  const asWas = (i, j) => old[j].code === current[i].code && old[j].type === current[i].type;
  const changed = movedCells(from, asWas);
  let chars = 0;
  for (const [i, c] of current.entries()) {
    const j = from[i];
    if (j >= 0 && asWas(i, j)) continue;
    changed.add(i);
    if (j >= 0) pairs.push([old[j].code, c.code]); else chars += c.code.length;
  }
  let cells = changed.size;
  for (const [j, c] of old.entries()) if (!kept.has(j)) { cells++; chars += c.code.length; }
  return { cells, pairs, chars };
}

// How many characters differ, in all, between the texts of each pair, and `plus`: counted by the history
// (web/notebook/history.js changedChars, whose libraries load with it), so while it still opens the texts are held here,
// in memory only, and a batch is written with the number alone.
class Later {
  constructor(pairs, plus) { this.pairs = pairs; this.plus = plus; }
  count(h) { return this.pairs.reduce((n, [from, to]) => n + h.changedChars(from, to), this.plus); }
  toJSON() { return Number.MAX_SAFE_INTEGER; } // (its place in a batch's size, never its text's)
}

/** What changed in a notebook file, now `next`, outside this tab, from one of `versions`: a text it is known to have had, and
 *  maybe a write of this tab's that may have landed since: from the one it differs least from, so no more is put down to
 *  someone else than was surely theirs. One event's fields, if any cell's text or type changed, or cells came, went or
 *  moved (a moved cell is a changed one with no characters: #14046); null if none did; undefined if `next` isn't a notebook.
 *  (`h`: the history, which counts; without it yet, the count is made when the batch is written) */
export function outsideChange(versions, next, h) {
  let current;
  try { current = sources(next); } catch { return undefined; }
  const ways = [];
  for (const text of versions) try { ways.push(compare(sources(text), current)); } catch {}
  if (!ways.length || ways.some((d) => !d.cells)) return null;
  let best = null;
  // (a cell edited the same whichever version it was is counted once: that is the slow part)
  const counts = new Map(), count = (h, [a, b]) => {
    if (!counts.has(b)) counts.set(b, new Map());
    const m = counts.get(b);
    if (!m.has(a)) m.set(a, h.changedChars(a, b));
    return m.get(a);
  };
  const pick = (h) => best ??= ways.map((d) => [d.cells, d.pairs.reduce((n, p) => n + count(h, p), d.chars)]).reduce((x, y) => y[1] < x[1] || (y[1] === x[1] && y[0] < x[0]) ? y : x);
  if (h) return pick(h);
  return [0, 1].map((k) => { const l = new Later([], 0); l.count = (h) => pick(h)[k]; return l; });
}

/** One batch as a journal record: PatchHistory elides unchanged documents, so just one record advances, and the data is
 *  in the patch's meta only, never in versioned cells. */
export function writeInput(h, rec) {
  const doc = h.committed();
  if (!doc) return;
  for (const e of rec.ev) for (const [i, x] of e.entries()) if (x instanceof Later) e[i] = x.count(h);
  const key = { type: "input", id: "latest" };
  const n = (doc.getOne(key)?.n ?? 0) + 1;
  h.journal([{ ...key, n }], { input: true, rec });
}

/** `recorder`: the notebook's HistoryRecorder, or, while its history is still opening, what stands in for it: {env, now(),
 *  writable(), waiting}, the batches kept in `waiting` until there is a history to put them in (#16227). */
export class InputJournal {
  constructor(recorder, root) {
    this.recorder = recorder;
    this.env = recorder.env;
    this.offs = [];
    this.listen(root);
  }

  // (whether it was recorded)
  add(event, type, ...fields) {
    if (this.closed || !this.recorder.writable()) return false;
    const now = Math.trunc(this.recorder.now());
    // Timers may have been throttled. A later event can't stretch this batch.
    if (this.rec && now - this.rec.t0 >= WINDOW_MS) this.flush();
    const entry = [this.rec ? Math.max(0, Math.round((now - this.last) / 10)) : 0, type, ...fields];
    // Cache the common case. No encoding the batch, hashing or storage on
    // each keystroke. Reserve three digits for dt and one comma per entry.
    const [id, count] = fields;
    let size;
    if (typeof count === "number" && fields.length === 2) {
      if (this.kind !== type || this.id !== id) {
        this.kind = type; this.id = id;
        this.base = bytes([999, type, id, 0]);
      }
      size = this.base + String(count).length;
    } else size = bytes(entry) + 1;
    // 64 bytes cover the wrapper including t0 and the largest possible count.
    if (size + 64 > MAX_BYTES) return false;
    if (this.rec && this.size + size > MAX_BYTES) this.flush();
    if (!this.rec) {
      entry[0] = 0;
      this.rec = { v: 1, t0: now, untrusted: 0, ev: [] };
      this.size = 64;
      this.timer = this.env.setTimeout(() => this.flush(), WINDOW_MS);
    }
    this.size += size;
    this.last = now;
    if (event?.isTrusted === false) this.rec.untrusted++;
    this.rec.ev.push(entry);
    return true;
  }

  changed(pairs, plus = 0) {
    const n = new Later(pairs, plus), h = this.recorder.history;
    return h ? n.count(h) : n;
  }

  flush() {
    if (!this.rec) return;
    this.env.clearTimeout(this.timer);
    const rec = this.rec;
    this.rec = null;
    if (this.recorder.history) writeInput(this.recorder.history, rec);
    else this.recorder.waiting.push(rec);
  }

  /** What was typed and isn't in the history yet is forgotten. */
  drop() {
    this.env.clearTimeout(this.timer);
    this.rec = null;
  }

  close() {
    this.closed = true;
    for (const off of this.offs.splice(0)) off();
    this.drop();
  }

  listen(root) {
    const doc = root.ownerDocument;
    const on = (target, name, fn) => {
      target.addEventListener(name, fn, true);
      this.offs.push(() => target.removeEventListener(name, fn, true));
    };
    // The notebook also contains outputs, widgets and stdin prompts. Match
    // the actual cell editor by identity, including a Markdown block's field.
    const editor = (name, fn) => on(root, name, (e) => {
      const ta = e.target, cell = ta.closest?.(".cell")?.cell;
      if (cell && (ta === cell.ta || ta === cell.blocks?.field)) fn(e, cell, ta);
    });
    let before, composing, committed, lastCell, lastOffset;
    const caret = (e, cell, ta, moved) => {
      const pos = offset(ta) + (ta === cell.ta ? 0 : cell.blocks.fieldOffset);
      if (this.caretAt) lastCell = null; // (it was in the new Markdown editor since)
      this.caretAt = null;
      if (moved && (lastCell !== cell || lastOffset !== pos)) this.add(e, "cursor", cell.id, pos);
      lastCell = cell; lastOffset = pos;
    };
    editor("beforeinput", (e, cell, ta) => {
      before = e.data == null ? { ta, length: ta.value.length, selected: ta.selectionEnd - ta.selectionStart } : null;
    });
    editor("compositionstart", (e, cell, ta) => { composing = ta; committed = null; });
    editor("compositionend", (e, cell, ta) => {
      composing = null;
      committed = e.data ? ta : null;
      if (e.data) this.add(e, "insertCompositionText", cell.id, e.data.length);
      caret(e, cell, ta, false);
    });
    editor("input", (e, cell, ta) => {
      const was = before;
      before = null;
      // The Markdown editor mirrors changes to a plain Event on its backing
      // textarea. Only the field's own InputEvent is an edit.
      if (!e.inputType) return;
      caret(e, cell, ta, false);
      if (e.isComposing || ta === composing) return;
      // Some engines also send the final input after compositionend.
      const duplicate = committed === ta && (e.inputType === "insertFromComposition" || e.inputType === "insertCompositionText");
      committed = null;
      if (duplicate) return;
      let chars = e.data?.length;
      if (chars == null || e.inputType.startsWith("delete")) {
        const delta = ta.value.length - (was?.ta === ta ? was.length : cell.version.text.length);
        const selected = was?.ta === ta ? was.selected : 0;
        chars = e.inputType.startsWith("delete") ? Math.abs(delta) : Math.abs(delta + selected);
      }
      this.add(e, ta === this.completing ? "completion" : e.inputType, cell.id, chars);
    });
    // BlockEditor consumes paste itself with setRangeText (no input event).
    editor("paste", (e, cell, ta) => {
      if (ta !== cell.blocks?.field || e.defaultPrevented) return;
      const n = (e.clipboardData?.getData("text/plain") ?? "").replace(/\r\n?/g, "\n").length;
      this.add(e, "insertFromPaste", cell.id, n);
      lastCell = cell; lastOffset = cell.blocks.fieldOffset + ta.selectionStart + n;
    });
    editor("selectionchange", (e, cell, ta) => {
      if (doc.activeElement === ta && ta !== composing) caret(e, cell, ta, true);
    });
    on(root, "focusin", (e) => { if (!root.contains(e.relatedTarget)) this.add(e, "focus"); });
    editor("focusin", (e, cell, ta) => caret(e, cell, ta, true));
    on(root, "focusout", (e) => { if (!root.contains(e.relatedTarget)) this.add(e, "blur"); });
    on(doc, "visibilitychange", (e) => this.add(e, doc.hidden ? "hidden" : "visible"));
  }

  agent(name, id, from, to) {
    // (counted as the editor holds the text: its line endings normalized to \n, as a paste's are)
    const lf = (s) => String(s).replace(/\r\n?/g, "\n");
    this.add(null, "agent:" + name, id, this.changed([[lf(from), lf(to)]]));
  }

  // (the block editor's own keys, which change the text with no input event: a block split, joined or unmarked, #16224)
  blockKey(e, id, from, to) {
    if (from === to) return;
    const type = to.length < from.length ? (e.key === "Delete" ? "deleteContentForward" : "deleteContentBackward") : "insertParagraph";
    this.add(e, type, id, this.changed([[from, to]]));
  }

  // (the new Markdown editor (web/notebook/md-editor.ts), which has no field: a change of its text, and its caret)
  typed({ e, type, chars }, id, at) { if (type) this.add(e, type, id, chars); this.caretAt = id + ":" + at; }
  moved(e, id, at) { if (this.caretAt !== (this.caretAt = id + ":" + at)) this.add(e, "cursor", id, at); }

  // (a copied or cut cell pasted as a cell: its text, as pasted text is counted, #14045)
  pasteCell(e, id, text) { if (text) this.add(e, "insertFromPaste", id, text.length); }

  // (`sent`: the run as it was sent, {mode, source}: its language says which runtime's error shapes its output can
  //  hold, whatever the page shows by the time it ends)
  run(cell, failed, sent = {}) {
    if (this.closed) return;
    const lines = new Set();
    if (failed) for (const el of cell.out.querySelectorAll("pre.txt")) {
      if (el.sbKind !== "error" && !el.querySelector(".e")) continue;
      for (const n of errorLines(el, { mode: sent?.mode ?? null, source: sent?.source ?? "", typed: sent?.typed ?? sent?.source ?? "" })) lines.add(n);
    }
    this.add(null, "run", cell.id, [...lines]);
  }

  /** An outside change (outsideChange). -> whether it was recorded */
  outside(change) { return this.add(null, "outside", ...change, "outside Sagebrush (author unknown)"); }
}
