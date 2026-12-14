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
