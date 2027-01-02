// Matrix groups over finite fields in Magma mode (lib/_magma_matgroups.py): orders and products beside ones counted and
// multiplied here with plain matrices, generators and short answers beside Magma V2.18-5's on our own questions, and what would show
// Magma's other choices refused in words.
import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { join } from "node:path";

const cli = join(__dirname, "..", "src", "cli.js");
const WALL = (ms: number) => ms * (Number(process.env.SAGEBRUSH_TIME_SCALE) || 1);
const magma = (input: string) => {
  const r = spawnSync(process.execPath, [cli, "--magma"], { input, encoding: "utf8", timeout: WALL(60000) });
  return r.stdout + r.stderr;
};

test("orders, products and membership of matrix groups agree with plain matrices", () => {
  const out = magma(`
// the 2 x 2 matrices of nonzero determinant, and of determinant 1
function Count(q)
  F := GF(q); n := 0; s := 0;
  for a, b, c, d in F do e := a*d - b*c; if e ne 0 then n +:= 1; end if; if e eq 1 then s +:= 1; end if; end for;
  return [n, s];
end function;
print "orders", [ [#GL(2, q), #SL(2, q)] eq Count(q) : q in [2, 3, 4, 5] ];
print "more", #GL(3, 2), #GL(1, 7), #SL(1, 7), #SL(3, GF(4)), #GeneralLinearGroup(2, 3), #SpecialLinearGroup(2, 3);
// the closure of some matrices under multiplication
function Closure(F, gens)
  all_ := [ Eltseq(IdentityMatrix(F, 2)) ]; i := 1;
  while i le #all_ do
    for g in gens do
      x := Eltseq(Matrix(F, 2, 2, all_[i]) * Matrix(F, 2, 2, g));
      if Position(all_, x) eq 0 then Append(~all_, x); end if;
    end for;
    i +:= 1;
  end while;
  return all_;
end function;
ok := [];
for q in [3, 4] do
  F := GF(q); z := PrimitiveElement(F);
  for gens in [ [[F|1,1,0,1]], [[F|1,1,0,1],[F|1,0,1,1]], [[F|z,0,0,1],[F|0,1,1,0]], [[F|0,1,-1,0]], [[F|z,0,0,z],[F|1,1,0,1]] ] do
    M := sub< GL(2, F) | gens >; C := Closure(F, gens);
    Append(~ok, #M eq #C and forall{ x : x in C | Matrix(F, 2, 2, x) in M } and
      #[ 1 : a, b, c, d in F | a*d - b*c ne 0 and Matrix(F, 2, 2, [a,b,c,d]) in M ] eq #C);
  end for;
end for;
print "closures", #ok, Set(ok);
F := GF(5); G := GL(2, F); ok := [];
for i in [1..10] do
  g := Random(G); h := Random(G); A := Matrix(g); B := Matrix(h);
  Append(~ok, Matrix(g*h) eq A*B and Matrix(g/h) eq A*B^-1 and Matrix(g^h) eq B^-1*A*B and Matrix(g^-3) eq (A^-1)^3
    and Determinant(g) eq Determinant(A) and Trace(g) eq Trace(A) and g^Order(g) eq Id(G)
    and forall{ d : d in Divisors(Order(g)) | d eq Order(g) or not IsId(g^d) } and g^(Order(g)*10^40 + 1) eq g);
end for;
print "elements", Set(ok);
`);
  assert.equal(out.replace(/\s+/g, " ").trim(), "orders [ true, true, true, true ] more 168 6 1 60480 48 24 closures 10 { true } elements { true }");
});

