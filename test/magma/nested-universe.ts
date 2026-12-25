// Magma rows: the one universe of the rows of a sequence of sequences, down to the empty ones (each value is
// Magma 2.18-5's).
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

test("an empty row takes the others' universe: a write into or beside it is checked (#18933)", () => {
  rows([
    ["S := [[],[1]]; Append(~S,[1/2]);", "Runtime error in 'Append': Cannot coerce element into the universe"],
    ["#S; Universe(S[1]);", "2 Integer Ring"],
    ["S := [[],[1/2]]; S[1] := [3]; Universe(S[1]); S[1][1] := 1/3; S;", "Rational Field [ [ 1/3 ], [ 1/2 ] ]"],
    ["A := [[1/2]]; Remove(~A,1); Append(~A,[1]); Universe(A[1]);", "Rational Field"],
    ["S := [[],[1]]; S[1] := [1/2];", "Runtime error in :=: Sequence mutation failed"],
    ["S[1][1] := 1/2;", "Runtime error in :=: Sequence mutation failed"],
    ["S[2] := [1/2];", "Runtime error in :=: Sequence mutation failed"],
    ["S;", "[ [], [ 1 ] ]"],
    ["S := [[],[1]]; S[1][1] := 2/1; Type(S[1][1]); S;", "RngIntElt [ [ 2 ], [ 1 ] ]"],
    ["S := [[],[1.5]]; Append(~S,[1]); Type(S[3][1]);", "FldReElt"],
    ["S := [[],[GF(5)!1]]; Append(~S,[7]); S; Universe(S[1]);", "[ [], [ 1 ], [ 2 ] ] Finite field of size 5"],
    ["S := [[],[\"a\"]]; Append(~S,[1]); S;", "[ [], [ a ], [ ] ]"],
    ["S := [[],[<1/2,3>]]; S[1][1] := <1,2>; Type(S[1][1][1]);", "FldRatElt"],
    ["S := [[],[true]]; S[1][1] := 1;", "Runtime error in :=: Sequence mutation failed"],
    ["S := [[],[1..3]]; Universe(S[1]);", "Integer Ring"],
    ["S := [[Integers()|],[1/2]]; Universe(S[1]);", "Rational Field"],
    ["S := [[],[1/2]]; [] in S; [1] in S; Append(~S,[]); Universe(S[3]);", "true false Rational Field"],
  ]);
});

test("rows still without a universe get it together, at the first element written (#18879)", () => {
  rows([
    ["S := [[],[1]]; Append(~S,[1/2]);", "Runtime error in 'Append': Cannot coerce element into the universe"],
    ["Insert(~S,1,[1/2]);", "Runtime error in 'Insert': Cannot coerce element into the universe"],
    ["Include(~S,[1/2]);", "Runtime error in 'Include': Cannot lift element into sequence"],
    ["#S;", "2"],
    ["S := []; Append(~S,[]); Append(~S,[1/2]); Append(~S,[1]); Type(S[3][1]); Universe(S[1]);", "FldRatElt Rational Field"],
    ["S := [[] : i in [1..3]]; S[2][1] := 1/2; S[1][1] := 1; Type(S[1][1]); S; Universe(S[3]);", "FldRatElt [ [ 1 ], [ 1/2 ], [] ] Rational Field"],
    ["S := [[] : i in [1..3]]; Append(~S[2],1); Append(~S[1],1/2);", "Runtime error in 'Append': Cannot coerce element into the universe"],
    ["S; Universe(S[1]);", "[ [], [ 1 ], [] ] Integer Ring"],
    ["S := []; for i in [1..3] do S[i] := []; end for; Append(~S[2],1/2); Append(~S[3],1); Universe(S[3]); Universe(S[1]);", "Rational Field Rational Field"],
    ["S := [[] : i in [1..2]]; T := S; Append(~T[1],1/2); Append(~S[1],1); Universe(S[1]); Universe(T[2]);", "Integer Ring Rational Field"],
    ["S := [[]]; Insert(~S,1,[1/2]); Universe(S[2]);", "Rational Field"],
  ]);
});

test("empty rows deeper down (#18880)", () => {
  rows([
    ["S := [[],[[1/2]]]; S[1] := [[3]]; Universe(S[1][1]); S[1][1][1] := 1/3; S;", "Rational Field [ [ [ 1/3 ] ], [ [ 1/2 ] ] ]"],
    ["S := [[],[[1/2]]]; S[1] := [[]]; Universe(S[1][1]);", "Rational Field"],
    ["S := [[],[[1/2]]]; Append(~S[1],[1]); Universe(S[1][1]);", "Rational Field"],
    ["S := [[],[[1/2]]]; S[1][1] := [1]; Universe(S[1][1]);", "Rational Field"],
    ["S := [[],[[1]]]; S[1] := [[1/2]];", "Runtime error in :=: Sequence mutation failed"],
    ["Append(~S[1],[1/2]);", "Runtime error in 'Append': Cannot coerce element into the universe"],
    ["S;", "[ [], [ [ 1 ] ] ]"],
    ["S := [[[]],[[1]]]; Append(~S,[[1/2]]);", "Runtime error in 'Append': Cannot coerce element into the universe"],
    ["S := [[],[[],[1/2]]]; Append(~S[1],[1]); Universe(S[1][1]);", "Rational Field"],
  ]);
});

