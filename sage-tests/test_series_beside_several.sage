# A series over series beside a polynomial in several variables: == both ways, != and, where Sage has no common ring, + and *.
P, L = PowerSeriesRing, LaurentSeriesRing
def row(*k):
    try: r = k[-1]()
    except Exception as e: r = type(e).__name__
    print(*k[:-1], '|', r)
for K in (QQ, ZZ, GF(5), GF(9, 'a')):
    for n, S in (('K[[y]][[x]]', P(P(K, 'y'), 'x')), ('K((y))[[x]]', P(L(K, 'y'), 'x')), ('K((y))((x))', L(L(K, 'y'), 'x')), ('K[[y]]((x))', L(P(K, 'y'), 'x'))):
        g = S.gen(); b = S(S.base_ring().gen())
        for v in ('x,z', 'x,w', 'z,x', 'x,y', 'x,y,z', 'y,x'):
            U = K[v]; x = U('x'); o = U.gen(1) if v[0] == 'x' else U.gen(0)
            for m, s, u in (('x', g, x), ('1+x', 1 + g, 1 + x), ('x+O(x^3)', g + O(g^3), x), ('2', S(2), U(2)), ('x^2', g^2, x^2), ('x, x+1', g, x + 1), ('x, ' + str(o), g, o), ('y, x', b, x)):
                row(K, n, v, m, lambda: (s == u, u == s, s != u, u != s))
            if v == 'z,x' or 'y' in v and n != 'K((y))[[x]]':
                row(K, n, v, '+ *', lambda: (g + x, x + g)); row(K, n, v, '*', lambda: (g*o, o*g))
# No common ring in Sage, which says False; what is equal by the names of the variables is equal here.
for F in (P, L):
    S = F(Frac(QQ['y']), 'x'); g = S.gen()
    for v in ('x,z', 'x,w', 'x,y'):
        row('Frac(QQ[y])', F.__name__[:5], v, lambda: (g == QQ[v]('x'), QQ[v]('x') == g, g + O(g^3) != QQ[v]('x'), g == QQ[v]('x') + 1))
