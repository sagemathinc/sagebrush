# Power and Laurent series over different coefficient rings (audit #3092 items 6-9, 42; #3043 items 3, 7;
# #18024): the parent of mixed operands, equality, composition; the ring of a square root; long inverses.
def T(name, fun):
    try: print(name, '::', fun())
    except Exception as e: print(name, '::', type(e).__name__)
def L(f): return (f.list(), f.parent()) if hasattr(f, 'list') and hasattr(f, 'prec') else (f, parent(f))
rings = [('ZZ', ZZ), ('QQ', QQ), ('GF7', GF(7)), ('F49', GF(49,'b')), ('GF5', GF(5)), ('Z6', Zmod(6)), ('Z4', Zmod(4)), ('RR', RR), ('R100', RealField(100)),
         ('CC', CC), ('RDF', RDF), ('CDF', CDF), ('AA', AA), ('QQbar', QQbar), ('NF', QuadraticField(2,'s')), ('Q5', Qp(5,4)), ('Z5', Zp(5,4)),
         ('ZZ[a]', ZZ['a']), ('QQ[a]', QQ['a']), ('QQ[c]', QQ['c']), ('GF7[a]', GF(7)['a']), ('Qa', QQ['a'].fraction_field())]
kind = {'AA': 'alg', 'QQbar': 'alg', 'NF': 'nf', 'RR': 'real', 'R100': 'real', 'CC': 'real', 'RDF': 'real', 'CDF': 'real', 'Q5': 'padic', 'Z5': 'padic', 'Z6': 'zn', 'Z4': 'zn'}
polys = ('ZZ[a]', 'QQ[a]', 'QQ[c]', 'GF7[a]')
def skip(a, b):
    # (the pairs in test_series_common_parent.deviations.md are left out)
    k = {kind.get(a), kind.get(b)} - {None}
    return len(k) == 2 and k <= {'alg', 'nf', 'real'} or bool(k) and 'Qa' in (a, b) or bool(k & {'padic', 'zn'}) and (a in polys or b in polys)
print('-- two series')
for a, A in rings:
    for b, B in rings:
        if a == b or skip(a, b): continue
        x = PowerSeriesRing(A, 'x').gen(); y = PowerSeriesRing(B, 'x').gen(); z = PowerSeriesRing(B, 'z').gen()
        f = 1 + 3*x; g = 2 + y + O(y^3)
        T('%s, %s' % (a, b), lambda: (L(f + g), L(f - g)[0], L(f*g)))
        T('  /', lambda: L(f/(1 + y + O(y^3))))
        T('  ==', lambda: (x == y, x != y, f == g, 8*x == y, x == z, f.parent()(1) == g.parent()(1)))
        if a not in polys and a != 'Qa' and not (a in ('RDF', 'CDF') and kind.get(b) == 'real'):
            T('  compose', lambda: L(f(z + z^2)))
            T('  compose O', lambda: L((f + O(x^3))(z + z^2)))
        if a in ('ZZ', 'GF7'): T('  Laurent', lambda: L(x + LaurentSeriesRing(B, 'x').gen()^-1))
print('-- a series and a number or a polynomial')
s = QuadraticField(2, 's').gen(); a = QQ['a'].gen()
others = [('1/2', QQ(1)/2), ('RR', RR(3)), ('CC', CC(1, 2)), ('RDF', RDF(3)), ('s', s), ('AA', AA(2).sqrt()), ('QQbar', QQbar(-1).sqrt()), ('Q5', Qp(5,4)(3)),
          ('a', a), ('a in ZZ[a]', ZZ['a'].gen()), ('1/a', 1/a), ('x in QQ[x]', QQ['x'].gen()), ('x in ZZ[x]', ZZ['x'].gen()), ('x in GF7[x]', GF(7)['x'].gen()), ('x in RR[x]', RR['x'].gen()),
          ('1/x', 1/QQ['x'].gen())]
for nm, R in (('ZZ', ZZ), ('QQ', QQ), ('GF7', GF(7)), ('QQ[a]', QQ['a'])):
    for t, S in (('P', PowerSeriesRing(R, 'x')), ('L', LaurentSeriesRing(R, 'x'))):
        x = S.gen(); f = 1 + 3*x + O(x^3)
        for o, v in others:
            if nm == 'QQ[a]' and o not in ('1/2', 'a', 'a in ZZ[a]', '1/a', 'RR', 'CC'): continue
            T('%s %s, %s' % (nm, t, o), lambda: (L(f*v), L(v*f)[0]))
            T('  +', lambda: (L(f + v), L(v - f)[0]))
            T('  ==', lambda: (x == v, v == x, x != v))
print('-- variables')
P.<x> = QQ[[]]; Q.<y> = QQ[[]]; u = QQ['y'].gen(); w = QQ['y,z'].gen(0)
for nm, fun in (('x*y', lambda: x*y), ('x==y', lambda: (x == y, x != y, P(1) == Q(1))), ('x*u', lambda: x*u), ('u*x', lambda: u*x), ('x+u', lambda: x + u), ('u-x', lambda: u - x),
                ('x/u', lambda: x/u), ('x==u', lambda: (x == u, u == x, x == w)), ('x*w', lambda: x*w), ('x*(1/u)', lambda: x*(1/u)), ('P(u)', lambda: P(u))): T(nm, fun)
print('-- square roots over a ring that is not a field')
Z.<x> = ZZ[[]]
for f in ((1 + x)^2, 1 + x + O(x^4), 1 - 3*x + O(x^2), 1 + 4*x + O(x^4), Z(4), 4 + O(x^3), Z(0), x^2, O(x^4), x^2 + x^3 + O(x^5), 1 + 2*x + x^2 + O(x^90)): T(f, lambda: L(f.sqrt()))
T('prec', lambda: L((1 + x).sqrt(prec=3))); T('sqrt', lambda: L(sqrt(1 - 4*x + O(x^6))))
A = PowerSeriesRing(ZZ['a'], 'x'); x = A.gen(); T('ZZ[a]', lambda: (((1 + x)^2 + O(x^4)).sqrt(), ((1 + x)^2 + O(x^4)).sqrt().parent(), A(4).sqrt().parent()))
A = PowerSeriesRing(QQ['a'], 'x'); x = A.gen(); T('QQ[a]', lambda: ((1 + a*x + O(x^4)).sqrt(), (1 + a*x + O(x^4)).sqrt().parent()))
A = PowerSeriesRing(Zp(5, 4), 'x'); x = A.gen(); T('Zp', lambda: L((1 + x + O(x^3)).sqrt()))
print('-- long inverses')
x = P.gen(); g = ~(1 - x).add_bigoh(100000); print(g[99999], g.prec(), sum(g.list()))
g = ~(1 - x - x^2).add_bigoh(3000); print(g[2999] == fibonacci(3000), g.parent())
for f in (P([(i + 3)/(i + 2) for i in range(100)], 100), P([(i + 3)^2 for i in range(100)], 300), P([1/factorial(i) for i in range(200)], 200), x^3*P([i^2 + 1 for i in range(200)], 200)):
    g = 1/f; print(g.prec(), g.valuation(), g[g.prec() - 1], (f*g - 1).is_zero(), g.parent())
z = PowerSeriesRing(ZZ, 'x').gen(); f = -1 + sum((i^2 + 1)*z^i for i in range(1, 200)) + O(z^200); g = 1/f; print(g[199], (f*g - 1).is_zero(), g.parent())
