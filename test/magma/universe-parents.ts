// Magma rows: what one collection, map or tuple does to elements of several parents (subspaces' vectors, orders'
// elements, tuples of numbers beside finite fields or matrices): each value is Magma 2.18-5's.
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

test("an element of a maximal order is a unit when its inverse is in the order", () => {
  rows([
    ["O := MaximalOrder(QuadraticField(2)); [IsUnit(x) : x in [O|2,1,-1,0]];", "[ false, true, true, false ]"],
    ["K<a> := QuadraticField(2); [IsUnit(x) : x in [O|1+a,3+2*a,3+a,a]]; IsUnit(K!2); IsUnit(a);", "[ true, true, false, false ] true true"],
    ["K<z> := CyclotomicField(5); O := MaximalOrder(K); [IsUnit(x) : x in [O|z,1+z,1-z,2]];", "[ true, true, false, false ]"],
    ["K<a> := NumberField(PolynomialRing(Rationals())![-2,0,0,1]); O := MaximalOrder(K); S := [O|a-1,a,a+1,a^2+a+1]; [IsUnit(x) : x in S]; IsUnit(S[1]*S[2]); IsUnit(S[1]^2);", "[ true, false, false, true ] false true"],
  ]);
});

test("a subspace as the universe of a collection", () => {
  rows([
    ["V := VectorSpace(GF(3),3); H := sub<V|V.1>; S := [H|V.1,2*V.1]; [Dimension(Parent(v)) : v in S]; Universe(S) eq H;", "[ 1, 1 ] true"],
    ["T := [H|V.2]; T := [H|1];", "Runtime error in [ ... ]: Coerce failed for sequence element Runtime error in [ ... ]: Coerce failed for sequence element"],
    ["[H|v : v in [V.1,2*V.1]]; [H|0]; [H|[2,0,0]];", "[ (1 0 0), (2 0 0) ] [ (0 0 0) ] [ (2 0 0) ]"],
    ["Append(~S,V.2); #S; Append(~S,V.1); #S; Dimension(Parent(S[3]));", "Runtime error in 'Append': Cannot coerce element into the universe 2 3 1"],
    ["S[1] := V.2; S[1] := 2*V.1; S; Dimension(Parent(S[1]));", "Runtime error in :=: Sequence mutation failed [ (2 0 0), (2 0 0), (1 0 0) ] 1"],
    ["V.2 in S; V.1 in S; Index(S,V.1); S eq [2*V.1,2*V.1,V.1];", "false true 3 true"],
    ["S := [H|]; Append(~S,V.1); Dimension(Parent(S[1])); Append(~S,V.2); #S;", "1 Runtime error in 'Append': Cannot coerce element into the universe 1"],
    ["K := NullSpace(Matrix(Rationals(),3,1,[1,1,1])); W := VectorSpace(Rationals(),3); S := [K|W.1-W.2]; Dimension(Parent(S[1])); [K|W.1];", "2 Runtime error in [ ... ]: Coerce failed for sequence element"],
  ]);
});

