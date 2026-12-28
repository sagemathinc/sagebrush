// Append(~S[1], x) and S[1] cat:= T: a part's sequence is written into in place, and nothing else that holds or held it
// changes with it. Each value is Magma 2.18-5's.
import { spawnSync } from "node:child_process";
import { test, assert, WALL, CLI } from "./_shared";

const rows = (list: [string, string][]) => {
  const src = list.map(([stmt]) => `${stmt}\n"--";`).join("\n") + '\n"end";\n';
  const r = spawnSync(process.execPath, [CLI, "--magma"], { input: src, encoding: "utf8", timeout: WALL(120000) });
  assert.equal(r.status, 0, r.stderr);
  const parts = r.stdout.split(/\n?^--\n/m);
  assert.equal(parts.length, list.length + 1, r.stdout);
  assert.equal(parts[list.length].trim(), "end");
  const said = (p: string) => p.replace(/^>> .*\n\s*\^\n/gm, "").replace(/\s+/g, " ").trim();
  list.forEach(([stmt, out], i) => assert.equal(said(parts[i]), out, stmt));
};

test("a part of a sequence grows in place, and copies of it made before keep what they had, as Magma", () => {
  rows([
    ["T := [[1],[1]]; U := T; R := T[1]; Append(~T[1], 5); T[1] cat:= [6]; T; U; R;", "[ [ 1, 5, 6 ], [ 1 ] ] [ [ 1 ], [ 1 ] ] [ 1 ]"],
    ["T := [[1],[1]]; L := [* T, T[2] *]; Append(~T[2], 7); T; L;", "[ [ 1 ], [ 1, 7 ] ] [* [ [ 1 ], [ 1 ] ], [ 1 ] *]"],
    ["T := [[1],[1]]; for y in T do Append(~T[1], #y); Append(~T[2], 0); y; end for; T;", "[ 1 ] [ 1 ] [ [ 1, 1, 1 ], [ 1, 0, 0 ] ]"],
    ["T := [[1],[2]]; for x in T[1] do Append(~T[1], x + 1); T[1] cat:= [9]; end for; T;", "[ [ 1, 2, 9 ], [ 2 ] ]"],
    ["T := [[1],[2]]; f := function() return T; end function; Append(~T[1], 3); f(); T;", "[ [ 1 ], [ 2 ] ] [ [ 1, 3 ], [ 2 ] ]"],
    ["p := procedure(~S) V := S; Append(~S[1], 4); S[1] cat:= [5]; V; end procedure; T := [[1],[2]]; p(~T); T;", "[ [ 1 ], [ 2 ] ] [ [ 1, 4, 5 ], [ 2 ] ]"],
    ["g := function(S) Append(~S[1], 4); return S; end function; T := [[1],[2]]; g(T); T;", "[ [ 1, 4 ], [ 2 ] ] [ [ 1 ], [ 2 ] ]"],
    ["T := [[1],[2]]; Append(~T[1], T[2][1]); T[1] cat:= T[1]; T[2] cat:= T[1]; T;", "[ [ 1, 2, 1, 2 ], [ 2, 1, 2, 1, 2 ] ]"],
  ]);
});

test("a value that doesn't go into a part's universe leaves it as it was, and empty parts take their first element, as Magma", () => {
  rows([
    ["T := [[1],[2]]; Append(~T[1], 1/2);", "Runtime error in 'Append': Cannot coerce element into the universe"],
    ["T := [[1],[2]]; Append(~T[1], \"a\");", "Runtime error in 'Append': Cannot coerce element into the universe"],
    ["T := [[1],[2]]; T[1] cat:= [\"a\"];", "Runtime error in 'cat:=': Incompatible sequences"],
    ["T;", "[ [ 1 ], [ 2 ] ]"],
    ["T := [[1/2],[2]]; Append(~T[2], 3); T[1] cat:= [4]; T; Universe(T[2]);", "[ [ 1/2, 4 ], [ 2, 3 ] ] Rational Field"],
    ["T := [[1],[]]; Append(~T[2], 3); T; T[2] cat:= [4]; T;", "[ [ 1 ], [ 3 ] ] [ [ 1 ], [ 3, 4 ] ]"],
    ["T := [[],[]]; Append(~T[1], 3); T; Append(~T[2], 5); T;", "[ [ 3 ], [] ] [ [ 3 ], [ 5 ] ]"],
  ]);
});

test("a part of an indexed set, which takes no assignment, is as it was after the error, as Magma", () => {
  const no = "Runtime error in :=: Bad attribute type";
  rows([
    ["S := {@ [1], [2] @}; Append(~S[1], 5);", no],
    ["S; [1] in S; [1,5] in S;", "{@ [ 1 ], [ 2 ] @} true false"],
    ["S[1] cat:= [2];", no],
    ["S[2] cat:= [3..5];", no],
    ["S; try Append(~S[1], 5); catch e \"caught\"; end try; S;", "{@ [ 1 ], [ 2 ] @} caught {@ [ 1 ], [ 2 ] @}"],
    ["T := [* {@ [1] @}, [* {@ [2], [3] @}, 4 *] *]; Append(~T[1][1], 5);", no],
    ["T[2][1][1] cat:= [8,9];", no],
    ["Append(~T[2], 5); T;", "[* {@ [ 1 ] @}, [* {@ [ 2 ], [ 3 ] @}, 4, 5 *] *]"],
    ["q := procedure(A) B := A; try Append(~A[1], 3); catch e A; end try; A; B; end procedure; q(S);", "{@ [ 1 ], [ 2 ] @} {@ [ 1 ], [ 2 ] @} {@ [ 1 ], [ 2 ] @}"],
    ["r := rec<recformat<a> | a := S>; Append(~r`a[1], 4);", no],
    ["r`a; t := <{@ [1] @}, [1]>; t[1][1] cat:= [2];", "{@ [ 1 ], [ 2 ] @} " + no],
    ["t;", "<{@ [ 1 ] @}, [ 1 ]>"],
  ]);
});

