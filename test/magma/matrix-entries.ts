// Magma rows: Matrix without a ring, or with the number of columns alone; matrices over two finite fields.  Every expected output is Magma 2.18-5's.
import { test, assert, WALL, CLI } from "./_shared";

const HEAD = "K<z> := GF(8); F<w> := GF(9); L := GF(4); M := GF(16);\nX := Matrix(L, 1, 2, [L.1, 1]); XX := Matrix(M, 1, 2, [M!L.1, 1]); Y := Matrix(L, 1, 2, [1, 1]); D := Matrix(M, 1, 2, [1, 1]);\nE := Matrix(GF(2), 1, 2, [1, 1]); H := Matrix(K, 1, 2, [1, 1]); W := Matrix(M, 1, 2, [M.1, 1]);\nS := Matrix(L, 2, 2, [L.1, 1, 0, 1]); B := Matrix(M, 2, 2, [1, 0, 1, 1]); B2 := Matrix(GF(2), 2, 2, [1, 0, 1, 1]);\nC := Matrix(GF(5), 2, 3, [1, 2, 3, 4, 0, 1]); P := C*Transpose(C); Q := Matrix(GF(5), 2, 2, [4, 2, 2, 2]);\n";
const same = (rows: [string, string][]) => {
  const { spawnSync } = require("node:child_process");
  const input = HEAD + rows.map(([s]) => `"@@"; ${s}\n`).join("");
  const r = spawnSync(process.execPath, [CLI, "--magma"], { input, encoding: "utf8", timeout: WALL(60000) });
  assert.equal(r.status, 0, r.stderr);
  // (an error by its message alone, without the line it points at)
  const out = (r.stdout as string).split("@@\n").slice(1).map((s) => s.replace(/\n*>> .*\n *\^\n/g, "").trim());
  assert.deepEqual(out.map((s, i) => [rows[i][0], s]), rows);
};

test("Matrix without a ring takes the finite field of its entries", () => {
  same([
    ["Matrix([[z, 1]]); Matrix([[1, z]]); Matrix([[w, 1]]); Matrix([[w^2, 1]]);", "[  z   1]\n[  1   z]\n[  w   1]\n[w^2   1]"],
    ["A := Matrix([[z, 1], [1, z]]); Determinant(A); Trace(A); A^2; A^-1; A*A eq A^2; Transpose(A); A[1]; A[1, 1];", "z^6\n0\n[z^6   0]\n[  0 z^6]\n[z^2   z]\n[  z z^2]\ntrue\n[  z   1]\n[  1   z]\n(  z   1)\nz"],
    ["A := Matrix([[z, 1], [1, z]]); Rank(A); Nrows(A); CoefficientRing(A); A eq Matrix(K, 2, 2, [z, 1, 1, z]);", "2\n2\nFinite field of size 2^3\ntrue"],
    ["A := Matrix([[w, 1], [1, w]]); Determinant(A); Parent(A); A eq Matrix(F, 2, 2, [w, 1, 1, w]);", "w\nFull Matrix Algebra of degree 2 over GF(3^2)\ntrue"],
    ["Matrix([[1, 2], [z, 1]]); Matrix([[GF(3)!1, 1], [1, w]]); Matrix([[GF(5)!2, 1]]);", "[  1   0]\n[  z   1]\n[  1   1]\n[  1   w]\n[2 1]"],
    ["Matrix([[z, z], [1, GF(4).1]]); Matrix(1, 2, [GF(4).1, z]);", "[ $.1^9  $.1^9]\n[     1 $.1^21]\n[$.1^21  $.1^9]"],
    ["Matrix(1, 2, [w, 1]); Matrix(2, 2, [1, w, 0, 1]); Matrix(2, 2, [[z, 1], [1, z]]); Matrix(2, 2, [<1, 1, z>, <2, 2, 1>]);", "[  w   1]\n[  1   w]\n[  0   1]\n[  z   1]\n[  1   z]\n[  z   0]\n[  0   1]"],
    ["Matrix([[K | 1, 0]]); Matrix([[GF(2) | 1, 0]]);", "[  1   0]\n[1 0]"],
    ["Matrix([[z, 1/2]]);", "Runtime error in [ ... ]: No valid universe containing all elements"],
    ["Matrix([[z, 1], [z]]);", "Runtime error in 'Matrix': Element 2 of sequence does not have length 2"],
    ["Matrix([[z, w]]);", "Runtime error in [ ... ]: No valid universe containing all elements"],
    ["Matrix([z, 1]);", "Runtime error in 'Matrix': Bad argument types\nArgument types given: SeqEnum[FldFinElt]"],
    ["Matrix(1, 2, [1, 2, z]);", "Runtime error in 'Matrix': Sequence should have length 2"],
    ["Matrix([[1, 2], [3, 4]]); Matrix([[1/2, 1]]);", "[1 2]\n[3 4]\n[1/2   1]"],
  ]);
});

