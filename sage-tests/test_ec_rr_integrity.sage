# Elliptic curves over RR against Sage: scalar multiplication's addition
# chain, the period of the model itself (scaled models, cancelling AGM
# inputs, precision), lift_x past the doubles, the invariants' rounding,
# singular reductions, coefficient inference, the plot's range at a root,
# and the identity, coordinates, multipliers and parents of the points.

def show(f):
    try:
        print(f())
    except Exception as e:
        print(type(e).__name__, e)

# n*P: P + 2P + 4P + ..., with 3P = 2P + P
E = EllipticCurve([0, 1, 0, -1, 0]).base_extend(RR)
P = E.lift_x(RR("1.000000000000001"))
print(7*P, [n*P for n in [2, 3, 4, 5, 6, 8, 9]])
E2 = EllipticCurve([-1, 0]).base_extend(RR)
E3 = EllipticCurve([1, -1, 1, -3, 2]).base_extend(RR)
for Q in [E2.lift_x(RR(1.1)), E.lift_x(RR(2.3)), E3.lift_x(RR(1.7)), E3.lift_x(RR(5.3)), E2.lift_x(RR(7.9))]:
    print([tuple(c.exact_rational() for c in (n*Q)) for n in [3, 5, 7, 11, 13, 64, 100, 255, 1000]])
    print((-7)*Q == (-Q)*7, [tuple(c.exact_rational() for c in (n*Q)) for n in [-3, -7, -100]], 0*Q, Q*7 == 7*Q, QQ(4)*Q == 4*Q, Mod(3, 7)*Q == 3*Q, GF(7)(3)*Q == 3*Q, True*Q == Q)
for m in [1/2, RR(2), 2.0, CC(2)]:
    show(lambda: m*P)
    show(lambda: P*m)
show(lambda: float(2)*P)
for f in [lambda: P*float(2), lambda: RDF(2)*P, lambda: P*RDF(2), lambda: P*'a', lambda: P*[1]]:
    show(f)

# the period of the model: a scaled model has a scaled period
A = 2**199 + 422
for a in [[-16, 0], [-1, 0], [0, -2*A, 0, A*A + 1, 0], [1, 2, 3, 4, 5], [0, 0, 1, -1, 0], [0, 1], [0, 0, 0, -4, 0], [0, 0, 0, 16, 64], [1, 0, 0, 0, 2**64]]:
    print(EllipticCurve(a).period_lattice().omega())
L = EllipticCurve([-1, 0]).period_lattice()
for p in [100, 10, 2, 53, 200]:
    w = L.omega(p)
    print(w, w.parent())
show(lambda: L.omega(0))
print(L.omega(prec=100), EllipticCurve('11a1').period_lattice().omega(), EllipticCurve('37a1').period_lattice().omega(120))
print(E2.period_lattice().omega(), E2.period_lattice(), EllipticCurve(RR, [RR(1/3), 1]).period_lattice().omega(), EllipticCurve(RR, [RR(2)**-30, 1]).period_lattice().omega())

# lift_x in RR, past the doubles
R = EllipticCurve([-1, 0]).base_extend(RR)
print(R.lift_x(RR(2)**341), R.lift_x(-RR(2)**(-1077), all=True), R.lift_x(RR(2)**600, all=True))
print(R.lift_x(RR("NaN"), all=True), R.lift_x(RR("NaN")), R.lift_x(RR("inf"), all=True), R.lift_x(RR("-inf"), all=True))
print(R.lift_x(1/2, all=True), R.lift_x(2.5), R.lift_x(-1, all=True))
show(lambda: R.lift_x(GF(5)(1), all=True))
show(lambda: R.lift_x(Mod(1, 5)))
show(lambda: R.lift_x('2'))

# the invariants, rounded as Sage rounds them; singular reductions
T = lambda u: [0, -3*u, 0, 3*u**2, 1 - u**3]
for u in [607, 5, 1000, 12345]:
    try:
        F = EllipticCurve(T(u)).base_extend(RR)
        print(F.discriminant(), F.j_invariant(), F.b_invariants(), F.c_invariants())
    except ArithmeticError as e:
        print("singular", e)
