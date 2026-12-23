import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { join } from "node:path";
import { startKernel } from "./kernel-harness";

// A cell's own syntax error (a SyntaxError, IndentationError or _IncompleteInputError raised compiling it) is shown
// as IPython shows it: `  Cell In[N], line L` with the cell's execution count, the line stripped, one caret; in the
// notebook (the page sends the count) and the Jupyter kernel.  Anything raised running the cell, a console line, a
// script and `-c` keep CPython's form.  Cases checked against IPython 9.19.1 on CPython 3.14.10 (InteractiveShell,
// colors 'nocolor').

// (cell, its count, the traceback IPython shows)
const CASES: [string, number, string[]][] = [
  ["def f():\nreturn 1", 1, ["  Cell In[1], line 2", "    return 1", "    ^", "IndentationError: expected an indented block after function definition on line 1"]],
  ["x = 1\ny = (1 2)", 2, ["  Cell In[2], line 2", "    y = (1 2)", "         ^", "SyntaxError: invalid syntax. Perhaps you forgot a comma?"]],
  ["print('hi'", 3, ["  Cell In[3], line 1", "    print('hi'", "              ^", "_IncompleteInputError: incomplete input"]],
  ["a = 1 +", 5, ["  Cell In[5], line 1", "    a = 1 +", "           ^", "SyntaxError: invalid syntax"]],
  ["if True:\n    x = (1,\n         2 3)", 6, ["  Cell In[6], line 3", "    2 3)", "    ^", "SyntaxError: invalid syntax. Perhaps you forgot a comma?"]],
  ["x = 'abc", 7, ["  Cell In[7], line 1", "    x = 'abc", "        ^", "SyntaxError: unterminated string literal (detected at line 1)"]],
  ["def g():\n\tif 1:\n\t\treturn (1 2)", 8, ["  Cell In[8], line 3", "    return (1 2)", "            ^", "SyntaxError: invalid syntax. Perhaps you forgot a comma?"]],
  ["for x in y\n  pass", 9, ["  Cell In[9], line 1", "    for x in y", "              ^", "SyntaxError: expected ':'"]],
  ["1 = x", 10, ["  Cell In[10], line 1", "    1 = x", "    ^", "SyntaxError: cannot assign to literal here. Maybe you meant '==' instead of '='?"]],
  ["f(**x, *y)", 11, ["  Cell In[11], line 1", "    f(**x, *y)", "         ^", "SyntaxError: iterable argument unpacking follows keyword argument unpacking"]],
  ["x = 1\n  y = 2", 12, ["  Cell In[12], line 2", "    y = 2", "    ^", "IndentationError: unexpected indent"]],
  ["del f()", 13, ["  Cell In[13], line 1", "    del f()", "        ^", "SyntaxError: cannot delete function call"]],
  ["def f():\n    x = 1\n     y = 2", 6, ["  Cell In[6], line 3", "    y = 2", "    ^", "IndentationError: unexpected indent"]],
  ["x = 1; x = 1; x = 1; y = (1 2)", 7, ["  Cell In[7], line 1", "    x = 1; x = 1; x = 1; y = (1 2)", " ".repeat(30) + "^", "SyntaxError: invalid syntax. Perhaps you forgot a comma?"]],
  ["s = 'é' + (1 2)", 8, ["  Cell In[8], line 1", "    s = 'é' + (1 2)", " ".repeat(17) + "^", "SyntaxError: invalid syntax"]],
  ["\fx = (1 2)", 9, ["  Cell In[9], line 1", "    x = (1 2)", "         ^", "SyntaxError: invalid syntax. Perhaps you forgot a comma?"]],
];

async function session() {
  const { notebookSession } = require("../src/notebook-session");
  const msgs: any[] = [];
  const s = notebookSession((m: any) => msgs.push(m), { captureStreams: true });
  await s.ready;
  let id = 7000;
  return async (code: string, more: Record<string, unknown> = {}) => {
    const n = ++id;
    await s.handle({ id: n, code, ...more });
    const err = msgs.find((m) => m.id === n && m.exception);
    return { ename: err?.exception.ename ?? null, text: msgs.filter((m) => m.id === n && typeof m.text === "string").map((m) => m.text).join("") };
  };
}

test("notebook: a cell's syntax error is IPython's, Cell In[N] with the count the page sends and one caret", async () => {
  const run = await session();
  for (const [code, count, lines] of CASES) {
    const r = await run(code, { count });
    assert.equal(r.text, lines.join("\n") + "\n", JSON.stringify(code));
    assert.equal(r.ename, lines[3].split(":")[0], JSON.stringify(code));
  }
  // (in Sage mode too)
  assert.equal((await run("x = 1\ny = (1 2)", { count: 4, sage: true })).text, ["  Cell In[4], line 2", "    y = (1 2)", "         ^", "SyntaxError: invalid syntax. Perhaps you forgot a comma?", ""].join("\n"));
});

