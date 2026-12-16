# Polynomial rings from exponent dictionaries (#15493), Sage 10.10.
import sys
sys.tracebacklimit = 0

def show(R, d):
    try:
        f = R(d)
        print(f, f.parent() == R)
    except Exception as e:
        print(type(e).__name__)

Z = ZZ['x']
Q = QQ['x']
P = GF(7)['x']
show(Z, {0: 0, 1: 1, 2: 2, 3: 0})
show(P, {0: -3, 1: -1, 2: -1})
show(Q, {0: 3, 1: -3})
show(Z, {4: '12', 0: -1, 2: 0})
show(Q, {5: -1/2, 1: '2/3'})
show(P, {5: 14, 3: 1/2, 0: 8})
show(GF(2)['x'], {-1: 1, 2: 1})
F = GF(9, 'b')
show(F['x'], {3: F.gen(), 2: 6, 0: 1/2})
show(F['x'], {-1: 1})
show(Zmod(8)['x'], {4: 16, 2: 1/3, 0: -2})
show(RR['x'], {3: 1/2, 1: -1, 4: 0})
show(CC['x'], {2: CC(1, 2), 0: 1/4})
K = NumberField(QQ['t'].gen()^2 - 2, 'a')
show(K['x'], {3: K.gen(), 1: 1/2})
show(Qp(5, 4)['x'], {4: 1, 1: 2})
show(Zp(5, 4)['x'], {2: 0, 0: 1})

for R in [Z, Q, P, F['x'], Zmod(8)['x'], RR['x'], CC['x'], K['x']]:
    print(R.base_ring())
    show(R, {})
    show(R, {2: 0, 0: 0})
    show(R, {'1': 2})
    show(R, {3/2: 2})
    show(R, {(2,): 3})
    show(R, {1: 'bad'})
    show(R, {1: None})

show(Z, {-1: 1})
show(Z, {-2: 0, 1: 1})
show(Z, {QQ(2): 1})
show(Z, {1.0: 1})
show(Z, {1: 1/2})
show(Q, {1.5: 2})
show(P, {1: 1/7})
show(P, {1: '1/2'})
show(Zmod(8)['x'], {1: 1/2})
for R in [RR['x'], CC['x'], K['x']]:
    show(R, {-1: 1})
    show(R, {-2: 3, 3: 2})

M = QQ['x,y']
show(M, {(1, 0): 2, (0, 1): 3})
show(M, {})
show(M, {(0, 1): 1/2, (2, 0): 0})
show(M, {1: 2})
show(M, {(1,): 2})
show(M, {(1, 0, 0): 2})
show(M, {(-1, 0): 2})
show(M, {(-1, 0): 0})
show(M, {('1', 0): 2})
show(M, {(3/2, 2): 1})
show(ZZ['x,y'], {(0, 1): 1/2})
show(GF(7)['x,y'], {(0, 1): 1/7})
for B in [ZZ, GF(7), F, Zmod(8), K, RR, CC]:
    show(PolynomialRing(B, 'x,y'), {(2, 1): 1, (0, 0): 1})
show(Q, {2: GF(7)(3)})
show(K['x'], {2: 'a', 0: GF(7)(3)})
show(RR['x'], {1: 1, (2,): 2})
show(PolynomialRing(RR, 'x,y'), {(1,): 1})
show(PolynomialRing(CC, 'x,y'), {(1, 2, 0): 1})
# A sequence or polynomial over a finite ring contributes a shifted block.
show(P, {2: [1, 2], 3: 1})
show(Zmod(8)['x'], {3: 6, 2: (1, 2)})
show(F['x'], {2: [1, 2], 3: 1})
show(F['x'], {1: QQ['u'].gen() + 1})
show(P, {1: P.gen() + 1})
show(P, {2: []})
show(Q, {2: [1]})
show(CC['x'], {1: [1, 2]})
show(CC['x'], {1: []})
show(K['x'], {1: [1, 2]})
show(K['x'], {1: []})

# Word-sized modular rings accept shifted blocks and integral rational
# indices. Larger moduli use scalar coefficients and list indices.
for B in [GF(7), Zmod(8), Zmod(2^64 - 1), Zmod(2^64), Zmod(2^70), GF(2^89 - 1)]:
    R = B['x']
    show(R, {1: [1, 2]})
    show(R, {1: []})
    show(R, {QQ(2): 3})
    show(R, {QQ(2): 0})
    show(R, {3/2: 0})
    show(R, {2: 3})
    show(R, {(2,): 3})
for B in [ZZ, QQ, RR, CC, RDF, CDF, K]:
    show(B['x'], {QQ(2): 3})

# Inexact multivariate rings convert keys even for zero terms.
for B in [RR, CC, RDF, CDF]:
    M = B['x,y']
    show(M, {('1', 0): 0})
    show(M, {1: 0})
    show(M, {(0, 1): 1, (0, '0'): 0})
    show(M, {(1, 0, '0'): 0})
    show(M, {(1, 0, 2): 0})
    show(M, {(3/2, 0): 0})
for B in [ZZ, QQ, GF(7), F, Zmod(8), K]:
    show(B['x,y'], {('1', 0): 0})

# None is not a zero coefficient in large binary extensions.
E = GF(2^17, 'e')
for B in [F, GF(2^15, 'u'), GF(2^16, 'v'), E]:
    show(B['x'], {1: None})
    show(B['x,y'], {(1, 0): None})
    show(B['x'], {1: [None, 1]})
    show(B['x'], {1: 0})

# A negative degree discards the whole block only after conversion.
for B in [GF(2), F, E]:
    R = B['x']
    show(R, {-1: 'bad'})
    show(R, {-1: 1/2})
    show(R, {-1: 1/3})
    show(R, {-1: [1, 'bad']})
    show(R, {-1: [1, 1], 1: 1})
    show(R, {1: 1, -1: None})

# A polynomial block differs from a polynomial used as a coefficient.
for B in [F, E]:
    R = B['x']
    show(R, {1: RR['t'].gen() + 1})
    show(R, {1: [R.gen(), 1]})
    show(R, {-1: [R.gen(), 1]})
    show(R, {1: [R(1), 1]})
    show(R, {1: R.gen() + 1})
    show(R, {1: QQ['t'].gen() + 1})
    show(R, {1: [ZZ['t'].gen(), 1]})
    show(R, {1: [QQ['t'].gen(), 1]})
    show(R, {1: [RR['t'].gen(), 1]})
    show(R, {1: K['t'].gen()})
    show(B['x,y'], {(1, 0): R.gen()})
    show(B['x,y'], {(1, 0): RR['t'].gen() + 1})

# Two nonzero exact terms with the same truncated exponent disappear
# together, even with unequal magnitudes. A third term survives.
for B in [QQ, ZZ, GF(7), F, E, Zmod(8), Zmod(2^70), K]:
    M = B['x,y']
    show(M, {(1, 0): 1, (3/2, 0): -1})
    show(M, {(1, 0): 1, (3/2, 0): 2})
    show(M, {(1, 0): 1, (3/2, 0): 0})
show(QQ['x,y'], {(1, 0): 1, (3/2, 0): 2, (4/3, 0): 3})
show(QQ['x,y'], {(0, 3/2): 2, (0, 1): 1, (1, 0): 4})
show(RR['x,y'], {(1, 0): 1, (3/2, 0): 2})
show(RR['x,y'], {(1, 0): 1, (3/2, 0): 0})
