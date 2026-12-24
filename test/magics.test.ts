import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync, utimesSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import { magicSyntax, classCellReport } from "../src/magic-syntax";
import { analyzeCell } from "../src/dataflow";
import { needsMore } from "../src/interactive";

// IPython's magics: src/magic-syntax.ts (the syntax, and the code %time and
// %timeit run expanded into the cell) and lib/_pyjs_magic.py (the magics;
// every one Sagebrush does not have is an error).

// (outputs with the times taken replaced; a time as IPython prints it, %.3g, so "1e+03 µs" too)
const T = String.raw`[\d.]+(?:e[+-]\d+)?`;
const untimed = (s: string) => s
  .replace(new RegExp(`Wall time: ${T} (s|ms|µs|ns)\n`, "g"), "WALL\n")
  .replace(new RegExp(`The slowest run took ${T} times longer[^\n]*\n`, "g"), "")
  .replace(new RegExp(`${T} (s|ms|µs|ns) ± ${T} (s|ms|µs|ns) per loop`, "g"), "T per loop");

test("the times are replaced however IPython prints them (%.3g: '1e+03 µs' too)", () => {
  assert.equal(untimed("Wall time: 1e+03 µs\n"), "WALL\n");
  assert.equal(untimed("Wall time: 1.23 ms\n"), "WALL\n");
  assert.equal(untimed("Wall time: 2.5e-05 s\n"), "WALL\n");
  assert.equal(untimed("The slowest run took 1e+03 times longer than the fastest.\nok\n"), "ok\n");
  assert.equal(untimed("1e+03 µs ± 12.3 µs per loop (mean ± std. dev. of 7 runs, 1 loop each)"), "T per loop (mean ± std. dev. of 7 runs, 1 loop each)");
  assert.equal(untimed("4.56 ns ± 1e+03 ns per loop"), "T per loop");
});

async function session() {
  const { notebookSession } = require("../src/notebook-session");
  const msgs: any[] = [];
  const s = notebookSession((m: any) => msgs.push(m), { captureStreams: true });
  await s.ready;
  let id = 1000 * Math.floor(Math.random() * 1000);
  return {
    async run(code: string, extra: object = {}) {
      const n = ++id;
      await s.handle({ id: n, code, ...extra });
      const out = msgs.filter((m) => m.id === n && m.stream === "stdout").map((m) => m.text).join("");
      const err = msgs.filter((m) => m.id === n && m.stream === "stderr").map((m) => m.text).join("");
      return { out: untimed(out), err, failed: !!msgs.find((m) => m.id === n && m.done)?.error };
    },
  };
}

test("magic syntax: %line, %%cell and !shell lines at a statement's start become calls", () => {
  assert.equal(magicSyntax("%matplotlib inline"), '__pyjs_magic__("matplotlib", "inline")');
  assert.equal(magicSyntax("%reload_ext autoreload\n%autoreload 2\nx = 1"),
    '__pyjs_magic__("reload_ext", "autoreload")\n__pyjs_magic__("autoreload", "2")\nx = 1');
  assert.equal(magicSyntax("for i in range(3):\n    %time f(i)"), 'for i in range(3):\n    __pyjs_magic__("time", "f(i)")');
  assert.equal(magicSyntax("!pip install numpy"), '__pyjs_magic__("system", "pip install numpy")');
  // pip install at a statement's start, as IPython's automagic: %pip (never Python, where two names can't stand side
  // by side); pip as a name is Python as before
  assert.equal(magicSyntax("pip install numpy"), '__pyjs_magic__("pip", "install numpy")');
  assert.equal(magicSyntax("x = 1\n  pip3 install 'a[b]'  "), "x = 1\n  __pyjs_magic__(\"pip\", \"install 'a[b]'\")");
  for (const src of ["pip = 3\nprint(pip)", "pip.install(x)", "pipx install a", "s = '''\npip install a\n'''", "f(pip,\n  install)"]) assert.equal(magicSyntax(src), src);
  // %%time and %%timeit: the body stays code, on its lines; other cell magics' bodies are text
  assert.equal(magicSyntax("%%time\nx = 1\ny = 2"), '__pyjs_cell_magic__("time", "")\nx = 1\ny = 2');
  assert.equal(magicSyntax("\n%%timeit -n 3 a = 1\na + 1"), '\n__pyjs_cell_magic__("timeit", "-n 3 a = 1")\na + 1');
  assert.equal(magicSyntax("%%time --bad\nx = 1"), '__pyjs_cell_magic__("time", "--bad", "x = 1")');
  assert.equal(magicSyntax("%%capture\nprint(1)"), '__pyjs_cell_magic__("capture", "", "print(1)")');
  // a magic's line is opaque: an unbalanced quote in it does not hide the next line
  assert.equal(magicSyntax("!echo it's\n%time 1"), '__pyjs_magic__("system", "echo it\'s")\n__pyjs_magic__("time", "1")');
  // not at a statement's start: modulo, strings, brackets, backslashes, comments
  for (const src of ["x = 5 %3", "s = '''\n%time x\n'''", "f(1,\n  %2)", "y = 1 + \\\n%2", "a != b", "x = 1  # %time", "s = '%d' % 3"]) assert.equal(magicSyntax(src), src);
  assert.equal(magicSyntax("s = '%d' % 3\n%time s"), "s = '%d' % 3\n__pyjs_magic__(\"time\", \"s\")");
  // assigned from a line magic or a shell command, as IPython's MagicAssign and SystemAssign (#6457)
  assert.equal(magicSyntax("x = %time 1+1"), 'x = __pyjs_magic__("time", "1+1")');
  assert.equal(magicSyntax("  a.b, *c[0] =%pwd"), '  a.b, *c[0] = __pyjs_magic__("pwd", "")');
  assert.equal(magicSyntax("r = !ls -l"), 'r = __pyjs_magic__("system", "ls -l")');
  for (const src of ["x == %y", "x != 3", "print('x = %d' % 3)", "x = 5 % 3", "f(a,\n  b = %c)", "s = '''\nx = %time 1\n'''"]) assert.equal(magicSyntax(src), src);
  // any target with no quote, # or % in it, brackets balanced, not an augmented assignment
  assert.equal(magicSyntax("a[-1] = %time 6"), 'a[-1] = __pyjs_magic__("time", "6")');
  assert.equal(magicSyntax("a[1:] = %time [6]"), 'a[1:] = __pyjs_magic__("time", "[6]")');
  for (const src of ["x += %y", "x //= %y", "f(a = %y)", "x != !y"]) assert.equal(magicSyntax(src), src);
  // a magic line continued with a backslash is one magic, its other lines left blank
  assert.equal(magicSyntax("x = %time 1 + \\\n 2\ny"), 'x = __pyjs_magic__("time", "1 +   2")\n\ny');
  assert.equal(magicSyntax("%time 1 + \\\n 2"), '__pyjs_magic__("time", "1 +   2")\n');
  // (joined with a space, as IPython: x = %time 'ab\ / cd' is 'ab cd')
  assert.equal(magicSyntax("x = %time 'ab\\\ncd'"), 'x = __pyjs_magic__("time", "\'ab cd\'")\n');
  // one scan of a line: a long run of spaces is quick
  const long = "print(5 % 2)\n" + " ".repeat(64000) + "# comment\n" + " ".repeat(64000) + "x = 1";
  const t0 = Date.now();
  assert.equal(magicSyntax(long), long);
  assert.ok(Date.now() - t0 < 1000, `${Date.now() - t0} ms`);
});

