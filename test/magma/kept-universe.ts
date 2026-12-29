// What a universe of a collection, or the domain, the codomain or the graph of a map holds stays there as it was when the
// variable it came from is written into; and a loop over a large collection that writes into it and appends to it doesn't
// copy it in each round. Each value is Magma 2.18-5's. Each program is a process of its own: what an input holds anywhere
// (Append(~S, x), S cat:= T) changes how all of it is translated.
import { execFile } from "node:child_process";
import { test, assert, WALL, CLI } from "./_shared";

const alone = (src: string) => new Promise<string>((done) => {
  const p = execFile(process.execPath, [CLI, "--magma"], { timeout: WALL(120000) }, (e, out, err) => done(e ? `${e}${err}` : `${out}${err}`));
  p.stdin!.end(`${src}\n`);
});
const each = async (list: [string, string][]) => {
  for (let k = 0; k < list.length; k += 4) {
    const some = list.slice(k, k + 4), got = await Promise.all(some.map(([src]) => alone(src)));
    some.forEach(([src, out], i) => assert.equal(got[i].replace(/\s+/g, " ").trim(), out, src));
  }
};

test("a universe, a domain and a codomain keep their value when the variable they came from is written into, as Magma", async () => {
  await each([
    ["S := [1]; U := [S | 1]; S[1] := 9; Universe(U); S;",
      "[ 1 ] [ 9 ]"],
    ["S := [[1]]; U := [S[1] | 1]; S[1][1] := 7; Universe(U); S;",
      "[ 1 ] [ [ 7 ] ]"],
    ["S := [[1]]; U := [S | [1]]; S[1] := [9]; Universe(U); S;",
      "[ [ 1 ] ] [ [ 9 ] ]"],
    ["S := [[1]]; U := [S | [1]]; S[1][1] := 9; Universe(U); S;",
      "[ [ 1 ] ] [ [ 9 ] ]"],
    ["S := [[1]]; Q := map<S -> {1} | <S[1],1>>; S[1] cat:= [2]; Domain(Q); S;",
      "[ [ 1 ] ] [ [ 1, 2 ] ]"],
    ["S := [[1]]; Append(~S[1], 2); Q := map<{1} -> S | <1,S[1]>>; Append(~S[1], 3); Codomain(Q); S;",
      "[ [ 1, 2 ] ] [ [ 1, 2, 3 ] ]"],
    ["S := [1,2]; U := {S | 1}; S[1] := 9; Universe(U); S;",
      "[ 1, 2 ] [ 9, 2 ]"],
    ["S := [1,2]; U := {@ S | 1 @}; S[2] := 9; Universe(U); S;",
      "[ 1, 2 ] [ 1, 9 ]"],
    ["S := [1,2]; U := {* S | 1 *}; S[3] := 9; Universe(U); S;",
      "[ 1, 2 ] [ 1, 2, 9 ]"],
    ["S := [1,2]; U := [S | x : x in S]; S[1] := 9; Universe(U); S;",
      "[ 1, 2 ] [ 9, 2 ]"],
    ["S := [1,2]; U := [S|]; S[1] := 9; Universe(U); S;",
      "[ 1, 2 ] [ 9, 2 ]"],
    ["S := [1,2]; f := func<T | [T | 1]>; U := f(S); S[1] := 9; Universe(U); S;",
      "[ 1, 2 ] [ 9, 2 ]"],
    ["S := {1,2}; U := [S | 1]; Include(~S, 3); Universe(U); S;",
      "{ 1, 2 } { 1, 2, 3 }"],
    ["S := {1,2}; Include(~S, 4); U := [S | 1]; Include(~S, 3); Universe(U); S;",
      "{ 1, 2, 4 } { 1, 2, 3, 4 }"],
    ["S := {1,2}; Include(~S, 4); f := func<T | [T | 1]>; U := f(S); Include(~S, 3); Exclude(~S, 1); Universe(U); S;",
      "{ 1, 2, 4 } { 2, 3, 4 }"],
    ["S := [1]; Append(~S, 2); f := func<T | [T | 1]>; U := f(S); Append(~S, 3); S[1] := 5; Universe(U); S;",
      "[ 1, 2 ] [ 5, 2, 3 ]"],
    ["S := [* [1,2], 3 *]; U := [S[1] | 1]; S[1][1] := 9; Universe(U); S;",
      "[ 1, 2 ] [* [ 9, 2 ], 3 *]"],
    ["r := rec<recformat<a> | a := [1,2]>; U := [r`a | 1]; r`a[1] := 9; Universe(U); r`a;",
      "[ 1, 2 ] [ 9, 2 ]"],
    ["S := <[1,2], 3>; U := [S[1] | 1]; S[1][1] := 9; Universe(U); S;",
      "[ 1, 2 ] <[ 9, 2 ], 3>"],
    ["S := [1,2]; Q := map<S -> S | x :-> x>; S[1] := 9; Domain(Q); Codomain(Q); S;",
      "[ 1, 2 ] [ 1, 2 ] [ 9, 2 ]"],
    ["S := [1,2]; Q := hom<Integers() -> Integers() | x :-> x>; R := map<S -> Integers() | x :-> Q(x)>; S[1] := 9; Domain(R); R(1);",
      "[ 1, 2 ] 1"],
    ["S := [[1,2],[3]]; U := []; for x in S do Append(~U, [x|]); S[1][1] +:= 1; end for; Universe(U[1]); Universe(U[2]); S;",
      "[ 1, 2 ] [ 1, 2 ] [ [ 3, 2 ], [ 3 ] ]"],
    ["S := [1,2]; L := [* *]; for i in [1..3] do Append(~L, [S|]); S[1] +:= 1; end for; [* Universe(x) : x in L *]; S;",
      "[* [ 1, 2 ], [ 2, 2 ], [ 3, 2 ] *] [ 4, 2 ]"],
    ["procedure p(~T, ~U) U := [T | 1]; T[1] := 9; end procedure; S := [1,2]; U := 0; p(~S, ~U); Universe(U); S;",
      "[ 1, 2 ] [ 9, 2 ]"],
    ["procedure p(~T, ~U) U := {T | 1}; end procedure; S := {1,2}; U := 0; Include(~S, 3); p(~S, ~U); Include(~S, 4); Universe(U); S;",
      "{ 1, 2, 3 } { 1, 2, 3, 4 }"],
    ["S := [1,2]; U := [S | 1]; V := [Universe(U) | 2]; S[1] := 9; Universe(U); Universe(V); W := Universe(U); W[1] := 7; Universe(U); W;",
      "[ 1, 2 ] [ 1, 2 ] [ 1, 2 ] [ 7, 2 ]"],
    ["A := AssociativeArray(); A[1] := [1,2]; U := [A[1] | 1]; A[1][1] := 9; Universe(U); A[1];",
      "[ 1, 2 ] [ 9, 2 ]"],
    ["S := [GF(5) | 1,2]; U := [S | 1]; S[1] := 4; Universe(U); S;",
      "[ 1, 2 ] [ 4, 2 ]"],
    ["S := [[[1]]]; U := [S[1] | [1]]; S[1][1][1] := 7; Universe(U); S; S[1][1][1] := 8; Universe(U); S;",
      "[ [ 1 ] ] [ [ [ 7 ] ] ] [ [ 1 ] ] [ [ [ 8 ] ] ]"],
    ["S := [1,2]; U := [S | 1]; T := S; T[1] := 9; S[2] := 8; Universe(U); S; T;",
      "[ 1, 2 ] [ 1, 8 ] [ 9, 2 ]"],
    ["S := [1,2]; U := [S | 1]; S cat:= [3]; S[1] := 9; Universe(U); S;",
      "[ 1, 2 ] [ 9, 2, 3 ]"],
    ["S := [[1],[2]]; U := [S | [1]]; Append(~S[1], 5); S[2] cat:= [6]; Universe(U); S;",
      "[ [ 1 ], [ 2 ] ] [ [ 1, 5 ], [ 2, 6 ] ]"],
    ["S := [1,2,3]; U := [S | 1]; Reverse(~S); Universe(U); S; Sort(~S); Universe(U); Remove(~S, 1); Universe(U); S;",
      "[ 1, 2, 3 ] [ 3, 2, 1 ] [ 1, 2, 3 ] [ 1, 2, 3 ] [ 2, 3 ]"],
    ["S := [1,2]; Q := map<S -> S | x :-> x>; T := [S | Q(2)]; S[2] := 5; Domain(Q); Universe(T); Q(2);",
      "[ 1, 2 ] [ 1, 2 ] 2"],
    ["S := [1,2]; U := [S | 1]; U[2] := 2; S[1] := 9; Append(~U, 2); U; Universe(U);",
      "[ 1, 2, 2 ] [ 1, 2 ]"],
    ["G := [[i] : i in [1..16384]]; S := [0]; for x in G do Append(~S,x[1]); U := [[S] | S]; S[1] := x[1]; if x[1] eq 2 then break; end if; end for; U[1]; Universe(U)[1];",
      "[ 1, 1, 2 ] [ 1, 1, 2 ]"],
    ["G := [[i] : i in [1..16384]]; S := [1]; for row in G do S[1] := 2; Append(~S,3); Q := map<{[2,3]} -> {1} | <S,1>>; S[1] := 9; break; end for; Q([2,3]);",
      "1"],
    ["S := [[[1],[2]]]; for x in S do S[1][2] := [9]; U := [x | [1]]; end for; S[1][1][1] := 7; Universe(U)[1][1]; S;",
      "1 [ [ [ 7 ], [ 9 ] ] ]"],
    ["S := [[[1],[2]]]; for x in S do S[1][2] := [9]; U := map<x -> x | y :-> y>; end for; S[1][1][1] := 7; Domain(U); Codomain(U); S;",
      "[ [ 1 ], [ 2 ] ] [ [ 1 ], [ 2 ] ] [ [ [ 7 ], [ 9 ] ] ]"],
    ["S := [1]; U := [[S] | S]; S[1] := 5; U; Universe(U); S;",
      "[ [ 1 ] ] [ [ 1 ] ] [ 5 ]"],
    ["S := [1]; Q := map<{[1]} -> {[1]} | <S,S>>; S[1] := 5; Q([1]); Q; S;",
      "[ 1 ] Mapping from: { [ 1 ] } to { [ 1 ] } <[ 1 ], [ 1 ]> [ 5 ]"],
    ["S := [1]; Q := map<{[1]} -> {[1]} | S -> S>; Append(~S, 5); S[1] := 7; Q([1]); S;",
      "[ 1 ] [ 7, 5 ]"],
    ["S := [1]; Append(~S, 2); Q := map<{S} -> {S} | [<S,S>]>; Append(~S, 5); Q([1,2]); Domain(Q); S;",
      "[ 1, 2 ] { [ 1, 2 ] } [ 1, 2, 5 ]"],
    ["S := {1}; Include(~S, 2); Q := map<{S} -> {S} | <S,S>>; Include(~S, 5); Q({1,2}); Domain(Q); S;",
      "{ 1, 2 } { { 1, 2 } } { 1, 2, 5 }"],
    ["S := {1}; Include(~S, 2); U := {{S} | S}; Include(~S, 5); Exclude(~S, 1); U; Universe(U); S;",
      "{ { 1, 2 } } { { 1, 2 } } { 2, 5 }"],
    ["S := [1]; U := {[<S,1>] | <S,1>}; S[1] := 9; U; Universe(U); S;",
      "{ <[ 1 ], 1> } [ <[ 1 ], 1> ] [ 9 ]"],
    ["S := [1]; U := [[<S,S>] | <S,S>]; S cat:= [4]; S[1] := 9; U; Universe(U); S;",
      "[ <[ 1 ], [ 1 ]> ] [ <[ 1 ], [ 1 ]> ] [ 9, 4 ]"],
    ["S := [[1],[2]]; U := [[S[1]] | S[1]]; S[1][1] := 9; Append(~S[1], 3); U; Universe(U); S;",
      "[ [ 1 ] ] [ [ 1 ] ] [ [ 9, 3 ], [ 2 ] ]"],
    ["S := [[1],[2]]; U := [S | S[1]]; T := S; T[1][1] := 8; S[2][1] := 9; Universe(U); T; S;",
      "[ [ 1 ], [ 2 ] ] [ [ 8 ], [ 2 ] ] [ [ 1 ], [ 9 ] ]"],
    ["S := [[1],[2]]; U := [S | S[1]]; V := Universe(U); V[1][1] := 8; Universe(U); V; S; W := [V | [8]]; V[2] cat:= [5]; Universe(W); V;",
      "[ [ 1 ], [ 2 ] ] [ [ 8 ], [ 2 ] ] [ [ 1 ], [ 2 ] ] [ [ 8 ], [ 2 ] ] [ [ 8 ], [ 2, 5 ] ]"],
    ["S := [1,2]; A := AssociativeArray(S); A[1] := 4; S[1] := 9; Universe(A); S;",
      "[ 1, 2 ] [ 9, 2 ]"],
    ["S := [1]; Q := map<{1} -> {S} | x :-> S>; S[1] := 5; Q(1); T := Q(1); T[1] := 8; Q(1); S;",
      "[ 1 ] [ 1 ] [ 5 ]"],
    ["S := [1]; Q := map<{1} -> {S} | <1,S>>; T := Q(1); T[1] := 8; Q(1); Append(~T, 1); Q(1); S; T;",
      "[ 1 ] [ 1 ] [ 1 ] [ 8, 1 ]"],
    ["S := [[1,2],[3]]; U := [S | [3]]; for x in S do Append(~S[1], #x); S[2][1] := 0; end for; Universe(U); S;",
      "[ [ 1, 2 ], [ 3 ] ] [ [ 1, 2, 2, 1 ], [ 0 ] ]"],
    ["procedure p(~T, ~U) Append(~T, 3); U := [[T] | T]; T[1] := 9; Append(~T, 4); end procedure; S := [1,2]; U := 0; p(~S, ~U); Universe(U); U; S;",
      "[ [ 1, 2, 3 ] ] [ [ 1, 2, 3 ] ] [ 9, 2, 3, 4 ]"],
    ["S := [[1],[2]]; f := func<T | [[T] | T]>; U := f(S); S[1][1] := 5; Append(~S[2], 6); Universe(U); U; S;",
      "[ [ [ 1 ], [ 2 ] ] ] [ [ [ 1 ], [ 2 ] ] ] [ [ 5 ], [ 2, 6 ] ]"],
    ["S := [[[1]],[[2]]]; U := [S[1] | [1]]; V := [S | S[2]]; S[1][1][1] := 5; S[2][1] cat:= [6]; Universe(U); Universe(V); V; S;",
      "[ [ 1 ] ] [ [ [ 1 ] ], [ [ 2 ] ] ] [ [ [ 2 ] ] ] [ [ [ 5 ] ], [ [ 2, 6 ] ] ]"],
    ["S := [1..3]; U := [[S] | S]; S[1] := 7; Universe(U); U; S;",
      "[ [ 1 .. 3 ] ] [ [ 1 .. 3 ] ] [ 7, 2, 3 ]"],
    ["G := [[i] : i in [1..16384]]; S := [[0]]; for x in G do Append(~S[1],x[1]); U := [S | S[1]]; S[1][1] := x[1]; Append(~S,[x[1]]); if x[1] eq 2 then break; end if; end for; U; Universe(U); S;",
      "[ [ 1, 1, 2 ] ] [ [ 1, 1, 2 ], [ 1 ] ] [ [ 2, 1, 2 ], [ 1 ], [ 2 ] ]"],
    ["G := [[i] : i in [1..16384]]; S := {0}; T := [0]; for x in G do Include(~S,x[1]+5); T cat:= [x[1]]; U := {{S} | S}; Q := map<{T} -> {T} | <T,T>>; Exclude(~S,x[1]+5); T[1] := x[1]; if x[1] eq 3 then break; end if; end for; U; Universe(U); Domain(Q); Q; S; T;",
      "{ { 0, 8 } } { { 0, 8 } } { [ 2, 1, 2, 3 ] } Mapping from: { [ 2, 1, 2, 3 ] } to { [ 2, 1, 2, 3 ] } <[ 2, 1, 2, 3 ], [ 2, 1, 2, 3 ]> { 0 } [ 3, 1, 2, 3 ]"],
  ]);
});