test("a sequence of sequences emptied keeps its universe (#18881)", () => {
  rows([
    ["A := [[1/2]]; Remove(~A,1); S := [A,[[1]]]; Universe(S[2][1]);", "Rational Field"],
    ["S := [[[1]],A]; Universe(S[1][1]);", "Rational Field"],
    ["A := [[1]]; Remove(~A,1); S := [A,[[1/2]]]; Universe(S[2][1]); Append(~S[1],[1]); Universe(S[1][1]);", "Rational Field Rational Field"],
    ["Append(~A,[1/2]);", "Runtime error in 'Append': Cannot coerce element into the universe"],
    ["A := [[1/2]]; A := A[[Integers()|]]; S := [A,[[1]]]; Universe(S[2][1]);", "Rational Field"],
  ]);
});

test("selected rows of integers beside rational ones (#18882)", () => {
  rows([
    ["A := [1,2]; Universe([A[[1]],[1/2]][1]);", "Rational Field"],
    ["S := [A[[1]],[1/2]]; S[1][1] := 1/3; S; A;", "[ [ 1/3 ], [ 1/2 ] ] [ 1, 2 ]"],
  ]);
});

test("cat gives the rows of both sides one universe, all the way down (#18946)", () => {
  rows([
    ["A := [[1]] cat [[1/2]]; B := [[A],[[[2]]]]; Universe(B[1][1][1]);", "Rational Field"],
    ["Universe(A[1]); Universe(([[[1]]] cat [[[1/2]]])[1][1]);", "Rational Field Rational Field"],
    ["S := [[]] cat [[1/2]]; Universe(S[1]);", "Rational Field"],
    ["S := [[1/2]] cat [[]]; Universe(S[2]);", "Rational Field"],
    ["S := [[]] cat [[]]; Append(~S,[1]); Universe(S[1]);", "Integer Ring"],
    ["A := [[1/2]]; Remove(~A,1); S := A cat [[1]]; Universe(S[1]);", "Rational Field"],
    ["B := A cat A; Append(~B,[1]); Universe(B[1]);", "Rational Field"],
    ["S := [[1]] cat [[\"a\"]];", "Runtime error in 'cat': Incompatible sequences"],
  ]);
});

test("cat puts the integers of a rational sequence in the rationals (#19023)", () => {
  rows([
    ["Q := [1/2] cat [2]; Remove(~Q,1); Parent(Q[1]) eq Universe(Q); Type(Q[1]); IsUnit(Q[1]);", "true FldRatElt true"],
    ["Q := [2] cat [1/2]; Type(Q[1]); IsUnit(Q[1]);", "FldRatElt true"],
  ]);
});

test("rows made by Setseq, in a set, or emptied of reals or a finite field's elements share it too (#18933)", () => {
  rows([
    ["S := Setseq({[],[1]}); Append(~S,[1/2]);", "Runtime error in 'Append': Cannot coerce element into the universe"],
    ["#S;", "2"],
    ["S := Sort(Setseq({[],[1],[2,3]})); Append(~S,[1/2]);", "Runtime error in 'Append': Cannot coerce element into the universe"],
    ["S := {[],[1/2]}; for s in S do Universe(s); end for;", "Rational Field Rational Field"],
    ["A := [1.5]; Remove(~A,1); S := [A,[1]]; Type(S[2][1]);", "FldReElt"],
    ["A := [1]; Remove(~A,1); S := [A,[1.5]]; Universe(S[1]);", "Real field of precision 30"],
    ["A := [GF(5)!1]; Remove(~A,1); S := [A,[7]]; S; Universe(S[1]);", "[ [], [ 2 ] ] Finite field of size 5"],
    ["x := []; S := [x,x,[1/2]]; Append(~S[1],1); S; x; Universe(S[2]);", "[ [ 1 ], [], [ 1/2 ] ] [] Rational Field"],
    ["S := [[],[1]]; T := S; Append(~T[1],5); S; T; S[1] eq []; S[1] cat [1/2];", "[ [], [ 1 ] ] [ [ 5 ], [ 1 ] ] true [ 1/2 ]"],
  ]);
});

