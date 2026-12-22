# Models and coefficient fields, compared with Sage 10.10.
for j0 in [0,1728,1,3,-1,8000,-3375,1/3,4/3,-2/5,17/13]:
    C = EllipticCurve(j=j0)
    print(C.ainvs(), C.j_invariant(), C.has_cm())
for a in [[1/2,3], [1/2,-1/3,0,1,1], [0,0,1/8,-1/16,0], [-1/16,0]]:
    C = EllipticCurve(QQ, a)
    print(C)
    print(C.a_invariants(), C.b_invariants(), C.c_invariants(), C.discriminant(), C.j_invariant())
    print(C.minimal_model(), C.is_minimal(), C.conductor())
    print(parent(C.a4()), parent(C.b2()), parent(C.c4()), parent(C.discriminant()))
    print(C.short_weierstrass_model().ainvs(), C.is_isomorphic(C.minimal_model()))
C = EllipticCurve([1/2,1])
P = C(0,1)
print(P, P+P, -P, 3*P, C.lift_x(0,all=True))
print(EllipticCurve([-1/16,0]).torsion_points())
for v in [[1,1],[-1,1],[1,2,3,4,5]]:
    C = EllipticCurve(RR,v)
    print(C, C.discriminant())
    print(C.lift_x(RR(1)), 2*C.lift_x(RR(1)))
for q,v in [(4,[0,0,1,0,0]),(9,[1,1]),(25,[1,1]),(49,[2,3]),(125,[1,1])]:
    F = GF(q,'b')
    C = EllipticCurve(F,v)
    print(C, C.order(), C.trace_of_frobenius(), C.j_invariant())
F.<b> = GF(25)
C = EllipticCurve(F,[b,1])
print(C, C.order(), C.discriminant(), C.j_invariant())
print(EllipticCurve(j=1/3,minimal_twist=False))
for j0 in [-36,9,27,54000,16581375]:
    print(EllipticCurve(j=j0).ainvs())
C = EllipticCurve([0,0,1/8,-1/16,0])
print(C.cremona_label(), C.isogeny_class(), C.change_ring(GF(7)))
try:
    C.integral_points()
except Exception as err:
    print(type(err).__name__)
for v in [[1,1],[1,2,3,4,5]]:
    C = EllipticCurve(RR,v)
    print(C.short_weierstrass_model(), C.change_weierstrass_model(2,1,3,4))
    print(C.period_lattice().basis(), C.c_invariants())
