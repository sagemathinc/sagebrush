# Equal fractions of polynomials are one dictionary key, whichever rings and operations they come from.
x = ZZ['x'].gen(); X, Y = ZZ['x,y'].gens(); f = 1/(2*X + Y); a = 1/(2*x); b = f.subs(y=0)
print(a == b, hash(a) == hash(b), len({a, b}), {a: 7}.get(b))
y = QQ['y'].gen(); a = 1/y + RR(2); b = 1/y + 2
print(a == b, hash(a) == hash(b), len({a, b}), {a: 7}.get(b))
def report(name, fractions):
    fractions = list(fractions); wrong = 0
    for i, a in enumerate(fractions):
        for b in fractions[i + 1:]:
            if a != b: print(name, 'unequal', a, b)
            elif hash(a) != hash(b): wrong += 1
    print(name, len(fractions), 'equal fractions,', wrong, 'pairs with two hashes')
K = QuadraticField(2, 's'); s = K.gen()
def pairs(B):
    for S in (PolynomialRing(B, 'x,y'), PolynomialRing(B, 'x,y', order='lex')): yield S.gens()
    yield PolynomialRing(B, 'y,x').gens()[::-1]
half, linear, plane, constant, poly, zero = [], [], [], [1/2], [], [0]
for B in (ZZ, QQ, K):
    x = B['x'].gen(); F = Frac(B['x'])
    half += [1/(2*x), F(3)/F(6*x), (-1)/(-2*x)]
    linear += [(2*x + 1)/(4*x - 6), (2*x + 1)*(3*x + 5)/((4*x - 6)*(3*x + 5)), (-2*x - 1)/(6 - 4*x)]
    constant += [F(1)/F(2), x/(2*x)]; poly += [3*x + 1, (3*x^2 + x)/x, F(3*x + 1)]; zero += [1/x - 1/x, F(0)]
    for X, Y in pairs(B):
        half += [1/(2*X), (1/(2*X + Y)).subs(y=0), (-1)/(-2*X)]
        linear += [(2*X + 1)/(4*X - 6), (2*X + 1)*(3*Y + 5)/((4*X - 6)*(3*Y + 5)), ((2*X + 1)/(4*X - 6 + Y)).subs(y=0), (-2*X - 1)/(6 - 4*X)]
        plane += [(X + 2*Y)/(3*Y^2 - 6*X), (X + 2*Y)*(X - Y)/((X - Y)*(3*Y^2 - 6*X)), (-X - 2*Y)/(6*X - 3*Y^2)]
        constant += [X/(2*X), ((X + Y)/(2*X + Y)).subs(y=0)]; poly += [3*X + 1, (3*X^2 + X)/X]; zero += [1/X - 1/X, 0/X]
report('1/(2*x)', half); report('(2*x + 1)/(4*x - 6)', linear); report('(x + 2*y)/(3*y^2 - 6*x)', plane)
report('1/2', constant); report('3*x + 1', poly); report('0', zero)
report('over Q(sqrt(2))', [g for t in (K['x'].gen(), K['x,y'].gen(0)) for g in (1/(s*t + 1), s/(2*t + s), (t + s)/((s*t + 1)*(t + s)))])
for q in (5, 9):
    F = GF(q, 'c'); c = F.gen() if q == 9 else F(2)
    report('over %s' % F, [g for t in (F['x'].gen(), F['x,y'].gen(0)) for g in (1/(c*t + 1), c/(c^2*t + c), (t + c)/((c*t + 1)*(t + c)))])
T = ZZ['x']['y']; u, v = T.base_ring().gen(), T.gen(); X, Y = ZZ['x,y'].gens()
report('ZZ[x][y]', [(u + 2*v)/(3*v^2 - 6*u), (X + 2*Y)/(3*Y^2 - 6*X)])
r = RR['x'].gen(); X, Y = RR['x,y'].gens(); x = QQ['x'].gen()
report('over RR', [1/(3*x), 1/(3*r), (1/x)/RR(3), 1/(3*X), r/(3*r^2)])
report('over RR', [(r + 2)/(3*r - 7), (X + 2)/(3*X - 7)])
w = SR['x'].gen(); X = QQ['x,y'].gen(0)
print(1/w == 1/X, 1/X == 1/w, 1/w != 1/X, 1/QQ['x'].gen() == 1/X, 1/X == 1/ZZ['x'].gen(), 1/ZZ['z'].gen() == 1/X)
x = ZZ['x'].gen(); X = PolynomialRing(QQ, 1, 'x').gen(0)  # (one variable, as a ring in several)
print(1/x == 1/X, 1/X == 1/x, 1/x == X, x/1 == X, hash(1/x) == hash(1/X))
# The same quotient over ZZ and over a finite field: equal, and one key (but where a coefficient, 6 or 5, is reduced or
# divided to another integer).
Q = [lambda x, y: x/y, lambda x, y: 1/x, lambda x, y: 2*x/y, lambda x, y: 6*x/y, lambda x, y: (x + 5)/y, lambda x, y: (x + 1)/(x + 2), lambda x, y: (x^2 + 3*x + 1)/(x^3 + 2), lambda x, y: 2*x/(2*y)]
def two(S): return S.gens() if S.ngens() == 2 else (S.gen(), S.gen() + 1)
for B in (GF(2), GF(5), GF(7), GF(9, 'c'), GF(25, 'c')):
    out = []
    for name in ('x', 'x,y'):
        for q in Q:
            a = q(*two(ZZ[name]))
            try: b = q(*two(B[name]))
            except ZeroDivisionError: out.append('-'); continue
            out.append((a == b, hash(a) == hash(b), len({a, b}), {a: 7}.get(b)) == (True, True, 1, 7) if a == b else 'unequal')
    print(B, *out)
# No hash can do this for every denominator: x/(2*y) and 3*x/y are different over ZZ, and both equal to the one fraction over GF(5).
x, y = ZZ['x,y'].gens(); X, Y = GF(5)['x,y'].gens()
print(x/(2*y) == 3*x/y, X/(2*Y) == 3*X/Y, x/(2*y) == X/(2*Y), 3*x/y == X/(2*Y), hash(X/(2*Y)) == hash(3*X/Y))
x, y = ZZ['x,y'].gens(); a = x/y
for q in (2, 3, 5, 7, 11, 13, 101):
    b = GF(q)(1)*a; print((a == b, hash(a) == hash(b), len({a, b}), {a: 7}.get(b)), end=' ')
print()
# Over SR: unequal, as in Sage.  The hashes differ (Sage: one hash), since equal quotients over SR, whose common factors
# aren't taken out, have one hash here: the row after it.
X, Y = x.change_ring(SR), y.change_ring(SR)
for a, b in ((x/y, X/Y), (x/(2*y), X/(2*Y)), ((2*x + 1)/(3*y + 1), (2*X + 1)/(3*Y + 1)), (1/(x + 2), 1/(X + 2))): print((a == b, hash(a) == hash(b), len({a, b}), {a: 7}.get(b)), end=' ')
print()
t = SR.var('t')
for a, b in ((X/Y, X^2/(X*Y)), (X/Y, (X + t)*X/((X + t)*Y)), (X/Y, t*X/(t*Y)), (X/Y, 2*X/(2*Y))): print((a == b, hash(a) == hash(b), len({a, b}), {a: 7}.get(b)), end=' ')
print()
