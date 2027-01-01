// Permutation groups and abelian groups, compared with Magma 2.18-5 on programs of our own.
import { spawnSync } from "node:child_process";
import { test, assert, CLI, WALL } from "./_shared";

function magma(lines: string[]) {
  const r = spawnSync(process.execPath, [CLI, "--magma"], { input: lines.join("\n") + "\n", encoding: "utf8", timeout: WALL(30000) });
  assert.equal(r.status, 0, r.error?.message ?? r.stderr);
  return r.stdout.trimEnd().split("\n");
}
const errors = (out: string[]) => out.filter((l) => /^Runtime error/.test(l));
const group = (n: number, order: string, ...gens: string[]) =>
  [`Permutation group acting on a set of cardinality ${n}`, ...(order ? ["Order = " + order] : []), ...gens.map((g) => "    " + g)];

test("the exponent and the centre of large permutation groups", () => {
  const out = magma([
    "[Exponent(Alt(n)) : n in [1..12] cat [16..18]]; Exponent(DirectProduct(Alt(8),Sym(5))); Exponent(Stabilizer(Alt(12),3)); Exponent(DirectProduct(Alt(9),CyclicGroup(7)));",
    "S := Sym(10); G := sub<S|(1,2)(6,7),(1,2,3,4,5)(6,7,8,9,10)>; Exponent(G), #G, #Centre(G); G := sub<S|(1,2),(1,2,3,4,5),(6,7,8)>; Exponent(G), #Centre(G), S!(6,7,8) in Centre(G);",
    "G := sub<Sym(12)|(1,2,3),(4,5,6),(1,4)(2,5)(3,6)(7,8),(9,10,11,12)>; Z := Center(G); #G, #Z, Sym(12)!(1,2,3)(4,5,6) in Z, Sym(12)!(1,2,3) in Z, IsNormal(G,Z);",
    "#Centre(DirectProduct(CyclicGroup(4),Sym(8))), #Centre(WreathProduct(CyclicGroup(3),Sym(8))), #Centre(DirectProduct(DihedralGroup(4),DihedralGroup(6)));",
    "Centre(DirectProduct(Sym(9),Sym(2))); Centre(DihedralGroup(4)); G := CyclicGroup(6); Centre(G);",
  ]);
  assert.deepEqual(out, [
    "[ 1, 1, 3, 6, 30, 60, 420, 420, 1260, 2520, 27720, 27720, 360360, 6126120, ", "12252240 ]", "420", "27720", "1260",
    "60 120 1", "60 3 true", "72 12 true false true", "4 3 4",
    ...group(11, "2", "(10, 11)"), ...group(4, "2", "(1, 3)(2, 4)"),
    "Permutation group G acting on a set of cardinality 6", "Order = 6 = 2 * 3", "    (1, 2, 3, 4, 5, 6)",
  ]);
});

test("the conjugate of a permutation group by a permutation", () => {
  const out = magma([
    "G := Sym(5); H := sub<G|(1,2),(3,4)>; H^(G!(1,5)); #(H^G.1), H^(G!(1,2)) eq H, H^(G!(1,3)) eq H; G^G.1 eq G; Alt(5)^(G!(1,2));",
    "sub<G|(1,2,3),(1,2)>^(G!(1,4)); H^(Sym(6)!(1,6)); H^5;",
  ]);
  assert.deepEqual(out.filter((l) => !/^$|^>>|^ *\^$|^Runtime error|^Argument types/.test(l)), [
    ...group(5, "", "(2, 5)", "(3, 4)"), "4 true false", "true", ...group(5, "60 = 2^2 * 3 * 5", "(3, 4, 5)", "(1, 3, 2)"),
    ...group(5, "", "(2, 3, 4)", "(2, 4)"),
  ]);
  assert.equal(errors(out).length, 2);
});

