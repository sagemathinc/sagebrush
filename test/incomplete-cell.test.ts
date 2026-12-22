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
  // (a bracket left open on a line ending in a comment, #6472, #7726)
  ["x = (1 # comment", 1, "x = (1 # comment", 16],
  ["def f(x=  # c", 1, "def f(x=  # c", 13],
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
    // (the last line ending in a comment or a backslash, the brackets still open: #6472)
    "x = [1,  # c", "x = (1 +  # c", "class A(B  # c", "x = {1:  # c", "f(a,\n  b,  # c", "x = (\n  # c", "if (a and  # c\n  b  # d", "x = (1  #",
    "x = ('#'  # c", "x = (1  # c \\", "x = (1 + \\", "x = [1, \\", "x = f\"{1 +  # c", "x = f\"{1 +  # c}\"", "x = f\"{1 \\",
    // (an f-string's field left open inside brackets, perhaps ending in a comment; a comment holding U+2028 or U+2029,
    //  which Python doesn't read as a line break)
    "print(f\"{1 +", "x = [f\"{1 +", "d = {\"a\": f\"{1 +", "x = (f\"{1 + # c", "x = [1, f\"{1 +  # c}\"",
    "x = f\"{1 + # a\u2028b", "x = f\"{1 + # a\u2029b", "x = (1 # a\u2028b", "try:  # a\u2028b", "try:  # a\u2029b",
    "s = \"hello\\", "s = b'a\\", "s = rb'a\\", "x = [1, 'a\\", "s = 'a'\nt = 'b\\", "if x:\n    s = 'a\\", "s = 'a\\\\\\", "s = 'hello\\\n",
    "s = 'hello\\\r\n", "f('a\\\n", "print(42) \\\r\n", "return 1 \\\n", "def f():\n    return 1 \\\n", "x = [1,\n 2 \\", "@dec \\", "for x in \\",
    "x = 1; \\", "print(1)\nx = 1 +\\\n"]) {
    assert.equal((await run(code)).ename, "_IncompleteInputError", JSON.stringify(code));
  }
  for (const [code, ename, evalue] of [["@", "SyntaxError", "invalid syntax"], ["@dec +", "SyntaxError", "invalid syntax"], ["x = (1 2", "SyntaxError", "'(' was never closed"],
    ["x = 1 +\ns = \'\'\'abc", "SyntaxError", "unterminated triple-quoted string literal (detected at line 2)"], ["print(\'\'\'a\nb\'\'\'\nfor i in x:", "SyntaxError", "'(' was never closed"],
    ["x = 1 +", "SyntaxError", "invalid syntax"], ["f(1 2", "SyntaxError", "'(' was never closed"], ["x = f\"abc", "SyntaxError", "unterminated f-string literal (detected at line 1)"],
    ["x = (1 2  # c", "SyntaxError", "'(' was never closed"], ["x = (1  # c\n2", "SyntaxError", "'(' was never closed"], ["x = (1 2 \\", "SyntaxError", "'(' was never closed"],
    ["x = 1 +  # c", "SyntaxError", "invalid syntax"], ["print(f\"{1 2", "SyntaxError", "'{' was never closed"],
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

test("notebook: a line of only whitespace, a non-breaking space or U+3000 too, is a blank line, as IPython 9.19 makes it (#6454)", async () => {
  const run = await session();
  // (incomplete input at the blank line, not "invalid non-printable character U+00A0"; the line ending the cell
  //  counts, as IPython adds its line break before it blanks it)
  for (const [code, line] of [["def f():\n\u00a0", 2], ["def f():\n\u00a0\n", 2], ["def f():\n\u00a0\n\u00a0", 3], ["def f():\n\u00a0\n\n", 3],
    ["def f():\n\u3000", 2], ["def f():\n\t\u00a0\t", 2], ["def f():\n\u2028", 2], ["def f():\n\u0085", 2], ["def f():\n\t", 2], ["def f():\n ", 2],
    ["x = (\n\u00a0", 2], ["@dec\n\u00a0", 2], ["s = '''a\n\u00a0", 1]] as const) {
    const r = await run(code);
    assert.deepEqual([r.ename, r.evalue], ["_IncompleteInputError", `incomplete input (<cell>, line ${line})`], JSON.stringify(code));
    if (line > 1) assert.deepEqual(r.text.trimEnd().split("\n").slice(-3), ["    ", "    ^", "_IncompleteInputError: incomplete input"], JSON.stringify(code));
  }
  // (a complete cell with such lines runs; inside a string the line is empty too, as IPython's)
  for (const code of ["x = 1\n\u00a0", "\u00a0", "x = 1\n\u00a0\ny = 2", "print(\n\u00a0\n1)", "x = 1 \\\n\u00a0", "def f():\n    pass\n\u00a0",
    "s = '''\n\u00a0\n  \n\u3000\t\n'''\nassert s == '\\n\\n\\n\\n', repr(s)", "s = '''a\n\u00a0b\n'''\nassert s == 'a\\n\\u00a0b\\n', repr(s)"]) {
    assert.deepEqual([(await run(code)).ename], [null], JSON.stringify(code));
  }
  // (code wrong in itself keeps its error: a block with no body before the next line, a line with code after its
  //  non-breaking space, and U+200B, which isn't whitespace)
  for (const [code, ename, evalue] of [["def f():\n\u00a0\nx = 1", "IndentationError", "expected an indented block after function definition on line 1 (<cell>, line 3)"],
    ["def f():\n\u00a0# c", "SyntaxError", "invalid non-printable character U+00A0 (<cell>, line 2)"],
    ["print(1)\u00a0", "SyntaxError", "invalid non-printable character U+00A0 (<cell>, line 1)"],
    ["def f():\n\u200b", "SyntaxError", "invalid non-printable character U+200B (<cell>, line 2)"],
    ["x = 1 +\n\u00a0", "SyntaxError", "invalid syntax (<cell>, line 1)"]] as const) {
    const r = await run(code);
    assert.deepEqual([r.ename, r.evalue], [ename, evalue], JSON.stringify(code));
  }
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

test("notebook: incomplete input in %time and %timeit, line or cell magic, is _IncompleteInputError on the snippet's line (IPython 9)", async () => {
  const run = await session();
  for (const [code, where] of [["%time def f():", "<timed eval>, line 1"], ["%%time\ndef f():", "<cell>, line 1"], ["%timeit def f():", "<magic-timeit>, line 1"],
    ["%%timeit\ndef f():", "<cell>, line 1"], ["%timeit x = (", "<magic-timeit>, line 1"], ["%%timeit -n1 -r1\nx = 1\nif x:", "<cell>, line 2"], ["\n%%time\nfor i in x:", "<cell>, line 1"]] as const) {
    const r = await run(code);
    assert.deepEqual([r.ename, r.evalue], ["_IncompleteInputError", `incomplete input (${where})`], JSON.stringify(code));
    assert.match(r.text, /\n_IncompleteInputError: incomplete input\n*$/, JSON.stringify(code));
  }
  // (code wrong in itself keeps its error, and a complete statement is timed)
  assert.deepEqual([(await run("%time x = 1 +")).ename, (await run("%%time\nx = 1 +")).ename], ["SyntaxError", "SyntaxError"]);
  assert.equal((await run("%time y = 1")).ename, null);
  assert.equal((await run("%timeit -n1 -r1 y = 1")).ename, null);
  // (review of #7684, against IPython 9.15: blank lines at a body's start are dropped; `match` and a bracket left open
  // after a comment or an import are incomplete too)
  for (const [code, where] of [["%%time\n\ndef f():", "<cell>, line 1"], ["%%timeit -n1 -r1\n\ndef f():", "<cell>, line 1"], ["%timeit match 1:", "<magic-timeit>, line 1"],
    ["%%time\nmatch 1:", "<cell>, line 1"], ["%time x = ( # comment", "<timed eval>, line 1"], ["%time from math import (", "<timed eval>, line 1"],
    ["match 1:", "<cell>, line 1"], ["x = ( # comment", "<cell>, line 1"]] as const) {
    assert.deepEqual([(await run(code)).ename, (await run(code)).evalue], ["_IncompleteInputError", `incomplete input (${where})`], JSON.stringify(code));
  }
  // (an unterminated triple-quoted string in a %time line stays a SyntaxError; Python that calls the magic's function
  // itself keeps the cell's own lines; a %time line of two lines is never incomplete)
  assert.deepEqual([(await run("%time s = '''abc")).ename, (await run("%time s = '''abc")).evalue], ["SyntaxError", "unterminated triple-quoted string literal (detected at line 1) (<timed eval>, line 1)"]);
  assert.equal((await run('__pyjs_cell_magic__("time", "", "pass")\ndef f():')).evalue, "incomplete input (<cell>, line 2)");
  assert.equal((await run('get_ipython().run_line_magic("time", "x = 1" + chr(10) + "def f():")')).ename, "IndentationError");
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

test("Jupyter kernel: a line of only whitespace is blank in a cell and in is_complete, as IPython 9.19 (#6454)", async () => {
  const k = await startKernel([], {}, undefined, { kernel: (conn) => [join(__dirname, "..", "src", "cli.js"), "--jupyter-kernel", conn] });
  try {
    assert.ok(k.started, k.out.stderr);
    const reply = await k.exec("def f():\n\u00a0");
    assert.deepEqual([reply.status, reply.ename, reply.evalue], ["error", "_IncompleteInputError", "incomplete input (<cell>, line 2)"]);
    // (IPython's check_complete: a block ended by a whitespace line is complete, U+0085 too; an open one isn't)
    for (const code of ["def f():\n    pass\n\u0085", "def f():\n    pass\n\u00a0", "x = 1\n\u3000", "def f():\n    pass\n"]) {
      assert.deepEqual(await k.isComplete(code), { status: "complete" }, JSON.stringify(code));
    }
    // (a bracket or string left open goes on past a whitespace or empty line)
    for (const code of ["def f():\n    pass", "x = (\n\u00a0", "def f():\n    return (\n\u0085", "def f():\n    return (\n", "def f():\n    return \'\'\'a\n\u0085"]) {
      assert.equal((await k.isComplete(code)).status, "incomplete", JSON.stringify(code));
    }
  } finally {
    k.close();
    await k.stop();
  }
});

test("the Python prompt keeps a whitespace line as CPython 3.14's does: in a string, and ending a block (#6454)", () => {
  const cli = join(__dirname, "..", "src", "cli.js");
  // (a line of one space inside a string stays, unlike a notebook cell's)
  const r = spawnSync(process.execPath, [cli, "-q", "-i"], { input: "s = '''a\n \nb'''\nprint(repr(s))\n", encoding: "utf8" });
  assert.match(r.stdout, /'a\\n \\nb'/, r.stdout + r.stderr);
  // (a line of U+0085 ends the block, the prompt not waiting on: CPython's non-printable character error, then the
  //  next line runs)
  const u = spawnSync(process.execPath, [cli, "-q", "-i"], { input: "def f():\n    pass\n\u0085\nprint('after')\n", encoding: "utf8", timeout: 20000 });
  assert.match(u.stderr, /SyntaxError: invalid non-printable character U\+0085/, u.stderr);
  assert.match(u.stdout, /after/, u.stdout + u.stderr);
  // (but not inside a string or bracket a block leaves open: CPython 3.14's prompt reads on to its end)
  for (const [input, out] of [["def f():\n    return \'\'\'a\n\u0085\nb\'\'\'\n\nprint(repr(f()))\n", "'a\\n\\x85\\nb'"],
    ["def f():\n    x = [1,\n \n 2]\n    return x\n\nprint(f())\n", "[1, 2]"]]) {
    const o = spawnSync(process.execPath, [cli, "-q", "-i"], { input, encoding: "utf8", timeout: 20000 });
    assert.ok(o.stdout.includes(out), JSON.stringify(input) + ": " + o.stdout + o.stderr);
  }
});
