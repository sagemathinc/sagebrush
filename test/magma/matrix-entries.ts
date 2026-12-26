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

test("collections of matrices over finite fields are in the universe their elements have in common, or have none", () => {
  same([
    ["V := [X] cat [W]; V; Universe(V); V[1] in V; X in V; [{X}] cat [{XX}]; [S] cat [B]; Universe([S] cat [1]);", "[\n    [ M.1^5      1],\n\n    [   M.1      1]\n]\nFull KMatrixSpace of 1 by 2 matrices over GF(2^4)\ntrue\ntrue\n[\n    {\n        [ M.1^5      1]\n    },\n    {\n        [ M.1^5      1]\n    }\n]\n[\n    [ M.1^5      1]\n    [     0      1],\n\n    [     1      0]\n    [     1      1]\n]\nFull Matrix Algebra of degree 2 over GF(2^2)"],
    ["[X] cat [Transpose(X)];", "Runtime error in 'cat': Incompatible sequences"],
    ["[P] cat [1];", "Runtime error in 'cat': Incompatible sequences"],
    ["[P] cat [C];", "Runtime error in 'cat': Incompatible sequences"],
    ["[P] cat [Q, 1]; Type(([P] cat [Q])[1]);", "[\n    [4 2]\n    [2 2],\n\n    [4 2]\n    [2 2],\n\n    [1 0]\n    [0 1]\n]\nAlgMatElt"],
    ["T := [P, Q]; Type(T[1]); T := [Q, P]; Type(T[2]); Universe(T); Type(Append([P], Q)[2]); Type(Append([Q], P)[2]); [P, Q, 1]; [Q, P, 1]; [1, Q, P]; #{P, Q, 1}; #{@ Q, 1, P @};", "AlgMatElt\nAlgMatElt\nFull Matrix Algebra of degree 2 over GF(5)\nModMatFldElt\nAlgMatElt\n[\n    [4 2]\n    [2 2],\n\n    [4 2]\n    [2 2],\n\n    [1 0]\n    [0 1]\n]\n[\n    [4 2]\n    [2 2],\n\n    [4 2]\n    [2 2],\n\n    [1 0]\n    [0 1]\n]\n[\n    [1 0]\n    [0 1],\n\n    [4 2]\n    [2 2],\n\n    [4 2]\n    [2 2]\n]\n2\n2"],
    ["[P, 1, Q];", "Runtime error in [ ... ]: No valid universe containing all elements"],
    ["{P, 1, Q};", "Runtime error in { ... }: Cannot coerce argument 2 into the universe"],
    ["{@ P, P, 1 @};", "Runtime error in {@ ... @}: Cannot coerce argument 3 into the universe"],
    ["{* P, 1, Q *};", "Runtime error in sub< ... >: Cannot coerce argument 2 into the universe"],
    ["{X, Transpose(X)};", "Runtime error in { ... }: Cannot coerce argument 2 into the universe"],
    ["{@ X, Transpose(X) @};", "Runtime error in {@ ... @}: Cannot coerce argument 2 into the universe"],
    ["{* X, Transpose(X) *};", "Runtime error in sub< ... >: Cannot coerce argument 2 into the universe"],
    ["[X, Transpose(X)];", "Runtime error in [ ... ]: No valid universe containing all elements"],
    ["{@ X, 1 @};", "Runtime error in {@ ... @}: Cannot coerce argument 2 into the universe"],
    ["{* X, 1 *};", "Runtime error in sub< ... >: Cannot coerce argument 2 into the universe"],
    ["{P, C};", "Runtime error in { ... }: Cannot coerce argument 2 into the universe"],
    ["{X, C};", "Runtime error in { ... }: Cannot coerce argument 2 into the universe"],
    ["{[X], [C]};", "Runtime error in { ... }: Cannot coerce argument 2 into the universe"],
    ["{[X], [Transpose(X)]};", "Runtime error in { ... }: Cannot coerce argument 2 into the universe"],
    ["{[GF(5)!1], [GF(3)!1]};", "Runtime error in { ... }: Cannot coerce argument 2 into the universe"],
    ["{<1, GF(5)!1>, <1, 1>, <1, GF(3)!1>};", "Runtime error in { ... }: Cannot coerce argument 3 into the universe"],
    ["J := Matrix(2, 2, [4, 2, 2, 7]); [P, J]; Type([P, J][1]); [J, L.1]; [GF(5)!2, J, Q]; #{J, P}; [S, M.1, 1];", "[\n    [4 2]\n    [2 2],\n\n    [4 2]\n    [2 2]\n]\nAlgMatElt\n[\n    [    0     0]\n    [    0     1],\n\n    [  L.1     0]\n    [    0   L.1]\n]\n[\n    [2 0]\n    [0 2],\n\n    [4 2]\n    [2 2],\n\n    [4 2]\n    [2 2]\n]\n1\n[\n    [ M.1^5      1]\n    [     0      1],\n\n    [   M.1      0]\n    [     0    M.1],\n\n    [     1      0]\n    [     0      1]\n]"],
    ["[Matrix(1, 2, [1, 2]), GF(5)!1];", "Runtime error in [ ... ]: No valid universe containing all elements"],
    ["{GF(5)!1, Matrix(2, 2, [1/2, 1, 1, 1])};", "Runtime error in { ... }: Cannot coerce argument 2 into the universe"],
    ["{Matrix(1, 2, [1, 2]), X};", "Runtime error in { ... }: Cannot coerce argument 2 into the universe"],
    ["[Q, 1/2];", "Runtime error in [ ... ]: No valid universe containing all elements"],
    ["[S, GF(5)!1];", "Runtime error in [ ... ]: No valid universe containing all elements"],
    ["{@ X, XX @}; [C[1], C[2]]; [X[1], XX[1]]; Universe([X]); Universe({X}); Universe({@ P @}); Universe({* X *}); Universe([C[1]]);", "{@\n    [ M.1^5      1]\n@}\n[\n    (1 2 3),\n    (4 0 1)\n]\n[\n    ( M.1^5      1),\n    ( M.1^5      1)\n]\nFull KMatrixSpace of 1 by 2 matrices over GF(2^2)\nFull KMatrixSpace of 1 by 2 matrices over GF(2^2)\nFull KMatrixSpace of 2 by 2 matrices over GF(5)\nFull KMatrixSpace of 1 by 2 matrices over GF(2^2)\nFull Vector space of degree 3 over GF(5)"],
  ]);
});

