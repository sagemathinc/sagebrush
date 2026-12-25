# The value of a polynomial lies in the common parent of its coefficients and
# the point; without one Sage raises TypeError ((x/2 + 1)(GF(7)(3)) was 6).
def show(f):
    try:
        v = f()
        return "%s | %s" % (v, v.parent())
    except Exception as e:
        return type(e).__name__
def message(f):
    try:
        print(f())
    except Exception as e:
        print(type(e).__name__, e)
K.<s> = QuadraticField(2)
F49.<a> = GF(49)
bases = [ZZ, QQ, GF(7), F49, GF(5), Zmod(6), K]
values = [3, 0, 1/2, QQ(3), GF(7)(3), F49(3), a, GF(5)(3), Zmod(6)(5), Zmod(14)(3), s, QuadraticField(3, 't').gen(),
          QQ['x'].gen() + 1/2, ZZ['x'].gen() + 3, GF(7)['x'].gen() + 3, GF(7)['t'].gen() + 3, Zmod(6)['x'].gen() + 3, K['x'].gen() + s,
          matrix(GF(7), 2, 2, [1, 2, 3, 4])]
for B in bases:
    R = B['x']; x = R.gen()
    fs = [x^2 + 3*x + 5, x, R(3), R(0)] + ([x/2 + 1/3] if B in (QQ, K) else [])
    for v in values:
        print(B, "at", " ".join(str(v).split()), "in", v.parent())
        for f in fs:
            if hasattr(v, 'nrows') and (f == 0 or B is F49):
                # (a zero matrix in Sage; GF(49)[x] at a matrix over GF(7) fails there)
                continue
            print("   ", show(lambda: f(v)).replace("\n", " "), ";", show(lambda: f(x=v) if f == 3 else f.subs(x=v)).replace("\n", " "))
for B in bases:
    R = B['x', 'y']; x, y = R.gens()
    fs = [x^2 + 3*y + 5, x, R(3), R(0)] + ([x/2 + y/3] if B in (QQ, K) else [])
    for v in values[:17]:
        print(B, "at", v, "in", v.parent())
        for f in fs:
            print("   ", show(lambda: f(v, v)), ";", show(lambda: f(v, 1)), ";", show(lambda: f.subs(y=1)), ";", show(lambda: f(1, 1)))
        if 'Polynomial' not in str(v.parent()):
            print("    subs", show(lambda: fs[0].subs(x=v)), ";", show(lambda: fs[2].subs(x=v)), ";", show(lambda: fs[3].subs(x=v)))
message(lambda: QQ['x']([1, 1/2])(GF(7)(3)))
message(lambda: QQ['x', 'y'].gen()(GF(7)(3), 1))
message(lambda: QQ['x', 'y'].gen().subs(x=GF(7)(3)))
message(lambda: ZZ['x', 'y'].gen()(GF(7)(3), 1/2))
message(lambda: ZZ['x', 'y'].gen()(GF(7)(3), GF(49, 'a').gen()).parent())
message(lambda: (QQ['x'].gen()^2 + 1/2)(ZZ['x'].quotient(ZZ['x'].gen()^3 + 2, 'w').gen()))
# (a fraction, and an element of a quotient ring whose generator has a variable's name)
R = RR['x', 'y']; x, y = R.gens(); p = x*y + 1.5
u = QQ['x'].fraction_field().gen(); v = RR['x'].fraction_field().gen()
for f in (lambda: p(u, u), lambda: p(1/v, 1), lambda: (3 - x).subs(x=1), lambda: R(2).subs(x=1)):
    r = f(); print(r, "in", r.parent())
P = QQ['x', 'y']; x, y = P.gens(); S = QQ['x']; q = S.quotient(S.gen()^2 + 1, 'x').gen()
print((3 - x).subs(x=q), "in", (3 - x).subs(x=q).parent(), ";", (x^2*y + x + 1).subs(x=q, y=q), P.has_coerce_map_from(q.parent()))
# base rings with variables of their own
for A in (ZZ['t'], QQ['s', 't'], ZZ['t'].fraction_field(), QQ['t'].fraction_field(), RR['t'], GF(5)['t'], ZZ['t']['s']):
    P = A['x', 'y']; x, y = P.gens(); t = A.gen(); p = x + y + 1
    print(A)
    for f in (lambda: t*x, lambda: (x + t)*(t + 1) - t^2 - t, lambda: p + ZZ['t'].gen()*y, lambda: p*ZZ['t'].one(),
              lambda: p(y, 1), lambda: p(t, 1), lambda: p(t, t), lambda: p.subs(x=1), lambda: p.subs(x=t) - t, lambda: p.subs(x=y), lambda: P(2).subs(x=t),
              lambda: p*ZZ['t']['x'].gen(), lambda: ZZ['t']['x'].gen()*p, lambda: p + QQ['z'].gen(), lambda: p == t):
        try:
            r = f(); r = "%s in %s" % (r, parent(r))
        except Exception as e:
            r = type(e).__name__
        print("   ", r)
# (a polynomial beside an element of a quotient ring: both orders in the quotient ring, or no common parent)
x, y = QQ['x,y'].gens(); S = QQ['x']; w = S.quotient(S.gen()^2 + 1, 'w').gen()
print(x*w, w*x, x*w == w*x, x + w, w + x, x - w, x == w, w == x)
for f in (lambda: GF(7)['x,y'].gen(0) + w, lambda: w + GF(7)['x,y'].gen(0)):
    try:
        print(f())
    except TypeError:
        print("TypeError")
# (a fraction is in a polynomial ring only if its coefficients are)
K = QuadraticField(2, 's'); s = K.gen(); X, Y = K['x,y'].fraction_field().gens(); U = QQ['x,y'].fraction_field().gen(0)
print(s*X in ZZ['x,y,z'], (-2*s + 2)*X*Y in QQ['x,y'], s^2*X in ZZ['x,y,z'], X/2 in ZZ['x,y'], U/2 in QQ['x,y'], U/2 in ZZ['x,y,z'], 1/U in QQ['x,y'])
for f in (lambda: ZZ['x,y,z'](s*X), lambda: ZZ['x,y,z'](U/2), lambda: QQ['x,y'](X/2), lambda: ZZ['x,y,z'](s^2*X), lambda: ZZ['u,v'](U)):
    try:
        print(f(), "in", f().parent())
    except TypeError:
        print("TypeError")
# (a comparison never raises; division by a number or by t over a base ring with variables of its own)
a = K.gen(); t = ZZ['t'].gen(); u = QQ['t'].gen()
P = ZZ['t']['x,y']; x, y = P.gens(); Q = QQ['t']['x,y']; p = Q.gen(0)/2 + u*Q.gen(1)
print(x == a, p == a, p == CC(0, 1), p == RR(0.5), p == 1/u, K['x,y'].gen(0) == y, x*t + y == a, P(0) == a, p == GF(7)(3), p == u, p == p)
for f in (lambda: p, lambda: x*a + y, lambda: p + a, lambda: p + 1, lambda: p*p, lambda: x/2 + y, lambda: x/t, lambda: p/u*u, lambda: (4*x + 2)/2, lambda: p(1/u, 1), lambda: x(1, 1/2), lambda: 1/x):
    print(f(), "in", f().parent())
