// Magma rows: polynomials over two number fields in one tuple, sequence or membership (each value is Magma 2.18-5's).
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


test("a polynomial over one quadratic field goes into a tuple's or sequence's place over another by its coefficients, or not at all", () => {
  rows([
    ["K<a> := QuadraticField(2); L<b> := QuadraticField(3); P<x> := PolynomialRing(K); Q<y> := PolynomialRing(L); Z<z> := PolynomialRing(Rationals());", ""],
    ["t := <x>; t[1] := Q![b,1];", "Runtime error in :=: New component not in cartesian product"],
    ["t; t[1] := Q![1,1]; t; t[1] := Q![0,0,1/2]; t; Parent(t[1]) eq P;", "<x> <x + 1> <1/2*x^2> true"],
    ["t := <y>; t[1] := Q![b,1]; t; t[1] := x; t;", "<y + b> <y>"],
    ["S := [x]; S[1] := y; S; S[2] := z^2; S; S[1] := Q![b,1];", "[ x ] [ x, x^2 ] Runtime error in :=: Sequence mutation failed"],
    ["S; U := [[x]]; U[1] := [y]; U; U[1] := [1]; Type(U[1][1]);", "[ x, x^2 ] [ [ x ] ] RngUPolElt"],
  ]);
});

test("a sequence over polynomials with a number field's coefficients holds elements of that ring", () => {
  rows([
    ["K<a> := QuadraticField(2); L<b> := QuadraticField(3); P<x> := PolynomialRing(K); Q<y> := PolynomialRing(L); Z<z> := PolynomialRing(Rationals());", ""],
    ["S := [P|1,a,z,y]; S; Type(S[1]); [Parent(f) eq P : f in S];", "[ 1, a, x, x ] RngUPolElt [ true, true, true, true ]"],
    ["[P|Q![b,1]];", "Runtime error in [ ... ]: Coerce failed for sequence element"],
    ["[P|true];", "Runtime error in [ ... ]: Coerce failed for sequence element"],
    ["[P|\"a\"];", "Runtime error in [ ... ]: Coerce failed for sequence element"],
    ["T := [P|]; T[1] := 1; T; Type(T[1]);", "[ 1 ] RngUPolElt"],
  ]);
});

test("membership compares in one ring of polynomials", () => {
  rows([
    ["K<a> := QuadraticField(2); L<b> := QuadraticField(3); P<x> := PolynomialRing(K); Q<y> := PolynomialRing(L); Z<z> := PolynomialRing(Rationals());", ""],
    ["y in [x]; 1 in [x]; a in [P!a]; a in [x]; z in [x]; Q![1,1] in [x,P![1,1]]; y notin [x]; 1 in [P|1]; 1/2 in [x];", "true false true false true true false true false"],
    ["Q![b,1] in [x];", "Runtime error in 'in': No valid universe containing all elements"],
    ["b in [x];", "Runtime error in 'in': No valid universe containing all elements"],
    ["true in [x];", "Runtime error in 'in': No valid universe containing all elements"],
    ["<1,2> in [x];", "Runtime error in 'in': No valid universe containing all elements"],
    ["x in [z]; P![a,1] in [z]; x in [1,2]; P!1 in [1,2]; P!a in [a]; x in [a]; x in [Integers()|]; x in [K|1]; x in [1..3]; P!2 in [1..3];", "true false false true true false false false false true"],
    ["x in [b];", "Runtime error in 'in': No valid universe containing all elements"],
    ["<y,1> in [<x,1>]; <y,2> in [<x,1>]; [y] in [[x]]; [y] in [[P!1]]; <a,1> in [<P!a,1>]; Index([<x,1>],<y,1>);", "true false true false true 1"],
    ["<Q![b,1],1> in [<x,1>];", "Runtime error in 'in': No valid universe containing all elements"],
  ]);
});

