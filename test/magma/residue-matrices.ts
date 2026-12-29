// Magma rows: matrices over Integers(m): an entry put in is made one of Integers(m), a matrix of integers beside one of
// residues is compared and collected as one of residues, and inverses; and entries put into matrices of real numbers,
// polynomials and elements of a number field. Each value is Magma 2.18-5's.
import { spawnSync } from "node:child_process";
import { test, assert, WALL, CLI } from "./_shared";

const rows = (list: [string, string][]) => {
  const src = list.map(([stmt]) => `${stmt}\n"--";`).join("\n") + '\n"end";\n';
  const r = spawnSync(process.execPath, [CLI, "--magma"], { input: src, encoding: "utf8", timeout: WALL(120000) });
  assert.equal(r.status, 0, r.stderr);
  const parts = r.stdout.split(/\n?^--\n/m);
  assert.equal(parts.length, list.length + 1, r.stdout);
  assert.equal(parts[list.length].trim(), "end");
  // (an error: its words, without the place shown before them)
  const said = (p: string) => p.replace(/^>> .*\n\s*\^\n/gm, "").replace(/\s+/g, " ").trim();
  list.forEach(([stmt, out], i) => assert.equal(said(parts[i]), out, stmt));
};

test("matrices over Integers(m): entries, equality, collections and inverses, as Magma", () => {
  rows([
    ["Z6 := Integers(6); A := Matrix(2,2,[Z6|1,2,3,5]); B := Matrix(2,2,[1,2,3,4]); C := Matrix(2,2,[7,8,9,11]); x := Matrix(1,1,[Z6|1]);", ""],
    ["A[1,1] := 7; A; A[1,1] := Z6!1; A eq C; A ne C; C eq A; A eq B;", "[1 2] [3 5] true false true false"],
    ["A[1,1] := 1/5; A[1,1]; Parent(A[1,1]); A[2,2] := A[2,2]+6; A;", "5 Residue class ring of integers modulo 6 [5 2] [3 5]"],
    ["A[1,1] := 1/2;", "Runtime error in :=: RHS cannot be coerced into the coefficient ring"],
    ["A[1,1] := Integers(5)!1;", "Runtime error in :=: RHS cannot be coerced into the coefficient ring"],
    ["A[1,1] := -1; A; A[1,1] := 1; ", "[5 2] [3 5]"],
    ["A^-1; A^-1*A eq 1; A^0; A^-2 eq (A^-1)^2;", "[1 2] [3 5] true [1 0] [0 1] true"],
    ["Matrix(2,2,[Z6|2,0,0,1])^-1;", "Runtime error in '^': Argument 1 is not invertible"],
    ["IsOne(A^0); IsOne(A); IsZero(A-A); IsZero(A);", "true false true false"],
    ["C in [A]; [A] eq [C]; Index([A],C); C in {A}; A in {C}; 7 in [x]; Index([x],7);", "true true 1 true false true 1"],
    ["S := [x]; S[2] := Matrix(1,1,[7]); Append(~S,9); Append(~S,Z6!3); S;", "[ [1], [1], [3], [3] ]"],
    ["S := {x}; Include(~S,Matrix(1,1,[7])); Include(~S,8); S eq {x,x+1};", "true"],
    ["S := [B]; S[2] := A; S; Append(~S,A); #S; Index(S,A);", "[ [1 2] [3 4], [1 2] [3 5] ] 3 2"],
    ["S := [B]; S[2] := Matrix(1,2,[Z6|1,2]);", "Runtime error in :=: Sequence mutation failed"],
    ["[Matrix(1,1,[7]),x]; #{7,x}; #{x,x+6}; {x,x+1} diff {Matrix(1,1,[7])} eq {x+1};", "[ [1], [1] ] 1 1 true"],
    ["Parent(x) eq Parent(Matrix(1,1,[Z6|5])); Parent(x) cmpeq Parent(Matrix(1,1,[Integers(5)|5])); 7 in Parent(x);", "true false true"],
    ["Parent(x)!Matrix(1,1,[7]); [Parent(x)|7,x,Matrix(1,1,[1/5])];", "[1] [ [1], [1], [5] ]"],
  ]);
});

