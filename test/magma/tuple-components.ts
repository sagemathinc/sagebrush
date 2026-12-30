// Magma rows: products, tuples' components, modules of matrices as elements, Eltseq of numbers (each value is Magma
// 2.18-5's).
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
  const said = (p: string) => p.replace(/^In file [^]*?\n\s*\^\n/gm, "").replace(/^>> .*\n\s*\^\n/gm, "").replace(/\s+/g, " ").trim();
  list.forEach(([stmt, out], i) => assert.equal(said(parts[i]), out, stmt));
};

test("membership in the cartesian product of a universe (#18852)", () => {
  rows([
    ["R<t> := PolynomialRing(GF(7)); U := Universe(Roots(t^2+1)); <GF(7)!2,1> in U; <2,1> in U; <2,1> notin U;", "true true false"],
    ["<1,2,3> in U;", "Runtime error in 'in': Arguments have no covering structure"],
    ["3 in U;", "Runtime error in 'in': Bad argument types"],
    ["<1/2,1> in U;", "Runtime error in 'in': Arguments have no covering structure"],
    ["<1,1/2> in U;", "false"],
    ["<\"a\",1> in U;", "Runtime error in 'in': Arguments have no covering structure"],
    ["U := Universe([<1,2>]); <2/1,1> in U;", "true"],
    ["<1/2,1> in U;", "false"],
    ["f := map<U -> Integers() | x :-> x[1]+x[2]>; f(<3,4>);", "7"],
  ]);
});

test("a component written into a tuple goes into that component's structure (#18853)", () => {
  rows([
    ["R<t> := PolynomialRing(GF(7)); S := Roots(t-1); S[1][1] := 9; S; S[1][1] eq 2;", "[ <2, 1> ] true"],
    ["S := [<1/2,1>]; S[1][1] := 3; Type(S[1][1]); S[1][2] := 1/2;", "FldRatElt Runtime error in :=: New component not in cartesian product"],
    ["S;", "[ <3, 1> ]"],
    ["t := <1/2,1>; t[1] := 3; Type(t[1]); t[2] := 1/2;", "FldRatElt Runtime error in :=: New component not in cartesian product"],
    ["t[1] := 1/3; t;", "<1/3, 1>"],
    ["t := <1,2>; t[1] := 4/2; Type(t[1]); t[1] := true;", "RngIntElt Runtime error in :=: New component not in cartesian product"],
    ["t := <1,\"a\">; t[2] := \"b\"; t; t[2] := 3;", "<1, \"b\"> Runtime error in :=: New component not in cartesian product"],
    ["t := <[1/2],2>; t[1] := [1]; Universe(t[1]); t[1][1] := 3; Type(t[1][1]);", "Rational Field FldRatElt"],
    ["t := <[1],2>; t[1] := [1/2];", "Runtime error in :=: New component not in cartesian product"],
    ["t := <1.5,1>; t[1] := 2; Type(t[1]);", "FldReElt"],
    ["t := <{1},1>; t[1] := {2}; t; t[1] := 3;", "<{ 2 }, 1> Runtime error in :=: New component not in cartesian product"],
    ["L := [* <1/2,1> *]; L[1][1] := 3; Type(L[1][1]);", "FldRatElt"],
    ["F := Factorization(12); F[1][1] := 4; F; F[1][1] := 1/2;", "[ <4, 2>, <3, 1> ] Runtime error in :=: New component not in cartesian product"],
    ["t := <1,2>; t[3] := 1;", "Runtime error in :=: Tuple index out of range"],
    ["G := Sym(3); t := <G!(1,2),1>; t[1] := G!(1,3); t; t[1] := 1; t;", "<(1, 3), 1> <Id(G), 1>"],
    ["t := <Integers(),1>; t[1] := Rationals();", "Runtime error in :=: New component not in cartesian product"],
    ["K<w> := QuadraticField(5); t := <w,1>; t[1] := 2; Type(t[1]); t[1] := w+1; t;", "FldQuadElt <w + 1, 1>"],
    ["t := <1,<1/2,3>>; t[2][1] := 4; t; Type(t[2][1]);", "<1, <4, 3>> FldRatElt"],
  ]);
});

