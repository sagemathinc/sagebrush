# A polynomial beside a matrix or a vector over a number field, QQ or ZZ: scalar, sum, block and determinant
import warnings; warnings.formatwarning = lambda m, c, *a, **k: f"{c.__name__}: {m}\n"
def t(name, f):
    try:
        r = f()
        print(name, r.list() if hasattr(r, "nrows") else r)
    except (TypeError, ValueError, ArithmeticError, NotImplementedError) as e:
        print(name, type(e).__name__)
K.<s> = QuadraticField(2); x = polygen(QQ); y = polygen(K); z = ZZ['z'].gen(); I2 = identity_matrix(2)
A = matrix([[s, 1], [2, 1/2]]); C5 = matrix([[CyclotomicField(5).gen(), 1], [0, 2]])
# the characteristic polynomial, written out
print((x*I2 - A).det(), "|", (z*I2 - A).det(), "|", (y*I2 - A).det(), "|", A.charpoly())
print((x*identity_matrix(QQ, 2) - matrix(QQ, [[1/2, 1], [3, 4]])).det())
for n, p in [("x", x), ("z", z), ("y", y)]:
    for m, M in [("A", A), ("Q", matrix(QQ, [[1/2, 1], [3, 4]])), ("Z", matrix(ZZ, [[1, 1], [3, 4]]))]:
        for k, f in [("p*M", lambda: p*M), ("M*p", lambda: M*p), ("p - M", lambda: p - M), ("M + p", lambda: M + p), ("p*I - M", lambda: p*I2 - M), ("M*(p*I)", lambda: M*(p*I2)),
                     ("augment", lambda: (p*I2).augment(M)), ("stack", lambda: M.stack(p*I2)), ("diagonal", lambda: diagonal_matrix([p, p]) - M), ("M*vector", lambda: M*vector([p, 1])), ("p*row", lambda: p*vector(M.row(0)))]:
            t(n + " " + m + " " + k, f)
for k, f in [("x*C5", lambda: x*C5), ("det(x*I - C5)", lambda: (x*I2 - C5).det())]:
    t(k, f)
# a vector or a list is no scalar beside a polynomial: it was read as an element's coordinates
for n, v in [("QQ", vector(QQ, [1/2, 1])), ("ZZ", vector(ZZ, [1, 1])), ("ZZ^4", vector(ZZ, [1, 2, 3, 4])), ("K", vector(K, [s, 1])), ("list", [1/2, 1]), ("tuple", (1/2, 1))]:
    for k, f in [("y*v", lambda: y*v), ("y + v", lambda: y + v), ("v + y", lambda: v + y), ("y - v", lambda: y - v), ("y/v", lambda: y/v), ("y % v", lambda: y % v), ("y == v", lambda: y == v)]:
        t(n + " " + k, f)
# blocks keep their subdivision lines where a number field meets QQ
Q = matrix(QQ, [[1, 2], [3, 4]])
print(block_matrix([[A, Q]])); print(block_matrix([[Q, A]])); print(block_matrix([[A, 1], [0, A]])); print(block_matrix([[A, Q]], subdivide=False))
