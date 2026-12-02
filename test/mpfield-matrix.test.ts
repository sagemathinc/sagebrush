import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";

// Matrices over RealField(p) and ComplexField(p) with p > 53: their linear
// algebra is done in the field's own precision.  numpy's doubles, padded to
// p bits, were a plausible wrong answer (a 4 x 4 determinant over
// RealField(200) was 5.6193318035993469194977478764485567808151245117187500000000).

const cli = (src: string) => execFileSync(process.execPath, [__dirname + "/../src/cli.js", "--sage", "-c", src], { encoding: "utf8", timeout: 120000 });

test("determinants and solutions over RealField(p) have the field's precision, not a double's", () => {
  // (the 4 x 4 Hilbert matrix: exact values from QQ; numpy's doubles padded
  // to p bits are off by about 2^-43 relative here, the field's own
  // elimination by about 2^(8 - p): checked against 2^(20 - p))
  const src = "for p in (100, 200):\n R = RealField(p)\n rows = [1 / (i + j + 1) for i in range(4) for j in range(4)]\n" +
    " N = matrix(R, 4, 4, [R(x) for x in rows]); E = matrix(QQ, 4, 4, rows)\n d = N.det(); x = E.det()\n" +
    " s = N.solve_right(vector(R, [1, 2, 3, 4])); t = E.solve_right(vector(QQ, [1, 2, 3, 4]))\n" +
    " print(p, abs((d - x) / x) < 2^(20 - p), max(abs((s[i] - t[i]) / t[i]) for i in range(4)) < 2^(20 - p))\n";
  assert.equal(cli(src), "100 True True\n200 True True\n");
});

test("numpy-only methods over RealField(p) and ComplexField(p), p > 53, are refused, not computed in doubles", () => {
  const src = "R = RealField(200); A = matrix(R, 4, 4, [R(i + j + 1).sqrt() for i in range(4) for j in range(4)])\n" +
    "C = ComplexField(100); B = matrix(C, 2, 2, [1, C(0, 1), 2, 3])\n" +
    "for M in (A, B):\n for m in ('eigenvectors_right', 'eigenmatrix_right', 'SVD', 'QR', 'numpy'):\n" +
    "  try:\n   getattr(M, m)(); print(m, 'computed')\n  except NotImplementedError:\n   print(m, 'refused')\n" +
    // (norm is Sage's generic one, in RDF whatever the field's precision, as Sage computes it)
    "print(A.norm().parent(), A.norm('frob') == RDF(sum(x^2 for x in A.list()).sqrt()), B.norm(1), B.norm(-1))\n" +
    // (eigenvalues and singular values as Sage's generic ones, at 64 bits, from the exact characteristic polynomial)
    "print(B.eigenvalues(), B.singular_values()[0].parent())\n" +
    "print(A.is_symmetric(), matrix(R, [[1, R(2).sqrt()], [R(2).sqrt() + R(2)^-150, 1]]).is_symmetric())\n" +
    // (53 bits stay on numpy, as before)
    "print(matrix(RDF, [[1, 2], [3, 4]]).det(), matrix(RR, 4, 4, [i + (i % 5 == 0) for i in range(16)]).det(), len(matrix(RDF, [[2, 1], [1, 2]]).eigenvalues()))\n";
  const lines = cli(src).trim().split("\n");
  assert.equal(lines.length, 14);
  for (const l of lines.slice(0, 10)) assert.match(l, / refused$/, l);
  assert.equal(lines[10], "Real Double Field True 4.0 None");
  assert.equal(lines[11], "[0.727980350485931036 - 0.786151377757423286*I, 3.27201964951406896 + 0.786151377757423286*I] Real Field with 64 bits of precision");
  assert.equal(lines[12], "True False");
  assert.equal(lines[13], "-2.0 -49.0000000000000 2");
});

test("solve_right and solve_left read a right-hand side boundedly and check the entries actually read", () => {
  // (astra's CORR-476-1: a list subclass whose len() says 2 but which
  // iterates ten entries, or one, was solved with the extra entries dropped
  // or the missing equation ignored; Sage refuses any list over a numerical
  // field, as here: TypeError on the right, AttributeError on the left;
  // over GF(7) and QQbar sagebrush refuses these with the ValueError of a
  // wrong-sized vector)
  const src = "class L(list):\n def __init__(self, n): list.__init__(self, [1, 2]); self.n = n\n def __iter__(self): return iter(range(self.n))\n" +
    "for F in (RealField(100), GF(7), QQbar):\n A = identity_matrix(F, 2)\n" +
    " for n in (10, 1, 3, 2):\n  for how in ('right', 'left'):\n" +
    "   try: print(F, n, how, list(getattr(A, 'solve_' + how)(L(n))))\n" +
    "   except (ValueError, TypeError, AttributeError) as e: print(F, n, how, type(e).__name__ + ':', e)\n";
  const lines = cli(src).trim().split("\n");
  assert.equal(lines.length, 24);
  for (const l of lines) {
    if (l.startsWith("Real Field")) assert.match(l, / right TypeError: the second argument must be a vector or a matrix$| left AttributeError: 'L' object has no attribute 'transpose'$/, l);
    else if (/ 2 (right|left) /.test(l)) assert.match(l, / \[0, 1\]$|\[0\.0+, 1\.0+\]$/, l);
    else assert.match(l, /ValueError: number of (rows|columns) of self must equal degree of right-hand side$/, l);
  }
});
