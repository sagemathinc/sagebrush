# Which polynomials equal a power series, or an element of a quotient ring: variables are matched
# by name and in order, never by position (values from Sage 10.10)
def s_(f):
    try:
        return str(f())
    except Exception as e:
        return type(e).__name__

print("# series and polynomials in several variables: both orders, and !=")
K = QuadraticField(2, 'a')
for F in (QQ, ZZ, GF(7)):
    for var in ('x', 'y'):
        t = PowerSeriesRing(F, var).gen()
        for B in (QQ, ZZ, GF(7), K):
            for names in ('x,y', 'y,x', 'y,z', 'u,v', 'x,y,z'):
                g = PolynomialRing(B, names).gens()
                pairs = [(t, g[0]), (t, g[1]), (O(t^2), g[0]^2), (O(t^2), g[0]*0), (t + O(t^2), g[0]), (t + O(t^2), g[0] + g[0]^3),
                         (1 + 2*t, 1 + 2*g[0]), (1 + 2*t, 1 + 2*g[1]), (t, g[0] + g[1])]
                print(F, var, B, names, ["%d%d%d" % (a == b, b == a, a != b) for a, b in pairs])

print("# quotients and polynomials: names equal, partly equal, different, over the same and a larger field")
def table(R, fields, rings):
    q = R.quotient([R.gen(0)^2]).gens()
    names = [str(n) for n in R.gens()]
    for B in fields:
        for V in rings:
            T = PolynomialRing(B, V.split(',')) if ',' in V else PolynomialRing(B, V)
            print(B, V, [[int(a == u) + 2*int(u == a) for u in T.gens()] for a in q], q[0]*0 == T(0), q[0]^0 == T(1),
                  [u in q for u in T.gens()], q[0] == T.gen(0) + T.gen(0)^2*T.gens()[-1])
table(QQ['x,y'], (QQ, ZZ, K, GF(5)), ('x,y', 'y,x', 'y,z', 'x,z', 'z,x', 'u,v', 'x,y,z', 'x', 'y', 'u', 'xbar,ybar'))
table(QQ['x,y,z'], (QQ, K), ('x,y,z', 'z,y,x', 'x,z', 'y,z', 'z,y', 'z,w', 'x,z,w', 'y,w', 'w,z', 'x,y,z,w', 'w,x,y,z'))
table(GF(2)['x,y'], (GF(2), GF(4, 'c')), ('x,y', 'y,x', 'y,z', 'x,z', 'u,v', 'y'))

print("# sums: the same names over the same and a larger field, or no common ring")
a, b = QQ['x,y'].quotient([QQ['x,y'].gen(0)^2]).gens()
for B in (QQ, K):
    for V in ('x,y', 'y,x', 'x,z', 'u,v'):
        u, v = PolynomialRing(B, V).gens()
        print(B, V, [s_(f) for f in (lambda: a + u, lambda: u + a, lambda: b*v, lambda: v*b, lambda: a - v)])
print("# equal elements of the quotient hash alike")
print(hash(a^2 + b) == hash(b), len({b, a^2 + b}), b in {a^2 + b})
P = QQ['x,y']; a, b = P.quotient([P.gen(0)^2]).gens(); u = K['y,z'].gen(0)
print((a == u, b == u), a == K['u,v'].gen(0), PowerSeriesRing(QQ, 'y').gen() == P.gen(1), PowerSeriesRing(QQ, 'x')(0, 2) == P.gen(0)^2)
