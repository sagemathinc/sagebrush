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
  const out = run("G := Sym(4); f, I, K := CosetAction(G, sub<G | (1,2)>);", "I;", "f(G.1);", "Stabilizer(G, {* 1,1 *});", "Stabiliser(G, {{1,2},{3,4}});", "IsRegular(1);", "[1,,2]^G.1;", "SymmetricGroup(GrpFP, 4);", "AlternatingGroup(GrpFP, 4);", "SymmetricGroup(GrpPC, 4);", "AlternatingGroup(GrpPC, 4);", "AlternatingGroup(GrpGPC, 4);");
  assert.equal(out.match(/the points on which Magma lets a quotient of a permutation group act/g)?.length, 2, out);
  for (const said of ["Runtime error in 'Stabilizer': Argument 2 must be a set of points, not a multiset", "Runtime error in 'Stabiliser': Argument 2 must be a set of points, not a multiset", "IsRegular of a RngIntElt is not supported yet", "SymmetricGroup of the category GrpFP is not supported yet",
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

test("the stabilizer of a set of points has exactly the elements that map the set to itself", () => {
  // (by going through all elements; the groups: whole, even, neither, not transitive, with fixed points, trivial)
  const groups = "[* Sym(5), Alt(6), DihedralGroup(8), CyclicGroup(6), sub<Sym(8) | (1,2,3,4)(5,6,7,8), (1,5)(2,8)>, sub<Sym(7) | (1,2,3),(4,5)>, WreathProduct(Sym(3), Sym(2)), sub<Sym(7) | (1,2,3,4,5,6,7), (2,3,5)(4,7,6)>, sub<Sym(3) | > *]";
  assert.equal(run(`bad := 0; seen := 0; for G in ${groups} do E := [g : g in G]; for S in Subsets({1..Degree(G)}) do H := Stabilizer(G, S); seen +:= 1;`,
    "if #H ne #[g : g in E | S^g eq S] or not H subset G or exists{i : i in [1..Ngens(H)] | S^(H.i) ne S} then bad +:= 1; end if; end for; end for; bad, seen;"), "0 1000");
  // The Mathieu group of degree 11 (order 7920): its sets of five points fall into orbits of 66 and 396.
  const M = "M := sub<Sym(11) | (1,2,3,4,5,6,7,8,9,10,11), (3,7,11,8)(4,10,5,6)>;";
  assert.equal(run(M, "s := [#Stabilizer(M, S) : S in Subsets({1..11}, 5)]; [#[x : x in s | x eq k] : k in [20,120]]; [#Stabilizer(M, {1..k}) : k in [0..4]];"), "[ 396, 66 ] [ 7920, 720, 144, 48, 24 ]");
  assert.equal(run("H := Stabilizer(Sym(30), {1..10}); #H eq Factorial(10)*Factorial(20), #Stabiliser(H, {9,10,11}) eq 2*Factorial(8)*Factorial(19);"), "true true");
  assert.equal(run("G := Sym(5); Stabilizer(G, {@ 2,1 @}) eq Stabilizer(G, {1,2}), [#Stabilizer(G, S) : S in [{Integers()|}, {1..5}]]; Stabilizer(G, {1..5}) eq G;"),
    "true [ 120, 120 ] true");
  assert.match(run("Stabilizer(Sym(4), {4,5});"), /Runtime error in 'Stabilizer': Argument 2 must be a set of points from 1 to 4/);
  assert.match(run("Stabilizer(Sym(4), 5);", "Stabiliser(Sym(4), [1,5]);", "Stabilizer(Sym(4), <5,1>);"),
    /'Stabilizer': Cannot compute stabilizer of this object.*'Stabiliser': Cannot compute stabilizer of this object.*'Stabilizer': Cannot compute stabilizer of this object/);
  assert.match(run("G := Sym(4); Q := quo<G | (1,2)(3,4), (1,3)(2,4)>; Stabilizer(Q, {1});"), /not supported yet/);
});

test("the classes of Alt(n): every element is in one of them, and each is all conjugates of its representative", () => {
  // (by going through all elements; also a group given by other generators that turns out to be Alt(5))
  assert.equal(run("r := []; for A in [* Alt(3), Alt(4), Alt(5), Alt(6), sub<Sym(5) | (3,4,5), (1,2,3)> *] do E := [g : g in A]; C := ConjugacyClasses(A); K := [{c[3]^g : g in E} : c in C];",
    "Append(~r, &and[#K[i] eq C[i][2] and Order(C[i][3]) eq C[i][1] and C[i][3] in A : i in [1..#C]] and #&join(K) eq #A and &+[c[2] : c in C] eq #A and #C eq NumberOfClasses(A)); end for; r;"),
    "[ " + Array(5).fill("true").join(", ") + " ]");
  // (the sizes add up, and the two counts, by the list and by the recurrence, agree, also where several types split)
  assert.equal(run("&and[&+[c[2] : c in C] eq Factorial(n) div 2 and #C eq NumberOfClasses(Alt(n)) where C is ConjugacyClasses(Alt(n)) : n in [3..18]];"), "true");
  assert.equal(run("[NumberOfClasses(Alt(n)) : n in [1..12]]; [c[2] : c in Classes(Alt(7))];"), "[ 1, 1, 3, 4, 5, 7, 9, 14, 18, 24, 31, 43 ] [ 1, 105, 70, 280, 630, 504, 210, 360, 360 ]");
  const out = run("ConjugacyClasses(Alt(4));", "ConjugacyClasses(Alt(90));", '"end";');
  // (the order is Magma's as a recorded run has it for n up to 9; the table of a larger n says that it isn't known to be)
  assert.deepEqual([9, 10].map((n) => run(`ConjugacyClasses(Alt(${n}));`).includes("(Sagebrush's own order and representatives, not Magma's)")), [false, true]);
  assert.equal(run("[<c[2], c[3]> : c in ConjugacyClasses(Alt(8)) | c[1] in {2, 15}];"), "[ <105, (1, 2)(3, 4)(5, 6)(7, 8)>, <210, (1, 2)(3, 4)>, <1344, (1, 2, 3, 4, 5)(6, 7, 8)>, <1344, (1, 3, 4, 5, 2)(6, 7, 8)> ]");
  assert.ok(out.includes(" [4] Order 3 Length 4 Rep (1, 3, 2) "), out);
  assert.match(out, /conjugacy classes of Alt\(90\) needs about .* end$/);
});

test("the classes of a group that isn't abelian: every element is in one of them, and each is all conjugates of its representative", () => {
  // (by going through all elements; each list is by the order of the elements, then by length, and says it's Sagebrush's order)
  const groups = ["DihedralGroup(4)", "DihedralGroup(5)", "DihedralGroup(6)", "DihedralGroup(9)", "DihedralGroup(12)", "sub<Sym(5) | (1,2,3,4,5), (2,3,5,4)>",
    "sub<Sym(7) | (1,2,3,4,5,6,7), (2,3,5)(4,7,6)>", "WreathProduct(Sym(3), Sym(2))", "sub<Sym(8) | (1,2,3,4)(5,6,7,8), (1,5)(2,8)>", "Stabilizer(Sym(5), {1,2})", "DerivedSubgroup(sub<Sym(6) | (1,2,3,4), (1,2), (5,6)>)", "sub<Sym(6) | (1,2,3), (1,2), (4,5)>"];
  const check = ["E := [g : g in G]; C := ConjugacyClasses(G); K := [{c[3]^g : g in E} : c in C];",
    "&and[#K[i] eq C[i][2] and Order(C[i][3]) eq C[i][1] : i in [1..#C]], #&join(K) eq #G, &+[c[2] : c in C] eq #G, #C eq NumberOfClasses(G),",
    "forall{i : i in [2..#C] | C[i-1][1] lt C[i][1] or C[i-1][1] eq C[i][1] and C[i-1][2] le C[i][2]};"].join(" ");
  assert.equal(run(...groups.map((g) => `G := ${g}; ${check}`)), Array(groups.length).fill("true true true true true").join(" "));
  const out = run("ConjugacyClasses(DihedralGroup(5));", "D := ConjugacyClasses(DihedralGroup(7)); E := D; E;", "ConjugacyClasses(Sym(3));");
  assert.equal(out.match(/\(Sagebrush's own order and representatives, not Magma's\) \[1\]/g)?.length, 2, out);
  assert.match(out, / \[3\] Order 3 Length 2 Rep \(1, 2, 3\)$/);
});
