# Exact elimination over AA with unrelated square roots and cube roots: the answers, and that they take seconds, not minutes.
import time
def timed(f):
    t = time.time(); r = f(); return r, time.time() - t < 10
A = diagonal_matrix(AA, [AA(p).sqrt() for p in (2, 3, 5, 7, 11, 13)])
r, quick = timed(lambda: A.rank()); print(r); print(quick)
B = diagonal_matrix(AA, [AA(2).sqrt(), AA(3).nth_root(3), AA(5).nth_root(5)])
r, quick = timed(lambda: B.rank()); print(r); print(quick)
r, quick = timed(lambda: B.solve_right(vector(AA, [1, 2, 3]))); print(r); print(quick)
r, quick = timed(lambda: B.det()); print(r); print(quick)
C = matrix(QQbar, 100, 100, [QQbar(2).sqrt(), QQbar(3).sqrt() + 1] * 5000)
r, quick = timed(lambda: len(str(C))); print(r); print(quick)
# the span of v, v A, v A^2, ... of integer vectors: of full rank, and one that ends half way
M = matrix(ZZ, 60, 60, lambda i, j: (i*j + 3*i + 7*j^2 + 5) % 101 - 50); e = vector(ZZ, [1] + [0]*59)
r, quick = timed(lambda: len(M.maxspin(e))); print(r); print(quick)
N = block_diagonal_matrix(M[:30, :30], M[30:, 30:])
r, quick = timed(lambda: len(N.maxspin(e))); print(r); print(quick)
# the span of v, v A, v A^2, ... for four, three and nine unrelated square roots, and the eigenvectors of the first matrix
r = lambda n: AA(n).sqrt()
A = matrix(AA, 2, [r(2), r(3), r(5), r(7)])
s, quick = timed(lambda: len(A.maxspin(vector(AA, [1, 1])))); print(s); print(quick)
s, quick = timed(lambda: len(matrix(AA, 3, [r(2), r(3), r(5), r(3), r(5), r(2), r(5), r(2), r(3)]).maxspin(vector(AA, [1, 0, 0])))); print(s); print(quick)
s, quick = timed(lambda: len(matrix(AA, 3, [r(n) for n in (2, 3, 5, 6, 7, 10, 11, 13, 14)]).maxspin(vector(AA, [1, 0, 0])))); print(s); print(quick)
s, quick = timed(lambda: [(z, len(V)) for z, V, e in A.eigenvectors_right()]); print(s); print(quick)
