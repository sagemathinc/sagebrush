# E.elliptic_exponential and E.height_pairing_matrix against other ways to the same numbers; see test_ec_exponential_heights_own.deviations.md.
from mpmath import mp, mpf, quad, sqrt as root

def logarithm(E, x):
    # The z in (0, w/2] with x(z) = x, for x on the unbounded component: the integral of dX/sqrt(4X^3 + b2 X^2 + 2 b4 X + b6)
    # from x to infinity, with X = x - 1 + 1/u^2
    b2, b4, b6 = [mpf(int(b.numerator())) / int(b.denominator()) for b in (E.b2(), E.b4(), E.b6())]
    c = mpf(float(x)) - 1
    f = lambda u: 2 / root(4*(c*u^2 + 1)^3 + b2*u^2*(c*u^2 + 1)^2 + 2*b4*u^4*(c*u^2 + 1) + b6*u^6)
    return quad(f, [0, 1])

# the logarithm of the exponential
mp.prec = 80
for a in ['389a1', '37a1', '11a1', '5077a1', [-13, 37], [1, 2, 3, 4, 5], [1/2, 1/3], [0, 1]]:
    E = EllipticCurve(a)
    w = E.period_lattice().basis()[0]
    ok = []
    for t in (0.05, 0.2, 0.35, 0.45):
        z = t * w
        P, Q = E.elliptic_exponential(z), E.elliptic_exponential(-z)
        ok.append(abs(logarithm(E, P[0]) - mpf(float(z))) < 1e-12 and P[1] < Q[1] and P[0] == Q[0])
    print(a, ok)

# the height from its definition: log max(|r|, s) / 4^k for x(2^k P) = r/s
def by_definition(P, k):
    for _ in range(k):
        P = 2 * P
    r, s = abs(P[0].numerator()), P[0].denominator()
    return RealField(100)(max(r, s)).log() / 4^k

for a, points in [('389a1', [(-1, 1), (0, 0)]), ('5077a1', [(-2, 3), (-1, 3), (0, 2)]), ([-13, 37], [(-4, 5), (-3, 7)])]:
    E = EllipticCurve(a)
    ps = [E(*p) for p in points]
    P, Q = ps[:2]
    M = E.height_pairing_matrix(ps, precision=100)
    print(a, all(abs(M[i, i] - by_definition(p, 7)) < 1e-3 for i, p in enumerate(ps)))
    # bilinear, and 0 for a point of finite order
    N = E.height_pairing_matrix([P, Q, P + Q, 2*P - 3*Q], precision=100)
    e = RealField(100)(2)^-90
    print(all(abs(N[2, j] - N[0, j] - N[1, j]) < e and abs(N[3, j] - 2*N[0, j] + 3*N[1, j]) < e for j in range(4)))
    # the determinant is the regulator, which another function computes
    print(abs(M.det() - E.regulator_of_points(ps)) < 1e-11)
E = EllipticCurve([1, 0, 1, -19, 26])
T = E.torsion_subgroup().gens()[0].element()
print(E.height_pairing_matrix([T]))
