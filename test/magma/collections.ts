// Magma rows: the universe of a collection's elements, set operations, holes in sequences (Magma 2.18-5's words; the
// values are pinned whole in magma-tests/test_stdin_collection_*.m, test_stdin_sequence_holes.m,
// test_stdin_map_images.m and test_stdin_ring_membership.m).
import { spawnSync } from "node:child_process";
import { test, assert, WALL, CLI } from "./_shared";

function session(rows: [string, string][]) {
  const src = rows.map(([stmt]) => `${stmt}\n"--";`).join("\n") + '\n"end";\n';
  const r = spawnSync(process.execPath, [CLI, "--magma"], { input: src, encoding: "utf8", timeout: WALL(120000) });
  assert.equal(r.status, 0, r.stderr);
  const parts = r.stdout.split(/\n?^--\n/m);
  assert.equal(parts.length, rows.length + 1, r.stdout);
  assert.equal(parts[rows.length].trim(), "end");
  assert.doesNotMatch(r.stdout, /TypeError|Traceback|object at 0x/);
  return parts.map((p) => p.replace(/\s+/g, " ").trim());
}

const checkErrors = (rows: [string, string][]) => {
  const parts = session(rows);
  rows.forEach(([stmt, said], i) => assert.ok(parts[i].endsWith(said), `${stmt}\n${parts[i]}`));
};

test("a collection whose elements have no universe, or don't go into the declared one, is Magma's error (#2924, #3031, #3439)", () => {
  const arg = (k: number) => `Runtime error in { ... }: Cannot coerce argument ${k} into the universe`;
  const seq = "Runtime error in [ ... ]: No valid universe containing all elements";
  const elt = "Runtime error in [ ... ]: Coerce failed for sequence element";
  checkErrors([
    ["{Integers() | 1/2};", arg(1)],
    ["{Integers() | 1, 1.5};", arg(2)],
    ["{@ Integers() | 1/2 @};", "Runtime error in {@ ... @}: Cannot coerce argument 1 into the universe"],
    ["{* Integers() | 1/2 *};", "Runtime error in sub< ... >: Cannot coerce argument 1 into the universe"],
    ["[Integers() | 1/2];", elt],
    ["[Integers() | 1, true];", elt],
    ["[Rationals() | 1, \"a\"];", elt],
    ["{Rationals() | 1.5};", arg(1)],
    ["{RealField(10) | \"a\"};", arg(1)],
    ["P<x> := PolynomialRing(Rationals()); {Rationals() | P!3, x};", arg(2)],
    ["Z<y> := PolynomialRing(Integers()); {Z | 1/2};", arg(1)],
    ["{1/3, GF(2)!1};", arg(2)],
    ["{1, 1.5, GF(3)!1};", arg(3)],
    ["[1.5, GF(2)!1];", seq],
    ["{<1>, <1, 2>};", arg(2)],
    ["[<1>, <1, 2>];", seq],
    ["{<1, 2>, <1, \"a\">};", arg(2)],
    ["{<1, 2>, 3};", arg(2)],
    ["{[1], [\"a\"]};", arg(2)],
    ["{1, Integers()};", arg(2)],
    ["fmt := recformat< t >; {<rec< fmt | t := 1 >>};", "Runtime error in { ... }: Invalid set universe (no hashing algorithm)"],
    ["F := FunctionField(Rationals()); #{F!1, 1.0};", arg(2)],
    ["U := {1, 2}; {U | 1, 3};", arg(2)],
    ["Include({U | 1}, 3);", "Runtime error in 'Include': Object is not in the set"],
    ["S := [U | 1]; Append(~S, 3);", "Runtime error in 'Append': Cannot coerce element into the universe"],
    ["S[1] := 3;", "Runtime error in :=: Sequence mutation failed"],
    ["{1/2} join {GF(3)!2};", "Runtime error in 'join': No valid universe containing all elements"],
    ["[1.5] cat [\"a\"];", "Runtime error in 'cat': Incompatible sequences"],
  ]);
});

