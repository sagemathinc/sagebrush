# round 15: series over SR beside polynomials and fractions in several variables, series into series over series, polynomials and fractions over series
P, L = PowerSeriesRing, LaurentSeriesRing
def t(n, f):
    try: r = f(); print(n, '|', str(r)[:120], '|', str(parent(r))[:120])
    except Exception as e: print(n, '|', type(e).__name__)
a, b = QQ['x,y'].gens(); V = QQ['y']['x']; vx, vy = V.gen(), V(V.base_ring().gen()); W = QQ['x']['y']; wy, wx = W.gen(), W(W.base_ring().gen())
bases = [('SR', SR), ('SR[y]', SR['y']), ('SR[x]', SR['x']), ('SR(y)', Frac(SR['y'])), ('SR[x,y]', SR['x,y']), ('SR[z]', SR['z'])]
polys = [('a+b', a + b), ('a*b', a*b), ('a', a), ('b', b), ('vx+vy', vx + vy), ('wx*wy', wx*wy), ('q', QQ['x'].gen()), ('w', QQ['w'].gen())]
for bn, B in bases:
    for sn, S in (('P', P(B, 'x')), ('L', L(B, 'x'))):
        s = S.gen()
        for pn, p in polys:
            n = '%s %s %s ' % (bn, sn, pn)
            t(n + 'S(p)', lambda: S(p)); t(n + 's+p', lambda: s + p); t(n + 'p*s', lambda: p*s); t(n + "S(p)'", lambda: S(p).derivative())
            t(n + 'S(p)==p', lambda: S(p) == p)
S = P(SR['y'], 'x'); s = S.gen()
t('S(a+b)[0]', lambda: S(a + b)[0]); t('S(a+b)[1]', lambda: S(a + b)[1]); t('(s+(a+b))[1]', lambda: (s + (a + b))[1]); t('((a+b)+s)[1]', lambda: ((a + b) + s)[1])
t('S(1/(1-a*b), prec=3)[1]', lambda: S(1/(1 - a*b), prec=3)[1]); t('S(1/(1-a*b), prec=3)[0]', lambda: S(1/(1 - a*b), prec=3)[0]); t('S(a+b)==S(vx+vy)', lambda: S(a + b) == S(vx + vy))
T = P(P(QQ['x'], 'y'), 'x')
for n, f in (('T(a*b)[1]', lambda: T(a*b)[1]), ('T(a*b)', lambda: T(a*b)), ('T(a+b)', lambda: T(a + b)), ('T(a)', lambda: T(a)), ('T(b)', lambda: T(b)), ('T.gen()*a', lambda: T.gen()*a), ('T.gen()+b', lambda: T.gen() + b)): t(n, f)
h = L(QQ, 'x').gen(); k = P(QQ, 'x').gen()
for bn, B in (('QQ[x]', QQ['x']), ('QQ(x)', Frac(QQ['x'])), ('QQ[x][y]', QQ['x']['y']), ('QQ[y]', QQ['y']), ('QQ', QQ)):
    for sn, R in (('P', P(B, 'z')), ('L', L(B, 'z'))):
        for vn, v in (('1+h+O(h^3)', 1 + h + O(h^3)), ('1/h+1', 1/h + 1), ('h^2', h^2), ('1+k+O(k^3)', 1 + k + O(k^3)), ('k', k), ('k^2+k', k^2 + k)):
            t('%s %s R(%s)' % (bn, sn, vn), lambda: R(v))
D = P(QQ, 'x'); Y = D['y'].gen(); u = D.gen()
for sn, R in (('P(QQ[[x]],y)', P(D, 'y')), ('L(QQ[[x]],y)', L(D, 'y')), ('P(QQ[[x]],z)', P(D, 'z')), ('P(QQ[x],y)', P(QQ['x'], 'y')), ('P(SR,y)', P(SR, 'y'))):
    for en, e in (('Y', Y), ('Y^2+u*Y+1', Y^2 + u*Y + 1), ('u*Y', u*Y), ('1/(1-Y)', 1/(1 - Y)), ('(1+Y)/(1-u*Y)', (1 + Y)/(1 - u*Y)), ('1/Y', 1/Y)):
        t('%s R(%s)' % (sn, en), lambda: R(e)); t('%s R(%s)==it' % (sn, en), lambda: R(e) == e)