test("groups made by MatrixGroup and sub, and questions about them", () => {
  const out = magma(`
G := GL(2, 3); S := SL(2, GF(3)); M := MatrixGroup< 2, GF(3) | [1,1,0,1], [0,1,2,0] >;
print 1, Type(G), Type(G!1), M eq S, S ne G, S subset G, G subset S, Index(G, S), #sub< G | >, #sub< G | M, [2,0,0,1] >;
print 2, Ngens(M), Eltseq(M.2), Parent(M.1) eq M, Degree(M), BaseRing(M) eq GF(3), M.1 in G, G![2,0,0,1] in S;
print 3, IsAbelian(G), IsAbelian(GL(1, 7)), IsSolvable(G), IsPerfect(SL(2, 5)), IsSimple(SL(2, 4)), IsSimple(SL(2, 5)), Exponent(G), #Center(SL(2, 5));
g := M.1; h := M.2;
print 4, #{ g, h, g^4 }, g eq G![1,1,0,1], g ne h, Index([h, g], g), Parent(g*(G![2,0,0,1])) eq G, Order(h);
K<w> := GF(4); k := SL(2, K)![w,0,0,w^2];
print 5, Order(k), Eltseq(k), Determinant(k);
s := [h, g]; Append(~s, g); t := {g}; Include(~t, h); A := AssociativeArray(); A[g] := 1;
print 6, #s, &*s eq h*g*g, #t, A[G![1,1,0,1]], IsDefined(A, h), #{G, GL(2, 3), S};
`);
  assert.equal(out.replace(/\s+/g, " ").trim(), [
    "1 GrpMat GrpMatElt true true true false 2 1 48",
    "2 2 [ 0, 1, 2, 0 ] true 2 true true false",
    "3 false true true true true false 24 2",
    "4 2 true true 2 true 4",
    "5 3 [ w, 0, 0, w^2 ] 1",
    "6 3 true 2 1 false 2",
  ].join(" "));
});

test("generators, orders and short answers are the ones Magma V2.18-5 gives", () => {
  // (single facts of a run of our own questions: the entries of each generator, row by row, orders and short answers)
  const facts: [string, string][] = [
    ["[Eltseq(GL(2, 3).i) : i in [1, 2]];", "[ [ 2, 0, 0, 1 ], [ 2, 1, 2, 0 ] ]"],
    ["[Eltseq(GL(2, 5).i) : i in [1, 2]];", "[ [ 2, 0, 0, 1 ], [ 4, 1, 4, 0 ] ]"],
    ["[Eltseq(GL(3, 3).i) : i in [1, 2]];", "[ [ 2, 0, 0, 0, 1, 0, 0, 0, 1 ], [ 2, 0, 1, 2, 0, 0, 0, 2, 0 ] ]"],
    ["[Eltseq(SL(2, 3).i) : i in [1, 2]];", "[ [ 1, 1, 0, 1 ], [ 0, 1, 2, 0 ] ]"],
    ["[Eltseq(SL(2, 5).i) : i in [1, 2]];", "[ [ 2, 0, 0, 3 ], [ 4, 1, 4, 0 ] ]"],
    ["[Eltseq(SL(2, 7).i) : i in [1, 2]];", "[ [ 3, 0, 0, 5 ], [ 6, 1, 6, 0 ] ]"],
    ["[Eltseq(SL(3, 2).i) : i in [1, 2]];", "[ [ 1, 1, 0, 0, 1, 0, 0, 0, 1 ], [ 0, 0, 1, 1, 0, 0, 0, 1, 0 ] ]"],
    ["[Eltseq(SL(3, 3).i) : i in [1, 2]];", "[ [ 1, 1, 0, 0, 1, 0, 0, 0, 1 ], [ 0, 0, 1, 2, 0, 0, 0, 2, 0 ] ]"],
    ["K<w> := GF(4); [Eltseq(GL(2, K).i) : i in [1, 2]];", "[ [ w, 0, 0, 1 ], [ 1, 1, 1, 0 ] ]"],
    ["[Eltseq(SL(2, K).i) : i in [1, 2]];", "[ [ w, 0, 0, w^2 ], [ 1, 1, 1, 0 ] ]"],
    ["Ngens(GL(1, 7)), Ngens(GL(1, 2)), Ngens(SL(1, 7)), Eltseq(GL(1, 7).1);", "1 0 0 [ 3 ]"],
    ["GL(2, 7);", "GL(2, GF(7))"],
    ["GL(2, GF(4));", "GL(2, GF(2, 2))"],
    ["Eltseq(GL(2, 3).0);", "[ 1, 0, 0, 1 ]"],
    ["IsNilpotent(GL(2, 3)), IsCyclic(GL(1, 7)), Dimension(GL(2, 3));", "false true 2"],
    ["FactoredOrder(GL(4, 3));", "[ <2, 9>, <3, 6>, <5, 1>, <13, 1> ]"],
    ["NumberOfClasses(GL(2, 3));", "8"],
    ["#{ x : x in GL(2, 3) | Order(x) eq 2 }, #Set(SL(2, 3));", "13 24"],
    ["J<a, b> := GL(2, 3); J.1 eq a, J.2 eq b;", "true true"],
  ];
  const out = magma(facts.map(([x], i) => `print "==${i}==";\n${x.replace(/(?<=^|; )(?=[^;]*;$)/, "print ")}\n`).join("")).replace(/\s+/g, " ") + " ";
  facts.forEach(([x, want], i) => {
    const at = out.indexOf(`==${i}== `) + `==${i}== `.length;
    assert.equal(out.slice(at, i + 1 < facts.length ? out.indexOf(`==${i + 1}==`) : undefined).trim(), want, x);
  });
});