test("a module of matrices is in a sequence that holds it (#18961)", () => {
  rows([
    ["A := Matrix(Rationals(),1,2,[1,2]); L := Parent(A*Transpose(A)); D := [L]; D[1] in D; L eq Parent(A*Transpose(A)); #{L,Parent(A*Transpose(A))}; f := map< D -> Integers() | x :-> 5 >; f(D[1]);", "true true 1 5"],
    ["Index(D,L); L in {L}; L eq L;", "1 true true"],
  ]);
});

test("Eltseq of an integer and of a rational (#18799)", () => {
  rows([
    ["Eltseq(12); Universe(Eltseq(12)); Eltseq(-3); Eltseq(0);", "[ 12 ] Integer Ring [ -3 ] [ 0 ]"],
    ["Eltseq(1/2); Universe(Eltseq(3/1));", "[ 1/2 ] Rational Field"],
    ["Eltseq(1.5);", "Runtime error in 'Eltseq': Bad argument types Argument types given: FldReElt"],
    ["Eltseq({1,2});", "Runtime error in 'Eltseq': Bad argument types Argument types given: SetEnum[RngIntElt]"],
    ["Eltseq(<1,2>);", "Runtime error in 'Eltseq': Bad argument types Argument types given: Tup"],
    ["Eltseq(Integers(6)!4);", "Runtime error in 'Eltseq': Bad argument types Argument types given: RngIntResElt"],
  ]);
});

test("a replaced component keeps its structure: factorizations, declared universes, vectors, matrices, permutations (#18853)", () => {
  rows([
    ["t := <Factorization(12),1>; t[1] := t[1]; Type(t[1]); Divisors(t[1]); t[1] := [<5,1>]; Type(t[1]);", "RngIntEltFact [ 1, 2, 3, 4, 6, 12 ] RngIntEltFact"],
    ["R := Integers(6); t := <[R|],1>; t[1] := [R|2]; t; Universe(t[1]);", "<[ 2 ], 1> Residue class ring of integers modulo 6"],
    ["V := VectorSpace(Rationals(),2); t := <[V|],1>; t[1] := [V.1]; t;", "<[ (1 0) ], 1>"],
    ["P<x> := PolynomialRing(GF(7)); t := <[P|],1>; t[1] := [x]; t; t[1] := [3]; Type(t[1][1]);", "<[ x ], 1> RngUPolElt"],
    ["W := {1,2}; t := <[W|1],1>; t[1] := [3];", "Runtime error in :=: New component not in cartesian product"],
    ["t[1] := [2]; t; Universe(t[1]);", "<[ 2 ], 1> { 1, 2 }"],
    ["C := Matrix(GF(3),2,2,[0,0,0,0]); t := <[C],1>; t[1] := [1,2]; t[1];", "[ [1 0] [0 1], [2 0] [0 2] ]"],
    ["t := <V.1,1>; t[1] := Vector([1,2,3]);", "Runtime error in :=: New component not in cartesian product"],
    ["t[1] := Vector([1,2]); BaseRing(t[1]); t;", "Rational Field <(1 2), 1>"],
    ["t := <Vector([1,2]),1>; t[1] := Vector([1/2,1]);", "Runtime error in :=: New component not in cartesian product"],
    ["t := <Matrix(Rationals(),1,1,[1]),1>; t[1] := Matrix(Integers(),1,1,[2]); BaseRing(t[1]);", "Rational Field"],
    ["A := Matrix(Rationals(),1,2,[1,2]); B := A*Transpose(A); t := <B,1>; t[1] := 3;", "Runtime error in :=: New component not in cartesian product"],
    ["t[1] := Matrix(Rationals(),1,1,[7]); Type(t[1]);", "ModMatFldElt"],
    ["t := <Matrix(Rationals(),2,2,[1,2,3,4]),1>; t[1] := 3; Type(t[1]); t[1];", "AlgMatElt [3 0] [0 3]"],
    ["Q<y> := PolynomialRing(Rationals()); p := Q!1; U := Universe(Roots(y-1)); <p,1> in U; <y,1> in U; <Q!(1/2),1> in Universe([<1,1>]);", "true false false"],
    ["t := <1/2,1>; t[1] := p; Type(t[1]); t[1] := y;", "FldRatElt Runtime error in :=: New component not in cartesian product"],
    ["S := [<B,1>]; U := Universe(S); S[1] in U; f := map<U -> Integers() | x :-> x[2]>; f(S[1]);", "true 1"],
    ["<3,1> in U;", "Runtime error in 'in': Arguments have no covering structure"],
    ["<B,1> in Universe([<1/2,1>]);", "Runtime error in 'in': Arguments have no covering structure"],
    ["G := Sym(3); Eltseq({G.1});", "Runtime error in 'Eltseq': Bad argument types Argument types given: SetEnum[GrpPermElt]"],
    ["t := <<G.1,1>,1>; t[1] := <1,1>; t;", "<<Id(G), 1>, 1>"],
    ["t := <[G.1],1>; t[1] := [1]; t;", "<[ Id(G) ], 1>"],
    ["t := <[],1>; t[1] := [1/2];", "Runtime error in :=: New component not in cartesian product"],
    ["t := <[1,2],1>; t[1] := [1..3]; t;", "<[ 1 .. 3 ], 1>"],
    ["t := <[1],1>; t[1] := [Integers(6)|2]; Universe(t[1]);", "Integer Ring"],
  ]);
});

