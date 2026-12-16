# Elliptic curves: construction, invariants, points, the group law, over QQ,
# finite fields and RR.  Starter rows; the area's owner extends them.

#@ construct ec-ainvs
E = EllipticCurve([0, 0, 1, -1, 0])
E
#@ construct ec-short-weierstrass
EllipticCurve([-2, 3])
#@ construct ec-from-label
EllipticCurve('11a1')
#@ construct ec-singular
EllipticCurve([0, 0])
#@ construct ec-from-j
EllipticCurve(j=1728).j_invariant()
#@ construct ec-over-gf
EllipticCurve(GF(101), [2, 3])
#@ construct ec-over-rr
EllipticCurve(RR, [1, 1])
#@ construct ec-over-nf
K.<a> = QuadraticField(2)
EllipticCurve(K, [0, a])
#@ invariants ec-discriminant
E = EllipticCurve([0, 0, 1, -1, 0])
(E.discriminant(), E.j_invariant(), E.conductor())
#@ invariants ec-a-invariants
EllipticCurve([1, 2, 3, 4, 5]).a_invariants()
#@ invariants ec-b-c-invariants
E = EllipticCurve([1, 2, 3, 4, 5])
(E.b_invariants(), E.c_invariants())
#@ invariants ec-minimal-model
EllipticCurve([0, 0, 0, -16*27, 64*27*3]).minimal_model()
#@ invariants ec-short-weierstrass-model
EllipticCurve([1, 2, 3, 4, 5]).short_weierstrass_model()
#@ invariants ec-isomorphic
E = EllipticCurve([0, 0, 1, -1, 0])
F = E.short_weierstrass_model()
E.is_isomorphic(F)
#@ invariants ec-bad-primes
prime_factors(EllipticCurve('37a1').discriminant())
#@ invariants ec-local-data
EllipticCurve('11a1').local_data(11).kodaira_symbol()
#@ invariants ec-tamagawa
EllipticCurve('11a1').tamagawa_number(11)
#@ points ec-point
E = EllipticCurve([0, 0, 1, -1, 0])
E(0, 0)
#@ points ec-point-not-on
E = EllipticCurve([0, 0, 1, -1, 0])
E(1, 1)
#@ points ec-point-zero
EllipticCurve([0, 0, 1, -1, 0])(0)
#@ points ec-point-add
E = EllipticCurve([0, 0, 1, -1, 0])
P = E(0, 0)
(P + P, 2*P, 3*P)
#@ points ec-point-neg
E = EllipticCurve([0, 0, 1, -1, 0])
-E(0, 0)
#@ points ec-point-xy
E = EllipticCurve([0, 0, 1, -1, 0])
P = 5*E(0, 0)
(P.xy(), P[0], P[1])
#@ points ec-point-order-torsion
E = EllipticCurve('11a1')
P = E(5, 5)
P.order()
#@ points ec-point-order-infinite
E = EllipticCurve([0, 0, 1, -1, 0])
E(0, 0).order()
#@ points ec-point-height
E = EllipticCurve([0, 0, 1, -1, 0])
E(0, 0).height()
#@ points ec-lift-x
E = EllipticCurve([0, 0, 1, -1, 0])
E.lift_x(1)
#@ points ec-lift-x-fail
E = EllipticCurve([0, 0, 1, -1, 0])
E.lift_x(2)
#@ points ec-division-points
E = EllipticCurve([0, 0, 1, -1, 0])
(2*E(0, 0)).division_points(2)
#@ rational ec-torsion-subgroup
EllipticCurve('11a1').torsion_subgroup()
#@ rational ec-torsion-points
sorted(EllipticCurve([0, 1]).torsion_points())
#@ rational ec-rank
EllipticCurve([0, 0, 1, -1, 0]).rank()
#@ rational ec-gens
EllipticCurve([0, 0, 1, -1, 0]).gens()
#@ rational ec-integral-points
EllipticCurve([0, 0, 1, -1, 0]).integral_points()
#@ rational ec-an
EllipticCurve('11a1').anlist(12)
#@ rational ec-ap
[EllipticCurve('37a1').ap(p) for p in prime_range(20)]
#@ rational ec-analytic-rank
EllipticCurve('37a1').analytic_rank()
#@ rational ec-isogeny-class
len(EllipticCurve('11a1').isogeny_class())
#@ rational ec-cremona-label
EllipticCurve([0, -1, 1, -10, -20]).cremona_label()
#@ finite-field ec-ff-order
EllipticCurve(GF(101), [2, 3]).order()
#@ finite-field ec-ff-points
len(EllipticCurve(GF(13), [1, 1]).points())
#@ finite-field ec-ff-abelian-group
EllipticCurve(GF(101), [2, 3]).abelian_group()
#@ finite-field ec-ff-frobenius-trace
EllipticCurve(GF(101), [2, 3]).trace_of_frobenius()
#@ finite-field ec-ff-point-order
E = EllipticCurve(GF(101), [2, 3])
E.lift_x(GF(101)(1)).order()
#@ finite-field ec-ff-extension
EllipticCurve(GF(5^2, 'a'), [1, 1]).order()
#@ finite-field ec-ff-reduction
EllipticCurve('11a1').change_ring(GF(7)).order()
#@ finite-field ec-ff-is-supersingular
EllipticCurve(GF(11), [1, 0]).is_supersingular()
#@ real ec-rr-period
EllipticCurve('11a1').period_lattice().basis()
#@ real ec-rr-points
E = EllipticCurve(RR, [1, 1])
E.lift_x(RR(1))
#@ real ec-rr-add
E = EllipticCurve(RR, [-1, 1])
P = E.lift_x(RR(1))
2*P
#@ maps ec-isogeny
E = EllipticCurve(GF(11), [1, 0])
phi = E.isogeny(E(0, 0))
phi.codomain()
#@ maps ec-division-polynomial
EllipticCurve([0, 0, 1, -1, 0]).division_polynomial(3)
#@ maps ec-change-weierstrass
E = EllipticCurve([1, 2, 3, 4, 5])
E.change_weierstrass_model(1, 2, 3, 4)
