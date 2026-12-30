// Notebook documents (web/notebook/types.ts NotebookDoc) to and from .ipynb
// (nbformat 4.5, with cell ids) and .py/.sage/.m files with "# %%" cells
// (MATLAB's own "%%" sections in a MATLAB .m file).

import { isMarimo, fromMarimo } from "./marimo.js";
import { looksLikeMagma } from "../../src/m-file.ts";
import { parseNotebook, putNumbers, unmark, versionAttachments } from "../../src/exact-json.ts";
import { joinText, cellId, modeOf, cellOf, sourceOf, isObject, checkVersion, versionOf, FALLBACK_BASE } from "./nbformat.js";
export { joinText, cellId };
export { LINK_MODES, linkMode } from "./nbformat.js";
const lines = (t) => t.split(/(?<=\n)/);

const KERNELSPEC = {
  python: { name: "python3", display_name: "Python 3", language: "python" },
  sage: { name: "sagemath", display_name: "SageMath", language: "sage" },
  magma: { name: "magma", display_name: "Magma", language: "magma" },
  matlab: { name: "matlab", display_name: "MATLAB", language: "matlab" },
  r: { name: "ir", display_name: "R", language: "R" },
  // (the fallback runtimes, fallback-kernel.js: standard Python, R and Octave, as other tools know them)
  cpython: { name: "python3", display_name: "Python 3", language: "python" },
  gnur: { name: "ir", display_name: "R", language: "R" },
  octave: { name: "octave", display_name: "Octave", language: "octave" },
};
/** The .ipynb text of a document.  What Sagebrush does not use (notebook and
 * cell metadata: widgets, tags, ...; raw cells) is written back as it was
 * read; the kernelspec is the original one unless the mode changed. */
export function toIpynb(doc) {
  return unmark(JSON.stringify(ipynbObject(doc), null, 1));
}

/** The .ipynb's JSON value, which toIpynb writes with one space of indent.  `toLines` makes a text (a string, or
 * an array of strings joined) into its list of lines: the export (web/workspace/export/stream.ts) passes one that
 * splits lazily, as it writes, so that a large output never splits in one piece of work.  A number JSON doesn't keep
 * (src/exact-json.ts) is a marked string in it, for unmark. */
export function ipynbObject(doc, toLines = (t) => lines(joinText(t))) {
  const kept = (o) => putNumbers({ metadata: o.metadata ?? {}, attachments: o.attachments }), md = kept(doc).metadata;
  // (a notebook that names its kernel or its language, not changed here: left as it was. One that names no kernel gets
  // none, as in Jupyter: a kernelspec of Sagebrush's could name another language than it does)
  const same = (md.kernelspec || typeof md.language_info?.name === "string") && modeOf(md) === doc.mode;
  const spec = KERNELSPEC[doc.mode] ?? KERNELSPEC.python;
  // (a fallback runtime's notebook: the standard kernelspec, which Jupyter opens, and Sagebrush's own note of the
  //  runtime chosen, which Sagebrush reopens it in: nbformat.js modeOf)
  const { mode: _was, ...sbRest } = isObject(md.sagebrush) ? md.sagebrush : {};
  const sb = Object.hasOwn(FALLBACK_BASE, doc.mode) ? { ...sbRest, mode: doc.mode } : sbRest;
  const { sagebrush: _sb, ...rest } = md;
  const metadata = {
    ...rest,
    // (nothing of Sagebrush's left: no note at all, never the old one; a file's own that never held one, as it was)
    ...(Object.keys(sb).length ? { sagebrush: sb } : Object.hasOwn(md, "sagebrush") && !_was ? { sagebrush: md.sagebrush } : {}),
    ...(same && !md.kernelspec ? {} : { kernelspec: same ? md.kernelspec : spec }),
    language_info: same && md.language_info ? md.language_info : { name: spec.language },
  };
  const cell = (c) => {
    // (its line ends as its file has them, if it wasn't changed)
    const { source, metadata: own } = sourceOf(c), { metadata, attachments: now } = kept({ metadata: own, attachments: c.attachments });
    const attachments = c.numbers ? versionAttachments(c) : now; // (one from a version of its history)
    const base = { id: c.id, metadata, source: toLines(source) };
    if (c.type === "markdown" || c.type === "raw") return { cell_type: c.type, ...base, ...(attachments ? { attachments } : {}) };
    // (its last run time, in Sagebrush's namespace of the cell's metadata)
    // (not in place of a file's own there that says nothing of Sagebrush's: null, {} or no object)
    const { sagebrush: note } = base.metadata;
    if (c.ms != null && (note === undefined || (isObject(note) && Object.keys(note).length))) base.metadata = { ...base.metadata, sagebrush: { ...note, ms: c.ms } };
    // snapshot() supplies code positions for reactive cells and their results. Classic and imported
    // documents can have different counts on the cell and each result, which round-trip independently.
    return { cell_type: "code", ...base, execution_count: c.n == null ? null : +c.n, outputs: (c.outputs ?? []).map((o) => (o = putNumbers(o), o.output_type === "stream" ? { ...o, text: toLines(o.text) } : o)) };
  };
  return { cells: doc.cells.map(cell), metadata, nbformat: 4, nbformat_minor: Math.max(5, +doc.nbformat_minor || 0) };
}

