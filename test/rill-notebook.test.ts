import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { analyzeCell } from "../src/dataflow";
import { startKernel } from "./kernel-harness";

// R in a notebook (the worker protocol, src/notebook-session.ts): a run with the r flag runs its cell on lib/_rill
// in the session's one R session, so variables stay for the next cells; R prints its own values; an error is R's
// message on stderr and marks that cell failed, and the next cell still runs; a check asks whether R's statement goes
// on; the mode's library loads once.
const { notebookSession } = require("../src/notebook-session");

let next = 5000;
const id = () => ++next;

test("R cells: values print, variables persist, an error fails only its cell, check says whether a statement goes on", async () => {
  const msgs: any[] = [];
  const s = notebookSession((m: any) => msgs.push(m), { captureStreams: true });
  await s.ready;
  const of = (i: number) => msgs.filter((m) => m.id === i);
  const text = (i: number, stream: string) => of(i).filter((m) => m.stream === stream).map((m) => m.text).join("");
  const done = (i: number) => of(i).find((m) => m.done);

  const a = id();
  await s.handle({ id: a, code: "x <- c(4, 8, 15)\nx * 2", r: true });
  assert.equal(text(a, "stdout"), "[1]  8 16 30\n");
  assert.equal(done(a).error ?? false, false);
  assert.equal(done(a).mode, "r");

  const b = id();
  await s.handle({ id: b, code: "x + 1", r: true });
  assert.equal(text(b, "stdout"), "[1]  5  9 16\n");

  const c = id();
  await s.handle({ id: c, code: "y <- 1\nnot_a_function(y)\ncat('never')", r: true });
  assert.equal(text(c, "stdout"), "");
  assert.equal(text(c, "stderr"), 'Error in not_a_function(y) : could not find function "not_a_function"\n');
  assert.equal(done(c).error, true);

  const d = id();
  await s.handle({ id: d, code: "y", r: true });
  assert.equal(text(d, "stdout"), "[1] 1\n");
  assert.equal(done(d).error ?? false, false);

  const k1 = id(), k2 = id();
  await s.handle({ id: k1, check: "f <- function(n) {", r: true });
  await s.handle({ id: k2, check: "1 + 2", r: true });
  assert.equal(of(k1)[0].more, true);
  assert.equal(of(k2)[0].more, false);
  assert.ok(s.stats().loaded.includes("r"));
});

// (an R notebook from the command line, `sagebrush notebook run`: its cells are never given to the Python analyzer, so
// R's own syntax runs; they run in page order, R's notebooks not being reactive yet)
test("sagebrush notebook run: an R notebook's cells run as R, in page order, 1L + 2L included", () => {
  const d = mkdtempSync(join(tmpdir(), "sb-rnb-"));
  try {
    const cells = [{ id: "a", src: "1L + 2L" }, { id: "b", src: "x <- c(4, 8, 15)" }, { id: "c", src: "x + 1" }, { id: "e", src: "not_a_function(1)" }, { id: "f", src: "x * 2" }];
    writeFileSync(join(d, "r.ipynb"), JSON.stringify({
      cells: cells.map((c) => ({ cell_type: "code", id: c.id, metadata: {}, source: c.src, outputs: [], execution_count: null })),
      metadata: { kernelspec: { name: "ir", display_name: "R", language: "R" } }, nbformat: 4, nbformat_minor: 5,
    }));
    const r = spawnSync(process.execPath, [__dirname + "/../src/cli.js", "notebook", "run", "r.ipynb", "--json"], { cwd: d, encoding: "utf8", timeout: 180_000 });
    assert.doesNotMatch(r.stdout + r.stderr, /SyntaxError/);
    const rep = JSON.parse(r.stdout), cell = (id: string) => rep.cells.find((c: any) => c.id === id);
    assert.equal(rep.mode, "r");
    assert.deepEqual([cell("a").status, cell("a").stdout], ["ok", "[1] 3\n"]);
    assert.deepEqual([cell("c").status, cell("c").stdout], ["ok", "[1]  5  9 16\n"]);
    assert.equal(cell("e").status, "failed");
    assert.equal(cell("e").error, 'Error in not_a_function(1) : could not find function "not_a_function"');
    // (a failed R cell cancels nothing: no cell is seen to read another's names)
    assert.deepEqual([cell("f").status, cell("f").stdout], ["ok", "[1]  8 16 30\n"]);
    assert.equal(r.status, 1);
    // (the analyzer itself: an R cell defines and reads nothing it sees, and isn't parsed as Python)
    const a = analyzeCell("x <- 1L + 2L", "c", { mode: "r" });
    assert.deepEqual([[...a.defs], [...a.refs]], [[], []]);
  } finally {
    rmSync(d, { recursive: true, force: true });
  }
});