test("polynomials in nested sequences and tuples, also when something else was mixed first", () => {
  rows([
    ["B := [<1>,<1/2>];", ""],
    ["K<a> := QuadraticField(2); L<b> := QuadraticField(3); P<x> := PolynomialRing(K); Q<y> := PolynomialRing(L); Z<z> := PolynomialRing(Rationals());", ""],
    ["x in [x]; [P|x]; y in [x]; [P|y,1]; S := [x,2]; Type(S[2]); IsUnit(S[2]);", "true [ x ] true [ x, 1 ] RngUPolElt true"],
    ["T := [[[x]]]; [[y]] in T; Index(T,[[y]]); [[x]] in T; [[Q!1]] in T; T := [[P|],[P|x]]; [y] in T; [y] in [T[2]]; Index(T,[y]); [] in T; [y,1] in T; [y] in [[],[x]];", "true 1 true false true true 2 true false true"],
    ["T := <[P|]>; T[1] := [y]; T; Parent(T[1][1]) eq P; T := <1,[P|]>; T[2] := [1,2]; Type(T[2][1]);", "<[ x ]> true RngUPolElt"],
    ["T[2] := [\"a\"];", "Runtime error in :=: New component not in cartesian product"],
    ["[x] in [[z]]; [P!1] in [[1]]; [P!(1/2)] in [[1]]; [P!a] in [[a]]; [x] in [[a]]; <P!2,1> in [<2,1>]; [P![1,a]] in [[z]]; [z] in [[x]];", "true true false true false true false true"],
  ]);
});

test("polynomials over two number fields have no universe in a literal or a cat, as their fields' elements", () => {
  rows([
    ["K<a> := QuadraticField(2); L<b> := QuadraticField(3); P<x> := PolynomialRing(K); Q<y> := PolynomialRing(L); Z<z> := PolynomialRing(Rationals());", ""],
    ["[x,y];", "Runtime error in [ ... ]: No valid universe containing all elements"],
    ["[[x],[y]];", "Runtime error in [ ... ]: No valid universe containing all elements"],
    ["[<x,1>,<y,2>];", "Runtime error in [ ... ]: No valid universe containing all elements"],
    ["[b,x];", "Runtime error in [ ... ]: No valid universe containing all elements"],
    ["[[P|],[y]];", "Runtime error in [ ... ]: No valid universe containing all elements"],
    ["[x] cat [y];", "Runtime error in 'cat': Incompatible sequences"],
    ["[P|] cat [Q|];", "Runtime error in 'cat': Incompatible sequences"],
    ["[[x]] cat [[y]];", "Runtime error in 'cat': Incompatible sequences"],
    ["S := [[x],[x]]; S[2] := [y]; Parent(S[2][1]) eq P; S[2] in S; S[2][1] := Q![b,1];", "true true Runtime error in :=: Sequence mutation failed"],
    ["S := [[z],[x]]; S; Parent(S[1][1]) eq P; [z] in S; S := [[1],[x]]; Type(S[1][1]);", "[ [ x ], [ x ] ] true true RngUPolElt"],
    ["S := [x] cat [1,2]; S; Type(S[2]); S := [1/2] cat [x]; Type(S[1]); S := [z] cat [x]; Parent(S[1]) eq P; S := [P|] cat [1..3]; S; Type(S[1]); S := [<x,1>] cat [<z,2>]; Parent(S[2][1]) eq P;", "[ x, 1, 2 ] RngUPolElt RngUPolElt true [ 1, 2, 3 ] RngUPolElt true"],
  ]);
});

