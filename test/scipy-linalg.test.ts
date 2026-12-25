import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";

// SciPy 1.18.1 and NumPy 2.5.1. Compare labels, types, dimensions, integers
// and exception messages exactly, and allow rounding only on numeric leaves.
function compare(got: unknown, want: unknown, where: string, abs = 2e-12, rel = 2e-11) {
  if (Array.isArray(want)) {
    assert.ok(Array.isArray(got), where);
    assert.equal(got.length, want.length, where);
    want.forEach((x, i) => compare(got[i], x, where + "[" + i + "]", abs, rel));
  } else if (typeof want === "number") {
    assert.ok(typeof got === "number" && Math.abs(got - want) <= abs + rel * Math.abs(want),
      where + " expected " + want + ", got " + got);
  } else {
    assert.equal(got, want, where);
  }
}

test("scipy.linalg tutorial, docstring examples, options and errors", () => {
  const path = __dirname + "/../../test/scipy_linalg_cases";
  const want = readFileSync(path + ".expected", "utf8").trimEnd().split("\n");
  const got = execFileSync(process.execPath, [__dirname + "/../src/cli.js", path + ".py"],
    { encoding: "utf8" }).trimEnd().split("\n");
  for (let i = 0; i < want.length; i++) {
    const label = want[i].slice(0, want[i].indexOf(" ") + 1);
    assert.equal(got[i]?.slice(0, label.length), label, got[i]);
    compare(JSON.parse(got[i].slice(label.length)), JSON.parse(want[i].slice(label.length)), label.trim());
  }
  assert.equal(got.length, want.length);
});

test("scipy.linalg QR and RQ, exact factors and permutations", () => {
  const path = __dirname + "/../../test/scipy_qr_cases";
  const want = readFileSync(path + ".expected", "utf8").trimEnd().split("\n");
  const got = execFileSync(process.execPath, [__dirname + "/../src/cli.js", path + ".py"],
    { encoding: "utf8" }).trimEnd().split("\n");
  assert.equal(got.length, want.length);
  want.forEach((line, i) => {
    if (!line.startsWith("near ")) return assert.equal(got[i], line);
    const at = line.indexOf("["), label = line.slice(0, at), tol = label.includes("-f4-") ? 5e-4 : 1e-11;
    assert.equal(got[i].slice(0, at), label);
    compare(JSON.parse(got[i].slice(at)), JSON.parse(line.slice(at)), label.trim(), tol, tol);
  });
});

// A real matrix goes to the routines that numpy.linalg uses. (qr took 60 times as long as numpy.linalg.qr, eigvals 12
// times numpy.linalg.eig, when they ran loops of their own.) Both sides are timed in one process, at their best of
// several runs.
test("scipy.linalg qr and eigvals take about as long as numpy.linalg's", () => {
  const code = `
import time
import numpy as np
from scipy import linalg as la
def best(f):
    t = []
    for _ in range(7):
        s = time.perf_counter(); f(); t.append(time.perf_counter() - s)
    return min(t)
a = np.random.RandomState(3).standard_normal((200, 200))
b = a[:100, :100].copy()
print(best(lambda: la.qr(a)) / best(lambda: np.linalg.qr(a)))
print(best(lambda: la.qr(a, mode="raw")) / best(lambda: np.linalg.qr(a)))
print(best(lambda: la.eigvals(b)) / best(lambda: np.linalg.eig(b)))
`;
  const ratios = execFileSync(process.execPath, [__dirname + "/../src/cli.js", "-c", code], { encoding: "utf8" }).trim().split("\n").map(Number);
  assert.equal(ratios.length, 3);
  for (const r of ratios) assert.ok(r < 5, ratios.join(" "));
});
