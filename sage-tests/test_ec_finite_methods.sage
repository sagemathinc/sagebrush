# Isomorphisms, twists, division polynomials and Frobenius of elliptic curves over finite fields
E = EllipticCurve(GF(37), [-2, 1])
F = EllipticCurve(GF(37), [1, 2, 3, 4, 5])
S = F.short_weierstrass_model()
K = GF(37^2, 'a')
a = K.gen()
print(S, F.short_weierstrass_model(complete_cube=False), E.short_weierstrass_model() == E, sep="\n")
print(F.is_isomorphic(S), E.is_isomorphic(S), E.is_isomorphic(E.quadratic_twist()), E.is_isomorphic(E.quadratic_twist(), field=K), E.is_isomorphic(3))
print([f.tuple() for f in F.isomorphisms(S)], E.isomorphisms(E.quadratic_twist()), E.automorphisms())
for q, v in [(37, [0, 2]), (37, [3, 0]), (37, [1, 2, 3, 4, 5]), (4, [0, 0, 1, 0, 0]), (3, [1, 0]), (9, [1, 0]), (2, [0, 0, 1, 0, 0]), (8, [1, 0, 0, 0, 1])]:
    C = EllipticCurve(GF(q) if is_prime(q) else GF(q, 'b'), v)
    A = C.automorphisms()
    print(q, v, [f.tuple() for f in A], sorted(f.order() for f in A))
    assert all((f*g)(P) == f(g(P)) for f in A[:4] for g in A[:4] for P in C.points()[:4]) and all((~f*f).is_identity() for f in A)
f = F.isomorphism_to(S)
print(all(f(P) + f(Q) == f(P + Q) for P in F.points()[:6] for Q in F.points()[:6]), f.degree(), f(F(0)), -(-f) == f, f == -f)
print(E.quadratic_twist(2), F.quadratic_twist(3), E.quadratic_twist(1/2), EllipticCurve(K, [a, 1]).quadratic_twist(a), sep="\n")
for q, v in [(7, [1, 0]), (11, [0, 1]), (13, [1, 0]), (9, [1, 1, 0, 0, 1]), (3, [2, 1]), (8, [1, 0, 0, 0, 1]), (18446744073709551629, [1, 1])]:
    C = EllipticCurve(GF(q) if is_prime(q) else GF(q, 'b'), v)
    T = C.quadratic_twist()
    print(q, C.order(), T.order(), C.is_isomorphic(T))
print([E.division_polynomial(m) for m in (2, 3, 4)], F.division_polynomial(4, two_torsion_multiplicity=1), EllipticCurve(GF(8, 'b'), [1, 0, 0, 0, 1]).division_polynomial(5), sep="\n")
P = E(0, 1)
n = P.order()
print(n, E.division_polynomial(n, x=P[0]), [E.division_polynomial(k, x=P[0]) for k in range(1, 8)], (5*P).log(P), P.log(5*P), (0*P).log(P))
print(E.is_isogenous(E.quadratic_twist()), E.is_isogenous(E.quadratic_twist(), field=K), E.is_isogenous(E.change_ring(K)), E.is_isogenous(F))
print(E.frobenius(), E.frobenius_order(), EllipticCurve(GF(49, 'c'), [1, 0]).frobenius(), EllipticCurve(K, [a, 1]).frobenius_order(), sep="\n")
print(E.hasse_invariant(), F.hasse_invariant(), EllipticCurve(K, [a, 1]).hasse_invariant(), EllipticCurve(GF(5), [0, 1]).hasse_invariant(), EllipticCurve(GF(8, 'c'), [1, 0, 0, 0, 1]).hasse_invariant())
print(E.plot(), F.change_weierstrass_model(2, 1, 3, 4), [EllipticCurve([-1, 1]).Np(p) for p in (2, 23, 31, 10^9 + 7)])
print(EllipticCurve(GF(8, 'c'), [1, GF(8, 'c').gen(), 0, 0, 1]).points())


def refused(f):
    try:
        print("no error:", f())
    except (ValueError, NotImplementedError, ArithmeticError) as e:
        print(type(e).__name__)


refused(lambda: E.quadratic_twist(0))
refused(lambda: E.quadratic_twist(a))
refused(lambda: E.isomorphism_to(E.quadratic_twist()))
refused(lambda: EllipticCurve(GF(8, 'c'), [1, 0, 0, 0, 1]).short_weierstrass_model())
refused(lambda: EllipticCurve(GF(3), [1, 1, 1, 1, 1]).short_weierstrass_model())
refused(lambda: P.log(E(0)))
refused(lambda: P.log(F(0)))
refused(lambda: E.division_polynomial(0))
refused(lambda: E.is_isogenous(EllipticCurve(GF(41), [1, 2])))
refused(lambda: EllipticCurve(K, [a, 1]).plot())
refused(lambda: EllipticCurve([-1, 1]).Np(4))

# a change of variables over a larger field, maps between fields, a point for x
A = EllipticCurve(GF(5), [1, 1])
L = GF(25, 'a')
b = L.gen()
B = A.change_ring(L)
print(A.change_weierstrass_model(L(1), 0, 0, 0).order(), A.change_weierstrass_model(b, 0, 0, 0).ainvs(), A.change_weierstrass_model(2), A.change_weierstrass_model([b, 1]).base_ring())
print([h.tuple() for h in A.isomorphisms(B)], [h.tuple() for h in B.isomorphisms(A, field=L)], all(h(B(1, 2*b + 4)) in B for h in B.isomorphisms(A, field=L)))
print(A.division_polynomial(2, x=A(0, 1), two_torsion_multiplicity=1), A.division_polynomial(2, x=B(1, 2*b + 4), two_torsion_multiplicity=1), A.division_polynomial(4, x=(0, 1), two_torsion_multiplicity=1))
refused(lambda: B.isomorphisms(A))
refused(lambda: ~A.isomorphism_to(B))
refused(lambda: A.division_polynomial(2, x=A(0), two_torsion_multiplicity=1))
for u in [GF(7)(2), 1/2, 2.0]:
    try:
        print(A.change_weierstrass_model(u))
    except TypeError:
        print("TypeError")
