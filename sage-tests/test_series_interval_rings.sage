# A series equals a real interval when it is a constant that may be the interval's number: over polynomials, fractions
# and series too.  A fraction divided by a real infinity is 0.
def T(f):
    try: return f()
    except Exception as e: return type(e).__name__
I = [RIF(1), RIF(1, 2), RIF(2, 3), RIF(0)]
P = QQ['x']; x = P.gen(); M = QQ['x,y']
rings = [('SR', SR, [SR(1), SR(0), SR(1)/2]), ('QQ[x,y]', M, [1, 0, M.gen(0), QQ(1)/2]), ('ZZ[x,y]', ZZ['x,y'], [1, 0]), ('QQ[x]', P, [1, 0, x]),
         ('Frac QQ[x]', Frac(P), [1, 0, 1/x]), ('Frac QQ[x,y]', Frac(M), [1, 0]), ('QQ[x][s]', P['s'], [1, 0]), ('AA[x]', AA['x'], [1]), ('RR[x]', RR['x'], [1]),
         ('QQ[x]/(x^2+1)', P.quotient(x^2 + 1), [1]), ('QQ[[u]]', QQ[['u']], [1]), ('QQ((u))', LaurentSeriesRing(QQ, 'u'), [1]), ('GF(9)', GF(9, 'a'), [1])]
for name, B, cs in rings:
    for kind, S in (('L', LaurentSeriesRing(B, 't')), ('P', PowerSeriesRing(B, 't'))):
        t = S.gen()
        for c in cs:
            f = S(c)
            if name == 'SR' and kind == 'P': i = [j for j in I if j.lower() == j.upper()]
            else: i = I
            print(name, kind, c, [T(lambda: f == j) for j in i], [T(lambda: j == f) for j in i], [T(lambda: f != j) for j in i], T(lambda: f + t == RIF(1)), T(lambda: f + O(t) == RIF(1)))
print('-- a fraction and an infinity')
for name, K in (('RR', RR), ('RealField(100)', RealField(100))):
    F = Frac(K['y']); y = F.gen()
    for f in (F(0), F(1), 1/y, y, (y + 1)/(y^2 + 3)):
        print(name, f, [T(lambda: (f/c, parent(f/c))) for c in (RR('inf'), RR('-inf'), RealField(100)('inf'), RR(2))])
print('-- the fraction, its denominator and its value')
for K in (RR, RealField(100)):
    Y = K['y']; y = Frac(Y).gen()
    for f in (1/y, (y + 1)/(y^2 + 3), (2*y + 1)/y^2, 1/(3*y)):
        for c in (K('inf'), K('-inf'), Y(K('inf'))):
            q = f/c; print(q, q.numerator(), q.denominator(), q(0), q(2), q == 0, T(lambda: 1/q), q + 1/y)
