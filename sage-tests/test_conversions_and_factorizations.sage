# Factorizations compared with their units; symbolic expressions, dictionaries
# and field elements converted into polynomial rings; exact values of reals.
def p(*fs):
    """The value of each function, or the type of its error."""
    out = []
    for f in fs:
        try:
            out.append(str(f()))
        except Exception as e:
            out.append(type(e).__name__)
    print(*out, sep=' | ')

R.<x> = ZZ[]; K.<a> = NumberField(x^2 - 2)

print("factorizations")
for f, g in [(6, 6), (6, -6), (-6, -6), (12, 18), (QQ(2)/15, QQ(-2)/15)]:
    F, G = factor(f), factor(g); print(F == G, F != G, F < G, F <= G, F > G)
f = x^2 - 1
print(f.factor() == (-f).factor(), f.factor() == f.factor(), f.factor() == (2*f).factor(), f.factor() != (-f).factor())
print(factor(6) == [(2, 1), (3, 1)], factor(6) == 6, len({factor(6), factor(6), factor(-6)}), factor(-6).unit(), factor(6).unit())
g = GF(5)['t']([1, 0, 1]); print(g.factor() == g.factor(), g.factor() == (2*g).factor())
h = QQ['x,y'].gen(0)^2 - 1; print(h.factor() == h.factor(), h.factor() == (-h).factor())
I = K.ideal(6).factor(); print(I == K.ideal(6).factor(), I == K.ideal(3).factor())
for c in (12, -12, 360, 1, -1):
    F = R([c]).factor(); print(F, list(F), F.unit(), F.value(), latex(F))
print(factor(SR(15)/2, proof=True), factor(SR(12), proof=True), factor(SR(x^2 - 1), proof=True))

print("a symbolic expression into a polynomial ring")
var('t u')
E = [t, t^2 + 1, t/2 + 3, (t + 1)^3, SR(5), SR(1)/2, u, u*t, (u + 1)^2 - u^2 - 2*u, pi, sin(t)]
for S in (ZZ, QQ, GF(7), GF(25, 'c'), Zmod(6)):
    P = S['t']; p(*[lambda e=e: P(e) for e in E])
P = K['t']; p(*[lambda e=e: P(e) for e in E[:6]])
print(QQ['t'](t^2/2).parent())

print("dictionaries over inexact fields")
for S in (RR, CC, RealField(20)):
    P = S['x,y']
    print(P({(1,): 1, (1, 0): 2})(1, 1), P({(0,): 1, (0, 0): 0})(1, 1), P({(1, 0): 2, (1,): 1})(1, 1), P({(0, 1): 3, (2,): 1})(1, 2))
p(lambda: QQ['x,y']({(1,): 1, (1, 0): 2}), lambda: QQ['x,y']({(1, 0): 1, (0, 1): 2}))

print("exact values of real numbers")
for S in (RR, RealField(20), RealField(200)):
    p(lambda: S(-3).exact_rational().parent(), lambda: S(-3).exact_rational(), lambda: S(0).exact_rational().parent(),
      lambda: S(1/2).exact_rational(), lambda: S('NaN').exact_rational(), lambda: S(oo).exact_rational())
k = 2^62
for r in ('RNDU', 'RNDN', 'RNDD', 'RNDZ'):
    S = RealField(10, rnd=r); y = (S(1) >> (k + 1)) << (k + 5); print(r, y.sign_mantissa_exponent())

print("discrete logarithms of and to units")
for n, b, c in [(2, 1, 0), (2, 1, 1), (2, 0, 1), (7, 3, 3), (7, 3, 2), (7, 0, 3), (7, 3, 0), (8, 1, 2), (8, 3, 3), (9, 4, 2)]:
    p(lambda: Mod(b, n).log(Mod(c, n)))
p(lambda: Mod(3, 8).log(), lambda: Mod(0, 1).log(Mod(0, 1)))

print("a number field element beside a constant polynomial")
print(a == K['y'](a), K['y'](a) == a, a != K['y'](a), a == K['y'].gen(), a == K['y'](1), K(2) == QQ['y'](2), 2 == K['y'](2))
print(a == K['y,z'](a), K['y,z'](a) == a, a == K['y,z'].gen(0), a in K['y'], K['y'](a) in [a])
Y = K['y']; print(1/2 in Y, Y.gen()^2 in Y, Y.gen() + a in Y, QQ['z'].gen() in Y, 'y' in Y, GF(5)(1) in Y, 0.5 in Y, sqrt(2) in Y, [1, 2] in Y, QQ['y'].gen() in Y)