test("ncl, G/N and quo take the normal subgroup that the generators give", () => {
  const out = magma([
    "S := Sym(4); N, f := ncl<S|(1,2)(3,4)>; #N, IsNormal(S,N), N eq S, f(N.1) in N; #ncl<S|(1,2)>, #ncl<Sym(5)|(1,2,3)>, #ncl<S|>, #ncl<S|S.1,S.2>; ncl<S|Id(S)>;",
    "#(S/N), IsAbelian(S/Alt(4)), #(S/S), #(S/sub<S|>); #quo<S|(1,2)>, #quo<S|(1,2,3)>, #quo<S|(1,2)(3,4)>, #(Sym(10)/Alt(10));",
    "Q, q := quo<S|(1,2,3)>; Kernel(q) eq Alt(4), #Image(q), Image(q) eq Q;",
    "S/sub<S|(1,2)>;", "Alt(4)/S;", "S/Sym(5);", "S/5;",
  ]);
  assert.deepEqual(out.slice(0, 9), ["4 true false true", "24 60 1 24", ...group(4, "", "Id($)"), "Mapping from: GrpPerm: $, Degree 4 to GrpPerm: S",
    "6 true 1 24", "1 2 6 2", "true 2 true", ""]);
  assert.equal(errors(out).length, 4, out.join("\n"));
});

test("the kernel and the image of a homomorphism of permutation groups", () => {
  const out = magma([
    "S := Sym(4); T := Sym(3); f := hom<S->T|[T!(1,2),T!(1,3)]>; Kernel(f) eq sub<S|(1,2)(3,4),(1,3)(2,4)>; Image(f); f(S.1*S.2), f(S.1^2), #Kernel(f), #Image(f);",
    "g := hom<S->S|[S!(1,2),S!(1,2)]>; Image(g); Kernel(g) eq Alt(4); h := hom<S->S|[S.1,S.2]>; #Kernel(h), Image(h) eq S; h := hom<S->S|[Id(S),Id(S)]>; Kernel(h) eq S; Image(h);",
    "S := Sym(11); g := hom<S->S|[S.1^(S!(1,2,3)),S.2^(S!(1,2,3))]>; x := S!(1,5,3)(2,11); g(x) eq x^(S!(1,2,3)), #Kernel(g);",
    "S := Sym(4); hom<S->S|[S!(1,2),Id(S)]>;",
  ]);
  assert.deepEqual(out.slice(0, 18), [
    "true", ...group(3, "6 = 2 * 3", "(1, 2)", "(1, 3)"), "(1, 2, 3)", "Id(T)", "4 6",
    ...group(4, "2", "(1, 2)"), "true", "1 true", "true", ...group(4, "1"), "true 1", "",
  ]);
  assert.equal(errors(out).length, 1);
});

test("a program catches the errors that Magma gives too", () => {
  const caught = ["S/sub<S|(1,2)>", "Alt(4)/S", "S/Sym(5)", "S/5", "Alt(4)^(Sym(5)!(1,5))", "Index(Alt(4),S)", "Index(A,AbelianGroup([2]))", "Index(sub<A|A.1>,A)", "sub<A|A.1>/A"];
  const out = magma(["S := Sym(4); A := AbelianGroup([4,6]);", ...caught.map((c) => `try x := ${c}; "none"; catch e "caught"; end try;`),
    "try for x in AbelianGroup([0]) do x; end for; catch e \"caught\"; end try;",
    "try x := #AbelianGroup([0]); catch e \"caught\"; end try;"]);
  assert.deepEqual(out.slice(0, 10), Array(10).fill("caught"));
  assert.ok(!out.slice(10).includes("caught") && /not\s+supported yet/.test(out.join("\n")), out.join("\n"));
});

test("a subgroup that is the whole group is the group itself", () => {
  const out = magma(["G := PermutationGroup<5|(1,2,3,4,5),(1,2,3)>; DerivedSubgroup(G); G := PermutationGroup<5|(1,2)>; Stabilizer(G,4);"]);
  assert.deepEqual(out, ["Permutation group G acting on a set of cardinality 5", "Order = 60 = 2^2 * 3 * 5", "    (1, 2, 3, 4, 5)", "    (1, 2, 3)",
    "Permutation group G acting on a set of cardinality 5", "Order = 2", "    (1, 2)"]);
});

