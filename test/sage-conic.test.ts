import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";

const sage = (src: string) =>
  execFileSync(process.execPath, [__dirname + "/../src/cli.js", "--sage", "-c", src], { encoding: "utf8", timeout: 120000 });

// Examples picked by a seed, with values found a second way (exact fractions, a search for points, a local check at each
// prime); points and equations agree up to a factor.
test("Conic: the methods on examples of our own", () => {
  assert.equal(sage(`
P.<x,y,z> = QQ[]
print(Conic([-3, 2, -6]), Conic([-3, 2, -6])([2, -3, -1]))
C = Conic(QQ, [-6, 3, -4, -5, 7, -2]); print(C, C.coefficients(), C.defining_polynomial(), C.base_ring(), C.dimension(), C.degree())
C = Conic([[0, 0], [1, 3], [-1, 2], [-3, 4], [1, 5]]); print(C, C.rational_point())
R.<u,v> = QQ[]; print(Conic(-7*u^2 + 5*u*v + 4*u - 9*v^2 - 4*v - 1))
C = Conic(QQ, [-6, 3, -4, -5, 7, -2], 'r,s,t'); r, s, t = C.gens(); print(C.variable_names(), -6*r^2 + 3*r*s - 4*r*t - 5*s^2 + 7*s*t - 2*t^2)
C = Conic(QQ, [-6, 3, -4, -5, 7, -2]); P = C([0, 1, 1]); print(P[0], list(P), P.curve() is C)
print(C.symmetric_matrix().rows(), C.upper_triangular_matrix().rows(), C.determinant())
C = Conic(GF(2), [1, 1, 1, 0, 1, 1]); print(C.derivative_matrix().rows(), C.matrix().rows(), C.is_smooth(), C.count_points(3))
C = Conic(GF(2), [1, 1, 1, 1, 0, 1]); print(C.is_smooth(), C.has_singular_point(point=True), C.singular_point())
C = Conic(GF(13), [12, 0, 12, 1, 10, 8]); D, T = C.diagonal_matrix(); C2, M, N = C.diagonalization()
E13 = [(a, b, 1) for a in GF(13) for b in GF(13)] + [(a, 1, 0) for a in GF(13)] + [(1, 0, 0)]
on = [C(v) for v in E13 if not C.defining_polynomial()(*v)]
print(C.is_diagonal(), D.is_diagonal(), T.transpose() * C.symmetric_matrix() * T == D, C2.is_diagonal(), C2.is_smooth(), len(on), all(N(Q) in C2 and M(N(Q)) == Q for Q in on))
print(C.has_rational_point(), C.count_points(2), C.random_rational_point() in C)
C = Conic(GF(3), [2, 2, 1, 2, 2, 1]); print(C.count_points(2), C.singular_point())
C = Conic(QQ, [-3, 2, -6]); f = C.hom(matrix(QQ, [[0, -2, -1], [-3, -3, 2], [-1, 0, 1]])); print(f.codomain(), f(C([2, -3, -1])))
C = Conic(QQ, [10, 7, 10]); K.<w> = QuadraticField(-70); E = C.base_extend(K); print([w, 10, 0] in E, C.has_rational_point(), C.local_obstructions())
C = Conic(QQ, [13, -7, -1]); print(C.local_obstructions(), [C.is_locally_solvable(p) for p in [7, 2, -1, infinity, RR]], C.has_rational_point(obstruction=True), C.has_rational_point(point=True)[0])
print(Conic(QQ, [-4, -6, -3, -4, -4, 2]).local_obstructions(), Conic(QQ, [-4, -6, -3, -4, -4, 2]).has_rational_point())
C = Conic(QQ, [-6, 3, -4, -5, 7, -2]); ok, P = C.has_rational_point(point=True); print(C.local_obstructions(), ok, P in C, C.rational_point() in C)
C = Conic(QQ, [-6, 3, -4, -5, 7, -2]); print(C.point([0, 1, 1]) in C); C.cache_point(C([0, 1, 1])); print(C.rational_point())
f, g = C.parametrization(); p, q = C.parametrization(morphism=False)
print(f.domain(), g.domain() is C, C.defining_polynomial()(*p), all(g(f(v)) == v for v in [[1, 0], [0, 1], [1, 1], [2, -3], [7, 9]]), f(g(C([0, 1, 1]))) == C([0, 1, 1]))
C = Conic(QQ, [-2, -1, -3, 6, 15, 9]); print(C.is_smooth(), C.singular_point(), C.determinant())
`), `Projective Conic Curve over Rational Field defined by -3*x^2 + 2*y^2 - 6*z^2 (-2 : 3 : 1)
Projective Conic Curve over Rational Field defined by -6*x^2 + 3*x*y - 5*y^2 - 4*x*z + 7*y*z - 2*z^2 [-6, 3, -4, -5, 7, -2] -6*x^2 + 3*x*y - 5*y^2 - 4*x*z + 7*y*z - 2*z^2 Rational Field 1 2
Projective Conic Curve over Rational Field defined by x^2 + 101/94*x*y - 4/47*y^2 - 107/47*x*z - 37/94*y*z (0 : 0 : 1)
Projective Conic Curve over Rational Field defined by -7*u^2 + 5*u*v - 9*v^2 + 4*u*z - 4*v*z - z^2
('r', 's', 't') 0
0 [0, 1, 1] True
[(-6, 3/2, -2), (3/2, -5, 7/2), (-2, 7/2, -2)] [(-6, 3, -4), (0, -5, 7), (0, 0, -2)] 17
[(0, 1, 1), (1, 0, 1), (1, 1, 0)] [(1, 1, 1), (0, 0, 1), (0, 0, 1)] True [3, 5, 9]
False (True, (0 : 1 : 1)) (0 : 1 : 1)
False True True True True 14 True
True [14, 170] True
[1, 19] (1 : 1 : 0)
Projective Conic Curve over Rational Field defined by -79*x^2 + 104*x*y - 34*y^2 - 330*x*z + 216*y*z - 345*z^2 (-7/3 : -1/3 : 1)
True False [7, -1]
[7, 13] [False, True, True, True, True] (False, 7) False
[3, 7] False
[] True True True
True
(0 : 1 : 1)
Projective Space of dimension 1 over Rational Field True 0 True True
False (-3/7 : -9/7 : 1) 0
`);
});