test("an entry put into a matrix of real numbers, polynomials or elements of a number field is made one of its ring", () => {
  rows([
    ["R := Matrix(1,1,[1.0]); IsZero(R-R); R eq 1; R in [R]; [R,2]; R[1,1] := 1/2; R;", "true true true [ [1.00000000000000000000000000000], [2.00000000000000000000000000000] ] [0.500000000000000000000000000000]"],
    ["P<t> := PolynomialRing(Rationals()); M := Matrix(1,1,[t]); M[1,1] := 2; M; M[1,1] := t^2; M; M[1,1] := 1/2; M;", "[2] [t^2] [1/2]"],
    ["K<a> := NumberField(t^2-2); N := Matrix(1,1,[a]); N[1,1] := a+1; N; N[1,1] := 3; N; N[1,1] := 1/2; N;", "[a + 1] [3] [1/2]"],
  ]);
});

test("a module's matrices, matrices made of <i, j, x> triples and empty collections of residue matrices, as Magma", () => {
  rows([
    ["R := Integers(6); X := Matrix(1,1,[R|1]); T := Matrix(1,2,[R|1,0]); W := T*Transpose(T);", ""],
    ["S := [W]; Append(~S,W); S; Index([W],W); #Include({W},W); Parent(W);", "[ [1], [1] ] 1 1 Full RMatrixSpace of 1 by 1 matrices over IntegerRing(6)"],
    ["W^0; IsOne(W); W eq Matrix(1,1,[7]); W^2; W^-1; 0 in [W];", "[1] true true [1] [1] false"],
    ["1 in [W];", "Runtime error in 'in': No valid universe containing all elements"],
    ["X in [Parent(X)|]; X in {Parent(X)|}; X in ({X} diff {X});", "false false false"],
    ["A := Matrix(2,2,[<1,1,R!1>,<2,2,R!1>]); I := Matrix(2,2,[R|1,0,0,1]); A^-1; A eq I; IsOne(A); #{A,I}; I in {A};", "[1 0] [0 1] true true 1 true"],
    ["S := {I}; Include(~S,A); #S; S := [A]; S[2] := I; S eq [I,I]; B := Matrix(2,2,[<1,1,R!2>]); B eq 0; Matrix(2,2,[2,0,0,0]) eq B;", "1 true false true"],
    ["0 in [T]; 0 in [T-T]; Index([T-T],0); 0 in {T-T}; S := [T]; S[2] := Matrix(1,2,[7,6]); S;", "false true 1 true [ [1 0], [1 0] ]"],
    ["1 in [T];", "Runtime error in 'in': No valid universe containing all elements"],
    ["P<t> := PolynomialRing(Rationals()); M := Matrix(1,2,[t,t]); S := [M]; Append(~S,M); S;", "[ [t t], [t t] ]"],
    ["K<b> := CyclotomicField(5); H := Matrix(1,1,[b]); H[1,1] := 2; H; H[1,1] eq K!2;", "[2] true"],
    ["F<u> := FunctionField(Rationals()); H := Matrix(1,1,[u]); H[1,1] := 2; H;", "[2]"],
  ]);
});