test("set operations and equality of matrices over finite fields: Magma's error where the universes are apart", () => {
  same([
    ["{X} join {Transpose(X)};", "Runtime error in 'join': No valid universe containing all elements"],
    ["{X} meet {Transpose(X)};", "Runtime error in 'meet': No valid universe containing all elements"],
    ["{X} diff {Transpose(X)};", "Runtime error in 'diff': No valid universe containing all elements"],
    ["{X} subset {Transpose(X)};", "Runtime error in 'subset': Arguments 1 and 2 have incompatible universal sets"],
    ["{X} eq {Transpose(X)};", "Runtime error in 'eq': Arguments 1 and 2 have incompatible universal sets"],
    ["{X} ne {C};", "Runtime error in 'ne': Arguments 1 and 2 have incompatible universal sets"],
    ["{@ X @} join {@ Transpose(X) @};", "Runtime error in 'join': Arguments 1 and 2 have incompatible universes"],
    ["{@ X @} meet {@ Transpose(X) @};", "Runtime error in 'meet': No valid universe containing all elements"],
    ["{@ X @} subset {@ Transpose(X) @};", "Runtime error in 'subset': Arguments 1 and 2 have incompatible universes"],
    ["{@ X @} eq {@ Transpose(X) @};", "Runtime error in 'eq': Arguments 1 and 2 have incompatible universes"],
    ["{X} eq {1};", "Runtime error in 'eq': Arguments 1 and 2 have incompatible universal sets"],
    ["{1} eq {X};", "Runtime error in 'eq': Arguments 1 and 2 have incompatible universal sets"],
    ["{X} subset {1};", "Runtime error in 'subset': Arguments 1 and 2 have incompatible universal sets"],
    ["{P} eq {1};", "Runtime error in 'eq': Arguments 1 and 2 have incompatible universal sets"],
    ["{Q} eq {1}; {P} eq {Q}; {Q} subset {P}; #({P} join {Q}); #({Q} diff {P}); #({X} meet {XX}); #({S} join {1}); #({1} join {S, L.1});", "false\ntrue\ntrue\n1\n0\n1\n2\n3"],
    ["[X] eq [1];", "Runtime error in 'eq': Incompatible sequences"],
    ["[X] eq [Transpose(X)];", "Runtime error in 'eq': Incompatible sequences"],
    ["[X] eq [XX]; [P] eq [Q]; [Q] eq [1]; [Matrix(GF(5), 2, 2, [3, 0, 0, 3])] eq [3];", "true\ntrue\nfalse\ntrue"],
    ["{* X *} eq {* XX *}; {* X, X *} eq {* XX *}; Multiplicity({* XX, XX *}, X); #({* X *} diff {* XX *}); #({* X *} join {* XX *});", "true\nfalse\n2\n0\n2"],
    ["{* X *} eq {* 1 *};", "Runtime error in 'eq': Arguments 1 and 2 have incompatible universes"],
    ["{* X *} join {* Transpose(X) *};", "Runtime error in 'join': Arguments 1 and 2 have incompatible universes"],
    ["{* 1 *} diff {* \"a\" *};", "Runtime error in 'diff': Arguments 1 and 2 have incompatible universes"],
    ["[M.1] eq [GF(2)!1]; [M.1, GF(2)!1] eq [GF(2)!1]; [L!1] eq [K!1]; [GF(2)!1] eq [M!1];", "false\nfalse\ntrue\ntrue"],
    ["[L!1] eq [w];", "Runtime error in 'eq': Incompatible sequences"],
  ]);
});

test("membership of collections holding matrices over finite fields, slot by slot", () => {
  same([
    ["[X] in {[XX]}; <X, 1> in {<XX, 1>}; {X} in {{XX}}; [W] in {[X]}; [P] in {[Q]}; [Q] in {[1]}; [1/2] in {[Q]}; #{[X], [XX]}; {[X]} eq {[XX]}; [[X]] in [[[XX]]];", "true\ntrue\ntrue\nfalse\ntrue\nfalse\nfalse\n1\ntrue\ntrue"],
    ["I := Matrix(GF(5), 2, 2, [3, 0, 0, 3]); [3] in {[I]}; [1/2] in {[I]}; 1/2 in {I}; I in {3}; [I] in {[3]}; I in [GF(5)!3]; [Matrix(2, 2, [8, 0, 0, 3])] in {[I]}; [P] in {[Matrix(2, 2, [4, 2, 2, 2])]};", "true\ntrue\ntrue\nfalse\nfalse\nfalse\ntrue\ntrue"],
    ["[X] in {[Transpose(X)]};", "Runtime error in 'in': No valid universe containing all elements"],
    ["<X, 1> in {<C, 1>};", "Runtime error in 'in': No valid universe containing all elements"],
    ["[X] in {[1]};", "Runtime error in 'in': No valid universe containing all elements"],
    ["[1/2] in {[S]};", "Runtime error in 'in': No valid universe containing all elements"],
    ["S in {1/2};", "Runtime error in 'in': No valid universe containing all elements"],
    ["X in {1};", "Runtime error in 'in': No valid universe containing all elements"],
    ["[P] in {[1]};", "Runtime error in 'in': No valid universe containing all elements"],
  ]);
});