test("membership, coercion, map application and incomplete sequences: Magma's errors (#2924, #3031, #3439)", () => {
  checkErrors([
    ["\"a\" in Integers();", "Runtime error in 'in': Bad argument types"],
    ["GF(3)!2 in Rationals();", "Runtime error in 'in': Bad argument types"],
    ["F := FunctionField(Rationals()); H := FunctionField(GF(5)); (H!1) in F;", "Runtime error in 'in': Arguments have no covering structure"],
    ["Integers()!1.5;", "Runtime error in '!': Illegal coercion LHS: RngInt RHS: FldReElt"],
    ["Integers()![1, 2];", "Runtime error in '!': Illegal coercion LHS: RngInt RHS: [RngIntElt]"],
    ["Rationals()!1.0;", "Runtime error in '!': Illegal coercion LHS: FldRat RHS: FldReElt"],
    ["S := []; S[2] := 1; Reverse(S);", "Runtime error in 'Reverse': Sequence 1 must be complete"],
    ["Sort(S);", "Runtime error in 'Sort': All of the sequence elements must be defined"],
    ["Max(S);", "Runtime error in 'Max': All of the sequence elements must be defined"],
    ["&+S;", "Runtime error in '&+': All of the sequence elements must be defined"],
    ["Remove(S, 3);", "Runtime error in 'Remove': Illegal sequence position"],
    ["Exclude({@ 1 @}, 1);", "Runtime error in 'Exclude': Bad argument types Argument types given: SetIndx[RngIntElt], RngIntElt"],
    ["f := map< Integers() -> Integers() | x :-> x + 1 >; f([1, 1/2]);", "Runtime error in map application: Element is not in the domain of the map"],
    ["f([[1, 2], [3]]);", "Runtime error in map application: Element is not in the domain of the map"],
    ["f({* 1 *});", "Runtime error in map application: Element is not in the domain of the map"],
    ["f(S);", "Runtime error in map application: Undefined sequence element"],
    // (a residue goes into Integers(m) when one modulus divides the other, a finite field's element from GF(m) itself)
    ["R := {Integers(6)!1}; Include(R, Integers(4)!3);", "Runtime error in 'Include': Illegal coercion"],
    ["Include(R, \"a\");", "Runtime error in 'Include': Illegal coercion"],
    ["Integers(4)!1 in R;", "Runtime error in 'in': No valid universe containing all elements"],
    ["Integers(4)!(Integers(6)!2);", "Runtime error in '!': Illegal coercion LHS: RngIntRes RHS: RngIntResElt"],
    ["Integers(6)!(GF(3)!2);", "Runtime error in '!': Illegal coercion LHS: RngIntRes RHS: FldFinElt"],
    ["Integers(3)!(GF(5)!4);", "Runtime error in '!': Illegal coercion LHS: RngIntRes RHS: FldFinElt"],
    // (a range of more than a machine word's elements: refused for its size, never walked)
    ["f([1..2^63]);", "rented through cocalc.ai."],
    ["Rationals()![1..2^63];", "Runtime error in '!': Sequence must have length 2 to lift into this field LHS: FldRat RHS: [RngIntElt]"],
    ["Integers()![1..2^63];", "Runtime error in '!': Illegal coercion LHS: RngInt RHS: [RngIntElt]"],
    ["{FunctionField(Integers()) | 1} join {FunctionField(GF(5)) | 1};", "elements of function fields over the integers and over a finite field in one collection are not supported yet"],
  ]);
});

test("elements that meet in the common universe: where Magma 2.18-5 miscounts, the right count (magma-tests/collections.deviations.md)", () => {
  const rows: [string, string][] = [
    // (the order written doesn't matter: Magma 2.18-5 drops one of the two when the integer comes first)
    ["#{* 1, 1.0, 2 *}, #{* 1.0, 1, 2 *}, #{* 3, GF(2)!1, 4 *}, #{* GF(2)!1, 3, 4 *};", "3 3 3 3"],
    // (1, 4 and 5 are 1, 1 and 2 in GF(3); Magma 2.18-5 says false, having compared the numbers of elements)
    ["{1, 4, 5} subset {GF(3)!2, 1};", "true"],
    ["{1, 4, 5} subset {GF(3)!1, 0};", "false"],
    // (1 and 6 are both 1 in GF(5); Magma 2.18-5 says true)
    ["{1, 6} eq {GF(5)!1, GF(5)!2};", "false"],
    ["[1..2^63] eq [1..2^63], [1..2^63] eq [1..2^64];", "true false"],
    ["{* 1, 6 *} join {* GF(5)!1 *};", "Runtime error in 'join': a multiset operation where different elements coincide in the universe is not supported yet"],
    // (a range's two elements; Magma 2.18-5 reads something else and says 148)
    ["Rationals()![1..4 by 3], Rationals()![3..3];", "1/4 3"],
    // (the images there are; Magma 2.18-5 says an image is "not computable" unless the pairs cover the domain)
    ["Image(pmap< {1, 2} -> Integers() | [<1, 5>] >);", "{ 5 }"],
  ];
  const parts = session(rows);
  rows.forEach(([stmt, want], i) => assert.ok(parts[i] === want || (want.startsWith("Runtime") && parts[i].endsWith(want)), `${stmt}\n${parts[i]}`));
});

