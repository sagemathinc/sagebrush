// Magma rows: IsZero and IsOne of vectors, sequences and matrices, and matrices over two finite fields in one
// another's sequences.  Every expected output is Magma 2.18-5's.
import { test, assert, WALL, CLI } from "./_shared";

const HEAD = `F<w> := GF(8); V := VectorSpace(Rationals(), 2);
A := Matrix(GF(5), 2, 3, [1..6]);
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
    ["P<x> := PolynomialRing(GF(5)); IsZero([x]); IsZero([x - x]); IsZero([[F!0], [F!0]]); IsZero([A]); IsZero([A - A]);", "false\ntrue\ntrue\nfalse\ntrue"],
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

test("a matrix is in a sequence over another field when its entries go into that field", () => {
  const M = (F: string, a = "1") => `Matrix(${F}, 2, 2, [${a}, 2, 0, 1])`;
  same([
    [`X := ${M("GF(3)")}; D := ${M("GF(9)")}; X in [D]; X notin [D]; D in [X]; X in [X];`, "true\nfalse\ntrue\ntrue"],
    [`E := ${M("GF(9)", "GF(9).1")}; E in [X]; E notin [X]; X in [E]; E in [D, E];`, "false\ntrue\nfalse\ntrue"],
    [`${M("GF(27)")} in [D]; ${M("GF(27)")} in [X];`, "false\ntrue"],
    [`X in [${M("GF(5)")}];`, "Runtime error in 'in': No valid universe containing all elements"],
    ["X := Matrix(2, 2, [GF(3)|1, 2, 0, 1]); D := Matrix(2, 2, [GF(9)|1, 2, 0, 1]); X in [D]; X notin [D]; X eq D; X in {D};", "true\nfalse\ntrue\ntrue"],
    ["B := Matrix(2, 3, [GF(5)|1, 2, 3, 4, 5, 6]); B*Transpose(B); #{Matrix(1, 1, [GF(9)|1])};", "[4 2]\n[2 2]\n1"],
  ]);
});

test("a matrix over another ring is in a collection by the values of its entries (Magma 2.18)", () => {
  const no = (op = "in") => `Runtime error in '${op}': No valid universe containing all elements`;
  const M = (F: string, m: number, n: number, a: string) => `Matrix(${F}, ${m}, ${n}, [${a}])`;
  const Z = "Integers()", Q = "Rationals()";
  same([
    // not square: what doesn't go over is an error
    [`${M(Z, 1, 2, "7, -1")} in [${M("GF(9)", 1, 2, "1, 2")}]; ${M(Z, 1, 2, "2, 0")} in [${M("GF(3)", 1, 2, "1, 0")}, ${M("GF(3)", 1, 2, "2, 0")}];`, "true\ntrue"],
    [`${M(Q, 1, 2, "1/2, 0")} in [${M("GF(9)", 1, 2, "2, 0")}]; ${M(Q, 1, 2, "1/2, 0")} in [${M("GF(9)", 1, 2, "GF(9).1, 0")}];`, "true\nfalse"],
    [`${M(Q, 1, 2, "1/3, 0")} notin [${M("GF(3)", 1, 2, "1, 0")}];`, no("notin")],
    [`${M(Z, 2, 1, "7, -1")} in [${M("GF(9)", 1, 2, "1, 2")}];`, no()],
    [`${M("GF(3)", 1, 2, "2, 0")} in [${M(Z, 1, 2, "2, 0")}]; ${M("GF(3)", 1, 2, "2, 0")} in [${M(Z, 1, 2, "-1, 0")}]; ${M("GF(9)", 1, 2, "2, 0")} in [${M(Z, 1, 2, "2, 0")}];`, "true\nfalse\ntrue"],
    [`${M("GF(9)", 1, 2, "GF(9).1, 0")} in [${M(Z, 1, 2, "1, 0")}];`, no()],
    [`${M("GF(9)", 1, 2, "2, 0")} in [${M(Q, 1, 2, "2, 0")}];`, no()],
    [`${M(Q, 2, 3, "1/2, 0, 0, 0, 0, 0")} in {${M(Z, 2, 3, "2, 0, 0, 0, 0, 0")}};`, no()],
    [`${M(Q, 2, 3, "4/2, 0, 0, 0, 0, 0")} in {${M(Z, 2, 3, "2, 0, 0, 0, 0, 0")}};`, "true"],
    [`${M("GF(3)", 2, 3, "1, 0, 0, 1, 1, 1")} in [${M("GF(5)", 2, 3, "1, 0, 0, 1, 1, 1")}];`, no()],
    [`${M("GF(3)", 2, 3, "1, 0, 0, 1, 1, 1")} in [${M("GF(9)", 2, 3, "1, 0, 0, 1, 1, 1")}]; ${M("GF(27)", 1, 2, "1, 2")} in [${M("GF(9)", 1, 2, "1, 2")}];`, "true\nfalse"],
    [`${M(Z, 1, 2, "1, 0")} in [${M(Q, 1, 2, "1, 0")}]; ${M(Z, 1, 2, "1, 0")} in [${M(Q, 1, 2, "1/2, 0")}]; ${M(Z, 2, 2, "1, 0, 0, 1")} in {${M(Q, 2, 2, "1, 0, 0, 1")}};`, "true\nfalse\ntrue"],
    // square: false, but for a denominator that p divides
    [`${M("GF(9)", 2, 2, "GF(9).1, 0, 0, 0")} in [${M(Z, 2, 2, "1, 0, 0, 1")}]; ${M("GF(9)", 2, 2, "2, 0, 0, 0")} in {${M(Z, 2, 2, "2, 0, 0, 0")}};`, "false\ntrue"],
    [`${M(Q, 2, 2, "1/2, 0, 0, 0")} in {${M("GF(3)", 2, 2, "2, 0, 0, 0")}}; ${M(Q, 2, 2, "1/2, 0, 0, 0")} in {${M(Z, 2, 2, "2, 0, 0, 0")}};`, "true\nfalse"],
    [`${M(Q, 2, 2, "1/3, 0, 0, 0")} in {${M("GF(3)", 2, 2, "2, 0, 0, 0")}};`, no()],
    // 0 is the zero matrix of any shape, another number is in no collection of matrices that aren't square
    [`0 in [${M("GF(3)", 1, 2, "0, 0")}]; 0 in {${M(Z, 1, 2, "0, 1")}}; 0 notin [${M(Q, 1, 2, "0, 1")}, ${M(Q, 1, 2, "0, 0")}];`, "true\nfalse\nfalse"],
    [`1 in [${M(Z, 1, 2, "0, 0")}];`, no()],
    [`Rationals()!0 in [${M(Z, 1, 2, "0, 0")}];`, no()],
    [`X := ${M(Z, 1, 2, "0, 0")}; 0 in [Parent(X) | X]; 0 in [Parent(X) | ]; X in [X];`, "true\nfalse\ntrue"],
    [`1 in [Parent(X) | X];`, no()],
    // a set that grew
    [`A := ${M("GF(3)", 1, 1, "1")}; T := {}; Include(~T, A); Include(~T, ${M("GF(3)", 1, 1, "2")}); A in T; ${M("GF(3)", 1, 1, "0")} in T;`, "true\nfalse"],
    [`A := ${M(Z, 1, 2, "1, 0")}; T := {}; Include(~T, A); Include(~T, ${M(Z, 1, 2, "2, 0")}); A in T; ${M("GF(3)", 1, 2, "5, 0")} in T; ${M(Q, 1, 2, "3, 0")} in T;`, "true\ntrue\nfalse"],
    // a field in a larger one, up and down; neither in the other
    [`${M("GF(4)", 1, 2, "1, 0")} in [${M("GF(16)", 1, 2, "0, 0")}]; ${M("GF(4)", 1, 2, "1, 0")} in [${M("GF(16)", 1, 2, "1, 0")}]; ${M("GF(4)", 1, 1, "1")} in [${M("GF(16)", 1, 1, "1")}];`, "false\ntrue\ntrue"],
    [`K := GF(16); k := GF(4); ${M("k", 1, 2, "k.1, 0")} in [${M("K", 1, 2, "K!k.1, 0")}]; ${M("K", 1, 2, "K!k.1, 0")} in [${M("k", 1, 2, "k.1, 0")}]; ${M("K", 1, 2, "K.1, 0")} in [${M("k", 1, 2, "k.1, 0")}];`, "true\ntrue\nfalse"],
    [`${M("GF(8)", 1, 2, "1, 0")} in [${M("GF(16)", 1, 2, "1, 0")}]; ${M("GF(8)", 1, 2, "1, 0")} in [${M("GF(4)", 1, 2, "1, 0")}];`, "false\nfalse"],
  ]);
});

test("matrices of one shape over two rings, not square, are in no collection", () => {
  const seq = "Runtime error in [ ... ]: No valid universe containing all elements";
  same(([["[X, Y]", seq], ["[Y, X]", seq], ["{X, Y}", "Runtime error in { ... }: Cannot coerce argument 2 into the universe"],
    ["{@ X, Y @}", "Runtime error in {@ ... @}: Cannot coerce argument 2 into the universe"]] as [string, string][]).map(([c, out]) => [
    `X := Matrix(Integers(), 1, 2, [0, 0]); Y := Matrix(Rationals(), 1, 2, [1/2, 0]); S := ${c};`, out]));
});
