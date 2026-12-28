// Magma rows: what a sequence of sequences is among the vectors of a space (each value is Magma 2.18-5's).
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


test("a sequence of one row is a vector, for ! and for a map", () => {
  rows([
    ["V := VectorSpace(GF(3),2); g := map<V -> V | v :-> 2*v>; g([[1,2]]); V![[1,2]]; V![[1],[2]]; g([[1],[2]]); [[1,2]] @ g;", "(2 1) (1 2) (1 2) (2 1) (2 1)"],
    ["W := VectorSpace(Rationals(),2); h := map<W -> W | v :-> 2*v>; h([[1,2]]); W![[1/2,2]]; W![[1..2]]; <W![[1,2]],1>; Append([W.1],[[1,2]]); W.1 eq W![[1,0]];", "(2 4) (1/2 2) (1 2) <(1 2), 1> [ (1 0), (1 2) ] true"],
    ["R := RSpace(Integers(),2); r := map<R -> R | v :-> 3*v>; r([[1,2]]); r([[1],[2]]);", "(3 6) (3 6)"],
    ["H := sub<V|V.1>; k := map<H -> V | v :-> v>; k([[2,0]]); H![[2,0]];", "(2 0) (2 0)"],
    ["k([[1,1]]);", "Runtime error in map application: Element is not in the domain of the map"],
    ["H![[1,1]];", "Runtime error in '!': Result is not in the given structure LHS: ModTupFld RHS: [[]]"],
    ["V![[1,2,1]];", "Runtime error in '!': All sequences in sequence must have 2 elements for coercion into this matrix"],
    ["W![[]];", "Runtime error in '!': All sequences in sequence must have 2 elements for coercion into this matrix"],
    ["R![[1/2,1]];", "Runtime error in '!': Cannot coerce element 1 of sequence 1 into the coefficient ring"],
    ["V![[1/3,1]];", "Runtime error in '!': Cannot coerce element 1 of sequence 1 into the coefficient ring"],
  ]);
});

test("as many sequences as the degree are a vector's entries, each one a number as the ring's ! takes it", () => {
  rows([
    ["V := VectorSpace(GF(3),2); g := map<V -> V | v :-> 2*v>; W := VectorSpace(Rationals(),2); h := map<W -> W | v :-> 2*v>; R := RSpace(Integers(),2); r := map<R -> R | v :-> 3*v>;", ""],
    ["W![[1/2,3],[1]];", "Runtime error in '!': Cannot coerce sequence element 1 into the coefficient ring"],
    ["W![[1,2],[3,4]]; W![[6,-4],[5]]; h([[1,2],[3,4]]); h([[1,2],[3]]);", "(1/2 3/4) (-3/2 5) ( 1 3/2) (1 6)"],
    ["W![[1,0],[1]];", "Runtime error in '!': Cannot coerce sequence element 1 into the coefficient ring"],
    ["h([[1,2],[3,0]]);", "[ (2 4), (6 0) ]"],
    ["h([[1,2],[3,4],[5,6]]); r([[1,2],[3,4]]); g([[1,2],[2,2]]);", "[ (2 4), (6 8), (10 12) ] [ (3 6), ( 9 12) ] [ (2 1), (1 1) ]"],
    ["m := map<W -> Rationals() | v :-> v[1]>; m([[1,2],[3,4]]); m([[1,2],[3,4],[5,6]]);", "1/2 [ 1, 3, 5 ]"],
    ["R![[1,2],[3,4]];", "Runtime error in '!': Cannot coerce sequence element 1 into the coefficient ring"],
    ["F<w> := GF(4); U := VectorSpace(F,2); U![[1,0],[0,1]]; U![[w,1]]; U![[w],[1]];", "( 1 w) ( w 1) ( w 1)"],
    ["U![[w,w],[1,1]];", "Runtime error in '!': Cannot coerce sequence element 1 into the coefficient ring"],
    ["S := VectorSpace(Rationals(),3); S![[1,2],[3,4],[5]];", "(1/2 3/4 5)"],
    ["S![[1,2],[3,4]];", "Runtime error in '!': Sequence argument length (2) should be 1 to be coerced into a matrix or vector"],
    ["S![[1,2,3],[4,5,6]];", "Runtime error in '!': Sequence argument length (2) should be 1 to be coerced into a matrix or vector"],
  ]);
});