test("rows shared many times in a sequence are read once when it is made", () => {
  const parts = session([
    ["A := [[1.5] : i in [1..1500]]; #[A : j in [1..3000]];", "3000"],
    ["B := [[1] : i in [1..1500]]; #([B : j in [1..3000]] cat [A]);", "3001"],
  ]);
  assert.deepEqual(parts.slice(0, 2), ["3000", "3001"]);
});

test("a structure is no sequence or set: &+, Max, Setseq and Seqset refuse it, Set takes it", () => {
  checkErrors([
    ["&+Integers(10);", "Runtime error in '&+': Bad argument types Argument types given: RngIntRes"],
    ["&*GF(5);", "Runtime error in '&*': Bad argument types Argument types given: FldFin"],
    ["&cat Integers(5);", "Runtime error in '&cat': Bad argument types Argument types given: RngIntRes"],
    ["&+Sym(3);", "Runtime error in '&+': Bad argument types Argument types given: GrpPerm"],
    ["&+Integers();", "Runtime error in '&+': Bad argument types Argument types given: RngInt"],
    ["&+5;", "Runtime error in '&+': Bad argument types Argument types given: RngIntElt"],
    ["&+<1,2>;", "Runtime error in '&+': Bad argument types Argument types given: Tup"],
    ["&and<true,false>;", "Runtime error in '&and': Bad argument types Argument types given: Tup"],
    ["&cat<[1],[2]>;", "Runtime error in '&cat': Bad argument types Argument types given: Tup"],
    ["&*<3,1>; &*<1/2,3>; Type(&*<1/2,2>); &*<5>; T := <2,3,4>; &*T; T; &*<x[1]^x[2] : x in Factorization(12)>;", "3 3/2 FldRatElt 5 24 <2, 3, 4> 12"],
    ["&*<GF(5)!2,3>; &*<Sym(3)!(1,2), Sym(3)!(1,3)>; &*<Matrix(1,2,[1,2]), Matrix(2,1,[3,4])>;", "1 (1, 2, 3) [11]"],
    ["#Set(Sym(4)); #Set(GF(9)); Set(Integers(3));", "24 9 { 0, 1, 2 }"],
    ["Setseq(Integers(3));", "Runtime error in 'Setseq': Bad argument types Argument types given: RngIntRes"],
    ["Seqset(Integers(3));", "Runtime error in 'Seqset': Bad argument types Argument types given: RngIntRes"],
    ["Max(Integers(3));", "Runtime error in 'Max': Bad argument types Argument types given: RngIntRes"],
    ["Min(Sym(3));", "Runtime error in 'Min': Bad argument types Argument types given: GrpPerm"],
    ["SetToSequence(Sym(3));", "Runtime error in 'SetToSequence': Bad argument types Argument types given: GrpPerm"],
    ["SequenceToSet(Integers(3));", "Runtime error in 'SequenceToSet': Bad argument types Argument types given: RngIntRes"],
    ["Random(Integers(10^9)) in Integers(10^9);", "true"],
    ["&+[1,2]; &+{1,2}; &*[1..5]; &cat[[1],[2]]; &join{{1},{2}}; &and[true,false]; Max([1,5,2]); Max({1,5}); Setseq({3}); Seqset([1,1]); &+[Integers()|]; &+{*1,1*};", "3 3 120 [ 1, 2 ] { 1, 2 } false 5 2 5 [ 3 ] { 1 } 0 2"],
    ["#[g : g in Sym(4)]; #{x : x in Integers(12)}; [x : x in Integers(4) | x ne 0];", "24 12 [ 1, 2, 3 ]"],
    ["Random(Sym(10)) in Sym(10); Random(Sym(200)) in Sym(200); Random(Sym(1));", "true true Id($)"],
  ]);
});

test("what would hold every element of a large structure is refused in a small heap, and the session goes on", () => {
  // (each of them ended the program with the heap full, or refused at a number of our own)
  const refused = ["S := Set(Integers(10^9));", "S := Set(Sym(10));", "S := { x : x in Sym(10) };", "for g in Sym(60) do g; break; end for;",
    "R<x> := PolynomialRing(GF(3)); a := [R|x]; a[1] := [1..10^8];"];
  const src = refused.map((l) => `"--"; ${l}\n`).join("") + `"--"; R := Integers(10^9); Random(R) in R; for x in R do x; break; end for;\n"end";\n`;
  const r = spawnSync(process.execPath, ["--max-old-space-size=96", CLI, "--magma"], { input: src, encoding: "utf8", timeout: WALL(60000) });
  assert.equal(r.status, 0, r.stderr);
  const parts = r.stdout.split(/^--\n/m).slice(1);
  refused.forEach((l, i) => assert.match(parts[i], /Not enough memory for this computation/, l));
  assert.equal(parts[refused.length], "true\n0\nend\n");
});

