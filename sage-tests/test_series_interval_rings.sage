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
