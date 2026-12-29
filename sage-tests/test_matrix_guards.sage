# Rows for places in the exact and rounded matrix code that no other program reaches.
s2, s3 = AA(2).sqrt(), AA(3).sqrt()
# a determinant with two square roots in one entry
print(matrix(AA, 2, [s2, s2 + s3, s3, 1]).det())
# an irreducible factor with multiplicity 2
B = matrix(GF(5), 2, [0, 2, 1, 0])
for l, V, e in block_diagonal_matrix(B, B).eigenspaces_right(format='galois', algebraic_multiplicity=True): print(l, V.dimension(), e)
# a defective matrix of rounded numbers: every vector v of a left eigenspace has v A = l v, and there is one
A = matrix(CDF, 2, [2, 3, 0, 2]); E = A.eigenspaces_left()
print([(l, V.dimension()) for l, V in E], all(v * A == l * v for l, V in E for v in V.basis()))
# coprime diagonal entries
t = QQ['t'].gen(); A = matrix([[t, 0], [0, t + 1]]); D, U, V = A.smith_form()
print(D, U * A * V == D, U.det().degree(), V.det().degree())
# dependence over the complex numbers, not over the real ones
print(len(matrix(CC, 2, [I, 0, 0, I]).maxspin(vector(CC, [1, 1]))))
# a column of tiny entries
print(matrix(RDF, 3, 2, [1, 1, 0, 1e-200, 0, 1e-200]).QR()[1][1, 1])
# entries that differ in a denominator only
K.<a> = QuadraticField(2); print(matrix(K, 1, 3, [a/2, a/3, a/2 + 1]).str())
# an eigenspace over SR of dimension 1 is not its subspace 0
x = SR.var('x'); A = matrix(SR, 2, [x, 1, 0, 1])
for l, V in A.eigenspaces_right(): print(l, V.dimension(), V == V.subspace([]), V.subspace([]) == V, V == V.subspace(V.basis()), all(bool(c == 0) for v in V.basis() for c in A * v - l * v))
# eigenspaces of rounded numbers need no NumPy
import sys
saved = sys.modules.get('numpy'); sys.modules['numpy'] = None
try: print([(l, E.dimension()) for l, E in matrix(RR, [[1, 2], [0, 3]]).eigenspaces_left()])
finally:
    if saved is None: del sys.modules['numpy']
    else: sys.modules['numpy'] = saved
# the Smith form alone, by name and by position
A = matrix([[t, 0], [0, t^2]]); print(A.smith_form(transformation=False) == A, A.smith_form(False) == A)
for A in (matrix(ZZ, [[2, 4], [6, 8]]), matrix(QQ, [[1, 2], [2, 4]]), matrix(GF(7), [[1, 2], [2, 4]]), matrix([[t, 1], [0, t]])):
    print(A.smith_form(transformation=False).list(), A.smith_form(False) == A.smith_form()[0], len(A.smith_form(True)))
# the integer kernel is one of integer vectors, whatever ring is named, over QQ and over ZZ
K = matrix(QQ, [[1, 2], [2, 4]]).integer_kernel(ring=QQ); print(K.basis_matrix().list(), vector(QQ, [1, -1/2]) in K)
print(matrix(ZZ, [[1, 2], [2, 4]]).integer_kernel(ring=QQ).basis_matrix().list())
# 1 and -1 are one element in characteristic 2
print(matrix(GF(2), [[1]]).str(minus_one='-'), matrix(GF(4, 'a'), [[1]]).str(plus_one='+', minus_one='-'))
# a matrix as an entry is a constant
f(u, v) = (u*v, u + v); M = f.derivative(); M[0, 0] = matrix(SR, [[u]]); print(M(2, 3).list())
# the Smith form with its transformations over SR, where only a diagonal matrix has one
print(matrix(SR, [[x]]).smith_form(), matrix(SR, 1, 2).smith_form())
# a vector of integers times a matrix over a finite field: independent over that field, where the integers' residues lie
A = matrix(GF(5), 2, [2, 0, 0, 2]); v = vector(ZZ, [1, 3]); print(A.maxspin(v), v * A == 2 * vector(GF(5), [1, 3]))
A = matrix(GF(5), 2, [0, 1, 2, 0]); v = vector(ZZ, [5, 0]); print(A.maxspin(v), vector(GF(5), [5, 0]) == 0, A.maxspin(vector(ZZ, [6, 0])))
A = matrix(GF(9, 'a'), 2, [2, 0, 0, 2]); v = vector(ZZ, [1, 2]); print(A.maxspin(v), v * A == 2 * vector(GF(9, 'a'), [1, 2]))
# matrix(R) and matrix(R, one argument) over ZZ and QQ
print(matrix(QQ).dimensions(), matrix(ZZ).dimensions(), matrix(QQ).base_ring(), matrix(ZZ).base_ring())
D = [[], (), [[]], {}, 0, 2, 4/2, [1, 2], [[1, 2], [3, 4]], range(3), {(0, 1): 2}, vector(ZZ, [1, 2]), vector(SR, [1, 2]), vector(RDF, [1, 2]), [vector([1, 2]), vector([3, 4])]]
D += [matrix(ZZ, 1, 2, [1, 2]), matrix(QQ, 1, 2, [1, 2]), matrix(SR, 1, 2, [1, 2]), matrix(RDF, 1, 2, [1, 2]), matrix(ZZ, 0, 3), matrix(GF(5), 0, 3), graphs.PathGraph(2)]
for R in (ZZ, QQ):
    for a in D + [(i for i in [1, 2])]:
        M = matrix(R, a); print(M.dimensions(), M.list(), M.base_ring() is R, end='; ')
    print()
for a in (vector(QQ, [1/2, 2]), {(1, 1): 1/2}, vector(GF(5), [1, 2]), [vector(GF(5), [1, 2])], matrix(GF(5), 1, 2, [1, 2])): M = matrix(QQ, a); print(M.dimensions(), M.list(), M.base_ring())
for R, a in [(ZZ, vector(QQ, [1/2, 2])), (ZZ, {(1, 1): 1/2})] + [(R, a) for R in (ZZ, QQ) for a in (1/2, 1.5, x, lambda i, j: i + j, '12')]:
    try: print(matrix(R, a))
    except TypeError: print('TypeError', end=' ')
print()