test("notebook run's language: R only by an exact signal, a Python language staying Python", () => {
  const { modeOf } = require("../src/notebook-run");
  assert.equal(modeOf({ kernelspec: { name: "ir", display_name: "R", language: "R" }, language_info: { name: "R" } }), "r");
  assert.equal(modeOf({ kernelspec: { name: "sagebrush-r", display_name: "Sagebrush (R)", language: "R" } }), "r");
  // (Sagebrush's own kernel by its name alone, no language: R, not Sage, whose test the name would pass)
  assert.equal(modeOf({ kernelspec: { name: "sagebrush-r" } }), "r");
  assert.equal(modeOf({ kernelspec: { name: "python-r", display_name: "Python (R)", language: "python" }, language_info: { name: "python" } }), "python");
  assert.equal(modeOf({ kernelspec: { name: "ir", language: "python" } }), "python");
  assert.equal(modeOf({ kernelspec: { name: "sagemath", language: "sage" } }), "sage");
  // (an explicit language wins over the kernel's name, whatever the name says, #3862)
  assert.equal(modeOf({ kernelspec: { name: "sagebrush-r", language: "python" } }), "python");
  assert.equal(modeOf({ kernelspec: { name: "sagebrush-r" }, language_info: { name: "python3" } }), "python");
  assert.equal(modeOf({ kernelspec: { name: "r-matlab-bridge", language: "R" } }), "r");
  assert.equal(modeOf({ kernelspec: { name: "r-matlab-bridge" }, language_info: { name: "R" } }), "r");
  assert.equal(modeOf({ kernelspec: { name: "magma-on-sage", language: "python" } }), "python");
  assert.equal(modeOf({ kernelspec: { name: "octave-like", language: "sage" } }), "sage");
  // (Sage's kernel says language_info python: Sage, as before; a language Sagebrush doesn't run leaves the name to say)
  assert.equal(modeOf({ kernelspec: { name: "sagemath", display_name: "SageMath", language: "sage" }, language_info: { name: "python" } }), "sage");
  assert.equal(modeOf({ kernelspec: { name: "ir", language: "R" }, language_info: { name: "python" } }), "python");
  assert.equal(modeOf({ kernelspec: { name: "jupyter_matlab_kernel", language: "julia" } }), "matlab");
  assert.equal(modeOf({ kernelspec: { name: "sagemath" } }), "sage");
});

// (an R cell binds nothing in __main__, which Python cells share: a Python variable _rill stays the user's, #3862)
test("R cells leave a Python variable named _rill alone", async () => {
  const msgs: any[] = [];
  const s = notebookSession((m: any) => msgs.push(m), { captureStreams: true });
  await s.ready;
  const text = (i: number) => msgs.filter((m) => m.id === i && m.stream === "stdout").map((m) => m.text).join("");
  const a = id(), b = id(), c = id();
  await s.handle({ id: a, code: "_rill = 42" });
  await s.handle({ id: b, code: "x <- 1L\nx", r: true });
  assert.equal(text(b), "[1] 1\n");
  await s.handle({ id: c, code: "print(_rill == 42)" });
  assert.equal(text(c), "True\n");
  // (nor does a Python global named __import__ stop them: R's cells run in the session's host module, not __main__)
  const d = id(), e = id();
  await s.handle({ id: d, code: "__import__ = 42" });
  await s.handle({ id: e, code: 'cat("r-ok\\n")', r: true });
  assert.equal(text(e), "r-ok\n");
  assert.equal(msgs.find((m) => m.id === e && m.done).error ?? false, false);
});

