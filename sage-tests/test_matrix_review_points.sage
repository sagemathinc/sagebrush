# Points of a review of the matrix code, with Sage 10.10's output.
def show(f):
    try: print(f())
    except Exception as e: print(type(e).__name__)

# texts of entries: a function or a dictionary gets elements of the ring
print(matrix(ZZ, [[2]]).str(lambda x: str(x.is_prime())), matrix(QQ, [[2]]).str(lambda x: str(x.denominator())))
M = matrix(ZZ, [[1, 0], [2, -1]])
print(M.str({1: 'one', 2: 'II'}, minus_one='*', plus_one='I')); print(M.str(repr)); print(M.str(zero='.', plus_one='+'))
print(matrix(GF(9, 'b'), [[0, 1, 2]]).str(zero='.', plus_one='+', minus_one='-'), matrix(QQ, [[1/2, 2]]).str({1/2: 'h'}))
show(lambda: M.str(lambda x: x))

# QR of a column, also with entries near the largest and the smallest doubles
print([matrix(RDF, [[a], [a]]).QR()[1][0, 0] for a in (1, 1.e308)], matrix(CDF, [[1], [1]]).QR()[1][0, 0])
Q, R = matrix(RDF, [[3, 1], [4, 2], [0, 5]]).QR()
print((Q*R - matrix(RDF, [[3, 1], [4, 2], [0, 5]])).norm() < 1e-14, Q.dimensions(), R.dimensions(), Q.is_immutable(), R[1, 0] == 0)
Q, R = matrix(RDF, [[1e-310], [2e-310]]).QR(); print(abs(R[0, 0]/2.23606797749979e-310 + 1) < 1e-10)

# eigenspaces, one for each irreducible factor or for each eigenvalue
K = QuadraticField(2, 'a'); A = matrix(K, [[0, 1], [-1, 0]])
print([l for l, E in A.eigenspaces_left(format='galois')], [E.base_ring() for l, E in A.eigenspaces_right(format='galois', var='w')])
print(A.eigenspaces_right(format='galois')[0][1].basis_matrix())
print(matrix(K, [[K.gen(), 1], [0, 1]]).eigenspaces_right(format='galois', algebraic_multiplicity=True))
print(matrix(GF(5), [[0, 1], [2, 0]]).eigenspaces_right(format='galois', var='w')[0][0])
print(matrix(QQ, 3, [1, 0, 0, 0, 0, 2, 0, 1, 0]).eigenspaces_left(format='galois', var='c'))
show(lambda: matrix(GF(5), [[0, 1], [2, 0]]).eigenspaces_right()); show(lambda: matrix(QQ, 2, 3).eigenspaces_left()); show(lambda: M.eigenspaces_left(format='no'))
A = matrix(QQbar, 2, 2, [1, 1, QQbar(I), 1]); B = matrix(AA, 2, 2, [1, 1, 1, AA(2).sqrt()])
print(A.eigenspaces_right()); print(A.eigenspaces_left()); print(B.eigenspaces_right(format='galois')); print(B.left_eigenspaces())
print(B.eigenvalues(), matrix(AA, [[AA(2).sqrt()]]).eigenspaces_right())
print(matrix(RR, 2, [1, 2, 0, 3]).eigenspaces_left())
E = matrix(QQ, [[1, 2], [0, 3]]).eigenspaces_right()[0][1]
print(E.zero(), E.zero().parent() == E, E.span([[1, 0]]), E.span(E.basis()) == E)
for R in (GF(5), GF(9, "b"), K, QQbar): print(matrix(R, 2, [1, 2, 0, 3]).left_eigenmatrix(), matrix(R, 2, [2, 1, 0, 2]).eigenmatrix_left())
show(lambda: matrix(GF(5), 2, 3).eigenmatrix_left()); show(lambda: matrix(GF(5), 2).eigenvectors_left(matrix(GF(5), 2))); show(lambda: matrix(Zmod(6), 0).eigenspaces_left())

# invariant subspaces
for R in (RDF, RR, CC): print((R(1/10)*identity_matrix(R, 2)).maxspin(vector(R, [3, 2])))
t = polygen(QQ)
print(identity_matrix(QQ, 2).maxspin(vector(QQ, [0])), identity_matrix(QQ, 2).maxspin(vector(QQ, [0, 0])), matrix([[0*t]]).maxspin(vector(AA, [2])), matrix([[0*t]]).maxspin(vector(QQbar, [2])))

# Smith form and elementary divisors
t = QQ['t'].gen(); A = matrix([[t, 1], [0, t]]); D, U, V = A.smith_form(); print(D.list(), U*A*V == D, U.det().degree(), V.det().degree())
t = GF(5)['t'].gen(); A = matrix(2, 3, [t, t^2, 0, 0, t, t^2 + t]); D, U, V = A.smith_form(); print(U*A*V == D, [x.monic() for x in A.elementary_divisors()])
print([matrix(R, 2).elementary_divisors() for R in (Zmod(6), SR, RR, RDF, CC, GF(5))])
t = QQ['t'].gen(); print(diagonal_matrix([t, 2*t^0, 0*t]).elementary_divisors(), diagonal_matrix([0*t, 2*t, 3*t]).elementary_divisors())
t = ZZ['t'].gen(); print(diagonal_matrix([2*t, 0*t]).elementary_divisors(), matrix([[2*t, 4*t^2, 2*t]]).elementary_divisors())

# assignments
f(u, v) = (u*v, u + v); M = f.derivative(); M[0, 0] = matrix([[1]]); print(M(2, 3).list(), M.base_ring())
M[1] = [u, 3]; print(M[1, 1], M[1], M.base_ring()); show(lambda: M.__setitem__((0, 1), None))
for R in (RDF, RR, CC, CDF):
    A = matrix(R, 2); A[0] = [1, QQ['t'](1/2)]; print(A[0])
for R in (CC, CDF, ComplexField(100)):
    A = matrix(R, 2); A[0] = [1, None]; print(A[0])
A = matrix(CDF, 2); A[0] = [1, '2/3']; print(A[0])
A = matrix(QQ, 3, range(9)); show(lambda: A.__setitem__(0, [7, 8, 'x'])); print(A); A[::-1] = A; print(A)
show(lambda: A.__setitem__(0, [7, 8])); print(A[0])
N = NumberField(polygen(QQ)^2 - 2, 'a'); show(lambda: matrix(SR, 2).__setitem__((0, 0), N.gen()))

# copies
from copy import deepcopy
for R in (GF(5), GF(4, 'c'), QQ):
    A = matrix(R, 2); A.set_immutable(); print(copy(A).is_immutable(), deepcopy(A).is_immutable())
