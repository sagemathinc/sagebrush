# Vectors over ZZ, QQ, RR, SR, GF(5) and rings of polynomials and fractions, two at a time: the ring where the two
# meet, distinct variables of one name, conversions, division, order, vectors without entries.
Z = ZZ['t']; R = QQ['t']; t = R.gen(); T = GF(5)['t']; w = T.gen(); F = GF(5); P = QQ['u,v']; S = SR['s']; W = R['w']
RINGS = [('ZZ', ZZ, 3), ('QQ', QQ, 1/2), ('RR', RR, 3), ('SR', SR, x), ('F5', F, 3), ('Zt', Z, Z.gen()), ('Qt', R, t), ('Frac', Frac(R), 1/Frac(R)(t)),
         ('F5t', T, w), ('Qtw', W, W.gen()), ('Quv', P, P.gen(0)), ('SRs', S, S.gen())]
def short(A):
    A = str(A)
    for long, new in (("Univariate Polynomial Ring in ", "U"), ("Multivariate Polynomial Ring in ", "M"), ("Fraction Field of ", "Frac "), (" over ", "/"),
                      ("Rational Field", "QQ"), ("Integer Ring", "ZZ"), ("Symbolic Ring", "SR"), ("Real Field with 53 bits of precision", "RR"), ("Finite Field of size 5", "F5")):
        A = A.replace(long, new)
    return A
def text(f):
    try:
        r = f()
    except (TypeError, ArithmeticError, ValueError) as e:
        return type(e).__name__
    return str(r) if isinstance(r, bool) else "%s in %s" % (r, short(r.base_ring() if hasattr(r, 'dot_product') else r.parent()))
def show(*fs):
    print(*[text(f) for f in fs], sep=' | ')

# every two rings
for a, A, g in RINGS:
    for b, B, h in RINGS:
        p, q = vector(A, [g, 2]), vector(B, [h, 2]); c, d = vector(A, [1, 2]), vector(B, [1, 2])
        print(a, b, end=': ')
        show(lambda: p + q, lambda: c - q, lambda: p*q, lambda: p == q, lambda: c == d, lambda: p.pairwise_product(q), lambda: p*B(h))

# a variable of SR and the generator of a ring over SR with its name
X = SR['x'].gen(); Y = SR['x,y'].gen(0)
for G in (X, Y):
    print(vector([x, G]) == vector([x, x]), (matrix([[x, G]])*vector([1, -1])) == 0, vector([G, x]) == vector([G, G]), vector([x, G]) == vector([x, G]))
show(lambda: vector([x, X])*vector([1, -1]), lambda: vector([x, X]) + vector([X, x]))
show(lambda: vector(R, [t, 1]) + vector(S, [1, 2]), lambda: vector(P, P.gens()) + vector(SR['u,v'], [1, 2]))
show(lambda: vector(P, P.gens()) + vector(QQ['u']['v'], [1, 2]), lambda: vector(QQ['u,v'], [1, 2]) + vector(ZZ['v,z'], [1, 2]))

# a vector over a vector, and scalars mod 5
A = vector(R, [1, 2]); B = vector(F, [1, 2]); C = vector(T, [1, 2])
show(lambda: C/B, lambda: vector(T, [w, 2])/B, lambda: A/B, lambda: A/C, lambda: vector(T, [w, 2*w])/C, lambda: vector(QQ, [2, 4])/vector(QQ, [1, 2]), lambda: B/vector([1, 2]))
show(lambda: A + B, lambda: A*B, lambda: A.pairwise_product(B), lambda: matrix(F, [[1, 2]])*vector(R, [1, 1]), lambda: B.dot_product(A))
show(lambda: vector(R, [t, 1])*F(2), lambda: A*F(2), lambda: F(2)*A, lambda: vector(QQ, [1, 2])*F(3), lambda: vector(RR, [1, 2])*F(2))
show(lambda: vector(T, [w])/2, lambda: vector(T, [w])/T(2), lambda: vector(T, [w])/F(2), lambda: vector(Z, [2, 4])/2, lambda: vector(Z, [2, 4])/Z(2), lambda: vector(R, [2, 4])/R(2))
show(lambda: vector(P, [2, 4])/P(2), lambda: vector(S, [S.gen(), 2])/S(2), lambda: vector(RR, [1, 2])/Z(2), lambda: vector(Frac(Z), [1, 2])/2)

