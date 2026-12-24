# Multivariate polynomials beside symbolic expressions.
var('x y z')
def show(n, g):
    try: v = g(); print(n, str(v).replace(chr(10),";"), '|', str(parent(v))[:60])
    except Exception as e: print(n, type(e).__name__, '')
s5 = QuadraticField(5); c3 = NumberField(polygen(QQ)^3 - 2, 'c')
for B in (ZZ, QQ, GF(7), Zmod(6), s5, c3, QQbar, RR, RDF, CC):
    R = B['a,b']; a, b = R.gens(); r = B.gen() if hasattr(B, 'gen') and B is not ZZ and B is not QQ and B is not CC and B is not RR and B is not RDF else B(3); print(R)
    for n, p in (('a', a), ('r*a+b', r*a + b), ('2', R(2)), ('r', R(r)), ('a^2*b-1', a^2*b - 1)):
        for m, g in (('SR', lambda: SR(p)), ('p*y', lambda: p*y), ('y*p', lambda: y*p), ('p+y', lambda: p + y), ('y-p', lambda: y - p), ('y/p', lambda: y/p), ('p/y', lambda: p/y), ('p==y', lambda: bool(p == y)), ('y==p', lambda: bool(y == p)), ('p==SR(p)', lambda: bool(p == SR(p))), ('y^p', lambda: y^p), ('p^y', lambda: p^y),
             ('V', lambda: vector([y, p])), ('V*', lambda: vector([y, 1])*p), ('M', lambda: matrix([[y, p]])), ('sin', lambda: sin(p)), ('sum', lambda: sum([p, y])), ('subs', lambda: p.subs(a=y)), ('call', lambda: p(y, 1)), ('in SR', lambda: p in SR)): show(n + ' ' + m, g)
P.<t> = s5[]; s = s5.gen(); q = 1/(t - s)
for g in (lambda: vector([y, 1])/q, lambda: vector([y, t - s]), lambda: vector([y, t - s])[1] - y, lambda: matrix([[y, 1]])/q, lambda: vector([y, s]), lambda: vector([y, s])[1] + y, lambda: vector([y, s])*2, lambda: matrix([[y, s]]), lambda: vector([y, t - s]).subs(t=1)): show('sq', g)
