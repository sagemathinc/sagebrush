# Reference outputs from Sage 10.10.
for p,C in [(5,EllipticCurve([1,1])), (7,EllipticCurve('37a1'))]:
    print(EllipticCurve(GF(p),C.ainvs()).ainvs())
print(EllipticCurve(GF(7),[1/2,3]).ainvs())
print(EllipticCurve(j=GF(7)(2)))
try:
    print(EllipticCurve(ZZ,[1/2,1]).base_ring())
except Exception as err:
    print(type(err).__name__)
for a in [[1,2,3,4,5],[2,5,3,8,4]]:
    print(EllipticCurve(a).is_minimal())
for j0 in [35937/73984,-17565253790871123/62295040,14784166784/243,-19034163/11000,
           68052237089283/5781250,864,-1728,3456,1296,1600,1728/5,192,1944,110592,-36,9,27,54000,16581375,
           0,1728,1/3,4/3,-2/5,17/13,8000,-3375,2304,12,-24/5,-6,256,320,512,1024,
           1152,1440,1536,1800,2048,2400,2500,3072,4096,5000,6912,13824,
           -1440,-1416,-1392,-720,-576,-216,-72,-48,-24,-12,-9,-3,-1,1,2,3,4,5,
           6,7,8,10,11,13,16,18,19,20,24,32,36,48,54,64,72,96,108,144]:
    C = EllipticCurve(j=j0)
    print(j0,C.ainvs(),[C.ap(p) for p in [5,7,11,13]])
print(EllipticCurve([RR(1)/2,3]).base_ring())
print(EllipticCurve([0.5,1]).base_ring())
print(EllipticCurve(j=RR(1728)).base_ring())
for a in [[1,0],[1,1],[0,1],[-1,1],[1,2,3,4,5]]:
    C = EllipticCurve(RR,a)
    for u in [2,3,5,7]:
        D = C.change_weierstrass_model(u,0,0,0)
        print(C.is_isomorphic(D), D.is_isomorphic(C))
print(EllipticCurve([-1/2^800,0]).period_lattice().real_period()/2^200)
for a in [[-1/2^720,0],[-1/2^800,0],[0,0,0,1/3^500,1/5^500],[-7/11^320,1/13^320]]:
    L = EllipticCurve(a).period_lattice()
    try:
        w = RR(L.real_period(prec=256))
    except NotImplementedError:
        w = L.real_period()
    print(w, w.exact_rational())
for a in [[-1e-236,0],[1e-308,1e-308],[-3e400,0]]:
    C = EllipticCurve(RR,a)
    try:
        print(C.period_lattice().real_period())
    except ValueError:
        # The reference may fail to isolate tiny RR roots. Use the exact binary equation.
        print(EllipticCurve([t.exact_rational() for t in C.ainvs()]).period_lattice().real_period())
