# Computed generators, their monic bases and the user's original generators.
def show(label, fn):
    try:
        print(label, fn())
    except Exception as e:
        print(label, type(e).__name__, str(e))

for K in (QQ, GF(7)):
    R = PolynomialRing(K, 'u,v')
    u, v = R.gens()
    f = -6*u + 4
    A = R.ideal(f)
    B = R.ideal(v)
    show("original", lambda: (A.gens(), A.groebner_basis()))
    show("eliminate", lambda: R.ideal(v-u, 3*v-2).elimination_ideal(v).gens())
    show("radical", lambda: R.ideal(f^2, v^2).radical().gens())
    show("principal", lambda: R.ideal(f^2).radical().gens())
    show("intersection", lambda: A.intersection(B).gens())
    show("quotient", lambda: R.ideal(v*f).quotient(B).gens())
    show("saturation", lambda: R.ideal(v^2*f).saturation(B))
    show("stable", lambda: A.saturation(v))
    Z = R.ideal([])
    show("zero", lambda: (Z, Z.gens(), Z.groebner_basis()))
    show("eliminate zero", lambda: R.ideal(u*v-3).elimination_ideal(u))
    show("zero results", lambda: [J.gens() for J in (Z.radical(), Z.intersection(A), A.intersection(Z), Z.quotient(B), Z.saturation(A)[0], Z*A)])
    show("zero divisor", lambda: (A.quotient(Z).gens(), Z.saturation(Z)))
    show("several divisors", lambda: R.ideal(u^2,v^2).saturation(R.ideal(u,v)))
    show("explicit zeros", lambda: R.ideal(0, 0).gens())
    L = PolynomialRing(K, 'r,s,t', order='lex')
    r, s, t = L.gens()
    D = L.ideal(2*r-3*s^2-1)
    show("lex eliminate", lambda: D.elimination_ideal(t).gens())
    show("lex intersection", lambda: D.intersection(L.ideal(t)).gens())
    show("lex radical", lambda: (D + L.ideal(s^3, t)).radical().gens())
    show("lex quotient", lambda: D.quotient(L.ideal(t)).gens())
    show("lex saturation", lambda: D.saturation(t)[0].gens())
    a, b = r-2*s, r+s^2
    p = r^2 + t
    show("ordered", lambda: (p.reduce([a,b]), p.reduce([b,a])))
    show("three ties", lambda: r.reduce([r+1, r+2, r+3]))
    show("short", lambda: (r.reduce([r+s+t,r+2]), r.reduce([r+2,r+s+t])))
    show("tail", lambda: (r^2 + s).reduce([s+1, s+t+1]))
    show("distinct", lambda: (r*s).reduce([r*s+1, r+t]))
    show("basis", lambda: (p.reduce(L.ideal(a,b)), p.reduce(L.ideal(a,b).groebner_basis())))

R = QQ['u,v']
u, v = R.gens()
F = (3*u+1)*(v-2)
show("factor", lambda: R.ideal(F*u).quotient(R.ideal(u)).gen(0).factor())
show("principal products", lambda: ((F*R).dimension(), (R*F).gens(), (R(0)*R).gens()))
show("tuples", lambda: (((u, v+1)*R).gens(), (R*(v, u-1)).gens()))
w = QQ['w,v,u'].gen(1)
show("derivative", lambda: F.derivative(w))
show("foreign", lambda: F.derivative(w).resultant(F, w))
show("resultant", lambda: F.resultant(u, w))
show("same ring", lambda: F.derivative(v).resultant(F, v))
show("symbolic", lambda: (SR(F), SR(u), SR(R(3)).parent()))
show("symbolic roots", lambda: list(SR(u^2-9).solve(SR(u))))
show("nonreal", lambda: list(SR(u^4+2*u^2+2).solve(SR(u))))
show("biquadratic", lambda: list(SR(81*u^4-54*u^2+2).solve(SR(u))))
show("complex", lambda: CDF['v'](3*v^2+2).list())
show("other variable", lambda: CDF['u'](v^2+3))
show("mixed", lambda: CDF['v'](u+v))
show("substitution", lambda: CDF['u'](F(v=CDF(3))).list())
show("zero ring product", lambda: ((0*R).gens(), (R*0).gens()))
show("real powers", lambda: CDF['u']((u*v+v^2)(v=CDF(-3))).list())
show("complex roots", lambda: CDF['u'](u^2-4).roots(multiplicities=False)[0].parent())
for K in (QQbar, AA):
    S = K['r,s,t']
    r, s, t = S.gens()
    show("algebraic", lambda: (S, S.gens()))
    J = S.ideal(r-2, s+1, t)
    show("algebraic basis", lambda: J.groebner_basis())
    show("algebraic point", lambda: J.variety()[0][r])
    show("algebraic coefficient", lambda: S.ideal(r-K(2).sqrt(), s, t).groebner_basis()[0](K(2).sqrt(), 0, 0) == 0)

