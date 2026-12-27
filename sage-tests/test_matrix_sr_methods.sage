# The methods of matrices over SR, each on the same list of matrices, and the forms of jacobian.  The .out is
# Sage 10.10's output.
import re
NAMES = dict(e=e, I=SR(I), sin=sin, cos=cos, sqrt=sqrt, log=log, exp=exp, arctan=arctan)
def ev(text):
    loc = dict(NAMES)
    for n in re.findall(r"[A-Za-z_]\w*", text):
        if n not in loc:
            loc[n] = SR.var(n)
    return sage_eval(text, locals=loc)
def show(name, f, text=True):
    try:
        r = f()
        print(name, repr(r).replace("\n", " ; "), r.dimensions() if hasattr(r, "dimensions") else "")
    except Exception as E:
        print(name, type(E).__name__, E if text else "")
u, v, w, s, t = RHS = [SR.var(n) for n in "uvwst"]
MATRICES = [
    "[(0, 0), (a, b)]",
    "[(0, a, b), (-a, 0, c), (-b, -c, 0)]",
    "[(2)]",
    "[(1, 2, 3, 4), (2, 3, 4, 1), (3, 4, 1, 2), (4, 1, 2, 3)]",
    "[(x^2, x), (y, y^2)]",
    "[(a, b, 0), (a, b, 0), (0, 0, 1)]",
    "[(a, 1), (1, 1/a)]",
    "[(a, 0, 0), (0, b, 0), (0, 0, c)]",
    "[(0, a, 1), (0, b, 1)]",
    "[(0, 1), (a, 0)]",
    "[(a/b, b/a), (b/a, a/b)]",
    "[(0, 0, a)]",
    "[(0, a, 0), (0, 0, b), (0, 0, 0), (1, 0, 0)]",
    "[(1, x), (x, x^2), (x^2, x^3)]",
    "[(1, 1/x, 1/x^2), (0, 1, 2/x), (0, 0, 1)]",
    "[(0, a, 0, 0, 0), (b, 0, 0, 0, 0), (0, 0, 0, c, 0), (0, 0, d, 0, 0), (0, 0, 0, 0, 1)]",
    "[(1, x, x^2), (x, x^2, x^3), (x^2, x^3, x^4)]",
    "[(sqrt(2), sqrt(3)), (sqrt(6), 3)]",
    "[(0, 0, 0), (a, b, c), (2*a, 2*b, 2*c)]",
    "[(1, 0, a, 0, b), (0, 1, 0, a, 0), (0, 0, 0, 0, 1)]",
    "[(e^(a+b), e^a), (e^b, 1)]",
    "[(1/x, 1/y), (1/(x*y), 1/(x+y))]",
    "[(1, 2, 0, 0, 0), (0, 1, 2, 0, 0), (0, 0, 1, 2, 0), (0, 0, 0, 1, 2), (2, 0, 0, 0, 1)]",
    "[((x+y)/(x-y), 1), (1, (x-y)/(x+y))]",
    "[(1/(x^2+x), 1/x), (1/(x+1), 1)]",
    "[(a+b, a^2-b^2), (1, a-b)]",
    "[(I, x), (x, -I)]",
    "[(arctan(x), x), (1, x^2)]",
    "[((a+b)/(a*b), 1/a), (1/b, 1/(a+b))]",
    "[(sin(x), cos(x), 1, 0)]",
    "[(a, a, a), (b, b, b), (c, c, c)]",
    "[(0,), (x,), (y,)]",
    "[(1, x, y, 0), (0, 0, 1, x)]",
    "[(log(x), 1), (x, log(x)^2)]",
    "[(sqrt(2), 2), (1, sqrt(2))]",
    "[(1, -1, 0, 0), (0, 1, -1, 0), (0, 0, 1, -1), (-1, 0, 0, 1)]",
    "[(x^(1/3), x^(2/3)), (1, x)]",
    "[((x^2-1)/(x-1), x+1, 0), (1, 1, x)]",
    "[(1/x, 2/x, 3/x), (x, 2*x, 4*x)]",
    "[(x^2, x*y), (x*y, y^2)]",
]
for text in MATRICES:
    L = [list(r) if isinstance(r, tuple) else [r] for r in ev(text)]
    m, n = len(L), len(L[0])
    M = matrix(SR, m, n, [e for r in L for e in r])
    print("==", text)
    if m == n:
        for f in ("det", "charpoly", "adjugate", "inverse"):
            show(f, getattr(M, f))
    show("echelon", M.echelon_form)
    show("rank, pivots", lambda: (M.rank(), M.pivots()))
    show("right kernel", lambda: M.right_kernel().basis_matrix())
    show("left kernel", lambda: M.left_kernel().basis_matrix())
    show("solve_right", lambda: M.solve_right(vector(SR, RHS[:m])))
    show("unchecked", lambda: M.solve_right(vector(SR, RHS[:m]), check=False))
    show("solve_left", lambda: M.solve_left(vector(SR, RHS[:n])))