test("a sequence of sequences that was emptied keeps its rows' universe, a first empty row's too", () => {
  rows([
    ["S := [[],[1/2]]; S := S[[Integers()|]]; Append(~S,[1]); Universe(S[1]);", "Rational Field"],
    ["S := [[],[1]]; Remove(~S,1); Remove(~S,1); Append(~S,[1/2]);", "Runtime error in 'Append': Cannot coerce element into the universe"],
    ["S := [[],[1/2]]; S := Exclude(S,[]); S := Exclude(S,[1/2]); Append(~S,[1]); Universe(S[1]);", "Rational Field"],
    ["S := [[],[GF(5)!1]]; S := S[[Integers()|]]; Append(~S,[7]); S;", "[ [ 2 ] ]"],
    ["S := [[],[[1/2]]]; S := S[[Integers()|]]; Append(~S,[[1]]); Type(S[1][1][1]);", "FldRatElt"],
    ["A := [GF(5)!1]; A := A[[Integers()|]]; S := [A,[7]]; S; Universe(S[1]);", "[ [], [ 2 ] ] Finite field of size 5"],
    ["A := [GF(5)!1]; A := A[[Integers()|]]; Universe(A); A[1] := 7; A;", "Finite field of size 5 [ 2 ]"],
    ["A := [1.5]; A := A[[Integers()|]]; S := [A,[1]]; Type(S[2][1]);", "FldReElt"],
  ]);
});

test("an empty row that has a universe gives it to the others when it is written among them", () => {
  rows([
    ["A := [1/2]; Remove(~A,1); S := [[],[]]; S[2] := A; S[1][1] := 2; Type(S[1][1]);", "FldRatElt"],
    ["S := [[],[]]; Append(~S,A); S[1][1] := 2; Type(S[1][1]);", "FldRatElt"],
    ["S := [[],[]]; Insert(~S,1,[Rationals()|]); S[3][1] := 2; Type(S[3][1]);", "FldRatElt"],
    ["A := [GF(5)!1]; Remove(~A,1); S := [[],[]]; S[2] := A; S[1][1] := 7; S;", "[ [ 2 ], [] ]"],
    ["S := [[[]]]; S := S[[Integers()|]]; Include(~S,[[],[GF(25)!1]]); Insert(~S,1,[]); S[1][1] := [7]; Type(S[1][1][1]);", "FldFinElt"],
    ["S := [[],[]]; S[1][1] := GF(5)!2; A := [1]; Remove(~A,1); S[2] := A; S[2][1] := 7; S;", "[ [ 2 ], [ 2 ] ]"],
    ["S := [[[]]]; A := [[1/2]]; Remove(~A,1); S[1] := A; S; S[1][1] := [1]; Type(S[1][1][1]);", "[ [] ] FldRatElt"],
    ["S := [[RealField(10)|],[1]]; Universe(S[1]); Universe(S[2]);", "Real field of precision 10 Real field of precision 10"],
    ["S := [[Integers(5)|],[7]]; S;", "[ [], [ 2 ] ]"],
  ]);
});

test("rows of one more level are known before their scalars are", () => {
  rows([
    ["S := [[],[[]]]; S[1][1] := 1;", "Runtime error in :=: Sequence mutation failed"],
    ["S[2][1][1] := 2; S;", "[ [], [ [ 2 ] ] ]"],
    ["S := [[],[[]]]; S[1] := [1];", "Runtime error in :=: Sequence mutation failed"],
    ["S := [[],[]]; S[1] := [[]]; S[2][1] := 1;", "Runtime error in :=: Sequence mutation failed"],
    ["S := [[],[]]; S[1] := [[]]; Append(~S,[[1/2]]); S[2][1] := [1]; Type(S[2][1][1]);", "FldRatElt"],
  ]);
});

test("{[]} takes no [1], and rows of two sets meet in one universe", () => {
  rows([
    ["S := {[]}; Include(~S,[1]);", "Runtime error in 'Include': Illegal coercion"],
    ["S;", "{ [] }"],
    ["T := Sort(Setseq({[]} join {[1]})); T[1][1] := 1/2;", "Runtime error in :=: Sequence mutation failed"],
    ["T := Setseq({@ [] @} join {@ [GF(5)!1] @}); T[1][1] := 7; T;", "[ [ 2 ], [ 1 ] ]"],
    ["T := Setseq({[]} meet {[],[1]}); T[1][1] := 1/2;", "Runtime error in :=: Sequence mutation failed"],
    ["S := {[],[1/2]}; Exclude(~S,[]); Exclude(~S,[1/2]); Include(~S,[1]); T := Setseq(S); Type(T[1][1]);", "FldRatElt"],
  ]);
});