// Sort, Prune, Include and Exclude: rewritten from public sources: Magma 2.18's printed answers (the
// values are pinned whole in magma-tests/test_stdin_sort_forms.m and test_stdin_include_prune.m).
test("Sort by a comparison function that raises, sorts itself or gives no order: S keeps its value, and every sort ends", () => {
  const rows: [string, string][] = [
    ["S := [3, 1, 2]; Sort(~S, func<a, b | a div (b - 1)>);", "Runtime error in 'div': Division by zero"],
    ["S;", "[ 3, 1, 2 ]"],
    ["S := [3, 1, 2]; Sort(~S, func<a, b | \"x\">, ~p);", "Runtime error in 'Sort': The comparison function must return an integer, a rational or a real number, not a value of type MonStgElt"],
    ["S; assigned p;", "[ 3, 1, 2 ] false"],
    // (the state of the failed call is gone: these are not taken for calls by reference)
    ["Sort([3, 1, 2]); Prune([3, 1, 2]); Include([3], 1);", "[ 1, 2, 3 ] [ 3, 1 ] [ 3, 1 ]"],
    ["f := function(a, b) t := [b, a]; Sort(~t, func<x, y | y - x>, ~q); Sort(~t); return a - b; end function;", ""],
    ["S := [4, 2, 3, 1]; Sort(~S, f, ~p); S; p;", "[ 1, 2, 3, 4 ] (1, 4)"],
    // (no order at all)
    ["#Sort([1..1000], func<a, b | -1>), #Sort([1..1000], func<a, b | 1>), #Sort([1..1000], func<a, b | (a*b mod 3) - 1>);", "1000 1000 1000"],
    // (equal ones keep their places: Magma 2.18-5 may exchange them)
    ["T, p := Sort([5, 3, 9, 1, 3], func<a, b | a - b>); T; p;", "[ 1, 3, 3, 5, 9 ] (1, 4)(3, 5)"],
    ["Sort([3, 1, 2], func<a | a>);", "Runtime error in 'Sort': The comparison function must be a function of two arguments"],
  ];
  const parts = session(rows);
  rows.forEach(([stmt, want], i) => assert.ok(want.startsWith("Runtime") ? parts[i].endsWith(want) : parts[i] === want, `${stmt}\n${parts[i]}`));
});

test("a sort by a comparison function calls it at most n*ceil(log2 n) times", () => {
  // (each call prints a dot)
  const r = spawnSync(process.execPath, [CLI, "--magma"], { encoding: "utf8", timeout: WALL(60000),
    input: 'S := [ (i*7919) mod 1009 : i in [1..1000] ]; T := Sort(S, function(a, b) printf "."; return a - b; end function); T eq Sort(S);\n' });
  assert.equal(r.status, 0, r.stderr);
  const dots = r.stdout.split(".").length - 1;
  assert.ok(dots >= 999 && dots <= 10000, `${dots} calls`);
  assert.match(r.stdout, /true/);
});

test("ranges of 2^60 elements are sorted, cut and extended by their ends, and a million integers are sorted", () => {
  const rows: [string, string][] = [
    ["Sort([1..2^60]); Sort([2^60..1 by -1]);", "[ 1 .. 1152921504606846976 ] [ 1 .. 1152921504606846976 ]"],
    ["Prune([1..2^60]); Exclude([1..2^60], 1); Exclude([1..2^60], 2^60);", "[ 1 .. 1152921504606846975 ] [ 2 .. 1152921504606846976 ] [ 1 .. 1152921504606846975 ]"],
    ["Include([1..2^60], 7); Include([1..2^60], 2^60 + 1);", "[ 1 .. 1152921504606846976 ] [ 1 .. 1152921504606846977 ]"],
    ["S := [ -i : i in [1..10^6] ]; Sort(~S); S[1], S[10^6];", "-1000000 -1"],
  ];
  const parts = session(rows);
  rows.forEach(([stmt, want], i) => assert.equal(parts[i], want, stmt));
});

test("a sequence goes into a set of numbers by its coordinates, also a range (Magma 2.18-5 reads something else there)", () => {
  const parts = session([["Include({Integers() | }, [3..3]), Include({Rationals() | }, [1..2]), Include({GF(5) | }, [3..3]);", ""]]);
  assert.equal(parts[0], "{ 3 } { 1/2 } { 3 }");
});
