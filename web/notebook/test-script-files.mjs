// ci: web-runner order=372 runner=bun
// A notebook as a script and back (ipynb.js fromFile, toScript, scriptFile), by its mode: the file each mode downloads
// as (its extension and type) is the one that opens again in that mode, and the workspace offers to open it as a
// notebook (paths.ts openableAs).  R: a .R or .r script opens in R ("# %%" cells, as jupytext writes R), and an R
// notebook downloads as .R, never as Python's .py.
//   bun web/notebook/test-script-files.mjs
import { fromFile, pyMode, toScript, scriptFile, toIpynb } from "./ipynb.js";
import { openableAs } from "../workspace/paths.ts";

let checks = 0;
const fails = [];
const check = (ok, what) => { checks++; if (!ok) fails.push(what); };
const J = JSON.stringify;

// (an R script: two cells, the second after a Markdown cell)
const R = "x <- 2L\n\n# %% [markdown]\n# The next value\n\n# %%\nprint(x+1L)\n";
for (const name of ["a.R", "a.r"]) {
  const d = fromFile(name, R, "python");
  check(d.mode === "r", `${name} opens in R, not the page's mode: ${d.mode}`);
  check(J(d.cells.map((c) => [c.type ?? "code", c.code])) === J([["code", "x <- 2L"], ["markdown", "The next value"], ["code", "print(x+1L)"]]), `${name}: its cells: ${J(d.cells)}`);
  check(openableAs(name) === "notebook", `the workspace opens ${name} as a notebook: ${openableAs(name)}`);
}
// (a .py opened from a notebook in any language: Python, or the Python shown; the other files as before)
for (const [from, to] of [["python", "python"], ["sage", "sage"], ["cpython", "cpython"], ["matlab", "python"], ["octave", "python"], ["magma", "python"], ["r", "python"], ["gnur", "python"], [undefined, "python"]]) {
  for (const name of ["foo.py", "FOO.PY"]) {
    const d = fromFile(name, "x = 1\n\n# %%\nx = 3^2\n", from);
    check(d.mode === to && J(d.cells.map((c) => c.code)) === J(["x = 1", "x = 3^2"]), `${name} from ${from} opens in ${to}: ${J(d)}`);
  }
  const nb = JSON.stringify({ cells: [], metadata: { kernelspec: { name: "matlab" } }, nbformat: 4, nbformat_minor: 5 });
  check(J([fromFile("a.ipynb", nb, from).mode, fromFile("a.sage", "1", from).mode, fromFile("a.txt", "1", from).mode]) === J(["matlab", "sage", from ?? "python"]), `other files from ${from} open as before`);
}
check(pyMode("cpython", false) === "python" && pyMode("sage", false) === "sage", "where CPython doesn't run, a .py from a CPython notebook opens in Python");
// (each mode's script file: opened again, the same mode and cells)
const cells = [{ id: "a", code: "1 + 1" }, { id: "b", type: "markdown", code: "Notes" }];
for (const mode of ["python", "sage", "matlab", "magma", "r"]) {
  const f = scriptFile(mode);
  const back = fromFile("nb" + f.ext, toScript({ mode, cells }), "python");
  check(back.mode === mode && J(back.cells.map((c) => [c.type ?? "code", c.code])) === J([["code", "1 + 1"], ["markdown", "Notes"]]), `a ${mode} notebook's script (${f.ext}) opens again in ${mode}: ${back.mode} ${J(back.cells)}`);
  check(openableAs("nb" + f.ext) === "notebook", `the workspace opens ${f.ext} as a notebook`);
}
// (as jupytext 1.18.1 reads R:percent: Windows line ends; "// %%" in R is code, not a marker; its "# ---" header is
// metadata, not a cell; a cell a marker starts is kept even if empty)
const kinds = (d) => J(d.cells.map((c) => [c.type ?? "code", c.code]));
const three = J([["code", "x <- 2L"], ["markdown", "Notes"], ["code", "print(x+1L)"]]);
check(kinds(fromFile("w.R", "# %%\r\nx <- 2L\r\n\r\n# %% [markdown]\r\n# Notes\r\n\r\n# %%\r\nprint(x+1L)\r\n", "python")) === three, "a .R with Windows line ends: its three cells");
const str = { mode: "r", cells: [{ id: "a", code: 's <- "first\n// %%\nlast"' }, { id: "b", code: "print(s)" }] };
check(kinds(fromFile("s.R", toScript(str), "python")) === J([["code", 's <- "first\n// %%\nlast"'], ["code", "print(s)"]]), "an R string holding \"// %%\": the cell kept whole, downloaded and opened again");
const header = "# ---\n# jupyter:\n#   jupytext:\n#     text_representation:\n#       extension: .R\n#       format_name: percent\n#       format_version: '1.3'\n#       jupytext_version: 1.18.1\n#   kernelspec:\n#     display_name: R\n#     language: R\n#     name: ir\n# ---\n\n";
check(kinds(fromFile("h.R", header + "# %%\nx <- 2L\n\n# %% [markdown]\n# Notes\n\n# %%\nprint(x+1L)\n", "python")) === three, "jupytext's header is not a cell");
// (a "# ---" block that isn't jupytext's (a licence banner, no "jupyter:") is the script's own: kept, and downloaded again)
const banner = "# ---\n# SPDX-License-Identifier: MIT\n# ---\nprint(3)\n";
const lic = fromFile("license.py", banner, "python");
check(kinds(lic) === J([["code", "# ---\n# SPDX-License-Identifier: MIT\n# ---\nprint(3)"]]), "a licence banner in \"# ---\" lines is kept: " + kinds(lic));
check(toScript(lic) === "# %%\n" + banner, "...and downloaded again: " + J(toScript(lic)));
const empties = { mode: "r", cells: [{ id: "a", code: "x <- 2L" }, { id: "b", code: "" }, { id: "c", type: "markdown", code: "" }, { id: "d", type: "raw", code: "" }, { id: "e", code: "print(x)" }] };
check(kinds(fromFile("e.R", toScript(empties), "python")) === J([["code", "x <- 2L"], ["code", ""], ["markdown", ""], ["raw", ""], ["code", "print(x)"]]), "empty cells kept, downloaded and opened again: " + kinds(fromFile("e.R", toScript(empties), "python")));
check(kinds(fromFile("f.R", "# %%\n\n# %%\nx\n", "python")) === J([["code", ""], ["code", "x"]]), "an empty first cell is kept");
// (a Markdown or raw line "%%" or "%% ..." (or " %%") is not a marker: downloaded and opened again, the same cells, in
// every mode; jupytext 1.18.1 loses such a line)
const pct = [{ id: "a", type: "markdown", code: "%%\n# Results\n \\%% kept\n %%\n%%time\n%%[x]" }, { id: "b", type: "raw", code: "%% raw" }, { id: "c", code: "print(3L)" }];
for (const mode of ["python", "sage", "matlab", "magma", "r"]) {
  const back = fromFile("p" + scriptFile(mode).ext, toScript({ mode, cells: pct }), "python");
  check(back.mode === mode && kinds(back) === J([["markdown", "%%\n# Results\n \\%% kept\n %%\n%%time\n%%[x]"], ["raw", "%% raw"], ["code", "print(3L)"]]), `a ${mode} Markdown line "%%": its cells kept: ${kinds(back)}`);
}
// (...written as jupytext 1.18.1 writes and reads what it keeps: "%%time" and "\\%%time" as they are, "%%" with one more space)
check(toScript({ mode: "python", cells: [{ id: "a", type: "markdown", code: "\\%%time\n%%time\n%%\n %%" }] }) === "# %% [markdown]\n# \\%%time\n# %%time\n#  %%\n#   %%\n", "Markdown \"%%\" lines written: " + J(toScript({ mode: "python", cells: [{ id: "a", type: "markdown", code: "\\%%time\n%%time\n%%\n %%" }] })));
check(kinds(fromFile("t.py", "# %% [raw]\n# \\%%time\n", "python")) === J([["raw", "\\%%time"]]), "a raw \"\\%%time\" line, as jupytext reads it: " + kinds(fromFile("t.py", "# %% [raw]\n# \\%%time\n", "python")));
check(kinds(fromFile("t.py", "# %% [markdown]\n# a\n# %%time\n# b\n", "python")) === J([["markdown", "a\n%%time\nb"]]), "\"# %%time\" in a Markdown cell is its text (jupytext): " + kinds(fromFile("t.py", "# %% [markdown]\n# a\n# %%time\n# b\n", "python")));
// (...and what master read stays as it was: an indented "%%[demo]" keeps its indent; "%%[x]" is written as it is (jupytext
// reads it back); a "# %%Setup" marker after a blank line still starts a cell)
const indent = "# %% [markdown]\n# Example\n#\n#     %%[demo]\n";
check(kinds(fromFile("i.py", indent, "python")) === J([["markdown", "Example\n\n    %%[demo]"]]), "an indented Markdown \"%%[demo]\" keeps its four spaces: " + kinds(fromFile("i.py", indent, "python")));
check(toScript({ mode: "python", cells: [{ id: "a", type: "raw", code: "%%[x]" }] }) === "# %% [raw]\n# %%[x]\n", "a raw \"%%[x]\" written as it is: " + J(toScript({ mode: "python", cells: [{ id: "a", type: "raw", code: "%%[x]" }] })));
const titled = "# %%Setup [markdown]\n# Notes\n\n# %%Run\nprint(3)\n";
check(kinds(fromFile("t.py", titled, "python")) === J([["markdown", "Notes"], ["code", "print(3)"]]), "titled markers \"# %%Setup\", \"# %%Run\" still start cells: " + kinds(fromFile("t.py", titled, "python")));
// (#6136, as jupytext 1.18.1 reads it: a "#!" first line is the notebook's metadata ("executable"), not a cell, before
// or without the header; downloaded again, it comes first)
const body = "# %%\nx <- 2L\n\n# %% [markdown]\n# Notes\n\n# %%\nprint(x+1L)\n";
const ir = "# ---\n# jupyter:\n#   kernelspec:\n#     display_name: R\n#     language: R\n#     name: ir\n# ---\n\n";
for (const [name, text, x] of [
  ["sh.R", "#!/usr/bin/env Rscript\n" + ir + body, "/usr/bin/env Rscript"],
  ["sh2.R", "#!/usr/bin/env Rscript\n" + body, "/usr/bin/env Rscript"],
  ["sh.py", "#!/usr/bin/env python\n" + ir + body, "/usr/bin/env python"],
  ["sh.sage", "#!/usr/bin/env sage\n" + body, "/usr/bin/env sage"],
  ["w.R", ("#!/usr/bin/env Rscript\n" + ir + body).replace(/\n/g, "\r\n"), "/usr/bin/env Rscript"],
]) {
  // (a header after it is the first cell's text, kept whole, as before: Codex on #10612)
  const d = fromFile(name, text, "python"), head = text.includes("# jupyter:") ? [["code", ir.trim()]] : [];
  const want = J([...head, ...JSON.parse(three)]);
  check(kinds(d) === want && J(d.metadata) === J({ jupytext: { executable: x } }), `${name}: the "#!" line is metadata, not a cell: ${kinds(d)} ${J(d.metadata)}`);
  check(toScript(d).startsWith("#!" + x + "\n# %%\n" + (head.length ? ir.trim() + "\n\n# %%\n" : "") + "x <- 2L\n") && kinds(fromFile(name, toScript(d), "python")) === want, `${name}: downloaded again, its "#!" line first: ${J(toScript(d))}`);
}
// (Codex's narrow check on #10612: an Rscript "#!" line and a jupytext header with formats and a kernelspec of its own:
// the header's settings are kept, in the script downloaded and in the notebook (as its first cell's text), not dropped)
const custom = "# ---\n# jupyter:\n#   jupytext:\n#     formats: ipynb,R:percent\n#   kernelspec:\n#     display_name: R custom\n#     language: R\n#     name: ir-custom\n# ---\n\n";
const rc = fromFile("rc.R", "#!/usr/bin/env Rscript\n" + custom + body, "python");
check(rc.cells[0].code === custom.trim() && toScript(rc).includes("formats: ipynb,R:percent") && toScript(rc).includes("name: ir-custom")
  && toIpynb(rc).includes("ir-custom") && toIpynb(rc).includes("ipynb,R:percent"), `formats and kernelspec after a "#!" line kept: ${J(rc.cells[0].code)}`);
