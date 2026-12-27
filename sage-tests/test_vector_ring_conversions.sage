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

# the ring named is the ring of every entry, with a degree or without, dense or by position
F2 = GF(2)['x,y']
def same(v, w):
    try:
        return v == w
    except NotImplementedError:
        return 'refused'
for R in [F2, F2.fraction_field(), GF(4, 'b')['x,y'], GF(5)['x,y'], QQ['x,y'], SR['x,y'], QQ['t']['X,Y'], LaurentSeriesRing(GF(2), 't'), GF(2)['x'].quotient(GF(2)['x'].gen()^2 + 1), RIF]:
    for v in [vector(R, 2, [1, 0]), vector(R, [1, 0]), vector(R, 2, {0: 1}), vector(R, {1: 1}), vector(R, 2, {0: 1}, sparse=True), vector(R, [1, 1], sparse=True)]:
        print("named", v, v.base_ring() == R, v + v, (v + v).base_ring() == R, 3*v, v[0].parent() == R, (v + v)[0] == 0)
    v = vector(R, [1, 0]); v[1] = 3
    print("named", v, v + v, same(v, vector([1, 3])), same(vector([1, 3]), v), same(v, vector([1, 0])), same(vector([R(1), 0]), vector(R, [1, 0])), vector([R(1), 0]).base_ring() == R)
v = vector(ZZ['x,y'], [1, 0]); print("named", v.base_ring(), v + v, same(v, vector([1, 0])))
try:
    print("named", vector(ZZ['x,y'], [1/2, 0]))
except TypeError:
    print("named TypeError")
print("named", same(vector(RIF, [1, 0]), vector([1/2, 0])), same(vector(LaurentSeriesRing(QQ, 't'), [1/2, 0]), vector([1/2, 0])))

# beside QQ and GF(q): equal where the rings meet, unequal where they don't; a number assigned among Laurent series
def same(v, w):
    try:
        return v == w
    except (NotImplementedError, ArithmeticError):
        return 'refused'
def assigned(v, i, x):
    try:
        v[i] = x; return v
    except (TypeError, ValueError, ArithmeticError):
        return 'refused'
P = QQ['x']; Q5 = GF(5)['x']
for R in [P.quotient(P.gen()^2 - 1), P.quotient(P.gen()^2 + 1), Q5.quotient(Q5.gen()^2 - 1), LaurentSeriesRing(ZZ, 't'), LaurentSeriesRing(QQ, 't'), LaurentSeriesRing(GF(2), 't'), LaurentSeriesRing(GF(5), 't')]:
    v = vector(R, [1, 0])
    print("meet", [same(v, vector(QQ, [c, 0])) for c in (1, 2, 1/2)], [same(vector(QQ, [c, 0]), v) for c in (1, 2, 1/2)])
for p in (5, 7):
    R = LaurentSeriesRing(GF(p), 't'); v = vector(R, [1, 0]); print("number", assigned(v, 1, 1/2), v + v, v[1].parent() == R)
    print("number", assigned(v, slice(0, 2), [2/3, R.gen()]), 3*v, same(v, vector(GF(p), [1, 0])), same(vector(R, [1, 0]), vector(GF(p), [1, 0])))
for x in (1/5, 1/10):
    print("number", assigned(vector(LaurentSeriesRing(GF(5), 't'), [1, 0]), 1, x))
# Residues of polynomials and Laurent series beside polynomials: one meets the other where Sage has it, in both orders.
def meet():
    P = QQ['x']; Z = ZZ['x']; G = GF(5)['x']; M = QQ['X,Y']; x, z, g = P.gen(), Z.gen(), G.gen(); X, Y = M.gens()
    L = lambda B: LaurentSeriesRing(B, 't')
    pairs = [(P.quotient(x^2 - 1), S) for S in (P, Z, G, QQ['y'], P.fraction_field(), QQ['X,Y'], SR['x'], PowerSeriesRing(GF(5), 't'), PowerSeriesRing(QQ, 't'))]
    pairs += [(G.quotient(g^2 - 2), S) for S in (G, Z, P, GF(5)['t'], PowerSeriesRing(GF(5), 't'))]
    pairs += [(Z.quotient(z^2 + 1), S) for S in (Z, P, G, GF(7)['x'], GF(5)['t'])]
    pairs += [(M.quotient(X^2 - Y), S) for S in (QQ['X'], QQ['Y'], M, QQ['x'], GF(5)['X'], RDF['x'])]
    pairs += [(L(QQ), S) for S in (QQ['t'], ZZ['t'], QQ['t'].fraction_field(), QQ['x'], GF(5)['t'], QQ['t,u'], RDF['x'], SR['x'])]
    pairs += [(L(GF(5)), S) for S in (GF(5)['t'], ZZ['t'], QQ['t'], GF(5)['x'])]
    pairs += [(L(ZZ), S) for S in (ZZ['t'], QQ['t'], GF(5)['t'], GF(7)['x'], QQ['t'].fraction_field())]
    pairs += [(RIF, S) for S in (GF(5)['x'], RDF['x'], PowerSeriesRing(GF(5), 't'))]
    def t(f):
        try: return str(f()).replace('bar', '')
        except TypeError: return 'TypeError'
        except (NotImplementedError, ArithmeticError): return 'refused'
    for i, (R, S) in enumerate(pairs):
        for a, b in ((R, S), (S, R)):
            gens = [] if RIF in (R, S) else [(a.gen(), b.gen())]
            print('residues', i, *[(t(lambda: vector(a, [p, 1]) == vector(b, [q, 1])), t(lambda: vector(a, [p, 1]) + vector(b, [q, 1]))) for p, q in [(1, 1), (0, 1)] + gens])
    h = 1/2
    for R, S in [(Z.quotient(z^2 + 1), P), (L(ZZ), QQ['t']), (L(ZZ), ZZ['t'].fraction_field())]:
        v, w = vector(R, [1, R.gen()]), vector(S, [h, S.gen()]); print('residues half', t(lambda: v + w), t(lambda: w - v), t(lambda: v == w), t(lambda: w == vector(R, [1, 1])), t(lambda: vector(S, [1, S.gen()]) == v))
    S = PowerSeriesRing(GF(5), 'x'); v = vector(G.quotient(g^2 - 2), [1, 0]); w = vector(S, [1, 0]); print('residues series', v == w, w == v, t(lambda: v + w), t(lambda: w + v))
meet()