test("a sequence that is no vector is an error at the map, and vectors have an image each", () => {
  rows([
    ["V := VectorSpace(GF(3),2); g := map<V -> V | v :-> 2*v>; W := VectorSpace(Rationals(),2); h := map<W -> W | v :-> 2*v>; R := RSpace(Integers(),2); r := map<R -> R | v :-> 3*v>;", ""],
    ["h([1,2,3]);", "Runtime error in map application: Element is not in the domain of the map"],
    ["h([W.1,W.2]);", "[ (2 0), (0 2) ]"],
    ["h([[W.1,W.2]]);", "Runtime error in map application: Element is not in the domain of the map"],
    ["h([[1,2,3]]);", "Runtime error in map application: Element is not in the domain of the map"],
    ["g([1,2,3]);", "Runtime error in map application: Element is not in the domain of the map"],
    ["g([[V.1]]);", "Runtime error in map application: Element is not in the domain of the map"],
    ["W![W.1,W.2];", "Runtime error in '!': Illegal coercion LHS: ModTupFld RHS: [ModTupFldElt]"],
    ["V![V.1];", "Runtime error in '!': Illegal coercion LHS: ModTupFld RHS: [ModTupFldElt]"],
    ["V![1/3,1];", "Runtime error in '!': Cannot coerce sequence element 1 into the coefficient ring"],
  ]);
});

test("a row put in place of another is the vector's, a range is its coordinates; the categories of orders' elements", () => {
  rows([
    ["W := VectorSpace(Rationals(),2); h := map<W -> W | v :-> 2*v>; Q := [[3,4]]; Q[1] := [1,2]; Q; W!Q; h(Q); Q[1] := [7,8]; W!Q; Q[1][1] := 9; W!Q;", "[ [ 1, 2 ] ] (1 2) (2 4) (7 8) (9 8)"],
    ["Q[1] := [1,2,3]; W!Q;", "Runtime error in '!': All sequences in sequence must have 2 elements for coercion into this matrix"],
    ["R := RSpace(Integers(),2); Q := [[1,2,3]]; Q[1] := [5,6]; R!Q; Remove(~Q,1); Append(~Q,[7,7]); R!Q;", "(5 6) (7 7)"],
    ["V := VectorSpace(GF(3),2); g := map<V -> V | v :-> 2*v>; Q := [[1,1]]; Q[1] := [1,2]; V!Q; g(Q);", "(1 2) (2 1)"],
    ["V![1..2]; g([1..2]); V![[1..2]]; g([[1..2]]); W![1..2]; h([1..2]); R![[1..2]];", "(1 2) (2 1) (1 2) (2 1) (1 2) (2 4) (1 2)"],
    ["V![1..3];", "Runtime error in '!': Sequence argument length (3) should be 2 to be coerced into a matrix or vector"],
    ["S := [V.1]; Append(~S,[1..2]); S; Index(S,[1..2]); [1..2] in S; sub<V | V.1>![1..1 by 1];", "[ (1 0), (1 2) ] 2 true Runtime error in '!': Sequence argument length (1) should be 2 to be coerced into a matrix or vector"],
    ["O := MaximalOrder(QuadraticField(5)); C := MaximalOrder(CyclotomicField(5)); Type(O!1) eq RngQuadElt; Type(C!1) eq RngCycElt; RngQuadElt; RngCycElt; ISA(RngQuadElt,RngOrdElt); ISA(RngCycElt,FldElt);", "true true RngQuadElt RngCycElt true false"],
    ["r := rec<recformat<a : RngQuadElt> | a := O!2>; r`a;", "2"],
  ]);
});
