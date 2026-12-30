# Elliptic curves over number fields: the equation, points, the group law, reduction.
x = polygen(QQ, 'x')
K.<i> = QuadraticField(-1); L.<b> = NumberField(x^3 - 2); M.<z> = CyclotomicField(8)
E = EllipticCurve(K, [0, 0, 0, i, 1])
print(E, E.discriminant(), E.j_invariant(), sep="\n")
print(E.b_invariants(), E.c_invariants(), E.base_ring() is K)
print(EllipticCurve([i, 1]) == E, EllipticCurve([b, 0, 1, 1/2, 3]).a_invariants())
print(EllipticCurve(j=K(1728)).j_invariant(), EllipticCurve(j=b).j_invariant())
print(EllipticCurve('11a1').change_ring(L).discriminant(), E.change_ring(M).a4()^2)

# the group law: associative, and with the addition of the points' reductions
F = EllipticCurve(K, [-1, 0]); P = F(i, 1 - i); Q = F(-1, 0)
print(P + P, 2*P == P + P, (P + Q) + P == P + (Q + P), P - P == F(0), 0*P, -3*P == P)
print(P.order(), Q.order(), (P + Q).order(), sum([P, Q, P]) == 2*P + Q)
G = EllipticCurve(L, [0, 0, 1, -1, 0]); R = G(0, 0)
print(R.order(), 7*R + 5*R == 12*R, 5*R)
k = L.prime_above(101).residue_field()
print(all((n*R).change_ring(k) == n*R.change_ring(k) for n in range(1, 12)))
print(len(F.lift_x(i, all=True)), F.lift_x(2, all=True), F.is_x_coord(i), [i, 1 - i] in F, [i, 1] in F)

# other equations of a curve
H = G.change_weierstrass_model(1 + b, b, 1, 2)
print(H.j_invariant() == G.j_invariant(), H.is_isomorphic(G), H.discriminant()*(1 + b)^12 == G.discriminant())
print(F.is_isomorphic(EllipticCurve(K, [-16, 0])), F.is_isomorphic(EllipticCurve(K, [2, 0])))
print([EllipticCurve(K, c).has_cm() for c in ([1, 0], [0, 1], [i, 1], [1, 1])])

# reduction
print(E.reduction(K.prime_above(3)), E.reduction(K.prime_above(3)).order())
def refused(f):
    try: print(f())
    except (ArithmeticError, TypeError, ValueError, AttributeError) as e: print(type(e).__name__)
refused(lambda: EllipticCurve(K, [0, 0]))
refused(lambda: F(1, i))
refused(lambda: F.lift_x(2))
import pickle
print(pickle.loads(pickle.dumps(E)) == E, pickle.loads(pickle.dumps(P)) == P, hash(E) == hash(EllipticCurve(K, [i, 1])), len({P, 5*P}))