test("large loops of other shapes that write into their collection and append to it keep Magma's values", async () => {
  await each([
    ["G := [* [[i,j] : j in [1..128]] : i in [1..150] *]; k := 1; t := 0; for row in G do k +:= 1; if k gt 140 then break; end if; G[k][1][1] := 5; G cat:= [* k *]; t +:= row[1][1]; end for; #G; t; G[5][1]; G[179];",
      "289 9730 [ 5, 1 ] 30"],
    ["G := [[[[i,j] : j in [1..128]] : i in [1..150]]]; k := 1; t := 0; for row in G[1] do k +:= 1; if k gt 4 then break; end if; G[1][k][1][1] := 5; Append(~G[1], [[k,k]]); t +:= row[1][1]; end for; #G[1]; t; G[1][2][1]; G[1][5][1]; G[1][153];",
      "153 6 [ 5, 1 ] [ 5, 1 ] [ [ 4, 4 ] ]"],
    ["G := [[[i,j] : j in [1..128]] : i in [1..150]]; k := 1; t := 0; H := [* *]; for row in G do k +:= 1; if k gt 12 then break; end if; Append(~G, [[k,k]]); if k mod 4 eq 0 then Append(~H, G); end if; G[k][1][1] := 5; t +:= row[1][1]; end for; #G; t; [#h : h in H]; [h[4][1][1] : h in H]; [h[7][1][1] : h in H];",
      "161 66 [ 153, 157, 161 ] [ 4, 5, 5 ] [ 7, 5, 5 ]"],
  ]);
});