test("notebook: a traceback through a function of an earlier cell: each frame's line in its own cell, its source shown (#15968)", async () => {
  // (IPython 9.15.0: lines 1 and 2; web/cocalc/input-journal.js tells the frames apart by the source lines)
  const run = await session();
  for (const sage of [false, true]) {
    await run("\n\n\ndef fail():\n    raise ValueError", { sage });
    assert.equal((await run("\n\nfail()", { sage })).text, 'Traceback (most recent call last):\n  File "<cell>", line 1, in <module>\n    fail()\n  File "<cell>", line 2, in fail\n    raise ValueError\nValueError\n');
  }
});

test("notebook: a cell's leading blank lines aren't counted in its errors' lines, as IPython drops them (#15968)", async () => {
  const run = await session();
  // (IPython 9.15.0: leading_empty_lines, lines of only whitespace too)
  for (const [code, line] of [["\n\n1 +", 1], ["   \n\t\n1 +", 1], ["\u00a0\n\u3000\n1 +", 1], ["\r\n\r\n1 +", 1], ["\n\nx = 1\n\n1 +", 3], ["1 +", 1], ["# c\n\n1 +", 3]] as const) {
    for (const sage of [false, true]) {
      const r = await run(code, { count: 1, sage });
      assert.equal(r.text, [`  Cell In[1], line ${line}`, "    1 +", "       ^", "SyntaxError: invalid syntax", ""].join("\n"), JSON.stringify([code, sage]));
    }
  }
  for (const [code, line] of [["\n\nx = 1\nraise ValueError", 2], ["  \n\nx = 1\nraise ValueError", 2], ["\n\n  x = 1\n  raise ValueError", 2], ["x = 1\nraise ValueError", 2], ["x = 1\n\nraise ValueError", 3]] as const) {
    for (const sage of [false, true]) {
      const r = await run(code, { count: 2, sage });
      assert.equal(r.text, `Traceback (most recent call last):\n  File "<cell>", line ${line}, in <module>\n    raise ValueError\nValueError\n`, JSON.stringify([code, sage]));
    }
  }
  // (a function's first line and an assigned magic's line are the same text's)
  assert.equal((await run("\n\ndef f():\n    return 1\nprint(f.__code__.co_firstlineno)")).text, "1\n");
  // (its code in the cell's own tree, so it sees a function's names: only when its line is the one marked)
  assert.match((await run("\n\ndef g():\n    z = 6\n    v = %time z * 7\n    return v\nprint(g())")).text, /^42$/m);
  // (page-order scoping's initialization line keeps its place, before the statement after it)
  const init = "if 'x' in (lambda: 0).__globals__ or 'x' in (lambda: 0).__builtins__: x\u02b92 = (lambda: x)()  # page-order scoping";
  await run("x = 5");
  assert.equal((await run(`\n\nprint('a')\nx = 6\n${init}\nprint(x\u02b92)`, { scoped: { "x\u02b92": "x" } })).text, "a\n6\n");
  // (and inside a line, after a docstring a form feed comes before, which ends a line for IPython: by its column there)
  await run("y = 7");
  const split = await run(`\n\n\f"doc"; # page-order scoping: the line goes on after the next\n${init.replaceAll("x", "y")}\nprint(y\u02b92)`, { scoped: { "y\u02b92": "y" } });
  assert.equal(split.text, "7\n");
  // (the Console's input is as given; Magma and MATLAB count their own cells' lines)
  assert.match((await run("\n\nx = (1 2)", { repl: true })).text, /line 3\n/);
  assert.match((await run("\n\nx := ;", { magma: true })).text, /\(line 3\)/);
  assert.match((await run("\n\ny = (1", { matlab: true })).text, /line 3\n/);
});

test("notebook: no count, a console line, or a SyntaxError raised running the cell keep CPython's form", async () => {
  const run = await session();
  // (no count sent: a board's run)
  assert.equal((await run("x = (1 2)")).text, ['  File "<cell>", line 1', "    x = (1 2)", "         ^^^", "SyntaxError: invalid syntax. Perhaps you forgot a comma?", ""].join("\n"));
  // (the Console's line, CPython's <stdin>)
  assert.match((await run("x = (1 2)", { count: 3, repl: true })).text, /^ {2}File "<stdin>", line 1\n/);
  // (raised by code the cell runs: a traceback with its frames, the error's own lines CPython's)
  const ex = (await run("exec('1 +')", { count: 4 })).text;
  assert.match(ex, /^Traceback \(most recent call last\):\n/);
  assert.match(ex, / {2}File "<string>", line 1\n {4}1 \+\n {7}\^\nSyntaxError: invalid syntax\n$/);
  const co = (await run("compile('x = (1 2)', '<cell>', 'exec')", { count: 5 })).text;
  assert.match(co, /^Traceback \(most recent call last\):\n/);
  assert.match(co, / {2}File "<cell>", line 1\n {4}x = \(1 2\)\n {9}\^\^\^\nSyntaxError/);
  assert.doesNotMatch((await run("raise SyntaxError('boo')", { count: 6 })).text, /Cell In/);
});