test("Matrix(n, Q) and Matrix(R, n, Q): the number of columns alone", () => {
  same([
    ["Matrix(2, [z, 1, 1, z]); Matrix(1, [z]); Matrix(K, 2, [1, 2, 3, 4]);", "[  z   1]\n[  1   z]\n[  z]\n[  1   0]\n[  1   0]"],
    ["Matrix(2, [1, 2, 3, 4]); Matrix(2, [1/2, 2]); Matrix(2, [1..4]); Matrix(Integers(), 2, [1, 2, 3, 4]);", "[1 2]\n[3 4]\n[1/2   2]\n[1 2]\n[3 4]\n[1 2]\n[3 4]"],
    ["Matrix(2, [z, 1, 1]);", "Runtime error in 'Matrix': Sequence length (3) is not a multiple of 2"],
    ["Matrix(K, 2, [1, 2, 3]);", "Runtime error in 'Matrix': Sequence length (3) is not a multiple of 2"],
    ["Matrix(3, [1, 2, 3, 4]);", "Runtime error in 'Matrix': Sequence length (4) is not a multiple of 3"],
    ["Matrix(0, [1, 2]);", "Runtime error in 'Matrix': Sequence should have length 0"],
    ["Matrix(-2, [z, 1]);", "Runtime error in 'Matrix': Argument 1 (-2) should be >= 0"],
    ["Matrix(2, []);", "Runtime error in 'Matrix': Illegal null sequence"],
    ["Matrix(2, [[1, 2], [3, 4]]);", "Runtime error in 'Matrix': Bad argument types\nArgument types given: RngIntElt, SeqEnum[SeqEnum[RngIntElt]]"],
  ]);
});