test("an entry of a matrix set in place leaves it where it was, and the intrinsics that move matrices take them", () => {
  same([
    ["T := P; T[1, 1] := T[1, 1]; Type(T); T[1][2] := 7; Type(T); T; T[1, 1] +:= 3; Type(T); Parent(T); T := Q; T[1, 1] := 0; Type(T);", "ModMatFldElt\nModMatFldElt\n[4 2]\n[2 2]\nModMatFldElt\nFull KMatrixSpace of 2 by 2 matrices over GF(5)\nAlgMatElt"],
    ["T := P; T[1, 1] := 1; T + 1;", "Runtime error in '+': Bad argument types\nArgument types given: ModMatFldElt[FldFin], RngIntElt"],
    ["T := [P]; T[1][1, 1] := 0; T; Type(T[1]); T := [Q]; T[1][1, 1] := 0; Type(T[1]);", "[\n    [0 2]\n    [2 2]\n]\nModMatFldElt\nAlgMatElt"],
    ["#Seqset([S]); #Setseq({X}); Setseq({@ X, Y @}); Remove([X, Y], 1); Remove([X], 1); IsEmpty([X]); IsEmpty({X}); #Subsets({X, Y}); #Subsets({X, Y}, 1); Set([X]); SequenceToSet([X]); SetToSequence({X});", "1\n1\n[\n    [  L.1     1],\n\n    [    1     1]\n]\n[\n    [    1     1]\n]\n[]\nfalse\nfalse\n4\n2\n{\n    [  L.1     1]\n}\n{\n    [  L.1     1]\n}\n[\n    [  L.1     1]\n]"],
    ["T := Remove([X], 1); Universe(T); Append(T, XX); Append([Matrix(2, 2, [1, 0, 0, 1])], P); #Include({Matrix(2, 2, [4, 2, 2, 2])}, P); Append([B], L.1);", "Full KMatrixSpace of 1 by 2 matrices over GF(2^2)\n[\n    [  L.1     1]\n]\n[\n    [1 0]\n    [0 1],\n\n    [4 2]\n    [2 2]\n]\n1\n[\n    [     1      0]\n    [     1      1],\n\n    [ M.1^5      0]\n    [     0  M.1^5]\n]"],
    ["Append(Remove([X], 1), C);", "Runtime error in 'Append': Cannot coerce element into the universe"],
    ["Include({X}, C);", "Runtime error in 'Include': Arguments have incompatible degrees"],
    ["Include({X}, 1);", "Runtime error in 'Include': Illegal coercion"],
    ["Include({S}, Q);", "Runtime error in 'Include': Cannot coerce element from source coefficent ring \ninto the destination coefficient ring"],
  ]);
});

test("Matrix(n, Q) and Matrix(m, n, Q) take ring elements", () => {
  same([
    ["Matrix(2, [true, false]);", "Runtime error in 'Matrix': Bad argument types\nArgument types given: RngIntElt, SeqEnum[BoolElt]"],
    ["Matrix(1, [\"a\"]);", "Runtime error in 'Matrix': Bad argument types\nArgument types given: RngIntElt, SeqEnum[MonStgElt]"],
    ["Matrix(1, [[1], [2]]);", "Runtime error in 'Matrix': Bad argument types\nArgument types given: RngIntElt, SeqEnum[SeqEnum[RngIntElt]]"],
    ["Matrix(1, [Sym(3)!1]);", "Runtime error in 'Matrix': Bad argument types\nArgument types given: RngIntElt, SeqEnum[GrpPermElt]"],
    ["Matrix(1, [<1, 2>]);", "Runtime error in 'Matrix': Bad argument types\nArgument types given: RngIntElt, SeqEnum[Tup]"],
    ["Matrix(1, [{1}]);", "Runtime error in 'Matrix': Bad argument types\nArgument types given: RngIntElt, SeqEnum[SetEnum[RngIntElt]]"],
    ["Matrix(1, 1, [true]);", "Runtime error in 'Matrix': Bad argument types\nArgument types given: RngIntElt, RngIntElt, SeqEnum[BoolElt]"],
    ["Matrix(1, 1, [\"a\"]);", "Runtime error in 'Matrix': Bad argument types\nArgument types given: RngIntElt, RngIntElt, SeqEnum[MonStgElt]"],
    ["Matrix([[true]]);", "Runtime error in 'Matrix': Inner sequences do not contain ring elements"],
    ["Matrix([[\"a\"]]);", "Runtime error in 'Matrix': Inner sequences do not contain ring elements"],
    ["Matrix([[Sym(3)!1]]);", "Runtime error in 'Matrix': Inner sequences do not contain ring elements"],
    ["Matrix(1, [2.5, 3]); Matrix(2, [1/2, 1]);", "[2.50000000000000000000000000000]\n[3.00000000000000000000000000000]\n[1/2   1]"],
  ]);
});

