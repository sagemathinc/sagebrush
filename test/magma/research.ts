import { spawnSync } from "node:child_process";
import { test, assert, CLI, WALL } from "./_shared";

function run(...lines: string[]) {
  const r = spawnSync(process.execPath, [CLI, "--magma"], {
    input: lines.join("\n") + "\n", encoding: "utf8", timeout: WALL(60000),
  });
  assert.equal(r.status, 0, r.stderr);
  return r.stdout;
}

test("Magma global minimal model removes a twelfth power and identifies unavailable maps", () => {
  // Scaling x by 4 and y by 8 multiplies the discriminant 64-27 by 2^12.
  const E = "E := EllipticCurve([0,0,8,-16,0]);";
  assert.equal(run(E, "Discriminant(E); M, _, _ := MinimalModel(E); Discriminant(M);"), "151552\n37\n");
  assert.match(run(E, "M, f := MinimalModel(E);").replace(/\s+/g, " "), /maps are unavailable.*M := MinimalModel/);
  assert.match(run("MinimalModel(EllipticCurve([GF(7) | 1, 3]));").replace(/\s+/g, " "), /over the rationals/);
});

test("Magma bad primes depend on the minimal discriminant, including on a scaled model", () => {
  assert.equal(run("E := EllipticCurve([0,0,1,-1,0]); Discriminant(MinimalModel(E)); BadPrimes(E);"),
    "37\n[ 37 ]\n");
  assert.equal(run("BadPrimes(EllipticCurve([0,0,8,-16,0]));"), "[ 37 ]\n");
  assert.match(run("BadPrimes(EllipticCurve([GF(7) | 1, 3]));").replace(/\s+/g, " "), /over the rationals/);
});

test("Magma DerivedGroup of S4 is A4 and the derived group of a cyclic group is trivial", () => {
  assert.equal(run("G := Sym(4); H := DerivedGroup(G); #H; H eq Alt(4);",
    "#DerivedGroup(CyclicGroup(5));"), "12\ntrue\n1\n");
});

test("Magma explicit lex order eliminates x on a rational conic", () => {
  // xy = 1/4 implies x = 4y(1-y²). Substitution recovers the quartic.
  const out = run('R<x,y> := PolynomialRing(Rationals(),2,"lex"); I := ideal<R|x^2+y^2-1,x*y-1/4>; GroebnerBasis(I);');
  assert.equal(out.replace(/\s+/g, ""), "[x+4*y^3-4*y,y^4-y^2+1/16]");
  assert.equal(run('R<x,y> := PolynomialRing(GF(5),2,"lex"); x + y^5;'), "x + y^5\n");
});

test("Magma Hamming codes use projective parity columns", () => {
  assert.equal(run("Dimension(HammingCode(GF(2),3)); Dimension(HammingCode(GF(3),2));"), "4\n2\n");
  assert.match(run("HammingCode(GF(2),0);"), /positive integer/);
});

test("Magma Hamming weight counts include precisely the occupied weights", () => {
  // Seven lines of the Fano plane, their complements, zero and all ones.
  const out = run("C := HammingCode(GF(2),3); WeightDistribution(C);",
    "WeightDistribution(HammingCode(GF(3),2));");
  assert.equal(out.replace(/\s+/g, ""), "[<0,1>,<3,7>,<4,7>,<7,1>][<0,1>,<3,8>]");
});

test("Magma Basis on a cuspidal line gives the normalized Delta expansion", () => {
  // q times the product of (1-q^n)^24 through n=5.
  const out = run("S := CuspForms(1,12); qExpansion(Basis(S)[1],7);", "#Basis(CuspForms(1,4));");
  assert.equal(out.replace(/\s+/g, ""), "q-24*q^2+252*q^3-1472*q^4+4830*q^5-6048*q^6+O(q^7)0");
  assert.match(run("Basis(CuspForms(1,24));").replace(/\s+/g, " "), /q_expansion_basis/);
});

test("Magma qExpansion provides coefficients and arithmetic at the requested precision", () => {
  assert.equal(run("f := Basis(CuspForms(1,12))[1]; a := qExpansion(f,4);",
    "Type(a); Coefficient(a,3); Coefficient(a^2,3);"), "RngSerPowElt\n252\n-48\n");
  assert.match(run("qExpansion(Basis(CuspForms(1,12))[1],0);").replace(/\s+/g, " "), /is not supported yet unless n is an integer, at least 2/);
});

test("Magma Hamming weights for the binary length 31 code", () => {
  // Each pair of distinct columns completes a unique triple of sum zero.
  // There are 31*30/6 triples and 2^(31-5) words.
  assert.equal(run(
    "D := WeightDistribution(HammingCode(GF(2),5));",
    "&+[t[2] : t in D]; D[2][1]; D[2][2];",
  ), "67108864\n3\n155\n");
});

test("Sage Hamming spectrum agrees with enumeration and needs no generator matrix", () => {
  const src = [
    "for q,r in [(2,3),(3,2),(4,2)]:",
    "    C = codes.HammingCode(GF(q),r)",
    "    w = [0]*(C.length()+1)",
    "    for c in C:",
    "        w[c.hamming_weight()] += 1",
    "    assert C.weight_distribution() == w",
    "C = codes.HammingCode(GF(2),5)",
    "assert C.weight_enumerator(bivariate=False)[3] == 155",
    "assert codes.HammingCode(GF(2),0).spectrum() == [1]",
    "print(sum(C.spectrum()), C._G is None)",
    "print(codes.HammingCode(GF(3),1).weight_distribution())",
  ].join("\n");
  const r = spawnSync(process.execPath, [CLI, "--sage", "-c", src], { encoding: "utf8", timeout: WALL(60000) });
  assert.equal(r.status, 0, r.stderr);
  assert.equal(r.stdout, "67108864 True\n[1, 0]\n");
});

test("Magma cyclotomic reductions preserve the field and reject unrelated fields", () => {
  const K = "K<z> := CyclotomicField(5);";
  // The nontrivial fifth roots sum to -1 and their product is z^10.
  assert.equal(run(K,
    "&+[z,z^2,z^3,z^4] eq -1; &*[z,z^2,z^3,z^4] eq 1;",
    "&+[z] eq z; &*[z] eq z;",
    "&+[K | ] eq 0; &*[K | ] eq 1;",
    "&+[z,1] eq z+1; &*[z,2] eq z*2;",
  ), "true\n".repeat(8));
  assert.match(run(K, "L<w> := CyclotomicField(7); &+[z,w];").replace(/\s+/g, " "),
    /another cyclotomic field/);
});

test("Magma symmetric character columns satisfy column orthogonality", () => {
  // The column norm squared is the centralizer order, hence its
  // product with the class size is 6! for all eleven partitions.
  assert.equal(run(
    "U := CharacterTable(Sym(6)); C := ConjugacyClasses(Sym(6));",
    "&and[&+[U[i][j]^2 : i in [1..11]]*C[j][2] eq 720 : j in [1..11]];",
  ), "true\n");
});
