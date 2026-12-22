import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";

// MATLAB's function precedence order: variables, then local, nested and private functions, then files in the current
// folder, then the path in order, and a file there before a built-in of its name (audit B1395).

const cli = join(__dirname, "..", "src", "cli.js");

function run(files: Record<string, string>, main: string): string {
  const dir = mkdtempSync(join(tmpdir(), "sb-prec-"));
  try {
    for (const [name, text] of Object.entries(files)) {
      mkdirSync(join(dir, name, ".."), { recursive: true });
      writeFileSync(join(dir, name), text);
    }
    writeFileSync(join(dir, "main.m"), main + "\n");
    const r = spawnSync(process.execPath, [cli, "--matlab", "main.m"], { cwd: dir, encoding: "utf8", timeout: 600000 });
    assert.equal(r.status, 0, r.stderr);
    return r.stdout;
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

const fnFile = (name: string, v: number) => `function r = ${name}(varargin)\n  r = ${v};\nend\n`;
const out = (s: string) => s.split("\n").map((l) => l.trim()).filter(Boolean);

test("a current-folder file comes before the built-in of its name: direct calls, feval, handles, in a function too", () => {
  const o = run({ "clock.m": fnFile("clock", 73), "magic.m": fnFile("magic", 42), "useit.m": "function r = useit()\n  r = magic(4);\nend\n" }, [
    "disp([isequal(clock(), 73) magic(3) feval('magic', 3) useit()])",
    "f = @clock; g = str2func('magic'); disp([f() g(3)])",
  ].join("\n"));
  assert.deepEqual(out(o), ["1    42    42    42", "73    42"]);
});

test("the path in order: addpath puts a folder first (-begin, the default) or last (-end); the current folder before both", () => {
  const files = { "a/magic.m": fnFile("magic", 1), "b/magic.m": fnFile("magic", 2), "c/zeros.m": fnFile("zeros", 9) };
  const o = run(files, [
    "addpath('a'); addpath('b'); disp(magic(3))", // (b added last, at the beginning: first)
    "rmpath('a'); rmpath('b'); addpath('a'); addpath('b', '-end'); disp(magic(3))", // (b at the end: a first)
    "rmpath('a'); rmpath('b'); disp(size(magic(3)))", // (neither: the built-in)
    "addpath('c', '-end'); disp(zeros(2))", // (a path file after sys.path's folders: still before the built-in)
  ].join("\n"));
  assert.deepEqual(out(o), ["2", "1", "3     3", "9"]);
});

test("cd looks the names up again; a deleted file gives the built-in back; a file written while running is found", () => {
  const o = run({ "d/magic.m": fnFile("magic", 5) }, [
    "disp(size(magic(3))); cd('d'); disp(magic(3)); cd('..'); disp(size(magic(3)))",
    "fid = fopen('magic.m', 'w'); fprintf(fid, 'function r = magic(n)\\n  r = 6;\\nend\\n'); fclose(fid); disp(magic(3))",
    "delete('magic.m'); disp(size(magic(3)))",
  ].join("\n"));
  assert.deepEqual(out(o), ["3     3", "5", "3     3", "6", "3     3"]);
});

test("clock takes no inputs: MATLAB:maxrhs (audit B1395 #2)", () => {
  const o = run({}, "try, clock(1), catch e, disp(e.identifier), disp(e.message), end\ndisp(size(clock))");
  assert.deepEqual(out(o), ["MATLAB:maxrhs", "Too many input arguments.", "1     6"]);
});

test("file operations that refresh the lookup never fail: a non-UTF-8 byte written to a cached function's file; fclose('all'), delete and rmdir (Codex round 1 on #9949)", () => {
  const o = run({ "assist.m": "function r = assist()\n  % note\n  r = 1;\nend\n", "d/x.m": fnFile("x", 1) }, [
    "assist(); fid = fopen('assist.m', 'a'); fwrite(fid, uint8([37 32 233 10])); disp(fclose(fid))",
    "f1 = fopen('t1.txt', 'w'); f2 = fopen('t2.m', 'w'); fclose('all'); try, fclose(f1); catch, disp('both closed'), end",
    "delete('t2.m'); rmdir('d', 's'); disp(exist('d', 'dir'))",
  ].join("\n"));
  assert.deepEqual(out(o), ["0", "both closed", "0"]);
});

test("a wildcard delete refreshes too; which and exist name the file that runs; a program's own mfilename.m and exist.m; a named handle keeps what it found (Codex round 1 on #9949)", () => {
  const o = run({
    "a/magic.m": fnFile("magic", 42), "b/magic.m": fnFile("magic", 77), "sin.m": fnFile("sin", 42),
  }, [
    "addpath('b'); addpath('a'); disp(magic(3)); delete(fullfile('a', '*.*')); disp(magic(3))",
    "disp(sin(0)); w = which('sin'); disp(w(end-4:end)); disp(exist('sin'))",
  ].join("\n"));
  assert.deepEqual(out(o), ["42", "77", "42", "sin.m", "2"]);
  const own = run({ "mfilename.m": fnFile("mfilename", 99), "exist.m": fnFile("exist", 77) }, "disp([mfilename() exist('x')])");
  assert.deepEqual(out(own), ["99    77"]);
  const h = run({ "a/magic.m": fnFile("magic", 42), "b/magic.m": fnFile("magic", 77) },
    "addpath('b'); addpath('a'); f = @magic; rmpath('a'); disp([f(3) magic(3)])");
  assert.deepEqual(out(h), ["42    77"]);
});

test("final review: an unchanged CRLF file keeps its persistents across refreshes; exist doesn't load the file; a shadowing script in a function is refused; @mfilename and bound handles keep what they found (Codex final round on #9949)", () => {
  const o = run({
    "cnt.m": "function r = cnt()\r\n  persistent n\r\n  if isempty(n), n = 0; end\r\n  n = n + 1;\r\n  r = n;\r\nend\r\n",
    "a/magic.m": fnFile("magic", 42), "b/magic.m": fnFile("magic", 77), "m/mfilename.m": fnFile("mfilename", 99), "Marker.m": "classdef Marker\nend\n",
    "s/sin.m": "function r = sin(x)\n  r = [;\nend\n", "s/who.m": "x = 99;\n", "s/usewho.m": "function y = usewho()\n  x = 10; who; y = x;\nend\n",
  }, [
    "a1 = cnt(); rehash path; a2 = cnt(); fid = fopen('t.txt','w'); fclose(fid); delete('t.txt'); a3 = cnt(); disp([a1 a2 a3])",
    "f = @mfilename; c1 = ischar(f()); addpath('m'); c2 = ischar(f()); rmpath('m'); disp([c1 c2])",
    "addpath('b'); addpath('a'); g = @magic; rmpath('a'); mk = Marker(); disp([g(3) magic(3)]); rmpath('b');",
    "cd('s'); disp(exist('sin')); x = 20; try, y = usewho(); catch e, disp(e.message(1:find(e.message == ':', 1) - 1)), end; disp(x); cd('..');",
  ].join("\n"));
  assert.deepEqual(out(o), ["1     2     3", "1   1", "42    77", "2", "Calling the script 'who' from a function is not supported in Sagebrush yet", "20"]);
});

test("train review: a script mfilename.m named in a function is refused, never run in the caller's workspace; a built-in handle keeps the built-in when a class loads; a path-file handle keeps its file with an overload loaded (Codex train review on #12160)", () => {
  const o = run({
    "m/mfilename.m": "x = 99;\n", "m/usem.m": "function y = usem()\n  x = 10; mfilename; y = x;\nend\n",
    "s/sin.m": fnFile("sin", 42), "Marker.m": "classdef Marker\nend\n",
    "a/tune.m": fnFile("tune", 42), "b/tune.m": fnFile("tune", 77),
    "Tuner.m": "classdef Tuner\n  methods\n    function r = tune(o)\n      r = 91;\n    end\n  end\nend\n",
  }, [
    "cd('m'); x = 20; try, y = usem(); catch e, disp(e.message(1:find(e.message == ':', 1) - 1)), end; disp(x); cd('..');",
    "f = @sin; addpath('s'); mk = Marker(); disp([f(0) sin(0)]); rmpath('s');",
    "addpath('b'); addpath('a'); obj = Tuner(); g = @tune; rmpath('a'); disp([g(3) tune(3) g(obj)])",
  ].join("\n"));
  assert.deepEqual(out(o), ["Calling the script 'mfilename' from a function is not supported in Sagebrush yet", "20", "0    42", "42    77    91"]);
});

test("train review: a program's own int64.m with a literal argument, save.m giving a value, clear.m called in a function (Codex train review on #12160)", () => {
  const o = run({
    "int64.m": fnFile("int64", 73), "save.m": fnFile("save", 74),
    "clear.m": "function clear(varargin)\n  disp(75);\nend\n", "usec.m": "function y = usec()\n  x = 5; clear('x'); clear x; y = x;\nend\n",
  }, "disp([double(int64(2)), double(int64(-2)), double(int64(2+0))]); disp(save()); disp(usec())");
  assert.deepEqual(out(o), ["73    73    73", "74", "75", "75", "5"]);
});

test("train review: a handle bound to a program's own local function keeps it for an object whose class has a method of the name, as a direct call does, in a script's or a function file's own functions (Codex train review on #12256)", () => {
  const o = run({
    "Kc.m": "classdef Kc\n  methods\n    function r = choice(o)\n      r = 22;\n    end\n  end\nend\n",
    "tune.m": fnFile("tune", 42),
    "Tuner.m": "classdef Tuner\n  methods\n    function r = tune(o)\n      r = 91;\n    end\n  end\nend\n",
    "nestwrap.m": "function nestwrap()\n  x = Kc(); f = @choice; disp([choice(x) f(x)])\nend\nfunction r = choice(varargin)\n  r = 33;\nend\n",
  }, "function main\n  x = Kc(); f = @choice; disp([choice(x) f(x)])\n  t = Tuner(); g = @tune; disp([g(3) g(t)])\n  nestwrap()\nend\nfunction r = choice(varargin)\n  r = 11;\nend");
  // (the local choice comes before Kc's method, for the handle as for the call; a path file's handle still gives way
  // to a class's method for an object of that class)
  assert.deepEqual(out(o), ["11    11", "42    91", "33    33"]);
});