for k in range(-1200,1201,40):
    print(EllipticCurve([-2^k,0]).period_lattice().real_period()*2^(k//4))
C = EllipticCurve([1,1])
print(C.division_polynomial(-2,two_torsion_multiplicity=0).degree())
print(C.division_polynomial(-2,x=0,two_torsion_multiplicity=0))
print(C.division_polynomial(3,two_torsion_multiplicity=1).degree())
print(EllipticCurve('37a1').division_polynomial(2,two_torsion_multiplicity=1))
print(EllipticCurve([0,0,1,0,0]).division_polynomial(1009,x=0))
for f in [lambda: C.division_polynomial(3,GF(5)(1)),lambda: C.division_polynomial(3,x=GF(5)(1))]:
    try:
        print(f())
    except Exception as err:
        print(type(err).__name__)
for n in [-2,-1,2,3,4,5,6,7]:
    for k in [0,1,2]:
        print(C.division_polynomial(n,two_torsion_multiplicity=k).degree(),
              C.division_polynomial(n,(2,3) if k==1 else 2,two_torsion_multiplicity=k))
F = GF(25,'b')
C = EllipticCurve(F,[1,1])
print(C==EllipticCurve(F,[1,1]),C.count_points(),C.abelian_group().invariants())
print(EllipticCurve('11a1').isogeny_class()==EllipticCurve('11a2').isogeny_class())
C = EllipticCurve('37a1')
print(C.local_data(37)==C.local_data(37), C.period_lattice()==C.period_lattice())
print(len(C.integral_points([C(0,0)])),len(C.integral_points(mw_base=[C(0,0)])))
I = C.local_data(37).prime()
print(I==I,I==ZZ.ideal(37),74 in I,75 in I,C.has_good_reduction(I))
print(C.local_data(I), C.tamagawa_number(I), C.kodaira_symbol(I), C.kodaira_symbol(I)=="I1")
print(C.local_data(C.local_data(2).prime()))
C = EllipticCurve(GF(7),[0,1])
print(C.abelian_group()==C.abelian_group())
P = C(0,1)
f = C.isogeny(P)
print(f(P), f(C(3,0)), f(C(0)))
print(sorted(P.order() for P in C.abelian_group().gens()))
print(len(EllipticCurve(GF(11),[1,0]).abelian_group().gens()))
# Exhaust the generated subgroups. Orders alone cannot detect dependence.
for q,a in [(4,[0,0,1,0,0]),(9,[1,1]),(25,[1,1]),(7,[0,1]),(13,[1,0]),(97,[-1,0]),(101,[2,3])]:
    C = EllipticCurve(GF(q,'b'),a)
    G = C.abelian_group()
    gens = G.gens()
    print(G.invariants(), sorted(P.order() for P in gens))
    if len(gens)==2:
        P,Q = gens
        print(len(set(i*P+j*Q for i in range(P.order()) for j in range(Q.order())))==C.order())
    print(hash(G)==hash(C.abelian_group()))
C = EllipticCurve(GF(13),[4,1,1,3,0])
f = C.isogeny(C(0,0))
print([f(Q) for Q in sorted(C.points())])
print(hash(EllipticCurve('11a1').isogeny_class())==hash(EllipticCurve('11a2').isogeny_class()))
print(hash(C)==hash(EllipticCurve(GF(13),[4,1,1,3,0])))
# An explicit base ring authorizes reduction of rational coefficients.
for R in [GF(11),Zmod(11),GF(121,'b')]:
    print(EllipticCurve(R,[R(1),1/2]).ainvs())
    try:
        print(EllipticCurve([R(1),1/2]).ainvs())
    except Exception as err:
        print(type(err).__name__)

# abelian_group() elements: order, parent, coordinates, matrix rank (Sage 10.10).
G = EllipticCurve(GF(5), [1,1]).abelian_group()
P = G.gens()[0]
M = matrix([P, -P])
print(P.order(), P.parent() == G, list(9*P))
print(M.dimensions(), M.base_ring(), M.rank())
H = EllipticCurve(GF(7),[0,1]).abelian_group()
print(sorted(g.order() for g in H.gens()), len(EllipticCurve(GF(11),[1,0]).abelian_group().gens()))
F = GF(25,'b'); K = EllipticCurve(F,[1,1]).abelian_group()
print(K.invariants(), [g.order() for g in K.gens()])

# abelian_group(): G(coordinates on gens()), element == point both ways, GF(25) and GF(8) groups (Sage 10.10).
def t(f, s):
    try: print(s, '->', repr(f()))
    except Exception as e: print(s, '-> !', type(e).__name__, str(e)[:100])
E = EllipticCurve(GF(5), [1, 0]); G = E.abelian_group()
t(lambda: G.invariants(), "inv")
t(lambda: G([0,0]).is_zero(), "G00 zero")
t(lambda: G([0,0]).order(), "G00 order")
t(lambda: G([1,0]).order(), "G10 order")
t(lambda: G([0,1]).order(), "G01 order")
t(lambda: G([1,1]).order(), "G11 order")
P = G.gens()[0]
t(lambda: P == P.element(), "P==el")
t(lambda: P.element() == P, "el==P")
t(lambda: G.zero() == E(0), "zero==E0")
t(lambda: E(0) == G.zero(), "E0==zero")
t(lambda: G(P.element()) == P, "G(el)==P")
t(lambda: hash(P) == hash(P.element()), "hash eq")
t(lambda: G([3]).order() if len(G.invariants())==1 else 'n/a', "G[3]")
H = EllipticCurve(GF(7),[0,1]).abelian_group()
t(lambda: [H([1,0]).order(), H([0,1]).order(), H([1,1]).order(), H([1,3]).order()], "H coords orders")
F = GF(25,'b'); K = EllipticCurve(F,[1,1]).abelian_group()
t(lambda: list(K.zero()), "K zero")
Q = K.gens()[0]
t(lambda: K(Q.element()) == Q, "K(el)==Q")
t(lambda: list(K(Q.element())) == list(Q), "K coords")
t(lambda: K([0,0]).is_zero(), "K00")
t(lambda: (2*Q).order(), "K 2Q order")
F8 = GF(8,'c'); L = EllipticCurve(F8,[1,0,0,0,1]).abelian_group()
t(lambda: L.invariants(), "L inv")
t(lambda: list(L.zero()), "L zero")
t(lambda: L.gens()[0].order(), "L gen order")
for _F, _a in [(GF(5),[1,0]), (GF(17),[1,0]), (GF(4,'z'),[0,0,1,0,0]), (GF(9,'z'),[GF(9,'z').gen()+1,0]), (GF(9,'z'),[1,0])]:
    _G = EllipticCurve(_F, _a).abelian_group()
    t(lambda: (_G.invariants(), [list(x) for x in _G.gens()]), "equal inv gens coords q=%s" % _F.order())
    t(lambda: all(_G(list(x)) == x for x in _G), "G(list(g))==g q=%s" % _F.order())
    t(lambda: len(list(_G)) == _G.order(), "iter count q=%s" % _F.order())
