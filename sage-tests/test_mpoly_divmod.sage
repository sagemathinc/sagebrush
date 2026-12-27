# divmod of polynomials in several variables with numbers and polynomials over other rings, either way round.
def _r(t, f):
    try: v = f(); v = '%s   %s' % (v, parent(v[0]))
    except (TypeError, AttributeError): v = 'no divmod'
    except Exception as e: v = type(e).__name__
    print(t, ' => ', v)
K = QuadraticField(2, 'a'); a = K.gen(); F = GF(5); G = GF(9, 'g')
rings = [('ZZ', ZZ), ('QQ', QQ), ('K', K), ('RR', RR), ('CC', CC), ('RDF', RDF), ('AA', AA), ('QQbar', QQbar), ('SR', SR), ('F', F), ('G', G)]
nums = [('int 3', int(3)), ('3', 3), ('1/2', 1/2), ('a', a), ('K(2)', K(2)), ('RR(1)', RR(1)), ('CC(1)', CC(1)), ('RDF(1)', RDF(1)), ('AA(2)', AA(2)), ('QQbar(2)', QQbar(2)), ('SR(2)', SR(2)), ('pi', pi), ('F(2)', F(2)), ('g', G.gen())]
for m, R in rings:
    S = R['x,y']; X, Y = S.gens()
    for n, c in nums:
        _r('divmod(%s, X) %s' % (n, m), lambda: divmod(c, X)); _r('divmod(X, %s) %s' % (n, m), lambda: divmod(X, c))
        if m in ('ZZ', 'QQ', 'K', 'RR'): _r('divmod(%s, S(1)) %s' % (n, m), lambda: divmod(c, S(1)))
    for m2, R2 in rings:
        T = R2['x,y']
        _r('divmod(X^2+Y, X) %s %s' % (m, m2), lambda: divmod(X^2+Y, T.gen(0)))
        if m2 != 'SR':
            U = R2['x']; _r('divmod(X^2+Y, u) %s %s' % (m, m2), lambda: divmod(X^2+Y, U.gen())); _r('divmod(u^2, X) %s %s' % (m2, m), lambda: divmod(U.gen()^2, X))
    _r('divmod(X, str) %s' % m, lambda: divmod(X, 'x'))
