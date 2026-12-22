import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";

const rows = __dirname + "/../../test/scipy_sparse_true_division";
const run = (...args: string[]) => execFileSync(process.execPath, [__dirname + "/../src/cli.js", ...args],
  { encoding: "utf8" }).trimEnd().split("\n");
const want = readFileSync(rows + ".out", "utf8").trimEnd().split("\n");

test("LIL and DOK / and /=: CSR's dtype, NumPy's quotients and casting errors", () => {
  const got = run(rows + ".py");
  assert.equal(got.length, want.length);
  want.forEach((line, i) => assert.equal(got[i], line));
});

test("SciPy 1.18.1's truncation, a missing cast check and CSR's float32 quotient change the rows", () => {
  const source = readFileSync(rows + ".py", "utf8").replace(/divisors = \[[^]*?\n\n/, 'divisors = ["2", "-2.5"]\n\n');
  for (const [name, mutant] of [
    ["lil_array int64 / 2 ", "old = A._cell_quotient; A._cell_quotient = lambda a, b: old(a, b).astype(a.dtype)"],
    ["dok_array mean ", "old = A._cell_quotient; A._cell_quotient = lambda a, b: old(a, b).astype(a.dtype)"],
    ["dok_array int64 /= 2 ", "A.__itruediv__ = lambda a, b: a._dict.update((k, v / b) for k, v in a._dict.items()) or a"],
    ["dok_array int64 *= -2.5 ", "A.__imul__ = lambda a, b: a._dict.update((k, v * b) for k, v in a._dict.items()) or a"],
    ["dok_array float32 / 2 ", "old = A._cell_quotient; A._cell_quotient = lambda a, b: old(a.astype(float), b)"],
  ]) {
    const got = run("-c", source.replace("\ndata = ", "\nfrom scipy.sparse._arrays import _Sparse as A\n" + mutant + "\ndata = "));
    const line = (lines: string[]) => lines.find(l => l.startsWith(name));
    assert.ok(line(want) && line(got), name);
    assert.notEqual(line(got), line(want), "survived: " + name);
  }
});