// IPython's cell magics (and R's and Cython's): "# %%time" in a .py file is one, commented so that the file runs as
// Python, and never the marker of a new cell (jupytext 1.18.1); any other word after "# %%" is a cell's title
const MAGIC = /^(?:# ?)*%%(?:bash|capture|code_wrap|cython|debug|file|html|HTML|javascript|js|latex|markdown|mypy|perl|prun|pypy|python|python2|python3|R|ruby|script|sh|sql|svg|SVG|sx|system|time|timeit|writefile)(?=\s|$)/;
// What follows "# %%" on a cell's first line, as jupytext 1.18.1 reads it: its title, up to the options (from the word
// before the first "=", or from the first "{" if that comes first; they aren't kept), its type, named in the title, and
// its depth, the "%" the rest starts with ("# %%% Setup": 1)
function heading(rest) {
  const text = rest.trim(), curly = text.indexOf("{"), equal = text.indexOf("=");
  let title;
  if (curly >= 0 && !(equal >= 0 && equal < curly)) title = text.slice(0, curly).trim();
  else {
    const words = (equal >= 0 ? text.slice(0, equal) : text).split(" ");
    if (equal >= 0) { while (words.length && !words.at(-1)) words.pop(); words.pop(); }
    while (words.length && (!words.at(-1).trim() || words.at(-1).startsWith("."))) words.pop();
    title = words.join(" ");
  }
  const kind = ["markdown", "raw", "md"].find((k) => title.includes(`[${k}]`));
  if (kind) title = title.replaceAll(`[${kind}]`, "").trim();
  const depth = /^%*/.exec(title)[0].length;
  if (depth) title = title.slice(depth).trim();
  return { type: kind && (kind === "raw" ? "raw" : "markdown"), title, depth };
}

/** Whether a text is a notebook file's, for a file whose name doesn't say: as fromFile reads one (NaN in it, and
 *  nbformat 1, which names no version, too). Worksheets alone may be a spreadsheet's: they say a version, or have cells. */
export function isNotebookText(text) {
  if (!/^\s*\{/.test(text)) return false;
  try {
    const j = parseNotebook(text);
    if (typeof versionOf(j) !== "number") return false;
    return Array.isArray(j.cells) || (Array.isArray(j.worksheets) && (j.nbformat != null || j.worksheets.some((w) => Array.isArray(w?.cells))));
  } catch { return false; }
}
/** The language a .py opens in from a notebook in `mode`: that one if it is a Python (`cpython`: whether CPython runs
 * here), else Python. A .py never opens in another language: x = 3^2 is 1 in Python, 9 in MATLAB. */
export const pyMode = (mode, cpython = true) => (mode === "sage" || (mode === "cpython" && cpython) ? mode : "python");
/** A document from a file's name and text; `mode` for files that do not say (for a .py, only which Python: pyMode). */
export function fromFile(name, text, mode = "python") {
  const base = name.replace(/\.[^.]*$/, "");
  if (/\.ipynb$/i.test(name)) {
    const j = parseNotebook(text);
    if (!j || typeof j !== "object" || !(Array.isArray(j.cells) || Array.isArray(j.worksheets))) throw new Error(`${name} is not a Jupyter notebook`);
    checkVersion(j.nbformat);
    // nbformat 3: the cells of every worksheet, in order (not only the first)
    // (and its outputs as nbformat 4's: the document is exported as 4)
    const v = versionOf(j), v3 = v < 4 ? v : 0;
    const cells = (j.cells ?? (j.worksheets ?? []).flatMap((w) => w?.cells ?? [])).map((c) => cellOf(c, v3));
    const extra = j.metadata && Object.keys(j.metadata).length ? { metadata: j.metadata } : {};
    return { name: base, mode: modeOf(j.metadata), cells, ...extra, ...(j.nbformat === 4 && j.nbformat_minor > 5 ? { nbformat_minor: j.nbformat_minor } : {}) };
  }
  // a marimo notebook (web/notebook/marimo.js)
  if (/\.py$/i.test(name) && isMarimo(text)) return fromMarimo(name, text, cellId);
  // "# %%" starts a cell, "# %% [markdown]" a Markdown cell whose lines are comments (jupytext);
  // in Magma (.mag, or .m with := or "// %%"), "// %%" and "//" comments; in MATLAB (.m),
  // MATLAB's own sections: "%%" (its title, if any, a comment heading the cell), "%" comments.
  // Windows line ends read as "\n"; a jupytext header ("# ---" to "# ---", comments naming "jupyter:") is metadata,
  // not a cell; a cell a marker starts is kept even if empty, as jupytext keeps it
  text = text.replace(/\r\n?/g, "\n");
  const lang = /\.sage$/i.test(name) ? "sage" : /\.mag$/i.test(name) ? "magma" : /\.r$/i.test(name) ? "r"
    : /\.m$/i.test(name) ? (/^\/\/ ?%%/m.test(text) || looksLikeMagma(text) ? "magma" : "matlab") : /\.py$/i.test(name) ? pyMode(mode) : mode;
  const marker = lang === "matlab" ? /^%%(.*)$/ : lang === "magma" ? /^(?:#|\/\/) ?%%(.*)$/ : /^# ?%%(.*)$/;
  const comment = lang === "matlab" ? /^% ?/ : lang === "magma" ? /^(?:#|\/\/) ?/ : /^# ?/;
  let lines = text.split("\n");
  // a "#!" first line is notebook metadata (jupytext's "executable"), not a cell; toScript writes it back.  (A coding line is the cell's, as before: never metadata, never written by
  // toScript, which writes UTF-8 whatever a line declared)
  const jupytext = {};
  if (lang !== "matlab" && lang !== "magma" && /^#!/.test(lines[0])) jupytext.executable = lines.shift().slice(2);
  // (after a "#!" line the header is the first cell's text, as before #6136: its YAML (formats, kernelspec) isn't read into
  //  the notebook's metadata, so dropping it would lose them; Codex on #10612)
  if (lang !== "matlab" && lang !== "magma" && !("executable" in jupytext) && /^# ---\s*$/.test(lines[0])) {
    const end = lines.findIndex((l, i) => i > 0 && /^# ---\s*$/.test(l));
    // (jupytext's: its YAML names "jupyter:"; any other "# ---" block (a licence banner) is the script's own)
    if (end > 0 && lines.slice(1, end).every((l) => /^#/.test(l)) && lines.slice(1, end).some((l) => /^# ?jupyter:\s*$/.test(l))) lines = lines.slice(end + 1);
  }
  // (a Markdown or raw line "%%" toScript wrote as "#  %%", so that it does not read as a marker: one space less)
  const unescape = (l) => (lang !== "matlab" && /^ +%%(?:%*\s|$)/.test(l) ? l.slice(1) : l);
  // (in a Markdown or raw cell, a "# %%time" line right after another of its lines is the cell's text, as jupytext reads
  // it, not a marker; after a blank line, or with a space after "%%", it is one, but never a cell magic's, MAGIC)
  let prev = "";
  const script = lang !== "matlab" && lang !== "magma";
  const cells = [];
  let cur = { code: "" };
  for (const line of lines) {
    const magic = script && MAGIC.test(line.replace(comment, "")) && line.replace(comment, "");
    // ("# %%!ls" is neither a marker nor uncommented, as in jupytext)
    // (nor is "# %%%" alone a marker there: a depth has a title or a space after it)
    const m = magic || (script && /^# ?%%!/.test(line)) || (lang !== "matlab" && comment.test(line) && /^%%%+$/.test(line.replace(comment, ""))) ? null : marker.exec(line), after = prev;
    prev = line;
    if (magic !== false && !cur.type) {
      // (at the top of a Python cell it is the cell's magic, or, commented once more, that comment (toScript))
      cur.code += (lang !== "r" && /^# ?/.test(line) && !cur.code.trim() ? magic : line) + "\n";
      continue;
    }
    if (m && lang !== "matlab" && cur.type && after !== "" && m[1] && !/^%*(?:\s|$)/.test(m[1])) { cur.code += unescape(line.replace(comment, "")) + "\n"; continue; }
    if (m) {
      if (cur.code.trim() || cur.marked || cells.length) cells.push(cur);
      const { type, title, depth } = heading(m[1]);
      cur = type ? { type, code: "" } : { code: "" };
      cur.marked = true;
      // (its title and depth kept as jupytext keeps them, metadata.title and cell_depth, and written back by toScript)
      if (lang !== "matlab" && (title || depth)) cur.metadata = { ...(title ? { title } : {}), ...(depth ? { cell_depth: depth } : {}) };
      if (lang === "matlab" && !cur.type && m[1].trim()) cur.code = "% " + m[1].trim() + "\n";
    } else cur.code += (cur.type ? unescape(line.replace(comment, "")) : line) + "\n";
  }
  cells.push(cur);
  // (its last line ends counted from the end: /\n+$/ begins again at every line end of a long run that isn't the end)
  for (const c of cells) {
    let end = c.code.length;
    while (end && c.code[end - 1] === "\n") end--;
    c.code = c.code.slice(0, end).replace(/^\n+/, "");
    c.id = cellId();
  }
  const kept = cells.filter((c, i) => c.code || c.marked || i === 0);
  for (const c of kept) delete c.marked;
  return { name: base, mode: lang, cells: kept, ...(Object.keys(jupytext).length ? { metadata: { jupytext } } : {}) };
}

/** A script's file for a notebook of `mode`: its extension and type (the extension fromFile reads back as that
 * mode: .sage Sage, .m MATLAB or Magma, .R R, .py Python). */
export function scriptFile(mode) {
  if (mode === "sage") return { ext: ".sage", type: "text/x-python" };
  if (mode === "magma" || mode === "matlab" || mode === "octave") return { ext: ".m", type: "text/plain" };
  if (mode === "r" || mode === "gnur") return { ext: ".R", type: "text/plain" };
  return { ext: ".py", type: "text/x-python" };
}

/** The cells as a script: "# %%" cells, Markdown and raw cells as comments (jupytext's percent
 * format; in MATLAB, "%%" sections and "%" comments, as jupytext writes MATLAB). */
export function toScript(doc) {
  const matlab = doc.mode === "matlab" || doc.mode === "octave";
  const cm = doc.mode === "magma" ? "//" : matlab ? "%" : "#";
  const mark = matlab ? "%%" : cm + " %%";
  // (a Markdown or raw line "%%" or "%% x" (or " %%", ...) gets one more space: "# %%" would read back as a marker,
  // "#  %%" does not, and fromFile takes the space off again; jupytext 1.18.1, which reads "#  %%" as a marker, loses
  // such a line either way; "%%time", "%%[x]" or "\%%" is written as it is, and fromFile reads it, after the cell's
  // other lines, as text)
  const esc = (l) => (!matlab && /^ *%%(?:%*\s|$)/.test(l) ? " " + l : l);
  const commented = (code) => code.split("\n").map((l) => (l ? cm + " " + esc(l) : cm)).join("\n");
  // (a "#!" line fromFile read, or a notebook's jupytext "executable", first, as jupytext writes it; only if one line)
  // (a cell's magic, "%%time" on its first line, is commented, as jupytext writes it, so that the file runs as Python; a
  // comment "# %%time" there gets one more "# ": alone, it reads back as the magic itself)
  const python = cm === "#" && doc.mode !== "r" && doc.mode !== "gnur";
  const coded = (code) => (python ? code.replace(/^(?:[ \t]*(?:\r\n?|\n))*/, (blank, at, all) => (MAGIC.test(all.slice(blank.length)) ? `${blank}# ` : blank)) : code);
  const x = cm === "#" ? doc.metadata?.jupytext?.executable : undefined;
  const head = typeof x === "string" && !/[\r\n]/.test(x) ? `#!${x}\n` : "";
  // (a title that would read back as something else, as over two lines or naming a cell type, is left out)
  const titled = (c) => {
    if (matlab) return mark;
    const { title, cell_depth: depth } = c.metadata ?? {}, type = c.type === "markdown" || c.type === "raw" ? c.type : undefined;
    // (jupytext reads "# %%%" alone as text: a depth only before a title or a type)
    const deep = mark + (Number.isInteger(depth) && depth > 0 && depth < 10 ? "%".repeat(depth) : ""), bare = type ? deep : mark;
    if (typeof title !== "string" || /[\r\n\v\f\x1c-\x1e\x85\u2028\u2029]/.test(title)) return bare;
    const t = title.trim(), down = deep.length - mark.length, back = heading(`${"%".repeat(down)} ${t}${type ? ` [${type}]` : ""}`);
    return t && back.title === t && back.type === type && back.depth === down ? `${deep} ${t}` : bare;
  };
  const text = doc.cells.map((c) => (c.type === "markdown" || c.type === "raw" ? `${titled(c)} [${c.type}]\n` + commented(c.code) : titled(c) + "\n" + coded(c.code))).join("\n\n") + "\n";
  // (Python reads "coding: latin-1" in a comment on a file's first two lines as its encoding: a title that says so goes
  // after them)
  const declares = python && /^#.*?coding[:=][ \t]*[-\w.]/.test(text.slice(0, text.indexOf("\n")));
  return head + (declares ? (head ? "\n" : "\n\n") : "") + text;
}
