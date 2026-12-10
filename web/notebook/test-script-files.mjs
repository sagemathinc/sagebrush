// ci: web-runner order=372 runner=bun
// A notebook as a script and back (ipynb.js fromFile, toScript, scriptFile), by its mode: the file each mode downloads
// as (its extension and type) is the one that opens again in that mode, and the workspace offers to open it as a
// notebook (paths.ts openableAs).  R: a .R or .r script opens in R ("# %%" cells, as jupytext writes R), and an R
// notebook downloads as .R, never as Python's .py.
//   bun web/notebook/test-script-files.mjs
import { fromFile, toScript, scriptFile } from "./ipynb.js";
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
// (#6136, as jupytext 1.18.1 reads them: a "#!" first line, and a coding line first or after it, are the notebook's
// metadata ("executable", "encoding"), not a cell, before or without the header; downloaded again, they come first)
const body = "# %%\nx <- 2L\n\n# %% [markdown]\n# Notes\n\n# %%\nprint(x+1L)\n";
const ir = "# ---\n# jupyter:\n#   kernelspec:\n#     display_name: R\n#     language: R\n#     name: ir\n# ---\n\n";
for (const [name, text, jt] of [
  ["sh.R", "#!/usr/bin/env Rscript\n" + ir + body, { executable: "/usr/bin/env Rscript" }],
  ["sh2.R", "#!/usr/bin/env Rscript\n" + body, { executable: "/usr/bin/env Rscript" }],
  ["sh.py", "#!/usr/bin/env python\n# -*- coding: utf-8 -*-\n" + ir + body, { executable: "/usr/bin/env python", encoding: "# -*- coding: utf-8 -*-" }],
  ["c.py", "# -*- coding: utf-8 -*-\n" + ir + body, { encoding: "# -*- coding: utf-8 -*-" }],
  ["c.sage", "# vim: set fileencoding=utf-8 :\n" + body, { encoding: "# vim: set fileencoding=utf-8 :" }],
  ["w.R", ("#!/usr/bin/env Rscript\n" + ir + body).replace(/\n/g, "\r\n"), { executable: "/usr/bin/env Rscript" }],
]) {
  const d = fromFile(name, text, "python");
  check(kinds(d) === three && J(d.metadata) === J({ jupytext: jt }), `${name}: the "#!"/coding lines are metadata, not a cell: ${kinds(d)} ${J(d.metadata)}`);
  const head = (jt.executable ? "#!" + jt.executable + "\n" : "") + (jt.encoding ? jt.encoding + "\n" : "");
  check(toScript(d).startsWith(head + "# %%\nx <- 2L\n") && kinds(fromFile(name, toScript(d), "python")) === three, `${name}: downloaded again, its "#!"/coding lines first: ${J(toScript(d))}`);
}
// (a coding line second without a "#!" first, or after a blank line, is a comment in a cell, as jupytext keeps it;
// a file without either has no metadata, as before; in MATLAB, "%" comments, no "#!" line is read)
check(kinds(fromFile("n.py", "# hello\n# -*- coding: utf-8 -*-\n" + body, "python")) === J([["code", "# hello\n# -*- coding: utf-8 -*-"], ...JSON.parse(three)]), "a coding line second, after a comment, is the cell's");
check(kinds(fromFile("b.py", "#!python\n\n# -*- coding: utf-8 -*-\n" + body, "python")) === J([["code", "# -*- coding: utf-8 -*-"], ...JSON.parse(three)]), "a coding line after a blank line is the cell's");
check(fromFile("p.R", body, "python").metadata === undefined, "no \"#!\" or coding line: no metadata");
check(toScript({ mode: "matlab", metadata: { jupytext: { executable: "/usr/bin/env octave" } }, cells }).startsWith("%%\n1 + 1"), "MATLAB's script writes no \"#!\" line");
// (review of #6136: only a UTF-8 coding line is metadata (the script is written in UTF-8; jupytext refuses others): a
// Latin-1 one stays the cell's comment, downloaded on its third line, where Python ignores it; a notebook's encoding
// that isn't a UTF-8 coding comment ("utf-8", Latin-1) or isn't one line is not written; a "# %%" marker whose title
// says "Decoding: utf-8" is a marker, its Markdown cell Markdown)
const lat = fromFile("l.py", "#!/usr/bin/env python3\n# coding: latin-1\nprint('caf')\n", "python");
check(J(lat.metadata) === J({ jupytext: { executable: "/usr/bin/env python3" } }) && kinds(lat) === J([["code", "# coding: latin-1\nprint('caf')"]]), "a Latin-1 coding line is the cell's: " + kinds(lat) + " " + J(lat.metadata));
check(toScript(lat) === "#!/usr/bin/env python3\n# %%\n# coding: latin-1\nprint('caf')\n", "...downloaded after the marker: " + J(toScript(lat)));
check(kinds(fromFile("u.py", "# coding=UTF8\n" + body, "python")) === three && fromFile("u.py", "# coding=UTF8\n" + body, "python").metadata.jupytext.encoding === "# coding=UTF8", "\"UTF8\" is UTF-8");
for (const encoding of ["utf-8", "# coding: latin-1", "# coding: utf-8\nx = 2", "# utf-8"]) {
  const s = toScript({ mode: "python", metadata: { jupytext: { encoding } }, cells: [{ id: "a", code: "x = 1" }] });
  check(s === "# %%\nx = 1\n", `a notebook's encoding ${J(encoding)} is not written: ${J(s)}`);
}
check(toScript({ mode: "python", metadata: { jupytext: { executable: "/usr/bin/env python\nx = 2" } }, cells: [{ id: "a", code: "x = 1" }] }) === "# %%\nx = 1\n", "an executable of two lines is not written");
const dec = fromFile("d.py", "# %% Decoding: utf-8 [markdown]\n# Notes\n\n# %%\nx = 1\n", "python");
check(kinds(dec) === J([["markdown", "Notes"], ["code", "x = 1"]]) && dec.metadata === undefined, "a marker titled \"Decoding: utf-8\" is a marker: " + kinds(dec));
check(J(scriptFile("r")) === J({ ext: ".R", type: "text/plain" }), `an R notebook downloads as .R, text/plain: ${J(scriptFile("r"))}`);
check(J(scriptFile("python")) === J({ ext: ".py", type: "text/x-python" }) && J(scriptFile("sage")) === J({ ext: ".sage", type: "text/x-python" }) && J(scriptFile("matlab")) === J({ ext: ".m", type: "text/plain" }), "the other modes' files as before");

console.log(fails.length ? `FAIL ${fails.length} of ${checks}:\n  ` + fails.join("\n  ") : `ok: script files, ${checks} checks`);
if (fails.length) process.exit(1);