test("Conic: a x^2 + b y^2 = c z^2 has a point exactly when a search within Holzer's bound finds one", () => {
  // Holzer: a soluble equation with abc squarefree has a solution with x^2 <= bc, y^2 <= ac, z^2 <= ab
  assert.equal(sage(`
n = bad = found = 0
for a in range(1, 14):
    for b in range(a, 14):
        for c in range(1, 24):
            if not (a*b*c).is_squarefree(): continue
            hit = any(a*x*x + b*y*y == c*z*z for x in range(isqrt(b*c) + 1) for y in range(isqrt(a*c) + 1)
                      for z in range(isqrt(a*b) + 1) if x or y or z)
            C = Conic(QQ, [a, b, -c]); n += 1; found += hit
            if C.has_rational_point() != hit or (C.local_obstructions() == []) != hit: bad += 1
            if hit and C.rational_point() not in C: bad += 1
print(n > 300, found > 50, bad)
`), "True True 0\n");
});

test("Conic over QQ: large coefficients, a given point, and maps that undo each other", () => {
  assert.equal(sage(`
for c, P in [([3, 11, -12528452898314976203], [942717507, 946875436, 1]), ([10, 7, 4, 1, -10, -19], [1, -2, 0]), ([-12, -21, -2, -6, -10, 4], [0, 2, -1]), ([-10, 18, -4, -17, 4, 4], [2, 2, -3]), ([-23, 25, -8], [2, -2, -1])]:
    C = Conic(QQ, c); P = C(P); f, g = C.parametrization(); a, b = C.parametrization(f([3, 5]))
    print(C.rational_point() in C, f(g(P)) == P, all(f(v) in C and g(f(v)) == v and b(a(v)) == v for v in [[1, 0], [0, 1], [1, 1], [-7, 4], [100, 3]]))
`), "True True True\n".repeat(5));
});

test("Conic over a finite field: all points, also in characteristic 2", () => {
  assert.equal(sage(`
from itertools import product
bad = n = 0
for K in [GF(2), GF(3), GF(4, 'a'), GF(5), GF(9, 'a')]:
    E = K.list(); one, o = K(1), K(0)
    line = [(x, one) for x in E] + [(one, o)]
    plane = [(x, y, one) for x in E for y in E] + [(x, one, o) for x in E] + [(one, o, o)]
    every = list(product(E, repeat=6))
    for c in every[1::len(every)//60 + 1]:
        C = Conic(K, list(c)); F = C.defining_polynomial(); n += 1
        points = {p for p in plane if not F(*p)}
        if C.count_points(1) != [len(points)] or tuple(C.rational_point()) not in points: bad += 1
        if C.is_smooth():
            f, g = C.parametrization()
            if {tuple(f(v)) for v in line} != points or any(g(f(v)) != v for v in line): bad += 1
        elif C.singular_point() not in C: bad += 1
print(n > 200, bad)
`), "True 0\n");
});