test("a multiset of matrices over finite fields has as many elements as are written (Magma 2.18-5 loses one: magma-tests/collections.deviations.md)", () => {
  same([["#{* X, XX *}; #{* XX, X *}; #{* P, Q *}; #{* P, Q, 1 *};", "2\n2\n2\n3"]]);
});

test("a square KMatrixSpace is a module: what goes in, and matrices over two presentations of one field", () => {
  same([
    ["F<w> := GF(9); M := KMatrixSpace(F, 2, 2); A := Matrix(F, 2, 2, [1, 0, 0, 1]); B := M![1, 0, 0, w]; B; Type(B); Parent(B) eq M; M![[1, 0], [0, w]] eq B; Type(M!A); A in M;", "[  1   0]\n[  0   w]\nModMatFldElt\ntrue\ntrue\nModMatFldElt\ntrue"],
    ["Type(B*A); Type(B + A); B + 1;", "ModMatFldElt\nAlgMatEltRuntime error in '+': Bad argument types\nArgument types given: ModMatFldElt[FldFin], RngIntElt"],
    ["M!1;", "Runtime error in '!': Illegal coercion\nLHS: ModMatFld\nRHS: RngIntElt"],
    ["M!Matrix(Integers(), 2, 2, [1, 2, 3, 4]);", "[  1   2]\n[  0   1]"],
    ["P<x> := PolynomialRing(GF(3)); K<v> := ext<GF(3) | x^2 + 1>; C := Matrix(K, 2, 2, [1, 0, 0, 1]);", ""],
    ["A eq C; A + C; A*C; {A} eq {C};", "Runtime error in 'eq': Arguments are not compatible\nArgument types given: AlgMatElt[FldFin], AlgMatElt[FldFin]Runtime error in '+': Arguments are not compatible\nArgument types given: AlgMatElt[FldFin], AlgMatElt[FldFin]Runtime error in '*': Arguments are not compatible\nArgument types given: AlgMatElt[FldFin], AlgMatElt[FldFin]Runtime error in 'eq': Arguments 1 and 2 have incompatible universal sets"],
  ]);
});

test("matrices over two presentations of one field have no common universe, at any depth", () => {
  same([
    ["P<x> := PolynomialRing(GF(3)); F<w> := ext<GF(3) | x^2 + 1>; K<v> := GF(9); A := Matrix(F, 1, 1, [1]); C := Matrix(K, 1, 1, [1]); D := Matrix(GF(3), 1, 1, [1]); A eq D; [A] eq [D]; D in {A}; <A> eq <D>;", "true\ntrue\ntrue\ntrue"],
    ["{A, C};", "Runtime error in { ... }: Cannot coerce argument 2 into the universe"],
    ["{@ A, C @};", "Runtime error in {@ ... @}: Cannot coerce argument 2 into the universe"],
    ["C in [A];", "Runtime error in 'in': No valid universe containing all elements"],
    ["C in {A};", "Runtime error in 'in': No valid universe containing all elements"],
    ["[A] eq [C];", "Runtime error in 'eq': Incompatible sequences"],
    ["{<A, 1>} eq {<C, 1>};", "Runtime error in 'eq': Arguments 1 and 2 have incompatible universal sets"],
    ["{* A *} meet {* C *};", "Runtime error in 'meet': Arguments 1 and 2 have incompatible universes"],
    ["{A} join {C};", "Runtime error in 'join': No valid universe containing all elements"],
    ["[A] cat [C];", "Runtime error in 'cat': Incompatible sequences"],
    ["Index([A], C);", "Runtime error in 'Index': Cannot coerce element into the universe"],
    ["v in {A};", "Runtime error in 'in': No valid universe containing all elements"],
    ["A*v;", "Runtime error in '*': Arguments are not compatible\nArgument types given: AlgMatElt[FldFin], FldFinElt"],
    ["[* A *] eq [* C *];", "false"],
  ]);
});

