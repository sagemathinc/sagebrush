# vector(R, entries) with symbolic entries is over R, or refused; it is never over SR.
def shown(f):
    try:
        r = f()
        return "%s over %s" % (r, r.base_ring())
    except (TypeError, ValueError, NotImplementedError):
        return "refused"

x = SR.var('x'); s = SR.var('s')
for R in (QQ['x'], ZZ['x'], GF(5)['x'], QuadraticField(2,'c')['x'], RR['x'], QQ['x,y'], SR['X']):
    for e in ([x,1], [x+1,x], [x,x], [SR(3),1], [(x+1)^2,2]):
        print("symbols", shown(lambda: vector(R, e)))
for R in (QQ['x'], ZZ['x'], GF(5)['x'], QuadraticField(2,'c')['x'], QQ['x,y']):
    for e in ([s,1], [pi,1], [sin(x),1], [1/x,1], [x*s,1], [x^s,1]):
        print("symbols", shown(lambda: vector(R, e)))
print("symbols", shown(lambda: vector(ZZ['x'], [x/2,1])), shown(lambda: vector(QQ['x'], [x/2,1])))
print("symbols", [parent(R(x^2+1)) is R for R in (QQ['x'], ZZ['x'], GF(5)['x'])], QQ['x'](x^2/3+1), ZZ['x']((x+1)^3))
F = Frac(QQ['x'])
print("symbols", shown(lambda: vector(F, [x,1])), shown(lambda: vector(F, {1: x+1})), parent(1/F.gen() + SR(2)))

# The ring of a vector of power series.
for S in (PowerSeriesRing(QQ,'t'), PowerSeriesRing(ZZ,'t'), LaurentSeriesRing(QQ,'t'), PowerSeriesRing(GF(5),'t')):
    t = S.gen()
    for e in ([t,1], [1,t], [t,t+t^2], [t+O(t^3),1]) + (([t,1/2],) if S.characteristic() == 0 else ()):
        v = vector(e)
        print("series", shown(lambda: v), shown(lambda: 2*v), shown(lambda: v+v), shown(lambda: -v), shown(lambda: t*v), shown(lambda: v/2) if S.characteristic() == 0 else '', v*v, parent(v*v), shown(lambda: matrix([e]).row(0)), v.parent() == v.parent(), v.parent() == (v+v).parent(), v.parent(), [parent(a) is S for a in v])

# Entries by position, and as many as the slice has.
print("positions", vector({0:1/2,3:2}), vector(ZZ,{1:7}), vector({}).base_ring(), vector([1,2],sparse=True), vector(QQ,[1,2],sparse=False))
v = vector([1,2,3])
for e in ([5], [5,6,7]):
    try:
        v[0:2] = e
        print("slice", v)
    except (IndexError, ValueError):
        print("slice", "refused", v)
v[0:2] = [5,6]; print("slice", v)

# A power series beside a vector: the entries are no coefficients.
def result(f):
    try:
        r = f()
        return "%s in %s" % (r, parent(r))
    except (TypeError, ZeroDivisionError):
        return "refused"

K = QuadraticField(2,'c')
for S in (PowerSeriesRing(QQ,'t'), PowerSeriesRing(ZZ,'t'), LaurentSeriesRing(QQ,'t'), PowerSeriesRing(GF(5),'t')):
    t = S.gen()
    for a in (t, 1+t+O(t^4), S(1)):
        for v in (vector([1]), vector([1,2]), vector([t,1])) + ((vector(GF(5),[1,2]),) if S.base_ring() is not QQ else (vector(QQ,[1,1/2]), vector(K,[1,2]), vector(K,[K.gen(),2]))):
            print("beside", result(lambda: a*v), result(lambda: v*a), result(lambda: a/v), result(lambda: a+v), result(lambda: v+a), result(lambda: a-v), result(lambda: v-a), a == v, v == a, a != v)
    if S.base_ring() is QQ:
        print("beside", result(lambda: t*vector(GF(5),[1,2])))

# A degree with a dict or a list of entries, for every ring, and with sparse too.
z = GF(4,'z').gen()
for R in (ZZ, QQ, GF(2), GF(5), z.parent(), Zmod(6), K, RR, QQ['x'], Frac(QQ['x']), SR, PowerSeriesRing(QQ,'t'), GF(5)['x'], QQbar):
    for a in ((5,{2:1}), (3,{0:1,1:0}), (3,{}), (3,[1,2,3])):
        v, w = vector(R,*a), vector(R,*a,sparse=True)
        print("degree", v, w, v == w, v.base_ring() == R, w.base_ring() == R)
    for a in ((2,{2:1}), (2,[1,2,3]), (4,[1,2,3]), (-1,{})):
        for kw in ({}, {'sparse':True}):
            try:
                print("degree", vector(R,*a,**kw))
            except (TypeError, ValueError, IndexError, KeyError):
                print("degree refused")
print("degree", vector({1:K.gen()},sparse=True))
for a in ((5,{2:1}), (3,[1,2,3])):
    try:
        print("degree", vector(*a))
    except TypeError:
        print("degree refused")

# An exact 0 stays one in a product with a series, and an entry assigned later is converted.
for S in (PowerSeriesRing(QQ,'t'), PowerSeriesRing(ZZ,'t'), LaurentSeriesRing(QQ,'t'), PowerSeriesRing(GF(5),'t')):
    t = S.gen()
    for a in (t+O(t^3), 1+t+O(t^2), O(t^2), t, S(0)):
        for u in (vector([1,0]), vector([0,t^4]), vector([0,2])) + ((vector(QQ,[1/2,0]), vector(K,[K.gen(),0])) if S.base_ring() is QQ else (vector(GF(5),[1,0]),)):
            p, q = a*u, u*a
            print("exact", p, q, p+vector([0,t^4]), (p[1]+t^4).is_zero(), (q[1]+t^4).is_zero(), p == q)
    for v in (t*vector([1,2]), vector([1,2])*t, vector([t,1]), 2*vector([t,1]), vector([t,1])+vector([1,t])) + ((t*vector(GF(5),[1,2]),) if S.base_ring() is not QQ else ()):
        for x in (5, t^2+O(t^4), 0):
            v[1] = x
            print("assigned entry", v, v[1] == 0, v+v, 3*v, parent(v[1]) == v.base_ring())
        v[0:2] = [10,t]
        print("assigned entry", v, v+v, [parent(e) == v.base_ring() for e in v])
