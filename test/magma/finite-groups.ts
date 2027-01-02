// Small permutation groups. Check the groups through their invariants, independent of generator choices.
import { spawnSync } from "node:child_process";
import { test, assert, WALL, CLI } from "./_shared";

function run(input: string): string {
  const r = spawnSync(process.execPath, [CLI, "--magma"], { input: input + "\n", encoding: "utf8", timeout: WALL(60000) });
  assert.equal(r.status, 0, r.stderr);
  return r.stdout;
}

test("finite permutation groups reproduce the Magma 2.18-5 session", () => {
  const out = run([
    "G := SymmetricGroup(4);",
    "S := SylowSubgroup(G, 2); #S;",
    "IsAbelian(G); IsSolvable(G); Order(Center(G));",
    "N := Normalizer(G, sub<G | G!(1,2,3)>); #N;",
    "D := DirectProduct(CyclicGroup(2), CyclicGroup(3)); #D;",
    "#NormalSubgroups(G);",
  ].join("\n"));
  assert.equal(out, "8\nfalse\ntrue\n1\n6\n6\n4\n");
});

test("Magma 2.18-5 group invariants, identity and product generators", () => {
  const out = run([
    "G := SymmetricGroup(4); print Type(G), #G;",
    "S := SylowSubgroup(G,2); N := Normalizer(G,S);",
    // The reported generator (1,2) determines which of the three Sylow 2-subgroups this is.
    "print #S, #N, N eq S, S.0 in S, G!(1,2) in S, G!(1,3) in S;",
    "S eq sub<G | (1,2),(3,4),(1,3)(2,4)>;",
    "Z := Center(G); print Ngens(Z), Type(Z), Type(Z.0), Parent(Z.0) eq Z;",
    "D := DirectProduct(CyclicGroup(2),CyclicGroup(3)); print Degree(D), Ngens(D), D.1, D.2;",
    "print #SylowSubgroup(G,5), #Normalizer(G,Center(G));",
    "print Type(Subgroups(G)), Type(NormalSubgroups(G));",
    "print #Generators(Z), Ngens(SylowSubgroup(G,5)), Ngens(DerivedSubgroup(CyclicGroup(3)));",
    "P, _, _ := DirectProduct(Sym(2),Sym(2)); print #P, Ngens(P);",
  ].join("\n"));
  assert.equal(out, "GrpPerm 24\n8 8 true true true false\ntrue\n0 GrpPerm GrpPermElt true\n5 2 (1, 2)\n(3, 4, 5)\n1 24\nSeqEnum SeqEnum\n0 0 0\n4 2\n");
});

test("Magma 2.18-5 stabilizer and derived subgroup generators and conjugacy classes", () => {
  const out = run([
    "G := Sym(3); K3 := Stabilizer(G,1); H := DerivedSubgroup(G);",
    "#ConjugacyClasses(K3); #ConjugacyClasses(H);",
    "Ngens(K3); K3.1; Ngens(H); K3; H.1;",
    "Stabiliser(G,1).1;",
  ].join("\n"));
  assert.equal(out, "2\n3\n1\n(2, 3)\n1\nPermutation group K3 acting on a set of cardinality 3\n" +
    "Order = 2\n    (2, 3)\n(1, 2, 3)\n(2, 3)\n");
});

test("Magma 2.18-5 subgroup records expose orders and groups", () => {
  const out = run([
    "G1 := Sym(1); R := Subgroups(G1); N := NormalSubgroups(G1);",
    "Type(R[1]); R[1]`order; #N[1]`subgroup;",
    "Identity(G1) in R[1]`subgroup; N[1]`subgroup eq G1;",
    "r := R[1]; print Type(r`subgroup), r`order eq #r`subgroup;",
  ].join("\n"));
  assert.equal(out, "Rec\n1\n1\ntrue\ntrue\nGrpPerm true\n");
});

