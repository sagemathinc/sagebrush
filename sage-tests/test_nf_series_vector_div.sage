# a vector of series divided by a polynomial in the series variable: entries in the field of Laurent series
K = QuadraticField(2, 'a'); a = K.gen()
for B in (QQ, ZZ, K, GF(7)):
    for S in (PowerSeriesRing(B, 't'), LaurentSeriesRing(B, 't'), PowerSeriesRing(B, 's')):
        s = S.gen()
        for v in (vector(S, [1, 2]), vector(S, [s + O(s^3), 0])):
            for F in (K['t'], QQ['t'], ZZ['t']):
                t = F.gen()
                for p in (t + 1, t^2 + 1, t, F(2), F(0)):
                    if p == t and F is not K['t']:
                        continue  # (Sage refuses t here, though not t + 1)
                    try:
                        w = v/p
                        print(p, "|", w, "|", w.base_ring(), w.base_ring().is_field())
                    except Exception as e:
                        print(p, "|", type(e).__name__)
v = vector(QQ[['t']], [1, 2])
print((v/(K['t'].gen() + a))*(K['t'].gen() + a))
