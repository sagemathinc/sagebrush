# The variable a multivariate polynomial's methods use when none is given,
# in rings of 1, 2 and 3 variables: resultant takes the ring's first one,
# whether or not the polynomials contain it.
def emit(label, call):
    try:
        r = call()
        print(label, r, "|", r.parent())
    except Exception as e:
        print(label, type(e).__name__, str(e))

for base in [QQ, ZZ, GF(7), GF(49, 'a')]:
    for names in [['x'], ['x', 'y'], ['y', 'x'], ['x', 'y', 'z']]:
        R = PolynomialRing(base, len(names), names)
        g = R.gens()
        a, b, m = g[0], g[-1], g[len(g) // 2]
        L = [a^2 + b, a + 1, b^2 + 3, b + 2, m^3 + m*b + 1, R(3), R(1), R(0)]
        for f in L:
            for h in L:
                r = f.resultant(h)
                assert r == f.resultant(h, a)
                print(f, "&", h, ":", r)
        for f in [a^2 + b + 1, b^2 + 3*a, a^2 + a + 1, a*b, R(3), R(0)]:
            for v in [0, 1, a, b, str(b), 't']:
                emit(("homogenize", f, v), lambda: f.homogenize(v))
            emit(("homogenize", f), lambda: f.homogenize())
R.<x,y> = QQ[]
for v in [2, -1, 1/2, None]:
    emit(("homogenize", v), lambda: (x^2 + y).homogenize(v))
emit("lex", lambda: PolynomialRing(QQ, 'x,y', order='lex')('x^2 + y').resultant(PolynomialRing(QQ, 'x,y', order='lex')('x + 1')))
S.<u,v> = QQ[]
for f in [S(3), S(0), u^2 + 1, v]:
    emit("univariate", lambda: f.univariate_polynomial())
