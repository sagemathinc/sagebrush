# M.solve_right(b, extend=False) and M.solve_left with polynomials in b: integral systems with many solutions, residues that
# vanish, systems without a solution whatever check is, matrices b, real and complex fields, symbolic matrices, matrices of polynomials, large systems; and v/M where there is no common ring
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
print()
# symbolic matrices and matrices of polynomials or fractions beside real and complex polynomials
x = SR.var('x'); w = RR['w'].gen(); u = RR['t'].gen()
for M in (matrix([[x]]), matrix([[x, x]]), matrix([[x, 1], [0, 2]])):
    for b in (w, u, t, w^2, 2*w):
        show(M, vector([b]*M.nrows())); show(M, matrix([[b, b]]*M.nrows()))
def v(f):
    y = f(); return [str(e) for e in y.list()]
for M, b in ((matrix([[1, w]]), w), (matrix([[1, w]]), w^2), (matrix([[1, w]]), 2*w), (matrix([[1/t]]), u), (matrix([[1/t]]), t), (matrix([[t]]), t^2)):
    for e in (False, True):
        print(M.rows(), b, e, v(lambda: M.solve_right(vector([b]), extend=e)), v(lambda: M.solve_right(matrix([[b, b]]), extend=e)), v(lambda: M.transpose().solve_left(vector([b]), extend=e)), v(lambda: M.transpose().solve_left(matrix([[b], [b]]), extend=e)))
print()
# fractions: unchecked when asked; one equation in many unknowns; a high power beside low ones; matrices b of several rows
for F in (AA, QQbar):
    for m, b in (([[1], [1]], [1/t, 2/t]), ([[2]], [1/t]), ([[1, 2], [2, 4]], [t/(t + 1), 3])):
        print(F, m, b, r(lambda: matrix(F, m).solve_right(vector(b), check=False, extend=False)), r(lambda: matrix(F, m).solve_right(vector(b), extend=False)))
for F in (QQ, GF(7), QuadraticField(2, 'e')):
    y = F['y'].gen()
    s = matrix(F, 1, 200, [1]*200).solve_right(vector([y]), extend=False); print(F, s[199], s[:199] == 0, s.base_ring() is F['y'])
    s = matrix(F, 2, 60, [(i*i + i//60) % 7 for i in range(120)]).solve_right(vector([y, y^2 + 1]), extend=False); print([(i, a) for i, a in enumerate(s) if a])
    s = identity_matrix(F, 12).solve_right(vector([y^3000] + [y]*11), extend=False); print(s)
    M = matrix(F, 4, 6, [(i*i*31 + 7*i + 3) % 11 - 5 for i in range(24)]); print(M.solve_right(matrix([[(3*i + j + 1)*y^((3*i + j) % 4) for j in range(3)] for i in range(4)]), extend=False))
for m in (matrix(ZZ, [[1, 0, 2], [0, 1, 3]]), matrix(ZZ, [[1, 1], [0, 1]]), matrix(ZZ, [[2, 0], [0, 3]])):
    show(m, m*matrix([[z^9, 2, 0], [z, z + 1, 0], [1, 1, z]][:m.ncols()]))
print(identity_matrix(ZZ, 5).solve_right(vector([z^4000, z, 1, 0, z]), extend=False))