// (the Jupyter kernel in R, `--jupyter-kernel --mode r`: completion is R's, from the session and Rill; an error is
// Jupyter's error with R's message and R's text, in the reply too, so a silent request keeps it)
test("the R Jupyter kernel: R's completions, and R's error as Jupyter's error", async () => {
  const k = await startKernel([], {}, undefined, { kernel: (conn) => [join(__dirname, "..", "src", "cli.js"), "--jupyter-kernel", conn, "--mode", "r"] });
  try {
    assert.ok(k.started, k.out.stderr);
    assert.equal((await k.exec("r_probe_unique <- 10")).status, "ok");
    const c = await k.complete("r_probe_uni");
    assert.deepEqual([c.status, c.matches, c.cursor_start, c.cursor_end], ["ok", ["r_probe_unique"], 0, 11]);
    const t = await k.complete("x <- T");
    assert.ok(t.matches.includes("TRUE") && !t.matches.includes("True"), JSON.stringify(t.matches));
    assert.ok((await k.complete("past")).matches.includes("paste"));
    // (the datasets Rill has, as R completes them)
    assert.ok((await k.complete("mtca")).matches.includes("mtcars"));
    assert.deepEqual((await k.complete("print('r_probe_uni")).matches, []);
    const text = 'Error in not_a_function(1) : could not find function "not_a_function"';
    const reply = await k.exec("not_a_function(1)");
    assert.deepEqual([reply.status, reply.ename, reply.evalue, reply.traceback], ["error", "Error", 'could not find function "not_a_function"', [text]]);
    // (silent: the reply is the only copy)
    const quiet = await k.exec("not_a_function(1)", true);
    assert.deepEqual([quiet.status, quiet.evalue, quiet.traceback], ["error", 'could not find function "not_a_function"', [text]]);
    // (IOPub: the error once, as Jupyter's error, not also on stderr)
    const out = await k.outputs("y <- 2\nnot_a_function(y)");
    const errs = out.filter((o) => o.msg_type === "error");
    assert.deepEqual(errs.map((o) => [o.content.ename, o.content.evalue, o.content.traceback]), [["Error", 'could not find function "not_a_function"', ['Error in not_a_function(y) : could not find function "not_a_function"']]]);
    assert.equal(out.filter((o) => o.msg_type === "stream" && /not_a_function/.test(o.content.text)).length, 0);
    // (what the cell printed before its error comes first, in order, as R shows it)
    const seq = (await k.outputs('cat("first\\n"); cat("second\\n"); not_a_function(1)')).filter((o) => o.msg_type === "stream" || o.msg_type === "error");
    assert.deepEqual(seq.map((o) => (o.msg_type === "error" ? "error" : o.content.text)).join(""), "first\nsecond\nerror");
    // (and a cell after it runs, with no error left over)
    assert.equal((await k.exec("y + 1")).status, "ok");
  } finally {
    k.close();
    await k.stop();
  }
});

// (a MyST notebook's kernelspec: its language wins over its name, as nbformat.js modeOf, #3862)
test("a MyST notebook's language: the kernelspec's language over its name", async () => {
  const { pathToFileURL } = require("node:url");
  const copies = mkdtempSync(join(tmpdir(), "sb-rill-myst-"));
  try {
    writeFileSync(join(copies, "package.json"), '{"type":"module"}\n');
    const reader = require("node:fs").readFileSync(join(__dirname, "..", "..", "web", "notebook", "myst.js"), "utf8");
    writeFileSync(join(copies, "myst.js"), reader.replace('from "./myst-head.js"', `from ${JSON.stringify(pathToFileURL(join(__dirname, "..", "web", "notebook", "myst-head.js")).href)}`));
    const { fromMyst } = await new Function("u", "return import(u)")(pathToFileURL(join(copies, "myst.js")).href);
    let k = 0;
    const mode = (ks: string) => fromMyst("t.md", `---\njupytext:\n  text_representation:\n    extension: .md\n    format_name: myst\nkernelspec:\n${ks}---\n# T\n`, () => `c${k++}`).mode;
    assert.equal(mode("  language: python\n  name: sagebrush-r\n"), "python");
    assert.equal(mode("  language: R\n  name: r-matlab-bridge\n"), "r");
    assert.equal(mode("  language: sage\n  name: sagemath\n"), "sage");
    assert.equal(mode("  name: sagebrush-r\n"), "r");
    assert.equal(mode("  name: sagemath\n"), "sage");
    assert.equal(mode("  language: python\n  name: ir\n"), "python");
    // (language_info, which front matter keeps, is a language too; a quoted value may have a comment after it)
    const withInfo = (ks: string, info: string) => fromMyst("t.md", `---\njupytext:\n  text_representation:\n    extension: .md\n    format_name: myst\nkernelspec:\n${ks}language_info:\n${info}---\n# T\n`, () => `c${k++}`).mode;
    assert.equal(withInfo("  name: sagebrush-r\n", "  name: python\n"), "python");
    assert.equal(withInfo("  name: r-matlab-bridge\n", "  name: R\n"), "r");
    assert.equal(withInfo("  language: sage\n  name: sagemath\n", "  name: python\n"), "sage");
    assert.equal(mode('  language: "R" # selected language\n  name: r-matlab-bridge\n'), "r");
    assert.equal(mode("  language: 'python' # a comment\n  name: sagebrush-r\n"), "python");
  } finally {
    rmSync(copies, { recursive: true, force: true });
  }
});
