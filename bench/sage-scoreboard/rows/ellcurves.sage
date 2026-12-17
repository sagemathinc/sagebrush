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
E.lift_x(3)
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
#@ construct ec-from-coeffs-qq
EllipticCurve([QQ(1)/2, 3])
#@ construct ec-label-cremona-big
EllipticCurve('389a1')
#@ construct ec-from-j-zero
EllipticCurve(j=0)
#@ construct ec-from-j-rational
EllipticCurve(j=QQ(1)/3)
#@ construct ec-over-zmod-prime
EllipticCurve(Zmod(7), [1, 1])
#@ invariants ec-conductor-389
EllipticCurve('389a1').conductor()
#@ invariants ec-is-minimal
EllipticCurve([0, 0, 0, -16*27, 64*27*3]).is_minimal()
#@ invariants ec-has-cm
(EllipticCurve(j=0).has_cm(), EllipticCurve('11a1').has_cm())
#@ invariants ec-weierstrass-model-c4c6
E = EllipticCurve([1, 2, 3, 4, 5])
(E.c4(), E.c6(), E.discriminant() == (E.c4()^3 - E.c6()^2)/1728)
#@ invariants ec-local-data-all
[(p, EllipticCurve('37a1').local_data(p).kodaira_symbol()) for p in [37]]
#@ invariants ec-tamagawa-product
EllipticCurve('11a1').tamagawa_product()
#@ invariants ec-real-components
(EllipticCurve([-1, 0]).real_components(), EllipticCurve([1, 1]).real_components())
#@ points ec-point-projective
E = EllipticCurve([0, 0, 1, -1, 0])
tuple(E(0, 0))
#@ points ec-point-is-zero
E = EllipticCurve([0, 0, 1, -1, 0])
(E(0).is_zero(), E(0, 0).is_zero())
#@ points ec-point-scalar-neg
E = EllipticCurve([0, 0, 1, -1, 0])
(-3)*E(0, 0)
#@ points ec-point-eq
E = EllipticCurve([0, 0, 1, -1, 0])
(E(0, 0) == E(0, 0), E(0, 0) == E(0, -1))
#@ points ec-point-from-list
E = EllipticCurve([0, 0, 1, -1, 0])
E([1, 0])
#@ points ec-point-rational-coords
E = EllipticCurve([0, 0, 1, -1, 0])
(4*E(0, 0)).xy()
#@ points ec-lift-x-all
E = EllipticCurve([0, 0, 1, -1, 0])
E.lift_x(1, all=True)
#@ rational ec-torsion-order
[EllipticCurve(lbl).torsion_order() for lbl in ['11a1', '14a1', '15a1', '37a1']]
#@ rational ec-rank-zero
EllipticCurve('11a1').rank()
#@ rational ec-rank-two
EllipticCurve('389a1').rank()
#@ rational ec-root-number
(EllipticCurve('11a1').root_number(), EllipticCurve('37a1').root_number())
#@ rational ec-aplist
EllipticCurve('11a1').aplist(30)
#@ rational ec-isogeny-class-37
len(EllipticCurve('37b1').isogeny_class())
#@ rational ec-quadratic-twist
EllipticCurve('11a1').quadratic_twist(-1)
#@ rational ec-reduction-good
EllipticCurve('11a1').has_good_reduction(3)
#@ rational ec-points-search
sorted(P.xy() for P in EllipticCurve([0, 0, 1, -1, 0]).integral_points())
#@ finite-field ec-ff-cardinality-big
EllipticCurve(GF(next_prime(10^6)), [1, 1]).cardinality()
#@ finite-field ec-ff-j
EllipticCurve(GF(101), [2, 3]).j_invariant()
#@ finite-field ec-ff-gens-orders
G = EllipticCurve(GF(101), [2, 3]).abelian_group()
G.invariants()
#@ finite-field ec-ff-point-add
E = EllipticCurve(GF(13), [1, 1])
P = E(0, 1)
(P + P, 3*P, P.order())
#@ finite-field ec-ff-point-order-exact
E = EllipticCurve(GF(101), [2, 3])
(E.order(), E.lift_x(GF(101)(3)).order())
#@ finite-field ec-ff-random-element-order
E = EllipticCurve(GF(101), [2, 3])
all(E.order() % E.random_element().order() == 0 for _ in range(32))
#@ finite-field ec-ff-is-ordinary
EllipticCurve(GF(13), [1, 1]).is_ordinary()
#@ real ec-rr-real-period
EllipticCurve('37a1').period_lattice().real_period()
#@ maps ec-division-polynomial-2
EllipticCurve([1, 1]).division_polynomial(2)
#@ maps ec-isogeny-degree
E = EllipticCurve(GF(11), [1, 0])
E.isogeny(E(0, 0)).degree()
#@ maps ec-two-torsion-poly
EllipticCurve([-1, 0]).two_division_polynomial()
#@ number-field ecnf-repr
K.<i> = QuadraticField(-1)
EllipticCurve(K, [0, 0, 0, i, 1])
#@ number-field ecnf-invariants
K.<i> = QuadraticField(-1)
E = EllipticCurve(K, [0, 0, 0, i, 1])
(E.discriminant(), E.j_invariant())
#@ number-field ecnf-conductor
K.<i> = QuadraticField(-1)
EllipticCurve(K, [0, 0, 0, i, 1]).conductor()
#@ number-field ecnf-conductor-norm
K.<a> = QuadraticField(5)
EllipticCurve(K, [1, a, 0, 2, 3]).conductor().norm()
#@ number-field ecnf-local-data-kodaira
K.<i> = QuadraticField(-1)
E = EllipticCurve(K, [0, 0, 0, i, 1])
[(P.norm(), E.local_data(P).kodaira_symbol()) for P in sorted(E.discriminant().support(), key=lambda P: P.norm())]
#@ number-field ecnf-tamagawa
K.<i> = QuadraticField(-1)
E = EllipticCurve(K, [0, 0, 0, i, 1])
[E.local_data(P).tamagawa_number() for P in sorted(E.discriminant().support(), key=lambda P: P.norm())]
#@ number-field ecnf-bad-reduction-type
K.<a> = QuadraticField(5)
E = EllipticCurve(K, [1, a, 0, 2, 3])
sorted((P.norm(), E.local_data(P).bad_reduction_type()) for P in E.discriminant().support())
#@ number-field ecnf-base-change-conductor
K.<i> = QuadraticField(-1)
EllipticCurve('11a1').change_ring(K).conductor()
#@ number-field ecnf-base-change-cm
K.<i> = QuadraticField(-1)
E = EllipticCurve(K, [1, 0])
(E.j_invariant(), E.has_cm())
#@ number-field ecnf-point-add
K.<i> = QuadraticField(-1)
E = EllipticCurve(K, [0, 0, 0, -1, 0])
P = E(i, 1 - i)
(P + P, 2*P == P + P)
#@ number-field ecnf-is-global-minimal
K.<a> = QuadraticField(10)
E = EllipticCurve(K, [0, 0, 0, 16*a, 64])
E.is_global_minimal_model()
#@ number-field ecnf-global-minimal-model
K.<a> = QuadraticField(5)
E = EllipticCurve(K, [0, 0, 0, 16*81, 64*729])
E.global_minimal_model()
#@ number-field ecnf-has-global-minimal
K.<a> = QuadraticField(-5)
E = EllipticCurve(K, [0, 0, 0, a, 2])
E.has_global_minimal_model()
#@ number-field ecnf-torsion-order
K.<i> = QuadraticField(-1)
EllipticCurve(K, [0, 0, 0, -1, 0]).torsion_order()
#@ number-field ecnf-torsion-structure
K.<a> = QuadraticField(-3)
EllipticCurve('19a1').change_ring(K).torsion_subgroup().invariants()
#@ number-field ecnf-torsion-cubic
K.<b> = NumberField(x^3 - 2)
EllipticCurve(K, [0, 1]).torsion_order()
#@ number-field ecnf-reduction
K.<i> = QuadraticField(-1)
E = EllipticCurve(K, [0, 0, 0, i, 1])
P = K.prime_above(3)
E.reduction(P)
#@ number-field ecnf-good-reduction
K.<i> = QuadraticField(-1)
E = EllipticCurve(K, [0, 0, 0, i, 1])
[E.has_good_reduction(K.prime_above(p)) for p in [3, 5, 7, 13]]
#@ number-field ecnf-wild-two
K.<b> = NumberField(x^3 - 2)
d = EllipticCurve(K, [b, 1]).local_data(K.prime_above(2))
(d.kodaira_symbol(), d.conductor_valuation(), d.tamagawa_number())
#@ number-field ecnf-wild-three
K.<b> = NumberField(x^3 - 2)
d = EllipticCurve(K, [3*b, 3]).local_data(K.prime_above(3))
(d.kodaira_symbol(), d.conductor_valuation(), d.tamagawa_number())