test("a module of matrices over Integers(m) as a declared universe, and beside a module over another ring, as Magma", () => {
  rows([
    ["R := Integers(6); T := Matrix(1,2,[R|1,0]); U := Parent(T*Transpose(T)); I := Matrix(2,3,[R|1,0,0,0,1,0]); V := Parent(I*Transpose(I));", ""],
    ["S := [U|Matrix(Rationals(),1,1,[1])]; S[1] in S; S; Parent(S[1]);", "true [ [1] ] Full RMatrixSpace of 1 by 1 matrices over IntegerRing(6)"],
    ["S := [U|Matrix(1,1,[7])]; S[1] in S; S; S := {U|Matrix(1,1,[7])}; Matrix(1,1,[1]) in S; #S;", "true [ [1] ] true 1"],
    ["S := [V|IdentityMatrix(Integers(),2)]; S[1] in S; [V|0]; [U|T*Transpose(T),0];", "true [ [0 0] [0 0] ] [ [1], [0] ]"],
    ["[U|Matrix(1,1,[1/2])];", "Runtime error in [ ... ]: Coerce failed for sequence element"],
    ["[U|1];", "Runtime error in [ ... ]: Coerce failed for sequence element"],
    ["P<t> := PolynomialRing(Rationals()); M := Matrix(1,2,[t,t]); N := M*Transpose(M); 0 in [N-N]; 0 in [N]; N in [N];", "true false true"],
    ["W := Matrix(1,2,[Integers(5)|1,0]); B := Parent(W*Transpose(W)); U cmpeq B; #{U,B}; U cmpeq Parent(T*Transpose(T));", "false 2 true"],
    ["U eq B;", "Runtime error in 'eq': Arguments are not compatible Argument types given: ModMatRng, ModMatRng"],
  ]);
});

test("a matrix over Integers(m) in a collection of matrices over Integers(n), one of m and n dividing the other, as Magma", () => {
  rows([
    ["A := Matrix(1,2,[Integers(6)|1,5]); B := Matrix(1,2,[Integers(3)|1,2]); D := Matrix(1,2,[Integers(4)|1,1]);", ""],
    ["A in {B}; A in [B]; B in {A}; B in [A]; A notin [B];", "true true false false false"],
    ["Matrix(1,1,[Integers(5)|0]) in {Matrix(1,1,[Integers(30)|10])}; Matrix(1,1,[Integers(30)|10]) in [Matrix(1,1,[Integers(5)|0])];", "false true"],
    ["A in {D};", "Runtime error in 'in': No valid universe containing all elements"],
  ]);
});

test("3000 matrices over Integers(m) appended to a sequence of their like stay as they are, in far under a minute", () => {
  // (each entry coerced again, it took 23 ms a matrix: over a minute)
  const start = performance.now();
  rows([
    ["R := Integers(12); A := Matrix(20,20,[R|(i*j) mod 5 : i, j in [1..20]]); L := [A]; for i in [1..3000] do Append(~L, A); end for; #L; IsOne(A);", "3001 false"],
    ["L[2] := A; L[2] in L; IsOne(A^0); M := [Parent(A)|A : i in [1..100]]; M[7] eq A;", "true true true"],
  ]);
  assert.ok(performance.now() - start < WALL(40000));
});

