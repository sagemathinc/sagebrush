# exp with a constant term where the base ring has an exponential, log of a positive real constant, and
# sqrt over ZZ and Zp, whose coefficients lie in the fraction field.
def show(label, f):
    try:
        v = f()
        print(label, '|', v, '|', v.parent())
    except Exception as e:
        print(label, '|', type(e).__name__)
def S(R, c, p):
    return PowerSeriesRing(R, 'x')(c, p)
show('exp Zp(3)', lambda: S(Zp(3, 5), [3], 2).exp())
show('exp Zp(3), x', lambda: S(Zp(3, 5), [3, 1], 4).exp())
show('exp Zp(3), 1', lambda: S(Zp(3, 5), [1, 1], 4).exp())
show('exp Zp(3), 3*x', lambda: S(Zp(3, 5), [0, 3], 4).exp())
show('exp Qp(5)', lambda: S(Qp(5, 5), [5, 1], 4).exp())
show('exp RR', lambda: S(RR, [1, 1], 4).exp())
show('exp RDF', lambda: S(RDF, [1, 1], 4).exp())
show('exp CC', lambda: S(CC, [1, 1], 4).exp())
show('exp QQ', lambda: S(QQ, [1, 1], 4).exp())
show('log RR', lambda: S(RR, [2, 1], 4).log())
show('log RDF', lambda: S(RDF, [2, 1], 4).log())
show('log RR, -1', lambda: S(RR, [-1, 1], 4).log())
show('sqrt 1 - 3*x', lambda: S(ZZ, [1, -3], 2).sqrt())
show('sqrt (1 + x)^2', lambda: PowerSeriesRing(ZZ, 'x')([1, 2, 1]).sqrt())
show('sqrt (1 + x)^2 + O(x^5)', lambda: S(ZZ, [1, 2, 1], 5).sqrt())
show('sqrt 1 + x', lambda: PowerSeriesRing(ZZ, 'x')([1, 1]).sqrt(prec=4))
show('sqrt x^2 + x^3', lambda: S(ZZ, [0, 0, 1, 1], 5).sqrt())
show('sqrt 4', lambda: PowerSeriesRing(ZZ, 'x')([4]).sqrt())
show('sqrt 0', lambda: PowerSeriesRing(ZZ, 'x')(0).sqrt())
