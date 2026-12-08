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
check(J(scriptFile("r")) === J({ ext: ".R", type: "text/plain" }), `an R notebook downloads as .R, text/plain: ${J(scriptFile("r"))}`);
check(J(scriptFile("python")) === J({ ext: ".py", type: "text/x-python" }) && J(scriptFile("sage")) === J({ ext: ".sage", type: "text/x-python" }) && J(scriptFile("matlab")) === J({ ext: ".m", type: "text/plain" }), "the other modes' files as before");

console.log(fails.length ? `FAIL ${fails.length} of ${checks}:\n  ` + fails.join("\n  ") : `ok: script files, ${checks} checks`);
if (fails.length) process.exit(1);
