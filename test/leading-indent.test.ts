import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { join } from "node:path";
import { leadingIndent } from "../src/help-syntax";
import { startKernel } from "./kernel-harness";

// A notebook or kernel cell whose lines all start with the same indent runs with that indent removed, as IPython's
// leading_indent cleanup does (textwrap.dedent's margin: the spaces and tabs every non-blank line starts with; a line
// of only whitespace becomes empty); a cell with a line not indented keeps its IndentationError.  Line numbers stay
// the cell's (the leading blank lines IPython drops are kept).  A script and `-c` keep CPython's IndentationError.
// Cases checked against IPython 9.17.1 on CPython 3.14.8 (TransformerManager.transform_cell and run_cell).

test("leadingIndent: the margin every non-blank line has is removed, as IPython's transform_cell", () => {
  for (const [cell, want] of [
    ["  x = 1", "x = 1"],
    ["  x = 1\n  print(x + 1)", "x = 1\nprint(x + 1)"],
    ["    for i in range(2):\n        print(i)", "for i in range(2):\n    print(i)"],
    ["  if 1:\n    x=1\n  else:\n    x=2", "if 1:\n  x=1\nelse:\n  x=2"],
    ["  x=1\n    y=2", "x=1\n  y=2"],
    ["  x=1 \\\n    +2", "x=1 \\\n  +2"],
    ["\tx=1\n\ty=2", "x=1\ny=2"],
    [" \tx=1\n \ty=2", "x=1\ny=2"],
    ["  x=1\n\n  y=2", "x=1\n\ny=2"],
    ["  x=1\n     \n  y=2", "x=1\n\ny=2"],
    ["  x=1\n  y=2\n", "x=1\ny=2\n"],
    ["  x=1\n  y=2\n   ", "x=1\ny=2\n"],
    ['  x="""\n     \n  """', 'x="""\n\n"""'],
    // (IPython drops the leading blank lines: here they stay, so line numbers are the cell's)
    ["\n  x=1\n  y=2", "\nx=1\ny=2"],
    ["   \n  x=1", "\nx=1"],
    // (line ends kept as they are)
    ["  x=1\r\n  y=2\r\n", "x=1\r\ny=2\r\n"],
    ["  x=1\r  y=2", "x=1\ry=2"],
  ]) assert.equal(leadingIndent(cell), want, JSON.stringify(cell));
  // (no margin: a line not indented, indents with no common prefix, or nothing but blank lines; unchanged)
  for (const cell of ["x = 1", "  x = 1\ny = 2", "  x=1\n# c\n  y=2", '  x="""\nab"""', '  x=1\n  s="""\n  a\n"""', "\tx=1\n  y=2", "", "   ", "\n\n", 'x="""\n   \n"""']) {
    assert.equal(leadingIndent(cell), cell, JSON.stringify(cell));
  }
});

async function session() {
  const { notebookSession } = require("../src/notebook-session");
  const msgs: any[] = [];
  const s = notebookSession((m: any) => msgs.push(m), { captureStreams: true });
  await s.ready;
  let id = 9000;
  return async (code: string) => {
    const n = ++id;
    await s.handle({ id: n, code });
    const err = msgs.filter((m) => m.id === n && m.exception);
    const out = msgs.filter((m) => m.id === n && !m.exception && typeof m.text === "string").map((m) => m.text).join("");
    return { ename: err[0]?.exception.ename ?? null, evalue: err[0]?.exception.evalue ?? null, text: err.map((m) => m.text).join(""), out };
  };
}

test("notebook: a cell with a common leading indent runs; its errors are at the cell's lines, shown dedented (IPython 9.17)", async () => {
  const run = await session();
  assert.deepEqual(await run("  x = 1"), { ename: null, evalue: null, text: "", out: "" });
  assert.equal((await run("  x = 1\n  print(x + 1)")).out, "2\n");
  assert.equal((await run("    for i in range(2):\n        print(i)")).out, "0\n1\n");
  assert.equal((await run("  if x:\n      print('yes')\n  else:\n      print('no')")).out, "yes\n");
  assert.equal((await run("\n  print(x)\n\n  print(x + 2)\n")).out, "1\n3\n");
  // (magics and help after the indent is removed: a cell magic's lines too)
  assert.equal((await run("  %%time\n  z = 3\n  print(z)")).out.split("\n")[0], "3");
  // (a mixed cell keeps its error, as IPython's)
  assert.deepEqual([(await run("  x = 1\ny = 2")).ename, (await run("  x = 1\ny = 2")).evalue], ["IndentationError", "unexpected indent (<cell>, line 1)"]);
  assert.deepEqual([(await run("  x=1\n   y=2")).ename, (await run("  x=1\n   y=2")).evalue], ["IndentationError", "unexpected indent (<cell>, line 2)"]);
  // (errors: the cell's line number; the text and caret of the dedented line, as IPython shows them)
  const r = await run("  x = 1\n  y = 1 +");
  assert.deepEqual([r.ename, r.evalue], ["SyntaxError", "invalid syntax (<cell>, line 2)"]);
  const inc = await run("\n  x = 1\n  def f():");
  assert.deepEqual([inc.ename, inc.evalue], ["_IncompleteInputError", "incomplete input (<cell>, line 3)"]);
  assert.deepEqual(inc.text.trimEnd().split("\n").slice(-3), ["    def f():", " ".repeat(4 + 8) + "^", "_IncompleteInputError: incomplete input"]);
  const z = await run("  def g():\n      return 1/0\n  g()");
  assert.equal(z.ename, "ZeroDivisionError");
  assert.match(z.text, /line 2, in g\b/);
  assert.match(z.text, /return 1\/0/);
});

test("a script and -c keep CPython's IndentationError for an indented first line", () => {
  const cli = join(__dirname, "..", "src", "cli.js");
  const r = spawnSync(process.execPath, [cli, "-c", "  x = 1"], { encoding: "utf8" });
  assert.equal(r.status, 1);
  assert.match(r.stderr, /IndentationError: unexpected indent\n$/);
});

test("Jupyter kernel: a cell with a common leading indent runs", async () => {
  const k = await startKernel([], {}, undefined, { kernel: (conn) => [join(__dirname, "..", "src", "cli.js"), "--jupyter-kernel", conn] });
  try {
    assert.ok(k.started, k.out.stderr);
    assert.equal((await k.exec("  x = 1\n  y = x + 1")).status, "ok");
    assert.equal((await k.exec("assert y == 2")).status, "ok");
    assert.equal((await k.exec("  x = 1\ny = 2")).ename, "IndentationError");
  } finally {
    k.close();
    await k.stop();
  }
});
