# A series whose coefficients can be series themselves, beside a polynomial in two levels, both ways round.
def t(s, *f):
    for n, g in f:
        try: r = g(); print(s, n, '->', r, '|', parent(r) if n != '==' else '')
        except Exception as e: print(s, n, '->', type(e).__name__)
LY = LaurentSeriesRing(QQ,'y'); PY = PowerSeriesRing(QQ,'y')
Rs = [('QQ((y))[[x]]', PowerSeriesRing(LY,'x')), ('QQ((y))((x))', LaurentSeriesRing(LY,'x')), ('QQ[[y]][[x]]', PowerSeriesRing(PY,'x')), ('QQ[[y]]((x))', LaurentSeriesRing(PY,'x')), ('QQ[[x]]', PowerSeriesRing(QQ,'x')), ('QQ((x))', LaurentSeriesRing(QQ,'x'))]
# (Sage has a common parent there, Sagebrush a TypeError)
later = [('QQ((y))[[x]]', 'xy'), ('QQ[[y]]((x))', 'xy'), ('QQ[[y]][[x]]', 'zy'), ('QQ[[y]]((x))', 'zy')]
for i, o in [('x','z'), ('y','z'), ('z','x'), ('z','y'), ('x','y'), ('y','x'), ('z','w')]:
    U = QQ[i][o]; u = U(QQ[i].gen()); v = U.gen()
    for rn, R in Rs:
        if (rn, i + o) in later: continue
        f = R.gen(); c = R(R.base_ring().gen()) if 'y' in rn else R(2)
        for fn, h in [('g', f), ('c', c), ('gO', f + O(f^3))]:
            for pn, p in [('in', u), ('out', v), ('in*out+1', u*v+1), ('1', U(1))]:
                t('%s %s | %s[%s] %s' % (rn, fn, i, o, pn), ('+', lambda: h + p), ('r+', lambda: p + h), ('*', lambda: h*p), ('-', lambda: h - p), ('==', lambda: (h == p, p == h)))
