import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { join } from "node:path";
import { leadingIndent, ipythonSyntax } from "../src/help-syntax";
import { renameRedefinitions } from "../src/rename";
import { analyzeCell } from "../src/dataflow";
import { startKernel } from "./kernel-harness";

// A notebook or kernel cell whose lines all start with the same indent runs with that indent removed, as IPython's
// leading_indent cleanup does (textwrap.dedent's margin: the spaces and tabs every non-blank line starts with; a line
// of only whitespace becomes empty); a cell with a line not indented keeps its IndentationError.  A cell's
// line numbers count from its first line that isn't blank, as IPython's (leading_empty_lines, #15968).  A script and
// `-c` keep CPython's IndentationError.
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
    // (leadingIndent alone keeps the leading blank lines: ipythonCleanup drops a cell's)
    ["\n  x=1\n  y=2", "\nx=1\ny=2"],
    ["   \n  x=1", "\nx=1"],
    // (line ends kept as they are; as textwrap.dedent, a line ends at \n only: a lone \r is inside its line, Codex round 1)
    ["  x=1\r\n  y=2\r\n", "x=1\r\ny=2\r\n"],
    ["  x=1\r  y=2", "x=1\r  y=2"],
    ['  s = """a\r  b"""\n  print(ascii(s))', 's = """a\r  b"""\nprint(ascii(s))'],
    // (a blank line is Python's str.isspace(): U+0085 and U+001C are whitespace, U+FEFF is not, Codex round 1)
    ['  s = """\n  \ufeff\n  """', 's = """\n\ufeff\n"""'],
    ['  s = """\n  \u0085\n  """', 's = """\n\n"""'],
    ['  s = """\n  \u001c\n  """', 's = """\n\n"""'],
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
  // (run_cell_magic's body, its last line only spaces: the value is still the expression's)
  assert.equal((await run("print(repr(get_ipython().run_cell_magic('time', '', '1+1\\n   ')))")).out.trim().split("\n").at(-1), "2");
  // (a line continued by its last backslash is incomplete, never run: IPython's error)
  for (const c of ["print(123)\\\\\\n", "print(123)\\\\"]) for (const m of [`run_line_magic("time", "${c}")`, `run_cell_magic("time", "", "${c}")`]) {
    const r = await run(`get_ipython().${m}`);
    assert.ok(r.ename === "SyntaxError" || r.ename === "_IncompleteInputError", `${m}: ${r.ename}`);
    assert.doesNotMatch(r.out, /123/, m);
  }
  // (a mixed cell keeps its error, as IPython's)
  assert.deepEqual([(await run("  x = 1\ny = 2")).ename, (await run("  x = 1\ny = 2")).evalue], ["IndentationError", "unexpected indent (<cell>, line 1)"]);
  assert.deepEqual([(await run("  x=1\n   y=2")).ename, (await run("  x=1\n   y=2")).evalue], ["IndentationError", "unexpected indent (<cell>, line 2)"]);
  // (errors: the cell's line number; the text and caret of the dedented line, as IPython shows them)
  const r = await run("  x = 1\n  y = 1 +");
  assert.deepEqual([r.ename, r.evalue], ["SyntaxError", "invalid syntax (<cell>, line 2)"]);
  const inc = await run("\n  x = 1\n  def f():");
  assert.deepEqual([inc.ename, inc.evalue], ["_IncompleteInputError", "incomplete input (<cell>, line 2)"]);
  assert.deepEqual(inc.text.trimEnd().split("\n").slice(-3), ["    def f():", " ".repeat(4 + 8) + "^", "_IncompleteInputError: incomplete input"]);
  const z = await run("  def g():\n      return 1/0\n  g()");
  assert.equal(z.ename, "ZeroDivisionError");
  assert.match(z.text, /line 2, in g\b/);
  assert.match(z.text, /return 1\/0/);
});

test("ipythonSyntax: a magic or help line ending in CRLF, indented or not, is recognized (Codex round 1)", () => {
  for (const cell of ["%%time\r\nprint(42)\r\n", "  %%time\r\n  print(42)\r\n"]) assert.equal(ipythonSyntax(cell), '__pyjs_cell_magic__("time", "")\nprint(42)\n', JSON.stringify(cell));
  for (const cell of ["%time print(42)\r\n", "  %time print(42)\r\n"]) assert.equal(ipythonSyntax(cell), '__pyjs_magic__("time", "print(42)")\n', JSON.stringify(cell));
});

