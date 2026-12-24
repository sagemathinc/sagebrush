# x / p for a polynomial p over a number field: x by coercion, not by the polynomial ring's conversion
K = QuadraticField(2, 'a'); a = K.gen(); t = K['t'].gen(); C = CyclotomicField(5)['t'].gen()
def show(f):
    try:
        v = f(); print(v, "|", v.parent())
    except Exception as e:
        print(type(e).__name__)
# a series in another variable is refused, one in the same variable gives a series over the number field
for B in (QQ, ZZ, K, GF(7)):
    for v in ('s', 't'):
        S = PowerSeriesRing(B, v); s = S.gen(); L = LaurentSeriesRing(B, v); w = L.gen()
        print(B, v)
        for x in (s, s^4, S(0), S(3), s + 2 + O(s^3), w^4, w^-2 + 1, w^-1 + O(w^3)):
            for p in (t, t^2 + 1, K['t'](2), K['t'](a), K['t'](0)):
                show(lambda: x/p)
        show(lambda: vector(S, [s^4, 0])/t); show(lambda: s^4/C); show(lambda: vector(S, [s^4, 0])/C)
# (the quotient times the divisor is the dividend again)
s = QQ[['t']].gen(); w = LaurentSeriesRing(QQ, 't').gen()
print([(x/p)*p == x for x in (s^4, s + 2 + O(s^3), w^4, w^-2 + 1) for p in (t, K['t'](a))])
# other left operands without a map into the ring
x, y = QQ['x,y'].gens(); u = QQ['u'].gen()
for q in (u, ZZ['u'].gen(), GF(7)(3), Zmod(6)(5), GF(7)['t'].gen(), Qp(5)(2), QuadraticField(3, 'b')(3), x, 1/u, vector(QQ, [1, 2]), '1', [1, 2], None):
    for p in (t, t^2 + 1, K['t'](2)):
        show(lambda: q/p)
# and with one
for q in (3, 2/3, a, QQ['t'].gen(), ZZ['t'].gen()^2, t^2):
    for p in (t, t^2 + 1, K['t'](2), K['t'](0)):
        show(lambda: q/p)