# (a fixed generator: the same coefficients in both systems)
seed = [12345]
def rnd(k):
    seed[0] = (seed[0] * 6364136223846793005 + 1442695040888963407) % 2**64
    return seed[0] % (2 * 10**k + 1) - 10**k
for k in [3, 6, 9, 12]:
    for _ in range(10):
        a = [rnd(k) for _ in range(5)]
        try:
            F = EllipticCurve(RR, a)
        except ArithmeticError as e:
            print("singular", e)
            continue
        print(F.discriminant().exact_rational(), F.j_invariant().exact_rational(), [b.exact_rational() for b in F.b_invariants()], [c.exact_rational() for c in F.c_invariants()])
show(lambda: EllipticCurve(T(311)).base_extend(RR))
show(lambda: EllipticCurve(RR, [0, 0]))
show(lambda: EllipticCurve([RR(0), 0]))

# coefficients in RR give a curve over RR
print(EllipticCurve([RR(-1), 0]), EllipticCurve(RR, [-1, 0]), EllipticCurve([-1.0, 0]))
print(EllipticCurve([RR(1/2), 0, 1, RR(3), 1/3]), EllipticCurve(RR, [1/3, 0]))
print(EllipticCurve([RR(-1), 0]) == EllipticCurve(RR, [-1, 0]), EllipticCurve([RR(-1), 0]).lift_x(2))
show(lambda: EllipticCurve([float(-1), 0]))

# the plot's range ends at a root: no sliver of the other component
G = EllipticCurve([0, -3, 0, 2, 0]).plot(0, 2, randomize=False, plot_points=3, adaptive_recursion=0)
print(len(G), [len(p.xdata) for p in G])
G = EllipticCurve([0, -3, 0, 2, 0]).base_extend(RR).plot(0, 2, randomize=False, plot_points=3, adaptive_recursion=0)
print(len(G), [len(p.xdata) for p in G])
print([len(p.xdata) for p in EllipticCurve([-1, 0]).plot(-1, 1, randomize=False, plot_points=5, adaptive_recursion=0)])
show(lambda: EllipticCurve([-1, 0]).plot(-2, -1, randomize=False, plot_points=6, adaptive_recursion=0))
print(EllipticCurve([-1, 0]).plot(-1, -0.5, randomize=False, plot_points=6, adaptive_recursion=0))

# the identity, coordinates and parents
P = R(1, 0)
print(0 + P, P + 0, ZZ(0) + P, sum([P, P]), P - 0, P == 0, R(0) == 0)
show(lambda: 1 + P)
show(lambda: P + 1)
for c in [[0, 0, 0], [0, RR("NaN"), 0], [0, 2, 0], [RR("NaN"), 0, 1], [1, 0, 2], [2, 0, 2], [1, 0, 0], [1, 2, 0]]:
    show(lambda: R(c))
Q = EllipticCurve([-1, 0])
print(Q.base_ring(), R.base_extend(RR) is R, R.change_ring(RR) is R, R.change_ring(QQ), R.base_ring())
print(EllipticCurve([0, 2**1024]).base_extend(RR))

# an explicit QQ keeps the curve over QQ; precision near the engine's
# interface; roots 2^-111 apart; a plot root just past a binary64 midpoint;
# a multiplier in GF(4)
print(EllipticCurve(QQ, [RR(-1), 0]), EllipticCurve(QQ, [RR(-1), 0]).base_ring())
w = EllipticCurve([-1, 0]).period_lattice().omega(4065)
print(str(w)[:60], w.parent())
print(EllipticCurve([0, -2**225, 0, 0, 1]).period_lattice().omega())
M = 2**100 + 2**47
print(len(EllipticCurve([0, -(M**3 + 1)]).plot(2**100, 2**100 + 2**48, randomize=False, plot_points=3, adaptive_recursion=0)))
P = EllipticCurve(RR, [-1, 0]).lift_x(RR('1.1'))
show(lambda: GF(4, 'a')(1) * P)
show(lambda: P * GF(4, 'a').gen())

