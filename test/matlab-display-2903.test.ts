import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";

// Findings of issue #2903: sparse matrices under format longG and the others, the object format returns, format("long g"),
// and display with a variable's name.
function run(lines: string[]) {
  const dir = mkdtempSync(join(tmpdir(), "matlab-display-"));
  try {
    writeFileSync(join(dir, "main.m"), lines.join("\n") + "\n");
    const r = spawnSync(process.execPath, [join(__dirname, "..", "src", "cli.js"), "--matlab", "main.m"], { cwd: dir, encoding: "utf8" });
    assert.equal(r.status, 0, r.stderr);
    return r.stdout.split("\n").filter((x) => x.trim() !== "");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

test("a sparse matrix shows each nonzero in the current format", () => {
  assert.deepEqual(run(["S = sparse([pi 0; 1e5 1e-9]);", "format longG, disp(S)", "format shortE, disp(S)", "format shortG, disp(sparse([1 1e-9]))",
    "format bank, disp(sparse([1.5 0.25]))", "format longG, disp(sparse(single([0.1 1e-9])))", "disp(sparse([1 2]))", "disp(sparse([true false]))"]).map((l) => l.trim().replace(/\s+/g, " ")), [
    "(1,1) 3.14159265358979", "(2,1) 100000", "(2,2) 1e-09", "(1,1) 3.1416e+00", "(2,1) 1.0000e+05", "(2,2) 1.0000e-09", "(1,1) 1", "(1,2) 1e-09",
    "(1,1) 1.50", "(1,2) 0.25", "(1,1) 0.1", "(1,2) 1e-09", "(1,1) 1", "(1,2) 2", "(1,1) 1"]);
});

test("format returns an object, which it takes back; format(\"long g\")", () => {
  assert.deepEqual(run(["old = format(\"long g\"); disp(pi)", "disp(isstruct(old)), disp(class(old.NumericFormat))", "old", "now_ = format(old); disp(pi), disp(now_.NumericFormat)",
    "format compact, f = format; disp(f.LineSpacing), format", "try, format('long x'), catch e, disp(e.message), end"]), [
    "          3.14159265358979", "   0", "string", "old = ", "  DisplayFormatOptions with properties:", "    NumericFormat: \"short\"", "      LineSpacing: \"loose\"",
    "    3.1416", "longG", "compact", "Invalid format option 'x'."]);
});

test("display shows a variable with its name, another value alone", () => {
  assert.deepEqual(run(["x = 1; display(x)", "display(x + 1)", "display(pi)", "f([1 2]);", "function f(q)", "  display(q)", "end"]), [
    "x =", "     1", "     2", "    3.1416", "q =", "     1     2"]);
});
