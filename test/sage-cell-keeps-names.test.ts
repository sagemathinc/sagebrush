import test from "node:test";
import assert from "node:assert/strict";

// The first Sage cell of a notebook brings Sage's names in; a variable that a Python cell set before it stays what it is
// (issue #26942: x, e, n and N became Sage's own, without a word)
async function session(cells: [string, string, string][]) {
  const { notebookSession } = require("../src/notebook-session");
  const msgs: any[] = [];
  const s = notebookSession((m: any) => msgs.push(m), { captureStreams: true });
  await s.ready;
  let id = 0;
  for (const [mode, code, want] of cells) {
    msgs.length = 0;
    await s.handle({ id: ++id, code, [mode]: true });
    assert.equal(msgs.map((m) => m.text ?? "").join("").trim(), want, code);
  }
}

test("the first Sage cell keeps the variables of the Python cells before it", () => session([
  ["python", "from math import sqrt\nn = 7; e = 5; x = 3; N = 2; i = 4; keep = 9\ndef factor(k): return 'mine'", ""],
  ["sage", "print(n, e, x, N, i, keep, x^2 + 1, factor(6), sqrt(4))", "7 5 3 2 4 9 10 mine 2.0"],
  ["python", "print(n, e, x, N, i, keep)", "7 5 3 2 4 9"],
  // (every other name is Sage's, one that loads at its first use too; a deleted name is not brought back)
  ["sage", "print(pi, ZZ, EllipticCurve([0, 0, 1, -1, 0]).conductor(), 1/2)", "pi Integer Ring 37 1/2"],
  ["sage", "reset('x'); print(x, n)", "x 7"],
]));

test("after a Magma cell its variables stay, and the names of Magma's library are Sage's", () => session([
  ["magma", "print 1; n := 7; Factorial := 8; e := 5;", "1"],
  ["sage", "a = RealField(53)(2^53); print(a + 1 == a, n, e, Factorial)", "True 7 5 8"],
  ["sage", "print(PolynomialRing(QQ, 't'), GF(5).order(), Matrix(2, 2, 1).det(), EllipticCurve('11a1').conductor())",
    "Univariate Polynomial Ring in t over Rational Field 5 1 11"],
]));

test("a person's own `globals` or `_sage_lazy_` is not in the way of the first Sage cell", () => session([
  ["python", "globals = 10; _sage_lazy_ = 41; _sage_lazy = 42; x = 3", ""],
  ["sage", "print(globals, _sage_lazy_, _sage_lazy, x, QQ)", "10 41 42 3 Rational Field"],
]));