test("Conic: what it refuses", () => {
  assert.equal(sage(`
def t(f):
    try: print(f())
    except (TypeError, ValueError, NotImplementedError) as e: print(type(e).__name__, str(e)[:62].strip())
t(lambda: Conic(QQ, [0, 0, 0, 0, 0, 0]))
t(lambda: Conic(GF(7), [0, 7, 14, 0, 21, 63]))
t(lambda: Conic(QQ, [7, 8, -7, 9]))
t(lambda: Conic(QQ, [7, 2, 2, -5, -3, 8, 4]))
R.<u,v> = QQ[]
t(lambda: Conic(u^3 + 8*u*v + 9*v^2 + 2))
t(lambda: Conic(Zmod(35), [8, 8, 7]))
C = Conic([-3, 2, -6]); x, y, z = C.ambient_space().gens()
t(lambda: C.hom([x, z], C))
t(lambda: Conic([[2, 6], [1, 3], [-1, -3], [0, 0], [-2, 13]]))
D = Conic(QQ, [-6, 3, -4, -5, 7, -2])
t(lambda: D([1, 2, 3])); print([1, 2, 3] in D)
t(lambda: D.singular_point()); print(D.has_singular_point())
t(lambda: Conic(GF(2), [1, 1, 1, 0, 1, 1]).symmetric_matrix())
t(lambda: Conic(QQ, [10, 7, 10]).rational_point())
t(lambda: Conic(GF(3), [2, 2, 1, 2, 2, 1]).parametrization())
K.<w> = QuadraticField(-6)
t(lambda: Conic(K, [-3, 2, -6]).rational_point())
a, b, c = D.ambient_space().gens()
t(lambda: D.hom([a, b, c], C))
`), `ValueError the equation of a conic must not be 0
ValueError the equation of a conic must not be 0
TypeError a list for a conic has 3 or 6 coefficients, or 5 points, and t
TypeError a list for a conic has 3 or 6 coefficients, or 5 points, and t
TypeError can't read a conic from u^3 + 8*u*v + 9*v^2 + 2: give a polyno
TypeError the base of a conic must be a field, not Ring of integers modu
ValueError a map to Projective Conic Curve over Rational Field defined by
ValueError these points don't single out one conic, because several pass
TypeError [1, 2, 3] isn't on Projective Conic Curve over Rational Field
False
ValueError there is no singular point to give: Projective Conic Curve ove
False
ValueError can't write Projective Conic Curve over Finite Field of size 2
ValueError no point of Projective Conic Curve over Rational Field defined
ValueError only a smooth conic can be parametrized here, and Projective C
NotImplementedError rational points of conics over Number Field in w with defining
ValueError the polynomials (x, y, z) don't give a map between these conic
`);
});

// A point kept over Q goes with the conic to another field when it is one there, and an unchecked point isn't kept.
test("Conic: change_ring with a kept point; point(check=False)", () => {
  assert.equal(sage(`
C = Conic(QQ, [-6, 3, -4, -5, 7, -2]); C.rational_point(); print([C.change_ring(GF(p)).count_points(1) for p in [5, 7, 11, 13]], [C.change_ring(GF(p))([0, 1, 1]) in C.change_ring(GF(p)) for p in [5, 7, 11, 13]])
C = Conic(QQ, [-6, 3, -4, -5, 7, -2]); C.point([0, 1, 1]); print([C.change_ring(GF(p)).rational_point() in C.change_ring(GF(p)) for p in [5, 7, 11, 13]])
K.<w> = QuadraticField(-10); C = Conic(QQ, [-6, 3, -4, -5, 7, -2]); C.point([0, 1, 1]); print(C.change_ring(K)([0, 1, 1]), C.change_ring(K).rational_point() in C.change_ring(K))
C = Conic(QQ, [-3, 4, -4, 5, -7, 8]); P = C.point([1, 1, 1], check=False); print(C.has_rational_point())
`), `[[6], [8], [12], [14]] [True, True, True, True]
[True, True, True, True]
(0 : 1 : 1) True
False
`);
});
