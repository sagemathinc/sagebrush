# M.solve_right(b, extend=False) and M.solve_left with polynomials in b: integral systems with many solutions, residues that
# vanish, systems without a solution whatever check is, matrices b, real and complex fields; and v/M where there is no common ring
z = ZZ['z'].gen(); t = QQ['t'].gen(); u = GF(7)['z'].gen()
def nm(P): return str(P).replace("Univariate Polynomial Ring in ", "").replace("Fraction Field of", "Frac")
def r(f):
    try: x = f(); return "%s : %s" % (str(x).replace("\n", "; "), nm(x.base_ring()))
    except (ValueError, TypeError, NotImplementedError) as e: return "%s: %s" % (type(e).__name__, e)
def show(M, b):
    c = b.transpose() if hasattr(b, "transpose") else b
    print(nm(M.base_ring()), M.rows(), "|", str(b).replace("\n", "; "), "|", *[r(e) for e in (lambda: M.solve_right(b, extend=False), lambda: M.transpose().solve_left(c, extend=False), lambda: M.solve_right(b, check=False, extend=False))], sep=" ; ")
# over ZZ: the first independent columns
for m in ([[1, 1]], [[1, 2]], [[2, 4]], [[0, 1]], [[0, 2]], [[0, 0]], [[1, 1, 1]], [[0, 1, 1]], [[-2, 0, 4]], [[1], [1]], [[2], [4]], [[1, 1], [0, 1]], [[1, 2], [3, 4]], [[1, 2], [2, 4]], [[1, 0, 1], [0, 1, 1]], [[1, 2, 3], [4, 5, 6]], [[2, 0, 4], [4, 0, -1]], [[1, 1], [4, 3], [2, 6]]):
    M = matrix(ZZ, m); n = M.nrows()
    for b in ([z]*n, [2*z + 4]*n, [z^i for i in range(n)], list(M*vector([z + i for i in range(M.ncols())])), [0*z]*n):
        show(M, vector(ZZ['z'], b))
    show(M, M*matrix([[z, 2], [1, z^2], [z + 1, 0]][:M.ncols()])); show(M, matrix([[z, 2]]*n))
print()
# residues that vanish, and systems without a solution
for F in (GF(7), GF(3), QQ, AA, QQbar, QuadraticField(2, 'e')):
    for m, b in (([[0]], [7*z]), ([[0, 0]], [7*z + 7]), ([[0]], [z]), ([[0, 0]], [7*z + 1]), ([[0]], [0*z]), ([[2]], [7*z]), ([[2, 0]], [7*z + 1]), ([[1], [1]], [z, 2*z]), ([[1], [1]], [z, 8*z]), ([[1, 1], [1, 1]], [z, 2*z]), ([[1, 2], [2, 4]], [z, 2*z]), ([[1], [2]], [z, 3*z])):
        show(matrix(F, m), vector(b))
    for m, b in (([[2]], [[z]]), ([[1, 1]], [[z, 2]]), ([[1, 1], [1, 1]], [[z], [z]]), ([[1, 1], [1, 1]], [[z], [2*z]]), ([[1, 2], [3, 5]], [[z, 1], [z^2, z]]), ([[1], [2]], [[z], [2*z]]), ([[0]], [[21*z]]), ([[0]], [[z]])):
        show(matrix(F, m), matrix(b))
show(matrix(ZZ, [[2]]), vector([t])); show(matrix(ZZ, [[1, 2], [2, 4]]), matrix([[t], [2*t]])); show(matrix(ZZ, [[2]]), matrix([[u]])); show(matrix(QQ, [[2]]), matrix([[u]])); show(matrix(GF(7), [[1]]), vector([t]))
print()
# one equation over a real or complex field
for F in (RR, CC, RealField(100), RDF, CDF):
    for m in ([[1]], [[2]], [[1, 1]], [[2, 4, 0]], [[0, 3]], [[0]], [[0, 0]]):
        for b in (vector([t]), vector([z]), vector([F['t'].gen() + 1]), matrix([[t, 1]]), vector([0*t])):
            show(matrix(F, m), b)
    show(matrix(QQ, [[2, 1]]), vector([F['t'].gen()]))
print()
for F in (GF(7), GF(9, 'a')):
    for v in ([t], [u], [GF(7)['w'].gen()], [t, 1], [t, z]):
        print(nm(F), v, r(lambda: vector(v)/matrix(F, [[2]])), r(lambda: vector(v)/identity_matrix(F, 2)))