test("a scalar of another field with a matrix: equality in the least common field, membership in the collection's own", () => {
  same([
    ["L<a>:=GF(4); K<b>:=GF(16); E<e>:=GF(8); N<n>:=GF(9); A:=ScalarMatrix(K,2,a); B:=ScalarMatrix(L,2,a); I2:=ScalarMatrix(L,2,1); F2 := GF(2); J:=ScalarMatrix(F2,2,1); G<g> := ext<GF(2) | PolynomialRing(GF(2))![1,1,1]>; P:=KMatrixSpace(K,2,2)!ScalarMatrix(K,2,1); R := KMatrixSpace(K,1,2)![1,b]; Q0 := Matrix(2,2,[1,0,0,1]); ", ""],
    ["a eq A; A eq a; b eq B; b^5 eq B; B eq b^5; e eq B; E!1 eq I2; I2 eq E!1; E!0 eq 0*I2; b eq J; K!1 eq J; J eq E!1; a ne A; e ne B;", "true\ntrue\nfalse\ntrue\ntrue\nfalse\ntrue\ntrue\ntrue\nfalse\ntrue\ntrue\nfalse\ntrue"],
    ["n ne B;", "Runtime error in 'ne': Bad argument types\nArgument types given: FldFinElt, AlgMatElt[FldFin]"],
    ["n eq B;", "Runtime error in 'eq': Bad argument types\nArgument types given: FldFinElt, AlgMatElt[FldFin]"],
    ["g eq B;", "Runtime error in 'eq': Bad argument types\nArgument types given: FldFinElt, AlgMatElt[FldFin]"],
    ["G!1 eq I2;", "Runtime error in 'eq': Bad argument types\nArgument types given: FldFinElt, AlgMatElt[FldFin]"],
    ["G!1 eq J;", "true"],
    ["a eq P;", "Runtime error in 'eq': Bad argument types\nArgument types given: FldFinElt, ModMatFldElt[FldFin]"],
    ["a eq R;", "Runtime error in 'eq': Bad argument types\nArgument types given: FldFinElt, ModMatFldElt[FldFin]"],
    ["K!1 eq P;", "Runtime error in 'eq': Bad argument types\nArgument types given: FldFinElt, ModMatFldElt[FldFin]"],
    ["a eq Q0; F2!1 eq Q0; E!1 eq Q0; K!1 eq Q0; a in {a,A}; a in [a,A]; a in {A}; a in [A]; a in {@ A @}; a in {* A *}; b in {B}; b^5 in {B}; b^5 in [B]; e in {B}; e in [B]; E!1 in {I2}; E!1 in [I2]; E!0 in {0*I2}; b in {J}; K!1 in {J}; E!1 in {J}; a notin {A}; a notin {B};", "false\ntrue\ntrue\ntrue\ntrue\ntrue\ntrue\ntrue\ntrue\ntrue\nfalse\ntrue\ntrue\nfalse\nfalse\nfalse\nfalse\nfalse\nfalse\ntrue\ntrue\nfalse\nfalse"],
    ["n in {B};", "Runtime error in 'in': No valid universe containing all elements"],
    ["g in {B};", "Runtime error in 'in': No valid universe containing all elements"],
    ["G!1 in {I2};", "Runtime error in 'in': No valid universe containing all elements"],
    ["G!1 in {J};", "true"],
    ["a in {P};", "Runtime error in 'in': No valid universe containing all elements"],
    ["K!1 in {P};", "Runtime error in 'in': No valid universe containing all elements"],
    ["L!1 in {P};", "Runtime error in 'in': No valid universe containing all elements"],
    ["a in {R};", "Runtime error in 'in': No valid universe containing all elements"],
    ["a in {Q0}; F2!1 in {Q0}; K!1 in {Q0}; K!1 in [Q0]; E!1 in {Q0,I2};", "false\ntrue\ntrue\ntrue\nfalse"],
    ["<I2,1,2> in {<I2,1>};", "Runtime error in 'in': No valid universe containing all elements"],
    ["[I2] in {<I2>};", "Runtime error in 'in': No valid universe containing all elements"],
    ["<I2,1> in {<I2,<1>>};", "Runtime error in 'in': No valid universe containing all elements"],
    ["[1..2] in {[I2,2*I2]}; [1..2] in {[I2,0*I2]}; <I2,6> in {<I2,G!1>}; <I2,7> in {<I2,L!1>}; <I2,6> in {<I2,L!1>}; <I2,3> in {<I2,GF(5)!3>}; <I2,8> in {<I2,GF(5)!3>}; <I2,GF(5)!3> in {<I2,3>}; <I2,1/2> in {<I2,GF(5)!3>}; <I2,a> in {<I2,K!a>}; <I2,K!a> in {<I2,a>}; <I2,b> in {<I2,a>}; <I2,b> in {<I2,1>}; <I2,F2!1> in {<I2,3>}; <I2,F2!1> in {<I2,1>};", "true\ntrue\nfalse\ntrue\nfalse\ntrue\ntrue\ntrue\ntrue\ntrue\ntrue\nfalse\nfalse\nfalse\ntrue"],
    ["<<I2>,1> in {<I2,1>};", "Runtime error in 'in': No valid universe containing all elements"],
    ["<I2,1> in {[I2,I2]};", "Runtime error in 'in': No valid universe containing all elements"],
    ["[1,1] in {<I2,1>};", "Runtime error in 'in': No valid universe containing all elements"],
    ["<1,1> in {<I2,1>}; <I2,1> in [<I2,1>]; <I2,6> in [<I2,L!1>];", "true\ntrue\nfalse"],
    ["<I2,1,2> in [<I2,1>];", "Runtime error in 'in': No valid universe containing all elements"],
    ["<I2,6> eq <I2,L!1>;", "false"],
    ["<I2,1,2> eq <I2,1>;", "Runtime error in 'eq': Arguments are not compatible\nArgument types given: Tup, Tup"],
    ["[I2] eq <I2>;", "Runtime error in 'eq': Bad argument types\nArgument types given: SeqEnum[AlgMatElt[FldFin]], Tup"],
    ["<I2,1> eq <I2,<1>>;", "Runtime error in 'eq': Arguments are not compatible\nArgument types given: Tup, Tup"],
    ["[1..2] eq [I2,2*I2]; {1..2} in {{I2,2*I2}}; {1..2} in {{I2,0*I2}}; <6,I2> in {<L!1,I2>}; <7,I2> in {<L!1,I2>};", "true\ntrue\ntrue\nfalse\ntrue"],
    ["<\"x\",I2> in {<1,I2>};", "Runtime error in 'in': No valid universe containing all elements"],
    ["<true,I2> in {<1,I2>};", "Runtime error in 'in': No valid universe containing all elements"],
    ["<2,3> in {<1,I2>}; <I2, 1.5> in {<I2,1>}; <I2,1> in {<I2,1.0>};", "false\nfalse\ntrue"],
  ]);
});

