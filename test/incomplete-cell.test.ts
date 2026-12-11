import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { join } from "node:path";
import { startKernel } from "./kernel-harness";

// A notebook cell whose input stops too soon (a block's header with nothing after it, a bracket never closed, a
// string never ended, a decorator alone) raises _IncompleteInputError, "incomplete input", as IPython 9 on CPython
// 3.14 does, at the end of the cell's last line (src/compile.ts incompleteCell); code wrong in itself keeps its
// SyntaxError or IndentationError; and a script or `-c` keeps CPython's own IndentationError.  Cases checked against
// IPython 9.15.0 on CPython 3.14.10 (ipykernel 7.3.0).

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
    return { ename: err[0]?.exception.ename ?? null, evalue: err[0]?.exception.evalue ?? null, text: err.map((m) => m.text).join("") };
  };
}

const INCOMPLETE: [string, number, string, number][] = [
  // (cell, line, that line, caret column after the 4-space indent)
  ["def f():", 1, "def f():", 8],
  ["class A:", 1, "class A:", 8],
  ["x = 1\nif x:", 2, "if x:", 5],
  ["for i in range(3):", 1, "for i in range(3):", 18],
  ["def f():  # a comment", 1, "def f():  # a comment", 21],
  ["def g():\n    '''doc'''\ndef h():", 3, "def h():", 8],
  ["try:", 1, "try:", 4],
  ["if True:\n    pass\nelse:", 3, "else:", 5],
  ["x = (", 1, "x = (", 5],
  ["s = '''abc", 1, "s = '''abc", 4],
  ["print(1)\ndef f():", 2, "def f():", 8],
  ["@decorator", 1, "@decorator", 10],
  // (a single-quoted string whose line ends in a backslash, at the string's start as a triple-quoted one; and a cell
  //  typed with a line break after its last backslash, as CPython 3.14.10 compiles them with incomplete input allowed)
  ["s = 'hello\\", 1, "s = 'hello\\", 4],
  ["f('a\\", 1, "f('a\\", 2],
  ["s = 'a\\\nb\\", 1, "s = 'a\\", 4],
  ["x = 1 + \\\n", 1, "x = 1 + \\", 9],
  // (the input ends inside a continued line, whatever else it lacks: a header, a lambda's body, a string in a header or
  //  a default value, a try's handler; a cell that would run but for its last backslash)
  ["if True \\\n", 1, "if True \\", 9],
  ["x = lambda \\\n", 1, "x = lambda \\", 12],
  ["print(42) \\\n", 1, "print(42) \\", 11],
  ["if 'a\\", 1, "if 'a\\", 3],
  ["def f(x='a\\", 1, "def f(x='a\\", 8],
  ["try:\n    s = 'a\\", 2, "s = 'a\\", 4],
  ["x = (f\"{\"(\"}\", 'a\\", 1, "x = (f\"{\"(\"}\", 'a\\", 15],
  ["x = (1 + \\", 1, "x = (1 + \\", 10],
  ["x = (1 # c \\", 1, "x = (1 # c \\", 12],
];

test("notebook: a cell whose input stops too soon raises _IncompleteInputError at its last line's end", async () => {
  const run = await session();
  for (const [code, line, text, caret] of INCOMPLETE) {
    const r = await run(code);
    assert.deepEqual([r.ename, r.evalue], ["_IncompleteInputError", `incomplete input (<cell>, line ${line})`], code);
    const tail = r.text.trimEnd().split("\n").slice(-3);
    assert.deepEqual(tail, [`    ${text}`, " ".repeat(4 + caret) + "^", "_IncompleteInputError: incomplete input"], `${code}: ${JSON.stringify(tail)}`);
  }
  // (nothing ran: a cell printing first and ending incomplete prints nothing, as IPython)
  assert.equal((await run("print(1)\ndef f():")).ename, "_IncompleteInputError");
  assert.equal((await run("y6452 = 42 \\\n")).ename, "_IncompleteInputError");
  assert.equal((await run("y6452")).ename, "NameError");
  // (a line break after a backslash's line break ends it: the cell is complete and runs)
  assert.deepEqual([(await run("print(42) \\\n\n")).ename, (await run("x = 1  # c \\\n")).ename], [null, null]);
  // (so does a bare CR after it, LF CR or CR CR, the session's LF completing it as IPython's does: the cell runs; a cell
  //  ending in the backslash and one CR is still incomplete, and one that parses keeps the compiler's error)
  for (const end of ["\n\r", "\r\r"]) {
    assert.equal((await run("z6452 = 42 \\" + end)).ename, null, JSON.stringify(end));
    assert.equal((await run("assert z6452 == 42; del z6452")).ename, null, JSON.stringify(end));
  }
  assert.equal((await run("print(42) \\\r")).ename, "_IncompleteInputError");
  assert.deepEqual([(await run("return 1 \\\n\r")).evalue], ["'return' outside function (<cell>, line 1)"]);
});