test("vectors of two subspaces are in their full space", () => {
  rows([
    ["V := VectorSpace(GF(3),3); H := sub<V|V.1>; K := sub<V|V.2>; S := [H.1,K.1]; Dimension(Universe(S)); [Dimension(Parent(v)) : v in S];", "3 [ 3, 3 ]"],
    ["Dimension(Universe([H.1])); Dimension(Universe([H.1,V.2])); Dimension(Universe([V.2,H.1])); Dimension(Universe([H.1,H.1]));", "1 3 3 1"],
    ["S := [H.1]; Append(~S,K.1); Append(~S,V.1); #S; Dimension(Parent(S[2]));", "Runtime error in 'Append': Cannot coerce element into the universe 2 1"],
    ["S := [<H.1,1>,<K.1,1>]; Dimension(Parent(S[1][1])); S := [[H.1],[K.1]]; Dimension(Parent(S[1][1]));", "3 3"],
    ["t := <H.1,1>; t[1] := K.1; t[1] := 2*V.1; t; Dimension(Parent(t[1]));", "Runtime error in :=: New component not in cartesian product <(2 0 0), 1> 1"],
    ["[H.1] cat [K.1]; Dimension(Universe([H.1] cat [K.1])); K.1 in [H.1]; [H.1] eq [V.1];", "[ (1 0 0), (0 1 0) ] 3 false true"],
    ["[H.1,VectorSpace(GF(3),2).1];", "Runtime error in [ ... ]: No valid universe containing all elements"],
    ["K := NullSpace(Matrix(Rationals(),3,1,[1,1,1])); L := NullSpace(Matrix(Rationals(),3,1,[1,0,0])); Dimension(Universe([K.1,L.1])); Dimension(Universe([K.1,K.2])); S := [K.1]; Append(~S,L.1); #S;", "3 2 Runtime error in 'Append': Cannot coerce element into the universe 1"],
    ["[VectorSpace(Rationals(),2).1,RSpace(Integers(),2).1];", "Runtime error in [ ... ]: No valid universe containing all elements"],
  ]);
});

test("a map on a subspace is given the subspace's vectors", () => {
  rows([
    ["V := VectorSpace(GF(2),2); H := sub<V|V.1>; f := map<H -> Integers() | v :-> Dimension(Parent(v))>; f(V.1); f(H.1); f([V.1]); f([1,0]); V.1@f;", "1 1 [ 1 ] 1 1"],
    ["f(V.2);", "Runtime error in map application: Element is not in the domain of the map"],
    ["g := map<H -> V | v :-> v, w :-> w>; Dimension(Parent(V.1@@g)); V.2@@g;", "1 Runtime error in '@@': Element is not in the codomain of the map"],
  ]);
});

test("the sequence of a subspace's generators is that of its generators", () => {
  rows([
    ["V := VectorSpace(GF(3),3); W<[w]> := sub<V|2*V.1,V.1,V.1+V.2>; w; w[1] eq W.1; Parent(w[1]) eq W; Dimension(Universe(w));", "[ (2 0 0), (1 0 0), (1 1 0) ] true true 2"],
    ["Basis(W); U<[u]> := sub<V|>; #u;", "[ (1 0 0), (0 1 0) ] 0"],
    ["K<[k]> := NullSpace(Matrix(Rationals(),3,1,[1,1,1])); k; Universe(k) eq K;", "[ ( 1 0 -1), ( 0 1 -1) ] true"],
  ]);
});

test("numbers in a set's tuples and sequences go into the ring of their place", () => {
  rows([
    ["S := {<GF(2)!1,1>,<3,1>}; #S; <3,1> in S; <1,1> in S; <2,1> in S; <3,2> in S; <3,1> notin S;", "1 true true false false false"],
    ["S := {<GF(5)!1,1>}; <1/6,1> in S; <1/2,1> in S; <6,1/2> in S; <6,2/2> in S; <1/5,1> in S;", "true false false true Runtime error in 'in': No valid universe containing all elements"],
    ["<true,1> in S;", "Runtime error in 'in': No valid universe containing all elements"],
    ["{<6,1>} subset S; {<6,1>} eq S; #(S join {<6,1>}); {<6,1>} meet S; #(S diff {<6,1>});", "true true 1 { <1, 1> } 0"],
    ["<7,1> in {<Integers(6)!1,1>}; <1/5,1> in {<Integers(6)!1,1>}; [7] in {[Integers(6)|1]}; <1/2,1> in {<Integers(6)!1,1>};", "true false true Runtime error in 'in': No valid universe containing all elements"],
    ["[3] in {[GF(2)|1]}; {3,5} in {{GF(2)|1}}; <3,<5,2>> in {<GF(2)!1,<GF(3)!2,2>>}; <3,1> in {@<GF(2)!1,1>@}; <3,1> in {*<GF(2)!1,1>*}; <3,1> in [<GF(2)!1,1>];", "true true true true true true"],
  ]);
});