test("matrices of a square KMatrixSpace go over into the algebra, from a collection made by an operation too", () => {
  same([
    ["F:=GF(5); P5 := KMatrixSpace(F,2,2)!Matrix(F,2,2,[1,0,0,1]); Q5 := Matrix(F,2,2,[1,0,0,1]); Z5 := Matrix(2,2,[1,0,0,1]); T := [P5] cat [P5]; S := {P5,2*P5} meet {P5}; V := {P5} join {P5}; X := {@ P5 @} join {@ P5 @}; F9 := GF(9); Q9 := ScalarMatrix(F9,2,1);", ""],
    ["Type(T[1]); #S; Type(Setseq(S)[1]); T eq [Q5,Q5]; T eq [Z5,Z5]; {P5} eq {Q5}; V eq {Q5}; V eq {P5}; Q5 in T; Z5 in T; Type((T cat [Z5])[1]); Type((T cat [Q5])[1]); Type(([Q5] cat T)[2]); Type(([Z5] cat T)[2]); Type(Append(T,Q5)[1]); Type(Append(T,Q5)[3]); Type(Append(T,Z5)[3]); Type(Include(T,2*Q5)[3]); Type(Setseq(V join {Q5})[1]); Type(Setseq(V join {Z5})[1]); Type(Setseq({Z5} join V)[1]); Type(Setseq(V meet {Q5})[1]); Type(Setseq(V meet {Z5})[1]); #(V diff {Q5}); #(V sdiff {Q5}); V subset {Q5}; {Q5} subset V; {Z5} subset V;", "ModMatFldElt\n1\nModMatFldElt\ntrue\ntrue\ntrue\ntrue\ntrue\ntrue\ntrue\nAlgMatElt\nAlgMatElt\nAlgMatElt\nAlgMatElt\nModMatFldElt\nModMatFldElt\nModMatFldElt\nModMatFldElt\nAlgMatElt\nAlgMatElt\nAlgMatElt\nAlgMatElt\nAlgMatElt\n0\n0\ntrue\ntrue\ntrue"],
    ["V join {1};", "Runtime error in 'join': No valid universe containing all elements"],
    ["{P5} join {1};", "Runtime error in 'join': No valid universe containing all elements"],
    ["{P5} meet {1};", "Runtime error in 'meet': No valid universe containing all elements"],
    ["{P5} diff {1};", "Runtime error in 'diff': No valid universe containing all elements"],
    ["T cat [1];", "Runtime error in 'cat': Incompatible sequences"],
    ["[P5] cat [1];", "Runtime error in 'cat': Incompatible sequences"],
    ["[1] cat T;", "Runtime error in 'cat': Incompatible sequences"],
    ["{1} join V;", "Runtime error in 'join': No valid universe containing all elements"],
    ["V subset {1};", "Runtime error in 'subset': Arguments 1 and 2 have incompatible universal sets"],
    ["{1} subset V;", "Runtime error in 'subset': Arguments 1 and 2 have incompatible universal sets"],
    ["T eq [1,1];", "Runtime error in 'eq': Incompatible sequences"],
    ["V eq {1};", "Runtime error in 'eq': Arguments 1 and 2 have incompatible universal sets"],
    ["T[1] eq 1;", "Runtime error in 'eq': Bad argument types\nArgument types given: ModMatFldElt[FldFin], RngIntElt"],
    ["1 in T;", "Runtime error in 'in': No valid universe containing all elements"],
    ["1 in V;", "Runtime error in 'in': No valid universe containing all elements"],
    ["0 in T;", "false"],
    ["Append(T,1);", "Runtime error in 'Append': Cannot coerce element into the universe"],
    ["Include(V,1);", "Runtime error in 'Include': Illegal coercion"],
    ["Include(V,Q5); Type(Setseq(Include(V,Q5))[1]); Type(Setseq(Exclude({P5,2*P5},Q5))[1]); Type((X join {@ Q5 @})[1]); Type((X join {@ 2*Q5 @})[2]); Type(({@ Q5 @} join X)[1]); #(({* P5 *} join {* P5 *}) join {* Q5 *});", "{\n    [1 0]\n    [0 1]\n}\nModMatFldElt\nModMatFldElt\nAlgMatElt\nAlgMatElt\nAlgMatElt\n3"],
    ["T cat [Q9];", "Runtime error in 'cat': Incompatible sequences"],
    ["Type((T cat [Q5]) [1] + P5); T cat []; Type((T cat [])[1]); V join {}; Type(Setseq(V join {})[1]); [T,[Q5]][1]; Type([T,[Q5]][1][1]); Type(Setseq({V,{Q5}} diff {{2*Q5}})[1]); #{V,{Q5}}; T in {[Q5,Q5]}; [Q5,Q5] in {T}; V in {{Q5}}; <T,1> in {<[Q5,Q5],1>}; Q5 in [P5]; P5 in V join {Q5}; {Q5} in {V}; Index(T,Q5);", "AlgMatElt\n[\n    [1 0]\n    [0 1],\n\n    [1 0]\n    [0 1]\n]\nModMatFldElt\n{\n    [1 0]\n    [0 1]\n}\nModMatFldElt\n[\n    [1 0]\n    [0 1],\n\n    [1 0]\n    [0 1]\n]\nAlgMatElt\nSetEnum\n1\ntrue\ntrue\ntrue\ntrue\ntrue\ntrue\ntrue\n1"],
    ["Index(T,1);", "Runtime error in 'Index': Cannot coerce element into the universe"],
    ["Position(X,Q5); Index(T,P5); Type(Setseq({P5} join {Q5})[1]); Type(([P5] cat [Q5])[1]); Type([P5,Q5][1]); Type(([P5] cat [P5] cat [Q5])[1]); Type((([P5] cat [Q5]) cat [P5])[3]); Type((T cat T)[1]); Type(Setseq(V join V)[1]); Type(Reverse(T)[1]); Type((Reverse(T) cat [Q5])[1]); Type((T[1..1] cat [Q5])[1]); Type((T[1..1])[1]); Type(Setseq(Seqset(T))[1]); Type(Setseq(Seqset(T) join {Q5})[1]); Type(([x : x in T] cat [Q5])[1]); Type((Setseq(V) cat [Q5])[1]); [1..3] in [[Q5]]; [1..2] in {[Q5]};", "1\n1\nAlgMatElt\nAlgMatElt\nAlgMatElt\nAlgMatElt\nAlgMatElt\nModMatFldElt\nModMatFldElt\nModMatFldElt\nAlgMatElt\nAlgMatElt\nModMatFldElt\nModMatFldElt\nAlgMatElt\nAlgMatElt\nAlgMatElt\nfalse\nfalse"],
    ["[1..1] in {[P5]};", "Runtime error in 'in': No valid universe containing all elements"],
    ["[1..1] in {[Q5]};", "true"],
    ["[1..1] in [T];", "Runtime error in 'in': No valid universe containing all elements"],
    ["{1..1} in {{Q5}}; <Q5,[1..2]> in {<Q5,[F!1,F!2]>}; <Q5,[1..2]> in {<Q5,[6,7]>};", "true\ntrue\nfalse"],
  ]);
});

