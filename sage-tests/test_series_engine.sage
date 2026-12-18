# Exact power series products and integer powers about the engine route's threshold (engine-bypass audit #2):
# values, precisions, valuations, parents, exact zeros and O-terms, over QQ and ZZ, power and Laurent series
def show(label, f):
    try:
        r = f()
        print(label, "|", r.parent(), "|", r.valuation(), r.prec(), "|", sum(r.list()), sum([i * c for i, c in enumerate(r.list())]), len(str(r)), "|", r.list()[:3], r.list()[-2:] if r.list() else [])
    except Exception as e:
        print(label, "| ERR", type(e).__name__, str(e)[:80])
for B in (QQ, ZZ):
    R.<t> = PowerSeriesRing(B, default_prec=40)
    L.<u> = LaurentSeriesRing(B, default_prec=40)
    def f(k, s, prec=None, v=0):
        c = [B((i * 7 + s) % 11 - 5) if B is ZZ else QQ((i * 7 + s) % 11 - 5) / ((i + s) % 7 + 1) for i in range(k)]
        c[0] = c[0] or B(1)
        p = R(c) * t^v
        return p if prec is None else p.add_bigoh(prec)
    for (ka, kb, pa, pb, va, vb) in [(4, 4, None, None, 0, 0), (32, 32, None, None, 0, 0), (40, 33, 40, 36, 0, 0), (64, 64, 64, 70, 1, 2),
                                    (128, 100, 150, 140, 0, 3), (200, 3, 210, None, 0, 0), (1, 300, None, 300, 0, 0), (50, 50, 20, 60, 2, 0)]:
        a, b = f(ka, 1, pa, va), f(kb, 2, pb, vb)
        show("%s mul %s" % (B, (ka, kb, pa, pb, va, vb)), lambda: a * b)
    show("%s mul zero" % B, lambda: f(40, 1) * R(0))
    show("%s mul O" % B, lambda: f(40, 1) * R(0).add_bigoh(30))
    for (k, n, p, v) in [(3, 5, None, 0), (32, 2, None, 0), (32, 5, 40, 0), (64, 3, 64, 1), (100, 7, 120, 0), (2, 40, None, 0), (40, 0, 40, 0), (50, 4, 50, 2)]:
        a = f(k, 3, p, v)
        show("%s pow %s" % (B, (k, n, p, v)), lambda: a ^ n)
    la = L([1, 2, 3] * 15) * u^-3
    show("%s laurent mul" % B, lambda: la * la)
    show("%s laurent pow" % B, lambda: la ^ 3)
