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
});

test("notebook: code wrong in itself keeps its error; a complete cell runs; the type is CPython's builtin", async () => {
  const run = await session();
  assert.deepEqual((await run("def f():\nreturn 1")).ename, "IndentationError");
  assert.deepEqual([(await run("def f()")).ename, (await run("def f()")).evalue], ["SyntaxError", "expected ':' (<cell>, line 1)"]);
  assert.deepEqual((await run("x = 1 +")).ename, "SyntaxError");
  assert.equal((await run("def f():\n    return 1\nassert f() == 1")).ename, null);
  assert.equal((await run("assert issubclass(_IncompleteInputError, SyntaxError) and _IncompleteInputError.__module__ == 'builtins'")).ename, null);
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