test("notebook: CRLF magics after an indent, a lone \\r and U+FEFF/U+0085 lines are read as IPython 9.17 reads them (Codex round 1)", async () => {
  const run = await session();
  assert.equal((await run("  %%time\r\n  print(42)\r\n")).out.split("\n")[0], "42");
  assert.equal((await run("  %time print(42)\r\n")).out.split("\n")[0], "42");
  assert.equal((await run('  s = """a\r  b"""\n  print(ascii(s))')).out, "'a\\n  b'\n");
  assert.deepEqual([(await run("  print(1)\r  print(2)")).ename, (await run("  print(1)\r  print(2)")).evalue], ["IndentationError", "unexpected indent (<cell>, line 2)"]);
  assert.equal((await run('  s = """\n  \ufeff\n  """\n  print(ascii(s))')).out, "'\\n\\ufeff\\n'\n");
  // (\r\r\n is two line ends, as the compiler reads it, indented or not (Codex round 2))
  for (const cell of ['s = """a\r\r\nb"""\nprint(ascii(s))', '  s = """a\r\r\n  b"""\n  print(ascii(s))', 's = """a\r\rb"""\nprint(ascii(s))']) {
    assert.equal((await run(cell)).out, "'a\\n\\nb'\n", JSON.stringify(cell));
  }
  assert.equal((await run('  s = """\n  \u0085\n  """\n  print(ascii(s))')).out, "'\\n\\n'\n");
});

test("reactive: an indented redefinition is renamed as it runs; non-breaking spaces are not indent (Codex round 1)", async () => {
  // (the renamer reads the cell as it runs, without its common indent)
  const r = renameRedefinitions([{ id: "a", code: "x = 1", defines: true, reads: false }, { id: "b", code: "  x = x + 1", defines: true, reads: true }, { id: "c", code: "print(x)", defines: false, reads: true }], "x", new Set(["x"]));
  assert.ok(r, "renamed");
  // (a cell with no common indent is kept exactly as written, its CRLF line ends too; an indented one loses only its
  // indent, its line ends kept as the dedent keeps them)
  const crlf = (code: string) => {
    const m = renameRedefinitions([{ id: "a", code: "x = 1", defines: true, reads: false }, { id: "b", code, defines: true, reads: true }, { id: "c", code: "print(x)", defines: false, reads: true }], "x", new Set(["x"]));
    return m && Object.fromEntries(m);
  };
  assert.deepEqual(crlf("x = 2\r\nprint(x)\r\n"), { b: "x_2 = 2\r\nprint(x_2)\r\n", c: "print(x_2)" });
  assert.deepEqual(crlf("  x = 2\r\n  print(x)\r\n"), { b: "x_2 = 2\r\nprint(x_2)\r\n", c: "print(x_2)" });
  // (analysis: two U+00A0 before a statement are a syntax error, as running the cell says, not a definition)
  assert.deepEqual([...analyzeCell("  x = x + 1").defs], ["x"]);
  assert.throws(() => analyzeCell("\u00a0\u00a0x = x + 1"));
  // (nor between the tokens of an indented cell: it is read as it runs, U+00A0 no whitespace (Codex round 2))
  assert.throws(() => analyzeCell("  x\u00a0= x + 1"));
  assert.deepEqual([...analyzeCell("  s = 'a\u00a0b'").defs], ["s"]);
  // (run as a reactive board runs them, in page order)
  for (const [cells, want, failed] of [
    [["x = 1", "  x = x + 1", "print(x)"], ["", "", "2\n"], []],
    [["x = 1", "\u00a0\u00a0x = x + 1", "print(x)"], ["", "", "1\n"], ["c1"]],
    [["x = 1", "  x\u00a0= x + 1", "print(x)"], ["", "", "1\n"], ["c1"]],
    [["x = 1", "  x = x + 1\r\n  print(x)\r\n", "print(x)"], ["", "2\n", "2\n"], []],
  ] as [string[], string[], string[]][]) {
    const doc = { format: "sagebrush-board", version: 1, title: "T", nodes: cells.map((code, i) => ({ id: "c" + i, x: 0, y: i * 300, w: 300, text: "", code })) };
    const p = spawnSync(process.execPath, [join(__dirname, "..", "src", "cli.js"), "board", "run", "-", "--json", "--timeout", "20"], { encoding: "utf8", input: JSON.stringify(doc), timeout: 180_000 });
    const items = JSON.parse(p.stdout).items;
    assert.deepEqual(cells.map((_, i) => items.find((it: any) => it.id === "c" + i)?.stdout ?? ""), want, JSON.stringify(cells));
    assert.deepEqual(items.filter((it: any) => it.status !== "ok").map((it: any) => it.id), failed, JSON.stringify(items));
  }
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
    assert.equal((await k.exec('s = """a\r\r\nb"""\nassert s == "a\\n\\nb", ascii(s)')).status, "ok");
  } finally {
    k.close();
    await k.stop();
  }
});
