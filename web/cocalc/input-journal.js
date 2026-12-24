// One batch per open, writable project notebook. Only counts, ids and event
// kinds cross the editor boundary. In particular, never queue an InputEvent.
import { joinText, withCellIds } from "../notebook/nbformat.js";
import { parseExact } from "../../src/exact-json.ts";
import { leadingLines } from "../../src/leading-lines.ts";

// Compare disk with disk. Older notebooks can lack ids. Give those cells
// stable positional ids for this comparison only, as the workspace does.
function sources(text) {
  const doc = parseExact(text);
  const cells = doc.cells ?? doc.worksheets.flatMap((w) => w.cells ?? []);
  return withCellIds("", cells).map((c) => ({ id: c.id, type: c.cell_type, code: String(joinText(c.source ?? c.input)) }));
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

export class InputJournal {
  constructor(recorder, root) {
    this.recorder = recorder;
    this.env = recorder.env;
    this.offs = [];
    this.listen(root);
  }

  add(event, type, ...fields) {
    if (this.closed || !this.recorder.writable()) return;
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
    if (size + 64 > MAX_BYTES) return;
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
  }

  flush() {
    if (!this.rec) return;
    this.env.clearTimeout(this.timer);
    const rec = this.rec;
    this.rec = null;
    // PatchHistory elides unchanged documents. Advance just one journal
    // record, keeping the data in meta only, never in versioned cells.
    const h = this.recorder.history, doc = h.committed();
    if (!doc) return;
    const key = { type: "input", id: "latest" };
    const n = (doc.getOne(key)?.n ?? 0) + 1;
    h.journal([{ ...key, n }], { input: true, rec });
  }

  close() {
    this.closed = true;
    for (const off of this.offs.splice(0)) off();
    this.env.clearTimeout(this.timer);
    this.rec = null;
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
    this.add(null, "agent:" + name, id, this.recorder.history.changedChars(lf(from), lf(to)));
  }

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

  outside(previous, next) {
    let old, current;
    try {
      old = new Map(sources(previous).map((c) => [c.id, c]));
      current = sources(next);
    } catch { return; } // A disk version unreadable as a notebook.

    let cells = 0, chars = 0;
    for (const c of current) {
      const was = old.get(c.id);
      old.delete(c.id);
      if (was && was.code === c.code && was.type === c.type) continue;
      cells++;
      chars += was ? this.recorder.history.changedChars(was.code, c.code) : c.code.length;
    }
    for (const c of old.values()) { cells++; chars += c.code.length; }
    if (cells) this.add(null, "outside", cells, chars, "outside Sagebrush (author unknown)");
  }
}