print("== without a solution, unchecked: the first independent rows count")
var("a b c d x y z")
for L, R in [([[0, 1], [0, 2], [1, 0]], [a, b, c]), ([[1], [2], [3]], [a, b, c]), ([[0, 1], [0, 2], [0, 3], [1, 0]], [a, b, c, d]), ([[1, 0], [2, 0], [0, 1], [0, 3]], [a, b, c, d]), ([[1, 1], [2, 2]], [a, b]), ([[0, x], [0, 2*x], [x, 0]], [a, b, c]), ([[x, 0, 0], [x, 0, 0], [0, 1, 0], [0, 1, 0], [0, 0, 1]], [a, b, c, d, x])]:
    show(L, lambda: matrix(SR, L).solve_right(vector(SR, R), check=False))
print("== options and shapes")
M = matrix(SR, [[1, a], [a, x]])
for b in ("echelon", "pivot", "bogus"):
    show("basis " + b, lambda: matrix(SR, [[1, a]]).right_kernel(basis=b).basis_matrix())
for n in ("t", "x", "lam"):
    show("charpoly " + n, lambda: M.charpoly(n))
show("its ring", lambda: M.charpoly("t").parent())
show("an equal row in disguise", lambda: matrix(SR, [[sin(2*x), sin(x)], [2*cos(x), 1]]).rank())
for m, n in ((0, 0), (0, 2), (2, 0)):
    Z = matrix(SR, m, n, [])
    for f in ("det", "rank", "pivots", "inverse", "echelon_form"):
        show("%d x %d %s" % (m, n, f), getattr(Z, f))
print("== jacobian")
f = x^2*y + z; g(x, y) = x^2*y
R.<p, q> = QQ[]
FUNCTIONS = {"f": f, "[f, x*y]": [f, x*y], "vector": vector([f, x*y]), "g": g, "[g, x]": [g, x], "[]": [], "5": 5, "[[x, y]]": [[x, y]], "a row": matrix([[f, x]]), "p^2*q": p^2*q, "[p, x]": [p, x], "[vector]": [vector([x, y])]}
VARIABLES = {"x": x, "(y, x)": (y, x), "vector": vector([x, y]), "[]": [], "(x, x)": (x, x), "(p, q)": (p, q)}
for n, F in FUNCTIONS.items():
    for k, V in VARIABLES.items():
        show("%s by %s:" % (n, k), lambda: jacobian(F, V), False)
# floating-point numbers that cancel are no pivots, though rounding leaves something at a point
var('x y'); f = function('f')
for e in [sin(1.0*x) - sin(x), (x + 1.0)^2 - x^2 - 2*x - 1, x^0.5 - sqrt(x), x^2.0 - x^2, cos(0.5*x) - cos(x/2), exp(2.0*x) - exp(x)^2, exp(1.0*I*x) - exp(I*x), abs(1.0*x) - abs(x), f(1.0*x) - f(x), erf(0.5*x) - erf(x/2)]:
    A = matrix(SR, [[e]]); print(A.rank(), A.pivots(), A.right_kernel().dimension(), matrix(SR, [[e, 1], [0, x]]).rank())
    try: A.inverse()
    except ZeroDivisionError: print('singular')
print([matrix(SR, [[e]]).rank() for e in [x - 0.1, 1e-20*x, sin(0.1*x)*cos(x), sqrt(x) - 1.5, erf(0.5*x), (x + 1.0)^2 - x^2, abs(x) + 0.5, sum(sqrt(SR.var('s%d' % i)) for i in range(12))]], matrix(SR, 4, 4, lambda i, j: 0.1*x^i + SR.var('s%d' % j)).rank())
# a kernel with the pivot basis equals the one with the echelon basis
for M in (matrix(SR, [[1, 2, 3]]), matrix(SR, [[x, y, 1]]), matrix(SR, [[1, x, 0, y], [0, 0, 1, x]]), matrix(SR, 2, 2, [x, 1, 1, x]), matrix(SR, 1, 3, [0, 0, 1])):
    P, Q = M.right_kernel(basis='pivot'), M.right_kernel()
    print(P == Q, Q == P, P != Q, hash(P) == hash(Q), P == M.transpose().left_kernel(), len({P, Q}), P.basis()); print(P)
print(matrix(SR, [[1, 2, 3]]).right_kernel(basis='pivot') == matrix(SR, [[1, 2, 4]]).right_kernel())
# a matrix of power series keeps its entries' ring and their precision
R.<q> = PowerSeriesRing(QQ); print(matrix([[1 + O(q), 1], [1, q^5]]).det(), matrix([[1 + q + O(q^3), q], [2, q^2 + O(q^4)]]).det())
# entries known to a precision only (O(q^3) == 0) are no zeros; a plain 0 is the ring's exact 0
for M in [matrix([[1, 1], [O(q^3), q^4]]), matrix([[0, 1], [1, O(q^5)]]), matrix([[q, 0], [0, O(q^7)]]), matrix(3, 3, [1, O(q^2), q, O(q^4), 1, 0, q, 0, 1 + O(q^6)]), matrix([[O(q^2), 0, 1], [1, q, 0], [0, 1, q^3]])]: print(M.det(), M.transpose().det())