test("a printed matrix group names its degree, field and generators, and its order once that was asked for", () => {
  const out = magma(`
M := MatrixGroup< 2, GF(5) | [1,2,0,1], [3,0,0,2] >; M; print "then"; #M; M;
print "sub"; H := GL(2, 5); sub< H | >;
`);
  const gens = "Generators:\n    [1 2]\n    [0 1]\n\n    [3 0]\n    [0 2]\n";
  // (of order 20: [3,0,0,2] has order 4 and turns the group of order 5 made by the other one into itself)
  assert.ok(out.startsWith(`MatrixGroup(2, GF(5))\n${gens}then\n20\nMatrixGroup(2, GF(5)) of order 2^2 * 5\n${gens}sub\n`), out);
  assert.match(out, /^MatrixGroup\(2, GF\(5\)\) of order 1\nMapping from: MatrixGroup\(2, GF\(5\)\) of order 1 to GrpMat: H\n/m);
  assert.doesNotMatch(out, /error/);
});

test("errors about matrix groups say which argument is wrong and what is allowed", () => {
  const errors: [string, string][] = [
    ["GL(2, 6);", "Runtime error in 'GL': Argument 2 must be a prime power, not 6"],
    ["SL(0, 3);", "Runtime error in 'SL': Argument 1, the degree, must be at least 1, not 0"],
    ["GL(2, 3) ! [1,1,1,1];", "Runtime error in '!': Argument 2, a singular matrix, is not in the matrix group"],
    ["GL(2, 3) ! [1,2,3];", "Runtime error in '!': Argument 2 must have 4 entries, not 3"],
    ["SL(2, 3) ! [2,0,0,1];", "Runtime error in '!': Argument 2 is not in the matrix group"],
    ["GL(2, 3).5;", "Runtime error in '.': Argument 2, the number of a generator, must be at most 2, not 5"],
    ["GL(2, 3).1 * GL(2, 5).1;", "Runtime error in '*': The two elements must be matrices of one size over one field, not 2 by 2 over GF(3) and 2 by 2 over GF(5)"],
    ["SL(2, 3, 4);", "Runtime error in 'SL': Bad argument types"],
    ["[1,1,0,1] in GL(2, 3);", "Runtime error in 'in': Bad argument types"]];
  const said = magma(errors.map(([x]) => x + "\n").join("")).replace(/\s+/g, " ");
  for (const [x, want] of errors) assert.ok(said.includes(want), `${x}: ${want}\n${said}`);
});

test("IsNilpotent, DerivedSubgroup, IsCyclic and sets of elements beside counts made from the elements", () => {
  const out = magma(`
F := GF(3); G := GL(2, F); ok := [];
for gens in [ [[F|0,1,2,0],[F|1,1,1,2]], [[F|1,1,0,1],[F|2,0,0,1]], [[F|1,1,0,1],[F|2,0,0,2]], [[F|0,1,1,0],[F|2,0,0,1]] ] do
  M := sub< G | gens >; S := Set(M); n := #M;
  // nilpotent: elements of coprime orders commute
  nil := forall{ <x, y> : x, y in M | Gcd(Order(x), Order(y)) ne 1 or x*y eq y*x };
  Append(~ok, #S eq n and IsNilpotent(M) eq nil and #sub< G | { (x, y) : x, y in S } > eq #DerivedSubgroup(M)
    and IsCyclic(M) eq exists{ x : x in M | Order(x) eq n } and LCM({ Order(x) : x in M }) eq Exponent(M));
  print n, nil, IsCyclic(M);
end for;
print ok, #DerivedSubgroup(GL(2, 2)), #DerivedSubgroup(SL(2, 3)), #DerivedSubgroup(GL(3, 2)), #DerivedSubgroup(GL(1, 5));
`);
  assert.equal(out.replace(/\s+/g, " ").trim(),
    "8 true false 6 false false 6 true true 8 true false [ true, true, true, true ] 3 8 168 1");
});

