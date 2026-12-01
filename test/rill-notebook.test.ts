import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { analyzeCell } from "../src/dataflow";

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
  assert.equal(modeOf({ kernelspec: { name: "python-r", display_name: "Python (R)", language: "python" }, language_info: { name: "python" } }), "python");
  assert.equal(modeOf({ kernelspec: { name: "ir", language: "python" } }), "python");
  assert.equal(modeOf({ kernelspec: { name: "sagemath", language: "sage" } }), "sage");
});
