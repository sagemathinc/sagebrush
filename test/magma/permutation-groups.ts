// Permutation groups: cycles, normal subgroups, series, cosets (lib/_magma_groups_more.py); what Magma prints is in
// magma-tests/test_stdin_permutation_*.m
import { spawnSync } from "node:child_process";
import { test, assert, WALL, CLI } from "./_shared";

function run(...lines: string[]) {
  const r = spawnSync(process.execPath, [CLI, "--magma"], { input: lines.join("\n") + "\n", encoding: "utf8", timeout: WALL(60000) });
  assert.equal(r.status, 0, r.stderr);
  return r.stdout.replace(/\s+/g, " ").trim();
}

test("what a permutation group's functions refuse, in words", () => {
  const out = run("G := Sym(4); f, I, K := CosetAction(G, sub<G | (1,2)>);", "I;", "f(G.1);", "Stabilizer(G, {1,2});", "IsRegular(1);", "[1,,2]^G.1;", "SymmetricGroup(GrpFP, 4);", "AlternatingGroup(GrpFP, 4);", "SymmetricGroup(GrpPC, 4);", "AlternatingGroup(GrpPC, 4);", "AlternatingGroup(GrpGPC, 4);");
  assert.equal(out.match(/the points on which Magma lets a quotient of a permutation group act/g)?.length, 2, out);
  for (const said of ["Stabilizer of a set is not supported yet", "IsRegular of a RngIntElt is not supported yet", "SymmetricGroup of the category GrpFP is not supported yet",
    "AlternatingGroup of the category GrpFP is not supported yet"]) assert.ok(out.includes(said), said + "\n" + out);
  for (const said of ["Runtime error in 'SymmetricGroup': Bad argument types Argument types given: Cat[GrpPC], RngIntElt", "Runtime error in 'AlternatingGroup': Bad argument types Argument types given: Cat[GrpPC], RngIntElt",
    "Runtime error in 'AlternatingGroup': Bad argument types Argument types given: Cat[GrpGPC], RngIntElt"]) assert.ok(out.includes(said), said + "\n" + out); // (Magma 2.18-5)
  assert.doesNotMatch(out, /[A-Z][a-z]+Error: |object has no attribute/);
});

test("the core of a subgroup of large index is found without a table of the action, and a large action is refused in words", () => {
  const out = run("G := Alt(8); H := sub<G | (1,2,3,4,5,6,7)>; #Core(G, H), #Transversal(G, H);", "f, I, K := CosetAction(G, H); #I, #K, Degree(I);", "IsPrimitive(I);");
  assert.match(out, /^1 2880 /);
  assert.match(out, /20160 1 2880/);
  assert.doesNotMatch(out, /ValueError/);
});

test("the elements of a group are each listed once, and a transversal has one of each coset", () => {
  assert.equal(run("t := []; for G in [* Sym(5), Alt(5), DihedralGroup(7), CyclicGroup(9), sub<Sym(8) | (1,2,3,4)(5,6,7,8), (1,5)(2,8)>, WreathProduct(Sym(3), Sym(2)) *] do s := [g : g in G]; Append(~t, <#s eq #G, #Seqset(s) eq #G, forall{g : g in s | g in G}>); end for; t;"),
    "[ " + Array(6).fill("<true, true, true>").join(", ") + " ]");
  assert.equal(run("G := Sym(5); H := sub<G | (1,2,3),(1,2)>; T, m := Transversal(G, H); #T, #{ m(g) : g in G }, forall{g : g in G | g*m(g)^-1 in H};"), "20 20 true");
});

test("the classes of a computed cyclic subgroup are counted; their order would show its generators, Sagebrush's own, and is refused in words", () => {
  const groups = ["Stabilizer(G, 6)", "Stabiliser(G, [6,7])", "NormalClosure(D, C5)", "CosetKernel(D, C5)", "CommutatorSubgroup(D)", "CommutatorSubgroup(D, D)", "DerivedSeries(D)[2]",
    "LowerCentralSeries(D)[2]", "WreathProduct(Stabilizer(G, 6), Sym(1))"];
  const first = "D := DihedralGroup(5); C5 := sub<D | D.1>; G := PermutationGroup<7 | (1,2,3,4,5), (6,7)>;";
  assert.equal(run(first, ...groups.map((g) => `#ConjugacyClasses(${g});`)), "5 5 5 5 5 5 5 5 5"); // (Magma 2.18-5's)
  const out = run(first, ...groups.map((g) => `C := ConjugacyClasses(${g}); C[2];`));
  assert.equal(out.match(/the order in which Magma lists the 5 conjugacy classes of a cyclic group whose generators are Sagebrush's own choice is not supported yet/g)?.length, 9, out);
  assert.doesNotMatch(out, /<5, 1,/);
  // (a subgroup given by its generators has them)
  assert.match(run(first, "ConjugacyClasses(C5)[2];"), /^<5, 1, \(1, 2, 3, 4, 5\)>$/);
});