# Active variables determine the coefficient field and the polynomial parent.
R = QQ['u,v']
u, v = R.gens()
show("absent", lambda: ((2^53+1)*v)(u=CDF(1))(1,1)-2^53)
show("absent parent", lambda: v.subs(u=CDF(3)).parent())
show("present", lambda: (u*v+1)(u=CDF(3)))
T = QQ['a,b']
def mixed(w):
    g = (u+v).subs(u=CDF(1), v=w)
    return g, g.parent()
show("mixed parent", lambda: mixed(T.gen()))
show("univariate parent", lambda: mixed(QQ['w'].gen()))
show("mixed product", lambda: (u*v).subs(u=CDF(2), v=T.gen(1)))
import contextlib, io
def point_count():
    S = CDF['a,b']
    a, b = S.gens()
    # Ignore the reference's diagnostic about the choice of solver.
    with contextlib.redirect_stdout(io.StringIO()):
        pts = S.ideal(a^2-2, b-a).variety()
    return len(pts), sorted([p[a].real() > 0 for p in pts]), all(p[b].parent() == CDF for p in pts)
show("double points", point_count)

for K in (ZZ, AA, QQbar):
    a = PolynomialRing(K, 'a,b').gen()
    show("base order", lambda: ((a^2).reduce([a+1, a^2]), a.reduce([a+1, a+2])))
show("nonmonic", lambda: (u^2).reduce([u+1, 2*u+1]))
show("denominators", lambda: [(u^k).reduce([2*u+1, 3*u+1]) for k in [1,2,3,4]])
show("content", lambda: (u^2).reduce([u+1, 2*u+4]))
show("tail priority", lambda: (v^3+u^2).reduce([u+1, 2*u+1]))
show("sequence", lambda: u.reduce(R.ideal(u+1,u+2).gens()))
show("foreign saturation", lambda: R.ideal(u).saturation(T.gen()))
show("foreign ideal", lambda: R.ideal(u).saturation(T.ideal(T.gen())))
def error_type(fn):
    try:
        return fn()
    except Exception as e:
        return type(e).__name__
for w in (QQ['u'].gen(), SR.var('u')):
    show("foreign variable", lambda: (error_type(lambda: (u^2+v).resultant(u+1,w)), error_type(lambda: (u^2+v).derivative(w))))
show("leading variable", lambda: ((u^2+v).resultant(u+1,u+v), (u^2+v).derivative(v^2+u)))
J, Z = R.ideal(u,v), R.ideal(0)
show("zero products", lambda: ((J*Z).gens(), (Z*J).gens(), (R.ideal(0,u)*R.ideal(v,0)).gens()))
show("ring products", lambda: ((QQ['u'].gen()*R).gens(), (GF(5)['u,v'].gen()*R).gens()))
show("prime scalar", lambda: (GF(5)(2)*GF(5)['u,v']).gens())
for K in (QQ, AA, QQbar):
    S = K['a,b']
    a,b = S.gens()
    show("unit points", lambda: S.ideal(1).variety())
    show("point order", lambda: [p[a] for p in S.ideal(a^2-1,b).variety()])
    if K != QQ:
        show("symbolic coefficient", lambda: SR(K(2).sqrt()*a))
        show("symbolic square", lambda: bool(SR(K(2).sqrt()*a)^2 == 2*SR.var('a')^2))
C = CDF['u']
show("no roots", lambda: C(R(0)).roots())
show("double roots", lambda: [m for z,m in C((u-1)^2).roots()])
show("zero roots", lambda: [m for z,m in C(u^2*(u-1)^2).roots()])
show("distinct doubles", lambda: len(C((u-1)^2).roots(multiplicities=False)))
show("lift residues", lambda: ((GF(7)['v'].gen()+4)*R).gens())
show("radical generators", lambda: R.ideal(u-v^2,v^3-1).radical().gens())