test("a number at a residue's, a field element's or a matrix's place, looked up by in and Index", () => {
  rows([
    ["T := [<GF(5)!1,1>]; Index(T,<6,1>); Index(T,<1/6,1>); Index(T,<2,1>); Position(T,<6,1>); Index({@<GF(5)!1,1>@},<6,1>);", "1 1 0 1 1"],
    ["Index(T,<1/5,1>);", "Runtime error in 'Index': Cannot coerce element into the universe"],
    ["Index(T,<true,1>);", "Runtime error in 'Index': Cannot coerce element into the universe"],
    ["Index(T,<1>);", "Runtime error in 'Index': Cannot coerce element into the universe"],
    ["<1,1,1> in T;", "Runtime error in 'in': No valid universe containing all elements"],
    ["T := [<Integers(6)!1,1>]; Index(T,<7,1>); Index(T,<1/2,1>);", "1 Runtime error in 'Index': Cannot coerce element into the universe"],
    ["T := [<IdentityMatrix(Integers(),2),1>]; Index(T,<1,1>); Index(T,<1/2,1>);", "1 Runtime error in 'Index': Cannot coerce element into the universe"],
    ["Index([<1,1>],<IdentityMatrix(Integers(),2),1>);", "Runtime error in 'Index': Cannot coerce element into the universe"],
    ["[1..2] in {[GF(5)|1,2]}; [6,1/2] in [[GF(5)|1,3]]; [[6]] in {[[GF(5)|1]]}; <3> in {<GF(9)!0>}; <[1],1> in {<[GF(5)|1],1>}; {@6@} in {{GF(5)|1}};", "true true true true true false"],
    ["[1] in [[IdentityMatrix(Integers(),2)]]; [1/2] in [[IdentityMatrix(Integers(),2)]]; <GF(5)!1> in {<1>}; <GF(5)!1> in {<6>};", "true false true false"],
  ]);
});

test("numbers and matrices in one place of a set's tuples", () => {
  rows([
    ["A := IdentityMatrix(Integers(),2); #{<A>,<1>}; {<A>} eq {<1>}; <1> in {<A>}; <2> in {<A>}; <3,1> in {<A,1>}; <1/2> in {<A>};", "1 true true false false false"],
    ["[<A>,<1>]; #({<A>} join {<1>}); {<1>} subset {<A>}; #{[A],[1]}; [1] in {[A]}; <A> in {<1>}; <A> in [<1>];", "[ < [1 0] [0 1] >, < [1 0] [0 1] > ] 1 true 1 true false false"],
    ["Parent([<A>,<1/2>][1][1]);", "Full Matrix Algebra of degree 2 over Rational Field"],
    ["[<A>,<IdentityMatrix(Integers(),3)>];", "Runtime error in [ ... ]: No valid universe containing all elements"],
    ["[<Matrix(2,3,[1,2,3,4,5,6])>,<1>];", "Runtime error in [ ... ]: No valid universe containing all elements"],
  ]);
});

test("a matrix in a declared universe is over its ring", () => {
  rows([
    ["R := MatrixAlgebra(Rationals(),1); S := [R|Matrix(1,1,[2]),3]; [IsUnit(x) : x in S]; Parent(S[1]);", "[ true, true ] Full Matrix Algebra of degree 1 over Rational Field"],
    ["S := [MatrixAlgebra(Rationals(),2)|Matrix(2,2,[2,0,0,2])]; S[1]^-1; Matrix(2,2,[2,0,0,2]) in S; 2 in S;", "[1/2 0] [ 0 1/2] true true"],
    ["S := [MatrixAlgebra(Integers(),1)|Matrix(Rationals(),1,1,[2])]; Parent(S[1]); S := [MatrixAlgebra(Integers(),1)|Matrix(Rationals(),1,1,[1/2])];", "Full Matrix Algebra of degree 1 over Integer Ring Runtime error in [ ... ]: Coerce failed for sequence element"],
    ["[R|Matrix(2,2,[1,2,3,4])];", "Runtime error in [ ... ]: Coerce failed for sequence element"],
  ]);
});

