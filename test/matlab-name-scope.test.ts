import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { matlabToPython } from "../src/matlab";

// Which function a name is, by MathWorks' import, function precedence order, feval, str2func, persistent, clear, rehash
// and switch pages: an import statement's scope (a function with those nested in it, a script's whole body), private
// folders for names given as text, and when persistent variables start again.

const cli = process.env.SAGEBRUSH_TEST_CLI || join(__dirname, "..", "src", "cli.js");

function run(files: Record<string, string>, main: string): { status: number | null; stdout: string; stderr: string } {
  const dir = mkdtempSync(join(tmpdir(), "sb-scope-"));
  try {
    for (const [name, text] of Object.entries({ ...files, "main.m": main })) {
      mkdirSync(join(dir, name, ".."), { recursive: true });
      writeFileSync(join(dir, name), text + "\n");
    }
    return spawnSync(process.execPath, [cli, "--matlab", "main.m"], { cwd: dir, encoding: "utf8", timeout: 600000 });
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

const out = (s: string) => s.split("\n").map((l) => l.trim().replace(/\s+/g, " ")).filter(Boolean);
function ok(files: Record<string, string>, main: string): string[] {
  const r = run(files, main);
  assert.equal(r.status, 0, r.stderr + r.stdout);
  return out(r.stdout);
}
const fnFile = (name: string, v: number) => `function r = ${name}(varargin)\nr = ${v};\nend`;
// (each way code names a function)
const ALL = "h = @foo; f = @(x) foo(x); s = str2func('foo');\ndisp([foo(1) h(1) f(1) feval('foo', 1) s(1) cellfun(@foo, {1})])";
const pub = { "+pk/foo.m": fnFile("foo", 77), "foo.m": fnFile("foo", 44) };
const six = (v: number) => Array(6).fill(v).join(" ");
// (feval's page: a local function is evaluated by its handle, "instead of the function name". So its name as text is
// the other function of that name, w, in the row's fourth place)
const local = (v: number, w: number) => [v, v, v, w, v, v].join(" ");

test("an import with no private folder reaches handles, anonymous functions and names as text (#18859)", () => {
  assert.deepEqual(ok(pub, `import pk.foo\n${ALL}`), [six(77)]);
  assert.deepEqual(ok(pub, `import pk.*\n${ALL}`), [six(77)]);
  assert.deepEqual(ok({ ...pub, "runner.m": `import pk.foo\n${ALL}` }, `runner\n${ALL}`), [six(77), six(44)]);
  assert.deepEqual(ok({ ...pub, "g.m": `function g()\nimport pk.*\n${ALL}\nend` }, `g()\n${ALL}`), [six(77), six(44)]);
  // (the caller's imports stay its own, and a handle keeps the function of the scope it was made in)
  assert.deepEqual(ok({ ...pub, "runner.m": ALL, "g.m": "function h = g()\nimport pk.foo\nh = {@foo, @() foo(1), str2func('foo')};\nend" },
    `import pk.foo\nrunner\nh = g(); disp([h{1}(1) h{2}() h{3}(1)])`), [six(44), "77 77 77"]);
});

test("import ns.name comes before a local function, import ns.* after it (#18748)", () => {
  const loc = "\nfunction r = foo(varargin)\nr = 55;\nend";
  const f = (imp: string) => `loc()\nfunction loc()\n${imp}\n${ALL}\nend${loc}`;
  assert.deepEqual(ok(pub, f("import pk.foo")), [six(77)]);
  assert.deepEqual(ok(pub, f("import pk.*")), [local(55, 77)]);
  assert.deepEqual(ok(pub, `import pk.foo\n${ALL}${loc}`), [six(77)]);
  assert.deepEqual(ok(pub, `import pk.*\n${ALL}${loc}`), [local(55, 77)]);
  assert.deepEqual(ok({ ...pub, "g.m": `function g()\nimport pk.foo\n${ALL}\nend${loc}`, "k.m": `function k()\nimport pk.*\n${ALL}\nend${loc}`,
    "r1.m": `import pk.foo\n${ALL}${loc}`, "r2.m": `import pk.*\n${ALL}${loc}` }, "g(), k(), r1, r2"), [six(77), local(55, 77), six(77), local(55, 77)]);
  // (a workspace variable still comes first)
  assert.deepEqual(ok(pub, `foo = [5 6];\nr3\nfunction r3()\nimport pk.foo\ndisp(foo(1))\nend${loc}`), ["77"]);
});

test("a nested function with an imported function's name is an error; with import ns.*, the nested function is called (#18748)", () => {
  const nestc = (imp: string) => `nestc()\nfunction nestc()\n${imp}\ndisp(foo(1))\n  function r = foo(x)\n  r = 66;\n  end\nend`;
  const r = run(pub, nestc("import pk.foo"));
  assert.notEqual(r.status, 0);
  assert.equal(r.stdout, "");
  assert.match(r.stderr, /nested function 'foo' has the name of an imported function/);
  assert.deepEqual(ok(pub, nestc("import pk.*")), ["66"]);
});

test("an imported name that isn't found is an error, never another function of the name", () => {
  const r = ok({ "foo.m": fnFile("foo", 44) }, "try, g(), catch e, disp(e.message), end\nfunction g()\nimport pk.foo\ndisp(foo(1))\nend");
  assert.match(r.join(" "), /The import 'pk\.foo' was not found/);
});

test("nested functions have their parent's imports, and a script's imports hold for the code before them (#18654)", () => {
  assert.deepEqual(ok({ ...pub, "g.m": [
    "function r = g()", "import pk.foo", "r = inner();",
    "  function r = inner()", "  h = @foo; r = [foo(1) h(1) feval('foo', 1) deeper()];",
    "    function r = deeper()", "    r = foo(1);", "    end", "  end", "end"].join("\n") }, "disp(g()), disp(foo(1))"), ["77 77 77 77", "44"]);
  assert.deepEqual(ok({ ...pub, "g.m": [
    "function g()", "foo = 5; inner(); disp(foo)",
    "  function inner()", "  import pk.foo", "  disp(foo(1))", "  end", "end"].join("\n") }, "g()"), ["77", "5"]);
  // (a nested function's own import is not its parent's)
  assert.deepEqual(ok({ ...pub, "g.m": "function g()\ndisp(foo(1)), inner()\n  function inner()\n  import pk.foo\n  disp(foo(1))\n  end\nend" }, "g()"), ["44", "77"]);
  assert.deepEqual(ok(pub, `${ALL}\nimport pk.foo\n${ALL}`), [six(77), six(77)]);
  assert.deepEqual(ok({ ...pub, "runner.m": "disp(foo(1)); import pk.foo; disp(foo(1))" }, "runner\ndisp(foo(1))"), ["77", "77", "44"]);
});

test("L = import is the list of the code it is in (#18860)", () => {
  const show = "L = import; disp(numel(L)); disp(L{end})";
  assert.deepEqual(ok({ ...pub, "runner.m": `try, import pk.foo; ${show}, catch, end`, "g.m": `function g()\nimport pk.* pk.foo\nimport\n${show}\nend`,
    "none.m": "L = import; disp(size(L))" }, "import pk.*\nrunner\ng()\nnone\nL = import; disp(L{1})"),
  ["1", "pk.foo", "pk.*", "pk.foo", "2", "pk.foo", "0 1", "pk.*"]);
  assert.deepEqual(ok({ ...pub, "g.m": "function g()\nimport pk.foo\ninner()\n  function inner()\n  L = import; disp(L{1})\n  end\nend" }, "g()"), ["pk.foo"]);
  // (clear import is an error in a function and in a called script)
  const r = ok({ ...pub, "runner.m": "import pk.foo\nclear import" },
    "try, runner, catch e, disp(e.identifier), end\ntry, g(), catch e, disp(e.identifier), end\nfunction g()\nclear import\nend");
  assert.deepEqual(r, ["Sagebrush:clear:importInCode", "Sagebrush:clear:importInCode"]);
});

test("feval('name') and str2func('name') find the private folder's function (#18700)", () => {
  const files = { "private/foo.m": fnFile("foo", 33), "foo.m": fnFile("foo", 44), "g.m": `function g()\n${ALL}\nend`, "runner.m": ALL };
  assert.deepEqual(ok(files, `${ALL}\ng()\nrunner`), [six(33), six(33), six(33)]);
  assert.deepEqual(ok(files, "f = @() feval('foo', 1); disp(f())\nn = 'foo'; disp(feval(n)), disp(feval('hypot', 3, 4)), disp(cellfun('isempty', {[], 1}))"),
    ["33", "33", "5", "1 0"]);
  // (a local function first)
  assert.deepEqual(ok(files, `loc()\nfunction loc()\n${ALL}\nend\nfunction r = foo(varargin)\nr = 55;\nend`), [local(55, 33)]);
});

test("a path file's code never sees the calling program's local functions, by any way of naming one", () => {
  const code = "h = @sum; f = @(x) sum(x); s = str2func('sum');\ndisp([sum([1 2]) h([1 2]) f([1 2]) feval('sum', [1 2]) s([1 2]) cellfun(@sum, {[1 2]})])";
  const loc = "function r = sum(x)\nr = -1;\nend";
  assert.deepEqual(ok({ "ext.m": `function ext()\n${code}\nend`, "exts.m": code, "own.m": `function own()\n${code}\nend\nfunction r = sum(x)\nr = -2;\nend` },
    `ext()\nexts\nown()\n${code}\n${loc}`), [six(3), six(3), local(-2, 3), local(-1, 3)]);
  const un = "try, helper(), catch e, disp(e.message), end\ntry, feval('helper'), catch e, disp(e.message), end\ntry, h = str2func('helper'); h(), catch e, disp(e.message), end\ntry, h = @helper; h(), catch e, disp(e.message), end";
  assert.deepEqual(ok({ "ext.m": `function ext()\n${un}\nend`, "exts.m": un }, "ext()\nexts\nfunction helper()\ndisp('seen')\nend"),
    Array(8).fill("Unrecognized function or variable 'helper'."));
});

const counter = (name: string, by = 1) => `function r = ${name}()\nr = aux();\nend\nfunction r = aux()\npersistent n\nif isempty(n), n = 0; end\nn = n + ${by}; r = n;\nend`;
const rewrite = (file: string, text: string) => `fid = fopen('${file}', 'w'); fprintf(fid, '%s', ${text}); fclose(fid);`;

test("rehash clears the persistent variables of the file that changed, its local functions' too, and no others (#18692, #18693)", () => {
  assert.deepEqual(ok({ "sub/private/tally.m": fnFile("tally", 33), "sub/getter.m": "function h = getter()\nh = @tally;\nend", "tally.m": counter("tally") },
    `addpath sub; disp(tally()); h = getter(); disp(h());\n${rewrite("sub/private/tally.m", "sprintf('function r = tally()\\nr = 34;\\nend\\n')")}\nrehash; disp(tally()); h = getter(); disp(h())`),
  ["1", "33", "2", "34"]);
  const edit = (d: string) => `t = strrep(fileread('${d}tally.m'), 'n + 1', 'n + 10'); ${rewrite(d + "tally.m", "t")}`;
  assert.deepEqual(ok({ "private/tally.m": counter("tally") }, `disp(tally()); ${edit("private/")} rehash; disp(tally())`), ["1", "10"]);
  // (read again for another reason, a path change: the same)
  assert.deepEqual(ok({ "tally.m": counter("tally"), "sub/x.m": "" }, `disp(tally()); ${edit("")} addpath sub; disp(tally())`), ["1", "10"]);
});

test("clear cnt, clear functions and clear all start a function's persistent variables again", () => {
  const files = { "cnt.m": counter("cnt"), "other.m": counter("other"), "private/pc.m": counter("pc") };
  assert.deepEqual(ok(files, [
    "cnt(); other(); pc(); clear cnt, disp([cnt() other() pc()])", "clear cnt pc, disp([cnt() other() pc()])", "clear functions, disp([cnt() other() pc()])",
    "clear all, disp([cnt() other() pc()])", "clear, disp([cnt() other() pc()])", "clear variables, disp([cnt() other() pc()])", "g()",
    "function g()", "persistent p", "p = 1; q = 2;", "clear cnt q, disp([cnt() other() pc() exist('q')])", "clear functions, disp([cnt() other() p])", "g2()", "end",
    "function g2()", "clear cnt, disp([cnt() other()])", "clear functions, disp([cnt() other()])", "clear all, disp([cnt() other()])", "end"].join("\n")),
  ["1 2 2", "1 3 1", "1 1 1", "1 1 1", "2 2 2", "3 3 3", "1 4 4 0", "1 1 1", "1 2", "1 1", "1 1"]);
  // (a variable of the name is what clear removes; a function being called is kept)
  assert.deepEqual(ok({ ...files, "self.m": "function r = self()\npersistent n\nif isempty(n), n = 0; end\nn = n + 1; wipe(); r = n;\nend",
    "wipe.m": "function wipe()\nclear self\nclear functions\nend" }, "cnt(); cnt = 5; clear cnt, disp(cnt())\ndisp([self() self()])"), ["2", "1 2"]);
});

test("switch matches a datetime, duration or object by eq", () => {
  assert.deepEqual(ok({}, [
    "d = datetime(2024,1,2); switch d, case datetime(2024,1,1), disp('a'), case datetime(2024,1,2), disp('b'), otherwise, disp('n'), end",
    "switch hours(24), case {hours(3), days(1)}, disp('b'), otherwise, disp('n'), end",
    "switch hours(24), case hours(3), disp('b'), otherwise, disp('n'), end",
    "switch datetime(2024,1,2), case {}, disp('b'), otherwise, disp('n'), end",
    "switch NaT, case NaT, disp('b'), otherwise, disp('n'), end",
    "switch 'x', case {'y', 'x'}, disp('b'), end, switch 3, case {1, 3}, disp('b'), end"].join("\n")), ["b", "b", "n", "n", "n", "b", "b"]);
});

test("programs with no import and no private folder translate as before", () => {
  const py = matlabToPython("x = loc(1); h = @foo; y = foo(x); z = feval('foo', 1);\nfunction r = loc(x)\nr = foo(x);\nend");
  assert.doesNotMatch(py, /hoist_imports|paren_n|wsvar|top=True|imports=/);
});

test("notebook cells: an import lasts to the next cells, for handles, anonymous functions and names as text; clear all clears the list", async () => {
  const dir = mkdtempSync(join(tmpdir(), "sb-scope-"));
  const cwd = process.cwd();
  mkdirSync(join(dir, "+pk"));
  for (const [name, text] of Object.entries(pub)) writeFileSync(join(dir, name), text + "\n");
  process.chdir(dir);
  try {
    const { notebookSession } = require("../src/notebook-session");
    const msgs: any[] = [];
    const s = notebookSession((m: any) => msgs.push(m), { captureStreams: true });
    await s.ready;
    const loc = "disp(foo(1))\nfunction r = foo(varargin)\nr = 55;\nend";
    const cells = [ALL, "import pk.foo", ALL, "clear all", ALL, loc, "import pk.*", ALL, "import pk.foo", ALL];
    for (let i = 0; i < cells.length; i++) await s.handle({ id: i + 1, code: cells[i], matlab: true });
    // (said once, in the cell where feval('foo', 1) is 77 beside the local function's 55)
    assert.equal(msgs.filter((m) => m.stream === "stderr").map((m) => m.text).join(""),
      "Warning: feval('foo', ...) calls the other function named foo, not this program's own: for that one use its handle, feval(@foo, ...).\n");
    assert.deepEqual(out(msgs.filter((m) => m.stream === "stdout").map((m) => m.text).join("")), [six(44), six(77), six(44), "55", local(55, 77), six(77)]);
  } finally {
    process.chdir(cwd);
    rmSync(dir, { recursive: true, force: true });
  }
});