test("elements of two sizes or over two fields, or beside other values, are in no common set or sequence", () => {
  const start = "g := GL(2, 3)![1,1,0,1]; f := GL(2, 5)![1,1,0,1]; h := GL(2, 5)![2,0,0,1]; k := GL(3, 3)!1; A := Matrix(g); Z := Matrix(Integers(), 2, 2, [1,1,0,1]);\n";
  const none = ["g in {f}", "g in {h}", "g notin [h]", "{g} join {f}", "{g} meet {h}", "{g} diff {f}", "{g} subset {f}", "Position([f], g)", "[g] cat [f]", "{g} eq {f}",
    "[g] eq [f]", "{1} eq {g}", "{g} eq {1}", "{Z} eq {g}", "{A} eq {g}", "[g, f]", "{g, f}", "{g, k}", "{@ g, h @}", "{* g, A *}", "[g, A]", "[* g *] eq [* f *] or g eq f"];
  const out = magma(start + none.map((x, i) => `print "case ${i} ", ${x};\n`).join("") + 'print "same", {g} eq {SL(2, 3)![1,1,0,1]}, g in [SL(2, 3)![1,1,0,1]], #{g, SL(2, 3)!1, g^3}, {g} eq {}, [g] cat [] eq [g];\n');
  none.forEach((x, i) => assert.doesNotMatch(out, new RegExp(`^case ${i} `, "m"), x));
  assert.equal(out.match(/error/g)!.length, none.length, out);
  assert.match(out, /^same true true 2 false true$/m);
});

test("what only Magma can say about a matrix group is refused, a wrong argument with its name", () => {
  const yet = ["print DerivedSubgroup(GL(2, 3));", "Ngens(Center(GL(2, 7)));", "[ x : x in GL(2, 3) ];", "for x in GL(2, 3) do x; end for;",
    "Generators(GL(2, 3));", "IsPrimitive(GL(2, 3));", "WreathProduct(GL(2, 3), Sym(2));", "IsNormal(GL(2, 3), SL(2, 3));", "GL(2, 3) meet SL(2, 3);",
    "GL(2, 3) eq GL(2, 5);", "GL(2, Integers());", "MatrixGroup< 2, GF(3) | [1,0,0,1] >.1;", "MatrixGroup< 2, Integers() | [1,1,0,1] >;",
    "GL(2, 3)!1 + GL(2, 3)!1;", "3 in GL(2, 3);", "GL(2, 3)![[1,1],[0,1]];", "Transpose(GL(2, 3)!1);", "Nrows(GL(2, 3)!1);", "IsIrreducible(GL(2, 3));",
    "S := SL(2, 13); S eq SL(2, 13); S;", "S := SL(2, 17); T := SL(2, 17); #S; T;", "S := SL(2, 19); #sub< S | [2,0,0,1] >; S;", "IsAbelian(SL(2, 23)); SL(2, 23);",
    "S := SL(2, 11); IsAbelian(S); S;", "sub< GL(2, 3) | [1,1,0,1] >;"];
  const wrong: [string, string][] = [
    ["GL(2);", "Bad argument types"],
    ["SL(2, 3)![1,1,1,1];", "Argument 2, a singular matrix, is not in the matrix group"],
    ["#MatrixGroup< 2, GF(3) | [1,1,0,1], [1,1,1,1] >;", "(here number 2) that is no element of the group"],
    ["#sub< SL(2, 3) | [2,0,0,1] >;", "(here number 1) that is no element of the group"],
    ["Index(SL(2, 3), GL(2, 3));", "a group that is not a subgroup of argument 1 is not supported yet"],
    ["SylowSubgroup(GL(2, 3), 4);", "with 4, which is not prime, is not supported yet"]];
  const all = [...yet.map((x) => [x, "not supported yet"] as [string, string]), ...wrong];
  const out = magma(all.map(([x], i) => `print "case ${i}";\n${x}\n`).join("")).replace(/\s+/g, " ");
  all.forEach(([x, says], i) => {
    const said = out.slice(out.indexOf(`case ${i} `), i + 1 < all.length ? out.indexOf(`case ${i + 1} `) : undefined);
    assert.ok(said.includes(says) && /error/.test(said), `${x}: ${said}`);
  });
});
