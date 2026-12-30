import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";

// Where Sagebrush differs from Sage 10.10 on purpose: sage-tests/test_ec_base_rings.deviations.md and
// sage-tests/test_polyhedron_arguments.deviations.md give each difference and its reason.

const CLI = __dirname + "/../src/cli.js";
const run = (src: string) => spawnSync(process.execPath, [CLI, "--sage", "-c", src], { encoding: "utf8", timeout: 120000 });
const SHOW = "def show(f):\n    try:\n        print(f())\n    except Exception as e:\n        print(type(e).__name__)\n";

test("elliptic curves: the recorded deviations from Sage", () => {
  const r = run(SHOW + `E = EllipticCurve(GF(5), [1, 1])
print([0, 0, 0] in E, [0, 0, 0] in EllipticCurve([-1, 0]))
for k in (0, -1, 1/2): show(lambda: E.cardinality(extension_degree=k))
show(lambda: EllipticCurve(GF(101), [1, 4]).cardinality(algorithm='subfield'))
E.order(); show(lambda: E.order(algorithm='bogus'))
L = E.points(); M = L
show(lambda: L.clear()); show(lambda: L.__delitem__(0))
L += [E(0)]; print(len(L), len(M))
P = EllipticCurve(ZZ, [-1, 0])(1, 0)
print(P + 0, P - P, 2*P); show(lambda: P + P.curve()(0, 0))
print(EllipticCurve([-1, 0]).ap(QQ(5)), 3.0*EllipticCurve([-1, 0])(1, 0))
for c in (sqrt(2), SR(1), CC(1), QuadraticField(-1, 'a')(1)): show(lambda: EllipticCurve([c, 2]))
for c in (sqrt(2), CC(1), QuadraticField(2, 'a').gen()): show(lambda: EllipticCurve([c, 1.0])); show(lambda: EllipticCurve([1.0, c]))
Z = EllipticCurve(ZZ, [-1, 0]); C = EllipticCurve(Zmod(15), [1, 1])
print([0, 0, 0] in Z, [0, 3, 3] in C, [0, 0, 0] in C, [Z(S) == Z.change_ring(S)(0).parent() for S in (QQ, GF(5), RR, Zmod(15))], [Z(S).base_ring() for S in (ZZ, QQ, GF(5), RR, Zmod(15))], C(GF(5)).base_ring())
print([S in E for E in (Z, C, EllipticCurve(GF(5), [-1, 0]), EllipticCurve([-1, 0])) for S in (ZZ, QQ, GF(5), Zmod(15), RR, CC, SR, Z)])
for f in (lambda: C.lift_x(0), lambda: C.is_isomorphic(C), lambda: C.division_polynomial(3)): show(f)
print(EllipticCurve('11a1').analytic_rank(proof=True))
`);
  assert.equal(r.stderr, "");
  assert.equal(r.stdout, `False False
ValueError
ValueError
TypeError
98
ValueError
ValueError
ValueError
10 9
(1 : 0 : 1) (0 : 1 : 0) (0 : 1 : 0)
NotImplementedError
-2 (1 : 0 : 1)
NotImplementedError
NotImplementedError
NotImplementedError
Elliptic Curve defined by y^2 = x^3 + x + 2 over Number Field in a with defining polynomial x^2 + 1 with a = 1*I
${"NotImplementedError\n".repeat(6)}False False False [True, True, True, True] [Integer Ring, Rational Field, Finite Field of size 5, Real Field with 53 bits of precision, Ring of integers modulo 15] Finite Field of size 5
[False, False, False, False, False, False, False, False, False, False, False, False, False, False, False, False, False, False, False, False, False, False, False, False, False, False, False, False, False, False, False, False]
${"NotImplementedError\n".repeat(3)}0
`);
});

test("elliptic curves: an index that is not an exact integer is refused, not truncated", () => {
  const r = run(SHOW + `E = EllipticCurve('11a1')
for v in (5/2, 5.5, float(5.5), 5.0, float(2), RDF(5), RealField(100)(5), SR(5)/2, SR(5.0), pi, '5/2', None):
    show(lambda: E.an(v)); show(lambda: E.ap(v))
for v in (5/2, 5.5, pi): show(lambda: E.anlist(v)); show(lambda: E.aplist(v)); show(lambda: v*E(0))
for v in (5, int(5), QQ(5), SR(5), '5'): print(E.an(v), E.ap(v))
`);
  assert.equal(r.stderr, "");
  assert.equal(r.stdout, "TypeError\n".repeat(24 + 9) + "1 1\n".repeat(5));
});

test("polyhedra: infinite and NaN data are refused; an integral representative over ZZ", () => {
  const r = run(SHOW + `inf, nan = float('inf'), float('nan')
for kw in (dict(rays=[[RDF(inf)]]), dict(vertices=[[nan]]), dict(lines=[[inf, 1.0]]), dict(ieqs=[[nan, 1.0]])): show(lambda: Polyhedron(**kw))
print(Polyhedron(eqns=[[2, 3, -2, 0]], base_ring=ZZ).vertices_list())
h = Polyhedron(rays=[[1]]).inequalities()[0]
print(h.eval([2]), h.contains((-1,)))
for b in ('ppl', 'cdd', 'field'): show(lambda: Polyhedron(ieqs=[[]], backend=b))
`);
  assert.equal(r.stderr, "");
  assert.equal(r.stdout, "ValueError\n".repeat(4) + "[[0, 1, 0]]\n2 False\n" + "IndexError\n".repeat(3));
});