test("a replaced component of a subspace, a module's product or a null sequence", () => {
  rows([
    ["V := VectorSpace(GF(7),2); W := sub<V|V.1>; t := <W.1,1>; #Parent(t[1]); t[1] := 0; #Parent(t[1]); t[1] := V![3,0]; t; #Parent(t[1]);", "7 7 <(3 0), 1> 7"],
    ["t[1] := V![0,1];", "Runtime error in :=: New component not in cartesian product"],
    ["t[1] := [2,0]; t; #Parent(t[1]); t[1] := [0,1];", "<(2 0), 1> 7 Runtime error in :=: New component not in cartesian product"],
    ["t := <V.1,1>; t[1] := W.1; #Parent(t[1]);", "49"],
    ["A := Matrix(Rationals(),1,2,[1,2]); B := A*Transpose(A); U := Universe([<B,1>]); x := U!<Matrix(Rationals(),1,1,[3]),1>; Type(x[1]);", "ModMatFldElt"],
    ["S := [<B,1>]; S[1] := <3,1>;", "Runtime error in :=: Sequence mutation failed"],
    ["t := <<[],1>,2>; t[1] := <[1/2],1>;", "Runtime error in :=: New component not in cartesian product"],
    ["t := <[[]],1>; t[1] := [[1]];", "Runtime error in :=: New component not in cartesian product"],
    ["t[1] := [[],[]]; #t[1];", "2"],
    ["t := <[[],[1]],1>; t[1] := [[2]]; #t[1];", "1"],
    ["t := <[[1],[]],1>; t[1] := [[2],[],[3]]; #t[1];", "3"],
    ["D := Matrix(Rationals(),2,2,[0,0,0,0]); U := Universe([<D,1>]); t := <[U|],1>; t[1] := [<i,1> : i in [1..2]]; t[1][2][1];", "[2 0] [0 2]"],
  ]);
});

test("scalars that become matrices in a tuple's sequence are bounded together", () => {
  const src = "C := Matrix(GF(3),32,32,[0 : i in [1..1024]]); t := <[C],1>; t[1] := [1..1000];\nD := Matrix(Rationals(),32,32,[0 : i in [1..1024]]); u := <[[D]],1>; u[1] := [[1..500],[1..500]];\nU := Universe([<D,1>]); w := <[U|],1>; w[1] := [<i,1> : i in [1..1000]];\n#t[1]; #u[1]; #w[1];\n";
  const r = spawnSync(process.execPath, ["--max-old-space-size=512", CLI, "--magma"], { input: src, encoding: "utf8", timeout: WALL(120000) });
  const said = (r.stdout + r.stderr).replace(/\s+/g, " ");
  assert.equal(said.match(/Not enough memory for this computation/g)?.length, 3, said);
  assert.match(said, /1 1 0 ?$/);
});