test("a script and -c keep CPython's syntax error", () => {
  const cli = join(__dirname, "..", "src", "cli.js");
  const r = spawnSync(process.execPath, [cli, "-c", "x = 1\ny = (1 2)"], { encoding: "utf8" });
  assert.equal(r.status, 1);
  assert.equal(r.stderr, ['  File "<string>", line 2', "    y = (1 2)", "         ^^^", "SyntaxError: invalid syntax. Perhaps you forgot a comma?", ""].join("\n"));
});

test("Jupyter kernel: a cell's syntax error is IPython's, Cell In[N] with its execution count (the next one when it doesn't count)", async () => {
  const k = await startKernel([], {}, undefined, { kernel: (conn) => [join(__dirname, "..", "src", "cli.js"), "--jupyter-kernel", conn] });
  try {
    assert.ok(k.started, k.out.stderr);
    assert.equal((await k.exec("1")).status, "ok");
    const tb = (count: number, line: number, text: string, caret: number, err: string) => [`  Cell In[${count}], line ${line}`, `    ${text}`, " ".repeat(caret) + "^", err];
    const comma = "SyntaxError: invalid syntax. Perhaps you forgot a comma?";
    let reply = await k.exec("def f():\nreturn 1");
    assert.deepEqual([reply.execution_count, reply.traceback], [2, tb(2, 2, "return 1", 4, "IndentationError: expected an indented block after function definition on line 1")]);
    reply = await k.exec("x = 1\ny = (1 2)");
    assert.deepEqual(reply.traceback, tb(3, 2, "y = (1 2)", 9, comma));
    // (IPython's execution_count as the run starts: the next one, for a run that doesn't count)
    assert.deepEqual((await k.exec("x = (1 2)", false, false)).traceback, tb(4, 1, "x = (1 2)", 9, comma));
    assert.deepEqual((await k.exec("x = (1 2)", true)).traceback, tb(4, 1, "x = (1 2)", 9, comma));
    reply = await k.exec("def g():\n\tif 1:\n\t\treturn (1 2)");
    assert.deepEqual([reply.execution_count, reply.traceback], [4, tb(4, 3, "return (1 2)", 12, comma)]);
    assert.deepEqual((await k.exec("print('hi'")).traceback, tb(5, 1, "print('hi'", 14, "_IncompleteInputError: incomplete input"));
    // (leading blank lines aren't counted, #15968)
    assert.equal((await k.exec("\n \n1 +")).traceback[0], "  Cell In[6], line 1");
    assert.match((await k.exec("\n\nx = 1\nraise ValueError")).traceback.join("\n"), /File "<cell>", line 2, in <module>\n {4}raise ValueError/);
    // (raised running the cell: CPython's traceback)
    assert.match((await k.exec("exec('1 +')")).traceback[0], /^Traceback/);
  } finally {
    k.close();
    await k.stop();
  }
});

test("Jupyter kernel: a blank request isn't counted, so later syntax errors say IPython's Cell In[N] (ipykernel 7.4)", async () => {
  const k = await startKernel([], {}, undefined, { kernel: (conn) => [join(__dirname, "..", "src", "cli.js"), "--jupyter-kernel", conn] });
  try {
    assert.ok(k.started, k.out.stderr);
    // (IPython 9.19.1, ipykernel 7.4.0: "" and "   \n" reply 0, their execute_input 1; "# comment" 1; then In[2])
    const input = async (code: string) => (await k.outputs(code)).find((m) => m.msg_type === "execute_input")?.content.execution_count;
    assert.equal(await input(""), 1);
    assert.equal((await k.exec("   \n")).execution_count, 0);
    // (whitespace Python's tokenizer refuses is blank too: U+00A0 alone replies ok, uncounted, nothing run)
    const nbsp = await k.exec("\u00a0");
    assert.deepEqual([nbsp.status, nbsp.execution_count, nbsp.traceback], ["ok", 0, undefined]);
    assert.equal(await input("\u00a0\n\u3000"), 1);
    assert.equal((await k.exec("# comment")).execution_count, 1);
    const reply = await k.exec("x = (1 2)");
    assert.deepEqual([reply.execution_count, reply.traceback], [2, ["  Cell In[2], line 1", "    x = (1 2)", "         ^", "SyntaxError: invalid syntax. Perhaps you forgot a comma?"]]);
  } finally {
    k.close();
    await k.stop();
  }
});
