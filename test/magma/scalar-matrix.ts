// Magma rows: integer scalars in collections of square matrices.
import { spawnSync } from "node:child_process";
import { test, assert, WALL, CLI } from "./_shared";

function session(lines: string[], heap: string[] = []) {
  const r = spawnSync(process.execPath, [...heap, CLI, "--magma"], {
    input: lines.join("\n") + "\n", encoding: "utf8", timeout: WALL(60000),
  });
  assert.equal(r.status, 0, r.stdout + r.stderr);
  return r.stdout;
}

test("scalar matrices and failed coercions in one Magma 2.18-5 session", () => {
  const out = session([
    "A:=Matrix([[0,1],[1,0]]); #{1,A,A^2};",
    "A3:=Matrix([[-1]]); A3 in [1,A3]; 1 in {Matrix([[1]])};",
    "1/2 in Parent(Matrix(GF(3),[[1]]));",
    "#{1,Sym(2)!(1,2)};",
    "1 in Parent(Matrix(GF(3),[[1]]));",
  ]);
  assert.equal(out, [
    "2", "true", "true", "",
    ">> 1/2 in Parent(Matrix(GF(3),[[1]]));",
    "       ^",
    "Runtime error in 'in': Bad argument types", "", "",
    ">> #{1,Sym(2)!(1,2)};",
    "    ^",
    "Runtime error in { ... }: Cannot coerce argument 2 into the universe", "",
    "true", "",
  ].join("\n"));
});

test("integers enter the matrix algebra before lookup, counting and comparison in either order", () => {
  const lines: string[] = [];
  for (const ring of ["Integers()", "Rationals()", "GF(3)"]) {
    // In GF(3), both 4 and -2 must become the identity.
    lines.push(
      `A := Matrix(${ring}, [[0,1],[1,0]]); I := A^2; k := ${ring === "GF(3)" ? 4 : 1};`,
      "S := [k,A]; T := [A,k]; U := Parent(A);",
      "print Universe(S) eq U, Universe(T) eq U, Parent(S[1]) eq U, Parent(T[2]) eq U;",
      "print S eq [I,A], T eq [A,I], S eq T, A in S, k in T, k notin [A];",
      "print Index(S,I), Position(T,I), Index(T,k), Position(S,A);",
      "print #Include(S,I), Exclude(T,1) eq [A], #Include({k,A},I), Exclude({A,k},I) eq {A};",
      "print #{k,A,I}, {I,A} eq {A,k}, k in {I}, 0 notin {I}, Universe({k,A}) eq U;",
      "J := {@A,k,I@}; print #J, Index(J,1), Position(J,I), J[2] eq I, k in J;",
      "M := {*I,A,I*}; print #M, M eq {*A,I,I*}, Exclude(M,1) eq {*A,I*}, #Include(M,1);",
      "print {k} eq {I}, [I] eq [k], {*I,I*} eq {*k,1*}, {k,1} eq {I};",
    );
  }
  lines.push(
    "print #{-2,4,I}, -2 in {I}, 3 in {0*A}, #Exclude({I},4);",
    "B := Matrix(Rationals(),[[1/2]]); print #{1,B,2*B}, Type([1,B][1][1,1]), 1/2 in Parent(B);",
  );
  const expected = [
    "true true true true", "true true false true true true", "1 2 2 2",
    "2 true 2 true", "2 true true true true", "2 2 2 true true", "3 true true 4", "true true true true",
  ].join("\n") + "\n";
  // ({4, 1} eq {I} is false: two elements against one, though both are I modulo 3)
  const modulo = expected.replace(/true\n$/, "false\n");
  assert.equal(session(lines), expected.repeat(2) + modulo + "1 true true 0\n2 FldRatElt true\n");
});

test("Magma 2.18-5 counts a scalar and its matrix once but keeps homogeneous repetitions", () => {
  const out = session([
    "A:=Matrix([[0,1],[1,0]]); I:=A^2;",
    "M := {*1,I*}; M; Universe(M); #M; Multiplicity(M, I); Multiplicity(M, 1);",
    "N := {*I,I*}; N; M eq N;",
    "{*1,A*} eq {*I,A*};",
    "{* 1, 1 *} eq {* I, I *};",
    "print Multiplicity(N,I), Multiplicity({*1,1*},1), #Include(M,1), #Exclude(M,I);",
  ]);
  assert.equal(out, [
    "{*", "    [1 0]", "    [0 1]", "*}",
    "Full Matrix Algebra of degree 2 over Integer Ring", "1", "1", "1",
    "{*", "    [1 0]", "    [0 1]^^2", "*}",
    "false", "true", "true", "2 2 2 0", "",
  ].join("\n"));
});

