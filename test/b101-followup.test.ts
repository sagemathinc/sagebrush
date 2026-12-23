import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";

const CLI = __dirname + "/../src/cli.js";
const cli = (...args: string[]) => execFileSync(process.execPath, [CLI, ...args], { encoding: "utf8" });

test("B101 inversion doctest is collected and runs without building the field", () => {
  const rows = cli("-m", "_pyjs_doctest", "--json", "_sage_modular").trim().split("\n").map(line => JSON.parse(line));
  const inverse = rows.find(row => row.source.includes("z.parent = lambda: 1/0"));
  assert.equal(inverse?.ok, true);
  assert.equal(inverse.got.trim(), "1"); // Sage 10.10: z * ~z at modulus 1009
});

// Sage 10.10, with exact binary rationals for the inversion reference.
const rows = [
  ["inverse coefficients", `
z = DirichletGroup(5).gen()(2)
from fractions import Fraction
w = ~(Fraction(float("0.003")) + Fraction(float("0.9999954999898749")) * z)
print(tuple(float(c) for c in w.c))
`, "(0.0030000000000000005, -0.999995499989875)"],
  ["constant conversions", `
print(float(DirichletGroup(3).gen()(2)), int(DirichletGroup(5).gen()(0)))
`, "-1.0 0"],
  ["cyclotomic parent round-trip", `
for modulus, r in [(5, 2), (7, 3)]:
    x = DirichletGroup(modulus).gen()(r)
    K = x.parent()
    y = K(x)
    print(x == y, y == x, x+y == 2*x, y+x == 2*x, (x+y).parent() == K, hash(x) == hash(y))
`, "True True True True True True\nTrue True True True True True"],
  ["default and explicit group equality", `
g = DirichletGroup(5)
k = CyclotomicField(4)
h = DirichletGroup(5, k)
print(g == h, hash(g) == hash(h), g == DirichletGroup(5, CyclotomicField(4, 'i')),
      g == DirichletGroup(5, k, k.gen()), g == DirichletGroup(5, k, -k.gen()))
`, "True True False False False"],
  ["character multiplication over ZZ and GF(5)", `
a = DirichletGroup(5, ZZ).gen()
b = DirichletGroup(5, GF(5)).gen()
print((a*b)(2), (b*a)(2))
`, "3 3"],
  ["exact fractional Gauss frequency", `
chi = DirichletGroup(3).gen()
print(bool(chi.gauss_sum(a=QQ(1)/2).simplify_full() == 1))
for a in [QQ(1)/3, -QQ(1)/3]:
    w = chi.gauss_sum(a=a)
    z = w.n()
    print(w.parent(), round(float(z.real()), 9), round(float(z.imag()), 9))
`, "True\nSymbolic Ring 0.592396265 -0.342020143\nSymbolic Ring 0.592396265 0.342020143"],
  ["exact Gauss frequency with a large denominator", `
w = DirichletGroup(3).gen().gauss_sum(a=QQ(1)/10000019)
z = w.n()
print(w.parent(), (round(float(z.real()), 9) or float(0)), round(float(z.imag()), 9))
`, "Symbolic Ring 0.0 -2.09e-07"],
  ["numerical fractional Gauss frequency", `
chi = DirichletGroup(3).gen()
for a in [QQ(1)/2, QQ(1)/3]:
    w = chi.gauss_sum_numerical(a=a)
    print(round(float(w.real()), 7), (round(float(w.imag()), 7) or float(0)))
`, "1.0 0.0\n0.5923963 -0.3420201"],
  ["zero Gauss frequency", `
g = DirichletGroup(3)
w = g.gen().gauss_sum_numerical(prec=80, a=0)
print(w == 0, w.parent() == ComplexField(80), g(1).gauss_sum_numerical(a=0) == 2)
`, "True True True"],
  // Deviations from Sage 10.10, which raises TypeError (or, for the set, counts 3):
  // sage-tests/test_cyclotomic_compositum.deviations.md.
  ["conversion through a common cyclotomic subfield", `
C = CyclotomicField
print(C(12)(C(8).gen()^2), C(20)(C(30).gen()^3), C(3)(C(4)(-1)), C(3)(DirichletGroup(5).gen()(2)^2))
print(len({C(3).gen(), C(6).gen()^2, C(12).gen()^4, C(12).gen()}))
`, "zeta12^3 zeta20^2 -1 -1\n2"],
  // Where Sage 10.10 raises, or orders or rounds otherwise: sage-tests/test_cyclotomic_numbers.deviations.md.
  ["rational values are ordered and exponentiated as numbers", `
c, K, z = DirichletGroup(3).gen(), CyclotomicField(5), CyclotomicField(4).gen()
print(c(2) < 1, sorted(c(n) for n in range(6)), max(c.values()), K(-3/2) < 1)
print(2^c(1), 2^c(2), K(3)^(1/2), c(2)^(1/2), c(2) + AA(1), c(2) + RIF(1), c(2) in RR, K(3) + I)
t = QQ['t'].gen(); f = t/(t + 1)
print(f * z, z * f, CC(z), z.n(), complex(z), z * 2.5, exp(c(2)), sqrt(K(-3/2)), sqrt(DirichletGroup(5).gen()(4)))
print(z + I, matrix([[z]]).det(), discrete_log(2^50, 2, bounds=(0, 100), algorithm='lambda'))
try:
    K.gen() < 1
except TypeError:
    print("irrational")
`, `True [-1, -1, 0, 0, 1, 1] 1 True
2 1/2 sqrt(3) I 0 0 True I + 3
zeta4*t/(t + 1) zeta4*t/(t + 1) 1.00000000000000*I 1.00000000000000*I 1j 2.50000000000000*I 1/e I*sqrt(3/2) I
2*I I 50
irrational`],
  ["a field without an embedding has no arithmetic with SR or real numbers", `
v = NumberField(polygen(QQ)^3 - 2, 'u')(3)
print(QQ(v), SR(v), RR(v), v == RealField(100)(3))
for w in (SR(1), RIF(1), RR(1)):
    try:
        print(v + w)
    except TypeError:
        print("TypeError")
`, "3 3 3.00000000000000 False\nTypeError\nTypeError\nTypeError"],
  ["the character group modulo a 21-digit prime", `
G = DirichletGroup(10^20 + 39)
print(G.order(), kronecker_character(10^20 + 39)(3))
try:
    repr(G.gen())
except MemoryError as e:
    print(type(e).__name__)
`, "100000000000000000038 1\nSagebrushMemoryError"],
  ["the compositum's memory guard", `
import _sage_ffmat as FM
a, b = CyclotomicField(11).gen(), DirichletGroup(17).gen()(3)
FM._heap_limit = lambda: 4 * 20000
try:
    a + b
except MemoryError as e:
    print(type(e).__name__)
print(a == b)
`, "SagebrushMemoryError\nFalse"],
  // (factoring the degree 1080 polynomial again took over a minute)
  ["a compositum of degree 1080", `
x = CyclotomicField(31).gen() + CyclotomicField(37).gen()
print(x, x.parent())
`, "zeta1147^37 + zeta1147^31 Cyclotomic Field of order 1147 and degree 1080"],
  // The list is refused before any square is computed.
  ["quadratic residues memory guard", `
print(quadratic_residues(-9))
try:
    quadratic_residues(10^13)
except MemoryError as e:
    print(type(e).__name__)
`, "[0, 1, 4, 7]\nSagebrushMemoryError"],
  ["signed modular parents", `
p, m = Zmod(3), Zmod(-3)
print(p is m, (p(1)+m(2)).parent() is p, (m(2)+p(1)).parent() is m)
`, "False True True"],
  // (written before values of quadratic characters had their own field)
  ["an older pickle of characters and groups", `
import base64, pickle
o = pickle.loads(base64.b64decode("gAWVOgQAAAAAAABdlCiMDV9zYWdlX21vZHVsYXKUjA5EaXJpY2hsZXRHcm91cJSTlCmBlH2UKIwCX06USweMBV9nZW5zlF2USwNLBoaUYYwLX2dlbl9wcmltZXOUXZRLB0sBhpRhjARfbGFtlEsGdWJoAYwSRGlyaWNobGV0Q2hhcmFjdGVylJOUKYGUfZQojAJfR5RoBIwCX2WUSwGFlHViaA8pgZR9lChoEmgDKYGUfZQoaAZLA2gHXZRLAksChpRhaApdlEsDSwGGlGFoDUsCdWJoE0sBhZR1YmgBjARfQ3ljlJOUKYGUfZQojAFtlEsGjAFjlF2UKEsASwFldWJK/////2gPKYGUfZQoaBJoBGgTSwKFlHViaA8pgZR9lChoEmgDKYGUfZQoaAZLAWgHXZRoCl2UaA1LAXViaBMpdWJoDymBlH2UKGgSaAMpgZR9lChoBksIaAddlChLB0sChpRLBUsChpRlaApdlChLAksDhpRoNmVoDUsCdWJoE0sBSwCGlHViaA8pgZR9lChoEmgwaBNLAEsBhpR1YoaUfZQoaBBLAYwBdpRdlChLAGgfKYGUfZQoaCJLBmgjXZQoSwFLAGV1YmgfKYGUfZQoaCJLBmgjXZQoSv////9LAWV1YmgfKYGUfZQoaCJLBmgjXZQoSwBLAWV1YmgfKYGUfZQoaCJLBmgjXZQoSwBK/////2V1YmgfKYGUfZQoaCJLBmgjXZQoSwFK/////2V1YmgfKYGUfZQoaCJLBmgjXZQoSv////9LAGV1YmV1SwCMCF9zYWdlX25mlIwSTnVtYmVyRmllbGRFbGVtZW50lJOUKYGUTn2UKIwCX0uUaFGMFE51bWJlckZpZWxkX2Fic29sdXRllJOUKYGUfZQojARfdmFylIwBeJSMA191ZpQojAlmcmFjdGlvbnOUjAhGcmFjdGlvbpSTlEsBSwGGlFKUaGBLAUsBhpRSlGhgSwFLAYaUUpRoYEsBSwGGlFKUaGBLAUsBhpRSlHSUjAJfZpRdlChLAUsBSwFLAUsBZYwCX2SUSwGMBV9uYW1llIwFemV0YTWUjAJfbpRLBIwEX2VtYpROjAVfZGF0YZROjARfYm5mlE6MEF9ibmZfdW5jZXJ0aWZpZWSUTowRX2N5Y2xvdG9taWNfb3JkZXKUSwV1YowCX2OUXZQoaGBLAEsBhpRSlGhgSwFLAYaUUpRoYEsASwGGlFKUaGBLAEsBhpRSlGV1hpRiaFloUymBlE59lChoVmhYKYGUfZQoaFtoXGhdaGBK/v///0sBhpRSlGhgSwBLAYaUUpRoYEsBSwGGlFKUh5RobF2UKEr+////SwBLAWVobksBaG+MAWGUaHFLAmhyjBIxLjQxNDIxMzU2MjM3MzA5NT+UaHNOaHROaHVOdWJod12UKGhgSwBLAYaUUpRoYEsBSwGGlFKUZXWGlGJlLg=="))
G, chi = o[0], o[1]; N = DirichletGroup(7).gen()
print(G == DirichletGroup(7), chi == N, hash(chi) == hash(N), chi(3) == N(3), o[3] == N(3), chi*N == N^2)
print(chi.gauss_sum() == N.gauss_sum(), chi.parent() is G, o[2] == kronecker_character(-3), o[8][N], o[8]['v'] == N.values())
print(len(G.list()), pickle.loads(pickle.dumps(chi)) == chi, o[10] == CyclotomicField(5).gen())
`, "True True True True True True\nTrue True True 1 True\n6 True True"],
  ["values of quadratic characters", `
import time, numpy
chi = DirichletGroup(3).gen()
print(chi(2).parent(), numpy.array(chi.values()), numpy.array(chi.values()).sum(), numpy.dot(chi.values(), [1, 2, 3]))
t = time.time()
print(kronecker_character(10^20 + 39)(5), DirichletGroup(100003).gen()^50001 == kronecker_character(-100003), time.time() - t < 60)
print(vector([chi(2), 1]).norm(1), vector(chi.values()).norm(), 3^chi(2), sorted([3, chi(2)]), hash(DirichletGroup(5).gen()) == hash(DirichletGroup(5, CyclotomicField(8)).gen()))
print(power_mod(chi(2), 3, 5), pow(3, chi(1), 5), 'Fraction' in globals())
`, "Cyclotomic Field of order 2 and degree 1 [ 0  1 -1] 0 -1\n1 True True\n2 sqrt(2) 1/3 [-1, 3] True\n4 3 False"],
  // (Sage 10.10's entries and rings)
  ["number field elements times matrices and vectors", `
a = QuadraticField(2, 'a').gen(); y = var('y'); c = DirichletGroup(3).gen()(2)
v = vector([y, 1]); M = matrix([[y, 1], [1, y]])
print((v*a).list(), (a*v).list(), (M*a).list(), (M + a).list())
print((c*matrix([[1, 2]])).base_ring(), c*matrix([[1, 2]]), matrix([[1, 2]])/c, (vector([1, 2])*c).base_ring())
`, "[sqrt(2)*y, sqrt(2)] [sqrt(2)*y, sqrt(2)] [sqrt(2)*y, sqrt(2), sqrt(2), sqrt(2)*y] [y + sqrt(2), 1, 1, y + sqrt(2)]\nCyclotomic Field of order 2 and degree 1 [-1 -2] [-1 -2] Cyclotomic Field of order 2 and degree 1"],
  ["a real quadratic field is ordered by its embedding", `
a = QuadraticField(2).gen()
print(a < 2, a > 3/2, sorted([a, 1, 2, -a]), floor(a*10^30), sign(a - 2))
try:
    vector([NumberField(polygen(QQ)^3 - 2, 'b').gen(), 1]).norm()
except (NotImplementedError, TypeError):
    print("refused")
`, "True False [-a, 1, a, 2] 1414213562373095048801688724209 -1\nrefused"],
  // Written before DirichletGroup moved to its own module: exponents over the order of the group's zeta.
  ["characters pickled by the class in the modular forms module", `
import pickle, zlib, base64
o = pickle.loads(zlib.decompress(base64.b64decode("eNoBuQJG/YAFla4CAAAAAAAAXZQojA1fc2FnZV9tb2R1bGFylIwORGlyaWNobGV0R3JvdXCUk5QpgZR9lCiMAl9OlEsHjAVfZ2Vuc5RdlEsDSwaGlGGMC19nZW5fcHJpbWVzlF2USwdLAYaUYYwEX2xhbZRLBowFX2Jhc2WUTowJX2V4cGxpY2l0lImMBl9maWVsZJRLBowGX29yZGVylEsGjAVfc3RlcJRLAYwHX29yZGVyc5RdlEsGYXViaAGMEkRpcmljaGxldENoYXJhY3RlcpSTlCmBlH2UKIwCX0eUaAMpgZR9lChoBksHaAddlEsDSwaGlGFoCl2USwdLAYaUYWgNSwZoDk5oD4loEEsGaBFLBmgSSwFoE12USwZhdWKMAl9llEsBhZR1YmgWKYGUfZQoaBloAymBlH2UKGgGSwNoB12USwJLAoaUYWgKXZRLA0sBhpRhaA1LAmgOTmgPiWgQSwJoEUsCaBJLAWgTXZRLAmF1YmghSwGFlHViaBYpgZR9lChoGWgDKYGUfZQoaAZLFGgHXZQoSwtLAoaUSxFLBIaUZWgKXZQoSwJLAoaUSwVLAYaUZWgNSwRoDowKX3NhZ2VfcG9seZSMAlFRlJOUaA+JaBBLBGgRSwJoEksBjAVfcm9vdJSMCHNhZ2VfYWxslIwTX3JhdGlvbmFsX2Zyb21fcGFpcpSTlEr/////SwGGlFKUjAxfaW1hZ2Vfb3JkZXKUSwJoE12UKEsCSwJldWJoIUsASwKGlHViaAGMDk1vZHVsYXJTeW1ib2xzlJOUKYGUfZQojAdfZ2FtbWExlE5oBksHjARfY2hplGgWKYGUfZQoaBloGmghSwKFlHVijAJfa5RLAowFX3NpZ26USwCMD19zYWdlbWF0aF9iYXNpc5SJjARfZGltlE6MBl9wb2x5c5R9lHViZS4ph/P0")))
G = DirichletGroup(7); N = G.gen()
print(o[0] == G, o[1] == N, hash(o[1]) == hash(N), o[1](3) == N(3), o[2] == kronecker_character(-3), o[3] == DirichletGroup(20, QQ).gen(1))
print(o[4] == ModularSymbols(N^2, 2), o[1]*N == N^2, pickle.loads(pickle.dumps(o)) == o)
`, "True True True True True True\nTrue True True"],
  ["the field of a large character group is admitted before it is made", `
for f in (lambda: DirichletGroup(10^9 + 7).base_ring(), lambda: DirichletGroup(10^8 + 7).zeta(),
          lambda: DirichletGroup(10^20 + 39).decomposition(), lambda: DirichletGroup(10^20 + 39).gen().galois_orbit()):
    try:
        print(f())
    except MemoryError as e:
        print(type(e).__name__)
`, Array(4).fill("SagebrushMemoryError").join("\n")],
];
for (const [name, input, output] of rows)
  test(`B101 ${name}`, () => assert.equal(cli("--sage", "-c", input).trim(), output));
