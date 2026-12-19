# Prime-field coefficients and projective points in the extension.
C = EllipticCurve(GF(7), [1,1])
K = GF(49, 'u')
D = C.change_ring(K)
print(D, D == C.base_extend(K))
P = C(0,1)
print(D(P), D(C(0)), D(P).curve() == D, D(2*P) == 2*D(P))
print(P.change_ring(K) == D(P), C(D(P)) == P, P in D)
print(D(0,2,2) == D(P), D(P).order(), D.count_points(2))
for f in [C.change_ring, C.base_extend]:
    try:
        print(f(GF(25, 'v')))
    except TypeError as err:
        print(type(err).__name__)
    print(f(GF(5)).ainvs())
try:
    print(D(0,0))
except TypeError as err:
    print(type(err).__name__)

# A unique nonzero point, and a binary extension with a cross term.
print(EllipticCurve(GF(5), [2,0]).gens())
C = EllipticCurve(GF(2), [1,0,0,0,1])
D = C.base_extend(GF(16,'t'))
print(D(C(0,1)), D.count_points(2), D.is_on_curve(0,1))

# Ask for the invariant factors first. Test independence as well as orders.
for q,a in [(2,[0,0,1,1,1]), (5,[2,1]), (13,[-1,0]), (17,[2,2]),
            (4,[0,0,1,0,0]), (8,[1,0,0,0,1]), (9,[1,1]), (49,[1,1]),
            (125,[GF(125,'u').gen(),1])]:
    E = EllipticCurve(GF(q,'u'), a)
    inv = E.abelian_group().invariants()
    G = E.gens()
    print(q, E.count_points(), E.count_points(3), inv, len(G), [T.order() for T in G])
    points = {E(0)}
    for T in G:
        points = {Q+i*T for Q in points for i in range(T.order())}
    print(len(points) == E.order(), all(E(T.xy()) == T for T in G))

# Distinct j even within the tolerance, a twist, and a change of model.
C = EllipticCurve(RR,[1,1])
for D in [EllipticCurve(RR,[1,1+2^-47]), EllipticCurve(RR,[1,-1]),
          C.change_weierstrass_model(2,3,-2,1)]:
    print(C.is_isomorphic(D), D.is_isomorphic(C))

# The oracle computes both periods at 900 bits before rounding to RR.
for s in [1,-1]:
    L = EllipticCurve([-3,2+s*2^-300]).period_lattice()
    try:
        w,b = L.basis(prec=900)
    except NotImplementedError:
        w,b = L.basis()
    print(RR(w), RR(w).exact_rational(), RR(b.imag()).exact_rational())

# Two equal-conductor twists. Pin the chosen equation as well as its j.
for E in [EllipticCurve(j=216/17), EllipticCurve([5,50])]:
    print(E.ainvs(), E.conductor(), E.j_invariant())
for n in [0,1,-1,-7,4,19,25]:
    I = ZZ.ideal(n)
    print(n, I.is_prime(), I.is_maximal(), I.is_principal(), I.gens_reduced())


# Group elements over extension fields: G(list), sums of generators, round trips.
for q,a in [(25,[1,1]),(8,[1,0,0,0,1]),(9,[1,1]),(49,[1,1]),(16,[1,0,0,0,1]),(9,[GF(9,'z').gen()+1,0]),(4,[0,0,1,0,0])]:
    E = EllipticCurve(GF(q,'z'), a); G = E.abelian_group()
    n = len(G.invariants())
    v = [1]*n
    g = G(v)
    print(q, G.invariants(), g.order(), g == sum(G.gens()), G(g.element()) == g, all(G(list(x)) == x for x in G) if G.invariants() and len(set(G.invariants()))==1 else '-', [P.order() for P in E.gens()])

# E.point(P, check): the second argument is the check flag, not a coordinate.
for F in [GF(49,'u'), GF(7)]:
    E = EllipticCurve(F,[1,1])
    print(E.point(0,True), E.point([0,1],True), E.point((0,1,1)), E.point([0,1]), E.point(0))
    for a in [([0,2],True)]:
        try: print(E.point(*a))
        except Exception as e: print(type(e).__name__)
