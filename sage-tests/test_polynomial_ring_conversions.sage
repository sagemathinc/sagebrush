# Conversions into polynomial rings that lost information: ZZ['x'](1/2) was 1/2 over QQ, GF(7)['x, y'](1.9)
# was 1, and a negative exponent was accepted.  Arithmetic in a quotient ring converted any operand.
def show(label, f):
    try:
        v = f()
        print(label, '|', v, '|', v.parent())
    except Exception as e:
        print(label, '|', type(e).__name__)
Z = ZZ['x']
for t in ('1/2', '4/2', '[1/2, 1]', '[4/2, 1]', 'RR(0.5)', 'RR(2)', '[RR(2), float(3)]', '[RR(2.5)]', 'float(0.5)', 'GF(5)(3)', '[GF(5)(3), 2, True]', 'SR(3)', "QQ['x']([1/2, 1])", '[]'):
    show('ZZ[x](%s)' % t, lambda: Z(sage_eval(t, {'GF': GF, 'RR': RR, 'QQ': QQ, 'SR': SR})))
show('x/2', lambda: Z.gen()/2)
show('ZZ[x](1/2).factor()', lambda: Z(1/2).factor())
R = GF(7)['x, y']
for c in (0.5, 1.9, 2.0, float(2), float(1.5), RDF(2), RDF(5/2), RR(0), 1/2, RR('inf'), RR('nan'), RealField(100)(3), RealField(100)(5/2)):
    show('GF(7)[x, y](%s)' % c, lambda: R(c))
show('monomial(-1, 0)', lambda: QQ['x, y'].monomial(-1, 0))
show('monomial(2, 1)', lambda: QQ['x, y'].monomial(2, 1))
S = GF(2)['x, y']; x, y = S.gens()
Q = S.quotient([x^2 - x, y^2 - y]); a = Q.gen(0)
for label, c in (('GF(3)', GF(3)(1)), ('1/3', 1/3), ('str', '1'), ('None', None), ('RR', RR(1)), ('GF(2)', GF(2)(1)), ('3', 3), ('y', y), ('ZZ[y]', ZZ['y'].gen()), ('QQ[y]', QQ['y'].gen()), ('GF(2)[z]', GF(2)['z'].gen())):
    show('a + %s' % label, lambda: a + c)
    show('a * %s' % label, lambda: a * c)
    show('%s - a' % label, lambda: c - a)
T = QQ['x, y']; b = T.quotient([T.gen(0)^2]).gen(0)
for label, c in (('1/2', 1/2), ('ZZ[x, y]', ZZ['x, y'].gen(1)), ('GF(2)', GF(2)(1)), ('RR', RR(1)), ('QQ[z]', QQ['z'].gen())):
    show('b + %s' % label, lambda: b + c)
