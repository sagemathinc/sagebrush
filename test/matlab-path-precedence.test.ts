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
