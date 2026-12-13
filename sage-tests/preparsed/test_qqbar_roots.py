# Generated from ../test_qqbar_roots.sage by Sage's preparser (run_cpython.py --regen).
_sage_const_9 = Integer(9); _sage_const_0p0 = RealNumber('0.0'); _sage_const_14 = Integer(14); _sage_const_8 = Integer(8); _sage_const_4 = Integer(4); _sage_const_1 = Integer(1); _sage_const_0 = Integer(0); _sage_const_2 = Integer(2); _sage_const_3 = Integer(3); _sage_const_2p0 = RealNumber('2.0'); _sage_const_5 = Integer(5)# AA and QQbar roots: is_square, sqrt (all=, extend=), nth_root (all=, negative and non-integral indices), as Sage.
# Values print as rounded complex numbers with their parents; every listed root is checked exactly (r^n == v).
def fmt(r):
    if isinstance(r, list):
        return [fmt(x) for x in r]
    if r in AA or r in QQbar:
        c = complex(CDF(r)); return "%s(%.12f%+.12fj)" % (type(r).__name__[:_sage_const_9 ], round(c.real, _sage_const_9 ) + _sage_const_0p0 , round(c.imag, _sage_const_9 ) + _sage_const_0p0 )
    return repr(r)
def show(tag, f):
    try:
        r = f(); print(tag, '->', fmt(r), *([[str(x.parent())[:_sage_const_14 ] for x in r]] if isinstance(r, list) else [] if isinstance(r, bool) else [str(r.parent())[:_sage_const_14 ]]))
    except Exception as e:
        print(tag, '->', type(e).__name__, e)
for K in [AA, QQbar]:
    for v in [-_sage_const_8 , -_sage_const_4 , -_sage_const_1 , _sage_const_0 , _sage_const_1 , _sage_const_2 , _sage_const_4 , _sage_const_9 , QQ(_sage_const_1 )/_sage_const_4 ]:
        show(f"{K} {v} is_square", lambda: K(v).is_square())
        show(f"{K} {v} sqrt", lambda: K(v).sqrt())
        show(f"{K} {v} sqrt all", lambda: K(v).sqrt(all=True))
        show(f"{K} {v} sqrt extend=False", lambda: K(v).sqrt(extend=False))
        show(f"{K} {v} sqrt all extend=False", lambda: K(v).sqrt(all=True, extend=False))
        for n in [-_sage_const_3 , -_sage_const_2 , -_sage_const_1 , _sage_const_1 , _sage_const_2 , _sage_const_3 , _sage_const_4 ]:
            show(f"{K} {v} nth_root {n}", lambda: K(v).nth_root(n))
            show(f"{K} {v} nth_root {n} all", lambda: K(v).nth_root(n, all=True))
    show(f"{K} nth_root 3/2", lambda: K(_sage_const_4 ).nth_root(QQ(_sage_const_3 )/_sage_const_2 ))
    show(f"{K} nth_root 2.0", lambda: K(_sage_const_4 ).nth_root(_sage_const_2p0 ))
    show(f"{K} nth_root 0", lambda: K(_sage_const_4 ).nth_root(_sage_const_0 ))
    show(f"{K} sqrt2 nth_root 2 all", lambda: K(_sage_const_2 ).sqrt().nth_root(_sage_const_2 , all=True))
    show(f"{K} sqrt2 sqrt all", lambda: K(_sage_const_2 ).sqrt().sqrt(all=True))
    show(f"{K} sqrt2 nth_root 5 all", lambda: K(_sage_const_2 ).sqrt().nth_root(_sage_const_5 , all=True))
show("QQbar I nth_root 2 all", lambda: QQbar(I).nth_root(_sage_const_2 , all=True))
show("QQbar 1+I nth_root 3 all", lambda: QQbar(_sage_const_1  + I).nth_root(_sage_const_3 , all=True))
show("QQbar I nth_root -2 all", lambda: QQbar(I).nth_root(-_sage_const_2 , all=True))
show("QQbar 1+I nth_root -3", lambda: QQbar(_sage_const_1  + I).nth_root(-_sage_const_3 ))
for K in [AA, QQbar]:
    for v in [-_sage_const_8 , -_sage_const_1 , _sage_const_2 , _sage_const_9 , QQ(_sage_const_1 )/_sage_const_4 ]:
        for n in [_sage_const_1 , _sage_const_2 , _sage_const_3 , _sage_const_4 , _sage_const_5 ]:
            rs = K(v).nth_root(n, all=True)
            print(K, v, n, len(rs), all(r**n == K(v) for r in rs), len(set(rs)) == len(rs))
        rs = K(v).sqrt(all=True)
        print(K, v, "sqrt", len(rs), all(r**_sage_const_2  == K(v) for r in rs))