test("cat of tuples of real numbers has the lower precision, in either order", () => {
  rows([
    ["x := RealField(20)!(1+1/10^12); y := RealField(10)!1; S := [<x>] cat [<y>]; S; S[1][1] eq S[2][1];", "[ <1.000000000>, <1.000000000> ] true"],
    ["[<y>] cat [<x>]; [<x,1>] cat [<y,1/2>]; [<x>] cat [<1>]; S := [<x>]; S cat:= [<y>]; S;", "[ <1.000000000>, <1.000000000> ] [ <1.000000000, 1>, <1.000000000, 1/2> ] [ <1.0000000000010000000>, <1.0000000000000000000> ] [ <1.000000000>, <1.000000000> ]"],
  ]);
});

test("a tuple's component is never replaced by one of another ring or map", () => {
  rows([
    ["P<x,y> := PolynomialRing(GF(2),2); Q<u,v> := PolynomialRing(GF(3),2); t := <x>; t[1] := u; t; t[1] := y; t; t[1] := 1; t;", "Runtime error in :=: New component not in cartesian product <x> <y> <1>"],
    ["P<x,y> := PolynomialRing(Rationals(),2); Q<u,v,w> := PolynomialRing(Rationals(),3); t := <x>; t[1] := u; t;", "Runtime error in :=: New component not in cartesian product <x>"],
    ["f := map<Integers() -> Integers() | x :-> x>; t := <f>; t[1] := map<Rationals() -> Rationals() | x :-> x+1>; t[1] := map<Integers() -> Integers() | x :-> x+1>; t[1](1);", "Runtime error in :=: New component not in cartesian product 2"],
  ]);
});

test("cat and Append of vectors", () => {
  rows([
    ["A := Matrix(GF(5),3,3,[1,2,3,2,4,1,0,0,0]); N := NullSpace(A); B := Basis(N); S := B cat [2*b : b in B]; S; Dimension(Universe(S)); Dimension(Universe(B cat [N.1+VectorSpace(GF(5),3).1]));", "[ (1 2 0), (0 0 1), (2 4 0), (0 0 2) ] 2 3"],
    ["K := NullSpace(Matrix(Rationals(),2,1,[1,1])); V := VectorSpace(Rationals(),2); S := Basis(K) cat [K.1]; Dimension(Universe(S)); S := Basis(K) cat [V.1]; S; Dimension(Universe(S)); Append(~S,V![1/2,1]); S[3];", "1 [ ( 1 -1), (1 0) ] 2 (1/2 1)"],
    ["S := [K.1]; Append(~S,2*K.1); S; Append(~S,V.1); #S; S cat:= [V.1]; Dimension(Universe(S)); Index(S,V.1); Dimension(Universe([K|] cat [K.1])); Dimension(Universe([] cat [K.1]));", "[ ( 1 -1), ( 2 -2) ] Runtime error in 'Append': Cannot coerce element into the universe 2 2 3 1 1"],
    ["[V.1] cat [VectorSpace(Rationals(),3).1];", "Runtime error in 'cat': Incompatible sequences"],
    ["[V.1] cat [1];", "Runtime error in 'cat': Incompatible sequences"],
    ["W := VectorSpace(GF(3),3); H := sub<W|W.1>; S := [H|W.1]; S eq [W.1]; [W.1] eq S; S ne [2*W.1]; S cmpeq [W.1]; [S] eq [[W.1]]; <S> eq <[W.1]>; S eq [H.1];", "true true true true true true true"],
    ["[V|V.1] cat [V.2]; [K.1] cat [];", "[ (1 0), (0 1) ] [ ( 1 -1) ]"],
  ]);
});

