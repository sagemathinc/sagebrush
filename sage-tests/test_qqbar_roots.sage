# AA and QQbar roots: is_square, sqrt (all=, extend=), nth_root (all=, negative and non-integral indices), as Sage.
# Values print as rounded complex numbers with their parents; every listed root is checked exactly (r^n == v).
def fmt(r):
    if isinstance(r, list):
        return [fmt(x) for x in r]
    if r in AA or r in QQbar:
        c = complex(CDF(r)); return "%s(%.12f%+.12fj)" % (type(r).__name__[:9], round(c.real, 9) + 0.0, round(c.imag, 9) + 0.0)
    return repr(r)
def show(tag, f):
    try:
        r = f(); print(tag, '->', fmt(r), *([[str(x.parent())[:14] for x in r]] if isinstance(r, list) else [] if isinstance(r, bool) else [str(r.parent())[:14]]))
    except Exception as e:
        print(tag, '->', type(e).__name__, e)
for K in [AA, QQbar]:
    for v in [-8, -4, -1, 0, 1, 2, 4, 9, QQ(1)/4]:
        show(f"{K} {v} is_square", lambda: K(v).is_square())
        show(f"{K} {v} sqrt", lambda: K(v).sqrt())
        show(f"{K} {v} sqrt all", lambda: K(v).sqrt(all=True))
        show(f"{K} {v} sqrt extend=False", lambda: K(v).sqrt(extend=False))
        show(f"{K} {v} sqrt all extend=False", lambda: K(v).sqrt(all=True, extend=False))
        for n in [-3, -2, -1, 1, 2, 3, 4]:
            show(f"{K} {v} nth_root {n}", lambda: K(v).nth_root(n))
            show(f"{K} {v} nth_root {n} all", lambda: K(v).nth_root(n, all=True))
    show(f"{K} nth_root 3/2", lambda: K(4).nth_root(QQ(3)/2))
    show(f"{K} nth_root 2.0", lambda: K(4).nth_root(2.0))
    show(f"{K} nth_root 0", lambda: K(4).nth_root(0))
    show(f"{K} sqrt2 nth_root 2 all", lambda: K(2).sqrt().nth_root(2, all=True))
    show(f"{K} sqrt2 sqrt all", lambda: K(2).sqrt().sqrt(all=True))
    show(f"{K} sqrt2 nth_root 5 all", lambda: K(2).sqrt().nth_root(5, all=True))
show("QQbar I nth_root 2 all", lambda: QQbar(I).nth_root(2, all=True))
show("QQbar 1+I nth_root 3 all", lambda: QQbar(1 + I).nth_root(3, all=True))
show("QQbar I nth_root -2 all", lambda: QQbar(I).nth_root(-2, all=True))
show("QQbar 1+I nth_root -3", lambda: QQbar(1 + I).nth_root(-3))
for K in [AA, QQbar]:
    for v in [-8, -1, 2, 9, QQ(1)/4]:
        for n in [1, 2, 3, 4, 5]:
            rs = K(v).nth_root(n, all=True)
            print(K, v, n, len(rs), all(r^n == K(v) for r in rs), len(set(rs)) == len(rs))
        rs = K(v).sqrt(all=True)
        print(K, v, "sqrt", len(rs), all(r^2 == K(v) for r in rs))