test("matrices over two finite fields: equality, arithmetic and collections, in the field that holds both", () => {
  same([
    ["X eq XX; XX eq X; Y eq D; Y eq H; X eq Y; X + D; D - X; Parent(X + D);", "true\ntrue\ntrue\ntrue\nfalse\n[M.1^10      0]\n[M.1^10      0]\nFull KMatrixSpace of 1 by 2 matrices over GF(2^4)"],
    ["S*B; S*B2; B2*S; S + B2; S eq B2; Type(S*B);", "[M.1^10      1]\n[     1      1]\n[L.1^2     1]\n[    1     1]\n[  L.1     1]\n[  L.1     0]\n[L.1^2     1]\n[    1     0]\nfalse\nAlgMatElt"],
    ["X*Transpose(D);", "Runtime error in '*': Arguments 1 and 2 have incompatible coefficient rings"],
    ["X in {XX}; XX in {X}; X in {D}; D in {Y}; Y in {H}; W in {X}; Matrix(1, 2, [1, 1]) in {Y}; X in [Y, X]; D in [Y];", "true\ntrue\nfalse\ntrue\nfalse\nfalse\ntrue\ntrue\ntrue"],
    ["Matrix(F, 1, 2, [1, 1]) in {X};", "Runtime error in 'in': No valid universe containing all elements"],
    ["Matrix(L, 1, 3, [1, 1, 1]) in {X};", "Runtime error in 'in': No valid universe containing all elements"],
    ["1 in {X};", "Runtime error in 'in': No valid universe containing all elements"],
    ["{Y, D}; {Y, H}; {X} join {XX}; {X} eq {XX}; {Y} subset {E}; {X} diff {XX}; #{X, Y, XX}; {@ X, Y @}; [X] cat [Y];", "{\n    [     1      1]\n}\n{\n    [     1      1]\n}\n{\n    [ M.1^5      1]\n}\ntrue\ntrue\n{}\n2\n{@\n    [  L.1     1],\n\n    [    1     1]\n@}\n[\n    [  L.1     1],\n\n    [    1     1]\n]"],
    ["Append([Y], D); Index([Y, X], D); Include({Y}, D); [D, X];", "[\n    [    1     1],\n\n    [    1     1]\n]\n1\n{\n    [    1     1]\n}\n[\n    [     1      1],\n\n    [ M.1^5      1]\n]"],
    ["Append([Y], W);", "Runtime error in 'Append': Cannot coerce element into the universe"],
    ["#{S, 1}; #{B2, L.1}; {[X]} eq {[X]}; #{ m*L.1^i : m in {X}, i in [0..5] };", "2\n2\ntrue\n3"],
  ]);
});

test("a square product of matrices that are not square stays in their module", () => {
  same([
    ["P; Type(P); Parent(P); P eq Q; P + Q; Type(P + Q); Type(P - P); Type(-P); Type(2*P); Type(P*Q); Type(P^2); Type(P^-1); Type(P/2); Type(Transpose(P)); Transpose(C)*C;", "[4 2]\n[2 2]\nModMatFldElt\nFull KMatrixSpace of 2 by 2 matrices over GF(5)\ntrue\n[3 4]\n[4 4]\nAlgMatElt\nModMatFldElt\nModMatFldElt\nModMatFldElt\nModMatFldElt\nModMatFldElt\nModMatFldElt\nModMatFldElt\nModMatFldElt\n[2 2 2]\n[2 4 1]\n[2 1 0]"],
    ["P + 1;", "Runtime error in '+': Bad argument types\nArgument types given: ModMatFldElt[FldFin], RngIntElt"],
    ["P eq 1;", "Runtime error in 'eq': Bad argument types\nArgument types given: ModMatFldElt[FldFin], RngIntElt"],
    ["Determinant(P); Rank(P); Trace(P); P^-1; P^2; IsSymmetric(P); P*C; P[1]; P[1, 1]; Eltseq(P); BaseRing(P);", "4\n2\n1\n[3 2]\n[2 1]\n[0 2]\n[2 3]\ntrue\n[2 3 4]\n[0 4 3]\n(4 2)\n4\n[ 4, 2, 2, 2 ]\nFinite field of size 5"],
    ["P in {Q}; Q in [P]; #{P, Q}; #{P, Q, 1};", "true\ntrue\n1\n2"],
    ["{P, 1};", "Runtime error in { ... }: Cannot coerce argument 2 into the universe"],
    ["0 in {P}; 0 in [P, 0*P]; 0 in {0*P};", "false\ntrue\ntrue"],
    ["1 in {P};", "Runtime error in 'in': No valid universe containing all elements"],
    ["Evaluate(PolynomialRing(GF(5)).1, P);", "Runtime error in 'Evaluate': Bad argument types\nArgument types given: RngUPolElt[FldFin], ModMatFldElt[FldFin]"],
    ["Parent(P)!1;", "Runtime error in '!': Illegal coercion\nLHS: ModMatFld\nRHS: RngIntElt"],
    ["Parent(P) eq Parent(Q);", "Runtime error in 'eq': Bad argument types\nArgument types given: ModMatFld, AlgMat[FldFin]"],
  ]);
});
