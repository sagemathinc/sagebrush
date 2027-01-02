import { spawnSync } from "node:child_process";
import { test, assert, CLI, WALL } from "./_shared";

function run(...lines: string[]): string {
  const r = spawnSync(process.execPath, [CLI, "--magma"], {
    input: lines.join("\n") + "\n", encoding: "utf8", timeout: WALL(60000),
  });
  assert.equal(r.status, 0, r.stderr);
  return r.stdout;
}

test("Symmetric character table columns agree with conjugacy classes", () => {
  // In S3 subtract 1 from the number of fixed points. In S4 the double
  // transpositions precede transpositions, and have sign +1.
  const out = run(
    "T := CharacterTable(Sym(3)); T; Type(T); Type(T[1]);",
    "T := CharacterTable(Sym(4)); #T; T[2][2]; T[2][3];",
  );
  assert.equal(out, "( 1, 1, 1 )\n( 1, -1, 1 )\n( 2, 0, -1 )\nSeqEnum\nAlgChtrElt\n5\n1\n-1\n");
});

test("CharacterTable refuses a quotient group and out-of-range indices", () => {
  const out = run("G := Sym(4); Q := quo<G | (1,2)(3,4), (1,3)(2,4)>; CharacterTable(Q);", "T := CharacterTable(Sym(3)); T[0]; T[1][4];", "#T;");
  assert.match(out, /Runtime error.*quotient/s);
  // (the table is a sequence, and refuses an index as every sequence does)
  assert.match(out.replace(/\s+/g, " "), /Runtime error in '\[\]'.*Runtime error in '\[\]': The index of a character's value must be from 1 to 3, not 4/);
  assert.match(out, /3\n$/);
});

test("Character degrees of S4 account for its order", () => {
  // Trivial, sign, the two-dimensional character of the S3 quotient
  // and the two sign twists of the three-dimensional standard module.
  const out = run("T := CharacterTable(Sym(4)); [Degree(c) : c in T]; &+[Degree(c)^2 : c in T];");
  assert.equal(out, "[ 1, 1, 2, 3, 3 ]\n24\n");
});

test("The standard S3 tensor square contains each irreducible once", () => {
  // Its values (4,0,1) sum from (1,1,1), (1,-1,1), (2,0,-1).
  const out = run(
    "T := CharacterTable(Sym(3)); T; [InnerProduct(T[3]^2,c) : c in T];",
    "Degree(T[3]*T[3]); InnerProduct(T[2]*T[3],T[3]); InnerProduct(T[3]^0,T[2]);",
  );
  assert.equal(out, "( 1, 1, 1 )\n( 1, -1, 1 )\n( 2, 0, -1 )\n[ 1, 1, 1 ]\n4\n1\n0\n");
});

test("Character inner products check the domain before computing", () => {
  const out = run(
    "T := CharacterTable(Sym(3)); U := CharacterTable(Sym(4)); InnerProduct(T[1],U[1]);",
    "T[3]^(-1); InnerProduct(T[1],T[1]);",
  );
  assert.match(out.replace(/\s+/g, " "), /in 'InnerProduct': The two characters must be of the same group/);
  assert.match(out, /Runtime error in '\^': Argument 1, a character with a value 0, has/);
  assert.match(out, /1\n$/);
});

test("a character's values are those of a class function, orthonormal, for groups of several kinds", () => {
  // (by going through all elements: constant on classes; the sums over the group of x(g)*y(g^-1); the columns are those of the
  // listed classes; the number of fixed points is the sum of the characters it contains)
  const groups = ["Alt(4)", "Alt(5)", "Sym(4)", "DihedralGroup(5)", "DihedralGroup(6)", "CyclicGroup(6)", "sub<Sym(5) | (1,2,3,4,5), (2,3,5,4)>", "sub<Sym(7) | (1,2,3,4,5,6,7), (2,3,5)(4,7,6)>",
    "PermutationGroup<4 | (1,2)(3,4), (1,3)(2,4)>", "Stabilizer(Sym(5), {1,2})", "sub<Sym(4) | >"];
  const out = [0, 1, 2].map((k) => run(...groups.filter((_, i) => i % 3 === k).map((g) => [
    `G := ${g}; E := [g : g in G]; T := CharacterTable(G); n := Degree(G);`,
    "a := &and[x(h*g) eq x(g*h) : g in E, h in [E[i] : i in [1..#E by 1 + #E div 8]], x in T];",
    "b := &and[&+[x(g)*y(g^-1) : g in E] eq (x eq y select #G else 0) : x in T, y in T];",
    "f := [#[i : i in [1..n] | i^g eq i] : g in E];",
    "m := [&+[f[k]*x(E[k]^-1) : k in [1..#E]]/#G : x in T];",
    "c := &and[&+[m[i]*T[i](E[k]) : i in [1..#T]] eq f[k] : k in [1..#E]];",
    "a, b, c, #T eq NumberOfClasses(G), &+[Degree(x)^2 : x in T] eq #G, Degree(T[1]);"].join(" ")))).join("");
  assert.equal(out, "true true true true true 1\n".repeat(groups.length));
  assert.equal(run("&and[&and[T[i][j] eq T[i](C[j][3]) : i, j in [1..#T]] where C is ConjugacyClasses(G) where T is CharacterTable(G) : G in [* Sym(5), Alt(5), Alt(6), Alt(7), CyclicGroup(8), DihedralGroup(10), sub<Sym(5) | (1,2,3,4,5), (2,3,5,4)> *]];"), "true\n");
});

test("The Mathieu group of degree 11 has characters whose values are square roots of -2 and of -11", () => {
  // (the field of all its values together has degree 40: each character's own is taken)
  const out = run("M := sub<Sym(11) | (1,2,3,4,5,6,7,8,9,10,11), (3,7,11,8)(4,10,5,6)>; T := CharacterTable(M);",
    "#T, &+[Degree(x)^2 : x in T]; &and[Integers()!InnerProduct(x, y) eq (x eq y select 1 else 0) : x, y in T]; T[3][7]^2, (T[6][9] - T[6][10])^2;",
    "U := CharacterTable(CyclicGroup(29)); U[2][1]; U[2][2];", '"end";');
  assert.match(out, /^10 7920\ntrue\n-2\n-11\n1\n/);
  assert.match(out.replace(/\s+/g, " "), /CyclotomicField of degree more than 24 is not supported yet end $/);
});

test("A character is applied to elements of its group only", () => {
  const out = run("T := CharacterTable(Alt(5));", "T[2](Sym(5)!(1,2));", "T[2](Sym(4)!(1,2));", "T[2](Alt(5)!(1,2)(3,4));").replace(/\s+/g, " ");
  assert.match(out, /^( >> T\[2\].*?Runtime error in character application: The permutation must be an element of the character's group){2} -1 $/);
});

test("A character table is a sequence of characters", () => {
  const out = run("T := CharacterTable(Alt(4)); U := T; U; U[1] := T[4]; U[1]; #[x : x in T | Degree(x) eq 1];", "x := T[4]; x + T[1]; Type(InnerProduct(x, x)); InnerProduct(x + T[1], x + T[1])/2; InnerProduct(x, x);", "[T];");
  assert.ok(out.startsWith("( 1, 1, 1, 1 )\n( 1, 1, zeta_3, -zeta_3 - 1 )\n( 1, 1, -zeta_3 - 1, zeta_3 )\n( 3, -1, 0, 0 )\n( 3, -1, 0, 0 )\n3\n( 4, 0, 1, 1 )\nFldRatElt\n1\n1\n"), out);
  assert.match(out.replace(/\s+/g, " "), /printing a character table inside another value or in a string is not supported yet/);
});

test("A character is found in, and joins, a sequence or set of characters of its group", () => {
  const out = run("T := CharacterTable(Sym(4)); x := T[2]; U := CharacterTable(Sym(3));",
    "Position(T, x), Index([T[1], T[3]], x), Position({@ T[1], x @}, x), #Append(T, x), #Insert(T, 1, x), #Include(T, x), #Exclude(T, x), Include({T[1]}, x) eq {T[1], x};",
    "x - x; -x; 2*x - x*2 eq x - x; InnerProduct(2*x - T[1], 2*x - T[1]);",
    "Append(T, U[1]);", "x - U[1];", "x + 1;", "1 - x;", "x/2;").replace(/\s+/g, " ");
  assert.ok(out.startsWith("2 0 2 6 6 5 4 true ( 0, 0, 0, 0, 0 ) ( -1, -1, 1, -1, 1 ) true 5 "), out);
  assert.deepEqual(out.match(/Runtime error in '\S+': \w+ \w+/g), ["Runtime error in 'Append': Cannot coerce",
    "Runtime error in '-': The two", "Runtime error in '+': the sum", "Runtime error in '-': the difference", "Runtime error in '/': Division of"]);
});

test("what Sagebrush refuses about characters, curves and codes isn't taken by a program's catch", () => {
  const calls = ["T[1][1/2]", "x + 1", "1 + x", "x - 1", "1 - x", "x^(1/2)", "T[1]^-1", "(1/2)*x", "x*(1/2)", "x/2", "x(1)",
    "P + Q", "P eq R", "E![0,5]", "#E", "Order(P)", "EllipticCurve([i,0,1])", "HammingCode(GF(2),0)",
    "C![0,2,1]", "Points(C)[1][4]", "Points(C, 1)", "Basis(CuspForms(1,24))", "qExpansion(Basis(CuspForms(1,12))[1],1)", "PolynomialRing(Rationals(),0)", 'PolynomialRing(Rationals(),2,"glex")'];
  const out = run("T := CharacterTable(Sym(3)); x := T[2]; K<i> := QuadraticField(-1); E := EllipticCurve([-K!1,0]); P := E![0,0]; Q := EllipticCurve([i,0])![0,0];",
    "L<w> := QuadraticField(2); R := EllipticCurve([-L!1,0])![0,0]; A<t> := PolynomialRing(GF(5)); C := HyperellipticCurve(t^5-t+1);",
    ...calls.map((c, k) => `try y := ${c}; print "NO ERROR ${k}"; catch e print "CAUGHT ${k}"; end try;`), '"end";');
  assert.deepEqual(out.match(/^(CAUGHT|NO ERROR) \d+$/gm)?.map((l) => l + " " + calls[Number(l.match(/\d+/)![0])]) ?? [], []);
  assert.equal(out.replace(/\s+/g, " ").match(/not supported yet/g)?.length, calls.length, out);
  assert.match(out, /end\n$/);
});
