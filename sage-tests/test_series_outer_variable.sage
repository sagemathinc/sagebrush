# A polynomial in two levels whose outer variable no level of the series has: it stays outside, a polynomial in z over
# the series, beside a series over fractions of polynomials
def text(f):
    try:
        r = f()
    except Exception as e:
        return type(e).__name__
    return '%s' % r if r in (True, False) and not hasattr(r, 'parent') or str(r) in ('True', 'False') else '%s | %s' % (r, r.parent())
S = Frac(QQ['y'])[['x']]; f = S.gen(); U = QQ['x']['z']; z = U.gen(); x = U(QQ['x'].gen())
for g in (lambda: f + z, lambda: z + f, lambda: f*z, lambda: z*f, lambda: f - x*z, lambda: f + x, lambda: f + U(1), lambda: 1 + f + z^2, lambda: (f + O(f^3)) + z, lambda: (f - z) == (f - z), lambda: f/z, lambda: vector([f, 1])*vector([z, z])):
    print(text(g))
A = Frac(GF(5)['y'])[['x']]; print(text(lambda: A.gen() + GF(5)['x']['z'].gen()))
for K in (QQ, ZZ, GF(5)):
    for ring in (PowerSeriesRing, LaurentSeriesRing):
        for B in (Frac(K['y']), Frac(K['x']), Frac(K['y'])['u'] if ring is PowerSeriesRing else Frac(K['y'])):
            for v in ('x', 't'):
                S = ring(B, v); t = S.gen(); c = S(B.gen() if B.gen() != 1 else 1)
                for inner in ('x', 'y'):
                    U = K[inner]['z']; z = U.gen(); a = U(K[inner].gen())
                    s = t + c if v == 'x' else 2*t + 1
                    for n, g in (('s+z', lambda: s + z), ('z-s', lambda: z - s), ('s*(z+a)', lambda: s*(z + a)), ('a*s', lambda: a*s), ('s==z', lambda: s == z), ('a==s', lambda: a == s), ('a!=t', lambda: a != t)) + ((('s+z/a', lambda: s + z/a),) if ring is PowerSeriesRing else ()):
                        print(K, B, v, inner, n, '=>', text(g))
