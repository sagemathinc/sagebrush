import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { analyzeCell } from "../src/dataflow";
import { renameInCell, renameRedefinitions } from "../src/rename";

// U+FEFF where a slice of the source starts (an f- or t-string's literal part, its format spec, a token): kept, as CPython
// 3.14.10 keeps it, never dropped as a byte order mark (#17782). test/feff_cases.py; its .out is CPython's (python3 -I).
const ROOT = join(__dirname, "../..");
const CLI = join(__dirname, "../src/cli.js");
const CASES = join(ROOT, "test/feff_cases.py");
const OUT = join(ROOT, "test/feff_cases.out");

test("U+FEFF in f-strings, t-strings, format specs, tokens and error positions, as CPython 3.14.10", () => {
  const want = readFileSync(OUT, "utf8").split("\n");
  const got = execFileSync(process.execPath, [CLI, CASES], { encoding: "utf8" }).split("\n");
  assert.ok(want.length > 20, "the recording has every case");
  for (let i = 0; i < Math.max(want.length, got.length); i++) assert.equal(got[i], want[i], `feff_cases.py line ${i + 1}`);
});

// (the recording's provenance: CI's CPython, when it is 3.14.10, prints the committed .out)
test("feff_cases.out is what CPython 3.14.10 prints", (t) => {
  const v = execFileSync("python3", ["-c", "import sys; print('%d.%d.%d' % sys.version_info[:3])"], { encoding: "utf8" }).trim();
  if (v !== "3.14.10") return t.skip(`python3 is ${v}, not the recording's 3.14.10`);
  assert.equal(execFileSync("python3", ["-I", CASES], { encoding: "utf8" }), readFileSync(OUT, "utf8"));
});

// (the columns after a line's leading U+FEFF: one off, a rename wrote `x_3x =x_2x + 1`, or gave up)
test("page-order renaming on a line that starts with U+FEFF renames the names themselves", () => {
  const renamed = (code: string) => {
    const cells = ["x = 1", "x = 2", code, "x = 9"].map((c, i) => { const a = analyzeCell(c, "c"); return { id: `c${i}`, code: c, defines: a.defs.has("x"), reads: a.refs.has("x") }; });
    return renameRedefinitions(cells, "x", new Set(["x"]))?.get("c2");
  };
  const s = "s = '''\n\ufeff'''; ";
  assert.equal(renamed(s + "x = x + 1"), s + "x_3 = x_2 + 1");
  assert.equal(renamed(s + "x = 1; del x"), s + "x_3 = 1; del x_3");
  assert.equal(renamed(s + "print(x)"), s + "print(x_2)");
  // (the cell's own first character)
  assert.equal(renamed("\ufeffx = x + 1"), "\ufeffx_3 = x_2 + 1");
  assert.equal(renamed("\ufeffx = 5; y = x"), "\ufeffx_3 = 5; y = x_3");
  assert.equal(renamed("\ufeffprint(x)"), "\ufeffprint(x_2)");
  assert.equal(renamed("y = f'''\n\ufeff{x}'''; x = x"), "y = f'''\n\ufeff{x_2}'''; x_3 = x_2");
});

test("page-order renaming takes one leading U+FEFF off, and refuses a cell with two, which doesn't parse", () => {
  assert.equal(renameInCell("\ufeffx = 2", "x", "x_2"), "\ufeffx_2 = 2");
  assert.equal(renameInCell("\ufeff\ufeffx = 2", "x", "x_2"), null);
  assert.equal(renameInCell("\ufeff".repeat(10000) + "x = 2", "x", "x_2"), null);
});

// (a notebook run in page order prints what its cells do one after another in CPython, each given as UTF-8 bytes)
test("page-order notebooks whose cells start with U+FEFF: values and line numbers, as CPython 3.14.10", () => {
  const dir = mkdtempSync(join(tmpdir(), "feff-nb-"));
  try {
    const run = (cells: string[]) => {
      const nb = { cells: cells.map((source, i) => ({ cell_type: "code", id: `c${i}`, metadata: {}, source, outputs: [], execution_count: null })), metadata: {}, nbformat: 4, nbformat_minor: 5 };
      writeFileSync(join(dir, "n.ipynb"), JSON.stringify(nb));
      return spawnSync(process.execPath, [CLI, "notebook", "run", join(dir, "n.ipynb")], { encoding: "utf8", cwd: dir }).stdout.replace(/\d+ ms/g, "ms");
    };
    const F = "\ufeff";
    // (the initialization put inside a line, after a docstring, goes where the statement starts)
    const doc = ["x = 1; flag=True", `${F}"doc"; y = (x := 4) if flag else 0`, "print('got', x)", "x = 9"];
    assert.match(run(doc), /got 4/);
    const comp = ["x = 1", `${F}"doc"; y = [(x := v) for v in [7]]`, "print('got', x)", "x = 9"];
    assert.match(run(comp), /got 7/);
    // (the initialization line is no line of the cell)
    const line = ["x = 1", `${F}if False: x=4\ndef f(): pass\nprint('line', f.__code__.co_firstlineno)`, "print('got', x)", "x = 9"];
    const out = run(line);
    assert.match(out, /line 2/); assert.match(out, /got 1/);
    for (const cells of [doc, comp, line]) assert.equal(run(cells), run(cells.map((c) => c.replace(F, ""))), "as without the mark");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

// (a real byte order mark, at the start of a file or of bytes, is still taken off, once)
test("a byte order mark at the start of a script, a module and a bytes source is no part of the program", () => {
  const dir = mkdtempSync(join(tmpdir(), "feff-"));
  try {
    writeFileSync(join(dir, "mod.py"), "\ufeffM = f'\ufeffm'\n");
    writeFileSync(join(dir, "main.py"), "\ufefff'\ufeffa'; import mod; print(ascii(mod.M), ascii(eval(b'\\xef\\xbb\\xbf1 + 1')), ascii(f'\ufeffz'))\n");
    assert.equal(execFileSync(process.execPath, [CLI, join(dir, "main.py")], { encoding: "utf8", cwd: dir }), "'\\ufeffm' 2 '\\ufeffz'\n");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
