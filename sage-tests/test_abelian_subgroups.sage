# Sage 10.10. Subgroups of abelian groups, and additive abelian groups.
def show(*rows):
    for f in rows:
        try:
            print(f())
        except Exception as e:
            print(type(e).__name__)

A = AbelianGroup([2,4])
a, b = A.gens()
for gens in ([], [A.one()], [b], [a*b], [b^2], [a], [a, a], [a, b], [a, A.one()]):
    H = A.subgroup(gens)
    print(H, H.gens(), H.order(), H.gens_orders(), H.invariants(), H.elementary_divisors(), H.exponent(), H.is_cyclic())
H, K = A.subgroup([b]), A.subgroup([b^2])
print((b in K), (b^2 in K), (a in H), (a*b in H), K <= H, H <= K, H < A, K.is_subgroup(H), H.is_subgroup(A), A.is_subgroup(A))
print(H == A.subgroup([b^3]), H == K, A.subgroup([a,b]) == A, H.gens()[0].parent() is A, H.ambient_group() is A)
print(H.is_isomorphic(AbelianGroup([4])), H.is_isomorphic(AbelianGroup([2,2])))
B = AbelianGroup([4,6])
g, h = B.gens()
print(B.subgroup([g,h^2]), B.subgroup([g^2*h^2]), B.subgroup([g^2*h^2]).gens_orders(), B.subgroup([h]).elementary_divisors())
Z = AbelianGroup([0,4])
u, v = Z.gens()
print(Z.subgroup([u*v^2]), Z.subgroup([u*v^2]).order(), Z.subgroup([u,v]), Z.subgroup([u^2]).gens(), Z.subgroup([v]).order())
print((u in Z.subgroup([u^2,u^3])), (u in Z.subgroup([u^2,v])), Z.subgroup([u,v]).elementary_divisors())
show(lambda: A.subgroup([5]), lambda: A.subgroup([1]), lambda: A.subgroup([g]), lambda: A.subgroup([[1,2]]),
     lambda: Z.subgroups(), lambda: A.quotient(H), lambda: A/H, lambda: A.number_of_subgroups(order=0))
for L in ([2,4], [2,2], [3,3], [2,2,2], [12], [4,3], []):
    print([(S.order(), S.gens_orders()) for S in AbelianGroup(L).subgroups()])
for L in ([2,4], [2,2], [3,3], [2,2,2], [12], []):
    print(AbelianGroup(L).subgroups())
print([AbelianGroup(L).number_of_subgroups() for L in ([], [1], [8], [2,3], [2,2,2], [3,9], [4,4], [4,6], [2,4,8], [6,6], [0,6])])
print([AbelianGroup([4,6]).number_of_subgroups(order=d) for d in (1,2,3,4,5,6,8,12,24)])
print(Z.torsion_subgroup(), AbelianGroup([0,4,6]).torsion_subgroup(), AbelianGroup([0,4,6]).torsion_subgroup(2))
print(AbelianGroup([0,12,18]).torsion_subgroup(3), A.torsion_subgroup(3), AbelianGroup([0]).torsion_subgroup())

for L in ([], [1,1], [2,3], [4,6], [6,4], [2,4], [0,5], [5,0], [1,3], [4,6,10], [0,0]):
    C = AdditiveAbelianGroup(L)
    print(C, C.short_name(), C.gens(), C.ngens(), C.zero(), C.order(), C.invariants(), C.exponent(), C.is_cyclic(), C.is_finite())
    print(AdditiveAbelianGroup(L, remember_generators=False))
for L in ([], [6], [2,3], [3,2], [5,3], [4,6], [6,4], [4,2], [2,4], [9,6], [2,2]):
    print(AdditiveAbelianGroup(L).list(), AdditiveAbelianGroup(L, remember_generators=False).gens())
C = AdditiveAbelianGroup([4,6])
x, y = C.gens()
print(C([5,-2]), C(0), 3*x-y, -x, x*3, x+y, sum(C.gens()), (x+y).order(), x.additive_order(), (2*x).order(), C.zero().order())
print(x == C([5,6]), x == y, hash(x) == hash(C([5,6])), (x in C), ([1,2] in C), x[0], x.parent() == C, C.zero().is_zero())
print(C == AdditiveAbelianGroup([4,6]), C == AdditiveAbelianGroup([6,4]), AdditiveAbelianGroup([0,5])([7,7]), AdditiveAbelianGroup([0,5])([1,0]).order())
print(C.submodule([2*x]), C.submodule([2*x,3*y]), C.submodule([2*x,3*y]).order(), C.submodule([x+y]))
show(lambda: AdditiveAbelianGroup([2,-3]), lambda: C([1]), lambda: C(1), lambda: C.gen(2), lambda: x*y, lambda: 1/x,
     lambda: AdditiveAbelianGroup([0]).list(), lambda: AdditiveAbelianGroup([2,3], names="ab"), lambda: C.elementary_divisors())

B = AbelianGroup([4,6], names='ab')
a, b = B.gens()
for gens in ([b], [a], [a*b], [a,b], [b,a], [b,b], [b^2], [a*b,b], []):
    print(B.subgroup(gens).gens_dict())
