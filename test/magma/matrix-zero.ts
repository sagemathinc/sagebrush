// Magma rows: IsZero and IsOne of vectors, sequences and matrices, and matrices over a finite field whose ring is
// read from their entries.  Every expected output is Magma 2.18-5's.
import { test, assert, WALL, CLI } from "./_shared";

const HEAD = `F<w> := GF(8); V := VectorSpace(Rationals(), 2);
A := Matrix(GF(5), 2, 3, [1..6]); B := A*Transpose(A); a := Matrix(1, 2, [GF(3)|1, 2]); d := Matrix(1, 2, [GF(3)|0, 2]);
`;
const same = (rows: [string, string][]) => {
  const { spawnSync } = require("node:child_process");
  const input = HEAD + rows.map(([s]) => `"@@"; ${s}\n`).join("");
  const r = spawnSync(process.execPath, [CLI, "--magma"], { input, encoding: "utf8", timeout: WALL(60000) });
  assert.equal(r.status, 0, r.stderr);
  // (an error by its message alone, without the line it points at)
  const out = (r.stdout as string).split("@@\n").slice(1).map((s) => s.replace(/\n*>> .*\n *\^\n/g, "").trim());
  assert.deepEqual(out.map((s, i) => [rows[i][0], s]), rows);
};

test("IsZero of a vector, a sequence and a matrix over a finite field", () => {
  same([
    ["IsZero(Vector([0, 0])); IsZero(Vector([0, 1/2])); IsZero(V!0); IsZero(V.1 - V.1); IsZero(V.1);", "true\nfalse\ntrue\ntrue\nfalse"],
    ["v := Matrix(Integers(), 2, 2, [1, 2, 3, 4])[1]; IsZero(v); IsZero(v - v); [x : x in [v, 0*v] | not IsZero(x)];", "false\ntrue\n[\n    (1 2)\n]"],
    ["IsZero(VectorSpace(GF(5), 2)!0); IsZero(A[1]); IsZero(A); IsZero(A - A); IsZero(Matrix(F, 1, 2, [0, w]));", "true\nfalse\nfalse\ntrue\nfalse"],
    ["IsZero([0, 0]); IsZero([0, 1]); IsZero([Integers()|]); IsZero([[0]]); IsZero([F!0]); IsZero([1..3]); IsZero([V!0]);", "true\nfalse\ntrue\ntrue\ntrue\nfalse\ntrue"],
    [`IsZero(["a"]);`, "Runtime error in 'IsZero': Operation not defined on elements of type MonStgElt."],
  ]);
});

test("IsZero and IsOne of a value they don't take are errors, not false", () => {
  same([
    ["IsZero({0});", "Runtime error in 'IsZero': Bad argument types\nArgument types given: SetEnum[RngIntElt]"],
    ["IsZero(V);", "Runtime error in 'IsZero': Bad argument types\nArgument types given: ModTupFld[FldRat]"],
    ["IsOne([1]);", "Runtime error in 'IsOne': Bad argument types\nArgument types given: SeqEnum[RngIntElt]"],
    ["IsOne(Vector([1, 0]));", "Runtime error in 'IsOne': Argument 1 is not square"],
    ["IsOne(Matrix(Rationals(), 2, 3, [0, 0, 0, 0, 0, 0]));", "Runtime error in 'IsOne': Argument 1 is not square"],
    ["IsOne(A);", "Runtime error in 'IsOne': Argument 1 is not square"],
    ["IsOne(Vector([1])); IsOne(Matrix(GF(5), 2, 2, [6, 0, 0, 1])); IsOne(Matrix(GF(5), 2, 2, [1, 1, 0, 1]));", "true\ntrue\nfalse"],
  ]);
});

test("Matrix takes the finite field of its entries as its ring", () => {
  same([
    ["M := Matrix(2, 2, [w, 1, 0, w^2]); M; Parent(M); Determinant(M); Eltseq(M);",
      "[  w   1]\n[  0 w^2]\nFull Matrix Algebra of degree 2 over GF(2^3)\nw^3\n[ w, 1, 0, w^2 ]"],
    ["M := Matrix([[w, 1], [0, w]]); M eq Matrix(F, 2, 2, [w, 1, 0, w]); M^2; M[1]; IsZero(M - M);", "true\n[w^2   0]\n[  0 w^2]\n(  w   1)\ntrue"],
    ["Matrix(2, 2, [<1, 1, w>, <2, 2, w^2>]); Matrix(2, 1, [1, GF(7)!3]);", "[  w   0]\n[  0 w^2]\n[1]\n[3]"],
    ["M := Matrix(2, 2, [GF(7)|1, 2, 3, 4]); M^-1; Rank(M); M[1]*M; Matrix(2, 2, [GF(7)|x^2 : x in [1..4]]);", "[5 1]\n[5 3]\n2\n(0 3)\n[1 4]\n[2 2]"],
  ]);
});

test("a product of matrices over a finite field not square is of a module of matrices", () => {
  same([
    ["Type(B); Parent(B); B; Type(B*B); Type(-B); Type(2*B); Type(B^2); Type(Transpose(B)); Type(B + B);",
      "ModMatFldElt\nFull KMatrixSpace of 2 by 2 matrices over GF(5)\n[4 2]\n[2 2]\nModMatFldElt\nModMatFldElt\nModMatFldElt\nModMatFldElt\nModMatFldElt\nModMatFldElt"],
    ["Type(B + Matrix(GF(5), 2, 2, [1, 0, 0, 1])); Type(Transpose(A)*A); C := B; C[1, 2] := 3; Type(C);", "AlgMatElt\nModMatFldElt\nModMatFldElt"],
    ["a*Transpose(d);", "[1]"],
  ]);
});

test("sets of matrices over a finite field", () => {
  same([
    ["{a, a}; #{a, d, a}; a in {a}; d in {a}; #({a} join {d}); {a, d} eq {d, a};", "{\n    [1 2]\n}\n2\ntrue\nfalse\n2\ntrue"],
    ["#{Matrix(1, 2, [x, y]) : x, y in GF(4)}; #{Matrix(2, 2, [w, 0, 0, 1]), Matrix(2, 2, [w, 0, 1, 1]), 1};", "16\n3"],
    ["a in {Transpose(a)};", "Runtime error in 'in': No valid universe containing all elements"],
  ]);
});