test("every way to bracket cat and join gives the same universe", () => {
  const groups = (xs: string[], op: string): string[] => xs.length === 1 ? xs :
    xs.slice(1).flatMap((_, i) => groups(xs.slice(0, i + 1), op).flatMap((l) => groups(xs.slice(i + 1), op).map((r) => `(${l} ${op} ${r})`)));
  const kinds = [["cat", "[", "]"], ["join", "{", "}"], ["join", "{@", "@}"], ["join", "{*", "*}"]];
  const all = (names: string) => kinds.flatMap(([op, l, r]) => groups(names.split(" ").map((n) => l + n + r), op));
  // (P and C are of a square KMatrixSpace, Q, A and B of the algebra, a a scalar of the subfield; Magma 2.18-5 says so of every one)
  const cases: [string, string][] = [["F := GF(5); P := KMatrixSpace(F, 2, 2)![1, 2, 3, 4]; Q := Matrix(F, 2, 2, [1, 0, 0, 1]); L<a> := GF(4); K<b> := GF(16); " +
    "A := ScalarMatrix(K, 2, a); B := ScalarMatrix(L, 2, a); C := KMatrixSpace(K, 2, 2)!A;", ""]];
  for (const names of ["P P Q", "P Q P", "Q P P", "P P P Q", "P Q P P", "C C B", "C B C", "B B C"])
    cases.push(...all(names).map((e): [string, string] => [`Type(Universe(${e}));`, "AlgMat"]));
  cases.push(...all("P P P").map((e): [string, string] => [`Type(Universe(${e}));`, "ModMatFld"]));
  for (const names of ["a A B", "a B A", "A a B", "A B a", "B a A", "B A a"])
    for (const e of [...kinds.map(([, l, r]) => l + names.replaceAll(" ", ", ") + r), ...all(names)])
      cases.push([`x := ${e}; a in x, A in x, b in x, Type(Universe(x));`, "true true false AlgMat"]);
  same(cases);
});

test("a range in a tuple stays a sequence beside a set, in the search for a tuple with a matrix", () => {
  const cases: [string, string][] = [["F := GF(5); I := IdentityMatrix(F, 2);", ""]];
  // (Magma 2.18-5 has an error for a sequence beside a set, Sagebrush false, as for [1, 2])
  for (const r of ["[1..2]", "[2..1 by -1]", "[1, 2]"]) {
    for (const s of ["{F!1, F!2}", "{@ F!1, F!2 @}", "{* F!1, F!2 *}", "{1, 2}"])
      cases.push([`<I, ${r}> in {<I, ${s}>}, <${r}, I> in [<${s}, I>];`, "false false"]);
    const t = r[1] === "1" ? "[F!1, F!2]" : "[F!2, F!1]";
    cases.push([`<I, ${r}> in {<I, ${t}>}, <${r}, I> in [<${t}, I>];`, "true true"]);
  }
  for (const s of ["{1, 2}", "{1..2}", "{F!2, F!1}"]) cases.push([`<I, ${s}> in {<I, {F!1, F!2}>};`, "true"]);
  same(cases);
});