test("Parent(A)!c and Parent(A)![...] over Integers(m) and the reals make matrices of that ring, as Magma", () => {
  rows([
    ["R := Integers(6); A := Matrix(2,2,[R|1,2,3,4]); V := Parent(A); C := V!1;", ""],
    ["C eq A^0, C cmpeq A^0, #{C, A^0}, Index([C], A^0), IsOne(C), IsZero(V!0), Parent(C) eq V;", "true true 1 1 true true true"],
    ["[A, C]; V!7; V!-1; V!(1/5);", "[ [1 2] [3 4], [1 0] [0 1] ] [1 0] [0 1] [5 0] [0 5] [5 0] [0 5]"],
    ["V![7,8,9,10]; V![1..4] eq A; V![R|1,2,3,4] eq A; V!A eq A; V!Matrix(2,2,[7,8,9,10]) eq A;", "[1 2] [3 4] true true true true"],
    ["V!(1/2);", "Runtime error in '!': Illegal coercion"],
    ["V!true;", "Runtime error in '!': Illegal coercion"],
    ["V![1/2,1,1,1];", "Runtime error in '!': Cannot coerce sequence element 1 into the coefficient ring"],
    ["C := V![[1,2],[3,4]]; C eq A, IsOne(C), IsZero(V![[0,6],[0,0]]), Parent(C) eq V, #{C,A}; [A,C]; S := [V|]; Append(~S,C); S;",
      "true false true true 1 [ [1 2] [3 4], [1 2] [3 4] ] [ [1 2] [3 4] ]"],
    ["V![[7,8],[9,-1]]; Parent(Matrix(1,1,[R|1]))![[7]]; Parent(Matrix(2,3,[R|1,2,3,4,5,6]))![[7,8,9],[1,2,3]];", "[1 2] [3 5] [1] [1 2 3] [1 2 3]"],
    ["Y := Parent(Matrix(2,1,[R|1,2])); Y![[1],[8]]; Y![1,2]; Parent(Matrix(2,1,[RealField(5)|1,2]))![[1],[2/3]]; Parent(Matrix(1,2,[R|1,2]))![[1,2]];",
      "[1] [2] [1] [2] [1.0000] [0.66666] [1 2]"],
    ["Y![[1]];", "Runtime error in '!': Sequence argument length (1) should be 2 to be coerced into a matrix or vector"],
    ["Y![[1],[2],[3]];", "Runtime error in '!': Sequence argument length (3) should be 2 to be coerced into a matrix or vector"],
    ["Y![[1,2],[3,4]];", "Runtime error in '!': Cannot coerce sequence element 1 into the coefficient ring"],
    ["Y![{1},{2}];", "Runtime error in '!': Cannot coerce sequence element 1 into the coefficient ring"],
    ["Y![[[1]],[[2]]];", "Runtime error in '!': Cannot coerce element 1 of sequence 1 into the coefficient ring"],
    ["Parent(Matrix(2,1,[RealField(5)|1,2]))![[1,2],[3]];", "Runtime error in '!': Cannot coerce sequence element 1 into the coefficient ring"],
    ["Parent(Matrix(1,2,[R|1,2]))![[1],[2]];", "Runtime error in '!': Cannot coerce sequence element 1 into the coefficient ring"],
    ["Parent(Matrix(1,1,[R|1]))![[1,2]];", "Runtime error in '!': Cannot coerce sequence element 1 into the coefficient ring"],
    ["V![[1,1],[1,1/2]];", "Runtime error in '!': Cannot coerce element 2 of sequence 2 into the coefficient ring"],
    ["V![[1,2],[3]];", "Runtime error in '!': All sequences in sequence must have 2 elements for coercion into this matrix"],
    ["V![[1,2]];", "Runtime error in '!': Sequence argument length (1) should be 2 to be coerced into a matrix or vector"],
    ["V![1,2,3];", "Runtime error in '!': Sequence argument length (3) should be 4 to be coerced into a matrix or vector"],
    ["Q := Parent(Matrix(1,1,[1.5])); Q!2 eq 2, #{Q!2,Matrix(1,1,[2.0])}; Q!(1/2);", "true 1 [0.500000000000000000000000000000]"],
  ]);
});

test("the first matrix or number put into a declared empty collection of matrices over Integers(m) is made one of them, as Magma", () => {
  rows([
    ["R := Integers(6); T := Matrix(1,2,[R|1,0]); U := Parent(T*Transpose(T)); V := Parent(Matrix(1,1,[R|1])); D := Matrix(1,1,[Integers(12)|1]);", ""],
    ["S := [U|]; Append(~S,Matrix(1,1,[7])); S; S[1] in S; D in S;", "[ [1] ] true true"],
    ["S := [U|]; Append(~S,Matrix(Rationals(),1,1,[1])); S[1] in S; S[2] := Matrix(1,1,[8]); S;", "true [ [1], [2] ]"],
    ["S := {U|}; Include(~S,Matrix(1,1,[7])); S; D in S;", "{ [1] } true"],
    ["S := [V|]; Append(~S,7); Append(~S,8); Insert(~S,1,9); S;", "[ [3], [1], [2] ]"],
    ["S := [U|]; Append(~S,1);", "Runtime error in 'Append': Cannot coerce element into the universe"],
    ["S := [U|]; Append(~S,Matrix(1,1,[1/2]));", "Runtime error in 'Append': Cannot coerce element into the universe"],
  ]);
});
