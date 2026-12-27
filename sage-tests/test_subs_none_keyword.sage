# f.subs(v, x=None): a keyword that is None is no value, so v is used, over every kind of base ring.
# Lines that differ from Sage are listed in test_subs_none_keyword.deviations.md.
def q(n, f):
    try:
        print(n, "|", f())
    except (TypeError, ValueError, NotImplementedError) as e:
        print(n, "|", type(e).__name__)
t = polygen(QQ, 't'); K = NumberField(t^2 - 5, 'a')
for B in (ZZ, QQ, K, GF(7), GF(2), GF(4, 'b'), Zmod(9), RR, QQ['s'], Frac(QQ['s']), ZZ['s'], GF(7)['s'], K['s'], Zp(5)):
    for sparse in (False, True):
        x = PolynomialRing(B, 'x', sparse=sparse).gen(); f = x^2 + x + 1; n = (B, sparse)
        q(n + ("2, x=None",), lambda: f.subs(2, x=None)); q(n + ("0, x=None",), lambda: f.subs(0, x=None))
        q(n + ("x=None",), lambda: f.subs(x=None)); q(n + ("{x: 2}, x=None",), lambda: f.subs({x: 2}, x=None))
        q(n + ("{x: 0}, x=None",), lambda: f.subs({x: 0}, x=None)); q(n + ("None, x=3",), lambda: f.subs(None, x=3))
        q(n + ("x + 1, x=None",), lambda: f.subs(x + 1, x=None)); q(n + ("2, s=None",), lambda: f.subs(2, s=None))
        q(n + ("2, x=None, s=1",), lambda: f.subs(2, x=None, s=1)); q(n + ("x=None, s=1",), lambda: f.subs(x=None, s=1))
