# The Smith form over ZZ with transforms, and the elementary divisors.  D is
# determined by the matrix and printed; U and V are not unique (Sagebrush's
# can differ from Sage's), so they are only checked: U A V == D and
# |det U| = |det V| = 1.  The matrices come from fixed formulas, so both
# systems see the same input.  One line per item, an error printed as its
# name.  The .out is Sage 10.10's.
def formula(r, c, f):
    return matrix(ZZ, r, c, [f(i, j) for i in range(r) for j in range(c)])
def check(A):
    try:
        D, U, V = A.smith_form()
        k = min(A.nrows(), A.ncols())
        ok = U * A * V == D and abs(U.det()) == 1 and abs(V.det()) == 1
        ok = ok and U.dimensions() == (A.nrows(), A.nrows()) and V.dimensions() == (A.ncols(), A.ncols())
        return (ok, [D[i, i] for i in range(k)], D.dimensions())
    except Exception as ex:
        return type(ex).__name__
def divisors(A):
    try:
        return A.elementary_divisors()
    except Exception as ex:
        return type(ex).__name__
cases = [
    formula(30, 30, lambda i, j: (i * i * 7 + j * 13 + i * j * 5) % 201 - 100),
    formula(40, 40, lambda i, j: (i * 31 + j * j * 17 + 3 * i * j) % 5 - 2),
    formula(12, 12, lambda i, j: (i + 1) * (j + 2) % 7 + (i == j) * 6),
    formula(20, 25, lambda i, j: (i * 11 + j * 7 + i * j) % 41 - 20),
    formula(25, 20, lambda i, j: (i * 3 + j * j * 5 + 2 * i * j) % 61 - 30),
    formula(15, 15, lambda i, j: (i % 4 + 1) * (j % 5 - 2) + (i % 3) * (j % 2)),
    formula(10, 10, lambda i, j: 6 * ((i * 7 + j * 3) % 9 - 4)),
    formula(6, 6, lambda i, j: [2, 4, 12, 24, 72, 720][i] if i == j else 0),
    diagonal_matrix(ZZ, [6, 4, 10, 15]),
    matrix(ZZ, [[-12]]),
    matrix(ZZ, 4, 3, 0),
    matrix(ZZ, 3, 4, [0, 0, 0, 0, 0, 0, 6, 0, 0, 0, 0, 0]),
    matrix(ZZ, 0, 3, []),
    matrix(ZZ, 3, 0, []),
    matrix(ZZ, 2, 2, [2**100 + 1, 3**70, 5**50, 7**40]),
]
for A in cases:
    print(check(A))
    print(divisors(A))