test("magic syntax never changes valid Python: 400 generated cells with %, %% and ! lines in strings, f-string fields and brackets", async () => {
  // (test/magic_syntax_gen.py: each case compiled by CPython, with its output)
  const corpus: [string, string][] = JSON.parse(readFileSync(__dirname + "/../../test/magic-syntax-corpus.json", "utf8"));
  for (const [src] of corpus) assert.equal(magicSyntax(src), src);
  // (and in Sage mode, whose `time STATEMENT` is never valid Python)
  for (const [src] of corpus) assert.equal(magicSyntax(src, true), src);
  // and running them in a notebook prints what CPython printed
  const s = await session();
  for (const [src, want] of corpus.slice(0, 120)) {
    const r = await s.run(src);
    assert.equal(r.out, want, src);
  }
  // the correctness review's cases (CORR-725-1)
  for (const [src, want] of [
    ['s = "prefix\\\n%time suffix"\nprint(s)', "prefix%time suffix\n"],
    ["s = f\"{'''a\n%time literal\n'''}\"\nprint(repr(s))", "'a\\n%time literal\\n'\n"],
    ['s = f"""{"""a\n%time x\n"""}"""\nprint(repr(s))', "'a\\n%time x\\n'\n"],
    ['s = rb"a\\\n%time"\nprint(s)', "b'a\\\\\\n%time'\n"],
  ]) {
    assert.equal(magicSyntax(src), src);
    assert.equal((await s.run(src)).out, want);
  }
});

test("the reactive notebook's analysis: %time's code is the cell's, %timeit's is its own function's", () => {
  const a = analyzeCell("%reload_ext autoreload\n%time y = f(x)\n%timeit -n 3 g(y)\n!ls\n");
  assert.deepEqual([...a.defs], ["y"]);
  assert.ok(["f", "x", "g"].every((n) => a.refs.has(n)));
  const b = analyzeCell("%%time\nz = w + 1");
  assert.deepEqual([[...b.defs], b.refs.has("w")], [["z"], true]);
  // timeit's assignments are not the notebook's (CORR-725-3)
  assert.deepEqual([...analyzeCell("%timeit -n 1 -r 1 newvar=7").defs], []);
  const c = analyzeCell("%%timeit -n 1 -r 1 a=3\nb=a+outside");
  assert.deepEqual([[...c.defs], c.refs.has("outside"), c.refs.has("a")], [[], true, false]);
  // a refused %%time line: nothing in it, nor its body, is the cell's code
  assert.deepEqual([...analyzeCell("%%time q = 1\nr = 2").defs], []);
  // %time's expression is in the cell's scope: a walrus defines (CORR-725-2)
  assert.deepEqual([...analyzeCell("answer = 1\n%time (answer := 9)").defs], ["answer"]);
  // the fresh names of %timeit's function are no definitions
  assert.deepEqual([...analyzeCell("%timeit -n 1 -r 1 -q 1").defs], []);
  // assigned from %time or %timeit: the target is the cell's (#6457)
  assert.deepEqual([...analyzeCell("t = %timeit -o -n 1 -r 1 1").defs], ["t"]);
  assert.deepEqual([...analyzeCell("v = %time f(x)").defs].sort(), ["v"]);
  // (the merge with IPython's cell cleanup: the assigned magics' lines are read from the cleaned cell, whitespace-only
  // lines of any str.isspace() character made empty, so a cell with such lines finds the same target, as the parser does)
  for (const src of ["\u3000\nv = %time f(x)", "\x1c\nv = %time f(x)\n\u00a0", "  \t\nw = %timeit -o pass\n\x1f"]) {
    assert.deepEqual([...analyzeCell(src).defs].sort(), [src.includes("w =") ? "w" : "v"]);
  }
});