// (a file without one has no metadata, as before; in MATLAB, "%" comments, no "#!" line is written; nor an executable
// of two lines)
check(fromFile("p.R", body, "python").metadata === undefined, "no \"#!\" line: no metadata");
// (#13783: a commented cell magic is the cell's text, never a new cell's marker (jupytext 1.18.1): at the top of a cell the
// magic itself, further down as written; a word that is no magic is still a title)
for (const [text, want] of [
  ["# %%\n# %%time\nx = 1\n", ["%%time\nx = 1"]], ["# %%time\nx = 1\n", ["%%time\nx = 1"]], ["#%%\n#%%timeit -n 3\nx = 1\n", ["%%timeit -n 3\nx = 1"]],
  ["# %%\nx = 1\n# %%time\ny = 2\n", ["x = 1\n# %%time\ny = 2"]], ["# %%\n# # %%time\nx = 1\n", ["# %%time\nx = 1"]], ["# %%\n%%time\nx = 1\n", ["%%time\nx = 1"]],
  ["# %%\nx = 1\n# %% time\ny = 2\n", ["x = 1", "y = 2"]], ["#%%Load data\nx = 1\n#%%timeline\ny = 2\n", ["x = 1", "y = 2"]], ["# %% [markdown]\n# a\n\n# %%time\n# b\n", ["a\n\n%%time\nb"]],
]) check(J(fromFile("p.py", text, "python").cells.map((c) => c.code)) === J(want), `a commented cell magic read: ${J(text)}: ` + J(fromFile("p.py", text, "python").cells.map((c) => c.code)));
// (#7671: a section's title is kept with its cell, as jupytext does, and written back; so a code cell holding such a line,
// which reads back as two cells, loses none of its text)
for (const [text, want] of [
  ["# %% Load data\nx = 1\n", [["Load data", "x = 1"]]], ["# %%\nx = 1\n\n# %% extra\nx = 2\n", [null, "x = 1"], ["extra", "x = 2"]], ["# %% Notes [markdown]\n# hi\n", [["Notes", "hi"]]],
  ["# %% tags=[\"a\"]\nx = 1\n", [[null, "x = 1"]]], ["# %% x [y]\nx\n", [["x [y]", "x"]]], ["# %% Load  data\nx = 1\n", [["Load  data", "x = 1"]]],
  // (up to the marker's options, wherever the cell's type is)
  ["# %% Load data tags=[\"a\"]\nx = 1\n", [["Load data", "x = 1"]]], ["# %% Load {\"tags\":[\"a\"]}\nx = 1\n", [["Load", "x = 1"]]], ["# %% p-value < 0.05\nx = 1\n", [["p-value < 0.05", "x = 1"]]],
].map(([t, ...w]) => [t, w.length > 1 ? w : w[0]])) {
  const d = fromFile("p.py", text, "python");
  check(J(d.cells.map((c) => [c.metadata?.title ?? null, c.code])) === J(want), `a cell's title read: ${J(text)}: ` + J(d.cells));
  check(/tags/.test(text) || toScript(d) === text, `...and written back: ${J(toScript(d))}`);
}
for (const type of ["markdown", "raw"]) for (const rest of ['{"tags":["a"]}', 'tags=["a"]', ""]) {
  const d = fromFile("p.py", `# %% Notes [${type}] ${rest}\n# hi\n`, "python");
  check(d.cells[0].type === type && d.cells[0].metadata?.title === "Notes" && toScript(d) === `# %% Notes [${type}]\n# hi\n`, `a titled ${type} cell with options stays one: ` + J(toScript(d)));
}
{ // (a nested section's: its depth too)
  const text = "# %%% Setup\nx = 1\n\n# %%%% [markdown]\n# hi\n", d = fromFile("p.py", text, "python");
  check(J(d.cells.map((c) => c.metadata)) === J([{ title: "Setup", cell_depth: 1 }, { cell_depth: 2 }]) && toScript(d) === text, "a nested section's title and depth: " + J([d.cells, toScript(d)]));
  const near = fromFile("p.py", "# %% [markdown]\n# hi\n# %%% Next\nx = 1\n", "python");
  check(J(near.cells.map((c) => c.code)) === J(["hi", "x = 1"]), "one right after a Markdown cell's text starts a cell: " + J(near.cells));
  const said = { mode: "python", cells: [{ id: "a", type: "markdown", code: "a\n%%% b\n%%\n %%% c" }] };
  check(fromFile("p.py", toScript(said), "python").cells.map((c) => c.code).join("|") === said.cells[0].code, "a Markdown line \"%%% b\" stays its text: " + J(toScript(said)));
}
// (a heading as jupytext 1.18.1 reads it: type, title, depth; written, it reads back the same, its options left out)
for (const [head, type, title, depth, back] of [
  ["# %% [markdown] Split train/test=0.8", "markdown", "Split", 0, "# %% Split [markdown]"], ["# %% [raw] Split train/test=0.8", "raw", "Split", 0, "# %% Split [raw]"],
  ["# %% Results [markdown] jupyter/source_hidden=true", "markdown", "Results", 0, "# %% Results [markdown]"], ["# %% Split train/test=0.8", "code", "Split", 0, "# %% Split"],
  ["# %% Split train/test [markdown]", "markdown", "Split train/test", 0], ["# %% [markdown] % Change", "markdown", "Change", 1, "# %%% Change [markdown]"], ["# %%% % Change", "code", "% Change", 1],
  ["# %% Setup .cls @k = 1", "code", "Setup", 0, "# %% Setup"], ["# %% Setup {\"a\": \"b=c\"} [markdown]", "code", "Setup", 0, "# %% Setup"], ["# %% [md] Notes", "markdown", "Notes", 0, "# %% Notes [markdown]"],
]) {
  const text = `${head}\n# hi\n`, c = fromFile("p.py", text, "python").cells, out = toScript(fromFile("p.py", text, "python"));
  check(c.length === 1 && (c[0].type ?? "code") === type && (c[0].metadata?.title ?? "") === title && (c[0].metadata?.cell_depth ?? 0) === depth, `a heading read: ${head}: ` + J(c));
  check(out === `${back ?? head}\n# hi\n`, "...and written: " + J(out));
}
// ("# %%%" alone is text there, so none is written for a cell whose title can't be)
for (const text of ["# %% [markdown]\n# hi\n# %%%\n# bye\n", "# %%\nx = 1\n# %%%%\ny = 2\n"]) {
  const d = fromFile("p.py", text, "python");
  check(d.cells.length === 1 && toScript(d) === text, "a line of \"%\" alone starts no cell: " + J([d.cells, toScript(d)]));
}
for (const [title, want] of [["Setup ", "# %%% Setup"], ["a = b", "# %%"], [" ", "# %%"], [undefined, "# %%"]]) {
  const out = toScript({ mode: "python", cells: [{ id: "a", code: "x = 1" }, { id: "b", code: "y = 2", metadata: { title, cell_depth: 1 } }] });
  check(out === `# %%\nx = 1\n\n${want}\ny = 2\n` && fromFile("p.py", out, "python").cells.length === 2, `a nested cell's title ${J(title)}: two cells still: ` + J(out));
}
// (a title naming an encoding never declares the file's: not on its first two lines)
for (const top of ["", "#!/usr/bin/env python\n"]) {
  const d = fromFile("p.py", `${top}\n\n# %% Decoding: latin-1\nprint("café")\n`, "python"), out = toScript(d);
  check(!out.split("\n").slice(0, 2).some((l) => /coding/.test(l)) && /^# %% Decoding: latin-1$/m.test(out) && J(fromFile("p.py", out, "python").cells.map((c) => c.code)) === J(['print("café")']), "a title that names an encoding: " + J(out));
}
// (nor does a line separator in one merge two cells)
for (const sep of ["\u2028", "\u2029", "\x85", "\v", "\f"]) check(fromFile("p.py", toScript({ mode: "python", cells: [{ id: "a", code: "x = 1" }, { id: "b", code: "y = 2", metadata: { title: `Load${sep}data` } }] }), "python").cells.length === 2, `a title with ${J(sep)}: still two cells`);
// (a magic is written commented, so that the file runs as Python; "%%!" is no commented magic)
for (const text of ["# %%\n# %%time\nx = 1\n", "# %%\n# %%timeit -n 3\nx = 1\n", "# %%\n# # %%time\nx = 1\n", "# %%\n# %%!important\nx = 1\n"]) check(toScript(fromFile("p.py", text, "python")) === text, "opened and saved as it was: " + J(toScript(fromFile("p.py", text, "python"))));
check(J(fromFile("p.py", "# %%!important\nx\n", "python").cells.map((c) => c.code)) === J(["# %%!important\nx"]), "\"# %%!\" starts no cell");
check(J(fromFile("p.py", toScript({ mode: "python", cells: [{ id: "a", code: "x", metadata: { title: "a\n# %% b" } }, { id: "b", code: "y", metadata: { title: "[markdown]" } }] }), "python").cells.map((c) => [c.type ?? "code", c.code])) === J([["code", "x"], ["code", "y"]]), "a title that would read back as something else isn't written");
for (const mode of ["python", "sage", "r"]) {
  const codes = ["%%time\nx = 1", "# %%time\nx = 1", "# # %%time\nx = 1", "#%%time", "x = 1\n# %%time\ny", "# a note\n# %%time"].filter((c) => mode !== "r" || !/^#? ?%%|^# #/.test(c));
  const back = fromFile("p" + scriptFile(mode).ext, toScript({ mode, cells: codes.map((code, i) => ({ id: "c" + i, code })) }), "python").cells.map((c) => c.code);
  // (blank lines before one, as a Windows file has them too: gone, as the file's reader has it, nothing else)
  for (const blank of ["\n", "\r\n", " \r\n\n"]) for (const c of ["# # %%time\nx = 1", "# %%time\nx = 1", "%%time\nx = 1"]) if (mode !== "r") {
    const [got] = fromFile("p.py", toScript({ mode, cells: [{ id: "c", code: blank + c }] }), "python").cells;
    check(got.code.replace(/^\s*\n/, "") === c, `${J(blank)} before ${J(c)} (${mode}): ` + J(got.code));
  }
  check(J(back) === J(codes), `cell magics and comments of them kept, downloaded and opened again (${mode}): ` + J(back));
}
check(toScript({ mode: "matlab", metadata: { jupytext: { executable: "/usr/bin/env octave" } }, cells }).startsWith("%%\n1 + 1"), "MATLAB's script writes no \"#!\" line");
check(toScript({ mode: "python", metadata: { jupytext: { executable: "/usr/bin/env python\nx = 2" } }, cells: [{ id: "a", code: "x = 1" }] }) === "# %%\nx = 1\n", "an executable of two lines is not written");
// (review of #6136: a coding line is never metadata and never written: the script is written in UTF-8, whatever a
// line declared.  After a "#!" line it is the first cell's comment, as before, downloaded on the third line, where
// Python ignores it; a notebook's jupytext "encoding" (a coding comment, "utf-8", a "# %%" marker) is not written, so
// it can't be code, a wrong declaration, or a cell of its own)
for (const c of ["# coding: latin-1", "# coding: latin-1 (previously coding: utf-8)", "# -*- coding: utf-8 -*-"]) {
  const d = fromFile("l.py", `#!/usr/bin/env python3\n${c}\nprint('café')\n`, "python");
  check(J(d.metadata) === J({ jupytext: { executable: "/usr/bin/env python3" } }) && kinds(d) === J([["code", `${c}\nprint('café')`]]), `${J(c)} is the cell's: ${kinds(d)} ${J(d.metadata)}`);
  check(toScript(d) === `#!/usr/bin/env python3\n# %%\n${c}\nprint('café')\n`, `...downloaded after the marker: ${J(toScript(d))}`);
}
for (const encoding of ["utf-8", "# coding: latin-1", "# -*- coding: utf-8 -*-", "# %% Decoding: utf-8 [markdown]"]) {
  const s = toScript({ mode: "python", metadata: { jupytext: { encoding } }, cells: [{ id: "a", code: "# Notes" }, { id: "b", code: "x = 1" }] });
  check(s === "# %%\n# Notes\n\n# %%\nx = 1\n" && kinds(fromFile("e.py", s, "python")) === J([["code", "# Notes"], ["code", "x = 1"]]), `a notebook's encoding ${J(encoding)} is not written: ${J(s)}`);
}
const dec = fromFile("d.py", "# %% Decoding: utf-8 [markdown]\n# Notes\n\n# %%\nx = 1\n", "python");
check(kinds(dec) === J([["markdown", "Notes"], ["code", "x = 1"]]) && dec.metadata === undefined, "a marker titled \"Decoding: utf-8\" is a marker: " + kinds(dec));
check(J(scriptFile("r")) === J({ ext: ".R", type: "text/plain" }), `an R notebook downloads as .R, text/plain: ${J(scriptFile("r"))}`);
check(J(scriptFile("python")) === J({ ext: ".py", type: "text/x-python" }) && J(scriptFile("sage")) === J({ ext: ".sage", type: "text/x-python" }) && J(scriptFile("matlab")) === J({ ext: ".m", type: "text/plain" }), "the other modes' files as before");

// Very many empty lines: the time grows with their number and no faster (the processor's time, so that a busy computer doesn't matter)
for (const [name, start, code] of [["e.py", "x = 1", "x = 1"], ["e.sage", "x = 1", "x = 1"], ["e.R", "x <- 1", "x <- 1"], ["e.m", "x = 1", "x = 1"], ["e.py", "# %% [markdown]\n# Notes", "Notes"], ["e.py", "\n\n", ""]]) {
  const lines = "\n".repeat(500_000), t = process.cpuUsage(), d = fromFile(name, `${start}${lines}${code ? "# end" : "y = 2"}\n\n`, "python"), c = process.cpuUsage(t), ms = (c.user + c.system) / 1000;
  const want = code === "Notes" ? "Notes" + lines + "end" : code ? code + lines + "# end" : "y = 2";
  check(ms < 2000 && d.cells.length === 1 && d.cells[0].code === want, `${name}, ${J(start)}, 500,000 empty lines and an end: opened as written, in ${Math.round(ms)} ms`);
}

console.log(fails.length ? `FAIL ${fails.length} of ${checks}:\n  ` + fails.join("\n  ") : `ok: script files, ${checks} checks`);
if (fails.length) process.exit(1);
