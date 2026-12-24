// Magma rows: matrices times scalars of another ring, and matrices over polynomials over the integers or the
// rationals.  Every expected output is Magma 2.18-5's, unless a line says otherwise.
import { test, assert, WALL, CLI } from "./_shared";

const runMagma = (src: string) => {
  const { spawnSync } = require("node:child_process");
  const r = spawnSync(process.execPath, [CLI, "--magma"], { input: src, encoding: "utf8", timeout: WALL(60000) });
  assert.equal(r.status, 0, r.stderr);
  return r.stdout as string;
};
const same = (rows: [string, string][]) => {
  const out = runMagma(HEAD + rows.map(([s]) => `"@@"; ${s}\n`).join("")).split("@@\n").slice(1).map((s) => s.trimEnd());
  assert.deepEqual(out.map((s, i) => [rows[i][0], s]), rows);
};
const HEAD = `Z := Integers(); Q := Rationals(); P<x> := PolynomialRing(Z); R<y> := PolynomialRing(Q);
A := Matrix(Z, 2, 2, [1, 2, 3, 4]); B := Matrix(Q, 2, 2, [1, 1/2, 0, 3]); r := Integers(6)!5;
`;
const ZX = "Full Matrix Algebra of degree 2 over Univariate Polynomial Ring in x over \nInteger Ring";
const QY = "Full Matrix Algebra of degree 2 over Univariate Polynomial Ring in y over \nRational Field";

test("an integer matrix or vector times a residue or an integral scalar stays over the integers", () => {
  same([
    ["A*r; r*A; Parent(A*r);", "[ 5 10]\n[15 20]\n[ 5 10]\n[15 20]\nFull Matrix Algebra of degree 2 over Integer Ring"],
    ["A*(GF(7)!3);", "[ 3  6]\n[ 9 12]"],
    ["r*Vector(Z, [1, 2]); Vector(Z, [1, 2])*(P!3);", "( 5 10)\n(3 6)"],
    ["BaseRing((4/2)*A); BaseRing((R!3)*A); BaseRing((1/2)*A);", "Integer Ring\nInteger Ring\nRational Field"],
    ["(P!3)*B; (P!3)*Matrix(Z, 1, 2, [1, 2]);", "[  3 3/2]\n[  0   9]\n[3 6]"],
    ["X := A; X *:= 4/2; BaseRing(X); X := Vector(Z, [1, 2]); X *:= 4/2; X;", "Rational Field\n(2 4)"],
  ]);
  const bad = ["B*r", "x*B", "(1/2)*(x*A)", "x*Matrix(Z, 1, 2, [1, 2])", "r*Vector(Q, [1, 2])", "x*A + B", "x*A eq B"];
  assert.equal(runMagma(HEAD + bad.map((s) => s + ";\n").join("")).split("Arguments are not compatible\n").length - 1, bad.length);
});

test("a polynomial times a matrix is a matrix over the polynomial ring", () => {
  same([
    ["M := x*A; BaseRing(M); Parent(M); M;", `Univariate Polynomial Ring in x over Integer Ring\n${ZX}\n[  x 2*x]\n[3*x 4*x]`],
    ["Parent(y*B); Parent(x*A + y*B);", `${QY}\n${QY}`],
    ["Parent(y*A) eq Parent(y*B); A in Parent(x*A); x*A in Parent(x*A);", "true\ntrue\ntrue"],
    ["M := x*A; M[1]; M[1][2]; Parent(M[1, 2]); Parent(M[1]);",
      "(  x 2*x)\n2*x\nUnivariate Polynomial Ring in x over Integer Ring\nFull RSpace of degree 2 over Univariate Polynomial Ring in x over Integer Ring"],
    ["M := x*A; M*x; M^2; M^0; M eq A; IsZero(M); IsOne(M^0); M^0 eq 1;",
      "[  x^2 2*x^2]\n[3*x^2 4*x^2]\n[ 7*x^2 10*x^2]\n[15*x^2 22*x^2]\n[1 0]\n[0 1]\nfalse\nfalse\ntrue\ntrue"],
    ["M := x*A; M[1, 2] := x + 5; M; Parent(M)!x; Parent(M)!A;", "[    x x + 5]\n[  3*x   4*x]\n[x 0]\n[0 x]\n[1 2]\n[3 4]"],
    ["[A, x*A]; #{x*A, x*A}; x*A in [A, x*A];", "[\n    [1 2]\n    [3 4],\n\n    [  x 2*x]\n    [3*x 4*x]\n]\n1\ntrue"],
  ]);
});

test("determinant, rank, adjoint, minors and inverse of a matrix over polynomials", () => {
  same([
    ["C := x*IdentityMatrix(Z, 2) - A; Determinant(C); Evaluate(Determinant(C), A); Factorization(Determinant(C));",
      "x^2 - 5*x - 2\n[0 0]\n[0 0]\n[\n    <x^2 - 5*x - 2, 1>\n]"],
    ["D := x*IdentityMatrix(Z, 3) - Matrix(Z, 3, 3, [1, 2, 3, 4, 5, 6, 7, 8, 10]); Determinant(D); Rank(D);", "x^3 - 16*x^2 - 12*x + 3\n3"],
    ["E := x*Matrix(Z, 3, 3, [1, 2, 3, 2, 4, 6, 1, 1, 1]); Rank(E); Determinant(E); Rank(0*E);", "2\n0\n0"],
    ["Adjoint(x*A); Minors(x*A, 1);", "[ 4*x -2*x]\n[-3*x    x]\n[\n    4*x,\n    2*x,\n    3*x,\n    x\n]"],
    ["U := IdentityMatrix(Z, 2) + x*Matrix(Z, 2, 2, [0, 1, 0, 0]); U^-1; U^-2*U^2; IsUnit(U); IsUnit(x*A);",
      "[ 1 -x]\n[ 0  1]\n[1 0]\n[0 1]\ntrue\nfalse"],
    ["ElementaryDivisors((2*y + 1)*(y*IdentityMatrix(Q, 2) - B));", "[\n    y + 1/2,\n    y^3 - 7/2*y^2 + y + 3/2\n]"],
  ]);
  const out = runMagma(HEAD + "(x*A)^-1;\nSmithForm(y*B);\nHermiteForm(y*B);\nEchelonForm(y*B);\n");
  assert.match(out, /Runtime error in '\^': Argument 1 is not invertible/);
  // (Magma has these over Q[y]: refused in words, never a Python error)
  for (const s of ["SmithForm", "HermiteForm", "EchelonForm"]) assert.match(out, new RegExp(`'${s}': ${s} of a matrix over a polynomial ring\\s+is\\s+not`));
});

test("Minors gives the last columns first, and for the same columns the last rows first", () => {
  same([
    ["Minors(Matrix(Z, 3, 3, [6, 5, -4, 0, 5, 0, 1, 6, -4]), 2);", "[ -20, 4, 20, 0, -20, 0, -5, 31, 30 ]"],
    ["Minors(Matrix(Q, 2, 3, [1, 1/2, 3, 4, 5, 6]), 1);", "[ 6, 3, 5, 1/2, 4, 1 ]"],
    ["Minors(Matrix(GF(7), 2, 3, [1, 2, 3, 4, 5, 6]), 2);", "[ 4, 1, 4 ]"],
  ]);
});