test("an empty selection of vectors keeps its space through cat", () => {
  rows([
    ["V := VectorSpace(GF(3),2); H := sub<V|V.1>; K := sub<V|V.2>; S := [H.1][[]] cat [K.1][[]]; Append(~S,7); #S; Dimension(Universe(S));", "Runtime error in 'Append': Cannot coerce element into the universe 0 2"],
    ["S := [H.1][[]] cat [H.1][[]]; Dimension(Universe(S)); S := [H.1] cat [K.1][[]]; Dimension(Universe(S)); S := [] cat [H.1][[]]; Dimension(Universe(S));", "1 2 1"],
    ["N := NullSpace(Matrix(Rationals(),2,1,[1,1])); M := NullSpace(Matrix(Rationals(),2,1,[1,2])); S := [N.1][[]] cat [M.1][[]]; Universe(S); Append(~S,7); #S; Append(~S,[1,2]); S;", "Full Vector space of degree 2 over Rational Field Runtime error in 'Append': Cannot coerce element into the universe 0 [ (1 2) ]"],
  ]);
});

test("a sequence in a set of sequences over a declared matrix algebra", () => {
  rows([
    ["A := IdentityMatrix(Integers(),2); R := MatrixAlgebra(Integers(),2); [1] in {[R|A]}; [1] in {[A]}; [1] in [[R|A]]; [2] in {[R|A]}; [1/1] in {[R|A]}; [1,2] in {[R|A,2*A]}; [1] notin {[R|A]};", "true true true false true true false"],
    ["[1/2] in {[R|A]}; [GF(5)!1] in {[R|A]}; [IdentityMatrix(Rationals(),2)] in {[R|A]}; <[1]> in {<[R|A]>}; [[1]] in {[[R|A]]}; {1} in {{R|A}}; [] in {[R|A]}; [R|A] in {[1]};", "false true true true true true false false"],
    ["{[1]} subset {[R|A]}; {[1]} eq {[R|A]}; #({[1]} join {[R|A]}); #({[1]} diff {[R|A]}); Index([[R|A]],[1]);", "true true 1 0 1"],
    ["[\"a\"] in {[R|A]};", "Runtime error in 'in': No valid universe containing all elements"],
  ]);
});

test("a map in a tuple or a sequence is never replaced by one between other structures", () => {
  rows([
    ["f := map<Integers()->Integers()|x:->x>; g := map<Rationals()->Rationals()|x:->x+1>; h := map<Integers()->Integers()|x:->x+5>; t := <<f>>; t[1] := <g>; t[1][1](1); t[1] := <h>; t[1][1](1);", "Runtime error in :=: New component not in cartesian product 1 6"],
    ["t := <[f],1>; t[1] := [g]; t[1][1](1); t[1][1] := g; t[1][1](1); t[1][1] := h; t[1][1](1); t := <<<f>>>; t[1] := <<g>>; t[1][1][1](1);", "Runtime error in :=: New component not in cartesian product 1 Runtime error in :=: Sequence mutation failed 1 6 Runtime error in :=: New component not in cartesian product 1"],
    ["S := [f]; S[1] := g; S[1](1); S[1] := h; S[1](1); S[1] := 1; #S; S := [<f>]; S[1] := <g>; S[1][1](1);", "Runtime error in :=: Sequence mutation failed 1 6 Runtime error in :=: Sequence mutation failed 1 Runtime error in :=: Sequence mutation failed 1"],
    ["S := [f]; Append(~S,g); Append(~S,1); Append(~S,h); #S; S := [<f>]; Append(~S,<g>); #S; S := [[f]]; Append(~S,[g]); #S;", "Runtime error in 'Append': Cannot coerce element into the universe Runtime error in 'Append': Cannot coerce element into the universe 2 Runtime error in 'Append': Cannot coerce element into the universe 1 Runtime error in 'Append': Cannot coerce element into the universe 1"],
    ["S := [f,h]; #S; S := [f,g]; #S; S := [<f,1>,<h,1/2>]; #S; S := [f] cat [h]; #S;", "2 2 2 2"],
    ["[<f>,<1>];", "Runtime error in [ ... ]: No valid universe containing all elements"],
    ["[f,1];", "Runtime error in [ ... ]: No valid universe containing all elements"],
    ["[f] cat [1];", "Runtime error in 'cat': Incompatible sequences"],
  ]);
});

