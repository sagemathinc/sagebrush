// Notebook documents (web/notebook/types.ts NotebookDoc) to and from .ipynb
// (nbformat 4.5, with cell ids) and .py/.sage/.m files with "# %%" cells
// (MATLAB's own "%%" sections in a MATLAB .m file).

import { isMarimo, fromMarimo } from "./marimo.js";
import { looksLikeMagma } from "../../src/m-file.ts";
import { parseNotebook, putNumbers, unmark } from "../../src/exact-json.ts";
import { joinText, cellId, modeOf, cellOf, checkVersion, versionOf, FALLBACK_BASE } from "./nbformat.js";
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
  const mdOf = (o) => putNumbers({ metadata: o.metadata ?? {} }).metadata, md = mdOf(doc);
  // (a notebook that names its kernel or its language, not changed here: left as it was. One that names no kernel gets
  // none, as in Jupyter: a kernelspec of Sagebrush's could name another language than it does)
  const same = (md.kernelspec || typeof md.language_info?.name === "string") && modeOf(md) === doc.mode;
  const spec = KERNELSPEC[doc.mode] ?? KERNELSPEC.python;
  // (a fallback runtime's notebook: the standard kernelspec, which Jupyter opens, and Sagebrush's own note of the
  //  runtime chosen, which Sagebrush reopens it in: nbformat.js modeOf)
  const { mode: _was, ...sbRest } = md.sagebrush ?? {};
  const sb = Object.hasOwn(FALLBACK_BASE, doc.mode) ? { ...sbRest, mode: doc.mode } : sbRest;
  const { sagebrush: _sb, ...rest } = md;
  const metadata = {
    ...rest,
    // (nothing of Sagebrush's left: no note at all, never the old one)
    ...(Object.keys(sb).length ? { sagebrush: sb } : {}),
    ...(same && !md.kernelspec ? {} : { kernelspec: same ? md.kernelspec : spec }),
    language_info: same && md.language_info ? md.language_info : { name: spec.language },
  };
  const cell = (c) => {
    const base = { id: c.id, metadata: mdOf(c), source: toLines(c.code) };
    if (c.type === "markdown" || c.type === "raw") {
      return { cell_type: c.type, ...base, ...(c.attachments ? { attachments: c.attachments } : {}) };
    }
    // (its last run time, in Sagebrush's namespace of the cell's metadata)
    if (c.ms != null) base.metadata = { ...base.metadata, sagebrush: { ...(base.metadata.sagebrush ?? {}), ms: c.ms } };
    // snapshot() supplies code positions for reactive cells and their results. Classic and imported
    // documents can have different counts on the cell and each result, which round-trip independently.
    return { cell_type: "code", ...base, execution_count: c.n == null ? null : +c.n, outputs: (c.outputs ?? []).map((o) => (o = putNumbers(o), o.output_type === "stream" ? { ...o, text: toLines(o.text) } : o)) };
  };
  return { cells: doc.cells.map(cell), metadata, nbformat: 4, nbformat_minor: Math.max(5, +doc.nbformat_minor || 0) };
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
  const unescape = (l) => (lang !== "matlab" && /^ +%%(?=\s|$)/.test(l) ? l.slice(1) : l);
  // (in a Markdown or raw cell, a "# %%time" line right after another of its lines is the cell's text, as jupytext reads
  // it, not a marker; after a blank line, or with a space after "%%", it is one)
  let prev = "";
  const cells = [];
  let cur = { code: "" };
  for (const line of lines) {
    const m = marker.exec(line), after = prev;
    prev = line;
    if (m && lang !== "matlab" && cur.type && after !== "" && m[1] && !/^\s/.test(m[1])) { cur.code += unescape(line.replace(comment, "")) + "\n"; continue; }
    if (m) {
      if (cur.code.trim() || cur.marked || cells.length) cells.push(cur);
      cur = /\[markdown\]|\[md\]/.test(m[1]) ? { type: "markdown", code: "" } : /\[raw\]/.test(m[1]) ? { type: "raw", code: "" } : { code: "" };
      cur.marked = true;
      if (lang === "matlab" && !cur.type && m[1].trim()) cur.code = "% " + m[1].trim() + "\n";
    } else cur.code += (cur.type ? unescape(line.replace(comment, "")) : line) + "\n";
  }
  cells.push(cur);
  for (const c of cells) { c.code = c.code.replace(/\n+$/, "").replace(/^\n+/, ""); c.id = cellId(); }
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
  const esc = (l) => (!matlab && /^ *%%(?=\s|$)/.test(l) ? " " + l : l);
  const commented = (code) => code.split("\n").map((l) => (l ? cm + " " + esc(l) : cm)).join("\n");
  // (a "#!" line fromFile read, or a notebook's jupytext "executable", first, as jupytext writes it; only if one line)
  const x = cm === "#" ? doc.metadata?.jupytext?.executable : undefined;
  const head = typeof x === "string" && !/[\r\n]/.test(x) ? `#!${x}\n` : "";
  return head + doc.cells.map((c) => (c.type === "markdown" || c.type === "raw" ? `${mark} [${c.type}]\n` + commented(c.code) : mark + "\n" + c.code)).join("\n\n") + "\n";
}