test("Magma 2.18-5 symmetric group generator zero is the named identity", () => {
  const out = run([
    "G4 := Sym(4); G4.0;",
    "k := 0; print G4.k eq Identity(G4), Parent(G4.k) eq G4;",
  ].join("\n"));
  assert.equal(out, "Id(G4)\ntrue true\n");
});

test("private generators do not block conjugacy classes or subgroup record calculations", () => {
  const out = run([
    "G := Sym(3); S := SylowSubgroup(G,3); N := NormalSubgroups(G); R := Subgroups(G);",
    "H := N[2]`subgroup; K := R[3]`subgroup;",
    "print #ConjugacyClasses(S), #ConjugacyClasses(H), #ConjugacyClasses(K);",
    "print N[2]`order, #K, Order(H), S eq H, K eq S, G!(1,2,3) in K, G!(1,2) in H;",
    "print R[2]`order; R[2]`subgroup;",
  ].join("\n")).replace(/\s+/g, " ").trim();
  assert.match(out, /^3 3 3 3 3 3 true true true false 2 /);
  assert.match(out, /choosing a subgroup representative is not supported yet$/);
});

test("new subgroup generators stay private, including in products and subgroup records", () => {
  const refused = [
    "print Ngens(S), S.1;", "print Ngens(N), N eq S;", "S.1;", "S.k;", "Generators(S);",
    "S;", "[N];", "<S>;", "Sprint(S);", "Ngens(Center(DihedralGroup(4)));",
    "Ngens(NormalSubgroups(G)[2]`subgroup);", "Subgroups(Sym(3))[3]`subgroup.1;", "D.1;",
  ];
  const out = run([
    "G := Sym(4); S := SylowSubgroup(G,2); N := Normalizer(G,S); k := -1;",
    "D := DirectProduct(S,Sym(2));", ...refused,
    "P, i, j := DirectProduct(Sym(2),Sym(2));",
    "print #D, N eq S;",
  ].join("\n")).replace(/\s+/g, " ").trim();
  assert.equal(out.match(/Runtime error: access to generators of a computed subgroup is not supported yet/g)?.length, refused.length, out);
  assert.match(out, /Runtime error in 'DirectProduct': DirectProduct's embeddings are not supported yet 16 true$/);
});

test("operations that would show the chosen generators of a computed subgroup refuse", () => {
  // Magma 2.18-5 answers 3 to the first one and #Stabilizer(T,1) = 8; the generators chosen here gave 4 and 4.
  const refused = [
    "Orbits(S)[1][3];", "Orbit(S,1);", "Orbits(D);", "Orbits(sub<G|S>);", "Stabilizer(S,1);", "#Stabilizer(T,1);",
    "sub<S|S>;", "Ngens(sub<G|S,G!(1,2,3)>);", "DerivedSubgroup(S);", "Ngens(quo<S|sub<S|>>);", "hom<S->G | G!1,G!1,G!1>;",
    "P.1;",
  ];
  const out = run([
    "G := SymmetricGroup(4); S := SylowSubgroup(G,2); T := SylowSubgroup(Sym(6),2); D := DirectProduct(S,Sym(2));",
    "P := PermutationGroup<4|S>;", ...refused,
    "print IsTransitive(S), #DerivedSubgroup(S), #sub<G|S,G!(1,2,3)>, #quo<S|sub<S|>>, #P;",
    "print Orbit(Center(G),2), #Stabilizer(Center(G),1), Ngens(sub<S|>);",
  ].join("\n")).replace(/\s+/g, " ").trim();
  assert.equal(out.match(/Runtime error: access to generators of a computed subgroup is not supported yet/g)?.length, refused.length, out);
  assert.match(out, /true 2 24 8 8 GSet\{@ 2 @\} 1 0$/);
});

test("Magma 2.18-5 lists subgroup records by the number of prime factors of their order, then by the order", () => {
  const orders = (g: string, f: string, n: number) => `print [${f}(${g})[i]\`order : i in [1..${n}]];`;
  const out = run([
    orders("Sym(5)", "Subgroups", 19), orders("Alt(5)", "Subgroups", 9),
    orders("CyclicGroup(20)", "NormalSubgroups", 6), orders("CyclicGroup(60)", "Subgroups", 12),
    "N := NormalSubgroups(CyclicGroup(20)); print Order(N[3]`subgroup), Order(N[4]`subgroup);",
  ].join("\n")).replace(/\s+/g, " ").trim();
  assert.equal(out, "[ 1, 2, 2, 3, 5, 4, 4, 4, 6, 6, 6, 10, 8, 12, 12, 20, 24, 60, 120 ] [ 1, 2, 3, 5, 4, 6, 10, 12, 60 ] [ 1, 2, 5, 4, 10, 20 ] [ 1, 2, 3, 5, 4, 6, 10, 15, 12, 20, 30, 60 ] 5 4");
});

test("permutation groups keep their lines inside sequences and tuples", () => {
  const out = run([
    "G := SymmetricGroup(4); Z := Center(G); print [Z], <Z>;",
    "print [<Z>];",
    "M := Matrix(Integers(),2,2,[1,2,3,4]); print [M], <M>;",
    "print [<1,2>,<3,4>], <[1,2],3>;",
  ].join("\n"));
  const z = "Permutation group Z acting on a set of cardinality 4";
  assert.equal(out, `[\n    ${z}\n    Order = 1\n]\n<${z}\nOrder = 1>\n[\n    <${z}\n    Order = 1>\n]\n` +
    "[\n    [1 2]\n    [3 4]\n]\n\n<\n    [1 2]\n    [3 4]\n>\n[ <1, 2>, <3, 4> ]\n<[ 1, 2 ], 3>\n");
});

test("SymmetricGroup on an integer interval and refusals for other point sets", () => {
  const out = run([
    "SymmetricGroup({1,2,3});",
    "print #SymmetricGroup({3,1,2,1}), #Sym({1..4});",
    "SymmetricGroup({0,1,2});", "SymmetricGroup({1,3});", "SymmetricGroup({});", "SymmetricGroup({true});",
  ].join("\n"));
  assert.ok(out.startsWith("Symmetric group acting on a set of cardinality 3\nOrder = 6 = 2 * 3\n6 24\n"), out);
  assert.equal(out.replace(/\s+/g, " ").match(/SymmetricGroup of a SetEnum is not supported yet/g)?.length, 4, out);
});

test("Magma 2.18-5 group errors name and locate the failing operation", () => {
  const sets = "#{R[1],Subgroups(G1)[1]}; #{N1,NormalSubgroups(G1)};";
  const out = run([
    "G := Sym(4);", "SymmetricGroup(0);", "Sym(0);", "Normalizer(G,Sym(3));", "SylowSubgroup(G,4);",
    "G1 := Sym(1); R := Subgroups(G1); N1 := NormalSubgroups(G1);", sets, "[R] eq [R];",
  ].join("\n"));
  const error = (line: string, col: number, where: string, msg: string) =>
    `\n>> ${line}\n${" ".repeat(col)}^\nRuntime error in ${where}: ${msg}\n\n`;
  const hash = "Invalid set universe (no hashing algorithm)";
  assert.equal(out,
    error("SymmetricGroup(0);", 17, "'SymmetricGroup'", "Argument 1 (0) should be >= 1") +
    error("Sym(0);", 6, "'Sym'", "Argument 1 (0) should be >= 1") +
    error("Normalizer(G,Sym(3));", 13, "'Normalizer'", "Could not find a covering group") +
    error("SylowSubgroup(G,4);", 16, "'SylowSubgroup'", "Argument 2 (4) should be prime") +
    error(sets, 4, "{ ... }", hash) + error(sets, 30, "{ ... }", hash) +
    error("[R] eq [R];", 7, "'eq'", "No equality algorithm for sequence elements"));
});

test("Sylow subgroups, normalizers, centers and subgroup counts agree with enumeration in Sage mode", () => {
  const out = run([
    "G := Sym(3); H := SylowSubgroup(G,3);",
    "print Order(G), #H, #Normalizer(G,H), #SylowSubgroup(G,2), #NormalSubgroups(G), #Subgroups(G);",
    "A := Alt(4); K := SylowSubgroup(A,2); R := NormalSubgroups(A);",
    "print #K, #Normalizer(A,K), #R, #Subgroups(A);",
    "D := DihedralGroup(4); print #Center(D), #NormalSubgroups(D), #Subgroups(D);",
    "T := Sym(1); print #Center(T), #NormalSubgroups(T), #Subgroups(T);",
    "P := DirectProduct(Sym(3),CyclicGroup(2));",
    "print #P, IsAbelian(P), #Center(P), #NormalSubgroups(P), #Subgroups(P);",
    "Q := DirectProduct(CyclicGroup(2),CyclicGroup(2));",
    "print #Q, IsAbelian(Q), #NormalSubgroups(Q), IsSolvable(Alt(5));",
  ].join("\n"));
  assert.equal(out, "6 3 6 2 3 4\n4 12 3 5\n2 6 8\n1 1 1\n12 false 2 7 10\n4 true 5 false\n");
});

test("subgroup searches refuse oversized tables and unmodelled cases in words and the session continues", () => {
  const out = run([
    "#NormalSubgroups(Sym(10)); #NormalSubgroups(DirectProduct(Sym(10),Sym(3)));", "#Subgroups(Sym(10));",
    "Normalizer(Alt(4),sub<Sym(4) | (1,2)>);",
    "R := NormalSubgroups(Sym(4)); R[1]; #R;",
  ].join("\n")).replace(/\s+/g, " ").trim();
  assert.equal(out.match(/This computation is larger than Sagebrush allows|Not enough memory for this computation/g)?.length, 2, out);
  assert.match(out, /^3 /); // (Sym(10), Alt(10), 1: no table is needed)
  assert.match(out, /Normalizer outside the ambient group is not supported yet/);
  assert.match(out, /subgroup records beyond their known fields is not supported yet 4$/);
});

test("the subgroup search admits its growing set of conjugates against the collection allowance", () => {
  // Sym(3) has 6 elements on 3 points, 36 products and 6 subgroups of up to 6 elements each.
  const py = [
    "import _magma as m",
    "G = m.Sym(3)",
    "for m._COLLECT_MAX in [90, 89]:",
    "    for f in [m.Subgroups]:",
    "        try:",
    "            print(len(f(G)))",
    "        except m.MagmaError as e:",
    "            print('needs about' in str(e))",
  ].join("\n");
  const r = spawnSync(process.execPath, [CLI, "-c", py], { encoding: "utf8", timeout: WALL(60000) });
  assert.equal(r.status, 0, r.stderr);
  assert.equal(r.stdout, "4\nTrue\n");
});

test("subgroup counts cannot leak placeholder identities through hashing or nested equality", () => {
  const out = run([
    "G := Sym(1); R := Subgroups(G); N := NormalSubgroups(G);",
    "print Type(R), #R, #N;",
    "#{R[1],Subgroups(G)[1]};",
    "#{N,NormalSubgroups(G)};",
    "[R] eq [R];",
    "[N] eq [N];",
    "[[R]] eq [[R]];",
    "[<N>] eq [<N>];",
    "#Seqset(N);",
    "print #R, #N;",
  ].join("\n")).replace(/\s+/g, " ").trim();
  assert.match(out, /^SeqEnum 1 1 /);
  assert.equal(out.match(/Invalid set universe \(no hashing algorithm\)/g)?.length, 2, out);
  assert.equal(out.match(/No equality algorithm for sequence elements/g)?.length, 3, out);
  assert.equal(out.match(/subgroup records beyond their known fields is not supported yet/g)?.length, 2, out);
  assert.match(out, /1 1$/);
});

test("a refused permutation group comparison cannot report equal products as unequal", () => {
  // The two transpositions generate Sym(3). Different generators force
  // a membership check whose first orbit alone needs 12000^2 images.
  const out = run([
    "G := Sym(3); H := sub<G | (1,2),(2,3)>; C := CyclicGroup(12000);",
    "D := DirectProduct(C,G); F := DirectProduct(C,H);",
    "print G eq H, #D, #F;",
    "[D] eq [F];",
    "D in [F];",
    "[<F>] eq [<D>];",
    "[<D>] in [[<F>]];",
    "print [G] eq [H], [G] eq [Alt(3)];",
  ].join("\n")).replace(/\s+/g, " ").trim();
  assert.match(out, /^true 72000 72000 /);
  assert.equal(out.match(/This computation is larger than Sagebrush allows|Not enough memory for this computation/g)?.length, 4, out);
  assert.match(out, /true false$/);
});

test("the engine's refusal for its memory is an error in words, never an answer about two values", () => {
  // (a large heap allows a group more than the engine's own memory holds: the engine is the one that refuses)
  const py = [
    "import _magma as m, _magma_groups as g, _sagebrush_lib._engine as E",
    "said = [\"a permutation group's stabilizer chain: 1152191976 more bytes do not fit in this engine instance: 3765815 in use and 396099 reserved, against 1073741824 (a quarter of its 4294967296 bytes of address space)\"]",
    "def full(*a, **k): raise ValueError(said[0])",
    "E.call = m._eq = full",
    "for f in [lambda: g._call(['order'], 3, [(2, 1, 3)]), lambda: m._cmpeq(1, 2)]:",
    "    try:",
    "        print(f())",
    "    except m.MagmaError as e:",
    "        print(e._memory_refusal, e.need_bytes, e.limit_bytes, str(e).splitlines()[1])",
    "said[0] = 'another error'",
    "print(m._cmpeq(1, 2))",
  ].join("\n");
  const r = spawnSync(process.execPath, [CLI, "-c", py], { encoding: "utf8", timeout: WALL(60000) });
  assert.equal(r.status, 0, r.stderr);
  assert.equal(r.stdout, "True 1156353890 1073741824 A permutation group of degree 3 with 1 generator (its stabilizer chain and working space) needs about 1.2 GB, but Sagebrush allows about 1.0 GB for the engine's computations here.\n"
    + "True 1156353890 1073741824 A permutation group's stabilizer chain needs about 1.2 GB, but Sagebrush allows about 1.0 GB for the engine's computations here.\nFalse\n");
});

test("the number of conjugacy classes of any permutation group, and their lengths", () => {
  // (Alt(n): the even cycle types, those of distinct odd parts twice; M11: 10 classes, M24: 26, by the ATLAS)
  const out = run([
    "print [ NumberOfClasses(Alt(n)) : n in [4..9] ], [ #ConjugacyClasses(DihedralGroup(n)) : n in [4..9] ];",
    "M11 := sub<Sym(11) | (1,2,3,4,5,6,7,8,9,10,11), (3,7,11,8)(4,10,5,6)>; print Nclasses(M11), #M11;",
    "D := sub<Sym(5) | (1,2,3,4,5), (2,5)(3,4)>; print NumberOfClasses(D), NumberOfClasses(DihedralGroup(5));",
    "C := ConjugacyClasses(M11); print #C, &+[c[2] : c in C], forall{i : i in [2..#C] | C[i-1][1] lt C[i][1] or C[i-1][1] eq C[i][1] and C[i-1][2] le C[i][2]};",
    "D := ConjugacyClasses(DihedralGroup(10000)); print #D, D[2][2], Order(D[5003][3]);",
  ].join("\n")).replace(/\s+/g, " ").trim();
  assert.match(out, /^\[ 4, 5, 7, 9, 14, 18 \] \[ 5, 4, 6, 5, 7, 6 \] 10 7920 4 4 10 /);
  assert.match(out, / 10 7920 true 5003 1 10000$/);
});

test("the records of the normal subgroups can be gone through, also for a group with too many elements for a table", () => {
  const out = run([
    "print [ N`order : N in NormalSubgroups(Sym(4)) ], &+[ N`order : N in NormalSubgroups(DihedralGroup(4)) ];",
    "G := sub<Sym(9) | (1,2,3), (1,2), (4,5,6,7,8,9), (4,5)>; print #G, [ N`order : N in NormalSubgroups(G) ];",
    "for N in NormalSubgroups(Sym(3)) do print #N`subgroup; end for;",
    "[ #N`subgroup : N in NormalSubgroups(DihedralGroup(4)) ];",
  ].join("\n")).replace(/\s+/g, " ").trim();
  assert.match(out, /^\[ 1, 4, 12, 24 \] 23 4320 \[ ([0-9, ]+) \] 1 3 6 /);
  // (Sym(3) x Sym(6): the products of normal subgroups, and the one between Alt(3) x Alt(6) and the whole)
  const orders = out.match(/4320 \[ ([0-9, ]+) \]/)![1].split(", ").map(Number).sort((a, b) => a - b);
  assert.deepEqual(orders, [1, 3, 6, 360, 720, 1080, 2160, 2160, 2160, 4320]);
  assert.match(out, /choosing a subgroup representative is not supported yet$/);
});

test("the number of normal subgroups where an abelian normal part gives many of them", () => {
  // (each number is also that of a separate count: all the products of the normal closures of single elements)
  const wreath = "(1,2),(3,4),(5,6),(7,8)", rows: [string, number][] = [
    ["AbelianGroup(GrpPerm,[2,2])", 5], ["AbelianGroup(GrpPerm,[2,2,2,2])", 67], ["AbelianGroup(GrpPerm,[2,2,2,2,2])", 374],
    ["AbelianGroup(GrpPerm,[3,3,3])", 28], ["AbelianGroup(GrpPerm,[4,4])", 15], ["AbelianGroup(GrpPerm,[2,4,4])", 54],
    [`sub<Sym(8) | ${wreath},(1,3,5,7)(2,4,6,8)>`, 13], [`sub<Sym(8) | ${wreath},(1,3)(2,4)>`, 78],
    [`sub<Sym(8) | ${wreath},(1,3,5)(2,4,6)>`, 15], ["sub<Sym(9) | (1,2,3),(4,5,6),(7,8,9),(1,2)(4,5)(7,8)>", 29],
    ["sub<Sym(9) | (1,2,3),(4,5,6),(7,8,9),(1,4,7)(2,5,8)(3,6,9)>", 8], ["sub<Sym(8) | (1,2,3,4),(1,3),(5,6,7,8),(5,7)>", 91],
    ["sub<Sym(11) | (1,2,3,4,5),(1,2,3),(6,7),(8,9),(10,11)>", 32],
  ];
  assert.deepEqual(run(rows.map(([G]) => `#NormalSubgroups(${G});`).join("\n")).trim().split(/\s+/).map(Number), rows.map(r => r[1]));
});

test("the normal subgroups of cyclic and dihedral groups of many elements, in a few seconds", () => {
  // (one for each divisor of n; for the dihedral group of 2n elements, n even, those of the rotations and three more)
  const out = run("#NormalSubgroups(CyclicGroup(720)); #NormalSubgroups(CyclicGroup(1000)); #NormalSubgroups(DihedralGroup(500));");
  assert.deepEqual(out.trim().split(/\s+/).map(Number), [30, 16, 15]);
});