test("&+ and &* of matrices over a finite field, and 0 appended to them, as Magma 2.18-5", () => {
  const all = "F := GF(5); A := Matrix([[F!1, 2], [3, 4]]); R := Matrix(F, 2, 3, [1, 2, 3, 4, 0, 1]); P := R*Transpose(R); C := KMatrixSpace(F, 2, 2)![1, 2, 3, 4]; " +
    "K<b> := GF(25); B := Matrix(K, 2, 2, [b, 1, 0, b]); D := Matrix(F, 2, 2, [0, 1, 0, 0]); J := Matrix(F, 2, 2, [0, 0, 1, 0]);";
  same([[all, ""],
    // (the fold by + and * from the left, of matrices of the algebra, of a module and of both)
    ["&+[A, A] eq A+A, &*[A, A, A] eq A*A*A, &+[P, P] eq P+P, &*[P, P] eq P*P, &+[R, R] eq R+R, &+[C, C] eq C+C, &+[P, A, C] eq P+A+C;", "true true true true true true true"],
    ["&+[A, A]; &*[A, A, A]; &+[P, P]; &*[P, P];", "[2 4]\n[1 3]\n[2 4]\n[1 3]\n[3 4]\n[4 4]\n[0 2]\n[2 3]"],
    ["&*[D, J]; &+[A, B] eq A+B, &*[A, B] eq A*B;", "[1 0]\n[0 0]\ntrue true"],
    ["Type(&+[P, P]), Type(&*[P, P]), Type(&+[A, A]), Type(&+[P, A]), Type(&+[P]);", "ModMatFldElt ModMatFldElt AlgMatElt AlgMatElt ModMatFldElt"],
    ["&+[A, 2], &*[A, 2]; &*[A, b] eq b*Matrix(K, 2, 2, [1, 2, 3, 4]);", "[3 2]\n[3 1]\n\n[2 4]\n[1 3]\ntrue"],
    // (sets: a sum in any order, a product of matrices that commute)
    ["&+{A, 2*A}; &*{A, A^2, A^3}; &+{* D, D, J *}; &*{* A, A, A *}; &+{@ A, 2*A @}; &*{@ D, J @}; &+{P, 2*P};",
      "[3 1]\n[4 2]\n[3 0]\n[0 3]\n[0 2]\n[1 0]\n[2 4]\n[1 3]\n[3 1]\n[4 2]\n[1 0]\n[0 0]\n[2 1]\n[1 1]"],
    ["&+[i*A : i in [1..4]]; &*[A : i in [1..5]];", "[0 0]\n[0 0]\n[4 3]\n[2 1]"],
    ["#Append([P], 0), Append([P], 0)[2] eq P-P, Append([R], 0)[2] eq R-R, Include([P], 0)[2] eq P-P, Insert([R], 1, 0)[1] eq R-R, Index([P, P-P], 0);", "2 true true true true 2"],
    // (their product depends on Magma's order of the set, which isn't known here)
    ["&*{D, J};", "Runtime error: the order of a set of matrices over a finite field is not \nsupported yet"],
    ["Append([P], 1);", "Runtime error in 'Append': Cannot coerce element into the universe"],
    ["Append([P], F!0);", "Runtime error in 'Append': Cannot coerce element into the universe"]]);
});

test("a matrix over a finite field beside one over the integers or the rationals, as Magma 2.18-5", () => {
  const all = "F := GF(5); A := Matrix([[F!1, 2], [3, 4]]); D := Matrix([[1, 2], [3, 4]]); Q := Matrix([[1/2, 2], [3, 4]]); W := Matrix([[1/5, 2], [3, 4]]); " +
    "R := Matrix(F, 2, 3, [1, 2, 3, 4, 0, 1]); P := R*Transpose(R); H := Matrix(2, 3, [1, 2, 3, 4, 5, 6]); G := Matrix(2, 3, [1/2, 2, 3, 4, 5, 6]); " +
    "K<w> := GF(4); B := Matrix(K, 2, 2, [1, w, 0, 1]); I3 := IdentityMatrix(Integers(), 3);";
  const types = (a: string, b: string) => `Argument types given: ${a}, ${b}`;
  same([[all, ""],
    ["A-D; A+D; A*D; D*A;", "[0 0]\n[0 0]\n[2 4]\n[1 3]\n[2 0]\n[0 2]\n[2 0]\n[0 2]"],
    ["A eq D, A ne D, D eq A, A eq Q, Q ne A;", "true false true false true"],
    // (cmpeq takes an integer matrix into the field, not a rational one; membership takes both)
    ["Z := Matrix(Rationals(), 2, 2, [1, 2, 3, 4]); A eq Z, A cmpeq Z, Z cmpeq A, A cmpne Z, A cmpeq D, D cmpeq A, A cmpne D, Z in [A], Position([A], Z);", "true false false true true true false true 1"],
    ["Q*A; Q-A; A-Q;", "[4 4]\n[0 2]\n[2 0]\n[0 0]\n[3 0]\n[0 0]"],
    ["B+D; D*B;", "[  0   w]\n[  1   1]\n[  1   w]\n[  1   w]"],
    // (in one of a module, a sum is in the algebra, and there is no product)
    ["P+D; D-P; P eq D; Type(P), Type(P+D);", "[0 4]\n[0 1]\n[2 0]\n[1 2]\nfalse\nModMatFldElt AlgMatElt"],
    ["R+G; G-R; R eq G, G+R eq R+G; Type(R+G);", "[4 4 1]\n[3 0 2]\n[2 0 0]\n[0 0 0]\nfalse true\nModMatFldElt"],
    ["P*D;", "Runtime error in '*': Arguments have incompatible coefficient rings"],
    ["H*Transpose(R);", "Runtime error in '*': Arguments 1 and 2 have incompatible coefficient rings"],
    ["A+W;", "Runtime error in '+': Arguments are not compatible\n" + types("AlgMatElt[FldFin]", "AlgMatElt[FldRat]")],
    ["I3*A;", "Runtime error in '*': Arguments are not compatible\n" + types("AlgMatElt[RngInt]", "AlgMatElt[FldFin]")],
    ["R+H;", "Runtime error in '+': Bad argument types\n" + types("ModMatFldElt[FldFin]", "ModMatRngElt[RngInt]")],
    ["R eq D;", "Runtime error in 'eq': Arguments have incompatible degrees"],
    ["A +:= D; A; D *:= A; D;", "[2 4]\n[1 3]\n[4 0]\n[0 4]"]]);
});