test("mixed matrix multisets refuse, after an integer, different elements that become one matrix", () => {
  const out = session([
    "A:=Matrix([[0,1],[1,0]]); I:=A^2;",
    "#{*1,4,Matrix(GF(3),[[2]])*};", "#{*1,A,I*};", "#{*1,1,I*};",
    "#{*1,Matrix(Rationals(),[[1]])*};", "#{*A,1,1*}, #{*I,1*}, #{*1,1,A*};", "#{*1,Matrix(GF(3),[[1]])*};",
    '"continued";',
  ]).replace(/\s+/g, " ");
  assert.equal(out.match(/this mixture of integers and matrices in a multiset is not supported yet/g)?.length, 5, out);
  assert.match(out, / 3 2 3 /);
  assert.match(out, /continued $/);
});

test("Magma 2.18-5 points to the set when a rectangular matrix cannot share an integer universe", () => {
  const out = session(["R:=Matrix([[1,2]]); #{1,R};", "#{R,R};"]);
  assert.equal(out, [
    "", ">> R:=Matrix([[1,2]]); #{1,R};",
    "                        ^",
    "Runtime error in { ... }: Cannot coerce argument 2 into the universe", "",
    "1", "",
  ].join("\n"));
});

test("mixed literals refuse non-square matrices and incompatible permutations, then continue", () => {
  const out = session([
    "R := Matrix([[1,2]]);", "[1,R];", "#{R,1};", "#{1,2,R};", "1 in {R};",
    "F := Matrix(GF(3),[[1,2]]);", "#{F,1};",
    "p := Sym(3)!(1,2);", "#{p,1};", "#{@1,2,p@};", "#{*p,1*};", "[1,p];",
    '"continued";',
  ]).replace(/\s+/g, " ");
  assert.match(out, /this mixture of integers and matrices is not supported yet/);
  assert.match(out, /'in': No valid universe containing all elements/);
  assert.equal(out.match(/Cannot coerce argument 2 into the universe/g)?.length, 4, out);
  assert.equal(out.match(/Cannot coerce argument 3 into the universe/g)?.length, 2, out);
  assert.match(out, /No valid universe containing all elements continued /);
});

test("scalar promotion checks the total dense entries before materializing matrices", () => {
  const out = session([
    "A := Matrix(Integers(),32,32,[0 : i in [1..1024]]);",
    "S := [i eq 1 select A else i : i in [1..1000]];",
    "C := Matrix(GF(3),32,32,[0 : i in [1..1024]]);",
    "T := {i eq 1 select C else i : i in [1..1000]};",
    '"continued";',
  ], ["--max-old-space-size=512"]).replace(/\s+/g, " ");
  assert.equal(out.match(/A collection of more than \d+ elements/g)?.length, 2, out);
  assert.match(out, /continued $/);
});

test("Magma 2.18-5 preserves matrix universes, multiplicities and comparison lengths", () => {
  const out = session([
    "I:=Matrix([[1]]); 1 in Seqset([1,I]);",
    "M:={*1,I*}; N:={*I,I*}; print M eq N, #{M,N}, {M} eq {N};",
    "A:=Matrix(Integers(),32,32,[0:i in [1..1024]]); [A] eq [i:i in [1..1000]];",
    "print {1..1} eq {I}, Seqset([1]) eq {I}, {1} eq {I};",
    "[1..1] eq [Matrix(GF(3),[[1]])];",
    "F:=GF(3); J:=Matrix(F,[[1]]); #{1,F!1,J}; #{1,J,F!1};",
    "K:=Include({@1,J@}[[]],4); print Type(K[1]), 4 in K;",
    "Multiplicity({*J,J*},1);",
  ]);
  assert.equal(out, "true\nfalse 2 false\nfalse\ntrue true true\ntrue\n1\n1\nAlgMatElt true\n2\n");
});

test("matrix collection comparisons handle other orders, integer results and collisions modulo p", () => {
  const out = session([
    "F:=GF(3); J:=Matrix(F,[[1]]);",
    "print #{F!1,J,1}, #{F!1,1,J}, #{J,1,F!1}, #{J,F!1,1};",
    "print [J] eq [1..1], Divisors(1) eq [J], {J} eq Seqset([4]), {J} eq {4};",
    "print 4 in Seqset([J]), F!1 in {J}, Multiplicity({*J,J*},4), Multiplicity({*J,J*},2);",
    "print #{ {*1,2,1*}, {*2,1,2*}, {*2,1,1*} };",
  ]);
  assert.equal(out, "1 1 1 1\ntrue true true true\ntrue true 2 0\n2\n");
});