test("an element of a quadratic field among polynomials over a cyclotomic one: unequal to all, or not in the field", () => {
  rows([
    ["K<a> := CyclotomicField(5); L<b> := QuadraticField(5); P<x> := PolynomialRing(K); Q<y> := PolynomialRing(L); M<c> := QuadraticField(3); R<z> := PolynomialRing(M);", ""],
    ["Q![b,1] in [x]; [Q![b,1]] in [[x]]; <Q![b,1],1> in [<x,1>]; <b,1> in [<x,1>]; b in [x]; Q![b,1] in [P![a,1]]; x in [y];", "false false false false false false true"],
    ["R![c,1] in [x];", "Runtime error in 'in': No valid universe containing all elements"],
    ["[R![c,1]] in [[x]];", "Runtime error in 'in': No valid universe containing all elements"],
    ["P![a,1] in [y];", "Runtime error in 'in': No valid universe containing all elements"],
    ["[P|R![c,1]];", "Runtime error in [ ... ]: Coerce failed for sequence element"],
    ["F<g> := CyclotomicField(10); PF<u> := PolynomialRing(F); [P|PF![g,1]]; PF![g^2,1] in [P![a,1]]; [PF![g,1]] in [[x]];", "[ x - a^3 ] true false"],
    ["C<w> := CyclotomicField(3); PC<v> := PolynomialRing(C); N<s> := QuadraticField(-3); PN<t> := PolynomialRing(N); PN![s,1] in [v]; <PN![s,1],1> in [<v,1>];", "false false"],
    ["GF(5)!1 in [y];", "Runtime error in 'in': No valid universe containing all elements"],
    ["1.5 in [y];", "Runtime error in 'in': No valid universe containing all elements"],
  ]);
});

test("an empty row of a cat with polynomials is over their ring, and what goes into a sequence of them is one", () => {
  rows([
    ["K<a> := QuadraticField(2); P<x> := PolynomialRing(K);", ""],
    ["S := [[]] cat [[x]]; Index(S,[2]); S[1] := [2]; Type(S[1][1]); IsUnit(S[1][1]); Append(~S,[3]); Type(S[3][1]); Insert(~S,1,[4]); Type(S[1][1]); S;", "0 RngUPolElt true RngUPolElt RngUPolElt [ [ 4 ], [ 2 ], [ x ], [ 3 ] ]"],
    ["S := [[]] cat [[x]]; S[1][1] := 3; Type(S[1][1]); S[1] := [a]; Type(S[1][1]); S := [[]] cat [[x]]; Append(~S[1],2); Type(S[1][1]); T := S[1] cat [2]; Type(T[2]);", "RngUPolElt RngUPolElt RngUPolElt RngUPolElt"],
    ["S := [[],[]] cat [[x],[]]; S[2] := [2]; S[4] := [1/2]; Type(S[2][1]); Type(S[4][1]); S := [[]] cat [[P|]]; S[1] := [2]; Type(S[1][1]); S := [[]]; S cat:= [[x]]; S[1] := [2]; Type(S[1][1]);", "RngUPolElt RngUPolElt RngUPolElt RngUPolElt"],
    ["S := [[[]]] cat [[[x]]]; S[1] := [[2]]; Type(S[1][1][1]); S := [<1,[]>] cat [<2,[x]>]; S[1] := <3,[2]>; Type(S[1][2][1]);", "RngUPolElt RngUPolElt"],
    ["S := [x] cat [1]; Append(~S,2); S; Type(S[3]); S := [P|x]; Append(~S,1/2); Type(S[2]); Append(~S,[1,2]); S; Insert(~S,1,a); Type(S[1]); Index([x,1],1);", "[ x, 1, 2 ] RngUPolElt RngUPolElt [ x, 1/2, 2*x + 1 ] RngUPolElt 2"],
    ["S := [P|]; Append(~S,true);", "Runtime error in 'Append': Cannot coerce element into the universe"],
    ["S := [x]; Append(~S,<1,2>);", "Runtime error in 'Append': Cannot coerce element into the universe"],
  ]);
});

test("a polynomial in a row or a tuple is looked up among others by its value, also beside an empty row and a number", () => {
  rows([
    ["K<b> := QuadraticField(5); Q<y> := PolynomialRing(K); P<x> := PolynomialRing(Rationals());", ""],
    ["S := [[]] cat [[x]]; [y] in S; [y] in Reverse(S);", "true true"],
    ["S := [[y]]; S[1] := [Q![b,1]]; S;", "[ [ y + b ] ]"],
    ["<x,1> in [<y,1>]; Index([<y,1>],<x,1>); <Q!1,1> in {<1,1>}; <y,1> in {<1,1>};", "true 1 true false"],
    ['<"a",1> in [<y,1>];', "Runtime error in 'in': No valid universe containing all elements"],
  ]);
});