test("notebook: more incomplete shapes, and code wrong before or inside an unfinished part keeps its own error (IPython 9.15)", async () => {
  const run = await session();
  for (const code of ["@dec(\n  1\n)", "@dec\n# comment", "def f():\n    @dec", "s = f\'\'\'abc", "s = t\'\'\'abc", "def f(x: '😀'):", "def f():  # 😀",
    "try:\n    pass", "def f():\n    if x:", "x = [1,\n 2", "if x:\n    pass\nelif y:", "x = 1 \\", "lambda: (", "f(a,\n  b,", "try:",
    "x = {1:", "x = [i for i in", "x = (1 +", "def f(x=", "x = f\"{1 +", "class A(B", "if (a and", "f(x)(", "d = {\"a\": [1,",
    "s = \"hello\\", "s = b'a\\", "s = rb'a\\", "x = [1, 'a\\", "s = 'a'\nt = 'b\\", "if x:\n    s = 'a\\", "s = 'a\\\\\\", "s = 'hello\\\n",
    "s = 'hello\\\r\n", "f('a\\\n", "print(42) \\\r\n", "return 1 \\\n", "def f():\n    return 1 \\\n", "x = [1,\n 2 \\", "@dec \\", "for x in \\",
    "x = 1; \\", "print(1)\nx = 1 +\\\n"]) {
    assert.equal((await run(code)).ename, "_IncompleteInputError", JSON.stringify(code));
  }
  for (const [code, ename, evalue] of [["@", "SyntaxError", "invalid syntax"], ["@dec +", "SyntaxError", "invalid syntax"], ["x = (1 2", "SyntaxError", "'(' was never closed"],
    ["x = 1 +\ns = \'\'\'abc", "SyntaxError", "unterminated triple-quoted string literal (detected at line 2)"], ["print(\'\'\'a\nb\'\'\'\nfor i in x:", "SyntaxError", "'(' was never closed"],
    ["x = 1 +", "SyntaxError", "invalid syntax"], ["f(1 2", "SyntaxError", "'(' was never closed"], ["x = f\"abc", "SyntaxError", "unterminated f-string literal (detected at line 1)"],
    ["s = f'a\\", "SyntaxError", "unterminated f-string literal (detected at line 1)"], ["s = t'a\\", "SyntaxError", "unterminated t-string literal (detected at line 1)"],
    ["s = 'a\\\\", "SyntaxError", "unterminated string literal (detected at line 1)"], ["s = 'a\\\nb", "SyntaxError", "unterminated string literal (detected at line 2)"],
    ["s = 'hello\\\n\n", "SyntaxError", "unterminated string literal (detected at line 2)"], ["x = 1 +\ns = 'a\\", "SyntaxError", "unterminated string literal (detected at line 2)"],
    ["x = 1 + \\\n\n", "SyntaxError", "invalid syntax"], ["if True \\\n\n", "SyntaxError", "expected ':'"], ["x = 1 +\ny = 2 \\", "SyntaxError", "invalid syntax"]] as const) {
    const r = await run(code);
    assert.deepEqual([r.ename, (r.evalue ?? "").replace(/ \(<cell>, line \d+\)$/, "")], [ename, evalue], JSON.stringify(code));
  }
  // (where it is said: the last line, one line break dropped as IPython reads a cell, CR line ends read as line ends;
  // the offset in code points, as CPython's)
  assert.equal((await run("def f():\n\n")).evalue, "incomplete input (<cell>, line 2)");
  assert.equal((await run("def f():\n")).evalue, "incomplete input (<cell>, line 1)");
  assert.equal((await run("x = 1\rdef f():\r")).evalue, "incomplete input (<cell>, line 2)");
  assert.equal((await run("def f():\r\n")).evalue, "incomplete input (<cell>, line 1)");
  // (a character outside the BMP is one column: the caret one past the line's end, as IPython's offset 10 puts it)
  const emoji = (await run("x = ('😃',")).text.trimEnd().split("\n").slice(-3);
  assert.deepEqual(emoji, ["    x = ('😃',", " ".repeat(4 + 9) + "^", "_IncompleteInputError: incomplete input"], JSON.stringify(emoji));
});