test("notebook session: %time and %timeit run in the cell: renamed names, a function's locals, Sage", async () => {
  const s = await session();
  // the reactive notebook's cell-private names (CORR-725-2)
  assert.deepEqual(await s.run("_x = 3\n%time _x+1", { mangle: "c1" }), { out: "WALL\n4\n", err: "", failed: false });
  assert.equal((await s.run("_x = 3\n%timeit -n 1 -r 1 _x+1", { mangle: "c2" })).out, "T per loop (mean ± std. dev. of 1 run, 1 loop each)\n");
  assert.equal((await s.run("%time _x = 8\nprint(_x)", { mangle: "c3" })).out, "WALL\n8\n");
  // a function's locals, as IPython
  assert.equal((await s.run("def inner():\n    z = 11\n    %time print(z)\ninner()")).out, "11\nWALL\n");
  // an expression keeps its scope: a walrus, locals(), a class body (CORR-725-2)
  assert.equal((await s.run("answer = 1\n%time (answer := 9)\nprint(answer)")).out, "WALL\n9\n");
  assert.equal((await s.run("def ff():\n    x = 7\n    %time print(locals().get('x', 'missing'))\nff()")).out, "7\nWALL\n");
  assert.equal((await s.run("class A:\n    x = 8\n    %time print(x)")).out, "8\nWALL\n");
  assert.equal((await s.run("%time 6 * 7")).out, "WALL\n42\n");
  // %timeit's own names collide with nothing (CORR-776-1)
  assert.equal((await s.run("_pyjs_timeit = 17\n%timeit -n 1 -r 1 -q 1\nprint(_pyjs_timeit)")).out, "17\n");
  assert.equal((await s.run("_pyjs_i = 17\n%timeit -n 1 -r 1 -q print(_pyjs_i)")).out, "17\n");
  assert.equal((await s.run("_pyjs_it = 3\n_pyjs_clock = 4\n_pyjs_t0 = 5\n%timeit -n 2 -r 1 -q print(_pyjs_it + _pyjs_clock + _pyjs_t0)\nprint(sorted(k for k in globals() if k.startswith('_pyjs')))")).out, "12\n12\n['_pyjs_clock', '_pyjs_i', '_pyjs_it', '_pyjs_t0', '_pyjs_timeit']\n");
  // line magics in a %%time body
  assert.equal((await s.run("%%time\n%time 1 + 1\nprint('body')")).out, "WALL\nbody\nWALL\n");
  assert.equal((await s.run("%%time\n%time 2 + 2")).out, "WALL\nWALL\n4\n");
  assert.equal((await s.run("w = 1\n%%timeit -n 1 -r 1 -q\n%time (w := 5)\nprint(w)")).failed, true);  // (%%timeit must be first)
  assert.deepEqual([...analyzeCell("%%time\n%time (q := 3)").defs], ["q"]);
  assert.equal((await s.run("%time for i in range(2): print(i)")).out, "0\n1\nWALL\n");
  assert.equal((await s.run("%time x = 41\nx + 1")).out, "WALL\n42\n");
  // %%time shows the last value; anything on its line is refused, the body not run (CORR-725-5)
  assert.equal((await s.run("%%time\nq = 6\nq * 7")).out, "WALL\n42\n");
  for (const code of ["%%time --bad-option\nprint('body-ran')", "%%time print('ignored')\nprint('body-ran')"]) {
    const r = await s.run(code);
    assert.equal(r.out, "");
    assert.match(r.err, /UsageError: Can't use statement directly after '%%time'!/);
  }
  // %timeit's assignments are its own; nothing is left behind
  await s.run("x = 5");
  assert.equal((await s.run("%timeit -n 1 -r 1 x = 7\nprint(x, [k for k in globals() if k.startswith('_pyjs_timeit_')])")).out, "T per loop (mean ± std. dev. of 1 run, 1 loop each)\n5 []\n");
  assert.equal((await s.run("%%timeit -n 2 -r 3 a = [0]\na[0] += x\nprint(a[0] >= 5)")).out.split("\n").filter((l) => l === "True").length, 6);
  // Sage's syntax
  assert.equal((await s.run("%time 2^10", { sage: true })).out, "WALL\n1024\n");
  assert.equal((await s.run("%%timeit -q -n 2 -r 1 a = 3^2\nassert a == 9", { sage: true })).failed, false);
  // code that does not parse: Python's SyntaxError
  assert.match((await s.run("%time 1 +")).err, /SyntaxError/);
});

test("Sage mode: `time STATEMENT` at a statement's start is %time, as in Sage; every valid use of the name stays", async () => {
  // the syntax: statements after `time` (a name, a number, a string), indented too
  for (const [src, want] of [
    ["time t = f(2)", '__pyjs_magic__("time", "t = f(2)")'],
    ["time 2^10", '__pyjs_magic__("time", "2^10")'],
    ["time\tm.hecke_operator(2)", '__pyjs_magic__("time", "m.hecke_operator(2)")'],
    ['time "abc"', '__pyjs_magic__("time", "\\"abc\\"")'],
    ["time for i in range(2): print(i)", '__pyjs_magic__("time", "for i in range(2): print(i)")'],
    ["time note = 1", '__pyjs_magic__("time", "note = 1")'],
    ["time isprime(7)", '__pyjs_magic__("time", "isprime(7)")'],
    ["for i in range(3):\n    time f(i)", 'for i in range(3):\n    __pyjs_magic__("time", "f(i)")'],
  ]) assert.equal(magicSyntax(src, true), want, src);
  // Python mode: never (with a % or ! elsewhere in the cell too, past the quick exit)
  for (const src of ["time t = f(2)", "time 2", "x = 5 % 2\ntime t = f(2)", "%time 1\ntime 2"]) assert.equal(magicSyntax(src), src.replace("%time 1", '__pyjs_magic__("time", "1")'));
  // in a %%time cell's body too
  assert.equal(magicSyntax("%%time\ntime t = 1", true), '__pyjs_cell_magic__("time", "")\n__pyjs_magic__("time", "t = 1")');
  // the name `time` in valid Python, strings, brackets and continuations: unchanged
  for (const src of [
    "time = 3", "time(1)", "time.sleep(0)", "time[0]", "time - 1", "time -1", "time (1)", "time += 1", "time, x = 1, 2",
    "time in s", "time is None", "time and x", "time or x", "time not in s", "time if c else d", "import time", "timer x",
    "x = time", "s = '''\ntime x\n'''", "f(1,\n  time x)", "y = 1 + \\\ntime",
  ]) assert.equal(magicSyntax(src, true), src, src);
  // run, in a notebook's Sage cells
  const s = await session();
  assert.deepEqual(await s.run("time t = 2^10\nt + 1", { sage: true }), { out: "WALL\n1025\n", err: "", failed: false });
  assert.equal((await s.run("time 6 * 7", { sage: true })).out, "WALL\n42\n");
  assert.equal((await s.run("time = 5\nprint(time + 1)", { sage: true })).out, "6\n");
  assert.equal((await s.run("import time\nprint(type(time.time()).__name__)", { sage: true })).out, "float\n");
  // the prompt: such a line is complete input, in Sage mode only
  assert.equal(needsMore("time t = 1", { sage: true }), false);
  // the reactive notebook's analysis: the timed statement's names are the cell's
  assert.deepEqual([...analyzeCell("time y = f(x)", "c", { mode: "sage" }).defs], ["y"]);
});

test("notebook session: the supported magics run; every other is an error", async () => {
  const s = await session();
  assert.deepEqual(await s.run("%matplotlib inline\n%reload_ext autoreload\n%autoreload 2\nprint('ok')"), { out: "ok\n", err: "", failed: false });
  // (under load a run may be much slower than another: the warning, then the line)
  assert.match((await s.run("%timeit -n 3 -r 2 sum(range(10))")).out, /^T per loop \(mean ± std\. dev\. of 2 runs, 3 loops each\)\n$/);
  assert.equal((await s.run("res = get_ipython().run_line_magic('timeit', '-q -o -n 2 -r 3 pass')\nprint(res.loops, res.repeat, len(res.all_runs))")).out, "2 3 3\n");
  // assigned from a line magic (#6457): %time binds its expression's value (None for statements), %timeit -o its
  // result; a shell command's error is the same
  assert.equal((await s.run("r = %timeit -q -o -n 2 -r 3 pass\nprint(type(r).__name__, r.loops, r.repeat)")).out, "TimeitResult 2 3\n");
  assert.equal((await s.run("r = %timeit -q -n 1 -r 1 pass\nprint(r)")).out, "None\n");
  assert.equal((await s.run("x = %time 1+1\nprint(x)")).out, "WALL\n2\n");
  assert.equal((await s.run("a, b = %time (3, 4)\nz = %time q = 5\nprint(a, b, z, q)")).out, "WALL\nWALL\n3 4 None 5\n");
  assert.equal((await s.run("def g():\n    v = %time 2*3\n    return v\nprint(g())")).out, "WALL\n6\n");
  assert.equal((await s.run("x = %who")).failed, true);
  // (review of #7688) any target; a continued line; the cell's own __pyjs_magic__ is no magic; code that would leave
  // its block is the timed code's SyntaxError, as IPython compiles it on its own; in a class body %timeit's function is
  // no attribute; assigned !pip is pip, as !pip is
  assert.equal((await s.run("a = [0, 0]\na[-1] = %time 6\nprint(a)\na[1:] = %time [7]\nprint(a)")).out, "WALL\n[0, 6]\nWALL\n[0, 7]\n");
  assert.equal((await s.run("cafe\u0301 = %time 6*7\nprint(cafe\u0301)")).out, "WALL\n42\n");
  assert.equal((await s.run("x = %time 1 + \\\n 2\nprint(x)\n%time 3 + \\\n 4")).out, "WALL\n3\nWALL\n7\n");
  assert.equal((await s.run("def f():\n    def __pyjs_magic__(name, arg):\n        return 10\n    x = __pyjs_magic__('time', '6*7')\n    return x\nprint(f())")).out, "10\n");
  assert.equal((await s.run("def f():\n    def __pyjs_magic__(name):\n        return 11\n    x = __pyjs_magic__('time')\n    __pyjs_magic__('timeit')\n    return x\nprint(f())")).out, "11\n");
  // (round 2) a name bound elsewhere in the cell changes no bare %time; a continued magic of a million lines runs and
  // the worker lives on; x: T = %time binds the value; assigned %time in Sage mode
  assert.equal((await s.run("value = 4\ndef helper(__pyjs_magic__): pass\ndef f():\n    value = 7\n    %time print(value)\nf()")).out, "7\nWALL\n");
  assert.equal((await s.run("%time print(" + "\\\n".repeat(1_000_000) + "7)")).out, "7\nWALL\n");
  assert.equal((await s.run("print(9)")).out, "9\n");
  assert.equal((await s.run("x = %time 'ab\\\ncd'\nprint(repr(x))")).out, "WALL\n'ab cd'\n");
  assert.equal((await s.run("x: int = %time 1; 2\nprint(x)")).out, "WALL\n2\n");
  assert.equal((await s.run("y = %time 2^3\nprint(y)", { sage: true })).out, "WALL\n8\n");
  // only the lines magicSyntax made are magics: a __pyjs_magic__ of a cell before is called
  assert.equal((await s.run("def __pyjs_magic__(name, arg): return 10")).failed, false);
  assert.equal((await s.run("x = __pyjs_magic__('time', '6*7')\nprint(x)")).out, "10\n");
  assert.equal((await s.run("del __pyjs_magic__\nx = %time 6*7\nprint(x)")).out, "WALL\n42\n");
  for (const code of ["def g():\n    r = %time return 7\n    return 9\ng()", "def g():\n    r = %timeit -q -o -n1 -r1 return 7\n    return 9\ng()", "%timeit -q -n1 -r1 break", "%time yield 1"]) {
    const r = await s.run(code);
    assert.ok(r.failed, code);
    assert.match(r.err, /SyntaxError: '(return|break|yield)' outside (function|loop)/, code);
  }
  assert.equal((await s.run("%time for i in range(3): break\nprint(i)")).out, "WALL\n0\n");
  assert.equal((await s.run("class C:\n    r = %timeit -q -o -n1 -r1 pass\n    %timeit -q -n1 -r1 pass\nprint(C.r.loops, [k for k in vars(C) if k.startswith('_pyjs')])")).out, "1 []\n");
  const pip = await s.run("r = !pip install numpy\nprint(r)");
  assert.equal(pip.failed, false);
  assert.match(pip.out, /^Requirement already satisfied: numpy[^\n]*\nNone\n$/);
  // (code that does not parse is the timed code's error, as the bare %time's: #6456 tracks its message)
  assert.match((await s.run("x = %time def f():")).err, /File "<timed eval>", line 1\n/);
  for (const [code, msg] of [
    ["%pwd", /UsageError: shell commands are not available in Sagebrush/],
    ["!ls", /UsageError: shell commands are not available in Sagebrush/],
    ["x = %pwd", /UsageError: shell commands are not available in Sagebrush/],
    ["files = !ls", /UsageError: shell commands are not available in Sagebrush/],
    ["%%bash\necho hi", /UsageError: shell commands are not available in Sagebrush/],
    ["%pip list", /UsageError: packages cannot be installed in Sagebrush/],
    ["%pip uninstall numpy", /UsageError: Sagebrush can't uninstall packages/],
    ["pip install -r requirements.txt", /UsageError: pip install -r: Sagebrush installs nothing/],
    ["%matplotlib widget", /UsageError: %matplotlib widget is not supported in Sagebrush/],
    ["%%capture\nprint(1)", /UsageError: Cell magic `%%capture` not found \(Sagebrush has %%time, %%timeit\)/],
    ["%autoreload 3", /UsageError: %autoreload 3 \(complete\) is not supported in Sagebrush/],
    ["%timeit -x 1", /UsageError: %timeit: option -x is not supported in Sagebrush/],
    ["%who", /UsageError: Line magic function `%who` not found/],
  ] as [string, RegExp][]) {
    const r = await s.run(code);
    assert.ok(r.failed, code);
    assert.match(r.err, msg);
    assert.equal(r.out, "");
    // (one line, as IPython prints a UsageError: no frames of the magic's machinery)
    assert.doesNotMatch(r.err, /Traceback|__pyjs_magic__|_pyjs_magic\.py/, code);
    assert.equal(r.err.trimEnd().split("\n").length, 1, code);
  }
});

test("notebook session: pip install reports available modules without installing packages", async () => {
  const s = await session();
  // (one it has: pip's own line, where and which version; a requirement's extras and version kept as written)
  let r = await s.run("pip install numpy");
  assert.equal(r.failed, false);
  assert.match(r.out, /^Requirement already satisfied: numpy in \S+ \([^)]+\)\n$/);
  r = await s.run("%pip install -q --upgrade 'matplotlib[extra]'\n!pip install scipy");
  assert.match(r.out, /^Requirement already satisfied: matplotlib\[extra\] in \S+ \([^)]+\)\nRequirement already satisfied: scipy in /);
  // (one it hasn't: an honest line, the cell goes on, and the next requirement is still answered)
  r = await s.run("pip install not-a-module-here numpy\nprint('next')");
  assert.equal(r.failed, false);
  assert.equal(r.err, "Sagebrush can't install not-a-module-here: Python here comes with its own modules, and nothing is downloaded; not_a_module_here is not one of them.\n");
  assert.match(r.out, /^Requirement already satisfied: numpy in .*\nnext\n$/);
});