test("multiset hashes use the same counted keys as nested sets", () => {
  const py = [
    "import _magma as m",
    "for s in (m._mset([1]), m._mset([1,1]), m._mset([1,2,1])):",
    "    print(hash(s) == hash(m._key(s)))",
  ].join("\n");
  const r = spawnSync(process.execPath, [CLI, "-c", py], { encoding: "utf8", timeout: WALL(60000) });
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.equal(r.stdout, "True\nTrue\nTrue\n");
});

const SETUP = [
  "A:=Matrix(2,2,[1,2,3,4]); I:=A^0; S:={1,A}; B:=Matrix(Rationals(),2,2,[1/2,0,0,1]);",
  "J:=Matrix(GF(3),[[1]]); G:=Matrix(GF(5),2,2,[1,2,3,4]); H:=Matrix(GF(5),2,2,[1,1,0,1]);",
];

/** Each row's input, and Magma 2.18-5's output for it. */
function rows(table: [string, string][]) {
  const out = session([...SETUP, ...table.map(([code]) => `print "@"; ${code}`)]).split("@\n").slice(1);
  assert.deepEqual(table.map(([code], k) => [code, out[k].trim().split(/\s+/).join(" ")]), table);
}

test("join and cat put both operands into the matrix algebra, as Magma 2.18-5", () => {
  rows([
    ["#(S join {1}); S join {1} eq S; #({1} join S); #(S join {1,2}); #(S join {1..3});", "2 true 2 3 4"],
    ["T:=S; T join:= {1}; #T; T:={1}; T join:= S; #T;", "2 2"],
    ["#(&join[{1},{A},{1,A}]); #(&join[{1},{2},{A}]);", "2 3"],
    ["#({@1,A@} join {@1@}); #({@1@} join {@1,A@}); Type(({@3@} join {@A@})[1]);", "2 2 AlgMatElt"],
    ["#Seqset([1,A] cat [1]); #Seqset([1] cat [1,A]);", "2 2"],
    ["T:=[1,A]; T cat:= [1,2]; #Seqset(T); T:=[1..2]; T cat:= [A]; Type(T[1]);", "3 AlgMatElt"],
    ["#Seqset(&cat[[1],[A],[1,A]]); Type((&cat[[1],[2],[A]])[1]);", "2 AlgMatElt"],
    ["Universe({1} join {2*A}) eq Parent(A); Universe([1/2] cat [A]) eq Parent(B);", "true true"],
    ["#({I} join {B^0}); #({I} join {1/1}); Type(([A] cat [B])[1][1,1]);", "1 1 FldRatElt"],
    ["T:=S meet {}; Include(~T,2); Type(Setseq(T)[1]); T:={} diff S; Include(~T,2); Type(Setseq(T)[1]);", "RngIntElt RngIntElt"],
    ["T:={} sdiff {A}; Exclude(~T,A); Include(~T,2); Type(Setseq(T)[1]); T:={I} diff S; Include(~T,2); Type(Setseq(T)[1]);", "AlgMatElt AlgMatElt"],
    ["#({} join {A}); Universe(({A} diff {A}) join {1}) eq Parent(A);", "1 true"],
    ["#({1,2} meet S); #({1,2} diff S); #({1,2} sdiff S); {1} subset S; {1,2} subset S;", "1 1 2 true false"],
    ["#({J} join {1,4}); #({1,4} join {J}); #({J} join {1..5}); #({@1,4@} join {@J@}); #([1,4] cat [J]);", "1 1 3 1 3"],
    ["#({J} meet {1,4}); #({J} diff {1,4}); #({1,4,2} diff {J}); #({1,4} sdiff {2*J});", "1 0 1 2"],
    ["#({G,H} join {G}); #({G,H} meet {G}); #({G,H} sdiff {G}); {G} subset {G,H};", "2 1 1 true"],
    ["#({*1,1*} join {*I*}); #({*A,I*} join {*1,2*}); #({*1,2*} meet {*I*}); #({*1,1*} diff {*I*});", "3 4 1 1"],
    ["#({A} join {GF(5)|1}); [GF(5)|2] cat [G] eq [2,G];", "2 true"],
  ]);
});

