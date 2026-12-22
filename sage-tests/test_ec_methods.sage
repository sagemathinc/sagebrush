# Distinguish reduced models from changes of variables on the given equation.
for label in ['11a1','37a1','37b1','389a1','14a1','15a1']:
    C = EllipticCurve(label)
    D = C.change_weierstrass_model(2,-1,3,2)
    print(D.ainvs(), D.is_isomorphic(C), C.is_isomorphic(C.quadratic_twist(5)))
    print(C.short_weierstrass_model(), C.short_weierstrass_model(False).ainvs())
    print(C.isogeny_class(), len(C.isogeny_class()), [c.cremona_label() for c in C.isogeny_class()])
    print(C.integral_points())
    print(C.period_lattice().basis(), C.period_lattice().real_period())
    print([(d.kodaira_symbol(), d.conductor_valuation(), d.discriminant_valuation(), d.tamagawa_number(), d.bad_reduction_type()) for d in C.local_data()])
    print(C.has_good_reduction(2), C.has_good_reduction(11))
for a in [[1,1],[0,5],[5,0],[0,25],[25,0],[0,625],[125,0],[0,3125],[-75,875]]:
    d = EllipticCurve(a).local_data(5)
    print(d.prime(),d.kodaira_symbol(),d.has_good_reduction(),d.has_additive_reduction(),d.has_multiplicative_reduction(),d.tamagawa_exponent())
print(EllipticCurve('11a1').local_data(11))
for a in [[1,2,3,4,5],[-1,0],[1/2,3],[0,0,1,-1,0]]:
    C = EllipticCurve(a)
    print(C.change_weierstrass_model(1,2,3,4), C.short_weierstrass_model())
    print(C.two_division_polynomial(), parent(C.division_polynomial(3)))
    print([C.division_polynomial(n) for n in [1,2,3,4,5]])
    print(C(0).division_points(2))
C = EllipticCurve('37a1')
P = C(0,0)
print(P.height(), (2*P).height(), (3*P).height())
print([parent(t) for t in C.period_lattice().basis()])
print([(n*P).division_points(n) for n in [2,3,4,-2]])
print(P.division_points(2), C.integral_points(both_signs=True))
C = EllipticCurve([0,1])
print(sorted(C.torsion_points()), C(0,1).division_points(2))
for p,a in [(5,[1,0]),(11,[1,0]),(13,[1,0]),(17,[1,0]),(101,[2,3])]:
    C = EllipticCurve(GF(p),a)
    G = C.abelian_group()
    print(G, G.invariants(), C.is_ordinary(), C.is_supersingular())
    f = C.isogeny(C(0,0) if a[1]==0 else C(-1,0))
    print(f.degree(), f.codomain())
for p in [5,7,11,13]:
    C = EllipticCurve(GF(p),[0,1])
    f = C.isogeny(C(0,1))
    print(f.degree(), f.codomain())
for l in ['432f2','912j2','618g1','410d2']:
    # Round a higher-precision reference once and compare all 53 bits.
    L = EllipticCurve(l).period_lattice()
    try:
        a,b = L.basis(prec=256)
    except NotImplementedError:
        a,b = L.basis()
    print(RR(a).exact_rational(),RR(b.real()).exact_rational(),RR(b.imag()).exact_rational())
C = EllipticCurve('11a1')
print(C(5,5).height(), parent(C(5,5).height()), C(0).division_points(0))
print(C(0).division_points(5))
C = EllipticCurve(GF(2),[0,0,1,1,1])
print(C.abelian_group(), C.abelian_group().invariants())
for p, v in [(1000000009, [-1, 0]), (998244353, [-25, 0]), (65537, [-1, 0]), (1009, [-4, 0])]:
    print(EllipticCurve(GF(p), v).abelian_group().invariants())
