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

test("a solve whose answer's exponent is past 2^53 returns it exactly", () => {
  // (the matrix core's exponents are i64s; read as doubles, 2^-(2^54 - 3) came back as 2^-(2^54 - 4):
  // the answer doubled.  mpmath 1.4.1's lu_solve gives [0, 2^-(2^54 - 3)])
  const src = "R = RealField(64); e = 2^53 - 1; f = -(2^53 - 2)\n" +
    "A = matrix(R, [[1, R(2)^e], [R(2)^e, R(2)^e]]); b = vector(R, [R(2)^f, R(2)^f])\n" +
    "x = A.solve_right(b); print(x[0] == 0, x[1] == R(2)^(-(2^54 - 3)), x[1] == R(2)^(-(2^54 - 4)))\n";
  assert.equal(cli(src), "True True False\n");
});

test("over RealField(p) and ComplexField(p), p > 53, eigenvalues have p bits, and numpy-only methods are refused, not computed in doubles", () => {
  const src = "R = RealField(200); A = matrix(R, 4, 4, [R(i + j + 1).sqrt() for i in range(4) for j in range(4)])\n" +
    "C = ComplexField(100); B = matrix(C, 2, 2, [1, C(0, 1), 2, 3])\n" +
    "for M in (A, B):\n for m in ('SVD', 'singular_values', 'QR', 'norm'):\n" +
    "  try:\n   getattr(M, m)(); print(m, 'computed')\n  except NotImplementedError:\n   print(m, 'refused')\n" +
    // (mpmath's eig at 400 bits gives the same numbers, rounded)
    "print(A.eigenvalues()[1], B.eigenvalues()[0])\n" +
    "print([max(abs(t) for t in (M*v - l*v)) < 2^(20 - M.base_ring().precision()) for M in (A, B) for l, vs, _ in M.eigenvectors_right() for v in vs])\n" +
    "print(A.is_symmetric(), matrix(R, [[1, R(2).sqrt()], [R(2).sqrt() + R(2)^-150, 1]]).is_symmetric())\n" +
    // (numpy(): an array of the field's own numbers, as Sage's, nothing rounded to 53 bits)
    "for M in (A, B): print(M.numpy().dtype, M.numpy().tolist() == [list(v) for v in M.rows()])\n" +
    // (53 bits stay on numpy, as before)
    "print(matrix(RDF, [[1, 2], [3, 4]]).det(), matrix(RR, 4, 4, [i + (i % 5 == 0) for i in range(16)]).det(), len(matrix(RDF, [[2, 1], [1, 2]]).eigenvalues()))\n";
  const lines = cli(src).trim().split("\n");
  assert.equal(lines.length, 14);
  for (const l of lines.slice(0, 8)) assert.match(l, / refused$/, l);
  assert.equal(lines[8], "-0.0066612201777993044087751988755349299505203539416490170514299 0.72798035048593103574757753826 - 0.78615137775742328606955858584*I");
  assert.equal(lines[9], "[True, True, True, True, True, True]");
  assert.equal(lines[10], "True False");
  assert.deepEqual(lines.slice(11, 13), ["object True", "object True"]);
  assert.equal(lines[13], "-2.0 -49.0000000000000 2");
});

test("solve_right and solve_left read a right-hand side boundedly and check the entries actually read", () => {
  // (the correctness review's CORR-476-1: a list subclass whose len() says 2 but which
  // iterates ten entries, or one, was solved with the extra entries dropped
  // or the missing equation ignored; Sage refuses any list with TypeError,
  // so does sagebrush over RealField(p), unless solve_left finds the wrong length first; over the other fields it refuses these with the ValueError of a wrong-sized vector)
  const src = "class L(list):\n def __init__(self, n): list.__init__(self, [1, 2]); self.n = n\n def __iter__(self): return iter(range(self.n))\n" +
    "for F in (RealField(100), GF(7), QQbar):\n A = identity_matrix(F, 2)\n" +
    " for n in (10, 1, 3, 2):\n  for how in ('right', 'left'):\n" +
    "   try: print(F, n, how, list(getattr(A, 'solve_' + how)(L(n))))\n" +
    "   except ValueError as e: print(F, n, how, 'ValueError:', e)\n   except TypeError: print(F, n, how, 'TypeError')\n";
  const lines = cli(src).trim().split("\n");
  assert.equal(lines.length, 24);
  for (const l of lines) {
    if (/^Real/.test(l)) assert.match(l, / 2 .* TypeError$| right TypeError$| left ValueError: number of columns/, l);
    else if (/ 2 (right|left) /.test(l)) assert.match(l, / \[0, 1\]$|\[0\.0+, 1\.0+\]$/, l);
    else assert.match(l, /ValueError: number of (rows|columns) of self must equal degree of right-hand side$/, l);
  }
});