test("a polynomial over a number field is never replaced by one of another ring", () => {
  rows([
    ["K<a> := QuadraticField(2); P<x> := PolynomialRing(K); Z<z> := PolynomialRing(Rationals()); t := <x>; t[1] := a; t; t[1] := 3; t; t[1] := 1/2; t; t[1] := z+1; t; t := <<x>>; t[1] := <a>; t;", "<a> <3> <1/2> <x + 1> <<a>>"],
    ["S := [x]; S[1] := a; S; S[2] := x; S[4] := 1/2; S; S := [<x,1>]; S[1] := <a,2>; S; S := [[x]]; S[1][1] := a; S; t := <x>; t[1] := true; t;", "[ a ] [ a, x, undef, 1/2 ] [ <a, 2> ] [ [ a ] ] Runtime error in :=: New component not in cartesian product <x>"],
    ["[1,x]; [x,1/2]; [[1],[x]]; [<1,x>,<x,a>]; S := [x]; Append(~S,\"a\"); #S;", "[ 1, x ] [ x, 1/2 ] [ [ 1 ], [ x ] ] [ <1, x>, <x, a> ] Runtime error in 'Append': Cannot coerce element into the universe 1"],
  ]);
});

test("a matrix that isn't square shares no universe with a number or a matrix over another ring", () => {
  rows([
    ["A := Matrix(1,2,[1,2]); B := Matrix(1,2,[1/2,1]); C := Matrix(2,2,[1,2,3,4]); D := Matrix(2,2,[1/2,2,3,4]); [<A>,<1/2>];", "Runtime error in [ ... ]: No valid universe containing all elements"],
    ["[<1/2>,<A>];", "Runtime error in [ ... ]: No valid universe containing all elements"],
    ["[A,B];", "Runtime error in [ ... ]: No valid universe containing all elements"],
    ["[<A>,<B>];", "Runtime error in [ ... ]: No valid universe containing all elements"],
    ["[[A],[B]];", "Runtime error in [ ... ]: No valid universe containing all elements"],
    ["{<A>,<1/2>};", "Runtime error in { ... }: Cannot coerce argument 2 into the universe"],
    ["{A,B};", "Runtime error in { ... }: Cannot coerce argument 2 into the universe"],
    ["[A,1/2];", "Runtime error in [ ... ]: No valid universe containing all elements"],
    ["[<A>,<true>];", "Runtime error in [ ... ]: No valid universe containing all elements"],
    ["[<A>,<GF(5)!1>];", "Runtime error in [ ... ]: No valid universe containing all elements"],
    ["[<A>] cat [<B>];", "Runtime error in 'cat': Incompatible sequences"],
    ["[A] cat [B];", "Runtime error in 'cat': Incompatible sequences"],
    ["{A} join {B};", "Runtime error in 'join': No valid universe containing all elements"],
    ["{<A>} join {<B>};", "Runtime error in 'join': No valid universe containing all elements"],
    ["S := [<A>]; S[1] := <1/2>; S; S[1] := <2*B>; S; Append(~S,<B>); #S; S := [A]; Append(~S,B); Append(~S,0); Append(~S,1); S;", "Runtime error in :=: Sequence mutation failed [ < [1 2] > ] [ < [1 2] > ] Runtime error in 'Append': Cannot coerce element into the universe 1 Runtime error in 'Append': Cannot coerce element into the universe Runtime error in 'Append': Cannot coerce element into the universe [ [1 2], [0 0] ]"],
    ["[<C>,<1/2>]; [<C>,<D>]; [<C>,<GF(5)!1>]; [<A>,<2*A>]; [<A,1>] cat [<A,1/2>];", "[ < [1 2] [3 4] >, < [1/2 0] [ 0 1/2] > ] [ < [1 2] [3 4] >, < [1/2 2] [ 3 4] > ] [ < [1 2] [3 4] >, < [1 0] [0 1] > ] [ < [1 2] >, < [2 4] > ] [ < [1 2], 1 >, < [1 2], 1/2 > ]"],
    ["[<C>,<true>];", "Runtime error in [ ... ]: No valid universe containing all elements"],
  ]);
});

