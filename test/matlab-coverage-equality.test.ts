import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

// MATLAB equality fixes (audit B1883 and its reviews): isequal/isequaln of function handles, missing strings and MExceptions; any of complex and beyond-rank sparse NaNs; empty dimension-vector reductions.

const run = (code: string, env: Record<string, string> = {}) => {
  const d = mkdtempSync(join(tmpdir(), "sb-cov-"));
  try {
    return execFileSync(process.execPath, [__dirname + "/../src/cli.js", "--matlab", "-c", code],
      { cwd: d, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], env: { ...process.env, ...env } });
  } finally {
    rmSync(d, { recursive: true, force: true });
  }
};
// (the CLI's notes of the figures it draws are not MATLAB's output)
const lines = (s: string) => s.split("\n").map((l) => l.trimEnd()).filter((l) => l.trim() !== "" && !/^(Plot: |Saved |\(figures are removed )/.test(l.trim()));
// (the CLI's notes of the figures it draws are not MATLAB's output)

test("equal function handles, missing strings and MExceptions in isequal; any ignores complex and beyond-rank sparse NaNs (audit B1883)", () => {
  const out = lines(run([
    // (handles to the same named function are equal, and to a nested function made on one call; separately made
    // anonymous functions are not; MathWorks' "Compare Function Handles" page)
    "disp([isequal(@sin, @sin) isequaln(@sin, @sin) isequal(@sin, str2func('sin')) isequal(@sin, @cos) isequal(@loc, @loc)])",
    "f = @(x) x; g = @(x) x; disp([isequal(f, g) isequal(f, f)])",
    "[a, b] = mk(); [c, ~] = mk(); disp([isequal(a, b) isequal(a, c)])",
    // (any ignores NaN, and a complex value is NaN when either part is)
    "disp([any(complex(NaN, 1)) full(any(sparse(complex(1, NaN)))) any([complex(NaN, 1) 1i]) all(complex(NaN, 1))])",
    // (sparse any beyond the rank: each element alone, a NaN ignored; all counts it)
    "x = any(sparse(NaN), 3); disp([full(x) islogical(x) full(all(sparse(NaN), 3))])",
    // (a <missing> string is like NaN)
    "s = \"a\"; s(3) = \"b\"; disp([isequal(s, s) isequaln(s, s) isequal([\"a\" \"b\"], [\"a\" \"b\"])])",
    // (MException is a value object)
    "e = MException('Audit:Example', 'example'); disp([isequaln(e, e) isequal(e, e) isequal(e, MException('Audit:Example', 'other'))])",
    // (P2: an empty kept axis in a dimension-vector reduction; a third input refused)
    "disp(size(any(zeros(0, 2, 2), [2 3]))), disp(size(all(zeros(2, 0, 2), [1 3])))",
    "try, any(1, 1, 1), catch err, disp(err.message), end",
    "try, all(sparse(1), 1, 1), catch err, disp(err.message), end",
    "function [a, b] = mk()", "  a = @nest; b = @nest;", "  function y = nest(x)", "    y = x;", "  end", "end",
    "function y = loc(x)", "  y = x;", "end",
  ].join("\n"))).map((l) => l.trim());
  assert.deepEqual(out, [
    "1   1   1   0   1", "0   1", "1   0", "0   0   1   1", "0   1   1", "0   1   1", "1   1   0",
    "0     1", "1     0", "Too many input arguments.", "Too many input arguments.",
  ], out.join("\n"));
});

test("isequal: handles to two different files of one name differ; exceptions thrown from different places differ; max/min over a dimension vector of an empty keep the other dimensions (Codex round 1 on #11587)", () => {
  const d = mkdtempSync(join(tmpdir(), "sb-heq-"));
  try {
    const fs = require("node:fs");
    fs.mkdirSync(join(d, "a")); fs.mkdirSync(join(d, "b"));
    fs.writeFileSync(join(d, "a", "audit_target.m"), "function r = audit_target()\n  r = 11;\nend\n");
    fs.writeFileSync(join(d, "b", "audit_target.m"), "function r = audit_target()\n  r = 22;\nend\n");
    fs.writeFileSync(join(d, "thrower1.m"), "function e = thrower1()\n  try, error('Audit:Failure','message'), catch e, end\nend\n");
    fs.writeFileSync(join(d, "thrower2.m"), "function e = thrower2()\n  try, error('Audit:Failure','message'), catch e, end\nend\n");
    fs.writeFileSync(join(d, "main.m"), [
      "addpath('a'); f = @audit_target; v1 = f(); addpath('b'); g = @audit_target; v2 = g(); disp([v1 v2 isequal(f,g) isequaln(f,g) isequal(@sin,@sin)])",
      "x = thrower1(); y = thrower2(); disp([isequal(x,y) isequaln(x,y) isequal(x,x) isequal(MException('A:b','m'), MException('A:b','m'))])",
      "try, error('Q:r','s'), catch z, end; try, rethrow(z), catch z2, end; disp(isequal(z,z2))",
      "A = zeros(0,2,0,4); disp([size(max(A,[],[2 3]),4) size(min(A,[],[2 3]),4)])",
    ].join("\n") + "\n");
    const r = execFileSync(process.execPath, [join(__dirname, "..", "src", "cli.js"), "--matlab", "main.m"], { cwd: d, encoding: "utf8", timeout: 600000 });
    const out = r.split("\n").map((l: string) => l.trim()).filter(Boolean);
    assert.deepEqual(out, ["11    22     0     0     1", "0   0   1   1", "1", "4     4"], out.join("\n"));
  } finally {
    rmSync(d, { recursive: true, force: true });
  }
});

test("isequal, final review: uncalled handles keep the file they were made with; @sin before and after a class with a sin method; throws on different lines differ (Codex final round on #11587)", () => {
  const d = mkdtempSync(join(tmpdir(), "sb-heq2-"));
  try {
    const fs = require("node:fs");
    fs.mkdirSync(join(d, "a")); fs.mkdirSync(join(d, "b"));
    fs.writeFileSync(join(d, "a", "audit_target.m"), "function r = audit_target()\n  r = 11;\nend\n");
    fs.writeFileSync(join(d, "b", "audit_target.m"), "function r = audit_target()\n  r = 22;\nend\n");
    fs.writeFileSync(join(d, "SinThing.m"), "classdef SinThing\n  methods\n    function r = sin(obj)\n      r = 5;\n    end\n  end\nend\n");
    fs.writeFileSync(join(d, "main.m"), [
      "addpath('a'); f=@audit_target; addpath('b'); g=@audit_target; disp([isequal(f,g) isequaln(f,g) f() g()])",
      "h=@sin; h(0); s = SinThing(); k=@sin; disp([isequal(h,k) isequaln(h,k) k(s)])",
      "rmpath('b'); rmpath('a'); addpath('a'); f2=@audit_target; addpath('b'); g2=@audit_target; s2 = SinThing(); disp([isequal(f2,g2) f2() g2() isequal(f2,g2)])",
      "e1 = MException('Audit:Failure','message'); e2 = MException('Audit:Failure','message');",
      "try, throw(e1), catch x, end",
      "try, throw(e2), catch y, end",
      "disp([isequal(x,y) isequaln(x,y) isequal(e1,e2)])",
    ].join("\n") + "\n");
    const r = execFileSync(process.execPath, [join(__dirname, "..", "src", "cli.js"), "--matlab", "main.m"], { cwd: d, encoding: "utf8", timeout: 600000 });
    const out = r.split("\n").map((l: string) => l.trim()).filter(Boolean);
    assert.deepEqual(out, ["0     0    11    22", "1     1     5", "0    11    22     0", "0   0   1"], out.join("\n"));
  } finally {
    rmSync(d, { recursive: true, force: true });
  }
});