test("the field of an emptied row meets the others' in the field that contains both", () => {
  rows([
    ["A := [GF(5)!1]; Remove(~A,1); Universe([A,[GF(25)!1]][1]);", "Finite field of size 5^2"],
    ["A := [GF(4)!1]; Remove(~A,1); Universe([A,[GF(8)!1]][1]);", "Finite field of size 2^6"],
    ["A := [[GF(5)!1]]; Remove(~A,1); S := [A,[[GF(25)!1]]]; Append(~S[1],[7]); S; Universe(S[1][1]);", "[ [ [ 2 ] ], [ [ 1 ] ] ] Finite field of size 5^2"],
  ]);
});

test("a row of rows written beside [[]] and emptied is over its own elements' universe", () => {
  rows([
    ["S := [[],[[]]]; S[2] := [[GF(5)!1]]; A := Remove(S[2],1); Append(~A,[7]); A; Universe(A[1]);", "[ [ 2 ] ] Finite field of size 5"],
    ["S := [[],[[]]]; S[2] := [[1/2]]; A := S[2]; Remove(~A,1); Append(~A,[7]); Type(A[1][1]);", "FldRatElt"],
    ["S := [[[]]]; Append(~S,[[1/2]]); A := S[2]; Remove(~A,1); Append(~A,[7]); Type(A[1][1]);", "FldRatElt"],
    ["S := [[[]]]; Insert(~S,1,[[GF(25)!1]]); A := S[1]; Remove(~A,1); Append(~A,[7]); #Parent(A[1][1]);", "25"],
  ]);
});

test("an emptied row counts for the field that a set's rows, or two sets', meet in", () => {
  rows([
    ["A := [GF(5)!1]; T := Sort(Setseq({A[1..0],[GF(25)!1]})); Append(~T,[7]); #Parent(T[3][1]);", "25"],
    ["A := [GF(5)!1]; T := Setseq({@ A[1..0],[GF(25)!1] @}); #Universe(T[1]); #Universe(T[2]);", "25 25"],
    ["A := [GF(4)!1]; T := Setseq({A[1..0],[GF(8)!1]}); #Universe(T[1]); #Universe(T[2]);", "64 64"],
    ["A := [GF(5)!1]; T := Setseq({A[1..0]} join {[GF(25)!1]}); #Universe(T[1]); #Universe(T[2]);", "25 25"],
    ["A := [GF(5)!1]; B := [GF(25)!1]; T := Setseq({[A[1..0]],[B]}); #Universe(T[1][1]); #Universe(T[2][1]);", "25 25"],
  ]);
});

test("rows over an extension field are sorted where no two of its elements are compared", () => {
  rows([
    ["F<a> := GF(9); #Sort([[a],[F|]])[1]; Sort([<2,a>,<1,F!1>,<3,a>]);", "0 [ <1, 1>, <2, a>, <3, a> ]"],
    ["F<a> := GF(9); Sort([[a,a],[a]]); Max([[a,a],[a]]);", "[ [ a ], [ a, a ] ] [ a, a ] 1"],
    ["F<a> := GF(9); Sort([[[a],[F|]],[[a]]]);", "[ [ [ a ] ], [ [ a ], [] ] ]"],
  ]);
});

test("an emptied set of sequences in a set operation: over the one universe of both sets' rows", () => {
  rows([
    ["S := {[1]}; Exclude(~S,[1]); S join {[2]}; {[2]} join S; S meet {[2]}; {[2]} diff S; {[2]} sdiff S;", "{ [ 2 ] } { [ 2 ] } {} { [ 2 ] } { [ 2 ] }"],
    ["S := {[1]}; Exclude(~S,[1]); S join {[1/2]}; S join {[GF(5)!8]}; S join {2};", "{ [ 1/2 ] } { [ 3 ] } Runtime error in 'join': No valid universe containing all elements"],
    ["S := {[1/2]}; Exclude(~S,[1/2]); T := S join {[2]}; Type(Setseq(T)[1][1]); T := {[1]} meet S; Include(~T,[1]); Type(Setseq(T)[1][1]);", "FldRatElt FldRatElt"],
    ["S := {[GF(25)!1]}; Exclude(~S,[GF(25)!1]); T := S join {[GF(5)!1]}; #Parent(Setseq(T)[1][1]);", "25"],
    ["S := {[1]}; Exclude(~S,[1]); S join {[\"a\"]};", "Runtime error in 'join': No valid universe containing all elements"],
    ["S := {[1..2]}; Exclude(~S,[1..2]); T := S join {[]}; Universe(Setseq(T)[1]); A := {[]}; Exclude(~A,[]); T := A join S; Include(~T,[7]); T;", "Integer Ring { [ 7 ] }"],
    ["T := Setseq({@ [1..3] @} join {@ [] @}); Universe(T[2]);", "Integer Ring"],
  ]);
});
