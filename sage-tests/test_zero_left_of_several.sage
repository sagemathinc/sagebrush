# 0 == 0 for a ring of several variables beside another ring of polynomials or fractions
F = Frac(QQ['s']['x'])
print(QQ['y,z'](0) == F(0), F(0) == QQ['y,z'](0), QQ['y,z'](0) != F(0))
print(RR['y,z'](0) == F(0), F(0) == RR['y,z'](0), RR['y,z'](0) != F(0), F(0) != RR['y,z'](0))
print(QQ['s']['y,z'](0) == F(0), F(0) == QQ['s']['y,z'](0), QQ['s']['y,z'](2) == F(2), F(2) == QQ['s']['y,z'](2))
print(ZZ['s,t']['y,z'](0) == Frac(QQ['s,t']['x'])(0), Frac(QQ['s,t']['x'])(0) == ZZ['s,t']['y,z'](0))
# each row: over the base ring B, L(0) == R(0), L(0) != R(0), R(0) == L(0), R(0) != L(0) for L = B['y,z'] and each R
K.<a> = QuadraticField(2)
rings = [QQ['x'], QQ['w'], QQ['y'], ZZ['x'], QQ['y,w'], ZZ['y,w'], QQ['y,z'], GF(5)['y,w'], GF(7)['x'], RR['x'], CC['y'], RR['x,w'],
         K['x'], AA['x'], QQ['s']['x'], QQ['s']['y,w'], ZZ['x']['w'], QQ['t'], QQ['x']['y'], Frac(QQ['x']), Frac(RR['x']),
         Frac(GF(5)['x']), Frac(QQ['x,w']), Frac(QQ['y,z']), Frac(QQ['s']['x']), Frac(QQ['x']['y']), Frac(QQ['s,t']['x'])]
for B in (QQ, ZZ, GF(5), GF(4, 'c'), K, Zmod(6), AA, QQbar, RR, RDF, CC, CDF, RealField(100), QQ['s'], ZZ['s'], GF(5)['s'], QQ['s,t'], RR['s'], Frac(QQ['s'])):
    l = B['y,z'](0)
    print(B)
    print(' '.join(''.join('01'[bool(c)] for c in (l == R(0), l != R(0), R(0) == l, R(0) != l)) for R in rings))