# conversions
show(lambda: vector(F, C), lambda: vector(QQ, C), lambda: vector(RR, A), lambda: C.change_ring(F), lambda: A.change_ring(RR), lambda: A.change_ring(ZZ))
show(lambda: vector(R, [t, 2]).change_ring(QQ), lambda: vector(SR, [1/x]).change_ring(Frac(QQ['x'])), lambda: vector(Frac(QQ['x']), [1/x]))
show(lambda: vector(SR, [1/x]).apply_map(Frac(QQ['x'])), lambda: vector(SR, [SR(0.5)]).change_ring(QQ), lambda: vector(QQ, [SR(0.5)]))
show(lambda: vector([1, 2]).apply_map(lambda z: z*t), lambda: vector(R, [1, 2]).apply_map(lambda z: QQ(z)), lambda: B.apply_map(lambda z: w), lambda: A.apply_map(lambda z: x))
# (into a ring over SR a polynomial over other numbers is a constant; between rings over SR, and from them, variables go by name, or by
# position where the names differ: the entry, its successor, whether it is the target's first variable)
for G, K in ((R, SR['t']), (R, SR['x,y']), (P, SR['u,v']), (P, SR['x,y']), (W, SR['t']), (W, SR['w']), (SR['t'], R), (SR['x'], SR['x,y']), (SR['x,y'], SR['x']),
             (SR['x,y'], SR['t']), (SR['x,y'], P), (SR['u,v'], QQ['v,u']), (SR['x'], T), (SR['x'], QQ['x,y']), (P, QQ['v,u']), (P, Frac(SR['x,y'])),
             (Frac(SR['u,v']), Frac(P)), (Frac(SR['u,v']), P), (Frac(SR['x,y']), P), (Frac(P), SR['u,v']), (Frac(R), T), (Frac(R), SR['t'])):
    g = G(G.gens()[0])
    print(short(G), '->', short(K), end=': ')
    try:
        v = vector(K, [g, g + 1])
        print(v, v[0] == K(K.gens()[0]))
    except (TypeError, ValueError) as e:
        print(type(e).__name__)

# values of the variables
show(lambda: C(t=2), lambda: C.subs(t=2), lambda: vector(T, [w, 2])(t=2), lambda: vector(T, [w, 2]).subs(t=2), lambda: vector(P, P.gens())(u=1, v=2), lambda: vector(Frac(R), [1/t, 1])(t=RR(2)))

# order
print(min(A), max(A), sorted(A), max(vector(R, [t, 5, t^2 - 1])), sorted(vector(T, [w, 3, 2*w])), min(vector(Frac(R), [1/t, t])))
print(t < t + 1, -t^2 > t, t >= t, R(3) < 5, w < w + 1, P.gen(0) > P.gen(1), Frac(R)(1/t) < 1)

# no entries
for E in (T, F, Z, S, Frac(R)):
    e, f = vector(E, []), vector(SR, [])
    show(lambda: e + f, lambda: e*f, lambda: e == f, lambda: f + e, lambda: e.pairwise_product(f), lambda: e.apply_map(lambda z: z), lambda: e.apply_map(lambda z: z, SR))
show(lambda: vector(SR, []).n(), lambda: vector(ZZ, []), lambda: vector(R, []) + vector(F, [1]))
print(vector(R, []).outer_product(A).dimensions(), A.outer_product(vector(R, [])).dimensions())

# the constructor
show(lambda: vector(SR, {1/2: x, 0: 3}), lambda: vector(QQ, 2, {5: 1}), lambda: vector(SR, 2, 0), lambda: (SR^2)({0: x}), lambda: zero_vector([1, 2]), lambda: zero_vector(QQ, 2))
print(list(vector(SR, {2: x, -1: 1})), list(vector(SR, {0: x, 2: 1})))