test("parts of nested sequences, lists, tuples, records and fields grow in place, as Magma", () => {
  rows([
    ["T := [[\"a\"],[\"b\"]]; Append(~T[1], \"c\"); T[2] cat:= [\"d\"]; T;", "[ [ a, c ], [ b, d ] ]"],
    ["T := [[[1],[2]],[[3]]]; Append(~T[1][2], 5); T[1,1] cat:= [6]; Append(~T[2], [7]); Append(~T[2][2], 8); T;", "[ [ [ 1, 6 ], [ 2, 5 ] ], [ [ 3 ], [ 7, 8 ] ] ]"],
    ["F := GF(5); T := [[F|1],[F|2]]; Append(~T[1], 7); T[2] cat:= [F!8]; T;", "[ [ 1, 2 ], [ 2, 3 ] ]"],
    ["r := rec<recformat<a : SeqEnum>|a := [1]>; s := r; Append(~r`a, 2); r`a cat:= [3]; r`a; s`a;", "[ 1, 2, 3 ] [ 1 ]"],
    ["T := <[1],2>; U := T; Append(~T[1], 3); T[1] cat:= [4]; T; U;", "<[ 1, 3, 4 ], 2> <[ 1 ], 2>"],
    ["L := [* [1], [* 2 *] *]; M := L; Append(~L[1], 3); Append(~L[2], \"x\"); L[1] cat:= [4]; L; M;", "[* [ 1, 3, 4 ], [* 2, x *] *] [* [ 1 ], [* 2 *] *]"],
    ["H := [* [* 1 *], 2 *]; H[1] cat:= [* 3, [4] *]; G := H; G[1] cat:= G[1]; for x in H[1] do H[1] cat:= [* 5 *]; end for; H; G;", "[* [* 1, 3, [ 4 ], 5, 5, 5 *], 2 *] [* [* 1, 3, [ 4 ], 1, 3, [ 4 ] *], 2 *]"],
    ["T := [[1,2],[3]]; S := {}; Include(~S, T[1]); Append(~T[1], 9); S; Include(~S, T[1]); #S; T[1] in S; Index(T, [1,2,9]);", "{ [ 1, 2 ] } 2 true 1"],
    ["T := [[1],[2]]; T[1][4] := 5; Append(~T[1], 6); #T[1]; T[1] cat:= [7]; #T[1];", "5 6"],
    ["T := [{1},{2}]; Include(~T[1], 5); T; T := [[<1,2>],[<3,4>]]; Append(~T[1], <5,6>); T[2] cat:= [<7,8>]; T;", "[ { 1, 5 }, { 2 } ] [ [ <1, 2>, <5, 6> ], [ <3, 4>, <7, 8> ] ]"],
    ["T := [[1..3],[4..5]]; Append(~T[1], 6); T[2] cat:= [7]; T;", "[ [ 1, 2, 3, 6 ], [ 4, 5, 7 ] ]"],
    ["T := [[1],[2]]; Append(~T[3], 5);", "Runtime error in '[]': Index 1 (3) should be in the range [1 .. 2]"],
    ["T := [[1],[2]]; i := 1; Append(~T[i], i); i +:= 1; Append(~T[i], i); T;", "[ [ 1, 1 ], [ 2, 2 ] ]"],
    ["P<x> := PolynomialRing(Integers()); T := [[x],[x^2]]; Append(~T[1], 3); T[2] cat:= [x+1]; T; Parent(T[1][2]);", "[ [ x, 3 ], [ x^2, x + 1 ] ] Univariate Polynomial Ring in x over Integer Ring"],
    ["T := [[1,2],[3]]; a := T[1]; T[1] cat:= [4]; b := T[1]; T[1] cat:= [5]; a, b, T[1];", "[ 1, 2 ] [ 1, 2, 4 ] [ 1, 2, 4, 5 ]"],
    ["T := [[1],[2]]; Append(~T[1], true);", "Runtime error in 'Append': Cannot coerce element into the universe"],
    ["K<w> := QuadraticField(2); T := [[w],[K|1]]; Append(~T[2], w+1); Append(~T[1], 2); T;", "[ [ w, 2 ], [ 1, w + 1 ] ]"],
  ]);
});

test("2000 elements appended to a sequence in a sequence, a list and a record take far under a minute", () => {
  // (each step copied the part: 23 s for the first line alone, and four times that for twice the length)
  const start = performance.now();
  rows([
    ["T := [[1],[1]]; for i in [1..2000] do Append(~T[1], i); T[2] cat:= [i]; end for; #T[1], #T[2];", "2001 2001"],
    ["L := [* [1] *]; r := rec<recformat<a>|a := [1]>; for i in [1..2000] do Append(~L[1], i); Append(~r`a, i); end for; #L[1], #r`a;", "2001 2001"],
  ]);
  assert.ok(performance.now() - start < WALL(40000));
});
