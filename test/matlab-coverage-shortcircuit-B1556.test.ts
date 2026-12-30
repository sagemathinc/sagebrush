import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

// Audit B1556 (MATLAB && and ||): an operand that is a comma-separated list of
// more than one value (an object or struct array's property, c{:}) is MATLAB's
// error, not its first value; a variable cleared in a function is undefined.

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
const runFiles = (files: Record<string, string>, main: string) => {
  const d = mkdtempSync(join(tmpdir(), "sb-cov-"));
  try {
    for (const [n, t] of Object.entries(files)) writeFileSync(join(d, n), t);
    return execFileSync(process.execPath, [__dirname + "/../src/cli.js", main],
      { cwd: d, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
  } finally {
    rmSync(d, { recursive: true, force: true });
  }
};
const flagClass = "classdef audit_flag\n  properties\n    flag = true\n  end\nend\n";
const tryEach = (cases: string[]) => cases.map((c) =>
  `try, v = ${c}; fprintf('ok %d\\n', v); catch e, fprintf('err %s\\n', e.message); end`).join("\n");

test("&& and ||: an object array's property (a list of 2 values) is an error, not its first value", () => {
  const out = lines(runFiles({ "audit_flag.m": flagClass, "main.m": [
    "a = [audit_flag() audit_flag()]; b = audit_flag(); s = struct('f', {1, 2}); c = {1, 2}; c1 = {0};",
    tryEach(["a.flag && true", "false || a.flag", "true || a.flag", "false && a.flag", "b.flag && true",
      "s.f && true", "false || c{:}", "c1{:} || false"]),
    "if b.flag && ~c1{1}, disp('if ok'), end",
  ].join("\n") }, "main.m"));
  const dot = "err One value is needed here, but this field or property has 2, one for each element of the array; index the array first, as in s(1).name.";
  assert.deepEqual(out, [
    dot, dot, "ok 1", "ok 0", "ok 1", dot,
    "err A brace '{}' indexing expression produced a comma-separated list with 2 values where only a single value is allowed.",
    "ok 0", "if ok",
  ]);
});

test("&& and ||: a variable cleared in a function is undefined", () => {
  const out = lines(runFiles({ "main.m": [
    "function main",
    "x = true; clear x;",
    "try, y = x && true; catch e, disp(e.message), end",
    "try, y = false || x; catch e, disp(e.message), end",
    "end",
  ].join("\n") }, "main.m"));
  assert.deepEqual(out, ["Unrecognized function or variable 'x'.", "Unrecognized function or variable 'x'."]);
});

test("&& and ||: an object array's method is called once with the array, not a list (Codex round 1 on #16547)", () => {
  const cls = "classdef audit_ready\n  properties\n    v = 1\n  end\n  methods\n    function r = ready(obj)\n      fprintf('called with %d\\n', numel(obj));\n      r = numel(obj) == 2;\n    end\n  end\nend\n";
  const out = lines(runFiles({ "audit_ready.m": cls, "main.m": [
    "a = [audit_ready() audit_ready()]; m = 'ready';",
    tryEach(["a.ready && true", "false || a.ready", "a.(m) && true", "a(1).ready || false", "a.v && true"]),
  ].join("\n") }, "main.m"));
  assert.deepEqual(out, [
    "called with 2", "ok 1", "called with 2", "ok 1", "called with 2", "ok 1", "called with 1", "ok 0",
    "err One value is needed here, but this field or property has 2, one for each element of the array; index the array first, as in s(1).name.",
  ]);
});