H = B.subgroup([b])
print(H.gen(), H.gen(-1), H.gen(2/2-1))
show(lambda: H.gen(1.0), lambda: H.gen(0.5), lambda: H.gen(1), lambda: C.gen(1.0), lambda: C.gen(0.5), lambda: C.gen(5.0), lambda: C.gen(2/2))
print(C(0) == 0, 0 == C(0), 4*x == 0, 0 == 4*x, x == 0, x == 1, x != 0, C(0) != 0, C(0) == False, (C(0) in [0]), (0 in C), (1 in C))
print(C(0) == 0.0, C(0) == QQ(0), C(0) == GF(3)(0), C(0) == None, C(0) == (0,0), AdditiveAbelianGroup([])([]) == 0)
print(x+0, 0+x, x-0, 0-x, x == vector([1,0]), x == vector([5,0]), x == vector([1,0,0]), x+vector([1,0]), x-vector([1,0]), C(vector([5,1])))
show(lambda: x+1, lambda: x-1, lambda: 1-x, lambda: x+0.0, lambda: x+[1,0], lambda: x*0.5, lambda: x*2.0, lambda: x*(4/2), lambda: C("12"))
E, G, F = AdditiveAbelianGroup([2,3]), AdditiveAbelianGroup([6,4]), AdditiveAbelianGroup([5])
e, g = E.gen(0), G.gen(0)
print(x == e, 3*x == e, 2*x == E.zero(), x+e, (x+e).parent(), (e+x).parent(), x == g, x+g, C(e), C(G([5,3])), C(0) == F(0), (e in C), (F.gen(0) in C))
print(C == AdditiveAbelianGroup([4,6], remember_generators=False), x == AdditiveAbelianGroup([0,0])([1,0]))
show(lambda: C(F.gen(0)), lambda: x+F.gen(0))

w = vector([1,0])
print(w == x, vector([5,0]) == x, vector([1,1]) == x, w != x, vector([1,0,0]) == x, (w in [x]), (x in [w]))
print(w+x, (w+x).parent(), w-x, vector([0,1])-x, x-w)
print([vector(R, [1,0]) == x for R in (QQ, GF(5), RR)], [x == vector(R, [1,0]) for R in (QQ, GF(5), RR)], vector([0,0]) == 0*x)
show(lambda: vector(QQ,[1,0])+x, lambda: vector(GF(5),[1,0])+x, lambda: vector([1,0,0])+x, lambda: x+vector(QQ,[1,0]), lambda: w*x)
show(lambda: x*w, lambda: identity_matrix(2)*x, lambda: x*identity_matrix(2), lambda: w/x)

# Coordinates on smith_form_gens(), and representatives kept as given.
print([x[0], x[1], y[0], y[1], x[-1]], list(x), list(y), tuple(x), x[0:2], (9 in x), C.smith_form_gens())
show(lambda: x[2], lambda: x[1.0], lambda: len(x))
for L in ([2,3,4], [4,6,10], [6,10,15], [4,2], [3,6,1], [15,6,12,5], [30,6,30,4,6], [0,4,6], [4,0,6], [0,2,4,0], [1,1], [7], [0]):
    P = AdditiveAbelianGroup(L)
    print(L, P.smith_form_gens(), [g.lift() for g in P.smith_form_gens()], [list(g) for g in P.gens()])
t = E([3,4])
print(t, t.lift(), C(t), C(t).lift(), (5*x).lift(), (x-y).lift(), (3*C([5,7])).lift(), C([5,7]) == C([1,1]), hash(C([5,7])) == hash(C([1,1])))
print(C.submodule([E([2,3])]).order(), C.submodule([E([2,3])]), C.submodule([2*E([2,3])]).order())
S = C.submodule(C.gens())
print(S == C, C == S, S <= C, C <= S, S < C, C.submodule([2*x]) == C, C == C.submodule([2*x]), C.submodule([2*x]) < C, C >= C.submodule([]))
K = AdditiveAbelianGroup([4,4])
print(x+K.zero(), y+K.zero(), K.zero()+x, (x+K.zero()).lift(), (x+K.zero()).parent(), (x+K.zero()).parent().gens(), C(x+K.zero()), x+K.zero() == x)
P = (x+K.zero()).parent()
print(P.invariants(), P.list(), P([1,1]), P == AdditiveAbelianGroup([4,2]), P.submodule([x]), P.submodule([x]).gens())
print(x < y, y < x, x <= x, sorted(C.list()[:7]), x < E.gen(0), x >= vector([1,0]), w <= x, 0 < x)
show(lambda: x < 1, lambda: C.gen(), lambda: C.gen(-1), lambda: +x)
H = C.submodule([2*x]); J = C.submodule([2*x, 3*y]); h, j = J.gens()
print(H.gens(), H.gen(0), H.ngens(), H.list(), J.gens(), J.list(), H <= J, J <= H, J.submodule([2*x]) == H, C.submodule([]).gens(), C.submodule([]))
print(h.parent() is J, h.lift(), h == 2*x, h+x, (h+x).parent() == C, H(2*x), J([2,3]), list(j), (x in J), ([2,0] in J), h+C.submodule([y]).gen(0), h+w)
show(lambda: H(x), lambda: H.submodule([x]), lambda: H.submodule([[1,0]]), lambda: h+K.gen(0), lambda: H.gen(1), lambda: C.submodule([F.gen(0)]))
print(C[0], C[1:3], C[-1], AdditiveAbelianGroup([1]).submodule([]), AdditiveAbelianGroup([0]).submodule([]), AdditiveAbelianGroup([0]).submodule([[2]]).gens())
show(lambda: C[24], lambda: C({1:2,3:4}))