print('-- series over series, polynomials over series, intervals')
U = PowerSeriesRing(QQ, 'u'); u = U.gen(); V = LaurentSeriesRing(QQ, 'u'); v = V.gen(); W = PowerSeriesRing(U, 'w'); w = W.gen(); VV = LaurentSeriesRing(V, 'w'); VU = LaurentSeriesRing(U, 'w'); UV = PowerSeriesRing(V, 'w')
IU = PowerSeriesRing(RIF, 'u'); IV = LaurentSeriesRing(RIF, 'u'); K = QuadraticField(2, 's')
J = [RIF(1), RIF(1, 2), RIF(0), RIF(-1, 1), RIF(2, 3)]
rings = [('U', U, [1, 0, u, 1 + O(u^3), O(u^3), O(u^0), 2 + O(u), 1 + u + O(u^2)]), ('V', V, [1, 0, 1/v, 1 + O(v^3), O(v^3), O(v^-1), 2 + O(v)]),
         ('W', W, [1, 0, 1 + O(u^2), 1 + O(w^2), 1 + O(u^2)*w, 1 + O(u^2) + O(w^2)]), ('VV', VV, [1, 0, 1 + O(v^2)]), ('VU', VU, [1, 1 + O(u^2)]), ('UV', UV, [1, 1 + O(v^2)]),
         ('IU', IU, [1, 0, RIF(1, 2), 1 + O(IU.gen()^2), IU([1, RIF(-1, 1)])]), ('IV', IV, [1, 0, RIF(1, 2), 1 + O(IV.gen()^2), IV([1, RIF(-1, 1)])]),
         ('RIF', RIF, [1, 0, RIF(1, 2), RIF(0, 1)]), ('RIF[x,y]', RIF['x,y'], [1, 0, RIF(1, 2), RIF['x,y'].gen(0)]), ('V[x,y]', V['x,y'], [1, 0, V(1) + O(v^2)]), ('U[x,y]', U['x,y'], [1, 0]),
         ('Frac V[x,y]', Frac(V['x,y']), [1, 0]), ('QQ[x,y]((u))', LaurentSeriesRing(QQ['x,y'], 'u'), [1, 0]), ('QQ[s][x,y]', QQ['s']['x,y'], [1, 0]),
         ('K[x]', K['x'], [1, 0, K.gen()]), ('K[x,y]', K['x,y'], [1, 0]), ('AA[x]', AA['x'], [1, 0, AA(2).sqrt()]), ('QQbar[x]', QQbar['x'], [1, 0]), ('RR[[u]]', PowerSeriesRing(RR, 'u'), [1])]
for name, B, cs in rings:
    for kind, S in (('P', PowerSeriesRing(B, 't')), ('L', LaurentSeriesRing(B, 't'))):
        t = S.gen()
        for n, c in enumerate(cs):
            c = B(c)
            for m, f in (('c', S(c)), ('c + O(t^2)', S(c) + O(t^2)), ('1 + c*t', S([B(1), c]))):
                print(name, kind, m, n, [(T(lambda: f == j), T(lambda: j == f)) for j in J], [T(lambda: f != j) for j in J])
print('-- symbolic numbers that were rounded')
for c in (SR(RR(1)), SR(RR(0.5)), SR(RDF(1)), SR(CC(1)), SR(RealField(100)(1)), SR(RR(0)), sqrt(SR(2))^2):
    for S in (PowerSeriesRing(SR, 't'), LaurentSeriesRing(SR, 't')):
        print(c, [(T(lambda: S(c) == j), T(lambda: j == S(c)), T(lambda: S(c) != j)) for j in (RIF(1), RIF(0), RIF(2), RIF(3))])
print('-- a constant term that is unknown')
for name, B in (('ZZ', ZZ), ('QQ', QQ), ('RIF', RIF), ('U', U), ('V', V), ('AA', AA), ('QQ[x]', QQ['x']), ('QQ[x,y]', QQ['x,y']), ('IU', IU), ('IV', IV), ('SR', SR)):
    for kind, S in (('P', PowerSeriesRing(B, 't')), ('L', LaurentSeriesRing(B, 't'))):
        t = S.gen()
        fs = [((1 + O(t)) - 1)/t, (1 + O(t^2) - 1 - t)/t^2, O(t^-1), 1 + O(t^-2), t^-1 + O(t^0), t^-1 + O(t^-1), 1 + O(t)]
        for n, f in enumerate(fs):
            print(name, kind, n, [(T(lambda: f == j), T(lambda: j == f), T(lambda: f != j)) for j in (J if name != 'SR' else [RIF(1), RIF(0), RIF(2)])])
print('-- an interval with 0 in it, in a nested Laurent series')
for name, B in (('IU', IU), ('IV', IV)):
    S = LaurentSeriesRing(B, 't'); t = S.gen()
    for c in (RIF(0, 1), RIF(-1, 1), RIF(1, 2)):
        for n, f in enumerate((S(B(c)), S([1, B(c)]), S(B(c)) + O(t^3), S([1, B(c)]) + O(t^3))):
            print(name, c, n, [(T(lambda: f == j), T(lambda: j == f), T(lambda: f != j)) for j in J])