# an explicit QQ with Python floats; precision as int(); the curve check's
# cube rounded once; a plot range ending at a root of 2^-201
print(EllipticCurve(QQ, [float(-1), 0]), EllipticCurve(QQ, [float(2), float(0)]).base_ring())
L = EllipticCurve([-1, 0]).period_lattice()
print([(w, w.parent().precision()) for w in [L.omega(QQ(53)/2), L.omega(53.0), L.omega(RR(53.7)), L.omega(int(60))]])
show(lambda: L.omega('53'))
show(lambda: L.omega(QQ(-1)))
x = RR('1.2')
print(EllipticCurve(RR, [0, -x**3])([2*x, 0, 2]), EllipticCurve(RR, [0, -x**3])([x, 0]))
show(lambda: EllipticCurve(RR, [0, -x*x*x])([x, 0, 1]))
for v in ['1.3', '0.7', '2.9', '1.1', '3.3', '5.7']:
    y = RR(v)
    r = []
    for C in [EllipticCurve(RR, [0, -y**3]), EllipticCurve(RR, [0, -y*y*y])]:
        try:
            C([y, 0])
            r.append('ok')
        except TypeError:
            r.append('no')
    print(v, r)
# (the number of primitives: the samples' vertices are the plotting core's)
t = RR(2)**-201
print(len(EllipticCurve(RR, [-t*t, 0]).plot(-t, t, randomize=False, plot_points=5, adaptive_recursion=0)))

# the curve check on long models: Sage's sum, in its order; a complex
# coefficient with an explicit QQ or ZZ is Sage's TypeError
print(EllipticCurve([0, -60, 0, 84, 0]).base_extend(RR)([RR('58.5657137141714'), 0]))
seed = [2024]
flags = []
for _ in range(600):
    a = [RR(rnd(2)) for _ in range(5)]
    try:
        F = EllipticCurve(RR, a)
    except ArithmeticError:
        continue
    x = RR(rnd(4)) / 128
    a1, a2, a3, a4, a6 = a
    b = a1*x + a3
    D = b*b + 4*(x**3 + a2*x**2 + a4*x + a6)
    if D < 0:
        continue
    try:
        F([x, (-b + D.sqrt())/2])
        flags.append('1')
    except TypeError:
        flags.append('0')
print(len(flags), flags.count('1'), ''.join(flags))
for t in [CDF(-1), CC(-1), CC(-1, 1), complex(-1), RDF(-1), RealField(100)(-1)]:
    show(lambda: EllipticCurve(QQ, [t, 0]))
for t in [CDF(-1), CC(-1), CC(-1, 1), complex(-1)]:
    show(lambda: EllipticCurve(ZZ, [t, 0]))
# the coefficients in turn: an infinity before a complex one
for R in [QQ, ZZ]:
    for a in [[RDF('+infinity'), CDF(1)], [CDF(1), RDF('+infinity')]]:
        try:
            EllipticCurve(R, a)
        except Exception as e:
            print(type(e).__name__)
for R in [QQ, ZZ]:
    for t in [RDF('+infinity'), RDF('nan'), float('inf'), float('nan')]:
        show(lambda: EllipticCurve(R, [t, 1]))
# over ZZ, a non-integral value at its place, before a later infinity
for a in [[QQ('1/2'), RDF('+infinity')], [float('0.5'), RDF('+infinity')], [RR(0.5), RDF('+infinity')], [RDF(0.5), 1], [QQ(1)/2, CDF(1)]]:
    show(lambda: EllipticCurve(ZZ, a))
from fractions import Fraction as PyFraction
for a in [[RealField(100)('+infinity'), 1], [RealField(100)('NaN'), 1], [PyFraction(int(2), int(3)), CDF(1)]]:
    show(lambda: EllipticCurve(ZZ, a))