test("the elements of an abelian group", () => {
  const out = magma([
    "A := AbelianGroup([2,4]); [a : a in A]; #Set(A); [Eltseq(a) : a in AbelianGroup([3,3])];",
    "A := AbelianGroup([6,4]); #{a : a in A | 2*a eq A!0}, &+[Order(a) : a in AbelianGroup([6,10])], {* Order(a) : a in A *}; &+[a : a in A] in A; #[a : a in sub<A|2*A.1>];",
    "Representative(A), Identity(A), Id(A); IsIdentity(A!0), IsId(A.1); #Generators(A), NumberOfGenerators(A); TorsionSubgroup(A) eq A;",
    "Index(A,sub<A|A.1>), Index(A,A), Index(A,sub<A|>), #(A/sub<A|A.1>), #quo<A|[2,1]>, #sub<A|[3,2]>;",
  ]);
  assert.deepEqual(out.join("\n").split("\n8\n")[0].replace(/\s+/g, " "), "[ 0, A.1, A.2, A.1 + A.2, 2*A.2, A.1 + 2*A.2, 3*A.2, A.1 + 3*A.2 ]");
  assert.deepEqual(out.slice(out.indexOf("8") + 1), [
    "[", ...["0, 0", "1, 0", "2, 0", "0, 1", "1, 1", "2, 1", "0, 2", "1, 2", "2, 2"].map((v, i) => `    [ ${v} ]${i < 8 ? "," : ""}`), "]",
    "4 1029 {* 1, 2^^3, 3^^2, 4^^4, 6^^6, 12^^8 *}", "true", "3", "0", "0", "0", "true false", "2 2", "true", "4 1 24 4 2 2",
  ]);
});

test("abelian groups with summands of order 1 and infinite ones", () => {
  const out = magma([
    "A := AbelianGroup([6,4,1,0]); A; Invariants(A); A.3, 7*A.1+A.3-2*A.4, -A.4; Order(A.4), Order(A.1); AbelianGroup([0]); AbelianGroup([1]); AbelianGroup([0,-3]);",
    "B := AbelianGroup([0,0]); -B.1-B.2, B.1-B.2, 0*B.1; B.1 eq B.2; B![1,-1] + B.2; IsCyclic(B); Exponent(B);", "#B;", "FactoredOrder(B);",
  ]);
  assert.deepEqual(out.slice(0, 29), [
    "Abelian Group isomorphic to Z/2 + Z/12 + Z", "Defined on 4 generators", "Relations:", "    6*A.1 = 0", "    4*A.2 = 0", "    A.3 = 0", "[ 2, 12, 0 ]",
    "0", "A.1 - 2*A.4", "-A.4", "0 6",
    "Abelian Group isomorphic to Z", "Defined on 1 generator (free)", "Abelian Group of order 1", "Defined on 1 generator", "Relations:", "    $.1 = 0",
    "Abelian Group isomorphic to Z/3 + Z", "Defined on 2 generators", "Relations:", "    3*$.2 = 0", "-B.1 - B.2", "B.1 - B.2", "0", "false", "B.1", "false", "0", "",
  ]);
  assert.equal(errors(out).length, 2, out.join("\n"));
});

test("direct sums, kernels and images of abelian groups", () => {
  const out = magma([
    "D := DirectSum(AbelianGroup([2,4]),AbelianGroup([6])); D; D.3, #D; A := AbelianGroup([4,6]);",
    "for k in [0..4] do f := hom<A->A|[k*A.1,k*A.2]>; #Kernel(f), #Image(f); end for; K := Kernel(f); A.1 in K, 2*A.2 in K, 3*A.2 in K, K eq A;",
    "B := AbelianGroup([12]); f := hom<A->B|[3*B.1,2*B.1]>; #Kernel(f), #Image(f), 2*A.1+3*A.2 in Kernel(f), Image(f) eq B; Q, q := quo<A|2*A.1>; #Kernel(q), #Image(q), 2*A.1 in Kernel(q);",
  ]);
  assert.deepEqual(out, ["Abelian Group isomorphic to Z/2 + Z/2 + Z/12", "Defined on 3 generators", "Relations:", "    2*D.1 = 0", "    2*D.2 = 0", "    12*D.3 = 0", "D.3", "48",
    "24 1", "1 24", "4 6", "3 8", "8 3", "true false true false", "2 12 true true", "2 12 true"]);
});