test("a loop over a large collection that writes into it and appends to it keeps Magma's values, in far under a minute", async () => {
  // (150 rows of 128 pairs, more containers than a loop lists: both statements copied the whole collection in each round)
  const start = performance.now();
  await each([
    ["G := [[[i,j] : j in [1..128]] : i in [1..150]]; k := 1; t := 0; for row in G do k +:= 1; if k gt 140 then break; end if; G[k][1][1] := 5; Append(~G, [[k,k]]); t +:= row[1][1]; end for; #G; t; &+[&+[x[1]*x[2] : x in r] : r in G];",
      "289 9730 94414515"],
    ["G := [[[i,j] : j in [1..128]] : i in [1..150]]; k := 1; t := 0; for row in G do k +:= 1; if k gt 140 then break; end if; Append(~G, [[k,k]]); G[k][1][1] := 5; G[#G][1][2] := 7; t +:= row[1][1]; end for; #G; t; &+[&+[x[1]*x[2] : x in r] : r in G];",
      "289 9730 93559109"],
  ]);
  assert.ok(performance.now() - start < WALL(40000));
});

test("a list of plain values read 4000 times in an input that appends to one takes far under a minute", async () => {
  // (each read went through the whole list)
  const start = performance.now();
  await each([["g := func<T, i | #T + i>; L := [* i : i in [1..20000] *]; Append(~L, 1); t := 0; for i in [1..4000] do t +:= g(L, i); end for; t;", "88006000"]]);
  assert.ok(performance.now() - start < WALL(40000));
});
