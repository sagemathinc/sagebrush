# Matrices over GF(p) built from plain ints (held packed in sagebrush): every
# reader of the rows gives the same output as Sage, before and after the rows
# are first read, and entries set while packed or after agree.
from copy import copy, deepcopy
F = GF(7)
def M(m, n, k=1):
    return matrix(F, m, n, [((i * 5 + j * 3 + k) * (i + 2 * j + 1)) % 11 - 4 for i in range(m) for j in range(n)])

A = M(3, 4)
B = M(4, 3, 2)
S = M(3, 3, 5)
print(A.nrows(), A.ncols(), A.dimensions())
print(A)
print(latex(A))
print(A[1, 2], A[-1, -1], A[0], A[1:3], A[:, 1], A[0, 1:3])
print(A.rows(), A.columns(), A.row(1), A.column(2), A.list())
print(A.transpose(), A == M(3, 4), A != M(3, 4, 9), A + M(3, 4, 2), -A, A - A)
print(A * B, 3 * A, A * 2, B * vector(F, [1, 2, 3]), vector(F, [1, 2, 3]) * A)
print(A.echelon_form(), A.pivots(), A.rank())
print(S.det(), S.inverse(), ~S, S.charpoly(), S.trace(), S.diagonal())
print(A.right_kernel(), A.kernel(), A.image())
print(S.solve_right(vector(F, [1, 2, 3])), S.solve_right(M(3, 2, 4)))
print(A.is_zero(), matrix(F, 2, 2, [0, 0, 0, 0]).is_zero())
print(A.augment(M(3, 1, 3)), A.stack(M(1, 4, 6)))
print(A.change_ring(GF(7)), A.lift())
print(copy(A), deepcopy(A), A.parent(), A.base_ring())
print(A.echelon_form().rank(), A.echelon_form().pivots(), (A * B).det())
print(matrix(F, 2, 2, [7, -7, 14, 700001]), matrix(F, 2, 2, [2^70, -2^70, 1, 0]))
print(matrix(GF(2), 3, 3, [1, 1, 0, 0, 1, 1, 1, 0, 1]).rank(), matrix(GF(2), 3, 3, [1, 1, 0, 0, 1, 1, 1, 0, 1]).det())
# entries set while packed, then the rows read
C = M(3, 3, 1)
C[0, 0] = 5
C[-1, 1] = F(3)
C[2, 2] = 10
print(C, C.det(), C.rank(), C[0, 0], C[2, 1])
# rows read first, then entries set, then the fast paths
D = M(3, 3, 1)
print(D.rows())
D[1, 1] = 4
print(D.det(), D.rank(), D.echelon_form(), D.pivots())
# an echelon form (a packed result), copied, used as an input
E = copy(M(4, 4, 3).echelon_form())
E[3, 3] = 1
print(E, E.det(), E.rank(), E * E)
# immutable: setting an entry is refused, the matrix unchanged
G = M(2, 2, 1)
G.set_immutable()
try:
    G[0, 0] = 1
except ValueError as e:
    print("ValueError", e)
print(G, hash(G) == hash(M(2, 2, 1).set_immutable() or G))
# out-of-range and non-integer indices keep their errors
for bad in [(3, 0), (0, 5), (1.5, 0)]:
    try:
        A[bad]
    except (IndexError, TypeError) as e:
        print(type(e).__name__, e)
# a larger prime and the empty shapes
H = matrix(GF(1000003), 2, 2, [1, -1, 999999999, 5])
print(H, H.det(), H.rank())
print(matrix(F, 0, 3, []), matrix(F, 2, 0, []), matrix(F, 0, 3, []).rank())
# a value whose conversion reads the matrix, assigned into it
A2 = matrix(F, 2, 2, [1, 2, 3, 4])
class RowSum:
    def __int__(self):
        return int(sum(A2.row(0)))
    def _integer_(self, ring):
        return ring(int(self))
A2[1, 1] = RowSum()
print(A2[1, 1], A2.list())
# the type, copies and pickling of a packed matrix
import pickle
A3 = matrix(F, 2, 2, [1, 2, 3, 4])
print(type(A3) is type(copy(A3)), type(A3) is type(matrix(F, [[F(1)]])), pickle.loads(pickle.dumps(A3)) == A3)
print(pickle.loads(pickle.dumps(A3.echelon_form())) == A3.echelon_form(), A3.nrows(), A3[1, 0])
# a huge composite modulus: built as before, without testing its primality
print(matrix(Zmod(2^16384 + 1), 1, 1, [1])[0, 0], matrix(Zmod(2^16384 + 1), 1, 1, [1]).nrows())
