# Operands with no common parent are refused, not converted: a vector is not
# read as coefficients, a variable is not renamed, a residue is not lifted.
# References from Sage 10.9.
x = SR.var('x')
def show(label, f):
    try:
        v = f()
        print(label, "=>", v, "::", v.parent() if hasattr(v, "base_ring") and v is not True and v is not False else "")
    except TypeError:
        print(label, "=> TypeError")

K.<a> = NumberField(x^2 - 2)
A = K['t'].gen()
v = vector([1, 2])
show("A*v", lambda: str(list(A*v)[1].parent()))
show("v*A", lambda: str(list(v*A)[1].parent()))
show("A+v", lambda: A + v)
show("v+A", lambda: v + A)

s = QQ[['s']].gen()
w = ZZ[['w']].gen()
l = LaurentSeriesRing(QQ, 'l').gen()
vr = vector(RR, [1, 2])
show("s+vr", lambda: s + vr)
show("vr+l", lambda: vr + l)
show("s==w", lambda: s == w)
show("l==s", lambda: l == s)

for B in (ZZ, QQ, GF(5)):
    t = B['t'].gen()
    f = (t^2 + 1)/(t - 1)
    print(f.parent())
    for C in (ZZ, QQ, GF(5), GF(7), RR):
        u = C['u'].gen()
        show("f*u over %s" % C, lambda: f*u)
        show("u+f over %s" % C, lambda: u + f)
        show("f-1 over %s[u]" % C, lambda: f - u.parent()(1))
        show("f==u over %s" % C, lambda: bool(f == u))
    show("f*s", lambda: f*s)
    show("w+f", lambda: w + f)
    show("f/l", lambda: f/l)
f = (QQ['t'].gen()^2 + 1)/(QQ['t'].gen() - 1)
show("f5*t over QQ", lambda: GF(5)['t'].gen()/(GF(5)['t'].gen() + 1)*QQ['t'].gen())
show("f*t in QQ[[t]]", lambda: str(f*QQ[['t']].gen()))
show("t+f in QQ((t))", lambda: str(LaurentSeriesRing(QQ, 't').gen() + f))
for g in (GF(7)(3), Zmod(6)(4), GF(9, 'c').gen()):
    for M in (matrix(ZZ, 2, [1, 2, 3, 4]), matrix(QQ, 2, [1, 2, 3, 4]), matrix(RR, 2, [1, 2, 3, 4]), matrix(RDF, 2, [1, 2, 3, 4]), vr, vector(RDF, [1, 2])):
        show("g*M %s" % M.base_ring(), lambda: g*M)
        show("M*g %s" % M.base_ring(), lambda: M*g)
        show("M+g %s" % M.base_ring(), lambda: M + g)
        show("g-M %s" % M.base_ring(), lambda: g - M)

# a fraction times a vector is a vector (its entries were read as coefficients),
# and GF(5)(x) takes no scalar of another characteristic
for f in (1/GF(5)['x'].gen(), 1/ZZ['x'].gen(), 1/QQ['x'].gen(), 1/K['x'].gen()):
    for v in (vector(GF(5), [1, 7]), vector(QQ, [1, 2]), vector(ZZ, [1, 2]), vector(GF(7), [1, 2]), vector(Zmod(6), [1, 2]), vector(K, [1, a])):
        for n, op in (("f*v", lambda: f*v), ("v*f", lambda: v*f), ("v/f", lambda: v/f), ("f/v", lambda: f/v), ("f+v", lambda: f + v), ("v-f", lambda: v - f)):
            try:
                print(n, f, v, "=>", op())
            except TypeError:
                print(n, f, v, "=> TypeError")
f = 1/GF(5)['x'].gen()
for c in (2, 1/7, GF(5)(2), GF(7)(2), GF(3)(2), GF(25, 'd')(2), Zmod(6)(2), Zmod(10)(2), QQbar(2), RR(2), RDF(2), float(2), SR(2), Qp(5)(2), a):
    for n, op in (("f*c", lambda: f*c), ("c+f", lambda: c + f), ("f/c", lambda: f/c), ("f==c", lambda: f == c)):
        try:
            print(n, type(c).__name__ if type(c) is float else c.parent(), "=>", op())
        except TypeError:
            print(n, type(c).__name__ if type(c) is float else c.parent(), "=> TypeError")
for f in (1/ZZ['x'].gen(), 1/QQ['x'].gen()):
    for c in (Zmod(6)(1), Zmod(6)['x'].gen()):
        for n, op in (("f*c", lambda: f*c), ("c+f", lambda: c + f), ("f/c", lambda: f/c), ("f==c", lambda: f == c)):
            try:
                print(n, c.parent(), "=>", op())
            except TypeError:
                print(n, c.parent(), "=> TypeError")
