// Magma rows: matrices over the integers or the rationals times scalars of another ring, and the order of Minors.
// Every expected output is Magma 2.18-5's.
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
J := Matrix(Z, 2, 1, [1, 2])*Matrix(Z, 1, 2, [1, 2]);
`;

test("an integer matrix or vector times a residue or an integral scalar stays over the integers", () => {
  same([
    ["A*r; r*A; Parent(A*r);", "[ 5 10]\n[15 20]\n[ 5 10]\n[15 20]\nFull Matrix Algebra of degree 2 over Integer Ring"],
    ["A*(GF(7)!3);", "[ 3  6]\n[ 9 12]"],
    ["r*Vector(Z, [1, 2]); Vector(Z, [1, 2])*(P!3);", "( 5 10)\n(3 6)"],
    ["BaseRing((4/2)*A); BaseRing((R!3)*A); BaseRing((1/2)*A);", "Integer Ring\nInteger Ring\nRational Field"],
    ["(P!3)*B; (P!3)*Matrix(Z, 1, 2, [1, 2]);", "[  3 3/2]\n[  0   9]\n[3 6]"],
    ["X := A; X *:= 4/2; BaseRing(X); X := Vector(Z, [1, 2]); X *:= 4/2; X;", "Rational Field\n(2 4)"],
    ["J *:= 4/2; J; Type(J); J *:= r; J; T := J*(P!2); Type(T);", "[2 4]\n[4 8]\nModMatRngElt\n[10 20]\n[20 40]\nModMatRngElt"],
  ]);
  const bad = ["B*r", "r*Vector(Q, [1, 2])", "(1/2)*Matrix(Z, 1, 2, [1, 2])", "Vector(Z, [1, 2])*(1/2)", "x*Matrix(Z, 1, 2, [1, 2])", "J*(1/2)", "J*(R!(1/2))"];
  assert.equal(runMagma(HEAD + bad.map((s) => s + ";\n").join("")).split("Arguments are not compatible\n").length - 1, bad.length);
});

test("a matrix with polynomial entries times a rational", () => {
  const M = "[1/2*y     0]\n[    0 1/2*y]";
  same([
    ["M := y*IdentityMatrix(Q, 2); M*(1/2); (1/2)*M; M *:= 1/2; M;", [M, M, M].join("\n")],
    ["K := x*IdentityMatrix(Z, 2); K*2; K*(4/2); K*(P!3);", ["[2*x   0]\n[  0 2*x]", "[2*x   0]\n[  0 2*x]", "[3*x   0]\n[  0 3*x]"].join("\n")],
  ]);
});

test("Minors gives the last columns first, and for the same columns the last rows first", () => {
  same([
    ["Minors(Matrix(Z, 3, 3, [6, 5, -4, 0, 5, 0, 1, 6, -4]), 2);", "[ -20, 4, 20, 0, -20, 0, -5, 31, 30 ]"],
    ["Minors(Matrix(Q, 2, 3, [1, 1/2, 3, 4, 5, 6]), 1);", "[ 6, 3, 5, 1/2, 4, 1 ]"],
    ["Minors(Matrix(GF(7), 2, 3, [1, 2, 3, 4, 5, 6]), 2);", "[ 4, 1, 4 ]"],
  ]);
});
