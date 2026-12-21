import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";

// MATLAB's private functions (#12884): name.m in a private folder is seen by the code of the folder just above it (its
// functions and scripts) and by the folder's own files, after local functions and imports and before the current
// folder, the path and the built-ins, as MATLAB's function precedence order puts them.

const cli = join(__dirname, "..", "src", "cli.js");

function run(files: Record<string, string>, main: string): { status: number | null; stdout: string; stderr: string } {
  const dir = mkdtempSync(join(tmpdir(), "sb-priv-"));
  try {
    for (const [name, text] of Object.entries(files)) {
      mkdirSync(join(dir, name, ".."), { recursive: true });
      writeFileSync(join(dir, name), text);
    }
    writeFileSync(join(dir, "main.m"), main + "\n");
    return spawnSync(process.execPath, [cli, "--matlab", "main.m"], { cwd: dir, encoding: "utf8", timeout: 600000 });
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

const fnFile = (name: string, v: number) => `function r = ${name}(varargin)\n  r = ${v};\nend\n`;
const useMagic = "function r = g()\n  r = magic(3);\nend\n";
const out = (s: string) => s.split("\n").map((l) => l.trim()).filter(Boolean);

function ok(files: Record<string, string>, main: string): string[] {
  const r = run(files, main);
  assert.equal(r.status, 0, r.stderr);
  return out(r.stdout);
}

test("a private function comes before a current-folder file of its name, in a function and in the program's own script", () => {
  // (master: 44 44, the current folder's magic.m; private/ was never looked in)
  const o = ok({ "private/magic.m": fnFile("magic", 33), "magic.m": fnFile("magic", 44), "g.m": useMagic }, "disp([g() magic(3)])");
  assert.deepEqual(o, ["33    33"]);
});

test("with no private folder, the current folder's file and then the built-in, as before", () => {
  assert.deepEqual(ok({ "magic.m": fnFile("magic", 44), "g.m": useMagic }, "disp([g() magic(3)])"), ["44    44"]);
  assert.deepEqual(ok({ "g.m": useMagic }, "disp(isequal(g(), magic(3)))\ndisp(size(g()))"), ["1", "3     3"]);
});

test("a private folder is seen only from the folder just above it: lib/private serves lib's files, not the program", () => {
  const files = {
    "lib/private/magic.m": fnFile("magic", 33),
    "lib/g2.m": "function r = g2()\n  r = magic(3);\nend\n",
  };
  assert.deepEqual(ok(files, "addpath lib\ndisp(g2())\ndisp(size(magic(3)))"), ["33", "3     3"]);
});

test("a private function's own calls see its private folder (nested private calls)", () => {
  const files = {
    "private/magic.m": "function r = magic(n)\n  r = helper() + 1;\nend\n",
    "private/helper.m": fnFile("helper", 32),
    "g.m": useMagic,
  };
  assert.deepEqual(ok(files, "disp(g())"), ["33"]);
});

test("a handle made beside a private folder keeps the private function, wherever it is called", () => {
  const files = {
    "lib/private/magic.m": fnFile("magic", 33),
    "lib/mk.m": "function h = mk()\n  h = @magic;\nend\n",
  };
  assert.deepEqual(ok(files, "addpath lib\nh = mk();\ndisp(h(3))\ndisp(size(magic(3)))"), ["33", "3     3"]);
});

test("a local function comes before a private one of its name", () => {
  const o = ok({ "private/magic.m": fnFile("magic", 33) }, "disp(magic(3))\nfunction r = magic(n)\n  r = 55;\nend");
  assert.deepEqual(o, ["55"]);
});

test("a script in a private folder is refused with a clear error, never passed over for the current folder's file", () => {
  const r = run({ "private/magic.m": "disp(1)\n", "magic.m": fnFile("magic", 44), "g.m": useMagic }, "disp(g())");
  assert.notEqual(r.status, 0);
  assert.match(r.stderr, /a script or class file in a private folder is not supported in Sagebrush yet/);
});

// Codex round 1 on #18631

test("rehash keeps an unchanged private function: a handle to it stays equal to a new one", () => {
  const files = { "private/pick.m": fnFile("pick", 33), "pick.m": fnFile("pick", 44) };
  assert.deepEqual(ok(files, "h = @pick; disp(isequal(h, @pick)); rehash; disp(isequal(h, @pick)); disp(h())"), ["1", "1", "33"]);
});

test("a private function of a path function's name leaves that function's error report its own lines", () => {
  const files = {
    "pick.m": "function r = pick(i)\nif i == 2, error('oops'); end\nr = 44;\nend\n",
    "sub/private/pick.m": "function r = pick(i)\nr = 33;\nend\n",
    "sub/g.m": "function r = g()\nr = pick(1);\nend\n",
  };
  const r = run(files, "addpath sub\npick(1); g(); pick(2)");
  assert.notEqual(r.status, 0);
  assert.match(r.stderr, /Error in pick \(line 2\)\nif i == 2, error\('oops'\); end\n/);
});

test("an error in a private file's local function quotes that file's line", () => {
  const files = {
    "private/pick.m": "function r = pick()\nr = aux();\nend\nfunction r = aux()\nerror('oops');\nend\n",
    "g.m": "function r = g()\nr = pick();\nend\n",
  };
  const r = run(files, "x = 1;\ny = 2;\nz = 3;\nw = 4;\ndisp(99);\ng()");
  assert.notEqual(r.status, 0);
  assert.match(r.stderr, /Error in aux \(line 5\)\nerror\('oops'\);\n/);
});

test("a private function edited and rehashed is read again, its persistent variables cleared", () => {
  const tally = (k: number) => `function r = tally()\npersistent n\nif isempty(n), n = 0; end\nn = n + ${k};\nr = n;\nend\n`;
  const lines = tally(10).trimEnd().split("\n").map((l) => `'${l}'`).join(",");
  const main = `disp(g())\nfid = fopen('private/tally.m', 'w'); fprintf(fid, '%s\\n', ${lines}); fclose(fid);\nrehash; disp(g())`;
  assert.deepEqual(ok({ "private/tally.m": tally(1), "g.m": "function r = g()\n  r = tally();\nend\n" }, main), ["1", "10"]);
});

test("an import comes before the private folder's function, for calls and for handles", () => {
  const files = {
    "private/pick.m": fnFile("pick", 33),
    "+tools/pick.m": fnFile("pick", 55),
    "g.m": "function r = g()\n  import tools.pick\n  h = @pick; r = [pick(1) h(1)];\nend\n",
  };
  assert.deepEqual(ok(files, "disp(g())"), ["55    55"]);
});

test("an anonymous function in the program's script sees its private folder", () => {
  const files = { "private/pick.m": fnFile("pick", 33), "pick.m": fnFile("pick", 44) };
  assert.deepEqual(ok(files, "h = @(x) pick(x); disp([pick(1) h(1)])"), ["33    33"]);
});

test("the program's local function is its own: another file beside a private folder gets the private function", () => {
  const files = { "private/pick.m": fnFile("pick", 33), "g.m": "function r = g()\n  h = @pick; r = [pick(1) h(1)];\nend\n" };
  assert.deepEqual(ok(files, "disp(g())\nfunction r = pick(varargin)\n  r = 55;\nend"), ["33    33"]);
});

test("private mfilename, exist, int64 and clear come before the current folder's and the built-ins", () => {
  const files: Record<string, string> = {};
  for (const n of ["mfilename", "exist", "int64"]) {
    files[`private/${n}.m`] = fnFile(n, 33);
    files[`${n}.m`] = fnFile(n, 44);
  }
  assert.deepEqual(ok(files, "disp([mfilename() exist('x') double(int64(2)) double(int64(2+0))])"), ["33    33    33    33"]);
  const cl = { "private/clear.m": "function clear(varargin)\n  disp(33)\nend\n", "g.m": "function g()\n  x = 5; clear x; disp(x)\nend\n" };
  assert.deepEqual(ok(cl, "g()"), ["33", "5"]);
});

test("an anonymous function's captured name takes an import before the private folder's function (Codex final round on #18631)", () => {
  const files = {
    "+tools/score.m": "function r = score(x)\n  r = 2*x;\nend\n",
    "private/score.m": "function r = score(x)\n  r = x + 1;\nend\n",
    "g.m": "function r = g()\n  import tools.score\n  f = @(x) score(x);\n  r = [score(5) f(5)];\nend\n",
  };
  assert.deepEqual(ok(files, "import tools.score\nf = @(x) score(x);\ndisp([score(5) f(5)])\ndisp(g())"), ["10    10", "10    10"]);
});

test("a handle made in the program's script takes the script's imports before the private folder's function (TESTS review on #18631)", () => {
  const files = { "+pk/foo.m": fnFile("foo", 77), "private/foo.m": fnFile("foo", 33), "foo.m": fnFile("foo", 44) };
  assert.deepEqual(ok(files, "import pk.*\nh = @foo;\ndisp([foo(1) h(1)])"), ["77    77"]);
  assert.deepEqual(ok(files, "import pk.foo\nh = @foo;\ndisp([foo(1) h(1)])"), ["77    77"]);
});

test("a script the program calls has its own imports, never the caller's: its calls, handles and anonymous functions get the private function (Codex narrow and TESTS review on #18631)", () => {
  const files = {
    "+pk/foo.m": fnFile("foo", 77),
    "private/foo.m": fnFile("foo", 33),
    "runner.m": "h = @foo; f = @(x) foo(x);\ndisp([h(1) f(1) foo(1)])\n",
  };
  assert.deepEqual(ok(files, "import pk.foo\nrunner\nh = @foo; f = @(x) foo(x); disp([h(1) f(1) foo(1)])"), ["33    33    33", "77    77    77"]);
  // (and with import pk.*, the TESTS review's case)
  assert.deepEqual(ok(files, "import pk.*\nrunner\ndisp(foo(1))"), ["33    33    33", "77"]);
});

test("a called script's imports are its own with no private folder too: the caller's import doesn't reach it, its own does (#18654)", () => {
  const files = { "+pk/foo.m": fnFile("foo", 77), "runner.m": "disp(foo(1))\n", "runner2.m": "import pk.foo\ndisp(foo(1))\n" };
  const r = run(files, "import pk.foo\nrunner");
  assert.notEqual(r.status, 0);
  assert.match(r.stderr, /Unrecognized function or variable 'foo'/);
  assert.deepEqual(ok(files, "runner2\ndisp(exist('foo'))"), ["77", "0"]);
});

test("a called script's own import inside try (or another block) applies to its whole body, before its private folder (Codex narrow on #18631)", () => {
  const files = {
    "+metrics/score.m": "function r = score(x)\n  r = 2*x;\nend\n",
    "private/score.m": "function r = score(x)\n  r = x + 1;\nend\n",
    "runner.m": "try\n  import metrics.score\n  h = @score; f = @(x) score(x);\n  disp([score(5) h(5) f(5)])\ncatch e\n  disp(e.message)\nend\nif true\n  import metrics.score\nend\n",
  };
  assert.deepEqual(ok(files, "runner\ndisp(score(5))"), ["10    10    10", "6"]);
});
