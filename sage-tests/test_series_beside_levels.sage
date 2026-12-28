# A series over a series beside a polynomial in two levels: S(u), ==, + and *.
# (the other operations of these pairs are not Sage's yet: no common ring is found)
later = [(0, 0, 1), (0, 1, 1), (0, 1, 2), (1, 0, 1), (1, 1, 1), (2, 0, 1), (2, 1, 1), (3, 0, 2)]
for K in (QQ, GF(5)):
    for ia, A in enumerate((PowerSeriesRing(K, 'y'), PowerSeriesRing(K['z'], 'y'), PowerSeriesRing(PowerSeriesRing(K, 'z'), 'y'), LaurentSeriesRing(K, 'y'))):
        for jf, F in enumerate((PowerSeriesRing, LaurentSeriesRing)):
            S = F(A, 'x'); s = S.gen(); b = S(A.gen()); o = 1 + s + b*s^2 + O(s^3)
            for iu, U in enumerate((K['x']['t'], K['z']['y'], K['x']['y'], K['y']['x'], K['y']['t'])):
                u = U.gen(); c = U(U.base_ring().gen())
                for n, f in (('S(u)', lambda: S(u)), ('s == c', lambda: s == c), ('c == s', lambda: c == s), ('s != c', lambda: s != c), ('s + u', lambda: s + u),
                             ('u*s', lambda: u*s), ('s - c', lambda: s - c), ('b + u', lambda: b + u), ('b == u', lambda: b == u), ('u*o', lambda: u*o)):
                    if n != 'S(u)' and (ia, jf, iu) in later: continue
                    try:
                        r = f(); r = '%s in %s' % (r, r.parent()) if n not in ('s == c', 'c == s', 's != c', 'b == u') else r
                    except Exception as e: r = type(e).__name__
                    print(S, '|', U, '|', n, '|', r)
