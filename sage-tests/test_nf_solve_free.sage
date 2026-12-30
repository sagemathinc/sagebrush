# M.solve_right(b, extend=False) with polynomials in b, where a solution is not unique: which one it is.
from itertools import product
P.<z> = QQ[]
def sol(M, b, **k):
    try:
        x = M.solve_right(b, **k)
        return "%s over %s" % (x, x.base_ring())
    except (ValueError, TypeError) as e:
        return type(e).__name__
for B in (QQ, GF(3), AA, QuadraticField(2, 'a')):
    R = B['z']; g = R.gen()
    for e in product((0, 1, 2), repeat=3):
        print(e, sol(matrix(B, [e]), vector(R, [g]), extend=False))
Ms = ([[1, 0, 3, 2], [1, 3, -3, 1], [3, 2, 3, 3]], [[0, 2, 1], [0, 4, 3]], [[1, 2, 3], [2, 4, 6], [1, 1, 1]], [[0, 0], [0, 0]], [[1, 0, 0, 1], [0, 0, 0, 0], [1, 1, 0, 1]], [[1, 1], [1, 1], [2, 0]])
for m in Ms:
    for B in (ZZ, QQ, GF(7), GF(9, 'c'), AA, QQbar):
        R = (QQ if B is ZZ else B)['z']; M = matrix(B, m)
        b = M * vector(R, [R.gen()^j + j for j in range(M.ncols())])
        print(sol(M, b, extend=False), '|', sol(M.transpose(), vector(R, [1] * M.ncols()), extend=False))