test("a map on vectors has one image for each vector of a sequence, seen in the map's domain", () => {
  rows([
    ["H := NullSpace(Matrix(Rationals(),2,1,[1,1])); f := map<H->Integers()|v:->Dimension(Parent(v))>; f([H.1,H.1]); f([H.1]); f([1,-1]); f({H.1}); f([[1,-1],[2,-2]]); f([]); f([H.1,2*H.1,0*H.1]);", "[ 1, 1 ] [ 1 ] 1 { 1 } [ 1, 1 ] [] [ 1, 1, 1 ]"],
    ["f(<H.1,H.1>);", "Runtime error in map application: Element is not in the domain of the map"],
    ["V := VectorSpace(GF(3),2); K := sub<V|V.1>; g := map<K->Integers()|v:->Dimension(Parent(v))>; g([K.1,K.1]); g([1,0]); g([[1,0],[2,0]]); g([V.1,V.1]); g(V.1);", "[ 1, 1 ] 1 [ 1, 1 ] [ 1, 1 ] 1"],
    ["W := VectorSpace(Rationals(),2); h := map<W->Integers()|v:->Dimension(Parent(v))>; h(H.1); h([H.1,H.1]); h([W.1,W.2]); h([1,2]); k := map<V->Integers()|v:->Dimension(Parent(v))>; k(K.1); k([K.1,K.1]); k([[1,0],[0,1]]);", "2 [ 2, 2 ] [ 2, 2 ] 2 2 [ 2, 2 ] [ 2, 2 ]"],
  ]);
});

test("0, coordinates and vectors over another field go into a sequence of vectors", () => {
  rows([
    ["V := VectorSpace(GF(3),2); H := sub<V|V.1>; S := [H.1]; Append(~S,0); S; Index(S,0); Append(~S,[7,3]); S; Append(~S,[0,1]); Append(~S,1); #S; S[1] := 0; S; Insert(~S,1,0); #S; Dimension(Universe(S));", "[ (1 0), (0 0) ] 2 [ (1 0), (0 0), (1 0) ] Runtime error in 'Append': Cannot coerce element into the universe Runtime error in 'Append': Cannot coerce element into the universe 3 [ (0 0), (0 0), (1 0) ] 4 1"],
    ["S := [V.1]; Append(~S,0); Append(~S,[1/2,2]); S; Index(S,[2,2]); Index(S,[1,2]); Append(~S,[1,2,3]); Append(~S,\"a\"); #S; Exclude(S,[4,0]);", "[ (1 0), (0 0), (2 2) ] 3 0 Runtime error in 'Append': Cannot coerce element into the universe Runtime error in 'Append': Cannot coerce element into the universe 3 [ (0 0), (2 2) ]"],
    ["W := VectorSpace(GF(9),2); S := [V.1]; Append(~S,W.1); S; Append(~S,W.1*GF(9).1); #S; S := [W.1]; Append(~S,V.1); #S; Universe(S) eq W;", "[ (1 0), (1 0) ] Runtime error in 'Append': Cannot coerce element into the universe 2 2 true"],
    ["[1,0] in [V.1]; 0 in [V.1]; [1,0] in [H.1]; 0 in [H.1,H!0]; N := NullSpace(Matrix(Rationals(),2,1,[1,1])); [1,-1] in [N.1]; 0 in [N.1];", "true false true true true false"],
    ["[0,1] in [H.1];", "Runtime error in 'in': No valid universe containing all elements"],
    ["[1,0,0] in [V.1];", "Runtime error in 'in': No valid universe containing all elements"],
    ["S := [N.1]; Append(~S,0); Append(~S,[2,-2]); S; Append(~S,[1,1]); Index(S,0); Index(S,[1,-1]); #S;", "[ ( 1 -1), (0 0), ( 2 -2) ] Runtime error in 'Append': Cannot coerce element into the universe 2 1 3"],
  ]);
});
