# LLL's keyword arguments (they were ignored), and matrices over QQ (their ring was lost).
def refused(label, f):
    try:
        print(label, f())
    except (TypeError, AttributeError) as e:
        print(label, type(e).__name__, '' if isinstance(e, AttributeError) else e)
print(matrix(ZZ, [[1]]).LLL(transformation=True))
A = block_diagonal_matrix(matrix(ZZ, [[101, 0], [51, 101]]), 2^885*identity_matrix(ZZ, 2), subdivide=False)
print(A.LLL(eta=0.501)[1, 0])
def unimodular(A, **kwds):
    R, U = A.LLL(transformation=True, **kwds)
    return U*A == R, abs(U.det()), U.base_ring(), R.base_ring()
print(unimodular(matrix(ZZ, [[1, 2, 3], [4, 5, 6], [7, 8, 10]])))
print(unimodular(matrix(ZZ, [[1, 2, 3], [2, 4, 6], [1, 0, 1]])), matrix(ZZ, [[1, 2, 3], [2, 4, 6], [1, 0, 1]]).LLL(transformation=True)[0][0])
print(unimodular(matrix(ZZ, [[3], [5], [7]])), unimodular(matrix(ZZ, 2, 3)), unimodular(matrix(ZZ, [[3, 5, 7]])))
print(unimodular(matrix(QQ, [[1/2, 1/3], [5, 7]])), unimodular(matrix(ZZ, 0, 3)))
print(matrix(QQ, [[1/2]]).LLL(), matrix(QQ, [[1]]).LLL().base_ring())
print(matrix(QQ, [[1/2, 1/3], [5, 7]]).LLL())
print(matrix(ZZ, [[2, 1], [0, 3]]).LLL(0.75, 0.51), matrix(ZZ, [[1]]).LLL(delta=1), matrix(ZZ, [[1]]).LLL(delta=0.9901))
for alg in ('fpLLL:wrapper', 'fpLLL:proved', 'fpLLL:heuristic', 'fpLLL:fast', 'NTL:LLL', 'pari'):
    print(alg, matrix(ZZ, [[2, 1], [0, 3]]).LLL(algorithm=alg).list())
refused('bogus', lambda: matrix(ZZ, [[1]]).LLL(algorithm='bogus'))
refused('bogus', lambda: matrix(QQ, [[1]]).LLL(algorithm='bogus'))
refused('delta 0.25', lambda: matrix(ZZ, [[1]]).LLL(delta=0.25))
refused('delta 1.1', lambda: matrix(ZZ, [[1]]).LLL(delta=1.1))
refused('eta 0.4', lambda: matrix(ZZ, [[1]]).LLL(eta=0.4))
refused('SR', lambda: matrix(SR, [[1]]).LLL())
# the reduction conditions at the parameters asked for, exactly, and the same lattice (one Hermite form)
def reduced(B, delta, eta):
    rows = [vector(QQ, r) for r in B.rows() if r != 0]
    star, mu = [], []
    for i, b in enumerate(rows):
        m = [b.dot_product(s)/s.dot_product(s) for s in star]
        if any(abs(c) > eta for c in m):
            return False
        t = b - sum((c*s for c, s in zip(m, star)), vector(QQ, [0]*len(b)))
        if star and t.dot_product(t) < (delta - m[-1]^2)*star[-1].dot_product(star[-1]):
            return False
        star.append(t)
    return True
for n, seed in ((3, 1), (5, 2), (8, 3), (10, 4)):
    A = matrix(ZZ, n, n, [((i + seed)^3*7919 + j^2*104729 + i*j*31337) % 1009 - 500 for i in range(n) for j in range(n)])
    # (delta = 1 is left to the exact case below: Sage's floating-point reduction can fail there)
    for delta, eta in ((99/100, 51/100), (999/1000, 501/1000)):
        R = A.LLL(delta=float(delta), eta=float(eta))
        print(n, delta, eta, reduced(R, delta - 1/10^9, eta + 1/10^9), R.hermite_form() == A.hermite_form())