test("notebook session: a pip line is read as pip 26.3 and the shell read it", async () => {
  const dir = mkdtempSync(join(tmpdir(), "sb-pip-"));
  writeFileSync(join(dir, "sb_pip_dist.py"), "__version__ = '1.2.3'\n");
  writeFileSync(join(dir, "sb_pip_v.py"), "__version__ = 'v1.2'\n");
  writeFileSync(join(dir, "sb_pip_broken.py"), "raise RuntimeError('module initialization failed')\n");
  const s = await session();
  await s.run(`import sys\nsys.path.insert(0, ${JSON.stringify(dir)})`);
  const sat = (shown: string, version = "[^)]+") => new RegExp(`^Requirement already satisfied: ${shown} in \\S+ \\(${version}\\)\\n$`);
  // (1) names as PEP 503 normalizes them, and a distribution's module (a distribution named otherwise than its
  // module: looked up by the module's name); one line a distribution, its first spelling (pip 26.3: `pip install
  // Pip pip` says "Requirement already satisfied: Pip in ..." once)
  let r = await s.run("pip install IPython ipython");
  assert.match(r.out, /^Requirement already satisfied: IPython in \S+\n$/);
  assert.equal(r.err, "");
  r = await s.run("%pip install sb-pip-dist SB_Pip_Dist sb.pip.dist");
  assert.match(r.out, sat("sb-pip-dist", "1\\.2\\.3"));
  assert.equal(r.err, "");
  r = await s.run("%pip install scikit-learn scikit_learn Scikit.Learn");
  assert.equal((r.out + r.err).split("\n").length, 2, "one line for one distribution");
  assert.match(r.out + r.err, /^(Requirement already satisfied: scikit-learn in |Sagebrush can't install scikit-learn: .*; sklearn is not one of them\.\n$)/);
  // (2) -r, -c and -e attached, as spaced, and with = or abbreviated: refused as installing nothing (a constraints
  // file is never read: pip 26.3 with numpy>=99 in it can't resolve numpy)
  for (const line of ["%pip install -c constraints.txt numpy", "%pip install --constraint=c.txt numpy", "%pip install -qcc.txt numpy",
    "%pip install -rrequirements.txt numpy", "!pip install -e. numpy", "pip install --requirement=r.txt numpy",
    "%pip install -qr r.txt numpy", "%pip install --edit . numpy", "%pip install -t /tmp numpy", "%pip install --force-reinstall numpy"]) {
    r = await s.run(line);
    assert.equal(r.failed, true, line);
    assert.match(r.err, /UsageError: pip install -\S+: Sagebrush installs nothing; it can only say which of its own modules a name is\n$/, line);
    assert.equal(r.out, "", line);
  }
  // (3) a quoted requirement is one word; pip says it as packaging writes it (no spaces, specifiers sorted)
  assert.match((await s.run('%pip install "numpy >= 1"')).out, sat("numpy>=1"));
  assert.match((await s.run("!pip install 'numpy >=1 , <99' # x")).out, sat("numpy<99,>=1"));
  // (4) an option's value is the option's, never a requirement
  r = await s.run("%pip install --report report.json -i https://x.example --index-url=u -qU --progress-bar off numpy --no-deps");
  assert.match(r.out, sat("numpy"));
  assert.equal(r.err, "");
  // (5) a module whose import fails: said, and the line and the cell go on
  r = await s.run("%pip install sb_pip_broken numpy\nprint('continued')");
  assert.equal(r.failed, false);
  assert.equal(r.err, "Sagebrush has sb_pip_broken, but importing it failed: RuntimeError: module initialization failed\n");
  assert.match(r.out, /^Requirement already satisfied: numpy in .*\ncontinued\n$/);
  // (6) the shell's comment: a # starting a word; one inside a word is the word's
  r = await s.run("!pip install numpy # scipy");
  assert.match(r.out, sat("numpy"));
  assert.equal(r.err, "");
  // (IPython expands $name and {expression} before the shell drops a comment, so they are refused in a comment too)
  for (const line of ["!pip install numpy # $note", "%pip install numpy #{x} `y`"]) {
    r = await s.run(line);
    assert.match(r.err, /NotImplementedError: pip in Sagebrush: \$name, \{expression\}/, line);
  }
  // (a field before a malformed part is still evaluated: IPython's vformat reads the format lazily, so {hits.append(1)}
  // runs before the lone { fails and the line is kept as it was; IPython 9 then runs it once under !pip and twice
  // under %pip. And %pip expands twice (run_line_magic's var_expand, then the magic's call to system): {{x}} is {x}
  // after the first and evaluated by the second. Each refused, nothing evaluated)
  await s.run("hits = []\nversion = '1.2'");
  for (const line of ["%pip install 'sb-pip-dist===1.2' # {hits.append(1)} {", "!pip install 'sb-pip-dist===1.2' # {hits.append(1)} {",
    "%pip install 'sb-pip-dist===1.2' # {{hits.append(1)}}", "%pip install 'sb-pip-dist==={{version}}'",
    "%pip install numpy # {{literal}}", "%pip install numpy # $$note"]) {
    r = await s.run(line);
    assert.match(r.err, /NotImplementedError: pip in Sagebrush: \$name, \{expression\}/, line);
    assert.equal((await s.run("print(hits)")).out, "[]\n", line);
  }
  // (under !pip one expansion only: {{...}} is a literal {...}, in the comment or in a requirement)
  r = await s.run("!pip install numpy # {{hits.append(1)}}\nprint(hits)");
  assert.match(r.out, /^Requirement already satisfied: numpy in \S+ \([^)]+\)\n\[\]\n$/);
  assert.equal(r.err, "");
  r = await s.run("!pip install 'sb-pip-dist==={{version}}'");
  assert.equal(r.err, "Sagebrush can't install sb-pip-dist==={version}: it has sb_pip_dist 1.2.3, and nothing is downloaded.\n");
  // (what IPython leaves as it is stays a plain comment: a $ not before a name, a lone {, and {{escaped}} braces or
  // $$name under !pip's one expansion)
  for (const line of ["%pip install numpy # price in $", "!pip install numpy # a lone {", "%pip install numpy # a lone {",
    "!pip install numpy # {{literal}}", "!pip install numpy # $$note"]) {
    r = await s.run(line + "\nprint('continued')");
    assert.match(r.out.replace(/continued\n$/, ""), sat("numpy"), line);
    assert.match(r.out, /\ncontinued\n$/, line);
    assert.equal(r.err, "", line);
  }
  assert.equal((await s.run("%pip install numpy x#y")).err, "ERROR: Invalid requirement: 'x#y'\n");
  // (7) pip's errors, as pip 26.3 says them (its first line), before any requirement is answered; the cell goes on
  for (const [line, err] of [
    ["%pip install numpy!", "ERROR: Invalid requirement: 'numpy!'"],
    ["%pip install numpy Pip.", "ERROR: Invalid requirement: 'Pip.'"],
    ["%pip install 'numpy==' scipy", "ERROR: Invalid requirement: 'numpy=='"],
    ["%pip install 'numpy>=1.*'", "ERROR: Invalid requirement: 'numpy>=1.*'"],
    ["%pip install 'numpy~=1'", "ERROR: Invalid requirement: 'numpy~=1'"],
    ["%pip install", 'ERROR: You must give at least one requirement to install (see "pip help install")'],
    ["%pip install --foo numpy", "no such option: --foo"],
    ["%pip install --upgr numpy", "ambiguous option: --upgr (--upgrade, --upgrade-strategy?)"],
    ["%pip install --report", "--report option requires 1 argument"],
    ["%pip install --dry-run=1 numpy", "--dry-run option does not take a value"],
    ["%pip install --progress-bar x numpy", "option --progress-bar: invalid choice: 'x' (choose from 'auto', 'on', 'off', 'raw')"],
    ["%pip install --retries x numpy", "option --retries: invalid integer value: 'x'"],
    ["%pip install -C a numpy", "Arguments to -C must be of the form KEY=VAL"],
    ["%pip install 'numpy", "Syntax error: Unterminated quoted string"],
  ]) {
    r = await s.run(line + "\nprint('next')");
    assert.equal(r.failed, false, line);
    assert.equal(r.err, err + "\n", line);
    assert.equal(r.out, "next\n", line);
  }
  // (a version pip would have to download: not satisfied; PEP 440's ordering, an installed pre-release counting)
  const npv = (await s.run("import numpy; print(numpy.__version__)")).out.trim();
  r = await s.run("%pip install 'numpy>=99' 'sb-pip-dist~=1.3' 'sb_pip_dist==1.2.*,!=1.2.4' 'sb-pip-dist>1.2.3'");
  assert.equal(r.out, "");
  assert.equal(r.err, `Sagebrush can't install numpy>=99: it has numpy ${npv}, and nothing is downloaded.\n` +
    "Sagebrush can't install sb-pip-dist~=1.3: it has sb_pip_dist 1.2.3, and nothing is downloaded.\n");
  assert.match((await s.run("%pip install 'sb-pip-dist~=1.2' 'sb_pip_dist==1.2.*,!=1.2.4' 'sb-pip-dist<=1.2.3,>1.2.3.dev0'")).out, sat("sb-pip-dist~=1.2", "1\\.2\\.3"));
  // (=== compares the version as packaging writes it, case aside, as pip 26.3 does: an installed v1.2 is ===1.2, not
  // ===v1.2)
  assert.match((await s.run("%pip install 'sb-pip-v===1.2'")).out, sat("sb-pip-v===1\\.2", "v1\\.2"));
  r = await s.run("%pip install 'sb-pip-v===v1.2' 'sb-pip-dist===1.2.3.0'");
  assert.equal(r.out, "");
  assert.equal(r.err, "Sagebrush can't install sb-pip-v===v1.2: it has sb_pip_v v1.2, and nothing is downloaded.\n" +
    "Sagebrush can't install sb-pip-dist===1.2.3.0: it has sb_pip_dist 1.2.3, and nothing is downloaded.\n");
  // (what Sagebrush can't do as pip and the shell would: refused, never answered otherwise)
  for (const [line, err] of [
    ["%pip install numpy; ls", /UsageError: shell commands are not available in Sagebrush: a pip line is pip's words only, not ';'/],
    ["!pip install numpy > log.txt", /UsageError: shell commands are not available in Sagebrush: a pip line is pip's words only, not '>'/],
    ["%pip install $pkg", /NotImplementedError: pip in Sagebrush: \$name, \{expression\} and `command` in a pip line are not expanded/],
    ["%pip install {pkg}", /NotImplementedError: pip in Sagebrush: \$name, \{expression\}/],
    ["%pip install numpy '#' $x # y", /NotImplementedError: pip in Sagebrush: \$name, \{expression\}/],
    ["%pip install 'numpy; python_version>\"3\"'", /NotImplementedError: pip install .*: environment markers \(after ;\) are not evaluated in Sagebrush/],
    ["%pip install ./pkg", /UsageError: pip install \.\/pkg: Sagebrush installs nothing from a file, a folder or a URL/],
    ["%pip install 'numpy @ https://x.example/numpy.whl'", /UsageError: pip install numpy @ https:\/\/x\.example\/numpy\.whl: Sagebrush installs nothing from a file/],
    ["%pip install git+https://x.example/r.git", /UsageError: pip install git\+https:.*: Sagebrush installs nothing from a file/],
    ["%pip install --help", /NotImplementedError: pip install --help: pip's help is not available in Sagebrush/],
  ] as [string, RegExp][]) {
    r = await s.run(line);
    assert.equal(r.failed, true, line);
    assert.match(r.err, err, line);
    assert.equal(r.out, "", line);
  }
});

test("notebook session: importing a module Sagebrush does not include says so, after the traceback", async () => {
  const s = await session();
  const hint = /Sagebrush runs Python in this page, compiled to JavaScript: .*packages cannot be installed\. 'polars' is not included \(yet\)\.\n$/;
  const r = await s.run("import polars as pl");
  assert.ok(r.failed);
  assert.match(r.err, /^Traceback \(most recent call last\):\n/);
  assert.match(r.err, /ModuleNotFoundError: No module named 'polars'\n/);
  assert.match(r.err, hint);
  // an optional package's module, with no package set loaded: the package, and to load it in the notebook's set (#3719)
  for (const [code, mod, pkg] of [["import pandas as pd", "pandas", "@sagebrush/pandas"], ["from sklearn.linear_model import LinearRegression", "sklearn", "@sagebrush/sklearn"]]) {
    const o = await s.run(code);
    assert.ok(o.failed, code);
    assert.ok(o.err.endsWith(`ModuleNotFoundError: No module named '${mod}'\n'${mod}' is in Sagebrush's optional package ${pkg}, and no package set is loaded: load it in this notebook's package set.\n`), o.err);
    assert.doesNotMatch(o.err, /Sagebrush runs Python|not included \(yet\)/, code);
  }
  // a submodule that is not included, of a package that is
  assert.match((await s.run("import scipy.no_such_submodule")).err, /'scipy\.no_such_submodule' is not included \(yet\)\.\n$/);
  // included modules import as before; a ModuleNotFoundError raised by the code itself, without a name, has no hint
  assert.deepEqual(await s.run("import math, json, numpy\nprint(math.pi > 3)"), { out: "True\n", err: "", failed: false });
  const own = await s.run("raise ModuleNotFoundError('mine')");
  assert.match(own.err, /ModuleNotFoundError: mine\n$/);
  assert.doesNotMatch(own.err, /Sagebrush runs Python/);
});

test("autoreload's check: which top-level classes may be updated (no __class__ cell), from the parsed source", () => {
  const rep = (src: string) => { const r = classCellReport(src); return r === null ? null : { ...r }; };
  // the correctness review's three layouts (CORR-725-4): a class header over lines, a comment at column 0, a method header over lines
  assert.deepEqual(rep("class Child(\n    Base,\n):\n    def value(self):\n        return super().value() + 1\n"), { Child: false });
  assert.deepEqual(rep("class Child(Base):\n# a comment at column 0\n    def value(self):\n        return super().value() + 1\n"), { Child: false });
  assert.deepEqual(rep("class Child(Base):\n    def value(\nself):\n        return super().value() + 1\n"), { Child: false });
  // every spelling of super, __class__, f-strings, a lambda, a nested class's
  for (const body of ["super().v()", "super( # c\n).v()", "(super)().v()", "s = super", "super(C).v()", "super(*a)", "__class__", "f'{super().v()}'", "(lambda: super().v())()"]) {
    assert.deepEqual(rep(`class C(B):\n    def v(self):\n        ${body}\n`), { C: false }, body);
  }
  assert.deepEqual(rep("class Outer:\n    class Inner(B):\n        def v(self):\n            return super().v()\n"), { Outer: false });
  // what the kept class satisfies: super(Name, obj), and obj.__class__ (an attribute, not the cell)
  assert.deepEqual(rep("class C(B):\n    def v(self):\n        return super(C, self).v() + super(mod.C, self).w() + len(self.__class__.__name__)\n"), { C: true });
  // classes in if/try at the top level count; in a function they do not; two statements of one name are not safe
  assert.deepEqual(rep("if X:\n    class A:\n        pass\ntry:\n    class B:\n        pass\nexcept E:\n    class B:\n        pass\ndef f():\n    class F:\n        pass\n"), { A: true, B: false });
  // source that does not parse: no class is updated
  assert.equal(rep("class C(:\n"), null);
});

test("notebook session: %autoreload 2 reloads changed modules; existing instances follow every edit", async () => {
  const dir = mkdtempSync(join(tmpdir(), "sb-autoreload-"));
  const mod = join(dir, "sbar_mod.py");
  let mtime = 1000;
  const write = (src: string) => { writeFileSync(mod, src); utimesSync(mod, (mtime += 1000), mtime); };
  // (Zero, Comment and Paren call super() without arguments, in three spellings)
  const others = (v: number) => `class Zero(Base):\n    def value(self):\n        return super().value() + 1\nclass Comment(Base):\n    def value(self):\n        return super( # explanatory comment\n        ).value() + ${v}\nclass Paren(Base):\n    def value(self):\n        return (super)().value() + ${v}\nclass Multi(\n    Base,\n):\n# a comment at column 0\n    def value(\nself):\n        return super().value() + ${v}\nclass Named(Base):\n    def value(self):\n        return super(Named, self).value() + ${v}\nNamed.__name__ = "Renamed"\n`;
  write("def f():\n    return 1\nclass C:\n    def value(self):\n        return 1\nclass Base:\n    def value(self):\n        return 1\nclass Child(Base):\n    def value(self):\n        return super(Child, self).value() + 1\n" + others(1));
  const s = await session();
  // (without the extension, %autoreload is unknown, as in IPython; tests in
  // one process share the runtime, so unload it first)
  assert.match((await s.run("%unload_ext autoreload\n%autoreload 2")).err, /Line magic function `%autoreload` not found \(load it first: %load_ext autoreload\)/);
  assert.equal((await s.run(`import sys\nsys.path.insert(0, ${JSON.stringify(dir)})\n%load_ext autoreload\n%autoreload 2\nimport sbar_mod\nfrom sbar_mod import f, C, Child, Zero, Comment, Paren\nc, ch, z, cm, pa = C(), Child(), Zero(), Comment(), Paren()\nprint(f(), c.value(), ch.value(), z.value(), cm.value(), pa.value())`)).out, "1 1 2 2 2 2\n");
  // three edits (CORR-725-4): the existing instance follows each one
  for (const v of [2, 3, 4]) {
    write(`def f():\n    return ${v}\nclass C:\n    def value(self):\n        return ${v}\nclass Base:\n    def value(self):\n        return ${10 * v}\nclass Child(Base):\n    def value(self):\n        return super(Child, self).value() + ${v}\n` + others(v));
    const r = await s.run("print(f(), c.value(), C().value(), sbar_mod.C().value(), ch.value(), Child().value(), isinstance(c, sbar_mod.C), C is sbar_mod.C)\nprint(z.value(), cm.value(), pa.value(), Comment().value(), Paren().value())");
    // (the classes autoreload cannot update keep their old code, and their old base: Base's first version)
    assert.equal(r.out, `${v} ${v} ${v} ${v} ${11 * v} ${11 * v} True True\n${10 * v + 1} ${10 * v + 1} ${10 * v + 1} ${11 * v} ${11 * v}\n`);
    // super() without arguments, in any spelling: said, not silently half-done
    for (const k of ["Zero", "Comment", "Paren", "Multi"]) assert.match(r.err, new RegExp(`\\[autoreload of sbar_mod: class ${k} uses super\\(\\) without arguments`));
    // a class whose name is not its statement's (the correctness review on 1427376): not tied, so not updated
    assert.match(r.err, /\[autoreload of sbar_mod: class Named cannot be tied to a class statement of sbar_mod/);
  }
  // %autoreload 0: no more reloading; %autoreload now: once
  await s.run("%autoreload 0");
  write("def f():\n    return 9\n");
  assert.equal((await s.run("print(f())")).out, "4\n");
  assert.equal((await s.run("%autoreload now\nprint(sbar_mod.f(), f())")).out, "9 9\n");
});

test("the prompt: a cell magic takes the lines after it; get_ipython() is there", () => {
  assert.deepEqual([needsMore("%%time"), needsMore("%%time\nprint(1)"), needsMore("%%time\nprint(1)\n"), needsMore("%time 1")], [true, true, false, false]);
  const r = spawnSync(process.execPath, [__dirname + "/../src/cli.js", "-i", "-q"], {
    input: '%%time\nprint("body")\n\nprint(get_ipython() is not None)\n',
    encoding: "utf8",
  });
  assert.equal(untimed(r.stdout).replace(/(>>> |\.\.\. )/g, ""), "body\nWALL\nTrue\n");
});