test("notebook: code wrong in itself keeps its error; a complete cell runs; the type is CPython's builtin", async () => {
  const run = await session();
  assert.deepEqual((await run("def f():\nreturn 1")).ename, "IndentationError");
  assert.deepEqual([(await run("def f()")).ename, (await run("def f()")).evalue], ["SyntaxError", "expected ':' (<cell>, line 1)"]);
  assert.deepEqual((await run("x = 1 +")).ename, "SyntaxError");
  assert.equal((await run("def f():\n    return 1\nassert f() == 1")).ename, null);
  assert.equal((await run("assert issubclass(_IncompleteInputError, SyntaxError) and _IncompleteInputError.__module__ == 'builtins'")).ename, null);
  // (a cell that parses is complete: the compiler's own errors stay, as IPython's)
  for (const [code, evalue] of [["return 1", "'return' outside function"], ["break", "'break' outside loop"], ["def f(x, x):\n    pass", "duplicate argument 'x' in function definition"]]) {
    const r = await run(code);
    assert.deepEqual([r.ename, (r.evalue ?? "").replace(/ \(<cell>, line \d+\)$/, "")], ["SyntaxError", evalue], JSON.stringify(code));
  }
});

test("notebook: a long cell of finished try blocks ending in an error is answered quickly, its own error", async () => {
  const run = await session();
  const code = "try:\n    pass\nexcept Exception:\n    pass\n".repeat(250) + "x = 1 +";
  const t0 = Date.now();
  const r = await run(code);
  const ms = Date.now() - t0;
  assert.deepEqual([r.ename, r.evalue], ["SyntaxError", "invalid syntax (<cell>, line 1001)"]);
  assert.ok(ms < 2000, `${ms} ms`);
  // (a try left open at the end of a long cell is still incomplete)
  assert.equal((await run("try:\n    pass\nexcept Exception:\n    pass\n".repeat(250) + "try:\n    pass")).ename, "_IncompleteInputError");
});

test("a script and -c keep CPython's own IndentationError (incomplete input is only a cell's)", () => {
  const cli = join(__dirname, "..", "src", "cli.js");
  const r = spawnSync(process.execPath, [cli, "-c", "def f():"], { encoding: "utf8" });
  assert.equal(r.status, 1);
  assert.match(r.stderr, /IndentationError: expected an indented block after function definition on line 1\n$/);
});

test("Jupyter kernel: the error reply and its IOPub error are _IncompleteInputError", async () => {
  const k = await startKernel([], {}, undefined, { kernel: (conn) => [join(__dirname, "..", "src", "cli.js"), "--jupyter-kernel", conn] });
  try {
    assert.ok(k.started, k.out.stderr);
    const reply = await k.exec("class A:");
    assert.deepEqual([reply.status, reply.ename, reply.evalue], ["error", "_IncompleteInputError", "incomplete input (<cell>, line 1)"]);
    assert.equal((await k.exec("x = 1 +")).ename, "SyntaxError");
  } finally {
    k.close();
    await k.stop();
  }
});
