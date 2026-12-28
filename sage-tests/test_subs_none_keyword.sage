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
# with s in the coefficients: the other keywords are used, beside a value and beside none
for B in (QQ['s'], ZZ['s'], GF(7)['s'], K['s'], RR['s'], Frac(QQ['s']), QQ['s,u'], GF(4, 'b')['s'], SR, QQ[['s']], LaurentSeriesRing(QQ, 's')):
    s = SR.var('s') if B is SR else B.gen(0)
    for sparse in ((False,) if B is SR or B in (QQ[['s']], LaurentSeriesRing(QQ, 's')) else (False, True)):
        x = PolynomialRing(B, 'x', sparse=sparse).gen(); f = x^2 + s*x + s + 1; n = (B, sparse)
        q(n + ("x=None, s=1",), lambda: f.subs(x=None, s=1)); q(n + ("0, x=None, s=1",), lambda: f.subs(0, x=None, s=1))
        q(n + ("None, x=None, s=1",), lambda: f.subs(None, x=None, s=1)); q(n + ("{}, x=None, s=1",), lambda: f.subs({}, x=None, s=1))
        q(n + ("2, x=None, s=1",), lambda: f.subs(2, x=None, s=1)); q(n + ("{x: 0}, x=None, s=0",), lambda: f.subs({x: 0}, x=None, s=0))
        q(n + ("2, x=None",), lambda: f.subs(2, x=None)); q(n + ("0, x=None",), lambda: f.subs(0, x=None))
        q(n + ("None, s=1",), lambda: f.subs(None, s=1)); q(n + ("{}, s=1",), lambda: f.subs({}, s=1))
        q(n + ("matrix(2, 2), x=None, s=1",), lambda: f.subs(matrix(2, 2), x=None, s=1))
for B in (RDF, CC, CDF, GF(4, 'b'), GF(25, 'b')):
    x = PolynomialRing(B, 'x').gen(); f = x^2 + x + 1; n = (B,)
    q(n + ("{}, x=None",), lambda: f.subs({}, x=None)); q(n + ("0, x=None",), lambda: f.subs(0, x=None))
    if B not in (GF(4, 'b'), GF(25, 'b')):
        q(n + ("2, x=None",), lambda: f.subs(2, x=None)); q(n + ("{x: 0}, x=None",), lambda: f.subs({x: 0}, x=None))
        q(n + ("2, x=None, s=1",), lambda: f.subs(2, x=None, s=1))
# in_dict is the name of the first argument, and {} or None beside x=3 is no value
for B in (ZZ, QQ, K, GF(7), GF(4, 'b'), Zmod(9), RDF, CC, QQbar, Zp(5), QQ['s'], ZZ['s'], Frac(QQ['s']), K['s'], QQ['s,u'], SR, QQ[['s']], LaurentSeriesRing(QQ, 's')):
    x = PolynomialRing(B, 'x').gen(); s = SR.var('s') if B is SR else B(1) if B in (ZZ, QQ, GF(7), Zmod(9), RDF, Zp(5)) else B.gen(0); f = x^2 + s*x + s + 1; n = (B,)
    q(n + ("in_dict={x: 2}",), lambda: f.subs(in_dict={x: 2})); q(n + ("in_dict={x: 2}, x=None",), lambda: f.subs(in_dict={x: 2}, x=None))
    q(n + ("in_dict={x: 2}, s=1",), lambda: f.subs(in_dict={x: 2}, s=1)); q(n + ("in_dict=2",), lambda: f.subs(in_dict=2))
    q(n + ("in_dict={}",), lambda: f.subs(in_dict={})); q(n + ("1, in_dict=2",), lambda: f.subs(1, in_dict=2))
    q(n + ("{}, x=3",), lambda: f.subs({}, x=3)); q(n + ("None, x=3",), lambda: f.subs(None, x=3)); q(n + ("0, x=3",), lambda: f.subs(0, x=3))
for B in (QQ['s'], ZZ['s'], GF(7)['s'], Frac(QQ['s']), K['s'], SR):
    x = PolynomialRing(B, 'x').gen(); f = x^2 + x + 1; print(B, "|", f(0*x), f(x=0*x), 0*x == None, 0*x != None, f(None) == f)
# None in a dictionary, or as the point itself, is no value either: the other keywords are used
for B in (ZZ, QQ, K, GF(7), RR, RDF, QQ['s'], ZZ['s'], GF(7)['s'], Frac(QQ['s']), K['s'], GF(4, 'b')['s'], QQ['s,u'], SR, QQ[['s']], LaurentSeriesRing(QQ, 's')):
    x = PolynomialRing(B, 'x').gen(); s = SR.var('s') if B is SR else B(1) if B in (ZZ, QQ, GF(7), RR, RDF) else B.gen(0); f = x^2 + s*x + s + 1; n = (B,)
    q(n + ("{x: None}",), lambda: f.subs({x: None})); q(n + ("{x: None}, s=1",), lambda: f.subs({x: None}, s=1))
    q(n + ("in_dict={x: None}, s=0",), lambda: f.subs(in_dict={x: None}, s=0)); q(n + ("{x: None}, x=None, s=1",), lambda: f.subs({x: None}, x=None, s=1))
    q(n + ("{0: None}, s=1",), lambda: f.subs({0: None}, s=1)); q(n + ("{0: 2}",), lambda: f.subs({0: 2})); q(n + ("{0: 2}, s=1",), lambda: f.subs({0: 2}, s=1))
    q(n + ("substitute",), lambda: f.substitute({x: None}, s=1)); q(n + ("f(None)",), lambda: f(None))
    if B not in (ZZ, QQ, K, GF(7), RR, RDF):
        q(n + ("f(None, s=1)",), lambda: f(None, s=1)); q(n + ("f(x=None)",), lambda: f(x=None)); q(n + ("f(x=None, s=1)",), lambda: f(x=None, s=1))
        q(n + ("f(2, x=None)",), lambda: f(2, x=None)); q(n + ("0*x, None",), lambda: ((0*x)(None, s=1), (0*x)(x=None)))
    if B is not QQ['s,u']: q(n + ("{x: 2}, s=None",), lambda: f.subs({x: 2}, s=None))
for B in (QQ[['s']], LaurentSeriesRing(QQ, 's')):
    x = PolynomialRing(B, 'x').gen(); s = B.gen(); f = x^2 + s*x + s + 1; n = (B,)
    q(n + ("2, 3",), lambda: f.subs(2, 3)); q(n + ("2, 3, x=None",), lambda: f.subs(2, 3, x=None)); q(n + ("0, 0",), lambda: f.subs(0, 0)); q(n + ("0, 0, s=1",), lambda: f.subs(0, 0, s=1))
for B in (QQ['s'], ZZ['s'], Frac(QQ['s']), SR):
    x = PolynomialRing(B, 'x').gen(); s = SR.var('s') if B is SR else B.gen(0); f = x^2 + s*x + s + 1; n = (B,)
    q(n + ("[], s=1",), lambda: f.subs([], s=1)); q(n + ("in_dict=(), s=1",), lambda: f.subs(in_dict=(), s=1)); q(n + ("[]",), lambda: f.subs([]))
