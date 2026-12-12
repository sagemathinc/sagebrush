// ci: checks.3 order=70
// .ipynb round trips keep what Sagebrush does not use (audit F8): notebook
// and cell metadata (widgets, tags, provenance), raw cells, attachments, the
// original kernelspec.  node web/test-ipynb.mjs
import { copyFileSync, mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import assert from "node:assert/strict";

// (ES modules the browser loads; copies for node, in a directory of ES modules)
// (laid out as in the repository: ipynb.js imports ../../src/m-file.ts)
const root = mkdtempSync(join(tmpdir(), "sb-ipynb-"));
const tmp = join(root, "web", "notebook");
mkdirSync(tmp, { recursive: true });
mkdirSync(join(root, "src"));
writeFileSync(join(root, "package.json"), '{"type": "module"}');
for (const f of ["ipynb.js", "nbformat.js", "marimo.js"]) copyFileSync(new URL("./notebook/" + f, import.meta.url), join(tmp, f));
copyFileSync(new URL("../src/m-file.ts", import.meta.url), join(root, "src", "m-file.ts"));
const { fromFile, toIpynb, toScript } = await import(pathToFileURL(join(tmp, "ipynb.js")));

const original = {
  cells: [
    { cell_type: "code", id: "code1", metadata: { tags: ["parameters"], execution: { "iopub.status.busy": "2026-10-01T00:00:00Z" } }, source: ["x = 2"], execution_count: 1, outputs: [] },
    { cell_type: "raw", id: "raw1", metadata: { raw_mimetype: "text/latex" }, source: ["\\section{Results}"] },
    { cell_type: "markdown", id: "md1", metadata: {}, source: ["# Hi ![a](attachment:a.png)"], attachments: { "a.png": { "image/png": "iVBOR" } } },
    { cell_type: "code", id: "code2", metadata: {}, source: ["print(x)\n", "x"], execution_count: 2, outputs: [{ output_type: "stream", name: "stdout", text: ["2\n"] }] },
  ],
  metadata: {
    kernelspec: { name: "python3", display_name: "Python 3 (ipykernel)", language: "python" },
    language_info: { name: "python", version: "3.12.1" },
    widgets: { "application/vnd.jupyter.widget-state+json": { state: {}, version_major: 2 } },
    custom_provenance: { experiment: "keep this" },
  },
  nbformat: 4,
  nbformat_minor: 5,
};
let pass = 0;
const ok = (name, f) => { f(); pass++; console.log("ok", name); };

const doc = fromFile("t.ipynb", JSON.stringify(original));
ok("an unchanged notebook is written back exactly", () => assert.deepEqual(JSON.parse(toIpynb(doc)), original));
ok("raw cells stay raw", () => assert.equal(doc.cells[1].type, "raw"));
ok("a changed mode changes only the kernel", () => {
  const sage = JSON.parse(toIpynb({ ...doc, mode: "sage" }));
  assert.deepEqual(sage.metadata.kernelspec, { name: "sagemath", display_name: "SageMath", language: "sage" });
  assert.deepEqual(sage.metadata.language_info, { name: "sage" });
  assert.deepEqual(sage.metadata.widgets, original.metadata.widgets);
  assert.deepEqual(sage.metadata.custom_provenance, original.metadata.custom_provenance);
});
ok("edited cells keep their metadata", () => {
  const edited = { ...doc, cells: doc.cells.map((c) => (c.id === "code1" ? { ...c, code: "x = 3" } : c)) };
  const j = JSON.parse(toIpynb(edited));
  assert.deepEqual(j.cells[0].metadata, original.cells[0].metadata);
  assert.deepEqual(j.cells[0].source, ["x = 3"]);
});
ok("a new notebook gets Sagebrush's metadata", () => {
  const j = JSON.parse(toIpynb({ mode: "magma", cells: [{ id: "a", code: "1+1;" }] }));
  assert.deepEqual(j.metadata, { kernelspec: { name: "magma", display_name: "Magma", language: "magma" }, language_info: { name: "magma" } });
  assert.deepEqual(j.cells[0].metadata, {});
});
ok("nbformat 3 notebooks: headings become Markdown, prompt numbers kept", () => {
  const v3 = { nbformat: 3, metadata: {}, worksheets: [{ cells: [{ cell_type: "heading", level: 2, source: "Title" }, { cell_type: "code", input: "1+1", prompt_number: 4, outputs: [] }] }] };
  const d = fromFile("old.ipynb", JSON.stringify(v3));
  assert.deepEqual(d.cells.map((c) => [c.type ?? "code", c.code, c.n ?? null]), [["markdown", "## Title", null], ["code", "1+1", 4]]);
});
ok("nbformat 3 notebooks: every worksheet's cells (systematic review DOC-F7)", () => {
  const v3 = { nbformat: 3, metadata: {}, worksheets: [{ cells: [{ cell_type: "code", input: "proof_one=1", outputs: [] }] }, { cells: [{ cell_type: "code", input: "proof_two=2", outputs: [] }] }] };
  assert.deepEqual(fromFile("old.ipynb", JSON.stringify(v3)).cells.map((c) => c.code), ["proof_one=1", "proof_two=2"]);
});
ok("a file that is not a notebook is an error, not an empty notebook", () => {
  assert.throws(() => fromFile("x.ipynb", "{}"), /not a Jupyter notebook/);
  assert.throws(() => fromFile("x.ipynb", "{\"cells\": [ "), SyntaxError);
});
ok("scripts keep raw cells (jupytext's [raw])", () => {
  const s = toScript(doc);
  assert.match(s, /# %% \[raw\]\n# \\section\{Results\}/);
  assert.deepEqual(fromFile("t.py", s).cells.map((c) => [c.type ?? "code", c.code]), doc.cells.map((c) => [c.type ?? "code", c.code]));
});
ok("a code cell's last run time round-trips in metadata.sagebrush.ms", () => {
  const d = { mode: "python", cells: [{ id: "t1", code: "x = 1", outputs: [], n: 1, ms: 1200, metadata: { tags: ["slow"], sagebrush: { other: 1 } } }, { id: "t2", code: "y = 2", outputs: [], n: 2, ms: 0 }] };
  const j = JSON.parse(toIpynb(d));
  assert.deepEqual(j.cells[0].metadata, { tags: ["slow"], sagebrush: { other: 1, ms: 1200 } });
  assert.deepEqual(j.cells[1].metadata, { sagebrush: { ms: 0 } });
  const back = fromFile("t.ipynb", JSON.stringify(j));
  assert.deepEqual(back.cells.map((c) => [c.ms, c.metadata ?? null]), [[1200, { tags: ["slow"], sagebrush: { other: 1 } }], [0, null]]);
});
console.log(`${pass} passed`);

// a marimo notebook (.py) opens as its cells
{
  const text = 'import marimo\n\napp = marimo.App()\n\n\n@app.cell\ndef _():\n    import marimo as mo\n    return (mo,)\n\n\n@app.cell\ndef _(mo):\n    mo.md(r"""\n    # Title\n    """)\n    return\n\n\n@app.cell\ndef _():\n    x = 1\n    return (x,)\n\n\nif __name__ == "__main__":\n    app.run()\n';
  const d = fromFile("nb.py", text);
  assert.deepEqual(d.cells.map((c) => [c.type ?? "code", c.code]), [["markdown", "# Title"], ["code", "x = 1"]]);
  console.log("ok   a marimo notebook (.py) opens as its cells");
}

// .m files: MATLAB's "%%" sections, or Magma's (:= or "// %%"); MATLAB notebooks' kernels
{
  const text = "%% Data\nx = 1:3;\n\n%% [markdown]\n% # Results\n% the *sum*\n\n%%\ns = sum(x)\n";
  const d = fromFile("a.m", text);
  assert.equal(d.mode, "matlab");
  assert.deepEqual(d.cells.map((c) => [c.type ?? "code", c.code]), [["code", "% Data\nx = 1:3;"], ["markdown", "# Results\nthe *sum*"], ["code", "s = sum(x)"]]);
  assert.equal(toScript(d), "%%\n% Data\nx = 1:3;\n\n%% [markdown]\n% # Results\n% the *sum*\n\n%%\ns = sum(x)\n");
  assert.deepEqual(fromFile("a.m", toScript(d)).cells.map((c) => c.code), d.cells.map((c) => c.code));
  // (a MATLAB script without sections is one cell; := in a comment does not make it Magma)
  // (block comments nest: a := in the outer one, after an inner %}, is still a comment)
  assert.equal(fromFile("n.m", "%{\nouter\n%{\ninner\n%}\n:= only in the outer comment\n%}\nx=1;").mode, "matlab");
  assert.deepEqual([fromFile("b.m", "% x := 1 in Magma\nx = 1").mode, fromFile("c.m", "x := 1;\nx;").mode, fromFile("d.m", "// %%\nprint 1;").mode, fromFile("e.mag", "print 1;").mode],
    ["matlab", "magma", "magma", "magma"]);
  const j = JSON.parse(toIpynb({ mode: "matlab", cells: [{ id: "a", code: "x = 1" }] }));
  assert.deepEqual([j.metadata.kernelspec.language, j.metadata.language_info.name], ["matlab", "matlab"]);
  const modeOfKernel = (kernelspec, info) => fromFile("k.ipynb", JSON.stringify({ cells: [], metadata: { kernelspec, language_info: info }, nbformat: 4, nbformat_minor: 5 })).mode;
  assert.deepEqual([modeOfKernel({ name: "jupyter_matlab_kernel", display_name: "MATLAB Kernel", language: "matlab" }, { name: "matlab" }),
    modeOfKernel({ name: "octave", language: "octave" }, { name: "octave" }), modeOfKernel({ name: "magma", language: "magma" })], ["matlab", "matlab", "magma"]);
  console.log("ok   MATLAB .m scripts (%% sections) and notebooks; Magma's .m told apart");
}

{
  // R: chosen only by an exact signal (the language R, or the kernel name "ir", IRkernel's, or "sagebrush-r", Sagebrush's own), and never over a Python language
  const modeOfKernel = (kernelspec, info) => fromFile("k.ipynb", JSON.stringify({ cells: [], metadata: { kernelspec, ...(info ? { language_info: info } : {}) }, nbformat: 4, nbformat_minor: 5 })).mode;
  assert.equal(modeOfKernel({ name: "ir", display_name: "R", language: "R" }, { name: "R" }), "r", "IRkernel's notebook");
  assert.equal(modeOfKernel({ name: "sagebrush-r", display_name: "Sagebrush (R)", language: "R" }, { name: "R" }), "r", "Sagebrush's R kernel");
  assert.equal(modeOfKernel({ name: "ir" }), "r", "the name ir alone");
  assert.equal(modeOfKernel({ name: "sagebrush-r" }), "r", "Sagebrush's own R kernel by its name alone (not Sage)");
  assert.equal(modeOfKernel({ name: "python-r", display_name: "Python (R)", language: "python" }, { name: "python" }), "python", "a Python kernel named python-r");
  assert.equal(modeOfKernel({ name: "ir", language: "python" }), "python", "a Python language wins over the name");
  assert.equal(modeOfKernel({ name: "my r", display_name: "R" }), "python", "a name with r in it isn't R");
  assert.equal(modeOfKernel({ name: "sagemath", language: "sage" }), "sage", "Sage stays Sage");
  // (and an R notebook is written with IRkernel's kernelspec, read back as R)
  const j = JSON.parse(toIpynb({ mode: "r", cells: [{ id: "a", code: "x <- 1L" }] }));
  assert.deepEqual([j.metadata.kernelspec.name, j.metadata.kernelspec.language, j.metadata.language_info.name], ["ir", "R", "R"]);
  assert.equal(fromFile("r.ipynb", JSON.stringify(j)).mode, "r");
  console.log("ok   R notebooks: by IRkernel's exact kernelspec only, a Python language staying Python");
}

{
  // the page's package set pin (doc.pkgset) is the file's metadata.sagebrush.pkgset, where `sagebrush notebook run`
  // reads it, and back; the rest of Sagebrush's metadata kept (#8425 review)
  const S = "a".repeat(64);
  const j = JSON.parse(toIpynb({ mode: "python", pkgset: S, metadata: { sagebrush: { seed: "b".repeat(64) }, tags: ["t"] }, cells: [{ id: "a", code: "import greet" }] }));
  assert.deepEqual(j.metadata.sagebrush, { seed: "b".repeat(64), pkgset: S });
  assert.deepEqual(j.metadata.tags, ["t"]);
  assert.equal(fromFile("p.ipynb", JSON.stringify(j)).pkgset, S);
  assert.equal(JSON.parse(toIpynb(fromFile("p.ipynb", JSON.stringify(j)))).metadata.sagebrush.pkgset, S, "a round trip keeps it");
  // (none: none written, nor read)
  const n = JSON.parse(toIpynb({ mode: "python", cells: [] }));
  assert.equal(n.metadata.sagebrush, undefined);
  assert.equal("pkgset" in fromFile("n.ipynb", JSON.stringify(n)), false);
  // (a pin that isn't a set id is read as it is: the page refuses it, as notebook run does)
  assert.equal(fromFile("x.ipynb", JSON.stringify({ ...n, metadata: { ...n.metadata, sagebrush: { pkgset: "latest" } } })).pkgset, "latest");
  console.log("ok   the package set pin: doc.pkgset as metadata.sagebrush.pkgset, both ways");
}