test("rational matrices and fractions widen the universe of a literal to the rationals", () => {
  rows([
    ["Universe([A,B]) eq Parent(B); Universe([1/2,A]) eq Parent(B); Universe({A,B}) eq Parent(B);", "true true true"],
    ["Universe([A,1,1/2]) eq Parent(B); Type([A,B][1][1,1]); Type([A,1/2][1][1,1]);", "true FldRatElt FldRatElt"],
  ]);
});

test("Magma 2.18-5 reduces integer matrices into the algebra over a finite field", () => {
  rows([
    ["#{G,A}; #{A,G}; Universe([A,G]) eq Parent(G); [A] cat [G] eq [G,G]; #({G} join {A});", "1 1 true true 1"],
    ["A in {G}; G in [A]; H in {A}; {A} eq {G}; #{*G,A*}; Append([G],A) eq [G,G];", "true true false true 2 true"],
    ["K:=Matrix(GF(3),[[2]]); L:=Matrix([[2]]); K in {L}; K in {-1,L}; K in [-1,L]; K in {Matrix([[-1]])};", "true true true false"],
    ["Matrix([[-1]]) in {K}; -L in {K};", "true false"],
  ]);
});

test("collections of different lengths are unequal before their elements meet modulo p, as in Magma 2.18-5", () => {
  rows([
    ["{J} eq {1,4}; {1,4} eq {J}; {J,2*J,0*J} eq {1..5}; {@J@} eq {@1,4@}; {J} ne {1,4};", "false false false false true"],
    ["{J,2*J} eq {4,5}; {J,2*J} eq {1,4}; {1,4} subset {J}; {4} subset {J}; [J,J] eq [1,4];", "true false false true true"],
    ["{*J*} eq {*4*}; {*J,J*} eq {*4,4*}; {*1,4*} eq {*J,J*};", "true true true"],
    ["{*J,2*J*} eq {*1,2*}; {*J,2*J*} eq {*2*J,J*}; {*J,2*J*} eq {*1,1*};", "true true false"],
    ["#{*1,A,A^1*}; Sort([[2,1],[1,5]]); Sort([[A],[1]]) eq [[1],[A]];", "3 [ [ 1, 5 ], [ 2, 1 ] ] true"],
  ]);
});

test("multisets of matrices with equal counts modulo p are equal in either order (Magma 2.18-5: false in this one)", () => {
  // (design/magma-deviations.md)
  rows([["{*J,J*} eq {*1,4*};", "true"]]);
});

test("matrices over the integers and the rationals are ordered by their entries, as in Magma 2.18-5", () => {
  rows([
    ["X:=[2,3,A]; X[1] gt 1; X[1] lt 3; X[2] gt X[1]; X[1] le 1;", "true true true false"],
    ["A gt 1; 1 gt A; I ge I; A gt 2*I; -A lt A; B gt 1; 1/2 lt B; A gt 1/2;", "true false true false true false true true"],
    ["Matrix(1,3,[0,1,2]) lt Matrix(1,3,[0,2,-1]); Matrix(3,1,[1,0,0]) lt Matrix(3,1,[1/2,5,5]);", "true false"],
    ["[A] gt [1]; [2] gt [A]; <A,1> gt <I,2>;", "true true true"],
    ["Sort([1,A,0]) eq [0,1,A]; m,k:=Max([2,3,A][[1,2]]); m eq 3, k; Max({I,2*I}) eq 2;", "true true 2 true"],
  ]);
});

test("a matrix is no range endpoint, in Magma 2.18-5's words", () => {
  const out = session([
    "X:=[2,Matrix(2,2,[1,2,3,4])];", "[1..X[1]];", "[X[1]..3];", "{1..X[1]};", "[1..Vector([1,2])];",
    '[1.."a"];', "[1..Sym(3)!(1,2)];", "[1..GF(5)!2];", "[1..Integers(5)!2];",
  ]);
  assert.equal(out.match(/Runtime error in \[ \.\.\. \]: Sequence range does not consist of integers/g)?.length, 5, out);
  assert.equal(out.match(/Runtime error in \{ \.\.\. \}: Set range does not consist of integers/g)?.length, 1, out);
  assert.equal(out.match(/^\[ 1 \.\. 2 \]$/gm)?.length, 2, out);
});

test("sdiff and subset of multisets count multiplicities, as Magma 2.18-5", () => {
  rows([
    ["#({*1,2*} sdiff {*2,0,2,2*}); #({*1,1,2*} sdiff {*1*}); #({*G,G*} sdiff {*G,1,H*});", "4 2 3"],
    ["{*1,1,2*} subset {*1,2,3,4*}; {*1,1*} subset {*1,1,2*}; {*1,1*} subset {*I,2*I*};", "false true false"],
  ]);
});
